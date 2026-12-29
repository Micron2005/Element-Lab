import { WATER_REACTIVE_METAL_IDS } from "./elementIngredients";
import { benchById } from "./library";
import type { Experiment } from "./types";

/** Why two things must never meet. Each has words of its own: bench.reaction.reason.violent.<why>. */
export type Why = "alcohol" | "halogen" | "fluorine" | "gases" | "air" | "metalAir" | "peroxideFuel" | "peroxideSplits" | "sulfur" | "ironSulfur" | "wetMetal";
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

/** The least that counts, in percent of the mix: a trace warms up and is gone. */
const TRACE = 0.05;

/** Every pair in the mix that catches fire, bursts or boils over, whatever else is there. */
export function clashes(experiment: Experiment): Clash[] {
  const share = new Map<string, number>();
  let total = 0;
  for (const { id, pct } of experiment.parts) if (pct > 0 && benchById[id]) { share.set(id, (share.get(id) ?? 0) + pct); total += pct; }
  if (!total) return [];
  const pct = (id: string) => (100 * (share.get(id) ?? 0)) / total;
  const present = [...share.keys()].filter((id) => pct(id) >= TRACE);
  const found: Clash[] = [];
  const pairs = (why: Why, left: readonly string[], right: readonly string[]) => {
    for (const a of left) for (const b of right) if (a !== b && present.includes(a) && present.includes(b) && !found.some((one) => (one.a === a && one.b === b) || (one.a === b && one.b === a))) found.push({ why, a, b });
  };
  const water = pct("water");
  const dry = water + pct("latex") < 5;
  const air = experiment.conditions.atmosphere === "air";

  pairs("alcohol", EAGER, ALCOHOLS);
  pairs("wetMetal", WATER_REACTIVE_METAL_IDS, WATERY);
  pairs("halogen", BURN_IN_HALOGEN, el("Cl", "Br"));
  pairs("halogen", NEEDS_NO_HEAT_WITH_IODINE, el("I"));
  pairs("fluorine", el("F"), present.filter((id) => !FLUORINE_PROOF.has(id)));
  pairs("gases", el("H"), el("O", "Cl"));
  // White phosphorus is kept under water, and the heavy alkali metals under oil.
  if (air && present.includes("element-p") && water < pct("element-p")) found.push({ why: "air", a: "element-p", b: "element-o" });
  if (air) for (const id of el("Rb", "Cs")) if (present.includes(id)) found.push({ why: "metalAir", a: id, b: "element-o" });
  const peroxide = pct("hydrogen-peroxide");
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
