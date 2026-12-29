import { makingsOf, stockOf } from "./mixes";
import { applyPose, nozzleEntry, SAME_MM, type Resolved, type ResolvedPart, type ResolvedStep } from "./resolve";
import { axisOf } from "./strength";
import { msg, type Design, type Finding, type TestReport, type Vec } from "./types";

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
    default: return [];
  }
}

/** Rough outside size of a step, before turning. */
export function reach(step: ResolvedStep): Vec {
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
    default: return [0, 0, 0];
  }
}

/** Outside size of everything added to a part, along the part's own x, y and z. */
function wholeSize(adds: readonly ResolvedStep[]): Vec {
  const low: Vec = [Infinity, Infinity, Infinity];
  const high: Vec = [-Infinity, -Infinity, -Infinity];
  for (const step of adds) {
    const size = reach(step);
    // Closures hang below their zero, and a bracket starts at its back. Everything else is centred and stands on zero.
    const down = step.v.plug ?? step.v.lip ?? 0;
    const from: Vec = [step.kind === "bracket" ? 0 : -size[0] / 2, -size[1] / 2, -down];
    for (let corner = 0; corner < 8; corner += 1) {
      const p = applyPose(step.pose, from.map((n, i) => n + ((corner >> i) & 1) * size[i]) as Vec);
      p.forEach((n, i) => {
        low[i] = Math.min(low[i], n);
        high[i] = Math.max(high[i], n);
      });
    }
  }
  return high.map((n, i) => n - low[i]) as Vec;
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
  for (const step of adds) {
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
    if (step.kind === "tank" && part.making !== "printed") say("fail", "closed");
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
      if (step.kind === "tank") say("warn", "trapped");
      if (step.kind === "nozzle") {
        if (step.v.hole < 0.4 - SAME_MM) say("fail", "nozzleHole", { size: { mm: step.v.hole }, least: { mm: 0.4 } }, { step: step.id, key: "hole", mm: 0.4 });
        else if (step.v.hole < SMALL_PRINTED_HOLE - SAME_MM) say("warn", "closesUp", { size: { mm: step.v.hole } });
      }
    } else if (step.kind === "nozzle" && step.v.hole < 0.3 - SAME_MM) say("warn", "tinyDrill", { size: { mm: step.v.hole } });
    if (step.kind === "nozzle" && nozzleEntry(step.v) < step.v.hole) say("fail", "broken");
  }
  for (const step of target.steps) {
    if (step.kind !== "hole") continue;
    if (part.making === "printed" && step.v.across < SMALL_PRINTED_HOLE - SAME_MM) say("warn", "closesUp", { size: { mm: step.v.across } });
    if (part.making === "cut") {
      // How deep the drill really goes is limited by the part, not by the length typed for the hole.
      const along = axisOf(step.pose, step.options.along as "x" | "y" | "z");
      const body = Math.max(...adds.map((add) => reach(add).reduce((sum, n, i) => sum + n * Math.abs(along[i]), 0)));
      if (Math.min(step.v.depth, body) / step.v.across > DEEP) say("warn", "deep", { times: DEEP });
    }
  }
  if (part.making === "printed") {
    const size = wholeSize(adds);
    const order: [number, number, number] = part.up === "x" ? [1, 2, 0] : part.up === "y" ? [0, 2, 1] : [0, 1, 2];
    const [a, b, tall] = order.map((i) => size[i]);
    const fits = tall <= PRINTER[2] + SAME_MM && Math.min(a, b) <= PRINTER[1] + SAME_MM && Math.max(a, b) <= PRINTER[0] + SAME_MM;
    if (!fits) say("fail", "tooBig", { x: { mm: PRINTER[0] }, y: { mm: PRINTER[1] }, z: { mm: PRINTER[2] } });
    if (part.up !== "z" && ["tube", "tank", "cap", "nozzle", "box"].includes(adds[0].kind)) say("warn", "supports");
    if (part.up === "z" && ["cap", "nozzle", "lid", "bracket"].includes(adds[0].kind)) say("warn", "overhang");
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
