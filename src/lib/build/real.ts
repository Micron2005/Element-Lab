import type { Manifold } from "manifold-3d";
import type { Resolved } from "./resolve";
import type { Kernel } from "./detail";
import { roughOf } from "./making";
import { buildDesign, type BuiltPart, type MeshData } from "./shape";
import type { Vec } from "./types";

/**
 * What the finished shape of a part says about making it, read from its surface and not from the kinds of its steps:
 * whether it is in one piece, hollows closed in all round, what hangs in the air when it is printed, the thinnest leftover,
 * inside corners no straight cutter reaches, and what a mould in two halves cannot let go of.
 */
export interface Lump {
  /** mm³ */
  volume: number;
  low: Vec;
  high: Vec;
}

export interface Printed {
  /** Area that lies on the printer's bed, mm². */
  foot: number;
  /** Area that looks down over empty space, flatter than about 41° and in patches wider than a few millimetres, and so needs support under it, mm². */
  hangs: number;
  /** The rectangle on the bed that the part stands over, mm². */
  box: number;
}

export interface ShapeFacts {
  /** Which way of making the looks below were done for. Pieces and hollows are looked at for every way. */
  making: string;
  /** Solid pieces that do not touch one another, the largest first. One when the part is whole. */
  pieces: Lump[];
  /** Hollows that are closed in all round. */
  hollows: Lump[];
  /** Printed with x, y or z up, lying on its lowest side: the side that is lowest along that direction as the part is drawn. Only for a printed part. */
  printed?: [Printed, Printed, Printed];
  /** The thinnest place between two sides that face away from each other, when it is under `THIN_LOOK`. Null when nothing that thin was found. */
  thin: { mm: number; at: Vec } | null;
  /** Sharp inside corners that a straight cutter reaches from neither side, so they come out round. Only for a part that is cut. */
  corners?: { count: number; at: Vec | null };
  /** Area that a mould in two halves, pulled apart along x, y or z, cannot let go of, mm². Only for a moulded part. */
  undercut?: Vec;
  /** Area that no straight cutter reaches, with its end or its side, from any of the six sides, mm². Only for a part that is cut. */
  unreached?: number;
  /** The whole surface, mm². */
  area: number;
  /**
   * The surface outside threads has so many faces that thin places, corners and reach were looked at from the largest of them and from some
   * of the rest only. Pieces, hollows and overhangs never are. The turns of a thread are judged by the size of the thread, and do not count here.
   */
  sampled?: boolean;
  /** With `sampled`: the share of the surface outside threads whose faces were all looked from, 0 to 1. */
  seen?: number;
  /** What is left of the part round each thread cut into it, in the order they were given in. */
  tapped?: Tapped[];
}

/** A thread cut into a part, and what the part has round it. */
export interface Tapped {
  /** Faces of the part that lie among the thread's turns: none when the thread cuts nothing. */
  faces: number;
  /** The largest share of the way round, at any height, that has the part's material just outside the roots of the turns, 0 to 1. */
  round: number;
  /** How many turns have material round at least half of them. */
  turns: number;
}

/**
 * A thread cut into a part, for asking what of the part is left round it. Its middle line is its own z, from 0 to `length`; `top` is the
 * radius its roots are cut to, `deep` how far its turns stand in from there. `place` and `into` turn a spot from the thread's own mm into
 * the part's and back.
 */
export interface ThreadCut { place: (p: Vec) => Vec; into: (p: Vec) => Vec; top: number; deep: number; length: number; pitch: number }

/** Walls are only measured up to this, mm: nothing thicker is too thin to make. */
export const THIN_LOOK = 3;
/** Faces this close to the bed are the first layers: they need no support. */
const FIRST_LAYERS = 1;
/** A face looks down flatter than about 41° from the bed: steeper ones print without support. */
const LOOKS_DOWN = 0.75;
/** Narrower than this, mm, what looks down prints in the air without support. */
const REACH = 3;
/** This share of a narrow strip's rim has to be held up from below: one long side of it is about half. */
const HELD = 0.3;
/**
 * Held up along nearly all of both its long sides, what looks down is an arch or a short bridge and may be this wide, mm: the top of a round
 * hole lying down, up to about 10 mm across, whose part that looks down is two thirds of its width. Wider than that the top sags without
 * support. Its two ends need no holding: a hole through a thin wall prints like one through a thick wall.
 */
const ARCH = { wide: 7.5, held: 0.8 };
/** Two faces that meet at less than about 75° of air between them make a groove: a pointed cutter makes that, a thread's root for one. */
const GROOVE = Math.cos((105 * Math.PI) / 180);
/** An edge between faces that turn by more than this is sharp. */
const SHARP = Math.cos((30 * Math.PI) / 180);

interface Tri { a: number; b: number; c: number; n: Vec; area: number; mid: Vec }

const sub = (p: Vec, q: Vec): Vec => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const cross = (p: Vec, q: Vec): Vec => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const dot = (p: Vec, q: Vec): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];

const faceOf = (at: Vec[], a: number, b: number, c: number): Tri | null => {
  if (a === b || b === c || a === c) return null;
  const n = cross(sub(at[b], at[a]), sub(at[c], at[a]));
  const l = Math.hypot(...n);
  return l > 1e-12 ? { a, b, c, n: [n[0] / l, n[1] / l, n[2] / l], area: l / 2, mid: [0, 1, 2].map((i) => (at[a][i] + at[b][i] + at[c][i]) / 3) as Vec } : null;
};

/** Corners that lie at the same place are one corner: the mesh repeats them wherever the surface has a crease. */
function weld(mesh: MeshData): { at: Vec[]; tris: Tri[] } {
  const ids = new Map<number, Map<number, Map<number, number>>>();
  const at: Vec[] = [];
  const count = mesh.points.length / 6;
  const of = new Uint32Array(count);
  const fine = (n: number) => Math.round(n * 1e4);
  for (let i = 0; i < count; i += 1) {
    const p: Vec = [mesh.points[i * 6], mesh.points[i * 6 + 1], mesh.points[i * 6 + 2]];
    let rows = ids.get(fine(p[0]));
    if (!rows) ids.set(fine(p[0]), (rows = new Map()));
    let row = rows.get(fine(p[1]));
    if (!row) rows.set(fine(p[1]), (row = new Map()));
    let id = row.get(fine(p[2]));
    if (id === undefined) { id = at.length; row.set(fine(p[2]), id); at.push(p); }
    of[i] = id;
  }
  const tris: Tri[] = [];
  for (let t = 0; t < mesh.triangles.length; t += 3) {
    const tri = faceOf(at, of[mesh.triangles[t]], of[mesh.triangles[t + 1]], of[mesh.triangles[t + 2]]);
    if (tri) tris.push(tri);
  }
  return { at, tris };
}

/** Every closed skin by itself: one with its inside inwards is a piece, one with its inside outwards is a hollow. */
function lumps(at: Vec[], tris: Tri[]): { pieces: Lump[]; hollows: Lump[] } {
  const up = Int32Array.from(at, (_, i) => i);
  const root = (i: number): number => { let r = i; while (up[r] !== r) r = up[r]; while (up[i] !== r) { const next = up[i]; up[i] = r; i = next; } return r; };
  for (const { a, b, c } of tris) { up[root(a)] = root(b); up[root(c)] = root(b); }
  const found = new Map<number, Lump>();
  for (const { a, b, c } of tris) {
    const r = root(a);
    let lump = found.get(r);
    if (!lump) { lump = { volume: 0, low: [Infinity, Infinity, Infinity], high: [-Infinity, -Infinity, -Infinity] }; found.set(r, lump); }
    lump.volume += dot(at[a], cross(at[b], at[c])) / 6;
    for (const p of [at[a], at[b], at[c]]) for (let i = 0; i < 3; i += 1) { lump.low[i] = Math.min(lump.low[i], p[i]); lump.high[i] = Math.max(lump.high[i], p[i]); }
  }
  const all = [...found.values()];
  const least = 1e-9 * Math.max(1, ...all.map((lump) => Math.abs(lump.volume)));
  return {
    pieces: all.filter((lump) => lump.volume > least).sort((p, q) => q.volume - p.volume),
    hollows: all.filter((lump) => lump.volume < -least).map((lump) => ({ ...lump, volume: -lump.volume })).sort((p, q) => q.volume - p.volume),
  };
}

/** For every edge of the surface, as the face on one side runs along it: that face. The face on the other side runs along it the other way. */
function facesByEdge(at: Vec[], tris: Tri[]): Map<number, Tri> {
  const faces = new Map<number, Tri>();
  for (const tri of tris) for (const [from, to] of [[tri.a, tri.b], [tri.b, tri.c], [tri.c, tri.a]]) faces.set(from * at.length + to, tri);
  return faces;
}

function printedOn(at: Vec[], tris: Tri[], faces: Map<number, Tri>, up: number, rough?: Rough): Printed {
  let bed = Infinity;
  const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (const p of at) { bed = Math.min(bed, p[up]); for (let i = 0; i < 3; i += 1) { low[i] = Math.min(low[i], p[i]); high[i] = Math.max(high[i], p[i]); } }
  const top = (tri: Tri) => Math.max(at[tri.a][up], at[tri.b][up], at[tri.c][up]) - bed;
  let foot = 0;
  // Faces that look down over empty space, above the first layers, gathered into patches that hang together.
  const down = new Map<Tri, number>();
  for (const tri of tris) {
    if (-tri.n[up] <= LOOKS_DOWN) continue;
    if (top(tri) < 0.02) foot += tri.area;
    else if (top(tri) > FIRST_LAYERS && !rough?.faces?.(tri.mid)) down.set(tri, down.size);
  }
  const group = Int32Array.from({ length: down.size }, (_, i) => i);
  const root = (i: number): number => { while (group[i] !== i) { group[i] = group[group[i]]; i = group[i]; } return i; };
  const rims: { t: number; long: number; held: boolean }[] = [];
  for (const [tri, t] of down) {
    for (const [from, to] of [[tri.a, tri.b], [tri.b, tri.c], [tri.c, tri.a]]) {
      const next = faces.get(to * at.length + from);
      const other = next && down.get(next);
      if (other !== undefined) { group[root(t)] = root(other); continue; }
      // The rim of a patch is held up where the face beyond it runs on downwards from it, or is one of the first layers.
      const end = next && [next.a, next.b, next.c].find((corner) => corner !== from && corner !== to);
      const held = !next || end === undefined || (-next.n[up] > LOOKS_DOWN ? top(next) <= FIRST_LAYERS : at[end][up] < Math.min(at[from][up], at[to][up]) - 1e-6);
      rims.push({ t, long: Math.hypot(...sub(at[from], at[to])), held });
    }
  }
  const patches = new Map<number, { area: number; rim: number; held: number }>();
  const patch = (t: number) => { const r = root(t); let found = patches.get(r); if (!found) { found = { area: 0, rim: 0, held: 0 }; patches.set(r, found); } return found; };
  for (const [tri, t] of down) patch(t).area += tri.area;
  for (const { t, long, held } of rims) { patch(t).rim += long; if (held) patch(t).held += long; }
  let hangs = 0;
  // A narrow strip prints in the air by itself when it is held up along a good part of its rim: the flank of a thread, the top of a small hole
  // lying down. Held up on both sides it may be wider (`ARCH`). A patch is as wide as twice its area over its rim, which for a long strip is its own width. The underside of a thin arm or of a
  // wire in the air is narrow too, but held up along none of it.
  for (const { area, rim, held } of patches.values()) {
    // An arch is measured as the strip it is: the short side of the oblong with this area and this rim.
    const across = rim * rim >= 16 * area ? rim / 4 - Math.sqrt((rim * rim) / 16 - area) : Math.sqrt(area);
    const narrow = held >= ARCH.held * (rim - 2 * across) ? across <= ARCH.wide : (2 * area) / Math.max(rim, 1e-9) <= REACH;
    if (!narrow || held < HELD * rim) hangs += area;
  }
  return { foot, hangs, box: [0, 1, 2].reduce((all, i) => (i === up ? all : all * (high[i] - low[i])), 1) };
}

/** How far along a straight line from `from` the first of these triangles is met, or Infinity. Möller and Trumbore. */
function meets(at: Vec[], tris: Tri[], from: Vec, way: Vec, least: number, most: number): number {
  let first = Infinity;
  for (const tri of tris) {
    const [p, e1, e2] = [at[tri.a], sub(at[tri.b], at[tri.a]), sub(at[tri.c], at[tri.a])];
    const h = cross(way, e2);
    const det = dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(from, p);
    const u = dot(s, h) / det;
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    const q = cross(s, e1);
    const v = dot(way, q) / det;
    if (v < -1e-9 || u + v > 1 + 1e-9) continue;
    const far = dot(e2, q) / det;
    if (far > least && far < most && far < first) first = far;
  }
  return first;
}

/** Every `step`th of a list, so that about `most` are left. */
const some = <T,>(list: T[], most: number): { list: T[]; each: number } => { const each = Math.max(1, Math.ceil(list.length / most)); return { list: list.filter((_, i) => i % each === 0), each }; };

/** Up to this many faces outside threads are looked from: all of them when there are no more, else the largest and an even spread of the rest. */
const SURE = 20_000;
/** Of the turns of threads about this many are looked from, evenly spread, for what is thin between one thread and another. */
const SPARE = 300;

/** A face to look from, and how many faces like it it stands for. */
interface Look { tri: Tri; each: number }
interface Looks {
  /** For thin places: the faces outside threads, and some turns of threads, which can leave a thin wall between two threads. */
  all: Look[];
  /** For what a cutter reaches and a mould lets go of: the faces outside threads only. A thread is made in its own way. */
  plain: Look[];
  /** Whether some face outside threads was not looked from, and the share of that surface whose faces all were. */
  sampled: boolean;
  seen: number;
  /** Every turn of a thread, and every face that is none. */
  turns: Tri[];
  walls: Tri[];
}

/**
 * Which faces are looked from. A thread is drawn with tens of thousands of tiny faces, and so are a ball, a spring or a gear: picked by
 * count, they would use up every look and leave the few large faces of the rest of the part unread. So the turns of threads, which are
 * known, are set aside first, and the other faces are taken by size, the largest first: what is left out, if anything, is the smallest.
 */
function looksOf(tris: Tri[], rough?: Rough): Looks {
  const [plain, turns]: [Tri[], Tri[]] = [[], []];
  for (const tri of tris) (rough?.threads?.(tri.mid) ? turns : plain).push(tri);
  const spread = (list: Tri[], most: number): Look[] => { const { list: picked, each } = some(list, most); return picked.map((tri) => ({ tri, each })); };
  const area = (list: { tri: Tri }[]) => list.reduce((sum, { tri }) => sum + tri.area, 0);
  const every = plain.map((tri): Look => ({ tri, each: 1 }));
  if (plain.length <= SURE) return { all: [...every, ...spread(turns, SPARE)], plain: every, sampled: false, seen: 1, turns, walls: plain };
  // Too many to look from all: the largest for half of the looks, and the others evenly spread for the other half, in the order they are
  // drawn in, so that every stretch of a fine surface is looked at somewhere.
  const least = plain.map((tri) => tri.area).sort((p, q) => q - p)[SURE / 2];
  const [first, others]: [Look[], Tri[]] = [[], []];
  for (const tri of plain) { if (tri.area > least && first.length < SURE / 2) first.push({ tri, each: 1 }); else others.push(tri); }
  const picked = [...first, ...spread(others, SURE / 2)];
  return { all: [...picked, ...spread(turns, SPARE)], plain: picked, sampled: true, seen: area(picked) / Math.max(area(every), 1e-12), turns, walls: plain };
}

/**
 * Finds the faces whose own box reaches into a box, without going through all of them: they are kept by the cells of a grid they lie in.
 * `axes`: the directions the grid is cut along, and the only ones the boxes are compared in.
 */
function cellsOf(at: Vec[], tris: Tri[], least: number, axes: number[]): (low: ArrayLike<number>, high: ArrayLike<number>, out: number[]) => void {
  const count = tris.length;
  const box = new Float64Array(count * 6);
  const [from, to] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (let t = 0; t < count; t += 1) {
    const [a, b, c] = [at[tris[t].a], at[tris[t].b], at[tris[t].c]];
    for (let i = 0; i < 3; i += 1) {
      const [low, high] = [Math.min(a[i], b[i], c[i]), Math.max(a[i], b[i], c[i])];
      box[t * 6 + i * 2] = low;
      box[t * 6 + i * 2 + 1] = high;
      if (low < from[i]) from[i] = low;
      if (high > to[i]) to[i] = high;
    }
  }
  const MOST = 64;
  // A direction the grid is not cut along is one cell deep.
  const used = [0, 1, 2].map((i) => axes.includes(i));
  const size = [0, 1, 2].map((i) => (used[i] ? Math.max(least, (to[i] - from[i]) / MOST, 1e-9) : Infinity));
  const n = [0, 1, 2].map((i) => (used[i] && count ? Math.max(1, Math.min(MOST, Math.ceil((to[i] - from[i]) / size[i]))) : 1));
  const cellAt = (i: number, v: number): number => (n[i] === 1 ? 0 : Math.max(0, Math.min(n[i] - 1, Math.floor((v - from[i]) / size[i]))));
  // Every face is listed under each cell its box touches: counted first, then written, so that the lists lie in one row.
  const range = new Int32Array(count * 6);
  const starts = new Int32Array(n[0] * n[1] * n[2] + 1);
  for (let t = 0; t < count; t += 1) {
    for (let i = 0; i < 3; i += 1) { range[t * 6 + i * 2] = cellAt(i, box[t * 6 + i * 2]); range[t * 6 + i * 2 + 1] = cellAt(i, box[t * 6 + i * 2 + 1]); }
    for (let z = range[t * 6 + 4]; z <= range[t * 6 + 5]; z += 1) for (let y = range[t * 6 + 2]; y <= range[t * 6 + 3]; y += 1) for (let x = range[t * 6]; x <= range[t * 6 + 1]; x += 1) starts[(z * n[1] + y) * n[0] + x + 1] += 1;
  }
  for (let cell = 0; cell < starts.length - 1; cell += 1) starts[cell + 1] += starts[cell];
  const listed = new Int32Array(starts[starts.length - 1]);
  const next = starts.slice(0, -1);
  for (let t = 0; t < count; t += 1) {
    for (let z = range[t * 6 + 4]; z <= range[t * 6 + 5]; z += 1) for (let y = range[t * 6 + 2]; y <= range[t * 6 + 3]; y += 1) for (let x = range[t * 6]; x <= range[t * 6 + 1]; x += 1) { const cell = (z * n[1] + y) * n[0] + x; listed[next[cell]] = t; next[cell] += 1; }
  }
  const stamp = new Int32Array(count);
  let round = 0;
  return (low, high, out) => {
    round += 1;
    out.length = 0;
    const [x0, x1, y0, y1, z0, z1] = [cellAt(0, low[0]), cellAt(0, high[0]), cellAt(1, low[1]), cellAt(1, high[1]), cellAt(2, low[2]), cellAt(2, high[2])];
    for (let z = z0; z <= z1; z += 1) for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) {
      const cell = (z * n[1] + y) * n[0] + x;
      for (let k = starts[cell]; k < starts[cell + 1]; k += 1) {
        const t = listed[k];
        if (stamp[t] === round) continue;
        stamp[t] = round;
        const o = t * 6;
        if ((!used[0] || (box[o] <= high[0] && box[o + 1] >= low[0])) && (!used[1] || (box[o + 2] <= high[1] && box[o + 3] >= low[1])) && (!used[2] || (box[o + 4] <= high[2] && box[o + 5] >= low[2]))) out.push(t);
      }
    }
  };
}

function thinnest(at: Vec[], tris: Tri[], { all: looks, turns, walls }: Looks, rough?: Rough): ShapeFacts["thin"] {
  let best: ShapeFacts["thin"] = null;
  const near = cellsOf(at, tris, THIN_LOOK / 3, [0, 1, 2]);
  const [low, high] = [[0, 0, 0], [0, 0, 0]];
  const behind: Tri[] = [];
  const close: number[] = [];
  for (const { tri } of looks) {
    if (rough?.walls?.(tri.mid)) continue;
    const [nx, ny, nz] = tri.n;
    const [mx, my, mz] = tri.mid;
    const back: Vec = [-nx, -ny, -nz];
    // Its middle, and a spot towards each corner: a large face has more than one place.
    const spots = [null, tri.a, tri.b, tri.c].map((corner) => (corner === null ? tri.mid : [0, 1, 2].map((i) => (tri.mid[i] + at[corner][i]) / 2) as Vec));
    // Only sides that face the other way, and lie close behind this one: looked for where the looks go, and no further.
    for (let i = 0; i < 3; i += 1) {
      low[i] = Infinity;
      high[i] = -Infinity;
      for (const from of spots) for (const end of [from[i], from[i] + back[i] * THIN_LOOK]) { if (end < low[i]) low[i] = end; if (end > high[i]) high[i] = end; }
    }
    near(low, high, close);
    behind.length = 0;
    for (const t of close) {
      const other = tris[t];
      if (other.n[0] * nx + other.n[1] * ny + other.n[2] * nz > -0.9) continue;
      const far = -((other.mid[0] - mx) * nx + (other.mid[1] - my) * ny + (other.mid[2] - mz) * nz);
      if (far > -THIN_LOOK && far < 2 * THIN_LOOK) behind.push(other);
    }
    if (!behind.length) continue;
    for (const from of spots) {
      const far = meets(at, behind, from, back, 1e-5, best?.mm ?? THIN_LOOK);
      if (far >= (best?.mm ?? THIN_LOOK)) continue;
      const [half, to] = [0.5, 1].map((part) => [0, 1, 2].map((i) => from[i] + back[i] * far * part) as Vec);
      // A turn of a thread, and the feather edge where the turns run out at a face, are no walls.
      if (rough?.turns?.(from, to)) continue;
      best = { mm: far, at: half };
    }
  }
  // What is left between a thread and a face beside it: a hole next to it, the outside of a boss, the edge of a plate. A look from that
  // face meets the root of the thread only by luck, between two turns, so this is measured the other way round, from every turn of
  // every thread: straight towards each face close in front of it that is no turn, as far as that face's own plane.
  if (turns.length && walls.length) {
    const beside = cellsOf(at, walls, THIN_LOOK, [0, 1, 2]);
    const one: Tri[] = [walls[0]];
    const between: number[] = [];
    for (const tri of turns) {
      const limit = best?.mm ?? THIN_LOOK;
      const faces = rough?.out?.(tri.mid) ?? tri.n;
      for (let i = 0; i < 3; i += 1) { low[i] = tri.mid[i] - limit; high[i] = tri.mid[i] + limit; }
      beside(low, high, close);
      for (const t of close) {
        const wall = walls[t];
        // The thread lies behind the face and looks the other way, as squarely as any two sides of a wall are asked to. Its own small
        // face has to look that way too, however it leans: the flat end of the part round the thread's mouth is no turn.
        if (dot(wall.n, faces) > -0.9 || dot(wall.n, tri.n) > -0.2) continue;
        const far = dot(sub(wall.mid, tri.mid), wall.n);
        if (!(far > 1e-5 && far < (best?.mm ?? THIN_LOOK)) || rough?.walls?.(wall.mid)) continue;
        one[0] = wall;
        if (meets(at, one, tri.mid, wall.n, 1e-5, THIN_LOOK) === Infinity) continue;
        const to = [0, 1, 2].map((i) => tri.mid[i] + wall.n[i] * far) as Vec;
        // Along the thread this is one of its own turns, or the edge where they run out at a face.
        if (rough?.turns?.(tri.mid, to)) continue;
        // Something else of the part in between: then it is no wall from here to there.
        for (let i = 0; i < 3; i += 1) { low[i] = Math.min(tri.mid[i], to[i]); high[i] = Math.max(tri.mid[i], to[i]); }
        near(low, high, between);
        behind.length = 0;
        for (const other of between) if (tris[other] !== wall && tris[other] !== tri) behind.push(tris[other]);
        if (meets(at, behind, tri.mid, wall.n, 1e-4, far - 1e-4) < Infinity) continue;
        best = { mm: far, at: [0, 1, 2].map((i) => (tri.mid[i] + to[i]) / 2) as Vec };
      }
    }
  }
  return best;
}

function sharpInside(at: Vec[], tris: Tri[], rough?: Rough): NonNullable<ShapeFacts["corners"]> {
  const edges = new Map<number, Tri>();
  const points = at.length;
  const found: { mid: Vec; n1: Vec; n2: Vec }[] = [];
  for (const tri of tris) {
    for (const [from, to] of [[tri.a, tri.b], [tri.b, tri.c], [tri.c, tri.a]]) {
      const other = edges.get(to * points + from);
      if (!other) { edges.set(from * points + to, tri); continue; }
      const turn = dot(other.n, tri.n);
      if (turn > SHARP || turn < GROOVE) continue;
      // The corner is an inside one when the two faces fold towards each other.
      if (dot(cross(tri.n, other.n), sub(at[to], at[from])) >= 0) continue;
      const mid = [0, 1, 2].map((i) => (at[from][i] + at[to][i]) / 2) as Vec;
      if (!rough?.faces?.(mid)) found.push({ mid, n1: tri.n, n2: other.n });
    }
  }
  let [count, first] = [0, null as Vec | null];
  // Each corner is looked from along two lines through the whole part: fewer of them on a surface with very many faces.
  const { list, each } = some(found, Math.round(Math.min(400, Math.max(60, 4e6 / Math.max(1, tris.length)))));
  for (const { mid, n1, n2 } of list) {
    const out = [0, 1, 2].map((i) => n1[i] + n2[i]) as Vec;
    const l = Math.hypot(...out) || 1;
    const from = [0, 1, 2].map((i) => mid[i] + (0.02 * out[i]) / l) as Vec;
    // A cutter makes a sharp corner with its end on one face and its side on the other. It has to get there in a straight line.
    if (meets(at, tris, from, n1, 1e-3, Infinity) === Infinity || meets(at, tris, from, n2, 1e-3, Infinity) === Infinity) continue;
    count += each;
    first ??= mid;
  }
  return { count, at: first };
}

/** Looks from faces along x, y and z, both ways, for something of the part in the way. */
function sights(at: Vec[], tris: Tri[], looks: Look[], seen: (tri: Tri, each: number, blocked: (axis: number, sign: number) => boolean) => void): void {
  // The faces a line along one axis can meet lie over one spot of the other two: kept by that spot, once for each axis that is asked.
  const along: (((low: number[], high: number[], out: number[]) => void) | undefined)[] = [undefined, undefined, undefined];
  const over: Tri[] = [];
  const found: number[] = [];
  for (const { tri, each } of looks) {
    const from = [0, 1, 2].map((m) => tri.mid[m] + 1e-3 * tri.n[m]) as Vec;
    seen(tri, each, (axis, sign) => {
      const lookup = along[axis] ??= cellsOf(at, tris, 0.25, [(axis + 1) % 3, (axis + 2) % 3]);
      lookup(from, from, found);
      over.length = 0;
      for (const t of found) over.push(tris[t]);
      const way: Vec = [0, 0, 0];
      way[axis] = sign;
      return meets(at, over, from, way, 1e-3, Infinity) < Infinity;
    });
  }
}

function heldBy(at: Vec[], tris: Tri[], looks: Look[]): Vec {
  const caught: Vec = [0, 0, 0];
  // The turns of a thread hold on to whatever shapes them. That is told of the thread, with what it needs, and not counted here.
  sights(at, tris, looks, (tri, each, blocked) => {
    for (let axis = 0; axis < 3; axis += 1) {
      // A side wall slides out along the pull. Any other face has to see daylight on its own side.
      if (Math.abs(tri.n[axis]) >= 0.05 && blocked(axis, Math.sign(tri.n[axis]))) caught[axis] += tri.area * each;
    }
  });
  return caught;
}

/** A cutter works with its end or with its side: a face is reached when a straight line leads away from it that does not lean back into it. */
function notReached(at: Vec[], tris: Tri[], looks: Look[]): number {
  let area = 0;
  // The turns of a thread are cut by a tap or a die that follows them, and by no straight cutter: they are not among the looks.
  sights(at, tris, looks, (tri, each, blocked) => {
    for (let axis = 0; axis < 3; axis += 1) for (const sign of [1, -1]) if (tri.n[axis] * sign > -0.05 && !blocked(axis, sign)) return;
    area += tri.area * each;
  });
  return area;
}

/**
 * Places that are not read. `faces`: where the surface is too coarsely drawn to be read face by face, a thread for one: what hangs and what is a
 * corner is not asked there. `walls`: where thin is no fault, the strokes of letters for one: they are no walls. `threads`: between the root
 * and the crest of a thread: its faces are neither reached by a straight cutter nor let go by a mould in two halves, for a thread is made in
 * its own way. `turns`: whether what is measured between two spots is a turn of a thread, or the edge where its turns run out, and no wall.
 */
export interface Rough {
  faces?: (at: Vec) => boolean; walls?: (at: Vec) => boolean; threads?: (at: Vec) => boolean; turns?: (from: Vec, to: Vec) => boolean;
  /** At a turn of a thread: the way the thread as a whole faces there, out of the part and straight across the thread. Its small faces lean every way. */
  out?: (at: Vec) => Vec | null;
  /** The threads cut into the part. */
  cuts?: ThreadCut[];
}

/** How many of these triangles a straight line from `from` goes through. */
function crossings(at: Vec[], tris: Tri[], from: Vec, way: Vec): number {
  let count = 0;
  for (const tri of tris) {
    const [p, e1, e2] = [at[tri.a], sub(at[tri.b], at[tri.a]), sub(at[tri.c], at[tri.a])];
    const h = cross(way, e2);
    const det = dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = sub(from, p);
    const u = dot(s, h) / det;
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1);
    const v = dot(way, q) / det;
    if (v < 0 || u + v > 1) continue;
    if (dot(e2, q) / det > 0) count += 1;
  }
  return count;
}

/**
 * What is left of the part round each thread cut into it: asked at spots just outside the roots of its turns, ring by ring along the thread.
 * A spot is in the part when a straight line from it leaves through the surface an odd number of times: asked along two directions, and
 * along the third when they do not agree.
 */
function roundThreads(at: Vec[], tris: Tri[], cuts: ThreadCut[]): Tapped[] {
  const along: (((low: ArrayLike<number>, high: ArrayLike<number>, out: number[]) => void) | undefined)[] = [undefined, undefined, undefined];
  const found: number[] = [];
  const over: Tri[] = [];
  const odd = (from: Vec, axis: number): boolean => {
    const lookup = along[axis] ??= cellsOf(at, tris, 0.25, [(axis + 1) % 3, (axis + 2) % 3]);
    lookup(from, from, found);
    over.length = 0;
    for (const t of found) over.push(tris[t]);
    const way: Vec = [0, 0, 0];
    way[axis] = 1;
    return crossings(at, over, from, way) % 2 === 1;
  };
  const inside = (from: Vec): boolean => { const [a, b] = [odd(from, 0), odd(from, 1)]; return a === b ? a : odd(from, 2); };
  const AROUND = 12;
  return cuts.map((cut) => {
    let faces = 0;
    for (const tri of tris) {
      const p = cut.into(tri.mid);
      const r = Math.hypot(p[0], p[1]);
      if (r > cut.top - cut.deep - 0.05 && r < cut.top + 0.05 && p[2] > 0 && p[2] < cut.length) faces += 1;
    }
    if (!faces) return { faces, round: 0, turns: 0 };
    // Four rings to a turn, so that the turns in the material are counted to a quarter.
    const rings = Math.max(4, Math.min(64, Math.ceil((4 * cut.length) / cut.pitch)));
    const r = cut.top + 0.06;
    let [round, held] = [0, 0];
    for (let ring = 0; ring < rings; ring += 1) {
      let within = 0;
      for (let i = 0; i < AROUND; i += 1) {
        const turn = (2 * Math.PI * (i + 0.37 + 0.11 * ring)) / AROUND;
        if (inside(cut.place([r * Math.cos(turn), r * Math.sin(turn), ((ring + 0.5) * cut.length) / rings]))) within += 1;
      }
      round = Math.max(round, within / AROUND);
      if (within >= AROUND / 2) held += 1;
    }
    return { faces, round, turns: ((held / rings) * cut.length) / cut.pitch };
  });
}

function read(at: Vec[], tris: Tri[], making: string, rough?: Rough): ShapeFacts {
  const faces = making === "printed" ? facesByEdge(at, tris) : null;
  const looks = looksOf(tris, rough);
  return {
    making,
    area: tris.reduce((sum, tri) => sum + tri.area, 0),
    ...(looks.sampled ? { sampled: true, seen: looks.seen } : {}),
    ...lumps(at, tris),
    thin: thinnest(at, tris, looks, rough),
    ...(faces ? { printed: [printedOn(at, tris, faces, 0, rough), printedOn(at, tris, faces, 1, rough), printedOn(at, tris, faces, 2, rough)] as [Printed, Printed, Printed] } : {}),
    ...(making === "cut" ? { corners: sharpInside(at, tris, rough), unreached: notReached(at, tris, looks.plain) } : {}),
    ...(making === "moulded" ? { undercut: heldBy(at, tris, looks.plain) } : {}),
    ...(rough?.cuts?.length && tris.length ? { tapped: roundThreads(at, tris, rough.cuts) } : {}),
  };
}

/** Reads a part's finished surface. `making`: only what matters for that way of making is looked at. */
export function factsOfMesh(mesh: MeshData, making: string, rough?: Rough): ShapeFacts {
  const { at, tris } = weld(mesh);
  return read(at, tris, making, rough);
}

/**
 * The same from the shape as the kernel holds it, whose corners are not repeated. The pieces are those the kernel itself takes the shape apart
 * into: a skin that turns its inside outwards is a hollow and no piece.
 */
export function factsOfShape(shape: Manifold, making: string, rough?: Rough): ShapeFacts {
  if (shape.isEmpty()) return read([], [], making);
  const mesh = shape.getMesh();
  const [each, points] = [mesh.numProp, mesh.vertProperties];
  const at = Array.from({ length: points.length / each }, (_, i): Vec => [points[i * each], points[i * each + 1], points[i * each + 2]]);
  const tris: Tri[] = [];
  for (let t = 0; t < mesh.triVerts.length; t += 3) {
    const tri = faceOf(at, mesh.triVerts[t], mesh.triVerts[t + 1], mesh.triVerts[t + 2]);
    if (tri) tris.push(tri);
  }
  const facts = read(at, tris, making, rough);
  const parts = shape.decompose();
  try {
    const pieces = parts.flatMap((part): Lump[] => { const volume = part.volume(); const box = part.boundingBox(); return volume > 0 ? [{ volume, low: [...box.min] as Vec, high: [...box.max] as Vec }] : []; }).sort((p, q) => q.volume - p.volume);
    // A piece with a hollow in it is one piece for the kernel and two skins on the surface: the kernel's pieces are the ones that are told.
    return pieces.length ? { ...facts, pieces } : facts;
  } finally {
    for (const part of parts) part.delete();
  }
}

const PIECES = new WeakMap<MeshData, Lump[]>();
/** How many solid pieces a surface is, when only the surface is at hand. Kept with the surface: it is asked again with every change of the load. */
export function piecesOfMesh(mesh: MeshData): Lump[] {
  let pieces = PIECES.get(mesh);
  if (!pieces) {
    const { at, tris } = weld(mesh);
    pieces = lumps(at, tris).pieces;
    PIECES.set(mesh, pieces);
  }
  return pieces;
}

/**
 * What the finished shape of every part says, by part: for whoever has the kernel at hand and wants the making test and the strength test to
 * look at the real shapes. `built`: shapes that are made already.
 */
export function factsOfDesign(k: Kernel, resolved: Resolved, built: ReadonlyMap<string, BuiltPart> = buildDesign(k, resolved)): Record<string, ShapeFacts> {
  const facts: Record<string, ShapeFacts> = {};
  for (const part of resolved.parts) {
    const shape = built.get(part.id)?.shape;
    if (shape && !shape.isEmpty()) facts[part.id] = factsOfShape(shape, part.part.making, roughOf(part, resolved));
  }
  return facts;
}
