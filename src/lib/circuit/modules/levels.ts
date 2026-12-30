import type { PartDef, PinDef, Role } from "../catalog";
import type { Limit, Running, View } from "../engine";
import { signals, stampFet, supply } from "../models";

/** Sits between a board and modules that work at different volts, with one pair of pins for each signal: a1 and b1, a2 and b2, and so on. */
export interface Shift {
  /** The pin at the other end of the same signal. */
  other: (pin: number) => number | null;
  /** Volts on this side when the signal is high. */
  high: (pin: number) => number;
  /** Both sides have power, the right way round. */
  works: () => boolean;
  /** Only low is passed on; resistors on both sides do the high, which takes time. This kind can carry the two-wire bus. */
  soft: boolean;
  /** Ohms that hold a signal high while nobody does anything with it. */
  holds: number;
  /** Seconds that a signal going high comes out later at this pin. */
  late: (pin: number) => number;
}
export type Shifter = Running & { shift: Shift };
export const isShifter = (run: Running): run is Shifter => "shift" in run;

const pin = (id: string, role: Role, mark: string, spare?: boolean): PinDef => ({ id, role, mark, ...(spare ? { spare } : {}) });
/** Farads on each side: the transistor, the pins and a hand's length of wire. */
const HANGS = 5e-11;
/** The BSS138 of the usual board with four of them. */
const BSS138 = { threshold: 1.3, rd: 1.2, k: 0.4, back: 50 };

/** Pins: LV, HV, GND, then all of one side and all of the other. */
function shifter(count: number, soft: boolean): Running {
  let [low, high] = [0, 0];
  const up = Array<boolean>(count).fill(false);
  const [a, b] = [(k: number) => 3 + k, (k: number) => 3 + count + k];
  const works = () => (soft ? low > 1.6 && high >= low - 0.3 : low > 1.1 && high > 1.6 && low <= Math.min(3.7, high + 0.1));
  /** The two sides follow whoever pushes harder than the 4 kΩ they hold on with. */
  const turns = (view: View, k: number) => { const [x, y] = [view.v(a(k)) - view.v(2), view.v(b(k)) - view.v(2)]; const [p, q] = [view.joined(a(k)), view.joined(b(k))]; return up[k] ? (p && x < 0.35 * low) || (q && y < 0.35 * high) : (p && x > 0.65 * low) || (q && y > 0.65 * high); };
  const shift: Shift = {
    soft, works, holds: 10000,
    other: (at) => (at < 3 ? null : at < 3 + count ? at + count : at - count),
    high: (at) => (at < 3 + count ? low : high),
    late: (at) => {
      if (!soft) return 0;
      // The transistor lifts it to its threshold below LV, the resistor of 10 kΩ does the rest, up to 0.7 of the supply.
      const [full, start] = [at < 3 + count ? low : high, Math.max(0, low - BSS138.threshold)];
      return start >= 0.7 * full ? 0 : 10000 * HANGS * Math.log((full - start) / (0.3 * full));
    },
  };
  return Object.assign({
    stamp: (s, view) => {
      for (let k = 0; k < count; k += 1) {
        if (soft) { s.g(a(k), 0, 1e-4); s.g(b(k), 1, 1e-4); stampFet(s, view, b(k), 0, a(k), BSS138, 1); } else if (works()) { s.g(a(k), up[k] ? 0 : 2, 1 / 4000); s.g(b(k), up[k] ? 1 : 2, 1 / 4000); } else { s.g(a(k), 2, 1e-7); s.g(b(k), 2, 1e-7); }
      }
      s.g(0, 2, 1e-6); s.g(1, 2, 1e-6);
    },
    flips: (view) => !soft && works() && up.some((_, k) => turns(view, k)),
    settle: (view) => {
      [low, high] = [view.v(0) - view.v(2), view.v(1) - view.v(2)];
      if (!soft && works()) for (let k = 0; k < count; k += 1) if (turns(view, k)) up[k] = !up[k];
    },
    limits: (view): Limit[] => [...supply(view, 1, 2, soft ? 20 : 6.5), ...supply(view, 0, 2, soft ? 20 : 4.6), ...signals(view, Array.from({ length: count }, (_, k) => a(k)), 2, soft ? 20 : low + 0.5), ...signals(view, Array.from({ length: count }, (_, k) => b(k)), 2, soft ? 20 : high + 0.5)],
    read: () => ({ on: works() ? 1 : 0, supply: high }),
  } satisfies Running, { shift });
}
const pins = (count: number) => () => [pin("lv", "plus", "LV"), pin("hv", "plus", "HV"), pin("gnd", "minus", "GND"), ...["a", "b"].flatMap((side) => Array.from({ length: count }, (_, k) => pin(`${side}${k + 1}`, "end", `${side.toUpperCase()}${k + 1}`, true)))];

export const LEVELS: PartDef[] = [
  { kind: "levels", group: "chip", look: "chip", pins: pins(4), inside: ["Si", "P", "B"], values: [], options: [], run: () => shifter(4, true), sheet: { label: "BSS138", url: "https://www.sparkfun.com/products/12009" } },
  { kind: "levelsFast", group: "chip", look: "chip", pins: pins(8), inside: ["Si", "P", "B"], values: [], options: [], run: () => shifter(8, false), sheet: { label: "TXB0108", url: "https://www.ti.com/lit/ds/symlink/txb0108.pdf" } },
];
