import { amount, msg, type Msg } from "../circuit/types";
import { MAX, emptyWheel } from "./doc";
import { climbOf, feetInTrot, legHold, legsCarry, pushOf, rightWay, wrongRollers } from "./limits";
import { isServo, joinUp, strongest, unjoined } from "./parts";
import { flatOnes, freshOnes, outOfReach } from "./report";
import type { Eye, Prop, Report, Robot, Wheel } from "./types";
import { FLOORS } from "./world";

export interface Idea { id: string; text: Msg; robot: Robot }
/** Ideas that only join up what is there in another way. Where one of them does the whole job, the code was right all along. */
export const rewires = (idea: Idea) => /^(mix|flip|swap)(:|$|All$)/.test(idea.id);
/** The same robot with two wires of its circuit changed round. */
const crossed = (robot: Robot, x: string, y: string): Robot => {
  const other = (ref: string) => (ref === x ? y : ref === y ? x : ref);
  return { ...robot, circuit: robot.circuit && { ...robot.circuit, wires: robot.circuit.wires.map((wire) => ({ ...wire, a: other(wire.a), b: other(wire.b) })) } };
};
const tidy = (n: number) => Number(n.toPrecision(2));

/** Changes to the body and the job that may help, the likeliest first. Each one still has to be tried. */
export function ideas(robot: Robot, report: Report): Idea[] {
  const { circuit, body, wheels, joints, eyes, job } = robot;
  if (!circuit) return [];
  const has = (id: string) => report.findings.some((item) => item.id === id || item.id.startsWith(`${id}:`));
  const key = report.headline.key;
  const out: (Idea & { rank: number })[] = [];
  const add = (rank: number, id: string, text: Msg, next: Robot) => out.push({ rank, id, text, robot: next });
  const part = (id: string) => ({ part: id });
  // A servo does not turn the other way for other wires: it is taken off and put on turned over.
  const turnsOver = (id: string) => { const motor = circuit.parts.find((item) => item.id === id); return !!motor && isServo(motor, circuit); };
  const more = Math.min(60, Math.ceil(job.seconds * 2));
  if (more > job.seconds && ["near", "some", "slow"].some((end) => key.endsWith(end))) add(has("stuck") ? 3 : 1, "time", msg("robot.idea.time", { t: amount(more, "s") }), { ...robot, job: { ...job, seconds: more } });

  if (flatOnes(robot).length) add(key.endsWith("battery") ? -1 : 0.4, "fresh", msg("robot.idea.fresh"), freshOnes(robot));

  const lying = unjoined(robot).motors;
  if (lying.length) add(-2, "take", lying.length === 1 ? msg("robot.idea.take", { part: part(lying[0]) }) : msg("robot.idea.takeAll"), joinUp(robot));

  if (robot.kind === "arm") {
    const joint = (k: number, change: Partial<Robot["joints"][number]>) => ({ ...robot, joints: joints.map((item, n) => (n === k ? { ...item, ...change } : item)) });
    const weak = key.endsWith("weak") || has("load");
    if (robot.load > 1) add(weak ? 0 : 3, "load", msg("robot.idea.load", { g: amount(tidy(robot.load / 2), "g") }), { ...robot, load: tidy(robot.load / 2) });
    const out = outOfReach(robot);
    const [far, close] = [Math.max(0, ...out.filter(({ why }) => why === "reach" || why === "reachBent").map(({ way }) => way * 1000)), Math.min(Infinity, ...out.filter(({ why }) => why === "reachNear").map(({ way }) => way * 1000))];
    const whole = joints.reduce((sum, item) => sum + item.long, 0);
    if (robot.hand && job.kind === "carry") {
      const { hand, item } = robot;
      // Fingers that grip better need less squeeze: that helps what slips, and what breaks under the squeeze it takes.
      const slips = key.endsWith("dropped") || key.endsWith("weakGrip") || key.endsWith("fragile");
      if (hand.grip < 0.9) add(slips ? 0 : 3, "pads", msg("robot.idea.pads"), { ...robot, hand: { ...hand, grip: 0.9 } });
      if (item.grams > 1) add(slips ? 1 : 3, "item", msg("robot.idea.item", { g: amount(tidy(item.grams / 2), "g") }), { ...robot, item: { ...item, grams: tidy(item.grams / 2) } });
      if (item.wide >= hand.open) add(0, "open", msg("robot.idea.open", { mm: amount(tidy(item.wide * 1.5), "mm") }), { ...robot, hand: { ...hand, open: tidy(item.wide * 1.5) } });
      if (job.near < 30) add(key.endsWith("missed") ? 0.5 : 4, "near", msg("robot.idea.near", { mm: amount(tidy(job.near * 2), "mm") }), { ...robot, job: { ...job, near: tidy(job.near * 2) } });
      add(key.endsWith("notTaken") || key.endsWith("notPut") ? 0 : 3, turnsOver(hand.motor) ? "turnOver:hand" : "flip:hand", msg(turnsOver(hand.motor) ? "robot.idea.turnOver" : "robot.idea.flipJoint", { part: part(hand.motor) }), { ...robot, hand: { ...hand, flip: !hand.flip } });
    }
    // Servos that hang on each other's pins each do what the other was told.
    const servos = [...new Set([...joints.map((item) => item.motor), robot.hand?.motor])].filter((id) => circuit.parts.some((item) => item.id === id && item.kind === "servo")) as string[];
    const lost = report.where === "code" || report.where === "told";
    servos.forEach((a, k) => servos.slice(k + 1).forEach((b) => add(lost ? 0.5 : 3, `mix:${a}:${b}`, msg("robot.idea.mix", { a: part(a), b: part(b) }), crossed(robot, `${a}.signal`, `${b}.signal`))));
    joints.forEach((item, k) => {
      const motor = circuit.parts.find((other) => other.id === item.motor);
      if (!motor) return;
      // The same way round from another middle, for places its ends keep it from.
      const turned = out.some(({ why }) => why === "reachTurn") ? [45, -45, 90, -90].map((by) => ({ low: item.low + by, high: item.high + by, rest: item.rest + by })).find(({ low, high, rest }) => low >= -180 && high <= 180 && !outOfReach(joint(k, { low, high, rest })).length) : undefined;
      if (turned) add(-1, `mount:${item.id}`, msg("robot.idea.mount", { part: part(motor.id), from: amount(item.rest, "°"), to: amount(turned.rest, "°") }), joint(k, turned));
      add(2, `${turnsOver(motor.id) ? "turnOver" : "flip"}:${item.id}`, msg(turnsOver(motor.id) ? "robot.idea.turnOver" : "robot.idea.flipJoint", { part: part(motor.id) }), joint(k, { flip: !item.flip }));
      if (!isServo(motor, circuit)) add(weak ? 0 : 3, `gear:${item.id}`, msg("robot.idea.gearJoint", { part: part(motor.id), n: tidy(item.gear * 3) }), joint(k, { gear: tidy(item.gear * 3) }));
      // A little more than the way there, so that it does not have to stand quite straight. A joint that never gets straight needs more still.
      const sized = (long: number) => joint(k, { long, grams: tidy((item.grams * long) / Math.max(1, item.long)) });
      const wish = far ? Math.max(item.long, item.long + far * 1.05 - whole) : close < Infinity && item.long === Math.max(...joints.map((other) => other.long)) ? whole - item.long + close * 0.9 : 0;
      const long = wish ? Array.from({ length: 6 }, (_, n) => (far ? Math.ceil((wish + 0.2 * n * far) / 5) : Math.floor((wish * (1 - 0.15 * n)) / 5)) * 5).find((mm) => mm >= 5 && mm !== item.long && outOfReach(sized(mm)).length < out.length) ?? 0 : 0;
      if (long) add(-1, `reach:${item.id}`, msg(long > item.long ? "robot.idea.long" : "robot.idea.short", { part: part(motor.id), mm: amount(long, "mm") }), sized(long));
      add(weak ? 1 : 4, `short:${item.id}`, msg("robot.idea.short", { part: part(motor.id), mm: amount(tidy(item.long * 0.7), "mm") }), joint(k, { long: tidy(item.long * 0.7), grams: tidy(item.grams * 0.7) }));
    });
  } else if (robot.kind === "drone") {
    const { props } = robot;
    const prop = (change: (item: Prop, k: number) => Partial<Prop>) => ({ ...robot, props: props.map((item, k) => ({ ...item, ...change(item, k) })) });
    // Motors that get too hot work too hard for this weight, as those do that cannot lift it.
    const weak = key.endsWith("noLift") || key.endsWith("low") || key.endsWith("weakProp") || key.endsWith("weakPush") || key.endsWith("weakPushSheet") || key.endsWith("hot");
    // Half of what its propellers push by their data sheets is the weight that builders aim for. Never more than seven tenths of what it weighs now.
    const push = pushOf(robot);
    const lighter = tidy(Math.min(body.grams * 0.7, push === null ? Infinity : ((push / 9.81) * 1000) / 2));
    for (const item of props) if (report.findings.some((found) => found.id === `propBack:${item.motor}`)) add(-1, `flip:${item.id}`, msg("robot.idea.flip", { part: part(item.motor) }), prop((other) => (other.id === item.id ? { flip: !item.flip } : {})));
    const turns = props.reduce((sum, item) => sum + (item.way === "left" ? 1 : -1), 0);
    // Going round the drone, every other one has to turn the other way.
    const round = [...props].sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x)).map((item) => item.id);
    if (turns && props.length % 2 === 0) add(-0.5, "ways", msg("robot.idea.ways"), prop((item) => ({ way: round.indexOf(item.id) % 2 ? "left" : "right" })));
    else if (key.endsWith("whirls") || key.endsWith("flips")) add(0, "ways", msg("robot.idea.waysAll"), prop((item) => ({ way: item.way === "left" ? "right" : "left" })));
    add(weak ? 0 : 2, "light", msg("robot.idea.light", { g: amount(lighter, "g") }), { ...robot, body: { ...body, grams: lighter } });
    if (props.length) {
      add(weak ? 0.5 : 3, "bigger", msg("robot.idea.prop", { mm: amount(tidy(props[0].size * 1.25), "mm") }), prop(() => ({ size: tidy(props[0].size * 1.25), grams: tidy(props[0].grams * 1.9) })));
      add(weak ? 1 : 3.5, "smaller", msg("robot.idea.prop", { mm: amount(tidy(props[0].size * 0.8), "mm") }), prop(() => ({ size: tidy(props[0].size * 0.8), grams: tidy(props[0].grams * 0.55) })));
      add(weak ? 1 : 3.5, "steeper", msg("robot.idea.pitch", { mm: amount(tidy(props[0].pitch * 1.4), "mm") }), prop(() => ({ pitch: tidy(props[0].pitch * 1.4) })));
    }
    if (Math.abs(body.ahead) > 1) add(key.endsWith("flips") ? 0 : 2, "ahead", msg("robot.idea.ahead", { mm: amount(0, "mm") }), { ...robot, body: { ...body, ahead: 0 } });
    if (key.endsWith("drifts") && job.near < 1000) add(3, "near", msg("robot.idea.near", { mm: amount(Math.min(1000, tidy(job.near * 2)), "mm") }), { ...robot, job: { ...job, near: Math.min(1000, tidy(job.near * 2)) } });
  } else if (robot.kind === "legs") {
    const { legs } = robot;
    const leg = (change: Partial<Robot["legs"][number]> | ((item: Robot["legs"][number]) => Partial<Robot["legs"][number]>)) => ({ ...robot, legs: legs.map((item) => ({ ...item, ...(typeof change === "function" ? change(item) : change) })) });
    const joint = (change: (item: Robot["legs"][number]["joints"][number]) => Partial<Robot["legs"][number]["joints"][number]>) => leg((item) => ({ joints: item.joints.map((one) => ({ ...one, ...change(one) })) }));
    const [weak, tips] = [key.endsWith("weakLeg") || key.endsWith("legSheet") || has("load"), key.endsWith("tips") || key.endsWith("falls")];
    // So light that a leg which is one of the half that carry it asks its motor for half of what the data sheet gives: the rest is for the knocks of walking.
    // Never more than six tenths of what it weighs now.
    const feet = legs.filter((item) => item.joints.length).length;
    const asks = Math.max(0, ...legHold(robot, feetInTrot(feet)).map((item) => { const motor = circuit.parts.find((other) => other.id === item.motor); const most = motor ? strongest(motor, circuit) * (legs.flatMap((leg) => leg.joints).find((joint) => joint.id === item.id)?.gear ?? 1) : 0; return most > 0 ? item.needs / most : 0; }));
    const carried = legsCarry(robot) * 1000;
    const lighter = Math.max(1, tidy(Math.min(body.grams * 0.6, asks > 0.5 ? (carried * 0.5) / asks - (carried - body.grams) : Infinity)));
    add(weak ? 0 : 2.5, "light", msg("robot.idea.light", { g: amount(lighter, "g") }), { ...robot, body: { ...body, grams: lighter } });
    add(weak ? 0.5 : 3, "shorter", msg("robot.idea.legShort"), joint((item) => ({ long: tidy(item.long * 0.75), grams: tidy(item.grams * 0.8) })));
    add(tips ? 0 : 3, "apart", msg("robot.idea.legsApart"), leg((item) => ({ x: Math.round(item.x * 1.4), y: Math.round(item.y * 1.4) })));
    add(2, "grip", msg("robot.idea.feet"), leg((item) => ({ grip: Math.min(1.2, tidy(item.grip * 1.4)) })));
    const middle = Math.round(legs.reduce((sum, item) => sum + item.x, 0) / Math.max(1, legs.length));
    if (Math.abs(middle - body.ahead) > 2) add(tips ? 0 : 3, "ahead", msg("robot.idea.ahead", { mm: amount(middle, "mm") }), { ...robot, body: { ...body, ahead: middle } });
    const overs = (way: string) => legs.some((item) => item.joints.some((one) => one.way === way && one.motor && turnsOver(one.motor)));
    if (legs.some((item) => item.joints.some((one) => one.way === "turn" && one.motor))) add(key.endsWith("near") ? 1.5 : 3.5, overs("turn") ? "overTurns" : "flipTurns", msg(overs("turn") ? "robot.idea.overTurns" : "robot.idea.flipTurns"), joint((item) => (item.way === "turn" ? { flip: !item.flip } : {})));
    if (legs.some((item) => item.joints.some((one) => one.way === "lift" && one.motor))) add(tips || key.endsWith("near") ? 1.6 : 3.5, overs("lift") ? "overLifts" : "flipLifts", msg(overs("lift") ? "robot.idea.overLifts" : "robot.idea.flipLifts"), joint((item) => (item.way === "lift" ? { flip: !item.flip } : {})));
  } else {
    const wheel = (change: (item: Wheel) => Partial<Wheel>) => ({ ...robot, wheels: wheels.map((item) => (item.motor ? { ...item, ...change(item) } : item)) });
    const driven = wheels.filter((item) => item.motor);
    const [fell, away] = [key.endsWith("fell"), key.endsWith("away")];
    const wrong = away || key.endsWith("spins") || key.endsWith("back") || key.endsWith("backTold") || key.endsWith("against");
    const [heavy, tips, slips] = [key.endsWith("heavy") || key.endsWith("heavySheet") || key.endsWith("crawl") || key.endsWith("loaded"), key.endsWith("tips") || key.endsWith("falls"), has("slips")];
    // Roller wheels in the one pattern that works: for those that are slanted the other way, and for plain ones that were told to go sideways.
    const odd = wrongRollers(robot);
    if (odd.length && has("rollers")) add(-1, "rollers", odd.length > 1 ? msg("robot.idea.rollersAll") : msg("robot.idea.rollers", { part: part(odd[0].motor) }), wheel((item) => ({ rollers: rightWay(item) })));
    if (key.endsWith("plainSideways")) add(-1, "rollersFit", msg("robot.idea.rollersFit"), wheel((item) => (item.kind === "wheel" && item.x && item.y ? { rollers: rightWay({ ...item, rollers: "left" }) } : {})));
    // A slope its wheels cannot hold on: tyres that grip as much as it takes, more of the weight on the driven wheels, or a slope that what it has is enough for.
    const climb = report.findings.find((item) => item.id === "climb");
    const ramps = robot.world.things.filter((item) => item.kind === "ramp");
    const steep = Math.max(0, ...ramps.map((item) => item.much));
    // Which way it stood on the slope is not told again here. Of nose up and nose down, it is the one that gives what the report found.
    const way = climb && steep > 0 ? ([-1, 1] as const).map((nose) => ({ nose, at: climbOf(robot, [nose * Math.sin((steep * Math.PI) / 180), 0]) })).filter((item) => item.at !== null).sort((a, b) => Math.abs(a.at!.needs / a.at!.has - (climb.used ?? 0)) - Math.abs(b.at!.needs / b.at!.has - (climb.used ?? 0)))[0] : undefined;
    // The share of what the motors have that is asked of them. A motor asked for a share of its force turns that much slower than free.
    const over = Math.max(0, ...report.findings.filter((item) => item.id.startsWith("load:")).map((item) => item.used ?? 0));
    // Smaller wheels and more gears ask less and go slower by as much, so they are sized for half: there a motor gives the most power, and the robot goes as fast as this weight allows.
    const ease = over > 0.5 ? over / 0.5 : 0;
    // Less weight costs no speed. It is sized for three tenths, where the motors still turn at seven tenths of their speed, as a program written for a light robot expects.
    const light = over > 0.3 ? 0.3 / over : 1;
    const slow = key.endsWith("slowBuilt");
    if (driven.length) add(away || key.endsWith("back") || key.endsWith("backTold") ? 0 : 3, "flipAll", msg("robot.idea.flipAll"), wheel((item) => ({ flip: !item.flip })));
    // One roller wheel that turns the wrong way pulls the robot aside or round, and nothing about that says which it is: each is tried.
    const aside = (report.where === "code" || report.where === "told") && driven.length > 2 && driven.every((item) => item.rollers !== "none");
    // Two wheels on one motor turn round together when its wires are changed.
    for (const item of driven.filter((one, k) => driven.findIndex((other) => other.motor === one.motor) === k)) add(aside ? 0.3 : key.endsWith("spins") || (key.endsWith("against") && report.findings.some((found) => found.id === "against" && found.about === item.motor)) ? 0 : 3.5, `flip:${item.id}`, msg("robot.idea.flip", { part: part(item.motor) }), wheel((other) => (other.motor === item.motor ? { flip: !other.flip } : {})));
    const size = driven[0]?.size ?? 65;
    // Each wheel keeps its own size and gears, so with different ones only the change can be told.
    const alike = (of: (item: Wheel) => number) => driven.every((item) => of(item) === of(driven[0]));
    const sized = (times: number) => (alike((item) => item.size) ? msg("robot.idea.size", { mm: amount(tidy(size * times), "mm") }) : msg("robot.idea.sizeTimes", { n: times }));
    if (driven.length) {
      const [less, geared] = [Math.min(0.6, ease ? 1 / ease : 1), Math.max(3, tidy(ease))];
      add(heavy ? 0 : 2.5, "small", sized(tidy(less)), wheel((item) => ({ size: Math.max(5, tidy(item.size * less)) })));
      add(slow ? 0 : key.endsWith("slow") || key.endsWith("near") ? 1.5 : 4, "large", sized(slow ? 3 : 1.5), wheel((item) => ({ size: tidy(item.size * (slow ? 3 : 1.5)) })));
      add(heavy ? 0.5 : 4, "gear", alike((item) => item.gear) ? msg("robot.idea.gear", { n: tidy(driven[0].gear * geared) }) : msg("robot.idea.gearTimes", { n: geared }), wheel((item) => ({ gear: tidy(item.gear * geared) })));
      if (slow && driven.some((item) => item.gear > 1)) add(0.2, "lessGear", alike((item) => item.gear) ? msg("robot.idea.gear", { n: tidy(Math.max(1, driven[0].gear / 3)) }) : msg("robot.idea.gearTimes", { n: tidy(1 / 3) }), wheel((item) => ({ gear: tidy(Math.max(1, item.gear / 3)) })));
    }
    const lighter = Math.min(0.6, light);
    add(heavy || slips ? 1 : 3.5, "light", msg("robot.idea.light", { g: amount(tidy(body.grams * lighter), "g") }), { ...robot, body: { ...body, grams: tidy(body.grams * lighter) } });
    // In the middle of what it stands on, the weight tips over the least.
    const middle = Math.round(wheels.reduce((sum, item) => sum + item.x, 0) / Math.max(1, wheels.length));
    if (robot.kind === "balance") {
      add(fell ? 1 : 3, "taller", msg("robot.idea.tall", { mm: amount(tidy(body.high * 1.4), "mm") }), { ...robot, body: { ...body, high: tidy(body.high * 1.4), tall: Math.max(body.tall, tidy(body.high * 1.6)) } });
      add(fell ? 1.5 : 3, "lower", msg("robot.idea.low", { mm: amount(tidy(body.high * 0.7), "mm") }), { ...robot, body: { ...body, high: tidy(body.high * 0.7) } });
    }
    if (Math.abs(middle - body.ahead) > 2) add(tips || fell ? 0 : 4, "ahead", msg("robot.idea.ahead", { mm: amount(middle, "mm") }), { ...robot, body: { ...body, ahead: middle } });
    if (tips) add(0.5, "low", msg("robot.idea.low", { mm: amount(tidy(body.high / 2), "mm") }), { ...robot, body: { ...body, high: tidy(body.high / 2) } });
    if (tips && wheels.length < MAX.wheels) {
      const x = Math.max(...wheels.map((item) => item.x)) > -Math.min(...wheels.map((item) => item.x)) ? -Math.round(body.long / 2) + 10 : Math.round(body.long / 2) - 10;
      add(0, "ball", msg(x > 0 ? "robot.idea.ballFront" : "robot.idea.ballBack"), { ...robot, wheels: [...wheels, emptyWheel({ kind: "ball", x, y: 0, size: 15, grip: 0 })] });
    }
    // Softer rubber holds with up to about 1.2 times the weight on it. More than that no tyre is taken to give.
    const floorGrip = FLOORS[robot.world.floor].grip;
    if (slips || climb) add(0.5, "grip", msg("robot.idea.grip"), wheel((item) => ({ grip: Math.min(1.2, tidy(Math.max(item.grip * 1.3, way?.at ? (way.at.needs * 1.1) / Math.max(0.05, floorGrip) : 0))) })));
    if (way?.at) {
      const pull = (deg: number): [number, number] => [way.nose * Math.sin((deg * Math.PI) / 180), 0];
      // The weight as far towards the driven wheels as leaves a twelfth of it on the others, so that it still stands.
      const spots = Array.from({ length: 41 }, (_, k) => Math.round(body.ahead + (k - 20) * (body.long / 40)));
      const best = spots.map((ahead) => ({ ahead, at: climbOf({ ...robot, body: { ...body, ahead } }, pull(steep)) })).filter((item) => item.at && item.at.share <= 0.92 && item.at.needs / item.at.has < 0.97 * (way.at!.needs / way.at!.has)).sort((a, b) => a.at!.needs / a.at!.has - b.at!.needs / b.at!.has)[0];
      if (best) add(0.6, "onDriven", msg(best.ahead < 0 ? "robot.idea.onDrivenBack" : "robot.idea.onDriven", { mm: amount(Math.abs(best.ahead), "mm") }), { ...robot, body: { ...body, ahead: best.ahead } });
      // The steepest whole degree at which what tyres and floor give is a seventh more than it takes.
      const gentle = Array.from({ length: Math.max(0, Math.ceil(steep) - 1) }, (_, k) => Math.ceil(steep) - 1 - k).find((deg) => { const at = climbOf(robot, pull(deg)); return at !== null && at.needs * 1.15 <= at.has; });
      if (gentle) add(0.7, "gentle", msg("robot.idea.gentle", { deg: amount(gentle, "°") }), { ...robot, world: { ...robot.world, things: robot.world.things.map((item) => (item.kind === "ramp" && item.much > gentle ? { ...item, much: gentle } : item)) } });
    }
    const floor = eyes.filter((eye) => eye.sees === "floor");
    const eye = (which: Eye[], change: (item: Eye) => Partial<Eye>) => ({ ...robot, eyes: eyes.map((item) => (which.includes(item) ? { ...item, ...change(item) } : item)) });
    if (job.kind === "line" && floor.length > 1) {
      add(0.2, "close", msg("robot.idea.eyesClose"), eye(floor, (item) => ({ y: Math.round(item.y * 0.6) })));
      add(0.2, "apart", msg("robot.idea.eyesApart"), eye(floor, (item) => ({ y: Math.round(item.y * 1.6) })));
      add(0.6, "back", msg("robot.idea.eyesBack"), eye(floor, (item) => ({ x: Math.round(item.x * 0.6) })));
    }
    const pair = ["floor", "light", "ahead"].map((sees) => eyes.filter((item) => item.sees === sees)).find((some) => some.length > 1) ?? [];
    if (pair.length === 2 && !wrong) add(0.1, "swap", msg("robot.idea.swap"), eye(pair, (item) => { const other = pair[0] === item ? pair[1] : pair[0]; return { x: other.x, y: other.y, turn: other.turn }; }));
    if (job.kind === "roam") for (const item of eyes) if (item.sees === "ahead" && Math.abs(item.turn) > 5) add(0.5, `look:${item.part}`, msg("robot.idea.look", { part: part(item.part) }), eye([item], () => ({ turn: 0 })));
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 8).map(({ id, text, robot: next }) => ({ id, text, robot: next }));
}
