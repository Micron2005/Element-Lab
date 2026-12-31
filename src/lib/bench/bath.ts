import { ALGINIC_PKA, alginicAcid, DEFAULT_CONDITIONS, effectivePH } from "./conditions";
import { benchById } from "./library";
import { solutionSolvents, WATERY } from "./solvents";
import type { Experiment } from "./types";

/**
 * What a bath does to a jet pushed into it (C10-2). The general rule of wet spinning: a jet sets where the bath is a
 * liquid in which its polymer does not dissolve, because the two liquids swap by diffusion and the polymer is left
 * with nothing to stay dissolved in (Ziabicki, "Fundamentals of Fibre Formation", 1976; from memory). For polymers
 * that only dissolve at some pH, the pH of the bath counts, not that of the pot.
 */
export const ALCOHOL_BATHS: readonly string[] = ["ethanol", "methanol"];
/** A bath of something solid is that solid dissolved in water. The model takes 5 parts in 100 (about 1.25 mol/L of lye, 0.86 mol/L of salt). */
export const BATH_SOLID_PCT = 5;
/** From about this pH a bath has base enough to take the acid out of a sour jet. */
export const BATH_BASE_FROM_PH = 8;
/** Casein and soy protein curdle below this pH (they lose their charge near pH 4.6). */
export const CURD_BELOW_PH = 5.2;
/** Salt baths that take collagen out of its liquid. */
const SALTS_OUT_COLLAGEN: readonly string[] = ["nacl", "kcl"];
const ION_BATHS: readonly string[] = ["cacl2", "caco3", "fecl3", "zncl2", "cuso4"];

/** The kinds of ingredient that can be a bath: salts and acids or bases (taken as dissolved in water) and liquids. */
export const isBathCategory = (category: string | undefined): boolean => ["salt", "solvent", "acid-base"].includes(category ?? "");
/** What can be chosen as a bath. One rule for the page's list, the search and a run that is opened from a link or from storage. */
export const canBeBath = (id: string): boolean => isBathCategory(benchById[id]?.category);

export type BathKind = "alcohol" | "watery" | "solvent";
/** Alcohol, water with or without something dissolved in it, or one of the two strong solvents. Undefined: a liquid the model does not know. */
export function bathKind(bathId: string): BathKind | undefined {
  const ingredient = benchById[bathId];
  if (!ingredient) return undefined;
  if (ALCOHOL_BATHS.includes(bathId)) return "alcohol";
  if (bathId === "hfip" || bathId === "formic-acid") return "solvent";
  if (bathId === "water" || ["salt", "acid-base"].includes(ingredient.category)) return "watery";
  return undefined;
}
/** The pH of a watery bath: that of the liquid itself, or of 5 parts of the solid in 95 of water. 7 for anything else. */
export function bathPH(bathId: string): number {
  if (bathKind(bathId) !== "watery" || bathId === "water") return 7;
  const parts = WATERY.includes(bathId) ? [{ id: bathId, pct: 100 }] : [{ id: bathId, pct: BATH_SOLID_PCT }, { id: "water", pct: 100 - BATH_SOLID_PCT }];
  return effectivePH({ parts, conditions: DEFAULT_CONDITIONS });
}

/** Baths that are liquids as they stand, though the library lists them with the acids. */
const LIQUID_ACIDS: readonly string[] = ["acetic-acid", "formic-acid"];
/**
 * The bath as a mix (C11-1): a liquid as it stands, a solid as BATH_SOLID_PCT parts in water. The hazard of making a
 * thread, the clash rules and the water-reactive rules all read the bath through this, so they see the same bath.
 */
export function bathParts(bathId: string): { id: string; pct: number }[] {
  const ingredient = benchById[bathId];
  if (!ingredient) return [];
  if (bathId === "water" || ingredient.category === "solvent" || LIQUID_ACIDS.includes(bathId)) return [{ id: bathId, pct: 100 }];
  return [{ id: bathId, pct: BATH_SOLID_PCT }, { id: "water", pct: 100 - BATH_SOLID_PCT }];
}
/** The bath a run pushes its jet into, if it does and the model knows it. */
export function bathOfRun(experiment: Pick<Experiment, "conditions">): string | undefined {
  const { forming, bathId } = experiment.conditions;
  return forming === "extrude-bath" && bathId && benchById[bathId] ? bathId : undefined;
}
/** How much water the jet meets in its bath, in parts of 100 of the bath. The dilute acetic acid of the library is mostly water. */
export function bathWaterPct(bathId: string | undefined): number {
  if (!bathId) return 0;
  if (bathId === "acetic-acid") return 100;
  return bathParts(bathId).find((part) => part.id === "water")?.pct ?? 0;
}

/** Above this pH a bath is strong lye. */
const STRONG_LYE_FROM_PH = 12;
export type BathHow = "nonsolvent" | "base" | "curd" | "alginicAcid" | "saltOut" | "fibrils" | "folded";
/**
 * `known` is how well the route is known to make a thread: 2 a standard way of making that fibre, 1 published or
 * known to set but with no strength of a thread that the model could use, 0 only what the solubility rule says.
 * `by` names where the result reports it: the bath's own line, or the line of the polymer's own rule.
 */
export type BathVerdict =
  | { sets: true; how: BathHow; known: 0 | 1 | 2; by: "bath" | "own" }
  | { sets: false; why: "dissolves" | "unknown" | "noBase" | "own"; by: "bath" | "own" };

/**
 * How well each non-solvent route is known (see BathVerdict). Sources, all from memory unless said otherwise:
 * - silk into methanol or ethanol: Um et al., Int. J. Biol. Macromol. 34, 2004 (the way regenerated silk is spun).
 * - PVA into methanol: the gel spinning of polyvinyl alcohol (Sakurada, "Polyvinyl Alcohol Fibers", 1985).
 * - nylon 6,6 in formic acid into water: the phase inversion by which nylon membranes are made.
 * - zein in alcohol into water: zein dissolves in 60 to 90 % alcohol and comes out as water is added (the antisolvent method).
 * - gelatin, collagen, alginate and hyaluronic acid come out of water in alcohol: it is how they are purified; threads
 *   of gelatin and collagen have been spun into alcohol or acetone baths.
 */
const NONSOLVENT_KNOWN: Record<string, Partial<Record<BathKind, 0 | 1 | 2>>> = {
  "spider-silk": { alcohol: 2 },
  "silk-fibroin": { alcohol: 2 },
  pva: { alcohol: 2 },
  nylon66: { watery: 2, alcohol: 1 },
  zein: { watery: 1 },
  gelatin: { alcohol: 1 },
  collagen: { alcohol: 1 },
  alginate: { alcohol: 1 },
  "hyaluronic-acid": { alcohol: 1 },
};

/**
 * What this bath does to one chain former of the dope. `potPH` is the pH of the dope, `silkFolded` whether its silk
 * has folded into β-sheets (the silk rule says). Other sources, from memory:
 * - chitosan in dilute acetic acid into sodium hydroxide: East and Qin, J. Appl. Polym. Sci. 50, 1773 (1993), the
 *   standard way chitosan fibre is spun. Bicarbonate also sets it, more slowly (it is used to gel chitosan).
 * - casein into an acid bath: Ferretti's casein fibre (Lanital, 1935), an alkaline dope into acid with salt in it.
 * - alginate below pH 3.5: alginic acid gels (Draget, Skjåk-Bræk and Smidsrød, Carbohydr. Polym. 25, 31, 1994).
 * - collagen: salted out of acid by about 0.7 mol/L sodium chloride (the classical purification); threads pushed
 *   into a neutral buffer, where the chains gather into fibrils (Kato and Silver, Biomaterials 11, 169, 1990).
 */
export function bathVerdict(id: string, bathId: string, potPH: number, silkFolded: boolean): BathVerdict {
  const kind = bathKind(bathId);
  const ph = bathPH(bathId);
  // Rubber in water has its own rule (acid, calcium or alcohol clots it).
  if (id === "latex") return { sets: false, why: "own", by: "own" };
  if (id === "alginate" && ION_BATHS.includes(bathId)) return { sets: false, why: "own", by: "own" };
  if (id === "chitosan" && kind === "watery") {
    if (bathId === "sodium-citrate") return { sets: false, why: "own", by: "own" };
    return ph >= BATH_BASE_FROM_PH ? { sets: true, how: "base", known: ph >= 12 ? 2 : 1, by: "own" } : { sets: false, why: "noBase", by: "own" };
  }
  if (!kind) return { sets: false, why: "unknown", by: "bath" };
  if (kind === "watery") {
    // Calcium and the other metal salts clot casein and soy in their own ways (cheese, tofu): the model has no rule
    // for a thread made so, and says that instead of "it dissolves".
    if (["casein", "soy-protein"].includes(id) && ION_BATHS.includes(bathId)) return { sets: false, why: "unknown", by: "bath" };
    if (["casein", "soy-protein"].includes(id) && ph < CURD_BELOW_PH && potPH >= CURD_BELOW_PH) return { sets: true, how: "curd", known: 1, by: "own" };
    if (id === "alginate" && ph < ALGINIC_PKA) return { sets: true, how: "alginicAcid", known: 1, by: "bath" };
    if (id === "collagen" && SALTS_OUT_COLLAGEN.includes(bathId)) return { sets: true, how: "saltOut", known: 1, by: "bath" };
    // Strong lye swells collagen and breaks it down: no verdict there.
    if (id === "collagen" && ph > STRONG_LYE_FROM_PH) return { sets: false, why: "unknown", by: "bath" };
    if (id === "collagen" && ph >= BATH_BASE_FROM_PH && potPH < 5) return { sets: true, how: "fibrils", known: 1, by: "bath" };
    // Folded silk no longer dissolves in water. Strong acid or lye would cut or swell it: the model does not judge there.
    if (["spider-silk", "silk-fibroin"].includes(id) && silkFolded) return ph >= 2 && ph <= 10 ? { sets: true, how: "folded", known: bathId === "kcl" ? 1 : 0, by: "bath" } : { sets: false, why: "unknown", by: "bath" };
  }
  const solvents = solutionSolvents[id];
  if (!solvents) return { sets: false, why: "unknown", by: "bath" };
  if (kind === "solvent") return { sets: false, why: solvents.includes(bathId) ? "dissolves" : "unknown", by: "bath" };
  // Strong lye dissolves keratin (it cuts its sulfur bridges).
  const dissolves = kind === "alcohol" ? solvents.includes(bathId) : solvents.some((liquid) => WATERY.includes(liquid)) || (id === "keratin" && ph >= STRONG_LYE_FROM_PH);
  if (dissolves) return { sets: false, why: "dissolves", by: "bath" };
  return { sets: true, how: "nonsolvent", known: NONSOLVENT_KNOWN[id]?.[kind] ?? 0, by: "bath" };
}

/**
 * What is taken off the strength of a thread whose route is less well known (see BathVerdict.known). The library's
 * strengths are for the cast or the natural material; a thread set in a bath and not drawn is weaker by an amount the
 * model has no figures for. These shares are the model's own estimate, and the result says so.
 */
export const BATH_KNOWN_FACTOR: Record<0 | 1 | 2, number> = { 2: 1, 1: 0.7, 0: 0.5 };

const chainsOf = (experiment: Experiment) => experiment.parts.filter((part) => part.pct > 0 && ["protein", "polymer"].includes(benchById[part.id]?.category ?? ""));
/** The verdict for every chain former of a dope pushed into its bath. Empty where nothing is pushed into a bath. */
export function bathVerdicts(experiment: Experiment, potPH: number, silkFolded: boolean): { id: string; pct: number; verdict: BathVerdict }[] {
  const { forming, bathId } = experiment.conditions;
  if (forming !== "extrude-bath" || !bathId || !benchById[bathId]) return [];
  return chainsOf(experiment).map((part) => ({ id: part.id, pct: part.pct, verdict: bathVerdict(part.id, bathId, potPH, silkFolded) }));
}

/** Acid has turned the alginate of this piece into alginic acid: in the pot, or in the sour bath it was pushed into. */
export function alginicAcidHere(experiment: Experiment): boolean {
  if (alginicAcid(experiment)) return true;
  const { forming, bathId } = experiment.conditions;
  if (forming !== "extrude-bath" || !bathId || !benchById[bathId] || !experiment.parts.some((part) => part.id === "alginate" && part.pct > 0)) return false;
  const verdict = bathVerdict("alginate", bathId, effectivePH(experiment), false);
  return verdict.sets && verdict.how === "alginicAcid";
}
