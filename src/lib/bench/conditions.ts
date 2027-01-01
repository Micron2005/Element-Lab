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

/**
 * C10-5: pressure and atmosphere are one state. A vacuum is a low pressure, and a low pressure is a vacuum: what a pump
 * leaves is thin air, with a tenth or less of the oxygen and next to no moisture. Before, the two were set apart, so a
 * run could be "in vacuum" at 101.3 kPa, or "in air" at 1 kPa with a moisture cure going at full rate.
 * Below `VACUUM_BELOW_KPA` any gas counts as a vacuum; a vacuum chosen at a higher pressure is taken at `VACUUM_KPA`,
 * the page's own "Vacuum" chip. The page sets both together, so this only moves older saved runs.
 */
export const VACUUM_BELOW_KPA = 10;
export const VACUUM_KPA = 1;
export function gasState<C extends Pick<Conditions, "pressureKPa" | "atmosphere">>(conditions: C): C {
  if (conditions.atmosphere === "vacuum") return conditions.pressureKPa > VACUUM_BELOW_KPA ? { ...conditions, pressureKPa: VACUUM_KPA } : conditions;
  return conditions.pressureKPa <= VACUUM_BELOW_KPA ? { ...conditions, atmosphere: "vacuum" } : conditions;
}
/**
 * The oxygen there is to react with, beside room air (1 at 101.3 kPa of air): its partial pressure, which is what
 * dissolves in the mix (Henry's law). None in nitrogen; in a vacuum, the thin air that is left.
 */
export function oxygenShare(conditions: Pick<Conditions, "pressureKPa" | "atmosphere">): number {
  const state = gasState(conditions);
  return state.atmosphere === "nitrogen" ? 0 : Math.max(0, state.pressureKPa) / 101.3;
}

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

/**
 * C10-7: carbonic acid does not stay in an open pot. Water holds about 1.45 g of carbon dioxide a litre at 25 °C under
 * one atmosphere of it (0.033 mol; CRC Handbook), less in step with the pressure (Henry's law): what an acid sets free
 * beyond that bubbles off at once. The rest leaves more slowly, as a glass of soda goes flat, until the mix stands
 * where plain baking soda in water does, at pH 8.3 (half way between the two pKas of carbonic acid, 6.35 and 10.33).
 * In open air it would creep higher still over days; the model stops there.
 * Half of it has left after an hour: our own estimate (an open glass of soda is flat in a few hours; cell culture
 * medium with bicarbonate turns alkaline within the hour out of its incubator; from memory).
 * Before, all the carbonic acid was kept in the liquid, so vinegar with twice its baking soda read pH 6.37 for good.
 */
export const CO2_SATURATION_MOL = 0.033;
export const BICARBONATE_PH = 8.34;
export const CO2_HALF_TIME_MIN = 60;
const CARBONATES = ["sodium-bicarbonate"] as const;
/** The share of the slow change that has happened in the time the run was given: mixing and waiting. */
export function degassedShare(experiment: Experiment): number {
  const minutes = Math.max(0, experiment.conditions?.mixMinutes ?? 0) + Math.max(0, experiment.conditions?.cureMinutes ?? 0);
  return 1 - 0.5 ** (minutes / CO2_HALF_TIME_MIN);
}
/** Moles of carbon dioxide a litre that have left the mix, at once and by the end of the run, and the pH with each. */
export function carbonDioxideLost(experiment: Experiment, extraCations = 0): { atOnce: number; lost: number; ph: number; phAtOnce: number; phClosed: number } {
  const total = experiment.parts.reduce((sum, part) => sum + ((CARBONATES as readonly string[]).includes(part.id) && part.pct > 0 ? (benchById[part.id].acidBase?.molPerPct ?? 0) * part.pct : 0), 0);
  const phClosed = balancePH(experiment, extraCations);
  if (total <= 0) return { atOnce: 0, lost: 0, ph: phClosed, phAtOnce: phClosed, phClosed };
  const phAt = (lost: number) => balancePH(experiment, extraCations, lost);
  const [k1, k2] = [10 ** -6.35, 10 ** -10.33];
  const free = (lost: number) => {
    const h = 10 ** -phAt(lost);
    return ((total - lost) * h * h) / (h * h + h * k1 + k1 * k2);
  };
  // The least loss after which the test holds: both tests only get truer as more gas leaves.
  const least = (from: number, holds: (lost: number) => boolean) => {
    if (holds(from)) return from;
    if (!holds(total)) return total;
    let [low, high] = [from, total];
    for (let k = 0; k < 40; k += 1) {
      const middle = (low + high) / 2;
      if (holds(middle)) high = middle;
      else low = middle;
    }
    return high;
  };
  const saturation = CO2_SATURATION_MOL * Math.max(0.001, (experiment.conditions?.pressureKPa ?? 101.3) / 101.3);
  const atOnce = least(0, (lost) => free(lost) <= saturation);
  const inTheEnd = least(atOnce, (lost) => phAt(lost) >= BICARBONATE_PH);
  const lost = atOnce + (inTheEnd - atOnce) * degassedShare(experiment);
  return { atOnce, lost, ph: phAt(lost), phAtOnce: phAt(atOnce), phClosed };
}
/**
 * Chalk that is left over in water: as the carbon dioxide leaves, a trace more of it dissolves and the water ends at
 * about pH 8.3, where chalk, water and air are in balance (Stumm and Morgan, "Aquatic Chemistry"; from memory). The
 * same half-time as above. The trace of calcium this frees is not counted.
 */
export const CHALK_AIR_PH = 8.3;
/**
 * C10-19: chalk stirred into plain water starts above that, not below. The little that dissolves makes the water
 * alkaline at once, about pH 9.9 for calcite in water that has no carbon dioxide to trade (Stumm and Morgan, "Aquatic
 * Chemistry", closed system at 25 °C; from memory), and the carbon dioxide of the air then brings it down to 8.3.
 * Before, such water read pH 7.1 in the first minute and climbed. The trace is counted as the base it sets free, so
 * water that anything else buffers hardly moves with it.
 */
export const CHALK_WATER_PH = 9.9;
const CHALK_TRACE_EQ = 10 ** (CHALK_WATER_PH - 14);

export function effectivePH(experiment: Experiment): number {
  if (!actsAsAcid(experiment)) return 7;
  const chalk = chalkDissolved(experiment);
  const chalkCations = 2 * CHALK_MOL_PER_PCT * amountOf(experiment, ["caco3"]) * chalk;
  let ph = carbonDioxideLost(experiment, chalkCations).ph;
  if (hasWater(experiment) && amountOf(experiment, ["caco3"]) > 0 && chalk < 1 && ph < CHALK_AIR_PH) {
    // Where no acid has eaten any of it, the water starts with the trace of chalk that dissolves by itself.
    // Where an acid has eaten some, the carbon dioxide it set free holds the water down: pH 6.0 with as much of it as
    // water keeps under one atmosphere, and two thirds of a unit higher for every ten times less (chalk, water and
    // carbon dioxide in balance: hydrogen goes as the 2/3 power of the gas; Stumm and Morgan, from memory). With the
    // air's own share that gives the 8.3 above, so a trace of acid and no acid at all meet without a step.
    const made = CHALK_MOL_PER_PCT * amountOf(experiment, ["caco3"]) * chalk;
    const start = chalk > 0
      ? Math.max(ph, Math.min(CHALK_WATER_PH, CHALK_PH + (2 / 3) * Math.log10(CO2_SATURATION_MOL / Math.min(CO2_SATURATION_MOL, made))))
      : Math.min(CHALK_WATER_PH, Math.max(ph, carbonDioxideLost(experiment, CHALK_TRACE_EQ).ph));
    ph = start + (CHALK_AIR_PH - start) * degassedShare(experiment);
  }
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

function balancePH(experiment: Experiment, extraCations = 0, co2Lost = 0): number {
  let leaving = co2Lost;
  const species = experiment.parts.flatMap((part): Species[] => {
    const acidBase = benchById[part.id]?.acidBase;
    if (!Number.isFinite(part.pct) || part.pct <= 0) return [];
    if (!acidBase) return buffers(part.id, part.pct);
    const formulaUnits = acidBase.molPerPct * part.pct;
    // Carbon dioxide that has left takes its carbonate with it and leaves the sodium behind.
    const gone = (CARBONATES as readonly string[]).includes(part.id) ? Math.min(leaving, formulaUnits) : 0;
    leaving -= gone;
    return [{
      acidBase,
      concentration: (formulaUnits - gone) * (acidBase.sites ?? 1),
      cations: formulaUnits * (acidBase.cations ?? 0),
    }];
  });
  // Plain water stays at 7 unless something has put a base into it (the trace of chalk, C10-19).
  if (species.length === 0 && extraCations <= 0) return 7;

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
