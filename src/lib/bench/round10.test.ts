import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS } from "./conditions";
import { IRON_MEASURED_TO_PH, IRON_ONE_ARM_PH, IRON_SOUR_SHARE, IRON_THREE_ARMS_PH, IRON_TWO_ARMS_PH, ironLinkShare } from "./reactions";
import { buildMixScene } from "./scene";
import { simulate } from "./simulate";
import { tr, type Locale } from "../i18n";
import { PRODUCT_LESSONS_ES } from "../i18n/data/es/inside";
import { insideFor } from "../inside";
import { PRODUCT_LESSONS_EN } from "../inside/lessons";
import type { Conditions, Experiment } from "./types";

// C19: the leftovers of C17 and C18.
const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({ parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const at = (parts: Record<string, number>, conditions: Partial<Conditions> = {}, locale: Locale = "en") => simulate(mix(parts, conditions), locale);
const event = (run: ReturnType<typeof simulate>, id: string) => run.events.find((item) => item.id === id)!;
const texts = (run: ReturnType<typeof simulate>) => run.warnings.map(({ text }) => text);
const LOCALES = ["en", "es"] as const;
const key = (name: string) => name as never;
const BROKEN = /\{|\}|undefined|NaN|Infinity/;
const FROZEN = { tempC: -20, forming: "extrude-air", cureMinutes: 1440 } as const;

describe("C19.1: See inside tells a frozen mix as frozen", () => {
  it.each(LOCALES)("gives the lesson about ice, not the one about no long chains, in %s", (locale) => {
    const experiment = mix({ pva: 10, water: 90 }, FROZEN);
    const view = insideFor(experiment, simulate(experiment, locale), locale);
    // Before: "Nothing in here has long chains, so there is nothing to build a solid with", for a mix of PVA.
    expect(view.fallback).toEqual((locale === "es" ? PRODUCT_LESSONS_ES : PRODUCT_LESSONS_EN).frozen);
    expect(view.fallback.simple).toMatch(locale === "es" ? /es hielo.*nada puede encontrarse, reaccionar ni secarse/ : /is ice.*nothing can meet, react or dry/);
    expect(view.fallback.simple).not.toMatch(/long chains|cadenas largas/);
    expect(view.happened).toEqual([]);
    for (const text of Object.values(view.fallback)) {
      expect(text.length).toBeLessThanOrEqual(220);
      expect(text).not.toMatch(BROKEN);
    }
  });
  it("names a reaction the ice stopped under what did not happen, with the ice as the reason", () => {
    const experiment = mix({ gelatin: 10, genipin: 0.5, water: 89.5 }, { tempC: -5, cureMinutes: 1440 });
    const view = insideFor(experiment, simulate(experiment, "en"), "en");
    expect(view.fallback).toEqual(PRODUCT_LESSONS_EN.frozen);
    expect(view.blocked.map(({ reasons }) => reasons.join(" ")).join(" ")).toContain(tr("en", key("bench.reaction.reason.frozen")));
  });
  it("keeps the lesson about no long chains for a mix that really has none", () => {
    const experiment = mix({ glycerol: 100 });
    expect(insideFor(experiment, simulate(experiment, "en"), "en").fallback).toEqual(PRODUCT_LESSONS_EN.nothing);
  });
  it("does not say the ingredients only mix", () => {
    expect(readFileSync("src/components/SeeInside.tsx", "utf8")).toContain('{t(result.frozen ? "inside.frozen" : "inside.noReaction")}');
    expect(tr("en", key("inside.frozen"))).toMatch(/frozen, so nothing reacts/);
    expect(tr("es", key("inside.frozen"))).toMatch(/congelada y nada reacciona/);
  });
});

describe("C19.2: a frozen mix is shown still", () => {
  it.each(LOCALES)("has no stirring, no reaction phase and no spreading, in %s", (locale) => {
    for (const conditions of [FROZEN, { tempC: -20, forming: "heat-cure", cureMinutes: 60 } as const]) {
      const experiment = mix({ pva: 10, water: 90 }, conditions);
      const scene = buildMixScene(experiment, simulate(experiment, locale), locale);
      // Before: "Stirring at 500 rpm for 5 min", a turning stirrer and the mix spreading, for a block of ice.
      expect(scene).toMatchObject({ stirSpeed: 0, mixCompleteness: 0, finalShape: "block", network: 0, effects: [] });
      expect(scene.phases.map(({ id }) => id)).toEqual(["pour", "mix", "final"]);
      const still = scene.phases[1];
      expect(still.label).toBe(tr(locale, key("bench.model.scene.frozen")));
      expect(still.label).toMatch(locale === "es" ? /Congelada: nada se mueve/ : /Frozen: nothing moves/);
      expect(still.realSeconds).toBe(0);
      expect(scene.phases.map(({ label }) => label).join(" ")).not.toMatch(/rpm|Stirring|Agitando|Curing|Curando/);
    }
  });
  it("still stirs the same mix above freezing", () => {
    const experiment = mix({ pva: 10, water: 90 }, { ...FROZEN, tempC: 25 });
    const scene = buildMixScene(experiment, simulate(experiment, "en"), "en");
    expect(scene.stirSpeed).toBeGreaterThan(0);
    expect(scene.mixCompleteness).toBeGreaterThan(0.3);
    expect(scene.phases[1].label).toContain("500 rpm");
  });
});

describe("C19.3: an enzyme away from its best pH is only slower", () => {
  const LACCASE = { "silk-fibroin": 8, laccase: 0.1, water: 91.9 };
  it.each(LOCALES)("ends with the same links given the time, and says how much slower it runs, in %s", (locale) => {
    // Laccase works best at pH 5 (range 3 to 7); here the pH is 7: about half its best rate.
    // Before: it stopped for good at "partial 0.51" however long it was left.
    const day = at(LACCASE, { cureMinutes: 1440, mixMinutes: 0 }, locale);
    expect(event(day, "phenol-oxidase")).toMatchObject({ status: "happened", activity: 1 });
    expect(event(day, "phenol-oxidase").reasons.join(" ")).toMatch(locale === "es" ? /el pH efectivo, 7,0, se aleja del valor óptimo de la enzima, 5: trabaja a cerca del 51 % de su mejor ritmo/ : /effective pH 7\.0 is away from the enzyme optimum of 5: it runs at about 51 % of its best rate/);
    expect(event(day, "phenol-oxidase").reasons.join(" ")).not.toMatch(BROKEN);
  });
  it("takes as long as before, so the first hour shows fewer links than the day", () => {
    const hour = at(LACCASE, { cureMinutes: 60, mixMinutes: 0 });
    const day = at(LACCASE, { cureMinutes: 1440, mixMinutes: 0 });
    expect(hour.setSeconds).toBeCloseTo(15155.2, 0);
    expect(event(hour, "phenol-oxidase").status).toBe("partial");
    expect(event(hour, "phenol-oxidase").activity).toBeLessThan(0.6);
    expect(day.tensileMPa).toBeGreaterThan(hour.tensileMPa);
  });
  it("still stops where the rate is under a hundredth: two pH units outside the working range", () => {
    const lye = at({ ...LACCASE, "sodium-hydroxide": 1, water: 90.9 }, { cureMinutes: 14400 });
    expect(lye.effectivePH).toBeGreaterThan(9);
    expect(event(lye, "phenol-oxidase")).toMatchObject({ status: "blocked", activity: 0 });
    expect(event(lye, "phenol-oxidase").reasons.join(" ")).toContain("counted as none");
  });
});

describe("C19.4: iron keeps its links with catechol above pH 9", () => {
  it("follows the measured pH behaviour with no step and no fall above pH 9", () => {
    // Holten-Andersen et al., PNAS 2011: one arm below pH 5.6 (a fluid at pH 5), two up to 9.1, three above (an elastic gel at pH 12).
    expect([IRON_ONE_ARM_PH, IRON_TWO_ARMS_PH, IRON_THREE_ARMS_PH, IRON_MEASURED_TO_PH]).toEqual([5, 5.6, 9.1, 12]);
    expect(ironLinkShare(3)).toBe(0);
    expect(ironLinkShare(5)).toBe(0);
    expect(ironLinkShare(5.3)).toBeCloseTo(IRON_SOUR_SHARE / 2, 6);
    expect(ironLinkShare(6)).toBe(IRON_SOUR_SHARE);
    expect(ironLinkShare(7)).toBeCloseTo(0.7, 6);
    for (const pH of [7.5, 9, 9.5, 10, 11, 12, 14]) expect(ironLinkShare(pH), `pH ${pH}`).toBe(1);
    for (let pH = 2; pH < 14; pH += 0.05) {
      expect(ironLinkShare(pH + 0.05), `pH ${pH}`).toBeGreaterThanOrEqual(ironLinkShare(pH) - 1e-9);
      expect(ironLinkShare(pH + 0.05) - ironLinkShare(pH), `pH ${pH}`).toBeLessThan(0.04);
    }
  });
  it.each(LOCALES)("makes the glue at pH 10.7 and says what the model does not show, in %s", (locale) => {
    // Before: "outside the pH 7.5–9 coordination window", no links and a solution.
    const run = at({ mfp5: 15, fecl3: 1, "sodium-hydroxide": 2, water: 82 }, { atmosphere: "nitrogen" }, locale);
    expect(run.effectivePH).toBeGreaterThan(10.5);
    expect(run.product).toBe("adhesive");
    expect(event(run, "catechol-iron")).toMatchObject({ status: "happened", activity: 1 });
    expect(event(run, "catechol-iron").reasons[0]).toMatch(locale === "es" ? /^a pH 10,7 cada hierro sujeta tres catecoles: los enlaces duran más que a pH 8 \(medido hasta pH 12\)\. El modelo los cuenta como a pH 8$/ : /^at pH 10\.7 each iron holds three catechols: the links last longer than at pH 8 \(measured up to pH 12\)\. The model counts them as at pH 8$/);
    expect(run.notModelled).not.toContain(tr(locale, key("bench.model.outside.ironHighPH")));
  });
  it.each(LOCALES)("says above pH 12 that nothing was measured there, and trusts the answer less, in %s", (locale) => {
    const strong = at({ mfp5: 15, fecl3: 1, "sodium-hydroxide": 6, water: 78 }, { atmosphere: "nitrogen" }, locale);
    const mild = at({ mfp5: 15, fecl3: 1, "sodium-hydroxide": 2, water: 82 }, { atmosphere: "nitrogen" }, locale);
    expect(strong.effectivePH).toBeGreaterThan(IRON_MEASURED_TO_PH);
    expect(strong.notModelled).toContain(tr(locale, key("bench.model.outside.ironHighPH")));
    expect(tr(locale, key("bench.model.outside.ironHighPH"))).toMatch(locale === "es" ? /se midió hasta pH 12/ : /measured up to pH 12/);
    expect(strong.confidence).toBeLessThan(mild.confidence);
  });
  it.each(LOCALES)("ties no chains in a sour mix, where each iron holds one catechol, in %s", (locale) => {
    // Before: 40 % of the links at any pH below 6.5, down to pH 3. The source finds a fluid with no links at pH 5.
    const run = at({ mfp5: 15, fecl3: 1, water: 84 }, { atmosphere: "nitrogen" }, locale);
    expect(run.effectivePH).toBeLessThan(IRON_ONE_ARM_PH);
    expect(event(run, "catechol-iron")).toMatchObject({ status: "blocked", activity: 0 });
    expect(event(run, "catechol-iron").reasons[0]).toMatch(locale === "es" ? /^a pH 3,3 cada hierro sujeta un solo catecol y no une cadenas entre sí/ : /^at pH 3\.3 each iron holds only one catechol, so it ties no chains together/);
    expect(run.product).toBe("solution");
  });
});

describe("C19.5: a result with no piece does not speak of the numbers of a piece", () => {
  const NO_PIECE = { dopamine: 2, "sodium-bicarbonate": 2, water: 96 };
  it.each(LOCALES)("drops that sentence from the not-finished warning, in %s", (locale) => {
    const run = at(NO_PIECE, { cureMinutes: 60 }, locale);
    expect(run.product).toBe("nothing");
    const warning = texts(run).find((text) => /Not finished|Sin terminar/.test(text))!;
    expect(warning).toMatch(locale === "es" ? /se ha formado un 8 % de los enlaces; un 95 % tras cerca de/ : /about 8 % of the links have formed; about 95 % after/);
    expect(texts(run).join(" ")).not.toMatch(/numbers are for the piece|Los números son de la pieza/);
    expect(warning).not.toMatch(BROKEN);
    const atOnce = at(NO_PIECE, { cureMinutes: 0, mixMinutes: 0 }, locale);
    expect(texts(atOnce).join(" ")).toMatch(locale === "es" ? /aún no ha empezado/ : /has not started yet/);
    expect(texts(atOnce).join(" ")).not.toMatch(/numbers are for the piece|Los números son de la pieza/);
  });
  it("keeps the sentence where there is a piece", () => {
    const glue = at({ mfp5: 15, water: 85 }, { cureMinutes: 1440 });
    expect(glue.product).toBe("adhesive");
    expect(texts(glue).join(" ")).toContain("The numbers are for the piece as it is then");
  });
});
