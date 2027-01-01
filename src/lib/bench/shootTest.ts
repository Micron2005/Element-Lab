import { isGasElement } from "./elementIngredients";
import { holdsAfter, simulate } from "./simulate";
import { looseState } from "./state";
import { benchById, missingFrom } from "./library";
import { jet } from "../physics";
import type { Experiment, RunResult } from "./types";
import { DEFAULT_LOCALE, fixed, tr, type Locale } from "../i18n";

export const LAUNCH_HEIGHT_M = 1.5;

export interface ShotSetup {
  nozzleMm: number;
  speedMs: number;
  distanceM: number;
  nozzleLengthMm: number;
  cartridgeMl: number;
}

export const DEFAULT_SHOT: ShotSetup = {
  nozzleMm: 0.5,
  speedMs: 20,
  distanceM: 10,
  nozzleLengthMm: 5,
  cartridgeMl: 30,
};

export interface MixFluid {
  densityKgM3: number;
  viscosityPas: number | null;
  surfaceTensionNm: number;
  solidsFraction: number;
  setSeconds: number;
  notes: string[];
}

export type ShotVerdict =
  | "shoots"
  | "breaks-up"
  | "falls-short"
  | "too-thick"
  | "sets-in-cartridge"
  | "nothing-to-shoot"
  | "unsafe";

export interface ShotReport {
  fluid: MixFluid;
  jet: ReturnType<typeof jet> | null;
  verdict: ShotVerdict;
  headline: string;
  notes: string[];
  holdsKg: number | null;
}

export function formatBar(pressureBar: number, locale: Locale = DEFAULT_LOCALE): string {
  if (pressureBar >= 1e6) {
    return `${Number((pressureBar / 1e6).toPrecision(3)).toLocaleString(locale === "es" ? "es" : "en-US")} ${tr(locale, "bench.model.shoot.million")}`;
  }
  // C9-16: Spanish leaves four-digit numbers ungrouped ("6623"), which read oddly beside the "1.000 bar" of the
  // same sentence. Group every thousand, as the sentence does.
  const whole = String(Math.round(pressureBar));
  return locale === "es" ? whole.replace(/\B(?=(\d{3})+$)/g, ".") : Math.round(pressureBar).toLocaleString("en-US");
}

/**
 * How many parts in 100 of a dissolved polymer make the liquid ten times thicker, as it flows fast through a nozzle.
 * There long chains line up and the liquid runs far thinner than at rest (2 parts of alginate: a few Pa·s at rest,
 * some hundredths of a Pa·s in a jet). All from memory, good to the order of magnitude: 10 parts of PVA in water
 * about 0.3 Pa·s (the rule for everything not named here); warm gelatin is a loose coil (10 parts about 0.02 Pa·s,
 * 30 parts a few Pa·s); whey and soy proteins are compact balls (20 parts about 0.01 Pa·s); alginate, chitosan and
 * hyaluronic acid are long stiff charged chains (2 parts about 0.02 Pa·s, 4 parts about 0.4, 8 parts a paste no
 * pump of this test fires); latex is a milk of rubber droplets, not dissolved chains (the 60 % concentrate about 0.1 Pa·s).
 */
export const THICKENS: Record<string, number> = {
  gelatin: 8, "whey-protein": 20, "soy-protein": 20, alginate: 1.5, chitosan: 1.5, "hyaluronic-acid": 1.5, latex: 30,
};
export const THICKENS_OTHERWISE = 4;
/** A protein cut to short pieces by an enzyme thickens like a syrup of small molecules, not like a chain. */
export const DIGESTED_THICKENS = 25;
/**
 * Water is 0.890 mPa·s at 25 °C, the Bench's room, 0.653 at 40 °C and 0.467 at 60 °C (CRC Handbook), so 0.73 and
 * 0.52 times as thick. A watery mix follows it. An oven's heat is not the cartridge's: that mix is shot at room temperature.
 */
const ROOM_C = 25;
export function warmthFactor(experiment: Experiment): number {
  const { tempC, forming } = experiment.conditions;
  if (forming === "heat-cure" || !Number.isFinite(tempC)) return 1;
  const kelvin = Math.max(0, Math.min(100, tempC)) + 273.15;
  return Math.exp(1900 * (1 / kelvin - 1 / (ROOM_C + 273.15)));
}
/**
 * From about the thickness of honey (5 to 10 Pa·s; from memory) a dropped liquid lands as a blob and flows flat: it
 * does not splash. It is also below the thickness from which the test's usual shot "won't fire" (about 8 Pa·s), so
 * the two tests do not say "won't fire" and "splashes" of one mix.
 */
export const SPLATS_FROM_PAS = 5;

/** Grams that go into one gram of cold water. The rest stays behind as grains. */
const DISSOLVES: Record<string, number> = {
  nacl: 0.36, kcl: 0.34, cacl2: 0.75, fecl3: 0.9, zncl2: 4, cuso4: 0.32, "sodium-citrate": 0.7, borax: 0.05, "sodium-bicarbonate": 0.1,
  "sodium-hydroxide": 1.1, "citric-acid": 1.5, sorbitol: 2.3, dopamine: 0.6, genipin: 0.01, glutaraldehyde: 1, "hydrogen-peroxide": 1,
};
/** Splits what is neither liquid nor polymer into what dissolves and what stays as grains. */
function grains(part: KnownPart, water: number): number {
  const { category, viscosityPas, id } = part.ingredient;
  if (viscosityPas !== undefined || category === "polymer" || category === "protein" || category === "enzyme" || category === "solvent") return 0;
  if (category === "element" || category === "filler" || id === "caco3" || id === "zno" || id === "sulfur") return part.weight;
  return Math.max(0, part.weight - water * (DISSOLVES[id] ?? 1));
}

interface KnownPart {
  weight: number;
  pct: number;
  ingredient: (typeof benchById)[string];
}

function knownParts(experiment: Experiment): KnownPart[] {
  const parts = experiment.parts.flatMap((part) => {
    const ingredient = benchById[part.id];
    if (!ingredient || !Number.isFinite(part.pct) || part.pct <= 0 || isGasElement(part.id)) return [];
    return [{ ingredient, pct: part.pct, weight: 0 }];
  });
  const total = parts.reduce((sum, part) => sum + part.pct, 0);
  if (total <= 0) return [];
  return parts.map((part) => ({
    ...part,
    weight: part.pct / total,
    pct: (part.pct / total) * 100,
  }));
}

export function fluidFromMix(
  experiment: Experiment,
  result: RunResult,
  locale: Locale = DEFAULT_LOCALE,
): MixFluid {
  const parts = knownParts(experiment);
  const notes: string[] = [];
  const inverseDensity = parts.reduce((sum, part) => {
    const density = part.ingredient.density > 0 ? part.ingredient.density : 1;
    return sum + part.weight / density;
  }, 0);
  const densityKgM3 = inverseDensity > 0 ? 1000 / inverseDensity : 1000;
  const liquids = parts.filter(
    (part) =>
      part.ingredient.viscosityPas !== undefined &&
      Number.isFinite(part.ingredient.viscosityPas) &&
      part.ingredient.viscosityPas > 0,
  );
  const liquidWeight = liquids.reduce((sum, part) => sum + part.weight, 0);
  const hasNonLiquidPolymerOrProtein = parts.some(
    (part) =>
      part.ingredient.viscosityPas === undefined &&
      (part.ingredient.category === "polymer" ||
        part.ingredient.category === "protein"),
  );

  let viscosityPas: number | null = null;
  if (liquidWeight > 0) {
    const logViscosity = liquids.reduce(
      (sum, part) =>
        sum + part.weight * Math.log(part.ingredient.viscosityPas as number),
      0,
    );
    viscosityPas = Math.exp(logViscosity / liquidWeight);
    // C9-10: the thickness goes by the run. What an enzyme has cut is no long chain any more, a warm liquid is
    // thinner than a cold one, and a coiled, a balled-up and a stiff chain do not thicken alike.
    const digestion = result.events.find((event) => event.id === "protease-digestion" && event.status !== "blocked");
    const cut = digestion ? Math.max(0, Math.min(1, digestion.activity * (digestion.progress ?? 1))) : 0;
    const decades = parts.reduce((sum, part) => {
      const { category, id } = part.ingredient;
      if (part.ingredient.viscosityPas !== undefined || (category !== "polymer" && category !== "protein")) return sum;
      const whole = part.pct / (THICKENS[id] ?? THICKENS_OTHERWISE);
      return sum + (category === "protein" ? whole * (1 - cut) + (part.pct / DIGESTED_THICKENS) * cut : whole);
    }, 0);
    viscosityPas *= 10 ** decades * warmthFactor(experiment);

    const water = parts.reduce((sum, part) => sum + (part.ingredient.category === "solvent" || part.ingredient.id === "acetic-acid" ? part.weight : 0), 0);
    const dissolved = parts.reduce((sum, part) => sum + (part.ingredient.viscosityPas === undefined && part.ingredient.category !== "polymer" && part.ingredient.category !== "protein" ? part.weight - grains(part, water) : 0), 0);
    // Syrup and brine are thicker than water: a 70% sorbitol syrup about a hundred times.
    if (dissolved > 0 && water > 0) viscosityPas *= 10 ** (4 * (dissolved / (dissolved + water)) ** 2);

    const { fraction: fillerFraction, massFraction: fillerMassFraction } =
      parts.reduce(
        (sum, part) => {
          const loose = grains(part, water);
          if (loose <= 0) return sum;
          const density =
            part.ingredient.density > 0 ? part.ingredient.density : 1;
          return {
            fraction:
              sum.fraction +
              loose * (densityKgM3 / (density * 1000)),
            massFraction: sum.massFraction + loose,
          };
        },
        { fraction: 0, massFraction: 0 },
      );
    if (fillerFraction >= 0.6 || fillerMassFraction >= 0.6) {
      viscosityPas = null;
      notes.push(tr(locale, "bench.model.shoot.tooMuchFiller"));
    } else {
      viscosityPas *= (1 - fillerFraction / 0.64) ** -1.6;
    }
    if (viscosityPas !== null && result.product === "slime") {
      viscosityPas *= 100;
      notes.push(tr(locale, "bench.model.shoot.boraxPutty"));
    }
    if (viscosityPas !== null) viscosityPas = Math.min(1e5, viscosityPas);
    if (
      viscosityPas !== null &&
      viscosityPas > 1 &&
      (hasNonLiquidPolymerOrProtein || result.product === "slime")
    ) {
      notes.push(
        tr(locale, "bench.model.shoot.estimate"),
      );
    }
  } else {
    notes.push(tr(locale, "bench.model.shoot.noLiquid"));
  }

  const surfaceTensionNm =
    liquidWeight > 0
      ? liquids.reduce(
          (sum, part) =>
            sum +
            part.weight * (part.ingredient.surfaceTensionNm ?? 0.072),
          0,
        ) / liquidWeight
      : 0.072;
  const hasProtein = parts.some(
    (part) => part.ingredient.category === "protein" && part.pct > 0.5,
  );
  const adjustedSurfaceTension = hasProtein
    ? Math.max(0.03, 0.75 * surfaceTensionNm)
    : surfaceTensionNm;
  if (hasProtein) notes.push(tr(locale, "bench.model.shoot.proteinSurface"));

  const volatileFraction = parts.reduce(
    (sum, part) => sum + (part.ingredient.volatile ? part.weight : 0),
    0,
  );

  return {
    densityKgM3,
    viscosityPas,
    surfaceTensionNm: adjustedSurfaceTension,
    solidsFraction: Math.max(0, Math.min(1, 1 - volatileFraction)),
    // What matters in flight is when the stream stops being a liquid, not when the piece has dried.
    setSeconds: holdsAfter(result),
    notes,
  };
}

function report(
  fluid: MixFluid,
  verdict: ShotVerdict,
  headline: string,
  notes: string[],
): ShotReport {
  return { fluid, jet: null, verdict, headline, notes, holdsKg: null };
}

function shootTestCore(
  experiment: Experiment,
  result: RunResult,
  setup: ShotSetup,
  locale: Locale,
  atTip: boolean,
): ShotReport {
  const fluid = fluidFromMix(experiment, result, locale);
  const parts = knownParts(experiment);
  // What is left without it is another mix.
  if (missingFrom(experiment).length > 0) return report(fluid, "nothing-to-shoot", tr(locale, "bench.model.shoot.missing"), []);
  if (result.product === "dangerous") {
    return report(
      fluid,
      "unsafe",
      tr(locale, "bench.model.shoot.unsafe"),
      result.warnings.filter((warning) => warning.level === "bad").map((warning) => warning.text),
    );
  }

  const hasLiquid = parts.some((part) => part.ingredient.viscosityPas !== undefined);
  const hasSolids = parts.some(
    (part) => part.ingredient.category !== "solvent",
  );
  if (parts.length === 0 || (!hasLiquid && !hasSolids)) {
    return report(fluid, "nothing-to-shoot", tr(locale, "bench.model.shoot.nothing"), fluid.notes);
  }
  if (fluid.viscosityPas === null) {
    return report(
      fluid,
      "too-thick",
      tr(locale, "bench.model.shoot.dry"),
      fluid.notes,
    );
  }
  if (looseState(experiment) === "frozen") {
    return report(fluid, "too-thick", tr(locale, "bench.model.shoot.frozen"), fluid.notes);
  }
  // It waits in a closed cartridge before anyone shoots it: no bath and no air in there.
  const waiting = atTip ? null : simulate({ ...experiment, conditions: { ...experiment.conditions, forming: "beaker", bathId: undefined, atmosphere: "nitrogen" } }, locale);
  if (
    waiting &&
    ["gel", "solid", "clumps"].includes(waiting.product) &&
    waiting.setSeconds > 0 &&
    waiting.setSeconds <= 30
  ) {
    return report(
      fluid,
      "sets-in-cartridge",
      tr(locale, "bench.model.shoot.setsCartridge", { seconds: fixed(waiting.setSeconds, 1, locale) }),
      [
        ...fluid.notes,
        tr(locale, "bench.model.shoot.formingHint"),
      ],
    );
  }

  const j = jet({
    ...setup,
    viscosityPas: fluid.viscosityPas,
    densityKgM3: fluid.densityKgM3,
    surfaceTensionNm: fluid.surfaceTensionNm,
    solidsFraction: fluid.solidsFraction,
    cureSeconds: fluid.setSeconds > 0 ? fluid.setSeconds : Infinity,
  });
  const notes = [...fluid.notes];
  // A gel keeps its water, so it stays as thick as the nozzle. A liquid holds nothing.
  const acrossMm = ["gel", "slime", "adhesive"].includes(result.product) ? setup.nozzleMm : j.dryDiameterMm;
  const holdsKg = result.tensileMPa > 0 && !["solution", "nothing", "clumps"].includes(result.product)
    ? (result.tensileMPa * 1e6 * Math.PI * (acrossMm / 2000) ** 2) / 9.81
    : null;
  if (j.pressureBar > 1000) {
    let low = 0;
    let high = setup.speedMs;
    const pressureAt = (speedMs: number) =>
      jet({
        ...setup,
        speedMs,
        viscosityPas: fluid.viscosityPas as number,
        densityKgM3: fluid.densityKgM3,
        surfaceTensionNm: fluid.surfaceTensionNm,
        solidsFraction: fluid.solidsFraction,
        cureSeconds: fluid.setSeconds > 0 ? fluid.setSeconds : Infinity,
      }).pressureBar;
    if (pressureAt(low) <= 1000) {
      for (let iteration = 0; iteration < 40; iteration += 1) {
        const middle = (low + high) / 2;
        if (pressureAt(middle) <= 1000) low = middle;
        else high = middle;
      }
    }
    const speedNote =
      low >= 0.1
        ? tr(locale, "bench.model.shoot.maxSpeed", { speed: fixed(low, 1, locale) })
        : tr(locale, "bench.model.shoot.noSpeed");
    return {
      fluid,
      jet: j,
      verdict: "too-thick",
      headline: tr(locale, "bench.model.shoot.pressureCap", { pressure: formatBar(j.pressureBar, locale) }),
      notes: [
        ...notes,
        speedNote,
        tr(locale, "bench.model.shoot.nozzleHint"),
      ],
      holdsKg,
    };
  }

  const fallsShort = j.dropM > LAUNCH_HEIGHT_M;
  const landingS = fallsShort
    ? Math.min(
        j.flightS,
        Math.sqrt((2 * LAUNCH_HEIGHT_M) / 9.81),
      )
    : j.flightS;
  if (fluid.setSeconds > 0 && fluid.setSeconds <= landingS) {
    notes.push(tr(locale, "bench.model.shoot.setsBefore"));
  } else if (result.nothingToSet) {
    notes.push(tr(locale, "bench.model.shoot.gumLanding"));
  } else if (fluid.setSeconds === 0) {
    notes.push(tr(locale, "bench.model.shoot.liquidLanding"));
  } else if (fallsShort) {
    notes.push(tr(locale, "bench.model.shoot.wetGround"));
  } else {
    notes.push(tr(locale, "bench.model.shoot.wetTarget"));
  }
  notes.push(
    j.pressureBar < 5
      ? tr(locale, "bench.model.shoot.handPump")
      : j.pressureBar < 60
        ? tr(locale, "bench.model.shoot.cartridgeRange")
        : tr(locale, "bench.model.shoot.cartridgeBeyond"),
  );
  notes.push(tr(locale, "bench.model.shoot.minimumSpeed", { speed: fixed(j.minSpeed, 1, locale) }));

  if (fallsShort) {
    const groundM = Math.min(
      setup.distanceM,
      setup.speedMs * Math.sqrt((2 * LAUNCH_HEIGHT_M) / 9.81),
    );
    return {
      fluid,
      jet: j,
      verdict: "falls-short",
      headline: tr(locale, "bench.model.shoot.fallsShort", {
        ground: fixed(groundM, 1, locale), target: setup.distanceM,
      }),
      notes,
      holdsKg,
    };
  }
  if (!j.staysIntact) {
    return {
      fluid,
      jet: j,
      verdict: "breaks-up",
      headline: tr(locale, "bench.model.shoot.breakup", { distance: fixed(j.breakupM, 1, locale) }),
      notes,
      holdsKg,
    };
  }
  return {
    fluid,
    jet: j,
    verdict: "shoots",
    headline: tr(locale, "bench.model.shoot.reachesTarget"),
    notes,
    holdsKg,
  };
}

export function shootTest(
  experiment: Experiment,
  result: RunResult,
  setup: ShotSetup,
  locale: Locale = DEFAULT_LOCALE,
  /** Two cartridges that only meet at the nozzle: nothing can set earlier. */
  atTip = false,
): ShotReport {
  return shootTestCore(experiment, result, setup, locale, atTip);
}
