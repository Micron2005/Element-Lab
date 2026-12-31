import { blank, cleanBought, jobsFor } from "./bought";
import { cleanFit } from "./fitted";
import { MEASURE_LIMITS, MEASURES, type Real } from "./measures";
import type { PullDesign, SwingDesign } from "./pull";
import type { RoundDesign } from "./round";
import type { StepDesign } from "./step";
import { type Design, type EngineDesign, type Job, type Kind, KINDS, type MotorDesign, type With } from "./types";

export const MOTOR: MotorDesign = {
  coils: "wire", out: 90, hole: 34, count: 9, poles: 12, magnet: "disc", magnetOut: 84, magnetHole: 52, cover: 0.8, grade: "N42", thick: 5, sides: 2, steel: true, gap: 1,
  turns: 40, wire: 0.6, strands: 6, tall: 6, layers: 4, track: 0.3, space: 0.2, copper: 70, board: 1.6, volts: 24, limit: 0, cooling: "open",
};
export const ROUND: RoundDesign = {
  drive: "brushless", magnets: "outside", iron: 50, hole: 20, shell: 80, long: 20, slots: 12, poles: 14, tooth: 5, yoke: 3.5, gap: 0.5, thick: 3, cover: 0.85, grade: "N42SH", sheet: 0.35,
  turns: 20, wire: 0.7, strands: 1, join: "star", brush: "carbon", volts: 24, limit: 0, cooling: "open",
};
export const BRUSHED: RoundDesign = { ...ROUND, drive: "brushed", iron: 24, hole: 4, shell: 40, long: 25, slots: 5, poles: 2, tooth: 4, yoke: 3.6, gap: 0.6, thick: 4, cover: 0.75, grade: "ferrite", sheet: 0.5, turns: 40, wire: 0.45, volts: 12 };
export const STEP: StepDesign = { frame: 42, long: 40, steps: 200, ohms: 1.8, amps: 1.5, volts: 24, cooling: "open" };
export const PULL: PullDesign = { works: "plunger", out: 30, long: 40, core: 11, stroke: 10, face: "cone", spring: 1, turns: 900, wire: 0.35, grade: "N42", thick: 8, gap: 1.6, plate: 5, tall: 10, metal: "copper", volts: 12, limit: 0, cooling: "open" };
export const VOICE: PullDesign = { ...PULL, works: "voice", out: 50, long: 25, core: 26, stroke: 6, thick: 8, gap: 1.8, plate: 5, tall: 11, turns: 70, wire: 0.25, volts: 12 };
export const HOLD: PullDesign = { ...PULL, works: "hold", out: 40, long: 25, core: 18, stroke: 1, face: "flat", spring: 0, turns: 700, wire: 0.3, volts: 12 };
export const SWING: SwingDesign = { hole: 16, tall: 8, coils: 1, away: -4, turns: 250, wire: 0.25, magnet: 10, thick: 10, grade: "N42", angle: 90, spring: 0, volts: 5, limit: 0, cooling: "open" };
export const ENGINE: EngineDesign = {
  bore: 68, stroke: 45, cylinders: 1, squeeze: 9, strokes: 4, fuel: "petrol", valves: 2, breathing: "simple", bestAt: 2500, variable: false, boost: 0,
  // A steel rod: with an aluminium one of this width the engine the page starts with broke its own rod in every test.
  wall: 6, block: "aluminium", rod: 13, rodOf: "steel", cooling: "air", tank: 3,
};
export const JOB: Job = {
  kind: "spin", torque: 0.1, rpm: 1500, liftKg: 5, drum: 40, liftSpeed: 0.2, driveKg: 90, wheel: 400, kmh: 20, slope: 3, front: 0.5, gear: 1, minutes: 30,
  force: 5, travel: 10, moveKg: 0.1, screw: 2, angle: 60, armKg: 0.1, arm: 50, upright: true, rub: 0, within: 0.5, often: 10, keep: 1, apart: 0.1,
};
export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const emptyDesign = (name: string, kind: Kind): Design => fitJob({ id: newId(), name, kind, motor: { ...MOTOR }, round: { ...ROUND }, step: { ...STEP }, pull: { ...PULL }, swing: { ...SWING }, bought: blank("brushed"), engine: { ...ENGINE }, job: { ...JOB } });
/** An untouched one of any sort, to type sizes into. */
export function startOf(name: string, how: With, job: Job = JOB): Design {
  const kind: Kind = how === "brushed" ? "round" : how === "voice" || how === "hold" ? "pull" : how;
  const design = { ...emptyDesign(name, kind), job: { ...job } };
  if (how === "brushed") design.round = { ...BRUSHED };
  if (how === "voice" || how === "hold") design.pull = { ...(how === "voice" ? VOICE : HOLD) };
  return fitJob(design);
}
/** Gives it a job it can do, when the one it has makes no sense for this kind. */
export function fitJob(design: Design): Design {
  const jobs = jobsFor(design);
  return jobs.includes(design.job.kind) ? design : { ...design, job: { ...design.job, kind: jobs[0] } };
}

type Limits<T> = Partial<Record<keyof T, [number, number]>>;
/** The most and least each number may be. */
export const MOTOR_LIMITS: Limits<MotorDesign> = {
  out: [4, 2000], hole: [0, 1800], count: [3, 48], poles: [2, 64], magnetOut: [3, 2000], magnetHole: [0, 1900], cover: [0.3, 1], thick: [0.3, 100], gap: [0.05, 50],
  turns: [1, 2000], wire: [0.03, 12], strands: [1, 1000], tall: [0.2, 100], layers: [1, 32], track: [0.05, 10], space: [0.05, 5], copper: [9, 420], board: [0.1, 10], volts: [0.5, 800], limit: [0, 1000],
};
export const ROUND_LIMITS: Limits<RoundDesign> = {
  iron: [3, 1500], hole: [0.5, 1400], shell: [5, 1800], long: [1, 1500], slots: [3, 96], poles: [2, 64], tooth: [0.3, 200], yoke: [0.3, 200], gap: [0.05, 10], thick: [0.3, 60], cover: [0.4, 1], sheet: [0.1, 1],
  turns: [1, 3000], wire: [0.03, 8], strands: [1, 1000], volts: [0.5, 1000], limit: [0, 3000],
};
export const STEP_LIMITS: Limits<StepDesign> = { frame: [14, 110], long: [8, 250], ohms: [0.05, 500], amps: [0.02, 20], volts: [1, 200] };
export const PULL_LIMITS: Limits<PullDesign> = {
  out: [4, 600], long: [4, 800], core: [1, 500], stroke: [0.1, 200], spring: [0, 2000], turns: [5, 50000], wire: [0.03, 6], thick: [0.5, 100], gap: [0.2, 20], plate: [0.5, 60], tall: [0.5, 300], volts: [0.5, 400], limit: [0, 500],
};
export const SWING_LIMITS: Limits<SwingDesign> = { hole: [1, 300], tall: [0.5, 200], away: [-100, 200], turns: [2, 20000], wire: [0.03, 5], magnet: [1, 200], thick: [0.5, 200], angle: [1, 170], spring: [0, 1e5], volts: [0.5, 400], limit: [0, 200] };
export const ENGINE_LIMITS: Limits<EngineDesign> = {
  bore: [8, 300], stroke: [6, 400], cylinders: [1, 16], squeeze: [5, 25], bestAt: [300, 20000], boost: [0, 3], wall: [0.5, 60], rod: [1.5, 100], tank: [0.05, 1000],
};
export const JOB_LIMITS: Limits<Job> = {
  torque: [0, 20000], rpm: [1, 200000], liftKg: [0.0001, 100000], drum: [1, 2000], liftSpeed: [0.0001, 50], driveKg: [0.01, 100000], wheel: [5, 2000], kmh: [0.01, 400], slope: [0, 60], front: [0, 20], gear: [0.02, 1000], minutes: [0.01, 600],
  force: [0, 1e6], travel: [0.001, 10000], moveKg: [0, 100000], screw: [0.1, 200], angle: [0.1, 3600], armKg: [0, 10000], arm: [0, 10000], rub: [0, 10000], within: [0.0005, 600], often: [0.001, 20000], keep: [0, 3600], apart: [0, 50],
};
const CHOICES: Record<string, readonly unknown[]> = {
  coils: ["wire", "board"], magnet: ["arc", "disc", "block"], grade: ["N35", "N42", "N42SH", "N52", "SmCo", "ferrite"], sides: [1, 2], cooling: ["still", "open", "fan", "metal", "air", "water"],
  strokes: [2, 4], fuel: ["petrol", "diesel", "glow"], valves: [2, 4], breathing: ["small", "simple", "good", "tuned"], block: ["iron", "aluminium", "steel"], rodOf: ["steel", "aluminium"], kind: ["spin", "lift", "drive", "push", "turn", "hold"],
  drive: ["brushless", "brushed"], magnets: ["outside", "inside"], join: ["star", "delta"], brush: ["metal", "carbon"], steps: [200, 400], works: ["plunger", "voice", "hold"], face: ["flat", "cone"], metal: ["copper", "aluminium"],
};
const WHOLE = new Set(["count", "poles", "layers", "cylinders", "turns", "strands", "slots"]);
/** Things that are counted have no fractions. Whoever types one gets the nearest whole number at once, not only when the design is opened again. */
export const isWhole = (key: string): boolean => WHOLE.has(key);
function clean<T extends object>(raw: unknown, base: T, limits: Limits<T>): T {
  const from = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...base } as Record<string, unknown>;
  for (const key of Object.keys(base)) {
    const [value, was] = [from[key], out[key]];
    const range = limits[key as keyof T];
    if (range) { if (typeof value === "number" && Number.isFinite(value)) out[key] = Math.min(range[1], Math.max(range[0], isWhole(key) ? Math.round(value) : value)); }
    else if (typeof was === "boolean") { if (typeof value === "boolean") out[key] = value; }
    // The swing design counts its coils; the flat motor says what they are made of.
    else if (key === "coils" && typeof was === "number") { if (value === 1 || value === 2) out[key] = value; }
    else if (CHOICES[key]?.includes(value) && !(key === "cooling" && ["air", "water"].includes(String(value)) !== ["air", "water"].includes(String(was)))) out[key] = value;
  }
  const fit = cleanFit(from.fit);
  return (fit ? { ...out, fit } : out) as T;
}
function cleanReal(raw: unknown): Real | undefined {
  const out: Real = {};
  for (const key of MEASURES) { const n = (raw as Real | undefined)?.[key]; const [low, high] = MEASURE_LIMITS[key]; if (typeof n === "number" && n >= low && n <= high) out[key] = n; }
  return Object.keys(out).length ? out : undefined;
}
/** Anything from storage, a file or a link, made safe to use. Null when it is not a design at all. */
export function cleanDesign(raw: unknown): Design | null {
  if (!raw || typeof raw !== "object") return null;
  const from = raw as Record<string, unknown>;
  if (!KINDS.includes(from.kind as Kind)) return null;
  const real = cleanReal(from.real);
  return fitJob({
    ...(real ? { real } : {}),
    id: typeof from.id === "string" && /^[\w-]{1,40}$/.test(from.id) ? from.id : newId(), name: String(from.name ?? "").slice(0, 80), kind: from.kind as Kind,
    motor: clean(from.motor, MOTOR, MOTOR_LIMITS), round: clean(from.round, ROUND, ROUND_LIMITS), step: clean(from.step, STEP, STEP_LIMITS), pull: clean(from.pull, PULL, PULL_LIMITS), swing: clean(from.swing, SWING, SWING_LIMITS),
    bought: cleanBought(from.bought), engine: clean(from.engine, ENGINE, ENGINE_LIMITS), job: clean(from.job, JOB, JOB_LIMITS),
  });
}
/** Without the kinds it is not, so that a link stays short. Opening it fills them in again. */
export function slim(design: Design): Design {
  const { id, name, kind, job, real } = design;
  return { id, name, kind, job, ...(real ? { real } : {}), [kind]: design[kind] } as unknown as Design;
}
