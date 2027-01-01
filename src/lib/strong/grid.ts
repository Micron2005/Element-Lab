import type { MeshData } from "../build/shape";
import type { Vec } from "../build/types";
import { toTriangle } from "./places";

/** A solid, cut into bricks along its own x, y and z. Bricks at its skin are only partly filled; that part is measured, not rounded. */
export interface Grid {
  /** Where the cuts are, along each direction. */
  planes: [Float64Array, Float64Array, Float64Array];
  /** Bricks with something in them, as places in the whole box of bricks. */
  bricks: Int32Array;
  /** Which brick is where, or -1. */
  at: Int32Array;
  /** Share of each brick that is filled. */
  filled: Float64Array;
  /** For bricks that are partly filled: spots inside the solid (0 to 1 along each side) and the share of the brick each stands for. */
  spots: (Float64Array | null)[];
  /** Share of the solid's weight that is there. Below 1 when it is printed hollow. */
  heavy: number;
  /**
   * Only when asked for (`split`): a brick with two or more pieces in it that do not touch there is several bricks in the same place, one for
   * each piece, and bricks side by side are joined only where the solid runs on from one to the other. `joined` holds those pairs as three
   * numbers each: the lower brick, the higher one, and the direction they lie in. `copies`: all the bricks in a place that has several.
   */
  apart?: { joined: Int32Array; copies: Map<number, number[]> };
}

export interface Triangles { corners: Float64Array; count: number; low: Vec; high: Vec; volume: number; area: number }

/** Corners only, nine numbers for each triangle. */
export function trianglesOf(mesh: MeshData): Triangles {
  const count = mesh.triangles.length / 3;
  const corners = new Float64Array(count * 9);
  const low: Vec = [Infinity, Infinity, Infinity];
  const high: Vec = [-Infinity, -Infinity, -Infinity];
  let volume = 0;
  let area = 0;
  for (let t = 0; t < count; t += 1) {
    for (let c = 0; c < 3; c += 1) for (let i = 0; i < 3; i += 1) {
      const v = mesh.points[mesh.triangles[t * 3 + c] * 6 + i];
      corners[t * 9 + c * 3 + i] = v;
      if (v < low[i]) low[i] = v;
      if (v > high[i]) high[i] = v;
    }
    const n = facing(corners, t);
    area += Math.hypot(...n) / 2;
    volume += (corners[t * 9] * n[0] + corners[t * 9 + 1] * n[1] + corners[t * 9 + 2] * n[2]) / 6;
  }
  return { corners, count, low, high, volume, area };
}

/** Other directions to cut along: three of length 1, square to each other, each along one direction of the bricks. */
export type Turn = readonly [Vec, Vec, Vec];
/** A place or a direction as the turned bricks see it. */
export const into = (turn: Turn, [x, y, z]: ArrayLike<number> & Iterable<number>): Vec => turn.map((row) => row[0] * x + row[1] * y + row[2] * z) as Vec;
/** The same solid as the turned bricks see it. */
export function turned(tri: Triangles, turn: Turn): Triangles {
  const corners = new Float64Array(tri.corners.length);
  const low: Vec = [Infinity, Infinity, Infinity];
  const high: Vec = [-Infinity, -Infinity, -Infinity];
  for (let p = 0; p < corners.length; p += 3) {
    const at = into(turn, tri.corners.subarray(p, p + 3));
    corners.set(at, p);
    for (let i = 0; i < 3; i += 1) { if (at[i] < low[i]) low[i] = at[i]; if (at[i] > high[i]) high[i] = at[i]; }
  }
  return { ...tri, corners, low, high };
}

/** Straight out of a triangle, twice its area long. */
export function facing(c: Float64Array, t: number): Vec {
  const p = t * 9;
  const [ax, ay, az] = [c[p + 3] - c[p], c[p + 4] - c[p + 1], c[p + 5] - c[p + 2]];
  const [bx, by, bz] = [c[p + 6] - c[p], c[p + 7] - c[p + 1], c[p + 8] - c[p + 2]];
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
}

/** The heights at which the solid has large flat faces: cutting there keeps flat walls exact. */
function flats(tri: Triangles, axis: number): { at: number; area: number }[] {
  const found = new Map<number, number>();
  const wide = tri.high[axis] - tri.low[axis];
  for (let t = 0; t < tri.count; t += 1) {
    const n = facing(tri.corners, t);
    const size = Math.hypot(...n);
    if (!(Math.abs(n[axis]) > 0.99999 * size)) continue;
    const key = Math.round(((tri.corners[t * 9 + axis] - tri.low[axis]) / wide) * 1e5);
    found.set(key, (found.get(key) ?? 0) + size / 2);
  }
  return [...found].map(([key, area]) => ({ at: tri.low[axis] + (key / 1e5) * wide, area }));
}

/** Cuts along one direction, no further apart than `most` says for each place. */
function cuts(tri: Triangles, axis: number, most: (x: number) => number, least: number): Float64Array {
  const [low, high] = [tri.low[axis], tri.high[axis]];
  const [p, q] = [0, 1, 2].filter((i) => i !== axis);
  const worth = 0.004 * (tri.high[p] - tri.low[p]) * (tri.high[q] - tri.low[q]);
  const kept = [low, high];
  for (const { at, area } of flats(tri, axis).sort((a, b) => b.area - a.area)) if (area > worth && kept.length < 40 && kept.every((other) => Math.abs(other - at) > least)) kept.push(at);
  kept.sort((a, b) => a - b);
  const out = [low];
  for (let i = 1; i < kept.length; i += 1) {
    const [from, to] = [kept[i - 1], kept[i]];
    // How many bricks fit when each is as large as its place allows.
    const parts = 64;
    const sums = [0];
    for (let k = 0; k < parts; k += 1) sums.push(sums[k] + (to - from) / parts / most(from + ((k + 0.5) * (to - from)) / parts));
    const n = Math.max(1, Math.ceil(sums[parts] - 1e-6));
    for (let k = 1; k < n; k += 1) {
      const want = (k / n) * sums[parts];
      const j = sums.findIndex((sum) => sum >= want);
      out.push(from + ((j - 1 + (want - sums[j - 1]) / (sums[j] - sums[j - 1])) * (to - from)) / parts);
    }
    out.push(to);
  }
  return Float64Array.from(out);
}

export interface Fine { size: number; /** Each direction with its own largest size, where they differ. */ sides?: Vec; /** Finer round some places, each direction with its own size. */ near?: { at: Vec; size: Vec }[]; hollow?: Hollow;
  /** The bricks lie along these directions instead of x, y and z. `sides` and `near` are then along these too. Only for stuff that is alike every way. */
  turn?: Turn;
  /** See `apart` of the grid. What is empty carries all but nothing then: round a thin strut it would count (B11-17). */
  split?: boolean }
/** Printed with a full skin this thick, in mm, and a filling that carries this share of what solid material would, and weighs that share. */
export interface Hollow { skin: number; stiff: number; heavy: number }
const GROW = 0.45;
/**
 * Two flat faces closer together than this share of the part's width get one cut between them, not two. A thin wall must have its own two
 * cuts: inside a brick many times as thick as itself it is measured at a handful of spots that lie all but in one plane, which leaves it no
 * stiffness against bending, and a sound tube then "wrinkled" at a tenth of its load (B11-6: at 2 % of the width the cut was left out).
 */
const APART = 0.0005;
const FINE = 6;
const GAUSS = [0.5 - Math.sqrt(0.15), 0.5, 0.5 + Math.sqrt(0.15)];
const SHARE = [5 / 18, 8 / 18, 5 / 18];

/** Spots spread evenly through a whole brick. */
function even([a, b, c]: Vec): Float64Array {
  const out = new Float64Array(a * b * c * 4);
  for (let i = 0, q = 0; i < a; i += 1) for (let j = 0; j < b; j += 1) for (let k = 0; k < c; k += 1, q += 4) out.set([(i + 0.5) / a, (j + 0.5) / b, (k + 0.5) / c, 1 / a / b / c], q);
  return out;
}

/** A stretch of solid on one of the upright lines through a brick: which line, from where to where (0 to 1), where its spots are, and in which brick it ends up. */
interface Piece { u: number; v: number; from: number; to: number; q: number; of: number }
/** Gives every piece in a brick that stands by itself a brick of its own, and says which bricks touch. */
function takeApart({ n, at, bricks, filled, spots, inPieces }: { n: number[]; at: Int32Array; bricks: number[]; filled: number[]; spots: (Float64Array | null)[]; inPieces: Map<number, Piece[]> }): Grid["apart"] {
  const copies = new Map<number, number[]>();
  const meet = (a: Piece, b: Piece) => Math.min(a.to, b.to) - Math.max(a.from, b.from) > 1e-6;
  const pieces: (Piece[] | null)[] = spots.map(() => null);
  for (let b = 0, all = bricks.length; b < all; b += 1) {
    const list = spots[b] && inPieces.get(bricks[b]);
    if (!list) continue;
    // Lines side by side belong together where their stretches of solid overlap.
    const groups: Piece[][] = [];
    for (const first of list) {
      if (first.of >= 0) continue;
      const group = [first];
      first.of = groups.length;
      for (let g = 0; g < group.length; g += 1) for (const other of list) if (other.of < 0 && Math.abs(other.u - group[g].u) + Math.abs(other.v - group[g].v) === 1 && meet(other, group[g])) { other.of = first.of; group.push(other); }
      groups.push(group);
    }
    if (groups.length > 1) {
      const from = spots[b]!;
      const ids = groups.map((_, i) => (i === 0 ? b : bricks.length + i - 1));
      groups.forEach((group, i) => {
        const own = Float64Array.from(group.flatMap((piece) => [...from.subarray(piece.q, piece.q + 12)]));
        let share = 0;
        for (let q = 3; q < own.length; q += 4) share += own[q];
        if (i) { bricks.push(bricks[b]); filled.push(share); spots.push(own); pieces.push(group); } else { filled[b] = share; spots[b] = own; pieces[b] = group; }
      });
      copies.set(b, ids);
    } else [pieces[b]] = groups;
  }
  const joined: number[] = [];
  const full = (u: number, v: number): Piece => ({ u, v, from: 0, to: 1, q: 0, of: 0 });
  /** The stretches of a brick on the side where it meets its neighbour. */
  const edge = (b: number, axis: number, high: boolean): Piece[] => {
    const own = pieces[b] ?? Array.from({ length: FINE * FINE }, (_, i) => full(Math.floor(i / FINE), i % FINE));
    if (axis === 2) return own.filter((piece) => (high ? piece.to > 1 - 1e-6 : piece.from < 1e-6));
    return own.filter((piece) => (axis ? piece.v : piece.u) === (high ? FINE - 1 : 0));
  };
  const jump = [1, n[0], n[0] * n[1]];
  for (let cell = 0; cell < at.length; cell += 1) {
    if (at[cell] < 0) continue;
    const where = [cell % n[0], Math.floor(cell / n[0]) % n[1], Math.floor(cell / jump[2])];
    for (let axis = 0; axis < 3; axis += 1) {
      const next = where[axis] + 1 < n[axis] ? at[cell + jump[axis]] : -1;
      if (next < 0) continue;
      const [ones, others] = [at[cell], next].map((b) => copies.get(b) ?? [b]);
      for (const a of ones) for (const b of others) {
        const [lower, higher] = [edge(a, axis, true), edge(b, axis, false)];
        if (lower.some((one) => higher.some((other) => (axis === 2 ? one.u === other.u && one.v === other.v : (axis ? one.u === other.u : one.v === other.v) && meet(one, other))))) joined.push(a, b, axis);
      }
    }
  }
  return { joined: Int32Array.from(joined), copies };
}

export function cutUp(tri: Triangles, fine: Fine): Grid {
  const span = tri.high.map((n, i) => n - tri.low[i]) as Vec;
  const planes = [0, 1, 2].map((axis) => cuts(tri, axis, (x) => (fine.near ?? []).reduce((most, spot) => Math.min(most, spot.size[axis] + GROW * Math.abs(x - spot.at[axis])), fine.sides?.[axis] ?? fine.size), Math.min(fine.size * 0.12, span[axis] * APART))) as Grid["planes"];
  const n = planes.map((list) => list.length - 1);
  const total = n[0] * n[1] * n[2];
  const touched = new Uint8Array(total);
  const [X, Y, Z] = planes;
  const find = (list: Float64Array, x: number) => { let a = 0; let b = list.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (list[m] <= x) a = m; else b = m; } return a; };
  // Triangles by the column of bricks (up along z) that they lie over.
  const over: number[][] = Array.from({ length: n[0] * n[1] }, () => []);
  const c = tri.corners;
  for (let t = 0; t < tri.count; t += 1) {
    const p = t * 9;
    const lo = [0, 1, 2].map((i) => Math.min(c[p + i], c[p + 3 + i], c[p + 6 + i]));
    const hi = [0, 1, 2].map((i) => Math.max(c[p + i], c[p + 3 + i], c[p + 6 + i]));
    const from = [0, 1, 2].map((i) => find(planes[i], lo[i]));
    const to = [0, 1, 2].map((i) => find(planes[i], hi[i]));
    const norm = facing(c, t);
    const long = Math.hypot(...norm);
    if (!(long > 0)) continue;
    const [nx, ny, nz] = norm.map((v) => v / long);
    const d = nx * c[p] + ny * c[p + 1] + nz * c[p + 2];
    for (let i = from[0]; i <= to[0]; i += 1) for (let j = from[1]; j <= to[1]; j += 1) {
      over[j * n[0] + i].push(t);
      for (let k = from[2]; k <= to[2]; k += 1) {
        const half = [(X[i + 1] - X[i]) / 2, (Y[j + 1] - Y[j]) / 2, (Z[k + 1] - Z[k]) / 2];
        const mid = [X[i] + half[0], Y[j] + half[1], Z[k] + half[2]];
        // A triangle that only lies against the side of a brick does not cut it.
        const slack = 1e-4 * Math.min(...half);
        if (lo[0] > mid[0] + half[0] - slack || hi[0] < mid[0] - half[0] + slack || lo[1] > mid[1] + half[1] - slack || hi[1] < mid[1] - half[1] + slack || lo[2] > mid[2] + half[2] - slack || hi[2] < mid[2] - half[2] + slack) continue;
        if (Math.abs(nx * mid[0] + ny * mid[1] + nz * mid[2] - d) > Math.abs(nx) * half[0] + Math.abs(ny) * half[1] + Math.abs(nz) * half[2] - slack) continue;
        touched[(k * n[1] + j) * n[0] + i] = 1;
      }
    }
  }
  /** Where a line straight up at this place goes in and out of the solid. */
  const line = (i: number, j: number, x: number, y: number): number[] => {
    for (let again = 0; again < 6; again += 1) {
      const px = x + again * 1.7e-5 * (X[i + 1] - X[i]);
      const py = y + again * 2.3e-5 * (Y[j + 1] - Y[j]);
      const hits: number[] = [];
      let clean = true;
      for (const t of over[j * n[0] + i]) {
        const p = t * 9;
        const e0 = (c[p + 3] - c[p]) * (py - c[p + 1]) - (c[p + 4] - c[p + 1]) * (px - c[p]);
        const e1 = (c[p + 6] - c[p + 3]) * (py - c[p + 4]) - (c[p + 7] - c[p + 4]) * (px - c[p + 3]);
        const e2 = (c[p] - c[p + 6]) * (py - c[p + 7]) - (c[p + 1] - c[p + 7]) * (px - c[p + 6]);
        if ((e0 > 0 && e1 > 0 && e2 > 0) || (e0 < 0 && e1 < 0 && e2 < 0)) {
          const sum = e0 + e1 + e2;
          hits.push((e1 * c[p + 2] + e2 * c[p + 5] + e0 * c[p + 8]) / sum);
        } else if ((e0 >= 0 && e1 >= 0 && e2 >= 0) || (e0 <= 0 && e1 <= 0 && e2 <= 0)) { if (e0 || e1 || e2) clean = false; }
      }
      if (clean && hits.length % 2 === 0) return hits.sort((a, b) => a - b);
    }
    return [];
  };
  const bricks: number[] = [];
  const filled: number[] = [];
  const spots: (Float64Array | null)[] = [];
  const at = new Int32Array(total).fill(-1);
  const inPieces = fine.split ? new Map<number, Piece[]>() : null;
  const add = (cell: number, share: number, list: number[] | null) => { at[cell] = bricks.length; bricks.push(cell); filled.push(share); spots.push(list && Float64Array.from(list)); };
  for (let j = 0; j < n[1]; j += 1) for (let i = 0; i < n[0]; i += 1) {
    const cells = Array.from({ length: n[2] }, (_, k) => (k * n[1] + j) * n[0] + i);
    const cut = cells.map((cell) => touched[cell] === 1);
    const middle = line(i, j, X[i] + 0.5013 * (X[i + 1] - X[i]), Y[j] + 0.4987 * (Y[j + 1] - Y[j]));
    const inside = (z: number) => middle.filter((hit) => hit < z).length % 2 === 1;
    const lists = new Map<number, number[]>();
    if (cut.some(Boolean)) {
      const side = FINE;
      for (let u = 0; u < side; u += 1) for (let v = 0; v < side; v += 1) {
        const [a, b] = [(u + 0.5) / side, (v + 0.5) / side];
        const hits = line(i, j, X[i] + a * (X[i + 1] - X[i]), Y[j] + b * (Y[j + 1] - Y[j]));
        for (let h = 0; h + 1 < hits.length; h += 2) for (let k = find(Z, hits[h]); k < n[2] && Z[k] < hits[h + 1]; k += 1) {
          if (!cut[k]) continue;
          const tall = Z[k + 1] - Z[k];
          const from = Math.max(0, (hits[h] - Z[k]) / tall);
          const to = Math.min(1, (hits[h + 1] - Z[k]) / tall);
          if (!(to > from)) continue;
          const list = lists.get(k) ?? [];
          lists.set(k, list);
          if (inPieces) { const cell = (k * n[1] + j) * n[0] + i; const found = inPieces.get(cell); const piece = { u, v, from, to, q: list.length, of: -1 }; if (found) found.push(piece); else inPieces.set(cell, [piece]); }
          for (let g = 0; g < 3; g += 1) list.push(a, b, from + GAUSS[g] * (to - from), (SHARE[g] * (to - from)) / side ** 2);
        }
      }
    }
    for (let k = 0; k < n[2]; k += 1) {
      if (!cut[k]) { if (inside((Z[k] + Z[k + 1]) / 2)) add(cells[k], 1, null); continue; }
      const list = lists.get(k);
      if (!list) continue;
      let share = 0;
      for (let q = 3; q < list.length; q += 4) share += list[q];
      if (share > 0.9999) add(cells[k], 1, null);
      else if (share > 1e-4) add(cells[k], share, list);
    }
  }
  const apart = inPieces ? takeApart({ n, at, bricks, filled, spots, inPieces }) : undefined;
  let heavy = 1;
  if (fine.hollow) {
    const { skin, stiff, heavy: light } = fine.hollow;
    let [all, mass] = [0, 0];
    for (let b = 0; b < bricks.length; b += 1) {
      const id = bricks[b];
      const [i, j, k] = [id % n[0], Math.floor(id / n[0]) % n[1], Math.floor(id / n[0] / n[1])];
      const low = [X[i], Y[j], Z[k]];
      const size = [X[i + 1] - X[i], Y[j + 1] - Y[j], Z[k + 1] - Z[k]];
      const near: number[] = [];
      for (let u = Math.max(0, find(X, low[0] - skin)); u <= find(X, low[0] + size[0] + skin); u += 1) for (let v = Math.max(0, find(Y, low[1] - skin)); v <= find(Y, low[1] + size[1] + skin); v += 1) for (const t of over[v * n[0] + u]) {
        if ([0, 1, 2].every((a) => Math.min(c[t * 9 + a], c[t * 9 + 3 + a], c[t * 9 + 6 + a]) < low[a] + size[a] + skin && Math.max(c[t * 9 + a], c[t * 9 + 3 + a], c[t * 9 + 6 + a]) > low[a] - skin)) near.push(t);
      }
      const close = [...new Set(near)];
      const list = spots[b] ? Float64Array.from(spots[b]!) : even(size.map((s) => Math.max(3, Math.min(7, Math.ceil(s / skin / 0.6)))) as Vec);
      const room = size[0] * size[1] * size[2];
      let share = 0;
      for (let q = 0; q < list.length; q += 4) {
        const at: Vec = [low[0] + list[q] * size[0], low[1] + list[q + 1] * size[1], low[2] + list[q + 2] * size[2]];
        const inSkin = close.some((t) => toTriangle(c, t, at) < skin);
        all += list[q + 3] * room;
        mass += list[q + 3] * room * (inSkin ? 1 : light);
        if (!inSkin) list[q + 3] *= stiff;
        share += list[q + 3];
      }
      spots[b] = list;
      filled[b] = share;
    }
    heavy = mass / all;
  }
  return { planes, bricks: Int32Array.from(bricks), at, filled: Float64Array.from(filled), spots, heavy, ...(apart ? { apart } : {}) };
}
