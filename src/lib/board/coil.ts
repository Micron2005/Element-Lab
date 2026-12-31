import type { Foot, Pad } from "./footprints";
import { apart, boundsOf, type Shape } from "./geometry";
import type { XY } from "./types";

/** A ring of flat coils drawn on a board: the part of a motor without iron that stands still. Sizes in millimetres, copper in thousandths. */
export interface CoilSpec { out: number; hole: number; count: number; poles: number; layers: 2 | 4 | 6; track: number; space: number; copper: number; thick: number; turns: number }
export interface CoilLine { layer: number; width: number; points: XY[]; /** The pin whose net this piece still belongs to, at the ends. */ pin?: string }
export interface CoilDot { at: XY; hole: number; across: number }
export interface Coils { lines: CoilLine[]; dots: CoilDot[]; pads: Pad[]; /** Laps on each layer that fit beside the holes in the middle. */ turns: number; /** Room it needs across. */ across: number }

const R = 3;
/** Laps on one layer that the app draws at most. */
export const MOST = 400;
/** Laps at each end of a coil that the check of their distance looks at. */
const KEPT = 3;
const at = (r: number, a: number): XY => [r * Math.cos(a), r * Math.sin(a)];
const turned = ([x, y]: XY, a: number): XY => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
/** Round the ring outside the coils: holes that join layers, links between coils, and pads for the three wires. */
export const roomAround = (spec: CoilSpec) => 3.7 + Math.max(0, spec.count / 3 - 3) * 0.12;
const known = new Map<string, Coils | null>();

/** Draws all of it. Null when not even one lap fits. */
export function drawCoils(spec: CoilSpec): Coils | null {
  const key = JSON.stringify(spec);
  if (!known.has(key)) { if (known.size > 40) known.clear(); known.set(key, roomy(spec)); }
  return known.get(key)!;
}
/** Where laps step inwards they come a little closer together, so they are drawn as much further apart as that takes. */
function roomy(spec: CoilSpec): Coils | null {
  // How far apart that is depends on the shape alone, not on how many laps are wanted.
  const { laps, more } = roomFor(spec);
  return laps ? draw(spec, more) : null;
}
/** As many laps as can really be drawn, and how much further apart they have to be than the makers ask for. */
function stretch(spec: CoilSpec, whole = false): { laps: number; more: number } {
  for (let more = 1; more < 1.6; more += 0.015) {
    // Every coil has the same shape, so one of them is drawn and looked at. Of its laps, the outer and the inner few say it all: see `draw`.
    const one = draw(spec, more, whole ? "one" : "ends");
    if (!one) break;
    const enough = spec.space - 0.004;
    // The laps in the middle first: that is quick, and where laps are too close it is nearly always there too.
    if ((one.between?.(spec.space * 1.1, enough) ?? Infinity) < enough) continue;
    if (closest(one, spec.space * 1.1, enough) >= enough) return { laps: one.turns, more };
  }
  return { laps: 0, more: 1 };
}
type Sizes = Pick<CoilSpec, "out" | "hole" | "count" | "track" | "space"> & { layers: number };
const FINE = Math.PI / 90;
/** Points along an arc, at the same angles for every lap, so that laps keep their distance. */
const arc = (from: number, to: number, r: (a: number) => number): XY[] => {
  const list = [from];
  if (from < to) for (let k = Math.floor(from / FINE) + 1; k * FINE < to - 1e-9; k += 1) list.push(k * FINE); else for (let k = Math.ceil(from / FINE) - 1; k * FINE > to + 1e-9; k -= 1) list.push(k * FINE);
  return [...list.filter((a, k) => !k || Math.abs(a - to) > 1e-9), to].map((a) => at(r(a), a));
};
/** What fits into the wedge that belongs to one coil. */
function wedge({ out, hole, count, layers, track, space }: Sizes, more = 1) {
  const pitch = (track + space) * more;
  const half = Math.PI / count;
  /** Corners of the lap whose middle line lies this far inside. */
  const lapAt = (inwards: number) => {
    const side = space / 2 + inwards;
    const [far, near] = [out / 2 - inwards, Math.max(hole / 2 + inwards, side / Math.sin(half) + 1e-9)];
    const angle = (r: number) => half - Math.asin(Math.min(1, side / r));
    // Its long side runs beside the edge of the wedge. This is how far out along that edge it begins and ends.
    const along = (r: number) => Math.sqrt(Math.max(0, r * r - side * side));
    return far <= near || angle(far) <= 0 ? null : { far, near, side, wide: angle(far), narrow: Math.max(0, angle(near)), from: along(near), to: along(far) };
  };
  /** A place on the long side of a lap, so far out along the edge of the wedge and so far in from it. */
  const beside = (along: number, side: number): XY => turned([along, side], -half);
  const dot = track >= 0.4 && out > 40 ? { hole: 0.3, across: 0.6 } : { hole: 0.2, across: 0.5 };
  // Boards with more layers than this have hidden holes that share a place.
  const inMiddle = Math.min(3, Math.ceil(layers / 2));
  // The way to one hole passes the next, and a wide track needs more room there than the hole itself.
  const apartDots = Math.max(dot.across + space, dot.across / 2 + track / 2 + space, dot.hole + 0.25);
  /** Where the holes in the middle can stand, so that they and the ways to them are clear of the laps and of each other. */
  const pits = (laps: number): XY[] | null => {
    const lap = lapAt(track / 2 + laps * pitch);
    if (!lap) return null;
    const rim = [...arc(-lap.wide, lap.wide, () => lap.far), ...arc(lap.narrow, -lap.narrow, () => lap.near)];
    const last: Shape[] = rim.map((p, k) => ({ a: p, b: rim[(k + 1) % rim.length], r: track / 2 }));
    const [low, high] = [lap.near * Math.cos(lap.narrow), lap.far];
    const within = (p: XY) => { const r = Math.hypot(p[0], p[1]); return r > lap.near && r < lap.far && Math.abs(Math.atan2(p[1], p[0])) < half - Math.asin(Math.min(1, lap.side / r)); };
    const from: XY = [lap.far, 0];
    const good = (list: XY[]) => list.every((p, k) => {
      const spot: Shape = { a: p, b: p, r: dot.across / 2 };
      const way: Shape = { a: from, b: p, r: track / 2 };
      return within(p) && last.every((line) => apart(spot, line) >= space - 1e-9) && list.every((q, j) => j === k || (apart({ a: q, b: q, r: dot.across / 2 }, way) >= space - 1e-9 && Math.hypot(p[0] - q[0], p[1] - q[1]) >= apartDots - 1e-9));
    });
    const row = (tilt: number, x: number, wide: number): XY[] => Array.from({ length: inMiddle }, (_, k) => { const n = k - (inMiddle - 1) / 2; return [x - (k % 2 ? tilt : 0), n * wide * Math.sqrt(Math.max(0, apartDots ** 2 - tilt ** 2))]; });
    for (let x = high; x > low; x -= Math.max(0.05, (high - low) / 80)) for (const tilt of inMiddle === 1 ? [0] : [0, 0.4, 0.6, 0.75, 0.85]) for (const wide of inMiddle === 1 ? [1] : track > 0.7 * dot.across ? [1, 1.1, 1.3, 1.6] : [1]) { const list = row(tilt * apartDots, x, wide); if (good(list)) return list; }
    return null;
  };
  let most = 0;
  while (most < MOST && lapAt(track / 2 + (most + 1) * pitch)) most += 1;
  const fit = (wanted: number) => { for (let laps = Math.min(most, Math.round(wanted)); laps >= 1; laps -= 1) { const middle = pits(laps); if (middle) return { laps, middle }; } return null; };
  return { pitch, lapAt, beside, dot, apartDots, fit };
}
const counted = new Map<string, { laps: number; more: number }>();
function roomFor({ out, hole, count, layers, track, space }: Sizes) {
  const pairs = Math.min(3, Math.ceil(layers / 2));
  const key = [out, hole, count, pairs, track, space].join();
  let room = counted.get(key);
  // Every coil has the same shape, so any number of poles that goes with this many coils will do.
  if (!room) { if (counted.size > 500) counted.clear(); counted.set(key, (room = stretch({ out, hole, count, poles: (count * 2) / 3, layers: (pairs * 2) as CoilSpec["layers"], track, space, copper: 35, thick: 1, turns: MOST }))); }
  return room;
}
/** For the tests: the laps and the stretch found by looking at every lap, which takes seconds for a large coil, beside what is found from the ends alone. */
export const sameAsWhole = (spec: CoilSpec): { whole: { laps: number; more: number }; ends: { laps: number; more: number } } => ({ whole: stretch(spec, true), ends: stretch(spec) });
/** Laps on one layer that leave room for the holes which join the layers: just as many as are drawn on the board. */
export const lapsThatFit = (sizes: Sizes): number => roomFor(sizes).laps;
/** The room between two laps as they are drawn, in millimetres. A little more than asked for, as they step inwards. */
export const spaceAsDrawn = (sizes: Sizes): number => (sizes.track + sizes.space) * roomFor(sizes).more - sizes.track;
/**
 * `only` draws less, for the check of how close laps come: "one" is a single coil. "ends" is a single coil with its middle laps left out.
 * Every lap is the one outside it moved inwards by the same step, so the room between two middle laps is the room between any two;
 * only the first laps (leads and outer holes) and the last (holes in the middle) meet anything else. A coil of 400 laps is then
 * checked as fast as one of 8, with the same answer: `sameAsWhole` in the tests compares the two.
 */
function draw(spec: CoilSpec, more: number, only?: "one" | "ends"): (Coils & { between?: (far: number, enough: number) => number }) | null {
  const onlyFirst = only !== undefined;
  const { out, count, poles, layers, track, space } = spec;
  const { pitch, lapAt, beside, dot, apartDots, fit } = wedge(spec, more);
  const fits = fit(spec.turns);
  if (!fits) return null;
  const { laps, middle } = fits;
  const outside = layers / 2 + 1;
  const rim = out / 2 + space + dot.across / 2 + 0.05;
  const spread = apartDots / rim;
  const begins = Math.min(((outside - 1) / 2) * spread, 0.6 * lapAt(track / 2)!.wide);
  const [begin, end] = [lapAt(track / 2 + (laps - 1) * pitch)!.from, lapAt(track / 2 + laps * pitch)!.to];
  /** One lap: its outer arc, its inner arc, and the step inwards to the next. The last one ends in the middle of its outer arc. */
  const lapLine = (k: number, start: number): XY[] => {
    const now = lapAt(track / 2 + k * pitch)!;
    const from = k ? -now.wide : start;
    if (k === laps) return arc(from, 0, () => now.far);
    return [...arc(from, now.wide, () => now.far), ...arc(now.narrow, -now.narrow, () => now.near), ...(begin < end ? [beside(begin, now.side), beside(end, now.side + pitch)] : [])];
  };
  const joined = (points: XY[]) => points.filter((p, k) => !k || Math.hypot(p[0] - points[k - 1][0], p[1] - points[k - 1][1]) > 1e-6);
  const left = only === "ends" && laps > 2 * KEPT;
  /** From the outer arc at an angle to the middle of the last lap. Laps lie at a fixed distance, and step inwards along one long side, all of them over the same stretch so that they stay apart. */
  const spiral = (start: number): XY[] => {
    const points: XY[] = [];
    for (let k = 0; k <= laps; k += 1) if (!(left && k >= KEPT && k < laps - KEPT)) points.push(...lapLine(k, start));
    return joined(points);
  };
  /**
   * Least room between each of the laps left out and its neighbours, two laps at a time: every pair of pieces that the check of the whole
   * coil would compare, which are those more than three quarters of a lap apart along the line. It stops at the first that is less than `enough`.
   */
  const between = (far: number, enough: number): number => {
    let least = Infinity;
    if (!left) return least;
    for (let k = KEPT - 1; k < laps - KEPT; k += 1) {
      const points = joined([...lapLine(k, 0), ...lapLine(k + 1, 0), lapLine(k + 2, 0)[0]]);
      const turns = turnsOf(points);
      const boxes = points.slice(1).map((b, n) => { const a = points[n]; return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; });
      const reach = track + far;
      for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
        if (Math.abs(turns[i] - turns[j]) < 1.5 * Math.PI) continue;
        const [p, q] = [boxes[i], boxes[j]];
        if (p[0] - q[2] > reach || q[0] - p[2] > reach || p[1] - q[3] > reach || q[1] - p[3] > reach) continue;
        least = Math.min(least, apart({ a: points[i], b: points[i + 1], r: track / 2 }, { a: points[j], b: points[j + 1], r: track / 2 }));
        if (least < enough) return least;
      }
    }
    return least;
  };
  const outer = Array.from({ length: outside }, (_, k) => at(rim, (k - (outside - 1) / 2) * spread));
  const lines: CoilLine[] = [];
  const dots: CoilDot[] = [];
  const pads: Pad[] = [];
  const perPhase = count / R;
  const chain: { coil: number; back: boolean }[][] = [[], [], []];
  for (let coil = 0; coil < count; coil += 1) {
    // Which phase it serves, and whether it has to be wound the other way round.
    const place = ((Math.round((coil * poles * 3) / count) % 6) + 6) % 6;
    chain[({ 0: 0, 3: 0, 2: 1, 5: 1, 4: 2, 1: 2 } as Record<number, number>)[place]].push({ coil, back: place % 2 === 1 });
  }
  if (chain.some((list) => list.length !== perPhase)) return null;
  const names = ["a", "b", "c"];
  for (let phase = 0; phase < (onlyFirst ? 1 : R); phase += 1) chain[phase].forEach(({ coil, back }, n) => {
    if (onlyFirst && n) return;
    const angle = (2 * Math.PI * coil) / count;
    const before = n === 0 ? names[phase] : `~${names[phase]}${n}`;
    const after = n === perPhase - 1 ? "~star" : `~${names[phase]}${n + 1}`;
    const [first, last] = back ? [after, before] : [before, after];
    for (let layer = 0; layer < layers; layer += 1) {
      const inwards = layer % 2 === 0;
      const slot = inwards ? layer / 2 : (layer + 1) / 2;
      const lead = outer[slot];
      // The first lap starts, and the last one ends, right below its hole, so that the way there passes no other.
      const turn = Math.min(begins, Math.max(-begins, (slot - (outside - 1) / 2) * spread));
      // Going out again it runs the same way round, which is the mirror image walked backwards.
      const path = inwards ? spiral(turn) : spiral(-turn).map(([x, y]): XY => [x, -y]).reverse();
      const pit = middle[(layer - (layer % 2)) / 2];
      // The way from the last lap to its hole must not cross that lap.
      const ends = inwards ? [lead, ...path, pit] : [pit, ...path, lead];
      const points = ends.map((p) => turned(p, angle));
      const pin = layer === 0 ? first : layer === layers - 1 ? last : undefined;
      if (inwards) { lines.push({ layer, width: track, points: points.slice(0, 2), pin }, { layer, width: track, points: points.slice(1) }); }
      else lines.push({ layer, width: track, points: points.slice(0, -1) }, { layer, width: track, points: points.slice(-2), pin });
    }
    middle.forEach((p) => dots.push({ at: turned(p, angle), ...dot }));
    outer.forEach((p, k) => {
      const spot = turned(p, angle);
      if (k === 0 || k === outside - 1) pads.push({ pin: k === 0 ? first : last, at: spot, size: [dot.across, dot.across], round: true, hole: dot.hole });
      else dots.push({ at: spot, ...dot });
    });
  });
  // Pads for three wires, between two coils where there are no holes.
  const far = out / 2 + 2.45;
  if (!onlyFirst) names.forEach((pin, k) => { const a = (2 * Math.PI * (Math.round((k * count) / 3) + 0.5)) / count; pads.push({ pin, at: at(far, a), size: [1.6, 1.6], round: true, hole: 0.8 }); });
  return { lines, dots, pads, turns: laps, across: out + 2 * roomAround(spec), ...(left ? { between } : {}) };
}
/** Whether two pieces of one line are less than three quarters of a lap from each other, seen from the middle of that lap. */
const alongside = (turns: number[], a: number, b: number) => Math.abs(turns[a] - turns[b]) < 1.5 * Math.PI;
/** How far a line has turned by each of its pieces. */
function turnsOf(points: XY[]): number[] {
  const list = [0];
  for (let k = 0; k + 2 < points.length; k += 1) {
    const [p, q, r] = [points[k], points[k + 1], points[k + 2]];
    list.push(list[k] + Math.atan2((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]), (q[0] - p[0]) * (r[0] - q[0]) + (q[1] - p[1]) * (r[1] - q[1])));
  }
  return list;
}
/** Least room between two laps, or a lap and a hole, that are not joined. For the check. It looks no further than `far`, and no longer than until it finds less than `enough`. */
export function closest(coils: Coils, far = 1, enough = -Infinity): number {
  const turns = coils.lines.map((line) => turnsOf(line.points));
  const list = coils.lines.flatMap((line, n) => line.points.slice(1).map((b, k) => ({ lap: k, shape: { a: line.points[k], b, r: line.width / 2 } as Shape, layer: line.layer, line: n })));
  const dots = [...coils.dots, ...coils.pads.filter((pad) => pad.hole !== 0.8).map((pad) => ({ at: pad.at, across: pad.size[0] }))].map((dot, n) => ({ shape: { a: dot.at, b: dot.at, r: dot.across / 2 } as Shape, layer: -1, line: -1 - n, lap: 0 }));
  const all = [...list, ...dots];
  // Sorted into squares, so that only neighbours are compared. How big the squares are changes only how long that takes: very small ones cost more to fill than they save, and a wide track fills many of them.
  const step = Math.max(Math.min(1.5, Math.max(0.6, 3 * far)), ...coils.lines.map((line) => line.width));
  // One sheet of squares for each layer, and one for the holes, which go through all of them. Lines on different layers never meet.
  const sheets = new Map<number, Map<number, number[]>>();
  const sheet = (layer: number) => { let cells = sheets.get(layer); if (!cells) sheets.set(layer, (cells = new Map())); return cells; };
  // A long slanted line would lie in every square of the box around it, tens of thousands of them. It is sorted in piece by piece instead: the same neighbours are found, far sooner.
  const pieces = (shape: Shape): [number, number, number, number][] => {
    if (!("a" in shape)) return [boundsOf(shape)];
    const n = Math.max(1, Math.ceil(Math.hypot(shape.b[0] - shape.a[0], shape.b[1] - shape.a[1]) / (4 * step)));
    if (n === 1) return [boundsOf(shape)];
    return Array.from({ length: n }, (_, k) => { const [u, v] = [k / n, (k + 1) / n]; const at = (t: number): XY => [shape.a[0] + (shape.b[0] - shape.a[0]) * t, shape.a[1] + (shape.b[1] - shape.a[1]) * t]; return boundsOf({ a: at(u), b: at(v), r: shape.r }); });
  };
  const boxes = all.map((item) => pieces(item.shape));
  boxes.forEach((parts, n) => {
    const cells = sheet(all[n].layer);
    for (const [l, t, r, b] of parts) for (let x = Math.floor(l / step); x <= Math.floor(r / step); x += 1) for (let y = Math.floor(t / step); y <= Math.floor(b / step); y += 1) {
      const key = (x + 32768) * 65536 + y + 32768;
      const held = cells.get(key);
      if (!held) cells.set(key, [n]); else if (held[held.length - 1] !== n) held.push(n);
    }
  });
  /** Everything in the squares within `far` of this one, each of them once. */
  const seen = new Int32Array(all.length).fill(-1);
  const around = (n: number): number[] => {
    const found: number[] = [];
    const where = all[n].layer < 0 ? [...sheets.values()] : [sheets.get(all[n].layer)!, ...(sheets.has(-1) ? [sheets.get(-1)!] : [])];
    for (const [l, t, r, b] of boxes[n]) for (let x = Math.floor((l - far) / step); x <= Math.floor((r + far) / step); x += 1) for (let y = Math.floor((t - far) / step); y <= Math.floor((b + far) / step); y += 1) {
      const key = (x + 32768) * 65536 + y + 32768;
      for (const cells of where) { const held = cells.get(key); if (held) for (const other of held) if (seen[other] !== n) { seen[other] = n; found.push(other); } }
    }
    return found;
  };
  const ends = new Map<number, string[]>();
  const spot = (p: XY) => p.map((n) => n.toFixed(5)).join();
  coils.lines.forEach((line, n) => ends.set(n, [spot(line.points[0]), spot(line.points[line.points.length - 1])]));
  let least = Infinity;
  for (let n = 0; n < all.length; n += 1) for (const other of around(n)) {
    const [p, q] = [all[n], all[other]];
    if (p === q || (p.layer >= 0 && q.layer >= 0 && p.layer !== q.layer)) continue;
    // The two sides of one lap may meet in the tip of a narrow coil. Only another lap must stay away.
    if (p.line === q.line && alongside(turns[p.line], p.lap, q.lap)) continue;
    // A line and the hole it ends in, and a lead and the lap it goes on as.
    const close = (e: XY, shape: Shape) => "a" in shape && Math.min(Math.hypot(e[0] - shape.a[0], e[1] - shape.a[1]), Math.hypot(e[0] - shape.b[0], e[1] - shape.b[1])) < Math.max(6 * Math.min(shape.r, (p.shape as { r: number }).r), Math.min(0.6, 1.5 * far));
    const touch = p.line >= 0 && q.line >= 0 ? Math.abs(p.line - q.line) === 1 && ends.get(p.line)!.some((end) => { const e = end.split(",").map(Number) as XY; return ends.get(q.line)!.includes(end) && close(e, p.shape) && close(e, q.shape); })
      : p.line < 0 && q.line >= 0 ? "a" in p.shape && ends.get(q.line)!.includes(spot(p.shape.a)) : q.line < 0 && p.line >= 0 ? "a" in q.shape && ends.get(p.line)!.includes(spot(q.shape.a)) : false;
    if (touch) continue;
    least = Math.min(least, apart(p.shape, q.shape));
    if (least < enough) return least;
  }
  return least;
}
export function coilFoot(spec: CoilSpec): Foot | null {
  const made = drawCoils(spec);
  if (!made) return null;
  const r = made.across / 2;
  return { id: "coils", label: "", pads: made.pads, body: [-spec.out / 2, -spec.out / 2, spec.out / 2, spec.out / 2], roundBody: true, solid: [[-r, -r, r, r]], tall: 0, hard: 1, coils: made };
}
