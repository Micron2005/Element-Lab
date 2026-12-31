import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { compareRuns } from "./compare";
import { ALGINIC_PKA, DEFAULT_CONDITIONS, effectivePH, hasWater } from "./conditions";
import { CUSTOM_PREFIX, draftFromIngredient, emptyDraft, traitWorks, typedNumber, validateCustomDraft, type CustomDraft } from "./custom";
import { dropSaved, saveAs, stillFits, type SavedFormula } from "./labSaved";
import { benchById, setCustomIngredients } from "./library";
import { DEFAULT_DISSOLVE, DEFAULT_HEAT, dissolveTest, heatTest } from "./materialTests";
import { benchPresets } from "./presets";
import { SETS_FROM, SULFUR_FULL, SULFUR_LEAST } from "./reactions";
import { simulate } from "./simulate";
import { analyze, PRESETS, solventLines } from "../formula";
import { byId, INGREDIENTS, localizeIngredient } from "../ingredients";
import { localizeGhsHazardStatement } from "../ghsSpanish";
import { tr, type Locale } from "../i18n";
import { atomicNumber, elementLesson } from "../inside/elements";
import type { Conditions, Experiment } from "./types";

const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({ parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const event = (experiment: Experiment, id: string, locale: Locale = "en") => simulate(experiment, locale).events.find((item) => item.id === id);
const said = (experiment: Experiment, locale: Locale = "en") => simulate(experiment, locale).warnings.map(({ text }) => text);
const own = (changes: Partial<CustomDraft>, id = `${CUSTOM_PREFIX}one`, locale: Locale = "en") => {
  const made = validateCustomDraft({ ...emptyDraft(), name: "Mine", density: "1", ...changes }, id, locale);
  if (!("ingredient" in made)) throw new Error(JSON.stringify(made.errors));
  return made.ingredient;
};
const LOCALES = ["en", "es"] as const;
afterEach(() => setCustomIngredients([]));

describe("U1: sodium alginate in water", () => {
  const film = (parts: Record<string, number>) => mix(parts, { forming: "cast-film" });
  const inLiquid = (experiment: Experiment, liquid: "water" | "salt-water") => dissolveTest(experiment, simulate(experiment), { ...DEFAULT_DISSOLVE, liquid }).verdict;
  it("dissolves when no calcium, iron, zinc or copper holds it", () => {
    const plain = film({ alginate: 3, water: 97 });
    expect(benchById.alginate.water).toBe("dissolves");
    expect(simulate(plain).water).toBe("dissolves");
    expect([inLiquid(plain, "water"), inLiquid(plain, "salt-water")]).toEqual(["dissolves", "dissolves"]);
    expect(simulate(film({ alginate: 3, cacl2: 0.002, water: 96.998 })).water).toBe("dissolves");
  });
  it.each([["cacl2", 0.3], ["fecl3", 0.3], ["zncl2", 0.3], ["cuso4", 0.3]])("only swells once %s has set it", (salt, pct) => {
    const set = film({ alginate: 3, [salt]: pct, water: 97 - pct });
    expect(simulate(set).events.some(({ id, activity }) => id.startsWith("alginate-") && activity >= SETS_FROM)).toBe(true);
    expect(simulate(set).water).toBe("swells");
    expect(inLiquid(set, "water")).toBe("swells");
  });
  it("is never the film that outlasts its calcium gel in salt water", () => {
    const order = ["no-change", "swells", "dissolves"];
    const [plain, set] = [film({ alginate: 3, water: 97 }), film({ alginate: 3, cacl2: 0.3, water: 96.7 })].map((item) => dissolveTest(item, simulate(item), { ...DEFAULT_DISSOLVE, liquid: "salt-water" }));
    expect(order.indexOf(plain.verdict)).toBeGreaterThanOrEqual(order.indexOf(set.verdict));
    expect(plain.timeSeconds!).toBeLessThan(set.timeSeconds!);
  });
  it("stays held where chitosan has taken hold of it", () => {
    expect(simulate(mix({ alginate: 2, chitosan: 1, "acetic-acid": 97 }, { forming: "cast-film" })).water).not.toBe("dissolves");
  });
  it("says the same in the Lab", () => {
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "water", pct: 97 }]).water).toBe("dissolves");
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "cacl2", pct: 1 }, { id: "water", pct: 96 }]).water).toBe("swells");
  });
});

describe("U2: how much sulfur vulcanizes rubber", () => {
  const hot = { tempC: 150, cureMinutes: 30, forming: "heat-cure" as const, mixRpm: 300 };
  /** Sulfur in parts to a hundred of rubber, with the rubber kept at 93 % as in the example. */
  const rubber = (phr: number, conditions: Partial<Conditions> = hot) => mix({ latex: 93, sulfur: 0.93 * phr, zno: 5 }, conditions);
  const preset = benchPresets.find(({ id }) => id === "vulcanized-latex")!.experiment;
  it("has no jump anywhere from none to five parts", () => {
    const runs = Array.from({ length: 251 }, (_, k) => simulate(rubber(k * 0.02)));
    const full = simulate(preset);
    for (let k = 1; k < runs.length; k += 1) {
      expect(runs[k].tensileMPa - runs[k - 1].tensileMPa, `strength at ${k * 0.02}`).toBeGreaterThanOrEqual(-0.35);
      expect(runs[k].tensileMPa - runs[k - 1].tensileMPa, `strength at ${k * 0.02}`).toBeLessThan(0.05 * full.tensileMPa);
      expect(Math.abs(runs[k].tack - runs[k - 1].tack), `stickiness at ${k * 0.02}`).toBeLessThan(0.4);
      expect(Math.abs(runs[k].toughnessMJm3 - runs[k - 1].toughnessMJm3), `toughness at ${k * 0.02}`).toBeLessThan(0.05 * full.toughnessMJm3);
    }
  });
  it("starts from unvulcanized rubber at the least amount and is full at about two parts", () => {
    const [none, least, half, full] = [0, SULFUR_LEAST, (SULFUR_LEAST + SULFUR_FULL) / 2, SULFUR_FULL].map((phr) => simulate(rubber(phr)));
    expect(SULFUR_FULL).toBeGreaterThanOrEqual(1.5);
    expect(SULFUR_FULL).toBeLessThanOrEqual(2);
    expect(least.tensileMPa).toBeCloseTo(none.tensileMPa, 1);
    expect(least.tack).toBeCloseTo(none.tack, 1);
    expect(half.tensileMPa).toBeCloseTo((none.tensileMPa + full.tensileMPa) / 2, 0);
    expect(half.tack).toBeCloseTo((none.tack + full.tack) / 2, 1);
    expect(simulate(rubber(SULFUR_FULL + 1)).tensileMPa).toBeCloseTo(full.tensileMPa, 0);
  });
  it("leaves the example as it was", () => {
    const run = simulate(preset);
    expect(run.product).toBe("solid");
    expect(run.tensileMPa).toBeGreaterThan(29);
    expect(run.tensileMPa).toBeLessThan(31);
    expect(run.tack).toBeGreaterThan(0.6);
    expect(run.tack).toBeLessThan(0.7);
    expect(run.elongationPct).toBe(800);
    expect(run.warnings).toEqual([]);
  });
  it("has no jump in a beaker either, beyond a liquid becoming a solid", () => {
    const runs = Array.from({ length: 101 }, (_, k) => simulate(rubber(k * 0.05, { ...hot, forming: "beaker" })));
    for (let k = 1; k < runs.length; k += 1) if (runs[k].product === runs[k - 1].product) expect(Math.abs(runs[k].tensileMPa - runs[k - 1].tensileMPa), `at ${k * 0.05}`).toBeLessThan(1.5);
  });
  it.each(LOCALES)("names one figure for it, in the same words, in %s", (locale) => {
    const part = locale === "es" ? /2 partes de azufre por 100 de caucho/ : /2 parts of sulfur to 100 of rubber/;
    const quarter = locale === "es" ? /un cuarto de parte de azufre por 100 de caucho/ : /a quarter of a part of sulfur to 100 of rubber/;
    const partly = simulate(rubber(0.9), locale);
    const line = partly.events.find(({ id }) => id === "latex-cure")!;
    expect(line.status).toBe("partial");
    expect(line.reasons.join(" ")).toMatch(part);
    expect(partly.warnings.map(({ text }) => text).join(" ")).toMatch(part);
    const short = simulate(rubber(0.2), locale);
    expect(short.events.find(({ id }) => id === "latex-cure")!.reasons.join(" ")).toMatch(quarter);
    expect(short.warnings.map(({ text }) => text).join(" ")).toMatch(quarter);
    for (const run of [partly, short, simulate(rubber(0.26), locale)]) expect(run.events.flatMap(({ reasons }) => reasons).join(" ")).not.toMatch(/0[.,]28|% of the mix|% de la mezcla|\{|undefined|NaN/);
  });
});

describe("U3: hot rubber with too little sulfur", () => {
  const short = mix({ latex: 93, sulfur: 0.2, zno: 5 }, { tempC: 150, cureMinutes: 30, forming: "heat-cure" });
  it.each(LOCALES)("is told that sulfur is what is missing, not heat, in %s", (locale) => {
    const line = event(short, "latex-cure", locale)!;
    expect(line.status).toBe("blocked");
    expect(line.reasons.join(" ")).not.toMatch(/until heated|hasta calentarlo/);
    expect(line.reasons.join(" ")).toMatch(locale === "es" ? /muy poco azufre/ : /too little sulfur/);
  });
  it("still tells a cold mix that it needs heat", () => {
    expect(event(mix({ latex: 93, sulfur: 2, zno: 5 }), "latex-cure")!.reasons.join(" ")).toMatch(/until heated/);
  });
  it.each(LOCALES)("is not called cured when nothing cured, in %s", (locale) => {
    const cured = tr(locale, "bench.model.product.solid");
    const run = simulate(short, locale);
    expect(run.product).toBe("solid");
    expect(run.productLabel).not.toBe(cured);
    expect(run.productLabel).toBe(tr(locale, "bench.model.product.solidUncured"));
    expect(run.summary).toBe(tr(locale, "bench.model.summary.solidUncured"));
    expect(simulate(benchPresets.find(({ id }) => id === "vulcanized-latex")!.experiment, locale).productLabel).toBe(cured);
    // Only dried in the oven: nothing in it linked.
    expect(simulate(mix({ pva: 10, water: 90 }, { tempC: 80, cureMinutes: 60, forming: "heat-cure" }), locale).productLabel).not.toBe(cured);
    expect(simulate(mix({ pu: 100 }, { humidityPct: 80 }), locale).productLabel).toBe(cured);
  });
});

describe("U4: undo for the saved formulas of the Lab", () => {
  const a: SavedFormula = { name: "A", parts: [{ id: "pva", pct: 10 }] };
  const b: SavedFormula = { name: "B", parts: [{ id: "gelatin", pct: 5 }] };
  it("says what it puts back, and only after something was written over or deleted", () => {
    expect(saveAs([a], "B", b.parts)).toEqual({ next: [a, b], undo: null });
    const over = saveAs([a, b], "A", [{ id: "pva", pct: 37 }]);
    expect(over.next).toEqual([b, { name: "A", parts: [{ id: "pva", pct: 37 }] }]);
    expect(over.undo).toEqual({ was: [a, b], now: over.next, what: "savedOver", name: "A" });
    const gone = dropSaved([a, b], "A");
    expect(gone).toEqual({ next: [b], undo: { was: [a, b], now: [b], what: "deleted", name: "A" } });
    expect(dropSaved([a], "none")).toEqual({ next: [a], undo: null });
    // Saving the same mix again under its name writes over nothing.
    expect(saveAs([a], "A", a.parts).undo).toBeNull();
  });
  it("goes away once the saved list is another one", () => {
    const { undo, next } = dropSaved([a, b], "A");
    expect(stillFits(undo, next)).toBe(undo);
    expect(stillFits(undo, [...next, a])).toBeNull();
    expect(stillFits(undo, [])).toBeNull();
    expect(stillFits(null, next)).toBeNull();
  });
  it("has its own line with its own words, apart from every other message", () => {
    const page = readFileSync("src/components/LabTool.tsx", "utf8");
    const message = page.split("\n").find((line) => line.includes("{message && <p"))!;
    expect(message).not.toMatch(/undo/i);
    expect(page).toMatch(/savedUndo && <p[^\n]*lab\.undo\.[^\n]*onClick=\{undoSaved\}/);
    for (const locale of LOCALES) {
      expect(tr(locale, "lab.undo.savedOver", { name: "A" })).toContain("A");
      expect(tr(locale, "lab.undo.deleted", { name: "A" })).toContain("A");
      expect(tr(locale, "lab.undo.savedOver", { name: "A" })).not.toBe(tr(locale, "lab.undo.deleted", { name: "A" }));
    }
  });
});

describe("U5: numbers typed for an own ingredient", () => {
  it("reads a point before three digits as thousands in Spanish, and a comma as the decimal sign", () => {
    expect(["1.000", "1.500", "1.234.567", "1,5", "1.5", "0.001", "0,001", "1.000,5", "10,00", "12.5", "1.50"].map((typed) => typedNumber(typed, "es"))).toEqual([1000, 1500, 1234567, 1.5, 1.5, 0.001, 0.001, 1000.5, 10, 12.5, 1.5]);
    const acid = own({ acidBase: "acid", pKa: "4,76", molarMass: "1.000", liquid: true, viscosityPas: "1.500", costPerKg: "100 000" }, `${CUSTOM_PREFIX}acid`, "es");
    expect(10 / acid.acidBase!.molPerPct).toBeCloseTo(1000, 6);
    expect(acid.acidBase!.pKas).toEqual([4.76]);
    expect(acid.viscosityPas).toBe(1500);
    expect(acid.costPerKg).toBe(100000);
  });
  it("keeps English as it was: a comma parts thousands and a point is the decimal sign", () => {
    expect(["1,000", "1.5", "1.000", "1,000.5", "1,000,000", "1e3", "  7 ", ".5", "5.", "+5", "-5"].map((typed) => typedNumber(typed, "en"))).toEqual([1000, 1.5, 1, 1000.5, 1000000, 1000, 7, 0.5, 5, 5, -5]);
    expect(Number.isNaN(typedNumber("1,5", "en"))).toBe(true);
  });
  it.each(LOCALES)("takes a space between groups of three digits in %s, as its own messages write them", (locale) => {
    for (const space of [" ", "\u00a0", "\u2009", "\u202f"]) {
      expect(typedNumber(`100${space}000`, locale)).toBe(100000);
      expect(typedNumber(`1${space}000${space}000`, locale)).toBe(1000000);
    }
    expect(typedNumber(locale === "es" ? "1 000,5" : "1 000.5", locale)).toBe(1000.5);
    expect(tr("es", "bench.custom.validation.cost")).toContain("100 000");
    for (const typed of ["1 00", "10 0000", "1  000", "1 000 00"]) expect(Number.isNaN(typedNumber(typed, locale)), typed).toBe(true);
  });
  it.each(LOCALES)("refuses what is not a plain decimal number in %s", (locale) => {
    for (const typed of ["0x10", "0b11", "0o17", "Infinity", "-Infinity", "NaN", "1_000", "1'000", "١٢", "1,5,5", "1.2.3", "e5", "", "abc", "1,000.5,1"]) expect(Number.isNaN(typedNumber(typed, locale)), typed).toBe(true);
    const made = validateCustomDraft({ ...emptyDraft(), name: "X", density: "1", costPerKg: "0x10", tensileMPa: "0x10" }, `${CUSTOM_PREFIX}x`, locale);
    expect("errors" in made && made.errors).toEqual({ costPerKg: tr(locale, "bench.custom.validation.cost"), tensileMPa: tr(locale, "bench.custom.validation.strength") });
  });
  it.each(LOCALES)("opens an own ingredient for editing with the same values it is saved with, in %s", (locale) => {
    const first = own({ category: "solvent", acidBase: "acid", pKa: "4.756", molarMass: "1234.5", liquid: true, viscosityPas: "0.001", density: "1.234", boilC: "56.125", costPerKg: "2500", tensileMPa: "1.5", elongationPct: "12.125", tack: "2.125" });
    const again = validateCustomDraft(draftFromIngredient(first, locale), first.id, locale);
    expect("ingredient" in again && { ...again.ingredient, notes: "", bonding: "" }).toEqual({ ...first, notes: "", bonding: "" });
    if (locale === "es") expect(draftFromIngredient(first, locale).pKa).toBe("4,756");
  });
});

describe("U6: what the comparison says made the difference", () => {
  const hot = { tempC: 150, cureMinutes: 30, forming: "heat-cure" as const };
  const run = (name: string, experiment: Experiment, locale: Locale = "en") => ({ name, experiment, result: simulate(experiment, locale) });
  it.each(LOCALES)("names the sulfur that differs when vulcanizing starts, in %s", (locale) => {
    const { why } = compareRuns([run("a", mix({ latex: 93, sulfur: 0.2, zno: 5, water: 1.8 }, hot), locale), run("b", mix({ latex: 93, sulfur: 0.9, zno: 5, water: 1.1 }, hot), locale)], locale);
    const sulfur = locale === "es" ? "Azufre" : "Sulfur";
    const line = why.find((item) => item.includes(locale === "es" ? "vulcanización" : "vulcanization"))!;
    expect(line).toContain(sulfur);
    expect(line).toMatch(locale === "es" ? /Azufre 0,2\s?% → 0,9\s?%/ : /Sulfur 0\.2% → 0\.9%/);
    // The reason the reaction gives for itself was the same whatever differed, and is not passed off as the cause.
    expect(line).not.toMatch(/heat and cure time|el calor y el tiempo/);
    // Water changed too, but takes no part in this reaction.
    expect(line).not.toMatch(/Water|Agua/);
    expect(why.filter((item) => item.includes(sulfur)).length).toBeGreaterThanOrEqual(2);
    expect(why.join(" ")).not.toMatch(/\{|undefined|NaN/);
  });
  it("tells every change of an ingredient, however small", () => {
    const { why, ingredients } = compareRuns([run("a", mix({ gelatin: 10, glycerol: 0.5, water: 89.5 })), run("b", mix({ gelatin: 10.4, glycerol: 0.3, water: 89.3 }))]);
    expect(ingredients.filter(({ changed }) => changed).map(({ id }) => id)).toEqual(["gelatin", "glycerol", "water"]);
    expect(why).toContain("b uses more Gelatin (10% → 10.4%).");
    expect(why).toContain("b uses less Glycerol (0.5% → 0.3%).");
    expect(why).toContain("b uses less Water (89.5% → 89.3%).");
  });
  it("never writes the same amount on both sides of the arrow", () => {
    const { why } = compareRuns([run("a", mix({ gelatin: 10, water: 90 })), run("b", mix({ gelatin: 10.02, water: 89.98 }))]);
    const line = why.find((item) => item.includes("Gelatin"))!;
    const [, before, after] = line.match(/\((\S+) → (\S+)\)/)!;
    expect(before).not.toBe(after);
  });
  it("names the condition that differs when only heat differs", () => {
    const parts = { latex: 93, sulfur: 2, zno: 5 };
    const { why } = compareRuns([run("cold", mix(parts, { ...hot, tempC: 20 })), run("hot", mix(parts, hot))]);
    expect(why.find((item) => item.includes("vulcanization"))).toMatch(/Temperature 20 °C → 150 °C/);
  });
});

describe("U7: the form for an own ingredient", () => {
  it("comes into view with its first box ready when it opens, without a second jump", () => {
    const form = readFileSync("src/components/CustomIngredientForm.tsx", "utf8");
    expect(form).toMatch(/useEffect\(\(\) => \{[^}]*scrollIntoView\(\{ block: "start" \}\)[^}]*#custom-ingredient-name[^}]*focus\(\{ preventScroll: true \}\)[^}]*\}, \[asked\]\)/);
    expect(form).toMatch(/<form ref=\{form\}[^>]*scrollMarginTop/);
    expect(form).toMatch(/id: `custom-ingredient-\$\{field\}`/);
    // Each press of "New" or "Edit" counts, also while the form is open already.
    const bench = readFileSync("src/components/BenchTool.tsx", "utf8");
    expect(bench.match(/setCustomFormAsked\(\(count\) => count \+ 1\)/g)).toHaveLength(2);
    expect(bench).toMatch(/asked=\{customFormAsked\}/);
    // Smooth scrolling is left to the page, which switches it off for whoever asked for less motion.
    expect(form).not.toMatch(/behavior:\s*"smooth"/);
    expect(readFileSync("src/app/accessibility.css", "utf8")).toMatch(/prefers-reduced-motion: reduce\)[^}]*\{[^}]*\{[^}]*scroll-behavior: auto !important/);
  });
});

describe("U8: an own filler with the protein box ticked", () => {
  const withEnzyme = (category: CustomDraft["category"]) => {
    setCustomIngredients([own({ name: "Sand", density: "2.6", category, traits: ["protein"], ...(category === "filler" ? {} : { tensileMPa: "20", elongationPct: "10" }) })]);
    return simulate(mix({ [`${CUSTOM_PREFIX}one`]: 10, transglutaminase: 0.1, water: 89.9 }, { tempC: 50, cureMinutes: 600 }));
  };
  it.each(["filler", "salt", "additive"] as const)("is no gel when it is a %s: product and warnings follow one rule", (category) => {
    const run = withEnzyme(category);
    expect(run.product).not.toBe("gel");
    expect(run.events.find(({ id }) => id === "transglutaminase")).toBeUndefined();
    expect(run.warnings.map(({ text }) => text)).toContain(tr("en", "bench.model.warning.noStructure"));
  });
  it.each(["protein", "polymer"] as const)("still links an own %s", (category) => {
    const run = withEnzyme(category);
    expect(run.product).toBe("gel");
    expect(run.events.find(({ id }) => id === "transglutaminase")!.activity).toBeGreaterThan(0);
    expect(run.warnings.map(({ text }) => text)).not.toContain(tr("en", "bench.model.warning.noStructure"));
  });
});

describe("U9: chitosan in formic acid without water", () => {
  const neat = mix({ chitosan: 3, "formic-acid": 97 }, { forming: "cast-film" });
  it.each(LOCALES)("is dissolved by the acid, and no pH is given, in %s", (locale) => {
    const run = simulate(neat, locale);
    expect(run.product).toBe("film");
    const line = run.events.find(({ id }) => id === "chitosan-solubility")!;
    expect(line.reasons).toEqual([tr(locale, "bench.reaction.reason.chitosanPartner")]);
    expect(hasWater(neat)).toBe(false);
    const warnings = run.warnings.map(({ text }) => text);
    expect(warnings.join(" ")).not.toMatch(/pH/);
    expect(warnings).toContain(tr(locale, "bench.model.warning.corrosiveAcid"));
    expect(tr(locale, "bench.model.warning.corrosiveAcid")).not.toMatch(/\d/);
    expect(run.skin).toBe(3);
    expect(compareRuns([{ name: "a", experiment: neat, result: run }, { name: "b", experiment: neat, result: run }], locale).conditions.at(-1)!.values[0]).toBe(tr(locale, "bench.ph.dry"));
  });
  it("still gives the pH once there is water", () => {
    const wet = mix({ chitosan: 3, "formic-acid": 47, water: 50 }, { forming: "cast-film" });
    expect(hasWater(wet)).toBe(true);
    expect(said(wet).join(" ")).toMatch(/Corrosive at pH \d/);
    expect(said(mix({ chitosan: 3, "acetic-acid": 97 }, { forming: "cast-film" })).join(" ")).not.toMatch(/orrosive/);
  });
  it("does not call two things in a liquid dry powders", () => {
    const line = event(mix({ alginate: 3, cacl2: 1, ethanol: 96 }), "alginate-calcium")!;
    expect(line.status).toBe("blocked");
    expect(line.reasons.join(" ")).not.toMatch(/dry powders/);
    expect(event(mix({ alginate: 50, cacl2: 50 }), "alginate-calcium")!.reasons.join(" ")).toMatch(/dry powders/);
  });
});

describe("U10: heating until nothing is left", () => {
  it.each(LOCALES)("says that pure arsenic at 900 °C has all turned to gas, in %s", (locale) => {
    const run = mix({ "element-as": 100 });
    const heated = heatTest(run, simulate(run, locale), { ...DEFAULT_HEAT, maxTempC: 900 }, locale);
    expect(heated.verdict).toBe("turns-to-gas");
    expect(heated.headline).toMatch(locale === "es" ? /no queda nada/ : /nothing is left/);
    expect(heated.headline).not.toMatch(/dries out|se seca/);
    expect(heated.massLostPct).toBe(100);
    expect(heated.notes.join(" ")).toMatch(locale === "es" ? /venenos/ : /poison/);
    expect(heated.tone).toBe("bad");
  });
  it("says the same of a liquid that has all boiled away, without a word about poison", () => {
    const run = mix({ water: 100 });
    const heated = heatTest(run, simulate(run), { ...DEFAULT_HEAT, maxTempC: 150 });
    expect(heated.verdict).toBe("turns-to-gas");
    expect(heated.notes.join(" ")).not.toMatch(/poison/);
  });
  it("still dries out where something stays behind, or where it has only begun to boil", () => {
    const wet = mix({ gelatin: 10, water: 90 });
    expect(heatTest(wet, simulate(wet), { ...DEFAULT_HEAT, maxTempC: 120 }).verdict).not.toBe("turns-to-gas");
    const arsenic = mix({ "element-as": 100 });
    expect(heatTest(arsenic, simulate(arsenic), { ...DEFAULT_HEAT, maxTempC: 600 }).verdict).toBe("stable");
    const water = mix({ water: 100 });
    expect(heatTest(water, simulate(water), { maxTempC: 150, minutes: 1, atmosphere: "air" }).verdict).toBe("dries-out");
    const ethanol = mix({ ethanol: 5, water: 95 });
    expect(heatTest(ethanol, simulate(ethanol), { ...DEFAULT_HEAT, maxTempC: 600 }).verdict).toBe("turns-to-gas");
  });
});

describe("U11: hazard statements joined with +", () => {
  it("keeps a capital letter after each full stop", () => {
    expect(localizeGhsHazardStatement("H300+H310+H330: Fatal if swallowed, in contact with skin or if inhaled", "es")).toBe("H300+H310+H330: Mortal en caso de ingestión. Mortal en contacto con la piel. Mortal si se inhala.");
    expect(localizeGhsHazardStatement("H302 + H312: Harmful if swallowed or in contact with skin", "es")).toBe("H302+H312: Nocivo en caso de ingestión. Nocivo en contacto con la piel.");
  });
});

describe("U12: what the card of nobelium says about its charge", () => {
  it.each(LOCALES)("does not call 3+ its most common charge right after giving 2+, in %s", (locale) => {
    const lesson = elementLesson(atomicNumber("No")!, locale);
    expect(lesson.bonds).toContain("2+");
    expect(lesson.deeper).toMatch(locale === "es" ? /nobelio.*2\+/i : /nobelium.*2\+/i);
    const neighbour = elementLesson(atomicNumber("Md")!, locale);
    expect(neighbour.deeper).not.toMatch(/nobeli/i);
    expect(lesson.deeper.startsWith(neighbour.deeper)).toBe(true);
  });
});

describe("Y1: rubber with a little sulfur says one thing everywhere", () => {
  const hot = { tempC: 150, cureMinutes: 30, forming: "heat-cure" as const, mixRpm: 300 };
  const rubber = (phr: number, conditions: Partial<Conditions> = hot) => mix({ latex: 93, sulfur: 0.93 * phr, zno: 5 }, conditions);
  /** Every hundredth of a part up to three, without the threshold itself, where rounding decides. */
  const amounts = Array.from({ length: 301 }, (_, k) => k / 100).filter((phr) => Math.abs(phr - SULFUR_LEAST) > 1e-6);
  const line = (run: ReturnType<typeof simulate>) => run.events.find(({ id }) => id === "latex-cure")!;
  const label = { blocked: "bench.model.product.solidUncured", partial: "bench.model.product.solidPartCured", happened: "bench.model.product.solid" } as const;
  const summary = { blocked: "bench.model.summary.solidUncured", partial: "bench.model.summary.solidPartCured", happened: "bench.model.summary.solid" } as const;
  it.each(LOCALES)("has a label, a reaction line and a warning that agree at every amount in the oven, in %s", (locale) => {
    for (const phr of amounts) {
      const run = simulate(rubber(phr), locale);
      const status = line(run).status as keyof typeof label;
      expect(run.product).toBe("solid");
      expect(run.productLabel, `label at ${phr}`).toBe(tr(locale, label[status] as never));
      expect(run.summary, `summary at ${phr}`).toBe(tr(locale, summary[status] as never));
      const warned = run.warnings.map(({ text }) => text);
      expect(warned.includes(tr(locale, "bench.model.warning.partSulfur")), `warning at ${phr}`).toBe(status === "partial");
      // With no sulfur at all there is nothing to call too little.
      expect(warned.includes(tr(locale, "bench.model.warning.tooLittleSulfur")), `warning at ${phr}`).toBe(status === "blocked" && phr > 0);
      expect(Boolean(run.uncured), `not cured at ${phr}`).toBe(status === "blocked");
    }
    expect(tr(locale, "bench.model.product.solidPartCured" as never)).toBe(locale === "es" ? "Sólido curado en parte" : "Partly cured solid");
  });
  it.each(["heat-cure", "beaker"] as const)("has one threshold, the least sulfur that links (%s)", (forming) => {
    for (const phr of amounts) {
      const run = simulate(rubber(phr, { ...hot, forming }));
      const linked = phr > SULFUR_LEAST;
      expect(line(run).status !== "blocked", `reaction line at ${phr}`).toBe(linked);
      expect(line(run).activity >= SETS_FROM, `set at ${phr}`).toBe(linked);
      expect(run.product, `product at ${phr}`).toBe(linked || forming === "heat-cure" ? "solid" : "solution");
      if (linked) expect(run.productLabel, `label at ${phr}`).toBe(tr("en", label[line(run).status as keyof typeof label] as never));
    }
  });
  it("turns from a liquid into a solid in a beaker with no jump in strength or stickiness", () => {
    const [below, above] = [SULFUR_LEAST - 0.01, SULFUR_LEAST + 0.01].map((phr) => simulate(rubber(phr, { ...hot, forming: "beaker" })));
    expect([below.product, above.product]).toEqual(["solution", "solid"]);
    expect(Math.abs(above.tensileMPa - below.tensileMPa)).toBeLessThan(0.5);
    expect(Math.abs(above.tack - below.tack)).toBeLessThan(0.2);
    const runs = Array.from({ length: 276 }, (_, k) => simulate(rubber(SULFUR_LEAST + 0.01 + k / 100, { ...hot, forming: "beaker" })));
    for (let k = 1; k < runs.length; k += 1) expect(Math.abs(runs[k].tensileMPa - runs[k - 1].tensileMPa), `strength at step ${k}`).toBeLessThan(0.5);
  });
  it("grows from the first links to all of them without going back", () => {
    const shares = amounts.map((phr) => line(simulate(rubber(phr))).activity);
    for (let k = 1; k < shares.length; k += 1) expect(shares[k], `at ${amounts[k]}`).toBeGreaterThanOrEqual(shares[k - 1]);
    expect(line(simulate(rubber(SULFUR_FULL))).activity).toBe(1);
    // Between the least and the full amount no two amounts a twentieth apart show the same figure.
    for (let phr = SULFUR_LEAST + 0.01; phr + 0.05 < SULFUR_FULL; phr += 0.05) expect(line(simulate(rubber(phr + 0.05))).activity).toBeGreaterThan(line(simulate(rubber(phr))).activity);
  });
  it.each(LOCALES)("agrees with acid in the mix too, and in a comparison, in %s", (locale) => {
    const sour = simulate(mix({ latex: 92, sulfur: 0.92 * 0.3, zno: 5, "acetic-acid": 2.7 }, hot), locale);
    expect(sour.productLabel).toBe(tr(locale, label[line(sour).status as keyof typeof label] as never));
    expect(line(sour).status).toBe("partial");
    const [a, b] = [0.2, 0.5].map((phr, index) => ({ name: "ab"[index], experiment: rubber(phr, { ...hot, forming: "beaker" }), result: simulate(rubber(phr, { ...hot, forming: "beaker" }), locale) }));
    expect(compareRuns([a, b], locale).why.join(" ")).toContain(tr(locale, "bench.model.product.solidPartCured" as never));
  });
  it("leaves a solid that something else cured, and the example, as cured", () => {
    expect(simulate(benchPresets.find(({ id }) => id === "vulcanized-latex")!.experiment).productLabel).toBe("Cured solid");
    expect(simulate(mix({ pu: 100 }, { humidityPct: 80 })).productLabel).toBe("Cured solid");
  });
});

describe("Y2: heating latex that acid or calcium only clumped", () => {
  const heated = (experiment: Experiment, locale: Locale = "en") => heatTest(experiment, simulate(experiment, locale), { ...DEFAULT_HEAT, maxTempC: 300 }, locale).events.map(({ text }) => text);
  it.each([["acid", { latex: 90, sulfur: 2, "acetic-acid": 8 }], ["calcium", { latex: 93, sulfur: 2, cacl2: 5 }]] as const)("still has loose sulfur that melts and burns, clumped by %s", (_, parts) => {
    const clumped = mix({ ...parts });
    expect(event(clumped, "latex-cure")!.status).toBe("happened");
    expect(simulate(clumped).product).toBe("clumps");
    for (const locale of LOCALES) {
      expect(heated(clumped, locale)).toContain(tr(locale, "bench.model.material.thermal.sulfur"));
      expect(heated(clumped, locale)).toContain(tr(locale, "bench.model.material.sulfurBurn"));
    }
  });
  it("says of clumped latex what it says of the same latex left alone", () => {
    const sulfurLines = (experiment: Experiment) => heated(experiment).filter((text) => /[Ss]ulfur/.test(text));
    expect(sulfurLines(mix({ latex: 93, sulfur: 2, cacl2: 5 }))).toEqual(sulfurLines(mix({ latex: 98, sulfur: 2 })));
  });
  it("leaves out the sulfur that vulcanized rubber holds, all of it or part", () => {
    const hot = { tempC: 150, cureMinutes: 30, forming: "heat-cure" as const };
    for (const experiment of [benchPresets.find(({ id }) => id === "vulcanized-latex")!.experiment, mix({ latex: 93, sulfur: 0.93, zno: 5 }, hot)]) {
      expect(heated(experiment)).not.toContain(tr("en", "bench.model.material.thermal.sulfur"));
      expect(heated(experiment)).not.toContain(tr("en", "bench.model.material.sulfurBurn"));
    }
  });
  it("does not call a clumped mix with sulfur waterproof because of the sulfur", () => {
    const withGlue = (sulfur: number) => simulate(mix({ latex: 10, pva: 30, sulfur, "acetic-acid": 8, water: 52 - sulfur })).water;
    expect(withGlue(2)).toBe(withGlue(0));
  });
});

describe("Y3: how much calcium the Lab asks for before alginate holds", () => {
  const both = (parts: Record<string, number>) => ({ lab: analyze(Object.entries(parts).map(([id, pct]) => ({ id, pct }))), bench: simulate(mix(parts)) });
  it.each([0, 0.002, 0.01, 0.02, 0.029, 0.031, 0.05, 0.1, 0.3, 1, 3])("says about water what the Bench says, with %s parts of calcium chloride in a hundred", (salt) => {
    const { lab, bench } = both({ alginate: 3, cacl2: salt, water: 97 - salt });
    expect(lab.water).toBe(bench.water);
    // It sets at once only where the Bench has a gel.
    expect(lab.cureSeconds === 1).toBe(bench.product === "gel");
    expect(lab.cure.includes("ionic-bath")).toBe(bench.product === "gel");
  });
  it("uses the same amount for more or less alginate", () => {
    for (const alginate of [0.5, 1, 2, 6, 10]) for (const share of [0.005, 0.009, 0.011, 0.02, 0.2]) {
      const { lab, bench } = both({ alginate, cacl2: alginate * share, water: 100 - alginate * (1 + share) });
      expect(lab.water, `${alginate} % with ${share}`).toBe(share > 0.01 ? "swells" : "dissolves");
      if (alginate >= 2) expect(lab.water, `${alginate} % with ${share}`).toBe(bench.water);
    }
  });
  it.each(LOCALES)("tells why a trace of salt does nothing, in %s", (locale) => {
    const parts = [{ id: "alginate", pct: 3 }, { id: "cacl2", pct: 0.01 }, { id: "water", pct: 96.99 }];
    const texts = analyze(parts, locale).checks.map(({ text }) => text).join(" ");
    expect(texts).toMatch(locale === "es" ? /Muy poca cantidad de este ingrediente: cloruro de calcio/i : /Too little calcium chloride to hold sodium alginate/i);
    expect(texts).toMatch(locale === "es" ? /1 g por cada 100 g/ : /1 g for every 100 g/);
    expect(texts).not.toMatch(/\{|undefined|NaN/);
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "cacl2", pct: 0.3 }, { id: "water", pct: 96.7 }], locale).checks.map(({ text }) => text).join(" ")).not.toMatch(/Too little calcium|Muy poca cantidad/i);
  });
  it("asks this amount of no other crosslinker", () => {
    // Y6: borax links let go in plenty of water, so PVA with borax dissolves, as on the Bench. Before, this line expected "swells".
    expect(analyze([{ id: "pva", pct: 8 }, { id: "borax", pct: 0.01 }, { id: "water", pct: 91.99 }]).water).toBe("dissolves");
    expect(analyze([{ id: "gelatin", pct: 10 }, { id: "genipin", pct: 0.01 }, { id: "water", pct: 89.99 }]).water).toBe("swells");
    for (const parts of [[{ id: "pva", pct: 8 }, { id: "borax", pct: 0.01 }, { id: "water", pct: 91.99 }], [{ id: "gelatin", pct: 10 }, { id: "genipin", pct: 0.01 }, { id: "water", pct: 89.99 }]]) {
      expect(analyze(parts).checks.map(({ text }) => text).join(" ")).not.toMatch(/Too little/);
    }
  });
});

describe("Y4: what the assistant is told about a mix without water", () => {
  const source = readFileSync("src/components/AssistantTool.tsx", "utf8");
  it("gets no pH for it, as on the Bench", () => {
    const lines = source.split("\n").filter((text) => text.includes("assistant.state.effectivePH"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/hasWater\(experiment\)\s*\?/);
    expect(lines[0]).toContain('"bench.ph.dry"');
    expect(source).toMatch(/import \{[^}]*\bhasWater\b[^}]*\} from "@\/lib\/bench\/conditions"/);
    // Every other place that prints the worked-out pH asks the same question first.
    expect(source.match(/effectivePH/g)!.length).toBe(2);
  });
});

describe("Y5: boxes of an own ingredient that would do nothing", () => {
  it("knows where each box has an effect", () => {
    const works = (trait: "protein" | "diol" | "elastomer") => (["protein", "polymer", "filler", "salt", "additive", "solvent", "acid-base", "enzyme", "element"] as const).filter((category) => traitWorks(trait, category));
    expect(works("protein")).toEqual(["protein", "polymer"]);
    expect(works("diol")).toEqual(["polymer"]);
    expect(works("elastomer")).toHaveLength(9);
  });
  it.each(["filler", "salt", "additive"] as const)("does not store a tick that does nothing on a %s", (category) => {
    expect(own({ category, traits: ["protein", "diol", "elastomer"] }).tags).toEqual(["elastomer"]);
  });
  it("keeps the ticks that work", () => {
    expect(own({ category: "polymer", traits: ["protein", "diol"], tensileMPa: "20", elongationPct: "10" }).tags).toEqual(["protein", "diol"]);
    expect(own({ category: "protein", traits: ["protein", "diol"], tensileMPa: "20", elongationPct: "10" }).tags).toEqual(["protein"]);
  });
  it("does not show a stored tick that does nothing as ticked", () => {
    const old = { ...own({ category: "filler" }), tags: ["protein" as const] };
    expect(draftFromIngredient(old).traits).toEqual([]);
  });
  it("switches the box off in the form, with a word on why", () => {
    const form = readFileSync("src/components/CustomIngredientForm.tsx", "utf8");
    expect(form).toMatch(/traitWorks\(trait\.value, draft\.category\)/);
    expect(form).toMatch(/disabled=\{!works\}/);
    expect(form).toMatch(/checked=\{works && draft\.traits\.includes\(trait\.value\)\}/);
    for (const locale of LOCALES) for (const key of ["bench.custom.trait.proteinOnly", "bench.custom.trait.diolOnly"] as const) {
      expect(tr(locale, key as never)).not.toBe(key);
      expect(tr(locale, key as never).length).toBeLessThanOrEqual(220);
    }
  });
});

/** Mixes of the Lab's ingredients made at random, the same ones on every run: up to four things, mostly in one or two liquids. */
function randomLabMixes(count: number, start = 20261231): Record<string, number>[] {
  let seed = start;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = (ids: string[]) => ids[Math.floor(random() * ids.length)];
  const liquids = INGREDIENTS.filter(({ role }) => role === "solvent").map(({ id }) => id);
  const others = INGREDIENTS.filter(({ role }) => role !== "solvent").map(({ id }) => id);
  return Array.from({ length: count }, () => {
    const parts: Record<string, number> = {};
    const things = 1 + Math.floor(random() * 4);
    for (let j = 0; j < things; j += 1) parts[pick(others)] = Number((10 ** (-2 + random() * 3.4)).toPrecision(2));
    const used = Object.values(parts).reduce((sum, pct) => sum + pct, 0);
    const wet = random();
    if (wet > 0.12 && used < 95) {
      const share = wet > 0.75 ? random() : 1;
      parts[pick(liquids)] = Number(((100 - used) * share).toPrecision(4));
      if (share < 1) { const second = pick(liquids); parts[second] = (parts[second] ?? 0) + Number(((100 - used) * (1 - share)).toPrecision(4)); }
    }
    return parts;
  });
}

describe("Y6: the Lab and the Bench give one answer about water", () => {
  const listed = (parts: Record<string, number>) => Object.entries(parts).map(([id, pct]) => ({ id, pct }));
  const lab = (parts: Record<string, number>, locale: Locale = "en") => analyze(listed(parts), locale);
  const both = (parts: Record<string, number>) => [lab(parts).water, simulate(mix(parts)).water];
  it.each([0.2, 0.5, 1, 3, 10])("alginate with calcium chloride and %s parts of formic acid swells on both pages", (acid) => {
    expect(both({ alginate: 3, cacl2: 0.3, "formic-acid": acid, water: 96.7 - acid })).toEqual(["swells", "swells"]);
  });
  it("reckons that alginate takes up acid, and that below its pKa it is alginic acid", () => {
    expect(ALGINIC_PKA).toBeGreaterThanOrEqual(3.4);
    expect(ALGINIC_PKA).toBeLessThanOrEqual(3.7);
    expect(effectivePH(mix({ alginate: 3, water: 97 }))).toBeCloseTo(7, 1);
    const acidAlone = effectivePH(mix({ "formic-acid": 0.5, water: 99.5 }));
    const withAlginate = effectivePH(mix({ alginate: 3, "formic-acid": 0.5, water: 96.5 }));
    expect(acidAlone).toBeLessThan(2.6);
    // 0.11 mol of formic acid (pKa 3.75) with 0.15 mol of alginate groups (pKa 3.5) in a litre comes to about 3.75.
    expect(withAlginate).toBeGreaterThan(3.6);
    expect(withAlginate).toBeLessThan(3.9);
    // Calcium still holds part of it there, and where it is too sour for calcium the alginic acid itself does not dissolve.
    const sour = simulate(mix({ alginate: 3, cacl2: 0.3, "formic-acid": 10, water: 86.7 }));
    expect(sour.events.find(({ id }) => id === "alginate-calcium")!.status).toBe("blocked");
    expect(sour.water).toBe("swells");
    expect(both({ alginate: 3, "formic-acid": 3, water: 94 })).toEqual(["swells", "swells"]);
    expect(both({ alginate: 3, "formic-acid": 97 })).toEqual(["swells", "swells"]);
    // A little acid leaves it a salt that dissolves.
    expect(both({ alginate: 3, "formic-acid": 0.2, water: 96.8 })).toEqual(["dissolves", "dissolves"]);
  });
  it("alginate in the dilute acetic acid of the Lab dissolves on both pages", () => {
    const vinegar = mix({ alginate: 3, "acetic-acid": 97 });
    expect(benchById["acetic-acid"].name).toMatch(/2%/);
    expect(effectivePH(vinegar)).toBeGreaterThan(ALGINIC_PKA);
    expect(both({ alginate: 3, "acetic-acid": 97 })).toEqual(["dissolves", "dissolves"]);
    expect(both({ alginate: 3, ethanol: 97 })).toEqual(["dissolves", "dissolves"]);
  });
  it.each(LOCALES)("lets lye dissolve alginic acid again, and water only swell it, in %s", (locale) => {
    const acid = mix({ alginate: 10, "formic-acid": 10, water: 80 }, { forming: "cast-film" });
    const tested = (liquid: "water" | "alkaline") => dissolveTest(acid, simulate(acid, locale), { ...DEFAULT_DISSOLVE, liquid }, locale);
    expect(tested("water").verdict).toBe("swells");
    expect(tested("alkaline").verdict).toBe("dissolves");
    expect(tested("alkaline").notes).toContain(tr(locale, "bench.model.material.alginicAcidLye" as never));
  });
  it.each(LOCALES)("PVA with borax dissolves on both pages, and the Lab does not ask for the crosslinker that is there, in %s", (locale) => {
    const slime = { pva: 8, borax: 0.5, water: 91.5 };
    expect(both(slime)).toEqual(["dissolves", "dissolves"]);
    expect(simulate(mix(slime)).product).toBe("slime");
    const texts = lab(slime, locale).checks.map(({ text }) => text);
    expect(texts).toContain(tr(locale, "formula.check.waterDissolvesLinked" as never));
    expect(texts).not.toContain(tr(locale, "formula.check.waterDissolves"));
    expect(lab({ pva: 8, water: 92 }, locale).checks.map(({ text }) => text)).toContain(tr(locale, "formula.check.waterDissolves"));
  });
  it("a gelatin gel linked for good swells on both pages; what does not take up water still resists", () => {
    expect(both({ gelatin: 10, genipin: 0.5, water: 89.5 })).toEqual(["swells", "swells"]);
    expect(both({ gelatin: 10, glutaraldehyde: 0.5, water: 89.5 })).toEqual(["swells", "swells"]);
    expect(simulate(mix({ gelatin: 10, transglutaminase: 0.1, water: 89.9 }, { tempC: 50, cureMinutes: 600 })).water).toBe("swells");
    expect(both({ chitosan: 3, genipin: 0.3, "acetic-acid": 96.7 })).toEqual(["resists", "resists"]);
    expect(simulate(benchPresets.find(({ id }) => id === "vulcanized-latex")!.experiment).water).toBe("resists");
    expect(both({ gelatin: 10, water: 90 })).toEqual(["dissolves", "dissolves"]);
  });
  it("fibres that only swell do not dissolve, and with nothing to hold them the Lab no longer says they resist", () => {
    expect(both({ cnf: 100 })).toEqual(["swells", "swells"]);
    expect(both({ cnf: 60, water: 40 })).toEqual(["swells", "swells"]);
    expect(both({ "graphene-oxide": 100 })).toEqual(["swells", "swells"]);
    expect(both({ cnf: 24, "acetic-acid": 76 })).toEqual(["dissolves", "dissolves"]);
    expect(both({ glycerol: 100 })).toEqual(["dissolves", "dissolves"]);
    expect(both({ pva: 5, ethanol: 95 })).toEqual(["dissolves", "dissolves"]);
  });
  it.each(LOCALES)("gives the Bench's line on how fast, and asks for a crosslinker only where there are chains to link, in %s", (locale) => {
    const mixes: Record<string, number>[] = [{ pva: 8, borax: 0.5, water: 91.5 }, { glycerol: 100 }, { alginate: 3, cacl2: 0.3, water: 96.7 }, { gelatin: 10, genipin: 0.5, water: 89.5 }, { cnf: 100 }];
    for (const parts of mixes) {
      const onLab = lab(parts, locale);
      expect(onLab.water).not.toBe("resists");
      expect(onLab.dissolveTime).toBe(simulate(mix(parts), locale).dissolveTime);
    }
    expect(lab({ pva: 8, borax: 0.5, water: 91.5 }, locale).dissolveTime).toBe(tr(locale, "bench.model.water.hoursOrLess"));
    expect(lab({ gelatin: 10, genipin: 0.5, water: 89.5 }, locale).dissolveTime).toBe(tr(locale, "bench.model.water.linkedSwells" as never));
    expect(lab({ pu: 100 }, locale).dissolveTime).toBe(tr(locale, "formula.waterTime.durable"));
    const noChains = lab({ glycerol: 100 }, locale).checks.map(({ text }) => text);
    expect(noChains).not.toContain(tr(locale, "formula.check.waterDissolves"));
    expect(noChains).toContain(tr(locale, "formula.check.noPolymer" as never));
  });
  it("a trace of set alginate does not decide for the whole piece", () => {
    expect(simulate(mix({ pu: 40, alginate: 2, cacl2: 0.5, water: 57.5 })).water).toBe("resists");
    expect(simulate(mix({ alginate: 3, cacl2: 0.3, water: 96.7 })).water).toBe("swells");
    expect(simulate(mix({ pva: 6, alginate: 1, cacl2: 0.3, water: 92.7 })).water).toBe("dissolves");
  });
  it.each(LOCALES)("says of silk left to stand what the Bench says, and that a thread of it holds, in %s", (locale) => {
    for (const preset of PRESETS.filter(({ parts }) => parts.some(({ id }) => id.includes("silk")))) {
      const parts = Object.fromEntries(preset.parts.map(({ id, pct }) => [id, pct]));
      expect(both(parts)).toEqual(["dissolves", "dissolves"]);
      expect(simulate(mix(parts, { forming: "extrude-air" })).water).toBe("resists");
      const texts = lab(parts, locale).checks.map(({ text }) => text).join(" ");
      expect(texts).toContain(tr(locale, "bench.model.compare.forming.extrudeAir"));
      expect(texts).toContain(tr(locale, "formula.water.resists"));
      expect(texts).toContain(tr(locale, "bench.title"));
      expect(texts).not.toContain(tr(locale, "formula.check.waterDissolves"));
      expect(texts).not.toMatch(/\{|undefined|NaN/);
    }
    expect(PRESETS.filter(({ parts }) => parts.some(({ id }) => id.includes("silk"))).length).toBeGreaterThan(0);
  });
  it("gives the same answer for every one of 3000 mixes made at random", () => {
    const differ: string[] = [];
    const seen = new Set<string>();
    for (const parts of randomLabMixes(3000)) {
      const onLab = lab(parts);
      const onBench = simulate(mix(parts));
      seen.add(onBench.water);
      if (onLab.water !== onBench.water) differ.push(`${JSON.stringify(parts)}: Lab ${onLab.water}, Bench ${onBench.water}`);
      // How fast is one line too, where the thing does not last.
      else if (onLab.water !== "resists" && onLab.dissolveTime !== onBench.dissolveTime) differ.push(`${JSON.stringify(parts)}: Lab "${onLab.dissolveTime}", Bench "${onBench.dissolveTime}"`);
    }
    expect(differ).toEqual([]);
    expect([...seen].sort()).toEqual(["dissolves", "resists", "swells"]);
  });
});

describe("Y8: what lies undissolved is said the same on the Lab and on the Bench", () => {
  const listed = (parts: Record<string, number>) => Object.entries(parts).map(([id, pct]) => ({ id, pct }));
  const lab = (parts: Record<string, number>, locale: Locale = "en") => analyze(listed(parts), locale);
  const lines = (parts: Record<string, number>, locale: Locale = "en") => lab(parts, locale).checks.map(({ text }) => text);
  /** The Lab's lines of this kind, in English, and the three the Bench has. */
  const LAB_LINE = /won't dissolve|is a solid; add a solvent|Not enough liquid to dissolve|too sour for|stays as dry grains/;
  const BENCH_LINE = /does not dissolve in this liquid|does not dissolve here|Dry powder: nothing here dissolves/;
  const labSays = (parts: Record<string, number>) => lines(parts).filter((text) => LAB_LINE.test(text));
  const benchSays = (parts: Record<string, number>) => said(mix(parts)).filter((text) => BENCH_LINE.test(text));
  const name = (id: string, locale: Locale) => localizeIngredient(byId[id], locale).name;

  it("takes dilute acetic acid for the water it is, as the Bench does", () => {
    expect(benchById["acetic-acid"].name).toMatch(/2%/);
    for (const parts of [{ pva: 5, "acetic-acid": 95 }, { gelatin: 5, "acetic-acid": 95 }, { "silk-fibroin": 5, "acetic-acid": 95 }, { "spider-silk": 5, "acetic-acid": 95 }, { alginate: 3, "acetic-acid": 97 }, { "spider-silk": 5, "formic-acid": 95 }] as Record<string, number>[]) {
      expect(labSays(parts)).toEqual([]);
      expect(benchSays(parts)).toEqual([]);
      expect(lab(parts).tensileMPa).toBeGreaterThan(0);
    }
  });
  it("still says what really does not dissolve, and it then holds nothing", () => {
    for (const [parts, words] of [
      [{ pva: 5, ethanol: 95 }, /Polyvinyl alcohol \(PVA\) won't dissolve in your solvent\. It needs: Water or Dilute acetic acid \(2%\)\./],
      [{ nylon66: 20, water: 80 }, /Nylon 6,6 won't dissolve in your solvent\. It needs: Formic acid or Hexafluoroisopropanol \(HFIP\)\./],
      [{ alginate: 3, "formic-acid": 97 }, /Sodium alginate won't dissolve in your solvent/],
      [{ gelatin: 100 }, /Gelatin is a solid; add a solvent \(Water or Dilute acetic acid \(2%\)\)/],
    ] as [Record<string, number>, RegExp][]) {
      expect(labSays(parts)).toHaveLength(1);
      expect(labSays(parts)[0]).toMatch(words);
      expect(benchSays(parts)).toHaveLength(1);
      expect(lab(parts).tensileMPa).toBe(0);
    }
  });
  it.each(LOCALES)("says that chitosan needs acid, and more of it where there is too little, in %s", (locale) => {
    const acids = `${name("acetic-acid", locale)} ${tr(locale, "formula.list.or")} ${name("formic-acid", locale)}`;
    const line = tr(locale, "formula.check.needsAcid" as never, { name: name("chitosan", locale), solvents: acids });
    expect(line).not.toMatch(/\{|undefined/);
    // 5 parts of the 2 % acid hold 1.7 mmol of acid for the 17 mmol or so of amine groups in 3 g of chitosan.
    for (const parts of [{ chitosan: 3, water: 97 }, { chitosan: 3, "acetic-acid": 5, water: 92 }] as Record<string, number>[]) {
      expect(lines(parts, locale)).toContain(line);
      expect(simulate(mix(parts)).undissolved).toEqual([{ id: "chitosan", why: "notSour" }]);
      expect(benchSays(parts)).toHaveLength(1);
    }
    for (const parts of [{ chitosan: 2, "acetic-acid": 98 }, { chitosan: 3, "formic-acid": 2, water: 95 }] as Record<string, number>[]) {
      expect(labSays(parts)).toEqual([]);
      expect(benchSays(parts)).toEqual([]);
    }
  });
  it.each(LOCALES)("says that a mix too sour for alginate leaves alginic acid, not a solution, in %s", (locale) => {
    const sour = { alginate: 3, "formic-acid": 3, water: 94 };
    expect(effectivePH(mix(sour))).toBeLessThan(ALGINIC_PKA);
    expect(lines(sour, locale)).toContain(tr(locale, "formula.check.tooSour" as never, { name: name("alginate", locale) }));
    expect(simulate(mix(sour)).product).toBe("clumps");
    expect(simulate(mix(sour)).undissolved).toEqual([{ id: "alginate", why: "tooSour" }]);
    expect(benchSays(sour)).toHaveLength(1);
    // Iron chloride is sour too, and sets it all the same: that is a gel, and nothing lies undissolved.
    const iron = simulate(mix({ alginate: 2, fecl3: 1, water: 97 }));
    expect(iron.effectivePH).toBeLessThan(ALGINIC_PKA);
    expect(iron.product).toBe("gel");
    expect(iron.undissolved).toEqual([]);
  });
  it.each(LOCALES)("says where the right liquid is there but too little of it, in %s", (locale) => {
    const thick = { pva: 80, water: 20 };
    const liquids = `${name("water", locale)} ${tr(locale, "formula.list.or")} ${name("acetic-acid", locale)}`;
    expect(lines(thick, locale)).toContain(tr(locale, "formula.check.solventLittle" as never, { name: name("pva", locale), solvents: liquids, percent: 30 }));
    expect(simulate(mix(thick)).undissolved).toEqual([{ id: "pva", why: "tooLittle" }]);
    expect(benchSays(thick)).toHaveLength(1);
    expect(labSays({ pva: 60, water: 40 })).toEqual([]);
    expect(benchSays({ pva: 60, water: 40 })).toEqual([]);
  });
  it.each(LOCALES)("keeps dry nylon as something that can be melted, and says where the Bench does that, in %s", (locale) => {
    const dry = { nylon66: 100 };
    const [line] = solventLines(listed(dry), locale);
    expect(line).toMatchObject({ id: "nylon66", melts: true });
    expect(line.text).toContain(tr(locale, "bench.model.compare.forming.heatCure"));
    expect(line.text).toContain(tr(locale, "bench.title"));
    expect(line.text).not.toMatch(/\{|undefined/);
    expect(lab(dry, locale).checks).toContainEqual({ level: "warn", text: line.text });
    expect(lab(dry, locale).tensileMPa).toBeGreaterThan(50);
    // As the Bench starts it is dry powder there; with "Heat cure" it is not.
    expect(benchSays(dry)).toHaveLength(1);
    expect(simulate(mix(dry, { forming: "heat-cure" })).undissolved).toEqual([]);
  });
  it("gives no strength where the Bench makes clumps of undissolved grains, and one where enough else holds them", () => {
    const [mostlyGrains, fewGrains] = [{ pva: 5, pu: 1, ethanol: 94 }, { pva: 1, pu: 5, ethanol: 94 }];
    expect(simulate(mix(mostlyGrains)).product).toBe("clumps");
    expect(labSays(mostlyGrains)).toHaveLength(1);
    expect(lab(mostlyGrains).tensileMPa).toBe(0);
    expect(simulate(mix(fewGrains)).product).not.toBe("clumps");
    expect(labSays(fewGrains)).toHaveLength(1);
    expect(benchSays(fewGrains)[0]).toMatch(/stays as grains inside the rest/);
    expect(lab(fewGrains).tensileMPa).toBeGreaterThan(0);
  });
  it("asks no solvent for latex, which is a liquid already", () => {
    for (const parts of [{ latex: 100 }, { latex: 20, water: 80 }, { latex: 60, pu: 40 }] as Record<string, number>[]) {
      expect(labSays(parts)).toEqual([]);
      expect(benchSays(parts)).toEqual([]);
    }
  });
  it("names for each thing just the liquids the Bench lets it dissolve in", () => {
    const liquids = INGREDIENTS.filter(({ role }) => role === "solvent").map(({ id }) => id);
    expect(liquids.length).toBeGreaterThanOrEqual(5);
    const wrong: string[] = [];
    for (const { id, dissolvesIn } of INGREDIENTS.filter(({ role }) => role !== "solvent")) {
      for (const liquid of liquids) {
        const lies = (simulate(mix({ [id]: 2, [liquid]: 98 })).undissolved ?? []).some((part) => part.id === id);
        if (lies !== (dissolvesIn !== undefined && !dissolvesIn.includes(liquid))) wrong.push(`${id} in ${liquid}: the Bench says it ${lies ? "lies undissolved" : "dissolves"}`);
      }
      // What has no list needs no liquid at all.
      if (!dissolvesIn && (simulate(mix({ [id]: 100 })).undissolved ?? []).length) wrong.push(`${id} dry`);
    }
    expect(wrong).toEqual([]);
    expect(byId.chitosan.dissolvesIn).toEqual(["acetic-acid", "formic-acid"]);
    expect(byId.nylon66.dissolvesIn).toEqual(["formic-acid", "hfip"]);
  });
  it("says it on the Lab exactly where the Bench says it, for every one of 3000 mixes made at random", () => {
    const differ: string[] = [];
    let named = 0;
    for (const parts of randomLabMixes(3000)) {
      const onLab = labSays(parts);
      const onBench = benchSays(parts);
      if (onLab.length) named += 1;
      const lying = (simulate(mix(parts)).undissolved ?? []).map(({ id }) => id);
      if (Boolean(onLab.length) !== Boolean(onBench.length)) differ.push(`${JSON.stringify(parts)}: Lab ${JSON.stringify(onLab)}, Bench ${JSON.stringify(onBench)}`);
      // One line for each thing the Bench finds undissolved, with its name in it.
      else if (onLab.length !== lying.length || lying.some((id) => !onLab.some((text) => text.includes(byId[id].name)))) differ.push(`${JSON.stringify(parts)}: Lab ${JSON.stringify(onLab)}, Bench finds ${lying.join(", ")}`);
    }
    expect(differ).toEqual([]);
    expect(named).toBeGreaterThan(300);
  });
});

describe("I7: an own ingredient always lowers the confidence", () => {
  const run = (name: string, experiment: Experiment, locale: Locale = "en") => ({ name, experiment, result: simulate(experiment, locale) });
  it.each(LOCALES)("stays lowered when a ticked trait lets it react, and says why, in %s", (locale) => {
    const gum = own({ name: "Gum X", category: "polymer", traits: ["protein"], tensileMPa: "50", elongationPct: "100", tack: "2", density: "1.2", costPerKg: "3" });
    setCustomIngredients([gum]);
    const alone = mix({ [gum.id]: 20, water: 80 });
    const linked = mix({ [gum.id]: 20, transglutaminase: 1, water: 79 });
    expect(simulate(alone, locale).confidence).toBe(0.85);
    const result = simulate(linked, locale);
    // The trait did its work: the enzyme links it.
    expect(result.events.find(({ id }) => id === "transglutaminase")!.activity).toBeGreaterThan(0);
    expect(result.confidence).toBe(0.85);
    expect(result.notModelled).toContain(tr(locale, "bench.model.notModeled.own" as never, { ingredient: "Gum X" }));
    expect(result.notModelled.join(" ")).not.toMatch(/\{|undefined/);
    // The comparison table shows it too.
    const row = compareRuns([run("a", alone, locale), run("b", linked, locale)], locale).measures.find(({ label }) => label === tr(locale, "bench.model.compare.measure.confidence"))!;
    expect(row.values).toEqual(["85%", "85%"]);
    // Two of them count twice, and the library's own things stay at 100 %.
    const second = own({ name: "Gum Y", category: "polymer", traits: ["protein"], tensileMPa: "50", elongationPct: "100" }, `${CUSTOM_PREFIX}two`);
    setCustomIngredients([gum, second]);
    expect(simulate(mix({ [gum.id]: 10, [second.id]: 10, transglutaminase: 1, water: 79 }), locale).confidence).toBe(0.7);
    expect(simulate(mix({ gelatin: 20, transglutaminase: 1, water: 79 }), locale).confidence).toBe(1);
  });
});

describe("I8: the comparison gives no stickiness for what is not a solid", () => {
  const run = (name: string, experiment: Experiment, locale: Locale = "en") => ({ name, experiment, result: simulate(experiment, locale) });
  it.each(LOCALES)("says not a solid there, as the result panel and the strength row do, in %s", (locale) => {
    const thin = [run("a", mix({ pva: 5, water: 95 }), locale), run("b", mix({ pva: 8, water: 92 }), locale)];
    for (const { result } of thin) expect(result.product).toBe("solution");
    expect(thin[0].result.tack).not.toBe(thin[1].result.tack);
    const compared = compareRuns(thin, locale);
    const row = (label: string) => compared.measures.find((measure) => measure.label === tr(locale, label as never))!;
    const notSolid = tr(locale, "bench.model.compare.notSolid");
    for (const label of ["bench.model.compare.measure.strength", "bench.model.compare.measure.stretch", "bench.model.compare.measure.toughness", "bench.model.compare.measure.stickiness"]) {
      expect(row(label).values).toEqual([notSolid, notSolid]);
      expect(row(label).deltas).toEqual(["—", "—"]);
    }
    expect(compared.why.join(" ")).not.toContain(tr(locale, "bench.model.compare.measure.stickiness"));
  });
  it("still gives it, and its change, for two solids", () => {
    const film = { forming: "cast-film" } as const;
    const solids = [run("a", mix({ pva: 10, water: 90 }, film)), run("b", mix({ pva: 10, glycerol: 3, water: 87 }, film))];
    for (const { result } of solids) expect(result.product).toBe("film");
    const row = compareRuns(solids).measures.find(({ label }) => label === tr("en", "bench.model.compare.measure.stickiness"))!;
    expect(row.values[0]).toMatch(/^\d+\.\d\/10$/);
    expect(row.deltas[1]).toMatch(/^[+−-]?\d+\.\d\/10$/);
    // One solid beside one that is not: no change to give.
    const mixed = compareRuns([solids[0], run("c", mix({ pva: 5, water: 95 }))]).measures.find(({ label }) => label === tr("en", "bench.model.compare.measure.stickiness"))!;
    expect(mixed.deltas).toEqual(["—", "—"]);
  });
});
