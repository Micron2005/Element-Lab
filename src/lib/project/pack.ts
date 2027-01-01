import type { Hollow } from "./hollows";
import type { Outline } from "./weights";

type Box = [number, number, number];
/** The six ways to say which edge of a box goes where, and the six orders in which the room left over can be cut. */
const ORDERS: Box[] = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
/** Sizes that agree to this many mm count as the same. */
const NEAR = 1e-6;
/** How many lay-outs are tried before it gives up. */
const TRIES = 20000;

/** A box lying each of the ways that are not the same: flat, on its long edge, on its short edge, and each of those turned a quarter. */
function turnsOf(box: Box): Box[] {
  const seen = new Set<string>();
  return ORDERS.map((turn): Box => [box[turn[0]], box[turn[1]], box[turn[2]]]).filter((size) => !seen.has(size.join()) && Boolean(seen.add(size.join())));
}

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
    for (const size of turnsOf(first)) {
      if (size.some((edge, axis) => edge > room[axis] + NEAR)) continue;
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

/**
 * A second try for more than two boxes, which the first can miss: boxes that hold one another in place so that no straight cut parts them.
 * Each box goes against a wall or against a box that is in already, in any order and lying any way. A lay-out it finds is a real one.
 */
function wedges(things: Box[], room: Box, left: { n: number }, placed: { at: Box; size: Box }[] = []): boolean {
  if (!things.length) return true;
  const edges = ([0, 1, 2] as const).map((axis) => [...new Set([0, ...placed.map((box) => box.at[axis] + box.size[axis])])].sort((a, b) => a - b));
  const tried = new Set<string>();
  for (let n = 0; n < things.length; n += 1) {
    // Two boxes of one size are the same box here.
    const key = [...things[n]].sort((a, b) => a - b).join();
    if (tried.has(key)) continue;
    tried.add(key);
    const rest = things.filter((_, k) => k !== n);
    for (const size of turnsOf(things[n])) {
      for (const z of edges[2]) for (const y of edges[1]) for (const x of edges[0]) {
        if ((left.n -= 1) < 0) return false;
        const at: Box = [x, y, z];
        if (at.some((low, axis) => low + size[axis] > room[axis] + NEAR)) continue;
        if (placed.some((box) => [0, 1, 2].every((axis) => at[axis] < box.at[axis] + box.size[axis] - NEAR && box.at[axis] < at[axis] + size[axis] - NEAR))) continue;
        if (wedges(rest, room, left, [...placed, { at, size }])) return true;
      }
    }
  }
  return false;
}

/** The box something takes up. A round thing takes the box around it. */
const boxAround = (outline: Outline): Box => [...outline.size];

/** One way for a thing to lie in a tube: how much of the tube's length it takes, and what it shows across the bore, a circle or a rectangle. */
interface Lies { along: number; round?: number; flat?: [number, number] }
function liesOf(outline: Outline): Lies[] {
  const [a, b, c] = outline.size;
  // A round thing lies along the tube, or across it: across, it is as wide as it is long.
  if (outline.shape === "round") return [{ along: a, round: b }, { along: b, flat: [a, b] }];
  return [{ along: a, flat: [b, c] }, { along: b, flat: [a, c] }, { along: c, flat: [a, b] }];
}

/** Whether things that lie side by side at one place along a tube go through its bore together. Only lay-outs that can be shown count. */
function sideBySide(layer: Lies[], bore: number): boolean {
  if (layer.length === 1) return layer[0].round !== undefined ? layer[0].round <= bore + NEAR : Math.hypot(...layer[0].flat!) <= bore + NEAR;
  if (layer.every((one) => one.round !== undefined)) {
    const radii = layer.map((one) => one.round! / 2);
    // Two round things touch each other and the wall on one line through the middle.
    if (radii.length === 2) return 2 * (radii[0] + radii[1]) <= bore + NEAR;
    if (radii.length === 3) {
      // Three that touch one another lie inside the circle that touches all three from outside (Descartes).
      const [p, q, r] = radii.map((radius) => 1 / radius);
      const outer = p + q + r - 2 * Math.sqrt(p * q + q * r + r * p);
      if (outer < -NEAR) return 2 / -outer <= bore + NEAR;
    }
  }
  // In a row, each lying whichever way is narrower for the row: the rectangle around the row has to go through the bore corner to corner. A round thing counts as the square around it.
  const flats = layer.map((one): [number, number] => (one.round !== undefined ? [one.round, one.round] : one.flat!));
  for (let turned = 0; turned < 1 << flats.length; turned += 1) {
    const [wide, high] = flats.reduce<[number, number]>(([w, h], [p, q], k) => ((turned >> k) & 1 ? [w + q, Math.max(h, p)] : [w + p, Math.max(h, q)]), [0, 0]);
    if (Math.hypot(wide, high) <= bore + NEAR) return true;
  }
  return false;
}

/** Things in a tube: in layers one behind the other along it, and within a layer side by side. */
function inTube(things: Outline[], bore: number, long: number, left: { n: number }, layers: Lies[][] = []): boolean {
  if ((left.n -= 1) < 0) return false;
  if (layers.reduce((sum, layer) => sum + Math.max(...layer.map((one) => one.along)), 0) > long + NEAR) return false;
  if (!things.length) return true;
  const [first, ...rest] = things;
  for (const lies of liesOf(first)) {
    for (let k = 0; k <= layers.length; k += 1) {
      const layer = [...(layers[k] ?? []), lies];
      if (!sideBySide(layer, bore)) continue;
      if (inTube(rest, bore, long, left, [...layers.slice(0, k), layer, ...layers.slice(k + 1)])) return true;
    }
  }
  return false;
}

/**
 * Whether these things go into the room inside a part all at once: each on any of its sides and turned by quarter turns, along the walls.
 * In a box, side by side and stacked. In a tube, one behind the other and side by side.
 * "yes": a lay-out was found, and it is a real one. "no": there is none laid that way, for sure. "unknown": none was found, but not every way was tried.
 */
export function goesInTogether(outlines: Outline[], hollow: Hollow): "yes" | "no" | "unknown" {
  if (outlines.length < 2) return "yes";
  const boxes = outlines.map(boxAround).sort((p, q) => q[0] * q[1] * q[2] - p[0] * p[1] * p[2]);
  // What is truly filled, not the boxes around round things: more than the room holds cannot go in, however it is laid.
  const filled = outlines.reduce((sum, outline) => sum + (outline.shape === "round" ? (Math.PI / 4) * outline.size[1] ** 2 * outline.size[0] : outline.size[0] * outline.size[1] * outline.size[2]), 0);
  if (filled > hollow.volume) return "no";
  if (hollow.shape === "tube") return inTube([...outlines].sort((p, q) => q.size[0] * q.size[1] * q.size[2] - p.size[0] * p.size[1] * p.size[2]), hollow.inside[0], hollow.inside[2], { n: TRIES }) ? "yes" : "unknown";
  if (lays(boxes, [[...hollow.inside]], { n: TRIES })) return "yes";
  // Two blocks have no other way to lie along the walls than the ones tried, so for them it is sure.
  if (outlines.length === 2) return outlines.every((outline) => outline.shape === "block") ? "no" : "unknown";
  return wedges(boxes, [...hollow.inside], { n: 4 * TRIES }) ? "yes" : "unknown";
}

/** Whether one thing goes into the room, lying along the walls on any of its sides. */
function straight(outline: Outline, hollow: Hollow): boolean {
  const [a, b, c] = [...outline.size].sort((x, y) => y - x);
  if (hollow.shape === "box") {
    const [x, y, z] = [...hollow.inside].sort((p, q) => q - p);
    return a <= x && b <= y && c <= z;
  }
  const [bore, , long] = hollow.inside;
  if (outline.shape === "round") return (outline.size[0] <= long && outline.size[1] <= bore) || (outline.size[0] <= bore && Math.hypot(outline.size[0], outline.size[1]) <= bore && outline.size[1] <= long);
  // Any of its three edges may lie along the tube: the other two then have to fit across the bore, corner to corner.
  return [[a, b, c], [b, a, c], [c, a, b]].some(([along, p, q]) => along <= long && Math.hypot(p, q) <= bore);
}

/** Every way of turning a thing is looked at in cells of this many degrees first, and then in smaller and smaller ones where it comes close. */
const TURN_FIRST = 15;
/** Cells are halved this many times at most: the smallest are about a hundredth of a degree. */
const TURN_HALVINGS = 10;
/** How many ways of turning are looked at in one round before it gives up and says that it cannot tell. */
const TURN_MOST = 400000;

/**
 * How far a thing sticks out of the room when it lies turned, with its middle in the middle of the room, in mm. Nought or less: it is inside.
 * Both are the same on either side of their middle, so the middle is the best place there is.
 * A block is turned by three angles. A round thing is the same all round its own axis, so two say where that axis points.
 * A tube is the same all round too, so the turn about its axis does not count.
 */
function outBy(outline: Outline, hollow: Hollow): { angles: number; out: (turn: number[]) => number } {
  const half = outline.size.map((size) => size / 2);
  const room = hollow.inside.map((size) => size / 2);
  if (outline.shape === "round") {
    const [long, across] = half;
    // Along a line that makes an angle with its axis, a cylinder reaches its half length times the cosine and its radius times the sine.
    const reach = (cos: number) => long * Math.abs(cos) + across * Math.sqrt(Math.max(0, 1 - cos * cos));
    if (hollow.shape === "box") return { angles: 2, out: ([a, b]) => Math.max(reach(Math.sin(b) * Math.cos(a)) - room[0], reach(Math.sin(b) * Math.sin(a)) - room[1], reach(Math.cos(b)) - room[2]) };
    return {
      angles: 1,
      out: ([b]) => {
        const [sin, cos] = [Math.abs(Math.sin(b)), Math.abs(Math.cos(b))];
        // Seen along the tube, the rim of an end is the farthest from the middle: the point of it that leans out most, or, when it lies nearly across, the corner of the cylinder.
        const far = long * cos >= across * sin ? long * sin + across * cos : Math.hypot(long, across);
        return Math.max(reach(cos) - room[2], far - room[0]);
      },
    };
  }
  /** The three edges of the block as they point in the room, each as long as half the block. */
  const edges = ([a, b, c]: number[]): number[][] => {
    const [sa, ca, sb, cb, sc, cc] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)];
    // Turned about its own x, then y, then about the z of the room.
    const turned = [[ca * cb, ca * sb * sc - sa * cc, ca * sb * cc + sa * sc], [sa * cb, sa * sb * sc + ca * cc, sa * sb * cc - ca * sc], [-sb, cb * sc, cb * cc]];
    return turned.map((row) => row.map((part, k) => part * half[k]));
  };
  if (hollow.shape === "box") return { angles: 3, out: (turn) => Math.max(...edges(turn).map((row, axis) => Math.abs(row[0]) + Math.abs(row[1]) + Math.abs(row[2]) - room[axis])) };
  return {
    angles: 2,
    out: ([b, c]) => {
      const [x, y, z] = edges([0, b, c]);
      // Seen along the tube, its corners have to lie inside the bore.
      const far = Math.max(...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([p, q]) => Math.hypot(x[0] + p * x[1] + q * x[2], y[0] + p * y[1] + q * y[2])));
      return Math.max(Math.abs(z[0]) + Math.abs(z[1]) + Math.abs(z[2]) - room[2], far - room[0]);
    },
  };
}

/**
 * Whether one thing goes into the room inside a part.
 * "straight": lying along the walls. "slant": only turned at a slant, and that way was found, so it is a real one.
 * "no": not at any slant, for sure. "unknown": it comes so close at a slant that looking in steps cannot tell.
 */
export function goesIn(outline: Outline, hollow: Hollow): "straight" | "slant" | "no" | "unknown" {
  if (straight(outline, hollow)) return "straight";
  const filled = outline.shape === "round" ? (Math.PI / 4) * outline.size[1] ** 2 * outline.size[0] : outline.size[0] * outline.size[1] * outline.size[2];
  if (filled > hollow.volume) return "no";
  const { angles, out } = outBy(outline, hollow);
  // Between two ways of turning it, no point of it moves further than the angle between them times its farthest corner's distance from its middle.
  const reach = outline.shape === "round" ? Math.hypot(outline.size[0], outline.size[1]) / 2 : Math.hypot(...outline.size) / 2;
  let edge = (TURN_FIRST * Math.PI) / 180;
  const count = Math.round(Math.PI / edge);
  // Half a turn of any angle gives the same lie again, so each angle runs over half a turn. Each cell is looked at in its middle.
  let cells: number[][] = [[]];
  for (let k = 0; k < angles; k += 1) cells = cells.flatMap((cell) => Array.from({ length: count }, (_, n) => [...cell, (n + 0.5) * edge]));
  for (let halved = 0; ; halved += 1) {
    const close: { turn: number[]; out: number }[] = [];
    for (const turn of cells) {
      const now = out(turn);
      // A way of lying that was found is a real one.
      if (now <= 0) return "slant";
      // Anywhere in a cell is within half its width of the middle, in each angle. Further out than it can come in by that: nowhere in this cell does it go in.
      if (now <= angles * (edge / 2) * reach) close.push({ turn, out: now });
    }
    if (!close.length) return "no";
    if (halved === TURN_HALVINGS || close.length * 2 ** angles > TURN_MOST) {
      // What is left comes within a hair. From the nearest few, small turns as long as they bring it further in: it may just touch.
      close.sort((p, q) => p.out - q.out);
      for (const from of close.slice(0, 8)) {
        let [at, least] = [[...from.turn], from.out];
        for (let size = edge / 2; size > 1e-9 && least > 0; size /= 2) {
          for (let moved = true; moved && least > 0;) {
            moved = false;
            for (let k = 0; k < angles; k += 1) for (const way of [size, -size]) {
              const next = at.map((angle, n) => (n === k ? angle + way : angle));
              const now = out(next);
              if (now < least - 1e-12) { [at, least, moved] = [next, now, true]; }
            }
          }
        }
        if (least <= 0) return "slant";
      }
      return "unknown";
    }
    edge /= 2;
    cells = close.flatMap(({ turn }) => {
      let parts: number[][] = [[]];
      for (let k = 0; k < angles; k += 1) parts = parts.flatMap((part) => [[...part, turn[k] - edge / 2], [...part, turn[k] + edge / 2]]);
      return parts;
    });
  }
}
