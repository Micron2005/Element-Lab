import { describe, expect, it } from "vitest";
import { programs } from "../code/brains";
import { build } from "../code/testing";
import { check } from "../python/check";
import { ideas } from "./better";
import { cleanRobot } from "./doc";
import { nearestOf, reportOf } from "./report";
import raw from "./round5.data.json";
import { trip } from "./sim";
import type { Robot } from "./types";

async function tried(name: keyof typeof raw, change: (robot: Robot) => Robot = (robot) => robot) {
  const robot = change(cleanRobot(raw[name])!);
  for (const part of robot.circuit!.parts) if (part.code !== undefined) programs.set(part.code, (part.kind === "uno" ? await build(part.code) : check(part.code)).program!);
  return { robot, report: reportOf(robot, trip(robot)) };
}

describe("a robot at a wall", { timeout: 60_000 }, () => {
  it("passes with nothing in its way, and says it hit the wall when there is one", async () => {
    expect((await tried("w0free")).report.verdict).toBe("pass");
    for (const name of ["wall", "w1roam", "w2jam"] as const) {
      const { report } = await tried(name);
      expect([name, report.verdict, report.headline.key]).toEqual([name, "fail", "robot.fail.hit"]);
      expect(report.findings.some((item) => item.id.startsWith("slip"))).toBe(false);
    }
  });
  it("turning on the spot is not driving around, and is never offered as a way out", async () => {
    const { robot, report } = await tried("w1roam");
    for (const idea of ideas(robot, report).filter((item) => item.id === "flipAll")) expect(reportOf(idea.robot, trip(idea.robot)).verdict).not.toBe("pass");
  }, 120_000);
});

describe("how far an arm reaches", { timeout: 60_000 }, () => {
  it("counts how far each joint can turn", () => {
    const joints = [{ low: -90, high: 90, long: 80 }, { low: -90, high: 90, long: 80 }] as Robot["joints"];
    // Folded as far as it goes it is still 80·√2 mm away from its own foot.
    expect(nearestOf(joints, [0, 0]) * 1000).toBeCloseTo(80 * Math.SQRT2, 1);
    expect(nearestOf(joints, [0.16, 0])).toBeLessThan(1e-3);
  });
  it.each(["a1sweep", "armlimit"] as const)("blames the arm and not the code: %s", async (name) => {
    const { report } = await tried(name);
    expect([report.verdict, report.where, report.headline.key]).toEqual(["fail", "body", "robot.fail.reachNear"]);
  });
});
