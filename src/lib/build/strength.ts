import type { Stock } from "./mixes";
import { AXIS_INDEX } from "./parts";
import { applyRotation, invert, type Pose } from "./resolve";
import type { Part, Vec } from "./types";

export const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const axisOf = (pose: Pose, axis: "x" | "y" | "z"): Vec => pose.r.map((row) => row[AXIS_INDEX[axis]]) as Vec;
export const intoPart = (pose: Pose, world: Vec): Vec => applyRotation(invert(pose).r, world);
const unit = (axis: "x" | "y" | "z"): Vec => [axis === "x" ? 1 : 0, axis === "y" ? 1 : 0, axis === "z" ? 1 : 0];

export interface Hold {
  mpa: number;
  /** The pull goes across the weak direction. */
  weak: boolean;
}

/** Strength against a pull in this direction (in the part's own coordinates). Anything not clearly in the strong direction counts as weak. */
export function holdAlong(stock: Stock, part: Part, pull: Vec, lasting: boolean): Hold {
  const { along, across } = stock.grade;
  const weak = across < along && (stock.family === "wood"
    ? Math.abs(dot(pull, unit(part.grain))) < 0.99
    : part.making === "printed" && Math.abs(dot(pull, unit(part.up))) > 0.1);
  return { mpa: (weak ? across : along) * (lasting ? stock.longTerm ?? 0 : 1), weak };
}

/** The same for a stretch in every direction of the plane that faces this way, such as a plate bending. */
export function holdAcrossPlane(stock: Stock, part: Part, facing: Vec, lasting: boolean): Hold {
  const { along, across } = stock.grade;
  const weak = across < along && (stock.family === "wood" || (part.making === "printed" && Math.abs(dot(facing, unit(part.up))) < 0.99));
  return { mpa: (weak ? across : along) * (lasting ? stock.longTerm ?? 0 : 1), weak };
}
