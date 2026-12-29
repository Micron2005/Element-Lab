import { describe, expect, it } from "vitest";
import { build } from "../code/testing";
import { programs } from "../code/brains";
import { check } from "../python/check";
import { wire } from "./doc";
import { fixesFor } from "./fix";
import { runTest } from "./tests";
import type { Circuit } from "./types";

type Set = Record<string, number | string>;
type Parts = Record<string, [string, Set?]>;
const W = (parts: Parts, nets: string[]): Circuit => wire("x", parts, nets);
const R = (ohms: number, watts = "0.25"): [string, Set] => ["resistor", { ohms, watts }];
const C = (farads: number): [string, Set] => ["cap", { farads }];
const uno: [string, Set] = ["uno", { by: "code" }];
async function coded(code: string, circuit: Circuit): Promise<Circuit> {
  const python = circuit.parts.some((part) => part.kind === "esp32");
  programs.set(code, (python ? check(code) : await build(code)).program!);
  return { ...circuit, parts: circuit.parts.map((part) => (part.id === "u" ? { ...part, code } : part)) };
}
const work = (circuit: Circuit) => { const report = runTest(circuit, "work"); return { report, verdict: report.verdict, ids: report.findings.filter((item) => item.level !== "ok").map((item) => item.id) }; };
const cured = (circuit: Circuit) => fixesFor(circuit, "work", runTest(circuit, "work")).filter((fix) => runTest(fix.circuit, "work").verdict === "pass").map((fix) => fix.id.split("/")[1]);
const blink = "void setup() { pinMode(7, OUTPUT); }\nvoid loop() { digitalWrite(7, HIGH); delay(400); digitalWrite(7, LOW); delay(400); }\n";
const light = "from machine import Pin\nimport time\nPin(4, Pin.OUT).value(1)\nwhile True:\n    time.sleep(0.1)\n";

describe("too many volts on a pin", { timeout: 60_000 }, () => {
  it.each([1e-8, 1e-7, 1e-5])("is told however short the pulses are: %f F", (farads) => {
    const { verdict, ids } = work(W({ b: ["nine"], g: ["reg5"], c1: C(3.3e-7), c2: C(1e-7), n: ["timer"], r1: R(1000), r2: R(47000), c: C(farads), x: ["gate", { gate: "NOT" }], r: R(470), l: ["led"] },
      ["b.plus g.in c1.1 n.vcc n.reset r1.1", "g.out x.vcc c2.1", "r1.2 r2.1 n.dis", "r2.2 n.trig n.thr c.1", "n.out x.a", "x.y r.1", "r.2 l.a", "b.minus g.gnd c1.2 c2.2 n.gnd c.2 x.gnd l.k"]));
    expect(verdict).toBe("fail");
    expect(ids).toContain("limit:x:pinVolts");
  });
});

describe("a motor that gives something back", { timeout: 60_000 }, () => {
  it.each([["bench", { volts: 6, most: 2 }], ["buck", { volts: 6 }]] as [string, Set][])("does not break its driver on a real supply: %s", async (kind, own) => {
    const parts: Parts = { u: uno, b: kind === "bench" ? [kind, own] : ["bench", { volts: 12, most: 2 }], d: ["driver1"], m: ["motor"], c: C(1e-7), ...(kind === "buck" ? { k: [kind, own] as [string, Set] } : {}) };
    const nets = [kind === "buck" ? "k.out d.vcc c.1" : "b.plus d.vcc c.1", "u.d8 d.ia", "u.d9 d.ib", "d.oa m.1", "d.ob m.2", `b.minus d.gnd u.gnd c.2${kind === "buck" ? " k.gnd" : ""}`, ...(kind === "buck" ? ["b.plus k.in"] : [])];
    expect(work(await coded("void setup() { pinMode(8, OUTPUT); pinMode(9, OUTPUT); }\nvoid loop() { digitalWrite(8, LOW); analogWrite(9, 150); }\n", W(parts, nets))).verdict).toBe("pass");
  });
});

describe("a load on more volts than the board", { timeout: 90_000 }, () => {
  it("a light that hangs on 9 V and a pin never goes off, and a transistor puts that right", async () => {
    const circuit = await coded(blink, W({ u: uno, b: ["nine"], r: R(470), l: ["led"] }, ["b.plus r.1", "r.2 l.a", "l.k u.d7", "b.minus u.gnd"]));
    expect(work(circuit).ids).toEqual(expect.arrayContaining(["limit:u:pinVolts", "staysLit:l"]));
    expect(cured(circuit)).toEqual(["npnBetween"]);
  });
  it("a P-MOSFET that never goes off gets a transistor and a resistor", async () => {
    const circuit = await coded(blink, W({ u: uno, b: ["aa", { cells: "6" }], q: ["pmos", { model: "IRF9540N" }], r: R(470), l: ["led"] }, ["b.plus q.s", "u.d7 q.g", "q.d r.1", "r.2 l.a", "l.k b.minus u.gnd"]));
    expect(work(circuit).ids).toContain("neverOff:q");
    expect(cured(circuit)).toEqual(["npnBetweenUp"]);
  });
  it("a gate held up by a capacitor is a dimmer, not a mistake", async () => {
    const { verdict, ids } = work(await coded("void setup() { pinMode(9, OUTPUT); }\nvoid loop() { analogWrite(9, 180); }\n", W({ u: uno, rg: R(10000), c: C(1e-6), q: ["nmos"], r: R(330), l: ["led"] }, ["u.d9 rg.1", "rg.2 q.g c.1", "u.5v r.1", "r.2 l.a", "l.k q.d", "q.s c.2 u.gnd"])));
    expect([verdict, ids.includes("neverOff:q")]).toEqual(["pass", false]);
  });
  it("a servo on 9 V gets a 5 V regulator", async () => {
    expect(cured(await coded("#include <Servo.h>\nServo s;\nvoid setup() { s.attach(9); }\nvoid loop() { s.write(20); delay(500); s.write(150); delay(500); }\n", W({ u: uno, b: ["nine"], s: ["servo"] }, ["b.plus s.plus", "b.minus s.minus u.gnd", "u.d9 s.signal"])))).toEqual(["ownFive"]);
  });
});

describe("what the wiring check says about right circuits", { timeout: 60_000 }, () => {
  it("a relay that holds itself on, with a stop button over its coil", () => {
    const button: [string, Set] = ["button", { most: "3" }];
    expect(work(W({ b: ["bench", { volts: 9, most: 1 }], on: button, off: button, k: ["relay"], rs: R(47, "5"), d: ["diode"], r: R(470), l: ["led"] },
      ["b.plus on.1 k.com", "on.2 k.no rs.1 r.1", "rs.2 k.c1 d.k off.1", "k.c2 d.a off.2 b.minus l.k", "r.2 l.a"])).verdict).toBe("pass");
  });
  it("a board without its cable takes power at 3V3, it does not fight the battery", async () => {
    expect(work(await coded(light, W({ u: ["esp32", { by: "code", usb: "no" }], b: ["aa", { cells: "2" }], r: R(220), l: ["led"] }, ["b.plus u.3v3", "b.minus u.gnd l.k", "u.io4 r.1", "r.2 l.a"])))).toMatchObject({ verdict: "pass", ids: [] });
    expect(work(W({ u: ["uno", { by: "hand", usb: "yes" }], b: ["usb"], r: R(220), l: ["led"] }, ["b.plus u.5v r.1", "b.minus u.gnd l.k", "r.2 l.a"])).ids.some((id) => id.startsWith("twoSupplies"))).toBe(true);
  });
  it("a motor turned round by two relays needs four diodes, not one", () => {
    const { report } = work(W({ b: ["bench", { volts: 5, most: 3 }], k: ["relay"], j: ["relay"], s: ["switch"], z: ["switch"], d: ["diode"], e: ["diode"], m: ["motor"] },
      ["b.plus s.1 z.1 k.no j.no", "s.2 k.c1 d.k", "z.2 j.c1 e.k", "k.com m.1", "j.com m.2", "k.nc j.nc k.c2 j.c2 d.a e.a b.minus"]));
    expect(report.findings.find((item) => item.id === "noFlyback:m")?.text.key).toBe("circuit.check.noFlybackBoth");
  });
  it("one lithium cell at VIN of an ESP32 board is little", async () => {
    const on = async (kind: [string, Set?]) => work(await coded(light, W({ u: ["esp32", { by: "code", usb: "no" }], b: kind, r: R(220), l: ["led"] }, ["b.plus u.vin", "b.minus u.gnd l.k", "u.io4 r.1", "r.2 l.a"]))).ids;
    expect(await on(["lithium"])).toEqual(["vinLow:u"]);
    expect(await on(["bench", { volts: 5, most: 1 }])).toEqual([]);
  });
  it("what the app cannot follow comes first", async () => {
    const { report } = work(await coded("import _thread\nfrom machine import Pin\nimport time\ndef f():\n    Pin(4, Pin.OUT).value(1)\n_thread.start_new_thread(f, ())\nwhile True:\n    time.sleep(0.1)\n", W({ u: ["esp32", { by: "code" }], r: R(220), l: ["led"] }, ["u.gnd l.k", "u.io4 r.1", "r.2 l.a"])));
    expect([report.verdict, report.findings[0].id.startsWith("code.absent")]).toEqual(["unknown", true]);
  });
});
