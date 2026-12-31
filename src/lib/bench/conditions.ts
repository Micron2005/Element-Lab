import { benchById } from "./library";
import type { BenchIngredient, Conditions, Experiment } from "./types";

export const DEFAULT_CONDITIONS: Conditions = {
  tempC: 25,
  pressureKPa: 101.3,
  atmosphere: "air",
  humidityPct: 50,
  mixRpm: 500,
  mixMinutes: 5,
  cureMinutes: 60,
  forming: "beaker",
};

/** The longest a mix can be left on the Bench: ten days. Slow links (genipin on silk) take four. */
export const MAX_CURE_MINUTES = 14400;

/** How long the Lab can leave its strand, in minutes: an hour, a day, four days. */
export const LAB_TIMES = [60, 1440, 5760] as const;
export type LabMinutes = (typeof LAB_TIMES)[number];
/** The Lab's waiting time out of something stored or sent: one of its choices, or the hour it starts with. */
export const labMinutes = (value: unknown): LabMinutes =>
  LAB_TIMES.find((minutes) => minutes === value) ?? LAB_TIMES[0];

export function waterBoilingPointC(pressureKPa: number): number {
  const safePressure = Math.max(pressureKPa, 0.0001);
  const pressureMmHg = safePressure * 7.50062;
  return 1730.63 / (8.07131 - Math.log10(pressureMmHg)) - 233.426;
}

const amountOf = (experiment: Experiment, ids: readonly string[]) =>
  experiment.parts.reduce((total, part) => total + (ids.includes(part.id) && part.pct > 0 ? part.pct : 0), 0);

/** pH is about ions in water. A dry powder has none, and neither has an acid with no water in it. Latex comes with its own water. */
export const hasWater = (experiment: Experiment): boolean =>
  amountOf(experiment, ["water", "acetic-acid", "latex"]) >= 1;
/**
 * Formic acid is a liquid that gives off protons without any water. How strongly it acts is reckoned
 * on the same scale as a pH, so that it dissolves chitosan and eats metal, but no pH is shown for it.
 */
const actsAsAcid = (experiment: Experiment): boolean =>
  hasWater(experiment) || amountOf(experiment, ["formic-acid"]) >= 1;

/** Slaked lime hardly dissolves, so calcium takes water no higher than this. */
const LIME_WATER_PH = 12.45;
/** Where acid has eaten all the chalk it can. */
const CHALK_PH = 6;
/** Above this chitosan is a powder in the water. */
const CHITOSAN_PH = 6.5;
const CHALK_MOL_PER_PCT = 10 / 100.09;

/** How much of the chalk the acid in the mix takes up, 0 to 1. */
export function chalkDissolved(experiment: Experiment): number {
  const chalk = amountOf(experiment, ["caco3"]);
  if (chalk <= 0 || !actsAsAcid(experiment) || balancePH(experiment) >= CHALK_PH) return 0;
  const phWith = (share: number) => balancePH(experiment, 2 * CHALK_MOL_PER_PCT * chalk * share);
  if (phWith(1) <= CHALK_PH) return 1;
  let low = 0;
  let high = 1;
  for (let k = 0; k < 40; k += 1) {
    const middle = (low + high) / 2;
    if (phWith(middle) < CHALK_PH) low = middle;
    else high = middle;
  }
  return high;
}

/** Acid has turned the alginate in this mix into alginic acid. */
export function alginicAcid(experiment: Experiment): boolean {
  return amountOf(experiment, ["alginate"]) > 0 && effectivePH(experiment) < ALGINIC_PKA;
}

export function effectivePH(experiment: Experiment): number {
  if (!actsAsAcid(experiment)) return 7;
  const chalk = chalkDissolved(experiment);
  const ph = balancePH(experiment, 2 * CHALK_MOL_PER_PCT * amountOf(experiment, ["caco3"]) * chalk);
  // Chitosan that stays a powder does not count: only what dissolves takes up acid.
  if (ph > CHITOSAN_PH && amountOf(experiment, ["chitosan"]) > 0) {
    return Math.max(CHITOSAN_PH + 0.1, effectivePH({ ...experiment, parts: experiment.parts.filter(({ id }) => id !== "chitosan") }));
  }
  if (ph <= LIME_WATER_PH || amountOf(experiment, ["element-ca"]) <= 0) return ph;
  const others = { ...experiment, parts: experiment.parts.filter(({ id }) => id !== "element-ca") };
  return Math.max(LIME_WATER_PH, balancePH(others));
}

/**
 * Millimoles of acid groups (glutamate, aspartate), of amines (lysine) and, where there are many, of phenols (tyrosine,
 * DOPA) in a gram of the proteins that dissolve. They take up acid and lye, so milk needs far more lemon than water
 * does, and a trace of lye does not turn a thick protein solution caustic. All are sold close to neutral.
 * Collagen is what gelatin is made from and is given the same groups. Mussel foot protein 5 has 74 residues in about
 * 9.5 kDa, with 17 to 20 % lysine and 28 to 30 % DOPA (Waite and Qin, "Polyphosphoprotein from the adhesive pads of
 * Mytilus edulis", Biochemistry 2001, from a search summary): 1.5 mmol of amines and 2.2 mmol of phenols a gram; its
 * few acid groups are an estimate. Silk is mostly glycine, alanine and serine: about 2.5 % acid residues, under 1 %
 * lysine and 5 % tyrosine in silkworm fibroin (from memory); spider silk is taken as alike with less tyrosine.
 */
const PROTEIN_GROUPS: Record<string, readonly [acids: number, amines: number, phenols?: number]> = {
  casein: [1.25, 0.55],
  "soy-protein": [1.3, 0.4],
  "whey-protein": [1.4, 0.8],
  gelatin: [1.1, 0.3],
  collagen: [1.1, 0.3],
  mfp5: [0.4, 1.5, 2.2],
  "silk-fibroin": [0.3, 0.05, 0.65],
  "spider-silk": [0.3, 0.05, 0.3],
};
/** Where half of each kind of group holds its hydrogen: acid groups, amines, phenols. */
const PROTEIN_PKAS = [4.4, 10.4, 9.8] as const;
/**
 * Where half of the acid groups of alginate hold their hydrogen: 3.4 for one of its two sugars and 3.7 for the other.
 * In a mix sourer than this it is alginic acid, which water swells but does not dissolve.
 */
export const ALGINIC_PKA = 3.5;
/** Millimoles of acid groups in a gram of sodium alginate: one for each sugar unit of 198 g/mol. It is sold as the salt, and takes up acid like the proteins do. */
const ALGINATE_GROUPS = 5.05;
type Species = { acidBase: NonNullable<BenchIngredient["acidBase"]>; concentration: number; cations: number };
const buffers = (id: string, pct: number): Species[] => (id === "alginate" ? [ALGINATE_GROUPS] : [...(PROTEIN_GROUPS[id] ?? [])]).map((mmol = 0, k) => {
  const pKa = id === "alginate" ? ALGINIC_PKA : PROTEIN_PKAS[k];
  // Only an amine carries a charge while it holds its hydrogen.
  const charge = k === 1 ? 1 : 0;
  const lost = 1 / (1 + 10 ** (pKa - 7));
  const concentration = (mmol / 100) * pct;
  return { acidBase: { molPerPct: mmol / 100, pKas: [pKa], chargeProtonated: charge }, concentration, cations: concentration * (lost - charge) };
});

function balancePH(experiment: Experiment, extraCations = 0): number {
  const species = experiment.parts.flatMap((part): Species[] => {
    const acidBase = benchById[part.id]?.acidBase;
    if (!Number.isFinite(part.pct) || part.pct <= 0) return [];
    if (!acidBase) return buffers(part.id, part.pct);
    const formulaUnits = acidBase.molPerPct * part.pct;
    return [{
      acidBase,
      concentration: formulaUnits * (acidBase.sites ?? 1),
      cations: formulaUnits * (acidBase.cations ?? 0),
    }];
  });
  if (species.length === 0) return 7;

  const cations = species.reduce((total, item) => total + item.cations, extraCations);
  const chargeBalance = (ph: number) => {
    const hydrogen = 10 ** -ph;
    const speciesCharge = species.reduce((total, item) => {
      const { pKas, chargeProtonated = 0 } = item.acidBase;
      const terms: number[] = [];
      let kaProduct = 1;
      for (let deprotonated = 0; deprotonated <= pKas.length; deprotonated += 1) {
        if (deprotonated > 0) {
          kaProduct *= 10 ** -pKas[deprotonated - 1];
        }
        terms.push(hydrogen ** (pKas.length - deprotonated) * kaProduct);
      }
      const partition = terms.reduce((sum, term) => sum + term, 0);
      const averageCharge = terms.reduce(
        (sum, term, index) => sum + (term / partition) * (chargeProtonated - index),
        0,
      );
      return total + item.concentration * averageCharge;
    }, 0);
    return hydrogen + cations + speciesCharge - 1e-14 / hydrogen;
  };

  let low = -2;
  let high = 16;
  for (let iteration = 0; iteration < 100; iteration += 1) {
    const midpoint = (low + high) / 2;
    if (chargeBalance(midpoint) > 0) low = midpoint;
    else high = midpoint;
  }
  return Math.max(0, Math.min(14, (low + high) / 2));
}

export function solventBoilingPointC(
  boilC: number,
  pressureKPa: number,
): number {
  const waterAtPressure = waterBoilingPointC(pressureKPa);
  const waterAtStandardPressure = waterBoilingPointC(101.3);
  return (
    boilC -
    ((waterAtStandardPressure - waterAtPressure) * (boilC + 273)) / 373
  );
}
