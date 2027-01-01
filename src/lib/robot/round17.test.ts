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

describe("Z17-20: a plug that cannot give what the motors ask", { timeout: 170_000 }, () => {
  /** The gripper example on a plug of this size. */
  async function onPlug(most: string) {
    const from = exampleOf("grip", "x");
    const robot: Robot = { ...from, circuit: { ...from.circuit!, parts: from.circuit!.parts.map((part) => (part.kind === "usb" ? { ...part, options: { ...part.options, most } } : part)) } };
    for (const part of robot.circuit!.parts) if (part.code !== undefined && !programs.has(part.code)) programs.set(part.code, (part.kind === "uno" ? await build(part.code) : check(part.code)).program!);
    return reportOf(robot, trip(robot, { seed: 1 }));
  }
  it("half an amp: the plug is named, not the fingers", async () => {
    const report = await onPlug("0.5");
    expect(report.verdict).toBe("fail");
    expect(report.where).toBe("circuit");
    expect(report.headline.key).toBe("robot.fail.supplyCut");
    expect(report.findings.some((item) => item.id.startsWith("supply:"))).toBe(true);
  });
  it("three amps: the same gripper does its job", async () => {
    const report = await onPlug("3");
    expect(report.verdict).toBe("pass");
    expect(report.findings.some((item) => item.id.startsWith("supply:"))).toBe(false);
  });
});

describe("Z17-21: a sensor whose two bus wires are the wrong way round", { timeout: 170_000 }, () => {
  /** SDA and SCL of the board swapped over. */
  async function crossed(id: Parameters<typeof exampleOf>[0], swap = true) {
    const from = exampleOf(id, "x");
    const other = (end: string) => (swap && end === "p.a4" ? "p.a5" : swap && end === "p.a5" ? "p.a4" : end);
    const robot: Robot = { ...from, circuit: { ...from.circuit!, wires: from.circuit!.wires.map((wire) => ({ ...wire, a: other(wire.a), b: other(wire.b) })) } };
    for (const part of robot.circuit!.parts) if (part.code !== undefined && !programs.has(part.code)) programs.set(part.code, (part.kind === "uno" ? await build(part.code) : check(part.code)).program!);
    return reportOf(robot, trip(robot, { seed: 1 }));
  }
  it.each(["drone", "balance"] as const)("%s: the wiring is blamed, not the program", async (id) => {
    const report = await crossed(id);
    expect(report.verdict).toBe("fail");
    expect(report.where).toBe("circuit");
    expect(report.headline.key).toBe("robot.fail.crossedBus");
  });
  it.each(["drone", "balance"] as const)("%s: with the wires the right way round, nothing is said of the bus", async (id) => {
    const report = await crossed(id, false);
    expect(report.findings.some((item) => item.id.startsWith("crossedBus:") || item.id.startsWith("noAnswer:"))).toBe(false);
  });
});
