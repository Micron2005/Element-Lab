import { type Block, edgeOf, type Ring, sheetsOf, viewOf } from "./field";

/**
 * A flat motor without iron in its coils: magnets on one or both sides of coils that lie flat, wound or drawn on a board.
 * What a coil can do follows from how the magnets' flux through it changes as it turns, whatever the shapes are.
 */

export interface Point { x: number; y: number }
/** One turn, as a closed line, and the height it lies at. */
export interface Turn { line: Point[]; z: number }
export interface Winding {
  /** One coil, lying at angle 0. The others are the same, turned. */
  turns: Turn[];
  coils: number;
  phases: number;
  /** Copper along one coil: across the current, square metres. Strands side by side are counted in here. */
  area: number;
  /** Coils of a phase that are joined side by side instead of one after the other. */
  parallel: number;
}

/** Copper at 20 °C, and how much it rises per degree. */
const COPPER = 1.724e-8;
const PER_DEGREE = 0.00393;
export const ohmsPerMetre = (area: number, celsius = 20) => (COPPER * (1 + PER_DEGREE * (celsius - 20))) / area;

export const lengthOf = (line: Point[]) => line.reduce((sum, a, k) => { const b = line[(k + 1) % line.length]; return sum + Math.hypot(b.x - a.x, b.y - a.y); }, 0);

export interface Flat { rings: Ring[]; winding: Winding }
export interface FlatResult {
  /** Volts per radian per second in one phase, at the top of the wave. */
  ke: number;
  /** How much of the wave is not a clean sine, as a share. */
  rough: number;
  /** The same as `ke`, but at the very top of the real wave, which can be flatter than a sine. */
  top: number;
  /** One phase, 20 °C. */
  ohms: number;
  /** Copper in one coil. */
  metres: number;
  turns: number;
  /** The field the copper passes through when the middle of a magnet is over it, averaged over all the copper. */
  tesla: number;
  /** The strongest field anywhere in the coils. */
  peak: number;
  /** How far the field swings at the copper as the magnets pass, averaged over the copper by its square: what heats it. As large as `tesla` for a clean wave. */
  swing: number;
  /** What two rings of magnets that face each other pull with, newtons. Nothing for one ring. */
  pull: number;
  /** Flux linked with one coil against the angle, over one pair of poles. */
  wave: number[];
}

const inside = (line: Point[], x: number, y: number) => {
  let yes = false;
  for (let i = 0, k = line.length - 1; i < line.length; k = i, i += 1) {
    const [a, b] = [line[i], line[k]];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) yes = !yes;
  }
  return yes;
};

/** Flux passes a little easier through a magnet than through air. */
const EASE = 1.05;

/** `steps` angles over one pair of poles, `rows` radii. */
export function solveFlat({ rings: asMade, winding }: Flat, steps = 96, rows = 28, levels = 5): FlatResult {
  const rings = asMade.map((ring) => ({ ...ring, thick: ring.thick / EASE }));
  const { poles } = rings[0];
  const pairs = poles / 2;
  const reach = winding.turns.flatMap((turn) => turn.line.map((p) => Math.hypot(p.x, p.y)));
  const far = Math.max(...reach);
  const near = winding.turns.some((turn) => inside(turn.line, 0, 0)) ? 0 : Math.min(...winding.turns.flatMap((turn) => turn.line.map((a, k) => distance(a, turn.line[(k + 1) % turn.line.length]))));
  const heights = [...new Set(winding.turns.map((turn) => turn.z))].sort((a, b) => a - b);
  // The field changes smoothly with height, so a few levels do for many layers.
  const [low, high] = [heights[0], heights[heights.length - 1]];
  const zs = heights.length <= levels ? heights : Array.from({ length: levels }, (_, k) => low + ((high - low) * k) / (levels - 1));
  const turnsAt = (z: number) => winding.turns.map((turn) => {
    if (zs === heights || zs.length === 1) return turn.z === z ? 1 : 0;
    const gap = (high - low) / (levels - 1);
    return Math.max(0, 1 - Math.abs(turn.z - z) / gap);
  });
  const whole = steps * pairs;
  const step = (2 * Math.PI) / whole;
  const wave = new Array<number>(steps).fill(0);
  let [peak, copper, passed, swung] = [0, 0, 0, 0];
  const cut = rings.map(cutOf);
  // With steel on both sides each ring sees itself in both.
  const steel = rings.length === 2 && rings.every((ring) => ring.steel);
  const sheets = rings.map((ring, n) => (steel ? imagesIn(ring, rings[1 - n]) : sheetsOf([ring])));
  for (const z of zs) {
    const weight = turnsAt(z);
    const some = winding.turns.filter((_, k) => weight[k] > 0);
    const weights = weight.filter((w) => w > 0);
    if (!some.length) continue;
    // How much copper lies at each distance from the shaft: the field there is the one the copper is in.
    const lengths = new Float64Array(rows);
    some.forEach((turn, i) => turn.line.forEach((a, k) => {
      const b = turn.line[(k + 1) % turn.line.length];
      const at = Math.hypot((a.x + b.x) / 2, (a.y + b.y) / 2);
      lengths[Math.max(0, Math.min(rows - 1, Math.floor(((at - near) / (far - near || 1)) * rows)))] += weights[i] * Math.hypot(b.x - a.x, b.y - a.y);
    }));
    for (let row = 0; row < rows; row += 1) {
      const r = near + ((far - near) * (row + 0.5)) / rows;
      const cell = r * ((far - near) / rows) * step;
      // How many turns go round each place.
      const count = new Float64Array(whole);
      for (let k = 0; k < whole; k += 1) {
        const angle = k * step;
        const [x, y] = [r * Math.cos(angle), r * Math.sin(angle)];
        some.forEach((turn, i) => { if (inside(turn.line, x, y)) count[k] += weights[i]; });
      }
      const field = rowOfField(rings, cut, sheets, r, z, steps, pairs);
      let [most, squares] = [0, 0];
      for (const b of field) { most = Math.max(most, Math.abs(b)); squares += b * b; }
      peak = Math.max(peak, most);
      copper += lengths[row];
      passed += lengths[row] * most;
      swung += (lengths[row] * 2 * squares) / steps;
      for (let shift = 0; shift < steps; shift += 1) {
        let sum = 0;
        for (let k = 0; k < whole; k += 1) if (count[k]) sum += count[k] * field[(((k - shift) % steps) + steps) % steps];
        wave[shift] += sum * cell;
      }
    }
  }
  const perPhase = winding.coils / winding.phases;
  const turnsInRow = perPhase / winding.parallel;
  const [top, rest] = harmonics(wave);
  const spread = factorOf(winding.coils, poles, winding.phases);
  const metres = winding.turns.reduce((sum, turn) => sum + lengthOf(turn.line), 0);
  return { ke: top * pairs * turnsInRow * spread, rough: rest / top, top: steepest(wave) * pairs * turnsInRow * spread, ohms: (ohmsPerMetre(winding.area) * metres * turnsInRow) / winding.parallel, metres, turns: winding.turns.length, tesla: copper > 0 ? passed / copper : 0, peak, swing: copper > 0 ? Math.sqrt(swung / copper) : 0, pull: pullOf(rings, cut, sheets, steps, pairs), wave };
}
const MU0 = 4e-7 * Math.PI;
/**
 * What two rings that face each other pull with: the field through the plane half way between them, squared, over 2 µ0, summed over
 * that plane (Maxwell). Half way the field goes straight across, so nothing else counts. It can never be more than the magnets' own
 * strength squared over 2 µ0 on the area of their ends.
 */
function pullOf(rings: Ring[], cut: Cut[], sheets: { z: number; strength: number }[][], steps: number, pairs: number, rows = 24): number {
  if (rings.length !== 2) return 0;
  const { magnet } = rings[0];
  const [inner, outer] = magnet.shape === "arc" ? [magnet.inner!, magnet.outer!] : magnet.shape === "disc" ? [magnet.at! - magnet.across! / 2, magnet.at! + magnet.across! / 2] : [magnet.at! - magnet.long! / 2, Math.hypot(magnet.at! + magnet.long! / 2, magnet.wide! / 2)];
  const apart = Math.abs(rings[1].face - rings[0].face);
  const [from, to] = [Math.max(0, inner - 2 * apart), outer + 2 * apart];
  let sum = 0;
  for (let row = 0; row < rows; row += 1) {
    const r = from + ((to - from) * (row + 0.5)) / rows;
    let squares = 0;
    for (const b of rowOfField(rings, cut, sheets, r, (rings[0].face + rings[1].face) / 2, steps, pairs)) squares += b * b;
    sum += (squares / steps) * 2 * Math.PI * r * ((to - from) / rows);
  }
  return sum / (2 * MU0);
}
const distance = (a: Point, b: Point) => {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const along = Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + dx * along, a.y + dy * along);
};
function imagesIn(ring: Ring, other: Ring) {
  // Only the first ring's own magnets, between both steels.
  const ghost: Ring = { ...other, br: 0 };
  return sheetsOf([ring, ghost], 12);
}
/** The edge of a magnet's end, finely for places close to it and coarsely for those far off, and how wide it is. */
interface Cut { near: Float64Array; far: Float64Array; size: number }
const cutOf = (ring: Ring): Cut => {
  const near = edgeOf(ring.magnet);
  let twice = 0;
  for (let k = 0, n = near.length / 2; k < n; k += 1) { const next = (k + 1) % n; twice += near[2 * k] * near[2 * next + 1] - near[2 * next] * near[2 * k + 1]; }
  return { near, far: edgeOf(ring.magnet, 12), size: Math.sqrt(Math.abs(twice) / 2) };
};
/**
 * Field round one circle over one pair of poles. It is the same on both sides of a magnet's middle, and repeats itself with the sign turned
 * after each pole, so a quarter is enough. Magnets that take turns cancel each other further away, so sheets more than three poles off
 * count for nothing, and from half a pole off a coarse cut does.
 */
function rowOfField(rings: Ring[], cut: Cut[], sheets: { z: number; strength: number }[][], r: number, z: number, steps: number, pairs: number): Float64Array {
  const out = new Float64Array(steps);
  const [half, quarter] = [steps / 2, steps / 4];
  const pole = (Math.PI * r) / pairs;
  const angles = Array.from({ length: quarter + 1 }, (_, k) => (k * 2 * Math.PI) / (steps * pairs));
  const sums = new Float64Array(quarter + 1);
  rings.forEach((ring, n) => {
    const { size } = cut[n];
    const wide = Math.max(pole, size);
    for (const sheet of sheets[n]) {
      const h = z - sheet.z;
      if (Math.abs(h) > 3 * wide) continue;
      // How much of the view the end of each magnet fills from here: right however close the place is to it.
      const edge = Math.abs(h) > size ? cut[n].far : cut[n].near;
      const scale = sheet.strength / (4 * Math.PI);
      for (let k = 0; k < ring.poles; k += 1) {
        const middle = (2 * Math.PI * k) / ring.poles;
        for (let a = 0; a <= quarter; a += 1) sums[a] += (k % 2 ? -1 : 1) * scale * viewOf(edge, r * Math.cos(angles[a] - middle), r * Math.sin(angles[a] - middle), h);
      }
    }
  });
  for (let a = 0; a <= quarter; a += 1) {
    out[a] = sums[a];
    out[(steps - a) % steps] = sums[a];
    out[half - a] = -sums[a];
    out[(half + a) % steps] = -sums[a];
  }
  return out;
}
const steepest = (wave: number[]) => Math.max(...wave.map((_, k) => Math.abs(wave[(k + 1) % wave.length] - wave[(k + wave.length - 1) % wave.length]) / ((4 * Math.PI) / wave.length)));
function harmonics(wave: number[]): [first: number, rest: number] {
  const size = (n: number) => {
    let [c, s] = [0, 0];
    wave.forEach((v, k) => { const angle = (2 * Math.PI * n * k) / wave.length; c += v * Math.cos(angle); s += v * Math.sin(angle); });
    return (2 * Math.hypot(c, s)) / wave.length;
  };
  let rest = 0;
  for (let n = 3; n < 12; n += 2) rest += (n * size(n)) ** 2;
  return [size(1), Math.sqrt(rest)];
}
/** 0 when these numbers of coils and poles do not go together. Coils of one phase do not all see the same pole at the same moment. This is what is left of their sum. */
export function factorOf(coils: number, poles: number, phases: number): number {
  const angles = Array.from({ length: coils }, (_, k) => (k * poles * Math.PI) / coils);
  let [c, s, n] = [0, 0, 0];
  // Counted in whole numbers: many coils sit right between two phases, and must all fall to the same side.
  for (const [k, angle] of angles.entries()) {
    // Into which phase it goes, turned round where that fits better.
    const place = Math.floor((2 * k * poles * phases + coils) / (2 * coils)) % (2 * phases);
    if (place % phases) continue;
    const sign = place ? -1 : 1;
    c += sign * Math.cos(angle);
    s += sign * Math.sin(angle);
    n += 1;
  }
  // Each phase must get its share of the coils, or some never pull at the right moment.
  return n === coils / phases ? Math.hypot(c, s) / n : 0;
}

// ---- Coil shapes ---------------------------------------------------------------------------------------------------------

/** A line round a shape, a bit further in each time. */
export type Outline = { shape: "round"; across: number; at: number } | { shape: "wedge"; inner: number; outer: number; span: number; /** Kept free along the sides. */ side?: number } | { shape: "box"; long: number; wide: number; at: number; round?: number };
export function lineAt(outline: Outline, inwards: number): Point[] | null {
  if (outline.shape === "round") {
    const r = outline.across / 2 - inwards;
    return r <= 0 ? null : Array.from({ length: 40 }, (_, k) => ({ x: outline.at + r * Math.cos((k * Math.PI) / 20), y: r * Math.sin((k * Math.PI) / 20) }));
  }
  if (outline.shape === "box") {
    const [l, w] = [outline.long / 2 - inwards, outline.wide / 2 - inwards];
    if (l <= 0 || w <= 0) return null;
    const r = Math.min(l, w, Math.max(0, (outline.round ?? 0) - inwards));
    const corner = (x: number, y: number, from: number) => Array.from({ length: 6 }, (_, k) => ({ x: outline.at + x + r * Math.cos(from + (k * Math.PI) / 10), y: y + r * Math.sin(from + (k * Math.PI) / 10) }));
    return [...corner(l - r, w - r, 0), ...corner(r - l, w - r, Math.PI / 2), ...corner(r - l, r - w, Math.PI), ...corner(l - r, r - w, 1.5 * Math.PI)];
  }
  const side = (outline.side ?? 0) + inwards;
  const [a, b] = [outline.inner + inwards, outline.outer - inwards];
  const half = outline.span / 2;
  // The sides stay the same distance from the edge of the wedge.
  const angleAt = (r: number) => half - Math.asin(Math.min(1, side / r));
  const from = Math.max(a, side / Math.sin(half) + 1e-9);
  if (b <= from || angleAt(b) <= 0) return null;
  const [wide, narrow] = [angleAt(b), Math.max(0, angleAt(from))];
  const arc = (r: number, x: number, y: number) => Array.from({ length: 9 }, (_, k) => { const angle = x + ((y - x) * k) / 8; return { x: r * Math.cos(angle), y: r * Math.sin(angle) }; });
  return [...arc(b, -wide, wide), ...arc(from, narrow, -narrow)];
}
/** Track after track inwards, on every layer. */
export function drawn(outline: Outline, { track, gap, most = Infinity, heights }: { track: number; gap: number; most?: number; heights: number[] }): Turn[] {
  const lines: Point[][] = [];
  for (let k = 0; k < most; k += 1) {
    const line = lineAt(outline, track / 2 + k * (track + gap));
    if (!line) break;
    lines.push(line);
  }
  return heights.flatMap((z) => lines.map((line) => ({ line, z })));
}
/** Wire wound in a bundle: turns spread evenly over its width and thickness. */
export function wound(outline: Outline, { turns, width, thick, middle, rows = 6 }: { turns: number; width: number; thick: number; middle: number; rows?: number }): { turns: Turn[]; each: number } {
  const lines = Array.from({ length: rows }, (_, k) => lineAt(outline, (width * (k + 0.5)) / rows)).filter((line) => line !== null);
  const zs = [-1, 0, 1].map((k) => middle + (k * thick) / 3);
  return { turns: zs.flatMap((z) => lines.map((line) => ({ line, z }))), each: turns / (3 * lines.length) };
}
export type { Block, Ring };
