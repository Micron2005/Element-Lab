import { cleanCircuit } from "../circuit/clean";
import { isServo, motorsOf, sensorsOf, watches } from "./parts";
import { SEES, type Eye, type Joint, type Kind, type Robot, type Sees, type Spot, type Thing, type Wheel, type World } from "./types";
import { FLOORS } from "./world";

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const MAX = { wheels: 8, eyes: 16, joints: 6, things: 20, spots: 12, line: 200 };

export const emptyWheel = (more: Partial<Wheel> = {}): Wheel => ({ id: newId(), kind: "wheel", motor: "", steer: "", x: 0, y: 75, size: 65, grip: 0.9, gear: 1, flip: false, ...more });
export const emptyEye = (part: string, sees: Sees, more: Partial<Eye> = {}): Eye => ({ part, sees, x: 70, y: 0, turn: 0, far: 80, wheel: "", marks: 20, ...more });
export const emptyJoint = (more: Partial<Joint> = {}): Joint => ({ id: newId(), motor: "", gear: 1, flip: false, long: 100, grams: 40, rest: 0, low: -90, high: 90, ...more });
export const emptyThing = (kind: Thing["kind"], more: Partial<Thing> = {}): Thing => ({ id: newId(), kind, x: 1, y: 1, turn: 0, ...{ wall: { long: 0.4, wide: 0.1, much: 0 }, ramp: { long: 0.8, wide: 0.6, much: 10 }, lamp: { long: 0.1, wide: 0.1, much: 300 } }[kind], ...more });
export const emptyWorld = (): World => ({ long: 3, wide: 2, floor: "hard", light: 200, things: [], line: [], lineWide: 19, start: { x: 0.4, y: 1, turn: 0 } });

/** An oval to go round, as points: two half circles with a straight piece on each side. */
export function oval(x: number, y: number, long: number, wide: number): Spot[] {
  const r = Math.min(long, wide) / 2;
  const [dx, dy] = [long / 2 - r, wide / 2 - r];
  const from = dx >= dy ? -90 : 0;
  const half = (way: 1 | -1) => Array.from({ length: 25 }, (_, k): Spot => { const a = ((from + (way > 0 ? 0 : 180) + k * 7.5) * Math.PI) / 180; return [x + way * dx + r * Math.cos(a), y + way * dy + r * Math.sin(a)]; });
  const round = [...half(1), ...half(-1)];
  return [...round, round[0]];
}

export function emptyRobot(name: string, kind: Kind): Robot {
  return {
    v: 1, id: newId(), name, kind, circuit: null, body: { grams: 500, long: 180, wide: 140, high: 35, ahead: 0 },
    wheels: [emptyWheel({ x: -40, y: 75 }), emptyWheel({ x: -40, y: -75 }), emptyWheel({ kind: "ball", x: 70, y: 0, size: 15, grip: 0 })], eyes: [],
    joints: [emptyJoint()], load: 20, flat: false, world: emptyWorld(),
    job: kind === "arm" ? { kind: "spots", spots: [[0.05, 0.08]], near: 15, seconds: 5 } : { kind: "spots", spots: [[2.4, 1]], near: 150, seconds: 15 },
  };
}

/** Puts a circuit into a robot: every motor gets a wheel or a joint, and every sensor a place, as far as they are not set yet. */
export function withCircuit(robot: Robot, circuit: Robot["circuit"]): Robot {
  const motors = motorsOf(circuit);
  const has = (id: string) => motors.some((part) => part.id === id);
  if (robot.kind === "arm") {
    const joints = robot.joints.map((joint) => (has(joint.motor) ? joint : { ...joint, motor: "" }));
    for (const part of motors) {
      if (joints.some((joint) => joint.motor === part.id)) continue;
      const free = joints.findIndex((joint) => !joint.motor);
      if (free >= 0) joints[free] = { ...joints[free], motor: part.id };
      else if (joints.length < MAX.joints) joints.push(emptyJoint({ motor: part.id }));
    }
    return { ...robot, circuit, joints };
  }
  const wheels = robot.wheels.map((wheel) => ({ ...wheel, motor: has(wheel.motor) ? wheel.motor : "", steer: has(wheel.steer) ? wheel.steer : "" }));
  for (const part of motors) {
    if (!circuit || isServo(part, circuit) || wheels.some((wheel) => wheel.motor === part.id)) continue;
    const free = wheels.findIndex((wheel) => wheel.kind === "wheel" && !wheel.motor);
    if (free >= 0) wheels[free] = { ...wheels[free], motor: part.id };
  }
  const eyes = robot.eyes.filter((eye) => sensorsOf(circuit).some((part) => part.id === eye.part));
  let side = 0;
  for (const part of sensorsOf(circuit)) if (circuit && !eyes.some((eye) => eye.part === part.id) && eyes.length < MAX.eyes) {
    const sees = watches(part, circuit)[0];
    // The first of a pair goes to the left, the second to the right.
    const y = sees === "floor" ? [15, -15, 0, 30, -30][side++ % 5] : 0;
    eyes.push(emptyEye(part.id, sees, { x: Math.round(robot.body.long / 2) - 10, y, wheel: robot.wheels.find((wheel) => wheel.kind === "wheel")?.id ?? "" }));
  }
  return { ...robot, circuit, wheels, eyes };
}

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const num = (value: unknown, low: number, high: number, or: number) => (typeof value === "number" && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : or);
const pick = <T extends string>(value: unknown, from: readonly T[], or: T): T => (from.includes(value as T) ? (value as T) : or);
const text = (value: unknown, most: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").slice(0, most) : "");
const list = (value: unknown, most: number): Raw[] => (Array.isArray(value) ? value.filter(isRaw).slice(0, most) : []);
const spots = (value: unknown, most: number, low: number, high: number): Spot[] => (Array.isArray(value) ? value.slice(0, most).flatMap((item): Spot[] => (Array.isArray(item) && item.length >= 2 && Number.isFinite(item[0]) && Number.isFinite(item[1]) ? [[num(item[0], low, high, 0), num(item[1], low, high, 0)]] : [])) : []);

/** The least and most every size may be. The form uses the same. */
export const LIMITS = {
  grams: [1, 500000], long: [10, 3000], wide: [10, 3000], high: [1, 3000], ahead: [-1500, 1500], x: [-1500, 1500], y: [-1500, 1500], size: [5, 2000], grip: [0.05, 2], gear: [0.01, 1000], turn: [-180, 180], far: [1, 1000], marks: [1, 100],
  pieceLong: [5, 3000], pieceGrams: [0.1, 100000], angle: [-360, 360], load: [0, 100000], room: [0.3, 50], thingLong: [0.01, 50], steep: [0, 45], lux: [0, 20000], light: [0, 50000], lineWide: [2, 200], near: [1, 1000], seconds: [1, 60],
} as const satisfies Record<string, readonly [number, number]>;
const lim = (value: unknown, key: keyof typeof LIMITS, or: number) => num(value, LIMITS[key][0], LIMITS[key][1], or);

/** Turns anything (a file, a link, old storage) into a robot that is safe to use, or null when it is not one. */
export function cleanRobot(raw: unknown): Robot | null {
  if (!isRaw(raw) || raw.v !== 1 || (raw.kind !== "wheels" && raw.kind !== "arm")) return null;
  const base = emptyRobot("", raw.kind);
  const ids = new Set<string>();
  const id = (value: unknown) => { const own = typeof value === "string" && /^[\w-]{1,40}$/.test(value) && !ids.has(value) ? value : newId(); ids.add(own); return own; };
  const circuit = raw.circuit ? cleanCircuit(raw.circuit) : null;
  const motors = new Set(motorsOf(circuit).map((part) => part.id));
  const motor = (value: unknown) => (typeof value === "string" && motors.has(value) ? value : "");
  const body = isRaw(raw.body) ? raw.body : {};
  const world = isRaw(raw.world) ? raw.world : {};
  const start = isRaw(world.start) ? world.start : {};
  const job = isRaw(raw.job) ? raw.job : {};
  const [long, wide] = [lim(world.long, "room", 3), lim(world.wide, "room", 2)];
  const wheels = list(raw.wheels, MAX.wheels).map((item): Wheel => ({
    id: id(item.id), kind: pick(item.kind, ["wheel", "ball"], "wheel"), motor: item.kind === "ball" ? "" : motor(item.motor), steer: item.kind === "ball" ? "" : motor(item.steer), x: lim(item.x, "x", 0), y: lim(item.y, "y", 0), size: lim(item.size, "size", 65), grip: num(item.grip, 0, LIMITS.grip[1], 0.9), gear: lim(item.gear, "gear", 1), flip: item.flip === true,
  }));
  const sensors = sensorsOf(circuit);
  const eyes: Eye[] = [];
  for (const item of list(raw.eyes, MAX.eyes)) {
    const part = sensors.find((other) => other.id === item.part);
    if (!part || eyes.some((eye) => eye.part === part.id)) continue;
    const sees = pick(item.sees, SEES, "nothing");
    eyes.push({ part: part.id, sees: watches(part, circuit!).includes(sees) ? sees : "nothing", x: lim(item.x, "x", 0), y: lim(item.y, "y", 0), turn: lim(item.turn, "turn", 0), far: lim(item.far, "far", 80), wheel: wheels.some((wheel) => wheel.id === item.wheel) ? String(item.wheel) : "", marks: Math.round(lim(item.marks, "marks", 20)) });
  }
  const joints = list(raw.joints, MAX.joints).map((item): Joint => {
    const low = lim(item.low, "angle", -90);
    const high = Math.max(low, lim(item.high, "angle", 90));
    return { id: id(item.id), motor: motor(item.motor), gear: lim(item.gear, "gear", 1), flip: item.flip === true, long: lim(item.long, "pieceLong", 100), grams: lim(item.grams, "pieceGrams", 40), low, high, rest: num(item.rest, low, high, Math.min(high, Math.max(low, 0))) };
  });
  return {
    v: 1, id: id(raw.id), name: text(raw.name, 60) || "?", kind: raw.kind, circuit,
    body: { grams: lim(body.grams, "grams", base.body.grams), long: lim(body.long, "long", base.body.long), wide: lim(body.wide, "wide", base.body.wide), high: lim(body.high, "high", base.body.high), ahead: lim(body.ahead, "ahead", 0) },
    wheels: wheels.length ? wheels : base.wheels, eyes, joints: joints.length ? joints : base.joints, load: lim(raw.load, "load", 0), flat: raw.flat === true,
    world: {
      long, wide, floor: pick(world.floor, Object.keys(FLOORS) as World["floor"][], "hard"), light: lim(world.light, "light", 200), lineWide: lim(world.lineWide, "lineWide", 19),
      things: list(world.things, MAX.things).map((item): Thing => ({ id: id(item.id), kind: pick(item.kind, ["wall", "ramp", "lamp"], "wall"), x: num(item.x, 0, long, long / 2), y: num(item.y, 0, wide, wide / 2), long: lim(item.long, "thingLong", 0.4), wide: lim(item.wide, "thingLong", 0.1), turn: lim(item.turn, "turn", 0), much: item.kind === "lamp" ? lim(item.much, "lux", 300) : lim(item.much, "steep", 0) })),
      line: spots(world.line, MAX.line, 0, 50).map(([x, y]): Spot => [Math.min(long, x), Math.min(wide, y)]), start: { x: num(start.x, 0, long, Math.min(0.4, long)), y: num(start.y, 0, wide, wide / 2), turn: lim(start.turn, "turn", 0) },
    },
    job: { kind: raw.kind === "arm" ? "spots" : pick(job.kind, ["spots", "line", "roam"], "spots"), spots: spots(job.spots, MAX.spots, -50, 50), near: lim(job.near, "near", 100), seconds: lim(job.seconds, "seconds", 15) },
  };
}
