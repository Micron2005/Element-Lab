import { byId, CureMechanism, Hazard, Ingredient, INGREDIENTS, localizeIngredient } from "./ingredients";
import { DEFAULT_LOCALE, tr, type Locale, type MessageKey } from "./i18n";
import { SETS_FROM } from "./bench/amounts";
import { DEFAULT_CONDITIONS, LAB_TIMES, labMinutes, type LabMinutes } from "./bench/conditions";
import { BENCH_REACTION_STATUS_LABEL_KEYS } from "./bench/displayLabels";
import { eventParticipantIds } from "./bench/participants";
import type { Conditions, Experiment, Product, RunResult } from "./bench/types";
import { holdsAfter, isNotSolid, simulate } from "./bench/simulate";
import { fmtTime } from "./bench/time";
import { catecholPHSlowdown } from "./bench/reactions";
import { shareUrl } from "./share";

export interface Part {
  id: string;
  pct: number;
}

export interface Check {
  level: "good" | "warn" | "bad";
  text: string;
}

/**
 * What this page shows for a mix. Every number and verdict in it is the Bench's answer for the same mix
 * at `LAB_CONDITIONS`: this page keeps no second model. Only the tips in `checks` and `environment` are its own,
 * and each of them is chosen from the same run.
 */
export interface FormulaResult {
  /** What the Bench makes of it. */
  product: Product;
  productLabel: string;
  summary: string;
  /** False where there is no piece to pull on. Strength, stretch, stickiness and toughness are then not shown. */
  solid: boolean;
  solidsPct: number;
  tensileMPa: number;
  elongationPct: number;
  tack: number;
  toughnessMJm3: number;
  cure: CureMechanism[];
  /** The Bench's set time: when the piece is what this way of making it gives (dry, for a strand that dries). */
  cureSeconds: number;
  /** Set where the strand holds its shape before it has dried: the seconds until it holds. */
  holdsSeconds?: number;
  /** Set on a piece that was solid from the start (a gum): nothing in it sets, so `cureSeconds` is 0. */
  nothingToSet?: true;
  wetToxicity: Hazard;
  curedToxicity: Hazard;
  skin: Hazard;
  edible: boolean;
  /** The Bench's "not known": every ingredient is edible, but one with no published limit is a main part of the mix. */
  edibleUnknown?: true;
  /** "none" where the Bench made no piece: no useful solid, or a frozen mix. */
  water: RunResult["water"];
  dissolveTime: string;
  biodegradable: boolean;
  costPerKg: number;
  /** What the cost is for: a kilogram of the dried or cured piece, or of the mix as weighed. */
  costBasis: "piece" | "mix";
  /** A rough figure reckoned from the ingredients' own densities: the Bench's model gives none. */
  densityCured: number;
  /** How long the strand was left, in minutes: the numbers are for the strand at that time. */
  waitMinutes: LabMinutes;
  environment: string[];
  checks: Check[];
  /** How far the Bench trusts this run, 0.2 to 1, and what it found in the mix that it has no rule for. Shown as the Bench shows them. */
  confidence: number;
  notModelled: string[];
}

export const HAZARD_LABEL_KEYS: Record<Hazard, MessageKey> = {
  0: "formula.hazard.safe",
  1: "formula.hazard.mild",
  2: "formula.hazard.harmful",
  3: "formula.hazard.toxic",
};
const CURE_KEYS: Record<CureMechanism, Parameters<typeof tr>[1]> = {
  evaporation: "formula.cure.evaporation",
  "ionic-bath": "formula.cure.ionicBath",
  moisture: "formula.cure.moisture",
  anionic: "formula.cure.anionic",
  shear: "formula.cure.shear",
  cooling: "formula.cure.cooling",
  covalent: "formula.cure.covalent",
  none: "formula.cure.none",
};
export const WATER_LABEL_KEYS: Record<Exclude<FormulaResult["water"], "none">, MessageKey> = {
  dissolves: "formula.water.dissolves",
  swells: "formula.water.swells",
  resists: "formula.water.resists",
};

export const hazardWord = (h: Hazard, locale: Locale = DEFAULT_LOCALE) =>
  tr(locale, HAZARD_LABEL_KEYS[h]);
export const cureLabel = (cure: CureMechanism, locale: Locale = DEFAULT_LOCALE) =>
  tr(locale, CURE_KEYS[cure]);
export const waterLabel = (water: FormulaResult["water"], locale: Locale = DEFAULT_LOCALE) =>
  // No piece, no answer: the reason stands beside it (the result's dissolveTime).
  water === "none" ? "—" : tr(locale, WATER_LABEL_KEYS[water]);

function normalize(parts: Part[]) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.pct), 0) || 1;
  return parts
    .filter((p) => byId[p.id] && p.pct > 0)
    .map((p) => ({ ing: byId[p.id] as Ingredient, w: p.pct / total }));
}

/**
 * The conditions this page stands for: a thin strand pushed out of a nozzle into room air
 * (25 °C, half-damp air) and left for an hour, which is long enough for it to dry right through.
 * On the Bench that is "Extrude into air" with everything else as the Bench starts.
 * The one thing the person chooses here is how long the strand is left: `LAB_TIMES`, the hour unless they say otherwise.
 */
export const LAB_CONDITIONS: Conditions = { ...DEFAULT_CONDITIONS, forming: "extrude-air" };
export { LAB_TIMES, labMinutes, type LabMinutes };

/** This page's conditions with the strand left that long. */
export const labConditions = (minutes: number = LAB_TIMES[0]): Conditions => ({ ...LAB_CONDITIONS, cureMinutes: labMinutes(minutes) });

/** The mix as the Bench takes it at this page's conditions. */
export function labExperiment(parts: Part[], minutes: number = LAB_TIMES[0]): Experiment {
  return {
    parts: parts.filter((part) => byId[part.id] && part.pct > 0).map(({ id, pct }) => ({ id, pct })),
    conditions: labConditions(minutes),
  };
}

/** The Bench's answer for this mix at this page's conditions. Everything this page shows comes from it. */
export function labRun(parts: Part[], locale: Locale = DEFAULT_LOCALE, minutes: number = LAB_TIMES[0]): RunResult {
  return simulate(labExperiment(parts, minutes), locale);
}

/**
 * Where "Test this mix on the Bench" leads: the Bench page with this mix and this page's conditions, the waiting
 * time chosen here among them, so the first run there gives the numbers shown here. Null where the mix is too long for a link.
 */
export function labBenchLink(parts: Part[], minutes: number = LAB_TIMES[0]): string | null {
  const experiment = labExperiment(parts, minutes);
  return experiment.parts.length ? shareUrl("", "/bench", { v: 1, kind: "bench", experiment }) : null;
}

/** "1 hour", "1 day", "4 days": the waiting time in words, as the control and the sentence under it give it. */
export const labTimeLabel = (minutes: number, locale: Locale = DEFAULT_LOCALE): string =>
  tr(locale, `lab.ui.wait.${labMinutes(minutes)}`);

/** The sentence that says which conditions the numbers hold for. The page, the report and the assistant all use this one. */
export const labConditionsLine = (minutes: number, locale: Locale = DEFAULT_LOCALE): string =>
  tr(locale, "lab.ui.conditions", {
    degrees: LAB_CONDITIONS.tempC,
    time: labTimeLabel(minutes, locale),
  });

/** How it sets, read from what happened in the run. */
const CURE_OF_REACTION: Record<string, CureMechanism> = {
  "alginate-calcium": "ionic-bath",
  "alginate-fe-zn": "ionic-bath",
  "catechol-iron": "ionic-bath",
  "pu-moisture-cure": "moisture",
  cyanoacrylate: "anionic",
  "silk-beta-sheet": "shear",
  "gelatin-thermogel": "cooling",
  "borax-pva": "covalent",
  transglutaminase: "covalent",
  "phenol-oxidase": "covalent",
  "hrp-crosslinking": "covalent",
  "catechol-oxidation": "covalent",
  "genipin-amine": "covalent",
  "glutaraldehyde-amine": "covalent",
};

/** One line for a reaction of the run that did not go, or only partly, in the Bench's own words. */
export function reactionLine(event: RunResult["events"][number], locale: Locale = DEFAULT_LOCALE): string {
  return tr(locale, "formula.check.reaction", {
    reaction: event.name,
    status: tr(locale, BENCH_REACTION_STATUS_LABEL_KEYS[event.status]),
    reason: event.reasons.join("; "),
  });
}

const partners = new Map<string, string[]>();
/**
 * What this ingredient reacts with on the Bench, among the Lab's ingredients. It is found by asking the Bench
 * pair by pair, so this page keeps no list of its own that could say something else.
 */
export function reactsWith(id: string): string[] {
  let found = partners.get(id);
  if (!found) {
    found = INGREDIENTS.filter((other) => other.id !== id && other.role !== "solvent").filter((other) => {
      const pair = labExperiment([{ id, pct: 1 }, { id: other.id, pct: 10 }, { id: "water", pct: 89 }]);
      return simulate(pair).events.some((event) => {
        const taking = eventParticipantIds(event.id, pair);
        return taking.has(id) && taking.has(other.id);
      });
    }).map((other) => other.id);
    partners.set(id, found);
  }
  return found;
}

export function analyze(parts: Part[], locale: Locale = DEFAULT_LOCALE, minutes: number = LAB_TIMES[0]): FormulaResult {
  const items = normalize(parts);
  const experiment = labExperiment(parts, minutes);
  const run = simulate(experiment, locale);
  const solid = !isNotSolid(run.product);
  const unsafe = run.product === "dangerous";

  // The Bench's warnings and red lines, word for word.
  const checks: Check[] = run.warnings.map(({ level, text }) => ({ level, text }));
  // Reactions that were stopped, or went only part of the way, with the Bench's reason.
  for (const event of run.events) {
    // How far the slowest unfinished reaction has come is told in a line of the run already: it is not said twice.
    const reasons = event.id === run.waitingFor ? event.reasons.slice(1) : event.reasons;
    if (event.status !== "happened" && reasons.length) checks.push({ level: "warn", text: reactionLine({ ...event, reasons }, locale) });
  }

  // Tips of this page. Each is chosen from the run, so none can say anything else than the run does.
  const reacting = new Set(run.events.flatMap((event) => [...eventParticipantIds(event.id, experiment)]));
  for (const { ing } of items) {
    if (ing.role !== "crosslinker" || reacting.has(ing.id) || unsafe) continue;
    const worksOn = reactsWith(ing.id).map((id) => localizeIngredient(byId[id], locale).name).join(", ");
    checks.push({
      level: "warn",
      text: tr(locale, worksOn ? "formula.check.crosslinkNoMatch" : "formula.check.crosslinkIdle", { name: localizeIngredient(ing, locale).name, worksOn }),
    });
  }
  if (solid && run.tack < 4) {
    // A mix that already has the adhesive in it is not told to add it: it is told why it is not working.
    const hasDopamine = items.some((i) => i.ing.id === "dopamine");
    const catechol = run.events.find((event) => event.id === "catechol-oxidation");
    const key = !hasDopamine ? "formula.check.lowTack"
      // Air makes it sticky at any pH, only ever more slowly in a sourer mix (see catecholPHSlowdown).
      : catechol && (catechol.status === "blocked" || (catechol.progress ?? 1) < 1) && catecholPHSlowdown(run.effectivePH) >= 1.5 ? "formula.check.lowTackNeedsPH"
      : catechol?.progress !== undefined && catechol.progress < 1 ? "formula.check.lowTackOnWay"
      : "formula.check.lowTackHas";
    checks.push({ level: "warn", text: tr(locale, key) });
  }
  // The tip is about a strand that is still a liquid when it lands: that goes by when it first holds its shape.
  if (solid && holdsAfter(run) > 30) checks.push({ level: "warn", text: tr(locale, "formula.check.slowCure", { time: fmtTime(holdsAfter(run), locale) }) });
  // A tip like the others. The red lines on this page are the Bench's and no more.
  if (run.skin >= 3) checks.push({ level: "warn", text: tr(locale, "formula.check.skin") });
  // What borax is and how to handle it is said by the Bench's own line (bench.model.warning.borax…), so both pages say the same.
  if (solid && run.water === "dissolves") {
    // Where something in it did link, a crosslinker is there already: borax lets go in plenty of water, and others did not form here.
    const linked = run.events.some((event) => event.activity >= SETS_FROM && CURE_OF_REACTION[event.id] === "covalent");
    checks.push({ level: "warn", text: tr(locale, linked ? "formula.check.waterDissolvesLinked" : "formula.check.waterDissolves") });
  }

  const cure: CureMechanism[] = [];
  if (!unsafe && run.product !== "nothing") {
    for (const event of run.events) {
      const how = CURE_OF_REACTION[event.id];
      if (how && event.activity >= SETS_FROM && !cure.includes(how)) cure.push(how);
    }
    // What the Bench reckons dry has set, at least in part, by losing its liquid.
    if (run.dried && (run.solidsPct ?? 100) < 100) cure.push("evaporation");
  }

  const environment: string[] = [];
  if (!unsafe) {
    if (cure.includes("moisture")) environment.push(tr(locale, "formula.environment.moisture"));
    if (cure.includes("anionic")) environment.push(tr(locale, "formula.environment.anionic"));
    if (cure.includes("evaporation")) environment.push(tr(locale, "formula.environment.evaporation"));
    if (cure.includes("ionic-bath")) environment.push(tr(locale, "formula.environment.ionicBath"));
    if (cure.includes("shear")) environment.push(tr(locale, "formula.environment.shear"));
    if (cure.includes("cooling")) environment.push(tr(locale, "formula.environment.cooling"));
    if (items.length) environment.push(tr(locale, "formula.environment.vacuum"));
    if (run.wetToxicity >= 2 && items.some((i) => i.ing.role === "solvent" && i.ing.toxicity >= 2)) environment.push(tr(locale, "formula.environment.toxicSolvent"));
  }

  // The Bench's model gives no density, so this one is a rough figure from the ingredients, and the report says so.
  // It is that of what is left once the liquid has gone, or of the whole mix where the run says the piece still holds its liquid.
  // The volumes of the parts are added up, as for parts that mix without shrinking or swelling: mass over the sum of mass / density.
  const dryParts = items.filter((i) => i.ing.role !== "solvent");
  const left = run.dried && dryParts.length ? dryParts : items;
  const leftW = left.reduce((s, i) => s + i.w, 0);
  const leftVolume = left.reduce((s, i) => s + i.w / Math.max(i.ing.density, 0.01), 0);
  const densityCured = leftW > 0 && leftVolume > 0 ? leftW / leftVolume : 1;

  return {
    product: run.product,
    productLabel: run.productLabel,
    summary: run.summary,
    solid,
    solidsPct: run.solidsPct ?? 0,
    tensileMPa: run.tensileMPa,
    elongationPct: run.elongationPct,
    tack: run.tack,
    toughnessMJm3: run.toughnessMJm3,
    cure,
    cureSeconds: run.setSeconds,
    ...(run.holdsSeconds !== undefined ? { holdsSeconds: run.holdsSeconds } : {}),
    ...(run.nothingToSet ? { nothingToSet: true as const } : {}),
    wetToxicity: run.wetToxicity,
    curedToxicity: run.curedToxicity,
    skin: run.skin,
    edible: run.edible,
    ...(run.edibleUnknown ? { edibleUnknown: true as const } : {}),
    water: run.water,
    dissolveTime: run.dissolveTime,
    biodegradable: run.biodegradable,
    costPerKg: run.costPerKg,
    costBasis: run.costBasis ?? "mix",
    densityCured,
    waitMinutes: experiment.conditions.cureMinutes as LabMinutes,
    environment,
    checks,
    confidence: run.confidence,
    notModelled: run.notModelled,
  };
}

export { fmtTime };

export const PRESETS = [
  {
    nameKey: "formula.preset.slime",
    name: tr(DEFAULT_LOCALE, "formula.preset.slime"),
    aboutKey: "formula.presetAbout.slime",
    minutes: 60,
    parts: [
      { id: "pva", pct: 8 },
      { id: "borax", pct: 0.5 },
      { id: "water", pct: 91.5 },
    ],
  },
  {
    nameKey: "formula.preset.rubber",
    name: tr(DEFAULT_LOCALE, "formula.preset.rubber"),
    aboutKey: "formula.presetAbout.rubber",
    // The air's moisture needs a day to cure it: after the hour it is still a paste.
    minutes: 1440,
    parts: [
      // Polyisobutylene used to be in here as a tackifier: it does not mix with polyurethane (see mixesWith), so it only made weak spots.
      // Two parts of fibre: with five the strand read 54 MPa, above the 20 to 50 MPa of polyurethane rubber.
      { id: "pu", pct: 98 },
      { id: "cnf", pct: 2 },
    ],
  },
  {
    nameKey: "formula.preset.silkAdhesive",
    name: tr(DEFAULT_LOCALE, "formula.preset.silkAdhesive"),
    aboutKey: "formula.presetAbout.silkAdhesive",
    minutes: 60,
    parts: [
      { id: "spider-silk", pct: 20 },
      { id: "dopamine", pct: 2 },
      { id: "glycerol", pct: 3 },
      { id: "cnf", pct: 1 },
      { id: "water", pct: 74 },
    ],
  },
  {
    nameKey: "formula.preset.budgetSilk",
    name: tr(DEFAULT_LOCALE, "formula.preset.budgetSilk"),
    aboutKey: "formula.presetAbout.budgetSilk",
    // Genipin needs four days on silk, which has few amines for it.
    minutes: 5760,
    parts: [
      // C17: no dopamine here any more. With no base in the mix air turns it sticky only over about a month (see
      // catecholPHSlowdown), so after the four days the example would be a third-finished glue, not the fibre it is named.
      { id: "silk-fibroin", pct: 18 },
      { id: "genipin", pct: 0.5 },
      { id: "glycerol", pct: 3 },
      { id: "water", pct: 78.5 },
    ],
  },
] satisfies {
  name: string;
  nameKey:
    | "formula.preset.silkAdhesive"
    | "formula.preset.budgetSilk"
    | "formula.preset.rubber"
    | "formula.preset.slime";
  /** How long this example's strand is left: the time that suits it. Its name and description are true at that time. */
  minutes: LabMinutes;
  /** What the preset is at this page's conditions and its own waiting time, in a sentence or two. The numbers of the page must bear it out. */
  aboutKey:
    | "formula.presetAbout.silkAdhesive"
    | "formula.presetAbout.budgetSilk"
    | "formula.presetAbout.rubber"
    | "formula.presetAbout.slime";
  parts: Part[];
}[];
