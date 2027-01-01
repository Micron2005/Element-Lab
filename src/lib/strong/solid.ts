import type { Vec } from "../build/types";
import { facing, type Grid, type Triangles } from "./grid";
import type { Blocks } from "./sparse";

/**
 * How stiff something is along its own x, y and z, in MPa. Pull and squeeze: `pull` and, between directions, `side`. Sideways slip: `slip`.
 * Pairs come in the order y with z, x with z, x with y.
 */
export interface Stuff { pull: Vec; side: Vec; slip: Vec }

/** The same in every direction. */
export function even(stiffness: number, thinning: number): Stuff {
  const l = (stiffness * thinning) / ((1 + thinning) * (1 - 2 * thinning));
  const g = stiffness / (2 * (1 + thinning));
  return { pull: [l + 2 * g, l + 2 * g, l + 2 * g], side: [l, l, l], slip: [g, g, g] };
}

/** Another stiffness along one direction than along the two others. `thin`: how much it thins when pulled along that direction, and across it. */
export function grained(axis: 0 | 1 | 2, along: number, across: number, slip: number, slipAcross: number, thin: [number, number]): Stuff {
  // Stretch from stress, turned round by hand: the two directions across are alike.
  const v = thin[0];
  const w = thin[1];
  const back = (v * across) / along;
  const det = (1 + w) * (1 - w - 2 * v * back);
  const c = { aa: (along * (1 - w * w)) / det, ab: (across * v * (1 + w)) / det, bb: (across * (1 - v * back)) / det, bc: (across * (w + v * back)) / det };
  const pull = [0, 1, 2].map((i) => (i === axis ? c.aa : c.bb)) as Vec;
  const pair = [[1, 2], [0, 2], [0, 1]];
  return { pull, side: pair.map((p) => (p.includes(axis) ? c.ab : c.bc)) as Vec, slip: pair.map((p) => (p.includes(axis) ? slip : slipAcross)) as Vec };
}
export const scaled = (stuff: Stuff, by: number): Stuff => ({ pull: stuff.pull.map((n) => n * by) as Vec, side: stuff.side.map((n) => n * by) as Vec, slip: stuff.slip.map((n) => n * by) as Vec });

/** Stress from stretch: xx, yy, zz, yz, xz, xy (the last three as full slips). */
export function stressOf({ pull, side, slip }: Stuff, e: ArrayLike<number>, at = 0): number[] {
  const [x, y, z] = [e[at], e[at + 1], e[at + 2]];
  return [pull[0] * x + side[2] * y + side[1] * z, side[2] * x + pull[1] * y + side[0] * z, side[1] * x + side[0] * y + pull[2] * z, slip[0] * e[at + 3], slip[1] * e[at + 4], slip[2] * e[at + 5]];
}

const shape = (t: number) => [(1 - t) * (1 - 2 * t), 4 * t * (1 - t), t * (2 * t - 1)];
const slope = (t: number) => [4 * t - 3, 4 - 8 * t, 4 * t - 1];
/** The 27 shapes of a brick at a spot, and how steep each is along x, y and z. */
function shapes(u: number, v: number, w: number, size: Vec, n: Float64Array, d: Float64Array): void {
  const [a, b, c] = [shape(u), shape(v), shape(w)];
  const [p, q, r] = [slope(u), slope(v), slope(w)];
  for (let k = 0, m = 0; k < 3; k += 1) for (let j = 0; j < 3; j += 1) for (let i = 0; i < 3; i += 1, m += 1) {
    n[m] = a[i] * b[j] * c[k];
    d[m * 3] = (p[i] * b[j] * c[k]) / size[0];
    d[m * 3 + 1] = (a[i] * q[j] * c[k]) / size[1];
    d[m * 3 + 2] = (a[i] * b[j] * r[k]) / size[2];
  }
}
const G3 = [0.5 - Math.sqrt(0.15), 0.5, 0.5 + Math.sqrt(0.15)];
const W3 = [5 / 18, 8 / 18, 5 / 18];
/** Spots that measure a whole brick exactly. */
export const WHOLE = Float64Array.from([0, 1, 2].flatMap((k) => [0, 1, 2].flatMap((j) => [0, 1, 2].flatMap((i) => [G3[i], G3[j], G3[k], W3[i] * W3[j] * W3[k]]))));
/** A trace of stiffness in the empty part of a brick, so that no corner is left loose. */
export const TRACE = { of: 1e-3 };

const V = [[-1, 2, 1], [2, -1, 0], [1, 0, -1]];
/** Adds the products of slopes, all pairs, for a set of spots. */
function slopes(spots: Float64Array, size: Vec, by: number, sums: Float64Array): void {
  const n = new Float64Array(27);
  const d = new Float64Array(81);
  const room = size[0] * size[1] * size[2] * by;
  for (let s = 0; s < spots.length; s += 4) {
    shapes(spots[s], spots[s + 1], spots[s + 2], size, n, d);
    const w = spots[s + 3] * room;
    for (let a = 0, p = 0; a < 27; a += 1) {
      const [x, y, z] = [d[a * 3] * w, d[a * 3 + 1] * w, d[a * 3 + 2] * w];
      for (let b = a; b < 27; b += 1, p += 9) {
        const [i, j, k] = [d[b * 3], d[b * 3 + 1], d[b * 3 + 2]];
        sums[p] += x * i; sums[p + 1] += x * j; sums[p + 2] += x * k;
        sums[p + 3] += y * i; sums[p + 4] += y * j; sums[p + 5] += y * k;
        sums[p + 6] += z * i; sums[p + 7] += z * j; sums[p + 8] += z * k;
      }
    }
  }
}
/** Stiffness of one brick from those sums, added to an 81 by 81 table. */
function stiffen(sums: Float64Array, { pull, side, slip }: Stuff, out: Float64Array): void {
  for (let a = 0, p = 0; a < 27; a += 1) for (let b = a; b < 27; b += 1, p += 9) for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) {
    let v: number;
    if (i === j) { v = pull[i] * sums[p + i * 4]; for (let k = 0; k < 3; k += 1) if (k !== i) v += slip[V[i][k]] * sums[p + k * 4]; }
    else v = side[V[i][j]] * sums[p + i * 3 + j] + slip[V[i][j]] * sums[p + j * 3 + i];
    out[(a * 3 + i) * 81 + b * 3 + j] += v;
    if (b !== a) out[(b * 3 + j) * 81 + a * 3 + i] += v;
  }
}

/** A spot on the skin of the solid. */
export interface Skin { at: Vec; out: Vec; area: number; t: number }

/** Spots all over some of the triangles, none standing for a piece wider than `size`. */
export function skinOf(tri: Triangles, size: number | ((at: Vec, out: Vec) => number), wanted: (t: number, out: Vec) => boolean = () => true, most = 200_000): Skin[] {
  const list: Skin[] = [];
  const c = tri.corners;
  for (let t = 0; t < tri.count; t += 1) {
    const n = facing(c, t);
    const long = Math.hypot(...n);
    if (!(long > 0)) continue;
    const out = n.map((v) => v / long) as Vec;
    if (!wanted(t, out)) continue;
    const p = [0, 1, 2].map((k) => [c[t * 9 + k * 3], c[t * 9 + k * 3 + 1], c[t * 9 + k * 3 + 2]] as Vec);
    const cut = (a: Vec, b: Vec, d: Vec, deep: number): void => {
      const sides = [[a, b, d], [b, d, a], [d, a, b]].map(([u, v, w]) => ({ u, v, w, l: Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]) })).sort((x, y) => y.l - x.l)[0];
      if (sides.l > (typeof size === "number" ? size : size(a.map((v, i) => (v + b[i] + d[i]) / 3) as Vec, out)) && deep < 40 && list.length < most) {
        const m = sides.u.map((v, i) => (v + sides.v[i]) / 2) as Vec;
        cut(sides.u, m, sides.w, deep + 1);
        cut(m, sides.v, sides.w, deep + 1);
        return;
      }
      const e = b.map((v, i) => v - a[i]);
      const f = d.map((v, i) => v - a[i]);
      list.push({ t, at: a.map((v, i) => (v + b[i] + d[i]) / 3) as Vec, out, area: Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2 });
    };
    cut(p[0], p[1], p[2], 0);
  }
  return list;
}

export interface Solid {
  grid: Grid;
  stuff: Stuff;
  /** Points that can move. */
  count: number;
  /** Numbers of the 27 points of each brick. */
  points: Int32Array;
  places: Float64Array;
  /** Brick size, by brick. */
  size: (b: number) => Vec;
  corner: (b: number) => Vec;
  stiff: Blocks;
  /** Six ways to move as one stiff piece. */
  ways: Float64Array;
}

/** One number for all the points of bricks that are one and the same, for bricks joined face to face. */
function sharedPoints(all: number, joined: Int32Array): Int32Array {
  const up = Int32Array.from({ length: all }, (_, i) => i);
  const top = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const jump = [1, 3, 9];
  for (let p = 0; p < joined.length; p += 3) {
    const [a, b, axis] = [joined[p], joined[p + 1], joined[p + 2]];
    const [u, v] = jump.filter((_, i) => i !== axis);
    for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) {
      const [one, two] = [top(a * 27 + i * u + j * v + 2 * jump[axis]), top(b * 27 + i * u + j * v)];
      if (one !== two) up[Math.max(one, two)] = Math.min(one, two);
    }
  }
  return up.map((_, i) => top(i));
}

/** `trace`: what the empty part of a brick that is cut still carries, as a share of solid stuff. It keeps the sums at rest. */
export function assemble(grid: Grid, stuff: Stuff, trace = TRACE.of): Solid {
  const [X, Y, Z] = grid.planes;
  const n = grid.planes.map((list) => list.length - 1);
  const [lx, ly, lz] = n.map((k) => 2 * k + 1);
  const bricks = grid.bricks.length;
  const cell = (b: number): Vec => { const id = grid.bricks[b]; return [id % n[0], Math.floor(id / n[0]) % n[1], Math.floor(id / n[0] / n[1])]; };
  const corner = (b: number): Vec => { const [i, j, k] = cell(b); return [X[i], Y[j], Z[k]]; };
  const size = (b: number): Vec => { const [i, j, k] = cell(b); return [X[i + 1] - X[i], Y[j + 1] - Y[j], Z[k + 1] - Z[k]]; };
  const on = (list: Float64Array, i: number) => (i % 2 ? (list[(i - 1) / 2] + list[(i + 1) / 2]) / 2 : list[i / 2]);
  const lattice = new Int32Array(bricks * 27);
  for (let b = 0; b < bricks; b += 1) {
    const [i, j, k] = cell(b);
    for (let w = 0, m = 0; w < 3; w += 1) for (let v = 0; v < 3; v += 1) for (let u = 0; u < 3; u += 1, m += 1) lattice[b * 27 + m] = ((2 * k + w) * ly + 2 * j + v) * lx + 2 * i + u;
  }
  // Bricks share the points where they meet. Taken apart, they only do where the solid runs on: every point of every brick is its own until joined.
  const own = grid.apart ? sharedPoints(bricks * 27, grid.apart.joined) : lattice;
  const names = new Int32Array(grid.apart ? bricks * 27 : lx * ly * lz).fill(-1);
  for (const id of own) names[id] = 0;
  let count = 0;
  for (let id = 0; id < names.length; id += 1) if (names[id] === 0) names[id] = count++;
  const points = own.map((id) => names[id]);
  const places = new Float64Array(count * 3);
  for (let q = 0; q < points.length; q += 1) { const id = lattice[q]; places.set([on(X, id % lx), on(Y, Math.floor(id / lx) % ly), on(Z, Math.floor(id / lx / ly))], points[q] * 3); }

  // Which points share a brick.
  const first = new Int32Array(count + 1);
  for (const p of points) first[p + 1] += 1;
  for (let p = 0; p < count; p += 1) first[p + 1] += first[p];
  const next = first.slice();
  const inBrick = new Int32Array(points.length);
  for (let q = 0; q < points.length; q += 1) inBrick[next[points[q]]++] = Math.floor(q / 27);
  const start = new Int32Array(count + 1);
  const seen = new Int32Array(count).fill(-1);
  // A point shares bricks with 125 points at the very most, unless there are several bricks in one place.
  let col = new Int32Array(Math.max(1024, count * 64));
  let end = 0;
  for (let p = 0; p < count; p += 1) {
    const from = end;
    const most = (first[p + 1] - first[p]) * 27;
    if (end + most > col.length) { const more = new Int32Array(col.length * 1.5 + most); more.set(col.subarray(0, end)); col = more; }
    for (let q = first[p]; q < first[p + 1]; q += 1) for (let m = 0; m < 27; m += 1) { const o = points[inBrick[q] * 27 + m]; if (seen[o] !== p) { seen[o] = p; col[end++] = o; } }
    col.subarray(from, end).sort();
    start[p + 1] = end;
  }
  const stiff: Blocks = { rows: count, cols: count, r: 3, c: 3, start, col: col.slice(0, end), val: new Float64Array(end * 9) };
  const known = new Map<string, Float64Array>();
  const whole = (s: Vec): Float64Array => {
    const key = s.map((v) => v.toPrecision(9)).join();
    let k = known.get(key);
    if (!k) { const sums = new Float64Array(378 * 9); slopes(WHOLE, s, 1, sums); k = new Float64Array(6561); stiffen(sums, stuff, k); known.set(key, k); }
    return k;
  };
  const part = new Float64Array(6561);
  const sums = new Float64Array(378 * 9);
  for (let b = 0; b < bricks; b += 1) {
    const s = size(b);
    let table = whole(s);
    const spots = grid.spots[b];
    if (spots) {
      sums.fill(0);
      slopes(spots, s, 1, sums);
      for (let i = 0; i < 6561; i += 1) part[i] = table[i] * trace;
      stiffen(sums, stuff, part);
      table = part;
    }
    spread(stiff, points, b, table);
  }
  const ways = new Float64Array(count * 18);
  const mid = [0, 1, 2].map((i) => (grid.planes[i][0] + grid.planes[i][n[i]]) / 2);
  const far = Math.max(...[0, 1, 2].map((i) => grid.planes[i][n[i]] - grid.planes[i][0]));
  for (let p = 0; p < count; p += 1) {
    const [x, y, z] = [0, 1, 2].map((i) => (places[p * 3 + i] - mid[i]) / far);
    ways.set([1, 0, 0, 0, z, -y, 0, 1, 0, -z, 0, x, 0, 0, 1, y, -x, 0], p * 18);
  }
  return { grid, stuff, count, points, places, size, corner, stiff, ways };
}

/** Adds a brick's table to the whole. */
export function spread(to: Blocks, points: Int32Array, b: number, table: Float64Array): void {
  for (let a = 0; a < 27; a += 1) {
    const from = to.start[points[b * 27 + a]];
    let k = from;
    for (let o = 0; o < 27; o += 1) {
      const want = points[b * 27 + o];
      // The points of a brick are numbered in order, except where bricks were taken apart.
      if (to.col[k] > want) k = from;
      while (to.col[k] !== want) k += 1;
      const [v, at] = [k * 9, a * 243 + o * 3];
      const val = to.val;
      val[v] += table[at]; val[v + 1] += table[at + 1]; val[v + 2] += table[at + 2];
      val[v + 3] += table[at + 81]; val[v + 4] += table[at + 82]; val[v + 5] += table[at + 83];
      val[v + 6] += table[at + 162]; val[v + 7] += table[at + 163]; val[v + 8] += table[at + 164];
    }
  }
}

/** Which stretch of a rising list holds x. */
function inOne(list: Float64Array, x: number): number {
  let a = 0;
  let b = list.length - 1;
  while (b - a > 1) { const m = (a + b) >> 1; if (list[m] <= x) a = m; else b = m; }
  return a;
}
const DEEPER = [1e-5, 0.02, 0.1, 0.3, 0.7];

/** Of the bricks in one place, the one whose piece of the solid lies closest. */
function nearestCopy({ apart, spots }: Grid, b: number, u: Vec): number {
  const copies = apart?.copies.get(b);
  if (!copies) return b;
  const gap = (c: number) => { const list = spots[c]!; let least = Infinity; for (let q = 0; q < list.length; q += 4) least = Math.min(least, (list[q] - u[0]) ** 2 + (list[q + 1] - u[1]) ** 2 + (list[q + 2] - u[2]) ** 2); return least; };
  return copies.reduce((best, c) => (gap(c) < gap(best) ? c : best));
}

/** The brick a spot on the skin belongs to, looked up a hair inside, and where in it. */
export function findBrick({ grid }: Solid, at: Vec, out: Vec = [0, 0, 0]): { b: number; u: Vec } | null {
  const [X, Y, Z] = grid.planes;
  const [nx, ny] = [X.length - 1, Y.length - 1];
  // This is asked for every spot on the skin, many times over: no lists are made on the way.
  const [kx, ky, kz] = [inOne(X, at[0]), inOne(Y, at[1]), inOne(Z, at[2])];
  const [gx, gy, gz] = [X[kx + 1] - X[kx], Y[ky + 1] - Y[ky], Z[kz + 1] - Z[kz]];
  const [ox, oy, oz] = [Math.abs(out[0]), Math.abs(out[1]), Math.abs(out[2])];
  const most = Math.min(ox > 0.05 ? gx / ox : Infinity, oy > 0.05 ? gy / oy : Infinity, oz > 0.05 ? gz / oz : Infinity, Math.max(gx, gy, gz));
  for (let d = 0; d < DEEPER.length; d += 1) {
    const step = DEEPER[d] * most;
    const i = inOne(X, at[0] - out[0] * step);
    const j = inOne(Y, at[1] - out[1] * step);
    const k = inOne(Z, at[2] - out[2] * step);
    const b = grid.at[(k * ny + j) * nx + i];
    if (b < 0) continue;
    const u: Vec = [(at[0] - X[i]) / (X[i + 1] - X[i]), (at[1] - Y[j]) / (Y[j + 1] - Y[j]), (at[2] - Z[k]) / (Z[k + 1] - Z[k])];
    return { b: nearestCopy(grid, b, u), u };
  }
  // A spot on the very line between two bricks, at an edge of the part: it was looked for on the empty side alone. Such a corner stayed where
  // it was while all around it moved, so a bent arm was drawn as a wedge (U6). It belongs to whichever brick touches it.
  let best: { b: number; u: Vec } | null = null;
  let least = 0.02;
  for (let k = Math.max(0, kz - 1); k <= Math.min(Z.length - 2, kz + 1); k += 1) for (let j = Math.max(0, ky - 1); j <= Math.min(ny - 1, ky + 1); j += 1) for (let i = Math.max(0, kx - 1); i <= Math.min(nx - 1, kx + 1); i += 1) {
    const b = grid.at[(k * ny + j) * nx + i];
    if (b < 0) continue;
    const u: Vec = [(at[0] - X[i]) / (X[i + 1] - X[i]), (at[1] - Y[j]) / (Y[j + 1] - Y[j]), (at[2] - Z[k]) / (Z[k + 1] - Z[k])];
    const away = Math.max(...u.map((v) => Math.max(-v, v - 1, 0)));
    if (away < least) { least = away; best = { b: nearestCopy(grid, b, u), u }; }
  }
  return best;
}

/** Forces on the points from a push on the skin. `push` gives N per mm² at a spot. */
export function pushOn(solid: Solid, skin: readonly Skin[], push: (spot: Skin) => Vec, out = new Float64Array(solid.count * 3)): Float64Array {
  const n = new Float64Array(27);
  const d = new Float64Array(81);
  for (const spot of skin) {
    const found = findBrick(solid, spot.at, spot.out);
    if (!found) continue;
    shapes(...found.u, [1, 1, 1], n, d);
    const f = push(spot);
    for (let m = 0; m < 27; m += 1) for (let i = 0; i < 3; i += 1) out[solid.points[found.b * 27 + m] * 3 + i] += n[m] * f[i] * spot.area;
  }
  return out;
}

/** Forces from its own weight. `pull`: N per mm³, as a direction. */
export function weigh(solid: Solid, pull: Vec, out = new Float64Array(solid.count * 3)): Float64Array {
  const n = new Float64Array(27);
  const d = new Float64Array(81);
  for (let b = 0; b < solid.grid.bricks.length; b += 1) {
    const spots = solid.grid.spots[b] ?? WHOLE;
    const s = solid.size(b);
    const room = s[0] * s[1] * s[2];
    for (let q = 0; q < spots.length; q += 4) {
      shapes(spots[q], spots[q + 1], spots[q + 2], s, n, d);
      for (let m = 0; m < 27; m += 1) for (let i = 0; i < 3; i += 1) out[solid.points[b * 27 + m] * 3 + i] += n[m] * pull[i] * spots[q + 3] * room;
    }
  }
  return out;
}

/** Holds the skin: `firm` against moving in or out, `slide` against sliding along, both in N per mm² for each mm. */
export function hold(solid: Solid, skin: readonly Skin[], firm: number, slide: number): void {
  const n = new Float64Array(27);
  const d = new Float64Array(81);
  const byBrick = new Map<number, Float64Array>();
  for (const spot of skin) {
    const found = findBrick(solid, spot.at, spot.out);
    if (!found) continue;
    const table = byBrick.get(found.b) ?? new Float64Array(6561);
    byBrick.set(found.b, table);
    shapes(...found.u, [1, 1, 1], n, d);
    for (let a = 0; a < 27; a += 1) for (let o = 0; o < 27; o += 1) {
      const w = n[a] * n[o] * spot.area;
      for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) table[(a * 3 + i) * 81 + o * 3 + j] += w * ((firm - slide) * spot.out[i] * spot.out[j] + (i === j ? slide : 0));
    }
  }
  for (const [b, table] of byBrick) spread(solid.stiff, solid.points, b, table);
}

const B2 = [0.5 - Math.sqrt(1 / 12), 0.5 + Math.sqrt(1 / 12)];
const BEST = Float64Array.from([0, 1, 2, 3, 4, 5, 6, 7].flatMap((q) => [B2[q & 1], B2[(q >> 1) & 1], B2[q >> 2], 1 / 8]));

/**
 * How stretched the solid is. Inside every brick the answer is a little rough, so round every corner where bricks meet a straight-line
 * change is fitted to all stretches measured inside the solid there (Zienkiewicz and Zhu, 1992). Four numbers for each of six stretches.
 */
export interface Stretch { solid: Solid; fits: Float64Array }
export function stretch(solid: Solid, moved: Float64Array): Stretch {
  const n = new Float64Array(27);
  const d = new Float64Array(81);
  // For every corner: weights of 1, x, y, z times each other (10), and times the six stretches (24), measured from the corner.
  const all = new Float64Array(solid.count * 34);
  const g = new Float64Array(9);
  const e = new Float64Array(6);
  for (let b = 0; b < solid.grid.bricks.length; b += 1) {
    const s = solid.size(b);
    const base = b * 27;
    const spots = solid.grid.spots[b] ?? BEST;
    const room = s[0] * s[1] * s[2];
    for (let q = 0; q < spots.length; q += 4) {
      const [u, v, t] = [spots[q], spots[q + 1], spots[q + 2]];
      shapes(u, v, t, s, n, d);
      g.fill(0);
      for (let m = 0; m < 27; m += 1) { const p = solid.points[base + m] * 3; for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) g[i * 3 + j] += moved[p + i] * d[m * 3 + j]; }
      e[0] = g[0]; e[1] = g[4]; e[2] = g[8]; e[3] = g[5] + g[7]; e[4] = g[2] + g[6]; e[5] = g[1] + g[3];
      // What lies close to a corner counts for more there.
      for (let c = 0; c < 8; c += 1) {
        const to = solid.points[base + (c & 1) * 2 + ((c >> 1) & 1) * 6 + (c >> 2) * 18] * 34;
        const w = spots[q + 3] * room * (c & 1 ? u : 1 - u) * ((c >> 1) & 1 ? v : 1 - v) * (c >> 2 ? t : 1 - t);
        const [x, y, z] = [(u - (c & 1)) * s[0], (v - ((c >> 1) & 1)) * s[1], (t - (c >> 2)) * s[2]];
        all[to] += w; all[to + 1] += w * x; all[to + 2] += w * y; all[to + 3] += w * z;
        all[to + 4] += w * x * x; all[to + 5] += w * x * y; all[to + 6] += w * x * z; all[to + 7] += w * y * y; all[to + 8] += w * y * z; all[to + 9] += w * z * z;
        for (let i = 0; i < 6; i += 1) { const f = w * e[i]; const k = to + 10 + i * 4; all[k] += f; all[k + 1] += f * x; all[k + 2] += f * y; all[k + 3] += f * z; }
      }
    }
  }
  const fits = new Float64Array(solid.count * 24);
  for (let p = 0; p < solid.count; p += 1) {
    const at = p * 34;
    const w = all[at];
    if (!(w > 0)) continue;
    // Spread about their middle, then only as steep as what is there can tell.
    const mid = [1, 2, 3].map((i) => all[at + i] / w);
    const m = [[4, 5, 6], [5, 7, 8], [6, 8, 9]].map((row, i) => row.map((k, j) => all[at + k] / w - mid[i] * mid[j]));
    const wide = Math.max(m[0][0], m[1][1], m[2][2]);
    for (let i = 0; i < 3; i += 1) m[i][i] = m[i][i] * (1 + 1e-6) + 1e-9 * wide;
    const [a, b, c, dd, ee, f] = [m[0][0], m[0][1], m[0][2], m[1][1], m[1][2], m[2][2]];
    const det = a * (dd * f - ee * ee) - b * (b * f - c * ee) + c * (b * ee - c * dd);
    const back = [[dd * f - ee * ee, c * ee - b * f, b * ee - c * dd], [c * ee - b * f, a * f - c * c, b * c - a * ee], [b * ee - c * dd, b * c - a * ee, a * dd - b * b]];
    for (let i = 0; i < 6; i += 1) {
      const q = at + 10 + i * 4;
      const mean = all[q] / w;
      const with_ = [1, 2, 3].map((k) => all[q + k] / w - mean * mid[k - 1]);
      const tilt = back.map((row) => (det > 0 ? (row[0] * with_[0] + row[1] * with_[1] + row[2] * with_[2]) / det : 0));
      fits[p * 24 + i * 4] = mean - tilt[0] * mid[0] - tilt[1] * mid[1] - tilt[2] * mid[2];
      for (let k = 0; k < 3; k += 1) fits[p * 24 + i * 4 + 1 + k] = tilt[k];
    }
  }
  return { solid, fits };
}

export function stretchAt({ solid, fits }: Stretch, { b, u }: { b: number; u: Vec }): number[] {
  const out = [0, 0, 0, 0, 0, 0];
  const [s0, s1, s2] = solid.size(b);
  const [u0, u1, u2] = u;
  const points = solid.points;
  for (let c = 0; c < 8; c += 1) {
    const e0 = c & 1, e1 = (c >> 1) & 1, e2 = c >> 2;
    const p = points[b * 27 + e0 * 2 + e1 * 6 + e2 * 18] * 24;
    const f = (e0 ? u0 : 1 - u0) * (e1 ? u1 : 1 - u1) * (e2 ? u2 : 1 - u2);
    const x = (u0 - e0) * s0, y = (u1 - e1) * s1, z = (u2 - e2) * s2;
    for (let i = 0, q = p; i < 6; i += 1, q += 4) out[i] += f * (fits[q] + fits[q + 1] * x + fits[q + 2] * y + fits[q + 3] * z);
  }
  return out;
}

/** How fast the stretch changes along x, y and z, the fastest as 1. */
export function steepness({ solid, fits }: Stretch, { b, u }: { b: number; u: Vec }): Vec {
  const p = solid.points[b * 27 + (u[0] > 0.5 ? 2 : 0) + (u[1] > 0.5 ? 6 : 0) + (u[2] > 0.5 ? 18 : 0)] * 24;
  const all = [0, 1, 2].map((axis) => Math.hypot(...[0, 1, 2, 3, 4, 5].map((i) => fits[p + i * 4 + 1 + axis])));
  const most = Math.max(...all, 1e-300);
  return all.map((v) => v / most) as Vec;
}

export function movedAt(solid: Solid, moved: Float64Array, found: { b: number; u: Vec }): Vec {
  const n = new Float64Array(27);
  const d = new Float64Array(81);
  shapes(...found.u, [1, 1, 1], n, d);
  const out: Vec = [0, 0, 0];
  for (let m = 0; m < 27; m += 1) for (let i = 0; i < 3; i += 1) out[i] += n[m] * moved[solid.points[found.b * 27 + m] * 3 + i];
  return out;
}
