import type { BenchIngredient, Experiment } from "../bench/types";

export type Unit = "mm" | "in";
export type Making = "printed" | "cut" | "moulded";
export type Axis = "x" | "y" | "z";
export type Vec = [number, number, number];

export type QuickKind =
  | "tube" | "tank" | "nozzle" | "cap" | "bar" | "plate" | "box" | "lid" | "bracket" | "ring" | "hole"
  | "ball" | "cone" | "polygon" | "donut" | "drawn" | "text" | "thread" | "gear" | "spring" | "screwhole";
/** "part" joins or cuts away another part of the same design. */
export type StepKind = QuickKind | "part";

/** A corner of a drawn outline, in mm. r rounds it. */
export interface OutlinePoint { x: number; y: number; r: number }

/** The same shape again: in rows, round in a circle, or mirrored. Sizes are typed text, as everywhere. */
export interface Copies {
  way: "row" | "circle" | "mirror";
  /** The direction of the row, the line it goes round, or the direction the mirror faces. */
  along: Axis;
  count: string;
  gap: string;
  /** More rows beside the first. */
  beside: Axis;
  rows: string;
  rowGap: string;
  /** How far round the circle, in degrees. */
  angle: string;
}

/** Sizes are kept as typed text, in the design's unit, so "wall * 2" survives saving. */
export interface Step {
  id: string;
  kind: StepKind;
  op: "add" | "cut";
  sizes: Record<string, string>;
  options: Record<string, string>;
  at: [string, string, string];
  turn: [string, string, string];
  hidden: boolean;
  /** What it says, for "text". */
  text?: string;
  /** For "drawn". */
  outline?: OutlinePoint[];
  copies?: Copies;
}

/** A closure sits on the end of another part and moves with it. */
export interface Seat {
  on: string;
  end: "top" | "bottom";
}

export interface Part {
  id: string;
  name: string;
  material: string;
  making: Making;
  /** The direction that pointed up when it was printed. */
  up: Axis;
  grain: Axis;
  hollowInfill: boolean;
  /** How much of its inside is filled, in percent, and how thick its walls are in mm, when it is printed hollow. */
  infill?: number;
  walls?: number;
  seat: Seat | null;
  at: [string, string, string];
  turn: [string, string, string];
  steps: Step[];
  hidden: boolean;
  /** Painted, or plastic of this colour. Without it, the colour of the bare material. */
  colour?: string;
}

export type JoinKind = "one-piece" | "glued" | "screwed" | "push-fit" | "loose";

export interface Join {
  id: string;
  a: string;
  b: string;
  kind: JoinKind;
  glue: string;
}

export interface NamedSize {
  name: string;
  value: string;
}

export interface SavedMix {
  id: string;
  name: string;
  use: "fluid" | "material";
  experiment: Experiment;
  custom: BenchIngredient[];
  /** Ingredients this device did not know when the mix was opened. */
  dropped?: string[];
}

/** One test strip: its sizes in mm, the weight in kg that broke it, that broke one printed standing up, and how far a smaller weight bent it. */
export interface Tried { span?: number; wide?: number; thick?: number; broke?: number; up?: number; sagKg?: number; sag?: number }

/** A side of the part as it stands in the design. */
export type Side = "bottom" | "top" | "left" | "right" | "front" | "back";
export const SIDES: Side[] = ["bottom", "top", "left", "right", "front", "back"];
export interface TestSettings {
  pressure: { part: string; bar: number; margin: number; staysOn: boolean };
  /** whole: the jet has to arrive in one piece, not as drops. */
  spray: { mode: "now" | "best" | "wanted"; fluid: string; whole: boolean; distanceM: number; strandMm: number };
  load: {
    part: string; kg: number; where: "tip" | "spread" | Side | "holes" | "picked"; held: "one" | "both" | Side | "holes" | "picked"; staysOn: boolean; margin: number; droop: number;
    /** Which way it is pushed: with the side it goes towards, straight into or out of the face, or twisted. Left out: down, as a weight. */
    way?: Side | "in" | "out" | "twist";
    /** How hard it is twisted, N·m. */
    turn?: number;
    /** Spots tapped on the part, in its own mm. Each stands for the whole face it is on. */
    heldAt?: Vec[];
    whereAt?: Vec[];
  };
}

export interface Design {
  v: 1;
  id: string;
  name: string;
  unit: Unit;
  names: NamedSize[];
  parts: Part[];
  joins: Join[];
  mixes: SavedMix[];
  tests: TestSettings;
  /** Strips that were really broken, by material and how it was made. */
  tried?: Record<string, Tried>;
}

/** Text to show later in the reader's language. A value can itself be a message. */
export interface Msg {
  key: string;
  vars?: Record<string, string | number | Msg | Length>;
}

/** A length in mm, shown in whichever unit the design uses. */
export interface Length {
  mm: number;
}

export const msg = (key: string, vars?: Msg["vars"]): Msg => (vars ? { key, vars } : { key });

export type Blame = "design" | "limit" | "fault";

export interface Finding {
  id: string;
  level: "ok" | "warn" | "fail" | "unknown";
  text: Msg;
  /** How much of the allowed value is used: above 1 fails. */
  used?: number;
  part?: string;
  /** Weakest place, in the coordinates of the whole design (mm). */
  place?: Vec;
  /** A single size that would settle it. `also`: more sizes of the same step that have to change with it. */
  lever?: { step: string; key: string; mm: number; also?: { key: string; mm: number }[] };
  /** Another way up for printing that would settle it, as the finished shape says. */
  turn?: Axis;
}

export type TestId = "load" | "fit" | "make" | "pressure" | "spray";
export const TEST_IDS: TestId[] = ["load", "fit", "make", "pressure", "spray"];

export interface TestReport {
  verdict: "pass" | "fail" | "unknown";
  blame?: Blame;
  headline: Msg;
  findings: Finding[];
  notes: Msg[];
  numbers: { label: Msg; value: Msg }[];
  /** Strong enough: only the liquid keeps it from passing. */
  strong?: boolean;
}

export const AXES: Axis[] = ["x", "y", "z"];
