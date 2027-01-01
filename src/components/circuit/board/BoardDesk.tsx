"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BOARD_LIMITS } from "@/lib/board/clean";
import type { Problem } from "@/lib/board/check";
import { coilBoard, startBoard } from "@/lib/board/doc";
import { boardTitle } from "@/lib/board/gerber";
import { startBoards, type BoardWorker, type Job } from "@/lib/board/live";
import type { Finished, Made } from "@/lib/board/make";
import { lay } from "@/lib/board/netlist";
import { valueOf } from "@/lib/board/parts";
import type { Board, Place, XY } from "@/lib/board/types";
import { nice } from "@/lib/build/format";
import { newId } from "@/lib/circuit/doc";
import { pinName, showAmount } from "@/lib/circuit/format";
import { runsCode } from "@/lib/circuit/graph";
import { asLoaded, buildKey } from "@/lib/circuit/view";
import type { Programs } from "@/lib/circuit/live";
import type { Circuit } from "@/lib/circuit/types";
import { Choice, NumberField, Tick } from "../../build/fields";
import { useT } from "../../LocaleProvider";
import Workspace, { reveal } from "../../Workspace";
import type { Edit } from "../PartPanel";
import type { Code } from "../useCode";
import BoardOpen from "./BoardOpen";
import { Bit, Drop, Facts, footWords, Needs, Order, Settings, ToBuild, Unloaded } from "./BoardParts";
import BoardView, { copperColor, turnOf, type Drawing, type Picked } from "./BoardView";
import "./board.css";

const BoardSolid = dynamic(() => import("./BoardSolid"), { ssr: false });

interface Seen { made: Made; key: string; board: Board; finished?: Finished; whole: boolean }
const SCREW = 3.2;
const RANK = { fail: 0, warn: 1, ok: 2 };

/** The circuit as a real board: every part gets a place, every wire becomes a track, and the files are what a board maker needs. */
export default function BoardDesk({ circuit, names, programs, code, edit, bar, notes }: { circuit: Circuit; names: Map<string, string>; programs: Programs; code: Code; edit: Edit; /** The bar and the messages of the circuit it belongs to. */ bar: ReactNode; notes: ReactNode }) {
  const { locale, t } = useT();
  const words = locale === "es" ? "es" : "en-US";
  const boards = useMemo(() => circuit.boards ?? [], [circuit.boards]);
  const [index, setIndex] = useState(0);
  const at = Math.min(index, Math.max(0, boards.length - 1));
  const board = boards[at] as Board | undefined;
  const [seen, setSeen] = useState<Seen | null>(null);
  const [busy, setBusy] = useState<{ what: string; done: number } | null>(null);
  const [note, setNote] = useState("");
  const [fault, setFault] = useState("");
  const [picked, setPicked] = useState<Picked>(null);
  const [tool, setTool] = useState<"move" | "draw" | "hole">("move");
  const [layer, setLayer] = useState(-1);
  const [below, setBelow] = useState(false);
  const [solid, setSolid] = useState(false);
  const [follow, setFollow] = useState(true);
  const [mark, setMark] = useState<XY | null>(null);
  /** Parts that were moved, on the board as it was right after that. Their tracks are still where they were. */
  const [moved, setMoved] = useState<{ board: Board; parts: string[] } | null>(null);
  const worker = useRef<BoardWorker | null>(null);
  const [ready, setReady] = useState(0);

  // Only code that is on its board runs, as on the desk.
  const boardless = useMemo(() => ({ ...asLoaded(circuit, code.loaded), boards: undefined }), [circuit, code.loaded]);
  // What flows depends on every setting of the parts, and on the code that was uploaded.
  const key = useMemo(() => JSON.stringify([buildKey(boardless), boardless.parts.map((part) => [part.values, part.options, part.code]), programs.map(([text]) => text)]), [boardless, programs]);
  const put = useCallback((n: number, make: (board: Board) => Board, tag = "") => edit((now) => {
    const list = now.boards ?? [];
    if (!list[n]) return now;
    const next = make(list[n]);
    return next === list[n] ? now : { ...now, boards: list.map((item, k) => (k === n ? next : item)) };
  }, tag && `board:${n}:${tag}`), [edit]);
  const latest = useRef({ put, edit, at, boards });
  useEffect(() => { latest.current = { put, edit, at, boards }; }, [put, edit, at, boards]);

  useEffect(() => {
    let made: BoardWorker | null = null;
    try {
      made = startBoards({
        done: (done) => setBusy((now) => now && { ...now, done }),
        fault: (why) => { setBusy(null); setFault(why); },
        made: (ask, reply) => {
          setBusy(null);
          setFault("");
          const now = latest.current;
          // An answer comes back as a copy. Where nothing was changed it belongs to the board that was asked about.
          const same = ask.job.do === "look" || ask.job.do === "files" || !reply.helped;
          setSeen({ made: reply.made, key: ask.key, board: ask.job.do !== "new" && same ? ask.board : reply.made.board, finished: reply.finished, whole: reply.flow.whole });
          if (ask.job.do === "new") { setPicked(null); now.edit((circuit) => ({ ...circuit, boards: [...(circuit.boards ?? []), reply.made.board] })); setIndex(now.boards.length); return; }
          if (ask.job.do === "fix") setNote(reply.helped ? "board.fix.done" : "board.fix.no");
          // The reader may be looking at another board by now.
          if (!same) now.put(now.boards.indexOf(ask.board), (board) => (board === ask.board ? reply.made.board : board));
        },
      });
    } catch (error) {
      queueMicrotask(() => setFault(String(error)));
    }
    worker.current = made;
    queueMicrotask(() => setReady((n) => n + 1));
    return () => { made?.stop(); worker.current = null; setBusy(null); setMoved(null); };
  }, []);

  const ask = useCallback((job: Job, board: Board, what = "") => {
    setNote("");
    if (what) setBusy({ what, done: 0 });
    worker.current?.ask({ circuit: boardless, board, job, programs, key });
  }, [boardless, programs, key]);
  // Every change is checked again a moment later. Nothing is asked twice, and a bigger job is not disturbed.
  const fresh = seen !== null && seen.board === board && seen.key === key;
  useEffect(() => {
    if (!board || fresh || busy || !ready || fault) return;
    const parts = moved?.board === board ? moved.parts : null;
    const timer = window.setTimeout(() => (parts ? ask({ do: "move", parts }, board, "move") : ask({ do: "look" }, board)), parts ? 500 : 250);
    return () => window.clearTimeout(timer);
  }, [board, fresh, busy, ready, fault, moved, ask]);
  // The circuit changed under a job that was running: its answer no longer fits, so the job is dropped.
  useEffect(() => { worker.current?.stop(); }, [key]);
  const [wasKey, setWasKey] = useState(key);
  if (wasKey !== key) { setWasKey(key); if (busy) setBusy(null); if (fault) setFault(""); }

  const laid = useMemo(() => (board ? lay(boardless, board) : null), [boardless, board]);
  const checked = seen && seen.key === key && (fresh || seen.board.only === board?.only) ? seen.made.checked : null;
  // While a bigger job runs, its answer would not fit a board that has changed.
  const change = (make: (board: Board) => Board, tag = "") => { if (busy) return false; setFault(""); put(at, make, tag); return true; };
  const unloaded = circuit.parts.some((part) => runsCode(part) && part.code?.trim() && code.loaded.get(part.id) !== part.code);
  const coilParts = circuit.parts.filter((part) => circuit.own.find((own) => part.kind === `own:${own.id}`)?.coil);

  function make(only?: string) {
    if (busy) return;
    const start = only ? coilBoard(boardless, only) : startBoard();
    if (!start) return setFault(t("board.coils.no"));
    ask({ do: "new" }, start, "new");
  }
  const busyNow = busy !== null;
  const waiting = busy && (
    <div className="board-busy" role="status">
      <p>{t(`board.busy.${busy.what}`)}</p>
      <progress max={1} value={busy.done || undefined} aria-label={t(`board.busy.${busy.what}`)} />
      <button type="button" className="button button-secondary" onClick={() => { worker.current?.stop(); setBusy(null); setMoved(null); }}>{t("board.stop")}</button>
    </div>
  );
  const problem = fault && <p className="build-problem build-problem-box" role="alert">{t("board.fault", { detail: fault })}</p>;
  const desk = (stage: ReactNode, tabs: Parameters<typeof Workspace>[0]["tabs"]) => <div className="board"><Workspace key={board ? "board" : "start"} stageLabel={t("circuit.view.board")} bar={bar} notes={notes} stage={stage} tabs={tabs} /></div>;
  const others = { id: "more", label: t("work.tab.more"), body: <BoardOpen /> };
  if (!circuit.parts.length) return desk(<p className="build-hint">{t("board.empty")}</p>, [others]);
  if (!board || !laid) return desk(
    <section className="board-start" aria-labelledby="board-start-title">
      <h2 id="board-start-title">{t("board.start.title")}</h2>
      <p>{t("board.start.copy")}</p>
      {unloaded && <Unloaded code={code} circuit={circuit} />}
      {waiting || (
        <div className="build-row">
          <button type="button" className="button button-primary" onClick={() => make()}>{t("board.start.make")}</button>
          {coilParts.map((part) => <button key={part.id} type="button" className="button button-secondary" onClick={() => make(part.id)}>{t("board.start.coils", { name: names.get(part.id) ?? "" })}</button>)}
        </div>
      )}
      {problem}
    </section>, [others],
  );

  /** Moved parts take their tracks along, unless the reader wants to draw them. */
  function move(ids: string[], places: Record<string, Place>, tag: string) {
    const next = { ...board!, places: { ...board!.places, ...places } };
    if (!change(() => next, tag) || !follow || !board!.tracks.length) return;
    setMoved((now) => ({ board: next, parts: [...new Set([...(now?.board === board ? now!.parts : []), ...ids])] }));
  }
  const chosenItem = picked && "item" in picked ? laid.items.find((item) => item.id === picked.item) : undefined;
  const pin = (ref: string): string => {
    const dot = ref.indexOf(".");
    const item = laid.items.find((one) => one.id === ref.slice(0, dot));
    if (!item) return "?";
    const name = ref.slice(dot + 1);
    return !item.part || name.startsWith("~") ? item.mark : t("circuit.pinOf", { pin: pinName(circuit, item.part, name, t), part: item.mark });
  };
  const tell = (item: Problem): string => {
    const vars: Record<string, string | number> = { ...item.words };
    for (const [name, value] of Object.entries(item.numbers ?? {})) vars[name] = name === "amps" || (item.key === "viaAmps" && name === "need") ? showAmount(value, "A", words) : nice(value, words);
    (item.pins ?? []).forEach((ref, k) => { vars[k ? "b" : "a"] = pin(ref); });
    (item.parts ?? []).forEach((id, k) => { vars[k ? "b" : "a"] = laid.items.find((one) => one.id === id)?.mark ?? "?"; });
    return t(`board.find.${item.key}`, vars);
  };
  function show(item: Problem) {
    setMark(item.at ? [...item.at] : null);
    if (item.track) setPicked({ track: item.track });
    else if (item.via) setPicked({ via: item.via });
    else if (item.parts) setPicked({ item: item.parts[0] });
    if (item.track && layer >= 0) setLayer(board!.tracks.find((track) => track.id === item.track)?.layer ?? layer);
    setTool("move");
    document.querySelector(".board-view")?.scrollIntoView({ block: "center" });
  }
  function draw({ layer, points }: Drawing) {
    if (board!.tracks.length >= BOARD_LIMITS.tracks) return;
    const id = newId();
    change((now) => ({ ...now, tracks: [...now.tracks, { id, layer, width: now.width, points }] }));
    setPicked({ track: id });
  }
  function remove() {
    if (!picked || "item" in picked) return;
    change((now) => ("track" in picked ? { ...now, tracks: now.tracks.filter((item) => item.id !== picked.track) } : "via" in picked ? { ...now, vias: now.vias.filter((item) => item.id !== picked.via) } : { ...now, holes: now.holes.filter((item) => item.id !== picked.hole) }));
    setPicked(null);
  }
  const place = (id: string, make: (place: Place) => Partial<Place>, tag = "") => { const item = laid!.items.find((one) => one.id === id)!; move([id], { [id]: { ...item.place, foot: item.foot.id, ...make(item.place) } }, tag); };
  const layerName = (k: number) => (k === board!.layers - 1 ? t("board.layer.bottom") : k === 0 ? t("board.layer.top") : t("board.layer.inner", { n: k }));
  const bad = checked?.problems.filter((item) => item.level === "fail").length ?? 0;
  const soft = checked?.problems.filter((item) => item.level === "warn").length ?? 0;
  return desk(
    <>
      <div className="build-row board-top">
      <div className="circuit-looks board-tabs" role="group" aria-label={t("board.which")}>
        {boards.map((item, k) => <button key={k} type="button" className="button button-secondary" aria-pressed={k === at} onClick={() => { setIndex(k); setPicked(null); setMark(null); }}>{item.only ? t("board.tab.coils", { name: names.get(item.only) ?? "" }) : t("board.tab.main", { n: k + 1 })}</button>)}
        {!boards.some((item) => !item.only) && <button type="button" className="button button-secondary" disabled={busyNow} onClick={() => make()}>{t("board.start.make")}</button>}
        {coilParts.filter((part) => !boards.some((item) => item.only === part.id)).map((part) => <button key={part.id} type="button" className="button button-secondary" disabled={busyNow || boards.length > 3} onClick={() => make(part.id)}>{t("board.start.coils", { name: names.get(part.id) ?? "" })}</button>)}
      </div>
          <div className="circuit-looks" role="group" aria-label={t("board.look")}>
            {([false, true] as const).map((on) => <button key={String(on)} type="button" className="button button-secondary" aria-pressed={solid === on} onClick={() => setSolid(on)}>{t(on ? "board.look.solid" : "board.look.plan")}</button>)}
          </div>
      </div>
      {unloaded && <Unloaded code={code} circuit={circuit} />}
      {waiting}
      {problem}
          {solid ? <BoardSolid circuit={boardless} laid={laid} title={boardTitle(circuit.name)} picked={picked && "item" in picked ? picked.item : ""} onPick={(id) => { setPicked(id ? { item: id } : null); setMark(null); if (id) reveal("board-part", undefined, false); }} /> : <>
          <div className="build-row circuit-viewing">
            <div className="circuit-looks" role="group" aria-label={t("board.tool")}>
              {(["move", "draw", "hole"] as const).map((id) => <button key={id} type="button" className="button button-secondary" aria-pressed={tool === id} onClick={() => { setTool(id); if (id === "draw" && layer < 0) setLayer(0); }}>{t(`board.tool.${id}`)}</button>)}
            </div>
            <Choice label={t("board.layer")} value={String(Math.min(layer, board.layers - 1))} options={[{ value: "-1", label: t("board.layer.all") }, ...Array.from({ length: board.layers }, (_, k) => ({ value: String(k), label: layerName(k) }))]} onChange={(value) => setLayer(Number(value))} />
            <Tick label={t("board.below")} checked={below} onChange={setBelow} />
          </div>
          <BoardView key={`${circuit.id}:${at}`} circuit={boardless} board={board} laid={laid} checked={checked} names={names} layer={Math.min(tool === "draw" ? Math.max(0, layer) : layer, board.layers - 1)} below={below} tool={tool} picked={picked} mark={mark}
            onPick={(next) => { setPicked(next); setMark(null); if (next) reveal("board-part", undefined, false); }} onMove={(id, to) => place(id, () => ({ at: [Math.max(-500, Math.min(500, to[0])), Math.max(-500, Math.min(500, to[1]))] }), `${id}:at`)} onTurn={(id) => place(id, (now) => ({ turn: turnOf(now) }))}
            onDraw={draw} onHole={(to) => { if (board.holes.length < BOARD_LIMITS.holes) change((now) => ({ ...now, holes: [...now.holes, { id: newId(), at: to, across: SCREW }] })); }} onDelete={remove} />
          <ul className="board-legend">{Array.from({ length: board.layers }, (_, k) => <li key={k}><span style={{ background: copperColor(k, board.layers) }} />{layerName(k)}</li>)}<li><span className="is-open" />{t("board.legend.open")}</li></ul>
          </>}
          <div className="build-row">
            <button type="button" className="button button-primary" disabled={busyNow} onClick={() => ask({ do: "make" }, board, "make")}>{t("board.do.make")}</button>
            <button type="button" className="button button-secondary" disabled={busyNow || !checked?.open.length} onClick={() => ask({ do: "route", keep: true }, board, "route")}>{t("board.do.rest")}</button>
            <button type="button" className="button button-secondary" disabled={busyNow} onClick={() => ask({ do: "route", keep: false }, board, "route")}>{t("board.do.route")}</button>
            <button type="button" className="button button-secondary" disabled={busyNow || !board.tracks.length} onClick={() => change((now) => ({ ...now, tracks: [], vias: [] }))}>{t("board.do.clear")}</button>
          </div>
          <Tick label={t("board.follow")} checked={follow} onChange={setFollow} />
    </>,
    [
      { id: "part", label: t("work.tab.settings"), body: (
        <div className="panel circuit-chosen" id="board-part">
          <Choice label={t("board.pick")} value={chosenItem?.id ?? ""} options={[{ value: "", label: t("board.pick.none") }, ...laid.items.map((item) => ({ value: item.id, label: `${item.mark}: ${item.need ? t(`circuit.part.${item.need.kind}`) : names.get(item.id) ?? ""}` }))]} onChange={(id) => { setPicked(id ? { item: id } : null); const found = laid.items.find((item) => item.id === id); setMark(found ? [...found.place.at] : null); }} />
          {chosenItem ? (
            <>
              <h2>{chosenItem.mark}: {chosenItem.need ? t(`circuit.part.${chosenItem.need.kind}`) : names.get(chosenItem.id)}</h2>
              {chosenItem.need && <p>{t(`board.need.${chosenItem.need.why}`, { value: valueOf(chosenItem, circuit, words), chip: laid.items.find((item) => item.id === chosenItem.need!.chip)?.mark ?? "" })}</p>}
              {chosenItem.foot.off && <p className="build-hint">{t("board.off")}</p>}
              {chosenItem.feet.length > 1 ? <Choice label={t("board.foot")} value={chosenItem.foot.id} options={chosenItem.feet.map((foot) => ({ value: foot.id, label: footWords(foot, t) }))} onChange={(foot) => place(chosenItem.id, () => ({ foot }))} /> : <p className="build-hint">{t("board.foot")}: {footWords(chosenItem.foot, t)}</p>}
              {chosenItem.foot.measure && <p className="build-hint">{t("board.measure")}</p>}
              <p className="build-hint">{t(`board.hard.${chosenItem.foot.hard}`)}</p>
              <div className="build-row">
                <button type="button" className="button button-secondary" onClick={() => place(chosenItem.id, (now) => ({ turn: turnOf(now) }))}>{t("board.turn")}</button>
                {board.layers > 1 && <button type="button" className="button button-secondary" onClick={() => place(chosenItem.id, (now) => ({ side: now.side === "top" ? "bottom" : "top" }))}>{t(chosenItem.place.side === "top" ? "board.toBottom" : "board.toTop")}</button>}
              </div>
              <div className="board-two">
                <NumberField label={t("board.x")} value={chosenItem.place.at[0]} min={-500} max={500} onChange={(x) => place(chosenItem.id, (now) => ({ at: [x, now.at[1]] }), `${chosenItem.id}:x`)} />
                <NumberField label={t("board.y")} value={chosenItem.place.at[1]} min={-500} max={500} onChange={(y) => place(chosenItem.id, (now) => ({ at: [now.at[0], y] }), `${chosenItem.id}:y`)} />
              </div>
            </>
          ) : picked && !("item" in picked) ? <Bit board={board} picked={picked} made={checked} layerName={layerName} words={words} change={change} onDelete={remove} /> : <Settings circuit={boardless} board={board} laid={laid} change={change} layerName={layerName} again={(next: Board) => { if (change(() => next)) ask({ do: "make" }, next, "make"); }} busy={busyNow} />}
        </div>
      ) },
      { id: "check", label: t("work.tab.check"), mark: checked ? { tone: bad ? "bad" : soft ? "warn" : "good", words: bad ? t("board.check.fail", { count: bad }) : soft ? t("board.check.warn", { count: soft }) : t("board.check.pass") } : undefined, body: (
      <section className="panel board-check" aria-labelledby="board-check-title">
        <h2 id="board-check-title">{t("board.check.title")}</h2>
        <div className={`build-result is-${!checked ? "unknown" : bad ? "fail" : soft ? "warn" : "pass"}${fresh ? "" : " is-old"}`}>
          <div aria-live="polite" aria-atomic="true"><p className="build-headline">{!checked ? t("board.check.busy") : bad ? t("board.check.fail", { count: bad }) : soft ? t("board.check.warn", { count: soft }) : t("board.check.pass")}</p>{note && <p className="build-hint">{t(note)}</p>}</div>
          {checked && <Facts board={board} laid={laid} made={checked} words={words} />}
          {checked && checked.problems.length > 0 && (
            <ul className="build-findings">
              {[...checked.problems].sort((a, b) => RANK[a.level] - RANK[b.level]).slice(0, 12).map((item) => { const text = tell(item); return (
                <li key={item.id} className={`is-${item.level}`}>
                  <span>{text}</span>
                  <span className="circuit-finding-end">
                    {(item.at || item.parts) && <button type="button" className="button button-secondary" aria-label={`${t("circuit.test.show")}: ${text}`} onClick={() => show(item)}>{t("circuit.test.show")}</button>}
                    {item.fix && <button type="button" className="button button-primary" disabled={busyNow || !fresh} aria-label={`${t(`board.fix.${item.fix.do}`)}: ${text}`} onClick={() => ask({ do: "fix", fix: item.fix! }, board, "fix")}>{t(`board.fix.${item.fix.do}`)}</button>}
                  </span>
                </li>
              ); })}
            </ul>
          )}
          {checked && checked.problems.length > 12 && <p className="build-hint">{t("board.check.more", { count: checked.problems.length - 12 })}</p>}
          {seen && !seen.whole && <p className="build-hint">{t("board.check.part")}</p>}
          <p className="build-hint">{t("board.check.note")}</p>
        </div>
      </section>
      ) },
      { id: "order", label: t("work.tab.order"), body: <><Needs laid={laid} circuit={circuit} words={words} /><Order circuit={circuit} board={board} laid={laid} names={names} words={words} bad={bad} ready={Boolean(checked) && fresh && !busyNow} finished={fresh ? seen?.finished ?? null : null} onFiles={() => ask({ do: "files" }, board, "files")} pin={pin} /></> },
      { id: "more", label: t("work.tab.more"), body: (
      <section className="panel" aria-labelledby="board-more-title">
        <h2 id="board-more-title">{t("board.more")}</h2>
        <ToBuild circuit={circuit} laid={laid} />
        <BoardOpen />
        <Drop onDrop={() => { edit((now) => { const list = (now.boards ?? []).filter((_, k) => k !== at); const { boards: _, ...rest } = now; void _; return list.length ? { ...rest, boards: list } : rest; }); setIndex(0); setPicked(null); setSeen(null); }} />
      </section>
      ) },
    ],
  );
}
