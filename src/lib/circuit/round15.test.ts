import { describe, expect, it } from "vitest";
import { build } from "../code/testing";
import { programs } from "../code/brains";
import { check } from "../python/check";
import { wire } from "./doc";
import { fixesFor } from "./fix";
import { demo } from "./modules/demos";
import { through } from "./round";
import { runTest } from "./tests";
import type { Circuit, TestId } from "./types";

// Round 15 of the review (docs/BUGS.md: Z15-1 to Z15-10). Each failed before its fix.

type Parts = Parameters<typeof wire>[1];
async function coded(circuit: Circuit): Promise<Circuit> {
  for (const part of circuit.parts) if (part.code && !programs.has(part.code)) programs.set(part.code, (part.kind === "uno" ? await build(part.code) : check(part.code)).program!);
  return circuit;
}
const withCode = (id: string, code: string, parts: Parts, nets: string[]) => { const made = wire("x", parts, nets); return coded({ ...made, parts: made.parts.map((part) => (part.id === id ? { ...part, code } : part)) }); };
const codeOf = (kind: string) => demo(kind, "uno", "x")!.parts.find((part) => part.code)!.code!;
const offered = (circuit: Circuit, test: TestId = "work") => { const report = runTest(circuit, test); return { report, fixes: fixesFor(circuit, test, report) }; };
/** Two places are joined by wires alone. */
const joined = (circuit: Circuit, a: string, b: string) => { const seen = new Set([a]); for (let n = -1; n < seen.size; ) { n = seen.size; for (const one of circuit.wires) { if (seen.has(one.a)) seen.add(one.b); if (seen.has(one.b)) seen.add(one.a); } if (n === seen.size) break; } return seen.has(b); };

describe("Z15-1: a screen whose contrast pin hangs on 5 V", { timeout: 120_000 }, () => {
  const pins = ["p.gnd m.vss m.rw m.k", "r.2 m.a", "p.d12 m.rs", "p.d11 m.e", "p.d5 m.d4", "p.d4 m.d5", "p.d3 m.d6", "p.d2 m.d7"];
  it.each([["last on the wire", "p.5v m.vdd r.1 m.v0"], ["in the middle of it", "p.5v m.v0 m.vdd r.1"]])("%s: the wire comes off first, and nothing else loses its power", async (_, plus) => {
    const { report, fixes } = offered(await withCode("p", codeOf("lcdWires"), { p: ["uno", { by: "code" }], m: ["lcdWires"], r: ["resistor", { ohms: 220 }] }, [plus, ...pins]));
    expect(report.findings.some((item) => item.id === "contrast:m")).toBe(true);
    const fix = fixes.find((item) => item.id.startsWith("contrast:m/"))!;
    expect(fix.text.key).toBe("circuit.fix.offThenJoin");
    expect([joined(fix.circuit, "m.v0", "m.vss"), joined(fix.circuit, "m.v0", "p.5v"), joined(fix.circuit, "m.vdd", "p.5v"), joined(fix.circuit, "r.1", "p.5v")]).toEqual([true, false, true, true]);
    expect(runTest(fix.circuit, "work").verdict).toBe("pass");
  });
});

describe("Z15-2 and Z15-3: a switch across the supply", { timeout: 120_000 }, () => {
  it("is not put into the power of a sensor", async () => {
    const { report, fixes } = offered(await withCode("p", codeOf("dht"), { p: ["uno", { by: "code" }], m: ["dht"], s: ["button"] }, ["p.5v m.vcc s.1", "p.gnd m.gnd", "p.gnd2 s.2", "p.d2 m.data"]));
    expect(report.findings.some((item) => item.id === "shortBy:s")).toBe(true);
    expect(fixes.filter((fix) => fix.id.endsWith("/inLine"))).toEqual([]);
  });
  it("names everything that goes behind the switch, not only the diode", () => {
    const circuit = wire("x", { b: ["aa", { cells: "4" }], s: ["switch"], d: ["diode"], m: ["motor"], r: ["resistor", { ohms: 220 }], l: ["led"] }, ["b.plus s.1 d.k m.1 r.1", "r.2 l.a", "m.2 s.2 d.a l.k b.minus"]);
    const fix = offered(circuit).fixes.find((item) => item.id === "shortBy:s/inLine")!;
    const said = JSON.stringify(fix.text.vars!.loads);
    for (const id of ["d", "m", "r"]) expect(said).toContain(`"part":"${id}"`);
    expect(runTest(fix.circuit, "work").verdict).toBe("pass");
  });
});

describe("Z15-4: a battery that is flat before a long round is over", { timeout: 240_000 }, () => {
  it("the sum itself: what comes first is taken first, and rounds that fit are counted whole", () => {
    // 2 Ah: two hours at 1 A, whatever the rest is. With the rest first, six hours more. At a round of 1 Ah exactly two of them.
    const share = (amps: number) => amps / 2;
    expect(through([[6 * 3600, 1], [18 * 3600, 0]], share, 1)).toBeCloseTo(2, 9);
    expect(through([[18 * 3600, 0], [6 * 3600, 1]], share, 1)).toBeCloseTo(20, 9);
    expect(through([[3600, 1], [3 * 3600, 0]], share, 0.75)).toBeCloseTo(4.5, 9);
    expect(through([[3600, 0]], share, 1)).toBe(Infinity);
  });
  const pulls = (loop: string) => withCode("u", `void setup() {\n  pinMode(3, OUTPUT);\n}\nvoid loop() {\n${loop}}\n`, { b: ["lithium", { ah: 2, most: 5, cells: "2" }], v: ["buck", { volts: 5 }], u: ["uno", { by: "code", usb: "no" }], y: ["solenoid"], q: ["nmos"], r: ["resistor", { ohms: 220 }], g: ["resistor", { ohms: 10000 }], d: ["diode", { model: "1N4007" }] },
    ["b.plus v.in y.1 d.k", "v.out u.5v", "b.minus v.gnd u.gnd q.s g.2", "y.2 d.a q.d", "u.d3 r.1", "r.2 q.g g.1"]);
  const hours = async (loop: string) => { const report = runTest(await pulls(loop), "battery"); return { report, hours: (report.numbers!.find((one) => one.label.key.endsWith("battery.hours"))!.value.vars!.n as { n: number }).n }; };
  it("six hours on and eighteen off lasts as long as always on; the other way round it lasts through the rest", async () => {
    const [on, off] = ["digitalWrite(3, HIGH); delay(21600000UL);", "digitalWrite(3, LOW); delay(64800000UL);"];
    const always = await hours("digitalWrite(3, HIGH); delay(1000);");
    const first = await hours(on + off);
    const last = await hours(off + on);
    expect(Math.abs(first.hours / always.hours - 1)).toBeLessThan(0.1);
    expect(last.hours).toBeGreaterThan(15);
    expect(last.hours).toBeLessThan(21);
    expect(JSON.stringify(first.report)).toContain("circuit.battery.roundLong");
  });
});

it("Z15-7: a light whose resistor is also measured is not told that it leads nowhere", { timeout: 60_000 }, async () => {
  const code = (test: string) => `void setup() {\n  pinMode(9, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(9, ${test});\n  delay(20);\n}\n`;
  const made = (test: string) => withCode("u", code(test), { u: ["uno", { by: "code" }], l: ["led"], r: ["resistor", { ohms: 220 }] }, ["u.d9 l.a", "l.k r.1 u.a0", "r.2 u.gnd"]);
  const report = runTest(await made("analogRead(A0) > 600"), "work");
  expect(JSON.stringify(report.findings)).not.toContain("noWayBack");
  // What it waits for is the pin that the code drives, not the one it measures with.
  expect(report.findings.find((item) => item.part === "l")!.text.vars!.pin).toEqual({ part: "u", pin: "d9" });
  expect(runTest(await made("HIGH"), "work").verdict).toBe("pass");
});

it("Z15-8: a one-wire resistor that is far too small is named whichever plus it goes to", { timeout: 120_000 }, async () => {
  const made = (ohms: number, to: string) => withCode("p", codeOf("wire1"), { p: ["uno", { by: "code" }], m: ["wire1"], r: ["resistor", { ohms }] }, [to === "p.5v" ? "p.5v m.vcc r.1" : `p.5v m.vcc`, ...(to === "p.5v" ? [] : [`${to} r.1`]), "p.gnd m.gnd", "p.d2 m.dq r.2"]);
  const strong = runTest(await made(100, "p.3v3"), "work").findings.find((item) => item.id.startsWith("module.pullStrong"))!;
  expect(strong.level).toBe("fail");
  expect((strong.text.vars!.now as { n: number }).n).toBeCloseTo(0.029, 3);
  expect(JSON.stringify(runTest(await made(4700, "p.3v3"), "work").findings)).not.toContain("pullStrong");
});

it("Z15-10: two rounds that are alike by luck are not taken for all of them", { timeout: 120_000 }, async () => {
  // A coin is thrown every two seconds: on for all of them, or off.
  const made = (loop: string) => withCode("u", `void setup() {\n  pinMode(9, OUTPUT);\n}\nvoid loop() {\n  ${loop}\n  delay(2000);\n}\n`, { b: ["nine"], u: ["uno", { by: "code", usb: "no" }], l: ["led"], r: ["resistor", { ohms: 220 }] }, ["b.plus u.vin", "b.minus u.gnd", "u.d9 r.1", "r.2 l.a", "l.k u.gnd2"]);
  const amps = async (loop: string) => (runTest(await made(loop), "battery").numbers![0].value.vars!.n as { n: number }).n;
  const [coin, on, off] = [await amps("digitalWrite(9, random(2) ? HIGH : LOW);"), await amps("digitalWrite(9, HIGH);"), await amps("digitalWrite(9, HIGH); delay(2); digitalWrite(9, LOW);")];
  const share = (coin - off) / (on - off);
  expect(share).toBeGreaterThan(0.25);
  expect(share).toBeLessThan(0.75);
});

describe("Z15-10: chance in a program does not take its battery answer away", { timeout: 240_000 }, () => {
  const lit = (setup: string, loop: string) => withCode("u", `void setup() {\n  ${setup}\n}\nvoid loop() {\n  ${loop}\n}\n`, { b: ["nine"], u: ["uno", { by: "code", usb: "no" }], l: ["led"], r: ["resistor", { ohms: 220 }] }, ["b.plus u.vin", "b.minus u.gnd", "u.d9 r.1", "r.2 l.a", "l.k u.gnd2"]);
  it.each([["a blink of any length", "pinMode(9, OUTPUT);", "digitalWrite(9, HIGH); delay(random(100, 2000)); digitalWrite(9, LOW); delay(random(100, 2000));"], ["a candle", "", "analogWrite(9, random(60, 255)); delay(random(20, 120));"]])("%s", async (_, setup, loop) => {
    const report = runTest(await lit(setup, loop), "battery");
    expect(report.verdict).toBe("pass");
    const n = (report.numbers!.find((one) => one.label.key.endsWith("battery.hours"))!.value.vars!.n as { n: number }).n;
    // Between a light that is always on and one that never is.
    const [most, least] = await Promise.all([["pinMode(9, OUTPUT); digitalWrite(9, LOW);", "delay(1000); digitalWrite(9, HIGH); delay(5); digitalWrite(9, LOW);"], ["pinMode(9, OUTPUT);", "digitalWrite(9, HIGH); delay(1000);"]].map(async ([a, b]) => (runTest(await lit(a, b), "battery").numbers!.find((one) => one.label.key.endsWith("battery.hours"))!.value.vars!.n as { n: number }).n));
    expect(n).toBeGreaterThan(least * 0.98);
    expect(n).toBeLessThan(most * 1.02);
  });
});
