import type { CoilSpec } from "../board/coil";
import type { Board } from "../board/types";

/** Text to show later in the reader's language. A value can itself be a message, an amount with a unit, or a part or pin of the design. */
export interface Msg {
  key: string;
  vars?: Record<string, string | number | Msg | Amount | Ref>;
}
export type Unit = "V" | "A" | "Ω" | "W" | "F" | "H" | "Hz" | "Ah" | "°C" | "s" | "h" | "rpm" | "°" | "%" | "lx" | "cm" | "mT" | "N·m" | "×" | "N" | "m" | "m/s" | "mm" | "g" | "g·cm²" | "N·m/A" | "N/A" | "hPa" | "°/s" | "kg" | "km/h" | "ppm" | "dB";
export interface Amount {
  n: number;
  u: Unit;
}
/** Shown by the name the part or pin has in this design. */
export interface Ref {
  part: string;
  pin?: string;
}
export const msg = (key: string, vars?: Msg["vars"]): Msg => (vars ? { key, vars } : { key });
export const amount = (n: number, u: Unit): Amount => ({ n, u });

export interface CircuitPart {
  id: string;
  /** A kind from the catalogue, or "own:" and the id of one of the design's own parts. */
  kind: string;
  name: string;
  values: Record<string, number>;
  options: Record<string, string>;
  at: [number, number];
  turn: 0 | 90 | 180 | 270;
  /** What a board that runs code is told to do. */
  code?: string;
  /** Code has been written for it that is not on the board yet. Only set for what a test is shown, and never kept. */
  written?: boolean;
  /** What a part is told in writing, such as the name of a network. */
  texts?: Record<string, string>;
  /** How a real one differs inside from what its sheet says. Only set while a test tries that, and never kept. */
  differs?: Record<string, number>;
  /** What a robot that carries it does to it, for a sensor of tilt and turning. Only set while the robot runs, and never kept. */
  moves?: readonly number[];
}

/** Joins two pins, each written "part.pin". */
export interface Wire {
  id: string;
  a: string;
  b: string;
}

export type OwnBehaviour = "none" | "switch" | "driver" | "regulator" | "amplifier" | "sensor"
  | "turns" | "three" | "steps" | "slides" | "flips" | "voice" | "swings" | "holds" | "servo" | "travels" | "warms";
/** A part typed in from its data sheet. */
export interface OwnPart {
  id: string;
  name: string;
  sheet: string;
  behaviour: OwnBehaviour;
  /** Name printed beside each pin. The behaviour decides what the first ones are for. */
  pins: string[];
  numbers: Record<string, number>;
  /** Coils that are drawn on a circuit board: enough to draw them again. */
  coil?: CoilSpec;
}

export interface TestSettings {
  burn: { jam: boolean };
  /** `usb`: leave the cable of each board as it is. Without it the test pulls the cable out, since it asks how long the batteries last. */
  battery: { hoursPerDay: number; usb?: boolean };
}

export interface Circuit {
  v: 1;
  id: string;
  name: string;
  parts: CircuitPart[];
  wires: Wire[];
  own: OwnPart[];
  tests: TestSettings;
  /** The boards it is built on. */
  boards?: Board[];
}

export type Blame = "design" | "limit" | "fault";
export interface Finding {
  id: string;
  level: "ok" | "warn" | "fail" | "unknown";
  text: Msg;
  /** How much of the allowed value is used: above 1 fails. */
  used?: number;
  part?: string;
  pin?: string;
  blame?: Blame;
  /** With a board that runs code: is it the code or the wiring? */
  where?: "code" | "wiring";
  /** A wire that would help at another pin of the same part. */
  move?: { from: string; to: string };
  /** Pins that the code uses and nothing is joined to. A loose signal wire most likely belongs at one of them. */
  goes?: string[];
  /** Two pins of its part whose wires changed places. */
  swaps?: [string, string];
  /** The finding this one follows from: put that right and this one goes with it. */
  cause?: string;
}
export type TestId = "work" | "vary" | "burn" | "battery";
export const TEST_IDS: TestId[] = ["work", "vary", "burn", "battery"];
export interface TestReport {
  verdict: "pass" | "fail" | "unknown";
  blame?: Blame;
  headline: Msg;
  findings: Finding[];
  notes: Msg[];
  numbers: { label: Msg; value: Msg }[];
}

export const pinOf = (ref: string): [part: string, pin: string] => {
  const dot = ref.indexOf(".");
  return [ref.slice(0, dot), ref.slice(dot + 1)];
};
