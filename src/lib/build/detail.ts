import type { CrossSection, Manifold, ManifoldToplevel } from "manifold-3d";
import { LETTERS } from "./letters";
import { LETTER_WIDTHS } from "./letterWidths";
import { crosses, loopOf, type P2 } from "./outline";
import type { ResolvedStep } from "./resolve";
import type { Vec } from "./types";

export type Kernel = Pick<ManifoldToplevel, "Manifold" | "CrossSection" | "Mesh" | "triangulate">;
/** Lets a cut pass clean through a face instead of ending exactly on it. */
export const PAST = 0.01;
/** Most flats round a circle. Volumes come out about 0.07 % under the true round shape. */
export const ROUND = 96;
/** Small circles need fewer flats to stay within a hundredth of a millimetre, and every flat costs time. */
export const flatsFor = (across: number): number => (across <= 4 ? 32 : across <= 9 ? 48 : across <= 16 ? 64 : across <= 120 ? ROUND : ROUND * 2);

/** Flat shapes live in the engine's memory too. This frees them as soon as they have been used. */
function flat<T>(k: Kernel, loops: P2[][], make: (shape: CrossSection) => T, change?: (shape: CrossSection) => CrossSection): T {
  const drawn = new k.CrossSection(loops);
  const changed = change ? change(drawn) : drawn;
  try {
    return make(changed);
  } finally {
    if (changed !== drawn) changed.delete();
    drawn.delete();
  }
}

/** A quarter turn from straight up to flat, as steps in and up, for an edge of this size. */
function quarter(edge: number, bevel: boolean): P2[] {
  if (bevel) return [[edge, 0], [0, edge]];
  const steps = Math.max(4, Math.min(16, Math.ceil(flatsFor(2 * edge) / 6)));
  return Array.from({ length: steps + 1 }, (_, i) => { const a = (i / steps) * (Math.PI / 2); return [edge - edge * Math.sin(a), edge - edge * Math.cos(a)] as P2; });
}

/** A block centred on x and y whose upright corners and other edges can be softened. */
export function softBlock(k: Kernel, x: number, y: number, z0: number, z1: number, corner = 0, edge = 0, bevel = false): Manifold {
  if (corner < 1e-4 && edge < 1e-4) return k.Manifold.cube([x, y, z1 - z0]).translate([-x / 2, -y / 2, z0]);
  const points: Vec[] = [];
  const layer = (inset: number, z: number) => {
    const r = Math.max(0, corner - inset);
    const steps = r > 1e-4 ? flatsFor(2 * r) / 4 : 0;
    for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) {
      const [cx, cy] = [sx * (x / 2 - inset - r), sy * (y / 2 - inset - r)];
      for (let i = 0; i <= steps; i += 1) { const a = (from + (steps ? i / steps : 0)) * (Math.PI / 2); points.push(steps ? [cx + r * Math.cos(a), cy + r * Math.sin(a), z] : [cx, cy, z]); }
    }
  };
  if (edge < 1e-4) { layer(0, z0); layer(0, z1); } else for (const [inset, up] of quarter(edge, bevel)) { layer(inset, z0 + up); layer(inset, z1 - up); }
  return k.Manifold.hull(points);
}

/** Only shapes made by the usual steps are freed later, so one made from bare corners is handed on as such. */
function fromCorners(k: Kernel, points: Float32Array, triangles: number[]): Manifold {
  const raw = new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: points, triVerts: new Uint32Array(triangles) }));
  const kept = raw.translate([0, 0, 0]);
  raw.delete();
  return kept;
}

/** The loop with every side moved in by d, corner for corner. Null when a side would turn over, as a round smaller than d does. */
function movedIn(loop: P2[], d: number): P2[] | null {
  const n = loop.length;
  const normal = loop.map(([x, y], i): P2 => { const [u, v] = loop[(i + 1) % n]; const l = Math.hypot(u - x, v - y); return [-(v - y) / l, (u - x) / l]; });
  const out = loop.map(([x, y], i): P2 => {
    const [a, b] = [normal[(i + n - 1) % n], normal[i]];
    const s = d / Math.max(0.05, 1 + a[0] * b[0] + a[1] * b[1]);
    return [x + (a[0] + b[0]) * s, y + (a[1] + b[1]) * s];
  });
  const keeps = loop.every(([x, y], i) => { const j = (i + 1) % n; return (loop[j][0] - x) * (out[j][0] - out[i][0]) + (loop[j][1] - y) * (out[j][1] - out[i][1]) > 1e-9; });
  return keeps && !crosses(out) ? out : null;
}

/** One loop pulled up, drawn in towards the bottom and the top as the edge asks. */
function loft(k: Kernel, loop: P2[], height: number, edge: number, bevel: boolean): Manifold | null {
  if (!movedIn(loop, edge)) return null;
  const turn = quarter(edge, bevel);
  const layers = [...turn, ...[...turn].reverse().map(([i, up]): P2 => [i, height - up])].filter(([, z], i, all) => i === 0 || z > all[i - 1][1] + 1e-6);
  const n = loop.length;
  const points = new Float32Array(layers.length * n * 3);
  const triangles: number[] = [];
  layers.forEach(([inset, z], level) => {
    const ring = inset > 1e-9 ? movedIn(loop, inset) ?? loop : loop;
    ring.forEach(([x, y], i) => {
      points.set([x, y, z], (level * n + i) * 3);
      if (level + 1 < layers.length) {
        const [a, b] = [level * n + i, level * n + ((i + 1) % n)];
        triangles.push(a, b, b + n, a, b + n, a + n);
      }
    });
  });
  const last = (layers.length - 1) * n;
  for (const [a, b, c] of k.triangulate([movedIn(loop, edge)!])) triangles.push(a, c, b, last + a, last + b, last + c);
  return fromCorners(k, points, triangles);
}

/** A flat shape pulled up, with its edges softened all round. */
export function softPull(k: Kernel, loops: P2[][], height: number, edge: number, bevel: boolean): Manifold {
  if (edge < 1e-4) return flat(k, loops, (shape) => k.Manifold.extrude(shape, height));
  const plain = loops.length === 1 ? loft(k, loops[0], height, edge, bevel) : null;
  if (plain && plain.status() === "NoError") return plain;
  // Drawn in by the size of the edge, then grown again by a ball (or two cones), which rolls round every outside edge.
  const core = flat(k, loops, (shape) => (shape.isEmpty() ? k.Manifold.union([]) : k.Manifold.extrude(shape, Math.max(1e-3, height - 2 * edge))), (shape) => shape.offset(-edge, "Miter", 4));
  if (core.isEmpty()) return core;
  const flats = Math.min(32, flatsFor(2 * edge));
  const tool = bevel ? k.Manifold.revolve([[[0, -edge], [edge, 0], [0, edge]]], flats) : k.Manifold.sphere(edge, flats);
  return core.minkowskiSum(tool).translate([0, 0, edge]);
}

/** A ring-like solid from its cut shape beside the axis. */
const spin = (k: Kernel, loop: P2[], across: number, degrees = 360) => k.Manifold.revolve([loop], flatsFor(across), degrees);

export function softRing(k: Kernel, outside: number, inside: number, height: number, edge: number, bevel: boolean): Manifold {
  const [a, b] = [inside / 2, outside / 2];
  const turn = quarter(edge, bevel);
  const loop: P2[] = [
    ...turn.map(([i, u]): P2 => [b - i, u]), ...[...turn].reverse().map(([i, u]): P2 => [b - i, height - u]),
    ...turn.map(([i, u]): P2 => [a + i, height - u]), ...[...turn].reverse().map(([i, u]): P2 => [a + i, u]),
  ];
  return spin(k, loop, outside);
}

/** Widths of letters are in thousandths of the letter size, and a capital is 710 of those high. */
const CAPITAL = 710;
/** The usual thickness of a stroke, as a part of the height of a capital. */
export const STROKE = { normal: 0.115, bold: 0.195, light: 0.075 } as const;
export const wide = (text: string, tall: number): number => ([...text].reduce((sum, c) => sum + (LETTER_WIDTHS[c] ?? 0), 0) * tall) / CAPITAL;

export function letterLoops(text: string, tall: number): P2[][] {
  const scale = tall / CAPITAL;
  let at = -wide(text, tall) / 2 / scale;
  const loops: P2[][] = [];
  for (const c of text) {
    for (const part of (LETTERS[c] ?? "").split("|")) {
      const raw = part.split(" ").filter(Boolean).map((item) => { const bends = item.endsWith("~"); const [x, y] = (bends ? item.slice(0, -1) : item).split(",").map(Number); return { x, y, bends }; });
      if (raw.length < 3) continue;
      // Between two points that bend the line lies one halfway that is on it.
      const full = raw.flatMap((p, i) => { const q = raw[(i + 1) % raw.length]; return p.bends && q.bends ? [p, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, bends: false }] : [p]; });
      const first = full.findIndex((p) => !p.bends);
      const ring = [...full.slice(first), ...full.slice(0, first)];
      const loop: P2[] = [];
      ring.forEach((p, i) => {
        if (!p.bends) { loop.push([p.x, p.y]); return; }
        const [a, b] = [ring[(i + ring.length - 1) % ring.length], ring[(i + 1) % ring.length]];
        const steps = 6;
        for (let s = 1; s < steps; s += 1) { const t = s / steps; loop.push([(1 - t) ** 2 * a.x + 2 * t * (1 - t) * p.x + t * t * b.x, (1 - t) ** 2 * a.y + 2 * t * (1 - t) * p.y + t * t * b.y]); }
      });
      // The font goes round the other way: its outside loops run clockwise.
      loops.push(loop.reverse().map(([x, y]) => [(x + at) * scale, (y - CAPITAL / 2) * scale]));
    }
    at += LETTER_WIDTHS[c] ?? 0;
  }
  return loops;
}

/** How deep the grooves of a thread go. A sharp one is that of ISO metric screws, a square one that of lead screws. */
export const threadDepth = (v: Record<string, number>, form: string): number => v.pitch * (form === "square" ? 0.5 : 0.6134);

/** How many flat faces a thread is drawn with, once round, and how many steps it takes to climb one turn. */
const threadFlats = (v: Record<string, number>): number => (v.length / v.pitch > 25 ? 48 : Math.min(96, flatsFor(v.across)));
const threadSteps = (v: Record<string, number>): number => (v.length / v.pitch > 60 ? 16 : 24);
/** How far inside its round the flat faces of a drawn thread lie at most, as a share of the radius: each spans a flat and a step of the climb. */
export const threadSag = (v: Record<string, number>): number => 1 - Math.cos(Math.PI / threadFlats(v) + Math.PI / threadSteps(v));

function thread(k: Kernel, step: ResolvedStep): Manifold {
  const { v, options } = step;
  const cut = step.op === "cut";
  const [top, deep] = [(v.across + (cut ? v.play : 0)) / 2, threadDepth(v, options.form)];
  // Seen from the end, a screw is a single bump round a circle. Twisting that as it is pulled up gives the thread exactly.
  const [crest, side] = options.form === "square" ? [0.366, 0.134] : [0.125, 0.3541];
  const around = threadFlats(v);
  const loop: P2[] = [];
  for (let i = 0; i < around; i += 1) {
    const u = Math.abs(((i / around + 0.5) % 1) - 0.5);
    const r = top - deep * Math.min(1, Math.max(0, (u - crest / 2) / side));
    loop.push([r * Math.cos((2 * Math.PI * i) / around), r * Math.sin((2 * Math.PI * i) / around)]);
  }
  const turns = v.length / v.pitch;
  const levels = Math.max(1, Math.ceil(turns * threadSteps(v)));
  const over = cut ? PAST : 0;
  const rod = k.Manifold.extrude([loop], v.length + 2 * over, levels, (options.hand === "left" ? -360 : 360) * ((v.length + 2 * over) / v.pitch)).translate([0, 0, -over]);
  // Real screws start with a slope, so the first turn finds its way in.
  const slope = Math.min(deep, v.length / 3);
  if (cut) return rod;
  return rod.intersect(spin(k, [[0, 0], [top - slope, 0], [top, slope], [top, v.length - slope], [top - slope, v.length], [0, v.length]], v.across));
}

/** Half the angle that a tooth takes up at this distance from the middle, for teeth of the usual 20° kind. */
export function gearLoop(teeth: number, size: number, play: number, inside: boolean): P2[] {
  const pitch = (teeth * size) / 2;
  const base = pitch * Math.cos(Math.PI / 9);
  const [low, high] = inside ? [pitch - size, pitch + 1.25 * size] : [Math.max(pitch - 1.25 * size, pitch * 0.2), pitch + size];
  const inv = (a: number) => Math.tan(a) - a;
  const half = (r: number) => {
    const a = Math.acos(Math.min(1, base / Math.max(r, base)));
    return Math.PI / (2 * teeth) + ((inside ? 1 : -1) * play) / 2 / (2 * pitch) + inv(Math.PI / 9) - inv(a);
  };
  const steps = 10;
  const from = Math.max(low, base);
  const flank: P2[] = [];
  if (low < base) flank.push([low, half(base)]);
  for (let i = 0; i <= steps; i += 1) { const r = from + ((high - from) * i) / steps; flank.push([r, Math.max(half(r), 0)]); }
  const loop: P2[] = [];
  const put = (r: number, a: number) => loop.push([r * Math.cos(a), r * Math.sin(a)]);
  for (let t = 0; t < teeth; t += 1) {
    const middle = (2 * Math.PI * t) / teeth;
    for (const [r, a] of flank) put(r, middle - a);
    for (let i = flank.length - 1; i >= 0; i -= 1) if (flank[i][1] > 1e-9 || i < flank.length - 1) put(flank[i][0], middle + flank[i][1]);
    // Along the bottom to the next tooth.
    const [stop, next] = [middle + flank[0][1], middle + (2 * Math.PI) / teeth - flank[0][1]];
    for (let i = 1; i < 3; i += 1) put(low, stop + ((next - stop) * i) / 3);
  }
  return loop;
}

function gear(k: Kernel, step: ResolvedStep): Manifold {
  const { v, options } = step;
  const inside = options.side === "in";
  const [teeth, m] = [Math.round(v.teeth), v.tooth];
  const loop = gearLoop(teeth, m, v.play, inside);
  const wide_ = teeth * m + (inside ? 2 * (1.25 * m + v.rim) : 0);
  const round = (r: number): P2[] => { const n = flatsFor(2 * r); return Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]); };
  const lean = (h: number) => ((Math.tan((v.slant * Math.PI) / 180) * h) / ((teeth * m) / 2)) * (180 / Math.PI);
  const levels = Math.max(1, Math.ceil(Math.abs(lean(v.thick)) / 4));
  const pull = (h: number, lower: number): Manifold => {
    const twist = lean(h);
    return (Math.abs(twist) < 1e-9 ? k.Manifold.extrude([loop], h) : k.Manifold.extrude([loop], h, levels, twist)).translate([0, 0, lower]);
  };
  const [from, to] = inside ? [-PAST, v.thick + PAST] : [0, v.thick];
  // An arrow is two halves that lean opposite ways and meet in the middle.
  let body: Manifold;
  if (options.run === "arrow" && Math.abs(v.slant) > 1e-9) {
    const upper = pull(to - v.thick / 2, 0);
    body = upper.translate([0, 0, v.thick / 2]).add(upper.scale([1, 1, -1]).translate([0, 0, v.thick / 2]));
  } else body = pull(to - from, from);
  if (inside) return k.Manifold.extrude([round(wide_ / 2)], v.thick).subtract(body);
  return v.bore > 0 ? body.subtract(k.Manifold.cylinder(v.thick + 2 * PAST, v.bore / 2, v.bore / 2, flatsFor(v.bore)).translate([0, 0, -PAST])) : body;
}

function spring(k: Kernel, { v, options }: ResolvedStep): Manifold {
  const [r, w] = [(v.outside - v.wire) / 2, v.wire / 2];
  const around = v.turns > 30 ? 16 : 32;
  const levels = Math.max(8, Math.ceil(v.turns * (v.turns > 60 ? 24 : 48)));
  const rise = v.length - v.wire;
  const hand = options.hand === "left" ? -1 : 1;
  const long = Math.hypot(2 * Math.PI * r * v.turns, rise);
  const [flatPart, upPart] = [(2 * Math.PI * r * v.turns) / long, rise / long];
  const points = new Float32Array((levels + 1) * around * 3 + 6);
  const triangles: number[] = [];
  for (let i = 0; i <= levels; i += 1) {
    const a = hand * 2 * Math.PI * v.turns * (i / levels);
    const [c, s, z] = [Math.cos(a), Math.sin(a), w + rise * (i / levels)];
    for (let j = 0; j < around; j += 1) {
      const b = (2 * Math.PI * j) / around;
      const [out, up] = [w * Math.cos(b), w * Math.sin(b)];
      // The wire's own cut is square to the way it runs, which climbs a little.
      const o = (i * around + j) * 3;
      points[o] = (r + out) * c + up * upPart * s * hand;
      points[o + 1] = (r + out) * s - up * upPart * c * hand;
      points[o + 2] = z + up * flatPart;
      if (i < levels) {
        const [p, q] = [i * around + j, i * around + ((j + 1) % around)];
        const quad = [p, p + around, q, q, p + around, q + around];
        triangles.push(...(hand > 0 ? quad : [quad[0], quad[2], quad[1], quad[3], quad[5], quad[4]]));
      }
    }
  }
  const end = (levels + 1) * around;
  for (const [index, ring, turn] of [[end, 0, 1], [end + 1, levels * around, -1]]) {
    for (let n = 0; n < 3; n += 1) { let sum = 0; for (let j = 0; j < around; j += 1) sum += points[(ring + j) * 3 + n]; points[index * 3 + n] = sum / around; }
    for (let j = 0; j < around; j += 1) { const [p, q] = [ring + j, ring + ((j + 1) % around)]; triangles.push(...(turn * hand > 0 ? [index, p, q] : [index, q, p])); }
  }
  return fromCorners(k, points, triangles);
}

function drawn(k: Kernel, { v, options, outline }: ResolvedStep): Manifold {
  const loop = loopOf(outline ?? [], options.line === "smooth");
  if (options.made === "spun") return spin(k, loop.map(([x, y]) => [Math.max(0, x), y]), 2 * Math.max(...loop.map((p) => p[0])), v.round);
  if (Math.abs(v.twist) > 1e-9) return flat(k, [loop], (shape) => k.Manifold.extrude(shape, v.height, Math.max(1, Math.ceil(Math.abs(v.twist) / 5)), v.twist));
  return softPull(k, [loop], v.height, v.edge, options.edges === "bevel");
}

/** Shapes for finer work. */
export function buildDetail(k: Kernel, step: ResolvedStep): Manifold {
  const { v, options } = step;
  const cut = step.op === "cut";
  switch (step.kind) {
    case "ball": {
      const r = v.across / 2;
      const steps = flatsFor(v.across) / 2;
      const from = options.part === "half" ? 0 : -Math.PI / 2;
      const loop = Array.from({ length: steps + 1 }, (_, i): P2 => { const a = from + ((Math.PI / 2 - from) * i) / steps; return [i === steps ? 0 : r * Math.cos(a), r * Math.sin(a)]; });
      const ball = spin(k, from ? [[0, -r], ...loop.slice(1)] : [[0, 0], ...loop], v.across);
      return from ? ball.translate([0, 0, r]) : ball;
    }
    case "cone": return v.across > 0
      ? k.Manifold.cylinder(v.height, v.across / 2, v.top / 2, flatsFor(Math.max(v.across, v.top)))
      : k.Manifold.cylinder(v.height, v.top / 2, 0, flatsFor(v.top)).scale([1, 1, -1]).translate([0, 0, v.height]);
    case "polygon": {
      const n = Math.round(v.sides);
      const r = v.across / 2 / Math.cos(Math.PI / n);
      const loop = (inset: number): P2[] => Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * (i + 0.5)) / n; const out = r - inset / Math.cos(Math.PI / n); return [out * Math.cos(a), out * Math.sin(a)]; });
      if (v.edge < 1e-4) return k.Manifold.extrude([loop(0)], v.height);
      return k.Manifold.hull(quarter(v.edge, options.edges === "bevel").flatMap(([inset, up]) => loop(inset).flatMap(([x, y]): Vec[] => [[x, y, up], [x, y, v.height - up]])));
    }
    case "donut": {
      const r = v.thick / 2;
      const n = flatsFor(v.thick);
      return spin(k, Array.from({ length: n }, (_, i) => [(v.outside - v.thick) / 2 + r * Math.cos((2 * Math.PI * i) / n), r + r * Math.sin((2 * Math.PI * i) / n)]), v.outside);
    }
    case "drawn": return drawn(k, step);
    case "text": {
      const loops = letterLoops(step.text ?? "", v.tall);
      const grow = ((STROKE[options.weight as keyof typeof STROKE] - STROKE.normal) / 2) * v.tall;
      const words = flat(k, loops, (shape) => k.Manifold.extrude(shape, v.deep + (cut ? PAST : 0)), grow ? (shape) => shape.offset(grow, "Round", 2, 16) : undefined);
      // Raised letters stand on their place, cut ones go down from it: a deeper cut has to reach further in.
      return cut ? words.translate([0, 0, -v.deep]) : words;
    }
    case "thread": return thread(k, step);
    case "gear": return gear(k, step);
    case "spring": return spring(k, step);
    case "screwhole": {
      const [r, head] = [v.across / 2, v.head / 2];
      const loop: P2[] = options.sink === "round"
        ? [[0, -v.depth], [r, -v.depth], [r, -v.headDeep], [head, -v.headDeep], [head, PAST], [0, PAST]]
        : [[0, -v.depth], [r, -v.depth], [r, -(head - r)], [head + PAST, PAST], [0, PAST]];
      const hole = spin(k, loop, v.head);
      return options.along === "x" ? hole.rotate([0, 90, 0]) : options.along === "y" ? hole.rotate([-90, 0, 0]) : hole;
    }
    default: throw new Error(`No shape for ${step.kind}`);
  }
}
