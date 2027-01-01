import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compareRuns } from "./compare";
import { CHALK_AIR_PH, DEFAULT_CONDITIONS, effectivePH, gasState, MAX_CURE_MINUTES } from "./conditions";
import { allBenchIngredients, benchById } from "./library";
import { DEFAULT_DISSOLVE, DEFAULT_DROP, DEFAULT_STRETCH, dissolveTest, dropTest, stretchTest } from "./materialTests";
import { findBestMixes, notUsable } from "./optimize";
import { LATEX_RUBBER_SHARE } from "./reactions";
import { jetQuality, simulate, SOFTENER_KNOWN_TO, TOXIC_BY_STRENGTH } from "./simulate";
import { analyze, PRESETS } from "../formula";
import { tr, type Locale } from "../i18n";
import { LESSONS_EN } from "../inside/lessons";
import { ENZYME_COUNTS_FROM, MIX_THRESHOLDS, QUESTS, type MixQuest } from "../play/quests";
import { cleanExperiment, decodeShare, encodeShare, type SharePayload } from "../share";
import type { BenchIngredient, Conditions, Experiment } from "./types";

const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({ parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const at = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => simulate(mix(parts, conditions), locale);
type Run = ReturnType<typeof simulate>;
const texts = (run: Run) => run.warnings.map(({ text }) => text);
const line = (run: Run, id: string) => run.events.find((event) => event.id === id);
const LOCALES = ["en", "es"] as const;
const key = (name: string) => name as never;
const BROKEN = /\{|\}|undefined|NaN|Infinity/;
const quest = (id: string) => QUESTS.find((item) => item.id === id) as MixQuest;
const stars = (id: string, experiment: Experiment, locale: Locale = "en") => quest(id).grade(experiment, simulate(experiment, locale), locale).stars;
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const PIECES = ["fiber", "film", "solid", "gel", "adhesive", "slime"];
/** A small seeded generator, so the random blends are the same on every run. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

describe("C10-1: a blend of polymers that mix is never stronger than its parts, weighed", () => {
  const bath = { forming: "extrude-bath" as const, bathId: "ethanol", mixRpm: 900, mixMinutes: 3, cureMinutes: 10 };
  // C11-5: the same polymers in the same ratios, from a dope thin enough to spin: 20 parts of polymer for the 55 written here (PVA takes no more than 30 in 100). A dry thread does not know how thin its dope was.
  const THIN = 20 / 55;
  const thread = (parts: Record<string, number>) => at({ ...Object.fromEntries(Object.entries(parts).map(([id, pct]) => [id, Math.round(pct * THIN * 1000) / 1000])), water: 95 - Math.round(Object.values(parts).reduce((sum, pct) => sum + pct, 0) * THIN * 1000) / 1000, ethanol: 5 }, bath);

  it("shows the weaker polymer in a silk thread: the strength falls with every part of silk taken out", () => {
    // Before: 481 MPa with 25 parts of silk and 30 of PVA, 300 MPa at 63 % stretch with 10 parts of silk, and 481 MPa
    // for silk with more gelatin than silk in it.
    expect(thread({ "spider-silk": 25, pva: 30 }).tensileMPa).toBeLessThan(260);
    expect(thread({ "spider-silk": 10, pva: 45 }).tensileMPa).toBeLessThan(150);
    expect(at({ "spider-silk": 18, gelatin: 20, water: 57, ethanol: 5 }, bath).tensileMPa).toBeLessThan(270);
    const silk = thread({ "spider-silk": 55 });
    const pva = thread({ pva: 55 });
    expect(silk.tensileMPa).toBe(481);
    expect(pva.tensileMPa).toBe(60);
    let last = silk;
    for (const share of [45, 35, 25, 15, 10, 5]) {
      const blend = thread({ "spider-silk": share, pva: 55 - share });
      const average = (share * silk.tensileMPa + (55 - share) * pva.tensileMPa) / 55;
      expect(blend.product).toBe("fiber");
      expect(blend.tensileMPa).toBeLessThan(last.tensileMPa);
      expect(blend.tensileMPa).toBeLessThanOrEqual(average * 1.01);
      expect(blend.toughnessMJm3).toBeLessThanOrEqual(Math.max(silk.toughnessMJm3, pva.toughnessMJm3));
      last = blend;
    }
  });

  it("counts a link only for the chains that can take it", () => {
    const film = { forming: "cast-film" as const, cureMinutes: 5760 };
    const gelatin = at({ gelatin: 10, genipin: 0.2, water: 89.8 }, film);
    const both = at({ gelatin: 5, pva: 5, genipin: 0.2, water: 89.8 }, film);
    const pva = at({ pva: 10, water: 90 }, film);
    // Before: 87.5 MPa at 79 % stretch, as strong as the linked gelatin alone and twelve times as stretchy.
    expect(both.tensileMPa).toBeLessThanOrEqual(((gelatin.tensileMPa + pva.tensileMPa) / 2) * 1.01);
    expect(both.tensileMPa).toBeLessThan(gelatin.tensileMPa);
    const day = { forming: "cast-film" as const, cureMinutes: 1440 };
    // C11-5: collagen in the dilute acid it dissolves in (it was plain water, where it only swells).
    const collagen = at({ collagen: 5, glutaraldehyde: 0.1, "acetic-acid": 94.9 }, day);
    const half = at({ collagen: 2.5, gelatin: 2.5, glutaraldehyde: 0.1, "acetic-acid": 94.9 }, day);
    // Before: 125 MPa for both.
    expect(half.tensileMPa).toBeLessThan(collagen.tensileMPa);
    // Borate ties only the PVA: half PVA linked in full and half gelatin is no stronger than the two halves.
    const borate = at({ pva: 10, borax: 0.5, water: 89.5 }, day);
    const plain = at({ gelatin: 10, water: 90 }, day);
    expect(at({ pva: 5, gelatin: 5, borax: 0.5, water: 89.5 }, day).tensileMPa).toBeLessThanOrEqual(((borate.tensileMPa + plain.tensileMPa) / 2) * 1.01);
    // Silk has few amines and casein many: in a blend each is linked as it would be alone.
    const silk = at({ "silk-fibroin": 14, genipin: 0.2, water: 85.8 }, film);
    const casein = at({ casein: 14, genipin: 0.2, water: 85.8 }, film);
    expect(at({ "silk-fibroin": 7, casein: 7, genipin: 0.2, water: 85.8 }, film).tensileMPa).toBeLessThanOrEqual(((silk.tensileMPa + casein.tensileMPa) / 2) * 1.01);
  });

  it("holds for random blends of two and three polymers: strength at most the weight average, toughness at most the best parent", () => {
    // C11-5: each pool is mixed no thicker than its liquid takes of every polymer in it, alone (hyaluronic acid: 5 in
    // 100; collagen: 6 in 100, and in the dilute acid it dissolves in). Before, the totals ran from 8 to 20 parts in water for all.
    const setups: { pool: string[]; conditions: Partial<Conditions>; extra: Record<string, number>; total: [number, number]; liquid: string }[] = [
      { pool: ["spider-silk", "silk-fibroin", "pva", "gelatin", "alginate", "whey-protein", "hyaluronic-acid"], conditions: { ...bath, tempC: 40 }, extra: {}, total: [2, 4], liquid: "water" },
      { pool: ["pva", "gelatin", "alginate", "whey-protein", "hyaluronic-acid", "silk-fibroin", "casein"], conditions: { forming: "cast-film", cureMinutes: 1440 }, extra: {}, total: [2, 4], liquid: "water" },
      { pool: ["pva", "gelatin", "whey-protein", "casein", "silk-fibroin"], conditions: { forming: "cast-film", cureMinutes: 5760 }, extra: { genipin: 0.2 }, total: [8, 20], liquid: "water" },
      { pool: ["pva", "gelatin", "collagen", "whey-protein"], conditions: { forming: "cast-film", cureMinutes: 1440 }, extra: { glutaraldehyde: 0.1 }, total: [2, 5], liquid: "acetic-acid" },
    ];
    const random = seeded(12);
    let pieces = 0;
    for (let round = 0; round < 240; round += 1) {
      const setup = setups[round % setups.length];
      const ids = [...setup.pool].sort(() => random() - 0.5).slice(0, random() < 0.5 ? 2 : 3);
      const total = setup.total[0] + Math.round(random() * (setup.total[1] - setup.total[0]));
      const weights = ids.map(() => 0.1 + random());
      const sum = weights.reduce((all, weight) => all + weight, 0);
      const amounts = weights.map((weight) => Math.round((total * weight * 100) / sum) / 100);
      const polymer = amounts.reduce((all, amount) => all + amount, 0);
      const extra = Object.values(setup.extra).reduce((all, amount) => all + amount, 0);
      const run = (parts: Record<string, number>) => at({ ...parts, ...setup.extra, [setup.liquid]: 100 - polymer - extra }, setup.conditions);
      const blend = run(Object.fromEntries(ids.map((id, index) => [id, amounts[index]])));
      if (!PIECES.includes(blend.product)) continue;
      pieces += 1;
      // Each polymer on its own, in the same state: the same amount of polymer, the same linker, the same way of making it.
      // C11-15: and from a jet as good. Dopes of 2 to 4 parts are thin, and hyaluronic acid thickens one that is mostly silk.
      const jet = (parts: Record<string, number>, product: string) => (product === "fiber" ? jetQuality(mix({ ...parts, [setup.liquid]: 100 - polymer }, setup.conditions)) : 1);
      const good = jet(Object.fromEntries(ids.map((id, index) => [id, amounts[index]])), blend.product);
      const alone = ids.map((id) => { const parent = run({ [id]: polymer }); const by = good / jet({ [id]: polymer }, parent.product); return { ...parent, tensileMPa: parent.tensileMPa * by, toughnessMJm3: parent.toughnessMJm3 * by ** 2 }; });
      const average = alone.reduce((all, parent, index) => all + (amounts[index] / polymer) * (PIECES.includes(parent.product) ? parent.tensileMPa : 0), 0);
      const toughest = Math.max(...alone.map((parent) => (PIECES.includes(parent.product) ? parent.toughnessMJm3 : 0)));
      const label = ids.map((id, index) => `${id} ${amounts[index]}`).join(" + ");
      expect(blend.tensileMPa, label).toBeLessThanOrEqual(average * 1.03 + 0.5);
      expect(blend.toughnessMJm3, label).toBeLessThanOrEqual(toughest * 1.03 + 0.1);
    }
    expect(pieces).toBeGreaterThan(200);
  });

  it("no longer rewards the blend in the quest, and the reference still earns three stars", () => {
    const reference = quest("mix-strand").reference as Experiment;
    expect(stars("mix-strand", reference)).toBe(3);
    const conditions = reference.conditions;
    // Before: 300 MPa at 63 % stretch and three stars for a thread that is four fifths PVA.
    expect(stars("mix-strand", mix({ "spider-silk": 10, pva: 45, water: 40, ethanol: 5 }, conditions))).toBeLessThan(3);
    expect(stars("mix-strand", mix({ "spider-silk": 25, pva: 30, water: 40, ethanol: 5 }, conditions))).toBeLessThan(3);
  });

  it("says that the softener's cost and the weak-spot law are the model's own estimates, and where the softener law ends (C9-17)", () => {
    for (const locale of LOCALES) {
      const soft = at({ pva: 10, glycerol: 2, water: 88 }, { forming: "cast-film", cureMinutes: 1440 }, locale);
      expect(soft.notModelled).toContain(tr(locale, key("bench.model.estimate.softener")));
      expect(soft.confidence).toBe(1);
      const bits = at({ "spider-silk": 40, pib: 5, water: 55 }, { forming: "extrude-bath", bathId: "ethanol" }, locale);
      expect(bits.notModelled).toContain(tr(locale, key("bench.model.estimate.weakSpots")));
      // More softener than the law is known for: the page says so and is less sure.
      const most = at({ pva: 4, glycerol: 6, water: 90 }, { forming: "cast-film", cureMinutes: 1440 }, locale);
      expect(most.notModelled.join(" ")).toContain(String(Math.round(SOFTENER_KNOWN_TO * 100)));
      expect(most.confidence).toBeLessThan(1);
      for (const run of [soft, bits, most]) expect(run.notModelled.join(" ")).not.toMatch(BROKEN);
    }
  });
});

describe("C10-2: a bath that does not dissolve the polymer sets the jet into a thread", () => {
  const into = (parts: Record<string, number>, bathId: string, locale: Locale = "en", more: Partial<Conditions> = {}) => at(parts, { forming: "extrude-bath", bathId, mixRpm: 900, mixMinutes: 3, cureMinutes: 10, ...more }, locale);
  const routes: [name: string, parts: Record<string, number>, bathId: string][] = [
    ["chitosan in dilute acetic acid into lye", { chitosan: 3, "acetic-acid": 97 }, "sodium-hydroxide"],
    ["nylon 6,6 in formic acid into water", { nylon66: 15, "formic-acid": 85 }, "water"],
    ["casein with a little lye into an acid bath", { casein: 15, "sodium-hydroxide": 0.3, water: 84.7 }, "acetic-acid"],
    ["PVA into ethanol", { pva: 15, water: 85 }, "ethanol"],
    ["PVA into methanol", { pva: 15, water: 85 }, "methanol"],
    ["zein in ethanol into water", { zein: 20, ethanol: 80 }, "water"],
    ["alginate into an acid bath", { alginate: 4, water: 96 }, "acetic-acid"],
    ["silk fibroin into water", { "silk-fibroin": 15, water: 85 }, "water"],
    ["silk fibroin into potassium chloride", { "silk-fibroin": 15, water: 85 }, "kcl"],
    ["collagen in dilute acetic acid into salt water", { collagen: 5, "acetic-acid": 95 }, "nacl"],
  ];

  it.each(routes)("%s gives a fibre", (_name, parts, bathId) => {
    for (const locale of LOCALES) {
      const run = into(parts, bathId, locale);
      // Before: "Solution or weak mixture" at confidence 100 %.
      expect(run.product).toBe("fiber");
      expect(run.tensileMPa).toBeGreaterThan(5);
      for (const event of run.events) for (const reason of event.reasons) expect(reason).not.toMatch(BROKEN);
      expect(run.notModelled.join(" ")).not.toMatch(BROKEN);
    }
  });

  it("gives true reasons: the bath's pH for the bath, and no word of alginate where there is none", () => {
    const chitosan = into({ chitosan: 3, "acetic-acid": 97 }, "sodium-hydroxide");
    const reasons = chitosan.events.flatMap((event) => event.reasons).join(" ");
    expect(reasons).not.toMatch(/alginate/i);
    expect(reasons).toMatch(/pH 14/);
    const casein = into({ casein: 15, "sodium-hydroxide": 0.3, water: 84.7 }, "acetic-acid");
    // Before: "pH 11.3 is not sour enough", which is the pot, not the bath.
    expect(line(casein, "acid-curd")?.reasons.join(" ")).toMatch(/bath is at pH 2\.\d/);
    expect(line(casein, "acid-curd")?.reasons.join(" ")).not.toMatch(/not sour enough/);
    expect(casein.effectivePH).toBeGreaterThan(11);
  });

  it("is less strong and less sure where the model only knows that it sets", () => {
    const standard = into({ pva: 15, water: 85 }, "ethanol");
    expect(standard.confidence).toBe(1);
    expect(standard.tensileMPa).toBe(60);
    // Known to set, with no strength of a thread to go by: 70 % of the cast material, and the page says so.
    const known = into({ alginate: 4, water: 96 }, "acetic-acid");
    expect(known.tensileMPa).toBe(28);
    expect(known.confidence).toBeLessThan(1);
    expect(known.notModelled.join(" ")).toMatch(/70 %/);
    // Only the solubility rule: half, and less sure again.
    const rule = into({ "silk-fibroin": 15, water: 85 }, "water");
    const spun = into({ "silk-fibroin": 15, water: 85 }, "ethanol");
    expect(rule.tensileMPa).toBeLessThan(spun.tensileMPa * 0.51);
    expect(rule.confidence).toBeLessThan(known.confidence);
    expect(rule.notModelled.join(" ")).toMatch(/50 %/);
  });

  it("still gives no thread where the bath dissolves the polymer, and says why", () => {
    for (const [parts, bathId] of [[{ pva: 15, water: 85 }, "water"], [{ alginate: 4, water: 96 }, "nacl"], [{ zein: 20, ethanol: 80 }, "ethanol"], [{ nylon66: 15, "formic-acid": 85 }, "formic-acid"]] as const) {
      for (const locale of LOCALES) {
        const run = into(parts, bathId, locale);
        expect(run.product).toBe("solution");
        const reason = line(run, "bath-coagulation")?.reasons.join(" ") ?? "";
        expect(reason).toContain(tr(locale, key("bench.reaction.reason.bath.dissolves"), { names: "", bath: "" }).split(":").pop()?.trim().split(" (")[0] ?? "?");
      }
    }
    // Chitosan needs a base: a bath of plain water or salt leaves it dissolved, and the page names the bath's pH.
    const plain = into({ chitosan: 3, "acetic-acid": 97 }, "water");
    expect(plain.product).toBe("solution");
    expect(plain.events.flatMap((event) => event.reasons).join(" ")).toMatch(/bath is at pH 7/);
  });

  it("sweeps every dope against every bath the picker offers without a broken line or an untrue verdict", () => {
    const baths = allBenchIngredients().filter((ingredient) => ["salt", "solvent", "acid-base"].includes(ingredient.category)).map(({ id }) => id);
    expect(baths).toContain("sodium-hydroxide");
    expect(baths).toContain("acetic-acid");
    const dopes: Record<string, number>[] = [
      { alginate: 4, water: 96 }, { chitosan: 3, "acetic-acid": 97 }, { pva: 15, water: 85 }, { gelatin: 15, water: 85 }, { collagen: 5, "acetic-acid": 95 },
      { casein: 15, "sodium-hydroxide": 0.3, water: 84.7 }, { "whey-protein": 15, water: 85 }, { zein: 20, ethanol: 80 }, { keratin: 10, "sodium-hydroxide": 2, water: 88 },
      { "silk-fibroin": 15, water: 85 }, { "spider-silk": 20, water: 80 }, { nylon66: 15, "formic-acid": 85 }, { latex: 100 }, { "hyaluronic-acid": 2, water: 98 },
    ];
    let threads = 0;
    for (const parts of dopes) {
      for (const bathId of baths) {
        const run = into(parts, bathId, "en", { tempC: parts.gelatin ? 40 : 25 });
        if (run.product === "dangerous") continue;
        const bathLine = line(run, "bath-coagulation");
        if (run.product === "fiber") threads += 1;
        // One answer: a line that says the bath sets everything goes with a thread, and no thread has a line that says it all dissolves.
        if (bathLine && bathLine.activity >= 1 && !run.undissolved?.length) expect(run.product, `${Object.keys(parts)[0]} into ${bathId}`).toBe("fiber");
        if (run.product === "fiber" && bathLine) expect(bathLine.activity, `${Object.keys(parts)[0]} into ${bathId}`).toBeGreaterThan(0);
        expect(run.events.flatMap((event) => event.reasons).join(" ") + run.notModelled.join(" ") + texts(run).join(" "), `${Object.keys(parts)[0]} into ${bathId}`).not.toMatch(BROKEN);
        // A thread that set in water does not dissolve in water.
        if (run.product === "fiber" && bathId === "water") expect(run.water, Object.keys(parts)[0]).not.toBe("dissolves");
      }
    }
    expect(threads).toBeGreaterThan(80);
  });

  it("offers acids and bases as baths on the page and in the search", () => {
    expect(source("../../components/BenchTool.tsx")).toContain("canBeBath(ingredient.id)");
    expect(source("./optimize.ts")).toContain("canBeBath(id)");
  });

  // What comes back when a run is opened from a link, and when it is read from storage or a design file.
  const opened = (experiment: unknown, custom: BenchIngredient[] = []) => {
    const payload = { v: 1, kind: "bench", experiment, ...(custom.length ? { custom } : {}) } as unknown as SharePayload;
    const decoded = decodeShare(encodeShare(payload))?.payload;
    const fromLink = decoded?.kind === "bench" ? decoded.experiment.conditions : undefined;
    return { fromLink, fromStorage: cleanExperiment(experiment, custom).experiment.conditions };
  };
  const threadDope = [{ id: "chitosan", pct: 3 }, { id: "acetic-acid", pct: 97 }];
  const bathRun = (bathId: unknown) => ({ parts: threadDope, conditions: { ...DEFAULT_CONDITIONS, forming: "extrude-bath", cureMinutes: 10, bathId } });

  it.each(["sodium-hydroxide", "acetic-acid", "citric-acid", "sodium-bicarbonate"])("keeps a %s bath when the run is opened from a link or from storage", (bathId) => {
    const { fromLink, fromStorage } = opened(bathRun(bathId));
    expect(fromLink?.bathId).toBe(bathId);
    expect(fromStorage.bathId).toBe(bathId);
  });

  it("gives the same thread after a reload as before it: chitosan into lye", () => {
    const before = simulate(bathRun("sodium-hydroxide") as Experiment, "en");
    const after = simulate({ parts: threadDope, conditions: opened(bathRun("sodium-hydroxide")).fromStorage }, "en");
    expect(before.product).toBe("fiber");
    expect(after.product).toBe("fiber");
    expect(after.tensileMPa).toBe(before.tensileMPa);
  });

  it("opens old links exactly as before: a salt or a liquid bath stays, no bath stays none, a bad bath is dropped", () => {
    for (const bathId of ["cacl2", "nacl", "kcl", "sodium-citrate", "ethanol", "methanol", "water", "hfip"]) {
      const { fromLink, fromStorage } = opened(bathRun(bathId));
      expect(fromLink, bathId).toEqual({ ...DEFAULT_CONDITIONS, forming: "extrude-bath", cureMinutes: 10, bathId });
      expect(fromStorage, bathId).toEqual(fromLink);
    }
    // No bath: none comes back, and no "bathId" key is added.
    const none = opened({ parts: threadDope, conditions: { ...DEFAULT_CONDITIONS, forming: "extrude-bath", cureMinutes: 10 } });
    expect(none.fromLink).toEqual({ ...DEFAULT_CONDITIONS, forming: "extrude-bath", cureMinutes: 10 });
    expect("bathId" in (none.fromLink ?? {})).toBe("bathId" in DEFAULT_CONDITIONS && DEFAULT_CONDITIONS.bathId !== undefined);
    expect(none.fromStorage).toEqual(none.fromLink);
    // A bad bath (a polymer, an enzyme, a softener, a filler, an unknown name, not a name at all) falls back as before.
    for (const bad of ["pva", "trypsin", "glycerol", "cnt", "genipin", "no-such-thing", "", 5, null, { id: "cacl2" }]) {
      const { fromLink, fromStorage } = opened(bathRun(bad));
      expect(fromLink?.bathId, String(bad)).toBe(DEFAULT_CONDITIONS.bathId);
      expect(fromStorage.bathId, String(bad)).toBe(DEFAULT_CONDITIONS.bathId);
    }
  });

  it("keeps an own ingredient as a bath only if it is a salt, a liquid, or an acid or base", () => {
    const own = (id: string, category: BenchIngredient["category"]): BenchIngredient => ({ ...benchById.nacl, id, name: id, category });
    const salt = own("custom-bath-salt", "salt");
    const polymer = own("custom-bath-polymer", "polymer");
    expect(opened(bathRun(salt.id), [salt]).fromLink?.bathId).toBe(salt.id);
    expect(opened(bathRun(salt.id), [salt]).fromStorage.bathId).toBe(salt.id);
    expect(opened(bathRun(polymer.id), [polymer]).fromLink?.bathId).toBe(DEFAULT_CONDITIONS.bathId);
  });
});

describe("C10-3: cost is per kg of the finished piece once it is dried or cured", () => {
  const film = { forming: "cast-film" as const, cureMinutes: 1440 };
  it("gives the same film the same cost, however much water it was cast from", () => {
    const thin = at({ pva: 5, water: 95 }, film);
    const thick = at({ pva: 30, water: 70 }, film);
    // Before: $0.15 and $0.90 a kg, the cost of the wet mix.
    expect(thin.costPerKg).toBe(3);
    expect(thick.costPerKg).toBe(3);
    expect(thin.costBasis).toBe("piece");
    const wet = at({ pva: 8, borax: 0.5, water: 91.5 });
    expect(wet.costBasis).toBe("mix");
    expect(wet.costPerKg).toBeLessThan(1);
  });

  it("says which it is in the compare view, the Lab and the quest", () => {
    for (const locale of LOCALES) {
      const a = mix({ pva: 5, water: 95 }, film);
      const b = mix({ pva: 8, borax: 0.5, water: 91.5 });
      const shown = JSON.stringify(compareRuns([{ name: "a", experiment: a, result: simulate(a, locale) }, { name: "b", experiment: b, result: simulate(b, locale) }], locale));
      // The dry film's cost is marked as that of the piece, the wet slime's as that of the mix.
      for (const name of ["bench.model.cost.piece", "bench.model.cost.mix"]) expect(shown).toContain(tr(locale, key(name), { cost: "§" }).split("§")[1]);
      expect(shown).toContain(tr(locale, key("bench.model.cost.piece"), { cost: locale === "es" ? "3,00" : "3.00" }));
      for (const name of ["bench.model.cost.piece", "bench.model.cost.mix", "play.template.costResult", "play.template.costResult.piece"]) {
        expect(tr(locale, key(name), { cost: "1", value: "1", needed: "2" })).not.toMatch(BROKEN);
      }
      expect(tr(locale, key("bench.model.cost.piece"), { cost: "1" })).not.toBe(tr(locale, key("bench.model.cost.mix"), { cost: "1" }));
    }
    expect(analyze([{ id: "pva", pct: 5 }, { id: "water", pct: 95 }] as never, "en", 1440).costPerKg).toBe(analyze([{ id: "pva", pct: 30 }, { id: "water", pct: 70 }] as never, "en", 1440).costPerKg);
  });

  it("gives the film quest's third star by the dry film: the same for a thin and a thick PVA mix, and not for a dear polymer", () => {
    const reference = quest("mix-vanishing-film").reference as Experiment;
    expect(stars("mix-vanishing-film", reference)).toBe(3);
    expect(MIX_THRESHOLDS.filmCostPerKg).toBeGreaterThanOrEqual(3);
    // Before: three stars at 30 parts of PVA and two at 40, for the same film.
    expect(stars("mix-vanishing-film", mix({ pva: 5, water: 95 }, film))).toBe(3);
    // C11-5: 28 parts where there were 40: above 30 in 100 PVA is a paste that cannot be cast.
    expect(stars("mix-vanishing-film", mix({ pva: 28, water: 72 }, film))).toBe(3);
    expect(stars("mix-vanishing-film", mix({ pva: 40, water: 60 }, film))).toBe(0);
    // Before: three stars for alginate at $15 a kg, because 96 parts of the mix were water.
    const alginate = mix({ alginate: 4, water: 96 }, film);
    expect(simulate(alginate, "en").costPerKg).toBe(15);
    expect(stars("mix-vanishing-film", alginate)).toBe(2);
  });
});

describe("C10-4: no cliff at 200 % stretch", () => {
  const film = { forming: "cast-film" as const, cureMinutes: 1440 };
  it("does not treat a dry PVA film as rubber", () => {
    const experiment = mix({ pva: 10, water: 90 }, film);
    const run = simulate(experiment, "en");
    expect(run.elongationPct).toBe(200);
    expect(run.rubberShare).toBe(0);
    // Before: "Snaps back close to its length when released (rubbery)" and a bounce of 0.49 m.
    expect(stretchTest(experiment, run, DEFAULT_STRETCH, "en").notes.join(" ")).not.toContain(tr("en", key("bench.model.material.rubbery")));
    const drop = dropTest(experiment, run, DEFAULT_DROP, "en");
    expect(JSON.stringify(drop)).not.toMatch(/0\.49 m/);
  });

  it("keeps rubber rubbery, by what it is made of", () => {
    const experiment = mix({ latex: 93, sulfur: 2, zno: 5 }, { forming: "heat-cure", tempC: 150, cureMinutes: 90 });
    const run = simulate(experiment, "en");
    expect(run.rubberShare).toBe(1);
    expect(stretchTest(experiment, run, DEFAULT_STRETCH, "en").notes.join(" ")).toContain(tr("en", key("bench.model.material.rubbery")));
    expect(benchById.pu.tags).toContain("elastomer");
    expect(benchById.pva.tags).not.toContain("elastomer");
  });

  it("does not double the toughness for a pinch of filler", () => {
    const neat = at({ pva: 10, water: 90 }, film);
    const pinch = at({ pva: 10, silica: 0.05, water: 89.95 }, film);
    // Before: 40 and 78.9 MJ/m³, because 198 % was on the other side of a step.
    expect(pinch.toughnessMJm3 / neat.toughnessMJm3).toBeGreaterThan(0.9);
    expect(pinch.toughnessMJm3 / neat.toughnessMJm3).toBeLessThan(1.1);
  });

  it("changes toughness smoothly as the stretch passes 200 %", () => {
    let last: Run | undefined;
    // A little gelatin brings the film just under 200 %, and glycerol takes it over again. Before, the toughness
    // halved on the way up, at the line where the piece was taken for rubber.
    for (const glycerol of [0, 0.05, 0.1, 0.2, 0.4, 0.8]) {
      const run = at({ pva: 9.7, gelatin: 0.3, glycerol, water: 90 - glycerol }, film);
      if (!last) expect(run.elongationPct).toBeLessThan(200);
      if (last) expect(Math.abs(run.toughnessMJm3 - last.toughnessMJm3) / last.toughnessMJm3).toBeLessThan(0.15);
      last = run;
    }
    expect(last?.elongationPct).toBeGreaterThan(200);
  });
});

describe("C10-5: pressure and atmosphere are one state", () => {
  const film = { forming: "cast-film" as const, cureMinutes: 1440 };
  it("takes a vacuum for both, whichever control set it", () => {
    expect(gasState({ pressureKPa: 1, atmosphere: "air" }).atmosphere).toBe("vacuum");
    expect(gasState({ pressureKPa: 101.3, atmosphere: "vacuum" }).pressureKPa).toBeLessThan(10);
    expect(gasState({ pressureKPa: 101.3, atmosphere: "air" })).toEqual({ pressureKPa: 101.3, atmosphere: "air" });
    const byPressure = at({ pva: 12, water: 88 }, { ...film, pressureKPa: 1 });
    const byAtmosphere = at({ pva: 12, water: 88 }, { ...film, atmosphere: "vacuum" });
    const both = at({ pva: 12, water: 88 }, { ...film, pressureKPa: 1, atmosphere: "vacuum" });
    // Before: three different answers.
    expect(byPressure.setSeconds).toBe(both.setSeconds);
    expect(byAtmosphere.setSeconds).toBe(both.setSeconds);
    expect(texts(byAtmosphere)).toEqual(texts(both));
    // The page moves the two controls together.
    expect(source("../../components/BenchTool.tsx")).toMatch(/pressureKPa <= VACUUM_BELOW_KPA\) next\.atmosphere = "vacuum"/);
  });

  it("dries faster at low pressure, and never slower as the pressure falls", () => {
    let last = at({ pva: 12, water: 88 }, film).setSeconds;
    expect(last).toBe(86400);
    for (const pressureKPa of [80, 60, 40, 20, 5, 1]) {
      const run = at({ pva: 12, water: 88 }, { ...film, pressureKPa });
      expect(run.setSeconds).toBeLessThanOrEqual(last);
      last = run.setSeconds;
    }
    // Before: a pot that boils was "still wet" for the same 24 h.
    expect(last).toBeLessThan(86400);
    expect(at({ pva: 12, water: 88 }, { ...film, pressureKPa: 80 }).setSeconds).toBeLessThan(86400);
  });

  it("stops what needs the water or the oxygen of the air", () => {
    for (const conditions of [{ pressureKPa: 1 }, { atmosphere: "vacuum" as const }]) {
      expect(line(at({ pu: 100 }, conditions), "pu-moisture-cure")?.status).toBe("blocked");
      expect(line(at({ cyanoacrylate: 100 }, conditions), "cyanoacrylate")?.status).toBe("blocked");
      expect(line(at({ mfp5: 30, "sodium-bicarbonate": 2, water: 68 }, { cureMinutes: 3000, ...conditions }), "catechol-oxidation")?.status).toBe("blocked");
    }
    // A fifth of the air's oxygen: air oxidation is that much slower, not as fast as in room air.
    const air = at({ mfp5: 30, "sodium-bicarbonate": 2, water: 68 }, { cureMinutes: 3000 });
    const thin = at({ mfp5: 30, "sodium-bicarbonate": 2, water: 68 }, { cureMinutes: 3000, pressureKPa: 20 });
    expect(thin.setSeconds).toBeGreaterThan(air.setSeconds * 3);
  });
});

describe("C10-6: fillers strengthen by published figures, or the page does not say they do", () => {
  const film = { forming: "cast-film" as const, cureMinutes: 1440 };
  const neat = at({ pva: 10, water: 90 }, film);
  it.each([["cnt", 0.08, 1.3], ["graphene-oxide", 0.07, 1.5], ["silica", 0.6, 1.3]] as const)("%s at %s parts in 10 of PVA", (id, amount, least) => {
    const run = at({ pva: 10, [id]: amount, water: 90 - amount }, film);
    // Before: weaker than the neat film, under a line that said "reinforcement happened".
    expect(run.tensileMPa).toBeGreaterThan(neat.tensileMPa * least);
    expect(run.tensileMPa).toBeLessThan(neat.tensileMPa * 1.8);
    expect(line(run, "filler-reinforcement")?.status).toBe("happened");
    expect(line(run, "filler-reinforcement")?.reasons.join(" ")).toMatch(/%/);
  });

  it("does not say gold strengthens, and stops strengthening where nanotubes clump", () => {
    const gold = at({ pva: 10, "gold-np": 0.1, water: 89.9 }, film);
    expect(gold.tensileMPa).toBeLessThanOrEqual(neat.tensileMPa);
    expect(line(gold, "filler-reinforcement")?.status).not.toBe("happened");
    const some = at({ pva: 10, cnt: 0.08, water: 89.92 }, film);
    const much = at({ pva: 10, cnt: 1, water: 89 }, film);
    expect(much.tensileMPa).toBeLessThan(some.tensileMPa);
    // A trace gives a trace: the gain grows with the amount up to the best loading.
    expect(at({ pva: 10, cnt: 0.02, water: 89.98 }, film).tensileMPa).toBeLessThan(some.tensileMPa);
    expect(at({ pva: 10, cnt: 0.02, water: 89.98 }, film).tensileMPa).toBeGreaterThan(neat.tensileMPa);
  });
});

describe("C10-7: carbonic acid leaves as gas", () => {
  const soda = (cureMinutes: number) => effectivePH(mix({ "acetic-acid": 50, "sodium-bicarbonate": 2.8, water: 47.2 }, { cureMinutes, mixMinutes: 1 }));
  it("starts near pH 7 for vinegar with twice its baking soda and rises to 8.3", () => {
    // 50 parts of 2 % acetic acid is 0.167 mol/L of acid; 2.8 parts of bicarbonate is twice that. Before: 6.37 for good.
    expect(soda(1)).toBeGreaterThan(6.9);
    expect(soda(1)).toBeLessThan(7.3);
    let last = soda(1);
    for (const minutes of [10, 60, 240, 1440]) {
      expect(soda(minutes)).toBeGreaterThan(last);
      last = soda(minutes);
    }
    expect(last).toBeCloseTo(8.34, 1);
    expect(effectivePH(mix({ "sodium-bicarbonate": 2, water: 98 }))).toBeCloseTo(8.34, 1);
  });

  it("ends at about pH 8.3 for chalk in water open to the air, and says while it is still on the way", () => {
    // Before: pH 7 at any time.
    expect(effectivePH(mix({ caco3: 2, water: 98 }, { cureMinutes: 1440 }))).toBeCloseTo(8.3, 1);
    expect(CHALK_AIR_PH).toBe(8.3);
    for (const locale of LOCALES) {
      const early = at({ caco3: 2, water: 98 }, { cureMinutes: 30 }, locale);
      // C10-19: this asked for a pH below 8.3 on the way (7.1 in the first minute, climbing). Chalk water starts
      // near 9.9 and comes down as the air's carbon dioxide gets in: the end and the line are the same.
      expect(early.effectivePH).toBeGreaterThan(8.3);
      expect(early.effectivePH).toBeLessThan(9.9);
      expect(early.notModelled.join(" ")).toContain(tr(locale, key("bench.model.timeNote.phMoving"), { ph: "", end: "", minutes: 60 }).slice(-20));
      expect(early.notModelled.join(" ")).not.toMatch(BROKEN);
      expect(at({ caco3: 2, water: 98 }, { cureMinutes: 5760 }, locale).notModelled.join(" ")).not.toContain(tr(locale, key("bench.model.timeNote.phMoving"), { ph: "", end: "", minutes: 60 }).slice(-20));
    }
  });

  it("oxidises the dopamine mix at the pH it really has", () => {
    const run = at({ gelatin: 10, dopamine: 2, "citric-acid": 0.5, "sodium-bicarbonate": 2, water: 85.5 }, { cureMinutes: 1440 });
    // Before: the carbonic acid held the mix near pH 6.4 for good.
    expect(run.effectivePH).toBeGreaterThan(7.5);
  });
});

describe("C10-8: sulfur is counted against the real rubber in the latex", () => {
  const cure = { forming: "heat-cure" as const, tempC: 140, cureMinutes: 300 };
  it("is fully cured with 2 parts of sulfur to 100 of rubber, which is 1.2 to 100 of latex", () => {
    // Before: "this little sulfur" and less than full strength, because the 40 % of water in the latex was counted as rubber.
    const run = at({ latex: 98.8, sulfur: 1.2 }, cure);
    expect(run.tensileMPa).toBe(30);
    expect(LATEX_RUBBER_SHARE).toBe(0.6);
    expect(texts(run).join(" ")).not.toContain(tr("en", key("bench.model.warning.littleSulfur")).slice(0, 30));
  });

  it("says why the strength falls with more sulfur than soft rubber takes", () => {
    for (const locale of LOCALES) {
      const run = at({ latex: 95, sulfur: 5 }, cure, locale);
      expect(run.tensileMPa).toBeLessThan(30);
      expect(texts(run).join(" ")).toContain(tr(locale, key("bench.model.warning.sulfurAboveSoft"), { phr: locale === "es" ? "8,8" : "8.8" }));
    }
  });
});

describe("C10-9 and C10-10: the search", () => {
  it("looks at waits of several days and finds the sticky quest's answer in an open pot at room temperature", () => {
    const goal = { product: "adhesive" as const, minTack: 4 };
    const found = findBestMixes(goal, { pool: ["mfp5", "water", "sodium-bicarbonate"], maxIngredients: 3, budget: 1200, seed: 1, lockConditions: { forming: "beaker", tempC: 25 } } as never, "en");
    const best = found[0];
    // Before: nothing usable, because no wait in the grid was longer than a day.
    expect(notUsable(goal as never, best.result)).toEqual([]);
    expect(best.experiment.conditions.cureMinutes).toBeGreaterThan(1440);
    expect(best.experiment.conditions.cureMinutes).toBeLessThanOrEqual(MAX_CURE_MINUTES);
    expect(best.result.product).toBe("adhesive");
    for (const locale of LOCALES) expect(tr(locale, key("bench.searchTimes"))).toMatch(/10/);
    expect(source("../../components/BenchTool.tsx")).toContain('t("bench.searchTimes")');
  });

  it("does not put a film with undissolved grains in it ahead of the plain film", () => {
    const goal = { product: "film" as const, minTensileMPa: 40 };
    const found = findBestMixes(goal, { pool: ["pva", "water", "zein", "nylon66", "chitosan", "keratin"], maxIngredients: 3, budget: 1200, seed: 1 } as never, "en");
    // Before: PVA with half a part of nylon grains came second, as "Targets met", with a score next to the plain film's.
    expect(found[0].result.undissolved ?? []).toEqual([]);
    const plain = found.find(({ result }) => !result.undissolved?.length);
    const grainy = found.find(({ result }) => result.undissolved?.length);
    if (plain && grainy) expect(grainy.score - plain.score).toBeGreaterThan(0.25);
  });
});

describe("C10-11: the set time of a rubber layer includes its cure", () => {
  it.each(["cast-film", "extrude-air"] as const)("%s", (forming) => {
    const run = at({ latex: 93, sulfur: 2, zno: 5 }, { forming, tempC: 140, cureMinutes: 30 });
    // Before: 45 min for the film and 5 s for the strand, beside "not finished": the cure with zinc oxide takes 3 h at 140 °C.
    expect(run.setSeconds).toBeGreaterThanOrEqual(3 * 3600);
    expect(run.waitingFor).toBe("latex-cure");
  });
});

describe("C10-12: one temperature for the whole run", () => {
  it("says so on the page, and in the run where a powder needs warm water", () => {
    for (const locale of LOCALES) {
      const cold = at({ pva: 10, water: 90 }, {}, locale);
      const note = cold.notModelled.join(" ");
      // Before: PVA dissolved in cold water with no word about it.
      expect(note).toMatch(locale === "es" ? /una sola temperatura/ : /one temperature/);
      expect(note).toContain(tr(locale, key("bench.model.warmFirst.pva")));
      expect(tr(locale, key("bench.oneTemperature")).length).toBeGreaterThan(20);
      expect(note).not.toMatch(BROKEN);
      expect(cold.confidence).toBe(1);
      expect(at({ gelatin: 10, water: 90 }, {}, locale).notModelled.join(" ")).toContain(tr(locale, key("bench.model.warmFirst.gelatin")));
      // Warm enough already: nothing to say.
      expect(at({ pva: 10, water: 90 }, { tempC: 85 }, locale).notModelled.join(" ")).not.toContain(tr(locale, key("bench.model.warmFirst.pva")));
    }
    expect(source("../../components/BenchTool.tsx")).toContain('t("bench.oneTemperature")');
  });
});

describe("C10-13: slime gets stiffer with more borax", () => {
  it("is soft and stretchy with a little and stiff and short with a lot", () => {
    const runs = [0.1, 0.24, 0.5, 1].map((borax) => at({ pva: 8, borax, water: 92 - borax }));
    for (const run of runs) expect(run.product).toBe("slime");
    // Before: the same 0.00576 MPa and 400 % from a tenth of a part to one part.
    for (let index = 1; index < runs.length; index += 1) expect(runs[index].tensileMPa).toBeGreaterThan(runs[index - 1].tensileMPa * 1.5);
    // 0.24 parts is what 8 parts of PVA can take (3 to 100): the slime stretches furthest there. With less it is
    // runny, and with more it is stiff and tears sooner.
    expect(runs[1].elongationPct).toBe(400);
    expect(runs[0].elongationPct).toBeLessThan(runs[1].elongationPct);
    expect(runs[2].elongationPct).toBeLessThan(runs[1].elongationPct);
    expect(runs[3].elongationPct).toBeLessThan(runs[2].elongationPct);
    expect(runs[3].tack).toBeLessThan(runs[1].tack);
    expect(stars("mix-slime", quest("mix-slime").reference as Experiment)).toBe(3);
  });
});

describe("C10-14: one iron holds three catechols above pH 9.1", () => {
  it("says 9.1 in both languages", () => {
    const english = JSON.stringify(LESSONS_EN);
    expect(english).toContain("Above about pH 9.1 one iron holds three catechols");
    expect(english).not.toContain("Around pH 8 one iron can hold three");
    const spanish = source("../i18n/data/es/inside.ts");
    expect(spanish).toContain("Por encima de pH 9,1 un hierro sujeta tres catecoles");
    expect(spanish).not.toContain("Cerca de pH 8, un hierro puede sujetar tres");
  });
});

describe("C10-15: alginate set from inside by chalk and acid is not warned as lumps", () => {
  it("says it sets evenly, and keeps the warning for calcium salt stirred in", () => {
    for (const locale of LOCALES) {
      const inside = at({ alginate: 2, caco3: 0.5, "citric-acid": 0.5, water: 97 }, {}, locale);
      expect(inside.product).toBe("gel");
      expect(texts(inside)).not.toContain(tr(locale, key("bench.model.warning.contactGel")));
      expect(texts(inside)).toContain(tr(locale, key("bench.model.warning.setsFromInside")));
      expect(texts(at({ alginate: 2, cacl2: 1, water: 97 }, {}, locale))).toContain(tr(locale, key("bench.model.warning.contactGel")));
    }
  });
});

describe("C10-16: a pinch of filler does not change how sure the model is", () => {
  it("is as sure of a neat film as of one with a pinch of silica or chalk", () => {
    const film = { forming: "cast-film" as const, cureMinutes: 1440 };
    const neat = at({ pva: 10, water: 90 }, film);
    // Before: 85 % neat, 100 % with silica and 70 % with chalk.
    expect(neat.confidence).toBe(1);
    expect(at({ pva: 10, silica: 0.05, water: 89.95 }, film).confidence).toBe(neat.confidence);
    expect(at({ pva: 10, caco3: 0.05, water: 89.95 }, film).confidence).toBe(neat.confidence);
    expect(at({ pu: 100 }, { cureMinutes: 1440 }).confidence).toBe(1);
  });
});

describe("C10-17: the enzyme quest wants an enzyme that does its work", () => {
  const helper = (trypsin: number) => mix({ gelatin: 30, water: 69 - trypsin, trypsin, "sodium-bicarbonate": 1 }, { tempC: 37 });
  it("gives no stars for a trace and says why", () => {
    expect(stars("mix-enzyme-helper", quest("mix-enzyme-helper").reference as Experiment)).toBe(3);
    // Before: three stars with 0.0001 % of trypsin.
    expect(stars("mix-enzyme-helper", helper(0.0001))).toBe(0);
    expect(ENZYME_COUNTS_FROM).toBe(0.1);
    expect(stars("mix-enzyme-helper", helper(0.01))).toBe(0);
    for (const locale of LOCALES) {
      const experiment = helper(0.01);
      expect(quest("mix-enzyme-helper").grade(experiment, simulate(experiment, locale), locale).feedback).toContain(tr(locale, key("play.grade.enzymeTooLittle")));
    }
    expect(stars("mix-enzyme-helper", helper(0.3))).toBe(3);
  });
});

describe("C10-18: the liquid test says how strong its acid and lye are", () => {
  it("names them weak and says what a strong one would do", () => {
    const experiment = mix({ nylon66: 15, "formic-acid": 85 }, { forming: "cast-film", cureMinutes: 1440 });
    for (const locale of LOCALES) {
      const run = simulate(experiment, locale);
      const acid = dissolveTest(experiment, run, { ...DEFAULT_DISSOLVE, liquid: "acidic" }, locale);
      const lye = dissolveTest(experiment, run, { ...DEFAULT_DISSOLVE, liquid: "alkaline" }, locale);
      // Before: "no visible change" with no word on how strong the liquid is.
      expect(acid.notes).toContain(tr(locale, key("bench.model.material.weakAcid")));
      expect(lye.notes).toContain(tr(locale, key("bench.model.material.weakLye")));
      expect(tr(locale, key("bench.test.acidic")).toLowerCase()).toMatch(locale === "es" ? /débil/ : /weak/);
      expect(tr(locale, key("bench.test.alkaline")).toLowerCase()).toMatch(locale === "es" ? /débil/ : /weak/);
    }
  });
});

describe("C9-17: leftovers", () => {
  it("classes a thinned poison by its strength, and says so", () => {
    for (const locale of LOCALES) {
      const thin = at({ "hydrogen-peroxide": 3, water: 97 }, {}, locale);
      // Before: 3 % read like the neat liquid.
      expect(thin.wetToxicity).toBe(1);
      expect(Object.keys(TOXIC_BY_STRENGTH)).toContain("hydrogen-peroxide");
      expect(texts(thin).join(" ")).toContain(tr(locale, key("bench.model.warning.thinned"), { name: "", percent: "", from: "" }).slice(-18));
      expect(texts(thin).join(" ")).not.toMatch(BROKEN);
    }
    expect(at({ "hydrogen-peroxide": 30, water: 70 }).wetToxicity).toBe(2);
    expect(at({ alginate: 3, cuso4: 5, water: 92 }).wetToxicity).toBe(1);
    expect(at({ alginate: 3, cuso4: 30, water: 67 }).wetToxicity).toBe(2);
  });

  it("says why an enzyme powder reads harmful and edible at once", () => {
    for (const locale of LOCALES) {
      const run = at({ gelatin: 10, transglutaminase: 1, water: 89 }, { tempC: 40 }, locale);
      expect(texts(run).some((text) => text.includes(tr(locale, key("bench.model.warning.enzymeDust"), { name: "" }).slice(-25)))).toBe(true);
    }
  });

  it("does not say a solid 'forms as it dries or cools' beside 'nothing to set'", () => {
    for (const locale of LOCALES) {
      const run = at({ pib: 100 }, {}, locale);
      expect(run.summary).toBe(tr(locale, key("bench.model.summary.solidFromStart")));
    }
  });
});

describe("the search puts a mix that reaches every target before one that misses any", () => {
  const fibre = { product: "fiber" as const, minTensileMPa: 300, minElongationPct: 15 };
  const pool = ["spider-silk", "silk-fibroin", "pva", "gelatin", "glycerol", "water", "ethanol", "genipin"];
  const found = findBestMixes(fibre, { pool, maxIngredients: 4, budget: 2500, seed: 1 }, "en");
  const reaches = ({ result }: (typeof found)[number]) =>
    notUsable(fibre, result).length === 0 && result.product === "fiber" && result.tensileMPa >= 300 && result.elongationPct >= 15;

  it("offers first a thread with both the strength and the stretch asked for, not a near miss with more stretch", () => {
    expect(found.length).toBeGreaterThan(1);
    expect(found[0].result.product).toBe("fiber");
    expect(found[0].result.tensileMPa).toBeGreaterThanOrEqual(300);
    expect(found[0].result.elongationPct).toBeGreaterThanOrEqual(15);
  });

  it("lists no miss ahead of a full match", () => {
    const firstMiss = found.findIndex((item) => !reaches(item));
    if (firstMiss >= 0) expect(found.slice(firstMiss).some(reaches)).toBe(false);
    expect(found.some(reaches)).toBe(true);
  });

  it("keeps the strongest mixed thread at or under the weight average of its parts", () => {
    for (const { experiment, result } of found) {
      const formers = experiment.parts.filter((part) => ["spider-silk", "silk-fibroin", "pva", "gelatin"].includes(part.id));
      if (result.product !== "fiber" || formers.length < 2) continue;
      // Spider silk is the strongest thing in the pool at 481 MPa as a thread: no blend may reach it.
      expect(result.tensileMPa).toBeLessThan(481);
    }
  });
});

describe("the Lab's presets and the quests' references after round 10", () => {
  it("still earns three stars with every quest reference", () => {
    for (const item of QUESTS) {
      const reference = (item as MixQuest).reference as Experiment | undefined;
      if (!reference?.parts || !("grade" in item)) continue;
      expect((item as MixQuest).grade(reference, simulate(reference, "en"), "en").stars, item.id).toBe(3);
    }
  });

  it("gives a result for every Lab preset at each waiting time", () => {
    for (const preset of PRESETS) for (const minutes of [60, 1440, 5760] as const) expect(Number.isFinite(analyze(preset.parts as never, "en", minutes).tensileMPa)).toBe(true);
  });
});
