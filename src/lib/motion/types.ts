import type { BoughtDesign } from "./bought";
import type { Breathing, Fuel } from "./engine";
import type { Fit } from "./fitted";
import type { Real } from "./measures";
import type { PullDesign, SwingDesign } from "./pull";
import type { RoundDesign } from "./round";
import type { StepDesign } from "./step";

/** A flat motor: coils that lie flat and stand still, magnets that turn above them, or on both sides. Sizes in millimetres. */
export interface MotorDesign {
  coils: "wire" | "board";
  /** Across the ring of coils, and across the hole in its middle. */
  out: number;
  hole: number;
  count: number;
  poles: number;
  magnet: "arc" | "disc" | "block";
  magnetOut: number;
  magnetHole: number;
  /** Share of each pole that is magnet. */
  cover: number;
  grade: Grade;
  thick: number;
  sides: 1 | 2;
  steel: boolean;
  /** Air between coils and magnets, on each side. */
  gap: number;
  /** Wire: turns in each coil, how thick its copper is, how many thin strands that copper is split into, and how tall the coil is. */
  turns: number;
  wire: number;
  strands: number;
  tall: number;
  /** Board: copper layers, track and space between tracks, copper in thousandths of a millimetre, and board thickness. */
  layers: number;
  track: number;
  space: number;
  copper: number;
  board: number;
  volts: number;
  /** What the driver lets through at the top of the wave, in amps. 0 is no limit. */
  limit: number;
  cooling: "still" | "open" | "fan" | "metal";
  /** Set by what was measured on a real one. */
  fit?: Fit;
}
export type Grade = "N35" | "N42" | "N42SH" | "N52" | "SmCo" | "ferrite";

/** Sizes in millimetres, boost in bar above the air outside. */
export interface EngineDesign {
  bore: number;
  stroke: number;
  cylinders: number;
  squeeze: number;
  strokes: 2 | 4;
  fuel: Fuel;
  valves: 2 | 4;
  breathing: Breathing;
  bestAt: number;
  variable: boolean;
  boost: number;
  wall: number;
  block: "iron" | "aluminium" | "steel";
  rod: number;
  rodOf: "steel" | "aluminium";
  cooling: "air" | "water";
  /** Litres. */
  tank: number;
  fit?: Fit;
}

export interface Job {
  kind: "spin" | "lift" | "drive" | "push" | "turn" | "hold";
  torque: number;
  rpm: number;
  liftKg: number;
  drum: number;
  /** Metres a second. */
  liftSpeed: number;
  driveKg: number;
  wheel: number;
  kmh: number;
  slope: number;
  /** Square metres that push the air away. */
  front: number;
  /** Turns of the motor for each turn of what it drives. */
  gear: number;
  minutes: number;
  /** Push or pull: newtons against it, how far (mm), the weight that has to speed up (kg), and how far a screw moves it each turn (mm). */
  force: number;
  travel: number;
  moveKg: number;
  screw: number;
  /** Turn part of the way and back: degrees, the weight, how far its middle is from the shaft (mm), whether it is lifted against gravity, and rubbing (N·m). */
  angle: number;
  armKg: number;
  arm: number;
  upright: boolean;
  rub: number;
  /** Both of those: seconds for one way, how often each minute, and seconds it stays there. */
  within: number;
  often: number;
  keep: number;
  /** Hold still: paint, dirt or air between the two, mm. */
  apart: number;
}
export type JobKind = Job["kind"];
export const KINDS = ["round", "motor", "step", "pull", "swing", "engine", "bought"] as const;
export type Kind = (typeof KINDS)[number];
/** What to make it with, as asked on the first screen: a kind, or one way of making that kind. */
export type With = Kind | "brushed" | "voice" | "hold";
export interface Design {
  id: string;
  name: string;
  kind: Kind;
  motor: MotorDesign;
  round: RoundDesign;
  step: StepDesign;
  pull: PullDesign;
  swing: SwingDesign;
  bought: BoughtDesign;
  engine: EngineDesign;
  job: Job;
  /** What was measured on a real one of this. */
  real?: Real;
}

export type Test = "job" | "jam" | "most";
export const TESTS: readonly Test[] = ["job", "jam", "most"];
export interface Amount { n: number; u: string }
export interface Msg { key: string; vars?: Record<string, string | number | Amount | Msg> }
export interface Finding {
  id: string;
  level: "ok" | "warn" | "fail";
  text: Msg;
  /** Share of what it can take that is used. Over 1 is too much. */
  used?: number;
}
export interface CurvePoint { rpm: number; torque: number; watts: number; /** What it can go on giving for hours without getting too hot. Motors only. */ hold?: number }
export interface Report {
  verdict: "pass" | "warn" | "fail" | "unknown";
  headline: Msg;
  numbers: { label: Msg; value: Msg; /** Least and most a real one may show, where that is not certain. */ range?: [number, number] }[];
  findings: Finding[];
  notes: Msg[];
  /** The most it gives at each speed, for a short while. Empty when that is not known. */
  curve: CurvePoint[];
  /** Between what that force really is at each speed, where it is not simply `off` either way. */
  band?: { rpm: number; low: number; high: number }[];
  /** What the curve runs along when that is not speed: `rpm` then holds the way still to go. */
  along?: "mm" | "°";
  unit?: "N" | "N·m";
  need: { rpm: number; torque: number } | null;
  /** How far off force can be, as a share. */
  off: number;
}
export interface Change { id: string; text: Msg; /** Several changes put together. */ many?: true; design: Design; /** Share used by the worst thing, before and after. */ before: number; after: number; passes: boolean; /** Near enough that the app cannot tell. */ close?: boolean }
