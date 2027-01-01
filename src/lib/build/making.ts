import { makingsOf, stockOf } from "./mixes";
import { flatsFor, STROKE, threadDepth, threadSag, wide } from "./detail";
import { boxOfLoop, loopOf } from "./outline";
import type { Lump, Rough, ShapeFacts } from "./real";
import { applyPose, applyRotation, compose, invert, nozzleEntry, SAME_MM, type Pose, type Resolved, type ResolvedPart, type ResolvedStep } from "./resolve";
import { axisOf } from "./strength";
import { AXES, msg, type Design, type Finding, type Msg, type TestReport, type Vec } from "./types";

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

/** The space a part takes as seen from somewhere else: the lowest and highest corner of everything added to it, along the directions of `from`. */
export function boxSeenFrom(part: ResolvedPart, from: Pose): [Vec, Vec] {
  const low: Vec = [Infinity, Infinity, Infinity];
  const high: Vec = [-Infinity, -Infinity, -Infinity];
  for (const step of part.steps) {
    if (step.op === "cut") continue;
    const ends = boundsOf(step);
    const seen = compose(invert(from), compose(part.pose, step.pose));
    for (let corner = 0; corner < 8; corner += 1) {
      applyPose(seen, [0, 1, 2].map((i) => ends[(corner >> i) & 1][i]) as Vec).forEach((n, i) => { low[i] = Math.min(low[i], n); high[i] = Math.max(high[i], n); });
    }
  }
  return [low, high];
}

/** A cut with a hollow shape that goes through the wall leaves a loose plug behind, and the tank is as open as with a solid one. */
const SOLID = ["hole", "screwhole", "bar", "plate", "ball", "cone", "polygon", "tube", "ring", "box", "drawn"];
/** Whether a cut of this kind is followed spot by spot: `spotsIn` then says where it really is, not only what space it takes. */
export const followsCut = (kind: string): boolean => SOLID.includes(kind);
/** Spots along a line from end to end. */
const alongLine = (from: Vec, to: Vec, steps: number): Vec[] => Array.from({ length: steps + 1 }, (_, n) => from.map((at, k) => at + ((to[k] - at) * n) / steps) as Vec);
/** How many spots go across a flat side, each way. */
const GRID = 24;

/**
 * Spots in a cut, in its own coordinates, in groups: from any spot of a group there is a way to any other that stays in the cut.
 * They lie along its middle from end to end and all over its skin: its rim, its corners and its flat sides.
 * So a cut that reaches somewhere only with its edge is seen there too.
 */
export function spotsIn(cut: ResolvedStep): Vec[][] {
  const { v, options } = cut;
  const drilled = cut.kind === "hole" || cut.kind === "screwhole";
  const lies = AXES.indexOf(options.along as "x" | "y" | "z");
  const [low, high] = drilled ? [0, 1].map((end) => AXES.map((_, i) => (i === lies ? v.depth * (cut.kind === "hole" ? end - 0.5 : end - 1) : 0)) as Vec) : boundsOf(cut);
  const middle = low.map((n, i) => (n + high[i]) / 2) as Vec;
  const put = (at: Vec, i: number, n: number): Vec => at.map((was, k) => (k === i ? n : was)) as Vec;
  const across = (i: number, at: Vec): Vec[] => alongLine(put(at, i, low[i]), put(at, i, high[i]), 200);
  /**
   * Round about its own direction `i`, between two heights. `from` and `to` are how far out it reaches at each, along the two other directions.
   * `flats` is how many corners it has on the way round. `full`: its flat ends are solid, not the mouth of a hollow.
   * `hole`: the share of its width that is empty in the middle, as in a ring. Then nothing in the middle is in the cut: only its wall is followed,
   * outside, inside and half way.
   */
  const round = (i: number, ends: [number, number], from: [number, number], to: [number, number], flats: number, full: boolean, turned = 0, hole = 0): Vec[] => {
    const rim = (end: number, wide: [number, number], n: number, part = 1): Vec => {
      const angle = (2 * Math.PI * (n + turned)) / flats;
      return middle.map((at, k) => (k === i ? ends[end] : at + part * (k === (i + 1) % 3 ? wide[0] * Math.cos(angle) : wide[1] * Math.sin(angle)))) as Vec;
    };
    const out = hole > 0 ? [] : alongLine(rim(0, from, 0, 0), rim(1, to, 0, 0), 200);
    // With few corners its sides are wide and flat, so those are followed too.
    const between = Math.max(1, Math.ceil(GRID / flats));
    const inwards = (spot: Vec, part: number): Vec => spot.map((at, k) => (k === i ? at : middle[k] + part * (at - middle[k]))) as Vec;
    for (let n = 0; n < flats; n += 1) for (let step = 0; step < between; step += 1) {
      const side = [0, 1].map((end) => { const [a, b] = [rim(end, end ? to : from, n), rim(end, end ? to : from, n + 1)]; return a.map((at, k) => at + ((b[k] - at) * step) / between) as Vec; });
      out.push(...alongLine(side[0], side[1], 20));
      if (hole > 0) for (const part of [hole, (1 + hole) / 2]) out.push(...alongLine(inwards(side[0], part), inwards(side[1], part), 20));
      else if (full) for (const part of [0.25, 0.5, 0.75]) out.push(...side.map((spot) => inwards(spot, part)));
    }
    return out;
  };
  const same = (r: number): [number, number] => [r, r];
  const whole = (i: number): [number, number] => [low[i], high[i]];
  /** Standing up, with its top and bottom edges softened: full width between them, and that much narrower at its two ends. */
  const softened = (r: number, less: number, flats: number, full: boolean, turned = 0, hole = 0): Vec[] =>
    [...round(2, [low[2] + v.edge, high[2] - v.edge], same(r), same(r), flats, false, turned, hole), ...round(2, whole(2), same(r - (v.edge > 0 ? less : 0)), same(r - (v.edge > 0 ? less : 0)), flats, full, turned, hole && Math.min(0.999, (hole * r + (v.edge > 0 ? less : 0)) / (r - (v.edge > 0 ? less : 0))))];
  switch (cut.kind) {
    case "hole": return [round(lies, whole(lies), same(v.across / 2), same(v.across / 2), flatsFor(v.across), true)];
    case "screwhole": {
      // The room for the head is wider than the hole: straight down, or narrowing as fast as it goes down.
      const sunk = options.sink === "round" ? v.headDeep : (v.head - v.across) / 2;
      return [[...round(lies, whole(lies), same(v.across / 2), same(v.across / 2), flatsFor(v.head), true),
        ...round(lies, [-sunk, 0], same(options.sink === "round" ? v.head / 2 : v.across / 2), same(v.head / 2), flatsFor(v.head), true)]];
    }
    case "tube": {
      // A tube takes away its wall and its floor, not what is inside it: one that goes round a tank without touching it opens nothing.
      const [r, flats, top] = [v.outside / 2, flatsFor(v.outside), Math.min(high[2], low[2] + Math.max(0, v.floor))];
      const hole = Math.max(0, 1 - (2 * v.wall) / v.outside);
      return [[...(v.floor > 0 ? round(2, [low[2], top], same(r), same(r), flats, true) : []), ...round(2, [top, high[2]], same(r), same(r), flats, false, 0, hole)]];
    }
    case "ring": return [softened(v.outside / 2, v.edge, flatsFor(v.outside), false, 0, Math.max(0, Math.min(0.999, v.inside / v.outside)))];
    case "cone": return [round(2, whole(2), same(v.across / 2), same(v.top / 2), flatsFor(Math.max(v.across, v.top)), true)];
    case "polygon": return [softened(v.across / 2 / Math.cos(Math.PI / v.sides), v.edge / Math.cos(Math.PI / v.sides), Math.round(v.sides), true, 0.5)];
    case "ball": {
      // A whole ball stands on its own zero. Half of one has its flat side there.
      const [r, half] = [v.across / 2, options.part === "half"];
      const skin: Vec[] = [[0, 0, half ? 0 : r]];
      for (let up = half ? 0 : -8; up <= 8; up += 1) for (let n = 0; n < 32; n += 1) for (const part of up ? [1] : half ? [0.25, 0.5, 0.75, 1] : [1]) {
        const [tilt, turn] = [(up * Math.PI) / 16, (n * Math.PI) / 16];
        skin.push([part * r * Math.cos(tilt) * Math.cos(turn), part * r * Math.cos(tilt) * Math.sin(turn), (half ? 0 : r) + r * Math.sin(tilt)]);
      }
      return [skin];
    }
    case "bar": case "plate": case "box": {
      if (cut.kind === "bar" && options.shape === "round") return [round(0, whole(0), [v.width / 2, v.height / 2], [v.width / 2, v.height / 2], flatsFor(Math.max(v.width, v.height)), true)];
      // Built as a block is: upright corners rounded, the other edges rounded or cut slanted. What that takes away from the plain block is left out.
      const [bevel, half] = [options.edges === "bevel", [(high[0] - low[0]) / 2, (high[1] - low[1]) / 2]];
      const corner = cut.kind === "bar" ? (bevel ? 0 : v.edge) : v.corners;
      const inside = (p: Vec): boolean => {
        const up = Math.min(p[2] - low[2], high[2] - p[2]);
        const inset = up >= v.edge ? 0 : bevel ? v.edge - up : v.edge - Math.sqrt(Math.max(0, v.edge ** 2 - (v.edge - up) ** 2));
        const r = Math.max(0, corner - inset);
        const [x, y] = [Math.abs(p[0] - middle[0]) - (half[0] - inset - r), Math.abs(p[1] - middle[1]) - (half[1] - inset - r)];
        // A box takes away its walls and its floor, not the room inside it.
        if (cut.kind === "box" && p[2] - low[2] > v.floor + 1e-9 && Math.abs(p[0] - middle[0]) < half[0] - v.wall - 1e-9 && Math.abs(p[1] - middle[1]) < half[1] - v.wall - 1e-9) return false;
        return up > -1e-9 && x <= r + 1e-9 && y <= r + 1e-9 && (x <= 0 || y <= 0 || Math.hypot(x, y) <= r + 1e-9);
      };
      const spots: Vec[] = [];
      // Through its middle, along every edge, and along the middle of every softened edge.
      const soft = (bevel ? 0.5 : 1 - Math.SQRT1_2) * v.edge;
      for (let i = 0; i < 3; i += 1) {
        const [a, b] = [(i + 1) % 3, (i + 2) % 3];
        spots.push(...across(i, middle));
        for (const one of new Set([low[a], low[a] + soft, high[a] - soft, high[a]])) for (const other of new Set([low[b], low[b] + soft, high[b] - soft, high[b]])) spots.push(...across(i, put(put(middle, a, one), b, other)));
        // All over each flat side. The top of a box is its opening, not a side.
        for (const end of cut.kind === "box" && i === 2 ? [low[i]] : [low[i], high[i]]) {
          for (let n = 0; n <= GRID; n += 1) for (let m = 0; m <= GRID; m += 1) spots.push(put(put(put(middle, i, end), a, low[a] + ((high[a] - low[a]) * n) / GRID), b, low[b] + ((high[b] - low[b]) * m) / GRID));
        }
      }
      // Up each rounded corner, at three places round it.
      if (corner > 0) for (const [x, y] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) for (const angle of [Math.PI / 8, Math.PI / 4, (3 * Math.PI) / 8]) {
        spots.push(...across(2, [middle[0] + x * (half[0] - corner + corner * Math.cos(angle)), middle[1] + y * (half[1] - corner + corner * Math.sin(angle)), 0]));
      }
      return [spots.filter(inside)];
    }
    case "drawn": return [drawnSpots(cut)];
    default: return [0, 1, 2].map((i) => across(i, middle));
  }
}

/**
 * Spots in a drawn cut: all over its outline and all over what the outline holds, at many heights, or many angles when it is spun.
 * What a line holds is in one piece, so there is a way in the cut from any spot to any other.
 */
function drawnSpots(cut: ResolvedStep): Vec[] {
  const { v, options } = cut;
  const spun = options.made === "spun";
  const drawn = loopOf(cut.outline ?? [], options.line === "smooth");
  // Spun, nothing lies left of the line it turns about.
  const loop = spun ? drawn.map(([x, y]): [number, number] => [Math.max(0, x), y]) : drawn;
  if (loop.length < 3) return [];
  const [low, high] = boxOfLoop(loop);
  const size = Math.max(high[0] - low[0], high[1] - low[1], 1e-9);
  const far = (p: readonly number[], a: readonly number[], b: readonly number[]): number => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / Math.max(1e-18, dx * dx + dy * dy)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  const within = (p: readonly number[]): boolean => {
    let inside = false;
    for (let n = 0; n < loop.length; n += 1) {
      const [a, b] = [loop[n], loop[(n + 1) % loop.length]];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < a[0] + ((p[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) inside = !inside;
    }
    return inside;
  };
  // Softened edges make it narrower towards its two ends. Between them it is as wide as it was drawn.
  const edge = spun ? 0 : Math.max(0, v.edge ?? 0);
  const rim: [number, number][] = [];
  for (let n = 0; n < loop.length; n += 1) {
    const [a, b] = [loop[n], loop[(n + 1) % loop.length]];
    const parts = Math.max(1, Math.ceil((Math.hypot(b[0] - a[0], b[1] - a[1]) / size) * 100));
    for (let k = 0; k < parts; k += 1) rim.push([a[0] + ((b[0] - a[0]) * k) / parts, a[1] + ((b[1] - a[1]) * k) / parts]);
  }
  /** Spots that the outline holds, with how far each is from the line. */
  const held: { p: [number, number]; in: number }[] = [];
  for (let n = 0; n <= 2 * GRID; n += 1) for (let m = 0; m <= 2 * GRID; m += 1) {
    const p: [number, number] = [low[0] + ((high[0] - low[0]) * n) / (2 * GRID), low[1] + ((high[1] - low[1]) * m) / (2 * GRID)];
    if (within(p)) held.push({ p, in: Math.min(...loop.map((a, k) => far(p, a, loop[(k + 1) % loop.length]))) });
  }
  const out: Vec[] = [];
  if (spun) {
    const whole = v.round >= 360;
    const turns = Math.max(2, Math.ceil((Math.min(360, v.round) / 360) * 48));
    for (let n = 0; n <= turns - Number(whole); n += 1) {
      const angle = (Math.min(360, v.round) * Math.PI * n) / (180 * turns);
      for (const [r, up] of [...rim, ...held.map((spot) => spot.p)]) out.push([r * Math.cos(angle), r * Math.sin(angle), up]);
    }
    return out;
  }
  const HEIGHTS = 40;
  const bevel = options.edges === "bevel";
  const levels = new Set(Array.from({ length: HEIGHTS + 1 }, (_, n) => (v.height * n) / HEIGHTS));
  if (edge > 0) for (const up of [edge, v.height - edge]) if (up > 0 && up < v.height) levels.add(up);
  for (const up of levels) {
    const angle = ((v.twist ?? 0) * Math.PI * up) / (180 * Math.max(1e-9, v.height));
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const end = Math.min(up, v.height - up);
    const less = end >= edge - 1e-9 ? 0 : bevel ? edge - end : edge - Math.sqrt(Math.max(0, edge ** 2 - (edge - end) ** 2));
    for (const [x, y] of [...(less > 0 ? [] : rim), ...held.filter((spot) => spot.in > less + 1e-6).map((spot) => spot.p)]) out.push([x * cos - y * sin, x * sin + y * cos, up]);
  }
  return out;
}

/** Sixteen ways to step from a spot: a ridge between two edges is rarely straight along x or y. */
const AROUND = Array.from({ length: 16 }, (_, k): [number, number] => [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)]);

/**
 * How wide a drawn cut is for something round to go through it, mm, and where in its own drawing that is.
 * Pulled straight up: the widest circle its outline holds, less what softened edges take at its two ends; with a twist, the widest one
 * about the line it turns round. Spun: the widest round bar that goes through along the line it is spun about, from end to end; where it
 * does not reach that line all the way, the widest ball that fits in it. The space it takes says none of this: an L is not as wide as its two arms are long.
 *
 * `where` tells of a wall it is to go through, for any spot in the cut's own directions: 1 in the room behind it, 0 in the wall, -1 in the open.
 * Then only a straight bar counts that leads from the open into the room along the cut's own direction, and a spun cut is as wide as it is
 * inside the wall. Width 0: no such bar goes through, so how wide the way in is cannot be named from the drawing.
 */
export function drawnWay(cut: ResolvedStep, where?: (spot: Vec) => -1 | 0 | 1): { width: number; at: [number, number]; way: "bar" | "ball" } {
  const { v, options } = cut;
  const spun = options.made === "spun";
  const drawn = loopOf(cut.outline ?? [], options.line === "smooth");
  const loop = spun ? drawn.map(([x, y]): [number, number] => [Math.max(0, x), y]) : drawn;
  if (loop.length < 3) return { width: 0, at: [0, 0], way: "bar" };
  const [low, high] = boxOfLoop(loop);
  const within = (p: readonly number[]): boolean => {
    let inside = false;
    for (let n = 0; n < loop.length; n += 1) {
      const [a, b] = [loop[n], loop[(n + 1) % loop.length]];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < a[0] + ((p[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) inside = !inside;
    }
    return inside;
  };
  /** Whether a straight line along the cut's own direction, at this spot of a pulled drawing or along the line a spun one turns about, leads from the open into the room. */
  const leads = (x: number, y: number): boolean => {
    if (!where) return true;
    const [from, to] = spun ? [low[1], high[1]] : [0, v.height];
    let [inside, outside] = [false, false];
    for (let n = 0; n <= 32 && !(inside && outside); n += 1) {
      const side = where([x, y, from + ((to - from) * n) / 32]);
      if (side > 0) inside = true; else if (side < 0) outside = true;
    }
    return inside && outside;
  };
  // A bar must lead into the room with all of its width. Where the drawing stops leading there is found once: on a grid first,
  // then closely between each spot that does not lead and its neighbours that do.
  const GRID = 48;
  const stops: [number, number][] = [];
  if (where && !spun && !v.twist) {
    const spot = (n: number, m: number): [number, number] => [low[0] + ((high[0] - low[0]) * n) / GRID, low[1] + ((high[1] - low[1]) * m) / GRID];
    /** 0 outside the drawing, 1 leads into the room, 2 does not. */
    const kind = new Uint8Array((GRID + 1) ** 2);
    for (let n = 0; n <= GRID; n += 1) for (let m = 0; m <= GRID; m += 1) { const at = spot(n, m); if (within(at)) kind[n * (GRID + 1) + m] = leads(at[0], at[1]) ? 1 : 2; }
    for (let n = 0; n <= GRID; n += 1) for (let m = 0; m <= GRID; m += 1) {
      if (kind[n * (GRID + 1) + m] !== 2) continue;
      for (const [i, j] of [[n - 1, m], [n + 1, m], [n, m - 1], [n, m + 1]]) {
        if (i < 0 || j < 0 || i > GRID || j > GRID || kind[i * (GRID + 1) + j] !== 1) continue;
        let [bad, good] = [spot(n, m), spot(i, j)];
        for (let go = 0; go < 10; go += 1) { const mid: [number, number] = [(bad[0] + good[0]) / 2, (bad[1] + good[1]) / 2]; if (leads(mid[0], mid[1])) good = mid; else bad = mid; }
        stops.push(bad);
      }
    }
  }
  /** How far a spot the outline holds is from the line, and 0 outside it. Spun, the line it turns about is no edge: the shape goes on beyond it. */
  const room = (p: readonly number[]): number => {
    if (!within(p) || (!spun && !leads(p[0], p[1]))) return 0;
    let clear = edgeAway(p);
    for (const stop of stops) clear = Math.min(clear, Math.hypot(stop[0] - p[0], stop[1] - p[1]));
    return clear;
  };
  const edgeAway = (p: readonly number[]): number => {
    let least = Infinity;
    for (let n = 0; n < loop.length; n += 1) {
      const [a, b] = [loop[n], loop[(n + 1) % loop.length]];
      if (spun && a[0] < 1e-9 && b[0] < 1e-9) continue;
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / Math.max(1e-18, dx * dx + dy * dy)));
      least = Math.min(least, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
    }
    // Only part of the way round, its two flat ends are in the way as well.
    const turn = spun && v.round < 360 ? p[0] * (v.round < 180 ? Math.sin((v.round * Math.PI) / 360) : 1) : Infinity;
    return Math.min(least, turn);
  };
  /** The widest circle: the best spot of a grid, then ever smaller steps from it. */
  const widest = (): { r: number; at: [number, number] } => {
    let best: { r: number; at: [number, number] } = { r: 0, at: [0, 0] };
    const N = GRID;
    for (let n = 0; n <= N; n += 1) for (let m = 0; m <= N; m += 1) {
      const at: [number, number] = [low[0] + ((high[0] - low[0]) * n) / N, low[1] + ((high[1] - low[1]) * m) / N];
      const r = room(at);
      if (r > best.r) best = { r, at };
    }
    for (let step = Math.max(high[0] - low[0], high[1] - low[1]) / N; step > 1e-5 && best.r > 0; step /= 2) {
      for (let go = 0; go < 40; go += 1) {
        const near = AROUND.map(([x, y]): { r: number; at: [number, number] } => { const at: [number, number] = [best.at[0] + x * step, best.at[1] + y * step]; return { r: room(at), at }; })
          .reduce((a, b) => (b.r > a.r ? b : a));
        if (near.r <= best.r + 1e-12) break;
        best = near;
      }
    }
    return best;
  };
  if (!spun) {
    const edge = Math.max(0, v.edge ?? 0);
    // Twisted, only what is round about the line it turns on goes straight through.
    const best = v.twist ? { r: room([0, 0]), at: [0, 0] as [number, number] } : widest();
    return { width: Math.max(0, 2 * (best.r - edge)), at: best.at, way: "bar" };
  }
  // Along the line it is spun about: at each height, how far out it goes from that line without a gap. The narrowest height decides.
  if (v.round >= 360 && leads(0, 0)) {
    const ROWS = 200;
    const rows = Array.from({ length: ROWS }, (_, n) => low[1] + ((high[1] - low[1]) * (n + 0.5)) / ROWS);
    const runs = rows.filter((up) => !where || where([0, 0, up]) === 0).map((up) => {
      const cross = loop.flatMap((a, k) => { const b = loop[(k + 1) % loop.length]; return (a[1] > up) !== (b[1] > up) ? [a[0] + ((up - a[1]) * (b[0] - a[0])) / (b[1] - a[1])] : []; }).sort((x, y) => x - y);
      // It reaches the line where a spot right beside it is held by the outline. From there it goes as far as the outline next crosses this height.
      return within([Math.min(1e-6, high[0] / 1e6), up]) ? cross.find((x) => x > 1e-6) ?? 0 : 0;
    });
    const through = runs.length ? Math.min(...runs) : 0;
    if (through > 0) return { width: 2 * through, at: [0, (low[1] + high[1]) / 2], way: "bar" };
  }
  // Through a wall some other way than along its own line: the drawing alone does not say how wide.
  if (where) return { width: 0, at: [0, 0], way: "bar" };
  const best = widest();
  return { width: 2 * best.r, at: best.at, way: "ball" };
}

/** How far a spot lies inside the outer skin of a tank, mm, in the tank's own coordinates. */
const underSkin = (tank: ResolvedStep, p: Vec): number => {
  const { outside, length } = tank.v;
  const [r, far] = [Math.hypot(p[0], p[1]), Math.min(p[2], length - p[2])];
  return tank.options.ends === "flat" ? Math.min(outside / 2 - r, far) : outside / 2 - Math.hypot(r, Math.max(0, outside / 2 - far));
};

const measured = new Map<string, number>();

/** Where a spot of a cut lies for a tank, in the cut's own directions: 1 in the room, 0 in the wall, -1 in the open. */
export function sideOf(tank: ResolvedStep, cut: ResolvedStep): (spot: Vec) => -1 | 0 | 1 {
  const from = compose(invert(tank.pose), cut.pose);
  return (spot) => { const deep = underSkin(tank, applyPose(from, spot)); return deep > tank.v.wall + SAME_MM ? 1 : deep < SAME_MM ? -1 : 0; };
}

/**
 * How wide a cut is where it goes through the wall of a tank, mm. 0: it cannot be named.
 * A drilled hole and a thread are as wide as they are across. A drawn cut is measured on its drawing. A ring, a spring, letters, a gear and a bracket
 * are hollow or bent: the space they take says nothing of how wide a way they leave.
 */
function widthOf(tank: ResolvedStep, cut: ResolvedStep): number {
  if (cut.kind === "hole" || cut.kind === "screwhole" || cut.kind === "thread") return cut.v.across;
  if (cut.kind === "drawn") {
    // Measuring a drawing takes a while, and the test runs again at every change to the design: the same cut in the same tank is measured once.
    const key = JSON.stringify([cut.outline, cut.v, cut.options, tank.v, tank.options, compose(invert(tank.pose), cut.pose)]);
    let wide = measured.get(key);
    if (wide === undefined) {
      wide = drawnWay(cut, sideOf(tank, cut)).width;
      if (measured.size >= 40) measured.delete(measured.keys().next().value!);
      measured.set(key, wide);
    }
    return wide;
  }
  return SOLID.includes(cut.kind) ? reach(cut).sort((a, b) => a - b)[1] : 0;
}

/**
 * Whether the space a cut takes reaches both the room of a tank and the open. A cut lies inside that space, so one that does not reach both
 * cannot have gone through the wall, whatever its shape. One that does may have, or may not.
 */
function mayGoThrough(tank: ResolvedStep, cut: ResolvedStep): boolean {
  const [low, high] = boundsOf(cut);
  const from = compose(invert(tank.pose), cut.pose);
  const N = 24;
  // Depth under the skin changes by no more than the way gone, so a spot of the room is never further from a spot tried than this.
  const slack = Math.hypot(...high.map((n, i) => (n - low[i]) / N)) / 2;
  let [room, open] = [false, false];
  for (let a = 0; a <= N && !(room && open); a += 1) for (let b = 0; b <= N && !(room && open); b += 1) for (let c = 0; c <= N; c += 1) {
    const deep = underSkin(tank, applyPose(from, [low[0] + ((high[0] - low[0]) * a) / N, low[1] + ((high[1] - low[1]) * b) / N, low[2] + ((high[2] - low[2]) * c) / N]));
    if (deep > tank.v.wall + SAME_MM - slack) room = true;
    if (deep < SAME_MM + slack) open = true;
  }
  return room && open;
}

/**
 * Cuts in a tank that only the real shape can settle: of a kind not followed here, and reaching both the room and the open.
 * Another part that is cut away is always one of them: where it is and what it is like is not looked at here.
 */
export function unsureCuts(steps: readonly ResolvedStep[], tank: ResolvedStep): ResolvedStep[] {
  return steps.slice(steps.indexOf(tank) + 1).filter((cut) => cut.op === "cut" && !SOLID.includes(cut.kind) && (cut.kind === "part" || mayGoThrough(tank, cut)));
}

/**
 * How wide the widest cut is that goes through the wall of a tank to the room inside, mm. 0 when it is closed all round.
 * `opens` is what the real shape says of the cuts that are not followed here, by step: true where one goes through.
 * `unsure` are those it says nothing of. `unsized` is a cut that goes through, of a width that cannot be named.
 * `round`: one of the ways in is a drawing pulled up. Its width is that of the widest round bar that goes through it, and a slot lets a flat
 * thing through that is wider than that: whoever is told the width is told what it was measured for.
 */
function openingOf(steps: readonly ResolvedStep[], tank: ResolvedStep, opens?: Readonly<Record<string, boolean>>): { most: number; unsure: ResolvedStep[]; unsized?: ResolvedStep; round: boolean } {
  const { wall } = tank.v;
  let most = 0;
  let unsized: ResolvedStep | undefined;
  let round = false;
  for (const cut of steps.slice(steps.indexOf(tank) + 1)) {
    if (cut.op !== "cut" || !SOLID.includes(cut.kind)) continue;
    const from = compose(invert(tank.pose), cut.pose);
    // With one spot in the room and another in the open, and a way between them that stays in the cut, it has gone through the wall.
    const through = spotsIn(cut).some((spots) => {
      let [room, open] = [false, false];
      for (const spot of spots) {
        const deep = underSkin(tank, applyPose(from, spot));
        if (deep > wall + SAME_MM) room = true;
        else if (deep < SAME_MM) open = true;
        if (room && open) return true;
      }
      return false;
    });
    if (!through) continue;
    // A drawn cut that goes through sideways, or twists about a line outside itself, lets no straight bar through along its own line: how wide it is cannot be named.
    const wide = widthOf(tank, cut);
    if (wide > 0) most = Math.max(most, wide);
    else unsized ??= cut;
    if (wide > 0 && cut.kind === "drawn" && cut.options.made !== "spun") round = true;
  }
  const unsure: ResolvedStep[] = [];
  for (const cut of unsureCuts(steps, tank)) {
    const said = opens?.[cut.id];
    if (said === undefined) unsure.push(cut);
    else if (said) { const wide = widthOf(tank, cut); if (wide > 0) most = Math.max(most, wide); else unsized ??= cut; }
  }
  return { most, unsure, unsized, round };
}

/** A thread on or in a part, wherever it comes from: a step of its own, or the thread of another part that is joined on or cut out. */
interface Turns { step: ResolvedStep; pose: Pose; cut: boolean }

function threadsOf(target: ResolvedPart, all?: Resolved, seen: ReadonlySet<string> = new Set([target.id])): Turns[] {
  return target.steps.flatMap((step): Turns[] => {
    if (step.kind === "thread") return [{ step, pose: step.pose, cut: step.op === "cut" }];
    const other = step.kind === "part" && step.source && !seen.has(step.source) ? all?.byId.get(step.source) : undefined;
    if (!other) return [];
    // What another part adds is taken away where that part is cut out, so its outside thread leaves an inside one. Its own cuts leave nothing.
    return threadsOf(other, all, new Set([...seen, other.id])).filter((inner) => !inner.cut || step.op === "add")
      .map((inner) => ({ step: inner.step, pose: compose(step.pose, inner.pose), cut: inner.cut || step.op === "cut" }));
  });
}

/** Fewer whole turns of a thread than this in the material, and a screw is likely to strip it. A rule of thumb. */
const LEAST_TURNS = 3;

/**
 * Where on a part its finished shape is not read. Faces are not read for overhangs and corners in the room of a thread, whose turns are drawn
 * with few flat faces. Thin is no fault in the room of letters: their strokes are no walls. The turns of a thread are cut by a tap or a die,
 * printed, or moulded: they are judged by the size of the thread, and not as walls, as places a straight cutter must reach or as places a
 * mould holds on to. `all`: the whole design, for the threads of other parts that are joined on or cut out.
 */
export function roughOf(target: ResolvedPart, all?: Resolved): Rough | undefined {
  const inRooms = (kind: string) => {
    const rooms = target.steps.filter((step) => step.kind === kind).map((step) => ({ into: invert(step.pose), ends: boundsOf(step) }));
    return rooms.length ? (at: Vec) => rooms.some(({ into, ends: [low, high] }) => { const p = applyPose(into, at); return [0, 1, 2].every((k) => p[k] >= low[k] - 0.5 && p[k] <= high[k] + 0.5); }) : undefined;
  };
  const turns = threadsOf(target, all).map(({ step, pose, cut }) => {
    // The size the thread is drawn with: a cut one is wider by its play. The drawing has flat faces, whose middles lie a little inside.
    const top = (step.v.across + (step.op === "cut" ? step.v.play : 0)) / 2;
    const slack = 0.05 + top * threadSag(step.v);
    const deep = threadDepth(step.v, step.options.form);
    return { own: target.steps.includes(step), pose, cut, into: invert(pose), from: top - deep - slack, to: top + slack, length: step.v.length, top, deep, pitch: step.v.pitch };
  });
  const within = (at: Vec, list: typeof turns, least: boolean, more: number) => list.some(({ into, from, to, length }) => {
    const p = applyPose(into, at);
    const r = Math.hypot(p[0], p[1]);
    return (!least || r >= from) && r <= to + more && p[2] >= -0.5 && p[2] <= length + 0.5;
  });
  // The thread of another part is as coarsely drawn as one of the part's own.
  const [own, others] = [inRooms("thread"), turns.filter((item) => !item.own)];
  const faces = own || others.length ? (at: Vec) => Boolean(own?.(at)) || within(at, others, false, 0.5) : undefined;
  const walls = inRooms("text");
  const threads = turns.length ? (at: Vec) => within(at, turns, true, 0) : undefined;
  // Measured along a thread, from one of its turns: to the next turn, or to the face the thread starts or ends at. Across a thread, towards
  // the outside or through its core, is a wall like any other, and so is what lies past the end of the thread.
  const between = turns.length ? (start: Vec, end: Vec) => turns.some(({ into, from, to, length }) => {
    const [p, q] = [applyPose(into, start), applyPose(into, end)];
    const far = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    if (Math.abs(q[2] - p[2]) < 0.85 * far || Math.min(p[2], q[2]) < -0.02 || Math.max(p[2], q[2]) > length + 0.02) return false;
    const [a, b] = [Math.hypot(p[0], p[1]), Math.hypot(q[0], q[1])];
    const [on, near] = [(r: number) => r >= from && r <= to, (r: number) => r >= from - 0.6 * far && r <= to + 0.6 * far];
    return (on(a) && near(b)) || (on(b) && near(a));
  }) : undefined;
  // Which way a thread as a whole faces at one of its turns: straight across it, out of the part. Towards its middle line where it is cut
  // into the part, away from it where it stands on the part. The small faces it is drawn with lean every way and do not say this.
  const out = turns.length ? (at: Vec): Vec | null => {
    for (const { pose, cut, into, from, to, length } of turns) {
      const p = applyPose(into, at);
      const r = Math.hypot(p[0], p[1]);
      if (r < from || r > to || p[2] < -0.5 || p[2] > length + 0.5 || r < 1e-9) continue;
      const sign = cut ? -1 : 1;
      return applyRotation(pose.r, [(sign * p[0]) / r, (sign * p[1]) / r, 0]);
    }
    return null;
  } : undefined;
  // What the part has round each thread cut into it is asked of its finished shape.
  const cuts = turns.filter((item) => item.cut).map(({ pose, into, top, deep, length, pitch }) => ({ place: (at: Vec) => applyPose(pose, at), into: (at: Vec) => applyPose(into, at), top, deep, length, pitch }));
  return faces || walls || threads ? { ...(faces ? { faces } : {}), ...(walls ? { walls } : {}), ...(threads ? { threads, turns: between, out, ...(cuts.length ? { cuts } : {}) } : {}) } : undefined;
}

/** The step, added to the part, whose own room the middle of a piece lies in: the last such step, which is the one that put it there. */
function stepOf(target: ResolvedPart, lump: Lump): number {
  const mid = lump.low.map((n, i) => (n + lump.high[i]) / 2) as Vec;
  return target.steps.findLastIndex((step) => {
    if (step.op !== "add") return false;
    const [low, high] = boundsOf(step);
    const p = applyPose(invert(step.pose), mid);
    return [0, 1, 2].every((k) => p[k] >= low[k] - SAME_MM && p[k] <= high[k] + SAME_MM);
  });
}

/** Why a part is in pieces, as far as its steps say: a step that stands apart, letters that do not touch, or something that goes right through. */
function inPieces(target: ResolvedPart, named: Msg, pieces: readonly Lump[]): Finding {
  const loose = pieces[1];
  const [main, made] = [stepOf(target, pieces[0]), stepOf(target, loose)];
  const size = { x: { mm: loose.high[0] - loose.low[0] }, y: { mm: loose.high[1] - loose.low[1] }, z: { mm: loose.high[2] - loose.low[2] } };
  const letters = made >= 0 && target.steps[made].kind === "text";
  // A step stands apart when it never touched the rest. When the rooms of all the added steps hang together and the part has a cut, the cut
  // is what parted it: that the middle of an L-shaped main piece lies in no step's room, or in another's, does not make the step that was cut
  // through one that stands apart.
  const cutOff = (() => {
    if (made < 0 || made === main || !target.steps.some((step) => step.op === "cut")) return false;
    const rooms = target.steps.filter((step) => step.op === "add").map((step) => {
      const [low, high] = boundsOf(step);
      const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => applyPose(step.pose, [n & 1 ? high[0] : low[0], n & 2 ? high[1] : low[1], n & 4 ? high[2] : low[2]]));
      return [0, 1, 2].map((k) => [Math.min(...corners.map((p) => p[k])), Math.max(...corners.map((p) => p[k]))]);
    });
    const joined = new Set([0]);
    for (let grew = true; grew;) {
      grew = false;
      rooms.forEach((room, i) => {
        if (joined.has(i) || ![...joined].some((j) => [0, 1, 2].every((k) => Math.min(room[k][1], rooms[j][k][1]) - Math.max(room[k][0], rooms[j][k][0]) >= -SAME_MM))) return;
        joined.add(i);
        grew = true;
      });
    }
    return joined.size === rooms.length;
  })();
  // Letters alone on a part come out as loose letters, which can be what is wanted: a warning. Anything else in pieces is not one part.
  if (letters && made === main) return { id: "pieces", level: "warn", part: target.id, text: msg("build.make.pieces.letters", { part: named, n: pieces.length }) };
  const text = made >= 0 && made !== main && !cutOff
    ? msg("build.make.pieces.step", { part: named, n: pieces.length, what: msg(`build.kind.${target.steps[made].kind}`), step: made + 1 })
    : msg(target.steps.some((step) => step.op === "cut") ? "build.make.pieces.cut" : "build.make.pieces.apart", { part: named, n: pieces.length, ...size });
  return { id: "pieces", level: "fail", part: target.id, text };
}

/** Smaller than this, what hangs in the air prints as a short bridge, mm². */
const BRIDGE = 50;

function checkPart(design: Design, target: ResolvedPart, opens?: Readonly<Record<string, boolean>>, facts?: ShapeFacts): Finding[] {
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
  // What the finished shape says, when it was read for this way of making.
  const real = facts && facts.making === part.making ? facts : undefined;
  if (real && real.pieces.length > 1) {
    out.push(inPieces(target, named, real.pieces));
    if (out[0].level === "fail") return out;
  }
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
      const [{ most: open, unsure, unsized, round }, room] = [openingOf(target.steps, step, opens), step.v.outside - 2 * step.v.wall];
      const way = part.making === "printed" ? { level: "warn" as const, shut: "trapped", narrow: "narrowOut" } : { level: "fail" as const, shut: "closed", narrow: "narrowIn" };
      if (open < room - SAME_MM) {
        // What is not known here would stop a cut or moulded tank from being made. A printed one it would only make harder to clean out.
        const untold = part.making === "printed" ? "warn" : "unknown";
        // A cut that may or may not go through, and that could be the way in or a wider one: neither "closed" nor a width can be said.
        if (unsure.length) say(untold, "cutUnsure", { what: msg(`build.kind.${unsure[0].kind}`) });
        // A cut goes through, and how wide that way in is, is not known here: another part that is cut away, or a drawn cut that twists.
        else if (unsized) say(untold, "cutWidth", { what: msg(`build.kind.${unsized.kind}`) });
        else if (!open) say(way.level, way.shut);
        // The same finding in other words where a drawn cut is one of the ways in: its width is that of a round tool.
        else out.push({ id: way.narrow, level: way.level, text: msg(`build.make.${way.narrow}${round ? "Round" : ""}`, { part: named, size: { mm: open }, room: { mm: room } }), part: target.id });
      }
    }
    if (part.making === "cut") {
      if (step.kind === "plate" || step.kind === "lid") {
        const sizes = SHEETS[stock.family];
        const wanted = step.v.thick;
        const near = sizes.reduce((a, b) => (Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a));
        if (Math.abs(near - wanted) > 0.02) say("warn", "sheet", { size: { mm: wanted }, near: { mm: near } }, { step: step.id, key: "thick", mm: near });
      }
      if (step.kind === "box" && !real) say("warn", "squareCorners");
      if (step.kind === "spring") say("warn", "wound");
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
    const lies = real?.printed?.[AXES.indexOf(part.up)];
    if (lies) {
      // Measured on the shape as it lies: what looks down over empty space, and how much of it touches the bed at all.
      // Another way up that has neither trouble, by the same reading, is offered as a fix: the one with the widest foot.
      const good = (way: typeof lies) => way.hangs <= BRIDGE && way.foot >= 0.02 * way.box;
      const turn = good(lies) ? undefined : AXES.filter((axis) => axis !== part.up && good(real.printed![AXES.indexOf(axis)])).sort((p, q) => real.printed![AXES.indexOf(q)].foot - real.printed![AXES.indexOf(p)].foot)[0];
      const told = (id: string, vars: Msg["vars"] = {}) => out.push({ id, level: "warn", part: target.id, text: msg(`build.make.${id}`, { part: named, ...vars }), ...(turn ? { turn } : {}) });
      if (lies.hangs > BRIDGE) told("hangs", { percent: Math.max(1, Math.round((lies.hangs / real.area) * 100)) });
      if (lies.foot < 0.02 * lies.box) told("littleFoot");
    } else if (part.up !== "z" && ["tube", "tank", "cap", "nozzle", "box", "thread", "gear", "spring", "polygon", "cone"].includes(adds[0].kind)) say("warn", "supports");
    if (!lies && part.up === "z" && ["cap", "nozzle", "lid", "bracket", "ball", "donut", "spring"].includes(adds[0].kind) && adds[0].options.part !== "half") say("warn", "overhang");
  }
  if (real) {
    // A hollow closed in all round. In a tank that is told above, with what can be done about it.
    const told = out.some((item) => ["closed", "trapped", "cutUnsure", "cutWidth"].includes(item.id));
    if (real.hollows.length && !told) say(part.making === "printed" ? "warn" : "fail", part.making === "printed" ? "hollowPrinted" : "hollow");
    // A leftover thinner than can be made, wherever it is. The sizes of the steps above only know their own walls.
    if (real.thin && real.thin.mm < grade.minWall - SAME_MM && !out.some((item) => item.id === "thin")) say("fail", "thinPlace", { size: { mm: real.thin.mm }, least: { mm: grade.minWall } });
    if (part.making === "cut") {
      if (real.corners?.count) say("warn", "insideCorners", { n: real.corners.count });
      if (!real.hollows.length && (real.unreached ?? 0) > Math.max(5, 0.002 * real.area)) say("fail", "unreached");
    }
    if (part.making === "moulded" && real.undercut && !real.hollows.length) {
      // The mould opens along whichever way catches least.
      const caught = Math.min(...real.undercut);
      if (caught > Math.max(5, 0.002 * real.area)) say("warn", "undercut");
    }
    // A thread cut where the part is narrower than the thread leaves no whole turn, only slivers of them. And a thread holds by its turns:
    // with fewer than about three in the material a screw strips it. The rule of thumb for the least a screw should be screwed in is three
    // whole turns (Machinery's Handbook, length of thread engagement, gives more for soft materials: about once the screw's width in steel).
    for (const tap of real.tapped ?? []) {
      if (!tap.faces) continue;
      if (tap.round < 0.5) say("fail", "threadWide");
      else if (tap.turns < LEAST_TURNS - 0.25) say("warn", "fewTurns", { n: Math.round(tap.turns * 2) / 2, least: LEAST_TURNS });
    }
    // A surface so finely drawn that most of it was not looked at face by face is something to watch, and no plain yes.
    if (real.sampled && (real.seen ?? 1) < 0.5 && !out.some((item) => item.level === "fail")) say("warn", "partlyRead", { percent: Math.max(1, Math.round((real.seen ?? 0) * 100)) });
  }
  // A thread inside a moulded part holds the core that shapes it. An outside one comes free in a mould split along it.
  const inside = once.some((step) => (step.kind === "thread" && step.op === "cut")
    || (step.kind === "part" && step.op === "cut" && design.parts.find((other) => other.id === step.source)?.steps.some((inner) => inner.kind === "thread" && inner.op === "add")));
  if (part.making === "moulded" && inside) say("warn", "threadMould");
  if (part.making === "moulded" && !out.some((item) => item.level === "fail")) say("warn", "draft");
  // Without the finished shape only the sizes of the steps were looked at, and that is all that is said.
  if (!out.length) out.push({ id: "fine", level: "ok", part: target.id, text: msg(real ? "build.make.fine" : "build.make.fineSizes", { part: named, how: msg(`build.making.${part.making}`) }) });
  return out;
}

/**
 * `opens`: what the real shape says of cuts in a tank that are not followed here, by step. Without it such a cut is said not to be known.
 * `facts`: what the finished shape of each part says, by part. Without it only the sizes of the steps are looked at, and the result says so.
 */
export function testMaking(design: Design, resolved: Resolved, opens?: Readonly<Record<string, boolean>>, facts?: Readonly<Record<string, ShapeFacts>>): TestReport {
  const visible = resolved.parts.filter((part) => !part.part.hidden);
  if (!visible.length) {
    const text = msg("build.make.nothing");
    return { verdict: "unknown", blame: "limit", headline: text, findings: [{ id: "nothing", level: "unknown", text }], notes: [], numbers: [] };
  }
  const findings = visible.flatMap((part) => checkPart(design, part, opens, facts?.[part.id]));
  // Which looks were taken at the finished shapes, and which were not: said every time, so that a pass claims no more than was looked at.
  const read = (part: ResolvedPart) => facts?.[part.id]?.making === part.part.making;
  const looks = visible.every(read) ? [...new Set(visible.map((part) => part.part.making))].map((making) => msg(`build.make.note.looked.${making === "printed" || making === "cut" || making === "moulded" ? making : "other"}`)) : [msg("build.make.note.notLooked")];
  if (visible.every(read) && visible.some((part) => part.part.making !== "moulded" && roughOf(part, resolved)?.faces)) looks.push(msg("build.make.note.thread"));
  // How a thread is taken to be made, said for each way of making that has one: its turns are judged by that, and not as walls.
  for (const [making, key] of [["cut", "threadCut"], ["printed", "threadPrinted"], ["moulded", "threadMould"]] as const) {
    if (visible.some((part) => part.part.making === making && roughOf(part, resolved)?.threads)) looks.push(msg(`build.make.note.${key}`, { least: { mm: FINE_THREAD } }));
  }
  // What a thread holds is not judged at all, and that is said wherever a thread is cut into a part.
  if (visible.some((part) => roughOf(part, resolved)?.cuts)) looks.push(msg("build.make.note.threadGrip", { least: LEAST_TURNS }));
  // The two rules of thumb the reading goes by are said too, so that nobody takes them for more than they are.
  if (visible.every(read) && visible.some((part) => part.part.making === "printed")) looks.push(msg("build.make.note.ledge"));
  if (visible.every(read) && visible.some((part) => facts?.[part.id]?.sampled)) looks.push(msg("build.make.note.sampled"));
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
    headline: bad?.text ?? unsure?.text ?? msg(warnings ? "build.make.passCare" : visible.every(read) ? "build.make.pass" : "build.make.passSizes"),
    findings,
    notes: [...looks, ...(visible.some((part) => part.part.making === "printed") ? [msg("build.make.note.printer", { x: { mm: PRINTER[0] }, y: { mm: PRINTER[1] }, z: { mm: PRINTER[2] } })] : [])],
    numbers: [],
  };
}
