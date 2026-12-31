import { atomicNumber, elementFacts } from "../inside/elements";
import { elementSymbolOf } from "./elementIngredients";
import { benchById } from "./library";
import type { Experiment } from "./types";

export type Loose = "liquid" | "powder" | "frozen" | "gas";

const stateOf = (id: string): "liquid" | "solid" | "gas" => {
  const symbol = elementSymbolOf(id);
  if (symbol) return elementFacts(atomicNumber(symbol) as number, "en").state as "liquid" | "solid" | "gas";
  const item = benchById[id];
  return item?.viscosityPas !== undefined || item?.category === "solvent" || item?.boilC !== undefined ? "liquid" : "solid";
};
/** Liquids that are water or mostly water: water, the 2 % vinegar, and latex, which comes as rubber in water. */
const WATER_BEARING = ["water", "acetic-acid", "latex"];
/**
 * The °C by which each percent of salt, alcohol, acid or glycerol in the water lowers its freezing point. A rough
 * middle figure (from memory): table salt lowers it by about 0.6 °C for each percent, calcium chloride by 0.5 to 0.9,
 * ethanol by 0.4 and glycerol by 0.3. Polymers and proteins hardly lower it at all.
 */
const FREEZE_DROP_PER_PCT = 0.5;
/** Below this many °C the water in the mix is ice, or nothing where the mix has no water. */
export function waterFreezesBelowC(parts: Experiment["parts"]): number | undefined {
  const amount = (wanted: (id: string) => boolean) => parts.reduce((sum, part) => sum + (part.pct > 0 && benchById[part.id] && wanted(part.id) ? part.pct : 0), 0);
  const water = amount((id) => WATER_BEARING.includes(id));
  if (water < 1) return undefined;
  const lowers = amount((id) => !WATER_BEARING.includes(id) && ["salt", "solvent", "acid-base", "additive"].includes(benchById[id].category));
  return -FREEZE_DROP_PER_PCT * ((100 * lowers) / (lowers + water));
}
/** The water in this mix is ice at the temperature set. One rule for the run and for every test on it. */
export function waterFrozen({ parts, conditions }: Experiment): boolean {
  const freezes = waterFreezesBelowC(parts);
  return freezes !== undefined && conditions.tempC < freezes;
}
/** What a mix is that did not set: not all of them can be poured. */
export function looseState({ parts, conditions }: Experiment): Loose {
  const share = { liquid: 0, solid: 0, gas: 0 };
  for (const part of parts) if (part.pct > 0 && benchById[part.id]) share[stateOf(part.id)] += part.pct;
  if (share.gas > 0 && share.liquid + share.solid === 0) return "gas";
  // A few drops only make a powder damp.
  if (share.solid > 0 && share.liquid < share.solid * 0.1) return "powder";
  const water = parts.reduce((sum, part) => sum + (part.id === "water" ? part.pct : 0), 0);
  // Salt, alcohol or acid lowers the point where water turns to ice: see waterFreezesBelowC.
  return water > share.liquid * 0.9 && waterFrozen({ parts, conditions }) ? "frozen" : "liquid";
}
