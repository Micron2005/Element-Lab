import { afterEach, describe, expect, it } from "vitest";
import { compareRuns } from "./compare";
import { DEFAULT_CONDITIONS } from "./conditions";
import { CUSTOM_PREFIX, emptyDraft, firstWrong, parseStoredCustom, validateCustomDraft, type CustomDraft } from "./custom";
import { localizeBenchIngredient, missingFrom, setCustomIngredients } from "./library";
import { DEFAULT_DISSOLVE, dissolveTest, heatTest } from "./materialTests";
import { DEFAULT_SHOT, shootTest } from "./shootTest";
import { simulate } from "./simulate";
import { checkCartridge } from "./twoPart";
import { analyze } from "../formula";
import { tr } from "../i18n";
import { benchReport } from "../labReport";
import type { Conditions, Experiment } from "./types";

const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({ parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const event = (experiment: Experiment, id: string) => simulate(experiment).events.find((item) => item.id === id);
const own = (changes: Partial<CustomDraft>, id = `${CUSTOM_PREFIX}one`) => {
  const made = validateCustomDraft({ ...emptyDraft(), name: "Mine", density: "1", ...changes }, id);
  if (!("ingredient" in made)) throw new Error(JSON.stringify(made.errors));
  return made.ingredient;
};
afterEach(() => setCustomIngredients([]));

describe("a trace of what links the chains", () => {
  const LINKERS = [["glutaraldehyde", 0.005], ["genipin", 0.005], ["transglutaminase", 0.01]] as const;
  it.each(LINKERS)("of %s leaves gelatin a gel that melts, and enough of it does not", (linker, perGram) => {
    const tempC = linker === "transglutaminase" ? 45 : 40;
    const with_ = (share: number, conditions: Partial<Conditions> = {}) => mix({ gelatin: 10, [linker]: 10 * perGram * share, water: 90 }, conditions);
    expect(event(with_(0.02, { tempC }), "gelatin-thermogel")?.status).toBe("blocked");
    expect(event(with_(1, { tempC }), "gelatin-thermogel")?.status).not.toBe("blocked");
    const melts = (share: number) => {
      // C17: at 24 °C the enzyme runs at about a fifth of its best rate on the smooth curve (it was 42 % on the straight
      // line), so an hour is not enough for it: it is given four, as the measured gels were (da Silva et al. 2014: 3.5 h).
      const run = with_(share, { tempC: 24, ...(linker === "transglutaminase" ? { cureMinutes: 240 } : {}) });
      return heatTest(run, simulate(run), { maxTempC: 60, minutes: 10, atmosphere: "air" }).events.some(({ kind }) => kind === "melt");
    };
    expect([melts(0.02), melts(2)]).toEqual([true, false]);
    const warm = (share: number) => {
      // C17: at 24 °C the enzyme runs at about a fifth of its best rate on the smooth curve (it was 42 % on the straight
      // line), so an hour is not enough for it: it is given four, as the measured gels were (da Silva et al. 2014: 3.5 h).
      const run = with_(share, { tempC: 24, ...(linker === "transglutaminase" ? { cureMinutes: 240 } : {}) });
      return dissolveTest(run, simulate(run), { ...DEFAULT_DISSOLVE, tempC: 45 }).verdict;
    };
    expect(warm(0.02)).toBe("dissolves");
    expect(warm(2)).not.toBe("dissolves");
  });
  it("of calcium does not make an alginate film swell like a linked one", () => {
    const film = (calcium: number) => {
      const run = mix({ alginate: 5, cacl2: calcium, water: 95 - calcium }, { forming: "cast-film", cureMinutes: 1440 });
      return dissolveTest(run, simulate(run), { ...DEFAULT_DISSOLVE, liquid: "salt-water" }).notes.join(" ");
    };
    expect(film(0.5)).toMatch(/sodium/i);
    expect(film(0.002)).toBe(film(0));
  });
});

describe("arsenic in the heat", () => {
  it("turns straight to gas at 616 °C and never melts", () => {
    const run = mix({ "element-as": 100 }, { forming: "heat-cure" });
    const heated = heatTest(run, simulate(run), { maxTempC: 1000, minutes: 10, atmosphere: "nitrogen" });
    expect(heated.events.map(({ tempC, kind }) => [tempC, kind])).toEqual([[616, "evaporate"]]);
    expect(heated.events[0].text).toMatch(/straight to gas/);
  });
});

describe("chitosan and formic acid", () => {
  it("dissolves in it, on the Lab page and on the Bench", () => {
    expect(analyze([{ id: "chitosan", pct: 3 }, { id: "formic-acid", pct: 2 }, { id: "water", pct: 95 }]).checks.map(({ text }) => text).join(" ")).not.toMatch(/does not dissolve/);
    expect(simulate(mix({ chitosan: 5, "formic-acid": 95 }, { forming: "cast-film", cureMinutes: 1440 })).product).toBe("film");
  });
  it("does not dissolve in plain water", () => {
    expect(analyze([{ id: "chitosan", pct: 3 }, { id: "water", pct: 97 }]).checks.map(({ text }) => text).join(" ")).toMatch(/does not dissolve/);
  });
});

describe("amounts that count", () => {
  it("works citrate against copper sulfate out with the salt itself, 159.6 g/mol", () => {
    // 1 g of CuSO4 is 6.27 mmol, 1 g of sodium citrate 3.88 mmol: 62 % is held.
    expect(event(mix({ alginate: 2, cuso4: 1, "sodium-citrate": 1, water: 96 }), "alginate-fe-zn")?.activity).toBeCloseTo(1 - 159.6 / 258, 2);
  });
  it("asks as much enzyme for an own polymer ticked as a protein as for a protein", () => {
    const activity = (category: CustomDraft["category"], enzyme: number) => {
      const item = own({ category, traits: ["protein"] });
      setCustomIngredients([item]);
      return event(mix({ [item.id]: 10, transglutaminase: enzyme, water: 90 - enzyme }, { tempC: 45 }), "transglutaminase")!.activity;
    };
    expect(activity("polymer", 0.001)).toBeCloseTo(activity("protein", 0.001), 3);
    expect(activity("polymer", 0.001)).toBeLessThan(0.1);
    expect(activity("polymer", 0.1)).toBeGreaterThan(0.1);
  });
});

describe("numbers typed with a comma", () => {
  const cost = (costPerKg: string, locale: "en" | "es") => validateCustomDraft({ ...emptyDraft(), name: "Mine", density: "1", costPerKg }, "custom-x", locale);
  const read = (typed: string, locale: "en" | "es") => { const made = cost(typed, locale); return "ingredient" in made ? made.ingredient.costPerKg : made.errors.costPerKg; };
  it("reads thousands in English, and says so when it is no number", () => {
    expect(read("1,000", "en")).toBe(1000);
    expect(read("12,500.5", "en")).toBe(12500.5);
    for (const typed of ["1,5", "0,001", "1,00", "1,0000"]) expect(read(typed, "en"), typed).toBe(tr("en", "bench.custom.validation.cost"));
  });
  it("reads a decimal comma in Spanish", () => {
    expect(read("1,5", "es")).toBe(1.5);
    expect(read("1.5", "es")).toBe(1.5);
    // Round 7 (U5): in Spanish a point before three digits parts thousands, so this is a thousand and a half and no longer refused.
    expect(read("1.000,5", "es")).toBe(1000.5);
    expect(read("1,000.5", "es")).toBe(tr("es", "bench.custom.validation.cost"));
  });
  it("finds the first wrong box from the top of the form", () => {
    const made = validateCustomDraft({ ...emptyDraft(), costPerKg: "x", density: "", tack: "11" }, "custom-x");
    expect("errors" in made && firstWrong(made.errors)).toBe("name");
    expect(firstWrong({ costPerKg: "x", density: "x" })).toBe("density");
    expect(firstWrong({})).toBeUndefined();
  });
});

describe("an own ingredient that was deleted", () => {
  const item = own({ category: "polymer", tensileMPa: "50" });
  const experiment = mix({ [item.id]: 20, water: 80 });
  it("is told, and makes the answer unsure", () => {
    setCustomIngredients([item]);
    const before = simulate(experiment);
    expect(missingFrom(experiment)).toEqual([]);
    setCustomIngredients([]);
    expect(missingFrom(experiment)).toEqual([item.id]);
    for (const locale of ["en", "es"] as const) {
      const after = simulate(experiment, locale);
      expect(after.warnings[0]).toEqual({ level: "bad", text: tr(locale, "bench.model.warning.missing") });
      expect(after.confidence).toBeLessThanOrEqual(0.2);
      const shot = shootTest(experiment, before, DEFAULT_SHOT, locale);
      expect([shot.verdict, shot.headline, shot.jet]).toEqual(["nothing-to-shoot", tr(locale, "bench.model.shoot.missing"), null]);
      expect(checkCartridge("B", experiment.parts, experiment.conditions, locale).message).toBe(tr(locale, "bench.model.shoot.missing"));
    }
  });
  it("is told when it was the bath, but only while something is pushed into it", () => {
    const bath = mix({ alginate: 3, water: 97 }, { forming: "extrude-bath", bathId: item.id });
    expect(simulate(bath).warnings[0]?.text).toBe(tr("en", "bench.model.warning.missing"));
    expect(missingFrom({ ...bath, conditions: { ...bath.conditions, forming: "beaker" } })).toEqual([]);
    expect(missingFrom(mix({ [item.id]: 0, water: 100 }))).toEqual([]);
  });
  it("never shows its id in a comparison", () => {
    const runs = [experiment, mix({ water: 100 }, { forming: "extrude-bath", bathId: item.id })].map((one, index) => ({ name: `R${index}`, experiment: one, result: simulate(one) }));
    for (const locale of ["en", "es"] as const) {
      const table = compareRuns(runs, locale);
      expect([JSON.stringify([table.ingredients.map(({ name }) => name), table.conditions, table.why])].join()).not.toContain(CUSTOM_PREFIX);
      expect(table.ingredients[0].name).toBe(tr(locale, "bench.deletedIngredient"));
    }
    expect(JSON.stringify(runs.map(({ experiment, result }) => benchReport(experiment, result)))).not.toContain(CUSTOM_PREFIX);
    // A run keeps what its own ingredients were, so the name is still known.
    expect(compareRuns(runs.map((run) => ({ ...run, own: [item] }))).ingredients[0].name).toBe("Mine");
  });
  it("says when its values were changed between two runs", () => {
    const stronger = { ...item, tensileMPa: 90 };
    const table = (second: typeof item) => compareRuns([[item], [second]].map((list, index) => {
      setCustomIngredients(list);
      return { name: `R${index}`, experiment, result: simulate(experiment), own: list };
    }));
    expect(table(stronger).why).toContain(tr("en", "bench.model.compare.whyOwnChanged", { run: "R1", ingredient: "Mine" }));
    expect(table({ ...item, notes: "Other words" }).why).toEqual([tr("en", "bench.model.compare.noDifferences")]);
  });
});

describe("comparing runs", () => {
  const plainRun = (parts: Record<string, number>) => { const experiment = mix(parts); return { name: "", experiment, result: simulate(experiment) }; };
  it("finds the same mix in other amounts the same, and leaves out parts of 0 %", () => {
    const table = compareRuns([plainRun({ gelatin: 5, water: 20 }), plainRun({ gelatin: 20, water: 80, borax: 0 })]);
    expect(table.ingredients.map(({ id, pcts, changed }) => [id, pcts, changed])).toEqual([["gelatin", [20, 20], false], ["water", [80, 80], false]]);
    expect(table.why).toEqual([tr("en", "bench.model.compare.noDifferences")]);
    expect(compareRuns([plainRun({ gelatin: 1, water: 2 }), plainRun({ gelatin: 33.33, water: 66.67 })]).ingredients.some(({ changed }) => changed)).toBe(false);
  });
  it("still tells a trace, with its amount", () => {
    const table = compareRuns([plainRun({ gelatin: 10, water: 90 }), plainRun({ gelatin: 10, water: 89.98, genipin: 0.02 })]);
    expect(table.ingredients[2].changed).toBe(true);
    expect(table.why.join(" ")).toContain("0.02%");
  });
  it("does not call a mix that never sets the faster one", () => {
    const sets = plainRun({ gelatin: 10, water: 90 });
    const runs = [{ ...sets, result: { ...sets.result, setSeconds: 300 } }, { ...sets, result: { ...sets.result, setSeconds: 0 } }];
    const deltas = (list: typeof runs) => compareRuns(list).measures.find(({ label }) => label === tr("en", "bench.model.compare.measure.setTime"))!.deltas[1];
    expect([deltas(runs), deltas([...runs].reverse())]).toEqual(["—", "—"]);
  });
});

describe("the words an own ingredient gets by itself", () => {
  it("are in the language of the page, also after a reload, and typed ones stay", () => {
    const made = validateCustomDraft({ ...emptyDraft(), name: "Mío", density: "1" }, "custom-x", "es");
    if (!("ingredient" in made)) throw new Error("not made");
    const [again] = parseStoredCustom(JSON.parse(JSON.stringify([made.ingredient])));
    for (const locale of ["es", "en"] as const) {
      const shown = localizeBenchIngredient(again, locale);
      expect([shown.notes, shown.bonding]).toEqual([tr(locale, "bench.custom.notesDefault"), tr(locale, "bench.custom.bondingDefault")]);
    }
    expect(localizeBenchIngredient({ ...again, notes: "Hola" }, "en").notes).toBe("Hola");
  });
  it("calls thickness by the same name everywhere", () => {
    expect(tr("es", "bench.custom.thickness")).toContain("Viscosidad");
    expect(tr("es", "bench.custom.validation.thickness")).toContain("viscosidad");
  });
});

describe("a trace of sulfur in hot rubber", () => {
  const rubber = (sulfur: number) => mix({ latex: 95 - sulfur, sulfur, zno: 5 }, { tempC: 150, mixRpm: 300, cureMinutes: 30, forming: "heat-cure" });
  it("does not vulcanize it, and enough of it does", () => {
    const [trace, cured] = [simulate(rubber(0.0001)), simulate(rubber(2))];
    expect(cured.tensileMPa).toBeGreaterThan(3 * trace.tensileMPa);
    expect(trace.tensileMPa).toBeCloseTo(simulate(mix({ latex: 95, zno: 5 }, { tempC: 150, mixRpm: 300, cureMinutes: 30, forming: "heat-cure" })).tensileMPa, 0);
  });
  it("says that it is too little, in both languages", () => {
    for (const locale of ["en", "es"] as const) {
      const said = tr(locale, "bench.model.warning.tooLittleSulfur");
      expect(simulate(rubber(0.0001), locale).warnings.map(({ text }) => text)).toContain(said);
      expect(simulate(rubber(2), locale).warnings.map(({ text }) => text)).not.toContain(said);
    }
  });
});
