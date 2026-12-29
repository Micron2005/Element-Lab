import { describe, expect, it } from "vitest";
import { drawCoils, closest, lapsThatFit } from "../board/coil";
import { brainsFor } from "../code/brains";
import { coded as program } from "./codeTesting";
import { wire } from "./doc";
import { Sim } from "./engine";
import { fixesFor } from "./fix";
import { runTest } from "./tests";
import type { Circuit } from "./types";

type Set = Record<string, number | string>;
type Parts = Record<string, [string, Set?]>;
const make = (parts: Parts, nets: string[]): Circuit => wire("x", parts, nets);
const R = (ohms: number): [string, Set] => ["resistor", { ohms }];
const bad = (circuit: Circuit) => runTest(circuit, "work").findings.filter((item) => item.level === "fail").map((item) => item.id);
const byCode = (circuit: Circuit): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => (part.kind === "uno" ? { ...part, options: { ...part.options, by: "code" } } : part)) });
const coded = (code: string, circuit: Circuit) => program(code, byCode(circuit));

describe("circuits that tip over by themselves", { timeout: 60_000 }, () => {
  it.each([[47000, 1e-5, 330, 0.546], [22000, 4.7e-5, 470, 1.23]])("two transistors that take turns, %d Ω and %d F", (rb, farads, rc, period) => {
    const circuit = make({ b: ["aa", { cells: "4" }], r1: R(rc), r2: R(rc), a: R(rb), e: R(rb), c1: ["cap", { farads, type: "can" }], c2: ["cap", { farads, type: "can" }], q1: ["npn"], q2: ["npn"], l1: ["led"], l2: ["led"] },
      ["b.plus r1.1 r2.1 a.1 e.1", "r1.2 l1.a", "r2.2 l2.a", "l1.k q1.c c1.1", "l2.k q2.c c2.1", "c1.2 a.2 q2.b", "c2.2 e.2 q1.b", "q1.e q2.e b.minus"]);
    const sim = new Sim(circuit);
    const flips: number[] = [];
    let was = false;
    sim.run(6, 1e6, () => { const on = sim.state("l1")!.read.light > 0.1; if (on && !was) flips.push(sim.t); was = on; });
    // The first one is what ngspice gives for the same circuit.
    expect(Math.abs((flips.at(-1)! - flips.at(-2)!) / period - 1)).toBeLessThan(0.05);
    expect(runTest(circuit, "work").verdict).toBe("pass");
  });
  it.each(["NAND", "NOR"])("a memory of two %s gates", (gate) => {
    const [hold, act] = gate === "NAND" ? ["b.plus", "b.minus"] : ["b.minus", "b.plus"];
    const circuit = make({ b: ["usb"], g: ["gate", { gate }], h: ["gate", { gate }], ca: ["cap"], cb: ["cap"], s1: ["button"], s2: ["button"], r1: R(10000), r2: R(10000), ra: R(330), la: ["led"], rb: R(330), lb: ["led"] },
      ["b.plus g.vcc h.vcc ca.1 cb.1", "b.minus g.gnd h.gnd ca.2 cb.2 la.k lb.k", `${hold} r1.1 r2.1`, `${act} s1.1 s2.1`, "r1.2 s1.2 g.a", "r2.2 s2.2 h.b", "g.y h.a ra.1", "h.y g.b rb.1", "ra.2 la.a", "rb.2 lb.a"]);
    expect(runTest(circuit, "work").verdict).toBe("pass");
  });
  it("a motor bridge of ordinary transistors turns both ways", () => {
    const at = (one: string, two: string) => make({ b: ["aa", { cells: "4" }], p1: ["pnp"], p2: ["pnp"], n1: ["npn"], n2: ["npn"], s1: ["button", { closed: one }], s2: ["button", { closed: two }], r1: R(470), r2: R(470), m: ["motor", { load: 2 }], ra: R(470), rb: R(470), n3: ["npn"], n4: ["npn"], rc: R(1000), rd: R(1000) },
      ["b.plus p1.e p2.e s1.1 s2.1", "b.minus n1.e n2.e n3.e n4.e", "s1.2 ra.1 rc.1", "ra.2 n2.b", "rc.2 n3.b", "n3.c r1.1", "r1.2 p1.b", "s2.2 rb.1 rd.1", "rb.2 n1.b", "rd.2 n4.b", "n4.c r2.1", "r2.2 p2.b", "p1.c n1.c m.1", "p2.c n2.c m.2"]);
    const sim = new Sim(at("no", "no"));
    const speeds = [["yes", "no"], ["no", "no"], ["no", "yes"], ["no", "no"]].map(([one, two]) => { sim.update(at(one, two)); sim.run(sim.t + 0.4, 1e6); return sim.state("m")!.read.rpm; });
    expect(speeds[0]).toBeGreaterThan(9000);
    expect(speeds[2]).toBeLessThan(-9000);
  });
});

describe("no common minus", { timeout: 60_000 }, () => {
  const blink = "void setup(){ pinMode(7, OUTPUT); }\nvoid loop(){ digitalWrite(7, HIGH); delay(300); digitalWrite(7, LOW); delay(300); }\n";
  const parts: Parts = { u: ["uno"], b: ["aa", { cells: "4" }], m: ["motor", { load: 2 }], d: ["schottky"], q: ["npn"], r: R(470) };
  const nets = ["b.plus m.1 d.k", "m.2 d.a q.c", "q.e b.minus", "u.d7 r.1", "r.2 q.b"];
  it("is seen through a resistor and a transistor, and joining them is the fix", async () => {
    const apart = await coded(blink, make(parts, nets));
    expect(bad(apart)).toContain("noGround:u:q");
    const report = runTest(apart, "work");
    const fixes = fixesFor(apart, "work", report);
    expect(fixes[0].id).toContain("joinGround");
    expect(runTest(fixes[0].circuit, "work").verdict).toBe("pass");
    expect(runTest(await coded(blink, make(parts, [...nets, "u.gnd b.minus"])), "work").verdict).toBe("pass");
  });
  it("is seen for a sensor with a battery of its own", async () => {
    const circuit = await coded("void setup(){ pinMode(9, OUTPUT); }\nvoid loop(){ digitalWrite(9, analogRead(A0) > 500 ? HIGH : LOW); delay(20); }\n", make({ u: ["uno"], b: ["aa", { cells: "2" }], a: ["ldr"], r0: R(10000), r: R(330), l: ["led"] }, ["b.plus a.1", "a.2 r0.1 u.a0", "r0.2 b.minus", "u.d9 r.1", "r.2 l.a", "l.k u.gnd"]));
    expect(bad(circuit)).toEqual(["noGround:b:u"]);
  });
});

describe("right as they are", { timeout: 60_000 }, () => {
  const lamp: Parts = { r: ["resistor", { ohms: 680, watts: "0.5" }], l: ["led"] };
  it.each<[string, Circuit]>([
    ["a regulator behind a diode, beside a relay", make({ b: ["bench", { volts: 12, most: 2 }], d0: ["diode"], u: ["reg5"], c1: ["cap", { farads: 1e-6 }], c2: ["cap"], y: ["relay"], q: ["npn"], s: ["button"], r1: R(1000), d: ["diode"], ...lamp }, ["b.plus d0.a y.com", "d0.k u.in c1.1", "u.out c2.1 y.c1 d.k s.1", "s.2 r1.1", "r1.2 q.b", "q.c y.c2 d.a", "q.e b.minus u.gnd c1.2 c2.2 l.k", "y.no r.1", "r.2 l.a"])],
    ["two P-MOSFETs back to back", make({ b: ["aa", { cells: "4" }], q1: ["pmos"], q2: ["pmos"], q: ["npn"], s: ["button"], r1: R(10000), r2: R(4700), r3: R(100000), ...lamp }, ["b.plus q1.d s.1", "q1.s q2.s r1.1", "q1.g q2.g r1.2 q.c", "s.2 r2.1", "r2.2 q.b r3.1", "q.e r3.2 b.minus l.k", "q2.d r.1", "r.2 l.a"])],
    ["a relay from the middle of two batteries", make({ a: ["aa", { cells: "4" }], b: ["aa", { cells: "4" }], y: ["relay"], q: ["npn"], r1: R(1000), s: ["button"], d: ["diode"], ...lamp }, ["a.minus q.e l.k", "a.plus b.minus y.c1 d.k s.1", "s.2 r1.1", "r1.2 q.b", "q.c y.c2 d.a", "b.plus y.com", "y.no r.1", "r.2 l.a"])],
    ["a regulator that lies beside it unused", make({ b: ["aa", { cells: "4" }], u: ["reg5"], ...lamp }, ["b.plus r.1", "r.2 l.a", "l.k b.minus"])],
    ["a light for the middle of a range", make({ b: ["usb"], a: R(10000), b2: R(10000), c: R(10000), u: ["compare"], v: ["compare"], ca: ["cap"], cb: ["cap"], p: R(4700), n: ["ntc"], rn: R(10000), q: ["npn"], rq: R(4700), r: R(330), l: ["led"] }, ["b.plus a.1 u.vp v.vp ca.1 cb.1 p.1 n.1 r.1", "a.2 b2.1 u.p", "b2.2 c.1 v.n", "c.2 b.minus u.vn v.vn ca.2 cb.2 rn.2 q.e", "n.2 rn.1 u.n v.p", "u.out v.out p.2 rq.1", "rq.2 q.b", "r.2 l.a", "l.k q.c"])],
  ])("%s", (_, circuit) => {
    expect(bad(circuit)).toEqual([]);
  });
});

describe("steppers", { timeout: 60_000 }, () => {
  const steps = "void setup(){ pinMode(2, OUTPUT); pinMode(3, OUTPUT); digitalWrite(3, WAY); }\nvoid loop(){ digitalWrite(2, HIGH); delay(2); digitalWrite(2, LOW); delay(2); }\n";
  const build = (split = false) => make({ u: ["uno"], b: ["bench", { volts: 12, most: 2 }], d: ["stepDriver", { limit: 0.35 }], s: ["stepper"], c: ["cap", { farads: 1e-4, type: "can" }], c2: ["cap"] },
    ["b.plus d.vmot c.1", "b.minus d.gnd c.2 d.gnd2 u.gnd d.en c2.2", "u.5v d.vdd c2.1", "d.reset d.sleep", "u.d2 d.step", "u.d3 d.dir", "d.a1 s.a1", "d.b2 s.b2", ...(split ? ["d.a2 s.a2", "d.b1 s.b1"] : ["d.b1 s.a2", "d.a2 s.b1"])]);
  it("go as far one way as the other", async () => {
    const [a, b] = await Promise.all(["HIGH", "LOW"].map(async (way) => { const circuit = await coded(steps.replace("WAY", way), build()); const sim = new Sim(circuit, 0.02, brainsFor(circuit)); sim.run(0.5, 1e6); return sim.state("s")!.read.angle; }));
    expect(Math.abs(a)).toBeGreaterThan(150);
    expect(Math.abs(a + b)).toBeLessThan(4);
  });
  it("with the ends of a coil on two outputs are told so, and which wires to swap", async () => {
    const circuit = await coded(steps.replace("WAY", "HIGH"), build(true));
    const report = runTest(circuit, "work");
    expect(report.findings.filter((item) => item.level === "fail").map((item) => item.id)).toContain("coilSplit:s");
    const fix = fixesFor(circuit, "work", report).find((item) => item.id.endsWith("swapPins"))!;
    expect(runTest(fix.circuit, "work").verdict).toBe("pass");
  });
});

it("wide tracks fit on a board with four layers", () => {
  const spec = { out: 90, hole: 34, count: 9, poles: 6, layers: 4 as const, space: 0.2, copper: 35, thick: 1, turns: 400 };
  const laps = [0.5, 0.6, 0.8, 1.2, 2].map((track) => lapsThatFit({ ...spec, track }));
  expect(laps).toEqual([...laps].sort((a, b) => b - a));
  expect(laps.at(-1)).toBeGreaterThan(1);
  expect(closest(drawCoils({ ...spec, track: 0.8, turns: laps[2] })!, 0.3)).toBeGreaterThanOrEqual(0.195);
});
