import type { Manifold } from "manifold-3d";
import { buildDetail, flatsFor, PAST, ROUND, softBlock, softPull, softRing, type Kernel } from "./detail";
import { applyPose, compose, invert, nozzleEntry, type Pose, type Resolved, type ResolvedPart, type ResolvedStep } from "./resolve";
import { msg, type Join, type Msg, type Vec } from "./types";

export { flatsFor, ROUND };

export interface BuiltPart {
  id: string;
  shape: Manifold;
  /** Steps whose shape could not be made or changed nothing. */
  errors: Record<string, Msg>;
}

const matrix = ({ r, t }: Pose) =>
  [r[0][0], r[1][0], r[2][0], 0, r[0][1], r[1][1], r[2][1], 0, r[0][2], r[1][2], r[2][2], 0, t[0], t[1], t[2], 1] as Parameters<Manifold["transform"]>[0];

const place = (shape: Manifold, pose: Pose): Manifold => shape.transform(matrix(pose));

const rod = (k: Kernel, across: number, z0: number, z1: number, topAcross = across) =>
  k.Manifold.cylinder(z1 - z0, across / 2, topAcross / 2, flatsFor(Math.max(across, topAcross))).translate([0, 0, z0]);

function capsule(k: Kernel, across: number, z0: number, z1: number): Manifold {
  const r = across / 2;
  const points: [number, number][] = [[0, z0]];
  const steps = ROUND / 4;
  for (let i = 1; i <= steps; i += 1) points.push([r * Math.sin((i / steps) * Math.PI / 2), z0 + r - r * Math.cos((i / steps) * Math.PI / 2)]);
  for (let i = steps; i >= 1; i -= 1) points.push([r * Math.sin((i / steps) * Math.PI / 2), z1 - r + r * Math.cos((i / steps) * Math.PI / 2)]);
  points.push([0, z1]);
  const tidy = points.filter((p, i) => i === 0 || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 1e-9);
  return k.Manifold.revolve([tidy], ROUND);
}

function closure(k: Kernel, v: Record<string, number>): Manifold {
  const plug = rod(k, v.fits, -v.plug, PAST);
  const inside = rod(k, v.fits - 2 * v.wall, -v.plug - PAST, 0);
  return rod(k, v.flange, 0, v.thick).add(plug).subtract(inside);
}

export function buildKind(k: Kernel, step: ResolvedStep): Manifold {
  const { v, options } = step;
  const bevel = options.edges === "bevel";
  switch (step.kind) {
    case "tube": return rod(k, v.outside, 0, v.length).subtract(rod(k, v.outside - 2 * v.wall, v.floor > 0 ? v.floor : -PAST, v.length + PAST));
    case "tank":
      return options.ends === "flat"
        ? rod(k, v.outside, 0, v.length).subtract(rod(k, v.outside - 2 * v.wall, v.wall, v.length - v.wall))
        : capsule(k, v.outside, 0, v.length).subtract(capsule(k, v.outside - 2 * v.wall, v.wall, v.length - v.wall));
    case "cap": return closure(k, v);
    case "nozzle": {
      const end = v.thick + v.tip;
      const base = Math.min(v.flange, Math.max(v.hole + 4, v.fits * 0.6));
      const body = v.tip > 0 ? closure(k, v).add(rod(k, base, v.thick - PAST, end, Math.max(v.hole + 1, base * 0.45))) : closure(k, v);
      const funnel = end - v.straight;
      const bore = rod(k, v.hole, -PAST, end + PAST);
      return body.subtract(funnel > 0 ? bore.add(rod(k, nozzleEntry(v), -PAST, funnel, v.hole)) : bore);
    }
    case "bar":
      return options.shape === "round"
        ? k.Manifold.cylinder(v.length, 0.5, 0.5, flatsFor(Math.max(v.width, v.height))).rotate([0, 90, 0]).scale([1, v.width, v.height]).translate([-v.length / 2, 0, v.height / 2])
        : softBlock(k, v.length, v.width, 0, v.height, bevel ? 0 : v.edge, v.edge, bevel);
    case "plate": return softBlock(k, v.length, v.width, 0, v.thick, v.corners, v.edge, bevel);
    case "box": return softBlock(k, v.length, v.width, 0, v.height, v.corners, v.edge, bevel).subtract(softBlock(k, v.length - 2 * v.wall, v.width - 2 * v.wall, v.floor, v.height + PAST, Math.max(0, v.corners - v.wall)));
    case "lid": {
      const top = softBlock(k, v.length, v.width, 0, v.thick, v.corners, v.edge, bevel);
      return v.lip > 0 ? top.add(softBlock(k, v.length - 2 * v.inset, v.width - 2 * v.inset, -v.lip, PAST, Math.max(0, v.corners - v.inset))) : top;
    }
    case "bracket": return bracket(k, v, bevel);
    case "ring": return v.edge > 0 ? softRing(k, v.outside, v.inside, v.height, v.edge, bevel) : rod(k, v.outside, 0, v.height).subtract(rod(k, v.inside, -PAST, v.height + PAST));
    case "hole": {
      const rodShape = rod(k, v.across, -v.depth / 2, v.depth / 2);
      return options.along === "x" ? rodShape.rotate([0, 90, 0]) : options.along === "y" ? rodShape.rotate([90, 0, 0]) : rodShape;
    }
    default: return buildDetail(k, step);
  }
}

/** Heights of the two screw holes in a bracket's back. */
export const screwHeights = (v: Record<string, number>): [number, number] => {
  const top = v.height - v.screw * 1.5;
  return [top, Math.max(v.thick + v.corner + v.screw, (v.thick + v.corner + top) / 2)];
};

function bracket(k: Kernel, v: Record<string, number>, bevel: boolean): Manifold {
  const { arm, height, thick: t, corner: c } = v;
  const outline: [number, number][] = [[0, 0], [arm, 0], [arm, t]];
  const steps = c > 0 ? ROUND / 4 : 0;
  for (let i = 0; i <= steps; i += 1) {
    const a = steps ? (i / steps) * (Math.PI / 2) : 0;
    outline.push(steps ? [t + c - c * Math.sin(a), t + c - c * Math.cos(a)] : [t, t]);
  }
  outline.push([t, height], [0, height]);
  // Drawn flat in x and z, pulled to its width along y.
  let shape = softPull(k, [outline], v.width, v.edge, bevel).rotate([90, 0, 0]).translate([0, v.width / 2, 0]);
  if (v.screw > 0) {
    const holes = screwHeights(v);
    for (const z of holes[0] - holes[1] > v.screw * 1.5 ? holes : [holes[0]]) {
      shape = shape.subtract(k.Manifold.cylinder(t + 2 * PAST, v.screw / 2, v.screw / 2, flatsFor(v.screw)).rotate([0, 90, 0]).translate([-PAST, 0, z]));
    }
  }
  return shape;
}

/**
 * Shapes live in the engine's own memory, which JavaScript does not clean up in time.
 * This notes every shape made from now on, and returns a function that frees them all.
 */
export function trackShapes(k: Kernel): () => void {
  const made = new Set<Manifold>();
  const note = (target: Record<string, unknown>, names: string[]) => {
    for (const name of names) {
      const original = target[name] as (...args: unknown[]) => Manifold;
      target[name] = function (this: unknown, ...args: unknown[]) {
        const shape = original.apply(this, args);
        made.add(shape);
        return shape;
      };
    }
  };
  note(k.Manifold as unknown as Record<string, unknown>, ["cube", "cylinder", "sphere", "revolve", "extrude", "difference", "union", "hull"]);
  note(k.Manifold.prototype as unknown as Record<string, unknown>, ["translate", "rotate", "scale", "transform", "add", "subtract", "intersect", "minkowskiSum", "calculateNormals"]);
  return () => {
    for (const shape of made) shape.delete();
    made.clear();
  };
}

/** Builds each part (or only those asked for) in its own coordinates. Whoever calls this must free the shapes. */
/**
 * On the real shape: whether this cut alone goes through the wall of this tank into the room inside. The air round the tank and in it is
 * taken apart into its pieces: the room is one of its own only while nothing leads out of it.
 * For a cut that takes another part away, the design, its built parts and the part the tank is in are needed too.
 */
export function cutOpens(k: Kernel, tank: ResolvedStep, cut: ResolvedStep, resolved?: Resolved, built?: ReadonlyMap<string, BuiltPart>, target?: ResolvedPart): boolean {
  // Another part that is cut away is taken as it was built, from where it stands.
  const other = cut.kind === "part" ? resolved?.byId.get(cut.source ?? "") : undefined;
  const shape = other && built?.get(other.id)?.shape;
  if (cut.kind === "part" && (!other || !shape || !target)) return false;
  const piece = other && shape && target ? place(shape, compose(cut.pose, compose(invert(target.pose), other.pose))) : place(buildKind(k, cut), cut.pose);
  const left = place(buildKind(k, tank), tank.pose).subtract(piece);
  if (left.isEmpty()) return true;
  const { min, max } = left.boundingBox();
  const PAD = 2;
  const air = k.Manifold.cube(max.map((n, i) => n - min[i] + 2 * PAD) as Vec).translate(min.map((n) => n - PAD) as Vec).subtract(left).decompose();
  // The middle of the room, in the part's coordinates.
  const middle = applyPose(tank.pose, [0, 0, tank.v.length / 2]);
  const dot = k.Manifold.cube([0.02, 0.02, 0.02], true).translate(middle);
  const room = air.find((piece) => piece.intersect(dot).volume() > 0);
  if (!room) return true;
  const box = room.boundingBox();
  return [0, 1, 2].some((i) => box.min[i] < min[i] - PAD / 2 || box.max[i] > max[i] + PAD / 2);
}

export function buildDesign(k: Kernel, resolved: Resolved, only?: ReadonlySet<string>): Map<string, BuiltPart> {
  const done = new Map<string, BuiltPart>();
  const build = (target: ResolvedPart): BuiltPart => {
    const known = done.get(target.id);
    if (known) return known;
    const errors: Record<string, Msg> = {};
    let shape: Manifold | null = null;
    // Neighbouring cuts (or joins) are done together: fifty holes one by one take twenty times as long.
    for (let at = 0; at < target.steps.length; ) {
      const op = target.steps[at].op;
      const pieces: Manifold[] = [];
      let missed = false;
      for (; at < target.steps.length && (target.steps[at].op === op || !shape); at += 1) {
        const step = target.steps[at];
        const piece = step.kind === "part"
          ? place(build(resolved.byId.get(step.source!)!).shape, compose(step.pose, compose(invert(target.pose), resolved.byId.get(step.source!)!.pose)))
          : place(buildKind(k, step), step.pose);
        if (step.kind === "drawn" && piece.isEmpty()) {
          errors[step.id] = msg("build.fault.edgeEats");
          missed = true;
          break;
        }
        if (!shape) {
          shape = piece;
          if (target.steps[at + 1]?.op !== op) {
            at += 1;
            break;
          }
          continue;
        }
        if (op === "cut" && shape.intersect(piece).volume() < 1e-6) {
          errors[step.id] = msg("build.fault.missed");
          missed = true;
          break;
        }
        pieces.push(piece);
      }
      if (pieces.length) {
        const next: Manifold = op === "cut" ? k.Manifold.difference([shape!, ...pieces]) : k.Manifold.union([shape!, ...pieces]);
        if (next.isEmpty()) {
          errors[target.steps[at - 1].id] = msg("build.fault.nothingLeft");
          break;
        }
        shape = next;
      }
      if (missed) break;
    }
    const built = { id: target.id, shape: shape ?? k.Manifold.union([]), errors };
    done.set(target.id, built);
    return built;
  };
  for (const part of resolved.parts) if (!only || only.has(part.id)) build(part);
  return done;
}

/** Every part on show, where it stands. Parts joined as one piece come out as one solid, with no walls left inside. */
export function weldParts(k: Kernel, resolved: Resolved, joins: readonly Join[]): Manifold[] {
  const built = buildDesign(k, resolved);
  const shown = resolved.parts.filter((part) => !part.part.hidden);
  const group = new Map(shown.map((part) => [part.id, part.id]));
  for (const join of joins) {
    const [to, from] = [group.get(join.a), group.get(join.b)];
    if (join.kind === "one-piece" && to && from) for (const [id, now] of group) if (now === from) group.set(id, to);
  }
  return [...new Set(group.values())].map((name) => {
    const shapes = shown.filter((part) => group.get(part.id) === name).map((part) => place(built.get(part.id)!.shape, part.pose));
    return shapes.length > 1 ? k.Manifold.union(shapes) : shapes[0];
  });
}

export interface MeshData {
  /** x, y, z, then the direction the surface faces, for each corner. */
  points: Float32Array;
  triangles: Uint32Array;
}

export function meshOf(shape: Manifold): MeshData {
  const mesh = shape.calculateNormals(35).getMesh();
  const count = mesh.vertProperties.length / mesh.numProp;
  const points = new Float32Array(count * 6);
  for (let i = 0; i < count; i += 1) for (let j = 0; j < 6; j += 1) points[i * 6 + j] = mesh.vertProperties[i * mesh.numProp + j];
  return { points, triangles: new Uint32Array(mesh.triVerts) };
}

export const placed = place;
export type { Kernel, Vec };
