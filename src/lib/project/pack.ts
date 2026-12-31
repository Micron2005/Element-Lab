import type { Hollow } from "./hollows";
import type { Outline } from "./weights";

type Box = [number, number, number];
/** The six ways to say which edge of a box goes where, and the six orders in which the room left over can be cut. */
const ORDERS: Box[] = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
/** Sizes that agree to this many mm count as the same. */
const NEAR = 1e-6;
/** How many lay-outs are tried before it gives up. */
const TRIES = 20000;

/**
 * Tries to lay boxes into rooms, each straight along the walls: one goes into a corner, and the room left over is cut into three.
 * For two boxes this finds a lay-out whenever there is one. With more it can miss some, so "none found" is then not "there is none".
 */
function lays(things: Box[], rooms: Box[], left: { n: number }): boolean {
  if (!things.length) return true;
  if ((left.n -= 1) < 0) return false;
  const [first, ...rest] = things;
  for (let r = 0; r < rooms.length; r += 1) {
    const room = rooms[r];
    const others = rooms.filter((_, k) => k !== r);
    const seen = new Set<string>();
    for (const turn of ORDERS) {
      const size: Box = [first[turn[0]], first[turn[1]], first[turn[2]]];
      const key = size.join();
      if (seen.has(key) || size.some((edge, axis) => edge > room[axis] + NEAR)) continue;
      seen.add(key);
      for (const order of ORDERS) {
        const spare: Box[] = [];
        const now: Box = [...room];
        for (const axis of order) {
          const piece: Box = [...now];
          piece[axis] = now[axis] - size[axis];
          if (piece[axis] > NEAR) spare.push(piece);
          now[axis] = size[axis];
        }
        if (lays(rest, [...others, ...spare], left)) return true;
      }
    }
  }
  return false;
}

/** The box something takes up. A round thing takes the box around it. */
const boxAround = (outline: Outline): Box => [...outline.size];

/** The least of a tube's length that one thing takes, lying any way that goes through the bore. Null: it does not go in at all. */
function alongTube(outline: Outline, bore: number): number | null {
  const [a, b, c] = outline.size;
  const ways: [along: number, across: number][] = outline.shape === "round"
    ? [[a, b], ...(Math.hypot(a, b) <= bore ? [[b, 0] as [number, number]] : [])]
    : [[a, Math.hypot(b, c)], [b, Math.hypot(a, c)], [c, Math.hypot(a, b)]];
  const fits = ways.filter(([, across]) => across <= bore + NEAR).map(([along]) => along);
  return fits.length ? Math.min(...fits) : null;
}

/**
 * Whether these things go into the room inside a part all at once, laid straight.
 * "yes": a lay-out was found, and it is a real one. "no": there is none, for sure. "unknown": none was found, but not every way was tried.
 */
export function goesInTogether(outlines: Outline[], hollow: Hollow): "yes" | "no" | "unknown" {
  if (outlines.length < 2) return "yes";
  const boxes = outlines.map(boxAround).sort((p, q) => q[0] * q[1] * q[2] - p[0] * p[1] * p[2]);
  // What is truly filled, not the boxes around round things: more than the room holds cannot go in, however it is laid.
  const filled = outlines.reduce((sum, outline) => sum + (outline.shape === "round" ? (Math.PI / 4) * outline.size[1] ** 2 * outline.size[0] : outline.size[0] * outline.size[1] * outline.size[2]), 0);
  if (filled > hollow.volume) return "no";
  if (hollow.shape === "tube") {
    // One behind the other along the tube is the lay-out that can be shown. Side by side in a round bore is not tried.
    const each = outlines.map((outline) => alongTube(outline, hollow.inside[0]));
    return each.every((along): along is number => along !== null) && each.reduce((sum: number, along) => sum + along, 0) <= hollow.inside[2] + NEAR ? "yes" : "unknown";
  }
  if (lays(boxes, [[...hollow.inside]], { n: TRIES })) return "yes";
  return outlines.length === 2 && outlines.every((outline) => outline.shape === "block") ? "no" : "unknown";
}
