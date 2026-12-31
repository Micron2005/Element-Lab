import { fmtTime } from "../formula";
import { alginicAcidHere } from "./bath";
import { CUSTOM_PREFIX } from "./custom";
import { atomicNumber, elementFacts } from "../inside/elements";
import { ELEMENT_BENCH_ALIASES, elementSymbolOf, WATER_REACTIVE_METAL_IDS } from "./elementIngredients";
import { benchById, localizeBenchIngredient } from "./library";
import { fluidFromMix, SPLATS_FROM_PAS } from "./shootTest";
import { HEAT_SETS, SETS_FROM, vulcanized, RUBBER_BREAKS_DOWN_C } from "./reactions";
import { DRY_PRODUCTS, evaporates, MOSTLY_DONE, shareDone, workShare } from "./simulate";
import { looseState } from "./state";
import type { BenchIngredient, Experiment, RunResult } from "./types";
import { DEFAULT_LOCALE, tr, type Locale, type MessageKey } from "../i18n";

export type TestTone = "good" | "warn" | "bad";

export interface TestReport<V extends string> {
  verdict: V;
  tone: TestTone;
  headline: string;
  notes: string[];
  metrics: { label: string; value: string }[];
  confidence: number;
}

interface PresentIngredient {
  ingredient: BenchIngredient;
  pct: number;
}

function presentIngredients(experiment: Experiment): PresentIngredient[] {
  const amounts = new Map<string, number>();
  for (const part of experiment.parts) {
    if (part.pct > 0 && Number.isFinite(part.pct) && benchById[part.id]) {
      amounts.set(part.id, (amounts.get(part.id) ?? 0) + part.pct);
    }
  }
  // Only shares matter, as in the run itself.
  const whole = [...amounts.values()].reduce((sum, pct) => sum + pct, 0);
  if (Math.abs(whole - 100) > 0.01) for (const [id, pct] of amounts) amounts.set(id, (pct / whole) * 100);
  return [...amounts].flatMap(([id, pct]) => {
    const ingredient = benchById[id];
    return ingredient ? [{ ingredient, pct }] : [];
  });
}

function ingredientName(ingredient: BenchIngredient, locale: Locale): string {
  return localizeBenchIngredient(ingredient, locale).name;
}

/** The reactions that got far enough to hold something together. A trace of what links it does not count. */
function activeEvents(result: RunResult): Set<string> {
  return new Set(result.events.filter((event) => event.activity >= SETS_FROM).map((event) => event.id));
}

function displayNumber(value: number, digits = 3, locale: Locale = DEFAULT_LOCALE): string {
  if (!Number.isFinite(value)) return "—";
  return Number(value.toPrecision(digits)).toLocaleString(locale === "es" ? "es" : "en-US");
}

function unsafeReport<V extends string>(confidence: number, locale: Locale): TestReport<V> {
  return {
    verdict: "unsafe" as V,
    tone: "bad",
    headline: tr(locale, "bench.model.material.unsafe"),
    notes: [],
    metrics: [],
    confidence,
  };
}

export type StretchVerdict =
  | "breaks"
  | "snaps"
  | "flows"
  | "nothing-to-test"
  | "falls-apart"
  | "unsafe";

export interface StretchSetup {
  diameterMm: number;
  lengthMm: number;
  pullMmPerMin: number;
}

export const DEFAULT_STRETCH: StretchSetup = {
  diameterMm: 1,
  lengthMm: 100,
  pullMmPerMin: 100,
};

export interface StressPoint {
  strainPct: number;
  stressMPa: number;
}

export interface StretchReport extends TestReport<StretchVerdict> {
  curve: StressPoint[];
  holdsKg: number | null;
  breakLengthMm: number | null;
  energyJ: number | null;
  strengthMPa: number;
  elongationPct: number;
  flows: boolean;
}

function emptyStretch(
  verdict: "nothing-to-test" | "falls-apart" | "unsafe",
  headline: string,
  confidence: number,
  locale: Locale,
): StretchReport {
  return {
    verdict,
    tone: verdict === "unsafe" || verdict === "falls-apart" ? "bad" : "warn",
    headline,
    notes: [],
    metrics: [
      { label: tr(locale, "bench.model.material.breakingForce"), value: "— N" },
      { label: tr(locale, "bench.model.material.holds"), value: "— kg" },
      { label: tr(locale, "bench.model.material.lengthBreak"), value: "— mm" },
      { label: tr(locale, "bench.model.material.energyBreak"), value: "— J" },
    ],
    confidence,
    curve: [],
    holdsKg: null,
    breakLengthMm: null,
    energyJ: null,
    strengthMPa: 0,
    elongationPct: 0,
    flows: false,
  };
}

function stretchTestCore(
  experiment: Experiment,
  result: RunResult,
  setup: StretchSetup,
  locale: Locale,
): StretchReport {
  if (result.product === "dangerous") {
    return emptyStretch(
      "unsafe",
      tr(locale, "bench.model.material.unsafe"),
      result.confidence,
      locale,
    );
  }
  if (result.product === "solution" || result.product === "nothing") {
    const state = looseState(experiment);
    return emptyStretch(
      "nothing-to-test",
      tr(locale, state === "liquid" ? "bench.model.material.noSolid" : `bench.model.material.noSolid.${state}`),
      result.confidence,
      locale,
    );
  }
  if (result.product === "clumps") {
    return emptyStretch(
      "falls-apart",
      tr(locale, "bench.model.material.clumps"),
      result.confidence,
      locale,
    );
  }

  const strainRate = (setup.pullMmPerMin / 60) / setup.lengthMm;
  const flows = result.product === "slime" && strainRate < 0.1;
  const snaps = result.product === "slime" && !flows;
  const strengthMPa = flows ? result.tensileMPa * 0.2 : result.tensileMPa;
  const elongationPct = flows
    ? Math.max(result.elongationPct, 500)
    : snaps
      ? Math.min(result.elongationPct, 100)
      : result.elongationPct;
  const areaM2 = Math.PI * (setup.diameterMm / 2000) ** 2;
  const breakN = strengthMPa * 1e6 * areaM2;
  const holdsKg = breakN / 9.81;
  const breakLengthMm = setup.lengthMm * (1 + elongationPct / 100);
  // C10-4: how rubber-like the pull curve is comes from what carries the load (RunResult.rubberShare), smoothly.
  // Before, any piece that stretched to 200 % counted as rubber: a dry PVA film "snapped back" like a rubber band.
  const rubber = flows ? 0 : result.rubberShare ?? 0;
  const rubbery = rubber >= 0.5;
  // The area under the curve that is drawn below.
  const energyJ =
    workShare(rubber) *
    strengthMPa *
    1e6 *
    (elongationPct / 100) *
    areaM2 *
    (setup.lengthMm / 1000);
  const curve: StressPoint[] = Array.from({ length: 21 }, (_, index) => {
    const x = index / 20;
    const stressShape = flows
      ? 4 * x * (1 - x)
      : rubber * x ** 2 + (1 - rubber) * (1 - (1 - x) ** 2);
    return {
      strainPct: elongationPct * x,
      stressMPa: strengthMPa * stressShape,
    };
  });
  const notes: string[] = [];
  if (rubbery) notes.push(tr(locale, "bench.model.material.rubbery"));
  if (result.elongationPct < 5) notes.push(tr(locale, "bench.model.material.brittle"));
  const verdict: StretchVerdict = flows ? "flows" : snaps ? "snaps" : "breaks";
  const headline = flows
    ? tr(locale, "bench.model.material.flows")
    : snaps
      ? tr(locale, "bench.model.material.snaps")
      : tr(locale, "bench.model.material.breaksAt", {
          force: displayNumber(breakN, 3, locale),
          stretch: displayNumber(elongationPct, 3, locale),
        });
  return {
    verdict,
    tone: flows || snaps ? "warn" : "good",
    headline,
    notes,
    metrics: [
      { label: tr(locale, "bench.model.material.breakingForce"), value: `${displayNumber(breakN, 3, locale)} N` },
      { label: tr(locale, "bench.model.material.holds"), value: `${displayNumber(holdsKg, 3, locale)} kg` },
      { label: tr(locale, "bench.model.material.lengthBreak"), value: `${displayNumber(breakLengthMm, 3, locale)} mm` },
      { label: tr(locale, "bench.model.material.energyBreak"), value: `${displayNumber(energyJ, 3, locale)} J` },
    ],
    confidence: result.confidence,
    curve,
    holdsKg,
    breakLengthMm,
    energyJ,
    strengthMPa,
    elongationPct,
    flows,
  };
}

export type HeatKind =
  | "evaporate"
  | "soften"
  | "denature"
  | "melt"
  | "gas"
  | "decompose"
  | "burn";

export interface HeatEvent {
  tempC: number;
  text: string;
  kind: HeatKind;
  reversible: boolean;
}

type ThermalEntry = Omit<HeatEvent, "reversible"> & { text: MessageKey; reversible?: boolean };

const THERMAL: Record<string, ThermalEntry[]> = {
  // C11-12: dry PVA turns from glassy to rubbery at about 85 °C (its glass transition; Polymer Handbook, from memory).
  pva: [{ tempC: 85, kind: "soften", reversible: true, text: "bench.model.material.thermal.pvaSoftens" }, { tempC: 200, kind: "decompose", text: "bench.model.material.thermal.pva" }],
  alginate: [{ tempC: 200, kind: "decompose", text: "bench.model.material.thermal.alginate" }],
  "hyaluronic-acid": [{ tempC: 200, kind: "decompose", text: "bench.model.material.thermal.hyaluronic" }],
  chitosan: [{ tempC: 250, kind: "decompose", text: "bench.model.material.thermal.chitosan" }],
  pu: [{ tempC: 250, kind: "decompose", text: "bench.model.material.thermal.polyurethane" }],
  latex: [{ tempC: 300, kind: "decompose", text: "bench.model.material.thermal.rubber" }],
  pib: [{ tempC: 300, kind: "decompose", text: "bench.model.material.thermal.polyisobutylene" }],
  nylon66: [
    { tempC: 265, kind: "melt", text: "bench.model.material.thermal.nylonMelt" },
    { tempC: 350, kind: "decompose", text: "bench.model.material.thermal.nylonBreaks" },
  ],
  cyanoacrylate: [
    { tempC: 80, kind: "soften", text: "bench.model.material.thermal.superglueSoftens" },
    { tempC: 200, kind: "decompose", text: "bench.model.material.thermal.superglueBreaks" },
  ],
  cnf: [{ tempC: 280, kind: "decompose", text: "bench.model.material.thermal.cellulose" }],
  glycerol: [{ tempC: 290, kind: "evaporate", text: "bench.model.material.thermal.glycerol" }],
  sulfur: [{ tempC: 115, kind: "melt", text: "bench.model.material.thermal.sulfur" }],
  "sodium-bicarbonate": [{ tempC: 80, kind: "gas", text: "bench.model.material.thermal.bakingSoda" }],
  "citric-acid": [{ tempC: 175, kind: "decompose", text: "bench.model.material.thermal.citricAcid" }],
  "acetic-acid": [{ tempC: 100, kind: "evaporate", text: "bench.model.material.thermal.aceticAcid" }],
  "formic-acid": [{ tempC: 101, kind: "evaporate", text: "bench.model.material.thermal.formicAcid" }],
  "hydrogen-peroxide": [{ tempC: 50, kind: "gas", text: "bench.model.material.thermal.peroxide" }],
  fecl3: [{ tempC: 306, kind: "melt", text: "bench.model.material.thermal.ironChloride" }],
  caco3: [{ tempC: 825, kind: "gas", text: "bench.model.material.thermal.calciumCarbonate" }],
  cacl2: [{ tempC: 772, kind: "melt", text: "bench.model.material.thermal.calciumChloride" }],
  nacl: [{ tempC: 801, kind: "melt", text: "bench.model.material.thermal.salt" }],
  kcl: [{ tempC: 770, kind: "melt", text: "bench.model.material.thermal.potassiumChloride" }],
  graphene: [{ tempC: 550, kind: "decompose", text: "bench.model.material.thermal.graphene" }],
  cnt: [{ tempC: 550, kind: "decompose", text: "bench.model.material.thermal.nanotubes" }],
};

/** The share that leaves as gas once it has broken down, from the formula. For everything else about half is a fair guess. */
const BREAKS_AWAY: Record<string, (tempC: number) => number> = {
  "sodium-bicarbonate": () => 0.37,
  caco3: () => 0.44,
  "citric-acid": () => 1,
  graphene: () => 1,
  cnt: () => 1,
  // First the oxygen goes, and from 100 °C the water that is left.
  "hydrogen-peroxide": (tempC) => (tempC >= 100 ? 1 : 0.47),
};
/** Their vapor needs only a spark, from this many degrees on. */
const SPARK_LIGHTS: Record<string, number> = { "element-h": -273, methanol: 11, ethanol: 17, "acetic-acid": 40, "formic-acid": 50, glycerol: 160 };
/** What only needs one plain sentence with its name in it. */
const PLAIN_HEAT: Record<string, { tempC: number; kind: "melt" | "decompose" | "evaporate" | "sublime" | "burn"; airOnly?: boolean }[]> = {
  sorbitol: [{ tempC: 95, kind: "melt" }, { tempC: 200, kind: "decompose" }],
  "sodium-hydroxide": [{ tempC: 318, kind: "melt" }],
  genipin: [{ tempC: 120, kind: "melt" }, { tempC: 220, kind: "decompose" }],
  dopamine: [{ tempC: 240, kind: "decompose" }],
  borax: [{ tempC: 75, kind: "melt" }],
  glutaraldehyde: [{ tempC: 101, kind: "evaporate" }],
  "sodium-citrate": [{ tempC: 300, kind: "decompose" }],
  cuso4: [{ tempC: 560, kind: "decompose" }],
  zncl2: [{ tempC: 290, kind: "melt" }],
  silica: [{ tempC: 1710, kind: "melt" }],
  zno: [{ tempC: 1975, kind: "melt" }],
  "graphene-oxide": [{ tempC: 200, kind: "decompose" }],
  "iron-powder": [{ tempC: 430, kind: "burn", airOnly: true }],
  "element-p": [{ tempC: 34, kind: "burn", airOnly: true }],
  "element-mg": [{ tempC: 600, kind: "burn", airOnly: true }],
  // Where the vapor lights by itself. A flame does it far below that: see SPARK_LIGHTS.
  "element-h": [{ tempC: 535, kind: "burn", airOnly: true }],
  ethanol: [{ tempC: 363, kind: "burn", airOnly: true }],
  methanol: [{ tempC: 440, kind: "burn", airOnly: true }],
  glycerol: [{ tempC: 370, kind: "burn", airOnly: true }],
  "acetic-acid": [{ tempC: 463, kind: "burn", airOnly: true }],
  "formic-acid": [{ tempC: 480, kind: "burn", airOnly: true }],
};
const SYMBOL_OF_ALIAS = Object.fromEntries(Object.entries(ELEMENT_BENCH_ALIASES).map(([symbol, id]) => [id, symbol]));
function plainHeat(id: string): (typeof PLAIN_HEAT)[string] {
  const own = PLAIN_HEAT[id] ?? [];
  // Carbon and sulfur have their own lines above.
  const symbol = id === "graphene" || id === "sulfur" ? undefined : elementSymbolOf(id) ?? SYMBOL_OF_ALIAS[id];
  if (!symbol) return own;
  const { meltC, boilC, sublimesC } = elementFacts(atomicNumber(symbol) as number, "en");
  return [
    ...own,
    ...(meltC !== undefined && meltC > 25 ? [{ tempC: Math.round(meltC), kind: "melt" as const }] : []),
    ...(boilC !== undefined && boilC > 25 ? [{ tempC: Math.round(boilC), kind: "evaporate" as const }] : []),
    ...(sublimesC !== undefined ? [{ tempC: Math.round(sublimesC), kind: "sublime" as const }] : []),
  ];
}
const PLAIN_TEXT: Record<"melt" | "decompose" | "evaporate" | "sublime" | "burn", MessageKey> = {
  melt: "bench.model.material.thermal.anyMelts",
  decompose: "bench.model.material.thermal.anyBreaks",
  evaporate: "bench.model.material.thermal.anyBoils",
  sublime: "bench.model.material.thermal.anySublimes",
  burn: "bench.model.material.thermal.anyBurns",
};

export type HeatVerdict =
  | "stable"
  | "dries-out"
  | "softens"
  | "melts"
  | "chars"
  | "burns"
  | "turns-to-gas"
  | "unsafe";

export interface HeatSetup {
  maxTempC: number;
  minutes: number;
  atmosphere: "air" | "nitrogen";
}

export const DEFAULT_HEAT: HeatSetup = {
  maxTempC: 150,
  minutes: 10,
  atmosphere: "air",
};

export interface HeatReport extends TestReport<HeatVerdict> {
  events: HeatEvent[];
  massLostPct: number;
  reversible: boolean | null;
}

interface HeatCandidate {
  event: HeatEvent;
  ingredientId?: string;
}

const PERMANENT_CROSSLINKS = new Set([
  "transglutaminase",
  "phenol-oxidase",
  "hrp-crosslinking",
  "genipin-amine",
  "glutaraldehyde-amine",
]);

function heatTone(verdict: HeatVerdict): TestTone {
  if (verdict === "stable") return "good";
  // "turns-to-gas" is bad too: nothing of the piece is left.
  if (verdict === "dries-out" || verdict === "softens" || verdict === "melts") return "warn";
  return "bad";
}

function displayTime(seconds: number, locale: Locale): string {
  return seconds > 7 * 24 * 60 * 60
    ? tr(locale, "bench.model.material.moreThanWeek")
    : fmtTime(seconds, locale);
}

function heatTestCore(
  experiment: Experiment,
  result: RunResult,
  setup: HeatSetup,
  locale: Locale,
): HeatReport {
  // A film, a thread or a baked piece is dry already: what was in it to pour it is gone.
  const all = presentIngredients(experiment);
  const stays = all.filter(({ ingredient }) => !evaporates(ingredient.id));
  const parts = DRY_PRODUCTS.includes(result.product) && stays.length && stays.length < all.length ? presentIngredients({ ...experiment, parts: stays.map(({ ingredient, pct }) => ({ id: ingredient.id, pct })) }) : all;
  const confidence = result.confidence;
  const metricDefaults = [
    { label: tr(locale, "bench.model.material.maxTemperature"), value: `${setup.maxTempC} °C` },
    { label: tr(locale, "bench.model.material.massLost"), value: tr(locale, "bench.model.material.aboutZero") },
    { label: tr(locale, "bench.model.material.firstChange"), value: tr(locale, "bench.model.material.none") },
    { label: tr(locale, "bench.model.material.reversible"), value: "—" },
  ];
  const unsafe = (headline = tr(locale, "bench.model.material.unsafe")): HeatReport => ({
    ...unsafeReport<HeatVerdict>(confidence, locale),
    headline,
    metrics: metricDefaults,
    events: [],
    massLostPct: 0,
    reversible: null,
  });
  if (result.product === "dangerous") return unsafe();
  if (parts.some(({ ingredient }) => WATER_REACTIVE_METAL_IDS.includes(ingredient.id))) {
    return unsafe(tr(locale, "bench.model.material.sodiumHeatUnsafe"));
  }

  const active = activeEvents(result);
  const candidates: HeatCandidate[] = [];
  const add = (
    event: Omit<HeatEvent, "reversible"> & { reversible?: boolean },
    ingredientId?: string,
    localized = false,
  ) => {
    candidates.push({
      event: {
        ...event,
        text: localized ? event.text : tr(locale, event.text as MessageKey),
        reversible: event.reversible ?? false,
      },
      ingredientId,
    });
  };
  // Sulfur is only held where it linked the rubber. In latex that acid or calcium clumped it lies loose.
  const sulfurHeld = vulcanized(experiment);
  const gelatinPermanent = [...active].some((id) => PERMANENT_CROSSLINKS.has(id));
  // A dry piece has no water in it: what a wet gel or a wet protein does when warmed, it does not.
  const dryPiece = result.dried === true;
  // What is a liquid already (too warm to gel, or cut up by an enzyme) has no gel in it to melt.
  const liquidNow = result.product === "solution" || result.product === "nothing";
  if (active.has("gelatin-thermogel") && !gelatinPermanent && !liquidNow) {
    add(dryPiece
      // Films of gelatin with the damp of the air in them melt at about 87 to 96 °C (Sobral and Habitante, Food
      // Hydrocolloids 15, 2001, 377: from memory).
      ? { tempC: DRY_GELATIN_SOFTENS_C, kind: "soften", reversible: true, text: "bench.model.material.dryGelatinSoftens" }
      : { tempC: 35, kind: "melt", reversible: true, text: "bench.model.material.gelatinMelt" });
  }
  // Rubber in air: see RUBBER_BREAKS_DOWN_C.
  if (setup.atmosphere === "air" && parts.some(({ ingredient }) => ingredient.id === "latex")) add({ tempC: RUBBER_BREAKS_DOWN_C, kind: "soften", text: "bench.model.material.thermal.rubberAir" }, "latex");
  if (active.has("borax-pva")) {
    add({
      tempC: 50,
      kind: "soften",
      reversible: true,
      text: "bench.model.material.borateSoftens",
    });
  }

  const water = parts.find(({ ingredient }) => ingredient.id === "water")?.pct ?? 0;
  const watered = (pct: number) => pct < 0.35 * (pct + water);
  for (const { ingredient, pct } of parts) {
    if (ingredient.boilC !== undefined) {
      add(
        {
          tempC: ingredient.boilC,
          kind: "evaporate",
          text: tr(locale, setup.minutes < 2
            ? "bench.model.material.startsBoiling"
            : "bench.model.material.boilsOff", {
            ingredient: ingredientName(ingredient, locale),
          }),
        },
        ingredient.id,
        true,
      );
    }
    if (
      (ingredient.id === "graphene" || ingredient.id === "cnt") &&
      setup.atmosphere !== "air"
    ) {
      continue;
    }
    const table = THERMAL[ingredient.id];
    // Sulfur that joined the rubber is not there as sulfur any more.
    if (!(ingredient.id === "sulfur" && sulfurHeld)) for (const event of table ?? []) add(event, ingredient.id);
    for (const { tempC, kind, airOnly } of plainHeat(ingredient.id)) {
      if (airOnly && setup.atmosphere !== "air") continue;
      // Too thin in water, and its vapor does not burn.
      if (SPARK_LIGHTS[ingredient.id] !== undefined && watered(pct)) continue;
      add({ tempC, kind: kind === "sublime" ? "evaporate" : kind, text: tr(locale, PLAIN_TEXT[kind], { ingredient: ingredientName(ingredient, locale) }) }, ingredient.id, true);
    }
    if (ingredient.category === "protein") {
      // Casein has no folded shape to lose, gelatin lost it when it was made, and what was cooked once stays as it is.
      // Dry silk keeps its strength far above the 60 °C at which a protein in water unfolds.
      if (dryPiece && SILKS.has(ingredient.id)) add({ tempC: DRY_SILK_WEAKENS_C, kind: "soften", text: "bench.model.material.drySilkWeakens" }, ingredient.id);
      if (!dryPiece && !STAYS_WHEN_HOT.has(ingredient.id) && !(HEAT_SETS.includes(ingredient.id) && active.has("heat-gel"))) add(
        {
          tempC: 60,
          kind: "denature",
          text: "bench.model.material.proteinsDenature",
        },
        ingredient.id,
      );
      if (!table) {
        const custom = ingredient.id.startsWith(CUSTOM_PREFIX);
        add(
          {
            tempC: 250,
            kind: "decompose",
            text: tr(locale, custom
              ? "bench.model.material.charsEstimate"
              : "bench.model.material.chars", { ingredient: ingredientName(ingredient, locale) }),
          },
          ingredient.id,
          true,
        );
      }
    } else if (ingredient.category === "enzyme") {
      add(
        { tempC: 60, kind: "denature", text: "bench.model.material.enzymesStop" },
        ingredient.id,
      );
      add({ tempC: 250, kind: "decompose", text: tr(locale, "bench.model.material.chars", { ingredient: ingredientName(ingredient, locale) }) }, ingredient.id, true);
    }
    if (
      ingredient.id.startsWith(CUSTOM_PREFIX) &&
      (ingredient.category === "polymer" || ingredient.category === "protein") &&
      !table
    ) {
      if (ingredient.category !== "protein") {
        add(
          {
            tempC: 250,
            kind: "decompose",
            text: tr(locale, "bench.model.material.charsEstimate", { ingredient: ingredientName(ingredient, locale) }),
          },
          ingredient.id,
          true,
        );
      }
    }
  }

  const fired = candidates.filter(({ event }) => event.tempC <= setup.maxTempC);
  const organicDecompositions = fired.filter(
    ({ event, ingredientId }) =>
      event.kind === "decompose" &&
      ingredientId &&
      ["polymer", "protein", "enzyme", "additive"].includes(
        benchById[ingredientId]?.category ?? "",
      ),
  );
  if (setup.atmosphere === "air" && organicDecompositions.length) {
    const first = organicDecompositions.reduce((lowest, current) =>
      current.event.tempC < lowest.event.tempC ? current : lowest,
    );
    if (first.event.tempC + 100 <= setup.maxTempC) {
      add({
        tempC: first.event.tempC + 100,
        kind: "burn",
        text: "bench.model.material.fireWarning",
      });
    }
  }
  if (
    setup.atmosphere === "air" &&
    setup.maxTempC >= 232 &&
    !sulfurHeld &&
    parts.some(({ ingredient }) => ingredient.id === "sulfur")
  ) {
    add({
      tempC: 232,
      kind: "burn",
      text: "bench.model.material.sulfurBurn",
    });
  }
  const firedCandidates = candidates.filter(({ event }) => event.tempC <= setup.maxTempC);
  firedCandidates.sort((a, b) => a.event.tempC - b.event.tempC);
  const unique = new Map<string, HeatEvent>();
  for (const { event } of firedCandidates) {
    if (!unique.has(event.text)) unique.set(event.text, event);
  }
  const events = [...unique.values()];
  if (setup.atmosphere === "nitrogen") {
    const firstDecompose = events.findIndex((event) => event.kind === "decompose");
    if (firstDecompose >= 0) {
      const text = events[firstDecompose].text.replace(/\.$/, "");
      events[firstDecompose] = {
        ...events[firstDecompose],
        text: tr(locale, "bench.model.material.withoutBurning", { event: text }),
      };
    }
  }
  const evaporatedIds = new Map<string, number>();
  for (const { ingredient } of parts) {
    if (
      ingredient.boilC !== undefined &&
      ingredient.boilC <= setup.maxTempC
    ) {
      evaporatedIds.set(ingredient.id, setup.minutes < 2 ? 0.5 : 1);
    }
  }
  const decomposedIds = new Set<string>();
  for (const { event, ingredientId } of firedCandidates) {
    if (!ingredientId) continue;
    if (event.kind === "evaporate") evaporatedIds.set(ingredientId, setup.minutes < 2 ? 0.5 : 1);
    if (event.kind === "decompose" || event.kind === "gas") decomposedIds.add(ingredientId);
  }
  const pctById = new Map(parts.map(({ ingredient, pct }) => [ingredient.id, pct]));
  const massLostPct = Math.max(
    0,
    Math.min(
      100,
      [...evaporatedIds].reduce(
        (sum, [id, fraction]) => sum + (pctById.get(id) ?? 0) * fraction,
        0,
      ) +
        [...decomposedIds].reduce(
          (sum, id) => sum + (BREAKS_AWAY[id]?.(setup.maxTempC) ?? 0.5) * (pctById.get(id) ?? 0),
          0,
        ),
    ),
  );
  const severity: Record<HeatKind, number> = {
    evaporate: 1,
    gas: 1,
    soften: 2,
    denature: 2,
    melt: 3,
    decompose: 4,
    burn: 5,
  };
  // A pinch of something that melts does not make the whole piece melt. It is still told.
  const solids = parts.reduce((sum, { ingredient, pct }) => sum + (ingredient.category === "solvent" ? 0 : pct), 0);
  const minor = new Set(firedCandidates.filter(({ event, ingredientId }) => ingredientId && ["melt", "soften", "denature"].includes(event.kind) && (pctById.get(ingredientId) ?? 0) < solids * 0.2).map(({ event }) => event.text));
  const main = new Set(firedCandidates.filter(({ event, ingredientId }) => !ingredientId || !["melt", "soften", "denature"].includes(event.kind) || (pctById.get(ingredientId) ?? 0) >= solids * 0.2).map(({ event }) => event.text));
  const mostSevere = events.filter((event) => !minor.has(event.text) || main.has(event.text)).reduce<HeatEvent | null>(
    (current, event) =>
      !current || severity[event.kind] > severity[current.kind] ? event : current,
    null,
  );
  // Where every part has boiled away or turned straight to gas, nothing is left that could dry out, soften or melt.
  const allGas = parts.length > 0 && parts.every(({ ingredient }) => evaporatedIds.get(ingredient.id) === 1);
  const verdict: HeatVerdict = !mostSevere
    ? "stable"
    : allGas && severity[mostSevere.kind] < severity.decompose
      ? "turns-to-gas"
    : mostSevere.kind === "burn"
      ? "burns"
      : mostSevere.kind === "decompose"
        ? "chars"
        : mostSevere.kind === "melt"
          ? "melts"
          : mostSevere.kind === "soften" || mostSevere.kind === "denature"
            ? "softens"
            : "dries-out";
  const reversible =
    events.length > 0 && events.every((event) => event.reversible);
  const customUnknown = parts.filter(
    ({ ingredient }) => {
      if (!ingredient.id.startsWith(CUSTOM_PREFIX)) {
        return ingredient.boilC === undefined && !THERMAL[ingredient.id] && !plainHeat(ingredient.id).length && !["protein", "enzyme"].includes(ingredient.category) && !(elementSymbolOf(ingredient.id) && looseState({ ...experiment, parts: [{ id: ingredient.id, pct: 100 }] }) === "gas");
      }
      if (ingredient.category === "polymer" || ingredient.category === "protein") {
        return !THERMAL[ingredient.id];
      }
      return ingredient.boilC === undefined && ingredient.category !== "enzyme";
    },
  );
  const notes = events.map((event) => event.text);
  if (reversible) notes.push(tr(locale, "bench.model.material.coolsBack"));
  const sparks = setup.atmosphere === "air" ? parts.filter(({ ingredient, pct }) => setup.maxTempC >= (SPARK_LIGHTS[ingredient.id] ?? Infinity) && !watered(pct)) : [];
  if (sparks.length) notes.push(tr(locale, "bench.model.material.sparkLights", { ingredients: sparks.map(({ ingredient }) => ingredientName(ingredient, locale)).join(", ") }));
  // What is poison as a solid or a liquid is poison as a gas too, and a gas gets breathed in.
  const poisonGas = parts.filter(({ ingredient }) => evaporatedIds.has(ingredient.id) && ingredient.toxicity >= 2);
  if (poisonGas.length) notes.push(tr(locale, "bench.model.material.poisonGas", { ingredients: poisonGas.map(({ ingredient }) => ingredientName(ingredient, locale)).join(", ") }));
  for (const { ingredient } of customUnknown) {
    notes.push(tr(locale, "bench.model.material.unknownHeat", { ingredient: ingredientName(ingredient, locale) }));
  }
  const confidenceResult =
    customUnknown.length > 0 ? result.confidence * 0.8 : result.confidence;
  const changeKeys: Record<HeatVerdict, MessageKey> = {
    "dries-out": "bench.model.material.change.driesOut",
    softens: "bench.model.material.change.softens",
    melts: "bench.model.material.change.melts",
    chars: "bench.model.material.change.chars",
    burns: "bench.model.material.change.burns",
    "turns-to-gas": "bench.model.material.change.allGas",
    stable: "bench.model.material.none",
    unsafe: "bench.model.material.none",
  };
  const changeKey = verdict === "dries-out" && mostSevere?.kind === "gas" ? "bench.model.material.change.gas" : changeKeys[verdict];
  const headline = verdict === "stable"
    ? tr(locale, "bench.model.material.staysStable", { temperature: setup.maxTempC })
    : tr(locale, "bench.model.material.atTemperature", {
        temperature: setup.maxTempC,
        change: tr(locale, changeKey),
      });
  return {
    verdict,
    tone: heatTone(verdict),
    headline,
    notes,
    metrics: [
      { label: tr(locale, "bench.model.material.maxTemperature"), value: `${setup.maxTempC} °C` },
      { label: tr(locale, "bench.model.material.massLost"), value: tr(locale, "bench.model.material.percentAbout", { percent: Math.round(massLostPct) }) },
      { label: tr(locale, "bench.model.material.firstChange"), value: events[0] ? `${displayNumber(events[0].tempC, 4, locale)} °C` : tr(locale, "bench.model.material.none") },
      { label: tr(locale, "bench.model.material.reversible"), value: reversible ? tr(locale, "bench.model.material.yes") : events.length ? tr(locale, "bench.model.material.no") : "—" },
    ],
    confidence: confidenceResult,
    events,
    massLostPct,
    reversible: events.length ? reversible : null,
  };
}

/** Chalk gives off CO₂ in acid, and these metals give off hydrogen. */
const STAYS_WHEN_HOT = new Set(["casein", "gelatin"]);
const SILKS = new Set(["spider-silk", "silk-fibroin"]);
/** Dry silk keeps its strength to about this heat; its sheets break down from about 250 to 280 °C (from memory). */
export const DRY_SILK_WEAKENS_C = 220;
/** A dry gelatin film softens from about here, not at the 35 °C of the wet gel (from memory: see the heat test). */
export const DRY_GELATIN_SOFTENS_C = 90;
const FIZZES_IN_ACID = new Set(["caco3", "iron-powder", "element-mg", "element-al", "element-zn", "element-mn", "element-cr", "element-sn", "element-ni", "element-co", "sodium-bicarbonate"]);

/** Strong lye opens the oxide skin of these and gives off hydrogen too. Zinc takes far longer. */
const FIZZES_IN_LYE: Record<string, number> = { "element-al": 1, "element-zn": 30 };

export type DissolveLiquid = "water" | "salt-water" | "acidic" | "alkaline";
export type DissolveVerdict =
  | "dissolves"
  | "swells"
  | "no-change"
  | "already-liquid"
  | "unsafe";

export interface DissolveSetup {
  liquid: DissolveLiquid;
  tempC: number;
  thicknessMm: number;
  stirred: boolean;
}

export const DEFAULT_DISSOLVE: DissolveSetup = {
  liquid: "water",
  tempC: 20,
  thicknessMm: 1,
  stirred: false,
};

export interface DissolveReport extends TestReport<DissolveVerdict> {
  timeSeconds: number | null;
  leftBehind: string[];
}

export const DISSOLVE_LIQUID_LABEL_KEYS: Record<DissolveLiquid, MessageKey> = {
  water: "bench.model.material.water",
  "salt-water": "bench.model.material.saltWater",
  acidic: "bench.model.material.acidicWater",
  alkaline: "bench.model.material.alkalineWater",
};

function dissolveTestCore(
  experiment: Experiment,
  result: RunResult,
  setup: DissolveSetup,
  locale: Locale,
): DissolveReport {
  const parts = presentIngredients(experiment);
  const liquidLabel = tr(locale, DISSOLVE_LIQUID_LABEL_KEYS[setup.liquid]);
  const noChange = (
    verdict: "no-change" | "already-liquid" | "unsafe",
    headline: string,
    notes: string[],
    confidence = result.confidence,
  ): DissolveReport => ({
    verdict,
    tone: verdict === "unsafe" ? "bad" : "good",
    headline,
    notes,
    metrics: [
      { label: tr(locale, "bench.model.material.liquid"), value: liquidLabel },
      { label: tr(locale, "bench.model.material.time"), value: "—" },
      { label: tr(locale, "bench.model.material.whatsLeft"), value: "—" },
    ],
    confidence,
    timeSeconds: null,
    leftBehind: [],
  });
  if (result.product === "dangerous") {
    return {
      ...noChange(
        "unsafe",
        tr(locale, "bench.model.material.unsafe"),
        [],
      ),
      headline: tr(locale, "bench.model.material.unsafe"),
    };
  }
  if (parts.some(({ ingredient }) => WATER_REACTIVE_METAL_IDS.includes(ingredient.id))) {
    return noChange(
      "unsafe",
      tr(locale, "bench.model.material.sodiumWaterUnsafe"),
      [],
    );
  }
  const loose = result.product === "solution" || result.product === "nothing" ? looseState(experiment) : null;
  if (loose && loose !== "powder") {
    // A liquid that the run says water does not take up does not blend in: uncured glue stays apart, and water starts its cure.
    if (loose === "liquid" && result.water === "resists") {
      const glue = (["pu", "cyanoacrylate"] as const).find((id) => parts.some(({ ingredient, pct }) => ingredient.id === id && pct > 0));
      return noChange("no-change", tr(locale, "bench.model.material.liquidApart"), glue ? [tr(locale, glue === "pu" ? "bench.model.material.puInWater" : "bench.model.material.superglueInWater")] : []);
    }
    return noChange(
      "already-liquid",
      tr(locale, loose === "liquid" ? "bench.model.material.alreadyLiquid" : `bench.model.material.alreadyLiquid.${loose}`),
      [],
    );
  }

  const active = activeEvents(result);
  let verdict: "dissolves" | "swells" | "no-change";
  // Loose grains have water all around them.
  let tRef = loose === "powder" ? 1 : 60;
  const notes: string[] = [];
  const formers = parts.reduce((sum, { ingredient, pct }) => sum + (["protein", "polymer"].includes(ingredient.category) ? pct : 0), 0);
  // A trace of gelatin does not decide for the whole piece.
  const gelatinPresent = parts.some(({ ingredient, pct }) => ingredient.id === "gelatin" && pct > formers * 0.3);
  const solidPct = parts.reduce((sum, { ingredient, pct }) => sum + (ingredient.category === "solvent" || ingredient.volatile ? 0 : pct), 0);
  const eaten = setup.liquid === "acidic" ? parts.filter(({ ingredient }) => FIZZES_IN_ACID.has(ingredient.id)) : setup.liquid === "alkaline" ? parts.filter(({ ingredient }) => ingredient.id in FIZZES_IN_LYE) : [];
  const fizzes = eaten.length > 0 && eaten.reduce((sum, { pct }) => sum + pct, 0) >= solidPct / 2;
  const permanentlyCrosslinked = [...active].some((id) =>
    PERMANENT_CROSSLINKS.has(id),
  );
  if (eaten.length) notes.push(tr(locale, setup.liquid === "alkaline" ? "bench.model.material.fizzesLye" : "bench.model.material.fizzes", { ingredients: eaten.map(({ ingredient }) => ingredientName(ingredient, locale)).join(", ") }));
  const zinc = setup.liquid === "acidic" ? parts.find(({ ingredient }) => ingredient.id === "zno")?.pct ?? 0 : 0;
  if (zinc) notes.push(tr(locale, "bench.model.material.zincOxideAcid"));
  if ((fizzes || (zinc && zinc + eaten.reduce((sum, { pct }) => sum + pct, 0) >= solidPct / 2)) && !formers) {
    verdict = "dissolves";
    tRef = (loose === "powder" ? 5 : 300) * (setup.liquid === "alkaline" ? Math.max(...eaten.map(({ ingredient }) => FIZZES_IN_LYE[ingredient.id])) : 1);
  } else if (gelatinPresent && !permanentlyCrosslinked) {
    if (setup.tempC >= 35) {
      verdict = "dissolves";
      tRef = 30;
      notes.push(tr(locale, "bench.model.material.warmGelatin"));
    } else {
      verdict = "swells";
      notes.push(tr(locale, "bench.model.material.coldGelatin"));
    }
  } else if (active.has("alginate-calcium") || active.has("alginate-fe-zn")) {
    if (setup.liquid === "salt-water") {
      verdict = "dissolves";
      tRef = 7200;
      notes.push(tr(locale, active.has("alginate-fe-zn") ? "bench.model.material.sodiumMetal" : "bench.model.material.sodiumCalcium"));
    } else {
      verdict = "swells";
      if (setup.liquid === "acidic") {
        notes.push(tr(locale, "bench.model.material.acidGel"));
      }
    }
  } else {
    const belowPH = parts.find(
      ({ ingredient, pct }) =>
        pct > formers * 0.3 && ingredient.dissolvesOnlyBelowPH !== undefined,
    );
    if (belowPH) {
      if (permanentlyCrosslinked) {
        verdict = "swells";
        notes.push(tr(locale, "bench.model.material.linkedChitosan"));
      } else if (setup.liquid === "acidic") {
        verdict = "dissolves";
        notes.push(tr(locale, "bench.model.material.chitosanDissolves"));
      } else {
        // A film cast from sour water still holds some of its acid: plain water swells it, as the run says. Lye takes the acid away, and then nothing happens.
        verdict = result.water === "swells" && setup.liquid !== "alkaline" ? "swells" : "no-change";
        notes.push(tr(locale, "bench.model.material.chitosanOnlyAcid"));
      }
    } else if (setup.liquid === "alkaline" && alginicAcidHere(experiment) && parts.some(({ ingredient, pct }) => ingredient.id === "alginate" && pct > formers * 0.3)) {
      verdict = "dissolves";
      notes.push(tr(locale, "bench.model.material.alginicAcidLye"));
    } else if (active.has("borax-pva")) {
      verdict = "dissolves";
      if (setup.liquid === "acidic") {
        tRef = 30;
        notes.push(tr(locale, "bench.model.material.acidBorate"));
      }
    } else {
      verdict =
        result.water === "dissolves"
          ? "dissolves"
          : result.water === "swells"
            ? "swells"
            : "no-change";
    }
  }
  if (setup.liquid === "alkaline" && parts.some(({ ingredient, pct }) => ingredient.id === "dopamine" && pct >= 0.1)) notes.push(tr(locale, "bench.model.material.dopamineDarkens"));
  const timeSeconds =
    verdict === "swells"
      ? (600 * setup.thicknessMm ** 2) /
        2 ** ((setup.tempC - 20) / 10) /
        (setup.stirred ? 2 : 1)
      : verdict === "dissolves"
        ? Math.max(
            1,
            (tRef * (setup.thicknessMm / 0.1) ** 2) /
              2 ** ((setup.tempC - 20) / 10) /
              (setup.stirred ? 2 : 1),
          )
        : null;
  const leftBehind = verdict === "dissolves"
    ? parts
        .filter(
          ({ ingredient }) =>
            !eaten.some((part) => part.ingredient.id === ingredient.id) && (
            ingredient.category === "element" ||
            ingredient.category === "filler" ||
            ingredient.id === "caco3"),
        )
        .map(({ ingredient }) => ingredientName(ingredient, locale))
    : [];
  if (leftBehind.length) notes.push(tr(locale, "bench.model.material.leftBehind", { ingredients: leftBehind.join(", ") }));
  // C11-11: the run says PVA is dissolved hot, and this test lets its dry film dissolve cold. Both hold for the grade
  // the library has; the page says which that is.
  if (verdict === "dissolves" && parts.some(({ ingredient }) => ingredient.id === "pva") && !active.has("borax-pva")) notes.push(tr(locale, "bench.model.material.pvaGrade"));
  // C10-18: the two sour and caustic liquids of this test are weak ones. Where they do not dissolve the piece, the page
  // says that a strong one may: nylon dissolves in the app's own formic acid, and wool in strong lye.
  if (verdict !== "dissolves" && (setup.liquid === "acidic" || setup.liquid === "alkaline")) notes.push(tr(locale, setup.liquid === "acidic" ? "bench.model.material.weakAcid" : "bench.model.material.weakLye"));
  const customUnknown = parts.filter(({ ingredient }) => {
    if (!ingredient.id.startsWith(CUSTOM_PREFIX)) return false;
    if (ingredient.dissolvesOnlyBelowPH !== undefined) return false;
    return !(
      active.has("borax-pva") &&
      ingredient.category === "polymer" &&
      ingredient.tags.includes("diol")
    );
  });
  for (const { ingredient } of customUnknown) {
    notes.push(tr(locale, "bench.model.material.unknownHeat", { ingredient: ingredientName(ingredient, locale) }));
  }
  const confidence =
    customUnknown.length > 0 ? result.confidence * 0.8 : result.confidence;
  const timeLabel =
    timeSeconds === null
      ? "—"
      : verdict === "swells"
        ? tr(locale, "bench.model.material.swellsOver", { time: displayTime(timeSeconds, locale) })
        : displayTime(timeSeconds, locale);
  const slow = (timeSeconds ?? 0) > 7 * 24 * 60 * 60;
  const headline =
    slow ? tr(locale, verdict === "swells" ? "bench.model.material.swellsWeeks" : "bench.model.material.dissolvesWeeks")
    : verdict === "dissolves"
      ? tr(locale, "bench.model.material.dissolvesIn", { time: displayTime(timeSeconds ?? 0, locale) })
      : verdict === "swells"
        ? tr(locale, "bench.model.material.swellsAbout", { time: displayTime(timeSeconds ?? 0, locale) })
        : tr(locale, "bench.model.material.noVisibleChange");
  return {
    verdict,
    tone: verdict === "swells" ? "warn" : "good",
    headline,
    notes,
    metrics: [
      { label: tr(locale, "bench.model.material.liquid"), value: liquidLabel },
      { label: tr(locale, "bench.model.material.time"), value: timeLabel },
      { label: tr(locale, "bench.model.material.whatsLeft"), value: leftBehind.join(", ") || "—" },
    ],
    confidence,
    timeSeconds,
    leftBehind,
  };
}

export type StickSurface = "glass" | "steel" | "wood" | "plastic" | "ptfe" | "skin";
export type StickVerdict = "sticks" | "weak" | "no-stick" | "unsafe";

export interface StickSetup {
  surface: StickSurface;
  areaCm2: number;
  pressMinutes: number;
}

export const DEFAULT_STICK: StickSetup = {
  surface: "glass",
  areaCm2: 1,
  pressMinutes: 5,
};

export interface StickReport extends TestReport<StickVerdict> {
  holdsKg: number;
  bondMPa: number;
  cureFrac: number;
  cohesiveFailure: boolean;
}

export const STICK_SURFACE_LABELS: Record<StickSurface, string> = {
  glass: tr("en", "bench.model.material.surface.glass"),
  steel: tr("en", "bench.model.material.surface.steel"),
  wood: tr("en", "bench.model.material.surface.wood"),
  plastic: tr("en", "bench.model.material.surface.plastic"),
  ptfe: tr("en", "bench.model.material.nonStickPTFE"),
  skin: tr("en", "bench.model.material.surface.skin"),
};

export const STICK_SURFACE_LABEL_KEYS: Record<StickSurface, MessageKey> = {
  glass: "bench.model.material.surface.glass",
  steel: "bench.model.material.surface.steel",
  wood: "bench.model.material.surface.wood",
  plastic: "bench.model.material.surface.plastic",
  ptfe: "bench.model.material.nonStickPTFE",
  skin: "bench.model.material.surface.skin",
};

function stickTestCore(
  experiment: Experiment,
  result: RunResult,
  setup: StickSetup,
  locale: Locale,
): StickReport {
  if (result.product === "dangerous") {
    return {
      ...unsafeReport<StickVerdict>(result.confidence, locale),
      holdsKg: 0,
      bondMPa: 0,
      cureFrac: 0,
      cohesiveFailure: false,
    };
  }
  if (setup.surface === "skin" && result.skin >= 2) {
    return {
      ...unsafeReport<StickVerdict>(result.confidence, locale),
      headline: tr(locale, "bench.model.material.notSkinSafe"),
      holdsKg: 0,
      bondMPa: 0,
      cureFrac: 0,
      cohesiveFailure: false,
    };
  }
  const factors: Record<StickSurface, number> = {
    glass: 1,
    steel: 1,
    wood: 0.8,
    plastic: 0.3,
    ptfe: 0.05,
    skin: 0.4,
  };
  const grip = 0.01 * result.tack;
  const adhesive = result.product === "adhesive";
  // A glue is a glue however the piece was made: superglue cast as a sheet bonds like superglue from a pot. It is
  // what makes a pot of the mix an adhesive: see productWhileWet.
  const activeIds = activeEvents(result);
  const gluey = adhesive || activeIds.has("cyanoacrylate") || activeIds.has("catechol-oxidation") || activeIds.has("catechol-iron") ||
    ((activeIds.has("phenol-oxidase") || activeIds.has("hrp-crosslinking")) && experiment.parts.some((part) => part.id === "dopamine" && part.pct > 0));
  // A piece that is dry already and is no glue has nothing left to set on the surface: pressed on, it holds by its tack alone.
  // A gum that was solid from the start is another thing: it is soft enough to flow onto the surface under the thumb,
  // which is what a pressure-sensitive adhesive is (Dahlquist: softer than about 0.3 MPa; from memory). It keeps its bond.
  const dryPiece = result.dried === true && !gluey && !result.nothingToSet;
  const cured = dryPiece
    ? 0
    : gluey
      ? (result.tack / 10) ** 2 * 20
      : ["gel", "film", "solid", "fiber"].includes(result.product) && result.tack >= 3
        ? (result.tack / 10) ** 2 * 2
        : 0;
  // The bond builds as the glue sets: fast at first, ever slower at the end, like the links in the mix (see shareDone).
  // A gum that was solid from the start has nothing to wait for: it grips as well as it ever will at once.
  const cureFrac = result.nothingToSet || dryPiece
    ? 1
    : result.setSeconds > 0
      ? Math.min(1, shareDone(setup.pressMinutes * 60, result.setSeconds) / MOSTLY_DONE)
      : 0;
  const adhesion = Math.max(grip, cured * cureFrac) * factors[setup.surface];
  const cohesion = result.tensileMPa > 0 ? result.tensileMPa : grip;
  const bondMPa = result.product === "solution" || result.product === "nothing" ? 0 : Math.min(adhesion, cohesion);
  const holdsKg = (bondMPa * 1e6 * setup.areaCm2 * 1e-4) / 9.81;
  const cohesiveFailure = adhesion > cohesion;
  const loose = result.product === "solution" || result.product === "nothing" ? looseState(experiment) : null;
  // What is still a liquid, a powder, ice or a gas holds no weight, however tacky: a liquid wets the surface and
  // runs. The grip of a tacky liquid is no bond; its numbers are for the piece once it has set.
  const liquidNoStick = loose !== null;
  const liquidNoStickEarly = liquidNoStick;
  const surface = tr(locale, STICK_SURFACE_LABEL_KEYS[setup.surface]);
  const runsOff = loose === "liquid" && result.tack >= 1
    ? tr(locale, "bench.model.material.stillLiquid", { surface })
    : tr(locale, loose === null || loose === "liquid" ? "bench.model.material.runsOff" : `bench.model.material.runsOff.${loose}`);
  const verdict: StickVerdict = liquidNoStick
    ? "no-stick"
    : holdsKg >= 0.1
      ? "sticks"
      : "weak";
  const notes = [
    cohesiveFailure
      ? tr(locale, "bench.model.material.tears")
      : tr(locale, "bench.model.material.peels"),
  ];
  if (result.setSeconds > 0 && cureFrac < 1) {
    notes.push(
      tr(locale, "bench.model.material.pressSet", { time: fmtTime(result.setSeconds, locale) }),
    );
  }
  if (dryPiece && !liquidNoStickEarly) notes.push(tr(locale, "bench.model.material.dryPiecePressed"));
  if (setup.surface === "ptfe") {
    notes.push(tr(locale, "bench.model.material.nonStickCoatings"));
  }
  if (setup.surface === "skin") {
    notes.push(
      tr(locale, "bench.model.material.skinCaution"),
    );
  }
  // A liquid that goes on to set keeps the note that says how long to press it.
  if (liquidNoStick) notes.splice(0, 1);
  return {
    verdict,
    tone: verdict === "sticks" ? "good" : "warn",
    headline: liquidNoStick
      ? runsOff
      : verdict === "sticks"
        ? tr(locale, "bench.model.material.holdsOn", { weight: displayNumber(holdsKg, 3, locale), surface })
        : tr(locale, "bench.model.material.holdsOnly", { weight: displayNumber(holdsKg, 3, locale), surface }),
    notes,
    metrics: [
      { label: tr(locale, "bench.model.material.holds"), value: `${displayNumber(holdsKg, 3, locale)} kg` },
      { label: tr(locale, "bench.model.material.bondStrength"), value: `${displayNumber(bondMPa, 3, locale)} MPa` },
      { label: tr(locale, "bench.model.material.set"), value: result.nothingToSet ? tr(locale, "bench.model.nothingToSet.short") : `${Math.round(cureFrac * 100)}%` },
      {
        label: tr(locale, "bench.model.material.howFails"),
        value: liquidNoStick ? "—" : cohesiveFailure ? tr(locale, "bench.model.material.tearsInside") : tr(locale, "bench.model.material.peelsCleanly"),
      },
    ],
    confidence: result.confidence,
    holdsKg,
    bondMPa,
    cureFrac,
    cohesiveFailure,
  };
}

export type DropFloor = "hard" | "soft";
export const DROP_FLOOR_LABEL_KEYS: Record<DropFloor, MessageKey> = {
  hard: "bench.test.hard",
  soft: "bench.test.soft",
};
export type DropVerdict =
  | "survives"
  | "cracks"
  | "breaks"
  | "splats"
  | "splashes"
  | "scatters"
  | "unsafe";

export interface DropSetup {
  heightM: number;
  diameterMm: number;
  floor: DropFloor;
}

export const DEFAULT_DROP: DropSetup = {
  heightM: 1,
  diameterMm: 30,
  floor: "hard",
};

export interface DropReport extends TestReport<DropVerdict> {
  bounceM: number | null;
  impactSpeedMs: number;
  energyJ: number;
  massKg: number;
}

function dropTestCore(
  experiment: Experiment,
  result: RunResult,
  setup: DropSetup,
  locale: Locale,
): DropReport {
  if (result.product === "dangerous") {
    return {
      ...unsafeReport<DropVerdict>(result.confidence, locale),
      bounceM: null,
      impactSpeedMs: 0,
      energyJ: 0,
      massKg: 0,
    };
  }
  const g = 9.81;
  const fluid = fluidFromMix(experiment, result, locale);
  const densityKgM3 = fluid.densityKgM3;
  const impactSpeedMs = Math.sqrt(2 * g * setup.heightM);
  const massKg =
    densityKgM3 *
    ((4 / 3) * Math.PI * (setup.diameterMm / 2000) ** 3);
  const energyJ = massKg * g * setup.heightM;
  const hit = densityKgM3 * g * setup.heightM * (setup.floor === "soft" ? 0.4 : 1);
  const tough = result.toughnessMJm3 * 1e6;
  // C10-4: a piece bounces like rubber as far as rubber carries it (RunResult.rubberShare), with no step at 200 % stretch.
  const rubber = result.rubberShare ?? 0;
  const stiff = result.product === "gel" ? 0.3 : 0.2;
  const elasticity = stiff + (0.7 - stiff) * rubber;
  const effectiveElasticity = setup.floor === "soft" ? elasticity * 0.5 : elasticity;
  const bounceM = setup.heightM * effectiveElasticity ** 2;
  let verdict: DropVerdict;
  let headline: string;
  if (result.product === "solution" || result.product === "nothing") {
    const state = looseState(experiment);
    // One thickness for the drop and the shot: what is too thick to fire through a nozzle does not splash either.
    const thick = state === "liquid" && (fluid.viscosityPas ?? 0) >= SPLATS_FROM_PAS;
    verdict = state === "powder" || state === "gas" ? "scatters" : state === "frozen" ? "breaks" : thick ? "splats" : "splashes";
    headline = tr(locale, thick ? "bench.model.material.splats" : state === "liquid" ? "bench.model.material.splashes" : `bench.model.material.splashes.${state}`);
  } else if (result.product === "clumps") {
    verdict = "scatters";
    headline = tr(locale, "bench.model.material.clumpsScatter");
  } else if (result.product === "slime") {
    verdict = "splats";
    headline = tr(locale, "bench.model.material.splats");
  } else if (tough <= 0 || hit > tough) {
    verdict = "breaks";
    headline =
      result.product === "gel"
        ? tr(locale, "bench.model.material.shatters")
        : tr(locale, "bench.model.material.breaksImpact");
  } else if (hit > 0.5 * tough) {
    verdict = "cracks";
    headline = tr(locale, "bench.model.material.cracksImpact");
  } else {
    verdict = "survives";
    headline =
      bounceM > 0.01
        ? tr(locale, "bench.model.material.bounces", { height: displayNumber(bounceM, 3, locale) })
        : tr(locale, "bench.model.material.survives");
  }
  const tone: TestTone =
    verdict === "survives"
      ? "good"
      : verdict === "breaks" || verdict === "scatters"
        ? "bad"
        : "warn";
  return {
    verdict,
    tone,
    headline,
    notes: [tr(locale, "bench.model.material.airDrag")],
    metrics: [
      { label: tr(locale, "bench.model.material.impactSpeed"), value: `${displayNumber(impactSpeedMs, 3, locale)} m/s` },
      { label: tr(locale, "bench.model.material.impactEnergy"), value: `${displayNumber(energyJ, 3, locale)} J` },
      {
        label: tr(locale, "bench.model.material.bounceHeight"),
        value: verdict === "survives" ? `${displayNumber(bounceM, 3, locale)} m` : "—",
      },
      { label: tr(locale, "bench.model.material.weight"), value: `${displayNumber(massKg * 1000, 3, locale)} g` },
    ],
    confidence: result.confidence,
    bounceM: verdict === "survives" ? bounceM : null,
    impactSpeedMs,
    energyJ,
    massKg,
  };
}

export function stretchTest(
  experiment: Experiment,
  result: RunResult,
  setup: StretchSetup,
  locale: Locale = DEFAULT_LOCALE,
): StretchReport {
  return stretchTestCore(experiment, result, setup, locale);
}

export function heatTest(
  experiment: Experiment,
  result: RunResult,
  setup: HeatSetup,
  locale: Locale = DEFAULT_LOCALE,
): HeatReport {
  return heatTestCore(experiment, result, setup, locale);
}

export function dissolveTest(
  experiment: Experiment,
  result: RunResult,
  setup: DissolveSetup,
  locale: Locale = DEFAULT_LOCALE,
): DissolveReport {
  // Where no piece was made the test is on the loose mix: a powder or a liquid, with its own answer about water.
  return dissolveTestCore(experiment, result.water === "none" && result.looseWater ? { ...result, water: result.looseWater } : result, setup, locale);
}

export function stickTest(
  experiment: Experiment,
  result: RunResult,
  setup: StickSetup,
  locale: Locale = DEFAULT_LOCALE,
): StickReport {
  return stickTestCore(experiment, result, setup, locale);
}

export function dropTest(
  experiment: Experiment,
  result: RunResult,
  setup: DropSetup,
  locale: Locale = DEFAULT_LOCALE,
): DropReport {
  return dropTestCore(experiment, result, setup, locale);
}
