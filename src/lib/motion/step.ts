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
/**
 * Newton metres for each root of a watt: force grows with size, whatever the wire. Set so that the worst miss is as small as it can be over
 * ten makers' sheets, as frame x length in mm, amps, ohms of one coil and holding force in N·m (here / sheet):
 * SOYO SY20STH30-0604A 20 x 30, 0.6 A, 6.5 Ω, 0.01765 (x1.35) and SY42STH38-1684A 42.3 x 38, 1.68 A, 1.65 Ω, 0.36 (x1.01) and SY57STH76-2804A
 * 56.4 x 76, 2.8 A, 1.13 Ω, 1.89 (x0.98), pololu.com/file/0J635, 0J714 and 0J629; ATO FY86EL400A 86 x 118, 4 A, 0.97 Ω, 8.5 (x1.34), the sheet
 * named in library.ts; and from omc-stepperonline.com/download/<name>.pdf: 11HS12-0674S 28.2 x 33, 0.67 A, 5.6 Ω, 0.07 (x1.05); 17HS08-1004S
 * 42.3 x 20.5, 1 A, 3.7 Ω, 0.16 (x1.34); 17HS19-2004S1 42.3 x 48, 2 A, 1.4 Ω, 0.59 (x0.78); 23HS22-2804S 57.3 x 56, 2.8 A, 0.9 Ω, 1.2 (x1.19);
 * 23HS45-4204S 57.3 x 113, 4.2 A, 0.88 Ω, 3.0 (x1.08); 34HS59-5004D 86 x 151.5, 5 A, 1 Ω, 13 (x1.28). Makers differ this much at one size (a
 * 17HS19 has more magnet than most 48 mm ones), so every one of the ten lies inside the 30 % either way that the page states, and none
 * closer than that can be promised. The rule before (-16.433, 2.762, 1.024) had four of them outside: x0.66 to x1.42.
 */
export const STRENGTH = { from: -15.594, frame: 2.96, long: 0.66 };
export const stepStrength = (frame: number, long: number) => Math.exp(STRENGTH.from + STRENGTH.frame * Math.log(frame) + STRENGTH.long * Math.log(long));
export const STEP_OFF = 0.3;
/** Of a supply switched back and forth at full, the part that turns a motor: the first wave of a square one, 4/π. */
const REACH = 4 / Math.PI;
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
  /** Current that comes a little early eats up some of the volts the turning magnet makes. The driver lets it, so a stepper goes on past the speed where its own volts equal the supply. */
  const asks = (iq: number, omega: number, now: number) => {
    const [e, x] = [each * omega, teeth * omega * henry];
    const early = Math.min((x * e) / (ohms ** 2 + x ** 2), Math.sqrt(Math.max(0, now ** 2 - iq ** 2)));
    return Math.hypot(ohms * early + x * iq, ohms * iq - x * early + e);
  };
  /** A driver that runs out of volts switches the whole supply back and forth: of such a square wave the part that turns the motor is 4/π of the supply. */
  const reach = volts * REACH;
  /**
   * What is lost on the way, as a share of the holding force. Two things take it: iron that swaps its magnetism at each tooth, more often
   * the faster it turns (6 % for each 600 turns a minute of a 200-step motor), and a current that no longer follows the driver cleanly once
   * the full current needs more than four tenths of the supply's volts (a fifth of the holding force for each time the supply over that,
   * up to twice the supply). Fitted to the force at speed that SOYO publishes for three sizes, read from the curves in their sheets (pololu.com
   * files 0J635, 0J714, 0J629): the NEMA 8 SY20STH30-0604A at 24 V (13.7, 10.3, 9.8 and 8.3 mN·m at 225, 1200, 1500 and 1950 rpm: here 12.1,
   * 10.4, 9.7 and 8.5), the NEMA 17 SY42STH38-1684A at 24 V (0.24, 0.22, 0.195 and 0.185 N·m at 270, 450, 600 and 750 rpm: here 0.24, 0.22,
   * 0.20 and 0.18) and the NEMA 23 SY57STH76-2804A at 30 V (1.28, 0.95, 0.65 and 0.20 N·m at 150, 420, 675 and 840 rpm: here 1.29, 1.00, 0.55
   * and 0.23). One line for every motor (4 % and 15 % for each 600 turns a minute) fitted the two larger ones and left the small one, which
   * has volts to spare, with a third of its real force at 1950 rpm. In the last tenth of its speed the NEMA 23 is still put too low (0.05
   * against 0.15 N·m at 1020 rpm). A motor with no such driver, whose full current takes the whole supply even when it stands still (a
   * 28BYJ-48: 0.1 A through 50 Ω is its 5 V), loses nothing to the second of these until speed asks for more than that: counted from four
   * tenths it would lose 12 % at a crawl, where there is nothing for the current to follow.
   */
  const still = Math.max(0.4, (amps * ohms) / volts);
  const drag = (omega: number) => (sheet.holdNm / gear) * (0.06 * ((teeth * omega) / (50 * 20 * Math.PI)) + 0.2 * Math.max(0, Math.min(2, asks(amps, omega, amps) / volts) - still));
  /** The working current the supply can still push in at this speed (of the motor inside, radians a second). */
  const gets = (omega: number, now = amps) => {
    if (asks(now, omega, now) <= reach) return now;
    let [low, high] = [0, now];
    for (let k = 0; k < 24; k += 1) { const mid = (low + high) / 2; if (asks(mid, omega, now) <= reach) low = mid; else high = mid; }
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
      return { amps: wants, volts: can < amps ? (volts * wants) / Math.max(1e-9, can) : asks(wants, inner, amps) / REACH, has: volts, copper: copper(stands), takes: copper(60) + torque * omega };
    },
    warm: (_, __, seconds) => warm(seconds),
    jam: () => ({ amps, torque: sheet.holdNm, takes: copper(20), hot: copper(stands), warm: warm(FOR_GOOD), safe: Number(Math.sqrt((room * 0.7) / (2 * ohms * hotter(stands))).toPrecision(2)) }),
    flies: Infinity, inertia: sheet.inertia, magnets: null, extra: [], notes: [...notes, m("note.steps"), m("note.stepFast"), m("note.chopper")], knows: { heat: knowsHeat },
    size: [row("stepSize", 360 / (sheet.steps * gear), "°"), row("ohms", ohms, "Ω"), ...size],
  };
}
export function ownStep(d: StepDesign): Turner {
  return stepTurner(stepSheet(d), [m(d.fit ? "note.matched" : "note.step", { off: a(STEP_OFF * 100, "%") })], [row("weight", stepKg(d) * 1000, "g")], problemOfStep(d));
}
export const tryStep = (design: Design, test: Test): Report => tryTurner(ownStep(design.step), design, test);
