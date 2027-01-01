import { DEFAULT_CONDITIONS, hasWater, MAX_CURE_MINUTES } from "./conditions";
import { canBeBath } from "./bath";
import { DEFAULT_LOCALE, fixed, tr, type Locale, type MessageKey } from "../i18n";
import { benchById, localizeBenchIngredient } from "./library";
import { benchLibrary } from "./library";
import { benchPresets } from "./presets";
import { eventParticipantIds, isNetworkFormer } from "./participants";
import {
  isNotSolid,
  matchingSolventIds,
  requiresSolutionSolvent,
  simulate,
  SOFTENERS,
} from "./simulate";
import { localizeReactionEvent, REACTIONS } from "./reactions";
import { DOPE_RANGE } from "./solvents";
import { BENCH_REACTION_STATUS_LABEL_KEYS } from "./displayLabels";
import type {
  Atmosphere,
  Candidate,
  Conditions,
  Experiment,
  FindOptions,
  Forming,
  Goal,
  Part,
} from "./types";

const TEMPERATURES = [4, 20, 25, 37, 50, 80, 140];
const HUMIDITIES = [10, 40, 70];
const MIX_SPEEDS = [0, 300, 1000];
// C10-9: up to the ten days the Bench can wait. Before, the search stopped at one day, so it could not find anything
// that needs longer (air oxidising a catechol at pH 8, genipin in the cold), the app's own sticky quest answer among them.
const CURE_MINUTES = [5, 60, 240, 1440, 5760, MAX_CURE_MINUTES];
const FORMING_METHODS: Conditions["forming"][] = [
  "beaker",
  "extrude-air",
  "extrude-bath",
  "cast-film",
  "heat-cure",
];
const ATMOSPHERES: Conditions["atmosphere"][] = ["air", "nitrogen", "vacuum"];

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(values: T[], random: () => number): T {
  return values[Math.floor(random() * values.length)];
}

function normalizeParts(parts: Part[]): Part[] {
  if (!parts.length) return [];
  const weights = parts.map((part) => Math.max(0, part.pct));
  const total = weights.reduce((sum, value) => sum + value, 0);
  const safeTotal = total > 0 ? total : parts.length;
  const normalized = parts.map((part, index) => ({
    id: part.id,
    pct: Math.round(((total > 0 ? weights[index] : 1) / safeTotal) * 10000) / 100,
  }));
  const sumBeforeLast = normalized
    .slice(0, -1)
    .reduce((sum, part) => sum + part.pct, 0);
  normalized[normalized.length - 1].pct = Math.round((100 - sumBeforeLast) * 100) / 100;
  return normalized;
}

/** The liquids the search gives a chain former. Collagen needs sour water: the dilute acetic acid, not plain water. */
const searchSolvents = (id: string): string[] => (id === "collagen" ? matchingSolventIds(id, 4).filter((liquid) => liquid !== "water") : matchingSolventIds(id, 6));

/**
 * C11-5: the search makes no dope thicker than its liquid takes. Where a chain former is above its ceiling (see
 * DOPE_RANGE), the surplus becomes more of its liquid: the same mix, thinned until it can be poured.
 */
function withinCeiling(parts: Part[]): Part[] {
  const next = parts.map((part) => ({ ...part }));
  const liquidsOf = (id: string) => next.filter((other) => other.id !== id && searchSolvents(id).includes(other.id));
  const load = () => next.reduce((sum, part) => {
    const liquid = liquidsOf(part.id).reduce((all, other) => all + other.pct, 0);
    return DOPE_RANGE[part.id] && liquid > 0 ? sum + (100 * part.pct) / (part.pct + liquid) / DOPE_RANGE[part.id].ceiling : sum;
  }, 0);
  // The chain formers share what the liquid takes (see dopeLoad in the model): thin them all in step until they fit.
  for (let round = 0; round < 6 && load() > 0.97; round += 1) {
    const keep = 0.95 / load();
    for (const part of next) {
      const liquids = liquidsOf(part.id);
      if (!DOPE_RANGE[part.id] || !liquids.length) continue;
      const main = liquids.reduce((best, other) => (other.pct > best.pct ? other : best), liquids[0]);
      main.pct += part.pct * (1 - keep);
      part.pct *= keep;
    }
  }
  return next;
}

/**
 * C11-7: what a person at the bench would try first. Every chain former the search may use is tried once alone in
 * its liquid, in its usual strength, and once with each other ingredient that makes one of the model's linking
 * reactions possible with it (calcium with alginate, borax with PVA, an enzyme with its protein), in the ways of
 * making that fit the piece asked for. Random draws from sixty ingredients rarely put such a pair in one pot.
 * The same mixes for the same search, every time; they do not count against the budget.
 */
function firstTries(goal: Goal, pool: string[], maxIngredients: number, locked: Partial<Conditions> | undefined): Experiment[] {
  const seeds: Experiment[] = [];
  const stub = (ids: string[]): Experiment => ({ parts: ids.map((id) => ({ id, pct: 100 / ids.length })), conditions: DEFAULT_CONDITIONS });
  // Only reactions that link or set something: a filler strengthens every polymer, and is no pair to try first.
  const possible = (ids: string[]) => new Set(REACTIONS.filter((reaction) => reaction.network > 0 && reaction.needs(stub(ids), new Set(ids))).map((reaction) => reaction.id));
  const ways: Forming[] = goal.product === "film" ? ["cast-film"] : goal.product === "fiber" ? ["extrude-air"] : goal.product === "gel" ? ["beaker"] : ["beaker", "cast-film", "extrude-air"];
  const formings = [...new Set(ways.map((forming) => applyLockedConditions({ ...DEFAULT_CONDITIONS, forming }, locked).forming))].filter((forming) => forming !== "extrude-bath");
  for (const forming of formings) {
    const conditions = applyLockedConditions({ ...DEFAULT_CONDITIONS, forming, cureMinutes: forming === "cast-film" ? 1440 : DEFAULT_CONDITIONS.cureMinutes, bathId: undefined }, locked);
    for (const former of pool.filter(isNetworkFormer)) {
      const needsLiquid = requiresSolutionSolvent(former, forming);
      const liquid = searchSolvents(former).find((id) => pool.includes(id));
      if (needsLiquid && !liquid) continue;
      const base = [former, ...(needsLiquid && liquid ? [liquid] : [])];
      const share = DOPE_RANGE[former] ? (DOPE_RANGE[former].usual[0] + DOPE_RANGE[former].usual[1]) / 2 : 10;
      const mixOf = (partner?: string, amount = 0): Experiment => ({
        parts: normalizeParts(base.length > 1
          ? [{ id: former, pct: share }, ...(partner ? [{ id: partner, pct: amount }] : []), { id: base[1], pct: 100 - share - amount }]
          : [{ id: former, pct: 100 - amount }, ...(partner ? [{ id: partner, pct: amount }] : [])]),
        conditions: { ...conditions },
      });
      if (seeds.length < FIRST_TRIES_MOST) seeds.push(mixOf());
      if (base.length + 1 > maxIngredients) continue;
      const alone = possible(base);
      for (const partner of pool) {
        if (base.includes(partner) || isNetworkFormer(partner) || seeds.length >= FIRST_TRIES_MOST) continue;
        const withoutFormer = possible([partner, ...base.slice(1)]);
        if (![...possible([...base, partner])].some((id) => !alone.has(id) && !withoutFormer.has(id))) continue;
        for (const amount of [0.5, 2]) seeds.push(mixOf(partner, amount));
      }
    }
  }
  // Round 17: a glue asked for. What is sticky by itself is also tried warm and for a day, each in its liquid: mussel protein answers
  // "skin-safe and resists water", and the random search found it only when its draws happened to fall that way.
  if (goal.product === "adhesive" || goal.minTack) {
    for (const seed of seeds.filter(({ parts }) => parts.every(({ id }) => !isNetworkFormer(id) || (benchById[id].tack ?? 0) >= 5) && parts.length <= 2)) {
      for (const change of [{ tempC: 80 }, { cureMinutes: 1440 }, { tempC: 80, cureMinutes: 1440 }]) {
        seeds.push({ parts: seed.parts.map((part) => ({ ...part })), conditions: applyLockedConditions({ ...seed.conditions, ...change }, locked) });
      }
    }
  }
  return seeds;
}

/** How many of the best mixes so far a new start is drawn from. */
const RESTART_FROM_BEST = 12;

/** The most mixes tried first, before the random search. */
const FIRST_TRIES_MOST = 400;

/** The least a fine step must gain to be kept in the last polish: more than the few millionths the price weighs. */
const POLISH_GAIN = 0.002;

function applyLockedConditions(
  conditions: Conditions,
  locked: Partial<Conditions> | undefined,
): Conditions {
  return { ...conditions, ...locked };
}

function randomExperiment(
  pool: string[],
  maxIngredients: number,
  locked: Partial<Conditions> | undefined,
  random: () => number,
): Experiment {
  const maxCount = Math.max(2, Math.min(maxIngredients, pool.length));
  const formers = pool.filter(
    (id) =>
      isNetworkFormer(id) &&
      (!requiresSolutionSolvent(id, "cast-film") ||
        searchSolvents(id).some((solvent) => pool.includes(solvent))),
  );
  const networkFormer = formers.length
    ? pick(formers, random)
    : pool.find(isNetworkFormer) ?? pool[0];
  const matchingSolvents = searchSolvents(networkFormer).filter((id) =>
    pool.includes(id),
  );
  const solventRequired = requiresSolutionSolvent(networkFormer, "cast-film");
  const solventId = solventRequired && matchingSolvents.length
    ? pick(matchingSolvents, random)
    : undefined;
  const fixedIds = new Set([networkFormer, ...(solventId ? [solventId] : [])]);
  const shuffled = pool.filter((id) => !fixedIds.has(id));
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  const desiredCount = Math.max(
    fixedIds.size,
    Math.min(maxCount, fixedIds.size + Math.floor(random() * Math.max(1, maxCount - fixedIds.size + 1))),
  );
  const extraIds = shuffled.slice(0, Math.max(0, desiredCount - fixedIds.size));
  const solventPct = solventId ? 50 + random() * 40 : 0;
  const remainingPct = 100 - solventPct;
  const rawParts = [
    ...(solventId ? [{ id: solventId, pct: solventPct }] : []),
    ...[networkFormer, ...extraIds].map((id) => ({
      id,
      pct: 1 + random() * (id === networkFormer ? 35 : 15),
    })),
  ];
  const fixedSolvent = solventId ? rawParts.shift() : undefined;
  const remainingWeight = rawParts.reduce((sum, part) => sum + part.pct, 0);
  const remainingParts = rawParts.map((part) => ({
    ...part,
    pct: (part.pct / remainingWeight) * remainingPct,
  }));
  const parts = normalizeParts(withinCeiling([
    ...(fixedSolvent ? [fixedSolvent] : []),
    ...remainingParts,
  ]));
  const conditions = applyLockedConditions(
    {
      ...DEFAULT_CONDITIONS,
      tempC: pick(TEMPERATURES, random),
      atmosphere: "air",
      humidityPct: pick(HUMIDITIES, random),
      mixRpm: Math.max(800, pick(MIX_SPEEDS, random)),
      cureMinutes: pick(CURE_MINUTES, random),
      forming: "cast-film",
      bathId: undefined,
    },
    locked,
  );
  return { parts, conditions };
}

function mutateExperiment(
  source: Experiment,
  pool: string[],
  maxIngredients: number,
  locked: Partial<Conditions> | undefined,
  random: () => number,
): Experiment {
  const parts = source.parts.map((part) => ({ ...part }));
  let conditions = { ...source.conditions };
  const maxCount = Math.max(1, Math.min(maxIngredients, pool.length));
  const operation = Math.floor(random() * 6);
  if (operation === 0 && parts.length < maxCount) {
    const available = pool.filter((id) => !parts.some((part) => part.id === id));
    if (available.length) {
      parts.push({ id: pick(available, random), pct: 1 + random() * 15 });
    }
  } else if (operation === 1 && parts.length > 1) {
    parts.splice(Math.floor(random() * parts.length), 1);
  } else if (operation === 2 && parts.length > 0) {
    const index = Math.floor(random() * parts.length);
    const available = pool.filter((id) => !parts.some((part) => part.id === id));
    if (available.length) parts[index].id = pick(available, random);
  } else if (operation === 3 && parts.length > 0) {
    const index = Math.floor(random() * parts.length);
    const delta = pick([-20, -10, -5, 5, 10, 20], random);
    parts[index].pct = Math.max(0.5, parts[index].pct + delta);
  } else {
    const conditionKeys = ([
      "tempC",
      "atmosphere",
      "humidityPct",
      "mixRpm",
      "forming",
      "cureMinutes",
      "bathId",
    ] as (keyof Conditions)[]).filter((key) => locked?.[key] === undefined);
    if (conditionKeys.length) {
      const key = pick(conditionKeys, random);
      // C10-2: an acid or a lye is a bath too (chitosan into lye, casein into acid).
      const baths = pool.filter((id) => canBeBath(id));
      switch (key) {
        case "tempC":
          conditions.tempC = pick(TEMPERATURES, random);
          break;
        case "atmosphere":
          conditions.atmosphere = pick(ATMOSPHERES, random);
          break;
        case "humidityPct":
          conditions.humidityPct = pick(HUMIDITIES, random);
          break;
        case "mixRpm":
          conditions.mixRpm = pick(MIX_SPEEDS, random);
          break;
        case "forming":
          conditions.forming = pick(FORMING_METHODS, random);
          if (conditions.forming === "extrude-bath" && !conditions.bathId && baths.length) conditions.bathId = pick(baths, random);
          break;
        case "cureMinutes":
          conditions.cureMinutes = pick(CURE_MINUTES, random);
          break;
        case "bathId":
          conditions.bathId = baths.length ? pick(baths, random) : undefined;
          break;
      }
    }
  }
  if (!parts.length && pool.length) parts.push({ id: pick(pool, random), pct: 100 });
  conditions = applyLockedConditions(conditions, locked);
  if (conditions.forming !== "extrude-bath") conditions = { ...conditions, bathId: undefined };
  return { parts: normalizeParts(withinCeiling(parts)), conditions };
}

function participatingIngredientIds(
  experiment: Experiment,
  result: Candidate["result"],
): Set<string> {
  const participants = new Set<string>();
  for (const event of result.events) {
    if (event.status !== "blocked" && event.activity > 0) {
      for (const id of eventParticipantIds(event.id, experiment)) {
        participants.add(id);
      }
    }
  }
  return participants;
}

function requiredSolventIds(experiment: Experiment, result: Candidate["result"]): Set<string> {
  const solvents = new Set<string>();
  const networkFormers = experiment.parts.filter((part) => isNetworkFormer(part.id));
  for (const former of networkFormers) {
    if (!requiresSolutionSolvent(former.id, experiment.conditions.forming)) continue;
    const matchingIds = matchingSolventIds(former.id, result.effectivePH, experiment.conditions.tempC);
    const matchingParts = experiment.parts.filter((part) => matchingIds.includes(part.id));
    if (matchingParts.reduce((sum, part) => sum + part.pct, 0) >= 30) {
      for (const part of matchingParts) solvents.add(part.id);
    }
  }
  return solvents;
}

export function scoreCandidate(
  goal: Goal,
  candidate: Candidate["result"],
  experiment: Experiment,
): number {
  let score = 0;
  const shortfall = (minimum: number | undefined, value: number) =>
    minimum && minimum > 0 ? Math.max(0, (minimum - value) / minimum) : 0;
  score += shortfall(goal.minTensileMPa, candidate.tensileMPa);
  score += shortfall(goal.minElongationPct, candidate.elongationPct);
  score += shortfall(goal.minTack, candidate.tack);
  if (goal.maxSetSeconds && goal.maxSetSeconds > 0) {
    score += Math.max(0, (candidate.setSeconds - goal.maxSetSeconds) / goal.maxSetSeconds);
  }
  if (goal.maxCostPerKg && goal.maxCostPerKg > 0) {
    score += Math.max(0, (candidate.costPerKg - goal.maxCostPerKg) / goal.maxCostPerKg);
  }
  if (goal.skinSafe && (candidate.skin > 1 || candidate.curedToxicity > 1)) score += 2;
  if (goal.edible && !candidate.edible) score += 2;
  if (goal.water && goal.water !== "any" && candidate.water !== goal.water) score += 2;
  if (goal.product && goal.product !== "any" && candidate.product !== goal.product) score += 2;
  score += 0.5 * (1 - candidate.confidence);
  // What is not usable ranks below every answer that is, however good its numbers look.
  const unusable = notUsable(goal, candidate);
  score += 3 * unusable.filter((why) => why !== "noPiece").length;
  if (["dangerous", "clumps", "nothing", "solution"].includes(candidate.product)) score += 3;
  if (!goal.allowExtremePH && (candidate.effectivePH < 3 || candidate.effectivePH > 11)) {
    score += 1;
  }
  const participants = participatingIngredientIds(experiment, candidate);
  const solvents = requiredSolventIds(experiment, candidate);
  for (const part of experiment.parts) {
    // A softener in a piece does a job though it takes part in no reaction: it is not counted as dead weight.
    if (!isNetworkFormer(part.id) && !participants.has(part.id) && !solvents.has(part.id) && !softens(part.id, candidate)) {
      score += 0.2;
    }
  }
  // C10-10: grains that lie undissolved in the piece are dead weight, and worse: they are flaws. A mix with them
  // ranks below the same piece without them.
  score += 0.3 * (candidate.undissolved?.length ?? 0);
  // C11-7: the same for what does not mix with the piece and lies in it as weak spots: never above the clean recipe.
  score += 0.3 * (candidate.apart?.length ?? 0);
  score += Math.max(0, experiment.parts.length - 3) * 0.05;
  // Nobody adds what eats the protein that has to hold it together.
  if (candidate.events.some((event) => event.id === "protease-digestion")) score += 0.5;
  const mainFormer = experiment.parts
    .filter((part) => isNetworkFormer(part.id))
    .sort((left, right) => right.pct - left.pct)[0];
  if (
    mainFormer &&
    candidate.events.some(
      (event) =>
        event.status === "blocked" &&
        eventParticipantIds(event.id, experiment).has(mainFormer.id),
    )
  ) {
    score += 0.5;
  }
  const excessBonus = (minimum: number | undefined, value: number) =>
    minimum && minimum > 0 && value >= minimum
      ? 0.05 * Math.min(1, (value - minimum) / minimum)
      : 0;
  score -= excessBonus(goal.minTensileMPa, candidate.tensileMPa);
  score -= excessBonus(goal.minElongationPct, candidate.elongationPct);
  score -= excessBonus(goal.minTack, candidate.tack);
  score += Math.min(0.1, candidate.costPerKg / 100000);
  return Math.round(score * 1_000_000) / 1_000_000;
}

/** Glycerol or sorbitol in what came out as a piece: it softens it (see SOFTENERS in the model). */
const softens = (id: string, result: Candidate["result"]): boolean => SOFTENERS.includes(id) && !isNotSolid(result.product);

/** Why a result is no answer to a search, whatever its numbers say. */
export type NotUsable = "bad" | "wet" | "unfinished" | "noPiece";
/**
 * A mix whose result carries a danger warning, is still wet or still reacting when its time is up, or is no piece at
 * all, has not met a target: its numbers are those of something nobody would keep. Only a search that asks for that
 * very product (a solution, say) takes it as one.
 */
export function notUsable(goal: Goal, result: Candidate["result"]): NotUsable[] {
  const why: NotUsable[] = [];
  // C11-4: a red line that only names the usual care (alcohol at room temperature: no flames near) does not rule a mix out.
  if (result.warnings.some((warning) => warning.level === "bad" && !warning.caution)) why.push("bad");
  if (isNotSolid(result.product) && goal.product !== result.product) why.push("noPiece");
  if (result.stillWet) why.push("wet");
  if (result.partCured || result.events.some((event) => event.progress !== undefined && event.progress < 1)) why.push("unfinished");
  return why;
}

/** Whether every number that was asked for is there. */
function reaches(goal: Goal, result: Candidate["result"]): boolean {
  const { tensileMPa, elongationPct, tack, setSeconds, costPerKg, skin, curedToxicity, edible, water, product } = result;
  return notUsable(goal, result).length === 0 && tensileMPa >= (goal.minTensileMPa || 0) && elongationPct >= (goal.minElongationPct || 0) && tack >= (goal.minTack || 0) &&
    (!goal.maxSetSeconds || setSeconds <= goal.maxSetSeconds) && (!goal.maxCostPerKg || costPerKg <= goal.maxCostPerKg) &&
    (!goal.skinSafe || (skin <= 1 && curedToxicity <= 1)) && (!goal.edible || edible) &&
    (!goal.water || goal.water === "any" || water === goal.water) &&
    (goal.product && goal.product !== "any" ? product === goal.product : !["dangerous", "clumps", "nothing", "solution"].includes(product));
}

function ingredientSet(experiment: Experiment): string {
  return [...new Set(experiment.parts.map((part) => part.id))].sort().join("|");
}

function explainCandidate(
  experiment: Experiment,
  result: Candidate["result"],
  locale: Locale,
): string[] {
  const active = result.events.filter(
    (event) => event.status !== "blocked" && event.activity > 0,
  );
  const lines = active.map((event) => {
    const localized = localizeReactionEvent(event, locale);
    const reason = localized.reasons.find((item) => item.length > 0);
    return tr(locale, "bench.model.optimize.event", {
      reaction: localized.name,
      status: tr(locale, BENCH_REACTION_STATUS_LABEL_KEYS[event.status]),
      reason: reason ? `: ${reason}` : ".",
    });
  });
  const blockedMainRule = result.events.find((event) => {
    const mainFormer = experiment.parts
      .filter((part) => isNetworkFormer(part.id))
      .sort((left, right) => right.pct - left.pct)[0];
    return (
      mainFormer &&
      event.status === "blocked" &&
      eventParticipantIds(event.id, experiment).has(mainFormer.id)
    );
  });
  if (blockedMainRule) {
    const localized = localizeReactionEvent(blockedMainRule, locale);
    lines.push(tr(locale, "bench.model.optimize.blocked", {
      reaction: localized.name,
      reason: localized.reasons[0] ?? tr(locale, "bench.model.optimize.unsuitable"),
    }));
  }
  const { conditions } = experiment;
  const formingKeys: Record<Forming, MessageKey> = {
    beaker: "bench.model.compare.forming.beaker",
    "extrude-air": "bench.model.compare.forming.extrudeAir",
    "extrude-bath": "bench.model.compare.forming.extrudeBath",
    "cast-film": "bench.model.compare.forming.castFilm",
    "heat-cure": "bench.model.compare.forming.heatCure",
  };
  const formingKey = formingKeys[conditions.forming];
  const atmosphereKeys: Record<Atmosphere, MessageKey> = {
    air: "bench.model.compare.atmosphere.air",
    nitrogen: "bench.model.compare.atmosphere.nitrogen",
    vacuum: "bench.model.compare.atmosphere.vacuum",
  };
  const atmosphereKey = atmosphereKeys[conditions.atmosphere];
  lines.push(tr(locale, "bench.model.optimize.conditions", {
    temperature: conditions.tempC,
    ph: hasWater(experiment) ? fixed(result.effectivePH, 1, locale) : "—",
    humidity: conditions.humidityPct,
    forming: tr(locale, formingKey),
  }) + ` ${tr(locale, atmosphereKey)}.`);
  const participants = participatingIngredientIds(experiment, result);
  const solvents = requiredSolventIds(experiment, result);
  for (const part of experiment.parts) {
    if (isNetworkFormer(part.id)) continue;
    const ingredient = benchById[part.id];
    const name = ingredient ? localizeBenchIngredient(ingredient, locale).name : part.id;
    if (solvents.has(part.id)) {
      const formers = experiment.parts
        .filter((candidate) => isNetworkFormer(candidate.id) && matchingSolventIds(candidate.id, result.effectivePH, experiment.conditions.tempC).includes(part.id))
        .map((candidate) => {
          const former = benchById[candidate.id];
          return former ? localizeBenchIngredient(former, locale).name : candidate.id;
        });
      lines.push(tr(locale, "bench.model.optimize.solvent", {
        ingredient: name, amount: part.pct, former: formers.join(", "),
      }));
    } else if (participants.has(part.id)) {
      const involved = active
        .filter((event) => eventParticipantIds(event.id, experiment).has(part.id))
        .map((event) => localizeReactionEvent(event, locale).name);
      lines.push(tr(locale, "bench.model.optimize.participates", {
        ingredient: name, amount: part.pct, reaction: involved.join(", "),
      }));
    } else if (softens(part.id, result)) {
      lines.push(tr(locale, "bench.model.optimize.softens", { ingredient: name, amount: part.pct }));
    } else {
      lines.push(tr(locale, "bench.model.optimize.dilutes", { ingredient: name, amount: part.pct }));
    }
  }
  return [...new Set(lines)];
}

interface SearchState {
  step: (limit: number) => void;
  done: () => number;
  total: () => number;
  candidates: () => Candidate[];
}

function createSearch(goal: Goal, options: FindOptions, locale: Locale): SearchState {
  const pool = [...new Set(options.pool)].filter((id) => Boolean(benchById[id]));
  const round = Math.max(1, Math.floor(options.budget ?? 2500));
  // When nothing does the job, look again from other starting points before giving up.
  const most = round * 4;
  let budget = round;
  const maxIngredients = Math.max(
    2,
    Math.min(6, Math.floor(options.maxIngredients || 4)),
  );
  let random = mulberry32(options.seed ?? 1);
  const locked = options.lockConditions;
  const archive = new Map<string, Candidate>();
  const wholeLibrary =
    pool.length === benchLibrary.length &&
    benchLibrary.every((ingredient) => pool.includes(ingredient.id));
  const defaultStrengthGoal =
    goal.minTensileMPa === 200 &&
    goal.minElongationPct === 20 &&
    goal.skinSafe === true;
  const presetSeeds = benchPresets
    .filter(
      (preset) =>
        preset.experiment.parts.length <= maxIngredients &&
        preset.experiment.parts.every((part) => pool.includes(part.id)),
    )
    .map((preset) => ({
      parts: preset.experiment.parts.map((part) => ({ ...part })),
      conditions: applyLockedConditions(
        { ...preset.experiment.conditions },
        locked,
      ),
    }));
  let nextPresetSeed = 0;
  let evaluations = 0;
  let current: Experiment | undefined;
  let currentScore = Number.POSITIVE_INFINITY;
  const restartEvery = Math.max(16, Math.floor(Math.sqrt(round) * 2));

  /** Runs one mix and keeps it if it is the best yet of its ingredients, by more than `gain` where one is asked for. */
  const consider = (trial: Experiment, gain = 0): number => {
    const result = simulate(trial, locale);
    const score = scoreCandidate(goal, result, trial);
    const candidate: Candidate = {
      experiment: trial,
      result,
      score,
      why: explainCandidate(trial, result, locale),
    };
    const signature = ingredientSet(trial);
    const previous = archive.get(signature);
    const plausibleDefault =
      !wholeLibrary ||
      !defaultStrengthGoal ||
      (
        ["fiber", "film", "adhesive", "solid"].includes(result.product) &&
        result.effectivePH >= 3 &&
        result.effectivePH <= 11 &&
        trial.parts.length <= 5 &&
        result.skin <= 1 &&
        result.curedToxicity <= 1
      );
    // A mix that reaches every target is kept ahead of one of the same ingredients that misses any, whatever the
    // scores: the bonus for going over one target must not buy a miss on another (296 MPa where 300 was asked).
    const better = !previous || Number(reaches(goal, result)) - Number(reaches(goal, previous.result)) > 0 ||
      (reaches(goal, result) === reaches(goal, previous.result) && score < previous.score - gain);
    if (plausibleDefault && better) {
      archive.set(signature, candidate);
    }
    return score;
  };
  /**
   * C9-1: where stretch is asked for and no mix found has it, the nearest pieces are tried again with a softener
   * (glycerol or sorbitol) at a tenth to three tenths of the solids, as a person at the bench would. Random changes
   * rarely get there: a little softener gains too little to be kept. The same mixes for the same search, every time.
   */
  const trySofteners = () => {
    // One softener is tried, the first the search may use: the two do the same here, and both would fill the list with twins.
    const softeners = SOFTENERS.filter((id) => pool.includes(id)).slice(0, 1);
    if (!goal.minElongationPct || !softeners.length) return;
    const nearest = [...archive.values()]
      .filter((item) => !isNotSolid(item.result.product) && item.experiment.parts.filter((part) => !SOFTENERS.includes(part.id)).length < maxIngredients)
      .sort((left, right) => left.score - right.score || ingredientSet(left.experiment).localeCompare(ingredientSet(right.experiment)))
      .slice(0, 8);
    for (const item of nearest) {
      const rest = item.experiment.parts.filter((part) => !SOFTENERS.includes(part.id));
      const formers = rest.reduce((sum, part) => sum + (isNetworkFormer(part.id) ? part.pct : 0), 0);
      if (formers <= 0) continue;
      for (const id of softeners) {
        for (const share of [0.1, 0.16, 0.2, 0.25, 0.3]) {
          const pct = Math.round((share / (1 - share)) * formers * 100) / 100;
          consider({ parts: normalizeParts(withinCeiling([...rest.map((part) => ({ ...part })), { id, pct }])), conditions: { ...item.experiment.conditions } });
        }
      }
    }
  };

  /** The archive in the order the answers are shown: usable first, then what reaches every target, then by score. */
  const ranked = () => [...archive.values()]
    // C9-4: what nobody would keep (a danger warning, still wet, not finished, no piece) comes after every clean answer, whatever its score.
    // Then every mix that reaches all the targets comes before one that misses any.
    .sort((left, right) => Math.sign(notUsable(goal, left.result).length) - Math.sign(notUsable(goal, right.result).length) ||
      Number(reaches(goal, right.result)) - Number(reaches(goal, left.result)) ||
      left.score - right.score || ingredientSet(left.experiment).localeCompare(ingredientSet(right.experiment)));
  /**
   * C11-7: a last polish of the best few. Each amount is moved in fine steps, up and down, the others keeping their
   * ratios, and a change is kept where the mix does better. Random steps of 5 to 20 parts stop short of an answer
   * that lies a few parts away (500 % of stretch where the search stood at 440 %).
   */
  const polish = () => {
    for (const item of ranked().slice(0, 5)) {
      let best = item.experiment;
      const signature = ingredientSet(best);
      for (let pass = 0; pass < 4; pass += 1) {
        let moved = false;
        for (let index = 0; index < best.parts.length; index += 1) {
          for (const factor of [0.5, 0.7, 0.85, 0.93, 1.07, 1.15, 1.3, 1.5, 2]) {
            const trial: Experiment = { parts: normalizeParts(withinCeiling(best.parts.map((part, at) => ({ ...part, pct: at === index ? part.pct * factor : part.pct })))), conditions: { ...best.conditions } };
            if (trial.parts.some((part) => part.pct <= 0)) continue;
            // Kept where it now reaches every target, or comes closer to one by more than a hair: a mix is not
            // thinned to nothing to save a cent.
            consider(trial, POLISH_GAIN);
            if (archive.get(signature)?.experiment === trial) { best = trial; moved = true; }
          }
        }
        if (!moved) break;
      }
      // Then the wait and the temperature, one at a time, where the person has not fixed them.
      const others: Partial<Conditions>[] = [
        ...(locked?.cureMinutes === undefined ? CURE_MINUTES.map((cureMinutes) => ({ cureMinutes })) : []),
        ...(locked?.tempC === undefined ? TEMPERATURES.map((tempC) => ({ tempC })) : []),
      ];
      for (const change of others) {
        const trial: Experiment = { parts: best.parts.map((part) => ({ ...part })), conditions: { ...best.conditions, ...change } };
        consider(trial, POLISH_GAIN);
        if (archive.get(signature)?.experiment === trial) best = trial;
      }
    }
  };
  let seeded = false;
  let polishedAt = 0;
  /**
   * The best mix so far of each kind, a kind being the chain formers in it: the best silk mix, the best PVA mix, the
   * best of silk with PVA. So a new start does not always go to the one family that scores best today.
   */
  const bestOfEachKind = (): Candidate[] => {
    const kinds = new Map<string, Candidate>();
    for (const item of archive.values()) {
      const kind = item.experiment.parts.map((part) => part.id).filter(isNetworkFormer).sort().join("+");
      const held = kinds.get(kind);
      if (!held || item.score < held.score) kinds.set(kind, item);
    }
    return [...kinds.values()].sort((left, right) => left.score - right.score).slice(0, RESTART_FROM_BEST);
  };

  const step = (limit: number) => {
    if (!seeded) {
      seeded = true;
      for (const seed of firstTries(goal, pool, maxIngredients, locked)) consider(seed);
    }
    const stopAt = Math.min(budget, evaluations + Math.max(1, limit));
    while (evaluations < stopAt && pool.length > 0) {
      const restart =
        !current ||
        evaluations === 0 ||
        evaluations % restartEvery === 0 ||
        random() < 0.06;
      let trial: Experiment;
      if (restart || !current) {
        // C11-7: every other new start is from one of the best mixes found so far (the first tries among them), so
        // that what already comes close is worked on, and not only what a random draw happens to hit.
        const kept = nextPresetSeed >= presetSeeds.length && archive.size > 0 && random() < 0.5 ? bestOfEachKind() : [];
        const again = kept.length ? pick(kept, random).experiment : undefined;
        trial = nextPresetSeed < presetSeeds.length
          ? presetSeeds[nextPresetSeed++]
          : again
            ? { parts: again.parts.map((part) => ({ ...part })), conditions: { ...again.conditions } }
            : randomExperiment(pool, maxIngredients, locked, random);
      } else {
        trial = mutateExperiment(current, pool, maxIngredients, locked, random);
      }
      const score = consider(trial);

      if (restart || score <= currentScore || random() < 0.04) {
        current = trial;
        currentScore = score;
      }
      evaluations += 1;
    }
    const reached = () => [...archive.values()].some((item) => reaches(goal, item.result));
    if (evaluations >= budget && !reached()) trySofteners();
    if (evaluations >= budget && budget !== polishedAt) {
      polishedAt = budget;
      polish();
    }
    if (evaluations >= budget && budget < most && !reached()) {
      budget += round;
      random = mulberry32((options.seed ?? 1) + budget);
      current = undefined;
      currentScore = Number.POSITIVE_INFINITY;
    }
  };
  return {
    step,
    done: () => evaluations,
    total: () => (pool.length ? budget : 0),
    candidates: () => ranked().slice(0, 5),
  };
}

export function findBestMixes(
  goal: Goal,
  options: FindOptions,
  locale: Locale = DEFAULT_LOCALE,
): Candidate[] {
  const search = createSearch(goal, options, locale);
  while (search.done() < search.total()) search.step(search.total() - search.done());
  return search.candidates();
}

export async function findBestMixesAsync(
  goal: Goal,
  options: FindOptions,
  onProgress?: (completed: number, total: number) => void,
  locale: Locale = DEFAULT_LOCALE,
): Promise<Candidate[]> {
  const search = createSearch(goal, options, locale);
  const chunkSize = 40;
  while (search.done() < search.total()) {
    search.step(chunkSize);
    onProgress?.(search.done(), search.total());
    if (search.done() < search.total()) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  return search.candidates();
}
