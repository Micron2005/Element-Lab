import { linkerShare, SALT_PER_ALGINATE, SETS_FROM } from "./amounts";
import { benchById } from "./library";
import { chalkDissolved } from "./conditions";
import { CUSTOM_PREFIX } from "./custom";
import { WATER_REACTIVE_METAL_IDS } from "./elementIngredients";
import { clashes } from "./violent";
import type { Locale } from "../i18n";
import { tr, trText } from "../i18n";
import { REACTION_TEXT_ES } from "../i18n/data/es/benchReactions";
import type {
  BenchIngredient,
  EventStatus,
  Experiment,
  Hazard,
  Product,
} from "./types";

export interface ReactionContext {
  experiment: Experiment;
  present: Set<string>;
  effectivePH: number;
  waterPct: number;
  amount: (id: string) => number;
  ingredient: (id: string) => BenchIngredient | undefined;
  /** Only set to ask what the mix would be with none (0) or all (1) of its sulfur links. Left out, the mix itself says. */
  cure?: number;
}

function reasonNumber(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

function reasonPH(value: number): string {
  return value.toFixed(1);
}

export interface ReactionEffects {
  tensileMultiplier?: number;
  elongationMultiplier?: number;
  tackDelta?: number;
  toughnessMultiplier?: number;
  wetToxicity?: Hazard;
  skin?: Hazard;
  product?: Product;
  note?: string;
}

export interface Reaction {
  id: string;
  name: string;
  needs: (experiment: Experiment, present: Set<string>) => boolean;
  fit: (ctx: ReactionContext) => { activity: number; reasons: string[] };
  network: number;
  networkFor?: (ctx: ReactionContext) => number;
  setSeconds: number;
  effects: ReactionEffects;
  mechanism: string;
}

export interface EvaluatedReaction {
  reaction: Reaction;
  /** How far it has gone by the time the piece was given. */
  activity: number;
  /** How far it goes when it is given all the time it needs. */
  full: number;
  /** The share of that reached in the time given: 1 when it has finished. */
  progress: number;
  status: EventStatus;
  reasons: string[];
  setSeconds: number;
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

export { SETS_FROM };

/** Grams for a mole of each salt that links alginate, without crystal water, as in the library. */
const MOLAR: Record<string, number> = { cacl2: 111, caco3: 100.1, fecl3: 162.2, zncl2: 136.3, cuso4: 159.6 };
/** Citrate holds these metals one to one, and tighter than alginate does. In a bath there is far more metal than citrate in the thread. */
function heldByCitrate(ctx: ReactionContext, metals: readonly string[]): number {
  const { forming, bathId } = ctx.experiment.conditions;
  if (!ctx.present.has("sodium-citrate") || (forming === "extrude-bath" && bathId && metals.includes(bathId))) return 0;
  const metal = metals.reduce((sum, id) => sum + ctx.amount(id) / MOLAR[id], 0);
  return metal > 0 ? clamp01(ctx.amount("sodium-citrate") / 258 / metal) : 0;
}

/** A few links per chain do not make a network: there has to be enough of what links them. */
function enough(
  ctx: ReactionContext,
  linkers: readonly string[],
  chains: readonly string[],
  perGram: number,
): { factor: number; reasons: string[] } {
  const { forming, bathId } = ctx.experiment.conditions;
  // A bath holds far more than one thread can take up.
  if (forming === "extrude-bath" && bathId && linkers.includes(bathId)) return { factor: 1, reasons: [] };
  const sum = (ids: readonly string[]) => ids.reduce((total, id) => total + ctx.amount(id), 0);
  const needed = sum(chains) * perGram;
  if (needed <= 0) return { factor: 1, reasons: [] };
  const factor = linkerShare(sum(linkers), sum(chains), perGram);
  return {
    factor,
    reasons: factor < 1
      ? [tr("en", "bench.reaction.reason.tooLittle", { percent: Number(needed.toPrecision(2)) })]
      : [],
  };
}

/** Parts of sulfur to a hundred of rubber below which there are too few links to count. The recipes that use least take about a third of a part. */
export const SULFUR_LEAST = 0.25;
/** Parts of sulfur to a hundred of rubber from which the rubber is fully linked. Ordinary recipes take 2 to 3.5, and those that save sulfur 1 to 1.7. */
export const SULFUR_FULL = 2;
const shareOf = (experiment: Experiment, id: string) => experiment.parts.reduce((sum, part) => sum + (part.id === id ? part.pct : 0), 0);
type Rubber = Pick<ReactionContext, "experiment" | "present" | "cure">;
/** Hot for long enough to link rubber, with or without enough sulfur for it. */
export function hotEnough(ctx: Rubber): boolean {
  const { tempC, cureMinutes } = ctx.experiment.conditions;
  return ctx.present.has("sulfur") && tempC >= (ctx.present.has("zno") ? 120 : 140) && cureMinutes >= 10;
}
/** How much of the links that sulfur can make in rubber are made: 0 is none, 1 is all. It grows with the sulfur, from the least that links to the amount of an ordinary recipe. */
export function cureShare(ctx: Rubber): number {
  if (ctx.cure !== undefined) return ctx.cure;
  if (!hotEnough(ctx)) return 0;
  const rubber = shareOf(ctx.experiment, "latex");
  return rubber <= 0 ? 1 : clamp01(((100 * shareOf(ctx.experiment, "sulfur")) / rubber - SULFUR_LEAST) / (SULFUR_FULL - SULFUR_LEAST));
}
/**
 * Sulfur links rubber only when it is hot for long enough, and when there is more of it than the least that links.
 * This is the one answer: the product, its label, the reaction line and every test ask it, so they all change at the same amount of sulfur.
 */
export function vulcanizes(ctx: Rubber): boolean {
  return cureShare(ctx) > 0;
}
/** The same for a mix as it stands, for those who have no run at hand. */
export function vulcanized(experiment: Experiment): boolean {
  return vulcanizes({ experiment, present: new Set(experiment.parts.filter((part) => part.pct > 0).map((part) => part.id)) });
}
/**
 * How far the linking of rubber counts as gone. With the first links it has set, and it is whole with all of them:
 * at the least amount about a tenth of the sulfur of a full cure is there.
 */
export function cureActivity(ctx: Rubber): number {
  const cure = cureShare(ctx);
  return cure > 0 ? SETS_FROM + (1 - SETS_FROM) * cure : 0;
}
/** Rubber that has some of its links, but too few to be called cured. */
export function partlyCured(ctx: Rubber): boolean {
  return statusForActivity(cureActivity(ctx)) === "partial";
}
/** Metals that weak acid eats at once, giving hydrogen. */
export const ACID_METALS: readonly string[] = ["iron-powder", "element-zn", "element-mg", "element-mn"];
/** The metals in this mix that dissolve and give off hydrogen. Aluminium has a skin that only strong base opens. */
export function gassingMetals(ctx: Pick<ReactionContext, "present" | "effectivePH" | "waterPct">): string[] {
  const wetAcid = hasAny(ctx.present, acidIds) && ctx.effectivePH < 6.5 && (ctx.waterPct >= 1 || ctx.present.has("formic-acid"));
  const strongBase = ctx.effectivePH > 12 && ctx.waterPct >= 1;
  return [...(wetAcid ? ACID_METALS.filter((id) => ctx.present.has(id)) : []), ...(strongBase && ctx.present.has("element-al") ? ["element-al"] : [])];
}

/** Ions and swollen chains only meet in a liquid. Two dry powders side by side do nothing. */
const IN_WATER = new Set(["alginate-calcium", "alginate-fe-zn", "borax-pva", "transglutaminase", "phenol-oxidase", "hrp-crosslinking", "catechol-oxidation", "catechol-iron", "chitosan-solubility", "gelatin-thermogel", "protease-digestion", "acid-curd", "heat-gel"]);
const IN_LIQUID = new Set(["genipin-amine", "glutaraldehyde-amine"]);
/** How much of the mix is a liquid that things can move in: water, a solvent, or one of the two liquid acids. */
export const liquidShare = (ctx: Pick<ReactionContext, "experiment" | "waterPct">): number =>
  Math.max(ctx.waterPct, ctx.experiment.parts.reduce((sum, { id: part, pct }) => sum + (benchById[part]?.category === "solvent" || part === "acetic-acid" || part === "formic-acid" ? pct : 0), 0));
export function wetFactor(id: string, ctx: ReactionContext): number {
  if (IN_WATER.has(id)) {
    // Formic acid without water dissolves chitosan as well as sour water does.
    const water = ctx.waterPct + (id === "chitosan-solubility" ? ctx.amount("formic-acid") : 0);
    return water < 1 ? 0 : clamp01(water / 10);
  }
  if (IN_LIQUID.has(id)) {
    const liquid = liquidShare(ctx);
    return liquid < 1 ? 0 : clamp01(liquid / 10);
  }
  return 1;
}

/** Parts of sulfur to 100 parts of rubber. Soft rubber has 1 to 5; from about 30 it is ebonite, hard as a comb. */
export const sulfurPerRubber = (ctx: Pick<ReactionContext, "amount">): number =>
  ctx.amount("latex") > 0 ? (100 * ctx.amount("sulfur")) / ctx.amount("latex") : 0;

/** Milk casein and soy protein fall out of the water where acid takes their charge away. Whey does not. */
const CURDLES = ["casein", "soy-protein"];
/** Round proteins that unfold and set when they are heated, like egg white. Casein does not. */
export const HEAT_SETS: readonly string[] = ["whey-protein", "soy-protein"];

/** Water, or something that is mostly water, above a trace. */
const wet = (ctx: ReactionContext) => ctx.waterPct >= 1;
/**
 * The "protein" box of an own ingredient counts only when it is a polymer or a protein. A filler or a salt with
 * the box ticked gives no chains to link, and the product is told by the same rule: it has no structure.
 */
export const ownProtein = (id: string): boolean =>
  id.startsWith(CUSTOM_PREFIX) && ["protein", "polymer"].includes(benchById[id]?.category ?? "") && Boolean(benchById[id]?.tags.includes("protein"));
const isProtein = (id: string): boolean => (id.startsWith(CUSTOM_PREFIX) ? ownProtein(id) : Boolean(benchById[id]?.tags.includes("protein")));
const proteinIds = (ctx: ReactionContext) => [...ctx.present].filter((id) => benchById[id]?.category === "protein" || ownProtein(id));
const diolIds = (ctx: ReactionContext) => [...ctx.present].filter((id) => benchById[id]?.category === "polymer" && benchById[id]?.tags.includes("diol"));
const hasAny = (present: Set<string>, ids: readonly string[]) =>
  ids.some((id) => present.has(id));
const hasProtein = (ctx: ReactionContext) => [...ctx.present].some(isProtein);

export function windowActivity(
  value: number,
  min: number,
  max: number,
  margin = 1,
): number {
  if (value >= min && value <= max) return 1;
  if (value < min) return margin <= 0 ? 0 : clamp01(1 - (min - value) / margin);
  return margin <= 0 ? 0 : clamp01(1 - (value - max) / margin);
}

function pHActivity(
  pH: number,
  range: [number, number],
  optimum: number,
): number {
  const [low, high] = range;
  if (pH < low || pH > high) return 0;
  if (pH === optimum) return 1;
  if (pH < optimum) return optimum === low ? 1 : clamp01((pH - low) / (optimum - low));
  return high === optimum ? 1 : clamp01((high - pH) / (high - optimum));
}

export function enzymeActivity(
  ingredient: BenchIngredient,
  ctx: ReactionContext,
): { activity: number; reasons: string[] } {
  const enzyme = ingredient.enzyme;
  if (!enzyme) {
    return { activity: 0, reasons: [tr("en", "bench.reaction.reason.enzymeParameters")] };
  }
  const reasons: string[] = [];
  const temp = ctx.experiment.conditions.tempC;
  let temperatureFactor = 0;
  if (temp < enzyme.minT) {
    reasons.push(tr("en", "bench.reaction.reason.minimumTemperature", { min: enzyme.minT }));
  } else if (temp >= enzyme.denatureT) {
    reasons.push(tr("en", "bench.reaction.reason.denatured", { temperature: temp }));
  } else if (temp <= enzyme.optT) {
    temperatureFactor =
      enzyme.optT === enzyme.minT
        ? 1
        : (temp - enzyme.minT) / (enzyme.optT - enzyme.minT);
    if (temperatureFactor < 1) {
      reasons.push(tr("en", "bench.reaction.reason.belowOptimum", { temperature: temp, optimum: enzyme.optT }));
    }
  } else {
    temperatureFactor =
      enzyme.denatureT === enzyme.optT
        ? 0
        : (enzyme.denatureT - temp) / (enzyme.denatureT - enzyme.optT);
    if (temperatureFactor > 0) {
      reasons.push(tr("en", "bench.reaction.reason.aboveOptimum", { temperature: temp, optimum: enzyme.optT }));
    }
  }

  const phFactor = pHActivity(ctx.effectivePH, enzyme.pHRange, enzyme.optPH);
  if (phFactor === 0) {
    reasons.push(tr("en", "bench.reaction.reason.phRange", {
      min: reasonNumber(enzyme.pHRange[0]),
      max: reasonNumber(enzyme.pHRange[1]),
    }));
  } else if (phFactor < 1) {
    reasons.push(tr("en", "bench.reaction.reason.phOptimum", {
      ph: reasonPH(ctx.effectivePH),
      optimum: reasonNumber(enzyme.optPH),
    }));
  }
  let oxygenFactor = 1;
  if (enzyme.needsO2 && ctx.experiment.conditions.atmosphere !== "air") {
    oxygenFactor = 0;
    reasons.push(tr("en", "bench.reaction.reason.needsOxygen"));
  }
  let waterFactor = 1;
  if (ctx.waterPct < 30) {
    waterFactor = 0.2 + 0.8 * clamp01((ctx.waterPct - 10) / 20);
    reasons.push(tr("en", "bench.reaction.reason.tooDry"));
  }

  return {
    activity: clamp01(temperatureFactor * phFactor * oxygenFactor * waterFactor),
    reasons,
  };
}

const rule = (
  value: Reaction,
): Reaction => value;

/**
 * Chains with few amine groups, which genipin and glutaraldehyde link all the same, only lightly. Silk fibroin has about
 * 3 lysines in a thousand residues where gelatin has about 30, but its chains are long enough to tie into a net.
 */
export const FEW_AMINES = ["silk-fibroin"];
/** How much such links count for beside those of a chain rich in amines. An estimate: twice the share of lysines, for the long chains. */
export const FEW_AMINES_SHARE = 0.2;
export const amineTargets = ["chitosan", "gelatin", "collagen", "casein", ...FEW_AMINES];
const proteinTargets = [
  "gelatin",
  "casein",
  "whey-protein",
  "soy-protein",
  "collagen",
  "silk-fibroin",
  "keratin",
];
export const glutaraldehydeTargets = [
  "chitosan",
  "gelatin",
  "collagen",
  "casein",
  "mfp5",
  "dopamine",
  "keratin",
  ...FEW_AMINES,
];
/** The share of full linking that these chains can reach: 1 unless some of them have few amine groups. */
function amineShare(ctx: ReactionContext, chains: readonly string[]): { factor: number; reasons: string[] } {
  const all = chains.reduce((sum, id) => sum + ctx.amount(id), 0);
  const few = FEW_AMINES.reduce((sum, id) => sum + ctx.amount(id), 0);
  if (all <= 0 || few <= 0) return { factor: 1, reasons: [] };
  return { factor: (all - few + few * FEW_AMINES_SHARE) / all, reasons: [tr("en", "bench.reaction.reason.fewAmines")] };
}
const catecholTargets = ["silk-fibroin", "mfp5", "gelatin", "dopamine"];
const fillerIds = ["graphene", "cnt", "silica", "cnf", "graphene-oxide", "gold-np", "silver-np"];
const acidIds = ["acetic-acid", "formic-acid", "citric-acid"];
/** Alcohols that mix with water. They take the water from the skin of protein that keeps each droplet of rubber apart. */
export const LATEX_ALCOHOLS: readonly string[] = ["ethanol", "methanol", "hfip"];
/** Latex as it is sold is about 60 parts of rubber in 40 of water. */
const LATEX_WATER = 0.4;
/**
 * How far alcohol clumps the latex, 0 to 1. What counts is how much of the liquid around the droplets is alcohol:
 * nothing happens below about a third, and with half it is all one lump.
 */
export function latexAlcohol(ctx: Pick<ReactionContext, "amount" | "waterPct">): number {
  const alcohol = LATEX_ALCOHOLS.reduce((sum, id) => sum + ctx.amount(id), 0);
  const liquid = alcohol + ctx.waterPct + LATEX_WATER * ctx.amount("latex");
  return liquid > 0 ? clamp01((alcohol / liquid - 0.3) / 0.2) : 0;
}

function enzymeFit(
  ctx: ReactionContext,
  enzymeIds: string[],
): { activity: number; reasons: string[]; selected?: string } {
  const candidates = enzymeIds
    .filter((id) => ctx.present.has(id))
    .map((id) => ({ id, ...enzymeActivity(benchById[id], ctx) }))
    .sort((a, b) => b.activity - a.activity);
  const best = candidates[0];
  return best
    ? { activity: best.activity, reasons: best.reasons, selected: best.id }
    : { activity: 0, reasons: [tr("en", "bench.reaction.reason.requiredEnzyme")] };
}

function crosslinkProteinFactor(ctx: ReactionContext): number {
  let factor = 0;
  for (const id of proteinTargets) {
    if (!ctx.present.has(id)) continue;
    factor = Math.max(
      factor,
      id === "silk-fibroin" ? 0.4 : id === "keratin" ? 0.3 : 1,
    );
  }
  for (const id of ctx.present) {
    if (ownProtein(id)) factor = Math.max(factor, 0.5);
  }
  return clamp01(factor);
}

function oxidaseTargetFactor(ctx: ReactionContext): number {
  let factor = 0;
  for (const id of catecholTargets) {
    if (!ctx.present.has(id)) continue;
    factor = Math.max(factor, id === "gelatin" ? 0.3 : 1);
  }
  return clamp01(factor);
}

function proteinaseTargetFactor(ctx: ReactionContext): number {
  const protein = [...ctx.present].some(isProtein);
  const otherEnzyme = [...ctx.present].some(
    (id) => benchById[id]?.category === "enzyme" && !["trypsin", "papain", "proteinase-k"].includes(id),
  );
  return protein || otherEnzyme ? 1 : 0;
}

/** How far another reaction gets in the same mix. */
function activityOf(id: string, ctx: ReactionContext): number {
  const reaction = REACTIONS.find((item) => item.id === id);
  return reaction?.needs(ctx.experiment, ctx.present) ? reaction.fit(ctx).activity * wetFactor(id, ctx) : 0;
}

export const REACTIONS: Reaction[] = [
  rule({
    id: "alginate-calcium",
    name: "Alginate–calcium",
    needs: (_exp, present) =>
      present.has("alginate") &&
      (present.has("cacl2") || (present.has("caco3") && present.has("alginate"))),
    fit: (ctx) => {
      const calciumCarbonateOnly = ctx.present.has("caco3") && !ctx.present.has("cacl2");
      const calciumAvailable = ctx.present.has("cacl2") || chalkDissolved(ctx.experiment) > 0.02;
      const ph = windowActivity(ctx.effectivePH, 4, 10, 1);
      let activity = calciumAvailable ? ph : 0;
      const reasons: string[] = [];
      if (calciumCarbonateOnly && !calciumAvailable) {
        reasons.push(tr("en", "bench.reaction.reason.calciumCarbonate"));
      }
      if (ph === 0) reasons.push(tr("en", "bench.reaction.reason.alginateWindow"));
      else if (ph < 1) {
        reasons.push(tr("en", "bench.reaction.reason.alginatePhEdge", {
          ph: reasonPH(ctx.effectivePH),
        }));
      }
      const held = heldByCitrate(ctx, calciumCarbonateOnly ? ["caco3"] : ["cacl2", "caco3"]);
      if (held > 0 && activity > 0) {
        activity *= 1 - held;
        reasons.push(tr("en", "bench.reaction.reason.citrate"));
      }
      const amount = enough(ctx, calciumCarbonateOnly ? ["caco3"] : ["cacl2", "caco3"], ["alginate"], SALT_PER_ALGINATE);
      if (activity > 0) reasons.push(...amount.reasons);
      return { activity: activity * amount.factor, reasons };
    },
    network: 0.7,
    setSeconds: 5,
    effects: {},
    mechanism: "Calcium ions form egg-box ionic junctions between alginate chains.",
  }),
  rule({
    id: "alginate-fe-zn",
    name: "Alginate–iron, zinc or copper",
    needs: (_exp, present) =>
      present.has("alginate") && hasAny(present, ["fecl3", "zncl2", "cuso4"]),
    fit: (ctx) => {
      // Iron chloride is sour by itself, and still sets alginate at once.
      const ph = ctx.present.has("fecl3") && ctx.effectivePH < 7 ? windowActivity(ctx.effectivePH, 1.2, 10, 0.5) : windowActivity(ctx.effectivePH, 4, 10, 1);
      const reasons = ph === 0
        ? [tr("en", "bench.reaction.reason.alginateWindow")]
        : ph < 1
          ? [tr("en", "bench.reaction.reason.alginatePhEdge", {
              ph: reasonPH(ctx.effectivePH),
            })]
          : [];
      const amount = enough(ctx, ["fecl3", "zncl2", "cuso4"], ["alginate"], SALT_PER_ALGINATE);
      const held = heldByCitrate(ctx, ["fecl3", "zncl2", "cuso4"]);
      if (held > 0 && ph > 0) reasons.push(tr("en", "bench.reaction.reason.citrateMetal"));
      return { activity: ph * amount.factor * (1 - held), reasons: ph > 0 ? [...reasons, ...amount.reasons] : reasons };
    },
    network: 0.8,
    networkFor: (ctx) => (ctx.present.has("fecl3") ? 0.8 : ctx.present.has("cuso4") ? 0.7 : 0.5),
    setSeconds: 5,
    effects: {},
    mechanism: "Iron, zinc or copper ions form ionic junctions between alginate chains.",
  }),
  rule({
    id: "borax-pva",
    name: "Borax–PVA slime",
    needs: (_exp, present) =>
      present.has("borax") &&
      [...present].some(
        (id) =>
          benchById[id]?.category === "polymer" &&
          benchById[id]?.tags.includes("diol"),
      ),
    fit: (ctx) => {
      const phFactor = ctx.effectivePH >= 8
        ? 1
        : ctx.effectivePH <= 7
          ? 0
          : ctx.effectivePH - 7;
      const amount = enough(ctx, ["borax"], diolIds(ctx), 0.03);
      return {
        activity: phFactor * amount.factor,
        reasons: phFactor === 0
          ? [tr("en", "bench.reaction.reason.boraxThreshold")]
          : phFactor < 1
            ? [
                tr("en", "bench.reaction.reason.boraxPhLow", {
                  ph: reasonPH(ctx.effectivePH),
                }),
                ...amount.reasons,
              ]
            : amount.reasons,
      };
    },
    network: 0.35,
    setSeconds: 10,
    effects: {
      tensileMultiplier: 1.1,
      elongationMultiplier: 2,
      tackDelta: 2,
      note: "Reversible borate links can self-heal after being stretched.",
    },
    mechanism: "Borate ions reversibly bridge diol groups along PVA chains.",
  }),
  rule({
    id: "transglutaminase",
    name: "Transglutaminase protein crosslinking",
    needs: (_exp, present) =>
      present.has("transglutaminase") &&
      (hasAny(present, proteinTargets) || [...present].some(ownProtein)),
    fit: (ctx) => {
      const enzyme = enzymeActivity(benchById.transglutaminase, ctx);
      const target = crosslinkProteinFactor(ctx);
      const amount = enough(ctx, ["transglutaminase"], proteinIds(ctx), 0.01);
      const activity = enzyme.activity * target * amount.factor;
      const reasons = [...enzyme.reasons, ...amount.reasons];
      if (target === 0) reasons.push(tr("en", "bench.reaction.reason.transglutaminaseTarget"));
      if (target < 1 && target > 0) reasons.push(tr("en", "bench.reaction.reason.reducedProteinCrosslink"));
      return { activity, reasons };
    },
    network: 0.6,
    // 100 min at the enzyme's best (50 °C, pH 6), which the rule turns into 3 to 3.5 h at 37 °C, where it was measured:
    // 10 % gelatin with chitosan (buffered near pH 5) and 10–40 U/g of enzyme gels after 4–18 min, is left 3.5 h, and
    // is stiffest after 210 min.
    // da Silva et al., "Enzymatically Cross-Linked Gelatin/Chitosan Hydrogels", Macromol. Biosci. 2014: https://pmc.ncbi.nlm.nih.gov/articles/PMC5412957
    setSeconds: 6000,
    effects: {},
    mechanism: "Transglutaminase forms covalent isopeptide links between protein chains.",
  }),
  rule({
    id: "phenol-oxidase",
    name: "Tyrosinase or laccase crosslinking",
    needs: (_exp, present) =>
      hasAny(present, ["tyrosinase", "laccase"]) && hasAny(present, catecholTargets),
    fit: (ctx) => {
      const enzyme = enzymeFit(ctx, ["tyrosinase", "laccase"]);
      const target = oxidaseTargetFactor(ctx);
      const amount = enough(ctx, ["tyrosinase", "laccase"], catecholTargets, 0.005);
      const activity = enzyme.activity * target * amount.factor;
      const reasons = [...enzyme.reasons, ...amount.reasons];
      if (target === 0) reasons.push(tr("en", "bench.reaction.reason.oxidaseTarget"));
      if (target < 1 && target > 0) reasons.push(tr("en", "bench.reaction.reason.reducedGelatinCrosslink"));
      return { activity, reasons };
    },
    network: 0.5,
    // 1 h at the enzyme's best on a protein it links well, which the rule turns into about 5 h for gelatin with chitosan
    // at 35 °C, where it was measured: gel point after 20 minutes, "the elastic modulus reaching a maximum about five
    // hours after the reaction is initiated" (5 % gelatin, 0.32 % chitosan, pH 5.8 to 6).
    // US patent 7,138,373 B2, "Polysaccharide-based polymers and methods of making the same" (Chen, Embree, Brown, Taylor, Payne): https://patents.google.com/patent/US7138373B2/en
    setSeconds: 3600,
    effects: { tackDelta: 3 },
    mechanism: "Oxidized phenol and catechol groups form adhesive quinone links.",
  }),
  rule({
    id: "hrp-crosslinking",
    name: "HRP peroxide crosslinking",
    needs: (_exp, present) =>
      present.has("hrp") &&
      present.has("hydrogen-peroxide") &&
      hasAny(present, ["silk-fibroin", "mfp5", "gelatin", "dopamine"]),
    fit: (ctx) => {
      const enzyme = enzymeActivity(benchById.hrp, ctx);
      const peroxide = ctx.amount("hydrogen-peroxide");
      const reasons = [...enzyme.reasons];
      let peroxideFactor = 1;
      if (peroxide < 0.05) {
        peroxideFactor = 0;
        reasons.push(tr("en", "bench.reaction.reason.peroxideMinimum"));
      } else if (peroxide > 1) {
        peroxideFactor = Math.max(0.3, 1 - 0.7 * (peroxide - 1));
        reasons.push(tr("en", "bench.reaction.reason.peroxideExcess"));
      }
      const target = oxidaseTargetFactor(ctx);
      if (target === 0) reasons.push(tr("en", "bench.reaction.reason.phenolTarget"));
      if (target > 0 && target < 1) reasons.push(tr("en", "bench.reaction.reason.weakGelatinTarget"));
      const amount = enough(ctx, ["hrp"], catecholTargets, 0.0005);
      reasons.push(...amount.reasons);
      return { activity: enzyme.activity * peroxideFactor * target * amount.factor, reasons };
    },
    network: 0.55,
    // 40 min: silk fibroin with peroxidase at 37 °C gels after 4–23 min and has 90 % of its links after 1600–2400 s.
    // Hasturk et al., "Enzymatically crosslinked silk and silk-gelatin hydrogels with tunable gelation kinetics…", Biomaterials 2020: https://pmc.ncbi.nlm.nih.gov/articles/PMC7667870
    setSeconds: 2400,
    effects: {},
    mechanism: "HRP uses a small amount of peroxide to couple compatible groups.",
  }),
  rule({
    id: "catechol-oxidation",
    name: "Catechol oxidation",
    needs: (_exp, present) => hasAny(present, ["dopamine", "mfp5"]),
    fit: (ctx) => {
      const reasons: string[] = [];
      let activity = 1;
      if (ctx.effectivePH < 7.5) {
        activity = 0;
        reasons.push(tr("en", "bench.reaction.reason.catecholPHMinimum"));
      }
      if (ctx.experiment.conditions.atmosphere !== "air") {
        activity = 0;
        reasons.push(tr("en", "bench.reaction.reason.catecholOxygen"));
      }
      return { activity, reasons };
    },
    network: 0,
    // 16 h: air turns dopamine at pH 9 into its film fastest in the first hours and hardly at all after 23 h.
    // Alfieri et al., "The Chemistry of Polydopamine Film Formation: The Amine-Quinone Interplay", Biomimetics 2018: https://pmc.ncbi.nlm.nih.gov/articles/PMC6352855
    setSeconds: 57600,
    effects: { tackDelta: 4, note: "Wet adhesion is improved by quinone formation." },
    mechanism: "Oxygen oxidizes catechol groups into adhesive quinones.",
  }),
  rule({
    id: "catechol-iron",
    name: "Catechol–iron coordination",
    needs: (_exp, present) =>
      hasAny(present, ["dopamine", "mfp5"]) && present.has("fecl3"),
    fit: (ctx) => {
      const amount = enough(ctx, ["fecl3"], ["dopamine", "mfp5"], 0.05);
      if (ctx.effectivePH < 7.5) {
        return {
          activity: 0.4 * amount.factor,
          reasons: [tr("en", "bench.reaction.reason.weakIronCoordination"), ...amount.reasons],
        };
      }
      const factor = windowActivity(ctx.effectivePH, 7.5, 9, 1);
      return {
        activity: factor * amount.factor,
        reasons: factor === 0
          ? [tr("en", "bench.reaction.reason.coordinationWindow")]
          : factor < 1
            ? [tr("en", "bench.reaction.reason.catecholPhEdge", {
                ph: reasonPH(ctx.effectivePH),
              }), ...amount.reasons]
            : amount.reasons,
      };
    },
    network: 0.6,
    setSeconds: 60,
    effects: { toughnessMultiplier: 2, note: "Mussel-byssus-like coordination can self-heal." },
    mechanism: "Iron(III) coordinates with catechol groups to make reversible junctions.",
  }),
  rule({
    id: "genipin-amine",
    name: "Genipin protein crosslinking",
    needs: (_exp, present) => present.has("genipin") && hasAny(present, amineTargets),
    fit: (ctx) => {
      const temp = ctx.experiment.conditions.tempC;
      const factor = windowActivity(temp, 20, 45, 5);
      const amount = enough(ctx, ["genipin"], amineTargets, 0.005);
      const share = amineShare(ctx, amineTargets);
      return {
        activity: factor * amount.factor * share.factor,
        reasons: factor === 0
          ? [tr("en", "bench.reaction.reason.genipinRange")]
          : factor < 1
            ? [tr("en", "bench.reaction.reason.genipinTempEdge", { temperature: temp }), ...amount.reasons, ...share.reasons]
            : [...amount.reasons, ...share.reasons],
      };
    },
    network: 0.45,
    // 24 h: gelatin beads in 1 % genipin at 23 °C have 50 % of their links after 4.8 h, 80 % after 12.9 h and about 90 % after a day.
    // Solorio et al., "Gelatin microspheres crosslinked with genipin for local delivery of growth factors", J. Tissue Eng. Regen. Med. 2010: https://pmc.ncbi.nlm.nih.gov/articles/PMC2974568
    setSeconds: 86400,
    effects: { note: "Genipin-crosslinked material is modeled as blue-tinted and low-toxicity." },
    mechanism: "Genipin links compatible amine groups in proteins and chitosan.",
  }),
  rule({
    id: "glutaraldehyde-amine",
    name: "Glutaraldehyde amine crosslinking",
    needs: (_exp, present) =>
      present.has("glutaraldehyde") && hasAny(present, glutaraldehydeTargets),
    fit: (ctx) => {
      const amount = enough(ctx, ["glutaraldehyde"], glutaraldehydeTargets, 0.005);
      const share = amineShare(ctx, glutaraldehydeTargets);
      return { activity: amount.factor * share.factor, reasons: [...amount.reasons, ...share.reasons] };
    },
    network: 0.6,
    // 1 h, a middle figure: the structure of such gels builds over "minutes to hours" by a first-order law, slower in acid.
    // Kaieda, Plivelic and Halle, "Structure and kinetics of chemically cross-linked protein gels from small-angle X-ray scattering": https://arxiv.org/abs/1312.5648
    setSeconds: 3600,
    effects: { wetToxicity: 3, skin: 3 },
    mechanism: "Glutaraldehyde forms covalent links between amine-bearing chains.",
  }),
  rule({
    id: "chitosan-solubility",
    name: "Chitosan solubility and polyelectrolyte complex",
    needs: (_exp, present) => present.has("chitosan"),
    fit: (ctx) => {
      if (ctx.effectivePH > 6.5) {
        return {
          activity: 0,
          reasons: [tr("en", "bench.reaction.reason.chitosanPH")],
        };
      }
      if (ctx.present.has("alginate")) return { activity: 1, reasons: [] };
      if (
        ctx.present.has("sodium-citrate") &&
        ctx.experiment.conditions.forming === "extrude-bath"
      ) {
        return { activity: 1, reasons: [tr("en", "bench.reaction.reason.citrateBath")] };
      }
      return { activity: 0, reasons: [tr("en", "bench.reaction.reason.chitosanPartner")] };
    },
    network: 0.4,
    setSeconds: 60,
    effects: {},
    mechanism: "Dissolved chitosan and alginate form a polyelectrolyte complex at their interface.",
  }),
  rule({
    id: "gelatin-thermogel",
    name: "Gelatin thermo-gel",
    needs: (_exp, present) => present.has("gelatin"),
    fit: (ctx) => {
      // A trace of what links the chains does not hold them once it is warm.
      const covalentlyCrosslinked = ["transglutaminase", "genipin-amine", "glutaraldehyde-amine"].some((id) => activityOf(id, ctx) >= SETS_FROM);
      const temp = ctx.experiment.conditions.tempC;
      const alive = windowActivity(ctx.effectivePH, 3, 11, 1);
      if (alive === 0) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.gelatinPH")] };
      if (temp < 25) return { activity: 1, reasons: [tr("en", "bench.reaction.reason.coolingGel")] };
      if (temp > 35 && !covalentlyCrosslinked) {
        return {
          activity: 0,
          reasons: [tr("en", "bench.reaction.reason.hotGelatin")],
        };
      }
      if (temp > 35) return { activity: 1, reasons: [tr("en", "bench.reaction.reason.gelCrosslinks")] };
      return { activity: (35 - temp) / 10, reasons: [tr("en", "bench.reaction.reason.gelCooling")] };
    },
    network: 0,
    setSeconds: 0,
    effects: { note: "Uncrosslinked gelatin melts near body temperature." },
    mechanism: "Cooling lets gelatin chains associate into a reversible physical gel.",
  }),
  rule({
    id: "silk-beta-sheet",
    name: "Silk β-sheet formation",
    needs: (_exp, present) => hasAny(present, ["spider-silk", "silk-fibroin"]),
    fit: (ctx) => {
      const { conditions } = ctx.experiment;
      const triggered =
        conditions.forming.startsWith("extrude-") ||
        hasAny(ctx.present, ["ethanol", "methanol"]) ||
        ctx.effectivePH < 5 ||
        ctx.present.has("kcl");
      // Stirring pulls the chains straight little by little, not at one certain speed.
      const activity = triggered ? 1 : clamp01((conditions.mixRpm - 500) / 300);
      return activity > 0
        ? { activity, reasons: [tr("en", "bench.reaction.reason.silkTrigger")] }
        : { activity: 0, reasons: [tr("en", "bench.reaction.reason.silkNoTrigger")] };
    },
    network: 0.8,
    setSeconds: 0,
    effects: { tensileMultiplier: 1.4 },
    mechanism: "Silk chains assemble into stronger β-sheet-rich regions.",
  }),
  rule({
    id: "cyanoacrylate",
    name: "Cyanoacrylate curing",
    needs: (_exp, present) => present.has("cyanoacrylate"),
    fit: (ctx) => {
      // Acid is what the makers add to keep it liquid in the bottle.
      if (ctx.amount("formic-acid") + ctx.amount("citric-acid") >= 0.1 && ctx.waterPct < 5) {
        return { activity: 0, reasons: [tr("en", "bench.reaction.reason.cyanoAcid")] };
      }
      if (wet(ctx)) {
        return {
          activity: 1,
          reasons: [tr("en", "bench.reaction.reason.cyanoWater")],
        };
      }
      if (
        ctx.experiment.conditions.atmosphere === "air" &&
        ctx.experiment.conditions.humidityPct >= 20
      ) {
        return { activity: 1, reasons: [tr("en", "bench.reaction.reason.cyanoAir")] };
      }
      return {
        activity: 0,
        reasons: [tr("en", "bench.reaction.reason.cyanoDry")],
      };
    },
    network: 0,
    // 10 min: the data sheet gives 15–30 s to hold ("fixture time"), at least 5 min before handling, and 24 h ("overnight")
    // for full strength; one first-order curve cannot give all three, so this one gives the first two (it holds after
    // about 20 s). The 24 h are told in the result's notes.
    // Henkel, "LOCTITE Super Glue Liquid" technical data sheet: https://datasheets.tdx.henkel.com/LOCTITE-Super-Glue-Professional-en_US.pdf
    setSeconds: 600,
    effects: { product: "clumps" },
    mechanism: "Moisture starts rapid anionic polymerization of cyanoacrylate.",
  }),
  rule({
    id: "pu-moisture-cure",
    name: "Polyurethane moisture cure",
    needs: (_exp, present) => present.has("pu"),
    fit: (ctx) => {
      const humidity = ctx.experiment.conditions.atmosphere === "nitrogen"
        ? Math.min(5, ctx.experiment.conditions.humidityPct)
        : ctx.experiment.conditions.humidityPct;
      if (wet(ctx)) {
        return { activity: 1, reasons: [tr("en", "bench.reaction.reason.puWater")] };
      }
      if (ctx.experiment.conditions.atmosphere === "vacuum") {
        return { activity: 0, reasons: [tr("en", "bench.reaction.reason.vacuumMoisture")] };
      }
      if (ctx.experiment.conditions.atmosphere !== "air" || humidity < 30) {
        return { activity: 0, reasons: [tr("en", "bench.reaction.reason.moistureAir")] };
      }
      const activity = clamp01((humidity - 20) / 50);
      return {
        activity,
        reasons: activity < 1
          ? [tr("en", "bench.reaction.reason.humidityPartial", { humidity })]
          : [],
      };
    },
    network: 0.5,
    // 24 h: "The final strength … is reached only after approx. 24 hours at 20 °C and with sufficient available
    // moisture/humidity (for instance 12 % wood moisture and 65 % humidity)"; a skin forms after 10 min. Makers' sheets
    // give 3 to 4 mm of cure depth in 24 h (from a search summary), so this is a bead or layer a few millimetres thick.
    // Jowat, "PUR prepolymer adhesives" manual: https://web.ostermann.eu/mamdata/PDF_Daten/Technische_Merkblaetter/Leime/Manuals_Jowat/EN/PUR_prepolymers_manual_P005408649_.pdf
    // Sika, "Sikaflex-250 PC" (skin time 10 min at 23 °C and 50 % humidity): https://industry.sika.com/en/home/appliance-and-equipment/products/sikaflex-250-pc.html
    setSeconds: 86400,
    // Curing gives off carbon dioxide and nothing worse than the glue itself: its own hazard level stands.
    effects: {},
    mechanism: "Atmospheric moisture reacts with the prepolymer and builds a urethane network.",
  }),
  rule({
    id: "latex-cure",
    name: "Latex coagulation and vulcanization",
    needs: (_exp, present) => present.has("latex"),
    fit: (ctx) => {
      // Any links at all count as links, whatever else is in the mix.
      if (vulcanizes(ctx)) return { activity: cureActivity(ctx), reasons: [tr("en", "bench.reaction.reason.latexSulfur"), ...(partlyCured(ctx) ? [tr("en", "bench.reaction.reason.latexPartSulfur")] : [])] };
      const { forming, bathId } = ctx.experiment.conditions;
      const acidBath = forming === "extrude-bath" && acidIds.includes(bathId ?? "");
      // Chalk is a common filler in rubber: only acid frees its calcium.
      if (ctx.effectivePH < 5 || acidBath || ctx.present.has("cacl2") || chalkDissolved(ctx.experiment) > 0.02) {
        return { activity: 1, reasons: [tr("en", "bench.reaction.reason.latexCoagulation")] };
      }
      const byAlcohol = forming === "extrude-bath" && LATEX_ALCOHOLS.includes(bathId ?? "") ? 1 : latexAlcohol(ctx);
      // How much alcohol it takes is our own estimate: where the answer hangs on it, the result says so.
      const alcoholInMix = LATEX_ALCOHOLS.some((id) => ctx.amount(id) > 0);
      if (byAlcohol > 0) return { activity: byAlcohol, reasons: [tr("en", "bench.reaction.reason.latexAlcohol"), ...(alcoholInMix && byAlcohol === latexAlcohol(ctx) ? [tr("en", "bench.reaction.reason.latexAlcoholRough")] : [])] };
      if (alcoholInMix && !ctx.present.has("sulfur")) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.latexAlcoholLittle")] };
      if (ctx.present.has("sulfur")) {
        return {
          activity: 0,
          // Hot for long enough already: then it is the sulfur that falls short.
          reasons: [tr("en", hotEnough(ctx) ? "bench.reaction.reason.latexLittleSulfur" : "bench.reaction.reason.latexHeat")],
        };
      }
      return { activity: 0, reasons: [tr("en", "bench.reaction.reason.latexNoCure")] };
    },
    network: 0.3,
    networkFor: (ctx) => (vulcanizes(ctx) ? 0.8 : 0.3),
    setSeconds: 600,
    effects: {},
    mechanism: "Acid or calcium coagulates latex; heated sulfur makes vulcanizing crosslinks.",
  }),
  rule({
    id: "protease-digestion",
    name: "Protease digestion",
    needs: (_exp, present) =>
      hasAny(present, ["trypsin", "papain", "proteinase-k"]) &&
      (hasProtein({ present } as ReactionContext) ||
        [...present].some((id) => benchById[id]?.category === "enzyme")),
    fit: (ctx) => {
      const enzyme = enzymeFit(ctx, ["trypsin", "papain", "proteinase-k"]);
      const target = proteinaseTargetFactor(ctx);
      const reasons = [...enzyme.reasons];
      if (target === 0) reasons.push(tr("en", "bench.reaction.reason.noProtein"));
      if (enzyme.activity > 0 && target > 0) {
        reasons.push(tr("en", "bench.reaction.reason.proteaseDigestion"));
      }
      return { activity: enzyme.activity * target, reasons };
    },
    network: 0,
    setSeconds: 0,
    effects: {},
    mechanism: "Protease enzymes cut protein chains and can digest other enzymes.",
  }),
  rule({
    id: "sodium-water",
    name: "Reactive metal and water",
    needs: (_exp, present) =>
      hasAny(present, WATER_REACTIVE_METAL_IDS) &&
      hasAny(present, ["water", "acetic-acid", "formic-acid", "citric-acid"]),
    fit: (ctx) => {
      const metal = WATER_REACTIVE_METAL_IDS.reduce((sum, id) => sum + ctx.amount(id), 0);
      if (metal < 0.05) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.metalTrace")] };
      // Vinegar and formic acid are liquids. Dry citric acid needs water before anything happens.
      if (ctx.waterPct < 0.05 && !ctx.present.has("formic-acid") && !ctx.present.has("acetic-acid")) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.noWater")] };
      return { activity: 1, reasons: [tr("en", "bench.reaction.reason.sodiumDanger")] };
    },
    network: 0,
    setSeconds: 0,
    effects: { wetToxicity: 3, skin: 3, product: "dangerous" },
    mechanism: "The metal reacts with water, releasing hydrogen and heat and leaving a strong base.",
  }),
  rule({
    id: "violent-mix",
    name: "Violent reaction",
    needs: (exp) => clashes(exp).length > 0,
    fit: (ctx) => ({ activity: 1, reasons: [...new Set(clashes(ctx.experiment).map(({ why }) => tr("en", `bench.reaction.reason.violent.${why}`)))] }),
    network: 0,
    setSeconds: 0,
    effects: { wetToxicity: 3, skin: 3, product: "dangerous" },
    mechanism: "One substance takes electrons very easily and another gives them away, so much heat comes free at once.",
  }),
  rule({
    id: "acid-curd",
    name: "Protein curdles in acid",
    needs: (_exp, present) => hasAny(present, CURDLES) && hasAny(present, acidIds),
    fit: (ctx) => {
      const activity = windowActivity(ctx.effectivePH, 3, 5.2, 0.4);
      return { activity, reasons: [tr("en", activity > 0 ? "bench.reaction.reason.curdles" : ctx.effectivePH < 3 ? "bench.reaction.reason.curdTooSour" : "bench.reaction.reason.curdNotSour", { ph: reasonPH(ctx.effectivePH) })] };
    },
    network: 0,
    setSeconds: 0,
    effects: {},
    mechanism: "Near pH 4.6 these protein chains lose their charge, stop pushing each other away and clump together.",
  }),
  rule({
    id: "heat-gel",
    name: "Protein sets with heat",
    needs: (exp, present) => hasAny(present, HEAT_SETS) && exp.conditions.tempC >= 60,
    fit: (ctx) => {
      const { tempC, cureMinutes } = ctx.experiment.conditions;
      const protein = HEAT_SETS.reduce((sum, id) => sum + ctx.amount(id), 0);
      if (protein < 6) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.heatGelThin")] };
      const activity = clamp01((tempC - 65) / 10) * clamp01(cureMinutes / 10) * clamp01((protein - 4) / 4);
      return { activity, reasons: [tr("en", activity >= 0.8 ? "bench.reaction.reason.heatGel" : "bench.reaction.reason.heatGelCold")] };
    },
    network: 0.5,
    setSeconds: 600,
    effects: {},
    mechanism: "Heat unfolds the proteins, and the opened chains bond to each other. Cooling does not undo it, as in a boiled egg.",
  }),
  rule({
    id: "bicarbonate-bubbles",
    name: "Acid and bicarbonate bubbling",
    needs: (_exp, present) =>
      (present.has("sodium-bicarbonate") || present.has("caco3")) && hasAny(present, acidIds),
    fit: (ctx) => {
      if (ctx.waterPct < 1 && !ctx.present.has("formic-acid")) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.noWater")] };
      if (!ctx.present.has("sodium-bicarbonate") && chalkDissolved(ctx.experiment) === 0) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.chalkNoAcid")] };
      return { activity: 1, reasons: [tr("en", "bench.reaction.reason.carbonDioxideDefects")] };
    },
    network: 0,
    setSeconds: 0,
    effects: { tensileMultiplier: 0.8 },
    mechanism: "Acid and bicarbonate release carbon dioxide bubbles.",
  }),
  rule({
    id: "filler-reinforcement",
    name: "Filler reinforcement",
    needs: (_exp, present) =>
      (hasAny(present, fillerIds) &&
        [...present].some((id) =>
          ["protein", "polymer"].includes(benchById[id]?.category ?? ""),
        )) ||
      (hasAny(present, ACID_METALS) && hasAny(present, acidIds)) ||
      (present.has("element-al") && present.has("sodium-hydroxide")),
    fit: (ctx) => {
      if (gassingMetals(ctx).length) return { activity: 1, reasons: [tr("en", "bench.reaction.reason.metalHydrogen")] };
      const filled = hasAny(ctx.present, fillerIds) && [...ctx.present].some((id) => ["protein", "polymer"].includes(benchById[id]?.category ?? ""));
      if (filled) return { activity: 1, reasons: [] };
      return { activity: 0, reasons: [tr("en", ctx.waterPct < 1 ? "bench.reaction.reason.noWater" : "bench.reaction.reason.metalCalm")] };
    },
    network: 0,
    setSeconds: 0,
    effects: {},
    mechanism:
      "Dispersed fillers reinforce a matrix until agglomeration dominates; iron powder can release hydrogen gas in acid.",
  }),
];

export function localizeReaction(reaction: Reaction, locale: Locale): Reaction {
  if (locale !== "es") return reaction;
  const overlay = REACTION_TEXT_ES[reaction.id];
  if (!overlay) return reaction;
  return {
    ...reaction,
    ...overlay,
    effects: { ...reaction.effects, ...overlay.effects },
  };
}

function localizeReactionReason(reason: string, locale: Locale): string {
  const number = (value: string, decimal = false) =>
    Number(value).toLocaleString(locale === "es" ? "es" : "en-US", {
      minimumFractionDigits: decimal ? 1 : 0,
      maximumFractionDigits: 1,
    });
  let match = reason.match(/^below minimum temperature \(([\d.]+) °C\)$/);
  if (match) return tr(locale, "bench.reaction.reason.minimumTemperature", { min: number(match[1]) });
  match = reason.match(/^denatured at ([\d.]+) °C$/);
  if (match) return tr(locale, "bench.reaction.reason.denatured", { temperature: number(match[1]) });
  match = reason.match(/^temperature ([\d.]+) °C is below the enzyme optimum of ([\d.]+) °C$/);
  if (match) {
    return tr(locale, "bench.reaction.reason.belowOptimum", {
      temperature: number(match[1]),
      optimum: number(match[2]),
    });
  }
  match = reason.match(/^temperature ([\d.]+) °C is above the enzyme optimum of ([\d.]+) °C$/);
  if (match) {
    return tr(locale, "bench.reaction.reason.aboveOptimum", {
      temperature: number(match[1]),
      optimum: number(match[2]),
    });
  }
  match = reason.match(/^pH outside enzyme range ([\d.]+)–([\d.]+)$/);
  if (match) {
    return tr(locale, "bench.reaction.reason.phRange", {
      min: number(match[1]),
      max: number(match[2]),
    });
  }
  match = reason.match(/^effective pH ([\d.]+) is away from the enzyme optimum of ([\d.]+)$/);
  if (match) {
    return tr(locale, "bench.reaction.reason.phOptimum", {
      ph: number(match[1], true),
      optimum: number(match[2]),
    });
  }
  match = reason.match(/^effective pH ([\d.]+) is near the edge of the pH 4–10 alginate crosslink window$/);
  if (match) return tr(locale, "bench.reaction.reason.alginatePhEdge", { ph: number(match[1], true) });
  match = reason.match(/^pH ([\d.]+) is below 8, so only part of the borate is in its active borate-ion form/);
  if (match) return tr(locale, "bench.reaction.reason.boraxPhLow", { ph: number(match[1], true) });
  match = reason.match(/^effective pH ([\d.]+) is near the edge of the pH 7\.5–9 coordination window$/);
  if (match) return tr(locale, "bench.reaction.reason.catecholPhEdge", { ph: number(match[1], true) });
  match = reason.match(/^temperature ([\d.]+) °C is near the edge of genipin's 20–45 °C crosslinking range$/);
  if (match) return tr(locale, "bench.reaction.reason.genipinTempEdge", { temperature: number(match[1]) });
  match = reason.match(/^humidity ([\d.]+)% gives partial moisture-cure activity/);
  if (match) return tr(locale, "bench.reaction.reason.humidityPartial", { humidity: number(match[1]) });
  for (const key of ["curdles", "curdNotSour", "curdTooSour"] as const) {
    const [before, after] = tr("en", `bench.reaction.reason.${key}`, { ph: "|" }).split("|");
    if (reason.startsWith(before) && reason.endsWith(after)) return tr(locale, `bench.reaction.reason.${key}`, { ph: number(reason.slice(before.length, reason.length - after.length), true) });
  }
  match = reason.match(/^there is too little of it to link this much polymer; about ([\d.]+)% of the mix is needed$/);
  if (match) return tr(locale, "bench.reaction.reason.tooLittle", { percent: Number(match[1]).toLocaleString("es", { maximumFractionDigits: 4 }) });
  return trText(locale, reason);
}

export function localizeReactionEvent<T extends {
  id: string;
  name: string;
  mechanism: string;
  reasons: string[];
}>(event: T, locale: Locale): T {
  if (locale !== "es") return event;
  const source = REACTIONS.find((reaction) => reaction.id === event.id);
  const overlay = REACTION_TEXT_ES[event.id];
  const note = source?.effects.note;
  return {
    ...event,
    name: event.name === source?.name ? overlay?.name ?? event.name : trText(locale, event.name),
    mechanism: event.mechanism === source?.mechanism
      ? overlay?.mechanism ?? event.mechanism
      : trText(locale, event.mechanism),
    reasons: event.reasons.map((reason) =>
      reason === note ? overlay?.effects?.note ?? reason : localizeReactionReason(reason, locale),
    ),
  } as T;
}

export function statusForActivity(activity: number): EventStatus {
  if (activity <= 0) return "blocked";
  return activity >= 0.8 ? "happened" : "partial";
}
