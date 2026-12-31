import { attackOn, GLUE_TESTED, GLUES, type Attack } from "./materials";
import { fluidById, layerPercent, stockOf, type Fluid, type Stock } from "./mixes";
import { SAME_MM, type Resolved, type ResolvedPart } from "./resolve";
import { between, givesWay } from "./tried";
import { axisOf, holdAcrossPlane, holdAlong } from "./strength";
import { msg, type Design, type Finding, type Msg, type TestReport, type Vec } from "./types";
import { findVessel, type Vessel } from "./vessel";

const FLAT_END = (3 * (3 + 0.3)) / 8; // round plate resting on its rim, evenly pressed: Roark's 3(3+v)/8
const SMALL_HOLE = 2.5; // a small round hole in a pressed cylinder
const GLUE_LASTING = 0.25; // app estimate
/** Below this many layers of thread or glue, the simple share-out of force is not believable. */
const MIN_GRIP_MM = 2;
/** How much a stretched plastic thins. Between the published 0.35 and 0.4. */
const THINNING = 0.38;
/** Threads or glue pull on the inside face of the wall, not its middle. That bends the wall: at most 3 times the plain pull, on top of it. */
const OFF_CENTRE = 4;

export interface PressureCheck {
  /** "face" is the flat end of a solid piston. */
  id: "wall" | "wall-split" | "axial-split" | "joint" | "floor" | "face" | "flat" | "dome" | "closure" | "plug" | "glue" | "thread" | "port";
  /** Stress in MPa for each MPa inside. */
  per: number;
  holds: number;
  weak: boolean;
  part: ResolvedPart;
  place: Vec;
}

export interface PressureReport extends TestReport {
  /** Most pressure that keeps the chosen margin, bar. Null when the test cannot say. */
  safeBar: number | null;
  worst?: PressureCheck;
  vessel?: Vessel;
}

export const unknown = (key: string, vars?: Msg["vars"], part?: string): TestReport => ({
  verdict: "unknown", blame: "limit", headline: msg(key, vars), findings: [{ id: key, level: "unknown", text: msg(key, vars), part }], notes: [], numbers: [],
});

/** Reasons no strength formula applies to this part, whatever its shape. */
export function cannotJudge(stock: Stock | null, target: ResolvedPart, lasting: boolean): Msg | null {
  const part = msg("build.plainText", { text: target.part.name });
  if (!stock) return msg("build.cannot.material", { part });
  if (target.part.making === "printed" && target.part.hollowInfill) return msg("build.cannot.hollow", { part });
  if (stock.family === "rubbery") return msg("build.cannot.stretchy", { part, material: stock.name });
  if (lasting && stock.longTerm === null) return msg("build.cannot.lasting", { material: stock.name });
  return null;
}

/** Lamé's thick-wall formulas, for 1 MPa inside. */
export const wallPull = (inner: number, outer: number): number => (outer ** 2 + inner ** 2) / (outer ** 2 - inner ** 2);
export const wallShear = (inner: number, outer: number): number => (2 * outer ** 2) / (outer ** 2 - inner ** 2);
export const endPull = (inner: number, outer: number): number => inner ** 2 / (outer ** 2 - inner ** 2);
export const ballPull = (inner: number, outer: number): number => (1.5 * outer ** 3) / (outer ** 3 - inner ** 3);
export const flatEnd = (inner: number, thick: number): number => FLAT_END * (inner / thick) ** 2;

/**
 * Where a wall meets a flat end, the pressure bends both. This is the pull along the wall on its inside face, for 1 MPa inside:
 * a thin tube and a round plate (Timoshenko), made to move and tilt together where they meet.
 * Against a finite-element model of 14 sizes it came out between 7 % under and 35 % over.
 * `backed`: something round the wall keeps it from swelling, as the tube does for a plug.
 */
export function jointPull(inner: number, wall: number, end: number, backed = false): number {
  const nu = THINNING;
  const a = inner + wall / 2;
  const bendWall = wall ** 3 / (12 * (1 - nu ** 2));
  const bendEnd = end ** 3 / (12 * (1 - nu ** 2));
  const b = (3 * (1 - nu ** 2)) ** 0.25 / Math.sqrt(a * wall);
  const swell = backed ? 0 : (a / wall) * (inner - (nu * inner ** 2) / (2 * a));
  const tilt = a / (bendEnd * (1 + nu));
  // Two unknowns: the bending moment m and the sideways force q the end puts on each mm of the wall's edge.
  const same = [1 / (2 * b * b * bendWall) - (end / 2) * tilt, 1 / (2 * b ** 3 * bendWall) + (a * (1 - nu)) / end + (end ** 2 / 4) * tilt];
  const turn = [1 / (b * bendWall) + tilt, 1 / (2 * b * b * bendWall) - (end / 2) * tilt];
  const right = [-swell - (end / 2) * tilt * (a ** 2 / 8), tilt * (a ** 2 / 8)];
  const m = (right[0] * turn[1] - same[1] * right[1]) / (same[0] * turn[1] - same[1] * turn[0]);
  return endPull(inner, inner + wall) + Math.max(0, (6 * m) / wall ** 2);
}

function checksFor(vessel: Vessel, stocks: Map<string, Stock>, lasting: boolean): PressureCheck[] {
  const { body, step, inner, outer } = vessel;
  const stock = stocks.get(body.id)!;
  const axis = axisOf(step.pose, "z");
  const around = holdAcrossPlane(stock, body.part, axis, lasting);
  const lengthwise = holdAlong(stock, body.part, axis, lasting);
  const strong = stock.grade.along * (lasting ? stock.longTerm! : 1);
  const out: PressureCheck[] = [];
  const add = (id: PressureCheck["id"], per: number, holds: number, weak: boolean, part = body, place = vessel.wallPlace) => out.push({ id, per, holds, weak, part, place });

  const ball = step.kind === "tank" && step.options.ends === "domed";
  add("wall", wallShear(inner, outer), strong, false);
  if (around.weak) add("wall-split", wallPull(inner, outer), around.mpa, true);
  if (lengthwise.weak) add("axial-split", endPull(inner, outer), lengthwise.mpa, true);
  for (const port of vessel.ports) add("port", SMALL_HOLE * wallPull(inner, outer), around.mpa, around.weak, body, port.place);
  // Metal gives a little at such a corner before it breaks, which is why pressure-vessel codes allow it there. Plastic may simply crack.
  const cracks = stock.family === "plastic";
  for (const end of vessel.ends) {
    if (end.kind === "piston") {
      const own = stocks.get(end.part.id)!;
      // The face is a round plate held at its rim: by the wall of a cup, or all the way out for a solid bar, whose whole length is its thickness.
      const { radius, wall, facing, solid } = end.plate!;
      const [plate, pull] = [holdAcrossPlane(own, end.part.part, facing, lasting), holdAlong(own, end.part.part, facing, lasting)];
      add(solid ? "face" : "floor", flatEnd(radius, end.thick), plate.mpa, plate.weak, end.part, end.place);
      if (own.family === "plastic" && !solid) add("joint", jointPull(radius, wall, end.thick), pull.mpa, pull.weak, end.part, end.rim);
      continue;
    }
    if (cracks && end.kind !== "dome") {
      const held = end.kind === "closure" && end.join!.kind !== "one-piece";
      add("joint", held ? OFF_CENTRE * endPull(inner, outer) : jointPull(inner, outer - inner, end.thick), lengthwise.mpa, lengthwise.weak, body, end.rim);
    }
    if (end.kind === "dome") {
      const weakest = stock.grade.across * (lasting ? stock.longTerm! : 1);
      if (ball) add("dome", ballPull(inner, outer), Math.min(strong, weakest), weakest < strong, body, end.place);
      continue;
    }
    const own = stocks.get(end.part.id)!;
    const facing = end.kind === "closure" ? axisOf(end.step.pose, "z") : axis;
    const plate = holdAcrossPlane(own, end.part.part, facing, lasting);
    add(end.kind, flatEnd(inner, end.thick) * (end.step.kind === "nozzle" ? 2 : 1), plate.mpa, plate.weak, end.part, end.place);
    if (end.kind !== "closure") continue;
    const { fits, plug, wall } = end.step.v;
    if (end.join!.kind !== "one-piece") {
      // The threads or the glue hold the plug's own wall, so that wall carries the whole push on the end.
      const bore = fits / 2 - wall;
      const pull = holdAlong(own, end.part.part, facing, lasting);
      add("plug", own.family === "plastic" ? jointPull(bore, wall, end.thick, true) : endPull(bore, fits / 2), pull.mpa, pull.weak, end.part, end.rim);
    }
    if (end.join!.kind === "glued") {
      const glue = GLUES[end.join!.glue] ?? GLUES.epoxy;
      const grip = Math.min(...[stock, own].map((s) => (s.family === "metal" ? glue.metal : glue.plastic)));
      add("glue", inner ** 2 / (fits * plug), grip * (lasting ? GLUE_LASTING : 1), false, end.part, end.place);
    } else if (end.join!.kind === "screwed") {
      // Half the thread is gap. Threads shear along the tube, which slides printed layers apart when they are stacked that way.
      const teeth = [holdAlong(stock, body.part, axis, lasting), holdAlong(own, end.part.part, facing, lasting)].sort((a, b) => a.mpa - b.mpa)[0];
      add("thread", inner ** 2 / (0.5 * fits * plug), 0.577 * teeth.mpa, teeth.weak, end.part, end.place);
    }
  }
  return out;
}

export function attackFindings(fluid: Fluid, targets: { part: ResolvedPart; stock: Stock }[]): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const { part, stock } of targets) {
    const key = part.part.material;
    if (seen.has(key)) continue;
    seen.add(key);
    const vars = { fluid: fluid.name, material: stock.name };
    const { worst, by, unknown: missing } = stock.known ? attackOn(stock.known, fluid.parts) : { worst: "ok" as Attack, by: [], unknown: ["?"] };
    if (worst === "bad") out.push({ id: "attack", level: "fail", text: msg("build.attack.bad", { ...vars, by: msg(`build.liquid.${by[0]}`) }), part: part.id });
    else if (missing.length) out.push({ id: "attack-unknown", level: "unknown", text: msg("build.attack.unknown", vars), part: part.id });
    else if (worst === "care") out.push({ id: "attack-care", level: "warn", text: msg("build.attack.care", { ...vars, by: msg(`build.liquid.${by[0]}`) }), part: part.id });
  }
  return out;
}

/** Why the liquid keeps a strong enough container from passing, or null when it does not. */
export const liquidDoubt = (attack: Finding[], staysOn: boolean): Finding | undefined =>
  attack.find((item) => item.level === "unknown") ?? (staysOn ? attack.find((item) => item.level === "warn") : undefined);

export function testPressure(design: Design, resolved: Resolved): PressureReport {
  const { bar, margin, staysOn, part: chosen } = design.tests.pressure;
  const found = findVessel(design, resolved, chosen);
  if ("problem" in found) {
    return { verdict: found.blame === "design" ? "fail" : "unknown", blame: found.blame, headline: found.problem.text, findings: [found.problem], notes: [], numbers: [], safeBar: null };
  }
  const { vessel } = found;
  const involved = [vessel.body, ...vessel.ends.filter((end) => end.part !== vessel.body).map((end) => end.part)];
  const stocks = new Map<string, Stock>();
  for (const target of involved) {
    const stock = stockOf(design, target.part, true);
    const why = cannotJudge(stock, target, staysOn);
    if (why) return { ...unknown(why.key, why.vars, target.id), safeBar: null, vessel };
    if (stock!.family === "wood") return { ...unknown("build.cannot.wood", { part: msg("build.plainText", { text: target.part.name }) }, target.id), safeBar: null, vessel };
    stocks.set(target.id, stock!);
  }
  for (const end of vessel.ends) {
    if (end.kind !== "closure") continue;
    if (end.join!.kind !== "one-piece" && end.step.v.plug < MIN_GRIP_MM - SAME_MM) return { ...unknown("build.cannot.shortGrip", { size: { mm: MIN_GRIP_MM } }, end.part.id), safeBar: null, vessel };
    if (end.join!.kind === "glued") {
      const untested = [vessel.body, end.part].find((target) => !GLUE_TESTED.has(target.part.material));
      if (untested) return { ...unknown("build.cannot.glue", { material: stocks.get(untested.id)!.name }, end.part.id), safeBar: null, vessel };
      if (vessel.inner * 2 - end.step.v.fits > 0.6) return { ...unknown("build.cannot.glueGap", { size: { mm: 0.3 } }, end.part.id), safeBar: null, vessel };
    }
  }

  const mpa = bar / 10;
  // A real one most likely gives way in a band around what the sums say. Nothing is called safe above the low end of that band, so a small safety
  // margin counts as at least what the band asks for. Each part has the band of its own material.
  const band = (check: { part: ResolvedPart }) => givesWay(stocks.get(check.part.id)!, check.part.part, false, staysOn);
  const checks = checksFor(vessel, stocks, staysOn).map((check) => { const needs = Math.max(margin, 1 / band(check)[0]); return { ...check, needs, used: (mpa * check.per * needs) / check.holds }; });
  const worst = checks.reduce((a, b) => (b.used > a.used ? b : a));
  const safeBar = Math.min(...checks.map((check) => check.holds / check.per / check.needs)) * 10;
  const byMargin = (Math.min(...checks.map((check) => check.holds / check.per)) / margin) * 10;
  const real = safeBar < byMargin * (1 - 1e-9);
  const passes = worst.used <= 1 + 1e-9;
  const findings: Finding[] = checks.map((check) => ({
    id: check.id,
    level: check.used > 1 + 1e-9 ? "fail" : "ok",
    text: msg(`build.pressure.check.${check.id}`, { part: msg("build.plainText", { text: check.part.part.name }), stress: mpa * check.per, holds: check.holds, spare: check.holds / (mpa * check.per) }),
    used: check.used, part: check.part.id, place: check.place,
  }));
  const fluid = fluidById(design, design.tests.spray.fluid);
  const attack: Finding[] = fluid ? attackFindings(fluid, involved.map((part) => ({ part, stock: stocks.get(part.id)! })))
    : [{ id: "fluid-gone", level: "unknown", text: msg("build.spray.noFluid") }];
  const ruined = attack.find((item) => item.level === "fail");
  const doubt = liquidDoubt(attack, staysOn);
  const verdict = !passes || ruined ? "fail" : doubt ? "unknown" : "pass";
  const printed = involved.some((target) => target.part.making === "printed");
  const notes: Msg[] = [msg("build.pressure.note.estimate")];
  if (worst.weak && !passes) notes.push(msg("build.pressure.note.layers", { percent: layerPercent(stocks.get(worst.part.id)!) }));
  if (real) notes.push(msg("build.pressure.note.realLimits", { safe: safeBar, holds: byMargin }));
  if (printed) notes.push(msg("build.pressure.note.seep"));
  if (vessel.nozzle) notes.push(msg("build.pressure.note.plugged"));
  if (vessel.ports.length) notes.push(msg("build.pressure.note.ports"));
  if (vessel.ends.some((end) => end.kind === "piston")) notes.push(msg("build.pressure.note.piston"));
  if (vessel.ends.some((end) => end.join?.kind === "screwed")) notes.push(msg("build.pressure.note.threads"));
  if (staysOn && [...stocks.values()].some((stock) => stock.longTermGuess)) notes.push(msg("build.note.lastingGuess"));
  if (involved.some((target) => target.part.making === "printed" && stocks.get(target.id)!.grade.acrossGuess)) notes.push(msg("build.note.layerGuess"));
  if (involved.some((target) => target.part.making === "moulded")) notes.push(msg("build.note.moulded"));
  if (margin < 4) notes.push(msg("build.pressure.note.lowMargin", { margin }));

  return {
    verdict,
    ...(verdict === "pass" ? {} : { blame: verdict === "fail" ? "design" as const : "limit" as const }),
    ...(verdict === "unknown" ? { strong: true } : {}),
    headline: !passes
      ? msg(`build.pressure.fail.${worst.id}`, { part: msg("build.plainText", { text: worst.part.part.name }), bar, safe: safeBar, limit: msg(`build.pressure.limit.${real ? "real" : "margin"}`, { holds: byMargin, safe: safeBar, bar }) })
      : ruined ? ruined.text : doubt ? msg("build.pressure.strongBut", { bar, why: doubt.text }) : msg("build.pressure.pass", { bar, spare: worst.needs / worst.used }),
    findings: [...findings.sort((a, b) => b.used! - a.used!), ...attack],
    notes,
    numbers: [
      { label: msg("build.number.safe"), value: msg("build.unit.bar", { n: safeBar }) },
      { label: msg("build.number.gives"), value: between((worst.holds / worst.per) * 10, band(worst), "bar") },
      { label: msg("build.number.holds"), value: msg("build.unit.ml", { n: vessel.volumeMl }) },
    ],
    safeBar, worst, vessel,
  };
}
