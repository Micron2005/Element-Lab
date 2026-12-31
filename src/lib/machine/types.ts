import type { SavedMix } from "../build/types";
import type { Msg, Report } from "../motion/types";

export type { Msg };
/** What gears, shafts, bars and tanks are made of. */
export type StockId = "pla" | "petg" | "nylonPrint" | "pom" | "nylon" | "brass" | "aluminium" | "steel" | "hard" | "stainless";
export type HoseId = "silicone" | "pvc" | "pu" | "nylon" | "copper" | "steel";
export type RopeId = "steel" | "dyneema" | "polyester" | "nylon";
export type BeltId = "gt2" | "gt3" | "htd5" | "htd8";
export type ChainId = "c25" | "c06b" | "c40" | "c50" | "c60";
export type BearingId = "none" | "plain" | "623" | "624" | "625" | "626" | "608" | "6000" | "6001" | "6002" | "6003" | "6004" | "6005" | "6006" | "6008" | "6010";
export type Grip = "good" | "wet" | "smooth" | "loose";

/** All sizes in millimetres. */
export interface Specs {
  gears: { z1: number; z2: number; module: number; width: number; of: StockId };
  worm: { starts: number; z2: number; module: number; dia: number; width: number; of: StockId; oiled: boolean };
  belt: { z1: number; z2: number; type: BeltId; width: number; centre: number };
  chain: { z1: number; z2: number; type: ChainId; centre: number };
  shaft: { dia: number; bore: number; long: number; out: number; of: StockId; bearing: BearingId };
  limiter: { slips: number };
  rack: { z1: number; module: number; width: number; of: StockId };
  screw: { dia: number; lead: number; balls: boolean; long: number; of: "steel" | "stainless"; nut: "brass" | "pom"; oiled: boolean };
  drum: { dia: number; rope: number; line: RopeId };
  wheel: { dia: number; kg: number; grip: Grip };
  crank: { arm: number; rod: number; wide: number; tall: number; of: StockId };
  arm: { long: number; wide: number; tall: number; of: StockId };
  lever: { near: number; far: number; wide: number; tall: number; of: StockId };
  tackle: { lines: number; balls: boolean; rope: number; line: RopeId };
}
export type LinkKind = keyof Specs;
export type Link = { [K in LinkKind]: { id: string; kind: K } & Specs[K] }[LinkKind];
export type LinkOf<K extends LinkKind> = { id: string; kind: K } & Specs[K];

/** [turns a minute, the most it gives in N·m, what it can go on giving for hours in N·m or null when that is not known] */
export type SourcePoint = [number, number, number | null];
export interface Source {
  kind: "motor" | "sheet" | "crank" | "push" | "spring" | "cylinder" | "weight";
  /** A motor from the Motors page, taken along as it was. */
  motor: { name: string; curve: SourcePoint[] } | null;
  /** A motor from its data sheet: N·m standing still, rpm with nothing on it, N·m for hours. */
  stall: number;
  free: number;
  hold: number;
  /** A handle turned by hand: how long (mm), how hard (N) and how fast (rpm). */
  handle: number;
  hand: number;
  turns: number;
  /** A straight push: newtons, metres a second and mm. */
  push: number;
  speed: number;
  travel: number;
  /** A coil spring: N for each mm, and how far it is squeezed or stretched when it starts and ends (mm). */
  rate: number;
  from: number;
  to: number;
  /** A cylinder with air or oil: across (mm), bar, litres a minute. */
  bore: number;
  bar: number;
  flow: number;
  /** A weight that sinks: kg. */
  kg: number;
}
export type SourceKind = Source["kind"];
export interface Work {
  kind: "turn" | "push" | "lift";
  torque: number;
  rpm: number;
  force: number;
  kg: number;
  /** Metres a second, and mm. */
  speed: number;
  travel: number;
  hits: "smooth" | "bumps" | "knocks";
  /** Minutes in a row, and then it rests. */
  minutes: number;
  /** How many hours it must go on for in its whole life. */
  hours: number;
}

export interface Flow {
  source: "tank" | "pump" | "syringe" | "height";
  fluid: string;
  mix: SavedMix | null;
  liquid: number;
  gas: number;
  bar: number;
  /** A regulator or a gas cartridge behind it keeps the pressure up. */
  steady: boolean;
  inner: number;
  wall: number;
  of: StockId;
  most: number;
  lpm: number;
  bore: number;
  push: number;
  stroke: number;
  height: number;
  hole: number;
  long: number;
  bends: number;
  hoseWall: number;
  hose: HoseId;
  /** The narrowest place in the valve, mm. 0 is no valve. */
  valve: number;
  end: "nozzle" | "cylinder" | "open";
  nozzle: number;
  straight: number;
  ram: number;
  load: number;
  way: number;
  /** Wanted: how far the jet reaches (m), and for how long it lasts, or how fast the cylinder is out (s). 0 is no wish. */
  reach: number;
  seconds: number;
}
export interface Machine {
  id: string;
  name: string;
  kind: "moves" | "flows";
  source: Source;
  links: Link[];
  work: Work;
  flow: Flow;
}
export type MachineTest = "job" | "jam" | "most";
/** What goes through the machine between two parts, on its way out. */
export type Shaft = { turns: true; torque: number; rpm: number } | { turns: false; force: number; speed: number };
export interface Answer extends Report {
  /** From the source to the work: one more than there are links. */
  between: Shaft[];
  /** For the chart, when the work goes straight. */
  x?: "mm/s" | "s";
  lines?: { title: Msg; unit: string; points: [number, number][] }[];
}
/** `passes` is what the test says when it is run again on the changed machine; `close` that it then only warns. */
export interface Better { id: string; text: Msg; steps?: Msg[]; machine: Machine; before: number; after: number; passes: boolean; close?: boolean }
