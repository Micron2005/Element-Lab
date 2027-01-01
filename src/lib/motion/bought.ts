import { countsWires, isRated, perAmp, sheetDoubt, sheetReport, sheetSlip, weakFor, withDoubt } from "./agrees";
import { FOR_GOOD, hotter, OUTSIDE, type Store, warmBoth } from "./heat";
import { type Mover, tryMover } from "./mover";
import { WARM, stepSheet, type StepSheet, stepTurner } from "./step";
import { a, cannot, level, m, row, sumUp, TURN, type Turner, tryTurner } from "./turner";
import { needOf } from "./job";
import { LIBRARY, type LibraryItem } from "./library";
import type { Design, Finding, JobKind, Kind, Report, Test } from "./types";

/**
 * Bought parts, described by the numbers of their data sheets. Each family says which numbers it needs, between which limits,
 * and which may be 0 for "the sheet does not say".
 */
export type Field = [least: number, most: number, start: number, unknown?: 0];
const SUPPLY: Field = [0.3, 1000, 12];
const spinning = { volts: [0.3, 1000, 12], idleRpm: [1, 200000, 5000], idleAmps: [0.0001, 100, 0.2], stallNm: [1e-7, 10000, 0.1], stallAmps: [0.001, 5000, 5], contAmps: [0.0005, 2000, 0, 0], grams: [0.05, 500000, 100, 0] } satisfies Record<string, Field>;
export const FAMILIES = {
  brushed: { acts: "turn", needs: spinning },
  geared: { acts: "turn", needs: { ...spinning, maxNm: [1e-6, 50000, 0, 0], ratedNm: [1e-6, 50000, 0, 0] } },
  vibration: { acts: "shake", needs: { volts: [0.3, 60, 3], rpm: [100, 60000, 11000], amps: [0.001, 10, 0.08], shake: [0.01, 100, 1], startV: [0.1, 60, 0, 0], grams: [0.05, 5000, 1, 0] } },
  brushless: { acts: "turn", needs: { kv: [1, 50000, 1000], ohms: [0.0005, 100, 0.1], idleAmps: [0.001, 100, 0, 0], volts: [0.5, 400, 12], maxAmps: [0.01, 2000, 20], contAmps: [0.01, 2000, 0, 0], /** 1 when its amps are the peak in each wire, 0 when they come from the battery at full throttle. */ wireAmps: [1, 1, 0, 0], grams: [0.5, 200000, 100, 0] } },
  car: { acts: "turn", needs: { kw: [0.1, 2000, 100], peakNm: [0.5, 20000, 250], maxRpm: [500, 100000, 12000], contKw: [0.1, 2000, 0, 0], grams: [1000, 2e6, 60000, 0] } },
  step: { acts: "turn", needs: { stepDeg: [0.01, 30, 1.8], gear: [1, 1000, 1], amps: [0.01, 50, 1.5], ohms: [0.01, 1000, 2], mH: [0.01, 5000, 0, 0], idleRpm: [0.01, 100000, 0, 0], holdNm: [0.0001, 1000, 0.4], volts: [1, 400, 24], grams: [1, 200000, 300, 0] } },
  servo: { acts: "swing", needs: { volts: [1, 60, 5], stallNm: [0.001, 2000, 0.2], sec60: [0.01, 2000, 0.12], stallAmps: [0.02, 200, 0.8, 0], idleAmps: [0.001, 50, 0.1, 0], angle: [10, 3600, 180], grams: [0.5, 50000, 10, 0] } },
  screw: { acts: "push", needs: { volts: [1, 400, 12], far: [0.5, 5000, 100], pushN: [0.1, 1e6, 100], locksN: [0.01, 1e6, 0, 0], speedIdle: [0.01, 2000, 20], speedLoad: [0.01, 2000, 10, 0], ampsLoad: [0.005, 200000, 1, 0], ampsIdle: [0.001, 200000, 0, 0], duty: [1, 100, 25, 0], grams: [1, 1e6, 100, 0] } },
  solenoid: { acts: "push", needs: { volts: [0.5, 400, 12], ohms: [0.01, 20000, 12], far: [0.1, 200, 10], farN: [0.001, 50000, 2], midN: [0.001, 50000, 0, 0], nearN: [0.001, 100000, 0, 0], duty: [1, 100, 100], locksN: [0.01, 50000, 0, 0], grams: [0.5, 100000, 50, 0] } },
  rotary: { acts: "swing", needs: { volts: [0.5, 400, 24], ohms: [0.05, 20000, 20], angle: [1, 180, 45], startNm: [0.00001, 100, 0.02], endNm: [0.00001, 100, 0.03], duty: [1, 100, 100], grams: [1, 100000, 80, 0] } },
  voice: { acts: "push", needs: { each: [0.01, 5000, 5], ohms: [0.01, 5000, 4], far: [0.05, 1000, 10], alwaysN: [0.001, 50000, 5], mostN: [0.001, 100000, 20], movingG: [0.1, 100000, 30], volts: [0.5, 400, 12], grams: [1, 500000, 200, 0] } },
  swing: { acts: "swing", needs: { each: [0.000001, 100, 0.01], ohms: [0.01, 5000, 5], angle: [0.5, 180, 40], alwaysNm: [0.000001, 500, 0.01], mostNm: [0.000001, 1000, 0.05], inertia: [0.0001, 1e6, 1], volts: [0.5, 400, 24], grams: [1, 100000, 50, 0] } },
  magnet: { acts: "hold", needs: { volts: [0.5, 400, 12], watts: [0.05, 10000, 5], holdN: [0.1, 1e6, 100], across: [3, 2000, 30], grams: [1, 1e6, 50, 0] } },
  air: { acts: "push", needs: { bore: [2, 500, 20], rod: [0.5, 300, 8], far: [1, 3000, 50], bar: [0.5, 16, 6], maxBar: [1, 25, 10], speed: [5, 5000, 500], grams: [1, 1e6, 150, 0] } },
  oil: { acts: "push", needs: { bore: [5, 1000, 40], rod: [2, 800, 25], far: [5, 10000, 300], bar: [5, 700, 160], maxBar: [10, 1000, 210], speed: [1, 2000, 100], grams: [10, 1e8, 5000, 0] } },
  muscle: { acts: "push", needs: { across: [2, 200, 20], long: [20, 9000, 300], shrink: [2, 45, 25], mostN: [1, 50000, 1500], bar: [0.5, 10, 6], maxBar: [1, 12, 6], grams: [1, 100000, 200, 0] } },
  wire: { acts: "push", needs: { across: [0.01, 5, 0.25], long: [10, 10000, 250], ohmsM: [0.01, 5000, 18], pullN: [0.01, 5000, 8.7], shrink: [0.5, 8, 4], amps: [0.005, 100, 1], cools: [0.01, 600, 5.5] } },
  piezo: { acts: "push", needs: { volts: [1, 5000, 150], freeUm: [0.5, 20000, 20], blockN: [0.001, 200000, 800], uF: [0.0001, 10000, 1.5], grams: [0.1, 100000, 10, 0] } },
  engine: { acts: "turn", needs: { cc: [0.1, 200000, 1500], peakNm: [0.01, 100000, 0, 0], peakRpm: [100, 40000, 4000], kw: [0.01, 20000, 70], kwRpm: [200, 40000, 6000], maxRpm: [300, 45000, 6500], grams: [50, 1e8, 90000, 0] } },
} as const satisfies Record<string, { acts: "turn" | "push" | "swing" | "hold" | "shake"; needs: Record<string, Field> }>;
export type Family = keyof typeof FAMILIES;
export const FAMILY_NAMES = Object.keys(FAMILIES) as Family[];
export interface BoughtDesign {
  family: Family;
  /** Which one of the library it is, or nothing for one that was typed in. */
  item: string;
  n: Record<string, number>;
  /** What it runs on here, in volts, and the most its driver lets through, amps. Only for electric ones. */
  supply: number;
  limit: number;
}
export const ELECTRIC = (family: Family) => "volts" in FAMILIES[family].needs;
export const SUPPLY_LIMITS = SUPPLY;
export const needsOf = (family: Family) => FAMILIES[family].needs as Record<string, Field>;
export function blank(family: Family): BoughtDesign {
  const n = Object.fromEntries(Object.entries(needsOf(family)).map(([key, [, , start]]) => [key, start]));
  return { family, item: "", n, supply: n.volts ?? 12, limit: 0 };
}
export function cleanBought(raw: unknown): BoughtDesign {
  const from = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const family = FAMILY_NAMES.includes(from.family as Family) ? (from.family as Family) : "brushed";
  const base = blank(family);
  const given = from.n && typeof from.n === "object" ? (from.n as Record<string, unknown>) : {};
  for (const [key, [least, most, , unknown]] of Object.entries(needsOf(family))) {
    const value = given[key];
    // Saved before the form asked which amps these are: as the library has it, or else by whether the sheet has a lasting current.
    if (key === "wireAmps" && value === undefined) base.n[key] = LIBRARY.find((one) => one.id === from.item && one.family === family)?.n.wireAmps ?? (!LIBRARY.some((one) => one.id === from.item) && countsWires(given as Record<string, number>) ? 1 : 0);
    if (typeof value === "number" && Number.isFinite(value)) base.n[key] = unknown === 0 && value <= 0 ? 0 : Math.min(most, Math.max(least, value));
  }
  const number = (value: unknown, least: number, most: number, other: number) => (typeof value === "number" && Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : other);
  return { ...base, item: typeof from.item === "string" && /^[\w-]{0,60}$/.test(from.item) ? from.item : "", supply: number(from.supply, SUPPLY[0], SUPPLY[1], base.n.volts ?? 12), limit: number(from.limit, 0, 5000, 0) };
}

/** The part of the library this is, as long as its numbers are untouched. */
export function itemOf(bought: BoughtDesign): LibraryItem | undefined {
  const item = LIBRARY.find((one) => one.id === bought.item && one.family === bought.family);
  return item && Object.entries(fromItem(item).n).every(([key, value]) => bought.n[key] === value) ? item : undefined;
}
export function fromItem(item: LibraryItem): BoughtDesign {
  const base = blank(item.family);
  const n = { ...Object.fromEntries(Object.entries(needsOf(item.family)).map(([key, [, , start, unknown]]) => [key, unknown === 0 ? 0 : start])), ...item.n } as Record<string, number>;
  return { ...base, item: item.id, n, supply: item.supply ?? n.volts ?? 12, limit: item.limit ?? 0 };
}

/** Which jobs each kind can be given. The first is what it is best at. */
export const JOBS_OF: Record<"turn" | "push" | "swing" | "hold" | "shake", readonly JobKind[]> = { turn: ["spin", "lift", "drive", "push", "turn"], push: ["push"], swing: ["turn"], hold: ["hold"], shake: ["spin"] };
export function jobsFor(design: Pick<Design, "kind" | "pull" | "bought">): readonly JobKind[] {
  if (design.kind === "pull") return design.pull.works === "hold" ? JOBS_OF.hold : JOBS_OF.push;
  if (design.kind === "swing") return JOBS_OF.swing;
  if (design.kind === "engine") return ["spin", "lift", "drive"];
  if (design.kind === "bought") return design.bought.family === "engine" ? ["spin", "lift", "drive"] : JOBS_OF[FAMILIES[design.bought.family].acts];
  return JOBS_OF.turn;
}
export const spins = (kind: Kind) => kind === "motor" || kind === "round" || kind === "step";

/** Grams from the size of its body, for a motor of the library whose maker does not tell them: about 3.5 for each cm³. Nought when that is not known either. */
export function gramsBySize({ item, family, n }: Pick<BoughtDesign, "item" | "family" | "n">): number {
  if (n.grams > 0) return n.grams;
  const size = LIBRARY.find((one) => one.id === item && one.family === family)?.size;
  return size && FAMILIES[family].acts === "turn" ? Number(((Math.PI / 4) * size[0] * size[1] * size[2] * 0.0035).toPrecision(2)) : 0;
}
/** The same, or else as its sort usually weighs. */
export const gramsOf = (bought: Pick<BoughtDesign, "item" | "family" | "n">): number => gramsBySize(bought) || (needsOf(bought.family).grams?.[2] ?? 5);

// ---- From data sheet to behaviour --------------------------------------------------------------------------------------------
const SHEET_OFF = 0.1;
/** A brushed motor, with or without gears, from its four corners: idle speed and current, stall force and current. */
export interface SpinSheet { volts: number; ohms: number; e: number; rub: number; keeps: number; stands: number; coil: Store; body: Store; /** From its sheet, guessed from its weight, or not at all. */ heat: "sheet" | "guess" | "none"; /** Amps all day, by its maker. */ always?: number; /** Amps in the sum for each amp its maker counts: 1, or √3/2 where the maker counts the peak in each of three wires. */ per?: number }
/**
 * How heat leaves a motor of this weight in still air: about 15.5 watts for each square metre and degree, from a lump of about 5 g/cm³.
 * That figure fits what maxon's catalogue gives from housing to air for its RE 25, RE 35 and RE 40 (14, 6.2 and 4.7 K/W at 130, 340 and
 * 480 g; from memory): 0.28, 0.33 and 0.35 W/K for each kg^⅔, against 0.32 here. It was 12, which made every motor a quarter hotter.
 */
const STILL_AIR = 15.5;
function cools(grams: number, contAmps: number, ohms: number): Pick<SpinSheet, "coil" | "body" | "heat" | "always"> {
  const kg = Math.max(0.0005, (grams || 100) / 1000);
  // At the current it may take all day it settles about 90 degrees above the room.
  const out = contAmps > 0 ? (contAmps ** 2 * ohms * hotter(110)) / 90 : STILL_AIR * 6 * (kg / 5000) ** (2 / 3);
  return { always: contAmps > 0 ? contAmps : undefined, heat: contAmps > 0 ? "sheet" : grams > 0 ? "guess" : "none", coil: { heat: kg * 0.12 * 385, loses: out * 4 }, body: { heat: kg * 0.75 * 460, loses: (out * 4) / 3 } };
}
/** What more volts than it is made for do: from some point on it wears quickly, and past the most it burns or flies apart. */
const overVolts = (supply: number, made: number, from: number, most: number): Finding[] => {
  const used = supply / made / most;
  return supply <= made * from ? [] : [{ id: "over", used, level: used > 1 ? "fail" : "warn", text: m(used > 1 ? "find.overNo" : "find.over", { n: a(made, "V") }) }];
};
export function spinSheet(n: Record<string, number>): SpinSheet {
  const omega = n.idleRpm * TURN;
  const ohms = n.volts / n.stallAmps;
  const e = Math.max(1e-9, (n.volts - n.idleAmps * ohms) / omega);
  const rub = e * n.idleAmps;
  // Gears, brushes and rounding take what is missing between what the current should give and what the sheet says it gives.
  const keeps = n.stallNm / Math.max(1e-12, e * (n.stallAmps - n.idleAmps));
  return { volts: n.volts, ohms, e, rub, keeps, stands: 125, ...cools(n.grams, n.contAmps, ohms) };
}
/** Roughly what turns inside a motor of this weight, kg m²: a third of it, a third as wide as the body. No sheet here gives it. */
export const inner = (grams: number) => { const kg = (grams || 100) / 1000; const across = ((4 * kg) / 5000 / Math.PI / 1.4) ** (1 / 3); return (0.33 * kg * (across * 0.33) ** 2) / 2; };
/** With gears, only about a third of the weight is the motor itself. */
/** Inductance of a stepper's coil: from its sheet, or what fits the fastest it turns, or as such coils usually are. */
export function stepHenry(n: Record<string, number>): number {
  if (n.mH > 0) return n.mH / 1000;
  if (!(n.idleRpm > 0)) return n.ohms * 0.0017;
  let [low, high] = [1e-7 * n.ohms, 10 * n.ohms];
  for (let k = 0; k < 40; k += 1) {
    const mid = Math.sqrt(low * high);
    const { top } = stepTurner({ holdNm: n.holdNm, ohms: n.ohms, henry: mid, amps: n.amps, volts: n.volts, steps: 360 / n.stepDeg / n.gear, gear: n.gear, stands: 130, coil: { heat: 1, loses: 1 }, body: { heat: 1, loses: 1 }, inertia: 0, off: 0 }, []);
    if (top > n.idleRpm) low = mid; else high = mid;
  }
  return Math.sqrt(low * high);
}
export const stepInner = (n: Record<string, number>) => inner((n.grams || 200) / (n.gear > 1 ? 3 : 1));
function spinTurner(sheet: SpinSheet, supply: number, limit: number, teeth: number, notes: Turner["notes"], size: Turner["size"], inertia: number): Turner {
  const { ohms, e, rub, keeps, stands, coil, body } = sheet;
  // Inside, amps are those of a brushed motor that does the same. `per` of them are one amp as the maker and the driver count them.
  const per = sheet.per ?? 1;
  const cap = limit * per;
  const mostAt = (volts: number) => (omega: number) => { const amps = (volts - e * omega) / ohms; return Math.max(0, (cap > 0 ? Math.min(cap, amps) : amps) * e - rub) * keeps; };
  const most = mostAt(supply);
  const inside = (torque: number, omega: number) => (torque / keeps + (omega > 0 ? rub : 0)) / e;
  const run: Turner["run"] = (torque, omega, hot) => {
    const amps = inside(torque, omega);
    const r = ohms * hotter(hot);
    const copper = amps ** 2 * r;
    return { amps: amps / per, volts: amps * r + e * omega, has: supply, copper, takes: amps * (amps * r + e * omega) };
  };
  // What its own sheet says of a point: on or under its line at the volts it is made for, and within the current it may take all day.
  const sheetMost = mostAt(Math.min(supply, sheet.volts));
  const rated: Turner["rated"] = (torque, omega) => ({ point: supply >= sheet.volts * 0.9995 && torque <= sheetMost(omega) * 1.0005, always: sheet.always !== undefined && inside(torque, omega) <= sheet.always * per * 1.0005 });
  const chain = 1 / (1 / coil.loses + 1 / body.loses);
  const room = (stands - OUTSIDE) * chain;
  const always = Math.sqrt(room / (ohms * hotter(stands)));
  const stall = (r: number) => (cap > 0 ? Math.min(cap, supply / r) : supply / r);
  return {
    problem: supply <= (rub / e) * ohms ? "motion.cannot.neverStarts" : null, volts: supply, limit, stands, room, off: SHEET_OFF, heatOff: sheet.heat === "guess" ? 0.5 : 0.35, most, rated, guessed: sheet.heat === "guess",
    lasting: (omega) => Math.min(most(omega), Math.max(0, always * e - rub) * keeps), top: Math.max(1, (supply - (rub / e) * ohms) / e / TURN), run,
    warm: (torque, omega, seconds) => warmBoth(coil, body, (hot) => [run(torque, omega, Math.min(hot, 600)).copper, 0], seconds, stands),
    jam: () => {
      const first = stall(ohms);
      const hot = ohms * hotter(stands);
      return { amps: first / per, torque: Math.max(0, first * e - rub) * keeps, takes: first ** 2 * ohms, hot: stall(hot) ** 2 * hot, warm: warmBoth(coil, body, (now) => { const r = ohms * hotter(now); return [stall(r) ** 2 * r, 0]; }, FOR_GOOD, stands), safe: Number(((always * 0.84) / per).toPrecision(2)) };
    },
    flies: Infinity, inertia, magnets: null, teeth: teeth > 0 ? teeth : undefined, extra: overVolts(supply, sheet.volts, 1.25, 2), notes: [...notes, ...(sheet.heat === "guess" ? [m("note.guessHeat")] : sheet.heat === "none" ? [m("note.noHeat")] : [])], size, knows: { heat: sheet.heat !== "none" },
  };
}
export function boughtTurner({ item, family, n: given, supply, limit }: BoughtDesign): Turner | null {
  const weight = given.grams ? [row("weightAll", given.grams, "g")] : [];
  const n: Record<string, number> = { ...given, grams: gramsBySize({ item, family, n: given }) };
  const notes = [m("note.sheet")];
  if (family === "brushed" || family === "geared") {
    const sheet = spinSheet(n);
    // A sheet with only the force it is rated to work at: that is taken as its most, and the result says so.
    if (family === "geared" && isRated(n)) notes.push(m("note.rated", { n: a(n.ratedNm, "N·m") }));
    const turner = spinTurner(sheet, supply, limit, n.maxNm ?? 0, notes, [row("ohmsAll", sheet.ohms, "Ω"), ...weight], inner(n.grams) * (family === "geared" ? Math.max(1, 8000 / n.idleRpm) ** 2 : 1));
    // No figure for its gears is no pass for them: held still it pushes all it has on their teeth, and small gears strip at less.
    if (family === "geared" && !(n.maxNm > 0)) turner.extra = [...turner.extra, { id: "teethUnknown", level: "warn", text: m("find.teethUnknown", { n: a(turner.jam().torque, "N·m") }) }];
    return turner;
  }
  if (family === "brushless") {
    // Sold by turns a minute for each volt. Through a driver it acts like a brushed motor on the same supply, whose volts are those
    // between two of its three wires (so 30/π/Kv = 9.549/Kv volts for each radian a second, which is what Kv means) and whose amps
    // are those from the battery at full throttle, or √3/2 of the peak in each wire. Hobby makers print the first (see countsWires):
    // a T-Motor F60 Pro IV at 1750 Kv gives 9.549/1750 x (39 - 1.2) = 206 mN·m with its 39 A, where counting them as wire amps made
    // it 178. Makers of motors that are steered count the peak, so one of their amps gives 9.549 × √3/2 = 8.27/Kv N·m: the
    // constant ODrive's own guide uses, and its sheet for the D6374 150 KV has 0.055 N·m/A (8.27/150 = 0.0551), with 2.756 N·m at
    // the 50 A it takes all day and 4.96 N·m at its 90 A peak (docs.odriverobotics.com, hardware/odrive-motors, read 2026-12-31:
    // "all current units are phase amplitude"). Ohms are between two wires, twice what such a sheet gives for one.
    const e = 30 / Math.PI / n.kv;
    const wires = countsWires(n);
    const per = wires ? Math.sqrt(3) / 2 : 1;
    const sheet: SpinSheet = { volts: n.volts, ohms: n.ohms, e, rub: e * n.idleAmps, keeps: 1, stands: 125, per, ...cools(n.grams, n.contAmps * per, n.ohms), ...(n.contAmps > 0 ? { always: n.contAmps } : {}) };
    const turner = spinTurner(sheet, supply, limit > 0 ? limit : n.maxAmps, 0, [...notes, m("note.maxAmps", { n: a(n.maxAmps, "A") }), m("note.driver"), m(wires ? "note.kv" : "note.kvBattery", { n: a(Number((perAmp(n) / n.kv).toPrecision(3)), "N·m") })], [{ label: m("num.kv"), value: m("amount", { n: a(n.kv, "rpm/V") }) }, row("ohmsAll", n.ohms, "Ω"), ...weight], inner(n.grams));
    // A driver that steers the current keeps some of the volts back: ODrive's own figure for this kind of motor on its S1 driver
    // is 5,616 rpm at 48 V and 150 rpm/V, 78 % of volts times Kv (same page). A plain controller at full throttle reaches all of it.
    turner.topSpread = [(turner.top * 0.78) / (1 + SHEET_OFF), turner.top / (1 - SHEET_OFF)];
    // Far weaker for its weight than any brushless motor of ten real sheets: a figure is likely in another unit (see weakFor).
    const weak = weakFor(n);
    if (weak > 0) turner.extra = [...turner.extra, { id: "weak", level: "warn", text: m("find.weakKv", { n: Number(weak.toPrecision(2)), kv: a(n.kv, "rpm/V"), ohms: a(n.ohms, "Ω") }) }];
    return limit > n.maxAmps ? { ...turner, extra: [...turner.extra, { id: "over", level: "warn", text: m("find.overAmps", { n: a(n.maxAmps, "A") }) }] } : turner;
  }
  if (family === "step") {
    const kg = (n.grams || 200) / 1000;
    const amps = limit > 0 ? Math.min(limit, n.amps * 1.5) : n.amps;
    const watts = 2 * n.amps ** 2 * n.ohms;
    const guess = stepSheet({ frame: 42, long: 40, steps: 200, ohms: n.ohms, amps, volts: supply, cooling: "open" });
    const sheet: StepSheet = { ...guess, holdNm: n.holdNm * Math.min(1.15, amps / n.amps), henry: stepHenry(n), steps: 360 / n.stepDeg / n.gear, gear: n.gear, coil: { heat: kg * 0.12 * 385, loses: (WARM * watts) / 15 }, body: { heat: kg * 0.8 * 460, loses: (WARM * watts) / 65 }, inertia: stepInner(n) * n.gear ** 2, off: 0.2 };
    // The speed it idles at only tells the coil. Where that is known, or no coil fits, the speed typed is not what comes out.
    const { top } = stepTurner({ ...sheet, amps: n.amps, volts: n.volts, holdNm: n.holdNm }, []);
    const missed = n.idleRpm > 0 && Math.abs(top / n.idleRpm - 1) > 0.1;
    return stepTurner(sheet, n.mH > 0 || n.idleRpm > 0 ? (missed ? [...notes, m(n.mH > 0 ? "note.idleKnown" : "note.idleOff", { n: a(n.idleRpm, "rpm"), top: a(Number(top.toPrecision(3)), "rpm") })] : notes) : [...notes, m("note.guessCoil")], weight, supply < amps * n.ohms ? "motion.cannot.stepVolts" : null);
  }
  return null;
}
/** Force of a bought part with this share of its way still to go: through the points its sheet gives, as pulls that grow while closing do. */
const through = (far: number, mid: number, near: number) => (share: number) => (share >= 0.5 ? mid * (far / mid) ** ((share - 0.5) * 2) : near * (mid / near) ** (share * 2));
/** Coil that stands its rated watts for the rated share of the time. */
function rated(volts: number, ohms: number, duty: number, grams: number, supply: number, limit: number) {
  const stands = 130;
  const always = ((volts ** 2 / ohms) * duty) / 100;
  const kg = Math.max(0.0005, grams / 1000);
  // Sheets rate coils from the room up to about 80 degrees more.
  const out = always / 80;
  const [coil, body] = [{ heat: kg * 0.2 * 385, loses: out * 4 }, { heat: kg * 0.75 * 460, loses: (out * 4) / 3 }];
  const amps = (r: number) => (limit > 0 ? Math.min(limit, supply / r) : supply / r);
  const hot = ohms * hotter(stands);
  const room = (stands - OUTSIDE) * out;
  return {
    amps: amps(ohms), usual: amps(ohms * hotter(60)) / (volts / (ohms * hotter(60))), safe: Number((Math.sqrt((room * 0.7) / hot)).toPrecision(2)),
    electric: { volts: supply, amps: amps(ohms), takes: amps(ohms) ** 2 * ohms, holds: amps(ohms * hotter(60)) ** 2 * ohms * hotter(60) },
    // The maker's own figure at the volts it is made for. More current heats with its square, so the share falls as fast.
    heat: { stands, room, share: Math.min(1, (duty / 100) * (volts / ohms / amps(ohms)) ** 2), loss: (moving: number, kept: number) => (moving + kept) * amps(hot) ** 2 * hot, run: (moving: number, kept: number, seconds: number) => warmBoth(coil, body, (now) => { const r = ohms * hotter(now); return [(moving + kept) * amps(r) ** 2 * r, 0]; }, seconds, stands) },
  };
}
/** The share of the time its maker allows is the maker's own line: up to it passes, a tenth over is too close, more is too much. */
const dutyLevel = (used: number): Finding["level"] => (used <= 1.0005 ? "ok" : used <= 1.1 ? "warn" : "fail");
/** Seconds to cover the way when it speeds up with what is left of its force, and never goes faster than `top` (mm or degrees a second). */
function seconds(force: number, load: number, mass: number, way: number, top: number): number | null {
  if (force <= load) return null;
  if (mass <= 0) return way / top;
  const speeding = (force - load) / mass;
  const reach = top ** 2 / 2 / speeding;
  return reach >= way ? Math.sqrt((2 * way) / speeding) : top / speeding + (way - reach) / top;
}
/** Newtons that a steel rod safely pushes when it is this far out of its barrel, with both ends on pins. Fitted to a maker's chart (Prince), which keeps half in hand. */
export const rodStands = (rod: number, stroke: number) => (Math.PI ** 3 * 205000 * rod ** 4) / 64 / (2.43 * stroke) ** 2;

export function boughtMover({ family, n, supply, limit }: BoughtDesign): Mover | null {
  const weight = n.grams ? [row("weightAll", n.grams, "g")] : [];
  const base = { problem: null, off: SHEET_OFF, extra: () => [] as Finding[], notes: [m("note.sheet")], size: weight };
  switch (family) {
    case "servo": {
      const share = supply / n.volts;
      const [force, top] = [n.stallNm * share, (60 / n.sec60) * share];
      return {
        ...base, unit: "N·m", far: n.angle, force: () => force, back: "itself",
        // Its own motor slows down in step with the load.
        go: ({ load, mass, way }) => { const speed = top * Math.max(0.02, 1 - load / force); const t = seconds(force, load, mass, (way * Math.PI) / 180, (speed * Math.PI) / 180); return { there: t, home: t }; },
        electric: n.stallAmps > 0 ? { volts: supply, amps: n.stallAmps * share, takes: supply * n.stallAmps * share, holds: supply * n.stallAmps * share * 0.35 } : null,
        heat: null, jam: "unknown", notes: [m("note.sheet"), m("note.servo")], size: [row("speed60", n.sec60 / share, "s"), ...weight],
        extra: ({ load }) => [...(load > 0 ? [{ id: "strain", used: load / force / 0.4, level: level(load / force / 0.4, 0.25) === "ok" ? "ok" as const : "warn" as const, text: m(load / force > 0.4 ? "find.servoStrain" : "find.servoSteady") }] : []), ...overVolts(supply, n.volts, 1.2, 1.5)],
      };
    }
    case "screw": {
      const share = supply / n.volts;
      const [idle, loaded] = [n.speedIdle * share, (n.speedLoad || n.speedIdle * 0.6) * share];
      const force = n.pushN * Math.min(1, share);
      return {
        ...base, unit: "N", far: n.far, force: () => force, back: "itself", locks: n.locksN || undefined,
        go: ({ load, way }) => { if (load > force * 1.0001) return { there: null, home: null }; const t = way / (idle + ((loaded - idle) * load) / force); return { there: t, home: way / idle }; },
        electric: n.ampsLoad > 0 ? { volts: supply, amps: n.ampsLoad, takes: supply * n.ampsLoad, holds: 0 } : null, heat: null, jam: "unknown",
        notes: [m("note.sheet"), m("note.screwDrive")],
        extra: (stroke, job) => { const over = overVolts(supply, n.volts, 1.25, 2); if (!n.duty || job.kind !== "push") return over; const t = stroke.way / (idle + ((loaded - idle) * Math.min(stroke.load, force)) / force) + stroke.way / idle; const used = ((t * job.often) / 60) * (100 / n.duty); return [...over, { id: "duty", used, level: dutyLevel(used), text: m(used > 1 ? "find.dutyNo" : "find.duty", { n: a(n.duty, "%") }) }]; },
      };
    }
    case "solenoid": case "rotary": {
      const side = rated(n.volts, n.ohms, n.duty, n.grams || 50, supply, limit);
      const turns = family === "rotary";
      const far = turns ? n.angle : n.far;
      const line = turns ? (share: number) => n.endNm + (n.startNm - n.endNm) * share : through(n.farN, n.midN || n.farN, n.nearN || n.midN || n.farN);
      const locked = !turns && n.locksN > 0;
      // Pull goes with the square of the current until the iron is full.
      const force = (left: number) => line(Math.min(1, Math.max(0, left / far))) * Math.min(2, side.usual ** 2);
      return {
        ...base, unit: turns ? "N·m" : "N", far, force, back: "nothing", locks: locked ? n.locksN : undefined, off: 0.15,
        go: ({ load, mass, way }) => {
          const spots = Array.from({ length: 9 }, (_, k) => force((way * k) / 8));
          if (Math.min(...spots) <= load) return { there: null, home: null };
          const usual = spots.reduce((x, y) => x + y, 0) / 9;
          // What moves inside it: a fifth of its weight in a straight one. In one that turns, the plate and shaft, guessed from its
          // weight as for a motor (no sheet here gives it): 0.9 g·cm² for 80 g, which makes 45° take 14 ms and not 5.
          const own = turns ? inner(n.grams || 80) : ((n.grams || 50) / 1000) * 0.2;
          const metres = turns ? (way * Math.PI) / 180 : way / 1000;
          // The current itself needs some 5 to 20 thousandths of a second to grow.
          return { there: Math.sqrt((2 * metres * (mass + own)) / (usual - load)) + 0.004 * Math.cbrt((n.grams || 50) / 20), home: 0 };
        },
        electric: side.electric, heat: side.heat, jam: "burns", safe: side.safe, size: [row("ohmsAll", n.ohms, "Ω"), ...weight], notes: [m("note.sheet"), ...(locked ? [m("note.latch")] : [])],
        // The maker's word on how much of the time it may be on, at the current its sheet has.
        extra: (_, job, spent) => {
          if (!(n.duty < 100)) return [];
          const on = (Math.min(60, job.often * (spent + (locked ? 0 : job.keep))) / 60) * (side.electric.amps / (n.volts / n.ohms)) ** 2;
          const used = on / (n.duty / 100);
          return used > 0.5 ? [{ id: "duty", used, level: dutyLevel(used), text: m(used > 1 ? "find.dutyNo" : "find.duty", { n: a(n.duty, "%") }) }] : [];
        },
      };
    }
    case "voice": case "swing": {
      const turns = family === "swing";
      const [always, most] = turns ? [n.alwaysNm, n.mostNm] : [n.alwaysN, n.mostN];
      // Its lasting force is what the coil can shed for ever.
      const duty = (100 * (always / n.each) ** 2 * n.ohms) / ((supply ** 2) / n.ohms);
      const side = rated(supply, n.ohms, duty, (n.grams || 100) * 0.4, supply, limit > 0 ? Math.min(limit, most / n.each) : most / n.each);
      const own = turns ? n.inertia * 1e-7 : n.movingG / 1000;
      const force = side.electric.amps * n.each;
      return {
        ...base, unit: turns ? "N·m" : "N", far: turns ? n.angle : n.far, force: () => force, back: "itself",
        go: ({ load, mass, way }) => { if (force <= load) return { there: null, home: null }; const w = turns ? (way * Math.PI) / 180 : way / 1000; const t = Math.sqrt((2 * w * (mass + own) * (force)) / (force ** 2 - load ** 2)) * Math.SQRT2; return { there: t, home: t }; },
        electric: side.electric, heat: side.heat, jam: "burns", safe: side.safe, size: [row("ohmsAll", n.ohms, "Ω"), ...weight],
      };
    }
    case "magnet": {
      const ohms = n.volts ** 2 / n.watts;
      const side = rated(n.volts, ohms, 100, n.grams || 50, supply, limit);
      return { ...base, unit: "N", far: 0, off: 0.2, back: "itself", force: (apart) => (n.holdN * Math.min(1.2, side.usual ** 2)) / (1 + apart / (0.0047 * n.across)) ** 2, go: () => ({ there: 0, home: 0 }), electric: side.electric, heat: side.heat, jam: "burns", safe: side.safe, notes: [m("note.sheet"), m("note.magnetGap")] };
    }
    case "air": case "oil": {
      const area = (Math.PI / 4) * n.bore ** 2;
      const oil = family === "oil";
      const [push, pull] = [area * n.bar * 0.1, (area - (Math.PI / 4) * n.rod ** 2) * n.bar * 0.1];
      // Seals rub; air also needs some push left to keep flowing.
      const force = push * (oil ? 0.95 : 0.88);
      const go: Mover["go"] = ({ load, mass, way }) => { const speed = n.speed * (oil ? 1 : Math.max(0.05, 1 - load / force)); const t = seconds(force, load, mass, way / 1000, speed / 1000); return { there: t, home: way / n.speed }; };
      return {
        ...base, problem: n.rod >= n.bore ? "motion.cannot.rodBore" : null, unit: "N", far: n.far, force: () => force, back: "itself", go, electric: null, heat: null, jam: "holds", locks: oil ? force : undefined,
        size: [row("pushes", push, "N"), row("pulls", pull, "N"), ...weight], notes: [m("note.sheet"), m(oil ? "note.oil" : "note.air")],
        extra: (stroke) => {
          const bends = rodStands(n.rod, n.far);
          const [press, bend] = [n.bar / n.maxBar, stroke.load / bends];
          return [{ id: "burst", used: press, level: press > 1 ? "fail" : "ok", text: m(press > 1 ? "find.burstNo" : "find.burst", { n: a(n.maxBar, "bar") }) }, ...(bend > 0.3 ? [{ id: "bend", used: bend, level: level(bend, 0.1), text: m(bend > 1 ? "find.bendNo" : "find.bend", { n: a(bends, "N") }) }] : [])];
        },
        uses: (stroke, job) => {
          const both = (area + area - (Math.PI / 4) * n.rod ** 2) * stroke.way * 1e-6;
          return oil ? [row("oil", (area * stroke.way * 1e-6) / job.within * 60, "L/min"), row("pump", (n.bar * 1e5 * area * 1e-6 * stroke.way * 1e-3) / job.within / 0.8, "W")] : [row("airUse", both * (n.bar + 1) * job.often, "L/min")];
        },
      };
    }
    case "muscle": {
      const share = n.bar / n.maxBar;
      const far = (n.long * n.shrink) / 100;
      // Strongest when long, almost nothing left when short. The shape is that of one maker's published curve.
      const force = (left: number) => { const short = Math.min(1, Math.max(0, 1 - left / far)); return n.mostN * share * (0.95 - 1.17 * short + 0.28 * short ** 2); };
      return {
        ...base, unit: "N", far, force, back: "nothing", off: 0.2, electric: null, heat: null, jam: "holds", fromStart: true, notes: [m("note.sheet"), m("note.muscle"), m("note.air")],
        go: ({ load, mass, way }) => { const least = force(far - way); return least <= load ? { there: null, home: null } : { there: Math.max(0.05 * (n.long / 300) * (n.across / 20), Math.sqrt((2 * way * 1e-3 * Math.max(0.02, mass)) / (least - load))), home: 0.1 }; },
        extra: () => [{ id: "burst", used: n.bar / n.maxBar, level: n.bar > n.maxBar ? "fail" : "ok", text: m(n.bar > n.maxBar ? "find.burstNo" : "find.burst", { n: a(n.maxBar, "bar") }) }],
        uses: (_, job) => [row("airUse", (Math.PI / 4) * n.across ** 2 * n.long * 1e-6 * 1.8 * (n.bar + 1) * job.often, "L/min")],
      };
    }
    case "wire": {
      const ohms = (n.ohmsM * n.long) / 1000;
      const amps = limit > 0 ? Math.min(limit, supply / ohms) : supply / ohms;
      const share = amps / n.amps;
      return {
        ...base, unit: "N", far: (n.long * n.shrink) / 100, force: () => n.pullN, back: "nothing", off: 0.15,
        // Heating time goes down with the square of the current. Below about four tenths the air takes the heat as fast as it comes.
        go: ({ load }) => ({ there: load > n.pullN * 1.0001 || share < 0.4 ? null : 1 / Math.max(0.05, (share ** 2 - 0.12) / 0.88), home: n.cools }),
        electric: { volts: supply, amps, takes: amps ** 2 * ohms, holds: amps ** 2 * ohms * 0.35 }, heat: null, jam: "unknown", safe: n.amps, notes: [m("note.sheet"), m("note.wire")], size: [row("ohmsAll", ohms, "Ω")],
        extra: () => [{ id: "warmWire", used: Math.max(share, share < 0.4 ? 9 : 0) / 1.5, level: share < 0.4 ? "fail" : share > 1.8 ? "fail" : share > 1.3 ? "warn" : "ok", text: m(share < 0.4 ? "find.wireCold" : share > 1.3 ? "find.wireHot" : "find.wire", { n: a(amps, "A"), most: a(n.amps, "A") }) }],
      };
    }
    case "piezo": {
      const share = supply / n.volts;
      const far = (n.freeUm / 1000) * share;
      return {
        ...base, unit: "N", far, force: (left) => n.blockN * Math.min(1, share) * Math.min(1, left / Math.max(1e-12, far)), back: "itself", off: 0.15, electric: { volts: supply, amps: 0, takes: 0, holds: 0 }, heat: null, jam: "holds", fromStart: true, notes: [m("note.sheet"), m("note.piezo")],
        go: ({ load, mass, way }) => { const stiff = n.blockN / (n.freeUm * 1e-6); const own = (n.grams || 5) / 3000; return load > n.blockN * Math.min(1, share) * Math.max(0, 1 - way / far) * 1.0001 ? { there: null, home: null } : { there: Math.PI * Math.sqrt((mass + own) / stiff), home: Math.PI * Math.sqrt((mass + own) / stiff) }; },
        extra: () => (share > 1 ? [{ id: "over", used: share, level: "fail", text: m("find.over", { n: a(n.volts, "V") }) }] : []),
        uses: (_, job) => [row("charge", ((n.uF * 1e-6 * supply ** 2) * job.often) / 60, "W")], size: weight,
      };
    }
    default: return null;
  }
}

/** Car motors and engines: known only by what comes out at each speed. */
export function outputAt(family: "car" | "engine", n: Record<string, number>, rpm: number, published?: readonly (readonly [number, number])[]): number {
  if (rpm > n.maxRpm) return 0;
  if (published) {
    const next = published.findIndex(([at]) => at >= rpm);
    if (next <= 0) return published[next === 0 ? 0 : published.length - 1][1] * (next === 0 ? rpm / published[0][0] : 1);
    const [[x0, y0], [x1, y1]] = [published[next - 1], published[next]];
    return y0 + ((y1 - y0) * (rpm - x0)) / (x1 - x0);
  }
  if (family === "car") return Math.min(n.peakNm, (n.kw * 1000) / Math.max(1e-6, rpm * TURN));
  // A curve through the best force and the best power, flat at the first.
  const end = (n.kw * 1000) / (n.kwRpm * TURN);
  if (!n.peakNm) return outputAt(family, { ...n, peakNm: end * 1.08, peakRpm: n.kwRpm * 0.75 }, rpm);
  if (rpm <= n.peakRpm) return n.peakNm * Math.max(0, 1 - 0.45 * ((n.peakRpm - rpm) / n.peakRpm) ** 2);
  const span = Math.max(1, n.kwRpm - n.peakRpm);
  // Past the speed of its best power it gives less power, not more: the force falls faster than the speed grows.
  if (rpm > n.kwRpm) return end * (n.kwRpm / rpm) ** 2;
  return Math.max(0, n.peakNm - (n.peakNm - end) * ((rpm - n.peakRpm) / span) ** 2);
}
function tryOutput(bought: BoughtDesign, { job }: Pick<Design, "job">, test: Test): Report {
  const { family, n } = bought;
  const published = itemOf(bought)?.curve;
  const engine = family === "engine";
  const kind = engine ? "engine" as const : "car" as const;
  const off = engine ? 0.12 : SHEET_OFF;
  const least = engine ? Math.max(published?.[0][0] ?? 0, Math.min(n.peakRpm * 0.3, n.maxRpm * 0.25)) : 0;
  const curve = Array.from({ length: 41 }, (_, k) => least + ((n.maxRpm - least) * k) / 40).map((rpm) => { const torque = outputAt(kind, n, rpm, published); return { rpm, torque, watts: torque * rpm * TURN }; });
  const size = [...(engine ? [row("size", n.cc, "cc")] : []), ...(n.grams ? [row("weightAll", n.grams, "g")] : [])];
  const notes = [m("note.sheet"), m(engine ? "note.sheetEngine" : "note.car")];
  const base = { curve, notes, off };
  if (test === "jam") return engine ? { ...base, need: null, numbers: size, findings: [{ id: "stalls", level: "ok", text: m("find.stalls") }], verdict: "pass", headline: m("head.stalls") } : { ...base, need: null, numbers: size, findings: [], verdict: "unknown", headline: m("head.jamUnknown") };
  if (test === "most") {
    // The sheet's own speed of best power is seldom one of the forty-one places of the curve.
    const own = engine && !published && n.kwRpm <= n.maxRpm ? [{ rpm: n.kwRpm, torque: outputAt(kind, n, n.kwRpm), watts: outputAt(kind, n, n.kwRpm) * n.kwRpm * TURN }] : [];
    const best = [...own, ...curve].reduce((x, y) => (y.watts > x.watts * 1.0000001 ? y : x));
    return { ...base, need: null, findings: [], verdict: "pass", headline: m("head.most", { watts: a(best.watts, "W"), rpm: a(best.rpm, "rpm") }), numbers: [row("top", n.maxRpm, "rpm"), row("stallE", Math.max(...curve.map((point) => point.torque)), "N·m"), ...(n.contKw ? [row("contW", n.contKw * 1000, "W")] : []), ...size] };
  }
  const need = needOf(job);
  const has = outputAt(kind, n, need.rpm, published);
  const findings: Finding[] = [];
  const fast = need.rpm / n.maxRpm;
  findings.push({ id: "tooFast", used: fast, level: fast > 1 ? "fail" : "ok", text: m(fast > 1 ? "find.tooFast" : "find.speedOk", { n: a(n.maxRpm, "rpm") }) });
  if (engine && need.rpm < least) findings.push({ id: "slow", used: least / Math.max(1, need.rpm), level: "fail", text: m("find.slow", { n: a(need.rpm, "rpm"), least: a(least, "rpm") }) });
  if (fast <= 1) { const used = need.torque / Math.max(1e-9, has); findings.push({ id: "force", used, level: level(used, off), text: m(used > 1 ? "find.forceLow" : "find.force", { need: a(need.torque, "N·m"), has: a(has, "N·m") }) }); }
  if (n.contKw) { const used = (need.long.torque * need.long.rpm * TURN) / (n.contKw * 1000); if (job.minutes > 20) findings.push({ id: "always", used, level: level(used, 0.1), text: m(used > 1 ? "find.alwaysNo" : "find.always", { n: a(n.contKw * 1000, "W") }) }); }
  return { ...base, findings, need: { rpm: need.rpm, torque: need.torque }, ...sumUp(findings), numbers: [row("needs", need.torque, "N·m"), row("at", need.rpm, "rpm"), row("gives", has, "N·m"), row("out", need.watts, "W"), ...size] };
}
function tryShake({ n, supply }: BoughtDesign, test: Test): Report {
  // Speed goes with volts, and the shake with the square of the speed.
  const share = supply / n.volts;
  const least = n.startV || n.volts * 0.6;
  const [rpm, shake] = [n.rpm * share, n.shake * share ** 2];
  const over = share > 1.25;
  const base = { curve: [], need: null, off: 0.2, notes: [m("note.sheet"), m("note.shake")] };
  const numbers = [row("shake", shake, "g-force"), row("at", rpm, "rpm"), row("takes", supply * n.amps * share, "W"), row("supply", n.amps * share, "A"), ...(n.grams ? [row("weightAll", n.grams, "g")] : [])];
  if (test === "jam") return { ...base, numbers: [], findings: [], verdict: "unknown", headline: m("head.jamUnknown") };
  const findings: Finding[] = over ? [{ id: "over", used: share / 1.25, level: "fail", text: m("find.over", { n: a(n.volts, "V") }) }] : supply < least ? [{ id: "start", used: least / supply, level: "warn", text: m("find.shakeStart") }] : [];
  return { ...base, numbers, findings, verdict: over ? "fail" : supply < least ? "warn" : "pass", headline: over ? m("head.no", { why: m("why.over") }) : m("head.shakes", { n: a(shake, "g-force") }) };
}
export function tryBought(design: Design, test: Test): Report {
  const { bought } = design;
  // A sheet that gives out more than goes in is tested on nothing: it says which figure cannot be.
  const slip = sheetSlip(bought);
  if (slip) return sheetReport(slip);
  // One that could be, but looks like a figure in another unit, is tested and told.
  return withDoubt(trySheet(design, test), sheetDoubt(bought));
}
function trySheet(design: Design, test: Test): Report {
  const { bought } = design;
  if (bought.family === "car" || bought.family === "engine") return tryOutput(bought, design, test);
  if (bought.family === "vibration") return tryShake(bought, test);
  const turner = boughtTurner(bought);
  if (turner) return tryTurner(turner, design, test);
  const mover = boughtMover(bought);
  return mover ? tryMover(mover, design, test) : cannot("motion.cannot.job", 0);
}
