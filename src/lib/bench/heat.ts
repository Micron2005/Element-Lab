import { bathOfRun, bathParts } from "./bath";
import { waterBoilingPointC } from "./conditions";
import { benchById } from "./library";
import type { Experiment } from "./types";

/**
 * C11-3 and C11-4: the heat a pot makes as it is mixed, and the fire a burning liquid can start. Both are hazards
 * of MAKING a mix, whatever the finished piece is like, so the run shows them and counts them "while mixing".
 */

/** Water in latex, in parts of one: the rest is rubber (the same share as reactions.ts takes). */
const LATEX_WATER = 0.4;
/** The water a pot holds, in parts of 100: water, the 2 % acetic acid of the library (98 % water) and the water of latex. */
export function potWater(experiment: Pick<Experiment, "parts">): number {
  return experiment.parts.reduce((sum, { id, pct }) => sum + (id === "water" ? pct : id === "acetic-acid" ? 0.98 * pct : id === "latex" ? LATEX_WATER * pct : 0), 0);
}

/**
 * Heat given off as a solid dissolves in water, in kJ per mole, with its molar mass and the grams of water one gram
 * needs to dissolve (from its solubility near 20 °C). Enthalpies of solution at infinite dilution, 25 °C:
 * - sodium hydroxide −44.5 kJ/mol; calcium chloride (anhydrous) −81.3 kJ/mol: CRC Handbook of Chemistry and Physics,
 *   "Enthalpy of solution of electrolytes". The dihydrate of calcium chloride gives about half.
 * - iron(III) chloride −151 kJ/mol and zinc chloride −73 kJ/mol: from the NBS tables of heats of formation, from memory.
 * - citric acid takes heat up, +18 kJ/mol (from memory): the pot cools a little.
 * Copper sulfate is left out: the blue pentahydrate takes up 12 kJ/mol, the white anhydrous salt gives off 66.
 */
export const HEAT_OF_DISSOLVING: Record<string, { kJPerMol: number; molarMass: number; waterPerGram: number }> = {
  "sodium-hydroxide": { kJPerMol: 44.5, molarMass: 40.0, waterPerGram: 0.9 },
  cacl2: { kJPerMol: 81.3, molarMass: 110.98, waterPerGram: 1.34 },
  fecl3: { kJPerMol: 151, molarMass: 162.2, waterPerGram: 1.1 },
  zncl2: { kJPerMol: 73, molarMass: 136.3, waterPerGram: 0.23 },
  "citric-acid": { kJPerMol: -18, molarMass: 192.12, waterPerGram: 0.7 },
};
/**
 * Heat of neutralising, per mole of water formed: H⁺ + OH⁻ → H₂O gives 55.8 kJ at 25 °C (CRC Handbook; school books
 * give 57 for strong acid with strong base at working strength). The weak acids here differ by 1 or 2 kJ.
 */
export const HEAT_OF_NEUTRALISING_KJ = 55.8;
/** Lye on baking soda: HCO₃⁻ + OH⁻ → CO₃²⁻ + H₂O, 40.9 kJ/mol from the heats of formation of the ions (NBS tables, from memory). */
const HEAT_LYE_ON_BICARBONATE_KJ = 40.9;
/** Moles of acid hydrogen that lye takes, per gram. The library's acetic acid is a 2 % solution. */
export const ACID_MOL_PER_GRAM: Record<string, number> = { "citric-acid": 3 / 192.12, "formic-acid": 1 / 46.03, "acetic-acid": 0.02 / 60.05 };
/**
 * Heat a gram of mix takes to warm by one kelvin, in J: water 4.18, everything else taken as 2.0 (solids and organic
 * liquids lie between 1 and 2.5). A 30 % lye solution measures about 3.5 J/(g·K), which this gives.
 */
const CP_WATER = 4.18;
const CP_OTHER = 2.0;
/** The least rise that is said at all, in kelvin: below it the pot is lukewarm at most. */
export const HEAT_SAID_FROM_K = 15;
/**
 * From this temperature a splash scalds: water at 60 °C burns skin through in about 5 seconds (Moritz and Henriques,
 * Am. J. Pathol. 23, 695, 1947; the figure behind hot-water rules).
 */
export const SCALDS_FROM_C = 60;

export type HeatLevel = "none" | "warm" | "scalds" | "boils";
export interface MixingHeat {
  /** Heat given off in 100 g of mix, in kJ. */
  kJ: number;
  /** What that heat does to the pot if none is lost, in kelvin. */
  riseK: number;
  /** The temperature it would reach, capped at the boil. */
  finalC: number;
  level: HeatLevel;
  /** The ingredients that make the heat. */
  sources: string[];
  /** Lye is among them: what spits is corrosive. */
  caustic: boolean;
}

/**
 * The heat of mixing of a pot: dissolving and neutralising, summed for 100 g, and the rise in temperature it would
 * give if the pot lost none of it (everything tipped in at once). Dry powders side by side do not react.
 */
export function mixingHeat(experiment: Experiment): MixingHeat {
  const amount = (id: string) => experiment.parts.reduce((sum, part) => sum + (part.id === id && part.pct > 0 ? part.pct : 0), 0);
  const total = experiment.parts.reduce((sum, part) => sum + Math.max(part.pct, 0), 0);
  const none: MixingHeat = { kJ: 0, riseK: 0, finalC: experiment.conditions.tempC, level: "none", sources: [], caustic: false };
  if (total <= 0) return none;
  const scale = 100 / total;
  const water = potWater(experiment) * scale;
  const formic = amount("formic-acid") * scale;
  // Nothing dissolves or neutralises without a liquid. Formic acid is one.
  if (water + formic < 0.5) return none;
  let kJ = 0;
  const sources = new Set<string>();
  for (const [id, { kJPerMol, molarMass, waterPerGram }] of Object.entries(HEAT_OF_DISSOLVING)) {
    const grams = amount(id) * scale;
    if (grams <= 0 || water <= 0) continue;
    const dissolved = Math.min(grams, water / waterPerGram);
    kJ += (dissolved / molarMass) * kJPerMol;
    if (kJPerMol > 0 && dissolved > 0) sources.add(id);
  }
  const lyeMol = (amount("sodium-hydroxide") * scale) / 40.0;
  let lyeLeft = lyeMol;
  for (const [id, molPerGram] of Object.entries(ACID_MOL_PER_GRAM)) {
    const taken = Math.min(lyeLeft, amount(id) * scale * molPerGram);
    if (taken <= 0) continue;
    kJ += taken * HEAT_OF_NEUTRALISING_KJ;
    lyeLeft -= taken;
    if (taken * HEAT_OF_NEUTRALISING_KJ >= 0.5) { sources.add("sodium-hydroxide"); sources.add(id); }
  }
  const onSoda = Math.min(lyeLeft, (amount("sodium-bicarbonate") * scale) / 84.01);
  if (onSoda > 0 && water > 0) kJ += onSoda * HEAT_LYE_ON_BICARBONATE_KJ;
  const cp = (CP_WATER * water + CP_OTHER * (100 - water)) / 100;
  const riseK = Math.max(0, (kJ * 1000) / (100 * cp));
  const boilC = waterBoilingPointC(experiment.conditions.pressureKPa);
  const reach = experiment.conditions.tempC + riseK;
  const level: HeatLevel = riseK < HEAT_SAID_FROM_K ? "none" : reach >= boilC ? "boils" : reach >= SCALDS_FROM_C ? "scalds" : "warm";
  return { kJ, riseK, finalC: Math.min(reach, boilC), level, sources: [...sources], caustic: lyeMol > 0 };
}

/**
 * Flash points: the temperature from which the vapour over a liquid lights at a spark or flame, by the share of the
 * liquid in its mix with water (by mass), in °C, closed cup.
 * - ethanol: 13 °C neat (NFPA 325; CRC Handbook), 17 °C at 96 %, and with water 20 °C at 80 %, 24 °C at 50 %,
 *   36 °C at 20 %, 49 °C at 10 %, 62 °C at 5 % (the table of The Engineering ToolBox; Anton Paar's flash point
 *   guide gives 13, 20.5, 23.5 and 47.5 °C for 100, 75, 50 and 10 %).
 * - methanol: 11 °C neat (NFPA 325), 12 °C down to 80 %, 24 °C at 50 %, 54 °C at 10 % (The Engineering ToolBox,
 *   by mass); the steps between are read off a straight line.
 * - formic acid: 50 °C for the 90 % acid, 69 °C neat in an open cup (NIOSH Pocket Guide, from memory); taken as
 *   50 °C from 85 % up. Thinner acid is not classed as burning.
 * The library's acetic acid is a 2 % solution: it does not burn (glacial acetic acid would, from 39 °C).
 */
export const FLASH_POINTS: Record<string, [sharePct: number, flashC: number][]> = {
  ethanol: [[100, 13], [96, 17], [80, 20], [70, 21], [60, 22], [50, 24], [40, 26], [30, 29], [20, 36], [10, 49], [5, 62]],
  methanol: [[100, 11], [80, 12], [50, 24], [10, 54]],
  "formic-acid": [[100, 50], [85, 50]],
};
/** The flash point of a liquid at its share (in percent, by mass) of its mix with water. Undefined where it is too thin to light. */
export function flashPointC(id: string, sharePct: number): number | undefined {
  const table = FLASH_POINTS[id];
  if (!table) return undefined;
  if (sharePct >= table[0][0]) return table[0][1];
  for (let index = 1; index < table.length; index += 1) {
    const [high, highC] = table[index - 1];
    const [low, lowC] = table[index];
    if (sharePct >= low) return lowC + ((highC - lowC) * (sharePct - low)) / (high - low);
  }
  return undefined;
}
/** The least of a burning liquid that counts, in parts of 100 of the mix: 4 g in a 200 g batch. See OVEN_FILLS_FROM_G. */
export const FIRE_FROM_PCT = 2;
/**
 * A closed 60 L kitchen oven is explosive from about 4 g of ethanol: its lower limit in air is 3.3 % by volume
 * (NFPA 325), 60 L × 0.033 = 2.0 L of vapour, 2.0 / 24.5 L/mol = 0.081 mol, × 46 g/mol = 3.7 g.
 */
export const OVEN_FILLS_FROM_G = 4;
/** A run is heated (oven, hot plate) from this temperature on, or where it is heat-cured. */
export const HEATED_FROM_C = 40;

export interface FireRisk {
  id: string;
  /** Its flash point at the strength it has here. */
  flashC: number;
  /** In the bath, not the pot. */
  inBath: boolean;
  /** The run is heated: an oven or a hot plate, where the vapour gathers and the heater lights it. */
  heated: boolean;
}
/**
 * The liquids of this run whose vapour can light at the temperature of the run: in the pot at their strength there,
 * or as the bath. Only in air: under nitrogen or in a vacuum there is nothing for the vapour to burn with.
 */
export function fireRisks(experiment: Experiment): FireRisk[] {
  const { tempC, atmosphere, forming } = experiment.conditions;
  if (atmosphere !== "air") return [];
  const heated = forming === "heat-cure" || tempC >= HEATED_FROM_C;
  const total = experiment.parts.reduce((sum, part) => sum + Math.max(part.pct, 0), 0);
  const found: FireRisk[] = [];
  const water = potWater(experiment);
  for (const id of Object.keys(FLASH_POINTS)) {
    const pct = experiment.parts.reduce((sum, part) => sum + (part.id === id && part.pct > 0 ? part.pct : 0), 0);
    if (total > 0 && (100 * pct) / total >= FIRE_FROM_PCT) {
      const flashC = flashPointC(id, (100 * pct) / (pct + water));
      if (flashC !== undefined && tempC >= flashC) found.push({ id, flashC, inBath: false, heated });
    }
  }
  const bathId = bathOfRun(experiment);
  if (bathId && benchById[bathId]) {
    for (const part of bathParts(bathId)) {
      const flashC = flashPointC(part.id, part.pct);
      if (flashC !== undefined && tempC >= flashC && !found.some((one) => one.id === part.id)) found.push({ id: part.id, flashC, inBath: true, heated });
    }
  }
  return found;
}
