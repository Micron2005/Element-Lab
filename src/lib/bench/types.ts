export type Category =
  | "element"
  | "salt"
  | "protein"
  | "enzyme"
  | "polymer"
  | "solvent"
  | "acid-base"
  | "additive"
  | "filler";

export type Tag =
  | "amine"
  | "carboxyl"
  | "phenol"
  | "catechol"
  | "diol"
  | "thiol"
  | "lysine-glutamine"
  | "tyrosine"
  | "protein"
  | "ionic-gelling"
  | "cation-2plus"
  | "cation-3plus"
  | "oxidizer"
  | "water-reactive"
  | "moisture-cure"
  | "thermo-gel"
  | "beta-sheet"
  | "elastomer"
  | "pure-element"
  | "inert";

export type Hazard = 0 | 1 | 2 | 3;
export type WaterBehavior = "dissolves" | "swells" | "resists";
/** No liquid for it in the mix, too little of it, or liquid enough in a mix that is not sour enough (chitosan) or too sour (alginate). */
/** "tooThick" (C11-5): the liquid is right and there is plenty of mix, but more of the chain former than its liquid takes. */
export type WhyUndissolved = "noLiquid" | "tooLittle" | "notSour" | "tooSour" | "tooThick";
export type Atmosphere = "air" | "nitrogen" | "vacuum";
export type Forming =
  | "beaker"
  | "extrude-air"
  | "extrude-bath"
  | "cast-film"
  | "heat-cure";
export type Product =
  | "nothing"
  | "solution"
  | "gel"
  | "slime"
  | "fiber"
  | "film"
  | "adhesive"
  | "solid"
  | "clumps"
  | "dangerous";
export type EventStatus = "happened" | "partial" | "blocked";

export interface EnzymeParameters {
  optT: number;
  minT: number;
  denatureT: number;
  optPH: number;
  pHRange: [number, number];
  needsO2?: boolean;
}

export interface AcidBase {
  molPerPct: number;
  pKas: number[];
  sites?: number;
  chargeProtonated?: number;
  cations?: number;
}

export interface BenchIngredient {
  id: string;
  name: string;
  category: Category;
  formula: string;
  pubchemName?: string;
  tags: Tag[];
  tensileMPa?: number;
  elongationPct?: number;
  tack: number;
  density: number;
  costPerKg: number;
  toxicity: Hazard;
  skin: Hazard;
  edible: boolean;
  /** The largest share of a mix, in percent, at which an edible ingredient is still food, where a figure is published. */
  edibleUpToPct?: number;
  /** A food eaten as a main ingredient: any share of it is food. With neither, see FOOD_MAIN_SHARE_PCT. */
  foodAtAnyShare?: true;
  water: WaterBehavior;
  biodegradable: boolean;
  acidBase?: AcidBase;
  viscosityPas?: number;
  surfaceTensionNm?: number;
  volatile?: boolean;
  boilC?: number;
  enzyme?: EnzymeParameters;
  dissolvesOnlyBelowPH?: number;
  notes: string;
  bonding: string;
}

export interface Part {
  id: string;
  pct: number;
}

export interface Conditions {
  tempC: number;
  pressureKPa: number;
  atmosphere: Atmosphere;
  humidityPct: number;
  mixRpm: number;
  mixMinutes: number;
  cureMinutes: number;
  forming: Forming;
  bathId?: string;
}

export interface Experiment {
  parts: Part[];
  conditions: Conditions;
}

export interface ReactionEvent {
  id: string;
  name: string;
  status: EventStatus;
  activity: number;
  mechanism: string;
  reasons: string[];
  /** Set where the time given was too short for it to finish: the share of it that has happened, from 0 to 1. */
  progress?: number;
}

export interface Warning {
  level: "good" | "warn" | "bad";
  text: string;
  /**
   * C11-4: set on a red line that names a usual precaution for a usual way of working (an open dish of alcohol at
   * room temperature: no flames near). The piece is still an answer to a search; every other red line rules it out.
   */
  caution?: true;
}

export interface RunResult {
  product: Product;
  productLabel: string;
  /** Set on a solid that only dried, cooled or was a gum from the start: nothing in it cured. */
  uncured?: boolean;
  /** Set on a solid of rubber that has only part of the links sulfur can make, and on one whose cure was not given the time to finish. */
  partCured?: boolean;
  /** The id of the reaction that the "not finished" line of the warnings is about: the slowest one that was not given its time. */
  waitingFor?: string;
  summary: string;
  tensileMPa: number;
  elongationPct: number;
  tack: number;
  toughnessMJm3: number;
  /** How rubber-like the piece is, 0 to 1: the share of the work to break it that an elastomer does. Left out by older results. */
  rubberShare?: number;
  /** What the cost is for: a kilogram of the dried or cured piece, or of the mix as weighed (a wet mix). Left out by older results. */
  costBasis?: "piece" | "mix";
  /** When the piece is what this way of making it gives, in seconds: gelled, cured, or dry where drying makes it. 0 where nothing sets. */
  setSeconds: number;
  /** Set where the piece holds its shape before it is that piece (it gels, then dries): the seconds until it holds. */
  holdsSeconds?: number;
  /** Set on a piece that was that piece from the start (a gum): nothing in it gels, cures or has to dry, so `setSeconds` is 0. */
  nothingToSet?: true;
  wetToxicity: Hazard;
  curedToxicity: Hazard;
  skin: Hazard;
  edible: boolean;
  /** Every ingredient is edible, but one with no published limit is a main part of the mix: "edible" is false, and the page says "not known" instead of "no". */
  edibleUnknown?: true;
  /** What water does to the piece. "none" where no piece was made: no useful solid, or a mix that is frozen. */
  water: WaterBehavior | "none";
  /** Where no piece was made: what water does to the loose mix itself (salt dissolves, sand does not). The pot test asks it; the pages show `water`. */
  looseWater?: WaterBehavior;
  dissolveTime: string;
  /** The water in the mix is ice: nothing reacted or dried, and the result is the mix, kept. */
  frozen?: true;
  /** How much of the mix stays when its liquid has gone, in parts of 100. */
  solidsPct?: number;
  /** Set where the numbers are for the piece after its liquid has gone. */
  dried?: boolean;
  /** Set where the piece was not given the time to dry: the seconds it needs. */
  stillWet?: number;
  /** C11-7: what does not mix with the material that carries the piece and lies in it as weak spots. The search ranks such a mix below the same piece without them. */
  apart?: string[];
  /** The chain formers that lie undissolved in the mix, each with why. The Lab reads this, so the two pages say the same. */
  undissolved?: { id: string; why: WhyUndissolved }[];
  biodegradable: boolean;
  costPerKg: number;
  effectivePH: number;
  events: ReactionEvent[];
  warnings: Warning[];
  notModelled: string[];
  confidence: number;
}

export interface Goal {
  minTensileMPa?: number;
  minElongationPct?: number;
  minTack?: number;
  maxSetSeconds?: number;
  skinSafe?: boolean;
  edible?: boolean;
  water?: "any" | "resists" | "dissolves";
  maxCostPerKg?: number;
  allowExtremePH?: boolean;
  product?: "any" | "fiber" | "film" | "gel" | "adhesive";
}

export interface FindOptions {
  pool: string[];
  maxIngredients: number;
  budget?: number;
  seed?: number;
  lockConditions?: Partial<Conditions>;
}

export interface Candidate {
  experiment: Experiment;
  result: RunResult;
  score: number;
  why: string[];
}
