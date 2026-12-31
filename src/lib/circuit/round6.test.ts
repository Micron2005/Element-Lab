import { describe, expect, it } from "vitest";
import { build } from "../code/testing";
import { programs } from "../code/brains";
import { check } from "../python/check";
import { tr } from "../i18n";
import { byWork } from "./clockTesting";
import { wire } from "./doc";
import { findFixes, fixesFor, keepCases } from "./casesTesting";
import { graphOf } from "./graph";
import { runTest } from "./tests";
import type { Circuit } from "./types";

type Set = Record<string, number | string>;
type Parts = Record<string, [string, Set?]>;
const W = (parts: Parts, nets: string[]): Circuit => wire("x", parts, nets);
const R = (ohms: number): [string, Set] => ["resistor", { ohms, watts: "0.25" }];
const uno: [string, Set] = ["uno", { by: "code" }];
const pico: [string, Set] = ["pico", { by: "code" }];
async function coded(code: string, circuit: Circuit): Promise<Circuit> {
  const python = circuit.parts.some((part) => part.kind === "esp32" || part.kind === "pico");
  programs.set(code, (python ? check(code) : await build(code)).program!);
  return { ...circuit, parts: circuit.parts.map((part) => (part.id === "u" ? { ...part, code } : part)) };
}
const ids = (circuit: Circuit, test: "work" | "burn" = "work") => { const report = runTest(circuit, test); return { verdict: report.verdict, ids: report.findings.filter((item) => item.level !== "ok").map((item) => item.id) }; };
/** The fixes that leave nothing wrong, by what they do, with the circuit each one makes. */
const cures = (circuit: Circuit) => fixesFor(circuit, "work", runTest(circuit, "work")).map((fix) => ({ key: fix.id.split("/")[1], circuit: fix.circuit, after: ids(fix.circuit) })).filter((fix) => fix.after.verdict === "pass");
const together = (circuit: Circuit, a: string, b: string) => { const graph = graphOf(circuit); const net = (ref: string) => graph.netOf(ref.split(".")[0], ref.split(".")[1]); return net(a) !== undefined && net(a) === net(b); };
const blink = (pin: number, ms = 400) => `void setup() { pinMode(${pin}, OUTPUT); }\nvoid loop() { digitalWrite(${pin}, HIGH); delay(${ms}); digitalWrite(${pin}, LOW); delay(${ms}); }\n`;
const python = (pin: number) => `from machine import Pin\nimport time\np = Pin(${pin}, Pin.OUT)\nwhile True:\n    p.value(1)\n    time.sleep_ms(400)\n    p.value(0)\n    time.sleep_ms(400)\n`;
const sweep = "#include <Servo.h>\nServo s;\nvoid setup() { s.attach(9); }\nvoid loop() { s.write(20); delay(600); s.write(160); delay(600); }\n";

describe("a light that never goes off", { timeout: 60_000 }, () => {
  it("is not said of a power light across the battery that only shares minus with the pin", async () => {
    const circuit = await coded(blink(9, 900), W({ u: uno, b: ["aa", { cells: "4" }], rg: R(220), rd: R(10000), q: ["nmos", { model: "IRLZ44N" }], m: ["gearmotor", { model: "6 V" }], d: ["schottky"], r: R(330), l: ["led"] },
      ["b.plus m.1 d.k r.1", "m.2 d.a q.d", "u.d9 rg.1", "rg.2 q.g rd.1", "r.2 l.a", "l.k rd.2 q.s b.minus u.gnd"]));
    expect(ids(circuit)).toEqual({ verdict: "pass", ids: [] });
  });
  it("is still said of one that hangs between a higher voltage and the pin", async () => {
    const circuit = await coded(blink(7), W({ u: uno, b: ["nine"], r: R(1000), l: ["led"] }, ["b.plus r.1", "r.2 l.a", "l.k u.d7", "b.minus u.gnd"]));
    expect(ids(circuit).ids).toContain("staysLit:l");
  });
});

describe("a transistor on the plus side that a pin cannot shut", { timeout: 60_000 }, () => {
  it.each([0, 1e-9, 1e-7])("is told whatever small capacitor is on its gate: %f F", async (farads) => {
    const cap: Parts = farads ? { cg: ["cap", { farads }] } : {};
    const circuit = await coded(blink(7, 500), W({ u: uno, b: ["nine"], q: ["pmos"], r: R(470), l: ["led"], ...cap }, ["b.plus q.s", `u.d7 q.g${farads ? " cg.1" : ""}`, "q.d r.1", "r.2 l.a", `l.k b.minus u.gnd${farads ? " cg.2" : ""}`]));
    expect(ids(circuit).ids).toContain("neverOff:q");
  });
  it("comes with a fix that says which way round it then works", () => {
    for (const lang of ["en", "es"] as const) for (const key of ["circuit.fix.between", "circuit.fix.betweenUp"] as const) expect(tr(lang, key, { leg: "C", part: "Q" })).toMatch(lang === "en" ? /high turns it on and low turns it off/ : /en alto se enciende y en bajo se apaga/);
  });
});

describe("a bench supply that holds its current", () => {
  it.each([[5, 0.015, 1], [12, 0.015, 1], [24, 0.015, 3], [30, 0.02, 1], [12, 0.02, 3]])("gives a light no more than it is set to: %f V, %f A, %i lights", (volts, most, count) => {
    const lights = Array.from({ length: count }, (_, k) => `l${k}`);
    const circuit = W({ b: ["bench", { volts, most }], ...Object.fromEntries(lights.map((id) => [id, ["led"]])) }, [`b.plus ${lights[0]}.a`, ...lights.slice(1).map((id, k) => `${lights[k]}.k ${id}.a`), `${lights[count - 1]}.k b.minus`]);
    expect(ids(circuit, "work").verdict).toBe("pass");
    expect(ids(circuit, "burn").verdict).toBe("pass");
  });
  it("still breaks a light when it is set to far too much", () => {
    expect(ids(W({ b: ["bench", { volts: 5, most: 1 }], l: ["led"] }, ["b.plus l.a", "l.k b.minus"])).verdict).toBe("fail");
  });
});

describe("a servo and where it gets its power", { timeout: 120_000 }, () => {
  it("does not work from the pin that carries its signal, and is moved to a supply", async () => {
    const circuit = await coded(sweep, W({ u: uno, s: ["servo"] }, ["u.d9 s.signal s.plus", "u.gnd s.minus"]));
    const found = ids(circuit);
    expect(found.verdict).toBe("fail");
    expect(found.ids).toContain("fedByPin:s");
    const fixes = cures(circuit);
    // Z13: the wire is moved to a charger of its own in one fix. Before, it was moved to 5 V of the board, with a note that this pin then gets too much when the servo is held still.
    expect(fixes.map((fix) => fix.key)).toContain("moveWire+ownUsb");
    for (const fix of fixes) { expect(together(fix.circuit, "s.plus", "u.d9")).toBe(false); expect(together(fix.circuit, "s.signal", "u.d9")).toBe(true); }
  });
  it("with + forgotten is joined to a supply, never to a signal: Uno", async () => {
    const circuit = await coded(sweep, W({ u: uno, s: ["servo"] }, ["u.d9 s.signal", "u.gnd s.minus"]));
    const fixes = cures(circuit);
    expect(fixes.length).toBeGreaterThan(0);
    // Z13: the supply is a charger of its own, as 5 V of the board cannot hold a servo that is held still. Before, it was joined to 5 V of the board, with a note.
    for (const fix of fixes) {
      const own = fix.circuit.parts.find((part) => part.kind === "usb" && !circuit.parts.some((old) => old.id === part.id))!;
      expect(together(fix.circuit, "s.plus", `${own.id}.plus`)).toBe(true);
      expect(together(fix.circuit, "s.plus", "u.d9")).toBe(false);
      expect(ids(fix.circuit, "burn").verdict).toBe("pass");
    }
  });
  it("with + forgotten is joined to a supply, never to a signal: Pico", async () => {
    const code = "from machine import Pin, PWM\nimport time\ns = PWM(Pin(15))\ns.freq(50)\nwhile True:\n    s.duty_u16(2500)\n    time.sleep(0.6)\n    s.duty_u16(7500)\n    time.sleep(0.6)\n";
    const fixes = cures(await coded(code, W({ u: pico, s: ["servo"] }, ["u.gp15 s.signal", "u.gnd s.minus"])));
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) expect(together(fix.circuit, "s.plus", "u.gp15")).toBe(false);
  });
});

describe("a coil straight on a pin", { timeout: 120_000 }, () => {
  it("of a relay between 5 V and the pin gets a transistor, and its ends are never swapped with a contact", async () => {
    const circuit = await coded(python(15), W({ u: pico, k: ["relay"], d: ["diode"], r: R(330), l: ["led"] }, ["u.vbus k.c1 d.k k.com", "k.c2 d.a u.gp15", "k.no r.1", "r.2 l.a", "l.k u.gnd"]));
    expect(ids(circuit).ids).toContain("limit:u:pin");
    const all = fixesFor(circuit, "work", runTest(circuit, "work"));
    expect(all.map((fix) => fix.id.split("/")[1])).not.toContain("swapPins");
    const fixes = cures(circuit);
    expect(fixes.map((fix) => fix.key)).toContain("npnBetween");
    for (const fix of fixes) expect(fix.after.ids).toEqual([]);
  });
  it("of a relay between the pin and minus is moved up to 5 V with the transistor below it", async () => {
    const circuit = await coded(blink(8), W({ u: uno, b: ["nine"], k: ["relay"], d: ["diode"], r: R(470), l: ["led"] }, ["u.d8 k.c1 d.k", "k.c2 d.a u.gnd b.minus l.k", "b.plus k.com", "k.no r.1", "r.2 l.a"]));
    const fixes = cures(circuit);
    expect(fixes.map((fix) => fix.key)).toContain("npnLow");
    const fix = fixes.find((one) => one.key === "npnLow")!;
    expect(together(fix.circuit, "k.c1", "u.5v")).toBe(true);
    expect(together(fix.circuit, "k.c1", "d.k")).toBe(true);
    expect(together(fix.circuit, "k.c2", "d.a")).toBe(true);
    expect(together(fix.circuit, "k.c2", "u.gnd")).toBe(false);
    expect(together(fix.circuit, "l.k", "u.gnd")).toBe(true);
    expect(fix.after.ids).toEqual([]);
  });
  it("of a small motor gets its diode with the transistor", async () => {
    const fixes = cures(await coded(blink(8), W({ u: uno, m: ["motor"] }, ["u.d8 m.1", "m.2 u.gnd"])));
    expect(fixes.map((fix) => fix.key)).toContain("npnLowDiode");
  });
});

describe("a relay that never pulls in", () => {
  it("is told when its contacts are in use", () => {
    const found = ids(W({ b: ["aa", { cells: "2" }], k: ["relay"], d: ["diode"], r: R(100), l: ["led"] }, ["b.plus k.c1 d.k k.com", "k.c2 d.a b.minus l.k", "k.nc r.1", "r.2 l.a"]));
    expect(found.ids).toContain("neverPulls:k");
  });
  it("is not told of one that does", () => {
    const found = ids(W({ b: ["usb"], k: ["relay"], d: ["diode"], r: R(330), l: ["led"] }, ["b.plus k.c1 d.k k.com", "k.c2 d.a b.minus l.k", "k.no r.1", "r.2 l.a"]));
    expect(found).toEqual({ verdict: "pass", ids: [] });
  });
});

describe("looking for fixes", { timeout: 60_000 }, () => {
  it("stops when its time is up", async () => {
    const circuit = await coded(sweep, W({ u: uno, s: ["servo"] }, ["u.d9 s.signal", "u.gnd s.minus"]));
    const before = runTest(circuit, "work");
    // On a clock that counts work, not seconds, so that a busy machine changes nothing. With all the time it needs it finds the fix, and that takes more than twice the 200 ms it is then given.
    const [whole, all] = byWork((spent) => [findFixes(circuit, "work", before, 3000), spent()] as const);
    expect(whole.ranOut).toBe(false);
    expect(whole.fixes.length).toBeGreaterThan(0);
    expect(all).toBeGreaterThan(400);
    const [found, spent] = byWork((spent) => [findFixes(circuit, "work", before, 200), spent()] as const);
    expect(found.ranOut).toBe(true);
    expect(spent).toBeLessThan(300);
  });
});

keepCases("round6");
