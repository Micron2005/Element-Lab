import type { Circuit } from "../circuit/types";
import { type Checked, checkBoard, type Repair } from "./check";
import { coilBoard, proposed, rulesFor } from "./doc";
import { propose } from "./place";
import { type MadeFile, makerFiles } from "./gerber";
import { apart, inside } from "./geometry";
import { lay, solidsOf, type Laid } from "./netlist";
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

/** Fewer layers have no room for what was on the others. What was on the bottom stays there, and one layer alone is the bottom. */
export function withLayers(board: Board, layers: Board["layers"], items: Laid["items"] = []): Board {
  const last = board.layers - 1;
  const moved = (layer: number) => (layer === last ? layers - 1 : layer);
  const stays = (layer: number) => layer === last || layer < layers - 1;
  // With one layer the side of a part follows from its legs. That is written down before it can be chosen again.
  const sides = new Map(items.map((item) => [item.id, item.place.side]));
  return {
    ...board, layers, tracks: board.tracks.filter((track) => stays(track.layer)).map((track) => ({ ...track, layer: moved(track.layer) })), fills: board.fills.filter((fill) => stays(fill.layer)).map((fill) => ({ ...fill, layer: moved(fill.layer) })),
    vias: layers > 1 ? board.vias : [], places: Object.fromEntries(Object.entries(board.places).map(([id, place]) => [id, { ...place, side: sides.get(id) ?? place.side }])),
  };
}
/** Tracks that lead to these parts are of no use once the parts have moved. */
export function freeParts(circuit: Circuit, board: Board, parts: Set<string>): Board {
  const laid = lay(circuit, board);
  const nets = new Set(laid.pads.filter((pad) => parts.has(pad.item) && laid.nets[pad.net].used).map((pad) => pad.net));
  const { owner } = checkBoard(laid, () => 0);
  const goes = (id: string) => { const net = owner.get(id) ?? -1; return net < 0 || nets.has(net); };
  return { ...board, tracks: board.tracks.filter((track) => !goes(track.id)), vias: board.vias.filter((via) => !goes(via.id)) };
}
/** Gives these parts a new place among the others, which stay, and joins them again. */
export function placeAgain(circuit: Circuit, board: Board, parts: Set<string>, amps: Amps, seed = 1, end = Date.now() + 8000): Made {
  const bare = freeParts(circuit, board, parts);
  const keep = new Set(lay(circuit, bare).items.filter((item) => !parts.has(item.id)).map((item) => item.id));
  return autoRoute(circuit, { ...bare, places: propose(circuit, { ...bare, grows: false }, { keep, seed }).places }, amps, { keep: true, end });
}
const bigger = (board: Board, mm: number): Board => ({ ...board, size: [Math.round((board.size[0] + mm) * 10) / 10, Math.round((board.size[1] + mm) * 10) / 10] });
/** Does what a problem asks for, in the smallest way that really makes the board better. Null when nothing does. */
export function repair(circuit: Circuit, board: Board, amps: Amps, fix: Repair, end = Date.now() + 20000): Made | null {
  const now = look(circuit, board, amps);
  const turn = (): number => Math.min(end, Date.now() + 8000);
  const again = (from: Board) => autoRoute(circuit, from, amps, { keep: true, end: turn() });
  const ways: (() => Made)[] = [];
  if (fix.do === "width") {
    ways.push(() => look(circuit, { ...board, tracks: board.tracks.map((track) => (track.id === fix.track ? { ...track, width: fix.width } : track)) }, amps));
    ways.push(() => again({ ...board, tracks: board.tracks.filter((track) => track.id !== fix.track) }));
  } else if (fix.do === "route") {
    ways.push(() => again(board), () => autoRoute(circuit, board, amps, { end: turn() }));
    if (board.grows) ways.push(() => makeBoard(circuit, board, amps, { end, tries: 3 }));
  } else if (fix.do === "place") {
    const parts = new Set(fix.parts);
    for (const seed of [1, 2]) ways.push(() => placeAgain(circuit, board, parts, amps, seed, turn()));
    if (board.grows) for (const mm of [4, 10]) ways.push(() => placeAgain(circuit, bigger(board, mm), parts, amps, 1, turn()));
  } else if (fix.do === "thick") ways.push(() => look(circuit, { ...board, thick: fix.mm }, amps));
  else if (fix.do === "gap") {
    // Filled copper keeps its distance by itself. Tracks that are too close have to be drawn again with more room, and where there are any that comes first.
    const wider = { ...board, gap: Math.max(board.gap, fix.mm) };
    const both = [() => look(circuit, wider, amps), () => autoRoute(circuit, wider, amps, { end: turn() })];
    // Between the points it draws on, a slanted track can come a few hundredths nearer to another than it was asked to. At the maker's least that is too near, so the last ways draw with room to spare.
    const spare = (more: number) => () => look(circuit, { ...autoRoute(circuit, { ...wider, gap: wider.gap + more }, amps, { end: turn() }).board, gap: wider.gap }, amps);
    ways.push(...(now.checked.problems.some((item) => item.key === "closeMaker") ? both.reverse() : both), spare(0.05), spare(0.1));
  } else if (fix.do === "ring") {
    // More copper around the hole where there is room for it. Where there is none, the hole goes and what it joined is joined again.
    ways.push(() => look(circuit, { ...board, vias: board.vias.map((via) => (via.id === fix.via ? { ...via, across: fix.across } : via)) }, amps));
    ways.push(() => again({ ...board, vias: board.vias.filter((via) => via.id !== fix.via) }));
  }
  else if (fix.do === "legs") {
    // Larger pads for this part. Where a track then passes too close, the ways to the part are drawn again, and at last all of them.
    const larger = { ...board, rings: { ...board.rings, [fix.part]: fix.ring } };
    ways.push(() => look(circuit, larger, amps), () => again(freeParts(circuit, larger, new Set([fix.part]))), () => autoRoute(circuit, larger, amps, { end: turn() }));
  }
  else if (fix.do === "grow") ways.push(() => look(circuit, bigger(board, fix.mm), amps));
  else if (fix.do === "layers") ways.push(() => again(withLayers(board, fix.layers, lay(circuit, board).items)));
  else if (fix.do === "screw") {
    const at = board.holes.findIndex((hole) => hole.id === fix.hole);
    if (at < 0) return null;
    // Too near the edge: a bit towards the middle. Then the copper goes around it, and if a part is in the way that moves.
    let hole = board.holes[at];
    for (let n = 0; n < 400 && inside(board, hole.at) - hole.across / 2 < 1; n += 1) { const far = Math.hypot(...hole.at); if (far < 0.3) break; hole = { ...hole, at: [hole.at[0] * (1 - 0.25 / far), hole.at[1] * (1 - 0.25 / far)] }; }
    hole = { ...hole, at: [Math.round(hole.at[0] * 100) / 100, Math.round(hole.at[1] * 100) / 100] };
    const from = { ...board, holes: board.holes.map((item, k) => (k === at ? hole : item)) };
    const room = hole.across / 2 + 0.6;
    const cuts = (track: Board["tracks"][number]) => track.points.slice(1).some((b, k) => apart({ a: track.points[k], b, r: track.width / 2 }, { a: hole.at, b: hole.at, r: room }) < 0);
    const free: Board = { ...from, tracks: from.tracks.filter((track) => !cuts(track)), vias: from.vias.filter((via) => Math.hypot(via.at[0] - hole.at[0], via.at[1] - hole.at[1]) > via.across / 2 + room) };
    const laid = lay(circuit, from);
    const near = new Set(laid.items.filter((item) => !item.foot.coils && item.foot.pads.length && [...solidsOf(item), ...laid.pads.filter((pad) => pad.item === item.id).map((pad): [number, number, number, number] => [pad.at[0] - pad.size[0] / 2, pad.at[1] - pad.size[1] / 2, pad.at[0] + pad.size[0] / 2, pad.at[1] + pad.size[1] / 2])].some(([l, t, r, b]) => hole.at[0] + room > l && hole.at[0] - room < r && hole.at[1] + room > t && hole.at[1] - room < b)).map((item) => item.id));
    if (hole !== board.holes[at]) ways.push(() => look(circuit, from, amps));
    ways.push(() => again(free));
    if (near.size) for (const seed of [1, 2]) ways.push(() => placeAgain(circuit, free, near, amps, seed, turn()));
    if (board.grows && near.size) ways.push(() => placeAgain(circuit, bigger(free, 6), near, amps, 1, turn()));
  } else ways.push(() => { const { owner } = now.checked; return look(circuit, { ...board, tracks: board.tracks.filter((track) => owner.get(track.id) !== -1), vias: board.vias.filter((via) => owner.get(via.id) !== -1) }, amps); });
  let best: Made | null = null;
  for (const way of ways) {
    if (Date.now() > end) break;
    const made = way();
    if (badness(made) < badness(best ?? now)) best = made;
    if (best && badness(best) === 0) break;
    if (best && badness(now) - badness(best) >= 20) break;
  }
  return best;
}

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
/** Sensible settings for a circuit: thin copper for small currents, thick for strong ones and never thinner than was chosen, minus on a whole layer. */
export function suggest(circuit: Circuit, board: Board, amps: Amps): Board {
  const laid = lay(circuit, board);
  const flows = netAmps(laid, amps);
  const most = Math.max(0, ...laid.nets.map((net, n) => (net.used ? flows(n) : 0)));
  const ground = groundOf(circuit);
  const inner = board.layers >= 4;
  return rulesFor(circuit, { ...board, copper: most > 6 && board.copper < 70 && MAKERS[board.maker].copper.includes(70) ? 70 : board.copper, fills: ground && board.layers > 1 && !board.only ? [{ layer: inner ? 1 : board.layers - 1, pin: ground }] : board.fills.filter((fill) => fill.layer < board.layers && !middleLayer(board, fill.layer)) });
}
export interface Finished { files: MadeFile[]; proof: Proof }
export function finish(circuit: Circuit, board: Board): Finished {
  const laid = lay(circuit, board);
  const files = makerFiles(laid, circuit);
  return { files, proof: prove(laid, files) };
}
