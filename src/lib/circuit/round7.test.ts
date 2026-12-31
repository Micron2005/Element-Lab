import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FixItem } from "../../components/circuit/FixItem";
import { build } from "../code/testing";
import { brainsFor, programs } from "../code/brains";
import { check } from "../python/check";
import { fromItem } from "../motion/bought";
import { emptyDesign } from "../motion/doc";
import { easyJob } from "../motion/size";
import { tr } from "../i18n";
import { circuitEn, circuitEs } from "../i18n/messages/circuit";
import { checkWiring } from "./check";
import { clock } from "./clock";
import { byWork, SUITE_STEPS_PER_MS } from "./clockTesting";
import { CATALOG, partDef } from "./catalog";
import { wire } from "./doc";
import { Sim } from "./engine";
import { findFixes, fixesFor, keepCases } from "./casesTesting";
import { ELECTRIC_ITEMS, fromMotion, wireUp } from "./fromMotion";
import { makeSay } from "./format";
import { graphOf } from "./graph";
import { demo } from "./modules/demos";
import { runTest } from "./tests";
import type { Circuit, TestId } from "./types";
import { asLoaded, fixHint, fixNote, testKey } from "./view";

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
const offered = (circuit: Circuit, ms?: number) => fixesFor(circuit, "work", runTest(circuit, "work"), ms).map((fix) => ({ key: fix.id.split("/")[1], text: fix.text, steps: fix.steps, why: fix.why, circuit: fix.circuit, after: told(fix.circuit) }));
/** Whether a part is fed by a USB charger that the fix put in, and by nothing of the board. */
const onItsOwn = (before: Circuit, after: Circuit, plus: string, pins: string[]) => { const [own] = added(before, after, "usb"); return own !== undefined && together(after, plus, `${own.id}.plus`) && pins.every((pin) => !together(after, plus, pin)); };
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
    for (const lang of ["en", "es"] as const) expect(tr(lang, "circuit.fix.npnAll", { pin: "P", parts: "A + B" })).toContain("A + B");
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
  it("names the pin its cable feeds for a servo, not 3.3 V, and gives the servo a charger of its own since that pin cannot hold it", async () => {
    const circuit = await coded(pySweep(13, 600, "e = Pin(5, Pin.OUT)\ne.value(1)\n"), W({ u: esp, s: ["servo"] }, ["u.io13 s.signal", "u.io5 s.plus", "u.gnd s.minus"]));
    const found = told(circuit);
    expect(found.findings.find((item) => item.id === "fedByPin:s")?.text).toMatchObject({ key: "circuit.check.fedByPinFive", vars: { to: { part: "u", pin: "vin" } } });
    const fixes = offered(circuit);
    expect(fixes.length).toBeGreaterThan(0);
    // Z13: held still, the servo takes more than that pin gives. The fix says so, and feeds the servo from a charger of its own in one go. Before, it moved the wire to the pin and said what that leaves.
    for (const fix of fixes) {
      expect(fix.after.ids).not.toContain("tooLittle:s");
      expect(fix.why).toMatchObject({ key: "circuit.fix.ownWhy", vars: { from: { part: "u", pin: "vin" } } });
      expect(onItsOwn(circuit, fix.circuit, "s.plus", ["u.vin", "u.3v3", "u.io5"])).toBe(true);
      expect(fix.after.verdict).toBe("pass");
      expect(told(fix.circuit, "burn").verdict).toBe("pass");
    }
  });
  it("takes that pin for a servo whose + was forgotten too, and the charger of its own with it", async () => {
    const circuit = await coded(pySweep(13), W({ u: esp, s: ["servo"] }, ["u.io13 s.signal", "u.gnd s.minus"]));
    const fixes = offered(circuit);
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) {
      expect(fix.why).toMatchObject({ key: "circuit.fix.ownWhy", vars: { from: { part: "u", pin: "vin" } } });
      expect(onItsOwn(circuit, fix.circuit, "s.plus", ["u.vin", "u.3v3", "u.io13"])).toBe(true);
      expect(fix.after.verdict).toBe("pass");
      expect(told(fix.circuit, "burn").verdict).toBe("pass");
    }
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
  it("gets a MOSFET, never an NPN that leaves it with too little, and with it a supply of its own", async () => {
    const circuit = await coded(blink(8), W({ u: uno, m: ["solenoid"], d: ["diode"] }, ["u.d8 m.1 d.k", "m.2 d.a u.gnd"]));
    const first = offered(circuit);
    expect(first.length).toBeGreaterThan(0);
    for (const fix of first) expect(fix.after.ids).not.toContain("tooLittle:m");
    expect(first.map((fix) => fix.key)).not.toContain("npnLow");
    // Z13: the MOSFET and the supply of its own come as one fix. Before, the MOSFET came alone, fed from the board, and said that the board cannot feed it.
    const fet = first.find((fix) => fix.key === "fetLow+ownUsb")!;
    expect(fet).toBeDefined();
    const [q] = added(circuit, fet.circuit, "nmos");
    expect(q.options.model).toBe("IRLZ44N");
    const resistors = added(circuit, fet.circuit, "resistor");
    expect(resistors.map((part) => part.values.ohms).sort((a, b) => a - b)).toEqual([220, 10000]);
    expect(together(fet.circuit, "m.2", `${q.id}.d`)).toBe(true);
    expect(together(fet.circuit, "d.a", `${q.id}.d`)).toBe(true);
    expect(together(fet.circuit, `${q.id}.s`, "u.gnd")).toBe(true);
    // The cable of the board gives half an amp, which is why the solenoid is fed by a charger of its own. Nothing is left.
    expect(fet.why).toMatchObject({ key: "circuit.fix.ownWhy", vars: { from: { part: "u", pin: "5v" } } });
    expect(fet.after).toMatchObject({ verdict: "pass", ids: [] });
    expect(told(fet.circuit, "burn").verdict).toBe("pass");
    expect(onItsOwn(circuit, fet.circuit, "m.1", ["u.5v"])).toBe(true);
    expect(together(fet.circuit, "d.k", "m.1")).toBe(true);
    // It is said as a short list: the supply, then the switch, then where the solenoid goes, with the + of that supply where the pin of the board would be, and why.
    expect(fet.steps?.map((step) => step.key)).toEqual(["circuit.fix.ownAddUsb", "circuit.fix.fet", "circuit.fix.low"]);
    expect(fet.text).toBe(fet.steps![0]);
    expect(inWords("en", circuit, fet.steps![0])).toBe("Add a USB charger apart from the board, one that can give 1.5 A. Its − goes to GND of Arduino Uno.");
    expect(inWords("en", circuit, fet.steps![1])).toBe("Let D8 of Arduino Uno switch Solenoid through an N-MOSFET of the type IRLZ44N: 220 Ω from the pin to G, 10 kΩ from G to minus, and S to minus.");
    expect(inWords("en", circuit, fet.steps![2])).toBe("Solenoid goes between the charger's + and D. High still turns it on.");
    expect(inWords("es", circuit, fet.steps![2])).toBe("Solenoide va entre + del cargador y D. En alto se sigue encendiendo.");
    expect(inWords("en", circuit, fet.why!)).toBe("5V of Arduino Uno cannot give enough for Solenoid. That is what the supply apart from the board is for.");
    // No line is longer for being one of several: where the solenoid goes is as long as it would be said alone, with the pin of the board in it.
    const alone = { ...fet.steps![2], vars: { ...fet.steps![2].vars, to: { part: "u", pin: "5v" } } };
    for (const lang of ["en", "es"] as const) {
      expect(inWords(lang, circuit, fet.steps![2]).length).toBeLessThanOrEqual(inWords(lang, circuit, alone).length);
      for (const line of [fet.steps![0], fet.steps![2], fet.why!]) expect(inWords(lang, circuit, line).length).toBeLessThanOrEqual(120);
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

// Left over from the fixes above: Z1 to Z5.
const picoUsb: [string, Set] = ["pico", { by: "code", usb: "yes" }];
type Key = Parameters<typeof tr>[1];
/** The words of a finding with the name of each thing in it in capitals, and as they are written, with the names still to fill in. */
const say = (lang: "en" | "es", text: { key: string; vars?: Record<string, unknown> }) => tr(lang, text.key as Key, Object.fromEntries(Object.keys(text.vars ?? {}).map((name) => [name, name.toUpperCase()])));
const written = (lang: "en" | "es", text: { key: string }) => tr(lang, text.key as Key);

describe("a servo that is held still", { timeout: 60_000 }, () => {
  const held = (ms: number, feed: "bench" | "vbus", most = 2) => coded(pySweep(15, ms), feed === "bench"
    ? W({ u: picoUsb, b: ["bench", { volts: 5, most }], s: ["servo", { jam: "yes" }] }, ["u.gp15 s.signal", "b.plus s.plus", "u.gnd s.minus b.minus"])
    : W({ u: picoUsb, s: ["servo", { jam: "yes" }] }, ["u.gp15 s.signal", "u.vbus s.plus", "u.gnd s.minus"]));
  it("is told that it is held, and what that costs it, not that its supply is too little", async () => {
    const found = told(await held(600, "bench"));
    expect(found.verdict).toBe("fail");
    expect(found.ids).toContain("jammed:s");
    expect(found.ids.filter((id) => /^(tooLittle|givesWay|code\.)/.test(id))).toEqual([]);
    const text = found.findings.find((item) => item.id === "jammed:s")!.text;
    expect(text.key).toBe("circuit.why.jammedPushes");
    // What it takes while it is held, as measured, against what it takes when it turns freely.
    const { now, free } = text.vars as unknown as Record<string, { n: number; u: string }>;
    expect(now.n).toBeGreaterThan(0.6);
    expect(now.n).toBeLessThan(0.7);
    expect(free).toMatchObject({ n: 0.22, u: "A" });
    for (const lang of ["en", "es"] as const) {
      expect(say(lang, text)).toMatch(lang === "en" ? /held still.*NOW.*FREE.*heats/ : /sujeto.*NOW.*FREE.*calienta/);
      expect(say(lang, text)).not.toMatch(/too little|demasiado poco/);
      if (lang === "es") expect(written(lang, text).length).toBeLessThanOrEqual(220);
    }
  });
  it("is told the same when the code is also too fast for a servo, since more time would not move it", async () => {
    expect(told(await held(60, "bench")).ids).toContain("jammed:s");
  });
  it("gets the fix that lets it go, and no supply of its own, which would leave it held", async () => {
    const circuit = await held(600, "vbus");
    expect(told(circuit).ids).toEqual(expect.arrayContaining(["jammed:s", "limit:u:five"]));
    const fixes = offered(circuit);
    expect(fixes.map((fix) => fix.key)).toContain("unjam");
    expect(fixes.filter((fix) => /^own/.test(fix.key))).toEqual([]);
    for (const fix of fixes) expect(fix.after.verdict).toBe("pass");
  });
  it("on a supply too weak to let it push is only told that it is held", async () => {
    const found = told(await held(600, "bench", 0.1));
    expect(found.findings.find((item) => item.id === "jammed:s")?.text.key).toBe("circuit.why.jammed");
  });
  it("shows as stuck while it is told to move, and a free one does not", async () => {
    const seen = async (jam: string) => { const circuit = await coded(pySweep(15, 600), W({ u: picoUsb, b: ["bench", { volts: 5, most: 2 }], s: ["servo", { jam }] }, ["u.gp15 s.signal", "b.plus s.plus", "u.gnd s.minus b.minus"])); const sim = new Sim(circuit, 0.02, brainsFor(circuit)); let most = 0; for (let t = 0.05; t < 2; t += 0.05) { sim.run(t, 1e6); most = Math.max(most, sim.state("s")!.read.jammed); } return most; };
    expect(await seen("yes")).toBe(1);
    expect(await seen("no")).toBe(0);
  });
});

describe("a converter that keeps cutting out, in the tests that do not ask whether it works", { timeout: 60_000 }, () => {
  const weak = W({ b: ["bench", { volts: 3.7, most: 0.2 }], g: ["boost", { volts: 9 }], r: R(100, "5") }, ["b.plus g.in", "g.out r.1", "r.2 g.gnd b.minus"]);
  const cells = W({ b: ["aa", { count: 2 }], g: ["boost", { volts: 12 }], m: ["gearmotor", { model: "12 V" }] }, ["b.plus g.in", "g.out m.1", "m.2 g.gnd b.minus"]);
  it.each([["a bench supply too weak for it", weak], ["two AA cells for a 12 V motor", cells]])("the burn test says that nothing burns, and that it cuts out and why: %s", (_, circuit) => {
    const found = runTest(circuit, "burn");
    expect(found.verdict).toBe("pass");
    expect(found.headline).toMatchObject({ key: "circuit.burn.passCuts", vars: { part: { part: "g" } } });
    const cut = found.findings.find((item) => item.id === "dropsOut:g");
    expect(cut).toMatchObject({ level: "warn", text: { key: "circuit.why.dropsOut", vars: { from: { part: "b" } } } });
  });
  it("the battery test gives no hours for it: it says that it cuts out", () => {
    const found = runTest(cells, "battery");
    expect(found.verdict).toBe("fail");
    expect(found.findings.map((item) => item.id)).toContain("dropsOut:g");
    expect(found.numbers).toEqual([]);
    // And the fixes are those of a circuit that does not work.
    expect(runTest(cells, "work").findings.map((item) => item.id)).toContain("dropsOut:g");
  });
  it("a converter with enough behind it gets the usual answers", () => {
    const strong = W({ b: ["bench", { volts: 5, most: 2 }], g: ["boost", { volts: 9 }], r: R(100, "5") }, ["b.plus g.in", "g.out r.1", "r.2 g.gnd b.minus"]);
    const burn = runTest(strong, "burn");
    expect(burn.headline.key).toBe("circuit.burn.pass");
    expect(burn.findings.map((item) => item.id).filter((id) => id.startsWith("dropsOut"))).toEqual([]);
    const fine = W({ b: ["nine"], g: ["buck", { volts: 5 }], m: ["motor"] }, ["b.plus g.in", "g.out m.1", "m.2 g.gnd b.minus"]);
    const life = runTest(fine, "battery");
    expect(life.verdict).toBe("pass");
    expect(life.numbers.length).toBeGreaterThan(0);
  });
  it("the words are there in both languages", () => {
    expect(tr("en", "circuit.burn.passCuts", { part: "X" })).toMatch(/Nothing burns.*X keeps cutting out/);
    expect(tr("es", "circuit.burn.passCuts", { part: "X" })).toMatch(/Nada se quema.*X se apaga/);
  });
});

describe("a motor driver on a 5 V pin that it overloads", { timeout: 60_000 }, () => {
  const once = "from machine import Pin\nimport time\na = Pin(14, Pin.OUT)\nwhile True:\n    a.value(1)\n    time.sleep_ms(400)\n    a.value(0)\n    time.sleep_ms(400)\n";
  const can: [string, Set] = ["cap", { farads: 1e-4, type: "can" }];
  it("gets a supply of its own, and the capacitor beside it goes along", async () => {
    const circuit = await coded(once, W({ u: picoUsb, d: ["driver1"], k: can, m: ["gearmotor", { model: "6 V", load: 30 }] }, ["u.vbus d.vcc k.1", "u.gp14 d.ia", "d.ib d.gnd u.gnd k.2", "d.oa m.1", "d.ob m.2"]));
    expect(told(circuit).ids).toEqual(["limit:u:five"]);
    const own = offered(circuit).filter((fix) => /^own/.test(fix.key));
    expect(own.length).toBeGreaterThan(0);
    for (const fix of own) {
      expect(fix.after).toMatchObject({ verdict: "pass", ids: [] });
      expect(together(fix.circuit, "d.vcc", "u.vbus")).toBe(false);
      expect(together(fix.circuit, "d.vcc", "k.1")).toBe(true);
      expect(together(fix.circuit, "d.gnd", "u.gnd")).toBe(true);
      expect(JSON.stringify(fix.text.vars)).toContain('"part":"d"');
    }
  });
  it("says, on the tab about working, that the driver still gets too much when the motor is held still: it did before, and the supply does not change that", async () => {
    const circuit = await coded(once, W({ u: picoUsb, d: ["driver1"], k: can, m: ["gearmotor", { model: "6 V", load: 30 }] }, ["u.vbus d.vcc k.1", "u.gp14 d.ia", "d.ib d.gnd u.gnd k.2", "d.oa m.1", "d.ob m.2"]));
    expect(failed(told(circuit, "burn"))).toContain("limit:d:amps");
    const own = fixesFor(circuit, "work", runTest(circuit, "work")).filter((fix) => /\/own/.test(fix.id));
    expect(own.length).toBeGreaterThan(0);
    for (const fix of own) {
      const still = runTest(fix.circuit, "burn").findings.find((item) => item.id === "limit:d:amps")!;
      expect(still.level).toBe("fail");
      expect(fix.leaves?.map((text) => [text.key, text.vars?.part])).toEqual([[still.text.key, still.text.vars?.part]]);
    }
  });
  it("with a pin for its logic keeps that one on the board and moves only the one for the motor", async () => {
    const circuit = await coded(once, W({ u: picoUsb, d: ["driver2"], k: can, j: ["cap", { farads: 1e-7 }], m: ["gearmotor", { model: "6 V", load: 30 }] }, ["u.vbus d.vm k.1", "u.3v3 d.vcc d.stby d.pwma j.1", "u.gp14 d.ain1", "d.ain2 d.gnd u.gnd k.2 j.2", "d.ao1 m.1", "d.ao2 m.2"]));
    expect(told(circuit).ids).toEqual(["limit:u:five"]);
    const own = offered(circuit).filter((fix) => /^own/.test(fix.key));
    expect(own.length).toBeGreaterThan(0);
    for (const fix of own) {
      expect(fix.after.verdict).toBe("pass");
      expect(together(fix.circuit, "d.vm", "u.vbus")).toBe(false);
      expect(together(fix.circuit, "d.vcc", "u.3v3")).toBe(true);
    }
  });
  it("is not offered one when the driver itself would still carry too much", async () => {
    const circuit = await coded(once, W({ u: picoUsb, d: ["driver1"], k: can, m: ["gearmotor", { model: "6 V", load: 60 }] }, ["u.vbus d.vcc k.1", "u.gp14 d.ia", "d.ib d.gnd u.gnd k.2", "d.oa m.1", "d.ob m.2"]));
    expect(told(circuit).ids).toEqual(expect.arrayContaining(["limit:u:five", "limit:d:amps"]));
    expect(offered(circuit).filter((fix) => /^own/.test(fix.key))).toEqual([]);
  });
});

describe("a chip that drives something, fed from a pin that carries a signal", () => {
  const text = (circuit: Circuit, id: string) => checkWiring(circuit).find((item) => item.id === id)!.text;
  it("a motor driver is told that its motor's current comes in there, not to use a pin for 5 V or 3.3 V", () => {
    const one = text(W({ u: pico, d: ["driver1"], m: ["motor"] }, ["u.gp15 d.vcc", "u.gp14 d.ia", "d.ib d.gnd u.gnd", "d.oa m.1", "d.ob m.2"]), "fedByPin:d");
    const two = text(W({ u: pico, d: ["driver2"], m: ["motor"] }, ["u.gp15 d.vm", "u.3v3 d.vcc d.stby d.pwma", "u.gp14 d.ain1", "d.ain2 d.gnd u.gnd", "d.ao1 m.1", "d.ao2 m.2"]), "fedByPin:d");
    for (const found of [one, two]) {
      expect(found).toMatchObject({ key: "circuit.check.fedByPinDrive", vars: { board: { part: "u" } } });
      for (const lang of ["en", "es"] as const) {
        expect(say(lang, found)).not.toMatch(/3[.,]3|5 V/);
        expect(say(lang, found)).toMatch(lang === "en" ? /motor.*battery or a supply.*GND of BOARD/ : /motor.*pila o fuente.*GND de BOARD/);
        if (lang === "es") expect(written(lang, found).length).toBeLessThanOrEqual(220);
      }
    }
  });
  it("the pin for its logic, which a pin for 5 V or 3.3 V does feed, keeps the words it had", () => {
    const found = text(W({ u: pico, b: ["aa", { count: 4 }], d: ["driver2"], m: ["motor"] }, ["b.plus d.vm", "u.gp15 d.vcc d.stby d.pwma", "u.gp14 d.ain1", "d.ain2 d.gnd u.gnd b.minus", "d.ao1 m.1", "d.ao2 m.2"]), "fedByPin:d");
    expect(found.key).toBe("circuit.check.fedByPin");
  });
  it.each(["reg5", "boost"])("a regulator or converter is told to take what goes in from a battery or a supply: %s", (kind) => {
    const found = text(W({ u: pico, g: [kind], r: R(1000), l: ["led"] }, ["u.gp15 g.in", "g.out r.1", "r.2 l.a", "l.k g.gnd u.gnd"]), "fedByPin:g");
    expect(found).toMatchObject({ key: "circuit.check.fedByPinIn", vars: { part: { part: "g" }, board: { part: "u" } } });
    for (const lang of ["en", "es"] as const) {
      expect(say(lang, found)).not.toMatch(/3[.,]3|5 V/);
      expect(say(lang, found)).toMatch(lang === "en" ? /PART.*battery or a supply/ : /PART.*pila o una fuente/);
      if (lang === "es") expect(written(lang, found).length).toBeLessThanOrEqual(220);
    }
  });
});

describe("looking for fixes with two loose ends on an Uno", { timeout: 300_000 }, () => {
  it("is done well inside its time, with a fix for each of them", async () => {
    const circuit = await coded(blink(7), W({ u: uno, r: R(220), l: ["led"], r2: R(220), l2: ["led"], s: ["button"] }, ["u.d7 r.1", "r.2 l.a", "l.k u.gnd", "u.d6 r2.1", "r2.2 l2.a", "s.1 u.d2"]));
    const before = runTest(circuit, "work");
    expect(before.findings.filter((item) => item.level === "fail").map((item) => item.id)).toEqual(expect.arrayContaining(["loose:l2.k", "loose:s.2"]));
    // The program has shown all it does in the first look: a longer one is not taken, and the test says how long it looked.
    expect(JSON.stringify(before.notes)).not.toMatch(/"1[0-9] s"/);
    // On a clock that counts work, not seconds, so that a busy machine changes nothing. The time it is given is the usual 25 s.
    const tests: string[] = [];
    const [found, spent] = byWork((spent) => [findFixes(circuit, "work", before, undefined, undefined, tests), spent()] as const);
    expect(found.ranOut).toBe(false);
    expect(spent).toBeLessThan(20_000);
    // Nothing is asked twice, and each answer takes about what the first test took: none of them looks for ten seconds more.
    expect(new Set(tests).size).toBe(tests.length);
    expect(tests.length).toBeLessThanOrEqual(8);
    // A wire to a light or a button on a board burns nothing that the test of whether it works would not show: the burn test is not run for it.
    expect(tests.filter((item) => item.startsWith("burn"))).toEqual([]);
    const [, once] = byWork((spent) => [runTest(circuit, "work"), spent()] as const);
    expect(spent / tests.length).toBeLessThan(1.5 * once);
    const wires = found.fixes.map((fix) => JSON.stringify(fix.text.vars));
    expect(wires).toContain(JSON.stringify({ pin: { part: "l2", pin: "k" }, to: { part: "u", pin: "gnd" } }));
    expect(wires).toContain(JSON.stringify({ pin: { part: "s", pin: "2" }, to: { part: "u", pin: "gnd" } }));
  });
  it("a program that only acts after a long wait still gets the longer look", async () => {
    const late = "from machine import Pin\nimport time\np = Pin(15, Pin.OUT)\ntime.sleep(4)\nwhile True:\n    p.value(1)\n    time.sleep_ms(300)\n    p.value(0)\n    time.sleep_ms(300)\n";
    const circuit = await coded(late, W({ u: picoUsb, r: R(220), l: ["led"] }, ["u.gp15 r.1", "r.2 l.a", "l.k u.gnd"]));
    expect(told(circuit).verdict).toBe("pass");
  });
});

// What a reviewer met in the browser: I2, I4, I5, I9, I11, I12.
const unoUsb: [string, Set] = ["uno", { by: "code", usb: "yes" }];
const espUsb: [string, Set] = ["esp32", { by: "code", usb: "yes" }];
/** The fixes of one tab, each with what both tests say of the circuit it makes. */
const onTab = (circuit: Circuit, test: TestId) => fixesFor(circuit, test, runTest(circuit, test)).map((fix) => ({ key: fix.id.split("/")[1], fix, circuit: fix.circuit, work: told(fix.circuit, "work"), burn: told(fix.circuit, "burn") }));
const failed = (found: ReturnType<typeof told>) => found.findings.filter((item) => item.level === "fail").map((item) => item.id);

describe("something that hangs on a pin of a board", { timeout: 60_000 }, () => {
  const twoPins = "void setup() { pinMode(7, OUTPUT); pinMode(6, OUTPUT); digitalWrite(6, LOW); }\nvoid loop() { digitalWrite(7, HIGH); delay(400); digitalWrite(7, LOW); delay(400); }\n";
  const cases: [string, string, [string, Set?], string[], string][] = [
    ["between 5 V and the pin, with nothing on GND", blink(7), ["solenoid"], ["u.5v m.1", "m.2 u.d7"], "tooLittle"],
    ["between the pin and GND", blink(7), ["solenoid"], ["u.d7 m.1", "m.2 u.gnd"], "tooLittle"],
    ["a motor between 5 V and the pin", blink(7), ["motor"], ["u.5v m.1", "m.2 u.d7"], "tooHeavy"],
  ];
  it.each(cases)("is not told that current has no way round, but that a pin cannot carry it: %s", async (_, code, load, nets, why) => {
    const found = told(await coded(code, W({ u: unoUsb, m: load }, nets)));
    expect(found.ids).not.toContain("noPath:m");
    expect(found.ids).toContain("limit:u:pin");
    const text = found.findings.find((item) => item.id === `${why}:m`)!.text;
    expect(text).toMatchObject({ key: `circuit.why.${why}Pin`, vars: { part: { part: "m" }, pin: { part: "u" } } });
    expect((text.vars as unknown as { amps: { n: number } }).amps.n).toBeGreaterThan(0.04);
    for (const lang of ["en", "es"] as const) {
      expect(say(lang, text)).toMatch(lang === "en" ? /PART hangs straight on PIN.*no more than AMPS/ : /PART cuelga directamente de PIN.*no pasan más de AMPS/);
      if (lang === "es") expect(written(lang, text).length).toBeLessThanOrEqual(220);
    }
  });
  it("where there really is no way round, that is still what is said", async () => {
    expect(told(W({ b: ["nine"], r: R(470), l: ["led"] }, ["b.plus r.1", "r.2 l.a", "l.k b.plus"])).ids).toContain("noPath:l");
    // And a light between two pins that works is left alone.
    expect(told(await coded(twoPins, W({ u: unoUsb, r: R(220), l: ["led"] }, ["u.d7 r.1", "r.2 l.a", "l.k u.d6"]))).verdict).toBe("pass");
  });
});

describe("a fix that one tab offers is no dead end on another", { timeout: 120_000 }, () => {
  it("a solenoid on a pin gets the same switch on the tab about burning as on the tab about working, with the supply of its own that ends it", async () => {
    const circuit = await coded(blink(7), W({ u: unoUsb, m: ["solenoid"] }, ["u.5v m.1", "m.2 u.d7"]));
    const [work, burn] = [onTab(circuit, "work"), onTab(circuit, "burn")];
    expect(burn.length).toBeGreaterThan(0);
    expect(burn.map((fix) => fix.key)).toEqual(work.map((fix) => fix.key));
    for (const fix of burn) {
      expect(fix.key).toMatch(/^fet/);
      // With it the solenoid pulls. Z13: the board's own 5 V cannot feed it, so the supply of its own comes in the same fix, where before it was the next one.
      expect(fix.work.findings.map((item) => item.id)).toContain("works:m");
      expect(fix.key).toMatch(/\+own/);
      expect([fix.work.verdict, fix.burn.verdict]).toEqual(["pass", "pass"]);
      expect(onItsOwn(circuit, fix.circuit, "m.1", ["u.5v"])).toBe(true);
      // The solenoid hung on 5 V of the board already. So the two are said one after the other as they are: the switch, then the supply that goes where 5 V was. And why.
      // The switch itself is two lines: the transistor at the pin, and where its other leg goes.
      const [first, second] = fix.key.split("+");
      expect(first).toBe("fetBetweenDiode");
      expect(fix.fix.steps?.map((step) => step.key)).toEqual(["circuit.fix.fet", "circuit.fix.betweenDiode", `circuit.fix.${second}`]);
      expect(fix.fix.text).toBe(fix.fix.steps![0]);
      expect(fix.fix.steps![2].vars).toMatchObject({ from: { part: "u", pin: "5v" } });
      expect(fix.fix.why).toMatchObject({ key: "circuit.fix.ownWhy", vars: { from: { part: "u", pin: "5v" } } });
      // Each line is one text of at most 220 characters as it is written, in both languages, however many changes there are.
      for (const line of [...fix.fix.steps!, fix.fix.why!]) sameSlots(line.key as keyof typeof circuitEn);
    }
  });
  it("a motor too heavy for a small transistor gets the MOSFET, with which it runs", async () => {
    const circuit = await coded(blink(7), W({ u: unoUsb, m: ["gearmotor", { model: "6 V", load: 30 }] }, ["u.d7 m.1", "m.2 u.gnd"]));
    for (const test of ["work", "burn"] as const) {
      const fixes = onTab(circuit, test);
      expect(fixes.length).toBeGreaterThan(0);
      for (const fix of fixes) { expect(fix.key).toMatch(/^fet/); expect(failed(fix.work)).not.toContain("tooHeavy:m"); expect(fix.work.findings.map((item) => item.id)).toContain("works:m"); }
    }
  });
  it("a small motor that a small transistor carries still gets that one", async () => {
    const circuit = await coded(blink(7), W({ u: unoUsb, m: ["motor"] }, ["u.5v m.1", "m.2 u.d7"]));
    const fixes = onTab(circuit, "burn");
    expect(fixes.map((fix) => fix.key)).toEqual(["npnBetweenDiode"]);
    for (const fix of fixes) expect([fix.work.verdict, fix.burn.verdict]).toEqual(["pass", "pass"]);
  });
  const coin = W({ b: ["coin"], g: ["boost", { volts: 5 }], m: ["motor"] }, ["b.plus g.in", "g.out m.1", "m.2 g.gnd b.minus"]);
  it.each(["work", "burn"] as const)("a coin cell that feeds a motor through a step-up gets a supply with which both tests pass: on the tab %s", (test) => {
    const fixes = onTab(coin, test);
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) { expect(fix.key).toBe("replaceSupply"); expect([fix.work.verdict, fix.burn.verdict]).toEqual(["pass", "pass"]); }
  });
  it("AA cells that give too little for a motor held still get one as well", () => {
    const cells = W({ b: ["aa", { cells: "2" }], g: ["boost", { volts: 5 }], m: ["motor"] }, ["b.plus g.in", "g.out m.1", "m.2 g.gnd b.minus"]);
    expect(told(cells, "burn").ids).toContain("limit:b:supply");
    const fixes = onTab(cells, "burn");
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) expect([fix.work.verdict, fix.burn.verdict]).toEqual(["pass", "pass"]);
  });
  it.each([["an ESP32 board", espUsb, 13, "io13", "vin"], ["a Pico", picoUsb, 15, "gp15", "vbus"]] as const)("a servo with its + on 3.3 V of %s is moved off it, to a charger of its own, as the pin that gives 5 V cannot hold it", async (_, board, pin, at, feed) => {
    const circuit = await coded(pySweep(pin), W({ u: [...board], s: ["servo"] }, [`u.${at} s.signal`, "u.3v3 s.plus", "u.gnd s.minus"]));
    expect(told(circuit).ids).toEqual(["tooLittle:s"]);
    const fixes = offered(circuit);
    // Z13: before, the wire was moved to the pin that gives 5 V, with a note that the pin then gets too much when the servo is held still.
    expect(fixes.map((fix) => fix.key)).toEqual(["moveWire+ownUsb"]);
    for (const fix of fixes) {
      expect(fix.why).toMatchObject({ key: "circuit.fix.ownWhy", vars: { from: { part: "u", pin: feed } } });
      expect(onItsOwn(circuit, fix.circuit, "s.plus", [`u.${feed}`, "u.3v3"])).toBe(true);
      expect(fix.after).toMatchObject({ verdict: "pass", ids: [] });
      expect(told(fix.circuit, "burn").verdict).toBe("pass");
    }
  });
});

describe("the Spanish for the minus side", () => {
  const [en, es] = [circuitEn as Record<string, string>, circuitEs as Record<string, string>];
  it("is never \"al menos\", which means at least", () => {
    const keys = Object.keys(en).filter((key) => /\bto minus\b/.test(en[key]));
    // Twelve of them, since a transistor at a pin is said in two lines and only the first has the minus side in it.
    expect(keys.length).toBeGreaterThan(9);
    for (const key of keys) { expect(es[key], key).not.toMatch(/\bal menos\b/); expect(es[key], key).toMatch(/negativo|−|GND/); }
    // Nor anywhere else: no text of the circuits speaks of "at least" in English.
    for (const key of Object.keys(es)) if (!/\bat least\b/i.test(en[key] ?? "")) expect(es[key], key).not.toMatch(/\bal menos\b/i);
  });
  it("and the plus and minus of a part are not \"el más y el menos\"", () => {
    for (const key of Object.keys(es)) expect(es[key], key).not.toMatch(/\bel menos\b/i);
    expect(es["circuit.fix.fet"]).toMatch(/10 kΩ de G al negativo y S al negativo/);
    for (const key of Object.keys(es).filter((item) => item.startsWith("circuit.fix."))) expect(es[key].length, key).toBeLessThanOrEqual(220);
  });
});

describe("what stands under \"What would fix it\"", () => {
  it("is nothing on a result that passes, unless a fix was found", () => {
    expect(fixNote("pass", [], false)).toBeNull();
    expect(fixNote("pass", [], true)).toBeNull();
    expect(fixNote("pass", null, false)).toBeNull();
    expect(fixNote("pass", [{}], false)).toBe("list");
  });
  it("is the search and its outcome on one that does not", () => {
    expect(fixNote("fail", null, false)).toBe("looking");
    expect(fixNote("fail", [], false)).toBe("nofix");
    expect(fixNote("unknown", [], true)).toBe("ranOut");
    expect(fixNote("unknown", [{}], false)).toBe("list");
  });
});

describe("code that is written but not on the board yet", () => {
  const circuit = W({ u: uno, r: R(220), l: ["led"] }, ["u.d7 r.1", "r.2 l.a", "l.k u.gnd"]);
  const typed = { ...circuit, parts: circuit.parts.map((part) => (part.id === "u" ? { ...part, code: blink(7) } : part)) };
  it.each(["work", "burn"] as const)("is told to press the button, not to write code: %s", (test) => {
    const report = runTest(asLoaded(typed, new Map()), test);
    expect(report).toMatchObject({ verdict: "unknown", headline: { key: "circuit.code.notOn" } });
    expect(report.findings.map((item) => item.text.key)).toEqual(["circuit.code.press"]);
    for (const lang of ["en", "es"] as const) {
      expect(`${say(lang, report.headline)} ${say(lang, report.findings[0].text)}`).toContain(tr(lang, "code.upload"));
      expect(say(lang, report.headline)).not.toMatch(/no program|no tiene programa/);
    }
  });
  it("a board with nothing written is still told to write some", () => {
    const report = runTest(asLoaded(circuit, new Map()), "work");
    expect(report.headline.key).toBe("circuit.code.none");
    expect(report.findings.map((item) => item.text.key)).toEqual(["circuit.code.empty"]);
  });
  it("the test is asked again when the first code is written, and what is on the board is what is tested", () => {
    expect(testKey(asLoaded(typed, new Map()))).not.toBe(testKey(asLoaded(circuit, new Map())));
    const loaded = asLoaded(typed, new Map([["u", blink(7)]]));
    expect(loaded.parts.find((part) => part.id === "u")).not.toHaveProperty("written");
    expect(loaded).toEqual(typed);
  });
  it("a circuit that another page sent says so, with the name of the button", () => {
    for (const lang of ["en", "es"] as const) expect(tr(lang, "circuit.opened.sent")).toContain(tr(lang, "code.upload"));
  });
});

// Left over from the fixes above: Z6 to Z9.
const fails = (circuit: Circuit, test: "work" | "burn") => runTest(circuit, test).findings.filter((item) => item.level === "fail").map((item) => item.id);

describe("the pins that a finding names", { timeout: 120_000 }, () => {
  const twoPins = "void setup() { pinMode(7, OUTPUT); pinMode(6, OUTPUT); digitalWrite(6, LOW); }\nvoid loop() { digitalWrite(7, HIGH); delay(400); digitalWrite(7, LOW); delay(400); }\n";
  it("with a load between two pins, the reason and the limit both name both of them", async () => {
    const found = told(await coded(twoPins, W({ u: unoUsb, m: ["solenoid"] }, ["u.d7 m.1", "m.2 u.d6"])));
    expect(found.ids).not.toContain("noPath:m");
    const [why, limit] = ["tooLittle:m", "limit:u:pin"].map((id) => found.findings.find((item) => item.id === id)!.text);
    const both = { pin: { part: "u", pin: "d7" }, other: { part: "u", pin: "d6" } };
    expect(why).toMatchObject({ key: "circuit.why.tooLittlePins", vars: { part: { part: "m" }, ...both } });
    expect(limit).toMatchObject({ key: "circuit.limit.pinTwo", vars: both });
    const amps = (limit.vars as unknown as Record<string, { n: number; u: string }>);
    for (const name of ["now", "more"]) expect(amps[name]).toMatchObject({ u: "A" });
    expect(Math.min(amps.now.n, amps.more.n)).toBeGreaterThan(0.04);
    expect(amps.max.n).toBe(0.04);
    for (const lang of ["en", "es"] as const) {
      expect(say(lang, why)).toMatch(lang === "en" ? /PART hangs between PIN and OTHER.*no more than AMPS/ : /PART cuelga entre PIN y OTHER.*no pasan más de AMPS/);
      expect(say(lang, limit)).toMatch(lang === "en" ? /^PIN carries NOW and OTHER carries MORE\. A pin can carry MAX\./ : /^PIN lleva NOW y OTHER lleva MORE\. Un pin puede llevar MAX\./);
      for (const text of [why, limit]) if (lang === "es") expect(written(lang, text).length).toBeLessThanOrEqual(220);
    }
  });
  it("with one load on each of three pins, the limit names the worst and says how many more there are", async () => {
    const three = "void setup() { pinMode(5, OUTPUT); pinMode(6, OUTPUT); pinMode(7, OUTPUT); }\nvoid loop() { digitalWrite(5, HIGH); digitalWrite(6, HIGH); digitalWrite(7, HIGH); delay(300); digitalWrite(5, LOW); digitalWrite(6, LOW); digitalWrite(7, LOW); delay(300); }\n";
    const found = told(await coded(three, W({ u: unoUsb, a: ["solenoid"], b: ["solenoid"], c: ["solenoid"] }, ["u.d5 a.1", "u.d6 b.1", "u.d7 c.1", "a.2 b.2 c.2 u.gnd"])));
    const limit = found.findings.find((item) => item.id === "limit:u:pin")!.text;
    expect(limit).toMatchObject({ key: "circuit.limit.pinMany", vars: { part: { part: "u" }, count: 2 } });
    for (const lang of ["en", "es"] as const) expect(say(lang, limit)).toMatch(lang === "en" ? /^PIN carries NOW, and COUNT more pins of PART carry too much as well/ : /^PIN lleva NOW, y otros COUNT pines de PART también llevan demasiado/);
    expect(written("es", limit).length).toBeLessThanOrEqual(220);
    // One load on one pin is said as before.
    expect(told(await coded(blink(7), W({ u: unoUsb, m: ["solenoid"] }, ["u.d7 m.1", "m.2 u.gnd"]))).findings.find((item) => item.id === "limit:u:pin")!.text.key).toBe("circuit.limit.pin");
  });
  it.each([["an ESP32 on its cable", espUsb, pySweep(13), "io13", "vin"], ["an Uno on its cable", unoUsb, sweep(), "d9", "5v"]] as const)("what feeds too much is called by its own name: %s", async (_, board, code, signal, feed) => {
    // The burn test holds the servo still, and then it takes more than the cable brings.
    const circuit = await coded(code, W({ u: [...board] as [string, Set], s: ["servo"] }, [`u.${signal} s.signal`, `u.${feed} s.plus`, "u.gnd s.minus"]));
    const limit = runTest(circuit, "burn").findings.find((item) => item.id === "limit:u:five")!;
    expect(limit.level).toBe("fail");
    expect(limit.text.vars).toMatchObject({ pin: { part: "u", pin: feed } });
    for (const lang of ["en", "es"] as const) {
      // The words name the pin itself. VIN of an ESP32 is not "the 5 V pin".
      expect(written(lang, limit.text)).toContain("{pin}");
      expect(written(lang, limit.text)).not.toMatch(/5[ \u00a0]?V/);
      expect(say(lang, limit.text)).toMatch(lang === "en" ? /^PIN gives NOW .*It can give MAX\.$/ : /^PIN da NOW .*Puede dar MAX\.$/);
    }
  });
});

describe("a coin cell with a light that asks too much of it", () => {
  const circuit = (ohms: number) => W({ b: ["coin"], r: R(ohms), l: ["led"] }, ["b.plus r.1", "r.2 l.a", "l.k b.minus"]);
  it.each(["work", "burn"] as const)("gets one change that settles both findings, and it comes first: %s", (test) => {
    const before = runTest(circuit(10), test);
    expect(before.findings.filter((item) => item.level === "fail").map((item) => item.id)).toEqual(["limit:b:supply", "limit:l:amps"]);
    const fixes = fixesFor(circuit(10), test, before);
    expect(fixes.length).toBeGreaterThan(0);
    expect(fixes[0].leaves).toBeUndefined();
    expect(fixes[0].id).toMatch(/\/biggerResistor$/);
    for (const other of ["work", "burn"] as const) expect(runTest(fixes[0].circuit, other).verdict).toBe("pass");
    // The light still lights, and whatever else is offered says what it leaves: that is what the test of it finds.
    expect(runTest(fixes[0].circuit, "work").findings.map((item) => item.id)).toContain("works:l");
    for (const fix of fixes.slice(1)) {
      const left = runTest(fix.circuit, test).findings.filter((item) => item.level === "fail").map((item) => item.text.key);
      expect(left.length).toBeGreaterThan(0);
      expect((fix.leaves ?? []).map((text) => text.key)).toEqual(expect.arrayContaining(left));
    }
  });
  it("where no single change does it, each one says what is left after it, and the line above them says that more than one is needed", () => {
    // Two lights, each with its own wire missing.
    const two = W({ b: ["usb"], r: R(330), l: ["led"], r2: R(330), l2: ["led"] }, ["b.plus r.1 r2.1", "r.2 l.a", "r2.2 l2.a"]);
    const fixes = fixesFor(two, "work", runTest(two, "work"));
    expect(fixes.length).toBe(2);
    for (const fix of fixes) {
      expect(fix.leaves!.length).toBeGreaterThan(0);
      const left = runTest(fix.circuit, "work").findings.filter((item) => item.level === "fail");
      expect(fix.leaves).toEqual(left.map((item) => item.text));
    }
    expect(fixHint(fixes)).toBe("partly");
    expect(fixHint([{}, { leaves: [{}] }])).toBe("checked");
    expect(fixHint([{ leaves: [] }])).toBe("checked");
    for (const key of ["circuit.test.partly", "circuit.fix.leaves", "circuit.fix.leavesMore"] as const) {
      expect(circuitEs[key].length).toBeLessThanOrEqual(220);
      expect((circuitEs[key].match(/\{\w+\}/g) ?? []).sort()).toEqual((circuitEn[key].match(/\{\w+\}/g) ?? []).sort());
    }
    expect(circuitEn["circuit.test.partly"]).toMatch(/more than one is needed/);
  });
});

describe("a relay that never pulls in", { timeout: 120_000 }, () => {
  const weak = (more: Parts, nets: string[]) => W({ b: ["usb"], s: ["switch"], r0: R(47), k: ["relay"], d: ["diode"], r: R(330), l: ["led"], ...more }, ["b.plus s.1 k.com", "s.2 r0.1", "r0.2 k.c1 d.k", "k.c2 d.a b.minus", "r.2 l.a", ...nets]);
  it("is the failure, and comes before the light behind its contacts, which names it", async () => {
    const circuit = await coded(blink(8), W({ u: unoUsb, k: ["relay"], r: R(330), l: ["led"] }, ["u.5v k.c1 k.com", "k.c2 u.d8", "k.no r.1", "r.2 l.a", "l.k u.gnd"]));
    const found = told(circuit);
    // The pin that cannot carry the coil, then the relay that so never pulls in, then the light that so gets nothing.
    expect(failed(found)).toEqual(["limit:u:pin", "neverPulls:k", "noVolts:l"]);
    const light = found.findings.find((item) => item.id === "noVolts:l")!;
    expect(light).toMatchObject({ cause: "neverPulls:k", text: { key: "circuit.why.noVoltsRelay", vars: { part: { part: "l" }, by: { part: "k" } } } });
    for (const lang of ["en", "es"] as const) expect(say(lang, light.text)).toMatch(lang === "en" ? /^PART gets no voltage, because BY never pulls in/ : /^PART no recibe voltaje porque BY no llega a activarse/);
    expect(written("es", light.text).length).toBeLessThanOrEqual(220);
    // What follows from the relay gets no fix of its own, and the fix that comes first puts all of it right.
    const fixes = fixesFor(circuit, "work", runTest(circuit, "work"));
    expect(fixes.map((fix) => fix.finding)).not.toContain("noVolts:l");
    expect(fixes[0].leaves).toBeUndefined();
    for (const test of ["work", "burn"] as const) expect(told(fixes[0].circuit, test).verdict).toBe("pass");
  });
  it("is so without a board as well, with a coil that gets too little through a resistor", () => {
    const found = told(weak({}, ["k.no r.1", "l.k b.minus"]));
    expect(failed(found)).toEqual(["neverPulls:k", "noVolts:l"]);
    expect(found.findings.find((item) => item.id === "noVolts:l")!.text.key).toBe("circuit.why.noVoltsRelay");
  });
  it("stays a warning when nothing stands still because of it, and a light in line with the coil is not said to be behind the contacts", () => {
    // The light is on the contact that is closed while the relay rests: it lights.
    const rests = told(weak({}, ["k.nc r.1", "l.k b.minus"]));
    expect(rests.findings.find((item) => item.id === "neverPulls:k")!.level).toBe("warn");
    expect(failed(rests)).toEqual([]);
    // And a light on that contact that gets nothing, here because 1 Ω lies across it, is not put down to the relay.
    const across = told(weak({ r1: R(1) }, ["k.nc r.1", "l.a r1.1", "l.k r1.2 b.minus"]));
    expect(across.findings.find((item) => item.id === "noVolts:l")).toMatchObject({ level: "fail", text: { key: "circuit.why.noVolts" } });
    expect(across.findings.some((item) => item.cause !== undefined)).toBe(false);
    expect(across.findings.find((item) => item.id === "neverPulls:k")?.level).toBe("warn");
    // A light the wrong way round in line with the coil: the coil gets nothing because of the light, not the other way about.
    const inLine = told(W({ b: ["usb"], l0: ["led"], k: ["relay"], r: R(330), l: ["led"] }, ["b.plus k.com k.c1", "k.c2 l0.k", "l0.a b.minus", "k.no r.1", "r.2 l.a", "l.k b.minus"]));
    expect(inLine.findings.find((item) => item.part === "l0" && item.level === "fail")?.cause).toBeUndefined();
  });
});

describe("no fix on the tab about working makes something burn without saying so", { timeout: 300_000 }, () => {
  /** For each fix: what the burn test finds failing with it that failed neither in the burn test before nor in the test of whether it works with the fix in. */
  const hidden = (circuit: Circuit) => {
    const [was, ran] = [fails(circuit, "burn"), runTest(circuit, "work").findings.filter((item) => item.id.startsWith("works:")).map((item) => item.id)];
    return fixesFor(circuit, "work", runTest(circuit, "work")).map((fix) => {
      const work = runTest(fix.circuit, "work");
      const left = work.findings.filter((item) => item.level === "fail").map((item) => item.id);
      const burns = fails(fix.circuit, "burn").filter((id) => !was.includes(id) && !left.includes(id));
      return { id: fix.id, burns, left, said: fix.leaves?.length ?? 0, woke: work.findings.some((item) => item.id.startsWith("works:") && !ran.includes(item.id)) };
    });
  };
  it("a stronger battery that only the burn test finds too much for the light is not offered: a larger resistor is", () => {
    // With two AA cells this light stays just under what it can take. With every part at the bad end of what it may be, it does not.
    const circuit = W({ b: ["coin"], r: R(62), l: ["led"] }, ["b.plus r.1", "r.2 l.a", "l.k b.minus"]);
    const swapped = W({ b: ["aa", { cells: "2" }], r: R(62), l: ["led"] }, ["b.plus r.1", "r.2 l.a", "l.k b.minus"]);
    expect([runTest(swapped, "work").verdict, fails(swapped, "burn")]).toEqual(["pass", ["limit:l:amps"]]);
    const fixes = hidden(circuit);
    expect(fixes.map((fix) => fix.id)).toEqual(["limit:b:supply/biggerResistor"]);
    expect(fixes[0]).toMatchObject({ burns: [], left: [], said: 0 });
  });
  it.each([
    ["a coin cell with a switch and a motor", () => W({ b: ["coin"], s: ["switch"], m: ["motor"] }, ["b.plus s.1", "s.2 m.1", "m.2 b.minus"])],
    ["a motor with one wire missing, behind a switch too small for it", () => W({ b: ["aa", { cells: "4" }], s: ["switch"], m: ["motor"] }, ["b.plus s.1", "s.2 m.1"])],
    ["a light straight on a 9 V battery", () => W({ b: ["nine"], l: ["led"] }, ["b.plus l.a", "l.k b.minus"])],
    ["a fuse too small for its motor", () => W({ b: ["aa", { cells: "4" }], f: ["fuse", { rated: 0.1 }], m: ["motor"] }, ["b.plus f.1", "f.2 m.1", "m.2 b.minus"])],
    ["a motor too heavy for two cells", () => W({ b: ["aa", { cells: "2" }], s: ["switch"], m: ["motor", { load: 80 }] }, ["b.plus s.1", "s.2 m.1", "m.2 b.minus"])],
  ] as [string, () => Circuit][])("what burns only with the fix in is said with it, and only a fix that makes something run for the first time may be such a one: %s", (_, make) => {
    const fixes = hidden(make());
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) {
      expect(fix.said, fix.id).toBe(fix.left.length + fix.burns.length);
      if (fix.burns.length) expect(fix.woke, fix.id).toBe(true);
    }
  });
  it("on a board too, and the burn test is only run where it can say more than the test of whether it works", async () => {
    // A relay: nothing in it can be held still, but the fix that is shown first carries a coil, and the other leaves a pin past its limit. Both are held against the burn test.
    const relay = await coded(blink(8), W({ u: unoUsb, k: ["relay"], r: R(330), l: ["led"] }, ["u.5v k.c1 k.com", "k.c2 u.d8", "k.no r.1", "r.2 l.a", "l.k u.gnd"]));
    const tests: string[] = [];
    const found = findFixes(relay, "work", runTest(relay, "work"), 600_000, undefined, tests);
    expect(found.ranOut).toBe(false);
    expect(tests.filter((item) => item.startsWith("burn")).length).toBeGreaterThan(0);
    expect(new Set(tests).size).toBe(tests.length);
    for (const fix of hidden(relay)) expect(fix.burns, fix.id).toEqual([]);
  });
});

// Left over from the fixes above: Z10 to Z12.
/** A text in real words, with the names that the parts have in the circuit it is read on. Spaces that do not break are shown as plain ones. */
const inWords = (lang: "en" | "es", circuit: Circuit, text: Parameters<ReturnType<typeof makeSay>>[0]) => makeSay((key, vars) => tr(lang, key as Key, vars), lang === "en" ? "en-US" : "es-ES", circuit)(text).replace(/[\u00a0\u202f]/g, " ");
const sameSlots = (key: keyof typeof circuitEn) => { expect(circuitEs[key].length, key).toBeLessThanOrEqual(220); expect((circuitEs[key].match(/\{\w+\}/g) ?? []).sort(), key).toEqual((circuitEn[key].match(/\{\w+\}/g) ?? []).sort()); };

describe("the time a test of a circuit is given, in the tests", () => {
  it("is counted in work done and not in seconds, so that a busy machine changes no verdict", () => {
    // Put in place for every test file here by clockSetup.ts, which vitest.config.ts names.
    const circuit = W({ b: ["usb"], r: R(330), l: ["led"] }, ["b.plus r.1", "r.2 l.a", "l.k b.minus"]);
    const [from, steps, real] = [clock.now(), clock.steps, Date.now()];
    expect(runTest(circuit, "work").verdict).toBe("pass");
    expect(clock.steps).toBeGreaterThan(steps);
    // The clock has gone on by exactly the work that was done, whatever the real time was.
    expect(clock.now() - from).toBeCloseTo((clock.steps - steps) / SUITE_STEPS_PER_MS, 2);
    // And it stands still while nothing is worked out, however long that lasts.
    const still = clock.now();
    while (Date.now() < real + 30) { /* wait */ }
    expect(clock.now()).toBe(still);
    // A deadline is counted on it too: with no work left to do in the time, the test says that it could not tell, on any machine.
    expect(runTest(circuit, "work", clock.now() - 1).verdict).toBe("unknown");
  });
});

describe("a relay whose coil gets too little through a resistor in line with it", () => {
  const through = (supply: [string, Set?], series: [string, Set], contact = "no", lamp = 330) => W({ b: supply, s: ["switch"], r0: series, k: ["relay"], d: ["diode"], r: R(lamp), l: ["led"] }, ["b.plus s.1 k.com", "s.2 r0.1", "r0.2 k.c1 d.k", "k.c2 d.a b.minus", `k.${contact} r.1`, "r.2 l.a", "l.k b.minus"]);
  it.each([["behind the contact that closes", "no", "fail"], ["on the contact that is closed at rest", "nc", "warn"]] as const)("on 5 V the resistor comes out, and then both tests pass: with the light %s", (_, contact, level) => {
    const circuit = through(["usb"], R(47), contact);
    const before = runTest(circuit, "work");
    expect(before.findings.find((item) => item.id === "neverPulls:k")?.level).toBe(level);
    const fixes = fixesFor(circuit, "work", before).filter((fix) => fix.finding === "neverPulls:k");
    expect(fixes.map((fix) => fix.id)).toEqual(["neverPulls:k/noResistor"]);
    expect(fixes[0].leaves).toBeUndefined();
    expect(fixes[0].circuit.parts.map((part) => part.id)).not.toContain("r0");
    expect(together(fixes[0].circuit, "s.2", "k.c1")).toBe(true);
    for (const test of ["work", "burn"] as const) expect(told(fixes[0].circuit, test)).toMatchObject({ verdict: "pass", ids: [] });
    // It names the resistor that was there, also when read on the circuit that no longer has it.
    for (const on of [circuit, fixes[0].circuit]) {
      expect(inWords("en", on, fixes[0].text)).toBe("Take Resistor 1 out and join the two wires that went to it. Relay needs the whole voltage to pull in.");
      expect(inWords("es", on, fixes[0].text)).toMatch(/^Quita Resistencia 1 y une los dos cables que iban a ella\. Relé necesita todo el voltaje/);
    }
  });
  it("on 9 V the coil needs some of it held back: a smaller resistor, not none", () => {
    // A fresh 9 V battery, 9.5 V, over 150 Ω and the 70 Ω of the coil: 43 mA, and the coil pulls in at 54 mA. With 68 Ω it gets 69 mA and 4.8 V; with none, 9.5 V, and it can take 6.5 V.
    const circuit = through(["nine"], R(150, "0.5"), "no", 470);
    const before = runTest(circuit, "work");
    expect(failed({ ...told(circuit), findings: before.findings })).toEqual(["neverPulls:k", "noVolts:l"]);
    const fixes = fixesFor(circuit, "work", before);
    expect(fixes.map((fix) => fix.id)).toEqual(["neverPulls:k/smallerResistor"]);
    expect(fixes[0].text.vars).toMatchObject({ part: { part: "r0" }, ohms: { n: 68, u: "Ω" }, coil: { part: "k" } });
    expect(fixes[0].leaves).toBeUndefined();
    for (const test of ["work", "burn"] as const) expect(told(fixes[0].circuit, test).verdict).toBe("pass");
    expect(inWords("en", circuit, fixes[0].text)).toBe("Change Resistor 1 to 68 Ω. Then enough gets through it for Relay to pull in.");
    // Taken out, the coil would get more than it can take: that is why it is not the fix.
    const bare = W({ b: ["nine"], s: ["switch"], k: ["relay"], d: ["diode"], r: R(470), l: ["led"] }, ["b.plus s.1 k.com", "s.2 k.c1 d.k", "k.c2 d.a b.minus", "k.no r.1", "r.2 l.a", "l.k b.minus"]);
    expect(failed(told(bare))).toContain("limit:k:coilVolts");
  });
  it("the smaller resistor comes in a size that stands the heat, where the one there would not", () => {
    // Six AA cells, 9.5 V fresh, and 220 Ω of a quarter watt. With 68 Ω it carries 69 mA: a third of a watt. Left a quarter watt, it would settle far above what it can take.
    const small = through(["aa", { cells: "6" }], R(68), "no", 560);
    expect(failed(told(small))).toContain("limit:r0:heat");
    const circuit = through(["aa", { cells: "6" }], R(220), "no", 560);
    const fixes = fixesFor(circuit, "work", runTest(circuit, "work"));
    expect(fixes.map((fix) => fix.id)).toEqual(["neverPulls:k/smallerResistorSize"]);
    expect(fixes[0].text.vars).toMatchObject({ part: { part: "r0" }, ohms: { n: 68, u: "Ω" }, size: { n: 0.5, u: "W" } });
    expect(fixes[0].circuit.parts.find((part) => part.id === "r0")).toMatchObject({ values: { ohms: 68 }, options: { watts: "0.5" } });
    expect(fixes[0].leaves).toBeUndefined();
    for (const test of ["work", "burn"] as const) expect(told(fixes[0].circuit, test).verdict).toBe("pass");
    expect(inWords("en", circuit, fixes[0].text)).toBe("Change Resistor 1 to 68 Ω, in a 500 mW size. Then enough gets through it for Relay to pull in, and the resistor stands the heat.");
    // With a light behind the contact that then gets too much, the change that settles that comes with it, as one fix.
    const bright = through(["aa", { cells: "6" }], R(220));
    const both = fixesFor(bright, "work", runTest(bright, "work"));
    expect(both.map((fix) => fix.id)).toEqual(["neverPulls:k/smallerResistorSize+biggerResistor"]);
    expect(both[0].leaves).toBeUndefined();
    for (const test of ["work", "burn"] as const) expect(told(both[0].circuit, test).verdict).toBe("pass");
  });
  it("a resistor that gets too hot is offered the same size on both tabs: the smallest that uses no more than 80 % of what it can take in the burn test", () => {
    // 9.5 V over 150 Ω and the coil: 0.29 W in a quarter-watt resistor. Half a watt is used to 57 %, and that is the size on both tabs. Before, the tab about burning offered 5 W, as the one size that is not hot to the touch.
    const relay = through(["nine"], R(150), "no", 470);
    for (const test of ["work", "burn"] as const) {
      const fix = fixesFor(relay, test, runTest(relay, test)).find((item) => item.id === "limit:r0:heat/watts")!;
      expect(fix.text.vars).toMatchObject({ now: { n: 0.5, u: "W" } });
      expect(told(fix.circuit, "burn").ids).toEqual(["touch:r0"]);
    }
    // The smaller resistor for a coil is sized by the same test. 12 V over 100 Ω and the 70 Ω coil: 0.50 W, and a little more with the resistor 5 % smaller.
    // Half a watt is too small for that, so the 100 Ω comes in 1 W. Before, the size was reckoned as built: the 100 Ω came in half a watt, and the burn test of that fix failed, with 0.502 W in it.
    const twelve = through(["bench", { volts: 12, most: 1 }], R(330), "no", 1000);
    const smaller = fixesFor(twelve, "work", runTest(twelve, "work")).find((item) => item.finding === "neverPulls:k")!;
    expect(smaller.text).toMatchObject({ key: "circuit.fix.smallerResistorSize", vars: { ohms: { n: 100 }, size: { n: 1, u: "W" } } });
    const warm = runTest(smaller.circuit, "burn").findings.find((item) => item.id === "touch:r0")!.text.vars!.now as { n: number };
    expect(warm.n - 25).toBeLessThanOrEqual(0.8 * (155 - 25));
    expect(warm.n - 25).toBeGreaterThan(0.8 * (155 - 25) / 2);
    // 9.5 V over 200 Ω: 0.45 W, and 0.48 W with the resistor 5 % smaller. A quarter watt burns out. Half a watt would pass the burn test, at 95 % of what it can take. Both tabs offer 1 W.
    const hot = (watts: string) => W({ b: ["bench", { volts: 9.5, most: 1 }], r: R(200, watts) }, ["b.plus r.1", "r.2 b.minus"]);
    expect(told(hot("0.5"), "burn")).toMatchObject({ verdict: "pass", ids: ["touch:r"] });
    for (const test of ["work", "burn"] as const) {
      const fixes = fixesFor(hot("0.25"), test, runTest(hot("0.25"), test));
      expect(fixes.length).toBe(1);
      expect(fixes[0].id).toMatch(/^(limit|broke):r:heat\/watts$/);
      expect(fixes[0].text.vars).toMatchObject({ now: { n: 1, u: "W" } });
      expect(fixes[0].leaves).toBeUndefined();
    }
  });
  it("the new texts say the same things in both languages", () => {
    for (const key of ["circuit.fix.smallerResistor", "circuit.fix.smallerResistorSize", "circuit.fix.noResistor", "circuit.fix.both", "circuit.fix.ownAddUsb", "circuit.fix.ownAddCells", "circuit.fix.ownShare", "circuit.fix.chargerPlus", "circuit.fix.cellsPlus", "circuit.fix.ownWhy"] as const) sameSlots(key);
  });
});

describe("a change that makes something run, after which something else gets too much", () => {
  const motor = (kind: string) => W({ b: ["coin"], s: ["switch"], m: [kind] }, ["b.plus s.1", "s.2 m.1", "m.2 b.minus"]);
  it.each([["a small motor", "motor", "work"], ["a small motor", "motor", "burn"], ["a gear motor", "gearmotor", "work"], ["a gear motor", "gearmotor", "burn"]] as const)("comes with the second change that settles it, as one fix: a coin cell, a switch and %s (%s, on the tab %s)", (_, kind, test) => {
    const circuit = motor(kind);
    // AA cells alone make the motor run, and held still it then draws more than the 0.3 A the switch can carry.
    const alone: Circuit = { ...circuit, parts: circuit.parts.map((part) => (part.id === "b" ? { ...part, kind: "aa", options: { ...part.options, cells: "2" } } : part)) };
    expect(failed(told(alone, "burn"))).toEqual(["limit:s:amps"]);
    const fixes = fixesFor(circuit, test, runTest(circuit, test));
    const pair = fixes.find((fix) => fix.finding === "limit:b:supply")!;
    expect(pair.id).toBe("limit:b:supply/replaceSupply+strongerSwitch");
    expect(pair.leaves).toBeUndefined();
    expect(fixes[0]).toBe(pair);
    // Z13: the two changes and the reason are lines of their own, for the page to lay out as a short list.
    expect(pair.steps).toMatchObject([{ key: "circuit.fix.replaceSupply" }, { key: "circuit.fix.strongerSwitch", vars: { part: { part: "s" } } }]);
    expect(pair.text).toBe(pair.steps![0]);
    expect(pair.why).toEqual({ key: "circuit.fix.both" });
    // Both changes are in the circuit it makes, and with them both tests pass.
    expect(pair.circuit.parts.find((part) => part.id === "b")!.kind).toBe("aa");
    expect(Number(pair.circuit.parts.find((part) => part.id === "s")!.options.most)).toBeGreaterThan(0.3);
    for (const other of ["work", "burn"] as const) expect(told(pair.circuit, other).verdict).toBe("pass");
    // Read before and after it is done, it names the coin cell that was there and the switch.
    for (const on of [circuit, pair.circuit]) {
      expect(inWords("en", on, pair.steps![0])).toBe("Swap Coin cell for this: AA battery pack.");
      expect(inWords("en", on, pair.steps![1])).toMatch(/^Use one that can carry \d+ A for Switch\.$/);
      expect(inWords("en", on, pair.why!)).toBe("The two go together: with the first alone, something would get more than it can take.");
    }
    expect(inWords("es", pair.circuit, pair.steps![0])).toBe("Usa Pack de pilas AA en lugar de Pila de botón.");
    expect(inWords("es", pair.circuit, pair.why!)).toMatch(/^Las dos cosas van juntas/);
    for (const line of [...pair.steps!, pair.why!]) expect(inWords("es", circuit, line).length).toBeLessThanOrEqual(120);
  });
  it("stays one change that says what it leaves, where no second change settles it", () => {
    // A wire is missing. With it the motor runs; held still, it gets too hot and the switch carries too much. No one change more puts both right.
    const circuit = W({ b: ["aa", { cells: "4" }], s: ["switch"], m: ["motor"] }, ["b.plus s.1", "s.2 m.1"]);
    const fixes = fixesFor(circuit, "work", runTest(circuit, "work"));
    expect(fixes.map((fix) => fix.id)).toEqual(["loose:m/joinPin"]);
    expect(fixes[0].leaves?.length).toBe(2);
    expect(fixHint(fixes)).toBe("partly");
  });
  it("looks for the second change within bounds: eight tries for one first change, and a quarter of the time of the search", () => {
    for (const kind of ["motor", "gearmotor"]) for (const test of ["work", "burn"] as const) {
      const circuit = motor(kind);
      const tests: string[] = [];
      const [found, spent] = byWork((spent) => [findFixes(circuit, test, runTest(circuit, test), undefined, undefined, tests), spent()] as const);
      expect(found.ranOut).toBe(false);
      expect(new Set(tests).size).toBe(tests.length);
      // Measured: 10 or 11 tests in all and 375 to 480 ms on this clock, of the 12 000 ms the search has. Without the look for a second change it was 8 or 9 tests and 300 to 400 ms.
      expect(tests.length).toBeLessThanOrEqual(13);
      expect(spent).toBeLessThan(700);
    }
  });
  it("a swap names what was there, also when read on the circuit that has the new part", () => {
    const coin = W({ b: ["coin"], g: ["boost", { volts: 5 }], m: ["motor"] }, ["b.plus g.in", "g.out m.1", "m.2 g.gnd b.minus"]);
    const [fix] = fixesFor(coin, "work", runTest(coin, "work"));
    expect(fix.id).toBe("limit:b:supply/replaceSupply");
    const kind = inWords("en", coin, fix.text.vars!.kind as { key: string });
    expect(fix.circuit.parts.find((part) => part.id === "b")!.kind).not.toBe("coin");
    for (const on of [coin, fix.circuit]) {
      expect(inWords("en", on, fix.text)).toBe(`Swap Coin cell for this: ${kind}.`);
      expect(inWords("es", on, fix.text)).toMatch(/ en lugar de Pila de botón\.$/);
    }
    // One coin cell of two, so that its name has a number.
    const two = W({ b: ["coin"], b2: ["coin"], s: ["switch"], m: ["motor"] }, ["b.plus s.1", "s.2 m.1", "m.2 b2.minus", "b.minus b2.plus"]);
    const second = fixesFor(two, "work", runTest(two, "work")).find((item) => item.finding === "limit:b2:supply")!;
    for (const on of [two, second.circuit]) expect(inWords("en", on, second.text)).toMatch(/^Swap Coin cell 2 for this: /);
  });
});


describe("a fix of more than one change, as the page shows it", { timeout: 120_000 }, () => {
  const fixKeys = (Object.keys(circuitEs) as (keyof typeof circuitEs)[]).filter((key) => key.startsWith("circuit.fix."));
  /** A line as it is written in Spanish, with the names of parts and pins left as their slots: the words that are the line's own. */
  const written = (line: Parameters<typeof inWords>[2]): string => circuitEs[line.key as keyof typeof circuitEs].replace(/\{(\w+)\}/g, (slot, name: string) => {
    const value = line.vars?.[name];
    return typeof value === "object" && value !== null && "key" in value ? written(value) : slot;
  });
  it("is a line for each thing to do and the reason after them, none longer than 220 characters with the names in: the longest that was found", async () => {
    // A gear motor between the 5 V of a Pico and one of its pins. The switch for it has the most to say of all changes, and the board and the motor have long names.
    const circuit = await coded(python(15), W({ u: pico, m: ["gearmotor"] }, ["u.vbus m.1", "m.2 u.gp15"]));
    const fix = fixesFor(circuit, "work", runTest(circuit, "work")).find((item) => item.steps)!;
    expect(fix.id).toBe("limit:u:pin/fetBetweenDiode+ownUsb");
    expect(fix.steps!.map((step) => step.key)).toEqual(["circuit.fix.fet", "circuit.fix.betweenDiode", "circuit.fix.ownUsb"]);
    expect(fix.why!.key).toBe("circuit.fix.ownWhy");
    expect(fix.text).toBe(fix.steps![0]);
    const lines = [...fix.steps!, fix.why!];
    // As one text, which is how a pair was given at first, this is over 500 characters in Spanish. And the switch alone, as one line, was 275 with these names.
    for (const lang of ["en", "es"] as const) {
      const said = lines.map((line) => inWords(lang, circuit, line));
      expect(said.join(" ").length).toBeGreaterThan(500);
      for (const line of said) expect(line.length, line).toBeLessThanOrEqual(220);
      for (const line of lines) expect(inWords(lang, fix.circuit, line)).toBe(inWords(lang, circuit, line));
    }
    expect(lines.map((line) => inWords("es", circuit, line))).toEqual([
      "Haz que GP15 de Raspberry Pi Pico controle Motorreductor con un MOSFET N del tipo AO3400A: 220 Ω del pin a G, 10 kΩ de G al negativo y S al negativo.",
      "D va donde estaba el pin. Pon un diodo en paralelo con Motorreductor, con la raya hacia VBUS de Raspberry Pi Pico. Así, en alto se enciende y en bajo se apaga.",
      "Alimenta Motorreductor con un cargador USB aparte de la placa que pueda dar 1,5 A: su + va donde estaba VBUS de Raspberry Pi Pico y su − a GND de Raspberry Pi Pico.",
      "VBUS de Raspberry Pi Pico no da lo suficiente para Motorreductor. Para eso es la alimentación aparte de la placa.",
    ]);
    expect([runTest(fix.circuit, "work").verdict, runTest(fix.circuit, "burn").verdict]).toEqual(["pass", "pass"]);
  });
  it("a transistor at a pin is two lines, and none of them passes 220 characters with the longest names there are, in either language", () => {
    // The longest names that can stand in such a line: a pin of a board, something with a coil, and a pin of a board or the + of a supply that feeds it.
    const kinds = (pick: (def: (typeof CATALOG)[number]) => boolean) => CATALOG.filter(pick).map((def) => def.kind);
    const [boards, loads, feeds] = [kinds((def) => def.group === "board"), kinds((def) => (def.coil ?? []).length > 0), kinds((def) => def.group === "power")];
    expect([boards.length, loads.length, feeds.length].every((count) => count >= 3)).toBe(true);
    const all = W(Object.fromEntries([...boards, ...loads, ...feeds].map((kind) => [kind, [kind]])), []);
    const name = (lang: "en" | "es", ref: { part: string; pin?: string }) => inWords(lang, all, { key: "circuit.fix.two", vars: { a: ref, b: "" } }).replace(/ (and|y) $/, "");
    const longest = (lang: "en" | "es", refs: { part: string; pin?: string }[]) => refs.map((ref) => [ref, name(lang, ref)] as const).sort((a, b) => b[1].length - a[1].length)[0][0];
    const pinsOf = (list: string[]) => list.flatMap((kind) => partDef(kind)!.pins(all.parts.find((part) => part.id === kind)!).map((pin) => ({ part: kind, pin: pin.id })));
    const keys = ["npn", "fet", "npnAll", "npnEach", "fetAll", "low", "lowDiode", "lowAll", "lowEach", "between", "betweenDiode", "betweenUp"].map((key) => `circuit.fix.${key}` as keyof typeof circuitEn);
    for (const lang of ["en", "es"] as const) {
      const [pin, part, to] = [longest(lang, pinsOf(boards)), longest(lang, loads.map((kind) => ({ part: kind }))), longest(lang, pinsOf([...boards, ...feeds]))];
      const next = longest(lang, loads.filter((kind) => kind !== part.part).map((kind) => ({ part: kind })));
      const vars = { pin, part, to, leg: "D", model: "IRLZ44N", parts: { key: "circuit.fix.two", vars: { a: part, b: next } }, diode: { key: "circuit.fix.diodeEach", vars: { to } } };
      // The names are long ones: the pin with its board has 25 characters or more.
      expect(name(lang, pin).length).toBeGreaterThanOrEqual(25);
      for (const key of keys) {
        sameSlots(key);
        expect(inWords(lang, all, { key, vars }).length, `${lang} ${key}: ${inWords(lang, all, { key, vars })}`).toBeLessThanOrEqual(220);
      }
    }
  });
  it("is laid out by the page as a short numbered list with the reason under it, and a fix of one change stays one line", () => {
    const [one, two, why, rest] = ["One.", "Two.", "Why.", "Rest."].map((key) => ({ key }));
    const page = (fix: Parameters<typeof FixItem>[0]["fix"]) => renderToStaticMarkup(createElement(FixItem, { fix, say: (text) => text.key, t: (key, vars) => `${key}${vars?.count ?? ""}`, onFix: () => {} }));
    const button = (said: string) => `<button type="button" class="button button-primary" aria-label="circuit.fix.do: ${said}">circuit.fix.do</button>`;
    expect(page({ text: one, steps: [one, two], why })).toBe(`<li><div><ol class="circuit-fix-steps"><li><strong>One.</strong></li><li><strong>Two.</strong></li></ol><p class="build-hint">Why.</p></div>${button("One. Two.")}</li>`);
    // One change that is two things to do is the same list, with no reason under it.
    expect(page({ text: one, steps: [one, two] })).toBe(`<li><div><ol class="circuit-fix-steps"><li><strong>One.</strong></li><li><strong>Two.</strong></li></ol></div>${button("One. Two.")}</li>`);
    expect(page({ text: one })).toBe(`<li><div><strong>One.</strong></div>${button("One.")}</li>`);
    expect(page({ text: one, leaves: [rest, rest] })).toBe(`<li><div><strong>One.</strong><p class="build-hint">circuit.fix.leavesMore2 Rest.</p></div>${button("One.")}</li>`);
  });
  it("has the width of its result for its words on a narrow screen: no box of its own, no indent for the steps, and the button under the words", () => {
    // Measured in a browser at 320 px: the words of a fix had 177 px of the 258 px of the result, and the longest step ran to 14 lines. With this rule they have 224 px.
    const css = readFileSync(`${process.cwd()}/src/components/circuit/circuit.css`, "utf8");
    const narrow = /@media \(max-width: (\d+)px\) \{([^@]*\.build-fixes[^@]*)\n\}/.exec(css)!;
    expect(Number(narrow[1])).toBeGreaterThanOrEqual(430);
    const rule = (selector: string) => narrow[2].split("\n").find((line) => line.trim().startsWith(`${selector} {`)) ?? "";
    expect(rule(".circuit .build-fixes > ul > li")).toMatch(/padding: 12px 0;.*border-width: 1px 0 0;/);
    expect(rule(".circuit .build-fixes > ul > li > div")).toMatch(/flex-basis: 100%;/);
    expect(rule(".circuit .build-fixes .circuit-fix-steps")).toMatch(/padding-left: 0;.*list-style-position: inside;/);
  });
  it("names the + of the new supply in the change it goes with, without that line passing 220 characters", async () => {
    // The same motor from the pin to minus, with no diode: the switch names twice where the motor goes, and each time it is the + of the charger.
    const circuit = await coded(python(15), W({ u: pico, m: ["gearmotor"] }, ["u.gp15 m.1", "m.2 u.gnd"]));
    const fix = fixesFor(circuit, "work", runTest(circuit, "work")).find((item) => item.steps)!;
    expect(fix.id).toBe("limit:u:pin/fetLowDiode+ownUsb");
    expect(fix.steps!.map((step) => step.key)).toEqual(["circuit.fix.ownAddUsb", "circuit.fix.fet", "circuit.fix.lowDiode"]);
    expect(fix.steps![2].vars!.to).toEqual({ key: "circuit.fix.chargerPlus" });
    expect(inWords("es", circuit, fix.steps![1])).toBe("Haz que GP15 de Raspberry Pi Pico controle Motorreductor con un MOSFET N del tipo AO3400A: 220 Ω del pin a G, 10 kΩ de G al negativo y S al negativo.");
    expect(inWords("es", circuit, fix.steps![2])).toBe("Motorreductor va entre + del cargador y D, con un diodo en paralelo y la raya hacia + del cargador. En alto se sigue encendiendo.");
    expect(inWords("en", circuit, fix.steps![2])).toBe("Gear motor goes between the charger's + and D, with a diode across it whose stripe points to the charger's +. High still turns it on.");
    // As one line the switch was 247 characters here in Spanish, and 232 in English. Now no line passes 220 with the names in, in either language.
    for (const lang of ["en", "es"] as const) for (const line of [...fix.steps!, fix.why!]) expect(inWords(lang, circuit, line).length, line.key).toBeLessThanOrEqual(220);
    for (const line of [...fix.steps!, fix.why!]) expect(written(line).length, line.key).toBeLessThanOrEqual(220);
    // And so for every change that can have the + of a new supply put where it names a pin of the board. Not the ones for what hangs on that pin already: those are said as they are, with the supply after them.
    const longest = Math.max(circuitEs["circuit.fix.chargerPlus"].length, circuitEs["circuit.fix.cellsPlus"].length);
    const taking = fixKeys.filter((key) => circuitEs[key].includes("{to}") && !/between/i.test(key));
    expect(taking).toEqual(expect.arrayContaining(["circuit.fix.moveWire", "circuit.fix.joinPin", "circuit.fix.low", "circuit.fix.lowDiode", "circuit.fix.lowAll"]));
    for (const key of taking) expect(circuitEs[key].replace(/\{to\}/g, "x".repeat(longest)).length, key).toBeLessThanOrEqual(220);
    // Nothing is put in that is then taken out: the motor never hangs on the 5 V of the board.
    const [own] = added(circuit, fix.circuit, "usb");
    expect(together(fix.circuit, "m.1", `${own.id}.plus`)).toBe(true);
    expect(together(fix.circuit, "m.1", "u.vbus")).toBe(false);
    expect([runTest(fix.circuit, "work").verdict, runTest(fix.circuit, "burn").verdict]).toEqual(["pass", "pass"]);
  });
});

describe("a fix on one tab, held against the tests of the other tabs", { timeout: 120_000 }, () => {
  it.each([["from the pin to minus", ["u.gp15 m.1", "m.2 u.gnd"]], ["between the 5 V of the board and the pin", ["u.vbus m.1", "m.2 u.gp15"]]])("a gear motor on a pin of a Pico gets the same switch on the tab about burning as on the tab about working: %s", async (_, nets) => {
    // An NPN from the 5 V of the board stops the pin burning, and with the 3.3 V of the pin on its base it lets too little through for the motor to move its load.
    // That is why the tab about working never offered it. The tab about burning did, as it only asked whether anything gets too much.
    const circuit = await coded(python(15), W({ u: pico, m: ["gearmotor"] }, nets));
    expect(failed(told(circuit, "work"))).toEqual(expect.arrayContaining(["limit:u:pin", "tooHeavy:m"]));
    const [work, burn] = (["work", "burn"] as const).map((test) => fixesFor(circuit, test, runTest(circuit, test)).find((fix) => fix.finding === "limit:u:pin")!);
    expect(burn.id).toBe(work.id);
    expect(burn.id).toMatch(/^limit:u:pin\/fet\w+\+ownUsb$/);
    expect(burn.steps).toEqual(work.steps);
    expect(burn.leaves).toBeUndefined();
    expect([runTest(burn.circuit, "work").verdict, runTest(burn.circuit, "burn").verdict]).toEqual(["pass", "pass"]);
  });
  it.each(["motor", "gearmotor"])("a diode for a %s that its battery cannot turn says on the tab about burning, as on the tab about working, that it still does not turn", (kind) => {
    const circuit = W({ b: ["coin"], s: ["switch"], m: [kind] }, ["b.plus s.1", "s.2 m.1", "m.2 b.minus"]);
    const stuck = runTest(circuit, "work").findings.find((item) => item.id === "tooHeavy:m")!;
    expect(stuck.level).toBe("fail");
    for (const test of ["work", "burn"] as const) {
      const diode = fixesFor(circuit, test, runTest(circuit, test)).find((fix) => fix.id === "noFlyback:m/addDiode")!;
      expect(failed(told(diode.circuit, "work"))).toContain("tooHeavy:m");
      expect(diode.leaves!.map((text) => text.key), test).toContain(stuck.text.key);
    }
  });
});

describe("what a mover says it did", { timeout: 120_000 }, () => {
  /** A part of the library, as a part of a circuit, with what its sheet says. */
  const bought = (id: string) => {
    const item = ELECTRIC_ITEMS.find((entry) => entry.id === id)!;
    const made = fromMotion(easyJob({ ...emptyDesign(id, "bought"), bought: fromItem(item) }));
    if ("why" in made) throw new Error(made.why);
    return { own: made.own, sheet: item.n };
  };
  it("a motor that a weight drags backwards has turned, and has not done its work", () => {
    const { own, sheet } = bought("mabuchi-fk-180sh-14180");
    const hung = (share: number): Circuit => wire("x", { b: ["bench", { volts: 12, most: 5 }], m: [`own:${own.id}`, { against: share * sheet.stallNm, pull: "weighs" }] }, ["b.plus m.p1", "b.minus m.p2"], [own]);
    // A third more than it can hold: the weight wins, and the shaft goes the wrong way.
    const dragged = new Sim(hung(1.3));
    dragged.run(0.3);
    const back = dragged.state("m")!.read;
    expect(back.rpm).toBeLessThan(0);
    expect(back.moved).toBeGreaterThan(20);
    expect(back.did).toBe(0);
    expect(failed(told(hung(1.3)))).toContain("tooHeavy:m");
    // Half of it: it lifts the weight, and that is its work done.
    const lifted = new Sim(hung(0.5));
    lifted.run(0.3);
    expect(lifted.state("m")!.read).toMatchObject({ did: 1 });
    expect(lifted.state("m")!.read.rpm).toBeGreaterThan(0);
    expect(lifted.state("m")!.read.moved).toBeGreaterThan(20);
    expect(failed(told(hung(0.5)))).not.toContain("tooHeavy:m");
  });
  it("the turning force a motor shows is what comes out of it, as on its sheet, and not what its own friction eats as well", () => {
    for (const id of ["adafruit-3777-tt", "pololu-3042-n20-150", "feetech-fs90r"]) {
      const { own, sheet } = bought(id);
      const sim = new Sim(wire("x", { b: ["bench", { volts: sheet.volts, most: 5 }], m: [`own:${own.id}`, { against: 0, jam: "yes" }] }, ["b.plus m.p1", "b.minus m.p2"], [own]));
      sim.run(1);
      expect(sim.state("m")!.read.torque / sheet.stallNm, id).toBeGreaterThan(0.95);
      expect(sim.state("m")!.read.torque / sheet.stallNm, id).toBeLessThan(1.05);
    }
  });
  // Its sheet (static.chipdip.ru/lib/707/DOC022707651.pdf): 15 mm/s with nothing on it, most power at 30 N and 8 mm/s, 45 N the most it
  // may be loaded with, 210 mA held still at 12 V. The line through those speeds reaches standstill at 30 x 15 / 7 = 64 N. Before, the
  // 210 mA were read as its current at full load: held still it took 0.28 A, and a load of 60 N was moved without a word.
  it("a pushing motor held still pushes what the line of its sheet gives and takes the current of its sheet; more than its sheet allows on it is past a limit", () => {
    const { own, sheet } = bought("actuonix-pq12-63-12");
    expect([sheet.pushN, sheet.ampsLoad]).toEqual([45, 0.21]);
    const with_ = (set: Set): Circuit => wire("x", { b: ["bench", { volts: 12, most: 5 }], m: [`own:${own.id}`, set] }, ["b.plus m.p1", "b.minus m.p2"], [own]);
    const after = (set: Set): Record<string, number> => { const sim = new Sim(with_(set)); sim.run(1); return { ...sim.state("m")!.read, amps: Math.abs(sim.state("m")!.amps[0]) }; };
    const held = after({ against: 0, jam: "yes" });
    expect(held.push).toBeGreaterThan(61);
    expect(held.push).toBeLessThan(67.5);
    expect(held.amps).toBeGreaterThan(0.2);
    expect(held.amps).toBeLessThan(0.22);
    // Both figures stand on the page at all times, held or not: the most its sheet allows, and what it pushes held still at its full voltage.
    const free = after({ against: 0 });
    for (const read of [held, free]) {
      expect(read.allowed).toBeCloseTo(45, 3);
      expect(Math.abs(read.held - held.push)).toBeLessThan(1.5);
    }
    // What other pages plan with comes out of its numbers as the 45 N of its sheet.
    const { each, amps, rub, keeps } = own.numbers;
    expect((each * amps - rub) * (keeps / 100)).toBeCloseTo(45, 6);
    // 44 N it moves, at about the 4.5 mm a second of its sheet's line, and that is within its sheet.
    const loaded = after({ against: 44 });
    expect(loaded.did).toBe(1);
    expect(loaded.way).toBeGreaterThan(4);
    expect(loaded.way).toBeLessThan(5.5);
    expect(failed(told(with_({ against: 44 }))).filter((id) => /tooHeavy|:load$/.test(id))).toEqual([]);
    // 50 N it still moves, slower, as it would on a bench. Its sheet does not allow it, and the test says so.
    const over = after({ against: 50 });
    expect(over.did).toBe(1);
    expect(over.way).toBeGreaterThan(2.5);
    expect(over.way).toBeLessThan(4);
    const said = told(with_({ against: 50 }));
    expect(failed(said)).toContain("limit:m:load");
    expect(failed(said)).not.toContain("tooHeavy:m");
    const text = said.findings.find((item) => item.id === "limit:m:load")!.text;
    expect(text).toMatchObject({ key: "circuit.limit.load", vars: { now: { u: "N" }, max: { u: "N" } } });
    expect((text.vars!.now as { n: number }).n).toBeCloseTo(50, 3);
    expect((text.vars!.max as { n: number }).n).toBeCloseTo(45, 3);
    // 70 N is more than it pushes at all: it stands.
    expect(after({ against: 70 })).toMatchObject({ did: 0, jammed: 1 });
    expect(failed(told(with_({ against: 70 })))).toEqual(expect.arrayContaining(["tooHeavy:m", "limit:m:load"]));
  });
  it("in its own circuit, a pushing motor with more on it than its sheet allows is offered less to move, and never a wire from what drives it to minus", async () => {
    const item = ELECTRIC_ITEMS.find((entry) => entry.id === "actuonix-pq12-63-12")!;
    const made = fromMotion(easyJob({ ...emptyDesign(item.id, "bought"), bought: fromItem(item) }));
    if ("why" in made) throw new Error(made.why);
    // A part gets a new name each time it is made. The list of kept circuits needs the same one every time.
    const { circuit } = wireUp({ ...made, own: { ...made.own, id: "pq12" } }, "x")!;
    await build(circuit.parts.find((part) => part.kind === "uno")!.code!);
    const mover = circuit.parts.find((part) => part.kind === "own:pq12")!;
    const loadedWith = (against: number): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => (part === mover ? { ...part, values: { ...part.values, against } } : part)) });
    expect(told(circuit).verdict).toBe("pass");
    const heavy = loadedWith(50);
    expect(failed(told(heavy))).toContain(`limit:${mover.id}:load`);
    const fixes = offered(heavy);
    // Two findings, two fixes since round 9 (Z20): the heat has one of its own, a load it stays cool with at the rests the code has. Before, only the load past its sheet had one.
    expect(fixes.map((fix) => fix.key)).toEqual(["lighterRest", "lighterTo"]);
    for (const fix of fixes) {
      expect(fix.after).toMatchObject({ verdict: "pass" });
      expect(told(fix.circuit, "burn").verdict).toBe("pass");
      expect(fix.circuit.parts.find((part) => part.id === mover.id)!.values.against).toBeLessThanOrEqual(45);
    }
    // 44 N is within its sheet, but the rests in this code were worked out for less: it gets too hot. Before, the answer to that was
    // a wire from GND to one of the two pins that drive it, which shorts the driver each time it drives the other way.
    const warm = loadedWith(44);
    expect(failed(told(warm))).toEqual([`limit:${mover.id}:heat`]);
    for (const fix of offered(warm)) {
      expect(fix.key).not.toBe("joinPin");
      const driver = fix.circuit.parts.find((part) => part.kind === "driver2")!;
      const graph = graphOf(fix.circuit);
      for (const pin of ["ao1", "ao2"]) for (const pole of ["vm", "gnd"]) expect(graph.netOf(driver.id, pin)).not.toBe(graph.netOf(driver.id, pole));
    }
  });
  it("a servo that has its orders and cannot follow them says so, also when it is held where it already is", () => {
    const hand = (angle: number): [string, Set] => ["uno", { by: "hand", usb: "yes", d9: "servo", angle }];
    // The one of the catalog, held still at the angle it is told to keep: it strains at nothing, so `jammed` is 0, and it holds nothing.
    const plain = (jam: string, signal = true) => W({ b: ["bench", { volts: 5, most: 5 }], u: hand(90), s: ["servo", { jam }] }, ["b.plus s.plus", "b.minus s.minus u.gnd", ...(signal ? ["u.d9 s.signal"] : [])]);
    const read = (circuit: Circuit, id = "s") => { const sim = new Sim(circuit); sim.run(1); return sim.state(id)!.read; };
    expect(read(plain("yes"))).toMatchObject({ told: 1, stuck: 1, holds: 0, jammed: 0 });
    expect(read(plain("no"))).toMatchObject({ told: 1, stuck: 0, holds: 1, jammed: 0 });
    // With no signal it has no orders, and it is not stuck either.
    expect(read(plain("yes", false))).toMatchObject({ told: 0, stuck: 0, holds: 0 });
    // One typed in from its sheet, with more on its arm than it turns: the same.
    const { own, sheet } = bought("feetech-fs90");
    const loaded = (share: number): Circuit => wire("x", { b: ["bench", { volts: sheet.volts, most: 5 }], u: hand(90), s: [`own:${own.id}`, { against: share * sheet.stallNm }] }, ["b.plus s.p1", "b.minus s.p2 u.gnd", "u.d9 s.p3"], [own]);
    expect(read(loaded(1.2))).toMatchObject({ told: 1, stuck: 1, holds: 0, did: 0 });
    expect(read(loaded(0.5))).toMatchObject({ told: 1, stuck: 0, holds: 1, did: 1 });
    // And the page has words for it, in both languages.
    expect(tr("en", "circuit.state.stuck")).toMatch(/cannot follow/);
    expect(tr("es", "circuit.state.stuck")).toMatch(/no puede cumplirlas/);
  });
});

describe("on the tab about burning, what makes a part work comes first", { timeout: 120_000 }, () => {
  it("a small motor driver that carries too much with its motor held still gets a stronger one from the catalog, with a supply of its own", async () => {
    const once = "from machine import Pin\nimport time\na = Pin(14, Pin.OUT)\nwhile True:\n    a.value(1)\n    time.sleep_ms(400)\n    a.value(0)\n    time.sleep_ms(400)\n";
    const circuit = await coded(once, W({ u: picoUsb, d: ["driver1"], k: ["cap", { farads: 1e-4, type: "can" }], m: ["gearmotor", { model: "6 V", load: 30 }] }, ["u.vbus d.vcc k.1", "u.gp14 d.ia", "d.ib d.gnd u.gnd k.2", "d.oa m.1", "d.ob m.2"]));
    const before = runTest(circuit, "burn");
    expect(before.findings.filter((item) => item.level === "fail").map((item) => item.id)).toEqual(expect.arrayContaining(["limit:u:five", "limit:d:amps"]));
    const fixes = fixesFor(circuit, "burn", before);
    expect(fixes.map((fix) => fix.id)).toEqual(["limit:d:amps/strongerTwo+ownUsb"]);
    const [fix] = fixes;
    expect(fix.leaves).toBeUndefined();
    expect(fix.circuit.parts.find((part) => part.id === "d")!.kind).toBe("driver2");
    // Each wire is where the pin is that does the same, its logic is on the board's 3.3 V, and the motor's supply is off the board.
    expect(together(fix.circuit, "d.ain1", "u.gp14")).toBe(true);
    expect(together(fix.circuit, "d.ao1", "m.1")).toBe(true);
    expect(together(fix.circuit, "d.ao2", "m.2")).toBe(true);
    for (const pin of ["vcc", "stby", "pwma"]) expect(together(fix.circuit, `d.${pin}`, "u.3v3")).toBe(true);
    expect(together(fix.circuit, "d.vm", "u.vbus")).toBe(false);
    expect(together(fix.circuit, "d.vm", "k.1")).toBe(true);
    expect([runTest(fix.circuit, "work").verdict, runTest(fix.circuit, "burn").verdict]).toEqual(["pass", "pass"]);
    // Every line is there in both languages, and none is long.
    const lines = fix.steps!.map((line) => line.key);
    expect(lines).toEqual(["circuit.fix.swapDriver", "circuit.fix.pinsTwo", "circuit.fix.logicTwo", "circuit.fix.ownUsb"]);
    for (const key of ["swapDriver", "pinsTwo", "logicTwo", "logicSame", "pinsLimit", "limitSet"] as const) {
      const [en, es] = [circuitEn[`circuit.fix.${key}`], circuitEs[`circuit.fix.${key}`]];
      expect(es.length).toBeLessThanOrEqual(220);
      expect((es.match(/\{\w+\}/g) ?? []).sort()).toEqual((en.match(/\{\w+\}/g) ?? []).sort());
    }
  });
  it("on a supply of 7 V, where the two-motor driver would carry too much as well, it is the one with a limit, with the resistor that sets it", () => {
    const circuit = W({ b: ["bench", { volts: 7, most: 5 }], s: ["switch", { closed: "yes", most: "3" }], d: ["driver1"], m: ["gearmotor", { model: "6 V", load: 20 }] }, ["b.plus d.vcc s.1", "s.2 d.ia", "d.ib d.gnd b.minus", "d.oa m.1", "d.ob m.2"]);
    const before = runTest(circuit, "burn");
    const hot = before.findings.filter((item) => item.level === "fail" && item.part === "d");
    expect(hot.length).toBeGreaterThan(0);
    const fix = fixesFor(circuit, "burn", before).find((item) => item.finding === hot[0].id)!;
    expect(fix.id).toBe(`${hot[0].id}/strongerLimit`);
    expect(fix.circuit.parts.find((part) => part.id === "d")!.kind).toBe("driverLimit");
    const [set] = added(circuit, fix.circuit, "resistor");
    // The limit is one with which the motor itself does not get too hot when it is held still: lower than the most the driver could carry.
    expect(set.values.ohms).toBeGreaterThan(22000);
    expect(together(fix.circuit, `${set.id}.1`, "d.ilim") && together(fix.circuit, `${set.id}.2`, "d.gnd")).toBe(true);
    expect(fix.steps!.map((line) => line.key)).toEqual(["circuit.fix.swapDriver", "circuit.fix.pinsLimit", "circuit.fix.limitSet"]);
    expect([runTest(fix.circuit, "work").verdict, runTest(fix.circuit, "burn").verdict]).toEqual(["pass", "pass"]);
  });
  it("a resistor that holds a relay's coil back and gets too hot: the size that lets the relay pull comes before the size that only stands the heat", () => {
    const circuit = W({ b: ["bench", { volts: 12, most: 1 }], s: ["switch"], r0: R(330), k: ["relay"], d: ["diode"], r: R(1000), l: ["led"] }, ["b.plus s.1 k.com", "s.2 r0.1", "r0.2 k.c1 d.k", "k.c2 d.a b.minus", "k.no r.1", "r.2 l.a", "l.k b.minus"]);
    expect(failed(told(circuit, "work"))).toContain("neverPulls:k");
    const fixes = fixesFor(circuit, "burn", runTest(circuit, "burn"));
    expect(fixes.map((fix) => fix.id)).toEqual(["neverPulls:k/smallerResistorSize", "limit:r0:watts/watts"]);
    expect([runTest(fixes[0].circuit, "work").verdict, runTest(fixes[0].circuit, "burn").verdict]).toEqual(["pass", "pass"]);
    // It is the one the tab about working gives.
    expect(JSON.stringify(fixes[0].text)).toBe(JSON.stringify(fixesFor(circuit, "work", runTest(circuit, "work"))[0].text));
  });
  it("a relay on a coin cell: the battery with which it pulls comes before the one that only stops the cell being overloaded, and before the diode", () => {
    const circuit = W({ b: ["coin"], s: ["switch"], k: ["relay"], r: R(330), l: ["led"] }, ["b.plus s.1 k.com", "s.2 k.c1", "k.c2 b.minus l.k", "k.no r.1", "r.2 l.a"]);
    expect(failed(told(circuit, "work"))).toContain("neverPulls:k");
    const fixes = fixesFor(circuit, "burn", runTest(circuit, "burn"));
    const works = fixes.map((fix) => runTest(fix.circuit, "work").verdict === "pass");
    expect(works[0]).toBe(true);
    expect([runTest(fixes[0].circuit, "work").verdict, runTest(fixes[0].circuit, "burn").verdict]).toEqual(["pass", "pass"]);
    const diode = fixes.findIndex((fix) => fix.id === "noFlyback:k/addDiode");
    expect(diode).toBeGreaterThan(0);
    expect(works[diode]).toBe(false);
    expect(fixes[diode].leaves!.length).toBeGreaterThan(0);
  });
});

keepCases("round7");

/** The nets of a circuit, each as the pins on it. */
const netsOf = (circuit: Circuit) => graphOf(circuit).nets.map((nodes) => nodes.map((node) => `${node.part.id}.${node.pin.id}`));
interface Shown { set?: Set; code?: (text: string) => string; nets?: (nets: string[][]) => string[][]; more?: Parts; /** Parts that are taken out. */ drop?: string[] }
/** The example of a module, with board `p` and module `m`, changed as asked. */
async function shown(kind: string, board: "uno" | "pico", { set = {}, code = (text) => text, nets = (all) => all, more = {}, drop = [] }: Shown = {}): Promise<Circuit> {
  const from = demo(kind, board, kind)!;
  const text = code(from.parts.find((part) => part.id === "p")!.code!);
  programs.set(text, (board === "uno" ? await build(text) : check(text)).program!);
  const parts = { ...Object.fromEntries(from.parts.filter((part) => !drop.includes(part.id)).map((part) => [part.id, [part.kind, { ...part.values, ...part.options, ...(part.id === "m" ? set : {}) }]])), ...more } as Parts;
  const next = W(parts, nets(netsOf(from)).filter((net) => net.length > 1).map((net) => net.join(" ")));
  return { ...next, parts: next.parts.map((part) => (part.id === "p" ? { ...part, code: text } : part)) };
}
/** What the board prints in a live run, line by line. */
const printed = (circuit: Circuit, seconds = 4) => { const brains = brainsFor(circuit); new Sim(circuit, undefined, brains).run(seconds); return brains.get("p")!.hear().trim().split(/\r?\n/); };
const POWER = ["m.vcc", "m.gnd"];
/** The module fed by a battery of its own, with no minus in common with the board. */
const ownBattery = (cells: string): Shown => ({ nets: (all) => [...all.map((net) => net.filter((ref) => !POWER.includes(ref))), ["b.plus", "m.vcc"], ["b.minus", "m.gnd"]], more: { b: ["aa", { cells }] } });
/** The module fed by a bench supply that gives no more than this many amps. */
const starved = (amps: number): Shown => ({ nets: (all) => [...all.map((net) => [...net.filter((ref) => ref !== "m.vcc"), ...(net.includes("p.gnd") ? ["w.minus"] : [])]), ["w.plus", "m.vcc"]], more: { w: ["bench", { volts: 5, most: amps }] } });
const failing = (circuit: Circuit, test: "work" | "burn" = "work") => runTest(circuit, test).findings.filter((item) => item.level === "fail").map((item) => item.id);

describe("a module whose supply gives way under it", { timeout: 300_000 }, () => {
  const white = (n: number) => () => `#include <Adafruit_NeoPixel.h>\nAdafruit_NeoPixel strip(${n}, 6, NEO_GRB + NEO_KHZ800);\nvoid setup() {\n  strip.begin();\n  for (int i = 0; i < ${n}; i++) strip.setPixelColor(i, 255, 255, 255);\n  strip.show();\n}\nvoid loop() { delay(100); strip.show(); }\n`;
  it.each([12, 30, 60])("a strip of %i lights at full white on the 5 V pin of an Uno: the pin that gives too much leads, and nothing is said of DIN or the code", async (count) => {
    const circuit = await shown("strip", "uno", { set: { count }, code: white(count) });
    const report = runTest(circuit, "work");
    const bad = report.findings.filter((item) => item.level !== "ok");
    expect(bad[0].id).toBe("limit:p:five");
    expect(report.headline).toMatchObject({ key: "circuit.work.breaks", vars: { part: { part: "p" } } });
    expect(bad.map((item) => item.id).filter((id) => !/^(limit:p:five|dropsOut:m)$/.test(id))).toEqual([]);
    expect(bad.some((item) => item.where === "code" || item.pin === "din")).toBe(false);
    // Nothing burns of a pulse that short, and the other tab says what it could not try.
    if (count > 12) expect(runTest(circuit, "burn")).toMatchObject({ verdict: "pass", headline: { key: "circuit.burn.passCut", vars: { part: { part: "m" } } } });
  });
  it("the strip of 30 gets a supply of its own, and with that both tests pass", async () => {
    const circuit = await shown("strip", "uno", { set: { count: 30 }, code: white(30) });
    const fixes = offered(circuit);
    expect(fixes.map((fix) => fix.key)).toContain("ownUsb");
    const own = fixes.find((fix) => fix.key === "ownUsb")!;
    expect(own.after.verdict).toBe("pass");
    expect(told(own.circuit, "burn").verdict).toBe("pass");
  });
  it.each([["oled", 0.0008], ["sonar", 0.0008], ["sd", 0.0077]] as const)("%s on a supply that gives 40 %% of what it takes: the supply is named, not the wires or the code", async (kind, amps) => {
    const report = runTest(await shown(kind, "uno", starved(amps)), "work");
    expect(report.findings.filter((item) => item.level === "fail").map((item) => item.id)).toEqual(["dropsOut:m"]);
    expect(report.headline).toMatchObject({ key: "circuit.work.breaks", vars: { part: { part: "w" } } });
  });
  it("a bench supply held to 1 A under 60 lights is let give more, and then both tests pass", async () => {
    const circuit = await shown("strip", "uno", { set: { count: 60 }, code: white(60), nets: (all) => [...all.map((net) => [...net.filter((ref) => ref !== "m.vcc"), ...(net.includes("p.gnd") ? ["w.minus"] : [])]), ["w.plus", "m.vcc"]], more: { w: ["bench", { volts: 5, most: 1 }] } });
    expect(failing(circuit)).toContain("dropsOut:m");
    const fix = offered(circuit).find((one) => one.key === "benchAmps")!;
    expect(fix.after.verdict).toBe("pass");
    expect(told(fix.circuit, "burn").verdict).toBe("pass");
  });
});

describe("a temperature probe with no resistor to hold its wire high", { timeout: 120_000 }, () => {
  const bare = (pin: string): Shown => ({ drop: ["r"], nets: (all) => [...all.map((net) => net.filter((ref) => !ref.startsWith("r."))), [pin, "m.dq"]].map((net) => [...new Set(net)]) });
  it("on a board with MicroPython the driver switches on the weak resistor of the pin: a warning, and the run reads the probe", async () => {
    const circuit = await shown("wire1", "pico", bare("p.gp2"));
    const report = runTest(circuit, "work");
    expect(report.verdict).toBe("pass");
    expect(report.findings.find((item) => item.id === "module.needsPull:m")).toMatchObject({ level: "warn", text: { key: "circuit.module.needsPullWeak" } });
    expect(printed(circuit).at(-1)).toMatch(/^22\.0/);
    expect(offered(circuit).find((fix) => fix.key === "pullWith")?.after.ids).toEqual([]);
  });
  it("on an Uno nothing holds it high: a failure, and the run reads nothing", async () => {
    const circuit = await shown("wire1", "uno", bare("p.d2"));
    expect(failing(circuit)).toEqual(["module.needsPull:m"]);
    expect(printed(circuit).at(-1)).toMatch(/^-127/);
  });
});

describe("a module that is not what the code takes it for, or is set to what it cannot measure", { timeout: 120_000 }, () => {
  it.each(["uno", "pico"] as const)("a DHT11 read as a DHT22 on %s: the report says so, and the change that is offered makes it pass", async (board) => {
    const circuit = await shown("dht", board, { set: { type: "DHT11" } });
    const report = runTest(circuit, "work");
    expect(report.headline.key).toBe("circuit.work.codeMistake");
    expect(report.findings.filter((item) => item.level === "fail")).toMatchObject([{ id: "module.otherType:m", where: "code", text: { vars: { has: "DHT11", told: "DHT22" } } }]);
    expect(printed(circuit).at(-1)).not.toMatch(/22\.0+ ?C\s+45\.0/);
    expect(offered(circuit).find((fix) => fix.key === "partType")?.after.verdict).toBe("pass");
  });
  it("a DHT22 read as a DHT11 is told the same way", async () => {
    expect(failing(await shown("dht", "uno", { code: (text) => text.replace(/DHT22/g, "DHT11") }))).toEqual(["module.otherType:m"]);
  });
  it("a screen of 32 rows started as one of 64", async () => {
    expect(failing(await shown("oled", "pico", { set: { rows: "32" } }))).toEqual(["module.otherSize:m"]);
    expect(failing(await shown("oled", "pico"))).toEqual([]);
  });
  it.each([["sonar", "pico", { cm: 450 }, "cm"], ["sonar", "uno", { cm: 450 }, "cm"], ["dht", "uno", { type: "DHT11", celsius: -10 }, "celsius"], ["scale", "uno", { kg: 30, cell: "20" }, "kg"]] as const)("%s on %s set beyond what it measures: a warning, and the headline says it", async (kind, board, set, key) => {
    const code = kind === "dht" ? (text: string) => text.replace(/DHT22/g, "DHT11") : undefined;
    const report = runTest(await shown(kind, board, { set, ...(code ? { code } : {}) }), "work");
    expect(report.findings.filter((item) => item.level !== "ok")).toMatchObject([{ id: `module.range:m.${key}`, level: "warn", part: "m" }]);
    expect(report).toMatchObject({ verdict: "pass", headline: { key: "circuit.work.range", vars: { part: { part: "m" } } } });
  });
  it("within what it measures nothing is said", async () => {
    expect(runTest(await shown("sonar", "pico", { set: { cm: 399 } }), "work")).toMatchObject({ verdict: "pass", headline: { key: "circuit.code.runs" } });
  });
});

describe("a signal of 3.3 V into a module fed with 5 V, through a resistor", { timeout: 120_000 }, () => {
  const onFive: Shown = { nets: (all) => all.map((net) => (net.includes("m.vcc") ? ["p.vbus", "m.vcc"] : net)) };
  it("the resistor in the wire does not hide it", async () => {
    const report = runTest(await shown("strip", "pico", onFive), "work");
    expect(report.findings.filter((item) => item.level !== "ok")).toMatchObject([{ id: "module.signalLow:m", level: "warn", pin: "din" }]);
  });
  it("fed with 3.3 V there is nothing to say", async () => {
    expect(runTest(await shown("strip", "pico"), "work").findings.filter((item) => item.level !== "ok")).toEqual([]);
  });
});

describe("signals of 5 V into a module that stands less", { timeout: 300_000 }, () => {
  const direct: Shown = { drop: ["s"], nets: (all) => { const side = (pin: string) => all.find((net) => net.includes(pin)) ?? []; return [...all.filter((net) => !net.some((ref) => /^s\.[ab]\d$/.test(ref))).map((net) => net.filter((ref) => !ref.startsWith("s."))), ...Array.from({ length: 8 }, (_, k) => [...side(`s.a${k + 1}`), ...side(`s.b${k + 1}`)].filter((ref) => !ref.startsWith("s.")))]; } };
  it("a card reader straight on the pins of an Uno gets too much, and a level shifter in between makes both tests pass", async () => {
    const circuit = await shown("rfid", "uno", direct);
    const report = runTest(circuit, "work");
    expect(report.findings.filter((item) => item.level === "fail").map((item) => item.id)).toEqual(["limit:m:pinVolts"]);
    expect(runTest(circuit, "burn").findings.filter((item) => item.level === "fail").map((item) => item.id)).toEqual(["limit:m:pinVolts"]);
    const fix = fixesFor(circuit, "work", report).find((one) => one.id.endsWith("/shiftBetween"))!;
    expect(fix.steps?.map((step) => step.key)).toEqual(["circuit.fix.shiftAdd", "circuit.fix.shiftPower", "circuit.fix.shiftWires"]);
    expect([told(fix.circuit).verdict, told(fix.circuit, "burn").verdict]).toEqual(["pass", "pass"]);
  });
  it("the example with its level shifter passes both, and the receiver that takes a line of 5 V on its RX fails", async () => {
    const whole = await shown("rfid", "uno");
    expect([told(whole).verdict, told(whole, "burn").verdict]).toEqual(["pass", "pass"]);
    const gps = await shown("gps", "uno", { code: (text) => text.replace("void setup() {", "void setup() {\n  pinMode(7, OUTPUT);\n  digitalWrite(7, HIGH);"), nets: (all) => [...all, ["p.d7", "m.rx"]] });
    expect(failing(gps)).toEqual(["limit:m:pinVolts"]);
  });
  it("the weak resistor inside a pin of the board is no such signal: under 0.2 mA the input holds it", async () => {
    const circuit = await shown("gps", "uno", { nets: (all) => all.map((net) => net.map((ref) => (ref === "m.tx" ? "m.rx" : ref))) });
    const report = runTest(circuit, "work");
    expect(report.findings.filter((item) => item.level !== "ok").map((item) => item.id)).toEqual(["loose:m.tx"]);
    expect(report.findings[0]).toMatchObject({ id: "loose:m.tx", level: "fail" });
    const fix = offered(circuit).find((one) => one.key === "moveWire")!;
    expect(fix.after.verdict).toBe("pass");
    expect(told(fix.circuit, "burn").verdict).toBe("pass");
  });
});

describe("a motion sensor, which a real one cannot be trusted with in its first minute", { timeout: 60_000 }, () => {
  it("the test says so in a note, in both languages", async () => {
    const report = runTest(await shown("pir", "pico"), "work");
    expect(report.notes.map((note) => note.key)).toContain("circuit.note.warmUp");
    expect(runTest(await shown("sonar", "pico"), "work").notes.map((note) => note.key)).not.toContain("circuit.note.warmUp");
    for (const all of [circuitEn, circuitEs] as Record<string, string>[]) expect(all["circuit.note.warmUp"]).toMatch(/minut/);
  });
});

describe("what the live run shows and what the test says of a module", { timeout: 600_000 }, () => {
  const VALID: Record<string, (line: string) => boolean> = {
    sonar: (line) => Math.abs(parseFloat(line) - 60) < 3, dht: (line) => /22\.0+ ?C\s+45\.0/.test(line), wire1: (line) => /^22\.0/.test(line), bme280: (line) => /1013\.25/.test(line),
    bh1750: (line) => /^300\.0+ lx/.test(line), gps: (line) => /48\.85837/.test(line), clock: (line) => /^2027/.test(line),
  };
  const broken = (board: "uno" | "pico"): [string, Shown | undefined][] => [
    ["as it is", undefined],
    ["on a battery of its own, with no minus shared", ownBattery(board === "uno" ? "3" : "2")],
    ["with its minus wire taken away", { nets: (all) => all.map((net) => net.filter((ref) => ref !== "m.gnd")) }],
    ["with its signal wires taken away", { nets: (all) => all.map((net) => net.filter((ref) => !ref.startsWith("m.") || POWER.includes(ref))) }],
  ];
  const cases = [...Object.keys(VALID).map((kind) => [kind, "pico", 4] as const), ...(["sonar", "bme280", "bh1750", "gps", "clock"] as const).map((kind) => [kind, "uno", 3] as const)];
  it.each(cases)("%s on %s: the test passes exactly when the run shows the value the part is set to", async (kind, board, count) => {
    for (const [name, change] of broken(board).slice(0, count)) {
      const circuit = await shown(kind, board, change);
      const [verdict, valid] = [runTest(circuit, "work").verdict, VALID[kind](printed(circuit).at(-1) ?? "")];
      expect([name, verdict, valid]).toEqual([name, change ? "fail" : "pass", !change]);
    }
  });
  it("a sensor on its own battery is told as that, and joining the two minus sides is what is offered", async () => {
    const circuit = await shown("bme280", "pico", ownBattery("2"));
    expect(failing(circuit)).toEqual(["noGround:p:m"]);
    expect(offered(circuit).map((fix) => [fix.key, fix.after.verdict])).toContainEqual(["joinGround", "pass"]);
  });
  it("a motion sensor with no minus shared: what the board reads does not follow the sensor", async () => {
    const said = await Promise.all((["yes", "no"] as const).map(async (moving) => printed(await shown("pir", "uno", { set: { moving }, ...ownBattery("3") })).at(-1)));
    expect(said[0]).toBe(said[1]);
  });
});

describe("the texts of this round", () => {
  const KEYS = ["circuit.burn.passCut", "circuit.limit.load", "circuit.read.allowed", "circuit.read.held", "circuit.fix.shiftAdd", "circuit.fix.shiftPower", "circuit.fix.shiftWires", "circuit.fix.partType", "circuit.work.range", "circuit.work.starved", "circuit.module.needsPullWeak", "circuit.module.otherType", "circuit.module.otherSize", "circuit.module.range", "circuit.note.warmUp"];
  it.each(KEYS)("%s is there in both languages, with the same blanks, and short in Spanish", (key) => {
    const [en, es] = [(circuitEn as Record<string, string>)[key], (circuitEs as Record<string, string>)[key]];
    const blanks = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((found) => found[1]).sort();
    expect(blanks(es)).toEqual(blanks(en));
    expect(es.length).toBeLessThanOrEqual(220);
  });
});
