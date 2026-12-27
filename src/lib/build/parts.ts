import type { Axis, QuickKind, StepKind } from "./types";

export interface SizeDef {
  key: string;
  /** Starting value in mm (or degrees). */
  start: number;
  min: number;
  max: number;
  type?: "angle";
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

const size = (key: string, start: number, min: number, max: number): SizeDef => ({ key, start, min, max });
const MAX = 2000;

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
  bar: { sizes: [size("length", 100, 1, MAX), size("width", 10, 0.2, MAX), size("height", 10, 0.2, MAX)], options: [{ key: "shape", values: ["square", "round"] }] },
  plate: { sizes: [size("length", 100, 1, MAX), size("width", 40, 1, MAX), size("thick", 4, 0.1, 500)], options: [] },
  box: { sizes: [size("length", 80, 2, MAX), size("width", 50, 2, MAX), size("height", 30, 1, MAX), size("wall", 2, 0.1, 500), size("floor", 2, 0.1, 500)], options: [] },
  lid: { sizes: [size("length", 80, 2, MAX), size("width", 50, 2, MAX), size("thick", 2, 0.1, 500), size("lip", 5, 0, 500), size("inset", 2.3, 0.1, 500)], options: [] },
  bracket: {
    sizes: [size("arm", 60, 2, MAX), size("height", 50, 2, MAX), size("width", 25, 1, MAX), size("thick", 5, 0.2, 500), size("corner", 4, 0, 500), size("screw", 4, 0, 100)],
    options: [],
  },
  ring: { sizes: [size("outside", 30, 0.5, MAX), size("inside", 20, 0.1, MAX), size("height", 5, 0.1, MAX)], options: [] },
  hole: { sizes: [size("across", 5, 0.05, MAX), size("depth", 20, 0.1, MAX)], options: [{ key: "along", values: ["z", "x", "y"] }], cutOnly: true },
};

export const QUICK_KINDS = Object.keys(KINDS) as QuickKind[];
/** Kinds that can start a part. A hole needs something to cut. */
export const STARTER_KINDS = QUICK_KINDS.filter((kind) => !KINDS[kind].cutOnly);
/** What each closure can sit on. */
export const SITS_ON: Partial<Record<StepKind, StepKind>> = { nozzle: "tube", cap: "tube", lid: "box" };

export const kindDef = (kind: StepKind): KindDef => (kind === "part" ? { sizes: [], options: [] } : KINDS[kind]);

export const AXIS_INDEX: Record<Axis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };
export const ENTRY_HALF_ANGLE = Math.PI / 6;
