import { expect, it } from "vitest";
import { build } from "../code/testing";
import { programs } from "../code/brains";
import { check } from "../python/check";
import { wire } from "./doc";
import { fixesFor } from "./fix";
import { DEMOS, demo } from "./modules/demos";
import { runTest } from "./tests";
import type { Circuit } from "./types";

// Small leftovers of rounds 7 to 10 (docs/BUGS.md: Z9-14, Z10-10).

async function ready(circuit: Circuit): Promise<Circuit> {
  for (const part of circuit.parts) if (part.code && !programs.has(part.code)) programs.set(part.code, (part.kind === "uno" ? await build(part.code) : check(part.code)).program!);
  return circuit;
}
const key = (text: { key: string }) => text.key;

it("a switch put straight across the battery is put in line with what it should switch", () => {
  const circuit = wire("x", { b: ["aa", { cells: "4" }], m: ["motor"], s: ["switch"] }, ["b.plus s.1 m.1", "m.2 s.2 b.minus"]);
  const report = runTest(circuit, "work");
  expect(report.verdict).toBe("fail");
  const short = report.findings.find((item) => item.id === "shortBy:s")!;
  expect(key(short.text)).toBe("circuit.check.shortByPlain");
  const [fix] = fixesFor(circuit, "work", report);
  expect(fix.id).toBe("shortBy:s/inLine");
  expect(runTest(fix.circuit, "work").verdict).toBe("pass");
  // Nothing is said to settle at 700 °C: the battery is empty, or burning, long before that.
  const heat = report.findings.find((item) => item.id === "limit:b:heat")!;
  expect(key(heat.text)).toBe("circuit.limit.heatFar");
});

it("a solenoid left on is told that it is made for short pulls", () => {
  const circuit = wire("x", { b: ["bench", { volts: 12, most: 3 }], y: ["solenoid"], d: ["diode", { model: "1N4007" }] }, ["b.plus y.1 d.k", "y.2 d.a b.minus"]);
  expect(key(runTest(circuit, "burn").findings.find((item) => item.id === "limit:y:heat")!.text)).toBe("circuit.limit.heatPulse");
});

it("the resistor of a temperature probe that is far too small is named and put right", { timeout: 120_000 }, async () => {
  const right = demo("wire1", "uno", "x")!;
  const weak = (ohms: number) => ready({ ...right, parts: right.parts.map((part) => (part.id === "r" ? { ...part, values: { ...part.values, ohms } } : part)) });
  const wrong = await weak(100);
  const report = runTest(wrong, "work");
  expect(report.verdict).toBe("fail");
  expect(report.findings[0].id).toBe("module.pullStrong:r");
  const [fix] = fixesFor(wrong, "work", report);
  expect(fix.id).toBe("module.pullStrong:r/biggerResistor");
  expect(runTest(fix.circuit, "work").verdict).toBe("pass");
  for (const ohms of [2200, 4700]) expect(runTest(await weak(ohms), "work").findings.filter((item) => item.level !== "ok")).toEqual([]);
});

it.each([["uno", "module.swapped:m", "fail"], ["pico", "module.named:m", "warn"]] as const)("a turn knob on %s with DT and SW crossed is told so, and put right", { timeout: 60_000 }, async (board, id, level) => {
  const right = await ready(demo("turner", board, "x")!);
  expect(runTest(right, "work").findings.filter((item) => item.id.startsWith("module."))).toEqual([]);
  const change = (ref: string) => (ref === "m.dt" ? "m.sw" : ref === "m.sw" ? "m.dt" : ref);
  const wrong = { ...right, wires: right.wires.map((one) => ({ ...one, a: change(one.a), b: change(one.b) })) };
  const report = runTest(wrong, "work");
  expect(report.findings.find((item) => item.id === id)?.level).toBe(level);
  const [fix] = fixesFor(wrong, "work", report);
  expect(fix.id).toBe(`${id}/swapPins`);
  expect(runTest(fix.circuit, "work").findings.filter((item) => item.id.startsWith("module."))).toEqual([]);
});

it("no example is told that its names are crossed", { timeout: 120_000 }, async () => {
  const { namedOther } = await import("./places");
  const { graphOf } = await import("./graph");
  for (const kind of DEMOS) for (const board of ["uno", "pico"] as const) {
    const circuit = demo(kind, board, "x");
    if (circuit) expect(namedOther(graphOf(circuit), circuit.parts.filter((part) => part.code).map((part) => ({ part }))), `${kind} ${board}`).toEqual([]);
  }
});

const withCode = (circuit: Circuit, change: (ref: string) => string, more: (circuit: Circuit) => Circuit = (all) => all) => ready(more({ ...circuit, wires: circuit.wires.map((one) => ({ ...one, a: change(one.a), b: change(one.b) })) }));
it.each([["uno", "p.d4", "p.d3"], ["pico", "p.gp5", "p.gp4"]] as const)("a GPS on %s whose TX is on the pin the board speaks on is moved to the one it listens on", { timeout: 60_000 }, async (board, right, wrong) => {
  const circuit = await withCode(demo("gps", board, "x")!, (ref) => (ref === right ? wrong : ref));
  const report = runTest(circuit, "work");
  expect(report.verdict).toBe("fail");
  const [fix] = fixesFor(circuit, "work", report);
  expect(fix.id).toMatch(/^fight:\d+\/moveWire$/);
  expect(fix.circuit.wires.some((one) => [one.a, one.b].includes("m.tx") && [one.a, one.b].includes(right))).toBe(true);
  expect(runTest(fix.circuit, "work").verdict).toBe("pass");
});
const white = (count: number) => `#include <Adafruit_NeoPixel.h>\nAdafruit_NeoPixel strip(${count}, 6, NEO_GRB + NEO_KHZ800);\nvoid setup() {\n  strip.begin();\n  for (int i = 0; i < ${count}; i++) strip.setPixelColor(i, 255, 255, 255);\n  strip.show();\n}\nvoid loop() { delay(100); strip.show(); }\n`;
it("300 lights at full white get a supply that is made for it, with room to spare", { timeout: 240_000 }, async () => {
  const circuit = await withCode(demo("strip", "uno", "x")!, (ref) => ref, (all) => ({ ...all, parts: all.parts.map((part) => (part.code ? { ...part, code: white(300) } : part.kind === "strip" ? { ...part, values: { ...part.values, count: 300 } } : part)) }));
  const report = runTest(circuit, "work");
  const [fix] = fixesFor(circuit, "work", report);
  expect(fix.id).toBe("limit:p:five/ownBig");
  expect(runTest(fix.circuit, "work").verdict).toBe("pass");
});
