import { BOARDS, partDef, type PartDef } from "./catalog";
import { graphOf } from "./graph";
import { pinOf, type Circuit, type CircuitPart } from "./types";

/** Everything is placed on a grid. One step is this many pixels at normal size. */
export const STEP = 12;
export type Side = "left" | "right" | "top" | "bottom";
export interface Spot {
  x: number;
  y: number;
  side: Side;
}
export interface Shape {
  /** Size of the body, in steps, around the middle. */
  w: number;
  h: number;
  pins: Record<string, Spot>;
}

const row = (ids: string[], y: number, side: Side, gap = 2): Record<string, Spot> => Object.fromEntries(ids.map((id, k) => [id, { x: (k - (ids.length - 1) / 2) * gap, y, side }]));
const column = (ids: string[], x: number, side: Side, top: number): Record<string, Spot> => Object.fromEntries(ids.map((id, k) => [id, { x, y: top + 2 * k, side }]));

/** Bodies of modules that need more room than their pins do, in steps. */
const SIZES: Record<string, (part: CircuitPart) => [number, number]> = {
  oled: () => [12, 8], keypad: () => [16, 14], tft: () => [18, 20], rfid: () => [16, 8], sonar: () => [10, 4],
  lcd: ({ options }) => (options.size === "20 × 4" ? [22, 10] : [20, 6]), lcdWires: ({ options }) => (options.size === "20 × 4" ? [32, 10] : [32, 6]),
  matrix: ({ options }) => (options.blocks === "4" ? [30, 8] : [10, 10]),
  strip: ({ options, values }) => { const n = Math.round(values.count); const side = Math.ceil(Math.sqrt(n)); return options.shape === "ring" ? [n > 24 ? 18 : 12, n > 24 ? 18 : 12] : options.shape === "square" ? [Math.max(6, 2 * Math.ceil(side * 0.8)), Math.max(6, 2 * Math.ceil(side * 0.8))] : [Math.max(6, 2 * Math.min(18, Math.ceil(Math.min(30, n) * 0.6))), Math.max(4, 2 * Math.ceil((1.4 * Math.ceil(n / 30)) / 2))]; },
};
/** Body and pins of a part before it is turned. */
export function shapeOf(def: PartDef, part: CircuitPart): Shape {
  const ids = def.pins(part).map((pin) => pin.id);
  if (def.kind === "router") return { w: 8, h: 6, pins: {} };
  if (def.kind === "phone") return { w: 6, h: 9, pins: {} };
  if (def.group === "power") return { w: 8, h: 4, pins: column(ids, 5, "right", -1) };
  if (SIZES[def.kind]) { const [w, h] = SIZES[def.kind](part); return { w, h, pins: row(ids, h / 2 + 1, "bottom") }; }
  if (def.kind === "relayBoard") return { w: 8, h: 6, pins: { ...column(["vcc", "gnd", "in"], -5, "left", -2), ...column(["no", "com", "nc"], 5, "right", -2) } };
  if (def.kind === "relay") return { w: 8, h: 6, pins: { ...column(["c1", "c2"], -5, "left", -1), ...column(["no", "com", "nc"], 5, "right", -2) } };
  if (def.look === "servo") return { w: 8, h: 6, pins: column(ids, -5, "left", -2) };
  if (["npn", "pnp"].includes(def.kind)) return { w: 4, h: 4, pins: { c: { x: 1, y: -3, side: "top" }, b: { x: -3, y: 0, side: "left" }, e: { x: 1, y: 3, side: "bottom" } } };
  if (["nmos", "pmos"].includes(def.kind)) return { w: 4, h: 4, pins: { d: { x: 1, y: -3, side: "top" }, g: { x: -3, y: 0, side: "left" }, s: { x: 1, y: 3, side: "bottom" } } };
  if (def.look === "chip" || def.kind === "shifter" || def.kind === "servos16" || def.look === "board") {
    const left = BOARDS[def.kind]?.left ?? Math.ceil(ids.length / 2);
    const high = Math.max(left, ids.length - left);
    const w = def.look === "board" ? 14 : 8;
    return { w, h: 2 * high, pins: { ...column(ids.slice(0, left), -w / 2 - 1, "left", 1 - high), ...column(ids.slice(left), w / 2 + 1, "right", 1 - high) } };
  }
  if (ids.length === 2) return { w: 4, h: ["motor", "gearmotor", "solenoid", "buzzer", "button", "slide", "swinger", "rod"].includes(def.look) ? 4 : 2, pins: { [ids[0]]: { x: -3, y: 0, side: "left" }, [ids[1]]: { x: 3, y: 0, side: "right" } } };
  return { w: Math.max(4, ids.length * 2), h: 4, pins: row(ids, 3, "bottom") };
}

const SIDES: Side[] = ["right", "bottom", "left", "top"];
const spin = (x: number, y: number, turn: number): [number, number] => (turn === 90 ? [-y, x] : turn === 180 ? [-x, -y] : turn === 270 ? [y, -x] : [x, y]);

/** Where a pin is on the desk, and which way its wire leaves. */
export function spotOf(circuit: Circuit, ref: string): Spot | null {
  const [id, pin] = pinOf(ref);
  const part = circuit.parts.find((item) => item.id === id);
  const def = part && partDef(part.kind, circuit.own);
  const spot = def && shapeOf(def, part).pins[pin];
  if (!spot) return null;
  const [x, y] = spin(spot.x, spot.y, part.turn);
  return { x: part.at[0] + x, y: part.at[1] + y, side: SIDES[(SIDES.indexOf(spot.side) + part.turn / 90) % 4] };
}

/** Half the room a part takes, pins and name included. */
export function roomOf(circuit: Circuit, part: CircuitPart): [number, number] {
  const def = partDef(part.kind, circuit.own);
  if (!def) return [3, 3];
  const shape = shapeOf(def, part);
  const xs = Object.values(shape.pins).map((pin) => Math.abs(pin.x));
  const ys = Object.values(shape.pins).map((pin) => Math.abs(pin.y));
  const [w, h] = [Math.max(shape.w / 2, ...xs), Math.max(shape.h / 2, ...ys)];
  return part.turn % 180 ? [h + 1, w + 1] : [w + 1, h + 1];
}

/** The nearest free place to put a part. */
export function freeSpot(circuit: Circuit, part: CircuitPart, near: [number, number]): [number, number] {
  const [w, h] = roomOf(circuit, part);
  const clear = (x: number, y: number) => circuit.parts.every((other) => {
    if (other.id === part.id) return true;
    const [ow, oh] = roomOf(circuit, other);
    return Math.abs(other.at[0] - x) >= w + ow || Math.abs(other.at[1] - y) >= h + oh;
  });
  for (let far = 0; far < 200; far += 2) for (const [x, y] of ring(far)) if (clear(near[0] + x, near[1] + y)) return [near[0] + x, near[1] + y];
  return near;
}
function ring(far: number): [number, number][] {
  if (!far) return [[0, 0]];
  const list: [number, number][] = [];
  for (let k = -far; k <= far; k += 2) list.push([k, far], [far, k], [k, -far], [-far, k]);
  return list.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
}

/** Space between parts above each other, so that wires and names have room. */
const GAP = 3;

/** Lays a circuit out from left to right, in the order power and signals reach the parts. */
export function arrange(circuit: Circuit): Circuit {
  const graph = graphOf(circuit);
  const level = new Map<string, number>();
  const rails = new Set(graph.nets.flatMap((nodes, net) => (nodes.some((node) => node.pin.role === "minus" || node.pin.role === "give") || nodes.length > 5 ? [net] : [])));
  let now = graph.parts.filter(({ def }) => def.group === "power");
  if (!now.length) now = graph.parts.slice(0, 1);
  for (const { part } of now) level.set(part.id, 0);
  for (let depth = 1; level.size < graph.parts.length; depth += 1) {
    const reached = new Set(now.flatMap(({ part, pins }) => pins.flatMap((pin) => { const net = graph.netOf(part.id, pin.id); return net === undefined || pin.role === "minus" || (depth > 1 && rails.has(net)) ? [] : graph.nets[net].map((node) => node.part.id); })));
    now = graph.parts.filter(({ part }) => reached.has(part.id) && !level.has(part.id));
    if (!now.length) now = graph.parts.filter(({ part }) => !level.has(part.id)).slice(0, 1);
    for (const { part } of now) level.set(part.id, depth);
  }
  // No column taller than about a screen: the rest goes in a column of its own.
  const columns: CircuitPart[][] = [];
  for (let depth = 0; depth <= Math.max(0, ...level.values()); depth += 1) {
    let list: CircuitPart[] = [];
    let high = 0;
    // Boards last: their wires reach far, and nothing small ends up behind them.
    const here = graph.parts.filter((item) => level.get(item.part.id) === depth).sort((a, b) => Number(a.def.group === "board") - Number(b.def.group === "board"));
    for (const { part } of here) {
      const need = roomOf(circuit, part)[1] * 2 + GAP;
      if (list.length && high + need > 44) {
        columns.push(list);
        [list, high] = [[], 0];
      }
      list.push(part);
      high += need;
    }
    if (list.length) columns.push(list);
  }
  const at = new Map<string, [number, number]>();
  let x = 0;
  for (const list of columns) {
    const wide = Math.max(...list.map((part) => roomOf(circuit, part)[0]));
    let y = -list.reduce((sum, part) => sum + roomOf(circuit, part)[1], 0) - ((list.length - 1) * GAP) / 2;
    x += wide;
    for (const part of list) {
      const half = roomOf(circuit, part)[1];
      at.set(part.id, [Math.round(x), Math.round(y + half)]);
      y += 2 * half + GAP;
    }
    x += wide + 3;
  }
  return { ...circuit, parts: circuit.parts.map((part) => ({ ...part, at: at.get(part.id) ?? part.at })) };
}
