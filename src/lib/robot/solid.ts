import { words } from "../board/letters";
import type { Pose } from "../build/resolve";
import { type Bit, Kit, loop, type P2, type P3, rounded, Solid } from "../solid/solid";
import { facesOf, shapeOf } from "./shape";
import { both, cross, type M3, turned, unit, type V3 } from "./tree";
import type { Eye, Frame, Robot, Spot, Thing, Wheel } from "./types";
import { DEG, groundAt } from "./world";

/** A robot and its room as bodies to look at, in millimetres. `opens` is the part of the form that has to do with it. */
export interface Piece { id: string; bits: Bit[]; opens: string }
export interface Placed { pose: Pose; see: boolean }

const STAND: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const poseOf = (m: M3, [x, y, z]: V3): Pose => ({ r: [[m[0], m[1], m[2]], [m[3], m[4], m[5]], [m[6], m[7], m[8]]], t: [x, y, z] } as Pose);
const HOME: Placed = { pose: poseOf(STAND, [0, 0, 0]), see: true };
const kept = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const TEAL = "#1f8576";
const BLACK = "#1d2123";
const STEEL = "#c9d1d4";

// ---- The room ------------------------------------------------------------------------------------------------------------

const FLOORS = { hard: ["#d3d6cf", "floor"], carpet: ["#64748c", "wall"], wet: ["#a9bcc0", "painted"], sand: ["#d9bf88", "wall"] } as const;
function thingBits(kit: Kit, thing: Thing) {
  if (thing.kind === "lamp") {
    const [x, y] = [thing.x * 1000, thing.y * 1000];
    kit.of(BLACK).drum([x, y], 45, [0, 8], 3).bar([x, y, 6], [x, y, 230], 5);
    kit.of("#fff1c4", "lamp").ball([x, y, 262], 32);
    kit.of("#c9a441", "brass").drum([x, y], 15, [222, 240]);
    return;
  }
  const solid = kit.of(thing.kind === "wall" ? "#c9b592" : "#c79a5b", thing.kind === "wall" ? "wall" : "plywood", thing.kind === "wall");
  for (const face of facesOf(thing)) {
    // Given in no order: each is turned so that it looks away from the middle.
    const corners = face.map(([x, y, z]): P3 => [x * 1000, y * 1000, z * 1000]);
    const [u, v] = [[0, 1, 2].map((k) => corners[1][k] - corners[0][k]), [0, 1, 2].map((k) => corners[2][k] - corners[0][k])] as [number[], number[]];
    const n = cross(u as unknown as V3, v as unknown as V3);
    const mid = [0, 1, 2].map((k) => corners.reduce((sum, corner) => sum + corner[k], 0) / corners.length);
    const inner = [thing.x * 1000, thing.y * 1000, 1];
    const out = n[0] * (mid[0] - inner[0]) + n[1] * (mid[1] - inner[1]) + n[2] * (mid[2] - inner[2]);
    solid.face(...(out < 0 ? corners.reverse() : corners));
  }
}
/** A strip that lies on whatever is under it. */
function tape(solid: Solid, line: readonly Spot[], wide: number, robot: Robot, lift: number) {
  const height = (x: number, y: number) => groundAt(robot.world, x / 1000, y / 1000).z * 1000 + lift;
  line.slice(1).forEach((to, k) => {
    const from = line[k];
    const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const n = Math.max(1, Math.ceil(long / 0.04));
    const [dx, dy] = [((to[0] - from[0]) / (long || 1)) * (wide / 2), ((to[1] - from[1]) / (long || 1)) * (wide / 2)];
    for (let j = 0; j < n; j += 1) {
      const [a, b] = [j / n, (j + 1) / n].map((s): P2 => [(from[0] + (to[0] - from[0]) * s) * 1000, (from[1] + (to[1] - from[1]) * s) * 1000]);
      // Round the corners a little by letting each piece reach half its width into the next.
      const [e, f] = [j === 0 ? 0.4 : 0, j === n - 1 ? 0.4 : 0];
      const at = (x: number, y: number): P3 => [x, y, height(x, y)];
      solid.face(at(a[0] - dx * e + dy, a[1] - dy * e - dx), at(b[0] + dx * f + dy, b[1] + dy * f - dx), at(b[0] + dx * f - dy, b[1] + dy * f + dx), at(a[0] - dx * e - dy, a[1] - dy * e + dx));
    }
  });
}
function roomPieces(robot: Robot): Piece[] {
  const { world, job } = robot;
  const [long, wide] = [world.long * 1000, world.wide * 1000];
  const kit = new Kit();
  const [colour, of] = FLOORS[world.floor];
  kit.of(colour, of).block([0, long], [0, wide], [-12, 0]);
  // Joints between tiles, half a metre apart, to see how far things are.
  if (world.floor === "hard" || world.floor === "wet") {
    const step = Math.max(500, Math.ceil(Math.max(long, wide) / 20 / 500) * 500);
    const lines: { points: P2[]; width: number }[] = [];
    for (let x = step; x < long; x += step) lines.push({ points: [[x, 0], [x, wide]], width: 3 });
    for (let y = step; y < wide; y += step) lines.push({ points: [[0, y], [long, y]], width: 3 });
    kit.of("#aeb4ad", "wall").strips(lines, 0.3);
  }
  const edge = kit.of("#8a9693", "wall");
  edge.block([-15, long + 15], [-15, 0], [-12, 30]).block([-15, long + 15], [wide, wide + 15], [-12, 30]).block([-15, 0], [0, wide], [-12, 30]).block([long, long + 15], [0, wide], [-12, 30]);
  if (world.line.length > 1) tape(kit.of("#17191a", "wall"), world.line, world.lineWide, robot, 0.8);
  const marks = new Kit();
  const spots: [Spot, string][] = job.kind === "stay" ? [[[world.start.x, world.start.y], ""]] : job.kind === "spots" ? job.spots.map((spot, k) => [spot, String(k + 1)]) : [];
  for (const [[x, y], text] of spots) {
    const z = groundAt(world, x, y).z * 1000 + 1.2;
    const ring = marks.of("#1f9c89", "painted");
    const band = Math.max(4, Math.min(12, job.near * 0.08));
    ring.prism(loop(job.near, [x * 1000, y * 1000], 72), [loop(Math.max(1, job.near - band), [x * 1000, y * 1000], 72)], [z - 0.6, z]);
    // Something in the air shows how high it has to stay.
    if (robot.kind === "drone") marks.of("#1f9c89", "painted").tyre([x * 1000, y * 1000, z + job.high * 1000], [0, 0, 1], job.near, Math.max(1.5, job.near * 0.015));
    if (text) ring.strips(words(text, [0, 0], job.near * 0.9).map((points) => ({ points: points.map(([a, b]): P2 => [x * 1000 + a, y * 1000 - b]), width: job.near * 0.13 })), z);
  }
  return [
    { id: "room", bits: kit.bits(), opens: "room" }, { id: "marks", bits: marks.bits(), opens: "job" },
    ...world.things.map((thing): Piece => { const own = new Kit(); thingBits(own, thing); return { id: `thing:${thing.id}`, bits: own.bits(), opens: "room" }; }),
  ];
}

// ---- Things robots are made of -------------------------------------------------------------------------------------------

/** A board with chips on it, along x. */
function electronics(kit: Kit, robot: Robot, [x, y]: P2, z: number, room: P2) {
  const kind = robot.circuit?.parts.find((part) => ["uno", "pico", "esp32"].includes(part.kind))?.kind ?? "pico";
  const [long, wide, colour] = { uno: [68, 53, "#0d7584"], pico: [51, 21, "#1b7145"], esp32: [51, 28, "#17191b"] }[kind] as [number, number, string];
  // A board is as big as it is. On something smaller than that it is shown smaller, so that it does not hide the rest.
  const s = Math.min(1, (room[0] * 0.94) / long, (room[1] * 0.94) / wide);
  const at = (a: number, b: number): P2 => [x + Math.min(a, b) * s, x + Math.max(a, b) * s];
  const side = (a: number, b: number): P2 => [y + Math.min(a, b) * s, y + Math.max(a, b) * s];
  const up = (a: number, b: number): P2 => [z + a * s, z + b * s];
  const [a, b] = [long / 2, wide / 2];
  kit.of(BLACK).block(at(-a + 1, a - 1), side(-b + 0.4, -b + 2.9), up(0, 4)).block(at(-a + 1, a - 1), side(b - 2.9, b - 0.4), up(0, 4));
  kit.of(colour, "pcb").block(at(-a, a), side(-b, b), up(4, 5.6), 1.5 * s);
  const n = Math.floor((long - 4) / 2.54);
  for (let k = 0; k < n; k += 1) for (const row of [-b + 1.65, b - 1.65]) { const px = -a + 2.6 + k * 2.54; kit.of("#d9b04c", "gold").block(at(px - 0.5, px + 0.5), side(row - 0.5, row + 0.5), up(5.6, 6.8)); }
  kit.of(STEEL, "stainless").block(at(-a - 1.5, -a + 6), side(-4, 4), up(5.6, 8.5), 0.5 * s);
  if (kind === "esp32") kit.of(STEEL, "stainless").block(at(a - 24, a - 7), side(-8, 8), up(5.6, 8.6), 0.4 * s, 0.2 * s);
  else if (kind === "uno") kit.of(BLACK).block(at(-6, 28), side(-14, -6), up(5.6, 10), 0.4 * s, 0.4 * s).block(at(-a, -a + 13), side(b - 20, b - 11), up(5.6, 16), 0.5 * s);
  else kit.of(BLACK).block(at(-1, 6), side(-3.5, 3.5), up(5.6, 6.5), 0.2 * s, 0.1 * s).block(at(-13, -9), side(-4, -1), up(5.6, 6.4));
}
/** Round cells in their holder, lying across. */
function cells(kit: Kit, [x, y]: P2, z: number, [long, wide]: P2, high: number) {
  const r = Math.min(7.2, high / 2 - 1.5, long / 2 - 1, wide / 2 - 2);
  if (r < 2) return;
  const n = Math.max(1, Math.min(4, Math.floor(long / (2 * r + 1.5))));
  const half = Math.min(25, wide / 2 - 2) * (r / 7.2 > 0.5 ? 1 : 0.6);
  const each = 2 * r + 1.2;
  kit.of(BLACK).block([x - (n * each) / 2 - 1.5, x + (n * each) / 2 + 1.5], [y - half - 3, y + half + 3], [z, z + r * 0.9], 1);
  for (let k = 0; k < n; k += 1) {
    const at = x + (k - (n - 1) / 2) * each;
    const way = k % 2 ? 1 : -1;
    kit.of("#232a2d", "painted").bar([at, y - half * way, z + r + 1.2], [at, y + half * 0.45 * way, z + r + 1.2], r);
    kit.of("#d58a35", "painted").bar([at, y + half * 0.45 * way, z + r + 1.2], [at, y + half * way, z + r + 1.2], r);
    kit.of(STEEL, "stainless").bar([at, y + half * way, z + r + 1.2], [at, y + (half + 1.6) * way, z + r + 1.2], r * 0.38);
  }
}
const screw = (kit: Kit, at: P2, z: number, r: number) => kit.of(STEEL, "stainless").ball([at[0], at[1], z], r, [0, 90], r * 0.7, 16);
/** Two plates with posts between, a battery below and a board on top. */
function chassis(kit: Kit, robot: Robot, low: number, high: number) {
  const { long, wide } = robot.body;
  const [a, b, tall] = [long / 2, wide / 2, high - low];
  const thick = kept(tall * 0.08, 1, 6);
  const corner = Math.min(long, wide) / 8;
  const small = kept(Math.min(long, wide) / 140, 0.3, 4);
  const posts: P2[] = [[a - corner, b - corner], [a - corner, -b + corner], [-a + corner, b - corner], [-a + corner, -b + corner]];
  const plate = (z: number) => kit.of(TEAL, "painted").prism(rounded([-a, a], [-b, b], corner, 6), [...posts.map((at) => loop(1.6 * small, at, 14)), ...(long > 90 ? [-0.18, 0.18].map((at): P2[] => rounded([at * long - 7 * small, at * long + 7 * small], [b - 9 * small, b - 5 * small], 2 * small)) : []), ...(long > 90 ? [-0.18, 0.18].map((at): P2[] => rounded([at * long - 7 * small, at * long + 7 * small], [-b + 5 * small, -b + 9 * small], 2 * small)) : [])], [z, z + thick]);
  // The board needs some of the height too.
  const top = high - Math.min(tall * 0.3, 10) - thick;
  plate(low);
  if (top - low > 3 * thick) {
    plate(top);
    for (const at of posts) { kit.of("#d9b04c", "brass").bar([...at, low + thick], [...at, top], 2.6 * small, 2.6 * small, 6); screw(kit, at, top + thick, 3 * small); }
    cells(kit, [-long * 0.04, 0], low + thick, [long * 0.62, wide * 0.82], top - low - thick);
  }
  electronics(kit, robot, [-long * 0.05, 0], top + thick, [long * 0.8, wide * 0.8]);
  // Which way is ahead.
  const [tip, arm] = [a - corner * 0.45, Math.min(b * 0.3, corner * 1.4)];
  kit.of("#ffb648", "painted").strips([{ points: [[tip - arm, arm], [tip, 0], [tip - arm, -arm]], width: 3.2 * small }], top + thick + 0.3);
}
/** A servo with its axle along y at the middle. */
function servo(kit: Kit, s: number, bought: boolean) {
  kit.of(bought ? "#25292b" : "#4d575b").block([-16 * s, 7 * s], [-6 * s, 6 * s], [-6.5 * s, 6.5 * s], 0.8 * s);
  kit.of("#f0f2f2", "painted").bar([0, 6 * s, 0], [0, 8.6 * s, 0], 5 * s).bar([0, -8.6 * s, 0], [0, -6 * s, 0], 5 * s);
  kit.of(STEEL, "stainless").bar([0, 8.6 * s, 0], [0, 9.2 * s, 0], 1.6 * s, 1.6 * s, 12).bar([0, -9.2 * s, 0], [0, -8.6 * s, 0], 1.6 * s, 1.6 * s, 12);
}

/** A wheel standing with its axle along y through the middle, so that it can be turned. */
function wheelBits({ kind, rollers, size, motor }: Wheel): Bit[] {
  const kit = new Kit();
  const r = size / 2;
  const half = Math.max(8, size * (kind === "track" ? 0.8 : 0.35)) / 2;
  if (kind === "ball") return kit.of(STEEL, "stainless").ball([0, 0, 0], r) && kit.bits();
  const rim = kit.of(motor ? "#edbf34" : "#aeb8bb", "painted");
  const spokes = (out: number, w: number) => {
    for (let k = 0; k < 5; k += 1) { const m = turned([0, 1, 0], (k / 5) * 2 * Math.PI); rim.add(new Solid().block([r * 0.1, out], [-w, w], [-r * 0.07, r * 0.07]).done(), ([x, y, z]) => [m[0] * x + m[1] * y + m[2] * z, y, m[6] * x + m[7] * y + m[8] * z]); }
    rim.bar([0, -w * 1.15, 0], [0, w * 1.15, 0], r * 0.2);
    kit.of(STEEL, "stainless").bar([0, -w * 1.25, 0], [0, w * 1.25, 0], r * 0.08, r * 0.08, 12);
  };
  const ring = (inner: number, out: number, w: number, solid: Solid) => solid.turned([0, -w, 0], [0, w, 0], [[inner, 0], [out, 0], [out, 2 * w], [inner, 2 * w], [inner, 0]], false, 40);
  if (kind === "track") {
    ring(r * 0.62, r * 0.82, half * 0.9, rim);
    spokes(r * 0.66, half * 0.8);
    return kit.bits();
  }
  if (rollers !== "none") {
    ring(r * 0.55, r * 0.72, half * 0.95, rim);
    spokes(r * 0.6, half * 0.8);
    const lean = { across: 90, left: 45, right: -45 }[rollers] * DEG;
    const n = 9;
    const reach = rollers === "across" ? (Math.PI * r * 0.8) / n : half * 1.2;
    for (let k = 0; k < n; k += 1) {
      const a = (k / n) * 2 * Math.PI;
      const [mid, along] = [[r * 0.84 * Math.cos(a), 0, r * 0.84 * Math.sin(a)], [-Math.sin(a) * Math.sin(lean), Math.cos(lean), Math.cos(a) * Math.sin(lean)]];
      const end = (s: number): P3 => [mid[0] + along[0] * reach * s, mid[1] + along[1] * reach * s, mid[2] + along[2] * reach * s];
      kit.of("#24282a", "rubber").turned(end(-1), end(1), [[0, 0], [r * 0.09, 0], [r * 0.14, reach * 0.4], [r * 0.16, reach], [r * 0.14, reach * 1.6], [r * 0.09, reach * 2], [0, reach * 2]], true, 14);
    }
    return kit.bits();
  }
  // A tyre with blocks, on a rim with spokes.
  const bulge = half * 0.35;
  kit.of("#24282a", "rubber").turned([0, -half, 0], [0, half, 0], [[r * 0.74, half * 0.12], [r * 0.9, 0], [r - bulge * 0.3, bulge * 0.5], [r * 0.985, bulge * 1.4], [r * 0.985, 2 * half - bulge * 1.4], [r - bulge * 0.3, 2 * half - bulge * 0.5], [r * 0.9, 2 * half], [r * 0.74, half * 1.88], [r * 0.74, half * 0.12]], true, 48);
  const treads = kept(Math.round((2 * Math.PI * r) / 9), 14, 40);
  for (let k = 0; k < treads; k += 1) {
    const m = turned([0, 1, 0], (k / treads) * 2 * Math.PI);
    const side = k % 2 ? 1 : -1;
    kit.of("#1c2022", "rubber").add(new Solid().block([r * 0.95, r], [Math.min(side * half * 0.86, -side * half * 0.15), Math.max(side * half * 0.86, -side * half * 0.15)], [-r * 0.05, r * 0.05]).done(), ([x, y, z]) => [m[0] * x + m[2] * z, y, m[6] * x + m[8] * z]);
  }
  ring(r * 0.66, r * 0.76, half * 0.9, rim);
  spokes(r * 0.7, half * 0.45);
  return kit.bits();
}
/** How many pictures a track has, one for each step of its ridges. */
const STEPS = 6;
function trackBits({ size, long }: Wheel, step: number): Bit[] {
  const kit = new Kit();
  const [r, half] = [size / 2, Math.max(8, size * 0.8) / 2];
  const [a, thick] = [long / 2, Math.max(1.5, r * 0.12)];
  const path = (by: number, rad: number): P2 => {
    const [flat, bend] = [2 * a, Math.PI * r];
    const s = ((by % (2 * flat + 2 * bend)) + 2 * flat + 2 * bend) % (2 * flat + 2 * bend);
    if (s < flat) return [-a + s, -rad];
    if (s < flat + bend) { const w = -Math.PI / 2 + (s - flat) / r; return [a + rad * Math.cos(w), rad * Math.sin(w)]; }
    if (s < 2 * flat + bend) return [a - (s - flat - bend), rad];
    const w = Math.PI / 2 + (s - 2 * flat - bend) / r;
    return [-a + rad * Math.cos(w), rad * Math.sin(w)];
  };
  const all = 4 * a + 2 * Math.PI * r;
  const n = Math.max(24, Math.round(all / 4));
  const loopOf = (rad: number) => Array.from({ length: n }, (_, k) => path((k / n) * all, rad));
  const belt = new Solid().prism(loopOf(r - thick * 0.4), [loopOf(r - thick * 1.2)], [-half, half]).done();
  // Built lying down, then stood up on its edge.
  const stand = ([x, y, z]: P3): P3 => [x, -z, y];
  kit.of("#24282a", "rubber").add(belt, stand);
  const ridges = Math.max(12, Math.round(all / (r * 0.42)));
  for (let k = 0; k < ridges; k += 1) {
    const at = ((k + step / STEPS) / ridges) * all;
    const w = (all / ridges) * 0.24;
    const [p, q, s, t] = [path(at - w, r - thick * 0.5), path(at + w, r - thick * 0.5), path(at + w, r), path(at - w, r)];
    kit.of("#1a1d1f", "rubber").add(new Solid().prism([p, t, s, q], [], [-half * 0.96, half * 0.96]).done(), stand);
  }
  return kit.bits();
}

function eyeBits(kit: Kit, eye: Eye, low: number, top: number, s: number) {
  if (eye.sees === "nothing") return;
  const [x, y] = [eye.x, eye.y];
  const [c, d] = [Math.cos(eye.turn * DEG), Math.sin(eye.turn * DEG)];
  /** Ahead, left and up as the eye looks. */
  const put = (of: Solid, make: (own: Solid) => void, z: number) => { const own = new Solid(); make(own); const move = ([a, b, h]: P3): P3 => [a * c - b * d, a * d + b * c, h]; of.add(own.done(), (p) => { const [a, b, h] = move(p); return [x + a, y + b, z + h]; }, false, move); };
  if (eye.sees === "ahead" || eye.sees === "down") {
    const z = eye.sees === "down" ? low - 1 : top + 11 * s;
    if (eye.sees === "down") { put(kit.of("#1b5fae", "pcb"), (own) => own.block([-8 * s, 8 * s], [-16 * s, 16 * s], [-1.2 * s, 0]), z); return; }
    put(kit.of("#1b5fae", "pcb"), (own) => own.block([-1.6 * s, 0], [-22 * s, 22 * s], [-10 * s, 10 * s]), z);
    for (const b of [-13 * s, 13 * s]) {
      put(kit.of(STEEL, "stainless"), (own) => own.bar([0, b, 0], [11 * s, b, 0], 8 * s), z);
      put(kit.of("#3a4347", "painted"), (own) => own.bar([11 * s, b, 0], [11.2 * s, b, 0], 6.4 * s), z);
    }
  } else if (eye.sees === "floor") {
    put(kit.of("#1b5fae", "pcb"), (own) => own.block([-7 * s, 7 * s], [-5 * s, 5 * s], [-1.4 * s, 0]), low);
    put(kit.of(BLACK), (own) => own.block([-3 * s, 3 * s], [-4 * s, 4 * s], [-4 * s, -1.4 * s]), low);
  } else if (eye.sees === "light") {
    put(kit.of("#e4d9bb", "painted"), (own) => own.drum([0, 0], 5 * s, [3 * s, 5.5 * s], 0.4 * s), top);
    put(kit.of("#b4431f", "painted"), (own) => own.strips([{ points: [[-3 * s, -2.4 * s], [3 * s, -2.4 * s], [3 * s, 0], [-3 * s, 0], [-3 * s, 2.4 * s], [3 * s, 2.4 * s]], width: 0.9 * s }], 5.55 * s), top);
    put(kit.of(STEEL, "tin"), (own) => own.bar([0, -2 * s, 0], [0, -2 * s, 3 * s], 0.4 * s, 0.4 * s, 8).bar([0, 2 * s, 0], [0, 2 * s, 3 * s], 0.4 * s, 0.4 * s, 8), top);
  } else if (eye.sees === "bump") {
    put(kit.of(BLACK), (own) => own.block([-6 * s, 0], [-10 * s, 10 * s], [-3 * s, 3 * s], 0.6 * s), low + 8 * s);
    put(kit.of(STEEL, "stainless"), (own) => own.wire([[0, -8 * s, 0], [4 * s, 9 * s, 0], [6 * s, 12 * s, 0]], 0.8 * s), low + 8 * s);
  } else {
    put(kit.of("#5e2478", "pcb"), (own) => own.block([-8 * s, 8 * s], [-6 * s, 6 * s], [0, 1.4 * s]), top);
    put(kit.of(BLACK), (own) => own.block([-2 * s, 2 * s], [-2 * s, 2 * s], [1.4 * s, 2.4 * s]), top);
  }
}

// ---- The robots ----------------------------------------------------------------------------------------------------------

/** How far the underside of a robot on wheels is off the floor. */
export const clearOf = ({ wheels }: Robot) => { const r = Math.min(...wheels.filter((wheel) => wheel.kind !== "ball").map((wheel) => wheel.size / 2)); return Number.isFinite(r) ? r * 0.6 : 5; };
const linkThick = (long: number) => kept(long * 0.16, 2.5, 40);

function rollingPieces(robot: Robot): Piece[] {
  const { wheels, body, kind } = robot;
  const kit = new Kit();
  const axle = Math.max(0, ...wheels.filter((wheel) => wheel.kind === "wheel").map((wheel) => wheel.size / 2));
  const [low, high] = kind === "balance" ? [0, Math.max(10, body.tall - axle)] : [clearOf(robot), clearOf(robot) + body.tall];
  chassis(kit, robot, low, high);
  const s = kept(Math.min(body.long, body.wide) / 140, 0.35, 3);
  for (const eye of robot.eyes) eyeBits(kit, eye, low, high - Math.min((high - low) * 0.3, 10), s);
  for (const wheel of wheels) {
    const at = wheel.size / 2 - (kind === "balance" ? axle : 0);
    if (wheel.kind === "ball") {
      kit.of("#e9eded", "painted").turned([wheel.x, wheel.y, at], [wheel.x, wheel.y, at + 1], [[wheel.size * 0.53, 0], [wheel.size * 0.62, 0], [wheel.size * 0.62, wheel.size * 0.5], [0, Math.max(wheel.size * 0.6, low - at)]], false, 28);
      continue;
    }
    if (!wheel.motor) { kit.of(STEEL, "stainless").bar([wheel.x, wheel.y, at], [wheel.x, wheel.y - Math.sign(wheel.y || 1) * wheel.size * 0.5, at], wheel.size * 0.05); continue; }
    // A small motor with its gearbox, from the wheel towards the middle.
    const m = wheel.size / 65;
    const side = Math.sign(wheel.y || 1);
    const half = Math.max(8, wheel.size * (wheel.kind === "track" ? 0.8 : 0.35)) / 2;
    const [near, far] = [wheel.y - side * (half + 2 * m), wheel.y - side * (half + 21 * m)];
    const back = wheel.x > 0 ? -1 : 1;
    const span = (p: number, q: number): P2 => [Math.min(p, q), Math.max(p, q)];
    kit.of("#edbf34", "painted").block(span(wheel.x - back * 11 * m, wheel.x + back * 26 * m), span(near, far), [at - 11 * m, at + 11 * m], 2 * m, 1 * m);
    kit.of(STEEL, "stainless").bar([wheel.x + back * 26 * m, (near + far) / 2, at], [wheel.x + back * 50 * m, (near + far) / 2, at], 9.5 * m);
    kit.of(BLACK).bar([wheel.x + back * 50 * m, (near + far) / 2, at], [wheel.x + back * 53 * m, (near + far) / 2, at], 8 * m);
  }
  const out: Piece[] = [{ id: "body", bits: kit.bits(), opens: "body" }];
  for (const wheel of wheels) {
    if (wheel.kind === "track") {
      out.push({ id: `wheel:${wheel.id}`, bits: wheelBits(wheel), opens: "wheels" }, { id: `wheel:${wheel.id}:2`, bits: wheelBits(wheel), opens: "wheels" });
      for (let k = 0; k < STEPS; k += 1) out.push({ id: `track:${wheel.id}:${k}`, bits: trackBits(wheel, k), opens: "wheels" });
    } else out.push({ id: `wheel:${wheel.id}`, bits: wheelBits(wheel), opens: "wheels" });
  }
  return out;
}

function flyingPieces(robot: Robot): Piece[] {
  const { props, body } = robot;
  const kit = new Kit();
  const span = Math.max(20, ...props.map((prop) => Math.hypot(prop.x, prop.y)));
  const s = kept(span / 90, 0.3, 8);
  const [a, b] = [body.long * 0.32, body.wide * 0.3];
  const mid = Math.min(body.tall * 0.55, ...props.map((prop) => Math.max(4 * s, prop.up * 0.6)));
  const carbon = kit.of("#23282b", "painted");
  carbon.block([-a, a], [-b, b], [mid, mid + 2 * s], Math.min(a, b) * 0.4).block([-a * 0.8, a * 0.8], [-b * 0.8, b * 0.8], [mid + 12 * s, mid + 13.6 * s], Math.min(a, b) * 0.3);
  for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) kit.of("#d9b04c", "brass").bar([x * a * 0.6, y * b * 0.6, mid + 2 * s], [x * a * 0.6, y * b * 0.6, mid + 12 * s], 1.6 * s, 1.6 * s, 8);
  electronics(kit, robot, [0, 0], mid + 13.6 * s, [a * 1.5, b * 1.5]);
  kit.of("#c9ced1", "painted").block([-a * 0.9, a * 0.7], [-b * 0.6, b * 0.6], [mid - Math.min(mid * 0.8, 9 * s), mid - 0.5], 1.5 * s, 1 * s);
  for (const prop of props) {
    const long = Math.hypot(prop.x, prop.y) || 1;
    const [ux, uy] = [prop.x / long, prop.y / long];
    const top = prop.up - 1.5 * s;
    const can = kept(prop.size * 0.09, 2, 40);
    const from = Math.min(a, b) * 0.5;
    const w = 4 * s;
    carbon.prism([[ux * from + uy * w, uy * from - ux * w], [prop.x + uy * w, prop.y - ux * w], [prop.x - uy * w, prop.y + ux * w], [ux * from - uy * w, uy * from + ux * w]], [], [mid - 2 * s, mid + 2 * s]);
    carbon.drum([prop.x, prop.y], can * 1.35, [mid - 2 * s, mid + 3 * s], 0.5 * s);
    kit.of(STEEL, "stainless").drum([prop.x, prop.y], can, [mid + 3 * s, Math.max(mid + 4 * s, top)], can * 0.12);
    kit.of("#b8643a", "copper").drum([prop.x, prop.y], can * 0.8, [mid + 2.5 * s, mid + 4 * s]);
    kit.of("#2f373a", "rubber").bar([prop.x, prop.y, mid - 2 * s], [prop.x + ux * 3 * s, prop.y + uy * 3 * s, 2 * s], 1.8 * s).ball([prop.x + ux * 3 * s, prop.y + uy * 3 * s, 2 * s], 2 * s);
  }
  for (const eye of robot.eyes) eyeBits(kit, eye, mid - 2 * s, mid + 15 * s, kept(s * 0.7, 0.3, 2));
  kit.of("#ffb648", "painted").strips([{ points: [[a * 0.62, b * 0.35], [a * 0.92, 0], [a * 0.62, -b * 0.35]], width: 3 * s }], mid + 2 * s + 0.2);
  return [{ id: "body", bits: kit.bits(), opens: "body" }, ...props.flatMap((prop): Piece[] => {
    const blade = new Kit();
    const r = prop.size / 2;
    const hub = kept(r * 0.09, 1.2, 25);
    const solid = blade.of(prop.x > 0 ? "#f08a3c" : "#e9eded", "painted");
    solid.drum([0, 0], hub, [-hub * 0.6, hub * 0.7], hub * 0.2, 24);
    const turn = prop.way === "left" ? 1 : -1;
    const n = 12;
    for (let k = 0; k < prop.blades; k += 1) {
      const by = (k / prop.blades) * 2 * Math.PI;
      const rows = Array.from({ length: n + 1 }, (_, j) => {
        const at = hub * 0.6 + ((r - hub * 0.6) * j) / n;
        const share = at / r;
        // Steep near the middle and flat at the tip, as it has to screw itself through the air.
        const lean = Math.min(0.9, Math.atan(prop.pitch / (2 * Math.PI * Math.max(at, r * 0.18))));
        const chord = r * (prop.broad ? 0.24 : 0.15) * Math.sin(Math.min(1, 0.25 + share * 1.3) * Math.PI * 0.5) * (share > 0.86 ? Math.sqrt(Math.max(0.05, (1 - share) / 0.14)) : 1);
        const thick = chord * 0.09;
        return ([[-0.5, 0], [0.1, 1], [0.5, 0], [0.1, -0.3]] as P2[]).map(([u, h]): P3 => {
          const [c, z] = [u * chord * Math.cos(lean) + h * thick * Math.sin(lean) * -turn, (u * chord * Math.sin(lean) * -turn) + h * thick * Math.cos(lean)];
          return [at * Math.cos(by) - c * Math.sin(by), at * Math.sin(by) + c * Math.cos(by), z];
        });
      });
      for (let j = 0; j < n; j += 1) for (let e = 0; e < 4; e += 1) { const f = (e + 1) % 4; solid.face(rows[j][e], rows[j][f], rows[j + 1][f]); solid.face(rows[j][e], rows[j + 1][f], rows[j + 1][e]); }
    }
    const blur = new Kit();
    blur.of("#dfe8ea", "blur", false).drum([0, 0], r, [-0.4, 0.4], 0, 48);
    return [{ id: `prop:${prop.id}`, bits: blade.bits(), opens: "props" }, { id: `blur:${prop.id}`, bits: blur.bits(), opens: "props" }];
  })];
}

/** One piece of a leg or an arm, along x from its joint, with the servo that moves the next one at its end. */
function linkBits(long: number, bought: boolean, last: boolean, foot: boolean): Bit[] {
  const kit = new Kit();
  const t = linkThick(long);
  const s = t / 13;
  const bar = kit.of(STEEL, "aluminium");
  for (const side of [-1, 1]) {
    const [y0, y1] = side < 0 ? [-t * 0.86, -t * 0.72] : [t * 0.72, t * 0.86];
    const line: P2[] = [...loop(t * 0.5, [0, 0], 20).filter(([x]) => x <= 1e-9), ...(foot ? [[long * 0.7, -t * 0.3], [long * 0.94, -t * 0.14], [long * 0.94, t * 0.14], [long * 0.7, t * 0.3]] as P2[] : loop(t * 0.42, [long, 0], 20).filter(([x]) => x >= long - 1e-9))];
    line.sort((p, q) => Math.atan2(p[1], p[0] - long / 2) - Math.atan2(q[1], q[0] - long / 2));
    const holes = long > t * 2.6 && !foot ? [rounded([t * 0.9, long - t * 0.9], [-t * 0.14, t * 0.14], t * 0.14)] : [];
    bar.add(new Solid().prism(line, holes, [y0, y1]).done(), ([x, y, z]) => [x, -z, y]);
    kit.of(STEEL, "stainless").bar([0, side * t * 0.86, 0], [0, side * t * 0.95, 0], t * 0.16, t * 0.16, 14);
  }
  servo(kit, s, bought);
  if (foot) kit.of("#24282a", "rubber").ball([long - t * 0.2, 0, 0], t * 0.3).bar([long * 0.9, 0, 0], [long - t * 0.2, 0, 0], t * 0.24, t * 0.3);
  if (!foot) bar.bar([long * 0.5, -t * 0.72, 0], [long * 0.5, t * 0.72, 0], t * 0.1, t * 0.1, 12);
  if (last && !foot) bar.bar([long, -t * 0.86, 0], [long, t * 0.86, 0], t * 0.2);
  return kit.bits();
}
function walkingPieces(robot: Robot): Piece[] {
  const { body, legs } = robot;
  const kit = new Kit();
  chassis(kit, robot, -body.tall / 2, body.tall / 2);
  const s = kept(Math.min(body.long, body.wide) / 140, 0.35, 3);
  for (const eye of robot.eyes) eyeBits(kit, eye, -body.tall / 2, body.tall / 2 - Math.min(body.tall * 0.3, 10), s);
  return [{ id: "body", bits: kit.bits(), opens: "body" }, ...legs.flatMap((leg) => leg.joints.map((joint, k): Piece => ({ id: `leg:${leg.id}:${joint.id}`, bits: linkBits(joint.long, Boolean(joint.motor), k === leg.joints.length - 1, k === leg.joints.length - 1), opens: "legs" })))];
}
/** How high above the table the first joint of an arm is: so that the lowest place it goes to lies on the table. */
export const armBase = ({ joints, job, item, flat }: Robot) => (flat ? 60 : Math.max(30, joints.length ? linkThick(joints[0].long) * 1.6 : 0, ...job.spots.map(([, y]) => -y * 1000 + (job.kind === "carry" ? item.wide / 2 : 0))));
function armPieces(robot: Robot): Piece[] {
  const { joints, hand, job, item, load } = robot;
  const kit = new Kit();
  const reach = Math.max(80, joints.reduce((sum, joint) => sum + joint.long, 0), ...job.spots.map(([x, y]) => Math.hypot(x, y) * 1000));
  const high = armBase(robot);
  const t = linkThick(joints[0]?.long ?? 60);
  kit.of("#b58a56", "plywood", false).block([-reach * 1.15, reach * 1.15], robot.flat ? [-reach * 1.15, reach * 1.15] : [-reach * 0.45, reach * 0.45], [-18, 0], 12, 2);
  const foot = new Kit();
  foot.of(BLACK).drum([0, 0], t * 2, [0, 6], 1.5);
  foot.of(TEAL, "painted").turned([0, 0, 6], [0, 0, 7], [[t * 1.5, 0], [t * 0.8, Math.max(2, high - 6 - (robot.flat ? 8 : t * 0.6))], [0, Math.max(2, high - 6 - (robot.flat ? 8 : t * 0.6))]], false, 36);
  const marks = new Kit();
  job.spots.forEach(([x, y], k) => {
    const at: P3 = robot.flat ? [x * 1000, y * 1000, high] : [x * 1000, 0, high + y * 1000];
    marks.of("#35c9a9", "blur", false).ball(at, Math.max(3, job.near));
    marks.of("#12665a", "painted").strips(words(String(k + 1), [0, 0], Math.max(12, job.near)).map((points) => ({ points: points.map(([a, b]): P2 => [at[0] + a, (robot.flat ? at[1] : -reach * 0.2) - b]), width: Math.max(12, job.near) * 0.14 })), 0.5);
  });
  const out: Piece[] = [{ id: "room", bits: kit.bits(), opens: "job" }, { id: "body", bits: foot.bits(), opens: "body" }, { id: "marks", bits: marks.bits(), opens: "job" }];
  joints.forEach((joint, k) => out.push({ id: `link:${joint.id}`, bits: linkBits(joint.long, Boolean(joint.motor), k === joints.length - 1, false), opens: "joints" }));
  const end = linkThick(joints.at(-1)?.long ?? 60);
  if (hand) {
    const palm = new Kit();
    const long = Math.max(15, hand.open * 0.66);
    palm.of("#25292b").block([-long * 1.25, -long], [-end * 0.5, end * 0.5], [-hand.open * 0.62, hand.open * 0.62], 1, 0.6);
    const finger = new Kit();
    finger.of(STEEL, "aluminium").block([-long, long * 0.5], [-end * 0.35, end * 0.35], [2, 2 + Math.max(2, hand.open * 0.08)], 1);
    finger.of("#24282a", "rubber").block([-long * 0.2, long * 0.5], [-end * 0.36, end * 0.36], [0, 2]);
    out.push({ id: "palm", bits: palm.bits(), opens: "hand" }, { id: "finger:1", bits: finger.bits(), opens: "hand" }, { id: "finger:2", bits: finger.bits(), opens: "hand" });
    if (job.kind === "carry") { const cube = new Kit(); const w = item.wide / 2; cube.of("#ef8a3a", "painted").block([-w, w], [-w, w], [-w, w], w * 0.12, w * 0.08); out.push({ id: "item", bits: cube.bits(), opens: "job" }); }
  }
  if (load > 0 && !(hand && job.kind === "carry")) { const weight = new Kit(); const r = kept(Math.cbrt((load * 1000) / 8.5 / (2 * Math.PI)), 3, 200); weight.of("#d9b04c", "brass").drum([0, 0], r, [-2 * r - 6, -6], r * 0.1).bar([0, 0, -6], [0, 0, 0], 1.2, 1.2, 10); out.push({ id: "load", bits: weight.bits(), opens: "joints" }); }
  return out;
}

export function robotPieces(robot: Robot): Piece[] {
  if (robot.kind === "arm") return armPieces(robot).filter((piece) => piece.bits.length);
  return [...roomPieces(robot), ...(robot.kind === "drone" ? flyingPieces(robot) : robot.kind === "legs" ? walkingPieces(robot) : rollingPieces(robot))].filter((piece) => piece.bits.length);
}

// ---- Where everything is at one moment -----------------------------------------------------------------------------------

/** How far each wheel has turned up to each picture of the film, in degrees. */
export function rolled(frames: readonly Frame[]): Float64Array[] {
  const out: Float64Array[] = [];
  frames.forEach((frame, k) => { const by = k ? frame.t - frames[k - 1].t : 0; out.push(Float64Array.from(frame.turns, (rpm, n) => (out[k - 1]?.[n] ?? 0) + rpm * 6 * by)); });
  return out;
}
/** Stands x along a direction, with its own up as near to the one given as can be. */
function along(way: V3, up: V3): M3 {
  const x = unit(way);
  let y = cross(up, x);
  if (Math.hypot(...y) < 0.05) y = cross(Math.abs(x[0]) > 0.7 ? [0, 0, 1] : [1, 0, 0], x);
  y = unit(y);
  const z = cross(x, y);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}
export interface Now { parts: Map<string, Placed>; /** Where the robot is, and how far around it to look. */ at: P3; far: number; /** Round what the whole room lies. */ room: { at: P3; far: number } }

export function placed(robot: Robot, frame: Frame | null, angles: ArrayLike<number> | null): Now {
  const { world, kind, body } = robot;
  const parts = new Map<string, Placed>();
  const room = { at: [world.long * 500, world.wide * 500, 0] as P3, far: Math.hypot(world.long, world.wide) * 420 + 60 };
  if (kind === "arm") return placedArm(robot, frame, parts);
  const at = (m: M3, own: V3, from: V3): V3 => [from[0] + m[0] * own[0] + m[1] * own[1] + m[2] * own[2], from[1] + m[3] * own[0] + m[4] * own[1] + m[5] * own[2], from[2] + m[6] * own[0] + m[7] * own[1] + m[8] * own[2]];
  let [axes, spot]: [M3, V3] = [STAND, [0, 0, 0]];
  const shape = kind === "wheels" ? null : shapeOf(robot, frame);
  if (shape) { axes = shape.axes; spot = [shape.at[0] * 1000, shape.at[1] * 1000, shape.at[2] * 1000]; }
  else {
    const [x, y, turn] = frame?.at ?? [world.start.x, world.start.y, world.start.turn];
    const ground = groundAt(world, x, y);
    const ahead: V3 = [Math.cos(turn * DEG), Math.sin(turn * DEG), 0];
    const left = unit(cross(ground.out, ahead));
    const nose = cross(left, ground.out);
    axes = [nose[0], left[0], ground.out[0], nose[1], left[1], ground.out[1], nose[2], left[2], ground.out[2]];
    spot = [x * 1000, y * 1000, ground.z * 1000];
  }
  parts.set("body", { pose: poseOf(axes, spot), see: true });
  const axle = kind === "balance" ? Math.max(0, ...robot.wheels.filter((wheel) => wheel.kind === "wheel").map((wheel) => wheel.size / 2)) : 0;
  if (kind === "wheels" || kind === "balance") robot.wheels.forEach((wheel, k) => {
    const turn = (angles?.[k] ?? 0) * DEG;
    const m = wheel.kind === "ball" ? axes : both(axes, turned([0, 1, 0], turn));
    const high = wheel.size / 2 - axle;
    if (wheel.kind !== "track") { parts.set(`wheel:${wheel.id}`, { pose: poseOf(m, at(axes, [wheel.x, wheel.y, high], spot)), see: true }); return; }
    parts.set(`wheel:${wheel.id}`, { pose: poseOf(m, at(axes, [wheel.x - wheel.long / 2, wheel.y, high], spot)), see: true });
    parts.set(`wheel:${wheel.id}:2`, { pose: poseOf(m, at(axes, [wheel.x + wheel.long / 2, wheel.y, high], spot)), see: true });
    const all = 2 * wheel.long + Math.PI * wheel.size;
    const each = all / Math.max(12, Math.round(all / (wheel.size * 0.21)));
    // The lower side of the belt runs back when the robot goes ahead.
    const moved = -turn * (wheel.size / 2);
    const step = Math.floor((((moved / each) % 1) + 1) % 1 * STEPS) % STEPS;
    for (let n = 0; n < STEPS; n += 1) parts.set(`track:${wheel.id}:${n}`, { pose: poseOf(axes, at(axes, [wheel.x, wheel.y, high], spot)), see: n === step });
  });
  if (kind === "drone") robot.props.forEach((prop, k) => {
    const rpm = Math.abs(frame?.turns[k] ?? 0);
    // Fast blades are a blur to the eye. They are shown slower, or they would seem to stand still or run backwards.
    const turn = rpm > 400 ? (frame!.t * 700 + k * 40) * DEG : (angles?.[k] ?? 0) * DEG;
    const pose = poseOf(both(axes, turned([0, 0, 1], turn * (prop.way === "left" ? 1 : -1))), at(axes, [prop.x, prop.y, prop.up], spot));
    parts.set(`prop:${prop.id}`, { pose, see: true });
    parts.set(`blur:${prop.id}`, { pose, see: rpm > 400 });
  });
  let reach = Math.max(body.long, body.wide, body.tall);
  if (shape && kind === "legs") {
    const up: V3 = [axes[2], axes[5], axes[8]];
    robot.legs.forEach((leg, k) => leg.joints.forEach((joint, n) => {
      const [from, to] = [shape.legs[k][n], shape.legs[k][n + 1]];
      parts.set(`leg:${leg.id}:${joint.id}`, { pose: poseOf(along([to[0] - from[0], to[1] - from[1], to[2] - from[2]], up), [from[0] * 1000, from[1] * 1000, from[2] * 1000]), see: true });
    }));
    reach = Math.max(reach, ...robot.legs.map((leg) => 2 * (Math.hypot(leg.x, leg.y) + leg.joints.reduce((sum, joint) => sum + joint.long, 0) * 0.8)));
  }
  if (kind === "drone") reach = Math.max(reach, ...robot.props.map((prop) => 2 * Math.hypot(prop.x, prop.y) + prop.size));
  if (kind === "wheels" || kind === "balance") reach = Math.max(reach, ...robot.wheels.map((wheel) => 2 * Math.hypot(wheel.x, wheel.y) + wheel.size / 2));
  return { parts, at: [spot[0], spot[1], spot[2] + (kind === "legs" ? 0 : body.tall * 0.4)], far: reach * 0.95, room };
}
function placedArm(robot: Robot, frame: Frame | null, parts: Map<string, Placed>): Now {
  const high = armBase(robot);
  /** From the drawing of the arm to the room. */
  const lift = ([x, y]: Spot): V3 => (robot.flat ? [x * 1000, y * 1000, high] : [x * 1000, 0, high + y * 1000]);
  let angle = 0;
  let from: Spot = [0, 0];
  let way: M3 = STAND;
  /** Links stand on edge when the arm swings up and down, and lie flat when it does not: their joints are always square to the way it moves. */
  const turnedLink = (a: number): M3 => { const x: V3 = robot.flat ? [Math.cos(a), Math.sin(a), 0] : [Math.cos(a), 0, Math.sin(a)]; const y: V3 = robot.flat ? [0, 0, -1] : [0, 1, 0]; const z = cross(x, y); return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]; };
  robot.joints.forEach((joint, k) => {
    angle += (frame?.turns[k] ?? joint.rest) * DEG;
    way = turnedLink(angle);
    parts.set(`link:${joint.id}`, { pose: poseOf(way, lift(from)), see: true });
    from = [from[0] + (joint.long / 1000) * Math.cos(angle), from[1] + (joint.long / 1000) * Math.sin(angle)];
  });
  const end = lift(from);
  if (robot.hand) {
    const gap = frame?.grab?.[0] ?? robot.hand.open;
    const side: V3 = [way[2], way[5], way[8]];
    parts.set("palm", { pose: poseOf(way, end), see: true });
    parts.set("finger:1", { pose: poseOf(way, [end[0] + (side[0] * gap) / 2, end[1] + (side[1] * gap) / 2, end[2] + (side[2] * gap) / 2]), see: true });
    parts.set("finger:2", { pose: poseOf(both(way, [1, 0, 0, 0, -1, 0, 0, 0, -1]), [end[0] - (side[0] * gap) / 2, end[1] - (side[1] * gap) / 2, end[2] - (side[2] * gap) / 2]), see: true });
    const item = frame?.grab ? ([frame.grab[1], frame.grab[2]] as Spot) : robot.job.spots[0] ?? [0, 0];
    parts.set("item", { pose: poseOf(STAND, lift(item)), see: true });
  }
  parts.set("load", { pose: poseOf(STAND, end), see: true });
  const reach = Math.max(80, robot.joints.reduce((sum, joint) => sum + joint.long, 0), ...robot.job.spots.map(([x, y]) => Math.hypot(x, y) * 1000));
  const all = { at: [reach * 0.1, 0, robot.flat ? 0 : reach * 0.5] as P3, far: reach * 1.15 };
  return { parts, ...all, room: { at: [0, 0, robot.flat ? 0 : reach * 0.3], far: reach * 1.45 } };
}
export const placeOf = (now: Now, id: string): Placed => now.parts.get(id) ?? HOME;
/** The way it went, as a strip on the floor. */
export function trailBits(robot: Robot, line: readonly Spot[], wide: number): Bit[] {
  const kit = new Kit();
  if (line.length > 1) tape(kit.of("#e8703a", "painted"), line, wide, robot, 1.6);
  return kit.bits();
}
