import type { Limit, Readings, Running, Stamps, View } from "../engine";
import { Awake, Inputs, signals, sink, source, supply } from "../models";

/**
 * What modules with a chip of their own have in common: they listen to levels on some pins, and make levels on others at
 * moments they know beforehand. One description serves two ways of running it:
 *  - through the circuit, volt by volt, wherever other parts share the wire;
 *  - straight from board to module, edge by edge at the exact moment, where nothing else is on the wire. Fast signals would
 *    otherwise take the circuit thousands of steps for a picture.
 */
export interface Device {
  /** Its power came on, or went. */
  power?: (on: boolean, t: number) => void;
  /** One of the pins it listens to went high or low. */
  edge?: (pin: string, high: boolean, t: number) => void;
  /** Volts on a pin that it measures. */
  sense?: (pin: string, volts: number, t: number) => void;
  /** What it does with a pin at this moment: pushes it low (0) or high (1), or leaves it alone (null). */
  drives?: (pin: string, t: number) => 0 | 1 | null;
  /** When it next does something else with a pin. */
  next?: (t: number) => number;
  i2c?: { sda: string; scl: string; talk: I2cTalk };
  spi?: { sck: string; mosi?: string; miso?: string; talk: SpiTalk };
  /** Amps it takes from its supply. */
  amps?: (t: number) => number;
  read?: (t: number) => Readings;
  /** What it shows, for the page to draw. */
  show?: () => Shown | undefined;
  change?: () => void;
}
/** Text lines, dots of a picture (one byte each for red, green, blue, or one byte for a screen of one colour), or coloured lights. */
export type Shown =
  | { is: "text"; rows: string[]; lit: boolean; /** Signs the program drew itself: eight rows of five dots each, for the letters from \uE000 on. */ glyphs: Uint8Array }
  | { is: "dots"; w: number; h: number; data: Uint8Array; lit: boolean }
  | { is: "files"; list: { name: string; size: number; text: string }[] }
  | { is: "colours"; w: number; h: number; data: Uint8Array; lit: boolean };

/** The two-wire bus (I2C), a byte at a time. */
export interface I2cTalk {
  answers: (address: number) => boolean;
  start: (address: number, reading: boolean, t: number) => boolean;
  write: (byte: number, t: number) => boolean;
  read: (t: number) => number;
  stop: (t: number) => void;
}
/** The four-wire bus (SPI). Returns the byte that comes back, or null when it is not being spoken to. */
export interface SpiTalk { byte: (value: number, t: number) => number | null }

export interface DeviceSpec {
  /** Ids of its pins in order. */
  pins: string[];
  plus: string;
  minus: string;
  /** Volts it needs to work, and the most it survives. */
  least: number;
  most: number;
  /** High level of its outputs: that of its supply, or lower where it has a regulator of its own. */
  logic?: number;
  /** The most an input survives, and the least that surely counts as high. Without them: the supply, and 0.7 of it. */
  stand?: number;
  /** Volts above its own supply that an input survives, where `stand` gives no fixed number. 0.6 when nothing is said. */
  over?: number;
  sure?: (volts: number) => number;
  /** Resistors on the module that hold a line high. */
  pulls?: Record<string, number>;
  /** Ohms of its outputs, 40 when nothing is said. */
  ohms?: number;
  /** Its outputs change slowly enough for the circuit to follow, even where it need not. */
  slow?: boolean;
  outs?: string[];
  ins: string[];
  /** Pins it measures the volts of. */
  senses?: string[];
  /** What else hangs on its pins, by their place in the list, such as the light behind a screen. */
  extra?: (s: Stamps, view: View, at: (pin: string) => number) => void;
  limits?: (view: View, amps: ArrayLike<number>, at: (pin: string) => number) => Limit[];
  make: () => Device;
}

/** Changes of a line at moments known beforehand. */
export class Line {
  private list: [t: number, value: 0 | 1 | null][] = [];
  constructor(private rest: 0 | 1 | null) {}
  set(t: number, value: 0 | 1 | null) { this.list.push([t, value]); }
  clear(value = this.rest) { this.list = []; this.rest = value; }
  at(t: number): 0 | 1 | null {
    let now = this.rest;
    for (const [when, value] of this.list) { if (when > t + 1e-12) break; now = value; }
    return now;
  }
  next(t: number): number {
    // Board and circuit are never far apart, so what is long past is of no more use.
    while (this.list.length > 1 && this.list[1][0] < t - 0.02) this.rest = this.list.shift()![1];
    for (const [when] of this.list) if (when > t + 1e-12) return when;
    return Infinity;
  }
  /** The moment its last change so far is made. */
  get last(): number { return this.list.length ? this.list[this.list.length - 1][0] : -1; }
  /** Sends bytes as a serial port does: a low start bit, eight bits from the lowest up, a high stop bit. */
  send(from: number, bytes: ArrayLike<number>, baud: number) {
    let t = Math.max(from, this.last + 1 / baud);
    for (let k = 0; k < bytes.length; k += 1) {
      this.set(t, 0);
      for (let bit = 0; bit < 8; bit += 1) this.set(t + (bit + 1) / baud, ((bytes[k] >> bit) & 1) as 0 | 1);
      this.set(t + 9 / baud, 1);
      t += 10 / baud;
    }
    return t;
  }
}

/** Reads bytes out of the edges of a serial line. */
export class SerialEar {
  private high = true;
  private from = -1;
  private bits = 0;
  private count = 0;
  private since = 0;
  constructor(private readonly baud: () => number, private readonly heard: (byte: number, t: number) => void) {}
  edge(high: boolean, t: number) {
    this.upTo(t);
    if (this.from < 0 && this.high && !high) { this.from = t; this.bits = 0; this.count = 0; }
    this.high = high;
    this.since = t;
  }
  /** When the byte that is coming in will be complete. */
  get due() { return this.from < 0 ? Infinity : this.from + 9.5 / this.baud(); }
  /** Time went by without a change. */
  upTo(t: number) {
    const bit = 1 / this.baud();
    while (this.from >= 0 && this.from + (this.count + 1.5) * bit <= t) {
      if (this.count < 8) { this.bits |= (this.high ? 1 : 0) << this.count; this.count += 1; } else { this.from = -1; if (this.high) this.heard(this.bits, t); }
    }
  }
}

export interface Module extends Running {
  device: Device;
  spec: DeviceSpec;
  awake: () => boolean;
  /** Volts of its supply when last looked at. */
  volts: () => number;
  /** This pin is followed edge by edge, so the circuit need not find its edges. */
  handled: Set<string>;
  /** How often its power has come on. Each time it has forgotten what its pins were told. */
  starts: () => number;
}

/** The diode at an input: how far below the limit it starts to carry, the ohms it then has, and how round the bend is, in volts. */
const [CLAMP_BELOW, CLAMP_OHMS, CLAMP_KNEE] = [0.2, 1000, 0.02];

/** The most a module takes while its supply is too low for it to work, in amps. */
const UNDERFED = 0.001;

export function runDevice(spec: DeviceSpec): Module {
  const at = (id: string) => spec.pins.indexOf(id);
  const [plus, minus] = [at(spec.plus), at(spec.minus)];
  const device = spec.make();
  const awake = new Awake(plus, minus, () => spec.least);
  let volts = 0;
  let now = 0;
  let starts = 0;
  // Power that goes and is back within half a second was not switched off: its supply gave way, and came back once this took nothing any more.
  let [cuts, gone] = [0, -1];
  const high = (view: View) => Math.max(0.5, 0.52 * Math.min(view.v(plus) - view.v(minus), spec.logic ?? Infinity));
  const listens = spec.ins;
  const inputs = new Inputs(listens.map(at), minus, high, (view) => high(view) * 0.8);
  const outs = spec.outs ?? [];
  // Inputs made to stand 5 V or more on a lower supply have no such diode.
  const clamped = spec.stand === undefined || spec.stand < 5;
  const idle = outs.filter((pin) => !listens.includes(pin) && !spec.pulls?.[pin]).map(at);
  const handled = new Set<string>();
  const loose = Object.keys(spec.pulls ?? {});
  const logic = (view: View) => Math.min(spec.logic ?? Infinity, view.v(plus) - view.v(minus));
  const drive = (s: Stamps, view: View, pin: string, k: number) => {
    const now = awake.on ? device.drives?.(pin, view.t - view.dt + 1e-9) ?? null : null;
    const ohms = spec.ohms ?? 40;
    if (now === 0) s.g(k, minus, 1 / ohms);
    else if (now === 1) { if (spec.logic) source(s, view, minus, k, logic(view), ohms); else s.g(k, plus, 1 / ohms); }
  };
  return {
    device, spec, awake: () => awake.on, volts: () => volts, handled, starts: () => starts,
    stamp: (s, view) => {
      // Fed too little to work, a chip still takes some current: here a quarter of what it takes when it works, and a milliamp at most (from memory, no one sheet).
      // Less than when it works, so that a supply too weak for it comes back up once it has cut out, as a real one does.
      sink(s, view, plus, minus, awake.on ? device.amps?.(now) ?? 0.001 : Math.min(UNDERFED, 0.25 * (device.amps?.(now) ?? 0.001)));
      for (const pin of loose) { const k = at(pin); if (spec.logic) source(s, view, minus, k, Math.max(0, logic(view)), spec.pulls![pin]); else s.g(k, plus, 1 / spec.pulls![pin]); }
      for (const pin of outs) drive(s, view, pin, at(pin));
      for (const k of inputs.pins) s.g(k, minus, 2e-7);
      // Where an input does not stand more than its chip's supply, a diode inside it starts to carry a little below that limit. A weak pull, as from a
      // resistor inside a board, is held there and does no harm: 0.2 mA or less. What pushes harder gets past the limit, and that is what the limit is for.
      if (clamped) {
        const from = (spec.stand ?? Math.max(0, view.v(plus) - view.v(minus)) + (spec.over ?? 0.6)) - CLAMP_BELOW;
        for (const k of inputs.pins) {
          const v = view.v(k) - view.v(minus);
          // Left out only where it carries nothing that counts: at 0.7 V below, a millionth of a millionth of what the input leaks.
          // Left out sooner, the net of a pin that floats near that edge has two answers and the equations never settle on one.
          if (v < from - 0.7) continue;
          const x = Math.min(40, (v - from) / CLAMP_KNEE);
          s.curve(k, minus, v, (CLAMP_KNEE / CLAMP_OHMS) * Math.log1p(Math.exp(x)), 1 / CLAMP_OHMS / (1 + Math.exp(-x)));
        }
      }
      // An output that is let go still leaks a little, as an input does. So a wire that nobody holds stays near minus, and is not taken for a signal of some volts.
      for (const k of idle) s.g(k, minus, 2e-7);
      spec.extra?.(s, view, at);
    },
    flips: (view) => awake.on && listens.some((pin, i) => !handled.has(pin) && one(view, i) !== inputs.on[i]),
    settle: (view) => {
      now = view.t;
      volts = view.v(plus) - view.v(minus);
      const was = awake.on;
      awake.settle(view);
      if (awake.on !== was) {
        if (awake.on) { starts += 1; if (gone >= 0 && view.t - gone < 0.5) cuts += 1; } else gone = view.t;
        device.power?.(awake.on, view.t);
        if (!awake.on) inputs.on.fill(false);
      }
      if (!awake.on) return;
      for (const pin of spec.senses ?? []) device.sense?.(pin, view.v(at(pin)) - view.v(minus), view.t);
      listens.forEach((pin, i) => {
        if (handled.has(pin)) return;
        const level = one(view, i);
        if (level === inputs.on[i]) return;
        inputs.on[i] = level;
        // What it does itself with a wire it also listens to is no news.
        if (outs.includes(pin) && (device.drives?.(pin, view.t - view.dt + 1e-9) ?? null) !== null) return;
        device.edge?.(pin, level, view.t);
      });
    },
    next: (t) => (awake.on && device.next && (spec.slow || !outs.every((pin) => handled.has(pin))) ? device.next(t) : Infinity),
    heat: (view) => Math.max(0, (view.v(plus) - view.v(minus)) * (awake.on ? device.amps?.(now) ?? 0.001 : 0)),
    limits: (view, i): Limit[] => [...supply(view, plus, minus, spec.most), ...signals(view, [...new Set([...listens, ...outs])].map(at), minus, spec.stand ?? Math.max(0, view.v(plus) - view.v(minus)) + (spec.over ?? 0.6)), ...(spec.limits?.(view, i, at) ?? [])],
    read: () => ({ on: awake.on ? 1 : 0, supply: volts, ...(cuts ? { cuts, needs: spec.least } : {}), ...(awake.on ? device.read?.(now) : {}) }),
    show: () => device.show?.(),
    change: device.change,
  };
  function one(view: View, i: number) {
    const v = view.v(inputs.pins[i]) - view.v(minus);
    return v > high(view) * (inputs.on[i] ? 0.8 : 1);
  }
}

/** A chip that is spoken to through numbered places, as most sensors are: first the number of the place, then what goes there. */
export function registers(address: () => number, on: { get: (place: number, t: number) => number; set?: (place: number, value: number, t: number) => void; begin?: (t: number) => void; /** The place it moves on to after one byte. */ after?: (place: number) => number }): I2cTalk {
  let place = 0;
  let first = true;
  const after = on.after ?? ((at: number) => (at + 1) & 0xff);
  return {
    answers: (to) => to === address(),
    start: (_, reading, t) => { first = !reading; if (reading) on.begin?.(t); return true; },
    write: (byte, t) => {
      if (first) { place = byte; first = false; } else { on.set?.(place, byte, t); place = after(place); }
      return true;
    },
    read: (t) => { const value = on.get(place, t) & 0xff; place = after(place); return value; },
    stop: () => {},
  };
}
