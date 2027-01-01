import { describe, expect, it } from "vitest";
import { build } from "../code/testing";
import { programs } from "../code/brains";
import { fromItem } from "../motion/bought";
import { emptyDesign } from "../motion/doc";
import { easyJob } from "../motion/size";
import { check } from "../python/check";
import { wire } from "./doc";
import { fixesFor } from "./fix";
import { ELECTRIC_ITEMS, fromMotion, wireUp } from "./fromMotion";
import { gps } from "./modules/sensors";
import { inOrder } from "./round";
import { runTest } from "./tests";
import type { Circuit, TestId } from "./types";

// Round 16 of the review (docs/BUGS.md: Z16-1 to Z16-13). Each failed before its fix.

type Parts = Parameters<typeof wire>[1];
/** A circuit with board `u` and this code on it, ready to run. */
async function on(kind: "uno" | "pico", code: string, parts: Parts, nets: string[], set: Record<string, string> = {}): Promise<Circuit> {
  const made = wire("x", { u: [kind, { by: "code", ...set }], ...parts }, nets);
  if (!programs.has(code)) programs.set(code, (kind === "uno" ? await build(code) : check(code)).program!);
  return { ...made, parts: made.parts.map((part) => (part.id === "u" ? { ...part, code } : part)) };
}
const offered = (circuit: Circuit, test: TestId = "work") => { const report = runTest(circuit, test); return { report, ids: report.findings.filter((item) => item.level !== "ok").map((item) => item.id), fixes: fixesFor(circuit, test, report) }; };
const keys = (fixes: ReturnType<typeof fixesFor>) => fixes.map((fix) => fix.id.split("/")[1]);
const numberOf = (circuit: Circuit, name: string) => (runTest(circuit, "battery").numbers.find((item) => item.label.key.endsWith(name))!.value.vars!.n as { n: number }).n;
const S = (setup: string, loop: string, before = "") => `${before}\nvoid setup() {\n  ${setup}\n}\nvoid loop() {\n  ${loop}\n}\n`;
const LIGHT: Parts = { r: ["resistor", { ohms: 220 }], l: ["led"] };

describe("Z16-1: a battery under a program that rests first", { timeout: 240_000 }, () => {
  it("the sum itself: what comes once comes first", () => {
    const share = (amps: number) => amps / 2;
    // Five hours of nothing, then an hour at 1 A and an hour of nothing: half of it is gone after six hours, and the rest after eight.
    expect(inOrder({ lead: [[5 * 3600, 0]], round: [[3600, 1], [3600, 0]] }, share, 1)).toBeCloseTo(8, 9);
    // Rounds of seconds are a matter of averages, and that is said with null.
    expect(inOrder({ lead: [], round: [[1, 1], [1, 0]] }, share, 1)).toBeNull();
  });
  const valve = (code: string) => on("uno", code, { b: ["lithium", { cells: "2", ah: 2 }], v: ["buck", { volts: 5 }], y: ["solenoid"], d: ["diode"], q: ["nmos"], r: ["resistor", { ohms: 220 }], g: ["resistor", { ohms: 10000 }] }, ["b.plus v.in y.1 d.k", "v.out u.5v", "b.minus v.gnd u.gnd q.s g.2", "y.2 d.a q.d", "u.d3 r.1", "r.2 q.g g.1"], { usb: "no" });
  it("18 hours shut and then open: it is flat about 0.8 h into the work, whether delay() or millis() waits", async () => {
    const H = 3_600_000;
    const millis = await valve(S("pinMode(3, OUTPUT);", `unsigned long now = millis();\n  if (!on && now - last >= ${18 * H}UL) { on = true; last = now; digitalWrite(3, HIGH); }\n  if (on && now - last >= ${6 * H}UL) { on = false; last = now; digitalWrite(3, LOW); }`, "unsigned long last = 0;\nbool on = false;"));
    expect(numberOf(millis, "battery.hours")).toBeGreaterThan(18);
    expect(numberOf(millis, "battery.hours")).toBeLessThan(19.5);
    const setup = await valve(S(`pinMode(3, OUTPUT);\n  delay(${10 * H}UL);`, `digitalWrite(3, HIGH); delay(${2 * H}UL); digitalWrite(3, LOW); delay(${2 * H}UL);`));
    expect(numberOf(setup, "battery.hours")).toBeGreaterThan(10);
    expect(numberOf(setup, "battery.hours")).toBeLessThan(11.5);
  });
});

describe("Z16-3: a servo that gets too few volts is not told that the code is too fast", { timeout: 240_000 }, () => {
  const sweep = S("s.attach(9);", "for (int a = 0; a <= 180; a++) { s.write(a); delay(15); }\n  for (int a = 180; a >= 0; a--) { s.write(a); delay(15); }", "#include <Servo.h>\nServo s;");
  it.each([["3.3 V", {}, ["u.3v3 s.plus", "u.gnd s.minus"], "tooLittle:s"], ["no plus", {}, ["u.gnd s.minus"], "loose:s"], ["two AA cells", { b: ["aa", { cells: "2" }] } as Parts, ["b.plus s.plus", "u.gnd s.minus b.minus"], "tooLittle:s"]])("%s", async (_, more, nets, id) => {
    const { ids, fixes } = offered(await on("uno", sweep, { s: ["servo"], ...more }, [...nets, "u.d9 s.signal"]));
    expect(ids[0]).toBe(id);
    expect(ids.filter((name) => name.startsWith("code."))).toEqual([]);
    expect(fixes.length).toBeGreaterThan(0);
  });
  it("a knob on another pin than the code reads comes before how fast the servo is told", async () => {
    const { ids } = offered(await on("uno", S("s.attach(9);", "s.write(map(analogRead(A1), 0, 1023, 0, 180)); delay(15);", "#include <Servo.h>\nServo s;"), { s: ["servo"], k: ["knob"] }, ["u.5v s.plus k.a", "u.gnd s.minus k.b", "u.a0 k.wiper", "u.d9 s.signal"]));
    expect(ids[0]).toBe("code.wrongInput:u.a1");
  });
  it("and one that really is told too fast still is", async () => {
    const { ids } = offered(await on("uno", S("s.attach(9);", "s.write(0); delay(50); s.write(180); delay(50);", "#include <Servo.h>\nServo s;"), { s: ["servo"] }, ["u.5v s.plus", "u.gnd s.minus", "u.d9 s.signal"]));
    expect(ids[0]).toBe("code.tooFast:s");
  });
});

describe("Z16-4: contacts that join plus to minus, whatever is on the way", { timeout: 120_000 }, () => {
  const AA: Parts = { b: ["aa", { cells: "4" }], m: ["motor"], s: ["switch"] };
  it.each([
    ["behind a fuse", wire("x", { ...AA, f: ["fuse", { rated: 2 }] }, ["b.plus f.1", "f.2 m.1 s.1", "m.2 s.2 b.minus"]), "s", "shortByPlain"],
    ["behind a fuse that mends itself", wire("x", { ...AA, f: ["polyfuse", { rated: 2 }] }, ["b.plus f.1", "f.2 m.1 s.1", "m.2 s.2 b.minus"]), "s", "shortByPlain"],
    ["behind another switch", wire("x", { ...AA, o: ["switch"] }, ["b.plus o.1", "o.2 m.1 s.1", "m.2 s.2 b.minus"]), "s", "shortByPlain"],
    ["with the other switch on the side of minus", wire("x", { ...AA, o: ["switch"] }, ["b.plus m.1 s.1", "m.2 s.2 o.1", "o.2 b.minus"]), "s", "shortByPlain"],
    ["behind a regulator", wire("x", { b: ["nine"], g: ["reg5"], ...LIGHT, s: ["button"] }, ["b.plus g.in", "g.out r.1 s.1", "r.2 l.a", "l.k s.2 g.gnd b.minus"]), "s", "shortByPlain"],
    ["by a relay that pulls in", wire("x", { ...AA, s: ["button"], y: ["relay"] }, ["b.plus s.1 y.com m.1", "s.2 y.c1", "y.c2 y.no m.2 b.minus"]), "y", "shortByRelay"],
    ["by a relay at rest", wire("x", { ...AA, s: ["button"], y: ["relay"] }, ["b.plus s.1 y.com m.1", "s.2 y.c1", "y.c2 y.nc m.2 b.minus"]), "y", "shortByRest"],
  ])("%s", (_, circuit, id, key) => {
    const { report, fixes } = offered(circuit);
    expect(report.findings[0]).toMatchObject({ id: `shortBy:${id}`, level: "fail", text: { key: `circuit.check.${key}` } });
    expect(keys(fixes).filter((name) => /^(replaceSupply|strongerSwitch|biggerFuse|usb|bigSupply|moreCells|lithium)/.test(name))).toEqual([]);
  });
  it("the switch goes in line behind the one that is there, and then it works", () => {
    const fix = offered(wire("x", { ...AA, o: ["switch"] }, ["b.plus o.1", "o.2 m.1 s.1", "m.2 s.2 b.minus"])).fixes.find((item) => item.id === "shortBy:s/inLine")!;
    expect(runTest(fix.circuit, "work").verdict).toBe("pass");
  });
  it.each([
    ["two switches in a row", wire("x", { ...AA, o: ["switch"] }, ["b.plus o.1", "o.2 s.1", "s.2 m.1", "m.2 b.minus"])],
    ["a switch on each side of the motor", wire("x", { ...AA, o: ["switch"] }, ["b.plus o.1", "o.2 m.1", "m.2 s.1", "s.2 b.minus"])],
    ["a relay that turns a motor round", wire("x", { ...AA, s: ["button"], y: ["relay"], z: ["relay"], k: ["button"] }, ["b.plus s.1 k.1 y.no z.no", "s.2 y.c1", "k.2 z.c1", "y.com m.1", "z.com m.2", "y.nc z.nc y.c2 z.c2 b.minus"])],
  ])("%s is no short", (_, circuit) => expect(offered(circuit).ids.filter((id) => id.startsWith("shortBy"))).toEqual([]));
});

describe("Z16-5: a 28BYJ-48 loses its force with speed as the Motors page says", { timeout: 300_000 }, () => {
  const turning = async (rpm: number, mNm: number) => {
    const made = fromMotion(easyJob({ ...emptyDesign("x", "bought"), bought: fromItem(ELECTRIC_ITEMS.find((item) => item.id === "28byj-48-5v")!) }));
    if ("why" in made) throw new Error(made.why);
    const plan = wireUp(made, "x")!.circuit;
    const code = S(`s.setSpeed(${rpm});`, "s.step(100);", "#include <Stepper.h>\nStepper s(2048, 4, 5, 6, 7);");
    if (!programs.has(code)) programs.set(code, (await build(code)).program!);
    return runTest({ ...plan, parts: plan.parts.map((part) => (part.kind === "uno" ? { ...part, code } : part.kind.startsWith("own:") ? { ...part, values: { ...part.values, against: mNm / 1000 } } : part)) }, "work").verdict;
  };
  // Motors page: 21 mN·m at 1.5 rpm, 14 at 5, 3.4 at 10, 1.8 at 12 and none at 15.
  it.each([[1.5, 15], [5, 12], [10, 2], [12, 1], [15, 0]])("%f rpm with %f mN·m goes", async (rpm, load) => expect(await turning(rpm, load)).toBe("pass"));
  it.each([[1.5, 27], [5, 20], [10, 8], [12, 5], [15, 3], [20, 0]])("%f rpm with %f mN·m does not", async (rpm, load) => expect(await turning(rpm, load)).toBe("fail"));
});

describe("Z16-6: a button that changes nothing is told of, whatever the light does by itself", { timeout: 240_000 }, () => {
  const button = (loop: string) => on("uno", S("pinMode(2, INPUT);\n  pinMode(13, OUTPUT);", loop, "const int buttonPin = 2;"), { ...LIGHT, k: ["button"], d: ["resistor", { ohms: 10000 }] }, ["u.5v k.1", "u.d2 k.2 d.1", "d.2 u.gnd l.k", "u.d13 r.1", "r.2 l.a"]);
  it.each([
    ["it is never read", "digitalWrite(13, HIGH);"], ["its name is asked and not its pin", "if (buttonPin) digitalWrite(13, HIGH); else digitalWrite(13, LOW);"],
    ["= in place of ==", "int x = digitalRead(2);\n  if (x = HIGH) digitalWrite(13, HIGH); else digitalWrite(13, LOW);"], ["a semicolon after the if", "if (digitalRead(2) == HIGH); { digitalWrite(13, HIGH); }"],
    ["it blinks all the same", "digitalWrite(13, HIGH); delay(200); digitalWrite(13, LOW); delay(200);"],
  ])("%s", async (_, loop) => expect(offered(await button(loop)).ids).toContain("noEffect:k"));
  it.each([["it lights it", "digitalWrite(13, digitalRead(2));"], ["it makes it blink faster", "digitalWrite(13, HIGH); delay(digitalRead(2) ? 60 : 200); digitalWrite(13, LOW); delay(100);"]])("but not where %s", async (_, loop) => expect(offered(await button(loop)).ids).not.toContain("noEffect:k"));
});

it("Z16-8: a program that lets chance choose is not taken for one that goes round", async () => {
  const code = "from machine import Pin\nfrom time import sleep\nfrom random import choice\nm = Pin(15, Pin.OUT)\nwhile True:\n    m.value(choice([0, 0, 0, 1]))\n    sleep(2)\n";
  const circuit = await on("pico", code, { b: ["aa", { cells: "3" }], m: ["motor"], d: ["diode"], q: ["nmos"], r: ["resistor", { ohms: 220 }], g: ["resistor", { ohms: 10000 }] }, ["b.plus u.vsys m.1 d.k", "b.minus u.gnd q.s g.2", "m.2 d.a q.d", "u.gp15 r.1", "r.2 q.g g.1"], { usb: "no" });
  const report = runTest(circuit, "battery");
  // Either it cannot tell, or it is near what a quarter of the time comes to.
  if (report.verdict !== "unknown") expect(Math.abs(numberOf(circuit, "battery.on") / 0.078 - 1)).toBeLessThan(0.2);
}, 120_000);

describe("Z16-9: on and off without any wait", { timeout: 120_000 }, () => {
  it.each([
    ["uno", S("pinMode(13, OUTPUT);", "digitalWrite(13, HIGH); digitalWrite(13, LOW);"), "u.d13", "circuit.code.noWait"],
    ["pico", "from machine import Pin\nled = Pin(15, Pin.OUT)\nwhile True:\n    led.value(1)\n    led.value(0)\n", "u.gp15", "circuit.code.py.noWait"],
    ["pico", "from machine import Pin\nled = Pin(15, Pin.OUT)\nwhile True:\n    led.toggle()\n", "u.gp15", "circuit.code.py.noWait"],
  ] as const)("%s: that is what is said", async (kind, code, pin, key) => {
    const { report } = offered(await on(kind, code, LIGHT, [`${pin} r.1`, "r.2 l.a", "l.k u.gnd"]));
    expect(report).toMatchObject({ verdict: "fail", headline: { key: "circuit.work.noWait" } });
    expect(report.findings[0]).toMatchObject({ id: `code.noWait:${pin}`, where: "code", text: { key } });
  });
});

it("Z16-10: a GPS that moves gets somewhere", { timeout: 120_000 }, () => {
  const seen = { north: 50, east: 8, speed: 100, course: 90 };
  const device = gps((key) => seen[key], () => true);
  const bytes: number[] = [];
  device.power?.(true, 0);
  // Every bit as it is on the line: 9600 a second, a start bit, eight bits and a stop bit.
  const level = (t: number) => (device.drives!("tx", t) ? 1 : 0);
  const bit = 1 / 9600;
  for (let t = 1; t < 6; ) {
    if (level(t)) { t += bit / 8; continue; }
    let byte = 0;
    for (let k = 0; k < 8; k += 1) byte |= level(t + (1.5 + k) * bit) << k;
    bytes.push(byte);
    t += 9.5 * bit;
  }
  const east = [...String.fromCharCode(...bytes).matchAll(/GPRMC,[\d.]+,A,[\d.]+,N,(\d{3})([\d.]+),E/g)].map(([, whole, minutes]) => Number(whole) + Number(minutes) / 60);
  expect(east.length).toBeGreaterThan(3);
  // 100 km/h is 27.8 m each second, and at 50 degrees north a degree to the east is 71.6 km.
  for (let k = 1; k < east.length; k += 1) expect(east[k] - east[k - 1]).toBeCloseTo(27.78 / 71555, 6);
});

describe("Z16-11: a relay whose coil gets too little", { timeout: 120_000 }, () => {
  const code = "from machine import Pin\nfrom time import sleep\np = Pin(15, Pin.OUT)\nwhile True:\n    p.value(1)\n    sleep(0.5)\n    p.value(0)\n    sleep(0.5)\n";
  it.each([["3v3", 1000, "moveWire"], ["vbus", 10000, "smallerResistor"], ["vbus", 47000, "smallerResistor"], ["3v3", 10000, "moveAndSmaller"]])("from %s with %i Ω at the base: %s", async (plus, ohms, key) => {
    const { ids, fixes } = offered(await on("pico", code, { ...LIGHT, y: ["relay"], q: ["npn"], b: ["resistor", { ohms }], d: ["diode"], a: ["aa", { cells: "4" }] }, [`u.${plus} y.c1 d.k`, "y.c2 q.c d.a", "u.gp15 b.1", "b.2 q.b", "q.e u.gnd", "a.plus y.com", "y.no r.1", "r.2 l.a", "l.k a.minus"]));
    expect(ids[0]).toBe("neverPulls:y");
    const fix = fixes.find((item) => item.id.startsWith("neverPulls:y/"))!;
    expect(fix.id.split("/")[1].split("+")[0]).toBe(key);
    expect(runTest(fix.circuit, "work").verdict).toBe("pass");
  });
});

it("Z16-12: a servo on a Pico without freq() is told that, and not that its pin is never 1", async () => {
  const { ids } = offered(await on("pico", "from machine import Pin, PWM\nfrom time import sleep\ns = PWM(Pin(15))\nwhile True:\n    s.duty_ns(1000000)\n    sleep(1)\n    s.duty_ns(2000000)\n    sleep(1)\n", { s: ["servo"] }, ["u.vbus s.plus", "u.gnd s.minus", "u.gp15 s.signal"]));
  expect(ids).toEqual(["code.noFreq:u.gp15"]);
}, 60_000);
