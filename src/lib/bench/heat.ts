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

/**
 * C12-1: a metal powder in a salt of a nobler metal trades places with it, and that sets free far more heat than
 * dissolving does. Heats of reaction per mole of powder, in kJ, from the heats of formation of the ions in water (Mg²⁺ −467,
 * Zn²⁺ −154, Mn²⁺ −221, Fe²⁺ −89, Fe³⁺ −48.5, Al³⁺ −531, Cu²⁺ +65 kJ/mol; NBS tables, from memory):
 * - with copper, M + Cu²⁺ → M²⁺ + Cu (aluminium takes one and a half);
 * - with iron(III), M + 2 Fe³⁺ → M²⁺ + 2 Fe²⁺ (aluminium takes three). What the iron(II) does after that is left out, so this is a low figure.
 */
const SWAPS: Record<string, { molarMass: number; copper: [kJ: number, ions: number]; iron: [kJ: number, ions: number] }> = {
  "element-mg": { molarMass: 24.305, copper: [532, 1], iron: [548, 2] },
  "element-al": { molarMass: 26.982, copper: [628, 1.5], iron: [653, 3] },
  "element-mn": { molarMass: 54.938, copper: [286, 1], iron: [302, 2] },
  "element-zn": { molarMass: 65.38, copper: [219, 1], iron: [235, 2] },
  "iron-powder": { molarMass: 55.845, copper: [154, 1], iron: [170, 2] },
};
/** Molar masses of the two salts, without the water that crystals hold. */
const SWAP_SALTS = { cuso4: 159.61, fecl3: 162.2 } as const;
/** Chloride opens the skin of oxide that keeps aluminium from copper sulfate. */
const CHLORIDES = ["nacl", "cacl2", "fecl3", "zncl2"];
/** The least of a powder and of a salt that is said, in parts of 100. Below it, it is a tarnish. */
const SWAP_FROM_PCT = 0.5;
/**
 * Metal powder in acid, M + 2 H⁺ → M²⁺ + H₂, from the same heats of formation. The one that gives its electrons most easily goes first.
 * Iron is left out (89 kJ/mol): citric and formic acid take about 5 g an hour from a square metre of it, and 10 g of ordinary powder
 * have about half a square metre, so its heat is spread over hours and the pot stays lukewarm (an estimate). Its hydrogen is said.
 */
const IN_ACID_KJ: [id: string, kJ: number][] = [["element-mg", 467], ["element-mn", 221], ["element-zn", 154]];
/**
 * Z17-4: superglue gives about 58 kJ as a mole of it (125 g) links up (ethyl cyanoacrylate; figure from memory of calorimetry papers), 0.46 kJ a gram.
 * A drop loses that to what it lies on. A pool of it on something that sets it off all at once cannot.
 */
const SUPERGLUE_KJ_PER_G = 58 / 125.1;
/** What sets superglue off at once, and from how many parts of 100: water, cotton and paper, baking soda (the model maker's trick), lye. */
const SETS_SUPERGLUE: Record<string, number> = { water: 1, cnf: 2, "sodium-bicarbonate": 1, "sodium-hydroxide": 0.5 };
/** The heat of superglue that sets all at once in this mix: kJ in 100 g, the rise if none is lost, and what sets it off. */
export function superglueHeat(experiment: Experiment): { kJ: number; riseK: number; with: string[] } | null {
  const total = experiment.parts.reduce((sum, part) => sum + Math.max(part.pct, 0), 0);
  if (total <= 0) return null;
  const share = (id: string) => (100 * experiment.parts.reduce((sum, part) => sum + (part.id === id ? Math.max(part.pct, 0) : 0), 0)) / total;
  const starters = Object.keys(SETS_SUPERGLUE).filter((id) => (id === "water" ? (100 * potWater(experiment)) / total : share(id)) >= SETS_SUPERGLUE[id]);
  const glue = share("cyanoacrylate");
  // Acid is what keeps it liquid in the bottle.
  if (!starters.length || glue <= 0 || share("formic-acid") + share("citric-acid") >= 0.1) return null;
  const water = (100 * potWater(experiment)) / total;
  const kJ = glue * SUPERGLUE_KJ_PER_G;
  const riseK = (kJ * 1000) / (CP_WATER * water + CP_OTHER * (100 - water));
  return riseK >= HEAT_SAID_FROM_K ? { kJ, riseK, with: starters } : null;
}
/** Aluminium in lye, Al + OH⁻ + 3 H₂O → Al(OH)₄⁻ + 1½ H₂: about 415 kJ/mol. It is how drain cleaner boils. */
const ALUMINIUM_IN_LYE_KJ = 415;

/**
 * The metal powders of this run that trade places with the metal of a salt in the pot or the bath, and the salts.
 * `gas`: those that bubble hydrogen off as well: iron(III) chloride is as sour as an acid, and magnesium eats water itself
 * in any sour salt. Zinc, manganese and iron in copper sulfate only get a coat of copper and heat.
 */
export function swappingMetals(experiment: Experiment): { metals: string[]; salts: ("cuso4" | "fecl3")[]; gas: string[] } {
  const total = experiment.parts.reduce((sum, part) => sum + Math.max(part.pct, 0), 0);
  const bathId = bathOfRun(experiment);
  const bath = bathId && benchById[bathId] ? bathParts(bathId) : [];
  const share = (id: string) => (total > 0 ? (100 * experiment.parts.reduce((sum, part) => sum + (part.id === id ? Math.max(part.pct, 0) : 0), 0)) / total : 0);
  const wet = total > 0 && ((100 * potWater(experiment)) / total >= 1 || bath.some(({ id }) => id === "water"));
  const has = (id: string) => share(id) >= SWAP_FROM_PCT || bath.some((part) => part.id === id);
  const salts = wet ? (["cuso4", "fecl3"] as const).filter(has) : [];
  const metals = salts.length ? Object.keys(SWAPS).filter((id) => share(id) >= SWAP_FROM_PCT && (id !== "element-al" || CHLORIDES.some(has))) : [];
  return { metals, salts: metals.length ? salts : [], gas: metals.filter((id) => salts.includes("fecl3") || id === "element-mg") };
}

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
  /** A metal powder is among them: it heats up where the powder lies, and may give off hydrogen. */
  metal: boolean;
}

/**
 * The heat of mixing of a pot: dissolving and neutralising, summed for 100 g, and the rise in temperature it would
 * give if the pot lost none of it (everything tipped in at once). Dry powders side by side do not react.
 */
export function mixingHeat(experiment: Experiment): MixingHeat {
  const amount = (id: string) => experiment.parts.reduce((sum, part) => sum + (part.id === id && part.pct > 0 ? part.pct : 0), 0);
  const total = experiment.parts.reduce((sum, part) => sum + Math.max(part.pct, 0), 0);
  const none: MixingHeat = { kJ: 0, riseK: 0, finalC: experiment.conditions.tempC, level: "none", sources: [], caustic: false, metal: false };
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
    // C12-10: lye dissolves in formic acid as it does in water, before it is neutralised.
    const liquid = id === "sodium-hydroxide" ? water + formic : water;
    if (grams <= 0 || liquid <= 0) continue;
    const dissolved = Math.min(grams, liquid / waterPerGram);
    kJ += (dissolved / molarMass) * kJPerMol;
    if (kJPerMol > 0 && dissolved > 0) sources.add(id);
  }
  const lyeMol = (amount("sodium-hydroxide") * scale) / 40.0;
  let lyeLeft = lyeMol;
  let acidLeft = 0;
  for (const [id, molPerGram] of Object.entries(ACID_MOL_PER_GRAM)) {
    const taken = Math.min(lyeLeft, amount(id) * scale * molPerGram);
    acidLeft += Math.max(0, amount(id) * scale * molPerGram - taken);
    if (taken <= 0) continue;
    kJ += taken * HEAT_OF_NEUTRALISING_KJ;
    lyeLeft -= taken;
    if (taken * HEAT_OF_NEUTRALISING_KJ >= 0.5) { sources.add("sodium-hydroxide"); sources.add(id); }
  }
  const onSoda = Math.min(lyeLeft, (amount("sodium-bicarbonate") * scale) / 84.01);
  if (onSoda > 0 && water > 0) kJ += onSoda * HEAT_LYE_ON_BICARBONATE_KJ;
  // C12-1: metal powders. The noblest salt is used first, and what is left of the powder goes on with the next.
  let metal = false;
  const powder = (id: string) => (amount(id) * scale) / SWAPS[id].molarMass;
  const left = new Map(Object.keys(SWAPS).map((id) => [id, powder(id)]));
  const react = (id: string, moles: number, each: number, other: string[]) => {
    if (moles <= 0) return;
    kJ += moles * each;
    left.set(id, (left.get(id) ?? 0) - moles);
    if (moles * each >= 0.5) { metal = true; sources.add(id); for (const one of other) sources.add(one); }
  };
  if (water > 0) {
    const swap = swappingMetals({ ...experiment, conditions: { ...experiment.conditions, forming: "beaker" } });
    for (const salt of (["fecl3", "cuso4"] as const).filter((id) => swap.salts.includes(id))) {
      let ions = (amount(salt) * scale) / SWAP_SALTS[salt];
      for (const id of swap.metals) {
        const [each, takes] = SWAPS[id][salt === "cuso4" ? "copper" : "iron"];
        const moles = Math.min(left.get(id) ?? 0, ions / takes);
        ions -= moles * takes;
        react(id, moles, each, [salt]);
      }
    }
  }
  if (lyeLeft > 0 && water > 0) react("element-al", Math.min(left.get("element-al") ?? 0, lyeLeft), ALUMINIUM_IN_LYE_KJ, ["sodium-hydroxide"]);
  else for (const [id, each] of IN_ACID_KJ) {
    const moles = Math.min(left.get(id) ?? 0, acidLeft / 2);
    react(id, moles, each, Object.keys(ACID_MOL_PER_GRAM).filter((acid) => amount(acid) > 0));
    acidLeft -= 2 * moles;
  }
  const cp = (CP_WATER * water + CP_OTHER * (100 - water)) / 100;
  const riseK = Math.max(0, (kJ * 1000) / (100 * cp));
  const boilC = waterBoilingPointC(experiment.conditions.pressureKPa);
  const reach = experiment.conditions.tempC + riseK;
  const level: HeatLevel = riseK < HEAT_SAID_FROM_K ? "none" : reach >= boilC ? "boils" : reach >= SCALDS_FROM_C ? "scalds" : "warm";
  return { kJ, riseK, finalC: Math.min(reach, boilC), level, sources: [...sources], caustic: lyeMol > 0, metal };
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
 * - superglue (ethyl cyanoacrylate): 80 to 90 °C, closed cup (safety sheets, from memory); taken as 85 °C. C12-4.
 * The library's acetic acid is a 2 % solution: it does not burn (glacial acetic acid would, from 39 °C).
 */
export const FLASH_POINTS: Record<string, [sharePct: number, flashC: number][]> = {
  ethanol: [[100, 13], [96, 17], [80, 20], [70, 21], [60, 22], [50, 24], [40, 26], [30, 29], [20, 36], [10, 49], [5, 62]],
  methanol: [[100, 11], [80, 12], [50, 24], [10, 54]],
  "formic-acid": [[100, 50], [85, 50]],
  cyanoacrylate: [[100, 85], [85, 85]],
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
/**
 * C12-9: the same sum for each liquid, rounded, from its lower limit in air by volume: methanol 6 % (NFPA 325), 60 × 0.06 / 24.5 × 32 = 4.7 g;
 * formic acid 18 % (safety sheets, from memory), 60 × 0.18 / 24.5 × 46 = 20 g. None is known here for superglue.
 */
export const OVEN_FILLS_G: Record<string, number> = { ethanol: OVEN_FILLS_FROM_G, methanol: 5, "formic-acid": 20 };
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
