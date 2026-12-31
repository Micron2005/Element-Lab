import { describe, expect, it } from "vitest";
import { programs } from "../code/brains";
import { build } from "../code/testing";
import { check } from "../python/check";
import { ideas } from "./better";
import { exampleOf } from "./examples";
import { outOfReach, reportOf } from "./report";
import { trip } from "./sim";
import type { Robot } from "./types";

async function load(robot: Robot) {
  for (const part of robot.circuit!.parts) if (part.code !== undefined) programs.set(part.code, (part.kind === "uno" ? await build(part.code) : check(part.code)).program!);
  return robot;
}
const run = (robot: Robot) => { const out = trip(robot); return { out, report: reportOf(robot, out) }; };

describe("a robot in its room is told what really kept it from its job", () => {
  // Its back leans against the wall behind it for a moment, and never again.
  const touching = (robot: Robot, seconds: number): Robot => ({ ...robot, job: { ...robot.job, seconds }, world: { ...robot.world, start: { x: 0.0897, y: 1, turn: 0 } } });
  it("a load that is too much, though it touched a wall at the start", async () => {
    const ramp = await load(exampleOf("ramp", "ramp"));
    const { out, report } = run(touching({ ...ramp, body: { ...ramp.body, grams: 8000 } }, 9));
    expect(out.hits).toHaveLength(1);
    // M1: 8 kg on 12° asks 0.28 N·m of each wheel, and the sheet of the motor says 0.078. The headline used to be "it only crawls", which
    // rested on a simulated motor 4.5 times stronger than its sheet. Now the sheet decides, with both numbers, and still not the wall.
    expect([report.headline.key, report.where]).toEqual(["robot.fail.heavySheet", "body"]);
    expect(report.findings.filter((item) => item.id.startsWith("load:")).map((item) => item.level)).toEqual(["fail", "fail"]);
  }, 60_000);
  it("wheels that slip, though it touched a wall at the start", async () => {
    const ramp = await load(exampleOf("ramp", "ramp"));
    const { out, report } = run(touching({ ...ramp, wheels: ramp.wheels.map((wheel) => ({ ...wheel, grip: wheel.motor ? 0.03 : 0 })), world: { ...ramp.world, things: [] } }, 4));
    expect(out.hits).toHaveLength(1);
    expect([report.headline.key, report.where]).toEqual(["robot.fail.slips", "body"]);
  }, 60_000);
  it("a robot that drives around in one small place did not move too little", async () => {
    const ramp = exampleOf("ramp", "ramp");
    const roam = async (now: string, seconds: number) => {
      const parts = ramp.circuit!.parts.map((part) => (part.code ? { ...part, code: part.code.replace("drive(100, 100)", now) } : part));
      const { report } = run(await load({ ...ramp, circuit: { ...ramp.circuit!, parts }, job: { ...ramp.job, kind: "roam", seconds }, world: { ...ramp.world, things: [], start: { x: 1.2, y: 1, turn: 0 } } }));
      return [report.headline.key, report.where];
    };
    expect(await roam("drive(100, 15)", 6)).toEqual(["robot.fail.circles", "told"]);
    expect(await roam("while True:\n    drive(60, 60)\n    sleep_ms(400)\n    drive(-60, -60)\n    sleep_ms(400)", 6)).toEqual(["robot.fail.cramped", "told"]);
    expect(await roam("drive(60, 60)\nsleep_ms(3000)\ndrive(0, 0)", 6)).toEqual(["robot.fail.quits", "code"]);
    expect(await roam("drive(60, 60)\nsleep_ms(500)\ndrive(0, 0)", 3)).toEqual(["robot.fail.stops", "code"]);
  }, 90_000);
  it("a robot that turns on the spot is told so once, not also that one side goes further than the other (X7)", async () => {
    const ramp = exampleOf("ramp", "ramp");
    const roam = async (now: string) => {
      const parts = ramp.circuit!.parts.map((part) => (part.code ? { ...part, code: part.code.replace("drive(100, 100)", now) } : part));
      return run(await load({ ...ramp, circuit: { ...ramp.circuit!, parts }, job: { ...ramp.job, kind: "roam", seconds: 6 }, world: { ...ramp.world, things: [], start: { x: 1.2, y: 1, turn: 0 } } }));
    };
    const failed = (report: ReturnType<typeof run>["report"]) => report.findings.filter((item) => item.level === "fail").map((item) => item.id);
    const spin = await roam("drive(80, -80)");
    // It did go round and round in a small place, which is why it did not pass.
    expect(Math.abs(spin.out.round)).toBeGreaterThan(270);
    expect([spin.report.verdict, spin.report.headline.key, spin.report.where]).toEqual(["fail", "robot.fail.spinsTold", "told"]);
    expect(failed(spin.report)).toEqual(["spins"]);
    // A small circle, where one side does go further than the other, is still told so.
    const circle = await roam("drive(100, 15)");
    expect(circle.report.headline.key).toBe("robot.fail.circles");
    expect(failed(circle.report)).toEqual(["circles"]);
  }, 90_000);
});

describe("a place the arm does not get to", () => {
  const bent = async () => {
    const arm = await load(exampleOf("arm", "arm"));
    const [first, second] = arm.joints;
    const [a, b] = [first.long, second.long];
    // The second piece always stands at 60 degrees or more to the first, so together they never get as far as they are long.
    const joints = [first, { ...second, low: 60, high: 120, rest: 90 }];
    const most = Math.hypot(a + b / 2, (b * Math.sqrt(3)) / 2);
    return { arm: { ...arm, joints }, most, whole: a + b };
  };
  it("is only called further than the arm is long when it is", async () => {
    const { arm, most, whole } = await bent();
    const at = (mm: number): Robot => ({ ...arm, job: { ...arm.job, near: 5, seconds: 1, spots: [[0, mm / 1000]] } });
    const [near, far] = [at((most + whole) / 2), at(whole + 40)];
    expect([outOfReach(near), outOfReach(far)].map(([{ why }]) => why)).toEqual(["reachBent", "reach"]);
    expect(run(near).report.headline.key).toBe("robot.fail.reachBent");
  }, 60_000);
  it("a longer piece that is offered is long enough, though the joint stays bent", async () => {
    const { arm, most, whole } = await bent();
    for (const mm of [(most + whole) / 2, whole + 40]) {
      const robot: Robot = { ...arm, job: { ...arm.job, near: 5, seconds: 1, spots: [[0, mm / 1000]] } };
      const longer = ideas(robot, run(robot).report).filter((idea) => idea.text.key === "robot.idea.long");
      expect(longer.length).toBeGreaterThan(0);
      for (const idea of longer) expect(outOfReach(idea.robot)).toEqual([]);
    }
  }, 60_000);
});
