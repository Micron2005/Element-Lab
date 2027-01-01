import { CUSTOM_PREFIX } from "../bench/custom";
import { elementSymbolOf, WATER_REACTIVE_METAL_IDS } from "../bench/elementIngredients";
import { effectivePH } from "../bench/conditions";
import { benchById, localizeBenchIngredient } from "../bench/library";
import { swappingMetals } from "../bench/heat";
import { fizzBySalt, gassingMetals, vulcanizes } from "../bench/reactions";
import { simulate } from "../bench/simulate";
import { clashes } from "../bench/violent";
import type { Experiment, ReactionEvent, RunResult } from "../bench/types";
import type { Locale } from "../i18n";
import { LESSONS_ES, LOOKS_ES, PRODUCT_LESSONS_ES, PRODUCT_LOOKS_ES } from "../i18n/data/es/inside";
import { atomicNumber, elementLook, elementStructure } from "./elements";
import {
  LESSON_CHANGES, LESSONS_EN, LOOKS_EN, PRODUCT_LESSONS_EN, PRODUCT_LOOKS_EN,
  type LessonId, type Leveled,
} from "./lessons";
import { elementsIn, productStructure, structureFor, type ProductStructureId, type Structure } from "./structures";

const FILLERS = ["graphene", "cnt", "silica", "cnf", "graphene-oxide", "gold-np", "silver-np"];

export interface InsideReaction {
  lessonId: LessonId;
  name: string;
  partial: boolean;
  reasons: string[];
  what: Leveled;
  why: Leveled;
}

export interface InsideItem {
  key: string;
  name: string;
  look: string;
  isNew: boolean;
  structure: Structure;
}

export interface InsideView {
  title: string;
  dangerous: boolean;
  happened: InsideReaction[];
  /** Reactions the ingredients could have had, with why they did not happen. */
  blocked: { name: string; reasons: string[] }[];
  /** What the result means when no reaction happened. */
  fallback: Leveled;
  items: InsideItem[];
  /** Symbols found in the drawings, lightest first. */
  elements: string[];
  /** The user's own ingredients. The app cannot know what is inside them. */
  unknown: string[];
}

export interface Snapshot {
  label: string;
  tensileMPa: number;
}

export interface Prediction {
  lessonId: LessonId;
  text: string;
  before: Snapshot;
  after: Snapshot;
  /** The kind of material changes, not just how strong it is. */
  different: boolean;
  /** Reactions that still happen after the change. */
  still: string[];
  /** Why the reaction stopped, when the model gives a reason. */
  reasons: string[];
  experiment: Experiment;
}

function presentIds(experiment: Experiment): string[] {
  const ids = experiment.parts.filter(({ id, pct }) => pct > 0 && benchById[id]).map(({ id }) => id);
  const { forming, bathId } = experiment.conditions;
  if (forming === "extrude-bath" && bathId && benchById[bathId]) ids.push(bathId);
  return [...new Set(ids)];
}

function lessonIdsFor(event: ReactionEvent, present: string[], experiment: Experiment): LessonId[] {
  if (event.id === "latex-cure") {
    // Sulfur in the mix does nothing until it is hot for long enough.
    const cooked = vulcanizes({ experiment, present: new Set(present) });
    return [cooked ? "latex-vulcanized" : "latex-cure"];
  }
  if (event.id === "bicarbonate-bubbles") return [fizzBySalt(new Set(present)) ? "salt-fizz" : present.includes("sodium-bicarbonate") ? "bicarbonate-bubbles" : "chalk-acid"];
  if (event.id === "filler-reinforcement") {
    const metals = gassingMetals({ experiment, present: new Set(present), effectivePH: effectivePH(experiment), waterPct: experiment.parts.reduce((sum, { id, pct }) => sum + (id === "water" || id === "acetic-acid" ? pct : 0), 0) });
    const ironInAcid = metals.includes("iron-powder");
    const filled = FILLERS.some((id) => present.includes(id)) &&
      present.some((id) => ["protein", "polymer"].includes(benchById[id].category));
    return [...(ironInAcid ? ["iron-acid" as const] : metals.length ? ["metal-gas" as const] : swappingMetals(experiment).metals.length ? ["metal-swap" as const] : []), ...(filled ? ["filler-reinforcement" as const] : [])];
  }
  return Object.hasOwn(LESSONS_EN, event.id) ? [event.id as LessonId] : [];
}

function productsOf(lessonId: LessonId, present: string[]): ProductStructureId[] {
  switch (lessonId) {
    case "alginate-calcium": return ["calcium-link"];
    case "alginate-fe-zn": return [
      ...(present.includes("fecl3") ? ["iron-link" as const] : []),
      ...(present.includes("zncl2") ? ["zinc-link" as const] : []),
      ...(present.includes("cuso4") ? ["copper-link" as const] : []),
    ];
    case "borax-pva": return ["borate-link"];
    case "transglutaminase": return ["isopeptide"];
    case "phenol-oxidase":
    case "catechol-oxidation": return ["quinone"];
    // Dopamine has no tyrosine: it becomes a quinone instead.
    case "hrp-crosslinking": return present.some((id) => ["silk-fibroin", "gelatin", "mfp5"].includes(id)) ? ["dityrosine"] : ["quinone"];
    case "catechol-iron": return ["iron-catechol"];
    case "glutaraldehyde-amine": return ["imine-bridge"];
    case "cyanoacrylate": return ["cyanoacrylate-chain"];
    case "pu-moisture-cure": return ["urea-link", "carbon-dioxide"];
    case "latex-vulcanized": return ["sulfur-bridge"];
    case "sodium-water":
    case "metal-gas":
    case "iron-acid": return ["hydrogen"];
    case "chalk-acid":
    case "salt-fizz":
    case "bicarbonate-bubbles": return ["carbon-dioxide"];
    default: return [];
  }
}

/** Violent reactions first, then the ones that went furthest. */
function ranked(events: ReactionEvent[]): ReactionEvent[] {
  const rank = (event: ReactionEvent) => (event.id === "sodium-water" || event.id === "violent-mix" ? 2 : event.activity);
  return [...events].sort((a, b) => rank(b) - rank(a));
}

export function insideFor(experiment: Experiment, result: RunResult, locale: Locale): InsideView {
  const es = locale === "es";
  const lessons = es ? LESSONS_ES : LESSONS_EN;
  const looks = es ? LOOKS_ES : LOOKS_EN;
  const productLooks = es ? PRODUCT_LOOKS_ES : PRODUCT_LOOKS_EN;
  const present = presentIds(experiment);
  const happened = ranked(result.events.filter(({ status }) => status !== "blocked")).flatMap((event) =>
    lessonIdsFor(event, present, experiment).map((lessonId): InsideReaction => ({
      lessonId,
      name: event.name,
      partial: event.status === "partial",
      reasons: event.reasons,
      what: lessons[lessonId].what,
      why: lessons[lessonId].why,
    })),
  );

  const made = [...new Set(happened.flatMap(({ lessonId }) => productsOf(lessonId, present)))];
  const items: InsideItem[] = made.map((id) => ({
    key: `new:${id}`, isNew: true, structure: productStructure(id), ...productLooks[id],
  }));
  for (const id of present) {
    const symbol = elementSymbolOf(id);
    const structure = symbol ? elementStructure(symbol) : structureFor(id);
    if (!structure) continue;
    const ingredient = localizeBenchIngredient(benchById[id], locale);
    items.push({
      key: id,
      name: ingredient.name,
      look: symbol ? elementLook(symbol, locale) : looks[id] ?? ingredient.bonding,
      isNew: false,
      structure,
    });
  }

  return {
    title: result.productLabel,
    dangerous: result.product === "dangerous",
    happened,
    blocked: result.events
      .filter(({ status }) => status === "blocked")
      .map(({ name, reasons }) => ({ name, reasons })),
    // A frozen mix is "nothing" as a product, but the reason is the ice, not a lack of long chains.
    fallback: (es ? PRODUCT_LESSONS_ES : PRODUCT_LESSONS_EN)[result.frozen ? "frozen" : result.product],
    items,
    elements: [...new Set(items.flatMap(({ structure }) => elementsIn(structure).map(({ el }) => el)))]
      .sort((a, b) => (atomicNumber(a) ?? 0) - (atomicNumber(b) ?? 0)),
    unknown: present.filter((id) => id.startsWith(CUSTOM_PREFIX)).map((id) => benchById[id].name),
  };
}

/** The mix with a lesson's one change made, or undefined when the change does not apply to it. */
export function changedExperiment(experiment: Experiment, lessonId: LessonId): Experiment | undefined {
  const change = LESSON_CHANGES[lessonId];
  const conditions = { ...experiment.conditions, ...change.conditions };
  let parts = experiment.parts.filter(({ pct }) => pct > 0).map((part) => ({ ...part }));

  if (change.swapFor) {
    const salt = change.swapFor;
    parts = parts.map((part) => (WATER_REACTIVE_METAL_IDS.includes(part.id) ? { ...part, id: salt } : part));
  }
  if (change.remove) {
    const gone = parts.filter(({ id }) => change.remove?.includes(id)).reduce((sum, { pct }) => sum + pct, 0);
    parts = parts.filter(({ id }) => !change.remove?.includes(id));
    // Water takes the place of what was removed, so the other amounts stay the same.
    const filler = parts.find(({ id }) => id === "water") ??
      (change.remove.includes("water") ? undefined : parts.find(({ id }) => benchById[id]?.category === "solvent"));
    if (filler) filler.pct += gone;
    if (conditions.bathId && change.remove.includes(conditions.bathId)) conditions.bathId = "water";
  }
  if (lessonId === "violent-mix") {
    // Every pair needs one of its two gone. The one that takes part in the most goes first.
    for (let list = clashes({ ...experiment, parts, conditions }); list.length; list = clashes({ ...experiment, parts, conditions })) {
      const times = new Map<string, number>();
      for (const { a, b } of list) for (const id of [a, b]) if (parts.some((part) => part.id === id)) times.set(id, (times.get(id) ?? 0) + 1);
      const worst = [...times].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (!worst) return undefined;
      parts = parts.filter(({ id }) => id !== worst);
    }
  }
  if (!parts.length) return undefined;
  const next = { parts, conditions };
  const same = JSON.stringify(next.parts) === JSON.stringify(experiment.parts) &&
    Object.entries(conditions).every(([key, value]) => experiment.conditions[key as keyof typeof conditions] === value);
  return same ? undefined : next;
}

/** One change to try, with the answer worked out by the same model that ran the mix. */
export function predictChange(
  experiment: Experiment,
  result: RunResult,
  view: InsideView,
  locale: Locale,
): Prediction | undefined {
  for (const { lessonId } of view.happened) {
    const next = changedExperiment(experiment, lessonId);
    if (!next) continue;
    const after = simulate(next, locale);
    const eventId = lessonId === "latex-vulcanized" ? "latex-cure" : lessonId === "iron-acid" || lessonId === "metal-gas" || lessonId === "metal-swap" ? "filler-reinforcement" : lessonId === "chalk-acid" || lessonId === "salt-fizz" ? "bicarbonate-bubbles" : lessonId;
    const stopped = after.events.find(({ id, status }) => id === eventId && status === "blocked");
    return {
      lessonId,
      text: (locale === "es" ? LESSONS_ES : LESSONS_EN)[lessonId].change,
      before: { label: result.productLabel, tensileMPa: result.tensileMPa },
      after: { label: after.productLabel, tensileMPa: after.tensileMPa },
      different: after.product !== result.product,
      still: after.events.filter(({ status }) => status !== "blocked").map(({ name }) => name),
      reasons: stopped?.reasons ?? [],
      experiment: next,
    };
  }
  return undefined;
}
