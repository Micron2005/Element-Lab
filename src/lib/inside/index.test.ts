import { afterEach, describe, expect, it } from "vitest";
import { setCustomIngredients, allBenchIngredients, benchById, benchLibrary } from "../bench/library";
import { benchIdForElement, elementIngredients, WATER_REACTIVE_METAL_IDS } from "../bench/elementIngredients";
import { benchPresets } from "../bench/presets";
import { REACTIONS } from "../bench/reactions";
import { fluidFromMix } from "../bench/shootTest";
import { runTests } from "./testHelpers";
import { simulate } from "../bench/simulate";
import type { Conditions, Experiment } from "../bench/types";
import { LESSONS_ES, LOOKS_ES, PRODUCT_LESSONS_ES, PRODUCT_LOOKS_ES } from "../i18n/data/es/inside";
import { changedExperiment, insideFor, predictChange } from ".";
import { ELEMENT_USES, FAMILY_LESSONS_EN, FAMILY_LESSONS_ES, GROUP_12_EN, GROUP_12_ES } from "./elementLessons";
import { atomicNumber, chargeLabel, ELEMENT_COUNT, elementFacts, elementLesson, elementLook, elementStructure } from "./elements";
import { LESSON_CHANGES, LESSONS_EN, LOOKS_EN, PRODUCT_LESSONS_EN, PRODUCT_LOOKS_EN, type LessonId } from "./lessons";

const { mix, view } = runTests;

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
}

afterEach(() => setCustomIngredients([]));

describe("lesson coverage", () => {
  it("has a lesson for every reaction in the model", () => {
    for (const { id } of REACTIONS) expect(LESSONS_EN, id).toHaveProperty([id]);
  });

  it("has the same lessons in Spanish, all translated", () => {
    for (const [en, es] of [
      [LESSONS_EN, LESSONS_ES], [PRODUCT_LESSONS_EN, PRODUCT_LESSONS_ES], [LOOKS_EN, LOOKS_ES],
      [PRODUCT_LOOKS_EN, PRODUCT_LOOKS_ES], [FAMILY_LESSONS_EN, FAMILY_LESSONS_ES],
      [GROUP_12_EN, GROUP_12_ES],
    ]) {
      expect(Object.keys(es)).toEqual(Object.keys(en));
      const [a, b] = [strings(en), strings(es)];
      expect(b).toHaveLength(a.length);
      a.forEach((text, index) => {
        expect(b[index].trim()).toBeTruthy();
        if (text !== "Quinone") expect(b[index], text).not.toBe(text);
        expect(b[index].match(/\{\w+\}/g)?.sort(), text).toEqual(text.match(/\{\w+\}/g)?.sort());
      });
    }
  });

  it("only describes and removes ingredients that exist", () => {
    for (const id of Object.keys(LOOKS_EN)) expect(benchById, id).toHaveProperty([id]);
    for (const { remove = [], swapFor } of Object.values(LESSON_CHANGES)) {
      for (const id of [...remove, ...(swapFor ? [swapFor] : [])]) expect(benchById, id).toHaveProperty([id]);
    }
  });
});

describe("insideFor", () => {
  it("teaches the calcium link when alginate gels in a calcium bath", () => {
    const inside = view(mix({ alginate: 3, water: 97 }, { forming: "extrude-bath", bathId: "cacl2" }));
    expect(inside.happened[0].lessonId).toBe("alginate-calcium");
    expect(inside.items.map(({ key }) => key)).toEqual(expect.arrayContaining(["new:calcium-link", "alginate", "water", "cacl2"]));
    expect(inside.elements).toEqual(expect.arrayContaining(["H", "C", "O", "Cl", "Ca"]));
  });

  it("does not teach a blocked reaction as if it happened", () => {
    const inside = view(mix({ dopamine: 5, water: 95 }, { atmosphere: "nitrogen" }));
    expect(inside.happened.map(({ lessonId }) => lessonId)).not.toContain("catechol-oxidation");
    expect(inside.blocked.some(({ reasons }) => reasons.length > 0)).toBe(true);
    expect(inside.items.some(({ key }) => key === "new:quinone")).toBe(false);
  });

  it("tells cold latex, coagulated latex and vulcanized latex apart", () => {
    const hot: Partial<Conditions> = { forming: "heat-cure", tempC: 150, cureMinutes: 30 };
    expect(view(mix({ latex: 95, sulfur: 5 }, hot)).happened[0].lessonId).toBe("latex-vulcanized");
    expect(view(mix({ latex: 95, cacl2: 5 })).happened[0].lessonId).toBe("latex-cure");
    expect(view(mix({ latex: 95, sulfur: 5 })).happened).toHaveLength(0);
  });

  it("teaches both things when iron meets acid in a filled polymer", () => {
    const inside = view(mix({ pva: 10, "iron-powder": 5, silica: 1, "acetic-acid": 10, water: 74 }));
    expect(inside.happened.map(({ lessonId }) => lessonId)).toEqual(expect.arrayContaining(["iron-acid", "filler-reinforcement"]));
  });

  it("names the user's own ingredients as unknown instead of inventing a molecule", () => {
    setCustomIngredients([{ ...benchById.pva, id: "custom-goo", name: "My goo" }]);
    const inside = view(mix({ "custom-goo": 100 }));
    expect(inside.unknown).toEqual(["My goo"]);
    expect(inside.items).toHaveLength(0);
    expect(inside.elements).toHaveLength(0);
  });

  it("copes with an empty mix and unknown ids", () => {
    expect(view(mix({})).items).toHaveLength(0);
    expect(view(mix({ "no-such-thing": 100 })).items).toHaveLength(0);
  });

  it("works for every preset in both languages", () => {
    for (const { id, experiment } of benchPresets) {
      for (const locale of ["en", "es"] as const) {
        const result = simulate(experiment, locale);
        const inside = insideFor(experiment, result, locale);
        expect(inside.items.length, id).toBeGreaterThan(0);
        for (const item of inside.items) expect(item.look, item.key).toBeTruthy();
        const prediction = predictChange(experiment, result, inside, locale);
        if (inside.happened.length) expect(prediction, id).toBeDefined();
      }
    }
  });
});

describe("predictions", () => {
  const happens: Record<LessonId, Experiment> = {
    "alginate-calcium": mix({ alginate: 3, water: 97 }, { forming: "extrude-bath", bathId: "cacl2" }),
    "alginate-fe-zn": mix({ alginate: 3, water: 95, zncl2: 2 }),
    "borax-pva": mix({ pva: 8, borax: 2, water: 90 }),
    transglutaminase: mix({ gelatin: 10, transglutaminase: 1, water: 89 }, { tempC: 45 }),
    "phenol-oxidase": mix({ gelatin: 10, tyrosinase: 1, water: 89 }),
    "hrp-crosslinking": mix({ "silk-fibroin": 10, hrp: 1, "hydrogen-peroxide": 1, water: 88 }),
    "catechol-oxidation": mix({ dopamine: 5, "sodium-bicarbonate": 2, water: 93 }),
    "catechol-iron": mix({ dopamine: 5, fecl3: 0.5, "sodium-bicarbonate": 8, water: 86.5 }),
    "genipin-amine": mix({ gelatin: 10, genipin: 1, water: 89 }, { tempC: 37, cureMinutes: 600 }),
    "glutaraldehyde-amine": mix({ gelatin: 10, glutaraldehyde: 1, water: 89 }),
    "chitosan-solubility": mix({ chitosan: 3, "acetic-acid": 40, alginate: 2, water: 55 }),
    "gelatin-thermogel": mix({ gelatin: 10, water: 90 }, { tempC: 5 }),
    "silk-beta-sheet": mix({ "silk-fibroin": 20, water: 80 }, { forming: "extrude-bath", bathId: "methanol" }),
    cyanoacrylate: mix({ cyanoacrylate: 100 }),
    "pu-moisture-cure": mix({ pu: 100 }, { humidityPct: 70 }),
    "latex-cure": mix({ latex: 95, cacl2: 5 }),
    "latex-vulcanized": mix({ latex: 95, sulfur: 5 }, { forming: "heat-cure", tempC: 150, cureMinutes: 30 }),
    "protease-digestion": mix({ gelatin: 10, papain: 1, water: 89 }, { tempC: 50 }),
    "sodium-water": mix({ "element-k": 5, water: 95 }),
    "violent-mix": mix({ "element-al": 20, "element-br": 80 }),
    "acid-curd": mix({ casein: 3, "acetic-acid": 10, water: 87 }),
    "heat-gel": mix({ "whey-protein": 12, water: 88 }, { tempC: 80, cureMinutes: 30 }),
    "bicarbonate-bubbles": mix({ "sodium-bicarbonate": 5, "citric-acid": 5, water: 90 }),
    "filler-reinforcement": mix({ pva: 10, silica: 0.5, water: 89.5 }, { forming: "cast-film" }),
    "metal-gas": mix({ "element-zn": 5, "citric-acid": 5, water: 90 }),
    "metal-swap": mix({ "element-zn": 5, cuso4: 5, water: 90 }),
    "chalk-acid": mix({ caco3: 5, "citric-acid": 5, water: 90 }),
    "hydride-gas": mix({ "element-zn": 5, "element-as": 5, "citric-acid": 10, water: 80 }),
    "salt-fizz": mix({ "sodium-bicarbonate": 15, cacl2: 10, water: 75 }),
    "iron-acid": mix({ "iron-powder": 5, "acetic-acid": 10, water: 85 }),
    // C10-2: PVA pushed into alcohol, the non-solvent bath that sets it.
    "bath-coagulation": mix({ pva: 15, water: 85 }, { forming: "extrude-bath", bathId: "ethanol" }),
  };

  it.each(Object.keys(LESSONS_EN) as LessonId[])("%s: the change stops it, and nothing else is altered", (lessonId) => {
    const experiment = happens[lessonId];
    expect(view(experiment).happened.map((item) => item.lessonId)).toContain(lessonId);
    const next = changedExperiment(experiment, lessonId);
    expect(next).toBeDefined();
    expect(view(next as Experiment).happened.map((item) => item.lessonId)).not.toContain(lessonId);
    const total = (value: Experiment) => value.parts.reduce((sum, { pct }) => sum + pct, 0);
    if (experiment.parts.some(({ id }) => id === "water")) expect(total(next as Experiment)).toBeCloseTo(total(experiment));
  });

  it("teaches only what happened in this mix", () => {
    const cold = view(mix({ latex: 95, sulfur: 3, cacl2: 2 }));
    expect(cold.happened.map((item) => item.lessonId)).toEqual(["latex-cure"]);
    expect(cold.items.some(({ key }) => key === "new:sulfur-bridge")).toBe(false);
    const dopamine = view(mix({ dopamine: 5, hrp: 0.5, "hydrogen-peroxide": 0.5, water: 94 }));
    expect(dopamine.items.some(({ key }) => key === "new:dityrosine")).toBe(false);
  });

  it("answers with what the model says about the changed mix", () => {
    const experiment = happens["alginate-calcium"];
    const result = simulate(experiment, "en");
    const prediction = predictChange(experiment, result, insideFor(experiment, result, "en"), "en");
    const again = simulate((prediction as NonNullable<typeof prediction>).experiment, "en");
    expect(prediction?.after).toEqual({ label: again.productLabel, tensileMPa: again.tensileMPa });
    expect(prediction?.different).toBe(true);
  });
});

describe("the 118 elements", () => {
  const all = Array.from({ length: ELEMENT_COUNT }, (_, index) => index + 1);

  it("has facts, a lesson and a drawing for each one in both languages", () => {
    expect(ELEMENT_COUNT).toBe(118);
    expect(ELEMENT_USES).toHaveLength(118);
    for (const z of all) {
      const { symbol, name } = elementFacts(z, "en");
      expect(atomicNumber(symbol)).toBe(z);
      expect(name).toBeTruthy();
      expect(elementStructure(symbol).atoms.length).toBeGreaterThan(0);
      for (const locale of ["en", "es"] as const) {
        const lesson = elementLesson(z, locale);
        for (const text of [...Object.values(lesson), elementLook(symbol, locale)]) {
          expect(text, `${symbol} ${locale}`).toBeTruthy();
          expect(text, `${symbol} ${locale}`).not.toMatch(/[{}]|undefined| \./);
        }
      }
    }
  });

  it("agrees with well-known values", () => {
    expect(elementFacts(26, "en")).toMatchObject({ symbol: "Fe", name: "Iron", state: "solid", meltC: 1538, group: 8, period: 4 });
    expect(elementFacts(80, "en")).toMatchObject({ symbol: "Hg", state: "liquid" });
    expect(elementFacts(35, "en").state).toBe("liquid");
    expect(all.filter((z) => elementFacts(z, "en").state === "liquid").map((z) => elementFacts(z, "en").symbol)).toEqual(["Br", "Hg"]);
    expect(all.filter((z) => elementFacts(z, "en").state === "gas").map((z) => elementFacts(z, "en").symbol))
      .toEqual(["H", "He", "N", "O", "F", "Ne", "Cl", "Ar", "Kr", "Xe", "Rn"]);
    expect(elementFacts(118, "en").state).toBeUndefined();
    expect(chargeLabel(2)).toBe("2+");
    expect(chargeLabel(-1)).toBe("1−");
  });

  it("says how many bonds carbon, nitrogen, oxygen and hydrogen make", () => {
    for (const [symbol, bonds] of [["C", 4], ["N", 3], ["O", 2], ["H", 1]] as const) {
      expect(elementLesson(atomicNumber(symbol) as number, "en").bonds).toContain(`outer shell: ${bonds}.`);
    }
  });

  it("draws metals with the right number of neighbours", () => {
    const most = (symbol: string) => {
      const { atoms, bonds } = elementStructure(symbol);
      return Math.max(...atoms.map((_, index) => bonds.filter(({ a, b }) => a === index || b === index).length));
    };
    expect(most("W")).toBe(8);
    expect(most("Mg")).toBe(9);
    expect(most("Po")).toBe(6);
    expect(most("Si")).toBe(4);
    expect(elementStructure("Cu").atoms).toHaveLength(14);
  });
});

describe("elements on the Bench", () => {
  it("offers every element that anyone can weigh out, and no others", () => {
    const missing = Array.from({ length: 118 }, (_, index) => elementFacts(index + 1, "en").symbol)
      .filter((symbol) => !benchIdForElement(symbol));
    expect(missing).toHaveLength(21);
    expect(missing.slice(0, 3)).toEqual(["At", "Fr", "Fm"]);
    expect(allBenchIngredients()).toHaveLength(benchLibrary.length + elementIngredients.length);
    expect(elementIngredients).toHaveLength(91);
  });

  it("treats every metal that reacts with water as dangerous in it", () => {
    for (const id of WATER_REACTIVE_METAL_IDS) {
      expect(simulate(mix({ [id]: 5, water: 95 })).product, id).toBe("dangerous");
    }
    expect(simulate(mix({ "element-cu": 5, water: 95 })).product).not.toBe("dangerous");
  });

  it("rates poisons and radioactive elements at the highest hazard", () => {
    for (const symbol of ["as", "hg", "tl", "be", "pu", "u", "po", "ra", "tc"]) {
      expect(benchById[`element-${symbol}`].toxicity, symbol).toBe(3);
    }
  });

  it("does not claim to know what an unmodelled element does", () => {
    const result = simulate(mix({ "element-cu": 5, alginate: 3, water: 92 }));
    expect(result.notModelled.join(" ")).toContain("Copper");
    expect(result.confidence).toBeLessThan(1);
  });

  it("does not let a gas change the density of the liquid", () => {
    const wet = mix({ "element-n": 5, water: 95 });
    expect(fluidFromMix(wet, simulate(wet)).densityKgM3).toBeGreaterThan(900);
  });
});
