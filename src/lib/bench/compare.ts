import { fmtTime, hazardWord } from "../formula";
import { minutesText } from "./time";
import { DEFAULT_LOCALE, fixed, plain, tr, type Locale, type MessageKey } from "../i18n";
import { effectivePH, hasWater } from "./conditions";
import { localizeBenchIngredient, benchById } from "./library";
import { eventParticipantIds } from "./participants";
import { localizeReactionEvent } from "./reactions";
import { isNotSolid } from "./simulate";
import { BENCH_REACTION_STATUS_LABEL_KEYS } from "./displayLabels";
import type { BenchIngredient, EventStatus, Experiment, Forming, Product, RunResult } from "./types";

export interface CompareInput {
  name: string;
  experiment: Experiment;
  result: RunResult;
  /** Its own ingredients as they were when it was run. Older runs did not keep them. */
  own?: BenchIngredient[];
}

export interface Comparison {
  names: string[];
  ingredients: { id: string; name: string; pcts: (number | null)[]; changed: boolean }[];
  conditions: { label: string; values: string[]; changed: boolean }[];
  measures: { label: string; values: string[]; best: number | null; deltas: string[] }[];
  reactions: { id: string; name: string; statuses: (EventStatus | "absent")[]; changed: boolean }[];
  why: string[];
}

const CONDITION_LABEL_KEYS = [
  "bench.model.compare.condition.temperature",
  "bench.model.compare.condition.pressure",
  "bench.model.compare.condition.atmosphere",
  "bench.model.compare.condition.humidity",
  "bench.model.compare.condition.mixing",
  "bench.model.compare.condition.cure",
  "bench.model.compare.condition.forming",
  "bench.model.compare.condition.bath",
  "bench.model.compare.condition.derivedPH",
] as const satisfies readonly MessageKey[];

const FORMING_KEYS: Record<Forming, MessageKey> = {
  beaker: "bench.model.compare.forming.beaker",
  "extrude-air": "bench.model.compare.forming.extrudeAir",
  "extrude-bath": "bench.model.compare.forming.extrudeBath",
  "cast-film": "bench.model.compare.forming.castFilm",
  "heat-cure": "bench.model.compare.forming.heatCure",
};

export { isNotSolid };

export function reactionStatusLabel(
  status: EventStatus | "absent",
  locale: Locale = DEFAULT_LOCALE,
): string {
  return status === "absent"
    ? tr(locale, "bench.model.compare.status.absent")
    : tr(locale, BENCH_REACTION_STATUS_LABEL_KEYS[status]);
}

export function formatPct(value: number, locale: Locale): string {
  // A trace counts too.
  return `${plain(Number(value >= 1 ? value.toFixed(1) : value.toPrecision(2)), locale)}%`;
}

/** Two shares that are not the same, written so that they do not read the same: with more digits where the usual ones hide the difference. */
function pctPair(before: number, after: number, locale: Locale): [string, string] {
  const usual: [string, string] = [formatPct(before, locale), formatPct(after, locale)];
  if (usual[0] !== usual[1]) return usual;
  for (let digits = 2; digits <= 4; digits += 1) {
    const written = [before, after].map((value) => `${plain(Number(value.toFixed(digits)), locale)}%`) as [string, string];
    if (written[0] !== written[1]) return written;
  }
  return usual;
}

function formatMPa(value: number, locale: Locale): string {
  // A gel holds a few thousandths of a MPa, and that is not nothing.
  return value >= 100 ? Math.round(value).toString() : value > 0 && value < 1 ? plain(Number(value.toPrecision(2)), locale) : fixed(value, 1, locale);
}

function formatToughness(value: number, locale: Locale): string {
  return plain(Number(value.toPrecision(2)), locale);
}

function formatCost(value: number, locale: Locale): string {
  return value < 10 && value > -10 ? fixed(value, 2, locale) : Math.round(value).toString();
}

/** A piece that was solid from the start has no set time either, but it is no mix that fails to set: it gets its own words. */
function formatTime({ setSeconds, nothingToSet, frozen }: RunResult, locale: Locale): string {
  // A frozen mix is not one that fails to set: nothing sets until it thaws.
  if (frozen) return tr(locale, "bench.model.setTime.frozen");
  return setSeconds > 0 ? fmtTime(setSeconds, locale) : tr(locale, nothingToSet ? "bench.model.nothingToSet" : "bench.model.compare.noSet");
}

function formatHazard(value: number, locale: Locale): string {
  return hazardWord(value as 0 | 1 | 2 | 3, locale);
}

function maxHazard(result: RunResult): number {
  return Math.max(result.wetToxicity, result.curedToxicity, result.skin);
}

/** An own ingredient that was deleted since still has the name it had in the run, if the run kept it. */
function nameOf(id: string, runs: CompareInput[], locale: Locale): string {
  const ingredient = benchById[id] ?? runs.flatMap(({ own }) => own ?? []).find((item) => item.id === id);
  return ingredient ? localizeBenchIngredient(ingredient, locale).name : tr(locale, "bench.deletedIngredient");
}

/** How much of the mix each ingredient is. Only that matters: 5 parts in 25 is the same mix as 20 in 100. */
function sharesOf({ parts }: Experiment): Map<string, number> {
  const used = parts.filter(({ pct }) => pct > 0);
  const whole = used.reduce((sum, { pct }) => sum + pct, 0);
  const shares = new Map<string, number>();
  for (const { id, pct } of used) shares.set(id, (shares.get(id) ?? 0) + pct);
  if (Math.abs(whole - 100) > 0.01) for (const [id, pct] of shares) shares.set(id, (pct / whole) * 100);
  return shares;
}
/** Amounts are typed with two decimals, so a share can be off by that much. */
const sameShare = (a: number | null, b: number | null) => a === b || (a !== null && b !== null && Math.abs(a - b) < 0.006 && Math.abs(a - b) <= 0.02 * Math.max(a, b));

/** Whether an own ingredient still counts the same. Its words change nothing, and a number may lose its last digits when it is kept. */
export function sameValues(a: BenchIngredient, b: BenchIngredient): boolean {
  const values = (item: BenchIngredient) => JSON.stringify({ ...item, name: "", formula: "", notes: "", bonding: "" }, (_key, value) => (typeof value === "number" ? Number(value.toPrecision(9)) : value));
  return values(a) === values(b);
}

function conditionValues(input: CompareInput, runs: CompareInput[], locale: Locale): string[] {
  const { conditions } = input.experiment;
  // A bath chosen earlier plays no part once nothing is pushed into it.
  const bath = conditions.forming === "extrude-bath" && conditions.bathId ? nameOf(conditions.bathId, runs, locale) : tr(locale, "bench.model.compare.none");
  const atmosphereKey = conditions.atmosphere === "air"
    ? "bench.model.compare.atmosphere.air"
    : conditions.atmosphere === "vacuum"
      ? "bench.model.compare.atmosphere.vacuum"
      : "bench.model.compare.atmosphere.nitrogen";
  return [
    `${plain(conditions.tempC, locale)} °C`,
    `${plain(conditions.pressureKPa, locale)} kPa`,
    tr(locale, atmosphereKey),
    `${conditions.humidityPct}%`,
    `${conditions.mixRpm} rpm × ${plain(conditions.mixMinutes, locale)} min`,
    minutesText(conditions.cureMinutes, plain(conditions.cureMinutes, locale), locale),
    tr(locale, FORMING_KEYS[conditions.forming]),
    bath,
    hasWater(input.experiment) ? fixed(effectivePH(input.experiment), 1, locale) : tr(locale, "bench.ph.dry"),
  ];
}

function bestIndex(
  values: number[],
  direction: "higher" | "lower",
  candidateIndices: number[],
): number | null {
  if (candidateIndices.length < 2) return null;
  const candidates = candidateIndices.map((index) => values[index]);
  const bestValue = direction === "higher" ? Math.max(...candidates) : Math.min(...candidates);
  const matches = candidateIndices.filter((index) => values[index] === bestValue);
  return matches.length === 1 ? matches[0] : null;
}

function signed(value: number, decimals: number, locale: Locale): string {
  const formatted = fixed(value, decimals, locale);
  return value > 0 ? `+${formatted}` : formatted;
}

function makeMeasures(runs: CompareInput[], locale: Locale): Comparison["measures"] {
  const results = runs.map(({ result }) => result);
  const solidIndices = results.flatMap(({ product }, index) => isNotSolid(product) ? [] : [index]);
  const bestAmongSolids = (values: number[], direction: "higher" | "lower") =>
    bestIndex(values, direction, solidIndices);
  const first = results[0];
  const metric = (
    label: string,
    values: string[],
    best: number | null = null,
    numbers?: number[],
    delta: (value: number) => string = (value) => signed(value, 1, locale),
    /** Whether a run has this number at all. */
    has: (result: RunResult) => boolean = () => true,
  ): Comparison["measures"][number] => ({
    label,
    values,
    best,
    deltas: runs.map((run, index) => {
      if (index === 0 || !numbers || !has(first) || !has(run.result)) {
        return "—";
      }
      return delta(numbers[index] - numbers[0]);
    }),
  });

  return [
    metric(tr(locale, "bench.model.compare.measure.product"), results.map(({ productLabel }) => productLabel)),
    metric(
      tr(locale, "bench.model.compare.measure.strength"),
      results.map((result) => isNotSolid(result.product) ? tr(locale, "bench.model.compare.notSolid") : `${formatMPa(result.tensileMPa, locale)} MPa`),
      bestAmongSolids(results.map(({ tensileMPa }) => tensileMPa), "higher"),
      results.map(({ tensileMPa }) => tensileMPa),
      (value) => (value !== 0 && Math.abs(value) < 1 ? `${value < 0 ? "−" : "+"}${formatMPa(Math.abs(value), locale)} MPa` : `${signed(value, 1, locale)} MPa`),
      ({ product }) => !isNotSolid(product),
    ),
    metric(
      tr(locale, "bench.model.compare.measure.stretch"),
      results.map((result) => isNotSolid(result.product) ? tr(locale, "bench.model.compare.notSolid") : `${plain(Number(result.elongationPct.toFixed(1)), locale)}%`),
      bestAmongSolids(results.map(({ elongationPct }) => elongationPct), "higher"),
      results.map(({ elongationPct }) => elongationPct),
      (value) => `${signed(value, 1, locale)}%`,
      ({ product }) => !isNotSolid(product),
    ),
    metric(
      tr(locale, "bench.model.compare.measure.toughness"),
      results.map((result) => isNotSolid(result.product) ? tr(locale, "bench.model.compare.notSolid") : `${formatToughness(result.toughnessMJm3, locale)} MJ/m³`),
      bestAmongSolids(results.map(({ toughnessMJm3 }) => toughnessMJm3), "higher"),
      results.map(({ toughnessMJm3 }) => toughnessMJm3),
      (value) => `${signed(value, 2, locale)} MJ/m³`,
      ({ product }) => !isNotSolid(product),
    ),
    metric(
      tr(locale, "bench.model.compare.measure.stickiness"),
      // Like strength: the result panel gives no stickiness for what is not a solid, so this row gives none either.
      results.map((result) => isNotSolid(result.product) ? tr(locale, "bench.model.compare.notSolid") : `${fixed(result.tack, 1, locale)}/10`),
      null,
      results.map(({ tack }) => tack),
      (value) => `${signed(value, 1, locale)}/10`,
      ({ product }) => !isNotSolid(product),
    ),
    metric(
      tr(locale, "bench.model.compare.measure.setTime"),
      results.map((result) => formatTime(result, locale)),
      null,
      results.map(({ setSeconds }) => setSeconds),
      (value) => `${value < 0 ? "−" : "+"}${fmtTime(Math.abs(value), locale)}`,
      // 0 stands for a mix that never sets.
      ({ setSeconds }) => setSeconds > 0,
    ),
    metric(
      tr(locale, "bench.model.compare.measure.cost"),
      results.map(({ costPerKg }) => `$${formatCost(costPerKg, locale)}/kg`),
      bestAmongSolids(results.map(({ costPerKg }) => costPerKg), "lower"),
      results.map(({ costPerKg }) => costPerKg),
      (value) => `${value > 0 ? "+" : value < 0 ? "−" : ""}$${formatCost(Math.abs(value), locale)}/kg`,
    ),
    metric(
      tr(locale, "bench.model.compare.measure.safety"),
      results.map(({ wetToxicity, curedToxicity, skin }) =>
        tr(locale, "bench.model.compare.safetyValue", {
          wet: formatHazard(wetToxicity, locale),
          cured: formatHazard(curedToxicity, locale),
          skin: formatHazard(skin, locale),
        }),
      ),
      bestAmongSolids(results.map(maxHazard), "lower"),
      results.map(maxHazard),
      (value) => Math.abs(value) === 1
        ? tr(locale, "bench.model.compare.hazardLevel", { value: signed(value, 0, locale) })
        : tr(locale, "bench.model.compare.hazardLevelPlural", { value: signed(value, 0, locale) }),
    ),
    metric(
      tr(locale, "bench.model.compare.measure.confidence"),
      results.map(({ confidence }) => `${Math.round(confidence * 100)}%`),
      bestAmongSolids(results.map(({ confidence }) => confidence), "higher"),
      results.map(({ confidence }) => confidence * 100),
      (value) => tr(locale, "bench.model.compare.percentagePoints", { value: signed(value, 1, locale) }),
    ),
  ];
}

function relativeChange(before: number, after: number): number {
  if (before === after) return 0;
  return before === 0 ? Number.POSITIVE_INFINITY : Math.abs((after - before) / before);
}

function runLabel(run: CompareInput, index: number, locale: Locale): string {
  const name = run.name.trim();
  return name && name.length <= 24
    ? name
    : tr(locale, "bench.model.compare.run", { name: String.fromCharCode(65 + index) });
}

const PRODUCT_LABEL_KEYS: Record<Product, MessageKey> = {
  nothing: "bench.model.product.nothing",
  solution: "bench.model.product.solution",
  gel: "bench.model.product.gel",
  slime: "bench.model.product.slime",
  fiber: "bench.model.product.fiber",
  film: "bench.model.product.film",
  adhesive: "bench.model.product.adhesive",
  solid: "bench.model.product.solid",
  clumps: "bench.model.product.clumps",
  dangerous: "bench.model.product.dangerous",
};

function productLabel({ product, uncured, partCured }: RunResult, locale: Locale): string {
  return tr(locale, uncured ? "bench.model.product.solidUncured" : partCured ? "bench.model.product.solidPartCured" : PRODUCT_LABEL_KEYS[product]);
}

function makeWhy(
  runs: CompareInput[],
  ingredients: Comparison["ingredients"],
  conditions: Comparison["conditions"],
  reactions: Comparison["reactions"],
  locale: Locale,
): string[] {
  const why: string[] = [];
  const base = runs[0];
  const runMeasures: { label: string; values: number[]; unit: string; solidOnly?: boolean }[] = [
    { label: tr(locale, "bench.model.compare.measure.strength"), values: runs.map(({ result }) => result.tensileMPa), unit: " MPa", solidOnly: true },
    { label: tr(locale, "bench.model.compare.measure.stretch"), values: runs.map(({ result }) => result.elongationPct), unit: "%" , solidOnly: true },
    { label: tr(locale, "bench.model.compare.measure.toughness"), values: runs.map(({ result }) => result.toughnessMJm3), unit: " MJ/m³", solidOnly: true },
    { label: tr(locale, "bench.model.compare.measure.stickiness"), values: runs.map(({ result }) => result.tack), unit: "/10", solidOnly: true },
    { label: tr(locale, "bench.model.compare.measure.setTime"), values: runs.map(({ result }) => result.setSeconds), unit: " s" },
    { label: tr(locale, "bench.model.compare.measure.cost"), values: runs.map(({ result }) => result.costPerKg), unit: " $/kg" },
    { label: tr(locale, "bench.model.compare.measure.safetyShort"), values: runs.map(({ result }) => maxHazard(result)), unit: ` ${tr(locale, "bench.model.compare.hazardLevel", { value: "" }).trim()}` },
    { label: tr(locale, "bench.model.compare.measure.confidence"), values: runs.map(({ result }) => result.confidence * 100), unit: "%" },
  ];

  /** What is not the same in this run and the first, for one reaction: the ingredients that take part in it first, then the conditions. */
  const differencesFor = (reactionId: string, index: number): string[] => {
    const changed = ingredients.filter(({ pcts }) => !sameShare(pcts[0], pcts[index]));
    const takesPart = new Set([...eventParticipantIds(reactionId, base.experiment), ...eventParticipantIds(reactionId, runs[index].experiment)]);
    const own = (runs[index].own ?? []).filter((item) => {
      const was = base.own?.find(({ id }) => id === item.id);
      return was && !sameValues(was, item);
    }).map(({ id }) => id);
    const amounts = (list: typeof changed) => list.map(({ name, pcts }) => {
      const [before, after] = pctPair(pcts[0] ?? 0, pcts[index] ?? 0, locale);
      return `${name} ${before} → ${after}`;
    });
    const set = conditions.filter(({ changed: differs, values }) => differs && values[index] !== values[0]).map(({ label, values }) => `${label} ${values[0]} → ${values[index]}`);
    const near = [
      ...amounts(changed.filter(({ id }) => takesPart.has(id))),
      ...own.filter((id) => takesPart.has(id)).map((id) => tr(locale, "bench.model.compare.ownValues", { ingredient: nameOf(id, runs, locale) })),
      ...set,
    ];
    const all = near.length ? near : [...amounts(changed), ...own.map((id) => tr(locale, "bench.model.compare.ownValues", { ingredient: nameOf(id, runs, locale) }))];
    return all.slice(0, 4);
  };

  for (let index = 1; index < runs.length; index += 1) {
    const label = runLabel(runs[index], index, locale);
    for (const reaction of reactions) {
      if (!reaction.changed || reaction.statuses[index] === reaction.statuses[0]) continue;
      const currentEvent = runs[index].result.events.find((event) => event.id === reaction.id);
      // The reason a reaction gives for itself is the same whatever the other run was. What made it change is what differs between the two.
      const differences = currentEvent ? differencesFor(reaction.id, index) : [];
      const reason = currentEvent && !differences.length
        ? localizeReactionEvent(currentEvent, locale).reasons.join("; ")
        : "";
      why.push(tr(locale, "bench.model.compare.whyReaction", {
        run: label,
        reaction: reaction.name,
        before: reactionStatusLabel(reaction.statuses[0], locale),
        after: reactionStatusLabel(reaction.statuses[index], locale),
        reason: differences.length
          ? tr(locale, "bench.model.compare.whyDiffers", { differences: differences.join("; ") })
          : reason
            ? tr(locale, "bench.model.compare.whyReason", { reason })
            : "",
      }));
    }

    for (const ingredient of ingredients) {
      const before = ingredient.pcts[0];
      const after = ingredient.pcts[index];
      if (sameShare(before, after)) continue;
      if (before === null && after !== null) {
        why.push(tr(locale, "bench.model.compare.whyAdds", { run: label, ingredient: ingredient.name, amount: formatPct(after, locale) }));
      } else if (before !== null && after === null) {
        why.push(tr(locale, "bench.model.compare.whyRemoves", { run: label, ingredient: ingredient.name, amount: formatPct(before, locale) }));
      } else if (before !== null && after !== null) {
        // Every change is told, however small: a fifth of a percent of sulfur or of a salt can decide the result.
        const [was, now] = pctPair(before, after, locale);
        why.push(
          tr(locale, "bench.model.compare.whyUses", {
            run: label,
            direction: tr(locale, after < before ? "bench.model.compare.direction.less" : "bench.model.compare.direction.more"),
            ingredient: ingredient.name,
            before: was,
            after: now,
          }),
        );
      }
    }

    for (const item of runs[index].own ?? []) {
      const was = base.own?.find(({ id }) => id === item.id);
      if (was && !sameValues(was, item)) why.push(tr(locale, "bench.model.compare.whyOwnChanged", { run: label, ingredient: nameOf(item.id, runs, locale) }));
    }

    for (const condition of conditions) {
      if (!condition.changed || condition.values[index] === condition.values[0]) continue;
      why.push(tr(locale, "bench.model.compare.whyCondition", {
        run: label, condition: condition.label, before: condition.values[0], after: condition.values[index],
      }));
    }

    if (base.result.product !== runs[index].result.product) {
      why.push(tr(locale, "bench.model.compare.whyProduct", {
        run: label,
        before: productLabel(base.result, locale),
        after: productLabel(runs[index].result, locale),
      }));
    }

    const largest = runMeasures
      .filter(({ values, solidOnly }) =>
        values[index] !== values[0] &&
        (!solidOnly || (!isNotSolid(base.result.product) && !isNotSolid(runs[index].result.product))),
      )
      .sort((left, right) => {
        const leftChange = relativeChange(left.values[0], left.values[index]);
        const rightChange = relativeChange(right.values[0], right.values[index]);
        return rightChange === leftChange ? 0 : rightChange > leftChange ? 1 : -1;
      })
      .slice(0, 2);
    for (const measure of largest) {
      const before = measure.values[0];
      const after = measure.values[index];
      const render = (value: number, of: RunResult) => {
        if (measure.label === tr(locale, "bench.model.compare.measure.strength")) return `${formatMPa(value, locale)}${measure.unit}`;
        if (measure.label === tr(locale, "bench.model.compare.measure.stretch")) return `${plain(Number(value.toFixed(1)), locale)}${measure.unit}`;
        if (measure.label === tr(locale, "bench.model.compare.measure.toughness")) return `${formatToughness(value, locale)}${measure.unit}`;
        if (measure.label === tr(locale, "bench.model.compare.measure.stickiness")) return `${fixed(value, 1, locale)}${measure.unit}`;
        if (measure.label === tr(locale, "bench.model.compare.measure.setTime")) return formatTime(of, locale);
        if (measure.label === tr(locale, "bench.model.compare.measure.cost")) return `$${formatCost(value, locale)}/kg`;
        if (measure.label === tr(locale, "bench.model.compare.measure.safetyShort")) return `${formatHazard(value, locale)}${measure.unit}`;
        return `${Math.round(value)}${measure.unit}`;
      };
      why.push(tr(locale, "bench.model.compare.whyMeasure", {
        run: label, measure: measure.label, before: render(before, base.result), after: render(after, runs[index].result),
      }));
    }
  }

  return why.length ? why : [tr(locale, "bench.model.compare.noDifferences")];
}

export function compareRuns(
  runs: CompareInput[],
  locale: Locale = DEFAULT_LOCALE,
): Comparison {
  if (runs.length < 2 || runs.length > 3) {
    throw new Error(tr(locale, "bench.model.compare.countError"));
  }

  const shares = runs.map(({ experiment }) => sharesOf(experiment));
  const ingredientIds = [...new Set(shares.flatMap((amounts) => [...amounts.keys()]))];
  const ingredients = ingredientIds.map((id) => {
    const pcts = shares.map((amounts) => amounts.get(id) ?? null);
    return {
      id,
      name: nameOf(id, runs, locale),
      pcts,
      changed: pcts.some((value) => !sameShare(value, pcts[0])),
    };
  });

  const conditionRows = runs.map((run) => conditionValues(run, runs, locale));
  const conditions = CONDITION_LABEL_KEYS.map((key, index) => {
    const label = tr(locale, key);
    const values = conditionRows.map((row) => row[index]);
    return { label, values, changed: values.some((value) => value !== values[0]) };
  });

  const reactionIds = [...new Set(runs.flatMap(({ result }) => result.events.map(({ id }) => id)))];
  const reactions = reactionIds.map((id) => {
    const events = runs.map(({ result }) => result.events.find((event) => event.id === id));
    const statuses = events.map((event) => event?.status ?? "absent");
    return {
      id,
      name: events.find((event) => event)
        ? localizeReactionEvent(events.find((event) => event)!, locale).name
        : id,
      statuses,
      changed: statuses.some((status) => status !== statuses[0]),
    };
  });

  const measures = makeMeasures(runs, locale);
  const why = makeWhy(runs, ingredients, conditions, reactions, locale);

  return {
    names: runs.map(({ name }) => name),
    ingredients,
    conditions,
    measures,
    reactions,
    why,
  };
}
