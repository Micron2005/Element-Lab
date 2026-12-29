import { runAt } from "./engine";
import { type Fit, shapeKey } from "./fitted";
import { factsOf } from "./motor";
import { pullFacts, swingFacts } from "./pull";
import { roundFacts } from "./round";
import { stepSheet, stepTurner } from "./step";
import { MEASURE_LIMITS, MEASURES, type Measure, type Real } from "./measures";
import { engineOf } from "./tryEngine";
import { flatTurner } from "./tryMotor";
import { pullMover, swingMover } from "./tryPull";
import { roundTurner } from "./tryRound";
import { a, m, TURN, type Turner } from "./turner";
import type { Design, Msg } from "./types";

export type GroupId = "wire" | "spin" | "force" | "heat" | "engine";
export interface Group { id: GroupId; needs: Measure[]; also: Measure[] }
const AIR: Measure[] = ["air"];
/** What can be measured on a design like this, in the order that is easiest. */
export function groupsOf(design: Pick<Design, "kind" | "pull" | "round">): Group[] {
  const wire: Group = { id: "wire", needs: ["ohms"], also: [] };
  switch (design.kind) {
    case "motor":
    case "round": return [wire, { id: "spin", needs: ["volts", "rpm"], also: ["free"] }, { id: "force", needs: ["amps", "grams", "lever"], also: [] }, { id: "heat", needs: ["hotA", "minutes", "hot"], also: AIR }];
    case "step": return [{ id: "force", needs: ["amps", "grams", "lever"], also: [] }, { id: "heat", needs: ["minutes", "hot"], also: AIR }];
    case "pull": return [wire, { id: "force", needs: ["volts", "left", "grams"], also: [] }, { id: "heat", needs: ["hotV", "minutes", "hot"], also: AIR }];
    case "swing": return [wire, { id: "force", needs: ["volts", "left", "grams", "lever"], also: [] }, { id: "heat", needs: ["hotV", "minutes", "hot"], also: AIR }];
    case "engine": return [{ id: "engine", needs: ["rpm", "torque"], also: [] }];
    default: return [];
  }
}
/** Newton metres of a lever on a scale. */
const leverNm = (real: Real) => (real.grams! / 1000) * 9.81 * (real.lever! / 1000);

type Seen = "ohms" | "rpm" | "free" | "force" | "hot";
interface Look { said: number; is: number; /** Added to both before they are compared: a spring that pulls the other way. */ plus?: number }
/** What the sums say for each thing that was measured, next to what it was. */
function compare(design: Design, real: Real, fit: Fit | undefined): Partial<Record<Seen, Look>> {
  const has = new Set(groupsOf(design).filter((group) => group.needs.every((key) => real[key] !== undefined)).map((group) => group.id));
  const out: Partial<Record<Seen, Look>> = {};
  const heat = (at: number) => ({ said: at - 25, is: Math.max(0.5, real.hot! - (real.air ?? 25)) });
  const { kind } = design;
  if (kind === "motor" || kind === "round") {
    const three = kind === "motor" || design.round.drive === "brushless";
    const make = (volts: number, limit: number): Turner => (kind === "motor" ? flatTurner({ ...design.motor, volts, limit, fit }) : roundTurner({ ...design.round, volts, limit, fit }));
    const ohms = kind === "motor" ? factsOf({ ...design.motor, fit }).ohms : roundFacts({ ...design.round, fit }).r;
    if (has.has("wire")) out.ohms = { said: three ? 2 * ohms : ohms, is: real.ohms! };
    if (has.has("spin")) {
      const turner = make(real.volts!, 0);
      out.rpm = { said: turner.top, is: real.rpm! };
      // Its own rubbing at the speed it was seen at.
      if (real.free !== undefined) out.free = { said: turner.run(0, Math.min(turner.top, real.rpm!) * TURN, 30).takes / real.volts!, is: real.free };
    }
    // A steady current through two of three wires grips as hard as a wave whose top is this much higher.
    const peak = (amps: number) => (three ? (amps * 2) / Math.sqrt(3) : amps);
    if (has.has("force")) out.force = { said: make(1000, peak(real.amps!)).most(0), is: leverNm(real) };
    if (has.has("heat")) { const turner = make(1000, peak(real.hotA!)); out.hot = heat(turner.warm(turner.most(0), 0, real.minutes! * 60).at); }
  } else if (kind === "step") {
    const sheet = stepSheet({ ...design.step, fit });
    if (has.has("force")) out.force = { said: sheet.holdNm * Math.min(1, real.amps! / design.step.amps), is: leverNm(real) };
    if (has.has("heat")) out.hot = heat(stepTurner(sheet, []).warm(0, 0, real.minutes! * 60).at);
  } else if (kind === "pull") {
    const d = { ...design.pull, fit };
    const facts = pullFacts(d);
    if (has.has("wire")) out.ohms = { said: facts.ohms, is: real.ohms! };
    if (has.has("force")) { const spring = d.works === "plunger" ? d.spring : 0; out.force = { said: facts.force(d.works === "voice" ? real.left! - d.stroke / 2 : real.left!, real.volts! / facts.ohms) - spring, is: (real.grams! / 1000) * 9.81, plus: spring }; }
    if (has.has("heat")) out.hot = heat(pullMover({ ...d, volts: real.hotV!, limit: 0 }).heat!.run(1, 0, real.minutes! * 60).at);
  } else if (kind === "swing") {
    const d = { ...design.swing, fit };
    const facts = swingFacts(d);
    if (has.has("wire")) out.ohms = { said: facts.ohms, is: real.ohms! };
    if (has.has("force")) { const spring = ((d.spring / 1000) * real.left!) / Math.max(1, d.angle / 2); out.force = { said: ((facts.each * real.volts!) / facts.ohms) * Math.cos((real.left! * Math.PI) / 180) - spring, is: leverNm(real), plus: spring }; }
    if (has.has("heat")) out.hot = heat(swingMover({ ...d, volts: real.hotV!, limit: 0 }).heat!.run(1, 0, real.minutes! * 60).at);
  } else if (kind === "engine" && has.has("engine")) out.force = { said: runAt(engineOf({ ...design.engine, fit }), real.rpm!).torque, is: real.torque! };
  return out;
}

export interface Matched {
  fit: Fit | undefined;
  /** What it was, what the app said before, and now. */
  rows: { id: Seen; u: string; is: number; before: number; now: number }[];
  notes: { level: "ok" | "warn"; text: Msg }[];
}
const within = (n: number, most: number) => Math.min(most, Math.max(1 / most, n));
/** Sets the sums by what was measured. */
export function matchTo(design: Design, real: Real): Matched {
  const first = compare(design, real, undefined);
  const seen = Object.keys(first) as Seen[];
  if (!seen.length || Object.values(first).some(({ said }) => !Number.isFinite(said))) return { fit: undefined, rows: [], notes: [] };
  const own = design[design.kind] as object;
  const fit: Fit = { of: shapeKey(own), off: 0.07, ...("cooling" in own && design.kind !== "engine" ? { air: String(own.cooling) } : {}) };
  const ratio = ({ said, is, plus = 0 }: Look) => (is + plus) / Math.max(1e-12, said + plus);
  // One thing shows in several numbers (thicker wire also means more current and more heat), so they are set by turns until all are right.
  for (let k = 0; k < 40; k += 1) {
    const now = compare(design, real, fit);
    let worst = 0;
    const set = (key: "flux" | "ohms" | "drag" | "cool", by: number, most: number) => { const next = within((fit[key] ?? 1) * by, most); worst = Math.max(worst, Math.abs(Math.log(next / (fit[key] ?? 1)))); fit[key] = next; };
    if (now.ohms) set("ohms", ratio(now.ohms), 50);
    if (now.rpm && now.force) set("flux", Math.sqrt(ratio(now.force) / ratio(now.rpm)), 20);
    else if (now.force) set("flux", design.kind === "engine" ? ratio(now.force) ** 0.7 : ratio(now.force), 20);
    else if (now.rpm) set("flux", 1 / ratio(now.rpm), 20);
    if (now.free) set("drag", ratio(now.free), 100);
    if (now.hot) set("cool", 1 / ratio(now.hot), 20);
    if (worst < 1e-4) break;
  }
  const last = compare(design, real, fit);
  const notes: Matched["notes"] = [];
  const warn = (key: string, vars?: Msg["vars"]) => notes.push({ level: "warn", text: m(`match.${key}`, vars) });
  if (last.rpm && last.force) {
    const apart = Math.abs(Math.log(ratio(last.force) * ratio(last.rpm)));
    fit.off = Math.max(0.06, apart / 2 + 0.03);
    if (apart > 0.2) warn("apart");
  } else if (last.rpm) fit.off = 0.1;
  // One point of thirty published engines set the rest to within 7 % on average, and 19 % at worst.
  if (design.kind === "engine") fit.off = 0.15;
  // A measured temperature that no way of cooling explains was read too soon, or the coil is not where it was measured.
  if (last.hot && Math.abs(Math.log(ratio(last.hot))) > 0.05) { warn("soon"); delete fit.cool; }
  const { flux = 1, ohms = 1, drag = 1 } = fit;
  const far = (n: number, most: number) => n > most || n < 1 / most;
  if (design.kind === "engine") { if (far(flux, 1.35)) warn(flux < 1 ? "engineLow" : "engineHigh"); }
  else {
    if (far(flux, 1.45)) warn(flux < 1 ? "fluxLow" : "fluxHigh");
    if (far(ohms, 1.35)) warn(ohms < 1 ? "ohmsLow" : "ohmsHigh");
    if (drag > 4) warn("drags");
  }
  if (!notes.length) notes.push({ level: "ok", text: m("match.good", { off: a(fit.off * 100, "%") }) });
  const units: Record<Seen, string> = { ohms: "Ω", rpm: "rpm", free: "A", force: design.kind === "pull" ? "N" : "N·m", hot: "°C" };
  const plain = (id: Seen, n: number) => (id === "hot" ? n + (real.air ?? 25) : n);
  return { fit, notes, rows: seen.map((id) => ({ id, u: units[id], is: plain(id, last[id]!.is), before: plain(id, first[id]!.said), now: plain(id, last[id]!.said) })) };
}
/** The design with these measurements, and all its sums set by them. */
export function withReal(design: Design, real: Real): Design {
  const { fit } = matchTo(design, real);
  const own = { ...(design[design.kind] as object) } as { fit?: Fit };
  if (fit) own.fit = fit; else delete own.fit;
  const { real: _old, ...rest } = design;
  void _old;
  return { ...rest, [design.kind]: own, ...(Object.keys(real).length ? { real } : {}) } as Design;
}
/** Whether it was changed after it was measured. */
export const changedSince = (design: Design): boolean => { const own = design[design.kind] as { fit?: Fit }; return !!own.fit && own.fit.of !== shapeKey(own); };
export { MEASURE_LIMITS, MEASURES };
export type { Measure, Real };
