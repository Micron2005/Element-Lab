import type { MeshData } from "../build/shape";
import type { Vec } from "../build/types";
import { cutUp, trianglesOf, type Fine, type Grid, type Hollow, type Triangles } from "./grid";
import type { Limits, Way } from "./limits";
import { cross, dot, pickSkin, reach, type Region } from "./places";
import { solver } from "./sparse";
import { assemble, findBrick, hold, movedAt, pushOn, skinOf, steepness, stressOf, stretch, stretchAt, weigh, type Skin, type Solid, type Stretch, type Stuff } from "./solid";

/** Everything the sums need, in the part's own directions. Lengths in mm, stiffness in MPa. */
export interface Job {
  mesh: MeshData;
  stuff: Stuff;
  /** g/cm³ */
  density: number;
  hollow?: Hollow;
  down: Vec;
  hold: Region[];
  /** Only stops it from sinking in, as a table does. */
  rests: boolean;
  push: Region[];
  /** Which way it is pushed. Null: straight into the face. */
  way: Vec | null;
  /** Without a way: straight out of the face instead. */
  pull?: boolean;
  /** Twisted instead, around the middle of what is held on to. */
  twist?: boolean;
  /** Limits, to know where to look closer. */
  limits: Limits;
  /** What it will be loaded with, N or N·mm, so that own weight counts by its share. */
  about: number;
  /** Points allowed in the finest go. */
  most?: number;
}

/** A fine skin for the picture and the search, with what one N (or N·mm) does there and what its own weight does. */
export interface Field {
  at: Float32Array;
  out: Float32Array;
  triangles: Uint32Array;
  /** Stress, six numbers a point. */
  load: Float32Array;
  own: Float32Array;
  /** Movement in mm, three numbers a point. */
  loadMoves: Float32Array;
  ownMoves: Float32Array;
  held: Uint8Array;
  pushed: Uint8Array;
}
export interface Spot { at: Vec; out: Vec; thick: number; load: number[]; own: number[]; loadIn: number[]; ownIn: number[]; /** How far in, as a share of the thickness. */ deep: number; /** Half way through. */ loadMid: number[]; ownMid: number[] }
export interface Answer {
  field: Field;
  /** Places that may be weakest. */
  spots: Spot[];
  /** Moves of the pushed face, for one N and for its own weight. */
  loadMove: Vec;
  ownMove: Vec;
  /** Turned by this much for one N·mm of twist, radians. */
  turns: number;
  /** Furthest from what holds it to what is pushed, mm. */
  reach: number;
  bricks: number;
  points: number;
  /** How much the greatest stress changed in the last, finer go. */
  change: number;
  volume: number;
  pushedArea: number;
  heldArea: number;
}
export type Trouble = "nothingHeld" | "nothingPushed" | "same" | "loose" | "thin" | "folds";
export class CannotRun extends Error { constructor(readonly why: Trouble) { super(why); } }

const GRAVITY = 9.81;
const far = (a: Vec, b: Vec): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export interface Setup { solid: Solid; skin: Skin[]; held: Skin[]; pushed: Skin[]; force: Float64Array; own: Float64Array; grid: Grid }

/** The spots of a strip that lie furthest towards its end, drawn onto one straight line across it. Even a narrow strip, held this firmly, would keep the end from tilting. */
function lineOf(spots: readonly Skin[], toward: Vec): Skin[] {
  if (!spots.length) return [];
  const along = (q: Skin) => q.at[0] * toward[0] + q.at[1] * toward[1] + q.at[2] * toward[2];
  const end = Math.max(...spots.map(along));
  const apart = Math.sqrt(spots.reduce((sum, q) => sum + q.area, 0) / spots.length);
  const row = spots.filter((q) => end - along(q) <= 0.6 * apart);
  const line = Math.min(...row.map(along));
  return row.map((q) => ({ ...q, at: q.at.map((v, i) => v + (line - along(q)) * toward[i]) as Vec }));
}

/** Cuts the part up and puts the forces on it. */
export function setUp(job: Job, tri: Triangles, fine: Fine, onlyHeld = false): Setup {
  const grid = cutUp(tri, { ...fine, hollow: job.hollow });
  const solid = assemble(grid, job.stuff);
  const wide = Math.max(...tri.high.map((v, i) => v - tri.low[i]));
  const skin = skinOf(tri, Math.min(fine.size / 2, wide / 24), undefined, 60_000);
  const take = (regions: Region[]) => { const found = new Set(regions.flatMap((region) => pickSkin(tri, region)(skin))); return skin.filter((q) => found.has(q)); };
  const held = take(job.hold);
  const wanted = take(job.push);
  if (!held.length) throw new CannotRun("nothingHeld");
  const fixed = new Set(held);
  const pushed = wanted.filter((q) => !fixed.has(q));
  if (!pushed.length) throw new CannotRun(wanted.length ? "same" : "nothingPushed");
  const E = Math.max(...job.stuff.pull);
  const thick = (2 * tri.volume) / tri.area;
  // What holds it on its own, for whoever adds the rest.
  if (onlyHeld) solid.stiff.val.fill(0);
  if (job.rests) {
    // What lies on a support can tilt there: it bears on one line at its very end. A strip held flat would grip it like a vice.
    // Only one end is kept from sliding, and only along the support: held at both, the part would act as an arch.
    const rests = job.hold.filter((region) => region.kind === "rest").map((region) => pickSkin(tri, region)(skin));
    hold(solid, rests.flatMap((spots, i) => lineOf(spots, job.hold.filter((region) => region.kind === "rest")[i].toward)), (300 * E) / thick, 0);
    hold(solid, rests[0] ?? held, 0, (3e-4 * E) / thick);
  } else hold(solid, held, (300 * E) / thick, (0.6 * E) / thick);
  const area = pushed.reduce((sum, q) => sum + q.area, 0);
  let push: (q: Skin) => Vec;
  if (job.twist) {
    const mid = [0, 1, 2].map((i) => pushed.reduce((sum, q) => sum + q.at[i] * q.area, 0) / area) as Vec;
    const root = [0, 1, 2].map((i) => held.reduce((sum, q) => sum + q.at[i] * q.area, 0) / held.reduce((sum, q) => sum + q.area, 0)) as Vec;
    const line = mid.map((v, i) => v - root[i]) as Vec;
    const l = Math.hypot(...line) || 1;
    // Along whichever of its own directions lies closest to the line from what holds it.
    const i = [0, 1, 2].reduce((a, b) => (Math.abs(line[b]) > Math.abs(line[a]) ? b : a));
    const axis = [0, 0, 0] as Vec;
    axis[i] = Math.sign(line[i] / l) || 1;
    const round = (q: Skin) => cross(axis, q.at.map((v, k) => v - mid[k]) as Vec);
    const all = pushed.reduce((sum, q) => sum + dot(round(q), round(q)) * q.area, 0);
    if (!(all > 0)) throw new CannotRun("nothingPushed");
    push = (q) => round(q).map((v) => v / all) as Vec;
  } else {
    // Pushing along a slope needs only the part of the face that looks that way when it is laid on from above.
    push = job.way ? () => job.way!.map((v) => v / area) as Vec : (q) => q.out.map((v) => ((job.pull ? v : -v) / area)) as Vec;
  }
  const force = pushOn(solid, pushed, push);
  const real = grid.filled.reduce((sum, share, b) => { const s = solid.size(b); return sum + share * s[0] * s[1] * s[2]; }, 0);
  const own = weigh(solid, job.down.map((v) => (((v * job.density * GRAVITY) / 1e6) * grid.heavy * tri.volume) / real) as Vec);
  return { solid, skin, held, pushed, force, own, grid };
}

/** Size of bricks that gives about this many. */
export function sizeFor(tri: Triangles, bricks: number): number {
  let size = Math.cbrt(tri.volume / bricks);
  for (let i = 0; i < 6; i += 1) {
    const got = cutUp(tri, { size }).bricks.length;
    if (got > bricks * 1.25) size *= Math.max(1.08, Math.cbrt(got / bricks)); else if (got < bricks * 0.55 && i < 4) size *= Math.min(0.92, Math.max(0.6, Math.cbrt(got / bricks))); else break;
  }
  return size;
}

const add = (a: ArrayLike<number>, b: ArrayLike<number>, k: number): number[] => Array.from(a, (v, i) => v * k + b[i]);

/** Its own weight is next to nothing beside most pushes, and then need not be known as closely. */
const lightly = ({ own, force }: Setup, about: number): number => { const size = (v: Float64Array) => Math.sqrt(v.reduce((sum, n) => sum + n * n, 0)); return Math.min(0.02, Math.max(1e-3, (1e-3 * size(force) * about) / (size(own) || 1))); };

/** `quick`: a rough look with few bricks, to see whether a full one is worth its time. */
export function run(job: Job, told: (share: number) => void = () => {}, quick = false): Answer {
  const tri = trianglesOf(job.mesh);
  if (!(tri.volume > 0)) throw new CannotRun("thin");
  const size = sizeFor(tri, quick ? 200 : 420);
  const most = quick ? 3500 : job.most ?? 11_000;
  let near: { at: Vec; size: Vec }[] = [];
  let before = 0;
  let change = 1;
  let last: { setup: Setup; load: Float64Array; own: Float64Array; a: Stretch; b: Stretch; spots: Spot[] } | null = null;
  for (let go = 0; go < (quick ? 2 : 4); go += 1) {
    // Finer bricks run right through the part, so when there would be too many, all of them are made a little larger.
    for (let tries = 0; go > 0 && tries < 8 && 9 * cutUp(tri, { size, near }).bricks.length > most; tries += 1) near = near.map((spot) => ({ at: spot.at, size: spot.size.map((v) => v * 1.25) as Vec }));
    const setup = setUp(job, tri, { size, near });
    const { solid } = setup;
    const solve = solver(solid.stiff, solid.ways);
    const load = solve.solve(setup.force);
    if (load.left > 0.02) { if (last) break; throw new CannotRun("loose"); }
    const own = job.density > 0 ? solve.solve(setup.own, lightly(setup, job.about)).x : new Float64Array(solid.count * 3);
    const [a, b] = [stretch(solid, load.x), stretch(solid, own)];
    const spots = worstSpots(job, tri, setup, a, b);
    const top = Math.max(...spots.map((spot) => usedAt(job.limits, spot, job.about).used), 1e-30);
    change = Math.abs(top / Math.max(before, 1e-30) - 1);
    before = top;
    last = { setup, load: load.x, own, a, b, spots };
    told((go + 1) / 4);
    if (go > 0 && (change < 0.03 || solid.count > most * 0.8)) break;
    // Smaller bricks round the places that matter most.
    const chosen = spots.slice(0, 3).filter((spot) => usedAt(job.limits, spot, job.about).used > 0.6 * top);
    const cell = (at: Vec) => Math.min(...solid.grid.planes.map((list, i) => { const k = Math.max(1, list.findIndex((v) => v >= at[i] - 1e-9)); return list[k] - list[k - 1]; }));
    const next = near.slice();
    for (const spot of chosen) {
      const fine = Math.max(Math.min(cell(spot.at) / 2.2, spot.thick / 3), Math.min(spot.thick / 14, Math.max(job.limits.deep / 2, spot.thick / 40)));
      const found = findBrick(solid, spot.at, spot.out);
      const steep = found ? steepness(a, found) : [1, 1, 1];
      next.push({ at: spot.at, size: steep.map((v) => fine / Math.max(0.2, v)) as Vec });
    }
    near = next.filter((spot, i) => !next.some((other, j) => j > i && Math.hypot(...other.at.map((v, k) => v - spot.at[k])) < size * 0.3));
  }
  const { setup, load, own, a, b, spots } = last!;
  const { solid, held, pushed } = setup;
  const mean = (moved: Float64Array): Vec => {
    const sum: Vec = [0, 0, 0];
    let area = 0;
    for (const q of pushed) { const found = findBrick(solid, q.at, q.out); if (!found) continue; const u = movedAt(solid, moved, found); area += q.area; for (let i = 0; i < 3; i += 1) sum[i] += u[i] * q.area; }
    return sum.map((v) => v / Math.max(area, 1e-30)) as Vec;
  };
  let far = 0;
  const some = <T,>(list: T[], n: number) => list.filter((_, i) => i % Math.ceil(list.length / n) === 0);
  for (const p of some(pushed, 200)) far = Math.max(far, Math.min(...some(held, 200).map((q) => Math.hypot(...p.at.map((v, i) => v - q.at[i])))));
  return {
    field: picture(tri, solid, setup, job, load, own, a, b, size),
    spots, loadMove: mean(load), ownMove: mean(own), reach: far, bricks: setup.grid.bricks.length, points: solid.count, change: Math.min(1, change), volume: tri.volume,
    // What the twist does is its turning times the force, so this is how far it turns.
    turns: job.twist ? setup.force.reduce((sum, f, i) => sum + f * load[i], 0) : 0,
    pushedArea: pushed.reduce((sum, q) => sum + q.area, 0), heldArea: held.reduce((sum, q) => sum + q.area, 0),
  };
}

/** What counts at a spot: just under the skin, unless the skin itself is milder. A bend that fades evenly to the middle still counts in full. */
export function usedAt(limits: Limits, spot: Omit<Spot, "at" | "out" | "thick">, force: number): { used: number; way: Way } {
  const mid = add(spot.loadMid, spot.ownMid, force);
  const skin = limits.used(add(spot.load, spot.own, force), 0, mid);
  const inside = limits.used(add(spot.loadIn, spot.ownIn, force), 0, mid);
  const count = inside.used / (1 - 2 * spot.deep);
  return count < skin.used ? { used: count, way: inside.way } : skin;
}

function worstSpots(job: Job, tri: Triangles, { solid, skin, held, pushed }: Setup, a: Stretch, b: Stretch): Spot[] {
  // Right under a clamp or a push the sums say little: what counts is beside it.
  const touched = new Set([...held, ...pushed]);
  const free = skin.filter((q) => !touched.has(q));
  const all = (free.length ? free : skin).flatMap((q) => {
    const found = findBrick(solid, q.at, q.out);
    if (!found) return [];
    const load = stressOf(solid.stuff, stretchAt(a, found));
    const own = stressOf(solid.stuff, stretchAt(b, found));
    return [{ q, load, own, used: job.limits.used(add(load, own, job.about)).used }];
  }).sort((p, q) => q.used - p.used);
  const wide = Math.max(...tri.high.map((v, i) => v - tri.low[i]));
  // How a clamp or a push really bites is not known, so the sums start a little way beside it. A screw in its hole is known.
  const beside = [...(job.hold.some((region) => region.kind === "bores") ? [] : held), ...(job.push.some((region) => region.kind === "bores") ? [] : pushed)];
  const clear = 0.3 * Math.min((2 * tri.volume) / tri.area, wide / 10);
  const kept: typeof all = [];
  for (const spot of all) {
    if (kept.length >= 24) break;
    if (kept.some((other) => far(other.q.at, spot.q.at) <= wide * 0.02) || beside.some((other) => far(other.at, spot.q.at) < clear)) continue;
    kept.push(spot);
  }
  if (!kept.length) kept.push(all[0]);
  const stressAt = (at: Vec, from: number[], own: number[]): [number[], number[]] => { const found = findBrick(solid, at, [0, 0, 0]); return found ? [stressOf(solid.stuff, stretchAt(a, found)), stressOf(solid.stuff, stretchAt(b, found))] : [from, own]; };
  return kept.map(({ q, load, own }) => {
    const step = 1e-4 * wide;
    const inwards = q.out.map((v) => -v) as Vec;
    const from = q.at.map((v, i) => v + inwards[i] * step) as Vec;
    const side = cross(q.out, Math.abs(q.out[0]) < 0.6 ? [1, 0, 0] : [0, 1, 0]);
    const l = Math.hypot(...side);
    const s1 = side.map((v) => v / l) as Vec;
    const s2 = cross(q.out, s1);
    // Next to an edge the way in is not straight down: it is whichever way the stress fades soonest.
    const ways: Vec[] = [inwards];
    for (let k = 0; k < 8; k += 1) for (const lean of [0.25, 1]) { const w = (k * Math.PI) / 4; const v = [0, 1, 2].map((i) => lean * (Math.cos(w) * s1[i] + Math.sin(w) * s2[i]) + inwards[i] * (lean === 1 ? 0.02 : 0.25)) as Vec; const n = Math.hypot(...v); ways.push(v.map((x) => x / n) as Vec); }
    const looked = ways.flatMap((way, k): Spot[] => {
      const thick = Math.min(wide, reach(tri, from, way) + step);
      const deep = Math.min(job.limits.deep, 0.15 * thick);
      if (k > 0 && deep < 20 * step) return [];
      const [loadIn, ownIn] = stressAt(q.at.map((v, i) => v + way[i] * deep) as Vec, load, own);
      const [loadMid, ownMid] = stressAt(q.at.map((v, i) => v + (way[i] * thick) / 2) as Vec, load, own);
      return [{ at: q.at, out: q.out, thick, load, own, deep: deep / thick, loadIn, ownIn, loadMid, ownMid }];
    });
    const plain = looked[0];
    const best = looked.reduce((m, n) => (usedAt(job.limits, n, job.about).used < usedAt(job.limits, m, job.about).used ? n : m));
    return { ...best, thick: plain.thick, loadMid: plain.loadMid, ownMid: plain.ownMid };
  }).sort((p, q) => usedAt(job.limits, q, job.about).used - usedAt(job.limits, p, job.about).used);
}

/** The skin cut into small enough triangles to show how the stress runs over it, still without any stress. */
export function fineSkin(tri: Triangles, mesh: MeshData, { skin, held, pushed }: Pick<Setup, "skin" | "held" | "pushed">, size: number): Field {
  const [holds, pushes] = [new Set(held), new Set(pushed)];
  const near = new Map<number, { at: Vec; mark: number }[]>();
  for (const q of skin) {
    const list = near.get(q.t) ?? [];
    if (!list.length) near.set(q.t, list);
    list.push({ at: q.at, mark: holds.has(q) ? 1 : pushes.has(q) ? 2 : 0 });
  }
  const wide = Math.max(...tri.high.map((v, i) => v - tri.low[i]));
  const side = Math.max(Math.min(size, wide / 30), Math.sqrt(tri.area / 9000));
  const at: number[] = [];
  const out: number[] = [];
  const triangles: number[] = [];
  const marks: number[] = [];
  const names = new Map<string, number>();
  const c = tri.corners;
  const { points, triangles: from } = mesh;
  for (let t = 0; t < tri.count; t += 1) {
    const p = [0, 1, 2].map((k) => ({ at: [c[t * 9 + k * 3], c[t * 9 + k * 3 + 1], c[t * 9 + k * 3 + 2]] as Vec, out: [0, 1, 2].map((i) => points[from[t * 3 + k] * 6 + 3 + i]) as Vec }));
    // One side can be held in part: each piece of it goes with the spot nearest to it.
    const spots = near.get(t) ?? [];
    const same = spots.every((q) => q.mark === spots[0].mark);
    const markOf = (list: Vec[]) => {
      if (same) return spots[0]?.mark ?? 0;
      const mid = [0, 1, 2].map((i) => (list[0][i] + list[1][i] + list[2][i]) / 3) as Vec;
      let [mark, best] = [0, Infinity];
      for (const q of spots) { const d = far(q.at, mid); if (d < best) { best = d; mark = q.mark; } }
      return mark;
    };
    const vertex = (v: (typeof p)[number], mark: number) => {
      const key = [...v.at.map((n) => Math.round((n / wide) * 1e5)), ...v.out.map((n) => Math.round(n * 50)), mark].join();
      let id = names.get(key);
      if (id === undefined) { id = at.length / 3; names.set(key, id); at.push(...v.at); out.push(...v.out); marks.push(mark); }
      return id;
    };
    const cut = (u: (typeof p)[number], v: (typeof p)[number], w: (typeof p)[number], deep: number): void => {
      const [e] = [[u, v, w], [v, w, u], [w, u, v]].map(([x, y, z]) => ({ x, y, z, l: Math.hypot(...x.at.map((n, i) => n - y.at[i])) })).sort((m, n) => n.l - m.l);
      if (e.l > side && deep < 30 && at.length < 90_000) {
        const middle = { at: e.x.at.map((n, i) => (n + e.y.at[i]) / 2) as Vec, out: e.x.out.map((n, i) => (n + e.y.out[i]) / 2) as Vec };
        cut(e.x, middle, e.z, deep + 1);
        cut(middle, e.y, e.z, deep + 1);
      } else {
        const mark = markOf([u.at, v.at, w.at]);
        triangles.push(vertex(u, mark), vertex(v, mark), vertex(w, mark));
      }
    };
    cut(p[0], p[1], p[2], 0);
  }
  const n = at.length / 3;
  return { at: Float32Array.from(at), out: Float32Array.from(out), triangles: Uint32Array.from(triangles), load: new Float32Array(n * 6), own: new Float32Array(n * 6), loadMoves: new Float32Array(n * 3), ownMoves: new Float32Array(n * 3), held: Uint8Array.from(marks, (m) => m & 1), pushed: Uint8Array.from(marks, (m) => m >> 1) };
}

function picture(tri: Triangles, solid: Solid, set: Pick<Setup, "skin" | "held" | "pushed">, job: Job, load: Float64Array, own: Float64Array, a: Stretch, b: Stretch, size: number): Field {
  const field = fineSkin(tri, job.mesh, set, size);
  const { at, out } = field;
  const n = at.length / 3;
  for (let i = 0; i < n; i += 1) {
    const normal = [out[i * 3], out[i * 3 + 1], out[i * 3 + 2]] as Vec;
    const l = Math.hypot(...normal) || 1;
    const found = findBrick(solid, [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]], normal.map((v) => v / l) as Vec);
    if (!found) continue;
    field.load.set(stressOf(solid.stuff, stretchAt(a, found)), i * 6);
    field.own.set(stressOf(solid.stuff, stretchAt(b, found)), i * 6);
    field.loadMoves.set(movedAt(solid, load, found), i * 3);
    field.ownMoves.set(movedAt(solid, own, found), i * 3);
  }
  return field;
}
