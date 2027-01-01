import { describe, expect, it, vi } from "vitest";
import { build } from "../code/testing";
import { brainsFor, programs } from "../code/brains";
import { check } from "../python/check";
import { fromItem } from "../motion/bought";
import { emptyDesign } from "../motion/doc";
import { easyJob } from "../motion/size";
import { circuitEn, circuitEs } from "../i18n/messages/circuit";
import { wire } from "./doc";
import { Sim, Unsettled } from "./engine";
import { fixesFor } from "./fix";
import { ELECTRIC_ITEMS, fromMotion, wireUp } from "./fromMotion";
import { graphOf } from "./graph";
import { DEMOS, demo } from "./modules/demos";
import { runTest } from "./tests";
import type { Circuit, TestId } from "./types";

// Round 9 of the review of circuits and modules (docs/BUGS.md: Z9-1 to Z9-14, E9-2, Z18 to Z20). Each test here failed before its fix.

type Set = Record<string, number | string>;
type Parts = Record<string, [string, Set?]>;
const W = (parts: Parts, nets: string[]): Circuit => wire("x", parts, nets);
const R = (ohms: number, watts = "0.25"): [string, Set] => ["resistor", { ohms, watts }];
const uno: [string, Set] = ["uno", { by: "code" }];
const pico: [string, Set] = ["pico", { by: "code" }];
const hand = (kind: string, set: Set = {}): [string, Set] => [kind, { by: "hand", usb: "no", ...set }];
/** Makes the code of every board ready to run, and puts `code` on board `u` when it is given. */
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
  return { verdict: report.verdict, headline: report.headline, fails: of("fail"), warns: of("warn"), findings: report.findings, notes: report.notes ?? [], report };
};
/** Every fix that is offered, by what it does, with what the same test says of the circuit it makes. */
const offered = (circuit: Circuit, test: TestId = "work") => fixesFor(circuit, test, runTest(circuit, test)).map((fix) => ({ key: fix.id.split("/")[1], for: fix.id.split("/")[0], text: fix.text, circuit: fix.circuit, after: told(fix.circuit, test) }));
const S = (setup: string, loop = "") => `void setup() {\n${setup}\n}\nvoid loop() {\n${loop}\n}\n`;
const led: Parts = { r: R(220), l: ["led"] };
const netsOf = (circuit: Circuit) => graphOf(circuit).nets.map((nodes) => nodes.map((node) => `${node.part.id}.${node.pin.id}`));
interface Shown { set?: Set; code?: (text: string) => string; nets?: (nets: string[][]) => string[][]; more?: Parts }
/** The example of a module, with board `p` and module `m`, changed as asked. */
async function shown(kind: string, board: "uno" | "pico", { set = {}, code = (text) => text, nets = (all) => all, more = {} }: Shown = {}): Promise<Circuit> {
  const from = demo(kind, board, kind)!;
  const text = code(from.parts.find((part) => part.id === "p")!.code!);
  const parts = { ...Object.fromEntries(from.parts.map((part) => [part.id, [part.kind, { ...part.values, ...part.options, ...(part.id === "m" ? set : {}) }]])), ...more } as Parts;
  const next = W(parts, nets(netsOf(from)).filter((net) => net.length > 1).map((net) => net.join(" ")));
  return coded({ ...next, parts: next.parts.map((part) => (part.id === "p" ? { ...part, code: text } : part)) });
}
/** The same nets, with one pin moved to the net that another pin is on. */
const moved = (pin: string, to: string) => (all: string[][]) => { const rest = all.map((net) => net.filter((ref) => ref !== pin)); return rest.some((net) => net.includes(to)) ? rest.map((net) => (net.includes(to) ? [...net, pin] : net)) : [...rest, [to, pin]]; };
/** What the board prints in a live run, line by line. */
const printed = (circuit: Circuit, seconds = 4) => { const brains = brainsFor(circuit); new Sim(circuit, undefined, brains).run(seconds); return brains.get("p")!.hear().trim().split(/\r?\n/); };

describe("Z9-1: a right circuit that the sums gave up on", { timeout: 600_000 }, () => {
  const ping = (trig: number, echo: number) => `digitalWrite(${trig}, LOW); delayMicroseconds(2); digitalWrite(${trig}, HIGH); delayMicroseconds(10); digitalWrite(${trig}, LOW); long time = pulseIn(${echo}, HIGH, 30000);`;
  const near = (light: number, trig = 9, echo = 10, load: Parts = led, nets = (pin: string) => [`${pin} r.1`, "r.2 l.a", "l.k u.gnd2"]) =>
    coded(W({ u: uno, ...load, m: ["sonar", { cm: 100 }] }, [...nets(`u.d${light}`), "u.5v m.vcc", "u.gnd m.gnd", `u.d${trig} m.trig`, `u.d${echo} m.echo`]),
      S(`Serial.begin(115200);\npinMode(${trig}, OUTPUT); pinMode(${echo}, INPUT); pinMode(${light}, OUTPUT);`, `${ping(trig, echo)} digitalWrite(${light}, time / 58 < 20); delay(60);`));
  it.each([2, 3, 4, 5, 6, 7, 8, 11, 12, 13])("a distance sensor on pins 9 and 10 and a light with 220 Ω on pin %i passes", async (pin) => {
    const found = told(await near(pin));
    expect([found.verdict, found.fails, found.headline.key]).toEqual(["pass", [], "circuit.work.pass"]);
  });
  it.each([[2, 3, 13], [7, 8, 13], [12, 11, 13], [2, 3, 6], [7, 8, 6], [12, 11, 6]])("the sensor on pins %i and %i, the light on pin %i", async (trig, echo, pin) => {
    expect(told(await near(pin, trig, echo)).verdict).toBe("pass");
  });
  it("and so do a resistor alone and a buzzer in place of the light", async () => {
    expect(told(await near(13, 9, 10, { r: R(220) }, (pin) => [`${pin} r.1`, "r.2 u.gnd2"])).fails).toEqual([]);
    expect(told(await near(13, 9, 10, { z: ["buzzer"] }, (pin) => [`${pin} z.a`, "z.k u.gnd2"])).fails).toEqual([]);
  });
  it("when the sums give up, the report says that the app could not follow the circuit, never that the wiring is wrong", () => {
    const circuit = W({ b: ["aa", { cells: "3" }], r: R(150), l: ["led"] }, ["b.plus r.1", "r.2 l.a", "l.k b.minus"]);
    expect(told(circuit).verdict).toBe("pass");
    const spy = vi.spyOn(Sim.prototype, "run").mockImplementation(() => { throw new Unsettled("no answer"); });
    try {
      for (const test of ["work", "burn"] as const) {
        const found = told(circuit, test);
        expect([test, found.verdict, found.headline.key, found.fails]).toEqual([test, "unknown", "circuit.run.stuck", []]);
      }
    } finally { spy.mockRestore(); }
  });
  it("every example of a module on an Uno, with a light and its resistor on a free pin, can be followed", async () => {
    const stuck: string[] = [];
    for (const [n, kind] of DEMOS.entries()) {
      const from = demo(kind, "uno", kind);
      if (!from) continue;
      const graph = graphOf(from);
      const free = Array.from({ length: 12 }, (_, k) => `d${k + 2}`).filter((pin) => graph.netOf("p", pin) === undefined);
      if (!free.length) continue;
      const circuit = await shown(kind, "uno", { more: { r9: R(220), l9: ["led"] }, nets: (all) => [...all, [`p.${free[n % free.length]}`, "r9.1"], ["r9.2", "l9.a"], ["l9.k", "p.gnd2"]] });
      try { new Sim(circuit, undefined, brainsFor(circuit)).run(0.4); } catch (error) { stuck.push(`${kind}: ${String(error)}`); }
    }
    expect(stuck).toEqual([]);
  });
  it.each(["sonar", "dht", "wire1", "oled", "servos16"])("the example of %s with such a light: the one thing said is that the code never uses the light", async (kind) => {
    const from = demo(kind, "uno", kind)!;
    const free = Array.from({ length: 12 }, (_, k) => `d${k + 2}`).filter((pin) => graphOf(from).netOf("p", pin) === undefined);
    const found = told(await shown(kind, "uno", { more: { r9: R(220), l9: ["led"] }, nets: (all) => [...all, [`p.${free.at(-1)}`, "r9.1"], ["r9.2", "l9.a"], ["l9.k", "p.gnd2"]] }));
    expect([found.headline.key === "circuit.run.stuck" || found.headline.key === "circuit.work.mistake", found.fails]).toEqual([false, ["code.neverUsed:l9"]]);
  });
});

describe("Z9-2: the regulator of a board turns what it drops into heat", { timeout: 300_000 }, () => {
  const fed = (kind: string, volts: number, rail: string, ohms: number, small = 220) => W({ u: hand(kind), b: ["bench", { volts, most: 2 }], r: R(ohms, "5"), l: ["led"], rl: R(small) }, ["b.plus u.vin", "b.minus u.gnd", `u.${rail} r.1 rl.1`, "rl.2 l.a", "l.k r.2 u.gnd2"]);
  it("an Uno on 12 V that gives 0.45 A from its 5 V pin fails: (12 V − 5 V) × 0.5 A is 3.5 W in a part that stands about 1 W", () => {
    const found = told(fed("uno", 12, "5v", 11), "burn");
    expect(found.verdict).toBe("fail");
    const five = found.findings.find((item) => item.id === "limit:u:five")!;
    expect(five).toMatchObject({ level: "fail", text: { key: "circuit.limit.fiveHot" } });
    // 1 W ÷ 7 V is 143 mA, less the 45 mA the board takes itself.
    expect((five.text.vars!.max as { n: number }).n).toBeCloseTo(0.098, 2);
  });
  it("and feeding it less is offered, and passes", () => {
    const fixes = offered(fed("uno", 12, "5v", 11), "burn");
    expect(fixes.filter((fix) => fix.key === "feedLess").map((fix) => fix.after.verdict)).toContain("pass");
  });
  it("on 9 V it gives 100 mA with room, and 0.45 A not", () => {
    expect(told(fed("uno", 9, "5v", 50), "burn").verdict).toBe("pass");
    expect(told(fed("uno", 9, "5v", 11), "burn").fails).toContain("limit:u:five");
  });
  it("an ESP32 board on 12 V with 0.4 A from its 3.3 V pin fails on its regulator: 8.7 V × 0.48 A is over 4 W", () => {
    const found = told(fed("esp32", 12, "3v3", 8.2, 100), "burn");
    const item = found.findings.find((one) => one.id === "limit:u:regulator")!;
    expect(item).toMatchObject({ level: "fail" });
    expect((item.text.vars!.now as { n: number }).n).toBeGreaterThan(3.5);
  });
});

describe("Z9-3: how long a battery lasts, with the USB cable of the board", { timeout: 300_000 }, () => {
  const blink = S("pinMode(9, OUTPUT);", "digitalWrite(9, HIGH); delay(500); digitalWrite(9, LOW); delay(500);");
  const nets = ["b.plus u.vin", "b.minus u.gnd", "u.d9 r.1", "r.2 l.a", "l.k u.gnd2"];
  const keep = (circuit: Circuit): Circuit => ({ ...circuit, tests: { ...circuit.tests, battery: { ...circuit.tests.battery, usb: true } } });
  const keys = (list: { key: string }[]) => list.map((item) => item.key);
  const hours = (circuit: Circuit) => (runTest(circuit, "battery").numbers.find((item) => item.label.key === "circuit.battery.hours")!.value.vars!.n as { n: number }).n;
  it("a new board has its cable in, and the test pulls it out: a 9 V block feeds an Uno for hours, not for years", async () => {
    const circuit = await coded(W({ u: uno, b: ["nine"], ...led }, nets), blink);
    const found = told(circuit, "battery");
    expect(found.verdict).toBe("pass");
    expect(keys(found.notes)).toContain("circuit.battery.plugOut");
    expect(hours(circuit)).toBeGreaterThan(4);
    expect(hours(circuit)).toBeLessThan(15);
  });
  it("with the cable left in, 9 V on VIN still wins on an Uno", async () => {
    const circuit = keep(await coded(W({ u: uno, b: ["nine"], ...led }, nets), blink));
    expect(told(circuit, "battery").verdict).toBe("pass");
    expect(hours(circuit)).toBeGreaterThan(4);
    expect(hours(circuit)).toBeLessThan(15);
  });
  it("with the cable left in and 6 V on VIN, the cable feeds the Uno: that is said, and no life is given", async () => {
    const circuit = keep(await coded(W({ u: uno, b: ["aa", { cells: "4" }], ...led }, nets), blink));
    const found = told(circuit, "battery");
    expect([found.verdict, found.headline.key]).toEqual(["unknown", "circuit.battery.usbFeeds"]);
    expect(told({ ...circuit, tests: { ...circuit.tests, battery: { hoursPerDay: 24 } } }, "battery").verdict).toBe("pass");
  });
  it("a board that only its cable feeds keeps it, with a note, and the battery is counted for what hangs on it", async () => {
    const circuit = await coded(W({ u: uno, b: ["aa", { cells: "4" }], q: ["nmos"], m: ["motor"], d: ["diode"], rg: R(220), rp: R(10000) }, ["b.plus m.1 d.k", "m.2 d.a q.d", "q.s b.minus u.gnd", "u.d9 rg.1", "rg.2 q.g rp.1", "rp.2 u.gnd2"]), blink);
    const found = told(circuit, "battery");
    expect(found.verdict).toBe("pass");
    expect(keys(found.notes)).toContain("circuit.battery.plugIn");
    expect(hours(circuit)).toBeLessThan(100);
  });
  it("a Pico on two cells at VSYS with the cable left in: the cable pushes current back into them, and that is said", async () => {
    const circuit = await coded(W({ u: pico, b: ["aa", { cells: "2" }] }, ["b.plus u.vsys", "b.minus u.gnd"]), "while True:\n    pass\n");
    expect(told(keep(circuit), "battery").headline.key).toBe("circuit.battery.usbCharges");
    expect(told(circuit, "battery").verdict).toBe("pass");
    expect(hours(circuit)).toBeLessThan(1000);
  });
});

describe("Z9-4: a knob is turned, and turning it has to change something", { timeout: 300_000 }, () => {
  const read = S("Serial.begin(9600);\npinMode(9, OUTPUT);", "int v = analogRead(A0); analogWrite(9, v / 4); Serial.println(v); delay(50);");
  const out = ["u.d9 r.1", "r.2 l.a", "l.k u.gnd2"];
  const knob = (nets: string[]) => coded(W({ u: uno, k: ["knob"], ...led }, [...nets, ...out]), read);
  it("wired right it passes with nothing said of the knob", async () => {
    const found = told(await knob(["k.1 u.5v", "k.wiper u.a0", "k.2 u.gnd"]));
    expect([found.verdict, [...found.fails, ...found.warns].filter((id) => /knob|noEffect/.test(id))]).toEqual(["pass", []]);
  });
  it.each([
    ["its wiper on 5 V", ["k.wiper u.5v", "k.1 u.a0", "k.2 u.gnd"]],
    ["its wiper on GND", ["k.1 u.5v", "k.wiper u.gnd", "k.2 u.a0"]],
    ["two legs only", ["k.1 u.5v", "k.wiper u.a0"]],
  ])("with %s the pin reads the same at every turn: that fails", async (_, nets) => {
    const found = told(await knob(nets));
    expect(found.verdict).toBe("fail");
    expect(found.fails).toContain("knobDead:k");
  });
  it("and wiring it as a divider is offered, and passes", async () => {
    const fixes = offered(await knob(["k.wiper u.5v", "k.1 u.a0", "k.2 u.gnd"]));
    expect(fixes.filter((fix) => fix.key === "knobWire").map((fix) => [fix.after.verdict, fix.after.fails])).toContainEqual(["pass", []]);
  });
  it("a knob that dims a light with no board changes what the light gets: it is not called dead", () => {
    const found = told(W({ b: ["aa", { cells: "3" }], k: ["knob"], ...led }, ["b.plus k.1", "k.wiper r.1", "r.2 l.a", "l.k b.minus"]));
    expect([...found.fails, ...found.warns].filter((id) => /^(knobDead|noEffect)/.test(id))).toEqual([]);
  });
});

describe("Z9-5 and E9-2: what a part stands for a moment, beside what it stands for good", { timeout: 300_000 }, () => {
  const pwm = (duty: number): [string, Set] => ["uno", { by: "hand", d9: "pwm", duty, hz: 500 }];
  it("a light with no resistor on a pin at 20 %: the pin gives over 70 mA in each pulse, and stands 40 mA", () => {
    const circuit = W({ u: pwm(20), l: ["led"] }, ["u.d9 l.a", "l.k u.gnd"]);
    for (const test of ["work", "burn"] as const) {
      const pin = told(circuit, test).findings.find((item) => item.id === "limit:u:pin")!;
      expect(pin, test).toMatchObject({ level: "fail", text: { key: "circuit.limit.pinPeak" } });
      expect((pin.text.vars!.now as { n: number }).n).toBeGreaterThan(0.06);
    }
    expect(offered(circuit).filter((fix) => fix.key === "addResistor").map((fix) => fix.after.verdict)).toContain("pass");
  });
  it("with its 220 Ω it passes", () => {
    expect(told(W({ u: pwm(20), ...led }, ["u.d9 r.1", "r.2 l.a", "l.k u.gnd"]), "burn").verdict).toBe("pass");
  });
  it("a 2N7000 that pulses a geared motor: about 0.59 A in each pulse, where its sheet allows 0.5 A pulsed and 0.2 A for good", () => {
    const circuit = W({ u: pwm(15), b: ["bench", { volts: 6, most: 3 }], m: ["gearmotor", { load: 60 }], q: ["nmos", { model: "2N7000" }], d: ["diode", { model: "1N4007" }], r: R(220) }, ["b.plus m.1 d.k", "m.2 d.a q.d", "u.d9 r.1", "r.2 q.g", "q.s b.minus u.gnd"]);
    const item = told(circuit, "burn").findings.find((one) => one.id === "limit:q:amps")!;
    expect(item).toMatchObject({ level: "fail", text: { key: "circuit.limit.peak" } });
    expect((item.text.vars!.max as { n: number }).n).toBe(0.5);
  });
  it("a 2N3904 that pulses 10 Ω on 5 V: far over its 0.2 A", () => {
    const circuit = W({ u: pwm(15), b: ["bench", { volts: 5, most: 3 }], x: R(10, "5"), q: ["npn", { model: "2N3904" }], r: R(220) }, ["b.plus x.1", "x.2 q.c", "u.d9 r.1", "r.2 q.b", "q.e b.minus u.gnd"]);
    expect(told(circuit, "burn").findings.find((one) => one.id === "limit:q:amps")).toMatchObject({ level: "fail", text: { key: "circuit.limit.peak" } });
  });
  it("where enough flows for wires and breadboard rows to matter, the page says that they are not rated", () => {
    const circuit = W({ b: ["bench", { volts: 12, most: 3 }], r: R(6, "50") }, ["b.plus r.1", "r.2 b.minus"]);
    expect(told(circuit, "burn").notes.map((note) => note.key)).toContain("circuit.note.wires");
    expect(told(W({ b: ["aa", { cells: "3" }], r: R(150), l: ["led"] }, ["b.plus r.1", "r.2 l.a", "l.k b.minus"]), "burn").notes.map((note) => note.key)).not.toContain("circuit.note.wires");
  });
});

describe("Z9-6: a supply set to exactly what a part stands does not break it", { timeout: 120_000 }, () => {
  const fed = (kind: string, pin: string, volts: number) => W({ u: hand(kind, { [pin]: "high" }), b: ["bench", { volts, most: 1 }], l: ["led"], rl: R(220) }, ["b.plus u.vin", "b.minus u.gnd", `u.${pin} rl.1`, "rl.2 l.a", "l.k u.gnd2"]);
  it.each([["esp32", "io2", 12, 12.3], ["uno", "d13", 20, 21]] as const)("%s: at its most it passes, over it it breaks", (kind, pin, most, over) => {
    for (const test of ["work", "burn"] as const) expect([test, told(fed(kind, pin, most), test).fails]).toEqual([test, []]);
    expect(told(fed(kind, pin, over), "burn").verdict).toBe("fail");
  });
});

describe("Z9-7: a button between 5 V and GND", { timeout: 300_000 }, () => {
  const code = S("pinMode(2, INPUT); pinMode(9, OUTPUT);", "digitalWrite(9, digitalRead(2) == HIGH ? HIGH : LOW);");
  const short = () => coded(W({ u: uno, ...led, k: ["button"] }, ["u.d9 r.1", "r.2 l.a", "l.k u.gnd", "u.d2 k.1 u.5v", "k.2 u.gnd2"]), code);
  it("is named as the short it is, with no word about a delay that the code does not have", async () => {
    const found = told(await short());
    expect([found.verdict, found.headline.key, found.fails[0]]).toEqual(["fail", "circuit.work.mistake", "shortBy:k"]);
    expect([...found.fails, ...found.warns].filter((id) => /^(floating|code\.slowLook)/.test(id))).toEqual([]);
  });
  it("the fix is a resistor that holds the pin, not a stronger button, and it passes", async () => {
    const fixes = offered(await short());
    expect(fixes.map((fix) => fix.key)).not.toContain("strongerSwitch");
    expect(fixes.filter((fix) => fix.key === "shortPull").map((fix) => [fix.after.verdict, fix.after.fails])).toContainEqual(["pass", []]);
  });
  it("the same button with a resistor to GND passes", async () => {
    const circuit = await coded(W({ u: uno, ...led, k: ["button"], p: R(10000) }, ["u.d9 r.1", "r.2 l.a", "l.k u.gnd", "u.d2 k.1 p.1", "k.2 u.5v", "p.2 u.gnd2"]), code);
    expect(told(circuit).verdict).toBe("pass");
  });
});

describe("Z9-8: code that puts the board to sleep", { timeout: 120_000 }, () => {
  const on = (code: string) => coded(W({ u: pico, b: ["aa", { cells: "2" }] }, ["b.plus u.vsys", "b.minus u.gnd"]), code);
  it("the battery test says that sleep is not counted, with what a real Pico takes asleep", async () => {
    const found = told(await on("import machine\nwhile True:\n    machine.lightsleep(1000)\n"), "battery");
    expect(found.findings.find((item) => item.id === "sleepNot:u")).toMatchObject({ level: "warn", text: { key: "circuit.battery.sleepNotPico" } });
  });
  it("and says nothing of it where the word only stands in a comment", async () => {
    const found = told(await on("import time\n# machine.lightsleep(1000) would save power\nwhile True:\n    time.sleep(1)\n"), "battery");
    expect(found.findings.map((item) => item.id).filter((id) => id.startsWith("sleepNot"))).toEqual([]);
  });
});

describe("Z9-9: what the report says of a module is what the run shows", { timeout: 600_000 }, () => {
  const eleven = { set: { type: "DHT11" } };
  const dht = (line: string) => /22\.0+ ?C\s+45\.0/.test(line);
  it("a temperature probe whose resistor goes to GND: named, and moving its far end to + passes", async () => {
    const circuit = await shown("wire1", "uno", { nets: (all) => { const pin = all.find((net) => net.includes("m.vcc"))!.find((ref) => ref.startsWith("r."))!; return moved(pin, "p.gnd")(all); } });
    const found = told(circuit);
    expect(found.fails).toContain("module.pullDown:m");
    expect(printed(circuit).at(-1)).not.toMatch(/^22\.0/);
    expect(offered(circuit).filter((fix) => fix.key === "pullOtherEnd").map((fix) => [fix.after.verdict, fix.after.fails])).toContainEqual(["pass", []]);
  });
  it.each([
    ["the type by its name", (text: string) => text],
    ["the type behind a #define, with the other name in a comment", (text: string) => text.replace("DHT sensor(2, DHT22);", "#define DHTTYPE DHT22   // DHT11 or DHT22\nDHT sensor(2, DHTTYPE);")],
    ["the other name in a text that is printed", (text: string) => text.replace("sensor.begin();", "sensor.begin(); Serial.println(\"DHT11 test\");")],
    ["the type as a number", (text: string) => text.replace("DHT sensor(2, DHT22);", "DHT sensor(2, 22);")],
  ])("a DHT11 read as a DHT22, %s: the report fails as the run does", async (_, code) => {
    const circuit = await shown("dht", "uno", { ...eleven, code });
    expect(circuit.parts.find((part) => part.id === "p")!.code).toContain("22");
    expect(told(circuit).fails).toContain("module.otherType:m");
    expect(dht(printed(circuit).at(-1) ?? "")).toBe(false);
  });
  it.each([
    ["by its name", (text: string) => text],
    ["as a number", (text: string) => text.replace("DHT sensor(2, DHT22);", "DHT sensor(2, 22);")],
    ["with DHT11 only in a comment", (text: string) => text.replace("DHT sensor(2, DHT22);", "DHT sensor(2, DHT22); // not a DHT11")],
  ])("a DHT22 read as a DHT22, %s: both are right", async (_, code) => {
    const circuit = await shown("dht", "uno", { code });
    expect(told(circuit).fails).toEqual([]);
    expect(dht(printed(circuit).at(-1) ?? "")).toBe(true);
  });
  it("the change that is offered for the wrong type passes", async () => {
    const circuit = await shown("dht", "uno", { ...eleven, code: (text) => text.replace("DHT sensor(2, DHT22);", "DHT sensor(2, 22);") });
    expect(offered(circuit).filter((fix) => fix.for.startsWith("module.otherType")).map((fix) => fix.after.verdict)).toContain("pass");
  });
  it("a clock chip wired where the code talks to a motion sensor at the same address: named", async () => {
    const other = demo("mpu6050", "uno", "x")!.parts.find((part) => part.id === "p")!.code!;
    const circuit = await shown("clock", "uno", { code: () => other });
    expect(told(circuit).fails).toContain("module.otherDriver:m");
  });
  it("two parts that answer at one address on one bus: named, with what to do about it", async () => {
    const clock = demo("clock", "uno", "x")!.parts.find((part) => part.id === "m")!;
    const circuit = await shown("mpu6050", "uno", { more: { k: [clock.kind, { ...clock.values, ...clock.options }] }, nets: (all) => all.map((net) => [...net, ...net.filter((ref) => ref.startsWith("m.")).map((ref) => `k.${ref.slice(2)}`).filter((ref) => /\.(vcc|gnd|sda|scl)$/.test(ref))]) });
    const found = told(circuit);
    expect(found.fails.some((id) => /^module\.sameAddress(Fixed)?:/.test(id))).toBe(true);
  });
});

describe("Z9-10: an analogue sensor fed less than it needs", { timeout: 300_000 }, () => {
  it.each(["gas", "ampSense"])("%s on the 3.3 V pin of an Uno is off: that fails, and moving its + to 5 V passes", async (kind) => {
    const right = await shown(kind, "uno");
    expect(told(right).fails).toEqual([]);
    const circuit = await shown(kind, "uno", { nets: moved("m.vcc", "p.3v3") });
    const found = told(circuit);
    expect(found.fails).toContain("module.dark:m");
    expect(offered(circuit).filter((fix) => fix.key === "moveWire").map((fix) => [fix.after.verdict, fix.after.fails])).toContainEqual(["pass", []]);
  });
});

describe("Z9-11: a light with a resistor of the wrong size by far", { timeout: 300_000 }, () => {
  const blink = S("pinMode(13, OUTPUT);", "digitalWrite(13, HIGH); delay(300); digitalWrite(13, LOW); delay(300);");
  const on = (ohms: number) => coded(W({ u: uno, l: ["led"], r: R(ohms) }, ["u.d13 r.1", "r.2 l.a", "l.k u.gnd"]), blink);
  it("22 kΩ: the resistor is named, and the value that works is offered and passes", async () => {
    const circuit = await on(22000);
    const item = told(circuit).findings.find((one) => one.id === "tooLittle:l")!;
    expect(item).toMatchObject({ level: "fail", text: { key: "circuit.why.ledBig" } });
    const fixes = offered(circuit).filter((fix) => fix.key === "ledResistor");
    expect(fixes.map((fix) => fix.after.verdict)).toContain("pass");
    expect(fixes[0].circuit.parts.find((part) => part.id === "r")!.values.ohms).toBe(220);
  });
  it("2.2 Ω: the resistor is named, and a usual value is offered first and passes", async () => {
    const circuit = await on(2.2);
    const item = told(circuit).findings.find((one) => one.id === "limit:l:amps")!;
    expect(item).toMatchObject({ level: "fail", text: { key: "circuit.limit.ledSmall" } });
    const fixes = offered(circuit).filter((fix) => fix.key === "biggerResistor");
    expect(fixes[0].after.verdict).toBe("pass");
    expect([150, 220, 330]).toContain(fixes[0].circuit.parts.find((part) => part.id === "r")!.values.ohms);
  });
  it("220 Ω passes", async () => {
    expect(told(await on(220)).verdict).toBe("pass");
  });
});

describe("Z9-12 to Z9-14, as far as they went", { timeout: 300_000 }, () => {
  it("a screen that needs 5 V on the 3.3 V pin of an Uno is told to get 3.3 V, not more", async () => {
    const found = told(await shown("lcd", "uno", { nets: moved("m.vcc", "p.3v3") }));
    const item = found.findings.find((one) => one.id === "module.dark:m")!;
    expect(item.level).toBe("fail");
    expect((item.text.vars!.now as { n: number }).n).toBeLessThan(3.5);
    expect(found.fails.filter((id) => id.includes("pinVolts"))).toEqual([]);
  });
  it("on the tab about burning, an Uno with one light names the light as what comes closest, not its own 5 V", async () => {
    const circuit = await coded(W({ u: uno, ...led }, ["u.d13 r.1", "r.2 l.a", "l.k u.gnd"]), S("pinMode(13, OUTPUT);", "digitalWrite(13, HIGH);"));
    const found = told(circuit, "burn");
    expect(found.verdict).toBe("pass");
    expect(found.headline.vars?.part).toEqual({ part: "l" });
  });
  it("colours sent to a strip in another order than it takes them: a warning", async () => {
    expect(told(await shown("strip", "uno")).warns.filter((id) => id.startsWith("module.colourOrder"))).toEqual([]);
    const circuit = await shown("strip", "uno", { code: (text) => { expect(text).toContain("NEO_GRB"); return text.replace("NEO_GRB", "NEO_RGB"); } });
    expect(told(circuit).warns).toContain("module.colourOrder:m");
  });
});

describe("Z18 to Z20: what was left of round 8", { timeout: 600_000 }, () => {
  const bought = async (id: string) => {
    const item = ELECTRIC_ITEMS.find((entry) => entry.id === id)!;
    const made = fromMotion(easyJob({ ...emptyDesign(id, "bought"), bought: fromItem(item) }));
    if ("why" in made) throw new Error(made.why);
    // A part gets a new name each time it is made: the same one here every time.
    const circuit = await coded(wireUp({ ...made, own: { ...made.own, id: id.slice(0, 6) } }, "x")!.circuit);
    const mover = circuit.parts.find((part) => part.values.against !== undefined)!;
    return { mover: mover.id, at: (load: number): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => (part.id === mover.id ? { ...part, values: { ...part.values, against: load } } : part)) }) };
  };
  it("Z18: a brushless motor that turns slowly under its load and burns is told that the load is too heavy, with a lighter one that passes", async () => {
    const { mover, at } = await bought("tmotor-f60-pro-iv-1750");
    // Its sheet gives what the controller takes from the battery: 15 % more flows in a wire, so 0.2 N·m is still within its limit (M11-5).
    expect(told(at(0.2)).verdict).toBe("pass");
    for (const load of [0.23, 0.26]) {
      const found = told(at(load));
      expect([load, found.verdict, found.fails[0]]).toEqual([load, "fail", `heavy:${mover}`]);
    }
    expect(offered(at(0.26)).filter((fix) => fix.key === "lighterTo").map((fix) => [fix.after.verdict, fix.after.fails])).toContainEqual(["pass", []]);
  });
  const drive = S("pinMode(9, OUTPUT); pinMode(10, OUTPUT);", "digitalWrite(9, HIGH); digitalWrite(10, LOW); delay(1000); digitalWrite(9, LOW); digitalWrite(10, HIGH); delay(1000);");
  const driver = (extra: string[]) => coded(W({ u: uno, b: ["bench", { volts: 9, most: 3 }], d: ["driver2"], m: ["motor"] }, ["b.plus d.vm", "b.minus d.gnd", "d.gnd u.gnd", "u.5v d.vcc", "d.vcc d.stby", "d.stby d.pwma", "u.d9 d.ain1", "u.d10 d.ain2", "d.ao1 m.1", "d.ao2 m.2", ...extra]), drive);
  it("Z19: an output of a motor driver joined to minus fails on both tabs as the mistake in the wiring it is", async () => {
    const circuit = await driver(["d.ao1 b.minus"]);
    for (const test of ["work", "burn"] as const) {
      const found = told(circuit, test);
      expect([test, found.verdict, found.headline.key, found.fails[0]]).toEqual([test, "fail", "circuit.work.mistake", "outShort:d.ao1"]);
    }
    expect(told(await driver([])).fails).toEqual([]);
  });
  it("Z19: taking that wire away is offered, and passes; so is the wire between two outputs", async () => {
    expect(offered(await driver(["d.ao1 b.minus"])).filter((fix) => fix.key === "cut").map((fix) => [fix.after.verdict, fix.after.fails])).toContainEqual(["pass", []]);
    expect(offered(await driver(["d.ao1 d.ao2"])).filter((fix) => fix.key === "cut").map((fix) => [fix.after.verdict, fix.after.fails])).toContainEqual(["pass", []]);
  });
  it("Z20: a small actuator that pushes 44 N with the rests worked out for less gets too hot, and a load it stays cool with is offered and passes", async () => {
    const { mover, at } = await bought("actuonix-pq12-63-12");
    const found = told(at(44));
    expect(found.fails).toContain(`limit:${mover}:heat`);
    const fixes = offered(at(44)).filter((fix) => /^lighter/.test(fix.key));
    expect(fixes.length).toBeGreaterThan(0);
    // Not one of them leaves it too hot.
    expect(fixes.map((fix) => [fix.key, fix.after.verdict, fix.after.fails])).toEqual(fixes.map((fix) => [fix.key, "pass", []]));
    expect(fixes.map((fix) => fix.key)).toContain("lighterRest");
  });
});

describe("the texts of round 9", () => {
  const KEYS = ["circuit.limit.fiveHot", "circuit.limit.regulator", "circuit.limit.peak", "circuit.limit.pinPeak", "circuit.limit.ledSmall", "circuit.fix.feedLess", "circuit.fix.knobWire", "circuit.fix.shortPull", "circuit.fix.pullOtherEnd", "circuit.fix.otherAddress", "circuit.fix.ledResistor", "circuit.fix.lighterRest",
    "circuit.battery.plugOut", "circuit.battery.plugIn", "circuit.battery.usbFeeds", "circuit.battery.usbCharges", "circuit.battery.shelf", "circuit.battery.sleepNot", "circuit.battery.sleepNotPico", "circuit.test.cable", "circuit.work.knobDead", "circuit.work.knobEnd", "circuit.note.wires",
    "circuit.check.shortBy", "circuit.check.outShort", "circuit.module.pullDown", "circuit.module.sameAddress", "circuit.module.sameAddressFixed", "circuit.module.otherDriver", "circuit.module.colourOrder", "circuit.why.ledBig", "circuit.why.heavy", "circuit.run.stuck"];
  it.each(KEYS)("%s is there in both languages, with the same blanks, and short in Spanish", (key) => {
    const [en, es] = [(circuitEn as Record<string, string>)[key], (circuitEs as Record<string, string>)[key]];
    const blanks = (text: string) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((found) => found[1]))].sort();
    expect(typeof en).toBe("string");
    expect(blanks(es)).toEqual(blanks(en));
    expect(es.length).toBeLessThanOrEqual(220);
  });
});
