"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Checked } from "@/lib/board/check";
import { withMaker } from "@/lib/board/doc";
import type { Foot } from "@/lib/board/footprints";
import { safeName } from "@/lib/board/gerber";
import { groundOf, withLayers, type Finished } from "@/lib/board/make";
import { MAKERS, thicknesses } from "@/lib/board/makers";
import type { Laid } from "@/lib/board/netlist";
import { placement, shopping, table, valueOf, type Buy } from "@/lib/board/parts";
import { LAYERS, type Board, type Maker } from "@/lib/board/types";
import { zip } from "@/lib/board/zip";
import { plateFrom } from "@/lib/build/fromBoard";
import { nice } from "@/lib/build/format";
import { saveDesign } from "@/lib/build/store";
import { newId } from "@/lib/circuit/doc";
import { showAmount } from "@/lib/circuit/format";
import { runsCode } from "@/lib/circuit/graph";
import type { Circuit } from "@/lib/circuit/types";
import { download } from "@/lib/download";
import { deviceShelf } from "@/lib/shelf";
import { Choice, NumberField, Tick } from "../../build/fields";
import { handOver } from "@/lib/handover";
import { useT } from "../../LocaleProvider";
import type { Code } from "../useCode";
import type { Picked } from "./BoardView";

type T = ReturnType<typeof useT>["t"];
type Change = (make: (board: Board) => Board, tag?: string) => boolean;
const M3 = 3.2;

export function footWords(foot: Pick<Foot, "id" | "label" | "off" | "pads" | "coils">, t: T): string {
  if (foot.coils || foot.off) return t(`board.foot.${foot.id}`);
  return t(foot.pads.some((pad) => pad.hole) ? "board.foot.legs" : "board.foot.flat", { label: foot.label });
}

/** Code that is written but not on its board yet does nothing, so nothing flows and tracks would come out too thin. */
export function Unloaded({ circuit, code }: { circuit: Circuit; code: Code }) {
  const { t } = useT();
  const parts = circuit.parts.filter((part) => runsCode(part) && part.code?.trim() && code.loaded.get(part.id) !== part.code);
  const wrong = parts.some((part) => { const answer = code.answers.get(part.id); return answer && answer.code === part.code && !answer.program; });
  const busy = code.waiting.length > 0;
  return (
    <div className="build-problem-box board-unloaded" role="status">
      <p>{t(wrong ? "board.code.wrong" : "board.code")}</p>
      {!wrong && <button type="button" className="button button-primary" disabled={busy} onClick={() => parts.forEach((part) => code.upload(part))}>{t(busy ? "board.code.busy" : "board.code.upload")}</button>}
    </div>
  );
}

export function Settings({ circuit, board, laid, change, again, layerName, busy }: { circuit: Circuit; board: Board; laid: Laid; change: Change; again: (board: Board) => void; layerName: (layer: number) => string; busy: boolean }) {
  const { locale, t } = useT();
  const words = locale === "es" ? "es" : "en-US";
  const maker = MAKERS[board.maker];
  const ground = groundOf(circuit);
  const [W, H] = board.shape === "round" ? [board.size[0], board.size[0]] : board.size;
  const corners = () => { const far = 4; const spots: [number, number][] = board.shape === "round" ? [45, 135, 225, 315].map((a) => [Math.cos((a * Math.PI) / 180) * (W / 2 - far), Math.sin((a * Math.PI) / 180) * (W / 2 - far)]) : [[-W / 2 + far, -H / 2 + far], [W / 2 - far, -H / 2 + far], [W / 2 - far, H / 2 - far], [-W / 2 + far, H / 2 - far]]; return spots.map((at) => ({ id: newId(), at: at.map((n) => Math.round(n * 100) / 100) as [number, number], across: M3 })); };
  const copper = maker.copper.includes(board.copper) ? maker.copper : [...maker.copper, board.copper].sort((a, b) => a - b);
  const thick = [...new Set([...thicknesses(board), board.thick])].sort((a, b) => a - b);
  // One turned plate fills the whole side of a board with coils, and would brake the motor.
  const fillable = ground && !laid.coils.length;
  return (
    <>
      <h2>{t("board.set.title")}</h2>
      {!board.only && <Choice label={t("board.set.style")} value={board.style} options={(["easy", "small"] as const).map((value) => ({ value, label: t(`board.set.style.${value}`) }))} hint={t("board.set.style.hint")} onChange={(style) => again({ ...board, style, places: {}, grows: true })} />}
      <Choice label={t("board.set.maker")} value={board.maker} options={(Object.keys(MAKERS) as Maker[]).map((value) => ({ value, label: MAKERS[value].name }))} onChange={(value) => change((now) => withMaker(now, { maker: value }))} />
      <div className="board-two">
        <Choice label={t("board.set.layers")} value={String(board.layers)} options={LAYERS.map((n) => ({ value: String(n), label: String(n) }))} onChange={(value) => change((now) => withLayers(now, Number(value) as Board["layers"], laid.items))} />
        <Choice label={t("board.set.thick")} value={String(board.thick)} options={thick.map((mm) => ({ value: String(mm), label: `${mm} mm` }))} onChange={(value) => change((now) => ({ ...now, thick: Number(value) }))} />
        <Choice label={t("board.set.copper")} value={String(board.copper)} options={copper.map((um) => ({ value: String(um), label: t("board.set.copper.value", { um, oz: Math.round((um / 35) * 10) / 10 }) }))} onChange={(value) => change((now) => withMaker(now, { copper: Number(value) }))} />
        <Choice label={t("board.set.shape")} value={board.shape} options={(["rect", "round"] as const).map((value) => ({ value, label: t(`board.set.shape.${value}`) }))} onChange={(shape) => change((now) => ({ ...now, shape, middle: shape === "round" ? now.middle : 0, size: shape === "round" ? [Math.ceil(Math.hypot(...now.size)), Math.ceil(Math.hypot(...now.size))] : now.size }))} />
        <NumberField label={t(board.shape === "round" ? "board.set.across" : "board.set.wide")} value={W} min={3} max={600} onChange={(mm) => change((now) => ({ ...now, grows: false, size: now.shape === "round" ? [mm, mm] : [mm, now.size[1]] }), "wide")} />
        {board.shape === "rect" && <NumberField label={t("board.set.high")} value={H} min={3} max={600} onChange={(mm) => change((now) => ({ ...now, grows: false, size: [now.size[0], mm] }), "high")} />}
        {board.shape === "rect" ? <NumberField label={t("board.set.corner")} value={board.corner} min={0} max={Math.min(W, H) / 2} onChange={(corner) => change((now) => ({ ...now, corner }), "corner")} /> : <NumberField label={t("board.set.middle")} value={board.middle} min={0} max={Math.max(0, W - 1)} onChange={(middle) => change((now) => ({ ...now, middle }), "middle")} />}
      </div>
      {!board.only && <Tick label={t("board.set.grows")} checked={board.grows} onChange={(grows) => change((now) => ({ ...now, grows }))} />}
      {fillable && Array.from({ length: board.layers }, (_, k) => k).map((k) => <Tick key={k} label={t("board.set.fill", { layer: layerName(k) })} checked={board.fills.some((fill) => fill.layer === k)} onChange={(on) => change((now) => ({ ...now, fills: on ? [...now.fills.filter((fill) => fill.layer !== k), { layer: k, pin: ground }] : now.fills.filter((fill) => fill.layer !== k) }))} />)}
      {fillable && <p className="build-hint">{t("board.set.fill.hint")}</p>}
      <div className="build-row"><button type="button" className="button button-secondary" disabled={busy || board.holes.length > 50} onClick={() => change((now) => ({ ...now, holes: corners() }))}>{t("board.set.holes")}</button></div>
      <details>
        <summary>{t("board.set.more")}</summary>
        <div className="board-two">
          <NumberField label={t("board.set.width")} value={board.width} min={0.05} max={10} onChange={(width) => change((now) => ({ ...now, width }), "width")} />
          <NumberField label={t("board.set.gap")} value={board.gap} min={0.05} max={5} onChange={(gap) => change((now) => ({ ...now, gap }), "gap")} />
          <NumberField label={t("board.set.warmer")} value={board.warmer} min={5} max={60} onChange={(warmer) => change((now) => ({ ...now, warmer }), "warmer")} />
        </div>
      </details>
      <p className="build-hint"><a href={maker.url} target="_blank" rel="noopener noreferrer">{t("board.set.limits", { maker: maker.name, date: maker.read })}</a></p>
      {maker.finer && <p className="build-hint">{t("board.set.finer", { maker: maker.name, track: nice(maker.finer.track, words), gap: nice(maker.finer.gap, words), hole: nice(maker.finer.hole, words) })}</p>}
    </>
  );
}

/** A track, a hole between layers or a screw hole that was picked. */
export function Bit({ board, picked, made, change, onDelete, layerName, words }: { board: Board; picked: Exclude<Picked, null | { item: string }>; made: Checked | null; change: Change; onDelete: () => void; layerName: (layer: number) => string; words: string }) {
  const { t } = useT();
  const track = "track" in picked ? board.tracks.find((item) => item.id === picked.track) : undefined;
  const via = "via" in picked ? board.vias.find((item) => item.id === picked.via) : undefined;
  const hole = "hole" in picked ? board.holes.find((item) => item.id === picked.hole) : undefined;
  const now = track && made?.tracks.get(track.id);
  const set = <K extends "tracks" | "vias" | "holes">(list: K, id: string, more: Partial<Board[K][number]>, tag: string) => change((board) => ({ ...board, [list]: board[list].map((item) => (item.id === id ? { ...item, ...more } : item)) }), tag);
  if (!track && !via && !hole) return <p className="build-hint">{t("board.gone")}</p>;
  return (
    <>
      <h2>{t(track ? "board.track" : via ? "board.via" : "board.hole")}</h2>
      {track && <NumberField label={t("board.track.width")} value={track.width} min={0.05} max={20} onChange={(width) => set("tracks", track.id, { width }, `${track.id}:w`)} />}
      {track && board.layers > 1 && <Choice label={t("board.layer")} value={String(track.layer)} options={Array.from({ length: board.layers }, (_, k) => ({ value: String(k), label: layerName(k) }))} onChange={(value) => set("tracks", track.id, { layer: Number(value) }, "")} />}
      {now && now.amps > 0 && <p>{t("board.track.now", { amps: showAmount(now.amps, "A", words), warmer: nice(now.warmer, words), volts: showAmount(now.amps * now.ohms, "V", words) })}</p>}
      {via && <NumberField label={t("board.via.hole")} value={via.hole} min={0.1} max={6} onChange={(size) => set("vias", via.id, { hole: size, across: Math.max(via.across, size + 0.3) }, `${via.id}:h`)} />}
      {hole && <NumberField label={t("board.hole.across")} value={hole.across} min={0.5} max={30} onChange={(across) => set("holes", hole.id, { across }, `${hole.id}:a`)} />}
      <div className="build-row">
        {track && <button type="button" className="button button-secondary" onClick={() => change((board) => ({ ...board, vias: [...board.vias, { id: newId(), at: track.points[track.points.length - 1], hole: 0.3, across: 0.7 }] }))} disabled={board.layers === 1}>{t("board.track.via")}</button>}
        <button type="button" className="button button-secondary" onClick={onDelete}>{t("board.delete")}</button>
      </div>
    </>
  );
}

export function Facts({ board, laid, made, words }: { board: Board; laid: Laid; made: Checked; words: string }) {
  const { t } = useT();
  const [W, H] = board.shape === "round" ? [board.size[0], board.size[0]] : board.size;
  const tracks = [...made.tracks.values()];
  const warm = tracks.reduce((best, item) => (item.warmer > (best?.warmer ?? 0) ? item : best), tracks[0]);
  const lost = Math.max(0, ...tracks.map((item) => item.amps * item.ohms));
  const hard = Math.max(1, ...laid.items.map((item) => item.foot.hard));
  const rows: [string, string][] = [
    ["size", board.shape === "round" ? `Ø ${nice(W, words)} mm` : `${nice(W, words)} × ${nice(H, words)} mm`],
    ["parts", nice(laid.items.filter((item) => !item.foot.coils).length, words)],
    ["missing", nice(made.open.length, words)],
    ["warm", warm?.warmer > 0.05 ? t("board.fact.warm.value", { c: nice(warm.warmer, words), amps: showAmount(warm.amps, "A", words) }) : t("board.fact.none")],
    ["lost", showAmount(lost, "V", words)],
    ["solder", t(`board.fact.solder.${hard}`)],
  ];
  return <dl className="build-facts">{rows.map(([key, value]) => <div key={key}><dt>{t(`board.fact.${key}`)}</dt><dd>{value}</dd></div>)}</dl>;
}

/** What was added beside the chips, and why. Someone who has never made a board would not know to ask. */
export function Needs({ laid, circuit, words }: { laid: Laid; circuit: Circuit; words: string }) {
  const { t } = useT();
  const added = laid.items.filter((item) => item.need);
  const away = laid.items.filter((item) => item.foot.off);
  if (!added.length && !away.length) return null;
  return (
    <section className="panel" aria-labelledby="board-needs-title">
      <h2 id="board-needs-title">{t("board.needs.title")}</h2>
      <ul className="build-notes">
        {added.map((item) => <li key={item.id}><strong>{item.mark}</strong> {t(`board.need.${item.need!.why}`, { value: valueOf(item, circuit, words), chip: laid.items.find((other) => other.id === item.need!.chip)?.mark ?? "" })}</li>)}
        {away.length > 0 && <li>{t("board.needs.away", { list: away.map((item) => item.mark).join(", ") })}</li>}
      </ul>
    </section>
  );
}

/** The files for the maker, and the list of parts to buy. */
export function Order({ circuit, board, laid, names, words, bad, ready, finished, onFiles, pin }: { circuit: Circuit; board: Board; laid: Laid; names: Map<string, string>; words: string; bad: number; ready: boolean; finished: Finished | null; onFiles: () => void; pin: (ref: string) => string }) {
  const { t } = useT();
  const maker = MAKERS[board.maker];
  const list = shopping(laid, circuit, names, { cap: t("circuit.part.cap"), resistor: t("circuit.part.resistor") }, words);
  const file = safeName(circuit.name);
  const called = (item: Buy) => (item.helper || item.kind.startsWith("own:") ? item.name : t(`circuit.part.${item.kind}`));
  const shape = (item: Buy) => footWords(laid.items.find((one) => one.id === item.items[0])!.foot, t);
  const proof = finished?.proof;
  return (
    <section className="panel" aria-labelledby="board-order-title">
      <h2 id="board-order-title">{t("board.order.title")}</h2>
      <p>{t("board.order.copy", { maker: maker.name })}</p>
      {bad > 0 && <p className="build-problem">{t("board.order.bad")}</p>}
      <div className="build-row"><button type="button" className={`button ${bad ? "button-secondary" : "button-primary"}`} disabled={!ready} onClick={onFiles}>{t("board.order.files")}</button></div>
      <div role="status">
        {proof && (proof.ok ? (
          <>
            <p className="circuit-state">{t("board.proof.ok", { count: finished!.files.length })}</p>
            <div className="build-row"><button type="button" className="button button-primary" onClick={() => download(`${file}-gerber.zip`, zip(finished!.files), "application/zip")}>{t("board.order.zip")}</button></div>
            <ol className="board-steps">
              <li>{t("board.order.step1", { maker: maker.name })}</li>
              <li>{t("board.order.step2", { layers: board.layers, thick: nice(board.thick, words), oz: Math.round((board.copper / 35) * 10) / 10 })}{board.layers > 2 ? ` ${t("board.order.inner", { um: nice(board.inner, words) })}` : ""}</li>
              <li>{t("board.order.step3")}</li>
            </ol>
          </>
        ) : <p className="circuit-state is-bad">{proof.shorts.length ? t("board.proof.short", { a: pin(proof.shorts[0][0]), b: pin(proof.shorts[0][1]) }) : proof.opens.length ? t("board.proof.open", { a: pin(proof.opens[0][0]), b: pin(proof.opens[0][1]) }) : t("board.proof.other")} {t(bad ? "board.proof.yours" : "board.proof.ours")}</p>)}
      </div>
      {list.length > 0 && (
        <>
          <h3>{t("board.buy.title")}</h3>
          <div className="board-scroll" tabIndex={0} role="region" aria-label={t("board.buy.title")}>
            <table className="board-table">
              <thead><tr>{["count", "what", "value", "shape", "marks"].map((key) => <th key={key} scope="col">{t(`board.buy.${key}`)}</th>)}</tr></thead>
              <tbody>{list.map((item) => <tr key={item.items[0]}><td>{item.items.length}</td><td>{called(item)}</td><td>{item.value}</td><td>{shape(item)}</td><td>{item.marks.join(", ")}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="build-row">
            <button type="button" className="button button-secondary" onClick={() => download(`${file}-parts.csv`, table([["Quantity", "Comment", "Value", "Footprint", "Designator"], ...list.map((item) => [String(item.items.length), called(item), item.value, shape(item), item.marks.join(" ")])]), "text/csv")}>{t("board.buy.csv")}</button>
            <button type="button" className="button button-secondary" onClick={() => download(`${file}-placement.csv`, placement(laid), "text/csv")}>{t("board.buy.place")}</button>
          </div>
          <p className="build-hint">{t("board.buy.note")}</p>
        </>
      )}
    </section>
  );
}

/** The board, with a box around it, for the Build page. */
export function ToBuild({ circuit, laid }: { circuit: Circuit; laid: Laid }) {
  const { t } = useT();
  const router = useRouter();
  const [failed, setFailed] = useState("");
  function send() {
    try {
      const made = plateFrom(circuit.name, laid, t);
      if (!made) return setFailed("board.build.size");
      const how = saveDesign(deviceShelf(), made, Date.now());
      if (how === "saved") { handOver("build", made.id); router.push("/build"); }
      else setFailed(`motion.use.save.build.${how}`);
    } catch {
      setFailed("motion.use.save.build.blocked");
    }
  }
  return (
    <div className="board-more">
      <p>{t("board.build.copy")}</p>
      <div className="build-row"><button type="button" className="button button-secondary" onClick={send}>{t("board.build")}</button></div>
      {failed && <p className="build-problem" role="alert">{t(failed)}</p>}
    </div>
  );
}
export function Drop({ onDrop }: { onDrop: () => void }) {
  const { t } = useT();
  const [sure, setSure] = useState(false);
  return <div className="build-row"><button type="button" className="button button-secondary" onBlur={() => setSure(false)} onClick={() => (sure ? onDrop() : setSure(true))}>{t(sure ? "board.drop.sure" : "board.drop")}</button></div>;
}
