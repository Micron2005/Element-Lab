import { boxSeenFrom } from "./making";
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
  /** For a piston: the flat face that takes the pressure. */
  plate?: PistonPlate;
}

export interface PistonPlate {
  /** How far the face reaches from its middle before something holds it: the hollow of a cup, or all of a solid bar. */
  radius: number;
  /** The wall of a cup. A solid bar has none. */
  wall: number;
  /** Which way the face looks, in the part's own directions. */
  facing: Vec;
  solid: boolean;
  /** A cup with its open side to the room: the pressure reaches into its hollow. */
  open: boolean;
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

/** A piston that sticks out of the tube needs this share of the bore's width inside it, to stay straight and seal. An app estimate, told with the result. */
const PISTON_HOLD = 0.25;
/** As near the bore's middle line, and as wide, as a piston has to be. `gap` is the air between it and the wall. */
const slides = (gap: number, off: number, inner: number): boolean => gap >= -SAME_MM && gap <= Math.max(PISTON_GAP, inner * 0.01) && off <= gap + PISTON_GAP / 2;

/** Parts that could hold something under pressure. */
export const vesselBodies = (resolved: Resolved): ResolvedPart[] =>
  resolved.parts.filter((part) => !part.part.hidden && ["tube", "tank"].includes(part.part.steps.find((step) => !step.hidden)?.kind ?? ""));

/** Something that slides in the bore and closes it: a round bar lying or standing, or a cup either way up. Heights are along the bore, from the tube's own zero. */
interface Slider {
  part: ResolvedPart;
  step: ResolvedStep;
  low: number;
  high: number;
  /** The end of a cup that is closed. A bar is closed at both. */
  closed: "low" | "high" | "both";
  thick: number;
  /** How deep the hollow of a cup is. */
  hollow: number;
  radius: number;
  wall: number;
  facing: Vec;
}

/** Every part that could be a piston in this tube, lowest first. `inner` is the bore's radius. */
function slidersIn(resolved: Resolved, body: ResolvedPart, step: ResolvedStep, inner: number): Slider[] {
  const full = compose(body.pose, step.pose);
  const out: Slider[] = [];
  for (const part of resolved.parts) {
    const own = part.steps[0];
    if (part === body || part.part.hidden || part.part.seat || part.steps.length !== 1 || !isSound(part)) continue;
    const cup = own.kind === "tube" && own.v.floor > 0;
    // A bar lies along its own x and stands on its own zero.
    const bar = own.kind === "bar" && own.options.shape === "round" && Math.abs(own.v.width - own.v.height) <= SAME_MM;
    // A cone as wide at its top as at its bottom is a round bar too, standing on its own zero.
    const post = own.kind === "cone" && Math.abs(own.v.across - own.v.top) <= SAME_MM;
    if (!cup && !bar && !post) continue;
    const across = cup ? own.v.outside : bar ? own.v.width : own.v.across;
    const long = post ? own.v.height : own.v.length;
    const placed = compose(invert(full), compose(part.pose, own.pose));
    const gap = inner - across / 2;
    if (Math.abs(axisOf(placed, bar ? "x" : "z")[2]) < 0.9999) continue;
    const [from, to, middle] = (bar ? [[-long / 2, 0, across / 2], [long / 2, 0, across / 2], [0, 0, across / 2]] : [[0, 0, 0], [0, 0, long], [0, 0, 0]]).map((p) => applyPose(placed, p as Vec));
    if (!slides(gap, Math.hypot(middle[0], middle[1]), inner)) continue;
    out.push({
      part, step: own, low: Math.min(from[2], to[2]), high: Math.max(from[2], to[2]), closed: !cup ? "both" : from[2] < to[2] ? "low" : "high",
      thick: cup ? own.v.floor : long, hollow: cup ? own.v.length - own.v.floor : 0, radius: cup ? across / 2 - own.v.wall : across / 2, wall: cup ? own.v.wall : 0,
      facing: axisOf(own.pose, bar ? "x" : "z"),
    });
  }
  return out.sort((a, b) => a.low - b.low);
}

/** A shape with a way through its middle: one of these alone closes nothing. */
const openThrough = (step: ResolvedStep): boolean => ["ring", "donut", "spring"].includes(step.kind) || (step.kind === "tube" && !(step.v.floor > 0));

/**
 * A part that fills the bore as a piston would, but is not one the formulas know: another shape, or a cup or bar with more steps.
 * Only the space it takes is looked at: as wide as the bore all round, on its middle line, and some of it inside.
 */
function strangerIn(resolved: Resolved, body: ResolvedPart, step: ResolvedStep, inner: number, known: readonly Slider[]): ResolvedPart | undefined {
  const full = compose(body.pose, step.pose);
  return resolved.parts.find((part) => {
    if (part === body || part.part.hidden || part.part.seat || !isSound(part) || known.some((item) => item.part === part)) return false;
    if (!part.steps.some((own) => own.op !== "cut" && !openThrough(own))) return false;
    const [low, high] = boxSeenFrom(part, full);
    const off = Math.hypot((low[0] + high[0]) / 2, (low[1] + high[1]) / 2);
    const inside = Math.min(high[2], step.v.length) - Math.max(low[2], Math.max(0, step.v.floor || 0));
    return inside > SAME_MM && [0, 1].every((i) => slides(inner - (high[i] - low[i]) / 2, off, inner));
  });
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
  /** Room inside a piston's own hollow, mm3. */
  let hollow = 0;
  if (step.kind === "tank") {
    const kind = step.options.ends === "flat" ? "flat" as const : "dome" as const;
    ends.push({ where: "top", kind, thick: v.wall, part: body, step, place: world([0, 0, v.length]), rim: world([outer, 0, v.length - v.wall]) }, { where: "bottom", kind, thick: v.wall, part: body, step, place: world([0, 0, 0]), rim: world([outer, 0, v.wall]) });
    depth = v.length - 2 * v.wall;
  } else {
    depth = v.length - v.floor;
    const sliders = slidersIn(resolved, body, step, inner);
    const seated = (where: "top" | "bottom") => resolved.parts.filter((part) => part.part.seat?.on === body.id && part.part.seat.end === where && !part.part.hidden);
    // With no floor and no cap below, the bottom needs a piston of its own: the top then takes the highest one.
    const two = !(v.floor > 0) && !seated("bottom").length;
    let above: Slider | undefined;
    for (const where of ["top", "bottom"] as const) {
      const place = world([0, 0, where === "top" ? v.length : 0]);
      if (where === "bottom" && v.floor > 0) {
        ends.push({ where, kind: "floor", thick: v.floor, part: body, step, place, rim: world([outer, 0, v.floor]) });
        continue;
      }
      const closures = seated(where);
      const top = where === "top";
      // The face nearest the room is what closes it. A cup with its open side there may stand on the floor: its hollow is the room.
      const fits = sliders.filter((item) => {
        const [face, open] = [top ? item.low : item.high, item.closed === (top ? "high" : "low")];
        if (item === above || (above && face >= above.low)) return false;
        return face < v.length && (top ? face > v.floor - (open ? SAME_MM : 0) && face - v.floor + item.hollow * Number(open) > SAME_MM : face > 0);
      });
      const piston = closures.length ? undefined : top && !two ? fits[0] : fits.at(-1);
      if (piston) {
        if (top) above = piston;
        const [face, open] = [top ? piston.low : piston.high, piston.closed === (top ? "high" : "low")];
        const pressed = open ? face + (top ? piston.hollow : -piston.hollow) : face;
        // The wall of a cup is not checked by itself: the tube round it backs it. Where its hollow is out of the tube, nothing does.
        if (open && (top ? pressed > v.length + SAME_MM : pressed < -SAME_MM)) return no("limit", "pistonHollowOut", piston.part.id);
        // All of it inside is taken as drawn, however short. One that sticks out needs enough inside.
        const [inside, need] = [Math.min(piston.high, v.length) - Math.max(piston.low, Math.max(0, v.floor || 0)), PISTON_HOLD * 2 * inner];
        if (inside < Math.min(piston.high - piston.low, need) - SAME_MM) return no("limit", "pistonShallow", piston.part.id, { inside: { mm: Math.max(0, inside) }, need: { mm: need } });
        // Only the room in front of it is under pressure.
        depth -= top ? v.length - face : face;
        if (open) hollow += Math.PI * piston.radius ** 2 * piston.hollow;
        ends.push({
          where, kind: "piston", thick: piston.thick, part: piston.part, step: piston.step, place: world([0, 0, pressed]), rim: world([open ? piston.radius : inner, 0, pressed]),
          plate: { radius: piston.radius, wall: piston.wall, facing: piston.facing, solid: piston.closed === "both", open },
        });
        continue;
      }
      if (!closures.length) {
        // Something stands there that may be meant as a piston. Calling the end open would be as wrong as calling it closed.
        const stranger = strangerIn(resolved, body, step, inner, sliders);
        return stranger ? no("limit", "oddPiston", stranger.id) : no("design", where === "top" ? "openTop" : "openBottom", body.id);
      }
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
  let volume = area * depth + hollow;
  if (step.kind === "tank" && step.options.ends === "domed") volume = area * (depth - 2 * inner) + (4 / 3) * Math.PI * inner ** 3;
  for (const end of ends) {
    if (end.kind === "closure") volume -= (Math.PI / 4) * (end.step.v.fits ** 2 - (end.step.v.fits - 2 * end.step.v.wall) ** 2) * end.step.v.plug;
  }
  const nozzles = ends.filter((end) => end.step.kind === "nozzle");
  return {
    vessel: { body, step, inner, outer, volumeMl: volume / 1000, ends, ports, ...(nozzles.length === 1 ? { nozzle: nozzles[0] } : {}), wallPlace: world([outer, 0, v.length / 2]) },
  };
}
