import { GEAR_MOTORS, partDef, SMALL_MOTOR } from "../circuit/catalog";
import { OWN } from "../circuit/own";
import type { Circuit, CircuitPart, OwnPart } from "../circuit/types";
import type { Eye, Robot, Sees } from "./types";

const behaviourOf = (part: CircuitPart, circuit: Circuit) => circuit.own.find((item) => OWN + item.id === part.kind)?.behaviour;
/** Parts that can turn a wheel or a joint. */
export const turns = (part: CircuitPart, circuit: Circuit) => ["motor", "gearmotor", "stepper", "servo"].includes(part.kind) || ["turns", "three", "steps", "servo"].includes(behaviourOf(part, circuit) ?? "");
/** One that goes to an angle and stays there, instead of round and round. */
export const isServo = (part: CircuitPart, circuit: Circuit) => part.kind === "servo" || behaviourOf(part, circuit) === "servo";
export const motorsOf = (circuit: Circuit | null) => circuit?.parts.filter((part) => turns(part, circuit)) ?? [];

/** What a motor can turn with at most by its data sheet, at the voltage it is made for, in N·m, after its own gears. This is what a load is judged against, whatever the simulated circuit gives. */
export function strongest(part: CircuitPart, circuit: Circuit): number {
  // 1.8 kgf·cm, the stall figure of the usual 9 g micro servo at 4.8 V (SG90 sheet, from memory).
  if (part.kind === "servo") return 0.176;
  if (part.kind === "stepper") return 0.2;
  if (part.kind === "motor") return SMALL_MOTOR.torque;
  if (part.kind === "gearmotor") return GEAR_MOTORS[part.options.model]?.torque ?? 0;
  const own = circuit.own.find((item) => OWN + item.id === part.kind);
  if (!own) return 0;
  const n = (key: string, or = 0) => own.numbers[key] || or;
  if (own.behaviour === "servo") return n("stallNm");
  const amps = own.behaviour === "turns" ? Math.min(n("maxVolts") / n("ohms", 1), n("maxAmps", Infinity)) : n("amps") * (own.behaviour === "three" ? 1.65 : 1.41);
  return amps * n("each") * n("gear", 1) * (n("keeps", 100) / 100);
}
/** The fastest its shaft turns with nothing on it by its data sheet, in turns a minute after its own gears. Infinity where the sheet has no such number: steppers, servos and motors a driver times. */
export function fastest(part: CircuitPart, circuit: Circuit): number {
  if (part.kind === "motor") return SMALL_MOTOR.rpm;
  if (part.kind === "gearmotor") return GEAR_MOTORS[part.options.model]?.rpm ?? Infinity;
  const own = circuit.own.find((item) => OWN + item.id === part.kind);
  if (own?.behaviour !== "turns" || !(own.numbers.each > 0) || !(own.numbers.maxVolts > 0)) return Infinity;
  return ((own.numbers.maxVolts / own.numbers.each) * 30) / Math.PI / (own.numbers.gear || 1);
}

/** What a sensor of the circuit can watch in the room. The first is what it is put to at first. */
const WATCHES: Record<string, Sees[]> = {
  distance: ["ahead", "down", "nothing"], sonar: ["ahead", "down", "nothing"], mpu6050: ["lean", "nothing"], bme280: ["height", "nothing"], bh1750: ["light", "nothing"],
  ldr: ["floor", "light", "nothing"], button: ["bump", "wheel", "nothing"], switch: ["nothing", "bump", "wheel"], hall: ["wheel", "nothing"], tilt: ["tilt", "nothing"],
};
export const watches = (part: CircuitPart, circuit: Circuit): Sees[] => WATCHES[part.kind] ?? (behaviourOf(part, circuit) === "sensor" ? ["ahead", "down", "floor", "light", "bump", "wheel", "tilt", "nothing"] : []);
/** Everything a motor of the robot turns, whatever kind of robot it is. */
export function moversOf(robot: Robot): { id: string; motor: string; flip: boolean; gear: number }[] {
  const { kind, wheels, legs, props, joints, hand } = robot;
  if (kind === "wheels") return wheels.filter((wheel) => wheel.kind !== "ball");
  if (kind === "balance") return wheels.filter((wheel) => wheel.kind === "wheel");
  if (kind === "legs") return legs.flatMap((leg) => leg.joints);
  if (kind === "drone") return props.map((prop) => ({ ...prop, gear: 1 }));
  return [...joints, ...(hand ? [{ ...hand, id: "hand" }] : [])];
}
/** Motors of its circuit that turn nothing on it, while it has wheels, joints or propellers that no motor turns. */
export function unjoined(robot: Robot): { motors: string[]; places: string[] } {
  const movers = moversOf(robot);
  const used = new Set([...movers.map((item) => item.motor), ...(robot.kind === "wheels" ? robot.wheels.map((wheel) => wheel.steer) : [])]);
  const places = movers.filter((item) => !item.motor).map((item) => item.id);
  const motors = robot.circuit ? motorsOf(robot.circuit).filter((part) => !used.has(part.id) && robot.circuit!.wires.some((wire) => [wire.a, wire.b].some((end) => end.split(".")[0] === part.id))).map((part) => part.id) : [];
  return places.length ? { motors, places } : { motors: [], places: [] };
}
/** The same robot with those motors on those places, one each, in the order they come. */
export function joinUp(robot: Robot): Robot {
  const { motors, places } = unjoined(robot);
  const on = new Map(places.slice(0, motors.length).map((id, k) => [id, motors[k]]));
  const put = <T extends { id: string; motor: string }>(item: T): T => (on.has(item.id) ? { ...item, motor: on.get(item.id)! } : item);
  return { ...robot, wheels: robot.wheels.map(put), joints: robot.joints.map(put), props: robot.props.map(put), legs: robot.legs.map((leg) => ({ ...leg, joints: leg.joints.map(put) })), hand: robot.hand && on.has("hand") ? { ...robot.hand, motor: on.get("hand")! } : robot.hand };
}
export const sensorsOf = (circuit: Circuit | null) => circuit?.parts.filter((part) => watches(part, circuit).length) ?? [];

/** Sets a sensor to what it sees: cm ahead, the light off the floor as a share, lux, or yes and no. */
export function setting(kind: string, eye: Eye, seen: number): [values: Record<string, number>, options: Record<string, string>] {
  if (kind === "distance" || kind === "sonar") return [{ cm: Math.min(500, Math.max(kind === "sonar" ? 2 : 0, seen)) }, {}];
  // Near the ground the air gets thinner by 12 Pa with every metre.
  if (kind === "bme280") return [{ hpa: 1013.25 - 0.12 * seen }, {}];
  if (kind === "bh1750") return [{ light: Math.max(0.1, seen) }, {}];
  if (kind === "ldr") return [{ light: Math.max(0.1, seen) }, {}];
  if (kind === "hall") return [{ field: seen ? 25 : 0 }, {}];
  if (kind === "tilt") return [{}, { tilted: seen ? "yes" : "no" }];
  if (kind === "button" || kind === "switch") return [{}, { closed: seen ? "yes" : "no" }];
  const full = eye.sees === "ahead" || eye.sees === "down" ? eye.far : eye.sees === "light" ? 1000 : eye.sees === "floor" ? 1 : 1;
  return [{ level: Math.min(100, Math.max(0, (100 * seen) / full)) }, {}];
}

/** The stepper of the list, by its own numbers, so that a wheel or an arm can push back on it. */
const STEPPER: OwnPart = { id: "robot-stepper", name: "", sheet: "", behaviour: "steps", pins: ["A+", "A−", "B+", "B−"], numbers: { maxVolts: 12, ohms: 35, henry: 0.045, each: 0.4, steps: 200, gear: 1, keeps: 100, amps: 0.35, rub: 0.004, inertia: 54, load: 0, loadInertia: 0, perWatt: 8, seconds: 600, hot: 100 } };
const PINS: Record<string, string> = { a1: "p1", a2: "p2", b1: "p3", b2: "p4" };

/** The circuit as it is inside the robot: the loads set by hand are gone, as the robot itself is the load. */
export function fitted(circuit: Circuit, used: ReadonlySet<string>): Circuit {
  const steppers = new Set(circuit.parts.filter((part) => used.has(part.id) && part.kind === "stepper").map((part) => part.id));
  const pin = (ref: string) => { const dot = ref.indexOf("."); return steppers.has(ref.slice(0, dot)) ? `${ref.slice(0, dot)}.${PINS[ref.slice(dot + 1)] ?? ref.slice(dot + 1)}` : ref; };
  const own = [...circuit.own.filter((item) => item.id !== STEPPER.id), ...(steppers.size ? [STEPPER] : [])];
  const parts: CircuitPart[] = [];
  const taken = new Map<string, string>();
  for (const part of circuit.parts) {
    if (!used.has(part.id)) { parts.push(part); continue; }
    if (steppers.has(part.id)) { parts.push({ ...part, kind: OWN + STEPPER.id, values: { against: 0 }, options: { pull: "rubs", jam: "no" } }); continue; }
    const mine = circuit.own.find((item) => OWN + item.id === part.kind);
    if (!mine) { parts.push({ ...part, values: { ...part.values, ...("load" in part.values ? { load: 0 } : {}) }, options: { ...part.options, ...(partDef(part.kind)?.options.some((item) => item.key === "jam") ? { jam: "no" } : {}) } }); continue; }
    // What the motor was to turn on the desk stays there.
    const id = taken.get(mine.id) ?? `${mine.id}-free`;
    if (!taken.has(mine.id)) { taken.set(mine.id, id); own.push({ ...mine, id, numbers: { ...mine.numbers, load: 0, loadInertia: 0 } }); }
    parts.push({ ...part, kind: OWN + id, values: { ...part.values, against: 0 }, options: { ...part.options, jam: "no", ...("pull" in part.options ? { pull: "rubs" } : {}) } });
  }
  return { ...circuit, own, parts, wires: circuit.wires.map((wire) => ({ ...wire, a: pin(wire.a), b: pin(wire.b) })) };
}

/** The wire of a plain motor, in ohms. 0 for the kinds that something else feeds. */
export function ohmsOf(part: CircuitPart, circuit: Circuit): number {
  const spec = part.kind === "motor" ? SMALL_MOTOR : part.kind === "gearmotor" ? GEAR_MOTORS[part.options.model] : undefined;
  if (spec) return spec.volts / spec.stall;
  const own = circuit.own.find((item) => OWN + item.id === part.kind);
  return own?.behaviour === "turns" ? own.numbers.ohms || 0 : 0;
}
