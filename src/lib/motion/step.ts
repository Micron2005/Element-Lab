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
 *
 * Round 10: twelve more sheets from omc-stepperonline.com/download/<name>.pdf showed that rule (-15.594, 2.96, 0.66) too strong for wide
 * frames: 34HS31-6004S 86 x 80, 6 A, 0.42 Ω, 4.8 N·m read x1.79, 42HS59-6004S 110 x 150, 7 A, 0.75 Ω, 22 N·m x1.84, 23HS16-0884S 57 x 42,
 * 0.88 A, 7.5 Ω, 0.60 N·m x1.75. Set again so that every one of the twenty-two sheets lies inside the range the page shows about its own
 * figure, with that range as narrow as it can be, which is 34 % either way: the ten above now x1.51, x0.94, x0.90, x1.15, x1.08, x1.18,
 * x0.75, x1.05, x1.03 and x1.12 in the order they are named, and 8HS11-0204S 20.3 x 27.3, 0.2 A, 24 Ω, 0.014 (x1.21); 8HS15-0604S 20.3 x
 * 39.3, 0.6 A, 11 Ω, 0.04 (x1.08); 14HS13-0804S 35.2 x 34.8, 0.8 A, 6.8 Ω, 0.18 (x1.03); 14HS20-1504S 35.2 x 52, 1.5 A, 2.8 Ω, 0.40
 * (x0.75); 17HS13-0404S 42.3 x 34, 0.4 A, 30 Ω, 0.26 (x1.21); 17HS24-2104S 42.3 x 60, 2.1 A, 1.6 Ω, 0.65 (x0.90); 23HS16-0884S (x1.51);
 * 23HS30-2804S 57.3 x 76.5, 2.8 A, 1.13 Ω, 1.9 (x0.94); 24HS34-3008D 60 x 88, coils side by side 4.2 A, 0.65 Ω, 3.1 (x0.82);
 * 34HS31-6004S (x1.48); 34HS59-6004S 86 x 151.5, 6 A, 0.70 Ω, 12 (x1.22); 42HS59-6004S (x1.51). No rule of frame and length does
 * better: makers' motors of one size differ twofold (14HS20 against 23HS16, by their magnets and teeth). The weakest three hold two
 * thirds of the figure here, which is the lower end of the range, so the page now says 35 % either way where it said 30.
 */
export const STRENGTH = { from: -14.999, frame: 2.684, long: 0.761 };
export const stepStrength = (frame: number, long: number) => Math.exp(STRENGTH.from + STRENGTH.frame * Math.log(frame) + STRENGTH.long * Math.log(long));
export const STEP_OFF = 0.35;
/** Coils from `from` mH on (wholly from `full`) are slow: a plain driver makes use of no more than `times` their own volts. See stepTurner. */
export const SLOW = { from: 7, full: 10, times: 5 };
/** How much quicker or slower than its sheet says a coil may be: sheets give inductance to a fifth either way. */
export const HENRY_OFF = 0.2;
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
  const { ohms, amps, volts, stands, coil, body, gear } = sheet;
  const teeth = sheet.steps / 4;
  // Two coils a quarter apart: at its best together they pull with root two times one of them.
  const each = sheet.holdNm / gear / (Math.SQRT2 * amps);
  /**
   * The same motor on some volts, with coils of some henry: what the sums below say of it. They are asked four times: as it is, as a
   * plain driver may leave it (see SLOW) and with coils a fifth quicker and slower than its sheet says (see HENRY_OFF).
   */
  const on = (volts: number, henry: number) => {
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
    /**
     * Round 10: thirteen more curves, from StepperOnline (omc-stepperonline.com/download/<name>_Torque_Curve.pdf), each read with the
     * drive its sheet names. The second loss is now counted by how much of the current is left over once the magnets' own volts are
     * met: a coil gives its own field of henry x amps against the magnets' (force for each amp, over teeth), and where the magnets' is
     * nearly all the current can cancel (SOYO's NEMA 23: 2.65 A of its 2.8 A) the motor falls off its curve early, as SOYO's does at
     * 840 rpm; where the current is twice that or more, the force goes on falling gently to twice the speed, as the makers' curves do.
     * Before, the loss was the same for all, and these read nothing where their makers still have force: a 23HS30-2804S at 48 V ended at
     * 1,310 rpm (maker: 0.50 N·m at 1,110, 0.18 at 1,500 with its driver at 2.69 A RMS), a 34HS31-6004S at 60 V at 1,117 rpm (maker: 1.22
     * N·m at 1,200). With the iron's share refitted to all sixteen curves (6.9 % at 600 turns a minute, growing a little slower than the
     * speed), the half-step curves, which are driven as this sum takes it (the sheet's current at the top of the wave), come out within
     * a fifth up to three quarters of their speed: 17HS19-2004S1 0.92 to 1.0 of its maker's from 90 to 600 rpm, 23HS45-4204S 0.84 to
     * 0.92, 17HS08-1004S 0.93 to 1.0, 14HS13-0804S 0.82 to 1.16 (1.4 near the end of its 12 V curve).
     */
    const still = Math.max(0.4, (amps * ohms) / volts);
    // No less than four tenths, the least any of the curves has. And a motor with no current driver (its full current takes the whole
    // supply) has no current to spare either way: it is counted as before, so a 28BYJ-48 keeps 95 % of its force at a tenth of its speed.
    const own = henry > 0 && still < 1 ? each / (teeth * henry) : amps;
    const drag = (omega: number, now = amps, iron = 1) => (sheet.holdNm / gear) * (iron * 0.069 * ((teeth * omega) / (50 * 20 * Math.PI)) ** 0.84 + 0.2 * Math.max(0, Math.min(2.09, asks(now, omega, now) / volts) - still) * Math.max(0.4, Math.min(1.5, own / now)));
    /** The working current the supply can still push in at this speed (of the motor inside, radians a second). */
    const gets = (omega: number, now = amps) => {
      if (asks(now, omega, now) <= reach) return now;
      let [low, high] = [0, now];
      for (let k = 0; k < 24; k += 1) { const mid = (low + high) / 2; if (asks(mid, omega, now) <= reach) low = mid; else high = mid; }
      return low;
    };
    return { asks, drag, gets };
  };
  const { asks, drag, gets } = on(sheet.volts, sheet.henry);
  const most = (omega: number, now = amps) => Math.max(0, (omega === 0 ? (sheet.holdNm / gear) * (now / amps) : each * gets(omega * gear, now) - drag(omega * gear)) * gear * (gear > 1 ? 0.9 : 1));
  /**
   * At speed the force left over is what the coils give less what the iron takes, and near the top that is a small difference of two
   * large amounts. A job is judged on the first of them, so many per cent either way, and the range shown is the same doubt told as force:
   * for a SOYO SY57STH76 at 30 V and 840 rpm that is 0.19 to 0.52 N·m about 0.32, where its maker's curve has about 0.2.
   */
  /**
   * Two more things the sheet does not say widen the range. How the driver is set: this sum takes the sheet's current as the most the
   * driver gives, at the top of its wave, which is how half-step and most small drivers are set. A driver set to that current as RMS
   * gives 1.4 times it at the top: up to the whole holding force at low speed (23HS30-2804S at 2.69 A RMS: 1.84 of its 1.9 N·m at 90
   * rpm, where this sum has 1.33) and force at speeds where this sum has none. The upper end is that drive, with nothing lost in the
   * iron and a quarter added, which is what it takes to hold the 23HS30's curve at 36 V to its end (0.12 N·m at 1,500 rpm). And the smallest motors
   * differ more than the sums can tell: SOYO's 20 mm SY20STH30 keeps 13.7 of its 17.65 mN·m at 225 rpm, StepperOnline's 20 mm
   * 8HS11-0204S has 1.9 of its 14 mN·m left at 210 rpm (half steps, 0.18 A, 24 V), though by its coils it should do as well. For a
   * motor that holds under 0.03 N·m the lower end follows that second curve (the sum's share is 1 / (1 + (rpm / 100)²) of it), fading
   * out by 0.06 N·m, where the 28 mm 11HS12-0674S is as steady as the large ones.
   */
  /**
   * Round 11: two more things that the range has to hold, from StepperOnline's own curves for motors that were in no fit
   * (omc-stepperonline.com/download/23HS41-1804S_Torque_Curve.pdf and 34HS46-5004D_Torque_Curve.pdf, both at half steps).
   *
   * A sheet gives inductance to a fifth either way ("12.00 ± 20 % at 1 kHz", the 23HS41's own sheet), measured with a small current.
   * The 34HS46-5004D (5 A, 1.0 Ω, 11 mH, 8.5 N·m) at 36 V has 5.3 N·m at 180 rpm where 11 mH lets these sums reach 3.9 (5.2 at the
   * most): with 8.8 mH, 6.2 at the most. And a 14HS13-0804S (10 mH) at 12 V has 0.074 and 0.059 N·m at 300 and 360 rpm where the range
   * began at 0.083 and 0.063: with 12 mH it begins at 0.069 and 0.049. So both ends also take coils a fifth quicker and a fifth slower
   * (HENRY_OFF). Of the 138 points of round 10 that leaves 6 outside, where 9 were.
   *
   * And slow coils on many times their own volts. The 23HS41-1804S (1.8 A, 2.55 Ω, 12 mH, 2.4 N·m: 4.6 V of its own) gives its maker at
   * 48 V hardly more than at 24 V: 1.24, 0.96, 0.76 and 0.44 N·m at 120, 240, 270 and 300 rpm, against 1.30, 0.66, 0.54 and 0.30 at 24 V.
   * These sums gain all that twice the volts can give (1.64, 1.45, 1.40 and 1.35 N·m), as the same maker's motors on its digital drivers
   * do (23HS32-4004S, 3.2 mH, at 36 and 48 V: every point inside the range), and as a 23HS45-4204S (3.8 mH) at half steps on ten times
   * its own volts does. What a plain half-step driver makes of a supply that is far more than a slow coil needs, nothing in a sheet
   * tells: so for coils from 7 mH on (all of it from 10 mH) the lower end is what the motor gives on five times its own volts (SLOW),
   * which holds these two curves and the 34HS46's last point (0.6 N·m at 300 rpm, where the range began at 0.94). The figure in the
   * middle stays what a good driver gets, and a job that asks for more than the lower end is told what decides (`unsure`): no pass.
   * A rule of thumb from two motors: the page says that such motors are less sure.
   */
  /**
   * Round 13: a 17HS13-0404S (0.4 A, 30 Ω, 37 mH) on 24 V needs half of its supply for its own ohms, and its maker shows 0.058, 0.040 and
   * 0.026 N·m at 660, 900 and 1,320 rpm, where the range ended at 0.057, 0.030 and 0.006. What its coils can take in by their volts, ohms and
   * henry alone is 0.082, 0.064 and 0.041. So where a motor's own volts are from four to five tenths of the supply the upper end goes up to
   * that, with nothing lost on the way: such a driver has hardly any volts to switch off, and the second loss was fitted to motors with many.
   */
  const bare = Math.max(0, Math.min(1, ((amps * ohms) / volts - 0.4) / 0.1));
  const hot = Math.SQRT2 * amps;
  const small = Math.max(0, Math.min(1, (0.06 - sheet.holdNm / gear) / 0.03));
  const slow = Math.max(0, Math.min(1, (sheet.henry * 1000 - SLOW.from) / (SLOW.full - SLOW.from)));
  const plainVolts = volts - slow * Math.max(0, volts - SLOW.times * amps * ohms);
  const plain = plainVolts < volts * 0.999 ? on(plainVolts, sheet.henry) : null;
  const [quick, lazy] = [on(volts, sheet.henry * (1 - HENRY_OFF)), on(volts, sheet.henry * (1 + HENRY_OFF))];
  const out = gear * (gear > 1 ? 0.9 : 1);
  /** The least that one of these gives at a speed of the motor inside: its pull less a fifth (as the sheet's holding force may be), less what is lost. */
  const least = (one: ReturnType<typeof on>, inner: number) => Math.max(0, (each * one.gets(inner)) / (1 + sheet.off) - one.drag(inner));
  const spread = (omega: number): [number, number] => {
    if (omega === 0) return [most(0) * (1 - sheet.off), most(0) * (1 + sheet.off)];
    const inner = omega * gear;
    const [pull, lost, share] = [each * gets(inner), drag(inner), 1 - Math.min(0.9, sheet.off)];
    const driven = (each * gets(inner, hot) - drag(inner, hot, 0)) * 1.25;
    const doubt = 1 / (1 + small * ((inner * 200) / sheet.steps / TURN / 100) ** 2);
    return [Math.min(Math.max(0, pull / (1 + sheet.off) - lost), least(lazy, inner), plain ? least(plain, inner) : Infinity) * out * doubt, Math.max(0, pull / share - lost, driven, bare * pull, (each * quick.gets(inner)) / share - quick.drag(inner)) * out];
  };
  /**
   * A job between the lower end of that range and the figure: no pass, and what decides. The findings on amps and volts already say so
   * down to the sheet's own force less a fifth (`own`); this one says it for slower coils, for a plain driver and for the smallest
   * motors, which all reach further down.
   */
  const unsure: Turner["unsure"] = (torque, omega) => {
    if (!(omega > 0)) return null;
    const [inner, has, low] = [omega * gear, most(omega), spread(omega)[0]];
    if (torque > has || torque <= low) return null;
    const own = least(on(volts, sheet.henry), inner);
    const [coils, driver] = [least(lazy, inner), plain ? least(plain, inner) : Infinity];
    const id = Math.min(coils, driver) < own * 0.999 ? (driver < coils ? "driver" : "coils") : low < own * out * 0.999 ? "small" : null;
    if (!id) return null;
    return { id, level: "warn", used: torque / Math.max(1e-12, has), text: m({ driver: "find.stepSlow", coils: "find.stepCoils", small: "find.stepSmall" }[id], { low: a(low, "N·m"), has: a(has, "N·m") }) };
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
    problem, volts, limit: amps, stands, room, off: sheet.off, heatOff: sheet.heatOff, most: (omega) => most(omega), spread, unsure, top: low / TURN, lasting: (omega) => most(omega, always),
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
    flies: Infinity, inertia: sheet.inertia, magnets: null, extra: [], notes: [...notes, m("note.steps"), m("note.stepFast"), m("note.stepBand"), m("note.chopper"), m("note.stepDriver"), ...(small > 0 ? [m("note.stepSmall")] : []), ...(plain ? [m("note.stepSlow", { mh: a(Number((sheet.henry * 1000).toPrecision(2)), "mH"), n: Number((volts / (amps * ohms)).toPrecision(2)), volts: a(Number(plainVolts.toPrecision(2)), "V") })] : [])], knows: { heat: knowsHeat },
    size: [row("stepSize", 360 / (sheet.steps * gear), "°"), row("ohms", ohms, "Ω"), ...size],
  };
}
export function ownStep(d: StepDesign): Turner {
  return stepTurner(stepSheet(d), [m(d.fit ? "note.matched" : "note.step", { off: a(STEP_OFF * 100, "%") })], [row("weight", stepKg(d) * 1000, "g")], problemOfStep(d));
}
export const tryStep = (design: Design, test: Test): Report => tryTurner(ownStep(design.step), design, test);
