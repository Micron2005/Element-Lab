import { partDef } from "../circuit/catalog";
import type { Rect } from "./footprints";
import { apart, inside, padShape, type Shape } from "./geometry";
import { words, wordWide } from "./letters";
import { rectOn, solidsOf, type Item, type Laid } from "./netlist";
import type { Side, XY } from "./types";

export interface Drawn { side: Side; width: number; points: XY[] }
/** Where the name of each part is printed. */
export interface Named { item: string; text: string; at: XY; high: number; side: Side }

const boxAround = (text: string, [x, y]: XY, high: number): Rect => { const w = wordWide(text, high) / 2; return [x - w, y - high / 2, x + w, y + high / 2]; };
const hit = (a: Rect, b: Rect, more = 0.1) => a[0] < b[2] + more && a[2] > b[0] - more && a[1] < b[3] + more && a[3] > b[1] - more;
/** What is printed beside a pin where wires are soldered. */
export function pinText(item: Item, pin: string, own: Parameters<typeof partDef>[1]): string {
  const found = item.part && partDef(item.part.kind, own)?.pins(item.part).find((one) => one.id === pin);
  const plain = (found?.mark ?? "").replace(/−/g, "-").toUpperCase();
  if (pin === "plus") return "+";
  if (pin === "minus") return "-";
  if (/^[A-Z0-9+./_-]{1,5}$/.test(plain)) return plain;
  return pin.length <= 4 ? pin.toUpperCase() : pin.slice(0, 1).toUpperCase();
}

/** What is printed on the board: outlines, names, which way round things go. Nothing is printed on copper that gets soldered. */
export function silk(laid: Laid, own: Parameters<typeof partDef>[1], title = ""): { lines: Drawn[]; names: Named[] } {
  const { board, items, pads } = laid;
  const lines: Drawn[] = [];
  const names: Named[] = [];
  const copper = pads.map((pad) => ({ pad, shape: padShape(pad) }));
  const taken: Record<Side, Rect[]> = { top: [], bottom: [] };
  const bodies = items.map((item) => ({ item, rects: solidsOf(item) }));
  const seen = (shape: Shape, side: Side) => copper.filter(({ pad }) => pad.hole || pad.side === side).every((other) => apart(other.shape, shape) > 0.2);
  const line = (side: Side, a: XY, b: XY, width = 0.15) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25));
    let run: XY[] = [];
    const end = () => { if (run.length > 1) lines.push({ side, width, points: [run[0], run[run.length - 1]] }); run = []; };
    for (let k = 0; k <= n; k += 1) { const p: XY = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]; if (inside(board, p) > 0.2 && seen({ a: p, b: p, r: width / 2 }, side)) run.push(p); else end(); }
    end();
  };
  const boxes = (side: Side, except?: string) => bodies.filter(({ item }) => item.place.side === side && item.id !== except).flatMap(({ rects }) => rects);
  const write = (text: string, at: XY, high: number, side: Side) => { taken[side].push(boxAround(text, at, high)); for (const points of words(text, at, high, side === "bottom")) lines.push({ side, width: Math.max(0.15, high / 8), points }); };
  const fits = (text: string, at: XY, high: number, side: Side, except: string) => {
    const box = boxAround(text, at, high);
    return ([[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]] as XY[]).every((p) => inside(board, p) > 0.3) && seen({ box }, side) && !taken[side].some((other) => hit(box, other)) && !boxes(side, except).some((other) => hit(box, other, 0))
      && ![...board.vias, ...board.holes].some((via) => apart({ a: via.at, b: via.at, r: via.across / 2 }, { box }) < 0.1);
  };
  for (const { item } of bodies) {
    const { side } = item.place;
    const [l, t, r, b] = rectOn(item.place, item.foot.body);
    if (item.foot.roundBody) {
      const [cx, cy, rad] = [(l + r) / 2, (t + b) / 2, Math.min(r - l, b - t) / 2];
      for (let k = 0; k < 32; k += 1) { const p = (n: number): XY => [cx + rad * Math.cos((n * Math.PI) / 16), cy + rad * Math.sin((n * Math.PI) / 16)]; line(side, p(k), p(k + 1)); }
    } else { line(side, [l, t], [r, t]); line(side, [r, t], [r, b]); line(side, [r, b], [l, b]); line(side, [l, b], [l, t]); }
    const mine = pads.filter((pad) => pad.item === item.id);
    // The banded end of a diode, the plus of a big capacitor, the first leg of a chip.
    const note = (pin: string, text: string) => {
      const pad = mine.find((one) => one.pin === pin);
      if (!pad) return;
      const [w, h] = [pad.size[0] / 2 + 0.9, pad.size[1] / 2 + 0.9];
      for (const [dx, dy] of [[0, -h], [0, h], [-w, 0], [w, 0], [-w, -h], [w, -h], [-w, h], [w, h]]) { const at: XY = [pad.at[0] + dx, pad.at[1] + dy]; if (fits(text, at, 1, side, item.id)) { write(text, at, 1, side); return; } }
    };
    const kind = item.part?.kind ?? "";
    if (item.foot.off) { for (const pad of mine) note(pad.pin, pinText(item, pad.pin, own)); }
    else if (["diode", "schottky", "zener", "led"].includes(kind)) note("k", "K");
    else if (item.foot.id.startsWith("can") || kind === "buzzer" || kind === "coin") note(kind === "buzzer" ? "a" : kind === "coin" ? "plus" : "1", "+");
    else if (mine.length > 3 && kind !== "button" && kind !== "relay" && kind !== "fuse") {
      const one = mine[0];
      const middle: XY = [(l + r) / 2, (t + b) / 2];
      const out: XY = [one.at[0] + Math.sign(one.at[0] - middle[0]) * (one.size[0] / 2 + 0.5), one.at[1]];
      const up: XY = [one.at[0], one.at[1] + Math.sign(one.at[1] - middle[1]) * (one.size[1] / 2 + 0.5)];
      const spot = [out, up].find((p) => seen({ a: p, b: p, r: 0.25 }, side) && inside(board, p) > 0.4);
      if (spot) { lines.push({ side, width: 0.4, points: [spot, [spot[0] + 0.01, spot[1]]] }); taken[side].push([spot[0] - 0.3, spot[1] - 0.3, spot[0] + 0.3, spot[1] + 0.3]); }
    }
  }
  for (const { item, rects } of bodies) {
    const { side } = item.place;
    const [l, t, r, b] = rects.reduce((all, one) => [Math.min(all[0], one[0]), Math.min(all[1], one[1]), Math.max(all[2], one[2]), Math.max(all[3], one[3])] as Rect);
    const middle: XY = [(l + r) / 2, (t + b) / 2];
    done: for (const high of [1.2, 1, 0.8]) {
      const w = wordWide(item.mark, high) / 2 + 0.3;
      for (const at of [middle, [middle[0], t - high / 2 - 0.2], [middle[0], b + high / 2 + 0.2], [l - w, middle[1]], [r + w, middle[1]], [l + w, t - high / 2 - 0.2], [r - w, t - high / 2 - 0.2], [l + w, b + high / 2 + 0.2], [r - w, b + high / 2 + 0.2], [middle[0], middle[1] + (b - t) / 4], [middle[0], middle[1] - (b - t) / 4]] as XY[]) if (fits(item.mark, at, high, side, item.id)) {
        write(item.mark, at, high, side);
        names.push({ item: item.id, text: item.mark, at, high, side });
        break done;
      }
    }
  }
  const [W, H] = board.shape === "round" ? [board.size[0], board.size[0]] : board.size;
  if (title) for (const at of [[0, H / 2 - 1.2], [0, -H / 2 + 1.2], [-W / 4, H / 2 - 1.2], [W / 4, H / 2 - 1.2]] as XY[]) if (fits(title, at, 1.2, "top", "")) { write(title, at, 1.2, "top"); break; }
  return { lines, names };
}
