import { describe, expect, it } from "vitest";
import { programs } from "../code/brains";
import { build } from "../code/testing";
import { check } from "../python/check";
import { exampleOf } from "./examples";
import { reportOf } from "./report";
import { trip } from "./sim";
import type { Robot } from "./types";

// Round 17 of the review (docs/BUGS.md: Z17-15 and Z17-18). Each failed before its fix.

/** The example with one wire cut, run to the end. */
async function without(id: Parameters<typeof exampleOf>[0], end: string) {
  const from = exampleOf(id, "x");
  const robot: Robot = { ...from, circuit: { ...from.circuit!, wires: from.circuit!.wires.filter((wire) => wire.a !== end && wire.b !== end) } };
  expect(robot.circuit!.wires.length).toBeLessThan(from.circuit!.wires.length);
  for (const part of robot.circuit!.parts) if (part.code !== undefined && !programs.has(part.code)) programs.set(part.code, (part.kind === "uno" ? await build(part.code) : check(part.code)).program!);
  return reportOf(robot, trip(robot, { seed: 1 }));
}

describe("Z17-15: a board and a motor that share no minus", { timeout: 170_000 }, () => {
  it.each(["arm", "grip"] as const)("%s: the signal means nothing, and that is said", async (id) => {
    const report = await without(id, "p.gnd");
    expect(report.verdict).toBe("fail");
    expect(report.where).toBe("circuit");
    expect(report.findings.some((item) => item.id.startsWith("noGround:"))).toBe(true);
  });
});

describe("Z17-18: a motor that gets no power is named before the body or the code", { timeout: 170_000 }, () => {
  it.each([["legs", "u1.plus"], ["drone", "m1.p2"], ["drone", "q1.g"]] as const)("%s with %s cut", async (id, end) => {
    const report = await without(id, end);
    const [part, pin] = end.split(".");
    expect(report.verdict).toBe("fail");
    // The wiring is what is wrong, and the report says so: either the pin that lost its wire, or the motor that then gets nothing.
    expect(report.where).toBe("circuit");
    expect(["robot.fail.one", "robot.fail.wiring"]).toContain(report.headline.key);
    expect(report.findings.some((item) => item.id === `idle:${part}` || item.id === `loose:${part}.${pin}` || item.id === `floating:${part}.${pin}`)).toBe(true);
  });
});
