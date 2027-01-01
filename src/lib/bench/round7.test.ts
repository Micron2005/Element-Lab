import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { compareRuns } from "./compare";
import { ALGINIC_PKA, DEFAULT_CONDITIONS, effectivePH, hasWater, MAX_CURE_MINUTES } from "./conditions";
import { CUSTOM_PREFIX, draftFromIngredient, emptyDraft, traitWorks, typedNumber, validateCustomDraft, type CustomDraft } from "./custom";
import { dropSaved, saveAs, stillFits, type SavedFormula } from "./labSaved";
import { benchById, setCustomIngredients } from "./library";
import { DEFAULT_DISSOLVE, DEFAULT_HEAT, DEFAULT_STICK, dissolveTest, heatTest, stickTest } from "./materialTests";
import { benchPresets } from "./presets";
import { catecholPHSlowdown, genipinWarmth, SETS_FROM, SULFUR_FULL, SULFUR_LEAST, LATEX_RUBBER_SHARE } from "./reactions";
import { eventParticipantIds } from "./participants";
import { buildMixScene } from "./scene";
import { DEFAULT_SHOT, fluidFromMix, shootTest } from "./shootTest";
import { DEFAULT_RATIO, tipOutcome, twoPartShoot } from "./twoPart";
import { holdsAfter, isNotSolid, MOSTLY_DONE, shareDone, simulate } from "./simulate";
import { assistantNumbersLine, benchConfidenceLine, noSetKey } from "./displayLabels";
import { benchReport, formulaReport } from "../labReport";
import { analyze, fmtTime, LAB_CONDITIONS, LAB_TIMES, labBenchLink, labConditions, labConditionsLine, labMinutes, labRun, labTimeLabel, PRESETS, reactionLine, reactsWith } from "../formula";
import { byId, INGREDIENTS, localizeIngredient } from "../ingredients";
import { localizeGhsHazardStatement } from "../ghsSpanish";
import { tr, type Locale } from "../i18n";
import { cleanExperiment, decodeShare, encodeShare, readShareHash } from "../share";
import { longTime, minutesText } from "./time";
import { atomicNumber, elementLesson } from "../inside/elements";
import { mixCard } from "../play/learn";
import { localizeQuest, QUESTS, type MixQuest } from "../play/quests";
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
  const film = (parts: Record<string, number>) => mix(parts, { forming: "cast-film", cureMinutes: 1440 });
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
    expect(simulate(mix({ alginate: 2, chitosan: 1, "acetic-acid": 97 }, { forming: "cast-film", cureMinutes: 1440 })).water).not.toBe("dissolves");
  });
  it("says the same in the Lab", () => {
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "water", pct: 97 }]).water).toBe("dissolves");
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "cacl2", pct: 1 }, { id: "water", pct: 96 }]).water).toBe("swells");
  });
});

describe("U2: how much sulfur vulcanizes rubber", () => {
  const hot = { tempC: 150, cureMinutes: 30, forming: "heat-cure" as const, mixRpm: 300 };
  /**
   * Sulfur in parts to a hundred of rubber, with the latex kept at 93 % as in the example. C10-8: the rubber is the
   * 60 % of the latex that is rubber. This helper counted against the latex as weighed, water and all, as the model
   * did: that was the defect.
   */
  const rubber = (phr: number, conditions: Partial<Conditions> = hot) => mix({ latex: 93, sulfur: 0.93 * LATEX_RUBBER_SHARE * phr, zno: 5 }, conditions);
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
  // C10-8: 0.1 of sulfur, which is 0.18 parts to 100 of the rubber in this latex and under the quarter part that
  // links. It was 0.2, under a quarter only when counted against the latex with its water.
  const short = mix({ latex: 93, sulfur: 0.1, zno: 5 }, { tempC: 150, cureMinutes: 30, forming: "heat-cure" });
  it.each(LOCALES)("is told that sulfur is what is missing, not heat, in %s", (locale) => {
    const line = event(short, "latex-cure", locale)!;
    expect(line.status).toBe("blocked");
    expect(line.reasons.join(" ")).not.toMatch(/until heated|hasta calentarlo/);
    expect(line.reasons.join(" ")).toMatch(locale === "es" ? /muy poco azufre/ : /too little sulfur/);
  });
  it("still tells a cold mix that it needs heat", () => {
    // C9-3: the reason now gives the time and the heat it takes, where it said "until heated".
    expect(event(mix({ latex: 93, sulfur: 2, zno: 5 }), "latex-cure")!.reasons.join(" ")).toMatch(/not hot for long enough yet: sulfur alone needs about 5 hours at 140 °C \(about 3 with zinc oxide\)/);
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
    expect(simulate(mix({ pu: 100 }, { humidityPct: 80, cureMinutes: 1440 }), locale).productLabel).toBe(cured);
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
    const { why } = compareRuns([run("a", mix({ latex: 93, sulfur: 0.1, zno: 5, water: 1.9 }, hot), locale), run("b", mix({ latex: 93, sulfur: 0.9, zno: 5, water: 1.1 }, hot), locale)], locale);
    const sulfur = locale === "es" ? "Azufre" : "Sulfur";
    const line = why.find((item) => item.includes(locale === "es" ? "vulcanización" : "vulcanization"))!;
    expect(line).toContain(sulfur);
    expect(line).toMatch(locale === "es" ? /Azufre 0,1\s?% → 0,9\s?%/ : /Sulfur 0\.1% → 0\.9%/); // C10-8: 0.1, see U3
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
  const neat = mix({ chitosan: 3, "formic-acid": 97 }, { forming: "cast-film", cureMinutes: 1440 });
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
    const wet = mix({ chitosan: 3, "formic-acid": 47, water: 50 }, { forming: "cast-film", cureMinutes: 1440 });
    expect(hasWater(wet)).toBe(true);
    expect(said(wet).join(" ")).toMatch(/Corrosive at pH \d/);
    expect(said(mix({ chitosan: 3, "acetic-acid": 97 }, { forming: "cast-film", cureMinutes: 1440 })).join(" ")).not.toMatch(/orrosive/);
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
  // C9-3: 90 minutes, the time the cure takes at 150 °C with zinc oxide (and the example's time). It was 30, which
  // was a full cure only under the old ten-minute rule.
  const hot = { tempC: 150, cureMinutes: 90, forming: "heat-cure" as const, mixRpm: 300 };
  // C10-8: per 100 of the rubber in the latex (60 % of it), not of the latex as weighed.
  const rubber = (phr: number, conditions: Partial<Conditions> = hot) => mix({ latex: 93, sulfur: 0.93 * LATEX_RUBBER_SHARE * phr, zno: 5 }, conditions);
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
    const sour = simulate(mix({ latex: 92, sulfur: 0.92 * LATEX_RUBBER_SHARE * 0.5, zno: 5, "acetic-acid": 2.7 }, hot), locale);
    expect(sour.productLabel).toBe(tr(locale, label[line(sour).status as keyof typeof label] as never));
    expect(line(sour).status).toBe("partial");
    const [a, b] = [0.2, 0.5].map((phr, index) => ({ name: "ab"[index], experiment: rubber(phr, { ...hot, forming: "beaker" }), result: simulate(rubber(phr, { ...hot, forming: "beaker" }), locale) }));
    expect(compareRuns([a, b], locale).why.join(" ")).toContain(tr(locale, "bench.model.product.solidPartCured" as never));
  });
  it("leaves a solid that something else cured, and the example, as cured", () => {
    expect(simulate(benchPresets.find(({ id }) => id === "vulcanized-latex")!.experiment).productLabel).toBe("Cured solid");
    expect(simulate(mix({ pu: 100 }, { humidityPct: 80, cureMinutes: 1440 })).productLabel).toBe("Cured solid");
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
  // Y9: the Lab stands for one set of conditions, a strand pushed out into room air. The Bench is asked at the same ones.
  const both = (parts: Record<string, number>) => ({ lab: analyze(Object.entries(parts).map(([id, pct]) => ({ id, pct }))), bench: simulate(mix(parts, LAB_CONDITIONS)) });
  it.each([0, 0.002, 0.01, 0.02, 0.029, 0.031, 0.05, 0.1, 0.3, 1, 3])("says about water what the Bench says, with %s parts of calcium chloride in a hundred", (salt) => {
    const { lab, bench } = both({ alginate: 3, cacl2: salt, water: 97 - salt });
    expect(lab.water).toBe(bench.water);
    // Y9: it sets when the Bench says, and by its salt only where the salt links it there. Before, the Lab had 1 s of its own for this.
    const links = (bench.events.find(({ id }) => id === "alginate-calcium")?.activity ?? 0) >= SETS_FROM;
    expect(lab.cureSeconds).toBe(bench.setSeconds);
    // Y15: the set time is when the strand is dry (a minute). When the salt makes it hold its shape goes by its own name.
    expect(lab.holdsSeconds).toBe(bench.holdsSeconds);
    expect((lab.holdsSeconds ?? lab.cureSeconds) < 60).toBe(links);
    expect(lab.cure.includes("ionic-bath")).toBe(links);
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
    // Y9: the reason is the Bench's own line for the reaction now, not a second one written for the Lab.
    const stopped = labRun(parts, locale).events.find(({ id }) => id === "alginate-calcium")!;
    expect(stopped.status).not.toBe("happened");
    expect(texts).toContain(reactionLine(stopped, locale));
    expect(texts).toMatch(locale === "es" ? /hay demasiado poco para unir tanto polímero/i : /too little of it to link this much polymer/i);
    expect(texts).not.toMatch(/\{|undefined|NaN/);
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "cacl2", pct: 0.3 }, { id: "water", pct: 96.7 }], locale).checks.map(({ text }) => text).join(" ")).not.toMatch(/too little of it|hay demasiado poco/i);
  });
  it("asks this amount of no other crosslinker", () => {
    // Y6: borax links let go in plenty of water, so PVA with borax dissolves, as on the Bench. Before, this line expected "swells".
    expect(analyze([{ id: "pva", pct: 8 }, { id: "borax", pct: 0.01 }, { id: "water", pct: 91.99 }]).water).toBe("dissolves");
    // Y12: genipin needs hours. In the hour this page stands for, so little of it has linked that water still dissolves the piece;
    // given a day on the Bench, it holds. Before, this line expected "swells" after the hour.
    // C9-14: gelatin swells in cold water and dissolves only warm, linked or not, as the dissolve test says. Before, this line expected "dissolves".
    expect(analyze([{ id: "gelatin", pct: 10 }, { id: "genipin", pct: 0.01 }, { id: "water", pct: 89.99 }]).water).toBe("swells");
    expect(simulate(mix({ gelatin: 10, genipin: 0.01, water: 89.99 }, { ...LAB_CONDITIONS, cureMinutes: 1440 })).water).toBe("swells");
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
const same0 = (at: string, what: string, onLab: unknown, onBench: unknown, differ: string[]) => { if (onLab !== onBench) differ.push(`${at} ${what}: Lab ${JSON.stringify(onLab)}, Bench ${JSON.stringify(onBench)}`); };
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
  // Y9: the Bench is asked at the Lab's conditions, a strand pushed out into room air and left to dry.
  const both = (parts: Record<string, number>) => [lab(parts).water, simulate(mix(parts, LAB_CONDITIONS)).water];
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
    const acid = mix({ alginate: 10, "formic-acid": 10, water: 80 }, { forming: "cast-film", cureMinutes: 1440 });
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
    // C9-14: plain gelatin swells in cold water too (it dissolves from about 35 °C). Before: "dissolves" on both pages.
    expect(both({ gelatin: 10, water: 90 })).toEqual(["swells", "swells"]);
    expect(both({ pva: 8, water: 92 })).toEqual(["dissolves", "dissolves"]);
  });
  it("fibres that only swell do not dissolve, and with nothing to hold them the Lab no longer says they resist", () => {
    // C17: loose fibres are no piece, so neither page gives a water answer for them; the pot test still knows they only swell.
    expect(both({ cnf: 100 })).toEqual(["none", "none"]);
    expect(both({ cnf: 60, water: 40 })).toEqual(["none", "none"]);
    expect(simulate(mix({ cnf: 100 }, LAB_CONDITIONS)).looseWater).toBe("swells");
    expect(both({ "graphene-oxide": 100 })).toEqual(["none", "none"]);
    expect(both({ cnf: 24, "acetic-acid": 76 })).toEqual(["none", "none"]);
    expect(both({ glycerol: 100 })).toEqual(["none", "none"]);
    expect(([{ "graphene-oxide": 100 }, { cnf: 24, "acetic-acid": 76 }, { glycerol: 100 }] as Record<string, number>[]).map((parts) => simulate(mix(parts, LAB_CONDITIONS)).looseWater)).toEqual(["swells", "dissolves", "dissolves"]);
    expect(both({ pva: 5, ethanol: 95 })).toEqual(["dissolves", "dissolves"]);
  });
  it.each(LOCALES)("gives the Bench's line on how fast, and asks for a crosslinker only where there are chains to link, in %s", (locale) => {
    const mixes: Record<string, number>[] = [{ pva: 8, borax: 0.5, water: 91.5 }, { glycerol: 100 }, { alginate: 3, cacl2: 0.3, water: 96.7 }, { gelatin: 10, genipin: 0.5, water: 89.5 }, { cnf: 100 }];
    for (const parts of mixes) {
      const onLab = lab(parts, locale);
      expect(onLab.water).not.toBe("resists");
      expect(onLab.dissolveTime).toBe(simulate(mix(parts, LAB_CONDITIONS), locale).dissolveTime);
    }
    expect(lab({ pva: 8, borax: 0.5, water: 91.5 }, locale).dissolveTime).toBe(tr(locale, "bench.model.water.hoursOrLess"));
    expect(lab({ gelatin: 10, genipin: 0.5, water: 89.5 }, locale).dissolveTime).toBe(tr(locale, "bench.model.water.linkedSwells" as never));
    // Y9: what resists has the Bench's line too. Before, the Lab had a line of its own here on how many years it lasts.
    expect(lab({ pu: 100 }, locale).dissolveTime).toBe(simulate(mix({ pu: 100 }, LAB_CONDITIONS), locale).dissolveTime);
    expect(lab({ pu: 100 }, locale).dissolveTime).toBe(tr(locale, "bench.model.water.noDissolve" as never));
    const noChains = lab({ glycerol: 100 }, locale).checks.map(({ text }) => text);
    expect(noChains).not.toContain(tr(locale, "formula.check.waterDissolves"));
    // Y9: that nothing in it holds is the Bench's red line now.
    expect(lab({ glycerol: 100 }, locale).checks).toContainEqual({ level: "bad", text: tr(locale, "bench.model.warning.noStructure") });
  });
  it("a trace of set alginate does not decide for the whole piece", () => {
    expect(simulate(mix({ pu: 40, alginate: 2, cacl2: 0.5, water: 57.5 })).water).toBe("resists");
    expect(simulate(mix({ alginate: 3, cacl2: 0.3, water: 96.7 })).water).toBe("swells");
    expect(simulate(mix({ pva: 6, alginate: 1, cacl2: 0.3, water: 92.7 })).water).toBe("dissolves");
  });
  it.each(LOCALES)("says of silk pushed out as a thread what the Bench says of it there: it holds in water, in %s", (locale) => {
    // Y9: the Lab stands for the thread, so it says "resists" as the Bench does for a thread. Before, it gave the answer
    // for the mix left to stand and added a line that a thread would hold.
    for (const preset of PRESETS.filter(({ parts }) => parts.some(({ id }) => id.includes("silk")))) {
      const parts = Object.fromEntries(preset.parts.map(({ id, pct }) => [id, pct]));
      expect(both(parts)).toEqual(["resists", "resists"]);
      // Left to stand in a beaker nothing folds it, and the Bench still says so there: water dissolves it, unless genipin has linked it.
      // Y12: genipin on silk needs most of a day for that; after the hour it has hardly begun.
      expect(simulate(mix(parts)).water).toBe("dissolves");
      expect(simulate(mix(parts, { cureMinutes: 1440 })).water).toBe("genipin" in parts ? "resists" : "dissolves");
      const texts = lab(parts, locale).checks.map(({ text }) => text).join(" ");
      expect(texts).not.toContain(tr(locale, "formula.check.waterDissolves"));
      expect(texts).not.toContain(tr(locale, "formula.check.waterDissolvesLinked" as never));
      expect(texts).not.toMatch(/\{|undefined|NaN/);
    }
    expect(PRESETS.filter(({ parts }) => parts.some(({ id }) => id.includes("silk"))).length).toBeGreaterThan(0);
  });
  it("gives the same answer for every one of 3000 mixes made at random", () => {
    const differ: string[] = [];
    const seen = new Set<string>();
    for (const parts of randomLabMixes(3000)) {
      const onLab = lab(parts);
      const onBench = simulate(mix(parts, LAB_CONDITIONS));
      seen.add(onBench.water);
      if (onLab.water !== onBench.water) differ.push(`${JSON.stringify(parts)}: Lab ${onLab.water}, Bench ${onBench.water}`);
      // How fast is one line too. Y9: also for what resists.
      else if (onLab.dissolveTime !== onBench.dissolveTime) differ.push(`${JSON.stringify(parts)}: Lab "${onLab.dissolveTime}", Bench "${onBench.dissolveTime}"`);
    }
    expect(differ).toEqual([]);
    // C17: "none" where no piece was made.
    expect([...seen].sort()).toEqual(["dissolves", "none", "resists", "swells"]);
  });
});

describe("Y8: what lies undissolved is said the same on the Lab and on the Bench", () => {
  const listed = (parts: Record<string, number>) => Object.entries(parts).map(([id, pct]) => ({ id, pct }));
  const lab = (parts: Record<string, number>, locale: Locale = "en") => analyze(listed(parts), locale);
  const lines = (parts: Record<string, number>, locale: Locale = "en") => lab(parts, locale).checks.map(({ text }) => text);
  // Y9: the Lab has no lines of its own for this any more. It shows the Bench's, word for word, so one pattern finds them on both pages.
  // C11-5: two more lines say that something lies undissolved: a dope too thick to pour, and collagen in water that is not sour.
  const LINE = /does not dissolve in this liquid|does not dissolve here|Dry powder: nothing here dissolves|Too little liquid to dissolve|is too sour for|dissolves in: |too thick to pour or spin|Collagen does not dissolve in plain water/;
  const labSays = (parts: Record<string, number>) => lines(parts).filter((text) => LINE.test(text));
  const benchSays = (parts: Record<string, number>) => said(mix(parts, LAB_CONDITIONS)).filter((text) => LINE.test(text));
  const lying = (parts: Record<string, number>) => simulate(mix(parts, LAB_CONDITIONS)).undissolved;
  const name = (id: string, locale: Locale) => localizeIngredient(byId[id], locale).name;

  it("takes dilute acetic acid for the water it is, as the Bench does", () => {
    expect(benchById["acetic-acid"].name).toMatch(/2%/);
    for (const parts of [{ pva: 5, "acetic-acid": 95 }, { gelatin: 5, "acetic-acid": 95 }, { "silk-fibroin": 5, "acetic-acid": 95 }, { "spider-silk": 5, "acetic-acid": 95 }, { alginate: 3, "acetic-acid": 97 }, { "spider-silk": 5, "formic-acid": 95 }] as Record<string, number>[]) {
      expect(labSays(parts)).toEqual([]);
      expect(benchSays(parts)).toEqual([]);
      expect(lab(parts).solid).toBe(true);
      expect(lab(parts).tensileMPa).toBeGreaterThan(0);
    }
  });
  it("still says what really does not dissolve, and it is then no solid", () => {
    for (const [parts, words, liquids] of [
      [{ pva: 5, ethanol: 95 }, /Polyvinyl alcohol \(PVA\) does not dissolve in this liquid/, /Polyvinyl alcohol \(PVA\) dissolves in: Water, Dilute acetic acid \(2%\)\./],
      [{ nylon66: 20, water: 80 }, /Nylon 6,6 does not dissolve in this liquid/, /Nylon 6,6 dissolves in: Hexafluoroisopropanol \(HFIP\), Formic acid\./],
      [{ alginate: 3, "formic-acid": 97 }, /Sodium alginate does not dissolve in this liquid/, /Sodium alginate dissolves in: Water, Dilute acetic acid \(2%\)\./],
      [{ gelatin: 100 }, /Dry powder: nothing here dissolves it/, /Gelatin dissolves in: Water, Dilute acetic acid \(2%\), Formic acid, Hexafluoroisopropanol \(HFIP\)\./],
    ] as [Record<string, number>, RegExp, RegExp][]) {
      // Y9: two lines, the Bench's own: that it lies undissolved, and what would dissolve it. Before, the Lab had one line in other words.
      expect(labSays(parts)).toEqual(benchSays(parts));
      expect(labSays(parts)).toHaveLength(2);
      expect(labSays(parts)[0]).toMatch(words);
      expect(labSays(parts)[1]).toMatch(liquids);
      // The page shows "not a solid" for it, as the Bench does, in place of a strength.
      expect(lab(parts).solid).toBe(false);
      expect(lab(parts).product).toBe("clumps");
    }
  });
  it.each(LOCALES)("says that chitosan needs acid, and more of it where there is too little, in %s", (locale) => {
    const line = tr(locale, "bench.model.warning.chitosanPH");
    expect(line).not.toMatch(/\{|undefined/);
    // 5 parts of the 2 % acid hold 1.7 mmol of acid for the 17 mmol or so of amine groups in 3 g of chitosan.
    for (const parts of [{ chitosan: 3, water: 97 }, { chitosan: 3, "acetic-acid": 5, water: 92 }] as Record<string, number>[]) {
      expect(lines(parts, locale)).toContain(line);
      expect(lying(parts)).toEqual([{ id: "chitosan", why: "notSour" }]);
      expect(benchSays(parts)).toHaveLength(1);
      expect(labSays(parts)).toEqual(benchSays(parts));
    }
    for (const parts of [{ chitosan: 2, "acetic-acid": 98 }, { chitosan: 3, "formic-acid": 2, water: 95 }] as Record<string, number>[]) {
      expect(labSays(parts)).toEqual([]);
      expect(benchSays(parts)).toEqual([]);
    }
    // Where there is too little liquid for it, water is not named as one that would do: plain water does not dissolve it.
    const little = lines({ chitosan: 60, "acetic-acid": 10, "formic-acid": 10, pva: 20 }, locale).find((text) => text.includes(name("chitosan", locale)))!;
    expect(little).toBe(tr(locale, "bench.model.warning.tooLittleLiquid" as never, { ingredient: name("chitosan", locale), liquids: `${name("acetic-acid", locale)}, ${name("formic-acid", locale)}`, percent: 30 }));
  });
  it.each(LOCALES)("says that a mix too sour for alginate leaves alginic acid, not a solution, in %s", (locale) => {
    const sour = { alginate: 3, "formic-acid": 3, water: 94 };
    expect(effectivePH(mix(sour))).toBeLessThan(ALGINIC_PKA);
    expect(lines(sour, locale)).toContain(tr(locale, "bench.model.warning.tooSour" as never, { ingredient: name("alginate", locale) }));
    expect(simulate(mix(sour)).product).toBe("clumps");
    expect(simulate(mix(sour)).undissolved).toEqual([{ id: "alginate", why: "tooSour" }]);
    expect(lying(sour)).toEqual([{ id: "alginate", why: "tooSour" }]);
    expect(benchSays(sour)).toHaveLength(1);
    expect(labSays(sour)).toEqual(benchSays(sour));
    // Iron chloride is sour too, and sets it all the same: that is a gel, and nothing lies undissolved.
    const iron = simulate(mix({ alginate: 2, fecl3: 1, water: 97 }));
    expect(iron.effectivePH).toBeLessThan(ALGINIC_PKA);
    expect(iron.product).toBe("gel");
    expect(iron.undissolved).toEqual([]);
  });
  it.each(LOCALES)("says where the right liquid is there but too little of it, in %s", (locale) => {
    const thick = { pva: 80, water: 20 };
    const liquids = `${name("water", locale)}, ${name("acetic-acid", locale)}`;
    const line = tr(locale, "bench.model.warning.tooLittleLiquid" as never, { ingredient: name("pva", locale), liquids, percent: 30 });
    expect(line).not.toMatch(/\{|undefined/);
    expect(lines(thick, locale)).toContain(line);
    expect(said(mix(thick), locale)).toContain(line);
    expect(lying(thick)).toEqual([{ id: "pva", why: "tooLittle" }]);
    expect(benchSays(thick)).toHaveLength(1);
    // C11-5: this read "60 parts of PVA in 40 of water: no line". That was the missing ceiling: such a mix is a paste.
    // With liquid enough to pour (25 parts in 75) there is no line; at 60 in 40 there is one, the same on both pages.
    expect(labSays({ pva: 25, water: 75 })).toEqual([]);
    expect(benchSays({ pva: 25, water: 75 })).toEqual([]);
    expect(lying({ pva: 60, water: 40 })).toEqual([{ id: "pva", why: "tooThick" }]);
    expect(labSays({ pva: 60, water: 40 })).toHaveLength(1);
    expect(labSays({ pva: 60, water: 40 })).toEqual(benchSays({ pva: 60, water: 40 }));
  });
  it.each(LOCALES)("keeps dry nylon as something that can be melted, and says where the Bench does that, in %s", (locale) => {
    const dry = { nylon66: 100 };
    const line = tr(locale, "bench.model.warning.dissolvesOrMelts" as never, { ingredient: name("nylon66", locale), liquids: `${name("hfip", locale)}, ${name("formic-acid", locale)}`, forming: tr(locale, "bench.model.compare.forming.heatCure"), degrees: 265 });
    expect(line).toContain(tr(locale, "bench.model.compare.forming.heatCure"));
    expect(line).not.toMatch(/\{|undefined/);
    expect(lab(dry, locale).checks).toContainEqual({ level: "warn", text: line });
    expect(said(mix(dry), locale)).toContain(line);
    // Y9: at the Lab's conditions, room air, dry nylon is the powder it is on the Bench there. Before, the Lab gave it the strength of melted nylon.
    expect(lab(dry, locale).solid).toBe(false);
    expect(benchSays(dry)).toHaveLength(2);
    // With "Heat cure" at its melting point it is no powder, and holds.
    const melted = simulate(mix(dry, { forming: "heat-cure", tempC: 270 }));
    expect(melted.undissolved).toEqual([]);
    expect(melted.tensileMPa).toBeGreaterThan(50);
    // What does not melt is not told to.
    expect(lines({ gelatin: 100 }, locale).join(" ")).not.toContain(tr(locale, "bench.model.compare.forming.heatCure"));
  });
  it("gives no strength where the Bench makes clumps of undissolved grains, and one where enough else holds them", () => {
    // Y16: superglue, which cures within the Lab's hour, is what holds the few grains. It was polyurethane, which the
    // model had cured in ten minutes: it takes a day.
    const [mostlyGrains, fewGrains] = [{ pva: 5, pu: 1, ethanol: 94 }, { pva: 1, cyanoacrylate: 5, ethanol: 94 }];
    expect(simulate(mix(mostlyGrains, LAB_CONDITIONS)).product).toBe("clumps");
    expect(labSays(mostlyGrains)).toEqual(benchSays(mostlyGrains));
    expect(labSays(mostlyGrains)).toHaveLength(2);
    expect(lab(mostlyGrains).solid).toBe(false);
    expect(simulate(mix(fewGrains, LAB_CONDITIONS)).product).not.toBe("clumps");
    expect(labSays(fewGrains)).toEqual(benchSays(fewGrains));
    expect(benchSays(fewGrains)[0]).toMatch(/stays as grains inside the rest/);
    expect(lab(fewGrains).solid).toBe(true);
    expect(lab(fewGrains).tensileMPa).toBeGreaterThan(0);
  });
  it("asks no solvent for latex, which is a liquid already", () => {
    for (const parts of [{ latex: 100 }, { latex: 20, water: 80 }, { latex: 60, pu: 40 }] as Record<string, number>[]) {
      expect(labSays(parts)).toEqual([]);
      expect(benchSays(parts)).toEqual([]);
    }
  });
  it("names for each thing liquids that do dissolve it, from the one table the Bench has", () => {
    // Y9: the Lab's own list (`dissolvesIn`) is gone, so there is nothing left to hold in step. What is checked now is the Bench's line itself.
    const liquids = INGREDIENTS.filter(({ role }) => role === "solvent").map(({ id }) => id);
    expect(liquids.length).toBeGreaterThanOrEqual(5);
    const wrong: string[] = [];
    let told = 0;
    for (const { id } of INGREDIENTS.filter(({ role }) => role !== "solvent")) {
      for (const liquid of liquids) {
        const parts = { [id]: 2, [liquid]: 98 };
        if (!(lying(parts) ?? []).some((part) => part.id === id && part.why === "noLiquid")) continue;
        told += 1;
        const line = lines(parts).find((text) => text.startsWith(`${byId[id].name} dissolves in: `));
        if (!line) { wrong.push(`${id} in ${liquid}: no line`); continue; }
        // Each liquid it names does dissolve it, and the one it lies in is not among them.
        const named = liquids.filter((other) => line.includes(byId[other].name));
        if (!named.length || named.includes(liquid)) wrong.push(`${id} in ${liquid}: ${line}`);
        for (const other of named) if ((lying({ [id]: 2, [other]: 98 }) ?? []).some((part) => part.id === id && part.why === "noLiquid")) wrong.push(`${id}: told ${other}, which does not dissolve it`);
      }
    }
    expect(wrong).toEqual([]);
    expect(told).toBeGreaterThan(10);
    expect("dissolvesIn" in byId.chitosan).toBe(false);
  });
  it("says it on the Lab exactly where the Bench says it, for every one of 3000 mixes made at random", () => {
    const differ: string[] = [];
    let named = 0;
    for (const parts of randomLabMixes(3000)) {
      const onLab = labSays(parts);
      const onBench = benchSays(parts);
      if (onLab.length) named += 1;
      const found = (lying(parts) ?? []).map(({ id }) => id);
      if (JSON.stringify(onLab) !== JSON.stringify(onBench)) differ.push(`${JSON.stringify(parts)}: Lab ${JSON.stringify(onLab)}, Bench ${JSON.stringify(onBench)}`);
      // Each thing the Bench finds undissolved is named in a line, and there is no line where it finds none.
      else if (Boolean(onLab.length) !== Boolean(found.length) || found.some((id) => !onLab.some((text) => text.includes(byId[id].name)))) differ.push(`${JSON.stringify(parts)}: Lab ${JSON.stringify(onLab)}, Bench finds ${found.join(", ")}`);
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
    const film = { forming: "cast-film", cureMinutes: 1440 } as const;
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

describe("Y9: the Lab shows the Bench's answer for a strand pushed out into room air", () => {
  const listed = (parts: Record<string, number>) => Object.entries(parts).map(([id, pct]) => ({ id, pct }));
  const strand = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => simulate(mix(parts, { ...LAB_CONDITIONS, ...conditions }), locale);
  const preset = (key: string) => analyze(PRESETS.find(({ nameKey }) => nameKey === key)!.parts);

  it("stands for one set of conditions, and they are the Bench's for a strand in room air", () => {
    expect(LAB_CONDITIONS).toEqual({ ...DEFAULT_CONDITIONS, forming: "extrude-air" });
    expect(LAB_CONDITIONS).toMatchObject({ tempC: 25, atmosphere: "air", cureMinutes: 60 });
  });
  it.each(LOCALES)("states them on the page in one sentence that sends other conditions to the Bench, in %s", (locale) => {
    // Y17: the person chooses how long the strand is left, so the sentence names that time in words ("60 minutes" before,
    // whatever the mix needed). With nothing chosen it is the hour.
    const sentence = labConditionsLine(LAB_CONDITIONS.cureMinutes, locale);
    expect(sentence).toContain("25 °C");
    // C13: the sentence no longer adds "so it has dried right through": a glue that cures has nothing to dry, and after the hour it may still be liquid.
    expect(sentence).toContain(locale === "es" ? "se deja 1 hora." : "left for 1 hour.");
    expect(sentence).not.toMatch(/dried right through|seco del todo/);
    expect(sentence).toMatch(locale === "es" ? /Para otras condiciones, pruébalo en el Banco\.$/ : /For other conditions, test it on the Bench\.$/);
    expect(sentence).not.toMatch(/\{|undefined|NaN/);
    expect(sentence.length).toBeLessThanOrEqual(220);
    for (const key of ["lab.ui.testOnBench", "lab.ui.testOnBenchLong", "formula.check.reaction", "bench.model.summary.strandDried", "bench.model.warning.tooLittleLiquid", "bench.model.warning.tooSour", "bench.model.warning.dissolvesIn", "bench.model.warning.dissolvesOrMelts", "bench.reaction.reason.latexAlcohol", "bench.reaction.mechanism.latexAlcohol"]) {
      expect(tr(locale, key as never)).not.toBe(key);
      expect(tr(locale, key as never).length).toBeLessThanOrEqual(220);
    }
    const page = readFileSync("src/components/LabTool.tsx", "utf8");
    // Y17: one function makes the sentence for the page, the report and the assistant, from the time chosen.
    expect(page).toContain('<p className="small muted" id="lab-conditions">{labConditionsLine(minutes, locale)}</p>');
    expect(page).toMatch(/<Link href=\{benchLink\}[^>]*>\{t\("lab\.ui\.testOnBench"\)\}<\/Link>/);
    // Strength, stretch, toughness and stickiness are not printed for what is not a solid.
    expect(page).toMatch(/t\("bench\.notSolid"\)/);
    expect(readFileSync("src/lib/labReport.ts", "utf8")).toContain("labConditionsLine(result.waitMinutes, locale)");
  });
  it("has a link that opens the Bench with the same mix at these conditions, where the first run gives the same numbers", () => {
    for (const { parts } of PRESETS) {
      const link = labBenchLink(parts)!;
      expect(link.startsWith("/bench#share=")).toBe(true);
      const opened = decodeShare(readShareHash(link.slice("/bench".length))!)!;
      expect(opened.dropped).toEqual([]);
      if (opened.payload.kind !== "bench") throw new Error("not a bench share");
      expect(opened.payload.experiment).toEqual({ parts, conditions: LAB_CONDITIONS });
      const there = simulate(opened.payload.experiment);
      expect(there).toEqual(labRun(parts));
      expect(analyze(parts)).toMatchObject({ tensileMPa: there.tensileMPa, elongationPct: there.elongationPct, tack: there.tack, cureSeconds: there.setSeconds, water: there.water, costPerKg: there.costPerKg });
    }
    // A mix that does not add up to 100, with a trace in it, arrives as it is and gives the same run there.
    const odd = [{ id: "pva", pct: 8 }, { id: "borax", pct: 0.00001 }, { id: "water", pct: 60 }];
    const arrived = decodeShare(readShareHash(labBenchLink(odd)!.slice("/bench".length))!)!.payload;
    if (arrived.kind !== "bench") throw new Error("not a bench share");
    expect(arrived.experiment.parts).toEqual(odd);
    expect(simulate(arrived.experiment)).toEqual(labRun(odd));
    // What the Lab does not know is left out of the link as it is left out of the numbers, and no mix gives no link.
    expect(labBenchLink([])).toBeNull();
    expect(labBenchLink([{ id: "no-such-thing", pct: 50 }])).toBeNull();
  });
  it("shows for every one of 3000 mixes made at random each number and verdict of the Bench run, and its warnings and red lines", () => {
    const differ: string[] = [];
    const products = new Set<string>();
    let notSolid = 0, warned = 0, red = 0, stopped = 0;
    const tip = (key: string, locale: Locale) => tr(locale, key as never);
    // Y17: the strand can be left an hour, a day or four days, and the page shows the Bench's run for each: every
    // mix is held to the Bench at all three (at the hour alone before, which was all the page knew).
    for (const minutes of LAB_TIMES) randomLabMixes(3000).forEach((parts, index) => {
      // Every sixth mix is read in Spanish, so the words are held to the Bench's too.
      const locale: Locale = index % 6 === 5 ? "es" : "en";
      const lab = analyze(listed(parts), locale, minutes);
      const run = simulate(mix(parts, labConditions(minutes)), locale);
      const at = `${JSON.stringify(parts)} left ${minutes} min`;
      same0(at, "waiting time", lab.waitMinutes, minutes, differ);
      const same = (what: string, onLab: unknown, onBench: unknown) => { if (onLab !== onBench) differ.push(`${at} ${what}: Lab ${JSON.stringify(onLab)}, Bench ${JSON.stringify(onBench)}`); };
      same("product", lab.product, run.product);
      same("label", lab.productLabel, run.productLabel);
      same("summary", lab.summary, run.summary);
      same("not a solid", lab.solid, !isNotSolid(run.product));
      same("strength", lab.tensileMPa, run.tensileMPa);
      same("stretch", lab.elongationPct, run.elongationPct);
      same("stickiness", lab.tack, run.tack);
      same("toughness", lab.toughnessMJm3, run.toughnessMJm3);
      same("set time", lab.cureSeconds, run.setSeconds);
      same("hazard wet", lab.wetToxicity, run.wetToxicity);
      same("hazard cured", lab.curedToxicity, run.curedToxicity);
      same("hazard skin", lab.skin, run.skin);
      same("edible", lab.edible, run.edible);
      same("water", lab.water, run.water);
      same("water time", lab.dissolveTime, run.dissolveTime);
      same("breaks down", lab.biodegradable, run.biodegradable);
      same("cost", lab.costPerKg, run.costPerKg);
      same("solids", lab.solidsPct, run.solidsPct);
      // Each warning and red line of the run is on the page, at the same level and in the same words.
      for (const warning of run.warnings) if (!lab.checks.some((check) => check.level === warning.level && check.text === warning.text)) differ.push(`${at} missing: ${warning.text}`);
      // Each reaction that was stopped, or went part of the way, is there with the Bench's reason.
      // Y12: how far the slowest unfinished reaction has come is a line of the run already, so its own line leaves that out.
      for (const event of run.events) {
        const reasons = event.id === run.waitingFor ? event.reasons.slice(1) : event.reasons;
        if (event.status !== "happened" && reasons.length && !lab.checks.some((check) => check.text === reactionLine({ ...event, reasons }, locale))) differ.push(`${at} missing: ${event.id}`);
      }
      // The page has no red line of its own: each one is the run's.
      for (const check of lab.checks) if (check.level === "bad" && !run.warnings.some((warning) => warning.level === "bad" && warning.text === check.text)) differ.push(`${at} red line of its own: ${check.text}`);
      same("red lines", lab.checks.filter(({ level }) => level === "bad").length, run.warnings.filter(({ level }) => level === "bad").length);
      // The tips of the page follow the run's numbers and nothing else.
      const has = (key: string) => lab.checks.some((check) => check.text === tip(key, locale));
      const piece = !isNotSolid(run.product);
      // C15: a mix that has dopamine or mussel protein in it is not told to add them: it gets one of three tips that say why they do not grip.
      same("tip low stickiness", ["lowTack", "lowTackNeedsPH", "lowTackOnWay", "lowTackHas"].filter((key) => has(`formula.check.${key}`)).length === 1, piece && run.tack < 4);
      if (has("formula.check.lowTack") && (parts.dopamine ?? 0) > 0) differ.push(`${at} told to add an adhesive it already has`);
      same("tip on skin", has("formula.check.skin"), run.skin >= 3);
      same("tip on water", has("formula.check.waterDissolves") || has("formula.check.waterDissolvesLinked"), piece && run.water === "dissolves");
      same("tip slow set", lab.checks.some((check) => check.text === tr(locale, "formula.check.slowCure" as never, { time: fmtTime(holdsAfter(run), locale) })), piece && holdsAfter(run) > 30);
      // How it sets is read from the run: nothing is said to set what the run says does not set.
      if (lab.cure.length && !(run.setSeconds > 0)) differ.push(`${at} sets by ${lab.cure.join(", ")} though the Bench gives no set time`);
      if (lab.cure.includes("evaporation") !== Boolean(run.dried && (run.solidsPct ?? 100) < 100 && run.product !== "dangerous")) differ.push(`${at} drying: Lab ${lab.cure.join(", ")}, Bench dried ${run.dried}`);
      for (const check of lab.checks) if (/\{|undefined|NaN/.test(check.text)) differ.push(`${at} unfilled: ${check.text}`);
      // A crosslinker is called idle exactly where it takes part in no reaction of the run.
      const taking = new Set(run.events.flatMap((event) => [...eventParticipantIds(event.id, mix(parts, labConditions(minutes)))]));
      for (const id of Object.keys(parts)) if (byId[id].role === "crosslinker") {
        const name = localizeIngredient(byId[id], locale).name;
        const idle = lab.checks.some((check) => check.text === tr(locale, "formula.check.crosslinkNoMatch" as never, { name, worksOn: reactsWith(id).map((other) => localizeIngredient(byId[other], locale).name).join(", ") }));
        same(`idle ${id}`, idle, !taking.has(id) && run.product !== "dangerous");
      }
      if (minutes !== LAB_TIMES[0]) return;
      products.add(run.product);
      if (!piece) notSolid += 1;
      if (run.warnings.length) warned += 1;
      if (run.warnings.some(({ level }) => level === "bad")) red += 1;
      if (run.events.some(({ status }) => status !== "happened")) stopped += 1;
    });
    expect(differ.slice(0, 20)).toEqual([]);
    expect(differ).toHaveLength(0);
    // The mixes are of every kind: solids and what is none, with warnings, red lines and stopped reactions.
    expect(products.size).toBeGreaterThanOrEqual(5);
    for (const count of [notSolid, warned, red, stopped]) expect(count).toBeGreaterThan(100);
  });
  it("keeps the numbers of its presets near what is known of the real materials", () => {
    // Dried PVA film: 40 to 80 MPa, and it stretches far less than the wet slime does (from memory).
    const slime = preset("formula.preset.slime");
    // Y15: borax makes it hold its shape after 10 s, and it is the dried strand of these numbers after a minute. Before, the set time was the 10 s.
    expect(slime).toMatchObject({ solid: true, water: "dissolves", cureSeconds: 60, holdsSeconds: 10 });
    expect(slime.tensileMPa).toBeGreaterThanOrEqual(40);
    expect(slime.tensileMPa).toBeLessThanOrEqual(80);
    expect(slime.elongationPct).toBeLessThan(250);
    expect(slime.tack).toBeLessThan(4);
    // Polyurethane rubber: 20 to 50 MPa at 400 to 600 %. Y16: that is after the day its cure takes in the air. After
    // the Lab's hour it is still a paste, where the model had it cured in ten minutes.
    expect(preset("formula.preset.rubber")).toMatchObject({ solid: false, cureSeconds: 86400 });
    const rubber = simulate({ parts: PRESETS.find(({ nameKey }) => nameKey === "formula.preset.rubber")!.parts, conditions: { ...LAB_CONDITIONS, cureMinutes: 1440 } });
    expect(rubber.tensileMPa).toBeGreaterThanOrEqual(20);
    // C10-6: 55, where 50 stood. The example holds two parts of nanofibre, and a filler now adds what published
    // films show (16 % here; it was 8 % by a rule with no source): 51.2 MPa, which fibre-filled polyurethane reaches.
    expect(rubber.tensileMPa).toBeLessThanOrEqual(55);
    expect(rubber.elongationPct).toBeGreaterThan(400);
    expect(rubber.elongationPct).toBeLessThan(600);
    expect(rubber).toMatchObject({ wetToxicity: 2, water: "resists", setSeconds: 86400 });
    expect(preset("formula.preset.rubber")).toMatchObject({ wetToxicity: 2, skin: 2 });
    // A strand of silk made by people, not drawn out afterwards: tens to a few hundred MPa. A spider's own thread has about 1,000.
    for (const key of ["formula.preset.silkAdhesive", "formula.preset.budgetSilk"]) {
      const silk = preset(key);
      expect(silk.tensileMPa).toBeGreaterThan(50);
      expect(silk.tensileMPa).toBeLessThan(300);
      expect(silk.elongationPct).toBeLessThan(40);
      expect(silk).toMatchObject({ solid: true, water: "resists", edible: false });
      expect(silk.cure).toContain("shear");
    }
    // Cast flat with no pull on it, silk is far weaker still, and the Bench says so where that is chosen.
    const spider = { "spider-silk": 20, water: 80 };
    expect(strand(spider, { forming: "cast-film", cureMinutes: 1440 }).tensileMPa).toBeLessThan(strand(spider).tensileMPa / 2);
  });
  it("lets a thin strand dry where it lands once it has had the time, and not before", () => {
    const thin = { pva: 10, water: 90 };
    expect(strand(thin)).toMatchObject({ product: "solid", uncured: true, dried: true, setSeconds: 60, tensileMPa: 60, solidsPct: 10 });
    // Half a minute is not enough for water to leave it.
    expect(strand(thin, { cureMinutes: 0.5 })).toMatchObject({ product: "solution", setSeconds: 60 });
    expect(strand(thin, { cureMinutes: 0.5 }).dried).toBeUndefined();
    // A liquid that leaves faster needs 20 s.
    expect(strand({ pib: 20, ethanol: 80 }, { cureMinutes: 0.5 })).toMatchObject({ product: "solid", setSeconds: 20 });
    // Left in a beaker it stays the solution it is.
    expect(simulate(mix(thin)).product).toBe("solution");
    // What gels first holds its shape when it gelled, and is dry all the same after the hour.
    // Y15: its set time is when it is that dry strand. Before, it was the 5 s.
    expect(strand({ alginate: 2, cacl2: 1, water: 97 })).toMatchObject({ product: "solid", setSeconds: 60, holdsSeconds: 5, water: "swells" });
    expect(strand({ alginate: 2, cacl2: 1, water: 97 }).uncured).toBeUndefined();
    // Glue that has not cured does not dry into a solid, and with nothing to hold it nothing does.
    expect(strand({ pu: 60, ethanol: 40 }, { atmosphere: "nitrogen", humidityPct: 0 }).product).not.toBe("solid");
    expect(strand({ glycerol: 10, water: 90 }).product).toBe("nothing");
  });
  it.each(LOCALES)("says of a strand that linked and dried what happened to it, not that heat made it, in %s", (locale) => {
    // Y12: genipin needs its time. Before, its links were counted in full after an hour. Y16: that time is a day, not four hours.
    const run = strand({ gelatin: 10, genipin: 0.5, water: 89.5 }, { cureMinutes: 1500 }, locale);
    expect(run.product).toBe("solid");
    expect(run.summary).toBe(tr(locale, "bench.model.summary.strandDried" as never));
    expect(strand({ gelatin: 10, genipin: 0.5, water: 89.5 }, {}, locale)).toMatchObject({ product: "solid", partCured: true, summary: tr(locale, "bench.model.summary.solidStillCuring" as never) });
    expect(run.summary).not.toBe(tr(locale, "bench.model.summary.solid"));
    // In the oven the old line still stands.
    expect(simulate(benchPresets.find(({ id }) => id === "vulcanized-latex")!.experiment, locale).summary).toBe(tr(locale, "bench.model.summary.solid"));
  });
  it("gives a dried piece the stickiness of what is left of it", () => {
    // One part of sticky gum in four of alcohol is as sticky as the gum once the alcohol has gone.
    expect(strand({ pib: 20, ethanol: 80 }).tack).toBe(benchById.pib.tack);
    expect(simulate(mix({ pva: 10, water: 90 }, { forming: "cast-film", cureMinutes: 1440 })).tack).toBe(benchById.pva.tack);
    // While the liquid is in it, it is as thin as the liquid makes it.
    expect(simulate(mix({ pva: 10, water: 90 })).tack).toBeLessThan(1);
  });
  it("keeps the stretch and stickiness of slime for the wet slime", () => {
    const slime = { pva: 8, borax: 0.5, water: 91.5 };
    // C10-13: 277 %, where 400 stood whatever the borax. This slime holds twice the borax that ties all the chains
    // (0.03 to 1 of PVA), so it is stiffer and tears earlier; with just that much it stretches the 400 %.
    expect(simulate(mix(slime))).toMatchObject({ product: "slime", elongationPct: 277.13 });
    expect(simulate(mix({ pva: 8, borax: 0.24, water: 91.76 }))).toMatchObject({ product: "slime", elongationPct: 400 });
    for (const forming of ["extrude-air", "cast-film"] as const) {
      const dry = simulate(mix(slime, { forming, cureMinutes: 1440 }));
      expect(dry.dried).toBe(true);
      expect(dry.elongationPct).toBeLessThan(benchById.pva.elongationPct!);
      expect(dry.tack).toBeLessThan(benchById.pva.tack + 0.01);
    }
  });
  it("calls polyurethane glue harmful on both pages, and gives cured polyurethane no more than its own strength", () => {
    // Y16: the glue is given the day it needs to cure.
    const glue = strand({ pu: 100 }, { cureMinutes: 1440 });
    expect(glue.wetToxicity).toBe(benchById.pu.toxicity);
    expect(glue.wetToxicity).toBe(2);
    expect(analyze(listed({ pu: 100 })).wetToxicity).toBe(2);
    expect(glue.tensileMPa).toBe(benchById.pu.tensileMPa);
    expect(simulate(mix({ pu: 100 }, { humidityPct: 90, cureMinutes: 1440 })).tensileMPa).toBeLessThanOrEqual(benchById.pu.tensileMPa!);
  });
  it("calls a mix as sour as vinegar mild on skin, and one at pH 2 or below still a burn", () => {
    const vinegar = strand({ pva: 10, "acetic-acid": 90 });
    expect(vinegar.effectivePH).toBeGreaterThan(2);
    expect(vinegar.effectivePH).toBeLessThanOrEqual(3);
    expect(vinegar.skin).toBe(1);
    expect(analyze(listed({ pva: 10, "acetic-acid": 90 })).skin).toBe(1);
    const strong = strand({ pva: 10, "formic-acid": 20, water: 70 });
    expect(strong.effectivePH).toBeLessThanOrEqual(2);
    expect(strong.skin).toBe(3);
    const onLab = analyze(listed({ pva: 10, "formic-acid": 20, water: 70 })).checks;
    expect(onLab).toContainEqual({ level: "warn", text: tr("en", "formula.check.skin" as never) });
    // The red line there is the Bench's own.
    expect(onLab.filter(({ level }) => level === "bad")).toEqual(strong.warnings.filter(({ level }) => level === "bad"));
    expect(onLab.filter(({ level }) => level === "bad")).toHaveLength(1);
    // Strong lye is as it was.
    expect(strand({ pva: 10, "sodium-hydroxide": 5, water: 85 }).skin).toBe(3);
  });
  it("leaves superglue that met water in the pot as the lumps it is, on both pages", () => {
    const wetGlue = { cyanoacrylate: 50, water: 50 };
    expect(strand(wetGlue).product).toBe("clumps");
    expect(analyze(listed(wetGlue))).toMatchObject({ solid: false, product: "clumps" });
    expect(analyze(listed(wetGlue)).checks).toContainEqual({ level: "bad", text: tr("en", "bench.model.warning.cyanoacrylate") });
    expect(analyze(listed({ cyanoacrylate: 100 }))).toMatchObject({ solid: true, cure: ["anionic"] });
  });
  it.each(LOCALES)("tells of a reaction that was stopped in the Bench's words, and of a crosslinker with nothing to link, in %s", (locale) => {
    const silk = analyze(PRESETS.find(({ nameKey }) => nameKey === "formula.preset.silkAdhesive")!.parts, locale);
    const stopped = labRun(PRESETS.find(({ nameKey }) => nameKey === "formula.preset.silkAdhesive")!.parts, locale).events.find(({ id }) => id === "catechol-oxidation")!;
    // C17: air oxidises the dopamine at any pH, only slowly at pH 7: the reaction is under way, not stopped.
    expect(stopped.status).toBe("partial");
    // How far it has come is said once, in the run's own line: the reaction's line carries the rest of its reasons.
    expect(silk.checks).toContainEqual({ level: "warn", text: reactionLine({ ...stopped, reasons: stopped.reasons.slice(1) }, locale) });
    expect(reactionLine(stopped, locale)).toContain(tr(locale, "bench.reaction.status.partial" as never));
    // In vinegar it is over a thousand times slower: that one is stopped, and told in the Bench's words too.
    const sour = [{ id: "spider-silk", pct: 20 }, { id: "dopamine", pct: 2 }, { id: "acetic-acid", pct: 78 }];
    const blocked = labRun(sour, locale).events.find(({ id }) => id === "catechol-oxidation")!;
    expect(blocked.status).toBe("blocked");
    expect(analyze(sour, locale).checks).toContainEqual({ level: "warn", text: reactionLine(blocked, locale) });
    expect(reactionLine(blocked, locale)).toContain(tr(locale, "bench.reaction.status.blocked" as never));
    expect(reactionLine(stopped, locale)).not.toMatch(/\{|undefined/);
    const idle = (parts: Record<string, number>) => analyze(listed(parts), locale).checks.some(({ text }) => text === tr(locale, "formula.check.crosslinkNoMatch" as never, { name: localizeIngredient(byId.borax, locale).name, worksOn: localizeIngredient(byId.pva, locale).name }));
    expect(idle({ gelatin: 10, borax: 1, water: 89 })).toBe(true);
    expect(idle({ pva: 8, borax: 0.5, water: 91.5 })).toBe(false);
  });
  it("asks the Bench what each crosslinker reacts with, and keeps no list of its own for it", () => {
    expect(reactsWith("borax")).toEqual(["pva"]);
    expect(reactsWith("cacl2").sort()).toEqual(["alginate", "latex"]);
    expect(reactsWith("genipin").sort()).toEqual(["chitosan", "gelatin", "silk-fibroin"]);
    expect(reactsWith("glutaraldehyde").sort()).toEqual(["chitosan", "dopamine", "gelatin", "silk-fibroin"]);
    // Each one named does take part in a reaction with it on the Bench.
    for (const linker of ["borax", "cacl2", "genipin", "glutaraldehyde"]) for (const other of reactsWith(linker)) {
      const pair = mix({ [linker]: 1, [other]: 10, water: 89 }, LAB_CONDITIONS);
      expect(simulate(pair).events.some(({ id }) => eventParticipantIds(id, pair).has(linker) && eventParticipantIds(id, pair).has(other))).toBe(true);
    }
    expect(readFileSync("src/lib/ingredients.ts", "utf8")).not.toMatch(/crosslinks|dissolvesIn/);
    // The preset made with genipin is not told that its genipin has nothing to react with.
    const budget = analyze(PRESETS.find(({ nameKey }) => nameKey === "formula.preset.budgetSilk")!.parts).checks.map(({ text }) => text).join(" ");
    expect(budget).not.toMatch(/Genipin has nothing to react with/);
    expect(budget).toMatch(/Genipin protein crosslinking — partial: .*silk fibroin has few amine groups/);
  });
  it.each(LOCALES)("lets genipin and glutaraldehyde link silk fibroin, lightly, in %s", (locale) => {
    for (const [linker, reaction] of [["genipin", "genipin-amine"], ["glutaraldehyde", "glutaraldehyde-amine"]] as const) {
      // Given four days: genipin on silk needs that long (Y16; it was 20 hours, and a day was given).
      const day = { cureMinutes: 5760 };
      const silk = event(mix({ "silk-fibroin": 10, [linker]: 0.5, water: 89.5 }, day), reaction, locale)!;
      expect(silk).toMatchObject({ status: "partial", activity: 0.2 });
      expect(silk.reasons).toContain(tr(locale, "bench.reaction.reason.fewAmines" as never));
      // Gelatin, rich in amine groups, is linked in full as before, and half of each lies between.
      const gelatin = event(mix({ gelatin: 10, [linker]: 0.5, water: 89.5 }, day), reaction, locale)!;
      expect(gelatin).toMatchObject({ status: "happened", activity: 1 });
      expect(gelatin.reasons).not.toContain(tr(locale, "bench.reaction.reason.fewAmines" as never));
      expect(event(mix({ gelatin: 5, "silk-fibroin": 5, [linker]: 0.5, water: 89.5 }, day), reaction, locale)!.activity).toBe(0.6);
      // Spider silk made by people has next to no lysine: nothing is claimed for it.
      expect(event(mix({ "spider-silk": 10, [linker]: 0.5, water: 89.5 }), reaction, locale)).toBeUndefined();
    }
  });
  it.each(LOCALES)("does not say that water dissolves silk which other links hold, in %s", (locale) => {
    const loose = tr(locale, "bench.model.warning.silk");
    const held = tr(locale, "bench.model.warning.silkHeld" as never);
    expect(held).not.toBe("bench.model.warning.silkHeld");
    // Linked by an enzyme, by genipin or by glutaraldehyde, unfolded silk is a weak gel that water does not dissolve.
    for (const linkers of [{ hrp: 0.1, "hydrogen-peroxide": 0.1 }, { tyrosinase: 0.1 }, { genipin: 0.5 }, { glutaraldehyde: 0.5 }] as Record<string, number>[]) {
      const used = Object.values(linkers).reduce((sum, pct) => sum + pct, 0);
      // Given a day, which genipin needs on silk (Y12).
      const run = simulate(mix({ "silk-fibroin": 10, ...linkers, water: 90 - used }, { cureMinutes: 1440 }), locale);
      expect(run.water).not.toBe("dissolves");
      const texts = run.warnings.map(({ text }) => text);
      expect(texts).toContain(held);
      expect(texts).not.toContain(loose);
      const sheets = run.events.find(({ id }) => id === "silk-beta-sheet")!;
      expect(sheets.reasons).toEqual([tr(locale, "bench.reaction.reason.silkNoTriggerHeld" as never)]);
      expect(sheets.reasons.join(" ")).not.toMatch(locale === "es" ? /el agua la disuelve/ : /water dissolves it/);
    }
    // With nothing to hold it, water does dissolve it, and the line still says so.
    const alone = simulate(mix({ "silk-fibroin": 10, water: 90 }), locale);
    expect(alone.water).toBe("dissolves");
    expect(alone.warnings.map(({ text }) => text)).toContain(loose);
    expect(alone.events.find(({ id }) => id === "silk-beta-sheet")!.reasons).toEqual([tr(locale, "bench.reaction.reason.silkNoTrigger" as never)]);
  });
});

describe("Y10: three things the pages did not say", () => {
  const listed = (parts: Record<string, number>) => Object.entries(parts).map(([id, pct]) => ({ id, pct }));
  const latexEvent = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => event(mix(parts, conditions), "latex-cure", locale)!;
  it.each(LOCALES)("lets alcohol clump latex once it is a third of the liquid around the rubber, in %s", (locale) => {
    for (const alcohol of ["ethanol", "methanol", "hfip"]) {
      const half = latexEvent({ latex: 50, [alcohol]: 50 }, {}, locale);
      expect(half).toMatchObject({ status: "happened", activity: 1 });
      // Y13: the amount is an estimate, and the reason now says so.
      expect(half.reasons).toEqual([tr(locale, "bench.reaction.reason.latexAlcohol" as never), tr(locale, "bench.reaction.reason.latexAlcoholRough" as never)]);
      expect(half.mechanism).toBe(tr(locale, "bench.reaction.mechanism.latexAlcohol" as never));
      expect(simulate(mix({ latex: 50, [alcohol]: 50 })).product).toBe("clumps");
    }
    // Latex is about 40 parts of water in 100: 5 parts of alcohol in 95 of latex is an eighth of the liquid, and does nothing.
    expect(latexEvent({ latex: 95, ethanol: 5 })).toMatchObject({ status: "blocked", activity: 0 });
    expect(latexEvent({ latex: 20, water: 60, ethanol: 20 }).activity).toBe(0);
    // It comes on with the amount, without a jump.
    const by = (ethanol: number) => latexEvent({ latex: 100 - ethanol, ethanol }).activity;
    expect(by(14)).toBe(0);
    expect(by(20)).toBeGreaterThan(0);
    expect(by(20)).toBeLessThan(by(25));
    expect(by(40)).toBe(1);
    // Other liquids that are no alcohols leave it alone, and glycerol is not counted.
    expect(latexEvent({ latex: 50, glycerol: 50 }).activity).toBe(0);
    // Pushed into a bath of alcohol it comes out as a thread, as it does in a bath of acid.
    expect(simulate(mix({ latex: 100 }, { forming: "extrude-bath", bathId: "ethanol" })).product).toBe(simulate(mix({ latex: 100 }, { forming: "extrude-bath", bathId: "acetic-acid" })).product);
    // On the Lab it is the same run.
    expect(analyze(listed({ latex: 50, ethanol: 50 }), locale)).toMatchObject({ solid: false, product: "clumps" });
    expect(analyze(listed({ latex: 100 }), locale).solid).toBe(true);
  });
  it.each(LOCALES)("says of PVA with too little water that the water is too little, not that nothing dissolves it, in %s", (locale) => {
    const thick = mix({ pva: 80, water: 20 });
    const texts = said(thick, locale);
    expect(texts).not.toContain(tr(locale, "bench.model.warning.dryPowder"));
    expect(texts).not.toContain(tr(locale, "bench.model.warning.notDissolved", { ingredient: localizeIngredient(byId.pva, locale).name }));
    expect(texts.join(" ")).toMatch(locale === "es" ? /Hay muy poco líquido para disolver/ : /Too little liquid to dissolve Polyvinyl alcohol \(PVA\)/);
    expect(texts.join(" ")).not.toMatch(/\{|undefined|NaN/);
    expect(simulate(thick).product).toBe("clumps");
    // With no liquid at all it is a dry powder still, and one that no liquid here dissolves is told so.
    expect(said(mix({ pva: 100 }), locale)).toContain(tr(locale, "bench.model.warning.dryPowder"));
    expect(said(mix({ pva: 10, ethanol: 90 }), locale)).toContain(tr(locale, "bench.model.warning.notDissolved", { ingredient: localizeIngredient(byId.pva, locale).name }));
  });
  it("dissolves gelatin in formic acid, and in HFIP, as threads of it are spun", () => {
    for (const liquid of ["formic-acid", "hfip"]) {
      expect(simulate(mix({ gelatin: 15, [liquid]: 85 })).undissolved).toEqual([]);
      expect(simulate(mix({ gelatin: 15, [liquid]: 85 }, { forming: "cast-film", cureMinutes: 1440 }))).toMatchObject({ product: "film", tensileMPa: benchById.gelatin.tensileMPa });
      expect(analyze(listed({ gelatin: 15, [liquid]: 85 }))).toMatchObject({ solid: true });
    }
    // Alcohol still does not dissolve it.
    expect(simulate(mix({ gelatin: 15, ethanol: 85 })).undissolved).toEqual([{ id: "gelatin", why: "noLiquid" }]);
  });
});

describe("Y12: what was not given its time has not happened yet", () => {
  const listed = (parts: Record<string, number>) => Object.entries(parts).map(([id, pct]) => ({ id, pct }));
  const at = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => simulate(mix(parts, conditions), locale);
  const mixedAndLeft = (seconds: number, locale: Locale) => tr(locale, "bench.model.time.mixedAndLeft" as never, { time: fmtTime(seconds, locale) });
  const gel = { gelatin: 10, genipin: 0.5, water: 89.5 };

  it.each(LOCALES)("counts the links of a slow crosslinker in step with the time, and says how far it has come, in %s", (locale) => {
    // Y16: genipin needs a day on gelatin, not four hours (Solorio et al. 2010: half the links after 4.8 h, about 90 %
    // after a day). With five minutes of mixing and an hour left, 65 minutes of 1440 have gone by.
    // Y15: links form fast at first, so that is 13 % of them, not the 5 % of a straight line.
    // (With four hours it read progress 0.556, activity 0.585, 56 %.)
    const hour = at(gel, {}, locale);
    const linking = hour.events.find(({ id }) => id === "genipin-amine")!;
    expect(linking).toMatchObject({ status: "partial", progress: 0.126, activity: 0.133 });
    expect(linking.reasons[0]).toBe(tr(locale, "bench.model.reason.notFinished" as never, { given: mixedAndLeft(3900, locale), percent: 13, time: fmtTime(86400, locale) }));
    expect(hour.warnings.map(({ text }) => text)).toContain(tr(locale, "bench.model.warning.notFinished" as never, { reaction: linking.name, given: mixedAndLeft(3900, locale), percent: 13, time: fmtTime(86400, locale) }));
    expect(hour.warnings.map(({ text }) => text).join(" ")).not.toMatch(/\{|undefined|NaN/);
    // Given the time, it has finished, and nothing more is said.
    for (const minutes of [1435, 1500, 2880]) {
      const done = at(gel, { cureMinutes: minutes }, locale);
      expect(done.events.find(({ id }) => id === "genipin-amine")).toMatchObject({ status: "happened", activity: 1 });
      expect(done.events.find(({ id }) => id === "genipin-amine")!.progress).toBeUndefined();
      expect(done.warnings.map(({ text }) => text).join(" ")).not.toMatch(locale === "es" ? /Sin terminar/ : /Not finished/);
    }
  });
  it("gives the strength, stretch and water answer of the piece as it is at that time", () => {
    const after = (minutes: number) => at(gel, { cureMinutes: minutes });
    // Y16: the same shares of genipin's time as before, which is now a day and was four hours (60 min then, 385 now).
    const strengths = [60, 180, 385, 720, 1435, 2880].map((minutes) => after(minutes).tensileMPa);
    for (let index = 1; index < strengths.length; index += 1) expect(strengths[index]).toBeGreaterThanOrEqual(strengths[index - 1]);
    // Y15: at 27 % of its time it has 56 % of its links, so it is nearer its full strength than on a straight line (below 0.7 of it before).
    expect(strengths[2]).toBeLessThan(strengths[4] * 0.75);
    expect(strengths[2]).toBeGreaterThan(strengths[4] * 0.7);
    expect(strengths[4]).toBe(strengths[5]);
    // The more links, the less it stretches.
    expect(after(385).elongationPct).toBeGreaterThan(after(1440).elongationPct);
    // Hardly linked, water still dissolves it: with enough links it only swells.
    // Y15: that is the mix just stirred for a moment. After 5 + 5 minutes it has an eighth of its links already (it dissolved then before).
    expect(at(gel, { cureMinutes: 0, mixMinutes: 1 }).water).toBe("dissolves");
    expect(after(385).water).toBe("swells");
    // The time it needs is told whether or not it was given.
    // Y15: early on it is still a liquid, and it gels well before a straight line would have it.
    // Y16: a day in place of four hours, so twelve minutes, an hour and thirty hours in place of two, five and 300 minutes.
    expect(at({ chitosan: 3, "acetic-acid": 50, water: 46, genipin: 1 }, { cureMinutes: 12 })).toMatchObject({ product: "solution", setSeconds: 86400 });
    expect(at({ chitosan: 3, "acetic-acid": 50, water: 46, genipin: 1 }, { cureMinutes: 60 })).toMatchObject({ product: "gel", setSeconds: 86400 });
    expect(at({ chitosan: 3, "acetic-acid": 50, water: 46, genipin: 1 }, { cureMinutes: 1800 })).toMatchObject({ product: "gel", setSeconds: 86400 });
  });
  it.each(LOCALES)("does not count links that have hardly begun in a strand left an hour, on the Bench or in the Lab, in %s", (locale) => {
    // The case of Y12: genipin on silk fibroin needs days (96 hours since Y16; 20 hours before).
    const budget = PRESETS.find(({ nameKey }) => nameKey === "formula.preset.budgetSilk")!.parts;
    const without = budget.filter(({ id }) => id !== "genipin");
    const strand = labRun(budget, locale);
    const linking = strand.events.find(({ id }) => id === "genipin-amine")!;
    // Y15: links form fast at first. Y16: 65 minutes of 96 hours is 3 % of the links on the curve (15 % of 20 hours before), of the few that silk can make.
    expect(linking.progress).toBeCloseTo(shareDone(3900, 345600), 3);
    expect(linking.progress).toBe(0.033);
    expect(linking.activity).toBeLessThan(0.04);
    const day = simulate({ parts: budget, conditions: { ...LAB_CONDITIONS, cureMinutes: 5760 } }, locale);
    expect(day.events.find(({ id }) => id === "genipin-amine")!.activity).toBe(0.2);
    // Its stretch is nearer that of the strand with no genipin at all than that of the linked one.
    // With 3 % of the links it has hardly moved from the strand with no genipin.
    const [now, none, linked] = [strand.elongationPct, labRun(without, locale).elongationPct, day.elongationPct];
    expect(Math.abs(now - none) * 2).toBeLessThan(Math.abs(now - linked));
    expect(Math.abs(now - none)).toBeGreaterThan(0);
    // The Lab shows the line, and the same numbers.
    const onLab = analyze(budget, locale);
    const line = strand.warnings.find(({ text }) => text.startsWith(locale === "es" ? "Sin terminar" : "Not finished"))!;
    expect(line.text).toContain(locale === "es" ? "96,0 h" : "96.0 h");
    expect(line.text).toMatch(/ 3 %/);
    expect(onLab.checks).toContainEqual(line);
    expect(onLab.elongationPct).toBe(strand.elongationPct);
    expect(onLab.cure).not.toContain("covalent");
    // Left to stand, water dissolves the silk after an hour and no longer after four days (a day, before Y16).
    expect(at(Object.fromEntries(budget.map(({ id, pct }) => [id, pct])), {}).water).toBe("dissolves");
    expect(at(Object.fromEntries(budget.map(({ id, pct }) => [id, pct])), { cureMinutes: 5760 }).water).toBe("resists");
  });
  it("gives what is mixed in the pot the mixing time too, and what a bath or the air sets off only the time it was left", () => {
    const beads = { alginate: 2, cacl2: 1, water: 97 };
    // Stirred for five minutes, alginate with calcium has gelled before anyone waits.
    expect(at(beads, { cureMinutes: 0 })).toMatchObject({ product: "gel" });
    expect(at(beads, { cureMinutes: 0 }).events.find(({ id }) => id === "alginate-calcium")).toMatchObject({ status: "happened", activity: 1 });
    // Looked at the moment it is poured together, it has not.
    const atOnce = at(beads, { cureMinutes: 0, mixMinutes: 0 });
    expect(atOnce.product).toBe("solution");
    expect(atOnce.events.find(({ id }) => id === "alginate-calcium")).toMatchObject({ status: "blocked", activity: 0, progress: 0 });
    expect(atOnce.events.find(({ id }) => id === "alginate-calcium")!.reasons[0]).toBe(tr("en", "bench.model.reason.noTimeYet" as never, { time: fmtTime(5, "en") }));
    expect(atOnce.warnings.map(({ text }) => text)).toContain(tr("en", "bench.model.warning.notStarted" as never, { reaction: atOnce.events.find(({ id }) => id === "alginate-calcium")!.name, time: fmtTime(5, "en") }));
    // A bath sets the thread off when it gets there, however long the dope was stirred.
    const bath = { forming: "extrude-bath", bathId: "cacl2" } as const;
    expect(at({ alginate: 8, water: 92 }, { ...bath, cureMinutes: 0, mixMinutes: 30 }).product).toBe("solution");
    expect(at({ alginate: 8, water: 92 }, { ...bath, cureMinutes: 1 }).product).toBe("fiber");
    // What goes off at once needs no time at all.
    expect(at({ "sodium-metal": 5, water: 95 }, { cureMinutes: 0, mixMinutes: 0 }).product).toBe("dangerous");
    // Slime is slime after the stirring.
    expect(at({ pva: 8, borax: 0.5, water: 91.5 }, { cureMinutes: 0 }).product).toBe("slime");
  });
  it("lets a glue that cures in the air be as strong as it has cured", () => {
    const strand = (minutes: number, humidityPct = 50) => at({ pu: 100 }, { forming: "extrude-air", cureMinutes: minutes, humidityPct });
    // Y16: in half-damp air polyurethane needs a day (Jowat: full strength after about 24 h), where the model had ten
    // minutes. The times below are the same shares of it as before: 72, 144, 576 and 1440 minutes for 0.5, 1, 4 and 10.
    // Stirring in the pot does not start it: the air does.
    // Y15: fast at first. At a twentieth of its time 14 % of the links are there and it still flows; at a tenth 26 %
    // and it holds; at four tenths 70 % and 33 MPa.
    expect(strand(60).product).toBe("solution");
    expect(strand(72).product).toBe("solution");
    expect(strand(72).events.find(({ id }) => id === "pu-moisture-cure")!.progress).toBe(0.139);
    expect(strand(144)).toMatchObject({ product: "solid", partCured: true, tensileMPa: 12.3 });
    expect(strand(144).events.find(({ id }) => id === "pu-moisture-cure")!.progress).toBe(0.259);
    expect(strand(576)).toMatchObject({ product: "solid", tensileMPa: 33.1, setSeconds: 86400 });
    expect(strand(1440)).toMatchObject({ product: "solid", tensileMPa: benchById.pu.tensileMPa, setSeconds: 86400 });
    expect(strand(2880).tensileMPa).toBe(benchById.pu.tensileMPa);
    expect(strand(1440).warnings.map(({ text }) => text).join(" ")).not.toMatch(/Not finished/);
    // In damp air it is faster.
    // C3: the time goes with the moisture in the air: 24 h × 50 / 90 = 13.3 h (14.4 h and 40.9 MPa by a single step at 70 % before).
    expect(strand(576, 90)).toMatchObject({ tensileMPa: 41.9, setSeconds: 48000 });
    // Y16: superglue in the air holds after some twenty seconds and is at its strength after ten minutes (Henkel's data
    // sheet: 15 to 30 s to hold, 5 min before handling). The model had 2 s for all of it.
    const glue = (minutes: number) => at({ cyanoacrylate: 100 }, { forming: "extrude-air", cureMinutes: minutes });
    expect(glue(0).product).not.toBe("adhesive");
    expect(glue(0).warnings.map(({ text }) => text).join(" ")).toMatch(/has not started yet; about 95 % of its links form in 10 min/);
    expect(glue(0.25).product).not.toBe("adhesive");
    expect(glue(0.5).product).toBe("adhesive");
    expect(glue(1).tensileMPa).toBeLessThan(benchById.cyanoacrylate.tensileMPa! / 2);
    expect(glue(5).tensileMPa).toBeGreaterThan(benchById.cyanoacrylate.tensileMPa! * 0.7);
    expect(glue(10)).toMatchObject({ product: "adhesive", tensileMPa: benchById.cyanoacrylate.tensileMPa, setSeconds: 600 });
  });
  it.each(LOCALES)("makes no film of a cast layer before it has dried, and says how long that takes, in %s", (locale) => {
    const layer = { pva: 10, water: 90 };
    const cast = (conditions: Partial<Conditions> = {}) => at(layer, { forming: "cast-film", ...conditions }, locale);
    // Y16: with water in it, a cast layer takes a day at 25 °C in half-damp air (published films are dried for a day or
    // two). The model had two hours, so every time here is twelve times what it was.
    const wet = cast();
    expect(wet).toMatchObject({ product: "solution", stillWet: 86400, setSeconds: 86400 });
    expect(wet.dried).toBeUndefined();
    expect(wet.warnings.map(({ text }) => text)).toContain(tr(locale, "bench.model.warning.filmStillWet" as never, { given: fmtTime(3600, locale), time: fmtTime(86400, locale) }));
    expect(cast({ cureMinutes: 120 }).product).toBe("solution");
    const dry = cast({ cureMinutes: 1440 });
    expect(dry).toMatchObject({ product: "film", dried: true, tensileMPa: benchById.pva.tensileMPa, setSeconds: 86400 });
    expect(dry.stillWet).toBeUndefined();
    expect(dry.warnings.map(({ text }) => text).join(" ")).not.toMatch(locale === "es" ? /Sigue mojado/ : /Still wet/);
    // Warm air dries it sooner and damp air later, as the vapour pressure of water and the room left in the air have it.
    expect(cast({ tempC: 60, cureMinutes: 360 })).toMatchObject({ product: "film" });
    expect(cast({ tempC: 60 }).setSeconds).toBeLessThan(12 * 1800);
    expect(cast({ tempC: 10 }).stillWet).toBeGreaterThan(2 * 86400);
    expect(cast({ cureMinutes: 1440, humidityPct: 90 })).toMatchObject({ product: "solution", stillWet: 432000 });
    expect(cast({ cureMinutes: 1440, humidityPct: 0 }).setSeconds).toBe(43200);
    // C14: in air that can take no more water it does not dry at all, and the result says so in place of a drying
    // time (before: a finite time, as if air at 99.9 % humidity).
    expect(cast({ humidityPct: 100, cureMinutes: 14400 })).toMatchObject({ product: "solution" });
    expect(cast({ humidityPct: 100 }).stillWet).toBeUndefined();
    expect(cast({ humidityPct: 100 }).warnings.map(({ text }) => text)).toContain(tr(locale, "bench.model.warning.saturatedAir" as never));
    expect(cast({ humidityPct: 100 }).warnings.map(({ text }) => text).join(" ")).not.toMatch(/Infinity|NaN|undefined|\{/);
    // A liquid that leaves faster than water needs four hours (20 minutes before Y16), and damp air does not hold it back.
    const gum = (conditions: Partial<Conditions>) => at({ zein: 20, ethanol: 80 }, { forming: "cast-film", ...conditions }, locale);
    expect(gum({ cureMinutes: 240, humidityPct: 90 })).toMatchObject({ product: "film", setSeconds: 14400 });
    expect(gum({ cureMinutes: 10 }).stillWet).toBe(14400);
    // With no liquid in it there is nothing to wait for.
    expect(at({ pib: 100 }, { forming: "cast-film", cureMinutes: 0 }, locale).product).toBe("film");
  });
  it.each(LOCALES)("says of a strand that is still wet that it is, in %s", (locale) => {
    const thin = { pva: 10, water: 90 };
    const strand = (conditions: Partial<Conditions>) => at(thin, { forming: "extrude-air", ...conditions }, locale);
    const wet = strand({ cureMinutes: 0.5 });
    expect(wet).toMatchObject({ product: "solution", stillWet: 60, setSeconds: 60 });
    expect(wet.warnings.map(({ text }) => text)).toContain(tr(locale, "bench.model.warning.strandStillWet" as never, { given: fmtTime(30, locale), time: fmtTime(60, locale) }));
    expect(strand({ cureMinutes: 1 })).toMatchObject({ product: "solid", dried: true });
    // In very damp air it takes ten times as long.
    expect(strand({ cureMinutes: 5, humidityPct: 95 })).toMatchObject({ product: "solution", stillWet: 600 });
    expect(strand({ cureMinutes: 10, humidityPct: 95 }).product).toBe("solid");
    // The Lab's own conditions are as before: a minute to dry, an hour given.
    expect(labRun(listed(thin), locale)).toMatchObject({ product: "solid", setSeconds: 60 });
    expect(labRun(listed(thin), locale).stillWet).toBeUndefined();
  });
  it("does not count the time twice where a rule reckons with it already, and leaves the oven as it was", () => {
    const whey = { "whey-protein": 15, water: 85 };
    const oven = (minutes: number) => at(whey, { forming: "heat-cure", tempC: 90, cureMinutes: minutes });
    expect(oven(5).events.find(({ id }) => id === "heat-gel")).toMatchObject({ activity: 0.5 });
    expect(oven(5).events.find(({ id }) => id === "heat-gel")!.progress).toBeUndefined();
    expect(oven(20).events.find(({ id }) => id === "heat-gel")).toMatchObject({ status: "happened", activity: 1 });
    const rubber = benchPresets.find(({ id }) => id === "vulcanized-latex")!.experiment;
    expect(simulate(rubber).events.every(({ progress }) => progress === undefined)).toBe(true);
    expect(simulate(rubber).product).toBe("solid");
  });
  it("follows the time for enzymes, for gelatin and for latex in the same way", () => {
    const enzyme = { gelatin: 40, water: 58, transglutaminase: 2 };
    const linked = (minutes: number) => at(enzyme, { cureMinutes: minutes }).events.find(({ id }) => id === "transglutaminase")!;
    // Y16: at 25 °C the enzyme needs 5.6 h here (da Silva et al. 2014: 3.5 h at 37 °C), where the model had 101 minutes.
    // Y15: 25 minutes of that is 20 % of the links on the curve (52 % of the 101 minutes before).
    // C17: on the smooth temperature curve the enzyme runs at 23 % of its best at 25 °C (44 % on the straight line): 7.7 h, and 15 % after 25 minutes.
    expect(linked(20).progress).toBe(0.151);
    expect(linked(20).activity).toBeLessThan(linked(60).activity);
    // C17: 56 % after two hours (67 % on the straight temperature line).
    expect(linked(120).progress).toBe(0.558);
    expect(linked(600).progress).toBeUndefined();
    // Gelatin sets on standing, in half an hour: the stirring does not count for it.
    const jelly = (minutes: number) => at({ gelatin: 10, water: 90 }, { cureMinutes: minutes }).events.find(({ id }) => id === "gelatin-thermogel")!;
    expect(jelly(10)).toMatchObject({ status: "partial", progress: 0.632 });
    expect(jelly(30)).toMatchObject({ status: "happened", activity: 1 });
    // Latex soured in the pot needs ten minutes to clot through.
    const clot = (minutes: number) => at({ latex: 90, "acetic-acid": 10 }, { cureMinutes: minutes, mixMinutes: 0 }).events.find(({ id }) => id === "latex-cure")!;
    expect(clot(2)).toMatchObject({ status: "partial", progress: 0.451 });
    expect(clot(10).progress).toBeUndefined();
  });
  it("lets links that form by a chemical reaction go faster when warm: twice as fast for every 10 °C", () => {
    const needs = (parts: Record<string, number>, id: string, conditions: Partial<Conditions>) => {
      const run = at(parts, { cureMinutes: 0, mixMinutes: 0.01, ...conditions });
      return { seconds: run.setSeconds, reaction: run.events.find((item) => item.id === id)! };
    };
    // Y16: genipin on chitosan: a day at 25 °C, half a day at 35 °C, six hours at 45 °C, and longer in the cold
    // (four hours, two and one before: the rule of twice as fast for every 10 °C is the same).
    const chitosan = { chitosan: 3, "acetic-acid": 50, water: 46, genipin: 1 };
    expect(needs(chitosan, "genipin-amine", { tempC: 25 }).seconds).toBe(86400);
    // C4: genipin now follows its measured activation energy (63 to 68 kJ/mol, Nickerson et al.): 2.4 times as fast
    // for every 10 °C near room temperature, where the general rule of twice as fast gave 12 h, 6 h and 34 h here.
    expect(needs(chitosan, "genipin-amine", { tempC: 35 }).seconds).toBe(36652.7);
    expect(needs(chitosan, "genipin-amine", { tempC: 45 }).seconds).toBeCloseTo(86400 * genipinWarmth(45), 0);
    expect(needs(chitosan, "genipin-amine", { tempC: 45 }).seconds / 3600).toBeCloseTo(4.56, 1);
    expect(needs(chitosan, "genipin-amine", { tempC: 20 }).seconds / 3600).toBeCloseTo(37.7, 0);
    // So the same time brings it further when warm, and the piece is stronger for it.
    // Y16: 385 minutes are the share of a day that an hour was of four hours.
    const hour = (tempC: number) => at(gel, { tempC, cureMinutes: 385 });
    // Y15: 2.3 times as fast at 37 °C. On the curve that is 85 % of the links against 56 % (more than twice as many on a straight line before).
    // C4: 2.8 times as fast at 37 °C by genipin's own activation energy: 90 % of the links.
    expect(hour(25).events.find(({ id }) => id === "genipin-amine")!.progress).toBe(0.556);
    expect(hour(37).events.find(({ id }) => id === "genipin-amine")!.progress).toBe(0.895);
    expect(hour(37).tensileMPa).toBeGreaterThan(hour(25).tensileMPa);
    expect(hour(45).events.find(({ id }) => id === "genipin-amine")).toMatchObject({ status: "happened", activity: 1 });
    // Y16: polyurethane in the air: a day at 25 °C, half a day at 35 °C, four days at 5 °C (ten, five and forty minutes
    // before). Never more than four times slower. 576 minutes are the share of a day that four minutes were of ten.
    const glue = (tempC: number) => at({ pu: 100 }, { forming: "extrude-air", cureMinutes: 576, tempC });
    expect([5, 25, 35].map((tempC) => glue(tempC).setSeconds)).toEqual([345600, 86400, 43200]);
    // C18: no flat stretch any more: at 0 °C it is 5.7 times slower than at 25 °C (it stopped at four times).
    expect(glue(0).setSeconds).toBe(488752.2);
    // Y15: in the cold it holds with a quarter of its links; at half that time it still flows.
    expect([5, 25, 35].map((tempC) => glue(tempC).tensileMPa)).toEqual([12.3, 33.1, 43.1]);
    expect(at({ pu: 100 }, { forming: "extrude-air", cureMinutes: 288, tempC: 5 }).product).toBe("solution");
    // Glutaraldehyde too. Enzymes keep their own best temperature, and ions, gelatin and drying their own rules.
    const fixed = { gelatin: 10, glutaraldehyde: 0.5, water: 89.5 };
    // Y16: looked at after 7.2 s, the share of glutaraldehyde's hour that 0.6 s was of its five minutes.
    expect(needs(fixed, "glutaraldehyde-amine", { tempC: 45, mixMinutes: 0.12 }).reaction.progress! / needs(fixed, "glutaraldehyde-amine", { tempC: 25, mixMinutes: 0.12 }).reaction.progress!).toBeCloseTo(4, 1);
    expect(needs({ alginate: 2, cacl2: 1, water: 97 }, "alginate-calcium", { tempC: 45 }).seconds).toBe(needs({ alginate: 2, cacl2: 1, water: 97 }, "alginate-calcium", { tempC: 25 }).seconds);
    expect(needs({ pva: 8, borax: 0.5, water: 91.5 }, "borax-pva", { tempC: 45 }).seconds).toBe(needs({ pva: 8, borax: 0.5, water: 91.5 }, "borax-pva", { tempC: 25 }).seconds);
  });
  it.each(LOCALES)("keeps warm gelatin a liquid until the links that would hold it have formed, in %s", (locale) => {
    // Y16: at 37 °C gelatin alone is a liquid. Genipin needs 10.4 h there (1.7 h before): after twenty minutes it has
    // not linked enough to hold it. Y15: on the curve an eighth of the links are there after half an hour, and they hold it.
    const warm = (minutes: number) => at(gel, { tempC: 37, mixMinutes: 0, cureMinutes: minutes }, locale);
    expect(warm(30).product).toBe("gel");
    // C4: genipin needs 8.6 h at 37 °C by its own activation energy (10.4 h by the general rule before), so the links
    // hold the gelatin after twenty minutes already: the early look is at fifteen.
    const early = warm(15);
    expect(early.events.find(({ id }) => id === "genipin-amine")!.activity).toBeLessThan(SETS_FROM);
    expect(early.events.find(({ id }) => id === "gelatin-thermogel")).toMatchObject({ status: "blocked", activity: 0, reasons: [tr(locale, "bench.reaction.reason.hotGelatin")] });
    expect(early.product).toBe("solution");
    // Once enough of them have, they hold it, as before.
    const later = warm(120);
    expect(later.product).toBe("gel");
    expect(later.events.find(({ id }) => id === "gelatin-thermogel")!.reasons).toContain(tr(locale, "bench.reaction.reason.gelCrosslinks"));
    // Cold gelatin sets by itself, with or without them.
    expect(at(gel, { tempC: 20, mixMinutes: 0, cureMinutes: 30 }, locale).product).toBe("gel");
  });
  it("leaves nothing unfinished, and no number or word broken, in mixes made at random", () => {
    const broken: string[] = [];
    randomLabMixes(400).forEach((parts, index) => {
      for (const forming of ["beaker", "extrude-air", "cast-film"] as const) {
        // Given four days at room conditions everything has had its time: the slowest, genipin on silk, needs 96 hours
        // (Y16: it was 20 hours, and a day was given).
        const day = simulate(mix(parts, { forming, cureMinutes: 5760 }));
        // C17: all but the dopamine, which air oxidises ten times more slowly for each pH unit below 9: about a month at pH 7.
        if (day.stillWet !== undefined || day.events.some(({ id, progress }) => progress !== undefined && !(id === "catechol-oxidation" && day.effectivePH < 8.9))) broken.push(`${JSON.stringify(parts)} ${forming}: not finished after four days`);
        for (const minutes of [0, 0.2, 3, 60]) {
          const locale: Locale = index % 2 ? "es" : "en";
          const run = simulate(mix(parts, { forming, cureMinutes: minutes }), locale);
          const words = [run.summary, run.productLabel, ...run.warnings.map(({ text }) => text), ...run.events.flatMap(({ reasons }) => reasons)].join(" ");
          if (/\{|undefined|NaN|Infinity/.test(words)) broken.push(`${JSON.stringify(parts)} ${forming} ${minutes}: ${words.match(/.{0,30}(\{|undefined|NaN|Infinity).{0,30}/)?.[0]}`);
          for (const value of [run.tensileMPa, run.elongationPct, run.tack, run.setSeconds, run.toughnessMJm3]) if (!Number.isFinite(value) || value < 0) broken.push(`${JSON.stringify(parts)} ${forming} ${minutes}: ${value}`);
          // What has not finished is never told as having happened, and each such reaction says so first.
          for (const event of run.events) if (event.progress !== undefined && (event.status === "happened" || event.progress >= 1 || !event.reasons.length)) broken.push(`${JSON.stringify(parts)} ${forming} ${minutes}: ${event.id}`);
          // A piece that is still wet is no film and no dry solid.
          if (run.stillWet !== undefined && (run.product === "film" || run.dried)) broken.push(`${JSON.stringify(parts)} ${forming} ${minutes}: wet and dry at once`);
          // Whatever is unfinished or wet is said in a line of the result.
          if ((run.stillWet !== undefined || run.events.some(({ progress }) => progress !== undefined)) && run.product !== "dangerous" && !run.warnings.some(({ text }) => /Not finished|No time given|Still wet|Sin terminar|Sin tiempo|Sigue mojado/.test(text))) broken.push(`${JSON.stringify(parts)} ${forming} ${minutes}: nothing said`);
        }
      }
    });
    expect(broken.slice(0, 10)).toEqual([]);
  });
  it.each(LOCALES)("has its lines in both languages with the same blanks, short enough for the page, in %s", (locale) => {
    for (const key of ["bench.model.warning.notFinished", "bench.model.warning.notStarted", "bench.model.warning.filmStillWet", "bench.model.warning.strandStillWet", "bench.model.reason.notFinished", "bench.model.reason.noTimeYet", "bench.model.time.mixedAndLeft"]) {
      const text = tr(locale, key as never, { reaction: "R", given: "1.0 h", percent: 5, time: "20.0 h" });
      expect(text).not.toBe(key);
      expect(text).not.toMatch(/\{/);
      expect(text.length).toBeLessThanOrEqual(220);
    }
    // The old line said the numbers were for when it has set: it is gone.
    expect(readFileSync("src/lib/i18n/messages/bench.ts", "utf8")).not.toMatch(/stillSetting|The numbers are for when it has set/);
  });
});

describe("Y12: what the pages say of a piece that is not finished", () => {
  it.each(LOCALES)("calls a solid whose cure was cut short partly cured, in %s", (locale) => {
    // Y16: polyurethane needs a day, so 576 and 1440 minutes stand where 4 and 10 did.
    const strand = (minutes: number) => simulate(mix({ pu: 100 }, { forming: "extrude-air", cureMinutes: minutes }), locale);
    expect(strand(576)).toMatchObject({ product: "solid", partCured: true, waitingFor: "pu-moisture-cure", productLabel: tr(locale, "bench.model.product.solidPartCured"), summary: tr(locale, "bench.model.summary.solidStillCuring" as never) });
    expect(strand(576).summary).not.toBe("bench.model.summary.solidStillCuring");
    expect(strand(1440).partCured).toBeUndefined();
    expect(strand(1440).waitingFor).toBeUndefined();
    expect(strand(1440).productLabel).not.toBe(tr(locale, "bench.model.product.solidPartCured"));
    // Rubber short of sulfur keeps its own words.
    // C9-3: given the ten hours that sulfur alone needs at 140 °C. After the half hour that stood here the cure is
    // not finished either, and the summary says that first.
    const rubber = simulate(mix({ latex: 99.6, sulfur: 0.4 }, { forming: "heat-cure", tempC: 140, cureMinutes: 600 }), locale);
    expect(rubber.partCured).toBe(true);
    expect(rubber.summary).toBe(tr(locale, "bench.model.summary.solidPartCured"));
  });
  it.each(LOCALES)("says once on the Lab how far the slowest reaction has come, in %s", (locale) => {
    const budget = PRESETS.find(({ nameKey }) => nameKey === "formula.preset.budgetSilk")!.parts;
    const run = labRun(budget, locale);
    expect(run.waitingFor).toBe("genipin-amine");
    const texts = analyze(budget, locale).checks.map(({ text }) => text);
    // Y16: 96 hours, where it was 20.
    const needs = fmtTime(345600, locale);
    expect(texts.filter((text) => text.includes(needs))).toHaveLength(1);
    // The reaction's own line keeps what else there is to say of it.
    const genipin = run.events.find(({ id }) => id === "genipin-amine")!;
    expect(texts).toContain(reactionLine({ ...genipin, reasons: genipin.reasons.slice(1) }, locale));
    expect(texts.join(" ")).toContain(tr(locale, "bench.reaction.reason.fewAmines" as never));
  });
});

describe("Y11: the Lab shows how far the Bench trusts the run, and what it has no rule for", () => {
  it("carries the Bench's confidence and its list, mix by mix", () => {
    let lower = 0;
    let listed = 0;
    randomLabMixes(400).forEach((parts, index) => {
      const locale: Locale = index % 2 ? "es" : "en";
      const list = Object.entries(parts).map(([id, pct]) => ({ id, pct }));
      const [lab, run] = [analyze(list, locale), labRun(list, locale)];
      expect(lab.confidence).toBe(run.confidence);
      expect(lab.notModelled).toEqual(run.notModelled);
      if (lab.confidence < 1) lower += 1;
      if (lab.notModelled.length) listed += 1;
    });
    expect(lower).toBeGreaterThan(5);
    expect(listed).toBeGreaterThan(5);
  });
  it.each(LOCALES)("prints them in the Lab's report as the Bench's report does, in %s", (locale) => {
    // C10-16: polyurethane with a gum the model has no rule for. It was polyurethane alone, which lost 15 points
    // for having nothing to react with: that was the quirk (a plain film of one polymer read 85 %, with a pinch of
    // filler 100 %).
    const parts = [{ id: "pu", pct: 80 }, { id: "pib", pct: 20 }];
    const lab = analyze(parts, locale);
    expect(lab.confidence).toBeLessThan(1);
    expect(lab.notModelled.length).toBeGreaterThan(0);
    const limits = (sections: { heading: string; rows?: string[][]; bullets?: string[] }[]) => sections.find(({ heading }) => heading === tr(locale, "report.modelLimits"));
    const mine = limits(formulaReport(parts, lab, undefined, locale).sections)!;
    const experiment = { parts, conditions: LAB_CONDITIONS };
    const theirs = limits(benchReport(experiment, simulate(experiment, locale), undefined, undefined, locale).sections)!;
    expect(mine).toBeDefined();
    expect(mine).toEqual(theirs);
    expect(mine.rows).toEqual([[tr(locale, "report.confidence"), `${Math.round(lab.confidence * 100)}%`]]);
    expect(mine.bullets).toEqual(lab.notModelled);
  });
  it("shows them on the page with the Bench's own words", () => {
    const page = readFileSync("src/components/LabTool.tsx", "utf8");
    expect(page).toContain("benchConfidenceLine(result.confidence, Math.round(result.confidence * 100), locale)");
    for (const key of ["bench.notModelled", "bench.noUnmodelled", "bench.confidenceNote"]) expect(page).toContain(`t("${key}")`);
    expect(page).toContain("result.notModelled.map(");
    // The same three texts, and the same line, as the Bench's page.
    const bench = readFileSync("src/components/BenchTool.tsx", "utf8");
    for (const key of ["bench.notModelled", "bench.noUnmodelled", "bench.confidenceNote"]) expect(bench).toContain(`t("${key}")`);
    expect(benchConfidenceLine(0.85, 85, "en")).toBe("High confidence · 85%");
  });
  it.each(LOCALES)("gives the density as a rough figure from the ingredients, and says that it is one, in %s", (locale) => {
    // The Bench's model has no density. Volumes are added up: mass over the sum of mass / density.
    expect(analyze([{ id: "pu", pct: 100 }], locale).densityCured).toBeCloseTo(byId.pu.density, 6);
    const two = analyze([{ id: "gelatin", pct: 30 }, { id: "glycerol", pct: 10 }, { id: "water", pct: 60 }], locale);
    expect(labRun([{ id: "gelatin", pct: 30 }, { id: "glycerol", pct: 10 }, { id: "water", pct: 60 }]).dried).toBe(true);
    expect(two.densityCured).toBeCloseTo(40 / (30 / byId.gelatin.density + 10 / byId.glycerol.density), 6);
    // It lies between the lightest and the heaviest part, below their plain average by weight.
    expect(two.densityCured).toBeLessThan((30 * byId.gelatin.density + 10 * byId.glycerol.density) / 40);
    expect(two.densityCured).toBeGreaterThan(Math.min(byId.gelatin.density, byId.glycerol.density));
    // Where the run says the piece still holds its liquid, the liquid is counted in.
    let wet = 0;
    for (const parts of randomLabMixes(300)) {
      const list = Object.entries(parts).map(([id, pct]) => ({ id, pct }));
      const run = labRun(list);
      const density = analyze(list).densityCured;
      expect(Number.isFinite(density) && density > 0.5 && density < 3, JSON.stringify(parts)).toBe(true);
      if (run.dried || !list.some(({ id }) => byId[id].role === "solvent") || !list.some(({ id }) => byId[id].role !== "solvent")) continue;
      wet += 1;
      const total = list.reduce((sum, { pct }) => sum + pct, 0);
      expect(density, JSON.stringify(parts)).toBeCloseTo(total / list.reduce((sum, { id, pct }) => sum + pct / byId[id].density, 0), 6);
    }
    expect(wet).toBeGreaterThan(0);
    const label = tr(locale, "report.densityCured");
    expect(label).toMatch(locale === "es" ? /aproximada, de los ingredientes/ : /rough, from the ingredients/);
    const report = formulaReport([{ id: "pu", pct: 100 }], analyze([{ id: "pu", pct: 100 }], locale), undefined, locale);
    expect(JSON.stringify(report.sections)).toContain(label);
  });
});

describe("Y13: an estimate is called one, and a preset is what its name says", () => {
  it.each(LOCALES)("says that the amount of alcohol that clumps latex is a rough estimate, in %s", (locale) => {
    const rough = tr(locale, "bench.reaction.reason.latexAlcoholRough" as never);
    const little = tr(locale, "bench.reaction.reason.latexAlcoholLittle" as never);
    expect(rough).toMatch(locale === "es" ? /estimación aproximada/ : /rough estimate/);
    expect(little).toMatch(locale === "es" ? /estimación aproximada/ : /rough estimate/);
    const latex = (parts: Record<string, number>, conditions: Partial<Conditions> = {}) => event(mix(parts, conditions), "latex-cure", locale)!;
    // Enough alcohol in the mix to clump it.
    const clumped = latex({ latex: 50, ethanol: 50 });
    expect(clumped.status).toBe("happened");
    expect(clumped.reasons).toEqual([tr(locale, "bench.reaction.reason.latexAlcohol"), rough]);
    expect(latex({ latex: 80, hfip: 20 }).reasons).toContain(rough);
    // Too little: the answer hangs on the same estimate, so it is said there too.
    const loose = latex({ latex: 90, ethanol: 5, water: 5 });
    expect(loose).toMatchObject({ status: "blocked", activity: 0 });
    expect(loose.reasons).toEqual([little]);
    // The Lab shows the same line.
    expect(analyze([{ id: "latex", pct: 50 }, { id: "ethanol", pct: 50 }], locale).checks.map(({ text }) => text).join(" ") + labRun([{ id: "latex", pct: 50 }, { id: "ethanol", pct: 50 }], locale).events.flatMap(({ reasons }) => reasons).join(" ")).toContain(rough);
    expect(analyze([{ id: "latex", pct: 90 }, { id: "ethanol", pct: 5 }, { id: "water", pct: 5 }], locale).checks.map(({ text }) => text).join(" ")).toContain(little);
    // A bath of alcohol has no amount to estimate, and acid, salt or sulfur need no such note.
    expect(latex({ latex: 100 }, { forming: "extrude-bath", bathId: "ethanol" }).reasons).toEqual([tr(locale, "bench.reaction.reason.latexAlcohol")]);
    for (const parts of [{ latex: 90, "acetic-acid": 10 }, { latex: 95, cacl2: 5 }, { latex: 95, sulfur: 3, ethanol: 2 }, { latex: 100 }] as Record<string, number>[]) {
      expect(latex(parts).reasons.join(" "), JSON.stringify(parts)).not.toMatch(/rough estimate|estimación aproximada/);
    }
  });
  it.each(LOCALES)("names and describes each Lab preset as what it is at the Lab's conditions, in %s", (locale) => {
    const preset = (key: string) => PRESETS.find(({ nameKey }) => nameKey === key)!;
    for (const { nameKey, aboutKey, parts } of PRESETS) {
      for (const key of [nameKey, aboutKey]) {
        expect(tr(locale, key)).not.toBe(key);
        expect(tr(locale, key).length).toBeLessThanOrEqual(220);
        expect(tr(locale, key)).not.toMatch(/\{|undefined|NaN/);
      }
      // Y16: all are a solid after the Lab's hour but the polyurethane, which needs a day in the air (see below).
      expect(analyze(parts, locale).solid).toBe(nameKey !== "formula.preset.rubber");
    }
    // Y17: each example brings the waiting time that suits it, and at that time every one of them is a finished solid.
    expect(PRESETS.map(({ minutes }) => minutes)).toEqual([60, 1440, 60, 5760]);
    for (const { parts, minutes } of PRESETS) {
      expect(analyze(parts, locale, minutes).solid).toBe(true);
      // C17: but for the dopamine in the silk strand, which with no base needs about a month: its description says so.
      expect(labRun(parts, locale, minutes).waitingFor).toBe(parts.some(({ id }) => id === "dopamine") ? "catechol-oxidation" : undefined);
    }
    // PVA with borax: a dried strand here, slime in a beaker, and the words say both.
    const slime = preset("formula.preset.slime");
    expect(labRun(slime.parts)).toMatchObject({ product: "solid", dried: true, water: "dissolves" });
    expect(labRun(slime.parts).tensileMPa).toBeGreaterThan(10);
    expect(simulate({ parts: slime.parts, conditions: DEFAULT_CONDITIONS }).product).toBe("slime");
    expect(tr(locale, slime.nameKey)).toMatch(locale === "es" ? /^Hilo de slime seco/ : /^Dried slime strand/);
    expect(tr(locale, slime.aboutKey)).toMatch(locale === "es" ? /En un vaso, en el Banco, la misma mezcla es slime/ : /In a beaker on the Bench the same mix is stretchy slime/);
    // Y16: polyurethane is cured by the air's moisture in a day (the model had ten minutes, and the text said so). After
    // the Lab's hour it is a paste with an eighth of its links, and the name and the words say that. Left a day it is
    // strong, tacky, and stretches to several times its length.
    const paste = labRun(preset("formula.preset.rubber").parts);
    expect(paste).toMatchObject({ product: "solution", setSeconds: 86400, waitingFor: "pu-moisture-cure" });
    expect(paste.events.find(({ id }) => id === "pu-moisture-cure")!.progress).toBe(0.117);
    const rubber = simulate({ parts: preset("formula.preset.rubber").parts, conditions: { ...LAB_CONDITIONS, cureMinutes: 1440 } });
    expect(rubber.product).toBe("solid");
    expect(rubber.events.find(({ id }) => id === "pu-moisture-cure")!.activity).toBeGreaterThan(0.5);
    expect(rubber.tensileMPa).toBeGreaterThan(20);
    expect(rubber.elongationPct).toBeGreaterThan(300);
    expect(rubber.tack).toBeGreaterThan(5);
    // It is not called a fibre: the page itself says the strand is still liquid when it lands.
    expect(tr(locale, "formula.preset.rubber")).not.toMatch(/fiber|fibra/i);
    // Y17: the example is left the day it needs, so its name and words are those of the cured strand, and they say
    // what it would be after the hour (before, the page could only show the paste, and the words were about that).
    expect(tr(locale, "formula.preset.rubber")).toMatch(locale === "es" ? /un día para curar/ : /left a day to cure/);
    expect(tr(locale, "formula.presetAbout.rubber")).toMatch(locale === "es" ? /se deja un día: entonces es un hilo fuerte, elástico y pegajoso\. Tras una hora aún sería una pasta pegajosa/ : /is left a day: by then it is a strong, stretchy, tacky strand\. After one hour it would still be a sticky paste/);
    expect(tr(locale, "formula.presetAbout.rubber")).not.toMatch(locale === "es" ? /diez minutos/ : /ten minutes/);
    // Silk with dopamine: strong and hardly sticky, since the dopamine does not set without a base. It is not called an adhesive.
    const silk = labRun(preset("formula.preset.silkAdhesive").parts);
    expect(silk.tensileMPa).toBeGreaterThan(100);
    expect(silk.tack).toBeLessThan(3);
    // C17: the dopamine is not stopped at pH 7, only very slow: under way, with about 1 % done after the hour.
    expect(silk.events.find(({ id }) => id === "catechol-oxidation")).toMatchObject({ status: "partial" });
    expect(silk.events.find(({ id }) => id === "catechol-oxidation")!.progress).toBeLessThan(0.02);
    expect(tr(locale, "formula.preset.silkAdhesive")).not.toMatch(/^Silk adhesive|^Adhesivo/);
    expect(tr(locale, "formula.presetAbout.silkAdhesive")).toMatch(locale === "es" ? /apenas pega/ : /hardly sticky/);
    // Fibroin with genipin: the silk has folded, the genipin has hardly begun.
    const budget = labRun(preset("formula.preset.budgetSilk").parts);
    expect(budget.events.find(({ id }) => id === "silk-beta-sheet")).toMatchObject({ status: "happened" });
    // Y16: 3 % of its links after the hour, of the four days it needs on silk (15 % of 20 hours before), and the text says so.
    expect(budget.events.find(({ id }) => id === "genipin-amine")!.progress).toBe(0.033);
    // Y17: the example is left the four days genipin needs on silk, by when it has finished, and the words say both.
    const done = labRun(preset("formula.preset.budgetSilk").parts, locale, preset("formula.preset.budgetSilk").minutes);
    expect(done.waitingFor).toBeUndefined();
    expect(done.events.find(({ id }) => id === "genipin-amine")!.progress).toBeUndefined();
    expect(tr(locale, "formula.presetAbout.budgetSilk")).toMatch(locale === "es" ? /se deja cuatro días y entonces ha terminado\. Tras una hora apenas ha empezado \(cerca del 3 %\)/ : /is left four days: by then it has finished\. After one hour it has barely begun \(about 3 %\)/);
  });
  it("shows the description on the Lab page while the mix is still the preset", () => {
    const page = readFileSync("src/components/LabTool.tsx", "utf8");
    expect(page).toContain("{presetAbout && <p className=\"small muted\">{t(presetAbout)}</p>}");
    expect(page).toMatch(/JSON\.stringify\(chosenPreset\.parts\.map\(.*=== JSON\.stringify\(parts\.map\(/);
  });
});

describe("Y4: the assistant is told no strength, stretch or stickiness for what is not a solid", () => {
  const source = readFileSync("src/components/AssistantTool.tsx", "utf8");
  it.each(LOCALES)("says so in words, for the Lab's mix and for the Bench's, in %s", (locale) => {
    // Superglue stirred into water goes off in lumps: there is no piece to pull on.
    const lumps = analyze([{ id: "cyanoacrylate", pct: 50 }, { id: "water", pct: 50 }], locale);
    expect(lumps.solid).toBe(false);
    const told = assistantNumbersLine(lumps, true, locale);
    expect(told).toBe(tr(locale, "bench.assistant.notSolid" as never, { product: lumps.productLabel }));
    expect(told).toContain(lumps.productLabel);
    expect(told).not.toMatch(/MPa|\d|\{|undefined|NaN/);
    for (const parts of [{ pva: 2, water: 98 }, { "sodium-metal": 5, water: 95 }, { water: 100 }] as Record<string, number>[]) {
      const run = simulate(mix(parts), locale);
      expect(isNotSolid(run.product)).toBe(true);
      expect(assistantNumbersLine(run, false, locale)).toBe(tr(locale, "bench.assistant.notSolid" as never, { product: run.productLabel }));
    }
  });
  it("still gives the numbers of a solid, and of a weak gel more than 0.0", () => {
    // Y16: a dried PVA strand. It was polyurethane, which the model had cured within the Lab's hour: it takes a day.
    const strand = analyze([{ id: "pva", pct: 10 }, { id: "water", pct: 90 }]);
    expect(strand.solid).toBe(true);
    expect(assistantNumbersLine(strand, true, "en")).toBe(tr("en", "assistant.state.estimatedResults", { strength: strand.tensileMPa.toFixed(1), stretch: strand.elongationPct.toFixed(1), toughness: strand.toughnessMJm3.toFixed(2), stickiness: strand.tack.toFixed(1) }));
    const jelly = simulate(mix({ gelatin: 10, water: 90 }));
    expect(jelly.product).toBe("gel");
    expect(jelly.tensileMPa).toBeGreaterThan(0);
    expect(jelly.tensileMPa).toBeLessThan(0.1);
    expect(assistantNumbersLine(jelly, false, "en")).toBe(tr("en", "assistant.state.strengthStretch", { strength: String(Number(jelly.tensileMPa.toPrecision(2))), stretch: jelly.elongationPct.toFixed(1), stickiness: jelly.tack.toFixed(1) }));
    expect(assistantNumbersLine(jelly, false, "en")).not.toContain("0.0 MPa");
  });
  it("is the only way the page prints these numbers of a run", () => {
    expect(source).not.toMatch(/result\.(tensileMPa|elongationPct|tack|toughnessMJm3)/);
    expect(source.match(/assistantNumbersLine\(result, (true|false), locale\)/g)).toHaveLength(2);
    // The Lab's mix is told with what it is, and with a set time only where it sets.
    // Y17: the sentence is the page's own, for the waiting time kept beside the mix.
    expect(source).toContain("labConditionsLine(result.waitMinutes, locale)");
    expect(source.match(/assistant\.state\.noSet/g)).toHaveLength(2);
  });
});

describe("Y15: links form fast at first and ever more slowly", () => {
  const at = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => simulate(mix(parts, conditions), locale);
  const gel = { gelatin: 10, genipin: 0.5, water: 89.5 };
  const links = (run: ReturnType<typeof simulate>, id: string) => run.events.find((event) => event.id === id)!;

  it("follows a first-order curve that is about 95 % of the way after the time a reaction is given as needing", () => {
    expect(MOSTLY_DONE).toBe(0.95);
    expect(shareDone(0, 600)).toBe(0);
    expect(shareDone(599.999, 600)).toBeCloseTo(0.95, 5);
    // From then on it counts as done.
    expect(shareDone(600, 600)).toBe(1);
    expect(shareDone(6000, 600)).toBe(1);
    // Half of the links are there after less than a quarter of the time: ln 2 / ln 20.
    expect(shareDone((Math.log(2) / Math.log(20)) * 600, 600)).toBeCloseTo(0.5, 9);
    // What is left falls by the same share in each equal stretch of time: that is what first order means.
    for (const seconds of [10, 60, 150, 290]) expect(1 - shareDone(2 * seconds, 600)).toBeCloseTo((1 - shareDone(seconds, 600)) ** 2, 12);
    // Always ahead of a straight line, and never going back.
    for (let seconds = 1; seconds < 600; seconds += 7) {
      expect(shareDone(seconds, 600)).toBeGreaterThan(seconds / 600 * MOSTLY_DONE);
      expect(shareDone(seconds + 7, 600)).toBeGreaterThan(shareDone(seconds, 600));
    }
    // Nothing to wait for, or no sense in the numbers: no NaN.
    for (const [had, needs] of [[5, 0], [0, 0], [-3, 600], [5, -1]]) expect(Number.isNaN(shareDone(had, needs))).toBe(false);
  });
  it("gives genipin on gelatin, polyurethane in the air and glutaraldehyde the links they have by then", () => {
    // Y16: the curve is the same; the times the routes need are those of published work, so each case is looked at after
    // the same shares of its time as before (genipin: a day, not four hours; polyurethane: a day, not ten minutes;
    // glutaraldehyde: an hour, not five minutes).
    // Genipin on gelatin, a day: 53 % after six hours, 78 % after twelve (25 % and 50 % on a straight line), done from 24 on.
    const genipin = (hours: number) => at(gel, { mixMinutes: 0, cureMinutes: 60 * hours });
    expect([6, 12].map((hours) => links(genipin(hours), "genipin-amine").progress)).toEqual([0.527, 0.776]);
    expect([24, 48].map((hours) => links(genipin(hours), "genipin-amine").progress)).toEqual([undefined, undefined]);
    expect([6, 12, 24, 48].map((hours) => genipin(hours).tensileMPa)).toEqual([0.0844, 0.105, 0.12, 0.12]);
    // After the hour, two, four and eight of the task's list: 12 %, 22 %, 39 %, 63 %.
    expect([1, 2, 4, 8].map((hours) => links(genipin(hours), "genipin-amine").progress)).toEqual([0.117, 0.221, 0.393, 0.632]);
    // Polyurethane as a strand in half-damp air, a day: 45 % after a fifth of it, 70 % after two fifths.
    const glue = (minutes: number) => at({ pu: 100 }, { forming: "extrude-air", cureMinutes: minutes });
    expect([288, 576].map((minutes) => links(glue(minutes), "pu-moisture-cure").progress)).toEqual([0.451, 0.698]);
    expect([288, 576, 1440, 2880].map((minutes) => glue(minutes).tensileMPa)).toEqual([21.3, 33.1, benchById.pu.tensileMPa, benchById.pu.tensileMPa]);
    // Glutaraldehyde on gelatin, an hour: 45 % after twelve minutes, 70 % after 24.
    const fixed = (minutes: number) => at({ gelatin: 10, glutaraldehyde: 0.5, water: 89.5 }, { mixMinutes: 0, cureMinutes: minutes });
    expect([12, 24, 60].map((minutes) => links(fixed(minutes), "glutaraldehyde-amine").progress)).toEqual([0.451, 0.698, undefined]);
    expect([12, 24, 60, 120].map((minutes) => fixed(minutes).tensileMPa)).toEqual([0.078, 0.0988, 0.12, 0.12]);
    // Enzymes, gelatin that sets on standing and latex that clots follow the same curve.
    expect(links(at({ gelatin: 10, water: 90 }, { cureMinutes: 15 }), "gelatin-thermogel").progress).toBe(0.776);
  });
  it("makes no jump at the time the reaction is given as needing", () => {
    // The finished piece is the one left for the stated time: what counts runs up to it without a step.
    const glue = (minutes: number) => at({ pu: 100 }, { forming: "extrude-air", cureMinutes: minutes }).tensileMPa;
    // Y16: both need a day now, so the step is looked for at 1440 minutes (10 and 240 before).
    expect(glue(1439)).toBeGreaterThan(glue(1440) * 0.995);
    expect(glue(1439)).toBeLessThanOrEqual(glue(1440));
    const genipin = (minutes: number) => at(gel, { mixMinutes: 0, cureMinutes: minutes });
    expect(genipin(1439.9).tensileMPa).toBeGreaterThan(genipin(1440).tensileMPa * 0.995);
    expect(links(genipin(1439.9), "genipin-amine").progress).toBe(0.95);
    // More time never makes it weaker.
    const strengths = [30, 120, 360, 720, 1200, 1439, 1440, 3600].map((minutes) => genipin(minutes).tensileMPa);
    for (let index = 1; index < strengths.length; index += 1) expect(strengths[index]).toBeGreaterThanOrEqual(strengths[index - 1]);
  });
  it.each(LOCALES)("says how many of the links have formed and when about 95 % will have, in %s", (locale) => {
    // Y16: polyurethane needs a day, so a fifth of it is 288 minutes (2 of 10 before).
    const run = at({ pu: 100 }, { forming: "extrude-air", cureMinutes: 288 }, locale);
    const line = run.warnings.find(({ text }) => text.startsWith(locale === "es" ? "Sin terminar" : "Not finished"))!.text;
    expect(line).toContain(locale === "es" ? "se ha formado un 45 % de los enlaces; un 95 % tras cerca de 24,0 h" : "about 45 % of the links have formed; about 95 % after 24.0 h");
    expect(line).toMatch(locale === "es" ? /rápido al principio y luego más lento/ : /fast at first, then ever more slowly/);
    expect(links(run, "pu-moisture-cure").reasons[0]).toContain(locale === "es" ? "un 45 % de los enlaces (rápido al principio" : "about 45 % of the links have formed (fast at first");
    // The old words promised an end the curve never quite reaches.
    for (const text of [line, ...links(run, "pu-moisture-cure").reasons]) expect(text).not.toMatch(/only about|full strength|needs about|toda su resistencia|va solo por|\{|undefined|NaN/);
    // Not started: the same time, called what it is.
    const none = at({ pu: 100 }, { forming: "extrude-air", cureMinutes: 0 }, locale);
    expect(none.warnings.map(({ text }) => text).join(" ")).toContain(locale === "es" ? "un 95 % de sus enlaces se forma en cerca de 24,0 h" : "about 95 % of its links form in 24.0 h");
    expect(links(none, "pu-moisture-cure").reasons[0]).toBe(tr(locale, "bench.model.reason.noTimeYet" as never, { time: fmtTime(86400, locale) }));
    for (const key of ["bench.model.warning.notFinished", "bench.model.warning.notStarted", "bench.model.reason.notFinished", "bench.model.reason.noTimeYet"]) expect(tr("es", key as never).length, key).toBeLessThanOrEqual(220);
  });
  it("leaves drying as it was: a wet layer is no part of a film", () => {
    // Y16: a cast layer of PVA in water needs a day here (two hours before). After 30, 60 and 120 minutes it is still
    // the wet layer, with nothing counted of the film.
    const film = (minutes: number) => at({ pva: 10, water: 90 }, { forming: "cast-film", cureMinutes: minutes });
    expect([30, 60, 120, 1440].map((minutes) => film(minutes).product)).toEqual(["solution", "solution", "solution", "film"]);
    expect([30, 60, 120].map((minutes) => film(minutes).stillWet)).toEqual([86400, 86400, 86400]);
    expect(film(1440)).toMatchObject({ tensileMPa: benchById.pva.tensileMPa, setSeconds: 86400 });
    expect(film(30).events.every(({ progress }) => progress === undefined)).toBe(true);
  });
  it("builds the bond of a pressed glue along the same curve", () => {
    const glue = mix({ cyanoacrylate: 100 }, { forming: "extrude-air" });
    const run = simulate(glue);
    // Y16: ten minutes in the air, where the model had two seconds.
    expect(run).toMatchObject({ product: "adhesive", setSeconds: 600 });
    const holds = (share: number) => stickTest(glue, run, { ...DEFAULT_STICK, pressMinutes: (share * run.setSeconds) / 60 }).holdsKg;
    // Pressed for a fifth of the time, it holds nearly half of what it will (a fifth on a straight line before).
    expect(holds(0.2) / holds(1)).toBeCloseTo(shareDone(0.2, 1) / MOSTLY_DONE, 3);
    expect(holds(0.2) / holds(1)).toBeGreaterThan(0.45);
    expect(holds(0.5)).toBeGreaterThan(holds(0.2));
    expect(holds(0.999)).toBeGreaterThan(holds(1) * 0.99);
    expect(holds(3)).toBe(holds(1));
  });
  it("keeps every share between nothing and 95 %, never going back with more time, in mixes made at random", () => {
    const formings = ["beaker", "extrude-air", "cast-film", "heat-cure"] as const;
    let partial = 0;
    randomLabMixes(240, 15).forEach((parts, index) => {
      const forming = formings[index % formings.length];
      let before: ReturnType<typeof simulate> | null = null;
      for (const cureMinutes of [0, 0.5, 2, 10, 60, 600]) {
        const run = at(parts, { forming, cureMinutes, mixMinutes: 0 });
        for (const event of run.events) {
          if (event.progress === undefined) continue;
          partial += 1;
          expect(event.progress, JSON.stringify(parts)).toBeGreaterThanOrEqual(0);
          expect(event.progress, JSON.stringify(parts)).toBeLessThanOrEqual(MOSTLY_DONE);
          expect(before?.events.find(({ id }) => id === event.id)?.progress ?? 0, JSON.stringify(parts)).toBeLessThanOrEqual(event.progress);
        }
        expect([...run.warnings.map(({ text }) => text), ...run.events.flatMap(({ reasons }) => reasons)].join(" ")).not.toMatch(/undefined|NaN|Infinity|\{[a-zA-Z]+\}/);
        before = run;
      }
    });
    expect(partial).toBeGreaterThan(100);
  });
});

describe("Y15: one page gives one time for done", () => {
  const at = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => simulate(mix(parts, conditions), locale);
  const chitosanFilm = benchPresets.find(({ id }) => id === "chitosan-film")!.experiment;
  const left = (minutes: number, locale: Locale = "en") => simulate({ ...chitosanFilm, conditions: { ...chitosanFilm.conditions, cureMinutes: minutes } }, locale);
  const twoTimes = (run: ReturnType<typeof simulate>, locale: Locale) => tr(locale, "bench.model.warning.twoTimes" as never, { first: fmtTime(run.holdsSeconds!, locale), dry: fmtTime(run.setSeconds, locale) });

  it.each(LOCALES)("gives a cast film the time it needs to dry as its set time, and the time it gels by its own name, in %s", (locale) => {
    // Chitosan with alginate gels in a minute; the layer is a film when it is dry. Before Y15, the set time was the 60 s.
    // Y16: drying takes a day, not two hours (cast chitosan films are dried for a day or two), so every time here moved.
    const film = left(1440, locale);
    expect(film).toMatchObject({ product: "film", setSeconds: 86400, holdsSeconds: 60 });
    expect(film.warnings).toContainEqual({ level: "good", text: twoTimes(film, locale) });
    expect(twoTimes(film, locale)).toMatch(locale === "es" ? /^Mantiene la forma tras cerca de 1 min y queda seca tras cerca de 24,0 h\./ : /^It holds its shape after about 1 min and is dry after about 24\.0 h\./);
    // Not given the time, it is still the wet gel, and the line that says so gives the same day.
    for (const minutes of [30, 120]) {
      const wet = left(minutes, locale);
      expect(wet).toMatchObject({ product: "gel", stillWet: 86400, setSeconds: 86400, holdsSeconds: 60 });
      expect(wet.warnings.map(({ text }) => text)).toContain(tr(locale, "bench.model.warning.filmStillWet" as never, { given: fmtTime(minutes * 60, locale), time: fmtTime(wet.setSeconds, locale) }));
    }
    // The time it needs is the same however long it was left.
    expect(new Set([0, 1, 30, 60, 120, 1439, 1440, 6000].map((minutes) => left(minutes, locale).setSeconds))).toEqual(new Set([86400]));
    expect(tr("es", "bench.model.warning.twoTimes" as never).length).toBeLessThanOrEqual(220);
  });
  it("says nothing of two times where there is only one", () => {
    // PVA alone only dries; a gel in a beaker only gels; polyurethane only cures.
    for (const run of [at({ pva: 10, water: 90 }, { forming: "cast-film", cureMinutes: 1440 }), at({ alginate: 2, cacl2: 1, water: 97 }), at({ pu: 100 }, { forming: "extrude-air", cureMinutes: 1440 }), simulate(benchPresets.find(({ id }) => id === "alginate-fiber")!.experiment)]) {
      expect(run.holdsSeconds).toBeUndefined();
      expect(run.warnings.some(({ level }) => level === "good")).toBe(false);
    }
    // Y16: a day, where it was two hours.
    expect(at({ pva: 10, water: 90 }, { forming: "cast-film", cureMinutes: 1440 }).setSeconds).toBe(86400);
    expect(at({ alginate: 2, cacl2: 1, water: 97 }).setSeconds).toBe(5);
  });
  it("does the same for a strand that gels and then dries, and a slower link does not set it later", () => {
    const strand = at({ pva: 10, borax: 1, water: 89 }, { forming: "extrude-air" });
    expect(strand).toMatchObject({ product: "solid", dried: true, setSeconds: 60, holdsSeconds: 10 });
    expect(holdsAfter(strand)).toBe(10);
    expect(holdsAfter(at({ pva: 10, water: 90 }, { forming: "extrude-air" }))).toBe(60);
    // Still wet after half a minute: the same minute in the still-wet line and in the set time.
    expect(at({ pva: 10, borax: 1, water: 89 }, { forming: "extrude-air", cureMinutes: 0.5 })).toMatchObject({ product: "slime", stillWet: 60, setSeconds: 60, holdsSeconds: 10 });
    // Genipin on gelatin as a film: it gels in half an hour, is a film when dry, and the links that take longer are told in their own line.
    // Y16: in dry air the layer is dry after twelve hours and genipin needs a day (it was two hours and four, in half-damp air).
    const slow = at({ gelatin: 10, genipin: 0.5, water: 89.5 }, { forming: "cast-film", cureMinutes: 720, humidityPct: 0 });
    expect(slow).toMatchObject({ product: "film", setSeconds: 43200, holdsSeconds: 1800, waitingFor: "genipin-amine" });
    // A glue that cures later than its liquid leaves is set when it has cured: after a day (ten minutes before Y16).
    expect(at({ pu: 100 }, { forming: "extrude-air" }).setSeconds).toBe(86400);
    // C10-11: a layer of it is done when it has cured too, after the day. It read "set 4.0 h", the time the alcohol
    // takes to leave, beside "not finished: 95 % after 24.0 h".
    expect(at({ pu: 60, ethanol: 40 }, { forming: "cast-film", cureMinutes: 240 })).toMatchObject({ product: "film", setSeconds: 86400, waitingFor: "pu-moisture-cure" });
  });
  it.each(LOCALES)("says of a solid in a layer that was not given the time to dry when its numbers hold, in %s", (locale) => {
    // Y16: polyurethane with water in it, cast: cured after twelve hours, dry after a day. The numbers are those of the
    // dried piece. (It was polyurethane in alcohol, cured after ten minutes and dry after twenty: with the times of
    // real glue and real layers the alcohol is gone long before the glue has cured.)
    const layer = (minutes: number) => at({ pu: 60, water: 40 }, { forming: "cast-film", cureMinutes: minutes }, locale);
    const early = layer(720);
    expect(early).toMatchObject({ dried: true, setSeconds: 86400, holdsSeconds: 43200 });
    expect(early.stillWet).toBeUndefined();
    expect(early.warnings).toContainEqual({ level: "warn", text: tr(locale, "bench.model.warning.notDryYet" as never, { given: fmtTime(43200, locale), time: fmtTime(86400, locale) }) });
    expect(tr(locale, "bench.model.warning.notDryYet" as never, { given: "10 min", time: "20 min" })).toMatch(locale === "es" ? /^Sin secar tras 10 min: .* cerca de 20 min\.$/ : /^Not dry after 10 min: .* about 20 min here\.$/);
    const late = layer(1440);
    expect(late).toMatchObject({ product: "film", setSeconds: 86400, holdsSeconds: 43200 });
    expect(late.warnings.map(({ text }) => text).join(" ")).not.toMatch(locale === "es" ? /Sin secar/ : /Not dry after/);
  });
  it.each(LOCALES)("shows the same on the Lab, in both reports and in the comparison, in %s", (locale) => {
    // The Lab: the slime preset holds its shape after 10 s and is the dried strand of its numbers after a minute.
    const slime = PRESETS.find(({ nameKey }) => nameKey === "formula.preset.slime")!.parts;
    const lab = analyze(slime, locale);
    const run = labRun(slime, locale);
    expect(lab).toMatchObject({ cureSeconds: 60, holdsSeconds: 10 });
    expect(lab.cureSeconds).toBe(run.setSeconds);
    expect(lab.checks).toContainEqual({ level: "good", text: twoTimes(run, locale) });
    const rows = (doc: ReturnType<typeof benchReport>) => doc.sections.flatMap((section) => section.rows ?? []);
    expect(rows(formulaReport(slime, lab, undefined, locale))).toEqual(expect.arrayContaining([[tr(locale, "report.setTime"), fmtTime(60, locale)], [tr(locale, "report.holdsAfter" as never), fmtTime(10, locale)]]));
    // The Bench's report of the film.
    // Y16: the film is dry after a day (two hours before).
    const film = left(1440, locale);
    expect(rows(benchReport(chitosanFilm, film, undefined, undefined, locale))).toEqual(expect.arrayContaining([[tr(locale, "report.setTime"), fmtTime(86400, locale)], [tr(locale, "report.holdsAfter" as never), fmtTime(60, locale)]]));
    // Where there is one time, there is one row.
    const plain = simulate(mix({ gelatin: 10, water: 90 }), locale);
    expect(rows(benchReport(mix({ gelatin: 10, water: 90 }), plain, undefined, undefined, locale)).map(([label]) => label)).not.toContain(tr(locale, "report.holdsAfter" as never));
    // The comparison gives the film and the still-wet layer the same set time.
    const { measures } = compareRuns([{ name: "a", experiment: chitosanFilm, result: film }, { name: "b", experiment: { ...chitosanFilm, conditions: { ...chitosanFilm.conditions, cureMinutes: 30 } }, result: left(30, locale) }], locale);
    expect(measures.find(({ label }) => label === tr(locale, "bench.model.compare.measure.setTime"))!.values).toEqual([fmtTime(86400, locale), fmtTime(86400, locale)]);
  });
  it("keeps the Lab's tip about a slow strand on the time it first holds its shape", () => {
    // Silk folds in 30 s and is dry after a minute: no tip, as before. PVA alone only dries, in a minute: the tip, as before.
    const tip = (parts: Record<string, number>) => analyze(Object.entries(parts).map(([id, pct]) => ({ id, pct }))).checks.map(({ text }) => text).filter((text) => text.startsWith("Takes ~"));
    expect(tip({ "silk-fibroin": 20, water: 80 })).toEqual([]);
    expect(tip({ pva: 10, water: 90 })).toEqual([tr("en", "formula.check.slowCure", { time: fmtTime(60, "en") })]);
    expect(tip({ pva: 10, borax: 1, water: 89 })).toEqual([]);
  });
  it("lets the shooting tests and the picture of the mix go by when the stream stops flowing", () => {
    const strand = mix({ alginate: 2, cacl2: 1, water: 97 }, { forming: "extrude-air" });
    const run = simulate(strand);
    expect(run).toMatchObject({ setSeconds: 60, holdsSeconds: 5 });
    expect(fluidFromMix(strand, run).setSeconds).toBe(5);
    // Two cartridges that meet at the tip: the report's set time is when the stream gels there, with no note about drying.
    const report = twoPartShoot(mix({ alginate: 4, water: 96 }), [{ id: "cacl2", pct: 2 }, { id: "water", pct: 98 }], DEFAULT_RATIO, DEFAULT_SHOT);
    expect(report.combined!.result).toMatchObject({ product: "solid", setSeconds: 5 });
    expect(report.combined!.result.holdsSeconds).toBeUndefined();
    expect(report.combined!.result.warnings.some(({ level }) => level === "good")).toBe(false);
    expect(tipOutcome(report.combined!.result)).toBe(tr("en", "bench.model.twoPart.tipOutcome"));
    expect(tipOutcome(simulate(report.combined!.experiment))).toBe(tr("en", "bench.model.twoPart.tipOutcome"));
    // C9-12: the picture's phase runs until the piece is done, and its label names both of the run's times: when
    // it holds (the minute) and when it is done (the day). Before, the phase was the minute alone, labelled
    // "sets in ~60 s" for a film that takes a day.
    const day = { ...chitosanFilm, conditions: { ...chitosanFilm.conditions, cureMinutes: 1440 } };
    const react = buildMixScene(day, left(1440)).phases.find(({ id }) => id === "react")!;
    expect(react).toMatchObject({ realSeconds: 86400 });
    expect(react.label).toContain("holds its shape after about 1 min, done after about 24.0 h");
  });
  it("tells the assistant both times", () => {
    const page = readFileSync("src/components/AssistantTool.tsx", "utf8");
    expect(page.match(/result\.holdsSeconds !== undefined \? \[tr\(locale, "bench\.assistant\.holdsAfter", \{ value: fmtTime\(result\.holdsSeconds, locale\) \}\)\] : \[\]/g)).toHaveLength(2);
    for (const locale of LOCALES) expect(tr(locale, "bench.assistant.holdsAfter" as never, { value: "10 s" })).toMatch(/10 s/);
    expect(tr("es", "bench.assistant.holdsAfter" as never)).toContain("{value}");
  });
  it("has for every set time longer than the time given a line that says so, in mixes made at random", () => {
    const formings = ["extrude-air", "cast-film", "beaker"] as const;
    const off: string[] = [];
    let twice = 0;
    randomLabMixes(300, 151).forEach((parts, index) => {
      const forming = formings[index % formings.length];
      const liquid = Object.keys(parts).some((id) => byId[id]?.role === "solvent");
      const sets = new Set<number>();
      for (const cureMinutes of [0, 0.5, 5, 30, 120, 600]) {
        const run = at(parts, { forming, cureMinutes, mixMinutes: 0 });
        const tag = `${JSON.stringify(parts)} ${forming} ${cureMinutes} min`;
        if (run.holdsSeconds !== undefined) {
          twice += 1;
          if (!(run.holdsSeconds > 0 && run.holdsSeconds < run.setSeconds)) off.push(`${tag}: holds ${run.holdsSeconds}, set ${run.setSeconds}`);
          // Two times are told apart only where they read differently on the page.
          if (fmtTime(run.holdsSeconds, "en") === fmtTime(run.setSeconds, "en")) off.push(`${tag}: twice ${fmtTime(run.setSeconds, "en")}`);
          if (!run.warnings.some(({ level, text }) => level === "good" && text === tr("en", "bench.model.warning.twoTimes" as never, { first: fmtTime(run.holdsSeconds!, "en"), dry: fmtTime(run.setSeconds, "en") }))) off.push(`${tag}: no line for the two times`);
        }
        if (run.stillWet !== undefined && run.setSeconds < run.stillWet) off.push(`${tag}: still wet for ${run.stillWet} s, set time ${run.setSeconds} s`);
        if (isNotSolid(run.product)) continue;
        sets.add(run.setSeconds);
        // Where nothing dries (a beaker, or no liquid) a gum that is a solid from the start has only the model's stand-in time of five minutes.
        const told = run.stillWet !== undefined || run.waitingFor !== undefined || run.warnings.some(({ text }) => text.startsWith("Not dry after"));
        if (liquid && forming !== "beaker" && run.setSeconds > cureMinutes * 60 && !told) off.push(`${tag}: set time ${run.setSeconds} s, and nothing says it is not there yet`);
      }
      if (sets.size > 1) off.push(`${JSON.stringify(parts)} ${forming}: the set time changes with the time given: ${[...sets].join(", ")}`);
    });
    expect(off.slice(0, 10)).toEqual([]);
    expect(twice).toBeGreaterThan(20);
  });
});

describe("Y16: the timed routes take the time published work gives them", () => {
  const at = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => simulate(mix(parts, conditions), locale);
  // The time a mix needs, read from a run looked at the moment it is poured together.
  const needs = (parts: Record<string, number>, conditions: Partial<Conditions> = {}) => at(parts, { cureMinutes: 0, mixMinutes: 0.01, ...conditions }).setSeconds;
  const HOUR = 3600;
  const chitosan = (linker: string) => ({ chitosan: 3, "acetic-acid": 50, water: 46, [linker]: 1 });
  const mussel = { mfp5: 15, water: 81.75, "sodium-hydroxide": 0.25, "sodium-bicarbonate": 3 };
  const within = (seconds: number, least: number, most: number) => { expect(seconds).toBeGreaterThan(least); expect(seconds).toBeLessThan(most); };

  it("gives each crosslinker its published time at the published conditions", () => {
    // Genipin: about a day at room temperature (Solorio et al. 2010: half the links after 4.8 h). It was 4 h.
    expect(needs(chitosan("genipin"))).toBe(24 * HOUR);
    // On silk fibroin, with its few amine groups: days. It was 20 h.
    expect(needs({ "silk-fibroin": 10, genipin: 0.5, water: 89.5 })).toBe(96 * HOUR);
    // Glutaraldehyde: an hour, a middle figure between under a minute and many hours. It was 5 min.
    expect(needs(chitosan("glutaraldehyde"))).toBe(HOUR);
    // Transglutaminase on gelatin at 37 °C and pH 7: 3.5 h (da Silva et al. 2014). It was 1.1 h.
    within(needs({ gelatin: 10, water: 88, transglutaminase: 2 }, { tempC: 37 }), 3 * HOUR, 4 * HOUR);
    // Tyrosinase on gelatin with chitosan at 35 °C: stiffest after about 5 h (US 7,138,373 B2). It was 45 min.
    within(needs({ gelatin: 5, chitosan: 1, "acetic-acid": 2, water: 91, tyrosinase: 1 }, { tempC: 35 }), 4 * HOUR, 6 * HOUR);
    // Peroxidase with peroxide on silk at 37 °C: 40 to 52 min to the plateau (Hasturk et al. 2020). It was 40 s.
    within(needs({ "silk-fibroin": 10, water: 89, hrp: 0.5, "hydrogen-peroxide": 0.5 }, { tempC: 37 }), 40 * 60, HOUR);
    // Catechol groups linked by air in a slightly basic mix: 16 h (Alfieri et al. 2018). It was 10 min.
    // C17: the 16 h are at pH 9; this mix has pH 8.7, where the model has it a little slower (16.7 h).
    expect(catecholPHSlowdown(9)).toBe(1);
    within(needs(mussel), 16 * HOUR, 17 * HOUR);
    // Silk folding in a pot with alcohol: an hour (Zhao et al. 2021: soaks of 20 min to an hour). It was 5 min.
    expect(needs({ "silk-fibroin": 10, ethanol: 30, water: 60 })).toBe(HOUR);
  });
  it("gives the glues the times of their data sheets", () => {
    // Moisture-cure polyurethane: full strength after about a day (Jowat; Sika: 3 mm in 24 h). It was 10 min.
    expect(needs({ pu: 100 }, { forming: "extrude-air" })).toBe(24 * HOUR);
    within(needs({ pu: 100 }, { forming: "extrude-air", tempC: 20, humidityPct: 65 }), 24 * HOUR, 36 * HOUR);
    // It holds after about an hour and a half to two and a half, as a clamped joint does: not at once, not only after a day.
    const bead = (minutes: number) => at({ pu: 100 }, { forming: "extrude-air", cureMinutes: minutes }).product;
    expect([60, 144]).toEqual([60, 144].filter((minutes, index) => bead(minutes) === ["solution", "solid"][index]));
    // Superglue in the air: holds after 15 to 30 s, handled after 5 min (Henkel's data sheet). It was 2 s for all of it.
    const glue = (minutes: number) => at({ cyanoacrylate: 100 }, { forming: "extrude-air", cureMinutes: minutes });
    expect(glue(0).setSeconds).toBe(600);
    expect([0.25, 0.5].map((minutes) => glue(minutes).product === "adhesive")).toEqual([false, true]);
    expect(glue(5).tensileMPa / glue(10).tensileMPa).toBeGreaterThan(0.7);
    // Stirred into water it still goes off at once.
    expect(at({ cyanoacrylate: 10, water: 90 })).toMatchObject({ product: "clumps", setSeconds: 2 });
  });
  it("dries a cast layer in a day and a thin thread in a minute", () => {
    // Cast films are dried for a day or two (Eulálio et al. 2020). The model had 2 h with water and 20 min with other liquids.
    expect(needs({ pva: 10, water: 90 }, { forming: "cast-film" })).toBe(24 * HOUR);
    expect(needs({ zein: 20, ethanol: 80 }, { forming: "cast-film" })).toBe(4 * HOUR);
    expect(at({ pva: 10, water: 90 }, { forming: "cast-film", cureMinutes: 120 }).product).toBe("solution");
    expect(at({ pva: 10, water: 90 }, { forming: "cast-film", cureMinutes: 1440 }).product).toBe("film");
    // A thread about 0.2 mm across: kept.
    expect(needs({ pva: 10, water: 90 }, { forming: "extrude-air" })).toBe(60);
    expect(needs({ zein: 20, ethanol: 80 }, { forming: "extrude-air" })).toBe(20);
  });
  it("keeps the routes that were near the published figures", () => {
    expect(needs({ alginate: 2, cacl2: 1, water: 97 })).toBe(5);
    expect(needs({ pva: 8, borax: 0.5, water: 91.5 })).toBe(10);
    expect(needs({ latex: 90, "acetic-acid": 10 })).toBe(600);
    expect(needs({ gelatin: 10, water: 90 })).toBe(1800);
    expect(needs({ gelatin: 10, water: 90 }, { tempC: 5 })).toBe(600);
    expect(at({ "silk-fibroin": 20, water: 80 }, { forming: "extrude-air" }).holdsSeconds).toBe(30);
    // Vulcanising takes the time it is given in the oven.
    // C9-3: the cure has its own time now, 90 minutes at 150 °C with zinc oxide, whatever the oven's clock says. Before: the 1800 s it was given.
    expect(at({ latex: 93, sulfur: 2, zno: 5 }, { tempC: 150, cureMinutes: 30, forming: "heat-cure" })).toMatchObject({ product: "solid", setSeconds: 5400 });
  });
  it("gives warm gelatin no setting time of its own", () => {
    // Above 35 °C cooling sets nothing: gelatin alone stays a liquid and has no set time. It showed half an hour.
    const warm = at({ gelatin: 10, water: 90 }, { tempC: 40 });
    expect(warm).toMatchObject({ product: "solution", setSeconds: 0 });
    expect(warm.nothingToSet).toBeUndefined();
    // Held by an enzyme there, its set time is the enzyme's.
    const linked = at({ gelatin: 10, water: 88, transglutaminase: 2 }, { tempC: 40 });
    expect(linked.product).toBe("gel");
    expect(linked.setSeconds).toBeGreaterThan(2 * HOUR);
  });
  it.each(LOCALES)("says in the notes what each time depends on, and trusts the run no less for it, in %s", (locale) => {
    const cases: [string, Record<string, number>, Partial<Conditions>][] = [
      ["genipin", chitosan("genipin"), {}],
      ["glutaraldehyde", chitosan("glutaraldehyde"), {}],
      ["transglutaminase", { gelatin: 10, water: 88, transglutaminase: 2 }, { tempC: 40 }],
      ["oxidase", { gelatin: 5, chitosan: 1, "acetic-acid": 2, water: 91, tyrosinase: 1 }, { tempC: 35 }],
      ["peroxidase", { "silk-fibroin": 10, water: 89, hrp: 0.5, "hydrogen-peroxide": 0.5 }, {}],
      ["catechol", mussel, {}],
      ["pu", { pu: 100 }, { forming: "extrude-air" }],
      ["superglue", { cyanoacrylate: 100 }, { forming: "extrude-air" }],
      ["alginate", { alginate: 2, cacl2: 1, water: 97 }, {}],
      ["gelatin", { gelatin: 10, water: 90 }, {}],
      ["latex", { latex: 90, "acetic-acid": 10 }, {}],
      ["silk", { "silk-fibroin": 10, ethanol: 30, water: 60 }, {}],
      ["film", { pva: 10, water: 90 }, { forming: "cast-film" }],
      ["strand", { pva: 10, water: 90 }, { forming: "extrude-air" }],
    ];
    for (const [key, parts, conditions] of cases) {
      const note = tr(locale, `bench.model.timeNote.${key}` as never);
      expect(note, key).not.toBe(`bench.model.timeNote.${key}`);
      expect(note, key).not.toMatch(/\{|undefined|NaN/);
      expect(note.length, key).toBeLessThanOrEqual(220);
      expect(at(parts, conditions, locale).notModelled, key).toContain(note);
    }
    // A note is not something the model has no rule for: the confidence stays.
    const beads = at({ alginate: 2, cacl2: 1, water: 97 }, {}, locale);
    expect(beads.notModelled).toEqual([tr(locale, "bench.model.timeNote.alginate" as never)]);
    expect(beads.confidence).toBe(1);
    // Nothing is said where the time is the one given, where nothing is timed, or where the mix has gone off.
    expect(at({ latex: 93, sulfur: 2, zno: 5 }, { tempC: 150, cureMinutes: 30, forming: "heat-cure" }, locale).notModelled).toEqual([]);
    expect(at({ gelatin: 10, water: 90 }, { tempC: 40 }, locale).notModelled).toEqual([]);
    expect(at({ cyanoacrylate: 10, water: 90 }, {}, locale).notModelled).toEqual([]);
    expect(at({ "sodium-metal": 5, water: 95 }, {}, locale).notModelled).toEqual([]);
    // The Lab shows the same list as the Bench.
    const strand = [{ id: "pva", pct: 10 }, { id: "water", pct: 90 }];
    expect(analyze(strand, locale).notModelled).toEqual(labRun(strand, locale).notModelled);
    expect(analyze(strand, locale).notModelled).toContain(tr(locale, "bench.model.timeNote.strand" as never));
  });
  it("gives every source beside its number in the rules", () => {
    const rules = readFileSync("src/lib/bench/reactions.ts", "utf8") + readFileSync("src/lib/bench/simulate.ts", "utf8");
    for (const link of ["pmc.ncbi.nlm.nih.gov/articles/PMC5412957", "patents.google.com/patent/US7138373B2", "pmc.ncbi.nlm.nih.gov/articles/PMC7667870", "pmc.ncbi.nlm.nih.gov/articles/PMC6352855", "pmc.ncbi.nlm.nih.gov/articles/PMC2974568", "arxiv.org/abs/1312.5648", "datasheets.tdx.henkel.com", "PUR_prepolymers_manual", "pmc.ncbi.nlm.nih.gov/articles/PMC8073524", "pmc.ncbi.nlm.nih.gov/articles/PMC7664222"]) expect(rules, link).toContain(link);
  });
});

describe("Y16: a gum that is solid from the start has nothing to set", () => {
  const gum = mix({ pib: 100 });
  const rows = (doc: ReturnType<typeof benchReport>) => doc.sections.flatMap((section) => section.rows ?? []);

  it.each(LOCALES)("has no set time in a pot, as a strand or as a layer, and says why, in %s", (locale) => {
    for (const forming of ["beaker", "extrude-air", "cast-film"] as const) {
      // Before, it was given a stand-in of five minutes.
      const run = simulate(mix({ pib: 100 }, { forming, cureMinutes: 0 }), locale);
      expect(run, forming).toMatchObject({ setSeconds: 0, nothingToSet: true, tensileMPa: benchById.pib.tensileMPa });
      expect(run.holdsSeconds).toBeUndefined();
      expect(run.stillWet).toBeUndefined();
      expect(holdsAfter(run)).toBe(0);
      expect(run.warnings).toContainEqual({ level: "good", text: tr(locale, "bench.model.warning.nothingToSet" as never) });
    }
    expect(tr(locale, "bench.model.warning.nothingToSet" as never)).toMatch(locale === "es" ? /^Nada que fraguar: esta pieza es sólida desde el principio\./ : /^Nothing to set: this piece is solid from the start\./);
  });
  it.each(LOCALES)("is told so wherever a set time is shown, in %s", (locale) => {
    const run = simulate(gum, locale);
    const label = tr(locale, "bench.model.nothingToSet" as never);
    expect(label).toBe(locale === "es" ? "Nada que fraguar: sólido desde el principio" : "Nothing to set: solid from the start");
    // The comparison: beside a liquid that does not set, each has its own words.
    const liquid = mix({ gelatin: 10, water: 90 }, { tempC: 40 });
    const { measures } = compareRuns([{ name: "a", experiment: gum, result: run }, { name: "b", experiment: liquid, result: simulate(liquid, locale) }], locale);
    expect(measures.find((measure) => measure.label === tr(locale, "bench.model.compare.measure.setTime"))!.values).toEqual([label, tr(locale, "bench.model.compare.noSet")]);
    // Both reports.
    expect(rows(benchReport(gum, run, undefined, undefined, locale))).toContainEqual([tr(locale, "report.setTime"), label]);
    const parts = [{ id: "pib", pct: 100 }];
    const lab = analyze(parts, locale);
    expect(lab).toMatchObject({ solid: true, cureSeconds: 0, nothingToSet: true });
    expect(rows(formulaReport(parts, lab, undefined, locale))).toContainEqual([tr(locale, "report.setTime"), label]);
    expect(lab.checks).toContainEqual({ level: "good", text: tr(locale, "bench.model.warning.nothingToSet" as never) });
    // The card of a quest's run.
    const quest = QUESTS.find((item): item is MixQuest => item.chapter === "mixing")!;
    const card = JSON.stringify(mixCard(quest, gum, run, locale));
    expect(card).toContain(tr(locale, "bench.model.nothingToSetSentence" as never));
    expect(card).not.toContain(tr(locale, "play.learn.mix.notSet"));
    // What does set, and what is a liquid, keep their words.
    expect(analyze([{ id: "pva", pct: 10 }, { id: "water", pct: 90 }], locale).nothingToSet).toBeUndefined();
    for (const key of ["bench.model.nothingToSet.short", "bench.model.nothingToSetSentence", "bench.assistant.nothingToSet", "bench.model.shoot.gumLanding"]) {
      expect(tr(locale, key as never)).not.toBe(key);
      expect(tr(locale, key as never).length).toBeLessThanOrEqual(220);
    }
  });
  it("is shown on the Lab's card and told to the assistant", () => {
    expect(readFileSync("src/components/LabTool.tsx", "utf8")).toContain('{t(result.nothingToSet ? "bench.model.nothingToSet.short" : "bench.notSet")}');
    expect(readFileSync("src/components/AssistantTool.tsx", "utf8").match(/result\.nothingToSet \? "bench\.assistant\.nothingToSet" : "assistant\.state\.noSet"/g)).toHaveLength(2);
  });
  it("holds at once in the press test, and lands as the gum it was", () => {
    const run = simulate(gum);
    const pressed = (minutes: number) => stickTest(gum, run, { ...DEFAULT_STICK, pressMinutes: minutes });
    // Before, it held nothing until the stand-in five minutes had gone by.
    expect(pressed(0).holdsKg).toBeGreaterThan(10);
    expect(pressed(0).holdsKg).toBe(pressed(5).holdsKg);
    expect(pressed(0).metrics.map(({ value }) => value)).toContain(tr("en", "bench.model.nothingToSet.short" as never));
    const soft = mix({ pib: 60, glycerol: 40 });
    const shot = shootTest(soft, simulate(soft), { ...DEFAULT_SHOT, nozzleMm: 10, speedMs: 1, nozzleLengthMm: 1 });
    expect(shot.notes).toContain(tr("en", "bench.model.shoot.gumLanding" as never));
    expect(shot.notes).not.toContain(tr("en", "bench.model.shoot.liquidLanding"));
    expect(shot.notes).not.toContain(tr("en", "bench.model.shoot.setsBefore"));
  });
  it("is said of nothing else: what gels, cures, dries or stays a liquid is no such gum", () => {
    const cases: [Record<string, number>, Partial<Conditions>][] = [[{ pva: 10, water: 90 }, { forming: "extrude-air" }], [{ gelatin: 10, water: 90 }, {}], [{ gelatin: 10, water: 90 }, { tempC: 40 }], [{ pu: 100 }, { forming: "extrude-air", cureMinutes: 1440 }], [{ water: 100 }, {}], [{ caco3: 100 }, {}], [{ latex: 100 }, { forming: "cast-film" }], [{ alginate: 2, cacl2: 1, water: 97 }, {}]];
    for (const [parts, conditions] of cases) expect(simulate(mix(parts, conditions)).nothingToSet, JSON.stringify(parts)).toBeUndefined();
    const odd: string[] = [];
    randomLabMixes(300).forEach((parts) => {
      for (const forming of ["beaker", "extrude-air", "cast-film"] as const) {
        const run = simulate(mix(parts, { forming }));
        const where = `${JSON.stringify(parts)} ${forming}`;
        if (run.nothingToSet && (run.setSeconds !== 0 || run.stillWet !== undefined || isNotSolid(run.product) || !(parts.pib > 0))) odd.push(where);
        if (!run.nothingToSet && run.setSeconds === 0 && !isNotSolid(run.product)) odd.push(`${where}: solid with no set time and no word of it`);
      }
    });
    expect(odd.slice(0, 5)).toEqual([]);
  });
  it("makes no film of a cast layer of dry powder, or of a liquid that does not dry", () => {
    // Before, anything cast with nothing in it to dry was called a film.
    expect(simulate(mix({ caco3: 100 }, { forming: "cast-film" })).product).not.toBe("film");
    expect(simulate(mix({ glycerol: 100 }, { forming: "cast-film" })).product).not.toBe("film");
    // A gum, and glue that has cured, are sheets as before.
    expect(simulate(mix({ pib: 100 }, { forming: "cast-film" })).product).toBe("film");
    expect(simulate(mix({ pu: 100 }, { forming: "cast-film", cureMinutes: 1440 })).product).toBe("film");
  });
});

describe("Y16: latex as a cast layer and as a strand", () => {
  it.each(LOCALES)("is liquid latex in a cast layer until it has dried, in %s", (locale) => {
    const layer = (minutes: number) => simulate(mix({ latex: 100 }, { forming: "cast-film", cureMinutes: minutes }), locale);
    // Before, it was a dry rubber film the moment it was poured, with the numbers of dried rubber.
    for (const minutes of [0, 1, 10, 60]) {
      const wet = layer(minutes);
      expect(wet, String(minutes)).toMatchObject({ product: "solution", stillWet: 86400, setSeconds: 86400, water: "dissolves", dissolveTime: tr(locale, "bench.model.water.mixes" as never) });
      expect(wet.dried).toBeUndefined();
      expect(wet.nothingToSet).toBeUndefined();
      expect(wet.warnings.some(({ text }) => text.includes(fmtTime(86400, locale)))).toBe(true);
      expect(wet.warnings.map(({ text }) => text).join(" ")).not.toMatch(/\{|undefined|NaN/);
    }
    const dry = layer(1440);
    // Rubber that was only dried, not vulcanised, is weak: 5 MPa where the cured rubber of the table has 25.
    expect(dry).toMatchObject({ product: "film", dried: true, tensileMPa: 5, elongationPct: benchById.latex.elongationPct, water: "resists" });
    expect(dry.tensileMPa).toBeLessThan(benchById.latex.tensileMPa!);
    expect(dry.notModelled).toContain(tr(locale, "bench.model.timeNote.film" as never));
  });
  it("is a rubber thread a minute after it is pushed out, and liquid latex before", () => {
    const strand = (minutes: number) => simulate(mix({ latex: 100 }, { forming: "extrude-air", cureMinutes: minutes }));
    expect(strand(0)).toMatchObject({ product: "solution", stillWet: 60, setSeconds: 60, water: "dissolves", dissolveTime: tr("en", "bench.model.water.mixes" as never) });
    for (const minutes of [1, 10, 60]) {
      const run = strand(minutes);
      expect(run, String(minutes)).toMatchObject({ product: "solid", dried: true, setSeconds: 60, tensileMPa: 5, water: "resists", productLabel: tr("en", "bench.model.product.solidUncured") });
      expect(run.notModelled).toContain(tr("en", "bench.model.timeNote.strand" as never));
    }
  });
  it("counts the rubber in latex as what stays when the water has gone: about 60 parts in 100", () => {
    // Before, all of the latex counted as solids, water and all.
    expect(simulate(mix({ latex: 100 }, { forming: "cast-film" })).solidsPct).toBe(60);
    expect(simulate(mix({ latex: 50, water: 50 }, { forming: "cast-film" })).solidsPct).toBe(30);
    expect(simulate(mix({ pva: 10, water: 90 }, { forming: "cast-film" })).solidsPct).toBe(10);
  });
});

describe("Y16: the examples and the quests are given the time they now need", () => {
  const example = (id: string) => benchPresets.find((preset) => preset.id === id)!.experiment;
  const left = (id: string, minutes: number) => simulate({ ...example(id), conditions: { ...example(id).conditions, cureMinutes: minutes } });

  it("leaves no example on the Bench unfinished", () => {
    for (const { id, experiment } of benchPresets) {
      const run = simulate(experiment);
      expect(run.stillWet, id).toBeUndefined();
      expect(run.waitingFor, id).toBeUndefined();
      expect(run.events.every(({ progress }) => progress === undefined), id).toBe(true);
    }
    // The film is given its day, the mussel glue its night, the enzyme its three hours.
    expect([example("chitosan-film"), example("mussel-glue"), example("enzyme-gelatin")].map(({ conditions }) => conditions.cureMinutes)).toEqual([1440, 1440, 180]);
    expect(simulate(example("chitosan-film"))).toMatchObject({ product: "film", setSeconds: 86400, holdsSeconds: 60 });
    expect(left("chitosan-film", 120).product).toBe("gel");
    expect(simulate(example("mussel-glue")).tack).toBeGreaterThan(4);
    expect(left("mussel-glue", 60).tack).toBeLessThan(2);
    // C17: 108 minutes at the enzyme's best temperature, which keeps the measured 3.5 h at 37 °C on the smooth curve (it was 150).
    expect(simulate(example("enzyme-gelatin")).setSeconds).toBe(6480);
    expect(left("enzyme-gelatin", 60).waitingFor).toBe("transglutaminase");
  });
  it.each(LOCALES)("tells the player of the two slow quests how long to leave the mix, and they still earn three stars, in %s", (locale) => {
    const quests = QUESTS.filter((quest): quest is MixQuest => quest.chapter === "mixing");
    for (const quest of quests) expect(quest.grade(quest.reference, simulate(quest.reference)).stars, quest.id).toBe(3);
    for (const id of ["mix-vanishing-film", "mix-sticky-situation"]) {
      const quest = quests.find((item) => item.id === id)!;
      // C17: with baking soda (pH 7.9) air needs four days for the mussel glue, not one night.
      // C9-16: 6000 minutes, a little over the four days: after exactly 5760 the reference's own run was "not finished".
      // C10-7: 3000 minutes now, a little over the two days. Baking soda in water is at pH 8.3 once its carbon
      // dioxide has left, and the links then take 41 hours.
      const minutes = id === "mix-sticky-situation" ? 3000 : 1440;
      expect(quest.reference.conditions.cureMinutes, id).toBe(minutes);
      expect(localizeQuest(quest, locale).hint, id).toContain(String(minutes));
      // Left for the hour the Bench starts with, it does not earn them: so the hint has to say it.
      const hour = { ...quest.reference, conditions: { ...quest.reference.conditions, cureMinutes: 60 } };
      expect(quest.grade(hour, simulate(hour)).stars, id).toBeLessThan(3);
    }
  });
});

describe("Y17: the person chooses how long the Lab's strand is left", () => {
  const preset = (key: string) => PRESETS.find(({ nameKey }) => nameKey === key)!;
  const page = readFileSync("src/components/LabTool.tsx", "utf8");

  it("offers an hour, a day and four days, and takes anything else for the hour", () => {
    expect([...LAB_TIMES]).toEqual([60, 1440, 5760]);
    for (const junk of [undefined, null, "1440", 0, -5, 61, 1e9, NaN, {}]) expect(labMinutes(junk)).toBe(60);
    for (const minutes of LAB_TIMES) expect(labMinutes(minutes)).toBe(minutes);
    // A mix of one's own starts at the hour, as before there was a choice.
    const own = [{ id: "pva", pct: 10 }, { id: "water", pct: 90 }];
    expect(analyze(own).waitMinutes).toBe(60);
    expect(analyze(own)).toEqual(analyze(own, "en", 60));
    expect(labConditions()).toEqual(LAB_CONDITIONS);
    expect(labConditions(1440)).toEqual({ ...LAB_CONDITIONS, cureMinutes: 1440 });
  });
  it("shows the Bench's run for the time chosen: a paste after the hour is the cured strand after a day", () => {
    const rubber = preset("formula.preset.rubber").parts;
    expect(analyze(rubber, "en", 60)).toMatchObject({ solid: false, product: "solution", waitMinutes: 60 });
    // C9-1: the example lost its polyisobutylene, which does not mix with polyurethane (it was 70 / 25 / 5 with
    // 44 MPa, 530.53 %, tack 6.45). It is polyurethane with two parts of fibre now.
    expect(analyze(rubber, "en", 1440)).toMatchObject({ solid: true, product: "solid", tensileMPa: 51.2, elongationPct: 528, tack: 5.88, cureSeconds: 86400, waitMinutes: 1440 }); // C10-6: 51.2, was 48.6 (see Y9)
    for (const { parts } of PRESETS) for (const minutes of LAB_TIMES) {
      const run = simulate({ parts, conditions: { ...LAB_CONDITIONS, cureMinutes: minutes } });
      expect(labRun(parts, "en", minutes)).toEqual(run);
      expect(analyze(parts, "en", minutes)).toMatchObject({ product: run.product, tensileMPa: run.tensileMPa, elongationPct: run.elongationPct, tack: run.tack, cureSeconds: run.setSeconds, water: run.water });
    }
  });
  it.each(LOCALES)("says the time in the sentence under the control, in the report and to the assistant, in %s", (locale) => {
    const words = { 60: ["1 hour", "1 hora"], 1440: ["1 day", "1 día"], 5760: ["4 days", "4 días"] } as const;
    for (const minutes of LAB_TIMES) {
      const said = words[minutes][locale === "es" ? 1 : 0];
      expect(labTimeLabel(minutes, locale)).toBe(said);
      const sentence = labConditionsLine(minutes, locale);
      // C13: the time ends the clause now (", so it has dried right through" followed it before).
      expect(sentence).toContain(locale === "es" ? `se deja ${said}.` : `left for ${said}.`);
      expect(sentence).not.toMatch(/\{|undefined|NaN|minut/);
      expect(sentence.length).toBeLessThanOrEqual(220);
      const parts = preset("formula.preset.rubber").parts;
      const report = formulaReport(parts, analyze(parts, locale, minutes), undefined, locale);
      expect(JSON.stringify(report)).toContain(sentence);
    }
    for (const key of ["lab.ui.waitLabel", "bench.cure.setTo", "bench.cure.inWords", "bench.time.day", "bench.time.days"]) {
      expect(tr(locale, key as never)).not.toBe(key);
      expect(tr(locale, key as never, { time: "x", count: 2 })).not.toMatch(/\{|undefined|NaN/);
    }
    const assistant = readFileSync("src/components/AssistantTool.tsx", "utf8");
    expect(assistant).toContain("analyze(parts, locale, labMinutes(stored?.minutes))");
    expect(assistant).toContain("labConditionsLine(result.waitMinutes, locale)");
  });
  it("has a labelled control on the page, keeps the choice with the mix, and lets each example bring its own time", () => {
    expect(page).toContain('<label className="field-label" htmlFor="lab-wait">{t("lab.ui.waitLabel")}</label>');
    expect(page).toMatch(/<select id="lab-wait" className="select" aria-describedby="lab-conditions" value=\{minutes\} onChange=\{\(event\) => changeMinutes\(labMinutes\(Number\(event\.target\.value\)\)\)\}>/);
    expect(page).toContain("{LAB_TIMES.map((choice) => <option value={choice} key={choice}>{labTimeLabel(choice, locale)}</option>)}");
    // The run, the link to the Bench, what is kept, shared, reported, saved and downloaded all carry it.
    expect(page).toContain("analyze(parts, locale, minutes)");
    expect(page).toContain("labBenchLink(parts, minutes)");
    expect(page).toContain("keep(STORAGE_CURRENT, { parts, minutes })");
    expect(page).toContain("saveAs(saved, name, parts, minutes)");
    expect(page.match(/\.\.\.withTime\(minutes\)/g)).toHaveLength(3);
    expect(page).toContain("setMinutes(labMinutes(decoded.payload.minutes))");
    expect(page).toContain("swapMix(preset.parts, event.target.value, preset.minutes)");
    expect(page).toContain('swapMix(formula.parts, "", labMinutes(formula.minutes))');
    // The description of an example is true at its own time, so it is shown with that time only.
    expect(page).toContain("chosenPreset && chosenPreset.minutes === minutes &&");
  });
  it("opens the Bench at the chosen time, where the first run gives the page's numbers", () => {
    for (const { parts } of PRESETS) for (const minutes of LAB_TIMES) {
      const opened = decodeShare(readShareHash(labBenchLink(parts, minutes)!.slice("/bench".length))!)!;
      if (opened.payload.kind !== "bench") throw new Error("not a bench share");
      expect(opened.payload.experiment).toEqual({ parts, conditions: { ...LAB_CONDITIONS, cureMinutes: minutes } });
      expect(simulate(opened.payload.experiment)).toEqual(labRun(parts, "en", minutes));
    }
    expect(labBenchLink(PRESETS[0].parts)).toBe(labBenchLink(PRESETS[0].parts, 60));
  });
  it("keeps the time with a saved formula, and reads one saved before as left the hour", () => {
    const parts = [{ id: "pu", pct: 100 }];
    const hour: SavedFormula = { name: "A", parts };
    // The hour is not written down: a list saved now is the same as one saved before there was a choice.
    expect(saveAs([], "A", parts).next).toEqual([hour]);
    expect(saveAs([], "A", parts, 60).next).toEqual([hour]);
    expect(saveAs([], "A", parts, 1440).next).toEqual([{ name: "A", parts, minutes: 1440 }]);
    // The same mix left longer is another formula: saving it over the old one can be undone.
    const over = saveAs([hour], "A", parts, 1440);
    expect(over.undo).toMatchObject({ what: "savedOver", name: "A", was: [hour] });
    expect(saveAs([{ name: "A", parts, minutes: 1440 }], "A", parts, 1440).undo).toBeNull();
    expect(saveAs([hour], "A", parts, 60).undo).toBeNull();
    expect(page).toContain("...withTime(labMinutes((item as SavedFormula).minutes))");
  });
  it("carries the time in a link to the Lab, and opens a link made before as it always did", () => {
    const parts = [{ id: "pva", pct: 8 }, { id: "borax", pct: 0.5 }, { id: "water", pct: 91.5 }];
    // This link was made before there was a choice. It opens with the same mix, left the hour, and is made the same today.
    const old = "eyJ2IjoxLCJraW5kIjoiZm9ybXVsYSIsInBhcnRzIjpbeyJpZCI6InB2YSIsInBjdCI6OH0seyJpZCI6ImJvcmF4IiwicGN0IjowLjV9LHsiaWQiOiJ3YXRlciIsInBjdCI6OTEuNX1dfQ";
    expect(decodeShare(old)).toEqual({ payload: { v: 1, kind: "formula", parts }, dropped: [] });
    expect(encodeShare({ v: 1, kind: "formula", parts })).toBe(old);
    expect(encodeShare(decodeShare(old)!.payload)).toBe(old);
    for (const minutes of [1440, 5760]) expect(decodeShare(encodeShare({ v: 1, kind: "formula", parts, minutes }))!.payload).toEqual({ v: 1, kind: "formula", parts, minutes });
    // The hour, and a time the Lab does not offer, are the hour.
    for (const minutes of [60, 77, -1, 1e9, "1440" as unknown as number]) expect(decodeShare(encodeShare({ v: 1, kind: "formula", parts, minutes }))!.payload).toEqual({ v: 1, kind: "formula", parts });
  });
});

describe("Y17: the Bench can leave a mix up to ten days", () => {
  const page = readFileSync("src/components/BenchTool.tsx", "utf8");
  const conditions = { ...DEFAULT_CONDITIONS };
  const link = (cureMinutes: number) => encodeShare({ v: 1, kind: "bench", experiment: { parts: [{ id: "pu", pct: 100 }], conditions: { ...conditions, cureMinutes, forming: "extrude-air" } } });
  const opened = (encoded: string) => { const { payload } = decodeShare(encoded)!; if (payload.kind !== "bench") throw new Error("not a bench share"); return payload.experiment; };

  it("opens links made before unchanged", () => {
    // Two links as they were made while a day was the most: two hours as a cast layer, and the full day as a strand.
    const twoHours = "eyJ2IjoxLCJraW5kIjoiYmVuY2giLCJleHBlcmltZW50Ijp7InBhcnRzIjpbeyJpZCI6ImNoaXRvc2FuIiwicGN0IjoyfSx7ImlkIjoiYWNldGljLWFjaWQiLCJwY3QiOjk4fV0sImNvbmRpdGlvbnMiOnsidGVtcEMiOjI1LCJwcmVzc3VyZUtQYSI6MTAxLjMsImF0bW9zcGhlcmUiOiJhaXIiLCJodW1pZGl0eVBjdCI6NTAsIm1peFJwbSI6NTAwLCJtaXhNaW51dGVzIjo1LCJjdXJlTWludXRlcyI6MTIwLCJmb3JtaW5nIjoiY2FzdC1maWxtIn19fQ";
    const day = "eyJ2IjoxLCJraW5kIjoiYmVuY2giLCJleHBlcmltZW50Ijp7InBhcnRzIjpbeyJpZCI6InB1IiwicGN0IjoxMDB9XSwiY29uZGl0aW9ucyI6eyJ0ZW1wQyI6MjUsInByZXNzdXJlS1BhIjoxMDEuMywiYXRtb3NwaGVyZSI6ImFpciIsImh1bWlkaXR5UGN0Ijo1MCwibWl4UnBtIjo1MDAsIm1peE1pbnV0ZXMiOjUsImN1cmVNaW51dGVzIjoxNDQwLCJmb3JtaW5nIjoiZXh0cnVkZS1haXIifX19";
    expect(opened(twoHours)).toEqual({ parts: [{ id: "chitosan", pct: 2 }, { id: "acetic-acid", pct: 98 }], conditions: { ...conditions, cureMinutes: 120, forming: "cast-film" } });
    expect(opened(day)).toEqual({ parts: [{ id: "pu", pct: 100 }], conditions: { ...conditions, cureMinutes: 1440, forming: "extrude-air" } });
    // Opened and shared again, each is the same link, letter for letter.
    for (const old of [twoHours, day]) expect(encodeShare(decodeShare(old)!.payload)).toBe(old);
    for (const minutes of [0, 5, 60, 1440]) expect(opened(link(minutes)).conditions.cureMinutes).toBe(minutes);
  });
  it("keeps a time of up to ten days in a link and in what the page stores (a day was the most, and more fell back to the hour)", () => {
    expect(MAX_CURE_MINUTES).toBe(14400);
    for (const minutes of [1441, 5760, 14400]) {
      expect(opened(link(minutes)).conditions.cureMinutes).toBe(minutes);
      expect(cleanExperiment({ parts: [{ id: "pu", pct: 100 }], conditions: { ...conditions, cureMinutes: minutes } }, []).experiment.conditions.cureMinutes).toBe(minutes);
    }
    // Past ten days, and what is no time at all, is the hour the Bench starts with.
    for (const minutes of [14401, -1, 1e9]) expect(opened(link(minutes)).conditions.cureMinutes).toBe(60);
    // Genipin on silk needs four days: the Bench can now see it through.
    const silk = { parts: [{ id: "silk-fibroin", pct: 18 }, { id: "genipin", pct: 0.5 }, { id: "water", pct: 81.5 }], conditions: { ...conditions, cureMinutes: 5760 } };
    expect(simulate(opened(encodeShare({ v: 1, kind: "bench", experiment: silk }))).waitingFor).toBeUndefined();
    expect(simulate({ ...silk, conditions: { ...conditions, cureMinutes: 1440 } }).waitingFor).toBe("genipin-amine");
  });
  it.each(LOCALES)("gives a long time in days and hours as well as minutes, in %s", (locale) => {
    const es = locale === "es";
    expect(longTime(59, locale)).toBe("");
    expect(longTime(60, locale)).toBe("1 h");
    expect(longTime(90, locale)).toBe("1 h 30 min");
    expect(longTime(1440, locale)).toBe(es ? "1 día" : "1 day");
    expect(longTime(1500, locale)).toBe(es ? "1 día 1 h" : "1 day 1 h");
    expect(longTime(5760, locale)).toBe(es ? "4 días" : "4 days");
    expect(longTime(14400, locale)).toBe(es ? "10 días" : "10 days");
    for (const junk of [NaN, Infinity, -5]) expect(longTime(junk, locale)).toBe("");
    // The reports and the compare table say it beside the minutes once the minutes get long.
    expect(minutesText(60, "60", locale)).toBe("60 min");
    expect(minutesText(5760, "5760", locale)).toBe(es ? "5760 min (4 días)" : "5760 min (4 days)");
    const experiment = mix({ pu: 100 }, { forming: "extrude-air", cureMinutes: 5760 });
    const result = simulate(experiment, locale);
    expect(JSON.stringify(benchReport(experiment, result, undefined, undefined, locale))).toContain(es ? "5760 min (4 días)" : "5760 min (4 days)");
    const run = { name: "a", experiment, result };
    expect(JSON.stringify(compareRuns([run, { ...run, name: "b" }], locale).conditions)).toContain(es ? "5760 min (4 días)" : "5760 min (4 days)");
  });
  it("has a field in minutes that stops at ten days, with the time in words under it and quick choices", () => {
    expect(page).toContain('<label className="bench-field-label" htmlFor="bench-cure-minutes">{t("bench.cureTime")}</label>');
    expect(page).toContain("max={MAX_CURE_MINUTES}");
    expect(page).not.toContain('max="1440"');
    expect(page).toContain('setCondition("cureMinutes", Math.min(MAX_CURE_MINUTES, Math.max(0, Number(event.target.value) || 0)))');
    expect(page).toContain('{cureWords && <span className="bench-ph-hint" id="bench-cure-words">{t("bench.cure.inWords", { time: cureWords })}</span>}');
    expect(page).toContain("const CURE_CHOICES = [60, 1440, 5760, MAX_CURE_MINUTES];");
    expect(page).toContain('aria-label={t("bench.cure.setTo", { time: longTime(minutes, locale) })}');
  });
  it("says \"Nothing to set\" for a gum on the Bench page too", () => {
    // The rule now lives in displayLabels (noSetKey), shared with the nozzle card, and also covers a frozen mix.
    expect(page).toContain('return result.frozen || result.nothingToSet ? tr(locale, noSetKey(result, "bench.notSet")) : showTime(result.setSeconds, locale);');
    expect(noSetKey({ nothingToSet: true }, "bench.notSet")).toBe("bench.model.nothingToSet.short");
    expect(noSetKey({}, "bench.notSet")).toBe("bench.notSet");
    expect(page).toContain('<Metric label={t("bench.setTime")} value={showSet(result, locale)} />');
    expect(page).toContain("<span>{showSet(candidate.result, locale)}</span>");
    expect(page).not.toMatch(/showTime\((candidate\.)?result\.setSeconds, locale\)\}/);
  });
});

describe("Y18: clotted latex has one set time, that of its clot", () => {
  it.each(LOCALES)("takes the ten minutes of the clot rule as a strand too, and names no other time, in %s", (locale) => {
    const clot = (forming: Conditions["forming"], cureMinutes: number) => simulate(mix({ latex: 90, "formic-acid": 10 }, { forming, cureMinutes }), locale);
    for (const cureMinutes of [0, 1, 10, 60, 1440]) {
      // Before, the strand said 60 s, the time a thin thread takes to dry, while the pot said 600 s.
      const [pot, strand] = [clot("beaker", cureMinutes), clot("extrude-air", cureMinutes)];
      expect(pot).toMatchObject({ product: "clumps", setSeconds: 600 });
      expect(strand).toMatchObject({ product: "clumps", setSeconds: 600 });
      expect(strand.holdsSeconds).toBeUndefined();
      expect(strand.dried).toBeUndefined();
      expect(strand.warnings.map(({ text }) => text).join(" ")).not.toMatch(/1 min\b|60 s\b/);
    }
    // A cast layer of it is the clot until it has dried, and then a sheet: the two times go by their own names.
    expect(clot("cast-film", 60)).toMatchObject({ product: "clumps", setSeconds: 600 });
    expect(clot("cast-film", 1440)).toMatchObject({ product: "film", setSeconds: 86400, holdsSeconds: 600 });
    // The Lab shows the same for the strand.
    expect(analyze([{ id: "latex", pct: 90 }, { id: "formic-acid", pct: 10 }], locale)).toMatchObject({ product: "clumps", cureSeconds: 600 });
  });
  it("leaves the set time of what is not a clot as it was", () => {
    // A strand that gels slowly is still dry to the touch long before.
    expect(simulate(mix({ gelatin: 10, genipin: 1, water: 89 }, { forming: "extrude-air" }))).toMatchObject({ product: "solid", setSeconds: 60 });
    expect(simulate(mix({ pva: 10, water: 90 }, { forming: "extrude-air" }))).toMatchObject({ product: "solid", setSeconds: 60 });
    // Superglue stirred into water clots at once, in every forming.
    for (const forming of ["beaker", "extrude-air"] as const) expect(simulate(mix({ cyanoacrylate: 50, water: 50 }, { forming })).setSeconds).toBe(2);
  });
});
