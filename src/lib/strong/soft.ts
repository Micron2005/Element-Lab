import type { Vec } from "../build/types";
import { findBrick, movedAt, spread, WHOLE, type Skin, type Solid } from "./solid";
import { solver, times, type Blocks } from "./sparse";

/**
 * Rubbery materials bend and stretch so far that their new shape decides what happens next. So the load goes on in steps, and after each step
 * everything is worked out again on the bent shape. The material: twice the stiffness `at(i)` for how far it is stretched, and hard to squeeze smaller.
 */
export interface Rubber { slip: (stretched: number) => [value: number, change: number]; /** Work it takes to get there, N·mm per mm³. */ work: (stretched: number) => number; bulk: number; /** Slip stiffness to begin with. */ first: number }
/** TPU 95A from its maker's stress at 0, 100, 200, 300 and 400 % stretch: 33.6 MPa stiff at first, then 11.1, 15, 21 and 25.8 MPa of pull. */
export function tpu(left = 1): Rubber {
  const [low, more, over] = [5.35 * left, 6.5 * left, 0.47];
  return { first: low + more, bulk: 5 * (low + more), work: (i) => { const x = Math.max(0, i - 3); return (low * x + more * over * Math.log(1 + x / over)) / 2; }, slip: (i) => { const x = Math.max(0, i - 3); return [low + more / (1 + x / over), x > 0 ? -more / over / (1 + x / over) ** 2 : -more / over]; } };
}

const N = 27;
const shape = (t: number) => [(1 - t) * (1 - 2 * t), 4 * t * (1 - t), t * (2 * t - 1)];
const slope = (t: number) => [4 * t - 3, 4 - 8 * t, 4 * t - 1];
function slopes(u: number, v: number, w: number, size: Vec): Float64Array {
  const d = new Float64Array(81);
  const [a, b, c, p, q, r] = [shape(u), shape(v), shape(w), slope(u), slope(v), slope(w)];
  for (let k = 0, m = 0; k < 3; k += 1) for (let j = 0; j < 3; j += 1) for (let i = 0; i < 3; i += 1, m += 1) { d[m * 3] = (p[i] * b[j] * c[k]) / size[0]; d[m * 3 + 1] = (a[i] * q[j] * c[k]) / size[1]; d[m * 3 + 2] = (a[i] * b[j] * r[k]) / size[2]; }
  return d;
}
const PAIRS = [[0, 0], [1, 1], [2, 2], [1, 2], [0, 2], [0, 1]];

/** Inner push for a deformation F (3 by 3, rows), and how it changes. Null when it is turned inside out. */
export function law(rubber: Rubber, F: Float64Array, wantsChange: boolean): { S: number[]; D: Float64Array } | null {
  const J = F[0] * (F[4] * F[8] - F[5] * F[7]) - F[1] * (F[3] * F[8] - F[5] * F[6]) + F[2] * (F[3] * F[7] - F[4] * F[6]);
  if (!(J > 0)) return null;
  const C = PAIRS.map(([i, j]) => F[i] * F[j] + F[3 + i] * F[3 + j] + F[6 + i] * F[6 + j]);
  const [xx, yy, zz, yz, xz, xy] = C;
  const j2 = J * J;
  const B = [(yy * zz - yz * yz) / j2, (xx * zz - xz * xz) / j2, (xx * yy - xy * xy) / j2, (xy * xz - xx * yz) / j2, (xy * yz - yy * xz) / j2, (yz * xz - zz * xy) / j2];
  const a = J ** (-2 / 3);
  const i1 = xx + yy + zz;
  const [m, change] = rubber.slip(a * i1);
  const I = [1, 1, 1, 0, 0, 0];
  const Z = B.map((b, i) => a * (I[i] - (i1 / 3) * b));
  const p = (rubber.bulk * (J * J - 1)) / 2;
  const S = Z.map((z, i) => m * z + p * B[i]);
  const D = new Float64Array(36);
  if (wantsChange) {
    const full = [[B[0], B[5], B[4]], [B[5], B[1], B[3]], [B[4], B[3], B[2]]];
    const v = rubber.bulk * J * J;
    for (let r = 0; r < 6; r += 1) for (let s = r; s < 6; s += 1) {
      const [i, j] = PAIRS[r];
      const [k, l] = PAIRS[s];
      const bb = (full[i][k] * full[j][l] + full[i][l] * full[j][k]) / 2;
      const iso = 2 * change * Z[r] * Z[s] + 2 * m * a * (-(I[r] * B[s] + B[r] * I[s]) / 3 + (i1 / 9) * B[r] * B[s] + (i1 / 3) * bb);
      D[r * 6 + s] = D[s * 6 + r] = iso + v * B[r] * B[s] - 2 * p * bb;
    }
  }
  return { S, D };
}

export interface Bent {
  /** Share of the whole load. */
  share: number;
  moved: Float64Array;
}

/**
 * `solid` still without what holds it; `held` the same rows with only that in it. `late` is asked again and again how much of the push is on
 * (1 = all that was asked about) and says when nobody waits any longer: then what was found so far is the answer.
 */
export function bendFar(solid: Solid, held: Blocks, force: Float64Array, own: Float64Array, rubber: Rubber, shares: readonly number[], told: (step: Bent) => boolean | void = () => {}, late: (done: number) => boolean = () => false): { steps: Bent[]; stopped: "wild" | "late" | null } {
  const { points, count, grid } = solid;
  const n = count * 3;
  const bricks = grid.bricks.length;
  const cache = Array.from({ length: bricks }, (_, b) => {
    const size = solid.size(b);
    const spots = grid.spots[b] ?? WHOLE;
    // A little of the empty part stays, so that no corner hangs loose. It has to stay soft however far it moves, so it is taken as a plain spring.
    const every: { d: Float64Array; w: number }[] = [];
    const known = grid.spots[b] ? null : `${size.map((v) => v.toPrecision(8))}`;
    if (known && shared.has(known)) return shared.get(known)!;
    for (let q = 0; q < spots.length; q += 4) every.push({ d: slopes(spots[q], spots[q + 1], spots[q + 2], size), w: spots[q + 3] * size[0] * size[1] * size[2] });
    if (known) shared.set(known, every);
    return every;
  });
  shared.clear();
  const trace = 2e-3 * rubber.first;
  const loose = Array.from({ length: bricks }, (_, b) => {
    if (!grid.spots[b]) return null;
    const size = solid.size(b);
    const out = new Float64Array(N * N);
    for (let q = 0; q < WHOLE.length; q += 4) { const d = slopes(WHOLE[q], WHOLE[q + 1], WHOLE[q + 2], size); const w = WHOLE[q + 3] * size[0] * size[1] * size[2] * trace; for (let i = 0; i < N; i += 1) for (let j = 0; j < N; j += 1) out[i * N + j] += w * (d[i * 3] * d[j * 3] + d[i * 3 + 1] * d[j * 3 + 1] + d[i * 3 + 2] * d[j * 3 + 2]); }
    return out;
  });
  const F = new Float64Array(9);
  const table = new Float64Array(6561);
  const L = new Float64Array(N * 18);
  const DL = new Float64Array(N * 18);
  const foreseen = ({ y, move }: { y: Float64Array; move: Float64Array }, d: Float64Array, base: number): number[] | null => {
    const f = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const g = new Float64Array(9);
    for (let m = 0; m < N; m += 1) { const p = points[base + m] * 3; for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) { f[i * 3 + j] += y[p + i] * d[m * 3 + j]; g[i * 3 + j] += move[p + i] * d[m * 3 + j]; } }
    const at = law(rubber, f, true);
    if (!at) return null;
    const dE = PAIRS.map(([i, j]) => { let s = 0; for (let k = 0; k < 3; k += 1) s += i === j ? f[k * 3 + i] * g[k * 3 + i] : f[k * 3 + i] * g[k * 3 + j] + f[k * 3 + j] * g[k * 3 + i]; return s; });
    return at.S.map((s, r) => { let sum = s; for (let k = 0; k < 6; k += 1) sum += at.D[r * 6 + k] * dE[k]; return sum; });
  };
  /** What the bent shape pushes back with, and if wanted how that changes. */
  const inner = (x: Float64Array, to: Blocks | null, from?: { y: Float64Array; move: Float64Array }): Float64Array | null => {
    const back = new Float64Array(n);
    times(held, x, back);
    if (to) to.val.set(held.val);
    for (let b = 0; b < bricks; b += 1) {
      const base = b * N;
      if (to) table.fill(0);
      for (const { d, w } of cache[b]) {
        F.fill(0);
        F[0] = F[4] = F[8] = 1;
        for (let m = 0; m < N; m += 1) { const p = points[base + m] * 3; for (let i = 0; i < 3; i += 1) { const v = x[p + i]; F[i * 3] += v * d[m * 3]; F[i * 3 + 1] += v * d[m * 3 + 1]; F[i * 3 + 2] += v * d[m * 3 + 2]; } }
        const found = law(rubber, F, to !== null);
        if (!found) return null;
        const { S, D } = found;
        // How the push turns with the shape is taken from what the last step foresaw, not from what it found: far fewer steps are needed
        // for slender things (mixed integration points, Magisano, Leonetti and Garcea, 2017).
        const T = from ? foreseen(from, d, base) ?? S : S;
        for (let m = 0; m < N; m += 1) {
          const [dx, dy, dz] = [d[m * 3], d[m * 3 + 1], d[m * 3 + 2]];
          const p = points[base + m] * 3;
          for (let i = 0; i < 3; i += 1) {
            const [f0, f1, f2] = [F[i * 3], F[i * 3 + 1], F[i * 3 + 2]];
            const o = m * 18 + i;
            L[o] = f0 * dx; L[o + 3] = f1 * dy; L[o + 6] = f2 * dz; L[o + 9] = f1 * dz + f2 * dy; L[o + 12] = f0 * dz + f2 * dx; L[o + 15] = f0 * dy + f1 * dx;
            back[p + i] += w * (L[o] * S[0] + L[o + 3] * S[1] + L[o + 6] * S[2] + L[o + 9] * S[3] + L[o + 12] * S[4] + L[o + 15] * S[5]);
          }
        }
        if (!to) continue;
        for (let m = 0; m < N; m += 1) for (let r = 0; r < 6; r += 1) for (let i = 0; i < 3; i += 1) { let sum = 0; for (let s = 0; s < 6; s += 1) sum += D[r * 6 + s] * L[m * 18 + s * 3 + i]; DL[m * 18 + r * 3 + i] = sum * w; }
        for (let m = 0; m < N; m += 1) for (let o = m; o < N; o += 1) {
          const [ax, ay, az, bx, by, bz] = [d[m * 3], d[m * 3 + 1], d[m * 3 + 2], d[o * 3], d[o * 3 + 1], d[o * 3 + 2]];
          const geo = w * (ax * (T[0] * bx + T[5] * by + T[4] * bz) + ay * (T[5] * bx + T[1] * by + T[3] * bz) + az * (T[4] * bx + T[3] * by + T[2] * bz));
          for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) {
            let sum = i === j ? geo : 0;
            for (let r = 0; r < 6; r += 1) sum += L[m * 18 + r * 3 + i] * DL[o * 18 + r * 3 + j];
            table[(m * 3 + i) * 81 + o * 3 + j] += sum;
            if (o !== m) table[(o * 3 + j) * 81 + m * 3 + i] += sum;
          }
        }
      }
      const soft = loose[b];
      if (soft) for (let m = 0; m < N; m += 1) for (let o = 0; o < N; o += 1) {
        const k = soft[m * N + o];
        for (let i = 0; i < 3; i += 1) { back[points[base + m] * 3 + i] += k * x[points[base + o] * 3 + i]; if (to) table[(m * 3 + i) * 81 + o * 3 + i] += k; }
      }
      if (to) spread(to, points, b, table);
    }
    return back;
  };
  const spare = new Float64Array(n);
  /** Work it took to bend everything this far. Infinity when something is turned inside out. */
  const stored = (x: Float64Array): number => {
    let sum = 0;
    for (let b = 0; b < bricks; b += 1) {
      const base = b * N;
      for (const { d, w } of cache[b]) {
        F.fill(0);
        F[0] = F[4] = F[8] = 1;
        for (let m = 0; m < N; m += 1) { const p = points[base + m] * 3; for (let i = 0; i < 3; i += 1) { const v = x[p + i]; F[i * 3] += v * d[m * 3]; F[i * 3 + 1] += v * d[m * 3 + 1]; F[i * 3 + 2] += v * d[m * 3 + 2]; } }
        const J = F[0] * (F[4] * F[8] - F[5] * F[7]) - F[1] * (F[3] * F[8] - F[5] * F[6]) + F[2] * (F[3] * F[7] - F[4] * F[6]);
        if (!(J > 0)) return Infinity;
        let all = 0;
        for (let i = 0; i < 9; i += 1) all += F[i] * F[i];
        sum += w * (rubber.work(J ** (-2 / 3) * all) + (rubber.bulk / 4) * (J * J - 1 - 2 * Math.log(J)));
      }
      const soft = loose[b];
      if (soft) for (let m = 0; m < N; m += 1) for (let o = 0; o < N; o += 1) for (let i = 0; i < 3; i += 1) sum += (soft[m * N + o] / 2) * x[points[base + m] * 3 + i] * x[points[base + o] * 3 + i];
    }
    return sum;
  };
  const tangent: Blocks = { ...held, val: new Float64Array(held.val.length) };
  const steps: Bent[] = [];
  let x = new Float64Array(n);
  let done = 0;
  let step = shares[0];
  let last: { x: Float64Array; share: number } | null = null;
  for (const goal of shares) {
    while (done < goal - 1e-9) {
      // Only as long as somebody is willing to wait.
      if (late(done)) return { steps, stopped: "late" };
      const want = Math.min(goal, done + step);
      const load = new Float64Array(n);
      for (let i = 0; i < n; i += 1) load[i] = own[i] + want * force[i];
      /** Work stored in the bent shape, less what the load has done: at rest it is as small as it can be. */
      const work = (z: Float64Array): number => {
        times(held, z, spare);
        let sum = 0;
        for (let i = 0; i < n; i += 1) sum += z[i] * (spare[i] / 2 - load[i]);
        return sum + stored(z);
      };
      // Goes on the way it was going, if that is no worse than starting from where it is.
      const now0 = work(x);
      let y = x;
      let now = now0;
      let ahead: { y: Float64Array; move: Float64Array } | undefined;
      if (last && done > last.share) {
        const z = new Float64Array(n);
        const k = Math.min(1.5, (want - done) / (done - last.share));
        for (let i = 0; i < n; i += 1) z[i] = x[i] + k * (x[i] - last.x[i]);
        const w = work(z);
        if (w < now) { ahead = { y: x, move: z.map((v, i) => v - x[i]) }; y = z; now = w; }
      }
      let good = false;
      // First with long strides, which nearly always works. If it runs wild, once more with care: each stride has to lower the work.
      for (const careful of [false, true]) {
        if (good) break;
        if (careful) [y, now] = [x, now0];
        let from = careful ? undefined : ahead;
        for (let round = 0; round < (careful ? 30 : 12); round += 1) {
          if (late(done)) return { steps, stopped: "late" };
          const back = inner(y, tangent, from);
          if (!back) break;
          const rest = load.map((v, i) => v - back[i]);
          const { x: move } = solver(tangent, solid.ways).solve(rest, 0.01);
          let push = 0;
          for (let i = 0; i < n; i += 1) push += rest[i] * move[i];
          if (Math.abs(push) < 1e-6 * Math.abs(now)) { good = now <= now0 + 1e-6 * Math.abs(now0); break; }
          if (careful && !(push > 0)) break;
          let next: Float64Array<ArrayBuffer> | null = null;
          for (let tries = 0, part = 1; tries < 10; tries += 1, part /= 2) {
            const z = new Float64Array(n);
            for (let i = 0; i < n; i += 1) z[i] = y[i] + part * move[i];
            const w = work(z);
            if (!(careful ? w <= now - 1e-4 * part * push : w < Math.abs(now0) * 1000)) continue;
            next = z;
            now = w;
            from = careful ? undefined : { y, move: part === 1 ? move : move.map((v) => v * part) };
            break;
          }
          if (!next) { good = careful && push < 1e-4 * Math.abs(now); break; }
          y = next;
        }
      }
      if (!good) {
        step /= 2.5;
        if (step < shares[0] / 40) return { steps, stopped: "wild" };
        continue;
      }
      last = { x, share: done };
      x = y;
      done = want;
      step *= 1.6;
    }
    steps.push({ share: goal, moved: x });
    // Whoever asked may have seen enough.
    if (told(steps[steps.length - 1]) === false) break;
  }
  return { steps, stopped: null };
}
const shared = new Map<string, { d: Float64Array; w: number }[]>();

const G2 = [0.5 - Math.sqrt(1 / 12), 0.5 + Math.sqrt(1 / 12)];
/** Pull per mm² of the unbent part, at each of these spots: strongest pull in any direction, the pull through a layer, and how far it is stretched (1 = not at all). */
export function pullAt(solid: Solid, moved: Float64Array, rubber: Rubber, skin: readonly Pick<Skin, "at" | "out">[], up: number): { pull: number; layer: number; stretch: number; moved: Vec }[] {
  const all = new Float64Array(solid.count * 9);
  const weight = new Float64Array(solid.count);
  for (let b = 0; b < solid.grid.bricks.length; b += 1) {
    const s = solid.size(b);
    const g = new Float64Array(72);
    for (let q = 0; q < 8; q += 1) { const d = slopes(G2[q & 1], G2[(q >> 1) & 1], G2[q >> 2], s); for (let m = 0; m < N; m += 1) { const p = solid.points[b * N + m] * 3; for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) g[q * 9 + i * 3 + j] += moved[p + i] * d[m * 3 + j]; } }
    const w = solid.grid.filled[b] ** 2 * s[0] * s[1] * s[2];
    for (let c = 0; c < 8; c += 1) {
      const p = solid.points[b * N + (c & 1) * 2 + ((c >> 1) & 1) * 6 + (c >> 2) * 18];
      weight[p] += w;
      for (let q = 0; q < 8; q += 1) { let f = w; for (let i = 0; i < 3; i += 1) f *= ((c >> i) & 1) === ((q >> i) & 1) ? (1 + Math.sqrt(3)) / 2 : (1 - Math.sqrt(3)) / 2; for (let i = 0; i < 9; i += 1) all[p * 9 + i] += f * g[q * 9 + i]; }
    }
  }
  return skin.map(({ at, out }) => {
    const found = findBrick(solid, at, out);
    if (!found) return { pull: 0, layer: 0, stretch: 1, moved: [0, 0, 0] as Vec };
    const { b, u } = found;
    const F = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    for (let c = 0; c < 8; c += 1) { const p = solid.points[b * N + (c & 1) * 2 + ((c >> 1) & 1) * 6 + (c >> 2) * 18]; const f = (c & 1 ? u[0] : 1 - u[0]) * ((c >> 1) & 1 ? u[1] : 1 - u[1]) * (c >> 2 ? u[2] : 1 - u[2]); if (weight[p]) for (let i = 0; i < 9; i += 1) F[i] += (f * all[p * 9 + i]) / weight[p]; }
    const where = movedAt(solid, moved, found);
    const S = law(rubber, F, false)?.S;
    if (!S) return { pull: 0, layer: 0, stretch: 1, moved: where };
    const s = [[S[0], S[5], S[4]], [S[5], S[1], S[3]], [S[4], S[3], S[2]]];
    const P = [0, 1, 2].map((i) => [0, 1, 2].map((j) => F[i * 3] * s[0][j] + F[i * 3 + 1] * s[1][j] + F[i * 3 + 2] * s[2][j]));
    /** The strongest direction of a table, and how strong. */
    const top = (M: number[][]): number => { let v = [0.6, 0.5, 0.62]; let l = 0; for (let k = 0; k < 30; k += 1) { const w = M.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]); const back = [0, 1, 2].map((j) => M[0][j] * w[0] + M[1][j] * w[1] + M[2][j] * w[2]); l = Math.hypot(...back); if (!l) return 0; v = back.map((n) => n / l); } return Math.sqrt(l); };
    const G = [[F[0], F[1], F[2]], [F[3], F[4], F[5]], [F[6], F[7], F[8]]];
    // A squash in one direction shows as a push, which rubber takes well: only what pulls apart counts.
    const pulls = S[0] + S[1] + S[2];
    return { pull: top(P) * (pulls < 0 ? 0.35 : 1), layer: up < 0 || S[up] < 0 ? 0 : Math.hypot(P[0][up], P[1][up], P[2][up]), stretch: top(G), moved: where };
  });
}
