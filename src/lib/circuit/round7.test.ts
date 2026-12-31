import { describe, expect, it } from "vitest";
import { build } from "../code/testing";
import { brainsFor, programs } from "../code/brains";
import { check } from "../python/check";
import { tr } from "../i18n";
import { checkWiring } from "./check";
import { wire } from "./doc";
import { Sim } from "./engine";
import { fixesFor } from "./fix";
import { graphOf } from "./graph";
import { runTest } from "./tests";
import type { Circuit } from "./types";

type Set = Record<string, number | string>;
type Parts = Record<string, [string, Set?]>;
const W = (parts: Parts, nets: string[]): Circuit => wire("x", parts, nets);
const R = (ohms: number, watts = "0.25"): [string, Set] => ["resistor", { ohms, watts }];
const uno: [string, Set] = ["uno", { by: "code" }];
const pico: [string, Set] = ["pico", { by: "code" }];
const esp: [string, Set] = ["esp32", { by: "code" }];
async function coded(code: string, circuit: Circuit): Promise<Circuit> {
  const python = circuit.parts.some((part) => part.kind === "esp32" || part.kind === "pico");
  programs.set(code, (python ? check(code) : await build(code)).program!);
  return { ...circuit, parts: circuit.parts.map((part) => (part.id === "u" ? { ...part, code } : part)) };
}
const told = (circuit: Circuit, test: "work" | "burn" = "work") => { const report = runTest(circuit, test); return { verdict: report.verdict, blame: report.blame, headline: report.headline, ids: report.findings.filter((item) => item.level !== "ok").map((item) => item.id), findings: report.findings }; };
/** Every fix that is offered, by what it does, with the circuit it makes and what the test says of that. */
const offered = (circuit: Circuit, ms?: number) => fixesFor(circuit, "work", runTest(circuit, "work"), ms).map((fix) => ({ key: fix.id.split("/")[1], text: fix.text, circuit: fix.circuit, after: told(fix.circuit) }));
const together = (circuit: Circuit, a: string, b: string) => { const graph = graphOf(circuit); const net = (ref: string) => graph.netOf(ref.split(".")[0], ref.split(".")[1]); return net(a) !== undefined && net(a) === net(b); };
/** The parts of one kind that a fix added. */
const added = (before: Circuit, after: Circuit, kind: string) => after.parts.filter((part) => part.kind === kind && !before.parts.some((old) => old.id === part.id));
const blink = (pin: number, ms = 400) => `void setup() { pinMode(${pin}, OUTPUT); }\nvoid loop() { digitalWrite(${pin}, HIGH); delay(${ms}); digitalWrite(${pin}, LOW); delay(${ms}); }\n`;
const python = (pin: number, ms = 400) => `from machine import Pin\nimport time\np = Pin(${pin}, Pin.OUT)\nwhile True:\n    p.value(1)\n    time.sleep_ms(${ms})\n    p.value(0)\n    time.sleep_ms(${ms})\n`;
const sweep = (extra = "", wait = 600) => `#include <Servo.h>\nServo s;\nvoid setup() { ${extra}s.attach(9); }\nvoid loop() { s.write(20); delay(${wait}); s.write(160); delay(${wait}); ${extra ? "int v = analogRead(A0);" : ""} }\n`;
const pySweep = (pin: number, ms = 600, first = "") => `from machine import Pin, PWM\nimport time\n${first}s = PWM(Pin(${pin}))\ns.freq(50)\ndef go(a):\n    s.duty_u16(int((500 + a * 2000 / 180) * 65535 / 20000))\nwhile True:\n    go(20)\n    time.sleep_ms(${ms})\n    go(160)\n    time.sleep_ms(${ms})\n`;

describe("a converter fed by something too weak for it", () => {
  const cases: [string, Circuit, string, string][] = [
    ["a coin cell, stepped up to 5 V for a motor", W({ b: ["coin"], g: ["boost", { volts: 5 }], m: ["motor"] }, ["b.plus g.in", "g.out m.1", "m.2 g.gnd b.minus"]), "limit:b:supply", "b"],
    ["a coin cell, stepped up to 5 V for three white lights", W({ b: ["coin"], g: ["boost", { volts: 5 }], r1: R(100), r2: R(100), r3: R(100), l1: ["led", { colour: "white" }], l2: ["led", { colour: "white" }], l3: ["led", { colour: "white" }] }, ["b.plus g.in", "g.out r1.1 r2.1 r3.1", "r1.2 l1.a", "r2.2 l2.a", "r3.2 l3.a", "l1.k l2.k l3.k g.gnd b.minus"]), "limit:b:supply", "b"],
    ["a bench supply of 3.7 V and 0.2 A, stepped up to 9 V for 100 Ω", W({ b: ["bench", { volts: 3.7, most: 0.2 }], g: ["boost", { volts: 9 }], r: R(100, "5") }, ["b.plus g.in", "g.out r.1", "r.2 g.gnd b.minus"]), "dropsOut:g", "b"],
    ["a bench supply of 12 V and 0.05 A, stepped down to 5 V for 10 Ω", W({ b: ["bench", { volts: 12, most: 0.05 }], g: ["buck", { volts: 5 }], r: R(10, "5") }, ["b.plus g.in", "g.out r.1", "r.2 g.gnd b.minus"]), "dropsOut:g", "b"],
  ];
  it.each(cases)("always has an answer, and it names the supply: %s", (_, circuit, id, supply) => {
    const found = told(circuit);
    expect(found.verdict).toBe("fail");
    expect(found.ids).toContain(id);
    const finding = found.findings.find((item) => item.id === id)!;
    expect(JSON.stringify([finding.text.vars, found.headline.vars])).toContain(`"part":"${supply}"`);
    // And it can be watched live without the sums giving up.
    const sim = new Sim(circuit, 0.02);
    expect(() => sim.run(1, 2e6)).not.toThrow();
  });
  it("cuts out below what the module needs and starts again, as a real one does", () => {
    const circuit = W({ b: ["bench", { volts: 3.7, most: 0.2 }], g: ["boost", { volts: 9 }], r: R(100, "5") }, ["b.plus g.in", "g.out r.1", "r.2 g.gnd b.minus"]);
    const sim = new Sim(circuit, 0.02);
    let [least, off, on] = [Infinity, 0, 0];
    for (let t = 0.02; t <= 1; t += 0.005) { sim.run(t, 2e6); const read = sim.state("g")!.read; least = Math.min(least, read.volts); if (read.low) off += 1; else on += 1; }
    expect(sim.state("g")!.read.cuts).toBeGreaterThan(2);
    // It is off for part of the time and trying for the rest. Between tries the load only gets what comes straight through from the supply.
    expect(off).toBeGreaterThan(10);
    expect(on).toBeGreaterThan(10);
    expect(least).toBeLessThan(3.7);
    // It starts at 2 V and stops a little below that, so it does not chatter at the edge.
    expect(sim.state("g")!.read.starts).toBe(2);
  });
  it("still works from a supply that is strong enough", () => {
    expect(told(W({ b: ["bench", { volts: 3.7, most: 0.3 }], g: ["boost", { volts: 9 }], r: R(100, "5") }, ["b.plus g.in", "g.out r.1", "r.2 g.gnd b.minus"])).ids).not.toContain("dropsOut:g");
    expect(told(W({ b: ["bench", { volts: 12, most: 1 }], g: ["buck", { volts: 5 }], r: R(10, "5") }, ["b.plus g.in", "g.out r.1", "r.2 g.gnd b.minus"])).ids).not.toContain("dropsOut:g");
  });
});

describe("a servo fed through something that a pin only listens to or switches", { timeout: 60_000 }, () => {
  const feeds: [string, Parts, string[]][] = [
    ["a PNP transistor from 5 V", { q: ["pnp"], rb: R(1000) }, ["u.5v q.e", "q.c s.plus u.a0", "u.d8 rb.1", "rb.2 q.b"]],
    ["a P-MOSFET from 5 V", { q: ["pmos"], rp: R(10000) }, ["u.5v q.s rp.1", "q.d s.plus u.a0", "u.d8 q.g rp.2"]],
    ["a switch from 5 V", { k: ["switch", { on: 1 }] }, ["u.5v k.1", "k.2 s.plus u.a0"]],
    ["a diode from 5 V", { d: ["schottky"] }, ["u.5v d.a", "d.k s.plus u.a0"]],
    ["a fuse from 5 V", { f: ["polyfuse"] }, ["u.5v f.1", "f.2 s.plus u.a0"]],
  ];
  it.each(feeds)("is not said to be fed by the pin that reads its supply: %s", (_, parts, nets) => {
    const circuit = W({ u: uno, s: ["servo"], ...parts }, ["u.d9 s.signal", "u.gnd s.minus", ...nets]);
    expect(checkWiring(circuit).map((item) => item.id)).not.toContain("fedByPin:s");
  });
  it("is still said of one that has nothing but a pin to feed it", () => {
    for (const nets of [["s.plus u.d8"], ["s.plus u.d8 d.k", "d.a u.d7"], ["s.plus u.d8 r.1", "r.2 u.5v"]]) {
      const circuit = W({ u: uno, s: ["servo"], d: ["schottky"], r: R(1000) }, ["u.d9 s.signal", "u.gnd s.minus", ...nets]);
      expect(checkWiring(circuit).map((item) => item.id)).toContain("fedByPin:s");
    }
  });
  it("works through a PNP transistor that a pin turns on, with another pin that reads the switched 5 V", async () => {
    const circuit = await coded(sweep("pinMode(8, OUTPUT); digitalWrite(8, LOW); "), W({ u: uno, s: ["servo"], q: ["pnp"], rb: R(1000) }, ["u.d9 s.signal", "u.5v q.e", "q.c s.plus u.a0", "u.d8 rb.1", "rb.2 q.b", "u.gnd s.minus"]));
    expect(told(circuit)).toMatchObject({ verdict: "pass", ids: [] });
  });
});

describe("loads straight on a pin that get a transistor", { timeout: 120_000 }, () => {
  it("two relays on one pin both go below one transistor, and the fix names both", async () => {
    const circuit = await coded(python(15), W({ u: pico, k: ["relay"], k2: ["relay"], r: R(330), l: ["led"], r2: R(330), l2: ["led"] }, ["u.gp15 k.c1 k2.c1", "k.c2 k2.c2 u.gnd l.k l2.k", "u.vbus k.com k2.com", "k.no r.1", "r.2 l.a", "k2.no r2.1", "r2.2 l2.a"]));
    const fixes = offered(circuit).filter((fix) => fix.after.verdict === "pass");
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) {
      expect(fix.key).toMatch(/^(npn|fet)Low(All|Each)$/);
      expect(JSON.stringify(fix.text.vars)).toContain('"part":"k"');
      expect(JSON.stringify(fix.text.vars)).toContain('"part":"k2"');
      for (const relay of ["k", "k2"]) {
        // Neither is across the supply for good: each has its low end on a transistor, not on minus.
        expect(together(fix.circuit, `${relay}.c1`, "u.vbus")).toBe(true);
        expect(together(fix.circuit, `${relay}.c2`, "u.gnd")).toBe(false);
        expect(added(circuit, fix.circuit, "npn").some((npn) => together(fix.circuit, `${relay}.c2`, `${npn.id}.c`))).toBe(true);
      }
      // And both pull in and let go with the pin.
      const sim = new Sim(fix.circuit, 0.02, brainsFor(fix.circuit));
      const seen: Record<string, number[]> = { k: [], k2: [] };
      for (let t = 0.1; t <= 1.7; t += 0.1) { sim.run(t, 3e6); for (const relay of ["k", "k2"]) seen[relay].push(sim.state(relay)!.read.pulled); }
      for (const relay of ["k", "k2"]) { expect(seen[relay]).toContain(1); expect(seen[relay]).toContain(0); }
    }
    for (const lang of ["en", "es"] as const) expect(tr(lang, "circuit.fix.npnLowAll", { pin: "P", parts: "A + B", to: "T", diode: "" })).toContain("A + B");
  });
  it("leaves on the pin what was only there to show it or to hold it low", async () => {
    const circuit = await coded(python(15, 1500), W({ u: pico, m: ["motor"], r: R(330), l: ["led"], rp: R(10000), c: ["cap", { farads: 1e-7 }] }, ["u.gp15 m.1 r.1 rp.1 c.1", "r.2 l.a", "m.2 u.gnd l.k rp.2 c.2"]));
    const fixes = offered(circuit).filter((fix) => fix.after.verdict === "pass");
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) {
      expect(together(fix.circuit, "m.1", "u.vbus")).toBe(true);
      // The light and the resistor to minus stay on the pin. The capacitor across the motor goes with the motor.
      expect(together(fix.circuit, "r.1", "u.gp15")).toBe(true);
      expect(together(fix.circuit, "r.1", "u.vbus")).toBe(false);
      expect(together(fix.circuit, "rp.1", "u.gp15")).toBe(true);
      expect(together(fix.circuit, "rp.2", "u.gnd")).toBe(true);
      expect(together(fix.circuit, "c.1", "m.1")).toBe(true);
      expect(together(fix.circuit, "c.2", "m.2")).toBe(true);
      expect(together(fix.circuit, "m.2", "u.gnd")).toBe(false);
    }
  });
});

describe("a servo that never gets where it is told", { timeout: 120_000 }, () => {
  it("is not said to work when its supply gives way each time it moves, and the supply is named", async () => {
    const circuit = await coded(sweep(), W({ u: uno, b: ["bench", { volts: 5, most: 0.1 }], s: ["servo"] }, ["u.d9 s.signal", "b.plus s.plus", "u.gnd s.minus b.minus"]));
    const found = told(circuit);
    expect(found).toMatchObject({ verdict: "fail", blame: "design" });
    expect(found.ids).toContain("givesWay:s");
    const finding = found.findings.find((item) => item.id === "givesWay:s")!;
    expect(finding.text).toMatchObject({ key: "circuit.why.givesWay", vars: { from: { part: "b" } } });
    // A supply that can give what a moving servo takes puts it right.
    expect(offered(circuit).filter((fix) => fix.after.verdict === "pass").map((fix) => fix.key)).toContain("benchAmps");
  });
  it("names the part in the way when that is what takes the voltage", () => {
    const circuit = W({ u: pico, r: R(10, "1"), s: ["servo"] }, ["u.gp15 s.signal", "u.vbus r.1", "r.2 s.plus", "u.gnd s.minus"]);
    return coded(pySweep(15), circuit).then((ready) => {
      const found = told(ready);
      expect(found.verdict).toBe("fail");
      expect(found.findings.find((item) => item.id === "givesWay:s")?.text).toMatchObject({ key: "circuit.why.givesWayVia", vars: { via: { part: "r" } } });
    });
  });
  it("blames the code, not the supply, when the code leaves it too little time", async () => {
    const circuit = await coded(pySweep(15, 60).replace("go(20)", "go(0)").replace("go(160)", "go(180)"), W({ u: pico, s: ["servo"] }, ["u.gp15 s.signal", "u.vbus s.plus", "u.gnd s.minus"]));
    const found = told(circuit);
    expect(found.verdict).toBe("fail");
    expect(found.ids).toContain("code.tooFast:s");
    expect(found.ids).not.toContain("givesWay:s");
    expect(found.findings.find((item) => item.id === "code.tooFast:s")?.where).toBe("code");
  });
  it("works with time enough and a supply that holds", async () => {
    const circuit = await coded(pySweep(15), W({ u: pico, s: ["servo"] }, ["u.gp15 s.signal", "u.vbus s.plus", "u.gnd s.minus"]));
    expect(told(circuit)).toMatchObject({ verdict: "pass", ids: [] });
  });
});

describe("a board on its cable that has no pin marked 5 V", { timeout: 120_000 }, () => {
  it("feeds a servo from the pin its cable feeds, not from 3.3 V", async () => {
    const circuit = await coded(pySweep(13, 600, "e = Pin(5, Pin.OUT)\ne.value(1)\n"), W({ u: esp, s: ["servo"] }, ["u.io13 s.signal", "u.io5 s.plus", "u.gnd s.minus"]));
    const found = told(circuit);
    expect(found.findings.find((item) => item.id === "fedByPin:s")?.text).toMatchObject({ key: "circuit.check.fedByPinFive", vars: { to: { part: "u", pin: "vin" } } });
    const fixes = offered(circuit);
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) { expect(fix.after.ids).not.toContain("tooLittle:s"); expect(together(fix.circuit, "s.plus", "u.vin")).toBe(true); expect(fix.after.verdict).toBe("pass"); }
  });
  it("joins a servo whose + was forgotten to that pin", async () => {
    const fixes = offered(await coded(pySweep(13), W({ u: esp, s: ["servo"] }, ["u.io13 s.signal", "u.gnd s.minus"])));
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) { expect(together(fix.circuit, "s.plus", "u.vin")).toBe(true); expect(fix.after.verdict).toBe("pass"); }
  });
  it("gives a motor on a pin its transistor, fed from that pin", async () => {
    const fixes = offered(await coded(python(4, 1500), W({ u: esp, m: ["motor"] }, ["u.io4 m.1", "m.2 u.gnd"]))).filter((fix) => fix.after.verdict === "pass");
    expect(fixes.map((fix) => fix.key)).toContain("npnLowDiode");
    for (const fix of fixes) expect(together(fix.circuit, "m.1", "u.vin")).toBe(true);
  });
  it("says in both languages which pin gives the 5 V", () => {
    for (const lang of ["en", "es"] as const) {
      expect(tr(lang, "circuit.check.fedByPinFive", { pin: "P", from: "F", to: "VIN" })).toMatch(/VIN .*5 V/);
      expect(tr(lang, "circuit.check.fedByPinFive", { pin: "P", from: "F", to: "VIN" })).not.toMatch(/3[.,]3/);
    }
  });
});

describe("a load that takes more than a small transistor carries", { timeout: 180_000 }, () => {
  it("gets a MOSFET, never an NPN that leaves it with too little, and then a supply of its own", async () => {
    const circuit = await coded(blink(8), W({ u: uno, m: ["solenoid"], d: ["diode"] }, ["u.d8 m.1 d.k", "m.2 d.a u.gnd"]));
    const first = offered(circuit);
    expect(first.length).toBeGreaterThan(0);
    for (const fix of first) expect(fix.after.ids).not.toContain("tooLittle:m");
    expect(first.map((fix) => fix.key)).not.toContain("npnLow");
    const fet = first.find((fix) => fix.key === "fetLow")!;
    expect(fet).toBeDefined();
    const [q] = added(circuit, fet.circuit, "nmos");
    expect(q.options.model).toBe("IRLZ44N");
    const resistors = added(circuit, fet.circuit, "resistor");
    expect(resistors.map((part) => part.values.ohms).sort((a, b) => a - b)).toEqual([220, 10000]);
    expect(together(fet.circuit, "m.2", `${q.id}.d`)).toBe(true);
    expect(together(fet.circuit, "d.a", `${q.id}.d`)).toBe(true);
    expect(together(fet.circuit, `${q.id}.s`, "u.gnd")).toBe(true);
    // The cable of the board gives half an amp. That is said, and nothing else is left.
    expect(fet.after.ids).toEqual(["limit:u:five"]);
    const second = offered(fet.circuit);
    expect(second.length).toBeGreaterThan(0);
    for (const fix of second) {
      expect(fix.key).toMatch(/^own/);
      expect(fix.after).toMatchObject({ verdict: "pass", ids: [] });
      expect(together(fix.circuit, "m.1", "u.5v")).toBe(false);
      expect(together(fix.circuit, "d.k", "m.1")).toBe(true);
    }
  });
});

describe("a wire that is missing on a part the code never uses", { timeout: 120_000 }, () => {
  it("goes to minus, not to the loose end of something else", async () => {
    const circuit = await coded(python(7), W({ u: pico, r: R(220), l: ["led"], r2: R(220), l2: ["led"], s: ["button"] }, ["u.gp7 r.1", "r.2 l.a", "l.k u.gnd", "u.gp6 r2.1", "r2.2 l2.a", "s.1 u.gp2"]));
    const fixes = offered(circuit, 20000).filter((fix) => JSON.stringify(fix.text.vars?.pin) === '{"part":"l2","pin":"k"}');
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) {
      expect(together(fix.circuit, "l2.k", "s.2")).toBe(false);
      expect(together(fix.circuit, "l2.k", "u.gnd")).toBe(true);
    }
  });
});

describe("a transistor on the plus side with a capacitor on its gate", { timeout: 60_000 }, () => {
  it.each([1e-7, 1e-8])("is still told when the pin drives the gate through a small resistor, whatever pulls it up: %f F", async (farads) => {
    const circuit = await coded(blink(8), W({ u: uno, b: ["nine"], q: ["pmos"], rg: R(220), rp: R(100000), r: R(470), l: ["led"], cg: ["cap", { farads }] }, ["b.plus q.s rp.1 cg.1", "q.d r.1", "r.2 l.a", "l.k u.gnd b.minus", "u.d8 rg.1", "rg.2 q.g rp.2 cg.2"]));
    expect(told(circuit).ids).toContain("neverOff:q");
  });
});

describe("a bench supply at its current limit", () => {
  const at = (circuit: Circuit, seconds: number) => { const sim = new Sim(circuit, 0.02); sim.run(seconds, 2e6); return sim.state("b")!.read; };
  it("says so while it charges a big capacitor, and no longer once that is full", () => {
    const circuit = W({ b: ["bench", { volts: 12, most: 0.01 }], c: ["cap", { farads: 1e-3, rated: 25, type: "can" }] }, ["b.plus c.1", "c.2 b.minus"]);
    const early = at(circuit, 0.5);
    expect(early.volts).toBeLessThan(6);
    expect(early.limiting).toBe(1);
    expect(at(circuit, 3).limiting).toBe(0);
  });
  it("says so with a motor that takes all it gives, and not with a load it can carry", () => {
    expect(at(W({ b: ["bench", { volts: 6, most: 0.2 }], m: ["motor"] }, ["b.plus m.1", "m.2 b.minus"]), 0.5)).toMatchObject({ limiting: 1 });
    expect(at(W({ b: ["bench", { volts: 5, most: 0.5 }], r: R(100, "1") }, ["b.plus r.1", "r.2 b.minus"]), 0.5)).toMatchObject({ limiting: 0 });
  });
});
