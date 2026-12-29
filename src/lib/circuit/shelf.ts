import { fromItem } from "../motion/bought";
import { emptyDesign } from "../motion/doc";
import { easyJob } from "../motion/size";
import type { Design } from "../motion/types";
import { arrange } from "./layout";
import { wire } from "./doc";
import { ELECTRIC_ITEMS, fromMotion, wireUp, type Joined, type Ready } from "./fromMotion";
import { OWN } from "./own";
import type { Circuit, OwnPart } from "./types";

/** The motors and actuators a circuit can drive, ready to be put on the desk. */
export interface Shelved { id: string; name: string; family: string; own: OwnPart }
let made: Shelved[] | null = null;
export const shelved = (): Shelved[] => (made ??= ELECTRIC_ITEMS.flatMap((item) => {
  const ready = fromMotion(easyJob({ ...emptyDesign(item.name, "bought"), bought: fromItem(item) }));
  return "why" in ready ? [] : [{ id: item.id, name: item.name, family: item.family, own: ready.own }];
}));

export type Placed = { circuit: Circuit; driver: string | null } | Exclude<Joined, Ready>;
/** A new circuit with this motor in it: with its driver, board and code, or alone when no driver here is strong enough. */
export function placed(design: Design, name: string, es: boolean): Placed {
  const ready = fromMotion(design);
  if ("why" in ready) return ready;
  const wired = wireUp(ready, name.slice(0, 60), es);
  return wired ?? { driver: null, circuit: arrange(wire(name.slice(0, 60), { m: [OWN + ready.own.id] }, [], [ready.own])) };
}
