"use client";

import { useState } from "react";
import { nice } from "@/lib/build/format";
import { partDef, PIN_MODES, type PartDef } from "@/lib/circuit/catalog";
import { hasRadio, TEXTS } from "@/lib/air/room";
import { LIMITS, patch } from "@/lib/circuit/clean";
import { pinName, showAmount } from "@/lib/circuit/format";
import { runsCode } from "@/lib/circuit/graph";
import { pinOf, type Circuit, type CircuitPart, type Unit } from "@/lib/circuit/types";
import { wireFlows } from "@/lib/circuit/view";
import { DEMOS, type DemoBoard } from "@/lib/circuit/modules/demos";
import { example } from "@/lib/code/examples";
import { atomicNumber, elementFacts, elementStructure } from "@/lib/inside/elements";
import { exampleAtom } from "@/lib/inside/structures";
import { Choice } from "../build/fields";
import ElementCard from "../ElementCard";
import { useT } from "../LocaleProvider";
import Structure3D from "../Structure3D";
import type { Chosen } from "./CircuitView";
import { TextFields } from "./AirPanel";
import { AmountField, OptionField, PinChoice, pinsOf, Slider } from "./fields";
import { ShownNow } from "./screens";
import { useNow, type Readings } from "./useLive";

export type Edit = (make: (now: Circuit) => Circuit, tag?: string) => void;
interface Props {
  circuit: Circuit;
  names: Map<string, string>;
  readings: Readings;
  edit: Edit;
  onChoose: (chosen: Chosen) => void;
  onJoin: (a: string, b: string) => void;
  onDelete: (chosen: Chosen) => void;
  onCopy: (id: string) => void;
  onOwn: (id: string) => void;
  onDemo: (kind: string, board: DemoBoard) => void;
}

/** A person picking a part from a list does not have to find it on the desk. */
export default function PartPanel(props: Props & { chosen: Chosen }) {
  const { t } = useT();
  const { circuit, names, chosen, onChoose } = props;
  const part = chosen && "part" in chosen ? circuit.parts.find((item) => item.id === chosen.part) : undefined;
  const wire = chosen && "wire" in chosen ? circuit.wires.find((item) => item.id === chosen.wire) : undefined;
  return (
    <section className="panel circuit-chosen" aria-label={t("circuit.chosen.parts")}>
      <Choice label={t("circuit.chosen.parts")} value={part?.id ?? ""} onChange={(id) => onChoose(id ? { part: id } : null)}>
        <option value="">…</option>
        {circuit.parts.map((item) => <option key={item.id} value={item.id}>{names.get(item.id)}</option>)}
      </Choice>
      {(part || wire) && <h2>{part ? names.get(part.id) : t("circuit.wire.title")}</h2>}
      {part ? <OnePart key={part.id} {...props} part={part} /> : wire ? <OneWire {...props} id={wire.id} /> : <p className="build-hint">{t("circuit.chosen.none")}</p>}
    </section>
  );
}

function OneWire({ circuit, names, readings, onDelete, id }: Props & { id: string }) {
  const { locale, t } = useT();
  const now = useNow(readings);
  const wire = circuit.wires.find((item) => item.id === id)!;
  const flow = wireFlows(circuit, now.parts).get(id);
  const say = (ref: string) => { const [owner, pin] = pinOf(ref); const part = circuit.parts.find((item) => item.id === owner)!; return t("circuit.pinOf", { pin: pinName(circuit, part, pin, t), part: names.get(owner) ?? "" }); };
  return (
    <>
      <p>{t("circuit.view.wire", { a: say(wire.a), b: say(wire.b) })}</p>
      {flow && <dl className="build-facts"><Fact name={t("circuit.value.volts")} value={showAmount(flow.volts, "V", locale)} /><Fact name={t("circuit.chosen.through")} value={showAmount(Math.abs(flow.amps), "A", locale)} /></dl>}
      <button type="button" className="button button-secondary" onClick={() => onDelete({ wire: id })}>{t("circuit.wire.remove")}</button>
    </>
  );
}

const Fact = ({ name, value, bad }: { name: string; value: string; bad?: boolean }) => <div className={bad ? "is-bad" : undefined}><dt>{name}</dt><dd>{value}</dd></div>;

function OnePart({ circuit, names, readings, edit, onJoin, onDelete, onCopy, onOwn, onDemo, part }: Props & { part: CircuitPart }) {
  const { locale, t } = useT();
  const def = partDef(part.kind, circuit.own)!;
  const [mine, setMine] = useState("");
  const [other, setOther] = useState("");
  const [inside, setInside] = useState(false);
  const pins = pinsOf(circuit, part, t);
  const value = (key: string, next: number) => edit((now) => patch(now, part.id, (item) => ({ ...item, values: { ...item.values, [key]: next } })), `${part.id}:${key}`);
  const option = (key: string, next: string) => edit((now) => patch(now, part.id, (item) => ({ ...item, options: { ...item.options, [key]: next }, ...(key === "by" && next === "code" && !item.code?.trim() ? { code: example("blink", locale, part.kind) } : {}) })));
  const coded = runsCode(part);
  const board = def.group === "board";
  const modes = new Set(pins.map((pin) => part.options[pin.id]));
  const radio = hasRadio(part);
  const values = def.values.filter((item) => ((item.key !== "metres" && item.key !== "walls") || !board || (coded && radio)) && (!board || item.key === "metres" || item.key === "walls" || (!coded && (item.key === "angle" ? modes.has("servo") : modes.has("pwm")))));
  const wires = circuit.wires.filter((wire) => pinOf(wire.a)[0] === part.id || pinOf(wire.b)[0] === part.id);
  const joined = new Set(wires.flatMap((wire) => [wire.a, wire.b]));
  const programmable = pins.filter((pin) => pin.role === "both");
  const mode = (pin: { id: string; name: string }) => <Choice key={pin.id} label={pin.name} value={part.options[pin.id] ?? "read"} options={PIN_MODES.map((item) => ({ value: item, label: t(`circuit.mode.${item}`) }))} onChange={(next) => option(pin.id, next)} />;
  const from = mine || `${part.id}.${pins[0]?.id}`;
  const level = def.group === "own" ? "own" : def.level ?? "works";
  const say = (ref: string) => { const [owner, pin] = pinOf(ref); const item = circuit.parts.find((entry) => entry.id === owner); return item ? t("circuit.pinOf", { pin: pinsOf(circuit, item, t).find((entry) => entry.id === pin)?.name ?? pin, part: names.get(owner) ?? "" }) : ""; };
  return (
    <>
      <LiveFacts part={part} def={def} readings={readings} />
      {def.values.length + def.options.length > 0 && (
        <div className="build-fields">
          {values.map((item) => (item.live && item.unit !== "V" && item.unit !== "A" ? <Slider key={item.key} def={item} label={t(`circuit.value.${item.key}`)} value={part.values[item.key]} onChange={(next) => value(item.key, next)} /> : <AmountField key={item.key} label={t(`circuit.value.${item.key}`)} value={part.values[item.key]} unit={item.unit} min={item.min} max={item.max} onChange={(next) => value(item.key, next)} />))}
          {def.options.map((item) => <OptionField key={item.key} def={item} value={part.options[item.key]} onChange={(next) => option(item.key, next)} />)}
        </div>
      )}
      {part.kind in TEXTS && <TextFields part={part} edit={edit} />}
      {part.kind in TEXTS && <button type="button" className="button button-secondary" onClick={() => document.getElementById("circuit-air")?.scrollIntoView({ block: "start" })}>{t("circuit.wifi.title")}</button>}
      {coded && <button type="button" className="button button-secondary" onClick={() => { const code = document.getElementById("circuit-code"); code?.scrollIntoView({ block: "start" }); code?.querySelector("textarea")?.focus({ preventScroll: true }); }}>{t("code.go")}</button>}
      {board && !coded && (
        <div className="circuit-modes">
          <h3>{t("circuit.chosen.modes")}</h3>
          <p className="build-hint">{t("circuit.chosen.modesNote")}</p>
          <div className="build-fields">{programmable.filter((pin) => joined.has(`${part.id}.${pin.id}`)).map(mode)}</div>
        </div>
      )}

      {pins.length > 0 && <>
      <h3>{t("circuit.chosen.wires")}</h3>
      <ul className="circuit-wires">
        {wires.map((wire) => { const here = pinOf(wire.a)[0] === part.id; const [a, b] = here ? [wire.a, wire.b] : [wire.b, wire.a]; return <li key={wire.id}><span>{pins.find((pin) => pin.id === pinOf(a)[1])?.name} → {say(b)}</span><button type="button" className="button button-secondary circuit-icon" aria-label={t("circuit.chosen.cut", { pin: say(b) })} onClick={() => onDelete({ wire: wire.id })}><span aria-hidden="true">×</span></button></li>; })}
      </ul>
      <div className="circuit-join">
        <Choice label={t("circuit.chosen.from")} value={from} options={pins.map((pin) => ({ value: `${part.id}.${pin.id}`, label: pin.name }))} onChange={setMine} />
        <PinChoice label={t("circuit.chosen.to")} circuit={circuit} names={names} value={other} onChange={setOther} />
        <button type="button" className="button button-primary" disabled={!other || other === from} onClick={() => { onJoin(from, other); setOther(""); }}>{t("circuit.chosen.join")}</button>
      </div>
      </>}

      {DEMOS.includes(part.kind) && (
        <>
          <h3>{t("circuit.demo.title")}</h3>
          <div className="build-row">{(["uno", "pico"] as const).map((item) => <button key={item} type="button" className="button button-secondary" onClick={() => onDemo(part.kind, item)}>{t("circuit.demo.with", { board: t(`circuit.part.${item}`) })}</button>)}</div>
        </>
      )}
      <details className="circuit-more">
        <summary>{t("circuit.chosen.name")}</summary>
        <input className="input" aria-label={t("circuit.chosen.name")} value={part.name} maxLength={LIMITS.name} autoComplete="off" onChange={(event) => edit((now) => patch(now, part.id, (item) => ({ ...item, name: event.target.value })), `${part.id}:name`)} />
      </details>
      <p className="build-hint">
        <strong>{t(`circuit.level.${level}`)}.</strong> {t(`circuit.level.${level}.copy`)}{" "}
        {def.sheet && <a href={def.sheet.url} target="_blank" rel="noreferrer">{t("circuit.sheet", { name: def.sheet.label })}</a>}
      </p>
      {part.kind === "lithium" && <p className="build-safety">{t("circuit.safety")}</p>}
      <div className="build-row">
        {def.group === "own" && <button type="button" className="button button-secondary" onClick={() => onOwn(part.kind.slice(4))}>{t("circuit.own.edit")}</button>}
        {(def.group !== "own" || def.moves) && <button type="button" className="button button-secondary" aria-expanded={inside} onClick={() => setInside(!inside)}>{t("circuit.chosen.inside")}</button>}
        <button type="button" className="button button-secondary" onClick={() => edit((now) => patch(now, part.id, (item) => ({ ...item, turn: ((item.turn + 90) % 360) as CircuitPart["turn"] })))}>{t("circuit.chosen.turn")}</button>
        <button type="button" className="button button-secondary" disabled={circuit.parts.length >= LIMITS.parts} onClick={() => onCopy(part.id)}>{t("circuit.chosen.copy")}</button>
        <button type="button" className="button button-secondary" onClick={() => onDelete({ part: part.id })}>{t("circuit.chosen.delete")}</button>
      </div>
      {inside && <Inside def={def} />}
    </>
  );
}

const READ: [key: string, unit: Unit][] = [["rpm", "rpm"], ["torque", "N·m"], ["angle", "°"], ["light", "%"], ["limit", "A"], ["gate", "V"], ["ohms", "Ω"], ["flows", "A"], ["warm", "%"]];
/** What pushes or turns by its own numbers has units of its own. */
const moveReads = (def: PartDef): [key: string, unit: Unit][] => { const { unit } = def.values[0]; const turns = unit === "N·m"; return [["push", unit], ["needs", unit], ["allowed", unit], ["held", unit], ["way", turns ? "°" : "mm"]]; };
/** In the order of what a person should know first. */
const STATES: [key: string, bad: boolean][] = [["blown", true], ["tripped", true], ["jammed", true], ["stuck", true], ["slips", true], ["low", true], ["unarmed", true], ["lost", true], ["short", true], ["asleep", true], ["limiting", true], ["sound", false], ["pulled", false], ["speeding", false], ["on", false]];
const STATE_WORD: Record<string, string> = { sound: "beeping" };

function LiveFacts({ part, def, readings }: { part: CircuitPart; def: PartDef; readings: Readings }) {
  const { locale, t } = useT();
  const now = useNow(readings);
  const state = now.parts[part.id];
  if (!state || now.stuck || !def.pins(part).length) return null;
  const amount = (n: number, unit: Unit) => showAmount(n, unit, locale);
  if (state.broken) return <p className="build-problem">{t("circuit.chosen.broken")}</p>;
  const { read } = state;
  const pins = def.pins(part);
  const [plus, minus] = [def.plus ?? pins.find((pin) => pin.role === "plus")?.id, def.minus ?? pins.find((pin) => pin.role === "minus")?.id].map((id) => pins.findIndex((pin) => pin.id === id));
  const plugged = part.options.usb === "yes";
  // Heat inside is only worked out for parts that are simulated in full.
  const whole = def.level !== "limits";
  const across = plugged ? null : pins.length === 2 ? Math.abs(state.volts[0] - state.volts[1]) : plus >= 0 && minus >= 0 ? state.volts[plus] - state.volts[minus] : null;
  const through = pins.length === 2 ? Math.abs(state.amps[0]) : Math.max(...state.amps.map(Math.abs));
  // One that strains towards an angle says so. `stuck` is for the one that is held where it already is.
  const words = STATES.filter(([key]) => read[key] === 1 && !(key === "stuck" && read.jammed === 1)).slice(0, 2);
  return (
    <div className="circuit-now">
      <h3>{t("circuit.chosen.now")}</h3>
      {words.map(([key, bad]) => <p key={key} className={bad ? "circuit-state is-bad" : "circuit-state"}>{t(`circuit.state.${STATE_WORD[key] ?? key}`)}</p>)}
      <dl className="build-facts">
        {across !== null && <Fact name={t("circuit.chosen.across")} value={amount(across, "V")} />}
        <Fact name={t("circuit.chosen.through")} value={amount(through, "A")} />
        {[...READ, ...(def.moves ? moveReads(def) : [])].map(([key, unit]) => (read[key] === undefined ? null : <Fact key={key} name={t(`circuit.read.${key}`)} value={amount(key === "light" ? read.light * 100 : key === "rpm" ? Math.abs(read.rpm) : read[key], unit)} />))}
        {whole && <Fact name={t("circuit.chosen.heat")} value={amount(state.watts, "W")} />}
        {whole && <Fact name={state.temp > 60 ? t("circuit.hot") : t("circuit.chosen.temp")} value={`${nice(Math.round(state.temp), locale)} °C`} bad={state.temp > 60} />}
      </dl>
      {state.show && state.show !== "same" && <ShownNow shown={state.show} />}
    </div>
  );
}

/** What it is made of, down to the atom, and why that makes it work. */
function Inside({ def }: { def: PartDef }) {
  const { locale, t } = useT();
  const nameOf = (item: string) => elementFacts(atomicNumber(item)!, locale).name;
  const [symbol, setSymbol] = useState(def.inside[0]);
  const [atom, setAtom] = useState<number | null>(null);
  const structure = elementStructure(symbol);
  const at = atom ?? exampleAtom(structure, symbol);
  const own = `${symbol}.${def.moves ?? def.kind}`;
  return (
    <div className="build-inside">
      <h3>{t("circuit.inside.title")}</h3>
      {def.inside.length > 1 && <div className="build-row">{def.inside.map((item) => <button key={item} type="button" className="button button-secondary" aria-pressed={item === symbol} onClick={() => { setSymbol(item); setAtom(null); }}>{nameOf(item)}</button>)}</div>}
      <p>{t(`circuit.inside.${["Mn.ntc", "C.polyfuse", "C.oled", "Ni.warms"].includes(own) ? own : symbol}`)}</p>
      <Structure3D structure={structure} label={nameOf(symbol)} selected={at} onSelect={setAtom} />
      <ElementCard symbol={structure.atoms[at].el} structure={structure} atomIndex={at} heading="h3" />
    </div>
  );
}
