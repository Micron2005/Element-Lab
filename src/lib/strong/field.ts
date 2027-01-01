import type { MeshData } from "../build/shape";
import type { Vec } from "../build/types";
import { cutUp, facing, into, trianglesOf, turned, type Fine, type Grid, type Hollow, type Triangles } from "./grid";
import { notchFactor, type Limits, type Way } from "./limits";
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
  /** Inside corners that the shape itself names: the line along the root of each, and its rounding in mm. Sharp ones are found on the skin. */
  notches?: Notch[];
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
export interface Spot { at: Vec; out: Vec; thick: number; load: number[]; own: number[]; loadIn: number[]; ownIn: number[]; /** How far in, as a share of the thickness. */ deep: number; /** Half way through. */ loadMid: number[]; ownMid: number[]; /** An inside corner judged by rule: the plain stress beside it, raised this many times. */ notch?: number }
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
  /** Flat faces that the push presses on, or that hold it up: each with the plain sum for it, the push over the face. */
  bearing?: Bearing[];
}
/** `perN`: how much of what the material takes squeezed is used there for every N of push. `at`: the middle of the face. */
export interface Bearing { where: "pushed" | "held"; area: number; perN: number; way: Way; at: Vec }
export type Trouble = "nothingHeld" | "nothingPushed" | "same" | "loose" | "thin" | "folds" | "slow" | "pieces";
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

/** The spots on the skin do not hang on how the inside is cut up: finer looks at the same part use the same ones. */
export interface KeptSkin { side?: number; skin?: Skin[] }

/** How a side that leans on a wall presses on it: with all of itself, with the edge that lies furthest this way, or not at all. */
type Pressed = { all: true } | { all: false; toward: Vec | null };
/** Found once for each side that leans. */
const PRESSED = new WeakMap<Region, Pressed>();

/**
 * Finds where a side that leans on a wall presses on it, with coarse bricks. The push is put on with nothing but the screws holding. Where
 * the side would then go furthest into the wall, the wall is taken to hold it: all of it when it is pushed flat against the wall, else the
 * edge it tips over, as one line. A strip, held this firmly, would grip that edge like a vice and keep it from tilting, and a wall cannot do
 * that: it does not pull. What goes in less than the edge lifts off as soon as the edge bears. A side that moves away from the wall all over
 * is not held by it at all. The part's own weight is left out: the answer must serve every push, and a push counts for more than the weight.
 */
function pressedOf(job: Job, tri: Triangles, region: Region & { kind: "leans" }): Pressed {
  const setup = setUp(job, tri, { size: sizeFor(tri, 150) }, false, undefined, true);
  const { solid } = setup;
  const all = pickSkin(tri, region)(setup.skin);
  const moved = solver(solid.stiff, solid.ways).solve(setup.force).x;
  let most = 0;
  for (let i = 0; i < moved.length; i += 1) most = Math.max(most, Math.abs(moved[i]));
  const into = all.map((q) => { const found = findBrick(solid, q.at, q.out); return found ? dot(movedAt(solid, moved, found), region.toward) : 0; });
  const deepest = Math.max(0, ...into);
  if (!(deepest > 1e-3 * most)) return { all: false, toward: null };
  const deep = all.filter((_, i) => into[i] > 0.9 * deepest);
  if (deep.length > 0.9 * all.length) return { all: true };
  const middle = (list: Skin[]) => { const area = list.reduce((sum, q) => sum + q.area, 0); return [0, 1, 2].map((i) => list.reduce((sum, q) => sum + q.at[i] * q.area, 0) / area) as Vec; };
  const [from, to] = [middle(all), middle(deep)];
  // Along the wall, from the middle of the side to where it goes in deepest.
  const line = to.map((v, i) => v - from[i]) as Vec;
  const off = dot(line, region.toward);
  const flat = line.map((v, i) => v - off * region.toward[i]) as Vec;
  const l = Math.hypot(...flat);
  return l > 0 ? { all: false, toward: flat.map((v) => v / l) as Vec } : { all: true };
}

/** What the empty part of a brick carries where a thin strut runs through it: a thousandth of a brick five times as thick is an eighth of the strut. */
const THIN_AIR = 1e-4;
/**
 * Cuts the part up and puts the forces on it. `kept`: the skin of an earlier look at the same part, to be used again and filled in.
 * `bare`: without any wall to lean on, to find out where the part would press on one.
 */
export function setUp(job: Job, tri: Triangles, fine: Fine, onlyHeld = false, kept?: KeptSkin, bare = false): Setup {
  const { turn } = fine;
  const grid = cutUp(turn ? turned(tri, turn) : tri, { ...fine, hollow: job.hollow });
  const solid = assemble(grid, job.stuff, fine.split ? THIN_AIR : undefined);
  const wide = Math.max(...tri.high.map((v, i) => v - tri.low[i]));
  const side = Math.min(fine.size / 2, wide / 24);
  // Everything is picked and pushed in the part's own directions, and told to the bricks in theirs.
  const seen = (spots: readonly Skin[]): readonly Skin[] => (turn ? spots.map((q) => ({ ...q, at: into(turn, q.at), out: into(turn, q.out) })) : spots);
  const grip = (to: Solid, spots: readonly Skin[], firm: number, slide: number) => hold(to, seen(spots), firm, slide);
  const skin = kept?.skin && kept.side === side ? kept.skin : skinOf(tri, side, undefined, 60_000);
  if (kept) { kept.side = side; kept.skin = skin; }
  /** What a wall holds of the side that leans on it: the spots that count as held, and where exactly they are held. */
  const leaning = (region: Region & { kind: "leans" }, spots: Skin[]): { spots: Skin[]; at: Skin[] } => {
    if (bare) return { spots: [], at: [] };
    let pressed = PRESSED.get(region);
    if (!pressed) { pressed = pressedOf(job, tri, region); PRESSED.set(region, pressed); }
    if (pressed.all) return { spots, at: spots };
    if (!pressed.toward) return { spots: [], at: [] };
    const at = lineOf(spots, pressed.toward);
    const along = (q: Skin) => dot(q.at, pressed.toward!);
    const edge = Math.min(...at.map(along));
    return { spots: spots.filter((q) => along(q) >= edge - 1e-9), at };
  };
  const parts = job.hold.map((region) => { const spots = pickSkin(tri, region)(skin); return region.kind === "leans" ? { region, ...leaning(region, spots) } : { region, spots, at: spots }; });
  const take = (regions: Region[]) => { const found = new Set(regions.flatMap((region) => parts.find((part) => part.region === region)?.spots ?? pickSkin(tri, region)(skin))); return skin.filter((q) => found.has(q)); };
  const held = take(job.hold);
  const wanted = take(job.push);
  if (!held.length) throw new CannotRun("nothingHeld");
  const fixed = new Set(held);
  const pushed = wanted.filter((q) => !fixed.has(q));
  if (!pushed.length) throw new CannotRun(wanted.length ? "same" : "nothingPushed");
  const E = Math.max(...job.stuff.pull);
  const thick = (2 * tri.volume) / tri.area;
  /**
   * A small face held by a handful of spots is held like a hinge: two spots on the foot of a leg lie on one line. Where whole faces are
   * held by fewer than two dozen spots, the same faces are held by spots close enough to keep them flat, whatever the bricks are like.
   */
  const wholeOf = (spots: Skin[]): Set<number> | null => {
    const faces = new Set(spots.map((q) => q.t));
    const whole = [...faces].reduce((sum, t) => sum + Math.hypot(...facing(tri.corners, t)) / 2, 0);
    const area = spots.reduce((sum, q) => sum + q.area, 0);
    return Math.abs(area - whole) > 1e-6 * whole ? null : faces;
  };
  const flatly = (spots: Skin[]): Skin[] => {
    const faces = spots.length && spots.length < 24 ? wholeOf(spots) : null;
    return faces ? skinOf(tri, Math.sqrt(spots.reduce((sum, q) => sum + q.area, 0) / 400), (t) => faces.has(t), 20_000) : spots;
  };
  /**
   * A push put on at a few spots reads as that many needles once the bricks beside it are finer than the spots lie apart: the end of a
   * strip 1 mm thick, pulled, was torn at an eighth of its strength. So a whole face is pushed at several spots in every brick it touches.
   */
  const evenly = (spots: Skin[]): Skin[] => {
    const faces = spots.length ? wholeOf(spots) : null;
    if (!faces) return spots;
    const widthAt = (axis: number, v: number): number => {
      const list = grid.planes[axis];
      let [low, high] = [0, list.length - 1];
      while (high - low > 1) { const mid = (low + high) >> 1; if (list[mid] <= v) low = mid; else high = mid; }
      return list[high] - list[low];
    };
    // Only how wide the bricks are along the face counts.
    const close = (at0: Vec, out0: Vec) => {
      const [at, out] = turn ? [into(turn, at0), into(turn, out0)] : [at0, out0];
      return Math.min(side, ...[0, 1, 2].filter((i) => Math.abs(out[i]) < 0.9).map((i) => 0.45 * widthAt(i, at[i])));
    };
    const fine = skinOf(tri, close, (t) => faces.has(t), 60_000);
    return fine.length < 60_000 ? fine : spots;
  };
  // What holds it on its own, for whoever adds the rest.
  if (onlyHeld) solid.stiff.val.fill(0);
  if (job.rests) {
    // What lies on a support can tilt there: it bears on one line at its very end. A strip held flat would grip it like a vice.
    // Only one end is kept from sliding, and only along the support: held at both, the part would act as an arch.
    const rests = job.hold.filter((region) => region.kind === "rest").map((region) => pickSkin(tri, region)(skin));
    grip(solid, rests.flatMap((spots, i) => lineOf(spots, job.hold.filter((region) => region.kind === "rest")[i].toward)), (300 * E) / thick, 0);
    grip(solid, rests[0] ?? held, 0, (3e-4 * E) / thick);
  } else if (job.hold.some((region) => region.kind === "leans" || ((region.kind === "bores" || region.kind === "heel") && region.grip))) {
    // Each in its own way: a wall pushes back and lets slide, a screw with a head holds every way, anything else as below.
    const [firm, slide] = [(300 * E) / thick, (0.6 * E) / thick];
    const done = new Set<Skin>();
    for (const { region, spots, at } of parts) {
      if (region.kind === "leans") { grip(solid, at, firm, 0); continue; }
      const left = spots.filter((q) => !done.has(q));
      for (const q of left) done.add(q);
      grip(solid, region.kind === "end" ? flatly(left) : left, firm, (region.kind === "bores" || region.kind === "heel") && region.grip ? firm : slide);
    }
  } else grip(solid, flatly(held), (300 * E) / thick, (0.6 * E) / thick);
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
  const spots = job.twist ? pushed : evenly(pushed);
  const ways = turn ? new Map(seen(spots).map((q, i) => [q, into(turn, push(spots[i]))])) : null;
  const force = ways ? pushOn(solid, [...ways.keys()], (q) => ways.get(q)!) : pushOn(solid, spots, push);
  const real = grid.filled.reduce((sum, share, b) => { const s = solid.size(b); return sum + share * s[0] * s[1] * s[2]; }, 0);
  const down = job.down.map((v) => (((v * job.density * GRAVITY) / 1e6) * grid.heavy * tri.volume) / real) as Vec;
  const own = weigh(solid, turn ? into(turn, down) : down);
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

/** Six stresses: the first times a push, plus the second. */
const add = (a: ArrayLike<number>, b: ArrayLike<number>, k: number): number[] => [a[0] * k + b[0], a[1] * k + b[1], a[2] * k + b[2], a[3] * k + b[3], a[4] * k + b[4], a[5] * k + b[5]];
const scaledBy = (a: ArrayLike<number>, k: number): number[] => [a[0] * k, a[1] * k, a[2] * k, a[3] * k, a[4] * k, a[5] * k];

/**
 * The largest push that keeps this at 1 or under: 0 when it is over with no push at all, Infinity when no push gets it there.
 * `used` must not fall as the push grows.
 */
export function most(used: (force: number) => number): number {
  if (used(0) > 1) return 0;
  let high = 1;
  while (used(high) <= 1) { high *= 4; if (high > 1e15) return Infinity; }
  let low = high / 4;
  if (high === 1) low = 0;
  for (let i = 0; i < 50; i += 1) { const mid = (low + high) / 2; if (used(mid) <= 1) low = mid; else high = mid; }
  return low;
}

/**
 * The same over many places at once: the largest push at which none of them is over 1. A place that is still under 1 at a larger push cannot be
 * the first to give way at a smaller one, so after the first look only the few that are over are followed. `near`: a guess to start from.
 */
function mostOf<T>(all: readonly T[], used: (item: T, force: number) => number, near = 0.8): number {
  const over = (list: readonly T[], force: number) => list.filter((item) => used(item, force) > 1);
  if (over(all, 0).length) return 0;
  const first = Number.isFinite(near) && near > 0 ? near * 1.25 : 1;
  let high = first;
  let low = 0;
  // The first look also says about how far off the push is: where what a push does grows in step with it, the fullest place tells.
  let top = 0;
  let left = all.filter((item) => { const u = used(item, first); if (u > top) top = u; return u > 1; });
  if (!left.length && top > 0) {
    // Instead of four times more again and again, each time over every place: straight to the last push that should still be under 1.
    let [skip, to] = [0, first];
    while (top * 4 ** (skip + 1) <= 1 && to * 4 <= 1e15) { skip += 1; to *= 4; }
    // Nothing over there means nothing over on the way either, as no use falls when the push grows. Otherwise: step by step, as without the guess.
    if (skip > 0 && !over(all, to).length) high = to;
  }
  while (!left.length) { low = high; high *= 4; if (high > 1e15) return Infinity; left = over(all, high); }
  for (let i = 0; i < 50; i += 1) { const mid = (low + high) / 2; const still = over(left, mid); if (still.length) { high = mid; left = still; } else low = mid; }
  return low;
}

/** The push to look at a part under: the one that breaks it. With no such push its own weight alone is looked at, or one N when it weighs nothing. */
const judgedAt = (breaks: number): number => (Number.isFinite(breaks) ? breaks : 1);

/** Its own weight is next to nothing beside most pushes that break a part, and then need not be known as closely. `about`: that push. */
const lightly = ({ own, force }: Setup, about: number): number => { const size = (v: Float64Array) => Math.sqrt(v.reduce((sum, n) => sum + n * n, 0)); return Math.min(0.02, Math.max(1e-3, (1e-3 * size(force) * Math.min(about, 1e15)) / (size(own) || 1))); };

/** `quick`: a rough look with few bricks, to see whether a full one is worth its time. */
export function run(job: Job, told: (share: number) => void = () => {}, quick = false): Answer {
  const tri = trianglesOf(job.mesh);
  if (!(tri.volume > 0)) throw new CannotRun("thin");
  const size = sizeFor(tri, quick ? 200 : 420);
  const allowed = quick ? 3500 : job.most ?? 11_000;
  let near: { at: Vec; size: Vec }[] = [];
  let before: { push: boolean; v: number } | null = null;
  let beforeAll: { push: boolean; v: number } | null = null;
  let change = 1;
  /** How far the answer that is told still moved: `change`, unless a corner judged by rule is the weakest place. */
  let moved = 1;
  let last: { setup: Setup; load: Float64Array; own: Float64Array; a: Stretch; b: Stretch; spots: Spot[] } | null = null;
  const skins: KeptSkin = {};
  for (let go = 0; go < (quick ? 2 : 4); go += 1) {
    // Finer bricks run right through the part, so when there would be too many, all of them are made a little larger.
    // Seven of them were not enough beside a thread, whose turns are the thinnest thing there is: 14,964 bricks and two minutes (B11-9).
    for (let tries = 0; go > 0 && tries < 24 && 9 * cutUp(tri, { size, near }).bricks.length > allowed; tries += 1) near = near.map((spot) => ({ at: spot.at, size: spot.size.map((v) => v * 1.25) as Vec }));
    // A finer look takes seconds: whoever waits hears how far it is at every stage of it, not only at its end.
    const done = (share: number) => told((go + share) / 4);
    const setup = setUp(job, tri, { size, near }, false, skins);
    done(0.1);
    const { solid } = setup;
    const solve = solver(solid.stiff, solid.ways);
    done(0.45);
    const load = solve.solve(setup.force);
    done(0.65);
    if (load.left > 0.02) { if (last) break; throw new CannotRun("loose"); }
    const a = stretch(solid, load.x);
    // Nothing here may hang on the push somebody typed: the same answer serves every push. So everything is weighed at the push that breaks the part.
    const places = skinStress(job, setup, a);
    const alone = mostOf(places, (place, f) => job.limits.used(scaledBy(place.load, f)).used);
    const own = job.density > 0 ? solve.solve(setup.own, lightly(setup, alone)).x : new Float64Array(solid.count * 3);
    done(0.85);
    const b = stretch(solid, own);
    const every = worstSpots(job, tri, setup, a, b, places, alone);
    // Where the bricks are made finer, and when that may stop, is settled by what the bricks themselves read: a corner judged by rule
    // settles at once and would end the finer looks before a rounding beside it is seen properly.
    const spots = every.filter((spot) => !spot.notch);
    const topAt = (f: number) => spots.reduce((top, spot) => Math.max(top, usedAt(job.limits, spot, f).used), 0);
    const breaks = most(topAt);
    const at = judgedAt(breaks);
    // How far the answer still moved: the push that breaks it, or what its own weight uses when that alone is too much or no push matters.
    const now = breaks > 0 && Number.isFinite(breaks) ? { push: true, v: 1 / breaks } : { push: false, v: Math.max(topAt(at), 1e-30) };
    change = before && before.push === now.push ? Math.abs(now.v / before.v - 1) : 1;
    before = now;
    // The same with the corners judged by rule: where one of them is the weakest place, this is how far the answer moved.
    const allAt = (f: number) => every.reduce((top, spot) => Math.max(top, usedAt(job.limits, spot, f).used), 0);
    const breaksAll = most(allAt);
    const nowAll = breaksAll > 0 && Number.isFinite(breaksAll) ? { push: true, v: 1 / breaksAll } : { push: false, v: Math.max(allAt(judgedAt(breaksAll)), 1e-30) };
    const changeAll = beforeAll && beforeAll.push === nowAll.push ? Math.abs(nowAll.v / beforeAll.v - 1) : 1;
    beforeAll = nowAll;
    moved = nowAll.v > now.v * (1 + 1e-9) ? Math.min(change, changeAll) : change;
    const top = Math.max(topAt(at), 1e-30);
    last = { setup, load: load.x, own, a, b, spots: every };
    told((go + 1) / 4);
    if (go > 0 && (change < 0.03 || solid.count > allowed * 0.8)) break;
    // Smaller bricks round the places that matter most.
    const chosen = spots.slice(0, 3).filter((spot) => usedAt(job.limits, spot, at).used > 0.6 * top);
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
    spots, loadMove: mean(load), ownMove: mean(own), reach: far, bricks: setup.grid.bricks.length, points: solid.count, change: Math.min(1, moved), volume: tri.volume,
    // What the twist does is its turning times the force, so this is how far it turns.
    turns: job.twist ? setup.force.reduce((sum, f, i) => sum + f * load[i], 0) : 0,
    pushedArea: pushed.reduce((sum, q) => sum + q.area, 0), heldArea: held.reduce((sum, q) => sum + q.area, 0),
    bearing: bearingOf(job, setup),
  };
}

/**
 * The plain check for a face that is pressed flat: the push over the face, against what the material takes when it is squeezed. A small
 * boss or pad under a push is crushed at that, and so is a small foot that the push stands on, whatever the bricks read beside it (right
 * under a push or a clamp they are not read). No more is counted for a pad that is let into a wide face, although the material around it
 * props it: under an even press on a round patch a wide block first gives beneath the patch at about 1.5 times its yield stress (the
 * shear is greatest about 0.64 radii down; Timoshenko and Goodier, Theory of Elasticity, art. 124), so the plain sum is on the safe side
 * there. Only whole flat faces are checked, pushed squarely: the wall of a hole, a rounding, a strip that stands for a support, a face
 * that leans on a wall and a face pushed along itself have no such sum here. A pull presses nothing.
 */
function bearingOf(job: Job, { held, pushed }: Setup): Bearing[] {
  if (job.twist) return [];
  const area = (list: readonly Skin[]) => list.reduce((sum, q) => sum + q.area, 0);
  const mean = (list: readonly Skin[], of: (q: Skin) => Vec): Vec => { const a = area(list) || 1; return [0, 1, 2].map((i) => list.reduce((sum, q) => sum + of(q)[i] * q.area, 0) / a) as Vec; };
  const flat = (regions: readonly Region[]) => regions.length > 0 && regions.every((region) => region.kind === "end" || region.kind === "faces" || region.kind === "open");
  // Which way the whole push goes, for one N of it.
  const push = job.way ?? mean(pushed, (q) => q.out.map((v) => (job.pull ? v : -v)) as Vec);
  const out: Bearing[] = [];
  const check = (where: Bearing["where"], list: readonly Skin[], sign: number) => {
    const a = area(list);
    const n = mean(list, (q) => q.out);
    const l = Math.hypot(...n);
    // Faces that look different ways, or a rounding: no one flat face.
    if (!(a > 0) || l < 0.97) return;
    const unit = n.map((v) => v / l) as Vec;
    // How squarely the push goes into the face. A pull, or a push along it, presses nothing.
    const into = sign * dot(push, unit);
    if (!(into > 0.7)) return;
    const p = into / a;
    const s = [-p * unit[0] * unit[0], -p * unit[1] * unit[1], -p * unit[2] * unit[2], -p * unit[1] * unit[2], -p * unit[0] * unit[2], -p * unit[0] * unit[1]];
    const u = job.limits.used(s, 0, s);
    if (u.used > 0) out.push({ where, area: a, perN: u.used, way: u.way, at: mean(list, (q) => q.at) });
  };
  if (flat(job.push)) check("pushed", pushed, -1);
  if (flat(job.hold) && !job.rests) check("held", held, 1);
  return out;
}

/** What counts at a spot: just under the skin, unless the skin itself is milder. A bend that fades evenly to the middle still counts in full. */
export function usedAt(limits: Limits, spot: Omit<Spot, "at" | "out" | "thick">, force: number): { used: number; way: Way } {
  const mid = add(spot.loadMid, spot.ownMid, force);
  const skin = limits.used(add(spot.load, spot.own, force), 0, mid);
  const inside = limits.used(add(spot.loadIn, spot.ownIn, force), 0, mid);
  const count = inside.used / (1 - 2 * spot.deep);
  return count < skin.used ? { used: count, way: inside.way } : skin;
}

interface Place { q: Skin; found: NonNullable<ReturnType<typeof findBrick>>; load: number[]; /** On a face that is pushed on: judged by what runs along the face. */ pressed?: true }

/** Of six stresses, only what runs along a face that looks this way: what presses or shears straight through the face is taken out. */
export function alongFace(s: ArrayLike<number>, out: Vec): number[] {
  const m = [[s[0], s[5], s[4]], [s[5], s[1], s[3]], [s[4], s[3], s[2]]];
  const l = Math.hypot(...out) || 1;
  const n = out.map((v) => v / l);
  // P s P, with P = 1 - n n: the part of the stress that lies in the face.
  const sn = m.map((row) => row[0] * n[0] + row[1] * n[1] + row[2] * n[2]);
  const nsn = sn[0] * n[0] + sn[1] * n[1] + sn[2] * n[2];
  const flat = (i: number, j: number) => m[i][j] - sn[i] * n[j] - n[i] * sn[j] + nsn * n[i] * n[j];
  return [flat(0, 0), flat(1, 1), flat(2, 2), flat(1, 2), flat(0, 2), flat(0, 1)];
}

/** A push on round holes is a pin or a screw in them: those are left as they were, with nothing judged on the hole's own wall. */
const pressedFlat = (job: Job): boolean => !job.twist && !job.push.some((region) => region.kind === "bores");

/** What one N (or N·mm) does at each place on the skin that is free to be judged. */
function skinStress(job: Job, { solid, skin, held, pushed }: Setup, a: Stretch): Place[] {
  // Right under a clamp the sums say little: what counts is beside it. A face that is pushed on is judged like any other by what runs along
  // it, the pull or the squeeze of a bend: a shelf with a load on top is pulled along its top at the wall, and that is where acrylic or the
  // layers of a print give way. Only the press of the push itself, straight into the face, is left out there: it has its own check.
  const fixed = new Set(held);
  const pressed = new Set(pushed);
  const judged = pressedFlat(job);
  const free = skin.filter((q) => !fixed.has(q) && (judged || !pressed.has(q)));
  return (free.length ? free : skin).flatMap((q): Place[] => {
    const found = findBrick(solid, q.at, q.out);
    if (!found) return [];
    const load = stressOf(solid.stuff, stretchAt(a, found));
    return [pressed.has(q) && judged ? { q, found, load: alongFace(load, q.out), pressed: true } : { q, found, load }];
  });
}

/** The root of an inside corner: a line, and how far it is rounded. */
export interface Notch { from: Vec; to: Vec; radius: number; /** Straight out of the two faces that meet there. */ faces?: [Vec, Vec]; /** How far the shallower of the two reaches from the corner. */ deep?: number }

const SHARP = new WeakMap<Triangles, Notch[]>();
/**
 * The sharp inside corners of a skin: edges where two faces meet at more than 40 degrees with the part on the outside of the bend, as in
 * the corner of an L or the floor of a pocket. A rounding drawn with flats turns less at each of its edges and is none.
 */
export function sharpInside(tri: Triangles): Notch[] {
  const known = SHARP.get(tri);
  if (known) return known;
  const c = tri.corners;
  const size = Math.max(...tri.high.map((v, i) => v - tri.low[i])) || 1;
  const name = (p: number) => `${Math.round((c[p] / size) * 1e5)},${Math.round((c[p + 1] / size) * 1e5)},${Math.round((c[p + 2] / size) * 1e5)}`;
  const normals: Vec[] = [];
  const edges = new Map<string, { t: number; a: number; b: number; other: number }[]>();
  for (let t = 0; t < tri.count; t += 1) {
    const [p, q, r] = [t * 9, t * 9 + 3, t * 9 + 6];
    const n = cross([c[q] - c[p], c[q + 1] - c[p + 1], c[q + 2] - c[p + 2]], [c[r] - c[p], c[r + 1] - c[p + 1], c[r + 2] - c[p + 2]]);
    const l = Math.hypot(...n) || 1;
    normals.push(n.map((v) => v / l) as Vec);
    const names = [name(p), name(q), name(r)];
    for (const [i, j, k] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) {
      const key = names[i] < names[j] ? `${names[i]}|${names[j]}` : `${names[j]}|${names[i]}`;
      const list = edges.get(key);
      const item = { t, a: t * 9 + i * 3, b: t * 9 + j * 3, other: t * 9 + k * 3 };
      if (list) list.push(item); else edges.set(key, [item]);
    }
  }
  const out: Notch[] = [];
  for (const list of edges.values()) {
    if (list.length !== 2) continue;
    const [one, two] = list;
    const [n1, n2] = [normals[one.t], normals[two.t]];
    if (dot(n1, n2) > 0.766) continue;
    // The far corner of the second face lies on the outer side of the first: the two fold towards each other.
    const rise = (c[two.other] - c[one.a]) * n1[0] + (c[two.other + 1] - c[one.a + 1]) * n1[1] + (c[two.other + 2] - c[one.a + 2]) * n1[2];
    if (rise > 1e-7 * size) out.push({ from: [c[one.a], c[one.a + 1], c[one.a + 2]], to: [c[one.b], c[one.b + 1], c[one.b + 2]], radius: 0, faces: [n1, n2], deep: Math.min(...[one, two].map(({ t, a, b }) => { const n = facing(c, t); return Math.hypot(...n) / (Math.hypot(c[a] - c[b], c[a + 1] - c[b + 1], c[a + 2] - c[b + 2]) || 1); })) });
  }
  SHARP.set(tri, out);
  return out;
}
/**
 * Where two members meet at a slant with a gap between them that closes to nothing: a strut under an arm. A brick that lies across such a gap
 * is one piece, so it glues the two together until the gap is as wide as the brick. With coarse bricks that shortens the strut, and it seemed
 * to take half as much again before it bowed out (B11-4). Returns a spot at each such corner, with the way its line runs and how thick the
 * thinner of the two members is there. Square corners are left out: the bricks are cut along their faces, and glue nothing. So are
 * shallow ones, like the grooves of a thread: no member stands free beside them.
 */
export interface SlantedGap { at: Vec; along: Vec; thick: number; /** Straight out of the thinner member's face. */ face: Vec; /** Which way the thinner member runs, and how far it can be followed in a straight line inside it. */ runs: Vec; long: number }
export function slantedGaps(tri: Triangles): SlantedGap[] {
  const wide = Math.max(...tri.high.map((v, i) => v - tri.low[i]));
  const out: SlantedGap[] = [];
  const square = (n: Vec) => Math.max(...n.map(Math.abs)) > 0.9999;
  for (const { from, to, faces, deep = 0 } of sharpInside(tri)) {
    if (!faces || !(dot(faces[0], faces[1]) < -0.05) || (square(faces[0]) && square(faces[1]))) continue;
    const line = to.map((v, i) => v - from[i]) as Vec;
    const l = Math.hypot(...line);
    if (!(l > 0)) continue;
    const along = line.map((v) => v / l) as Vec;
    const mid = from.map((v, i) => (v + to[i]) / 2) as Vec;
    // From the corner a little way out along each face, then straight through what lies behind it.
    const [one, two] = ([[0, 1], [1, 0]] as const).map(([a, b]) => {
      const off = faces[b].map((v, i) => v - dot(faces[a], faces[b]) * faces[a][i]) as Vec;
      const ol = Math.hypot(...off) || 1;
      const from = mid.map((v, i) => v + (0.02 * wide * off[i]) / ol - 1e-5 * wide * faces[a][i]) as Vec;
      return { thick: reach(tri, from, faces[a].map((v) => -v) as Vec), face: faces[a], from };
    });
    const { thick, face, from: inside } = one.thick <= two.thick ? one : two;
    if (!Number.isFinite(thick) || deep < thick) continue;
    // The bricks' cuts run right through the part, so a line along one of their directions needs one spot, and any other a few.
    const n = Math.max(...along.map(Math.abs)) > 0.999 ? 1 : Math.min(6, Math.ceil(l / (3 * thick)));
    for (let k = 0; k < n; k += 1) {
      const at = from.map((v, i) => v + ((k + 0.5) / n) * line[i]) as Vec;
      // The same corner drawn in several pieces is one corner.
      const same = out.find((other) => { const gap = at.map((v, i) => v - other.at[i]) as Vec; const run = n === 1 && Math.abs(dot(other.along, along)) > 0.999 ? dot(gap, along) : 0; return Math.sqrt(Math.max(0, dot(gap, gap) - run * run)) < 0.5 * thick; });
      // Halfway through the thinner member, both ways along it.
      const runs = cross(along, face);
      const middle = inside.map((v, i) => v - (thick / 2) * face[i]) as Vec;
      const long = reach(tri, middle, runs) + reach(tri, middle, runs.map((v) => -v) as Vec);
      const gap: SlantedGap = { at, along, thick, face, runs, long: Number.isFinite(long) ? long : 0 };
      if (!same) out.push(gap); else if (weakness(gap) > weakness(same)) Object.assign(same, gap, { at: same.at, thick: Math.min(same.thick, thick) }); else same.thick = Math.min(same.thick, thick);
    }
  }
  return out;
}
/** How readily a member bows out: Euler's load goes with its thickness to the third over its length squared. */
export const weakness = ({ thick, long }: { thick: number; long: number }): number => long ** 2 / thick ** 3;
/** From a spot to the nearest point of a line between two ends. */
function toLine(at: Vec, { from, to }: Notch): { gap: number; at: Vec } {
  const e: Vec = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const k = Math.max(0, Math.min(1, ((at[0] - from[0]) * e[0] + (at[1] - from[1]) * e[1] + (at[2] - from[2]) * e[2]) / Math.max(1e-30, dot(e, e))));
  const near: Vec = [from[0] + k * e[0], from[1] + k * e[1], from[2] + k * e[2]];
  return { gap: far(at, near), at: near };
}
/** How many of the most used places are tried as the plain stress beside an inside corner, and how many corners are kept. */
const NOTCHES = { tried: 600, sums: 3e6, measured: 1500, kept: 3 };

/** How many places are looked at closely: the weakest at the push that breaks the part, and the weakest under its own weight alone. */
const LOOKED = { breaking: 24, own: 6 };

function worstSpots(job: Job, tri: Triangles, { solid, held, pushed }: Setup, a: Stretch, b: Stretch, places: Place[], alone: number): Spot[] {
  const all = places.map(({ q, found, load, pressed }) => { const own = stressOf(solid.stuff, stretchAt(b, found)); return { q, load, own: pressed ? alongFace(own, q.out) : own, pressed }; });
  const usedBy = (place: (typeof all)[number], f: number) => job.limits.used(add(place.load, place.own, f)).used;
  // The weakest places are picked at the push that breaks the part, whatever push is asked about later.
  const at = judgedAt(mostOf(all, usedBy, alone));
  /** All places, the most used first. Only the first few are ever wanted, so the best two thousand are put in order first and the rest only if it comes to that: the same order as all at once. */
  const ranked = function* (f: number): Generator<(typeof all)[number]> {
    const used = new Float64Array(all.length);
    let plain = true;
    for (let i = 0; i < all.length; i += 1) { used[i] = usedBy(all[i], f); if (Number.isNaN(used[i])) plain = false; }
    const inOrder = (ids: number[]) => ids.sort((p, q) => used[q] - used[p]);
    const FIRST = 2000;
    if (!plain || all.length < 4 * FIRST) { for (const i of inOrder(Array.from(all, (_, k) => k))) yield all[i]; return; }
    const least = used.slice().sort()[all.length - FIRST];
    const [head, tail]: [number[], number[]] = [[], []];
    for (let i = 0; i < all.length; i += 1) (used[i] >= least ? head : tail).push(i);
    for (const i of inOrder(head)) yield all[i];
    for (const i of inOrder(tail)) yield all[i];
  };
  const wide = Math.max(...tri.high.map((v, i) => v - tri.low[i]));
  // How a clamp or a push really bites is not known, so the sums start a little way beside it. A screw in its hole is known.
  const besideHeld = job.hold.some((region) => region.kind === "bores") ? [] : held;
  const besidePush = job.push.some((region) => region.kind === "bores") ? [] : pushed;
  const clear = 0.3 * Math.min((2 * tri.volume) / tri.area, wide / 10);
  // A place on the pushed face itself is not "beside" the push: it is judged by what runs along the face.
  const tooNear = (place: (typeof all)[number]): boolean => besideHeld.some((other) => far(other.at, place.q.at) < clear) || (!place.pressed && besidePush.some((other) => far(other.at, place.q.at) < clear));
  const kept: { place: (typeof all)[number]; at: number }[] = [];
  let top: (typeof all)[number] | undefined;
  const keep = (list: Iterable<(typeof all)[number]>, f: number, room: number) => {
    for (const place of list) {
      top ??= place;
      if (kept.length >= room) break;
      if (kept.some((other) => far(other.place.q.at, place.q.at) <= wide * 0.02) || tooNear(place)) continue;
      kept.push({ place, at: f });
    }
  };
  keep(ranked(at), at, LOOKED.breaking);
  const first = top;
  // With a small push its own weight may count most, somewhere else.
  if (job.density > 0 && at > 0) keep(ranked(0), 0, kept.length + LOOKED.own);
  if (!kept.length && first) kept.push({ place: first, at });
  const stressAt = (at: Vec, from: number[], own: number[]): [number[], number[]] => { const found = findBrick(solid, at, [0, 0, 0]); return found ? [stressOf(solid.stuff, stretchAt(a, found)), stressOf(solid.stuff, stretchAt(b, found))] : [from, own]; };
  const spots: Spot[] = kept.map(({ place: { q, load, own }, at: judged }) => {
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
    // A slanted way never counts further off than the part is thick right here. Without that, a way that runs along a bar read the stress
    // 15 % of the bar's whole length away, where a bend has long faded, and a bar gripped at both ends was called safe at its collapse load.
    let local = wide;
    const looked = ways.flatMap((way, k): Spot[] => {
      const through = Math.min(wide, reach(tri, from, way) + step);
      if (k === 0) local = through;
      const thick = Math.min(through, local);
      const deep = Math.min(job.limits.deep, 0.15 * thick);
      if (k > 0 && deep < 20 * step) return [];
      const [loadIn, ownIn] = stressAt(q.at.map((v, i) => v + way[i] * deep) as Vec, load, own);
      const [loadMid, ownMid] = stressAt(q.at.map((v, i) => v + (way[i] * thick) / 2) as Vec, load, own);
      return [{ at: q.at, out: q.out, thick, load, own, deep: deep / thick, loadIn, ownIn, loadMid, ownMid }];
    });
    const plain = looked[0];
    const best = looked.reduce((m, n) => (usedAt(job.limits, n, judged).used < usedAt(job.limits, m, judged).used ? n : m));
    return { ...best, thick: plain.thick, loadMid: plain.loadMid, ownMid: plain.ownMid };
  });
  // Bricks cannot show how much a sharp inside corner raises the stress: what they read there depends on their size, and a sharp corner
  // came out milder than a rounded one. So a corner is judged by rule instead: the plain stress beside it, about one thickness away, times
  // the same factor the formulas use. Whichever of the two is worse counts. Metal bends there before it cracks and has no such factor.
  const corners = Number.isFinite(job.limits.deep) ? [...(job.notches ?? []), ...sharpInside(tri)] : [];
  if (corners.length && first) {
    // Nothing of the part is thinner than its thinnest kept spot by much: places nearer to a corner than that need no measuring.
    const thin = Math.min(...spots.map((spot) => spot.thick)) * 0.5;
    const least = usedBy(first, at) / 8;
    // The most used places first, so the first found beside a corner is the worst there. With very many corners, as on a thread, fewer are tried.
    const most = Math.max(NOTCHES.tried, Math.floor(NOTCHES.sums / corners.length));
    let [tried, measured, added] = [0, 0, 0];
    for (const place of ranked(at)) {
      if ((tried += 1) > most || measured >= NOTCHES.measured || added >= NOTCHES.kept || !(usedBy(place, at) > least)) break;
      let near: { gap: number; at: Vec; radius: number; corner: Notch } | null = null;
      for (const corner of corners) { const found = toLine(place.q.at, corner); if (!near || found.gap - corner.radius < near.gap - near.radius) near = { ...found, radius: corner.radius, corner }; }
      if (!near || near.gap - near.radius > 1.5 * wide || near.gap - near.radius < 0.75 * thin) continue;
      if (tooNear(place)) continue;
      const inwards = place.q.out.map((v) => -v) as Vec;
      // The corner's own side: the root lies in the face the place is on, or just off it where the corner is rounded. A place on the far
      // face of the same wall is as near to the root, straight through the wall, and is bent the other way: it says nothing about the corner.
      const toRoot = near.at.map((v, i) => v - place.q.at[i]) as Vec;
      if (dot(toRoot, place.q.out) < -0.25 * near.gap) continue;
      // Nor does the end of the wall, the face the corner's line runs out of: its "thickness" is the wall's whole width.
      const line = near.corner.to.map((v, i) => v - near!.corner.from[i]) as Vec;
      if (Math.abs(dot(line, place.q.out)) > 0.5 * Math.hypot(...line)) continue;
      // A corner that is squeezed shut opens no crack: the factor is for a corner that is pulled open. Which it is shows in the stress
      // across the corner's line, along the face, at the push that breaks the part.
      const flat = toRoot.map((v, i) => v - dot(toRoot, place.q.out) * place.q.out[i]) as Vec;
      const fl = Math.hypot(...flat);
      if (fl > 0) {
        const d = flat.map((v) => v / fl);
        const st = add(place.load, place.own, at);
        const across = st[0] * d[0] * d[0] + st[1] * d[1] * d[1] + st[2] * d[2] * d[2] + 2 * (st[3] * d[1] * d[2] + st[4] * d[0] * d[2] + st[5] * d[0] * d[1]);
        if (!(across > 0)) continue;
      }
      measured += 1;
      const thick = Math.min(wide, reach(tri, place.q.at.map((v, i) => v + inwards[i] * 1e-4 * wide) as Vec, inwards) + 1e-4 * wide);
      const gap = near.gap - near.radius;
      if (gap < 0.75 * thick || gap > 1.5 * thick) continue;
      const raise = notchFactor(job.limits.deep, near.radius, thick);
      const root = near.at;
      if (!(raise > 1.001) || spots.some((spot) => spot.notch && far(spot.at, root) <= wide * 0.02)) continue;
      const times = (list: number[]) => list.map((v) => v * raise);
      const [load, own] = [times(place.load), times(place.own)];
      const [loadMid, ownMid] = stressAt(place.q.at.map((v, i) => v + (inwards[i] * thick) / 2) as Vec, place.load, place.own).map(times);
      spots.push({ at: root, out: place.q.out, thick, load, own, deep: 0, loadIn: load, ownIn: own, loadMid, ownMid, notch: raise });
      added += 1;
    }
  }
  // Metal has no factor for an inside corner, but the bricks read too little right beside one: where a pin leaves a block, the pin's
  // bricks share their corners with the stiff block and smooth the bend away over the last thickness or so, and the pin came out a third
  // stronger than the same pin gripped at its root. So the root is judged by rule here too: the stress on the member's own face, read one
  // and two thicknesses away from the corner, where the bricks can be trusted, and carried on in a straight line to the root. That is how
  // the stress at a welded joint is found from sums like these (Hobbacher, Recommendations for Fatigue Design of Welded Joints and
  // Components, IIW, 2016, section 2.2.3: there from 0.5 and 1.5 thicknesses; the bricks here are coarser, so further out). A bend that
  // grows evenly towards the root comes out exactly; a plain squeeze or pull, the same all along, is left as it is.
  if (!Number.isFinite(job.limits.deep) && !job.twist) {
    const roots = sharpInside(tri);
    const added: Spot[] = [];
    for (const spot of roots.length ? spots.slice(0, 12) : []) {
      let near: { gap: number; at: Vec; corner: Notch } | null = null;
      for (const corner of roots) { const found = toLine(spot.at, corner); if (!near || found.gap < near.gap) near = { ...found, corner }; }
      if (!near || near.gap > 1.5 * spot.thick) continue;
      const toRoot = near.at.map((v, i) => v - spot.at[i]) as Vec;
      const off = dot(toRoot, spot.out);
      const line = near.corner.to.map((v, i) => v - near!.corner.from[i]) as Vec;
      // Only on the corner's own side, and not on the end face its line runs out of (as for the corners of other materials, above).
      if (off < -0.25 * near.gap || Math.abs(dot(line, spot.out)) > 0.5 * Math.hypot(...line)) continue;
      const flat = toRoot.map((v, i) => v - off * spot.out[i]) as Vec;
      const fl = Math.hypot(...flat);
      // Away from the root, along the face. A spot at the very root has no such way of its own: straight off the corner's line.
      const away = fl > 1e-6 * wide ? (flat.map((v) => -v / fl) as Vec) : null;
      if (!away) continue;
      const from = spot.at.map((v, i) => v + flat[i]) as Vec;
      if (added.some((other) => far(other.at, from) <= wide * 0.02)) continue;
      const read = (times: number): [number[], number[]] | null => {
        const p = from.map((v, i) => v + away[i] * times * spot.thick - spot.out[i] * 1e-4 * wide) as Vec;
        // Still on the same member: its skin is right there, looking the same way.
        if (!(reach(tri, p, spot.out) < 1e-3 * wide)) return null;
        // And on a plain stretch of it: a thickness clear of any other corner, and of whatever holds or pushes the part. A short neck
        // between two shoulders has no such stretch, and is left to the bricks.
        const room = Math.min(times, 1) * 0.9 * spot.thick;
        if (roots.some((corner) => toLine(p, corner).gap < room) || held.some((q) => far(q.at, p) < room) || pushed.some((q) => far(q.at, p) < room)) return null;
        const found = findBrick(solid, p, spot.out);
        return found ? [stressOf(solid.stuff, stretchAt(a, found)), stressOf(solid.stuff, stretchAt(b, found))] : null;
      };
      const [one, two] = [read(1), read(2)];
      if (!one || !two) continue;
      const on = (k: 0 | 1) => one[k].map((v, i) => 2 * v - two[k][i]);
      const [load, own] = [on(0), on(1)];
      const [plain, raised] = [job.limits.used(add(one[0], one[1], at)).used, job.limits.used(add(load, own, at)).used];
      // Nothing is made of a straight line that points down towards the root, and none is trusted beyond twice what was read.
      if (!(raised > usedAt(job.limits, spot, at).used) || raised > 2 * plain) continue;
      added.push({ at: from, out: spot.out, thick: spot.thick, load, own, deep: 0, loadIn: load, ownIn: own, loadMid: spot.loadMid, ownMid: spot.ownMid, notch: 1 });
    }
    spots.push(...added);
  }
  return spots.sort((p, q) => usedAt(job.limits, q, at).used - usedAt(job.limits, p, at).used);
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
