import { describe, expect, it } from "vitest";
import { build } from "../code/testing";
import { programs } from "../code/brains";
import { check } from "../python/check";
import { wire } from "./doc";
import { runTest } from "./tests";
import type { Circuit, TestId } from "./types";

// Round 10 of the review of circuits (docs/BUGS.md: Z10-1 to Z10-10). Each test here failed before its fix, or keeps what was right as it was.

type Set = Record<string, number | string>;
type Parts = Record<string, [string, Set?]>;
const W = (parts: Parts, nets: string[]): Circuit => wire("x", parts, nets);
const R = (ohms: number, watts = "0.25"): [string, Set] => ["resistor", { ohms, watts }];
const S = (setup: string, loop = "", top = "") => `${top}\nvoid setup() {\n${setup}\n}\nvoid loop() {\n${loop}\n}\n`;
/** The circuit with this code on its board `u`, ready to run. */
async function coded(circuit: Circuit, code?: string): Promise<Circuit> {
  const next = code === undefined ? circuit : { ...circuit, parts: circuit.parts.map((part) => (part.id === "u" ? { ...part, code } : part)) };
  for (const part of next.parts) if (part.code && !programs.has(part.code)) {
    const made = part.kind === "uno" ? await build(part.code) : check(part.code);
    expect(made.mistakes, part.code).toEqual([]);
    programs.set(part.code, made.program!);
  }
  return next;
}
const told = (circuit: Circuit, test: TestId = "work") => {
  const report = runTest(circuit, test);
  const of = (level: string) => report.findings.filter((item) => item.level === level).map((item) => item.id);
  return { verdict: report.verdict, headline: report.headline, fails: of("fail"), warns: of("warn"), findings: report.findings, report };
};
const noCable = (kind = "uno"): [string, Set] => [kind, { by: "code", usb: "no" }];
/** A motor on a transistor, with all that belongs to it, fed from this pin and switched by that one. */
const MOTOR: Parts = { m: ["motor"], q: ["nmos"], r: R(220), g: R(10000), d: ["diode", { model: "1N4007" }] };
const motorNets = (from: string, pin: string) => [`${from} m.1 d.k`, "m.2 d.a q.d", `${pin} r.1`, "r.2 q.g g.1", "g.2 q.s u.gnd2"];

describe("Z10-2: the heat in a board's own regulator counts once it has warmed up", { timeout: 300_000 }, () => {
  const fed = (volts: number, parts: Parts, nets: string[]) => W({ u: noCable(), b: ["bench", { volts, most: 2 }], ...parts }, ["b.plus u.vin", "b.minus u.gnd", ...nets]);
  const servo = (volts: number, names: string[], wait: number) => coded(
    fed(volts, Object.fromEntries(names.map((name) => [name, ["servo"]])) as Parts, [`u.5v ${names.map((name) => `${name}.plus`).join(" ")}`, `u.gnd2 ${names.map((name) => `${name}.minus`).join(" ")}`, ...names.map((name, k) => `u.d${9 + k} ${name}.signal`)]),
    S(names.map((name, k) => `${name}.attach(${9 + k});`).join(" "), `${names.map((name) => `${name}.write(20);`).join(" ")} delay(${wait});\n${names.map((name) => `${name}.write(160);`).join(" ")} delay(${wait});`, `#include <Servo.h>\nServo ${names.join(", ")};`));
  it("one servo moved every 2 s from an Uno on 12 V: about 0.7 W on average in a part that stands 1 W", async () => {
    const circuit = await servo(12, ["v"], 2000);
    expect(told(circuit)).toMatchObject({ verdict: "pass", fails: [] });
    // Held still it takes ten times that. The regulator then switches itself off and comes back: said, but nothing burns.
    expect(told(circuit, "burn")).toMatchObject({ verdict: "pass", fails: [], warns: expect.arrayContaining(["limit:u:five"]) });
  });
  it("two servos moved every 2 s from an Uno on 9 V", async () => {
    const circuit = await servo(9, ["v", "w"], 2000);
    expect(told(circuit)).toMatchObject({ verdict: "pass", fails: [] });
    expect(told(circuit, "burn")).toMatchObject({ verdict: "pass", fails: [] });
  });
  const motor = (setup: string, loop: string) => coded(fed(12, MOTOR, motorNets("u.5v", "u.d3")), S(`pinMode(3, OUTPUT); ${setup}`, loop));
  it("a motor that gets a push of 200 ms every 3.2 s", async () => {
    const circuit = await motor("", "digitalWrite(3, HIGH); delay(200); digitalWrite(3, LOW); delay(3000);");
    expect(told(circuit)).toMatchObject({ verdict: "pass", fails: [] });
    expect(told(circuit, "burn")).toMatchObject({ verdict: "pass", fails: [] });
  });
  it("the same motor left on fails, and so does a servo that never rests", async () => {
    const on = await motor("digitalWrite(3, HIGH);", "delay(1000);");
    for (const test of ["work", "burn"] as const) {
      const five = told(on, test).findings.find((item) => item.id === "limit:u:five");
      expect(five).toMatchObject({ level: "fail", text: { key: "circuit.limit.fiveHot" } });
    }
    expect(told(await servo(12, ["v"], 400)).fails).toEqual(["limit:u:five"]);
  });
});
