"use client";

import { scaled } from "@/lib/motion/better";
import { ENGINE_LIMITS, JOB_LIMITS, MOTOR_LIMITS } from "@/lib/motion/doc";
import { factorOf } from "@/lib/motion/flat";
import type { Design, EngineDesign, Job, MotorDesign } from "@/lib/motion/types";
import { Choice, NumberField, Tick } from "../build/fields";
import { useT } from "../LocaleProvider";

export type Edit = (make: (now: Design) => Design, tag?: string) => void;
type Set<T> = (patch: Partial<T>, tag: string) => void;

/** The questions about the job. Also used on the first screen, before there is a design. */
export function JobFields({ job, set, brief }: { job: Job; set: Set<Job>; brief?: boolean }) {
  const { t } = useT();
  const number = (key: keyof Job, hint?: boolean) => (
    <NumberField key={key} label={t(`motion.job.${key}`)} hint={hint ? t(`motion.job.${key}.hint`) : undefined} value={job[key] as number} min={JOB_LIMITS[key]![0]} max={JOB_LIMITS[key]![1]} onChange={(value) => set({ [key]: value }, key)} />
  );
  return (
    <div className="build-fields">
      {!brief && <Choice label={t("motion.job.kind")} value={job.kind} options={(["spin", "lift", "drive"] as const).map((value) => ({ value, label: t(`motion.start.job.${value}`) }))} onChange={(kind) => set({ kind }, "")} />}
      {job.kind === "spin" && <>{number("torque")}{number("rpm")}</>}
      {job.kind === "lift" && <>{number("liftKg")}{number("liftSpeed")}{number("drum")}</>}
      {job.kind === "drive" && <>{number("driveKg")}{number("kmh")}{number("slope", true)}{number("wheel")}{number("front", true)}</>}
      {number("minutes")}
      {!brief && number("gear", true)}
    </div>
  );
}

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
  const m = (key: keyof MotorDesign, hint?: boolean) => <NumberField key={key} label={t(`motion.m.${key}`)} hint={hint ? t(`motion.m.${key}.hint`) : undefined} value={motor[key] as number} min={MOTOR_LIMITS[key]![0]} max={MOTOR_LIMITS[key]![1]} onChange={(value) => setMotor({ [key]: value }, key)} />;
  const e = (key: keyof EngineDesign, hint?: boolean) => <NumberField key={key} label={t(`motion.e.${key}`)} hint={hint ? t(`motion.e.${key}.hint`) : undefined} value={engine[key] as number} min={ENGINE_LIMITS[key]![0]} max={ENGINE_LIMITS[key]![1]} onChange={(value) => setEngine({ [key]: value }, key)} />;
  const pick = <T extends string>(name: string, value: T, values: readonly T[], onChange: (value: T) => void) => <Choice label={t(`motion.${name}`)} value={value} options={values.map((item) => ({ value: item, label: t(`motion.${name}.${item}`) }))} onChange={onChange} />;
  const metal = (key: "block" | "rodOf", values: readonly EngineDesign["block"][]) => <Choice label={t(`motion.e.${key}`)} value={engine[key]} options={values.map((item) => ({ value: item, label: t(`motion.e.metal.${item}`) }))} onChange={(value) => setEngine({ [key]: value } as Partial<EngineDesign>, "")} />;
  const group = (id: string, children: React.ReactNode) => <Group id={id} open={open} onOpen={onOpen}>{children}</Group>;
  const resize = (by: number) => edit((now) => {
    if (now.kind === "motor") return { ...now, motor: scaled(now.motor, by) };
    const next = { ...now.engine };
    for (const key of ["bore", "stroke", "wall", "rod"] as const) next[key] = Math.min(ENGINE_LIMITS[key]![1], Math.max(ENGINE_LIMITS[key]![0], Number((next[key] * by).toPrecision(3))));
    return { ...now, engine: next };
  });
  // Only numbers of magnets that work with this number of coils.
  const poles = Array.from({ length: 32 }, (_, k) => 2 * k + 2).filter((n) => n === motor.poles || factorOf(motor.count, n, 3) >= 0.5);
  const counts = Array.from({ length: 16 }, (_, k) => 3 * k + 3);
  const whole = (values: number[], value: number) => (values.includes(value) ? values : [...values, value].sort((x, y) => x - y)).map((n) => ({ value: String(n), label: String(n) }));
  return (
    <div className="build-side">
      <div className="panel motion-size">
        <span>{t("motion.size")}</span>
        <button type="button" className="button button-secondary" onClick={() => resize(1 / 1.1)}>{t("motion.size.less")}</button>
        <button type="button" className="button button-secondary" onClick={() => resize(1.1)}>{t("motion.size.more")}</button>
      </div>
      {group("job", <JobFields job={job} set={setJob} />)}
      {design.kind === "motor" ? (
        <>
          {group("coils", (
            <div className="build-fields">
              {pick("m.coils", motor.coils, ["wire", "board"], (coils) => setMotor({ coils }, ""))}
              <Choice label={t("motion.m.count")} value={String(motor.count)} options={whole(counts, motor.count)} onChange={(count) => setMotor({ count: Number(count) }, "")} />
              {m("out")}{m("hole")}
              {motor.coils === "wire" ? <>{m("turns")}{m("wire")}{m("strands", true)}{m("tall")}</> : <>{m("layers")}{m("track")}{m("space")}{m("copper", true)}{m("board")}</>}
            </div>
          ))}
          {group("magnets", (
            <>
              <div className="build-fields">
                {pick("m.magnet", motor.magnet, ["arc", "disc", "block"], (magnet) => setMotor({ magnet }, ""))}
                {pick("m.grade", motor.grade, ["N35", "N42", "N52", "SmCo", "ferrite"], (grade) => setMotor({ grade }, ""))}
                <Choice label={t("motion.m.poles")} value={String(motor.poles)} options={whole(poles, motor.poles)} onChange={(value) => setMotor({ poles: Number(value) }, "")} />
                <Choice label={t("motion.m.sides")} value={String(motor.sides) as "1" | "2"} options={(["1", "2"] as const).map((value) => ({ value, label: t(`motion.m.sides.${value}`) }))} onChange={(value) => setMotor({ sides: value === "1" ? 1 : 2 }, "")} />
                {m("magnetOut")}{m("magnetHole", motor.magnet === "disc")}{m("thick")}{m("gap")}
                {motor.magnet !== "disc" && <NumberField label={t("motion.m.cover")} value={Math.round(motor.cover * 100)} min={30} max={100} onChange={(value) => setMotor({ cover: value / 100 }, "cover")} />}
              </div>
              <Tick label={t("motion.m.steel")} checked={motor.steel} onChange={(steel) => setMotor({ steel }, "")} />
            </>
          ))}
          {group("power", <div className="build-fields">{m("volts")}{m("limit", true)}{pick("m.cooling", motor.cooling, ["still", "open", "fan", "metal"], (cooling) => setMotor({ cooling }, ""))}</div>)}
        </>
      ) : (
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
