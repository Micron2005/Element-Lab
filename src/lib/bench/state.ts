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
/** What a mix is that did not set: not all of them can be poured. */
export function looseState({ parts, conditions }: Experiment): Loose {
  const share = { liquid: 0, solid: 0, gas: 0 };
  for (const part of parts) if (part.pct > 0 && benchById[part.id]) share[stateOf(part.id)] += part.pct;
  if (share.gas > 0 && share.liquid + share.solid === 0) return "gas";
  // A few drops only make a powder damp.
  if (share.solid > 0 && share.liquid < share.solid * 0.1) return "powder";
  const water = parts.reduce((sum, part) => sum + (part.id === "water" ? part.pct : 0), 0);
  // Salt, alcohol or acid keeps water liquid below 0 °C. Without them it is ice.
  const kept = parts.some((part) => part.id !== "water" && part.pct >= 0.5 && ["salt", "solvent", "acid-base", "additive"].includes(benchById[part.id]?.category ?? ""));
  return water > share.liquid * 0.9 && conditions.tempC < 0 && !kept ? "frozen" : "liquid";
}
