import { amount, msg, type Msg } from "../circuit/types";
import { MAX, emptyWheel } from "./doc";
import { isServo } from "./parts";
import { flatOnes, freshOnes, outOfReach } from "./report";
import type { Eye, Report, Robot, Wheel } from "./types";

export interface Idea { id: string; text: Msg; robot: Robot }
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
  const more = Math.min(60, Math.ceil(job.seconds * 2));
  if (more > job.seconds && ["near", "some", "slow"].some((end) => key.endsWith(end))) add(has("stuck") ? 3 : 1, "time", msg("robot.idea.time", { t: amount(more, "s") }), { ...robot, job: { ...job, seconds: more } });

  if (flatOnes(robot).length) add(key.endsWith("battery") ? -1 : 0.4, "fresh", msg("robot.idea.fresh"), freshOnes(robot));

  if (robot.kind === "arm") {
    const joint = (k: number, change: Partial<Robot["joints"][number]>) => ({ ...robot, joints: joints.map((item, n) => (n === k ? { ...item, ...change } : item)) });
    const weak = key.endsWith("weak") || has("load");
    if (robot.load > 1) add(weak ? 0 : 3, "load", msg("robot.idea.load", { g: amount(tidy(robot.load / 2), "g") }), { ...robot, load: tidy(robot.load / 2) });
    const out = outOfReach(robot);
    const [far, close] = [Math.max(0, ...out.filter(({ why }) => why === "reach").map(({ way }) => way * 1000)), Math.min(Infinity, ...out.filter(({ why }) => why === "reachNear").map(({ way }) => way * 1000))];
    const whole = joints.reduce((sum, item) => sum + item.long, 0);
    joints.forEach((item, k) => {
      const motor = circuit.parts.find((other) => other.id === item.motor);
      if (!motor) return;
      // The same way round from another middle, for places its ends keep it from.
      const turned = out.some(({ why }) => why === "reachTurn") ? [45, -45, 90, -90].map((by) => ({ low: item.low + by, high: item.high + by, rest: item.rest + by })).find(({ low, high, rest }) => low >= -180 && high <= 180 && !outOfReach(joint(k, { low, high, rest })).length) : undefined;
      if (turned) add(-1, `mount:${item.id}`, msg("robot.idea.mount", { part: part(motor.id), from: amount(item.rest, "°"), to: amount(turned.rest, "°") }), joint(k, turned));
      add(2, `flip:${item.id}`, msg("robot.idea.flipJoint", { part: part(motor.id) }), joint(k, { flip: !item.flip }));
      if (!isServo(motor, circuit)) add(weak ? 0 : 3, `gear:${item.id}`, msg("robot.idea.gearJoint", { part: part(motor.id), n: tidy(item.gear * 3) }), joint(k, { gear: tidy(item.gear * 3) }));
      // A little more than the way there, so that it does not have to stand quite straight.
      const long = far ? Math.ceil((item.long + far * 1.05 - whole) / 5) * 5 : close < Infinity && item.long === Math.max(...joints.map((other) => other.long)) ? Math.floor((whole - item.long + close * 0.9) / 5) * 5 : 0;
      if (long >= 5 && long !== item.long) add(-1, `reach:${item.id}`, msg(long > item.long ? "robot.idea.long" : "robot.idea.short", { part: part(motor.id), mm: amount(long, "mm") }), joint(k, { long, grams: tidy((item.grams * long) / Math.max(1, item.long)) }));
      add(weak ? 1 : 4, `short:${item.id}`, msg("robot.idea.short", { part: part(motor.id), mm: amount(tidy(item.long * 0.7), "mm") }), joint(k, { long: tidy(item.long * 0.7), grams: tidy(item.grams * 0.7) }));
    });
  } else {
    const wheel = (change: (item: Wheel) => Partial<Wheel>) => ({ ...robot, wheels: wheels.map((item) => (item.motor ? { ...item, ...change(item) } : item)) });
    const driven = wheels.filter((item) => item.motor);
    const wrong = key.endsWith("spins") || key.endsWith("back") || key.endsWith("backTold") || key.endsWith("against");
    const [heavy, tips, slips] = [key.endsWith("heavy") || key.endsWith("crawl"), key.endsWith("tips") || key.endsWith("falls"), has("slips")];
    if (driven.length) add(key.endsWith("back") || key.endsWith("backTold") ? 0 : 3, "flipAll", msg("robot.idea.flipAll"), wheel((item) => ({ flip: !item.flip })));
    for (const item of driven) add(key.endsWith("spins") || (key.endsWith("against") && report.findings.some((found) => found.id === "against" && found.about === item.motor)) ? 0 : 3.5, `flip:${item.id}`, msg("robot.idea.flip", { part: part(item.motor) }), wheel((other) => (other.id === item.id ? { flip: !item.flip } : {})));
    const size = driven[0]?.size ?? 65;
    // Each wheel keeps its own size and gears, so with different ones only the change can be told.
    const alike = (of: (item: Wheel) => number) => driven.every((item) => of(item) === of(driven[0]));
    const sized = (times: number) => (alike((item) => item.size) ? msg("robot.idea.size", { mm: amount(tidy(size * times), "mm") }) : msg("robot.idea.sizeTimes", { n: times }));
    if (driven.length) {
      add(heavy ? 0 : 2.5, "small", sized(0.6), wheel((item) => ({ size: tidy(item.size * 0.6) })));
      add(key.endsWith("slow") || key.endsWith("near") ? 1.5 : 4, "large", sized(1.5), wheel((item) => ({ size: tidy(item.size * 1.5) })));
      add(heavy ? 0.5 : 4, "gear", alike((item) => item.gear) ? msg("robot.idea.gear", { n: tidy(driven[0].gear * 3) }) : msg("robot.idea.gearTimes", { n: 3 }), wheel((item) => ({ gear: tidy(item.gear * 3) })));
    }
    add(heavy || slips ? 1 : 3.5, "light", msg("robot.idea.light", { g: amount(tidy(body.grams * 0.6), "g") }), { ...robot, body: { ...body, grams: tidy(body.grams * 0.6) } });
    // In the middle of what it stands on, the weight tips over the least.
    const middle = Math.round(wheels.reduce((sum, item) => sum + item.x, 0) / Math.max(1, wheels.length));
    if (Math.abs(middle - body.ahead) > 2) add(tips ? 0 : 4, "ahead", msg("robot.idea.ahead", { mm: amount(middle, "mm") }), { ...robot, body: { ...body, ahead: middle } });
    if (tips) add(0.5, "low", msg("robot.idea.low", { mm: amount(tidy(body.high / 2), "mm") }), { ...robot, body: { ...body, high: tidy(body.high / 2) } });
    if (tips && wheels.length < MAX.wheels) {
      const x = Math.max(...wheels.map((item) => item.x)) > -Math.min(...wheels.map((item) => item.x)) ? -Math.round(body.long / 2) + 10 : Math.round(body.long / 2) - 10;
      add(0, "ball", msg(x > 0 ? "robot.idea.ballFront" : "robot.idea.ballBack"), { ...robot, wheels: [...wheels, emptyWheel({ kind: "ball", x, y: 0, size: 15, grip: 0 })] });
    }
    if (slips) add(0.5, "grip", msg("robot.idea.grip"), wheel((item) => ({ grip: Math.min(1.2, tidy(item.grip * 1.3)) })));
    const floor = eyes.filter((eye) => eye.sees === "floor");
    const eye = (which: Eye[], change: (item: Eye) => Partial<Eye>) => ({ ...robot, eyes: eyes.map((item) => (which.includes(item) ? { ...item, ...change(item) } : item)) });
    if (job.kind === "line" && floor.length > 1) {
      add(0.2, "close", msg("robot.idea.eyesClose"), eye(floor, (item) => ({ y: Math.round(item.y * 0.6) })));
      add(0.2, "apart", msg("robot.idea.eyesApart"), eye(floor, (item) => ({ y: Math.round(item.y * 1.6) })));
      add(0.6, "back", msg("robot.idea.eyesBack"), eye(floor, (item) => ({ x: Math.round(item.x * 0.6) })));
    }
    const pair = eyes.filter((item) => item.sees === "floor" || item.sees === "light");
    if (pair.length === 2 && !wrong) add(0.1, "swap", msg("robot.idea.swap"), eye(pair, (item) => { const other = pair[0] === item ? pair[1] : pair[0]; return { x: other.x, y: other.y, turn: other.turn }; }));
    if (job.kind === "roam") for (const item of eyes) if (item.sees === "ahead" && Math.abs(item.turn) > 5) add(0.5, `look:${item.part}`, msg("robot.idea.look", { part: part(item.part) }), eye([item], () => ({ turn: 0 })));
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 8).map(({ id, text, robot: next }) => ({ id, text, robot: next }));
}
