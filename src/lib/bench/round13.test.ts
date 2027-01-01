import { describe, expect, it } from "vitest";
import { BATH_SOLID_PCT, bathParts, canBeBath } from "./bath";
import { CHALK_WATER_PH, DEFAULT_CONDITIONS, effectivePH } from "./conditions";
import { ACID_MOL_PER_GRAM, FIRE_FROM_PCT, fireRisks, flashPointC, HEAT_OF_DISSOLVING, HEAT_OF_NEUTRALISING_KJ, mixingHeat, OVEN_FILLS_FROM_G } from "./heat";
import { allBenchIngredients, benchById, searchableBenchIngredients } from "./library";
import { DEFAULT_DISSOLVE, DEFAULT_HEAT, dissolveTest, heatTest } from "./materialTests";
import { findBestMixes, notUsable, scoreCandidate } from "./optimize";
import { benchPresets } from "./presets";
import { gasFreed } from "./reactions";
import { bathHazard, dopeLoad, HANDLED_CORROSIVE_FROM_PCT, matchingSolventIds, simulate, WEIGHED_FROM_PCT, weighedKind, type WeighedKind } from "./simulate";
import { COLLAGEN_DISSOLVES_BELOW_PH, COLLAGEN_TO_GELATIN_C, DOPE_RANGE, solutionSolvents } from "./solvents";
import { clashes } from "./violent";
import { es, tr, type Locale } from "../i18n";
import { analyze } from "../formula";
import { insideFor } from "../inside";
import { DAILY_POOL } from "../play/daily";
import { compileTemplate, describeTargets, mustIncludeLeast } from "../play/templates";
import { MIX_THRESHOLDS, QUESTS, type MixQuest } from "../play/quests";
import type { Conditions, Experiment } from "./types";

const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({ parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const at = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => simulate(mix(parts, conditions), locale);
type Run = ReturnType<typeof simulate>;
const texts = (run: Run) => run.warnings.map(({ text }) => text);
const bad = (run: Run) => run.warnings.filter(({ level }) => level === "bad").map(({ text }) => text);
const line = (run: Run, id: string) => run.events.find((event) => event.id === id);
const LOCALES = ["en", "es"] as const;
const BROKEN = /\{|\}|undefined|NaN|Infinity/;
const quest = (id: string) => QUESTS.find((item) => item.id === id) as MixQuest;
const stars = (id: string, experiment: Experiment, locale: Locale = "en") => quest(id).grade(experiment, simulate(experiment, locale), locale).stars;
const INTO: Partial<Conditions> = { forming: "extrude-bath", cureMinutes: 10, mixRpm: 900, mixMinutes: 3 };
const BATHS = allBenchIngredients().filter((ingredient) => canBeBath(ingredient.id)).map((ingredient) => ingredient.id);
const DOPES: Record<string, number>[] = [{ pva: 15, water: 85 }, { alginate: 4, water: 96 }, { latex: 100 }];

describe("C11-1: the bath counts in the hazard of making a thread", () => {
  it("has the baths the page offers, a solid one taken as 5 parts in 100 of water", () => {
    expect(BATHS.length).toBeGreaterThanOrEqual(15);
    expect(bathParts("methanol")).toEqual([{ id: "methanol", pct: 100 }]);
    expect(bathParts("sodium-hydroxide")).toEqual([{ id: "sodium-hydroxide", pct: BATH_SOLID_PCT }, { id: "water", pct: 100 - BATH_SOLID_PCT }]);
  });

  it("every bath, with three dopes: the result is never below the bath's own hazard at its strength", () => {
    for (const bathId of BATHS) {
      const own = bathHazard(bathId);
      // The bath's own hazard is that of the same liquid in a pot.
      const pot = simulate({ parts: bathParts(bathId), conditions: DEFAULT_CONDITIONS }, "en");
      expect(own.toxicity, bathId).toBeGreaterThanOrEqual(Math.min(pot.wetToxicity, benchById[bathId].toxicity));
      expect(own.skin, bathId).toBeGreaterThanOrEqual(pot.skin);
      for (const dope of DOPES) {
        const run = at(dope, { ...INTO, bathId });
        expect(run.wetToxicity, `${bathId} wet`).toBeGreaterThanOrEqual(own.toxicity);
        expect(run.skin, `${bathId} skin`).toBeGreaterThanOrEqual(own.skin);
        if (!benchById[bathId].edible) expect(run.edible, `${bathId} edible`).toBe(false);
        for (const text of texts(run)) expect(text, bathId).not.toMatch(BROKEN);
      }
    }
  });

  it("the review's cases: methanol, lye, copper sulfate, formic acid and HFIP baths", () => {
    const methanol = at({ pva: 15, water: 85 }, { ...INTO, bathId: "methanol" });
    expect(methanol.product).toBe("fiber");
    expect([methanol.wetToxicity, methanol.skin]).toEqual([3, 3]);
    expect(methanol.curedToxicity).toBeGreaterThanOrEqual(1);
    expect(bad(methanol).join(" ")).toMatch(/methanol.*optic nerve/i);
    const lye = at({ chitosan: 3, "acetic-acid": 97 }, { ...INTO, bathId: "sodium-hydroxide" });
    expect([lye.wetToxicity, lye.skin, lye.edible]).toEqual([3, 3, false]);
    expect(bad(lye).join(" ")).toMatch(/corrosive/);
    expect(texts(lye).join(" ")).toMatch(/Rinse the thread well/);
    const copper = at({ alginate: 4, water: 96 }, { ...INTO, bathId: "cuso4" });
    expect(copper.edible).toBe(false);
    expect(copper.skin).toBeGreaterThanOrEqual(2);
    expect(copper.curedToxicity).toBeGreaterThanOrEqual(2);
    expect(texts(copper).join(" ")).toMatch(/not a food/);
    for (const bathId of ["formic-acid", "hfip"]) {
      const run = at({ latex: 100 }, { ...INTO, bathId });
      expect([run.wetToxicity, run.skin], bathId).toEqual([3, 3]);
      expect(bad(run).length, bathId).toBeGreaterThan(0);
    }
    // A food bath stays a food bath: calcium chloride sets an edible alginate thread.
    const calcium = at({ alginate: 4, water: 96 }, { ...INTO, bathId: "cacl2" });
    expect(calcium.edible).toBe(true);
    expect(bad(calcium)).toEqual([]);
  });

  it("says it in Spanish too, and without the bath nothing changes", () => {
    const es = at({ pva: 15, water: 85 }, { ...INTO, bathId: "methanol" }, "es");
    expect(bad(es).join(" ")).toMatch(/metanol.*nervio óptico/i);
    const cast = at({ pva: 15, water: 85 }, { forming: "cast-film", bathId: "methanol" });
    expect([cast.wetToxicity, cast.skin]).toEqual([0, 0]);
  });

  it("every clash of a pot also fires with one partner as the bath", () => {
    let pairs = 0;
    for (const bathId of BATHS) {
      for (const partner of allBenchIngredients()) {
        if (partner.id === bathId || partner.id === "water") continue;
        const inPot: Experiment = { parts: [{ id: partner.id, pct: 50 }, ...bathParts(bathId).map((part) => ({ id: part.id, pct: part.pct / 2 }))], conditions: DEFAULT_CONDITIONS };
        const found = clashes(inPot).filter((clash) => [clash.a, clash.b].includes(partner.id) && [clash.a, clash.b].includes(bathId));
        if (!found.length) continue;
        pairs += 1;
        const pushed: Experiment = { parts: [{ id: partner.id, pct: 100 }], conditions: { ...DEFAULT_CONDITIONS, ...INTO, bathId } };
        expect(clashes(pushed).some((clash) => [clash.a, clash.b].includes(partner.id) && [clash.a, clash.b].includes(bathId)), `${partner.id} into ${bathId}`).toBe(true);
        const run = simulate(pushed, "en");
        expect(run.product, `${partner.id} into ${bathId}`).toBe("dangerous");
        expect(run.wetToxicity, `${partner.id} into ${bathId}`).toBe(3);
      }
    }
    expect(pairs).toBeGreaterThan(20);
    const peroxide = at({ alginate: 4, "hydrogen-peroxide": 10, water: 86 }, { ...INTO, bathId: "fecl3" });
    expect(peroxide.product).toBe("dangerous");
  });

  it("the fibre quest, the daily target and the search do not reward a dangerous bath", () => {
    const silk = quest("mix-strand").reference as Experiment;
    expect(stars("mix-strand", silk)).toBe(3);
    const inMethanol = { ...silk, conditions: { ...silk.conditions, bathId: "methanol" } };
    const run = simulate(inMethanol, "en");
    expect(run.tensileMPa).toBeGreaterThanOrEqual(MIX_THRESHOLDS.fiberTensileMPa);
    expect(stars("mix-strand", inMethanol)).toBe(2);
    for (const locale of LOCALES) expect(quest("mix-strand").grade(inMethanol, simulate(inMethanol, locale), locale).feedback.join(" ")).not.toMatch(BROKEN);
    expect(tr("es", "play.grade.dangerousWay", { value: 3, limit: 2 })).toMatch(/baño/);
    // The search for a skin-safe fibre: no answer is set in a bath that burns or poisons.
    const found = findBestMixes({ product: "fiber", skinSafe: true, minTensileMPa: 20 } as never, { pool: ["pva", "alginate", "chitosan", "water", "acetic-acid"], maxIngredients: 3, budget: 400, seed: 7 }, "en");
    for (const item of found) {
      const bathId = item.experiment.conditions.forming === "extrude-bath" ? item.experiment.conditions.bathId : undefined;
      if (bathId && item.result.skin <= 1) expect(Math.max(bathHazard(bathId).skin, bathHazard(bathId).toxicity), bathId).toBeLessThanOrEqual(1);
    }
  });
});

describe("C11-2: a metal that reacts with water reacts with a bath that holds water", () => {
  it("sodium, potassium and lithium in a waterless dope, pushed into water, salt water or alcohol", () => {
    for (const metal of ["sodium-metal", "element-k", "element-li"]) {
      if (!benchById[metal]) continue;
      for (const bathId of ["water", "cacl2", "nacl", "ethanol", "methanol", "acetic-acid", "sodium-hydroxide"]) {
        const run = at({ pib: 95, [metal]: 5 }, { ...INTO, bathId });
        expect(run.product, `${metal} into ${bathId}`).toBe("dangerous");
        expect([run.wetToxicity, run.skin], `${metal} into ${bathId}`).toEqual([3, 3]);
        expect(bad(run).length, `${metal} into ${bathId}`).toBeGreaterThan(0);
        const blocked = line(run, "sodium-water");
        if (blocked) expect(blocked.reasons.join(" "), `${metal} into ${bathId}`).not.toMatch(/there is no water/);
      }
    }
    const water = at({ pib: 95, "sodium-metal": 5 }, { ...INTO, bathId: "water" });
    expect(line(water, "sodium-water")?.reasons.join(" ")).toMatch(/the bath \(Water\) holds water/);
    expect(line(at({ pib: 95, "sodium-metal": 5 }, { ...INTO, bathId: "water" }, "es"), "sodium-water")?.reasons.join(" ")).toMatch(/el baño \(Agua\) tiene agua/);
  });

  it("the same dope cast with no bath is still judged by its own pot", () => {
    const cast = at({ pib: 95, "sodium-metal": 5 }, { forming: "cast-film" });
    expect(line(cast, "sodium-water")?.status ?? "blocked").not.toBe("happened");
  });

  it("metals that gas in acid or lye do so in a sour bath or a lye bath", () => {
    const iron = at({ pva: 12, "iron-powder": 3, water: 85 }, { ...INTO, bathId: "citric-acid" });
    expect(texts(iron).join(" ")).toMatch(/hydrogen/);
    const zinc = at({ pva: 12, "element-zn": 3, water: 85 }, { ...INTO, bathId: "formic-acid" });
    expect(texts(zinc).join(" ")).toMatch(/hydrogen/i);
    const aluminium = at({ pva: 12, "element-al": 3, water: 85 }, { ...INTO, bathId: "sodium-hydroxide" });
    expect(texts(aluminium).join(" ")).toMatch(/hydrogen/i);
    const plain = at({ pva: 12, "iron-powder": 3, water: 85 }, { ...INTO, bathId: "ethanol" });
    expect(texts(plain).join(" ")).not.toMatch(/hydrogen gas/);
  });
});

describe("C11-3: the heat of dissolving and of neutralising counts while the mix is made", () => {
  it("sums the heat by hand: lye into water, and lye onto citric acid", () => {
    // 30 g of lye is 0.75 mol; 0.75 x 44.5 kJ = 33.4 kJ; 100 g at (0.7 x 4.18 + 0.3 x 2.0) J/(g K) = 3.53: +95 K.
    const lye = mixingHeat(mix({ "sodium-hydroxide": 30, water: 70 }));
    expect(lye.kJ).toBeCloseTo(0.75 * 44.5, 1);
    expect(lye.riseK).toBeGreaterThan(90);
    expect(lye.riseK).toBeLessThan(100);
    expect(lye.level).toBe("boils");
    // 20 g of lye is 0.50 mol; 35 g of citric acid has 0.547 mol of acid hydrogen: 0.50 mol of water forms.
    // 0.50 x 44.5 + 0.50 x 55.8 - 0.182 x 18 = 46.9 kJ (the review's hand sum: about 46 kJ).
    const both = mixingHeat(mix({ "citric-acid": 35, "sodium-hydroxide": 20, water: 45 }));
    expect(both.kJ).toBeGreaterThan(44);
    expect(both.kJ).toBeLessThan(49);
    expect(both.riseK).toBeGreaterThan(130);
    expect(both.level).toBe("boils");
    expect(HEAT_OF_DISSOLVING["sodium-hydroxide"].kJPerMol).toBeCloseTo(44.5, 1);
    expect(HEAT_OF_NEUTRALISING_KJ).toBeGreaterThanOrEqual(55);
    expect(HEAT_OF_NEUTRALISING_KJ).toBeLessThanOrEqual(57.5);
  });

  it("a neutral mix that boils while it is made does not read harmless", () => {
    for (const locale of LOCALES) {
      const run = at({ "citric-acid": 35, "sodium-hydroxide": 20, water: 45 }, {}, locale);
      expect(run.effectivePH).toBeGreaterThan(6);
      expect(run.effectivePH).toBeLessThan(8);
      expect([run.wetToxicity, run.skin]).toEqual([3, 3]);
      expect(bad(run).join(" ")).toMatch(locale === "en" ? /DANGEROUS if mixed in one go.*boils and spits/ : /PELIGRO si se mezcla de golpe.*hierve y salpica/);
      expect(bad(run).join(" ")).toMatch(locale === "en" ? /Never pour water onto solid lye/ : /Nunca eches agua sobre lejía sólida/);
      // The "neutralised" line stays, and is not green.
      const neutralised = run.warnings.filter(({ text }) => /neutralised|neutralizado/.test(text));
      expect(neutralised.length).toBeGreaterThan(0);
      expect(neutralised.every(({ level }) => level !== "good")).toBe(true);
      for (const text of texts(run)) expect(text).not.toMatch(BROKEN);
    }
  });

  it("lye dissolved strong, and calcium chloride dissolved strong, say their heat; weak ones do not", () => {
    const lye = at({ "sodium-hydroxide": 30, water: 70 });
    expect(bad(lye).join(" ")).toMatch(/about 33 kJ.*about 95 K/);
    const salt = at({ cacl2: 30, water: 70 });
    expect(bad(salt).join(" ")).toMatch(/Calcium chloride: about 22 kJ.*From 60 °C a splash scalds/);
    expect(salt.wetToxicity).toBeGreaterThanOrEqual(2);
    expect(salt.skin).toBeGreaterThanOrEqual(2);
    const mild: Record<string, number>[] = [{ alginate: 2, cacl2: 2, water: 96 }, { "sodium-hydroxide": 1, water: 99 }, { gelatin: 10, "citric-acid": 2, water: 88 }];
    for (const parts of mild) {
      expect(mixingHeat(mix(parts)).level).toBe("none");
      expect(texts(at(parts)).join(" ")).not.toMatch(/kJ of heat/);
    }
    // Dry powders side by side: nothing dissolves, nothing is neutralised.
    expect(mixingHeat(mix({ "citric-acid": 60, "sodium-hydroxide": 40 })).level).toBe("none");
  });

  it("lye that the pot neutralises is still corrosive on the scale: never 0/0/0", () => {
    const run = at({ "sodium-hydroxide": 2, "citric-acid": 4, water: 94 });
    expect(run.skin).toBeGreaterThanOrEqual(2);
    expect(run.wetToxicity).toBeGreaterThanOrEqual(1);
    expect(texts(run).join(" ")).toMatch(/what you weigh out is corrosive until it has reacted/);
    expect(HANDLED_CORROSIVE_FROM_PCT["sodium-hydroxide"]).toBe(2);
    // A pinch of lye to set a pH stays as it was.
    const pinch = at({ casein: 15, "sodium-hydroxide": 0.3, water: 84.7 });
    expect(texts(pinch).join(" ")).not.toMatch(/what you weigh out is corrosive/);
  });
});

describe("C11-4: a liquid that burns, at or above its flash point, carries a fire line", () => {
  it("knows the flash points, neat and with water", () => {
    expect(flashPointC("ethanol", 100)).toBe(13);
    expect(flashPointC("methanol", 100)).toBe(11);
    expect(flashPointC("ethanol", 50)).toBe(24);
    expect(flashPointC("ethanol", 10)).toBe(49);
    expect(flashPointC("ethanol", 2)).toBeUndefined();
    expect(flashPointC("methanol", 30)).toBeCloseTo(39, 0);
    expect(flashPointC("water", 100)).toBeUndefined();
    expect(flashPointC("acetic-acid", 100)).toBeUndefined();
  });

  it("zein in 85 % ethanol in the oven, at 60 to 200 °C: DANGEROUS, with the safe way named", () => {
    for (const tempC of [60, 80, 140, 200]) {
      for (const locale of LOCALES) {
        const run = at({ zein: 15, ethanol: 85 }, { forming: "heat-cure", tempC, cureMinutes: 60 }, locale);
        expect(bad(run).join(" "), `${tempC}`).toMatch(locale === "en" ? /DANGEROUS — Ethanol in an oven or on a hot plate.*explosive.*open air away from flames, or use water/ : /PELIGRO: Etanol en un horno o una placa.*explosiva.*aire libre lejos de llamas, o usa agua/);
        expect(run.wetToxicity, `${tempC}`).toBe(3);
      }
    }
    const methanol = at({ pva: 10, water: 60, methanol: 30 }, { forming: "heat-cure", tempC: 140, cureMinutes: 60 });
    expect(bad(methanol).join(" ")).toMatch(/DANGEROUS — .* in an oven or on a hot plate/);
    expect(methanol.wetToxicity).toBe(3);
  });

  it("at room temperature the line is a fire line, and thin or airless mixes have none", () => {
    const cast = at({ zein: 15, ethanol: 85 }, { forming: "cast-film", cureMinutes: 600 });
    expect(bad(cast).join(" ")).toMatch(/Fire risk: at 25 °C Ethanol is above its flash point \(about 13 °C/);
    expect(cast.wetToxicity).toBe(2);
    expect(fireRisks(mix({ "spider-silk": 55, water: 33, ethanol: 5, glycerol: 7 }, { forming: "cast-film" }))).toEqual([]);
    expect(fireRisks(mix({ zein: 15, ethanol: 85 }, { forming: "heat-cure", tempC: 60, atmosphere: "nitrogen" }))).toEqual([]);
    expect(fireRisks(mix({ pva: 15, water: 85 }, { forming: "heat-cure", tempC: 140 }))).toEqual([]);
    expect(fireRisks(mix({ zein: 15, ethanol: 85 }, { tempC: 5 }))).toEqual([]);
    // The bath counts: an open tub of ethanol or methanol at room temperature.
    expect(fireRisks(mix({ pva: 15, water: 85 }, { ...INTO, bathId: "ethanol" })).map(({ id, inBath }) => [id, inBath])).toEqual([["ethanol", true]]);
    expect(bad(at({ pva: 15, water: 85 }, { ...INTO, bathId: "methanol" })).join(" ")).toMatch(/Fire risk/);
  });

  it("4 g of ethanol fills a 60 L oven: the sum behind the line", () => {
    const litresOfVapour = 60 * 0.033;
    const grams = (litresOfVapour / 24.5) * 46.07;
    expect(grams).toBeGreaterThan(3.5);
    expect(grams).toBeLessThan(OVEN_FILLS_FROM_G);
    expect(FIRE_FROM_PCT).toBe(2);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// C11-5 … C11-14 and C10-19
// ---------------------------------------------------------------------------------------------------------------
const film: Partial<Conditions> = { forming: "cast-film", cureMinutes: 1440 };
const pool = searchableBenchIngredients().map(({ id }) => id);
const thick = (run: Run) => (run.undissolved ?? []).filter(({ why }) => why === "tooThick").map(({ id }) => id);

describe("C11-5: a liquid takes only so much of a chain former", () => {
  it("has the working ranges the review names", () => {
    expect(DOPE_RANGE.alginate).toEqual({ usual: [2, 8], ceiling: 10 });
    expect(DOPE_RANGE.chitosan.usual).toEqual([3, 5]);
    expect(DOPE_RANGE.pva).toEqual({ usual: [5, 20], ceiling: 30 });
    expect(DOPE_RANGE["silk-fibroin"].usual).toEqual([10, 30]);
    expect(DOPE_RANGE.gelatin.usual[1]).toBe(40);
    expect(DOPE_RANGE.collagen.usual).toEqual([0.5, 1]);
    // Every chain former that needs a liquid has a ceiling.
    for (const id of Object.keys(solutionSolvents)) expect(DOPE_RANGE[id], id).toBeDefined();
  });

  it("calls a dope above the ceiling a paste, with the usual range, and makes no film or thread of it", () => {
    // Before: collagen 50.9 % in water "Film 100 MPa", spider silk 55 %, alginate 40 %: all fine.
    for (const [parts, id, range] of [[{ alginate: 40, water: 60 }, "alginate", /2 to 8/], [{ pva: 35, water: 65 }, "pva", /5 to 20/], [{ "spider-silk": 55, water: 40, ethanol: 5 }, "spider-silk", /10 to 30/], [{ collagen: 8, "acetic-acid": 92 }, "collagen", /0\.5 to 1/]] as const) {
      const run = at(parts, film);
      expect(thick(run), id).toEqual([id]);
      expect(["film", "fiber", "solid"], id).not.toContain(run.product);
      expect(texts(run).join(" "), id).toMatch(/too thick to pour or spin/);
      expect(texts(run).join(" "), id).toMatch(range);
      for (const locale of LOCALES) for (const text of texts(at(parts, film, locale))) expect(text, id).not.toMatch(BROKEN);
      // The Lab says the same line (it has no collagen in its own list).
      if (id !== "collagen") expect(analyze(Object.entries(parts).map(([part, pct]) => ({ id: part, pct })), "en").checks.map(({ text }) => text).join(" "), id).toMatch(/too thick to pour or spin/);
    }
    expect(texts(at({ alginate: 40, water: 60 }, film, "es")).join(" ")).toMatch(/demasiado espeso para verter o hilar/);
    // At the ceiling or under it nothing is said.
    for (const parts of [{ alginate: 8, water: 92 }, { pva: 30, water: 70 }, { gelatin: 45, water: 55 }, { "spider-silk": 45, water: 50, ethanol: 5 }] as Record<string, number>[]) expect(thick(at(parts, film)), JSON.stringify(parts)).toEqual([]);
    expect(at({ pva: 30, water: 70 }, film)).toMatchObject({ product: "film", tensileMPa: 60 });
  });

  it("calls it a stiff paste, not grains that nothing dissolves", () => {
    // Before this was added the page said "Loose grains or pieces: nothing here dissolves or melts the main ingredient" beside the line that says water dissolves it.
    for (const locale of LOCALES) {
      const run = at({ pva: 35, water: 65 }, film, locale);
      expect(run.product).toBe("clumps");
      expect(run.productLabel).toBe(locale === "en" ? "Stiff paste" : "Pasta dura");
      expect(run.summary).toMatch(locale === "en" ? /more of the main ingredient than its liquid takes.*stiff paste.*Add liquid/ : /más ingrediente principal del que admite su líquido/);
      expect(run.summary).not.toMatch(/Nothing here dissolves|Nada disuelve/);
    }
    // Grains with no liquid of their own keep their name, and so does collagen in plain water.
    expect(at({ pva: 100 }, film).productLabel).toBe("Loose grains or pieces");
    expect(at({ collagen: 5, water: 95 }, film).productLabel).toBe("Loose grains or pieces");
  });

  it("lets two chain formers share what the liquid takes", () => {
    // 15 parts of PVA use half of what the water takes and 6 of alginate use 0.7 of it: together a paste.
    expect(dopeLoad(mix({ pva: 15, alginate: 6, water: 79 }))).toBeCloseTo(15 / 94 / 0.3 + 6 / 85 / 0.1, 6);
    const both = at({ pva: 15, alginate: 6, water: 79 }, film);
    expect(thick(both).sort()).toEqual(["alginate", "pva"]);
    expect(texts(both).filter((text) => /together they are too thick/.test(text))).toHaveLength(1);
    expect(thick(at({ pva: 15, alginate: 2, water: 83 }, film))).toEqual([]);
    for (const text of texts(at({ pva: 15, alginate: 6, water: 79 }, film, "es"))) expect(text).not.toMatch(BROKEN);
  });

  it("dissolves collagen in dilute acid only, about 1 part in 100, and says that heat turns it to gelatin", () => {
    // Before: 50.9 parts of collagen in plain water: "Film 100 MPa".
    for (const amount of [50.9, 5, 1]) {
      const plain = at({ collagen: amount, water: 100 - amount }, film);
      expect(plain.product, String(amount)).not.toBe("film");
      expect(plain.undissolved?.map(({ id }) => id)).toEqual(["collagen"]);
      expect(texts(plain).join(" ")).toMatch(/Collagen does not dissolve in plain water.*dilute acid.*about 1 part in 100.*gelatin/);
    }
    expect(texts(at({ collagen: 5, water: 95 }, film, "es")).join(" ")).toMatch(/colágeno/i);
    expect(at({ collagen: 1, "acetic-acid": 99 }, film)).toMatchObject({ product: "film", undissolved: [] });
    expect(matchingSolventIds("collagen", 7, 25)).not.toContain("water");
    expect(matchingSolventIds("collagen", 3.5, 25)).toContain("acetic-acid");
    // Cooked in water it comes apart into gelatin: the model says it has no figure for that, and is less sure.
    const cooked = at({ collagen: 5, water: 95 }, { ...film, tempC: 80 });
    expect(cooked.confidence).toBeLessThan(1);
    expect(cooked.notModelled.join(" ")).toMatch(/comes apart into gelatin/);
    expect(COLLAGEN_TO_GELATIN_C).toBe(60);
    expect(COLLAGEN_DISSOLVES_BELOW_PH).toBe(4.5);
  });

  it("keeps every preset and quest reference under the ceiling, and the search returns no paste", { timeout: 120_000 }, () => {
    for (const preset of benchPresets) expect(thick(simulate(preset.experiment, "en")), preset.id).toEqual([]);
    for (const item of QUESTS) if ("reference" in item && item.chapter === "mixing") expect(thick(simulate((item as MixQuest).reference, "en")), item.id).toEqual([]);
    for (const goal of [{ product: "film" as const, minTensileMPa: 40 }, { minTensileMPa: 200, minElongationPct: 20, skinSafe: true }, { product: "gel" as const }]) {
      for (const seed of [1, 2]) for (const found of findBestMixes(goal, { pool, maxIngredients: 4, budget: 500, seed })) {
        expect(thick(found.result), JSON.stringify(found.experiment.parts)).toEqual([]);
        expect(dopeLoad(found.experiment, found.result.effectivePH)).toBeLessThanOrEqual(1 + 1e-6);
      }
    }
  });
});

describe("C11-6: the acid sets the gas free", () => {
  const amountOf = (parts: Record<string, number>) => ({ amount: (id: string) => parts[id] ?? 0 });
  it("counts the smaller of what the carbonate can give and what the acid can free", () => {
    // 0.01 part of citric acid has 0.01 × 3 / 192.12 mol of acid hydrogen: 0.0069 parts of gas, whatever the soda.
    expect(gasFreed(amountOf({ "sodium-bicarbonate": 10, "citric-acid": 0.01 })).gas).toBeCloseTo((0.01 * 3 * 44.01) / 192.12, 5);
    // Acid to spare: all the soda goes, 44 g of gas from 84 g.
    expect(gasFreed(amountOf({ "sodium-bicarbonate": 1, "citric-acid": 10 })).gas).toBeCloseTo(44.01 / 84.01, 4);
    // Chalk takes two acid hydrogens for one CO₂; lye takes the acid first.
    expect(gasFreed(amountOf({ caco3: 50, "citric-acid": 1.9212 })).gas).toBeCloseTo((0.03 / 2) * 44.01, 4);
    expect(gasFreed(amountOf({ "sodium-bicarbonate": 10, "citric-acid": 8, "sodium-hydroxide": 6 })).gas).toBe(0);
    expect(ACID_MOL_PER_GRAM["acetic-acid"]).toBeCloseTo(0.02 / 60.05, 8);
  });

  it("makes no bubbles with a trace of acid, and says why", () => {
    // Before: 0.01 % citric acid "bubbles", and the quest and the daily gave three stars.
    const trace = { "sodium-bicarbonate": 10, "citric-acid": 0.01, water: 89.99 };
    for (const parts of [trace, { caco3: 10, "citric-acid": 0.01, water: 89.99 }, { "sodium-bicarbonate": 10, "citric-acid": 8, "sodium-hydroxide": 6, water: 76 }] as Record<string, number>[]) {
      const event = line(at(parts), "bicarbonate-bubbles");
      expect(event?.status, JSON.stringify(parts)).not.toBe("happened");
      expect(event?.status).not.toBe("partial");
    }
    expect(line(at(trace), "bicarbonate-bubbles")?.reasons.join(" ")).toMatch(/too little acid to fizz.*about 5 %/);
    const spanish = line(at(trace, {}, "es"), "bicarbonate-bubbles")?.reasons.join(" ") ?? "";
    expect(spanish).toMatch(/muy poco ácido para burbujear.*5 %/);
    expect(spanish).not.toMatch(BROKEN);
    expect(stars("mix-fizz", mix(trace))).toBe(0);
    const daily = DAILY_POOL.find((template) => template.type === "mix" && template.targets.mustHappen?.includes("bicarbonate-bubbles"))!;
    const quest = compileTemplate("daily-test", daily) as MixQuest;
    expect(quest.grade(mix(trace), simulate(mix(trace)), "en").stars).toBeLessThan(3);
    // With acid enough it fizzes, and the quest still gives its stars.
    expect(line(at({ "sodium-bicarbonate": 10, "citric-acid": 8, water: 82 }), "bicarbonate-bubbles")?.status).toBe("happened");
    expect(line(at({ caco3: 10, "citric-acid": 5, water: 85 }), "bicarbonate-bubbles")?.status).toBe("happened");
    expect(quest.grade(mix({ "sodium-bicarbonate": 10, "citric-acid": 8, water: 82 }), simulate(mix({ "sodium-bicarbonate": 10, "citric-acid": 8, water: 82 })), "en").stars).toBe(3);
  });

  it("has a fizz preset with acid for its soda: three stars in the quest", () => {
    const preset = benchPresets.find(({ id }) => id === "baking-soda-vinegar")!.experiment;
    const parts = Object.fromEntries(preset.parts.map(({ id, pct }) => [id, pct]));
    // The gas is ten times what the water keeps dissolved (0.145 parts in 100 of water).
    expect(gasFreed(amountOf(parts)).gas).toBeGreaterThan(5 * 0.145);
    expect(line(simulate(preset, "en"), "bicarbonate-bubbles")?.status).toBe("happened");
    expect(stars("mix-fizz", quest("mix-fizz").reference)).toBe(3);
    // Before: 10 parts of soda with 10 of the 2 % vinegar, acid for 0.3 parts of it.
    expect(gasFreed(amountOf({ "sodium-bicarbonate": 10, "acetic-acid": 10 })).soda).toBeCloseTo(0.28, 2);
  });

  it("does not say that baking soda found chains to link", () => {
    for (const locale of LOCALES) {
      const said = texts(at({ pva: 10, "sodium-bicarbonate": 8, "citric-acid": 1, water: 81 }, film, locale)).join(" ");
      expect(said).not.toMatch(/found chains to link|hallaron cadenas/);
      expect(said).toMatch(locale === "en" ? /Only about 1\.31 of the 8\.00 parts of Sodium bicarbonate met acid/ : /Solo unas 1,31 de las 8,00 partes de Bicarbonato de sodio hallaron ácido/);
      expect(said).not.toMatch(BROKEN);
    }
  });
});

describe("C11-7: the search finds what is there, with the page's settings", () => {
  const page = { pool, budget: 2500, seed: 1 };
  it("finds an edible gel that sets within two minutes", { timeout: 120_000 }, () => {
    // Before: none found. Alginate with a little calcium chloride does it.
    const goal = { product: "gel" as const, edible: true, maxSetSeconds: 120 };
    const [best] = findBestMixes(goal, { ...page, maxIngredients: 3 });
    expect(best.result).toMatchObject({ product: "gel", edible: true });
    expect(best.result.setSeconds).toBeLessThanOrEqual(120);
    expect(notUsable(goal, best.result)).toEqual([]);
  });
  it("finds 500 % of stretch at 10 MPa, skin-safe", { timeout: 120_000 }, () => {
    // Before: it stopped at 440 %.
    const goal = { minElongationPct: 500, minTensileMPa: 10, skinSafe: true };
    const [best] = findBestMixes(goal, { ...page, maxIngredients: 4 });
    expect(best.result.elongationPct).toBeGreaterThanOrEqual(500);
    expect(best.result.tensileMPa).toBeGreaterThanOrEqual(10);
    expect(best.result.skin).toBeLessThanOrEqual(1);
    expect(notUsable(goal, best.result)).toEqual([]);
    expect(thick(best.result)).toEqual([]);
  });
  it("finds a skin-safe glue that resists water", { timeout: 120_000 }, () => {
    const goal = { minTack: 6, skinSafe: true, water: "resists" as const, product: "adhesive" as const };
    const [best] = findBestMixes(goal, { ...page, maxIngredients: 4 });
    expect(best.result).toMatchObject({ product: "adhesive", water: "resists" });
    expect(best.result.tack).toBeGreaterThanOrEqual(6);
    expect(best.result.skin).toBeLessThanOrEqual(1);
  });
  it("gives the same answers for the same search", { timeout: 120_000 }, () => {
    const goal = { product: "gel" as const, edible: true, maxSetSeconds: 120 };
    const run = () => findBestMixes(goal, { pool, budget: 400, seed: 3, maxIngredients: 3 }).map(({ experiment, score }) => JSON.stringify([experiment, score]));
    expect(run()).toEqual(run());
  });
  it("never ranks a recipe with something that does not mix above the same recipe without it", () => {
    const goal = { minTensileMPa: 100, product: "fiber" as const };
    const bath: Partial<Conditions> = { forming: "extrude-bath", bathId: "kcl", cureMinutes: 10 };
    const clean = mix({ "spider-silk": 30, water: 70 }, bath);
    const bits = mix({ "spider-silk": 30, water: 65, pib: 5 }, bath);
    const [cleanRun, bitsRun] = [simulate(clean, "en"), simulate(bits, "en")];
    expect(cleanRun.apart).toBeUndefined();
    expect(bitsRun.apart).toEqual(["pib"]);
    expect(texts(bitsRun).join(" ")).toMatch(/does not mix/);
    expect(scoreCandidate(goal, bitsRun, bits)).toBeGreaterThan(scoreCandidate(goal, cleanRun, clean) + 0.25);
  });
  it("takes the room-temperature fire line as a caution, and a heated one as no answer", () => {
    const goal = { minTensileMPa: 100 };
    const cold = at({ "spider-silk": 30, water: 70 }, { forming: "extrude-bath", bathId: "ethanol", cureMinutes: 10 });
    expect(cold.warnings.filter(({ level }) => level === "bad").every(({ caution }) => caution)).toBe(true);
    expect(notUsable(goal, cold)).toEqual([]);
    expect(notUsable(goal, at({ zein: 15, ethanol: 85 }, { forming: "heat-cure", tempC: 80, cureMinutes: 240 }))).toContain("bad");
    expect(notUsable(goal, at({ pva: 15, water: 85 }, { forming: "extrude-bath", bathId: "methanol", cureMinutes: 10 }))).toContain("bad");
  });
});

describe("C11-8: what is dangerous to weigh is dangerous at any dose", () => {
  it("gives nanotubes their line at the dose the app teaches", () => {
    // Before: 0.08 % of nanotubes read 0/0/0.
    for (const locale of LOCALES) {
      const run = at({ "spider-silk": 20, cnt: 0.08, water: 79.92 }, { forming: "extrude-bath", bathId: "kcl", cureMinutes: 10 }, locale);
      expect(run.wetToxicity).toBe(2);
      expect(run.curedToxicity).toBe(0);
      expect(texts(run).join(" ")).toMatch(locale === "en" ? /Carbon nanotubes: the hazard is in weighing the dry powder.*IARC 2B.*P3 mask/ : /Nanotubos de carbono: el peligro está en pesar el polvo seco.*IARC 2B.*P3/);
      for (const text of texts(run)) expect(text).not.toMatch(BROKEN);
    }
  });
  it("does the same for the other fine powders, the enzymes, isocyanates and nickel", () => {
    const kinds = Object.fromEntries(allBenchIngredients().map(({ id }) => [id, weighedKind(id)]).filter(([, kind]) => kind));
    expect(kinds).toMatchObject({ cnt: "fibres", graphene: "nano", "graphene-oxide": "nano", silica: "nano", "silver-np": "nano", "gold-np": "nano", pu: "isocyanate", transglutaminase: "enzyme", tyrosinase: "enzyme", laccase: "enzyme", hrp: "enzyme", trypsin: "enzyme", papain: "enzyme", "proteinase-k": "enzyme" });
    expect(weighedKind("element-ni")).toBe("nickel");
    for (const [id, kind] of [...Object.entries(kinds), ["element-ni", "nickel"]] as [string, WeighedKind][]) {
      const dose = Math.max(0.01, WEIGHED_FROM_PCT[kind] * 2);
      for (const locale of LOCALES) {
        const run = at({ pva: 10, [id]: dose, water: 90 - dose }, {}, locale);
        expect(run.wetToxicity, id).toBeGreaterThanOrEqual(Math.min(2, benchById[id].toxicity));
        const name = locale === "en" ? benchById[id].name : undefined;
        const own = texts(run).filter((text) => /weighing the dry powder|enzyme dust|isocyanates|nickel causes|pesar el polvo seco|polvo de enzima|isocianatos|níquel causa/.test(text));
        expect(own, `${id} ${locale}`).toHaveLength(1);
        if (name) expect(own[0]).toContain(name);
        expect(own[0]).not.toMatch(BROKEN);
      }
    }
    // An isocyanate counts from 0.1 part in 100, on skin too; below that it is a trace.
    expect(at({ pib: 99.8, pu: 0.2 })).toMatchObject({ wetToxicity: 2, skin: 2 });
    expect(at({ pib: 99.95, pu: 0.05 })).toMatchObject({ wetToxicity: 0, skin: 0 });
    // One line for an enzyme, not two; and a plain powder such as zinc oxide still counts by its share.
    expect(texts(at({ gelatin: 20, transglutaminase: 0.6, water: 79.4 })).filter((text) => /H334/.test(text))).toHaveLength(1);
    expect(texts(at({ gelatin: 20, transglutaminase: 0.16, water: 79.84 })).filter((text) => /H334/.test(text))).toHaveLength(1);
    expect(at({ pva: 10, zno: 0.1, water: 89.9 }).wetToxicity).toBe(0);
  });
});

describe("C11-9 … C11-14: said plainly", () => {
  it("C11-9: says that damp air softens a PVA or gelatin film, which the model does not reckon", () => {
    for (const parts of [{ pva: 12, water: 88 }, { gelatin: 10, water: 90 }] as Record<string, number>[]) {
      const runs = [10, 50, 90].map((humidityPct) => at(parts, { ...film, humidityPct, cureMinutes: 14400 }));
      // The humidity changes nothing in the dry piece: that is the limit the note states.
      expect(new Set(runs.map(({ tensileMPa }) => tensileMPa)).size).toBe(1);
      for (const run of runs) {
        expect(run.notModelled.join(" ")).toMatch(/room air \(about 50 % humidity\).*roughly half as strong.*does not reckon/);
        expect(run.confidence).toBe(1);
      }
      expect(at(parts, film, "es").notModelled.join(" ")).toMatch(/aire muy húmedo \(90 %\)/);
    }
    // A wet gel is not a dry piece, and nylon does not drink water like these.
    expect(at({ gelatin: 10, water: 90 }, { tempC: 4 }).notModelled.join(" ")).not.toMatch(/room air/);
  });
  it("C11-10: a trace is not \"included\" in a daily mix, and the goal names the share", () => {
    expect(mustIncludeLeast("chitosan")).toBe(1);
    expect(mustIncludeLeast("borax")).toBe(0.1);
    const daily = DAILY_POOL.find((template) => template.type === "mix" && template.targets.mustInclude?.includes("chitosan"))!;
    for (const locale of LOCALES) {
      const text = describeTargets(daily, locale).join(" ");
      expect(text).toMatch(locale === "en" ? /Include .*Chitosan.* \(at least 1 % of the mix\)/ : /Incluye .*\(al menos el 1 % de la mezcla\)/);
      expect(text).not.toMatch(BROKEN);
    }
    const quest = compileTemplate("daily-test", daily) as MixQuest;
    // Before: 0.01 part of chitosan in a PVA film counted.
    const trace = mix({ pva: 12, chitosan: 0.01, water: 87.99 }, film);
    const graded = quest.grade(trace, simulate(trace), "en");
    expect(graded.stars).toBeLessThan(3);
    expect(graded.feedback.join(" ")).toMatch(/only a trace \(at least 1 % of the mix is needed\)/);
    expect(quest.grade(trace, simulate(trace, "es"), "es").feedback.join(" ")).toMatch(/solo una traza/);
    // The share is of the whole mix: 2 parts in a pot of 1,000 are a trace too.
    const big = mix({ pva: 120, chitosan: 2, water: 878 }, film);
    expect(quest.grade(big, simulate(big), "en").feedback.join(" ")).toMatch(/only a trace/);
    const real = mix({ chitosan: 3, "acetic-acid": 97 }, film);
    expect(quest.grade(real, simulate(real), "en").stars).toBe(3);
  });
  it("C11-11: names the PVA grade where a dry film dissolves in cold water", () => {
    const experiment = mix({ pva: 12, water: 88 }, film);
    for (const locale of LOCALES) {
      const report = dissolveTest(experiment, simulate(experiment, locale), DEFAULT_DISSOLVE, locale);
      expect(report.verdict).toBe("dissolves");
      expect(report.notes.join(" ")).toMatch(locale === "en" ? /partly hydrolysed grade \(about 88 %\).*stirred in hot \(80 to 90 °C\).*fully hydrolysed grade.*only swells/ : /parcialmente hidrolizado \(88 %\).*80 a 90 °C/);
    }
    const slime = mix({ pva: 8, borax: 1, water: 91 });
    expect(dissolveTest(slime, simulate(slime), DEFAULT_DISSOLVE, "en").notes.join(" ")).not.toMatch(/partly hydrolysed/);
  });
  it("C11-12: a PVA film softens at about 85 °C in the heat test", () => {
    const experiment = mix({ pva: 12, water: 88 }, film);
    // Before: "Stays stable up to 150 °C".
    const hot = heatTest(experiment, simulate(experiment), { ...DEFAULT_HEAT, maxTempC: 150 }, "en");
    expect(hot.verdict).toBe("softens");
    expect(hot.headline).not.toMatch(/stable/i);
    expect(JSON.stringify(hot)).toMatch(/softens at about 85 °C/);
    expect(JSON.stringify(heatTest(experiment, simulate(experiment, "es"), { ...DEFAULT_HEAT, maxTempC: 150 }, "es"))).toMatch(/se ablanda a unos 85 °C/);
    expect(heatTest(experiment, simulate(experiment), { ...DEFAULT_HEAT, maxTempC: 80 }, "en").verdict).toBe("stable");
  });
  it("C11-12: says how a low pressure counts where a layer dries", () => {
    const zein = (pressureKPa: number, locale: Locale = "en") => at({ zein: 15, ethanol: 85 }, { ...film, pressureKPa, atmosphere: pressureKPa < 20 ? "vacuum" : "air" }, locale);
    // The limit itself: an ethanol film takes the same time at 5 kPa as at room pressure.
    expect(zein(5).setSeconds).toBe(zein(101.3).setSeconds);
    expect(zein(5).notModelled.join(" ")).toMatch(/Low pressure: .*other liquids no faster than in open air.*model's own estimate/);
    expect(zein(5, "es").notModelled.join(" ")).toMatch(/Baja presión: /);
    expect(zein(101.3).notModelled.join(" ")).not.toMatch(/Low pressure/);
  });
  it("C10-19: chalk water starts alkaline and comes down to 8.3, with no step where a trace of acid comes in", () => {
    const ph = (parts: Record<string, number>, cureMinutes: number) => effectivePH(mix(parts, { cureMinutes, mixMinutes: 0 }));
    // Before: pH 7.0 at the start, climbing. Chalk in plain water is about pH 9.9 until the air's carbon dioxide gets in.
    expect(CHALK_WATER_PH).toBe(9.9);
    expect(ph({ caco3: 2, water: 98 }, 0)).toBeCloseTo(9.9, 2);
    expect(ph({ caco3: 2, water: 98 }, 60)).toBeCloseTo((9.9 + 8.3) / 2, 2);
    expect(ph({ caco3: 2, water: 98 }, 14400)).toBeCloseTo(8.3, 2);
    // Water that something else buffers hardly moves with the trace, and a lye or borax solution not at all.
    expect(ph({ caco3: 2, gelatin: 10, water: 88 }, 0)).toBeLessThan(7.5);
    expect(ph({ caco3: 2, borax: 1, water: 97 }, 0)).toBeCloseTo(ph({ borax: 1, water: 99 }, 0), 1);
    // Less and less acid: the pH climbs evenly from the 6.0 of chalk under its own gas towards plain chalk water.
    const steps = [2, 0.5, 0.2, 0.05, 0.01, 0.001, 0.0001].map((acid) => ph({ caco3: 10, "citric-acid": acid, water: 90 - acid }, 0));
    for (let k = 1; k < steps.length; k += 1) {
      expect(steps[k]).toBeGreaterThanOrEqual(steps[k - 1]);
      expect(steps[k] - steps[k - 1]).toBeLessThan(0.8);
    }
    expect(steps[0]).toBeCloseTo(6.0, 1);
    // Two thirds of a pH unit for ten times less gas: 0.001 part of citric acid frees 7.8e-5 mol of it a litre.
    // By hand that is pH 7.75 if the acid gave all three of its hydrogens; at pH 6 it has given about 2.3 of them: 7.84.
    expect(6 + (2 / 3) * Math.log10(0.033 / ((0.01 * 3) / 192.12 / 2))).toBeCloseTo(7.75, 2);
    expect(steps[5]).toBeGreaterThan(7.75);
    expect(steps[5]).toBeLessThan(7.9);
    for (const acid of [2, 0.01, 0]) expect(ph({ caco3: 10, "citric-acid": acid, water: 90 - acid }, 14400)).toBeCloseTo(8.3, 1);
  });
  it("C11-13: five hazards have lines of their own", () => {
    const cases: [Record<string, number>, Partial<Conditions>, RegExp, RegExp][] = [
      [{ "formic-acid": 60, "hydrogen-peroxide": 10, water: 30 }, {}, /make performic acid.*can explode/, /ácido perfórmico/],
      [{ "element-p": 5, "sodium-hydroxide": 10, water: 85 }, { tempC: 60 }, /gives phosphine: a very poisonous gas that catches fire by itself/, /fosfina/],
      [{ "element-cl": 5, ethanol: 95 }, {}, /Chlorine.*reacts with Ethanol.*hypochlorites.*explode/, /hipocloritos/],
      [{ "element-hg": 5, pib: 95 }, { forming: "heat-cure", tempC: 200 }, /Mercury.*poisonous vapour.*hundreds of times the workplace limit/, /vapor venenoso/],
      [{ "element-hg": 5, pib: 95 }, { tempC: 40 }, /Mercury.*poisonous vapour/, /vapor venenoso/],
    ];
    for (const [parts, conditions, english, spanish] of cases) {
      const run = at(parts, conditions);
      expect(run.product, JSON.stringify(parts)).toBe("dangerous");
      expect(run.wetToxicity).toBe(3);
      expect(bad(run).join(" ")).toMatch(english);
      const es = at(parts, conditions, "es");
      expect(bad(es).join(" ")).toMatch(spanish);
      for (const text of [...texts(es), ...es.events.flatMap(({ reasons }) => reasons)]) expect(text).not.toMatch(BROKEN);
    }
    expect(clashes(mix({ "formic-acid": 60, "hydrogen-peroxide": 10, water: 30 })).map(({ why }) => why)).toEqual(["peracid"]);
    // Cold lye on phosphorus, and too little of either peroxide or acid, are not these cases.
    expect(clashes(mix({ "element-p": 5, "sodium-hydroxide": 10, water: 85 }, { tempC: 20 })).map(({ why }) => why)).not.toContain("phosphine");
    expect(clashes(mix({ "formic-acid": 60, "hydrogen-peroxide": 3, water: 37 }))).toEqual([]);
    expect(clashes(mix({ "element-hg": 5, pib: 95 }, { tempC: 20 }))).toEqual([]);
    // Magnesium in boiling water gives hydrogen; in cold water the line is not there.
    for (const locale of LOCALES) {
      const boiling = at({ "element-mg": 5, water: 95 }, { tempC: 100 }, locale);
      expect(bad(boiling).join(" ")).toMatch(locale === "en" ? /Magnesium.*in hot water gives hydrogen.*from about 80 °C.*no flames or sparks/ : /Magnesio.*en agua caliente da hidrógeno.*80 °C/);
      expect(boiling.wetToxicity).toBeGreaterThanOrEqual(2);
    }
    expect(bad(at({ "element-mg": 5, water: 95 }, { tempC: 20 })).join(" ")).not.toMatch(/hydrogen/);
  });
  it("C11-14: says what a thread's strength and cost leave out, and that a cast film shrinks", () => {
    const thread = at({ alginate: 6, water: 94 }, { forming: "extrude-bath", bathId: "cacl2", cureMinutes: 10 });
    expect(thread.product).toBe("fiber");
    expect(thread.notModelled.join(" ")).toMatch(/library's figure for each polymer, as it comes out.*no drawing step.*bath's price and what is lost in spinning are not in it/);
    expect(thread.confidence).toBe(1);
    const air = at({ "spider-silk": 30, water: 70 }, { forming: "extrude-air", cureMinutes: 1440 });
    if (air.product === "fiber") expect(air.notModelled.join(" ")).toMatch(/Drawing a thread after spinning.*over 1,000 MPa/);
    expect(at({ pva: 12, water: 88 }, film).notModelled.join(" ")).toMatch(/A cast film shrinks.*curl, wrinkle or crack/);
    expect(at({ pva: 12, water: 88 }, film, "es").notModelled.join(" ")).toMatch(/encoge/);
    expect(at({ alginate: 6, water: 94 }, { forming: "extrude-bath", bathId: "cacl2", cureMinutes: 10 }, "es").notModelled.join(" ")).toMatch(/sin el baño ni lo que se pierde al hilar/);
  });
  it("C11-5: names a dope thinner than threads are spun from, and only a thread", () => {
    const into: Partial<Conditions> = { forming: "extrude-bath", bathId: "ethanol", cureMinutes: 60 };
    const thin = at({ "silk-fibroin": 4, water: 96 }, into);
    expect(thin.product).toBe("fiber");
    expect(thin.notModelled.join(" ")).toMatch(/silk fibroin: 4 parts in 100 of it and its liquid is thinner than threads are usually spun from \(10 to 30\).*break into drops/);
    expect(thin.confidence).toBe(at({ "silk-fibroin": 20, water: 80 }, into).confidence);
    expect(at({ "silk-fibroin": 4, water: 96 }, into, "es").notModelled.join(" ")).toMatch(/más diluido de lo que se suele hilar \(10 a 30\)/);
    expect(at({ "silk-fibroin": 2.2, water: 97.8 }, into).notModelled.join(" ")).toMatch(/silk fibroin: 2\.2 parts in 100/);
    // In its range nothing is said; a second chain former that thickens the same liquid counts; a film is no thread.
    expect(at({ "silk-fibroin": 20, water: 80 }, into).notModelled.join(" ")).not.toMatch(/thinner than threads/);
    expect(at({ "silk-fibroin": 4, pva: 15, water: 81 }, into).notModelled.join(" ")).not.toMatch(/thinner than threads/);
    expect(at({ "silk-fibroin": 4, water: 96 }, film).notModelled.join(" ")).not.toMatch(/thinner than threads/);
    for (const preset of benchPresets) expect(simulate(preset.experiment, "en").notModelled.join(" "), preset.id).not.toMatch(/thinner than threads/);
  });
  it("C11-15: a thread from a dope far below its range is weaker and stretches less, in step with how far", () => {
    const into: Partial<Conditions> = { forming: "extrude-bath", bathId: "ethanol", cureMinutes: 60 };
    const silk = (share: number) => at({ "silk-fibroin": share, water: 100 - share }, into);
    const usual = silk(10);
    expect(silk(20).tensileMPa / usual.tensileMPa).toBeCloseTo(1, 1);
    for (const share of [3, 5, 8]) {
      expect(silk(share).product).toBe("fiber");
      expect(silk(share).tensileMPa / usual.tensileMPa).toBeCloseTo(share / 10, 1);
      expect(silk(share).elongationPct / usual.elongationPct).toBeCloseTo(share / 10, 1);
    }
    // The one of the review: 2.2 silk and 1.7 PVA in water read 201 MPa, as strong as from a good dope.
    expect(at({ "silk-fibroin": 2.2, pva: 1.7, water: 96.1 }, into).tensileMPa).toBeLessThan(0.6 * at({ "silk-fibroin": 11, pva: 8.5, water: 80.5 }, into).tensileMPa);
  });
  it("C11-3: the page with the pictures does not say that acid and lye only mix, or that nothing was found", () => {
    const experiment = mix({ "citric-acid": 35, "sodium-hydroxide": 20, water: 45 });
    expect(insideFor(experiment, simulate(experiment, "en"), "en").happened).toEqual([]);
    expect(tr("en", "inside.noReaction")).toMatch(/None of the app's reaction rules fits this mix: as far as it knows, the ingredients only mix\. Heat, gas or danger that it does know of is in the warnings/);
    expect(tr("en", "inside.noReaction")).not.toMatch(/found no chemical reaction/);
    expect(tr("es", "inside.noReaction")).toMatch(/Ninguna regla de reacción de la aplicación encaja.*están en los avisos del resultado/);
  });
  it("C11-14: Spanish says PELIGRO everywhere and gives a layer a thickness, not a bottom", () => {
    for (const [key, text] of Object.entries(es)) {
      expect(text, key).not.toMatch(/PELIGROSO/);
      expect(text, key).not.toMatch(/no tiene fondo/);
    }
    expect(tr("es", "bench.model.warning.strongPeroxide", { percent: 30 })).toMatch(/^PELIGRO: /);
    expect(tr("es", "bench.model.timeNote.film")).toMatch(/milímetros de espesor.*no cuenta con el espesor/);
  });
});
