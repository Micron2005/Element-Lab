import { fmtTime } from "../formula";
import { benchById, missingFrom } from "./library";
import { REACTIONS } from "./reactions";
import {
  fluidFromMix,
  shootTest,
  type ShotReport,
  type ShotSetup,
} from "./shootTest";
import { holdsAfter, simulate } from "./simulate";
import type { Conditions, Experiment, Part, RunResult } from "./types";
import { DEFAULT_LOCALE, plain, tr, type Locale } from "../i18n";

export interface TwoPartSetup {
  ratioA: number;
  ratioB: number;
}

export const DEFAULT_RATIO: TwoPartSetup = { ratioA: 1, ratioB: 1 };
export const CARTRIDGE_B_STORAGE = "elementlab.bench.cartridgeB";

export type CartridgeIssue =
  | "empty"
  | "no-liquid"
  | "sets-in-cartridge"
  | "unsafe"
  | null;

export interface CartridgeCheck {
  label: "A" | "B";
  issue: CartridgeIssue;
  message: string;
  result: RunResult | null;
  viscosityPas: number | null;
}

export interface TwoPartReport {
  a: CartridgeCheck;
  b: CartridgeCheck;
  combined: { experiment: Experiment; result: RunResult } | null;
  clogsNozzle: boolean;
  shot: ShotReport | null;
  shotsPerCartridge: number | null;
  headline: string;
}

function normalizedParts(parts: Part[]): Part[] {
  const positiveParts = parts.filter(
    (part) => Number.isFinite(part.pct) && part.pct > 0,
  );
  const total = positiveParts.reduce((sum, part) => sum + part.pct, 0);
  if (total <= 0) return [];
  return positiveParts.map((part) => ({
    id: part.id,
    pct: (part.pct / total) * 100,
  }));
}

function roundTo(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round((value + Number.EPSILON) * scale) / scale;
}

function ratioShares(ratio: TwoPartSetup): [number, number] {
  const ratioA = Number.isFinite(ratio.ratioA) ? Math.max(0, ratio.ratioA) : 0;
  const ratioB = Number.isFinite(ratio.ratioB) ? Math.max(0, ratio.ratioB) : 0;
  const ratioTotal = ratioA + ratioB;
  return ratioTotal > 0
    ? [ratioA / ratioTotal, ratioB / ratioTotal]
    : [0.5, 0.5];
}

export function combineAtTip(
  a: Experiment,
  bParts: Part[],
  ratio: TwoPartSetup,
): Experiment {
  const [shareA, shareB] = ratioShares(ratio);
  const combined: Part[] = [];
  const positions = new Map<string, number>();

  const addPart = (part: Part, share: number) => {
    const position = positions.get(part.id);
    if (position === undefined) {
      positions.set(part.id, combined.length);
      combined.push({ id: part.id, pct: part.pct * share });
    } else {
      combined[position].pct += part.pct * share;
    }
  };
  for (const part of normalizedParts(a.parts)) addPart(part, shareA);
  for (const part of normalizedParts(bParts)) addPart(part, shareB);
  // Both sides meet at the same moment, so nothing went in first. Calcium listed first would read as "added first".
  combined.sort((left, right) => Number(["cacl2", "caco3"].includes(left.id)) - Number(["cacl2", "caco3"].includes(right.id)));

  const rounded = combined.map((part) => ({
    ...part,
    pct: roundTo(part.pct, 2),
  }));
  const total = rounded.reduce((sum, part) => sum + part.pct, 0);
  if (rounded.length > 0 && total !== 100) {
    let largestIndex = 0;
    for (let index = 1; index < rounded.length; index += 1) {
      if (rounded[index].pct > rounded[largestIndex].pct) largestIndex = index;
    }
    rounded[largestIndex].pct = roundTo(
      rounded[largestIndex].pct + (100 - total),
      2,
    );
  }

  return {
    parts: rounded,
    conditions: { ...a.conditions, forming: "extrude-air" },
  };
}

function viscosityText(viscosityPas: number, locale: Locale): string {
  return plain(Number(viscosityPas.toPrecision(3)), locale);
}

function hasFastNetworkFormation(result: RunResult): boolean {
  return result.events.some((event) => {
    if (event.activity <= 0) return false;
    const reaction = REACTIONS.find((item) => item.id === event.id);
    return reaction !== undefined && reaction.network > 0;
  });
}

/** No strand dries faster than this, in seconds: what sets sooner was set by a reaction. */
const STRAND_DRIES_FASTEST_S = 20;
export function tipOutcome(
  result: RunResult,
  locale: Locale = DEFAULT_LOCALE,
): string {
  // A strand that set within seconds gelled at the tip, though by the end of the cure time it has dried to a solid.
  const gelledFirst = result.product === "solid" && holdsAfter(result) < STRAND_DRIES_FASTEST_S;
  if (
    (result.product === "gel" || result.product === "solution" || result.product === "nothing" || gelledFirst) &&
    holdsAfter(result) > 0 &&
    hasFastNetworkFormation(result)
  ) {
    return tr(locale, "bench.model.twoPart.tipOutcome");
  }
  return result.productLabel;
}

function checkCartridgeCore(
  label: "A" | "B",
  parts: Part[],
  conditions: Conditions,
  locale: Locale,
): CartridgeCheck {
  const positiveParts = parts.filter(
    (part) => Number.isFinite(part.pct) && part.pct > 0,
  );
  if (positiveParts.length === 0) {
    return {
      label,
      issue: "empty",
      message: tr(locale, "bench.model.twoPart.addIngredients", { label }),
      result: null,
      viscosityPas: null,
    };
  }

  const experiment: Experiment = {
    parts: positiveParts,
    conditions: { ...conditions, forming: "beaker" },
  };
  const result = simulate(experiment, locale);
  const viscosityPas = fluidFromMix(experiment, result, locale).viscosityPas;
  const check = (
    issue: CartridgeIssue,
    message: string,
  ): CartridgeCheck => ({
    label,
    issue,
    message,
    result,
    viscosityPas,
  });

  if (missingFrom(experiment).length > 0) {
    return check("no-liquid", tr(locale, "bench.model.shoot.missing"));
  }
  if (result.product === "dangerous") {
    return check("unsafe", tr(locale, "bench.model.twoPart.unsafe", { label }));
  }
  if (viscosityPas === null) {
    return check("no-liquid", tr(locale, "bench.model.twoPart.noLiquid", { label }));
  }

  const fastSettingProduct = ["gel", "solid", "clumps", "slime"].includes(
    result.product,
  );
  const fastNetworkReaction = hasFastNetworkFormation(result);
  if (
    holdsAfter(result) > 0 &&
    holdsAfter(result) <= 30 &&
    (fastSettingProduct || fastNetworkReaction)
  ) {
    return check(
      "sets-in-cartridge",
      tr(locale, "bench.model.twoPart.clogs", {
        label,
        time: fmtTime(holdsAfter(result), locale),
      }),
    );
  }

  return check(
    null,
    tr(locale, "bench.model.twoPart.staysLiquid", {
      viscosity: viscosityText(viscosityPas, locale),
    }),
  );
}

export function checkCartridge(
  label: "A" | "B",
  parts: Part[],
  conditions: Conditions,
  locale: Locale = DEFAULT_LOCALE,
): CartridgeCheck {
  return checkCartridgeCore(label, parts, conditions, locale);
}

export function clogsAtTip(
  setSeconds: number,
  setup: Pick<ShotSetup, "nozzleLengthMm" | "speedMs">,
): boolean {
  if (!Number.isFinite(setSeconds) || setSeconds <= 0) return false;
  const speed = setup.speedMs > 0 ? setup.speedMs : Number.EPSILON;
  const residenceSeconds = (setup.nozzleLengthMm / 1000) / speed;
  return setSeconds <= residenceSeconds;
}

function twoPartShootCore(
  a: Experiment,
  bParts: Part[],
  ratio: TwoPartSetup,
  setup: ShotSetup,
  locale: Locale,
): TwoPartReport {
  const aCheck = checkCartridge("A", a.parts, a.conditions, locale);
  const bCheck = checkCartridge("B", bParts, a.conditions, locale);
  if (aCheck.issue || bCheck.issue) {
    return {
      a: aCheck,
      b: bCheck,
      combined: null,
      clogsNozzle: false,
      shot: null,
      shotsPerCartridge: null,
      headline: aCheck.issue ? aCheck.message : bCheck.message,
    };
  }

  const experiment = combineAtTip(a, bParts, ratio);
  const run = simulate(experiment, locale);
  // At the tip the question is when the stream stops flowing. The set time of this report is that time, not the
  // time the strand needs to dry afterwards, and the note that tells the two apart has no place here.
  const twoTimes = run.holdsSeconds === undefined ? "" : tr(locale, "bench.model.warning.twoTimes", { first: fmtTime(run.holdsSeconds, locale), dry: fmtTime(run.setSeconds, locale) });
  const result: RunResult = { ...run, setSeconds: holdsAfter(run), holdsSeconds: undefined, warnings: run.warnings.filter(({ text }) => text !== twoTimes) };
  const combined = { experiment, result };
  const clogsNozzle = clogsAtTip(holdsAfter(result), setup);
  const predictedShot = shootTest(experiment, result, setup, locale, true);
  const shot = clogsNozzle ? null : predictedShot;
  const volumeMl = predictedShot.jet?.volumeMl;
  const [shareA, shareB] = ratioShares(ratio);
  const shotsPerCartridge =
    volumeMl && volumeMl > 0 && shareA > 0 && shareB > 0
      ? Math.min(
          setup.cartridgeMl / (volumeMl * shareA),
          setup.cartridgeMl / (volumeMl * shareB),
        )
      : null;

  if (clogsNozzle) {
    return {
      a: aCheck,
      b: bCheck,
      combined,
      clogsNozzle,
      shot,
      shotsPerCartridge,
      headline: tr(locale, "bench.model.twoPart.nozzleClog", {
        time: fmtTime(holdsAfter(result), locale),
      }),
    };
  }

  const combinationHeadline =
    holdsAfter(result) > 0
      ? tr(locale, "bench.model.twoPart.combinesSets", {
          time: fmtTime(holdsAfter(result), locale),
        })
      : tr(locale, "bench.model.twoPart.combinesNoSet");
  return {
    a: aCheck,
    b: bCheck,
    combined,
    clogsNozzle,
    shot,
    shotsPerCartridge,
    headline: `${combinationHeadline} ${predictedShot.headline}`,
  };
}

export function twoPartShoot(
  a: Experiment,
  bParts: Part[],
  ratio: TwoPartSetup,
  setup: ShotSetup,
  locale: Locale = DEFAULT_LOCALE,
): TwoPartReport {
  return twoPartShootCore(a, bParts, ratio, setup, locale);
}

/**
 * How many parts a stored cartridge B holds, for comparing with how many could be read back. Its parts are a list,
 * so this counts the list: counting it as the keys of an object gave no number, and then every load of the shoot
 * test put the stored text aside as if it were damaged.
 */
export function storedCartridgeBCount(stored: unknown): number {
  const parts = typeof stored === "object" && stored !== null ? (stored as { parts?: unknown }).parts : undefined;
  return Array.isArray(parts) ? parts.length : NaN;
}

export function parseStoredCartridgeB(raw: unknown): Part[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const parts: Part[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const part = entry as Partial<Part>;
    if (
      typeof part.id !== "string" ||
      !benchById[part.id] ||
      typeof part.pct !== "number" ||
      !Number.isFinite(part.pct) ||
      part.pct < 0 ||
      part.pct > 100 ||
      seen.has(part.id)
    ) {
      continue;
    }
    seen.add(part.id);
    parts.push({ id: part.id, pct: part.pct });
  }
  return parts;
}
