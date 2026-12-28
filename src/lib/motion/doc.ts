import type { Design, EngineDesign, Job, Kind, MotorDesign } from "./types";

export const MOTOR: MotorDesign = {
  coils: "wire", out: 90, hole: 34, count: 9, poles: 12, magnet: "disc", magnetOut: 84, magnetHole: 52, cover: 0.8, grade: "N42", thick: 5, sides: 2, steel: true, gap: 1,
  turns: 40, wire: 0.6, strands: 6, tall: 6, layers: 4, track: 0.3, space: 0.2, copper: 70, board: 1.6, volts: 24, limit: 0, cooling: "open",
};
export const ENGINE: EngineDesign = {
  bore: 68, stroke: 45, cylinders: 1, squeeze: 9, strokes: 4, fuel: "petrol", valves: 2, breathing: "simple", bestAt: 2500, variable: false, boost: 0,
  wall: 6, block: "aluminium", rod: 13, rodOf: "aluminium", cooling: "air", tank: 3,
};
export const JOB: Job = { kind: "spin", torque: 0.1, rpm: 1500, liftKg: 5, drum: 40, liftSpeed: 0.2, driveKg: 90, wheel: 400, kmh: 20, slope: 3, front: 0.5, gear: 1, minutes: 30 };
export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const emptyDesign = (name: string, kind: Kind): Design => ({ id: newId(), name, kind, motor: { ...MOTOR }, engine: { ...ENGINE }, job: { ...JOB } });

/** The most and least each number may be. */
export const MOTOR_LIMITS: Partial<Record<keyof MotorDesign, [number, number]>> = {
  out: [4, 2000], hole: [0, 1800], count: [3, 48], poles: [2, 64], magnetOut: [3, 2000], magnetHole: [0, 1900], cover: [0.3, 1], thick: [0.3, 100], gap: [0.05, 50],
  turns: [1, 2000], wire: [0.03, 12], strands: [1, 1000], tall: [0.2, 100], layers: [1, 32], track: [0.05, 10], space: [0.05, 5], copper: [9, 420], board: [0.1, 10], volts: [0.5, 800], limit: [0, 1000],
};
export const ENGINE_LIMITS: Partial<Record<keyof EngineDesign, [number, number]>> = {
  bore: [8, 300], stroke: [6, 400], cylinders: [1, 16], squeeze: [5, 25], bestAt: [300, 20000], boost: [0, 3], wall: [0.5, 60], rod: [1.5, 100], tank: [0.05, 1000],
};
export const JOB_LIMITS: Partial<Record<keyof Job, [number, number]>> = {
  torque: [0, 20000], rpm: [1, 200000], liftKg: [0.0001, 100000], drum: [1, 2000], liftSpeed: [0.0001, 50], driveKg: [0.01, 100000], wheel: [5, 2000], kmh: [0.01, 400], slope: [0, 60], front: [0, 20], gear: [0.02, 1000], minutes: [0.01, 600],
};
const CHOICES: Record<string, readonly unknown[]> = {
  coils: ["wire", "board"], magnet: ["arc", "disc", "block"], grade: ["N35", "N42", "N52", "SmCo", "ferrite"], sides: [1, 2], cooling: ["still", "open", "fan", "metal", "air", "water"],
  strokes: [2, 4], fuel: ["petrol", "diesel", "glow"], valves: [2, 4], breathing: ["small", "simple", "good", "tuned"], block: ["iron", "aluminium", "steel"], rodOf: ["steel", "aluminium"], kind: ["spin", "lift", "drive"],
};
const WHOLE = new Set(["count", "poles", "layers", "cylinders", "turns", "strands"]);
function clean<T extends object>(raw: unknown, base: T, limits: Partial<Record<keyof T, [number, number]>>): T {
  const from = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...base } as Record<string, unknown>;
  for (const key of Object.keys(base)) {
    const [value, was] = [from[key], out[key]];
    const range = limits[key as keyof T];
    if (range) { if (typeof value === "number" && Number.isFinite(value)) out[key] = Math.min(range[1], Math.max(range[0], WHOLE.has(key) ? Math.round(value) : value)); }
    else if (typeof was === "boolean") { if (typeof value === "boolean") out[key] = value; }
    else if (CHOICES[key]?.includes(value) && !(key === "cooling" && ["air", "water"].includes(String(value)) !== ["air", "water"].includes(String(was)))) out[key] = value;
  }
  return out as T;
}
/** Anything from storage, a file or a link, made safe to use. Null when it is not a design at all. */
export function cleanDesign(raw: unknown): Design | null {
  if (!raw || typeof raw !== "object") return null;
  const from = raw as Record<string, unknown>;
  if (from.kind !== "motor" && from.kind !== "engine") return null;
  return {
    id: typeof from.id === "string" && /^[\w-]{1,40}$/.test(from.id) ? from.id : newId(), name: String(from.name ?? "").slice(0, 80), kind: from.kind,
    motor: clean(from.motor, MOTOR, MOTOR_LIMITS), engine: clean(from.engine, ENGINE, ENGINE_LIMITS), job: clean(from.job, JOB, JOB_LIMITS),
  };
}
