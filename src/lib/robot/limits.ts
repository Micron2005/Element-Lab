import { pressOn } from "./drive";
import { fastest, strongest } from "./parts";
import { pullOf } from "./props";
import { apply, both, cross, dot, less, turned, type M3, type V3 } from "./tree";
import type { Robot, Wheel } from "./types";
import { DEG, FLOORS } from "./world";

/**
 * Hand sums of what a body can do, whatever its program says. Each is the sum somebody would do on paper from the data sheets and the sizes,
 * so that a robot that fails for one of them is never told that its code is wrong.
 */
const G = 9.81;

/**
 * How many times its weight a flying robot has to be able to push with. What is over its weight is all it has to steer with and to stop a fall.
 * ArduPilot's guide (ardupilot.org/copter/docs/ac_throttlemid.html) says a copter usually hovers at 0.2 to 0.6 of its most push, which is 1.7 to 5 times its
 * weight; builders on its forum (discuss.ardupilot.org/t/minimum-thrust-to-weight-ratio/50980) call 2 the usual aim and 1.5 the least that still flies gently.
 */
export const SPARE = 1.5;
/**
 * Measured in flight with all the power the battery gives: with less than this many times its weight in push it hardly climbs at all. A figure of this tool, not
 * from a source: with 0.15 of its weight to spare it speeds up at 0.15 × 9.81 = 1.5 m/s², which is three quarters of a metre in the first second, and less does not catch a fall.
 */
export const BARELY = 1.15;

/** The most all its propellers push together with nothing in their way, in newtons: each motor by its data sheet, at the voltage it is made for, against what its propeller takes to turn. Null where a sheet has no speed to go by. */
export function pushOf({ kind, props, circuit }: Robot): number | null {
  if (kind !== "drone" || !circuit) return null;
  let sum = 0;
  let any = false;
  for (const prop of props) {
    const motor = circuit.parts.find((part) => part.id === prop.motor);
    if (!motor) continue;
    const [stall, free] = [strongest(motor, circuit), (fastest(motor, circuit) * Math.PI) / 30];
    if (!(stall > 0) || !(free > 0) || !Number.isFinite(free)) return null;
    // A motor gives less the faster it turns, in a straight line from its stall to its free speed. The propeller takes more the faster it turns. Where the two meet it stays.
    let [slow, fast] = [0, free];
    for (let k = 0; k < 50; k += 1) { const mid = (slow + fast) / 2; if (stall * (1 - mid / free) > pullOf(prop, mid).holds) slow = mid; else fast = mid; }
    sum += pullOf(prop, slow).push;
    any = true;
  }
  return any ? sum : null;
}

/** How hard each finger of the gripper can squeeze by the data sheet of its motor, in newtons. One turn of the motor moves both fingers. */
export function squeezeOf({ hand, circuit }: Robot): number | null {
  const motor = hand && circuit?.parts.find((part) => part.id === hand.motor);
  if (!hand || !motor || !circuit || !(hand.open > 0)) return null;
  return (strongest(motor, circuit) * Math.abs(hand.gear) * hand.way * DEG) / (hand.open / 1000);
}
/** What each finger has to squeeze with so that the thing does not slip while it hangs still: its weight over the grip of two fingers. */
export const holdOf = ({ hand, item }: Robot): number | null => (hand && hand.grip > 0 ? ((item.grams / 1000) * G) / (2 * hand.grip) : null);

/** The most feet that can carry a robot while it walks: all but the one it lifts. No way of walking asks less of a leg than that. */
export const feetAtMost = (legs: number) => Math.max(1, legs - 1);
/** The feet that carry it in the usual quick walk: half of them, as in the trot of four legs and the walk on three of six. */
export const feetInTrot = (legs: number) => Math.max(1, Math.floor(legs / 2));
/** All that the legs carry, with themselves, in kg. */
export const legsCarry = ({ body, legs }: Robot) => body.grams / 1000 + legs.reduce((sum, leg) => sum + leg.joints.reduce((of, joint) => of + joint.grams / 1000, 0), 0);
/**
 * What each joint of a leg has to hold while that leg is one of `down` that carry the robot, standing as it is set up, in N·m: its share of the weight times how far
 * its foot stands out from the joint. A joint that turns about an upright pin holds nothing of the weight. Without `down` it is the least any way of walking asks.
 */
export function legHold(robot: Robot, down?: number): { id: string; motor: string; needs: number }[] {
  const { kind, legs } = robot;
  if (kind !== "legs" || !legs.length) return [];
  const up: V3 = [0, 0, (legsCarry(robot) * G) / (down ?? feetAtMost(legs.filter((leg) => leg.joints.length).length))];
  return legs.flatMap((leg) => {
    let frame: M3 = turned([0, 0, 1], leg.turn * DEG);
    let at: V3 = [leg.x / 1000, leg.y / 1000, 0];
    const pins = leg.joints.map((joint) => {
      const pin: V3 = joint.way === "turn" ? [0, 0, 1] : joint.way === "roll" ? [1, 0, 0] : [0, -1, 0];
      frame = both(frame, turned(pin, joint.rest * DEG));
      const here = { joint, at, axis: apply(frame, pin) };
      const reach = apply(frame, [joint.long / 1000, 0, 0]);
      at = [at[0] + reach[0], at[1] + reach[1], at[2] + reach[2]];
      return here;
    });
    // The floor pushes the foot straight up. What that turns a joint with is what its motor has to hold.
    return pins.flatMap(({ joint, at: from, axis }) => (joint.motor ? [{ id: joint.id, motor: joint.motor, needs: Math.abs(dot(cross(less(at, from), up), axis)) }] : []));
  });
}

/** A wheel that pushes along the floor: one with a motor that is not a ball. Rollers push slanted, so they are not counted here. */
const pushes = (wheel: Wheel) => Boolean(wheel.motor) && wheel.kind !== "ball";
/**
 * Whether its driven wheels can hold it on a slope: `pull` is what the slope pulls it with as a share of its weight, along its length and across it.
 * `share` is how much of its weight stands on driven wheels there, `needs` the grip they need to hold it there, and `has` what tyres and floor give.
 * The weight leans downhill by the height it sits at, as it does while it stands still.
 */
export function climbOf({ kind, body, wheels, world }: Robot, pull: readonly [number, number]): { share: number; needs: number; has: number; deg: number } | null {
  if (kind !== "wheels" || wheels.some((wheel) => wheel.motor && wheel.rollers !== "none")) return null;
  const steep = Math.hypot(pull[0], pull[1]);
  if (!(steep > 0) || steep >= 1) return null;
  const flat = Math.sqrt(1 - steep * steep);
  const floor = FLOORS[world.floor];
  // A track stands on its whole length. Its two ends say the same as all of it.
  const feet = wheels.flatMap((wheel) => (wheel.kind === "track" ? [-0.5, 0.5].map((end) => ({ wheel, x: (wheel.x + wheel.long * end) / 1000, y: wheel.y / 1000 })) : [{ wheel, x: wheel.x / 1000, y: wheel.y / 1000 }]));
  const press = pressOn(feet, flat, body.ahead / 1000 + (pull[0] / flat) * (body.high / 1000), (pull[1] / flat) * (body.high / 1000));
  if (!press) return null;
  const [all, on, held] = feet.reduce(([sum, driven, grip], { wheel }, k) => [sum + press[k], driven + (pushes(wheel) ? press[k] : 0), grip + (pushes(wheel) ? press[k] * wheel.grip * floor.grip : 0)], [0, 0, 0]);
  if (!(on > 0) || !(all > 0)) return null;
  // Going up, what rolling costs comes on top. Going down it helps. So only the pull of the slope is counted: the least it takes either way.
  return { share: on / all, needs: (G * steep) / on, has: held / on, deg: Math.asin(steep) / DEG };
}

/**
 * Wheels with slanted rollers only work together in one pattern: seen from above, the rollers on top of the four make an X. Each wheel then pushes on the floor
 * slanted towards the middle line ahead of it or behind it, which is what lets the four turn the robot as well as push it sideways. Slanted the other way, a wheel
 * pushes nearly straight at the middle of the robot and works against the other three. With x ahead and y to the left, that is "right" at the front left and
 * the back right, and "left" at the other two.
 */
export const rightWay = (wheel: Wheel): Wheel["rollers"] => (wheel.rollers !== "left" && wheel.rollers !== "right") || !wheel.x || !wheel.y ? wheel.rollers : wheel.x * wheel.y > 0 ? "right" : "left";
/** The driven wheels whose rollers are slanted the other way than the pattern needs. */
export const wrongRollers = ({ kind, wheels }: Robot): Wheel[] => (kind !== "wheels" ? [] : wheels.filter((wheel) => wheel.motor && wheel.rollers !== rightWay(wheel)));
