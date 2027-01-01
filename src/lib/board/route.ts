import { newId, widthFor } from "./heat";
import { boundsOf, inside, padShape, toLine, type Shape } from "./geometry";
import { padOnLayer, type Laid, type PadOn } from "./netlist";
import { leastGap, leastTrack, ringOf } from "./makers";
import { middleLayer, type Track, type Via, type XY } from "./types";

export interface Routed {
  tracks: Track[];
  vias: Via[];
  /** Pins that could not be joined. */
  open: string[];
}
export interface Kept { tracks: { track: Track; net: number }[]; vias: { via: Via; net: number }[] }
/** Copper stays this far from the edge and from screw holes. */
export const EDGE = 0.4;
const HOLES_APART = 0.5;

const far = (p: XY, shape: Shape): number => {
  if ("box" in shape) { const [dx, dy] = [Math.max(shape.box[0] - p[0], p[0] - shape.box[2]), Math.max(shape.box[1] - p[1], p[1] - shape.box[3])]; return dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy); }
  return toLine(p, shape.a, shape.b) - shape.r;
};

/** A queue that always gives the cheapest first. */
class Queue {
  private keys: number[] = [];
  private things: number[] = [];
  get size() { return this.keys.length; }
  clear() { this.keys.length = 0; this.things.length = 0; }
  push(key: number, thing: number) {
    const { keys, things } = this;
    let k = keys.length;
    keys.push(key); things.push(thing);
    while (k > 0) { const up = (k - 1) >> 1; if (keys[up] <= key) break; keys[k] = keys[up]; things[k] = things[up]; k = up; }
    keys[k] = key; things[k] = thing;
  }
  pop(): number {
    const { keys, things } = this;
    const first = things[0];
    const key = keys.pop()!;
    const thing = things.pop()!;
    const n = keys.length;
    if (n) {
      let k = 0;
      for (;;) { let down = 2 * k + 1; if (down >= n) break; if (down + 1 < n && keys[down + 1] < keys[down]) down += 1; if (keys[down] >= key) break; keys[k] = keys[down]; things[k] = things[down]; k = down; }
      keys[k] = key; things[k] = thing;
    }
    return first;
  }
}

/** Width each net wants for its current. */
export function wantedWidth(laid: Laid, amps: (net: number) => number): (net: number) => number {
  const { board } = laid;
  // Inner copper is thinner and keeps its heat, so tracks that may go inside are made for that.
  return (net) => { const need = widthFor(amps(net), board.copper, board.warmer); return Math.min(8, Math.max(board.width, need > board.width ? Math.ceil(need * 1.1 * 20) / 20 : 0)); };
}

/**
 * Draws the tracks. All nets are drawn first, even across each other, and then again and again while places that several want become dearer,
 * until each has its own way (the "PathFinder" method). What still cannot be joined is left open and named.
 */
export function route(laid: Laid, amps: (net: number) => number = () => 0, { kept = { tracks: [], vias: [] }, end = Infinity }: { kept?: Kept; end?: number } = {}): Routed {
  const { pads, nets } = laid;
  // What is drawn here is never thinner or closer than the maker etches in this copper, whatever the board asks for.
  const board = { ...laid.board, width: Math.max(laid.board.width, leastTrack(laid.board.maker, laid.board.copper)), gap: Math.max(laid.board.gap, leastGap(laid.board.maker, laid.board.copper)) };
  const [W, H] = board.shape === "round" ? [board.size[0], board.size[0]] : board.size;
  const fine = pads.some((pad) => !pad.hole && Math.min(...pad.size) < 0.3) ? 0.1 : pads.some((pad) => !pad.hole && Math.min(...pad.size) < 0.55) ? 0.125 : laid.coils.length ? Math.min(0.2, Math.max(0.1, board.gap / 1.5)) : 0.25;
  const step = Math.max(fine, Math.sqrt((W * H * board.layers) / 1.2e6));
  const [nx, ny] = [Math.floor(W / step) + 1, Math.floor(H / step) + 1];
  const cells = nx * ny;
  const at = (cell: number): XY => [(cell % nx) * step - W / 2, Math.floor(cell / nx) * step - H / 2];
  const cellOf = ([x, y]: XY) => Math.min(ny - 1, Math.max(0, Math.round((y + H / 2) / step))) * nx + Math.min(nx - 1, Math.max(0, Math.round((x + W / 2) / step)));
  const filled = new Map(board.fills.filter(({ layer }) => middleLayer(board, layer)).map(({ layer, pin }) => [layer, laid.netOf.get(pin) ?? -1]));
  const layers = Array.from({ length: board.layers }, (_, k) => k).filter((k) => !filled.has(k));
  const L = layers.length;
  const { gap } = board;
  const want = wantedWidth({ ...laid, board }, amps);
  // A few widths, from the thinnest to the widest any net wants.
  const wide = Math.max(board.width, ...nets.map((net, n) => (net.used ? want(n) : 0)));
  const widths = [...new Set([board.width, ...[0.4, 0.7, 1.2, 2, 3.2, 5].filter((w) => w > board.width * 1.3 && w < wide * 0.8), wide].map((w) => Math.round(w * 100) / 100))];
  const K = widths.length;
  // Some makers want more copper around a hole in thick copper than the smallest hole here would get.
  const ringed = (hole: number, across: number) => Math.max(across, Math.ceil((hole + 2 * ringOf(board.maker, board.copper)) * 20 - 1e-6) / 20);
  const viaOf = (net: number) => { const strong = want(net) > 0.6; return strong ? { hole: 0.6, across: ringed(0.6, 1.2) } : { hole: 0.3, across: ringed(0.3, board.layers > 1 && fine < 0.12 ? 0.6 : 0.7) }; };
  const viaR = Math.max(nets.some((net, n) => net.used && want(n) > 0.6) ? ringed(0.6, 1.2) / 2 : 0.35, ringed(0.3, 0.6) / 2);
  const reach = [...widths.map((w) => w / 2), viaR];
  // Who may pass: 0 anyone, n + 1 only net n, -1 nobody. For every width, and last for vias.
  const fixed = reach.map(() => new Int32Array(cells * L));
  const claim = (kind: number, place: number, owner: number) => { const now = fixed[kind][place]; fixed[kind][place] = now === 0 || now === owner ? owner : -1; };
  const around = (box: [number, number, number, number], more: number, see: (cell: number, p: XY) => void) => {
    const [x0, x1] = [Math.max(0, Math.floor((box[0] - more + W / 2) / step)), Math.min(nx - 1, Math.ceil((box[2] + more + W / 2) / step))];
    const [y0, y1] = [Math.max(0, Math.floor((box[1] - more + H / 2) / step)), Math.min(ny - 1, Math.ceil((box[3] + more + H / 2) / step))];
    for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) see(y * nx + x, [x * step - W / 2, y * step - H / 2]);
  };
  for (let cell = 0; cell < cells; cell += 1) {
    const deep = inside(board, at(cell));
    for (let kind = 0; kind <= K; kind += 1) if (deep < reach[kind] + EDGE) for (let l = 0; l < L; l += 1) fixed[kind][l * cells + cell] = -1;
  }
  const block = (shape: Shape, on: (l: number) => boolean, owner: number, room: number) => {
    const most = Math.max(...reach) + room;
    around(boundsOf(shape), most, (cell, p) => {
      // Past a corner a slanted track comes a little nearer between two points of the grid than at either of them.
      const flat = !("box" in shape) || (p[0] >= shape.box[0] && p[0] <= shape.box[2]) || (p[1] >= shape.box[1] && p[1] <= shape.box[3]);
      const d = far(p, shape);
      for (let kind = 0; kind <= K; kind += 1) if (d < reach[kind] + room + (flat ? 0 : (step * step) / (4 * (reach[kind] + room))) - 1e-6) for (let l = 0; l < L; l += 1) if (kind === K || on(layers[l])) claim(kind, l * cells + cell, owner);
    });
  };
  for (const pad of pads) {
    const shape = padShape(pad);
    block(shape, (layer) => padOnLayer(pad, layer, board.layers), pad.net + 1, gap);
    // No via in a pad: the solder would run away through it. And drilled holes need room between them.
    around(boundsOf(shape), viaR + HOLES_APART, (cell, p) => {
      if (pad.hole ? Math.hypot(p[0] - pad.at[0], p[1] - pad.at[1]) < pad.hole / 2 + viaR / 2 + HOLES_APART : far(p, shape) < viaR + 0.05) for (let l = 0; l < L; l += 1) fixed[K][l * cells + cell] = -1;
    });
  }
  for (const hole of board.holes) block({ a: hole.at, b: hole.at, r: hole.across / 2 }, () => true, -1, Math.max(gap, EDGE));
  // Coils are in the way, but for the ends that belong to a net.
  for (const { lines, dots } of laid.coils) {
    for (const line of lines) for (let k = 1; k < line.points.length; k += 1) block({ a: line.points[k - 1], b: line.points[k], r: line.width / 2 }, (layer) => layer === line.layer, line.net < 0 ? -1 : line.net + 1, gap);
    for (const dot of dots) block({ a: dot.at, b: dot.at, r: dot.across / 2 }, () => true, -1, gap);
  }
  // What is already drawn stays.
  const segments = (track: Track): Shape[] => track.points.slice(1).map((b, k) => ({ a: track.points[k], b, r: track.width / 2 }));
  for (const { track, net } of kept.tracks) for (const shape of segments(track)) block(shape, (layer) => layer === track.layer, net + 1, gap);
  for (const { via, net } of kept.vias) { const shape: Shape = { a: via.at, b: via.at, r: via.across / 2 }; block(shape, () => true, net + 1, gap); }
  const vias: Via[] = [];
  // The metal under a chip gives its heat to the other side through a few holes.
  if (board.layers > 1) for (const pad of pads) if (!pad.hole && nets[pad.net].used && Math.min(...pad.size) >= 1.6 && laid.items.find((item) => item.id === pad.item)!.foot.hard === 3) {
    const [cx, cy] = pad.size.map((n) => Math.max(1, Math.floor((n - 0.7) / 1.2) + 1));
    for (let x = 0; x < cx; x += 1) for (let y = 0; y < cy; y += 1) {
      const spot: XY = [pad.at[0] + (x - (cx - 1) / 2) * 1.2, pad.at[1] + (y - (cy - 1) / 2) * 1.2];
      if (kept.vias.some(({ via }) => Math.hypot(via.at[0] - spot[0], via.at[1] - spot[1]) < 0.5)) continue;
      vias.push({ id: newId(), at: spot, hole: 0.3, across: ringed(0.3, 0.6) });
      block({ a: spot, b: spot, r: ringed(0.3, 0.6) / 2 }, () => true, pad.net + 1, gap);
    }
  }

  // ---- What has to be joined ----
  interface Group { cells: number[]; through: boolean; name: string }
  const groupsOf = (net: number): Group[] => {
    const mine = pads.filter((pad) => pad.net === net);
    const tracks = kept.tracks.filter((item) => item.net === net);
    const more = [...kept.vias.filter((item) => item.net === net).map(({ via }) => via), ...vias.filter((via) => mine.some((pad) => !pad.hole && far(via.at, padShape(pad)) < 0))];
    const things: { shape: Shape; on: (layer: number) => boolean; name: string; hole: boolean }[] = [
      ...mine.map((pad) => ({ shape: padShape(pad), on: (layer: number) => padOnLayer(pad, layer, board.layers), name: pad.ref, hole: pad.hole > 0 })),
      ...tracks.flatMap(({ track }) => segments(track).map((shape) => ({ shape, on: (layer: number) => layer === track.layer, name: "", hole: false }))),
      ...more.map((via) => ({ shape: { a: via.at, b: via.at, r: via.across / 2 } as Shape, on: () => true, name: "", hole: true })),
    ];
    const list = things.map((thing) => {
      const found = new Set<number>();
      around(boundsOf(thing.shape), 0, (cell, p) => { if (far(p, thing.shape) <= 1e-6) for (let l = 0; l < L; l += 1) if (thing.on(layers[l])) found.add(l * cells + cell); });
      if (!found.size) { const b = boundsOf(thing.shape); const cell = cellOf([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]); for (let l = 0; l < L; l += 1) if (thing.on(layers[l])) found.add(l * cells + cell); }
      return { cells: found, through: thing.hole, name: thing.name };
    });
    // A track that starts at the rim of a pad would stick out of it, so where there is a choice only clear places count.
    for (const thing of list) { const clear = [...thing.cells].filter((place) => fixed[0][place] === 0 || fixed[0][place] === net + 1); if (clear.length) thing.cells = new Set(clear); }
    // Things that share a spot are one already.
    const out: { cells: Set<number>; through: boolean; name: string }[] = [];
    for (const thing of list) {
      const same = out.filter((other) => [...thing.cells].some((cell) => other.cells.has(cell)));
      const one = { cells: thing.cells, through: thing.through, name: thing.name };
      for (const other of same) { for (const cell of other.cells) one.cells.add(cell); one.through ||= other.through; one.name ||= other.name; out.splice(out.indexOf(other), 1); }
      out.push(one);
    }
    return out.filter((group) => group.name || tracks.length).map((group) => ({ ...group, cells: [...group.cells] }));
  };
  const planeNets = new Set(filled.values());
  const jobs = nets.map((net, n) => ({ n, net })).filter(({ net }) => net.used).map(({ n }) => ({ n, groups: groupsOf(n), want: want(n), plane: planeNets.has(n) }))
    .filter((job) => job.groups.length > 1).sort((a, b) => b.want - a.want || spanOf(a.groups) - spanOf(b.groups));
  function spanOf(groups: Group[]): number { const list = groups.map((group) => at(group.cells[0] % cells)); return Math.max(...list.map((p) => p[0])) - Math.min(...list.map((p) => p[0])) + Math.max(...list.map((p) => p[1])) - Math.min(...list.map((p) => p[1])); }

  // ---- Finding the way ----
  const used = reach.map(() => new Uint8Array(cells * L));
  const dear = new Float32Array(cells * L);
  type Step = { place: number; kind: number };
  interface Way { steps: Step[]; viaEnd: boolean }
  const ways = new Map<number, Way[]>();
  const stamps = new Map<number, [Int32Array, Int32Array][]>();
  const rings = new Map<string, Int32Array>();
  /**
   * All places within a distance, as steps from the middle. With a slant, within that distance of the slanted piece of track to the next
   * place, (0, 0) to (1, slant): half-way along it a track is nearer to its neighbours than either end is (A14).
   */
  const ring = (radius: number, slant: -1 | 0 | 1 = 0) => {
    const key = `${slant} ${radius.toFixed(3)}`;
    let list = rings.get(key);
    if (!list) {
      const n = Math.floor(radius / step) + Math.abs(slant);
      const found: number[] = [];
      for (let y = -n; y <= n; y += 1) for (let x = -n; x <= n; x += 1) {
        const along = slant ? Math.min(1, Math.max(0, (x + slant * y) / 2)) : 0;
        if (Math.hypot(x - along, y - slant * along) * step < radius - 1e-6) found.push(x, y);
      }
      rings.set(key, (list = Int32Array.from(found)));
    }
    return list;
  };
  const stampWay = (net: number, add: boolean) => {
    if (!add) { for (const [kinds, places] of stamps.get(net) ?? []) for (let i = 0; i < places.length; i += 1) used[kinds[0]][places[i]] -= 1; stamps.delete(net); return; }
    const list: [Int32Array, Int32Array][] = [];
    for (let kind = 0; kind <= K; kind += 1) {
      const found = new Set<number>();
      const mark = (cell: number, layer: number, r: number, slant: -1 | 0 | 1 = 0) => { const list = ring(r + gap + reach[kind], slant); const [x, y] = [cell % nx, Math.floor(cell / nx)]; for (let i = 0; i < list.length; i += 2) { const [a, b] = [x + list[i], y + list[i + 1]]; if (a >= 0 && b >= 0 && a < nx && b < ny) found.add(layer * cells + b * nx + a); } };
      for (const way of ways.get(net) ?? []) way.steps.forEach((now, k) => {
        const layer = Math.floor(now.place / cells);
        const next = way.steps[k + 1];
        const via = (next && Math.floor(next.place / cells) !== layer) || (!next && way.viaEnd);
        if (via) for (let l = 0; l < L; l += 1) mark(now.place % cells, l, viaR);
        else if (kind < K) mark(now.place % cells, layer, widths[now.kind] / 2);
        else for (let l = 0; l < L; l += 1) mark(now.place % cells, l, l === layer ? widths[now.kind] / 2 : -gap - reach[kind]);
        if (kind === K && !via) mark(now.place % cells, layer, widths[now.kind] / 2);
        // A slanted piece to the next place, from its left end.
        if (next && Math.floor(next.place / cells) === layer) {
          const [a, b] = [now.place % cells, next.place % cells];
          const [left, right] = a % nx < b % nx ? [a, b] : [b, a];
          const rise = Math.floor(right / nx) - Math.floor(left / nx);
          if (right % nx - left % nx === 1 && Math.abs(rise) === 1) mark(left, layer, widths[Math.max(now.kind, next.kind)] / 2, rise as -1 | 1);
        }
      });
      const places = Int32Array.from(found);
      for (let i = 0; i < places.length; i += 1) used[kind][places[i]] += 1;
      list.push([Int32Array.of(kind), places]);
    }
    stamps.set(net, list);
  };
  const cost = new Float64Array(cells * L);
  const from = new Int32Array(cells * L);
  const kindAt = new Uint8Array(cells * L);
  const seen = new Uint32Array(cells * L);
  const done = new Uint32Array(cells * L);
  const goal = new Uint32Array(cells * L);
  let turn = 0;
  const queue = new Queue();
  const VIA = 4;
  const moves: [number, number, number][] = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  /** From any of these places to any of those, or to a spot where a hole down to a filled layer fits. */
  const search = (net: number, starts: number[], targets: number[] | null, top: number, press: number): Way | null => {
    turn += 1;
    queue.clear();
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const place of targets ?? []) { goal[place] = turn; const x = (place % cells) % nx; const y = Math.floor((place % cells) / nx); l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
    const guess = (cell: number) => { if (!targets) return 0; const x = cell % nx; const y = Math.floor(cell / nx); const dx = Math.max(0, l - x, x - r); const dy = Math.max(0, t - y, y - b); return Math.max(dx, dy) + 0.4142 * Math.min(dx, dy); };
    const hard = press === Infinity;
    // Inside the board copper is thinner and keeps its heat, so strong currents stay outside.
    const outside = widths[top] > board.width * 1.05;
    const owner = net + 1;
    const free = (kind: number, place: number) => fixed[kind][place] === 0 || fixed[kind][place] === owner;
    for (const place of starts) { if (outside && middleLayer(board, layers[Math.floor(place / cells)])) continue; cost[place] = 0; from[place] = -1; seen[place] = turn; let kind = 0; for (let k = top; k > 0; k -= 1) if (free(k, place) && !used[k][place]) { kind = k; break; } kindAt[place] = kind; queue.push(guess(place % cells), place); }
    const viaCost = (cell: number) => { let sum = 0; for (let k = 0; k < L; k += 1) { const place = k * cells + cell; if (!free(K, place)) return Infinity; if (used[K][place]) sum += hard ? Infinity : used[K][place] * press * 3 + dear[place]; } return sum; };
    while (queue.size) {
      const place = queue.pop();
      if (done[place] === turn) continue;
      done[place] = turn;
      const cell = place % cells;
      const layer = (place - cell) / cells;
      const last = (viaEnd: boolean): Way => { const steps: Step[] = []; for (let p = place; p >= 0; p = from[p]) steps.push({ place: p, kind: kindAt[p] }); return { steps: steps.reverse(), viaEnd }; };
      if (targets ? goal[place] === turn : viaCost(cell) < Infinity) return last(!targets);
      const [x, y] = [cell % nx, Math.floor(cell / nx)];
      for (const [dx, dy, long] of moves) {
        const [a, c] = [x + dx, y + dy];
        if (a < 0 || c < 0 || a >= nx || c >= ny) continue;
        const next = layer * cells + c * nx + a;
        if (done[next] === turn) continue;
        const atGoal = goal[next] === turn;
        let kind = -1;
        let clash = 0;
        for (let k = top; k >= 0; k -= 1) if (free(k, next) && !used[k][next]) { kind = k; break; }
        if (kind < 0) { if (!free(0, next) || hard) continue; kind = 0; clash = used[0][next]; }
        const slim = kind < top && !atGoal ? 1.5 * (1 - widths[kind] / widths[top]) : 0;
        // A corner costs a little, so that lines come out straight.
        const back = from[place];
        const bend = back >= 0 && place - back !== next - place ? 0.35 : 0;
        const price = cost[place] + long * (1 + slim + dear[next]) + bend + clash * press;
        if (seen[next] !== turn || price < cost[next]) { cost[next] = price; from[next] = place; kindAt[next] = kind; seen[next] = turn; queue.push(price + guess(c * nx + a), next); }
      }
      if (L > 1) {
        const down = viaCost(cell);
        if (down < Infinity) for (let k = 0; k < L; k += 1) if (k !== layer && !(outside && middleLayer(board, layers[k]))) {
          const next = k * cells + cell;
          if (done[next] === turn) continue;
          const price = cost[place] + VIA / step + down;
          if (seen[next] !== turn || price < cost[next]) { cost[next] = price; from[next] = place; kindAt[next] = kindAt[place]; seen[next] = turn; queue.push(price + guess(cell), next); }
        }
      }
    }
    return null;
  };
  const failed = new Map<number, string[]>();
  const draw = (job: (typeof jobs)[number], press: number) => {
    stampWay(job.n, false);
    ways.delete(job.n);
    failed.delete(job.n);
    let top = widths.findIndex((w) => w >= job.want - 0.006);
    if (top < 0) top = K - 1;
    const list: Way[] = [];
    const missed: string[] = [];
    if (job.plane) {
      for (const group of job.groups) if (!group.through) { const way = search(job.n, group.cells, null, top, press); if (way) list.push(way); else missed.push(group.name); }
    } else {
      const [first, ...rest] = job.groups;
      let tree = [...first.cells];
      let left = rest;
      while (left.length) {
        const way = search(job.n, tree, left.flatMap((group) => group.cells), top, press);
        if (!way) { missed.push(...left.map((group) => group.name).filter(Boolean)); break; }
        list.push(way);
        const end = way.steps[way.steps.length - 1].place;
        const hit = left.find((group) => group.cells.includes(end))!;
        left = left.filter((group) => group !== hit);
        tree = [...tree, ...hit.cells, ...way.steps.map((item) => item.place)];
      }
    }
    if (missed.length) failed.set(job.n, missed);
    ways.set(job.n, list);
    stampWay(job.n, true);
  };
  /** Places of a net's own way that another net also needs. */
  const clashes = (net: number): number[] => (ways.get(net) ?? []).flatMap((way) => way.steps.flatMap(({ place, kind }, k) => {
    const next = way.steps[k + 1];
    const via = (next && Math.floor(next.place / cells) !== Math.floor(place / cells)) || (!next && way.viaEnd);
    if (via) return Array.from({ length: L }, (_, l) => l * cells + (place % cells)).filter((p) => used[K][p] > 1);
    return used[kind][place] > 1 ? [place] : [];
  }));
  let press = 0.6 / step;
  for (let round = 0; round < 40 && Date.now() < end; round += 1) {
    let bad = 0;
    for (const job of jobs) {
      if (round > 0 && !clashes(job.n).length) continue;
      draw(job, press);
      if (Date.now() > end) break;
    }
    for (const job of jobs) { const list = clashes(job.n); if (list.length) bad += 1; for (const place of list) dear[place] = Math.min(60, dear[place] + 1.2); }
    if (!bad) break;
    press *= 1.5;
  }
  // Whoever still crosses somebody gives way, and then looks for a way round everything that is there.
  const lost: typeof jobs = [];
  for (;;) {
    const worst = jobs.map((job) => ({ job, n: clashes(job.n).length })).filter((item) => item.n > 0).sort((a, b) => b.n - a.n)[0];
    if (!worst) break;
    stampWay(worst.job.n, false);
    ways.delete(worst.job.n);
    lost.push(worst.job);
  }
  for (const job of [...lost, ...jobs.filter((item) => failed.has(item.n) && !lost.includes(item))]) draw(job, Infinity);

  // ---- From steps to lines ----
  const tracks: Track[] = [];
  for (const job of jobs) for (const way of ways.get(job.n) ?? []) {
    const via = viaOf(job.n);
    const own = pads.filter((pad) => pad.net === job.n);
    const homeOf = (place: number): PadOn | undefined => { const p = at(place % cells); const layer = layers[Math.floor(place / cells)]; return own.find((pad) => padOnLayer(pad, layer, board.layers) && (far(p, padShape(pad)) <= 1e-6 || cellOf(pad.at) === place % cells)); };
    let line: { points: XY[]; layer: number; width: number } | null = null;
    const close = () => { if (line && line.points.length > 1) tracks.push({ id: newId(), layer: line.layer, width: line.width, points: straight(line.points) }); line = null; };
    const start = way.steps.length ? homeOf(way.steps[0].place) : undefined;
    const last = way.steps[way.steps.length - 1];
    const home = last && !way.viaEnd ? homeOf(last.place) : undefined;
    const join = (pad: PadOn, place: number) => { const p = at(place % cells); if (Math.hypot(p[0] - pad.at[0], p[1] - pad.at[1]) > 1e-6) tracks.push({ id: newId(), layer: layers[Math.floor(place / cells)], width: Math.min(widths[way.steps.find((item) => item.place === place)!.kind], ...pad.size), points: [pad.at, p] }); };
    if (start) join(start, way.steps[0].place);
    way.steps.forEach((now, k) => {
      const before = way.steps[k - 1];
      if (!before) return;
      const [layer, was] = [Math.floor(now.place / cells), Math.floor(before.place / cells)];
      if (layer !== was) { close(); vias.push({ id: newId(), at: at(now.place % cells), ...via }); return; }
      const width = Math.min(widths[now.kind], widths[before.kind]);
      if (line && line.width !== width) close();
      line ??= { points: [at(before.place % cells)], layer: layers[layer], width };
      line.points.push(at(now.place % cells));
    });
    close();
    if (last && way.viaEnd) vias.push({ id: newId(), at: at(last.place % cells), ...via });
    if (home) join(home, last.place);
  }
  return { tracks, vias, open: [...failed.values()].flat() };
}
/** Leaves out points in the middle of a straight line. */
export function straight(points: XY[]): XY[] {
  return points.filter((p, k) => {
    const [a, b] = [points[k - 1], points[k + 1]];
    if (!a || !b) return true;
    return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-9;
  });
}
