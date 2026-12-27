import { describe, expect, it } from "vitest";
import { wire } from "./doc";
import { Sim } from "./engine";
import data from "./spice.data.json";

type Row = { name: string; parts: Parameters<typeof wire>[1]; nets: string[]; at: number; want: Record<string, number> };

/** Long enough for everything in the list to settle. */
const SETTLED = 1.5;
const reading = (sim: Sim, circuit: ReturnType<typeof wire>, key: string, pins: (id: string) => string[]) => {
  const [what, ref] = [key[0], key.slice(2)];
  const [part, pin] = ref.split(".");
  const state = sim.state(part)!;
  return (what === "v" ? state.volts : state.amps)[pins(part).indexOf(pin)];
};

describe("against ngspice", async () => {
  const { partDef } = await import("./catalog");
  it("covers at least 30 circuits", () => expect(data.length).toBeGreaterThanOrEqual(30));
  it.each(data as unknown as Row[])("$name", ({ name, parts, nets, at, want }) => {
    const circuit = wire(name, parts, nets);
    const sim = new Sim(circuit, at ? at / 500 : 0.02);
    sim.run(at || SETTLED);
    const pins = (id: string) => { const part = circuit.parts.find((item) => item.id === id)!; return partDef(part.kind)!.pins(part).map((item) => item.id); };
    for (const [key, value] of Object.entries(want)) {
      const got = reading(sim, circuit, key, pins);
      expect(Math.abs(got - value) / Math.abs(value), `${key}: ${got} instead of ${value}`).toBeLessThan(0.02);
    }
  });
});
