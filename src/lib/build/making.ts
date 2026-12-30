import { makingsOf, stockOf } from "./mixes";
import { STROKE, wide } from "./detail";
import { boxOfLoop, loopOf } from "./outline";
import { applyPose, compose, invert, nozzleEntry, SAME_MM, type Resolved, type ResolvedPart, type ResolvedStep } from "./resolve";
import { axisOf } from "./strength";
import { AXES, msg, type Design, type Finding, type TestReport, type Vec } from "./types";

/** A common home printer. An app assumption, shown with the result. */
export const PRINTER: Vec = [220, 220, 250];
const SMALL_PRINTED_HOLE = 2;
const PRINT_GAP = 0.2;
/** Common stock thicknesses, mm. */
const SHEETS: Record<string, number[]> = {
  wood: [3, 4, 6, 9, 12, 15, 18, 21, 24, 27, 30], metal: [0.5, 0.8, 1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50],
  plastic: [1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30], rubbery: [1, 2, 3, 5, 10],
};
const DEEP = 8;
/** Threads finer than this come out as mush on a common home printer. An app estimate. */
const FINE_THREAD = 1;
/** Below this, teeth of the usual 20° kind dig into the foot of the other gear. */
const FEW_TEETH = 17;

/** Every wall of a step: its name and thickness. */
export function wallsOf(step: ResolvedStep): { key: string; mm: number }[] {
  const { v } = step;
  switch (step.kind) {
    case "tube": return [{ key: "wall", mm: v.wall }, ...(v.floor > 0 ? [{ key: "floor", mm: v.floor }] : [])];
    case "tank": return [{ key: "wall", mm: v.wall }];
    case "cap": case "nozzle": return [{ key: "thick", mm: v.thick }, { key: "wall", mm: v.wall }];
    case "plate": case "bracket": return [{ key: "thick", mm: v.thick }];
    case "bar": return [v.width < v.height ? { key: "width", mm: v.width } : { key: "height", mm: v.height }];
    case "box": return [{ key: "wall", mm: v.wall }, { key: "floor", mm: v.floor }];
    case "lid": return [{ key: "thick", mm: v.thick }];
    case "ring": return [{ key: "wall", mm: (v.outside - v.inside) / 2 }];
    case "polygon": return [{ key: "height", mm: v.height }];
    case "donut": return [{ key: "thick", mm: v.thick }];
    case "drawn": return step.options.made === "pulled" ? [{ key: "height", mm: v.height }] : [];
    // The thinnest that a tooth gets is its tip, about three quarters of the tooth size.
    case "gear": return [{ key: "thick", mm: v.thick }, { key: "toothTip", mm: 0.75 * v.tooth }, ...(step.options.side === "in" ? [{ key: "rim", mm: v.rim }] : [])];
    case "spring": return [{ key: "wire", mm: v.wire }];
    case "text": return [{ key: "stroke", mm: STROKE[step.options.weight as keyof typeof STROKE] * v.tall }];
    default: return [];
  }
}

/** Rough outside size of a step, before turning. */
export function reach(step: ResolvedStep): Vec {
  const [low, high] = boundsOf(step);
  return high.map((n, i) => n - low[i]) as Vec;
}

/** Corners of the space a step takes, in its own coordinates. */
export function boundsOf(step: ResolvedStep): [Vec, Vec] {
  const { v, options } = step;
  if (step.kind === "drawn") {
    const loop = loopOf(step.outline ?? [], options.line === "smooth");
    const [low, high] = boxOfLoop(loop);
    if (options.made === "spun") {
      // Only part of the way round, it takes up less: its two ends count, and each side of the circle it passes.
      const sides = [0, v.round, 90, 180, 270].filter((angle) => angle <= v.round).map((angle) => (angle * Math.PI) / 180);
      const spots = v.round >= 360 ? [[-high[0], -high[0]], [high[0], high[0]]] : sides.flatMap((a) => [Math.max(0, low[0]), high[0]].map((r) => [r * Math.cos(a), r * Math.sin(a)]));
      const along = (i: number) => spots.map((spot) => spot[i]);
      return [[Math.min(...along(0)), Math.min(...along(1)), low[1]], [Math.max(...along(0)), Math.max(...along(1)), high[1]]];
    }
    const far = v.twist ? Math.max(...loop.map(([x, y]) => Math.hypot(x, y))) : 0;
    return far ? [[-far, -far, 0], [far, far, v.height]] : [[low[0], low[1], 0], [high[0], high[1], v.height]];
  }
  const size = sizeOf(step);
  // Closures hang below their zero, and a bracket starts at its back. Everything else is centred and stands on zero.
  const from: Vec = [step.kind === "bracket" ? 0 : -size[0] / 2, -size[1] / 2, step.kind === "text" && step.op === "cut" ? -v.deep : -(v.plug ?? v.lip ?? 0)];
  return [from, from.map((n, i) => n + size[i]) as Vec];
}

function sizeOf(step: ResolvedStep): Vec {
  const { v } = step;
  switch (step.kind) {
    case "tube": case "tank": return [v.outside, v.outside, v.length];
    case "cap": case "nozzle": return [v.flange, v.flange, v.thick + v.plug + (v.tip ?? 0)];
    case "bar": return [v.length, v.width, v.height];
    case "plate": return [v.length, v.width, v.thick];
    case "box": return [v.length, v.width, v.height];
    case "lid": return [v.length, v.width, v.thick + v.lip];
    case "bracket": return [v.arm, v.width, v.height];
    case "ring": return [v.outside, v.outside, v.height];
    case "ball": return [v.across, v.across, step.options.part === "half" ? v.across / 2 : v.across];
    case "cone": return [Math.max(v.across, v.top), Math.max(v.across, v.top), v.height];
    case "polygon": { const d = v.across / Math.cos(Math.PI / v.sides); return [d, d, v.height]; }
    case "donut": return [v.outside, v.outside, v.thick];
    case "thread": return [v.across, v.across, v.length];
    case "gear": { const d = step.options.side === "in" ? v.tooth * (v.teeth + 2.5) + 2 * v.rim : v.tooth * (v.teeth + 2); return [d, d, v.thick]; }
    case "spring": return [v.outside, v.outside, v.length];
    case "text": return [wide(step.text ?? "", v.tall), v.tall, v.deep];
    default: return [0, 0, 0];
  }
}

/** The space that everything added to a part takes, along the part's own x, y and z. */
function wholeBox(adds: readonly ResolvedStep[]): [Vec, Vec] {
  const low: Vec = [Infinity, Infinity, Infinity];
  const high: Vec = [-Infinity, -Infinity, -Infinity];
  for (const step of adds) {
    const ends = boundsOf(step);
    for (let corner = 0; corner < 8; corner += 1) {
      const p = applyPose(step.pose, [0, 1, 2].map((i) => ends[(corner >> i) & 1][i]) as Vec);
      p.forEach((n, i) => {
        low[i] = Math.min(low[i], n);
        high[i] = Math.max(high[i], n);
      });
    }
  }
  return [low, high];
}

/** A cut with a hollow shape leaves a loose plug behind, and the tank is as open as with a solid one. */
const SOLID = ["hole", "screwhole", "bar", "plate", "ball", "cone", "polygon", "tube", "ring", "box", "drawn"];
/** How wide the widest cut is that goes through the wall of a tank to the room inside, mm. 0 when it is closed all round. */
function openingOf(steps: readonly ResolvedStep[], tank: ResolvedStep): number {
  const { outside, wall, length } = tank.v;
  /** How far a spot lies inside the tank's outer skin, mm. */
  const under = (p: Vec): number => {
    const [r, far] = [Math.hypot(p[0], p[1]), Math.min(p[2], length - p[2])];
    return tank.options.ends === "flat" ? Math.min(outside / 2 - r, far) : outside / 2 - Math.hypot(r, Math.max(0, outside / 2 - far));
  };
  let most = 0;
  for (const cut of steps.slice(steps.indexOf(tank) + 1)) {
    if (cut.op !== "cut" || !SOLID.includes(cut.kind)) continue;
    const drilled = cut.kind === "hole" || cut.kind === "screwhole";
    const lies = AXES.indexOf(cut.options.along as "x" | "y" | "z");
    const [low, high] = drilled ? [0, 1].map((end) => AXES.map((_, i) => (i === lies ? cut.v.depth * (cut.kind === "hole" ? end - 0.5 : end - 1) : 0)) as Vec) : boundsOf(cut);
    const middle = low.map((n, i) => (n + high[i]) / 2) as Vec;
    const from = compose(invert(tank.pose), cut.pose);
    // From end to end along its middle: once in the room and once in the open, it has gone through the wall.
    const through = (drilled ? [lies] : [0, 1, 2]).some((i) => {
      const deep = Array.from({ length: 201 }, (_, n) => under(applyPose(from, middle.map((at, k) => (k === i ? low[i] + ((high[i] - low[i]) * n) / 200 : at)) as Vec)));
      return Math.max(...deep) > wall + SAME_MM && Math.min(...deep) < SAME_MM;
    });
    if (through) most = Math.max(most, drilled ? cut.v.across : reach(cut).sort((a, b) => a - b)[1]);
  }
  return most;
}

function checkPart(design: Design, target: ResolvedPart): Finding[] {
  const out: Finding[] = [];
  const { part } = target;
  const named = msg("build.plainText", { text: part.name });
  const say = (level: Finding["level"], key: string, vars: Parameters<typeof msg>[1] = {}, lever?: Finding["lever"]) =>
    out.push({ id: key, level, text: msg(`build.make.${key}`, { part: named, ...vars }), part: target.id, ...(lever ? { lever } : {}) });
  const stock = stockOf(design, part);
  if (!stock) {
    say("fail", makingsOf(part.material).length ? "wrongWay" : "noMaterial");
    return out;
  }
  if (target.placeError || Object.keys(target.errors).length || !target.steps.length) {
    say("fail", "broken");
    return out;
  }
  const { grade } = stock;
  const adds = target.steps.filter((step) => step.op === "add");
  // Copies are as easy or hard to make as the first one, so it is said once.
  const once = target.steps.filter((step, i) => target.steps.findIndex((other) => other.id === step.id) === i);
  for (const step of once.filter((item) => item.op === "add")) {
    if (step.kind === "part") say("unknown", "joined");
    const walls = wallsOf(step);
    for (const wall of walls) {
      if (wall.mm < grade.minWall - SAME_MM) say("fail", "thin", { what: msg(`build.size.${wall.key}`), size: { mm: wall.mm }, least: { mm: grade.minWall } }, step.v[wall.key] === undefined ? undefined : { step: step.id, key: wall.key, mm: Math.ceil(grade.minWall * 100) / 100 });
    }
    if (part.making === "moulded") {
      const thickest = Math.max(...walls.map((wall) => wall.mm));
      const thinnest = Math.min(...walls.map((wall) => wall.mm));
      if (walls.length && grade.maxWall && thickest > grade.maxWall + SAME_MM) say("warn", "thick", { size: { mm: thickest }, most: { mm: grade.maxWall } });
      if (walls.length > 1 && thickest > thinnest * 1.5) say("warn", "uneven", { thick: { mm: thickest }, thin: { mm: thinnest } });
      if (step.kind === "bracket" && step.v.corner < step.v.thick / 2 - SAME_MM) say("warn", "sharpMould", { size: { mm: step.v.thick / 2 } }, { step: step.id, key: "corner", mm: step.v.thick / 2 });
    }
    if (step.kind === "tank") {
      const [open, room] = [openingOf(target.steps, step), step.v.outside - 2 * step.v.wall];
      const way = part.making === "printed" ? { level: "warn" as const, shut: "trapped", narrow: "narrowOut" } : { level: "fail" as const, shut: "closed", narrow: "narrowIn" };
      // What another part cuts away is not followed here, so nothing is said about it either way.
      const unseen = target.steps.slice(target.steps.indexOf(step) + 1).some((cut) => cut.op === "cut" && cut.kind === "part");
      if (!open && !unseen) say(way.level, way.shut);
      else if (open < room - SAME_MM) say(way.level, way.narrow, { size: { mm: open }, room: { mm: room } });
    }
    if (part.making === "cut") {
      if (step.kind === "plate" || step.kind === "lid") {
        const sizes = SHEETS[stock.family];
        const wanted = step.v.thick;
        const near = sizes.reduce((a, b) => (Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a));
        if (Math.abs(near - wanted) > 0.02) say("warn", "sheet", { size: { mm: wanted }, near: { mm: near } }, { step: step.id, key: "thick", mm: near });
      }
      if (step.kind === "box") say("warn", "squareCorners");
      if (step.kind === "bracket" && step.v.corner < 0.5 - SAME_MM) say("warn", "sharpCut", {}, { step: step.id, key: "corner", mm: 3 });
      if (step.kind === "tube" && (step.v.length - step.v.floor) / (step.v.outside - 2 * step.v.wall) > DEEP) say("warn", "deep", { times: DEEP });
      if (stock.family === "wood" && step.kind !== "bar" && step.kind !== "plate" && step.kind !== "ring") say("warn", "woodShape");
    }
    if (part.making === "printed") {
      if (step.kind === "nozzle") {
        if (step.v.hole < 0.4 - SAME_MM) say("fail", "nozzleHole", { size: { mm: step.v.hole }, least: { mm: 0.4 } }, { step: step.id, key: "hole", mm: 0.4 });
        else if (step.v.hole < SMALL_PRINTED_HOLE - SAME_MM) say("warn", "closesUp", { size: { mm: step.v.hole } });
      }
    } else if (step.kind === "nozzle" && step.v.hole < 0.3 - SAME_MM) say("warn", "tinyDrill", { size: { mm: step.v.hole } });
    if (step.kind === "nozzle" && nozzleEntry(step.v) < step.v.hole) say("fail", "broken");
  }
  for (const step of once) {
    if (step.kind === "thread" && part.making === "printed" && step.v.pitch < FINE_THREAD - SAME_MM) say("warn", "fineThread", { size: { mm: step.v.pitch }, least: { mm: FINE_THREAD } });
    if (step.kind === "gear" && step.v.teeth < FEW_TEETH && step.options.side === "out") say("warn", "fewTeeth", { n: step.v.teeth, least: FEW_TEETH });
    if (step.kind === "text" && step.op === "cut" && part.making === "printed" && STROKE[step.options.weight as keyof typeof STROKE] * step.v.tall < 0.4 - SAME_MM) say("warn", "thinLetters", { size: { mm: STROKE[step.options.weight as keyof typeof STROKE] * step.v.tall }, least: { mm: 0.4 } });
    if (step.kind !== "hole" && step.kind !== "screwhole") continue;
    if (part.making === "printed" && step.v.across < SMALL_PRINTED_HOLE - SAME_MM) say("warn", "closesUp", { size: { mm: step.v.across } });
    if (part.making === "cut") {
      // How deep the drill really goes is limited by the part, not by the length typed for the hole.
      const along = axisOf(step.pose, step.options.along as "x" | "y" | "z");
      const body = Math.max(...adds.map((add) => reach(add).reduce((sum, n, i) => sum + n * Math.abs(along[i]), 0)));
      if (Math.min(step.v.depth, body) / step.v.across > DEEP) say("warn", "deep", { times: DEEP });
    }
  }
  if (part.making === "printed") {
    const [low, high] = wholeBox(adds);
    const size = high.map((n, i) => n - low[i]);
    const order: [number, number, number] = part.up === "x" ? [1, 2, 0] : part.up === "y" ? [0, 2, 1] : [0, 1, 2];
    const [a, b, tall] = order.map((i) => size[i]);
    const fits = tall <= PRINTER[2] + SAME_MM && Math.min(a, b) <= PRINTER[1] + SAME_MM && Math.max(a, b) <= PRINTER[0] + SAME_MM;
    if (!fits) say("fail", "tooBig", { x: { mm: PRINTER[0] }, y: { mm: PRINTER[1] }, z: { mm: PRINTER[2] } });
    if (part.up !== "z" && ["tube", "tank", "cap", "nozzle", "box", "thread", "gear", "spring", "polygon", "cone"].includes(adds[0].kind)) say("warn", "supports");
    if (part.up === "z" && ["cap", "nozzle", "lid", "bracket", "ball", "donut", "spring"].includes(adds[0].kind) && adds[0].options.part !== "half") say("warn", "overhang");
  }
  if (part.making === "moulded" && !out.some((item) => item.level === "fail")) say("warn", "draft");
  if (!out.length) say("ok", "fine", { how: msg(`build.making.${part.making}`) });
  return out;
}

export function testMaking(design: Design, resolved: Resolved): TestReport {
  const visible = resolved.parts.filter((part) => !part.part.hidden);
  if (!visible.length) {
    const text = msg("build.make.nothing");
    return { verdict: "unknown", blame: "limit", headline: text, findings: [{ id: "nothing", level: "unknown", text }], notes: [], numbers: [] };
  }
  const findings = visible.flatMap((part) => checkPart(design, part));
  for (const join of design.joins) {
    const closure = [join.a, join.b].map((id) => resolved.byId.get(id)).find((part) => part?.part.seat);
    const base = closure && resolved.byId.get(closure.part.seat!.on);
    if (!closure?.steps.length || !base?.steps.length || closure.part.making !== "printed" || base.steps[0].kind !== "tube" || join.kind === "one-piece") continue;
    const gap = (base.steps[0].v.outside - 2 * base.steps[0].v.wall - closure.steps[0].v.fits) / 2;
    if (gap >= 0 && gap < PRINT_GAP / 2 - SAME_MM) findings.push({ id: "tight", level: "warn", part: closure.id, text: msg("build.make.tight", { part: msg("build.plainText", { text: closure.part.name }), gap: { mm: PRINT_GAP / 2 } }) });
  }
  const order = { fail: 0, unknown: 1, warn: 2, ok: 3 };
  findings.sort((a, b) => order[a.level] - order[b.level]);
  const bad = findings.find((item) => item.level === "fail");
  const unsure = findings.find((item) => item.level === "unknown");
  const warnings = findings.filter((item) => item.level === "warn").length;
  return {
    verdict: bad ? "fail" : unsure ? "unknown" : "pass",
    ...(bad ? { blame: "design" as const } : unsure ? { blame: "limit" as const } : {}),
    headline: bad?.text ?? unsure?.text ?? msg(warnings ? "build.make.passCare" : "build.make.pass"),
    findings,
    notes: visible.some((part) => part.part.making === "printed") ? [msg("build.make.note.printer", { x: { mm: PRINTER[0] }, y: { mm: PRINTER[1] }, z: { mm: PRINTER[2] } })] : [],
    numbers: [],
  };
}
