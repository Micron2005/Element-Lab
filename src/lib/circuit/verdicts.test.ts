import { describe, expect, it } from "vitest";
import { makePart, wire as join } from "./doc";
import { cleanCircuit, cut } from "./clean";
import { clock } from "./clock";
import { byWork } from "./clockTesting";
import { Sim } from "./engine";
import { findFixes, fixesFor } from "./fix";
import { starter } from "./starters";
import { runTest } from "./tests";
import type { Circuit } from "./types";
import { readAmount, takeFix, writeAmount } from "./view";

type Set = Record<string, number | string>;
const wire = (parts: Record<string, [string, Set?]>, wires: string[]) => join("x", parts, wires);
const verdicts = (circuit: Circuit) => (["work", "burn"] as const).map((id) => runTest(circuit, id).verdict);
const ids = (circuit: Circuit, test: "work" | "burn" = "work") => runTest(circuit, test).findings.filter((item) => item.level !== "ok").map((item) => item.id).join(" ");

describe("does not call a good circuit bad", { timeout: 30_000 }, () => {
  const LED = ["u.d9 r.1", "r.2 l.a", "l.k u.gnd"];
  it.each([[500, 50], [1000, 10], [5000, 90], [20000, 50]])("an LED on a pin pulsing at %d Hz, %d %%", (hz, duty) => {
    expect(verdicts(wire({ u: ["uno", { d9: "pwm", hz, duty }], r: ["resistor", { ohms: 330 }], l: ["led"] }, LED))).toEqual(["pass", "pass"]);
  });
  it("a motor pulsed through a transistor", () => {
    expect(verdicts(wire({ b: ["aa", { cells: "4" }], u: ["uno", { d9: "pwm" }], q: ["nmos", { model: "IRLZ44N" }], r: ["resistor", { ohms: 10000 }], m: ["motor"], d: ["schottky"] }, ["b.plus m.1", "m.2 q.d", "q.s b.minus", "u.d9 q.g", "r.1 q.g", "r.2 b.minus", "u.gnd b.minus", "d.k m.1", "d.a m.2"]))).toEqual(["pass", "pass"]);
  });
  it.each([90, 40])("a servo told to go to %d°", (angle) => {
    expect(runTest(wire({ b: ["aa", { cells: "4" }], u: ["pico", { gp15: "servo", angle }], s: ["servo"] }, ["b.plus s.plus", "b.minus s.minus", "u.gnd b.minus", "u.gp15 s.signal"]), "work").verdict).toBe("pass");
  });
  it("a light that takes its time", () => {
    const slow = wire({ b: ["aa", { cells: "4" }], r: ["resistor", { ohms: 100000 }], c: ["cap", { farads: 1e-4 }], q: ["nmos", { model: "IRLZ44N" }], s: ["resistor", { ohms: 330 }], l: ["led"] }, ["b.plus r.1", "r.2 c.1", "c.2 b.minus", "c.1 q.g", "q.s b.minus", "b.plus s.1", "s.2 l.a", "l.k q.d"]);
    expect(runTest(slow, "work").verdict).toBe("pass");
    // Slower still than the test can wait for. That says nothing about the circuit.
    slow.parts.find((part) => part.id === "c")!.values.farads = 0.01;
    expect(runTest(slow, "work")).toMatchObject({ verdict: "unknown", blame: "limit" });
  });
  it("a motor that is never switched, beside a transistor on the same plus", () => {
    const circuit = wire({ b: ["aa", { cells: "4" }], m: ["motor"], q: ["pnp"], r: ["resistor", { ohms: 1000 }], s: ["resistor", { ohms: 330 }], l: ["led"] }, ["b.plus m.1", "m.2 b.minus", "b.plus q.e", "q.b r.1", "r.2 b.minus", "q.c s.1", "s.2 l.a", "l.k b.minus"]);
    expect(ids(circuit)).not.toContain("noFlyback");
  });
  it("four transistors round a motor carry its kick themselves", () => {
    const circuit = wire({ b: ["aa", { cells: "4" }], m: ["motor"], h: ["pmos"], i: ["pmos"], j: ["nmos"], k: ["nmos"] }, ["b.plus h.s", "b.plus i.s", "b.minus j.s", "b.minus k.s", "h.d m.1", "j.d m.1", "i.d m.2", "k.d m.2", "h.g b.minus", "j.g b.minus", "i.g b.plus", "k.g b.plus"]);
    expect(ids(circuit)).not.toContain("noFlyback");
    // Two side by side on the minus side do not.
    expect(ids(wire({ b: ["aa", { cells: "4" }], m: ["motor"], j: ["nmos"], k: ["nmos"] }, ["b.plus m.1", "j.d m.2", "k.d m.2", "j.s b.minus", "k.s b.minus", "j.g b.plus", "k.g b.plus"]))).toContain("noFlyback");
  });
  it("a knob used with two legs", () => {
    expect(runTest(wire({ b: ["aa", { cells: "4" }], k: ["knob", { ohms: 1000 }], r: ["resistor", { ohms: 330 }], l: ["led"] }, ["b.plus k.1", "k.wiper r.1", "r.2 l.a", "l.k b.minus"]), "work").verdict).toBe("pass");
    expect(ids(wire({ b: ["aa", { cells: "4" }], k: ["knob"], l: ["led"] }, ["b.plus k.1", "k.2 l.a", "l.k b.minus"]))).toContain("loose:k.wiper");
  });
  it.each([["uno", "5v", 5], ["pico", "vbus", 5], ["pico", "3v3", 3.3], ["esp32", "3v3", 3.3]])("a %s fed on its %s pin", (kind, feed, volts) => {
    const led = { uno: "d9", pico: "gp15", esp32: "io23" }[kind]!;
    expect(verdicts(wire({ b: ["bench", { volts }], u: [kind, { usb: "no", [led]: "high" }], r: ["resistor", { ohms: 330 }], l: ["led"] }, [`b.plus u.${feed}`, "b.minus u.gnd", `u.${led} r.1`, "r.2 l.a", "l.k u.gnd"]))).toEqual(["pass", "pass"]);
  });
});

describe("does not call a bad circuit good", () => {
  const light = { r: ["resistor", { ohms: 330 }], l: ["led"] } as Record<string, [string, Set?]>;
  const shine = ["b.plus r.1", "r.2 l.a", "l.k b.minus"];
  it.each<[string, [string, Set?]]>([["USB", ["usb"]], ["a protected lithium cell", ["lithium"]]])("%s shorted by a button", (_, from) => {
    expect(verdicts(wire({ b: from, s: ["switch"], ...light }, ["b.plus s.1", "s.2 b.minus", ...shine]))).toEqual(["fail", "fail"]);
  });
  it("cells shorted through a fuse", () => {
    expect(verdicts(wire({ b: ["aa", { cells: "4" }], f: ["fuse"], s: ["switch"], ...light }, ["b.plus f.1", "f.2 s.1", "s.2 b.minus", ...shine]))).toEqual(["fail", "fail"]);
  });
  it.each<[string, [string, Set?], string]>([["a supply", ["usb"], "tripped:b"], ["a fuse", ["bench", { volts: 5, most: 3 }], "fuse:f"]])("a solenoid too much for %s", (_, from, id) => {
    const parts: Record<string, [string, Set?]> = { b: from, m: ["solenoid"], ...(id === "fuse:f" ? { f: ["fuse", { rated: 0.5 }] } : {}) };
    const circuit = wire(parts, id === "fuse:f" ? ["b.plus f.1", "f.2 m.1", "m.2 b.minus"] : ["b.plus m.1", "m.2 b.minus"]);
    expect(verdicts(circuit)).toEqual(["fail", "fail"]);
    expect(ids(circuit)).toContain(id);
  });
  it("a fuse that goes when the motor is held still has done its job", () => {
    const circuit = { ...wire({ b: ["bench", { volts: 6, most: 5 }], f: ["polyfuse", { rated: 0.3 }], m: ["motor"] }, ["b.plus f.1", "f.2 m.1", "m.2 b.minus"]) };
    circuit.tests = { ...circuit.tests, burn: { jam: true } };
    expect(verdicts(circuit)).toEqual(["pass", "pass"]);
  });
  it("too much asked of a board's 5 V pin", () => {
    expect(ids(wire({ u: ["uno"] }, ["u.5v u.gnd"]))).toContain("short:u");
    expect(runTest(wire({ u: ["uno"], r: ["resistor", { ohms: 5, watts: "5" }] }, ["u.5v r.1", "r.2 u.gnd"]), "burn").verdict).toBe("fail");
  });
  it.each(["buck", "boost"])("a %s shorted by a switch", (kind) => {
    expect(verdicts(wire({ b: ["bench", { volts: kind === "buck" ? 12 : 3.7, most: 10 }], u: [kind], s: ["switch"], ...light }, ["b.plus u.in", "b.minus u.gnd", "u.out s.1", "s.2 u.gnd", "u.out r.1", "r.2 l.a", "l.k u.gnd"]))).toEqual(["fail", "fail"]);
  });
  const on = (kind: string, feed: string, volts: number, usb = "yes", back = false) => wire({ b: ["bench", { volts }], u: [kind, { usb, ...(kind === "uno" ? { d9: "high" } : { gp15: "high" }) }], ...light }, [`b.${back ? "minus" : "plus"} u.${feed}`, `b.${back ? "plus" : "minus"} u.gnd`, `u.${kind === "uno" ? "d9" : "gp15"} r.1`, "r.2 l.a", "l.k u.gnd"]);
  it.each<[string, Circuit]>([
    ["60 V into VIN with USB in", on("uno", "vin", 60)], ["9 V into VSYS", on("pico", "vsys", 9)], ["9 V into VSYS backwards", on("pico", "vsys", 9, "yes", true)],
    ["9 V into 3V3", on("pico", "3v3", 9)], ["9 V into 3V3 without USB", on("pico", "3v3", 9, "no")], ["9 V into 5V", on("uno", "5v", 9)], ["−9 V into a pin", on("pico", "gp3", 9, "yes", true)],
  ])("%s", (_, circuit) => expect(verdicts(circuit)).toEqual(["fail", "fail"]));
  it("12 V into a gate fed with 5 V", () => {
    expect(verdicts(wire({ b: ["bench", { volts: 5 }], h: ["bench", { volts: 12 }], u: ["gate", { gate: "NOT" }], c: ["cap"], ...light }, ["b.plus u.vcc", "b.minus u.gnd", "h.minus b.minus", "h.plus u.a", "c.1 u.vcc", "c.2 u.gnd", ...shine]))).toEqual(["fail", "fail"]);
  });
  it("a bare lithium cell", () => expect(verdicts(wire({ b: ["lithium", { guard: "no" }], ...light }, shine))).toEqual(["fail", "fail"]));
  it("an ESP32 pin that can only listen", () => {
    const circuit = wire({ u: ["esp32", { io34: "high" }], ...light }, ["u.io34 r.1", "r.2 l.a", "l.k u.gnd"]);
    expect(runTest(circuit, "work").verdict).toBe("fail");
    expect(cleanCircuit(circuit)!.parts[0].options.io34).toBeUndefined();
  });
});

describe("gives advice that helps", () => {
  it("an output that can only pull down gets a resistor to plus", () => {
    const circuit = wire({ b: ["bench", { volts: 5 }], k: ["knob", { turn: 70 }], v: ["knob"], u: ["compare"], n: ["gate", { gate: "NOT" }], r: ["resistor", { ohms: 330 }], l: ["led"], c: ["cap"], d: ["cap"] }, ["b.plus k.1", "k.2 b.minus", "k.wiper u.p", "b.plus v.1", "v.2 b.minus", "v.wiper u.n", "b.plus u.vp", "b.minus u.vn", "u.out n.a", "b.plus n.vcc", "b.minus n.gnd", "n.y r.1", "r.2 l.a", "l.k b.minus", "c.1 b.plus", "c.2 b.minus"]);
    const report = runTest(circuit, "work");
    const floating = report.findings.find((item) => item.id === "floating:n.a")!;
    expect(floating.text.key).toBe("circuit.check.needsPullUp");
    const fix = fixesFor(circuit, "work", report).find((item) => item.finding === floating.id);
    expect(fix?.text.key).toBe("circuit.fix.pullUp");
  });
  it.each(["led", "blink", "motor", "driver"] as const)("finds whichever wire was taken away: %s", (name) => {
    const whole = starter(name, "x");
    for (const wire of whole.wires) {
      const gap = cut(whole, wire.id);
      const report = runTest(gap, "work");
      if (report.verdict === "pass") continue;
      const fixes = fixesFor(gap, "work", report);
      expect(fixes.some((fix) => runTest(fix.circuit, "work").verdict === "pass"), `${wire.a} ${wire.b}`).toBe(true);
    }
  }, 40000);
  it("a fix is never lost for want of room", () => {
    const bare = wire({ b: ["nine"], l: ["led"] }, ["b.plus l.a", "l.k b.minus"]);
    const full = { ...bare, parts: [...bare.parts, ...Array.from({ length: 58 }, (_, k) => makePart("resistor", [], { id: `x${k}` }))] };
    for (const fix of fixesFor(full, "burn", runTest(full, "burn"))) expect(cleanCircuit(fix.circuit)!.parts).toHaveLength(fix.circuit.parts.length);
    const more = { ...full, parts: [...full.parts, makePart("resistor", [], { id: "y" })] };
    expect(takeFix(full, more)).toBe(full);
  });
  it("stops in time, and says that it ran out of it", () => {
    const parts: Record<string, [string, Set?]> = { b: ["nine"], l: ["led"], s0: ["switch"], s1: ["switch"], s2: ["switch"], s3: ["switch"] };
    const wires = ["b.plus l.a", "l.k b.minus"];
    for (let k = 0; k < 6; k += 1) {
      Object.assign(parts, { [`u${k}`]: ["timer"], [`a${k}`]: ["resistor", { ohms: 1000 }], [`e${k}`]: ["resistor", { ohms: 10000 }], [`c${k}`]: ["cap", { farads: 1e-7 }], [`r${k}`]: ["resistor", { ohms: 1000 }], [`d${k}`]: ["led"] });
      const plus = k < 4 ? `s${k}.2` : "b.plus";
      if (k < 4) wires.push(`b.plus s${k}.1`);
      wires.push(`${plus} u${k}.vcc`, `${plus} u${k}.reset`, `u${k}.gnd b.minus`, `${plus} a${k}.1`, `a${k}.2 u${k}.dis`, `u${k}.dis e${k}.1`, `e${k}.2 u${k}.thr`, `u${k}.thr u${k}.trig`, `u${k}.trig c${k}.1`, `c${k}.2 b.minus`, `u${k}.out r${k}.1`, `r${k}.2 d${k}.a`, `d${k}.k b.minus`);
    }
    const circuit = wire(parts, wires);
    // On a clock that counts work, not seconds, so that a busy machine changes nothing.
    byWork((spent) => {
      const report = runTest(circuit, "work", clock.now() + 3000);
      expect(spent()).toBeLessThan(5000);
      expect(report.verdict).not.toBe("pass");
      const { fixes, ranOut } = findFixes(circuit, "work", report, 1500);
      expect(spent()).toBeLessThan(8000);
      expect(fixes.length > 0 || ranOut).toBe(true);
    });
  }, 20000);
});

describe("amounts as people write them", () => {
  it("thousands", () => {
    expect(["1,000", "10,000", "1,000,000", "4.700", "0,330", "2,2", "1,234k"].map((text) => readAmount(text))).toEqual([1000, 10000, 1e6, 4.7, 0.33, 2.2, 1234]);
    expect(["10.000", "1.000.000", "0.330", "2.2"].map((text) => readAmount(text, "es"))).toEqual([10000, 1e6, 0.33, 2.2]);
  });
  it("what the box shows is read back the same", () => { for (const locale of ["en", "es"]) for (const value of [1.234, 9.999, 1234, 4700, 0.123, 1e-7]) expect(readAmount(writeAmount(value, locale), locale)).toBeCloseTo(value, 12); });
});

describe("names the part that is the wrong way round, and puts it right", { timeout: 30_000 }, () => {
  const SWITCHED = { b: ["usb"], s: ["button"], p: ["resistor", { ohms: 10000 }], m: ["motor"], d: ["schottky"] } as Record<string, [string, Set?]>;
  const LAMP = { b: ["bench", { volts: 9 }], u: ["reg5"], r: ["resistor", { ohms: 330 }], l: ["led"], c: ["cap"], e: ["cap"] } as Record<string, [string, Set?]>;
  const joins = (into: string, out: string) => [`b.plus u.${into} c.1`, "b.minus u.gnd l.k c.2 e.2", "r.2 l.a", `u.${out} e.1 r.1`];
  it.each([
    ["regTurned:u", "Out", LAMP, joins("out", "in")],
    ["fetTurned:q", "Source", { ...SWITCHED, q: ["nmos"] }, ["b.plus s.1 m.1 d.k", "s.2 q.g p.1", "q.s m.2 d.a", "q.d b.minus p.2"]],
    ["fetTurned:q", "Source", { ...SWITCHED, q: ["pmos"] }, ["b.plus q.d p.1", "s.1 q.g p.2", "q.s m.1 d.k", "m.2 d.a s.2 b.minus"]],
    ["diodeTurned:d", "swap", { ...SWITCHED, q: ["nmos"] }, ["b.plus s.1 m.1 d.a", "s.2 q.g p.1", "q.d m.2 d.k", "q.s b.minus p.2"]],
  ] as [string, string, Record<string, [string, Set?]>, string[]][])("%s", (id, key, parts, wires) => {
    const circuit = wire(parts, wires);
    const report = runTest(circuit, "work");
    expect([report.verdict, report.findings[0].id]).toEqual(["fail", id]);
    const [fix] = findFixes(circuit, "work", report, 4000).fixes;
    expect(fix.text.key).toContain(key);
    expect(runTest(fix.circuit, "work").verdict).toBe("pass");
  });
  it("but not a MOSFET that guards against a battery put in backwards", () => {
    expect(verdicts(wire({ b: ["aa", { cells: "4" }], q: ["pmos"], r: ["resistor", { ohms: 330 }], l: ["led"] }, ["b.plus q.d", "q.s r.1", "r.2 l.a", "l.k q.g b.minus"]))).toEqual(["pass", "pass"]);
  });
  it("a knob at the end of its way is no missing wire", () => {
    const circuit = wire({ b: ["usb"], k: ["knob", { turn: 0 }], q: ["nmos"], r: ["resistor", { ohms: 330 }], l: ["led"] }, ["b.plus k.2 r.1", "r.2 l.a", "l.k q.d", "k.wiper q.g", "k.1 q.s b.minus"]);
    const { fixes } = findFixes(circuit, "work", runTest(circuit, "work"), 4000);
    expect(fixes.map((fix) => fix.text.key)).toEqual(["circuit.fix.turnTo"]);
  });
  it("a fuse that is too small gets a bigger one, and the power is never just taken away", () => {
    const circuit = wire({ b: ["aa", { cells: "4" }], f: ["fuse", { rated: 0.1 }], m: ["motor"] }, ["b.plus f.1", "f.2 m.1", "m.2 b.minus"]);
    for (const test of ["work", "burn"] as const) expect(findFixes(circuit, test, runTest(circuit, test), 4000).fixes.map((fix) => fix.text.key)).toEqual(["circuit.fix.biggerFuse"]);
  });
  it.each(["reg5", "reg33", "buck", "boost"])("a %s joined any way round never makes volts out of nothing", (kind) => {
    for (const [x, y, z] of [["gnd", "out", "in"], ["out", "in", "gnd"], ["in", "gnd", "out"], ["gnd", "in", "out"], ["out", "gnd", "in"]]) {
      const sim = new Sim(wire({ b: ["bench", { volts: 5 }], u: [kind], r: ["resistor", { ohms: 1000 }] }, [`b.plus u.${x} r.1`, `b.minus u.${y} r.2`, `u.${z}`].slice(0, 2)), 1e-3);
      sim.run(0.05);
      expect(Math.max(...sim.state("u")!.volts.map(Math.abs))).toBeLessThan(15);
    }
  });
});
