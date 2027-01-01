import { ALGINIC_PKA, chalkDissolved, CO2_HALF_TIME_MIN, DEFAULT_CONDITIONS, effectivePH, gasState, hasWater, solventBoilingPointC, waterBoilingPointC } from "./conditions";
import { CUSTOM_PREFIX } from "./custom";
import { atomicNumber, elementFacts } from "../inside/elements";
import { elementSymbolOf, isGasElement, WATER_REACTIVE_METAL_IDS } from "./elementIngredients";
import { COLLAGEN_DISSOLVES_BELOW_PH, COLLAGEN_TO_GELATIN_C, DOPE_RANGE, solutionSolvents, WATERY } from "./solvents";
import { alginicAcidHere, BATH_KNOWN_FACTOR, BATH_SOLID_PCT, bathKind, bathOfRun, bathParts, bathPH, bathVerdict, bathVerdicts } from "./bath";
import { benchById, localizeBenchIngredient, missingFrom } from "./library";
import { mixFrozen } from "./state";
import { fmtTime } from "./time";
import { DEFAULT_LOCALE, fixed, tr, type Locale, type MessageKey } from "../i18n";
import {
  localizeReaction,
  localizeReactionEvent,
  REACTIONS,
  SETS_FROM,
  statusForActivity,
  vulcanizes,
  vulcanized,
  cureShare,
  cureSeconds,
  cureTimeDone,
  sulfurShare,
  shortOfSulfur,
  overCureLeft,
  CURE_HOLDS_FROM,
  RUBBER_BREAKS_DOWN_C,
  ACID_METALS,
  gassingMetals,
  hydrideGases,
  sulfurPerRubber,
  curdsInBath,
  evaporates,
  FILLERS,
  fillersOf,
  LATEX_RUBBER_SHARE,
  linkChains, linkShareOf,
  THREAD_LEAST,
  wetFactor,
  liquidShare,
  ownProtein,
  type EvaluatedReaction,
  type ReactionContext,
  HEAT_SETS,
  LATEX_ALCOHOLS,
  latexAlcohol,
  amineTargets,
  glutaraldehydeTargets,
  genipinWarmth,
  GENIPIN_MEASURED_C,
  proteaseRate,
  proteaseSeconds,
  puHumiditySlowdown,
  PU_BUBBLES_FROM_C,
  PU_LINKS_LET_GO_C,
  catecholOxygenSlowdown,
  slimeLinkExcess,
  setsFromInside,
  INSIDE_SET_SECONDS,
  catecholPHSlowdown,
  IRON_MEASURED_TO_PH,
  fizzBySalt,
  gasFreed,
} from "./reactions";
import { clashes } from "./violent";
import { fireRisks, mixingHeat, OVEN_FILLS_FROM_G, OVEN_FILLS_G, SCALDS_FROM_C, superglueHeat, swappingMetals } from "./heat";
import { eventParticipantIds } from "./participants";
import type {
  Experiment,
  Hazard,
  Part,
  Product,
  ReactionEvent,
  RunResult,
  Warning,
  WhyUndissolved,
} from "./types";

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));
const roundTo = (value: number, decimals = 2) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};
const partAmount = (experiment: Experiment, id: string) =>
  experiment.parts.reduce((total, part) => total + (part.id === id ? Math.max(0, part.pct) : 0), 0);

/** The Bench's acetic acid is dilute: 98% of it is water. */
/** The liquids to name for what lies undissolved. Chitosan is in this table under water only because sour water dissolves it. */
const liquidsToName = (id: string): string[] => (solutionSolvents[id] ?? []).filter((liquid) => id !== "chitosan" || liquid !== "water");
/** Strengths in the library are for the natural thread. Silk cast flat, or spun again in a lab, is weaker. */
const NATURAL_THREADS: Record<string, { film: number; fiber: number; stretch: number }> = {
  "spider-silk": { film: 0.1, fiber: 0.35, stretch: 0.6 },
  "silk-fibroin": { film: 0.15, fiber: 0.5, stretch: 0.6 },
  keratin: { film: 0.15, fiber: 0.6, stretch: 0.6 },
};
/** How far a wet gel stretches before it tears, in percent. Its dry film is a different thing. */
const GEL_STRETCH: Record<string, number> = { gelatin: 100, alginate: 40, chitosan: 40, "silk-fibroin": 40, "spider-silk": 40 };
/** MPa for a gel that is all polymer; it falls with the square of how much water is in it. */
const GEL_STRENGTH: Record<string, number> = { alginate: 50, chitosan: 20, "hyaluronic-acid": 1 };
/** Sheets that hold together without a polymer: nanopaper and graphene-oxide paper. */
const SHEET_FORMERS = ["cnf", "graphene-oxide"];
/** Below about this much polymer in the liquid, no gel spans the whole of it. */
const THINNEST_GEL_PCT = 0.5;
/**
 * The most of a linker that its chains can hold, in grams to a gram of chains. Beyond it the linker has found nothing
 * to link and lies in the piece as salt or powder, like any other filler.
 * Calcium: one Ca²⁺ ties two sugar units of alginate (the egg-box): 111 g of CaCl₂, or 100 g of chalk, to 2 × 198 g.
 * Iron(III) takes three units (162 g to 3 × 198 g); zinc and copper two (136 g and 160 g to 396 g).
 * Borax: 381 g holds four boron atoms, and each can tie two pairs of -OH, four units of PVA of 44 g: at most 0.54 g a gram.
 * Zinc oxide is an activator, used at about 5 parts to 100 of rubber (from memory). Sulfur: see SULFUR_RUBBER_HOLDS.
 */
const HOLDS_AT_MOST: Record<string, number> = { cacl2: 0.28, caco3: 0.25, fecl3: 0.27, zncl2: 0.34, cuso4: 0.4, borax: 0.54, sulfur: 0.47, zno: 0.05 };
/** For the linkers and salts with no fixed amount this is our own bound, so that a pot of salt with a pinch of polymer is not called polymer. */
const HOLDS_OTHERWISE = 0.3;
/** Ebonite, rubber with all its double bonds used, is C₅H₈S: 32 g of sulfur to 68 g of rubber, 47 parts to 100. Rubber holds no more. */
export const SULFUR_RUBBER_HOLDS = 47;
/** What has no liquid left in it. */
export const DRY_PRODUCTS: readonly Product[] = ["film", "fiber", "solid"];
/**
 * When the piece first holds its shape, in seconds. The set time is when it is the piece the numbers describe; where
 * drying makes that piece, a reaction may have made it hold its shape long before, and the result says so apart.
 */
export const holdsAfter = (result: Pick<RunResult, "setSeconds" | "holdsSeconds">): number => result.holdsSeconds ?? result.setSeconds;
const NON_SOLID_PRODUCTS: readonly Product[] = ["solution", "nothing", "clumps", "dangerous"];
/** There is no piece to pull on: strength, stretch, stickiness and toughness are not given for it. */
export function isNotSolid(product: Product): boolean {
  return NON_SOLID_PRODUCTS.includes(product);
}
/** Below about this heat nobody cures rubber with sulfur alone (latex goods are cured at 100 to 120 °C, with accelerators: Wikipedia, "Sulfur vulcanization"). */
const CURE_KNOWN_FROM_C = 100;
/** Nylon 6,6 melts at about this many °C. */
const NYLON_MELTS_C = 265;
export { evaporates };
/** How much of the strength × stretch box lies under the pull curve: rubber starts soft, the rest starts stiff. */
/**
 * `rubber` is how rubber-like the piece is, from 0 to 1 (or true and false): see RunResult.rubberShare. C10-4: it goes
 * smoothly from one to the other. Before, a piece counted as rubber from exactly 200 % stretch, whatever it was made of.
 */
export const workShare = (rubber: boolean | number) => (2 - clamp(Number(rubber), 0, 1)) / 3;
const precise = (value: number) => Number(value.toPrecision(3));
const solventExemptions = new Set(["latex", "pu", "cyanoacrylate", "pib"]);
/**
 * Chain formers that no liquid of the bench dissolves: they come as an oil, a gum or drops of rubber in water. Natural
 * rubber and polyisobutylene are both hydrocarbon rubbers and are blended in the trade (from memory); the two glues
 * stand alone.
 */
const OILY_KIND: Record<string, string> = { latex: "rubber", pib: "rubber", pu: "pu", cyanoacrylate: "superglue" };
/**
 * Whether two chain formers end up as one material. Two polymers almost never mix on their own: long chains gain next
 * to nothing by mixing (Flory and Huggins; any polymer textbook). In this model they count as one material only where
 * one liquid dissolves both, so that their chains can lie among each other, or where both are the same kind of rubber.
 * For what the model does not know (an own ingredient) it does not judge.
 */
export function mixesWith(a: string, b: string): boolean {
  if (a === b) return true;
  const known = (id: string) => id in OILY_KIND || id in solutionSolvents;
  if (!known(a) || !known(b)) return true;
  if (a in OILY_KIND || b in OILY_KIND) return OILY_KIND[a] === OILY_KIND[b];
  return solutionSolvents[a].some((liquid) => solutionSolvents[b].includes(liquid));
}
/**
 * What is left of the strength of a material with bits in it that do not stick to it: 1 − 1.21 × share^(2/3)
 * (Nicolais and Narkis, Polym. Eng. Sci. 11, 1971, for beads that do not bond to the matrix; shares by weight here,
 * as the model has no volumes). At three quarters of bits nothing is left to carry a load.
 */
export const weakSpotFactor = (otherShare: number): number => Math.max(0, 1 - 1.21 * clamp(otherShare, 0, 1) ** (2 / 3));
/**
 * The toughest fibre known from nature: silk of Darwin's bark spider, about 350 MJ/m³ on average (Agnarsson, Kuntner
 * and Blackledge, PLoS ONE 5(9): e11234, 2010; single threads up to 520). A few nanotube fibres made in laboratories
 * lie above it (from memory). A result above this figure is beyond what the model can be held against.
 */
export const TOUGHEST_KNOWN_MJM3 = 350;
/** The largest share of softener in the dry piece that the softener's law is taken to hold for. The model's own line. */
export const SOFTENER_KNOWN_TO = 0.4;

export function matchingSolventIds(id: string, ph = 7, tempC = 25): string[] {
  if (id === "chitosan" && ph > 6.5) return [];
  // C11-5: collagen dissolves in dilute acid, not in plain water. Heated in water it comes apart into gelatin, which dissolves.
  if (id === "collagen" && ph > COLLAGEN_DISSOLVES_BELOW_PH && tempC < COLLAGEN_TO_GELATIN_C) return (solutionSolvents[id] ?? []).filter((liquid) => !WATERY.includes(liquid));
  // Strong lye cuts the sulfur bridges of hair and wool, and they dissolve.
  if (id === "keratin" && ph >= 12) return ["hfip", ...WATERY];
  return [...(solutionSolvents[id] ?? [])];
}

/** Whether this chain former has to be dissolved to make a piece. Nylon can be melted instead, in an oven hot enough: with no temperature given, the oven is taken as hot enough. */
export function requiresSolutionSolvent(id: string, forming: Experiment["conditions"]["forming"], tempC = NYLON_MELTS_C): boolean {
  if (solventExemptions.has(id) || (id === "nylon66" && forming === "heat-cure" && tempC >= NYLON_MELTS_C)) {
    return false;
  }
  return id in solutionSolvents;
}

export function matchingSolventPct(experiment: Experiment, id: string, ph = 7): number {
  const solvents = new Set(matchingSolventIds(id, ph, experiment.conditions.tempC));
  return experiment.parts.reduce(
    (total, part) => total + (solvents.has(part.id) ? Math.max(0, part.pct) : 0),
    0,
  );
}

/** A chain former counts as dissolved when liquid that dissolves it makes up at least this much of the mix, in parts of 100. */
export const SOLVENT_LEAST_PCT = 30;
/** The mix as the model reads it: only what it knows, as shares of 100, and no bath where nothing is pushed into one. */
function settled(experiment: Experiment): Experiment {
  const known = experiment.parts.filter(
    (part) => benchById[part.id] && Number.isFinite(part.pct) && part.pct > 0,
  );
  // Only shares matter: 5 parts in 25 is the same mix as 20 in 100.
  const whole = known.reduce((sum, part) => sum + part.pct, 0);
  return {
    ...experiment,
    parts: Math.abs(whole - 100) > 0.01 ? known.map((part) => ({ ...part, pct: (part.pct / whole) * 100 })) : known,
    // A bath chosen earlier plays no part once nothing is pushed into it.
    // Pressure and atmosphere are one state (C10-5): see gasState.
    conditions: gasState({ ...experiment.conditions, bathId: experiment.conditions.forming === "extrude-bath" ? experiment.conditions.bathId : undefined }),
  };
}

/**
 * C11-5: how much of what their liquid can take the chain formers of a mix use up, 1 being all of it. Each counts
 * with its share of itself and its liquid, against its own ceiling (see DOPE_RANGE), and the shares add up: 5 % of
 * alginate (half of its 10) and 15 % of PVA (half of its 30) fill the liquid. The adding up is the model's own rule.
 */
export function dopeLoad(experiment: Experiment, ph = 7): number {
  return experiment.parts.reduce((sum, part) => {
    const range = DOPE_RANGE[part.id];
    if (!range || part.pct <= 0) return sum;
    const liquid = matchingSolventPct(experiment, part.id, ph);
    return liquid > 0 ? sum + (100 * part.pct) / (part.pct + liquid) / range.ceiling : sum;
  }, 0);
}
/**
 * C11-15: a jet of a dope far below its working range necks and beads as it sets, and each neck is a weak spot. That strength and stretch
 * fall in step with how far below it is, is the model's own estimate; the note beside the result says so. 1 from the range's lower end up.
 */
export function jetQuality(experiment: Experiment, ph = 7, without: readonly string[] = []): number {
  const load = dopeLoad(experiment, ph);
  return experiment.parts.reduce((least, { id, pct }) => (DOPE_RANGE[id] && pct > 0 && !without.includes(id) ? Math.min(least, (load * DOPE_RANGE[id].ceiling) / DOPE_RANGE[id].usual[0]) : least), 1);
}

function whyUndissolved(experiment: Experiment, id: string, ph: number, alginateSet: boolean): WhyUndissolved | undefined {
  if (!["protein", "polymer"].includes(benchById[id].category) || !requiresSolutionSolvent(id, experiment.conditions.forming, experiment.conditions.tempC)) return undefined;
  // In a mix this sour alginate is alginic acid, which swells in water but does not dissolve. Iron or calcium that still sets it makes a gel of it all the same.
  const alginicAcid = id === "alginate" && ph < ALGINIC_PKA && !alginateSet;
  const liquid = matchingSolventPct(experiment, id, ph);
  if (!alginicAcid && liquid >= SOLVENT_LEAST_PCT) {
    // C11-5: more chain former than the liquid takes: a stiff paste, not a solution.
    return DOPE_RANGE[id] && dopeLoad(experiment, ph) > 1 + 1e-9 ? "tooThick" : undefined;
  }
  // Its liquids without asking how sour the mix is: where there is enough of them, the sourness is what stops it.
  const liquids = solutionSolvents[id] ?? [];
  const there = experiment.parts.reduce((sum, part) => sum + (liquids.includes(part.id) ? part.pct : 0), 0);
  if (there >= SOLVENT_LEAST_PCT) return id === "alginate" ? "tooSour" : "notSour";
  return there > 0 ? "tooLittle" : "noLiquid";
}

function productLabel(product: Product, locale: Locale): string {
  const keys: Record<Product, MessageKey> = {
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
  return tr(locale, keys[product]);
}

function reactionName(
  id: string,
  context: ReactionContext,
  locale: Locale,
): string {
  if (id === "bicarbonate-bubbles" && fizzBySalt(context.present)) return tr(locale, "bench.reaction.name.saltFizz");
  if (id === "bicarbonate-bubbles" && !context.present.has("sodium-bicarbonate")) return tr(locale, "bench.reaction.name.chalkAcid");
  const metals = gassingMetals(context);
  if (id === "filler-reinforcement" && !metals.length && swappingMetals(context.experiment).metals.length) return tr(locale, "bench.reaction.name.metalSwap");
  const metalMix = !["graphene", "cnt", "silica", "cnf", "graphene-oxide", "gold-np", "silver-np"].some((filler) => context.present.has(filler));
  if (id === "filler-reinforcement" && (metals.length ? !metals.includes("iron-powder") : metalMix)) return tr(locale, "bench.reaction.name.metalGas");
  if (id === "filler-reinforcement" && metals.length) {
    const matrix = [...context.present].some(
      (ingredientId) =>
        ["protein", "polymer"].includes(benchById[ingredientId]?.category ?? "") &&
        ["graphene", "cnt", "silica", "cnf", "graphene-oxide", "gold-np", "silver-np"].some(
          (filler) => context.present.has(filler),
        ),
    );
    if (matrix) return tr(locale, "bench.reaction.name.fillerIronAcid");
    return tr(locale, "bench.reaction.name.ironAcid");
  }
  if (id === "alginate-fe-zn") {
    if (context.present.has("fecl3")) return tr(locale, "bench.reaction.name.alginateIronThree");
    if (context.present.has("cuso4")) return tr(locale, "bench.reaction.name.alginateCopper");
    return tr(locale, "bench.reaction.name.alginateZinc");
  }
  if (id === "phenol-oxidase") {
    return tr(locale, context.present.has("tyrosinase")
      ? "bench.reaction.name.tyrosinaseOxidation"
      : "bench.reaction.name.laccaseOxidation");
  }
  const reaction = REACTIONS.find((candidate) => candidate.id === id);
  return reaction ? localizeReaction(reaction, locale).name : id;
}

function reactionMechanism(id: string, context: ReactionContext, locale: Locale): string {
  if (id === "bicarbonate-bubbles" && fizzBySalt(context.present)) return tr(locale, "bench.reaction.mechanism.saltFizz");
  if (id === "bicarbonate-bubbles" && !context.present.has("sodium-bicarbonate")) return tr(locale, "bench.reaction.mechanism.chalkAcid");
  const metals = gassingMetals(context);
  if (id === "filler-reinforcement" && metals.length) {
    return tr(locale, metals.includes("iron-powder") ? "bench.reaction.mechanism.ironAcid" : "bench.reaction.mechanism.metalGas");
  }
  if (id === "filler-reinforcement" && swappingMetals(context.experiment).metals.length) return tr(locale, "bench.reaction.mechanism.metalSwap");
  if (id === "latex-cure" && !vulcanizes(context) && context.effectivePH >= 5 && (LATEX_ALCOHOLS.includes(context.experiment.conditions.bathId ?? "") || latexAlcohol(context) > 0)) return tr(locale, "bench.reaction.mechanism.latexAlcohol");
  const reaction = REACTIONS.find((candidate) => candidate.id === id);
  return reaction ? localizeReaction(reaction, locale).mechanism : id;
}

const GEL_SET_TIME_DEFAULTS: Record<string, number> = {
  "alginate-calcium": 300,
  "alginate-fe-zn": 300,
  "borax-pva": 300,
  "catechol-iron": 300,
  "chitosan-solubility": 300,
  transglutaminase: 1800,
  "phenol-oxidase": 1800,
  "hrp-crosslinking": 1800,
  "genipin-amine": 1800,
  "glutaraldehyde-amine": 1800,
  "catechol-oxidation": 1800,
  cyanoacrylate: 1800,
  "pu-moisture-cure": 1800,
  "latex-cure": 1800,
};

/**
 * Links that form by a chemical reaction go faster when warm. The rule of thumb is twice as fast for every 10 °C
 * (it holds near room temperature for reactions that need about 50 kJ/mol to start), reckoned from 25 °C and carried
 * from −20 to 100 °C with no other bound, so the time has no flat stretch in between. It is a rule of thumb: no
 * activation energy could be found in print for these three routes (two papers on the moisture cure of polyurethane
 * report one, but their figures could not be read; for glutaraldehyde on collagen one search summary gave 75 to
 * 80 kJ/mol with no title to cite), and each route's time note says so. Enzymes follow their own curve (enzymeWarmth),
 * genipin a measured law, gelatin sets on cooling, and ions and drying have their own rules.
 */
// Genipin has a measured law of its own: see genipinWarmth.
const FASTER_WHEN_WARM = new Set(["glutaraldehyde-amine", "catechol-oxidation", "pu-moisture-cure"]);
const HOUR = 60 * 60;
/**
 * Above this share of the mix, in percent, an ingredient is a main part of it and no longer an additive. For an
 * edible ingredient with no published limit (salt, baking soda, citric acid, glycerol and others are allowed in food
 * "at good manufacturing practice", with no figure) the app then says that it does not know a safe share, and does
 * not answer "edible: yes". A tenth is the app's own line, not a published one.
 */
export const FOOD_MAIN_SHARE_PCT = 10;
const warmthFactor = (tempC: number) => 2 ** ((25 - clamp(tempC, -20, 100)) / 10);

function eventSetSeconds(
  evaluated: EvaluatedReaction,
  context: ReactionContext,
): number {
  const { reaction, activity } = evaluated;
  if (activity <= 0) return 0;
  const warmth = FASTER_WHEN_WARM.has(reaction.id) ? warmthFactor(context.experiment.conditions.tempC) : 1;
  if (reaction.id === "silk-beta-sheet") {
    // Pulled through a nozzle or into a bath, silk folds in half a minute (from memory: wet spinning). Left to stand with
    // alcohol, acid or salt it takes an hour, a rough middle figure: thin films are soaked in methanol for 10 minutes to
    // an hour (from memory), and the paper below followed porous silk in 75–99 % methanol and ethanol for 1 to 8 h, the
    // fold coming gradually and being clear after 8 h.
    // Zhao et al., "Chemical, Thermal, Time, and Enzymatic Stability of Silk Materials with Silk I Structure", Int. J. Mol. Sci. 2021: https://pmc.ncbi.nlm.nih.gov/articles/PMC8073524
    return context.experiment.conditions.forming.startsWith("extrude") ||
      Boolean(context.experiment.conditions.bathId)
      ? 30
      : HOUR;
  }
  // Water stirred into superglue sets it off all through at once: white clumps within seconds (kept; from memory).
  // The rule's time is for the glue in the air, where only the damp of the air and of the surface starts it.
  if (reaction.id === "cyanoacrylate" && context.waterPct >= 1) return 2;
  if (reaction.id === "gelatin-thermogel") {
    // Above 35 °C cooling sets nothing: what holds warm gelatin is its crosslinker, and that one's time counts.
    if (context.experiment.conditions.tempC > 35) return 0;
    // Kept as they were. A 10 % gelatin gels within about a minute once it is at 21 °C (da Silva et al. 2014, see the
    // transglutaminase rule); a pot of it needs longer only because it has to cool, and the gel goes on firming for
    // hours: the Bloom test rests it 17 h at 10 °C (from memory). Ten minutes in the cold and half an hour at room
    // temperature are the time a small pot takes to hold its shape (own estimate).
    return context.experiment.conditions.tempC <= 10 ? 600 : 1800;
  }
  if (reaction.id === "protease-digestion") return proteaseSeconds(context);
  if (reaction.id === "alginate-calcium" && setsFromInside(context)) return INSIDE_SET_SECONDS;
  // A jet set by its bath takes about a minute, however much of it the bath sets: see the rule. Curd made in a pot has no time.
  if (reaction.id === "bath-coagulation" || (reaction.id === "acid-curd" && curdsInBath(context))) return 60;
  if (reaction.setSeconds <= 0) return GEL_SET_TIME_DEFAULTS[reaction.id] ?? 0;
  const scaled = (reaction.setSeconds * warmth) / Math.max(activity, 0.01);
  // An enzyme below its best temperature: the cold comes on top of the bound, as it does for genipin and for catechol.
  const slow = evaluated.slow ?? 1;
  switch (reaction.id) {
    // With little of what links, or at the edge of its range, a route takes longer, but not without end: the longest published times.
    case "transglutaminase":
      return Math.min(24 * HOUR, scaled) * slow;
    case "phenol-oxidase":
      return Math.min(24 * HOUR, scaled) * slow;
    case "hrp-crosslinking":
      return Math.min(4 * HOUR, scaled) * slow;
    case "catechol-oxidation":
      // The 48 h bound is for the cold at pH 9. The pH comes on top, with no bound: a sour mix really takes months.
      return Math.min(48 * HOUR, scaled) * catecholPHSlowdown(context.effectivePH) * catecholOxygenSlowdown(context.experiment.conditions);
    case "genipin-amine":
      // Solorio et al. 2010 (see the rule): the slower kind of gelatin has 80 % of its links only after 96 h. That
      // bound is for too little genipin at room temperature; cold makes it slower still, and warmth faster.
      return Math.min(96 * HOUR, scaled) * genipinWarmth(context.experiment.conditions.tempC);
    case "glutaraldehyde-amine":
      return Math.min(12 * HOUR, scaled);
    case "pu-moisture-cure":
      // Stirred into water it has all the water it can use, as in saturated air: half the time of the data sheet.
      return reaction.setSeconds * warmth * (context.waterPct >= 1 ? 0.5 : puHumiditySlowdown(context.experiment.conditions.humidityPct));
    case "latex-cure":
      // Sulfur links take the hours of the cure at this heat: see cureSeconds. A clot of acid or salt takes the rule's ten minutes.
      return vulcanizes(context) ? cureSeconds(context) : reaction.setSeconds;
    default:
      return scaled;
  }
}

function recognizedPairs(
  id: string,
  experiment: Experiment,
  presentParts: Set<string>,
): [string, string][] {
  const pairs: [string, string][] = [];
  const push = (left: string, right: string) => {
    if (left !== right && presentParts.has(left) && presentParts.has(right)) {
      pairs.push([left, right]);
    }
  };
  switch (id) {
    case "alginate-calcium":
      push("alginate", "cacl2");
      push("alginate", "caco3");
      break;
    case "alginate-fe-zn":
      push("alginate", "fecl3");
      push("alginate", "zncl2");
      push("alginate", "cuso4");
      break;
    case "borax-pva":
      for (const id of presentParts) {
        if (benchById[id]?.category === "polymer" && benchById[id]?.tags.includes("diol")) {
          push("borax", id);
        }
      }
      break;
    case "transglutaminase":
      for (const target of ["gelatin", "casein", "whey-protein", "soy-protein", "collagen", "silk-fibroin", "keratin"]) {
        push("transglutaminase", target);
      }
      for (const target of presentParts) {
        if (ownProtein(target)) push("transglutaminase", target);
      }
      break;
    case "phenol-oxidase":
      for (const enzyme of ["tyrosinase", "laccase"]) {
        for (const target of ["silk-fibroin", "mfp5", "gelatin", "dopamine"]) push(enzyme, target);
      }
      break;
    case "hrp-crosslinking":
      for (const target of ["silk-fibroin", "mfp5", "gelatin", "dopamine"]) {
        push("hrp", "hydrogen-peroxide");
        push("hrp", target);
        push("hydrogen-peroxide", target);
      }
      break;
    case "catechol-oxidation":
      for (const catechol of ["dopamine", "mfp5"]) {
        for (const other of presentParts) push(catechol, other);
      }
      break;
    case "catechol-iron":
      push("dopamine", "fecl3");
      push("mfp5", "fecl3");
      break;
    case "genipin-amine":
      for (const target of amineTargets) push("genipin", target);
      break;
    case "glutaraldehyde-amine":
      for (const target of glutaraldehydeTargets) push("glutaraldehyde", target);
      break;
    case "chitosan-solubility":
      push("chitosan", "alginate");
      push("chitosan", "water");
      push("chitosan", "acetic-acid");
      push("chitosan", "sodium-citrate");
      break;
    case "gelatin-thermogel":
      push("gelatin", "water");
      break;
    case "silk-beta-sheet":
      for (const silk of ["spider-silk", "silk-fibroin"]) {
        for (const other of presentParts) push(silk, other);
      }
      break;
    case "bath-coagulation": {
      // What the bath does to each chain former is a rule of the model, whether it sets it or not.
      const bath = experiment.conditions.bathId;
      if (bath) for (const id of presentParts) if (["protein", "polymer"].includes(benchById[id]?.category ?? "")) push(id, bath);
      break;
    }
    case "cyanoacrylate":
      for (const other of presentParts) push("cyanoacrylate", other);
      break;
    case "pu-moisture-cure":
      push("pu", "water");
      break;
    case "latex-cure":
      for (const partner of ["sulfur", "zno", "cacl2", "caco3", ...acidIdsForPairs, ...LATEX_ALCOHOLS]) {
        push("latex", partner);
      }
      break;
    case "protease-digestion":
      for (const enzyme of ["trypsin", "papain", "proteinase-k"]) {
        for (const other of presentParts) {
          if (other !== enzyme) push(enzyme, other);
        }
      }
      break;
    case "sodium-water":
      for (const metal of WATER_REACTIVE_METAL_IDS) {
        for (const partner of ["water", ...acidIdsForPairs]) push(metal, partner);
      }
      break;
    case "acid-curd":
      for (const protein of ["casein", "soy-protein"]) for (const acid of acidIdsForPairs) push(protein, acid);
      break;
    case "heat-gel":
      for (const protein of HEAT_SETS) push(protein, "water");
      break;
    case "violent-mix":
      for (const { a, b } of clashes(experiment)) push(a, b);
      break;
    case "bicarbonate-bubbles":
      for (const acid of ["acetic-acid", "formic-acid", "citric-acid"]) {
        push("sodium-bicarbonate", acid);
        push("caco3", acid);
      }
      break;
    case "filler-reinforcement":
      for (const filler of ["graphene", "cnt", "silica", "cnf", "graphene-oxide", "gold-np", "silver-np"]) {
        for (const other of presentParts) {
          if (["protein", "polymer"].includes(benchById[other]?.category ?? "")) push(filler, other);
        }
      }
      for (const acid of acidIdsForPairs) for (const metal of ACID_METALS) push(metal, acid);
      push("element-al", "sodium-hydroxide");
      break;
  }
  if (id === "latex-cure" && experiment.conditions.forming === "heat-cure") {
    push("latex", "sulfur");
  }
  return pairs;
}

const acidIdsForPairs = ["acetic-acid", "formic-acid", "citric-acid"];

function notModelledInteractions(
  experiment: Experiment,
  evaluated: EvaluatedReaction[],
  locale: Locale,
): { notModelled: string[]; count: number } {
  const presentSet = new Set(
    experiment.parts.filter((part) => part.pct > 0).map((part) => part.id),
  );
  if (experiment.conditions.forming === "extrude-bath" && experiment.conditions.bathId) {
    presentSet.add(experiment.conditions.bathId);
  }
  const presentIds = [...presentSet].filter((id) => Boolean(benchById[id]));
  const present = new Set(presentIds);
  const knownPairs = new Set<string>();
  for (const { reaction } of evaluated) {
    for (const [left, right] of recognizedPairs(reaction.id, experiment, present)) {
      knownPairs.add([left, right].sort().join("|"));
    }
  }
  // C10-16: chalk that no acid dissolves is grains in the mix, and reacts with nothing.
  const reactiveIds = presentIds.filter(
    (id) =>
      id.startsWith(CUSTOM_PREFIX) ||
      (benchById[id].tags.some((tag) => tag !== "inert") && !(id === "caco3" && chalkDissolved(experiment) <= 0)),
  );
  const unmodelledIds = reactiveIds.filter(
    (id) => ![...knownPairs].some((pair) => pair.split("|").includes(id)),
  );
  const lines: string[] = [];
  const linePairs = new Set<string>();
  const addPairLine = (left: string, right: string) => {
    const key = [left, right].sort().join("|");
    if (left === right || knownPairs.has(key) || linePairs.has(key)) return;
    linePairs.add(key);
    lines.push(tr(locale, "bench.model.notModeled.pair", {
      left: localizeBenchIngredient(benchById[left], locale).name,
      right: localizeBenchIngredient(benchById[right], locale).name,
    }));
  };
  if (unmodelledIds.length > 1) {
    for (let i = 0; i < unmodelledIds.length; i += 1) {
      for (let j = i + 1; j < unmodelledIds.length; j += 1) {
        addPairLine(unmodelledIds[i], unmodelledIds[j]);
      }
    }
  }
  for (const id of unmodelledIds.filter((item) => item.startsWith(CUSTOM_PREFIX))) {
    for (const other of presentIds) addPairLine(id, other);
  }
  if (unmodelledIds.length === 1 && lines.length === 0) {
    const [id] = unmodelledIds;
    lines.push(tr(locale, "bench.model.notModeled.single", {
      ingredient: localizeBenchIngredient(benchById[id], locale).name,
    }));
  }
  // An own ingredient is reckoned from the numbers typed in, also where a ticked trait lets it react: it always counts.
  const ownReacting = presentIds.filter((id) => id.startsWith(CUSTOM_PREFIX) && !unmodelledIds.includes(id));
  for (const id of ownReacting) {
    lines.push(tr(locale, "bench.model.notModeled.own", { ingredient: localizeBenchIngredient(benchById[id], locale).name }));
  }
  // C10-16: one ingredient of the library with nothing in the mix to react with is not a gap in the model: a plain
  // film of one polymer is as sure as the model gets. Before, it cost 15 points, and a pinch of filler gave them back
  // (the filler's rule "knew" the polymer), while a pinch of chalk took 15 more.
  const lone = unmodelledIds.length === 1 && reactiveIds.length === 1 && !unmodelledIds[0].startsWith(CUSTOM_PREFIX);
  return { notModelled: lone ? [] : lines, count: (lone ? 0 : unmodelledIds.length) + ownReacting.length };
}

/**
 * C11-8: ingredients whose hazard is in weighing them out, whatever their share of the finished mix. Thinned in the
 * pot they are bound or wet, but the dry powder or the neat liquid has to be handled first, so the hazard "while
 * mixing" is at least their own level (up to 2, harmful) and a line says what the hazard is and what to do.
 * - Carbon nanotubes: fibres fine enough to reach the deep lung; one kind (MWCNT-7) is classed as possibly
 *   carcinogenic (IARC Monograph 111, 2017, group 2B), and the recommended limit in workplace air is 1 µg/m³ (NIOSH
 *   Current Intelligence Bulletin 65, 2013).
 * - Other nano-powders (graphene, graphene oxide, nano-silica, silver and gold nanoparticles): respirable dust;
 *   weighed wet or as a dispersion (general nano-safety guidance, e.g. NIOSH 2009-125; from memory).
 * - Enzymes: dust that sensitises the airways (H334, the classification of the proteases and most industrial enzymes).
 * - Isocyanates: asthma from vapour or skin contact (H334, H317). A mix must name them on its label whatever the share
 *   (CLP Annex II, EUH204), and a sensitiser of category 1 counts from 0.1 % (CLP table 3.4.6, the limit for EUH208).
 * - Nickel: skin allergy (H317) and suspected of causing cancer by inhalation of its dust (H351).
 * Other dusts of the library (zinc oxide, sulfur, iron and the other metal powders) count by their share, as before.
 */
/**
 * C11-9: polymers that take up water from damp air and soften with it. A PVA or a gelatin film is roughly half as
 * strong in very damp air (90 % humidity) as in room air and stretches several times as far; in dry air it is
 * stiffer and breaks sooner (rough figures, from memory; no table at hand). The model gives the piece in room air.
 */
const SOFTENED_BY_DAMP_AIR = ["pva", "gelatin", "collagen", "alginate", "chitosan", "hyaluronic-acid", "casein", "whey-protein", "soy-protein"];
/** C11-13: magnesium gives hydrogen slowly in cold water, steadily in hot water and fast in steam (school demonstration; from about 80 °C here). */
const MAGNESIUM_GASSES_FROM_C = 80;
export type WeighedKind = "fibres" | "nano" | "enzyme" | "isocyanate" | "nickel";
const WEIGHED: Record<string, WeighedKind> = { cnt: "fibres", graphene: "nano", "graphene-oxide": "nano", silica: "nano", "silver-np": "nano", "gold-np": "nano", pu: "isocyanate", "element-ni": "nickel" };
/** The share from which each counts, in parts of 100: any share, but 0.1 for an isocyanate (see WEIGHED). */
export const WEIGHED_FROM_PCT: Record<WeighedKind, number> = { fibres: 0, nano: 0, enzyme: 0, isocyanate: 0.1, nickel: 0 };
export const weighedKind = (id: string): WeighedKind | undefined => WEIGHED[id] ?? (benchById[id]?.category === "enzyme" ? "enzyme" : undefined);

export const isRadioactive = (id: string): boolean => {
  const symbol = elementSymbolOf(id);
  return Boolean(symbol && symbol !== "Bi" && elementFacts(atomicNumber(symbol) as number, "en").radioactive);
};
/** How dangerous this much of something is. Thinned out it counts for less, but the worst things count from a tenth of a percent, as on real labels, and radiation always does. */
export function hazardOf(id: string, pct: number, level: number, field: "toxicity" | "skin"): 0 | 1 | 2 | 3 {
  if (!(pct > 0)) return 0;
  if (isRadioactive(id)) return level as 0 | 1 | 2 | 3;
  const byStrength = field === "toxicity" ? TOXIC_BY_STRENGTH[id] : SKIN_BY_STRENGTH[id];
  // The limits are for what was put in. An acid in water by itself has a hundredth or so of it split, which does not make it milder: hence the 3 %.
  if (byStrength) return Math.min(level, byStrength.find(([from]) => pct * 1.03 >= from)?.[1] ?? 0) as 0 | 1 | 2 | 3;
  if (level >= 3) return pct >= 0.1 ? 3 : pct >= 0.01 ? 2 : pct >= 0.001 ? 1 : 0;
  return (pct >= 0.5 ? level : 0) as 0 | 1 | 2;
}
/**
 * C9-17: how poisonous a thinned ingredient is, by its strength in the mix in parts of 100, where the rules for
 * labels give cut-offs. It is for ingredients whose level rests on poisoning by swallowing alone; a sensitiser or
 * something that harms the unborn child counts from traces, as before. Levels: 3 toxic, 2 harmful, 1 not classed
 * but no food. Before, 3 % peroxide read like the neat liquid.
 * - Mixtures are classed by adding up (CLP Regulation (EC) 1272/2008, Annex I, 3.1.3.6: the estimate for the mix is
 *   that of the ingredient over its share). With the rule's point estimates, 100 mg/kg for "toxic if swallowed"
 *   (category 3) and 500 for "harmful" (category 4), a mix is toxic (at most 300 mg/kg) from a third of a category 3
 *   ingredient and harmful (at most 2000) from 5 % of it; with a category 4 ingredient it is harmful from 25 %.
 *   Genipin is category 3 (H301); copper sulfate, iron(III) chloride and zinc chloride are category 4 (H302).
 * - Hydrogen peroxide is labelled harmful if swallowed from 8 % (suppliers' sheets for 8 to 35 %; from memory).
 * - Methanol damages organs (STOT SE 1, H370) from 10 % and may do so (STOT SE 2) from 3 %: the specific limits of
 *   its entry in CLP Annex VI (603-001-00-X; from memory).
 */
export const TOXIC_BY_STRENGTH: Record<string, readonly (readonly [fromPct: number, level: 1 | 2 | 3])[]> = {
  genipin: [[100 / 3, 3], [5, 2], [0.5, 1]],
  cuso4: [[25, 2], [0.5, 1]],
  fecl3: [[25, 2], [0.5, 1]],
  zncl2: [[25, 2], [0.5, 1]],
  "hydrogen-peroxide": [[8, 2], [0.5, 1]],
  methanol: [[10, 3], [3, 2], [0.5, 1]],
  // C12-3: what swallowing these two does is the burn, so it follows the same limits as skin (see SKIN_BY_STRENGTH).
  "formic-acid": [[10, 3], [2, 2], [0.5, 1]],
  "sodium-hydroxide": [[2, 3], [0.5, 2], [0.05, 1]],
};
/**
 * C12-3: acid and lye on skin by their strength, in parts of 100. Their entries in CLP Annex VI have limits of their own: formic
 * acid burns from 10 % and irritates from 2 %; sodium hydroxide burns from 2 % and irritates from 0.5 % (from memory). Below that they are
 * only sour or slippery. The rule for the pH (2 or below, 12.5 or above) still counts on top. Before, a tenth of a percent read like the neat liquid.
 */
export const SKIN_BY_STRENGTH: Record<string, readonly (readonly [fromPct: number, level: 1 | 2 | 3])[]> = {
  "formic-acid": [[10, 3], [2, 2], [0.1, 1]],
  "sodium-hydroxide": [[2, 3], [0.5, 2], [0.05, 1]],
};
/** What makes a mix as sour as pH 2 and burns skin there. Citric acid is not among them. */
const BURNING_ACIDS = ["formic-acid", "fecl3"];
/**
 * C12-2: as sour as lemon juice (5 to 6 % citric acid, pH 2 to 2.5) from citric acid alone. The rule that pH 2 burns is only a guess for
 * mixes nobody tested: citric acid was, and it is classed as irritating the eyes (H319), not as burning skin, even neat (from memory).
 */
function onlyCitric(parts: Experiment["parts"]): boolean {
  const here = parts.filter(({ pct }) => pct > 0);
  return here.some(({ id }) => id === "citric-acid") && !here.some(({ id }) => BURNING_ACIDS.includes(id) || id.startsWith(CUSTOM_PREFIX));
}
/** Acids whose danger is the acid itself: what the mix has neutralised is a harmless salt. Where half of each is still acid (its pK). */
const ACID_PK: Record<string, number> = { "formic-acid": 3.75, "acetic-acid": 4.76, "citric-acid": 3.13 };
/** Iron(III) chloride burns skin as the acid its iron makes in water (pK 2.2); in a mix less sour the iron is held as hydroxide. Swallowed it is harmful all the same. */
const ACID_ON_SKIN_PK: Record<string, number> = { fecl3: 2.2 };
/**
 * How much of an acid or of lye is still there as such, in parts of 100. In water its danger is that of what is left
 * of it, not of what went in: lye that baking soda has used up is a sodium salt. For lye this is the hydroxide the pH
 * shows, 10^(pH − 14) mol/L of 40 g/mol; for an acid the share that still holds its hydrogen at this pH
 * (Henderson–Hasselbalch). Without water there is no pH, and the whole amount counts.
 */
function stillActivePct(id: string, pct: number, field: "toxicity" | "skin", ph: number | undefined): number {
  if (ph === undefined) return pct;
  if (id === "sodium-hydroxide") return Math.min(pct, 4 * 10 ** (ph - 14));
  const pk = ACID_PK[id] ?? (field === "skin" ? ACID_ON_SKIN_PK[id] : undefined);
  return pk === undefined ? pct : pct / (1 + 10 ** (ph - pk));
}
/**
 * Hydrogen peroxide on skin and eyes by its strength in the mix, in parts of 100: it burns from 50 (Skin Corr. 1B,
 * 1A from 70), damages eyes from 8 (Eye Dam. 1) and irritates them from 5 (Eye Irrit. 2), as notified to ECHA under
 * CLP (C&L inventory, notifications 53297/683465 and 53297/1720069). Below 5 it is the peroxide of the chemist's shop.
 */
export const PEROXIDE_SKIN: readonly (readonly [number, 1 | 2 | 3])[] = [[50, 3], [8, 2], [5, 1]];
/** C12-13: from this much gas per 100 g, in litres, a closed bottle is said to be able to burst: about three times the room that is left in a bottle mostly full of liquid. */
const GAS_BURSTS_FROM_L = 0.3;
/** From this strength hydrogen peroxide is classed as an oxidising liquid that may cause fire or explosion (Ox. Liq. 1 from 70, 2 from 50: the second from memory). */
export const PEROXIDE_OXIDISER_FROM_PCT = 50;
/** What stays in a dry piece between its chains and softens it: more stretch, less strength. */
export const SOFTENERS: readonly string[] = ["glycerol", "sorbitol"];
/**
 * The share of links formed, in whole parts of 100, for a reaction that is not finished: never the 95 that means
 * finished, so the page cannot say "about 95 % have formed; about 95 % after ..." in one sentence.
 */
export function shownShare(progress: number): number {
  return progress > 0 ? Math.max(1, Math.min(94, Math.round(progress * 100))) : 0;
}
/**
 * The most boron that may come out of a liquid or sticky toy material such as slime, in mg per kg: EU Toy Safety
 * Directive 2009/48/EC, Annex II, part III, point 13 (1 200 for dry or pliable material). Borax may damage fertility
 * and the unborn child (Repr. 1B, H360FD).
 */
export const BORON_TOY_LIMIT_MG_KG = 300;
/** Borax, Na₂B₄O₇·10H₂O, is 381.4 g/mol with four boron atoms of 10.81: 11.3 % boron. So 300 mg/kg is reached at 0.26 % borax. */
export const BORON_IN_BORAX = (4 * 10.81) / 381.37;
function highestHazard(experiment: Experiment, field: "toxicity" | "skin", ph?: number): 0 | 1 | 2 | 3 {
  return experiment.parts.reduce((highest, part) => {
    const ingredient = benchById[part.id];
    if (ingredient && part.id === "hydrogen-peroxide" && field === "skin") return Math.max(highest, PEROXIDE_SKIN.find(([from]) => part.pct >= from)?.[1] ?? 0) as 0 | 1 | 2 | 3;
    return ingredient ? (Math.max(highest, hazardOf(part.id, stillActivePct(part.id, part.pct, field, ph), ingredient[field], field)) as 0 | 1 | 2 | 3) : highest;
  }, 0 as 0 | 1 | 2 | 3);
}

/**
 * C11-1: the hazard of the bath a jet is pushed into, at the strength the model takes for it (a liquid as it stands,
 * a solid as 5 parts in 100 of water): the same rules as for a pot of that liquid, so a lye bath reads like lye in a
 * pot. Making a thread means handling the bath, so the result's "while mixing" and skin figures are never below these.
 * `corrosive`: the pH rule (2 or below, 12.5 or above) says it burns.
 */
export function bathHazard(bathId: string): { toxicity: Hazard; skin: Hazard; ph: number | undefined; corrosive: boolean; sour: boolean } {
  const ph = bathKind(bathId) === "watery" ? bathPH(bathId) : undefined;
  const mix: Experiment = { parts: bathParts(bathId), conditions: DEFAULT_CONDITIONS };
  let toxicity = highestHazard(mix, "toxicity", ph);
  let skin = highestHazard(mix, "skin", ph);
  const sour = ph !== undefined && ph <= 2.5 && onlyCitric(mix.parts);
  const corrosive = ph !== undefined && !sour && (ph <= 2 || ph >= 12.5);
  if (corrosive) {
    toxicity = Math.max(toxicity, 2) as Hazard;
    skin = 3;
  } else if (ph !== undefined && ph >= 11) skin = Math.max(skin, 2) as Hazard;
  else if (ph !== undefined && ph <= 3) skin = Math.max(skin, 1) as Hazard;
  return { toxicity, skin, ph, corrosive, sour };
}
/**
 * C11-1: what the bath leaves in a thread that is not rinsed, as a hazard of the finished piece. A bath liquid that
 * evaporates leaves a little behind, as a solvent in the pot does (one level less). Something dissolved in the bath
 * dries onto the thread: the model takes the thread to carry its own weight of bath liquid (an estimate), so 5 parts
 * of bath salt end up beside the solids of the dope.
 */
export function bathResidueHazard(bathId: string, solidsPct: number): Hazard {
  const ph = bathKind(bathId) === "watery" ? bathPH(bathId) : undefined;
  return bathParts(bathId).reduce((highest, part) => {
    const ingredient = benchById[part.id];
    if (!ingredient || part.id === "water") return highest;
    if (part.pct >= 100) return Math.max(highest, evaporates(part.id) || part.id === "acetic-acid" || part.id === "formic-acid" ? hazardOf(part.id, part.pct, ingredient.toxicity, "toxicity") - 1 : hazardOf(part.id, part.pct, ingredient.toxicity, "toxicity")) as Hazard;
    const left = stillActivePct(part.id, part.pct, "toxicity", ph);
    const share = (100 * left) / (part.pct + Math.max(solidsPct, 0.1));
    return Math.max(highest, hazardOf(part.id, share, ingredient.toxicity, "toxicity")) as Hazard;
  }, 0 as Hazard);
}

/**
 * C11-3: from this share of the mix, an acid or lye that the pot neutralises still counts while it is made: the
 * strength from which a solution of it is classed as corrosive to skin (CLP Annex VI: sodium hydroxide from 2 %,
 * formic acid from 10 %).
 */
export const HANDLED_CORROSIVE_FROM_PCT: Record<string, number> = { "sodium-hydroxide": 2, "formic-acid": 10 };

/** Links between chains that water does not undo. */
const LINKS_FOR_GOOD = ["transglutaminase", "phenol-oxidase", "hrp-crosslinking", "genipin-amine", "glutaraldehyde-amine"];
const staysInWater = (id: string): boolean => { const ingredient = benchById[id]; return ingredient ? ingredient.category !== "solvent" && ingredient.water === "resists" && !isGasElement(id) : false; };
function waterBehavior(
  experiment: Experiment,
  evaluated: EvaluatedReaction[],
  locale: Locale,
): { water: RunResult["water"]; dissolveTime: string } {
  const active = new Set(evaluated.filter((event) => event.activity >= SETS_FROM).map((event) => event.reaction.id));
  const formers = experiment.parts.reduce((sum, part) => sum + (["protein", "polymer"].includes(benchById[part.id]?.category ?? "") ? part.pct : 0), 0);
  // A trace of set alginate does not decide for the whole piece: it is counted with the rest further down.
  const alginateSet = active.has("alginate-calcium") || active.has("alginate-fe-zn");
  if (alginateSet && partAmount(experiment, "alginate") > formers * 0.3) {
    return { water: "swells", dissolveTime: tr(locale, "bench.model.water.ionExchange") };
  }
  if (LINKS_FOR_GOOD.some((id) => active.has(id))) {
    // Links that do not let go keep chains from dissolving. Chains that take up water still do: a linked gelatin gel swells to several times its weight.
    const thirsty = experiment.parts.reduce((sum, part) => sum + (["protein", "polymer"].includes(benchById[part.id]?.category ?? "") && benchById[part.id].water !== "resists" ? part.pct : 0), 0);
    if (thirsty > formers * 0.3) return { water: "swells", dissolveTime: tr(locale, "bench.model.water.linkedSwells") };
    return { water: "resists", dissolveTime: tr(locale, "bench.model.water.noDissolve") };
  }
  if (active.has("latex-cure") && vulcanized(experiment)) {
    return { water: "resists", dissolveTime: tr(locale, "bench.model.water.noDissolve") };
  }
  // Silk only stands up to water once its chains have folded into β-sheets.
  const looseSilk = evaluated.some((event) => event.reaction.id === "silk-beta-sheet" && event.activity < SETS_FROM) && partAmount(experiment, "silk-fibroin") + partAmount(experiment, "spider-silk") > formers * 0.3;
  // Keratin that a bath took out of its lye is a thread in water again: the pot's pH no longer decides (C10-2).
  const keratinSetInBath = bathVerdicts(experiment, effectivePH(experiment), false).some(({ id, verdict }) => id === "keratin" && verdict.sets);
  if (partAmount(experiment, "keratin") > formers / 2 && effectivePH(experiment) >= 12 && !keratinSetInBath) return { water: "dissolves", dissolveTime: tr(locale, "bench.model.water.minutesToHours") };
  if (looseSilk) return { water: "dissolves", dissolveTime: tr(locale, "bench.model.water.minutesToHours") };
  if (active.has("acid-curd") || active.has("heat-gel")) return { water: "swells", dissolveTime: tr(locale, "bench.model.water.swells") };
  if (active.has("borax-pva")) return { water: "dissolves", dissolveTime: tr(locale, "bench.model.water.hoursOrLess") };
  // Gelatin in ordinary cold water swells and stays; it dissolves only once the water is warm. The dissolve test says
  // the same, with its temperature: one answer on the page.
  if (partAmount(experiment, "gelatin") > formers * 0.3) return { water: "swells", dissolveTime: tr(locale, "bench.model.water.gelatinCold") };
  const structural = experiment.parts
    .map((part) => benchById[part.id])
    .filter((ingredient) => ingredient && ["protein", "polymer"].includes(ingredient.category));
  // Alginate that chitosan holds in a complex no longer dissolves, though no salt has set it. Nor does alginic acid, which is what acid makes of it.
  const held = (id: string) => id === "alginate" && (alginateSet || (active.has("chitosan-solubility") && partAmount(experiment, "chitosan") > 0) || alginicAcidHere(experiment));
  // A trace that washes out leaves the rest standing.
  const share = (water: "dissolves" | "swells") => experiment.parts.reduce((sum, part) => {
    const ingredient = benchById[part.id];
    return sum + (ingredient && ["protein", "polymer"].includes(ingredient.category) && (held(part.id) ? "swells" : ingredient.water) === water ? part.pct : 0);
  }, 0);
  if (!structural.length) {
    // Salts, sugars, acids and liquids: what is left standing is only what water cannot take up.
    const left = experiment.parts.reduce((sum, part) => sum + (staysInWater(part.id) ? part.pct : 0), 0);
    // Fibres and flakes that take up water, like cellulose, stay too: they swell and come apart, but do not dissolve.
    const swelling = experiment.parts.reduce((sum, part) => sum + (benchById[part.id]?.category !== "solvent" && benchById[part.id]?.water === "swells" ? part.pct : 0), 0);
    const total = experiment.parts.reduce((sum, part) => sum + part.pct, 0);
    if (total > 0 && left + swelling < total / 2) return { water: "dissolves", dissolveTime: tr(locale, experiment.parts.some((part) => benchById[part.id]?.category === "solvent") ? "bench.model.water.mixes" : "bench.model.water.seconds") };
    if (swelling > left) return { water: "swells", dissolveTime: tr(locale, "bench.model.water.swells") };
  }
  if (share("dissolves") > formers * 0.3) {
    return { water: "dissolves", dissolveTime: tr(locale, "bench.model.water.minutesToHours") };
  }
  if (share("swells") + share("dissolves") > formers * 0.3) {
    return { water: "swells", dissolveTime: tr(locale, "bench.model.water.swells") };
  }
  return { water: "resists", dissolveTime: tr(locale, "bench.model.water.noDissolve") };
}

/** Glues are liquids until they cure. Drying does nothing for them. */
function uncuredGlue(experiment: Experiment, context: ReactionContext, active: Set<string>): boolean {
  const mass = experiment.parts.reduce((sum, part) => sum + (["protein", "polymer"].includes(benchById[part.id]?.category ?? "") ? part.pct : 0), 0);
  const most = (id: string) => context.amount(id) > mass / 2;
  return (most("pu") && !active.has("pu-moisture-cure")) || (most("cyanoacrylate") && !active.has("cyanoacrylate"));
}

/** The pressure of water vapour over water, in mmHg, by the same Antoine figures as the boiling point. */
const waterVapourMmHg = (tempC: number) => 10 ** (8.07131 - 1730.63 / (233.426 + tempC));
/**
 * How many times longer drying takes than at 25 °C in half-damp air. A liquid leaves in step with its vapour
 * pressure, and water also in step with how much more vapour the air can still take: (1 − humidity).
 * Other liquids are reckoned with water's curve for the warmth, which is rough, and care nothing for damp air.
 */
function dryingSlowdown(conditions: Experiment["conditions"], watery: boolean): number {
  // Below 0 °C the same curve is followed on down: ice gives off vapour too, within a fifth of what the curve says down to −20 °C.
  const warmth = waterVapourMmHg(25) / waterVapourMmHg(clamp(conditions.tempC, -40, 100));
  // C10-5: vapour gets away through the gas above the layer by diffusion, which is as much faster as the gas is thinner
  // (the diffusion coefficient goes as 1/pressure: Fuller, Schettler and Giddings, Ind. Eng. Chem. 58, 1966; from memory).
  // Heat sets the bound: a liquid that boils in a vacuum cools itself to its boiling point there, and then it dries as
  // fast as heat gets in from the room. That is about the rate in bone-dry air, where the wet surface sits at about
  // 8 °C at 25 °C (the wet-bulb temperature) and water boils at 7 °C at 1 kPa. So a vacuum at room temperature dries a
  // layer about twice as fast as half-damp air, and no more; a warm vacuum oven is faster by its warmth (our estimate).
  const thin = clamp(conditions.pressureKPa / 101.3, 0, PRESSURE_SLOWS_AT_MOST);
  if (!watery) return warmth * clamp(thin, HEAT_LIMIT, PRESSURE_SLOWS_AT_MOST);
  const dry = warmth * 0.5;
  return Math.max(dry * HEAT_LIMIT, (dry / (1 - clamp(dryingHumidity(conditions), 0, 99.9) / 100)) * thin);
}
/** From half an atmosphere down the page says how a low pressure counts in the drying time. */
const LOW_PRESSURE_NOTE_KPA = 50;
/** Under pressure the vapour leaves more slowly, by the same law; the model stops at three times (300 kPa is its top). */
const PRESSURE_SLOWS_AT_MOST = 3;
/** The fastest a layer dries beside the same layer in bone-dry gas at room pressure: heat has to get in. An estimate. */
const HEAT_LIMIT = 1;
/** The humidity that counts for drying: a gas from a bottle is dry. */
const dryingHumidity = (conditions: Experiment["conditions"]): number => (conditions.atmosphere === "air" ? conditions.humidityPct : Math.min(5, conditions.humidityPct));
/** Air that can take up no more water: nothing with water in it dries there. */
export const saturatedAir = (conditions: Experiment["conditions"]): boolean => dryingHumidity(conditions) >= 100;

/**
 * How long the piece takes to dry, in seconds, or 0 where drying is not what makes it. At 25 °C in half-damp air a thin
 * strand (about 0.2 mm) takes a minute with water in it and 20 s with a liquid that leaves faster: our own estimate from
 * how fast water leaves a thin thread in still air, no published figure found. A cast layer a few millimetres deep
 * takes a day with water and four hours without: water leaves a still dish at roughly 0.1 to 0.25 mm an hour (own
 * estimate, from memory), and published films take longer still: the paper below dried 100 mL of a 2 % chitosan solution
 * in a 100 mm dish for 48 h in an oven at 37 °C. The four hours for other liquids are an estimate with no source.
 * Eulálio et al., "Physicochemical Properties and Cell Viability of Shrimp Chitosan Films as Affected by Film Casting Solvents", Materials 2020: https://pmc.ncbi.nlm.nih.gov/articles/PMC7664222
 * Latex brings its own water, in a strand and in a layer alike.
 */
function drySecondsOf(experiment: Experiment): number {
  const { forming } = experiment.conditions;
  if (forming !== "extrude-air" && forming !== "cast-film") return 0;
  const strand = forming === "extrude-air";
  const watery = experiment.parts.some((part) => (WATERY.includes(part.id) || part.id === "latex") && part.pct > 0);
  if (!watery && !experiment.parts.some((part) => evaporates(part.id) && part.pct > 0)) return 0;
  // Into saturated air water does not leave at all: the piece stays what it is in a pot.
  if (watery && saturatedAir(experiment.conditions)) return 0;
  const atRoom = strand ? (watery ? 60 : 20) : watery ? 24 * HOUR : 4 * HOUR;
  // Never faster than this: a strand needs a few seconds in the air, and a film a minute.
  return Math.max(strand ? 5 : 60, Math.round(atRoom * dryingSlowdown(experiment.conditions, watery)));
}
const strandDrySeconds = (experiment: Experiment): number => (experiment.conditions.forming === "extrude-air" ? drySecondsOf(experiment) : 0);
/** The seconds the piece was left after it was made. */
const givenSeconds = (experiment: Experiment): number => Math.max(0, experiment.conditions.cureMinutes) * 60;
/** The strand has had the time to dry through where it landed. */
const strandDried = (experiment: Experiment): boolean => {
  const seconds = strandDrySeconds(experiment);
  return seconds > 0 && givenSeconds(experiment) >= seconds;
};
/** A cast layer is a film once its liquid has gone. With no liquid in it, it is what the mix is in a pot (see productWhileWet). */
const filmDried = (experiment: Experiment): boolean => givenSeconds(experiment) >= drySecondsOf(experiment);
/** These rules reckon with the time given themselves: counting it once more would count it twice. */
const TIMED_IN_RULE = new Set(["heat-gel"]);
/**
 * Routes whose time hangs on what the model does not have: how much of the linker there is, how sour the mix is, how
 * thick the piece. The time given is one middle figure from what is published, and the result says what moves it.
 */
const TIME_NOTES = {
  "genipin-amine": "bench.model.timeNote.genipin",
  "glutaraldehyde-amine": "bench.model.timeNote.glutaraldehyde",
  transglutaminase: "bench.model.timeNote.transglutaminase",
  "phenol-oxidase": "bench.model.timeNote.oxidase",
  "hrp-crosslinking": "bench.model.timeNote.peroxidase",
  "catechol-oxidation": "bench.model.timeNote.catechol",
  "pu-moisture-cure": "bench.model.timeNote.pu",
  cyanoacrylate: "bench.model.timeNote.superglue",
  "alginate-calcium": "bench.model.timeNote.alginate",
  "alginate-fe-zn": "bench.model.timeNote.alginate",
  "gelatin-thermogel": "bench.model.timeNote.gelatin",
  "latex-cure": "bench.model.timeNote.latex",
  "silk-beta-sheet": "bench.model.timeNote.silk",
} as const;
/** The notes on time that belong to this run: one for each route that can go here, and one where drying makes the piece. */
function timeNotes(experiment: Experiment, context: ReactionContext, evaluated: EvaluatedReaction[], dries: boolean, locale: Locale): string[] {
  const { forming, bathId } = experiment.conditions;
  const keys = new Set<(typeof TIME_NOTES)[keyof typeof TIME_NOTES] | "bench.model.timeNote.film" | "bench.model.timeNote.strand" | "bench.model.timeNote.alginateInside" | "bench.model.timeNote.warmFirst">();
  for (const event of evaluated) {
    const id = event.reaction.id as keyof typeof TIME_NOTES;
    if (!(id in TIME_NOTES) || event.full < SETS_FROM) continue;
    // Heat sets the time of rubber that sulfur links, and a nozzle or a bath that of silk: those are in the model.
    if (id === "latex-cure" && vulcanizes(context)) continue;
    if (id === "silk-beta-sheet" && (forming.startsWith("extrude") || Boolean(bathId))) continue;
    // Above 35 °C it is not cooling that sets gelatin.
    if (id === "gelatin-thermogel" && experiment.conditions.tempC > 35) continue;
    // With water in the mix superglue sets at once, whatever the joint.
    if (id === "cyanoacrylate" && context.waterPct >= 1) continue;
    if (id === "alginate-calcium" && setsFromInside(context)) {
      keys.add("bench.model.timeNote.alginateInside");
      continue;
    }
    keys.add(TIME_NOTES[id]);
  }
  if (dries) keys.add(forming === "cast-film" ? "bench.model.timeNote.film" : "bench.model.timeNote.strand");
  const lines = [...keys].map((key) => tr(locale, key as Exclude<typeof key, "bench.model.timeNote.warmFirst">));
  // C10-12: the model has one temperature for the whole run, so a powder that needs warm water is taken as dissolved
  // warm first. The page says so where that is the case.
  // C11-12: what a low pressure does to drying here, and what it does not.
  if (dries && experiment.conditions.pressureKPa <= LOW_PRESSURE_NOTE_KPA) lines.push(tr(locale, "bench.model.timeNote.lowPressure"));
  const warm = WARM_FIRST.filter(({ id, fromC }) => experiment.conditions.tempC < fromC && experiment.parts.some((part) => part.id === id && part.pct > 0) && experiment.parts.some((part) => WATERY.includes(part.id) && part.pct > 0));
  if (warm.length) {
    lines.push(tr(locale, "bench.model.timeNote.warmFirst", {
      names: warm.map(({ id }) => localizeBenchIngredient(benchById[id], locale).name).join(", "),
      how: warm.map(({ key }) => tr(locale, key)).join("; "),
      temperature: fixed(experiment.conditions.tempC, 0, locale),
    }));
  }
  // C10-7: a pH that is still moving with the time given says so, and where it is heading.
  if (hasWater(experiment)) {
    const now = effectivePH(experiment);
    const end = effectivePH({ ...experiment, conditions: { ...experiment.conditions, cureMinutes: PH_SETTLED_MINUTES } });
    if (Math.abs(end - now) >= 0.1) lines.push(tr(locale, "bench.model.timeNote.phMoving", { ph: fixed(now, 1, locale), end: fixed(end, 1, locale), minutes: CO2_HALF_TIME_MIN }));
  }
  return lines;
}
/** Long enough for the carbon dioxide to have left: many times CO2_HALF_TIME_MIN. */
const PH_SETTLED_MINUTES = 100_000;
/**
 * Powders that dissolve only in warm water, and from what temperature (C10-12). Fully hydrolysed polyvinyl alcohol
 * is stirred into water at 80 to 95 °C (makers' instructions, from memory); gelatin swells in cold water and
 * dissolves above about 40 °C (from memory). Both stay dissolved, or gel, once cooled.
 */
const WARM_FIRST = [
  { id: "pva", fromC: 80, key: "bench.model.warmFirst.pva" },
  { id: "gelatin", fromC: 40, key: "bench.model.warmFirst.gelatin" },
] as const;
/**
 * The share of its links at which a bead of polyurethane curing in the air first holds: about a sixth. In half-damp
 * air at 25 °C, with the day the cure takes, that is after about 1.4 h: the hour or two a joint glued with it is kept
 * clamped (makers' instructions; from memory). The share is this model's, set from that clamp time. Before, the same
 * moment came out of counting the cure as "60 % active" at 50 % humidity, which the reaction line then showed.
 */
const PU_HOLDS_FROM = 1 / 6;
/** The share of its links a reaction has made by the time it is given as needing. */
export const MOSTLY_DONE = 0.95;
/**
 * How far a reaction has come after `had` seconds, when it is about 95 % done after `needs` seconds. Each link forms
 * where a free site still meets a partner, so the rate falls with what is left: a first-order approach to the end,
 * 1 − e^(−k·t) with k = ln 20 / needs. Fast at first, ever slower at the end, and never quite there.
 */
export function shareDone(had: number, needs: number): number {
  if (!(needs > 0) || had >= needs) return 1;
  return had > 0 ? 1 - (1 - MOSTLY_DONE) ** (had / needs) : 0;
}
/** The share that counts in the numbers: the piece left for the stated time is the finished piece the library describes, so there is no jump at that time. */
const counted = (progress: number): number => Math.min(1, progress / MOSTLY_DONE);

function resultProduct(
  experiment: Experiment,
  context: ReactionContext,
  evaluated: EvaluatedReaction[],
  setSeconds: number,
  evaporationFast: boolean,
  missingSolvent: boolean,
  /** An enzyme has cut the chains that would hold it together. */
  digested: boolean,
): Product {
  const wet = productWhileWet(experiment, context, evaluated, setSeconds, evaporationFast, missingSolvent, digested);
  if (!["solution", "gel", "slime"].includes(wet) || !strandDried(experiment)) return wet;
  // Whatever it was when it landed, a thin strand left in the air long enough is dry: what holds it then is what is left of it.
  const active = new Set(evaluated.filter((event) => event.activity >= SETS_FROM).map((event) => event.reaction.id));
  const holds = experiment.parts.some((part) => ["protein", "polymer"].includes(benchById[part.id]?.category ?? ""));
  // C9-11: a mix too thin to hold together as a jet (see THREAD_LEAST) left the nozzle as drops. Dry, they are specks, not a strand.
  if (holds && tooThinToSpin(experiment, context)) return "clumps";
  return holds && !uncuredGlue(experiment, context, active) ? "solid" : wet;
}
/** A watery mix pushed out with fewer chains in it than a thread needs. Latex and polyurethane are no dissolved chains: the rule is not theirs. */
function tooThinToSpin(experiment: Experiment, context: ReactionContext): boolean {
  if (!experiment.conditions.forming.startsWith("extrude") || context.present.has("latex") || context.present.has("pu") || context.waterPct < 50) return false;
  const mass = experiment.parts.reduce((sum, part) => sum + (["protein", "polymer"].includes(benchById[part.id]?.category ?? "") ? part.pct : 0), 0);
  return mass > 0 && mass < THREAD_LEAST;
}

/**
 * What a bath of ions can set into a thread: only the chains its ions link (calcium or a metal salt links alginate,
 * citrate links chitosan). Other chains in the dope are carried along inside the gel and add nothing to the skin that
 * holds the jet together, so they do not count toward the least amount (see THREAD_LEAST). Alcohol is different: most
 * chains that dissolve in water come out of it in alcohol, so there every chain counts. Undefined: no such bath.
 */
function ionBathSets(experiment: Experiment, active: ReadonlySet<string>): string | undefined {
  if (experiment.conditions.forming !== "extrude-bath") return undefined;
  const bath = experiment.conditions.bathId ?? "";
  if ((bath === "cacl2" && active.has("alginate-calcium")) || (["fecl3", "zncl2", "cuso4"].includes(bath) && active.has("alginate-fe-zn"))) return "alginate";
  if (active.has("chitosan-solubility") && (bath === "sodium-citrate" || setsChitosan(bath, undefined))) return "chitosan";
  return undefined;
}
/** A bath with base in it, which sets chitosan from a sour dope (see bath.ts). */
function setsChitosan(bath: string | undefined, context: ReactionContext | undefined): boolean {
  return Boolean(bath && benchById[bath] && bathVerdict("chitosan", bath, context?.effectivePH ?? 5, false).sets);
}
/** The share of the chains that a bath must take out of the liquid for the jet to hold as a thread. */
const BATH_THREAD_FROM = 0.5;
/** Too little of the one polymer an ion bath sets, though the dope holds enough chains in all. */
function tooLittleForBath(experiment: Experiment, context: ReactionContext, active: ReadonlySet<string>): string | undefined {
  const sets = ionBathSets(experiment, active);
  return sets && !context.present.has("latex") && context.amount(sets) < THREAD_LEAST ? sets : undefined;
}

const NOT_A_SHEET: readonly Product[] = ["solution", "nothing", "clumps", "dangerous"];
function productWhileWet(
  experiment: Experiment,
  context: ReactionContext,
  evaluated: EvaluatedReaction[],
  setSeconds: number,
  evaporationFast: boolean,
  missingSolvent: boolean,
  digested: boolean,
): Product {
  const active = new Set(evaluated.filter((event) => event.activity >= SETS_FROM).map((event) => event.reaction.id));
  if (active.has("sodium-water") || active.has("violent-mix") || active.has("hydride-gas")) return "dangerous";
  if (active.has("cyanoacrylate") && context.waterPct >= 1) {
    return "clumps";
  }
  const alginateIndex = experiment.parts.findIndex((part) => part.id === "alginate");
  const calciumIndex = experiment.parts.findIndex((part) => ["cacl2", "caco3"].includes(part.id));
  if (alginateIndex >= 0 && calciumIndex >= 0 && calciumIndex < alginateIndex && active.has("alginate-calcium")) {
    return "clumps";
  }
  if (missingSolvent) return "clumps";
  // Curd made in the pot is lumps. A dope that only curdles where it meets a sour bath comes out as a thread (below).
  if (active.has("acid-curd") && !curdsInBath(context)) return "clumps";
  const structure = experiment.parts.filter((part) => ["protein", "polymer"].includes(benchById[part.id]?.category ?? ""));
  const mass = structure.reduce((sum, part) => sum + part.pct, 0);
  const most = (id: string) => context.amount(id) > mass / 2;
  const { forming, tempC, cureMinutes } = experiment.conditions;
  const uncured = uncuredGlue(experiment, context, active);
  // Until its liquid has gone, a cast layer is what it was when it was poured.
  if (forming === "cast-film" && !uncured && filmDried(experiment) && (mass > 0 || SHEET_FORMERS.some((id) => context.present.has(id)))) {
    if (drySecondsOf(experiment) > 0) return "film";
    // With nothing in it that leaves, a cast layer is the same mix as in a pot, spread out: a sheet where that is a
    // gum, a cured piece or a gel, and still a powder or a liquid where that is one.
    const inPot = productWhileWet({ ...experiment, conditions: { ...experiment.conditions, forming: "beaker" } }, context, evaluated, setSeconds, evaporationFast, missingSolvent, digested);
    if (!NOT_A_SHEET.includes(inPot)) return "film";
  }
  if (forming === "heat-cure" && mass > 0 && !uncured) {
    // Heat dries a solution, melts nylon and links rubber. A cold oven does none of it.
    if (most("nylon66") && context.amount("hfip") + context.amount("formic-acid") < 30 ? tempC >= NYLON_MELTS_C : (tempC >= 50 && cureMinutes >= 10) || vulcanizes(context)) return "solid";
  }
  if (experiment.conditions.forming === "extrude-bath") {
    const bath = experiment.conditions.bathId;
    const alginateBath = (bath === "cacl2" && active.has("alginate-calcium")) || (["fecl3", "zncl2", "cuso4"].includes(bath ?? "") && active.has("alginate-fe-zn"));
    const chitosanBath = active.has("chitosan-solubility") && (bath === "sodium-citrate" || setsChitosan(bath, context));
    // Rubber gloves and threads are made this way: salt or acid in the bath makes latex set.
    const latexBath = active.has("latex-cure") && !vulcanizes(context);
    // A dope too thin to hold together leaves the nozzle as drops: what the bath sets are loose flakes of gel. See THREAD_LEAST.
    // The same when the bath's ions find too little of the polymer they link, however much else is in the dope.
    if (alginateBath || chitosanBath || latexBath) return latexBath || (mass >= THREAD_LEAST && !tooLittleForBath(experiment, context, active)) ? "fiber" : "gel";
    // C10-2: the general rule. A bath that does not dissolve the polymer of the dope sets the jet (bath.ts); a sour
    // bath curdles casein. At least half of the chains must come out of the liquid for the jet to hold as a thread
    // (our estimate): with less, what sets are flakes in what does not.
    const coagulated = evaluated.find((event) => event.reaction.id === "bath-coagulation")?.activity ?? 0;
    if (active.has("acid-curd") || coagulated >= BATH_THREAD_FROM) return mass >= THREAD_LEAST ? "fiber" : "gel";
    if (coagulated >= SETS_FROM) return "gel";
    // Silk that alcohol in the mix has folded is a gel before it reaches the bath, as it is in a pot: one answer.
    const alcoholInMix = experiment.parts.some((part) => ["ethanol", "methanol"].includes(part.id) && part.pct > 0);
    if (alcoholInMix && active.has("silk-beta-sheet") && !digested && context.waterPct + context.amount("formic-acid") >= 30) return "gel";
    // Alginate with calcium, iron, zinc or copper already in the mix has set before it leaves the nozzle ("at once",
    // below): it is what it is in a pot, by the rules that follow. Everything else is a liquid let out into a bath.
    if (!active.has("alginate-calcium") && !active.has("alginate-fe-zn")) return "solution";
  }
  if (experiment.conditions.forming === "extrude-air") {
    if (active.has("cyanoacrylate") && context.waterPct === 0) return "adhesive";
    if (mass >= THREAD_LEAST && !uncured && ((setSeconds > 0 && setSeconds <= 2) || evaporationFast)) return "fiber";
    // Too slow to become a thread in the air, but it still sets where it lands.
  }
  if (active.has("cyanoacrylate")) return "adhesive";
  // Links need chains to tie. A linker or a catechol with no polymer or protein in the mix makes no piece: dopamine
  // alone in air turns into a dark film on the pot and specks in the liquid, not a glue.
  if (!structure.length) return active.has("bicarbonate-bubbles") ? "solution" : "nothing";
  // Chains too far apart to touch cannot hold the liquid: it stays a liquid.
  if (!context.present.has("latex") && !context.present.has("pu") && mass > 0 && context.waterPct >= 50 && mass < THINNEST_GEL_PCT) return "solution";
  if (active.has("borax-pva")) return "slime";
  if (
    active.has("catechol-oxidation") ||
    active.has("catechol-iron") ||
    ((active.has("phenol-oxidase") || active.has("hrp-crosslinking")) && context.present.has("dopamine"))
  ) {
    return "adhesive";
  }
  // Stirred into a mix, ions of calcium, iron or zinc set alginate at once.
  if (active.has("alginate-calcium") || active.has("alginate-fe-zn")) return "gel";
  // Polyisobutylene is a gum from the start: it is neither a liquid nor a powder.
  if (most("pib")) return "solid";
  if (active.has("latex-cure")) return vulcanizes(context) ? "solid" : "clumps";
  if (active.has("pu-moisture-cure")) return "solid";
  const proteinGel = ["gelatin-thermogel", "heat-gel", "transglutaminase", "phenol-oxidase", "hrp-crosslinking", "genipin-amine", "glutaraldehyde-amine"].some((id) => active.has(id)) ||
    // Folded silk comes out of the liquid that carried it and holds it as a gel, whether that liquid is water or
    // formic acid: methanol and ethanol are what silk spun from formic acid is set with (Um et al., "Wet spinning of
    // silk polymer", Int. J. Biol. Macromol. 2004; from memory). So one answer in a pot: a gel that water does not dissolve.
    (active.has("silk-beta-sheet") && context.waterPct + context.amount("formic-acid") >= 30);
  if (active.has("chitosan-solubility") || (proteinGel && !digested)) return "gel";
  if (active.has("bicarbonate-bubbles")) return "solution";
  return "solution";
}

/** These are not links that cure a mix: they cut, curdle, fizz, fill, or only set on cooling. */
const NOT_A_CURE = new Set(["protease-digestion", "sodium-water", "violent-mix", "acid-curd", "bicarbonate-bubbles", "filler-reinforcement", "gelatin-thermogel"]);
const NOT_A_PIECE: readonly Product[] = ["solution", "nothing", "dangerous"];
const between = (a: number, b: number, share: number) => a + (b - a) * share;

export function simulate(experiment: Experiment, locale: Locale = DEFAULT_LOCALE): RunResult {
  const { result, cure } = simulateAt(experiment, locale);
  if (!(cure > 0 && cure < 1) || NOT_A_PIECE.includes(result.product)) return result;
  // Rubber with part of its sulfur links lies between the same piece with none and with all of them.
  // Worked out this way, not one of its values jumps as sulfur is added.
  const [none, full] = [0, 1].map((forced) => simulateAt(experiment, locale, forced).result);
  if (NOT_A_PIECE.includes(full.product) || none.product === "dangerous") return result;
  // Where the rubber without its links would still be a liquid there is no piece to start from: the first links make
  // a weak piece that stretches as far as the cured one, and its toughness follows from the two.
  const fromLiquid = isNotSolid(none.product);
  const tensileMPa = precise(between(none.tensileMPa, full.tensileMPa, cure));
  const elongationPct = fromLiquid ? full.elongationPct : roundTo(between(none.elongationPct, full.elongationPct, cure), 2);
  return {
    ...result,
    tensileMPa,
    elongationPct,
    tack: roundTo(between(none.tack, full.tack, cure), 2),
    toughnessMJm3: fromLiquid ? precise((tensileMPa * elongationPct * workShare(true)) / 100) : precise(between(none.toughnessMJm3, full.toughnessMJm3, cure)),
  };
}

function simulateAt(experiment: Experiment, locale: Locale, forcedCure?: number): { result: RunResult; cure: number } {
  const partsExperiment = settled(experiment);
  const inputParts = partsExperiment.parts;
  const ph = effectivePH(partsExperiment);
  const structureMass = inputParts.reduce((sum, part) => sum + (["protein", "polymer"].includes(benchById[part.id].category) ? part.pct : 0), 0);
  const present = new Set(inputParts.map((part) => part.id));
  if (partsExperiment.conditions.bathId) present.add(partsExperiment.conditions.bathId);
  const waterPct = inputParts.reduce((total, part) => {
    if (part.id === "water" || part.id === "acetic-acid") return total + part.pct;
    return total;
  }, 0);
  const context: ReactionContext = {
    experiment: partsExperiment,
    present,
    effectivePH: ph,
    waterPct,
    amount: (id) => partAmount(partsExperiment, id),
    ingredient: (id) => benchById[id],
    cure: forcedCure,
  };

  const evaluated: EvaluatedReaction[] = REACTIONS
    .filter((reaction) => reaction.needs(partsExperiment, present))
    .map((reaction) => {
      const fit = reaction.fit(context);
      const wetness = wetFactor(reaction.id, context);
      const activity = clamp(fit.activity * wetness, 0, 1);
      // Without water it does not happen. Only where there is no liquid at all are these dry powders side by side.
      if (wetness === 0 || (wetness < 1 && fit.activity > 0)) fit.reasons = [tr("en", wetness > 0 ? "bench.reaction.reason.littleWater" : liquidShare(context) >= 1 ? "bench.reaction.reason.noWaterLiquid" : "bench.reaction.reason.noWater")];
      return {
        reaction,
        activity,
        status: statusForActivity(activity),
        reasons: [
          ...fit.reasons,
          ...(activity > 0 && reaction.effects.note ? [reaction.effects.note] : []),
        ],
        setSeconds: 0,
        full: activity,
        slow: fit.slow ?? 1,
        progress: 1,
      };
    });
  // In ice nothing dissolves, reacts or dries until it thaws. Sodium and what blows up do not wait for that.
  const frozen = mixFrozen(partsExperiment);
  if (frozen) {
    for (const event of evaluated) {
      if (["sodium-water", "violent-mix"].includes(event.reaction.id)) continue;
      Object.assign(event, { activity: 0, full: 0, status: "blocked", reasons: [tr("en", "bench.reaction.reason.frozen")] });
    }
  }
  const alginateSet = evaluated.some((event) => ["alginate-calcium", "alginate-fe-zn"].includes(event.reaction.id) && event.activity >= SETS_FROM);
  const undissolved = inputParts.flatMap((part) => {
    const why = whyUndissolved(partsExperiment, part.id, ph, alginateSet);
    return why ? [{ ...part, why }] : [];
  });
  const missingSolventParts: Part[] = undissolved;
  // Grains that nothing dissolves only spoil the whole when there is not at least as much around them to hold them.
  const missingMass = missingSolventParts.reduce((sum, part) => sum + part.pct, 0);
  const missingSolvent = missingMass > 0 && structureMass - missingMass < missingMass;
  const proteaseEvent = evaluated.find((event) => event.reaction.id === "protease-digestion");
  if (proteaseEvent && proteaseEvent.activity > 0) {
    // A race: the faster the protease works, the less of the linking enzyme is left to do its work.
    const cutting = proteaseRate(context);
    for (const event of evaluated) {
      if (["transglutaminase", "phenol-oxidase", "hrp-crosslinking"].includes(event.reaction.id)) {
        event.activity *= 1 - cutting;
        event.status = statusForActivity(event.activity);
        if (event.activity < 0.8) {
          event.reasons.push(tr(locale, "bench.model.reason.proteaseSuppression"));
        }
      }
    }
  }
  // What needs longer than it was given has gone only part of the way: the piece is judged as it is then.
  const given = givenSeconds(partsExperiment);
  const givenText = fmtTime(given, locale);
  const mixedFor = Math.max(0, partsExperiment.conditions.mixMinutes) * 60;
  /**
   * What is mixed in the pot starts to react there, so it has had the mixing time as well. What only starts once the
   * piece is made has had the time it was left: a glue that cures in the air, silk pulled through a nozzle, gelatin
   * that sets on standing, and whatever a bath sets off.
   */
  const startsWhenMade = (id: string): boolean => {
    const { forming, bathId } = partsExperiment.conditions;
    if (id === "gelatin-thermogel") return true;
    if (id === "pu-moisture-cure" || id === "cyanoacrylate") return waterPct < 1;
    if (id === "silk-beta-sheet") return forming.startsWith("extrude");
    // Sulfur links form in the heat the piece is left in, not while it is stirred.
    if (id === "latex-cure" && vulcanizes(context)) return true;
    if (forming !== "extrude-bath" || !bathId || inputParts.some((part) => part.id === bathId)) return false;
    return eventParticipantIds(id, { ...partsExperiment, parts: [...partsExperiment.parts, { id: bathId, pct: 1 }] }).has(bathId);
  };
  const clockText = new Map<string, string>();
  for (const event of evaluated) {
    event.setSeconds = eventSetSeconds(event, context);
    event.full = event.activity;
    const inPot = !startsWhenMade(event.reaction.id);
    const had = given + (inPot ? mixedFor : 0);
    if (event.activity <= 0 || event.setSeconds <= had || TIMED_IN_RULE.has(event.reaction.id)) continue;
    // Links form fast at first and ever more slowly: see shareDone. The time the reaction is given as needing is when about 95 % of them are there.
    event.progress = shareDone(had, event.setSeconds);
    // The cure of rubber has its time in the rule already (cureShare): it is said here, not counted twice. A run
    // that asks what the piece would be with all or none of its links has no clock at all.
    const sulfurCure = event.reaction.id === "latex-cure" && vulcanizes(context);
    if (sulfurCure && forcedCure !== undefined) {
      event.progress = 1;
      continue;
    }
    if (!sulfurCure) event.activity *= counted(event.progress);
    // A glue curing in the air is a paste until enough links tie it into one net: see PU_HOLDS_FROM.
    if (event.reaction.id === "pu-moisture-cure" && !inPot) event.activity = event.full * counted(event.progress) ** (Math.log(SETS_FROM) / Math.log(PU_HOLDS_FROM));
    event.status = sulfurCure ? statusForActivity(event.activity) : event.progress > 0 ? "partial" : "blocked";
    const hadText = inPot && mixedFor > 0 ? tr(locale, "bench.model.time.mixedAndLeft", { time: fmtTime(had, locale) }) : givenText;
    clockText.set(event.reaction.id, hadText);
    const cuts = event.reaction.id === "protease-digestion";
    event.reasons.unshift(event.progress > 0
      ? tr(locale, cuts ? "bench.model.reason.notDigested" : "bench.model.reason.notFinished", { given: hadText, percent: shownShare(event.progress), time: fmtTime(event.setSeconds, locale) })
      : tr(locale, cuts ? "bench.model.reason.noTimeToDigest" : "bench.model.reason.noTimeYet", { time: fmtTime(event.setSeconds, locale) }));
  }
  /** How far the cure of a glue has come: its strength in the library is that of the cured glue. */
  // Warm gelatin is held only by links that have really formed by now. The rule asks whether they can form at all:
  // until they have, gelatin above 35 °C is a liquid.
  const warmGelatin = evaluated.find((event) => event.reaction.id === "gelatin-thermogel");
  const HOLD_GELATIN = ["transglutaminase", "genipin-amine", "glutaraldehyde-amine"];
  if (warmGelatin && warmGelatin.activity > 0 && partsExperiment.conditions.tempC > 35 && !evaluated.some((event) => HOLD_GELATIN.includes(event.reaction.id) && event.activity >= SETS_FROM)) {
    Object.assign(warmGelatin, { activity: 0, full: 0, progress: 1, status: "blocked", reasons: [tr("en", "bench.reaction.reason.hotGelatin")] });
  }
  const cureProgress = (id: string) => counted(evaluated.find((event) => event.reaction.id === id)?.progress ?? 1);

  const conditions = partsExperiment.conditions;
  const solventParts = inputParts
    .map((part) => ({ part, ingredient: benchById[part.id] }))
    .filter((item) => item.ingredient?.boilC !== undefined);
  const waterPresent = inputParts.some((part) => WATERY.includes(part.id) && part.pct > 0);
  const waterBp = waterBoilingPointC(conditions.pressureKPa);
  const waterBoiling = waterPresent && conditions.tempC >= waterBp;
  const solventBoiling = solventParts.some(({ part, ingredient }) =>
    ingredient?.id !== "water" &&
    ingredient?.boilC !== undefined &&
    conditions.tempC >= solventBoilingPointC(ingredient.boilC, conditions.pressureKPa) &&
    part.pct > 0,
  );
  const boiling = waterBoiling || solventBoiling;
  const degassed =
    conditions.atmosphere === "vacuum" &&
    conditions.mixMinutes <= 10 &&
    !boiling;
  const evaporationFast = solventBoiling && !waterBoiling;

  const warnings: Warning[] = [];
  /** Warnings that are true of the mix whatever happens to it: they stay when all the others are taken back (a frozen mix). */
  const always: Warning[] = [];
  const warnAlways = (warning: Warning) => {
    warnings.push(warning);
    always.push(warning);
  };
  const missing = missingFrom(experiment).length > 0;
  if (missing) warnAlways({ level: "bad", text: tr(locale, "bench.model.warning.missing") });
  // Nanopaper and graphene-oxide paper hold together without a polymer.
  const sheetMass = conditions.forming === "cast-film" && structureMass === 0 ? SHEET_FORMERS.reduce((sum, id) => sum + partAmount(partsExperiment, id), 0) : 0;
  if (!sheetMass && !inputParts.some((part) => ["protein", "polymer"].includes(benchById[part.id]?.category ?? ""))) {
    warnings.push({ level: "bad", text: tr(locale, "bench.model.warning.noStructure") });
  }
  const liquidPct = inputParts.reduce((sum, part) => sum + (evaporates(part.id) || WATERY.includes(part.id) ? part.pct : 0), 0);
  const namesOf = (ids: string[]) => ids.map((id) => localizeBenchIngredient(benchById[id], locale).name).join(", ");
  if (missingSolvent) {
    // Where the right liquid is there and only too little of it, or the mix is too sour, the line below says that instead.
    // Collagen in water that is not sour has its own line below.
    const noneFor = undissolved.filter(({ id, why }) => why === "noLiquid" || (why === "notSour" && id !== "collagen")).map(({ id }) => id);
    if (noneFor.length) warnings.push({ level: "warn", text: liquidPct > 0 ? tr(locale, "bench.model.warning.notDissolved", { ingredient: namesOf(noneFor) }) : tr(locale, "bench.model.warning.dryPowder") });
  } else if (missingMass > 0) {
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.powderInside", { ingredient: namesOf(undissolved.map(({ id }) => id)) }) });
  }
  const dopeShare = (id: string) => (100 * partAmount(partsExperiment, id)) / (partAmount(partsExperiment, id) + matchingSolventPct(partsExperiment, id, ph));
  const thick = undissolved.filter((one) => one.why === "tooThick").map((one) => one.id);
  const thickTogether = thick.filter((id) => dopeShare(id) <= DOPE_RANGE[id].ceiling);
  for (const { id, why } of undissolved) {
    const vars = { ingredient: namesOf([id]), liquids: namesOf(liquidsToName(id)), percent: SOLVENT_LEAST_PCT, forming: tr(locale, "bench.model.compare.forming.heatCure"), degrees: NYLON_MELTS_C };
    // Chitosan in a mix that is not sour has its own line further down.
    if (why === "tooLittle") warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.tooLittleLiquid", vars) });
    else if (why === "tooThick") {
      const range = DOPE_RANGE[id];
      const share = dopeShare(id);
      // One line for each that is too thick by itself, and one for those that are so only together.
      if (share > range.ceiling) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.tooThick", { ingredient: vars.ingredient, percent: fixed(Number(share.toPrecision(2)), 0, locale), low: fixed(range.usual[0], range.usual[0] < 1 ? 1 : 0, locale), high: fixed(range.usual[1], 0, locale), ceiling: fixed(range.ceiling, 0, locale) }) });
      else if (id === thickTogether[0]) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.tooThickTogether", { ingredient: namesOf(thick), percent: fixed(Math.round(dopeLoad(partsExperiment, ph) * 100), 0, locale) }) });
    } else if (why === "notSour" && id === "collagen") warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.collagenNotSour", { ph: fixed(COLLAGEN_DISSOLVES_BELOW_PH, 1, locale), degrees: COLLAGEN_TO_GELATIN_C }) });
    else if (why === "tooSour") warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.tooSour", vars) });
    else if (why === "noLiquid") warnings.push({ level: "warn", text: tr(locale, requiresSolutionSolvent(id, "heat-cure") ? "bench.model.warning.dissolvesIn" : "bench.model.warning.dissolvesOrMelts", vars) });
  }
  const solidsPct = inputParts.reduce((total, part) => {
    return total + (evaporates(part.id) ? 0 : part.id === "latex" ? part.pct * LATEX_RUBBER_SHARE : part.pct);
  }, 0);
  if (solidsPct < 5 && inputParts.length > 0 && !sheetMass) {
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.lowSolids") });
  }
  if (waterBoiling && (conditions.atmosphere === "vacuum" || conditions.pressureKPa < 20)) {
    warnings.push({ level: "bad", text: tr(locale, "bench.model.warning.waterBoils") });
  } else if (boiling) {
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.solventBoils") });
  }
  if (degassed) {
    warnings.push({ level: "good", text: tr(locale, "bench.model.warning.degassed") });
  }
  if (inputParts.some((part) => ["protein", "enzyme"].includes(benchById[part.id].category)) && conditions.mixRpm > 2000) {
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.highShear") });
  }
  if (conditions.mixMinutes < 1 && inputParts.length > 3) {
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.incompleteMix") });
  }
  const hotProteins = conditions.tempC > 80 ? inputParts.filter((part) => benchById[part.id].category === "protein" && !HEAT_SETS.includes(part.id)) : [];
  if (hotProteins.length) {
    // C12-11: gelatin in hot water is how gelatin is made and cooked: it gets weaker, it does not char.
    const onlyCooked = conditions.tempC <= 100 && waterPct >= 1 && hotProteins.every(({ id }) => id === "gelatin" || id === "collagen");
    warnings.push(onlyCooked ? { level: "warn", text: tr(locale, "bench.model.warning.hotGelatin") } : { level: "bad", text: tr(locale, "bench.model.warning.highHeat") });
  } else if (inputParts.some((part) => benchById[part.id].category === "polymer" && conditions.tempC > (part.id === "nylon66" ? 300 : 200))) {
    warnings.push({ level: "bad", text: tr(locale, "bench.model.warning.polymerHeat") });
  }
  if (inputParts.some((part) => part.id === "chitosan") && ph > 6.5) {
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.chitosanPH") });
  }
  if (
    conditions.forming === "beaker" &&
    inputParts.some((part) => part.id === "chitosan") &&
    inputParts.some((part) => part.id === "alginate") &&
    ph <= 6.5
  ) {
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.chitosanAlginate") });
  }
  const alginateIndex = inputParts.findIndex((part) => part.id === "alginate");
  const calciumIndex = inputParts.findIndex((part) => ["cacl2", "caco3"].includes(part.id));
  const calciumInMix = calciumIndex >= 0 && alginateIndex >= 0;
  const alginateSets = evaluated.some((event) => event.reaction.id === "alginate-calcium" && event.activity >= SETS_FROM);
  // C10-15: chalk with an acid frees its calcium all through the mix, so there are no lumps: that is said instead.
  if (calciumInMix && alginateSets && setsFromInside(context)) {
    warnings.push({ level: "good", text: tr(locale, "bench.model.warning.setsFromInside") });
  } else if (
    calciumInMix &&
    alginateSets &&
    (conditions.forming === "beaker" || calciumIndex < alginateIndex)
  ) {
    warnings.push({
      level: "warn",
      text: tr(locale, "bench.model.warning.contactGel"),
    });
  }
  // Enough sulfur, but not hot for long enough for the first links to hold: said with the numbers of this run.
  if (forcedCure === undefined && present.has("sulfur") && present.has("latex") && sulfurShare(context) > 0 && cureTimeDone(context) <= CURE_HOLDS_FROM) {
    warnings.push({
      level: "warn",
      text: tr(locale, present.has("zno") ? "bench.model.warning.cureNotYetZinc" : "bench.model.warning.cureNotYet", {
        given: fmtTime(Math.max(0, conditions.cureMinutes) * 60, locale),
        temperature: fixed(conditions.tempC, 0, locale),
        percent: Math.round(cureTimeDone(context) * 100),
        time: fmtTime(cureSeconds(context), locale),
      }),
    });
  }
  if (
    evaluated.some((event) => event.reaction.id === "alginate-fe-zn" && event.activity > 0) &&
    present.has("fecl3")
  ) {
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.ironColor") });
  }
  const hydrides = hydrideGases(context);
  for (const [id, gas] of hydrides) {
    warnings.push({ level: "bad", text: tr(locale, "bench.model.warning.hydrideGas", { name: localizeBenchIngredient(benchById[id], locale).name, gas: tr(locale, `bench.gas.${gas}`) }) });
  }
  const metals = gassingMetals(context);
  if (metals.length) {
    warnings.push({ level: "bad", text: metals.includes("iron-powder") ? tr(locale, "bench.model.warning.ironAcid") : tr(locale, "bench.model.warning.metalGas", { ingredient: metals.map((id) => localizeBenchIngredient(benchById[id], locale).name).join(", ") }) });
  }
  // C12-1: a metal powder and a salt of copper or iron trade places. The heat of it is said with the heat of mixing.
  const swap = swappingMetals(experiment);
  if (swap.metals.length) {
    const names = (ids: readonly string[]) => ids.map((id) => localizeBenchIngredient(benchById[id], locale).name).join(", ");
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.metalSwap", { metal: names(swap.metals), salt: names(swap.salts) }) });
  }
  const sulfurPhr = vulcanizes(context) ? sulfurPerRubber(context) : 0;
  if (sulfurPhr > SULFUR_RUBBER_HOLDS) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.looseSulfur", { limit: SULFUR_RUBBER_HOLDS }) });
  else if (sulfurPhr > 10) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.tooMuchSulfur") });
  // The strength starts to fall above 5 parts (see the leathery stretch further down): the page says why from there.
  else if (sulfurPhr > 5) warnings.push({ level: "good", text: tr(locale, "bench.model.warning.sulfurAboveSoft", { phr: fixed(sulfurPhr, 1, locale) }) });
  const cure = cureShare(context);
  // What is missing is sulfur, however long it is heated: none of the links, or only part of them.
  if (present.has("latex") && shortOfSulfur(context)) warnings.push({ level: "warn", text: tr(locale, sulfurShare(context) > 0 ? "bench.model.warning.partSulfur" : "bench.model.warning.tooLittleSulfur") });
  if (evaluated.some((event) => event.reaction.id === "bicarbonate-bubbles" && event.activity > 0) && !degassed) {
    warnings.push({ level: "warn", text: tr(locale, fizzBySalt(present) ? "bench.model.warning.saltBubbles" : present.has("sodium-bicarbonate") ? "bench.model.warning.bubbles" : "bench.model.warning.chalkBubbles") });
    // C12-13: 44 g of carbon dioxide is 24.5 L at room temperature, and a closed bottle has no room for it.
    const litres = (gasFreed({ amount: (part) => partAmount(experiment, part) }).gas / 44.01) * 24.5;
    if (litres >= GAS_BURSTS_FROM_L) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.gasBottle", { litres: fixed(Number(litres.toPrecision(litres < 1 ? 1 : 2)), litres < 10 ? 1 : 0, locale) }) });
  }
  // Whether water dissolves it is known further down: where other links hold the silk, the line is put right there.
  const silkUnfolded = evaluated.some((event) => event.reaction.id === "silk-beta-sheet" && event.activity === 0);
  const silkEvent = evaluated.find((event) => event.reaction.id === "silk-beta-sheet");
  const silkInFormic = Boolean(silkEvent?.reasons.includes(tr("en", "bench.reaction.reason.silkInFormic")));
  const silkWarning: Warning = { level: "warn", text: tr(locale, silkInFormic ? "bench.model.warning.silkInFormic" : liquidShare(context) < 1 ? "bench.model.warning.silkDry" : "bench.model.warning.silk") };
  if (silkUnfolded) warnings.push(silkWarning);
  if (evaluated.some((event) => event.reaction.id === "cyanoacrylate" && event.activity > 0 && waterPct >= 1)) {
    warnAlways({ level: "bad", text: tr(locale, "bench.model.warning.cyanoacrylate") });
  }
  const foams = present.has("pu") && waterPct >= 1;
  if (foams) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.foams") });
  if (evaluated.some((event) => event.reaction.id === "sodium-water" && event.activity > 0)) {
    warnings.push({ level: "bad", text: tr(locale, "bench.model.warning.sodium") });
  }
  const named = (id: string) => localizeBenchIngredient(benchById[id], locale).name;
  for (const { why, a, b } of clashes(experiment)) warnings.push({ level: "bad", text: tr(locale, `bench.model.warning.violent.${why}`, { a: named(a), b: named(b) }) });
  const rays = inputParts.filter(({ id }) => isRadioactive(id));
  if (rays.length) warnAlways({ level: "bad", text: tr(locale, "bench.model.warning.radioactive", { ingredient: rays.map(({ id }) => named(id)).join(", ") }) });
  // Borax: one sentence for the Bench and the Lab, with this mix's own figure. See BORON_TOY_LIMIT_MG_KG.
  const borax = partAmount(partsExperiment, "borax");
  if (borax > 0) {
    const boron = Number((borax * 10_000 * BORON_IN_BORAX).toPrecision(2));
    warnings.push({ level: "warn", text: tr(locale, boron > BORON_TOY_LIMIT_MG_KG ? "bench.model.warning.boraxOverToy" : "bench.model.warning.boraxWithinToy", { boron: fixed(boron, 0, locale), limit: BORON_TOY_LIMIT_MG_KG }) });
  }
  const peroxide = partAmount(partsExperiment, "hydrogen-peroxide");
  if (peroxide >= PEROXIDE_OXIDISER_FROM_PCT) warnAlways({ level: "bad", text: tr(locale, "bench.model.warning.strongPeroxide", { percent: fixed(peroxide, 0, locale) }) });
  // Mercury opens the skin of aluminium, and then the whole piece turns to powder.
  if (present.has("element-al") && present.has("element-hg")) warnAlways({ level: "bad", text: tr(locale, "bench.model.warning.amalgam") });

  let tensileBase = 0;
  let elongationBase = 0;
  let structuralWeight = 0;
  const contributingParts = inputParts.filter((part) => {
    const ingredient = benchById[part.id];
    return (
      ["protein", "polymer"].includes(ingredient.category) &&
      ingredient.tensileMPa !== undefined &&
      (!requiresSolutionSolvent(part.id, conditions.forming, conditions.tempC) ||
        matchingSolventPct(partsExperiment, part.id, ph) >= 30)
    );
  });
  const contributingIds = new Set(contributingParts.map((part) => part.id));
  const activeEventIds = new Set(evaluated.filter((event) => event.activity > 0).map((event) => event.reaction.id));
  const networkFormerMass = contributingParts.reduce((total, part) => total + part.pct, 0);
  // Whichever way it sets first is when it first holds its shape.
  // It is the time the piece needs, whether or not it was given it. What the result calls the set time is worked out
  // from it further down, once the product is known.
  // A protease takes its time too, but what it does is the opposite of setting.
  let setSeconds = evaluated.reduce((least, event) => (event.setSeconds > 0 && event.full >= SETS_FROM && event.reaction.id !== "protease-digestion" ? Math.min(least, event.setSeconds) : least), Infinity);
  if (setSeconds === Infinity) setSeconds = 0;
  // What the reactions alone need, before drying is reckoned in.
  const reactionSeconds = setSeconds;
  const drySeconds = drySecondsOf(partsExperiment);
  const strandDry = strandDried(partsExperiment);
  // A glue that cures in the air is not set when its liquid has gone: it is set when it has cured.
  // C10-11: nor is rubber that sulfur is linking: a layer or thread of it is dry in minutes and done when the cure is
  // (it said "45 min" and "5 s" beside "not finished").
  const curesInAir = evaluated.some((event) => (["pu-moisture-cure", "cyanoacrylate"].includes(event.reaction.id) || (event.reaction.id === "latex-cure" && vulcanizes(context))) && event.full >= SETS_FROM);
  if (setSeconds === 0 && conditions.forming === "heat-cure") setSeconds = Math.max(1, conditions.cureMinutes * 60);
  else if (setSeconds === 0) setSeconds = drySeconds;
  // A layer holds its shape when it has gelled or dried, whichever is first. One that cures in the air holds only
  // when it has cured: dried and uncured it is still the liquid glue or the raw rubber. (Further down a layer is
  // done when it is both dry and cured.)
  else if (conditions.forming === "cast-film" && drySeconds > 0 && !curesInAir) setSeconds = Math.min(setSeconds, drySeconds);
  // A strand that gels slowly is dry to the touch long before: whichever comes first is when it has set.
  else if (drySeconds > 0 && conditions.forming === "extrude-air" && !curesInAir) setSeconds = Math.min(setSeconds, drySeconds);
  const proteinShare = networkFormerMass > 0 ? contributingParts.reduce((sum, part) => sum + (benchById[part.id].category === "protein" ? part.pct : 0), 0) / networkFormerMass : 0;
  const digested = (proteaseEvent?.activity ?? 0) >= 0.6 && proteinShare > 0.5;
  const product = resultProduct(
    partsExperiment,
    context,
    evaluated,
    setSeconds,
    evaporationFast,
    missingSolvent,
    digested,
  );
  // Clumps are made by what clots them, not by drying. A strand of latex with acid in it is dry to the touch in a
  // minute, but it is a clot, and the clot takes the ten minutes of its rule: one answer, however it was formed.
  if (product === "clumps" && reactionSeconds > 0) setSeconds = reactionSeconds;
  // A glue pushed out as a strand has lost its liquid by then as well.
  const dry = DRY_PRODUCTS.includes(product) || (strandDry && product === "adhesive");
  // A cast layer or a strand that would be a piece once dry, and was not given the time for it.
  const holdsWhenDry = structureMass > 0 || sheetMass > 0;
  const stillWet = drySeconds > given && holdsWhenDry && ["solution", "gel", "slime", "adhesive"].includes(product) && !uncuredGlue(partsExperiment, context, new Set(evaluated.filter((event) => event.full >= SETS_FROM).map((event) => event.reaction.id)));
  // What an enzyme has cut back into a liquid has not set, whatever set it before.
  if (product === "nothing" || (product === "solution" && !stillWet && (digested || ["heat-cure", "cast-film"].includes(conditions.forming)))) setSeconds = 0;
  // Grains that nothing dissolved or melted set into nothing: the oven's hour is not their set time.
  if (product === "clumps" && missingSolvent && reactionSeconds <= 0) setSeconds = 0;
  const proteaseStrengthFactor = proteaseEvent?.activity
    ? 1 - 0.85 * proteaseEvent.activity
    : 1;
  // C10-1: each chain former is reckoned as what it would be on its own in this piece, with the links that its own
  // chains can take (linkChains) and no others. The blend is then the weight average of those. Before, the links of
  // one polymer raised the whole blend and one bound for the strongest part hid the rest: a silk thread kept its
  // strength when four fifths of it were swapped for PVA, and gained stretch and toughness for nothing.
  const strands: { id: string; pct: number; tensile: number; stretch: number; bound: number; rubber: boolean }[] = [];
  const silkFolded = evaluated.some((event) => event.reaction.id === "silk-beta-sheet" && event.activity >= SETS_FROM);
  const inBath = new Map(bathVerdicts(partsExperiment, ph, silkFolded).map(({ id, verdict }) => [id, verdict]));
  const reportedBy: Record<string, string> = { base: "chitosan-solubility", curd: "acid-curd" };
  /** Chain formers that this bath has set by a route with no measured thread to go by: their strength is an estimate. */
  const lessKnown: { id: string; known: 0 | 1 }[] = [];
  // Borate links let go and close again only while water is in it. Dried, they are links like any other: it stretches less, and it is not sticky.
  const boraxSlime = !dry && evaluated.some((event) => event.reaction.id === "borax-pva" && event.activity > 0);
  for (const part of inputParts) {
    const ingredient = benchById[part.id];
    if (!contributingIds.has(part.id)) continue;
    const baseTensile = ingredient.tensileMPa ?? 0;
    const thread = NATURAL_THREADS[ingredient.id]?.[product === "fiber" ? "fiber" : "film"] ?? 1;
    let componentFactor = 1;
    if (ingredient.id === "chitosan" && ph > 6.5) componentFactor *= 0.2;
    if (ingredient.category === "protein" && conditions.tempC > 80 && !HEAT_SETS.includes(ingredient.id)) componentFactor *= 0.3;
    if (ingredient.category === "protein") componentFactor *= proteaseStrengthFactor;
    componentFactor *= thread;
    // Rubber that was never vulcanized is soft and tears early.
    if (ingredient.id === "latex" && !vulcanizes(context)) componentFactor *= 0.2;
    // A glue is as strong as the library says once it has cured: part of the way there, it has part of that.
    if (ingredient.id === "pu") componentFactor *= cureProgress("pu-moisture-cure");
    if (ingredient.id === "cyanoacrylate") componentFactor *= cureProgress("cyanoacrylate");
    // C10-2: a thread set in a bath by a route that is not a standard one is shown weaker: see BATH_KNOWN_FACTOR.
    const verdict = inBath.get(part.id);
    let route = 1;
    if (product === "fiber" && verdict?.sets && verdict.known < 2 && evaluated.some((event) => event.reaction.id === (reportedBy[verdict.how] ?? "bath-coagulation") && event.activity >= SETS_FROM)) {
      route = BATH_KNOWN_FACTOR[verdict.known];
      lessKnown.push({ id: part.id, known: verdict.known as 0 | 1 });
    }
    const rubber = ingredient.tags.includes("elastomer");
    let links = 0;
    let stronger = 1;
    let longer = 1;
    for (const event of evaluated) {
      const { reaction } = event;
      const chains = linkChains(reaction.id, context);
      if (chains && !chains.includes(part.id)) continue;
      // Each chain has the share of the link it can take: see linkShareOf.
      const activity = Math.min(1, event.activity * linkShareOf(reaction.id, part.id, context));
      // Silk that has not folded is weak, whatever else is in the piece.
      if (reaction.id === "silk-beta-sheet") stronger *= 0.3 + 0.7 * activity;
      if (activity <= 0) continue;
      // The strength the library gives polyurethane is that of the cured rubber. Curing brings it there, not above it.
      if (reaction.id !== "pu-moisture-cure") links += (reaction.networkFor?.(context) ?? reaction.network) * activity;
      const { tensileMultiplier, elongationMultiplier } = reaction.effects;
      // Bubbles weaken the whole piece: they are counted once, further down.
      if (tensileMultiplier !== undefined && reaction.id !== "bicarbonate-bubbles") stronger *= 1 + (tensileMultiplier - 1) * activity;
      if (elongationMultiplier !== undefined && !(dry && reaction.id === "borax-pva")) longer *= 1 + (elongationMultiplier - 1) * activity;
      if (reaction.id === "latex-cure" && vulcanizes(context)) stronger *= 1 + (2.5 - 1) * activity;
    }
    // Links make a chain somewhat stronger than it is alone, not many times.
    const bound = baseTensile * thread * 1.25 * route;
    const baseStretch = product === "gel" ? GEL_STRETCH[ingredient.id] ?? 60 : (ingredient.elongationPct ?? 0) * (NATURAL_THREADS[ingredient.id]?.stretch ?? 1);
    strands.push({
      id: part.id,
      pct: part.pct,
      tensile: Math.min(baseTensile * componentFactor * route * (1 + links) * stronger, bound),
      // Links cost stretch, except in rubber and in a wet borate slime, whose links let go and close again.
      stretch: baseStretch * (ingredient.category === "protein" ? proteaseStrengthFactor : 1) * (rubber || boraxSlime ? 1 : Math.max(0, 1 - 0.4 * links)) * longer,
      bound,
      rubber,
    });
    structuralWeight += part.pct;
  }
  // A blend is one material only where its chains mix: see mixesWith. What does not mix lies in the piece as bits of
  // its own, and each such material is reckoned by itself.
  const phases: (typeof strands)[] = [];
  for (const strand of strands) {
    const joined = phases.filter((phase) => phase.some((other) => mixesWith(strand.id, other.id)));
    const merged = [strand, ...joined.flat()];
    for (const phase of joined) phases.splice(phases.indexOf(phase), 1);
    phases.push(merged);
  }
  const reckoned = phases.map((phase) => {
    const mass = phase.reduce((sum, strand) => sum + strand.pct, 0);
    const load = phase.reduce((sum, strand) => sum + strand.pct * strand.tensile, 0);
    // A piece breaks when what carries the load breaks. So the stretch of a blend is that of its parts by the load
    // each carries, not by its weight: the work to break it is then the average of the work to break its parts, and a
    // little rubber in a stiff thread cannot make it tougher than both. In a gel the water carries nothing and the
    // chains share alike.
    const stretch = product === "gel" || load <= 0
      ? phase.reduce((sum, strand) => sum + strand.pct * strand.stretch, 0) / Math.max(mass, 1e-9)
      : phase.reduce((sum, strand) => sum + strand.pct * strand.tensile * strand.stretch, 0) / load;
    const left = weakSpotFactor(1 - mass / Math.max(structuralWeight, 1e-9));
    // The work to break it is the sum of the work to break its parts. The share of that work that rubber does says how
    // rubber-like the pull curve is (C10-4: this is smooth in the amounts, where there was a step at 200 % stretch).
    const work = phase.reduce((sum, strand) => sum + strand.pct * strand.tensile * strand.stretch, 0);
    const rubberShare = work > 0 ? phase.reduce((sum, strand) => sum + (strand.rubber ? strand.pct * strand.tensile * strand.stretch : 0), 0) / work : phase.reduce((sum, strand) => sum + (strand.rubber ? strand.pct : 0), 0) / Math.max(mass, 1e-9);
    const bound = phase.reduce((sum, strand) => sum + strand.pct * strand.bound, 0) / Math.max(mass, 1e-9);
    return { phase, mass, tensile: load / Math.max(mass, 1e-9), stretch, left, rubberShare, bound };
  });
  // The material that carries the load is the one with most strength left once the others are counted as weak spots in it.
  const carrier = reckoned.reduce<(typeof reckoned)[number] | undefined>((best, next) => (!best || next.tensile * next.left > best.tensile * best.left ? next : best), undefined);
  const apart = carrier ? reckoned.filter((entry) => entry !== carrier) : [];
  if (carrier) {
    tensileBase = carrier.tensile * carrier.left;
    // Weak spots make it break earlier on the same pull curve: never later.
    elongationBase = carrier.stretch * carrier.left;
  }
  // Once a film or a thread is dry, nobody can tell how thin the solution was.
  const solidsFraction = dry ? 1 : clamp(solidsPct / 100, 0, 1);
  const consumedSolids = new Map<string, number>();
  const consumedByRule: Record<string, string[]> = {
    "alginate-calcium": ["cacl2", "caco3"],
    "alginate-fe-zn": ["fecl3", "zncl2", "cuso4"],
    "borax-pva": ["borax"],
    "catechol-iron": ["fecl3"],
    "chitosan-solubility": ["sodium-citrate"],
    "silk-beta-sheet": ["kcl"],
    "latex-cure": ["sulfur", "zno", "cacl2", "caco3"],
    "bicarbonate-bubbles": ["sodium-bicarbonate"],
  };
  // Only what the chains can hold counts as used: see HOLDS_AT_MOST. The amounts are in parts of the mix.
  const chainsOfRule: Record<string, string[]> = { "alginate-calcium": ["alginate"], "alginate-fe-zn": ["alginate"], "borax-pva": ["pva"], "latex-cure": ["latex"] };
  for (const event of evaluated) {
    if (event.activity <= 0) continue;
    const chains = chainsOfRule[event.reaction.id]?.reduce((sum, id) => sum + partAmount(partsExperiment, id), 0) ?? networkFormerMass;
    for (const id of consumedByRule[event.reaction.id] ?? []) {
      // C11-6: baking soda is used up by the acid it meets, not by chains.
      const held = event.reaction.id === "bicarbonate-bubbles"
        ? gasFreed({ amount: (part) => partAmount(partsExperiment, part) }).soda
        : Math.min(partAmount(partsExperiment, id), (HOLDS_AT_MOST[id] ?? HOLDS_OTHERWISE) * chains) * event.activity;
      consumedSolids.set(id, Math.max(consumedSolids.get(id) ?? 0, held));
    }
  }
  // A softener counts here too: it carries no load, and softens what does (its own law, further down). Together
  // that is close to measured PVA films with glycerol (about a quarter of the strength gone at 10 % and half at
  // 20 %, from memory). Before C10-1 the bound for the strongest part hid this share in a linked thread.
  const looseIds = [...new Set(inputParts.map((part) => part.id))].filter((id) => !evaporates(id) && !contributingIds.has(id));
  const nonNetworkSolids = looseIds.reduce((total, id) => total + Math.max(0, partAmount(partsExperiment, id) - (consumedSolids.get(id) ?? 0)), 0);
  // What is not chains carries nothing: a pinch of polymer in a pot of salt is a salt crust, however well it is linked.
  const networkMassFraction = clamp(networkFormerMass / Math.max(networkFormerMass + nonNetworkSolids, 0.01), 0, 1);
  // A linker that found nothing to link, where it is a good part of the piece: said by name.
  const looseLinker = [...consumedSolids.keys()]
    .map((id) => ({ id, loose: partAmount(partsExperiment, id) - (consumedSolids.get(id) ?? 0) }))
    .filter(({ id, loose }) => id !== "sulfur" && networkFormerMass > 0 && loose > 0.1 * (networkFormerMass + nonNetworkSolids))
    .sort((a, b) => b.loose - a.loose)[0];
  let tensile = tensileBase * solidsFraction * networkMassFraction;
  // In a wet gel or slime the salt is dissolved, not grains: the line is for the dry piece.
  if (looseLinker && dry && !isNotSolid(product)) {
    warnings.push({ level: "warn", text: tr(locale, looseLinker.id === "sodium-bicarbonate" ? "bench.model.warning.looseSoda" : "bench.model.warning.looseLinker", { ingredient: named(looseLinker.id), held: fixed(consumedSolids.get(looseLinker.id) ?? 0, 2, locale), amount: fixed(partAmount(partsExperiment, looseLinker.id), 2, locale), percent: Math.round((1 - networkMassFraction) * 100) }) });
  }
  if (carrier && apart.length && carrier.left < 0.995 && !isNotSolid(product)) {
    const names = (group: typeof reckoned) => group.flatMap((entry) => entry.phase.map((strand) => named(strand.id))).join(", ");
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.doesNotMix", { carrier: names([carrier]), other: names(apart), percent: Math.round(carrier.left * 100) }) });
  }
  // How rubber-like the piece is: the share of the work to break it that rubber does, in what carries the load.
  const rubberShare = carrier ? carrier.rubberShare : 0;
  let elongation = elongationBase * (product === "gel" || product === "slime" ? 1 : solidsFraction);
  // What has dried no longer holds the liquid that thinned it: its stickiness is that of what is left, as its strength is.
  const left = dry ? inputParts.filter((part) => !evaporates(part.id)) : inputParts;
  let tack = left.reduce((total, part) => total + part.pct * benchById[part.id].tack, 0) / Math.max(left.reduce((total, part) => total + part.pct, 0), 0.01);

  for (const event of evaluated) {
    const { reaction, activity } = event;
    if (activity > 0) {
      const effects = reaction.effects;
      // What a link does to strength and stretch is reckoned chain by chain, above. Bubbles weaken the whole piece.
      if (reaction.id === "bicarbonate-bubbles" && effects.tensileMultiplier !== undefined && !degassed) tensile *= 1 + (effects.tensileMultiplier - 1) * activity;
      const ofWetSlime = dry && reaction.id === "borax-pva";
      if (effects.tackDelta !== undefined && !ofWetSlime) tack += effects.tackDelta * activity;
    }
  }
  // Cured rubber is dry to the touch.
  if (vulcanizes(context) && evaluated.some((event) => event.reaction.id === "latex-cure" && event.activity >= SETS_FROM)) tack *= 0.1;
  const solidsDenominator = Math.max(solidsPct, 1);
  const plasticizerFraction = inputParts
    .filter((part) => SOFTENERS.includes(part.id))
    .reduce((total, part) => total + part.pct, 0) / solidsDenominator;
  if (plasticizerFraction > 0) {
    tensile *= Math.max(0.15, 1 - 1.8 * plasticizerFraction);
    elongation *= 1 + 4 * plasticizerFraction;
  }

  if (product === "film" && sheetMass > 0) {
    // Measured on papers of the pure sheets: nanopaper about 100 to 200 MPa and 5 %, graphene-oxide paper about 80 MPa and under 1 %.
    const share = clamp(sheetMass / solidsDenominator, 0, 1);
    const cnf = partAmount(partsExperiment, "cnf") / sheetMass;
    tensile = (cnf * 150 + (1 - cnf) * 80) * share ** 2 * (plasticizerFraction > 0 ? Math.max(0.15, 1 - 1.8 * plasticizerFraction) : 1);
    elongation = (cnf * 5 + (1 - cnf) * 0.6) * (1 + 4 * plasticizerFraction);
  }
  // C10-6: what a filler adds comes from measured films (see FILLERS). Of several, the best one counts: the model
  // has no figures for two fillers in one film. Before, fillers with no strength figure of their own added nothing
  // while the line beside the result said that reinforcement had happened.
  const fillers = sheetMass > 0 || structureMass <= 0 ? [] : fillersOf(partsExperiment);
  const fillerGain = fillers.reduce((most, filler) => Math.max(most, filler.gain), 1);
  tensile *= fillerGain;
  for (const filler of fillers) {
    const { limit } = FILLERS[filler.id];
    if (filler.over) {
      tensile *= Math.max(0.5, 1 - (filler.share - limit) * 3);
      elongation *= 0.6;
      warnings.push({
        level: "warn",
        text: tr(locale, "bench.model.warning.filler", {
          ingredient: localizeBenchIngredient(benchById[filler.id], locale).name,
          limit: fixed(limit * 100, 0, locale),
        }),
      });
    } else {
      elongation *= 1 - filler.share * 2;
    }
  }
  if (conditions.mixRpm > 2000 && inputParts.some((part) => benchById[part.id].category === "protein")) {
    tensile *= 0.85;
  }
  if (conditions.mixMinutes < 1 && inputParts.length > 3) tensile *= 0.85;
  if (degassed) tensile *= 1.1;
  tensile = Math.max(0, Math.min(1500, tensile));
  elongation = Math.max(0, elongation);

  if (foams) tensile *= 0.3;
  const thinBy = product === "fiber" ? jetQuality(partsExperiment, ph, undissolved.map((one) => one.id)) : 1;
  tensile *= thinBy;
  elongation *= thinBy;
  // A piece with nothing in it that gels, cures or has to dry was that piece from the start: a gum, say. It has no set
  // time, and the result says so. (An oven makes its piece in the time it was given.)
  let nothingToSet = false;
  if (
    !["solution", "nothing", "clumps", "dangerous"].includes(product) &&
    (!Number.isFinite(setSeconds) || setSeconds <= 0)
  ) {
    if (conditions.forming === "heat-cure") setSeconds = Math.max(1, conditions.cureMinutes * 60);
    else {
      setSeconds = 0;
      nothingToSet = true;
    }
  }
  // Cured rubber is cured rubber whether it came out of the oven as a block or was cast as a sheet: one strength for both.
  const latexVulcanized =
    !isNotSolid(product) && product !== "gel" && product !== "slime" &&
    evaluated.some((event) => event.reaction.id === "latex-cure" && event.activity >= 0.5) &&
    vulcanizes(context);
  const overCure = latexVulcanized ? overCureLeft(context) : 1;
  if (!["solution", "nothing", "clumps", "dangerous"].includes(product)) {
    if (latexVulcanized) {
      tensile = Math.min(tensile, 30);
      // Between soft rubber and ebonite lies a leathery stretch that is weak at both ends.
      // Rubber takes up no more sulfur than SULFUR_RUBBER_HOLDS: what is beyond it is loose powder, counted with the fillers above.
      const heldPhr = Math.min(sulfurPhr, SULFUR_RUBBER_HOLDS);
      if (heldPhr > 5) {
        tensile *= heldPhr < 15 ? 1 - 0.06 * (heldPhr - 5) : Math.min(1.7, 0.4 + (1.3 * (heldPhr - 15)) / 15);
        elongation *= clamp(1 - (heldPhr - 5) / 25, 0.008, 1);
      }
      // The cap above is that of the rubber itself: what is not rubber in the piece carries nothing.
      tensile = Math.min(tensile, 30 * (heldPhr > 15 ? 1.7 : 1) * networkMassFraction);
      if (overCure < 1) {
        tensile *= overCure;
        elongation *= overCure;
        warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.overCured", { times: fixed(Math.max(0, conditions.cureMinutes) * 60 / cureSeconds(context), 0, locale), percent: Math.round((1 - overCure) * 100) }) });
      }
    } else if (networkFormerMass > 0) {
      // Links make a piece somewhat stronger than its chains alone, not many times: the bound is that of what carries the load.
      // The bound is the weight average of the bounds of the chains that carry the load (C10-1): stirring and
      // degassing do not lift a piece above it. A softener's cost comes off it too (C9-1), and what a filler adds goes on top.
      const softened = plasticizerFraction > 0 ? Math.max(0.15, 1 - 1.8 * plasticizerFraction) : 1;
      tensile = Math.min(tensile, (carrier?.bound ?? 0) * (carrier?.left ?? 1) * softened * fillerGain, 1500);
    }
    if (product === "gel" || product === "slime") {
      const covalentIds = new Set([
        "transglutaminase",
        "phenol-oxidase",
        "hrp-crosslinking",
        "genipin-amine",
        "glutaraldehyde-amine",
        "latex-cure",
      ]);
      const covalent = evaluated.reduce((sum, event) => sum + (covalentIds.has(event.reaction.id) ? event.activity : 0), 0);
      // A gel is mostly water. Twice as much polymer in it makes it about four times as strong.
      const chains = (networkFormerMass / 100) ** 2;
      const stiff = contributingParts.reduce((sum, part) => sum + part.pct * (GEL_STRENGTH[part.id] ?? 4), 0) / Math.max(networkFormerMass, 0.01);
      // C10-13: a slime is as stiff as it has borate links: fewer than the full net make it weaker, more make it
      // stiffer, shorter and less sticky (see slimeLinkExcess). Before, it was the same slime from a pinch of borax to a spoonful.
      const borate = product === "slime" ? evaluated.find((event) => event.reaction.id === "borax-pva")?.activity ?? 1 : 1;
      const excess = product === "slime" ? slimeLinkExcess(context) : 1;
      const wetStrength = product === "slime" ? 0.4 * chains * borate * excess : (stiff + 8 * Math.min(1, covalent)) * chains;
      if (product === "slime") {
        elongation /= Math.sqrt(excess);
        tack /= Math.sqrt(excess);
      }
      // What an enzyme has cut is weaker than the same gel without it.
      tensile = Math.min(tensile, wetStrength * (1 - proteinShare * (1 - proteaseStrengthFactor)));
    }
  } else {
    tensile = Math.min(tensile, 0.5);
    if (proteaseEvent?.activity) tensile *= proteaseStrengthFactor;
    elongation = 0;
  }
  if (product === "dangerous") {
    warnings.push({ level: "bad", text: tr(locale, "bench.model.warning.dangerous") });
  }
  // Too few chains for what was tried: said with the least amount and why.
  const thinInWater = forcedCure === undefined && !frozen && !present.has("latex") && !present.has("pu") && structureMass > 0 && waterPct >= 50;
  // C9-15: an own polymer makes a film from a liquid and a solid in the oven, but nothing with no liquid and no
  // heat. The model cannot know why (powder, gum or melt), so it says that this is where the difference comes from.
  const ownDry = isNotSolid(product) && product !== "dangerous" && liquidPct < SOLVENT_LEAST_PCT && conditions.forming !== "heat-cure"
    ? inputParts.filter((part) => part.id.startsWith(CUSTOM_PREFIX) && ["protein", "polymer"].includes(benchById[part.id]?.category ?? "") && benchById[part.id]?.viscosityPas === undefined && part.pct >= 10)
    : [];
  if (ownDry.length) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.ownNoLiquid", { ingredient: namesOf(ownDry.map((part) => part.id)) }) });
  if (thinInWater && product === "solution" && structureMass < THINNEST_GEL_PCT) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.tooThinToGel", { least: fixed(THINNEST_GEL_PCT, 1, locale) }) });
  else if (thinInWater && conditions.forming.startsWith("extrude") && product !== "fiber" && structureMass < THREAD_LEAST) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.tooThinToSpin", { least: THREAD_LEAST }) });
  else if (thinInWater && product !== "fiber") {
    const short = tooLittleForBath(partsExperiment, context, new Set(evaluated.filter((event) => event.activity >= SETS_FROM).map((event) => event.reaction.id)));
    if (short) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.tooLittleForBath", { name: namesOf([short]), least: THREAD_LEAST }) });
  }
  // The oven dries and sets a piece from ten minutes on (the model's own round figure): before that the step has its reason said.
  if (forcedCure === undefined && product === "solution" && conditions.forming === "heat-cure" && conditions.tempC >= 50 && conditions.cureMinutes < 10 && structureMass > 0 && !frozen) {
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.ovenShort", { given: givenText }) });
  }
  // What is still going on when the time is up, in plain words: the numbers are for the piece as it is then.
  const unfinished = evaluated.filter((event) => event.progress < 1 && event.full > 0 && event.reaction.id !== "protease-digestion").sort((a, b) => b.setSeconds - a.setSeconds)[0];
  // An enzyme that cuts chains is on its way too, and what it does is the opposite of linking.
  const cutting = evaluated.find((event) => event.reaction.id === "protease-digestion" && event.progress < 1 && event.full > 0);
  if (cutting && product !== "dangerous") {
    warnings.push({
      level: "warn",
      text: tr(locale, cutting.progress > 0 ? "bench.model.warning.notDigested" : "bench.model.warning.digestNotStarted", {
        given: clockText.get(cutting.reaction.id) ?? givenText,
        percent: Math.max(cutting.progress > 0 ? 1 : 0, Math.round(cutting.progress * 100)),
        time: fmtTime(cutting.setSeconds, locale),
      }),
    });
  }
  if (unfinished && product !== "dangerous") {
    warnings.push({
      level: "warn",
      // Where no piece was made there are no numbers of a piece to speak of: the same words without that sentence.
      text: tr(locale, `bench.model.warning.${unfinished.progress > 0 ? "notFinished" : "notStarted"}${product === "nothing" ? "NoPiece" : ""}`, {
        reaction: reactionName(unfinished.reaction.id, context, locale),
        given: clockText.get(unfinished.reaction.id) ?? givenText,
        percent: shownShare(unfinished.progress),
        time: fmtTime(unfinished.setSeconds, locale),
      }),
    });
  }
  if (stillWet) warnings.push({ level: "warn", text: tr(locale, conditions.forming === "cast-film" ? "bench.model.warning.filmStillWet" : "bench.model.warning.strandStillWet", { given: givenText, time: fmtTime(drySeconds, locale) }) });
  if (tensile <= 0 && inputParts.length > 0) {
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.noNetwork") });
  }
  // The set time is when the piece is what this way of making it gives: one made by drying is done when it is dry,
  // also where a reaction made it hold its shape long before. One page must not give two times for "done", so the
  // earlier one goes by its own name.
  // Drying makes the piece where its numbers are those of the dried piece, or where it is still wet on the way there.
  const madeByDrying = drySeconds > 0 && (dry || stillWet);
  const holdsSeconds = setSeconds;
  if (madeByDrying) setSeconds = Math.max(setSeconds, drySeconds);
  // Told apart only where the page would show two different times: 1.9 h and 2.0 h, not twice "2.0 h".
  const holdsFirst = holdsSeconds > 0 && holdsSeconds < setSeconds && fmtTime(holdsSeconds, "en") !== fmtTime(setSeconds, "en");
  // A solid in a layer or strand that was not given the time to dry: its numbers are those of the dried piece, so say when that is.
  if (dry && !stillWet && drySeconds > given) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.notDryYet", { given: givenText, time: fmtTime(drySeconds, locale) }) });
  if (holdsFirst) warnings.push({ level: "good", text: tr(locale, "bench.model.warning.twoTimes", { first: fmtTime(holdsSeconds, locale), dry: fmtTime(setSeconds, locale) }) });

  if (nothingToSet) warnings.push({ level: "good", text: tr(locale, "bench.model.warning.nothingToSet") });

  const { notModelled: unknownPairs, count } = notModelledInteractions(partsExperiment, evaluated, locale);
  // Where the mix is outside what the model knows, say so and trust the answer less, rather than give a sure wrong one.
  const outside: string[] = [];
  // A frozen mix is not a piece: it is the mix, kept. Only what is true of the mix itself stays beside that.
  const frozenMix = frozen && product !== "dangerous";
  if (frozenMix) {
    warnings.splice(0, warnings.length, { level: "bad", text: tr(locale, "bench.model.warning.frozen", { temperature: fixed(conditions.tempC, 0, locale) }) }, ...always);
    outside.push(tr(locale, "bench.model.outside.frozen"));
  }
  const genipinEvent = evaluated.find((event) => event.reaction.id === "genipin-amine" && event.full > 0);
  // The fit was made from 25 to 55 °C; the day at room temperature it starts from was measured at 23 °C.
  if (genipinEvent && !frozen && (conditions.tempC < GENIPIN_MEASURED_C[0] - 5 || conditions.tempC > GENIPIN_MEASURED_C[1])) {
    outside.push(tr(locale, "bench.model.outside.genipin", { low: GENIPIN_MEASURED_C[0], high: GENIPIN_MEASURED_C[1], temperature: fixed(conditions.tempC, 0, locale) }));
  }
  const waterInIt = inputParts.some((part) => (WATERY.includes(part.id) || part.id === "latex") && part.pct > 0);
  if (!frozenMix && waterInIt && ["extrude-air", "cast-film"].includes(conditions.forming) && saturatedAir(conditions)) {
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.saturatedAir") });
  }
  // Polyurethane cured hot: say what the heat does instead of a time alone (see PU_BUBBLES_FROM_C).
  const puHot = !frozenMix && conditions.tempC > PU_BUBBLES_FROM_C && evaluated.some((event) => event.reaction.id === "pu-moisture-cure" && event.full >= SETS_FROM);
  const puLetsGo = puHot && conditions.tempC >= PU_LINKS_LET_GO_C;
  if (puHot) {
    warnings.push(puLetsGo
      ? { level: "bad", text: tr(locale, "bench.model.warning.puLetsGo") }
      : { level: "warn", text: tr(locale, "bench.model.warning.puBubbles") });
    outside.push(tr(locale, "bench.model.outside.puHot"));
  }
  // Pushed into a bath, a mix that sets by itself in a pot (gelatin on cooling, a crosslinker, an enzyme) is taken as a
  // liquid: the model has no rule for whether the strand holds together in the bath until it has set. It says so.
  const SETS_IN_A_POT = ["gelatin-thermogel", "heat-gel", "transglutaminase", "phenol-oxidase", "hrp-crosslinking", "genipin-amine", "glutaraldehyde-amine", "silk-beta-sheet", "borax-pva", "catechol-oxidation", "catechol-iron"];
  if (!frozenMix && conditions.forming === "extrude-bath" && product === "solution" && SETS_IN_A_POT.some((id) => activeEventIds.has(id))) {
    outside.push(tr(locale, "bench.model.outside.bathUnknown"));
  }
  // C10-2: a thread set by a route that is not a standard one. The strength shown is the model's estimate; where it
  // only knows from what dissolves what that the jet sets, it says that as well, and each line lowers the confidence.
  if (!frozenMix && lessKnown.length) {
    const some = lessKnown.filter(({ known }) => known === 1).map(({ id }) => id);
    const ruleOnly = lessKnown.filter(({ known }) => known === 0).map(({ id }) => id);
    if (some.length) outside.push(tr(locale, "bench.model.outside.bathLessKnown", { ingredient: namesOf(some), percent: Math.round(BATH_KNOWN_FACTOR[1] * 100) }));
    if (ruleOnly.length) {
      outside.push(tr(locale, "bench.model.outside.bathLessKnown", { ingredient: namesOf(ruleOnly), percent: Math.round(BATH_KNOWN_FACTOR[0] * 100) }));
      outside.push(tr(locale, "bench.model.outside.bathRuleOnly", { ingredient: namesOf(ruleOnly) }));
    }
  }
  // Iron with catechol was measured up to pH 12 (see ironLinkShare): beyond that the answer is carried on, and said so.
  if (!frozenMix && context.effectivePH > IRON_MEASURED_TO_PH && activeEventIds.has("catechol-iron")) {
    outside.push(tr(locale, "bench.model.outside.ironHighPH"));
  }
  // The rule of thumb for the cure is for the heat rubber is cured at. Far below it, or where rubber itself breaks down, it is carried on and said so.
  if (!frozenMix && present.has("latex") && present.has("sulfur") && sulfurShare(context) > 0) {
    if (conditions.tempC < CURE_KNOWN_FROM_C) outside.push(tr(locale, "bench.model.outside.cureCold", { low: CURE_KNOWN_FROM_C, temperature: fixed(conditions.tempC, 0, locale) }));
    else if (conditions.tempC >= RUBBER_BREAKS_DOWN_C) outside.push(tr(locale, "bench.model.outside.rubberBreaksDown", { high: RUBBER_BREAKS_DOWN_C }));
  }
  // Tougher than the toughest fibre known: there is nothing to hold the result against.
  const toughnessShown = (tensile * elongation * workShare(rubberShare)) / 100;
  // The softener's law is drawn from films with up to about 40 parts of softener in 100 of the dry piece (from
  // memory). With more softener than that the piece is on its way to a syrup, and the model has no rule for where.
  if (!isNotSolid(product) && plasticizerFraction > SOFTENER_KNOWN_TO) outside.push(tr(locale, "bench.model.outside.softener", { percent: Math.round(plasticizerFraction * 100), limit: Math.round(SOFTENER_KNOWN_TO * 100) }));
  if (!isNotSolid(product) && toughnessShown > TOUGHEST_KNOWN_MJM3) outside.push(tr(locale, "bench.model.outside.beyondKnown", { toughness: fixed(Number(toughnessShown.toPrecision(3)), 0, locale), limit: TOUGHEST_KNOWN_MJM3 }));
  // An own ingredient whose own figures are beyond any known material: the result rests on them, so it says so.
  for (const part of contributingParts) {
    const own = benchById[part.id];
    if (!part.id.startsWith(CUSTOM_PREFIX)) continue;
    const ownToughness = ((own.tensileMPa ?? 0) * (own.elongationPct ?? 0) * workShare(own.tags.includes("elastomer"))) / 100;
    if (ownToughness > TOUGHEST_KNOWN_MJM3) outside.push(tr(locale, "bench.model.outside.ownBeyond", { ingredient: named(part.id), toughness: fixed(Number(ownToughness.toPrecision(3)), 0, locale), limit: TOUGHEST_KNOWN_MJM3 }));
  }
  // C11-5: collagen cooked in water is gelatin. The model has no figure for how far that goes: it says so, and trusts the result less.
  if (partAmount(partsExperiment, "collagen") > 0 && ph > COLLAGEN_DISSOLVES_BELOW_PH && conditions.tempC >= COLLAGEN_TO_GELATIN_C && inputParts.some((part) => WATERY.includes(part.id))) {
    outside.push(tr(locale, "bench.model.outside.collagenGelatin", { temp: fixed(conditions.tempC, 0, locale) }));
  }
  // C9-17: two of the model's laws are its own estimates, and the page says so where they are at work. They are
  // not gaps in what the model knows of this mix, so they cost no confidence.
  const estimates: string[] = [];
  let wetHazardFloor = 0;
  if (!isNotSolid(product) && plasticizerFraction > 0) estimates.push(tr(locale, "bench.model.estimate.softener"));
  if (carrier && apart.length && carrier.left < 0.995 && !isNotSolid(product)) estimates.push(tr(locale, "bench.model.estimate.weakSpots"));
  // C11-9: damp air softens a dry piece of a water-loving polymer, and the model does not reckon it.
  const thirsty = dry && !isNotSolid(product) ? inputParts.filter((part) => part.pct > 0 && SOFTENED_BY_DAMP_AIR.includes(part.id) && !undissolved.some((one) => one.id === part.id)).map((part) => part.id) : [];
  if (thirsty.length) estimates.push(tr(locale, "bench.model.estimate.dampAir", { names: namesOf(thirsty) }));
  // C11-14: what a thread's strength and its cost leave out.
  if (product === "fiber") estimates.push(tr(locale, conditions.forming === "extrude-bath" ? "bench.model.estimate.threadBath" : "bench.model.estimate.thread"));
  if (product === "film" && conditions.forming === "cast-film") estimates.push(tr(locale, "bench.model.estimate.filmShrinks"));
  // C11-5: the other end of the working range. A dope much thinner than threads are spun from tends to break into drops.
  if (product === "fiber") {
    for (const part of inputParts) {
      const range = DOPE_RANGE[part.id];
      if (!range || !(part.pct > 0) || undissolved.some((one) => one.id === part.id)) continue;
      const share = dopeShare(part.id);
      // Other chain formers in the same liquid thicken it too: only a dope that is thin as a whole is named.
      if (share < range.usual[0] && dopeLoad(partsExperiment, ph) < range.usual[0] / range.ceiling) estimates.push(tr(locale, "bench.model.estimate.thinDope", { name: namesOf([part.id]), percent: fixed(Number(share.toPrecision(2)), Number.isInteger(Number(share.toPrecision(2))) ? 0 : 1, locale), low: fixed(range.usual[0], range.usual[0] < 1 ? 1 : 0, locale), high: fixed(range.usual[1], 0, locale) }));
    }
  }
  // C11-13: magnesium takes hot water apart.
  if (inputParts.some((part) => part.id === "element-mg" && part.pct >= 0.05) && context.waterPct >= 5 && conditions.tempC >= MAGNESIUM_GASSES_FROM_C) {
    warnings.push({ level: "bad", text: tr(locale, "bench.model.warning.hotMagnesium", { name: namesOf(["element-mg"]), degrees: MAGNESIUM_GASSES_FROM_C }) });
    wetHazardFloor = 2;
  }
  const notModelled = product === "dangerous" ? unknownPairs : [...unknownPairs, ...outside, ...(frozenMix ? [] : [...estimates, ...timeNotes(partsExperiment, context, evaluated, madeByDrying, locale)])];
  // That a frozen mix does nothing is sure. What is not known, what it is once thawed, is said in the note.
  // Where heat takes the links apart again, the piece shown is not the piece made: trust it little.
  const confidence = missing ? 0.2 : Math.min(puLetsGo ? 0.3 : 1, clamp(1 - 0.15 * (count + outside.length), 0.2, 1));
  const networkFormerHazard = inputParts.reduce((highest, part) => {
    const ingredient = benchById[part.id];
    return ["protein", "polymer"].includes(ingredient.category)
      ? Math.max(highest, hazardOf(part.id, part.pct, ingredient.toxicity, "toxicity"))
      : highest;
  }, 0);
  // The pH of the water in the mix, where there is water: what an acid or lye still counts for follows from it.
  const waterPH = hasWater(partsExperiment) ? ph : undefined;
  const consumedIds = new Set<string>();
  if (activeEventIds.has("transglutaminase")) consumedIds.add("transglutaminase");
  if (activeEventIds.has("phenol-oxidase")) {
    consumedIds.add("tyrosinase");
    consumedIds.add("laccase");
  }
  if (activeEventIds.has("hrp-crosslinking")) {
    consumedIds.add("hrp");
    consumedIds.add("hydrogen-peroxide");
  }
  if (activeEventIds.has("genipin-amine")) consumedIds.add("genipin");
  if (activeEventIds.has("glutaraldehyde-amine")) consumedIds.add("glutaraldehyde");
  if (activeEventIds.has("cyanoacrylate")) consumedIds.add("cyanoacrylate");
  if (activeEventIds.has("pu-moisture-cure")) consumedIds.add("pu");
  if (activeEventIds.has("borax-pva")) consumedIds.add("borax");
  let curedToxicity = inputParts.reduce((highest, part) => {
    const ingredient = benchById[part.id];
    const toxicity = Math.max(
      0,
      // A little of what evaporated always stays behind in a dry piece.
      // In a dried piece the strength is that in the piece: what the liquid left behind is more of it (C9-17).
      hazardOf(part.id, stillActivePct(part.id, part.pct, "toxicity", waterPH) / (dry && !evaporates(part.id) && TOXIC_BY_STRENGTH[part.id] && solidsPct > 0 ? solidsPct / 100 : 1), ingredient.toxicity, "toxicity") - (consumedIds.has(part.id) || (dry && evaporates(part.id)) ? 1 : 0),
    );
    return Math.max(highest, toxicity);
  }, 0);
  curedToxicity = Math.max(curedToxicity, networkFormerHazard) as RunResult["curedToxicity"];
  let wetToxicity = Math.max(highestHazard(partsExperiment, "toxicity", waterPH), wetHazardFloor) as ReturnType<typeof highestHazard>;
  let skin = highestHazard(partsExperiment, "skin", waterPH);
  // C11-8: what is dangerous to weigh is dangerous at any share of the mix: see WEIGHED.
  for (const part of inputParts) {
    const ingredient = benchById[part.id];
    const kind = weighedKind(part.id);
    if (!kind || !(part.pct > 0) || part.pct < WEIGHED_FROM_PCT[kind]) continue;
    wetToxicity = Math.max(wetToxicity, Math.min(ingredient.toxicity, 2)) as typeof wetToxicity;
    if (kind === "isocyanate") skin = Math.max(skin, Math.min(ingredient.skin, 2)) as typeof skin;
    // An enzyme that is a food has its own line from half a part (further down): one line, not two.
    if (kind === "enzyme" && ingredient.edible && ingredient.toxicity >= 2 && part.pct >= 0.5) continue;
    warnings.push({ level: "warn", text: tr(locale, `bench.model.warning.weighed.${kind}`, { name: localizeBenchIngredient(ingredient, locale).name }) });
  }
  // C11-1: making a thread means handling its bath. The bath counts in the hazard of making it and on skin, what it
  // leaves in an unrinsed thread counts in the finished piece, and each gets a line that names the bath.
  const bathId = bathOfRun(partsExperiment);
  const bathRisk = bathId ? bathHazard(bathId) : undefined;
  if (bathId && bathRisk) {
    const bathName = localizeBenchIngredient(benchById[bathId], locale).name;
    const left = bathResidueHazard(bathId, solidsPct);
    wetToxicity = Math.max(wetToxicity, bathRisk.toxicity) as RunResult["wetToxicity"];
    skin = Math.max(skin, bathRisk.skin) as RunResult["skin"];
    curedToxicity = Math.max(curedToxicity, left) as RunResult["curedToxicity"];
    const worst = Math.max(bathRisk.toxicity, bathRisk.skin);
    if (bathId === "methanol") warnings.push({ level: "bad", text: tr(locale, "bench.model.warning.bath.methanol") });
    else if (bathRisk.corrosive) warnings.push({ level: "bad", text: tr(locale, "bench.model.warning.bath.corrosive", { bath: bathName, ph: fixed(bathRisk.ph as number, 1, locale), strength: BATH_SOLID_PCT }) });
    else if (bathRisk.sour) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.sourEyes", { ph: fixed(bathRisk.ph as number, 1, locale) }) });
    else if (worst >= 3 && bathKind(bathId) === "solvent") warnings.push({ level: "bad", text: tr(locale, "bench.model.warning.bath.neatSolvent", { bath: bathName }) });
    else if (worst >= 3) warnings.push({ level: "bad", text: tr(locale, "bench.model.warning.bath.burns", { bath: bathName }) });
    else if (worst >= 2) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.bath.harmful", { bath: bathName }) });
    if (left >= 1 || worst >= 2) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.bath.rinse", { bath: bathName }) });
    if (!benchById[bathId].edible && inputParts.every((part) => benchById[part.id].edible)) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.bath.notFood", { bath: bathName }) });
  }
  // C11-3: the heat of mixing. Lye dissolving, or lye meeting acid, can boil a pot whose finished mix is neutral and
  // harmless: the hazard "while mixing" is the hazard of making it, so it counts here. See heat.ts for the figures.
  const heat = mixingHeat(partsExperiment);
  if (heat.level !== "none") {
    const vars = { names: heat.sources.map((id) => localizeBenchIngredient(benchById[id], locale).name).join(", "), kj: fixed(Number(heat.kJ.toPrecision(2)), 0, locale), rise: fixed(Math.round(heat.riseK / 5) * 5, 0, locale), final: fixed(Math.round(heat.finalC / 5) * 5, 0, locale), scalds: SCALDS_FROM_C };
    const level = heat.level === "warm" ? "warn" : "bad";
    warnings.push({ level, text: tr(locale, `bench.model.warning.heat.${heat.level}`, vars) });
    if (heat.caustic || !heat.metal) warnings.push({ level, text: tr(locale, heat.caustic ? "bench.model.warning.heat.howLye" : "bench.model.warning.heat.howSalt") });
    if (heat.metal) warnings.push({ level, text: tr(locale, "bench.model.warning.heat.howMetal") });
    const least = heat.level === "boils" ? 3 : heat.level === "scalds" ? 2 : 1;
    wetToxicity = Math.max(wetToxicity, least) as RunResult["wetToxicity"];
    skin = Math.max(skin, heat.level !== "warm" && heat.caustic ? 3 : least) as RunResult["skin"];
  }
  // Z17-4: superglue that sets all at once.
  const glued = superglueHeat(partsExperiment);
  if (glued) {
    const least = partsExperiment.conditions.tempC + glued.riseK >= SCALDS_FROM_C ? 2 : 1;
    warnings.push({ level: least > 1 ? "bad" : "warn", text: tr(locale, "bench.model.warning.superglueHeat", { names: glued.with.map(named).join(", "), kj: fixed(Number(glued.kJ.toPrecision(2)), 0, locale) }) });
    wetToxicity = Math.max(wetToxicity, least) as RunResult["wetToxicity"];
    skin = Math.max(skin, least) as RunResult["skin"];
  }
  // C11-4: a liquid that burns, at or above its flash point. Heated, its vapour gathers and the heater lights it.
  for (const risk of fireRisks(partsExperiment)) {
    if (risk.id === "cyanoacrylate") {
      // C12-4: superglue sets by itself, so the oven is not needed.
      warnings.push({ level: "bad", text: tr(locale, "bench.model.warning.fire.glue", { name: localizeBenchIngredient(benchById[risk.id], locale).name, flash: fixed(Math.round(risk.flashC), 0, locale) }) });
      wetToxicity = 3;
      continue;
    }
    const vars = { grams: fixed(OVEN_FILLS_G[risk.id] ?? OVEN_FILLS_FROM_G, 0, locale), name: localizeBenchIngredient(benchById[risk.id], locale).name, flash: fixed(Math.round(risk.flashC), 0, locale), temp: fixed(conditions.tempC, 0, locale) };
    warnings.push({ level: "bad", text: tr(locale, risk.heated ? "bench.model.warning.fire.heated" : "bench.model.warning.fire.open", vars), ...(risk.heated ? {} : { caution: true as const }) });
    wetToxicity = Math.max(wetToxicity, risk.heated ? 3 : 2) as RunResult["wetToxicity"];
  }
  // Say why an acid or lye counts for less than its amount would.
  for (const part of inputParts) {
    const ingredient = benchById[part.id];
    const lower = (["toxicity", "skin"] as const).some((field) => hazardOf(part.id, stillActivePct(part.id, part.pct, field, waterPH), ingredient[field], field) < hazardOf(part.id, part.pct, ingredient[field], field));
    // C11-3: what is neutralised in the pot is still corrosive on the scale. From the strength at which the law
    // calls the solution corrosive (CLP: sodium hydroxide from 2 %, formic acid from 10 %), making it counts as harmful to skin.
    const corrosiveAsWeighed = lower && part.pct >= (HANDLED_CORROSIVE_FROM_PCT[part.id] ?? Infinity);
    if (lower) warnings.push({ level: corrosiveAsWeighed || heat.level === "scalds" || heat.level === "boils" ? "warn" : "good", text: tr(locale, "bench.model.warning.neutralised", { name: localizeBenchIngredient(ingredient, locale).name, ph: fixed(ph, 1, locale) }) });
    if (corrosiveAsWeighed) {
      warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.heat.handling", { name: localizeBenchIngredient(ingredient, locale).name }) });
      wetToxicity = Math.max(wetToxicity, 1) as RunResult["wetToxicity"];
      skin = Math.max(skin, 2) as RunResult["skin"];
    }
    // C9-17: say why a thinned poison counts for less than its label.
    const steps = TOXIC_BY_STRENGTH[part.id];
    if (steps && part.pct >= 0.5 && hazardOf(part.id, part.pct, ingredient.toxicity, "toxicity") < ingredient.toxicity) {
      warnings.push({ level: "good", text: tr(locale, "bench.model.warning.thinned", { name: localizeBenchIngredient(ingredient, locale).name, percent: fixed(Number(part.pct.toPrecision(2)), 2, locale), from: fixed(Number(([...steps].reverse().find(([from]) => from > part.pct)?.[0] ?? steps[0][0]).toPrecision(2)), 0, locale) }) });
    }
    // An enzyme that is a food is "harmful" for its dust alone: said, so the two do not read as a contradiction.
    if (ingredient.category === "enzyme" && ingredient.edible && ingredient.toxicity >= 2 && part.pct >= 0.5) {
      warnings.push({ level: "good", text: tr(locale, "bench.model.warning.enzymeDust", { name: localizeBenchIngredient(ingredient, locale).name }) });
    }
  }
  for (const event of evaluated) {
    if (event.activity <= 0) continue;
    if (event.reaction.effects.wetToxicity !== undefined) {
      wetToxicity = Math.max(wetToxicity, event.reaction.effects.wetToxicity) as RunResult["wetToxicity"];
    }
    if (event.reaction.effects.skin !== undefined) {
      skin = Math.max(skin, event.reaction.effects.skin) as RunResult["skin"];
    }
  }
  // Z17-10: a gas that is deadly at a few parts in a million is as bad as this scale goes.
  if (hydrides.length) wetToxicity = 3;
  if (activeEventIds.has("sodium-water") || activeEventIds.has("violent-mix") || activeEventIds.has("hydride-gas")) {
    wetToxicity = 3;
    curedToxicity = 3;
    skin = 3;
  }
  // Food only up to a share: a salt that firms tofu at 1 % is not food at 20 %.
  const tooMuchToEat = inputParts.filter((part) => {
    const most = benchById[part.id].edibleUpToPct;
    return benchById[part.id].edible && most !== undefined && part.pct > most;
  });
  // An edible ingredient with no published limit that is a main part of the mix: the app cannot say yes.
  const shareNotKnown = inputParts.filter((part) => {
    const item = benchById[part.id];
    return item.edible && item.edibleUpToPct === undefined && !item.foodAtAnyShare && part.pct > FOOD_MAIN_SHARE_PCT;
  });
  let edibleUnknown = false;
  let edible =
    inputParts.length > 0 &&
    inputParts.every((part) => benchById[part.id].edible) &&
    // C11-1: a thread set in a bath that is not a food is not food.
    (!bathId || benchById[bathId].edible) &&
    tooMuchToEat.length === 0 &&
    !activeEventIds.has("glutaraldehyde-amine") &&
    !activeEventIds.has("sodium-water") &&
    !activeEventIds.has("violent-mix");
  for (const part of tooMuchToEat) {
    warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.foodUpTo", {
      name: localizeBenchIngredient(benchById[part.id], locale).name,
      limit: fixed(benchById[part.id].edibleUpToPct as number, 0, locale),
      percent: fixed(part.pct, part.pct < 10 ? 1 : 0, locale),
    }) });
  }
  if (edible && shareNotKnown.length > 0) {
    edible = false;
    edibleUnknown = true;
  }
  const sour = ph <= 2.5 && onlyCitric(inputParts);
  if (sour) {
    skin = Math.max(skin, 1) as RunResult["skin"];
    if (hasWater(partsExperiment)) warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.sourEyes", { ph: fixed(ph, 1, locale) }) });
  } else if (ph <= 2 || ph >= 12.5) {
    wetToxicity = Math.max(wetToxicity, 2) as RunResult["wetToxicity"];
    skin = 3;
    edible = false;
    edibleUnknown = false;
    // Without water there is no pH to give: the acid burns all the same.
    warnings.push({ level: "bad", text: hasWater(partsExperiment) ? tr(locale, "bench.model.warning.corrosive", { ph: fixed(ph, 1, locale) }) : tr(locale, "bench.model.warning.corrosiveAcid") });
  } else if (ph >= 11) {
    skin = Math.max(skin, 2) as RunResult["skin"];
  } else if (ph <= 3) {
    // As sour as vinegar or lemon juice: it stings a cut and the eyes, but does not harm whole skin.
    skin = Math.max(skin, 1) as RunResult["skin"];
  }
  if (edibleUnknown) {
    for (const part of shareNotKnown) {
      warnings.push({ level: "warn", text: tr(locale, "bench.model.warning.foodShareUnknown", {
        name: localizeBenchIngredient(benchById[part.id], locale).name,
        percent: fixed(part.pct, 0, locale),
      }) });
    }
  }
  // Latex that has not dried, clotted or cured is still rubber in water: more water thins it and washes it away.
  const formerMass = inputParts.reduce((sum, part) => sum + (["protein", "polymer"].includes(benchById[part.id]?.category ?? "") ? part.pct : 0), 0);
  const liquidLatex = product === "solution" && partAmount(partsExperiment, "latex") > formerMass / 2;
  // What is dissolved in water is a liquid in water already: more water thins it, whatever the dry piece would do.
  const inWater = product === "solution" && formerMass > 0 && waterPct >= SOLVENT_LEAST_PCT && !missingSolvent;
  const baseWater = liquidLatex || inWater
    ? { water: "dissolves" as const, dissolveTime: tr(locale, "bench.model.water.mixes") }
    : product === "film" && sheetMass > 0
      ? { water: "swells" as const, dissolveTime: tr(locale, "bench.model.water.swells") }
      : waterBehavior(partsExperiment, evaluated, locale);
  // Silk that did not fold but is held by other links is weak, and water does not dissolve it: the page must not say both.
  const silkHeld = silkUnfolded && baseWater.water !== "dissolves";
  if (silkHeld && !silkInFormic && liquidShare(context) >= 1) silkWarning.text = tr(locale, "bench.model.warning.silkHeld");
  const biodegradable =
    inputParts.length > 0 &&
    inputParts.every((part) => benchById[part.id].biodegradable);
  // C10-3: the cost of a kilogram of the finished piece, where there is one: what was paid for the whole mix over
  // what is left of it once the liquid has gone. Before, it was per kilogram of the mix as weighed, so the same dry
  // film came out "cheaper" the more water it was cast from. A wet mix (a gel, a glue, a solution) is priced as weighed.
  const costOfMix = inputParts.reduce(
    (total, part) => total + (part.pct / 100) * benchById[part.id].costPerKg,
    0,
  );
  const costBasis: "piece" | "mix" = dry && !stillWet && solidsPct > 0 ? "piece" : "mix";
  const costPerKg = costBasis === "piece" ? costOfMix / (solidsPct / 100) : costOfMix;
  const eventResults: ReactionEvent[] = evaluated.map((event) => ({
    id: event.reaction.id,
    name: reactionName(event.reaction.id, context, locale),
    status: event.status,
    activity: roundTo(event.activity, 3),
    mechanism: reactionMechanism(event.reaction.id, context, locale),
    ...(event.progress < 1 ? { progress: roundTo(event.progress, 3) } : {}),
    reasons: [...new Set(event.reasons)].map((reason) => (silkHeld && event.reaction.id === "silk-beta-sheet" && reason === tr("en", "bench.reaction.reason.silkNoTrigger") ? tr("en", "bench.reaction.reason.silkNoTriggerHeld") : reason)),
  }));
  const localizedEvents = eventResults.map((event) => localizeReactionEvent(event, locale));
  const summaryKeys: Record<Product, MessageKey> = {
    nothing: "bench.model.summary.nothing",
    solution: "bench.model.summary.solution",
    gel: "bench.model.summary.gel",
    slime: "bench.model.summary.slime",
    fiber: "bench.model.summary.fiber",
    film: "bench.model.summary.film",
    adhesive: "bench.model.summary.adhesive",
    solid: "bench.model.summary.solid",
    clumps: "bench.model.summary.clumps",
    dangerous: "bench.model.summary.dangerous",
  };
  // A solid that only dried, cooled or was a gum from the start is not a cured one.
  const cures = evaluated.filter((event) => event.activity >= SETS_FROM && !NOT_A_CURE.has(event.reaction.id) && (event.reaction.id !== "latex-cure" || vulcanizes(context)));
  const uncured = product === "solid" && !cures.length;
  // Rubber with only part of its links is neither: the label says what the reaction line says.
  // So is a solid whose every cure was not given the time to finish.
  const stillCuring = product === "solid" && cures.length > 0 && cures.every((event) => event.progress < 1);
  const partCured = stillCuring || (product === "solid" && cures.length > 0 && cures.every((event) => event.reaction.id === "latex-cure" && event.status === "partial"));
  // A strand that linked and then dried was made by neither heat nor a cure time: say what happened to it.
  const driedStrand = product === "solid" && strandDry && !uncured && !partCured;
  // A gel that only cooling holds is not a crosslinked one: warmth melts it again.
  const HOLDS_A_GEL = ["alginate-calcium", "alginate-fe-zn", "chitosan-solubility", "heat-gel", "silk-beta-sheet", ...LINKS_FOR_GOOD];
  const meltingGel = product === "gel" && activeEventIds.has("gelatin-thermogel") && !evaluated.some((event) => event.activity >= SETS_FROM && HOLDS_A_GEL.includes(event.reaction.id));
  // Grains or pieces that nothing here dissolves or melts are not clots made by a reaction.
  const driedDrops = product === "clumps" && !missingSolvent && strandDry && tooThinToSpin(partsExperiment, context);
  const loosePieces = product === "clumps" && (missingSolvent || driedDrops);
  // C11-5: a dope that is too thick is not grains that nothing dissolves: its liquid does dissolve it, there is too little of it.
  const paste = loosePieces && !driedDrops && undissolved.length > 0 && undissolved.every((one) => one.why === "tooThick");
  // C9-17: a gum that is a solid from the start neither dries nor cools: the summary must not say it does beside "nothing to set".
  const summary = tr(locale, uncured && nothingToSet ? "bench.model.summary.solidFromStart" : uncured ? "bench.model.summary.solidUncured" : stillCuring ? "bench.model.summary.solidStillCuring" : partCured ? "bench.model.summary.solidPartCured" : driedStrand ? "bench.model.summary.strandDried"
    : product === "solid" && conditions.forming !== "heat-cure" ? "bench.model.summary.solidCured"
    : meltingGel ? "bench.model.summary.gelMelts"
    : driedDrops ? "bench.model.summary.driedDrops"
    : paste ? "bench.model.summary.paste"
    : loosePieces ? "bench.model.summary.loosePieces"
    : digested && product === "solution" ? "bench.model.summary.digested"
    : summaryKeys[product]);
  // A piece that has dried is not a weak mix: little solid gives a thin piece, and the strength shown is the dry material's.
  if (dry && !stillWet && ["film", "fiber", "solid"].includes(product)) {
    const weak = tr(locale, "bench.model.warning.lowSolids");
    const at = warnings.findIndex((warning) => warning.text === weak);
    if (at >= 0) warnings[at] = { level: "warn", text: tr(locale, "bench.model.warning.lowSolidsDried") };
  }
  const warningsDeduplicated = warnings.filter(
    (warning, index) => warnings.findIndex((item) => item.text === warning.text) === index,
  );

  const result: RunResult = {
    product,
    productLabel: uncured ? tr(locale, "bench.model.product.solidUncured") : partCured ? tr(locale, "bench.model.product.solidPartCured") : meltingGel ? tr(locale, "bench.model.product.gelMelts") : paste ? tr(locale, "bench.model.product.paste") : loosePieces ? tr(locale, "bench.model.product.loosePieces") : productLabel(product, locale),
    ...(uncured ? { uncured } : {}),
    ...(partCured ? { partCured } : {}),
    summary,
    tensileMPa: precise(tensile),
    elongationPct: roundTo(elongation, 2),
    tack: roundTo(clamp(tack, 0, 10), 2),
    toughnessMJm3: precise((tensile * elongation * workShare(rubberShare)) / 100),
    rubberShare: roundTo(rubberShare, 3),
    setSeconds: roundTo(setSeconds, 1),
    ...(nothingToSet ? { nothingToSet: true as const } : {}),
    ...(holdsFirst ? { holdsSeconds: roundTo(holdsSeconds, 1) } : {}),
    wetToxicity: wetToxicity as RunResult["wetToxicity"],
    curedToxicity: curedToxicity as RunResult["curedToxicity"],
    skin,
    edible,
    ...(edibleUnknown ? { edibleUnknown: true as const } : {}),
    water: baseWater.water,
    dissolveTime: baseWater.dissolveTime,
    solidsPct: roundTo(solidsPct, 2),
    ...(dry ? { dried: true } : {}),
    ...(stillWet ? { stillWet: drySeconds } : {}),
    ...(unfinished && product !== "dangerous" ? { waitingFor: unfinished.reaction.id } : {}),
    undissolved: undissolved.map(({ id, why }) => ({ id, why })),
    ...(carrier && apart.length && carrier.left < 0.995 && !isNotSolid(product) ? { apart: apart.flatMap((entry) => entry.phase.map((strand) => strand.id)) } : {}),
    biodegradable,
    costPerKg: roundTo(costPerKg, 2),
    costBasis,
    effectivePH: roundTo(ph, 2),
    events: localizedEvents,
    warnings: warningsDeduplicated,
    notModelled: notModelled,
    confidence: roundTo(confidence, 2),
  };
  // No piece was made: there is nothing to pull, to stick or to put in water, on any page that reads this.
  if (product === "nothing" || frozenMix) {
    Object.assign(result, { tack: 0, water: "none", looseWater: baseWater.water, dissolveTime: tr(locale, frozenMix ? "bench.model.water.frozen" : "bench.model.water.noPiece") });
  }
  if (frozenMix) {
    Object.assign(result, {
      product: "nothing",
      productLabel: tr(locale, "bench.model.product.frozen"),
      summary: tr(locale, "bench.model.summary.frozen"),
      tensileMPa: 0,
      elongationPct: 0,
      toughnessMJm3: 0,
      setSeconds: 0,
      frozen: true,
    });
    for (const key of ["uncured", "partCured", "nothingToSet", "holdsSeconds", "dried", "stillWet", "waitingFor"] as const) delete result[key];
  }
  return { result, cure };
}

export { effectivePH, solventBoilingPointC, waterBoilingPointC };
