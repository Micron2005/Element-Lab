import { cleanCircuit } from "../circuit/clean";
import { isServo, motorsOf, sensorsOf, watches } from "./parts";
import { KINDS, ROLLERS, SEES, WAYS, type Eye, type Hand, type Joint, type Kind, type Leg, type LegJoint, type Prop, type Robot, type Sees, type Spot, type Thing, type Wheel, type World } from "./types";
import { FLOORS } from "./world";

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const MAX = { wheels: 8, eyes: 16, joints: 6, legs: 8, legJoints: 4, props: 8, things: 20, spots: 12, line: 200 };

export const emptyWheel = (more: Partial<Wheel> = {}): Wheel => ({ id: newId(), kind: "wheel", motor: "", steer: "", x: 0, y: 75, size: 65, grip: 0.9, gear: 1, flip: false, rollers: "none", long: 120, ...more });
export const emptyEye = (part: string, sees: Sees, more: Partial<Eye> = {}): Eye => ({ part, sees, x: 70, y: 0, turn: 0, far: 80, wheel: "", marks: 20, ...more });
export const emptyJoint = (more: Partial<Joint> = {}): Joint => ({ id: newId(), motor: "", gear: 1, flip: false, long: 100, grams: 40, rest: 0, low: -90, high: 90, ...more });
export const emptyThing = (kind: Thing["kind"], more: Partial<Thing> = {}): Thing => ({ id: newId(), kind, x: 1, y: 1, turn: 0, ...{ wall: { long: 0.4, wide: 0.1, much: 0 }, ramp: { long: 0.8, wide: 0.6, much: 10 }, lamp: { long: 0.1, wide: 0.1, much: 300 }, step: { long: 0.4, wide: 0.6, much: 15 } }[kind], ...more });
export const emptyLegJoint = (way: LegJoint["way"], more: Partial<LegJoint> = {}): LegJoint => ({ ...emptyJoint({ long: 50, grams: 20, low: -90, high: 90 }), way, ...more });
/** A leg that swings round and lifts. Its second piece points down and out to the floor. */
export const emptyLeg = (x: number, y: number, turn: number, more: Partial<Leg> = {}): Leg => ({ id: newId(), x, y, turn, grip: 0.8, joints: [emptyLegJoint("turn", { long: 45, grams: 22, low: -80, high: 80 }), emptyLegJoint("lift", { long: 80, grams: 15, rest: -55, low: -90, high: 60 })], ...more });
export const emptyProp = (more: Partial<Prop> = {}): Prop => ({ id: newId(), motor: "", flip: false, x: 50, y: 50, up: 30, size: 76, pitch: 45, blades: 2, broad: true, way: "left", grams: 1.2, ...more });
export const emptyHand = (more: Partial<Hand> = {}): Hand => ({ motor: "", flip: false, gear: 1, open: 50, way: 90, grip: 0.5, grams: 30, ...more });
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

const BODIES: Record<Kind, Robot["body"]> = {
  wheels: { grams: 500, long: 180, wide: 140, high: 35, ahead: 0, tall: 60 },
  // Tall and with its weight high up, so that it falls slowly enough to be caught.
  balance: { grams: 700, long: 60, wide: 140, high: 100, ahead: 0, tall: 180 },
  legs: { grams: 250, long: 110, wide: 90, high: 10, ahead: 0, tall: 40 },
  drone: { grams: 60, long: 110, wide: 110, high: 18, ahead: 0, tall: 30 },
  arm: { grams: 500, long: 180, wide: 140, high: 35, ahead: 0, tall: 60 },
};
/** One propeller on each corner. Neighbours turn different ways, or the drone would turn itself round. */
export const corners = (far: number, more: Partial<Prop> = {}): Prop[] => ([[1, 1, "right"], [1, -1, "left"], [-1, -1, "right"], [-1, 1, "left"]] as const).map(([x, y, way]) => emptyProp({ x: x * far, y: y * far, way, ...more }));
export function emptyRobot(name: string, kind: Kind): Robot {
  const jobs: Record<Kind, Partial<Robot["job"]>> = { wheels: {}, balance: { kind: "stay", spots: [], near: 300, held: 1 }, legs: { spots: [[1, 1]] }, drone: { kind: "stay", spots: [], near: 300, seconds: 10 }, arm: { spots: [[0.05, 0.08]], near: 15, seconds: 5 } };
  return {
    v: 1, id: newId(), name, kind, circuit: null, body: { ...BODIES[kind] },
    wheels: kind === "balance" ? [emptyWheel({ y: 85, size: 80 }), emptyWheel({ y: -85, size: 80 })] : [emptyWheel({ x: -40, y: 75 }), emptyWheel({ x: -40, y: -75 }), emptyWheel({ kind: "ball", x: 70, y: 0, size: 15, grip: 0 })], eyes: [],
    joints: [emptyJoint()], load: 20, flat: false, world: emptyWorld(),
    legs: [emptyLeg(50, 40, 45), emptyLeg(50, -40, -45), emptyLeg(-50, -40, -135), emptyLeg(-50, 40, 135)], props: corners(50), hand: null, item: { grams: 20, wide: 30, breaks: 50 },
    job: { kind: "spots", spots: [[2.4, 1]], near: 150, seconds: 15, high: 1, held: 0, ...jobs[kind] },
  };
}

/** Puts a circuit into a robot: every motor gets a wheel or a joint, and every sensor a place, as far as they are not set yet. */
export function withCircuit(robot: Robot, circuit: Robot["circuit"]): Robot {
  const motors = motorsOf(circuit);
  const has = (id: string) => motors.some((part) => part.id === id);
  const kept = <T extends { motor: string }>(item: T): T => (has(item.motor) ? item : { ...item, motor: "" });
  /** Gives each motor that turns nothing yet to the next thing without one. */
  const fill = <T extends { motor: string }>(items: T[]): T[] => { const left = motors.filter((part) => !items.some((item) => item.motor === part.id)); return items.map((item) => (item.motor || !left.length ? item : { ...item, motor: left.shift()!.id })); };
  if (robot.kind === "arm") {
    const joints = robot.joints.map(kept);
    const hand = robot.hand && kept(robot.hand);
    for (const part of motors) {
      if (hand?.motor === part.id || joints.some((joint) => joint.motor === part.id)) continue;
      const free = joints.findIndex((joint) => !joint.motor);
      if (free >= 0) joints[free] = { ...joints[free], motor: part.id };
      else if (joints.length < MAX.joints) joints.push(emptyJoint({ motor: part.id }));
    }
    return { ...robot, circuit, joints, hand };
  }
  if (robot.kind === "legs") {
    const all = fill(robot.legs.flatMap((leg) => leg.joints.map(kept)));
    let place = 0;
    robot = { ...robot, legs: robot.legs.map((leg) => ({ ...leg, joints: leg.joints.map(() => all[place++]) })) };
  } else if (robot.kind === "drone") robot = { ...robot, props: fill(robot.props.map(kept)) };
  const wheels = robot.wheels.map((wheel) => ({ ...wheel, motor: has(wheel.motor) ? wheel.motor : "", steer: has(wheel.steer) ? wheel.steer : "" }));
  if (robot.kind === "wheels" || robot.kind === "balance") for (const part of motors) {
    if (!circuit || isServo(part, circuit) || wheels.some((wheel) => wheel.motor === part.id)) continue;
    const free = wheels.findIndex((wheel) => wheel.kind !== "ball" && !wheel.motor);
    if (free >= 0) wheels[free] = { ...wheels[free], motor: part.id };
  }
  const eyes = robot.eyes.filter((eye) => sensorsOf(circuit).some((part) => part.id === eye.part));
  let side = 0;
  for (const part of sensorsOf(circuit)) if (circuit && !eyes.some((eye) => eye.part === part.id) && eyes.length < MAX.eyes) {
    const sees = watches(part, circuit)[0];
    // The first of a pair goes to the left, the second to the right.
    const y = sees === "floor" ? [15, -15, 0, 30, -30][side++ % 5] : 0;
    eyes.push(emptyEye(part.id, sees, { x: Math.round(robot.body.long / 2) - 10, y, wheel: robot.wheels.find((wheel) => wheel.kind !== "ball")?.id ?? "" }));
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
  grams: [1, 500000], long: [10, 3000], wide: [10, 3000], high: [1, 3000], tall: [1, 3000], ahead: [-1500, 1500], x: [-1500, 1500], y: [-1500, 1500], size: [5, 2000], grip: [0.05, 2], gear: [0.01, 1000], turn: [-180, 180], far: [1, 1000], marks: [1, 100],
  pieceLong: [5, 3000], pieceGrams: [0.1, 100000], angle: [-360, 360], load: [0, 100000], room: [0.3, 50], thingLong: [0.01, 50], steep: [0, 45], lux: [0, 20000], light: [0, 50000], lineWide: [2, 200], near: [1, 5000], seconds: [1, 60],
  track: [20, 3000], stepHigh: [1, 1000], prop: [20, 1500], pitch: [5, 1500], blades: [2, 4], up: [0, 3000], propGrams: [0.05, 2000], open: [2, 1000], way: [5, 720], itemGrams: [0.1, 50000], itemWide: [1, 1000], breaks: [0.1, 100000], roomHigh: [0.05, 50], held: [0, 10],
} as const satisfies Record<string, readonly [number, number]>;
const lim = (value: unknown, key: keyof typeof LIMITS, or: number) => num(value, LIMITS[key][0], LIMITS[key][1], or);

/** What each kind of robot can be asked to do. */
export const JOBS: Record<Kind, Robot["job"]["kind"][]> = { wheels: ["spots", "line", "roam"], balance: ["stay", "spots", "line"], legs: ["spots", "stay", "line", "roam"], drone: ["stay", "spots"], arm: ["spots", "carry"] };

/** Turns anything (a file, a link, old storage) into a robot that is safe to use, or null when it is not one. */
export function cleanRobot(raw: unknown): Robot | null {
  if (!isRaw(raw) || raw.v !== 1 || !KINDS.includes(raw.kind as Kind)) return null;
  const kind = raw.kind as Kind;
  const base = emptyRobot("", kind);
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
    id: id(item.id), kind: pick(item.kind, ["wheel", "ball", "track"], "wheel"), motor: item.kind === "ball" ? "" : motor(item.motor), steer: item.kind === "ball" ? "" : motor(item.steer), x: lim(item.x, "x", 0), y: lim(item.y, "y", 0), size: lim(item.size, "size", 65), grip: num(item.grip, 0, LIMITS.grip[1], 0.9), gear: lim(item.gear, "gear", 1), flip: item.flip === true, rollers: pick(item.rollers, ROLLERS, "none"), long: lim(item.long, "track", 120),
  }));
  const sensors = sensorsOf(circuit);
  const eyes: Eye[] = [];
  for (const item of list(raw.eyes, MAX.eyes)) {
    const part = sensors.find((other) => other.id === item.part);
    if (!part || eyes.some((eye) => eye.part === part.id)) continue;
    const sees = pick(item.sees, SEES, "nothing");
    eyes.push({ part: part.id, sees: watches(part, circuit!).includes(sees) ? sees : "nothing", x: lim(item.x, "x", 0), y: lim(item.y, "y", 0), turn: lim(item.turn, "turn", 0), far: lim(item.far, "far", 80), wheel: wheels.some((wheel) => wheel.id === item.wheel) ? String(item.wheel) : "", marks: Math.round(lim(item.marks, "marks", 20)) });
  }
  const jointOf = (item: Raw): Joint => {
    const low = lim(item.low, "angle", -90);
    const high = Math.max(low, lim(item.high, "angle", 90));
    return { id: id(item.id), motor: motor(item.motor), gear: lim(item.gear, "gear", 1), flip: item.flip === true, long: lim(item.long, "pieceLong", 100), grams: lim(item.grams, "pieceGrams", 40), low, high, rest: num(item.rest, low, high, Math.min(high, Math.max(low, 0))) };
  };
  const joints = list(raw.joints, MAX.joints).map(jointOf);
  const legs = list(raw.legs, MAX.legs).map((item): Leg => ({ id: id(item.id), x: lim(item.x, "x", 0), y: lim(item.y, "y", 0), turn: lim(item.turn, "turn", 0), grip: lim(item.grip, "grip", 0.8), joints: list(item.joints, MAX.legJoints).map((joint) => ({ ...jointOf(joint), way: pick(joint.way, WAYS, "lift") })) })).filter((leg) => leg.joints.length);
  const props = list(raw.props, MAX.props).map((item): Prop => ({
    id: id(item.id), motor: motor(item.motor), flip: item.flip === true, x: lim(item.x, "x", 0), y: lim(item.y, "y", 0), up: lim(item.up, "up", 30), size: lim(item.size, "prop", 76), pitch: lim(item.pitch, "pitch", 45), blades: Math.round(lim(item.blades, "blades", 2)), broad: item.broad !== false, way: pick(item.way, ["left", "right"], "left"), grams: lim(item.grams, "propGrams", 1.2),
  }));
  const hand = isRaw(raw.hand) ? { motor: motor(raw.hand.motor), flip: raw.hand.flip === true, gear: lim(raw.hand.gear, "gear", 1), open: lim(raw.hand.open, "open", 50), way: lim(raw.hand.way, "way", 90), grip: lim(raw.hand.grip, "grip", 0.5), grams: lim(raw.hand.grams, "pieceGrams", 30) } : null;
  const item0 = isRaw(raw.item) ? raw.item : {};
  return {
    v: 1, id: id(raw.id), name: text(raw.name, 60) || "?", kind, circuit,
    body: { grams: lim(body.grams, "grams", base.body.grams), long: lim(body.long, "long", base.body.long), wide: lim(body.wide, "wide", base.body.wide), high: lim(body.high, "high", base.body.high), ahead: lim(body.ahead, "ahead", 0), tall: lim(body.tall, "tall", base.body.tall) },
    wheels: wheels.length ? wheels : base.wheels, eyes, joints: joints.length ? joints : base.joints, legs: legs.length ? legs : base.legs, props: props.length ? props : base.props, hand,
    item: { grams: lim(item0.grams, "itemGrams", 20), wide: lim(item0.wide, "itemWide", 30), breaks: lim(item0.breaks, "breaks", 50) }, load: lim(raw.load, "load", 0), flat: raw.flat === true,
    world: {
      long, wide, floor: pick(world.floor, Object.keys(FLOORS) as World["floor"][], "hard"), light: lim(world.light, "light", 200), lineWide: lim(world.lineWide, "lineWide", 19),
      things: list(world.things, MAX.things).map((item): Thing => ({ id: id(item.id), kind: pick(item.kind, ["wall", "ramp", "lamp", "step"], "wall"), x: num(item.x, 0, long, long / 2), y: num(item.y, 0, wide, wide / 2), long: lim(item.long, "thingLong", 0.4), wide: lim(item.wide, "thingLong", 0.1), turn: lim(item.turn, "turn", 0), much: item.kind === "lamp" ? lim(item.much, "lux", 300) : item.kind === "step" ? lim(item.much, "stepHigh", 15) : lim(item.much, "steep", 0) })),
      line: spots(world.line, MAX.line, 0, 50).map(([x, y]): Spot => [Math.min(long, x), Math.min(wide, y)]), start: { x: num(start.x, 0, long, Math.min(0.4, long)), y: num(start.y, 0, wide, wide / 2), turn: lim(start.turn, "turn", 0) },
    },
    job: { kind: pick(job.kind, JOBS[kind], JOBS[kind][0]), spots: spots(job.spots, MAX.spots, -50, 50), near: lim(job.near, "near", 100), seconds: lim(job.seconds, "seconds", 15), high: lim(job.high, "roomHigh", 1), held: kind === "balance" ? lim(job.held, "held", 1) : 0 },
  };
}
