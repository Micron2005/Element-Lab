import { partDef, type PartDef, type PinDef } from "./catalog";
import { findNets } from "./nets";
import type { Circuit, CircuitPart } from "./types";

export interface Node {
  part: CircuitPart;
  def: PartDef;
  pin: PinDef;
  ref: string;
  /** For a pin of a board: what it is used for. "idle" when the code never touches it. */
  mode?: PinMode;
}
export type PinMode = "read" | "pull" | "drive" | "idle";
/** What each pin of a board that runs code was seen to do, by part and pin. */
export type Uses = ReadonlyMap<string, PinMode>;

export const runsCode = (part: CircuitPart) => part.options.by === "code";
/** The circuit as nets with the parts around them. */
export interface Graph {
  circuit: Circuit;
  parts: { part: CircuitPart; def: PartDef; pins: PinDef[] }[];
  netOf: (part: string, pin: string) => number | undefined;
  nets: Node[][];
  modeOf: (part: CircuitPart, pin: string) => PinMode;
}

export function graphOf(circuit: Circuit, uses: Uses = new Map()): Graph {
  const modeOf: Graph["modeOf"] = (part, pin) => (runsCode(part) ? uses.get(`${part.id}.${pin}`) ?? "idle" : (part.options[pin] ?? "read") === "read" ? "read" : "drive");
  const { of, pins } = findNets(circuit);
  const nets: Node[][] = pins.map(() => []);
  const parts = circuit.parts.flatMap((part) => {
    const def = partDef(part.kind, circuit.own);
    return def ? [{ part, def, pins: def.pins(part) }] : [];
  });
  for (const { part, def, pins: list } of parts) for (const pin of list) {
    const ref = `${part.id}.${pin.id}`;
    const net = of.get(ref);
    if (net !== undefined) nets[net].push({ part, def, pin, ref, ...(pin.role === "both" ? { mode: modeOf(part, pin.id) } : {}) });
  }
  return { circuit, parts, netOf: (part, pin) => of.get(`${part}.${pin}`), nets, modeOf };
}

const COIL = /^c[12]$/;
/** Every net that can be reached from these ones by going through parts. */
export function reach(graph: Graph, from: (number | undefined)[], blocked: { parts?: (part: CircuitPart, def: PartDef) => boolean; nets?: number[]; /** Follows the current itself: the coil of a relay is not joined to its contacts, and nothing flows from a gate or base. */ current?: boolean; /** Relays whose coil leads nowhere, while their contacts stay a way through. */ coils?: string[] } = {}): Set<number> {
  const seen = new Set<number>();
  const todo = from.filter((net): net is number => net !== undefined && !blocked.nets?.includes(net));
  while (todo.length) {
    const net = todo.pop()!;
    if (seen.has(net)) continue;
    seen.add(net);
    for (const { part, def, pin: at } of graph.nets[net]) {
      if (blocked.parts?.(part, def)) continue;
      if (blocked.current && def.group === "switch" && at.role === "in") continue;
      const dead = def.kind === "relay" && blocked.coils?.includes(part.id);
      if (dead && COIL.test(at.id)) continue;
      for (const pin of def.pins(part)) {
        if (dead && COIL.test(pin.id)) continue;
        if (blocked.current && ((def.kind === "relay" && COIL.test(at.id) !== COIL.test(pin.id)) || (def.group === "switch" && pin.role === "in"))) continue;
        const next = graph.netOf(part.id, pin.id);
        if (next !== undefined && !seen.has(next) && !blocked.nets?.includes(next)) todo.push(next);
      }
    }
  }
  return seen;
}

/**
 * Two parts that do not measure from the same place: nothing but the two themselves joins the minus of one to the minus of the other.
 * A signal between them then means nothing, to the one that sends it as little as to the one that gets it.
 */
export function apart(graph: Graph, a: string, b: string): boolean {
  const minus = (id: string) => graph.parts.find((item) => item.part.id === id)?.pins.filter((pin) => pin.role === "minus").map((pin) => graph.netOf(id, pin.id)).filter((net): net is number => net !== undefined) ?? [];
  const [from, to] = [minus(a), minus(b)];
  if (!from.length || !to.length) return true;
  const near = reach(graph, from, { parts: (part) => part.id === a || part.id === b });
  return !to.some((net) => near.has(net));
}

/** Sources of power: batteries, USB, a bench supply, or a board fed by its own cable. */
export const supplies = (graph: Graph) => graph.parts.flatMap(({ part, def, pins }) => {
  if (def.plus && def.minus) return [{ part, plus: graph.netOf(part.id, def.plus), minus: graph.netOf(part.id, def.minus) }];
  return def.group === "board" && part.options.usb === "yes" ? [{ part, plus: undefined, minus: pins.filter((pin) => pin.role === "minus").map((pin) => graph.netOf(part.id, pin.id)).find((net) => net !== undefined) }] : [];
});

/** Things a person or the world changes, and the two ends to try. */
export interface Input {
  part: string;
  key: string;
  low: string | number;
  high: string | number;
  person: boolean;
  /**
   * Z17-13: a toggle that stays where it is put, as an on/off switch does. Letting go of a button lets it spring back;
   * letting go of a switch leaves it as it was, so a board fed through one does not lose its power at the end of the run.
   */
  stays?: boolean;
  /** It has more ways than these two, so that these change nothing says little. */
  many?: boolean;
}
/** The keys that the code looks for, or the first there is. Trying all of them would take very long. */
const keysIn = (graph: Graph, keys: string) => { const all = graph.parts.map(({ part }) => part.code ?? "").join("\n"); return [...all.matchAll(/(?:==|case)\s*['"]([0-9A-D*#])['"]/g)].map((found) => found[1]).find((key) => keys.includes(key)) ?? keys[0]; };
/** What a trial does with a module: how it is at rest, and what is done to it. */
const SENSES: Record<string, (graph: Graph) => Omit<Input, "part">[]> = {
  sonar: () => [{ key: "cm", low: 200, high: 5, person: false }], dht: () => [{ key: "celsius", low: 10, high: 45, person: false, many: true }], wire1: () => [{ key: "celsius", low: 5, high: 80, person: false }],
  bme280: () => [{ key: "celsius", low: 5, high: 60, person: false, many: true }], mpu6050: () => [{ key: "tiltX", low: 0, high: 80, person: false, many: true }], bh1750: () => [{ key: "light", low: 1, high: 10000, person: false }],
  pir: () => [{ key: "moving", low: "no", high: "yes", person: false }], soil: () => [{ key: "wet", low: 5, high: 95, person: false }], gas: () => [{ key: "ppm", low: 0, high: 8000, person: false }], sound: () => [{ key: "loud", low: 40, high: 105, person: false }],
  lineEye: () => [{ key: "sees", low: "white", high: "black", person: false }], touch: () => [{ key: "press", low: "no", high: "yes", person: true }], rfid: () => [{ key: "held", low: "none", high: "card", person: true, many: true }],
  keypad: (graph) => [{ key: "press", low: "none", high: keysIn(graph, "123A456B789C*0#D"), person: true, many: true }], infrared: () => [{ key: "press", low: "none", high: "1", person: true, many: true }],
  turner: () => [{ key: "place", low: 0, high: 5, person: false, many: true }], stick: () => [{ key: "x", low: 0, high: 100, person: false, many: true }],
};
export function inputsOf(graph: Graph): Input[] {
  return graph.parts.flatMap(({ part, def }): Input[] => {
    if (def.kind === "button" || def.kind === "switch") return [{ part: part.id, key: "closed", low: "no", high: "yes", person: true, ...(def.kind === "switch" ? { stays: true } : {}) }];
    if (def.kind === "tilt") return [{ part: part.id, key: "tilted", low: "no", high: "yes", person: false }];
    const senses = SENSES[def.kind];
    if (senses) return senses(graph).map((item) => ({ part: part.id, ...item }));
    const ends: Record<string, [string, number, number]> = { ldr: ["light", 1, 10000], ntc: ["celsius", 0, 80], distance: ["cm", 80, 10], hall: ["field", 0, 60] };
    if (def.group === "own" && def.values.some((item) => item.key === "level")) return [{ part: part.id, key: "level", low: 0, high: 100, person: false }];
    const end = ends[def.kind];
    return end ? [{ part: part.id, key: end[0], low: end[1], high: end[2], person: false }] : [];
  });
}
export function withInputs(circuit: Circuit, set: [Input, boolean][]): Circuit {
  const parts = circuit.parts.map((part) => {
    const mine = set.filter(([input]) => input.part === part.id);
    if (!mine.length) return part;
    const next = { ...part, values: { ...part.values }, options: { ...part.options } };
    for (const [input, on] of mine) {
      const value = on ? input.high : input.low;
      if (typeof value === "number") next.values[input.key] = value;
      else next.options[input.key] = value;
    }
    return next;
  });
  return { ...circuit, parts };
}
