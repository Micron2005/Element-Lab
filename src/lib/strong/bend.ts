import { times } from "./sparse";
import { stressOf, type Solid } from "./solid";
import type { solver } from "./sparse";
import type { Triangles } from "./grid";

const G2 = [0.5 - Math.sqrt(1 / 12), 0.5 + Math.sqrt(1 / 12)];
const EIGHT = Float64Array.from({ length: 32 }, (_, i) => (i % 4 === 3 ? 1 / 8 : G2[((i >> 2) >> (i % 4)) & 1]));
const shape = (t: number) => [(1 - t) * (1 - 2 * t), 4 * t * (1 - t), t * (2 * t - 1)];
const slope = (t: number) => [4 * t - 3, 4 - 8 * t, 4 * t - 1];

/**
 * How many times this load it takes before the part suddenly gives way sideways, the way a thin ruler does when you press on its end.
 * Infinity when no amount of it would. Linear buckling, by Lanczos' method.
 * `told` hears how far it is, from 0 to 1, after each of its sums: it may settle before the last round, so the last it hears of is below 1.
 */
export function buckles(solid: Solid, moved: Float64Array, solve: ReturnType<typeof solver>, rounds = 9, told: (share: number) => void = () => {}): number {
  const { times } = bucklesAt(solid, moved, solve, rounds, told);
  return Number.isNaN(times) ? Infinity : times;
}

/**
 * Whether a part is at least as wide across the push as it is deep along it: a strip lying flat, a sheet, a round or a square bar. Bent the
 * easy way already, it has nowhere to fall over to. Only what is deeper than wide twists and flops over sideways, and only what is pushed
 * along its length gives way like a ruler pressed on its end: both are deeper along the push than across it.
 * By how far the part's stuff lies from its middle each way (its second moments), so any shape can be asked.
 *
 * Round 10: this reads the part as a whole, which is wrong for a part of several members (a wide top on thin legs is "wider than deep",
 * and its legs still give way). `squeezeOf` asks each member instead. This is kept for one case alone: a single plain bar whose sums did
 * not come to rest, where the whole is the member.
 */
export function bendsEasyWay(tri: Triangles, way: readonly number[] | null): boolean {
  if (!way || !(tri.volume > 0)) return false;
  // A solid is the sum of the pieces between each triangle of its skin and one point.
  const sum = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const mid = [0, 0, 0];
  let volume = 0;
  const c = tri.corners;
  const from = [0, 1, 2].map((i) => (tri.low[i] + tri.high[i]) / 2);
  for (let t = 0; t < tri.count; t += 1) {
    const [a, b, d] = [0, 3, 6].map((o) => [c[t * 9 + o] - from[0], c[t * 9 + o + 1] - from[1], c[t * 9 + o + 2] - from[2]]);
    const v = (a[0] * (b[1] * d[2] - b[2] * d[1]) + a[1] * (b[2] * d[0] - b[0] * d[2]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / 6;
    const all = [0, 1, 2].map((i) => a[i] + b[i] + d[i]);
    volume += v;
    for (let i = 0; i < 3; i += 1) {
      mid[i] += (v * all[i]) / 4;
      for (let j = 0; j < 3; j += 1) sum[i * 3 + j] += (v / 20) * (a[i] * a[j] + b[i] * b[j] + d[i] * d[j] + all[i] * all[j]);
    }
  }
  if (!(volume > 0)) return false;
  const spread = sum.map((value, k) => value / volume - (mid[Math.floor(k / 3)] / volume) * (mid[k % 3] / volume));
  const length = Math.hypot(way[0], way[1], way[2]) || 1;
  const w = way.map((value) => value / length);
  // Two ways square to the push, and how far the stuff spreads in the plane they make: the lesser of its two spreads is the part's width.
  const other = Math.abs(w[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = [w[1] * other[2] - w[2] * other[1], w[2] * other[0] - w[0] * other[2], w[0] * other[1] - w[1] * other[0]];
  const ul = Math.hypot(u[0], u[1], u[2]);
  for (let i = 0; i < 3; i += 1) u[i] /= ul;
  const s = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
  const along = (p: number[], q: number[]) => { let total = 0; for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) total += p[i] * spread[i * 3 + j] * q[j]; return total; };
  const [deep, uu, ss, us] = [along(w, w), along(u, u), along(s, s), along(u, s)];
  const narrow = (uu + ss) / 2 - Math.hypot((uu - ss) / 2, us);
  return narrow >= 0.9 * deep;
}

interface Spot { base: number; d: Float64Array; s: number[]; b: number; at: number[]; w: number }
/** A wall counts as one from this many times as wide as it is thick. Below that it is a bar, judged by its whole section. */
const WALL = 3;
/** A section is stiffer one way than the other from this ratio of its two second moments (a bar 1.1 times as deep as wide). */
const STIFFER = 1.2;
/** A squeeze counts from this share of the most that the same place is squeezed or stretched at all... */
const EVEN_SHARE = 0.05;
/** ...and from this share of the most anywhere in the part. Below these it is what the sums leave over, not a force. */
const EVEN_FLOOR = 0.03;
/** Which two directions each of the six stresses lies along: xx, yy, zz, yz, zx, xy. */
const WHERE = [[0, 0], [1, 1], [2, 2], [1, 2], [2, 0], [0, 1]];

/** Where each brick sits in the box of bricks, and its neighbours. */
function boxOf(solid: Solid) {
  const { grid } = solid;
  const n = grid.planes.map((list) => list.length - 1);
  const cell = (b: number): number[] => { const id = grid.bricks[b]; return [id % n[0], Math.floor(id / n[0]) % n[1], Math.floor(id / n[0] / n[1])]; };
  const brickAt = (c: number[]): number => (c.every((v, i) => v >= 0 && v < n[i]) ? grid.at[(c[2] * n[1] + c[1]) * n[0] + c[0]] : -1);
  /** The bricks in one unbroken row through a brick. */
  const row = (b: number, axis: number): number[] => {
    const out = [b];
    for (const step of [-1, 1]) for (let c = cell(b); ;) { c = c.map((v, i) => (i === axis ? v + step : v)); const next = brickAt(c); if (next < 0) break; out.push(next); }
    return out;
  };
  return { n, cell, brickAt, row };
}

/**
 * The push inside every thin wall, evened out through the wall's thickness: what is left is the force in the wall's own plane, which
 * is what makes a wall bulge. The moments that merely bend the wall are gone (Timoshenko and Gere, Theory of Elastic Stability, ch. 9:
 * a plate buckles by the forces in its middle plane). Bricks that are in no wall get nothing: bars are judged by `sections`.
 * Returns, for every brick, the way through its wall, or -1.
 */
function evenOut(solid: Solid, spots: Spot[]): { through: Int8Array; wide: Float64Array } {
  const { grid } = solid;
  const { row } = boxOf(solid);
  const through = new Int8Array(grid.bricks.length).fill(-1);
  const wide = new Float64Array(grid.bricks.length);
  const byBrick: number[][] = Array.from({ length: grid.bricks.length }, () => []);
  spots.forEach((spot, i) => byBrick[spot.b].push(i));
  const raw = spots.map((spot) => spot.s);
  for (let b = 0; b < grid.bricks.length; b += 1) {
    if (!byBrick[b].length) continue;
    const long = [0, 1, 2].map((axis) => row(b, axis).reduce((sum, other) => sum + solid.size(other)[axis], 0));
    const order = [0, 1, 2].sort((p, q) => long[p] - long[q]);
    if (long[order[1]] < WALL * long[order[0]]) { for (const i of byBrick[b]) spots[i].s = [0, 0, 0, 0, 0, 0]; continue; }
    const thin = order[0];
    through[b] = thin;
    wide[b] = long[order[1]];
    const kept = [0, 1, 2].filter((axis) => axis !== thin);
    // A flat fit along the wall, by least squares over everything through its thickness there.
    const terms = (at: number[]): number[] => [1, at[kept[0]] - 0.5, at[kept[1]] - 0.5, (at[kept[0]] - 0.5) * (at[kept[1]] - 0.5)];
    const m = Array.from({ length: 4 }, () => new Float64Array(10));
    for (const other of row(b, thin)) for (const i of byBrick[other]) {
      const t = terms(spots[i].at);
      for (let u = 0; u < 4; u += 1) { for (let v = 0; v < 4; v += 1) m[u][v] += spots[i].w * t[u] * t[v]; for (let k = 0; k < 6; k += 1) m[u][4 + k] += spots[i].w * t[u] * raw[i][k]; }
    }
    const whole = m[0][0];
    for (let u = 0; u < 4; u += 1) m[u][u] += 1e-9 * whole;
    for (let u = 0; u < 4; u += 1) {
      let best = u;
      for (let v = u + 1; v < 4; v += 1) if (Math.abs(m[v][u]) > Math.abs(m[best][u])) best = v;
      [m[u], m[best]] = [m[best], m[u]];
      for (let v = 0; v < 4; v += 1) if (v !== u) { const f = m[v][u] / m[u][u]; for (let k = u; k < 10; k += 1) m[v][k] -= f * m[u][k]; }
    }
    // Only what runs along the wall: what pushes or shears through its thickness is no force in its plane.
    const along = WHERE.map((pair) => !pair.includes(thin));
    for (const i of byBrick[b]) {
      const t = terms(spots[i].at);
      spots[i].s = [0, 1, 2, 3, 4, 5].map((k) => { if (!along[k]) return 0; let sum = 0; for (let u = 0; u < 4; u += 1) sum += (t[u] * m[u][4 + k]) / m[u][u]; return sum; });
    }
  }
  return { through, wide };
}

/**
 * The part cut across, one layer of bricks at a time and each way in turn: every piece of such a cut is one member's section. Of each:
 * how hard it is squeezed along its length as a whole (force over area), and how hard at its edge by being bent the stiff way, when it
 * has a stiff way. Both as a stress, and how deep the shallowest section is that is bent the stiff way by more than `least`.
 */
function sections(solid: Solid, spots: readonly Spot[], least: number): { whole: number; edge: number; deep: number } {
  const { grid } = solid;
  const { cell, brickAt } = boxOf(solid);
  const byBrick: number[][] = Array.from({ length: grid.bricks.length }, () => []);
  spots.forEach((spot, i) => byBrick[spot.b].push(i));
  const cells = Array.from({ length: grid.bricks.length }, (_, b) => cell(b));
  const worst = { whole: 0, edge: 0, deep: Infinity };
  for (let axis = 0; axis < 3; axis += 1) {
    const [p, q] = [0, 1, 2].filter((other) => other !== axis);
    const seen = new Uint8Array(grid.bricks.length);
    for (let first = 0; first < grid.bricks.length; first += 1) {
      if (seen[first]) continue;
      // One piece: the bricks of this layer that touch each other.
      const piece = [first];
      seen[first] = 1;
      for (let k = 0; k < piece.length; k += 1) for (const way of [p, q]) for (const step of [-1, 1]) {
        const next = brickAt(cells[piece[k]].map((v, i) => (i === way ? v + step : v)));
        if (next >= 0 && !seen[next]) { seen[next] = 1; piece.push(next); }
      }
      let area = 0, force = 0, mp = 0, mq = 0;
      const list: number[][] = [];
      for (const b of piece) {
        const size = solid.size(b);
        const corner = solid.corner(b);
        for (const i of byBrick[b]) {
          const spot = spots[i];
          const a = spot.w / size[axis];
          const at = [corner[p] + spot.at[p] * size[p], corner[q] + spot.at[q] * size[q]];
          list.push([a, at[0], at[1], spot.s[axis]]);
          area += a; force += a * spot.s[axis]; mp += a * at[0]; mq += a * at[1];
        }
      }
      if (!(area > 0)) continue;
      worst.whole = Math.max(worst.whole, -force / area);
      // Bent the stiff way: how the push changes across the section, set against the section's two second moments.
      const [cp, cq] = [mp / area, mq / area];
      let ipp = 0, iqq = 0, ipq = 0, sp = 0, sq = 0;
      for (const [a, u, v, s] of list) { ipp += a * (u - cp) ** 2; iqq += a * (v - cq) ** 2; ipq += a * (u - cp) * (v - cq); sp += a * s * (u - cp); sq += a * s * (v - cq); }
      const turn = 0.5 * Math.atan2(2 * ipq, ipp - iqq);
      const [c, t] = [Math.cos(turn), Math.sin(turn)];
      const deep = ipp * c * c + 2 * ipq * c * t + iqq * t * t;
      const narrow = ipp * t * t - 2 * ipq * c * t + iqq * c * c;
      if (!(deep >= STIFFER * narrow) || !(deep > 0)) continue;
      const slopeDeep = (sp * c + sq * t) / deep;
      const far = list.reduce((top, [, u, v]) => Math.max(top, Math.abs((u - cp) * c + (v - cq) * t)), 0);
      const edge = Math.abs(slopeDeep) * far;
      worst.edge = Math.max(worst.edge, edge);
      if (edge > least) worst.deep = Math.min(worst.deep, 2 * far);
    }
  }
  return worst;
}

/**
 * Whether anything in the part can give way sideways at all, asked member by member from where the push goes, never from the shape of
 * the whole part. Three things can:
 * - a member squeezed along its length as a whole: a column, a leg under a top;
 * - a member bent the stiff way, whose squeezed edge can move aside: a strip or a bar on edge (Timoshenko and Gere, Theory of Elastic
 *   Stability, ch. 6: lateral buckling needs the bending to be about the stiffer way);
 * - a thin wall squeezed in its own plane: the toe of an angle, the flange of a channel, the wall of a tube (the same book, ch. 9).
 * What is merely bent the easy way (a strip lying flat, a sheet, a round or a square bar under a weight) is squeezed on one face and
 * stretched on the other, and has nowhere to fall over to.
 * Limits: a squeeze below 3 % of the hardest stress in the part counts as none, and a bar less than 1.1 times as deep as wide as square.
 * Null when nothing can. Otherwise whether a whole member is squeezed, and how wide the narrowest squeezed wall or edge is: a wall
 * wrinkles in waves about as long as it is wide, so the bricks that are to show it must be shorter than that.
 */
export function squeezeOf(solid: Solid, moved: Float64Array): { whole: boolean; width: number } | null {
  const spots = spotsOf(solid, moved);
  const size = (q: Spot) => Math.max(...q.s.map(Math.abs));
  const peak = new Float64Array(solid.grid.bricks.length);
  let most = 0;
  for (const q of spots) { const v = size(q); if (v > peak[q.b]) peak[q.b] = v; if (v > most) most = v; }
  if (!(most > 0)) return null;
  const least = EVEN_FLOOR * most;
  const cut = sections(solid, spots, least);
  let width = cut.deep;
  const { through, wide } = evenOut(solid, spots);
  for (const q of spots) {
    if (through[q.b] < 0) continue;
    // The hardest squeeze in the wall's plane: of its two ways, with the shear between them.
    const [u, v] = [0, 1, 2].filter((axis) => axis !== through[q.b]);
    const shear = q.s[WHERE.findIndex((pair) => pair.includes(u) && pair.includes(v))];
    const squeeze = Math.hypot((q.s[u] - q.s[v]) / 2, shear) - (q.s[u] + q.s[v]) / 2;
    if (squeeze > EVEN_SHARE * peak[q.b] && squeeze > least) width = Math.min(width, wide[q.b]);
  }
  const whole = cut.whole > least;
  return whole || Number.isFinite(width) ? { whole, width } : null;
}

/** Whether anything in the part can give way sideways at all. See `squeezeOf`. */
export const squeezedAlong = (solid: Solid, moved: Float64Array): boolean => squeezeOf(solid, moved) !== null;

/**
 * At some spots in each brick: slopes of the shapes and the push there. In a brick that is cut, only where there is something:
 * what the sums say about its empty corner means nothing.
 */
function spotsOf(solid: Solid, moved: Float64Array): Spot[] {
  const { points, grid } = solid;
  const spots: Spot[] = [];
  for (let b = 0; b < grid.bricks.length; b += 1) {
    const size = solid.size(b);
    const room = size[0] * size[1] * size[2];
    const list = grid.spots[b] ?? EIGHT;
    for (let q = 0; q < list.length; q += 4) {
      const w = list[q + 3] * room;
      const at = [list[q], list[q + 1], list[q + 2]];
      const [a, e, f] = at.map(shape);
      const [p, r, t] = at.map(slope);
      const d = new Float64Array(81);
      const g = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (let k = 0, m = 0; k < 3; k += 1) for (let j = 0; j < 3; j += 1) for (let i = 0; i < 3; i += 1, m += 1) {
        d[m * 3] = (p[i] * e[j] * f[k]) / size[0]; d[m * 3 + 1] = (a[i] * r[j] * f[k]) / size[1]; d[m * 3 + 2] = (a[i] * e[j] * t[k]) / size[2];
        const o = points[b * 27 + m] * 3;
        for (let u = 0; u < 3; u += 1) for (let v = 0; v < 3; v += 1) g[u * 3 + v] += moved[o + u] * d[m * 3 + v];
      }
      spots.push({ base: b * 27, d, s: stressOf(solid.stuff, [g[0], g[4], g[8], g[5] + g[7], g[2] + g[6], g[1] + g[3]]), b, at, w });
    }
  }
  return spots;
}

/**
 * The same, with whether its sums settled. Not settled, the number is at best a guess from above: whoever reads it must say that the check
 * could not be made, and never take it for the load.
 */
export function bucklesAt(solid: Solid, moved: Float64Array, solve: ReturnType<typeof solver>, rounds = 9, told: (share: number) => void = () => {}): { times: number; settled: boolean } {
  const { points, grid, count } = solid;
  const n = count * 3;
  const spots = spotsOf(solid, moved);
  for (const spot of spots) spot.s = spot.s.map((v) => v * spot.w);
  /** What the push adds to a small bend: positive where it makes it worse. */
  const worsen = (x: Float64Array): Float64Array => {
    const y = new Float64Array(n);
    spots.forEach(({ base, d, s }) => {
      for (let u = 0; u < 3; u += 1) {
        let [gx, gy, gz] = [0, 0, 0];
        for (let m = 0; m < 27; m += 1) { const v = x[points[base + m] * 3 + u]; gx += v * d[m * 3]; gy += v * d[m * 3 + 1]; gz += v * d[m * 3 + 2]; }
        const hx = s[0] * gx + s[5] * gy + s[4] * gz;
        const hy = s[5] * gx + s[1] * gy + s[3] * gz;
        const hz = s[4] * gx + s[3] * gy + s[2] * gz;
        for (let m = 0; m < 27; m += 1) y[points[base + m] * 3 + u] -= d[m * 3] * hx + d[m * 3 + 1] * hy + d[m * 3 + 2] * hz;
      }
    });
    return y;
  };
  const dot = (p: Float64Array, q: Float64Array) => { let sum = 0; for (let i = 0; i < n; i += 1) sum += p[i] * q[i]; return sum; };
  const basis: Float64Array[] = [];
  const stiff: Float64Array[] = [];
  const small: number[][] = [];
  // Starts from a smooth sideways lean with a little of every direction in it.
  let v = new Float64Array(n);
  const wide = Math.max(...grid.planes.map((list) => list[list.length - 1] - list[0]));
  for (let p = 0; p < count; p += 1) for (let i = 0; i < 3; i += 1) v[p * 3 + i] = Math.sin(1 + i * 2.1 + ((i + 1) * solid.places[p * 3] + (3 - i) * 1.3 * solid.places[p * 3 + 1] + (1.7 + i) * solid.places[p * 3 + 2]) / wide);
  v = solve.solve(v, 1e-3).x as Float64Array<ArrayBuffer>;
  told(1 / (rounds + 2));
  let [top, calm, settled] = [0, 0, false];
  for (let k = 0; k < rounds; k += 1) {
    const kv = new Float64Array(n);
    for (let twice = 0; twice < 2; twice += 1) basis.forEach((b, i) => { const c = dot(v, stiff[i]); for (let j = 0; j < n; j += 1) v[j] -= c * b[j]; });
    times(solid.stiff, v, kv);
    const length = Math.sqrt(dot(v, kv));
    // Nothing new to try: every way to bend has been looked at. Sums that ran wild are another matter.
    if (!(length > 0) || !Number.isFinite(length)) { settled = length === 0 && k > 0; break; }
    for (let j = 0; j < n; j += 1) { v[j] /= length; kv[j] /= length; }
    basis.push(v);
    stiff.push(kv);
    const worse = worsen(v);
    small.push(basis.map((b) => dot(b, worse)));
    const now = largest(small);
    // Settled: more rounds would say the same.
    calm = Math.abs(now - top) <= 0.004 * now ? calm + 1 : 0;
    top = now;
    settled = calm >= 2 || now === 0;
    if (k >= 3 && calm >= 2) break;
    if (k + 1 < rounds) v = solve.solve(worse, 1e-3).x as Float64Array<ArrayBuffer>;
    told((k + 2) / (rounds + 2));
  }
  return { times: top > 0 ? 1 / top : Number.isNaN(top) ? NaN : Infinity, settled: settled && Number.isFinite(top) };
}

/** The largest number that a small even table stands for (Jacobi's method). `rows` holds its lower half. */
function largest(rows: readonly number[][]): number {
  const size = rows.length;
  const m = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_, j) => rows[Math.max(i, j)][Math.min(i, j)]));
  for (let sweep = 0; sweep < 30; sweep += 1) for (let i = 0; i < size; i += 1) for (let j = i + 1; j < size; j += 1) {
    if (Math.abs(m[i][j]) < 1e-14) continue;
    const t = Math.atan2(2 * m[i][j], m[i][i] - m[j][j]) / 2;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    for (let k = 0; k < size; k += 1) { const [x, y] = [m[i][k], m[j][k]]; m[i][k] = c * x + s * y; m[j][k] = c * y - s * x; }
    for (let k = 0; k < size; k += 1) { const [x, y] = [m[k][i], m[k][j]]; m[k][i] = c * x + s * y; m[k][j] = c * y - s * x; }
  }
  return Math.max(0, ...m.map((row, i) => row[i]));
}
