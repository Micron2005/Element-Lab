import { applyPose, compose, invert, isSound, SAME_MM, type Resolved, type ResolvedPart, type ResolvedStep } from "./resolve";
import { axisOf } from "./strength";
import { msg, type Design, type Finding, type Join, type Vec } from "./types";

export interface VesselEnd {
  where: "top" | "bottom";
  /** A piston stands loose in the bore: whatever is behind it takes the push, not the wall. */
  kind: "floor" | "flat" | "dome" | "closure" | "piston";
  /** Thickness of the end, mm. */
  thick: number;
  part: ResolvedPart;
  step: ResolvedStep;
  join?: Join;
  place: Vec;
  /** The corner where the wall meets this end. */
  rim: Vec;
}

export interface Vessel {
  body: ResolvedPart;
  step: ResolvedStep;
  inner: number;
  outer: number;
  volumeMl: number;
  ends: VesselEnd[];
  ports: { step: ResolvedStep; across: number; height: number; along: Vec; place: Vec }[];
  nozzle?: VesselEnd;
  wallPlace: Vec;
}

export type VesselResult = { vessel: Vessel } | { problem: Finding; blame: "design" | "limit" };

const no = (blame: "design" | "limit", key: string, part?: string, vars?: Parameters<typeof msg>[1]): VesselResult => ({
  problem: { id: key, level: blame === "design" ? "fail" : "unknown", text: msg(`build.vessel.${key}`, vars), part },
  blame,
});

/** Holes with their middles closer than this many times their size raise the stress beside each other. */
const HOLE_ROOM = 3;
/** With more air round it than this, mm, no ring or seal closes the gap beside a piston. */
const PISTON_GAP = 0.2;

/** Parts that could hold something under pressure. */
export const vesselBodies = (resolved: Resolved): ResolvedPart[] =>
  resolved.parts.filter((part) => !part.part.hidden && ["tube", "tank"].includes(part.part.steps.find((step) => !step.hidden)?.kind ?? ""));

/** A piston for this open end: a cup that slides in the bore, with its closed face towards the pressure. `inner` is the bore's radius. */
function pistonIn(resolved: Resolved, body: ResolvedPart, step: ResolvedStep, inner: number, where: "top" | "bottom"): { part: ResolvedPart; crown: number } | undefined {
  const full = compose(body.pose, step.pose);
  for (const part of resolved.parts) {
    const cup = part.steps[0];
    if (part === body || part.part.hidden || part.part.seat || part.steps.length !== 1 || cup.kind !== "tube" || !(cup.v.floor > 0) || !isSound(part)) continue;
    const placed = compose(invert(full), compose(part.pose, cup.pose));
    const gap = inner - cup.v.outside / 2;
    const crown = placed.t[2];
    if (axisOf(placed, "z")[2] * (where === "top" ? 1 : -1) < 0.9999 || gap < -SAME_MM || gap > Math.max(PISTON_GAP, inner * 0.01)) continue;
    if (Math.hypot(placed.t[0], placed.t[1]) <= gap + PISTON_GAP / 2 && crown > step.v.floor && crown < step.v.length) return { part, crown };
  }
}

/** Finds a round container the pressure formulas really cover, or says why there is none. */
export function findVessel(design: Design, resolved: Resolved, chosen: string): VesselResult {
  const bodies = vesselBodies(resolved);
  const body = bodies.find((part) => part.id === chosen) ?? bodies[0];
  if (!body) return no("limit", "none");
  if (body.placeError || Object.keys(body.errors).length || !body.steps.length) return no("design", "broken", body.id);
  const [step, ...rest] = body.steps;
  const { v } = step;
  const outer = v.outside / 2;
  const inner = outer - v.wall;
  const world = (p: Vec): Vec => applyPose(body.pose, applyPose(step.pose, p));

  const ports: Vessel["ports"] = [];
  const axis = axisOf(step.pose, "z");
  for (const extra of rest) {
    if (extra.kind !== "hole") return no("limit", "extraShape", body.id);
    const along = axisOf(extra.pose, extra.options.along as "x" | "y" | "z");
    const lean = Math.abs(along[0] * axis[0] + along[1] * axis[1] + along[2] * axis[2]);
    const away = extra.pose.t.map((n, i) => n - step.pose.t[i]) as Vec;
    const height = away[0] * axis[0] + away[1] * axis[1] + away[2] * axis[2];
    // How far the middle line of the hole passes from the middle line of the tube.
    const side = [axis[1] * along[2] - axis[2] * along[1], axis[2] * along[0] - axis[0] * along[2], axis[0] * along[1] - axis[1] * along[0]];
    const miss = Math.abs(away[0] * side[0] + away[1] * side[1] + away[2] * side[2]);
    const across = extra.v.across;
    const straight = step.kind === "tank" && step.options.ends === "domed" ? outer : v.wall;
    if (lean > 0.05 || miss > inner * 0.1 || across > (inner * 2) / 3 || height - across < straight || height + across > v.length - straight) {
      return no("limit", "oddHole", body.id);
    }
    // Holes close together weaken each other. Measured along the outside; a hole through both walls counts on both sides.
    if (ports.some((other) => {
      const turned = Math.acos(Math.min(1, Math.abs(along[0] * other.along[0] + along[1] * other.along[1] + along[2] * other.along[2])));
      return Math.hypot(height - other.height, turned * outer) < (HOLE_ROOM * (across + other.across)) / 2;
    })) return no("limit", "closeHoles", body.id, { times: HOLE_ROOM });
    ports.push({ step: extra, across, height, along, place: world([outer, 0, height]) });
  }

  const ends: VesselEnd[] = [];
  let depth: number;
  if (step.kind === "tank") {
    const kind = step.options.ends === "flat" ? "flat" as const : "dome" as const;
    ends.push({ where: "top", kind, thick: v.wall, part: body, step, place: world([0, 0, v.length]), rim: world([outer, 0, v.length - v.wall]) }, { where: "bottom", kind, thick: v.wall, part: body, step, place: world([0, 0, 0]), rim: world([outer, 0, v.wall]) });
    depth = v.length - 2 * v.wall;
  } else {
    depth = v.length - v.floor;
    for (const where of ["top", "bottom"] as const) {
      const place = world([0, 0, where === "top" ? v.length : 0]);
      if (where === "bottom" && v.floor > 0) {
        ends.push({ where, kind: "floor", thick: v.floor, part: body, step, place, rim: world([outer, 0, v.floor]) });
        continue;
      }
      const closures = resolved.parts.filter((part) => part.part.seat?.on === body.id && part.part.seat.end === where && !part.part.hidden);
      const piston = closures.length ? undefined : pistonIn(resolved, body, step, inner, where);
      if (piston) {
        // Only the room in front of it is under pressure.
        depth -= where === "top" ? v.length - piston.crown : piston.crown;
        const { part, crown } = piston;
        ends.push({ where, kind: "piston", thick: part.steps[0].v.floor, part, step: part.steps[0], place: world([0, 0, crown]), rim: world([inner, 0, crown]) });
        continue;
      }
      if (!closures.length) return no("design", where === "top" ? "openTop" : "openBottom", body.id);
      if (closures.length > 1) return no("design", "twoClosures", closures[1].id);
      const closure = closures[0];
      if (closure.placeError || Object.keys(closure.errors).length || !closure.steps.length) return no("design", "broken", closure.id);
      const plug = closure.steps[0];
      const moved = plug.pose.t.some((n) => Math.abs(n) > 0.01) || Math.abs(plug.pose.r[2][2] - 1) > 1e-6;
      if (closure.steps.length > 1 || moved || (plug.kind !== "cap" && plug.kind !== "nozzle")) return no("limit", "changedClosure", closure.id);
      const join = design.joins.find((item) => (item.a === body.id && item.b === closure.id) || (item.b === body.id && item.a === closure.id));
      if (!join || join.kind === "loose" || join.kind === "push-fit") return no("limit", "unsealed", closure.id, { join: msg(`build.join.${join?.kind ?? "loose"}`) });
      const slack = inner * 2 - plug.v.fits;
      if (slack < -0.02) return no("design", "tooWide", closure.id, { by: { mm: -slack } });
      if (slack > 1) return no("design", "tooNarrow", closure.id, { by: { mm: slack / 2 } });
      if (join.kind === "one-piece") {
        if (closure.part.material !== body.part.material || closure.part.making !== body.part.making) return no("design", "twoMaterials", closure.id);
        if (plug.v.flange < v.outside - 0.01) return no("design", "flangeShort", closure.id, { size: { mm: v.outside } });
      }
      if (plug.v.plug > depth + SAME_MM) return no("design", "plugLong", closure.id, { size: { mm: depth } });
      ends.push({ where, kind: "closure", thick: plug.v.thick, part: closure, step: plug, join, place, rim: world([outer, 0, where === "top" ? v.length - plug.v.plug : plug.v.plug]) });
    }
  }

  const plugs = ends.filter((end) => end.kind === "closure");
  if (plugs.length === 2 && plugs[0].step.v.plug + plugs[1].step.v.plug > depth + SAME_MM) {
    const longer = plugs[0].step.v.plug > plugs[1].step.v.plug ? plugs[0] : plugs[1];
    return no("design", "plugsMeet", longer.part.id, { size: { mm: depth } });
  }

  const area = Math.PI * inner * inner;
  let volume = area * depth;
  if (step.kind === "tank" && step.options.ends === "domed") volume = area * (depth - 2 * inner) + (4 / 3) * Math.PI * inner ** 3;
  for (const end of ends) {
    if (end.kind === "closure") volume -= (Math.PI / 4) * (end.step.v.fits ** 2 - (end.step.v.fits - 2 * end.step.v.wall) ** 2) * end.step.v.plug;
  }
  const nozzles = ends.filter((end) => end.step.kind === "nozzle");
  return {
    vessel: { body, step, inner, outer, volumeMl: volume / 1000, ends, ports, ...(nozzles.length === 1 ? { nozzle: nozzles[0] } : {}), wallPlace: world([outer, 0, v.length / 2]) },
  };
}
