import { type Block, pieces, type Ring, sheetsOf } from "./field";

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
  /** One phase, 20 °C. */
  ohms: number;
  /** Copper in one coil. */
  metres: number;
  turns: number;
  /** Strongest field through the middle of the coils. */
  tesla: number;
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

/** `steps` angles over one pair of poles, `rows` radii. */
export function solveFlat({ rings, winding }: Flat, steps = 96, rows = 28, levels = 5): FlatResult {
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
  let tesla = 0;
  const cut = rings.map((ring) => pieces(ring.magnet));
  // With steel on both sides each ring sees itself in both.
  const steel = rings.length === 2 && rings.every((ring) => ring.steel);
  const sheets = rings.map((ring, n) => (steel ? imagesIn(ring, rings[1 - n]) : sheetsOf([ring])));
  for (const z of zs) {
    const weight = turnsAt(z);
    const some = winding.turns.filter((_, k) => weight[k] > 0);
    const weights = weight.filter((w) => w > 0);
    if (!some.length) continue;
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
      for (const b of field) tesla = Math.max(tesla, Math.abs(b));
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
  return { ke: top * pairs * turnsInRow * spread, rough: rest / top, ohms: (ohmsPerMetre(winding.area) * metres * turnsInRow) / winding.parallel, metres, turns: winding.turns.length, tesla, wave };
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
/** Field round one circle over one pair of poles. It repeats itself with the sign turned after each pole. */
function rowOfField(rings: Ring[], cut: Float64Array[], sheets: { z: number; strength: number }[][], r: number, z: number, steps: number, pairs: number): Float64Array {
  const out = new Float64Array(steps);
  const half = steps / 2;
  for (let k = 0; k < half; k += 1) {
    const angle = (k * 2 * Math.PI) / (steps * pairs);
    let sum = 0;
    rings.forEach((ring, n) => {
      const bits = cut[n];
      for (let pole = 0; pole < ring.poles; pole += 1) {
        const turned = angle - (2 * Math.PI * pole) / ring.poles;
        const [x, y] = [r * Math.cos(turned), r * Math.sin(turned)];
        const sign = pole % 2 ? -1 : 1;
        for (const sheet of sheets[n]) {
          const h = z - sheet.z;
          let part = 0;
          for (let i = 0; i < bits.length; i += 3) {
            const [dx, dy] = [x - bits[i], y - bits[i + 1]];
            const d = dx * dx + dy * dy + h * h;
            part += bits[i + 2] / (d * Math.sqrt(d));
          }
          sum += (sign * sheet.strength * h * part) / (4 * Math.PI);
        }
      }
    });
    out[k] = sum;
    out[k + half] = -sum;
  }
  return out;
}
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
/** Coils of one phase do not all see the same pole at the same moment. This is what is left of their sum. */
export function factorOf(coils: number, poles: number, phases: number): number {
  const angles = Array.from({ length: coils }, (_, k) => (k * poles * Math.PI) / coils);
  const sector = Math.PI / phases;
  let [c, s, n] = [0, 0, 0];
  for (const angle of angles) {
    // Into which phase it goes, turned round where that fits better.
    const place = ((Math.round(angle / sector) % (2 * phases)) + 2 * phases) % (2 * phases);
    if (place % phases) continue;
    const sign = place ? -1 : 1;
    c += sign * Math.cos(angle);
    s += sign * Math.sin(angle);
    n += 1;
  }
  return n ? Math.hypot(c, s) / n : 0;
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
