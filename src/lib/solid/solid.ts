import { ShapeUtils, Vector2 } from "three";
import type { MeshData } from "../build/shape";

export type P2 = [x: number, y: number];
export type P3 = [x: number, y: number, z: number];

export const loop = (r: number, [x, y]: P2 = [0, 0], steps = 32): P2[] => Array.from({ length: steps }, (_, k) => [x + r * Math.cos((2 * Math.PI * k) / steps), y + r * Math.sin((2 * Math.PI * k) / steps)]);
/** A box with round corners, against the clock. */
export function rounded([x0, x1]: P2, [y0, y1]: P2, r = 0, steps = 4): P2[] {
  const by = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
  if (by <= 0) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  return ([[x1 - by, y0 + by, -90], [x1 - by, y1 - by, 0], [x0 + by, y1 - by, 90], [x0 + by, y0 + by, 180]] as const).flatMap(([x, y, from]) =>
    Array.from({ length: steps + 1 }, (_, k): P2 => { const a = ((from + (90 * k) / steps) * Math.PI) / 180; return [x + by * Math.cos(a), y + by * Math.sin(a)]; }));
}
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: P3): P3 => { const size = Math.hypot(...a) || 1; return [a[0] / size, a[1] / size, a[2] / size]; };
const less = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Puts simple bodies together to one mesh that is only looked at. Round things get smooth sides. */
export class Solid {
  private points: number[] = [];
  private triangles: number[] = [];
  private put(at: P3, n: P3) { this.points.push(...at, ...n); return this.points.length / 6 - 1; }
  get empty() { return !this.triangles.length; }
  /** A flat face with corners against the clock as seen from outside. It has to be convex. */
  face(...corners: P3[]) {
    let n: P3 = [0, 0, 0];
    corners.forEach((a, k) => { const c = cross(a, corners[(k + 1) % corners.length]); n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]]; });
    n = unit(n);
    const at = corners.map((corner) => this.put(corner, n));
    for (let k = 2; k < at.length; k += 1) this.triangles.push(at[0], at[k - 1], at[k]);
    return this;
  }
  /** From one outline to another with as many points. */
  private skin(a: P2[], za: number, b: P2[], zb: number) { a.forEach((p, k) => { const j = (k + 1) % a.length; this.face([...p, za], [...a[j], za], [...b[j], zb], [...b[k], zb]); }); }
  /** A block, if wanted with round corners and its upper edge broken, as moulded ones have. */
  block(x: P2, y: P2, z: P2, r = 0, bevel = 0): this {
    const low = rounded(x, y, r);
    const top = bevel ? rounded([x[0] + bevel, x[1] - bevel], [y[0] + bevel, y[1] - bevel], Math.max(0, r - bevel)) : low;
    if (top.length !== low.length) return this.block(x, y, z, Math.max(r, bevel * 1.2), bevel);
    this.skin(low, z[0], low, z[1] - bevel);
    if (bevel) this.skin(low, z[1] - bevel, top, z[1]);
    this.face(...top.map(([a, b]): P3 => [a, b, z[1]]));
    this.face(...low.map(([a, b]): P3 => [a, b, z[0]]).reverse());
    return this;
  }
  /** Any outline pulled up, with holes in it. Without `faces` only its walls. */
  prism(outline: P2[], holes: P2[][], z: P2, faces = true) {
    const right = (list: P2[], ccw: boolean) => (ShapeUtils.isClockWise(list.map(([a, b]) => new Vector2(a, b))) === ccw ? [...list].reverse() : list);
    const [out, inner] = [right(outline, true), holes.map((hole) => right(hole, false))];
    for (const line of [out, ...inner]) this.skin(line, z[0], line, z[1]);
    if (faces) { this.sheet(out, inner, z[1], true); this.sheet(out, inner, z[0], false); }
    return this;
  }
  /** One flat face with holes, seen from above or from below. */
  sheet(outline: P2[], holes: P2[][], z: number, up: boolean) {
    const all = [outline, ...holes].flat();
    const at = all.map((p) => this.put([...p, z], [0, 0, up ? 1 : -1]));
    const flat = (list: P2[]) => list.map(([a, b]) => new Vector2(a, b));
    for (const [a, b, c] of ShapeUtils.triangulateShape(flat(outline), holes.map(flat))) {
      const turn = (all[b][0] - all[a][0]) * (all[c][1] - all[a][1]) - (all[b][1] - all[a][1]) * (all[c][0] - all[a][0]) > 0;
      if (turn === up) this.triangles.push(at[a], at[b], at[c]); else this.triangles.push(at[a], at[c], at[b]);
    }
    return this;
  }
  /** Turned about a line from one point towards another: distances from it, and how far along. Corners between pieces stay sharp unless told. */
  turned(from: P3, to: P3, line: P2[], smooth = false, steps = 28) {
    const along = unit(less(to, from));
    const u = unit(cross(along, Math.abs(along[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
    const v = cross(along, u);
    const spot = ([r, l]: P2, a: number): P3 => [0, 1, 2].map((k) => from[k] + along[k] * l + r * (u[k] * Math.cos(a) + v[k] * Math.sin(a))) as P3;
    const slope = (a: P2, b: P2): P2 => { const [dr, dl] = [b[0] - a[0], b[1] - a[1]]; const size = Math.hypot(dr, dl) || 1; return [dl / size, -dr / size]; };
    const ways = line.slice(1).map((p, k) => slope(line[k], p));
    const normal = ([r, l]: P2, a: number): P3 => unit([0, 1, 2].map((k) => r * (u[k] * Math.cos(a) + v[k] * Math.sin(a)) + along[k] * l) as P3);
    const mean = (a: P2 | undefined, b: P2 | undefined): P2 => (a && b ? [a[0] + b[0], a[1] + b[1]] : a ?? b!);
    for (let k = 0; k < ways.length; k += 1) {
      const [n0, n1] = smooth ? [mean(ways[k - 1], ways[k]), mean(ways[k], ways[k + 1])] : [ways[k], ways[k]];
      const rows = Array.from({ length: steps + 1 }, (_, j) => { const a = (2 * Math.PI * j) / steps; return [this.put(spot(line[k], a), normal(n0, a)), this.put(spot(line[k + 1], a), normal(n1, a))]; });
      for (let j = 0; j < steps; j += 1) {
        const [[a, d], [b, c]] = [rows[j], rows[j + 1]];
        if (line[k][0] > 1e-9) this.triangles.push(a, b, c);
        if (line[k + 1][0] > 1e-9) this.triangles.push(a, c, d);
      }
    }
    return this;
  }
  /** A round bar, or a cone. */
  bar(from: P3, to: P3, r: number, r2 = r, steps = 28) { const long = Math.hypot(...less(to, from)); return this.turned(from, to, [[0, 0], [r, 0], [r2, long], [0, long]], false, steps); }
  /** A standing round body with its upper edge broken. */
  drum([x, y]: P2, r: number, [z0, z1]: P2, bevel = 0, steps = 40) { return this.turned([x, y, z0], [x, y, z1], [[0, 0], [r, 0], [r, z1 - z0 - bevel], [r - bevel, z1 - z0], [0, z1 - z0]], false, steps); }
  /** A ball, or part of one between two angles from -90 to 90 along its axis, stretched if wanted. */
  ball(at: P3, r: number, [from, to]: P2 = [-90, 90], tall = r, steps = 28) {
    const n = Math.max(4, Math.round((to - from) / 12));
    const line = Array.from({ length: n + 1 }, (_, k): P2 => { const a = ((from + ((to - from) * k) / n) * Math.PI) / 180; return [Math.max(0, r * Math.cos(a)), tall * Math.sin(a)]; });
    return this.turned(at, [at[0], at[1], at[2] + 1], line, true, steps);
  }
  /** A ring like a tyre about a line. */
  tyre(at: P3, along: P3, r: number, thick: number, wide = thick, steps = 40) {
    return this.turned(at, [at[0] + along[0], at[1] + along[1], at[2] + along[2]], Array.from({ length: 17 }, (_, k): P2 => { const a = (2 * Math.PI * k) / 16; return [r + thick * Math.cos(a), wide * Math.sin(a)]; }), true, steps);
  }
  /** A bent wire. */
  wire(line: P3[], r: number, steps = 12) { line.slice(1).forEach((p, k) => { this.bar(line[k], p, r, r, steps); if (k) this.ball(line[k], r, [-90, 90], r, steps); }); return this; }
  /** Flat strips, like print. */
  strips(lines: { points: P2[]; width: number }[], z: number, up = true) {
    for (const { points, width } of lines) points.slice(1).forEach((b, k) => {
      const a = points[k];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [dx, dy] = [((b[0] - a[0]) / long) * (width / 2), ((b[1] - a[1]) / long) * (width / 2)];
      const box: P3[] = [[a[0] - dx + dy, a[1] - dy - dx, z], [b[0] + dx + dy, b[1] + dy - dx, z], [b[0] + dx - dy, b[1] + dy + dx, z], [a[0] - dx - dy, a[1] - dy + dx, z]];
      this.face(...(up ? box : box.reverse()));
    });
    return this;
  }
  /** Takes over another mesh with its points moved. `flip` when moving turns it inside out. */
  add({ points, triangles }: MeshData, move: (at: P3) => P3, flip = false, tilt: (n: P3) => P3 = move) {
    const from = this.points.length / 6;
    for (let k = 0; k < points.length; k += 6) this.put(move([points[k], points[k + 1], points[k + 2]]), tilt([points[k + 3], points[k + 4], points[k + 5]]));
    for (let k = 0; k < triangles.length; k += 3) { const [a, b, c] = [from + triangles[k], from + triangles[k + 1], from + triangles[k + 2]]; if (flip) this.triangles.push(a, c, b); else this.triangles.push(a, b, c); }
    return this;
  }
  done(): MeshData { return { points: new Float32Array(this.points), triangles: new Uint32Array(this.triangles) }; }
}

/** One material of a thing: bodies in it are drawn as one. */
export interface Bit { key: string; mesh: MeshData; colour: string; of: string; dyed: boolean }
/** Collects bodies by what they are made of. */
export class Kit {
  private made = new Map<string, { solid: Solid; colour: string; of: string; dyed: boolean }>();
  /** Bare metals show their own colour; everything else has the one it is given. */
  of(colour: string, of = "plastic", dyed = !["shaft", "steel", "aluminium", "brass", "copper", "iron", "spring", "tin", "gold", "stainless"].includes(of)): Solid {
    const key = `${of}${colour}${dyed}`;
    if (!this.made.has(key)) this.made.set(key, { solid: new Solid(), colour, of, dyed });
    return this.made.get(key)!.solid;
  }
  bits(): Bit[] { return [...this.made].flatMap(([key, { solid, ...rest }]) => (solid.empty ? [] : [{ key, mesh: solid.done(), ...rest }])); }
}
