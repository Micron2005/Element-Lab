import { times } from "./sparse";
import { stressOf, type Solid } from "./solid";
import type { solver } from "./sparse";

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
  const { points, grid, count } = solid;
  const n = count * 3;
  // At some spots in each brick: slopes of the shapes and the push there. In a brick that is cut, only where there is something:
  // what the sums say about its empty corner means nothing.
  const spots: { base: number; d: Float64Array; s: number[] }[] = [];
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
      spots.push({ base: b * 27, d, s: stressOf(solid.stuff, [g[0], g[4], g[8], g[5] + g[7], g[2] + g[6], g[1] + g[3]]).map((v) => v * w) });
    }
  }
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
  let [top, calm] = [0, 0];
  for (let k = 0; k < rounds; k += 1) {
    const kv = new Float64Array(n);
    for (let twice = 0; twice < 2; twice += 1) basis.forEach((b, i) => { const c = dot(v, stiff[i]); for (let j = 0; j < n; j += 1) v[j] -= c * b[j]; });
    times(solid.stiff, v, kv);
    const length = Math.sqrt(dot(v, kv));
    if (!(length > 0) || !Number.isFinite(length)) break;
    for (let j = 0; j < n; j += 1) { v[j] /= length; kv[j] /= length; }
    basis.push(v);
    stiff.push(kv);
    const worse = worsen(v);
    small.push(basis.map((b) => dot(b, worse)));
    const now = largest(small);
    // Settled: more rounds would say the same.
    calm = Math.abs(now - top) <= 0.004 * now ? calm + 1 : 0;
    top = now;
    if (k >= 3 && calm >= 2) break;
    if (k + 1 < rounds) v = solve.solve(worse, 1e-3).x as Float64Array<ArrayBuffer>;
    told((k + 2) / (rounds + 2));
  }
  return top > 0 ? 1 / top : Infinity;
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
