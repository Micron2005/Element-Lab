import { describe, expect, it } from "vitest";
import { GEAR_MOTORS } from "../circuit/catalog";
import { programs } from "../code/brains";
import { build } from "../code/testing";
import { check } from "../python/check";
import type { Msg } from "../circuit/types";
import { ideas } from "./better";
import { EXAMPLES, exampleOf } from "./examples";
import { fastest, strongest } from "./parts";
import { reportOf } from "./report";
import { trip } from "./sim";
import type { Finding, Report, Robot } from "./types";

async function load(robot: Robot) {
  for (const part of robot.circuit!.parts) if (part.code !== undefined) programs.set(part.code, (part.kind === "uno" ? await build(part.code) : check(part.code)).program!);
  return robot;
}
const run = (robot: Robot) => { const out = trip(robot); return { out, report: reportOf(robot, out) }; };
const loadsOf = (report: Report) => report.findings.filter((item) => item.id.startsWith("load:"));
const n = (finding: Finding, key: string) => (finding.text.vars![key] as { n: number }).n;
/** A number in a text that is none. */
const wild = (text: Msg): boolean => Object.values(text.vars ?? {}).some((value) => (typeof value === "number" ? !Number.isFinite(value) : value && typeof value === "object" && ("key" in value ? wild(value as Msg) : "n" in value && !Number.isFinite((value as { n: number }).n))));
/** What every result has to keep to. */
function sound(report: Report) {
  if (report.verdict === "pass") expect(report.findings.filter((item) => item.level === "fail").map((item) => item.id)).toEqual([]);
  if (report.verdict !== "unknown") for (const text of [report.headline, ...report.findings.map((item) => item.text), ...report.numbers.map((item) => item.value)]) expect(wild(text), JSON.stringify(text)).toBe(false);
}
const G = 9.81;

describe("M2: an arm that asks more of a motor than it has does not pass", () => {
  it("200 g at 160 mm needs 0.338 N·m of a servo that has 0.176: it fails, and says so first", async () => {
    const arm = await load(exampleOf("arm", "arm"));
    const { out, report } = run({ ...arm, load: 200 });
    // By hand, about the shoulder with the arm straight out: the load at 180 mm, the far piece (12 g) at 130 mm, the near piece (25 g) at 40 mm.
    const [first] = loadsOf(report);
    expect(n(first, "max")).toBeCloseTo(0.176, 3);
    expect(n(first, "now")).toBeGreaterThan(0.3);
    expect(n(first, "now")).toBeLessThan(0.2 * G * 0.18 + 0.012 * G * 0.13 + 0.025 * G * 0.04 + 0.02);
    expect(first.used! * 0.176).toBeCloseTo(n(first, "now"), 6);
    expect(first.level).toBe("fail");
    expect([report.verdict, report.where, report.headline.key]).toEqual(["fail", "body", "robot.fail.weak"]);
    // A place only counts while the arm can hold itself there.
    expect(out.reached.length).toBeLessThan(arm.job.spots.length);
    sound(report);
  }, 120_000);
  it("20 g passes as before, and 150 g passes with a warning at 0.97 of what the servo has", async () => {
    const arm = await load(exampleOf("arm", "arm"));
    const light = run({ ...arm, load: 20 }).report;
    expect(light.verdict).toBe("pass");
    expect(loadsOf(light).every((item) => item.level === "ok")).toBe(true);
    const near = run({ ...arm, load: 150 }).report;
    expect(near.verdict).toBe("pass");
    expect(loadsOf(near)[0].level).toBe("warn");
    expect(loadsOf(near)[0].used).toBeLessThan(1);
  }, 120_000);
});

describe("M1: wheel motors are judged against their data sheets", () => {
  // Sheet of the yellow 6 V gear motor: stall 0.8 kgf·cm = 0.078 N·m at 6 V and 1.5 A. Pololu 3042 (12 V): 0.177 N·m.
  it("the sheet figures are the ones used", () => {
    const ramp = exampleOf("ramp", "ramp");
    const motor = ramp.circuit!.parts.find((part) => part.kind === "gearmotor")!;
    expect(strongest({ ...motor, options: { ...motor.options, model: "6 V" } }, ramp.circuit!)).toBeCloseTo(0.8 * 0.0980665, 3);
    expect(strongest({ ...motor, options: { ...motor.options, model: "6 V" } }, ramp.circuit!)).toBe(GEAR_MOTORS["6 V"].torque);
    expect(strongest({ ...motor, options: { ...motor.options, model: "12 V" } }, ramp.circuit!)).toBe(0.177);
    expect(fastest({ ...motor, options: { ...motor.options, model: "6 V" } }, ramp.circuit!)).toBe(250);
  });
  it("3.2 kg up 12° asks 0.106 N·m of each 65 mm wheel for the slope alone, and the motor has 0.078: it fails for that", async () => {
    const ramp = await load(exampleOf("ramp", "ramp"));
    const { report } = run({ ...ramp, body: { ...ramp.body, grams: 3200 } });
    const found = loadsOf(report);
    expect(found).toHaveLength(2);
    const slope = (3.2 * G * Math.sin((12 * Math.PI) / 180) * 0.0325) / 2;
    expect(slope).toBeCloseTo(0.106, 3);
    for (const item of found) {
      expect(n(item, "max")).toBe(0.078);
      // The slope alone, and at most a fifth more for what rolling and the ball in front cost.
      expect(n(item, "now")).toBeGreaterThan(slope * 0.97);
      expect(n(item, "now")).toBeLessThan(slope * 1.2);
      expect(item.level).toBe("fail");
      expect(item.text.key).toBe("robot.find.wheelOver");
    }
    expect([report.verdict, report.where]).toEqual(["fail", "body"]);
    expect(report.headline.key).toMatch(/^robot\.fail\.heavy(Sheet)?$/);
    expect(report.notes.map((note) => note.key)).toContain("robot.note.sheet");
    sound(report);
  }, 120_000);
  it("500 g on the same ramp passes, asking under a quarter of what the motors have", async () => {
    const ramp = await load(exampleOf("ramp", "ramp"));
    const { report } = run(ramp);
    expect(ramp.body.grams).toBe(500);
    expect(report.verdict).toBe("pass");
    expect(loadsOf(report)).toEqual([]);
  }, 120_000);
  it("2 kg comes close (0.074 of 0.078 N·m) and is told so without failing for it", async () => {
    const ramp = await load(exampleOf("ramp", "ramp"));
    const { report } = run({ ...ramp, body: { ...ramp.body, grams: 2000 } });
    expect(loadsOf(report).map((item) => item.level)).toEqual(["warn", "warn"]);
    expect(loadsOf(report)[0].used).toBeGreaterThan(0.85);
    expect(loadsOf(report)[0].used).toBeLessThan(1);
  }, 120_000);
  it("the 12 V gear motor is held to its own 0.177 N·m, whatever the battery lets the simulated one give", async () => {
    const ramp = await load(exampleOf("ramp", "ramp"));
    const strong: Robot = { ...ramp, body: { ...ramp.body, grams: 6000 }, circuit: { ...ramp.circuit!, parts: ramp.circuit!.parts.map((part) => (part.kind === "gearmotor" ? { ...part, options: { ...part.options, model: "12 V" } } : part)) } };
    const { report } = run(strong);
    const found = loadsOf(report);
    expect(found.length).toBeGreaterThan(0);
    // 6 kg up 12° asks 0.199 N·m of each wheel. On this robot's battery it stops part of the way up, and what it asked for until then is told against the sheet.
    for (const item of found) { expect(n(item, "max")).toBe(0.177); expect(item.used! * 0.177).toBeCloseTo(n(item, "now"), 6); expect(n(item, "now")).toBeLessThan(0.199 * 1.2); }
    expect([report.verdict, report.where]).toEqual(["fail", "body"]);
    sound(report);
  }, 120_000);
  it("the changes offered for one that is too heavy are sized to what is missing", async () => {
    const ramp = await load(exampleOf("ramp", "ramp"));
    const heavy = { ...ramp, body: { ...ramp.body, grams: 3200 } };
    const offered = ideas(heavy, run(heavy).report);
    const light = offered.find((idea) => idea.id === "light")!;
    // 1.52 times what the motors have: lighter down to three tenths of it, about 630 g, where they still turn at seven tenths of their speed.
    expect(light.robot.body.grams).toBeLessThan(3200 / 1.5);
    expect(light.robot.body.grams).toBeGreaterThan(500);
    expect(light.robot.body.grams).toBeLessThan(700);
    const lighter = run(light.robot).report;
    expect(loadsOf(lighter).every((item) => item.level === "ok")).toBe(true);
    // With that the robot does its job, whether the simulated motor is as strong as its sheet or stronger.
    expect(lighter.verdict).toBe("pass");
  }, 120_000);
});

describe("M17: the cause that is named is the real one", () => {
  it("behind a gear of 1000 the wheels are too slow, not too weak: 0.25 turns a minute is 0.85 mm a second", async () => {
    const ramp = await load(exampleOf("ramp", "ramp"));
    const { report } = run({ ...ramp, wheels: ramp.wheels.map((wheel) => ({ ...wheel, gear: 1000 })) });
    expect([report.verdict, report.where, report.headline.key]).toEqual(["fail", "body", "robot.fail.slowBuilt"]);
    expect((report.headline.vars!.speed as { n: number }).n).toBeCloseTo(((250 / 1000) * Math.PI * 0.065) / 60, 6);
    sound(report);
  }, 120_000);
  it("wheels of 5 mm are the body's fault, not the code's: 250 turns a minute is 65 mm a second", async () => {
    const ramp = await load(exampleOf("ramp", "ramp"));
    const { report } = run({ ...ramp, wheels: ramp.wheels.map((wheel) => ({ ...wheel, size: 5 })) });
    expect([report.verdict, report.where, report.headline.key]).toEqual(["fail", "body", "robot.fail.slowBuilt"]);
    expect((report.headline.vars!.speed as { n: number }).n).toBeCloseTo((250 * Math.PI * 0.005) / 60, 6);
    expect(ideas({ ...ramp, wheels: ramp.wheels.map((wheel) => ({ ...wheel, size: 5 })) }, report)[0].id).toBe("large");
  }, 120_000);
});

describe("M1 and M17: with motors as strong as their sheet, a load that costs the time is named", () => {
  // These two need the simulated motor to pull what its sheet says (0.078 N·m held still): with the 0.348 N·m it pulled before, 900 g went up easily.
  it("tracks of 900 g up 18° of sand ask seven tenths of the 0.078 N·m: out of time is the load's fault, not the code's", async () => {
    const tracks = await load(exampleOf("tracks", "tracks"));
    const heavy = { ...tracks, body: { ...tracks.body, grams: 900 } };
    const { report } = run(heavy);
    expect([report.verdict, report.where, report.headline.key]).toEqual(["fail", "body", "robot.fail.loaded"]);
    const vars = report.headline.vars as unknown as { now: { n: number }; max: { n: number } };
    expect(vars.max.n).toBe(0.078);
    // A motor asked for a share of what it has when held still turns that much slower: at 0.5 to 1 it has half its speed or less.
    expect(vars.now.n / vars.max.n).toBeGreaterThanOrEqual(0.5);
    expect(vars.now.n / vars.max.n).toBeLessThan(1);
    expect(loadsOf(report).every((item) => item.level === "warn")).toBe(true);
    sound(report);
    // The lighter one that is offered asks three tenths, and gets there.
    const light = ideas(heavy, report).find((idea) => idea.id === "light")!;
    expect(light.robot.body.grams).toBeLessThan(450);
    expect(run(light.robot).report.verdict).toBe("pass");
  }, 240_000);
  it("the examples that drive up a slope ask their motors for less than half of what the sheet gives", async () => {
    for (const id of ["ramp", "tracks"] as const) {
      const { report } = run(await load(exampleOf(id, id)));
      expect(report.verdict, id).toBe("pass");
      // A load under a quarter is not worth a line: the ramp's 500 g has none, the tracks' 600 g on sand has one for each motor.
      expect(loadsOf(report).length, id).toBe(id === "tracks" ? 2 : 0);
      for (const item of loadsOf(report)) { expect(n(item, "max"), id).toBe(0.078); expect(item.used!, id).toBeLessThan(0.5); expect(item.level, id).toBe("ok"); }
    }
  }, 240_000);
});

describe("M3: no robot passes beside something that failed", () => {
  it.each(EXAMPLES)("%s as it comes, and heavier", async (id) => {
    const robot = await load(exampleOf(id, id));
    sound(run(robot).report);
    const heavy = robot.kind === "arm" ? { ...robot, load: Math.max(50, robot.load * 8) } : { ...robot, body: { ...robot.body, grams: robot.body.grams * 6 } };
    sound(run(heavy).report);
  }, 240_000);
});
