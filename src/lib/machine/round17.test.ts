import { describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS } from "../bench/conditions";
import type { SavedMix } from "../build/types";
import { ENGINE, emptyDesign } from "../motion/doc";
import { tryEngine } from "../motion/tryEngine";
import { better } from "./better";
import { bites } from "./flow";
import { emptyMachine } from "./doc";
import { runMachine } from "./run";
import type { Flow, Machine } from "./types";

const saved = (parts: Record<string, number>): SavedMix => ({ id: "m", name: "My mix", use: "fluid", experiment: { parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS } }, custom: [] }) as unknown as SavedMix;
const LYE = { "sodium-hydroxide": 20, water: 80 };
const line = (flow: Partial<Flow>): Machine => { const machine = emptyMachine("t", "flows"); return { ...machine, flow: { ...machine.flow, ...flow } }; };
const of = (parts: Record<string, number>, flow: Partial<Flow>) => line({ fluid: "mix", mix: saved(parts), ...flow });
const keys = (machine: Machine, test: "job" | "jam" | "most" = "job") => { const answer = runMachine(machine, test); return { verdict: answer.verdict, headline: answer.headline.key, notes: answer.notes.map((item) => item.key) }; };

describe("Z17-1: a liquid that eats its tank", () => {
  const tank = { source: "tank" as const, bar: 3, inner: 80 };
  it.each(["job", "jam", "most"] as const)("lye in aluminium fails, and says that gas comes off: %s", (test) => {
    expect(keys(of(LYE, { ...tank, of: "aluminium", wall: 1.5 }), test)).toMatchObject({ verdict: "fail", headline: "machine.flow.attackedGas" });
  });
  it("aluminium is not offered for lye, and what is offered is not eaten", () => {
    for (const machine of [of(LYE, { ...tank, of: "petg", wall: 3 }), of(LYE, { ...tank, of: "aluminium", wall: 1.5 })]) {
      const offers = better(machine, "jam");
      expect(offers.length).toBeGreaterThan(0);
      for (const offer of offers) {
        expect(["steel", "stainless"]).toContain(offer.machine.flow.of);
        expect(runMachine(offer.machine, "jam").verdict).toBe("pass");
      }
    }
  });
  it("iron chloride in steel fails, without gas", () => expect(keys(of({ fecl3: 30, water: 70 }, { ...tank, of: "steel", wall: 1.5 }))).toMatchObject({ verdict: "fail", headline: "machine.flow.attacked" }));
  it("a hose of polyurethane is eaten by lye too, and one that is not is offered", () => {
    const machine = of(LYE, { source: "height", height: 3, hose: "pu", end: "open", seconds: 0 });
    expect(keys(machine)).toMatchObject({ verdict: "fail", headline: "machine.flow.attacked" });
    const [first] = better(machine, "job");
    expect(bites(first.machine.flow, { parts: [{ id: "sodium-hydroxide", pct: 20 }, { id: "water", pct: 80 }] } as never).every((item) => item.worst !== "bad" && item.worst !== "unknown")).toBe(true);
  });
  it("water is fine in every tank and hose, without a word of untested", () => {
    for (const tankOf of ["pla", "petg", "nylonPrint", "pom", "nylon", "brass", "aluminium", "stainless", "steel", "hard"] as const) for (const hose of ["silicone", "pvc", "pu", "nylon", "copper", "steel"] as const) {
      const answer = keys(line({ ...tank, bar: 0.5, wall: 5, of: tankOf, hose, hoseWall: 3, reach: 0, seconds: 0 }));
      expect(answer.verdict).toBe("pass");
      expect(answer.notes).not.toContain("machine.flow.note.untested");
    }
  });
  it("where nobody was found to have tried it, that is said", () => expect(keys(of(LYE, { ...tank, of: "pom", wall: 4 })).notes).toContain("machine.flow.note.untested"));
});

describe("Z17-5: what burns, or burns skin, is said before it is sprayed", () => {
  const jet = { source: "tank" as const, bar: 3, of: "stainless" as const, end: "nozzle" as const, nozzle: 0.5 };
  it("alcohol, neat or thinned", () => {
    expect(keys(line({ ...jet, fluid: "plain:alcohol" })).notes).toContain("build.care.mist");
    expect(keys(of({ ethanol: 70, water: 30 }, jet)).notes).toContain("build.care.mist");
  });
  it("lye and strong formic acid", () => { for (const parts of [LYE, { "formic-acid": 50, water: 50 }]) expect(keys(of(parts as Record<string, number>, jet)).notes).toContain("build.care.burns"); });
  it("water and glycerine need neither", () => { for (const fluid of ["plain:water", "plain:glycerine"]) expect(keys(line({ ...jet, fluid })).notes.filter((key) => key.startsWith("build.care"))).toEqual([]); });
});

describe("engines", () => {
  const engine = (patch: Partial<typeof ENGINE>) => { const design = emptyDesign("t", "engine"); return { ...design, engine: { ...design.engine, ...patch } }; };
  it("Z17-6: every answer warns of the exhaust", () => { for (const test of ["job", "most", "jam"] as const) expect(tryEngine(engine({}), test).notes.map((item) => item.key)).toContain("motion.note.exhaust"); });
  const knock = (patch: Partial<typeof ENGINE>) => tryEngine(engine(patch), "most").findings.find((item) => item.id === "knock")!.level;
  it("Z17-7: a simple air-cooled engine knocks sooner than that of a car", () => {
    expect([9, 10.5, 12, 15].map((squeeze) => knock({ squeeze, cooling: "air", valves: 2 }))).toEqual(["ok", "ok", "warn", "fail"]);
    expect([10.5, 13, 15, 17].map((squeeze) => knock({ squeeze, cooling: "water", valves: 4 }))).toEqual(["ok", "ok", "warn", "fail"]);
  });
});
