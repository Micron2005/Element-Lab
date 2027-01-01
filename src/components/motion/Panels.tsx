"use client";

import { useState } from "react";
import { FORCE_UNITS, TORQUE_UNITS, unitsFor } from "@/lib/motion/agrees";
import { ELECTRIC, FAMILIES, FAMILY_NAMES, blank, fromItem, itemOf, jobsFor, needsOf, SUPPLY_LIMITS, type BoughtDesign, type Family } from "@/lib/motion/bought";
import { ENGINE_LIMITS, fitJob, HOLD, isWhole, MOTOR_LIMITS, PULL, PULL_LIMITS, ROUND_LIMITS, STEP_LIMITS, SWING_LIMITS, VOICE } from "@/lib/motion/doc";
import { factorOf } from "@/lib/motion/flat";
import { LIBRARY } from "@/lib/motion/library";
import { fitTracks } from "@/lib/motion/motor";
import { resized } from "@/lib/motion/size";
import type { Design, EngineDesign, Grade, Job, MotorDesign } from "@/lib/motion/types";
import { Choice, NumberField, Tick } from "../build/fields";
import { useT } from "../LocaleProvider";
import JobFields, { type Set } from "./JobFields";

export type Edit = (make: (now: Design) => Design, tag?: string) => void;
const GRADES: readonly Grade[] = ["N35", "N42", "N42SH", "N52", "SmCo", "ferrite"];
const COOL = ["still", "open", "fan", "metal"] as const;

function Group({ id, open, onOpen, children }: { id: string; open: string; onOpen: (id: string) => void; children: React.ReactNode }) {
  const { t } = useT();
  const shown = open === id;
  return (
    <section className="panel motion-group" id={`motion-${id}`}>
      <h2><button type="button" aria-expanded={shown} aria-controls={`motion-${id}-in`} onClick={() => onOpen(shown ? "" : id)}><span>{t(id === "job" ? "motion.job.title" : `motion.group.${id}`)}</span><span aria-hidden="true">{shown ? "−" : "+"}</span></button></h2>
      {shown && <div id={`motion-${id}-in`} className="motion-inside"><p>{t(id === "job" ? "motion.job.about" : `motion.group.${id}.about`)}</p>{children}</div>}
    </section>
  );
}

export default function Panels({ design, edit, open, onOpen }: { design: Design; edit: Edit; open: string; onOpen: (id: string) => void }) {
  const { t } = useT();
  const { motor, engine, job } = design;
  const setMotor: Set<MotorDesign> = (patch, tag) => edit((now) => ({ ...now, motor: { ...now.motor, ...patch } }), tag);
  const setEngine: Set<EngineDesign> = (patch, tag) => edit((now) => ({ ...now, engine: { ...now.engine, ...patch } }), tag);
  const setJob: Set<Job> = (patch, tag) => edit((now) => ({ ...now, job: { ...now.job, ...patch } }), tag);
  const m = (key: keyof MotorDesign, hint?: boolean) => <NumberField key={key} label={t(`motion.m.${key}`)} hint={hint ? t(`motion.m.${key}.hint`) : undefined} value={motor[key] as number} min={MOTOR_LIMITS[key]![0]} max={MOTOR_LIMITS[key]![1]} whole={isWhole(key)} onChange={(value) => setMotor({ [key]: value }, key)} />;
  const e = (key: keyof EngineDesign, hint?: boolean) => <NumberField key={key} label={t(`motion.e.${key}`)} hint={hint ? t(`motion.e.${key}.hint`) : undefined} value={engine[key] as number} min={ENGINE_LIMITS[key]![0]} max={ENGINE_LIMITS[key]![1]} whole={isWhole(key)} onChange={(value) => setEngine({ [key]: value }, key)} />;
  const pick = <T extends string>(name: string, value: T, values: readonly T[], onChange: (value: T) => void) => <Choice label={t(`motion.${name}`)} value={value} options={values.map((item) => ({ value: item, label: t(`motion.${name}.${item}`) }))} onChange={onChange} />;
  const metal = (key: "block" | "rodOf", values: readonly EngineDesign["block"][]) => <Choice label={t(`motion.e.${key}`)} value={engine[key]} options={values.map((item) => ({ value: item, label: t(`motion.e.metal.${item}`) }))} onChange={(value) => setEngine({ [key]: value } as Partial<EngineDesign>, "")} />;
  const group = (id: string, children: React.ReactNode) => <Group id={id} open={open} onOpen={onOpen}>{children}</Group>;
  const resize = (by: number) => edit((now) => resized(now, by));
  // Only numbers of magnets that work with this number of coils.
  const poles = Array.from({ length: 32 }, (_, k) => 2 * k + 2).filter((n) => n === motor.poles || factorOf(motor.count, n, 3) >= 0.5);
  const counts = Array.from({ length: 16 }, (_, k) => 3 * k + 3);
  const whole = (values: number[], value: number) => (values.includes(value) ? values : [...values, value].sort((x, y) => x - y)).map((n) => ({ value: String(n), label: String(n) }));
  return (
    <div className="build-side">
      {design.kind !== "bought" && <div className="panel motion-size">
        <span>{t("motion.size")}</span>
        <button type="button" className="button button-secondary" onClick={() => resize(1 / 1.1)}>{t("motion.size.less")}</button>
        <button type="button" className="button button-secondary" onClick={() => resize(1.1)}>{t("motion.size.more")}</button>
      </div>}
      {group("job", <JobFields job={job} set={setJob} jobs={jobsFor(design)} turns={design.kind === "bought" ? FAMILIES[design.bought.family].acts === "turn" : !["pull", "swing"].includes(design.kind)} />)}
      {design.kind === "round" && <Round design={design} edit={edit} group={group} />}
      {design.kind === "step" && <Step design={design} edit={edit} group={group} />}
      {design.kind === "pull" && <Pull design={design} edit={edit} group={group} />}
      {design.kind === "swing" && <Swing design={design} edit={edit} group={group} />}
      {design.kind === "bought" && <Bought design={design} edit={edit} group={group} />}
      {design.kind === "motor" && (
        <>
          {group("coils", (
            <div className="build-fields">
              {pick("m.coils", motor.coils, ["wire", "board"], (coils) => setMotor(coils === "board" ? { coils, ...fitTracks({ ...motor, coils }) } : { coils }, ""))}
              <Choice label={t("motion.m.count")} value={String(motor.count)} options={whole(counts, motor.count)} onChange={(count) => setMotor({ count: Number(count) }, "")} />
              {m("out")}{m("hole")}
              {motor.coils === "wire" ? <>{m("turns")}{m("wire")}{m("strands", true)}{m("tall")}</> : <>{m("layers")}{m("track")}{m("space")}{m("copper", true)}{m("board")}</>}
            </div>
          ))}
          {group("magnets", (
            <>
              <div className="build-fields">
                {pick("m.magnet", motor.magnet, ["arc", "disc", "block"], (magnet) => setMotor({ magnet }, ""))}
                {pick("m.grade", motor.grade, GRADES, (grade) => setMotor({ grade }, ""))}
                <Choice label={t("motion.m.poles")} value={String(motor.poles)} options={whole(poles, motor.poles)} onChange={(value) => setMotor({ poles: Number(value) }, "")} />
                <Choice label={t("motion.m.sides")} value={String(motor.sides) as "1" | "2"} options={(["1", "2"] as const).map((value) => ({ value, label: t(`motion.m.sides.${value}`) }))} onChange={(value) => setMotor({ sides: value === "1" ? 1 : 2 }, "")} />
                {m("magnetOut")}{m("magnetHole", motor.magnet === "disc")}{m("thick")}{m("gap")}
                {motor.magnet !== "disc" && <NumberField label={t("motion.m.cover")} value={Math.round(motor.cover * 100)} min={30} max={100} onChange={(value) => setMotor({ cover: value / 100 }, "cover")} />}
              </div>
              <Tick label={t("motion.m.steel")} checked={motor.steel} onChange={(steel) => setMotor({ steel }, "")} />
            </>
          ))}
          {group("power", <div className="build-fields">{m("volts")}{m("limit", true)}{pick("m.cooling", motor.cooling, COOL, (cooling) => setMotor({ cooling }, ""))}</div>)}
        </>
      )}
      {design.kind === "engine" && (
        <>
          {group("cylinder", <div className="build-fields">{e("bore")}{e("stroke")}{e("cylinders")}{e("squeeze", true)}<Choice label={t("motion.e.strokes")} value={String(engine.strokes) as "2" | "4"} options={(["4", "2"] as const).map((value) => ({ value, label: t(`motion.e.strokes.${value}`) }))} onChange={(value) => setEngine({ strokes: value === "2" ? 2 : 4 }, "")} /></div>)}
          {group("fuel", (
            <>
              <div className="build-fields">
                {pick("e.fuel", engine.fuel, ["petrol", "diesel", "glow"], (fuel) => setEngine({ fuel, ...(fuel === "diesel" && engine.squeeze < 15 ? { squeeze: 18 } : fuel !== "diesel" && engine.squeeze > 14 ? { squeeze: 10 } : {}) }, ""))}
                {pick("e.breathing", engine.breathing, ["small", "simple", "good", "tuned"], (breathing) => setEngine({ breathing }, ""))}
                {e("bestAt", true)}{e("boost", true)}
                {engine.strokes === 4 && <Choice label={t("motion.e.valves")} value={String(engine.valves) as "2" | "4"} options={[{ value: "2", label: "2" }, { value: "4", label: "4" }]} onChange={(value) => setEngine({ valves: value === "2" ? 2 : 4 }, "")} />}
              </div>
              {engine.strokes === 4 && <Tick label={t("motion.e.variable")} checked={engine.variable} onChange={(variable) => setEngine({ variable }, "")} />}
            </>
          ))}
          {group("strength", <div className="build-fields">{e("wall")}{metal("block", ["iron", "aluminium", "steel"])}{e("rod")}{metal("rodOf", ["steel", "aluminium"])}</div>)}
          {group("cooling", <div className="build-fields">{pick("e.cooling", engine.cooling, ["air", "water"], (cooling) => setEngine({ cooling }, ""))}{e("tank")}</div>)}
        </>
      )}
    </div>
  );
}

interface Part { design: Design; edit: Edit; group: (id: string, children: React.ReactNode) => React.ReactNode }
/** Fields for one kind: numbers between its limits, and choices, with their words under `name`. */
function useFields<K extends "round" | "step" | "pull" | "swing">({ design, edit }: Part, kind: K, limits: Partial<Record<keyof Design[K], [number, number]>>) {
  const { t } = useT();
  const own = design[kind];
  const set = (patch: Partial<Design[K]>, tag = "") => edit((now) => ({ ...now, [kind]: { ...now[kind], ...patch } }), tag);
  const has = (key: string) => t(key) !== key;
  const word = (key: string) => (has(`motion.${kind}.${key}`) ? `motion.${kind}.${key}` : `motion.m.${key}`);
  const n = (key: keyof Design[K] & string, hint?: boolean) => { const label = word(key); return <NumberField key={key} label={t(label)} hint={hint ? t(`${label}.hint`) : undefined} value={own[key] as number} min={limits[key]![0]} max={limits[key]![1]} whole={isWhole(key)} onChange={(value) => set({ [key]: value } as Partial<Design[K]>, key)} />; };
  const pick = <V extends string>(key: keyof Design[K] & string, values: readonly V[], also?: (value: V) => Partial<Design[K]>) => { const label = word(key); return <Choice key={key} label={t(label)} value={String(own[key]) as V} options={values.map((value) => ({ value, label: has(`${label}.${value}`) ? t(`${label}.${value}`) : value }))} onChange={(value) => set({ [key]: typeof own[key] === "number" ? Number(value) : value, ...also?.(value) } as Partial<Design[K]>)} />; };
  return { own, set, n, pick };
}
const numbers = (from: number[], now: number) => [...new Set([...from, now])].sort((x, y) => x - y).map(String);

function Round(part: Part) {
  const { own, n, pick } = useFields(part, "round", ROUND_LIMITS);
  const brushed = own.drive === "brushed";
  const slots = brushed ? [3, 5, 7, 8, 10, 12, 14, 16, 20, 24, 28] : [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 36, 48];
  // Only numbers of magnets that work with this number of teeth.
  const poles = Array.from({ length: 24 }, (_, k) => 2 * k + 2).filter((count) => (brushed ? count <= Math.max(2, own.slots / 2) : factorOf(own.slots, count, 3) >= 0.5));
  const outside = brushed || own.magnets === "outside";
  return (
    <>
      {part.group("iron", <div className="build-fields">{pick("drive", ["brushless", "brushed"], (drive) => (drive === "brushed" ? { slots: 5, poles: 2 } : { slots: 12, poles: 14 }))}{!brushed && pick("magnets", ["outside", "inside"])}{n("iron")}{outside ? n("hole") : n("shell")}{n("long")}{pick("slots", numbers(slots, own.slots))}{n("tooth")}{n("yoke")}{n("sheet", true)}</div>)}
      {part.group("coils", <div className="build-fields">{n("turns")}{n("wire")}{n("strands", true)}{!brushed && pick("join", ["star", "delta"])}{brushed && pick("brush", ["metal", "carbon"])}</div>)}
      {part.group("magnets", <div className="build-fields">{pick("poles", numbers(poles, own.poles))}{pick("grade", GRADES)}{n("thick")}{n("gap")}<Cover value={own.cover} part={part} /></div>)}
      {part.group("power", <div className="build-fields">{n("volts")}{n("limit", true)}{pick("cooling", COOL)}</div>)}
    </>
  );
}
function Cover({ value, part }: { value: number; part: Part }) {
  const { t } = useT();
  return <NumberField label={t("motion.m.cover")} value={Math.round(value * 100)} min={40} max={100} onChange={(next) => part.edit((now) => ({ ...now, round: { ...now.round, cover: next / 100 } }), "cover")} />;
}
function Step(part: Part) {
  const { own, n, pick } = useFields(part, "step", STEP_LIMITS);
  return (
    <>
      {part.group("size", <div className="build-fields">{pick("frame", numbers([20, 28, 35, 42, 57, 86, 110], own.frame))}{n("long")}{pick("steps", ["200", "400"])}</div>)}
      {part.group("power", <div className="build-fields">{n("volts")}{n("amps", true)}{n("ohms")}{pick("cooling", COOL)}</div>)}
    </>
  );
}
function Pull(part: Part) {
  const { own, n, pick } = useFields(part, "pull", PULL_LIMITS);
  const { edit } = part;
  const { t } = useT();
  const voice = own.works === "voice";
  const change = (works: typeof own.works) => edit((now) => fitJob({ ...now, pull: { ...(works === "voice" ? VOICE : works === "hold" ? HOLD : PULL), volts: now.pull.volts, cooling: now.pull.cooling } }));
  return (
    <>
      {part.group("body", (
        <div className="build-fields">
          <Choice label={t("motion.pull.works")} value={own.works} options={(["plunger", "voice", "hold"] as const).map((value) => ({ value, label: t(`motion.pull.works.${value}`) }))} onChange={change} />
          {n("out")}{!voice && n("long")}{voice ? <NumberField label={t("motion.pull.coreVoice")} value={own.core} min={1} max={500} onChange={(core) => edit((now) => ({ ...now, pull: { ...now.pull, core } }), "core")} /> : n("core")}
          {own.works !== "hold" && n("stroke")}
          {own.works === "plunger" && <>{pick("face", ["flat", "cone"])}{n("spring", true)}</>}
          {voice && <>{n("thick")}{pick("grade", GRADES)}{n("gap", true)}{n("plate")}</>}
        </div>
      ))}
      {part.group("coil", <div className="build-fields">{n("turns")}{n("wire")}{voice && <>{n("tall", true)}{pick("metal", ["copper", "aluminium"])}</>}</div>)}
      {part.group("power", <div className="build-fields">{n("volts")}{n("limit", true)}{pick("cooling", COOL)}</div>)}
    </>
  );
}
function Swing(part: Part) {
  const { n, pick } = useFields(part, "swing", SWING_LIMITS);
  return (
    <>
      {part.group("coil", <div className="build-fields">{n("hole")}{n("tall")}{pick("coils", ["1", "2"])}{n("away", true)}{n("turns")}{n("wire")}</div>)}
      {part.group("rotor", <div className="build-fields">{n("magnet")}{n("thick")}{pick("grade", GRADES)}{n("angle")}{n("spring", true)}</div>)}
      {part.group("power", <div className="build-fields">{n("volts")}{n("limit", true)}{pick("cooling", COOL)}</div>)}
    </>
  );
}
function Bought({ design, edit, group }: Part) {
  const { t } = useT();
  const { bought } = design;
  const item = itemOf(bought);
  const put = (next: BoughtDesign, tag = "") => edit((now) => fitJob({ ...now, bought: next }), tag);
  const parts = LIBRARY.filter((one) => one.family === bought.family);
  // Sheets give forces in several units. The ones chosen here are only how the boxes read and show them: what is kept is newton metres and newtons.
  const [chosen, setChosen] = useState<Record<string, string>>({ "N·m": "N·m", N: "N" });
  const asks = (kept: string) => !item && Object.keys(needsOf(bought.family)).some((key) => unitsFor(key)?.kept === kept);
  return (
    <>
      {group("bought", (
        <>
          <div className="build-fields">
            <Choice label={t("motion.library.family")} value={bought.family} hint={t(`motion.family.${bought.family}.copy`)} options={FAMILY_NAMES.map((value) => ({ value, label: t(`motion.family.${value}`) }))} onChange={(family: Family) => put(blank(family))} />
            <Choice label={t("motion.library.item")} value={item?.id ?? ""} options={[{ value: "", label: t("motion.library.own") }, ...parts.map((one) => ({ value: one.id, label: one.name }))]} onChange={(id) => { const found = parts.find((one) => one.id === id); put(found ? fromItem(found) : { ...bought, item: "" }); }} />
          </div>
          {item ? <p className="build-hint"><a href={item.url} target="_blank" rel="noopener noreferrer">{t("motion.library.source")}</a></p> : <p className="build-hint">{t("motion.library.type")}</p>}
          <div className="build-fields">
            {asks("N·m") && <Choice label={t("motion.bought.unit")} hint={t("motion.bought.unit.hint")} value={chosen["N·m"]} options={Object.keys(TORQUE_UNITS).map((value) => ({ value, label: value }))} onChange={(unit) => setChosen({ ...chosen, "N·m": unit })} />}
            {asks("N") && <Choice label={t("motion.bought.unitN")} hint={t("motion.bought.unitN.hint")} value={chosen.N} options={Object.keys(FORCE_UNITS).map((value) => ({ value, label: value }))} onChange={(unit) => setChosen({ ...chosen, N: unit })} />}
            {Object.entries(needsOf(bought.family)).map(([key, [least, most, , unknown]]) => {
              // Not a figure of the sheet but what its amps count: the battery's, or the peak in each wire.
              if (key === "wireAmps") return <Choice key={key} label={t("motion.bought.wireAmps")} hint={t("motion.bought.wireAmps.hint")} value={bought.n.wireAmps > 0 ? "1" : "0"} options={["0", "1"].map((value) => ({ value, label: t(`motion.bought.wireAmps.${value}`) }))} onChange={(value) => put({ ...bought, n: { ...bought.n, wireAmps: Number(value) } })} />;
              // A library part shows its sheet as it is kept, in newton metres and newtons.
              const force = item ? null : unitsFor(key);
              const unit = force ? chosen[force.kept] : "";
              const k = force?.units[unit] ?? 1;
              const shown = (value: number) => Number((value / k).toPrecision(6));
              return <NumberField key={`${bought.family}${key}${k}`} label={k === 1 ? t(`motion.bought.${key}`) : t(`motion.bought.${key}`).replace(/\((N·m|newtons)\)/, `(${unit})`)} hint={unknown === 0 ? t("motion.bought.unknown") : undefined} value={shown(bought.n[key])} min={unknown === 0 ? 0 : shown(least)} max={shown(most)} onChange={(typed) => { const value = typed * k; put({ ...bought, n: { ...bought.n, [key]: unknown === 0 && value > 0 ? Math.max(least, value) : value } }, key); }} />;
            })}
          </div>
        </>
      ))}
      {ELECTRIC(bought.family) && group("power", (
        <div className="build-fields">
          <NumberField label={t("motion.m.volts")} value={bought.supply} min={SUPPLY_LIMITS[0]} max={SUPPLY_LIMITS[1]} onChange={(supply) => put({ ...bought, supply }, "supply")} />
          <NumberField label={t("motion.m.limit")} hint={t("motion.m.limit.hint")} value={bought.limit} min={0} max={5000} onChange={(limit) => put({ ...bought, limit }, "limit")} />
        </div>
      ))}
    </>
  );
}
