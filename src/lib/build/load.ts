import { stockOf, type Stock } from "./mixes";
import { cannotJudge, unknown } from "./pressure";
import { applyPose, applyRotation, compose, invert, isSound, type Resolved, type ResolvedPart, type ResolvedStep } from "./resolve";
import { screwHeights } from "./shape";
import { axisOf, dot, holdAlong } from "./strength";
import { msg, type Design, type Finding, type Msg, type TestReport, type Vec } from "./types";

export const GRAVITY = 9.81;
/** Raises the stress beside a small round hole in a bent plate. */
const HOLE_FACTOR = 2;
/** Shorter than this many times its height, a bar shears and squashes instead of simply bending. */
const MIN_SLENDER = 3;
/** How much stiffness is left after a long time under load. Wood: its handbook. Plastic: an app estimate. */
const LASTING_STIFFNESS = { metal: 1, wood: 1 / 2, plastic: 1 / 3, rubbery: 1 } as const;

export interface LoadCheck {
  id: "root" | "middle" | "hole" | "corner" | "back-hole" | "droop";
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
}

const TESTABLE = ["bar", "plate", "bracket"];
export const loadTargets = (resolved: Resolved): ResolvedPart[] =>
  resolved.parts.filter((part) => !part.part.hidden && TESTABLE.includes(part.part.steps.find((step) => !step.hidden)?.kind ?? ""));

/** Roark-style stress raiser for the inside corner of an L in bending. */
export const cornerFactor = (radius: number, thick: number): number => Math.max(1, 0.907 * (Math.max(radius, 0.1) / thick) ** -0.333);

interface Beam {
  length: number;
  width: number;
  height: number;
  round: boolean;
}

export const secondMoment = (b: Beam): number => (b.round ? (Math.PI / 64) * b.width * b.height ** 3 : (b.width * b.height ** 3) / 12);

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

export function testLoad(design: Design, resolved: Resolved): LoadReport {
  const settings = design.tests.load;
  const targets = loadTargets(resolved);
  const target = targets.find((part) => part.id === settings.part) ?? targets[0];
  if (!target) return unknown("build.load.none");
  const named = msg("build.plainText", { text: target.part.name });
  if (!isSound(target)) {
    const text = msg("build.vessel.broken");
    return { verdict: "fail", blame: "design", headline: text, findings: [{ id: "broken", level: "fail", text, part: target.id }], notes: [], numbers: [], target };
  }
  const stock = stockOf(design, target.part);
  const why = cannotJudge(stock, target, settings.staysOn);
  if (why) return { ...unknown(why.key, why.vars, target.id), target };
  return target.steps[0].kind === "bracket" ? bracket(design, target, stock!, named) : beam(design, target, stock!, named);
}

const worldOf = (target: ResolvedPart, step: ResolvedStep, p: Vec): Vec => applyPose(target.pose, applyPose(step.pose, p));

function finish(design: Design, target: ResolvedPart, stock: Stock, named: Msg, checks: LoadCheck[], notes: Msg[], ownUsed: number): LoadReport {
  const { kg, margin, staysOn } = design.tests.load;
  const worst = checks.reduce((a, b) => (b.used > a.used ? b : a));
  const passes = worst.used <= 1 + 1e-9;
  // Everything grows in step with the load, apart from the share the part's own weight takes.
  const safeKg = ownUsed >= 1 ? 0 : Math.max(0, ...[kg > 0 ? (kg * (1 - ownUsed)) / Math.max(1e-9, worst.used - ownUsed) : 0]);
  const droop = checks.find((check) => check.id === "droop");
  const findings: Finding[] = checks.map((check) => ({
    id: check.id, level: check.used > 1 + 1e-9 ? "fail" : "ok", used: check.used, part: target.id, place: check.place,
    text: check.id === "droop"
      ? msg("build.load.check.droop", { droop: { mm: check.value }, limit: { mm: check.limit } })
      : msg(`build.load.check.${check.id}`, { stress: check.value, holds: check.limit, spare: check.limit / Math.max(1e-9, check.value) }),
  }));
  if (stock.grade.stiffnessGPa === null) findings.push({ id: "droop-unknown", level: "unknown", text: msg("build.load.droopUnknown", { material: stock.name }), part: target.id });
  if (worst.weak && !passes) notes.push(msg(stock.family === "wood" ? "build.load.note.grain" : "build.pressure.note.layers"));
  if (staysOn && stock.longTermGuess) notes.push(msg("build.note.lastingGuess"));
  if (stock.grade.acrossGuess && worst.weak) notes.push(msg("build.note.layerGuess"));
  if (target.part.making === "moulded") notes.push(msg("build.note.moulded"));
  if (stock.density === null) notes.push(msg("build.load.note.noWeight"));
  const verdict = !passes ? "fail" : stock.grade.stiffnessGPa === null ? "unknown" : "pass";
  return {
    verdict,
    ...(verdict === "pass" ? {} : { blame: verdict === "fail" ? "design" as const : "limit" as const }),
    headline: !passes ? msg(`build.load.fail.${worst.id}`, { part: named, kg, safe: safeKg, droop: { mm: droop?.value ?? 0 } })
      : verdict === "unknown" ? msg("build.load.halfKnown", { kg, material: stock.name }) : msg("build.load.pass", { part: named, kg, droop: { mm: droop!.value } }),
    findings: findings.sort((a, b) => (b.used ?? 0) - (a.used ?? 0)),
    notes: [msg("build.load.note.estimate"), ...notes],
    numbers: [
      { label: msg("build.number.safeLoad"), value: msg("build.unit.kg", { n: safeKg }) },
      ...(droop ? [{ label: msg("build.number.droop"), value: msg("build.unit.length", { n: { mm: droop.value } }) }] : []),
    ],
    worst, target, safeKg,
  };
}

function beam(design: Design, target: ResolvedPart, stock: Stock, named: Msg): LoadReport {
  const { kg, where, held, staysOn, margin, droop: limit } = design.tests.load;
  const [step, ...rest] = target.steps;
  const full = compose(target.pose, step.pose);
  const down = applyRotation(invert(full).r, [0, 0, -1]);
  const sideways = Math.abs(down[1]) > 0.999;
  if (Math.abs(down[2]) < 0.999 && !sideways) return { ...unknown("build.load.tilted", { part: named }, target.id), target };
  const thick = step.kind === "plate" ? step.v.thick : step.v.height;
  const b: Beam = { length: step.v.length, width: sideways ? thick : step.v.width, height: sideways ? step.v.width : thick, round: step.options.shape === "round" };
  if (b.length < MIN_SLENDER * b.height) return { ...unknown("build.load.stubby", { part: named, times: MIN_SLENDER }, target.id), target };

  const pull = axisOf(step.pose, "x");
  const hold = holdAlong(stock, target.part, pull, staysOn);
  const across = stock.family === "wood" && hold.weak;
  const stiffness = stock.grade.stiffnessGPa === null ? null
    : stock.grade.stiffnessGPa * 1000 * (across ? stock.grade.stiffAcross ?? 1 : 1) * (staysOn ? LASTING_STIFFNESS[stock.family] : 1);
  const force = kg * GRAVITY;
  const area = b.round ? (Math.PI / 4) * b.width * b.height : b.width * b.height;
  const own = ((stock.density ?? 0) * area * b.length * GRAVITY) / 1e6;
  const tip = where === "tip" ? force : 0;
  const spread = (where === "spread" ? force : 0) + own;
  const bending = bend(b, stiffness ?? 1, held, tip, spread);
  const ownBending = bend(b, stiffness ?? 1, held, 0, own);
  const section = secondMoment(b) / (b.height / 2);
  const local = (x: number): Vec => worldOf(target, step, [x, 0, thick]);

  const checks: LoadCheck[] = [];
  const add = (id: LoadCheck["id"], stress: number, place: Vec) =>
    checks.push({ id, value: stress, limit: hold.mpa, used: (stress * margin) / hold.mpa, weak: hold.weak, place });
  add(held === "one" ? "root" : "middle", bending.moment / section, local(bending.at));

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
    const net = section * (1 - extra.v.across / b.width);
    add("hole", (HOLE_FACTOR * bending.momentAt(Math.max(-b.length / 2, held === "one" ? x - r : x))) / net, local(x));
  }
  if (stiffness !== null) {
    checks.push({ id: "droop", value: bending.droop, limit: b.length / limit, used: bending.droop / (b.length / limit), weak: false, place: local(held === "one" ? b.length / 2 : 0) });
  }
  const worst = checks.reduce((p, q) => (q.used > p.used ? q : p));
  const share = worst.id === "droop" ? ownBending.droop / bending.droop : ownBending.moment / bending.moment;
  const notes = held === "both" ? [msg("build.load.note.rests")] : [msg("build.load.note.fixed")];
  if (b.width > b.length) notes.push(msg("build.load.note.wide"));
  return finish(design, target, stock, named, checks, notes, worst.used * share);
}

function bracket(design: Design, target: ResolvedPart, stock: Stock, named: Msg): LoadReport {
  const { kg, where, staysOn, margin, droop: limit } = design.tests.load;
  const [step, ...rest] = target.steps;
  if (rest.length) return { ...unknown("build.load.otherShape", { part: named }, target.id), target };
  const down = applyRotation(invert(compose(target.pose, step.pose)).r, [0, 0, -1]);
  // The arm carries weight on its inner face, so the back rises above it.
  if (down[2] > -0.999) return { ...unknown("build.load.bracketUp", { part: named }, target.id), target };
  const { arm, height, width, thick: t, corner, screw } = step.v;
  const reach = arm - t;
  if (reach < MIN_SLENDER * t) return { ...unknown("build.load.stubby", { part: named, times: MIN_SLENDER }, target.id), target };

  const armHold = holdAlong(stock, target.part, axisOf(step.pose, "x"), staysOn);
  const backHold = holdAlong(stock, target.part, axisOf(step.pose, "z"), staysOn);
  const hold = backHold.mpa < armHold.mpa ? backHold : armHold;
  const force = kg * GRAVITY;
  const own = ((stock.density ?? 0) * reach * width * t * GRAVITY) / 1e6;
  const moment = (where === "tip" ? force * reach : (force * reach) / 2) + (own * reach) / 2;
  const section = (width * t * t) / 6;
  const raise = stock.family === "metal" ? 1 : cornerFactor(corner, t);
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
    const EI = stock.grade.stiffnessGPa * 1000 * weakBend * (staysOn ? LASTING_STIFFNESS[stock.family] : 1) * ((width * t ** 3) / 12);
    const free = screw > 0 ? screwHeights(step.v)[0] - t : 0;
    const tipDrop = where === "tip" ? (force * reach ** 3) / 3 : (force * reach ** 3) / 8;
    const droop = (tipDrop + (own * reach ** 3) / 8 + (moment * free * reach) / 3) / EI;
    checks.push({ id: "droop", value: droop, limit: arm / limit, used: droop / (arm / limit), weak: false, place: at([arm, 0, t]) });
  }
  const worst = checks.reduce((p, q) => (q.used > p.used ? q : p));
  const share = worst.id === "droop" ? 0 : (own * reach) / 2 / moment;
  return finish(design, target, stock, named, checks, [msg("build.load.note.screws")], worst.used * share);
}
