import { describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS } from "./conditions";
import { benchById, localizeBenchIngredient } from "./library";
import { DEFAULT_DISSOLVE, dissolveTest } from "./materialTests";
import { benchPresets } from "./presets";
import { GENIPIN_MEASURED_C, genipinWarmth, pHActivity, puHumiditySlowdown } from "./reactions";
import { simulate } from "./simulate";
import { looseState, waterFreezesBelowC, waterFrozen } from "./state";
import { analyze, labConditionsLine, PRESETS } from "../formula";
import { byId, INGREDIENTS, localizeIngredient } from "../ingredients";
import { tr, type Locale } from "../i18n";
import { QUESTS, type MixQuest } from "../play/quests";
import type { Conditions, Experiment } from "./types";

const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({ parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const at = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => simulate(mix(parts, conditions), locale);
const texts = (run: ReturnType<typeof simulate>) => run.warnings.map(({ text }) => text);
const happened = (run: ReturnType<typeof simulate>, id: string) => run.events.find((event) => event.id === id);
const preset = (id: string) => benchPresets.find((item) => item.id === id)!.experiment;
const quest = (id: string) => QUESTS.find((item) => item.id === id) as MixQuest;
const stars = (id: string, experiment: Experiment) => quest(id).grade(experiment, simulate(experiment), "en").stars;
const LOCALES = ["en", "es"] as const;
const key = (name: string) => name as never;

describe("C1 and C16: hazards follow the GHS classes, and food only up to an amount", () => {
  it("does not call genipin edible: it is toxic if swallowed (H301)", () => {
    // Before: toxicity 1 and edible, so a gelatin gel with genipin read "Edible: Yes".
    expect(benchById.genipin).toMatchObject({ toxicity: 3, edible: false });
    expect(byId.genipin).toMatchObject({ toxicity: 3, edible: false });
    const gel = at({ gelatin: 10, genipin: 0.5, water: 89.5 }, { cureMinutes: 1440 });
    // C9-17: half a percent of it in a gel is not "toxic" by the rules for mixtures (that starts at a third; "harmful"
    // at 5 %), so the gel reads level 1, not food. It read 3, like the neat powder.
    expect(gel).toMatchObject({ product: "gel", edible: false, wetToxicity: 1 });
    expect(at({ gelatin: 10, genipin: 6, water: 84 }, { cureMinutes: 1440 }).wetToxicity).toBe(2);
    expect(at({ genipin: 40, water: 60 }).wetToxicity).toBe(3);
    expect(analyze([{ id: "gelatin", pct: 10 }, { id: "genipin", pct: 0.5 }, { id: "water", pct: 89.5 }], "en", 1440).edible).toBe(false);
    for (const locale of LOCALES) expect(localizeIngredient(byId.genipin, locale).notes).toMatch(/H301/);
    // Gelatin alone is food, as before.
    expect(at({ gelatin: 10, water: 90 }).edible).toBe(true);
  });
  it("gives each library value the level of its hazard statement", () => {
    // toxicity 3: H300/H301/H310/H311/H330/H331, H370, H360. 2: H302/H312/H332, H334, H361. skin 3: H314, H310/H311. 2: H317/H318. 1: H315/H319.
    const wanted: [string, "toxicity" | "skin", number][] = [
      ["genipin", "toxicity", 3], // H301
      ["borax", "toxicity", 3], // H360
      ["formic-acid", "toxicity", 3], // H331
      ["methanol", "toxicity", 3], // H301, H311, H331, H370
      ["glutaraldehyde", "toxicity", 3], // H301, H330
      ["dopamine", "toxicity", 2], // H302, H361
      ["trypsin", "toxicity", 2], // H334
      ["papain", "toxicity", 2],
      ["proteinase-k", "toxicity", 2],
      ["laccase", "toxicity", 2],
      ["tyrosinase", "toxicity", 2],
      ["hrp", "toxicity", 2], // H334
      ["transglutaminase", "toxicity", 2], // H334 like the other enzyme powders (C9-5): it was 1
      ["zncl2", "skin", 3], // H314: it was 2
      ["fecl3", "skin", 3], // H314
      ["methanol", "skin", 3], // H311: it was 1
      ["sodium-hydroxide", "skin", 3],
      ["formic-acid", "skin", 3],
      ["hrp", "skin", 2], // H317
      ["citric-acid", "skin", 1], // H319
    ];
    for (const [id, field, level] of wanted) expect(benchById[id][field], `${id} ${field}`).toBe(level);
    expect(benchById.hrp.edible).toBe(false);
    expect(benchById["spider-silk"].edible).toBe(false);
    expect(benchById.transglutaminase.edible).toBe(true);
    // The Lab's list and the Bench's library are one set of values.
    for (const item of INGREDIENTS) {
      expect(benchById[item.id], item.id).toMatchObject({ toxicity: item.toxicity, skin: item.skin, edible: item.edible });
      expect(benchById[item.id].edibleUpToPct, item.id).toBe(item.edibleUpToPct);
    }
  });
  it.each(LOCALES)("counts calcium chloride as food only up to the share used in food, and says so, in %s", (locale) => {
    // 21 CFR 184.1193: at most 2 % in any food. Before, edible went by the ingredient alone: 20 % in water read "Edible: Yes".
    expect(benchById.cacl2.edibleUpToPct).toBe(2);
    const strong = at({ cacl2: 20, water: 80 }, {}, locale);
    expect(strong.edible).toBe(false);
    expect(texts(strong)).toContain(tr(locale, key("bench.model.warning.foodUpTo"), { name: localizeBenchIngredient(benchById.cacl2, locale).name, limit: "2", percent: "20" }));
    for (const pct of [1, 2]) {
      const weak = at({ alginate: 2, cacl2: pct, water: 98 - pct }, {}, locale);
      expect(weak.edible, `${pct} %`).toBe(true);
      expect(texts(weak).join(" ")).not.toMatch(/2 %.*20 %|solo.*hasta/);
    }
    expect(at({ alginate: 2, cacl2: 2.1, water: 95.9 }, {}, locale).edible).toBe(false);
    expect(texts(strong).join(" ")).not.toMatch(/\{|undefined|NaN/);
  });
});

describe("C2: an enzyme slows towards the edge of its pH range and beyond it, and does not stop dead at the edge", () => {
  it("follows a bell-shaped curve with no step", () => {
    expect(pHActivity(8, [7, 9], 8)).toBe(1);
    // Before: 0 at pH 7.0 and at 9.0, the stated edges.
    expect(pHActivity(7, [7, 9], 8)).toBeGreaterThan(0.5);
    expect(pHActivity(9, [7, 9], 8)).toBeGreaterThan(0.5);
    expect(pHActivity(6, [7, 9], 8)).toBeGreaterThan(0.05);
    expect(pHActivity(6, [7, 9], 8)).toBeLessThan(0.2);
    expect(pHActivity(4, [7, 9], 8)).toBe(0);
    expect(pHActivity(12, [7, 9], 8)).toBe(0);
    let last = 0;
    for (let ph = 4.5; ph <= 8; ph += 0.1) {
      const now = pHActivity(ph, [7, 9], 8);
      expect(now).toBeGreaterThanOrEqual(last);
      // No tenth of a pH unit changes the rate by more than a tenth of its best, once it counts at all.
      if (last > 0) expect(now - last).toBeLessThan(0.1);
      last = now;
    }
  });
  it.each(LOCALES)("lets trypsin work in plain water at pH 7.0, and says how fast outside its range, in %s", (locale) => {
    const neutral = at({ gelatin: 10, water: 89, trypsin: 1 }, { tempC: 37 }, locale);
    expect(neutral.effectivePH).toBe(7);
    const cut = happened(neutral, "protease-digestion")!;
    // Before: activity 0, with the reason "effective pH 7.0 is outside the enzyme range 7–9".
    expect(cut.activity).toBeGreaterThan(0.3);
    expect(cut.status).not.toBe("blocked");
    expect(cut.reasons.join(" ")).not.toMatch(/outside|fuera/);
    // A little sour, it still runs, slowly, and the line says how slowly.
    const sour = happened(at({ gelatin: 10, water: 88.9, trypsin: 1, "citric-acid": 0.1 }, {}, locale), "protease-digestion")!;
    expect(sour.status).toBe("partial");
    expect(sour.reasons.join(" ")).toMatch(locale === "es" ? /trabaja a cerca del 3 %/ : /it runs at about 3 %/);
    // Far outside, it counts as none, and the line says that.
    const acid = happened(at({ gelatin: 30, water: 67, trypsin: 2, "citric-acid": 1 }, { tempC: 37 }, locale), "protease-digestion")!;
    expect(acid).toMatchObject({ status: "blocked", activity: 0 });
    expect(acid.reasons).toContain(tr(locale, "bench.reaction.reason.phRange", { min: "7", max: "9" }));
    for (const event of [cut, sour, acid]) expect(event.reasons.join(" ")).not.toMatch(/\{|undefined|NaN/);
  });
  it("gives the quest its stars for an enzyme that works, and none for one that does not", () => {
    const helper = quest("mix-enzyme-helper");
    const reference = simulate(helper.reference);
    expect(happened(reference, "protease-digestion")!.activity).toBeGreaterThan(0.5);
    expect(helper.grade(helper.reference, reference, "en").stars).toBe(3);
    // The reference really sits near the enzyme's best pH (it was at 7.01, on the very edge, with no activity).
    expect(Math.abs(reference.effectivePH - 8)).toBeLessThan(0.5);
    expect(stars("mix-enzyme-helper", mix({ gelatin: 30, water: 67, trypsin: 2, "citric-acid": 1 }, { tempC: 37 }))).toBe(0);
    // An event that says "partial" with nothing behind it earns nothing.
    const fake = { ...reference, events: reference.events.map((event) => (event.id === "protease-digestion" ? { ...event, status: "partial" as const, activity: 0 } : event)) };
    expect(helper.grade(helper.reference, fake, "en").stars).toBe(0);
  });
});

describe("C3: polyurethane cures slower in drier air, and does not stop at 30 % humidity", () => {
  const bead = (humidityPct: number, cureMinutes = 14400, extra: Partial<Conditions> = {}) => at({ pu: 100 }, { forming: "extrude-air", humidityPct, cureMinutes, ...extra });
  it("takes a time that goes with the moisture in the air, with no step", () => {
    expect([puHumiditySlowdown(100), puHumiditySlowdown(50), puHumiditySlowdown(25)]).toEqual([0.5, 1, 2]);
    // Before: 24 h at 30, 40 and 50 % alike, and no cure at all at 29 %.
    const hours = [10, 29, 30, 40, 50, 65, 90, 100].map((humidity) => bead(humidity).setSeconds / 3600);
    expect(hours.map((value) => Math.round(value * 10) / 10)).toEqual([120, 41.4, 40, 30, 24, 18.5, 13.3, 12]);
    // Ten days at 29 %: cured ("Solution" before).
    expect(bead(29)).toMatchObject({ product: "solid", tensileMPa: benchById.pu.tensileMPa });
    expect(happened(bead(29), "pu-moisture-cure")).toMatchObject({ status: "happened", activity: 1 });
  });
  it.each(LOCALES)("says nothing of a part cure at the data-sheet condition, and names the humidity elsewhere, in %s", (locale) => {
    const day = at({ pu: 100 }, { forming: "extrude-air", cureMinutes: 1440 }, locale);
    // Before: "partial 0.6: humidity 50% gives partial moisture-cure activity; 70% is needed" beside "Cured solid 45 MPa".
    expect(happened(day, "pu-moisture-cure")).toMatchObject({ status: "happened", activity: 1, reasons: [] });
    expect(day).toMatchObject({ product: "solid", tensileMPa: 45, setSeconds: 86400 });
    expect(JSON.stringify(day)).not.toMatch(/70 ?%/);
    const dry = at({ pu: 100 }, { forming: "extrude-air", cureMinutes: 1440, humidityPct: 30 }, locale);
    expect(dry.partCured ?? dry.events.some(({ progress }) => progress !== undefined)).toBeTruthy();
    expect(happened(dry, "pu-moisture-cure")!.reasons.join(" ")).toMatch(locale === "es" ? /humedad del 30 % el curado tarda unas 1,7 veces/ : /at 30 % humidity the cure takes about 1\.7 times/);
    expect(dry.tensileMPa).toBeLessThan(45);
  });
  it("needs some moisture: none in bone-dry air or in a dry gas", () => {
    expect(bead(0)).toMatchObject({ product: "solution" });
    expect(happened(bead(0), "pu-moisture-cure")).toMatchObject({ status: "blocked", activity: 0 });
    expect(happened(bead(50, 14400, { atmosphere: "nitrogen" }), "pu-moisture-cure")).toMatchObject({ status: "blocked" });
    expect(bead(1).product).toBe("solid");
  });
});

describe("C4: genipin runs faster warm and slower cold, with no window that switches it off", () => {
  const gel = { gelatin: 10, genipin: 0.5, water: 89.5 };
  const chitosan = { chitosan: 3, "acetic-acid": 50, water: 46, genipin: 1 };
  it("links at 50 °C, where it was switched off", () => {
    const warm = at(gel, { tempC: 50, cureMinutes: 1440 });
    // Before: "Solution" at confidence 100 %, since the rule stopped at 45 °C.
    expect(warm).toMatchObject({ product: "gel", confidence: 1 });
    expect(happened(warm, "genipin-amine")).toMatchObject({ status: "happened", activity: 1 });
    expect(happened(at(gel, { tempC: 5, cureMinutes: 1440 }), "genipin-amine")!.activity).toBeGreaterThan(0);
  });
  it("takes its time from the measured activation energy, 63 to 68 kJ/mol", () => {
    const seconds = (tempC: number) => at(chitosan, { tempC, cureMinutes: 0, mixMinutes: 0.01 }).setSeconds;
    expect(seconds(25)).toBe(86400);
    const temperatures = [5, 15, 25, 35, 45, 55, 60];
    const times = temperatures.map(seconds);
    for (let index = 1; index < times.length; index += 1) expect(times[index]).toBeLessThan(times[index - 1]);
    // Arrhenius between 25 and 35 °C: exp(Ea / R × (1/298.15 − 1/308.15)) is 2.29 for 63.2 kJ/mol and 2.43 for 67.8.
    expect(seconds(25) / seconds(35)).toBeGreaterThan(2.28);
    expect(seconds(25) / seconds(35)).toBeLessThan(2.44);
    expect(genipinWarmth(25)).toBeCloseTo(1, 6);
  });
  it.each(LOCALES)("says where the temperature is outside what was measured, and trusts the answer less there, in %s", (locale) => {
    expect(GENIPIN_MEASURED_C).toEqual([25, 55]);
    for (const tempC of [5, 60]) {
      const run = at(gel, { tempC, cureMinutes: 1440 }, locale);
      expect(run.notModelled).toContain(tr(locale, key("bench.model.outside.genipin"), { low: 25, high: 55, temperature: String(tempC) }));
      expect(run.confidence).toBeLessThan(1);
    }
    for (const tempC of [20, 25, 37, 50, 55]) expect(at(gel, { tempC, cureMinutes: 1440 }, locale).notModelled.join(" ")).not.toMatch(/25 to 55|entre 25 y 55/);
  });
});

describe("C5: the enzyme example breaks its gel, and a gel held only by cooling is not called crosslinked", () => {
  it.each(LOCALES)("ends as a liquid, as its name says, in %s", (locale) => {
    const run = simulate(preset("enzyme-breaks-gel"), locale);
    // Before: "Crosslinked gel", with the digestion at "partial 0.539" whatever the time.
    expect(run).toMatchObject({ product: "solution", setSeconds: 0 });
    expect(run.summary).toBe(tr(locale, key("bench.model.summary.digested")));
    expect(happened(run, "protease-digestion")).toMatchObject({ status: "happened", activity: 1 });
    expect(texts(run).join(" ")).not.toMatch(/\{|undefined|NaN/);
  });
  it.each(LOCALES)("follows the time: a gel at first, cut further the longer it is left, in %s", (locale) => {
    const left = (cureMinutes: number) => simulate({ ...preset("enzyme-breaks-gel"), conditions: { ...preset("enzyme-breaks-gel").conditions, cureMinutes } }, locale);
    const shares = [5, 10, 30, 60].map((minutes) => happened(left(minutes), "protease-digestion")!.progress ?? 1);
    for (let index = 1; index < shares.length; index += 1) expect(shares[index]).toBeGreaterThan(shares[index - 1]);
    expect(left(10).product).toBe("gel");
    expect(left(120).product).toBe("solution");
    expect(texts(left(10)).some((text) => text.startsWith(tr(locale, key("bench.model.warning.notDigested"), { given: "", percent: 0, time: "" }).slice(0, 12)))).toBe(true);
    // More enzyme is faster.
    const dose = (trypsin: number) => at({ gelatin: 20, water: 79 - trypsin, trypsin, "sodium-bicarbonate": 1 }, { tempC: 37, cureMinutes: 0, mixMinutes: 0.01 }, locale).events.find(({ id }) => id === "protease-digestion")!;
    expect(simulate(mix({ gelatin: 20, water: 77, trypsin: 2, "sodium-bicarbonate": 1 }, { tempC: 37, cureMinutes: 600 }), locale).product).toBe("solution");
    expect(dose(0.2).reasons[0]).not.toBe(dose(2).reasons[0]);
  });
  it.each(LOCALES)("names a plain gelatin gel for what it is, in %s", (locale) => {
    const jelly = at({ gelatin: 10, water: 90 }, {}, locale);
    // Before: "Crosslinked gel", with the summary of a connected network.
    expect(jelly).toMatchObject({ product: "gel", productLabel: tr(locale, key("bench.model.product.gelMelts")), summary: tr(locale, key("bench.model.summary.gelMelts")) });
    expect(jelly.productLabel).not.toBe(tr(locale, "bench.model.product.gel"));
    // What links for good keeps the name.
    expect(at({ gelatin: 10, genipin: 0.5, water: 89.5 }, { cureMinutes: 1440 }, locale).productLabel).toBe(tr(locale, "bench.model.product.gel"));
    expect(at({ alginate: 2, cacl2: 1, water: 97 }, {}, locale).productLabel).toBe(tr(locale, "bench.model.product.gel"));
    expect(analyze([{ id: "gelatin", pct: 10 }, { id: "water", pct: 90 }], locale).productLabel).toBe(simulate(mix({ gelatin: 10, water: 90 }, { forming: "extrude-air" }), locale).productLabel);
  });
});

describe("C6: the hazard of lye and of acids follows the pH the model computes", () => {
  it.each(LOCALES)("does not call the mussel glue corrosive at pH 8, and says why, in %s", (locale) => {
    const glue = simulate(preset("mussel-glue"), locale);
    expect(glue.effectivePH).toBeGreaterThan(7.5);
    expect(glue.effectivePH).toBeLessThan(9);
    // Before: wet, cured and skin all 3, since 0.25 % of lye counted in full though the baking soda had used it up.
    expect(glue.skin).toBeLessThanOrEqual(1);
    expect(glue.wetToxicity).toBeLessThan(3);
    expect(glue.curedToxicity).toBeLessThan(3);
    const lye = localizeBenchIngredient(benchById["sodium-hydroxide"], locale).name;
    expect(texts(glue)).toContain(tr(locale, key("bench.model.warning.neutralised"), { name: lye, ph: locale === "es" ? glue.effectivePH.toFixed(1).replace(".", ",") : glue.effectivePH.toFixed(1) }));
    expect(texts(glue).join(" ")).not.toMatch(/\{|undefined|NaN/);
  });
  it("still counts lye and acid in full where nothing has used them up", () => {
    expect(at({ water: 97.9, "sodium-hydroxide": 2.1 })).toMatchObject({ skin: 3, wetToxicity: 3, edible: false });
    // C12-3: below 2 % the label rules call lye irritating. The pH, 13.4, still burns skin.
    expect(at({ water: 99, "sodium-hydroxide": 1 })).toMatchObject({ skin: 3, wetToxicity: 2, edible: false });
    expect(at({ water: 99.75, "sodium-hydroxide": 0.25 })).toMatchObject({ skin: 3 });
    expect(at({ water: 90, "formic-acid": 10 })).toMatchObject({ skin: 3, wetToxicity: 3 });
    // Without water there is no pH: the whole amount counts.
    expect(at({ gelatin: 95, "sodium-hydroxide": 5 })).toMatchObject({ skin: 3, wetToxicity: 3 });
    // Neutralised by citric acid, the lye is a salt.
    const salt = at({ water: 96, "sodium-hydroxide": 1, "citric-acid": 3 });
    expect(salt.effectivePH).toBeGreaterThan(4);
    expect(salt.effectivePH).toBeLessThan(6);
    expect(salt).toMatchObject({ skin: 0, wetToxicity: 0 });
  });
  it("gives the quest its third star for the glue made with lye and baking soda", () => {
    // Before: two stars, for a skin hazard of 3 at pH 8.4.
    expect(stars("mix-sticky-situation", preset("mussel-glue"))).toBe(3);
    expect(stars("mix-sticky-situation", quest("mix-sticky-situation").reference)).toBe(3);
    // Lye alone, with nothing to use it up, still costs the star for skin.
    const harsh = mix({ mfp5: 20, water: 75, "sodium-hydroxide": 5 }, { cureMinutes: 1440 });
    expect(simulate(harsh).skin).toBe(3);
    expect(stars("mix-sticky-situation", harsh)).toBeLessThan(3);
  });
});

describe("C7: a linker with no chains to link makes no piece", () => {
  it("makes no adhesive of dopamine and baking soda alone, and no gel of glutaraldehyde and dopamine", () => {
    const dye = mix({ dopamine: 2, "sodium-bicarbonate": 2, water: 96 }, { cureMinutes: 1440 });
    // Before: "Adhesive" of 0 MPa beside "No structural polymer or protein is present", and three stars.
    expect(simulate(dye)).toMatchObject({ product: "nothing", tensileMPa: 0 });
    expect(stars("mix-sticky-situation", dye)).toBe(0);
    // Before: "Crosslinked gel" of 0 MPa.
    expect(at({ glutaraldehyde: 2, dopamine: 2, water: 96 }, { cureMinutes: 1440 }).product).toBe("nothing");
    expect(at({ genipin: 2, water: 98 }, { cureMinutes: 1440 }).product).toBe("nothing");
  });
  it("still makes the piece where there are chains, and still fizzes with none", () => {
    expect(at({ mfp5: 20, water: 78, "sodium-bicarbonate": 2 }, { cureMinutes: 1440 }).product).toBe("adhesive");
    expect(at({ gelatin: 10, glutaraldehyde: 0.5, water: 89.5 }, { cureMinutes: 600 }).product).toBe("gel");
    expect(simulate(preset("baking-soda-vinegar")).product).toBe("solution");
    expect(at({ nacl: 5, water: 95 }).product).toBe("nothing");
  });
});

describe("C8 and C12: the dissolve test and the run give one answer about water", () => {
  const both = (experiment: Experiment, liquid: typeof DEFAULT_DISSOLVE.liquid = "water", locale: Locale = "en") => {
    const run = simulate(experiment, locale);
    return { run, test: dissolveTest(experiment, run, { ...DEFAULT_DISSOLVE, liquid }, locale) };
  };
  it.each(LOCALES)("swells the chitosan film in water in both, in %s", (locale) => {
    const { run, test } = both(preset("chitosan-film"), "water", locale);
    // Before: the run said "swells" and its own dissolve test "No visible change".
    expect(run.water).toBe("swells");
    expect(test.verdict).toBe("swells");
    // The run no longer puts "Hours" beside a test that gives minutes for its 1 mm piece.
    expect(run.dissolveTime).toBe(tr(locale, "bench.model.water.swells"));
    expect(run.dissolveTime).not.toMatch(/^Hours|^Horas/);
    // Acid dissolves it and lye leaves it be, as before.
    expect(both(preset("chitosan-film"), "acidic", locale).test.verdict).toBe("dissolves");
    expect(both(preset("chitosan-film"), "alkaline", locale).test.verdict).toBe("no-change");
  });
  it.each(LOCALES)("does not let uncured glue blend into water while the run says it resists, in %s", (locale) => {
    const paste = both(mix({ pu: 100 }, { forming: "extrude-air", cureMinutes: 10 }), "water", locale);
    expect(paste.run).toMatchObject({ product: "solution", water: "resists" });
    // Before: "It's already a liquid mix; it just blends in."
    expect(paste.test.verdict).toBe("no-change");
    expect(paste.test.headline).toBe(tr(locale, key("bench.model.material.liquidApart")));
    expect(paste.test.notes).toContain(tr(locale, key("bench.model.material.puInWater")));
    const glue = both(mix({ cyanoacrylate: 100 }, { atmosphere: "nitrogen", cureMinutes: 0, mixMinutes: 0 }), "water", locale);
    if (glue.run.product === "solution") expect(glue.test.verdict).toBe(glue.run.water === "resists" ? "no-change" : "already-liquid");
  });
  it("lets a solution in water mix with more water", () => {
    for (const parts of [{ chitosan: 3, "acetic-acid": 50, water: 47 }, { mfp5: 15, water: 85 }, { pva: 10, water: 90 }, { "silk-fibroin": 10, water: 90 }] as Record<string, number>[]) {
      const { run, test } = both(mix(parts));
      // Before: chitosan and mussel protein dissolved in water "resist water".
      expect(run, JSON.stringify(parts)).toMatchObject({ product: "solution", water: "dissolves" });
      expect(test.verdict, JSON.stringify(parts)).toBe("already-liquid");
    }
  });
  it("never has a liquid blend in where the run says water does not take it up", () => {
    for (const experiment of [mix({ pu: 100 }, { forming: "extrude-air", cureMinutes: 5 }), mix({ pu: 70, pib: 25, cnf: 5 }, { forming: "extrude-air", cureMinutes: 5 }), mix({ pu: 100 }, { humidityPct: 0 })]) {
      const { run, test } = both(experiment);
      if (run.water === "resists") expect(test.verdict).not.toBe("already-liquid");
    }
  });
});

describe("C9: proteins with acid and base groups hold the pH", () => {
  it("does not let a trace of lye turn mussel protein into a glue", () => {
    const trace = at({ mfp5: 15, water: 84.999, "sodium-hydroxide": 0.001 });
    // Before: pH 10.4, as in pure water, and so an adhesive.
    expect(trace.effectivePH).toBeLessThan(7.5);
    expect(trace.product).toBe("solution");
    expect(at({ pva: 10, water: 89.999, "sodium-hydroxide": 0.001 }).effectivePH).toBeGreaterThan(10);
    for (const protein of ["silk-fibroin", "spider-silk", "collagen", "gelatin", "casein"]) expect(at({ [protein]: 10, water: 89.999, "sodium-hydroxide": 0.001 }).effectivePH, protein).toBeLessThan(8.5);
  });
  it("still turns basic with enough base", () => {
    expect(at({ mfp5: 20, water: 78, "sodium-bicarbonate": 2 }).effectivePH).toBeGreaterThan(7.5);
    expect(at({ mfp5: 15, water: 84, "sodium-hydroxide": 1 }).effectivePH).toBeGreaterThan(9);
    expect(at({ mfp5: 15, water: 85 }).effectivePH).toBeCloseTo(7, 0);
  });
});

describe("C10: nylon below its melting point stays as pieces", () => {
  it.each(LOCALES)("melts at 265 °C and not below, in %s", (locale) => {
    for (const tempC of [120, 200, 264]) {
      const cool = at({ nylon66: 100 }, { forming: "heat-cure", tempC }, locale);
      // Before: a "Solution" from an oven at 120 °C.
      expect(cool, String(tempC)).toMatchObject({ product: "clumps", setSeconds: 0, productLabel: tr(locale, key("bench.model.product.loosePieces")), summary: tr(locale, key("bench.model.summary.loosePieces")) });
    }
    expect(at({ nylon66: 100 }, { forming: "heat-cure", tempC: 270 }, locale)).toMatchObject({ product: "solid", tensileMPa: benchById.nylon66.tensileMPa });
    // Clots made by a reaction keep their name.
    expect(at({ latex: 90, "formic-acid": 10 }, {}, locale).productLabel).toBe(tr(locale, "bench.model.product.clumps"));
  });
});

describe("C11: silk does not fold in its own solvent or as a dry powder", () => {
  it.each(LOCALES)("stays dissolved in formic acid in a pot, and folds once the acid has left, in %s", (locale) => {
    const dope = at({ "spider-silk": 10, "formic-acid": 90 }, {}, locale);
    // Before: "happened", in the liquid that dissolves it.
    expect(happened(dope, "silk-beta-sheet")).toMatchObject({ status: "blocked", activity: 0, reasons: [tr(locale, key("bench.reaction.reason.silkInFormic"))] });
    expect(dope.product).toBe("solution");
    expect(texts(dope)).toContain(tr(locale, key("bench.model.warning.silkInFormic")));
    for (const forming of ["extrude-air", "cast-film"] as const) expect(happened(at({ "spider-silk": 10, "formic-acid": 90 }, { forming, cureMinutes: 1440 }, locale), "silk-beta-sheet")!.status, forming).toBe("happened");
    expect(happened(at({ "spider-silk": 10, "formic-acid": 60, ethanol: 30 }, {}, locale), "silk-beta-sheet")!.status).toBe("happened");
  });
  it.each(LOCALES)("does nothing as a dry powder, in %s", (locale) => {
    const powder = at({ "spider-silk": 100 }, { forming: "extrude-air" }, locale);
    expect(happened(powder, "silk-beta-sheet")).toMatchObject({ status: "blocked", activity: 0 });
    expect(texts(powder)).toContain(tr(locale, key("bench.model.warning.silkDry")));
    expect(texts(powder)).not.toContain(tr(locale, "bench.model.warning.silk"));
  });
});

describe("C13: the words fit a piece that cured in room air", () => {
  it.each(LOCALES)("does not speak of heat where nothing was heated, in %s", (locale) => {
    const strand = at({ pu: 100 }, { forming: "extrude-air", cureMinutes: 1440 }, locale);
    // Before: "Heat and cure conditions form a solid" for a strand cured at 25 °C.
    expect(strand.summary).toBe(tr(locale, key("bench.model.summary.solidCured")));
    expect(strand.summary).not.toMatch(/Heat|calor/i);
    // An oven keeps the sentence.
    // C9-3: five hours, which sulfur alone needs at 145 °C (about 3.5). The half hour that stood here no longer cures it.
    expect(at({ latex: 97, sulfur: 3 }, { forming: "heat-cure", tempC: 145, cureMinutes: 300 }, locale).summary).toBe(tr(locale, "bench.model.summary.solid"));
  });
  it.each(LOCALES)("does not say on the Lab that a strand has dried right through, in %s", (locale) => {
    for (const minutes of [60, 1440, 5760]) expect(labConditionsLine(minutes, locale)).not.toMatch(/dried right through|seco del todo/);
    // The polyurethane example after one hour is still a paste, and nothing on the page says it has dried.
    const rubber = analyze(PRESETS.find(({ nameKey }) => nameKey === "formula.preset.rubber")!.parts, locale, 60);
    expect(rubber.solid).toBe(false);
    expect([rubber.summary, labConditionsLine(60, locale), ...rubber.checks.map(({ text }) => text)].join(" ")).not.toMatch(/dried right through|seco del todo/);
  });
});

describe("C14: ice and saturated air", () => {
  it.each(LOCALES)("says that the water is ice, and trusts the answer little, in %s", (locale) => {
    const strand = at({ pva: 10, water: 90 }, { forming: "extrude-air", tempC: -20 }, locale);
    // Before: "dries in 5 min" at −20 °C at confidence 85 %, with no word of ice.
    expect(texts(strand)).toContain(tr(locale, key("bench.model.warning.frozen"), { temperature: "-20" }));
    expect(strand.notModelled).toContain(tr(locale, key("bench.model.outside.frozen")));
    // C17: it no longer shows a product with little trust: it shows no piece at all (see round9.test.ts).
    expect(strand).toMatchObject({ product: "nothing", frozen: true, setSeconds: 0, tensileMPa: 0 });
    expect(at({ gelatin: 10, water: 90 }, { tempC: -3 }, locale)).toMatchObject({ product: "nothing", frozen: true });
    // Above freezing nothing changes.
    const room = at({ pva: 10, water: 90 }, { forming: "extrude-air", tempC: 1 }, locale);
    expect(texts(room).join(" ")).not.toMatch(/ice|hielo/);
    expect(room.frozen).toBeUndefined();
  });
  it("lowers the freezing point with salt and alcohol, by one rule for the run and the tests", () => {
    expect(waterFreezesBelowC(mix({ pva: 10, water: 90 }).parts)).toBeCloseTo(0, 6);
    expect(waterFreezesBelowC(mix({ pva: 100 }).parts)).toBeUndefined();
    // 40 parts of alcohol to 50 of water: far below −20 °C.
    const spirit = mix({ pva: 10, water: 50, ethanol: 40 }, { tempC: -20 });
    expect(waterFrozen(spirit)).toBe(false);
    expect(texts(simulate(spirit)).join(" ")).not.toMatch(/ ice\b/);
    // A pinch of salt does not keep water liquid at −20 °C (before, the pot test took any half percent as enough).
    const pinch = mix({ water: 99, nacl: 1 }, { tempC: -20 });
    expect(waterFrozen(pinch)).toBe(true);
    expect(looseState(pinch)).toBe("frozen");
    expect(looseState(mix({ water: 80, nacl: 20 }, { tempC: -5 }))).toBe("liquid");
    expect(looseState(mix({ water: 100 }, { tempC: -1 }))).toBe("frozen");
  });
  it.each(LOCALES)("dries nothing into saturated air, and says so, in %s", (locale) => {
    for (const forming of ["extrude-air", "cast-film"] as const) {
      const damp = at({ pva: 10, water: 90 }, { forming, humidityPct: 100, cureMinutes: 14400 }, locale);
      // Before: "dries in 50 min" as a strand.
      expect(damp, forming).toMatchObject({ product: "solution" });
      expect(damp.dried, forming).toBeUndefined();
      expect(texts(damp), forming).toContain(tr(locale, key("bench.model.warning.saturatedAir")));
    }
    // Just under saturation it dries, far more slowly than in half-damp air.
    const slow = at({ pva: 10, water: 90 }, { forming: "extrude-air", humidityPct: 99, cureMinutes: 600 }, locale);
    expect(slow).toMatchObject({ product: "solid", dried: true });
    expect(slow.setSeconds).toBeGreaterThan(10 * at({ pva: 10, water: 90 }, { forming: "extrude-air" }, locale).setSeconds);
    // A liquid that is not water leaves into damp air all the same.
    expect(texts(at({ nylon66: 15, "formic-acid": 85 }, { forming: "extrude-air", humidityPct: 100 }, locale))).not.toContain(tr(locale, key("bench.model.warning.saturatedAir")));
  });
});

describe("C15: the Lab does not tell a mix with dopamine to add dopamine", () => {
  const silk = PRESETS.find(({ nameKey }) => nameKey === "formula.preset.silkAdhesive")!.parts;
  it.each(LOCALES)("says why the dopamine does not grip, in %s", (locale) => {
    const tips = analyze(silk, locale).checks.map(({ text }) => text);
    // Before: "Low stickiness. Add an adhesive (dopamine for wet grip, …)" on a mix with 2 % dopamine.
    expect(tips).not.toContain(tr(locale, "formula.check.lowTack"));
    expect(tips).toContain(tr(locale, key("formula.check.lowTackNeedsPH")));
    // The tip names only what the Lab or the Bench has: baking soda is on the Bench.
    expect(tr(locale, key("formula.check.lowTackNeedsPH"))).toMatch(locale === "es" ? /En el Banco/ : /On the Bench/);
    for (const name of ["lowTackNeedsPH", "lowTackOnWay", "lowTackHas"]) {
      const text = tr(locale, key(`formula.check.${name}`));
      expect(text).not.toBe(`formula.check.${name}`);
      expect(text.length).toBeLessThanOrEqual(220);
      expect(text).not.toMatch(/\{|undefined|NaN/);
    }
  });
  it("keeps the tip for a mix without it, and names the wait where the dopamine is on its way", () => {
    expect(analyze([{ id: "pva", pct: 8 }, { id: "borax", pct: 0.5 }, { id: "water", pct: 91.5 }], "en").checks.map(({ text }) => text)).toContain(tr("en", "formula.check.lowTack"));
    // With borax the mix is basic enough: after an hour the dopamine has only begun.
    const basic = [{ id: "silk-fibroin", pct: 18 }, { id: "dopamine", pct: 1 }, { id: "borax", pct: 1 }, { id: "water", pct: 80 }];
    for (const minutes of [60, 1440, 5760] as const) {
      const lab = analyze(basic, "en", minutes);
      const tips = lab.checks.map(({ text }) => text);
      expect(tips).not.toContain(tr("en", "formula.check.lowTack"));
      if (lab.solid && lab.tack < 4) expect(tips.some((text) => [tr("en", key("formula.check.lowTackOnWay")), tr("en", key("formula.check.lowTackHas")), tr("en", key("formula.check.lowTackNeedsPH"))].includes(text))).toBe(true);
    }
  });
});
