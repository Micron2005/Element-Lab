import type { Shape } from "./geometry";
import type { XY } from "./types";

/** One piece of copper: a stretch of track, or a pad or hole that counts as one place. */
export interface Copper { shape: Shape; /** Thousandths of a millimetre. 0 for one place. */ um: number }

const along = (p: XY, a: XY, b: XY) => { const [x, y] = [b[0] - a[0], b[1] - a[1]]; const all = x * x + y * y; return all ? Math.min(1, Math.max(0, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / all)) : 0; };
const ends = (shape: Shape): XY[] => ("box" in shape ? [[(shape.box[0] + shape.box[2]) / 2, (shape.box[1] + shape.box[3]) / 2]] : [shape.a, shape.b]);
/** Resistance of the place where two pieces meet, against that of a square of track. Next to nothing, but never nothing. */
const MEET = 1e-3;

/**
 * How the current divides where copper runs in a loop: more of it takes the way with less resistance.
 * `amps` are the most at each pad. The biggest one feeds all the others. Gives the amps in each piece.
 */
export function shareAmps(nodes: number[], pieceOf: (k: number) => Copper | undefined, beside: (k: number) => number[], amps: Map<number, number>): Map<number, number> {
  const found = new Map<number, number>();
  const feeds = [...amps].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (feeds.length < 2) return found;
  let size = 0;
  const [from, to, eases, owner]: number[][] = [[], [], [], []];
  const link = (a: number, b: number, ohms: number, mine: number) => { from.push(a); to.push(b); eases.push(1 / Math.max(MEET, ohms)); owner.push(mine); };
  /** Where each piece can be entered: how far along it, and its number in the equations. */
  const doors = new Map<number, { t: number; n: number }[]>();
  const door = (k: number, q: number): number => {
    const mine = pieceOf(k);
    const other = pieceOf(q);
    const list = doors.get(k) ?? [];
    if (!doors.has(k)) doors.set(k, list);
    let t = 0;
    let near = Infinity;
    if (mine?.um && !("box" in mine.shape)) {
      const { a, b } = mine.shape;
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // They meet where an end of one is nearest to the other.
      const tries = other ? [...ends(other.shape).map((p) => [p, along(p, a, b)] as const).map(([p, s]) => [s, Math.hypot(p[0] - a[0] - s * (b[0] - a[0]), p[1] - a[1] - s * (b[1] - a[1]))]), ...("box" in other.shape ? [] : [a, b].map((p, n) => { const { a: c, b: d } = other.shape as { a: XY; b: XY }; const s = along(p, c, d); return [n, Math.hypot(p[0] - c[0] - s * (d[0] - c[0]), p[1] - c[1] - s * (d[1] - c[1]))]; }))] : [[0.5, 0]];
      for (const [s, far] of tries) if (far < near - 1e-9) [t, near] = [s, far];
      const same = list.find((item) => Math.abs(item.t - t) * long < 0.05);
      if (same) return same.n;
    } else if (list.length) return list[0].n;
    list.push({ t, n: size });
    size += 1;
    return size - 1;
  };
  for (const k of nodes) for (const q of beside(k)) if (q > k) link(door(k, q), door(q, k), MEET, -1);
  for (const [k, list] of doors) {
    const piece = pieceOf(k);
    if (list.length < 2 || !piece || "box" in piece.shape) continue;
    const { a, b, r } = piece.shape;
    const squares = (Math.hypot(b[0] - a[0], b[1] - a[1]) / (2 * r)) * (35 / piece.um);
    list.sort((p, q) => p.t - q.t);
    for (let n = 1; n < list.length; n += 1) link(list[n - 1].n, list[n].n, (list[n].t - list[n - 1].t) * squares, k);
  }
  const main = doors.get(feeds[0][0])?.[0].n;
  if (main === undefined) return found;
  const whole = feeds.slice(1).reduce((sum, [, n]) => sum + n, 0);
  const least = Math.min(1, feeds[0][1] / whole);
  const [most, sums] = [new Float64Array(from.length), new Float64Array(from.length)];
  const diagonal = new Float64Array(size);
  for (let e = 0; e < from.length; e += 1) { diagonal[from[e]] += eases[e]; diagonal[to[e]] += eases[e]; }
  for (const [k, n] of feeds.slice(1)) {
    const at = doors.get(k)?.[0].n;
    if (at === undefined || at === main) continue;
    const volts = settle(size, from, to, eases, diagonal, at, main, n);
    for (let e = 0; e < from.length; e += 1) { const now = Math.abs(volts[from[e]] - volts[to[e]]) * eases[e]; most[e] = Math.max(most[e], now); sums[e] += now * least; }
  }
  const met = new Map<number, number>();
  const place = new Map<number, number>();
  for (const [k, list] of doors) if (!pieceOf(k)?.um) place.set(list[0].n, k);
  for (let e = 0; e < from.length; e += 1) {
    const now = Math.max(most[e], sums[e]);
    if (owner[e] >= 0) found.set(owner[e], Math.max(found.get(owner[e]) ?? 0, now));
    else for (const n of [from[e], to[e]]) { const k = place.get(n); if (k !== undefined) met.set(k, (met.get(k) ?? 0) + now / 2); }
  }
  // What goes into a hole comes out of it again.
  for (const [k, now] of met) found.set(k, now);
  return found;
}

/** Volts everywhere when these amps go in at one place and out at another. Conjugate gradients. */
function settle(size: number, from: number[], to: number[], eases: number[], diagonal: Float64Array, at: number, out: number, amps: number): Float64Array {
  const x = new Float64Array(size);
  const r = new Float64Array(size);
  r[at] = amps;
  const z = new Float64Array(size);
  const p = new Float64Array(size);
  const Ap = new Float64Array(size);
  const ease = () => { for (let i = 0; i < size; i += 1) z[i] = i === out || !diagonal[i] ? 0 : r[i] / diagonal[i]; };
  const dot = (a: Float64Array, b: Float64Array) => { let sum = 0; for (let i = 0; i < size; i += 1) sum += a[i] * b[i]; return sum; };
  ease();
  p.set(z);
  let rz = dot(r, z);
  const start = rz;
  for (let round = 0; round < 4 * size + 50 && rz > start * 1e-14; round += 1) {
    Ap.fill(0);
    for (let e = 0; e < from.length; e += 1) { const now = (p[from[e]] - p[to[e]]) * eases[e]; Ap[from[e]] += now; Ap[to[e]] -= now; }
    Ap[out] = 0;
    const step = rz / dot(p, Ap);
    if (!Number.isFinite(step)) break;
    for (let i = 0; i < size; i += 1) { x[i] += step * p[i]; r[i] -= step * Ap[i]; }
    r[out] = 0;
    ease();
    const next = dot(r, z);
    for (let i = 0; i < size; i += 1) p[i] = z[i] + (next / rz) * p[i];
    rz = next;
  }
  return x;
}
