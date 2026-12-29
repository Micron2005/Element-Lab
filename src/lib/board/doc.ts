import type { Circuit } from "../circuit/types";
import { lay } from "./netlist";
import { propose } from "./place";
import type { Board, Maker } from "./types";

export const startBoard = (more: Partial<Board> = {}): Board => ({
  shape: "rect", size: [50, 40], corner: 2, middle: 0, grows: true, layers: 2, thick: 1.6, copper: 35, inner: 17.5, style: "easy", width: 0.25, gap: 0.2, maker: "jlcpcb" as Maker, warmer: 20,
  places: {}, tracks: [], vias: [], holes: [], fills: [], ...more,
});
/** Chips with very close legs need thinner tracks to get out between them. */
export function rulesFor(circuit: Circuit, board: Board): Board {
  const { pads } = lay(circuit, board);
  const least = Math.min(1, ...pads.filter((pad) => !pad.hole).map((pad) => Math.min(...pad.size)));
  return least < 0.3 ? { ...board, width: Math.min(board.width, 0.15), gap: Math.min(board.gap, 0.12) } : least < 0.5 ? { ...board, width: Math.min(board.width, 0.2), gap: Math.min(board.gap, 0.15) } : board;
}
/** A board with every part in place, but no tracks yet. */
export function proposed(circuit: Circuit, board: Board, options: Parameters<typeof propose>[2] = {}): Board {
  const next = rulesFor(circuit, board);
  return { ...next, ...propose(circuit, next, options), tracks: [], vias: [] };
}
