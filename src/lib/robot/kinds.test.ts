import { describe, expect, it } from "vitest";
import { programs } from "../code/brains";
import { build } from "../code/testing";
import { en } from "../i18n/en";
import { es } from "../i18n/es";
import { check } from "../python/check";
import { partDef } from "../circuit/catalog";
import { ideas } from "./better";
import { oftenOf, realOne } from "./differs";
import { cleanRobot, emptyRobot, emptyThing, withCircuit } from "./doc";
import { EXAMPLES, exampleOf, type ExampleId } from "./examples";
import { pullOf, sharesOf } from "./props";
import { missing, progress, reportOf } from "./report";
import { shapeOf } from "./shape";
import { trip } from "./sim";
import { Stand } from "./stand";
import type { Robot } from "./types";

async function made(id: ExampleId, change: (robot: Robot) => Robot = (now) => now) {
  const robot = change(exampleOf(id, id));
  for (const part of robot.circuit!.parts) if (part.code !== undefined) {
    const out = part.kind === "uno" ? await build(part.code) : check(part.code);
    if (!out.program) throw new Error(JSON.stringify(out.mistakes));
    programs.set(part.code, out.program);
  }
  return robot;
}
const code = (robot: Robot, from: string, to: string): Robot => ({ ...robot, circuit: { ...robot.circuit!, parts: robot.circuit!.parts.map((part) => { if (!part.code) return part; expect(part.code).toContain(from); return { ...part, code: part.code.replace(from, to) }; }) } });
const run = (robot: Robot, seed = 1) => {
  const out = trip(robot, { seed });
  const report = reportOf(robot, out);
  const ideasNow = ideas(robot, report);
  for (const item of [report.headline, ...report.findings.map((one) => one.text), ...report.notes, ...report.numbers.map((one) => one.label), ...ideasNow.map((one) => one.text)]) { expect(en).toHaveProperty([item.key]); expect(es).toHaveProperty([item.key]); }
  return { out, report, key: report.headline.key.replace("robot.fail.", ""), ideas: ideasNow };
};
/** The idea with this name makes it work. */
const helps = (list: ReturnType<typeof ideas>, id: string) => { const idea = list.find((item) => item.id.startsWith(id)); expect(idea, list.map((item) => item.id).join()).toBeDefined(); expect(run(idea!.robot).report.verdict).toBe("pass"); };

describe("propellers", () => {
  // Measured standing still by the University of Illinois: across and pitch in mm, blades, broad, share of push and of power.
  it.each([
    [254, 119.4, 2, true, 0.1374, 0.0577], [228.6, 119.4, 2, true, 0.1199, 0.0483], [254, 177.8, 2, false, 0.1139, 0.0512],
    [127, 95.25, 2, true, 0.1569, 0.0941], [127, 95.25, 3, true, 0.2122, 0.1332], [127, 95.25, 4, true, 0.2466, 0.1644],
  ])("%i × %i mm with %i blades push as measured, within a quarter", (size, pitch, blades, broad, push, power) => {
    const got = sharesOf({ size, pitch, blades, broad });
    expect(Math.abs(got.push / push - 1)).toBeLessThan(0.25);
    expect(Math.abs(got.power / power - 1)).toBeLessThan(0.25);
  });
  it("push four times as hard at twice the speed, less when they climb, and down when they turn the wrong way", () => {
    const prop = emptyRobot("", "drone").props[0];
    const [slow, fast] = [pullOf(prop, 1000), pullOf(prop, 2000)];
    expect(fast.push / slow.push).toBeCloseTo(4, 5);
    expect(pullOf(prop, 1000, 3).push).toBeLessThan(slow.push);
    expect(pullOf(prop, -1000).push).toBeLessThan(0);
    expect(pullOf(prop, 0)).toEqual({ push: 0, holds: 0 });
  });
});

it("no example has anything that would be changed when it is opened", () => {
  for (const id of EXAMPLES) expect(cleanRobot(exampleOf(id, id))).toEqual(expect.objectContaining(Object.fromEntries(Object.entries(exampleOf(id, id)).filter(([key]) => ["body", "job", "item", "hand", "kind"].includes(key)))));
});

it("every wire of every example goes from one pin to another, and every part is set to something it can be", () => {
  for (const id of EXAMPLES) {
    const circuit = exampleOf(id, id).circuit!;
    const pins = new Set(circuit.parts.flatMap((part) => partDef(part.kind, circuit.own)!.pins(part).map((pin) => `${part.id}.${pin.id}`)));
    // A value the parts list does not have would be swapped for another when the robot is opened.
    for (const part of circuit.parts) for (const { key, values } of partDef(part.kind, circuit.own)!.options) if (key in part.options) expect(values, `${id}: ${part.id}.${key}`).toContain(part.options[key]);
    for (const wire of circuit.wires) for (const end of [wire.a, wire.b]) expect(pins, `${id}: ${end}`).toContain(end);
  }
});

describe("a robot on two wheels", () => {
  it("stands each time, though each sensor is off in its own way", async () => {
    const robot = await made("balance");
    for (const seed of [2, 5, 9]) expect(run(robot, seed).report.verdict).toBe("pass");
  }, 120_000);
  it("falls when nothing catches it", async () => {
    const { key, out, report } = run(await made("balance", (now) => code(now, "drive(power, power);", "")));
    expect([key, report.where]).toEqual(["idleCode", "code"]);
    expect(out.tipped).toBeGreaterThan(1);
  }, 60_000);
  it("falls when its wheels run the wrong way, and says so", async () => {
    const got = run(await made("balance", (now) => ({ ...now, wheels: now.wheels.map((wheel) => ({ ...wheel, flip: true })) })));
    expect([got.key, got.report.where]).toEqual(["away", "told"]);
    helps(got.ideas, "flipAll");
  }, 90_000);
  it("falls when the code catches it too weakly", async () => {
    const { key, report } = run(await made("balance", (now) => code(now, "50 * (lean", "4 * (lean")));
    expect([key, report.where]).toEqual(["fell", "code"]);
  }, 60_000);
});

describe("a robot that flies", () => {
  const short = (robot: Robot): Robot => ({ ...robot, job: { ...robot.job, seconds: 3 } });
  it("stays on the floor when it is too heavy", async () => {
    const { key, report, out } = run(await made("drone", (now) => short({ ...now, body: { ...now.body, grams: 140 } })));
    expect([key, report.where]).toEqual(["noLift", "body"]);
    expect(out.lifts).toBeLessThan(1);
  }, 90_000);
  it("whirls when all propellers turn the same way", async () => {
    const got = run(await made("drone", (now) => short({ ...now, props: now.props.map((prop) => ({ ...prop, way: "left" })) })));
    expect([got.key, got.report.where]).toEqual(["ways", "body"]);
    expect(got.ideas[0].id).toBe("ways");
    expect(got.ideas[0].robot.props.map((prop) => prop.way)).toEqual(expect.arrayContaining(["left", "right"]));
  }, 90_000);
  it("turns over when one propeller pushes down, or when the code pushes on the wrong side", async () => {
    const back = run(await made("drone", (now) => short({ ...now, props: now.props.map((prop, k) => ({ ...prop, flip: k === 0 })) })));
    expect([back.key, back.report.where, back.ideas[0].id.split(":")[0]]).toEqual(["propBack", "body", "flip"]);
    const sign = run(await made("drone", (now) => short(code(now, "float n = 1.2 * leanNose + 1.0 * sumNose + 0.25 * noseSpeed", "float n = -1.2 * leanNose - 1.0 * sumNose - 0.25 * noseSpeed"))));
    expect([sign.key, sign.report.where]).toEqual(["flips", "code"]);
  }, 120_000);
});

describe("a robot that walks", () => {
  it("is held down by a body that is too heavy for its servos", async () => {
    const got = run(await made("legs", (now) => ({ ...now, body: { ...now.body, grams: 1500 } })));
    // Round 9: a leg is judged by the sheet of its servo, as an arm is, so the headline now gives what the servo is asked for and what it has.
    // It used to be "weakLeg", which named the servo without the numbers. The cause is the body as before.
    expect([got.key, got.report.where]).toEqual(["legSheet", "body"]);
    helps(got.ideas, "light");
  }, 120_000);
  it("gets up a low step", async () => {
    const robot = await made("legs", (now) => ({ ...now, world: { ...now.world, things: [emptyThing("step", { x: 1, y: 1, long: 0.8, wide: 1.5, much: 4 })] }, job: { ...now.job, seconds: 12 } }));
    const { out } = run(robot);
    expect(Math.max(...out.frames.map((frame) => frame.at[0]))).toBeGreaterThan(0.65);
    expect(out.tipped).toBeNull();
  }, 120_000);
});

describe("an arm that carries something", () => {
  it("drops what is too heavy and too smooth for its fingers", async () => {
    const got = run(await made("grip", (now) => ({ ...now, item: { ...now.item, grams: 150 }, hand: { ...now.hand!, grip: 0.15 } })));
    expect([got.key, got.report.where]).toEqual(["weakGrip", "body"]);
    helps(got.ideas, "item");
  }, 90_000);
  it("crushes what breaks easily", async () => {
    const { key, report } = run(await made("grip", (now) => ({ ...now, item: { ...now.item, breaks: 2 } })));
    expect([key, report.where]).toEqual(["crushed", "code"]);
  }, 60_000);
  it("misses what is somewhere else, and does not get its fingers round something wide", async () => {
    expect(run(await made("grip", (now) => code(now, "go(60, 0)", "go(80, 0)"))).key).toBe("missed");
    const wide = run(await made("grip", (now) => ({ ...now, item: { ...now.item, wide: 60 } })));
    expect(wide.key).toBe("wide");
    helps(wide.ideas, "open");
  }, 120_000);
  it("needs a gripper and two places", () => {
    const robot = exampleOf("grip", "x");
    expect(missing({ ...robot, hand: null })).toBe("hand");
    expect(missing({ ...robot, job: { ...robot.job, spots: robot.job.spots.slice(1) } })).toBe("twoSpots");
  });
});

it("wheels without rollers cannot go sideways", async () => {
  const got = run(await made("sideways", (now) => ({ ...now, wheels: now.wheels.map((wheel) => ({ ...wheel, rollers: "none" })) })));
  expect(got.report.verdict).toBe("fail");
}, 90_000);

it("does not count as flying on the floor, nor as standing while somebody holds it", async () => {
  // Asked to stay so low that lying on the floor is near enough, it still has to have flown.
  const drone = await made("drone");
  const low = { ...drone, job: { ...drone.job, high: 0.05 } };
  const flown = trip({ ...low, job: { ...low.job, seconds: 1 } });
  const lay = reportOf(low, { ...flown, t: 6, tipped: null, stay: { off: 0, low: 0, high: 0 } });
  expect([lay.verdict, lay.headline.key]).toEqual(["fail", "robot.fail.noLift"]);
  const balance = exampleOf("balance", "x");
  expect(missing(balance)).toBeNull();
  expect(missing({ ...balance, job: { ...balance.job, seconds: 5, held: 5 } })).toBe("held");
}, 60_000);

it("one that stood longer was closer than one that fell at once", async () => {
  const robot = await made("balance");
  const out = trip({ ...robot, job: { ...robot.job, seconds: 1.5 } });
  expect(progress(robot, { ...out, tipped: 3 })).toBeGreaterThan(progress(robot, { ...out, tipped: 2 }));
}, 60_000);

it("draws a robot where it is worked out to be", () => {
  const legs = exampleOf("legs", "x");
  const stand = new Stand(legs, new Map());
  for (let k = 0; k < 30; k += 1) stand.step(1e-3);
  const shape = shapeOf(legs, { t: 0, at: [stand.x, stand.y, (stand.turn * 180) / Math.PI], up: stand.up, turns: stand.turns(), eyes: [], watts: 0, line: 0 });
  // The feet of the picture are on the floor, as those that were worked out are.
  for (const leg of shape.legs) expect(Math.abs(leg.at(-1)![2])).toBeLessThan(0.004);
  // Its last piece ends as far from its knee as it is long.
  const [knee, foot] = shape.legs[0].slice(-2);
  expect(Math.hypot(...foot.map((n, k) => n - knee[k]))).toBeCloseTo(0.08, 6);
});

it("tries it as real ones differ: one that watches where it goes still gets there, one that only counts seconds does not", async () => {
  const again = async (id: ExampleId, k: number) => { const robot = await made(id); const real = realOne(robot, k); expect(realOne(robot, k)).toEqual(real); return reportOf(real, trip(real, { seed: k + 1 })); };
  const light = [await again("light", 1), await again("light", 2)];
  const ramp = [await again("ramp", 1), await again("ramp", 2)];
  const often = oftenOf([...light, ...ramp], 1);
  expect([often.good, often.all, often.left]).toEqual([2, 4, 1]);
  expect(often.whys).toEqual([{ why: ramp[0].headline, count: 2 }]);
  const time = often.spread.find((item) => item.label.key === "robot.number.time")!;
  expect(time.high.n).toBeGreaterThan(time.low.n);
}, 120_000);

it("a circuit fills whatever the robot is made of", () => {
  const from = exampleOf("legs", "x").circuit;
  expect(withCircuit(emptyRobot("x", "legs"), from).legs.flatMap((leg) => leg.joints).every((joint) => joint.motor)).toBe(true);
  expect(withCircuit(emptyRobot("x", "drone"), exampleOf("drone", "x").circuit).props.map((prop) => prop.motor)).toEqual(["m0", "m1", "m2", "m3"]);
});
