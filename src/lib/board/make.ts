import type { Circuit } from "../circuit/types";
import { type Checked, checkBoard } from "./check";
import { coilBoard, proposed, rulesFor } from "./doc";
import { type MadeFile, makerFiles } from "./gerber";
import { lay, type Laid } from "./netlist";
import { type Proof, prove } from "./proof";
import { type Kept, route } from "./route";
import { MAKERS } from "./makers";
import { middleLayer, type Board } from "./types";

export type Amps = Record<string, number>;
/** The most that goes in or out of one net at a single pin. Ways between coils carry what the coils do. */
export function netAmps(laid: Laid, amps: Amps): (net: number) => number {
  const most = laid.nets.map(() => 0);
  const wound = new Map(laid.coils.map(({ item }) => [item, Math.max(...["a", "b", "c"].map((pin) => amps[`${item}.${pin}`] ?? 0))]));
  for (const pad of laid.pads) most[pad.net] = Math.max(most[pad.net], amps[pad.ref] ?? 0, wound.get(pad.item) ?? 0);
  return (net) => most[net] ?? 0;
}
/** What flows at a pin, for the check. A small part beside a chip takes next to nothing. */
export const pinCurrent = (laid: Laid, amps: Amps) => (ref: string): number => {
  const item = ref.slice(0, ref.indexOf("."));
  return laid.coils.some((coil) => coil.item === item) ? Math.max(...["a", "b", "c"].map((pin) => amps[`${item}.${pin}`] ?? 0)) : amps[ref] ?? 0;
};
export interface Made { board: Board; checked: Checked; open: number }

export function look(circuit: Circuit, board: Board, amps: Amps): Made {
  const laid = lay(circuit, board);
  const checked = checkBoard(laid, pinCurrent(laid, amps));
  return { board, checked, open: checked.open.length };
}
/** Draws the tracks of a board as it is. Tracks and holes in `keep` stay. */
export function autoRoute(circuit: Circuit, board: Board, amps: Amps, { keep = false, end = Date.now() + 15000 }: { keep?: boolean; end?: number } = {}): Made {
  const bare = keep ? board : { ...board, tracks: [], vias: [] };
  const laid = lay(circuit, bare);
  let kept: Kept = { tracks: [], vias: [] };
  if (keep) {
    const { owner } = checkBoard(laid, () => 0);
    // Copper that touches nothing, or two nets at once, is of no use to go on from.
    kept = { tracks: board.tracks.flatMap((track) => { const net = owner.get(track.id) ?? -1; return net >= 0 ? [{ track, net }] : []; }), vias: board.vias.flatMap((via) => { const net = owner.get(via.id) ?? -1; return net >= 0 ? [{ via, net }] : []; }) };
  }
  const drawn = route(laid, netAmps(laid, amps), { kept, end });
  return look(circuit, { ...board, tracks: [...kept.tracks.map((item) => item.track), ...drawn.tracks], vias: [...kept.vias.map((item) => item.via), ...drawn.vias] }, amps);
}
/** How far a board is from finished. Smaller is better. */
const badness = ({ checked, open }: Made) => open * 100 + checked.problems.reduce((sum, item) => sum + (item.level === "fail" ? 20 : item.level === "warn" ? 1 : 0), 0);

/** Places all parts and draws all tracks. When something does not fit it tries other places, and then a bit more room. */
export function makeBoard(circuit: Circuit, start: Board, amps: Amps, { end = Date.now() + 25000, tries = 8, tell }: { end?: number; tries?: number; tell?: (done: number) => void } = {}): Made {
  let best: Made | null = null;
  let grow = 0;
  for (let n = 0; n < tries && (n === 0 || Date.now() < end); n += 1) {
    tell?.(n / tries);
    let board: Board;
    if (start.only) {
      const fresh = coilBoard(circuit, start.only);
      board = { ...start, ...(fresh ? { size: fresh.size } : {}) };
      if (start.grows || fresh) board = { ...board, size: [Math.round((board.size[0] + grow) * 10) / 10, Math.round((board.size[1] + grow) * 10) / 10] };
    } else {
      board = proposed(circuit, start, { seed: n + 1 });
      if (start.grows && grow) { const wider = { ...board, grows: false, size: board.size.map((mm) => mm + grow) as Board["size"] }; board = { ...proposed(circuit, wider, { seed: n + 1 }), grows: true }; }
    }
    const made = autoRoute(circuit, board, amps, { end: Math.max(Date.now() + 1500, Math.min(end, Date.now() + 12000)) });
    if (!best || badness(made) < badness(best)) best = made;
    if (badness(best) === 0) break;
    // Two goes with small faults are enough to know that a third seldom does better.
    if (n >= 2 && badness(best) < 3) break;
    if (made.open || n >= 2) grow += start.only ? 1.2 : 3;
  }
  tell?.(1);
  return best!;
}
/** The pin that names the net most things share as minus. */
export function groundOf(circuit: Circuit): string | null {
  for (const part of circuit.parts) for (const pin of ["minus", "gnd", "gnd1"]) if (circuit.wires.some((wire) => wire.a === `${part.id}.${pin}` || wire.b === `${part.id}.${pin}`)) return `${part.id}.${pin}`;
  return null;
}
/** Sensible settings for a circuit: thin copper for small currents, thick for strong ones, minus on a whole layer. */
export function suggest(circuit: Circuit, board: Board, amps: Amps): Board {
  const laid = lay(circuit, board);
  const flows = netAmps(laid, amps);
  const most = Math.max(0, ...laid.nets.map((net, n) => (net.used ? flows(n) : 0)));
  const ground = groundOf(circuit);
  const inner = board.layers >= 4;
  return rulesFor(circuit, { ...board, copper: most > 6 && MAKERS[board.maker].copper.includes(70) ? 70 : board.copper, fills: ground && board.layers > 1 && !board.only ? [{ layer: inner ? 1 : board.layers - 1, pin: ground }] : board.fills.filter((fill) => fill.layer < board.layers && !middleLayer(board, fill.layer)) });
}
export interface Finished { files: MadeFile[]; proof: Proof }
export function finish(circuit: Circuit, board: Board): Finished {
  const laid = lay(circuit, board);
  const files = makerFiles(laid, circuit);
  return { files, proof: prove(laid, files) };
}
