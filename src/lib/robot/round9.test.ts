import { describe, expect, it } from "vitest";
import { programs } from "../code/brains";
import { build } from "../code/testing";
import { check } from "../python/check";
import { ideas } from "./better";
import { exampleOf, type ExampleId } from "./examples";
import { worthFirst, type Tried } from "./live";
import { pullOf } from "./props";
import { reportOf } from "./report";
import { trip } from "./sim";
import type { Report, Robot } from "./types";

/**
 * Round 9 of the review: who gets the blame. The reviewer's sums on paper are the expected numbers here, made again in this file from the numbers of the
 * robot alone, not with the code that the report uses, so that the two can disagree.
 *
 * The rule: when a body is asked for more than it has (a force, a grip, a push, a heat, a balance), that leads and the body or the part is where to look.
 * The program is only named where the same robot does its job with a mended program.
 */
async function made(id: ExampleId, change: (robot: Robot) => Robot = (now) => now) {
  const robot = change(exampleOf(id, id));
  for (const part of robot.circuit!.parts) if (part.code !== undefined && !programs.has(part.code)) {
    const out = part.kind === "uno" ? await build(part.code) : check(part.code);
    if (!out.program) throw new Error(JSON.stringify(out.mistakes));
    programs.set(part.code, out.program);
  }
  return robot;
}
const run = (robot: Robot) => { const out = trip(robot, { seed: 1 }); return { out, report: reportOf(robot, out) }; };
const key = (report: Report) => report.headline.key.replace("robot.fail.", "");
const find = (report: Report, id: string) => report.findings.find((item) => item.id === id || item.id.startsWith(`${id}:`));
/** Every idea that is offered is tried: what each one gives. */
const tried = (robot: Robot, report: Report) => ideas(robot, report).map((idea) => ({ id: idea.id.split(":")[0], idea, after: reportOf(idea.robot, trip(idea.robot, { seed: 1 })) }));
const code = (robot: Robot, from: string, to: string): Robot => ({ ...robot, circuit: { ...robot.circuit!, parts: robot.circuit!.parts.map((part) => { if (!part.code) return part; expect(part.code).toContain(from); return { ...part, code: part.code.replace(from, to) }; }) } });
const grams = (g: number) => (robot: Robot): Robot => ({ ...robot, body: { ...robot.body, grams: g } });
const DEG = Math.PI / 180;
const G = 9.81;
/** What a 9 g servo gives by its sheet: 1.8 kgf·cm. */
const SERVO = 0.176;

// ---- The sums on paper ----

/** A leg that is one of `feet` which carry the robot: its share of the weight times how far its foot stands out from the joint that lifts it, in N·m. */
function legSum(robot: Robot, feet: number) {
  const carried = (robot.body.grams + robot.legs.reduce((sum, leg) => sum + leg.joints.reduce((of, joint) => of + joint.grams, 0), 0)) / 1000;
  const lift = robot.legs[0].joints.find((joint) => joint.way === "lift")!;
  return ((carried * G) / feet) * (lift.long / 1000) * Math.cos(lift.rest * DEG);
}
/** The squeeze each finger needs so that the thing hangs still, and what the servo gives each finger by its sheet, in newtons. */
function gripSum({ hand, item }: Robot) {
  return { needs: ((item.grams / 1000) * G) / (2 * hand!.grip), has: (SERVO * Math.abs(hand!.gear) * hand!.way * DEG) / (hand!.open / 1000) };
}
/** Nose up a slope: the share of the weight on the driven wheels, the grip they need to hold it, and what tyres and floor give. A share of 1 or more means it tips over backwards. */
function slopeSum(robot: Robot, deg: number, floorGrip: number) {
  const driven = robot.wheels.filter((wheel) => wheel.motor);
  const other = robot.wheels.find((wheel) => !wheel.motor)!;
  // The weight acts where a plumb line from its middle meets the floor: behind the middle by its height times the slope.
  const at = robot.body.ahead - robot.body.high * Math.tan(deg * DEG);
  const share = (other.x - at) / (other.x - driven[0].x);
  return { share, needs: Math.tan(deg * DEG) / share, has: driven[0].grip * floorGrip, tips: share >= 1 };
}
/** What each of two wheel motors has to give to hold it on a slope, in N·m: half the pull of the slope at the rim of its wheel. */
const wheelSum = (robot: Robot, deg: number) => ((robot.body.grams / 1000) * G * Math.sin(deg * DEG) * (robot.wheels.find((wheel) => wheel.motor)!.size / 2000)) / robot.wheels.filter((wheel) => wheel.motor).length;
/** The most all propellers push by the sheet of their motor, in grams: where the straight line of the motor from stall to free speed meets what the propeller takes. */
function pushSum(robot: Robot) {
  const motor = robot.circuit!.parts.find((part) => part.id === robot.props[0].motor)!;
  const own = robot.circuit!.own.find((item) => `own:${item.id}` === motor.kind)!;
  const { maxVolts, ohms, each } = own.numbers;
  const [stall, free] = [(maxVolts / ohms) * each, maxVolts / each];
  let newtons = 0;
  for (const prop of robot.props) {
    let [slow, fast] = [0, free];
    for (let k = 0; k < 60; k += 1) { const mid = (slow + fast) / 2; if (stall * (1 - mid / free) > pullOf(prop, mid).holds) slow = mid; else fast = mid; }
    newtons += pullOf(prop, slow).push;
  }
  return (newtons / G) * 1000;
}

describe("R9-1: legs are judged by the sheet of their servos, as arms are", () => {
  it("a body of 700 g asks more of the lifting servos than they have, and that is a fail in the body", async () => {
    const robot = await made("legs", grams(700));
    // On paper: 848 g on two feet at a time, each foot 80 mm × cos 55° = 45.9 mm out from its joint: 191 mN·m, and the sheet gives 176.
    expect(legSum(robot, 2)).toBeCloseTo(0.191, 3);
    expect(legSum(robot, 2)).toBeGreaterThan(SERVO);
    const { report } = run(robot);
    expect([report.verdict, report.where, key(report)]).toEqual(["fail", "body", "legSheet"]);
    const loads = report.findings.filter((item) => item.id.startsWith("load:"));
    const over = loads.filter((item) => item.level === "fail");
    // The reviewer measured 198 to 208 mN·m on four servos. Each is told as a fail with both numbers, and none as a mere warning.
    expect(over).toHaveLength(4);
    for (const item of over) { expect(item.used!).toBeGreaterThan(198 / 176 - 0.01); expect(item.used!).toBeLessThan(208 / 176 + 0.01); expect(item.text.key).toBe("robot.find.loadOver"); }
    expect(loads.filter((item) => item.level === "warn" && item.used! > 1)).toHaveLength(0);
    expect(report.headline.vars).toMatchObject({ max: { n: 0.176 } });
    // What is offered first is tried, and it works: so light that a leg in the trot asks half of what its servo has.
    const all = tried(robot, report);
    expect(all[0].id).toBe("light");
    expect(all[0].after.verdict).toBe("pass");
    expect(legSum(all[0].idea.robot, 2)).toBeLessThanOrEqual(SERVO / 2 + 0.001);
  }, 300_000);
  it("the example of 250 g still walks, with its servos at about four fifths", async () => {
    const robot = await made("legs");
    expect(legSum(robot, 2)).toBeCloseTo(0.0896, 3);
    const { report } = run(robot);
    expect(report.verdict).toBe("pass");
    expect(report.findings.filter((item) => item.id.startsWith("load:") && item.level === "fail")).toHaveLength(0);
  }, 120_000);
  it("a body that even three feet cannot carry fails on paper, before any step", async () => {
    const robot = await made("legs", grams(1200));
    // 1348 g on three feet: 202 mN·m on each lifting servo.
    expect(legSum(robot, 3)).toBeCloseTo(0.202, 3);
    const { report } = run({ ...robot, job: { ...robot.job, seconds: 2 } });
    expect([report.verdict, report.where]).toEqual(["fail", "body"]);
    // The four servos that lift are each asked for at least that. Those that turn a leg hold none of the weight on paper.
    const lifts = robot.legs.flatMap((leg) => leg.joints.filter((joint) => joint.way === "lift").map((joint) => `load:${joint.id}`));
    expect(lifts).toHaveLength(4);
    for (const id of lifts) { const item = report.findings.find((one) => one.id === id)!; expect(item.level).toBe("fail"); expect(item.used!).toBeGreaterThanOrEqual(legSum(robot, 3) / SERVO - 0.001); }
  }, 120_000);
});

describe("R9-2: a flying robot with too little push to spare", () => {
  it("at 95 g the body is what to mend, with the numbers, and the hot motors are a failure of their own", async () => {
    const robot = await made("drone", grams(95));
    // By the sheets: 135 g of push at most. 1.5 times its weight is 142.5 g.
    expect(pushSum(robot)).toBeGreaterThan(130);
    expect(pushSum(robot)).toBeLessThan(1.5 * 95);
    const { out, report } = run(robot);
    // The reviewer: "Its propellers pushed with up to 98.1 g. It weighs 95 g", 3 % above its weight.
    expect(out.lifts * 95).toBeGreaterThan(97);
    expect(out.lifts * 95).toBeLessThan(99.5);
    expect([report.verdict, report.where, key(report)]).toEqual(["fail", "body", "weakPush"]);
    // For half a second the program asked for all that the battery gives, and that is when it pushed so little.
    expect(out.full.t).toBeGreaterThan(0.2);
    expect(report.headline.vars).toMatchObject({ weight: { n: 95 }, goal: { n: 142.5 } });
    expect(find(report, "spare")).toMatchObject({ level: "fail" });
    expect(find(report, "spare")!.text.vars).toMatchObject({ times: 1.5, goal: { n: 142.5 } });
    expect(find(report, "push")!.level).toBe("fail");
    const hot = report.findings.filter((item) => item.id.startsWith("hot:"));
    expect(hot).toHaveLength(4);
    for (const item of hot) expect(item.level).toBe("fail");
    // Lighter is offered first, sized from the sheets to twice its weight in push, and it flies.
    const all = tried(robot, report);
    expect(all[0].id).toBe("light");
    expect(all[0].idea.robot.body.grams).toBeLessThanOrEqual(pushSum(robot) / 2 + 0.5);
    expect(all[0].after.verdict).toBe("pass");
    for (const one of all) if (one.after.verdict !== "pass") expect(one.after.where).not.toBe("code");
  }, 600_000);
});

describe("R9-3: a slope its tyres cannot hold on", () => {
  const wet = (deg: number) => (robot: Robot): Robot => ({ ...robot, world: { ...robot.world, floor: "wet", things: robot.world.things.map((thing) => ({ ...thing, much: deg })) } });
  it("25° on a wet floor: the slip is told before what it ran into, with the sum", async () => {
    const robot = await made("ramp", wet(25));
    // On paper: 78 % of the weight on the driven wheels, 0.9 × 0.45 = 0.405 of grip against the 0.59 it takes.
    const sum = slopeSum(robot, 25, 0.45);
    expect(sum.share).toBeCloseTo(0.785, 2);
    expect(sum.needs).toBeCloseTo(0.594, 2);
    expect(sum.has).toBeCloseTo(0.405, 3);
    const { out, report } = run(robot);
    expect(out.hits.length).toBeGreaterThan(0);
    expect([report.verdict, report.where, key(report)]).toEqual(["fail", "body", "noClimb"]);
    expect(find(report, "climb")).toMatchObject({ level: "fail" });
    expect(find(report, "climb")!.used!).toBeCloseTo(sum.needs / sum.has, 1);
    expect(report.headline.vars).toMatchObject({ has: 0.405 });
    expect(Number(report.headline.vars!.needs)).toBeCloseTo(sum.needs, 2);
    expect(find(report, "slips")!.level).toBe("fail");
    // Every idea is tried. Tyres would need 0.594 / 0.45 = 1.32 and none grips more than 1.2, so that fails, and still it is not the code.
    const all = tried(robot, report);
    const grip = all.find((one) => one.id === "grip")!;
    expect(grip.after.verdict).toBe("fail");
    expect(grip.after.where).toBe("body");
    for (const one of all) if (one.after.verdict !== "pass") expect(one.after.where).not.toBe("code");
    // A gentler slope works, and it is one the sum allows with a seventh to spare.
    const gentle = all.find((one) => one.id === "gentle")!;
    expect(gentle.after.verdict).toBe("pass");
    const now = gentle.idea.robot.world.things.find((thing) => thing.kind === "ramp")!.much;
    expect(now).toBeLessThan(25);
    const after = slopeSum(robot, now, 0.45);
    expect(after.needs * 1.15).toBeLessThanOrEqual(after.has);
  }, 300_000);
  it("12° on the same wet floor is within what the tyres hold, and it gets there", async () => {
    const robot = await made("ramp", wet(12));
    const sum = slopeSum(robot, 12, 0.45);
    expect(sum.needs).toBeLessThan(sum.has);
    const { report } = run(robot);
    expect(find(report, "climb")).toBeUndefined();
    expect(report.verdict).toBe("pass");
  }, 120_000);
});

describe("R9-4: fingers that cannot hold what they carry", () => {
  it("smooth fingers of 0.05: the gripper is named with both numbers, and pads come first and work", async () => {
    const robot = await made("grip", (now) => ({ ...now, hand: { ...now.hand!, grip: 0.05 } }));
    // On paper: 40 g hanging still needs 0.04 × 9.81 / (2 × 0.05) = 3.92 N on each finger. The sheet of the servo gives 0.176 N·m × 60° / 50 mm = 3.69 N.
    const sum = gripSum(robot);
    expect(sum.needs).toBeCloseTo(3.924, 2);
    expect(sum.has).toBeCloseTo(3.686, 2);
    const { report } = run(robot);
    expect([report.verdict, report.where, key(report)]).toEqual(["fail", "body", "weakGrip"]);
    const grasp = find(report, "grasp")!;
    expect(grasp.level).toBe("fail");
    // The reviewer: 5.06 N while it moves.
    expect(grasp.used!).toBeGreaterThanOrEqual(sum.needs / sum.has - 0.001);
    expect(grasp.used! * sum.has).toBeCloseTo(5.06, 1);
    expect(report.headline.vars).toMatchObject({ needs: { u: "N" }, max: { u: "N" } });
    expect((report.headline.vars!.max as { n: number }).n).toBeCloseTo(sum.has, 2);
    const all = tried(robot, report);
    expect(all[0].id).toBe("pads");
    expect(all[0].after.verdict).toBe("pass");
    expect(all[1].id).toBe("item");
    expect(all[1].after.verdict).toBe("pass");
    // On the page both work, and they are shown in the order in which they were thought of, whichever was done trying first.
    const shown = [{ ...all[1].idea, works: true, gain: 1, order: 1 }, { ...all[3].idea, works: false, gain: 0.4, order: 3 }, { ...all[2].idea, works: false, gain: 0.6, order: 2 }, { ...all[0].idea, works: true, gain: 0.9, order: 0 }] satisfies Tried[];
    expect(shown.sort(worthFirst).map((one) => one.id.split(":")[0])).toEqual(["pads", "item", all[2].id, all[3].id]);
    for (const one of all) if (one.after.verdict !== "pass") expect(one.after.where).not.toBe("code");
  }, 300_000);
  it("the example, with fingers of 0.5, carries it", async () => {
    const robot = await made("grip");
    expect(gripSum(robot).needs).toBeCloseTo(0.392, 3);
    const { report } = run(robot);
    expect(report.verdict).toBe("pass");
    expect(find(report, "grasp")).toBeUndefined();
  }, 120_000);
});

describe("R9-5: wheels with slanted rollers, and plain wheels told to go sideways", () => {
  it("one wheel slanted the other way is found and named, and turning it round works", async () => {
    const robot = await made("sideways", (now) => ({ ...now, wheels: now.wheels.map((wheel, k) => (k === 0 ? { ...wheel, rollers: "left" as const } : wheel)) }));
    // The pattern: seen from above the rollers make an X. With x ahead and y to the left that is "right" where x × y > 0 and "left" elsewhere.
    const wrong = robot.wheels.filter((wheel) => wheel.rollers !== (wheel.x * wheel.y > 0 ? "right" : "left"));
    expect(wrong.map((wheel) => wheel.motor)).toEqual(["l"]);
    const { report } = run(robot);
    expect([report.verdict, report.where, key(report)]).toEqual(["fail", "body", "rollers"]);
    expect(find(report, "rollers")).toMatchObject({ level: "fail", about: "l", id: `rollers:${robot.wheels[0].id}` });
    // It got to two of its three places. That is not "done after": the number is named for what it is.
    expect(report.numbers.map((item) => item.label.key)).toContain("robot.number.lastAt");
    expect(report.numbers.map((item) => item.label.key)).not.toContain("robot.number.time");
    const all = tried(robot, report);
    expect(all[0].id).toBe("rollers");
    expect(all[0].idea.robot.wheels.map((wheel) => wheel.rollers)).toEqual(["right", "left", "left", "right"]);
    expect(all[0].after.verdict).toBe("pass");
    expect(all[0].after.numbers.map((item) => item.label.key)).toContain("robot.number.time");
  }, 300_000);
  it("plain wheels cannot go sideways, and that is said instead of a motor that turns the wrong way", async () => {
    const robot = await made("sideways", (now) => ({ ...now, wheels: now.wheels.map((wheel) => ({ ...wheel, rollers: "none" as const })) }));
    const { report } = run(robot);
    expect([report.verdict, report.where, key(report)]).toEqual(["fail", "body", "plainSideways"]);
    expect(find(report, "sideways")!.level).toBe("fail");
    expect(find(report, "against")).toBeUndefined();
    const all = tried(robot, report);
    expect(all[0].id).toBe("rollersFit");
    expect(all[0].idea.robot.wheels.map((wheel) => wheel.rollers)).toEqual(["right", "left", "left", "right"]);
    expect(all[0].after.verdict).toBe("pass");
    // Joining one motor the other way round, which used to be the advice, is no longer told to be the cure.
    expect(report.headline.key).not.toBe("robot.fail.against");
  }, 300_000);
});

describe("the rule: what a body cannot do leads, and the code is only named where a mended program does the job", () => {
  /** One body of a sweep: what the sum on paper says it cannot do, if anything. */
  type Case = { name: string; robot: Robot; cannot: string | null };
  const ramp = (deg: number, floor: Robot["world"]["floor"] = "hard", tyre?: number) => (robot: Robot): Robot => ({ ...robot, wheels: robot.wheels.map((wheel) => (wheel.motor && tyre ? { ...wheel, grip: tyre } : wheel)), world: { ...robot.world, floor, things: robot.world.things.map((thing) => ({ ...thing, much: deg })) } });
  const never = (list: Case[]) => {
    const seen: string[] = [];
    for (const { name, robot, cannot } of list) {
      const { report } = run(robot);
      seen.push(`${name}: ${report.verdict} ${report.where ?? "-"} ${key(report)}${cannot ? ` (cannot: ${cannot})` : ""}`);
      // No text of it may hold a number that is none.
      expect(JSON.stringify(report)).not.toMatch(/NaN|Infinity/);
      if (!cannot) continue;
      expect([name, report.verdict]).toEqual([name, "fail"]);
      expect([name, report.where]).not.toEqual([name, "code"]);
      expect([name, report.where]).not.toEqual([name, "told"]);
    }
    return seen;
  };
  it("on wheels: weight, slope and grip", async () => {
    const list: Case[] = [];
    // Weight on the example's 12°: each of two motors has to give half the pull of the slope at the rim, and its sheet says 78 mN·m.
    for (const g of [500, 2000, 2600, 8000]) { const robot = await made("ramp", grams(g)); list.push({ name: `ramp ${g} g`, robot, cannot: wheelSum(robot, 12) > 0.078 ? "force" : null }); }
    // Slope on a hard floor: grip, or it tips over backwards.
    for (const deg of [30, 50]) { const robot = await made("ramp", ramp(deg)); const sum = slopeSum(robot, deg, 1); list.push({ name: `ramp ${deg}° hard`, robot, cannot: sum.tips ? "tipping" : sum.needs > sum.has ? "grip" : wheelSum(robot, deg) > 0.078 ? "force" : null }); }
    // Grip: wet floors and hard tyres.
    for (const [deg, floor, tyre] of [[25, "wet", 0.9], [12, "wet", 0.9], [20, "hard", 0.3], [12, "wet", 0.4]] as const) { const robot = await made("ramp", ramp(deg, floor, tyre)); const sum = slopeSum(robot, deg, floor === "wet" ? 0.45 : 1); list.push({ name: `ramp ${deg}° ${floor} tyre ${tyre}`, robot, cannot: sum.needs > sum.has ? "grip" : null }); }
    const seen = never(list);
    // The sums themselves: 2.6 kg asks 86 mN·m of each motor, 2 kg asks 66. 50° tips it over backwards. A tyre of 0.3 on 20° has 0.3 against 0.48.
    expect(list.map((item) => item.cannot)).toEqual([null, null, "force", "force", null, "tipping", "grip", null, "grip", "grip"]);
    expect(seen[0]).toContain("pass");
  }, 600_000);
  it("on legs: weight", async () => {
    const list: Case[] = [];
    for (const g of [250, 500, 700, 1200]) { const robot = await made("legs", grams(g)); list.push({ name: `legs ${g} g`, robot: { ...robot, job: { ...robot.job, seconds: g > 250 ? 6 : robot.job.seconds } }, cannot: legSum(robot, 2) > SERVO ? "force" : null }); }
    const seen = never(list);
    expect(list.map((item) => item.cannot)).toEqual([null, null, "force", "force"]);
    expect(seen[0]).toContain("pass");
    // Between what the sum allows and what it measured, the measured load decides, and that is the body too.
    expect(seen[1]).not.toContain(" code ");
  }, 600_000);
  it("in the air: weight", async () => {
    const list: Case[] = [];
    for (const g of [95, 140]) { const robot = await made("drone", grams(g)); list.push({ name: `drone ${g} g`, robot: { ...robot, job: { ...robot.job, seconds: 3 } }, cannot: pushSum(robot) < 1.5 * g ? "push" : null }); }
    never(list);
    expect(list.map((item) => item.cannot)).toEqual(["push", "push"]);
    // A motor that gets hotter than it can stand is a limit that needs no sum: at 82 g the sheets still say it has enough push, and it is not the code.
    const warm = await made("drone", grams(82));
    expect(pushSum(warm)).toBeGreaterThan(1.5 * 82);
    const { report } = run(warm);
    if (report.verdict === "fail") {
      expect(report.findings.some((item) => item.id.startsWith("hot:") && item.level === "fail")).toBe(true);
      expect(report.where).not.toBe("code");
    }
  }, 600_000);
  it("an arm and its fingers: load and grip", async () => {
    const list: Case[] = [];
    // An arm that holds its load out by the reach of its place: the load alone asks load × g × reach of the first servo.
    for (const load of [20, 300]) { const robot = await made("arm", (now) => ({ ...now, load })); const reach = Math.max(...robot.job.spots.map((spot) => Math.abs(spot[0]))); list.push({ name: `arm ${load} g`, robot, cannot: (load / 1000) * G * reach > SERVO ? "force" : null }); }
    for (const [grip, item] of [[0.5, 40], [0.05, 40], [0.5, 400], [0.15, 150]] as const) { const robot = await made("grip", (now) => ({ ...now, hand: { ...now.hand!, grip }, item: { ...now.item, grams: item } })); const sum = gripSum(robot); list.push({ name: `grip ${grip} with ${item} g`, robot, cannot: sum.needs > sum.has ? "grip" : null }); }
    const seen = never(list);
    expect(list.map((item) => item.cannot)).toEqual([null, "force", null, "grip", "grip", "grip"]);
    expect(seen[0]).toContain("pass");
    expect(seen[2]).toContain("pass");
  }, 600_000);
  it("a thing that breaks under less than it takes to hold it is not the fault of the program", async () => {
    // 40 g between fingers of 0.5 needs 0.392 N on each. A thing that breaks at 0.3 N cannot be held by them at all.
    const robot = await made("grip", (now) => ({ ...now, item: { ...now.item, breaks: 0.3 } }));
    expect(gripSum(robot).needs).toBeGreaterThan(0.3);
    const { report } = run(robot);
    expect([report.verdict, report.where, key(report)]).toEqual(["fail", "body", "fragile"]);
    expect(find(report, "fragile")!.used!).toBeCloseTo(0.3924 / 0.3, 2);
    // With pads the fingers need 0.218 N, which is less than breaks it. From there on a gentler program can do it, so then it is the code.
    const all = tried(robot, report);
    expect(all[0].id).toBe("pads");
    expect(((40 / 1000) * G) / (2 * 0.9)).toBeLessThan(0.3);
    expect([all[0].after.verdict, all[0].after.where, key(all[0].after)]).toEqual(["fail", "code", "crushed"]);
    // One that breaks at 2 N can be held with 0.392 N: there the program squeezes too hard, as before.
    const hard = run(await made("grip", (now) => ({ ...now, item: { ...now.item, breaks: 2 } }))).report;
    expect([hard.verdict, hard.where, key(hard)]).toEqual(["fail", "code", "crushed"]);
  }, 300_000);
  // A robot that stands on two wheels has no such sum here: no sum on paper says what weight a program can still catch, so a fall stays with the program.
  // Motors that get too hot after a fall, or while it pushes at a wall, are told as a failure of their own and do not take the blame from the program.
  it("the code is named where the same body does its job with the right program", async () => {
    // Too weak a catch on two wheels: it falls, and with the example's own program the same robot stands.
    const balance = await made("balance");
    expect(run(balance).report.verdict).toBe("pass");
    const weak = run(await made("balance", (now) => code(now, "50 * (lean", "4 * (lean"))).report;
    expect([weak.verdict, weak.where, key(weak)]).toEqual(["fail", "code", "fell"]);
    // A program that never drives: nothing in the body is asked for more than it has, so it is the code. With the example's own program it gets there.
    const ramp = await made("ramp");
    expect(run(ramp).report.verdict).toBe("pass");
    const still = run(await made("ramp", (now) => code(now, "drive(100, 100)", "drive(0, 0)"))).report;
    expect([still.verdict, still.where]).toEqual(["fail", "code"]);
    // Another program on a body of 8 kg, which no program gets up the slope: there the body leads, whatever the program does.
    const heavy = run(await made("ramp", (now) => code(grams(8000)(now), "drive(100, 100)", "drive(60, 60)"))).report;
    expect([heavy.verdict, heavy.where]).toEqual(["fail", "body"]);
  }, 600_000);
});
