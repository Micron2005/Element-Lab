import type { MeshData } from "../build/shape";
import { coilOutline, coilTall, blockOf, bundleWide, steelThick, turnsOnLayer } from "./motor";
import { lineAt, type Point } from "./flat";
import type { EngineDesign, MotorDesign } from "./types";

/** Everything here is in millimetres. */
export interface Piece { id: string; part: string; mesh: MeshData; colour: string; /** What moves it, and how. */ moves?: "spin" | "piston" | "rod" | "crank" | "slide" | "swing"; phase?: number; at?: number }
export type P = [number, number];
type V = [number, number, number];

export class Shape {
  private points: number[] = [];
  private triangles: number[] = [];
  /** A flat face with four corners, seen from the side where they go anticlockwise. */
  face(a: V, b: V, c: V, d: V) {
    const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let size = Math.hypot(...n);
    if (size < 1e-12) {
      const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      n = [w[1] * v[2] - w[2] * v[1], w[2] * v[0] - w[0] * v[2], w[0] * v[1] - w[1] * v[0]];
      size = Math.hypot(...n) || 1;
    }
    const at = this.points.length / 6;
    for (const p of [a, b, c, d]) this.points.push(...p, n[0] / size, n[1] / size, n[2] / size);
    this.triangles.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  /** Between two lines with as many points, from one height to another. Both lines go anticlockwise and `a` is the outer one. */
  band(a: P[], b: P[], low: number, high: number, closed: boolean) {
    const last = closed ? a.length : a.length - 1;
    for (let k = 0; k < last; k += 1) {
      const j = (k + 1) % a.length;
      this.face([...a[k], high], [...a[j], high], [...b[j], high], [...b[k], high]);
      this.face([...b[k], low], [...b[j], low], [...a[j], low], [...a[k], low]);
      this.face([...a[k], low], [...a[j], low], [...a[j], high], [...a[k], high]);
      this.face([...b[j], low], [...b[k], low], [...b[k], high], [...b[j], high]);
    }
    if (!closed) {
      const end = a.length - 1;
      this.face([...b[0], low], [...a[0], low], [...a[0], high], [...b[0], high]);
      this.face([...a[end], low], [...b[end], low], [...b[end], high], [...a[end], high]);
    }
    return this;
  }
  ring(inner: number, outer: number, low: number, high: number, steps = 64, at: P = [0, 0]) {
    const loop = (r: number): P[] => Array.from({ length: steps }, (_, k) => [at[0] + r * Math.cos((2 * Math.PI * k) / steps), at[1] + r * Math.sin((2 * Math.PI * k) / steps)]);
    return this.band(loop(outer), loop(inner), low, high, true);
  }
  box(x: P, y: P, z: P) {
    return this.band([[x[1], y[0]], [x[1], y[1]]], [[x[0], y[0]], [x[0], y[1]]], z[0], z[1], false);
  }
  /** Turned on a lathe: a closed outline of distances from the axis and heights, going up on the outside. */
  lathe(outline: P[], steps = 48) {
    for (let k = 0; k < steps; k += 1) {
      const [u, w] = [(2 * Math.PI * k) / steps, (2 * Math.PI * (k + 1)) / steps];
      const at = ([r, z]: P, by: number): V => [r * Math.cos(by), r * Math.sin(by), z];
      outline.forEach((p, i) => { const q = outline[(i + 1) % outline.length]; if (p[0] > 1e-9 || q[0] > 1e-9) this.face(at(p, u), at(p, w), at(q, w), at(q, u)); });
    }
    return this;
  }
  done(): MeshData { return { points: new Float32Array(this.points), triangles: new Uint32Array(this.triangles) }; }
  /** Lays what stands along z down along x or y. */
  laid(axis: "x" | "y", by = 0): MeshData {
    const { points, triangles } = this.done();
    for (let i = 0; i < points.length; i += 3) {
      const [x, y, z] = [points[i], points[i + 1], points[i + 2]];
      const move = i % 6 === 0 ? by : 0;
      if (axis === "x") { points[i] = z + move; points[i + 1] = x; points[i + 2] = y; } else { points[i] = y; points[i + 1] = z + move; points[i + 2] = x; }
    }
    return { points, triangles };
  }
}
export const turned = (points: P[], by: number): P[] => points.map(([x, y]) => [x * Math.cos(by) - y * Math.sin(by), x * Math.sin(by) + y * Math.cos(by)]);
export const PHASES = ["#d08a45", "#4fa79a", "#9a86d6"];

/** `apart` pulls the layers away from each other, to see between them. */
export function motorPieces(motor: MotorDesign, apart: number): Piece[] {
  const out: Piece[] = [];
  const tall = coilTall(motor) * 1000;
  const away = apart * motor.out * 0.45;
  const steel = steelThick(motor) * 1000;
  // Coils.
  const outline = coilOutline(motor);
  const flat = (line: Point[]): P[] => line.map(({ x, y }) => [x * 1000, y * 1000]);
  const shapes = PHASES.map(() => new Shape());
  const [low, high] = [motor.gap, motor.gap + tall];
  const laps = motor.coils === "wire" ? 1 : Math.min(16, turnsOnLayer(motor));
  for (let k = 0; k < motor.count; k += 1) {
    const by = (2 * Math.PI * k) / motor.count;
    for (let lap = 0; lap < laps; lap += 1) {
      const [from, to] = motor.coils === "wire" ? [0, bundleWide(motor)] : [lap * (motor.track + motor.space), lap * (motor.track + motor.space) + motor.track].map((n) => n / 1000);
      const [a, b] = [lineAt(outline, from), lineAt(outline, to)];
      if (a && b) shapes[k % 3].band(turned(flat(a), by), turned(flat(b), by), motor.coils === "wire" ? low : high - 0.02, motor.coils === "wire" ? high : high + Math.max(0.05, motor.copper / 1000), true);
    }
  }
  shapes.forEach((shape, k) => out.push({ id: `coils${k}`, part: "coils", mesh: shape.done(), colour: PHASES[k] }));
  if (motor.coils === "board") out.push({ id: "board", part: "coils", mesh: new Shape().ring(motor.hole / 2, motor.out / 2, low, high, 96).done(), colour: "#1f5c43" });
  // Magnets, steel behind them and the shaft.
  const block = blockOf(motor);
  const side = (bottom: number, top: number, n: 1 | 2) => {
    const poles = [new Shape(), new Shape()];
    for (let k = 0; k < motor.poles; k += 1) {
      const by = (2 * Math.PI * k) / motor.poles;
      const shape = poles[k % 2];
      if (block.shape === "arc") {
        const steps = Math.max(3, Math.ceil(block.span! / 0.08));
        const arc = (r: number): P[] => Array.from({ length: steps + 1 }, (_, j) => { const angle = by - block.span! / 2 + (block.span! * j) / steps; return [r * 1000 * Math.cos(angle), r * 1000 * Math.sin(angle)]; });
        shape.band(arc(block.outer!), arc(Math.max(1e-5, block.inner!)), bottom, top, false);
      } else if (block.shape === "disc") shape.ring(0.001, (block.across! * 1000) / 2, bottom, top, 28, [block.at! * 1000 * Math.cos(by), block.at! * 1000 * Math.sin(by)]);
      else {
        const [l, w, r] = [(block.long! * 1000) / 2, (block.wide! * 1000) / 2, block.at! * 1000];
        shape.band(turned([[r + l, -w], [r + l, w]], by), turned([[r - l, -w], [r - l, w]], by), bottom, top, false);
      }
    }
    poles.forEach((shape, k) => out.push({ id: `magnet${n}${k}`, part: "magnets", mesh: shape.done(), colour: k ? "#5b7fd0" : "#cf5b5b", moves: "spin" }));
  };
  const far = 2 * motor.gap + tall;
  const [lowest, highest] = [-motor.thick - (motor.steel ? steel : 0) - away, motor.sides === 2 ? far + motor.thick + (motor.steel ? steel : 0) + away : far + away * 0.3];
  side(-motor.thick - away, -away, 1);
  if (motor.sides === 2) side(far + away, far + motor.thick + away, 2);
  const axle = Math.max(0.3, Math.min(motor.hole, motor.magnetHole) * 0.14);
  if (motor.steel) {
    out.push({ id: "steel1", part: "steel", mesh: new Shape().ring(axle, motor.magnetOut / 2, -motor.thick - steel - away, -motor.thick - away, 96).done(), colour: "#7f8d92", moves: "spin" });
    if (motor.sides === 2) out.push({ id: "steel2", part: "steel", mesh: new Shape().ring(axle, motor.magnetOut / 2, far + motor.thick + away, far + motor.thick + steel + away, 96).done(), colour: "#7f8d92", moves: "spin" });
  }
  const more = Math.max(2, motor.out * 0.1);
  out.push({ id: "shaft", part: "shaft", mesh: new Shape().ring(axle * 0.02, axle, lowest - more, highest + more, 32).done(), colour: "#c4cdd0", moves: "spin" });
  return out;
}

export type Pose = { r: [V, V, V]; t: V };
export interface EngineShape { pieces: Piece[]; /** Half the stroke, and the length of the rod. */ throws: number; rod: number; axis: "x" | "y"; /** Where to cut it open, as a share from front to back, so that the rods stay whole. */ cut: number }
export function enginePieces(engine: EngineDesign): EngineShape {
  const { bore, stroke, wall, cylinders } = engine;
  const throws = stroke / 2;
  const rod = Math.max(1.75 * stroke, 1.25 * stroke + 0.4 * bore);
  const axis = cylinders === 1 ? "y" : "x";
  const apart = bore + 2 * wall + Math.max(2, bore * 0.12);
  const [out, high] = [[] as Piece[], bore * 0.7];
  const top = throws + rod + high / 2 + stroke / (engine.squeeze - 1);
  const bottom = rod - throws - high / 2;
  const metal = { iron: "#6d777b", aluminium: "#aab7bc", steel: "#8a969b" };
  for (let k = 0; k < cylinders; k += 1) {
    const at = (k - (cylinders - 1) / 2) * apart;
    const phase = cylinders === 4 ? [0, Math.PI, Math.PI, 0][k] : (2 * Math.PI * k) / cylinders;
    const cylinder = new Shape().ring(bore / 2, bore / 2 + wall, bottom, top, 56, [at, 0]).ring(0.01, bore / 2 + wall, top, top + Math.max(3, wall * 1.4), 56, [at, 0]);
    if (engine.cooling === "air") for (let f = 0; f < 7; f += 1) { const z = top - (f * (top - bottom) * 0.8) / 7; cylinder.ring(bore / 2 + wall, bore / 2 + wall + bore * (cylinders > 1 ? 0.05 : 0.2), z - bore * 0.02, z, 56, [at, 0]); }
    else cylinder.ring(bore / 2 + wall * 1.05, bore / 2 + wall + bore * 0.05, bottom + (top - bottom) * 0.3, top, 56, [at, 0]);
    out.push({ id: `cylinder${k}`, part: "cylinder", mesh: cylinder.done(), colour: metal[engine.block] });
    out.push({ id: `plug${k}`, part: "fuel", mesh: new Shape().ring(0.01, bore * 0.07, top - bore * 0.02, top + wall * 1.4 + bore * 0.35, 20, [at, 0]).done(), colour: "#e4e0d2" });
    out.push({ id: `piston${k}`, part: "piston", mesh: new Shape().ring(0.01, bore * 0.495, -high / 2, high / 2, 56, [at, 0]).done(), colour: "#d3dbde", moves: "piston", phase, at });
    const half = engine.rod / 2;
    const rodShape = new Shape().box([-half, half], [-half * 0.7, half * 0.7], [0, rod]);
    out.push({ id: `rod${k}`, part: "rod", mesh: axis === "y" ? rodShape.done() : new Shape().box([-half * 0.7, half * 0.7], [-half, half], [0, rod]).done(), colour: engine.rodOf === "steel" ? "#7f8b90" : "#bcc7cb", moves: "rod", phase, at });
    // The disc on each side of the rod, with the pin the rod holds on to.
    const [thin, room] = [bore * 0.12, half + 1];
    const web = new Shape().ring(0.01, throws * 1.35 + 1, -room - thin, -room, 48).ring(0.01, throws * 1.35 + 1, room, room + thin, 48).ring(0.01, Math.max(1, half * 0.8), -room, room, 24, [throws, 0]);
    out.push({ id: `crank${k}`, part: "crank", mesh: web.laid(axis, axis === "x" ? at : 0), colour: "#5d8f86", moves: "crank", phase });
  }
  const long = (cylinders * apart) / 2;
  out.push({ id: "shaft", part: "crank", mesh: new Shape().ring(0.01, Math.max(1.5, engine.rod * 0.55), long * 0.98, long + bore * 0.7, 32).ring(0.01, Math.max(1.5, engine.rod * 0.55), -long - bore * 0.3, -long * 0.98, 32).laid(axis), colour: "#c4cdd0", moves: "crank", phase: 0 });
  let [front, back] = [0, 0];
  for (const { mesh } of out) for (let i = 1; i < mesh.points.length; i += 6) { front = Math.min(front, mesh.points[i]); back = Math.max(back, mesh.points[i]); }
  const at = axis === "y" ? -engine.rod * 0.36 : 0;
  return { pieces: out, throws, rod, axis, cut: (at - front) / (back - front) };
}

export const STILL: Pose = { r: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] };
export const spun = (angle: number): Pose => ({ r: [[Math.cos(angle), -Math.sin(angle), 0], [Math.sin(angle), Math.cos(angle), 0], [0, 0, 1]], t: [0, 0, 0] });
/** Where a moving piece of an engine is when the crank has turned this far from the top. */
export function enginePose(piece: Piece, { throws, rod, axis }: EngineShape, angle: number): Pose {
  if (!piece.moves) return STILL;
  const turn = angle + (piece.phase ?? 0);
  const [side, up] = [throws * Math.sin(turn), throws * Math.cos(turn)];
  const pin = up + Math.sqrt(rod * rod - side * side);
  const at = piece.at ?? 0;
  if (piece.moves === "piston") return { r: STILL.r, t: [0, 0, pin] };
  if (piece.moves === "rod") {
    // From the pin on the crank to the pin in the piston.
    const [s, c] = [-side / rod, (pin - up) / rod];
    return axis === "y" ? { r: [[c, 0, s], [0, 1, 0], [-s, 0, c]], t: [side + at, 0, up] } : { r: [[1, 0, 0], [0, c, s], [0, -s, c]], t: [at, side, up] };
  }
  // The crank's pin was drawn on the first of the two axes it turns in. Laid along y that is z, laid along x it is y.
  const turned = axis === "y" ? turn : turn - Math.PI / 2;
  const [s, c] = [Math.sin(turned), Math.cos(turned)];
  return axis === "y" ? { r: [[c, 0, s], [0, 1, 0], [-s, 0, c]], t: [0, 0, 0] } : { r: [[1, 0, 0], [0, c, s], [0, -s, c]], t: [0, 0, 0] };
}
