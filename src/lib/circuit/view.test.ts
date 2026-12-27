import { describe, expect, it } from "vitest";
import { wire } from "./doc";
import { Sim } from "./engine";
import { fixesFor } from "./fix";
import { starter, STARTERS } from "./starters";
import { runTest } from "./tests";
import { bandsOf, buildKey, readAmount, takeFix, testKey, wireFlows, wireTones, writeAmount } from "./view";

describe("what the page shows", () => {
  it("wires carry what the parts take, both ways round", () => {
    const circuit = starter("led", "x");
    circuit.parts.find((part) => part.id === "s")!.options.closed = "yes";
    const sim = new Sim(circuit);
    sim.run(0.1);
    const parts = Object.fromEntries(sim.ids.map((id) => [id, sim.state(id)!]));
    const amps = [...wireFlows(circuit, parts).values()].map((flow) => flow.amps);
    // The circuit is one ring, so every wire carries the same.
    for (const now of amps) expect(now).toBeCloseTo(parts.l.amps[0], 6);
    const loop = { ...circuit, wires: [...circuit.wires, { ...circuit.wires[0], id: "again" }] };
    expect(wireFlows(loop, parts).size).toBe(5);
  });
  it("knows a new circuit from a turned knob or a moved part", () => {
    const circuit = starter("night", "x");
    const change = (make: (part: typeof circuit.parts[number]) => object) => ({ ...circuit, parts: circuit.parts.map((part) => (part.id === "k" ? { ...part, ...make(part) } : part)) });
    expect(buildKey(change((part) => ({ values: { ...part.values, turn: 10 } })))).toBe(buildKey(circuit));
    expect(testKey(change((part) => ({ values: { ...part.values, turn: 10 } })))).not.toBe(testKey(circuit));
    expect(testKey(change(() => ({ at: [99, 9], name: "Me", turn: 90 })))).toBe(testKey(circuit));
    expect(buildKey(change((part) => ({ values: { ...part.values, ohms: 50 } })))).not.toBe(buildKey(circuit));
  });
  it("a fix keeps what was moved and named since", () => {
    const circuit = starter("broken", "x");
    const [fix] = fixesFor(circuit, "work", runTest(circuit, "work"));
    const moved = { ...circuit, name: "Mine", parts: circuit.parts.map((part) => (part.id === "l" ? { ...part, name: "Lamp", at: [70, 70] as [number, number] } : part)) };
    const next = takeFix(moved, fix.circuit);
    expect(next.name).toBe("Mine");
    expect(next.parts.find((part) => part.id === "l")).toMatchObject({ name: "Lamp", at: [70, 70] });
    expect(next.parts).toHaveLength(4);
    expect(runTest(next, "work").verdict).toBe("pass");
  });
  it("shows a fast pulse as its average", () => {
    const sim = new Sim(wire("x", { p: ["pico", { gp15: "pwm", duty: 25, hz: 5000 }], r: ["resistor", { ohms: 330 }], l: ["led"] }, ["p.gp15 r.1", "r.2 l.a", "l.k p.gnd"]));
    sim.run(0.02);
    sim.glance();
    const seen = [1, 2, 3, 4].map((k) => { sim.run(0.02 + k * 0.0503); return sim.glance().l.read.light; });
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(0.02 * seen[0]);
    const full = new Sim(wire("x", { p: ["pico", { gp15: "high" }], r: ["resistor", { ohms: 330 }], l: ["led"] }, ["p.gp15 r.1", "r.2 l.a", "l.k p.gnd"]));
    full.run(0.02);
    expect(seen[0] / full.glance().l.read.light).toBeCloseTo(0.25, 2);
  });
  it("colours plus and minus alike everywhere", () => {
    for (const id of STARTERS) expect(wireTones(starter(id, id)).size).toBe(starter(id, id).wires.length);
    expect([...wireTones(starter("led", "x")).values()]).toEqual(["plus", 0, 1, "minus"]);
  });
  it("reads and writes values as people do", () => {
    expect(["220", "4.7k", "4k7", "100 nF", "0,33", "10 kΩ", "1M", "5 V", "x", "-3", "", "1e9"].map((text) => readAmount(text))).toEqual([220, 4700, 4700, expect.closeTo(1e-7, 12), 0.33, 10000, 1e6, 5, undefined, undefined, undefined, undefined]);
    for (const value of [220, 4700, 1e-7, 0.35, 1e6, 0, 3.3]) expect(readAmount(writeAmount(value))).toBeCloseTo(value, 12);
  });
  it("rings of common resistors", () => {
    expect(bandsOf(220).slice(0, 3)).toEqual(["#c23b2e", "#c23b2e", "#7a4a22"]);
    expect(bandsOf(10000).slice(0, 3)).toEqual(["#7a4a22", "#1c1c1c", "#d9772b"]);
    expect(bandsOf(4.7).slice(0, 3)).toEqual(["#e2c231", "#8250a8", "#c9a441"]);
  });
});
