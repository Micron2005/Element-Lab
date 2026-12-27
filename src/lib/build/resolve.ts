import { evaluate, resolveNames, type Evaluated } from "./expr";
import { ENTRY_HALF_ANGLE, kindDef, SITS_ON } from "./parts";
import { msg, type Design, type Msg, type Part, type Step, type StepKind, type Unit, type Vec } from "./types";

export const MM_PER: Record<Unit, number> = { mm: 1, in: 25.4 };
export const MAX_PLACE_MM = 5000;
/** Copies of copies grow fast: ten parts, each made of two of the last, are already 1,024 shapes. */
export const MAX_SHAPES = 1000;
/** Closer than this is the same size. Rounding between inches and mm must not change an answer. */
export const SAME_MM = 0.001;

/** Three rows of a rotation, then a move. */
export interface Pose {
  r: [Vec, Vec, Vec];
  t: Vec;
}

export interface ResolvedStep {
  id: string;
  kind: StepKind;
  op: "add" | "cut";
  v: Record<string, number>;
  options: Record<string, string>;
  pose: Pose;
  /** For kind "part": where the other part sits, seen from this one. */
  source?: string;
}

export interface ResolvedPart {
  id: string;
  part: Part;
  pose: Pose;
  /** Steps that can be built, in order. Stops at the first one that cannot. */
  steps: ResolvedStep[];
  /** Why each faulty step cannot be built, by step id. */
  errors: Record<string, Msg>;
  /** Why the part cannot be placed. */
  placeError?: Msg;
}

export interface Resolved {
  names: Map<string, Evaluated>;
  parts: ResolvedPart[];
  byId: Map<string, ResolvedPart>;
}

export const HOME: Pose = { r: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] };

export const applyRotation = (r: Pose["r"], p: Vec): Vec =>
  r.map((row) => row[0] * p[0] + row[1] * p[1] + row[2] * p[2]) as Vec;
export const applyPose = (pose: Pose, p: Vec): Vec => applyRotation(pose.r, p).map((n, i) => n + pose.t[i]) as Vec;
export const compose = (outer: Pose, inner: Pose): Pose => {
  const columns = [0, 1, 2].map((c) => applyRotation(outer.r, inner.r.map((row) => row[c]) as Vec));
  return { r: [0, 1, 2].map((row) => columns.map((column) => column[row])) as Pose["r"], t: applyPose(outer, inner.t) };
};
export const invert = (pose: Pose): Pose => {
  const r = [0, 1, 2].map((c) => pose.r.map((row) => row[c])) as Pose["r"];
  return { r, t: applyRotation(r, pose.t).map((n) => -n) as Vec };
};

/** Turns about x, then y, then z, in degrees. Quarter turns come out exact. */
export function makePose(turn: Vec, t: Vec): Pose {
  const trig = turn.map((degrees) => {
    const quarter = degrees / 90;
    if (Number.isInteger(quarter)) return [[1, 0], [0, 1], [-1, 0], [0, -1]][((quarter % 4) + 4) % 4];
    const angle = (degrees * Math.PI) / 180;
    return [Math.cos(angle), Math.sin(angle)];
  });
  const [[cx, sx], [cy, sy], [cz, sz]] = trig;
  return {
    r: [
      [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
      [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
      [-sy, cy * sx, cy * cx],
    ],
    t,
  };
}

/** Sizes that are fine one by one but make no sense together. */
export function checkTogether(kind: StepKind, v: Record<string, number>, options: Record<string, string>): Msg | null {
  const bad = (key: string, mm?: number) => msg(`build.fault.${key}`, mm === undefined ? undefined : { size: { mm } });
  switch (kind) {
    case "tube":
      if (v.wall * 2 >= v.outside) return bad("wallFills", v.outside / 2);
      return v.floor >= v.length ? bad("floorFills", v.length) : null;
    case "tank":
      if (v.wall * 2 >= v.outside) return bad("wallFills", v.outside / 2);
      if (options.ends === "domed" && v.length < v.outside - SAME_MM) return bad("tankShort", v.outside);
      return v.length <= v.wall * 2 ? bad("tankFull", v.wall * 2) : null;
    case "cap":
    case "nozzle":
      if (v.wall * 2 >= v.fits) return bad("wallFills", v.fits / 2);
      if (v.flange < v.fits - SAME_MM) return bad("flangeSmall", v.fits);
      if (kind === "nozzle") {
        if (v.straight > v.thick + v.tip + SAME_MM) return bad("straightLong", v.thick + v.tip);
        if (nozzleEntry(v) > v.fits - 2 * v.wall + SAME_MM) return bad("entryWide");
      }
      return null;
    case "box":
      if (v.wall * 2 >= Math.min(v.length, v.width)) return bad("wallFills", Math.min(v.length, v.width) / 2);
      return v.floor >= v.height ? bad("floorFills", v.height) : null;
    case "lid":
      return v.inset * 2 >= Math.min(v.length, v.width) ? bad("insetFills", Math.min(v.length, v.width) / 2) : null;
    case "bracket":
      if (v.thick >= Math.min(v.arm, v.height)) return bad("bracketThick", Math.min(v.arm, v.height));
      if (v.corner > Math.min(v.arm, v.height) - v.thick + SAME_MM) return bad("cornerBig", Math.min(v.arm, v.height) - v.thick);
      if (v.screw >= v.width) return bad("screwWide", v.width);
      return v.screw > 0 && v.height - v.thick - v.corner < v.screw * 3 - SAME_MM ? bad("screwRoom") : null;
    case "ring":
      return v.inside >= v.outside ? bad("ringHole", v.outside) : null;
    default:
      return null;
  }
}

/** The way in to a nozzle narrows like a funnel. This is its wide end. */
export const nozzleEntry = (v: Record<string, number>): number =>
  v.hole + 2 * Math.max(0, v.thick + v.tip - v.straight) * Math.tan(ENTRY_HALF_ANGLE);

function three(texts: readonly string[], names: Map<string, Evaluated>, scale: number): { value: Vec } | { error: Msg } {
  const out: number[] = [];
  for (const text of texts) {
    const result = evaluate(text, names);
    if (result.error) return { error: result.error };
    const value = result.value * scale;
    if (Math.abs(value) > MAX_PLACE_MM) return { error: msg("build.fault.farAway", { size: { mm: MAX_PLACE_MM } }) };
    out.push(value);
  }
  return { value: out as Vec };
}

function resolveStep(step: Step, names: Map<string, Evaluated>, scale: number): ResolvedStep | Msg {
  const def = kindDef(step.kind);
  const v: Record<string, number> = {};
  for (const size of def.sizes) {
    const label = msg(`build.size.${size.key}`);
    const result = evaluate(step.sizes[size.key] ?? "", names);
    if (result.error) return msg("build.fault.size", { size: label, why: result.error });
    const value = result.value * (size.type === "angle" ? 1 : scale);
    if (value < size.min - SAME_MM) return msg("build.fault.small", { what: label, size: { mm: size.min } });
    if (value > size.max + SAME_MM) return msg("build.fault.large", { what: label, size: { mm: size.max } });
    v[size.key] = value;
  }
  const options: Record<string, string> = {};
  for (const option of def.options) {
    const chosen = step.options[option.key];
    options[option.key] = option.values.includes(chosen) ? chosen : option.values[0];
  }
  const together = checkTogether(step.kind, v, options);
  if (together) return together;
  const at = three(step.at, names, scale);
  if ("error" in at) return msg("build.fault.size", { size: msg("build.place"), why: at.error });
  const turn = three(step.turn, names, 1);
  if ("error" in turn) return msg("build.fault.size", { size: msg("build.turn"), why: turn.error });
  return { id: step.id, kind: step.kind, op: step.kind === "hole" ? "cut" : step.op, v, options, pose: makePose(turn.value, at.value) };
}

/** The step a closure can sit on: the first one in the part, if it is the right kind. */
export function seatStep(on: ResolvedPart, closure: StepKind): ResolvedStep | undefined {
  const first = on.steps[0];
  return first && SITS_ON[closure] === first.kind ? first : undefined;
}

export function resolveDesign(design: Design): Resolved {
  const names = resolveNames(design.names);
  const scale = MM_PER[design.unit];
  const source = new Map(design.parts.map((part) => [part.id, part]));

  const byId = new Map<string, ResolvedPart>();
  for (const part of design.parts) {
    const errors: Record<string, Msg> = {};
    const steps: ResolvedStep[] = [];
    let stopped = false;
    for (const step of part.steps) {
      if (step.hidden) continue;
      const result = resolveStep(step, names, scale);
      if ("key" in result) {
        errors[step.id] = result;
        stopped = true;
      } else if (!stopped) {
        if (!steps.length && result.op === "cut") {
          errors[step.id] = msg("build.fault.cutFirst");
          stopped = true;
          continue;
        }
        if (step.kind === "part") {
          const other = step.options.part;
          if (!other || !source.has(other)) {
            errors[step.id] = msg("build.fault.partGone");
            stopped = true;
            continue;
          }
          if (uses(source, other, part.id, new Set())) {
            errors[step.id] = msg("build.fault.usesItself");
            stopped = true;
            continue;
          }
          result.source = other;
        }
        steps.push(result);
      }
    }
    byId.set(part.id, { id: part.id, part, pose: HOME, steps, errors });
  }
  checkSources(byId);

  const placed = new Set<string>();
  const place = (id: string, trail: Set<string>): void => {
    const target = byId.get(id)!;
    if (placed.has(id)) return;
    placed.add(id);
    const free = () => {
      const at = three(target.part.at, names, scale);
      const turn = three(target.part.turn, names, 1);
      if ("error" in at) target.placeError = msg("build.fault.size", { size: msg("build.place"), why: at.error });
      else if ("error" in turn) target.placeError = msg("build.fault.size", { size: msg("build.turn"), why: turn.error });
      else target.pose = makePose(turn.value, at.value);
    };
    const seat = target.part.seat;
    if (!seat) return free();
    const on = byId.get(seat.on);
    const closure = target.part.steps.find((step) => !step.hidden)?.kind;
    if (!on || seat.on === id || trail.has(seat.on) || !closure) {
      target.placeError = msg("build.fault.seatGone");
      return;
    }
    place(seat.on, new Set(trail).add(id));
    const under = seatStep(on, closure);
    if (!under) {
      target.placeError = on.steps.length ? msg("build.fault.seatWrong", { part: msg(`build.kind.${SITS_ON[closure] ?? "tube"}`) }) : msg("build.fault.seatGone");
      return;
    }
    const rim = under.v.length !== undefined && under.kind === "tube" ? under.v.length : under.v.height;
    const local = seat.end === "top" ? makePose([0, 0, 0], [0, 0, rim]) : makePose([180, 0, 0], [0, 0, 0]);
    target.pose = compose(compose(on.pose, under.pose), local);
  };
  for (const part of design.parts) place(part.id, new Set());

  return { names, parts: design.parts.map((part) => byId.get(part.id)!), byId };
}

/** A part made from a faulty part is faulty too. Also stops copies of copies before they swamp the shape builder. */
function checkSources(byId: ReadonlyMap<string, ResolvedPart>): void {
  const counts = new Map<string, number>();
  const visit = (part: ResolvedPart): number => {
    const known = counts.get(part.id);
    if (known !== undefined) return known;
    let total = 0;
    for (const [index, step] of part.steps.entries()) {
      const source = step.source ? byId.get(step.source) : undefined;
      const more = source ? visit(source) : 1;
      if (total + more > MAX_SHAPES) {
        part.errors[step.id] = msg("build.fault.tooMany", { count: MAX_SHAPES });
        part.steps = part.steps.slice(0, index);
        break;
      }
      total += more;
      if (source && Object.keys(source.errors).length) part.errors[step.id] ??= msg("build.fault.partBroken");
    }
    counts.set(part.id, total);
    return total;
  };
  for (const part of byId.values()) visit(part);
}

/** Adds what only the shape builder can tell, such as a cut that misses, so no test passes a part that is not as drawn. */
export function withFaults(resolved: Resolved, faults: Readonly<Record<string, Msg>>): Resolved {
  if (!Object.keys(faults).length) return resolved;
  const parts = resolved.parts.map((part) => ({ ...part, errors: { ...Object.fromEntries(part.steps.filter((step) => Object.hasOwn(faults, step.id)).map((step) => [step.id, faults[step.id]])), ...part.errors } }));
  const byId = new Map(parts.map((part) => [part.id, part]));
  checkSources(byId);
  return { ...resolved, parts, byId };
}

/** Does `from` need `target`, directly or through other parts? */
export function uses(parts: ReadonlyMap<string, Part>, from: string, target: string, seen: Set<string>): boolean {
  if (from === target) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return (parts.get(from)?.steps ?? []).some((step) => step.kind === "part" && step.options.part && uses(parts, step.options.part, target, seen));
}

export const isSound = (part: ResolvedPart): boolean => !part.placeError && Object.keys(part.errors).length === 0 && part.steps.length > 0;
