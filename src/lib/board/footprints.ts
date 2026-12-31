import { partDef, type PartDef } from "../circuit/catalog";
import type { CircuitPart, OwnPart } from "../circuit/types";
import { coilFoot, type Coils } from "./coil";
import { apart, padShape } from "./geometry";
import type { XY } from "./types";

/** One piece of copper that a leg is soldered to. With a hole it goes through every layer. */
export interface Pad {
  /** The pin it belongs to. Pins that start with "~" are on the chip but not in the circuit. */
  pin: string;
  at: XY;
  size: XY;
  round?: boolean;
  hole?: number;
}
export type Rect = [left: number, top: number, right: number, bottom: number];
/** A small part that the chip's data sheet asks for right beside it. */
export interface Need {
  id: string;
  kind: "cap" | "resistor";
  /** Farads or ohms. */
  value: number;
  /** Volts it has to stand, when that is not the supply. */
  volts?: number;
  a: string;
  b: string;
  why: "calm" | "bulk" | "pump" | "inner" | "bypass";
}
export interface Foot {
  id: string;
  /** As it is called in shops. Empty for places where wires are soldered: those have words of their own. */
  label: string;
  pads: Pad[];
  /** Room nothing else can use. */
  solid: Rect[];
  /** What is drawn on the board. */
  body: Rect;
  roundBody?: boolean;
  tall: number;
  /** The part is somewhere else and its wires come here. */
  off?: boolean;
  /** Sizes differ from maker to maker. */
  measure?: boolean;
  /** 1 easy, 2 needs a fine tip and flux, 3 needs hot air or paste. */
  hard: 1 | 2 | 3;
  /** Pads with the same name are one piece of metal inside the part. In a chip they are not: each has to get its own copper. */
  joined?: boolean;
  needs?: Need[];
  /** Copper that is the part itself. */
  coils?: Coils;
}

type Spec = [pin: string, x: number, y: number];
const centre = (list: Pad[], body: Rect): [Pad[], Rect] => {
  const [dx, dy] = [(body[0] + body[2]) / 2, (body[1] + body[3]) / 2];
  return [list.map((pad) => ({ ...pad, at: [pad.at[0] - dx, pad.at[1] - dy] as XY })), [body[0] - dx, body[1] - dy, body[2] - dx, body[3] - dy]];
};
const around = (list: Pad[], body: Rect, more = 0.25): Rect => {
  const xs = [...list.flatMap(({ at, size }) => [at[0] - size[0] / 2, at[0] + size[0] / 2]), body[0], body[2]];
  const ys = [...list.flatMap(({ at, size }) => [at[1] - size[1] / 2, at[1] + size[1] / 2]), body[1], body[3]];
  return [Math.min(...xs) - more, Math.min(...ys) - more, Math.max(...xs) + more, Math.max(...ys) + more];
};
function foot(id: string, label: string, list: Pad[], body: Rect, tall: number, more: Partial<Foot> = {}): Foot {
  const [pads, box] = centre(list, body);
  return { id, label, pads, body: box, solid: [around(pads, box)], tall, hard: list.every((pad) => pad.hole) ? 1 : 2, ...more };
}
const legs = (specs: Spec[], across: number, hole: number, high = across): Pad[] => specs.map(([pin, x, y], k) => ({ pin, at: [x, y], size: [across, high], round: k > 0 || undefined, hole }));
const flats = (specs: Spec[], w: number, h: number): Pad[] => specs.map(([pin, x, y]) => ({ pin, at: [x, y], size: [w, h] }));

/** A part lying down with a leg at each end. */
const axial = (id: string, label: string, pitch: number, long: number, thick: number, pad: number, hole: number, pins: [string, string] = ["1", "2"]) =>
  foot(id, label, legs([[pins[0], 0, 0], [pins[1], pitch, 0]], pad, hole), [pitch / 2 - long / 2, -thick / 2, pitch / 2 + long / 2, thick / 2], thick);
const radial = (id: string, label: string, pitch: number, across: number, tall: number, pad: number, hole: number, pins: [string, string] = ["1", "2"]) =>
  foot(id, label, legs([[pins[0], 0, 0], [pins[1], pitch, 0]], pad, hole), [pitch / 2 - across / 2, -across / 2, pitch / 2 + across / 2, across / 2], tall, { roundBody: true });
const flat = (id: string, label: string, apart: number, pad: XY, long: number, wide: number, tall: number, pins: [string, string] = ["1", "2"]) =>
  foot(id, label, flats([[pins[0], -apart, 0], [pins[1], apart, 0]], ...pad), [-long / 2, -wide / 2, long / 2, wide / 2], tall);

const f0805 = (pins?: [string, string]) => flat("0805", "0805", 0.9125, [1.025, 1.4], 2, 1.25, 0.6, pins);
const f1206 = (pins?: [string, string]) => flat("1206", "1206", 1.4625, [1.125, 1.75], 3.2, 1.6, 0.6, pins);
const to220 = (pins: string[], id = "to220") => foot(id, pins.length === 2 ? "TO-220-2" : "TO-220", pins.length === 2 ? legs([[pins[0], 0, 0], [pins[1], 5.08, 0]], 2, 1.1) : legs(pins.map((pin, k) => [pin, 2.54 * k, 0] as Spec), 1.905, 1.1, 2), [-2.5, -3.2, 7.58, 1.4], 19);
/** Legs bent apart a little, so that they are easy to solder. */
const to92 = (pins: string[]) => foot("to92", "TO-92", legs(pins.map((pin, k) => [pin, 2.54 * k, 0] as Spec), 1.5, 0.8), [0.2, -2.2, 4.9, 1.7], 5);
const sot23 = (one: string, two: string, three: string) => foot("sot23", "SOT-23", flats([[one, -0.9375, -0.95], [two, -0.9375, 0.95], [three, 0.9375, 0]], 1.475, 0.6), [-0.65, -1.45, 0.65, 1.45], 1.1);

/** Two rows of legs. The first one is at the top left and they go round against the clock. */
function rows(id: string, label: string, pins: string[], pitch: number, apart: number, pad: XY, body: XY, tall: number, hole?: number, under?: { pin: string; size: XY }, more: Partial<Foot> = {}): Foot {
  const half = pins.length / 2;
  const list: Pad[] = pins.map((pin, k) => {
    const y = (k < half ? k : pins.length - 1 - k) * pitch - ((half - 1) * pitch) / 2;
    return { pin, at: [k < half ? -apart / 2 : apart / 2, y], size: pad, ...(hole ? { hole, round: k > 0 || undefined } : {}) };
  });
  if (under) list.push({ pin: under.pin, at: [0, 0], size: under.size });
  return foot(id, label, list, [-body[0] / 2, -body[1] / 2, body[0] / 2, body[1] / 2], tall, more);
}
const dip = (pins: string[], more?: Partial<Foot>) => rows(`dip${pins.length}`, `DIP-${pins.length}`, pins, 2.54, pins.length > 20 ? 15.24 : 7.62, [1.6, 1.6], [pins.length > 20 ? 13.7 : 6.35, (pins.length / 2) * 2.54 - 0.5], 4.5, 0.8, undefined, more);
const so = (pins: string[], more?: Partial<Foot>) => rows(`so${pins.length}`, `SOIC-${pins.length}`, pins, 1.27, 4.95, [1.95, 0.6], [3.9, 4.9 + ((pins.length - 8) / 2) * 1.27], 1.6, undefined, undefined, more);
/** Two legs on the right are missing one, as in a 5-leg SOT-23. */
const sot235 = (pins: string[], more?: Partial<Foot>) => foot("sot235", "SOT-23-5", flats([[pins[0], -1.1375, -0.95], [pins[1], -1.1375, 0], [pins[2], -1.1375, 0.95], [pins[3], 1.1375, 0.95], [pins[4], 1.1375, -0.95]], 1.325, 0.6), [-0.8, -1.45, 0.8, 1.45], 1.2, more);

// ---- Wires that come from a part somewhere else ------------------------------------------------------------------------

const line = (id: string, label: string, pins: string[], pitch: number, pad: number, hole: number, deep: number, tall: number): Foot =>
  foot(id, label, legs(pins.map((pin, k) => [pin, k * pitch, 0] as Spec), pad, hole), [-pitch / 2, -deep / 2, (pins.length - 0.5) * pitch, deep / 2], tall, { off: true });
const wires = (pins: string[]) => line("wires", "", pins, 3, 2.2, 1.2, 3, 0);
const bigWires = (pins: string[]) => line("wiresBig", "", pins, 6, 4.4, 2.4, 6, 0);
const header = (pins: string[]) => line("header", "2.54 mm", pins, 2.54, 1.7, 1, 2.54, 8.5);
const screws = (pins: string[]) => line("screws", "5.08 mm", pins, 5.08, 2.6, 1.3, 9.8, 11);
const elsewhere = (pins: string[]): Foot[] => [...(pins.length <= 4 ? [screws(pins)] : []), wires(pins), header(pins), bigWires(pins)];

// ---- Boards that plug in ------------------------------------------------------------------------------------------------

/** The rows of an Uno. This board lies on top of it, so the room between them is free. */
const UNO: Record<string, XY> = {
  "3v3": [7.62, 0], "5v": [10.16, 0], gnd: [12.7, 0], gnd2: [15.24, 0], vin: [17.78, 0],
  a0: [22.86, 0], a1: [25.4, 0], a2: [27.94, 0], a3: [30.48, 0], a4: [33.02, 0], a5: [35.56, 0],
  d0: [35.56, 48.26], d1: [33.02, 48.26], d2: [30.48, 48.26], d3: [27.94, 48.26], d4: [25.4, 48.26], d5: [22.86, 48.26], d6: [20.32, 48.26], d7: [17.78, 48.26],
  d8: [13.72, 48.26], d9: [11.18, 48.26], d10: [8.64, 48.26], d11: [6.1, 48.26], d12: [3.56, 48.26], d13: [1.02, 48.26], gnd3: [-1.52, 48.26],
  "~nc": [0, 0], "~ioref": [2.54, 0], "~reset": [5.08, 0], "~aref": [-4.06, 48.26], "~sda": [-6.6, 48.26], "~scl": [-9.14, 48.26],
};
/** Seen from above with the USB plug on the left. Digital pins are along the top edge there, so y is turned over. */
function uno(): Foot {
  const list = Object.entries(UNO).map(([pin, [x, y]]): Pad => ({ pin, at: [x, 48.26 - y], size: [1.7, 1.7], round: true, hole: 1 }));
  const made = foot("uno", "Arduino Uno R3", list, [-27.94, -2.54, 40.64, 50.8], 0);
  const strip = (test: (pad: Pad) => boolean): Rect => around(made.pads.filter(test), [0, made.pads.find(test)!.at[1], 0, made.pads.find(test)!.at[1]].map((n, k) => (k % 2 ? n : made.pads.find(test)!.at[0])) as Rect, 0.4);
  return { ...made, solid: [strip((pad) => pad.at[1] < 0), strip((pad) => pad.at[1] > 0)] };
}
const twoRows = (id: string, label: string, left: string[], right: string[], apart: number, body: XY, more: Partial<Foot> = {}) => rows(id, label, [...left, ...[...right].reverse()], 2.54, apart, [1.7, 1.7], body, 12, 1, undefined, more);

// ---- Chips ---------------------------------------------------------------------------------------------------------------

const calm = (a: string, b = "gnd", value = 1e-7): Need => ({ id: `c${a}`, kind: "cap", value, a, b, why: "calm" });
const bulk = (a: string, b = "gnd", value = 1e-5): Need => ({ id: `big${a}`, kind: "cap", value, a, b, why: "bulk" });
const RAILS: Need[] = [calm("vcc")];
/** Thermal pads in a grid, so that heat gets away through the board. */
const CHIPS: Record<string, (options: Record<string, string>) => Foot[]> = {
  timer: () => { const pins = ["gnd", "trig", "out", "reset", "ctrl", "thr", "dis", "vcc"]; return [dip(pins, { needs: RAILS }), so(pins, { needs: RAILS })]; },
  opamp: () => [sot235(["out", "vn", "p", "n", "vp"], { needs: [calm("vp", "vn")] })],
  // Two in one package. The other one is unused: its inputs go to minus so that it does not chatter.
  compare: () => { const pins = ["out", "n", "p", "vn", "vn", "vn", "~out2", "vp"]; return [dip(pins, { needs: [calm("vp", "vn")] }), so(pins, { needs: [calm("vp", "vn")] })]; },
  shifter: () => { const pins = ["q1", "q2", "q3", "q4", "q5", "q6", "q7", "gnd", "qh", "mr", "srclk", "rclk", "oe", "ser", "q0", "vcc"]; return [dip(pins, { needs: RAILS }), so(pins, { needs: RAILS })]; },
  // One input less, and it sits on another leg: SN74LVC1G04 beside SN74LVC1G08.
  gate: ({ gate }) => [sot235(gate === "NOT" ? ["~nc", "a", "gnd", "y", "vcc"] : ["a", "b", "gnd", "y", "vcc"], { needs: RAILS })],
  hall: () => [to92(["vcc", "gnd", "out"]), sot23("vcc", "out", "gnd")].map((made) => ({ ...made, needs: [calm("vcc")] })),
  driver1: () => [so(["oa", "vcc", "vcc", "ob", "gnd", "ia", "ib", "gnd"], { needs: [calm("vcc"), bulk("vcc")] })],
  driver2: () => [rows("ssop24", "SSOP-24", ["ao1", "ao1", "gnd", "gnd", "ao2", "ao2", "bo2", "bo2", "gnd", "gnd", "bo1", "bo1", "vm", "vm", "pwmb", "bin2", "bin1", "gnd", "stby", "vcc", "ain1", "ain2", "pwma", "vm"], 0.65, 7, [1.9, 0.4], [5.6, 8.2], 1.6, undefined, undefined, { needs: [calm("vcc"), calm("vm"), bulk("vm")] })],
  driverLimit: () => [rows("hso8", "HSOP-8", ["gnd", "in2", "in1", "ilim", "vm", "out1", "gnd", "out2"], 1.27, 4.95, [1.95, 0.6], [3.9, 4.9], 1.7, undefined, { pin: "gnd", size: [2.4, 3.1] }, { hard: 3, needs: [calm("vm"), bulk("vm", "gnd", 4.7e-5)] })],
  driver3: () => [rows("htssop28", "HTSSOP-28", ["~cpl", "~cph", "~vcp", "vm", "out1", "gnd", "gnd", "out2", "out3", "gnd", "vm", "gnd", "gnd", "gnd", "~v3p3", "sleep", "sleep", "~fault", "~compo", "gnd", "~nc", "en3", "in3", "en2", "in2", "en1", "in1", "gnd"], 0.65, 5.7, [1.1, 0.4], [4.4, 9.7], 1.2, undefined, { pin: "gnd", size: [3.1, 6] },
    { hard: 3, needs: [{ id: "cp", kind: "cap", value: 1e-8, a: "~cph", b: "~cpl", why: "pump" }, { id: "vcp", kind: "cap", value: 1e-7, volts: 16, a: "~vcp", b: "vm", why: "pump" }, { id: "v3", kind: "cap", value: 4.7e-7, volts: 6.3, a: "~v3p3", b: "gnd", why: "inner" }, calm("vm"), { ...calm("vm"), id: "cvm2" }, bulk("vm", "gnd", 1e-4)] })],
  driverLow: () => {
    const names = ["w", "~vcp", "uh", "vh", "wh", "ul", "wl", "gnd", "gnd", "vl", "vio", "~diag", "~1v8", "gnd", "u", "gnd", "v", "vm", "~open", "gnd"];
    const list = names.map((pin, k): Pad => {
      const [edge, n] = [Math.floor(k / 5), (k % 5) * 0.4 - 0.8];
      const at: XY = edge === 0 ? [-1.45, n] : edge === 1 ? [n, 1.45] : edge === 2 ? [1.45, -n] : [-n, -1.45];
      return { pin, at, size: edge % 2 ? [0.2, 0.85] : [0.85, 0.2] };
    });
    list.push({ pin: "gnd", at: [0, 0], size: [1.65, 1.65] });
    return [foot("qfn20", "QFN-20", list, [-1.5, -1.5, 1.5, 1.5], 0.9, { hard: 3, needs: [{ id: "v18", kind: "cap", value: 1e-7, volts: 6.3, a: "~1v8", b: "gnd", why: "inner" }, bulk("vm", "gnd", 2.2e-5), calm("vm"), calm("vio")] })];
  },
  // The small board from Pololu, plugged into two rows.
  stepDriver: () => [rows("a4988", "Pololu 1182", ["gnd2", "vdd", "b1", "a1", "a2", "b2", "gnd", "vmot", "en", "ms1", "ms2", "ms3", "reset", "sleep", "step", "dir"], 2.54, 12.7, [1.7, 1.7], [15.24, 20.32], 14, 1, undefined, { needs: [bulk("vmot", "gnd", 1e-4)] })],
  reg5: () => [{ ...to220(["in", "gnd", "out"]), needs: [calm("in", "gnd", 3.3e-7), calm("out")] }],
  reg33: () => [{ ...foot("sot223", "SOT-223", [...flats([["gnd", -3.15, -2.3], ["out", -3.15, 0], ["in", -3.15, 2.3]], 2, 1.5), { pin: "out", at: [3.15, 0], size: [2, 3.8] }], [-1.75, -3.25, 1.75, 3.25], 1.8, { joined: true }), needs: [calm("in"), bulk("out")] }, { ...to220(["gnd", "out", "in"]), needs: [calm("in"), bulk("out")] }],
};

/** Everyday sizes of capacitors that hold this much at this voltage. Read the one you buy: they differ. */
function can(farads: number, volts: number): Foot[] {
  const worth = farads * 1e6 * Math.max(6.3, volts) ** 0.9;
  const size: [number, number, number, number, number, number] = worth < 1600 ? [5, 2, 11, 1.6, 0.8, 0] : worth < 3800 ? [6.3, 2.5, 11, 1.6, 0.8, 0] : worth < 9000 ? [8, 3.5, 12, 1.6, 0.8, 0] : worth < 26000 ? [10, 5, 20, 2, 1, 0] : worth < 50000 ? [12.5, 5, 25, 2.4, 1.2, 0] : worth < 100000 ? [16, 7.5, 32, 2.4, 1.2, 0] : [18, 7.5, 40, 2.4, 1.2, 0];
  const [across, pitch, tall, pad, hole] = size;
  return [radial(`can${across}`, `Ø${across} mm`, pitch, across, tall, pad, hole)];
}
const disc = () => foot("disc5", "Ø5 mm", legs([["1", 0, 0], ["2", 5, 0]], 1.6, 0.8), [0, -1.25, 5, 1.25], 5);

/** Every shape a part can have on a board. The first is what most people would take. */
export function feetOf(part: Pick<CircuitPart, "kind" | "values" | "options">, own: readonly OwnPart[], style: "easy" | "small" = "easy"): Foot[] {
  const def = partDef(part.kind, own);
  if (!def) return [];
  const pins = def.pins(part as CircuitPart).map((pin) => pin.id);
  const list = shapes(part, def, pins, own);
  if (style === "easy") return list;
  // Small ones first, but only where there is a choice.
  return [...list].sort((a, b) => Number(Boolean(a.off)) - Number(Boolean(b.off)) || Number(Boolean(a.pads[0].hole)) - Number(Boolean(b.pads[0].hole)));
}
function shapes(part: Pick<CircuitPart, "kind" | "values" | "options">, def: PartDef, pins: string[], own: readonly OwnPart[]): Foot[] {
  const { values, options } = part;
  if (CHIPS[def.kind]) return CHIPS[def.kind](options);
  // The bare probe looks like a small transistor. One with a resistor on it comes on a board of its own.
  if (def.kind === "wire1" && options.pull !== "yes") return [to92(["gnd", "dq", "vcc"]), ...elsewhere(pins)];
  switch (def.kind) {
    case "resistor":
      if (options.watts === "5") return [foot("ax5", "5 W", legs([["1", 0, 0], ["2", 25.4, 0]], 2.4, 1.2), [1.7, -4.5, 23.7, 4.5], 9)];
      if (options.watts === "1") return [axial("ax1", "1 W", 15.24, 9.9, 3.6, 2.4, 1.2), flat("2512", "2512", 2.9625, [1.225, 3.35], 6.3, 3.2, 0.6)];
      if (options.watts === "0.5") return [axial("ax05", "1/2 W", 12.7, 9, 3.2, 1.6, 0.8), flat("2010", "2010", 2.3125, [1.225, 2.65], 5, 2.5, 0.6)];
      return [axial("ax025", "1/4 W", 10.16, 6.3, 2.5, 1.6, 0.8), f1206()];
    case "knob": return [foot("knob", "RK09", legs([["1", 0, 0], ["wiper", 0, 2.5], ["2", 0, 5]], 1.8, 1), [-1.2, -2.7, 11, 7.7], 20, { measure: true }), foot("trimmer", "3296W", legs([["1", 0, 0], ["wiper", -2.54, 0], ["2", -5.08, 0]], 1.44, 0.8), [-7.3, -2.4, 2.2, 2.4], 10)];
    case "cap": return options.type === "can" ? can(values.farads, values.rated) : [disc(), ...(values.farads <= 1.01e-6 ? [f0805()] : []), ...(values.farads > 1.01e-6 && values.farads <= 2.3e-5 ? [f1206()] : [])];
    case "coil": return [radial("coil10", "Ø10 mm", 5, 10, 12, 2.6, 1.3)].map((made) => ({ ...made, measure: true }));
    case "fuse": return [foot("clip", "5×20 mm", [...legs([["1", 0, 0], ["1", 5, 0]], 2, 1.05), ...legs([["2", 15, 0], ["2", 20, 0]], 2, 1.05)], [-1.4, -4, 21.4, 4], 10, { joined: true })];
    case "polyfuse": return [foot("pol", "5.1 mm", legs([["1", 0, 0], ["2", 5.1, 1.2]], 2, 1), [-1, -1, 6.1, 2.2], 11, { measure: true })];
    case "led": return [foot("led5", "Ø5 mm", legs([["k", 0, 0], ["a", 2.54, 0]], 1.8, 0.9), [-1.63, -2.9, 4.17, 2.9], 9, { roundBody: true }), f0805(["k", "a"])];
    case "rgb": return [foot("rgb5", "Ø5 mm", legs([["r", 0, 0], ["k", 1.27, 0], ["g", 2.54, 0], ["b", 3.81, 0]], 1.07, 0.7, 1.8), [-1, -2.9, 4.81, 2.9], 9, { roundBody: true, measure: true })];
    case "diode": return options.model === "1N4148" ? [axial("do35", "DO-35", 7.62, 4, 2, 1.6, 0.8, ["k", "a"])] : [axial("do41", "DO-41", 10.16, 5.2, 2.7, 2.2, 1.1, ["k", "a"])];
    case "schottky": return options.model === "MBR1660" ? [to220(["k", "a"], "to220b")] : options.model === "SB560" ? [axial("do201", "DO-201AD", 15.24, 9.5, 5.3, 3.2, 1.6, ["k", "a"])] : [axial("do41", "DO-41", 10.16, 5.2, 2.7, 2.2, 1.1, ["k", "a"])];
    case "zener": return [axial("do35", "DO-35", 7.62, 4, 2, 1.6, 0.8, ["k", "a"])];
    case "button": return [foot("push6", "6×6 mm", legs([["1", 0, 0], ["1", 6.5, 0], ["2", 0, 4.5], ["2", 6.5, 4.5]], 2, 1.1), [0.25, -0.75, 6.25, 5.25], 5, { joined: true }), ...elsewhere(pins)];
    case "relay": return [foot("srd", "SRD-05VDC", [...legs([["com", 0, 0]], 3, 1.3), ...legs([["no", 14.15, 6.05], ["no", 14.15, 6.05], ["nc", 14.2, -6]], 3, 1.3).slice(1), ...legs([["c1", 1.95, 6.05], ["c1", 1.95, 6.05], ["c2", 1.95, -5.95]], 2.5, 1).slice(1)], [-1.4, -7.8, 17.9, 7.8], 15.5)];
    case "npn": case "pnp": return [to92(["e", "b", "c"]), sot23("b", "e", "c")];
    case "nmos": return options.model === "2N7000" ? [to92(["s", "g", "d"])] : options.model === "AO3400A" ? [sot23("g", "s", "d")] : [to220(["g", "d", "s"])];
    case "pmos": return options.model === "AO3401A" ? [sot23("g", "s", "d")] : [to220(["g", "d", "s"])];
    case "buzzer": return [radial("buzz", "Ø12 mm", 7.6, 12, 9.5, 2, 1, ["a", "k"]), ...elsewhere(pins)].map((made) => (made.off ? made : { ...made, measure: true }));
    case "ldr": return [foot("ldr", "Ø5 mm", legs([["1", 0, 0], ["2", 3.4, 0]], 1.5, 0.8), [-0.85, -2.15, 4.25, 2.15], 3, { roundBody: true }), ...elsewhere(pins)];
    case "ntc": case "tilt": return [radial("bead", "Ø5 mm", 2.54, 5, 6, 1.6, 0.8), ...elsewhere(pins)];
    case "coin": return [foot("cr2032", "Keystone 103", legs([["plus", 0, 0], ["minus", 20.49, 0]], 3, 1.5), [-3.3, -11.8, 20.3, 11.8], 6, { roundBody: true, measure: true }), ...elsewhere(pins)];
    case "uno": return [uno()];
    case "pico": return [twoRows("pico", "Raspberry Pi Pico", pins.slice(0, 20), pins.slice(20), 17.78, [21, 51])];
    case "esp32": return [twoRows("esp32", "ESP32 DevKit, 30", pins.slice(0, 15), pins.slice(15), 25.4, [28.5, 51.5], { measure: true })];
    default: {
      const coils = def.group === "own" && own.find((item) => part.kind.endsWith(item.id))?.coil;
      const drawn = coils && coilFoot(coils);
      if (drawn) return [...elsewhere(pins), drawn];
      if (def.group === "own" && !def.moves && pins.length > 2) {
        const even = pins.length % 2 ? [...pins, "~nc"] : pins;
        return [...(pins.length <= 4 ? [] : [dip(even)]), ...(pins.length >= 6 && pins.length <= 28 ? [so(even)] : []), ...elsewhere(pins)].map((made) => (made.off ? made : { ...made, measure: true }));
      }
      return elsewhere(pins);
    }
  }
}
export const footOf = (list: Foot[], id: string | undefined): Foot | undefined => list.find((item) => item.id === id) ?? list[0];

/**
 * The same drawing with at least `ring` of copper around the holes for its legs: thick copper needs more than most drawings have.
 * A pad only grows where it stays `gap` away from the other pads of its part. Between close legs it cannot, so there it only gets
 * longer the other way, as such pads are drawn everywhere.
 */
export function withRing(foot: Foot, ring: number, gap: number): Foot {
  if (!(ring > 0) || foot.coils) return foot;
  const sizes = foot.pads.map(({ size, hole }): XY => { const least = hole ? Math.ceil((hole + 2 * ring) * 100 - 1e-6) / 100 : 0; return [Math.max(size[0], least), Math.max(size[1], least)]; });
  const grown = (k: number, axis: 0 | 1) => sizes[k][axis] > foot.pads[k].size[axis];
  if (!foot.pads.some((_, k) => grown(k, 0) || grown(k, 1))) return foot;
  const shape = (k: number) => padShape({ at: foot.pads[k].at, size: sizes[k], round: Boolean(foot.pads[k].round) });
  const back = (k: number, axis: 0 | 1) => { if (!grown(k, axis)) return false; sizes[k] = axis ? [sizes[k][0], foot.pads[k].size[1]] : [foot.pads[k].size[0], sizes[k][1]]; return true; };
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < foot.pads.length; i += 1) for (let j = i + 1; j < foot.pads.length; j += 1) {
      if (!(grown(i, 0) || grown(i, 1) || grown(j, 0) || grown(j, 1)) || apart(shape(i), shape(j)) >= gap - 1e-9) continue;
      // Towards each other they stay as they were. If that is not enough, the other way too.
      const first: 0 | 1 = Math.abs(foot.pads[i].at[0] - foot.pads[j].at[0]) >= Math.abs(foot.pads[i].at[1] - foot.pads[j].at[1]) ? 0 : 1;
      const done = [back(i, first), back(j, first)].some(Boolean) || [back(i, first ? 0 : 1), back(j, first ? 0 : 1)].some(Boolean);
      changed ||= done;
    }
  }
  if (!foot.pads.some((_, k) => grown(k, 0) || grown(k, 1))) return foot;
  const pads = foot.pads.map((pad, k) => (grown(k, 0) || grown(k, 1) ? { ...pad, size: sizes[k] } : pad));
  // Nothing else may use the room of the larger pads either.
  const solid = foot.solid.map(([l, t, r, b]): Rect => pads.reduce<Rect>((all, { at, size }, k) => (pads[k] !== foot.pads[k] && at[0] >= l && at[0] <= r && at[1] >= t && at[1] <= b
    ? [Math.min(all[0], at[0] - size[0] / 2 - 0.25), Math.min(all[1], at[1] - size[1] / 2 - 0.25), Math.max(all[2], at[0] + size[0] / 2 + 0.25), Math.max(all[3], at[1] + size[1] / 2 + 0.25)] : all), [l, t, r, b]));
  return { ...foot, pads, solid };
}
