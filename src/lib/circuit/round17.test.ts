import { describe, expect, it } from "vitest";
import { build } from "../code/testing";
import { programs } from "../code/brains";
import { wire } from "./doc";
import { fixesFor } from "./fix";
import { runTest } from "./tests";
import type { Circuit } from "./types";

// Round 17 of the review (docs/BUGS.md: Z17-10 and on). Each failed before its fix.

type Parts = Parameters<typeof wire>[1];
/** A circuit with an Uno `u` and this code on it, ready to run. */
async function on(code: string, parts: Parts, nets: string[]): Promise<Circuit> {
  const made = wire("x", { u: ["uno", { by: "code" }], ...parts }, nets);
  if (!programs.has(code)) programs.set(code, (await build(code)).program!);
  return { ...made, parts: made.parts.map((part) => (part.id === "u" ? { ...part, code } : part)) };
}
const told = (circuit: Circuit) => { const report = runTest(circuit, "work"); return { report, ids: report.findings.filter((item) => item.level !== "ok").map((item) => item.id) }; };

describe("Z17-10: a servo that is told what is no angle", { timeout: 120_000 }, () => {
  const arm = (what: string, turned = 50) => on(`#include <Servo.h>\nServo s;\nvoid setup() {\n  s.attach(9);\n}\nvoid loop() {\n  s.write(${what});\n  delay(50);\n}\n`, { s: ["servo"], k: ["knob", { ohms: 10000, turned }] }, ["u.5v s.plus k.1", "u.gnd s.minus k.2", "u.d9 s.signal", "u.a0 k.wiper"]);
  it.each([20, 50, 90])("a knob at %i %% put straight into write()", async (turned) => { expect(told(await arm("analogRead(A0)", turned)).ids).toContain("code.servoAngle:u.d9"); });
  it.each(["map(analogRead(A0), 0, 1023, 0, 180)", "1500", "90", "185"])("nothing is said of write(%s)", async (what) => { expect(told(await arm(what)).ids.filter((id) => id.startsWith("code.servoAngle"))).toEqual([]); });
});

describe("Z17-11: a light the wrong way round that also hangs on another pin than the code uses", { timeout: 120_000 }, () => {
  const lamp = (pin: number, legs: [string, string], code: number) => on(`void setup() {\n  pinMode(${code}, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(${code}, HIGH);\n  delay(500);\n  digitalWrite(${code}, LOW);\n  delay(500);\n}\n`, { r: ["resistor", { ohms: 220 }], d: ["led"] }, [`u.d${pin} r.1`, `r.2 d.${legs[0]}`, `d.${legs[1]} u.gnd`]);
  it("both are put right in one fix, in two steps", async () => {
    const circuit = await lamp(12, ["k", "a"], 13);
    const [fix] = fixesFor(circuit, "work", runTest(circuit, "work"));
    expect(fix.steps!.map((step) => step.key)).toEqual(["circuit.fix.swap", "circuit.fix.moveWire"]);
    expect(fix.leaves ?? []).toEqual([]);
    expect(runTest(fix.circuit, "work").verdict).toBe("pass");
  });
  it.each([["turned only", ["k", "a"], 12, "swap"], ["the wrong pin only", ["a", "k"], 11, "moveWire"]] as const)("%s: one step", async (_, legs, code, key) => {
    const circuit = await lamp(12, [...legs], code);
    const [fix] = fixesFor(circuit, "work", runTest(circuit, "work"));
    expect(fix.id.split("/")[1]).toBe(key);
    expect(fix.steps).toBeUndefined();
  });
});
