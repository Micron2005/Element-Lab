import { describe, expect, it } from "vitest";
import { effectivePH } from "./conditions";
import { emptyDraft, validateCustomDraft } from "./custom";
import { dissolveTest, heatTest } from "./materialTests";
import { isGasTarget, isLiquidTarget } from "../makeElement";
import { neutronHit } from "../nuclearScene";
import { fixed } from "../i18n";
import { simulate } from "./simulate";
import type { Conditions, Experiment } from "./types";
import { DEFAULT_CONDITIONS } from "./conditions";

const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({ parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const event = (experiment: Experiment, id: string, locale: "en" | "es" = "en") => simulate(experiment, locale).events.find((item) => item.id === id);

describe("metals and alginate", () => {
  it.each(["cacl2", "fecl3", "zncl2", "cuso4"])("a thread pushed into a bath of %s sets", (bathId) => {
    expect(simulate(mix({ alginate: 2, water: 98 }, { forming: "extrude-bath", bathId })).product).toBe("fiber");
  });
  it.each(["cacl2", "fecl3", "zncl2", "cuso4"])("plenty of citrate keeps %s from setting it, a trace does not", (metal) => {
    expect(simulate(mix({ alginate: 2, [metal]: 1, "sodium-citrate": 4, water: 93 })).product).toBe("solution");
    expect(simulate(mix({ alginate: 2, [metal]: 1, "sodium-citrate": 0.05, water: 96.95 })).product).toBe("gel");
  });
});

describe("milk protein and acid", () => {
  it.each([[0.2, 4.98], [0.3, 4.67], [0.5, 4.25]])("%f %% citric acid curdles it near pH %f", (acid, ph) => {
    const milk = mix({ casein: 3.5, "citric-acid": acid, water: 96.5 - acid });
    expect(Math.abs(effectivePH(milk) - ph)).toBeLessThan(0.35);
    expect(event(milk, "acid-curd")?.status).not.toBe("blocked");
  });
  it("alone it stays neutral", () => expect(effectivePH(mix({ casein: 5, water: 95 }))).toBeCloseTo(7, 1));
  it("gives its reasons in Spanish", () => {
    for (const acid of [0.01, 0.3, 5]) expect(event(mix({ casein: 3, "citric-acid": acid, water: 97 - acid }), "acid-curd", "es")!.reasons.join(" ")).toMatch(/el pH \d+(,\d)? (está|no es|es demasiado)/);
  });
});

describe("smaller things", () => {
  it("what was cooked does not cook again", () => {
    const run = mix({ "whey-protein": 10, water: 90 }, { tempC: 80 });
    const raw = mix({ "whey-protein": 10, water: 90 });
    const words = (which: Experiment) => JSON.stringify(heatTest(which, simulate(which), { maxTempC: 90, minutes: 10, atmosphere: "air" }));
    expect(words(run)).not.toContain("denature");
    expect(words(raw)).toContain("denature");
  });
  it("zinc oxide dissolves in acid without gas", () => {
    const said = JSON.stringify(dissolveTest(mix({ zno: 100 }), simulate(mix({ zno: 100 })), { liquid: "acidic", tempC: 25, minutes: 60 } as never));
    expect(said).toContain("without bubbles");
    expect(said).not.toContain("gives off gas");
  });
  it("takes a decimal comma", () => {
    expect(validateCustomDraft({ ...emptyDraft(), name: "Miel", density: "1,42" }, "custom-x", "es")).toHaveProperty("ingredient.density", 1.42);
  });
  it("warns about hot iron and sulfur", () => {
    expect(simulate(mix({ "iron-powder": 60, sulfur: 40 }, { forming: "heat-cure", tempC: 300 })).product).toBe("dangerous");
    expect(simulate(mix({ "iron-powder": 60, sulfur: 40 })).product).not.toBe("dangerous");
  });
  it("names liquid targets, gives no half-life to what splits at once, and never writes minus zero", () => {
    expect([35, 80, 79].map((z) => isLiquidTarget({ z, n: 1, supply: "plain" }))).toEqual([true, true, false]);
    expect(isGasTarget({ z: 80, n: 122, supply: "plain" })).toBe(false);
    expect(neutronHit(92, 143)).toMatchObject({ kind: "fission", halfLife: "" });
    expect([fixed(-0.001, 2, "en"), fixed(-0.5, 1, "en")]).toEqual(["0.00", "-0.5"]);
  });
  it("tells warm latex with sulfur that it is not hot enough", () => {
    const said = (tempC: number) => JSON.stringify(simulate(mix({ latex: 90, sulfur: 10 }, { forming: "heat-cure", tempC, cureMinutes: 30 })).warnings);
    // C9-3: there is no temperature below which nothing happens. At 130 °C the cure is slow, and the line says how
    // far it got and how long it takes; at 25 °C it says how long sulfur alone would need. Before: "Not hot enough"
    // below 140 °C and "room temperature" below 60 °C, with a full cure in ten minutes from 140 °C on.
    expect(said(130)).toContain("about 14 % of the links have formed; about 95 % after 10.0 h");
    expect(said(25)).toMatch(/Not cured: after 30 min at 25 °C about 0 % of the sulfur links are there\. Sulfur alone needs about \d+ days at this heat/);
  });
});
