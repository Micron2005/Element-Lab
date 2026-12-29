import { apart, inside, type Shape } from "./geometry";
import type { PadOn } from "./netlist";
import type { Board, XY } from "./types";

/** Width of the bridges from a leg to the copper around it. Without them that copper takes the heat away and the solder does not melt. */
const WIDE = 0.5;
export interface Bridge { from: XY; to: XY; width: number }
/** The bridges of one leg, only where they stay clear of what belongs to others. */
export function bridges(board: Board, pad: Pick<PadOn, "at" | "size">, others: Iterable<Shape>): Bridge[] {
  const width = Math.min(WIDE, ...pad.size);
  const near = [...others];
  return [0, 90, 180, 270, 45, 135, 225, 315].flatMap((degrees, k): Bridge[] => {
    const a = (degrees * Math.PI) / 180;
    const far = (k < 4 ? pad.size[k % 2] / 2 : Math.hypot(...pad.size) / 2) + board.gap + 0.2;
    const to: XY = [pad.at[0] + Math.cos(a) * far, pad.at[1] + Math.sin(a) * far];
    const shape: Shape = { a: pad.at, b: to, r: width / 2 };
    return inside(board, to) - width / 2 < 0.3 || near.some((other) => apart(shape, other) < board.gap - 1e-6) ? [] : [{ from: pad.at, to, width }];
  }).filter((_, k, all) => k < 4 || all.length <= 4);
}
