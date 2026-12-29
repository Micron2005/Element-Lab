import type { Circuit } from "../circuit/types";
import type { Rect } from "./footprints";
import { inside } from "./geometry";
import { HOME, lay, onBoard, rectOn, type Item } from "./netlist";
import type { Board, Place, XY } from "./types";

/** The same start always gives the same board. */
function dice(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const overlap = (a: Rect, b: Rect, more: number) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]) + more) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]) + more);
/** Room that wires, tracks and fingers need between two parts. */
const ROOM = { easy: 1.6, small: 0.9 };

export interface Placed { places: Record<string, Place>; size: XY }
/** Room taken by all parts together, with some for the tracks. */
function roomFor(items: Item[], style: Board["style"]): number {
  const more = ROOM[style] * 1.6;
  return items.reduce((sum, item) => sum + item.foot.solid.reduce((all, [l, t, r, b]) => all + (r - l + more) * (b - t + more), 0), 0);
}
const half = (n: number) => Math.round(n * 2) / 2 + 0;
export function startSize(items: Item[], board: Board): XY {
  const area = roomFor(items, board.style) * (board.style === "easy" ? 1.45 : 1.35);
  const longest = Math.max(0, ...items.flatMap((item) => { const [l, t, r, b] = item.foot.body; const s = item.foot.solid; return [Math.max(r - l, ...s.map((x) => x[2] - x[0])), Math.max(b - t, s.length > 1 ? s[1][3] - s[0][1] : 0, ...s.map((x) => x[3] - x[1]))]; }));
  if (board.shape === "round") { const across = Math.ceil(Math.max(10, longest * 1.1 + 2, Math.sqrt((area * 4) / Math.PI) * 1.12 + board.middle)); return [across, across]; }
  const uno = items.some((item) => item.foot.id === "uno");
  if (uno) return [Math.max(68.5, Math.ceil(area / 53.5)), 53.5];
  const wide = Math.ceil(Math.max(10, Math.sqrt(area * 1.35), longest + 3));
  return [wide, Math.ceil(Math.max(10, area / wide, Math.min(longest + 3, area / wide + 8)))];
}

/** Finds a place for every part: joined pins near each other, nothing on top of anything, wires to elsewhere along the edge. `keep` stay where they are. */
export function propose(circuit: Circuit, board: Board, { keep = new Set<string>(), seed = 1 }: { keep?: Set<string>; seed?: number } = {}): Placed {
  const random = dice(seed);
  const start = lay(circuit, board);
  const { items } = start;
  const size = board.grows ? startSize(items, board) : board.size;
  const now: Board = { ...board, size };
  const [W, H] = board.shape === "round" ? [size[0], size[0]] : size;
  const more = ROOM[board.style];
  const nets = start.nets.map(() => [] as { item: number; at: XY }[]);
  const index = new Map(items.map((item, k) => [item.id, k]));
  items.forEach((item, k) => item.foot.pads.forEach((pad) => { const net = start.netOf.get(`${item.id}.${pad.pin}`); if (net !== undefined && start.nets[net].used) nets[net].push({ item: k, at: pad.at }); }));
  const ofItem = items.map((_, k) => nets.flatMap((pins, n) => (pins.some((pin) => pin.item === k) && pins.length > 1 ? [n] : [])));
  // Nets with many pins say little about where a part belongs.
  const weight = nets.map((pins) => (pins.length > 1 ? 1 / Math.sqrt(pins.length - 1) : 0));
  const places = items.map((item): Place => ({ ...(board.places[item.id] ?? HOME), side: item.place.side, foot: item.foot.id }));
  const locked = items.map((item) => keep.has(item.id));
  // The biggest one that is not somewhere else goes in the middle.
  const spread = items.map((_, k) => k).filter((k) => !locked[k]);
  spread.forEach((k) => { const angle = random() * 2 * Math.PI; const far = items[k].foot.off ? 0.45 : 0.25; places[k] = { ...places[k], at: [half(Math.cos(angle) * W * far), half(Math.sin(angle) * H * far)], turn: 0 }; });
  const uno = items.findIndex((item) => item.foot.id === "uno");
  if (uno >= 0 && !locked[uno]) { places[uno] = { ...places[uno], at: [half(-(W - 68.5) / 2), 0], turn: 0, side: "top" }; locked[uno] = true; }
  // Holes for screws in the corners are kept free.
  const holes = board.holes.map(({ at, across }): Rect => [at[0] - across, at[1] - across, at[0] + across, at[1] + across]);
  const rects = (k: number, place: Place) => items[k].foot.solid.map((rect) => rectOn(place, rect));
  const boxes = places.map((place, k) => rects(k, place));
  const wire = (n: number, moved = -1, place?: Place) => {
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const pin of nets[n]) { const [x, y] = onBoard(pin.item === moved ? place! : places[pin.item], pin.at); l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
    return (r - l + b - t) * weight[n];
  };
  const touch = (k: number, place: Place, mine: Rect[]) => {
    let bad = 0;
    for (let j = 0; j < items.length; j += 1) if (j !== k) {
      const through = items[j].foot.pads[0]?.hole || items[k].foot.pads[0]?.hole;
      if (places[j].side === place.side || through) for (const a of mine) for (const b of boxes[j]) bad += overlap(a, b, more);
    }
    for (const a of mine) for (const b of holes) bad += overlap(a, b, more);
    for (const [l, t, r, b] of mine) for (const corner of [[l, t], [r, t], [r, b], [l, b]] as XY[]) { const deep = inside(now, corner); if (deep < 0.5) bad += (0.5 - deep) * 12 + 4; }
    if (board.middle) for (const [l, t, r, b] of mine) if (l < board.middle / 2 && r > -board.middle / 2 && t < board.middle / 2 && b > -board.middle / 2) bad += 30;
    return bad;
  };
  const chipOf = items.map((item) => (item.need ? index.get(item.need.chip)! : -1));
  const pull = (k: number, place: Place) => {
    // What comes from elsewhere belongs at the edge, a calming capacitor beside its chip.
    let cost = 0;
    if (items[k].foot.off) { const mine = boxes[k] === undefined ? rects(k, place) : rects(k, place); cost += 0.6 * Math.max(0, Math.min(...mine.flatMap(([l, t, r, b]) => [inside(now, [l, t]), inside(now, [r, b]), inside(now, [r, t]), inside(now, [l, b])])) - 0.5); }
    if (chipOf[k] >= 0) {
      const need = items[k].need!;
      const chip = chipOf[k];
      const spots = items[chip].foot.pads.filter((pad) => pad.pin === need.a).map((pad) => onBoard(places[chip], pad.at));
      const mine = onBoard(place, items[k].foot.pads[0].at);
      cost += 1.5 * Math.min(...spots.map((spot) => Math.hypot(spot[0] - mine[0], spot[1] - mine[1])));
    }
    return cost;
  };
  const free = items.map((_, k) => k).filter((k) => !locked[k]);
  if (free.length) {
    const rounds = Math.min(60000, 6000 + free.length * 2500);
    let heat = (W + H) / 4;
    const cool = (0.05 / heat) ** (1 / rounds);
    const total = (k: number, place: Place, mine: Rect[], hard: number) => touch(k, place, mine) * hard + pull(k, place) + ofItem[k].reduce((sum, n) => sum + wire(n, k, place), 0);
    for (let n = 0; n < rounds; n += 1, heat *= cool) {
      const hard = 0.4 + 6 * (n / rounds);
      const k = free[Math.floor(random() * free.length)];
      const old = places[k];
      const reach = Math.max(0.5, heat * 1.5);
      let next: Place;
      const kind = random();
      if (kind < 0.7) next = { ...old, at: [half(old.at[0] + (random() * 2 - 1) * reach), half(old.at[1] + (random() * 2 - 1) * reach)] };
      else if (kind < 0.9) next = { ...old, turn: ((old.turn + 90 * (1 + Math.floor(random() * 3))) % 360) as Place["turn"] };
      else next = { ...old, at: [half((random() - 0.5) * W), half((random() - 0.5) * H)] };
      const mine = rects(k, next);
      const change = total(k, next, mine, hard) - total(k, old, boxes[k], hard);
      if (change <= 0 || random() < Math.exp(-change / heat)) { places[k] = next; boxes[k] = mine; }
    }
  }
  return { places: Object.fromEntries(items.map((item, k) => [item.id, places[k]])), size };
}
