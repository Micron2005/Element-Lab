import { partDef } from "../circuit/catalog";
import { findNets } from "../circuit/nets";
import type { Circuit, CircuitPart } from "../circuit/types";
import type { CoilSpec } from "./coil";
import { feetOf, footOf, withRing, type Foot, type Need, type Rect } from "./footprints";
import { leastGap } from "./makers";
import type { Board, Place, Side, XY } from "./types";

/** Something that is soldered to the board: a part of the circuit, or a small one that a chip needs beside it. */
export interface Item {
  id: string;
  /** Printed on the board: R1, C2. */
  mark: string;
  part?: CircuitPart;
  /** For a small part beside a chip: which chip, and what it is. */
  need?: Need & { chip: string };
  feet: Foot[];
  foot: Foot;
  place: Place;
  /** New in the circuit: it waits below the board until it gets a place. */
  waiting: boolean;
}
export interface PadOn {
  item: string;
  pin: string;
  ref: string;
  net: number;
  at: XY;
  size: XY;
  round: boolean;
  hole: number;
  side: Side;
  /** One piece of metal inside the part with the other pads of this name. */
  joined: boolean;
}
export interface Net {
  /** One of its pins, which names it. */
  key: string;
  /** Joined to something. Pins that are left open have a net of their own. */
  used: boolean;
}
/** Copper of coils, as it lies on the board. The ends still belong to a net, the rest is the part itself. */
export interface CoilOn { item: string; lines: { layer: number; width: number; points: XY[]; net: number }[]; dots: { at: XY; hole: number; across: number }[] }
export interface Laid { board: Board; items: Item[]; pads: PadOn[]; nets: Net[]; /** Net of a pin, by "part.pin". */ netOf: Map<string, number>; coils: CoilOn[]; /** What the coils on it were drawn from. */ specs: Map<string, CoilSpec> }

const LETTER: Record<string, string> = {
  resistor: "R", knob: "RV", cap: "C", coil: "L", fuse: "F", polyfuse: "F", led: "D", rgb: "D", diode: "D", schottky: "D", zener: "D", button: "SW", switch: "SW", relay: "K",
  npn: "Q", pnp: "Q", nmos: "Q", pmos: "Q", ldr: "R", ntc: "R", tilt: "SW", buzzer: "LS", aa: "BT", coin: "BT", nine: "BT", lithium: "BT", uno: "A", pico: "A", esp32: "A",
};
const letterOf = (part: CircuitPart, foot: Foot) => LETTER[part.kind] ?? (foot.off ? "J" : "U");
export const HOME: Place = { at: [0, 0], turn: 0, side: "top", foot: "" };
/** What capacitors are sold for, in volts. */
const RATED = [6.3, 10, 16, 25, 35, 50, 63, 100, 200, 450];
export const helperId = (chip: string, need: string) => `${chip}~${need}`;
/** Pins of helper capacitors and resistors. */
const NEED_FEET = (need: Need, style: Board["style"], volts: number): Foot[] => feetOf({ kind: need.kind, values: { farads: need.value, rated: need.volts ?? volts, ohms: need.value }, options: { type: need.value >= 4e-5 ? "can" : "small", watts: "0.25" } }, [], style);

export const spin = ([x, y]: XY, turn: number): XY => (turn === 90 ? [-y, x] : turn === 180 ? [-x, -y] : turn === 270 ? [y, -x] : [x, y]);
/** From the part's own drawing to the board. On the bottom it is seen through the board, so left and right change places. */
export const onBoard = (place: Place, [x, y]: XY): XY => { const [a, b] = spin([place.side === "bottom" ? -x : x, y], place.turn); return [place.at[0] + a + 0, place.at[1] + b + 0]; };
export function rectOn(place: Place, [l, t, r, b]: Rect): Rect {
  const [p, q] = [onBoard(place, [l, t]), onBoard(place, [r, b])];
  return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])];
}

/** Room that pads of one part keep between them when they are made larger: what the board asks for, and no less than its maker leaves. */
export const padRoom = (board: Pick<Board, "gap" | "maker" | "copper">): number => Math.max(board.gap, leastGap(board.maker, board.copper));
/** Copper this board wants around the holes for the legs of a part, at least. 0 when its drawing stays as it is. */
export const ringFor = (board: Pick<Board, "ring" | "rings">, id: string): number => Math.max(board.ring ?? 0, board.rings?.[id] ?? 0);
/** The parts of a circuit as they lie on its board, every pad with the net it belongs to. */
export function lay(circuit: Circuit, board: Board): Laid {
  const items: Item[] = [];
  const count = new Map<string, number>();
  const mark = (letter: string) => { const n = (count.get(letter) ?? 0) + 1; count.set(letter, n); return `${letter}${n}`; };
  const links = circuit.wires.map(({ a, b }) => ({ a, b }));
  const most = Math.max(5, ...circuit.parts.map((part) => part.values.volts ?? (part.kind === "nine" ? 9 : part.kind === "aa" ? 1.6 * Number(part.options.cells) : part.kind === "lithium" ? 4.2 * Number(part.options.cells) : 0)));
  const [across, down] = board.shape === "round" ? [board.size[0], board.size[0]] : board.size;
  let row = -across / 2;
  const room = padRoom(board);
  const add = (id: string, letter: (foot: Foot) => string, feet: Foot[], more: Partial<Item>) => {
    if (!feet.length) return null;
    const given = board.places[id];
    const foot = withRing(footOf(feet, given?.foot)!, ringFor(board, id), room);
    let place = given ?? HOME;
    // One layer of copper is underneath: legs go through the board and are soldered there, flat parts sit there.
    if (board.layers === 1 && !foot.coils) place = { ...place, side: foot.pads.some((pad) => pad.hole) ? "top" : "bottom" };
    if (!given) {
      const [l, t, r] = foot.solid.reduce((all, one) => [Math.min(all[0], one[0]), Math.min(all[1], one[1]), Math.max(all[2], one[2]), Math.max(all[3], one[3])] as Rect);
      place = { ...place, at: [Math.round((row - l) * 10) / 10, Math.round((down / 2 + 3 - t) * 10) / 10] };
      row += r - l + 2;
    }
    const item: Item = { id, mark: mark(letter(foot)), feet, foot, place, waiting: !given, ...more };
    items.push(item);
    return item;
  };
  // A router or a phone has no pins, so it is never on a board.
  for (const part of circuit.parts) if (partDef(part.kind, circuit.own)?.pins(part).length && (!board.only || board.only === part.id)) add(part.id, (foot) => letterOf(part, foot), feetOf(part, circuit.own, board.style), { part });
  for (const chip of [...items]) for (const plain of chip.foot.needs ?? []) {
    const id = helperId(chip.id, plain.id);
    // A capacitor that is rated too low bursts, so the list says how many volts it has to stand.
    const need = plain.kind === "cap" && !plain.volts ? { ...plain, volts: RATED.find((volts) => volts >= most * 1.5 - 1e-6) ?? RATED.at(-1)! } : plain;
    add(id, () => (need.kind === "cap" ? "C" : "R"), NEED_FEET(need, board.style, most * 1.5), { need: { ...need, chip: chip.id } });
    links.push({ a: `${id}.1`, b: `${chip.id}.${need.a}` }, { a: `${id}.2`, b: `${chip.id}.${need.b}` });
  }
  const found = findNets({ wires: links } as Circuit);
  const netOf = new Map(found.of);
  const nets: Net[] = found.pins.map((pins) => ({ key: [...pins].sort()[0], used: true }));
  const pads = items.flatMap((item) => item.foot.pads.map((pad): PadOn => {
    const ref = `${item.id}.${pad.pin}`;
    let net = netOf.get(ref);
    // Links between coils are made on the board, so several pads share one that the circuit does not know.
    if (net === undefined && item.foot.coils) { net = nets.length; nets.push({ key: ref, used: true }); netOf.set(ref, net); }
    if (net === undefined || pad.pin === "~nc" || pad.pin === "~open") {
      net = nets.length;
      nets.push({ key: ref, used: false });
      if (pad.pin !== "~nc" && pad.pin !== "~open") netOf.set(ref, net);
    }
    const flip = item.place.turn % 180 !== 0;
    return { item: item.id, pin: pad.pin, ref, net, at: onBoard(item.place, pad.at), size: flip ? [pad.size[1], pad.size[0]] : pad.size, round: Boolean(pad.round), hole: pad.hole ?? 0, side: item.place.side, joined: Boolean(item.foot.joined) };
  }));
  const coils = items.flatMap((item): CoilOn[] => item.foot.coils ? [{
    item: item.id,
    lines: item.foot.coils.lines.map((line) => ({ layer: item.place.side === "bottom" ? board.layers - 1 - line.layer : line.layer, width: line.width, points: line.points.map((p) => onBoard(item.place, p)), net: line.pin ? netOf.get(`${item.id}.${line.pin}`) ?? -1 : -1 })),
    dots: item.foot.coils.dots.map((dot) => ({ ...dot, at: onBoard(item.place, dot.at) })),
  }] : []);
  const specs = new Map(items.flatMap((item): [string, CoilSpec][] => { const spec = item.foot.coils && circuit.own.find((one) => item.part?.kind.endsWith(one.id))?.coil; return spec ? [[item.id, spec]] : []; }));
  return { board, items, pads, nets, netOf, coils, specs };
}
export const solidsOf = (item: Item): Rect[] => item.foot.solid.map((rect) => rectOn(item.place, rect));
/** Layers a pad has copper on. */
export const padOnLayer = (pad: PadOn, layer: number, layers: number) => pad.hole > 0 || layers === 1 || layer === (pad.side === "top" ? 0 : layers - 1);
