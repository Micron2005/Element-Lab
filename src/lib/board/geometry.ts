import type { Board, XY } from "./types";

/** A piece of copper: everything within `r` of the line from a to b, or a rectangle. */
export type Shape = { a: XY; b: XY; r: number } | { box: [number, number, number, number] };

const near = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
export function toLine(p: XY, a: XY, b: XY): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const long = dx * dx + dy * dy;
  const t = long ? near(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / long, 0, 1) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
const side = (a: XY, b: XY, c: XY) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function cross(a: XY, b: XY, c: XY, d: XY): boolean {
  const [p, q, r, s] = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)];
  return ((p > 0 && q < 0) || (p < 0 && q > 0)) && ((r > 0 && s < 0) || (r < 0 && s > 0));
}
const lines = (a: XY, b: XY, c: XY, d: XY) => (cross(a, b, c, d) ? 0 : Math.min(toLine(a, c, d), toLine(b, c, d), toLine(c, a, b), toLine(d, a, b)));
const inBox = ([x, y]: XY, [l, t, r, b]: [number, number, number, number]) => x >= l && x <= r && y >= t && y <= b;
/** Room between two pieces of copper. 0 or less when they touch, but how deep is not said for boxes. */
export function apart(p: Shape, q: Shape): number {
  if ("box" in p && "box" in q) {
    const [dx, dy] = [Math.max(p.box[0] - q.box[2], q.box[0] - p.box[2]), Math.max(p.box[1] - q.box[3], q.box[1] - p.box[3])];
    return dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
  }
  if ("box" in p) return apart(q, p);
  if (!("box" in q)) return lines(p.a, p.b, q.a, q.b) - p.r - q.r;
  if (inBox(p.a, q.box) || inBox(p.b, q.box)) return -p.r;
  const [l, t, r, b] = q.box;
  const corners: XY[] = [[l, t], [r, t], [r, b], [l, b]];
  return Math.min(...corners.map((c, k) => lines(p.a, p.b, c, corners[(k + 1) % 4]))) - p.r;
}
export const boundsOf = (s: Shape): [number, number, number, number] => ("box" in s ? s.box : [Math.min(s.a[0], s.b[0]) - s.r, Math.min(s.a[1], s.b[1]) - s.r, Math.max(s.a[0], s.b[0]) + s.r, Math.max(s.a[1], s.b[1]) + s.r]);
/** The copper of a pad: a rectangle, or a circle or oval when it is round. */
export function padShape({ at, size, round }: { at: XY; size: XY; round: boolean }): Shape {
  const [w, h] = size;
  if (!round) return { box: [at[0] - w / 2, at[1] - h / 2, at[0] + w / 2, at[1] + h / 2] };
  const [r, dx, dy] = [Math.min(w, h) / 2, Math.max(0, w - h) / 2, Math.max(0, h - w) / 2];
  return { a: [at[0] - dx, at[1] - dy], b: [at[0] + dx, at[1] + dy], r };
}
/** How far inside the board a point is. Below 0 it is outside, or in the hole in the middle. */
export function inside(board: Pick<Board, "shape" | "size" | "corner" | "middle">, [x, y]: XY): number {
  const hole = board.middle > 0 ? Math.hypot(x, y) - board.middle / 2 : Infinity;
  if (board.shape === "round") return Math.min(hole, board.size[0] / 2 - Math.hypot(x, y));
  const c = Math.min(board.corner, board.size[0] / 2, board.size[1] / 2);
  const [dx, dy] = [Math.abs(x) - board.size[0] / 2 + c, Math.abs(y) - board.size[1] / 2 + c];
  const out = dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
  return Math.min(hole, c - out);
}
/** The same for a whole piece of copper: how far inside its worst place is. The hole in the middle may lie between its ends. */
export function insideAll(board: Pick<Board, "shape" | "size" | "corner" | "middle">, shape: Shape): number {
  if (!("box" in shape)) return Math.min(inside(board, shape.a), inside(board, shape.b), board.middle > 0 ? toLine([0, 0], shape.a, shape.b) - board.middle / 2 : Infinity) - shape.r;
  const [l, t, r, b] = shape.box;
  return Math.min(...([[l, t], [r, t], [r, b], [l, b]] as XY[]).map((p) => inside(board, p)), board.middle > 0 ? Math.hypot(near(0, l, r), near(0, t, b)) - board.middle / 2 : Infinity);
}
/** Things sorted into squares, so that only neighbours have to be compared. */
export class Near<T> {
  private cells = new Map<string, T[]>();
  constructor(private step = 4) {}
  private each([l, t, r, b]: [number, number, number, number], more: number, see: (key: string) => void) {
    for (let x = Math.floor((l - more) / this.step); x <= Math.floor((r + more) / this.step); x += 1) for (let y = Math.floor((t - more) / this.step); y <= Math.floor((b + more) / this.step); y += 1) see(`${x},${y}`);
  }
  add(box: [number, number, number, number], thing: T) { this.each(box, 0, (key) => { const list = this.cells.get(key); if (list) list.push(thing); else this.cells.set(key, [thing]); }); }
  find(box: [number, number, number, number], more: number): Set<T> {
    const found = new Set<T>();
    this.each(box, more, (key) => this.cells.get(key)?.forEach((thing) => found.add(thing)));
    return found;
  }
}
