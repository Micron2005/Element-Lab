import { describe, expect, it } from "vitest";
import { cleanCircuit } from "./clean";
import { wire } from "./doc";
import { findFixes } from "./fix";
import { OWN } from "./own";
import { shelved } from "./shelf";
import { starter } from "./starters";
import { runTest } from "./tests";
import type { Circuit } from "./types";
import { built, offsOf } from "./vary";

const light = (ohms: number, power = "nine", colour = "red") => wire("x", { b: [power], r: ["resistor", { ohms }], l: ["led", { colour }] }, ["b.plus r.1", "r.2 l.a", "l.k b.minus"]);
const vary = (circuit: Circuit) => runTest(circuit, "vary");

describe("the same circuit built over and over with real parts", () => {
  it("passes one with room to spare, and says between what its light lies", () => {
    const report = vary(light(470));
    expect(report).toMatchObject({ verdict: "pass", headline: { key: "circuit.vary.pass" }, findings: [] });
    const { low, high } = report.numbers[0].value.vars as Record<"low" | "high", { n: number }>;
    // 9.6 V less 2 V over 470 ohms is 16 mA, or 81 % of what it can take.
    expect(low.n).toBeGreaterThan(65);
    expect(low.n).toBeLessThan(81);
    expect(high.n).toBeGreaterThan(81);
    expect(high.n).toBeLessThan(95);
  });
  it("finds one that works on paper but not with every part from the bag, and names the parts", () => {
    const circuit = light(155, "usb");
    expect(runTest(circuit, "work").verdict).toBe("pass");
    const report = vary(circuit);
    expect(report).toMatchObject({ verdict: "fail", blame: "design", headline: { key: "circuit.vary.fail" } });
    expect(report.findings.map((item) => item.id)).toContain("vary:r");
    expect(findFixes(circuit, "vary", report)).toEqual({ fixes: [], ranOut: false });
  });
  it("answers the same each time", () => expect(vary(light(155, "usb"))).toEqual(vary(light(155, "usb"))));
  it("puts a circuit that does not work at all right first", () => {
    const circuit = starter("broken", "x");
    const report = vary(circuit);
    expect(report).toMatchObject({ verdict: "fail", headline: { key: "circuit.vary.first" } });
    expect(findFixes(circuit, "vary", report).fixes.length).toBeGreaterThan(0);
  });
  it("changes the parts and leaves the drawing alone", () => {
    const own = shelved().find((item) => item.own.behaviour === "turns")!.own;
    const circuit = { ...starter("driver", "x") };
    circuit.own = [own];
    circuit.parts = [...circuit.parts, { ...circuit.parts[0], id: "z", kind: OWN + own.id, values: {}, options: {} }];
    const before = JSON.stringify(circuit);
    const offs = offsOf(circuit);
    const made = built(circuit, offs, offs.map(({ range }) => range[1]));
    expect(JSON.stringify(circuit)).toBe(before);
    expect(made.own).toHaveLength(2);
    expect(made.own[1].numbers.each / own.numbers.each).toBeCloseTo(1.12);
    // Nothing off is the circuit itself.
    expect(built(circuit, offs, offs.map(({ range }) => (range[0] < 0 ? 0 : 1)))).toEqual(circuit);
    // How a part differs is never saved.
    expect(cleanCircuit(JSON.parse(JSON.stringify({ ...circuit, parts: [{ ...light(1).parts[2], differs: { volts: 1 } }] })))!.parts[0]).not.toHaveProperty("differs");
  });
  it("tries a circuit with a chip, a sensor and a transistor", { timeout: 30_000 }, () => {
    for (const id of ["night", "driver", "servo", "relay"] as const) expect(vary(starter(id, id)).verdict, id).toBe("pass");
  });
});
