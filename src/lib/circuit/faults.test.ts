import { describe, expect, it } from "vitest";
import { drawCoils, closest, lapsThatFit } from "../board/coil";
import { wire } from "./doc";
import { Sim } from "./engine";
import { findFixes, fixesFor } from "./fix";
import { runTest } from "./tests";
import type { Circuit, TestId } from "./types";

type Set = Record<string, number | string>;
type Parts = Record<string, [string, Set?]>;
const make = (parts: Parts, nets: string[]): Circuit => wire("x", parts, nets);
const R = (ohms: number): [string, Set] => ["resistor", { ohms }];
const C = (farads: number): [string, Set] => ["cap", { farads, type: "can", rated: 50 }];
const bad = (circuit: Circuit, test: TestId = "work") => runTest(circuit, test).findings.filter((item) => item.level === "fail").map((item) => item.id);
const warned = (circuit: Circuit) => runTest(circuit, "work").findings.filter((item) => item.level === "warn").map((item) => item.id);
const works = (circuit: Circuit) => runTest(circuit, "work").verdict;
/** The fixes that are offered, by name, and whether each does what it says. */
const offered = (circuit: Circuit) => fixesFor(circuit, "work", runTest(circuit, "work")).map((fix) => [fix.text.key.replace("circuit.fix.", ""), works(fix.circuit)]);

describe("regulators", { timeout: 60_000 }, () => {
  const one = (kind: string, into: number, out: number) => make({ b: ["nine"], s: ["switch"], u: [kind], c1: C(into), c2: C(out), r: R(220), l: ["led"] }, ["b.plus s.1", "s.2 u.in c1.1", "u.out c2.1 r.1", "r.2 l.a", "l.k b.minus u.gnd c1.2 c2.2"]);
  it.each([["reg5", 1e-5, 1e-5], ["reg5", 3.3e-7, 1e-7], ["reg5", 1e-4, 1e-4], ["reg33", 1e-5, 1e-5]])("%s with the capacitors of its data sheet, %d F and %d F", (kind, into, out) => {
    for (const test of ["work", "burn", "battery"] as const) expect(runTest(one(kind, into, out), test).verdict).toBe("pass");
  });
  it("one after another", () => {
    const circuit = make({ b: ["nine"], s: ["switch"], u: ["reg5"], v: ["reg33"], c1: C(1e-5), c2: C(1e-5), c3: C(1e-5), r: R(220), l: ["led"] }, ["b.plus s.1", "s.2 u.in c1.1", "u.out c2.1 v.in", "v.out c3.1 r.1", "r.2 l.a", "l.k b.minus u.gnd v.gnd c1.2 c2.2 c3.2"]);
    expect(works(circuit)).toBe("pass");
    expect(runTest(circuit, "burn").verdict).toBe("pass");
  });
  it("gives nearly all that goes in when its minus is loose, and says that is why", () => {
    const circuit = make({ b: ["nine"], u: ["reg5"], c1: C(1e-5), c2: C(1e-5), r: R(220), l: ["led"] }, ["b.plus u.in c1.1", "u.out c2.1 r.1", "r.2 l.a", "l.k b.minus c1.2 c2.2"]);
    expect(bad(circuit)[0]).toBe("loose:u.gnd");
    expect(bad(circuit, "burn")[0]).toBe("loose:u.gnd");
    expect(offered(circuit)[0]).toEqual(["joinPin", "pass"]);
  });
  it("the wrong way round behind a diode", () => {
    const circuit = make({ b: ["nine"], d: ["schottky"], u: ["reg5"], c1: C(1e-5), c2: C(1e-5), r: R(220), l: ["led"] }, ["b.plus d.a", "d.k u.out c1.1", "u.in c2.1 r.1", "r.2 l.a", "l.k b.minus u.gnd c1.2 c2.2"]);
    expect(bad(circuit)[0]).toBe("regTurned:u");
  });
});

describe("a converter made of a coil and a transistor", { timeout: 60_000 }, () => {
  const boost = (load: number, model = "IRLZ44N", rated = 100) => make({ u: ["pico", { gp15: "pwm", hz: 20000, duty: 50 }], b: ["bench", { volts: 5, most: 5 }], L: ["coil", { henry: 1e-4, ohms: 0.1, most: 3 }], q: ["nmos", { model }], rg: R(10), d: ["schottky"], c: ["cap", { farads: 1e-5, rated, type: "can" }], rl: ["resistor", { ohms: load, watts: "5" }] },
    ["b.plus L.1", "L.2 q.d d.a", "d.k c.1 rl.1", "u.gp15 rg.1", "rg.2 q.g", "q.s c.2 rl.2 u.gnd b.minus"]);
  // From ngspice, for the same circuit.
  it.each([[20, 9.22], [100, 14.74], [1000, 39.1]])("raises the voltage as much as it should, with %d Ω", (load, volts) => {
    const sim = new Sim(boost(load));
    sim.run(load > 500 ? 0.06 : 0.03, 3e6);
    expect(Math.abs(sim.state("c")!.read.volts / volts - 1)).toBeLessThan(0.06);
  });
  it("kills parts that can take less than that", () => {
    expect(bad(boost(1000, "AO3400A", 25)).some((id) => id.startsWith("broke:"))).toBe(true);
  });
});

describe("parts the wrong way round", { timeout: 60_000 }, () => {
  const npn = (c: string, e: string) => make({ b: ["aa", { cells: "3" }], s: ["button"], rb: R(1000), rp: R(10000), q: ["npn"], r: R(220), l: ["led"] }, ["b.plus r.1 s.1", "r.2 l.a", `l.k q.${c}`, "s.2 rb.1", "rb.2 q.b rp.1", `rp.2 q.${e} b.minus`]);
  it("a transistor with collector and emitter swapped does not let current through by itself", () => {
    expect(works(npn("c", "e"))).toBe("pass");
    const turned = npn("e", "c");
    const sim = new Sim(turned);
    sim.run(0.2);
    expect(Math.abs(sim.state("l")!.amps[0])).toBeLessThan(1e-6);
    expect(bad(turned)[0]).toBe("endsTurned:q");
    expect(offered(turned)[0]).toEqual(["ends", "pass"]);
  });
  const starter = (a: string, k: string, via: "none" | "fuse" | "switch") => make({ b: ["aa", { cells: "4" }], ...(via === "fuse" ? { p: ["polyfuse", { rated: 2 }] } : via === "switch" ? { p: ["switch", { closed: "yes" }] } : {}), s: ["button"], rb: R(100), rp: R(10000), q: ["nmos", { model: "IRLZ44N" }], m: ["motor", { load: 5 }], d: ["schottky"] } as Parts,
    [via === "none" ? `b.plus s.1 m.1 d.${k}` : "b.plus p.1", ...(via === "none" ? [] : [`p.2 s.1 m.1 d.${k}`]), "s.2 rb.1", "rb.2 q.g rp.1", `m.2 d.${a} q.d`, "q.s rp.2 b.minus"]);
  it.each(["none", "fuse", "switch"] as const)("the diode across a motor, with this before it: %s", (via) => {
    expect(bad(starter("a", "k", via))).toEqual([]);
    expect(bad(starter("k", "a", via))[0]).toBe("diodeTurned:d");
    expect(offered(starter("k", "a", via))[0]).toEqual(["swap", "pass"]);
  });
  it("a MOSFET that something with a pull-up switches", () => {
    const light = (d: string, s: string) => make({ b: ["usb"], a: ["ldr"], r1: R(10000), k: ["knob", { ohms: 10000, turn: 50 }], u: ["compare"], cu: ["cap"], rp: R(10000), q: ["nmos", { model: "2N7000" }], r: R(330), l: ["led"] },
      ["b.plus r1.1 k.1 u.vp cu.1 rp.1 r.1", "r1.2 a.1 u.p", "k.wiper u.n", "u.out rp.2 q.g", "r.2 l.a", `l.k q.${d}`, `q.${s} a.2 k.2 u.vn cu.2 b.minus`]);
    expect(bad(light("d", "s"))).toEqual([]);
    expect(bad(light("s", "d"))[0]).toBe("fetTurned:q");
  });
  it("a whole battery", () => {
    const relay = make({ b: ["aa", { cells: "4" }], u: ["compare"], cu: ["cap"], r1: R(10000), r2: R(10000), r3: R(22000), r4: R(10000), rp: R(1000), l: ["led"] },
      ["b.minus r1.1 r3.1 u.vp cu.1 rp.1", "r1.2 r2.1 u.p", "r3.2 r4.1 u.n", "u.out rp.2 l.a", "l.k r2.2 r4.2 u.vn cu.2 b.plus"]);
    expect(offered(relay).some(([key, verdict]) => key === "swapSupply" && verdict === "pass")).toBe(true);
  });
});

describe("a board and a battery without a shared minus", { timeout: 60_000 }, () => {
  it.each([["nmos", ["g", "d", "s"], { model: "IRLZ44N" }], ["npn", ["b", "c", "e"], {}]] as const)("is seen past the resistor that holds an %s off", (kind, [g, d, s], options) => {
    const parts: Parts = { u: ["pico", { gp15: "high" }], b: ["aa", { cells: "4" }], m: ["motor", { load: 2 }], d: ["schottky"], q: [kind, options], r: R(470), rp: R(10000) };
    const nets = ["b.plus m.1 d.k", `m.2 d.a q.${d}`, `q.${s} rp.2 b.minus`, "u.gp15 r.1", `r.2 q.${g} rp.1`];
    expect(bad(make(parts, nets))[0]).toBe("noGround:u:q");
    expect(offered(make(parts, nets))[0][0]).toBe("joinGround");
    expect(bad(make(parts, [...nets, "u.gnd b.minus"]))).not.toContain("noGround:u:q");
  });
});

describe("suggestions that keep the point of the circuit", { timeout: 60_000 }, () => {
  it("a wire missing at a base goes back to the button, not to plus", () => {
    const circuit = make({ b: ["aa", { cells: "4" }], s: ["button"], rb: R(1000), rp: R(10000), q: ["npn"], r: R(330), l: ["led"] }, ["b.plus r.1 s.1", "r.2 l.a", "l.k q.c", "s.2 rb.1", "rb.2 rp.1", "rp.2 q.e b.minus"]);
    const fixes = fixesFor(circuit, "work", runTest(circuit, "work"));
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) expect(warned(fix.circuit)).not.toContain("noEffect:s");
    expect(fixes[0].text.key).toBe("circuit.fix.joinPin");
  });
  it("two wires that changed places", () => {
    const circuit = make({ b: ["usb"], a: ["gate", { gate: "AND" }], c: ["cap"], s1: ["button"], s2: ["button"], r1: R(10000), r2: R(10000), r: R(330), l: ["led"] },
      ["b.plus a.vcc c.1 s1.1 s2.1", "s1.2 r1.1 a.y", "s2.2 r2.1 a.b", "a.a r.1", "r.2 l.a", "l.k r1.2 r2.2 c.2 a.gnd b.minus"]);
    expect(offered(circuit)).toEqual([["swapPins", "pass"]]);
  });
  it("an output that can only pull down gets a resistor", () => {
    const circuit = make({ b: ["usb"], u: ["compare"], cu: ["cap"], a: ["ldr"], r1: R(10000), r2: R(10000), r3: R(10000), rb: R(1000), q: ["npn"], r: R(330), l: ["led"] },
      ["b.plus r1.1 r2.1 u.vp cu.1 r.1", "r1.2 a.1 u.p", "r2.2 r3.1 u.n", "u.out rb.1", "rb.2 q.b", "r.2 l.a", "l.k q.c", "q.e a.2 r3.2 u.vn cu.2 b.minus"]);
    expect(offered(circuit)[0]).toEqual(["pullUpWith", "pass"]);
  });
  it("RESET of a 555 is held up, not down", () => {
    const circuit = make({ b: ["nine"], u: ["timer"], ra: R(10000), rb: R(47000), c: C(1e-5), cu: ["cap"], r: R(470), l: ["led"] }, ["b.plus u.vcc ra.1 cu.1", "ra.2 rb.1 u.dis", "rb.2 c.1 u.trig u.thr", "u.out r.1", "r.2 l.a", "l.k c.2 cu.2 u.gnd b.minus"]);
    const keys = findFixes(circuit, "work", runTest(circuit, "work")).fixes.map((fix) => fix.text.key);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys).not.toContain("circuit.fix.pullDown");
  });
  it("two motors that each have one wire on either output of a driver", () => {
    const circuit = (m2: string, n1: string) => make({ b: ["aa", { cells: "4" }], u: ["driver2"], c: C(1e-4), c2: ["cap"], v: ["reg33"], ci: C(1e-6), s1: ["switch"], s2: ["switch"], m: ["motor", { load: 2 }], n: ["motor", { load: 2 }] },
      ["b.plus u.vm c.1 v.in ci.1", "v.out u.vcc c2.1 u.pwma u.pwmb u.stby s1.1 s2.1", "s1.2 u.ain1", "s2.2 u.bin1", `u.ao1 m.1`, `u.bo1 ${m2}`, `u.ao2 ${n1}`, "u.bo2 n.2", "u.gnd u.ain2 u.bin2 c.2 c2.2 ci.2 v.gnd b.minus"]);
    expect(bad(circuit("m.2", "n.1"))[0]).toBe("coilSplit:m");
    expect(offered(circuit("m.2", "n.1"))[0]).toEqual(["swapPins", "pass"]);
    expect(works(circuit("n.1", "m.2"))).toBe("pass");
  });
});

describe("what the tests look at", { timeout: 60_000 }, () => {
  it("a lock that opens only with the right three of six buttons", () => {
    const wrong = ["d", "e", "f"];
    const circuit = make({ b: ["aa", { cells: "4" }], a: ["button"], c: ["button"], g: ["button"], ...Object.fromEntries(wrong.map((id) => [id, ["button"]])), r0: R(1000), rp: R(10000), q: ["npn"], r: R(330), l: ["led"] } as Parts,
      ["b.plus a.1 r.1", "a.2 c.1", "c.2 g.1", "g.2 r0.1", `r0.2 q.b rp.1 ${wrong.map((id) => `${id}.1`).join(" ")}`, "r.2 l.a", "l.k q.c", `q.e rp.2 b.minus ${wrong.map((id) => `${id}.2`).join(" ")}`]);
    expect(works(circuit)).toBe("pass");
  });
  it("a sensor that changes nothing", () => {
    const circuit = (wiper: string) => make({ b: ["usb"], a: ["ldr"], r1: R(10000), r2: R(10000), r3: R(10000), u: ["compare"], cu: ["cap"], rp: R(10000), q: ["nmos", { model: "2N7000" }], r: R(330), l: ["led"] },
      ["b.plus r1.1 u.vp cu.1 rp.1 r.1", "r1.2 a.1 u.p", ...(wiper === "loose" ? ["r3.1 r2.1 u.n"] : ["b.plus r2.1", "r2.2 r3.1 u.n"]), "u.out rp.2 q.g", "r.2 l.a", "l.k q.d", `q.s a.2 r3.2 ${wiper === "loose" ? "r2.2" : ""} u.vn cu.2 b.minus`]);
    expect(warned(circuit("right"))).toEqual([]);
    expect(warned(circuit("loose"))).toContain("noEffect:a");
  });
  it.each([[1000, 6800, 1e-7], [1000, 3300, 1e-7]])("a 555 that swings a thousand times a second, %d and %d Ω", (one, two, farads) => {
    const circuit = make({ b: ["nine"], u: ["timer"], ra: R(one), rb: R(two), c: ["cap", { farads }], cu: ["cap"], r: R(470), l: ["led"] }, ["b.plus u.vcc u.reset ra.1 cu.1", "ra.2 rb.1 u.dis", "rb.2 c.1 u.trig u.thr", "u.out r.1", "r.2 l.a", "l.k c.2 cu.2 u.gnd b.minus"]);
    for (const test of ["work", "burn", "battery"] as const) expect(runTest(circuit, test).verdict).toBe("pass");
  });
});

it("thin tracks with wide gaps fit on any number of layers", () => {
  for (const layers of [2, 4, 6] as const) for (const track of [0.1, 0.127]) for (const space of [0.3, 0.4]) {
    const spec = { out: 90, hole: 34, count: 9, poles: 6, layers, track, space, copper: 35, thick: 1, turns: 400 };
    expect(lapsThatFit(spec)).toBeGreaterThan(10);
    const drawn = drawCoils({ ...spec, turns: 5 })!;
    expect(closest(drawn, space * 1.1)).toBeGreaterThan(space - 0.005);
  }
}, 60_000);
