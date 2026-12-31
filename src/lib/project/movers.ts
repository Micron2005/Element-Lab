import { partDef } from "../circuit/catalog";
import { isMove, type Moves } from "../circuit/moves";
import { OWN } from "../circuit/own";
import type { Circuit, CircuitPart, OwnPart } from "../circuit/types";
import { LIBRARY } from "../motion/library";

/** The kinds of the catalogue that move something. Their force is not in the catalogue, so they cannot be tried against a load. */
export const CATALOG_MOVERS = ["motor", "gearmotor", "servo", "solenoid", "stepper"] as const;
export type CatalogMover = (typeof CATALOG_MOVERS)[number];
/** Goes round, or goes along a line. A magnet that holds counts as one that pulls along a line. */
export type Motion = "turns" | "pushes";

export interface Mover {
  /** The id of the part in the circuit. */
  id: string;
  kind: string;
  /** How it moves: one of the catalogue's kinds, or how a part of the user's own behaves. */
  behaviour: CatalogMover | Moves;
  /** Typed in from a data sheet or taken from the Motors library: its force is known and it can be tried against a load. */
  own: OwnPart | null;
  motion: Motion;
  /** What its force is counted in. */
  unit: "N" | "N·m";
  /** The hardest it can be set to work against, in that unit. Null: its force is not known. */
  most: number | null;
  /** It says when it is pulled in, so it can open a way out. */
  pulls: boolean;
  /** What one weighs, from the Motors library. Null when that does not say. */
  grams: number | null;
  /** The most its data sheet allows it to push with, where that is less than what the sums give held still. Null: the sums have the last word. */
  rated: number | null;
}

const TURNS: readonly string[] = ["motor", "gearmotor", "servo", "stepper", "turns", "three", "steps", "flips", "swings"];
const PULLS: readonly string[] = ["solenoid", "slides", "flips", "holds", "warms"];

/**
 * A screw drive is sold by the force it may be loaded with. Held still at full voltage the sums give more, since they count the current that would flow then.
 * The force at the current its data sheet names for its full load is the one to plan with.
 */
function ratedOf(own: OwnPart): number | null {
  if (own.behaviour !== "travels") return null;
  const { each, amps, rub, keeps } = own.numbers as Record<string, number | undefined>;
  if (!each || !amps || !keeps) return null;
  const force = Math.max(0, each * amps - (rub ?? 0)) * (keeps / 100);
  return force > 0 ? force : null;
}

/** Parts of the user's own keep the name of the library item they came from, and that is where their weight is. */
const gramsOf = (own: OwnPart): number | null => LIBRARY.find((item) => item.name === own.name)?.n.grams || null;

export function moverOf(circuit: Circuit, part: CircuitPart): Mover | null {
  if (part.kind.startsWith(OWN)) {
    const own = circuit.own.find((item) => item.id === part.kind.slice(OWN.length));
    if (!own || !isMove(own.behaviour)) return null;
    const against = partDef(part.kind, circuit.own)?.values.find((value) => value.key === "against");
    const motion: Motion = TURNS.includes(own.behaviour) ? "turns" : "pushes";
    return { id: part.id, kind: part.kind, behaviour: own.behaviour, own, motion, unit: motion === "turns" ? "N·m" : "N", most: against?.max ?? null, pulls: PULLS.includes(own.behaviour), grams: gramsOf(own), rated: ratedOf(own) };
  }
  if (!(CATALOG_MOVERS as readonly string[]).includes(part.kind)) return null;
  const motion: Motion = TURNS.includes(part.kind) ? "turns" : "pushes";
  return { id: part.id, kind: part.kind, behaviour: part.kind as CatalogMover, own: null, motion, unit: motion === "turns" ? "N·m" : "N", most: null, pulls: PULLS.includes(part.kind), grams: null, rated: null };
}

/** Everything in a circuit that moves something, in the order it is in. */
export const moversOf = (circuit: Circuit): Mover[] => circuit.parts.flatMap((part) => moverOf(circuit, part) ?? []);
