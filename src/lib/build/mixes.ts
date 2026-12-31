import { benchById } from "../bench/library";
import { DEFAULT_SHOT, fluidFromMix, shootTest } from "../bench/shootTest";
import { holdsAfter, simulate } from "../bench/simulate";
import type { RunResult } from "../bench/types";
import { CASTING_ALLOWANCE, isMaterial, MATERIALS, type Family, type Grade, type MaterialId } from "./materials";
import { withTried } from "./tried";
import { msg, type Design, type Making, type Msg, type Part, type SavedMix } from "./types";

export const MIX = "mix:";
const results = new WeakMap<SavedMix, RunResult>();

/** Lends the Bench a mix's own custom ingredients for one calculation. Two mixes may use the same id for different things. */
function withOwn<T>(mix: Pick<SavedMix, "custom">, work: () => T): T {
  const before = mix.custom.map((item) => [item.id, benchById[item.id]] as const);
  for (const item of mix.custom) benchById[item.id] = item;
  try {
    return work();
  } finally {
    for (const [id, item] of before) {
      if (item) benchById[id] = item;
      else delete benchById[id];
    }
  }
}

/** A saved mix brings its own custom ingredients, so it still works on another device. */
export function runMix(mix: SavedMix): RunResult {
  const known = results.get(mix);
  if (known) return known;
  const result = withOwn(mix, () => simulate(mix.experiment));
  results.set(mix, result);
  return result;
}

/** A mix that has lost an ingredient is a different mix, so nothing is worked out from what is left. */
const incomplete = (mix: SavedMix): boolean =>
  Boolean(mix.dropped?.length) || mix.experiment.parts.some((part) => !mix.custom.some((item) => item.id === part.id) && !benchById[part.id]);

export const mixById = (design: Design, id: string): SavedMix | undefined =>
  id.startsWith(MIX) ? design.mixes.find((mix) => mix.id === id.slice(MIX.length)) : undefined;

/** Why a Bench result cannot be used as a solid, or null when it can. */
export function whyNotMaterial(result: RunResult): Msg | null {
  if (result.product === "dangerous") return msg("build.mix.unsafe");
  if (result.product === "fiber" || result.product === "film" || result.product === "adhesive") return msg(`build.mix.${result.product}`);
  if (result.product !== "solid") return msg("build.mix.notSolid");
  return result.tensileMPa > 0 ? null : msg("build.mix.noStrength");
}

export interface Fluid {
  id: string;
  name: Msg;
  densityKgM3: number;
  viscosityPas: number | null;
  surfaceTensionNm: number;
  solidsFraction: number;
  parts: { id: string; pct: number }[];
  /** Why it cannot be sprayed at all. */
  blocked?: Msg;
}

const plain = (id: string, densityKgM3: number, viscosityPas: number, surfaceTensionNm: number, parts: Fluid["parts"]): Fluid => ({
  id: `plain:${id}`, name: msg(`build.fluid.${id}`), densityKgM3, viscosityPas, surfaceTensionNm, solidsFraction: 1, parts,
});
/** Everyday liquids at 20 °C, rounded from standard tables. */
export const PLAIN_FLUIDS: Fluid[] = [
  plain("water", 998, 0.001, 0.0728, [{ id: "water", pct: 100 }]),
  plain("alcohol", 789, 0.0012, 0.0224, [{ id: "ethanol", pct: 100 }]),
  plain("oil", 915, 0.07, 0.032, [{ id: "oil", pct: 100 }]),
  plain("glycerine", 1260, 1.4, 0.063, [{ id: "glycerol", pct: 100 }]),
];

export function whyNotFluid(mix: Pick<SavedMix, "experiment" | "custom">, result: RunResult): Msg | null {
  const { verdict } = shootTest(mix.experiment, result, DEFAULT_SHOT);
  if (verdict === "unsafe") return msg("build.mix.unsafe");
  if (verdict === "nothing-to-shoot") return msg("build.mix.empty");
  if (verdict === "sets-in-cartridge") return msg("build.mix.setsInside", { seconds: holdsAfter(result) });
  return fluidFromMix(mix.experiment, result).viscosityPas === null ? msg("build.mix.noThickness") : null;
}

export function fluidById(design: Design, id: string): Fluid | null {
  const mix = mixById(design, id);
  if (!mix) return PLAIN_FLUIDS.find((fluid) => fluid.id === id) ?? null;
  if (mix.use !== "fluid") return null;
  const result = runMix(mix);
  const { densityKgM3, viscosityPas, surfaceTensionNm, solidsFraction } = withOwn(mix, () => fluidFromMix(mix.experiment, result));
  const total = mix.experiment.parts.reduce((sum, part) => sum + Math.max(0, part.pct), 0) || 1;
  const blocked = incomplete(mix) ? msg("build.mix.incomplete") : withOwn(mix, () => whyNotFluid(mix, result));
  return {
    id, name: msg("build.plainText", { text: mix.name }), densityKgM3, viscosityPas, surfaceTensionNm, solidsFraction,
    parts: mix.experiment.parts.map((part) => ({ id: part.id, pct: (Math.max(0, part.pct) / total) * 100 })),
    ...(blocked ? { blocked } : {}),
  };
}

export interface Stock {
  known?: MaterialId;
  name: Msg;
  family: Family;
  density: number | null;
  costPerKg: number | null;
  softC: number | null;
  /** null: nobody has measured it, so a test with a lasting force cannot answer. */
  longTerm: number | null;
  longTermGuess: boolean;
  grade: Grade;
  /** What was measured on a real strip instead of looked up. */
  tried?: { strength: boolean; layers: boolean; bends: boolean };
  colour: string;
}

/** Something that stretches by more than half before it breaks acts like rubber, and the formulas are for stiff things. */
const STRETCHY_PCT = 50;

export const canMake = (material: string, making: Making): boolean =>
  isMaterial(material) ? Boolean(MATERIALS[material].makings[making]) : making === "moulded";
export const makingsOf = (material: string): Making[] => (["printed", "cut", "moulded"] as const).filter((making) => canMake(material, making));

/** What printed layers of this material hold each other with, as a whole percentage of its strength along them: its own figure, 76 for ABS. */
export const layerPercent = (stock: Pick<Stock, "grade">): number => Math.round((100 * stock.grade.across) / Math.max(stock.grade.along, 1e-9));

/** The numbers for a part's material, made the way the part says, and from a real strip of it if one was tried. Null when it no longer exists. */
export function stockOf(design: Design, part: Pick<Part, "material" | "making">, careful = false): Stock | null {
  const book = bookStock(design, part);
  return book && withTried(design, part, book, careful);
}
/** The same from data sheets alone. */
export function bookStock(design: Design, part: Pick<Part, "material" | "making">): Stock | null {
  const allowance = part.making === "moulded" ? CASTING_ALLOWANCE : 1;
  if (isMaterial(part.material)) {
    const material = MATERIALS[part.material];
    const grade = material.makings[part.making];
    if (!grade) return null;
    return {
      known: material.id, name: msg(`build.material.${grade.swap ?? material.id}`), family: material.family, density: material.density,
      costPerKg: material.costPerKg, softC: material.softC, longTerm: material.longTerm, longTermGuess: material.longTermGuess, colour: material.colour,
      grade: { ...grade, along: grade.along * allowance, across: grade.across * allowance },
    };
  }
  const mix = mixById(design, part.material);
  if (!mix || mix.use !== "material" || part.making !== "moulded" || incomplete(mix)) return null;
  const result = runMix(mix);
  if (whyNotMaterial(result)) return null;
  const strength = result.tensileMPa * allowance;
  return {
    name: msg("build.plainText", { text: mix.name }), family: result.elongationPct > STRETCHY_PCT ? "rubbery" : "plastic", density: null, costPerKg: result.costPerKg, softC: null, longTerm: null, longTermGuess: false,
    grade: { along: strength, across: strength, stiffnessGPa: null, minWall: 1, sources: [] }, colour: "#c79be0",
  };
}
