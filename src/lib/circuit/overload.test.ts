import { describe, expect, it } from "vitest";
import { coded as program } from "./codeTesting";
import { wire } from "./doc";
import { fixesFor } from "./fix";
import { runTest } from "./tests";
import type { Circuit, TestId } from "./types";

type Set = Record<string, number | string>;
const make = (parts: Record<string, [string, Set?]>, nets: string[]): Circuit => wire("x", parts, nets);
const R = (ohms: number): [string, Set] => ["resistor", { ohms }];
const coded = (code: string, circuit: Circuit) => program(code, { ...circuit, parts: circuit.parts.map((part) => (part.kind === "uno" ? { ...part, options: { ...part.options, by: "code" } } : part)) });
/** The names of the fixes that leave nothing wrong. */
function cures(circuit: Circuit, test: TestId = "work") {
  const report = runTest(circuit, test);
  expect(report.verdict).toBe("fail");
  return fixesFor(circuit, test, report).filter((fix) => runTest(fix.circuit, test).verdict === "pass").map((fix) => fix.id.split("/")[1]);
}

describe("a way out for parts that get too much", { timeout: 60_000 }, () => {
  it("offers a stronger switch and a stronger button", () => {
    const slide = make({ b: ["aa", { cells: "4" }], s: ["switch"], m: ["motor"], d: ["schottky"] }, ["b.plus s.1", "s.2 m.1 d.k", "m.2 d.a b.minus"]);
    expect(fixesFor(slide, "burn", runTest(slide, "burn")).map((fix) => fix.id)).toContain("limit:s:amps/strongerSwitch");
    expect(cures(make({ b: ["aa", { cells: "4" }], s: ["button"], k: ["relay"], d: ["schottky"], r: R(330), l: ["led"] }, ["b.plus s.1 k.com", "s.2 k.c1 d.k", "k.c2 d.a l.k b.minus", "k.no r.1", "r.2 l.a"]))).toEqual(["strongerSwitch"]);
  });
  it("offers the resistor that is missing before a base, once", () => {
    expect(cures(make({ b: ["aa", { cells: "4" }], s: ["button"], q: ["npn"], r: R(330), l: ["led"] }, ["b.plus s.1 r.1", "s.2 q.b", "r.2 l.a", "l.k q.c", "q.e b.minus"]))).toEqual(["baseResistor"]);
  });
  it("spares a light sensor", () => {
    expect(cures(make({ b: ["nine"], p: ["ldr", { light: 20000 }], l: ["led"] }, ["b.plus p.1", "p.2 l.a", "l.k b.minus"]))).toContain("addResistor");
  });
  it("feeds an amplifier 5 V when 9 V is too much", () => {
    expect(cures(make({ b: ["nine"], o: ["opamp"], c: ["cap", { farads: 1e-7 }], k: ["knob", { ohms: 10000, turn: 30 }], r: R(330), l: ["led"] }, ["b.plus k.1 o.vp c.1", "k.wiper o.p", "o.out o.n r.1", "r.2 l.a", "l.k k.2 o.vn c.2 b.minus"]))).toEqual(["ownFive"]);
  });
  it("offers a smaller knob when it lets too little through", () => {
    expect(cures(make({ b: ["aa", { cells: "2" }], k: ["knob", { ohms: 1e6, turn: 90 }], r: R(100), l: ["led"] }, ["b.plus r.1", "r.2 k.1", "k.wiper l.a", "l.k b.minus"]))).toEqual(["smallerKnob"]);
  });
  it("does not call the OFF button of a soft switch useless", () => {
    const report = runTest(make({ b: ["aa", { cells: "4" }], q: ["pmos"], n: ["npn"], g: R(100000), p: R(47000), k: R(100000), on: ["button"], off: ["button"], r: R(330), l: ["led"] },
      ["b.plus q.s g.1", "q.g g.2 n.c on.1", "q.d r.1 p.1", "p.2 n.b k.1 off.1", "r.2 l.a", "l.k k.2 off.2 on.2 n.e b.minus"]), "work");
    expect([report.verdict, report.findings.filter((item) => item.level === "warn")]).toEqual(["pass", []]);
  });
});

describe("a board and a higher voltage", { timeout: 90_000 }, () => {
  const blink = "void setup() { pinMode(7, OUTPUT); }\nvoid loop() { digitalWrite(7, HIGH); delay(300); digitalWrite(7, LOW); delay(300); }\n";
  it("sees that a pin of 5 V cannot switch off a P-MOSFET on 9 V, and puts a transistor in between", async () => {
    const circuit = await coded(blink, make({ u: ["uno"], b: ["nine"], p: ["pmos", { model: "IRF9540N" }], a: R(1000), g: R(10000), r: R(470), l: ["led"] },
      ["b.plus p.s g.1", "g.2 p.g a.1", "u.d7 a.2", "u.gnd b.minus l.k", "p.d r.1", "r.2 l.a"]));
    const report = runTest(circuit, "work");
    expect(report.findings.filter((item) => item.level === "fail").map((item) => item.id)).toEqual(["limit:u:pinVolts", "neverOff:p"]);
    const fix = fixesFor(circuit, "work", report).find((item) => item.id.endsWith("npnBetween"))!;
    expect(runTest(fix.circuit, "work").verdict).toBe("pass");
  });
  it("brings a signal down for a pin that cannot take it", async () => {
    const circuit = await coded("void setup() { pinMode(9, OUTPUT); pinMode(2, INPUT); }\nvoid loop() { digitalWrite(9, digitalRead(2)); }\n", make({ u: ["uno"], b: ["nine"], s: ["button"], d: R(10000), r: R(330), l: ["led"] },
      ["b.plus s.1", "s.2 u.d2 d.1", "d.2 b.minus l.k u.gnd", "u.d9 r.1", "r.2 l.a"]));
    expect(cures(circuit)).toContain("divider");
  });
});
