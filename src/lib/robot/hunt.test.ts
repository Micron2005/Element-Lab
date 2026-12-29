import { describe, expect, it } from "vitest";
import { programs } from "../code/brains";
import { build } from "../code/testing";
import { check } from "../python/check";
import { ideas } from "./better";
import { exampleOf } from "./examples";
import { missing, reportOf } from "./report";
import { trip } from "./sim";
import type { Robot, Spot } from "./types";

async function load(robot: Robot) {
  for (const part of robot.circuit!.parts) if (part.code !== undefined) {
    const made = part.kind === "uno" ? await build(part.code) : check(part.code);
    programs.set(part.code, made.program!);
  }
  return robot;
}
const run = (robot: Robot) => { const out = trip(robot); return { out, report: reportOf(robot, out) }; };

describe("what a try of a robot says is so", () => {
  it("a line counts only once it was followed", async () => {
    const line = await load(exampleOf("line", "line"));
    const on = (spots: Spot[], x: number, seconds = 1): Robot => ({ ...line, world: { ...line.world, line: spots, start: { x, y: 1, turn: 0 } }, job: { ...line.job, seconds } });
    for (const robot of [on([[2.4, 1], [0.4, 1]], 0.4, 0.5), on([[0.4, 1], [0.55, 1]], 0.4, 0.05)]) {
      const { out, report } = run(robot);
      expect(report.verdict).toBe("fail");
      expect(out.reached).toEqual([]);
    }
    // Drawn from either side it is the same line.
    const [there, back] = [run(on([[0.4, 1], [2.4, 1]], 0.4, 12)), run(on([[2.4, 1], [0.4, 1]], 0.4, 12))];
    expect([there.report.verdict, back.report.verdict]).toEqual(["pass", "pass"]);
    expect(back.out.went).toBeGreaterThan(1.7);
    expect(back.out.reached[0]).toBeCloseTo(there.out.reached[0], 1);
    expect(missing(on([[1, 1], [2, 1]], 0.4))).toBe("offLine");
  }, 60_000);
  it("too heavy is not a mistake in the code", async () => {
    const ramp = await load(exampleOf("ramp", "ramp"));
    const heavy = { ...ramp, body: { ...ramp.body, grams: 6000 } };
    const { report } = run(heavy);
    expect([report.verdict, report.where]).toEqual(["fail", "body"]);
    expect(report.findings.some((item) => item.id.startsWith("stuck:"))).toBe(true);
    expect(ideas(heavy, report).slice(0, 5).some((idea) => run(idea.robot).report.verdict === "pass")).toBe(true);
  }, 120_000);
  it("a miss of centimetres is told in millimetres, and a place outside the room before the start", async () => {
    const ramp = await load(exampleOf("ramp", "ramp"));
    const { out, report } = run({ ...ramp, world: { ...ramp.world, things: [] }, job: { ...ramp.job, seconds: 8, near: 20, spots: ramp.job.spots.map(([x, y]): Spot => [x, y + 0.07]) } });
    expect(out.nearest).toBeLessThan(0.1);
    expect(report.headline.vars?.off).toEqual({ n: out.nearest * 1000, u: "mm" });
    expect(missing({ ...ramp, world: { ...ramp.world, long: 1.5 } })).toBe("outside");
  }, 60_000);
  it("a joint that sat at its end is told, whenever that was", async () => {
    const arm = await load(exampleOf("arm", "arm"));
    const { report } = run({ ...arm, joints: arm.joints.map((joint, k) => (k ? joint : { ...joint, low: 60, rest: Math.max(60, joint.rest) })), job: { ...arm.job, seconds: 6 } });
    expect(report.findings.some((item) => item.id.startsWith("ended:"))).toBe(true);
  }, 60_000);
});
