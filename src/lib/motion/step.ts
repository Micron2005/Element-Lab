import { type Fit, forceSure, heatSure } from "./fitted";
import { FOR_GOOD, hotter, OUTSIDE, warmBoth } from "./heat";
import { COOLING } from "./motor";
import { a, HEAT_OFF, m, row, TURN, type Turner, tryTurner } from "./turner";
import type { Design, Report, Test } from "./types";

/** A stepper: a toothed magnet that is pulled from tooth to tooth. Square outside, sizes in millimetres. */
export interface StepDesign {
  frame: number;
  long: number;
  /** Steps in one turn. */
  steps: 200 | 400;
  /** Of each of the two coils, and what the driver holds the current at. */
  ohms: number;
  amps: number;
  volts: number;
  cooling: "still" | "open" | "fan" | "metal";
  fit?: Fit;
}
export interface StepSheet { holdNm: number; ohms: number; henry: number; amps: number; volts: number; steps: number; stands: number; coil: { heat: number; loses: number }; body: { heat: number; loses: number }; gear: number; inertia: number; off: number; heatOff?: number }

/** Makers rate a stepper by how warm it really gets, some 80 degrees above the room, and warm copper takes more than its cold ohms say. */
export const WARM = hotter(105);
/** Newton metres for each root of a watt. Fitted to what makers publish, see the plan: force grows with size, whatever the wire. */
export const STRENGTH = { from: -16.433, frame: 2.762, long: 1.024 };
export const stepStrength = (frame: number, long: number) => Math.exp(STRENGTH.from + STRENGTH.frame * Math.log(frame) + STRENGTH.long * Math.log(long));
export const STEP_OFF = 0.3;
/** Watts at which makers rate a stepper of this size: its skin then runs some 60 to 80 degrees above the room. */
export const usualWatts = (d: Pick<StepDesign, "frame" | "long">) => 0.0286 * (4 * d.frame * d.long + 2 * d.frame ** 2) ** 0.64;
export const stepKg = (d: Pick<StepDesign, "frame" | "long">) => d.frame ** 2 * d.long * 4.3e-6;

export function stepSheet(d: StepDesign): StepSheet {
  const { flux = 1, cool = 1 } = d.fit ?? {};
  const watts = 2 * d.amps ** 2 * d.ohms;
  const usual = usualWatts(d);
  // The teeth are nearly full at the rated current: past it, more current gives ever less.
  const over = watts / usual;
  const root = Math.sqrt(watts) / (1 + (over / 3) ** 2) ** 0.25;
  const kg = stepKg(d);
  return {
    holdNm: flux * stepStrength(d.frame, d.long) * root * (d.steps === 400 ? 0.92 : 1), ohms: d.ohms, henry: d.ohms * 0.0017 * (d.frame / 42) ** 2, amps: d.amps, volts: d.volts, steps: d.steps, stands: 130,
    coil: { heat: kg * 0.12 * 385, loses: (cool * WARM * 0.35 * usual) / 4 }, body: { heat: kg * 0.8 * 460, loses: cool * WARM * COOLING[d.cooling] * (4 * d.frame * d.long + 2 * d.frame ** 2) * 1e-6 }, gear: 1, inertia: 0.5 * kg * 0.25 * (d.frame * 0.3e-3) ** 2, off: forceSure(d, STEP_OFF), heatOff: heatSure(d, HEAT_OFF),
  };
}
export function problemOfStep(d: StepDesign): string | null {
  return d.volts < d.amps * d.ohms ? "motion.cannot.stepVolts" : null;
}
/** A stepper as something that turns. It takes its full current whether it works or not, and when asked too much it does not slow down: it loses its place. */
export function stepTurner(sheet: StepSheet, notes: Turner["notes"], size: Turner["size"] = [], problem: string | null = null, knowsHeat = true): Turner {
  const { ohms, henry, amps, volts, stands, coil, body, gear } = sheet;
  const teeth = sheet.steps / 4;
  // Two coils a quarter apart: at its best together they pull with root two times one of them.
  const each = sheet.holdNm / gear / (Math.SQRT2 * amps);
  /** Iron that swaps its magnetism this often, on top of the bearings. Fitted to the force at speed that makers publish. */
  const drag = (omega: number) => (sheet.holdNm / gear) * (0.04 + 0.15 * ((teeth * omega) / (50 * 20 * Math.PI)));
  /** Current that comes a little early eats up some of the volts the turning magnet makes. The driver lets it, so a stepper goes on past the speed where its own volts equal the supply. */
  const asks = (iq: number, omega: number, now: number) => {
    const [e, x] = [each * omega, teeth * omega * henry];
    const early = Math.min((x * e) / (ohms ** 2 + x ** 2), Math.sqrt(Math.max(0, now ** 2 - iq ** 2)));
    return Math.hypot(ohms * early + x * iq, ohms * iq - x * early + e);
  };
  /** The working current the supply can still push in at this speed (of the motor inside, radians a second). */
  const gets = (omega: number, now = amps) => {
    if (asks(now, omega, now) <= volts) return now;
    let [low, high] = [0, now];
    for (let k = 0; k < 24; k += 1) { const mid = (low + high) / 2; if (asks(mid, omega, now) <= volts) low = mid; else high = mid; }
    return low;
  };
  const most = (omega: number, now = amps) => Math.max(0, (omega === 0 ? (sheet.holdNm / gear) * (now / amps) : each * gets(omega * gear, now) - drag(omega * gear)) * gear * (gear > 1 ? 0.9 : 1));
  /**
   * At speed the force left over is what the coils give less what the iron takes, and near the top that is a small difference of two
   * large amounts. A job is judged on the first of them, so many per cent either way, and the range shown is the same doubt told as force:
   * for a SOYO SY57STH76 at 30 V and 840 rpm that is 0.19 to 0.52 N·m about 0.32, where its maker's curve has about 0.2.
   */
  const spread = (omega: number): [number, number] => {
    if (omega === 0) return [most(0) * (1 - sheet.off), most(0) * (1 + sheet.off)];
    const [pull, lost, out] = [each * gets(omega * gear), drag(omega * gear), gear * (gear > 1 ? 0.9 : 1)];
    return [Math.max(0, pull / (1 + sheet.off) - lost) * out, Math.max(0, pull / (1 - Math.min(0.9, sheet.off)) - lost) * out];
  };
  const chain = 1 / (1 / coil.loses + 1 / body.loses);
  const copper = (hot: number) => 2 * amps ** 2 * ohms * hotter(hot);
  let [low, high] = [0, 1e5];
  for (let k = 0; k < 40; k += 1) { const mid = (low + high) / 2; if (most(mid) > 0) low = mid; else high = mid; }
  const warm = (seconds: number) => warmBoth(coil, body, (hot) => [copper(hot), 0], seconds, stands);
  const room = (stands - OUTSIDE) * chain;
  /** The current it stands for hours: all of it, or less when that is too hot. */
  const always = Math.min(amps, Math.sqrt(room / (2 * ohms * hotter(stands))));
  return {
    problem, volts, limit: amps, stands, room, off: sheet.off, heatOff: sheet.heatOff, most: (omega) => most(omega), spread, top: low / TURN, lasting: (omega) => most(omega, always),
    run: (torque, omega) => {
      const inner = omega * gear;
      const need = torque / gear / (gear > 1 ? 0.9 : 1) + drag(inner);
      const wants = omega === 0 ? (torque / Math.max(1e-12, sheet.holdNm)) * amps : need / each;
      const can = gets(inner);
      // Where the supply sets the most it can do, the volts it asks for are the share of that.
      return { amps: wants, volts: can < amps ? (volts * wants) / Math.max(1e-9, can) : asks(wants, inner, amps), has: volts, copper: copper(stands), takes: copper(60) + torque * omega };
    },
    warm: (_, __, seconds) => warm(seconds),
    jam: () => ({ amps, torque: sheet.holdNm, takes: copper(20), hot: copper(stands), warm: warm(FOR_GOOD), safe: Number(Math.sqrt((room * 0.7) / (2 * ohms * hotter(stands))).toPrecision(2)) }),
    flies: Infinity, inertia: sheet.inertia, magnets: null, extra: [], notes: [...notes, m("note.steps"), m("note.stepFast")], knows: { heat: knowsHeat },
    size: [row("stepSize", 360 / (sheet.steps * gear), "°"), row("ohms", ohms, "Ω"), ...size],
  };
}
export function ownStep(d: StepDesign): Turner {
  return stepTurner(stepSheet(d), [m(d.fit ? "note.matched" : "note.step", { off: a(STEP_OFF * 100, "%") })], [row("weight", stepKg(d) * 1000, "g")], problemOfStep(d));
}
export const tryStep = (design: Design, test: Test): Report => tryTurner(ownStep(design.step), design, test);
