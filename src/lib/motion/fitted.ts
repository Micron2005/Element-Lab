/** How a real one differs from the sums, as shares. What was not measured is left out. */
export interface Fit {
  /** The shape it was measured on. */
  of: string;
  /** How hard it grips for each amp (an engine: how well it breathes), its wire, its rubbing, and how fast heat leaves. */
  flux?: number;
  ohms?: number;
  drag?: number;
  cool?: number;
  /** How far off force can still be for the one that was measured. */
  off: number;
  /** What cooled it when it was measured. */
  air?: string;
}
/** Set apart from the shape: changing these does not make it another motor. */
const LOOSE = new Set(["fit", "volts", "limit", "cooling", "tank"]);
export function shapeKey(own: object): string {
  const text = Object.entries(own).filter(([key]) => !LOOSE.has(key)).sort(([x], [y]) => (x < y ? -1 : 1)).map(([key, value]) => `${key}:${value}`).join(",");
  let hash = 5381;
  for (let k = 0; k < text.length; k += 1) hash = (Math.imul(hash, 33) ^ text.charCodeAt(k)) >>> 0;
  return hash.toString(36);
}
interface Own { fit?: Fit; cooling?: string }
/** How far off force can be: little for the very one that was measured, and somewhat more once it is changed. */
export const forceSure = (own: Own, usual: number): number => (own.fit?.flux === undefined ? usual : shapeKey(own) === own.fit.of ? own.fit.off : Math.min(usual, Math.max(own.fit.off, usual / 2)));
export const heatSure = (own: Own, usual: number): number => (own.fit?.cool === undefined ? usual : shapeKey(own) === own.fit.of && own.cooling === own.fit.air ? 0.12 : 0.2);
const LIMITS = { flux: 20, ohms: 50, drag: 100, cool: 20 } as const;
/** From a file or a link. */
export function cleanFit(raw: unknown): Fit | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const from = raw as Record<string, unknown>;
  const number = (key: string, low: number, high: number) => { const n = from[key]; return typeof n === "number" && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : undefined; };
  const fit: Fit = { of: String(from.of ?? "").slice(0, 12), off: number("off", 0.03, 1) ?? 0.2 };
  if (typeof from.air === "string" && ["still", "open", "fan", "metal"].includes(from.air)) fit.air = from.air;
  for (const key of ["flux", "ohms", "drag", "cool"] as const) { const n = number(key, 1 / LIMITS[key], LIMITS[key]); if (n !== undefined) fit[key] = n; }
  return fit;
}
