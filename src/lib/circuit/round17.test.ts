import { describe, expect, it } from "vitest";
import { build } from "../code/testing";
import { programs } from "../code/brains";
import { mentions } from "./code";
import { makePart, wire } from "./doc";
import { fixesFor } from "./fix";
import { runTest } from "./tests";
import type { Circuit } from "./types";

// Round 17 of the review (docs/BUGS.md: Z17-10 and on). Each failed before its fix.

type Parts = Parameters<typeof wire>[1];
/** A circuit with an Uno `u` and this code on it, ready to run. */
async function on(code: string, parts: Parts, nets: string[]): Promise<Circuit> {
  const made = wire("x", { u: ["uno", { by: "code" }], ...parts }, nets);
  if (!programs.has(code)) programs.set(code, (await build(code)).program!);
  return { ...made, parts: made.parts.map((part) => (part.id === "u" ? { ...part, code } : part)) };
}
const BLINK = "void setup() {\n  pinMode(13, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(500);\n  digitalWrite(13, LOW);\n  delay(500);\n}\n";
const told = (circuit: Circuit) => { const report = runTest(circuit, "work"); return { report, ids: report.findings.filter((item) => item.level !== "ok").map((item) => item.id) }; };

describe("Z17-10: a servo that is told what is no angle", { timeout: 120_000 }, () => {
  const arm = (what: string, turned = 50) => on(`#include <Servo.h>\nServo s;\nvoid setup() {\n  s.attach(9);\n}\nvoid loop() {\n  s.write(${what});\n  delay(50);\n}\n`, { s: ["servo"], k: ["knob", { ohms: 10000, turned }] }, ["u.5v s.plus k.1", "u.gnd s.minus k.2", "u.d9 s.signal", "u.a0 k.wiper"]);
  it.each([20, 50, 90])("a knob at %i %% put straight into write()", async (turned) => { expect(told(await arm("analogRead(A0)", turned)).ids).toContain("code.servoAngle:u.d9"); });
  it.each(["map(analogRead(A0), 0, 1023, 0, 180)", "1500", "90", "185"])("nothing is said of write(%s)", async (what) => { expect(told(await arm(what)).ids.filter((id) => id.startsWith("code.servoAngle"))).toEqual([]); });
});

describe("Z17-11: a light the wrong way round that also hangs on another pin than the code uses", { timeout: 120_000 }, () => {
  const lamp = (pin: number, legs: [string, string], code: number) => on(`void setup() {\n  pinMode(${code}, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(${code}, HIGH);\n  delay(500);\n  digitalWrite(${code}, LOW);\n  delay(500);\n}\n`, { r: ["resistor", { ohms: 220 }], d: ["led"] }, [`u.d${pin} r.1`, `r.2 d.${legs[0]}`, `d.${legs[1]} u.gnd`]);
  it("both are put right in one fix, in two steps", async () => {
    const circuit = await lamp(12, ["k", "a"], 13);
    const [fix] = fixesFor(circuit, "work", runTest(circuit, "work"));
    expect(fix.steps!.map((step) => step.key)).toEqual(["circuit.fix.swap", "circuit.fix.moveWire"]);
    expect(fix.leaves ?? []).toEqual([]);
    expect(runTest(fix.circuit, "work").verdict).toBe("pass");
  });
  it.each([["turned only", ["k", "a"], 12, "swap"], ["the wrong pin only", ["a", "k"], 11, "moveWire"]] as const)("%s: one step", async (_, legs, code, key) => {
    const circuit = await lamp(12, [...legs], code);
    const [fix] = fixesFor(circuit, "work", runTest(circuit, "work"));
    expect(fix.id.split("/")[1]).toBe(key);
    expect(fix.steps).toBeUndefined();
  });
});

describe("Z17-13 and Z17-14: a board run from batteries through a switch", { timeout: 120_000 }, () => {
  /** Batteries with an on/off switch in one lead, a board with no cable in, and a light on pin 13. */
  const board = (closed: "yes" | "no", lead: "plus" | "minus", cells?: string) => on(BLINK,
    { u: ["uno", { by: "code", usb: "no" }], b: cells ? ["aa", { cells }] : ["nine"], s: ["switch", { closed }], r: ["resistor", { ohms: 220 }], l: ["led"] },
    lead === "plus" ? ["b.plus s.1", "s.2 u.vin", "b.minus u.gnd l.k", "u.d13 r.1", "r.2 l.a"] : ["b.plus u.vin", "b.minus s.1", "s.2 u.gnd l.k", "u.d13 r.1", "r.2 l.a"]);
  it.each([["yes", "minus", undefined], ["no", "minus", undefined], ["yes", "plus", "6"], ["no", "plus", "6"], ["yes", "plus", undefined]] as const)(
    "a switch left %s in the %s lead does not make the board restart for ever", async (closed, lead, cells) => {
      expect(told(await board(closed, lead, cells)).ids.filter((id) => /^(code\.)?(dips|restarts):/.test(id))).toEqual([]);
    });
  /** Two 9 V blocks one after the other with the switch between them. */
  const series = () => on(BLINK, { u: ["uno", { by: "code", usb: "no" }], a: ["nine"], b: ["nine"], s: ["switch"], r: ["resistor", { ohms: 220 }], l: ["led"] },
    ["a.plus u.vin", "a.minus s.1", "s.2 b.plus", "b.minus u.gnd l.k", "u.d13 r.1", "r.2 l.a"]);
  it("the switch between two batteries is not called a short", async () => {
    expect(told(await series()).ids.filter((id) => id.startsWith("shortBy:"))).toEqual([]);
  });
  /** A switch laid across the battery itself really is a short. */
  const across = () => on(BLINK, { u: ["uno", { by: "code", usb: "no" }], b: ["nine"], s: ["switch"], r: ["resistor", { ohms: 220 }], l: ["led"] },
    ["b.plus u.vin s.1", "s.2 b.minus u.gnd l.k", "u.d13 r.1", "r.2 l.a"]);
  it("a switch laid across the battery is still called a short", async () => {
    expect(told(await across()).ids.some((id) => id.startsWith("shortBy:"))).toBe(true);
  });
});

describe("Z17-17: a chip asked for more current than it can give", { timeout: 120_000 }, () => {
  /** A 555 that rings on its own with a motor hung straight on its output. */
  const timer = (): Circuit => wire("x", { b: ["nine"], t: ["timer"], r1: ["resistor", { ohms: 10000 }], r2: ["resistor", { ohms: 33000 }], c: ["cap", { farads: 1e-5 }], c0: ["cap", { farads: 1e-7 }], m: ["motor", { volts: 6 }] },
    ["b.plus t.vcc t.reset r1.1 c0.1", "r1.2 t.dis r2.1", "r2.2 t.thr t.trig c.1", "c.2 c0.2 t.gnd m.2 b.minus", "t.out m.1"]);
  it("is not told to join a wire that leaves the chip over its limit", () => {
    const circuit = timer();
    const report = runTest(circuit, "work");
    expect(report.findings.some((item) => item.id === "limit:t:amps")).toBe(true);
    expect(fixesFor(circuit, "work", report)).toEqual([]);
  });
});

describe("Z17-19: a loop that waits in millionths of a second", { timeout: 120_000 }, () => {
  const fast = (wait: string) => on(`void setup() {\n  pinMode(9, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(9, HIGH);\n  ${wait}\n  digitalWrite(9, LOW);\n  ${wait}\n}\n`,
    { q: ["nmos"], m: ["motor", { volts: 9 }], b: ["nine"], d: ["diode"] },
    ["u.d9 q.g", "b.plus m.1 d.k", "m.2 d.a q.d", "q.s b.minus u.gnd"]);
  it("a motor switched at 20 kHz with delayMicroseconds(25) is left alone", async () => {
    expect(told(await fast("delayMicroseconds(25);")).ids.filter((id) => id.startsWith("code.noWait"))).toEqual([]);
  });
  it("but a loop with no wait at all is still named", async () => {
    expect(told(await fast("")).ids.some((id) => id.startsWith("code.noWait"))).toBe(true);
  });
});

describe("Z17-24: a chip below the voltage its sheet asks for", { timeout: 120_000 }, () => {
  const lit = (cells: string): Circuit => wire("x", { b: ["aa", { cells }], t: ["timer"], r1: ["resistor", { ohms: 10000 }], r2: ["resistor", { ohms: 33000 }], c: ["cap", { farads: 1e-5 }], c0: ["cap", { farads: 1e-7 }], r: ["resistor", { ohms: 220 }], l: ["led"] },
    ["b.plus t.vcc t.reset r1.1 c0.1", "r1.2 t.dis r2.1", "r2.2 t.thr t.trig c.1", "c.2 c0.2 t.gnd l.k b.minus", "t.out r.1", "r.2 l.a"]);
  it("two cells: the 555 is said to get less than its sheet asks", () => {
    expect(runTest(lit("2"), "work").findings.map((item) => item.id)).toContain("module.lowChip:t");
  });
  it("four cells: nothing is said", () => {
    expect(runTest(lit("4"), "work").findings.map((item) => item.id)).not.toContain("module.lowChip:t");
  });
});

describe("Z17-16 and Z17-27: a battery with work that comes now and then", { timeout: 170_000 }, () => {
  /** Six AA, a board with no cable in, and a solenoid on a transistor, switched on for 2 s in every 60 s. */
  const pump = (code: string) => on(code, { u: ["uno", { by: "code", usb: "no" }], b: ["aa", { cells: "6" }], q: ["nmos"], s: ["solenoid"], d: ["diode"] },
    ["b.plus u.vin s.1 d.k", "s.2 d.a q.d", "q.s b.minus u.gnd", "u.d9 q.g"]);
  const hoursOf = (circuit: Circuit) => {
    const report = runTest(circuit, "battery");
    const figure = report.numbers.find((item) => item.label.key === "circuit.battery.hours")?.value.vars?.n as { n: number } | undefined;
    return { key: report.headline.key, hours: figure?.n ?? null };
  };
  // The same work, once timed by waits and once by the clock within a minute of its own.
  const WAITS = "void setup() {\n  pinMode(9, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(9, HIGH);\n  delay(2000);\n  digitalWrite(9, LOW);\n  delay(58000);\n}\n";
  const CLOCK = "void setup() {\n  pinMode(9, OUTPUT);\n}\nvoid loop() {\n  unsigned long t = millis() % 60000UL;\n  digitalWrite(9, t < 2000UL ? HIGH : LOW);\n}\n";
  it("timed by waits: about a day, and not 'as long as on a shelf'", async () => {
    const { key, hours } = hoursOf(await pump(WAITS));
    // Six AA hold some 2.2 Ah at this current, and 104 mA on average of the 1.8 A pulls and the board's own 45 mA.
    expect(key).toBe("circuit.battery.passAlways");
    expect(hours).toBeGreaterThan(15);
    expect(hours).toBeLessThan(28);
  });
  it("timed by the clock: the same answer, within a fifth", async () => {
    const [waits, clock] = [hoursOf(await pump(WAITS)), hoursOf(await pump(CLOCK))];
    expect(clock.hours).not.toBeNull();
    expect(Math.abs(clock.hours! / waits.hours! - 1)).toBeLessThan(0.2);
  });
});

describe("Z17-25: a 555 wired to ring with DIS joined to nothing", { timeout: 120_000 }, () => {
  const ring = (dis: boolean): Circuit => wire("x", { b: ["nine"], t: ["timer"], r1: ["resistor", { ohms: 10000 }], r2: ["resistor", { ohms: 33000 }], c: ["cap", { farads: 1e-5 }], c0: ["cap", { farads: 1e-7 }], r: ["resistor", { ohms: 220 }], l: ["led"] },
    ["b.plus t.vcc t.reset r1.1 c0.1", dis ? "r1.2 t.dis r2.1" : "r1.2 r2.1", "r2.2 t.thr t.trig c.1", "c.2 c0.2 t.gnd l.k b.minus", "t.out r.1", "r.2 l.a"]);
  it("is told that the capacitor never empties", () => {
    expect(runTest(ring(false), "work").findings.map((item) => item.id)).toContain("timerDis:t");
  });
  it("with DIS joined, nothing is said", () => {
    expect(runTest(ring(true), "work").findings.map((item) => item.id)).not.toContain("timerDis:t");
  });
});

describe("Z17-26: a fix for the cause, not only for what follows from it", () => {
  it("two boards joined TX to TX are told to cross the wires, not to cut one", { timeout: 120_000 }, async () => {
    const talks = `void setup(){Serial.begin(9600);}\nvoid loop(){Serial.println("hi");delay(200);}`;
    const hears = `void setup(){Serial.begin(9600);pinMode(13,OUTPUT);}\nvoid loop(){if(Serial.available()>0){Serial.read();digitalWrite(13,HIGH);}}`;
    for (const code of [talks, hears]) if (!programs.has(code)) programs.set(code, (await build(code)).program!);
    const made = wire("x", { u: ["uno", { by: "code", usb: "yes" }], v: ["uno", { by: "code", usb: "yes" }] } as Parts, ["u.gnd v.gnd", "u.d1 v.d1", "u.d0 v.d0"]);
    const circuit: Circuit = { ...made, parts: made.parts.map((part) => ({ ...part, code: part.id === "u" ? talks : hears })) };
    const report = runTest(circuit, "work");
    expect(report.findings.some((item) => item.id.startsWith("fight:"))).toBe(true);
    const fixes = fixesFor(circuit, "work", report);
    expect(fixes.map((fix) => fix.id.split("/")[1])).toContain("crossSerial");
    // The two wires are crossed: each board's speaking pin on the other's listening pin, and no wire is taken away.
    const ends = (one: Circuit) => one.wires.map((item) => [item.a, item.b].sort().join("-")).sort();
    const after = fixes.find((fix) => fix.id.endsWith("/crossSerial"))!.circuit;
    expect(after.wires.length).toBe(circuit.wires.length);
    expect(ends(after)).toEqual(["u.d0-v.d1", "u.d1-v.d0", "u.gnd-v.gnd"]);
  });
  it("a switch across one pack of two is told to go in line with the light", () => {
    const circuit = wire("x", { a: ["aa", { cells: "4" }], b: ["aa", { cells: "4" }], s: ["switch", { closed: "yes" }], d: ["led", { colour: "red" }], r: ["resistor", { ohms: "330" }] } as Parts,
      ["a.plus d.a", "d.k r.1", "r.2 b.minus", "a.minus b.plus", "s.1 b.plus", "s.2 b.minus"]);
    const report = runTest(circuit, "work");
    expect(report.findings.some((item) => item.id === "shortBy:s")).toBe(true);
    const fixes = fixesFor(circuit, "work", report);
    const fix = fixes.find((item) => item.id === "shortBy:s/inLineFar");
    expect(fix).toBeDefined();
    // The switch comes off both poles of the pack and sits between the plus of the string and the light.
    const after = fix!.circuit;
    expect(after.wires.some((wire) => [wire.a, wire.b].sort().join("-") === "a.plus-s.1")).toBe(true);
    expect(after.wires.some((wire) => [wire.a, wire.b].sort().join("-") === "d.a-s.2")).toBe(true);
    expect(after.wires.some((wire) => [wire.a, wire.b].includes("s.1") && [wire.a, wire.b].some((end) => end.startsWith("b.")))).toBe(false);
    expect(runTest(after, "work").findings.some((item) => item.id === "shortBy:s")).toBe(false);
  });
});

describe("Z17-30: a coil that is never switched on does not hide how long the battery lasts", { timeout: 170_000 }, () => {
  const BLINK9 = "void setup() {\n  pinMode(13, OUTPUT);\n  pinMode(9, OUTPUT);\n  digitalWrite(9, LOW);\n}\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(250);\n  digitalWrite(13, LOW);\n  delay(250);\n}\n";
  const light: Parts = { b: ["aa", { cells: "6" }], d: ["led", { colour: "red" }], r: ["resistor", { ohms: "330" }] };
  const lit = ["b.plus u.vin", "b.minus u.gnd", "u.d13 r.1", "r.2 d.a", "d.k b.minus"];
  /** The same blinking light, once on its own and once beside a solenoid that the program leaves off. */
  const alone = () => on(BLINK9, { u: ["uno", { by: "code", usb: "no" }], ...light }, lit);
  const beside = () => on(BLINK9, { u: ["uno", { by: "code", usb: "no" }], ...light, q: ["nmos"], s: ["solenoid"], f: ["diode"] },
    ["b.plus u.vin s.1 f.k", "s.2 f.a q.d", "q.s b.minus u.gnd", "u.d9 q.g", ...lit.slice(2)]);
  const hoursOf = (circuit: Circuit) => {
    const report = runTest(circuit, "battery");
    const figure = report.numbers.find((item) => item.label.key === "circuit.battery.hours")?.value.vars?.n as { n: number } | undefined;
    return { key: report.headline.key, hours: figure?.n ?? null, notes: (report.notes ?? []).map((note) => note.key) };
  };
  it("the hours are those of the light itself, and the averaging is said", async () => {
    const [one, two] = [hoursOf(await alone()), hoursOf(await beside())];
    expect(one.key).toBe("circuit.battery.passAlways");
    // It used to be "there is no way to tell how long the battery lasts".
    expect(two.key).toBe("circuit.battery.passAlways");
    expect(Math.abs(two.hours! / one.hours! - 1)).toBeLessThan(0.05);
    expect(two.notes).toContain("circuit.battery.roundsSettled");
    expect(one.notes).toContain("circuit.battery.round");
  });
});

describe("Z17-22: work that is done once when the program starts", { timeout: 170_000 }, () => {
  /** Six AA, a light that blinks, and a solenoid pulled open for 2 s in setup() and never again. */
  const ONCE = "void setup() {\n  pinMode(13, OUTPUT);\n  pinMode(9, OUTPUT);\n  digitalWrite(9, HIGH);\n  delay(2000);\n  digitalWrite(9, LOW);\n}\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(250);\n  digitalWrite(13, LOW);\n  delay(250);\n}\n";
  const NEVER = ONCE.replace("digitalWrite(9, HIGH);\n  delay(2000);\n  digitalWrite(9, LOW);", "digitalWrite(9, LOW);");
  const valve = (code: string) => on(code, { u: ["uno", { by: "code", usb: "no" }], b: ["aa", { cells: "6" }], d: ["led", { colour: "red" }], r: ["resistor", { ohms: "330" }], q: ["nmos"], s: ["solenoid"], f: ["diode"] },
    ["b.plus u.vin s.1 f.k", "s.2 f.a q.d", "q.s b.minus u.gnd", "u.d9 q.g", "u.d13 r.1", "r.2 d.a", "d.k b.minus"]);
  const notesOf = (circuit: Circuit) => (runTest(circuit, "battery").notes ?? []).map((note) => note.key);
  it("is named, instead of being passed over in silence", async () => {
    // The hours are for the light going round; the 2 s of the solenoid is said, not counted.
    expect(notesOf(await valve(ONCE))).toContain("circuit.battery.onceOnly");
    expect(notesOf(await valve(NEVER))).not.toContain("circuit.battery.onceOnly");
  });
});

describe("Z17-31: two switches in a row from plus to minus", () => {
  const bridge = () => wire("x", { b: ["nine"], m: ["motor"], s1: ["switch", { closed: "yes" }], s2: ["switch", { closed: "no" }], s3: ["switch", { closed: "no" }], s4: ["switch", { closed: "yes" }] } as Parts,
    ["b.plus s1.1 s3.1", "b.minus s2.2 s4.2", "s1.2 s2.1 m.1", "s3.2 s4.1 m.2"]);
  /** Two switches that both have to be closed, with the light between them: each is in line with it, and that is no short. */
  const both = () => wire("x", { b: ["nine"], d: ["led", { colour: "red" }], r: ["resistor", { ohms: 1000 }], s1: ["switch", { closed: "yes" }], s2: ["switch", { closed: "yes" }] } as Parts,
    ["b.plus s1.1", "s1.2 d.a", "d.k r.1", "r.2 s2.1", "s2.2 b.minus"]);
  it("an H-bridge of four switches: the two on each side are named", () => {
    const report = runTest(bridge(), "work");
    const pairs = report.findings.filter((item) => item.id.startsWith("shortPair:")).map((item) => item.id);
    expect(pairs).toEqual(["shortPair:s1.s2", "shortPair:s3.s4"]);
    // The cause leads, not the current it lets through: it used to say "it is too much for Switch 1".
    expect(report.headline.key).toBe("circuit.work.mistake");
  });
  it("two switches with the light between them are left alone", () => {
    const report = runTest(both(), "work");
    expect(report.findings.some((item) => item.id.startsWith("shortPair:"))).toBe(false);
    expect(report.verdict).toBe("pass");
  });
});

describe("Z17-31: a number a value is compared with is not a pin", () => {
  const pico = (code: string) => ({ ...makePart("pico", [], { id: "p", options: { by: "code" } }), code });
  it("a program that tests a button for 0 does not name GP0", () => {
    const code = "from machine import Pin\n\nbutton = Pin(14, Pin.IN, Pin.PULL_UP)\nled = Pin(15, Pin.OUT)\n\nwhile True:\n    if button.value() == 0:\n        led.on()\n    else:\n        led.off()\n";
    expect([mentions(pico(code), 14), mentions(pico(code), 15)]).toEqual([true, true]);
    // GP0 is named nowhere: the 0 is what the button reads when it is pressed.
    expect(mentions(pico(code), 0)).toBe(false);
  });
});
