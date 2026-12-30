import type { Robot, Spot, Thing, World } from "./types";

export const DEG = Math.PI / 180;
/** Rubber on a dry hard floor holds with about nine tenths of the weight on it. The others are shares of that, and what rolling costs as a share of the weight. */
export const FLOORS: Record<World["floor"], { grip: number; roll: number }> = { hard: { grip: 1, roll: 0.015 }, carpet: { grip: 0.85, roll: 0.05 }, wet: { grip: 0.45, roll: 0.015 }, sand: { grip: 0.55, roll: 0.2 } };
export const turnBy = (x: number, y: number, a: number): Spot => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

export interface Box { x: number; y: number; half: Spot; turn: number }
export const boxOf = (thing: Thing): Box => ({ x: thing.x, y: thing.y, half: [thing.long / 2, thing.wide / 2], turn: thing.turn * DEG });
/** The room ends in walls. For something on wheels a step is one too. */
export const wallsOf = ({ long, wide, things }: World, steps = false): Box[] => [
  ...things.filter((thing) => thing.kind === "wall" || (steps && thing.kind === "step")).map(boxOf),
  { x: -0.5, y: wide / 2, half: [0.5, wide / 2 + 1], turn: 0 }, { x: long + 0.5, y: wide / 2, half: [0.5, wide / 2 + 1], turn: 0 },
  { x: long / 2, y: -0.5, half: [long / 2 + 1, 0.5], turn: 0 }, { x: long / 2, y: wide + 0.5, half: [long / 2 + 1, 0.5], turn: 0 },
];
const into = (box: Box, x: number, y: number): Spot => turnBy(x - box.x, y - box.y, -box.turn);
export const inside = (box: Box, x: number, y: number) => { const [a, b] = into(box, x, y); return Math.abs(a) <= box.half[0] && Math.abs(b) <= box.half[1]; };

/** How far it is to the first wall in this direction. */
export function rayTo(walls: Box[], x: number, y: number, a: number): number {
  let near = Infinity;
  for (const box of walls) {
    const [px, py] = into(box, x, y);
    const [dx, dy] = [Math.cos(a - box.turn), Math.sin(a - box.turn)];
    let [from, to] = [-Infinity, Infinity];
    for (const [p, d, half] of [[px, dx, box.half[0]], [py, dy, box.half[1]]] as const) {
      if (Math.abs(d) < 1e-9) { if (Math.abs(p) > half) from = Infinity; continue; }
      const [one, two] = [(-half - p) / d, (half - p) / d];
      from = Math.max(from, Math.min(one, two));
      to = Math.min(to, Math.max(one, two));
    }
    if (from <= to && to >= 0) near = Math.min(near, Math.max(0, from));
  }
  return near;
}

/** The nearest place on the line, how far off it is, and how far along the line that is. */
export function onLine(line: Spot[], x: number, y: number): { off: number; along: number } {
  let best = { off: Infinity, along: 0 };
  let gone = 0;
  for (let k = 1; k < line.length; k += 1) {
    const [[ax, ay], [bx, by]] = [line[k - 1], line[k]];
    const long = Math.hypot(bx - ax, by - ay);
    const share = long ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long ** 2)) : 0;
    const off = Math.hypot(x - ax - share * (bx - ax), y - ay - share * (by - ay));
    if (off < best.off) best = { off, along: gone + share * long };
    gone += long;
  }
  return best;
}
/** How far the middle of a robot may be from the middle of the line with some part of it still over the line. */
export const nearLine = ({ body, world }: Pick<Robot, "body" | "world">) => (body.wide + world.lineWide) / 2000;
export const lineLong = (line: Spot[]) => line.slice(1).reduce((sum, [x, y], k) => sum + Math.hypot(x - line[k][0], y - line[k][1]), 0);
export const isLoop = (line: Spot[]) => line.length > 3 && Math.hypot(line[0][0] - line[line.length - 1][0], line[0][1] - line[line.length - 1][1]) < 0.02;

/** Light that comes back off the floor. A sensor looks at a round patch, so the edge of the line is not sharp. */
const PATCH = 0.004;
const DARK = 0.08;
export function floorLight(world: World, x: number, y: number): number {
  if (world.line.length < 2) return 1;
  const past = onLine(world.line, x, y).off - world.lineWide / 2000;
  const bare = Math.min(1, Math.max(0, 0.5 + past / (2 * PATCH)));
  return DARK + (1 - DARK) * bare;
}
/** Lux on a sensor that looks this way: the light of the room, and that of every lamp nothing stands in front of. */
export function lampLight(world: World, walls: Box[], x: number, y: number, a: number): number {
  let lux = world.light;
  for (const lamp of world.things) {
    if (lamp.kind !== "lamp") continue;
    const [dx, dy] = [lamp.x - x, lamp.y - y];
    const far = Math.max(0.05, Math.hypot(dx, dy));
    const way = Math.atan2(dy, dx);
    if (rayTo(walls, x, y, way) < far) continue;
    lux += (lamp.much * Math.max(0, Math.cos(way - a))) / far ** 2;
  }
  return lux;
}
/** How steep the floor is here: the pull downhill as a share of the weight, along x and y. */
export function slopeAt(world: World, x: number, y: number): Spot {
  const ramp = world.things.find((thing) => thing.kind === "ramp" && inside(boxOf(thing), x, y));
  if (!ramp) return [0, 0];
  const pull = Math.sin(ramp.much * DEG);
  return [-Math.cos(ramp.turn * DEG) * pull, -Math.sin(ramp.turn * DEG) * pull];
}

/**
 * The floor under a place: how high it is, and the direction straight out of it. For something that is `at` this height already, the side of a
 * step or of the high end of a ramp counts too, when that is the nearer way out.
 */
export function groundAt(world: World, x: number, y: number, at = Infinity): { z: number; out: [number, number, number]; side?: { out: [number, number, number]; deep: number } } {
  let best: ReturnType<typeof groundAt> = { z: 0, out: [0, 0, 1] };
  for (const thing of world.things) {
    if (thing.kind !== "ramp" && thing.kind !== "step") continue;
    const box = boxOf(thing);
    if (!inside(box, x, y)) continue;
    const [a, b] = into(box, x, y);
    const steep = thing.kind === "ramp" ? thing.much * DEG : 0;
    const z = thing.kind === "ramp" ? (a + box.half[0]) * Math.tan(steep) : thing.much / 1000;
    if (z <= best.z) continue;
    const [ox, oy] = turnBy(-Math.sin(steep), 0, box.turn);
    best = { z, out: [ox, oy, Math.cos(steep)] };
    const up = (z - at) * Math.cos(steep);
    const [da, db] = [thing.kind === "ramp" ? box.half[0] - a : box.half[0] - Math.abs(a), box.half[1] - Math.abs(b)];
    const deep = Math.min(da, db);
    if (up > 0.002 && deep < up) {
      const [nx, ny] = da < db ? turnBy(thing.kind === "ramp" ? 1 : Math.sign(a) || 1, 0, box.turn) : turnBy(0, Math.sign(b) || 1, box.turn);
      best.side = { out: [nx, ny, 0], deep };
    }
  }
  return best;
}

export interface Hit { /** Where it touches. */ x: number; y: number; /** Away from the wall. */ nx: number; ny: number; deep: number }
/** Where the robot touches a wall: corners of the one inside the other. */
export function touches(robot: Box, walls: Box[]): Hit[] {
  const hits: Hit[] = [];
  const corners = (box: Box): Spot[] => ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([a, b]) => { const [x, y] = turnBy(a * box.half[0], b * box.half[1], box.turn); return [box.x + x, box.y + y]; });
  const check = (owner: Box, [x, y]: Spot, sign: 1 | -1) => {
    const [a, b] = into(owner, x, y);
    const [da, db] = [owner.half[0] - Math.abs(a), owner.half[1] - Math.abs(b)];
    if (da <= 0 || db <= 0) return;
    const [nx, ny] = da < db ? turnBy(Math.sign(a) || 1, 0, owner.turn) : turnBy(0, Math.sign(b) || 1, owner.turn);
    hits.push({ x, y, nx: nx * sign, ny: ny * sign, deep: Math.min(da, db) });
  };
  const reach = Math.hypot(...robot.half);
  const mine = corners(robot);
  for (const wall of walls) {
    const [a, b] = into(wall, robot.x, robot.y);
    if (Math.abs(a) > wall.half[0] + reach || Math.abs(b) > wall.half[1] + reach) continue;
    for (const corner of mine) check(wall, corner, 1);
    for (const corner of corners(wall)) check(robot, corner, -1);
  }
  return hits;
}
export const footOf = (robot: Robot, x: number, y: number, turn: number): Box => ({ x, y, half: [robot.body.long / 2000, robot.body.wide / 2000], turn });
