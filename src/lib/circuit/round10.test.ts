import { describe, expect, it } from "vitest";
import { build } from "../code/testing";
import { programs } from "../code/brains";
import { check } from "../python/check";
import { fromItem } from "../motion/bought";
import { emptyDesign } from "../motion/doc";
import { easyJob } from "../motion/size";
import { followCircuit } from "../project/follow";
import { wire } from "./doc";
import { ELECTRIC_ITEMS, fromMotion, wireUp } from "./fromMotion";
import { fixesFor } from "./fix";
import { demo } from "./modules/demos";
import { runTest } from "./tests";
import type { Circuit, TestId } from "./types";

// Round 10 of the review of circuits (docs/BUGS.md: Z10-1 to Z10-10). Each test here failed before its fix, or keeps what was right as it was.

type Set = Record<string, number | string>;
type Parts = Record<string, [string, Set?]>;
const W = (parts: Parts, nets: string[]): Circuit => wire("x", parts, nets);
const R = (ohms: number, watts = "0.25"): [string, Set] => ["resistor", { ohms, watts }];
const S = (setup: string, loop = "", top = "") => `${top}\nvoid setup() {\n${setup}\n}\nvoid loop() {\n${loop}\n}\n`;
/** The circuit with this code on its board `u`, ready to run. */
async function coded(circuit: Circuit, code?: string): Promise<Circuit> {
  const next = code === undefined ? circuit : { ...circuit, parts: circuit.parts.map((part) => (part.id === "u" ? { ...part, code } : part)) };
  for (const part of next.parts) if (part.code && !programs.has(part.code)) {
    const made = part.kind === "uno" ? await build(part.code) : check(part.code);
    expect(made.mistakes, part.code).toEqual([]);
    programs.set(part.code, made.program!);
  }
  return next;
}
const told = (circuit: Circuit, test: TestId = "work") => {
  const report = runTest(circuit, test);
  const of = (level: string) => report.findings.filter((item) => item.level === level).map((item) => item.id);
  return { verdict: report.verdict, headline: report.headline, fails: of("fail"), warns: of("warn"), findings: report.findings, report };
};
const noCable = (kind = "uno"): [string, Set] => [kind, { by: "code", usb: "no" }];
/** A motor on a transistor, with all that belongs to it, fed from this pin and switched by that one. */
const MOTOR: Parts = { m: ["motor"], q: ["nmos"], r: R(220), g: R(10000), d: ["diode", { model: "1N4007" }] };
const motorNets = (from: string, pin: string) => [`${from} m.1 d.k`, "m.2 d.a q.d", `${pin} r.1`, "r.2 q.g g.1", "g.2 q.s u.gnd2"];

describe("Z10-2: the heat in a board's own regulator counts once it has warmed up", { timeout: 300_000 }, () => {
  const fed = (volts: number, parts: Parts, nets: string[]) => W({ u: noCable(), b: ["bench", { volts, most: 2 }], ...parts }, ["b.plus u.vin", "b.minus u.gnd", ...nets]);
  const servo = (volts: number, names: string[], wait: number) => coded(
    fed(volts, Object.fromEntries(names.map((name) => [name, ["servo"]])) as Parts, [`u.5v ${names.map((name) => `${name}.plus`).join(" ")}`, `u.gnd2 ${names.map((name) => `${name}.minus`).join(" ")}`, ...names.map((name, k) => `u.d${9 + k} ${name}.signal`)]),
    S(names.map((name, k) => `${name}.attach(${9 + k});`).join(" "), `${names.map((name) => `${name}.write(20);`).join(" ")} delay(${wait});\n${names.map((name) => `${name}.write(160);`).join(" ")} delay(${wait});`, `#include <Servo.h>\nServo ${names.join(", ")};`));
  it("one servo moved every 2 s from an Uno on 12 V: about 0.7 W on average in a part that stands 1 W", async () => {
    const circuit = await servo(12, ["v"], 2000);
    expect(told(circuit)).toMatchObject({ verdict: "pass", fails: [] });
    // Held still it takes ten times that. The regulator then switches itself off and comes back: said, but nothing burns.
    expect(told(circuit, "burn")).toMatchObject({ verdict: "pass", fails: [], warns: expect.arrayContaining(["limit:u:five"]) });
  });
  it("two servos moved every 2 s from an Uno on 9 V", async () => {
    const circuit = await servo(9, ["v", "w"], 2000);
    expect(told(circuit)).toMatchObject({ verdict: "pass", fails: [] });
    expect(told(circuit, "burn")).toMatchObject({ verdict: "pass", fails: [] });
  });
  const motor = (setup: string, loop: string) => coded(fed(12, MOTOR, motorNets("u.5v", "u.d3")), S(`pinMode(3, OUTPUT); ${setup}`, loop));
  it("a motor that gets a push of 200 ms every 3.2 s", async () => {
    const circuit = await motor("", "digitalWrite(3, HIGH); delay(200); digitalWrite(3, LOW); delay(3000);");
    expect(told(circuit)).toMatchObject({ verdict: "pass", fails: [] });
    expect(told(circuit, "burn")).toMatchObject({ verdict: "pass", fails: [] });
  });
  it("the same motor left on fails, and so does a servo that never rests", async () => {
    const on = await motor("digitalWrite(3, HIGH);", "delay(1000);");
    for (const test of ["work", "burn"] as const) {
      const five = told(on, test).findings.find((item) => item.id === "limit:u:five");
      expect(five).toMatchObject({ level: "fail", text: { key: "circuit.limit.fiveHot" } });
    }
    expect(told(await servo(12, ["v"], 400)).fails).toEqual(["limit:u:five"]);
  });
});

/** A motor of 6 V on a transistor and its own supply, on two lithium cells of 2 Ah with the Uno. */
const PUMP: Parts = { u: noCable(), b: ["lithium", { cells: "2", ah: 2, most: 10 }], v: ["buck", { volts: 6 }], ...MOTOR };
const pumpNets = ["b.plus u.vin v.in", "b.minus u.gnd v.gnd", ...motorNets("v.out", "u.d3")];
const hoursOf = (circuit: Circuit) => {
  const { report } = told(circuit, "battery");
  const hours = report.numbers.find((item) => item.label.key === "circuit.battery.hours")?.value.vars?.n as { n: number; u: string } | undefined;
  return { verdict: report.verdict, key: report.headline.key, hours: hours?.n ?? null, notes: report.notes.map((note) => note.key) };
};

describe("Z10-1: how long a battery lasts is the average over a whole round of the program", { timeout: 300_000 }, () => {
  const uno = (loop: string, setup = "") => coded(W(PUMP, pumpNets), S(`pinMode(3, OUTPUT); ${setup}`, loop));
  const near = async (circuit: Promise<Circuit>, low: number, high: number) => {
    const found = hoursOf(await circuit);
    expect(found.verdict).toBe("pass");
    expect(found.hours).toBeGreaterThan(low);
    expect(found.hours).toBeLessThan(high);
    return found;
  };
  // By hand: 2 Ah, 50 mA for the Uno all the time and about 147 mA more while the motor runs.
  it("3 s on and 57 s off: about 33 h, not 9", async () => { expect((await near(uno("digitalWrite(3, HIGH); delay(3000); digitalWrite(3, LOW); delay(57000);"), 30, 36)).notes).toContain("circuit.battery.round"); });
  it("waits first: what comes at the end is not left out", async () => { await near(uno("delay(595000); digitalWrite(3, HIGH); delay(5000); digitalWrite(3, LOW);"), 34, 39); });
  it("waits by looking at the clock", async () => { await near(uno("static unsigned long last = 0; static bool on = false; unsigned long now = millis(); if (!on && now - last >= 595000UL) { on = true; last = now; digitalWrite(3, HIGH); } if (on && now - last >= 5000UL) { on = false; last = now; digitalWrite(3, LOW); }"), 34, 39); });
  it("three short pushes and a long rest are one round, not three", async () => { await near(uno("for (int k = 0; k < 3; k++) { digitalWrite(3, HIGH); delay(300); digitalWrite(3, LOW); delay(700); } delay(57000);"), 33, 38); });
  it("one that is on all the time stays as it was", async () => { await near(uno("", "digitalWrite(3, HIGH);"), 8.5, 10); });
  it.each([2, 20, 90, 150, 600])("one that is on all the time and waits %s ms in every round of loop()", async (ms) => { await near(uno("digitalWrite(3, HIGH);", `delay(${ms});`), 8.5, 10); });
  it("one that gets up to speed and then goes on for good", async () => { await near(uno("static int level = 60; analogWrite(3, level); if (level < 255) level++; delay(2);"), 8.5, 10.5); });
  it("one that only comes on every so many rounds: no number where none can be told", async () => {
    expect(hoursOf(await uno("static int n = 0; delay(1000); if (++n >= 3600) { n = 0; digitalWrite(3, HIGH); delay(5000); digitalWrite(3, LOW); }"))).toMatchObject({ verdict: "unknown", key: "circuit.battery.noRound", hours: null });
  });
  const pico = (code: string) => coded(W({ u: noCable("pico"), b: ["aa", { cells: "3" }], ...MOTOR }, ["b.plus u.vsys m.1 d.k", "m.2 d.a q.d", "u.gp15 r.1", "r.2 q.g g.1", "g.2 q.s u.gnd b.minus"]), code);
  const head = "from machine import Pin, Timer, deepsleep\nimport time, asyncio\np = Pin(15, Pin.OUT)\n";
  // 2.6 Ah over 25 mA for the board and a little for the pump.
  it.each([
    ["sleep", `${head}while True:\n    p.on()\n    time.sleep(5)\n    p.off()\n    time.sleep(3600)\n`],
    ["asyncio", `${head}async def go():\n    while True:\n        p.on()\n        await asyncio.sleep(5)\n        p.off()\n        await asyncio.sleep(595)\nasyncio.run(go())\n`],
    ["a Timer", `${head}def go(t):\n    p.on()\n    Timer(period=5000, mode=Timer.ONE_SHOT, callback=lambda t: p.off())\nt = Timer(period=600000, mode=Timer.PERIODIC, callback=go)\nwhile True:\n    time.sleep(1)\n`],
    ["ticks_ms", `${head}last = time.ticks_ms()\non = False\nwhile True:\n    now = time.ticks_ms()\n    if not on and time.ticks_diff(now, last) > 595000:\n        on = True\n        last = now\n        p.on()\n    if on and time.ticks_diff(now, last) > 5000:\n        on = False\n        last = now\n        p.off()\n    time.sleep_ms(20)\n`],
  ])("a Pico that runs a pump for 5 s now and then, with %s: about 100 h", async (_, code) => { await near(pico(code), 88, 112); });
});

describe("Z10-7: how hot a part gets that works for seconds and then rests", { timeout: 300_000 }, () => {
  // 4.5 Ω at 5 V is 5.5 W. At 18 °C for each of those it would come to about 120 °C if it stayed on, and its body takes 100 s to get there.
  const valve = (loop: string, setup = "") => coded(W({ u: noCable(), b: ["bench", { volts: 5, most: 3 }], y: ["solenoid"], q: ["nmos"], r: R(220), g: R(10000), d: ["diode", { model: "1N4007" }] }, ["b.plus u.5v y.1 d.k", "y.2 d.a q.d", "b.minus u.gnd", "u.d3 r.1", "r.2 q.g g.1", "g.2 q.s u.gnd2"]), S(`pinMode(3, OUTPUT); ${setup}`, loop));
  const heat = async (circuit: Promise<Circuit>) => { const report = told(await circuit, "burn"); return [...report.fails, ...report.warns].filter((id) => /^limit:y:heat|^touch:y/.test(id)); };
  it("is over the limit when it stays on, and nowhere near it at 5 s in every minute", async () => {
    const always = await heat(valve("", "digitalWrite(3, HIGH);"));
    const seldom = await heat(valve("digitalWrite(3, HIGH); delay(5000); digitalWrite(3, LOW); delay(55000);"));
    expect(always.length).toBeGreaterThan(0);
    expect(seldom).toEqual([]);
  });
});

describe("Z10-8: a 28BYJ-48 starts at the speeds a real one starts at", { timeout: 300_000 }, () => {
  const turning = async (rpm: number, load: number) => {
    const made = fromMotion(easyJob({ ...emptyDesign("x", "bought"), bought: fromItem(ELECTRIC_ITEMS.find((item) => item.id === "28byj-48-5v")!) }));
    if ("why" in made) throw new Error(made.why);
    const plan = wireUp(made, "x")!.circuit;
    const circuit = { ...plan, own: plan.own.map((own) => ({ ...own, numbers: { ...own.numbers, load } })), parts: plan.parts.map((part) => (part.kind === "uno" ? { ...part, code: `#include <Stepper.h>\nStepper s(2048, 4, 5, 6, 7);\nvoid setup() {\n  s.setSpeed(${rpm});\n}\nvoid loop() {\n  s.step(2048);\n}\n` } : part.values.against !== undefined ? { ...part, values: { ...part.values, against: load } } : part)) };
    expect(circuit.parts.filter((part) => part.values.against === load)).toHaveLength(1);
    await build(circuit.parts.find((part) => part.kind === "uno")!.code!);
    return told(circuit, "work");
  };
  it.each([5, 10, 15])("with Arduino's own library at %i rpm and nothing on it", async (rpm) => { expect((await turning(rpm, 0)).report.verdict).toBe("pass"); });
  it("at 25 rpm it is left behind, and then its steps are blamed, not its strength", async () => {
    const { report, fails } = await turning(25, 0);
    expect(report.headline.key).toBe("circuit.work.slips");
    expect(fails).toEqual(["slips:m"]);
  });
});

describe("Z10-3, Z10-4 and Z10-5: two wires of a module that changed places are named, and put back", { timeout: 300_000 }, () => {
  const turned = async (kind: string, board: "uno" | "pico", a: string, b: string, more: (circuit: Circuit) => Circuit = (circuit) => circuit) => {
    const right = demo(kind, board, kind)!;
    const id = right.parts.find((part) => part.kind === kind)!.id;
    const change = (ref: string) => (ref === `${id}.${a}` ? `${id}.${b}` : ref === `${id}.${b}` ? `${id}.${a}` : ref);
    return { id, right: await coded(more(right)), wrong: await coded(more({ ...right, wires: right.wires.map((one) => ({ ...one, a: change(one.a), b: change(one.b) })) })) };
  };
  it.each([
    ["tft", "uno", "dc", "cs"], ["tft", "pico", "dc", "cs"], ["tft", "pico", "mosi", "sck"], ["matrix", "uno", "din", "clk"], ["matrix", "pico", "din", "clk"], ["matrix", "pico", "cs", "clk"],
    ["rfid", "pico", "sda", "sck"], ["rfid", "uno", "sda", "sck"], ["rfid", "pico", "miso", "mosi"], ["sd", "pico", "cs", "sck"], ["sd", "uno", "cs", "sck"], ["clock", "pico", "sda", "scl"], ["sonar", "pico", "trig", "echo"], ["sonar", "uno", "trig", "echo"],
    // Z10-10
    ["shifter", "uno", "rclk", "srclk"], ["shifter", "pico", "rclk", "srclk"],
  ] as const)("%s on %s: %s and %s", async (kind, board, a, b) => {
    const { id, right, wrong } = await turned(kind, board, a, b);
    expect(told(right)).toMatchObject({ verdict: "pass", fails: [] });
    const { report, fails } = told(wrong);
    expect(report.verdict).toBe("fail");
    expect(fails).toEqual([`module.swapped:${id}`]);
    expect(report.findings[0].where).toBe("wiring");
    const [fix] = fixesFor(wrong, "work", report);
    expect(fix.id).toContain("swapPins");
    expect(told(fix.circuit).verdict).toBe("pass");
  });
  it("a distance sensor whose TRIG is only held low by a resistor never measures, whatever the code prints", async () => {
    const held = (circuit: Circuit): Circuit => { const extra = W({ x: R(10000) }, []); return { ...circuit, parts: [...circuit.parts, ...extra.parts], wires: [...circuit.wires, { id: "x1", a: "m.trig", b: "x.1" }, { id: "x2", a: "x.2", b: "p.gnd" }] }; };
    const { right, wrong } = await turned("sonar", "pico", "trig", "echo", held);
    expect(told(right).verdict).toBe("pass");
    const { verdict, fails } = told(wrong);
    expect(verdict).toBe("fail");
    expect(fails).toEqual(["module.swapped:m"]);
  });
  it("a screen that was started but never drawn on does not do its job, and its wires are not blamed for it", async () => {
    const right = demo("tft", "uno", "tft")!;
    const code = right.parts.find((part) => part.kind === "uno")!.code!;
    const bare = code.replace(/^\s*screen\.(?!begin|setRotation).*$/gm, "");
    expect(bare).not.toBe(code);
    const circuit = await coded({ ...right, parts: right.parts.map((part) => (part.kind === "uno" ? { ...part, code: bare } : part)) });
    const { verdict, fails, report } = told(circuit);
    expect(verdict).toBe("fail");
    expect(fails).toEqual([expect.stringMatching(/^idle\.tftBlank:/)]);
    expect(report.findings[0].where).toBe("code");
  });
});

describe("Z10-6: the tenth of a second in which motors start is not what batteries have to give all the time", { timeout: 300_000 }, () => {
  const car = (loop: string, more: Set = {}) => coded(W({ u: ["uno", { by: "code" }], b: ["aa", { cells: "4" }], d: ["driver2"], m: ["gearmotor", more], n: ["gearmotor", more], c1: ["cap"], c2: ["cap"] }, ["b.plus d.vm c1.1", "b.minus d.gnd u.gnd c1.2", "u.5v d.vcc d.stby c2.1", "u.gnd2 c2.2", "u.d4 d.ain1", "u.d5 d.ain2", "u.d6 d.pwma", "u.d7 d.bin1", "u.d8 d.bin2", "u.d9 d.pwmb", "d.ao1 m.1", "d.ao2 m.2", "d.bo1 n.1", "d.bo2 n.2"]),
    S("for (int p = 4; p < 10; p++) pinMode(p, OUTPUT);", loop));
  const go = (one: string, two: string, level: number) => `digitalWrite(4, ${one}); digitalWrite(5, ${two}); analogWrite(6, ${level}); digitalWrite(7, ${one}); digitalWrite(8, ${two}); analogWrite(9, ${level});`;
  it("two gear motors on four AA cells, turned round without a stop: a warning at most", async () => {
    const { verdict, fails, report } = told(await car(`${go("HIGH", "LOW", 200)} delay(1500); ${go("LOW", "HIGH", 200)} delay(1500);`));
    expect({ verdict, fails }).toEqual({ verdict: "pass", fails: [] });
    const said = report.findings.find((item) => item.id === "advice:b:supply")!;
    expect(said.level).toBe("warn");
    expect(said.text.vars).toMatchObject({ part: { part: "b" } });
  });
  it("the same two held still take it all the time, and that is still too much", async () => {
    expect(told(await car(`${go("HIGH", "LOW", 255)} delay(1500);`, { jam: "yes" }), "burn").fails).toContain("limit:b:supply");
  });
});
describe("Z10-9: letters that are there but cannot be seen are the knob's doing", { timeout: 300_000 }, () => {
  it.each(["uno", "pico"] as const)("on %s", async (board) => {
    const right = demo("lcdWires", board, "lcd")!;
    const at = (turn: number) => coded({ ...right, parts: right.parts.map((part) => (part.kind === "knob" ? { ...part, values: { ...part.values, turn } } : part)) });
    expect(told(await at(10)).verdict).toBe("pass");
    const middle = await at(50);
    const { fails, report } = told(middle);
    expect(fails).toEqual(["contrast:m"]);
    expect(report.findings[0]).toMatchObject({ where: "wiring", text: { key: "circuit.why.contrastKnob", vars: { knob: { part: "k" } } } });
    const [fix] = fixesFor(middle, "work", report);
    expect(fix.text.key).toBe("circuit.fix.turnTo");
    expect(told(fix.circuit).verdict).toBe("pass");
  });
});

it("Z10-10: a function that calls itself without end runs out of memory, and nobody is told to shorten a wait", { timeout: 120_000 }, async () => {
  const circuit = await coded(W({ u: ["uno", { by: "code" }], r: R(220), l: ["led"] }, ["u.d13 r.1", "r.2 l.a", "l.k u.gnd"]), "int f(int n) { volatile int a[20]; a[0] = n; return f(n + 1) + a[0]; }\nvoid setup() { pinMode(13, OUTPUT); f(0); digitalWrite(13, HIGH); }\nvoid loop() {}\n");
  const { fails, report } = told(circuit);
  expect(fails).toEqual(["code.full:u"]);
  expect(report.findings.filter((item) => item.id.startsWith("code.waiting"))).toEqual([]);
});

it("Z10-7: a load that only overheats a motor over many rounds fails the burn test with nothing held still, though the motor rests when the first look ends", { timeout: 120_000 }, async () => {
  const item = ELECTRIC_ITEMS.find((entry) => entry.id === "actuonix-pq12-63-12")!;
  const made = fromMotion(easyJob({ ...emptyDesign(item.id, "bought"), bought: fromItem(item) }));
  if ("why" in made) throw new Error(made.why);
  const { circuit } = wireUp(made, "x")!;
  const mover = circuit.parts.find((part) => part.kind.startsWith("own:"))!;
  const at = (against: number) => coded({ ...circuit, tests: { ...circuit.tests, burn: { ...circuit.tests.burn, jam: false } }, parts: circuit.parts.map((part) => (part === mover ? { ...part, values: { ...part.values, against } } : part)) });
  // One second each way and 2.2 s of rest: (31.5 N of rubbing + 45 N / 0.68) / 600 N/A is 163 mA, and that squared times 57 ohm, a third of the time, warms it by over 105 degrees.
  const { report, fails } = told(await at(45), "burn");
  expect(fails).toEqual([`limit:${mover.id}:heat`]);
  expect((report.findings[0].text.vars!.now as { n: number }).n).toBeGreaterThan(140);
  expect(told(await at(14), "burn").verdict).toBe("pass");
});

it("a motor that its program gives enough rest passes the burn test, and what it gets to when it is stuck for long is said", { timeout: 120_000 }, async () => {
  const item = ELECTRIC_ITEMS.find((entry) => entry.id === "progressive-pa-01-6-112")!;
  const made = fromMotion(easyJob({ ...emptyDesign(item.id, "bought"), bought: fromItem(item) }));
  if ("why" in made) throw new Error(made.why);
  const circuit = await coded(wireUp(made, "x")!.circuit);
  const mover = circuit.parts.find((part) => part.kind.startsWith("own:"))!.id;
  const { report, fails, warns } = told(circuit, "burn");
  expect(fails).toEqual([]);
  expect(report.verdict).toBe("pass");
  // 12 V through 1.18 ohm for 2 s of every 11.8: 20 W on average, times 17 degrees for each, is well over 130.
  expect(warns).toContain(`heldHot:${mover}`);
  expect((report.findings.find((one) => one.id === `heldHot:${mover}`)!.text.vars!.now as { n: number }).n).toBeGreaterThan(150);
});

it("a stepper held still carries no more than its volts drive through its coils, and the little geared one gets no warmer than its sheet says", { timeout: 60_000 }, async () => {
  const made = fromMotion(easyJob({ ...emptyDesign("x", "bought"), bought: fromItem(ELECTRIC_ITEMS.find((item) => item.id === "28byj-48-5v")!) }));
  if ("why" in made) throw new Error(made.why);
  const { circuit } = wireUp(made, "x")!;
  const n = circuit.own[0].numbers;
  // Kiatronics: 5 V, 50 ohm, and less than 40 degrees warmer. Both coils on take 1 W.
  const rise = n.perWatt * 2 * n.amps ** 2 * n.ohms;
  expect(rise).toBeGreaterThan(30);
  expect(rise).toBeLessThanOrEqual(40);
  // Just after a coil had changed over, the sums read 104.8 mA: 7% more than what 5 V less the driver's share drives through 50 ohm.
  const held = await coded({ ...circuit, parts: circuit.parts.map((part) => (part.kind.startsWith("own:") ? { ...part, options: { ...part.options, jam: "yes" } } : part)) });
  const mover = held.parts.find((part) => part.kind.startsWith("own:"))!.id;
  const { coil } = followCircuit(held, 2).movers[mover].most;
  expect(coil).toBeGreaterThan(0.095);
  expect(coil).toBeLessThan(1.01 * (5 / 50));
});
