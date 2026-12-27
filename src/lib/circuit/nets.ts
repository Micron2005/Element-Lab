import { pinOf, type Circuit } from "./types";

/** Which pins are joined together. A pin with no wire is in a net of its own. */
export interface Nets {
  /** Net number of each connected pin, by "part.pin". */
  of: Map<string, number>;
  pins: string[][];
}

export function findNets(circuit: Circuit): Nets {
  const parent = new Map<string, string>();
  const root = (pin: string): string => {
    let at = pin;
    while (parent.get(at) !== at) at = parent.get(at)!;
    for (let next = pin; next !== at; ) {
      const up = parent.get(next)!;
      parent.set(next, at);
      next = up;
    }
    return at;
  };
  for (const { a, b } of circuit.wires) {
    for (const pin of [a, b]) if (!parent.has(pin)) parent.set(pin, pin);
    parent.set(root(a), root(b));
  }
  const number = new Map<string, number>();
  const of = new Map<string, number>();
  const pins: string[][] = [];
  for (const pin of parent.keys()) {
    const top = root(pin);
    if (!number.has(top)) {
      number.set(top, pins.length);
      pins.push([]);
    }
    of.set(pin, number.get(top)!);
    pins[number.get(top)!].push(pin);
  }
  return { of, pins };
}

export const wiresAt = (circuit: Circuit, pin: string) => circuit.wires.filter((wire) => wire.a === pin || wire.b === pin);
export const partOf = (circuit: Circuit, ref: string) => circuit.parts.find((part) => part.id === pinOf(ref)[0]);
