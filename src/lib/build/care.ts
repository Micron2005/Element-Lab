import { flashPointC } from "../bench/heat";
import type { Fluid } from "./mixes";
import { msg, type Msg } from "./types";

/**
 * Z17-5: what has to be said before a liquid is sent out of a nozzle or a hose, whatever the sums say about its reach.
 *
 * Fire: a mist lights far more easily than the liquid in a dish, also below its flash point, because the drops are warmed by the
 * flame itself. So every liquid that has a flash point at its strength here counts, and oil in a nozzle too (the reason workshops
 * shield hydraulic hoses).
 */
const OILS = ["oil"];
/** From how many parts of 100 a splash in the eye or on the skin does harm (class limits of the EU rules on labelling mixtures, rounded down; from memory). */
const BURNS_FROM: Record<string, number> = { "sodium-hydroxide": 0.5, "formic-acid": 2, hfip: 1, "hydrogen-peroxide": 5, fecl3: 3, zncl2: 3, cuso4: 3, "citric-acid": 10, "acetic-acid": 10, methanol: 3 };

export function careNotes(fluid: Fluid, nozzle: boolean): Msg[] {
  const share = (id: string) => fluid.parts.reduce((sum, part) => sum + (part.id === id ? part.pct : 0), 0);
  const water = share("water");
  const lights = fluid.parts.some(({ id, pct }) => pct > 0 && (flashPointC(id, (100 * share(id)) / (share(id) + water)) !== undefined || (nozzle && OILS.includes(id) && share(id) > water)));
  const burns = Object.keys(BURNS_FROM).filter((id) => share(id) >= BURNS_FROM[id]);
  return [
    ...(lights ? [msg(nozzle ? "build.care.mist" : "build.care.fire")] : []),
    ...(burns.length ? [msg("build.care.burns", { by: msg(`build.liquid.${burns[0]}`) })] : []),
  ];
}
