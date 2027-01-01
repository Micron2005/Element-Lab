import { layerPercent, stockOf, type Stock } from "./mixes";
import type { Family } from "./materials";
import { cannotJudge, unknown } from "./pressure";
import { applyPose, applyRotation, compose, invert, isSound, SAME_MM, type Resolved, type ResolvedPart, type ResolvedStep } from "./resolve";
import { screwHeights } from "./shape";
import { bendsOff, between, givesWay } from "./tried";
import { apart, BIG_BEND, piecesReport, strongReport, troubleReport, type Solved } from "../strong/report";
import type { ShapeFacts } from "./real";
import { forceOf, TOWARD, type Asked } from "../strong/judge";
import { deepOf, notchFactor } from "../strong/limits";
import { axisOf, dot, holdAlong } from "./strength";
import { msg, type Design, type Finding, type Msg, type TestReport, type Vec } from "./types";

export const GRAVITY = 9.81;
/** Raises the stress beside a small round hole in a bent plate. */
const HOLE_FACTOR = 2;
/** Shorter than this many times its height, a bar shears and squashes instead of simply bending. */
const MIN_SLENDER = 3;
/** How much stiffness is left after a long time under load. Wood: its handbook. Plastic: an app estimate. */
const LASTING_STIFFNESS = { metal: 1, wood: 1 / 2, plastic: 1 / 3, rubbery: 1 } as const;

/** Twisting stiffness as a share of bending stiffness. Wood: about 1/16, from its handbook. */
const TWIST = { metal: 0.38, wood: 1 / 16, plastic: 0.36, rubbery: 0.33 } as const;
/** Taller than this many times its width, a bar that only rests on its supports falls over. */
const RESTS_TALL = 4;
/** Holes whose middles are within this many times their size along the bar weaken the same place. */
const HOLE_REACH = 3;

export interface LoadCheck {
  id: "root" | "middle" | "hole" | "corner" | "back-hole" | "droop" | "sideways";
  used: number;
  value: number;
  limit: number;
  weak: boolean;
  place: Vec;
}

export interface LoadReport extends TestReport {
  worst?: LoadCheck;
  target?: ResolvedPart;
  /** Most weight that keeps the margin and the droop limit, kg. */
  safeKg?: number;
  /** Set on a pass by the formulas that lies above what the solver calls safe: the solver's safe weight, kg. The headline says so. */
  lowerKg?: number;
  /** The formulas answer by themselves here: the bricks of the other way cannot follow the part, so nothing of theirs is put beside it. */
  alone?: true;
}

const TESTABLE = ["bar", "plate", "bracket"];
const isPlain = (part: ResolvedPart) => TESTABLE.includes(part.part.steps.find((step) => !step.hidden)?.kind ?? "");
/** Every part on show. Bars, plates and brackets come first: a design usually has them to carry something. */
export const loadTargets = (resolved: Resolved): ResolvedPart[] => {
  const shown = resolved.parts.filter((part) => !part.part.hidden && part.part.steps.some((step) => !step.hidden));
  return [...shown.filter(isPlain), ...shown.filter((part) => !isPlain(part))];
};
export const loadTarget = (design: Design, resolved: Resolved): ResolvedPart | undefined => {
  const targets = loadTargets(resolved);
  return targets.find((part) => part.id === design.tests.load.part) ?? targets[0];
};
/** What the beam formulas cannot do and the solver can. */
const FOR_SOLVER: readonly string[] = ["build.load.tilted", "build.load.stubby", "build.load.otherShape", "build.load.oddHole", "build.load.closeHoles", "build.load.bracketUp", "build.cannot.hollow", "build.cannot.stretchy"];

/** A part with a coil spring in it is worked out by the spring formulas or not at all: the other way is never asked about it. */
export const isCoil = (target: Pick<ResolvedPart, "steps">): boolean => target.steps.some((step) => step.kind === "spring" && step.op === "add");
/** True when the page shows the solver's answer for this design and not the formula's: `report` is what the formulas alone say of it. */
export const forSolver = (report: TestReport): boolean => FOR_SOLVER.includes(report.headline.key);

/** Roark-style stress raiser for the inside corner of an L in bending. The app itself judges corners with `notchFactor`, which knows the material. */
export const cornerFactor = (radius: number, thick: number): number => Math.max(1, 0.907 * (Math.max(radius, 0.1) / thick) ** -0.333);

interface Beam {
  length: number;
  width: number;
  height: number;
  round: boolean;
  /** Long edges rounded or bevelled by this much. */
  edge?: number;
  bevel?: boolean;
}

/** What each softened edge takes away: its area, how far its middle is from the two faces, and how it bends about that middle. */
const nick = ({ edge: e = 0, bevel }: Beam) => (bevel ? { area: e ** 2 / 2, at: e / 3, own: e ** 4 / 36 } : { area: e ** 2 * (1 - Math.PI / 4), at: 0.2234 * e, own: 0.00755 * e ** 4 });
export const sectionArea = (b: Beam): number => (b.round ? (Math.PI / 4) * b.width * b.height : b.width * b.height - 4 * nick(b).area);
export function secondMoment(b: Beam): number {
  if (b.round) return (Math.PI / 64) * b.width * b.height ** 3;
  const { area, at, own } = nick(b);
  return (b.width * b.height ** 3) / 12 - 4 * (own + area * (b.height / 2 - at) ** 2);
}

export interface Bending {
  /** N·mm, worst place, and where along the length (from the middle). */
  moment: number;
  at: number;
  /** Sag in mm, for a stiffness in MPa. */
  droop: number;
  /** Bending at any place along the length. */
  momentAt: (x: number) => number;
}

/** Straight beam, textbook cases. `x` runs from the fixed end (-L/2) to the tip (L/2). Force in N, spread force in N over the whole length. */
export function bend(b: Beam, stiffness: number, held: "one" | "both", tip: number, spread: number): Bending {
  const L = b.length;
  const EI = stiffness * secondMoment(b);
  if (held === "one") {
    const momentAt = (x: number) => tip * (L / 2 - x) + (spread / L) * ((L / 2 - x) ** 2 / 2);
    return { moment: momentAt(-L / 2), at: -L / 2, momentAt, droop: (tip * L ** 3) / (3 * EI) + (spread * L ** 3) / (8 * EI) };
  }
  const momentAt = (x: number) => (tip / 2) * (L / 2 - Math.abs(x)) + (spread / (2 * L)) * ((L / 2) ** 2 - x ** 2);
  return { moment: momentAt(0), at: 0, momentAt, droop: (tip * L ** 3) / (48 * EI) + (5 * spread * L ** 3) / (384 * EI) };
}

/**
 * How much of the load that makes a tall thin bar twist and flop over sideways is used. 1 means it goes over.
 * Timoshenko's formulas for a load on the top edge. Force in N.
 */
export function flopsOver(b: Beam, stiffness: number, family: Family, held: "one" | "both", tip: number, spread: number): number {
  const { length: L, width: w, height: h } = b;
  if (h <= w) return 0;
  const sideways = secondMoment({ ...b, width: h, height: w });
  const twist = b.round ? (Math.PI / 16) * ((h * w) ** 3 / (h ** 2 + w ** 2)) : ((h * w ** 3) / 3) * (1 - 0.63 * (w / h)) * (sectionArea(b) / (h * w)) ** 2;
  const both = Math.sqrt(sideways * twist * TWIST[family]) * stiffness;
  const above = (h / 2 / L) * Math.sqrt(sideways / (twist * TWIST[family]));
  const most = (plain: number, lowers: number) => ((plain * both) / L ** 2) * Math.max(0.2, 1 - lowers * above);
  return held === "one" ? tip / most(4.013, 1) + spread / most(12.85, 2) : tip / most(16.94, 1.74) + spread / most(28.3, 1.74);
}

/**
 * Bars, plates and brackets are judged by formula, at once. Everything else is judged by the solver, which needs a moment and works elsewhere:
 * `solved` is null until it has answered, and left out by whoever does not ask it. Where both can answer, the solver checks the formula.
 */
export function testLoad(design: Design, resolved: Resolved, solved?: Solved, asked?: Asked | null, facts?: Readonly<Record<string, ShapeFacts>>): LoadReport {
  const report = byFormula(design, resolved);
  const { target } = report;
  // A part in pieces that do not touch is no bar and no bracket, whatever its first step says: told before any sum is believed.
  const pieces = !target ? undefined : asked ? asked.pieces : facts?.[target.id]?.pieces;
  if (target && pieces && pieces.length > 1 && isSound(target)) return piecesReport(target, pieces);
  if (!target || solved === undefined || report.alone) return report;
  if (!FOR_SOLVER.includes(report.headline.key)) {
    const droop = report.findings.find((item) => item.id === "droop")?.text.vars?.droop;
    if (!solved || "trouble" in solved || !asked || typeof droop !== "object" || !("mm" in droop)) return report;
    const off = apart(solved, forceOf(design.tests.load), droop.mm);
    const second = strongReport(design, asked, solved);
    const says = msg("build.strong.note.second", { bricks: solved.bricks, safe: second.safeKg ?? 0, droop: second.findings.find((item) => item.id === "droop")?.text.vars?.droop ?? "?" });
    const notes = [says, ...(off > METHODS_APART ? [msg("build.strong.note.apart", { percent: off * 100 })] : []), ...report.notes];
    // A pass by the formulas that lies above what the second way calls safe says so where it is read first, and counts on the lower.
    const { kg } = design.tests.load;
    const lower = second.safeKg;
    if (report.verdict === "pass" && lower !== undefined && kg > lower * (1 + 1e-9)) {
      // The lower weight stands beside the formulas' own, so the row of numbers does not show only the higher one.
      const at = report.numbers.findIndex((item) => item.label.key === "build.number.safeLoad") + 1;
      const numbers = [...report.numbers.slice(0, at), { label: msg("build.load.number.safeSecond"), value: msg("build.unit.kg", { n: lower }) }, ...report.numbers.slice(at)];
      return { ...report, lowerKg: lower, headline: msg("build.load.passLower", { part: msg("build.plainText", { text: target.part.name }), kg, lower }), notes, numbers };
    }
    return { ...report, notes };
  }
  if (!solved || !asked) return { verdict: "unknown", headline: msg("build.strong.waiting"), findings: [], notes: [], numbers: [], target };
  return "trouble" in solved ? troubleReport(target, solved) : strongReport(design, asked, solved);
}
/** More than this between two honest ways of working out one bend means that one of them is wrong here. */
const METHODS_APART = 0.3;

function byFormula(design: Design, resolved: Resolved): LoadReport {
  const settings = design.tests.load;
  const target = loadTarget(design, resolved);
  if (!target) return unknown("build.load.none");
  const named = msg("build.plainText", { text: target.part.name });
  if (!isSound(target)) {
    const text = msg("build.vessel.broken");
    return { verdict: "fail", blame: "design", headline: text, findings: [{ id: "broken", level: "fail", text, part: target.id }], notes: [], numbers: [], target };
  }
  const stock = stockOf(design, target.part);
  // A coil is a spring, and is worked out as one: its wire is thinner than the bricks of the other way can follow. Printed, a wire
  // is all skin, so it counts as solid whatever the infill.
  if (stock && isCoil(target)) return coil(design, target, stock, named);
  const why = cannotJudge(stock, target, settings.staysOn);
  if (why) return { ...unknown(why.key, why.vars, target.id), target };
  // A bracket screwed on through the holes in its back is the same bracket hung on a wall by its back: one answer for both choices.
  const first = target.steps[0];
  const byBack = settings.held === "holes" && first.kind === "bracket" && first.v.screw > 0 && target.steps.length === 1;
  const plain = (settings.held === "one" || settings.held === "both" || byBack) && (settings.where === "tip" || settings.where === "spread") && (settings.way ?? "bottom") === "bottom";
  if (!plain || !TESTABLE.includes(target.steps[0].kind)) return { ...unknown("build.load.otherShape", { part: named }, target.id), target };
  return target.steps[0].kind === "bracket" ? bracket(design, target, stock!, named) : beam(design, target, stock!, named);
}

const worldOf = (target: ResolvedPart, step: ResolvedStep, p: Vec): Vec => applyPose(target.pose, applyPose(step.pose, p));

/** `checksAt` gives every check for a weight in kg. `reach` is how long the bent stretch is, in mm. */
function finish(design: Design, target: ResolvedPart, stock: Stock, named: Msg, checksAt: (kg: number) => LoadCheck[], notes: Msg[], reach: number): LoadReport {
  const { kg, staysOn } = design.tests.load;
  const checks = checksAt(kg);
  const worst = checks.reduce((a, b) => (b.used > a.used ? b : a));
  // Sagging is only the news when nothing breaks.
  const breaks = checks.filter((check) => check.id !== "droop" && check.used > 1 + 1e-9).sort((a, b) => b.used - a.used)[0];
  // Everything grows in step with the load, on top of what the part's own weight already uses. The first check to run out sets the limit.
  const own = checksAt(0);
  const upTo = checksAt(1).map((check, i) => ({ id: check.id, kg: Math.max(0, (1 - own[i].used) / Math.max(1e-12, check.used - own[i].used)) }));
  const byMargin = Math.min(...upTo.map((item) => item.kg));
  // What breaks it and what bends it too far are two limits. Each is told with its own weight.
  const holdsKg = Math.min(...upTo.filter((item) => item.id !== "droop").map((item) => item.kg));
  // And without anything held back, where it really gives way. Going over sideways is worked out from how stiff it is.
  const { margin } = design.tests.load;
  const breaksKg = Math.min(...checksAt(1).flatMap((check, i) => (check.id === "droop" ? [] : [Math.max(0, (margin - own[i].used) / Math.max(1e-12, check.used - own[i].used))])));
  // A real one most likely gives way somewhere in a band around that. Nothing is called safe that lies above the low end of the app's own band.
  const band = givesWay(stock, target.part, true, staysOn);
  const realKg = breaksKg * band[0];
  const safeKg = Math.min(byMargin, realKg);
  const tooReal = kg > realKg * (1 + 1e-9);
  const passes = worst.used <= 1 + 1e-9 && !tooReal;
  const sagKg = upTo.find((item) => item.id === "droop")?.kg ?? Infinity;
  // The headline gives the weight to count on, and says which limit sets it. What the other limit would allow goes in a note, to keep it short.
  const lowest = realKg < byMargin ? "real" : sagKg < holdsKg * 0.995 ? "sag" : "margin";
  // What gives way under its own weight has no weight to count on.
  const none = safeKg <= 1e-9;
  const limit = (after: "breaks" | "real"): Msg => (none ? msg("build.load.limit.own") : msg(`build.load.limit.${after === "breaks" ? lowest : lowest === "real" ? "count" : "countSag"}`, { holds: holdsKg, safe: safeKg, kg }));
  const off = bendsOff(stock, staysOn);
  const droop = checks.find((check) => check.id === "droop");
  const findings: Finding[] = checks.map((check) => ({
    id: check.id, level: check.used > 1 + 1e-9 ? "fail" : "ok", used: check.used, part: target.id, place: check.place,
    text: check.id === "droop" ? msg("build.load.check.droop", { droop: { mm: check.value }, limit: { mm: check.limit } })
      : check.id === "sideways" ? msg("build.load.check.sideways")
      : msg(`build.load.check.${check.id}`, { stress: check.value, holds: check.limit, spare: check.limit / Math.max(1e-9, check.value) }),
  }));
  if (lowest === "real") {
    findings.push({ id: "real", level: tooReal ? "fail" : "ok", used: kg / Math.max(1e-12, realKg), part: target.id, place: worst.place, text: msg("build.load.check.real", { safe: realKg }) });
    notes.push(msg("build.load.note.realLimits", { safe: safeKg, holds: byMargin }));
  } else if (lowest === "sag" && breaks) notes.push(msg("build.load.note.sagLimits", { safe: safeKg, holds: holdsKg }));
  if (stock.grade.stiffnessGPa === null) findings.push({ id: "droop-unknown", level: "unknown", text: msg("build.load.droopUnknown", { material: stock.name }), part: target.id });
  if (worst.weak && !passes) notes.push(stock.family === "wood" ? msg("build.load.note.grain") : msg("build.pressure.note.layers", { percent: layerPercent(stock) }));
  if (staysOn && stock.longTermGuess) notes.push(msg("build.note.lastingGuess"));
  if (stock.grade.acrossGuess && worst.weak) notes.push(msg("build.note.layerGuess"));
  if (target.part.making === "moulded") notes.push(msg("build.note.moulded"));
  if (stock.tried) notes.push(msg("build.tried.used"));
  if (stock.density === null) notes.push(msg("build.load.note.noWeight"));
  // Beam formulas hold for small bends. A sag of an eighth of the length and more is shown, with the caution it needs (B9-13).
  if (droop && droop.value > BIG_BEND * reach) notes.push(msg("build.strong.note.bigBend"));
  notes.push(msg("build.strong.note.once"));
  const verdict = !passes ? "fail" : stock.grade.stiffnessGPa === null ? "unknown" : "pass";
  return {
    verdict,
    ...(verdict === "pass" ? {} : { blame: verdict === "fail" ? "design" as const : "limit" as const }),
    headline: breaks ? msg(`build.load.fail.${breaks.id}`, { part: named, kg, safe: safeKg, limit: limit("breaks") })
      : tooReal ? msg("build.load.fail.real", { part: named, kg, real: realKg, safe: safeKg, limit: limit("real") })
      : !passes && worst.id === "droop" && none ? msg("build.load.fail.droopOwn", { part: named, droop: { mm: own.find((check) => check.id === "droop")?.value ?? droop?.value ?? 0 } })
      : !passes ? msg(`build.load.fail.${worst.id}`, { part: named, kg, safe: safeKg, droop: { mm: droop?.value ?? 0 } })
      : verdict === "unknown" ? msg("build.load.halfKnown", { kg, material: stock.name }) : msg("build.load.pass", { part: named, kg, droop: { mm: droop!.value } }),
    findings: findings.sort((a, b) => (b.used ?? 0) - (a.used ?? 0)),
    notes: [msg("build.load.note.estimate"), ...notes],
    numbers: [
      { label: msg("build.number.safeLoad"), value: msg("build.unit.kg", { n: safeKg }) },
      { label: msg("build.number.breaks"), value: between(breaksKg, band, "kg") },
      ...(droop ? [{ label: msg("build.number.droop"), value: msg("build.unit.length", { n: { mm: droop.value } }) }, { label: msg("build.number.droopReal"), value: msg("build.between", { low: msg("build.unit.length", { n: { mm: droop.value * (1 - off) } }), high: msg("build.unit.length", { n: { mm: droop.value * (1 + off) } }) }) }] : []),
    ],
    worst, target, safeKg,
  };
}

/** Shear that a stuff holds, as a share of the pull it holds: the distortion-energy rule (von Mises), 1 / sqrt(3). */
const SHEAR = 0.577;
/** Shear stiffness as a share of Young's modulus, for a wire that is twisted. Metals: Poisson's ratio 0.3, as in the other sums. */
const COIL_G = { ...TWIST, metal: 1 / 2.6 } as const;
/** A spring between two flat seats that stay level (Shigley, table 10-2). */
const FLAT_SEATS = 0.5;

/** What a coil spring does when it is pushed or pulled along its length. All in N, mm and MPa. `stiffness` and `shear`: E and G. */
export interface Coil { rate: number; wahl: number; stressPerN: number; travel: number; bowsAt: number }
/**
 * A helical spring of round wire, by the textbook (Shigley's Mechanical Engineering Design, ch. 10):
 * rate k = G d^4 / (8 D^3 n), with D the middle of the coil and every turn working, as for plain ends (table 10-1);
 * shear in the wire, worst on the inside of the coil, Kw x 8 F D / (pi d^3) with Wahl's factor Kw = (4C - 1) / (4C - 4) + 0.615 / C
 * and C = D / d (eq. 10-5); coils touching after L0 - d (n + 1); and, squeezed between flat seats, bowing out sideways once it has
 * given by L0 C1 (1 - sqrt(1 - C2 / l^2)), l = 0.5 L0 / D, C1 = E / (2 (E - G)), C2 = 2 pi^2 (E - G) / (2 G + E) (eq. 10-10 to 10-12).
 */
export function coilOf(v: { outside: number; wire: number; turns: number; length: number }, stiffness: number, shear: number): Coil {
  const [d, D] = [v.wire, v.outside - v.wire];
  const c = D / d;
  const rate = (shear * d ** 4) / (8 * D ** 3 * v.turns);
  const wahl = (4 * c - 1) / (4 * c - 4) + 0.615 / c;
  const slender = (FLAT_SEATS * v.length) / D;
  const c2 = (2 * Math.PI ** 2 * (stiffness - shear)) / (2 * shear + stiffness);
  const bowsBy = slender ** 2 > c2 ? ((v.length * stiffness) / (2 * (stiffness - shear))) * (1 - Math.sqrt(1 - c2 / slender ** 2)) : Infinity;
  return { rate, wahl, stressPerN: (wahl * 8 * D) / (Math.PI * d ** 3), travel: Math.max(0, v.length - d * (v.turns + 1)), bowsAt: rate * bowsBy };
}

function coil(design: Design, target: ResolvedPart, stock: Stock, named: Msg): LoadReport {
  const { kg, staysOn, margin, droop: limit, held, where, way } = design.tests.load;
  // Anything else with a coil in it, or a coil pushed any other way: no sum here can follow it, and the app says so.
  const only = (): LoadReport => ({ ...unknown("build.coil.only", { part: named }, target.id), target, alone: true });
  const step = target.steps[0];
  if (target.steps.length !== 1 || stock.family === "rubbery") return only();
  const axis = applyRotation(compose(target.pose, step.pose).r, [0, 0, 1]);
  const side = (name: string | undefined): Vec | null => (name !== undefined && name in TOWARD ? TOWARD[name as keyof typeof TOWARD] : null);
  const [from, at] = [side(held), side(where)];
  if (!from || !at || dot(from, at) > -0.999 || Math.abs(dot(axis, at)) < 0.999) return only();
  const push = way === "in" ? from : way === "out" ? at : side(way ?? "bottom");
  if (!push || Math.abs(dot(axis, push)) < 0.999) return only();
  const squeezed = dot(push, at) < 0;
  const { family } = stock;
  const E = stock.grade.stiffnessGPa === null ? null : stock.grade.stiffnessGPa * 1000 * (staysOn ? LASTING_STIFFNESS[family] : 1);
  const sizes = { outside: step.v.outside, wire: step.v.wire, turns: step.v.turns, length: step.v.length };
  const spring = coilOf(sizes, E ?? 1, (E ?? 1) * COIL_G[family]);
  // The wire runs all the way round, so it crosses the layers or the grain somewhere: the weaker way counts.
  const hold = [holdAlong(stock, target.part, axisOf(step.pose, "x"), staysOn), holdAlong(stock, target.part, axisOf(step.pose, "z"), staysOn)].sort((a, b) => a.mpa - b.mpa)[0];
  const holds = SHEAR * hold.mpa;
  const force = kg * GRAVITY;
  const allowed = sizes.length / limit;
  // Each limit as the weight that reaches it, kg.
  const yieldsKg = holds / spring.stressPerN / GRAVITY;
  const wireKg = yieldsKg / margin;
  const known = E !== null;
  const solidKg = squeezed && known ? (spring.rate * spring.travel) / GRAVITY : Infinity;
  const bowsKg = squeezed && known ? spring.bowsAt / GRAVITY : Infinity;
  const sagKg = known ? (spring.rate * allowed) / GRAVITY : Infinity;
  const gives = force / spring.rate;
  const band = givesWay(stock, target.part, false, staysOn);
  const breaksKg = Math.min(yieldsKg, bowsKg);
  const realKg = breaksKg * band[0];
  const holdsKg = Math.min(wireKg, bowsKg / margin);
  const byMargin = Math.min(holdsKg, solidKg, sagKg);
  const safeKg = Math.min(byMargin, realKg);
  const over = (top: number) => kg > top * (1 + 1e-9);
  const fails = { wire: over(wireKg), bows: over(bowsKg / margin), solid: over(solidKg), droop: over(sagKg), real: over(realKg) };
  const passes = !Object.values(fails).some(Boolean);
  const turn = (sizes.turns * Math.PI) * (step.options.hand === "left" ? -1 : 1);
  const inside = (sizes.outside - 2 * sizes.wire) / 2;
  const place = worldOf(target, step, [inside * Math.cos(turn), inside * Math.sin(turn), sizes.length / 2]);
  const weight = (n: number): Msg => msg("build.unit.kg", { n });
  const words = { gives: msg(squeezed && (way ?? "bottom") === "bottom" ? "build.word.sags" : "build.word.givesBy"), yields: msg("build.word.gives") };
  const findings: Finding[] = [
    { id: "wire", level: fails.wire ? "fail" : "ok", used: kg / wireKg, part: target.id, place, text: msg("build.coil.check.wire", { stress: force * spring.stressPerN, holds, factor: spring.wahl }) },
    ...(Number.isFinite(bowsKg) ? [{ id: "sideways", level: fails.bows ? "fail" as const : "ok" as const, used: (kg * margin) / bowsKg, part: target.id, place, text: msg("build.coil.check.bows", { load: weight(bowsKg) }) }] : []),
    ...(Number.isFinite(solidKg) ? [{ id: "solid", level: fails.solid ? "fail" as const : "ok" as const, used: kg / solidKg, part: target.id, text: msg("build.coil.check.solid", { travel: { mm: spring.travel }, load: weight(solidKg) }) }] : []),
    ...(known ? [{ id: "droop", level: fails.droop ? "fail" as const : "ok" as const, used: gives / allowed, part: target.id, text: msg(words.gives.key === "build.word.sags" ? "build.load.check.droop" : "build.strong.check.gives", { droop: { mm: gives }, limit: { mm: allowed } }) }] : []),
  ];
  const lowest = realKg < byMargin ? "real" : "margin";
  if (lowest === "real") findings.push({ id: "real", level: fails.real ? "fail" : "ok", used: kg / Math.max(1e-12, realKg), part: target.id, place, text: msg("build.load.check.real", { safe: realKg }) });
  if (!known) findings.push({ id: "droop-unknown", level: "unknown", text: msg("build.load.droopUnknown", { material: stock.name }), part: target.id });
  const notes: Msg[] = [msg("build.coil.note.how"), msg("build.coil.note.seats")];
  if (lowest === "real") notes.push(msg("build.load.note.realLimits", { safe: safeKg, holds: byMargin }));
  if (hold.weak && !passes) notes.push(family === "wood" ? msg("build.load.note.grain") : msg("build.pressure.note.layers", { percent: layerPercent(stock) }));
  if (staysOn && stock.longTermGuess) notes.push(msg("build.note.lastingGuess"));
  if (target.part.making === "moulded") notes.push(msg("build.note.moulded"));
  if (stock.tried) notes.push(msg("build.tried.used"));
  notes.push(msg("build.strong.note.once"));
  const count = msg(lowest === "real" ? "build.load.limit.count" : sagKg < Math.min(holdsKg, solidKg) ? "build.load.limit.sag" : "build.load.limit.margin", { safe: safeKg, kg, holds: holdsKg });
  const verdict = !passes ? "fail" : known ? "pass" : "unknown";
  const off = bendsOff(stock, staysOn);
  return {
    verdict, target, safeKg, alone: true,
    ...(verdict === "pass" ? {} : { blame: verdict === "fail" ? "design" as const : "limit" as const }),
    // Of the two that end the spring, the one that comes first is the news.
    headline: fails.bows && bowsKg / margin <= wireKg ? msg("build.coil.fail.bows", { part: named, load: weight(bowsKg), limit: count })
      : fails.wire ? msg("build.coil.fail.wire", { part: named, limit: count })
      : fails.real ? msg("build.load.fail.real", { part: named, kg, real: realKg, safe: safeKg, limit: count })
      : fails.solid ? msg("build.coil.fail.solid", { part: named, load: weight(solidKg), kg })
      : fails.droop ? msg("build.strong.fail.droop", { ...words, part: named, load: weight(kg), safe: weight(sagKg), droop: { mm: gives } })
      : !known ? msg("build.load.halfKnown", { kg, material: stock.name })
      : msg("build.strong.pass", { ...words, part: named, load: weight(kg), droop: { mm: gives } }),
    findings: findings.sort((a, b) => (b.used ?? 0) - (a.used ?? 0)),
    notes,
    numbers: [
      { label: msg("build.number.safeLoad"), value: weight(safeKg) },
      { label: msg("build.number.breaks"), value: between(breaksKg, band, "kg") },
      ...(known ? [
        { label: msg("build.coil.number.rate"), value: msg("build.coil.unit.rate", { n: spring.rate }) },
        { label: msg(words.gives.key === "build.word.sags" ? "build.number.droop" : "build.strong.number.gives"), value: msg("build.unit.length", { n: { mm: gives } }) },
        { label: msg(words.gives.key === "build.word.sags" ? "build.number.droopReal" : "build.strong.number.givesReal"), value: msg("build.between", { low: msg("build.unit.length", { n: { mm: gives * (1 - off) } }), high: msg("build.unit.length", { n: { mm: gives * (1 + off) } }) }) },
      ] : []),
    ],
  };
}

function beam(design: Design, target: ResolvedPart, stock: Stock, named: Msg): LoadReport {
  const { where, staysOn, margin, droop: limit } = design.tests.load;
  const held = design.tests.load.held === "both" ? "both" : "one";
  const [step, ...rest] = target.steps;
  const full = compose(target.pose, step.pose);
  const down = applyRotation(invert(full).r, [0, 0, -1]);
  const sideways = Math.abs(down[1]) > 0.999;
  if (Math.abs(down[2]) < 0.999 && !sideways) return { ...unknown("build.load.tilted", { part: named }, target.id), target };
  const thick = step.kind === "plate" ? step.v.thick : step.v.height;
  const b: Beam = { length: step.v.length, width: sideways ? thick : step.v.width, height: sideways ? step.v.width : thick, round: step.options.shape === "round", edge: step.v.edge, bevel: step.options.edges === "bevel" };
  if (b.length < MIN_SLENDER * b.height) return { ...unknown("build.load.stubby", { part: named, times: MIN_SLENDER }, target.id), target };

  const pull = axisOf(step.pose, "x");
  const hold = holdAlong(stock, target.part, pull, staysOn);
  const across = stock.family === "wood" && hold.weak;
  const stiffness = stock.grade.stiffnessGPa === null ? null
    : stock.grade.stiffnessGPa * 1000 * (across ? stock.grade.stiffAcross ?? 1 : 1) * (staysOn ? LASTING_STIFFNESS[stock.family] : 1);
  if (held === "both" && b.height > RESTS_TALL * b.width) return { ...unknown("build.load.fallsOver", { part: named, times: RESTS_TALL }, target.id), target };
  const area = sectionArea(b);
  const own = ((stock.density ?? 0) * area * b.length * GRAVITY) / 1e6;
  const section = secondMoment(b) / (b.height / 2);
  const local = (x: number): Vec => worldOf(target, step, [x, 0, thick]);

  const holes: { x: number; offset: number; across: number }[] = [];
  const back = invert(step.pose);
  for (const extra of rest) {
    if (extra.kind !== "hole") return { ...unknown("build.load.otherShape", { part: named }, target.id), target };
    const placed = compose(back, extra.pose);
    const along = axisOf(placed, extra.options.along as "x" | "y" | "z");
    const [x, y] = [placed.t[0], placed.t[1]];
    const r = extra.v.across / 2;
    const offset = sideways ? placed.t[2] - thick / 2 : y;
    const through = Math.abs(dot(along, sideways ? [0, 1, 0] : [0, 0, 1])) > 0.999;
    if (b.round || !through || Math.abs(x) + r > b.length / 2 || Math.abs(offset) + r > b.width / 2 - r * 0.5) {
      return { ...unknown("build.load.oddHole", { part: named }, target.id), target };
    }
    if (holes.some((other) => Math.hypot(other.x - x, other.offset - offset) - (other.across + extra.v.across) / 2 < Math.min(other.across, extra.v.across) / 2 - SAME_MM)) {
      return { ...unknown("build.load.closeHoles", { part: named }, target.id), target };
    }
    holes.push({ x, offset, across: extra.v.across });
  }
  /** What is left of the width beside this hole, once every hole near it along the bar is taken out. */
  const left = (hole: (typeof holes)[number]): number => {
    const near = holes.filter((other) => Math.abs(other.x - hole.x) < (HOLE_REACH * (other.across + hole.across)) / 2)
      .map((other) => [other.offset - other.across / 2, other.offset + other.across / 2]).sort((p, q) => p[0] - q[0]);
    let gone = 0;
    let end = -Infinity;
    for (const [from, to] of near) {
      gone += Math.max(0, to - Math.max(from, end));
      end = Math.max(end, to);
    }
    return 1 - gone / b.width;
  };
  if (holes.some((hole) => left(hole) < 0.1)) return { ...unknown("build.load.closeHoles", { part: named }, target.id), target };

  const checksAt = (load: number): LoadCheck[] => {
    const checks: LoadCheck[] = [];
    const tip = where === "tip" ? load * GRAVITY : 0;
    const spread = (where === "spread" ? load * GRAVITY : 0) + own;
    const bending = bend(b, stiffness ?? 1, held, tip, spread);
    const add = (id: LoadCheck["id"], stress: number, place: Vec) =>
      checks.push({ id, value: stress, limit: hold.mpa, used: (stress * margin) / hold.mpa, weak: hold.weak, place });
    add(held === "one" ? "root" : "middle", bending.moment / section, local(bending.at));
    for (const hole of holes) add("hole", (HOLE_FACTOR * bending.momentAt(Math.max(-b.length / 2, held === "one" ? hole.x - hole.across / 2 : hole.x))) / (section * left(hole)), local(hole.x));
    if (stiffness !== null) {
      checks.push({ id: "droop", value: bending.droop, limit: b.length / limit, used: bending.droop / (b.length / limit), weak: false, place: local(held === "one" ? b.length / 2 : 0) });
      const over = flopsOver(b, stiffness, stock.family, held, tip, spread) * margin;
      if (b.height > b.width) checks.push({ id: "sideways", value: over, limit: 1, used: over, weak: false, place: local(held === "one" ? b.length / 2 : 0) });
    }
    return checks;
  };
  const notes = held === "both" ? [msg("build.load.note.rests")] : [msg("build.load.note.fixed")];
  if (b.width > b.length) notes.push(msg("build.load.note.wide"));
  return finish(design, target, stock, named, checksAt, notes, b.length);
}

function bracket(design: Design, target: ResolvedPart, stock: Stock, named: Msg): LoadReport {
  const { where, staysOn, margin, droop: limit } = design.tests.load;
  const [step, ...rest] = target.steps;
  if (rest.length) return { ...unknown("build.load.otherShape", { part: named }, target.id), target };
  const down = applyRotation(invert(compose(target.pose, step.pose)).r, [0, 0, -1]);
  // The arm carries weight on its inner face, so the back rises above it.
  if (down[2] > -0.999) return { ...unknown("build.load.bracketUp", { part: named }, target.id), target };
  const { arm, width, thick: t, corner, screw } = step.v;
  const reach = arm - t;
  if (reach < MIN_SLENDER * t) return { ...unknown("build.load.stubby", { part: named, times: MIN_SLENDER }, target.id), target };

  const armHold = holdAlong(stock, target.part, axisOf(step.pose, "x"), staysOn);
  const backHold = holdAlong(stock, target.part, axisOf(step.pose, "z"), staysOn);
  const hold = backHold.mpa < armHold.mpa ? backHold : armHold;
  const b: Beam = { length: reach, width, height: t, round: false, edge: step.v.edge, bevel: step.options.edges === "bevel" };
  const own = ((stock.density ?? 0) * reach * sectionArea(b) * GRAVITY) / 1e6;
  const checksAt = (load: number): LoadCheck[] => {
    const force = load * GRAVITY;
    const moment = (where === "tip" ? force * reach : (force * reach) / 2) + (own * reach) / 2;
    const section = secondMoment(b) / (t / 2);
    // The same rule the solver uses for an inside corner, so that both ways judge one corner alike.
    const raise = notchFactor(deepOf(stock), corner, t);
    const at = (p: Vec) => worldOf(target, step, p);
    const checks: LoadCheck[] = [{
      id: "corner", value: (raise * moment) / section, limit: hold.mpa, used: (raise * moment * margin) / section / hold.mpa, weak: hold.weak, place: at([t, 0, t]),
    }];
    if (screw > 0) {
      const [top, low] = screwHeights(step.v);
      // The back bends most beside the arm and not at all at its top screw.
      const left = top - low > screw * 1.5 ? moment * ((top - low) / (top - t)) : 0;
      if (left > 0) {
        const stress = (HOLE_FACTOR * left) / (((width - screw) * t * t) / 6);
        checks.push({ id: "back-hole", value: stress, limit: backHold.mpa, used: (stress * margin) / backHold.mpa, weak: backHold.weak, place: at([t, 0, low]) });
      }
    }
    if (stock.grade.stiffnessGPa !== null) {
      const weakBend = stock.family === "wood" && hold.weak ? stock.grade.stiffAcross ?? 1 : 1;
      const EI = stock.grade.stiffnessGPa * 1000 * weakBend * (staysOn ? LASTING_STIFFNESS[stock.family] : 1) * secondMoment(b);
      // The back gives too, from the arm up to what holds it: its top screw, or its top end when it has no screw holes.
      const free = (screw > 0 ? screwHeights(step.v)[0] : step.v.height) - t;
      const tipDrop = where === "tip" ? (force * reach ** 3) / 3 : (force * reach ** 3) / 8;
      const droop = (tipDrop + (own * reach ** 3) / 8 + (moment * free * reach) / 3) / EI;
      checks.push({ id: "droop", value: droop, limit: arm / limit, used: droop / (arm / limit), weak: false, place: at([arm, 0, t]) });
      if (t > width) {
        const over = flopsOver(b, EI / secondMoment(b), stock.family, "one", where === "tip" ? force : 0, (where === "tip" ? 0 : force) + own) * margin;
        checks.push({ id: "sideways", value: over, limit: 1, used: over, weak: false, place: at([arm, 0, t]) });
      }
    }
    return checks;
  };
  // A bracket too short for its second screw hangs by one: it is counted as not swinging round it, and the page says so (B11).
  const alone = screw > 0 && (([top, low]) => top - low <= screw * 1.5)(screwHeights(step.v));
  return finish(design, target, stock, named, checksAt, [msg("build.load.note.screws"), ...(alone ? [msg("build.strong.note.single")] : [])], reach);
}
