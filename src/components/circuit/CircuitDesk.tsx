"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { partDef, type OptionDef, type PartDef, type ValueDef } from "@/lib/circuit/catalog";
import { cleanCircuit, connect, cut, dropOwn, fromFile, keepOwn, LIMITS, patch, removePart, toFile, withOwn } from "@/lib/circuit/clean";
import type { Break } from "@/lib/circuit/engine";
import { emptyCircuit, makePart, newId } from "@/lib/circuit/doc";
import { makeSay, partNames, showAmount } from "@/lib/circuit/format";
import { brokeText } from "@/lib/circuit/limits";
import { arrange, freeSpot, roomOf } from "@/lib/circuit/layout";
import { makeCircuit, type Plan } from "@/lib/circuit/make";
import { demo, DEMOS, type DemoBoard } from "@/lib/circuit/modules/demos";
import { AIR_DEMOS, airDemo } from "@/lib/circuit/airDemos";
import { starter, STARTERS } from "@/lib/circuit/starters";
import { CIRCUIT_KEY, CIRCUIT_OPEN_KEY, circuits } from "@/lib/circuit/store";
import type { Circuit, CircuitPart, Msg, OwnPart, TestId } from "@/lib/circuit/types";
import { takeOver } from "@/lib/handover";
import { motorsOf } from "@/lib/robot/parts";
import { runsCode } from "@/lib/circuit/graph";
import { asLoaded, hasRoom, takeFix } from "@/lib/circuit/view";
import { example } from "@/lib/code/examples";
import { download, fileName } from "@/lib/download";
import { decodeShare, encodeShare, MAX_ENCODED_LENGTH, readShareHash, type SharePayload } from "@/lib/share";
import { change, deviceShelf, printOf, redo, startHistory, undo, type History, type SaveResult } from "@/lib/shelf";
import { insideOf, replaced } from "@/lib/replaced";
import { Choice, Tick } from "../build/fields";
import { useT } from "../LocaleProvider";
import { useArrival } from "../useArrival";
import Workspace, { PageTabs, reveal, WorkBar } from "../Workspace";
import { useMeanwhile } from "../useMeanwhile";
import ShareButton from "../ShareButton";
import ToRobot from "./ToRobot";
import BoardDesk from "./board/BoardDesk";
import CircuitTests from "./CircuitTests";
import AirPanel from "./AirPanel";
import CodePanel from "./CodePanel";
import CircuitView, { type Chosen } from "./CircuitView";
import { OptionField, Slider } from "./fields";
import Library from "./Library";
import { Shades } from "./shades";
import MakeForm from "./MakeForm";
import OwnForm from "./OwnForm";
import PartPanel, { type Edit } from "./PartPanel";
import { useCode, type Code } from "./useCode";
import { useLive, useNow, useReading, type Readings } from "./useLive";

interface Notice {
  key: string;
  bad?: boolean;
}
const FILE_END = ".circuit.json";

/** What a link in the address holds. The link is taken once: afterwards the circuit is the reader's own. */
function linked(): { circuit: Circuit | null } | null {
  const link = readShareHash(window.location.hash);
  if (link === null) return null;
  const payload = decodeShare(link)?.payload;
  return { circuit: payload?.kind === "circuit" ? { ...payload.circuit, id: newId() } : null };
}
function open(name: string): { circuit: Circuit; notice: Notice | null } {
  const blank = emptyCircuit(name);
  try {
    const link = linked();
    if (link) return { circuit: link.circuit ?? blank, notice: link.circuit ? { key: "circuit.opened.link" } : { key: "circuit.opened.badLink", bad: true } };
    const last = deviceShelf().getItem(CIRCUIT_OPEN_KEY);
    return { circuit: (last && circuits.load(deviceShelf(), last)) || blank, notice: null };
  } catch {
    return { circuit: blank, notice: null };
  }
}
function safeSave(circuit: Circuit): SaveResult {
  try {
    return circuits.save(deviceShelf(), circuit, Date.now());
  } catch {
    return "blocked";
  }
}

export default function CircuitDesk() {
  const { locale, t } = useT();
  const words = locale === "es" ? "es" : "en-US";
  const [opening] = useState(() => open(t("circuit.untitled")));
  const [history, setHistory] = useState<History<Circuit>>(() => startHistory(opening.circuit));
  const circuit = history.now;
  const [notice, setNotice] = useState<Notice | null>(opening.notice);
  const [chosen, setChosen] = useState<Chosen>(null);
  const [test, setTest] = useState<TestId>("work");
  const [page, setPage] = useState<"start" | "make" | "desk">(circuit.parts.length ? "desk" : "start");
  const [picking, setPicking] = useState(false);
  const [owning, setOwning] = useState<string | null>(null);
  const [look, setLook] = useState<"real" | "diagram" | "board">("real");
  const symbols = look === "diagram";
  const [volts, setVolts] = useState(true);
  const [going, setGoing] = useState(true);
  const [slower, setSlower] = useState(1);
  const [pressed, setPressed] = useState<ReadonlySet<string>>(() => new Set());
  const [why, setWhy] = useState<{ id: string; list: Msg[] } | null>(null);
  const [fault, setFault] = useState("");
  const [saved, setSaved] = useState<{ circuit: Circuit | null; how: SaveResult }>({ circuit: opening.notice ? null : opening.circuit, how: "saved" });
  const [theirs, setTheirs] = useState<Circuit | null>(null);
  const [waiting, setWaiting] = useState<{ circuit: Circuit; why: SaveResult } | null>(null);

  const names = useMemo(() => partNames(circuit, t), [circuit, t]);
  const say = useMemo(() => makeSay(t, words, circuit), [t, words, circuit]);
  const edit: Edit = useCallback((make, tag = "") => setHistory((now) => { const next = make(now.now); return next === now.now ? now : change(now, next, tag, Date.now()); }), []);
  // A button is only closed while it is held, so that is never saved.
  const live = useRef<() => void>(() => undefined);
  const code = useCode(useCallback(() => live.current(), []));
  const loaded = useMemo(() => asLoaded(circuit, code.loaded), [circuit, code.loaded]);
  const running = useMemo(() => (pressed.size ? { ...loaded, parts: loaded.parts.map((part) => (pressed.has(part.id) ? { ...part, options: { ...part.options, closed: "yes" } } : part)) } : loaded), [loaded, pressed]);
  const { readings, restart, step, type, clear, air } = useLive(running, going, slower, code.programs);
  useEffect(() => { live.current = () => { restart(); setGoing(true); }; }, [restart]);
  const { empty } = code;

  const show = useCallback((next: Circuit) => {
    setWaiting(null);
    empty();
    setHistory(startHistory(next));
    setChosen(null);
    setTest("work");
    setTheirs(null);
    setPicking(false);
    setOwning(null);
    setGoing(true);
    setSlower(1);
    setPage(next.parts.length ? "desk" : "start");
  }, [empty]);
  /** Nothing made is ever dropped: the present circuit is saved first, and if that fails the reader decides. */
  const openCircuit = useCallback((next: Circuit) => {
    const how = !circuit.parts.length || (saved.circuit === circuit && saved.how === "saved") ? "saved" : safeSave(circuit);
    setSaved({ circuit: how === "saved" && !next.parts.length ? next : circuit, how });
    if (how === "saved") show(next);
    else setWaiting({ circuit: next, why: how });
  }, [circuit, saved, show]);
  const openReady = (made: Circuit) => { if (printOf(circuit) !== printOf(made)) openCircuit(circuits.twin(deviceShelf(), made, circuit.id) ?? made); };
  const openDemo = (kind: string, board: DemoBoard) => { const made = demo(kind, board, t(`circuit.part.${kind}`), locale); if (made) openReady(made); };

  const latest = useRef({ circuit, saved: saved.circuit, openCircuit });
  useEffect(() => { latest.current = { circuit, saved: saved.circuit, openCircuit }; }, [circuit, saved, openCircuit]);
  // Another page made a circuit while this one was out of sight.
  useEffect(() => {
    const id = takeOver("circuits");
    const sent = id && id !== latest.current.circuit.id ? circuits.load(deviceShelf(), id) : null;
    if (!sent) return;
    latest.current.openCircuit(sent);
    // What the other page wrote for the board is in the editor, not on the board: that takes the button here.
    if (sent.parts.some((part) => runsCode(part) && (part.code ?? "").trim())) queueMicrotask(() => setNotice({ key: "circuit.opened.sent" }));
  }, []);

  useEffect(() => {
    if (readShareHash(window.location.hash) !== null) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    // A link opened while this page is already here only changes the address.
    const address = () => {
      const link = linked();
      if (!link) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setNotice(link.circuit ? { key: "circuit.opened.link" } : { key: "circuit.opened.badLink", bad: true });
      if (link.circuit) latest.current.openCircuit(link.circuit);
    };
    const other = (event: StorageEvent) => { if (event.key === CIRCUIT_KEY) setTheirs(circuits.inText(event.newValue, circuit.id)); };
    window.addEventListener("hashchange", address);
    window.addEventListener("storage", other);
    return () => {
      window.removeEventListener("hashchange", address);
      window.removeEventListener("storage", other);
    };
  }, [circuit.id]);

  useEffect(() => {
    if (saved.circuit === circuit || (!circuit.parts.length && saved.circuit === null)) return;
    const timer = window.setTimeout(() => setSaved({ circuit, how: safeSave(circuit) }), 400);
    return () => window.clearTimeout(timer);
  }, [circuit, saved]);
  // Closing the page, or going to another tool, inside that moment must not lose the last change.
  useEffect(() => {
    const leave = () => { const last = latest.current; if (last.saved !== last.circuit && last.circuit.parts.length) setSaved({ circuit: last.circuit, how: safeSave(last.circuit) }); };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  useMeanwhile(circuit.id, (key) => circuits.load(deviceShelf(), key), setTheirs);

  const otherVersion = useMemo(() => (theirs && JSON.stringify(theirs) !== JSON.stringify(cleanCircuit(circuit)) ? theirs : null), [theirs, circuit]);
  // The tracks of a board seldom fit in a link. The circuit alone mostly does.
  const [whole, link] = useMemo(() => { const all = encodeShare({ v: 1, kind: "circuit", circuit }); if (all.length <= MAX_ENCODED_LENGTH || !circuit.boards) return [circuit, all]; const bare = { ...circuit, boards: undefined }; return [bare, encodeShare({ v: 1, kind: "circuit", circuit: bare })]; }, [circuit]);
  const share = useCallback((): SharePayload => ({ v: 1, kind: "circuit", circuit: whole }), [whole]);

  function add(kind: string, base = circuit) {
    if (!hasRoom(base)) return;
    // A board that can run code comes with a first program.
    const part = makePart(kind, base.own, partDef(kind)?.ports ? { options: { by: "code" }, code: example("blink", locale, kind) } : {});
    edit((before) => {
      const now = { ...before, own: base.own };
      const beside = chosen && "part" in chosen ? now.parts.find((item) => item.id === chosen.part) : now.parts[now.parts.length - 1];
      const near: [number, number] = beside ? [beside.at[0] + roomOf(now, beside)[0] + roomOf(now, part)[0] + 2, beside.at[1]] : [0, 0];
      return { ...now, parts: [...now.parts, { ...part, at: freeSpot({ ...now, parts: [...now.parts, part] }, part, near) }] };
    });
    setChosen({ part: part.id });
  }
  function addOwn(own: OwnPart) {
    const next = withOwn(circuit, own);
    if (next) add(next.kind, next.circuit);
    return next !== null;
  }
  function copy(id: string) {
    const from = circuit.parts.find((part) => part.id === id);
    if (!from || !hasRoom(circuit)) return;
    const part = { ...from, id: newId() };
    edit((now) => ({ ...now, parts: [...now.parts, { ...part, at: freeSpot({ ...now, parts: [...now.parts, part] }, part, from.at) }] }));
    setChosen({ part: part.id });
  }
  function remove(what: Chosen) {
    if (!what) return;
    edit((now) => ("part" in what ? removePart(now, what.part) : cut(now, what.wire)));
    if (!chosen || JSON.stringify(what) === JSON.stringify(chosen)) setChosen(null);
  }
  // A wire takes no focus of its own, so its Delete key is heard for the whole drawing. In a box, or on a button of the page, the key keeps its own meaning.
  const removes = useRef<() => void>(() => undefined);
  const wired = chosen !== null && "wire" in chosen && page === "desk" && look !== "board";
  useEffect(() => { removes.current = () => remove(chosen); });
  useEffect(() => {
    if (!wired) return;
    const heard = (event: globalThis.KeyboardEvent) => {
      if ((event.key !== "Delete" && event.key !== "Backspace") || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A|SUMMARY)$/.test(event.target.tagName))) return;
      event.preventDefault();
      removes.current();
    };
    document.addEventListener("keydown", heard);
    return () => document.removeEventListener("keydown", heard);
  }, [wired]);
  const join = (a: string, b: string) => edit((now) => connect(now, a, b));
  const press = useCallback((id: string, down: boolean) => setPressed((now) => { if (now.has(id) === down) return now; const next = new Set(now); if (down) next.add(id); else next.delete(id); return next; }), []);
  const setOption = (id: string, key: string, value: string) => edit((now) => patch(now, id, (part) => ({ ...part, options: { ...part.options, [key]: value } })));
  function toggle(id: string) {
    const part = circuit.parts.find((item) => item.id === id);
    const key = part?.kind === "switch" ? "closed" : part?.kind === "tilt" ? "tilted" : "";
    if (part && key) setOption(id, key, part.options[key] === "yes" ? "no" : "yes");
  }
  function make(plan: Plan) {
    const made = makeCircuit(plan, t(`circuit.make.goal.${plan.goal}`));
    setWhy({ id: made.circuit.id, list: made.why });
    openCircuit(made.circuit);
  }
  const saving = saved.circuit !== circuit && circuit.parts.length > 0;

  useArrival(({ start, open: id }) => {
    const [plain, wireless] = [STARTERS.find((item) => item === start), AIR_DEMOS.find((item) => item === start)];
    const kept = id ? circuits.load(deviceShelf(), id) : null;
    if (start === "new") openCircuit(emptyCircuit(t("circuit.untitled")));
    else if (plain) openReady(starter(plain, t(`circuit.starter.${plain}`), locale));
    else if (wireless) openReady(airDemo(wireless, t(`circuit.starter.${wireless}`), locale));
    else if (start.startsWith("demo:")) openDemo(start.slice(5), "uno");
    else if (kept && kept.id !== circuit.id) openCircuit(kept);
    else if (id && !kept) setNotice({ key: "mine.gone", bad: true });
  });
  const hasCode = circuit.parts.some(runsCode);
  const hasAir = circuit.parts.some((part) => part.kind === "phone" || part.kind === "router");
  /** Chosen on the desk: its settings come up beside it, unless its code is being read there. */
  const choose = (what: Chosen) => {
    setChosen(what);
    if (what && !document.getElementById("circuit-code")?.offsetParent) reveal("circuit-part");
  };
  const notes = (
    <>
      {notice && (
        <div className={`share-banner${notice.bad ? " share-banner-invalid" : ""}`} role="status">
          <div className="share-banner-copy"><p>{t(notice.key)}</p></div>
          <button type="button" className="share-banner-close" aria-label={t("build.dismiss")} onClick={() => setNotice(null)}><span aria-hidden="true">×</span></button>
        </div>
      )}
      {otherVersion && (
        <div className="share-banner" role="status">
          <div className="share-banner-copy"><p>{t("circuit.elsewhere")}</p></div>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => { edit(() => otherVersion); setTheirs(null); }}>{t("build.save.useOther")}</button>
          <button type="button" className="share-banner-close" aria-label={t("build.dismiss")} onClick={() => setTheirs(null)}><span aria-hidden="true">×</span></button>
        </div>
      )}
      {waiting && (
        <div className="share-banner share-banner-invalid" role="alert">
          <div className="share-banner-copy"><p>{t("build.leave", { name: circuit.name })} {t(`circuit.save.${waiting.why}`)}</p></div>
          <button type="button" className="button button-primary share-banner-action" onClick={() => { download(fileName(circuit.name, FILE_END), toFile(circuit), "application/json"); show(waiting.circuit); }}>{t("build.leave.download")}</button>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => show(waiting.circuit)}>{t("build.leave.anyway")}</button>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => setWaiting(null)}>{t("build.leave.stay")}</button>
        </div>
      )}
      <Fault readings={readings} other={fault} />
    </>
  );
  const above = (
    <>
      {why?.id === circuit.id && (
        <section className="panel circuit-why" aria-labelledby="circuit-why-title">
          <h2 id="circuit-why-title">{t("circuit.make.why")}</h2>
          <ul className="build-notes">{why.list.map((item) => <li key={item.key}>{say(item)}</li>)}</ul>
          <button type="button" className="button button-secondary" onClick={() => setWhy(null)}>{t("build.dismiss")}</button>
        </section>
      )}
      {owning !== null && (
        <OwnForm key={owning} own={circuit.own.find((item) => item.id === owning) ?? null} onCancel={() => setOwning(null)} onKeep={(own) => { edit((now) => keepOwn(now, own)); setOwning(null); if (!owning) setPicking(true); }}
          onDrop={owning ? () => { edit((now) => dropOwn(now, owning)); setChosen(null); setOwning(null); } : undefined} />
      )}

    </>
  );
  const files = (
    <>
      <Files circuit={circuit} page={page} onOpen={openCircuit} onNew={() => openCircuit(emptyCircuit(t("circuit.untitled")))} onMake={() => setPage("make")} saved={saved.circuit}>
        {circuit.parts.length > 0 && <ShareButton build={share} label={t(whole === circuit ? "build.share" : "circuit.share.bare")} disabledReason={link.length > MAX_ENCODED_LENGTH ? t("build.share.long") : undefined} />}
      </Files>
      <p className="build-hint">{t("circuit.safety")}</p>
    </>
  );
  const bar = (
    <WorkBar id="circuit-name" label={t("circuit.name")} name={circuit.name} max={LIMITS.name} onName={(name) => edit((now) => ({ ...now, name }), "name")} back={history.past.length > 0} forth={history.future.length > 0} onBack={() => setHistory(undo)} onForth={() => setHistory(redo)}
      saved={saving ? t("build.saving") : saved.how === "saved" ? t("build.saved") : t(`circuit.save.${saved.how}`)} bad={saved.how !== "saved"}>
      <button type="button" className="button button-primary" aria-expanded={picking} onClick={() => { if (look === "board") setLook("real"); setPicking(!picking); }}>{t(picking ? "circuit.add.close" : "circuit.add")}</button>
      <div className="circuit-looks" role="group" aria-label={t("circuit.view.label")}>
        {(["real", "diagram", "board"] as const).map((id) => <button key={id} type="button" className="button button-secondary" aria-pressed={look === id} onClick={() => { setLook(id); if (id === "board") setPicking(false); }}>{t(`circuit.view.${id}`)}</button>)}
      </div>
    </WorkBar>
  );

  return (
    <div className="build circuit">
      <Shades />
      {page !== "desk" && notes}
      {page === "make" && <MakeForm onMake={make} onBack={() => setPage(circuit.parts.length ? "desk" : "start")} />}
      {page === "start" && (
        <PageTabs tabs={[
          { id: "start", label: t("circuit.tab.start"), body: (
        <section className="panel build-start" aria-labelledby="circuit-start-title">
          <h2 id="circuit-start-title">{t("circuit.start.title")}</h2>
          <ul className="build-picker">
            <li><button type="button" onClick={() => setPage("make")}><strong>{t("circuit.start.help")}</strong><span>{t("circuit.start.help.copy")}</span></button></li>
            <li><button type="button" onClick={() => { setPage("desk"); setPicking(true); }}><strong>{t("circuit.start.empty")}</strong><span>{t("circuit.start.empty.copy")}</span></button></li>
          </ul>
          <h3>{t("circuit.start.examples")}</h3>
          <ul className="build-picker">
            {STARTERS.map((id) => <li key={id}><button type="button" onClick={() => openReady(starter(id, t(`circuit.starter.${id}`), locale))}><strong>{t(`circuit.starter.${id}`)}</strong><span>{t(`circuit.starter.${id}.copy`)}</span></button></li>)}
          </ul>
        </section>
          ) },
          { id: "air", label: t("circuit.tab.air"), body: (
        <section className="panel build-start">
          <h2>{t("circuit.start.air")}</h2>
          <p className="build-hint">{t("circuit.start.air.copy")}</p>
          <ul className="build-picker">
            {AIR_DEMOS.map((id) => <li key={id}><button type="button" onClick={() => openCircuit(airDemo(id, t(`circuit.starter.${id}`), locale))}><strong>{t(`circuit.starter.${id}`)}</strong><span>{t(`circuit.starter.${id}.copy`)}</span></button></li>)}
          </ul>
        </section>
          ) },
          { id: "modules", label: t("circuit.tab.modules"), body: (
        <section className="panel build-start">
          <h2>{t("circuit.start.modules")}</h2>
          <p className="build-hint">{t("circuit.start.modules.copy")}</p>
          <DemoPick onOpen={openDemo} />
        </section>
          ) },
        ]} />
      )}

      {page === "desk" && look === "board" && <BoardDesk key={circuit.id} circuit={circuit} names={names} programs={code.programs} code={code} edit={edit} bar={bar} notes={<>{notes}{above}</>} />}
      {page === "desk" && look !== "board" && (
        <Workspace stageLabel={t("circuit.view.label")} addLabel={t("circuit.add")} bar={bar}
          add={picking ? <Library circuit={circuit} onAdd={(kind) => add(kind)} onAddOwn={addOwn} onOwn={() => setOwning("")} /> : undefined}
          notes={<>{notes}{above}</>}
          stage={
            <>
              <RunBar readings={readings} circuit={circuit} going={going} slower={slower} onGoing={setGoing} onSlower={setSlower} onRestart={() => { restart(); setGoing(true); }} />
                <NotLoaded circuit={circuit} names={names} code={code} onCode={(id) => { setChosen({ part: id }); reveal("circuit-code"); }} />
                <TryIt circuit={circuit} names={names} pressed={pressed} onPress={press} onToggle={toggle} edit={edit} />
                <CircuitView key={circuit.id} circuit={running} names={names} readings={readings} going={going} symbols={symbols} volts={volts} chosen={chosen} onChoose={choose} onJoin={join} onDelete={remove} onPress={press} onToggle={toggle}
                  onMove={(id, at) => edit((now) => patch(now, id, (part) => ({ ...part, at: [Math.max(-400, Math.min(400, at[0])), Math.max(-400, Math.min(400, at[1]))] })), `${id}:at`)} />
                <Broken readings={readings} circuit={circuit} say={say} />
                <div className="build-row circuit-viewing">
                  <button type="button" className="button button-secondary" disabled={circuit.parts.length < 2} onClick={() => edit(arrange)}>{t("circuit.view.tidy")}</button>
                  <Tick label={t("circuit.view.volts")} checked={volts} onChange={setVolts} />
                </div>
            </>
          }
          tabs={[
            { id: "part", label: t("work.tab.part"), body: <div id="circuit-part"><PartPanel circuit={circuit} names={names} readings={readings} chosen={chosen} edit={edit} onChoose={setChosen} onJoin={join} onDelete={remove} onCopy={copy} onOwn={setOwning} onDemo={openDemo} /></div> },
            ...(hasCode ? [{ id: "code", label: t("work.tab.code"), wide: true, body: <><CodePanel circuit={circuit} names={names} readings={readings} code={code} going={going} chosen={chosen && "part" in chosen ? chosen.part : null} edit={edit} onGoing={setGoing} onStep={step} onType={type} onClear={clear} /></> }] : []),
            ...(hasAir ? [{ id: "air", label: t("work.tab.air"), body: <AirPanel circuit={circuit} names={names} readings={readings} edit={edit} onAir={air} onChoose={(id) => setChosen({ part: id })} /> }] : []),
            ...(circuit.parts.length > 0 ? [{ id: "test", label: t("circuit.test.title"), body: <CircuitTests circuit={loaded} programs={code.programs} test={test} onTest={setTest} say={say} edit={edit} onFault={setFault} onShow={(what, inCode) => { setChosen(what); reveal(inCode ? "circuit-code" : "circuit-part"); }} onFix={(fix) => edit((now) => takeFix(now, fix.circuit))} /> }] : []),
            { id: "file", label: t("work.tab.file"), body: <>{files}{motorsOf(circuit).length > 0 && <ToRobot circuit={circuit} />}</> },
          ]} />
      )}
      {page !== "desk" && files}
    </div>
  );
}

function Fault({ readings, other }: { readings: Readings; other: string }) {
  const { t } = useT();
  const stuck = useReading(readings, (now) => now.stuck);
  const live = useReading(readings, (now) => now.fault);
  const detail = live || other;
  if (detail) return <p className="build-problem build-problem-box" role="alert">{t("circuit.fault.live", { detail })}</p>;
  return stuck ? <p className="build-problem build-problem-box" role="alert">{t("circuit.run.stuck")}</p> : null;
}

/** A board does nothing until its code is on it, here as on the desk at home. Said where the board is, with the button that puts it on. */
function NotLoaded({ circuit, names, code, onCode }: { circuit: Circuit; names: Map<string, string>; code: Code; onCode: (id: string) => void }) {
  const { t } = useT();
  const empty = circuit.parts.filter((part) => runsCode(part) && (part.code ?? "").trim() && !code.loaded.has(part.id));
  if (!empty.length) return null;
  const board = empty.map((part) => names.get(part.id) ?? "").join(", ");
  const busy = empty.some((part) => code.waiting.includes(part.id));
  // It was tried, and the code would not go on.
  const wrong = busy ? undefined : empty.find((part) => code.answers.has(part.id));
  return (
    <div className="circuit-state circuit-unloaded" role="status">
      <p>{t(busy ? "work.code.busy" : wrong ? "work.code.wrong" : "work.code.none", { board })}</p>
      {!busy && <button type="button" className={`button ${wrong ? "button-secondary" : "button-primary"}`} onClick={() => { if (wrong) onCode(wrong.id); else for (const part of empty) code.upload(part); }}>{t(wrong ? "work.code.look" : "code.upload")}</button>}
    </div>
  );
}

const PACES = ["1", "10", "100", "1000"] as const;
function RunBar({ readings, circuit, going, slower, onGoing, onSlower, onRestart }: { readings: Readings; circuit: Circuit; going: boolean; slower: number; onGoing: (going: boolean) => void; onSlower: (slower: number) => void; onRestart: () => void }) {
  const { locale, t } = useT();
  const now = useNow(readings);
  const kept = Math.round(now.kept * 100);
  const pulsing = slower === 1 && (Object.values(now.boards).some((board) => board.pulses) || circuit.parts.some((part) => { const modes = Object.values(part.options); return modes.includes("servo") || (part.values.hz > 20 && modes.includes("pwm")); }));
  return (
    <div className="circuit-run">
      <div className="circuit-runrow">
        <button type="button" className="button button-primary" onClick={() => onGoing(!going)}>{t(going ? "circuit.run.pause" : "circuit.run.go")}</button>
        <button type="button" className="button button-secondary" onClick={onRestart}>{t(now.breaks.length ? "circuit.run.repair" : "circuit.run.again")}</button>
        <Choice label={t("circuit.run.pace")} value={String(slower) as (typeof PACES)[number]} options={PACES.map((value) => ({ value, label: t(`circuit.run.pace.${value}`) }))} onChange={(value) => onSlower(Number(value))} />
      </div>
      <p className="build-hint circuit-time">{now.t > 0 && <>{t("circuit.run.time", { t: showAmount(now.t < 1 ? Number(now.t.toPrecision(2)) : Math.floor(now.t), "s", locale) })}{kept < 85 && going ? ` ${t("circuit.run.slow", { percent: Math.max(1, kept) })}` : ""}{pulsing ? ` ${t("circuit.run.averaged")}` : ""}</>}</p>
    </div>
  );
}

/** What broke, right under the drawing where it happened. */
function Broken({ readings, circuit, say }: { readings: Readings; circuit: Circuit; say: (message: Msg) => string }) {
  // Told once for each part: the list only changes when something else breaks.
  const list = useReading(readings, (now) => JSON.stringify(now.breaks.slice(0, 4)));
  const breaks = (JSON.parse(list) as Break[]).filter((item) => circuit.parts.some((part) => part.id === item.part));
  return <div role="alert">{breaks.map((item) => <p key={item.part} className="circuit-state is-bad">{say(brokeText(item))}</p>)}</div>;
}

/** What can be turned or pressed while it runs. */
const touchOf = (def: PartDef | undefined): (ValueDef | OptionDef)[] => (!def ? [] : def.look === "module" || def.group === "sense" ? [...def.values, ...def.options].filter((item) => item.live) : def.values.filter((item) => item.live && (item.key === "level" || item.key === "against")));
/** Buttons, switches, knobs and what the sensors sense: everything a person would touch while it runs. */
function TryIt({ circuit, names, pressed, onPress, onToggle, edit }: { circuit: Circuit; names: Map<string, string>; pressed: ReadonlySet<string>; onPress: (id: string, down: boolean) => void; onToggle: (id: string) => void; edit: Edit }) {
  const { t } = useT();
  const touch = circuit.parts.filter((part) => ["button", "switch", "tilt", "knob"].includes(part.kind) || touchOf(partDef(part.kind, circuit.own)).length > 0);
  if (!touch.length) return null;
  const holdOn = (part: CircuitPart) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => { if (event.button) return; event.currentTarget.setPointerCapture(event.pointerId); onPress(part.id, true); },
    onPointerUp: () => onPress(part.id, false), onPointerCancel: () => onPress(part.id, false), onBlur: () => onPress(part.id, false),
    onKeyDown: (event: React.KeyboardEvent) => { if (event.key === " " || event.key === "Enter") { event.preventDefault(); onPress(part.id, true); } },
    onKeyUp: (event: React.KeyboardEvent) => { event.preventDefault(); onPress(part.id, false); },
    // Screen readers and voice control send only a click, which cannot be held. For them it stays down until the next one.
    onClick: (event: React.MouseEvent) => { if (event.detail === 0) onPress(part.id, !pressed.has(part.id)); }, onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
  });
  return (
    <section className="circuit-try" aria-labelledby="circuit-try-title">
      <h2 id="circuit-try-title">{t("circuit.controls")}</h2>
      <div className="circuit-controls">
        {touch.map((part) => {
          const name = names.get(part.id) ?? "";
          if (part.kind === "button") return <button key={part.id} type="button" aria-pressed={pressed.has(part.id)} className={`button circuit-hold ${pressed.has(part.id) ? "button-primary" : "button-secondary"}`} {...holdOn(part)}>{t("circuit.controls.press", { part: name })}</button>;
          if (part.kind === "switch" || part.kind === "tilt") { const on = (part.options.closed ?? part.options.tilted) === "yes"; return <button key={part.id} type="button" className={`button ${on ? "button-primary" : "button-secondary"}`} aria-pressed={on} onClick={() => onToggle(part.id)}>{part.kind === "tilt" ? `${name}: ${t("circuit.option.tilted")}` : t(on ? "circuit.controls.on" : "circuit.controls.off", { part: name })}</button>; }
          const def = partDef(part.kind, circuit.own)!;
          const list = touchOf(def);
          const set = (key: string, value: string) => edit((now) => patch(now, part.id, (one) => ({ ...one, options: { ...one.options, [key]: value } })), `${part.id}:${key}`);
          if (part.kind === "knob" || !list.length) return def.values.filter((item) => item.live).map((item) => <Slider key={`${part.id}${item.key}`} def={item} label={name} value={part.values[item.key]} onChange={(value) => edit((now) => patch(now, part.id, (one) => ({ ...one, values: { ...one.values, [item.key]: value } })), `${part.id}:${item.key}`)} />);
          return list.map((item) => "values" in item ? <OptionField key={`${part.id}${item.key}`} def={item} label={`${name}: ${t(`circuit.option.${item.key}`)}`} value={part.options[item.key]} onChange={(value) => set(item.key, value)} />
            : <Slider key={`${part.id}${item.key}`} def={item} label={list.length > 1 || item.key === "against" ? `${name}: ${t(`circuit.value.${item.key}`)}` : name} value={part.values[item.key]} onChange={(value) => edit((now) => patch(now, part.id, (one) => ({ ...one, values: { ...one.values, [item.key]: value } })), `${part.id}:${item.key}`)} />);
        })}
      </div>
    </section>
  );
}

function Files({ circuit, page, onOpen, onNew, onMake, saved, children }: { circuit: Circuit; page: string; onOpen: (circuit: Circuit) => void; onNew: () => void; onMake: () => void; saved: Circuit | null; children: React.ReactNode }) {
  const { t } = useT();
  const [problem, setProblem] = useState(false);
  const [lost, setLost] = useState<string[]>([]);
  const [sure, setSure] = useState("");
  const [gone, setGone] = useState(0);
  // Read again after each save or delete.
  const list = useMemo(() => {
    void saved;
    void gone;
    try {
      return circuits.list(deviceShelf());
    } catch {
      return [];
    }
  }, [saved, gone]);
  async function upload(file: File | undefined) {
    if (!file) return;
    const text = file.size > 2_000_000 ? "" : await file.text().catch(() => "");
    const found = fromFile(text);
    setProblem(!found);
    setLost(found ? replaced(insideOf(text), found) : []);
    // Always a copy: another tab may hold a newer save of the same one.
    if (found) onOpen({ ...found, id: newId() });
  }
  return (
    <section className="panel build-files" aria-labelledby="circuit-files-title">
      <h2 id="circuit-files-title">{t("circuit.files")}</h2>
      <div className="build-row">
        {(circuit.parts.length > 0 || page !== "start") && <button type="button" className="button button-secondary" onClick={onNew}>{t("circuit.files.new")}</button>}
        {page === "desk" && <button type="button" className="button button-secondary" onClick={onMake}>{t("circuit.start.help")}</button>}
        {circuit.parts.length > 0 && <button type="button" className="button button-secondary" onClick={() => download(fileName(circuit.name, FILE_END), toFile(circuit), "application/json")}>{t("circuit.files.download")}</button>}
        <label className="button button-secondary build-upload"><input type="file" accept=".json,application/json" onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />{t("circuit.files.upload")}</label>
        {children}
      </div>
      {lost.length > 0 && <p className="build-problem" role="alert">{t("build.files.replaced", { count: lost.length, list: lost.slice(0, 8).join(", ") + (lost.length > 8 ? "…" : "") })}</p>}
      {problem && <p className="build-problem" role="alert">{t("circuit.files.bad")}</p>}
      <h3>{t("circuit.files.mine")}</h3>
      {list.length === 0 ? <p className="build-hint">{t("build.files.none")}</p> : (
        <ul className="build-list">
          {list.map((item) => (
            <li key={item.id}>
              <button type="button" className="button button-secondary" disabled={item.id === circuit.id} onClick={() => { const found = circuits.load(deviceShelf(), item.id); if (found) onOpen(found); else setProblem(true); }}>{t("build.files.open", { name: item.name })}{item.id === circuit.id ? ` (${t("build.files.now")})` : ""}</button>
              {item.id !== circuit.id && (
                <button type="button" className="button button-secondary" aria-label={sure === item.id ? `${t("build.files.confirm")}: ${item.name}` : t("build.files.delete", { name: item.name })} onBlur={() => setSure("")} onClick={() => {
                  if (sure !== item.id) return setSure(item.id);
                  circuits.remove(deviceShelf(), item.id);
                  setSure("");
                  setGone(gone + 1);
                }}>{sure === item.id ? t("build.files.confirm") : "×"}</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A module, and the board to try it with. */
function DemoPick({ onOpen }: { onOpen: (kind: string, board: DemoBoard) => void }) {
  const { t } = useT();
  const [kind, setKind] = useState(DEMOS[0]);
  return (
    <div className="code-row">
      <Choice label={t("circuit.start.module")} value={kind} onChange={setKind}>{DEMOS.map((item) => <option key={item} value={item}>{t(`circuit.part.${item}`)}</option>)}</Choice>
      {(["uno", "pico"] as const).map((board) => <button key={board} type="button" className="button button-secondary" onClick={() => onOpen(kind, board)}>{t("circuit.demo.with", { board: t(`circuit.part.${board}`) })}</button>)}
    </div>
  );
}
