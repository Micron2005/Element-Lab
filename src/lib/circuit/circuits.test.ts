import { beforeAll, describe, expect, it } from "vitest";
import { langOf } from "../code/boards";
import { programs } from "../code/brains";
import { build } from "../code/testing";
import { check } from "../python/check";
import { CATALOG, partDef } from "./catalog";
import { checkWiring } from "./check";
import { cleanCircuit, cleanOwn, connect, fromFile, keepOwn, patch, removePart, toFile } from "./clean";
import { emptyCircuit, makePart, wire } from "./doc";
import { Sim } from "./engine";
import { fixesFor, standard } from "./fix";
import { roomOf, shapeOf } from "./layout";
import { makeCircuit, POWERS, startPlan, type Plan } from "./make";
import { OWN_SHAPE } from "./own";
import { starter, STARTERS } from "./starters";
import { runTest } from "./tests";
import type { Circuit, OwnPart, TestId } from "./types";

const ids = (circuit: Circuit, test: TestId = "work") => runTest(circuit, test).findings.filter((item) => item.level === "fail").map((item) => item.id);
/** A report that something is wrong must come with a fix that, once made, really passes. */
const repairs = (circuit: Circuit, test: TestId = "work") => {
  const before = runTest(circuit, test);
  expect(before.verdict).not.toBe("pass");
  const fixes = fixesFor(circuit, test, before);
  const done = fixes.find((fix) => runTest(fix.circuit, test).verdict === "pass");
  return { before, fixes, done };
};

describe("ready-made circuits", () => {
  beforeAll(async () => { for (const id of STARTERS) for (const part of starter(id, id).parts) if (part.code) {
    if (langOf(part.kind) === "python") programs.set(part.code, check(part.code).program!);
    else await build(part.code);
  } }, 30_000);
  it.each(STARTERS.filter((id) => id !== "broken"))("%s works, does not burn, and has no mistakes", { timeout: 20_000 }, (id) => {
    const circuit = starter(id, id);
    expect(checkWiring(circuit)).toEqual([]);
    expect(runTest(circuit, "work")).toMatchObject({ verdict: "pass" });
    expect(runTest(circuit, "burn")).toMatchObject({ verdict: "pass" });
  });
  it("one is made to fail, and can be fixed", () => {
    const { before, done } = repairs(starter("broken", "x"));
    expect(before.findings[0].id).toBe("broke:l:heat");
    expect(done).toBeDefined();
  });
  it("puts no part on top of another", () => {
    for (const id of STARTERS) {
      const circuit = starter(id, id);
      for (const a of circuit.parts) for (const b of circuit.parts) if (a.id < b.id) {
        const [[aw, ah], [bw, bh]] = [roomOf(circuit, a), roomOf(circuit, b)];
        expect(Math.abs(a.at[0] - b.at[0]) >= aw + bw - 1 || Math.abs(a.at[1] - b.at[1]) >= ah + bh - 1, `${id}: ${a.id} on ${b.id}`).toBe(true);
      }
    }
  });
});

describe("help me make it", () => {
  const plans: Partial<Plan>[] = [
    ...(["aa", "nine", "usb", "lithium"] as const).flatMap((power) => (["red", "blue"] as const).flatMap((colour) => [1, 6].map((count) => ({ goal: "light" as const, power, colour, count })))),
    ...POWERS.spin.flatMap((power) => (["motor", "gearmotor"] as const).map((motor) => ({ goal: "spin" as const, power, motor }))),
    ...POWERS.move.flatMap((power) => (["push", "angle", "both"] as const).map((move) => ({ goal: "move" as const, power, move }))),
    ...POWERS.sense.flatMap((power) => (["dark", "warm", "near", "magnet"] as const).flatMap((sense) => (["light", "sound", "spin"] as const).map((then) => ({ goal: "sense" as const, power, sense, then })))),
  ];
  it.each(plans.map((plan) => [JSON.stringify(plan), plan] as const))("%s", (_, plan) => {
    const { circuit, why } = makeCircuit({ ...startPlan(), ...plan }, "x");
    expect(why.length).toBeGreaterThan(1);
    for (const test of ["work", "burn"] as const) {
      const report = runTest(circuit, test);
      expect(report.findings.filter((item) => item.level === "fail" || item.level === "unknown").map((item) => item.id), test).toEqual([]);
      expect(report.verdict, test).toBe("pass");
    }
  });
});

describe("why it does not work", () => {
  const led = (nets: string[], more: Parameters<typeof wire>[1] = {}) => wire("x", { b: ["aa", { cells: "3" }], r: ["resistor", { ohms: 220 }], l: ["led"], ...more }, nets);
  it("a gap in the path", () => expect(ids(led(["b.plus r.1", "l.k b.minus", "r.2 l.a"].slice(0, 2)))).toContain("loose:l"));
  it("both ends on the same side", () => expect(ids(led(["b.plus r.1", "r.2 l.a", "l.k b.plus"]))).toContain("noPath:l"));
  it("an LED the wrong way round, turned by the fix", () => {
    const { before, done } = repairs(led(["b.plus r.1", "r.2 l.k", "l.a b.minus"]));
    expect(before.findings[0].id).toBe("backwards:l");
    expect(done?.id).toContain("swap");
  });
  it("a short", () => {
    const { before, done } = repairs(led(["b.plus r.1", "r.2 l.a", "l.k b.minus", "b.minus b.plus"]));
    expect(before.findings.map((item) => item.id)).toContain("short:b");
    expect(done?.id).toContain("cut");
  });
  it("no power", () => expect(runTest(led(["r.2 l.a"]), "work").verdict).toBe("fail"));
  it("two outputs against each other", () => expect(checkWiring(wire("x", { b: ["usb"], u: ["gate"], v: ["gate"] }, ["b.plus u.vcc v.vcc u.a u.b", "b.minus u.gnd v.gnd v.a v.b", "u.y v.y"])).map((item) => item.id)).toContain("fight:2"));
  it("a button that leaves an input floating", () => {
    const { before, done } = repairs(wire("x", { b: ["aa", { cells: "4" }], s: ["button"], q: ["nmos"], m: ["motor"], d: ["schottky"] }, ["b.plus s.1 m.1 d.k", "s.2 q.g", "m.2 d.a q.d", "q.s b.minus"]));
    expect(before.findings.map((item) => item.id)).toContain("floating:q.g");
    expect(done?.id).toContain("pullDown");
  });
  it("grounds that are not joined", () => {
    const { before, done } = repairs(wire("x", { p: ["pico", { gp15: "high" }], b: ["aa", { cells: "4" }], q: ["nmos"], m: ["motor"], d: ["schottky"], r: ["resistor", { ohms: 10000 }] }, ["b.plus m.1 d.k", "p.gp15 q.g r.1", "m.2 d.a q.d", "q.s r.2 b.minus"]));
    expect(before.findings.map((item) => item.id)).toContain("noGround:p:q");
    expect(done?.id).toContain("joinGround");
  });
  it("a coil with nowhere to put its kick", () => {
    const { before, done } = repairs(wire("x", { b: ["usb"], s: ["button"], r: ["resistor", { ohms: 1000 }], q: ["npn"], y: ["relay"], b2: ["nine"], r2: ["resistor", { ohms: 470 }], l: ["led"] }, ["b.plus s.1 y.c1", "s.2 r.1", "r.2 q.b", "q.c y.c2", "q.e b.minus", "b2.plus y.com", "y.no r2.1", "r2.2 l.a", "l.k b2.minus"]));
    expect(before.findings.map((item) => item.id)).toContain("noFlyback:y");
    // It is not only a rule: the transistor really breaks when the button is let go.
    expect(before.findings.map((item) => item.id)).toContain("broke:q:volts");
    expect(done?.id).toContain("addDiode");
  });
  it("a transistor that is not fully on", () => {
    const { before, done } = repairs(wire("x", { p: ["pico", { gp15: "high" }], b: ["aa", { cells: "4" }], q: ["nmos", { model: "IRFZ44N" }], m: ["motor"], d: ["schottky"], r: ["resistor", { ohms: 10000 }] }, ["b.plus m.1 d.k", "p.gp15 q.g r.1", "m.2 d.a q.d", "q.s r.2 p.gnd b.minus"]));
    expect(before.findings[0].id).toBe("gateLow:q");
    expect(done?.id).toContain("model");
  });
  it("a chip that is asleep", () => {
    const { before, done } = repairs(wire("x", { b: ["bench", { volts: 5, most: 3 }], c: ["cap"], u: ["driver2"], m: ["motor"] }, ["b.plus u.vm u.vcc u.ain1 u.pwma c.1", "b.minus u.gnd c.2 u.ain2", "u.ao1 m.1", "u.ao2 m.2"]));
    expect(before.findings.some((item) => item.id === "loose:u.stby" || item.id === "asleep:u")).toBe(true);
    expect(done).toBeDefined();
  });
  it("a regulator without enough to work with", () => {
    const { before, done } = repairs(wire("x", { b: ["aa", { cells: "3" }], u: ["reg5"], r: ["resistor", { ohms: 220 }], l: ["led"] }, ["b.plus u.in", "u.out r.1", "r.2 l.a", "u.gnd l.k b.minus"]));
    expect(before.findings.map((item) => item.id)).toContain("headroom:u");
    expect(done).toBeDefined();
  });
  it("a motor straight on a board's pin", () => {
    const report = runTest(wire("x", { p: ["pico", { gp15: "high" }], m: ["motor"] }, ["p.gp15 m.1", "m.2 p.gnd"]), "work");
    expect(report.verdict).toBe("fail");
    expect(report.findings.map((item) => item.id)).toContain("limit:p:pin");
  });
  it("5 V into a 3.3 V pin", () => {
    const report = runTest(wire("x", { p: ["pico"], b: ["bench", { volts: 5 }], r: ["resistor", { ohms: 100 }], l: ["led"], r2: ["resistor", { ohms: 330 }] }, ["b.plus r.1 r2.1", "r.2 p.gp2", "r2.2 l.a", "l.k b.minus p.gnd"]), "work");
    expect(report.findings.map((item) => item.id)).toContain("limit:p:pinVolts");
  });
  it("a coin cell asked for too much", () => {
    const { before, done } = repairs(wire("x", { b: ["coin"], m: ["motor"] }, ["b.plus m.1", "m.2 b.minus"]));
    expect(before.findings.map((item) => item.id).join()).toMatch(/limit:b:supply|tooHeavy:m/);
    expect(done).toBeDefined();
  });
  it("a board nobody has told what to do", () => {
    const { before, done } = repairs(wire("x", { p: ["uno"], r: ["resistor", { ohms: 220 }], l: ["led"] }, ["p.d9 r.1", "r.2 l.a", "l.k p.gnd"]));
    expect(before.findings[0].id).toBe("boardIdle:p");
    expect(done).toBeDefined();
  });
  it("a jammed motor", () => expect(ids(wire("x", { b: ["bench", { volts: 6, most: 3 }], m: ["motor", { jam: "yes" }] }, ["b.plus m.1", "m.2 b.minus"]))).toContain("jammed:m"));
  it("never claims a part it knows only limits of has worked", () => {
    const own = cleanOwn({ id: "abc", name: "Radio", behaviour: "none", pins: ["V", "G"] })!;
    const circuit = wire("x", { b: ["aa"], u: ["own:abc"] }, ["b.plus u.p1", "b.minus u.p2"], [own]);
    for (const test of ["work", "burn"] as const) expect(runTest(circuit, test)).toMatchObject({ verdict: "unknown", blame: "limit" });
  });
});

describe("batteries", () => {
  it("lasts as long as its charge allows", () => {
    // 100 Ω on four cells is about 50 mA: 2.45 Ah at that rate gives roughly 50 hours.
    const report = runTest(wire("x", { b: ["aa", { cells: "4" }], r: ["resistor", { ohms: 100, watts: "1" }] }, ["b.plus r.1", "r.2 b.minus"]), "battery");
    const hours = (report.headline.vars!.hours as { n: number }).n;
    expect(hours).toBeGreaterThan(45);
    expect(hours).toBeLessThan(75);
  });
  it("starts from the charge the battery has, not from a full one", () => {
    const hours = (charge: number) => (runTest(wire("x", { b: ["aa", { cells: "4", charge }], r: ["resistor", { ohms: 100, watts: "1" }] }, ["b.plus r.1", "r.2 b.minus"]), "battery").headline.vars!.hours as { n: number }).n;
    const full = hours(100);
    expect(hours(50) / full).toBeGreaterThan(0.4);
    expect(hours(50) / full).toBeLessThan(0.65);
    expect(hours(5) / full).toBeLessThan(0.1);
  });
  it("goes by the emptiest of two in a row", () => {
    const hours = (a: number, b: number) => (runTest(wire("x", { a: ["aa", { charge: a }], b: ["aa", { charge: b }], r: ["resistor", { ohms: 100, watts: "1" }] }, ["a.plus r.1", "r.2 b.minus", "b.plus a.minus"]), "battery").headline.vars!.hours as { n: number }).n;
    expect(hours(100, 20)).toBeLessThan(0.35 * hours(100, 100));
    expect(hours(20, 100) / hours(100, 20)).toBeCloseTo(1, 1);
  });
  it("says a flat battery is too weak, not that the circuit is wrong", () => {
    const led = (charge: number) => runTest(wire("x", { b: ["aa", { charge }], r: ["resistor", { ohms: 220 }], l: ["led"] }, ["b.plus r.1", "r.2 l.a", "l.k b.minus"]), "battery");
    expect(led(100).verdict).toBe("pass");
    expect(led(0)).toMatchObject({ verdict: "fail", headline: { key: expect.stringContaining("battery.never") } });
  });
  it("counts what is drawn while it is off", () => expect(runTest(wire("x", { b: ["aa", { cells: "4" }], r: ["resistor", { ohms: 1000 }], s: ["switch"], r2: ["resistor", { ohms: 330 }], l: ["led"] }, ["b.plus r.1 s.1", "s.2 r2.1", "r2.2 l.a", "l.k r.2 b.minus"]), "battery").findings.map((item) => item.id)).toContain("leak:b"));
});

describe("every part", () => {
  it.each(CATALOG.map((def) => [def.kind, def] as const))("%s runs joined, loose and backwards without upsetting the app", (kind, def) => {
    const part = makePart(kind, [], { id: "x" });
    const pins = def.pins(part);
    const spots = shapeOf(def, part).pins;
    expect(Object.keys(spots).sort()).toEqual(pins.map((pin) => pin.id).sort());
    expect(new Set(Object.values(spots).map((spot) => `${spot.x},${spot.y}`)).size).toBe(pins.length);
    for (const volts of [5, 12, 60]) for (const order of [pins, [...pins].reverse()]) {
      const circuit: Circuit = { ...emptyCircuit("x"), parts: [part, makePart("bench", [], { id: "b", values: { volts, most: 2 } })], wires: order.map((pin, k) => ({ id: `w${k}`, a: `x.${pin.id}`, b: k % 2 ? "b.minus" : "b.plus" })) };
      const sim = new Sim(circuit);
      expect(sim.run(0.3, 40000), `${volts} V`).toBe(true);
      for (const v of sim.state("x")!.volts) expect(Number.isFinite(v)).toBe(true);
    }
    expect(new Sim({ ...emptyCircuit("x"), parts: [part] }).run(0.1, 20000)).toBe(true);
  });
  it("keeps energy: nothing gives out more than it takes in", () => {
    for (const [kind, set, vin] of [["reg5", {}, 9], ["reg33", {}, 5], ["buck", { volts: 5 }, 12], ["boost", { volts: 12 }, 5]] as const) {
      const sim = new Sim(wire("x", { b: ["bench", { volts: vin, most: 5 }], u: [kind, set], r: ["resistor", { ohms: 40, watts: "5" }] }, ["b.plus u.in", "u.out r.1", "u.gnd r.2 b.minus"]));
      sim.run(0.5);
      const { volts, amps } = sim.state("u")!;
      const [into, out] = [(volts[0] - volts[1]) * amps[0], (volts[2] - volts[1]) * -amps[2]];
      expect(out, kind).toBeGreaterThan(0.05);
      expect(out / into, kind).toBeLessThan(0.97);
    }
  });
});

describe("known answers", () => {
  it("a 555 blinks at the speed in its data sheet", () => {
    const sim = new Sim(wire("x", { b: ["bench", { volts: 9, most: 1 }], u: ["timer"], a: ["resistor", { ohms: 10000 }], c: ["resistor", { ohms: 68000 }], d: ["cap", { farads: 1e-6 }] }, ["b.plus u.vcc u.reset a.1", "a.2 u.dis c.1", "c.2 u.thr u.trig d.1", "d.2 u.gnd b.minus"]), 0.001);
    const rises: number[] = [];
    let was = 0;
    while (sim.t < 1) { sim.run(sim.t + 0.0005); const high = sim.state("u")!.read.high; if (high > was) rises.push(sim.t); was = high; }
    const period = (rises[rises.length - 1] - rises[2]) / (rises.length - 3);
    expect(period / (0.693 * (10000 + 2 * 68000) * 1e-6)).toBeCloseTo(1, 1);
  });
  it("the driver's limit follows its maker's formula", () => {
    const sim = new Sim(wire("x", { b: ["bench", { volts: 9, most: 5 }], u: ["driverLimit"], r: ["resistor", { ohms: 128000 }], m: ["gearmotor", { jam: "yes" }] }, ["b.plus u.vm u.in1", "b.minus u.gnd u.in2 r.2", "u.ilim r.1", "u.out1 m.1", "u.out2 m.2"]));
    sim.run(0.5);
    expect(Math.abs(sim.state("m")!.amps[0])).toBeCloseTo(0.5, 2);
  });
  it("a motor's speed falls in a straight line with its load", () => {
    const speed = (load: number) => { const sim = new Sim(wire("x", { b: ["bench", { volts: 6, most: 5 }], m: ["motor", { load }] }, ["b.plus m.1", "m.2 b.minus"])); sim.run(1.5); return sim.state("m")!.read.rpm; };
    expect(speed(0)).toBeCloseTo(11500, -2);
    expect(speed(40) / speed(0)).toBeCloseTo(1 - 0.4 / (1 - 0.07 / 0.8), 1);
  });
  it("half the pulses give a servo its middle", () => {
    const sim = new Sim(wire("x", { p: ["uno", { d9: "servo", angle: 90 }], b: ["bench", { volts: 5, most: 2 }], s: ["servo"] }, ["b.plus s.plus", "b.minus s.minus p.gnd", "p.d9 s.signal"]));
    sim.run(0.5);
    expect(sim.state("s")!.read.angle).toBeCloseTo(90, 0);
  });
  it("picks the next resistor up that shops sell", () => expect([213, 220, 221, 0.95, 8300].map(standard)).toEqual([220, 220, 270, 1, 10000]));
});

describe("parts of one's own", () => {
  const own = (behaviour: OwnPart["behaviour"], numbers: Record<string, number> = {}): OwnPart => cleanOwn({ id: "mine", name: "Mine", behaviour, pins: OWN_SHAPE[behaviour].roles.map((_, k) => `P${k + 1}`), numbers })!;
  it("a driver turns a motor", () => expect(runTest(wire("x", { b: ["bench", { volts: 5, most: 3 }], u: ["own:mine"], m: ["motor"], c: ["cap"] }, ["b.plus u.p1 u.p3 c.1", "b.minus u.p2 u.p4 c.2", "u.p5 m.1", "u.p6 m.2"], [own("driver", { maxAmps: 2 })]), "work").verdict).toBe("pass"));
  it("a regulator holds its voltage", () => {
    const sim = new Sim(wire("x", { b: ["bench", { volts: 5 }], u: ["own:mine"], r: ["resistor", { ohms: 100 }] }, ["b.plus u.p1", "b.minus u.p2 r.2", "u.p3 r.1"], [own("regulator")]));
    sim.run(0.1);
    expect(sim.state("r")!.volts[0]).toBeCloseTo(3.3, 1);
  });
  it("too many volts break it", () => expect(ids(wire("x", { b: ["bench", { volts: 12 }], u: ["own:mine"] }, ["b.plus u.p1", "b.minus u.p2"], [own("none", { maxVolts: 6 })]))).toContain("broke:u:volts"));
  it("losing a pin loses its wires", () => {
    const circuit = wire("x", { b: ["aa"], u: ["own:mine"] }, ["b.plus u.p1", "b.minus u.p2"], [{ ...own("none"), pins: ["A", "B", "C"] }]);
    const more = connect(circuit, "u.p3", "b.plus");
    expect(more.wires).toHaveLength(3);
    expect(keepOwn(more, { ...own("none"), pins: ["A", "B"] }).wires).toHaveLength(2);
  });
});

describe("files and links", () => {
  it("come back as they were", () => { for (const id of STARTERS) { const circuit = starter(id, id); expect(fromFile(toFile(circuit))).toEqual(circuit); } });
  it("survive nonsense", () => {
    for (const raw of [null, 1, "x", [], {}, { v: 1 }, { v: 1, parts: [{ id: "constructor", kind: "led" }] }, { v: 1, parts: [{ id: "a", kind: "nothing" }] }]) expect(cleanCircuit(raw)).toBeNull();
    const odd = cleanCircuit({ v: 1, name: 7, parts: [{ id: "a", kind: "resistor", values: { ohms: -1e99 }, options: { watts: "__proto__" }, at: [Infinity, "x"], turn: 45 }, { id: "a", kind: "led" }, { id: "b", kind: "led" }], wires: [{ id: "w", a: "a.1", b: "b.a" }, { id: "w", a: "b.a", b: "a.1" }, { a: "a.9", b: "b.a" }, { a: "a.1", b: "a.1" }], own: [{ id: "x", sheet: "javascript:alert(1)", pins: "no" }], tests: 3 })!;
    expect(odd.parts).toHaveLength(2);
    expect(odd.parts[0]).toMatchObject({ values: { ohms: 0.1 }, options: { watts: "0.25" }, at: [0, 0], turn: 0 });
    expect(odd.wires).toHaveLength(1);
    expect(odd.own[0]).toMatchObject({ sheet: "", pins: ["1", "2"] });
  });
  it("removing a part takes its wires", () => expect(removePart(starter("led", "x"), "r").wires.some((item) => item.a.startsWith("r.") || item.b.startsWith("r."))).toBe(false));
  it("a gate changed to NOT loses its second input's wire", () => {
    const circuit = wire("x", { b: ["usb"], u: ["gate"] }, ["b.plus u.vcc u.a u.b", "b.minus u.gnd"]);
    const next = patch(circuit, "u", (part) => ({ ...part, options: { gate: "NOT" } }));
    expect(next.wires.some((item) => item.a === "u.b" || item.b === "u.b")).toBe(false);
  });
  it("every part has a data sheet or needs none", () => { for (const def of CATALOG) if (["drive", "chip", "board"].includes(def.group) && def.kind !== "boost") expect(partDef(def.kind)!.sheet?.url, def.kind).toMatch(/^https:\/\//); });
});
