import { bathOfRun, bathParts } from "./bath";
import { WATER_REACTIVE_METAL_IDS } from "./elementIngredients";
import { benchById } from "./library";
import type { Experiment } from "./types";

/** Why two things must never meet. Each has words of its own: bench.reaction.reason.violent.<why>. */
export type Why = "alcohol" | "halogen" | "fluorine" | "gases" | "air" | "metalAir" | "peroxideFuel" | "peroxideSplits" | "sulfur" | "ironSulfur" | "wetMetal" | "peracid" | "phosphine" | "hypochlorite" | "mercuryVapour";
export interface Clash { why: Why; a: string; b: string }

const el = (...symbols: string[]) => symbols.map((symbol) => `element-${symbol.toLowerCase()}`);
/** They give their outer electrons away to an alcohol at once. Calcium does so only slowly. */
const EAGER = ["sodium-metal", ...el("Li", "K", "Rb", "Cs", "Sr", "Ba", "Ra")];
const ALCOHOLS = ["ethanol", "methanol", "glycerol", "hfip"];
/** They hold water that does not show in the list. */
const WATERY = ["latex", "hydrogen-peroxide"];
const BURN_IN_HALOGEN = [...WATER_REACTIVE_METAL_IDS, "iron-powder", "sulfur", ...el("Al", "Mg", "Zn", "Ti", "Zr", "Hf", "P", "As", "Sb", "Sn")];
const NEEDS_NO_HEAT_WITH_IODINE = [...EAGER, ...el("Al", "Mg", "Zn", "P")];
/** What even fluorine leaves alone, or only covers with a thin skin. */
const FLUORINE_PROOF = new Set(el("He", "Ne", "Ar", "Kr", "N", "O", "F", "Ni", "Cu", "Pt"));
const SPLITS_PEROXIDE = ["fecl3", "cuso4", "silver-np", "iron-powder", "gold-np", "sodium-hydroxide", ...el("Mn", "Pt", "Pd", "Cu", "Pb", "Co", "Os", "Hg")];
const BURNS_WITH_SULFUR = [...EAGER, ...el("Zn", "Al", "Mg", "Ca")];

/** From this temperature a run counts as warmed (the same line as the fire rule draws). */
const WARM_FROM_C = 40;
/** The least that counts, in percent of the mix: a trace warms up and is gone. */
const TRACE = 0.05;

/** Every pair in the mix that catches fire, bursts or boils over, whatever else is there. */
export function clashes(experiment: Experiment): Clash[] {
  const share = new Map<string, number>();
  let total = 0;
  for (const { id, pct } of experiment.parts) if (pct > 0 && benchById[id]) { share.set(id, (share.get(id) ?? 0) + pct); total += pct; }
  if (!total) return [];
  // C11-1: the jet meets its bath, each at its own strength. A pair clashes all the same with one partner in the bath.
  const bath = new Map((bathOfRun(experiment) ? bathParts(bathOfRun(experiment) as string) : []).map((part) => [part.id, part.pct]));
  const pct = (id: string) => Math.max((100 * (share.get(id) ?? 0)) / total, bath.get(id) ?? 0);
  const present = [...new Set([...share.keys(), ...bath.keys()])].filter((id) => pct(id) >= TRACE);
  const found: Clash[] = [];
  const pairs = (why: Why, left: readonly string[], right: readonly string[]) => {
    for (const a of left) for (const b of right) if (a !== b && present.includes(a) && present.includes(b) && !found.some((one) => (one.a === a && one.b === b) || (one.a === b && one.b === a))) found.push({ why, a, b });
  };
  // What keeps a pot safe (water over white phosphorus) or makes it dry is the pot's own: the dope is mixed before it meets its bath.
  const inPot = (id: string) => (100 * (share.get(id) ?? 0)) / total;
  const water = inPot("water");
  const dry = water + inPot("latex") < 5;
  const air = experiment.conditions.atmosphere === "air";

  pairs("alcohol", EAGER, ALCOHOLS);
  pairs("wetMetal", WATER_REACTIVE_METAL_IDS, WATERY);
  pairs("halogen", BURN_IN_HALOGEN, el("Cl", "Br"));
  pairs("halogen", NEEDS_NO_HEAT_WITH_IODINE, el("I"));
  pairs("fluorine", el("F"), present.filter((id) => !FLUORINE_PROOF.has(id)));
  pairs("gases", el("H"), el("O", "Cl"));
  // White phosphorus is kept under water, and the heavy alkali metals under oil.
  if (air && present.includes("element-p") && water < inPot("element-p")) found.push({ why: "air", a: "element-p", b: "element-o" });
  if (air) for (const id of el("Rb", "Cs")) if (present.includes(id)) found.push({ why: "metalAir", a: id, b: "element-o" });
  const peroxide = pct("hydrogen-peroxide");
  const warm = experiment.conditions.tempC >= WARM_FROM_C;
  // C11-13: four hazards with a name of their own.
  // Formic acid and hydrogen peroxide make performic acid, HCOOH + H₂O₂ ⇌ HCOOOH + H₂O: it decomposes violently when
  // strong (above about half) or warm (Bretherick's Handbook of Reactive Chemical Hazards; from memory).
  if (peroxide >= 8 && pct("formic-acid") >= 10) pairs("peracid", ["formic-acid"], ["hydrogen-peroxide"]);
  // White phosphorus in warm lye: P₄ + 3 NaOH + 3 H₂O → PH₃ + 3 NaH₂PO₂, the textbook way to make phosphine, which
  // comes with a little diphosphine and lights by itself in air.
  if (warm && pct("sodium-hydroxide") >= 2) pairs("phosphine", el("P"), ["sodium-hydroxide"]);
  // Chlorine in an alcohol: hydrogen chloride and heat, and alkyl hypochlorites, which explode in light or when warm.
  pairs("hypochlorite", el("Cl"), ["ethanol", "methanol"]);
  // Mercury: air over it at 20 °C holds about 13 mg/m³ (0.16 Pa), some 600 times the 0.02 mg/m³ limit for workplace
  // air, and the vapour pressure about doubles with every 10 °C (CRC Handbook figures, from memory).
  if (warm && present.includes("element-hg")) found.push({ why: "mercuryVapour", a: "element-hg", b: "element-hg" });
  if (peroxide >= 20) {
    const fuels = present.filter((id) => ["protein", "polymer"].includes(benchById[id].category) || ["ethanol", "methanol", "glycerol", "sorbitol", "acetic-acid", "formic-acid", "citric-acid", "graphene", "cnt", "cnf", "sulfur"].includes(id));
    if (fuels.reduce((sum, id) => sum + pct(id), 0) >= 2) pairs("peroxideFuel", ["hydrogen-peroxide"], fuels);
  }
  if (peroxide >= 8) pairs("peroxideSplits", ["hydrogen-peroxide"], SPLITS_PEROXIDE);
  if (dry && pct("sulfur") >= 5) pairs("sulfur", BURNS_WITH_SULFUR.filter((id) => pct(id) >= 5), ["sulfur"]);
  // Iron and sulfur need heat to start. From there they glow through by themselves.
  if (dry && pct("sulfur") >= 5 && pct("iron-powder") >= 5 && experiment.conditions.tempC >= 200) pairs("ironSulfur", ["iron-powder"], ["sulfur"]);
  return found;
}
