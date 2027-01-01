import { describe, expect, it } from "vitest";
import { programs } from "../code/brains";
import { build } from "../code/testing";
import { wire } from "../circuit/doc";
import { check } from "../python/check";
import { ideas, rewires } from "./better";
import { exampleOf } from "./examples";
import { ranOf, reportOf } from "./report";
import { trip } from "./sim";
import type { Robot } from "./types";

/** Round 10 of the review (R10-1 in docs/BUGS.md): on a slope that is too steep for its tyres no motor helps, so the motors are not what is named. */
async function tracks(deg: number, grams: number, grip?: number) {
  const from = exampleOf("tracks", "tracks");
  const robot: Robot = { ...from, body: { ...from.body, grams }, wheels: from.wheels.map((wheel) => (grip ? { ...wheel, grip } : wheel)), world: { ...from.world, things: from.world.things.map((thing) => ({ ...thing, much: deg })) } };
  for (const part of robot.circuit!.parts) if (part.code !== undefined && !programs.has(part.code)) programs.set(part.code, (part.kind === "uno" ? await build(part.code) : check(part.code)).program!);
  return { robot, report: reportOf(robot, trip(robot, { seed: 1 })) };
}

describe("R10-1: a slope that is too steep for the tyres is not blamed on the motors", { timeout: 170_000 }, () => {
  it.each([[35, 600], [30, 600], [35, 300]])("tracks on sand, %s degrees, %s g", async (deg, grams) => {
    const { robot, report } = await tracks(deg, grams);
    // All its wheels are driven, so to hold it there takes a grip of the tangent of the slope. The tyres have 0.9 and the floor leaves less of it.
    const sum = report.headline.vars as { needs: number; has: number };
    expect(report.headline.key).toBe("robot.fail.noClimb");
    expect(sum.needs).toBeCloseTo(Math.tan((deg * Math.PI) / 180), 2);
    expect(sum.has).toBeLessThan(robot.wheels[0].grip);
    expect(sum.needs).toBeGreaterThan(sum.has);
    expect(report.where).toBe("body");
  });
  it("with tyres that hold there it is the motors", async () => {
    const { report } = await tracks(35, 600, 1.5);
    expect(["robot.fail.crawl", "robot.fail.loaded", "robot.fail.heavy"]).toContain(report.headline.key);
  });
});

const swapped = (robot: Robot, x: string, y: string): Robot => { const other = (ref: string) => (ref === x ? y : ref === y ? x : ref); return { ...robot, circuit: { ...robot.circuit!, wires: robot.circuit!.wires.map((wire) => ({ ...wire, a: other(wire.a), b: other(wire.b) })) } }; };
const tried = async (robot: Robot) => {
  for (const part of robot.circuit!.parts) if (part.code !== undefined && !programs.has(part.code)) programs.set(part.code, (part.kind === "uno" ? await build(part.code) : check(part.code)).program!);
  const report = ranOf(robot, trip(robot, { seed: 1 }), (other) => trip(other, { seed: 1 })).report;
  return { report, works: (id: RegExp) => ideas(robot, report).filter((idea) => id.test(idea.id) && reportOf(idea.robot, trip(idea.robot, { seed: 1 })).verdict === "pass") };
};
describe("R10-2: two wires changed round are found, and the code is not what is left to blame", { timeout: 170_000 }, () => {
  it.each(["arm", "grip"] as const)("two servos of the %s on each other's pins", async (id) => {
    const { report, works } = await tried(swapped(exampleOf(id, "x"), "s1.signal", "s2.signal"));
    expect(report.verdict).toBe("fail");
    const [idea] = works(/^mix:s1:s2$/);
    expect(idea.text).toMatchObject({ key: "robot.idea.mix", vars: { a: { part: "s1" }, b: { part: "s2" } } });
    expect(rewires(idea)).toBe(true);
  });
  it.each(["l", "r", "a", "z"])("motor %s of four roller wheels joined the other way round", async (motor) => {
    const { report, works } = await tried(swapped(exampleOf("sideways", "x"), `${motor}.1`, `${motor}.2`));
    expect(report.verdict).toBe("fail");
    const good = works(/^flip:/);
    expect(good.map((idea) => idea.text.vars)).toEqual([{ part: { part: motor } }]);
    expect(good.every(rewires)).toBe(true);
  });
  it("two sensors that look ahead", async () => {
    const { works } = await tried(swapped(exampleOf("walls", "x"), "p.a0", "p.a1"));
    expect(works(/^swap$/).map(rewires)).toEqual([true]);
  });
});

it("a balancing robot that is too heavy for its motors is not blamed on its code (R9-6)", { timeout: 60_000 }, async () => {
  const from = exampleOf("balance", "x");
  const { report } = await tried({ ...from, body: { ...from.body, grams: 7000 } });
  expect([report.verdict, report.where]).toEqual(["fail", "body"]);
});

describe("Z15-9: a servo is not turned round by its wires", { timeout: 170_000 }, () => {
  it("one joint of the arm that turns the wrong way is mounted turned over, which is no matter of wires", async () => {
    const from = exampleOf("arm", "x");
    const { motor } = from.joints[0];
    const { report, works } = await tried({ ...from, joints: from.joints.map((item, k) => (k ? item : { ...item, flip: !item.flip })) });
    expect(report.verdict).toBe("fail");
    const [idea] = works(/^turnOver:/);
    expect(idea.text).toMatchObject({ key: "robot.idea.turnOver", vars: { part: { part: motor } } });
    expect(rewires(idea)).toBe(false);
  });
  it.each(["legs", "grip"] as const)("no idea for the %s says to join a servo the other way round", async (id) => {
    const from = exampleOf(id, "x");
    const robot: Robot = { ...from, legs: from.legs.map((leg) => ({ ...leg, joints: leg.joints.map((item) => ({ ...item, flip: !item.flip })) })), joints: from.joints.map((item) => ({ ...item, flip: !item.flip })), hand: from.hand && { ...from.hand, flip: !from.hand.flip } };
    const { report } = await tried(robot);
    expect(report.verdict).toBe("fail");
    const all = ideas(robot, report).map((idea) => idea.id);
    expect(all.filter((name) => /^flip/.test(name))).toEqual([]);
    expect(all.some((name) => /^(turnOver:|over)/.test(name)), all.join()).toBe(true);
  });
});

it("four wheels whose battery is taken out: it is not the code that turns no motor on", { timeout: 60_000 }, async () => {
  const from = exampleOf("sideways", "x");
  const gone = new Set(from.circuit!.parts.filter((part) => ["aa", "nine", "lithium", "bench"].includes(part.kind)).map((part) => part.id));
  expect(gone.size).toBeGreaterThan(0);
  const { report } = await tried({ ...from, circuit: { ...from.circuit!, parts: from.circuit!.parts.filter((part) => !gone.has(part.id)), wires: from.circuit!.wires.filter((wire) => ![wire.a, wire.b].some((end) => gone.has(end.split(".")[0]))) } });
  expect([report.headline.key, report.where]).toEqual(["robot.fail.idle", "circuit"]);
});

describe("a motor that was left off its wheel", { timeout: 170_000 }, () => {
  it.each(["ramp", "sideways"] as const)("%s: it is named, and joining it is what helps", async (id) => {
    const from = exampleOf(id, "x");
    const { report, works } = await tried({ ...from, wheels: from.wheels.map((wheel, k) => (k ? wheel : { ...wheel, motor: "" })) });
    expect([report.verdict, report.headline.key, report.where]).toEqual(["fail", "robot.fail.unjoined", "body"]);
    expect(report.headline.vars).toEqual({ part: { part: from.wheels[0].motor } });
    expect(works(/^take$/).map(({ robot }) => robot.wheels[0].motor)).toEqual([from.wheels[0].motor]);
  });
  it.each(["drive(-100, -100)", "drive(0, 0)"])("Z16-7: a fan beside a wheel without a motor does not take the blame for %s", async (told) => {
    const from = exampleOf("ramp", "x");
    const main = from.circuit!;
    const pack = main.parts.find((part) => ["aa", "nine", "lithium"].includes(part.kind))!;
    const made = wire("x", { fan: ["motor"] }, []).parts[0];
    const code = main.parts.find((part) => part.code)!;
    const loop = code.code!.replace(/^(\s+)drive\(.*\)$/gm, `$1${told}`);
    expect(loop).not.toBe(code.code);
    const circuit = { ...main, parts: [...main.parts.map((part) => (part === code ? { ...part, code: loop } : part)), made], wires: [...main.wires, { ...main.wires[0], id: "fan1", a: `${made.id}.1`, b: `${pack.id}.plus` }, { ...main.wires[0], id: "fan2", a: `${made.id}.2`, b: `${pack.id}.minus` }] };
    const { report } = await tried({ ...from, circuit, wheels: [...from.wheels, { ...from.wheels[0], id: "free", motor: "", x: from.wheels[0].x - 60 }] });
    expect(report.verdict).toBe("fail");
    expect(report.headline.key).not.toBe("robot.fail.unjoined");
  });
  it("one motor for both tracks is told of once", async () => {
    const from = exampleOf("tracks", "x");
    const { report } = await tried({ ...from, wheels: from.wheels.map((wheel) => ({ ...wheel, motor: from.wheels[0].motor })) });
    const ids = report.findings.map((item) => `${item.level} ${item.id}`);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((name) => name.includes("unjoined"))).toEqual([]);
  });
});
