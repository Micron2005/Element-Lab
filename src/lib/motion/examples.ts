import { JOB } from "./doc";
import type { EngineDesign, Job, Kind } from "./types";

/** Jobs of very different sizes. Nothing about the motor is stored: it is worked out from the job each time. */
export const EXAMPLES: { id: string; kind: Kind; volts: number; job: Job }[] = [
  { id: "turntable", kind: "motor", volts: 3.7, job: { ...JOB, kind: "spin", torque: 0.0004, rpm: 300, minutes: 10 } },
  { id: "fan", kind: "motor", volts: 12, job: { ...JOB, kind: "spin", torque: 0.03, rpm: 1500, minutes: 240 } },
  { id: "winch", kind: "motor", volts: 24, job: { ...JOB, kind: "lift", liftKg: 20, drum: 50, liftSpeed: 0.15, minutes: 5 } },
  { id: "bike", kind: "motor", volts: 48, job: { ...JOB, kind: "drive", driveKg: 100, wheel: 680, kmh: 25, slope: 4, front: 0.5, minutes: 60 } },
  { id: "generator", kind: "engine", volts: 24, job: { ...JOB, kind: "spin", torque: 7, rpm: 3000, minutes: 60 } },
  { id: "car", kind: "engine", volts: 24, job: { ...JOB, kind: "drive", driveKg: 1100, wheel: 600, kmh: 110, slope: 2, front: 2, minutes: 60 } },
];

type Fuelled = Pick<EngineDesign, "fuel" | "strokes"> & { turbo?: boolean };
/** Published by their makers, collected on 2026-12-28: engine size in cc, most force in N·m and at what speed, most power in kW and at what speed. */
export const REAL: ({ id: string; cc: number; torque: number; at: number; kw: number; top: number } & Fuelled)[] = [
  { id: "trimmer", cc: 25, torque: 1, at: 5000, kw: 0.72, top: 7000, fuel: "petrol", strokes: 4 },
  { id: "trimmer", cc: 36, torque: 1.6, at: 5500, kw: 1, top: 7000, fuel: "petrol", strokes: 4 },
  { id: "trimmer", cc: 25, torque: 1.18, at: 6500, kw: 0.9, top: 7500, fuel: "petrol", strokes: 2 },
  { id: "saw", cc: 50, torque: 3.15, at: 7800, kw: 3, top: 10200, fuel: "petrol", strokes: 2 },
  { id: "kart", cc: 125, torque: 21, at: 9000, kw: 22, top: 11500, fuel: "petrol", strokes: 2 },
  { id: "moped", cc: 124, torque: 10.9, at: 6000, kw: 8, top: 7500, fuel: "petrol", strokes: 4 },
  { id: "garden", cc: 163, torque: 10.3, at: 2500, kw: 3.6, top: 3600, fuel: "petrol", strokes: 4 },
  { id: "garden", cc: 389, torque: 26.5, at: 2500, kw: 8.7, top: 3600, fuel: "petrol", strokes: 4 },
  { id: "bike", cc: 349, torque: 27, at: 4000, kw: 14.9, top: 6100, fuel: "petrol", strokes: 4 },
  { id: "race", cc: 599, torque: 61.7, at: 10500, kw: 87.1, top: 14500, fuel: "petrol", strokes: 4 },
  { id: "car", cc: 1496, torque: 152, at: 4500, kw: 97, top: 7000, fuel: "petrol", strokes: 4 },
  { id: "car", cc: 1798, torque: 174, at: 4400, kw: 98, top: 6000, fuel: "petrol", strokes: 4 },
  { id: "turbo", cc: 1984, torque: 380, at: 3500, kw: 221, top: 5500, fuel: "petrol", strokes: 4, turbo: true },
  { id: "turbo", cc: 2480, torque: 500, at: 3900, kw: 294, top: 6300, fuel: "petrol", strokes: 4, turbo: true },
  { id: "v8", cc: 5038, torque: 563, at: 4900, kw: 358, top: 7150, fuel: "petrol", strokes: 4 },
  { id: "dieselcar", cc: 1968, torque: 320, at: 2100, kw: 103, top: 4000, fuel: "diesel", strokes: 4, turbo: true },
  { id: "dieselcar", cc: 2967, torque: 650, at: 2100, kw: 230, top: 4200, fuel: "diesel", strokes: 4, turbo: true },
  { id: "truck", cc: 12777, torque: 2000, at: 1200, kw: 294, top: 1800, fuel: "diesel", strokes: 4, turbo: true },
];
/** The two nearest in size that burn the same fuel in the same way. */
export function beside(engine: EngineDesign) {
  const cc = ((Math.PI / 4) * engine.bore ** 2 * engine.stroke * engine.cylinders) / 1000;
  const far = (item: { cc: number }) => Math.abs(Math.log(item.cc / cc));
  return REAL.filter((item) => item.fuel === engine.fuel && item.strokes === engine.strokes && Boolean(item.turbo) === engine.boost > 0 && far(item) < 0.9).sort((x, y) => far(x) - far(y)).slice(0, 2);
}
