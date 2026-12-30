/**
 * Solves the large, mostly empty sets of equations that come out of cutting a solid into blocks.
 * Rows are kept in square groups: three directions for each point, six ways to move for each lump of points.
 * Method: conjugate gradients, helped by smoothed aggregation (Vaněk, Mandel and Brezina, 1996), which first solves for lumps
 * that move as stiff pieces and then refines.
 */
export interface Blocks {
  /** Rows and columns, counted in groups. */
  rows: number;
  cols: number;
  /** Size of a group down and across. */
  r: number;
  c: number;
  start: Int32Array;
  col: Int32Array;
  val: Float64Array;
}

export function times(a: Blocks, x: Float64Array, y: Float64Array, val: Float64Array | Float32Array = a.val): void {
  const { r, c, start, col } = a;
  if (r === 3 && c === 3) {
    for (let i = 0; i < a.rows; i += 1) {
      let s0 = 0, s1 = 0, s2 = 0;
      for (let k = start[i], p = k * 9; k < start[i + 1]; k += 1, p += 9) {
        const j = col[k] * 3;
        const x0 = x[j], x1 = x[j + 1], x2 = x[j + 2];
        s0 += val[p] * x0 + val[p + 1] * x1 + val[p + 2] * x2;
        s1 += val[p + 3] * x0 + val[p + 4] * x1 + val[p + 5] * x2;
        s2 += val[p + 6] * x0 + val[p + 7] * x1 + val[p + 8] * x2;
      }
      y[i * 3] = s0; y[i * 3 + 1] = s1; y[i * 3 + 2] = s2;
    }
    return;
  }
  for (let i = 0; i < a.rows; i += 1) for (let u = 0; u < r; u += 1) {
    let sum = 0;
    for (let k = start[i]; k < start[i + 1]; k += 1) {
      const p = k * r * c + u * c;
      const j = col[k] * c;
      for (let v = 0; v < c; v += 1) sum += val[p + v] * x[j + v];
    }
    y[i * r + u] = sum;
  }
}

function flipped(a: Blocks): Blocks {
  const start = new Int32Array(a.cols + 1);
  for (const j of a.col) start[j + 1] += 1;
  for (let j = 0; j < a.cols; j += 1) start[j + 1] += start[j];
  const next = start.slice();
  const col = new Int32Array(a.col.length);
  const val = new Float64Array(a.val.length);
  const size = a.r * a.c;
  for (let i = 0; i < a.rows; i += 1) for (let k = a.start[i]; k < a.start[i + 1]; k += 1) {
    const to = next[a.col[k]]++;
    col[to] = i;
    for (let u = 0; u < a.r; u += 1) for (let v = 0; v < a.c; v += 1) val[to * size + v * a.r + u] = a.val[k * size + u * a.c + v];
  }
  return { rows: a.cols, cols: a.rows, r: a.c, c: a.r, start, col, val };
}

function product(a: Blocks, b: Blocks): Blocks {
  const start = new Int32Array(a.rows + 1);
  const seen = new Int32Array(b.cols).fill(-1);
  for (let i = 0; i < a.rows; i += 1) {
    let count = 0;
    for (let k = a.start[i]; k < a.start[i + 1]; k += 1) for (let m = b.start[a.col[k]]; m < b.start[a.col[k] + 1]; m += 1) if (seen[b.col[m]] !== i) { seen[b.col[m]] = i; count += 1; }
    start[i + 1] = start[i] + count;
  }
  const { r, c: inner } = a;
  const { c } = b;
  const size = r * c;
  const col = new Int32Array(start[a.rows]);
  const val = new Float64Array(start[a.rows] * size);
  const at = new Int32Array(b.cols).fill(-1);
  for (let i = 0; i < a.rows; i += 1) {
    let end = start[i];
    for (let k = a.start[i]; k < a.start[i + 1]; k += 1) {
      const p = k * r * inner;
      for (let m = b.start[a.col[k]]; m < b.start[a.col[k] + 1]; m += 1) {
        const j = b.col[m];
        if (at[j] < start[i]) { at[j] = end; col[end++] = j; }
        const to = at[j] * size;
        const q = m * inner * c;
        for (let u = 0; u < r; u += 1) for (let w = 0; w < inner; w += 1) {
          const f = a.val[p + u * inner + w];
          if (f !== 0) for (let v = 0; v < c; v += 1) val[to + u * c + v] += f * b.val[q + w * c + v];
        }
      }
    }
  }
  return { rows: a.rows, cols: b.cols, r, c, start, col, val };
}

/** Turns a small square group round (its inverse). Ways to move that nothing holds stay put. */
function inverted(from: Float64Array, at: number, n: number, out: Float64Array): void {
  const m = new Float64Array(n * n * 2);
  let top = 0;
  for (let i = 0; i < n; i += 1) { for (let j = 0; j < n; j += 1) m[i * 2 * n + j] = from[at + i * n + j]; m[i * 2 * n + n + i] = 1; top = Math.max(top, Math.abs(from[at + i * n + i])); }
  for (let i = 0; i < n; i += 1) {
    const pivot = m[i * 2 * n + i];
    if (!(Math.abs(pivot) > 1e-12 * top)) { for (let j = 0; j < 2 * n; j += 1) m[i * 2 * n + j] = 0; for (let k = 0; k < n; k += 1) { m[k * 2 * n + i] = 0; m[k * 2 * n + n + i] = 0; } continue; }
    for (let j = 0; j < 2 * n; j += 1) m[i * 2 * n + j] /= pivot;
    for (let k = 0; k < n; k += 1) if (k !== i) { const f = m[k * 2 * n + i]; if (f) for (let j = 0; j < 2 * n; j += 1) m[k * 2 * n + j] -= f * m[i * 2 * n + j]; }
  }
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) out[at + i * n + j] = m[i * 2 * n + n + j];
}

interface Level { a: Blocks; quick: Float32Array; turned: Float64Array; p?: Blocks; back?: Blocks; x: Float64Array; b: Float64Array; rest: Float64Array }
export interface Solver { solve: (b: Float64Array, exact?: number, start?: Float64Array) => { x: Float64Array; rounds: number; left: number } }

const STRONG = 0.06;
const SMALL = 700;
/** Lumps points that hold each other firmly. Returns the lump of every point. */
function lumps(a: Blocks): { of: Int32Array; count: number } {
  const size = a.r * a.r;
  const norm = new Float64Array(a.col.length);
  const own = new Float64Array(a.rows);
  for (let i = 0; i < a.rows; i += 1) for (let k = a.start[i]; k < a.start[i + 1]; k += 1) {
    let sum = 0;
    for (let p = k * size; p < (k + 1) * size; p += 1) sum += a.val[p] ** 2;
    norm[k] = Math.sqrt(sum);
    if (a.col[k] === i) own[i] = norm[k];
  }
  const firm = (i: number, k: number) => a.col[k] !== i && norm[k] > STRONG * Math.sqrt(own[i] * own[a.col[k]]);
  const of = new Int32Array(a.rows).fill(-1);
  let count = 0;
  for (let i = 0; i < a.rows; i += 1) {
    if (of[i] >= 0) continue;
    let free = true;
    let friends = 0;
    for (let k = a.start[i]; k < a.start[i + 1] && free; k += 1) if (firm(i, k)) { friends += 1; if (of[a.col[k]] >= 0) free = false; }
    if (!free || friends < 2) continue;
    of[i] = count;
    for (let k = a.start[i]; k < a.start[i + 1]; k += 1) if (firm(i, k)) of[a.col[k]] = count;
    count += 1;
  }
  const first = of.slice();
  for (let i = 0; i < a.rows; i += 1) if (of[i] < 0) {
    let best = 0;
    for (let k = a.start[i]; k < a.start[i + 1]; k += 1) if (a.col[k] !== i && first[a.col[k]] >= 0 && norm[k] / Math.sqrt(own[a.col[k]]) > best) { best = norm[k] / Math.sqrt(own[a.col[k]]); of[i] = first[a.col[k]]; }
  }
  for (let i = 0; i < a.rows; i += 1) if (of[i] < 0) {
    of[i] = count;
    for (let k = a.start[i]; k < a.start[i + 1]; k += 1) if (of[a.col[k]] < 0) of[a.col[k]] = count;
    count += 1;
  }
  return { of, count };
}

/** `ways`: how every row moves when the whole thing moves as one stiff piece (six columns). */
export function solver(a0: Blocks, ways0: Float64Array): Solver {
  const levels: Level[] = [];
  let a = a0;
  let ways = ways0;
  const M = 6;
  for (;;) {
    const n = a.rows * a.r;
    const size = a.r * a.r;
    const turned = new Float64Array(a.rows * size);
    for (let i = 0; i < a.rows; i += 1) for (let k = a.start[i]; k < a.start[i + 1]; k += 1) if (a.col[k] === i) for (let p = 0; p < size; p += 1) turned[i * size + p] = a.val[k * size + p];
    for (let i = 0; i < a.rows; i += 1) inverted(turned, i * size, a.r, turned);
    const level: Level = { a, quick: Float32Array.from(a.val), turned, x: new Float64Array(n), b: new Float64Array(n), rest: new Float64Array(n) };
    levels.push(level);
    if (n <= SMALL || levels.length > 6) break;
    const { of, count } = lumps(a);
    if (count * M > n * 0.7) break;
    // Every lump moves as a stiff piece: its ways to move, made square to each other.
    const members: number[][] = Array.from({ length: count }, () => []);
    of.forEach((lump, i) => members[lump].push(i));
    const rough: Blocks = { rows: a.rows, cols: count, r: a.r, c: M, start: Int32Array.from({ length: a.rows + 1 }, (_, i) => i), col: of, val: new Float64Array(n * M) };
    const next = new Float64Array(count * M * M);
    members.forEach((list, lump) => {
      const q = Array.from({ length: M }, (_, way) => Float64Array.from(list.flatMap((i) => Array.from({ length: a.r }, (_, u) => ways[(i * a.r + u) * M + way]))));
      for (let j = 0; j < M; j += 1) {
        const before = Math.sqrt(q[j].reduce((sum, v) => sum + v * v, 0));
        for (let twice = 0; twice < 2; twice += 1) for (let i = 0; i < j; i += 1) {
          let d = 0;
          for (let k = 0; k < q[j].length; k += 1) d += q[i][k] * q[j][k];
          next[(lump * M + i) * M + j] += d;
          for (let k = 0; k < q[j].length; k += 1) q[j][k] -= d * q[i][k];
        }
        const length = Math.sqrt(q[j].reduce((sum, v) => sum + v * v, 0));
        if (length > 1e-8 * before && length > 0) { next[(lump * M + j) * M + j] = length; for (let k = 0; k < q[j].length; k += 1) q[j][k] /= length; } else q[j].fill(0);
      }
      list.forEach((i, at) => { for (let u = 0; u < a.r; u += 1) for (let way = 0; way < M; way += 1) rough.val[(i * a.r + u) * M + way] = q[way][at * a.r + u]; });
    });
    // Smoothed by one step, so that lumps bend into each other.
    const v = new Float64Array(n).map((_, i) => Math.sin(i * 12.9898 + 1));
    const w = new Float64Array(n);
    const turn = (from: Float64Array, to: Float64Array) => { for (let i = 0; i < a.rows; i += 1) for (let u = 0; u < a.r; u += 1) { let sum = 0; for (let k = 0; k < a.r; k += 1) sum += turned[i * size + u * a.r + k] * from[i * a.r + k]; to[i * a.r + u] = sum; } };
    let most = 1;
    for (let k = 0; k < 12; k += 1) {
      times(a, v, w);
      turn(w, v);
      most = Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
      for (let i = 0; i < n; i += 1) v[i] /= most;
    }
    const step = 4 / 3 / (most * 1.05);
    const p = product(a, rough);
    const block = new Float64Array(a.r * M);
    for (let i = 0; i < a.rows; i += 1) for (let k = p.start[i]; k < p.start[i + 1]; k += 1) {
      const at = k * a.r * M;
      for (let u = 0; u < a.r; u += 1) for (let way = 0; way < M; way += 1) { let sum = 0; for (let j = 0; j < a.r; j += 1) sum += turned[i * size + u * a.r + j] * p.val[at + j * M + way]; block[u * M + way] = sum; }
      for (let j = 0; j < a.r * M; j += 1) p.val[at + j] = (p.col[k] === of[i] ? rough.val[i * a.r * M + j] : 0) - step * block[j];
    }
    level.p = p;
    level.back = flipped(p);
    a = product(level.back, product(a, p));
    ways = next;
  }
  const last = levels[levels.length - 1];
  const n = last.a.rows * last.a.r;
  // The smallest set is solved outright (Cholesky).
  const full = n <= 4000 ? new Float64Array(n * n) : null;
  if (full) {
    const { a: end } = last;
    for (let i = 0; i < end.rows; i += 1) for (let k = end.start[i]; k < end.start[i + 1]; k += 1) for (let u = 0; u < end.r; u += 1) for (let v = 0; v < end.r; v += 1) full[(i * end.r + u) * n + end.col[k] * end.r + v] = end.val[k * end.r * end.r + u * end.r + v];
    let top = 0;
    for (let i = 0; i < n; i += 1) top = Math.max(top, full[i * n + i]);
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j <= i; j += 1) {
        let sum = full[i * n + j];
        for (let k = 0; k < j; k += 1) sum -= full[i * n + k] * full[j * n + k];
        if (i === j) full[i * n + i] = sum > 1e-13 * top ? Math.sqrt(sum) : Infinity;
        else full[i * n + j] = full[j * n + j] === Infinity ? 0 : sum / full[j * n + j];
      }
    }
  }
  /** One pass that settles each group in turn, forwards or backwards. */
  const sweep = ({ a: m, quick: val, turned }: Level, b: Float64Array, x: Float64Array, forward: boolean) => {
    const { r, start, col } = m;
    const sum = new Float64Array(r);
    for (let step = 0; step < m.rows; step += 1) {
      const i = forward ? step : m.rows - 1 - step;
      if (r === 3) {
        let s0 = b[i * 3], s1 = b[i * 3 + 1], s2 = b[i * 3 + 2];
        for (let k = start[i], p = k * 9; k < start[i + 1]; k += 1, p += 9) {
          if (col[k] === i) continue;
          const j = col[k] * 3;
          const x0 = x[j], x1 = x[j + 1], x2 = x[j + 2];
          s0 -= val[p] * x0 + val[p + 1] * x1 + val[p + 2] * x2;
          s1 -= val[p + 3] * x0 + val[p + 4] * x1 + val[p + 5] * x2;
          s2 -= val[p + 6] * x0 + val[p + 7] * x1 + val[p + 8] * x2;
        }
        const q = i * 9;
        x[i * 3] = turned[q] * s0 + turned[q + 1] * s1 + turned[q + 2] * s2;
        x[i * 3 + 1] = turned[q + 3] * s0 + turned[q + 4] * s1 + turned[q + 5] * s2;
        x[i * 3 + 2] = turned[q + 6] * s0 + turned[q + 7] * s1 + turned[q + 8] * s2;
        continue;
      }
      for (let u = 0; u < r; u += 1) sum[u] = b[i * r + u];
      for (let k = start[i]; k < start[i + 1]; k += 1) {
        if (col[k] === i) continue;
        for (let u = 0; u < r; u += 1) for (let v = 0; v < r; v += 1) sum[u] -= val[(k * r + u) * r + v] * x[col[k] * r + v];
      }
      for (let u = 0; u < r; u += 1) { let s = 0; for (let v = 0; v < r; v += 1) s += turned[(i * r + u) * r + v] * sum[v]; x[i * r + u] = s; }
    }
  };
  const cycle = (depth: number) => {
    const level = levels[depth];
    const { x, b, rest } = level;
    if (depth === levels.length - 1) {
      if (!full) { x.fill(0); sweep(level, b, x, true); sweep(level, b, x, false); return; }
      for (let i = 0; i < n; i += 1) { let s = b[i]; for (let k = 0; k < i; k += 1) s -= full[i * n + k] * x[k]; x[i] = full[i * n + i] === Infinity ? 0 : s / full[i * n + i]; }
      for (let i = n - 1; i >= 0; i -= 1) { let s = x[i]; for (let k = i + 1; k < n; k += 1) s -= full[k * n + i] * x[k]; x[i] = full[i * n + i] === Infinity ? 0 : s / full[i * n + i]; }
      return;
    }
    x.fill(0);
    sweep(level, b, x, true);
    times(level.a, x, rest, level.quick);
    for (let i = 0; i < rest.length; i += 1) rest[i] = b[i] - rest[i];
    const below = levels[depth + 1];
    times(level.back!, rest, below.b);
    cycle(depth + 1);
    times(level.p!, below.x, rest);
    for (let i = 0; i < x.length; i += 1) x[i] += rest[i];
    sweep(level, b, x, false);
  };
  const dot = (p: Float64Array, q: Float64Array) => { let s = 0; for (let i = 0; i < p.length; i += 1) s += p[i] * q[i]; return s; };
  return {
    // One part in a thousand of the work: far closer than bricks of this size are to the truth.
    solve(b, exact = 1e-3, from) {
      const size = b.length;
      const x = from ? from.slice() : new Float64Array(size);
      const r = b.slice();
      const ap = new Float64Array(size);
      if (from) { times(a0, x, ap); for (let i = 0; i < size; i += 1) r[i] -= ap[i]; }
      const top = levels[0];
      const p = new Float64Array(size);
      let rz = 0;
      let gained = 0;
      let rounds = 0;
      let left = 1;
      // What is left is measured as work, which says how far off the whole answer is.
      while (rounds < 500) {
        top.b.set(r);
        cycle(0);
        const next = dot(r, top.x);
        left = Math.sqrt(Math.max(0, next) / Math.max(1e-300, gained + next));
        if (!(next > 0) || (rounds > 0 && left < exact)) break;
        const beta = rz ? next / rz : 0;
        rz = next;
        for (let i = 0; i < size; i += 1) p[i] = top.x[i] + beta * p[i];
        times(a0, p, ap);
        const step = rz / dot(p, ap);
        if (!Number.isFinite(step)) break;
        gained += step * rz;
        for (let i = 0; i < size; i += 1) { x[i] += step * p[i]; r[i] -= step * ap[i]; }
        rounds += 1;
      }
      return { x, rounds, left };
    },
  };
}
