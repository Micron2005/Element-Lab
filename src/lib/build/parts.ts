import type { Axis, QuickKind, StepKind } from "./types";

export interface SizeDef {
  key: string;
  /** Starting value in mm (or degrees). */
  start: number;
  min: number;
  max: number;
  /** Without it, a length. */
  type?: "angle" | "count";
  /** Only asked for when this option has this value. */
  when?: [option: string, value: string];
}

export interface OptionDef {
  key: string;
  values: string[];
}

export interface KindDef {
  sizes: SizeDef[];
  options: OptionDef[];
  /** Can only cut, or can do both. */
  cutOnly?: boolean;
}

const size = (key: string, start: number, min: number, max: number, more: Partial<SizeDef> = {}): SizeDef => ({ key, start, min, max, ...more });
const MAX = 2000;
/** Rounds or bevels every outside edge. */
const edge = (more: Partial<SizeDef> = {}) => size("edge", 0, 0, 200, more);
const EDGES: OptionDef = { key: "edges", values: ["round", "bevel"] };
const corners = size("corners", 0, 0, 1000);
/** Always there, but not asked for: the length of a round bar has no edges to soften, and so on. */
export const asked = (size: SizeDef, options: Record<string, string>): boolean => !size.when || options[size.when[0]] === size.when[1];

/**
 * Every quick part is centred on x and y and stands on z = 0, except closures, whose zero is the rim they sit on.
 * The label for size `key` is the message `build.size.<key>`.
 */
export const KINDS: Record<QuickKind, KindDef> = {
  tube: { sizes: [size("outside", 24, 1, MAX), size("wall", 1.5, 0.1, 500), size("length", 60, 1, MAX), size("floor", 3, 0, 500)], options: [] },
  tank: { sizes: [size("outside", 30, 2, MAX), size("wall", 2, 0.1, 500), size("length", 80, 2, MAX)], options: [{ key: "ends", values: ["domed", "flat"] }] },
  nozzle: {
    sizes: [size("fits", 21, 1, MAX), size("flange", 24, 1, MAX), size("thick", 4, 0.2, 200), size("plug", 10, 0.5, 500),
      size("wall", 1.5, 0.1, 200), size("tip", 4, 0, 200), size("hole", 1, 0.05, 100), size("straight", 3, 0.1, 200)],
    options: [],
  },
  cap: {
    sizes: [size("fits", 21, 1, MAX), size("flange", 24, 1, MAX), size("thick", 4, 0.2, 200), size("plug", 10, 0.5, 500), size("wall", 1.5, 0.1, 200)],
    options: [],
  },
  bar: { sizes: [size("length", 100, 1, MAX), size("width", 10, 0.2, MAX), size("height", 10, 0.2, MAX), edge({ when: ["shape", "square"] })], options: [{ key: "shape", values: ["square", "round"] }, EDGES] },
  plate: { sizes: [size("length", 100, 1, MAX), size("width", 40, 1, MAX), size("thick", 4, 0.1, 500), corners, edge()], options: [EDGES] },
  box: { sizes: [size("length", 80, 2, MAX), size("width", 50, 2, MAX), size("height", 30, 1, MAX), size("wall", 2, 0.1, 500), size("floor", 2, 0.1, 500), corners, edge()], options: [EDGES] },
  lid: { sizes: [size("length", 80, 2, MAX), size("width", 50, 2, MAX), size("thick", 2, 0.1, 500), size("lip", 5, 0, 500), size("inset", 2.3, 0.1, 500), corners, edge()], options: [EDGES] },
  bracket: {
    sizes: [size("arm", 60, 2, MAX), size("height", 50, 2, MAX), size("width", 25, 1, MAX), size("thick", 5, 0.2, 500), size("corner", 4, 0, 500), size("screw", 4, 0, 100), edge()],
    options: [EDGES],
  },
  ring: { sizes: [size("outside", 30, 0.5, MAX), size("inside", 20, 0.1, MAX), size("height", 5, 0.1, MAX), edge()], options: [EDGES] },
  hole: { sizes: [size("across", 5, 0.05, MAX), size("depth", 20, 0.1, MAX)], options: [{ key: "along", values: ["z", "x", "y"] }], cutOnly: true },
  ball: { sizes: [size("across", 30, 0.2, MAX)], options: [{ key: "part", values: ["whole", "half"] }] },
  cone: { sizes: [size("across", 30, 0, MAX), size("top", 10, 0, MAX), size("height", 30, 0.1, MAX)], options: [] },
  polygon: { sizes: [size("sides", 6, 3, 60, { type: "count" }), size("across", 20, 0.2, MAX), size("height", 10, 0.1, MAX), edge()], options: [EDGES] },
  donut: { sizes: [size("outside", 40, 0.5, MAX), size("thick", 6, 0.1, 500)], options: [] },
  drawn: {
    sizes: [size("height", 10, 0.1, MAX, { when: ["made", "pulled"] }), edge({ when: ["made", "pulled"] }), size("twist", 0, -3600, 3600, { type: "angle", when: ["made", "pulled"] }),
      size("round", 360, 1, 360, { type: "angle", when: ["made", "spun"] })],
    options: [{ key: "made", values: ["pulled", "spun"] }, { key: "line", values: ["straight", "smooth"] }, EDGES],
  },
  text: { sizes: [size("tall", 10, 0.5, 500), size("deep", 1, 0.05, 200)], options: [{ key: "weight", values: ["normal", "bold", "light"] }] },
  thread: {
    sizes: [size("across", 8, 0.5, 500), size("pitch", 1.25, 0.1, 50), size("length", 20, 0.2, 1000), size("play", 0.2, 0, 5)],
    options: [{ key: "form", values: ["sharp", "square"] }, { key: "hand", values: ["right", "left"] }],
  },
  gear: {
    sizes: [size("teeth", 20, 5, 300, { type: "count" }), size("tooth", 2, 0.2, 50), size("thick", 8, 0.2, 500), size("bore", 5, 0, 1000, { when: ["side", "out"] }), size("rim", 5, 0.2, 500, { when: ["side", "in"] }),
      size("slant", 0, -45, 45, { type: "angle" }), size("play", 0.1, 0, 5)],
    options: [{ key: "side", values: ["out", "in"] }, { key: "run", values: ["one", "arrow"] }],
  },
  spring: { sizes: [size("outside", 20, 0.5, MAX), size("wire", 2, 0.05, 200), size("length", 40, 0.2, MAX), size("turns", 6, 0.5, 200, { type: "count" })], options: [{ key: "hand", values: ["right", "left"] }] },
  screwhole: {
    sizes: [size("across", 4, 0.1, 500), size("depth", 20, 0.1, MAX), size("head", 8, 0.1, 1000), size("headDeep", 4, 0.1, 500, { when: ["sink", "round"] })],
    options: [{ key: "sink", values: ["sunk", "round"] }, { key: "along", values: ["z", "x", "y"] }], cutOnly: true,
  },
};

export const QUICK_KINDS = Object.keys(KINDS) as QuickKind[];
/** Shapes for finer work, listed apart from the plain ones. */
export const FINE_KINDS: QuickKind[] = ["drawn", "text", "thread", "gear", "spring", "ball", "cone", "polygon", "donut", "screwhole"];
/** Kinds that can start a part. A hole needs something to cut. */
export const STARTER_KINDS = QUICK_KINDS.filter((kind) => !KINDS[kind].cutOnly);
/** What each closure can sit on. */
export const SITS_ON: Partial<Record<StepKind, StepKind>> = { nozzle: "tube", cap: "tube", lid: "box" };

export const kindDef = (kind: StepKind): KindDef => (kind === "part" ? { sizes: [], options: [] } : KINDS[kind]);

/** The same size means something else for some shapes, so it has its own name there. */
const OWN_NAMES: Record<string, string> = {
  "ball.across": "ballWide", "cone.across": "bottomWide", "polygon.across": "flatWide", "thread.across": "threadWide", "screwhole.depth": "holeDeep",
};
export const sizeName = (kind: StepKind, key: string): string => `build.size.${OWN_NAMES[`${kind}.${key}`] ?? key}`;

/** What stands for a size that is not written down: nothing at all, for those that add nothing at 0. */
export const unwritten = (size: SizeDef): string => (size.min <= 0 && size.start === 0 ? "0" : "");

export const AXIS_INDEX: Record<Axis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };
export const ENTRY_HALF_ANGLE = Math.PI / 6;
