import type { Limit, Running, Stamps, Thermal, View } from "./engine";
import { Awake, between, BipolarModel, Coil, halfBridge, hum, Inputs, motor, motorKeeps, rate, Reserve, ServoDrive, signals, sink, source, stampDiode, stampFet, stampGivesWay, supply, volts, type Bipolar, type Fet, type Junction, type MotorSpec, type Side } from "./models";
import { chipOf } from "../code/boards";
import { AIR, METRES, WALLS } from "./airParts";
import { LEVELS } from "./modules/levels";
import { MODULES } from "./modules/parts";
import { PLAIN_MODULES } from "./modules/plain";
import { ownDef } from "./own";
import { amplifier, converter, linear } from "./power";
import { speedControl } from "./esc";
import { type Moves, stepping } from "./moves";
import type { CircuitPart, OwnPart, Unit } from "./types";

export type Group = "power" | "basic" | "light" | "switch" | "move" | "drive" | "chip" | "sense" | "module" | "board" | "air" | "own";
export const GROUPS: Group[] = ["power", "basic", "light", "switch", "move", "drive", "chip", "sense", "module", "board", "air", "own"];

/**
 * What a pin is for. The wiring checks use it.
 * plus/minus: where power goes in. give: power comes out. in: a signal the part reads. out: a signal it drives.
 * pull: an output that can only pull down. set: a pin that sets something up. end: one end of a simple part.
 */
export type Role = "plus" | "minus" | "give" | "in" | "out" | "pull" | "both" | "set" | "end";
export interface PinDef {
  id: string;
  /** Printed on the part. Pins without one are named in words: "circuit.pin.<id>". */
  mark?: string;
  role: Role;
  /** Left loose on purpose is fine. */
  spare?: boolean;
  /** An input the chip itself holds low while nothing drives it. */
  held?: boolean;
}
export interface ValueDef {
  key: string;
  unit: Unit;
  start: number;
  min: number;
  max: number;
  /** Changed while running: a knob, a light level. Not part of the design's wiring. */
  live?: boolean;
  /** Sold only in these steps. */
  series?: boolean;
}
export interface OptionDef {
  key: string;
  values: string[];
  live?: boolean;
  /** Part numbers and sizes need no translation. */
  plain?: boolean;
}
export type Look =
  | "cells" | "coin" | "block" | "pouch" | "usb" | "bench" | "resistor" | "knob" | "cap" | "coil" | "fuse" | "disc" | "diode" | "led" | "to92" | "to220"
  | "button" | "slide" | "relay" | "module" | "buzzer" | "motor" | "gearmotor" | "servo" | "solenoid" | "stepper" | "chip" | "ldr" | "bead" | "board" | "threeleads" | "swinger" | "rod" | "wire" | "router" | "phone";
export interface PartDef {
  kind: string;
  group: Group;
  pins: (part: CircuitPart) => PinDef[];
  values: ValueDef[];
  options: OptionDef[];
  run: (part: CircuitPart) => Running;
  thermal?: (part: CircuitPart) => Thermal;
  look: Look;
  /** Pins that are the two sides of a supply. */
  plus?: string;
  minus?: string;
  sheet?: { label: string; url: string };
  /** A board that can run code: its pins in the order the program numbers them, and the pin its chip runs on. */
  ports?: string[];
  rail?: string;
  /** Does something a person can see, hear or feel: the point of most circuits. */
  output?: boolean;
  /** Its coil kicks back when it is switched off. */
  coil?: [string, string][];
  /** Elements worth opening up, and the lesson that goes with them. */
  inside: string[];
  /** How well it is known. "limits": wrong wiring is caught, what it does inside is not. */
  level?: "works" | "limits";
  /** A motor or actuator described by its own numbers: how it moves, and the speed it is wanted at. */
  moves?: Moves;
  goal?: number;
  /** How far it can move, in mm or degrees. */
  far?: number;
  /** Seconds it needs to get up to speed. */
  takes?: () => number;
}

const pin = (id: string, role: Role, mark?: string, spare?: boolean): PinDef => ({ id, role, ...(mark ? { mark } : {}), ...(spare ? { spare } : {}) });
const held = (id: string, mark: string, spare?: boolean): PinDef => ({ ...pin(id, "in", mark, spare), held: true });
const two = () => [pin("1", "end"), pin("2", "end")];
const fixed = (...pins: PinDef[]) => () => pins;
/** How far this very part is off, while a test tries what real ones do. */
const off = (part: CircuitPart, key: string) => part.differs?.[key] ?? 1;
const heat = (perWatt: number, seconds: number, max: number) => (): Thermal => ({ perWatt, seconds, max });
const value = (key: string, unit: Unit, start: number, min: number, max: number, more: Partial<ValueDef> = {}): ValueDef => ({ key, unit, start, min, max, ...more });
const amps = (now: number, max: number, id = "amps", pinAt?: number): Limit => ({ id, now: Math.abs(now), max, ...(pinAt === undefined ? {} : { pin: pinAt }) });

// ---- Power -------------------------------------------------------------------------------------------------------

/** Voltage of a cell with nothing connected, and its resistance, by how full it is (%). */
const ALKALINE = { volts: [[0, 0.9], [10, 1.05], [25, 1.17], [50, 1.27], [75, 1.4], [90, 1.5], [100, 1.6]], ohms: [[0, 0.9], [50, 0.3], [100, 0.15]] } as const;
const COIN = { volts: [[0, 2], [10, 2.7], [20, 2.85], [50, 2.95], [90, 3], [100, 3.1]], ohms: [[0, 60], [20, 25], [100, 15]] } as const;
const LITHIUM = { volts: [[0, 3], [10, 3.4], [25, 3.6], [50, 3.75], [75, 3.9], [90, 4.05], [100, 4.18]], ohms: [[0, 0.08], [100, 0.05]] } as const;
const charge = value("charge", "%", 100, 0, 100, { live: true });
type Curve = { volts: readonly (readonly [number, number])[]; ohms: readonly (readonly [number, number])[] };

/**
 * What alkaline cells give for a moment, such as the tenth of a second in which a motor starts, as times what they give all the time. Cameras took bursts of
 * some 1.5 A from them every half minute (from memory: the 1,500 mW for 2 s of the ANSI camera test), and a cell of 0.15 to 0.3 Ω (Energizer's bulletin on
 * internal resistance) still holds 1 V at 2 A. Past what it gives all the time only the average counts, and a burst is no more than a warning.
 */
const CELL_BURST = 2;
function battery(curve: Curve, cells: (part: CircuitPart) => number, most: (part: CircuitPart) => number, cellOhms = 1, burst = 1): PartDef["run"] {
  return (part) => {
    const ohms = () => between(curve.ohms, part.values.charge) * cells(part) * cellOhms * off(part, "ohms");
    return {
      stamp: (s, view) => source(s, view, 1, 0, between(curve.volts, part.values.charge) * cells(part) * off(part, "volts"), ohms()),
      heat: (_, i) => i[0] ** 2 * ohms(),
      limits: (_, i) => [...(burst > 1 ? [{ ...amps(i[0], most(part) * burst, "supply"), wise: most(part) }, { ...amps(i[0], most(part), "supply"), warms: [[1, 5]] as const }] : [amps(i[0], most(part), "supply")]), /* What a braking motor sends back for an instant is soon used again. */ { id: "charging", now: i[0], max: 0.02 }],
      read: (view, i) => ({ volts: view.v(0) - view.v(1), amps: -i[0] }),
    };
  };
}
const poles = fixed(pin("plus", "give", "+"), pin("minus", "minus", "−"));
/** What a bench supply has in line with its output. */
const BENCH_OHMS = 0.01;
const cellsOf = (part: CircuitPart) => Number(part.options.cells);

const POWER: PartDef[] = [
  { kind: "aa", group: "power", pins: poles, plus: "plus", minus: "minus", look: "cells", inside: ["Zn", "Mn"], values: [charge], options: [{ key: "cells", values: ["2", "1", "3", "4", "6", "8"], plain: true }], thermal: heat(12, 600, 70),
    run: battery(ALKALINE, cellsOf, () => 1, 1, CELL_BURST), sheet: { label: "Energizer E91", url: "https://data.energizer.com/pdfs/e91.pdf" } },
  { kind: "coin", group: "power", pins: poles, plus: "plus", minus: "minus", look: "coin", inside: ["Li", "Mn"], values: [charge], options: [], thermal: heat(60, 300, 70),
    run: battery(COIN, () => 1, () => 0.003), sheet: { label: "Energizer CR2032", url: "https://data.energizer.com/pdfs/cr2032.pdf" } },
  { kind: "nine", group: "power", pins: poles, plus: "plus", minus: "minus", look: "block", inside: ["Zn", "Mn"], values: [charge], options: [], thermal: heat(12, 600, 70),
    run: battery(ALKALINE, () => 6, () => 0.5, 1.9), sheet: { label: "Energizer 522", url: "https://data.energizer.com/pdfs/522.pdf" } },
  { kind: "lithium", group: "power", pins: poles, plus: "plus", minus: "minus", look: "pouch", inside: ["Li", "Co"], values: [value("ah", "Ah", 1, 0.05, 20), value("most", "A", 2, 0.05, 100), charge], options: [{ key: "cells", values: ["1", "2", "3", "4", "6"], plain: true }, { key: "guard", values: ["yes", "no"] }], thermal: heat(10, 400, 60),
    run: (part) => {
      const base = battery(LITHIUM, cellsOf, (p) => p.values.most)(part);
      let cut = false;
      let over = 0;
      return {
        ...base,
        stamp: (s, view) => (cut ? s.g(0, 1, 1e-7) : base.stamp(s, view)),
        settle: (view, i) => {
          over = Math.abs(i[0]) > part.values.most * 1.5 ? over + view.dt : 0;
          if (part.options.guard === "yes" && over > 0.01) cut = true;
        },
        change: () => { cut = false; },
        read: (view, i) => ({ ...base.read!(view, i), tripped: cut ? 1 : 0 }),
      };
    } },
  { kind: "usb", group: "power", pins: poles, plus: "plus", minus: "minus", look: "usb", inside: ["Cu"], values: [], options: [{ key: "most", values: ["0.5", "1.5", "3"], plain: true }],
    run: (part) => {
      const most = () => Number(part.options.most);
      let cut = false;
      let over = 0;
      return {
        stamp: (s, view) => (cut ? s.g(0, 1, 1e-6) : source(s, view, 1, 0, 5.05 * off(part, "volts"), 0.08, most() * 4)),
        settle: (view, i) => {
          // A motor starting up may take more for a moment.
          over = -i[0] > most() * 1.2 ? over + view.dt * (-i[0] > most() * 3 ? 50 : 1) : 0;
          if (over > 0.25) cut = true;
        },
        change: () => { cut = false; },
        heat: () => 0,
        limits: (_, i) => [amps(i[0], most(), "supply")],
        read: (view, i) => ({ volts: view.v(0) - view.v(1), amps: -i[0], tripped: cut ? 1 : 0 }),
      };
    } },
  { kind: "bench", group: "power", pins: poles, plus: "plus", minus: "minus", look: "bench", inside: ["Cu"], values: [value("volts", "V", 5, 0, 60, { live: true }), value("most", "A", 0.5, 0.001, 60, { live: true })], options: [],
    run: (part) => ({
      ...(() => {
        // One that can give little has little inside.
        const inside = new Reserve(() => Math.min(4.7e-4, part.values.most * 1e-3), part.values.volts);
        return {
          stamp: (s: Stamps, view: View) => { source(s, view, 1, 0, part.values.volts, BENCH_OHMS, part.values.most, 0); inside.stamp(s, view, 1, 0); },
          settle: (view: View) => inside.settle(view, 1, 0),
        };
      })(),
      heat: () => 0,
      // What its capacitor gives or takes is not what the supply itself gives: that shows in how far its voltage is below what it is set to.
      read: (view, i) => ({ volts: view.v(0) - view.v(1), amps: -i[0], limiting: (part.values.volts - (view.v(0) - view.v(1))) / BENCH_OHMS > part.values.most * 0.999 ? 1 : 0 }),
    }) },
];

// ---- Simple parts --------------------------------------------------------------------------------------------------

const WATT_SIZE: Record<string, Thermal> = {
  "0.25": { perWatt: 520, seconds: 15, max: 155 }, "0.5": { perWatt: 260, seconds: 25, max: 155 }, "1": { perWatt: 130, seconds: 40, max: 155 }, "5": { perWatt: 46, seconds: 120, max: 255 },
};
const BASIC: PartDef[] = [
  { kind: "resistor", group: "basic", pins: two, look: "resistor", inside: ["C"], values: [value("ohms", "Ω", 220, 0.1, 1e7, { series: true })], options: [{ key: "watts", values: ["0.25", "0.5", "1", "5"], plain: true }], thermal: (part) => WATT_SIZE[part.options.watts] ?? WATT_SIZE["0.25"],
    run: (part) => ({ stamp: (s) => s.g(0, 1, 1 / part.values.ohms), limits: (view, i) => [{ id: "watts", now: (view.v(0) - view.v(1)) * i[0], max: Number(part.options.watts) }] }) },
  { kind: "knob", group: "basic", pins: fixed(pin("1", "end"), pin("wiper", "end"), pin("2", "end")), look: "knob", inside: ["C"], values: [value("ohms", "Ω", 10000, 10, 1e6), value("turn", "%", 50, 0, 100, { live: true })], options: [], thermal: heat(300, 20, 100),
    run: (part) => {
      const share = () => [part.values.turn, 100 - part.values.turn].map((n) => 1 / Math.max(1, (part.values.ohms * n) / 100));
      // Where its middle leg stands against each end: the tests turn it from end to end and look whether that moves.
      return { stamp: (s) => { const [a, b] = share(); s.g(0, 1, a); s.g(1, 2, b); }, limits: (view, i) => [amps(Math.max(...[0, 1, 2].map((k) => Math.abs(i[k]))), Math.sqrt(0.2 / part.values.ohms), "track")], read: (view) => ({ wiperA: view.v(1) - view.v(0), wiperB: view.v(1) - view.v(2) }) };
    } },
  { kind: "cap", group: "basic", pins: (part) => (part.options.type === "can" ? [pin("1", "end", "+"), pin("2", "end", "−")] : two()), look: "cap", inside: ["Al"], values: [value("farads", "F", 1e-7, 1e-12, 0.1), value("rated", "V", 25, 2.5, 100)], options: [{ key: "type", values: ["small", "can"] }],
    run: (part) => {
      let held = 0;
      let earlier = 0;
      return {
        stamp: (s, view) => {
          const c = part.values.farads / view.dt;
          const [now, last, first] = rate(view);
          s.g(0, 1, c * now);
          s.i(1, 0, c * (last * held - first * earlier));
        },
        settle: (view) => { earlier = held; held = view.v(0) - view.v(1); },
        heat: () => 0,
        limits: (view) => [volts(view, 0, 1, part.values.rated), ...(part.options.type === "can" ? [{ id: "backwards", now: Math.max(0, view.v(1) - view.v(0)), max: 1, breaks: true }] : [])],
        read: (view) => ({ volts: view.v(0) - view.v(1) }),
      };
    } },
  { kind: "coil", group: "basic", pins: two, look: "coil", inside: ["Cu", "Fe"], coil: [["1", "2"]], values: [value("henry", "H", 1e-4, 1e-7, 10), value("ohms", "Ω", 0.2, 0.001, 1000), value("most", "A", 1, 0.001, 50)], options: [], thermal: (part) => ({ perWatt: 60 / (part.values.most ** 2 * part.values.ohms), seconds: 60, max: 125 }),
    run: (part) => {
      const coil = new Coil(() => part.values.ohms, () => part.values.henry);
      return { stamp: (s, view) => coil.stamp(s, view, 0, 1), rough: (view) => coil.rough(view, 0, 1), settle: (view) => coil.settle(view, 0, 1), heat: () => coil.amps ** 2 * part.values.ohms, limits: (_, i) => [amps(i[0], part.values.most)] };
    } },
  { kind: "fuse", group: "basic", pins: two, look: "fuse", inside: ["Cu"], values: [value("rated", "A", 0.5, 0.05, 30)], options: [],
    run: (part) => {
      let warm = 0;
      let blown = false;
      return {
        stamp: (s) => s.g(0, 1, blown ? 1e-9 : part.values.rated / 0.1),
        // Holds its rated current for ever, twice that for about a second, and goes at once in a short.
        settle: (view, i) => {
          warm += ((i[0] / part.values.rated) ** 2 - warm) * (1 - Math.exp(-view.dt / 1.5));
          if (warm > 1.8) blown = true;
        },
        read: (_, i) => ({ amps: Math.abs(i[0]), blown: blown ? 1 : 0 }),
      };
    } },
  { kind: "polyfuse", group: "basic", pins: two, look: "disc", inside: ["C"], values: [value("rated", "A", 0.5, 0.05, 10)], options: [],
    run: (part) => {
      let warm = 0;
      let open = false;
      const cold = () => 0.15 / part.values.rated;
      let ohms = cold();
      return {
        stamp: (s) => s.g(0, 1, 1 / (open ? ohms : cold())),
        settle: (view, i) => {
          if (!open) {
            warm += ((i[0] / part.values.rated) ** 2 - warm) * (1 - Math.exp(-view.dt / 3));
            if (warm > 2.5) [open, ohms] = [true, cold() * 60];
            return;
          }
          // Once hot it settles where it makes just enough heat, about 0.8 W, to stay hot. With the power off it cools.
          const push = Math.log(Math.max(1e-3, (view.v(0) - view.v(1)) * i[0]) / 0.8);
          ohms = Math.min(1e6, ohms * Math.exp(Math.max(-1, Math.min(1, push)) * Math.min(1, view.dt / 0.5)));
          if (ohms < cold()) [open, warm] = [false, 1];
        },
        heat: () => 0,
        limits: (view) => [volts(view, 0, 1, 30)],
        read: (_, i) => ({ amps: Math.abs(i[0]), blown: open ? 1 : 0 }),
      };
    } },
];

// ---- Diodes and light ------------------------------------------------------------------------------------------------

const LEGS = fixed(pin("a", "end", "+"), pin("k", "end", "−"));
interface DiodeSpec extends Junction { most: number; perWatt: number; seconds: number; max: number }
const DIODES: Record<string, DiodeSpec> = {
  "1N4007": { is: 7.03e-9, n: 1.808, rs: 0.034, back: 1000, most: 1, perWatt: 65, seconds: 20, max: 150 },
  "1N4148": { is: 4.35e-9, n: 1.906, rs: 0.646, back: 100, most: 0.2, perWatt: 350, seconds: 5, max: 175 },
  "1N5819": { is: 3.17e-5, n: 1.373, rs: 0.051, back: 40, most: 1, perWatt: 80, seconds: 20, max: 125 },
  SB560: { is: 1e-5, n: 1.2, rs: 0.045, back: 60, most: 5, perWatt: 25, seconds: 40, max: 150 },
  MBR1660: { is: 3e-5, n: 1.2, rs: 0.02, back: 60, most: 16, perWatt: 60, seconds: 60, max: 150 },
};
const LED_VOLTS: Record<string, number> = { red: 2, yellow: 2.1, green: 3.2, blue: 3.2, white: 3.2 };
/** An LED's curve, from its voltage at 20 mA. */
export const ledCurve = (colour: string, more = 0): Junction => {
  const [n, rs] = [2, 8];
  return { is: 0.02 / Math.exp((LED_VOLTS[colour] + more - 0.02 * rs) / (n * 0.02585)), n, rs };
};
export const LED_MOST = 0.02;
/**
 * What an LED stands in pulses. Kingbright WP7113ID, a common 5 mm one: 30 mA steady and 160 mA at its peaks, with a tenth of the time on
 * and pulses of 0.1 ms. Held to the same two thirds as the steady figure here.
 */
export const LED_PEAK = 0.1;
const diodeRun = (spec: (part: CircuitPart) => DiodeSpec): PartDef["run"] => (part) => ({
  stamp: (s, view) => stampDiode(s, view, 0, 1, spec(part)),
  limits: (view, i) => [amps(Math.max(0, i[0]), spec(part).most), { id: "backVolts", now: Math.max(0, view.v(1) - view.v(0)), max: spec(part).back! }],
});
const zener = (part: CircuitPart): DiodeSpec => ({ is: 1e-14, n: 1, rs: 1, back: part.values.zener - 0.048, backOhms: 6, most: 0.2, perWatt: 300, seconds: 5, max: 175 });
const LIGHT: PartDef[] = [
  { kind: "led", group: "light", pins: LEGS, look: "led", inside: ["Ga", "As"], output: true, values: [], options: [{ key: "colour", values: ["red", "yellow", "green", "blue", "white"] }], thermal: heat(300, 1, 110),
    run: (part) => ({
      stamp: (s, view) => stampDiode(s, view, 0, 1, ledCurve(part.options.colour, part.differs?.volts)),
      limits: (view, i) => [{ ...amps(i[0], LED_MOST), peak: LED_PEAK }, { id: "backVolts", now: Math.max(0, view.v(1) - view.v(0)), max: 5 }],
      read: (_, i) => ({ light: Math.max(0, i[0]) / LED_MOST }),
    }) },
  { kind: "rgb", group: "light", pins: fixed(pin("r", "end", "R"), pin("k", "end", "−"), pin("g", "end", "G"), pin("b", "end", "B")), look: "led", inside: ["Ga", "N"], output: true, values: [], options: [], thermal: heat(250, 1, 110),
    run: (part) => {
      const colours = [[0, "red"], [2, "green"], [3, "blue"]] as const;
      return {
        stamp: (s, view) => { for (const [k, colour] of colours) stampDiode(s, view, k, 1, ledCurve(colour, part.differs?.volts)); },
        limits: (view, i) => colours.flatMap(([k]) => [{ ...amps(i[k], LED_MOST, "amps", k), peak: LED_PEAK }, { id: "backVolts", now: Math.max(0, view.v(1) - view.v(k)), max: 5, pin: k }]),
        read: (_, i) => ({ red: Math.max(0, i[0]) / LED_MOST, green: Math.max(0, i[2]) / LED_MOST, blue: Math.max(0, i[3]) / LED_MOST, light: Math.max(0, i[0], i[2], i[3]) / LED_MOST }),
      };
    } },
  { kind: "diode", group: "light", pins: LEGS, look: "diode", inside: ["Si", "P", "B"], values: [], options: [{ key: "model", values: ["1N4007", "1N4148"], plain: true }], thermal: (part) => DIODES[part.options.model], run: diodeRun((part) => DIODES[part.options.model]),
    sheet: { label: "1N4007", url: "https://www.vishay.com/docs/88503/1n4001.pdf" } },
  { kind: "schottky", group: "light", pins: LEGS, look: "diode", inside: ["Si", "Pt"], values: [], options: [{ key: "model", values: ["1N5819", "SB560", "MBR1660"], plain: true }], thermal: (part) => DIODES[part.options.model], run: diodeRun((part) => DIODES[part.options.model]), sheet: { label: "1N5819", url: "https://www.vishay.com/docs/88525/1n5817.pdf" } },
  { kind: "zener", group: "light", pins: LEGS, look: "diode", inside: ["Si", "P", "B"], values: [value("zener", "V", 5.1, 2.4, 47)], options: [], thermal: zener,
    run: (part) => ({ stamp: (s, view) => stampDiode(s, view, 0, 1, zener(part)), limits: (view, i) => [{ id: "watts", now: Math.abs((view.v(0) - view.v(1)) * i[0]), max: 0.5 }] }), sheet: { label: "BZX55", url: "https://www.vishay.com/docs/85604/bzx55.pdf" } },
];

// ---- Switches and transistors ------------------------------------------------------------------------------------------

const THREE = (a: PinDef, b: PinDef, c: PinDef) => fixed(a, b, c);
interface BipolarSpec extends Bipolar { most: number; volts: number; perWatt: number }
const BIPOLARS: Record<string, BipolarSpec> = {
  "2N3904": { is: 6.7e-15, beta: 150, knee: 0.07, rc: 1.5, most: 0.2, volts: 40, perWatt: 200 },
  PN2222A: { is: 1.4e-14, beta: 200, knee: 0.3, rc: 0.5, most: 0.6, volts: 40, perWatt: 200 },
  "2N3906": { is: 1.4e-15, beta: 150, knee: 0.06, rc: 2.5, most: 0.2, volts: 40, perWatt: 200 },
  PN2907A: { is: 6e-16, beta: 150, knee: 0.3, rc: 0.8, most: 0.6, volts: 60, perWatt: 200 },
};
interface FetSpec extends Fet { most: number; /** For a moment. */ pulse: number; gate: number; full: number; perWatt: number; seconds: number; max: number }
/** `threshold` is the worst one the maker allows for the big parts. `full` is the gate voltage it is specified to be fully on at. */
export const FETS: Record<string, FetSpec> = {
  // `pulse` is the "pulsed drain current" of each sheet. 2N7000: onsemi 2N7000/2N7002/NDS7002A, 200 mA continuous and 500 mA pulsed.
  // The others are from memory of their sheets (IRLZ44N and IRFZ44N 160 A, AO3400A and AO3401A 30 A, IRF9540N 76 A): far above anything built here.
  "2N7000": { threshold: 1.8, rd: 4.5, k: 0.24, back: 60, most: 0.2, pulse: 0.5, gate: 20, full: 4.5, perWatt: 312, seconds: 8, max: 150 },
  IRLZ44N: { threshold: 2, rd: 0.018, k: 31, back: 55, most: 25, pulse: 160, gate: 16, full: 4, perWatt: 62, seconds: 60, max: 175 },
  IRFZ44N: { threshold: 4, rd: 0.012, k: 30, back: 55, most: 25, pulse: 160, gate: 20, full: 10, perWatt: 62, seconds: 60, max: 175 },
  AO3400A: { threshold: 1.45, rd: 0.022, k: 36, back: 30, most: 5, pulse: 30, gate: 12, full: 2.5, perWatt: 125, seconds: 10, max: 150 },
  AO3401A: { threshold: 1.3, rd: 0.045, k: 21, back: 30, most: 4, pulse: 30, gate: 12, full: 2.5, perWatt: 125, seconds: 10, max: 150 },
  IRF9540N: { threshold: 4, rd: 0.09, k: 6, back: 100, most: 15, pulse: 76, gate: 20, full: 10, perWatt: 62, seconds: 60, max: 175 },
};
function bipolar(sign: 1 | -1): PartDef["run"] {
  return (part) => {
    const spec = () => BIPOLARS[part.options.model];
    // No two transistors are quite alike. Two that take turns only get going because of that.
    const odd = 1 + 0.02 * ([...part.id].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 101, 7) / 50 - 1);
    const model = new BipolarModel(() => ({ ...spec(), is: spec().is * odd, beta: spec().beta * off(part, "gain") }), sign);
    return {
      inner: 2,
      stamp: (s, view) => {
        model.stamp(s, view, 0, 1, 2, 3, 4);
        // Past its limit it gives way instead of holding any voltage.
        stampGivesWay(s, view, sign > 0 ? 2 : 0, sign > 0 ? 0 : 2, spec().volts * 1.2);
        // Base and emitter take far less the wrong way round. That is what gives a transistor away that is put in backwards.
        stampGivesWay(s, view, sign > 0 ? 1 : 2, sign > 0 ? 2 : 1, 7, 5);
      },
      settle: (_, i) => model.settle(i[0]),
      // Their sheets give one figure for the collector, "continuous", and none for pulses (onsemi 2N3903/2N3904: 200 mAdc). So that is also what a pulse may reach.
      limits: (view, i) => [{ ...amps(i[0], spec().most), peak: spec().most }, volts(view, 0, 2, spec().volts), amps(i[1], spec().most / 4, "base")],
      read: (view, i) => ({ on: Math.abs(i[0]) > 1e-5 ? 1 : 0, drop: Math.abs(view.v(0) - view.v(2)) }),
    };
  };
}
function fet(sign: 1 | -1): PartDef["run"] {
  return (part) => {
    const book = FETS[part.options.model];
    const made = part.differs?.gate ? { ...book, threshold: book.threshold * part.differs.gate } : null;
    const spec = () => made ?? FETS[part.options.model];
    return {
      stamp: (s, view) => stampFet(s, view, 1, 0, 2, spec(), sign),
      limits: (view, i) => [{ ...amps(i[1], spec().most), peak: spec().pulse }, volts(view, 1, 2, spec().back), volts(view, 0, 2, spec().gate, "gate")],
      read: (view, i) => ({ on: Math.abs(i[1]) > 1e-5 ? 1 : 0, drain: Math.abs(i[1]), drop: Math.abs(view.v(1) - view.v(2)), gate: sign * (view.v(0) - view.v(2)) }),
    };
  };
}
const fetPins = THREE(pin("g", "in", "G"), pin("d", "end", "D"), pin("s", "end", "S"));
/** Two contacts. A gap this small sparks over at about 300 V. */
const contacts = (s: Parameters<Running["stamp"]>[0], view: View, a: number, b: number, closed: boolean, ohms = 0.05) => {
  if (closed) return s.g(a, b, 1 / ohms);
  const v = view.v(a) - view.v(b);
  const past = Math.max(0, Math.abs(v) - 300);
  s.curve(a, b, v, 1e-12 * v + (Math.sign(v) * past) / 10, past ? 0.1 : 1e-12);
};
const switchRun = (most: number): PartDef["run"] => (part) => ({
  stamp: (s, view) => contacts(s, view, 0, 1, part.options.closed === "yes"),
  limits: (_, i) => [amps(i[0], most)],
  read: () => ({ closed: part.options.closed === "yes" ? 1 : 0 }),
});
const closed: OptionDef = { key: "closed", values: ["no", "yes"], live: true };
const SWITCHES: PartDef[] = [
  { kind: "button", group: "switch", pins: two, look: "button", inside: ["Ag"], values: [], options: [closed, { key: "most", values: ["0.05", "3"], plain: true }], run: (part) => switchRun(Number(part.options.most))(part), sheet: { label: "Omron B3F", url: "https://omronfs.omron.com/en_US/ecb/products/pdf/en-b3f.pdf" } },
  { kind: "switch", group: "switch", pins: two, look: "slide", inside: ["Ag"], values: [], options: [closed, { key: "most", values: ["0.3", "3", "10"], plain: true }], run: (part) => switchRun(Number(part.options.most))(part) },
  { kind: "relay", group: "switch", pins: fixed(pin("c1", "end"), pin("c2", "end"), pin("com", "end", "COM"), pin("no", "end", "NO", true), pin("nc", "end", "NC", true)), look: "relay", inside: ["Cu", "Ag"], coil: [["c1", "c2"]], values: [], options: [], thermal: heat(60, 200, 105),
    run: (part) => {
      const coil = new Coil(() => 70 * off(part, "ohms"), () => 0.1);
      let pulled = false;
      const should = (now = Math.abs(coil.amps)) => (pulled ? now > 0.008 : now > 0.054);
      return {
        stamp: (s, view) => { coil.stamp(s, view, 0, 1); contacts(s, view, 2, 3, pulled, 0.1); contacts(s, view, 2, 4, !pulled, 0.1); },
        settle: (view) => { coil.settle(view, 0, 1); pulled = should(); },
        heat: () => coil.amps ** 2 * 70,
        limits: (view, i) => [volts(view, 0, 1, 6.5, "coilVolts", false), amps(i[2], 10)],
        read: () => ({ pulled: pulled ? 1 : 0 }),
      };
    }, sheet: { label: "Songle SRD-05VDC", url: "https://www.handsontec.com/dataspecs/relay/SRD-05VDC.pdf" } },
  { kind: "npn", group: "switch", pins: THREE(pin("c", "end", "C"), pin("b", "in", "B"), pin("e", "end", "E")), look: "to92", inside: ["Si", "P", "B"], values: [], options: [{ key: "model", values: ["PN2222A", "2N3904"], plain: true }], thermal: heat(200, 8, 150), run: bipolar(1),
    sheet: { label: "PN2222A", url: "https://www.onsemi.com/pdf/datasheet/pn2222a-d.pdf" } },
  { kind: "pnp", group: "switch", pins: THREE(pin("c", "end", "C"), pin("b", "in", "B"), pin("e", "end", "E")), look: "to92", inside: ["Si", "P", "B"], values: [], options: [{ key: "model", values: ["PN2907A", "2N3906"], plain: true }], thermal: heat(200, 8, 150), run: bipolar(-1),
    sheet: { label: "2N3906", url: "https://www.onsemi.com/pdf/datasheet/2n3906-d.pdf" } },
  { kind: "nmos", group: "switch", pins: fetPins, look: "to220", inside: ["Si", "P", "B"], values: [], options: [{ key: "model", values: ["IRLZ44N", "AO3400A", "IRFZ44N", "2N7000"], plain: true }], thermal: (part) => FETS[part.options.model], run: fet(1),
    sheet: { label: "IRLZ44N", url: "https://www.infineon.com/dgdl/irlz44npbf.pdf" } },
  { kind: "pmos", group: "switch", pins: fetPins, look: "to220", inside: ["Si", "P", "B"], values: [], options: [{ key: "model", values: ["AO3401A", "IRF9540N"], plain: true }], thermal: (part) => FETS[part.options.model], run: fet(-1),
    sheet: { label: "AO3401A", url: "https://www.aosmd.com/sites/default/files/res/datasheets/AO3401A.pdf" } },
];

// ---- Things that move or make a noise -----------------------------------------------------------------------------------

const RAD = Math.PI / 180;
const loads = [value("load", "%", 15, 0, 100, { live: true })];
const jam: OptionDef = { key: "jam", values: ["no", "yes"], live: true };
const motorRun = (spec: MotorSpec, most: number): PartDef["run"] => (part) => {
  // One that differs from its sheet in speed or amps still has the gears of the sheet.
  const run = motor(part.differs ? { ...spec, keeps: motorKeeps(spec), rpm: spec.rpm * off(part, "rpm"), stall: spec.stall * off(part, "stall"), idle: spec.idle * off(part, "idle") } : spec, () => part.values.load / 100, () => part.options.jam === "yes");
  return { ...run, limits: (view) => [volts(view, 0, 1, most, "volts", false)] };
};
/**
 * The usual hobby motor with a 130-size can: Pololu item 1117. Its page gives speed and currents and no turning force:
 * the force here is what those three make, less its own friction, (6 V − 0.07 A × 7.5 Ω) ÷ 1204 rad/s × (0.8 A − 0.07 A).
 */
export const SMALL_MOTOR: MotorSpec = { volts: 6, rpm: 11500, idle: 0.07, stall: 0.8, torque: 0.0033, gear: 1 };
/** The yellow 1:48 gear motor (Adafruit item 3777), and a small metal one for 12 V (Pololu item 3042). */
export const GEAR_MOTORS: Record<string, MotorSpec & { most: number }> = {
  "6 V": { volts: 6, rpm: 250, idle: 0.16, stall: 1.5, torque: 0.078, gear: 48, most: 7.5 },
  "12 V": { volts: 12, rpm: 220, idle: 0.08, stall: 0.75, torque: 0.177, gear: 150.58, most: 14 },
};
const MOVE: PartDef[] = [
  { kind: "motor", group: "move", pins: two, look: "motor", inside: ["Cu", "Fe"], output: true, coil: [["1", "2"]], values: loads, options: [jam], thermal: heat(25, 60, 110), run: motorRun(SMALL_MOTOR, 12.8), sheet: { label: "Pololu 1117", url: "https://www.pololu.com/product/1117" } },
  { kind: "gearmotor", group: "move", pins: two, look: "gearmotor", inside: ["Cu", "Fe"], output: true, coil: [["1", "2"]], values: loads, options: [{ key: "model", values: Object.keys(GEAR_MOTORS), plain: true }, jam], thermal: heat(18, 60, 110), run: (part) => { const spec = GEAR_MOTORS[part.options.model]; return motorRun(spec, spec.most)(part); }, sheet: { label: "Adafruit 3777", url: "https://www.adafruit.com/product/3777" } },
  { kind: "servo", group: "move", pins: fixed(pin("plus", "plus", "+"), pin("minus", "minus", "−"), held("signal", "S")), look: "servo", inside: ["Cu", "Nd"], output: true, values: [], options: [jam], thermal: heat(25, 60, 110),
    run: (part) => {
      const line = new Inputs([2], 1, () => 1.8, () => 1.2);
      let [angle, goal, since, travelled] = [90, 90, -1, 0];
      let told = false;
      const alive = new Awake(0, 1, () => SERVO_LEAST);
      // Each new angle it is told is an order. It has kept one when it got near that angle before the next one came.
      let [order, from, there] = [-1, 90, false];
      // Those that asked it to go somewhere else, and how many of them it kept.
      let [asked, kept, late, rushed, dips] = [0, 0, 0, 0, 0];
      const near = () => Math.abs(goal - angle) <= SERVO_NEAR;
      // Its own chip takes a moment to start, so power that only comes in pulses, as from a signal pin, never gets it going.
      let up = false;
      const moving = () => Math.abs(goal - angle) > 1;
      /** What it carries is something real, which tells it by itself how heavy it is. */
      let real: ServoDrive | null = null;
      let share = 1;
      return {
        shaft: () => (real ??= new ServoDrive(SERVO_TORQUE, SERVO_SPEED * RAD, angle * RAD)),
        stamp: (s, view) => {
          s.g(2, 1, 1e-5);
          if (real) return sink(s, view, 0, 1, (alive.on ? 0.01 + (up ? 0.64 * real.used * share : 0) : 0) + 1e-6);
          // Held still it takes all it can; moving freely about a third of that.
          const most = !alive.on ? 0 : !up || !moving() ? 0.01 : part.options.jam === "yes" ? SERVO_HELD : SERVO_FREE;
          sink(s, view, 0, 1, most + 1e-6);
        },
        flips: (view) => line.flips(view),
        settle: (view) => {
          const was = line.on[0];
          const fed = alive.on;
          line.settle(view);
          alive.settle(view);
          // Its supply gave way under it while it had something to do.
          if (fed && !alive.on && told && !near()) dips += 1;
          up = alive.on && view.t - alive.from >= 0.02;
          if (line.on[0] && !was) since = view.t;
          if (!line.on[0] && was && since >= 0) {
            const wide = view.t - since;
            told = wide > 0.0004 && wide < 0.003;
            const next = told ? Math.max(0, Math.min(180, ((wide - 0.0005) / 0.0019) * 180)) : goal;
            if (told && (order < 0 || Math.abs(next - goal) > 2)) {
              // Was there time to get to the last one at all? One that was not kept for want of time is the program's doing, not the supply's.
              const needs = (Math.max(0, Math.abs(goal - from) - SERVO_NEAR) / SERVO_SPEED) * 1.2 + 0.02;
              if (order >= 0 && !there) { if (view.t - order < needs) rushed += 1; else late += 1; }
              [order, from, there] = [view.t, angle, false];
              if (Math.abs(next - angle) > SERVO_NEAR) asked += 1;
            }
            goal = next;
          }
          share = Math.min(1.3, Math.max(0, view.v(0) - view.v(1)) / SERVO_VOLTS);
          if (real) {
            real.go(view.dt, goal * RAD, up && told, share);
            travelled += Math.abs(real.at / RAD - angle);
            angle = real.at / RAD;
          } else if (up && moving() && part.options.jam !== "yes") {
            const step = Math.min(Math.abs(goal - angle), SERVO_SPEED * view.dt);
            angle += Math.sign(goal - angle) * step;
            travelled += step;
          }
          if (told && up && near() && part.options.jam !== "yes" && !there) {
            there = true;
            if (Math.abs(goal - from) > SERVO_NEAR) kept += 1;
          }
        },
        next: (t) => (moving() ? t + 0.005 : Infinity),
        heat: (view, i) => Math.max(0, (view.v(0) - view.v(1)) * i[0]) * (part.options.jam === "yes" ? 1 : 0.6),
        limits: (view) => [...supply(view, 0, 1, 7), ...signals(view, [2], 1, 7)],
        // Told to stay where it already is, it holds that place.
        // Held still while it is told to go somewhere, it pushes against what holds it with all it has.
        // `told`: it has power and its orders. `stuck`: it has both and cannot follow them. Then `holds` is 0, and `jammed` says that it strains towards an angle it is not at.
        read: () => ({ angle, moved: travelled, told: told && up ? 1 : 0, stuck: told && up && (real ? real.used > 0.98 && !near() : part.options.jam === "yes") ? 1 : 0, holds: told && up && part.options.jam !== "yes" ? 1 : 0, jammed: !real && part.options.jam === "yes" && told && up && moving() ? 1 : 0, asked, kept, late, rushed, dips, needs: SERVO_LEAST }),
      };
    }, sheet: { label: "Tower Pro SG90", url: "https://www.towerpro.com.tw/product/sg90-7/" } },
  { kind: "solenoid", group: "move", pins: two, look: "solenoid", inside: ["Cu", "Fe"], output: true, coil: [["1", "2"]], values: [], options: [], thermal: heat(18, 100, 105),
    run: () => {
      const coil = new Coil(() => 4.5, () => 0.008);
      let pulled = false;
      const should = (now = Math.abs(coil.amps)) => (pulled ? now > 0.25 : now > 0.75);
      return { stamp: (s, view) => coil.stamp(s, view, 0, 1), settle: (view) => { coil.settle(view, 0, 1); pulled = should(); }, heat: () => coil.amps ** 2 * 4.5, limits: (view) => [volts(view, 0, 1, 6, "volts", false)], read: () => ({ pulled: pulled ? 1 : 0 }) };
    }, sheet: { label: "Adafruit 2776", url: "https://www.adafruit.com/product/2776" } },
  { kind: "stepper", group: "move", pins: fixed(pin("a1", "end", "A+"), pin("a2", "end", "A−"), pin("b1", "end", "B+"), pin("b2", "end", "B−")), look: "stepper", inside: ["Cu", "Nd"], output: true, coil: [["a1", "a2"], ["b1", "b2"]], values: [], options: [jam], thermal: heat(8, 600, 100),
    run: (part) => {
      const coils = [0, 1].map(() => new Coil(() => 35, () => 0.045));
      let [electric, angle, travelled] = [0, 0, 0];
      return {
        stamp: (s, view) => { coils[0].stamp(s, view, 0, 1); coils[1].stamp(s, view, 2, 3); },
        settle: (view) => {
          coils[0].settle(view, 0, 1);
          coils[1].settle(view, 2, 3);
          const [a, b] = coils.map((coil) => coil.amps);
          if (Math.hypot(a, b) < 0.12 || part.options.jam === "yes") return;
          const goal = (Math.atan2(b, a) * 180) / Math.PI;
          const turn = ((((goal - electric + 540) % 360) + 360) % 360) - 180;
          // Straight against where it stands it has no reason to go either way.
          if (Math.abs(turn) > 179) return;
          electric += turn;
          // Four full steps of 1.8° make one electrical turn.
          angle += (turn / 360) * 7.2;
          travelled += (Math.abs(turn) / 360) * 7.2;
        },
        next: (t) => t + 0.005,
        heat: () => coils.reduce((sum, coil) => sum + coil.amps ** 2 * 35, 0),
        limits: (_, i) => [amps(Math.max(Math.abs(i[0]), Math.abs(i[2])), 0.35)],
        read: () => ({ angle, moved: travelled }),
      };
    }, sheet: { label: "Adafruit 324", url: "https://www.adafruit.com/product/324" } },
  { kind: "buzzer", group: "move", pins: LEGS, look: "buzzer", inside: ["Cu"], output: true, values: [], options: [],
    run: () => ({
      stamp: (s, view) => { const v = view.v(0) - view.v(1); s.curve(0, 1, v, v > 0 ? v / 170 : v / 1e5, v > 0 ? 1 / 170 : 1e-5); },
      limits: (view) => [...supply(view, 0, 1, 8)],
      read: (view) => ({ sound: view.v(0) - view.v(1) > 3 ? 1 : 0 }),
    }), sheet: { label: "TDB05LFPN", url: "https://www.mouser.com/datasheet/2/400/sd_en-13846.pdf" } },
];

// ---- Power chips and motor drivers -----------------------------------------------------------------------------------------

const regulatorPins = fixed(pin("in", "plus", "IN"), pin("gnd", "minus", "GND"), pin("out", "give", "OUT"));
const ON = 0.7;
const OFF = 0.3;
const share = (plus: number, minus: number, part: number) => (view: View) => part * Math.max(0.5, view.v(plus) - view.v(minus));
/** The way straight through a module that raises the voltage: its diode, with the wire of its coil. */
/**
 * A small servo: degrees a second with nothing on it, the volts below which its chip stops, and how near an angle counts as there.
 * Its sheet (Tower Pro SG90) gives 0.1 s for 60° and 1.8 kgf·cm held still, both at 4.8 V. It gives no current: the two below are what
 * sellers of it list, 220 mA turning and 650 mA held still (from memory).
 */
const [SERVO_SPEED, SERVO_LEAST, SERVO_NEAR] = [600, 3.5, 10];
/** What the small servo turns with when it is held still, in N·m: the 1.8 kgf·cm of its sheet, and the volts its sheet gives that and its speed for. */
export const [SERVO_TORQUE, SERVO_VOLTS] = [0.176, 4.8];
/** Seconds a program should leave it for every 60°: what its sheet gives, and a fifth more. */
export const SERVO_TIME = (60 / SERVO_SPEED) * 1.2;
/** What a small servo takes while it turns freely, and while it is held and pushes with all it has, in amperes. */
export const [SERVO_FREE, SERVO_HELD] = [0.22, 0.65];
const THROUGH: Junction = { is: DIODES["1N5819"].is, n: DIODES["1N5819"].n, rs: DIODES["1N5819"].rs + 0.1 };
const DRIVE: PartDef[] = [
  { kind: "reg5", group: "drive", pins: regulatorPins, look: "to220", inside: ["Si", "P", "B"], values: [], options: [], thermal: heat(65, 60, 125), run: (part) => linear(5 * off(part, "volts"), 2, 1, 35, 0.005), sheet: { label: "LM7805 (TI µA7805)", url: "https://www.ti.com/product/UA7805" } },
  { kind: "reg33", group: "drive", pins: regulatorPins, look: "to220", inside: ["Si", "P", "B"], values: [], options: [], thermal: heat(90, 20, 125), run: (part) => linear(3.3 * off(part, "volts"), 1.2, 0.8, 15, 0.005), sheet: { label: "TLV1117-33", url: "https://www.ti.com/product/TLV1117" } },
  { kind: "boost", group: "drive", pins: regulatorPins, look: "module", inside: ["Si", "Cu"], values: [value("volts", "V", 5, 5, 28)], options: [], thermal: heat(40, 30, 125), run: (part) => converter({ goal: () => part.values.volts, starts: 2, stops: 1.9, reach: () => Infinity, most: 1, limit: 24, through: THROUGH }) },
  { kind: "buck", group: "drive", pins: regulatorPins, look: "module", inside: ["Si", "Cu"], values: [value("volts", "V", 5, 1.3, 35)], options: [], thermal: heat(35, 40, 125), run: (part) => converter({ goal: () => part.values.volts, starts: 4.5, stops: 4.2, reach: (vin) => vin - 1.2, most: 2, limit: 40 }), sheet: { label: "LM2596", url: "https://www.ti.com/product/LM2596" } },
  { kind: "driver1", group: "drive", pins: fixed(pin("oa", "out", "OA"), pin("vcc", "plus", "VCC"), pin("ob", "out", "OB"), pin("gnd", "minus", "GND"), pin("ia", "in", "IA"), pin("ib", "in", "IB")), look: "chip", inside: ["Si", "Cu"], values: [], options: [], thermal: heat(110, 10, 150),
    run: () => {
      const inputs = new Inputs([4, 5], 3, () => 2.5, () => 0.7);
      return {
        stamp: (s, view) => {
          for (const k of [1, 4, 5]) s.g(k, 3, 1e-5);
          const [a, b] = inputs.on;
          halfBridge(s, view, 1, 3, 0, a ? "high" : b ? "low" : "off", 0.9);
          halfBridge(s, view, 1, 3, 2, b ? "high" : a ? "low" : "off", 0.9);
        },
        flips: (view) => inputs.flips(view), settle: (view) => inputs.settle(view),
        limits: (view, i) => [...supply(view, 1, 3, 12), ...signals(view, [4, 5], 3, Math.max(0, view.v(1) - view.v(3)) + 0.5), amps(Math.max(Math.abs(i[0]), Math.abs(i[2])), 0.8)],
        read: (view) => ({ low: view.v(1) - view.v(3) < 2.5 ? 1 : 0, on: inputs.on.some(Boolean) ? 1 : 0 }),
      };
    }, sheet: { label: "L9110S", url: "https://cdn-shop.adafruit.com/product-files/4489/4489_datasheet-l9110.pdf" } },
  { kind: "driver2", group: "drive", look: "chip", inside: ["Si", "Cu"], values: [], options: [], thermal: heat(85, 15, 150),
    pins: fixed(pin("vm", "plus", "VM"), pin("vcc", "plus", "VCC"), pin("gnd", "minus", "GND"), held("stby", "STBY"), held("ain1", "AIN1"), held("ain2", "AIN2"), held("pwma", "PWMA"), pin("ao1", "out", "AO1"), pin("ao2", "out", "AO2"), held("bin1", "BIN1", true), held("bin2", "BIN2", true), held("pwmb", "PWMB", true), pin("bo1", "out", "BO1", true), pin("bo2", "out", "BO2", true)),
    run: () => {
      const inputs = new Inputs([3, 4, 5, 6, 9, 10, 11], 2, share(1, 2, ON), share(1, 2, OFF));
      const sides = (one: boolean, other: boolean, go: boolean): [Side, Side] => (one && other ? ["low", "low"] : !one && !other ? ["off", "off"] : !go ? ["low", "low"] : one ? ["high", "low"] : ["low", "high"]);
      const logic = new Awake(1, 2, () => 2.7);
      const motors = new Awake(0, 2, () => 2.5);
      return {
        stamp: (s, view) => {
          for (const k of [0, 1, 3, 4, 5, 6, 9, 10, 11]) s.g(k, 2, 5e-6);
          const [stby, a1, a2, pa, b1, b2, pb] = inputs.on;
          const ready = stby && logic.on && motors.on;
          const [[ao1, ao2], [bo1, bo2]] = [ready ? sides(a1, a2, pa) : (["off", "off"] as const), ready ? sides(b1, b2, pb) : (["off", "off"] as const)];
          for (const [out, side] of [[7, ao1], [8, ao2], [12, bo1], [13, bo2]] as const) halfBridge(s, view, 0, 2, out, side, 0.25);
        },
        flips: (view) => inputs.flips(view), settle: (view) => { inputs.settle(view); logic.settle(view); motors.settle(view); },
        limits: (view, i) => [...supply(view, 0, 2, 15), ...supply(view, 1, 2, 6).map((item) => ({ ...item, id: `logic${item.id}` })), ...signals(view, [3, 4, 5, 6, 9, 10, 11], 2, 6), amps(Math.max(Math.abs(i[7]), Math.abs(i[8])), 1.2, "amps", 7), amps(Math.max(Math.abs(i[12]), Math.abs(i[13])), 1.2, "amps", 12)],
        read: () => ({ low: logic.on && motors.on ? 0 : 1, asleep: inputs.on[0] ? 0 : 1, on: inputs.on[0] && (inputs.on[1] || inputs.on[2] || inputs.on[4] || inputs.on[5]) ? 1 : 0 }),
      };
    }, sheet: { label: "TB6612FNG", url: "https://toshiba.semicon-storage.com/us/semiconductor/product/motor-driver-ics/brushed-dc-motor-driver-ics/detail.TB6612FNG.html" } },
  { kind: "driverLimit", group: "drive", look: "chip", inside: ["Si", "Cu"], values: [], options: [], thermal: heat(41, 20, 150),
    pins: fixed(pin("vm", "plus", "VM"), pin("gnd", "minus", "GND"), held("in1", "IN1"), held("in2", "IN2"), pin("ilim", "set", "ILIM"), pin("out1", "out", "OUT1"), pin("out2", "out", "OUT2")),
    run: () => {
      const inputs = new Inputs([2, 3], 1, () => 1.5, () => 0.5);
      let limit = 0;
      let limiting = false;
      const [half, total] = [0.28, 0.56];
      const live = new Awake(0, 1, () => 6.4);
      return {
        stamp: (s, view) => {
          s.g(2, 1, 1e-5);
          s.g(3, 1, 1e-5);
          s.g(0, 1, 5e-4 / Math.max(1, view.v(0) - view.v(1)) * 6);
          source(s, view, 1, 4, 1.2, 100);
          const [a, b] = live.on ? inputs.on : [false, false];
          if (a === b) {
            for (const out of [5, 6]) halfBridge(s, view, 0, 1, out, a ? "low" : "off", half);
            return;
          }
          const [high, low] = a ? [5, 6] : [6, 5];
          halfBridge(s, view, 0, 1, low, "low", half);
          const vm = view.v(0) - view.v(1);
          const out = view.v(high) - view.v(1);
          if (!s.region((vm - out) / half <= limit ? 0 : 1)) return halfBridge(s, view, 0, 1, high, "high", half);
          // It chops: the motor gets a steady current, and the supply only pays for the power that takes.
          source(s, view, 1, high, vm, half, limit);
          s.g(0, 1, Math.max(0, limit * (out + limit * total)) / Math.max(1, vm) / Math.max(1, vm));
        },
        flips: (view) => inputs.flips(view),
        settle: (view, i) => {
          inputs.settle(view);
          live.settle(view);
          // The maker's formula: 64,000 divided by the resistor from ILIM to GND.
          limit = Math.min(4, (64000 * Math.max(0, -i[4])) / Math.max(0.01, view.v(4) - view.v(1)));
          limiting = Math.max(Math.abs(i[5]), Math.abs(i[6])) > limit * 0.98 && inputs.on[0] !== inputs.on[1];
        },
        heat: (_, i) => Math.max(Math.abs(i[5]), Math.abs(i[6])) ** 2 * total + 0.02,
        limits: (view, i) => [...supply(view, 0, 1, 45), ...signals(view, [2, 3], 1, 7), amps(Math.max(Math.abs(i[5]), Math.abs(i[6])), 3.6)],
        read: () => ({ low: live.on ? 0 : 1, limit, limiting: limiting ? 1 : 0, on: inputs.on[0] !== inputs.on[1] ? 1 : 0 }),
      };
    }, sheet: { label: "DRV8871", url: "https://www.ti.com/product/DRV8871" } },
  { kind: "driver3", group: "drive", look: "chip", inside: ["Si", "Cu"], values: [], options: [], thermal: heat(40, 20, 150),
    pins: fixed(pin("vm", "plus", "VM"), pin("gnd", "minus", "GND"), held("sleep", "nSLEEP"), held("in1", "IN1"), held("en1", "EN1"), pin("out1", "out", "OUT1"), held("in2", "IN2"), held("en2", "EN2"), pin("out2", "out", "OUT2"), held("in3", "IN3"), held("en3", "EN3"), pin("out3", "out", "OUT3")),
    run: () => {
      const inputs = new Inputs([2, 3, 4, 6, 7, 9, 10], 1, () => 2, () => 0.8);
      const live = new Awake(0, 1, () => 8);
      return {
        stamp: (s, view) => {
          for (const k of [0, 2, 3, 4, 6, 7, 9, 10]) s.g(k, 1, 1e-5);
          const [awake, ...rest] = inputs.on;
          [5, 8, 11].forEach((out, n) => halfBridge(s, view, 0, 1, out, !awake || !live.on || !rest[2 * n + 1] ? "off" : rest[2 * n] ? "high" : "low", 0.24));
        },
        flips: (view) => inputs.flips(view), settle: (view) => { inputs.settle(view); live.settle(view); },
        limits: (view, i) => [...supply(view, 0, 1, 65), ...signals(view, [2, 3, 4, 6, 7, 9, 10], 1, 7), amps(Math.max(...[5, 8, 11].map((k) => Math.abs(i[k]))), 1.75)],
        read: () => ({ low: live.on ? 0 : 1, asleep: inputs.on[0] ? 0 : 1, on: inputs.on[2] || inputs.on[4] || inputs.on[6] ? 1 : 0 }),
      };
    }, sheet: { label: "DRV8313", url: "https://www.ti.com/product/DRV8313" } },
  { kind: "driverLow", group: "drive", look: "chip", inside: ["Si", "Cu"], values: [], options: [], thermal: heat(60, 15, 150),
    pins: fixed(pin("vm", "plus", "VM"), pin("gnd", "minus", "GND"), pin("vio", "plus", "VIO"), held("uh", "UH"), held("ul", "UL"), pin("u", "out", "U"), held("vh", "VH"), held("vl", "VL"), pin("v", "out", "V"), held("wh", "WH"), held("wl", "WL"), pin("w", "out", "W")),
    run: () => {
      const inputs = new Inputs([3, 4, 6, 7, 9, 10], 1, share(2, 1, ON), share(2, 1, OFF));
      const [live, logic] = [new Awake(0, 1, () => 2), new Awake(2, 1, () => 1.7)];
      const outs = [5, 8, 11];
      return {
        stamp: (s, view) => {
          for (const k of [0, 2, 3, 4, 6, 7, 9, 10]) s.g(k, 1, 5e-6);
          // High and low together would be a short, so the chip then turns that side off.
          outs.forEach((out, n) => { const [high, low] = [inputs.on[2 * n], inputs.on[2 * n + 1]]; halfBridge(s, view, 0, 1, out, !live.on || !logic.on || high === low ? "off" : high ? "high" : "low", 0.17); });
        },
        flips: (view) => inputs.flips(view), settle: (view) => { inputs.settle(view); live.settle(view); logic.settle(view); },
        heat: (_, i) => outs.reduce((sum, k) => sum + i[k] ** 2 * 0.17, 0) + 0.01,
        limits: (view, i) => [...supply(view, 0, 1, 12), ...supply(view, 2, 1, 5.5).map((item) => ({ ...item, id: `logic${item.id}` })), ...signals(view, [3, 4, 6, 7, 9, 10], 1, 5.5), amps(Math.max(...outs.map((k) => Math.abs(i[k]))), 1.4)],
        read: () => ({ low: live.on && logic.on ? 0 : 1, on: inputs.on.some(Boolean) ? 1 : 0 }),
      };
    }, sheet: { label: "TMC6300", url: "https://www.analog.com/en/products/tmc6300.html" } },
  { kind: "bridge", group: "drive", look: "chip", inside: ["Si", "Cu"], values: [], options: [{ key: "cooled", values: ["none", "fan"] }], thermal: (part) => ({ perWatt: part.options.cooled === "fan" ? 3 : 8, seconds: 120, max: 150 }),
    pins: fixed(pin("bp", "plus", "B+"), pin("bm", "minus", "B−"), pin("mp", "out", "M+"), pin("mm", "out", "M−"), held("rpwm", "RPWM"), held("lpwm", "LPWM"), held("ren", "R_EN"), held("len", "L_EN"), pin("vcc", "plus", "VCC"), pin("gnd", "minus", "GND", true)),
    run: () => {
      const inputs = new Inputs([4, 5, 6, 7], 1, () => 1.75, () => 1.4);
      const [live, logic] = [new Awake(0, 1, () => 5.5), new Awake(8, 1, () => 4)];
      return {
        stamp: (s, view) => {
          for (const k of [0, 4, 5, 6, 7]) s.g(k, 1, 1e-5);
          s.g(8, 1, 1e-3);
          s.g(9, 1, 100);
          const [right, left, a, b] = inputs.on;
          const ready = live.on && logic.on;
          halfBridge(s, view, 0, 1, 2, !ready || !a ? "off" : right ? "high" : "low", 0.016);
          halfBridge(s, view, 0, 1, 3, !ready || !b ? "off" : left ? "high" : "low", 0.016);
        },
        flips: (view) => inputs.flips(view), settle: (view) => { inputs.settle(view); live.settle(view); logic.settle(view); },
        heat: (_, i) => (i[2] ** 2 + i[3] ** 2) * 0.016 + 0.05,
        limits: (view, i) => [...supply(view, 0, 1, 27), ...supply(view, 8, 1, 5.5).map((item) => ({ ...item, id: `logic${item.id}` })), ...signals(view, [4, 5, 6, 7], 1, 5.5), amps(Math.max(Math.abs(i[2]), Math.abs(i[3])), 43)],
        read: () => ({ low: live.on && logic.on ? 0 : 1, asleep: inputs.on[2] || inputs.on[3] ? 0 : 1, on: (inputs.on[0] && inputs.on[2]) || (inputs.on[1] && inputs.on[3]) ? 1 : 0 }),
      };
    }, sheet: { label: "BTS7960 (IBT-2)", url: "https://www.infineon.com/cms/en/product/power/motor-control-ics/brushed-dc-motor-driver-ics/integrated-full-bridge-driver/" } },
  { kind: "stepDriver", group: "drive", look: "chip", inside: ["Si", "Cu"], values: [value("limit", "A", 0.5, 0.05, 2)], options: [{ key: "cooled", values: ["none", "sink", "fan"] }], thermal: (part) => ({ perWatt: { none: 95, sink: 45, fan: 25 }[part.options.cooled] ?? 95, seconds: 30, max: 150 }),
    // RESET floats on this chip, so it has to be joined to something. SLEEP is held high, the others low.
    pins: fixed(held("en", "EN", true), held("ms1", "MS1", true), held("ms2", "MS2", true), held("ms3", "MS3", true), pin("reset", "in", "RESET"), held("sleep", "SLEEP", true), pin("step", "in", "STEP"), pin("dir", "in", "DIR"),
      pin("vmot", "plus", "VMOT"), pin("gnd", "minus", "GND"), pin("b2", "out", "2B"), pin("a2", "out", "2A"), pin("a1", "out", "1A"), pin("b1", "out", "1B"), pin("vdd", "plus", "VDD"), pin("gnd2", "minus", "GND", true)),
    run: (part) => {
      const inputs = new Inputs([0, 1, 2, 3, 4, 5, 6, 7], 9, share(14, 9, ON), share(14, 9, OFF));
      const logic = new Awake(14, 9, () => 3);
      const size = () => { const [, a, b, c] = inputs.on; return a && b && c ? 16 : a && b ? 8 : b ? 4 : a ? 2 : 1; };
      const base = stepping({ plus: 8, minus: 9, a: [12, 13], b: [11, 10], ohms: 0.32, least: 8, most: 35, amps: 2, limit: () => part.values.limit, size, inputs, step: 6, dir: 7, off: () => inputs.on[0], ready: () => logic.on && inputs.on[5] && inputs.on[4], reset: () => !inputs.on[4] });
      return {
        ...base,
        stamp: (s, view) => {
          for (const k of [0, 1, 2, 3, 6, 7]) s.g(k, 9, 1e-5);
          s.g(5, 14, 1e-5);
          s.g(14, 9, 1e-3);
          s.g(15, 9, 100);
          base.stamp(s, view);
        },
        settle: (view, i) => { base.settle!(view, i); logic.settle(view); },
        limits: (view, i) => [...base.limits!(view, i), ...supply(view, 14, 9, 5.5).map((item) => ({ ...item, id: `logic${item.id}` })), ...signals(view, [0, 1, 2, 3, 4, 5, 6, 7], 9, 5.5)],
        read: (view, i) => ({ ...base.read!(view, i), asleep: inputs.on[4] && inputs.on[5] ? 0 : 1 }),
      };
    }, sheet: { label: "A4988 (Pololu 1182)", url: "https://www.pololu.com/product/1182" } },
  { kind: "stepBig", group: "drive", look: "chip", inside: ["Si", "Cu"], values: [value("limit", "A", 2.8, 1, 5.6)], options: [{ key: "micro", values: ["2", "4", "8", "16", "32"], plain: true }], thermal: heat(9, 300, 100),
    pins: fixed(held("pul", "PUL"), held("dir", "DIR"), held("ena", "ENA", true), pin("com", "minus", "COM"), pin("vp", "plus", "+V"), pin("gnd", "minus", "GND"), pin("a1", "out", "A+"), pin("a2", "out", "A−"), pin("b1", "out", "B+"), pin("b2", "out", "B−")),
    run: (part) => {
      const inputs = new Inputs([0, 1, 2], 3, () => 3.5, () => 0.8);
      const base = stepping({ plus: 4, minus: 5, a: [6, 7], b: [8, 9], ohms: 0.1, least: 20, most: 50, amps: 5.6, limit: () => part.values.limit, size: () => Number(part.options.micro), inputs, step: 0, dir: 1, off: () => inputs.on[2], ready: () => true, reset: () => false });
      // The inputs light a small lamp each, so they take some milliamps. Inside, they are cut off from the motor side.
      return { ...base, stamp: (s, view) => { for (const k of [0, 1, 2]) s.g(k, 3, 1 / 600); s.g(3, 5, 1e-6); base.stamp(s, view); }, limits: (view, i) => [...base.limits!(view, i), ...signals(view, [0, 1, 2], 3, 7)] };
    }, sheet: { label: "DM556", url: "https://www.omc-stepperonline.com/digital-stepper-driver-1-0-5-6a-20-50vdc-for-nema-23-24-34-stepper-motor-dm556t" } },
  { kind: "esc", group: "drive", look: "chip", inside: ["Si", "Cu"], values: [], options: [{ key: "most", values: ["30", "10", "60", "100"], plain: true }], thermal: (part) => ({ perWatt: 320 / Number(part.options.most), seconds: 60, max: 120 }),
    pins: fixed(pin("plus", "plus", "+"), pin("minus", "minus", "−"), held("signal", "S"), pin("gnd", "minus", "GND", true), pin("a", "out", "A"), pin("b", "out", "B"), pin("c", "out", "C")),
    run: (part) => speedControl(() => Number(part.options.most)), sheet: { label: "BLHeli_S", url: "https://github.com/bitdump/BLHeli" } },
];

// ---- Small chips -----------------------------------------------------------------------------------------------------------

const gateRules: Record<string, (a: boolean, b: boolean) => boolean> = { AND: (a, b) => a && b, OR: (a, b) => a || b, NAND: (a, b) => !(a && b), NOR: (a, b) => !(a || b), XOR: (a, b) => a !== b, NOT: (a) => !a };
const CHIPS: PartDef[] = [
  { kind: "timer", group: "chip", look: "chip", inside: ["Si", "P", "B"], values: [], options: [], thermal: heat(100, 10, 125),
    pins: fixed(pin("gnd", "minus", "GND"), pin("trig", "in", "TRIG"), pin("out", "out", "OUT"), pin("reset", "in", "RESET"), pin("ctrl", "set", "CTRL", true), pin("thr", "in", "THR"), pin("dis", "pull", "DIS", true), pin("vcc", "plus", "VCC")),
    run: () => {
      let high = false;
      const next = (view: View) => {
        const v = (k: number) => view.v(k) - view.v(0);
        return v(3) < 0.7 ? false : v(1) < v(4) / 2 ? true : v(5) > v(4) ? false : high;
      };
      return {
        stamp: (s, view) => {
          s.g(7, 4, 1 / 5000);
          s.g(4, 0, 1 / 10000);
          s.g(7, 0, 1 / 2500);
          s.g(3, 7, 1e-5);
          if (high) source(s, view, 7, 2, -1.4, 6);
          else s.g(2, 0, 1 / 8);
          if (!high) s.g(6, 0, 1 / 15);
        },
        flips: (view) => next(view) !== high,
        settle: (view) => { high = next(view); },
        limits: (view, i) => [...supply(view, 7, 0, 16), ...(view.v(7) - view.v(0) < 4.5 ? [] : signals(view, [1, 3, 5], 0, view.v(7) - view.v(0) + 0.5)), amps(i[2], 0.2), amps(i[6], 0.2, "amps", 6)],
        read: (view) => ({ high: high ? 1 : 0, low: view.v(7) - view.v(0) < 4.5 ? 1 : 0 }),
      };
    }, sheet: { label: "NE555", url: "https://www.ti.com/product/NE555" } },
  { kind: "opamp", group: "chip", pins: fixed(pin("p", "in", "+"), pin("n", "in", "−"), pin("out", "out", "OUT"), pin("vp", "plus", "V+"), pin("vn", "minus", "V−")), look: "chip", inside: ["Si", "P", "B"], values: [], options: [], thermal: heat(250, 5, 150), run: () => amplifier(0.02, 6), sheet: { label: "MCP6001", url: "https://www.microchip.com/en-us/product/mcp6001" } },
  { kind: "compare", group: "chip", pins: fixed(pin("p", "in", "+"), pin("n", "in", "−"), pin("out", "pull", "OUT"), pin("vp", "plus", "V+"), pin("vn", "minus", "V−")), look: "chip", inside: ["Si", "P", "B"], values: [], options: [], thermal: heat(170, 8, 125),
    run: () => {
      let low = false;
      const next = (view: View) => { const d = view.v(0) - view.v(1); return view.v(3) - view.v(4) < 2 ? false : low ? d < 0.001 : d < -0.001; };
      return {
        stamp: (s) => { s.g(3, 4, 1e-4); s.g(2, 4, low ? 1 / 40 : 1e-9); },
        flips: (view) => next(view) !== low, settle: (view) => { low = next(view); },
        limits: (view, i) => [...supply(view, 3, 4, 36), ...signals(view, [0, 1], 4, 36), amps(i[2], 0.006)],
        read: () => ({ high: low ? 0 : 1 }),
      };
    }, sheet: { label: "LM393", url: "https://www.ti.com/product/LM393" } },
  { kind: "gate", group: "chip", pins: (part) => [pin("a", "in", "A"), ...(part.options.gate === "NOT" ? [] : [pin("b", "in", "B")]), pin("y", "out", "Y"), pin("vcc", "plus", "VCC"), pin("gnd", "minus", "GND")], look: "chip", inside: ["Si", "P", "B"], values: [], options: [{ key: "gate", values: Object.keys(gateRules), plain: true }], thermal: heat(240, 5, 150),
    run: (part) => {
      const one = part.options.gate === "NOT";
      const [y, vcc, gnd] = one ? [1, 2, 3] : [2, 3, 4];
      const inputs = new Inputs(one ? [0] : [0, 1], gnd, share(vcc, gnd, 0.6), share(vcc, gnd, 0.4));
      return {
        stamp: (s) => { s.g(vcc, gnd, 1e-6); s.g(gateRules[part.options.gate](inputs.on[0], inputs.on[1]) ? vcc : gnd, y, 1 / 17); },
        alone: true, flips: (view) => inputs.flips(view), settle: (view) => inputs.settle(view),
        limits: (view, i) => [...supply(view, vcc, gnd, 6.5), ...signals(view, one ? [0] : [0, 1], gnd, 6.5), amps(i[y], 0.032)],
        read: () => ({ high: gateRules[part.options.gate](inputs.on[0], inputs.on[1]) ? 1 : 0 }),
      };
    }, sheet: { label: "SN74LVC1G08", url: "https://www.ti.com/product/SN74LVC1G08" } },
];

// ---- Sensors ----------------------------------------------------------------------------------------------------------------

/** Volts out of the distance sensor, by centimetres. Read off the maker's graph. Too close, it gives less again, as if things were further away. */
const DISTANCE = [[0, 0.6], [2, 1.6], [4, 2.6], [6.5, 3.1], [10, 2.3], [15, 1.65], [20, 1.3], [30, 0.92], [40, 0.74], [50, 0.61], [60, 0.52], [70, 0.45], [80, 0.4]] as const;
const SENSE: PartDef[] = [
  { kind: "ldr", group: "sense", pins: two, look: "ldr", inside: ["Cd", "S"], values: [value("light", "lx", 300, 0.1, 50000, { live: true })], options: [], thermal: heat(400, 10, 75),
    run: (part) => { const ohms = () => Math.min(2e6, off(part, "ohms") * 14000 * (part.values.light / 10) ** -0.7); return { stamp: (s) => s.g(0, 1, 1 / ohms()), limits: (view, i) => [{ id: "watts", now: (view.v(0) - view.v(1)) * i[0], max: 0.1 }], read: () => ({ ohms: ohms() }) }; }, sheet: { label: "GL5528", url: "https://cdn.sparkfun.com/datasheets/Sensors/LightImaging/SEN-09088.pdf" } },
  { kind: "ntc", group: "sense", pins: two, look: "bead", inside: ["Mn", "Ni"], values: [value("celsius", "°C", 25, -40, 125, { live: true })], options: [], thermal: heat(400, 10, 150),
    run: (part) => { const ohms = () => off(part, "ohms") * 10000 * Math.exp(3950 * (1 / (part.values.celsius + 273.15) - 1 / 298.15)); return { stamp: (s) => s.g(0, 1, 1 / ohms()), read: () => ({ ohms: ohms() }) }; } },
  { kind: "distance", group: "sense", pins: fixed(pin("out", "out", "OUT"), pin("gnd", "minus", "GND"), pin("vcc", "plus", "VCC")), look: "module", inside: ["Ga", "As"], values: [value("cm", "cm", 30, 10, 80, { live: true })], options: [],
    run: (part) => ({
      // It wakes up little by little. With a sudden edge, a supply that rises slowly past it would have no answer.
      stamp: (s, view) => { const on = between([[4.3, 0], [4.5, 1]], view.v(2) - view.v(1)); s.g(2, 1, 1e-6 + 0.006 * on); source(s, view, 1, 0, on * between(DISTANCE, part.values.cm), 500); },
      heat: () => 0, limits: (view) => supply(view, 2, 1, 7), read: (view) => ({ volts: view.v(0) - view.v(1), low: view.v(2) - view.v(1) < 4.4 ? 1 : 0 }),
    }), sheet: { label: "Sharp GP2Y0A21YK0F", url: "https://global.sharp/products/device/lineup/data/pdf/datasheet/gp2y0a21yk_e.pdf" } },
  { kind: "tilt", group: "sense", pins: two, look: "bead", inside: ["Au"], values: [], options: [{ key: "tilted", values: ["no", "yes"], live: true }],
    run: (part) => ({ stamp: (s, view) => contacts(s, view, 0, 1, part.options.tilted !== "yes", 1), limits: (_, i) => [amps(i[0], 0.02)], read: () => ({ closed: part.options.tilted === "yes" ? 0 : 1 }) }) },
  { kind: "hall", group: "sense", pins: fixed(pin("vcc", "plus", "VCC"), pin("gnd", "minus", "GND"), pin("out", "pull", "OUT")), look: "to92", inside: ["Si", "Nd"], values: [value("field", "mT", 0, -200, 200, { live: true })], options: [], thermal: heat(170, 5, 150),
    run: (part) => {
      let near = false;
      const next = () => (near ? part.values.field > 3.2 : part.values.field > 6.9);
      const alive = (view: View) => view.v(0) - view.v(1) > 2.5;
      return { stamp: (s, view) => { s.g(0, 1, 0.0027 / Math.max(2.5, view.v(0) - view.v(1))); s.g(2, 1, near && alive(view) ? 1 / 22 : 1e-8); }, flips: () => next() !== near, settle: () => { near = next(); }, limits: (view, i) => [...supply(view, 0, 1, 40), amps(i[2], 0.03)], read: () => ({ near: near ? 1 : 0 }) };
    }, sheet: { label: "DRV5023", url: "https://www.ti.com/product/DRV5023" } },
];

// ---- Boards. Each pin is set by hand, or by code that runs on the board. ---------------------------------------------------------

interface BoardSpec { pins: PinDef[]; /** What an output of a program is like inside, and the weak pulls of its inputs, in ohms. Both typical. */ ohms: number; pull: number; /** How many of them are on the left side. */ left: number; io: string[]; logic: number; most: number; /** What the makers advise for one pin, when that is less. */ wise?: number; all: number; own: number; stand: number; out33: number; /** The most its 3.3 V side survives. */ max33: number; feed: string; feedMin: number; feedMax: number; five?: string; three: string; gnd: string; /** The capacitors on the board, at each pin with power, in farads. */ holds: Record<string, number> }
const io = (id: string) => pin(id.toLowerCase(), "both", id, true);
const names = (prefix: string, list: (number | string)[]) => list.map((n) => `${prefix}${n}`);
const boardSpec = (left: string[], right: string[], more: Omit<BoardSpec, "pins" | "left" | "io" | "max33">, listen: string[] = []): BoardSpec => {
  const special: Record<string, Role> = { [more.feed]: "plus", [more.three]: "give", ...(more.five ? { [more.five]: "give" as const } : {}) };
  const seen = new Map<string, number>();
  const pins = [...left, ...right].map((mark): PinDef => {
    const id = mark.toLowerCase();
    if (listen.includes(mark)) return pin(id, "in", mark, true);
    if (mark !== "GND") return special[id] ? pin(id, special[id], mark, true) : io(mark);
    seen.set("gnd", (seen.get("gnd") ?? 0) + 1);
    return pin(seen.get("gnd") === 1 ? "gnd" : `gnd${seen.get("gnd")}`, "minus", mark, true);
  });
  return { ...more, max33: 3.6, pins, left: left.length, io: pins.filter((item) => item.role === "both").map((item) => item.id) };
};
export const BOARDS: Record<string, BoardSpec> = {
  pico: boardSpec(["GP0", "GP1", "GND", ...names("GP", [2, 3, 4, 5]), "GND", ...names("GP", [6, 7, 8, 9]), "GND", ...names("GP", [10, 11, 12, 13]), "GND", "GP14", "GP15"], ["VBUS", "VSYS", "GND", "3V3", "GP28", "GND", "GP27", "GP26", "GP22", "GND", ...names("GP", [21, 20, 19, 18]), "GND", "GP17", "GP16"],
    { ohms: 35, pull: 55000, logic: 3.3, most: 0.012, all: 0.05, own: 0.025, stand: 3.6, out33: 0.3, feed: "vsys", feedMin: 1.8, feedMax: 5.5, five: "vbus", three: "3v3", gnd: "gnd", holds: { vsys: 4.7e-5, "3v3": 4.7e-5 } }),
  esp32: boardSpec(["3V3", ...names("IO", [36, 39, 34, 35, 32, 33, 25, 26, 27, 14, 12]), "GND", "IO13", "VIN"], ["GND", ...names("IO", [23, 22]), "TX", "RX", "IO21", "GND", ...names("IO", [19, 18, 5, 17, 16, 4, 2, 15])],
    { ohms: 35, pull: 45000, logic: 3.3, most: 0.02, all: 0.2, own: 0.08, stand: 3.6, out33: 0.5, feed: "vin", feedMin: 4.5, feedMax: 12, three: "3v3", gnd: "gnd", holds: { vin: 1e-5, "3v3": 2.2e-5 } }, ["IO36", "IO39", "IO34", "IO35"]),
  uno: boardSpec(["VIN", "GND", "GND", "5V", "3V3", ...names("A", [0, 1, 2, 3, 4, 5])], [...names("D", [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]), "GND"],
    { ohms: 25, pull: 35000, logic: 5, most: 0.04, wise: 0.02, all: 0.2, own: 0.045, stand: 5.5, out33: 0.05, feed: "vin", feedMin: 6.5, feedMax: 20, five: "5v", three: "3v3", gnd: "gnd", holds: { vin: 4.7e-5, "5v": 4.7e-5, "3v3": 1e-6 } }),
};
/** What is left of the 5 V of USB behind the diode on a Pico and on ESP32 boards. */
const BEHIND_DIODE = 4.7;
/** NCP1117 and LP2985, the Uno's own regulators, by their data sheets. */
const [DROP5, DROP33] = [1.1, 0.2];
/**
 * What a board's own regulator may turn into heat, in watts: (what comes in − what it makes) × all the current that goes through it.
 * - Uno: NCP1117 in SOT-223 makes its 5 V. Its sheet (onsemi NCP1117/D): 160 °C/W from junction to air on the smallest pad, 15 °C/W to its
 *   tab, a junction of 125 °C at most in use, and it switches itself off at about 175 °C. On the copper of an Uno it is about 100 °C/W
 *   (between the sheet's two figures; the board itself is not measured there), so (125 − 25) ÷ 100 = 1 W in a room of 25 °C.
 * - ESP32 boards: AMS1117-3.3 in SOT-223. Its sheet: 90 °C/W to air (46 to over 90 with the copper), 125 °C, off at 165 °C: 1.1 W.
 * - Pico: a switching converter (RT6150, by the Pico's data sheet) that loses about a tenth, whatever comes in. It has no such limit.
 */
export const REGULATOR: Record<string, { watts: number; makes: number } | undefined> = { uno: { watts: 1, makes: 5 }, esp32: { watts: 1.1, makes: 3.3 } };
/**
 * How fast that heat comes. Of the 100 °C/W, 15 lie between the chip and its tab (NCP1117/D: junction to case 15 °C/W) and are there within half a
 * second. The rest is a few square centimetres of board, which take the better part of a minute: about 0.5 J/K for the tab and the copper around it
 * times 85 °C/W is some 40 s; 25 s is the careful end (estimate: the sheet gives no curve for pulses). So a servo that starts up for a third of a
 * second is no load for it, and what it has to give all the time is.
 */
const REGULATOR_WARMS = [[0.15, 0.3], [0.85, 25]] as const;
/** What the Uno's own regulator gives at most before it holds the current back (NCP1117/D: output current in excess of 1.0 A). */
const FIVE_MOST = 1;
/** An Uno takes its power from VIN and lets go of USB once VIN is above this: its comparator holds half of VIN against its 3.3 V (Uno R3 schematic; from memory). */
const VIN_WINS = 6.6;
export const PIN_MODES = ["read", "high", "low", "pwm", "servo"] as const;
function board(kind: string): PartDef {
  const spec = BOARDS[kind];
  const chip = chipOf(kind);
  const uno = kind === "uno";
  const at = (id: string) => spec.pins.findIndex((item) => item.id === id);
  const grounds = spec.pins.flatMap((item, k) => (item.role === "minus" ? [k] : []));
  const [gnd, feed, three, five] = [at(spec.gnd), at(spec.feed), at(spec.three), spec.five ? at(spec.five) : -1];
  const rail = at(chip.rail);
  const pins = spec.io.map((id) => [id, at(id)] as const);
  const listens = spec.pins.flatMap((item, k) => (item.role === "in" ? [k] : []));
  return {
    kind, group: "board", look: "board", ports: chip.ports, rail: chip.rail, inside: ["Si", "Cu", "Au"], level: "limits", pins: () => spec.pins, minus: spec.gnd,
    values: [value("hz", "Hz", 500, 1, 20000, { live: true }), value("duty", "%", 50, 0, 100, { live: true }), value("angle", "°", 90, 0, 180, { live: true }), ...(uno ? [] : [METRES, WALLS])],
    options: [{ key: "usb", values: ["yes", "no"], live: true }, { key: "by", values: ["hand", "code"] }, ...(kind === "pico" ? [{ key: "radio", values: ["no", "yes"] }] : [])],
    run: (part) => {
      const coded = part.options.by === "code";
      const numbered = chip.ports.map(at);
      /** See use.ts for what the numbers mean. Until a program says otherwise, every pin listens. */
      const told = new Uint8Array(numbered.length);
      // Which pin feeds the board while the USB cable is out.
      let by: "feed" | "five" | "three" | null = null;
      const cable = () => part.options.usb === "yes";
      /** With enough on VIN an Uno runs from that and not from its cable, as the real one does. */
      let vinUp = false;
      const usb = () => cable() && !(uno && vinUp);
      const regulator = REGULATOR[kind];
      /** The volts its regulator loses while the board is fed where power should come in. */
      const lost = (view: View) => (regulator && by === "feed" && !usb() ? Math.max(0, view.v(feed) - view.v(gnd) - regulator.makes) : 0);
      const mode = (id: string) => part.options[id] ?? "read";
      /** How long each round is, and how much of it the pin is high. */
      const pulse = (id: string): [number, number] => (mode(id) === "servo" ? [0.02, 0.0005 + (0.0019 * part.values.angle) / 180] : [1 / part.values.hz, part.values.duty / 100 / part.values.hz]);
      const high = (id: string, t: number) => {
        if (mode(id) === "high") return true;
        if (mode(id) === "low") return false;
        const [round, up] = pulse(id);
        return (t + 1e-9) % round < up;
      };
      // Without these a supply that is too weak would drop to nothing at once, and it does not.
      const held = Object.entries(spec.holds).map(([id, farads]) => ({ k: at(id), farads, volts: 0 }));
      let now = 0;
      /** What its radio takes on top of the rest. */
      let radio = 0;
      const fiveOut = () => five >= 0 && (usb() || (kind === "uno" && by === "feed"));
      const used = (view: View, i: ArrayLike<number>) => {
        const list: Limit[] = [];
        for (const [, k] of pins) {
          // What a pin stands is an absolute maximum (ATmega328P sheet: "DC current per I/O pin 40 mA"): no pulse may go past it either.
          if (i[k] !== 0) list.push({ ...amps(i[k], spec.most, "pin", k), peak: spec.most, ...(spec.wise ? { wise: spec.wise } : {}) });
          const v = view.v(k) - view.v(gnd);
          if (v > spec.logic) list.push({ id: "pinVolts", now: v, max: spec.stand, pin: k });
          else if (v < 0) list.push({ id: "pinBelow", now: -v, max: 0.5, pin: k });
        }
        // The pins it gives its own 3.3 V and 5 V out on are at what they stand only when something else pushes them higher. At their own voltage they are not "close to their limit".
        const pushed = (k: number, own: number) => view.v(k) - view.v(gnd) > own + 0.15;
        list.push(...signals(view, listens, gnd, spec.stand), ...((usb() || by !== "three") && !pushed(three, 3.3) ? [] : signals(view, [three], gnd, spec.max33)), ...(five >= 0 && !(fiveOut() && !pushed(five, 5)) ? signals(view, [five], gnd, 5.5) : []));
        return list;
      };
      return {
        stamp: (s, view) => {
          for (const k of grounds) if (k !== gnd) s.g(k, gnd, 100);
          for (const k of listens) s.g(k, gnd, 1e-8);
          for (const { k, farads, volts } of held) if (view.joined(k)) {
            s.g(k, gnd, farads / view.dt);
            s.i(gnd, k, (farads / view.dt) * volts);
          }
          // Everything the board gives out comes in from here.
          const into = by === "five" ? five : by === "three" ? three : feed;
          if (!usb()) s.g(into, gnd, by ? (spec.own + radio) / Math.max(1, view.v(into) - view.v(gnd)) : 1e-6);
          if (coded) {
            // The chip and its outputs run on this pin.
            for (let n = 0; n < numbered.length; n += 1) {
              const k = numbered[n];
              if (!view.joined(k)) continue;
              if (told[n] === 1) s.g(k, gnd, 1 / spec.ohms);
              else if (told[n] === 2) s.g(rail, k, 1 / spec.ohms);
              else {
                s.g(k, gnd, 1e-8);
                s.i(gnd, k, 1e-8 * hum(n, view.t) * (spec.logic / 5));
                if (told[n] === 3) s.g(rail, k, 1 / spec.pull);
                else if (told[n] === 4) s.g(k, gnd, 1 / spec.pull);
              }
            }
            // With nothing coming in, it lives on what is left in the capacitors.
            if (!usb() && !by) s.g(rail, gnd, (spec.own + radio) / spec.logic);
          }
          if (!usb() && !by) return;
          const from = usb() ? gnd : into;
          // USB also reaches the pin that power can come in on, through a diode that lets nothing back.
          if (usb() && !uno) source(s, view, gnd, feed, BEHIND_DIODE, 0.3, 0.75, 0, gnd);
          // With too little coming in, the 5 V pin follows it from about 1.1 V below, and 3.3 V follows the 5 V pin.
          const low = coded && uno && fiveOut() && !usb() && s.region(view.v(feed) - view.v(gnd) < 5 + DROP5 ? 1 : 0) === 1;
          if (low) source(s, view, feed, five, -DROP5, 0.3, 1.1, 0);
          // What the board itself runs on can swallow a little that comes back in through a pin.
          else if (fiveOut()) source(s, view, gnd, five, 5, 0.3, coded ? 1.1 : 0.75, uno && coded ? -spec.own : 0, from);
          // A Pico's regulator can also raise the voltage, so there 3.3 V holds until its input gives out.
          const [behind, drop] = uno ? [five, DROP33] : kind === "esp32" && !usb() ? [feed, DROP5] : [-1, 0];
          const low33 = coded && behind >= 0 && (usb() || by !== "three") && s.region(view.v(behind) - view.v(gnd) < 3.3 + drop ? 1 : 0) === 1;
          if (low33) source(s, view, behind, three, -drop, 0.3, spec.out33 * 1.5, 0, from);
          else if (usb() || by !== "three") source(s, view, gnd, three, 3.3, 0.3, spec.out33 * 1.5, !uno && coded ? -spec.own : 0, from);
          if (coded) return;
          for (const [id, k] of pins) {
            if (mode(id) === "read") s.g(k, gnd, 1e-8);
            else if (high(id, now)) source(s, view, gnd, k, spec.logic, 35, Infinity, -Infinity, from);
            else s.g(k, gnd, 1 / 35);
          }
        },
        settle: (view) => {
          now = view.t;
          for (const item of held) item.volts = view.v(item.k) - view.v(gnd);
          vinUp = uno && view.v(feed) - view.v(gnd) > (vinUp ? VIN_WINS - 0.2 : VIN_WINS);
          const has = (k: number, least: number, now: boolean) => k >= 0 && view.v(k) - view.v(gnd) > (now ? least * 0.95 : least);
          const was = by;
          // It makes its own 5 V and 3.3 V, so those only count while nothing comes in where it should.
          // Its regulator does not stop below that: it gives less, and the chip goes on with it.
          by = has(feed, coded ? Math.min(3, spec.feedMin) : spec.feedMin, was === "feed") ? "feed" : was === "feed" ? null : has(five, 4.5, was === "five") ? "five" : was === "five" ? null : has(three, 3, was === "three") ? "three" : null;
        },
        next: (t) => {
          let soon = Infinity;
          if (coded) return soon;
          for (const [id] of pins) if (mode(id) === "pwm" || mode(id) === "servo") {
            const [round, up] = pulse(id);
            const into = (t + 1e-9) % round;
            // Just past the edge, so rounding cannot leave it on the wrong side.
            soon = Math.min(soon, t + (into < up ? up - into : round - into) + 2e-9);
          }
          return soon;
        },
        ...(coded ? { tell: (states: Uint8Array) => told.set(states), draw: (more: number) => { radio = more; } } : {}),
        heat: () => 0,
        limits: (view, i) => [
          ...supply(view, feed, gnd, spec.feedMax),
          ...used(view, i),
          amps(pins.reduce((sum, [, k]) => sum + Math.abs(i[k]), 0), spec.all, "pins"), ...(usb() || by !== "three" ? [amps(i[three], spec.out33, "three", three)] : []),
          // Through its own regulator the 5 V pin gives what that can turn into heat, which is less the more comes in on VIN. That counts once it has warmed up.
          ...(fiveOut() ? (lost(view) > 0 && regulator!.watts / lost(view) - spec.own < 0.5
            ? [amps(i[five], FIVE_MOST, "five", five), { ...amps(i[five], Math.max(0.01, regulator!.watts / lost(view) - spec.own), "five", five), say: "fiveHot", warms: REGULATOR_WARMS }]
            : [amps(i[five], 0.5, "five", five)]) : []), ...(usb() && kind === "esp32" ? [amps(i[feed], 0.5, "five", feed)] : []),
          ...(lost(view) > 0 ? [{ id: "regulator", now: lost(view) * Math.abs(i[feed]), max: regulator!.watts, warms: REGULATOR_WARMS }] : []),
        ],
        read: (view) => ({ on: (coded ? view.v(rail) - view.v(gnd) > 2.6 : cable() || by) ? 1 : 0, ...(kind === "esp32" ? { vin: view.v(feed) - view.v(gnd) } : {}) }),
      };
    },
  };
}
const BOARD: PartDef[] = [
  { ...board("pico"), sheet: { label: "Raspberry Pi Pico", url: "https://datasheets.raspberrypi.com/pico/pico-datasheet.pdf" } },
  { ...board("esp32"), sheet: { label: "ESP32", url: "https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf" } },
  { ...board("uno"), sheet: { label: "Arduino Uno R3", url: "https://docs.arduino.cc/hardware/uno-rev3/" } },
];

export const CATALOG: PartDef[] = [...POWER, ...BASIC, ...LIGHT, ...SWITCHES, ...MOVE, ...DRIVE, ...CHIPS, ...SENSE, ...PLAIN_MODULES, ...MODULES, ...LEVELS, ...BOARD, ...AIR];
const byKind = new Map(CATALOG.map((def) => [def.kind, def]));

export function partDef(kind: string, own: readonly OwnPart[] = []): PartDef | undefined {
  if (kind.startsWith("own:")) {
    const found = own.find((item) => item.id === kind.slice(4));
    return found && ownDef(found);
  }
  return byKind.get(kind);
}
