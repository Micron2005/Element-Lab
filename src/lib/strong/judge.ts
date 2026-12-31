import { stockOf, type Stock } from "../build/mixes";
import { applyRotation, invert, type ResolvedPart } from "../build/resolve";
import { screwHeights, type MeshData } from "../build/shape";
import type { Design, Side, Vec } from "../build/types";
import { buckles } from "./bend";
import { CannotRun, fineSkin, run, setUp, sizeFor, type Answer, type Job } from "./field";
import { trianglesOf } from "./grid";
import { LASTING_STIFFNESS, limitsOf, stuffOf, type Way } from "./limits";
import type { Bore, Region } from "./places";
import { bendFar, pullAt, tpu, type Bent } from "./soft";
import { solver } from "./sparse";

export const GRAVITY = 9.81;
const AXES = { x: 0, y: 1, z: 2 } as const;
export const TOWARD: Record<Side, Vec> = { bottom: [0, 0, -1], top: [0, 0, 1], left: [-1, 0, 0], right: [1, 0, 0], front: [0, -1, 0], back: [0, 1, 0] };
/** What people print with when they do not say: a fifth filled, and two lines of wall. */
export const INFILL = { pct: 20, walls: 0.9 };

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

/** Everything a judgement needs, in the part's own directions. */
export interface Asked { target: ResolvedPart; long: number; job: Job; stock: Stock; force: number; known: boolean; soft: boolean; lasting: boolean; /** Lies loose on two supports. */ rests: boolean }

/** Turns the settings on the page into what the sums need. Null when the part has no material to judge. */
export function askFor(design: Design, target: ResolvedPart, mesh: MeshData): Asked | null {
  const load = design.tests.load;
  const stock = stockOf(design, target.part);
  if (!stock) return null;
  const into = invert(target.pose);
  const inPart = (world: Vec): Vec => applyRotation(into.r, world).map((v) => (Math.abs(v) < 1e-9 ? 0 : v)) as Vec;
  const down = inPart([0, 0, -1]);
  const tri = trianglesOf(mesh);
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
  let rests = false;
  let hold: Region[];
  switch (load.held) {
    case "one": case "both":
      // Something with a back hangs on its screws and leans on the wall with its foot.
      if (bracket && wall) { hold = bracket.v.screw > 0 ? [{ kind: "bores", bores: boresOf({ ...target, steps: [bracket] }) }, { kind: "heel", toward: wall, down }] : [{ kind: "end", toward: wall }]; break; }
      if (load.held === "one") { hold = [{ kind: "end", toward: back }]; break; }
      rests = Math.abs(down[long]) < 0.5;
      hold = rests ? [{ kind: "rest", toward: back, down }, { kind: "rest", toward: line, down }] : [{ kind: "end", toward: back }];
      break;
    case "holes": hold = bores.length ? [{ kind: "bores", bores }] : []; break;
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
  const way = load.way ?? "bottom";
  const printedHollow = target.part.making === "printed" && target.part.hollowInfill;
  const filled = Math.min(1, Math.max(0, (target.part.infill ?? INFILL.pct) / 100));
  return {
    target, long: size[long], stock, force: forceOf(load), known, soft: stock.known === "tpu", lasting, rests,
    job: {
      mesh, stuff, density: stock.density ?? 0, down, hold, push, rests, limits: limitsOf(stock, target.part, lasting),
      way: way === "in" || way === "out" || way === "twist" ? null : inPart(TOWARD[way]), pull: way === "out", twist: way === "twist",
      // Half the square of how full it is: fits strips of PLA pulled at 10 to 90 % filled (Ahmed and Susmel, 2018).
      ...(printedHollow && filled < 0.999 ? { hollow: { skin: target.part.walls ?? INFILL.walls, stiff: Math.max(0.002, filled ** 2 / 2), heavy: filled } } : {}),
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
  /** `stopped`: it stretched further than can be followed, or it took too long to look further. */
  bent?: { moves: Float32Array; used: Float32Array; steps: SoftStep[]; stopped: "wild" | "late" | null };
  /** The push that makes it give way sideways, N or N·mm. Infinity: none does. */
  sideways: number;
  ms: number;
}

export function judge(asked: Asked, told: (share: number) => void = () => {}, quick = false): Strong {
  const start = performance.now();
  const { job, target } = asked;
  if (asked.soft) return bendRubber(asked, told, start);
  const answer = run(job, (share) => told(share * 0.85), quick);
  if (quick) return { ...answer, part: target.id, force: asked.force, sideways: Infinity, ms: performance.now() - start };
  // The rounds are done, however few it took. What is left is the check for giving way sideways, and it says how far it is too:
  // set up, one sum for the push, then its own rounds.
  told(0.85);
  // Only thin things give way sideways, and they show it with coarse bricks too.
  const tri = trianglesOf(job.mesh);
  const setup = setUp(job, tri, { size: sizeFor(tri, 160) });
  const solve = solver(setup.solid.stiff, setup.solid.ways);
  told(0.875);
  const moved = solve.solve(setup.force).x;
  told(0.9);
  const sideways = buckles(setup.solid, moved, solve, 9, (share) => told(0.9 + 0.1 * share));
  told(1);
  return { ...answer, part: target.id, force: asked.force, sideways, ms: performance.now() - start };
}

/** The longest a reader waits for what happens beyond the push asked about. */
const PATIENCE = 12_000;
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
  const answer = bendFar(solid, { ...solid.stiff, val: solid.stiff.val.slice() }, load.map((v) => v * force), own, rubber, [0.25, 0.5, 1, 1.6, 2.5, 4, 7], (step) => {
    steps.push(stepOf(step));
    told(Math.min(1, step.share * 0.9));
    return step.share < 1 || steps[steps.length - 1].used < 1;
  }, () => performance.now() - start > PATIENCE);
  const now = answer.steps.find((step) => step.share === 1) ?? answer.steps[answer.steps.length - 1];
  if (!now) throw new CannotRun("folds");
  const field = fineSkin(tri, job.mesh, { skin, held, pushed }, wide / 24);
  const { at, out } = field;
  const all = pullAt(solid, now.moved, rubber, Array.from({ length: at.length / 3 }, (_, i) => ({ at: [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]] as Vec, out: [out[i * 3], out[i * 3 + 1], out[i * 3 + 2]] as Vec })), up);
  let reach = 0;
  for (const p of some(pushed, 200)) reach = Math.max(reach, Math.min(...some(held, 200).map((q) => Math.hypot(...p.at.map((v, i) => v - q.at[i])))));
  const area = (list: { area: number }[]) => list.reduce((sum, q) => sum + q.area, 0);
  told(1);
  return {
    part: target.id, force, field, spots: [], loadMove: [0, 0, 0], ownMove: [0, 0, 0], turns: 0, reach, bricks: grid.bricks.length, points: solid.count, change: 0, volume: tri.volume,
    pushedArea: area(pushed), heldArea: area(held), sideways: Infinity, ms: performance.now() - start,
    bent: { moves: Float32Array.from(all.flatMap((p) => p.moved)), used: Float32Array.from(all, (p) => useOf(p).used), steps, stopped: answer.stopped },
  };
}
