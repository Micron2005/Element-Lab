import { apart, boundsOf, inside, insideAll, Near, padShape, type Shape } from "./geometry";
import { bridges } from "./bridges";
import { footOf, withRing } from "./footprints";
import { neckWarmer, ohmsOf, viaAmps, widthFor } from "./heat";
import { largestOf, leastGap, leastTrack, MAKERS, ringLeastOf, ringOf, thicknesses } from "./makers";
import { shareAmps } from "./share";
import { padOnLayer, padRoom, ringFor, solidsOf, type Laid, type PadOn } from "./netlist";
import { middleLayer, type Track, type Via, type XY } from "./types";

export type Level = "ok" | "warn" | "fail";
export type Repair = { do: "width"; track: string; width: number } | { do: "route" } | { do: "place"; parts: string[] } | { do: "thick"; mm: number } | { do: "grow"; mm: number } | { do: "layers"; layers: 2 | 4 | 6 } | { do: "tidy" } | { do: "gap"; mm: number } | { do: "ring"; via: string; across: number } | { do: "legs"; part: string; ring: number } | { do: "screw"; hole: string };
export interface Problem {
  id: string;
  level: Level;
  /** The words are "board.find.<key>". */
  key: string;
  /** Parts and pins by id, and numbers in the unit the words expect. */
  parts?: string[];
  pins?: string[];
  numbers?: Record<string, number>;
  words?: Record<string, string>;
  at?: XY;
  track?: string;
  via?: string;
  /** What a click can do about it. */
  fix?: Repair;
}
interface Piece { kind: "pad" | "track" | "via" | "coil"; /** Net of the end of a coil. */ end?: number; shape: Shape; on: (layer: number) => boolean; id: string; k: number; group: number; pad?: PadOn; track?: Track; via?: Via }
export interface Checked {
  problems: Problem[];
  /** Net each track and via belongs to, by id. -1 when it touches none, -2 when it joins two that should stay apart. */
  owner: Map<string, number>;
  /** Pairs of pins that still have to be joined. */
  open: { net: number; from: XY; to: XY; pins: [string, string] }[];
  /** The most current each track gets, and how warm that makes it. */
  tracks: Map<string, { amps: number; warmer: number; ohms: number; long: number }>;
}

const lengthOf = (track: Track) => track.points.slice(1).reduce((sum, p, k) => sum + Math.hypot(p[0] - track.points[k][0], p[1] - track.points[k][1]), 0);
/** Two pieces are joined when they overlap at least this much, not when they only just touch. */
const TOUCH = -0.01;

/** Everything about a board that can be told from its copper alone. `amps` is what flows in or out at each pin at most. */
export function checkBoard(laid: Laid, amps: (ref: string) => number): Checked {
  const { board, pads, nets, items } = laid;
  const problems: Problem[] = [];
  const limits = MAKERS[board.maker];
  // The thinnest track the maker etches in this copper, and the least gap it leaves. In thick copper the gap is the larger.
  const thin = leastTrack(board.maker, board.copper);
  const space = leastGap(board.maker, board.copper);
  const ring = ringOf(board.maker, board.copper);
  const pieces: Piece[] = [];
  const put = (piece: Omit<Piece, "k" | "group">) => pieces.push({ ...piece, k: pieces.length, group: pieces.length });
  for (const pad of pads) put({ kind: "pad", shape: padShape(pad), on: (layer) => padOnLayer(pad, layer, board.layers), id: pad.ref, pad });
  for (const track of board.tracks) for (let k = 1; k < track.points.length; k += 1) put({ kind: "track", shape: { a: track.points[k - 1], b: track.points[k], r: track.width / 2 }, on: (layer) => layer === track.layer, id: track.id, track });
  for (const via of board.vias) put({ kind: "via", shape: { a: via.at, b: via.at, r: via.across / 2 }, on: () => true, id: via.id, via });

  for (const coil of laid.coils) {
    for (const line of coil.lines) for (let k = 1; k < line.points.length; k += 1) put({ kind: "coil", shape: { a: line.points[k - 1], b: line.points[k], r: line.width / 2 }, on: (layer) => layer === line.layer, id: `coil:${coil.item}`, end: line.net });
    for (const dot of coil.dots) put({ kind: "coil", shape: { a: dot.at, b: dot.at, r: dot.across / 2 }, on: () => true, id: `coil:${coil.item}`, end: -1 });
  }

  // ---- What is joined to what ----
  const root = (k: number): number => { let at = k; while (pieces[at].group !== at) at = pieces[at].group; pieces[k].group = at; return at; };
  const near = new Near<Piece>(3);
  for (const piece of pieces) near.add(boundsOf(piece.shape), piece);
  const layers = Array.from({ length: board.layers }, (_, k) => k);
  const share = (p: Piece, q: Piece) => layers.some((layer) => p.on(layer) && q.on(layer));
  const pairs: [Piece, Piece, number][] = [];
  const beside: number[][] = pieces.map(() => []);
  // A track of no width is no copper: the maker's machine draws nothing there, so it joins nothing and is in nobody's way.
  const nothing = (piece: Piece) => piece.track !== undefined && !(piece.track.width > 0);
  for (const p of pieces) for (const q of near.find(boundsOf(p.shape), Math.max(board.gap, space))) if (q.k > p.k && share(p, q) && !nothing(p) && !nothing(q)) {
    const room = apart(p.shape, q.shape);
    // A coil is a part, not a wire: it does not join its two ends. Its own laps are checked where it is drawn.
    if (p.kind === "coil" || q.kind === "coil") { if (p.kind !== q.kind && room < Math.max(board.gap, space) - 1e-3) pairs.push([p, q, room]); continue; }
    if (room < TOUCH || (p.kind === "track" && q.kind === "track" && p.id === q.id && room < 0)) { pieces[root(q.k)].group = root(p.k); beside[p.k].push(q.k); beside[q.k].push(p.k); } else if (room < Math.max(board.gap, space) - 1e-3) pairs.push([p, q, room]);
  }
  // Some pins have several legs that are one inside the part itself, as with a push button.
  const legs = new Map<string, number>();
  const inPart: [number, number][] = [];
  for (const piece of pieces) if (piece.pad) { const first = legs.get(piece.id); if (first === undefined) legs.set(piece.id, piece.k); else if (piece.pad.joined) inPart.push([first, piece.k]); }
  // Which net each lump of copper belongs to.
  const lump = new Map<number, Set<number>>();
  for (const piece of pieces) if (piece.pad) { const r = root(piece.k); let set = lump.get(r); if (!set) lump.set(r, (set = new Set())); set.add(piece.pad.net); }
  const netAt = (k: number): number => { const set = lump.get(root(k)); return !set ? -1 : set.size > 1 ? -2 : [...set][0]; };

  // ---- Layers filled with copper ----
  const isles = fillLayers(laid, (piece) => netAt(piece.k), pieces);
  // Each lake of copper is a place of its own, after all the pieces.
  for (const isle of isles) { beside.push([...isle]); for (const k of isle) { beside[k].push(beside.length - 1); pieces[root(k)].group = root(isle[0]); } }
  for (const [a, b] of inPart) { beside[a].push(b); beside[b].push(a); }
  lump.clear();
  for (const piece of pieces) if (piece.pad) { const r = root(piece.k); let set = lump.get(r); if (!set) lump.set(r, (set = new Set())); set.add(piece.pad.net); }
  const owner = new Map<string, number>();
  for (const piece of pieces) if (piece.track || piece.via) owner.set(piece.id, netAt(piece.k));

  // ---- Joined wrongly, or not at all ----
  for (const [r, set] of lump) if (set.size > 1) {
    const mine = pieces.filter((piece) => piece.pad && root(piece.k) === r);
    const one = [...set].map((net) => mine.find((piece) => piece.pad!.net === net)!);
    problems.push({ id: `short:${r}`, level: "fail", key: "short", pins: [one[0].id, one[1].id], at: one[1].pad!.at });
  }
  const open: Checked["open"] = [];
  const same = new Map<number, number>();
  const top = (k: number): number => { let at = root(k); while (same.has(at)) at = same.get(at)!; return at; };
  for (const [a, b] of inPart) if (top(a) !== top(b)) same.set(top(b), top(a));
  nets.forEach((net, n) => {
    if (!net.used) return;
    const mine = pieces.filter((piece) => piece.pad?.net === n);
    // The nearest two of what is still apart, again and again until all is one.
    const parts = new Map<number, Piece[]>();
    for (const piece of mine) { const t = top(piece.k); parts.set(t, [...(parts.get(t) ?? []), piece]); }
    const lumps = [...parts.values()];
    while (lumps.length > 1) {
      let best: { far: number; j: number; from: Piece; to: Piece } | null = null;
      for (let j = 1; j < lumps.length; j += 1) for (const from of lumps[0]) for (const to of lumps[j]) { const far = Math.hypot(from.pad!.at[0] - to.pad!.at[0], from.pad!.at[1] - to.pad!.at[1]); if (!best || far < best.far) best = { far, j, from, to }; }
      open.push({ net: n, from: best!.from.pad!.at, to: best!.to.pad!.at, pins: [best!.from.id, best!.to.id] });
      lumps[0].push(...lumps.splice(best!.j, 1)[0]);
    }
  });
  if (open.length) problems.push({ id: "open", level: "fail", key: open.length === 1 ? "openOne" : "open", pins: open[0].pins, numbers: { count: open.length }, at: open[0].from, fix: board.tracks.length && board.layers === 1 ? { do: "layers", layers: 2 } : { do: "route" } });
  for (const track of board.tracks) if (owner.get(track.id) === -1) problems.push({ id: `loose:${track.id}`, level: "warn", key: "loose", track: track.id, at: track.points[0], fix: { do: "tidy" } });
  const waiting = new Set(items.filter((item) => item.waiting).map((item) => item.id));
  if (waiting.size) problems.push({ id: "waiting", level: "fail", key: waiting.size === 1 ? "waitingOne" : "waiting", parts: [[...waiting][0]], numbers: { count: waiting.size }, fix: { do: "place", parts: [...waiting] } });

  // ---- Too close ----
  const said = new Set<string>();
  // The nearest place of each pair is the one that is told.
  for (const [p, q, room] of pairs.sort((a, b) => a[2] - b[2])) {
    const coil = p.kind === "coil" ? p : q.kind === "coil" ? q : null;
    if (coil) {
      const other = coil === p ? q : p;
      const net = other.pad ? other.pad.net : netAt(other.k);
      if ((other.pad && `coil:${other.pad.item}` === coil.id) || (coil.end! >= 0 && net === coil.end)) continue;
    }
    if (root(p.k) === root(q.k) || (p.pad && q.pad && p.pad.net === q.pad.net)) continue;
    // The legs of one part are as close as its maker put them.
    if (p.pad && q.pad && p.pad.item === q.pad.item && room >= space - 1e-3) continue;
    const key = [p.id, q.id].sort().join("|");
    if (said.has(key)) continue;
    said.add(key);
    const at: XY = p.kind !== "pad" ? ("box" in q.shape ? q.pad!.at : q.shape.a) : "box" in p.shape ? p.pad!.at : p.shape.a;
    problems.push({ id: `close:${key}`, level: room < space - 1e-3 ? "fail" : "warn", key: room < space - 1e-3 ? "closeMaker" : "close", numbers: { now: Math.max(0, room), need: room < space - 1e-3 ? space : board.gap }, at, ...(p.track || q.track ? { track: (p.track ?? q.track)!.id } : {}), ...(board.gap < space - 1e-6 || (room < space - 1e-3 && (p.track || q.track || p.via || q.via)) ? { fix: { do: "gap" as const, mm: space } } : {}) });
  }

  if (board.fills.length && board.gap < space - 1e-6) problems.push({ id: "fillGap", level: "fail", key: "fillGap", numbers: { now: board.gap, need: space }, words: { maker: limits.name }, fix: { do: "gap", mm: space } });

  // ---- Current and heat ----
  const tracks: Checked["tracks"] = new Map();
  const total = new Map<number, number>();
  const pinAmps = new Map<string, number>();
  // Two legs of one pin share its current only where both are joined to the same copper.
  const legKey = (piece: Piece) => `${piece.id}|${top(piece.k)}`;
  const legsOf = new Map<string, number>();
  for (const piece of pieces) if (piece.pad) legsOf.set(legKey(piece), (legsOf.get(legKey(piece)) ?? 0) + 1);
  const padAmps = (piece: Piece) => { if (!pinAmps.has(piece.id)) pinAmps.set(piece.id, amps(piece.id)); return pinAmps.get(piece.id)! / legsOf.get(legKey(piece))!; };
  for (const piece of pieces) if (piece.pad) total.set(top(piece.k), (total.get(top(piece.k)) ?? 0) + padAmps(piece));
  /** The most that can flow through these pieces: take them away, and see what is left on each side. */
  const through = (gone: Set<number>): number => {
    const start = [...gone][0];
    const all = total.get(top(start)) ?? 0;
    if (!all) return 0;
    const seen = new Set(gone);
    let most = 0;
    for (const edge of new Set([...gone].flatMap((k) => beside[k]))) {
      if (seen.has(edge)) continue;
      let sum = 0;
      const todo = [edge];
      seen.add(edge);
      while (todo.length) { const k = todo.pop()!; if (pieces[k]?.pad) sum += padAmps(pieces[k]); for (const next of beside[k]) if (!seen.has(next)) { seen.add(next); todo.push(next); } }
      most = Math.max(most, Math.min(sum, all - sum));
    }
    return most;
  };
  const partsOf = new Map<string, number[]>();
  for (const piece of pieces) if (piece.track || piece.via) partsOf.set(piece.id, [...(partsOf.get(piece.id) ?? []), piece.k]);
  // Where copper runs in a loop, taking one way out leaves the other. There the current divides by resistance.
  const shared = new Map<string, number>();
  const lumps = new Map<number, number[]>();
  for (const piece of pieces) if (piece.kind !== "coil" && total.get(top(piece.k))) { const t = top(piece.k); lumps.set(t, [...(lumps.get(t) ?? []), piece.k]); }
  isles.forEach((isle, n) => lumps.get(top(isle[0]))?.push(pieces.length + n));
  for (const mine of lumps.values()) {
    if (!mine.some((k) => pieces[k]?.track)) continue;
    const copper = (k: number) => { const piece = pieces[k]; return piece && { shape: piece.shape, um: piece.track ? (middleLayer(board, piece.track.layer) ? board.inner : board.copper) : 0 }; };
    for (const [k, now] of shareAmps(mine, copper, (k) => beside[k], new Map(mine.filter((k) => pieces[k]?.pad).map((k) => [k, padAmps(pieces[k])])))) if (pieces[k] && !pieces[k].pad && now > 1e-3 * total.get(top(k))!) shared.set(pieces[k].id, Math.max(shared.get(pieces[k].id) ?? 0, now));
  }
  const flowOf = (id: string) => Math.max(through(new Set(partsOf.get(id) ?? [])), shared.get(id) ?? 0);
  const flows = new Map(board.tracks.map((track) => [track.id, flowOf(track.id)]));
  const trackOf = new Map(board.tracks.map((track) => [track.id, track]));
  /** Length of the whole narrow way this track is a part of. Drawn in one go or in short pieces, the copper is the same. */
  const runOf = (track: Track): number => {
    const seen = new Set([track.id]);
    const todo = [track];
    let long = 0;
    while (todo.length) {
      const now = todo.pop()!;
      long += lengthOf(now);
      for (const k of partsOf.get(now.id) ?? []) for (const next of beside[k]) {
        const other = pieces[next]?.track;
        if (!other || seen.has(other.id) || other.layer !== track.layer || other.width > track.width * 1.3 || flows.get(other.id)! < flows.get(track.id)! * 0.7) continue;
        seen.add(other.id);
        todo.push(trackOf.get(other.id)!);
      }
    }
    return long;
  };
  for (const track of board.tracks) {
    const now = flows.get(track.id)!;
    const inner = middleLayer(board, track.layer);
    const um = inner ? board.inner : board.copper;
    const long = lengthOf(track);
    const hot = now > 0 ? neckWarmer(now, track.width, um, runOf(track), inner) : 0;
    tracks.set(track.id, { amps: now, warmer: hot, ohms: ohmsOf(long, track.width, um), long });
    if (hot > board.warmer * 1.001) {
      const width = Math.ceil(widthFor(now, um, board.warmer, inner) * 20) / 20;
      problems.push({ id: `hot:${track.id}`, level: hot > 60 ? "fail" : "warn", key: hot > 300 ? "burns" : "hot", numbers: { amps: now, warmer: hot, width: track.width, need: width }, track: track.id, at: track.points[Math.floor(track.points.length / 2)], fix: { do: "width", track: track.id, width } });
    }
    if (track.width < thin - 1e-6) problems.push({ id: `thin:${track.id}`, level: "fail", key: "thin", numbers: { now: track.width, need: thin }, words: { maker: limits.name }, track: track.id, at: track.points[0], fix: { do: "width", track: track.id, width: thin } });
  }
  for (const via of board.vias) {
    const now = flowOf(via.id);
    const can = viaAmps(via.hole, board.warmer);
    if (now > can * 1.001) problems.push({ id: `via:${via.id}`, level: now > can * 2.5 ? "fail" : "warn", key: "viaAmps", numbers: { amps: now, need: can }, via: via.id, at: via.at });
  }

  // ---- Edge and holes ----
  const edge = new Set<string>();
  for (const piece of pieces) {
    if (piece.pad && waiting.has(piece.pad.item)) continue;
    const deep = insideAll(board, piece.shape);
    if (deep >= limits.edge - 1e-3 || edge.has(piece.id)) continue;
    edge.add(piece.id);
    const spot = piece.pad?.at ?? piece.via?.at ?? piece.track?.points[0] ?? (piece.shape as { a: XY }).a;
    problems.push({ id: `edge:${piece.id}`, level: "fail", key: deep < 0 ? "outside" : "edge", numbers: { now: Math.max(0, deep), need: limits.edge }, ...(piece.pad ? { pins: [piece.id] } : {}), ...(piece.track ? { track: piece.id } : {}), ...(piece.via ? { via: piece.id } : {}), at: spot, ...(board.grows ? { fix: { do: "grow" as const, mm: Math.ceil(2 * (limits.edge - deep) + 0.5) } } : {}) });
  }
  const holes = [...laid.coils.flatMap((coil) => coil.dots.map((dot) => ({ at: dot.at, r: dot.hole / 2, small: true, id: `coil:${coil.item}` }))), ...pads.filter((pad) => pad.hole).map((pad) => ({ at: pad.at, r: pad.hole / 2, small: pad.hole < 0.4, id: pad.ref })), ...board.vias.map((via) => ({ at: via.at, r: via.hole / 2, small: true, id: via.id })), ...board.holes.map((hole) => ({ at: hole.at, r: hole.across / 2, small: false, id: hole.id }))];
  for (let i = 0; i < holes.length; i += 1) for (let j = i + 1; j < holes.length; j += 1) {
    const [a, b] = [holes[i], holes[j]];
    const need = a.small && b.small ? limits.viasApart : limits.holesApart;
    const room = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) - a.r - b.r;
    if (room < need - 1e-3) problems.push({ id: `holes:${a.id}:${b.id}`, level: "fail", key: "holes", numbers: { now: Math.max(0, room), need }, at: b.at });
  }
  for (const via of board.vias) {
    if (via.hole < limits.hole - 1e-6) problems.push({ id: `drill:${via.id}`, level: "fail", key: "drill", numbers: { now: via.hole, need: limits.hole }, words: { maker: limits.name }, via: via.id, at: via.at });
    else if ((via.across - via.hole) / 2 < ring - 1e-6) problems.push({ id: `ring:${via.id}`, level: "fail", key: "ring", numbers: { now: (via.across - via.hole) / 2, need: ring }, words: { maker: limits.name }, via: via.id, at: via.at, fix: { do: "ring", via: via.id, across: Math.ceil((via.hole + 2 * ring) * 100 - 1e-6) / 100 } });
  }
  for (const coil of laid.coils) {
    const least = Math.min(...coil.dots.map((dot) => dot.hole));
    const left = Math.min(...coil.dots.map((dot) => (dot.across - dot.hole) / 2));
    const about = { parts: [coil.item], words: { maker: limits.name }, at: coil.dots[0]?.at };
    if (least < limits.hole - 1e-6) problems.push({ id: `drill:coil:${coil.item}`, level: "fail", key: "drill", numbers: { now: least, need: limits.hole }, ...about });
    else if (left < ring - 1e-6) problems.push({ id: `ring:coil:${coil.item}`, level: "fail", key: "ring", numbers: { now: left, need: ring }, ...about });
  }
  // Legs go through holes with copper around them too, and thick copper needs more of it. One finding for each part: its worst pad.
  const legRing = ringOf(board.maker, board.copper, "leg");
  const legLeast = ringLeastOf(board.maker, board.copper);
  const wound = new Set(laid.coils.map((coil) => coil.item));
  const left = ({ size, hole = 0 }: { size: XY; hole?: number }) => ({ now: (Math.min(...size) - hole) / 2, wide: (Math.max(...size) - hole) / 2 });
  /**
   * 2: too little copper. 1: a pad that is longer one way, with enough on its long sides and on its narrow ones no less than any
   * hole may have. Close legs are drawn like that everywhere, but no maker's page says how it judges them: that is a warning.
   */
  const lacks = (pad: { size: XY; hole?: number }): 0 | 1 | 2 => { const { now, wide } = left(pad); return now >= legRing - 1e-6 ? 0 : wide > now + 1e-6 && wide >= legRing - 1e-6 && now >= legLeast - 1e-6 ? 1 : 2; };
  const worst = new Map<string, { pad: PadOn; bad: 1 | 2; now: number; wide: number }>();
  for (const pad of pads) {
    // The small holes at the ends of a coil are holes between layers, and are checked with the coil above.
    if (!pad.hole || waiting.has(pad.item) || (pad.hole < 0.4 && wound.has(pad.item))) continue;
    const [bad, was] = [lacks(pad), worst.get(pad.item)];
    if (bad && (!was || bad > was.bad || (bad === was.bad && left(pad).now < was.now))) worst.set(pad.item, { pad, bad, ...left(pad) });
  }
  for (const [id, { pad, bad, now, wide }] of worst) {
    // A press helps where larger pads have room beside the other pads of the part. It is tried with the whole check, as every press is.
    const item = items.find((one) => one.id === id)!;
    const larger = ringFor(board, id) < legRing - 1e-6 ? withRing(footOf(item.feet, item.place.foot)!, legRing, padRoom(board)).pads.reduce<number>((most, one) => (one.hole ? Math.max(most, lacks(one)) : most), 0) : bad;
    const helps = larger < bad;
    problems.push({ id: `ringLeg:${id}`, level: bad === 2 ? "fail" : "warn", key: bad === 1 ? "ringOval" : helps ? "ringLeg" : "ringLegTight", parts: [id], numbers: { now, wide, need: legRing, um: board.copper }, words: { maker: limits.name }, at: pad.at, ...(helps ? { fix: { do: "legs", part: id, ring: legRing } } : {}) });
  }
  for (const hole of board.holes) {
    if (inside(board, hole.at) - hole.across / 2 < 0.5) problems.push({ id: `screwEdge:${hole.id}`, level: "fail", key: "screwEdge", at: hole.at, fix: { do: "screw", hole: hole.id } });
    for (const piece of near.find([hole.at[0], hole.at[1], hole.at[0], hole.at[1]], hole.across)) if (apart(piece.shape, { a: hole.at, b: hole.at, r: hole.across / 2 }) < 0.2) { problems.push({ id: `screw:${hole.id}`, level: "fail", key: "screw", at: hole.at, fix: { do: "screw", hole: hole.id } }); break; }
  }

  // ---- Parts that bump ----
  const boxes = items.map((item) => ({ item, boxes: solidsOf(item) }));
  for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
    const [a, b] = [boxes[i], boxes[j]];
    if (a.item.place.side !== b.item.place.side && !a.item.foot.pads.some((pad) => pad.hole) && !b.item.foot.pads.some((pad) => pad.hole)) continue;
    // The room kept free around each part may overlap a little. The parts themselves may not.
    if (a.boxes.some((p) => b.boxes.some((q) => Math.min(p[2], q[2]) - Math.max(p[0], q[0]) > 0.3 && Math.min(p[3], q[3]) - Math.max(p[1], q[1]) > 0.3))) problems.push({ id: `bump:${a.item.id}:${b.item.id}`, level: "fail", key: "bump", parts: [a.item.id, b.item.id], at: b.item.place.at, fix: { do: "place", parts: [b.item.id] } });
  }
  for (const { item, boxes: mine } of boxes) if (!item.foot.coils && !item.waiting && mine.some((box) => insideAll(board, { box }) < -0.3) && !item.foot.pads.some((_, k) => edge.has(`${item.id}.${item.foot.pads[k].pin}`))) problems.push({ id: `over:${item.id}`, level: item.foot.off ? "ok" : "warn", key: "over", parts: [item.id], at: item.place.at });
  for (const item of items) if (item.need && !item.waiting) {
    const chip = items.find((other) => other.id === item.need!.chip)!;
    const goals = pads.filter((pad) => pad.item === chip.id && pad.pin === item.need!.a);
    const mine = pads.filter((pad) => pad.item === item.id);
    const far = Math.min(...goals.flatMap((goal) => mine.map((pad) => apart(padShape(goal), padShape(pad)))));
    const most = item.need.why === "bulk" ? 25 : 8;
    if (far > most) problems.push({ id: `far:${item.id}`, level: "warn", key: "far", parts: [item.id, chip.id], numbers: { now: far, need: most }, at: item.place.at, fix: { do: "place", parts: [item.id] } });
  }

  for (const item of items) if (item.foot.coils) {
    const spec = item.part && laid.specs.get(item.id);
    if (!spec) continue;
    if (board.layers < spec.layers) problems.push({ id: `coilLayers:${item.id}`, level: "fail", key: "coilLayers", parts: [item.id], numbers: { now: board.layers, need: spec.layers }, at: item.place.at, fix: { do: "layers", layers: spec.layers } });
    if (Math.abs(board.copper - spec.copper) > 0.5) problems.push({ id: `coilCopper:${item.id}`, level: "warn", key: "coilCopper", parts: [item.id], numbers: { now: board.copper, need: spec.copper }, at: item.place.at });
    if (board.layers > 2 && Math.abs(board.inner - spec.copper) > 1) problems.push({ id: `coilInner:${item.id}`, level: "warn", key: "coilInner", parts: [item.id], numbers: { now: board.inner, need: spec.copper }, at: item.place.at });
    // Its tracks against the thinnest track, its gaps against the least gap. The one that is short is the one that is told.
    const [wide, room] = [Math.max(thin, limits.coil ?? 0), Math.max(space, limits.coil ?? 0)];
    const [now, need] = spec.track < wide - 1e-6 ? [spec.track, wide] : [spec.space, room];
    if (now < need - 1e-6) problems.push({ id: `coilFine:${item.id}`, level: spec.track < thin - 1e-6 || spec.space < space - 1e-6 ? "fail" : "warn", key: "coilFine", parts: [item.id], numbers: { now, need }, words: { maker: limits.name }, at: item.place.at });
  }

  // ---- What the maker takes ----
  const words = { maker: limits.name };
  const [w, h] = board.shape === "round" ? [board.size[0], board.size[0]] : board.size;
  if (!limits.layers.includes(board.layers)) problems.push({ id: "layers", level: "fail", key: "makerLayers", numbers: { count: board.layers }, words });
  else if (!thicknesses(board).some((mm) => Math.abs(mm - board.thick) < 0.001)) { const list = thicknesses(board); const mm = list.reduce((best, item) => (Math.abs(item - board.thick) < Math.abs(best - board.thick) ? item : best), list[0]); problems.push({ id: "thick", level: "fail", key: "makerThick", numbers: { now: board.thick, need: list[0], count: board.layers }, words, fix: { do: "thick", mm } }); }
  if (!limits.copper.includes(board.copper)) problems.push({ id: "copper", level: "fail", key: "makerCopper", numbers: { now: board.copper }, words });
  if (Math.min(w, h) < limits.smallest) problems.push({ id: "small", level: "fail", key: "makerSmall", numbers: { need: limits.smallest }, words });
  // At some makers the largest depends on the number of layers, and on how thick the board is. Then the words say so.
  const [long, short] = largestOf(board);
  if (Math.max(w, h) > long || Math.min(w, h) > short) problems.push({ id: "large", level: "fail", key: long === limits.largest[0] && short === limits.largest[1] ? "makerLarge" : "makerLargeFor", numbers: { need: long, other: short, count: board.layers }, words });
  const order = { fail: 0, warn: 1, ok: 2 };
  problems.sort((a, b) => order[a.level] - order[b.level]);
  return { problems, owner, open, tracks };
}

/** Lumps of pieces that a filled layer joins. The copper is worked out square by square, and only runs on where it is wide enough to count. */
function fillLayers(laid: Laid, netOf: (piece: Piece) => number, pieces: Piece[]): number[][] {
  const { board } = laid;
  const [W, H] = board.shape === "round" ? [board.size[0], board.size[0]] : board.size;
  const out: number[][] = [];
  for (const { layer, pin } of board.fills) {
    const net = laid.netOf.get(pin);
    if (net === undefined || layer >= board.layers) continue;
    const step = Math.max(0.2, Math.sqrt((W * H) / 200000));
    const [nx, ny] = [Math.ceil(W / step), Math.ceil(H / step)];
    const copper = new Uint8Array(nx * ny);
    for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
      const p: XY = [(x + 0.5) * step - W / 2, (y + 0.5) * step - H / 2];
      if (inside(board, p) > 0.4) copper[y * nx + x] = 1;
    }
    const clear = (shape: Shape, more: number, value: number) => {
      const [l, t, r, b] = boundsOf(shape);
      for (let y = Math.max(0, Math.floor((t - more + H / 2) / step)); y < Math.min(ny, Math.ceil((b + more + H / 2) / step)); y += 1) for (let x = Math.max(0, Math.floor((l - more + W / 2) / step)); x < Math.min(nx, Math.ceil((r + more + W / 2) / step)); x += 1) {
        const p: XY = [(x + 0.5) * step - W / 2, (y + 0.5) * step - H / 2];
        if (copper[y * nx + x] && apart({ a: p, b: p, r: 0 }, shape) < more) copper[y * nx + x] = value;
      }
    };
    for (const piece of pieces) if (piece.on(layer) && netOf(piece) !== net) clear(piece.shape, board.gap + step / 2, 0);
    for (const hole of board.holes) clear({ a: hole.at, b: hole.at, r: hole.across / 2 }, 0.4, 0);
    const others = [...pieces.filter((piece) => piece.on(layer) && netOf(piece) !== net).map((piece) => piece.shape), ...board.holes.map((hole): Shape => ({ a: hole.at, b: hole.at, r: hole.across / 2 + 0.2 }))];
    // Legs stand free, but for their bridges.
    const legs = pieces.filter((piece) => piece.pad?.hole && piece.on(layer) && netOf(piece) === net);
    for (const piece of legs) clear(piece.shape, board.gap, 0);
    // Copper that hangs together gets the same number.
    const lake = new Int32Array(nx * ny).fill(-1);
    let count = 0;
    for (let start = 0; start < copper.length; start += 1) if (copper[start] && lake[start] < 0) {
      const todo = [start];
      lake[start] = count;
      while (todo.length) { const cell = todo.pop()!; const x = cell % nx; for (const next of [x > 0 ? cell - 1 : -1, x < nx - 1 ? cell + 1 : -1, cell - nx, cell + nx]) if (next >= 0 && next < copper.length && copper[next] && lake[next] < 0) { lake[next] = count; todo.push(next); } }
      count += 1;
    }
    const joined: number[][] = Array.from({ length: count }, () => []);
    for (const piece of legs) for (const { to } of bridges(board, piece.pad!, others)) {
      const cell = Math.floor((to[1] + H / 2) / step) * nx + Math.floor((to[0] + W / 2) / step);
      if (lake[cell] >= 0 && !joined[lake[cell]].includes(piece.k)) joined[lake[cell]].push(piece.k);
    }
    for (const piece of pieces) if (piece.on(layer) && netOf(piece) === net && !piece.pad?.hole) {
      const [l, t, r, b] = boundsOf(piece.shape);
      const met = new Set<number>();
      for (let y = Math.max(0, Math.floor((t + H / 2) / step)); y < Math.min(ny, Math.ceil((b + H / 2) / step)); y += 1) for (let x = Math.max(0, Math.floor((l + W / 2) / step)); x < Math.min(nx, Math.ceil((r + W / 2) / step)); x += 1) if (lake[y * nx + x] >= 0) { const p: XY = [(x + 0.5) * step - W / 2, (y + 0.5) * step - H / 2]; if (apart({ a: p, b: p, r: 0 }, piece.shape) < step / 2) met.add(lake[y * nx + x]); }
      for (const n of met) joined[n].push(piece.k);
    }
    out.push(...joined.filter((list) => list.length > 1));
  }
  return out;
}
