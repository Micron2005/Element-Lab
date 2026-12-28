import { factorOf } from "./flat";

/** Iron that carries magnetism, and what it costs. Metres, tesla, seconds, kilograms. */
export const MU0 = 4e-7 * Math.PI;

/** How hard iron has to be pushed (amps a metre) for a field of `b` tesla. Good electrical sheet is easy to 1.5 T and full near 2. */
const EASY: [number, number][] = [[0, 0], [0.5, 60], [1, 130], [1.3, 300], [1.5, 900], [1.6, 2000], [1.7, 4500], [1.8, 9000], [1.9, 17000], [2.0, 36000], [2.1, 80000]];
/** Plain mild steel, as solenoids and magnet pots are turned from. */
const PLAIN: [number, number][] = [[0, 0], [0.5, 200], [1, 450], [1.2, 800], [1.4, 1900], [1.5, 3200], [1.6, 5400], [1.7, 9000], [1.8, 15000], [1.9, 26000], [2.0, 48000], [2.1, 95000]];
export type Iron = "sheet" | "steel";
export function push(b: number, iron: Iron = "sheet"): number {
  const line = iron === "sheet" ? EASY : PLAIN;
  const at = Math.abs(b);
  const last = line[line.length - 1];
  // Full iron is no better than air.
  if (at >= last[0]) return last[1] + (at - last[0]) / MU0;
  const k = line.findIndex(([edge]) => at < edge);
  const [[b0, h0], [b1, h1]] = [line[k - 1], line[k]];
  return h0 + ((at - b0) / (b1 - b0)) * (h1 - h0);
}

/** Watts lost in each kilogram of sheet `thin` metres thick when its field swings to `b` tesla `hertz` times a second. */
export const sheetLoss = (hertz: number, b: number, thin: number) => 0.02 * hertz * b ** 2 + ((Math.PI * thin * hertz * b) ** 2) / (6 * 5e-7 * 7650);

/**
 * Field of magnets on steel, facing iron across a gap, as waves around the ring. Exact for flat faces: `k` is how many waves fit in a metre.
 * Returns the height of wave `n` at the iron.
 */
export function waveAt(br: number, cover: number, n: number, k: number, thick: number, gap: number): number {
  const size = (4 * br * Math.sin((n * cover * Math.PI) / 2)) / (n * Math.PI);
  const a = n * k * (thick + gap);
  // sinh(x) / sinh(a), written so that large numbers do not overflow.
  const x = n * k * thick;
  return (size * Math.exp(x - a) * (1 - Math.exp(-2 * x))) / (1 - Math.exp(-2 * a));
}
/** Slots make the gap look longer than it is (Carter). */
export function longerGap(gap: number, pitch: number, open: number): number {
  const s = open / gap;
  const g = (s * s) / (5 + s);
  return gap * (pitch / Math.max(pitch * 0.3, pitch - g * gap));
}

/** How well coils that go round `span` teeth add up in their phase: 1 is perfect, 0 cannot work. */
export function windFactor(slots: number, poles: number): { factor: number; span: number } {
  const span = Math.max(1, Math.floor(slots / poles + 0.25));
  return { factor: factorOf(slots, poles, 3) * Math.abs(Math.sin((Math.PI * poles * span) / (2 * slots))), span };
}
