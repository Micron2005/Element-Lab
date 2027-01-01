import { linkerShare, SALT_PER_ALGINATE, SETS_FROM } from "./amounts";
import { bathKind, bathOfRun, bathPH, bathVerdict, bathVerdicts, bathWaterPct, type BathVerdict } from "./bath";
import { benchById, localizeBenchIngredient } from "./library";
import { chalkDissolved, oxygenShare } from "./conditions";
import { ACID_MOL_PER_GRAM, swappingMetals } from "./heat";
import { CUSTOM_PREFIX } from "./custom";
import { WATER_REACTIVE_METAL_IDS } from "./elementIngredients";
import { clashes } from "./violent";
import type { Locale } from "../i18n";
import { tr, trText } from "../i18n";
import { REACTION_TEXT_ES } from "../i18n/data/es/benchReactions";
import type {
  BenchIngredient,
  Conditions,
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
  /**
   * `activity` is how far the reaction goes when it is given all the time it needs. `slow` (1 or more) is how many
   * times longer it takes for a reason that does not change where it ends: an enzyme in the cold links as much, later.
   */
  fit: (ctx: ReactionContext) => { activity: number; reasons: string[]; slow?: number };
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
  /** How many times longer it takes than the rule's time for a reason that leaves its end unchanged (see Reaction.fit). */
  slow?: number;
  /** The share of that reached in the time given: 1 when it has finished. */
  progress: number;
  status: EventStatus;
  reasons: string[];
  setSeconds: number;
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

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

/**
 * The least of each that does what it is put in for, in parts of 100 of the mix. Below it the reaction line says why.
 * Slime: chains have to overlap before borax can tie them into one net, at about 1 to 2 % for PVA of ordinary chain
 * length (from memory); school slime uses about 4 %.
 */
export const SLIME_LEAST_PVA = 2;
/** Gelatin sets to a gel from about 0.5 to 1 % (from memory). */
export const GELATIN_LEAST = 1;
/**
 * Fizz: water holds about 1.45 g of carbon dioxide a litre at 25 °C under one atmosphere of it (0.033 mol; CRC
 * Handbook figure, from memory). That is 0.145 parts of gas to 100 of water: baking soda that gives less makes no bubble.
 */
export const CO2_HELD_PER_100_WATER = 0.145;
/** A thread needs chains enough in the dope to hold together as it leaves the nozzle: published dopes hold 2 to 8 % alginate, 3 to 5 % chitosan, 10 to 30 % silk (from memory). */
export const THREAD_LEAST = 2;
/** Carbon dioxide that the carbonates of this mix can give, in parts of 100: 44 g from 84 g of baking soda, or from 100 g of chalk. */
export const gasFromCarbonates = (ctx: Pick<ReactionContext, "amount">): number => (ctx.amount("sodium-bicarbonate") * 44) / 84 + (ctx.amount("caco3") * 44) / 100;
/**
 * Z17-2: what a mole of each salt does to baking soda: the moles it takes and the carbon dioxide it gives. The metal takes
 * carbonate out of the water as a solid, and the hydrogen that came with it frees the rest:
 * - Ca²⁺ + 2 HCO₃⁻ → CaCO₃ + CO₂ + H₂O, the bag that swells at school;
 * - zinc and copper fall out as basic carbonates and so free more: 5 Zn²⁺ + 10 HCO₃⁻ → Zn₅(CO₃)₂(OH)₆ + 8 CO₂ + 2 H₂O, and
 *   2 Cu²⁺ + 4 HCO₃⁻ → Cu₂CO₃(OH)₂ + 3 CO₂ + H₂O (malachite);
 * - Fe³⁺ + 3 HCO₃⁻ → Fe(OH)₃ + 3 CO₂. It is sour enough to eat chalk too: 2 Fe³⁺ + 3 CaCO₃ + 3 H₂O → 2 Fe(OH)₃ + 3 Ca²⁺ + 3 CO₂.
 * Copper and zinc salts on chalk are left out: that goes slowly.
 */
const SALT_FIZZ: Record<string, { takes: number; gives: number; onChalk: number }> = {
  fecl3: { takes: 3, gives: 3, onChalk: 1.5 }, cuso4: { takes: 2, gives: 1.5, onChalk: 0 }, zncl2: { takes: 2, gives: 1.6, onChalk: 0 }, cacl2: { takes: 2, gives: 1, onChalk: 0 },
};
/** Salts that set gas free from the carbonates of this mix, whether or not there is enough of them to see it. */
export const fizzingSalts = (present: ReadonlySet<string>): string[] => Object.keys(SALT_FIZZ).filter((id) => present.has(id) && (present.has("sodium-bicarbonate") || (SALT_FIZZ[id].onChalk > 0 && present.has("caco3"))));
/**
 * C11-6: the carbon dioxide a mix really sets free, in parts of 100: the smaller of what its carbonates can give and
 * what its acid can free. One acid hydrogen frees one CO₂ from baking soda (NaHCO₃ + H⁺ → Na⁺ + H₂O + CO₂), two free
 * one from chalk (CaCO₃ + 2 H⁺). Citric acid counts with its three, as in the textbook equation for a bath bomb;
 * the library's acetic acid is a 2 % solution. Lye in the pot takes the acid first, and baking soda, which dissolves,
 * meets the acid before chalk does. `soda` and `chalk` are the parts of each that the acid took.
 * Z17-2: salts of calcium, zinc, copper and iron set gas free from baking soda as well, with no acid in the pot: see SALT_FIZZ.
 */
export function gasFreed(ctx: Pick<ReactionContext, "amount">): { gas: number; soda: number; chalk: number; salts: string[] } {
  const lye = ctx.amount("sodium-hydroxide") / 40.0;
  const acid = Math.max(0, Object.entries(ACID_MOL_PER_GRAM).reduce((sum, [id, mol]) => sum + ctx.amount(id) * mol, 0) - lye);
  // Lye that no acid took turns baking soda into washing soda, which gives no gas.
  const spare = Math.max(0, lye - Object.entries(ACID_MOL_PER_GRAM).reduce((sum, [id, mol]) => sum + ctx.amount(id) * mol, 0));
  const soda = Math.min(ctx.amount("sodium-bicarbonate") / 84.01, acid);
  const chalk = Math.min(ctx.amount("caco3") / 100.09, (acid - soda) / 2);
  let [sodaLeft, chalkLeft] = [Math.max(0, ctx.amount("sodium-bicarbonate") / 84.01 - soda - spare), ctx.amount("caco3") / 100.09 - chalk];
  let moles = soda + chalk;
  const salts: string[] = [];
  for (const [id, { takes, gives, onChalk }] of Object.entries(SALT_FIZZ)) {
    const salt = ctx.amount(id) / MOLAR[id];
    const onSoda = Math.min(salt, sodaLeft / takes);
    const onRest = onChalk ? Math.min(salt - onSoda, chalkLeft / onChalk) : 0;
    sodaLeft -= onSoda * takes;
    chalkLeft -= onRest * onChalk;
    if (onSoda + onRest > 0) salts.push(id);
    moles += onSoda * gives + onRest * onChalk;
  }
  return { gas: 44.01 * moles, soda: soda * 84.01, chalk: chalk * 100.09, salts };
}
/** Parts of sulfur to a hundred of rubber below which there are too few links to count. The recipes that use least take about a third of a part. */
export const SULFUR_LEAST = 0.25;
/** Parts of sulfur to a hundred of rubber from which the rubber is fully linked. Ordinary recipes take 2 to 3.5, and those that save sulfur 1 to 1.7. */
export const SULFUR_FULL = 2;
/** Latex is rubber in water: the concentrate that is sold is about 60 % rubber by weight (from memory; fresh from the tree it is 30 to 40 %). */
export const LATEX_RUBBER_SHARE = 0.6;
const shareOf = (experiment: Experiment, id: string) => experiment.parts.reduce((sum, part) => sum + (part.id === id ? part.pct : 0), 0);
type Rubber = Pick<ReactionContext, "experiment" | "present" | "cure">;
/**
 * Sulfur by itself links rubber slowly: about 5 hours at 140 °C (technical notes give 5 to 6 hours at 140 °C, and 5 to
 * 15 hours between 130 and 160 °C; Wikipedia, "Sulfur vulcanization": "sulfur, by itself, is a slow vulcanizing
 * agent"). Zinc oxide as activator brings it to about 3 hours (Coran, "Vulcanization", in The Science and Technology
 * of Rubber: from memory). Minutes need an accelerator, and this bench has none: none is assumed.
 */
export const SULFUR_CURE_HOURS = 5;
export const ZNO_CURE_HOURS = 3;
/** The temperature those hours are for. */
export const CURE_MEASURED_AT_C = 140;
/** Each 10 °C more halves the time of a cure, and each 10 °C less doubles it: the rule of thumb of the rubber trade (from memory). */
export const CURE_DOUBLES_EVERY_C = 10;
/** How long sulfur needs at this heat until about 95 % of its links are there, in seconds. */
export function cureSeconds(ctx: Rubber): number {
  const hours = ctx.present.has("zno") ? ZNO_CURE_HOURS : SULFUR_CURE_HOURS;
  return hours * 3600 * 2 ** ((CURE_MEASURED_AT_C - ctx.experiment.conditions.tempC) / CURE_DOUBLES_EVERY_C);
}
/** How much of the links of a full cure the time at this heat has made, 0 to 1: fast at first and ever more slowly, like every reaction here. */
export function cureTimeDone(ctx: Rubber): number {
  const had = Math.max(0, ctx.experiment.conditions.cureMinutes) * 60;
  const needs = cureSeconds(ctx);
  if (had >= needs) return 1;
  return had > 0 ? Math.min(1, (1 - 0.05 ** (had / needs)) / 0.95) : 0;
}
/**
 * Until about a tenth of the links are there the rubber still flows: on a cure meter that point (t10) marks where the
 * cure sets in (from memory). From there on it is a piece, weak at first.
 */
export const CURE_HOLDS_FROM = 0.1;
/** Hot for long enough for the first sulfur links to hold the rubber, with or without enough sulfur for it. */
export function hotEnough(ctx: Rubber): boolean {
  return ctx.present.has("sulfur") && cureTimeDone(ctx) > CURE_HOLDS_FROM;
}
/** How much of a full recipe's sulfur is there: 0 at the least that links, 1 from the amount of an ordinary recipe. */
export function sulfurShare(ctx: Rubber): number {
  if (!ctx.present.has("sulfur")) return 0;
  const rubber = shareOf(ctx.experiment, "latex") * LATEX_RUBBER_SHARE;
  return rubber <= 0 ? 1 : clamp01(((100 * shareOf(ctx.experiment, "sulfur")) / rubber - SULFUR_LEAST) / (SULFUR_FULL - SULFUR_LEAST));
}
/**
 * How much of the links that sulfur can make in rubber are made: 0 is none, 1 is all. It grows with the sulfur, from
 * the least that links to the amount of an ordinary recipe, and with the time in the heat, from the point where the
 * rubber first holds to the full cure. Nothing in it steps.
 */
export function cureShare(ctx: Rubber): number {
  if (ctx.cure !== undefined) return ctx.cure;
  if (!hotEnough(ctx)) return 0;
  return sulfurShare(ctx) * clamp01((cureTimeDone(ctx) - CURE_HOLDS_FROM) / (1 - CURE_HOLDS_FROM));
}
/**
 * Left in the heat long after it is cured, natural rubber loses links again (reversion), the faster the hotter
 * (Alam et al., Polymers 16(7), 876, 2024: "the reversion rates are increased with increasing vulcanization
 * temperature"). How much is our own estimate: 15 % of the strength for each doubling of the time beyond twice the
 * cure time, and at most 60 %. Returns the share of the strength that is left.
 */
export function overCureLeft(ctx: Rubber): number {
  const had = Math.max(0, ctx.experiment.conditions.cureMinutes) * 60;
  const times = had / Math.max(cureSeconds(ctx), 1);
  return times <= 2 ? 1 : Math.max(0.4, 1 - 0.15 * Math.log2(times / 2));
}
/** From about this heat rubber itself breaks down in air (from memory: natural rubber softens and turns sticky near 200 °C). */
export const RUBBER_BREAKS_DOWN_C = 200;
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
/**
 * Too little sulfur to be called cured, however long it is heated: none that links, or so little that the piece
 * with every link it can get is still only partly cured. The line of the reaction and the warning both ask this,
 * so they change at the same amount of sulfur.
 */
export function shortOfSulfur(ctx: Rubber): boolean {
  if (!ctx.present.has("sulfur")) return false;
  const share = sulfurShare(ctx);
  return share <= 0 || statusForActivity(SETS_FROM + (1 - SETS_FROM) * share) === "partial";
}
/** Metals that weak acid eats at once, giving hydrogen. */
export const ACID_METALS: readonly string[] = ["iron-powder", "element-zn", "element-mg", "element-mn"];
/** Zinc holds out in weaker lye than aluminium does: it dissolves from about here on (Pourbaix diagram of zinc, from memory: above pH 12.5 to 13). */
const ZINC_IN_LYE_PH = 13;
/** The metals in this mix that dissolve and give off hydrogen. Aluminium has a skin that only strong base opens. */
export function gassingMetals(ctx: Pick<ReactionContext, "present" | "effectivePH" | "waterPct"> & Partial<Pick<ReactionContext, "experiment">>): string[] {
  // C11-2: a jet pushed into a sour bath, or into lye, meets that liquid: the pH of the bath counts as that of a pot does.
  const bath = ctx.experiment ? bathOfRun(ctx.experiment) : undefined;
  const sourBath = Boolean(bath) && bath !== "cuso4" && (bath === "formic-acid" || (bathKind(bath as string) === "watery" && bathPH(bath as string) < 6.5));
  const lyeBath = Boolean(bath) && bathKind(bath as string) === "watery" && bathPH(bath as string) > 12;
  const wetAcid = sourBath || (hasAny(ctx.present, acidIds) && ctx.effectivePH < 6.5 && (ctx.waterPct >= 1 || ctx.present.has("formic-acid")));
  const strongBase = lyeBath || (ctx.effectivePH > 12 && ctx.waterPct >= 1);
  const found = [...(wetAcid ? ACID_METALS.filter((id) => ctx.present.has(id)) : []), ...(strongBase && ctx.present.has("element-al") ? ["element-al"] : []),
    // Z17-8: Zn + 2 OH⁻ + 2 H₂O → Zn(OH)₄²⁻ + H₂.
    ...(ctx.present.has("element-zn") && ((lyeBath && bathPH(bath as string) >= ZINC_IN_LYE_PH) || (ctx.effectivePH >= ZINC_IN_LYE_PH && ctx.waterPct >= 1)) ? ["element-zn"] : [])];
  // C12-1: iron(III) chloride is as sour as an acid, and magnesium gives off hydrogen in copper sulfate too, in the pot as in the bath.
  return [...new Set([...found, ...(ctx.experiment ? swappingMetals(ctx.experiment).gas : [])])];
}

/**
 * Z17-10: what the hydrogen of a metal in acid or lye turns into a gas far worse than hydrogen, and the gas it makes.
 * The freshly made hydrogen reaches these elements before it can pair up: arsenic gives arsine (AsH₃), antimony stibine (SbH₃),
 * selenium and tellurium their hydrides, phosphorus phosphine, sulfur hydrogen sulfide. All are poisonous at a few parts
 * in a million, and arsine is the worst of them: it also breaks red blood cells.
 */
export const HYDRIDE_GASES = { "element-as": "arsine", "element-sb": "stibine", "element-se": "selenide", "element-te": "telluride", "element-p": "phosphine", sulfur: "sulfide" } as const;
/** Those of them in this mix, where a metal is giving off hydrogen. Each as [ingredient, gas]. */
export function hydrideGases(ctx: Parameters<typeof gassingMetals>[0]): [string, (typeof HYDRIDE_GASES)[keyof typeof HYDRIDE_GASES]][] {
  if (!gassingMetals(ctx).length) return [];
  return Object.entries(HYDRIDE_GASES).filter(([id]) => ctx.present.has(id));
}

/** Ions and swollen chains only meet in a liquid. Two dry powders side by side do nothing. */
const IN_WATER = new Set(["alginate-calcium", "alginate-fe-zn", "borax-pva", "transglutaminase", "phenol-oxidase", "hrp-crosslinking", "catechol-oxidation", "catechol-iron", "chitosan-solubility", "gelatin-thermogel", "protease-digestion", "acid-curd", "heat-gel"]);
// Silk chains can only fold where they can move: a dry powder stays as it is.
const IN_LIQUID = new Set(["genipin-amine", "glutaraldehyde-amine", "silk-beta-sheet"]);
/** The humidity the polyurethane data sheets give their cure times for, in percent. */
export const PU_SHEET_HUMIDITY = 50;
/** Below this the air is taken as bone-dry: there is no water for the glue to react with. */
export const PU_LEAST_HUMIDITY = 1;
/**
 * How many times longer the moisture cure of polyurethane takes than at 50 % humidity. The water comes out of the air,
 * so the cure is reckoned in step with how much the air holds: twice as long at 25 %, half as long at 100 %. Makers
 * say only that "the higher the humidity, the faster the cure" (Bostik Pro-Cure data sheet) and give their figures at
 * 23 °C and 50 %; a study of a moisture-cured polyurethane film found the reaction first order in water (Chemical
 * Engineering Journal Advances, Dec. 2020, hot-melt polyurethane film at 85 % humidity). The straight proportion is
 * this model's reading of that, not a measured curve.
 */
/**
 * Above about this many °C a moisture-cure polyurethane cures so fast that the carbon dioxide from isocyanate and
 * water cannot leave: it foams and blisters. That gas causes bubbles when it forms faster than it escapes is in the
 * makers' patents (search summaries); the 60 °C is this model's own line: data sheets give 5 to about 35 °C for
 * putting such glues on (from memory).
 */
export const PU_BUBBLES_FROM_C = 60;
/**
 * From about this many °C urethane links begin to come apart again into isocyanate and alcohol: about 160 °C in one
 * maker's patent, with breakdown in steps between 200 and 300 °C in a review (search summaries; the sources do not
 * agree to better than that). The heat test has polyurethane break down at 250 °C, in the middle of that range.
 */
export const PU_LINKS_LET_GO_C = 160;
export const puHumiditySlowdown = (humidityPct: number): number => PU_SHEET_HUMIDITY / clamp(humidityPct, PU_LEAST_HUMIDITY, 100);
/** The temperatures, in °C, over which genipin's speed was measured (see genipinWarmth). Outside them the result says so. */
export const GENIPIN_MEASURED_C: readonly [number, number] = [25, 55];
/**
 * How many times longer genipin takes than at 25 °C. Its links form by the Arrhenius law with 63.2 to 67.8 kJ/mol
 * (10 % gelatin with 10 to 15 mM genipin, measured from 25 to 55 °C; the middle, 65.5, is used): about 2.4 times
 * faster for every 10 °C near room temperature, 8 times faster at 50 °C, 7 times slower at 5 °C. It is taken for
 * chitosan and silk as well, for which no figure was found.
 * Nickerson et al., "Kinetic and mechanistic considerations in the gelation of genipin-crosslinked gelatin", Int. J. Biol. Macromol. 2006 (the figures are from the abstract; authors and year from memory): https://www.infona.pl/resource/bwmeta1.element.elsevier-6e79d4dc-4272-33cd-9a03-57b12011fe62
 */
export const genipinWarmth = (tempC: number): number => Math.exp((65500 / 8.314) * (1 / (tempC + 273.15) - 1 / 298.15));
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

/**
 * Parts of sulfur to 100 parts of rubber. Soft rubber has 1 to 5; from about 30 it is ebonite, hard as a comb.
 * C10-8: the rubber is what is in the latex (LATEX_RUBBER_SHARE), not the latex as weighed with its water: before, a
 * correct recipe of 2 parts to 100 of rubber counted as 1.2 and was called too little.
 */
export const sulfurPerRubber = (ctx: Pick<ReactionContext, "amount">): number =>
  ctx.amount("latex") > 0 ? (100 * ctx.amount("sulfur")) / (ctx.amount("latex") * LATEX_RUBBER_SHARE) : 0;

/** The bath a mix is pushed into, if it is pushed into one. */
const bathOf = (ctx: Pick<ReactionContext, "experiment">): string | undefined => {
  const { forming, bathId } = ctx.experiment.conditions;
  return forming === "extrude-bath" && bathId && benchById[bathId] ? bathId : undefined;
};
/** A dope with casein or soy protein that is not sour itself, pushed into a bath sour enough to curdle it. */
export function curdsInBath(ctx: Pick<ReactionContext, "experiment" | "effectivePH" | "amount">): boolean {
  const bath = bathOf(ctx);
  return Boolean(bath) && CURDLES.some((id) => ctx.amount(id) > 0 && bathVerdict(id, bath as string, ctx.effectivePH, false).sets);
}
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
/**
 * C10-15: alginate set from inside. With chalk and an acid and no calcium salt, the calcium comes free all through the
 * mix as the chalk dissolves, so the gel sets evenly, with no lumps: the way even alginate gels are made (Draget,
 * Østgaard and Smidsrød, "Homogeneous alginate gels: a technical approach", Carbohydr. Polym. 14, 159, 1991; from memory).
 */
export function setsFromInside(ctx: Pick<ReactionContext, "present" | "experiment">): boolean {
  const { forming, bathId } = ctx.experiment.conditions;
  const inMix = (id: string) => ctx.experiment.parts.some((part) => part.id === id && part.pct > 0);
  return inMix("alginate") && inMix("caco3") && !inMix("cacl2") && !(forming === "extrude-bath" && bathId === "cacl2") && chalkDissolved(ctx.experiment) > 0.02;
}
/** How long that takes, in seconds: ten minutes, our estimate for chalk powder in a dissolved acid. The published route uses a slow acid (glucono-delta-lactone) and takes hours. */
export const INSIDE_SET_SECONDS = 600;
/** Borax to this much of the chains' weight gives a slime its full net of links: the rule's own figure. */
export const BORAX_FULL_PER_CHAIN = 0.03;
/**
 * C10-13: how many times more borate links a slime has than the full net needs, 1 to 10. More borax makes a slime
 * stiffer, shorter and less sticky: its stiffness goes up about in step with the borax until the chains have no free
 * pairs of OH groups left (from memory of the rheology of polyvinyl alcohol with borax, e.g. Koike, Nemoto, Inoue
 * and Osaki, Macromolecules 28, 1995; the classic school recipe has about a tenth as much borax as polymer). The
 * model stops at ten times: beyond it the slime is taken as stiff as it gets (our estimate).
 */
export function slimeLinkExcess(ctx: ReactionContext): number {
  const chains = diolIds(ctx).reduce((sum, id) => sum + ctx.amount(id), 0);
  return chains <= 0 ? 1 : clamp(ctx.amount("borax") / chains / BORAX_FULL_PER_CHAIN, 1, 10);
}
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

/**
 * How fast an enzyme works at a pH, against its best rate (0 to 1). The textbook bell curve of an enzyme with two
 * groups that must be in the right state, one that has given up its proton and one that still holds it:
 * v = V / (1 + [H+]/K1 + K2/[H+]) (the Michaelis pH functions; Cornish-Bowden, "Fundamentals of Enzyme Kinetics", the
 * chapter on pH; from memory). The two ends of the stated range are taken as the two pK values, so the enzyme runs at
 * about half its best rate at either end of its range, at about a tenth one pH unit outside it and at a hundredth two
 * units outside. Trypsin is the measured case: its rate follows a group of pKa about 7 (histidine 57; from memory),
 * so at pH 7 it runs at about half speed, not at none.
 * Under a hundredth of the best rate counts as none: nothing would show in the ten days the Bench can wait.
 */
export function pHActivity(
  pH: number,
  range: [number, number],
  optimum: number,
): number {
  const [low, high] = range;
  const bell = (value: number) => 1 / (1 + 10 ** (low - value) + 10 ** (value - high));
  const share = clamp01(bell(pH) / bell(clamp(optimum, low, high)));
  return share < 0.01 ? 0 : share;
}

/** The pKa of the first hydroxyl group of dopamine's catechol ring: about 8.9 (from memory). */
export const CATECHOL_PKA = 8.9;
/** The share of its links that iron makes with catechol groups in a sour mix (pH 5.6 to 6.5). */
export const IRON_SOUR_SHARE = 0.4;
/** At this pH and below each iron holds one catechol only and ties no chains together. */
export const IRON_ONE_ARM_PH = 5;
/** Below this pH one-armed iron takes over; from here up to IRON_THREE_ARMS_PH iron holds two catechols. */
export const IRON_TWO_ARMS_PH = 5.6;
/** Above this pH iron holds three catechols. */
export const IRON_THREE_ARMS_PH = 9.1;
/** The highest pH at which the source measured iron with catechol. */
export const IRON_MEASURED_TO_PH = 12;
/**
 * The share of its links that iron makes with catechol groups at a pH (0 to 1), with no step anywhere.
 * Holten-Andersen et al., "pH-induced metal-ligand cross-links inspired by mussel yield self-healing polymer networks
 * with near-covalent elastic moduli", PNAS 2011 (https://pmc.ncbi.nlm.nih.gov/articles/PMC3041094; read as a fetched
 * summary): iron holds one catechol below pH 5.6, two from 5.6 to 9.1 and three above. At pH 5 the mix is a fluid with
 * no links; at pH 8 a sticky gel whose links last 0.07 s; at pH 12 an elastic gel whose links last 2.6 s, with all
 * the iron three-armed. So the links do not fall away above pH 9: the gel stays and gets stiffer. The model counts
 * them the same from pH 7.5 up (it has no figure for "stiffer") and says so; above pH 12 nothing was measured.
 * The 40 % for the sour side and the even rise from pH 6.5 to 7.5 are this model's own.
 */
export function ironLinkShare(pH: number): number {
  if (pH >= 7.5) return 1;
  if (pH >= 6.5) return IRON_SOUR_SHARE + (1 - IRON_SOUR_SHARE) * (pH - 6.5);
  if (pH >= IRON_TWO_ARMS_PH) return IRON_SOUR_SHARE;
  return IRON_SOUR_SHARE * clamp01((pH - IRON_ONE_ARM_PH) / (IRON_TWO_ARMS_PH - IRON_ONE_ARM_PH));
}
/**
 * How many times more slowly air oxidises a catechol at a pH than at pH 9, where the rule's 16 h were measured.
 * Herlinger, Jameson and Linert, "Spontaneous autoxidation of dopamine", J. Chem. Soc., Perkin Trans. 2, 1995
 * (https://pubs.rsc.org/en/Content/ArticleLanding/1995/P2/P29950000259): between pH 7 and 9 the rate is first order in
 * dopamine and in oxygen and falls tenfold for each pH unit lower, because oxygen takes a hydrogen atom from the form
 * of dopamine that has given up one proton. So the rate follows the share of that form, 1 / (1 + 10^(pKa - pH)):
 * tenfold per pH unit below the pKa, levelling off above it. Their rate constant (0.47 L/mol/s at 25 °C) with the
 * oxygen of air-saturated water (about 0.26 mmol/L; from memory) gives 95 % in about half a day at pH 9, which agrees
 * with the 16 h of the rule. Measured for dopamine; used for mussel protein too, whose catechol is a little less acid.
 */
export const CATECHOL_TOO_SLOW = 1000;
export const catecholPHSlowdown = (pH: number): number => {
  const share = (value: number) => 1 / (1 + 10 ** (CATECHOL_PKA - value));
  return share(9) / share(clamp(pH, 0, 14));
};

const GAS_R = 8.314;
/**
 * What an enzyme's reaction needs to start, in kJ/mol. About 50 is the usual textbook figure: it makes the rate double
 * for every 10 °C near room temperature (Q10 of 2; from memory, e.g. Cornish-Bowden, "Fundamentals of Enzyme
 * Kinetics", the chapter on temperature). One figure for all enzymes here: none of them has a measured one in the library.
 */
export const ENZYME_ACTIVATION_KJ = 50;
const enzymeCurves = new Map<string, { unfoldingKJ: number; midK: number }>();

/** The rate of an enzyme at a temperature in kelvin, before it is set against its best: the rise times the share still folded. */
const enzymeRate = (kelvin: number, curve: { unfoldingKJ: number; midK: number }) =>
  Math.exp((-ENZYME_ACTIVATION_KJ * 1000) / (GAS_R * kelvin)) /
  (1 + Math.exp(((curve.unfoldingKJ * 1000) / GAS_R) * (1 / curve.midK - 1 / kelvin)));

/** The heat of unfolding and the half-way temperature that put the peak at the best temperature and 1 % of it where the enzyme is listed as denatured. */
function enzymeCurve(optT: number, denatureT: number): { unfoldingKJ: number; midK: number } {
  const key = `${optT}/${denatureT}`;
  const known = enzymeCurves.get(key);
  if (known) return known;
  const best = optT + 273.15;
  const gone = denatureT + 273.15;
  // The top of the curve is where the rise and the unfolding balance: there K = Ea / (dH - Ea).
  const curveFor = (unfoldingKJ: number) => ({
    unfoldingKJ,
    midK: 1 / (1 / best + (GAS_R * Math.log(ENZYME_ACTIVATION_KJ / (unfoldingKJ - ENZYME_ACTIVATION_KJ))) / (unfoldingKJ * 1000)),
  });
  let low = ENZYME_ACTIVATION_KJ * 1.05;
  let high = 5000;
  for (let step = 0; step < 60; step += 1) {
    const middle = (low + high) / 2;
    const curve = curveFor(middle);
    if (enzymeRate(gone, curve) / enzymeRate(best, curve) > 0.01) low = middle;
    else high = middle;
  }
  const curve = curveFor((low + high) / 2);
  enzymeCurves.set(key, curve);
  return curve;
}

/**
 * How fast an enzyme works at a temperature, against its best rate (0 to 1): one smooth curve, with no edge.
 * Below the best temperature the rate rises as for any reaction (Arrhenius, with ENZYME_ACTIVATION_KJ). Above it the
 * enzyme unfolds: the share still folded is 1 / (1 + K), with K = exp(dH/R (1/Tm - 1/T)), the two-state picture of
 * unfolding that also underlies the "equilibrium model" of Daniel and Danson ("The dependence of enzyme activity on
 * temperature: determination and validation of parameters", Biochem. J. 2007: https://pubmed.ncbi.nlm.nih.gov/17092210/).
 * The heat of unfolding dH and the half-way temperature Tm are not measured values: they are worked out for each
 * enzyme so that the top of the curve lies at its listed best temperature and the rate is 1 % of the best at the
 * temperature where it is listed as denatured (they come out at 300 to 600 kJ/mol, the size found for small proteins;
 * from memory). Cold only slows an enzyme: at 5 °C one with its best at 37 °C still runs at about a tenth.
 * Under a hundredth of the best rate counts as none, as for pH.
 */
export function enzymeWarmth(tempC: number, enzyme: Pick<NonNullable<BenchIngredient["enzyme"]>, "optT" | "denatureT">): number {
  if (!(enzyme.denatureT > enzyme.optT)) return tempC <= enzyme.optT ? 1 : 0;
  if (tempC >= enzyme.denatureT) return 0;
  const curve = enzymeCurve(enzyme.optT, enzyme.denatureT);
  const share = clamp01(enzymeRate(tempC + 273.15, curve) / enzymeRate(enzyme.optT + 273.15, curve));
  return share < 0.01 ? 0 : share;
}

export function enzymeActivity(
  ingredient: BenchIngredient,
  ctx: ReactionContext,
): { activity: number; reasons: string[]; slow: number } {
  const enzyme = ingredient.enzyme;
  if (!enzyme) {
    return { activity: 0, reasons: [tr("en", "bench.reaction.reason.enzymeParameters")], slow: 1 };
  }
  const reasons: string[] = [];
  const temp = ctx.experiment.conditions.tempC;
  const temperatureFactor = enzymeWarmth(temp, enzyme);
  if (temperatureFactor === 0) {
    reasons.push(tr("en", temp > enzyme.optT ? "bench.reaction.reason.denatured" : "bench.reaction.reason.tooColdEnzyme", { temperature: temp }));
  } else if (temperatureFactor < 0.995) {
    reasons.push(tr("en", temp < enzyme.optT ? "bench.reaction.reason.belowOptimum" : "bench.reaction.reason.aboveOptimum", {
      temperature: temp,
      optimum: enzyme.optT,
      percent: Math.max(1, Math.round(temperatureFactor * 100)),
    }));
  }

  const phFactor = pHActivity(ctx.effectivePH, enzyme.pHRange, enzyme.optPH);
  if (phFactor === 0) {
    reasons.push(tr("en", "bench.reaction.reason.phRange", {
      min: reasonNumber(enzyme.pHRange[0]),
      max: reasonNumber(enzyme.pHRange[1]),
    }));
  } else if (ctx.effectivePH < enzyme.pHRange[0] || ctx.effectivePH > enzyme.pHRange[1]) {
    reasons.push(tr("en", "bench.reaction.reason.phOutside", {
      ph: reasonPH(ctx.effectivePH),
      min: reasonNumber(enzyme.pHRange[0]),
      max: reasonNumber(enzyme.pHRange[1]),
      percent: Math.max(1, Math.round(phFactor * 100)),
    }));
  } else if (phFactor < 0.995) {
    reasons.push(tr("en", "bench.reaction.reason.phOptimum", {
      ph: reasonPH(ctx.effectivePH),
      optimum: reasonNumber(enzyme.optPH),
      percent: Math.max(1, Math.round(phFactor * 100)),
    }));
  }
  let oxygenFactor = 1;
  // C10-5: an oxidase works with the oxygen dissolved in the mix, which follows its partial pressure above it.
  const oxygen = enzyme.needsO2 ? enzymeOxygenRate(oxygenShare(ctx.experiment.conditions)) : 1;
  if (enzyme.needsO2 && ctx.experiment.conditions.atmosphere !== "air") {
    oxygenFactor = 0;
    reasons.push(tr("en", "bench.reaction.reason.needsOxygen"));
  } else if (enzyme.needsO2 && oxygen < 0.9) {
    reasons.push(tr("en", "bench.reaction.reason.thinAir", { times: Number((1 / oxygen).toPrecision(2)) }));
  }
  let waterFactor = 1;
  if (ctx.waterPct < 30) {
    waterFactor = 0.2 + 0.8 * clamp01((ctx.waterPct - 10) / 20);
    reasons.push(tr("en", "bench.reaction.reason.tooDry"));
  }

  // Short of being denatured an enzyme is only slow: given the time it links or cuts as much (`slow`). Below its best
  // temperature it is simply colder; above it, in the picture the curve comes from (Daniel and Danson, see
  // enzymeWarmth), a share of it is folded out of shape at any moment and folds back, which slows it without wearing
  // it out. Lasting damage is the "denatured" line, where it stops.
  // A pH away from the best one does the same: the bell curve of pHActivity is the share of enzyme whose two working
  // groups hold the right protons at that moment, which goes back and forth and wears nothing out (the Michaelis pH
  // functions; Cornish-Bowden, "Fundamentals of Enzyme Kinetics"; from memory). So it only slows, as cold does.
  // Lasting loss by pH is another matter, the pH where the protein unfolds for good. From memory: most enzymes below
  // about pH 3 or above about 11, pepsin already above about pH 7 to 8. The library lists no such range for its
  // enzymes, so the model's stop stands in for it: two pH units outside the working range, where the rate is under a
  // hundredth, counts as none (for every enzyme of the library that lies at or beyond pH 3 and 10).
  const works = temperatureFactor > 0 && phFactor > 0;
  return {
    activity: works ? clamp01(oxygenFactor * waterFactor) : 0,
    reasons,
    slow: works ? 1 / (temperatureFactor * phFactor * (oxygenFactor > 0 ? oxygen : 1)) : 1,
  };
}
/**
 * How fast an oxidase works with this share of room air's oxygen, beside room air (C10-5). Laccase and tyrosinase are
 * half as fast at about 20 to 50 µmol of oxygen a litre, and water under room air holds about 260 µmol a litre: the
 * Michaelis curve with the half-rate point at 0.15 of room air (both figures from memory).
 */
export const OXIDASE_HALF_RATE_AT = 0.15;
export const enzymeOxygenRate = (share: number): number => (Math.max(0, share) * (1 + OXIDASE_HALF_RATE_AT)) / (Math.max(0, share) + OXIDASE_HALF_RATE_AT);
/**
 * How much slower air oxidises a catechol with this share of room air's oxygen (C10-5): the rate goes with the oxygen
 * dissolved (first order in oxygen; Herlinger, Jameson and Linert, J. Chem. Soc. Perkin Trans. 2, 1995; from memory).
 */
export const catecholOxygenSlowdown = (conditions: Pick<Conditions, "pressureKPa" | "atmosphere">): number => 1 / Math.max(oxygenShare(conditions), 1e-6);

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
/**
 * How much of a link's extent one chain former has, beside the average the reaction line shows (C10-1). Genipin and
 * glutaraldehyde tie amines: in a blend the chain rich in amines is linked in full and the one with few only lightly,
 * each as it would be alone. Before, both got the average, so silk in a blend with casein came out stronger than either
 * recipe gives it. 1 for every other link.
 */
export function linkShareOf(reactionId: string, chainId: string, ctx: ReactionContext): number {
  const chains = reactionId === "genipin-amine" ? amineTargets : reactionId === "glutaraldehyde-amine" ? glutaraldehydeTargets : undefined;
  if (!chains) return 1;
  const average = amineShare(ctx, chains).factor;
  return average > 0 ? (FEW_AMINES.includes(chainId) ? FEW_AMINES_SHARE : 1) / average : 1;
}
const catecholTargets = ["silk-fibroin", "mfp5", "gelatin", "dopamine"];
/**
 * What a filler adds to the strength of a film (C10-6): `gain` is the share added at the loading `best`, both as shares
 * of what is left when the liquid has gone; from `limit` on it clumps and weakens the piece. The figures are from
 * films of polyvinyl alcohol cast from water, and the model takes them for other polymers too (an estimate):
 * - nanotubes: 0.8 % of single-walled tubes gave 48 % more strength and 78 % more stiffness (Liu, Barber, Nuriel and
 *   Wagner, Adv. Funct. Mater. 15, 975, 2005, as cited by Hou et al., ACS Nano 2009; from a search summary).
 * - graphene oxide: 0.7 % gave 76 % more strength (Liang et al., Adv. Funct. Mater. 19, 2297, 2009; the figure from memory).
 * - graphene that is not oxidised does not spread in water by itself: taken at about half of the oxide's gain (our estimate).
 * - silica: the best loading lies at 6 to 7 %, and beyond it the particles clump; gains reported run from 50 % to
 *   more than 100 % (several small studies, from a search summary). The model takes the lower figure.
 * - cellulose nanofibrils: about 40 % at 5 % (from memory).
 * - gold and silver particles colour a film or kill germs: no gain in strength is known for them.
 */
export const FILLERS: Record<string, { gain: number; best: number; limit: number }> = {
  cnt: { gain: 0.48, best: 0.008, limit: 0.03 },
  "graphene-oxide": { gain: 0.75, best: 0.007, limit: 0.03 },
  graphene: { gain: 0.4, best: 0.01, limit: 0.03 },
  silica: { gain: 0.5, best: 0.06, limit: 0.07 },
  cnf: { gain: 0.4, best: 0.05, limit: 0.1 },
  "gold-np": { gain: 0, best: 0.02, limit: 0.02 },
  "silver-np": { gain: 0, best: 0.02, limit: 0.02 },
};
const fillerIds = Object.keys(FILLERS);
/** What leaves a piece as it dries: the solvents, and whatever else is marked as volatile. */
export const evaporates = (id: string) => benchById[id]?.category === "solvent" || benchById[id]?.volatile === true;
/** What is left of the mix when the liquid has gone, in parts of 100. Of latex that is its rubber. */
export const solidsOf = (experiment: Experiment): number =>
  experiment.parts.reduce((total, part) => total + (part.pct <= 0 || evaporates(part.id) ? 0 : part.id === "latex" ? part.pct * LATEX_RUBBER_SHARE : part.pct), 0);
/** How many times stronger this much of a filler makes a film, up to its limit: 1 is no gain. `share` is of the solids. */
export const fillerGainOf = (id: string, share: number): number => {
  const filler = FILLERS[id];
  return filler && share > 0 ? 1 + filler.gain * Math.min(1, share / filler.best) : 1;
};
/** Each filler of a mix with its share of the solids and what it adds. */
export function fillersOf(experiment: Experiment): { id: string; share: number; gain: number; over: boolean }[] {
  const solids = Math.max(solidsOf(experiment), 1);
  return experiment.parts.filter((part) => part.pct > 0 && part.id in FILLERS).map((part) => {
    const share = part.pct / solids;
    return { id: part.id, share, gain: fillerGainOf(part.id, share), over: share > FILLERS[part.id].limit };
  });
}
/** The fizz of this mix comes from a metal salt alone: there is no acid in it. */
export const fizzBySalt = (present: ReadonlySet<string>): boolean => !acidIds.some((id) => present.has(id)) && fizzingSalts(present).length > 0;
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
  enzymeIds: readonly string[],
): { activity: number; reasons: string[]; slow: number; selected?: string } {
  // The fastest of the enzymes present does the work.
  const candidates = enzymeIds
    .filter((id) => ctx.present.has(id))
    .map((id) => ({ id, ...enzymeActivity(benchById[id], ctx) }))
    .sort((a, b) => b.activity / b.slow - a.activity / a.slow);
  const best = candidates[0];
  return best
    ? { activity: best.activity, reasons: best.reasons, slow: best.slow, selected: best.id }
    : { activity: 0, reasons: [tr("en", "bench.reaction.reason.requiredEnzyme")], slow: 1 };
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
  // A protease cuts protein chains and nothing else. Itself it does not count: alone in water it has nothing to cut.
  const protein = [...ctx.present].some((id) => isProtein(id) && benchById[id]?.category !== "enzyme");
  const otherEnzyme = [...ctx.present].some(
    (id) => benchById[id]?.category === "enzyme" && !["trypsin", "papain", "proteinase-k"].includes(id),
  );
  return protein || otherEnzyme ? 1 : 0;
}

export const PROTEASES: readonly string[] = ["trypsin", "papain", "proteinase-k"];
/**
 * An hour: the time a protease at its best warmth and pH needs to cut through a gel when there is one part of it to
 * ten of protein. An estimate, no measured figure for a gelatin gel was found: digests in a gel are run for 30 minutes
 * to overnight at 37 °C, with one part of enzyme to ten to a hundred of protein (laboratory protocols; from memory),
 * and a collagen gel in collagenase lost its mass over about 90 minutes at 37 °C (from a search summary).
 */
const PROTEASE_HOUR = 3600;
/** How fast the protease in this mix works against its best rate, 0 to 1: its warmth and its pH. */
export function proteaseRate(ctx: ReactionContext): number {
  const enzyme = enzymeFit(ctx, PROTEASES);
  return (enzyme.activity / enzyme.slow) * proteinaseTargetFactor(ctx);
}
/**
 * The seconds a protease needs to cut about 95 % of what it will. Half the rate takes twice as long, and so does half
 * the enzyme for the same protein: with one part to a hundred it is ten hours, an overnight digest.
 */
export function proteaseSeconds(ctx: ReactionContext): number {
  const rate = proteaseRate(ctx);
  if (rate <= 0) return 0;
  const enzyme = PROTEASES.reduce((sum, id) => sum + ctx.amount(id), 0);
  const protein = [...ctx.present].reduce((sum, id) => sum + (isProtein(id) && !PROTEASES.includes(id) ? ctx.amount(id) : 0), 0);
  // C10-17: no floor under the dose. Before, anything under one part to a thousand of protein counted as one to a
  // thousand, so a trace of 0.0001 % still "digested" the gel in four days (and earned the enzyme quest its stars).
  const dose = protein > 0 ? clamp(enzyme / protein / 0.1, 1e-9, 10) : 1;
  return PROTEASE_HOUR / rate / dose;
}

/** The chain formers of a dope whose fate in the bath is told on the bath's own line (see BathVerdict.by). */
function verdictsHere(ctx: Pick<ReactionContext, "experiment" | "effectivePH">, silkFolded: boolean): { id: string; pct: number; verdict: BathVerdict }[] {
  return bathVerdicts(ctx.experiment, ctx.effectivePH, silkFolded).filter(({ verdict }) => verdict.by === "bath");
}
/**
 * The chain formers whose chains a link ties. Undefined: any chain in the mix (C10-1). A link makes stronger only the
 * chains that can take it: β-sheets are silk's, calcium ties alginate, borate ties diols. Before, one such link in a
 * blend raised the whole piece, so a strong fibre kept its strength when most of it was swapped for something weak.
 */
export function linkChains(id: string, ctx: Pick<ReactionContext, "present" | "experiment">): readonly string[] | undefined {
  switch (id) {
    case "alginate-calcium":
    case "alginate-fe-zn":
      return ["alginate"];
    case "borax-pva":
      return [...ctx.present].filter((item) => benchById[item]?.tags.includes("diol"));
    case "transglutaminase":
      return [...proteinTargets, ...[...ctx.present].filter(ownProtein)];
    case "phenol-oxidase":
    case "hrp-crosslinking":
      return catecholTargets;
    case "catechol-iron":
      return ctx.present.has("mfp5") ? ["mfp5"] : undefined;
    case "genipin-amine":
      return amineTargets;
    case "glutaraldehyde-amine":
      return glutaraldehydeTargets;
    case "chitosan-solubility":
      return ctx.present.has("alginate") && !bathOf(ctx) ? ["chitosan", "alginate"] : ["chitosan"];
    case "silk-beta-sheet":
      return ["spider-silk", "silk-fibroin"];
    case "latex-cure":
      return ["latex"];
    case "pu-moisture-cure":
      return ["pu"];
    case "heat-gel":
      return HEAT_SETS;
    case "gelatin-thermogel":
      return ["gelatin"];
    default:
      return undefined;
  }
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
      const amount = enough(ctx, ["borax"], diolIds(ctx), BORAX_FULL_PER_CHAIN);
      // In water, too few chains make no net: see SLIME_LEAST_PVA.
      if (ctx.waterPct >= 50 && diolIds(ctx).reduce((sum, id) => sum + ctx.amount(id), 0) < SLIME_LEAST_PVA) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.slimeTooThin")] };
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
      return { activity, reasons, slow: enzyme.slow };
    },
    network: 0.6,
    // 108 min at the enzyme's best (50 °C, pH 6), which the rule turns into 3.5 h at 37 °C, where it was measured:
    // 10 % gelatin with chitosan (buffered near pH 5) and 10–40 U/g of enzyme gels after 4–18 min, is left 3.5 h, and
    // is stiffest after 210 min.
    // da Silva et al., "Enzymatically Cross-Linked Gelatin/Chitosan Hydrogels", Macromol. Biosci. 2014: https://pmc.ncbi.nlm.nih.gov/articles/PMC5412957
    // C2: it was 100 min while an enzyme's rate fell in a straight line to nothing at the edge of its pH range. With
    // the bell-shaped curve the enzyme is faster at pH 7, so the figure at its best is set anew to keep the measured 3.5 h.
    // C17: with the smooth temperature curve (enzymeWarmth) the enzyme runs at 51 % of its best at 37 °C, not 71 %,
    // so the figure at its best becomes 108 min: 108 min / 0.514 is the measured 3.5 h.
    setSeconds: 6480,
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
      return { activity, reasons, slow: enzyme.slow };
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
      return { activity: enzyme.activity * peroxideFactor * target * amount.factor, reasons, slow: enzyme.slow };
    },
    network: 0.55,
    // 40 min: silk fibroin with peroxidase at 37 °C gels after 4–23 min and has 90 % of its links after 1600–2400 s.
    // Hasturk et al., "Enzymatically crosslinked silk and silk-gelatin hydrogels with tunable gelation kinetics…", Biomaterials 2020: https://pmc.ncbi.nlm.nih.gov/articles/PMC7667870
    // C17: 34 min at the enzyme's best (30 °C), which the smooth temperature curve (enzymeWarmth) turns into the same
    // 52 min at 37 °C, where it was measured, that the rule gave before (it was 40 min at its best with the straight line).
    setSeconds: 2040,
    effects: {},
    mechanism: "HRP uses a small amount of peroxide to couple compatible groups.",
  }),
  rule({
    id: "catechol-oxidation",
    name: "Catechol oxidation",
    needs: (_exp, present) => hasAny(present, ["dopamine", "mfp5"]),
    // No pH switches it on: air oxidises a catechol at any pH, only ever more slowly in a sourer mix. The pH is in
    // its time (catecholPHSlowdown), so the result says how far it has come in the time given.
    fit: (ctx) => {
      if (ctx.experiment.conditions.atmosphere !== "air") {
        return { activity: 0, reasons: [tr("en", "bench.reaction.reason.catecholOxygen")] };
      }
      const slower = catecholPHSlowdown(ctx.effectivePH);
      const thinner = catecholOxygenSlowdown(ctx.experiment.conditions);
      // Over a thousand times slower (below about pH 5.6) is 95 % after two years: under a twentieth even in the ten
      // days the Bench can wait. That counts as none, as under a hundredth of an enzyme's rate does.
      if (slower >= CATECHOL_TOO_SLOW) {
        return { activity: 0, reasons: [tr("en", "bench.reaction.reason.catecholVerySlowPH", { ph: reasonPH(ctx.effectivePH) })] };
      }
      const reasons = slower >= 1.5
        ? [tr("en", "bench.reaction.reason.catecholSlowPH", { ph: reasonPH(ctx.effectivePH), times: Number(slower.toPrecision(2)) })]
        : [];
      if (thinner >= 1.1 || thinner <= 0.9) reasons.push(tr("en", thinner > 1 ? "bench.reaction.reason.thinAir" : "bench.reaction.reason.denseAir", { times: Number((thinner > 1 ? thinner : 1 / thinner).toPrecision(2)) }));
      return { activity: 1, reasons };
    },
    network: 0,
    // The time at pH 9; simulate.ts multiplies it by catecholPHSlowdown for the pH of the mix.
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
      // How many of its links iron makes goes with the pH, with no step and no window (see ironLinkShare).
      const pH = ctx.effectivePH;
      const share = ironLinkShare(pH);
      if (share === 0) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.ironOneArm", { ph: reasonPH(pH) })] };
      if (share < 1) {
        return {
          activity: share * amount.factor,
          reasons: [tr("en", "bench.reaction.reason.weakIronCoordination", { ph: reasonPH(pH), percent: Math.max(1, Math.round(share * 100)) }), ...amount.reasons],
        };
      }
      return {
        activity: amount.factor,
        reasons: pH > IRON_THREE_ARMS_PH ? [tr("en", "bench.reaction.reason.ironThreeArms", { ph: reasonPH(pH) }), ...amount.reasons] : amount.reasons,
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
    // Warmth does not switch genipin on or off: it makes it faster or slower (see genipinWarmth), and that is in its time.
    fit: (ctx) => {
      const amount = enough(ctx, ["genipin"], amineTargets, 0.005);
      const share = amineShare(ctx, amineTargets);
      return { activity: amount.factor * share.factor, reasons: [...amount.reasons, ...share.reasons] };
    },
    network: 0.45,
    // 24 h: gelatin beads in 1 % genipin at 23 °C have 50 % of their links after 4.8 h, 80 % after 12.9 h and about 90 % after a day.
    // Solorio et al., "Gelatin microspheres crosslinked with genipin for local delivery of growth factors", J. Tissue Eng. Regen. Med. 2010: https://pmc.ncbi.nlm.nih.gov/articles/PMC2974568
    setSeconds: 86400,
    // C1: it said "low-toxicity". The linked material is mild, but free genipin is toxic if swallowed (H301).
    effects: { note: "Genipin turns the linked material blue. Linked genipin is far milder than glutaraldehyde, but what has not reacted is toxic if swallowed." },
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
      // C10-2: the bath's pH decides, not the pot's. A bath with base in it takes the acid out of the jet, and
      // chitosan, which does not dissolve above pH 6.5, comes out as a thread: the standard way it is spun (see bath.ts).
      const bath = bathOf(ctx);
      const verdict = bath ? bathVerdict("chitosan", bath, ctx.effectivePH, false) : undefined;
      if (verdict?.sets && verdict.how === "base") return { activity: 1, reasons: [tr("en", "bench.reaction.reason.chitosanBaseBath", { ph: reasonPH(bathPH(bath as string)) })] };
      if (verdict && !verdict.sets && verdict.why === "noBase") return { activity: 0, reasons: [tr("en", "bench.reaction.reason.chitosanNoBase", { ph: reasonPH(bathPH(bath as string)) })] };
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
      if (liquidShare(ctx) >= 0.5 && ctx.amount("gelatin") < GELATIN_LEAST) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.gelatinTooThin")] };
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
      // Formic acid is a solvent for silk: in a pot of it the chains stay dissolved. They fold once the acid has left
      // (films cast from formic acid are folded as they dry: Um et al., "Structural characteristics and properties of
      // the regenerated silk fibroin prepared from formic acid", Int. J. Biol. Macromol. 2001; from memory).
      if (conditions.forming === "beaker" && ctx.amount("formic-acid") >= 30 && ctx.amount("formic-acid") > ctx.waterPct && !hasAny(ctx.present, ["ethanol", "methanol"])) {
        return { activity: 0, reasons: [tr("en", "bench.reaction.reason.silkInFormic")] };
      }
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
      // In a vacuum there is no moisture to speak of (C10-5): gasState makes a low pressure a vacuum.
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
    // Drier air does not stop the cure or leave it half done: it makes it slower (see puHumiditySlowdown), and that
    // is in its time. Only a dry gas or bone-dry air, with no water at all to react with, leaves the glue liquid.
    fit: (ctx) => {
      const { atmosphere, humidityPct } = ctx.experiment.conditions;
      if (wet(ctx)) {
        return { activity: 1, reasons: [tr("en", "bench.reaction.reason.puWater")] };
      }
      if (atmosphere === "vacuum") {
        return { activity: 0, reasons: [tr("en", "bench.reaction.reason.vacuumMoisture")] };
      }
      if (atmosphere !== "air" || humidityPct < PU_LEAST_HUMIDITY) {
        return { activity: 0, reasons: [tr("en", "bench.reaction.reason.moistureAir")] };
      }
      return {
        activity: 1,
        reasons: humidityPct === PU_SHEET_HUMIDITY ? [] : [tr("en", "bench.reaction.reason.humidityPartial", { humidity: humidityPct, times: puHumiditySlowdown(humidityPct).toFixed(1) })],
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
      if (vulcanizes(ctx)) return { activity: cureActivity(ctx), reasons: [tr("en", "bench.reaction.reason.latexSulfur"), ...(shortOfSulfur(ctx) ? [tr("en", "bench.reaction.reason.latexPartSulfur")] : [])] };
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
          reasons: [tr("en", sulfurShare(ctx) <= 0 ? "bench.reaction.reason.latexLittleSulfur" : "bench.reaction.reason.latexHeat")],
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
      hasAny(present, PROTEASES) &&
      (hasProtein({ present } as ReactionContext) ||
        [...present].some((id) => benchById[id]?.category === "enzyme")),
    // An enzyme that works at all cuts everything in the end: how well it works is how fast, and that is in its time
    // (see proteaseSeconds). The activity here is how much it will have cut when it is done.
    fit: (ctx) => {
      const enzyme = enzymeFit(ctx, PROTEASES);
      const target = proteinaseTargetFactor(ctx);
      const reasons = [...enzyme.reasons];
      if (target === 0) reasons.push(tr("en", "bench.reaction.reason.noProtein"));
      if (enzyme.activity > 0 && target > 0) {
        reasons.push(tr("en", "bench.reaction.reason.proteaseDigestion"));
      }
      return { activity: enzyme.activity > 0 && target > 0 ? 1 : 0, reasons };
    },
    network: 0,
    // The time is reckoned in proteaseSeconds.
    setSeconds: PROTEASE_HOUR,
    effects: {},
    mechanism: "Protease enzymes cut protein chains and can digest other enzymes.",
  }),
  rule({
    id: "sodium-water",
    name: "Reactive metal and water",
    // C11-2: a bath that holds water counts as water in the pot does: the jet goes straight into it.
    needs: (exp, present) =>
      hasAny(present, WATER_REACTIVE_METAL_IDS) &&
      (hasAny(present, ["water", "acetic-acid", "formic-acid", "citric-acid"]) || bathWaterPct(bathOfRun(exp)) > 0),
    fit: (ctx) => {
      const metal = WATER_REACTIVE_METAL_IDS.reduce((sum, id) => sum + ctx.amount(id), 0);
      if (metal < 0.05) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.metalTrace")] };
      if (bathWaterPct(bathOf(ctx)) > 0) return { activity: 1, reasons: [tr("en", "bench.reaction.reason.sodiumBath", { bath: ctx.ingredient(bathOf(ctx) as string)?.name ?? "" })] };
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
    id: "hydride-gas",
    name: "Deadly gas from the metal's hydrogen",
    needs: (_exp, present) => Object.keys(HYDRIDE_GASES).some((id) => present.has(id)),
    fit: (ctx) => {
      const found = hydrideGases(ctx);
      if (!found.length) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.noHydrogenHere")] };
      return { activity: 1, reasons: [tr("en", "bench.reaction.reason.hydrideGas")] };
    },
    network: 0,
    setSeconds: 0,
    effects: { wetToxicity: 3, product: "dangerous" },
    mechanism: "Hydrogen fresh from the metal is single atoms for a moment, and those attach to arsenic, antimony, selenium, tellurium, phosphorus or sulfur instead of pairing up, which makes a gas that is deadly at a few parts in a million.",
  }),
  rule({
    id: "acid-curd",
    name: "Protein curdles in acid",
    needs: (_exp, present) => hasAny(present, CURDLES) && hasAny(present, acidIds),
    fit: (ctx) => {
      const activity = windowActivity(ctx.effectivePH, 3, 5.2, 0.4);
      // C10-2: a dope that is not sour curdles where it meets a sour bath. The bath is judged by its own pH.
      if (activity <= 0 && curdsInBath(ctx)) return { activity: 1, reasons: [tr("en", "bench.reaction.reason.curdInBath", { ph: reasonPH(bathPH(bathOf(ctx) as string)) })] };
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
      ((present.has("sodium-bicarbonate") || present.has("caco3")) && hasAny(present, acidIds)) || fizzingSalts(present).length > 0,
    fit: (ctx) => {
      if (ctx.waterPct < 1 && !ctx.present.has("formic-acid")) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.noWater")] };
      if (!fizzingSalts(ctx.present).length && !ctx.present.has("sodium-bicarbonate") && chalkDissolved(ctx.experiment) === 0) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.chalkNoAcid")] };
      // The water keeps a little gas dissolved: see CO2_HELD_PER_100_WATER.
      const held = (CO2_HELD_PER_100_WATER * ctx.waterPct) / 100;
      if (gasFromCarbonates(ctx) < held) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.fizzTooLittle")] };
      // C11-6: the gas is set free by the acid, so a trace of acid on a heap of baking soda makes no bubble either.
      const { gas } = gasFreed(ctx);
      if (gas < held && !hasAny(ctx.present, acidIds)) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.fizzTooLittle")] };
      if (gas < held) return { activity: 0, reasons: [tr("en", "bench.reaction.reason.fizzAcidShort", { percent: Math.round((100 * gas) / held) })] };
      return { activity: 1, reasons: [tr("en", "bench.reaction.reason.carbonDioxideDefects")] };
    },
    network: 0,
    setSeconds: 0,
    effects: { tensileMultiplier: 0.8 },
    mechanism: "Acid and bicarbonate release carbon dioxide bubbles.",
  }),
  rule({
    // C10-2: the general rule of spinning into a bath. See bath.ts for the rule and its sources.
    id: "bath-coagulation",
    name: "The bath takes the jet out of its liquid",
    needs: (exp) => verdictsHere({ experiment: exp, effectivePH: 7 }, false).length > 0,
    fit: (ctx) => {
      const bath = bathOf(ctx) as string;
      const here = verdictsHere(ctx, activityOf("silk-beta-sheet", ctx) >= SETS_FROM);
      const mass = here.reduce((sum, { pct }) => sum + pct, 0);
      const set = here.filter(({ verdict }) => verdict.sets).reduce((sum, { pct }) => sum + pct, 0);
      const vars = { bath: ctx.ingredient(bath)?.name ?? bath, ph: reasonPH(bathPH(bath)) };
      const groups = new Map<string, string[]>();
      for (const { id, verdict } of here) {
        const key = verdict.sets ? verdict.how : verdict.why;
        groups.set(key, [...(groups.get(key) ?? []), ctx.ingredient(id)?.name ?? id]);
      }
      return { activity: mass > 0 ? set / mass : 0, reasons: [...groups].map(([key, names]) => tr("en", `bench.reaction.reason.bath.${key as "nonsolvent"}`, { ...vars, names: names.join(", ") })) };
    },
    network: 0,
    // About a minute for a thread a millimetre thick: the liquids swap by diffusion (an estimate; the same time the chitosan rule has).
    setSeconds: 60,
    effects: {},
    mechanism: "The liquid of the jet and the liquid of the bath swap places. A polymer that the bath does not dissolve is left with nothing to stay dissolved in, and comes out as a thread.",
  }),
  rule({
    id: "filler-reinforcement",
    name: "Filler reinforcement",
    needs: (_exp, present) =>
      (hasAny(present, fillerIds) &&
        [...present].some((id) =>
          ["protein", "polymer"].includes(benchById[id]?.category ?? ""),
        )) ||
      (hasAny(present, ACID_METALS) && (hasAny(present, acidIds) || present.has("fecl3") || present.has("cuso4"))) ||
      (present.has("element-al") && present.has("fecl3")) ||
      ((present.has("element-al") || present.has("element-zn")) && present.has("sodium-hydroxide")),
    fit: (ctx) => {
      if (gassingMetals(ctx).length) return { activity: 1, reasons: [tr("en", "bench.reaction.reason.metalHydrogen")] };
      if (swappingMetals(ctx.experiment).metals.length) return { activity: 1, reasons: [tr("en", "bench.reaction.reason.metalSwap")] };
      const filled = hasAny(ctx.present, fillerIds) && [...ctx.present].some((id) => ["protein", "polymer"].includes(benchById[id]?.category ?? ""));
      if (filled) {
        // C10-6: the line says what the filler adds at this amount, and "blocked" where it adds nothing.
        const fillers = fillersOf(ctx.experiment);
        const name = (list: typeof fillers) => list.map(({ id }) => ctx.ingredient(id)?.name ?? id).join(", ");
        const best = fillers.reduce((most, next) => (next.gain > most.gain ? next : most), fillers[0]);
        const none = fillers.filter(({ id }) => FILLERS[id].gain <= 0);
        const over = fillers.filter((filler) => filler.over);
        const reasons = [
          ...(best && best.gain > 1 ? [tr("en", "bench.reaction.reason.fillerGain", { names: name([best]), percent: Math.round((best.gain - 1) * 100) })] : []),
          ...(none.length ? [tr("en", "bench.reaction.reason.fillerNoGain", { names: name(none) })] : []),
          ...(over.length ? [tr("en", "bench.reaction.reason.fillerClumps", { names: name(over) })] : []),
        ];
        return { activity: best && best.gain > 1 ? (best.gain - 1) / FILLERS[best.id].gain : 0, reasons };
      }
      return { activity: 0, reasons: [tr("en", ctx.waterPct < 1 ? "bench.reaction.reason.noWater" : "bench.reaction.reason.metalCalm")] };
    },
    network: 0,
    setSeconds: 0,
    effects: {},
    mechanism:
      "Dispersed fillers reinforce a matrix until agglomeration dominates; iron powder can release hydrogen gas in acid.",
  }),
];

const TEMPLATED_REASONS = [
  "bench.reaction.reason.bath.nonsolvent",
  "bench.reaction.reason.bath.alginicAcid",
  "bench.reaction.reason.bath.saltOut",
  "bench.reaction.reason.bath.fibrils",
  "bench.reaction.reason.bath.folded",
  "bench.reaction.reason.bath.dissolves",
  "bench.reaction.reason.bath.unknown",
  "bench.reaction.reason.chitosanBaseBath",
  "bench.reaction.reason.chitosanNoBase",
  "bench.reaction.reason.curdInBath",
  "bench.reaction.reason.sodiumBath",
  "bench.reaction.reason.fizzAcidShort",
  "bench.reaction.reason.fillerGain",
  "bench.reaction.reason.fillerNoGain",
  "bench.reaction.reason.fillerClumps",
  "bench.reaction.reason.thinAir",
  "bench.reaction.reason.denseAir",
] as const;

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
  let match = reason.match(/^too cold at (-?[\d.]+) °C: under a hundredth of the enzyme's best rate$/);
  if (match) return tr(locale, "bench.reaction.reason.tooColdEnzyme", { temperature: number(match[1]) });
  match = reason.match(/^denatured at (-?[\d.]+) °C$/);
  if (match) return tr(locale, "bench.reaction.reason.denatured", { temperature: number(match[1]) });
  match = reason.match(/^at (-?[\d.]+) °C the enzyme runs at about (\d+) % of its best rate \(best at ([\d.]+) °C\)$/);
  if (match) {
    return tr(locale, "bench.reaction.reason.belowOptimum", {
      temperature: number(match[1]),
      percent: number(match[2]),
      optimum: number(match[3]),
    });
  }
  match = reason.match(/^at (-?[\d.]+) °C heat is unfolding the enzyme: about (\d+) % of its best rate \(best at ([\d.]+) °C\)$/);
  if (match) {
    return tr(locale, "bench.reaction.reason.aboveOptimum", {
      temperature: number(match[1]),
      percent: number(match[2]),
      optimum: number(match[3]),
    });
  }
  match = reason.match(/^at pH ([\d.]+) air oxidises catechol about ([\d.]+) times more slowly than at pH 9$/);
  if (match) return tr(locale, "bench.reaction.reason.catecholSlowPH", { ph: number(match[1], true), times: number(match[2]) });
  match = reason.match(/^at pH ([\d.]+) air oxidises catechol more than a thousand times more slowly than at pH 9: nothing shows$/);
  if (match) return tr(locale, "bench.reaction.reason.catecholVerySlowPH", { ph: number(match[1], true) });
  match = reason.match(/^pH far outside the enzyme's range of ([\d.]+)–([\d.]+):/);
  if (match) {
    return tr(locale, "bench.reaction.reason.phRange", {
      min: number(match[1]),
      max: number(match[2]),
    });
  }
  match = reason.match(/^effective pH ([\d.]+) is outside the enzyme's range of ([\d.]+)–([\d.]+): it runs at about ([\d.]+) %/);
  if (match) {
    return tr(locale, "bench.reaction.reason.phOutside", {
      ph: number(match[1], true),
      min: number(match[2]),
      max: number(match[3]),
      percent: number(match[4]),
    });
  }
  match = reason.match(/^effective pH ([\d.]+) is away from the enzyme optimum of ([\d.]+): it runs at about ([\d.]+) %/);
  if (match) {
    return tr(locale, "bench.reaction.reason.phOptimum", {
      ph: number(match[1], true),
      optimum: number(match[2]),
      percent: number(match[3]),
    });
  }
  match = reason.match(/^effective pH ([\d.]+) is near the edge of the pH 4–10 alginate crosslink window$/);
  if (match) return tr(locale, "bench.reaction.reason.alginatePhEdge", { ph: number(match[1], true) });
  match = reason.match(/^pH ([\d.]+) is below 8, so only part of the borate is in its active borate-ion form/);
  if (match) return tr(locale, "bench.reaction.reason.boraxPhLow", { ph: number(match[1], true) });
  match = reason.match(/^at pH ([\d.]+) iron holds catechol by fewer arms: about ([\d.]+) % of the links it makes at pH 7\.5 to 9$/);
  if (match) return tr(locale, "bench.reaction.reason.weakIronCoordination", { ph: number(match[1], true), percent: number(match[2]) });
  match = reason.match(/^at pH ([\d.]+) each iron holds only one catechol, so it ties no chains together/);
  if (match) return tr(locale, "bench.reaction.reason.ironOneArm", { ph: number(match[1], true) });
  match = reason.match(/^at pH ([\d.]+) each iron holds three catechols:/);
  if (match) return tr(locale, "bench.reaction.reason.ironThreeArms", { ph: number(match[1], true) });
  match = reason.match(/^at ([\d.]+) % humidity the cure takes about ([\d.]+) times/);
  if (match) return tr(locale, "bench.reaction.reason.humidityPartial", { humidity: number(match[1]), times: number(match[2], true) });
  // Reasons that name ingredients or a pH of the bath: found again by their English wording, said in the reader's language.
  for (const key of TEMPLATED_REASONS) {
    const marked = tr("en", key, { names: "\u0000names\u0000", bath: "\u0000bath\u0000", ph: "\u0000ph\u0000", percent: "\u0000percent\u0000", times: "\u0000times\u0000" }).split("\u0000");
    const pattern = marked.map((piece, index) => (index % 2 ? "(.+?)" : piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("");
    const found = reason.match(new RegExp(`^${pattern}$`));
    if (!found) continue;
    const names = (text: string) => text.split(", ").map((name) => {
      const ingredient = Object.values(benchById).find((item) => item.name === name);
      return ingredient ? localizeBenchIngredient(ingredient, locale).name : name;
    }).join(", ");
    return tr(locale, key, Object.fromEntries(marked.filter((_, index) => index % 2).map((param, index) => [param, param === "ph" ? number(found[index + 1], true) : param === "percent" || param === "times" ? number(found[index + 1]) : names(found[index + 1])])));
  }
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
