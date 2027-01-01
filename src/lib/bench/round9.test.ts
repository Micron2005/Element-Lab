import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS } from "./conditions";
import { compareRuns } from "./compare";
import { edibleLabel, noSetKey } from "./displayLabels";
import { CUSTOM_PREFIX, emptyDraft, validateCustomDraft } from "./custom";
import { benchById, benchLibrary, localizeBenchIngredient, missingFrom, setCustomIngredients } from "./library";
import { DEFAULT_DISSOLVE, DEFAULT_STICK, dissolveTest, stickTest } from "./materialTests";
import { benchPresets } from "./presets";
import { CATECHOL_TOO_SLOW, catecholPHSlowdown, enzymeWarmth, ironLinkShare, PU_BUBBLES_FROM_C, PU_LINKS_LET_GO_C } from "./reactions";
import { FOOD_MAIN_SHARE_PCT, simulate } from "./simulate";
import { looseState, mixFrozen } from "./state";
import { fmtTime } from "./time";
import { analyze, PRESETS, waterLabel } from "../formula";
import { tr, type Locale } from "../i18n";
import { QUESTS, type MixQuest } from "../play/quests";
import type { BenchIngredient, Conditions, Experiment } from "./types";

const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({ parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const at = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => simulate(mix(parts, conditions), locale);
const texts = (run: ReturnType<typeof simulate>) => run.warnings.map(({ text }) => text);
const happened = (run: ReturnType<typeof simulate>, id: string) => run.events.find((event) => event.id === id)!;
const listed = (parts: Record<string, number>) => Object.entries(parts).map(([id, pct]) => ({ id, pct }));
const LOCALES = ["en", "es"] as const;
const key = (name: string) => name as never;
const BROKEN = /\{|\}|undefined|NaN|Infinity/;

afterEach(() => setCustomIngredients([]));

describe("C17a: an enzyme's speed follows temperature on one smooth curve", () => {
  const enzymes = benchLibrary.filter((item) => item.enzyme);
  it("rises to the best temperature and falls off beyond it, with no step anywhere", () => {
    expect(enzymes.length).toBeGreaterThanOrEqual(7);
    for (const { id, enzyme } of enzymes) {
      const rate = (tempC: number) => enzymeWarmth(tempC, enzyme!);
      expect(rate(enzyme!.optT), id).toBeCloseTo(1, 2);
      // Never a jump from one degree to the next (the steepest is the fall as heat unfolds it: 15 % of the best rate per °C).
      for (let tempC = -10; tempC < enzyme!.denatureT + 10; tempC += 1) expect(Math.abs(rate(tempC + 1) - rate(tempC)), `${id} at ${tempC} °C`).toBeLessThan(0.16);
      // Rising all the way to the best temperature, falling after it.
      for (let tempC = 0; tempC < enzyme!.optT; tempC += 1) expect(rate(tempC + 1), `${id} at ${tempC} °C`).toBeGreaterThanOrEqual(rate(tempC));
      for (let tempC = enzyme!.optT; tempC < enzyme!.denatureT + 5; tempC += 1) expect(rate(tempC + 1), `${id} at ${tempC} °C`).toBeLessThanOrEqual(rate(tempC));
      // Where the window used to end the enzyme still works, slowly; unfolded by heat it does not.
      expect(rate(enzyme!.minT), id).toBeGreaterThan(0.02);
      expect(rate(enzyme!.denatureT), id).toBe(0);
    }
    // Twice as fast per 10 °C well below the best temperature (about 50 kJ/mol).
    const trypsin = benchById.trypsin.enzyme!;
    expect(enzymeWarmth(15, trypsin) / enzymeWarmth(5, trypsin)).toBeGreaterThan(1.8);
    expect(enzymeWarmth(15, trypsin) / enzymeWarmth(5, trypsin)).toBeLessThan(2.3);
  });
  it.each(LOCALES)("does not stop trypsin dead one degree below its old window, and says how fast it runs, in %s", (locale) => {
    // Before: at 16 °C "below minimum temperature (17 °C)" and nothing happened; at 17 °C the factor was 0 too.
    const digest = (tempC: number) => happened(at({ gelatin: 10, water: 89, trypsin: 1 }, { tempC, cureMinutes: 600 }, locale), "protease-digestion");
    for (const tempC of [10, 16, 17, 18]) {
      const event = digest(tempC);
      expect(event.status, `${tempC} °C`).not.toBe("blocked");
      expect(event.activity, `${tempC} °C`).toBeGreaterThan(0.5);
      expect(event.reasons.join(" "), `${tempC} °C`).toMatch(locale === "es" ? /de su mejor velocidad \(la mejor, a 37 °C\)/ : /of its best rate \(best at 37 °C\)/);
      expect(event.reasons.join(" "), `${tempC} °C`).not.toMatch(/outside|minimum|fuera|mínima/);
      expect(event.reasons.join(" "), `${tempC} °C`).not.toMatch(BROKEN);
    }
    expect(Math.abs(digest(16).activity - digest(18).activity)).toBeLessThan(0.1);
    // Heat is said as what it is.
    expect(digest(45).reasons.join(" ")).toMatch(locale === "es" ? /el calor está deshaciendo la enzima/ : /heat is unfolding the enzyme/);
    expect(digest(55)).toMatchObject({ status: "blocked", activity: 0 });
    expect(digest(55).reasons[0]).toBe(locale === "es" ? "desnaturalizada a 55 °C" : "denatured at 55 °C");
  });
  it("lets transglutaminase work in the fridge, slowly, and keeps its measured 3.5 h at 37 °C", () => {
    // Before: below 5 °C nothing. da Silva et al. 2014: 3.5 h at 37 °C.
    const gel = (tempC: number, cureMinutes: number) => at({ gelatin: 10, water: 88, transglutaminase: 2 }, { tempC, cureMinutes });
    expect(happened(gel(4, 600), "transglutaminase").status).toBe("partial");
    expect(happened(gel(4, 600), "transglutaminase").progress!).toBeGreaterThan(0.05);
    expect(gel(37, 600).setSeconds).toBeGreaterThan(3 * 3600);
    expect(gel(37, 600).setSeconds).toBeLessThan(4 * 3600);
    expect(gel(50, 600).setSeconds).toBe(6480);
  });
});

describe("C17a: an enzyme that is only slow gets as far when it is given the time", () => {
  it("links gelatin as fully at 37 °C or in a cool room as at its best temperature, only later", () => {
    // Before: at 37 °C "partial" for ever (71 % of the links however long it was left), and a weaker gel for it.
    const gel = (tempC: number, cureMinutes: number) => at({ gelatin: 10, water: 88, transglutaminase: 2 }, { tempC, cureMinutes });
    const best = gel(50, 1440);
    expect(happened(best, "transglutaminase")).toMatchObject({ status: "happened", activity: 1 });
    for (const [tempC, minutes] of [[37, 1440], [45, 1440], [25, 2880]] as const) {
      const run = gel(tempC, minutes);
      expect(happened(run, "transglutaminase"), `${tempC} °C`).toMatchObject({ status: "happened", activity: 1 });
      expect(run.waitingFor, `${tempC} °C`).toBeUndefined();
    }
    // The reason still says how slow it is, and the time shown is longer the further from the best temperature.
    expect(happened(gel(37, 1440), "transglutaminase").reasons.join(" ")).toMatch(/at 37 °C the enzyme runs at about 51 % of its best rate \(best at 50 °C\)/);
    // (Above 35 °C, where the gelatin does not set by itself and the enzyme's time is the one shown.)
    expect(gel(37, 60).setSeconds).toBeGreaterThan(gel(45, 60).setSeconds);
    expect(gel(45, 60).setSeconds).toBeGreaterThan(gel(50, 60).setSeconds);
    // Given only an hour it has got less far in the cool than at its best: the time, not the end, is what differs.
    expect(happened(gel(25, 60), "transglutaminase").activity).toBeLessThan(happened(gel(37, 60), "transglutaminase").activity);
    expect(happened(gel(37, 60), "transglutaminase").activity).toBeLessThan(happened(gel(50, 60), "transglutaminase").activity);
    // Denatured it does nothing, however long it is left.
    expect(happened(gel(70, 14400), "transglutaminase")).toMatchObject({ status: "blocked", activity: 0 });
    // Peroxidase on silk at 37 °C, where it was measured (Hasturk et al. 2020: 40 to 52 min): finished after two hours.
    const silk = at({ "silk-fibroin": 10, water: 89, hrp: 0.5, "hydrogen-peroxide": 0.5 }, { tempC: 37, cureMinutes: 120 });
    expect(happened(silk, "hrp-crosslinking").status).toBe("happened");
    expect(silk.setSeconds).toBeGreaterThan(40 * 60);
    expect(silk.setSeconds).toBeLessThan(60 * 60);
  });
});

describe("C17b: air oxidises a catechol faster the more basic the mix, with no switch at pH 7.5", () => {
  it("has one law for the speed: about tenfold per pH unit near neutral, levelling off above pH 9", () => {
    expect(catecholPHSlowdown(9)).toBe(1);
    expect(catecholPHSlowdown(7) / catecholPHSlowdown(8)).toBeGreaterThan(8);
    expect(catecholPHSlowdown(7) / catecholPHSlowdown(8)).toBeLessThanOrEqual(10);
    expect(catecholPHSlowdown(6) / catecholPHSlowdown(7)).toBeGreaterThan(9.5);
    expect(catecholPHSlowdown(11) / catecholPHSlowdown(12)).toBeLessThan(1.01);
    // No step: 0.05 of a pH unit never changes it by more than 10^0.05.
    for (let pH = 4; pH < 12; pH += 0.05) expect(catecholPHSlowdown(pH) / catecholPHSlowdown(pH + 0.05), `pH ${pH}`).toBeLessThan(1.123);
    expect(CATECHOL_TOO_SLOW).toBe(1000);
  });
  it("lets a neutral mix go on slowly instead of stopping it, and gives a time that follows pH", () => {
    const neutral = (cureMinutes: number) => at({ mfp5: 15, water: 85 }, { cureMinutes });
    // Before: "effective pH must be at least 7.5", blocked, whatever the time.
    expect(neutral(1440).effectivePH).toBe(7);
    expect(happened(neutral(1440), "catechol-oxidation").status).toBe("partial");
    const progress = [1440, 5760, 14400].map((minutes) => happened(neutral(minutes), "catechol-oxidation").progress!);
    expect(progress[0]).toBeGreaterThan(0.05);
    expect(progress[1]).toBeGreaterThan(progress[0]);
    expect(progress[2]).toBeGreaterThan(progress[1]);
    // About a month at pH 7, three days at pH 8, 16 h at pH 9 (Alfieri et al. 2018 for the 16 h).
    const DAY = 86400;
    expect(neutral(1440).setSeconds).toBeGreaterThan(25 * DAY);
    expect(neutral(1440).setSeconds).toBeLessThan(35 * DAY);
    const soda = at({ mfp5: 15, water: 83, "sodium-bicarbonate": 2 }, { cureMinutes: 1440 });
    // C10-7: baking soda in water is at pH 8.3 after a day, when its carbon dioxide has left, and the links take
    // under two days. It read pH 7.9 and four days, with all the carbonic acid kept in the liquid.
    expect(soda.effectivePH).toBeGreaterThan(8.2);
    expect(soda.effectivePH).toBeLessThan(8.5);
    expect(soda.setSeconds).toBeGreaterThan(1.2 * DAY);
    expect(soda.setSeconds).toBeLessThan(2.5 * DAY);
    const lye = at({ mfp5: 15, water: 84.8, "sodium-hydroxide": 0.2 }, { cureMinutes: 1440 });
    expect(lye.effectivePH).toBeGreaterThan(8.9);
    expect(lye.setSeconds).toBeLessThan(17 * 3600);
    expect(happened(lye, "catechol-oxidation").status).toBe("happened");
  });
  it("does not step at pH 7.5: a little more base makes it a little stickier after a day", () => {
    // Unbuffered, a trace of lye carries the pH from 7 to 8: the stickiness after one day follows without a jump.
    const runs = Array.from({ length: 41 }, (_, index) => at({ mfp5: 15, water: 85 - index / 2000, "sodium-hydroxide": index / 2000 }, { cureMinutes: 1440 }));
    expect(runs.some(({ effectivePH }) => effectivePH > 7.2 && effectivePH < 7.5)).toBe(true);
    expect(runs.some(({ effectivePH }) => effectivePH > 7.5 && effectivePH < 7.8)).toBe(true);
    for (let index = 1; index < runs.length; index += 1) {
      expect(runs[index].tack, `pH ${runs[index].effectivePH}`).toBeGreaterThanOrEqual(runs[index - 1].tack);
      const [low, high] = [runs[index - 1], runs[index]];
      // Before: 0 links below pH 7.5 and all of them above it.
      expect(high.tack - low.tack, `pH ${low.effectivePH} to ${high.effectivePH}`).toBeLessThan(0.3 + 2.5 * (high.effectivePH - low.effectivePH));
    }
  });
  it.each(LOCALES)("says so in the reaction's line and in the time note, in %s", (locale) => {
    const run = at({ mfp5: 15, water: 85 }, { cureMinutes: 1440 }, locale);
    const reasons = happened(run, "catechol-oxidation").reasons.join(" ");
    expect(reasons).toMatch(locale === "es" ? /a pH 7,0 el aire oxida el catecol unas 45 veces más despacio que a pH 9/ : /at pH 7\.0 air oxidises catechol about 45 times more slowly than at pH 9/);
    expect(reasons).not.toMatch(BROKEN);
    const note = tr(locale, key("bench.model.timeNote.catechol"));
    expect(run.notModelled).toContain(note);
    expect(note).toMatch(/pH 9/);
    expect(note).toMatch(locale === "es" ? /por cada unidad de pH/ : /for each pH unit/);
    expect(note).toMatch(locale === "es" ? /regla aproximada/ : /rule of thumb/);
    expect(note).not.toMatch(/does not change it with pH|no lo cambia con el pH/);
    expect(note.length).toBeLessThanOrEqual(220);
    // In a sour mix it is over a thousand times slower: stopped, with that reason.
    const sour = happened(at({ mfp5: 15, water: 80, "citric-acid": 5 }, { cureMinutes: 1440 }, locale), "catechol-oxidation");
    expect(sour.status).toBe("blocked");
    expect(sour.reasons.join(" ")).toMatch(locale === "es" ? /más de mil veces más despacio/ : /more than a thousand times more slowly/);
    // Long times are written in days, not in thousands of hours.
    expect(fmtTime(30 * 86400, locale)).toBe(locale === "es" ? "30 días" : "30 days");
    expect(fmtTime(86400, locale)).toBe(locale === "es" ? "24,0 h" : "24.0 h");
  });
  it.each(LOCALES)("lets iron tie catechol groups a little more with each step of pH, with no switch at 7.5 either, in %s", (locale) => {
    // Before: 40 % of the links below pH 7.5 and all of them from 7.5 on.
    const runs = [at({ mfp5: 15, fecl3: 1, water: 84 }, { atmosphere: "nitrogen" }, locale), ...Array.from({ length: 21 }, (_, index) => at({ mfp5: 15, fecl3: 1, "sodium-citrate": 3, water: 81 - index / 40, "sodium-hydroxide": index / 40 }, { atmosphere: "nitrogen" }, locale))];
    // C10-7: the buffer is citrate now. With baking soda the carbon dioxide leaves, and these mixes start at pH 7.6,
    // so they no longer walk through pH 6.5 to 7.5.
    const iron = runs.map((run) => ({ pH: run.effectivePH, ...happened(run, "catechol-iron") })).filter(({ pH }) => pH <= 9);
    expect(iron.some(({ pH }) => pH < 6.5)).toBe(true);
    expect(iron.filter(({ pH }) => pH > 6.5 && pH < 7.5).length).toBeGreaterThanOrEqual(3);
    expect(iron.some(({ pH }) => pH > 7.5)).toBe(true);
    for (const { pH, activity } of iron) expect(activity, `pH ${pH}`).toBeCloseTo(ironLinkShare(pH), 2); // C19: below pH 5.6 the share now falls to none at pH 5 (one arm), as measured
    for (let index = 1; index < iron.length; index += 1) expect(iron[index].activity - iron[index - 1].activity, `pH ${iron[index].pH}`).toBeLessThan(0.05 + 0.6 * (iron[index].pH - iron[index - 1].pH));
    const sour = iron.find(({ pH }) => pH > 6.6 && pH < 7.4);
    if (sour) expect(sour.reasons.join(" ")).toMatch(locale === "es" ? /el hierro sujeta el catecol con menos brazos: cerca del \d+ % de los enlaces/ : /iron holds catechol by fewer arms: about \d+ % of the links/);
    for (const { reasons } of iron) expect(reasons.join(" ")).not.toMatch(BROKEN);
  });
  it("keeps the mussel-glue example and the glue quest true to their texts", () => {
    const glue = benchPresets.find(({ id }) => id === "mussel-glue")!.experiment;
    const run = simulate(glue);
    expect(run.effectivePH).toBeGreaterThan(8.5);
    expect(run.product).toBe("adhesive");
    expect(run.waitingFor).toBeUndefined();
    expect(run.tack).toBeGreaterThan(4.5);
    const quest = QUESTS.find((item) => item.id === "mix-sticky-situation") as MixQuest;
    const stars = (experiment: Experiment) => quest.grade(experiment, simulate(experiment), "en").stars;
    // C10-7: 3000 minutes, a little over two days, so that the reference's own run is finished: at the pH 8.3 of
    // baking soda that has lost its carbon dioxide the links take 41 hours. (C9-16 had 6000 for the 99 hours at pH 7.9.)
    expect(quest.reference.conditions.cureMinutes).toBe(3000);
    expect(stars(quest.reference)).toBe(3);
    // The same mix left one night has not finished: it does not earn them.
    expect(stars({ ...quest.reference, conditions: { ...quest.reference.conditions, cureMinutes: 1440 } })).toBeLessThan(3);
  });
});

describe("C17c: a frozen mix is told as frozen, not as a product that ran", () => {
  it.each(LOCALES)("says in the set-time card and the compare table that nothing sets until it thaws, in %s", (locale) => {
    // Seen on the page: "Set time: Doesn't set on its own" under "Frozen", as if the mix were one that never sets.
    const frozen = mix({ pva: 10, water: 90 }, { tempC: -20, forming: "extrude-air", cureMinutes: 1440 });
    const warm = mix({ pva: 10, water: 90 }, { forming: "extrude-air", cureMinutes: 1440 });
    const words = tr(locale, key("bench.model.setTime.frozen"));
    expect(words).toMatch(locale === "es" ? /nada fragua hasta que se descongele/ : /nothing sets until it thaws/);
    expect(tr(locale, noSetKey(simulate(frozen, locale), "bench.notSet"))).toBe(words);
    expect(tr(locale, noSetKey(simulate(mix({ glycerol: 100 }), locale), "bench.notSet"))).toBe(tr(locale, "bench.notSet"));
    expect(tr(locale, noSetKey(simulate(mix({ pib: 100 }), locale), "bench.notSet"))).toBe(tr(locale, key("bench.model.nothingToSet.short")));
    const table = compareRuns([
      { name: "a", experiment: frozen, result: simulate(frozen, locale) },
      { name: "b", experiment: warm, result: simulate(warm, locale) },
    ], locale);
    const row = table.measures.find(({ label }) => label === tr(locale, "bench.model.compare.measure.setTime"))!;
    expect(row.values[0]).toBe(words);
    expect(row.values[1]).not.toBe(words);
  });

  it.each(LOCALES)("shows no product, strength or drying time beside the ice warning, in %s", (locale) => {
    // Before: "Cured solid", 75 MPa and a drying time, with the ice warning next to them.
    const strand = at({ pva: 10, water: 90 }, { tempC: -20, forming: "extrude-air", cureMinutes: 1440 }, locale);
    expect(strand).toMatchObject({ product: "nothing", frozen: true, tensileMPa: 0, elongationPct: 0, toughnessMJm3: 0, tack: 0, setSeconds: 0, water: "none" });
    expect(strand.productLabel).toBe(tr(locale, key("bench.model.product.frozen")));
    expect(strand.summary).toBe(tr(locale, key("bench.model.summary.frozen")));
    expect(strand.summary).toMatch(locale === "es" ? /nada reacciona ni se seca hasta que se descongele/ : /nothing reacts or dries until it thaws/);
    expect(strand.dissolveTime).toBe(tr(locale, key("bench.model.water.frozen")));
    for (const field of ["stillWet", "dried", "holdsSeconds", "waitingFor", "partCured", "uncured", "nothingToSet"] as const) expect(strand[field], field).toBeUndefined();
    expect(texts(strand)[0]).toBe(tr(locale, key("bench.model.warning.frozen"), { temperature: locale === "es" ? "−20" : "−20" }).replace("−20", texts(strand)[0].match(/[-−]20/)![0]));
    expect(texts(strand).join(" ")).not.toMatch(/Still wet|Sigue mojado|Not finished|Sin terminar|dry after|seco tras/);
    // What it is on thawing the model cannot say: it says that.
    expect(strand.notModelled).toContain(tr(locale, key("bench.model.outside.frozen")));
    expect([...texts(strand), ...strand.notModelled, strand.summary, strand.productLabel, strand.dissolveTime].join(" ")).not.toMatch(BROKEN);
    // A reaction in the ice is stopped, with the ice as its reason.
    for (const frozen of [at({ gelatin: 10, genipin: 0.5, water: 89.5 }, { tempC: -5, cureMinutes: 1440 }, locale), at({ alginate: 2, cacl2: 2, water: 96 }, { tempC: -10 }, locale)]) {
      expect(frozen).toMatchObject({ product: "nothing", frozen: true, setSeconds: 0, tensileMPa: 0 });
      expect(frozen.events.length).toBeGreaterThan(0);
      for (const event of frozen.events) expect(event).toMatchObject({ status: "blocked", activity: 0, reasons: [tr(locale, key("bench.reaction.reason.frozen"))] });
    }
  });
  it("freezes only what is water, and only below its freezing point", () => {
    expect(mixFrozen(mix({ pva: 10, water: 90 }, { tempC: -20 }))).toBe(true);
    expect(looseState(mix({ pva: 10, water: 90 }, { tempC: -20 }))).toBe("frozen");
    expect(at({ pva: 10, water: 90 }, { tempC: 1, forming: "extrude-air", cureMinutes: 1440 }).frozen).toBeUndefined();
    // Salt water at −5 °C is still liquid; polyurethane holds no water at all.
    expect(at({ pva: 10, nacl: 15, water: 75 }, { tempC: -5 }).frozen).toBeUndefined();
    expect(at({ pu: 100 }, { tempC: -20, forming: "extrude-air", cureMinutes: 1440 }).frozen).toBeUndefined();
    expect(at({ pu: 100 }, { tempC: -20, forming: "extrude-air", cureMinutes: 1440 }).product).not.toBe("nothing");
    // What is dangerous stays dangerous.
    expect(at({ "sodium-metal": 5, water: 95 }, { tempC: -20 }).product).toBe("dangerous");
  });
});

describe("C17d: the stick test gives no holding weight for a liquid", () => {
  it.each(LOCALES)("says of uncured polyurethane that it is still liquid: it wets but does not hold, in %s", (locale) => {
    // Before: "Holds only 0.612 kg on Glass" for a liquid five minutes out of the tube.
    const glue = mix({ pu: 100 }, { forming: "extrude-air", cureMinutes: 5 });
    const run = simulate(glue, locale);
    expect(run.product).toBe("solution");
    const stick = stickTest(glue, run, DEFAULT_STICK, locale);
    expect(stick).toMatchObject({ verdict: "no-stick", holdsKg: 0, bondMPa: 0 });
    expect(stick.headline).toBe(tr(locale, key("bench.model.material.stillLiquid"), { surface: tr(locale, key("bench.model.material.surface.glass")) }));
    expect(stick.headline).toMatch(locale === "es" ? /moja la superficie, pero no sostiene nada/ : /it wets the surface but does not hold/);
    expect([stick.headline, ...stick.notes].join(" ")).not.toMatch(/0[.,]612|peels|tears|se despega|se rompe/);
    // It keeps the note that says how long to press it.
    expect(stick.notes.join(" ")).toMatch(locale === "es" ? /24,0 h/ : /24\.0 h/);
    expect(stick.metrics.map(({ value }) => value).join(" ")).not.toMatch(BROKEN);
    // Fresh superglue with no moisture to start it, and a digested gel, are liquids too.
    const dry = mix({ cyanoacrylate: 100 }, { atmosphere: "nitrogen", forming: "cast-film" });
    expect(stickTest(dry, simulate(dry, locale), DEFAULT_STICK, locale)).toMatchObject({ verdict: "no-stick", holdsKg: 0 });
  });
  it("still weighs what a cured piece holds", () => {
    const cured = mix({ pu: 100 }, { forming: "extrude-air", cureMinutes: 1440 });
    expect(simulate(cured).product).toBe("solid");
    expect(stickTest(cured, simulate(cured), DEFAULT_STICK, "en").holdsKg).toBeGreaterThan(0.1);
    const glue = benchPresets.find(({ id }) => id === "mussel-glue")!.experiment;
    expect(stickTest(glue, simulate(glue), DEFAULT_STICK, "en")).toMatchObject({ verdict: "sticks" });
  });
});

describe("C17e: where no piece was made there is no stickiness and no water answer", () => {
  const NO_PIECE: Record<string, number>[] = [
    { dopamine: 2, "sodium-bicarbonate": 2, water: 96 },
    { glutaraldehyde: 2, dopamine: 2, water: 96 },
    { nacl: 100 },
    { sulfur: 100 },
    { cnf: 100 },
    { water: 100 },
  ];
  it.each(LOCALES)("gives 0 and a dash with the reason, on the Bench and on the Lab, in %s", (locale) => {
    for (const parts of NO_PIECE) {
      const run = at(parts, { cureMinutes: 1440 }, locale);
      const name = JSON.stringify(parts);
      // Before: a tack number (0.3 to 2) and "dissolves"/"resists" for a piece that does not exist.
      expect(run, name).toMatchObject({ product: "nothing", tack: 0, water: "none" });
      expect(run.dissolveTime, name).toBe(tr(locale, key("bench.model.water.noPiece")));
      expect(waterLabel(run.water, locale), name).toBe("—");
    }
    const lab = analyze(listed({ nacl: 100 }), locale);
    expect(lab).toMatchObject({ solid: false, tack: 0, water: "none" });
  });
  it("covers every single ingredient and a few hundred mixes: no piece, no numbers", () => {
    const runs = benchLibrary.map(({ id }) => at({ [id]: 100 }));
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const ids = benchLibrary.map(({ id }) => id);
    for (let index = 0; index < 300; index += 1) {
      const picked = Array.from({ length: 1 + Math.floor(next() * 3) }, () => ids[Math.floor(next() * ids.length)]);
      const parts: Record<string, number> = { water: 60 };
      for (const id of picked) parts[id] = (parts[id] ?? 0) + 40 / picked.length;
      runs.push(at(parts, { forming: (["beaker", "extrude-air", "cast-film"] as const)[index % 3] }));
    }
    expect(runs.filter(({ product }) => product === "nothing").length).toBeGreaterThan(20);
    for (const run of runs) if (run.product === "nothing") expect(run).toMatchObject({ tack: 0, water: "none" });
    for (const run of runs) if (run.product !== "nothing") expect(run.water).not.toBe("none");
  });
  it("still lets the pot test say what water does to the loose stuff", () => {
    const salt = mix({ nacl: 100 });
    expect(simulate(salt).looseWater).toBe("dissolves");
    expect(dissolveTest(salt, simulate(salt), DEFAULT_DISSOLVE, "en").verdict).toBe("dissolves");
    const sand = mix({ silica: 100 });
    expect(dissolveTest(sand, simulate(sand), DEFAULT_DISSOLVE, "en").verdict).toBe("no-change");
  });
});

describe("C18a: food is food only up to an amount the app can name", () => {
  const edible = benchLibrary.filter((item) => item.edible);
  it("gives every edible ingredient a limit, a reason why any share is food, or the plain sentence", () => {
    expect(FOOD_MAIN_SHARE_PCT).toBe(10);
    // Limits with a published figure (21 CFR 184.1193, 184.1724, 184.1835).
    expect(benchById.cacl2.edibleUpToPct).toBe(2);
    expect(benchById.alginate.edibleUpToPct).toBe(10);
    expect(benchById.sorbitol.edibleUpToPct).toBe(99);
    // Foods themselves, at any share.
    for (const id of ["gelatin", "water", "acetic-acid", "collagen", "casein", "whey-protein", "soy-protein", "zein"]) expect(benchById[id], id).toMatchObject({ edible: true, foodAtAnyShare: true });
    for (const item of edible) {
      const high = at({ [item.id]: 40, water: 60 });
      const sure = item.foodAtAnyShare || (item.edibleUpToPct !== undefined && item.edibleUpToPct >= 40);
      // Before: "Edible: Yes" for 40 % of table salt, baking soda, glycerol …
      if (!sure) expect(high.edible, item.id).toBe(false);
      if (!sure && item.edibleUpToPct === undefined && high.product !== "dangerous" && high.effectivePH > 2 && high.effectivePH < 12.5) expect(high.edibleUnknown, item.id).toBe(true);
    }
  });
  it.each(LOCALES)("says \"the app does not know a safe share\" where no limit is published, in %s", (locale) => {
    for (const [id, pct] of [["nacl", 30], ["sodium-bicarbonate", 60], ["glycerol", 90], ["kcl", 30], ["caco3", 50], ["sodium-citrate", 40]] as const) {
      const run = at({ [id]: pct, water: 100 - pct }, {}, locale);
      expect(run, id).toMatchObject({ edible: false, edibleUnknown: true });
      const name = localizeBenchIngredient(benchById[id], locale).name;
      const line = texts(run).find((text) => text.includes(name) && /safe share|proporción segura/.test(text));
      expect(line, id).toBeDefined();
      expect(line!, id).not.toMatch(BROKEN);
      expect(line!.length, id).toBeLessThanOrEqual(260);
      expect(edibleLabel(run, locale), id).toBe(tr(locale, key("bench.edible.unknown")));
    }
    expect(tr(locale, key("bench.model.warning.foodShareUnknown")).length).toBeLessThanOrEqual(220);
    // The Lab passes it on.
    expect(analyze(listed({ glycerol: 90, water: 10 }), locale)).toMatchObject({ edible: false, edibleUnknown: true });
  });
  it("keeps small shares, and foods at any share, edible; a published limit is a plain no above it", () => {
    expect(at({ gelatin: 10, nacl: 2, glycerol: 5, water: 83 }).edible).toBe(true);
    expect(at({ gelatin: 10, nacl: 2, glycerol: 5, water: 83 }).edibleUnknown).toBeUndefined();
    expect(at({ gelatin: 40, water: 60 }).edible).toBe(true);
    expect(at({ gelatin: 40, water: 60 }).edibleUnknown).toBeUndefined();
    expect(at({ sorbitol: 70, water: 30 }).edible).toBe(true);
    expect(at({ sorbitol: 70, water: 30 }).edibleUnknown).toBeUndefined();
    expect(at({ "acetic-acid": 100 }).edible).toBe(true);
    const tooMuch = at({ alginate: 20, water: 80 });
    expect(tooMuch.edible).toBe(false);
    expect(tooMuch.edibleUnknown).toBeUndefined();
    expect(texts(tooMuch).join(" ")).toMatch(/10 %/);
    // The examples that are food stay food.
    for (const id of ["baking-soda-vinegar", "chitosan-film", "alginate-fiber", "enzyme-gelatin"]) expect(simulate(benchPresets.find((item) => item.id === id)!.experiment).edible, id).toBe(true);
  });
  it("treats an own ingredient ticked edible the same way", () => {
    const made = validateCustomDraft({ ...emptyDraft(), name: "Gum X", density: "1", category: "polymer", edible: true }, `${CUSTOM_PREFIX}gum`);
    if (!("ingredient" in made)) throw new Error(JSON.stringify(made.errors));
    const own: BenchIngredient = made.ingredient;
    const id = own.id;
    expect(own).toMatchObject({ edible: true });
    setCustomIngredients([own]);
    expect(missingFrom(mix({ [id]: 5, water: 95 }))).toEqual([]);
    expect(at({ [id]: 5, water: 95 }).edible).toBe(true);
    expect(at({ [id]: 5, water: 95 }).edibleUnknown).toBeUndefined();
    const much = at({ [id]: 30, water: 70 });
    expect(much).toMatchObject({ edible: false, edibleUnknown: true });
    expect(texts(much).join(" ")).toMatch(/Gum X/);
    // And it can carry a limit.
    setCustomIngredients([{ ...own, edibleUpToPct: 50 }]);
    expect(at({ [id]: 30, water: 70 }).edible).toBe(true);
    expect(at({ [id]: 30, water: 70 }).edibleUnknown).toBeUndefined();
    expect(at({ [id]: 60, water: 40 }).edible).toBe(false);
    expect(at({ [id]: 60, water: 40 }).edibleUnknown).toBeUndefined();
  });
});

describe("C18b: silk in formic acid with alcohol is one thing in a pot", () => {
  it("is a gel that water does not take, not a solution that resists water", () => {
    for (const silk of ["silk-fibroin", "spider-silk"]) for (const alcohol of ["ethanol", "methanol"]) for (const forming of ["beaker", "cast-film", "extrude-bath"] as const) {
      const run = at({ [silk]: 10, "formic-acid": 60, [alcohol]: 30 }, { forming });
      // Before: beaker "Solution or weak mixture" with "resists water".
      expect(run, `${silk} ${alcohol} ${forming}`).toMatchObject({ product: "gel", water: "resists" });
    }
    // Pushed out into the air it is the dry fibre, as before.
    expect(at({ "silk-fibroin": 10, "formic-acid": 60, ethanol: 30 }, { forming: "extrude-air" })).toMatchObject({ product: "solid", water: "resists" });
    // With no alcohol to fold it, it stays the solution it is, and that dissolves.
    expect(at({ "silk-fibroin": 10, "formic-acid": 90 }).product).toBe("solution");
  });
});

describe("C18b: pushed into a bath, a mix is not called a plain solution without a word", () => {
  it("is the gel it is in a beaker when alginate has its calcium in the mix already", () => {
    // Before: "Solution or weak mixture" that "dissolves", though the same mix in a beaker was a gel that swells.
    // C11-5: 8 parts of alginate where there were 10: above 10 in 100 of alginate and water it is a paste.
    for (const parts of [{ alginate: 2, cacl2: 2, water: 96 }, { alginate: 8, fecl3: 5, water: 87 }] as Record<string, number>[]) {
      const pot = at(parts);
      const bath = at(parts, { forming: "extrude-bath" });
      expect(pot.product).toBe("gel");
      expect(bath).toMatchObject({ product: pot.product, water: pot.water, productLabel: pot.productLabel });
    }
    // Alginate pushed into a calcium bath is the fibre, as before.
    expect(at({ alginate: 2, water: 98 }, { forming: "extrude-bath", bathId: "cacl2" }).product).toBe("fiber");
  });
  it.each(LOCALES)("says that a slow-setting mix in a bath is outside the model, and trusts the answer less, in %s", (locale) => {
    const note = tr(locale, key("bench.model.outside.bathUnknown"));
    expect(note.length).toBeLessThanOrEqual(220);
    for (const parts of [{ gelatin: 15, glutaraldehyde: 1, water: 84 }, { gelatin: 10, water: 90 }, { gelatin: 10, transglutaminase: 2, water: 88 }] as Record<string, number>[]) {
      const bath = at(parts, { forming: "extrude-bath", cureMinutes: 1440 }, locale);
      const pot = at(parts, { cureMinutes: 1440 }, locale);
      expect(pot.product).toBe("gel");
      expect(bath.product).toBe("solution");
      expect(bath.notModelled).toContain(note);
      expect(bath.confidence).toBeLessThan(pot.confidence);
    }
    // A plain liquid in a bath gets no such line.
    expect(at({ glycerol: 20, water: 80 }, { forming: "extrude-bath" }, locale).notModelled).not.toContain(note);
  });
});

describe("C18c: polyurethane cured hot says what the heat does", () => {
  const glue = (tempC: number, locale: Locale = "en") => at({ pu: 100 }, { forming: "extrude-air", cureMinutes: 1440, tempC }, locale);
  it("has no flat stretch in its time: warmer is always faster up to boiling water", () => {
    // Before: 1.5 h from 65 °C on, and four days from 5 °C down.
    const temps = [-10, 0, 5, 15, 25, 40, 60, 65, 80, 100];
    const times = temps.map((tempC) => glue(tempC).setSeconds);
    for (let index = 1; index < times.length; index += 1) expect(times[index], `${temps[index]} °C`).toBeLessThan(times[index - 1]);
    expect(glue(25).setSeconds).toBe(86400);
    expect(glue(35).setSeconds).toBe(43200);
    expect(glue(65).setSeconds).toBe(5400);
  });
  it.each(LOCALES)("warns of bubbles above 60 °C and of breakdown from 160 °C, in %s", (locale) => {
    expect([PU_BUBBLES_FROM_C, PU_LINKS_LET_GO_C]).toEqual([60, 160]);
    const bubbles = tr(locale, key("bench.model.warning.puBubbles"));
    const letsGo = tr(locale, key("bench.model.warning.puLetsGo"));
    expect(texts(glue(40, locale))).not.toContain(bubbles);
    expect(texts(glue(60, locale))).not.toContain(bubbles);
    for (const tempC of [65, 80, 120, 150]) {
      expect(texts(glue(tempC, locale)), `${tempC} °C`).toContain(bubbles);
      expect(texts(glue(tempC, locale)), `${tempC} °C`).not.toContain(letsGo);
      expect(glue(tempC, locale).notModelled, `${tempC} °C`).toContain(tr(locale, key("bench.model.outside.puHot")));
      expect(glue(tempC, locale).confidence, `${tempC} °C`).toBeLessThan(glue(25, locale).confidence);
    }
    for (const tempC of [160, 180, 200]) {
      expect(texts(glue(tempC, locale)), `${tempC} °C`).toContain(letsGo);
      expect(texts(glue(tempC, locale)), `${tempC} °C`).not.toContain(bubbles);
      expect(glue(tempC, locale).confidence, `${tempC} °C`).toBeLessThanOrEqual(0.3);
    }
    expect(bubbles).toMatch(locale === "es" ? /dióxido de carbono.*burbujas/ : /carbon dioxide.*bubbles/);
    expect(letsGo).toMatch(/160 °C.*200 °C/);
    for (const text of [bubbles, letsGo, tr(locale, key("bench.model.outside.puHot"))]) expect(text.length).toBeLessThanOrEqual(220);
    // Polyurethane that is not curing (no air, no water) gets no such line.
    expect(texts(at({ pu: 100 }, { forming: "extrude-air", atmosphere: "nitrogen", tempC: 80 }, locale))).not.toContain(bubbles);
  });
});

describe("C18d: twice as fast per 10 °C is called the rule of thumb it is", () => {
  it.each(LOCALES)("says so in the time notes of polyurethane, glutaraldehyde and catechol, in %s", (locale) => {
    const said = locale === "es" ? /regla aproximada/ : /rule of thumb/;
    const cases: [string, Record<string, number>, Partial<Conditions>][] = [
      ["pu", { pu: 100 }, { forming: "extrude-air", cureMinutes: 1440 }],
      ["glutaraldehyde", { gelatin: 10, glutaraldehyde: 0.5, water: 89.5 }, {}],
      ["catechol", { mfp5: 15, water: 83, "sodium-bicarbonate": 2 }, { cureMinutes: 1440 }],
    ];
    for (const [name, parts, conditions] of cases) {
      const note = tr(locale, key(`bench.model.timeNote.${name}`));
      expect(note, name).toMatch(said);
      expect(note.length, name).toBeLessThanOrEqual(220);
      expect(at(parts, conditions, locale).notModelled, name).toContain(note);
    }
  });
  it("carries the rule on below 5 °C instead of stopping at four times slower", () => {
    const glue = (tempC: number) => at({ pu: 100 }, { forming: "extrude-air", cureMinutes: 1440, tempC }).setSeconds;
    expect(glue(-5) / glue(5)).toBeCloseTo(2, 1);
    const gel = (tempC: number) => at({ chitosan: 2, "acetic-acid": 97.5, glutaraldehyde: 0.5 }, { tempC }).setSeconds;
    expect(gel(15)).toBeGreaterThan(gel(25));
    expect(gel(35)).toBeLessThan(gel(25));
  });
});

describe("C17 and C18: the Lab's examples stay what their names say", () => {
  it.each(LOCALES)("names and describes each one truly at its own time, in %s", (locale) => {
    for (const { nameKey, aboutKey, parts, minutes } of PRESETS) {
      const lab = analyze(parts, locale, minutes);
      expect(lab.solid, nameKey).toBe(true);
      expect(tr(locale, key(nameKey)).length, nameKey).toBeLessThanOrEqual(220);
      expect(tr(locale, key(aboutKey)).length, aboutKey).toBeLessThanOrEqual(220);
    }
    // The fibre is a fibre: no dopamine in it that would still be turning it into a glue for a month.
    const fibre = PRESETS.find(({ nameKey }) => nameKey === "formula.preset.budgetSilk")!;
    expect(fibre.parts.some(({ id }) => id === "dopamine")).toBe(false);
    expect(analyze(fibre.parts, locale, fibre.minutes)).toMatchObject({ product: "solid" });
    // The strand with dopamine says how slow the dopamine is without a base.
    expect(tr(locale, key("formula.presetAbout.silkAdhesive"))).toMatch(locale === "es" ? /diez veces más despacio por cada unidad de pH bajo 9/ : /ten times more slowly for each pH unit below 9/);
    expect(tr(locale, key("formula.check.lowTackNeedsPH")).length).toBeLessThanOrEqual(220);
  });
});
