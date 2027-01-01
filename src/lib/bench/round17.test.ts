import { describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS } from "./conditions";
import { mixingHeat, superglueHeat } from "./heat";
import { searchableBenchIngredients } from "./library";
import { findBestMixes } from "./optimize";
import { gasFreed } from "./reactions";
import { simulate } from "./simulate";
import type { Conditions, Experiment } from "./types";
import { insideFor } from "../inside";

const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({ parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const moles = (parts: Record<string, number>) => gasFreed({ amount: (id) => parts[id] ?? 0 }).gas / 44.01;
const told = (parts: Record<string, number>, locale: "en" | "es" = "en") => simulate(mix(parts), locale).warnings.map((item) => item.text).join("\n");

describe("Z17-2: a metal salt sets gas free from baking soda and chalk, with no acid", () => {
  it.each([
    // CaCl2 + 2 NaHCO3: 15 g of soda is 0.179 mol, and gives half of that.
    [{ cacl2: 10, "sodium-bicarbonate": 15, water: 75 }, 15 / 84.01 / 2],
    [{ cacl2: 20, "sodium-bicarbonate": 30, water: 50 }, 30 / 84.01 / 2],
    // FeCl3 + 3 NaHCO3: here the soda is what runs out.
    [{ fecl3: 10, "sodium-bicarbonate": 15, water: 75 }, 15 / 84.01],
    // 2 FeCl3 + 3 CaCO3.
    [{ fecl3: 10, caco3: 10, water: 80 }, (10 / 162.2) * 1.5],
  ])("%j", (parts, sum) => {
    expect(moles(parts as Record<string, number>)).toBeCloseTo(sum, 3);
    expect(told(parts as Record<string, number>)).toContain("A closed bottle can burst");
    expect(told(parts as Record<string, number>, "es")).toMatch(/botella cerrada puede reventar/);
  });
  it.each([{ cuso4: 10, "sodium-bicarbonate": 10, water: 80 }, { zncl2: 10, "sodium-bicarbonate": 15, water: 75 }])("%j too", (parts) => expect(told(parts as unknown as Record<string, number>)).toContain("A closed bottle can burst"));
  it("the line, the warning and the lesson name the salt, and not an acid that is not there", () => {
    const experiment = mix({ cacl2: 10, "sodium-bicarbonate": 15, water: 75 });
    const run = simulate(experiment);
    const event = run.events.find((item) => item.id === "bicarbonate-bubbles")!;
    expect(event.status).toBe("happened");
    expect(event.name).toBe("Metal salt and carbonate bubbling");
    expect(run.warnings.some((item) => item.text.startsWith("Acid and"))).toBe(false);
    expect(JSON.stringify(insideFor(experiment, run, "en"))).toContain("No acid went in");
  });
  it("kitchen salt and baking soda do nothing, nor calcium chloride on chalk, nor soda that lye has turned", () => {
    for (const parts of [{ nacl: 10, "sodium-bicarbonate": 15, water: 75 }, { cacl2: 10, caco3: 10, water: 80 }]) expect(moles(parts as unknown as Record<string, number>)).toBe(0);
    expect(moles({ cacl2: 10, "sodium-bicarbonate": 8.4, "sodium-hydroxide": 4, water: 77.6 })).toBeCloseTo(0, 3);
  });
  it("with acid it is as before", () => expect(moles({ "citric-acid": 6.4, "sodium-bicarbonate": 8.4, water: 85.2 })).toBeCloseTo(0.1, 2));
});

describe("Z17-3: zinc and manganese powder in acid make heat", () => {
  it("zinc 10 in formic acid 50: 23.5 kJ in 100 g", () => {
    const heat = mixingHeat(mix({ "element-zn": 10, "formic-acid": 50, water: 40 }));
    expect(heat.kJ).toBeCloseTo((10 / 65.38) * 154, 1);
    expect(heat.level).not.toBe("none");
    expect(heat.metal).toBe(true);
  });
  it("zinc 5 with citric acid 20 gets warm, and not cold", () => expect(mixingHeat(mix({ "element-zn": 5, "citric-acid": 20, water: 75 })).riseK).toBeGreaterThan(20));
  it("two metals share the acid: no more heat than it can give", () => {
    const acid = 5 / 46.03;
    expect(mixingHeat(mix({ "element-mg": 20, "element-zn": 20, "formic-acid": 5, water: 55 })).kJ).toBeCloseTo((acid / 2) * 467, 0);
  });
});

describe("Z17-4: superglue that sets all at once", () => {
  it.each([{ cyanoacrylate: 70, cnf: 30 }, { cyanoacrylate: 70, "sodium-bicarbonate": 30 }, { cyanoacrylate: 50, water: 50 }])("%j burns", (parts) => {
    expect(told(parts as unknown as Record<string, number>)).toContain("Superglue sets all at once");
    expect(told(parts as unknown as Record<string, number>, "es")).toContain("El superpegamento cuaja de golpe");
  });
  it("70 g give about 32 kJ", () => expect(superglueHeat(mix({ cyanoacrylate: 70, cnf: 30 }))!.kJ).toBeCloseTo(32.5, 0));
  it("by itself, or a drop in a pot, it does not", () => {
    expect(superglueHeat(mix({ cyanoacrylate: 100 }))).toBeNull();
    expect(superglueHeat(mix({ cyanoacrylate: 2, water: 98 }))).toBeNull();
  });
});

describe("Z17-8: zinc in strong lye gives hydrogen", () => {
  it("in 20 % lye it is told", () => expect(told({ "element-zn": 5, "sodium-hydroxide": 20, water: 75 })).toMatch(/Zinc.*hydrogen gas/));
  it("in baking soda it is not", () => expect(told({ "element-zn": 5, "sodium-bicarbonate": 5, water: 90 })).not.toContain("hydrogen gas"));
});

describe("a skin-safe glue is found whatever way the draws fall", { timeout: 120_000 }, () => {
  it.each([1, 2, 3, 4])("seed %i", (seed) => {
    const [best] = findBestMixes({ minTack: 6, skinSafe: true, water: "resists", product: "adhesive" }, { pool: searchableBenchIngredients().map(({ id }) => id), budget: 300, seed, maxIngredients: 4 });
    expect(best.result).toMatchObject({ product: "adhesive", water: "resists" });
    expect(best.result.skin).toBeLessThanOrEqual(1);
  });
});

describe("Z17-10: a metal's hydrogen next to arsenic and its like makes a deadly gas", () => {
  const acid = (metal: string, other: string) => mix({ [metal]: 10, [other]: 5, "citric-acid": 30, water: 55 });
  it.each([
    ["element-as", "arsine (AsH₃)", /arsina \(AsH₃\)/],
    ["element-sb", "stibine (SbH₃)", /estibina/],
    ["element-se", "hydrogen selenide (H₂Se)", /seleniuro de hidrógeno/],
    ["element-te", "hydrogen telluride (H₂Te)", /telururo de hidrógeno/],
    ["element-p", "phosphine (PH₃)", /fosfina/],
    ["sulfur", "hydrogen sulfide (H₂S)", /sulfuro de hidrógeno/],
  ])("zinc in acid with %s", (other, english, spanish) => {
    const experiment = acid("element-zn", other);
    const run = simulate(experiment, "en");
    expect(run.warnings.some((item) => item.text.includes(english) && item.text.includes("can kill at a few parts in a million"))).toBe(true);
    expect(run.wetToxicity).toBe(3);
    expect(run.product).toBe("dangerous");
    const event = run.events.find((item) => item.id === "hydride-gas")!;
    expect(event.status).toBe("happened");
    expect(JSON.stringify(insideFor(experiment, run, "en"))).toContain("Marsh test");
    const es = simulate(experiment, "es");
    expect(es.warnings.some((item) => spanish.test(item.text))).toBe(true);
    expect(JSON.stringify(insideFor(experiment, es, "es"))).toMatch(/ensayo de Marsh/);
  });
  it("aluminium in lye does it too, and arsenic in water alone does not", () => {
    expect(simulate(mix({ "element-al": 10, "element-as": 5, "sodium-hydroxide": 10, water: 75 }), "en").product).toBe("dangerous");
    const alone = simulate(mix({ "element-as": 5, water: 95 }), "en");
    expect(alone.product).not.toBe("dangerous");
    expect(alone.warnings.some((item) => item.text.includes("parts in a million"))).toBe(false);
    expect(simulate(mix({ "element-zn": 10, "citric-acid": 30, water: 60 }), "en").product).not.toBe("dangerous");
  });
});
