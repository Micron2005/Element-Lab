import { describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS } from "./conditions";
import { fireRisks, mixingHeat, OVEN_FILLS_G, swappingMetals } from "./heat";
import { bathHazard, simulate } from "./simulate";
import { clashes } from "./violent";
import type { Conditions, Experiment } from "./types";
import { tr, type Locale } from "../i18n";
import { insideFor } from "../inside";
import { DAILY_POOL } from "../play/daily";
import { QUESTS, type MixQuest } from "../play/quests";
import { compileTemplate } from "../play/templates";

const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({ parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const at = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => simulate(mix(parts, conditions), locale);
type Run = ReturnType<typeof simulate>;
const said = (run: Run) => run.warnings.map(({ text }) => text).join(" | ");
const bad = (run: Run) => run.warnings.filter(({ level }) => level === "bad").map(({ text }) => text).join(" | ");
const lessons = (experiment: Experiment) => insideFor(experiment, simulate(experiment, "en"), "en").happened.map(({ lessonId }) => lessonId);
const INTO: Partial<Conditions> = { forming: "extrude-bath", cureMinutes: 10, mixRpm: 900, mixMinutes: 3 };
const LOCALES = ["en", "es"] as const;

describe("C12-1: metal powder in a salt of copper or iron", () => {
  it("gives the heat of the swap, as by hand", () => {
    // 20 g of copper sulfate is 0.1253 mol, and 10 g of magnesium is plenty: 0.1253 x 532 = 66.7 kJ.
    expect(mixingHeat(mix({ "element-mg": 10, cuso4: 20, water: 70 })).kJ).toBeCloseTo(66.7, 0);
    // 2 g of zinc is 0.0306 mol, less than the copper: 0.0306 x 219 = 6.7 kJ.
    expect(mixingHeat(mix({ "element-zn": 2, cuso4: 10, water: 88 })).kJ).toBeCloseTo(6.7, 1);
    // Aluminium 5 g in lye 10 g: 0.1853 mol x 415 = 76.9 kJ, and 11.1 kJ of the lye dissolving.
    expect(mixingHeat(mix({ "element-al": 5, "sodium-hydroxide": 10, water: 85 })).kJ).toBeCloseTo(76.9 + 11.1, 0);
  });
  it.each(["element-mg", "element-zn", "element-mn", "iron-powder"])("%s in both salts is never said to be harmless", (metal) => {
    for (const salt of ["cuso4", "fecl3"]) for (const locale of LOCALES) {
      const run = at({ [metal]: 10, [salt]: 20, water: 70 }, {}, locale);
      expect(bad(run)).toContain(tr(locale, "bench.model.warning.heat.howMetal"));
      expect(run.wetToxicity).toBeGreaterThanOrEqual(2);
      expect(run.events.some(({ id, status }) => id === "filler-reinforcement" && status === "happened")).toBe(true);
    }
  });
  it("names hydrogen where there is hydrogen: in iron(III) chloride, and with magnesium", () => {
    expect(said(at({ "element-zn": 10, fecl3: 20, water: 70 }))).toMatch(/hydrogen/i);
    expect(said(at({ "element-mg": 10, cuso4: 20, water: 70 }))).toMatch(/hydrogen/i);
    expect(said(at({ "element-zn": 10, cuso4: 20, water: 70 }))).not.toMatch(/hydrogen gas/i);
  });
  it("aluminium keeps its skin in copper sulfate, until there is chloride", () => {
    expect(swappingMetals(mix({ "element-al": 10, cuso4: 20, water: 70 })).metals).toEqual([]);
    expect(swappingMetals(mix({ "element-al": 10, cuso4: 20, nacl: 2, water: 68 })).metals).toEqual(["element-al"]);
  });
  it("nothing dry, nothing with copper itself, and no trace", () => {
    for (const parts of [{ "element-mg": 50, cuso4: 50 }, { "element-cu": 10, cuso4: 20, water: 70 }, { "element-zn": 0.1, cuso4: 5, water: 94.9 }] as Record<string, number>[]) expect(swappingMetals(mix(parts)).metals).toEqual([]);
  });
  it("the same pair in the bath is a line of the reactions too", () => {
    const run = at({ pva: 12, "element-mg": 5, water: 83 }, { ...INTO, bathId: "cuso4" });
    expect(bad(run)).toMatch(/hydrogen/i);
    expect(run.events.some(({ id, status }) => id === "filler-reinforcement" && status === "happened")).toBe(true);
  });
});

describe("C12-2 and C12-3: sour and slippery by strength", () => {
  it("lemon juice is sour, not corrosive, in the pot and as a bath", () => {
    for (const locale of LOCALES) for (const acid of [3, 4, 6, 10]) {
      const run = at({ "citric-acid": acid, water: 100 - acid }, {}, locale);
      expect(run.skin).toBe(1);
      expect(bad(run)).not.toMatch(/corros/i);
      expect(said(run)).toContain(tr(locale, "bench.model.warning.sourEyes", { ph: run.effectivePH.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }));
    }
    expect(bathHazard("citric-acid")).toMatchObject({ corrosive: false, sour: true, skin: 1 });
    const thread = at({ alginate: 4, water: 96 }, { ...INTO, bathId: "citric-acid" });
    expect(bad(thread)).not.toMatch(/corrosive/i);
  });
  it("another acid beside it is still corrosive", () => {
    expect(bad(at({ "citric-acid": 5, "formic-acid": 5, water: 90 }))).toMatch(/corrosive/i);
    expect(bad(at({ "citric-acid": 5, fecl3: 10, water: 85 }))).toMatch(/corrosive/i);
  });
  it("a trace of formic acid or lye is mild, and the strong ones burn as before", () => {
    const worst = (run: Run) => Math.max(run.wetToxicity, run.skin);
    for (const acid of [0.05, 0.1, 0.5]) expect(worst(at({ "formic-acid": acid, water: 100 - acid }))).toBeLessThanOrEqual(1);
    expect(at({ "sodium-hydroxide": 0.1, water: 99.9 })).toMatchObject({ wetToxicity: 1, skin: 2 });
    for (const acid of [10, 50, 100]) expect(at({ "formic-acid": acid, water: 100 - acid }).skin).toBe(3);
    for (const lye of [1, 2, 5, 30]) { const run = at({ "sodium-hydroxide": lye, water: 100 - lye }); expect(run.skin).toBe(3); expect(bad(run)).not.toBe(""); }
  });
});

describe("C12-4, C12-9 and C12-10: fire and heat", () => {
  it("superglue in a hot oven has a line about fire and fumes", () => {
    for (const locale of LOCALES) for (const tempC of [90, 120, 200]) {
      const run = at({ cyanoacrylate: 100 }, { forming: "heat-cure", tempC }, locale);
      expect(bad(run)).toContain(locale === "es" ? "humos" : "sharp fumes");
      expect(run.wetToxicity).toBe(3);
    }
    expect(fireRisks(mix({ cyanoacrylate: 100 }, { tempC: 25 }))).toEqual([]);
  });
  it("each liquid has its own grams to fill an oven: the lower limit x 60 L / 24.5 L x its molar mass", () => {
    for (const [id, limit, molar] of [["ethanol", 0.033, 46.07], ["methanol", 0.06, 32.04], ["formic-acid", 0.18, 46.03]] as const) expect(Math.abs(OVEN_FILLS_G[id] - ((60 * limit) / 24.5) * molar)).toBeLessThan(0.5);
    expect(bad(at({ "formic-acid": 100 }, { tempC: 60 }))).toContain("about 20 g");
  });
  it("counts lye dissolving in neat formic acid", () => {
    // 0.1 mol of each: 4.45 + 5.58 = 10.0 kJ.
    expect(mixingHeat(mix({ "sodium-hydroxide": 4, "formic-acid": 96 })).kJ).toBeCloseTo(10.0, 1);
  });
  it("says what the heat is of only where it is so", () => {
    const salt = at({ cacl2: 20, water: 80 });
    expect(said(salt)).toMatch(/kJ of heat/);
    expect(said(salt)).not.toMatch(/lye/i);
  });
});

describe("C12-5 and C12-7: no stars for a dangerous or a hollow way", () => {
  const stars = (id: string, experiment: Experiment) => (QUESTS.find((item) => item.id === id) as MixQuest).grade(experiment, simulate(experiment, "en"), "en").stars;
  const FILM: Partial<Conditions> = { forming: "cast-film", cureMinutes: 1440 };
  it("the film and the glue", () => {
    expect(stars("mix-vanishing-film", mix({ pva: 12, water: 88 }, FILM))).toBe(3);
    for (const extra of [{ "sodium-hydroxide": 2 }, { "formic-acid": 5 }, { fecl3: 1 }] as Record<string, number>[]) expect(stars("mix-vanishing-film", mix({ pva: 10, ...extra, water: 90 - Object.values(extra)[0] }, FILM))).toBeLessThan(3);
    const glue = { mfp5: 20, water: 78, "sodium-bicarbonate": 2 };
    expect(stars("mix-sticky-situation", mix(glue, { cureMinutes: 3000 }))).toBe(3);
    expect(stars("mix-sticky-situation", mix({ ...glue, water: 77, "element-pb": 1 }, { cureMinutes: 3000 }))).toBeLessThan(3);
  });
  const daily = (find: (targets: NonNullable<Extract<(typeof DAILY_POOL)[number], { type: "mix" }>["targets"]>) => boolean) => compileTemplate("daily-test", DAILY_POOL.find((item) => item.type === "mix" && find(item.targets))!) as MixQuest;
  const grade = (quest: MixQuest, experiment: Experiment) => quest.grade(experiment, simulate(experiment, "en"), "en");
  it("the daily mixes", () => {
    const protease = daily((targets) => Boolean(targets.mustHappen?.includes("protease-digestion")));
    expect(grade(protease, mix({ gelatin: 0.1, trypsin: 0.0001, water: 99.8999 })).stars).toBeLessThan(3);
    expect(grade(protease, mix({ gelatin: 30, water: 67, trypsin: 2, "sodium-bicarbonate": 1 }, { tempC: 37 })).stars).toBe(3);
    const latex = daily((targets) => Boolean(targets.mustInclude?.includes("latex")));
    expect(grade(latex, mix({ pva: 12, sulfur: 0.1, water: 87.9 }, FILM)).stars).toBeLessThan(3);
    const fibre = daily((targets) => Boolean(targets.needsProtein));
    expect(grade(fibre, mix({ alginate: 4, water: 96 }, { ...INTO, bathId: "cacl2" })).stars).toBeLessThan(3);
    expect(grade(fibre, mix({ "spider-silk": 44, water: 45, ethanol: 5, glycerol: 6 }, { ...INTO, bathId: "ethanol" })).stars).toBe(3);
  });
});

describe("C12-6, C12-11, C12-12 and C12-13", () => {
  it("See inside teaches what the run says, with the partner in the bath", () => {
    expect(lessons(mix({ pva: 12, "element-zn": 5, water: 83 }, { ...INTO, bathId: "citric-acid" }))).toContain("metal-gas");
    expect(lessons(mix({ pva: 12, "element-al": 5, water: 83 }, { ...INTO, bathId: "sodium-hydroxide" }))).toContain("metal-gas");
    expect(lessons(mix({ "element-zn": 5, cuso4: 5, water: 90 }))).toContain("metal-swap");
  });
  it("gelatin in hot water gets weaker, and only dry heat or hotter chars it", () => {
    for (const tempC of [85, 95]) { const run = at({ gelatin: 10, water: 90 }, { tempC }); expect(bad(run)).toBe(""); expect(said(run)).toContain("shorter chains"); }
    expect(bad(at({ gelatin: 100 }, { tempC: 150, forming: "heat-cure" }))).toMatch(/chars/);
  });
  it("dilute vinegar is not called a fuel, glycerol is", () => {
    expect(clashes(mix({ "acetic-acid": 75, "hydrogen-peroxide": 25 })).filter(({ why }) => why === "peroxideFuel")).toEqual([]);
    expect(clashes(mix({ glycerol: 20, "hydrogen-peroxide": 30, water: 50 })).map(({ why }) => why)).toContain("peroxideFuel");
  });
  it("tells how much gas a strong fizz gives, and that a closed bottle can burst", () => {
    // 30 g of soda is 0.357 mol and the acid has 0.468: 0.357 x 24.5 = 8.7 L.
    expect(said(at({ "sodium-bicarbonate": 30, "citric-acid": 30, water: 40 }))).toContain("About 8.7 L of gas");
    expect(said(at({ "sodium-bicarbonate": 30, "citric-acid": 30, water: 40 }, {}, "es"))).toContain("unos 8,7 L de gas");
    expect(said(at({ "sodium-bicarbonate": 0.2, "citric-acid": 0.2, water: 99.6 }))).not.toMatch(/closed bottle/);
  });
});
