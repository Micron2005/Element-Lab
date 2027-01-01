import { isNetworkFormer } from "./participants";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS } from "./conditions";
import { compareRuns } from "./compare";
import { CUSTOM_PREFIX, emptyDraft, validateCustomDraft } from "./custom";
import { benchById, localizeBenchIngredient, searchableBenchIngredients, setCustomIngredients } from "./library";
import { DEFAULT_DISSOLVE, DEFAULT_DROP, DEFAULT_HEAT, DEFAULT_STICK, dissolveTest, dropTest, heatTest, stickTest } from "./materialTests";
import { findBestMixes, notUsable } from "./optimize";
import { benchPresets } from "./presets";
import { GELATIN_LEAST, SLIME_LEAST_PVA, THREAD_LEAST } from "./reactions";
import { buildMixScene } from "./scene";
import { DEFAULT_SHOT, fluidFromMix, formatBar, shootTest, SPLATS_FROM_PAS } from "./shootTest";
import { BORON_TOY_LIMIT_MG_KG, shownShare, simulate, TOUGHEST_KNOWN_MJM3 } from "./simulate";
import { parseStoredCartridgeB, storedCartridgeBCount } from "./twoPart";
import { analyze, PRESETS } from "../formula";
import { tr, type Locale } from "../i18n";
import { benchReport } from "../labReport";
import { QUESTS, type MixQuest } from "../play/quests";
import type { Conditions, Experiment } from "./types";

const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({ parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const at = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => simulate(mix(parts, conditions), locale);
const texts = (run: ReturnType<typeof simulate>) => run.warnings.map(({ text }) => text);
const line = (run: ReturnType<typeof simulate>, id: string) => run.events.find((event) => event.id === id);
const LOCALES = ["en", "es"] as const;
const key = (name: string) => name as never;
const BROKEN = /\{|\}|undefined|NaN|Infinity/;
const quest = (id: string) => QUESTS.find((item) => item.id === id) as MixQuest;
const stars = (id: string, experiment: Experiment, locale: Locale = "en") => quest(id).grade(experiment, simulate(experiment, locale), locale);

afterEach(() => setCustomIngredients([]));

describe("C9-1: a second phase that does not mix gives weak spots, never free toughness", () => {
  const bath = { forming: "extrude-bath" as const, bathId: "ethanol", cureMinutes: 10 };
  // C11-5: 30 parts of silk where there were 40, so that the dope stays under what water takes (50 in 100 of silk and water) with 30 parts of the water swapped for polyisobutylene.
  const silk = (pib: number, locale: Locale = "en") => at({ "spider-silk": 30, water: 70 - pib, pib }, bath, locale);
  it("makes the silk fibre weaker and no stretchier with every part of polyisobutylene", () => {
    const plain = silk(0);
    expect(plain.tensileMPa).toBe(481);
    // Before: 481 MPa and 103 % with 5.66 parts, 310 % with 30 (498 MJ/m³, above any silk).
    let last = plain;
    for (const pib of [2, 5.66, 10, 20, 30]) {
      const run = silk(pib);
      expect(run.product, `product at ${pib}`).toBe("fiber");
      expect(run.tensileMPa, `strength at ${pib}`).toBeLessThan(last.tensileMPa);
      expect(run.elongationPct, `stretch at ${pib}`).toBeLessThan(last.elongationPct);
      expect(run.toughnessMJm3, `toughness at ${pib}`).toBeLessThan(last.toughnessMJm3);
      last = run;
    }
    expect(silk(5.66).elongationPct).toBeLessThan(plain.elongationPct);
    expect(silk(30).toughnessMJm3).toBeLessThan(10);
  });
  it.each(LOCALES)("says that it does not mix, in %s", (locale) => {
    const said = texts(silk(5.66, locale)).join(" ");
    expect(said).toMatch(locale === "es" ? /no se mezcla con/ : /does not mix with/);
    expect(said).toMatch(locale === "es" ? /puntos débiles/ : /weak spots/);
    expect(said).not.toMatch(BROKEN);
    expect(texts(silk(0, locale)).join(" ")).not.toMatch(/does not mix|no se mezcla/);
  });
  it("keeps what does mix: glycerol softens the same fibre, and says so in no warning", () => {
    const soft = at({ "spider-silk": 40, water: 52, glycerol: 8 }, bath);
    expect(soft.elongationPct).toBeGreaterThan(silk(0).elongationPct);
    expect(soft.tensileMPa).toBeLessThan(silk(0).tensileMPa);
    expect(texts(soft).join(" ")).not.toMatch(/does not mix/);
  });
  it("lets no example, quest or Lab example read tougher than the toughest fibre known without saying so", () => {
    expect(TOUGHEST_KNOWN_MJM3).toBe(350);
    const all = [...benchPresets.map(({ experiment }) => experiment), ...QUESTS.filter((item): item is MixQuest => item.chapter === "mixing").map(({ reference }) => reference)];
    for (const experiment of all) expect(simulate(experiment).toughnessMJm3).toBeLessThanOrEqual(TOUGHEST_KNOWN_MJM3);
    for (const { parts } of PRESETS) expect(analyze(parts, "en", 1440).toughnessMJm3).toBeLessThanOrEqual(TOUGHEST_KNOWN_MJM3);
    // The Lab's rubber example lost the polyisobutylene that made weak spots in it.
    expect(PRESETS.find(({ nameKey }) => nameKey === "formula.preset.rubber")!.parts.map(({ id }) => id)).toEqual(["pu", "cnf"]);
  });
  it("no longer gives the strand quest three stars for silk with a little polyisobutylene", () => {
    const strand = quest("mix-strand");
    expect(strand.grade(strand.reference, simulate(strand.reference)).stars).toBe(3);
    const trick = { parts: [{ id: "spider-silk", pct: 40 }, { id: "water", pct: 55 }, { id: "pib", pct: 5 }], conditions: strand.reference.conditions };
    expect(stars("mix-strand", trick).stars).toBeLessThan(3);
  });
  it("finds a first answer for the goal the page starts with that does the whole job without that trick", { timeout: 120_000 }, () => {
    const goal = { minTensileMPa: 200, minElongationPct: 20, skinSafe: true };
    for (const seed of [1, 2]) {
      const found = findBestMixes(goal, { pool: searchableBenchIngredients().map(({ id }) => id), maxIngredients: 4, budget: 2500, seed });
      const [best] = found;
      expect(best.experiment.parts.map(({ id }) => id), `seed ${seed}`).not.toContain("pib");
      expect(best.result.tensileMPa).toBeGreaterThanOrEqual(200);
      expect(best.result.elongationPct).toBeGreaterThanOrEqual(20);
      expect(notUsable(goal, best.result)).toEqual([]);
      // It gets its stretch from a softener, and the list of reasons says what the softener does; or (C11-7: the search
      // now finds this too) from a stretchier polymer spun in with the silk, which the blend rule of C10-1 weighs.
      const blended = best.experiment.parts.filter(({ id }) => isNetworkFormer(id)).length > 1;
      if (!blended) expect(best.why.join(" ")).toMatch(/softens the piece/);
      // Every answer with polyisobutylene in a stiff fibre carries the warning.
      for (const { experiment, result } of found) {
        if (result.product === "fiber" && experiment.parts.some(({ id }) => id === "pib")) expect(texts(result).join(" ")).toMatch(/does not mix/);
      }
    }
  });
});

describe("C9-2: a cast rubber sheet follows the same sulfur rules as the oven piece", () => {
  const hours = { tempC: 140, cureMinutes: 600 };
  it("gives one strength for the same rubber, cast or baked", () => {
    const film = at({ latex: 98, sulfur: 2 }, { ...hours, forming: "cast-film" });
    const oven = at({ latex: 98, sulfur: 2 }, { ...hours, forming: "heat-cure" });
    // Before: 31.3 MPa cast, 30 MPa from the oven.
    expect(film.tensileMPa).toBe(oven.tensileMPa);
    expect(film.elongationPct).toBe(oven.elongationPct);
    expect(oven.tensileMPa).toBe(30);
  });
  it.each(LOCALES)("calls 99 %% sulfur a brittle lump, not rubber, in %s", (locale) => {
    for (const forming of ["cast-film", "heat-cure"] as const) {
      const run = at({ latex: 0.56, sulfur: 99.44 }, { ...hours, forming }, locale);
      // Before: 31 MPa and 800 % as a cast film.
      expect(run.tensileMPa, forming).toBeLessThan(1);
      expect(run.elongationPct, forming).toBeLessThan(10);
      expect(texts(run).join(" "), forming).toMatch(locale === "es" ? /terrón quebradizo, no caucho/ : /a brittle lump, not rubber/);
      expect(texts(run).join(" ")).not.toMatch(BROKEN);
    }
  });
});

describe("C9-3: rubber cures with time and heat, and too long in the heat undoes it", () => {
  const oven = (minutes: number, tempC = 140, parts: Record<string, number> = { latex: 98, sulfur: 2 }, locale: Locale = "en") => at(parts, { forming: "heat-cure", tempC, cureMinutes: minutes }, locale);
  it("grows over hours with sulfur alone at 140 °C: no full cure in ten minutes", () => {
    // Before: 30 MPa after ten minutes, and nothing before.
    const strengths = [10, 30, 60, 120, 300].map((minutes) => oven(minutes).tensileMPa);
    for (let k = 1; k < strengths.length; k += 1) expect(strengths[k], `step ${k}`).toBeGreaterThan(strengths[k - 1]);
    expect(strengths[0]).toBeLessThan(10);
    expect(strengths[4]).toBe(30);
    expect(oven(10).partCured).toBe(true);
    expect(oven(300).partCured).toBeUndefined();
    // About five hours (Coran: unaccelerated sulfur cures take hours at 140 °C).
    expect(oven(300).setSeconds).toBe(5 * 3600);
    // No step from one minute to the next once it is in the oven's range.
    for (let minutes = 10; minutes < 300; minutes += 1) expect(oven(minutes + 1).tensileMPa - oven(minutes).tensileMPa, `at ${minutes} min`).toBeLessThan(0.6);
  });
  it("names the one step that is left, the oven's ten minutes, as the model's own", () => {
    for (const locale of LOCALES) {
      const said = texts(oven(9, 140, { latex: 98, sulfur: 2 }, locale)).join(" ");
      expect(said).toContain(tr(locale, key("bench.model.warning.ovenShort"), { given: "9 min" }));
      expect(said).not.toMatch(BROKEN);
    }
    expect(texts(oven(10)).join(" ")).not.toContain("a round figure of its own");
  });
  it("is twice as fast for every 10 °C, and faster with zinc oxide", () => {
    expect(oven(600, 150).setSeconds).toBeCloseTo(oven(600, 140).setSeconds / 2, -1);
    expect(oven(600, 130).setSeconds).toBeCloseTo(oven(600, 140).setSeconds * 2, -1);
    const zinc = oven(90, 150, { latex: 93, sulfur: 2, zno: 5 });
    expect(zinc.setSeconds).toBe(5400);
    expect(zinc.partCured).toBeUndefined();
    expect(oven(90, 150).partCured).toBe(true);
    expect(zinc.tensileMPa).toBeGreaterThan(oven(90, 150).tensileMPa);
  });
  it.each(LOCALES)("says at room temperature how long sulfur alone would need, and that minutes need an accelerator, in %s", (locale) => {
    const cold = at({ latex: 98, sulfur: 2 }, { forming: "cast-film", cureMinutes: 1440 }, locale);
    const said = texts(cold).join(" ");
    expect(said).toMatch(locale === "es" ? /Sin curar: tras 24,0 h a 25 °C hay un \d+ % de los enlaces/ : /Not cured: after 24\.0 h at 25 °C about \d+ % of the sulfur links are there/);
    expect(said).toMatch(locale === "es" ? /solo con acelerante: aquí no hay/ : /minutes need an accelerator, which this bench lacks/);
    expect(said).not.toMatch(BROKEN);
    // Far from the heat the times were measured at: the run says so and trusts itself less.
    expect(cold.confidence).toBeLessThan(1);
  });
  it.each(LOCALES)("loses strength and stretch when left hot far too long, and says how much, in %s", (locale) => {
    const good = oven(90, 150, { latex: 93, sulfur: 2, zno: 5 }, locale);
    const long = oven(400, 150, { latex: 93, sulfur: 2, zno: 5 }, locale);
    const burnt = oven(600, 200, { latex: 93, sulfur: 2, zno: 5 }, locale);
    // Before: 30 MPa and 800 % after ten hours at 200 °C.
    expect(long.tensileMPa).toBeLessThan(good.tensileMPa);
    expect(burnt.tensileMPa).toBeLessThan(long.tensileMPa);
    expect(burnt.elongationPct).toBeLessThan(good.elongationPct / 2);
    expect(texts(good).join(" ")).not.toMatch(/over-cure|sobrecurado/);
    expect(texts(burnt).join(" ")).toMatch(locale === "es" ? /sobrecurado/ : /over-cure/);
    expect(texts(burnt).join(" ")).not.toMatch(BROKEN);
    expect(burnt.confidence).toBeLessThan(1);
  });
});

describe("C9-4: an answer nobody would keep has not met the targets", () => {
  const strength = { minTensileMPa: 50 };
  it("names why a result is no answer", () => {
    // Silk charred at 140 °C: a "bad" warning.
    expect(notUsable(strength, at({ "spider-silk": 30, water: 70 }, { forming: "extrude-air", tempC: 140, cureMinutes: 1440 }))).toContain("bad");
    // A film given an hour of its day: still wet, and no piece yet.
    expect(notUsable({ product: "film" }, at({ pva: 12, water: 88 }, { forming: "cast-film", cureMinutes: 60 }))).toEqual(expect.arrayContaining(["wet"]));
    // A slime too thin to be one.
    expect(notUsable({ product: "gel" }, at({ pva: 0.5, borax: 1, water: 98.5 }))).toContain("noPiece");
    // Rubber taken out after half an hour of its five.
    expect(notUsable(strength, at({ latex: 98, sulfur: 2 }, { forming: "heat-cure", tempC: 140, cureMinutes: 30 }))).toContain("unfinished");
    expect(notUsable(strength, at({ "spider-silk": 40, water: 60 }, { forming: "extrude-bath", bathId: "ethanol", cureMinutes: 10 }))).toEqual([]);
  });
  it("puts every such answer below the clean ones", { timeout: 120_000 }, () => {
    const pool = searchableBenchIngredients().map(({ id }) => id);
    for (const goal of [{ minTensileMPa: 200, minElongationPct: 20, skinSafe: true }, { product: "gel" as const }, { product: "film" as const, minTensileMPa: 40 }]) {
      const found = findBestMixes(goal, { pool, maxIngredients: 4, budget: 600, seed: 7 });
      const usable = found.map(({ result }) => notUsable(goal, result).length === 0);
      expect(usable.join(","), JSON.stringify(goal)).toBe([...usable].sort((a, b) => Number(b) - Number(a)).join(","));
    }
  });
  it.each(LOCALES)("has the page say so beside the answer, in %s", (locale) => {
    const page = readFileSync("src/components/BenchTool.tsx", "utf8");
    expect(page).toContain("for (const why of notUsable(goal, result)) misses.push(tr(locale, `bench.candidateNotUsable.${why}`));");
    for (const why of ["bad", "wet", "unfinished", "noPiece"]) {
      const said = tr(locale, key(`bench.candidateNotUsable.${why}`));
      expect(said).not.toBe(`bench.candidateNotUsable.${why}`);
      expect(said).not.toMatch(BROKEN);
      expect(said.length).toBeLessThanOrEqual(220);
    }
  });
});

describe("C9-5: hazard levels follow the GHS classes", () => {
  it("has cobalt, selenium and tellurium as poisons of level 3", () => {
    // Cobalt H350, H360F, H341, H317, H334; selenium H301, H331, H373; tellurium H360Df, H317 (PubChem GHS summaries).
    for (const id of ["element-co", "element-se", "element-te"]) expect(benchById[id].toxicity, id).toBe(3);
    expect(benchById["element-te"].skin).toBe(2);
    expect(benchById["element-co"].skin).toBe(2);
  });
  it("has the other elements that were below their EU classes raised to them", () => {
    // Harmonised, or named by at least a third of the notifiers to ECHA (PubChem, fetched): boron H302; gallium H314;
    // strontium H314 and H360; barium H314 and H301; ytterbium H302, H312, H332. Before: 1/1, 1/1, 1/2, 3/2, 1/1.
    const wanted: [string, number, number][] = [["element-b", 2, 1], ["element-ga", 1, 3], ["element-sr", 3, 3], ["element-ba", 3, 3], ["element-yb", 2, 2]];
    for (const [id, toxicity, skin] of wanted) expect([benchById[id].toxicity, benchById[id].skin], id).toEqual([toxicity, skin]);
    // What was at or above its class stays.
    expect([benchById["element-pb"].toxicity, benchById["element-hg"].toxicity, benchById["element-ni"].toxicity]).toEqual([3, 3, 2]);
  });
  it("has transglutaminase with the other enzyme powders (H334)", () => {
    for (const id of ["transglutaminase", "trypsin", "papain", "tyrosinase", "laccase"]) expect(benchById[id].toxicity, id).toBe(2);
    expect(benchById.transglutaminase.edible).toBe(true);
  });
  it.each(LOCALES)("has neat hydrogen peroxide burn the skin and warns of the oxidiser, in %s", (locale) => {
    expect(benchById["hydrogen-peroxide"].skin).toBe(3);
    const neat = at({ "hydrogen-peroxide": 100 }, {}, locale);
    expect(neat.skin).toBe(3);
    const warned = neat.warnings.find(({ text }) => text === tr(locale, key("bench.model.warning.strongPeroxide"), { percent: 100 }));
    expect(warned?.level).toBe("bad");
    expect(warned!.text).toMatch(locale === "es" ? /oxidante fuerte/ : /strong oxidiser/);
    // Its skin class goes by strength: corrosive from 50 %, eye damage from 8 %, the 3 % of a pharmacy none.
    expect(at({ "hydrogen-peroxide": 30, water: 70 }, {}, locale).skin).toBe(2);
    expect(at({ "hydrogen-peroxide": 3, water: 97 }, {}, locale).skin).toBe(0);
    expect(texts(at({ "hydrogen-peroxide": 30, water: 70 }, {}, locale)).join(" ")).not.toMatch(/oxidante fuerte|strong oxidiser/);
  });
});

describe("C9-6: only the salt the polymer can bind counts; the rest weakens the piece", () => {
  const film = (alginate: number, salt: number, locale: Locale = "en") => at({ alginate, cacl2: salt, water: 100 - alginate - salt }, { forming: "cast-film", cureMinutes: 1440 }, locale);
  it.each(LOCALES)("reads a trace of alginate in a crust of salt as weak, and says why, in %s", (locale) => {
    const crust = film(0.05, 5, locale);
    // Before: a 50 MPa solid.
    expect(crust.tensileMPa).toBeLessThan(2);
    const said = texts(crust).join(" ");
    expect(said).toMatch(locale === "es" ? /granos sueltos que no aguantan nada/ : /loose grains that carry nothing/);
    expect(said).not.toMatch(BROKEN);
  });
  it("leaves a film with the salt it can bind alone, and gets no stronger with more", () => {
    const fair = film(2, 0.3);
    expect(texts(fair).join(" ")).not.toMatch(/loose grains/);
    expect(fair.tensileMPa).toBeGreaterThan(20);
    let last = fair.tensileMPa;
    for (const salt of [1, 2, 5, 10]) {
      const run = film(2, salt);
      expect(run.tensileMPa, `salt ${salt}`).toBeLessThanOrEqual(last);
      last = run.tensileMPa;
    }
    expect(last).toBeLessThan(fair.tensileMPa / 2);
  });
});

describe("C9-7: the heat test knows a dry piece from a wet one", () => {
  const heat = (experiment: Experiment, maxTempC: number, locale: Locale = "en") => heatTest(experiment, simulate(experiment, locale), { ...DEFAULT_HEAT, maxTempC }, locale);
  const silkFibre = mix({ "spider-silk": 40, water: 60 }, { forming: "extrude-bath", bathId: "ethanol", cureMinutes: 10 });
  const gelatinFilm = mix({ gelatin: 10, water: 90 }, { forming: "cast-film", cureMinutes: 1440 });
  const gelatinGel = mix({ gelatin: 10, water: 90 });
  const rubber = mix({ latex: 93, sulfur: 2, zno: 5 }, { forming: "heat-cure", tempC: 150, cureMinutes: 90 });
  it("keeps dry silk whole at 60 °C and weakens it from about 220 °C", () => {
    // Before: "softens at 60 °C".
    expect(heat(silkFibre, 100).verdict).toBe("stable");
    expect(heat(silkFibre, 100).events.filter(({ tempC }) => tempC <= 100)).toEqual([]);
    const hot = heat(silkFibre, 250);
    expect(hot.verdict).not.toBe("stable");
    expect(hot.events.some(({ tempC }) => tempC === 220)).toBe(true);
  });
  it("does not melt a dry gelatin film at 35 °C, as it does the wet gel", () => {
    // Before: the dry film "melts at 35 °C".
    expect(simulate(gelatinFilm).dried).toBe(true);
    expect(heat(gelatinFilm, 60).verdict).toBe("stable");
    expect(heat(gelatinFilm, 120).events.some(({ tempC }) => tempC === 90)).toBe(true);
    expect(heat(gelatinGel, 60).verdict).toBe("melts");
    expect(heat(gelatinGel, 60).events.some(({ tempC }) => tempC === 35)).toBe(true);
  });
  it.each(LOCALES)("has cured rubber start to break down in air around 200 °C, in %s", (locale) => {
    // Before: "stable up to 250 °C".
    expect(heat(rubber, 150, locale).verdict).toBe("stable");
    const hot = heat(rubber, 250, locale);
    expect(hot.verdict).not.toBe("stable");
    const said = hot.events.find(({ tempC }) => tempC === 200)!.text;
    expect(said).toBe(tr(locale, key("bench.model.material.thermal.rubberAir")));
    expect(said).not.toMatch(BROKEN);
    for (const name of ["bench.model.material.dryGelatinSoftens", "bench.model.material.drySilkWeakens", "bench.model.material.thermal.rubberAir"]) {
      expect(tr(locale, key(name))).not.toBe(name);
      expect(tr(locale, key(name)).length).toBeLessThanOrEqual(220);
    }
  });
});

describe("C9-8: borax is spoken of in one voice, with the toy limit beside it", () => {
  const slime = [{ id: "pva", pct: 8 }, { id: "borax", pct: 2 }, { id: "water", pct: 90 }];
  it.each(LOCALES)("says gloves, wash hands, not for small children, on the Bench and in the Lab alike, in %s", (locale) => {
    const bench = texts(simulate({ parts: slime, conditions: DEFAULT_CONDITIONS }, locale)).filter((text) => /H360/.test(text));
    expect(bench).toHaveLength(1);
    // 2 % borax is 2,300 mg of boron per kg (borax is 11.3 % boron); the EU allows 300 in sticky toy material.
    expect(bench[0]).toBe(tr(locale, key("bench.model.warning.boraxOverToy"), { boron: locale === "es" ? "2300" : "2300", limit: BORON_TOY_LIMIT_MG_KG }));
    expect(bench[0]).toMatch(locale === "es" ? /Usa guantes, lávate las manos después y aléjala de niños pequeños/ : /Wear gloves, wash your hands after, and keep it away from small children/);
    expect(bench[0]).not.toMatch(BROKEN);
    const lab = analyze(slime, locale).checks.map(({ text }) => text).filter((text) => /H360|[Bb]órax|[Bb]orax/.test(text));
    expect(lab).toEqual(bench);
    // Before, the Lab said: "fine for toy slime handling".
    expect(readFileSync("src/lib/i18n/messages/lab.ts", "utf8")).not.toMatch(/fine for toy slime|slime de juguete, pero/);
    expect(tr(locale, key("formula.check.borax"))).toBe("formula.check.borax");
  });
  it("says so when the mix is within the limit", () => {
    expect(BORON_TOY_LIMIT_MG_KG).toBe(300);
    const little = texts(at({ pva: 8, borax: 0.2, water: 91.8 })).filter((text) => /H360/.test(text));
    expect(little).toEqual([tr("en", key("bench.model.warning.boraxWithinToy"), { boron: "230", limit: 300 })]);
  });
});

describe("C9-9: a protease with no protein has nothing to cut", () => {
  it.each(LOCALES)("is blocked in water alone and with PVA, and says why, in %s", (locale) => {
    for (const parts of [{ trypsin: 1, water: 99 }, { papain: 1, pva: 10, water: 89 }] as Record<string, number>[]) {
      const cut = line(at(parts, { tempC: 37 }, locale), "protease-digestion")!;
      // Before: "happened", with nothing there to digest; papain "cut" PVA.
      expect(cut.status, JSON.stringify(parts)).toBe("blocked");
      expect(cut.reasons.join(" ")).toMatch(locale === "es" ? /aquí no hay nada que cortar/ : /nothing here for it to cut/);
    }
    expect(line(at({ trypsin: 1, gelatin: 10, water: 89 }, { tempC: 37 }, locale), "protease-digestion")!.status).not.toBe("blocked");
  });
  it.each(LOCALES)("needs a protein network in the enzyme quest, in %s", (locale) => {
    const helper = quest("mix-enzyme-helper");
    expect(helper.grade(helper.reference, simulate(helper.reference, locale), locale).stars).toBe(3);
    for (const parts of [{ trypsin: 1, water: 99 }, { tyrosinase: 1, water: 99 }, { papain: 1, pva: 10, water: 89 }] as Record<string, number>[]) {
      const graded = stars("mix-enzyme-helper", { parts: mix(parts).parts, conditions: helper.reference.conditions }, locale);
      expect(graded.stars, JSON.stringify(parts)).toBe(0);
      expect(graded.feedback).toContain(tr(locale, key("play.grade.noProteinForEnzyme")));
    }
  });
});

describe("C9-10: the shoot test's thickness goes by the run", () => {
  const thickness = (experiment: Experiment) => fluidFromMix(experiment, simulate(experiment)).viscosityPas!;
  it("does not say \"won't fire\" beside \"splashes\" for one mix", () => {
    const mixes = [
      mix({ gelatin: 45, water: 55 }, { tempC: 40 }), mix({ gelatin: 30, water: 70 }, { tempC: 50 }), mix({ pva: 18, water: 82 }), mix({ pva: 20, water: 80 }),
      mix({ pva: 16, water: 84 }), mix({ "whey-protein": 30, water: 70 }), mix({ alginate: 6, water: 94 }), mix({ gelatin: 40, trypsin: 1, water: 59 }, { tempC: 37, cureMinutes: 1440 }),
    ];
    let thick = 0;
    for (const experiment of mixes) {
      const run = simulate(experiment);
      const shot = shootTest(experiment, run, DEFAULT_SHOT);
      const drop = dropTest(experiment, run, DEFAULT_DROP);
      if (shot.verdict === "too-thick") {
        thick += 1;
        expect(drop.verdict, JSON.stringify(experiment.parts)).not.toBe("splashes");
      }
    }
    expect(thick).toBeGreaterThan(1);
    expect(SPLATS_FROM_PAS).toBe(5);
  });
  it("is thinner when an enzyme has cut the protein, and thinner warm than cold", () => {
    const whole = thickness(mix({ gelatin: 40, water: 60 }, { tempC: 37, cureMinutes: 1440 }));
    const cut = thickness(mix({ gelatin: 40, trypsin: 1, water: 59 }, { tempC: 37, cureMinutes: 1440 }));
    // Before: the digested mix was as thick as the whole one ("won't fire" beside "splashes").
    expect(cut).toBeLessThan(whole / 100);
    const cold = thickness(mix({ pva: 10, water: 90 }));
    const warm = thickness(mix({ pva: 10, water: 90 }, { tempC: 60 }));
    // Water is 0.890 mPa·s at 25 °C and 0.467 at 60 °C (CRC Handbook): about half.
    expect(warm / cold).toBeGreaterThan(0.45);
    expect(warm / cold).toBeLessThan(0.6);
    // The Bench's own room temperature moves no number.
    expect(cold).toBeCloseTo(0.00089 * 10 ** 2.5, 4);
  });
  it("tells a balled-up protein, a coil and a stiff charged chain apart", () => {
    const [whey, pva, alginate] = ([{ "whey-protein": 10, water: 90 }, { pva: 10, water: 90 }, { alginate: 10, water: 90 }] as Record<string, number>[]).map((parts) => thickness(mix(parts)));
    expect(whey).toBeLessThan(pva / 10);
    expect(alginate).toBeGreaterThan(pva * 10);
    // The alginate strand of the examples still fires.
    const strand = mix({ alginate: 2, water: 98 });
    expect(shootTest(strand, simulate(strand), DEFAULT_SHOT).verdict).not.toBe("too-thick");
  });
});

describe("C9-11: a gel, a slime, a fizz and a thread each need a least amount", () => {
  it.each(LOCALES)("stops each below it and shows the reason, in %s", (locale) => {
    const slime = at({ pva: 0.5, borax: 1, water: 98.5 }, {}, locale);
    // Before: a slime of 0.00001 MPa.
    expect(slime.product).toBe("solution");
    expect(line(slime, "borax-pva")).toMatchObject({ status: "blocked" });
    expect(line(slime, "borax-pva")!.reasons.join(" ")).toBe(tr(locale, key("bench.reaction.reason.slimeTooThin")));
    const jelly = at({ gelatin: 0.004, water: 99.996 }, {}, locale);
    // Before: "Gelatin thermo-gel happened".
    expect(jelly.product).toBe("solution");
    expect(jelly.events.filter(({ status }) => status !== "blocked")).toEqual([]);
    expect(jelly.events.some(({ status, reasons }) => status === "blocked" && reasons.includes(tr(locale, key("bench.reaction.reason.gelatinTooThin"))))).toBe(true);
    expect(texts(jelly).join(" ")).toContain(tr(locale, key("bench.model.warning.tooThinToGel"), { least: locale === "es" ? "0,5" : "0.5" }));
    const fizz = at({ "sodium-bicarbonate": 0.01, "citric-acid": 0.01, water: 99.98 }, {}, locale);
    // Before: "fizz happened" for a hundredth of a part.
    const bubbles = fizz.events.find(({ reasons }) => reasons.join(" ") === tr(locale, key("bench.reaction.reason.fizzTooLittle")));
    expect(bubbles?.status).toBe("blocked");
    const thread = at({ alginate: 0.5, water: 99.5 }, { forming: "extrude-bath", bathId: "cacl2" }, locale);
    // Before: a fibre of 50 MPa.
    expect(thread.product).not.toBe("fiber");
    expect(texts(thread).join(" ")).toContain(tr(locale, key("bench.model.warning.tooThinToSpin"), { least: THREAD_LEAST }));
    for (const run of [slime, jelly, fizz, thread]) expect(JSON.stringify([run.warnings, run.events.map(({ reasons }) => reasons), run.summary])).not.toMatch(/undefined|NaN|\{[a-z]+\}/);
  });
  it("leaves the usual amounts as they were", () => {
    expect([SLIME_LEAST_PVA, GELATIN_LEAST, THREAD_LEAST]).toEqual([2, 1, 2]);
    expect(at({ pva: 8, borax: 0.5, water: 91.5 }).product).toBe("slime");
    expect(at({ gelatin: 10, water: 90 }).product).toBe("gel");
    expect(at({ alginate: 2, water: 98 }, { forming: "extrude-bath", bathId: "cacl2" }).product).toBe("fiber");
    const fizz = at({ "sodium-bicarbonate": 5, "citric-acid": 5, water: 90 });
    expect(fizz.events.some(({ status }) => status === "happened")).toBe(true);
    // Just above and just below: the slime's line, and nothing else, changes at the least amount.
    expect(at({ pva: 2.1, borax: 0.5, water: 97.4 }).product).toBe("slime");
    expect(at({ pva: 1.9, borax: 0.5, water: 97.6 }).product).toBe("solution");
  });
  it("lands a too-thin strand as dried specks, not as a strong thread", () => {
    const drops = at({ pva: 0.56, water: 99.44 }, { forming: "extrude-air", tempC: 140, cureMinutes: 1440 });
    // Before: "Solid, not cured, 60 MPa" beside "Too thin to spin".
    expect(drops.product).toBe("clumps");
    expect(drops.summary).toBe(tr("en", key("bench.model.summary.driedDrops")));
  });
});

describe("C9-12: the picture's labels use the run's own times", () => {
  const scene = (experiment: Experiment, locale: Locale = "en") => buildMixScene(experiment, simulate(experiment, locale), locale);
  const labels = (experiment: Experiment, locale: Locale = "en") => scene(experiment, locale).phases.map(({ label }) => label).join(" | ");
  const chitosanFilm = benchPresets.find(({ id }) => id === "chitosan-film")!.experiment;
  it.each(LOCALES)("gives minutes, hours and days, never raw seconds for a day's work, in %s", (locale) => {
    const day = { ...chitosanFilm, conditions: { ...chitosanFilm.conditions, cureMinutes: 1440 } };
    // Before: "sets in ~60 s" for a film that takes a day.
    expect(labels(day, locale)).toContain(locale === "es" ? "mantiene la forma tras aprox. 1 min, lista tras aprox. 24,0 h" : "holds its shape after about 1 min, done after about 24.0 h");
    const short = { ...chitosanFilm, conditions: { ...chitosanFilm.conditions, cureMinutes: 120 } };
    expect(labels(short, locale)).toContain(locale === "es" ? "sin terminar en el tiempo dado, 2,0 h (tarda aprox. 24,0 h)" : "not done in the 2.0 h it was given (it takes about 24.0 h)");
    // C10-7: 41.3 h, where 99.0 h stood: baking soda in water is at pH 8.3 once its carbon dioxide has left (7.9 before).
    const glue = quest("mix-sticky-situation").reference;
    expect(labels(glue, locale)).toMatch(locale === "es" ? /fragua en aprox\. 41,3 h/ : /sets in about 41\.3 h/);
    for (const experiment of [day, short, glue, ...benchPresets.map((preset) => preset.experiment)]) {
      expect(labels(experiment, locale)).not.toMatch(/~|\d{4,} s\b|undefined|NaN|\{|\}/);
    }
  });
  it("counts the oven's time once", () => {
    const rubber = mix({ latex: 93, sulfur: 2, zno: 5 }, { forming: "heat-cure", tempC: 150, cureMinutes: 90 });
    const phases = scene(rubber).phases;
    // Before: a "react" phase and a "set" phase, each with the oven's time.
    expect(phases.map(({ id }) => id)).toEqual(["pour", "mix", "set", "final"]);
    expect(phases.find(({ id }) => id === "set")).toMatchObject({ realSeconds: 5400, label: "Latex coagulation and vulcanization: in the oven for 1.5 h" });
    expect(phases.reduce((sum, { realSeconds }) => sum + realSeconds, 0)).toBe(5 + 300 + 5400);
  });
  it("shows a polyurethane sheet as a sheet, and a slime that did not form as a liquid that sets nothing", () => {
    // Before: the sheet was drawn as foam.
    expect(scene(mix({ pu: 100 }, { forming: "cast-film", cureMinutes: 14400 })).finalShape).toBe("film");
    const blocked = mix({ pva: 0.5, borax: 1, water: 98.5 });
    expect(scene(blocked).finalShape).toBe("liquid");
    // Before: "sets in ~10 s" for a reaction that was blocked.
    expect(scene(blocked).phases.map(({ id }) => id)).not.toContain("react");
    for (const locale of LOCALES) expect(labels(blocked, locale)).not.toMatch(/sets in|fragua en/);
  });
});

describe("C9-13: the stick test knows a finished dry piece from a glue", () => {
  const stick = (experiment: Experiment, locale: Locale = "en", pressMinutes = DEFAULT_STICK.pressMinutes) => stickTest(experiment, simulate(experiment, locale), { ...DEFAULT_STICK, pressMinutes }, locale);
  it("has superglue bond the same from a pot and as a cast sheet", () => {
    const pot = stick(mix({ cyanoacrylate: 100 }));
    const sheet = stick(mix({ cyanoacrylate: 100 }, { forming: "cast-film" }));
    // Before: the sheet held a tenth of the pot.
    expect(sheet.holdsKg).toBeCloseTo(pot.holdsKg!, 6);
    expect(pot.holdsKg).toBeGreaterThan(50);
  });
  it.each(LOCALES)("does not tell a dry film to be pressed for a day, in %s", (locale) => {
    const film = mix({ pva: 12, water: 88 }, { forming: "cast-film", cureMinutes: 1440 });
    expect(simulate(film).dried).toBe(true);
    const pressed = stick(film, locale);
    // Before: "press for 24.0 h" for a film that is dry already.
    expect(pressed.notes).toContain(tr(locale, key("bench.model.material.dryPiecePressed")));
    expect(pressed.notes.join(" ")).not.toContain(tr(locale, key("bench.model.material.pressSet"), { time: "24.0 h" }).slice(0, 12));
    expect(pressed.notes.join(" ")).not.toMatch(/24[.,]0 h/);
    // However long it is pressed, a dry piece holds the same.
    expect(stick(film, locale, 0).holdsKg).toBe(stick(film, locale, 1440).holdsKg);
  });
  it("keeps the bond of a gum that sticks under the thumb", () => {
    for (const forming of ["beaker", "cast-film"] as const) expect(stick(mix({ pib: 100 }, { forming })).holdsKg, forming).toBeGreaterThan(10);
  });
});

describe("C9-14: the run and the dissolve test agree about gelatin in cold water", () => {
  const film = mix({ gelatin: 10, water: 90 }, { forming: "cast-film", cureMinutes: 1440 });
  it.each(LOCALES)("says the film swells and dissolves only when warm, in %s", (locale) => {
    const run = simulate(film, locale);
    // Before: the run said "dissolves", the dissolve test "swells, dissolves when warm".
    expect(run.water).toBe("swells");
    expect(run.dissolveTime).toBe(tr(locale, key("bench.model.water.gelatinCold")));
    expect(dissolveTest(film, run, DEFAULT_DISSOLVE, locale).verdict).toBe("swells");
    expect(dissolveTest(film, run, { ...DEFAULT_DISSOLVE, tempC: 50 }, locale).verdict).toBe("dissolves");
  });
  it("gives the vanishing-film quest no stars for it", () => {
    const vanishing = quest("mix-vanishing-film");
    expect(vanishing.grade(vanishing.reference, simulate(vanishing.reference)).stars).toBe(3);
    expect(stars("mix-vanishing-film", { parts: film.parts, conditions: vanishing.reference.conditions }).stars).toBe(0);
  });
});

describe("C9-15: an own ingredient beyond real materials is named as that", () => {
  const own = (name: string, tensileMPa: string, elongationPct: string) => {
    const made = validateCustomDraft({ ...emptyDraft(), name, density: "1", category: "polymer", tensileMPa, elongationPct, water: "dissolves" }, `${CUSTOM_PREFIX}${name}`);
    if (!("ingredient" in made)) throw new Error("the own ingredient was not accepted");
    return made.ingredient;
  };
  it.each(LOCALES)("carries a note and less confidence for 1500 MPa at 2000 %%, in %s", (locale) => {
    const wonder = own("wonder", "1500", "2000");
    const plain = own("plain", "50", "10");
    setCustomIngredients([wonder, plain]);
    const film = (id: string) => at({ [id]: 20, water: 80 }, { forming: "cast-film", cureMinutes: 1440 }, locale);
    const notes = (film(wonder.id).notModelled ?? []).join(" ");
    // Before: 10,000 MJ/m³ at confidence 85 %, with no word about it.
    expect(notes).toMatch(locale === "es" ? /superan a todo material conocido/ : /beyond any known material/);
    expect(notes).toMatch(locale === "es" ? /va más allá de los materiales conocidos/ : /beyond known materials/);
    expect(notes).not.toMatch(BROKEN);
    expect(film(wonder.id).confidence).toBeLessThan(film(plain.id).confidence);
    expect(film(wonder.id).confidence).toBeLessThanOrEqual(0.6);
    expect((film(plain.id).notModelled ?? []).join(" ")).not.toMatch(/known material|materiales? conocido/);
  });
  it.each(LOCALES)("says why the same own polymer is a sheet with water and a liquid without, in %s", (locale) => {
    const gum = own("gum", "20", "300");
    setCustomIngredients([gum]);
    expect(at({ [gum.id]: 20, water: 80 }, { forming: "cast-film", cureMinutes: 1440 }, locale).product).toBe("film");
    const neat = at({ [gum.id]: 100 }, { forming: "cast-film", cureMinutes: 1440 }, locale);
    expect(neat.product).toBe("solution");
    expect(texts(neat)).toContain(tr(locale, key("bench.model.warning.ownNoLiquid"), { ingredient: "gum" }));
    expect(texts(neat).join(" ")).not.toMatch(BROKEN);
  });
});

describe("C9-16: six texts", () => {
  it.each(LOCALES)("does not call skin level 1 the safest level in the slime quest, in %s", (locale) => {
    const slime = quest("mix-slime");
    const graded = slime.grade(slime.reference, simulate(slime.reference, locale), locale);
    expect(graded.stars).toBe(3);
    expect(simulate(slime.reference).skin).toBe(1);
    expect(graded.feedback.join(" ")).toMatch(locale === "es" ? /nivel 1, dentro del límite de 1/ : /level 1, within the limit of 1/);
    expect(graded.feedback.join(" ")).not.toMatch(/safest|más seguro/);
  });
  it.each(LOCALES)("has the glue quest's own example finished by its own run, in %s", (locale) => {
    const glue = quest("mix-sticky-situation");
    const run = simulate(glue.reference, locale);
    // Before: left 5760 minutes, the run said "not finished".
    expect(run.partCured).toBeUndefined();
    expect(run.waitingFor).toBeUndefined();
    expect(texts(run).join(" ")).not.toMatch(/Not finished|Sin terminar/);
    expect(glue.grade(glue.reference, run, locale).stars).toBe(3);
  });
  it.each(LOCALES)("names a frozen run as frozen in the compare view's reasons, in %s", (locale) => {
    const gel = mix({ gelatin: 10, water: 90 });
    const frozen = mix({ gelatin: 10, water: 90 }, { tempC: -20 });
    const why = compareRuns([{ name: "a", experiment: gel, result: simulate(gel, locale) }, { name: "b", experiment: frozen, result: simulate(frozen, locale) }], locale).why.join(" ");
    // Before: the line named a product for the frozen run that the run itself did not show.
    expect(why).toContain(`→ ${simulate(frozen, locale).productLabel}.`);
    expect(why).toMatch(locale === "es" ? /→ Congelada\./ : /→ Frozen\./);
  });
  it("never says \"about 95 %\" twice in one line", () => {
    expect([0.9449, 0.947, 0.9499, 0.2, 0.001].map(shownShare)).toEqual([94, 94, 94, 20, 1]);
    for (const locale of LOCALES) for (let minutes = 60; minutes <= 90; minutes += 1) {
      const said = texts(at({ latex: 93, sulfur: 2, zno: 5 }, { forming: "heat-cure", tempC: 150, cureMinutes: minutes }, locale)).join(" ");
      expect(said, `${minutes} min`).not.toMatch(/(\d+) %[^.]*\b\1 %/);
    }
  });
  it("writes the shoot test's pressures in one style in Spanish", () => {
    // Before: "6623 bar" beside "1.000 bar" in one sentence.
    expect([formatBar(6623, "es"), formatBar(1000, "es"), formatBar(11394, "es"), formatBar(950, "es")]).toEqual(["6.623", "1.000", "11.394", "950"]);
    expect([formatBar(6623, "en"), formatBar(1000, "en")]).toEqual(["6,623", "1,000"]);
    const thick = mix({ pva: 18, water: 82 });
    const said = shootTest(thick, simulate(thick, "es"), DEFAULT_SHOT, "es").headline;
    expect(said).toMatch(/3\.605 bar; esta prueba limita las bombas a 1\.000 bar/);
  });
  it.each(LOCALES)("leaves no empty heading in the report when nothing reacted, in %s", (locale) => {
    const water = mix({ water: 100 });
    const report = benchReport(water, simulate(water, locale), undefined, undefined, locale);
    const happened = report.sections.find(({ heading }) => heading === tr(locale, "report.whatHappened" as never))!;
    // Before: the heading "What happened" with nothing under it.
    expect(happened.paragraph).toBe(tr(locale, key("report.nothingHappened")));
    expect(happened.paragraph).toMatch(locale === "es" ? /No reaccionó nada/ : /Nothing reacted/);
  });
});

describe("An ion bath makes a thread only of the polymer it links", () => {
  const bath = { forming: "extrude-bath", bathId: "cacl2", cureMinutes: 10 } as const;
  it.each(LOCALES)("gives flakes of gel, not a strong thread, when a trace of alginate rides in a PVA dope, in %s", (locale) => {
    // Before: PVA 10 with 0.1 % alginate into calcium chloride read a fibre of 75 MPa.
    const trace = at({ pva: 10, alginate: 0.1, water: 89.9 }, bath, locale);
    expect(trace.product).toBe("gel");
    expect(trace.tensileMPa).toBeLessThan(1);
    expect(texts(trace)).toContain(tr(locale, key("bench.model.warning.tooLittleForBath"), { name: localizeBenchIngredient(benchById.alginate, locale).name, least: 2 }));
    // With the alginate of a spinning mix it is a thread, with or without the PVA.
    for (const parts of [{ pva: 10, alginate: 2, water: 88 }, { alginate: 2, water: 98 }] as Record<string, number>[]) {
      const thread = at(parts, bath, locale);
      expect(thread.product, JSON.stringify(parts)).toBe("fiber");
      expect(texts(thread).some((text) => text === tr(locale, key("bench.model.warning.tooLittleForBath"), { name: localizeBenchIngredient(benchById.alginate, locale).name, least: 2 }))).toBe(false);
    }
  });
});

describe("A thin mix that dried to a piece is not called a weak mix", () => {
  it.each(LOCALES)("says the piece is thin, and keeps the old line for a mix that is still a liquid, in %s", (locale) => {
    const weak = tr(locale, key("bench.model.warning.lowSolids"));
    const thin = tr(locale, key("bench.model.warning.lowSolidsDried"));
    // Before: a 1 % PVA film dried for a day read 60 MPa under "the mixture is likely to be weak".
    const film = at({ pva: 1, water: 99 }, { forming: "cast-film", cureMinutes: 1440 }, locale);
    expect(film.product).toBe("film");
    expect(texts(film)).toContain(thin);
    expect(texts(film)).not.toContain(weak);
    const pot = at({ pva: 1, water: 99 }, {}, locale);
    expect(texts(pot)).toContain(weak);
    expect(texts(pot)).not.toContain(thin);
  });
});

describe("Cartridge B keeps an own ingredient over a reload", () => {
  it("drops a part the library does not know yet, which is why own ingredients must be read first", () => {
    const checked = validateCustomDraft({ ...emptyDraft(), name: "mine", density: "1", category: "polymer" }, `${CUSTOM_PREFIX}mine`);
    if (!("ingredient" in checked)) throw new Error("the own ingredient was not accepted");
    const made = checked.ingredient;
    const kept = [{ id: made.id, pct: 40 }, { id: "water", pct: 60 }];
    expect(parseStoredCartridgeB(kept).map(({ id }) => id)).toEqual(["water"]);
    setCustomIngredients([made]);
    expect(parseStoredCartridgeB(kept)).toEqual(kept);
  });
  it("reads own ingredients before cartridge B on the page", () => {
    const page = readFileSync("src/components/ShootTest.tsx", "utf8");
    // Before: cartridge B was read first (a child's effect runs before the Bench's own), so the own part was
    // dropped and the kept cartridge written over without it.
    const own = page.indexOf("loadCustomIngredients();");
    const cartridge = page.indexOf("readKept(CARTRIDGE_B_STORAGE)");
    expect(own).toBeGreaterThan(-1);
    expect(own).toBeLessThan(cartridge);
  });
  it("does not put a readable cartridge aside as damaged on every load", () => {
    // Before: the parts, a list, were counted as the keys of an object, which gave no number, so the count never
    // matched and each load stored one more ".damaged" copy of the cartridge.
    const stored = { mode: "two-part", ratio: { ratioA: 1, ratioB: 1 }, parts: [{ id: "alginate", pct: 2 }, { id: "water", pct: 98 }] };
    expect(storedCartridgeBCount(stored)).toBe(parseStoredCartridgeB(stored.parts).length);
    expect(storedCartridgeBCount({ parts: [] })).toBe(0);
    for (const broken of [undefined, null, "text", {}, { parts: { a: 1 } }]) expect(storedCartridgeBCount(broken)).toBeNaN();
    const page = readFileSync("src/components/ShootTest.tsx", "utf8");
    expect(page).toContain("keepUnread(CARTRIDGE_B_STORAGE, storedCartridgeBCount,");
    expect(page).not.toContain('entries("parts")');
  });
});
