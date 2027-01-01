import { OWN } from "../circuit/own";
import type { Circuit, CircuitPart } from "../circuit/types";
import { moverOf } from "./movers";

/**
 * What bought parts weigh and how big they are. These are typical figures for the common part of each kind, not the one a person has:
 * an Arduino Uno R3, a Raspberry Pi Pico, a 30-pin ESP32 dev board, alkaline AA cells in a holder, a CR2032, an alkaline 9 V block, an 18650 cell.
 */
export interface Outline {
  /** A block, or something round: a cell on its side, a coin lying flat. */
  shape: "block" | "round";
  /** Block: length, width, height. Round: how long it is, and how far across, twice. */
  size: [number, number, number];
}
export interface Typical { grams: number; outline?: Outline }

const block = (length: number, width: number, height: number): Outline => ({ shape: "block", size: [length, width, height] });
const round = (long: number, across: number): Outline => ({ shape: "round", size: [long, across, across] });

export const BREADBOARD_HALF: Typical = { grams: 40, outline: block(82, 55, 10) };
const AA = { grams: 23, long: 50.5, across: 14.5 };
const CELL_18650 = { grams: 47, ah: 3.4, long: 65, across: 18.4 };
/** A round 18650 weighs about the same whether it holds 2 Ah or 3.4 Ah. Below that it is a flat pouch cell, at about 23 g for each ampere-hour. */
const POUCH = { gramsPerAh: 23, from: 2, least: 3 };
/** One lithium cell that holds this much, in grams. */
export const lithiumCellGrams = (ah: number): number => (ah >= POUCH.from ? CELL_18650.grams : Math.max(POUCH.least, ah * POUCH.gramsPerAh));

/** Grams of the kinds that are not listed one by one: by what they look like. */
const BY_GROUP: Record<string, number> = { basic: 0.5, light: 0.3, switch: 2, move: 10, drive: 4, chip: 1, sense: 3, module: 8 };
const GRAMS: Record<string, number> = {
  motor: 17, gearmotor: 30, servo: 9, solenoid: 12, stepper: 33, buzzer: 2,
  relay: 10, relayBoard: 14, keypad: 8, stick: 12, button: 0.3, switch: 0.5,
  reg5: 2, reg33: 2, nmos: 2, pmos: 2, boost: 5, buck: 12, driver1: 3, driver2: 26, driverLimit: 3, driver3: 5, driverLow: 2, bridge: 66, stepDriver: 2, stepBig: 280, esc: 28, servos16: 9,
  lcd: 35, lcdWires: 38, tft: 12, matrix: 12, strip: 10, gps: 12, sonar: 9, scale: 6, pir: 6,
};
/** These feed a circuit from outside, or are not part of what is built at all, so they are not carried and take no room. */
const OUTSIDE = ["usb", "bench", "router", "phone"];

/** What one part of a circuit weighs and how big it is. "outside": it is not carried. Null: nothing is known about it. */
export function typicalOf(circuit: Circuit, part: CircuitPart, group?: string): Typical | "outside" | null {
  if (OUTSIDE.includes(part.kind)) return "outside";
  if (part.kind.startsWith(OWN)) {
    const grams = moverOf(circuit, part)?.grams;
    return grams ? { grams } : null;
  }
  switch (part.kind) {
    case "uno": return { grams: 25, outline: block(68.6, 53.4, 15) };
    case "pico": return { grams: 3, outline: block(51, 21, 4) };
    case "esp32": return { grams: 10, outline: block(55, 28, 13) };
    case "nine": return { grams: 45, outline: block(48.5, 26.5, 17.5) };
    case "coin": return { grams: 3, outline: { shape: "round", size: [3.2, 20, 20] } };
    case "aa": {
      const cells = Math.max(1, Math.round(Number(part.options.cells) || 1));
      // Side by side in a holder: a few grams and a little room more than the bare cells.
      return cells === 1 ? { grams: AA.grams + 4, outline: round(AA.long, AA.across) } : { grams: cells * AA.grams + 4 + 2 * cells, outline: block(AA.long + 7, cells * (AA.across + 1.3), AA.across + 1.5) };
    }
    case "lithium": {
      // Cells in a row for the volts, and as many rows as its ampere-hours ask for. Each row shares the ampere-hours.
      const ah = part.values.ah || CELL_18650.ah;
      const rows = Math.max(1, Math.ceil(ah / CELL_18650.ah - 1e-9));
      const cells = Math.max(1, Math.round(Number(part.options.cells) || 1)) * rows;
      const each = lithiumCellGrams(ah / rows);
      return cells === 1 ? { grams: each, outline: round(CELL_18650.long, CELL_18650.across) } : { grams: cells * each, outline: block(CELL_18650.long, cells * CELL_18650.across, CELL_18650.across) };
    }
  }
  const grams = GRAMS[part.kind] ?? (group ? BY_GROUP[group] : undefined);
  return grams === undefined ? null : { grams };
}

/** The room one outline takes when it is packed among others, in mm³: its box, since nothing fills the corners round a cell. */
export const boxOf = (outline: Outline): number => outline.size[0] * outline.size[1] * outline.size[2];
