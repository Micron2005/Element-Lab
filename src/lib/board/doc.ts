import type { Circuit } from "../circuit/types";
import { drawCoils } from "./coil";
import { lay } from "./netlist";
import { leastGap, MAKERS, ringOf, thicknesses, leastTrack } from "./makers";
import { propose } from "./place";
import type { Board, Maker } from "./types";

/** Copper whose place depends on the room the board asks for. */
const drawn = (board: Board) => board.tracks.length + board.vias.length + board.fills.length > 0;
/**
 * Tracks drawn from now on are no thinner than the board's maker etches in its copper. The room between them is no less than that
 * maker leaves either, and the pads for legs have the copper around their holes that it asks for, unless copper is drawn already:
 * that stays where it is, and the check says where it is too close or too little and offers to put it right.
 */
function forMaker(board: Board, room = !drawn(board)): Board {
  const [width, gap, ring] = [Math.max(board.width, leastTrack(board.maker, board.copper)), room ? Math.max(board.gap, leastGap(board.maker, board.copper)) : board.gap, room ? ringOf(board.maker, board.copper, "leg") : board.ring];
  return width === board.width && gap === board.gap && ring === board.ring ? board : { ...board, width, gap, ...(ring === undefined ? {} : { ring }) };
}
export const startBoard = (more: Partial<Board> = {}): Board => forMaker({
  shape: "rect", size: [50, 40], corner: 2, middle: 0, grows: true, layers: 2, thick: 1.6, copper: 35, inner: 17.5, style: "easy", width: 0.25, gap: 0.2, maker: "jlcpcb" as Maker, warmer: 20,
  places: {}, tracks: [], vias: [], holes: [], fills: [], ...more,
});
/** The board for another maker, or with other copper. */
export const withMaker = (board: Board, more: Partial<Pick<Board, "maker" | "copper">>): Board => forMaker({ ...board, ...more });
/** Chips with very close legs need thinner tracks to get out between them, as far as the maker can etch them. For a board that is drawn anew. */
export function rulesFor(circuit: Circuit, board: Board): Board {
  const { pads } = lay(circuit, board);
  const least = Math.min(1, ...pads.filter((pad) => !pad.hole).map((pad) => Math.min(...pad.size)));
  return forMaker(least < 0.3 ? { ...board, width: Math.min(board.width, 0.15), gap: Math.min(board.gap, 0.12) } : least < 0.5 ? { ...board, width: Math.min(board.width, 0.2), gap: Math.min(board.gap, 0.15) } : board, true);
}
/** A board with every part in place, but no tracks yet. */
export function proposed(circuit: Circuit, board: Board, options: Parameters<typeof propose>[2] = {}): Board {
  const next = rulesFor(circuit, board);
  return { ...next, ...propose(circuit, next, options), tracks: [], vias: [] };
}
/** A round board that is nothing but the coils of one part, with pads for its wires. Null when they cannot be drawn. */
export function coilBoard(circuit: Circuit, id: string, more: Partial<Board> = {}): Board | null {
  const part = circuit.parts.find((item) => item.id === id);
  const spec = part && circuit.own.find((item) => part.kind.endsWith(item.id))?.coil;
  const made = spec && drawCoils(spec);
  if (!spec || !made) return null;
  const across = Math.ceil(made.across * 10) / 10;
  const room = Math.min(spec.track, spec.space);
  // Not every maker can make every coil. The first that can is where it starts.
  const can = (Object.keys(MAKERS) as Maker[]).find((name) => MAKERS[name].layers.includes(spec.layers) && MAKERS[name].copper.includes(spec.copper) && thicknesses({ maker: name, layers: spec.layers as Board["layers"] }).includes(spec.thick) && spec.track >= Math.max(leastTrack(name, spec.copper), MAKERS[name].coil ?? 0) - 1e-9 && spec.space >= Math.max(leastGap(name, spec.copper), MAKERS[name].coil ?? 0) - 1e-9);
  return startBoard({
    ...(can ? { maker: can } : {}), only: id, shape: "round", size: [across, across], corner: 0, middle: spec.hole >= 5 ? Math.floor(spec.hole - 1.5) : 0, grows: false, layers: spec.layers, thick: spec.thick, copper: spec.copper, inner: spec.layers > 2 ? spec.copper : 17.5,
    style: "small", width: Math.min(0.25, Math.max(0.1, spec.track)), gap: Math.min(0.2, room), places: { [id]: { at: [0, 0], turn: 0, side: "top", foot: "coils" } }, ...more,
  });
}
