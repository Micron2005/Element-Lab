import { add, apply, both, turned, type M3, type V3 } from "./tree";
import type { Frame, Robot, Thing } from "./types";
import { DEG, groundAt, turnBy } from "./world";

/** What a robot that leans, lifts or walks looks like at one moment, in metres in the room. */
export interface Shape {
  /** The middle of its body as it is told, and how it stands. */
  at: V3;
  axes: M3;
  faces: { kind: "body" | "nose"; corners: V3[] }[];
  /** Each leg from hip to foot. */
  legs: V3[][];
  /** Wheels and propellers: round things with a middle, and two directions along them as long as they reach. */
  rounds: { id: string; kind: "wheel" | "prop"; mid: V3; a: V3; b: V3 }[];
  /** Where it would land if it came straight down. */
  below: V3;
}

/** The faces of a box, given two opposite corners in the axes of what it is on. */
function boxFaces([x0, y0, z0]: V3, [x1, y1, z1]: V3): V3[][] {
  const at = (a: number, b: number, c: number): V3 => [a ? x1 : x0, b ? y1 : y0, c ? z1 : z0];
  return [[at(0, 0, 0), at(1, 0, 0), at(1, 1, 0), at(0, 1, 0)], [at(0, 0, 1), at(1, 0, 1), at(1, 1, 1), at(0, 1, 1)], [at(0, 0, 0), at(1, 0, 0), at(1, 0, 1), at(0, 0, 1)], [at(0, 1, 0), at(1, 1, 0), at(1, 1, 1), at(0, 1, 1)], [at(0, 0, 0), at(0, 1, 0), at(0, 1, 1), at(0, 0, 1)], [at(1, 0, 0), at(1, 1, 0), at(1, 1, 1), at(1, 0, 1)]];
}

export function shapeOf(robot: Robot, frame: Frame | null): Shape {
  const { body, world, kind } = robot;
  const [x, y, turn] = frame?.at ?? [world.start.x, world.start.y, world.start.turn];
  const [long, wide, tall] = [body.long / 1000, body.wide / 1000, body.tall / 1000];
  const wheels = robot.wheels.filter((wheel) => wheel.kind === "wheel");
  const axle = kind === "balance" ? Math.max(0, ...wheels.map((wheel) => wheel.size / 2000)) : 0;
  const under = kind === "legs" ? -tall / 2 : 0;
  // Without a run yet it stands level: on its wheels, on the floor, or as high as its longest leg reaches down.
  let still = axle;
  if (!frame?.up && kind === "legs") {
    const down = legsOf(robot, [0, 0, 0], turned([0, 0, 1], 0), []).flatMap((leg) => leg.map((spot) => spot[2]));
    still = Math.max(tall / 2, ...down.map((z) => -z)) - tall / 2;
  }
  const [high, nose, side] = frame?.up ?? [still, 0, 0];
  const axes = both(both(turned([0, 0, 1], turn * DEG), turned([0, 1, 0], nose * DEG)), turned([1, 0, 0], side * DEG));
  const floor = groundAt(world, x, y).z;
  const at: V3 = [x, y, floor + high - under * axes[8]];
  const spot = (a: V3) => add(at, apply(axes, a));
  const [low, top] = kind === "legs" ? [-tall / 2, tall / 2] : [0, Math.max(0.01, tall - axle)];
  const faces: Shape["faces"] = boxFaces([-long / 2, -wide / 2, low], [long / 2, wide / 2, top]).map((corners, k) => ({ kind: k === 5 ? "nose" : "body", corners: corners.map(spot) }));
  const rounds: Shape["rounds"] = kind === "balance"
    ? wheels.map((wheel) => { const r = wheel.size / 2000; return { id: wheel.id, kind: "wheel", mid: spot([wheel.x / 1000, wheel.y / 1000, r - axle]), a: apply(axes, [r, 0, 0]), b: apply(axes, [0, 0, r]) }; })
    : kind === "drone" ? robot.props.map((prop) => { const r = prop.size / 2000; return { id: prop.id, kind: "prop", mid: spot([prop.x / 1000, prop.y / 1000, prop.up / 1000]), a: apply(axes, [r, 0, 0]), b: apply(axes, [0, r, 0]) }; }) : [];
  return { at, axes, faces, legs: kind === "legs" ? legsOf(robot, at, axes, frame?.turns ?? []) : [], rounds, below: [x, y, floor] };
}
function legsOf(robot: Robot, from: V3, stand: M3, angles: number[]): V3[][] {
  let place = 0;
  return robot.legs.map((leg) => {
    let axes = both(stand, turned([0, 0, 1], leg.turn * DEG));
    let at = add(from, apply(stand, [leg.x / 1000, leg.y / 1000, 0]));
    const out = [at];
    for (const joint of leg.joints) {
      const angle = (angles[place++] ?? joint.rest) * DEG;
      axes = both(axes, turned(joint.way === "turn" ? [0, 0, 1] : joint.way === "roll" ? [1, 0, 0] : [0, -1, 0], angle));
      at = add(at, apply(axes, [joint.long / 1000, 0, 0]));
      out.push(at);
    }
    return out;
  });
}
/** A wall, a step or a ramp as faces. */
export function facesOf(thing: Thing): V3[][] {
  const [a, b] = [thing.long / 2, thing.wide / 2];
  const at = ([x, y, z]: V3): V3 => { const [dx, dy] = turnBy(x, y, thing.turn * DEG); return [thing.x + dx, thing.y + dy, z]; };
  if (thing.kind === "ramp") {
    const z = thing.long * Math.tan(thing.much * DEG);
    return ([[[-a, -b, 0], [a, -b, z], [a, b, z], [-a, b, 0]], [[a, -b, 0], [a, b, 0], [a, b, z], [a, -b, z]], [[-a, -b, 0], [a, -b, 0], [a, -b, z]], [[-a, b, 0], [a, b, 0], [a, b, z]]] as V3[][]).map((face) => face.map(at));
  }
  return boxFaces([-a, -b, 0], [a, b, thing.kind === "step" ? thing.much / 1000 : 0.15]).slice(1).map((face) => face.map(at));
}
