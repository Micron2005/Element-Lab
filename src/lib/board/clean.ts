import { drawCoils, type CoilSpec } from "./coil";
import { startBoard } from "./doc";
import { LAYERS, type Board, type Fill, type Hole, type Place, type Track, type Via, type XY } from "./types";

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown, most: number): Raw[] => (Array.isArray(value) ? value.slice(0, most).filter(isRaw) : []);
const number = (value: unknown, low: number, high: number, fallback: number): number => (typeof value === "number" && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback);
const pick = <T>(value: unknown, from: readonly T[], fallback: T): T => (from.includes(value as T) ? (value as T) : fallback);
const spot = (value: unknown): XY | null => (Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1000) ? [value[0], value[1]] : null);
const isId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_~.-]{1,140}$/.test(value) && !(value in {});
export const BOARD_LIMITS = { size: [3, 600], tracks: 4000, points: 2000, vias: 4000, holes: 60 } as const;

/** Turns anything into a board that is safe to use. Places of parts that are gone are left out. */
export function cleanBoard(raw: Raw, parts: Set<string>, pins: Set<string>): Board | null {
  const base = startBoard();
  if (!isRaw(raw.places) || !Array.isArray(raw.size)) return null;
  const layers = pick(raw.layers, LAYERS, base.layers);
  const size: XY = [number(raw.size[0], 3, 600, base.size[0]), number(raw.size[1], 3, 600, base.size[1])];
  const places: Record<string, Place> = {};
  for (const [id, place] of Object.entries(raw.places).slice(0, 400)) {
    if (!isId(id) || !parts.has(id.split("~")[0]) || !isRaw(place)) continue;
    const at = spot(place.at);
    if (at) places[id] = { at, turn: pick(place.turn, [0, 90, 180, 270] as const, 0), side: layers > 1 ? pick(place.side, ["top", "bottom"] as const, "top") : "top", foot: typeof place.foot === "string" ? place.foot.replace(/[^\w.]/g, "").slice(0, 20) : "" };
  }
  const seen = new Set<string>();
  const fresh = (id: unknown): string | null => { if (!isId(id) || seen.has(id)) return null; seen.add(id); return id; };
  const tracks = list(raw.tracks, BOARD_LIMITS.tracks).flatMap((item): Track[] => {
    const id = fresh(item.id);
    const points = (Array.isArray(item.points) ? item.points : []).slice(0, BOARD_LIMITS.points).map(spot).filter((p) => p !== null);
    const layer = number(item.layer, 0, 5, 0);
    return id && points.length > 1 && Number.isInteger(layer) && layer < layers ? [{ id, layer, width: number(item.width, 0.05, 20, base.width), points }] : [];
  });
  const vias = layers === 1 ? [] : list(raw.vias, BOARD_LIMITS.vias).flatMap((item): Via[] => { const [id, at] = [fresh(item.id), spot(item.at)]; const hole = number(item.hole, 0.1, 6, 0.3); return id && at ? [{ id, at, hole, across: number(item.across, hole + 0.05, 12, hole + 0.4) }] : []; });
  const holes = list(raw.holes, BOARD_LIMITS.holes).flatMap((item): Hole[] => { const [id, at] = [fresh(item.id), spot(item.at)]; return id && at ? [{ id, at, across: number(item.across, 0.5, 30, 3.2) }] : []; });
  const fills = list(raw.fills, 6).flatMap((item): Fill[] => (typeof item.pin === "string" && pins.has(item.pin) && Number.isInteger(item.layer) && (item.layer as number) >= 0 && (item.layer as number) < layers ? [{ layer: item.layer as number, pin: item.pin }] : [])).filter((fill, k, all) => all.findIndex((other) => other.layer === fill.layer) === k);
  // A board from before pads could grow keeps them as they are drawn.
  const rings = Object.fromEntries((isRaw(raw.rings) ? Object.entries(raw.rings) : []).slice(0, 400).filter(([id, mm]) => isId(id) && id in places && typeof mm === "number" && mm > 0 && mm <= 2));
  return {
    ...(typeof raw.only === "string" && parts.has(raw.only) ? { only: raw.only } : {}),
    ...(typeof raw.ring === "number" && raw.ring > 0 ? { ring: number(raw.ring, 0, 2, 0) } : {}), ...(Object.keys(rings).length ? { rings: rings as Record<string, number> } : {}),
    shape: pick(raw.shape, ["rect", "round"] as const, "rect"), size, corner: number(raw.corner, 0, 100, base.corner), middle: raw.shape === "round" ? number(raw.middle, 0, Math.min(...size) - 1, 0) : 0, grows: raw.grows !== false,
    layers, thick: number(raw.thick, 0.2, 3.2, base.thick), copper: number(raw.copper, 9, 420, base.copper), inner: number(raw.inner, 9, 420, base.inner), style: pick(raw.style, ["easy", "small"] as const, "easy"),
    width: number(raw.width, 0.05, 10, base.width), gap: number(raw.gap, 0.05, 5, base.gap), maker: pick(raw.maker, ["jlcpcb", "pcbway", "oshpark"] as const, "jlcpcb"), warmer: number(raw.warmer, 5, 60, base.warmer),
    places, tracks, vias, holes, fills,
  };
}
/** Coils from a file. They are drawn once here: numbers that cannot be drawn are left out. */
export function cleanCoil(raw: Raw): CoilSpec | null {
  const whole = (value: unknown, low: number, high: number) => Math.round(number(value, low, high, low));
  const spec: CoilSpec = {
    out: number(raw.out, 4, 590, 40), hole: number(raw.hole, 0, 580, 10), count: whole(raw.count, 3, 48), poles: whole(raw.poles, 2, 64), layers: pick(raw.layers, [2, 4, 6] as const, 2),
    track: number(raw.track, 0.05, 10, 0.2), space: number(raw.space, 0.05, 5, 0.2), copper: number(raw.copper, 9, 420, 35), thick: number(raw.thick, 0.1, 10, 1.6), turns: whole(raw.turns, 1, 400),
  };
  return spec.count % 3 || spec.poles % 2 || spec.hole >= spec.out || !drawCoils(spec) ? null : spec;
}
