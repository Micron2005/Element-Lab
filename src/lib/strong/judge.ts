import { stockOf, type Stock } from "../build/mixes";
import { threadDepth } from "../build/detail";
import { piecesOfMesh, type Lump } from "../build/real";
import { applyRotation, invert, type ResolvedPart } from "../build/resolve";
import { screwHeights, type MeshData } from "../build/shape";
import type { Design, Part, Side, Vec } from "../build/types";
import { bendsEasyWay, bucklesAt, squeezeOf } from "./bend";
import { CannotRun, fineSkin, most, run, setUp, sizeFor, slantedGaps, usedAt, weakness, type Answer, type Job, type Notch, type SlantedGap } from "./field";
import { cutUp, facing, into, trianglesOf, turned, type Fine, type Triangles, type Turn } from "./grid";
import { LASTING_STIFFNESS, limitsOf, stuffOf, type Way } from "./limits";
import { dot, toTriangle, type Bore, type Region } from "./places";
import type { Stuff } from "./solid";
import { bendFar, pullAt, tpu, type Bent } from "./soft";
import { solver } from "./sparse";

export const GRAVITY = 9.81;
const AXES = { x: 0, y: 1, z: 2 } as const;
export const TOWARD: Record<Side, Vec> = { bottom: [0, 0, -1], top: [0, 0, 1], left: [-1, 0, 0], right: [1, 0, 0], front: [0, -1, 0], back: [0, 1, 0] };
/** What people print with when they do not say: a fifth filled, and two lines of wall. */
export const INFILL = { pct: 20, walls: 0.9 };
/** How stiff an infill is beside solid plastic, by how full it is. */
export const infillStiffness = (filled: number): number => (filled <= 0.9 ? Math.max(0.002, filled ** 2 / 2) : 0.405 + (Math.min(1, filled) - 0.9) * 5.95);

/**
 * How much material is in a part, mm³. A print with a hollow infill is its full skin plus the filled share of what lies inside, which is how
 * the solver weighs it (`cutUp` in grid.ts). The skin is taken as its thickness times the part's surface: exact for a flat sheet, a little
 * too much at edges and corners (about 5 % of the skin for a plate ten times as thick as its skin). Without a surface the part counts as solid.
 */
export function stuffIn(part: Pick<Part, "making" | "hollowInfill" | "infill" | "walls">, volume: number, area: number | undefined): number {
  if (part.making !== "printed" || !part.hollowInfill || area === undefined) return volume;
  const filled = Math.min(1, Math.max(0, (part.infill ?? INFILL.pct) / 100));
  const skin = Math.min(volume, area * (part.walls ?? INFILL.walls));
  return skin + filled * (volume - skin);
}

export type Load = Design["tests"]["load"];
/** The push in N, or the twist in N·mm. */
export const forceOf = (load: Load): number => (load.way === "twist" ? (load.turn ?? 1) * 1000 : load.kg * GRAVITY);

/** Round holes cut into the part, along their middle lines, in the part's own mm. */
export function boresOf(target: ResolvedPart): Bore[] {
  return target.steps.flatMap((step): Bore[] => {
    const put = (from: Vec, to: Vec, r: number): Bore => { const at = (p: Vec) => applyRotation(step.pose.r, p).map((v, i) => v + step.pose.t[i]) as Vec; return { from: at(from), to: at(to), r }; };
    if (step.kind === "hole" && step.op === "cut") {
      const half: Vec = [0, 0, 0];
      half[AXES[step.options.along as "x" | "y" | "z"]] = step.v.depth / 2;
      return [put(half.map((v) => -v) as Vec, half, step.v.across / 2)];
    }
    // A hole with a thread cut in it is held by the screw in it, all along its turns. It is drawn wider by its play.
    if (step.kind === "thread" && step.op === "cut") return [{ ...put([0, 0, 0], [0, 0, step.v.length], (step.v.across + step.v.play) / 2), deep: threadDepth(step.v, step.options.form) }];
    if (step.kind === "gear" && step.op === "add" && step.v.bore > 0) return [put([0, 0, 0], [0, 0, step.v.thick], step.v.bore / 2)];
    if (step.kind === "ring" && step.op === "add") return [put([0, 0, 0], [0, 0, step.v.height], step.v.inside / 2)];
    if (step.kind === "screwhole") {
      const down: Vec = [0, 0, 0];
      down[AXES[step.options.along as "x" | "y" | "z"]] = -step.v.depth;
      return [put([0, 0, 0], down, step.v.across / 2)];
    }
    if (step.kind === "bracket" && step.v.screw > 0) {
      const all = screwHeights(step.v);
      return (all[0] - all[1] > step.v.screw * 1.5 ? all : [all[0]]).map((z) => put([0, 0, z], [step.v.thick, 0, z], step.v.screw / 2));
    }
    return [];
  });
}

/** The root of a bracket's rounded inside corner, in the part's own directions. */
function bracketCorner(step: ResolvedPart["steps"][number]): Notch {
  const { thick: t, corner: c, width } = step.v;
  const in45 = t + c * (1 - Math.SQRT1_2);
  const at = (y: number): Vec => applyRotation(step.pose.r, [in45, y, in45]).map((v, i) => v + step.pose.t[i]) as Vec;
  return { from: at(-width / 2), to: at(width / 2), radius: c };
}

/** The way along a wall that leads away from the edge a push tips a back over. Null for a push straight at the wall or away from it, and for a twist. */
function awayFrom(wall: Vec, pushed: Vec | null): Vec | null {
  if (!pushed) return null;
  const into = pushed[0] * wall[0] + pushed[1] * wall[1] + pushed[2] * wall[2];
  const along = pushed.map((v, i) => v - into * wall[i]);
  const l = Math.hypot(...along);
  return l < 0.3 ? null : along.map((v) => -v / l) as Vec;
}

/**
 * The side of a part that lies against what it is screwed to, when it is held by its holes: the one flat outer face that the holes open on.
 * A bracket, a hook with a stem and a foot with a boss have one. A flat plate with holes right through has two, and holes that point
 * different ways may have several: then the face most of the holes open on is taken, or the back the shape names (`prefer`), and failing
 * both, none: the part counts as held at its holes alone. Returns the way out of that face, and the holes that open on it.
 */
export function backOf(tri: Triangles, bores: readonly Bore[], prefer: Vec | null = null): { toward: Vec; bores: Bore[] } | null {
  const size = Math.max(...tri.high.map((v, i) => v - tri.low[i]));
  const ways: Vec[] = [];
  for (const bore of bores) {
    const line = bore.to.map((v, i) => v - bore.from[i]);
    const l = Math.hypot(...line);
    if (!(l > 0)) continue;
    for (const sign of [1, -1]) {
      const d = line.map((v) => (sign * v) / l + 0) as Vec;
      if (!ways.some((w) => w[0] * d[0] + w[1] * d[1] + w[2] * d[2] > 0.999)) ways.push(d);
    }
  }
  const c = tri.corners;
  const found: { toward: Vec; bores: Bore[] }[] = [];
  for (const d of ways) {
    let side = -Infinity;
    for (let i = 0; i < c.length; i += 3) side = Math.max(side, c[i] * d[0] + c[i + 1] * d[1] + c[i + 2] * d[2]);
    // The flat of the outer face on this side.
    const flat: number[] = [];
    let area = 0;
    for (let t = 0; t < tri.count; t += 1) {
      const n = facing(c, t);
      const l = Math.hypot(...n);
      if (!(l > 0) || (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) / l < 0.999) continue;
      if ([0, 3, 6].some((o) => side - (c[t * 9 + o] * d[0] + c[t * 9 + o + 1] * d[1] + c[t * 9 + o + 2] * d[2]) > 0.002 * size)) continue;
      flat.push(t);
      area += l / 2;
    }
    const opens = bores.filter((bore) => {
      const line = bore.to.map((v, i) => v - bore.from[i]);
      const l = Math.hypot(...line);
      if (!(l > 0) || Math.abs(line[0] * d[0] + line[1] * d[1] + line[2] * d[2]) / l < 0.999) return false;
      // Where its middle line meets the face. The rim of the hole lies a hole's half width from there, or a little more with a sunk head.
      const up = side - (bore.from[0] * d[0] + bore.from[1] * d[1] + bore.from[2] * d[2]);
      const along = (line[0] * d[0] + line[1] * d[1] + line[2] * d[2]) / l;
      const far = up / along;
      if (far < -0.002 * size || far > l + 0.002 * size) return false;
      const at = bore.from.map((v, i) => v + (line[i] / l) * far) as Vec;
      return flat.some((t) => { const gap = toTriangle(c, t, at); return gap > 0.5 * bore.r && gap < 2.5 * bore.r; });
    });
    // Something to lean on: more face than holes.
    if (opens.length && area > 4 * opens.reduce((sum, bore) => sum + Math.PI * bore.r * bore.r, 0)) found.push({ toward: d, bores: opens });
  }
  if (found.length < 2) return found[0] ?? null;
  // More than one such face: the one most of the holes open on, or the back the shape itself names. Else none.
  const most = Math.max(...found.map((item) => item.bores.length));
  const best = found.filter((item) => item.bores.length === most);
  if (best.length === 1) return best[0];
  return (prefer && found.find((item) => item.toward[0] * prefer[0] + item.toward[1] * prefer[1] + item.toward[2] * prefer[2] > 0.999)) || null;
}

/**
 * The screws that are counted on to keep a back on its wall. A push along the wall tips the back over the edge it bears on, and the screw
 * furthest from that edge takes the pull. The others are counted as holes only: the same careful picture as the formula for a bracket, whose
 * back bends most beside the arm and not at all at its top screw. A screw nearer the edge that holds as well makes the real thing stronger
 * than this. A push straight at the wall or away from it, or a twist, is held by all of them.
 */
function pulling(bores: Bore[], far: Vec | null): Bore[] {
  if (!far) return bores;
  const from = (bore: Bore) => [0, 1, 2].reduce((sum, i) => sum + ((bore.from[i] + bore.to[i]) / 2) * far[i], 0);
  const furthest = Math.max(...bores.map(from));
  return bores.filter((bore) => from(bore) > furthest - 1e-6 * Math.max(1, Math.abs(furthest)));
}

/** Everything a judgement needs, in the part's own directions. */
export interface Asked { target: ResolvedPart; long: number; job: Job; stock: Stock; force: number; known: boolean; soft: boolean; lasting: boolean; /** Lies loose on two supports. */ rests: boolean; /** The part's pieces, the largest first, when it is in more than one that do not touch. */ pieces?: Lump[]; /** Hangs on a screw and leans on a wall that only pushes back. */ leans?: boolean; /** Held at its holes alone, with nothing behind it. */ bare?: boolean; /** One hole alone holds it: counted as not swinging round it. */ single?: boolean }

/** Turns the settings on the page into what the sums need. Null when the part has no material to judge. */
export function askFor(design: Design, target: ResolvedPart, mesh: MeshData): Asked | null {
  const load = design.tests.load;
  const stock = stockOf(design, target.part);
  if (!stock) return null;
  const into = invert(target.pose);
  const inPart = (world: Vec): Vec => applyRotation(into.r, world).map((v) => (Math.abs(v) < 1e-9 ? 0 : v)) as Vec;
  const down = inPart([0, 0, -1]);
  const tri = trianglesOf(mesh);
  // Pieces that do not touch carry nothing from one to the other: found on the surface, before anything is worked out.
  const pieces = piecesOfMesh(mesh);
  const size = tri.high.map((v, i) => v - tri.low[i]);
  const long = [0, 1, 2].reduce((a, b) => (size[b] > size[a] * 1.001 ? b : a));
  const line: Vec = [0, 0, 0];
  line[long] = 1;
  // The end that is held: the lower one of something that stands, else the first.
  if (line[long] * down[long] < -0.5) line[long] = 1; else if (line[long] * down[long] > 0.5) line[long] = -1;
  const back = line.map((v) => -v) as Vec;
  const bores = boresOf(target);
  const bracket = target.steps[0]?.kind === "bracket" ? target.steps[0] : null;
  const wall = bracket ? applyRotation(bracket.pose.r, [-1, 0, 0]) : null;
  const picked = (at: Vec[] | undefined): Region[] => (at?.length ? [{ kind: "faces", at }] : []);
  const side = (name: Side): Region[] => [{ kind: "end", toward: inPart(TOWARD[name]) }];
  const way = load.way ?? "bottom";
  const pushed = way === "in" || way === "out" || way === "twist" ? null : inPart(TOWARD[way]);
  let rests = false;
  let hold: Region[];
  /** How many holes hold it, when holes do. */
  let screws = 0;
  switch (load.held) {
    case "one": case "both":
      // Something with a back hangs on a screw and leans on the wall. The wall only pushes back, where the back presses on it. Held as if
      // its foot were glued on, the back would carry nothing. Without screw holes it is counted as fixed along the far end of its back,
      // however that is done. Only a push that does not tip it is held by the whole back.
      if (bracket && wall) {
        const far = awayFrom(wall, pushed);
        const own = boresOf({ ...target, steps: [bracket] });
        screws = own.length;
        hold = bracket.v.screw > 0 ? [{ kind: "bores", bores: pulling(own, far), grip: true }, { kind: "leans", toward: wall }]
          : far ? [{ kind: "heel", toward: wall, down: far, grip: true }, { kind: "leans", toward: wall }] : [{ kind: "end", toward: wall }];
        break;
      }
      if (load.held === "one") { hold = [{ kind: "end", toward: back }]; break; }
      rests = Math.abs(down[long]) < 0.5;
      hold = rests ? [{ kind: "rest", toward: back, down }, { kind: "rest", toward: line, down }] : [{ kind: "end", toward: back }];
      break;
    case "holes": {
      // Screwed on through holes in a flat back, a part has that back against the wall, like a bracket hung by its back: the wall pushes
      // back where the back presses on it, and the screws keep it there. With no such back, it is held at its holes with nothing behind.
      const back = bores.length ? backOf(tri, bores, wall) : null;
      screws = bores.length;
      if (back) {
        const others = bores.filter((bore) => !back.bores.includes(bore));
        hold = [{ kind: "bores", bores: pulling(back.bores, awayFrom(back.toward, pushed)), grip: true }, { kind: "leans", toward: back.toward }, ...(others.length ? [{ kind: "bores" as const, bores: others }] : [])];
      } else hold = bores.length ? [{ kind: "bores", bores }] : [];
      break;
    }
    case "picked": hold = picked(load.heldAt); break;
    default: hold = side(load.held);
  }
  let push: Region[];
  switch (load.where) {
    case "tip":
      push = bracket && wall ? [{ kind: "end", toward: wall.map((v) => -v) as Vec }]
        : load.held === "both" && rests ? [{ kind: "middle", toward: down.map((v) => -v) as Vec, along: line }] : [{ kind: "end", toward: line }];
      break;
    case "spread": push = [{ kind: "open", toward: down.map((v) => -v) as Vec }]; break;
    case "holes": push = bores.length ? [{ kind: "bores", bores }] : []; break;
    case "picked": push = picked(load.whereAt); break;
    default: push = side(load.where);
  }
  const lasting = load.staysOn;
  const { stuff, known } = stuffOf(stock, target.part, lasting);
  const printedHollow = target.part.making === "printed" && target.part.hollowInfill;
  const filled = Math.min(1, Math.max(0, (target.part.infill ?? INFILL.pct) / 100));
  return {
    target, long: size[long], stock, force: forceOf(load), known, soft: stock.known === "tpu", lasting, rests,
    ...(hold.some((region) => region.kind === "leans") ? { leans: true } : {}),
    ...(load.held === "holes" && hold.length && !hold.some((region) => region.kind === "leans") ? { bare: true } : {}),
    ...(screws === 1 ? { single: true } : {}),
    ...(pieces.length > 1 ? { pieces } : {}),
    job: {
      mesh, stuff, density: stock.density ?? 0, down, hold, push, rests, limits: limitsOf(stock, target.part, lasting),
      way: pushed, pull: way === "out", twist: way === "twist",
      // A bracket's rounded inside corner is drawn with flats, which the skin alone does not show as a corner: the shape names it.
      ...(bracket && bracket.v.corner > 0 ? { notches: [bracketCorner(bracket)] } : {}),
      // Half the square of how full it is: fits strips of PLA pulled at 10 to 90 % filled (Ahmed and Susmel, 2018). From the last one
      // measured on, a straight line to a solid print: the rule by itself says half as stiff at 99 % and then jumps (B11-15).
      ...(printedHollow && filled < 0.999 ? { hollow: { skin: target.part.walls ?? INFILL.walls, stiff: infillStiffness(filled), heavy: filled } } : {}),
    },
  };
}

/** One step of a rubbery part: how hard it was pushed and what that did. */
export interface SoftStep { force: number; used: number; way: Way; at: Vec; moves: number; stretch: number }
export interface Strong extends Answer {
  part: string;
  /** The push this was worked out for, N or N·mm. */
  force: number;
  /** Rubbery parts: the bent shape and how much of its strength is used at that push. What holds for them does not simply grow with the push. */
  /**
   * `stopped`: it stretched further than can be followed ("wild"), it took too long to look further than what was asked ("late"), it took
   * too long to get as far as what was asked ("slow"), or it tore before that and nothing more needed looking at ("torn").
   */
  bent?: { moves: Float32Array; used: Float32Array; steps: SoftStep[]; stopped: "wild" | "late" | "slow" | "torn" | null };
  /** The push that makes it give way sideways, N or N·mm. Infinity: none does. */
  sideways: number;
  /**
   * The sums for giving way sideways did not settle. `sideways` is then Infinity where they ran wild, or the last number they gave, which
   * may still be too high. Near the push asked for, the check counts as not made.
   */
  sidewaysUnsure?: boolean;
  /** How far the sideways load still moved when the bricks were made finer for it, as a share. Left out where they were not. */
  sidewaysChange?: number;
  ms: number;
}

/** The most bricks the sideways sum is given to follow a thin wall with. More of them take longer than anybody waits. */
const WALL_BRICKS = 700;
/** A part that fills this much of the box round it is one plain bar: a round one fills 0.785 of its box. */
const PLAIN_BAR = 0.75;
/** Above this many times the load that breaks the part, giving way sideways decides nothing, whatever finer bricks would take off it. */
const SIDEWAYS_COUNTS = 8;
/** The sideways load has settled when finer bricks move it by less than this, and is no answer when they still move it by more than that. */
const SIDEWAYS_CALM = 0.06;
const SIDEWAYS_LOST = 0.2;
/**
 * Looks at slanted struts, each finer than the one before: the bricks all along and those right in the gap, in times the strut's thickness,
 * and the share of the size bricks have elsewhere that none is larger than.
 * Bricks that lie along the strut follow it with far fewer. Stuff with a grain keeps the bricks the grain's way.
 */
const ALONG_LOOKS = [[6, 2.5, 1], [4.5, 1.4, 0.8], [3.2, 0.9, 0.65]] as const;
const GAP_LOOKS = [[3, 1, 1], [2, 0.5, 1], [1.4, 0.4, 1]] as const;
/** A member is a strut from this many times as long as thick, and this many of them are looked at: those that bow out first. */
const STRUT = 6;
const MOST_STRUTS = 3;
/** The directions along each strut that meets something at a slant, the most slender first. */
function strutWays(gaps: readonly SlantedGap[]): { turn: Turn; thick: number }[] {
  const ways: { turn: Turn; thick: number }[] = [];
  for (const gap of [...gaps].sort((a, b) => weakness(b) - weakness(a))) {
    if (gap.long < STRUT * gap.thick) continue;
    if (ways.some(({ turn }) => Math.abs(dot(turn[0], gap.runs)) > 0.9999 && Math.abs(dot(turn[2], gap.face)) > 0.9999)) continue;
    ways.push({ turn: [gap.runs, gap.along, gap.face], thick: gap.thick });
  }
  return ways.slice(0, MOST_STRUTS);
}
const alikeEveryWay = ({ pull, side, slip }: Stuff): boolean => [pull, side, slip].every((list) => Math.max(...list) - Math.min(...list) <= 1e-9 * Math.max(...list));
/** With more slanted corners than this (a thread has hundreds) they are not followed one by one. */
const MOST_GAPS = 24;
/** The most bricks a finer look may take. */
const GAP_BRICKS = 1300;

export function judge(asked: Asked, told: (share: number) => void = () => {}, quick = false): Strong {
  const start = performance.now();
  const { job, target } = asked;
  if (asked.pieces) throw new CannotRun("pieces");
  if (asked.soft) return bendRubber(asked, told, start);
  const answer = run(job, (share) => told(share * 0.85), quick);
  if (quick) return { ...answer, part: target.id, force: asked.force, sideways: Infinity, ms: performance.now() - start };
  // The rounds are done, however few it took. What is left is the check for giving way sideways, and it says how far it is too:
  // set up, one sum for the push, then its own rounds.
  told(0.85);
  // Only thin things give way sideways, and they show it with coarse bricks too.
  const tri = trianglesOf(job.mesh);
  let size = sizeFor(tri, 160);
  let setup = setUp(job, tri, { size });
  let solve = solver(setup.solid.stiff, setup.solid.ways);
  told(0.875);
  let first = solve.solve(setup.force);
  const again = (finer: number, more: Partial<Fine> = {}): void => {
    size = finer;
    setup = setUp(job, tri, { size, ...more });
    solve = solver(setup.solid.stiff, setup.solid.ways);
    first = solve.solve(setup.force);
  };
  // A very long, very thin part may not come to rest on bricks this coarse. Once more with finer ones, before anything is read from it.
  if (!(first.left < 0.03)) again(sizeFor(tri, 260));
  told(0.9);
  // Still not at rest: nothing can be read from where the push goes in the part. One case needs no reading: a single plain bar or strip,
  // which fills its own outline, bent the easy way. Its shape as a whole is the shape of its one member, and it has nowhere to fall over
  // to (the rule of round 9, kept for this alone: a wide top on thin legs fills little of its outline and is never passed by it).
  if (!(first.left < 0.03) && !job.twist && tri.volume >= PLAIN_BAR * tri.high.reduce((sum, v, i) => sum * (v - tri.low[i]), 1) && bendsEasyWay(tri, job.way)) {
    told(1);
    return { ...answer, part: target.id, force: asked.force, sideways: Infinity, ms: performance.now() - start };
  }
  // What is merely bent the easy way has nowhere to fall over to: a strip lying flat on two supports sags, and that is all it does.
  // That is asked of every member by itself, from where the push goes in it: a wide top on thin legs is still thin legs.
  // A twist squeezes slantwise all round, and a long shaft can wind itself into a coil: that sum is always made.
  const squeeze = first.left < 0.03 && !job.twist ? squeezeOf(setup.solid, first.x) : { whole: true, width: Infinity };
  if (!squeeze) {
    told(1);
    return { ...answer, part: target.id, force: asked.force, sideways: Infinity, ms: performance.now() - start };
  }
  // A thin wall wrinkles in waves about as long as it is wide. Bricks longer than half its width cannot follow them and call the wall
  // stiffer than it is, so they are made that short, as far as the number of bricks allows.
  if (first.left < 0.03 && squeeze.width / 2 < size / 1.2) again(Math.max(squeeze.width / 2, sizeFor(tri, WALL_BRICKS)));
  const gaps = slantedGaps(tri);
  // Finer looks may follow where there are such gaps: the bar on the page keeps room for them.
  let { times: sideways, settled } = bucklesAt(setup.solid, first.x, solve, 9, (share) => told(0.9 + (gaps.length ? 0.04 : 0.1) * share));
  // Where a slanted strut meets something, coarse bricks glue the narrow gap beside it and make the strut shorter than it is. So the bricks
  // there are made finer until the load settles. Only where giving way sideways can matter beside what breaks the part anyway.
  let change: number | undefined;
  const breaks = most((f) => answer.spots.reduce((top, spot) => Math.max(top, usedAt(job.limits, spot, f).used), 0));
  if (first.left < 0.03 && sideways > 0 && sideways < SIDEWAYS_COUNTS * breaks) {
    const struts = alikeEveryWay(job.stuff) ? strutWays(gaps) : [];
    const ways = struts.length || !gaps.length ? struts : [{ turn: null, thick: Math.min(...gaps.map((gap) => gap.thick)) }];
    const coarse = sideways;
    let found: { times: number; settled: boolean; change: number } | null = null;
    for (const [nth, { turn, thick }] of ways.entries()) {
      // Where all the corners run the same way, along one of the bricks' own directions, nothing changes along them: the bricks stay long there.
      const flat = [0, 1, 2].findIndex((i) => gaps.every(({ along }) => Math.abs(turn ? dot(turn[i], along) : along[i]) > 0.999));
      const looks = turn ? ALONG_LOOKS : GAP_LOOKS;
      // The first look along a strut is another way of looking, so how far it lies from the coarse one says nothing about the bricks.
      let before = turn ? 0 : coarse;
      let last = 0;
      let here: { times: number; settled: boolean; change: number } | null = null;
      for (const [look, [whole, inGap, rest]] of looks.entries()) {
        const fine = (by: number): Fine => {
          const each = (mm: number) => [0, 1, 2].map((i) => (i === flat ? size : Math.min(size * rest * by, size, mm * by))) as Vec;
          return { size, split: true, ...(turn ? { turn } : {}), sides: each(whole * thick), near: gaps.length > MOST_GAPS ? [] : gaps.map((gap) => ({ at: turn ? into(turn, gap.at) : gap.at, size: each(inGap * gap.thick) })) };
        };
        const turnedTri = turn ? turned(tri, turn) : tri;
        let by = 1;
        let count = cutUp(turnedTri, fine(by)).bricks.length;
        while (count > GAP_BRICKS && by < 20) { by *= 1.15; count = cutUp(turnedTri, fine(by)).bricks.length; }
        // No finer than the look before: nothing more can be learnt.
        if (count < 1.15 * last) break;
        last = count;
        again(size, fine(by));
        if (!(first.left < 0.03)) break;
        const now = bucklesAt(setup.solid, first.x, solve, 9, (part) => told(0.94 + (0.06 * (nth + (look + part) / looks.length)) / ways.length));
        if (!(now.times > 0)) break;
        here = { ...now, change: before ? Math.abs(now.times / before - 1) : Infinity };
        before = now.times;
        if (here.change < SIDEWAYS_CALM) break;
      }
      // Every look is at the whole part, and bricks can only make it too stiff: the lowest is the closest.
      if (here && (!found || here.times < found.times)) found = here;
    }
    if (found) ({ times: sideways, settled, change } = found);
    if (gaps.length && (change === undefined || change > SIDEWAYS_LOST)) settled = false;
  }
  told(1);
  // With coarse bricks a very long, very thin part may not come to rest at all: what follows from such a sum is no answer, and no number
  // is kept. Sums that came to rest but were still moving at the last round keep their number, marked: far above the push it does no harm.
  const wild = !(first.left < 0.03) || Number.isNaN(sideways) || !(sideways > 0);
  return { ...answer, part: target.id, force: asked.force, sideways: wild ? Infinity : sideways, ...(wild || !settled ? { sidewaysUnsure: true } : {}), ...(change === undefined ? {} : { sidewaysChange: change }), ms: performance.now() - start };
}

/** The longest a reader waits for what happens beyond the push asked about. */
const PATIENCE = 12_000;
/** The longest a reader waits for a rubbery part at all. The page says so while it waits: "up to half a minute". */
export const SOFT_WAIT = 30_000;
/** Getting as far as the push asked about may take this much of it. The rest is for the picture and the report. */
const SOFT_REACH = 24_000;
/**
 * The push at which a rubbery column bows out all at once, by its stiffness when it is only just squeezed. Followed step by step a straight
 * column passes that push or folds there, and neither keeps any margin from it: so it is worked out by itself, like that of any other part,
 * and counts with the margin (B11-16). Infinity where nothing in the part is squeezed.
 */
function rubberAside(job: Job, tri: Triangles): { times: number; settled: boolean } {
  const none = { times: Infinity, settled: true };
  if (job.twist) return none;
  const setup = setUp(job, tri, { size: sizeFor(tri, 160) });
  const solve = solver(setup.solid.stiff, setup.solid.ways);
  const first = solve.solve(setup.force);
  if (!(first.left < 0.03) || !squeezeOf(setup.solid, first.x)) return none;
  const { times, settled } = bucklesAt(setup.solid, first.x, solve, 9, () => {});
  return times > 0 ? { times, settled } : none;
}
function bendRubber(asked: Asked, told: (share: number) => void, start: number): Strong {
  const { job, force, stock, target } = asked;
  const tri = trianglesOf(job.mesh);
  const { solid, skin, held, pushed, grid, force: load, own } = setUp(job, tri, { size: sizeFor(tri, 170) }, true);
  const rubber = tpu(asked.lasting ? LASTING_STIFFNESS.rubbery : 1);
  const kept = asked.lasting ? stock.longTerm ?? 1 : 1;
  const [along, across] = [stock.grade.along * kept, stock.grade.across * kept];
  const up = target.part.making === "printed" && across < along ? AXES[target.part.up] : -1;
  const useOf = (p: { pull: number; layer: number }): { used: number; way: Way } => (p.layer / across > p.pull / along ? { used: p.layer / across, way: "layers" } : { used: p.pull / along, way: "stuff" });
  const wide = Math.max(...tri.high.map((v, i) => v - tri.low[i]));
  const touched = [...held, ...pushed];
  const clear = 0.3 * Math.min((2 * tri.volume) / tri.area, wide / 10);
  const some = <T,>(list: T[], most: number) => list.filter((_, i) => i % Math.ceil(list.length / most) === 0);
  const near = new Set(touched);
  const free = some(skin.filter((q) => !near.has(q)), 2500).filter((q) => !touched.some((other) => Math.hypot(other.at[0] - q.at[0], other.at[1] - q.at[1], other.at[2] - q.at[2]) < clear));
  const look = free.length ? free : some(skin, 2500);
  const stepOf = ({ share, moved }: Bent): SoftStep => {
    let best = { used: 0, way: "stuff" as Way, i: 0 };
    let [moves, stretch] = [0, 1];
    pullAt(solid, moved, rubber, look, up).forEach((p, i) => { const u = useOf(p); if (u.used > best.used) best = { ...u, i }; stretch = Math.max(stretch, p.stretch); });
    for (const p of pullAt(solid, moved, rubber, some(pushed, 60), -1)) moves = Math.max(moves, Math.hypot(...p.moved));
    return { force: share * force, used: best.used, way: best.way, at: look[best.i].at, moves, stretch };
  };
  const steps: SoftStep[] = [];
  let bar = 0;
  const answer = bendFar(solid, { ...solid.stiff, val: solid.stiff.val.slice() }, load.map((v) => v * force), own, rubber, [0.25, 0.5, 1, 1.6, 2.5, 4, 7], (step) => {
    steps.push(stepOf(step));
    // What has torn needs no more pushing, whether or not all of the push is on yet.
    return steps[steps.length - 1].used < 1;
  }, (done) => {
    const waited = performance.now() - start;
    // The bar moves with the push that is on, and with the time: the wait has an end either way. While the sums for the next push are still
    // coming to rest, it creeps towards that push.
    const next = done < 0.25 ? 0.25 : done < 0.5 ? 0.5 : 1;
    bar = Math.max(bar + 0.15 * Math.max(0, next * 0.9 - bar), Math.min(0.9, Math.max(Math.min(1, done), waited / SOFT_REACH) * 0.9));
    told(bar);
    return done >= 1 ? waited > PATIENCE : waited > SOFT_REACH;
  });
  const now = answer.steps.find((step) => step.share === 1) ?? answer.steps[answer.steps.length - 1];
  // Not even the first quarter: it folds if the sums ran wild, and is merely too slow to follow if the time ran out.
  if (!now) throw new CannotRun(answer.stopped === "late" ? "slow" : "folds");
  const whole = answer.steps.some((step) => step.share >= 1);
  const stopped = whole ? answer.stopped : answer.stopped === "late" ? "slow" : answer.stopped ?? (steps[steps.length - 1].used >= 1 ? "torn" : "wild");
  const field = fineSkin(tri, job.mesh, { skin, held, pushed }, wide / 24);
  const { at, out } = field;
  const all = pullAt(solid, now.moved, rubber, Array.from({ length: at.length / 3 }, (_, i) => ({ at: [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]] as Vec, out: [out[i * 3], out[i * 3 + 1], out[i * 3 + 2]] as Vec })), up);
  told(0.92);
  const aside = rubberAside(job, tri);
  let reach = 0;
  for (const p of some(pushed, 200)) reach = Math.max(reach, Math.min(...some(held, 200).map((q) => Math.hypot(...p.at.map((v, i) => v - q.at[i])))));
  const area = (list: { area: number }[]) => list.reduce((sum, q) => sum + q.area, 0);
  told(1);
  return {
    part: target.id, force, field, spots: [], loadMove: [0, 0, 0], ownMove: [0, 0, 0], turns: 0, reach, bricks: grid.bricks.length, points: solid.count, change: 0, volume: tri.volume,
    pushedArea: area(pushed), heldArea: area(held), sideways: aside.times, ...(aside.settled ? {} : { sidewaysUnsure: true }), ms: performance.now() - start,
    bent: { moves: Float32Array.from(all.flatMap((p) => p.moved)), used: Float32Array.from(all, (p) => useOf(p).used), steps, stopped },
  };
}
