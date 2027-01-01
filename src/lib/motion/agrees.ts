import type { BoughtDesign } from "./bought";
import type { Finding, Msg, Report } from "./types";

/**
 * Does a data sheet agree with itself? A sheet that was typed in can have a figure in the wrong unit (kg·cm where newton metres are asked),
 * and the sums then give out more work than goes in. No test may pass on such a sheet: it is refused, with the figure that breaks it and
 * the unit that would mend it. Every rule here is one that a real part cannot break; the parts of the library all keep them (sheets.test).
 */
const m = (key: string, vars?: Msg["vars"]): Msg => ({ key: `motion.${key}`, vars });
const a = (n: number, u: string) => ({ n, u });
const TURN = Math.PI / 30;
const label = (key: string): Msg => m(`bought.${key}`);

/** A figure of the sheet that fits when it is read in another unit. */
export interface Slip { id: string; key: string; unit: string; now: number; show: string; patch: Record<string, number> }
export interface Disagree { text: Msg; slips: Slip[]; also?: Msg }

/** Units a turning force is sold in, as newton metres. */
/** The units the form takes a turning force in, as newton metres. What is kept is always newton metres. */
export const TORQUE_UNITS: Record<string, number> = { "N·m": 1, "mN·m": 0.001, "N·cm": 0.01, "kg·cm": 0.0980665, "oz·in": 0.00706155, "lb·in": 0.1129848, "lb·ft": 1.355818 };
/** What one of each unit of plain force is in newtons. */
export const FORCE_UNITS: Record<string, number> = { N: 1, kgf: 9.80665, gf: 0.00980665, lbf: 4.448222, ozf: 0.2780139 };
/** The unit a figure of a data sheet is kept in, by its name: turning forces end in Nm, plain ones in N. */
export const unitsFor = (key: string): { kept: string; units: Record<string, number> } | null => (key.endsWith("Nm") ? { kept: "N·m", units: TORQUE_UNITS } : key.endsWith("N") ? { kept: "N", units: FORCE_UNITS } : null);
const TORQUE = Object.entries({ "kg·cm": 0.0980665, "oz·in": 0.00706155, "mN·m": 0.001, "N·cm": 0.01, "g·cm": 9.80665e-5 });
const FORCE: [string, number][] = [["g", 0.00980665], ["oz", 0.2780139], ["mN", 0.001]];
const three = (n: number) => Number(n.toPrecision(3));
const joules = (n: number) => (n < 1 ? a(n * 1000, "mJ") : a(n, "J"));

/**
 * The units that would put a figure right: `share` is how many times over the limit it is now, and a unit fits when it brings that
 * between `least` and 1. The nearest to `usual` comes first, and at most two are named.
 */
function fits(n: Record<string, number>, keys: string[], share: number, units: [string, number][], show: string, [least, usual]: [number, number], power = 1): Slip[] {
  const [key] = keys;
  return units.map(([unit, by]) => ({ unit, by, at: share * by ** power })).filter((one) => one.at >= least && one.at <= 1)
    .sort((x, y) => Math.abs(Math.log(x.at / usual)) - Math.abs(Math.log(y.at / usual))).slice(0, 2)
    .map(({ unit, by }) => ({ id: `slip-${key}-${unit}`, key, unit, now: three(n[key] * by), show, patch: Object.fromEntries(keys.filter((one) => n[one] > 0).map((one) => [one, three(n[one] * by)])) }));
}
/** The two best of several lists, nearest first within each. */
const two = (...lists: Slip[][]) => lists.flat().slice(0, 2);
/**
 * The best of each list first. Where two figures can each be the one in another unit and nothing in the sheet tells which (a horsepower is
 * 0.746 kW and a newton metre 0.738 lb·ft), both are named: the first list alone used to fill both places.
 */
const each = (...lists: Slip[][]) => [...lists.map((list) => list[0]), ...lists.flatMap((list) => list.slice(1))].filter(Boolean).slice(0, 2);
const swapped = (low: string, high: string): Disagree => ({ text: m("sheet.swapped", { low: label(low), high: label(high) }), slips: [] });

/** The most that still counts as rounding: Pololu's 3042 gearmotor, typed right, comes to 1.13 times what its currents allow. */
export const ROUNDING = 1.3;

function spin(n: Record<string, number>, geared: boolean): Disagree | null {
  if (n.idleAmps >= n.stallAmps) return swapped("idleAmps", "stallAmps");
  // The same sums as spinSheet: what each amp gives, from the speed it reaches on its volts.
  const ohms = n.volts / n.stallAmps;
  const e = (n.volts - n.idleAmps * ohms) / (n.idleRpm * TURN);
  const can = e * (n.stallAmps - n.idleAmps);
  const keeps = n.stallNm / can;
  // The best share of the electricity that a motor with these four figures turns into work.
  const best = keeps * (1 - Math.sqrt(n.idleAmps / n.stallAmps)) ** 2;
  if (keeps > ROUNDING || best >= 1) {
    // What is left after the unit is put right has to look like a motor: gears keep a quarter or more, a bare motor six tenths.
    const slips = fits(n, ["stallNm"], keeps / ROUNDING, TORQUE, "N·m", [(geared ? 0.25 : 0.6) / ROUNDING, 0.8 / ROUNDING]);
    const text = keeps > ROUNDING ? m("sheet.spin", { says: a(n.stallNm, "N·m"), can: a(can, "N·m"), n: three(keeps) }) : m("sheet.spinBest", { n: Math.round(best * 100) });
    return { text, slips, ...(geared ? { also: m("sheet.shaft") } : {}) };
  }
  // Far too little is no free work, but it is not this motor either. A motor without gears keeps 0.85 or more of it (the brushed ones of the
  // library: 0.86 to 1.1) and spur gears keep half or more, a worm a fifth: so under a fifth, or a tenth with gears, a figure is in another unit.
  if (keeps < (geared ? 0.1 : 0.2)) {
    // Sellers of worm motors list the force it is rated to work at, a fifth to a half of what it holds (JGY-370 tables: 5.6 kg·cm rated
    // at 30 rpm, where 12 V and 1.6 A through its worm could hold some 20). Nothing in four figures tells that from a speed in another
    // unit, so the sheet has to say it: with the same force typed as its rated one, it is tested with that as its most.
    if (geared && isRated(n) && keeps >= 0.02) return null;
    const slips = two(fits(n, ["idleRpm"], keeps / ROUNDING, [["rad/s", 30 / Math.PI], ["1/s", 60]], "rpm", [0.3 / ROUNDING, 0.8 / ROUNDING]), fits(n, ["stallAmps", "idleAmps"], keeps / ROUNDING, [["mA", 0.001]], "A", [0.3 / ROUNDING, 0.8 / ROUNDING], -1));
    return { text: m("sheet.spinLow", { says: a(n.stallNm, "N·m"), can: a(can, "N·m"), n: three(1 / keeps) }), slips, ...(geared ? { also: m("sheet.rated", { says: a(n.stallNm, "N·m") }) } : {}) };
  }
  return null;
}
/** The force held still is the one the motor is rated to work at: the sheet gave no other. */
export const isRated = (n: Record<string, number>) => n.ratedNm > 0 && n.stallNm <= n.ratedNm * 1.001;

/**
 * A brushless motor's own figures. Its ohms are between two wires and its most amps are the peak in one, so `amps × ohms` is the volts
 * that current needs with the motor held still: no supply it is made for pushes more. Ten real sheets have 0.03 to 1.0 of their volts
 * there (T-Motor F60 Pro IV 0.11, MN5208 0.13, ODrive D6374 0.15, SunnySky X2212 0.18; the iFlight GM4108H gimbal motor and ODrive's
 * BotWheel exactly 1). And by weight: at their most amps they turn with 2.1 to 6.5 N·m for each kg (the same ten), the strongest
 * direct-drive ones some 10 to 20 (from memory), so 40 is no motor.
 */
/**
 * Which amps the sheet of a brushless motor counts. Hobby motors (drones, boats, skateboards) are sold by the amps of a test at full
 * throttle, read at the battery: Hobbywater's 6374 is sold as 3600 W with 75 A on 48 V, which is volts times those amps. Motors sold to be steered (ODrive, gimbal motors) give the peak in each of the three wires, and nearly always a current they
 * take all day. The form asks (`wireAmps`); a sheet that was saved before it asked is told by that lasting current.
 */
export const countsWires = (n: Record<string, number>): boolean => (n.wireAmps === undefined ? n.contAmps > 0 : n.wireAmps > 0);
/** Newton metres times Kv for one such amp: 30/π for an amp from the battery at full throttle, and √3/2 of that for the peak in a wire. */
export const perAmp = (n: Record<string, number>): number => (30 / Math.PI) * (countsWires(n) ? Math.sqrt(3) / 2 : 1);
function brushless(n: Record<string, number>): Disagree | null {
  if (n.idleAmps > 0 && n.idleAmps >= n.maxAmps) return swapped("idleAmps", "maxAmps");
  if (n.contAmps > n.maxAmps) return swapped("maxAmps", "contAmps");
  const needs = n.maxAmps * n.ohms;
  if (needs > n.volts * ROUNDING) {
    const share = needs / n.volts / ROUNDING;
    const slips = each(fits(n, ["ohms"], share, [["mΩ", 0.001]], "Ω", [0.02, 0.13]), fits(n, ["maxAmps"], share, [["W", 1 / n.volts], ["mA", 0.001]], "A", [0.02, 0.13]));
    return { text: m("sheet.blPush", { amps: a(n.maxAmps, "A"), ohms: a(n.ohms, "Ω"), needs: a(needs, "V"), volts: a(n.volts, "V") }), slips };
  }
  const turns = (perAmp(n) / n.kv) * n.maxAmps;
  if (n.grams > 0 && turns / (n.grams / 1000) > 40) {
    const share = turns / (n.grams / 1000) / 40;
    const slips = each(fits(n, ["kv"], share, [["rad/s/V", 30 / Math.PI], ["rpm/mV", 1000]], "rpm/V", [0.02, 0.25], -1), fits(n, ["grams"], share, [["kg", 1000], ["oz", 28.35]], "g", [0.02, 0.25], -1));
    return { text: m("sheet.blWeight", { says: a(turns, "N·m"), amps: a(n.maxAmps, "A"), grams: a(n.grams, "g"), each: a(turns / (n.grams / 1000), "N·m") }), slips };
  }
  return null;
}
/**
 * How strong a brushless motor is for its weight, against the weakest of ten real sheets: newton metres for each root of a watt of
 * heat, by kg^0.83. The ten have 0.29 to 0.60 (SunnySky X2212 0.29, EMAX RS2205 0.30, T-Motor F60 0.37, MN5208 0.40, ODrive BotWheel
 * 0.45, Turnigy SK3 6374 0.51, iFlight GM4108H 0.60). A weak motor is no impossible one, so this refuses nothing: under a third of the
 * weakest, the result says that its Kv or its ohms look wrong. Kv ten times too large gives 0.04, milliohms typed as ohms 0.013.
 */
export function weakFor(n: Record<string, number>): number {
  const strength = strengthOf(n);
  return strength > 0 && strength < 0.1 ? 0.29 / strength : 0;
}
const strengthOf = (n: Record<string, number>): number => (n.grams > 0 && n.kv > 0 && n.ohms > 0 ? 8.27 / n.kv / Math.sqrt(0.75 * n.ohms) / (n.grams / 1000) ** 0.83 : 0);
/** The same the other way: the ten have 0.60 at most and flat motors for large propellers some 0.9 (from memory). Kv typed in radians a second reads 9.55 times too strong: 2.5 to 5.7. */
const STRONGEST = 1.6;

/** How far over what its motor can give the sheet of a servo may be before it is refused. */
export const SERVO_SLACK = 3;
/** Newton metres for each kg of a servo from which on it would be among the strongest made. */
const SERVO_STRONG = 50;
/** Ounces-inches typed while the form stood on kilograms-centimetres are kept as 13.9 times too much: 0.00706155 / 0.0980665. */
const SERVO_UNITS: [string, number][] = [...TORQUE, ...Object.entries({ "oz·in": 0.0720078 })];
function servo(n: Record<string, number>): Disagree | null {
  if (n.stallAmps > 0 && n.idleAmps >= n.stallAmps) return swapped("idleAmps", "stallAmps");
  // A servo gives its most work at half its force and half its speed: force x speed / 4. Its motor, however good, gives at most a quarter
  // of its volts times the current it takes when held still (half the volts are lost in its wire there, at half the current).
  // Real sheets come to 0.3 to 0.7 of that (FS90 0.32, S3003 0.37, HS-645MG 0.41, MG90S 0.55, HS-422 0.56, SC-1256TG 0.71), but hobby
  // sheets do not all keep to it: a DS3235 has 2.2 times as much. So three times is the line (SERVO_SLACK). Kilograms-centimetres typed
  // as newton metres are 10.2 times too much, so 3.3 and more: an S3003 with its 0.8 A comes to 3.8.
  const out = (n.stallNm * (Math.PI / 3 / n.sec60)) / 4;
  if (n.stallAmps > 0) {
    const can = (n.volts * n.stallAmps) / 4;
    if (out > can * SERVO_SLACK) return { text: m("sheet.servo", { out: a(out, "W"), can: a(can, "W"), n: three(out / can) }), slips: fits(n, ["stallNm"], out / can / SERVO_SLACK, SERVO_UNITS, "N·m", [0.08, 0.17]) };
  }
  // Without its current, its weight: the best brushless servos give some 300 to 400 W for each kg (from memory), so 1000 is none.
  // Its force for its weight: the library's three hold 8, 16 and 52 N·m for each kg (Hitec HS-422, FEETECH FS90, DSServo DS3235), the
  // strongest hobby servos about 100 (150 kg·cm from 162 g, 80 kg·cm from 80 g: from memory). Typed in kg·cm, a small servo reads 160 and more.
  if (n.grams > 0 && n.stallNm / (n.grams / 1000) > 150) return { text: m("sheet.servoForce", { says: a(n.stallNm, "N·m"), grams: a(n.grams, "g"), each: a(n.stallNm / (n.grams / 1000), "N·m") }), slips: fits(n, ["stallNm"], n.stallNm / (n.grams / 1000) / 150, SERVO_UNITS, "N·m", [0.03, 0.12]) };
  if (n.grams > 0 && out / (n.grams / 1000) > 1000) return { text: m("sheet.servoWeight", { out: a(out, "W"), grams: a(n.grams, "g") }), slips: fits(n, ["stallNm"], out / (n.grams / 1000) / 1000, TORQUE, "N·m", [0.01, 0.1]) };
  return null;
}

function screw(n: Record<string, number>): Disagree | null {
  if (n.speedLoad > 0 && n.speedLoad > n.speedIdle * 1.02) return swapped("speedIdle", "speedLoad");
  if (n.ampsLoad > 0 && n.ampsIdle > n.ampsLoad) return swapped("ampsLoad", "ampsIdle");
  if (!(n.speedLoad > 0 && n.ampsLoad > 0)) return null;
  const out = (n.pushN * n.speedLoad) / 1000;
  const takes = n.volts * n.ampsLoad;
  if (out <= takes) return null;
  // Speeds are also sold in mm a minute and inches a second; forces in newtons by all, so a force far too large is mostly grams.
  const slips = two(fits(n, ["speedLoad", "speedIdle"], out / takes, [["mm/min", 1 / 60]], "mm/s", [0.02, 0.3]), fits(n, ["pushN", "locksN"], out / takes, FORCE, "N", [0.02, 0.3]));
  return { text: m("sheet.screw", { force: a(n.pushN, "N"), speed: a(n.speedLoad, "mm/s"), out: a(out, "W"), takes: a(takes, "W") }), slips };
}

function step(n: Record<string, number>): Disagree | null {
  const hold = n.holdNm / n.gear;
  const watts = 2 * n.amps ** 2 * n.ohms;
  const each = hold / Math.sqrt(watts);
  // Newton metres for each root of a watt, by weight. Ten makers' sheets (see STRENGTH in step.ts) have 0.14 to 0.45 for each kg.
  if (n.grams > 0) {
    const most = 1.2 * (n.grams / 1000);
    if (each > most) return { text: m("sheet.stepWeight", { says: a(n.holdNm, "N·m"), most: a(most * Math.sqrt(watts) * n.gear, "N·m"), grams: a(n.grams, "g") }), slips: fits(n, ["holdNm"], each / most, TORQUE, "N·m", [0.08, 0.3]) };
  } else {
    // Without its weight, the heat in its coils tells its size. The same ten sheets lie at or under 0.004 x watts^1.75; three times that is none.
    const most = 0.012 * watts ** 1.75;
    if (each > most) return { text: m("sheet.stepHeat", { says: a(n.holdNm, "N·m"), most: a(most * Math.sqrt(watts) * n.gear, "N·m"), watts: a(watts, "W") }), slips: fits(n, ["holdNm"], each / most, TORQUE, "N·m", [0.01, 0.2]) };
  }
  // The magnet's pull on a coil against the coil's own: on those sheets 0.3 to 1.4 times. Six times is no stepper, or not this inductance.
  if (n.mH > 0) {
    const teeth = 360 / n.stepDeg / 4;
    const share = hold / (Math.SQRT2 * teeth * (n.mH / 1000) * n.amps ** 2);
    if (share > 6) return { text: m("sheet.stepCoil", { says: a(n.holdNm, "N·m"), n: three(share) }), slips: two(fits(n, ["holdNm"], share / 6, TORQUE, "N·m", [0.03, 0.2]), fits(n, ["mH"], share / 6, [["H", 1000]], "mH", [0.03, 0.2], -1)) };
  }
  return null;
}

/**
 * Work in one stroke for each kg of the whole part. Iron carries 2 tesla at most, which is 1.6 J in each cm³ of gap. The gap that is swept
 * is under a sixth of the part, and the part weighs 5 g or more for each cm³: so 50 J for each kg is the wall, and sold ones give 1 to 5.
 */
const STROKE = 50;
function coil(n: Record<string, number>, turns: boolean): Disagree | null {
  if (!(n.grams > 0)) return null;
  const forces = turns ? [n.startNm, n.endNm] : [n.farN, n.midN, n.nearN].filter((one) => one > 0);
  const mean = forces.reduce((sum, one) => sum + one, 0) / forces.length;
  const work = mean * (turns ? (n.angle * Math.PI) / 180 : n.far / 1000);
  const most = STROKE * (n.grams / 1000);
  if (work <= most) return null;
  const slips = turns ? fits(n, ["startNm", "endNm"], work / most, TORQUE, "N·m", [0.01, 0.1]) : fits(n, ["farN", "midN", "nearN", "locksN"], work / most, FORCE, "N", [0.01, 0.1]);
  return { text: m("sheet.stroke", { work: joules(work), most: joules(most), grams: a(n.grams, "g") }), slips };
}

function linear(n: Record<string, number>, turns: boolean): Disagree | null {
  const [always, most] = turns ? [n.alwaysNm, n.mostNm] : [n.alwaysN, n.mostN];
  if (always > most) return swapped(turns ? "mostNm" : "mostN", turns ? "alwaysNm" : "alwaysN");
  if (!(n.grams > 0)) return null;
  // Held for hours, the heat has to leave. A coil in still air sheds 20 to 60 W for each kg of the part (from memory): 500 is none.
  const heat = (always / n.each) ** 2 * n.ohms;
  const sheds = 500 * (n.grams / 1000);
  if (heat <= sheds) return null;
  return { text: m("sheet.always", { heat: a(heat, "W"), sheds: a(sheds, "W"), grams: a(n.grams, "g") }), slips: turns ? fits(n, ["alwaysNm", "mostNm"], heat / sheds, TORQUE, "N·m", [0.02, 0.5], 2) : two(fits(n, ["alwaysN", "mostN"], heat / sheds, FORCE, "N", [0.02, 0.5], 2), fits(n, ["each"], heat / sheds, [["kg/A", 9.80665], ["lb/A", 4.448222]], "N", [0.02, 0.5], -2)) };
}

function magnet(n: Record<string, number>): Disagree | null {
  // Iron carries 2 tesla at most: that pulls with 1.6 N on each mm² of the face. Sold ones reach a third of it.
  const most = 1.59 * (Math.PI / 4) * n.across ** 2;
  if (n.holdN <= most) return null;
  return { text: m("sheet.magnet", { says: a(n.holdN, "N"), most: a(most, "N"), across: a(n.across, "mm") }), slips: two(fits(n, ["holdN"], n.holdN / most, FORCE, "N", [0.005, 0.4]), fits(n, ["across"], n.holdN / most, [["cm", 10], ["in", 25.4]], "mm", [0.005, 0.4], -2)) };
}

function muscle(n: Record<string, number>): Disagree | null {
  // A braided tube pulls several times what a piston of its width pushes: Festo's DMSP-20 gives 1500 N at 6 bar, 8 times. Twenty times is none.
  const most = 20 * (Math.max(n.bar, n.maxBar) * 0.1) * (Math.PI / 4) * n.across ** 2;
  if (n.mostN <= most) return null;
  return { text: m("sheet.muscle", { says: a(n.mostN, "N"), most: a(most, "N") }), slips: two(fits(n, ["mostN"], n.mostN / most, FORCE, "N", [0.01, 0.6]), fits(n, ["across"], n.mostN / most, [["cm", 10], ["in", 25.4]], "mm", [0.01, 0.6], -2)) };
}

function wire(n: Record<string, number>): Disagree | null {
  const area = (Math.PI / 4) * n.across ** 2;
  // Dynalloy rates its Flexinol for 172 N on each mm² and the wire tears near 1000: past 600 it does not come back.
  if (n.pullN / area > 600) return { text: m("sheet.wirePull", { says: a(n.pullN, "N"), most: a(600 * area, "N"), across: a(n.across, "mm") }), slips: two(fits(n, ["pullN"], n.pullN / area / 600, FORCE, "N", [0.05, 0.6]), fits(n, ["across"], n.pullN / area / 600, [["in", 25.4]], "mm", [0.05, 0.6], -2)) };
  // Nickel-titanium has 0.8 to 1.0 millionths of an ohm metre (Dynalloy's 0.25 mm wire: 18.5 Ω a metre, 0.91). Three times off is another metal or width.
  const rho = n.ohmsM * area;
  if (rho > 2.7 || rho < 0.3) return { text: m("sheet.wireOhms", { says: a(n.ohmsM, "Ω"), fits: a(0.9 / area, "Ω"), across: a(n.across, "mm") }), slips: [] };
  return null;
}

function piezo(n: Record<string, number>): Disagree | null {
  // Its force times its stretch is the work it could do, and that comes out of the charge it stores: C·V². Stacks reach about half (PI's P-885: 0.47).
  const work = n.blockN * n.freeUm * 1e-6;
  const stored = n.uF * 1e-6 * n.volts ** 2;
  if (work <= stored) return null;
  return { text: m("sheet.piezo", { work: joules(work), stored: joules(stored) }), slips: two(fits(n, ["freeUm"], work / stored, [["nm", 0.001]], "µm", [0.02, 0.6]), fits(n, ["uF"], work / stored, [["mF", 1000]], "µF", [0.02, 0.6], -1)) };
}

const POWER: [string, number][] = [["hp", 0.7457], ["PS", 0.7355]];
function engine(n: Record<string, number>): Disagree | null {
  if (n.kwRpm > n.maxRpm) return swapped("maxRpm", "kwRpm");
  if (n.peakNm > 0 && n.peakRpm > n.maxRpm) return swapped("maxRpm", "peakRpm");
  // The turning force that goes with its power, at the speed of that power. It cannot be more than its most.
  const at = (n.kw * 1000) / (n.kwRpm * TURN);
  if (n.peakNm > 0 && at > n.peakNm * 1.02) {
    // Where its power is, an engine turns with 0.86 to 0.93 of its most (Honda GX200: 4.3 kW at 3,600 rpm is 11.4 N·m, of 12.4 at
    // 2,500; GX160 3.6 kW and 10.3 N·m: 0.93; GX390 8.7 kW and 26.4: 0.87, Honda's own sheets), so a unit that leaves up to 0.97 fits.
    const slips = each(fits(n, ["peakNm"], at / n.peakNm / 1.02, [["lb·ft", 1.355818], ["kgf·m", 9.80665]], "N·m", [0.5, 0.9], -1), fits(n, ["kw"], at / n.peakNm / 1.02, POWER, "kW", [0.5, 0.9]));
    return { text: m("sheet.engineForce", { at: a(at, "N·m"), most: a(n.peakNm, "N·m"), kw: a(n.kw, "kW"), rpm: a(n.kwRpm, "rpm") }), slips };
  }
  // For each litre: engines that breathe by themselves give 90 to 130 N·m, the hardest blown road engines 250 (Mercedes-AMG M139: 500 N·m
  // from 1991 cc), racing ones of the 1980s some 430 (from memory). 450 is the wall here.
  const most = 450 * (n.cc / 1000);
  const force = Math.max(at, n.peakNm);
  if (force > most) return { text: m("sheet.engineSize", { says: a(force, "N·m"), most: a(most, "N·m"), cc: a(n.cc, "cc") }), slips: each(fits(n, ["cc"], force / most, [["L", 1000], ["in³", 16.387]], "cc", [0.1, 0.6], -1), fits(n, ["kw"], force / most, POWER, "kW", [0.1, 0.9])) };
  return null;
}

function car(n: Record<string, number>): Disagree | null {
  if (n.contKw > n.kw) return swapped("kw", "contKw");
  // Power is force times speed: with its most force at its top speed it gives the most that these two allow.
  const most = (n.peakNm * n.maxRpm * TURN) / 1000;
  if (n.kw <= most) return null;
  return { text: m("sheet.car", { says: a(n.kw, "kW"), most: a(most, "kW") }), slips: each(fits(n, ["kw", "contKw"], n.kw / most, [...POWER, ["W", 0.001]], "kW", [0.05, 0.9]), fits(n, ["peakNm"], n.kw / most, [["lb·ft", 1.355818], ["kgf·m", 9.80665]], "N·m", [0.05, 0.9], -1)) };
}

/**
 * What in this sheet could be, but looks like a figure in another unit: nothing is refused, the result says so and names the unit.
 * Every line is one that the parts of the library and the real sheets of round 11 keep.
 */
export function sheetDoubt({ family, n }: Pick<BoughtDesign, "family" | "n">): Disagree | null {
  if (family === "brushless") {
    const share = strengthOf(n) / STRONGEST;
    return share > 1 ? { text: m("doubt.kv", { kv: a(n.kv, "rpm/V"), n: three((share * STRONGEST) / 0.6), grams: a(n.grams, "g") }), slips: fits(n, ["kv"], share, [["rad/s/V", 30 / Math.PI]], "rpm/V", [0.1, 0.3], -1) } : null;
  }
  if (family === "servo") {
    // The slowest servos sold take about a second for 60 degrees. A speed in degrees a second, or turns a minute, reads as tens of seconds.
    if (n.sec60 > 2) {
      const slips = [{ unit: "°/s", now: 60 / n.sec60 }, { unit: "rpm", now: 10 / n.sec60 }].filter(({ now }) => now >= 0.05 && now <= 1.5).sort((x, y) => Math.abs(Math.log(x.now / 0.17)) - Math.abs(Math.log(y.now / 0.17)))
        .map(({ unit, now }): Slip => ({ id: `slip-sec60-${unit}`, key: "sec60", unit, now: three(now), show: "s", patch: { sec60: three(now) } }));
      return { text: m("doubt.sec60", { n: a(n.sec60, "s") }), slips };
    }
    // Force for its weight, where no current tells more: 8 to 52 N·m for each kg in the library and seven sheets of hobby servos.
    const each = n.grams > 0 && !(n.stallAmps > 0) ? n.stallNm / (n.grams / 1000) : 0;
    return each > SERVO_STRONG ? { text: m("doubt.servo", { says: a(n.stallNm, "N·m"), grams: a(n.grams, "g"), each: a(each, "N·m") }), slips: fits(n, ["stallNm"], each / SERVO_STRONG, SERVO_UNITS, "N·m", [0.1, 0.25]) } : null;
  }
  if (family === "screw" && n.speedLoad > 0 && n.ampsLoad > 0) {
    // Of what they take, six real ones turn 8 to 25 % into push (PQ12 0.080, L12 0.092 and 0.115, PA-14 0.11, PA-01 0.18, L16 0.25).
    const [out, takes] = [(n.pushN * n.speedLoad) / 1000, n.volts * n.ampsLoad];
    const good = out / takes;
    if (good >= 0.05) return null;
    const usual = (slip: Slip & { at: number }) => Math.abs(Math.log(slip.at / 0.14));
    const slips = ([["pushN", "kg", 9.80665, "N"], ["pushN", "lb", 4.448222, "N"], ["speedLoad", "in/s", 25.4, "mm/s"], ["ampsLoad", "mA", 0.001, "A"]] as const).map(([key, unit, by, show]) => {
      const keys = { pushN: ["pushN", "locksN"], speedLoad: ["speedLoad", "speedIdle"], ampsLoad: ["ampsLoad", "ampsIdle"] }[key].filter((one) => n[one] > 0);
      return { id: `slip-${key}-${unit}`, key, unit, now: three(n[key] * by), show, patch: Object.fromEntries(keys.map((one) => [one, three(n[one] * by)])), at: key === "ampsLoad" ? good / by : good * by };
    }).filter(({ at }) => at >= 0.05 && at <= 0.4).sort((x, y) => usual(x) - usual(y)).slice(0, 2).map(({ at: _, ...slip }): Slip => { void _; return slip; });
    return { text: m("doubt.screw", { takes: a(takes, "W"), out: a(out, "W"), n: three(1 / good) }), slips };
  }
  return null;
}
/** Each unit that would mend a sheet, as a line of its result. */
const slipLines = (slips: Slip[]): Finding[] => slips.map((slip) => ({ id: slip.id, level: "warn", text: m("sheet.slip", { what: label(slip.key), unit: slip.unit, now: a(slip.now, slip.show) }) }));
/** A result with the doubt about its sheet put first. No pass: the figures it rests on may be ten times off. */
export function withDoubt(report: Report, found: Disagree | null): Report {
  if (!found) return report;
  return { ...report, findings: [{ id: "unit", level: "warn", text: found.text }, ...slipLines(found.slips), ...(found.slips.length ? [] : [{ id: "check", level: "warn", text: m("sheet.check") } satisfies Finding]), ...report.findings], ...(report.verdict === "pass" ? { verdict: "warn", headline: m("head.unit") } : {}) };
}

/** What in this sheet cannot be, or nothing. */
export function sheetSlip({ family, n }: Pick<BoughtDesign, "family" | "n">): Disagree | null {
  switch (family) {
    case "brushed": return spin(n, false);
    case "geared": return spin(n, true);
    case "brushless": return brushless(n);
    case "servo": return servo(n);
    case "screw": return screw(n);
    case "step": return step(n);
    case "solenoid": return coil(n, false);
    case "rotary": return coil(n, true);
    case "voice": return linear(n, false);
    case "swing": return linear(n, true);
    case "magnet": return magnet(n);
    case "air": case "oil": return n.rod >= n.bore ? swapped("bore", "rod") : null;
    case "muscle": return muscle(n);
    case "wire": return wire(n);
    case "piezo": return piezo(n);
    case "engine": return engine(n);
    case "car": return car(n);
    default: return null;
  }
}

/** The result for a sheet that cannot be: no test is run on it, and each unit that would mend it is named with the figure it gives. */
export function sheetReport(found: Disagree): Report {
  const findings: Finding[] = [
    { id: "sheet", level: "fail", used: 9, text: found.text },
    // Each has its own id: the page keys its list by them, and two alike would leave one behind when the sheet is mended.
    ...slipLines(found.slips),
    ...(found.also ? [{ id: "also", level: "warn", text: found.also } satisfies Finding] : []),
    ...(found.slips.length || found.also ? [] : [{ id: "check", level: "warn", text: m("sheet.check") } satisfies Finding]),
  ];
  return { verdict: "fail", headline: m("head.sheet"), findings, numbers: [], notes: [], curve: [], need: null, off: 0 };
}
