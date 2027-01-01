import type { Vec } from "../build/types";
import { facing, type Triangles } from "./grid";
import type { Skin } from "./solid";

export const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const far = (a: Vec, b: Vec): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A round hole in a part, from one end of its middle line to the other. */
/** `deep`: a thread, whose turns reach this far in from its radius. It is held by its turns, which lean every way. */
export interface Bore { from: Vec; to: Vec; r: number; deep?: number }
/** A piece of the part's skin. */
export type Region =
  /** The end of the part on this side. */
  | { kind: "end"; toward: Vec }
  /** What rests on something below, near this end. */
  | { kind: "rest"; toward: Vec; down: Vec }
  /** Everything facing this way that has nothing above it. */
  | { kind: "open"; toward: Vec }
  /** The same, but only a strip across the middle of its length. */
  | { kind: "middle"; toward: Vec; along: Vec }
  /** The lowest strip of the side that leans on something. `grip`: held every way, as by a fixing. */
  | { kind: "heel"; toward: Vec; down: Vec; grip?: boolean }
  /**
   * The flat side that lies against a wall. A wall only pushes back: it holds the part where the part presses on it, against moving into it,
   * and nowhere else. It does not pull and it does not stop sliding. Where the part presses is found from the push itself.
   */
  | { kind: "leans"; toward: Vec }
  /** `grip`: a screw with a head sits in each, so they also hold against being pulled along the hole. Without it they are pins. */
  | { kind: "bores"; bores: Bore[]; grip?: boolean }
  /** The whole face or rounding that each of these spots lies on. */
  | { kind: "faces"; at: Vec[] };

const span = (tri: Triangles, d: Vec): [number, number] => {
  let [low, high] = [Infinity, -Infinity];
  for (let i = 0; i < tri.corners.length; i += 3) { const v = tri.corners[i] * d[0] + tri.corners[i + 1] * d[1] + tri.corners[i + 2] * d[2]; if (v < low) low = v; if (v > high) high = v; }
  return [low, high];
};
/** How far a line from here goes before it meets the skin, or Infinity. */
export function reach(tri: Triangles, from: Vec, d: Vec): number {
  const c = tri.corners;
  let best = Infinity;
  for (let p = 0; p < c.length; p += 9) {
    const e: Vec = [c[p + 3] - c[p], c[p + 4] - c[p + 1], c[p + 5] - c[p + 2]];
    const f: Vec = [c[p + 6] - c[p], c[p + 7] - c[p + 1], c[p + 8] - c[p + 2]];
    const h = cross(d, f);
    const a = dot(e, h);
    if (Math.abs(a) < 1e-12) continue;
    const s: Vec = [from[0] - c[p], from[1] - c[p + 1], from[2] - c[p + 2]];
    const u = dot(s, h) / a;
    if (u < 0 || u > 1) continue;
    const q = cross(s, e);
    const v = dot(d, q) / a;
    if (v < 0 || u + v > 1) continue;
    const t = dot(f, q) / a;
    if (t > 1e-6 && t < best) best = t;
  }
  return best;
}

/** Triangles that run on smoothly from the one nearest to a spot. */
export function faceAt(tri: Triangles, at: Vec): Set<number> {
  const c = tri.corners;
  let [first, best] = [0, Infinity];
  const normals = Array.from({ length: tri.count }, (_, t) => { const n = facing(c, t); const l = Math.hypot(...n) || 1; return n.map((v) => v / l) as Vec; });
  for (let t = 0; t < tri.count; t += 1) {
    const d = toTriangle(c, t, at);
    if (d < best) { best = d; first = t; }
  }
  const size = Math.max(...tri.high.map((v, i) => v - tri.low[i]));
  const name = (p: number) => `${Math.round((c[p] / size) * 1e5)},${Math.round((c[p + 1] / size) * 1e5)},${Math.round((c[p + 2] / size) * 1e5)}`;
  const edges = new Map<string, number[]>();
  const sides = (t: number) => { const k = [0, 3, 6].map((i) => name(t * 9 + i)); return [[k[0], k[1]], [k[1], k[2]], [k[2], k[0]]].map((pair) => pair.sort().join("|")); };
  for (let t = 0; t < tri.count; t += 1) for (const side of sides(t)) edges.set(side, [...(edges.get(side) ?? []), t]);
  const found = new Set([first]);
  const flat = [first];
  while (flat.length) {
    const t = flat.pop()!;
    for (const side of sides(t)) for (const next of edges.get(side)!) if (!found.has(next) && dot(normals[t], normals[next]) > 0.93) { found.add(next); flat.push(next); }
  }
  return found;
}
export function toTriangle(c: Float64Array, t: number, at: Vec): number {
  const [a, b, d] = [0, 3, 6].map((i) => [c[t * 9 + i], c[t * 9 + i + 1], c[t * 9 + i + 2]] as Vec);
  const n = facing(c, t);
  const l = Math.hypot(...n);
  const minus = (p: Vec, q: Vec): Vec => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  if (l > 0 && [[a, b], [b, d], [d, a]].every(([p, q]) => dot(cross(minus(q, p), minus(at, p)), n) >= 0)) return Math.abs(dot(minus(at, a), n)) / l;
  return Math.min(...[[a, b], [b, d], [d, a]].map(([p, q]) => { const e = minus(q, p); const k = Math.max(0, Math.min(1, dot(minus(at, p), e) / Math.max(1e-12, dot(e, e)))); return far(at, [p[0] + k * e[0], p[1] + k * e[1], p[2] + k * e[2]]); }));
}

/** Says for every spot on the skin whether it belongs to a region. */
export function pickSkin(tri: Triangles, region: Region): (skin: readonly Skin[]) => Skin[] {
  switch (region.kind) {
    case "end": case "rest": {
      const d = region.toward;
      const [low, high] = span(tri, d);
      const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec[];
      // The biggest a flat end could be: the box around the part, seen from that side.
      const box = axes.map((axis) => { const [a, b] = span(tri, axis); return b - a; });
      const seen = Math.abs(d[0]) * box[1] * box[2] + Math.abs(d[1]) * box[0] * box[2] + Math.abs(d[2]) * box[0] * box[1];
      return (skin) => {
        const take = (band: number) => skin.filter((q) => high - dot(q.at, d) <= band * (high - low) + 1e-6);
        if (region.kind === "rest") {
          for (const [band, least] of [[0.05, 0.9], [0.05, 0.3], [0.12, 0.05], [0.25, 0.05]]) { const found = take(band).filter((q) => dot(q.out, region.down) > least); if (found.length) return found; }
          return take(0.05);
        }
        // A flat rim can be narrow, as on a box or a tube. It still is all there is to press on.
        const flat = skin.filter((q) => high - dot(q.at, d) <= 0.0005 * (high - low) + 1e-6 && dot(q.out, d) > 0.999);
        const flatArea = flat.reduce((sum, q) => sum + q.area, 0);
        if (flatArea > 0.03 * seen) return flat;
        const facingIt = (list: Skin[]) => list.reduce((sum, q) => sum + q.area * Math.max(0, dot(q.out, d)), 0);
        // Feet and bosses: small flat ends with nothing else near them that faces the same way. The part stands on those, or is pushed there,
        // and on nothing else. Held by a band of its height instead, a thin leg is gripped by its sides and comes out shorter than it is; and a
        // push on top of a small boss that stands a little proud was laid on the wide face below it as well. What tells a flat end from the crown
        // of a rounding is that it stops: a hair further in, no more of the skin faces that way. The sides of a leg that leans face it a little.
        if (flatArea > 0) {
          if (facingIt(take(0.08)) <= 1.02 * flatArea) return flat;
          const squarely = (band: number) => facingIt(take(band).filter((q) => dot(q.out, d) > 0.5));
          if (squarely(0.002) <= 1.02 * flatArea || squarely(0.005) <= 1.25 * flatArea) return flat;
          // Softened edges round a flat end: more of the skin faces that way for a little, and then no more.
          for (const band of [0.01, 0.02, 0.04]) if (squarely(band) <= 5 * flatArea && squarely(band + 0.01) <= 1.02 * squarely(band)) return flat;
        }
        for (const band of [0.0005, 0.01, 0.02, 0.04, 0.08]) { const found = take(band); if (facingIt(found) > 0.15 * seen) return band < 0.001 ? found.filter((q) => dot(q.out, d) > 0.5) : found; }
        return take(0.12);
      };
    }
    case "open": case "middle": return (skin) => {
      const size = 1e-4 * Math.max(...tri.high.map((v, i) => v - tri.low[i]));
      const open = (list: readonly Skin[]) => list.filter((q) => dot(q.out, region.toward) > 0.5 && reach(tri, q.at.map((v, i) => v + q.out[i] * size) as Vec, region.toward) === Infinity);
      if (region.kind === "open") return open(skin);
      const [low, high] = span(tri, region.along);
      const off = (q: Skin) => Math.abs(dot(q.at, region.along) - (low + high) / 2) / (high - low);
      for (const band of [0.03, 0.08, 0.2]) { const found = open(skin.filter((q) => off(q) < band)); if (found.length) return found; }
      return open(skin);
    };
    case "leans": {
      const side = span(tri, region.toward)[1];
      const size = Math.max(...tri.high.map((v, i) => v - tri.low[i]));
      return (skin) => skin.filter((q) => dot(q.out, region.toward) > 0.9 && side - dot(q.at, region.toward) < 0.01 * size);
    }
    case "heel": {
      const [side, foot] = [span(tri, region.toward)[1], span(tri, region.down)];
      const size = Math.max(...tri.high.map((v, i) => v - tri.low[i]));
      return (skin) => skin.filter((q) => dot(q.out, region.toward) > 0.9 && side - dot(q.at, region.toward) < 0.01 * size && foot[1] - dot(q.at, region.down) < 0.12 * (foot[1] - foot[0]));
    }
    case "bores": return (skin) => skin.filter((q) => region.bores.some(({ from, to, r, deep }) => {
      const line: Vec = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
      const l = Math.hypot(...line);
      const v: Vec = [q.at[0] - from[0], q.at[1] - from[1], q.at[2] - from[2]];
      const k = dot(v, line) / l / l;
      if (k < -0.01 || k > 1.01) return false;
      const side: Vec = [v[0] - k * line[0], v[1] - k * line[1], v[2] - k * line[2]];
      const far = Math.hypot(...side);
      if (deep) return far > r - deep - 0.06 * r && far < 1.06 * r && dot(q.out, side) < -0.2 * far;
      return Math.abs(far - r) < 0.06 * r && dot(q.out, side) < -0.5 * r;
    }));
    case "faces": {
      const all = new Set(region.at.flatMap((at) => [...faceAt(tri, at)]));
      return (skin) => skin.filter((q) => all.has(q.t));
    }
  }
}
