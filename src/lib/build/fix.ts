import { tidy } from "./doc";
import { closureGap } from "./fit";
import { evaluate, resolveNames } from "./expr";
import { boundsOf, boxSeenFrom, spotsIn } from "./making";
import { makingsOf } from "./mixes";
import { kindDef, sizeName } from "./parts";
import { applyPose, compose, invert, isSound, MM_PER, resolveDesign, SAME_MM, type Resolved, type ResolvedPart, type ResolvedStep } from "./resolve";
import type { SprayReport } from "./spray";
import { axisOf, dot } from "./strength";
import { runTest } from "./tests";
import { findVessel } from "./vessel";
import { AXES, msg, type Design, type JoinKind, type Msg, type Part, type TestId, type TestReport, type Vec } from "./types";

export interface Fix {
  id: string;
  label: Msg;
  /** What changes, in plain words. */
  changes: Msg[];
  design: Design;
}

/** Sets a size in mm. A size that is only a name changes the name; any other sum is replaced by the number. */
export function setSize(design: Design, stepId: string, key: string, mm: number): Design {
  const text = tidy(mm / MM_PER[design.unit]);
  const current = design.parts.flatMap((part) => part.steps).find((step) => step.id === stepId)?.sizes[key]?.trim() ?? "";
  if (design.names.some((item) => item.name === current)) {
    return { ...design, names: design.names.map((item) => (item.name === current ? { ...item, value: text } : item)) };
  }
  return {
    ...design,
    parts: design.parts.map((part) => (part.steps.some((step) => step.id === stepId)
      ? { ...part, steps: part.steps.map((step) => (step.id === stepId ? { ...step, sizes: { ...step.sizes, [key]: text } } : step)) } : part)),
  };
}

const sizeOf = (design: Design, stepId: string, key: string): number => {
  const step = design.parts.flatMap((part) => part.steps).find((item) => item.id === stepId);
  return (step ? evaluate(step.sizes[key] ?? "", resolveNames(design.names)).value ?? NaN : NaN) * MM_PER[design.unit];
};
const round = (mm: number): number => (mm < 2 ? Math.ceil(mm * 10 - 1e-6) / 10 : Math.ceil(mm * 2 - 1e-6) / 2);

/** Puts a part that stands free at this spot, mm. Only what has to change is rewritten, as a plain number. */
function placeAt(design: Design, partId: string, to: Vec): Design {
  const now = resolveDesign(design).byId.get(partId)?.pose.t;
  if (!now || now.every((n, i) => Math.abs(n - to[i]) < 1e-3)) return design;
  const at = design.parts.find((part) => part.id === partId)!.at.map((text, i) => (Math.abs(now[i] - to[i]) < 1e-3 ? text : tidy(to[i] / MM_PER[design.unit]))) as Part["at"];
  return withPart(design, partId, { at });
}

/** The same for one step of a part: its place is counted from the part. */
function placeStepAt(design: Design, partId: string, stepId: string, to: Vec): Design {
  const now = resolveDesign(design).byId.get(partId)?.steps.find((step) => step.id === stepId)?.pose.t;
  if (!now || now.every((n, i) => Math.abs(n - to[i]) < 1e-3)) return design;
  return withPart(design, partId, { steps: design.parts.find((part) => part.id === partId)!.steps.map((step) => (step.id !== stepId ? step
    : { ...step, at: step.at.map((text, i) => (Math.abs(now[i] - to[i]) < 1e-3 ? text : tidy(to[i] / MM_PER[design.unit]))) as typeof step.at })) });
}

/** The room of a tube, box or tank, in the coordinates of that step: how far it and its walls reach from the middle line, its floor and its top. */
interface Room { round: boolean; half: [number, number]; outer: [number, number]; floor: number; top: number }
const roomOf = (step: ResolvedStep | undefined): Room | null => {
  if (!step) return null;
  const { v } = step;
  if (step.kind === "tube" || step.kind === "tank") {
    const [inner, outer] = [v.outside / 2 - v.wall, v.outside / 2];
    return { round: true, half: [inner, inner], outer: [outer, outer], floor: step.kind === "tank" ? v.wall : v.floor, top: v.length };
  }
  return step.kind === "box" ? { round: false, half: [v.length / 2 - v.wall, v.width / 2 - v.wall], outer: [v.length / 2, v.width / 2], floor: v.floor, top: v.height } : null;
};
type Box = [Vec, Vec];
/** Stands in the room: fits inside it across, reaches above the floor, starts below the top, and does not come out through the underside. */
const standsIn = (room: Room, [low, high]: Box): boolean => [0, 1].every((i) => low[i] >= -room.half[i] - SAME_MM && high[i] <= room.half[i] + SAME_MM)
  && low[2] > SAME_MM && high[2] > room.floor + SAME_MM && low[2] < room.top - SAME_MM;
/** Lies on the top edge: over the container, touching its top or reaching down into it from there, and not down to its floor. */
const restsOn = (room: Room, [low, high]: Box): boolean => !standsIn(room, [low, high]) && [0, 1].every((i) => low[i] < room.outer[i] - SAME_MM && high[i] > -room.outer[i] + SAME_MM)
  && low[2] <= room.top + SAME_MM && high[2] >= room.top - SAME_MM && high[2] > room.floor + SAME_MM && low[2] > room.floor + SAME_MM;
/** The space a step takes, in the coordinates of the first step of its part. A drilled hole is its middle line. */
function stepBox(first: ResolvedStep, step: ResolvedStep): Box {
  const lies = AXES.indexOf(step.options.along as "x" | "y" | "z");
  const drilled = step.kind === "hole" || step.kind === "screwhole";
  const ends: Box = drilled ? [0, 1].map((end) => AXES.map((_, i) => (i === lies ? step.v.depth * (step.kind === "hole" ? end - 0.5 : end - 1) : 0)) as Vec) as Box : boundsOf(step);
  const seen = compose(invert(first.pose), step.pose);
  const corners = Array.from({ length: 8 }, (_, corner) => applyPose(seen, [0, 1, 2].map((i) => ends[(corner >> i) & 1][i]) as Vec));
  return [[0, 1, 2].map((i) => Math.min(...corners.map((p) => p[i]))) as Vec, [0, 1, 2].map((i) => Math.max(...corners.map((p) => p[i]))) as Vec];
}
/** Where a cut is, in the coordinates of the first step of its part, in groups that hang together. */
const cutSpots = (first: ResolvedStep, cut: ResolvedStep): Vec[][] => { const seen = compose(invert(first.pose), cut.pose); return spotsIn(cut).map((spots) => spots.map((spot) => applyPose(seen, spot))); };
/** A cut that goes from the underside up through the floor into the room. */
function throughFloor(room: Room, spots: Vec[][]): boolean {
  const over = (p: Vec): boolean => p[2] >= room.floor - SAME_MM && (room.round ? Math.hypot(p[0], p[1]) <= room.half[0] + SAME_MM : Math.abs(p[0]) <= room.half[0] + SAME_MM && Math.abs(p[1]) <= room.half[1] + SAME_MM);
  return spots.some((group) => group.some((p) => p[2] <= SAME_MM) && group.some(over));
}
const reachOf = (spots: Vec[][]): Box => { const all = spots.flat(); return [[0, 1, 2].map((i) => Math.min(...all.map((p) => p[i]))) as Vec, [0, 1, 2].map((i) => Math.max(...all.map((p) => p[i]))) as Vec]; };

/**
 * A cut that went through the floor still does when the floor is thicker by `more`: it is made longer by as much, upwards, and no wider.
 * Whichever of its sizes does just that is the one changed, as a plain number. Null when none of them does.
 */
function keepThrough(design: Design, partId: string, cutId: string, before: Box, more: number): Design | null {
  const steps = (d: Design) => { const part = resolveDesign(d).byId.get(partId); return part && isSound(part) ? [part.steps[0], part.steps.find((step) => step.id === cutId)] : []; };
  const [first, cut] = steps(design);
  if (!first || !cut) return null;
  const up = axisOf(first.pose, "z");
  for (const size of kindDef(cut.kind).sizes) {
    if (size.type || !(cut.v[size.key] > 0)) continue;
    const text = tidy((cut.v[size.key] + more) / MM_PER[design.unit]);
    let next = withPart(design, partId, { steps: design.parts.find((part) => part.id === partId)!.steps.map((step) => (step.id === cutId ? { ...step, sizes: { ...step.sizes, [size.key]: text } } : step)) });
    let [base, longer] = steps(next);
    if (!base || !longer) continue;
    // It stays where it was at its lower end.
    const shift = before[0][2] - reachOf(cutSpots(base, longer))[0][2];
    if (Math.abs(shift) > 1e-9) {
      next = placeStepAt(next, partId, cutId, longer.pose.t.map((n, i) => n + shift * up[i]) as Vec);
      [base, longer] = steps(next);
      if (!base || !longer) continue;
    }
    const [spots, room] = [cutSpots(base, longer), roomOf(base)];
    const now = reachOf(spots);
    const same = [0, 1].every((i) => Math.abs(now[0][i] - before[0][i]) < 1e-6 && Math.abs(now[1][i] - before[1][i]) < 1e-6) && Math.abs(now[0][2] - before[0][2]) < 1e-6;
    if (same && Math.abs(now[1][2] - before[1][2] - more) < 1e-6 && room && throughFloor(room, spots)) return next;
  }
  return null;
}

/**
 * When the floor of a tube or box gets thicker and the room above it stays, the room goes up by `more`, and with it all that stands in it:
 * other parts, and later steps of the same part. A place that follows the floor by its own sum is left as it is written.
 * What lies on the top edge goes up as far as the top does, `higher`: a lid or a part put there by plain numbers, a step added there, a cut in the edge.
 * A cut that went through the floor is made longer so that it still does.
 */
function liftRoom(was: Resolved, next: Design, body: ResolvedPart, step: ResolvedStep, more: number, higher = more): Design {
  const room = roomOf(step);
  if (!room) return next;
  const full = compose(body.pose, step.pose);
  const up = axisOf(full, "z");
  let out = next;
  for (const part of was.parts) {
    if (part === body || part.part.seat || part.placeError || !part.steps.length) continue;
    const box = boxSeenFrom(part, full);
    const by = standsIn(room, box) ? more : restsOn(room, box) ? higher : 0;
    if (Math.abs(by) > 1e-9) out = placeAt(out, part.id, part.pose.t.map((n, i) => n + by * up[i]) as Vec);
  }
  const own = axisOf(step.pose, "z");
  for (const later of body.steps.slice(body.steps.indexOf(step) + 1)) {
    if (later.kind === "part") continue;
    const box = stepBox(step, later);
    // A hole drilled in a post goes up with the post. One that comes out under the floor does not stand in the room.
    const by = standsIn(room, box) ? more : restsOn(room, box) ? higher : 0;
    if (Math.abs(by) > 1e-9) { out = placeStepAt(out, body.id, later.id, later.pose.t.map((n, i) => n + by * own[i]) as Vec); continue; }
    if (later.op !== "cut" || !(more > 1e-9)) continue;
    const spots = cutSpots(step, later);
    if (!throughFloor(room, spots) || throughFloor({ ...room, floor: room.floor + more }, spots)) continue;
    out = keepThrough(out, body.id, later.id, reachOf(spots), more) ?? out;
  }
  return out;
}

/** The ends of a tank or tube are part of its length: when they get thicker it gets longer, so the room inside stays. */
function keepRoom(before: Design, next: Design, step: ResolvedStep): Design {
  const ends = (design: Design) => (step.kind === "tank" ? 2 * sizeOf(design, step.id, "wall") : sizeOf(design, step.id, "floor"));
  const more = ends(next) - ends(before);
  const long = step.v.length + more;
  const out = Math.abs(sizeOf(next, step.id, "length") - long) > 1e-3 ? setSize(next, step.id, "length", long) : next;
  if (Math.abs(more) < 1e-6) return out;
  // A piston stands some way above the floor, and a rod or another piston may stand on it. They all go up as far as the floor does.
  // What lies on the top goes up as far as the top does.
  const was = resolveDesign(before);
  const body = was.parts.find((part) => part.steps[0]?.id === step.id);
  return body ? liftRoom(was, out, body, step, step.kind === "tank" ? more / 2 : more, more) : out;
}

/** A box made taller: what lies on its top edge goes up with it. A lid that is held on it follows by itself. */
export function setBoxHeight(design: Design, partId: string, step: ResolvedStep, height: number): Design {
  const next = setSize(design, step.id, "height", height);
  const was = resolveDesign(design);
  const body = was.byId.get(partId);
  const higher = height - step.v.height;
  return body && Math.abs(higher) > 1e-9 ? liftRoom(was, next, body, step, 0, higher) : next;
}

/** Thicker walls grow outwards, so what is inside still fits. Closures as wide as the tube stay as wide. */
export function setWall(design: Design, partId: string, step: ResolvedStep, wall: number): Design {
  const bore = step.v.outside - 2 * step.v.wall;
  let next = setSize(design, step.id, "wall", wall);
  if (Math.abs(sizeOf(next, step.id, "outside") - 2 * wall - bore) > 1e-3) next = setSize(next, step.id, "outside", bore + 2 * wall);
  for (const part of design.parts) {
    const closure = part.steps[0];
    if (part.seat?.on !== partId || closure?.sizes.flange === undefined) continue;
    if (Math.abs(sizeOf(design, closure.id, "flange") - step.v.outside) < 0.01 && Math.abs(sizeOf(next, closure.id, "flange") - (bore + 2 * wall)) > 1e-3) {
      next = setSize(next, closure.id, "flange", bore + 2 * wall);
    }
  }
  return keepRoom(design, next, step);
}

/** A box keeps its room too: thicker walls go outwards, and a lid as large as the box stays as large, with its lip where the opening is. */
export function setBoxWall(design: Design, partId: string, step: ResolvedStep, wall: number): Design {
  const more = wall - step.v.wall;
  let next = setSize(design, step.id, "wall", wall);
  const lids = design.parts.filter((part) => part.seat?.on === partId && part.steps[0]?.kind === "lid").map((part) => part.steps[0]);
  for (const key of ["length", "width"]) {
    const want = step.v[key] + 2 * more;
    if (Math.abs(sizeOf(next, step.id, key) - want) > 1e-3) next = setSize(next, step.id, key, want);
    for (const lid of lids) {
      if (Math.abs(sizeOf(design, lid.id, key) - step.v[key]) < 0.01 && Math.abs(sizeOf(next, lid.id, key) - want) > 1e-3) next = setSize(next, lid.id, key, want);
    }
  }
  for (const lid of lids) {
    const want = sizeOf(design, lid.id, "inset") + more;
    if (Math.abs(sizeOf(next, lid.id, "inset") - want) > 1e-3) next = setSize(next, lid.id, "inset", want);
  }
  // A floor that has the wall's name gets thicker with it. The box gets taller by as much, so it stays as deep inside, and what stands in it goes up.
  const higher = sizeOf(next, step.id, "floor") - step.v.floor;
  const tall = step.v.height + higher;
  if (Math.abs(sizeOf(next, step.id, "height") - tall) > 1e-3) next = setSize(next, step.id, "height", tall);
  if (Math.abs(higher) < 1e-6) return next;
  const was = resolveDesign(design);
  const body = was.byId.get(partId);
  return body ? liftRoom(was, next, body, step, higher) : next;
}

interface Lever {
  start: number;
  most: number;
  set: (design: Design, mm: number) => Design;
}

/** Which size makes this kind of failure go away. */
function leversFor(design: Design, test: TestId, finding: { id: string; part?: string }): Lever[] {
  const part = resolveDesign(design).byId.get(finding.part ?? "");
  const step = part?.steps[0];
  if (!part || !step) return [];
  const single = (key: string): Lever[] => (step.v[key] > 0
    ? [{ start: step.v[key], most: Math.min(kindDef(step.kind).sizes.find((size) => size.key === key)!.max, step.v[key] * 12), set: (d, mm) => setSize(d, step.id, key, mm) }] : []);
  if (test === "pressure") {
    const found = findVessel(design, resolveDesign(design), design.tests.pressure.part);
    const vessel = "vessel" in found ? found.vessel : undefined;
    const piston = vessel?.ends.find((end) => end.kind === "piston" && end.part.id === part.id);
    /** A piston gets thicker away from the room. `share` is how much of the growth is on the side of the room, which it is moved back by. */
    const thicker = (key: "floor" | "length" | "height", share: number, also?: "length"): Lever[] => single(key).map((lever) => ({ ...lever, set: (d, mm) => {
      const now = resolveDesign(d).byId.get(part.id)!;
      const more = mm - now.steps[0].v[key];
      const up = axisOf(compose(vessel!.body.pose, vessel!.step.pose), "z").map((n) => n * (piston!.where === "top" ? 1 : -1));
      let next = setSize(d, step.id, key, mm);
      if (also) next = setSize(next, step.id, also, now.steps[0].v[also] + more);
      return placeAt(next, part.id, now.pose.t.map((n, i) => n + share * more * up[i]) as Vec);
    } }));
    // The face of a piston may grow into its own hollow, when that is not where the pressure is. The floor of the container may not.
    const floor = (): Lever[] => (piston?.plate?.open ? thicker("floor", 1, "length") : single("floor").map((lever) => (vessel && vessel.body.id !== part.id ? lever
      : { ...lever, set: (d, mm) => keepRoom(d, setSize(d, step.id, "floor", mm), resolveDesign(d).byId.get(part.id)!.steps[0]) })));
    switch (finding.id) {
      case "wall": case "wall-split": case "axial-split": case "port": case "dome": case "flat":
        return [{ start: step.v.wall, most: step.v.wall * 12, set: (d, mm) => {
          const now = resolveDesign(d).byId.get(part.id)!.steps[0];
          return setWall(d, part.id, now, mm);
        } }];
      case "joint": {
        const wall: Lever = { start: step.v.wall, most: step.v.wall * 12, set: (d, mm) => setWall(d, part.id, resolveDesign(d).byId.get(part.id)!.steps[0], mm) };
        return [wall, ...floor()];
      }
      case "plug": return single("wall");
      case "floor": return floor();
      // A bar gets longer at both ends. A cone that is one stands on its own zero and gets taller from there: towards the room when that end is away from it.
      case "face": return !piston ? [] : step.kind !== "cone" ? thicker("length", 0.5)
        : thicker("height", dot(axisOf(compose(part.pose, step.pose), "z"), axisOf(compose(vessel!.body.pose, vessel!.step.pose), "z")) * (piston.where === "top" ? 1 : -1) > 0 ? 0 : 1);
      case "closure": return single("thick");
      case "glue": case "thread": return single("plug");
      default: return [];
    }
  }
  if (test === "load") {
    if (finding.id === "sideways") return step.kind === "plate" ? single("thick") : [...single("width"), ...single("height")];
    if (step.kind === "plate" || step.kind === "bracket") return single("thick");
    if (step.options.shape === "round") return [{ start: step.v.height, most: step.v.height * 12, set: (d, mm) => setSize(setSize(d, step.id, "height", mm), step.id, "width", (step.v.width * mm) / step.v.height) }];
    return [...single("height"), ...single("width")];
  }
  return [];
}

/** Two parts can fail in the same way: a floor and the face of a piston. */
const usedBy = (report: TestReport, worst: { id: string; part?: string }): number => report.findings.find((finding) => finding.id === worst.id && finding.part === worst.part && finding.level === "fail")?.used ?? 0;

/** Raises one size at a time, always for whatever is weakest now, until the test passes. */
function strengthen(design: Design, test: TestId, first: TestReport): Design | null {
  let now = design;
  let report = first;
  for (let round_ = 0; round_ < 16 && report.verdict === "fail"; round_ += 1) {
    const worst = report.findings.find((finding) => finding.level === "fail" && finding.used !== undefined);
    if (!worst) return null;
    const better = leversFor(now, test, worst).map((lever) => {
      const good = (mm: number): Design | null => {
        const tried = lever.set(now, mm);
        const result = runTest(tried, test);
        return (result.verdict !== "unknown" || result.strong) && usedBy(result, worst) === 0 && resolveDesign(tried).parts.every((part) => part.part.hidden || isSound(part)) ? tried : null;
      };
      let high = lever.start;
      while (high < lever.most && !good(high)) high *= 1.25;
      if (high >= lever.most) return null;
      let low = high / 1.25;
      for (let i = 0; i < 12; i += 1) {
        const middle = (low + high) / 2;
        if (good(middle)) high = middle;
        else low = middle;
      }
      return good(round(high)) ?? good(high);
    }).find(Boolean);
    if (!better) return null;
    now = better;
    report = runTest(now, test);
  }
  return settled(report) ? now : null;
}

/** Passes, or would if the liquid were known to be harmless. A size cannot settle that. */
const settled = (report: TestReport): boolean => report.verdict === "pass" || Boolean(report.strong);

/**
 * Lists every size that differs, by part. `moved` is the sentence for a part that was put somewhere else, unless it lay on the top edge of
 * a tube, box or tank that got taller: then it is said to have gone up with that. A cut that went through a floor that is now thicker is
 * told of too: made longer so that it still does, or no longer going through.
 */
export function describe(before: Design, after: Design, moved: "build.fix.moved" | "build.fix.lifted" = "build.fix.moved"): Msg[] {
  const [a, b] = [resolveDesign(before), resolveDesign(after)];
  const out: Msg[] = [];
  // Containers that are taller now, as they were.
  const taller = a.parts.flatMap((old) => {
    const [room, now] = [roomOf(old.steps[0]), roomOf(b.byId.get(old.id)?.steps[0])];
    return room && now && Math.abs(now.top - room.top) > 1e-6 && !old.placeError ? [{ id: old.id, room, full: compose(old.pose, old.steps[0].pose) }] : [];
  });
  for (const part of after.parts) {
    const [old, next] = [a.byId.get(part.id), b.byId.get(part.id)];
    if (!old || !next) continue;
    const named = msg("build.plainText", { text: part.name });
    const [room, now] = [roomOf(old.steps[0]), roomOf(next.steps[0])];
    const thicker = room && now && now.floor - room.floor > 1e-6 ? now.floor - room.floor : 0;
    for (const step of next.steps) {
      const was = old.steps.find((item) => item.id === step.id);
      const typed = [part, old.part].map((of) => of.steps.find((item) => item.id === step.id)?.at);
      const put = Boolean(typed[0] && typed[1] && typed[0].some((text, i) => text !== typed[1]![i]));
      const what = msg(`build.kind.${step.kind}`);
      if (was && was !== old.steps[0] && step.op === "cut" && step.kind !== "part" && thicker && room && now && throughFloor(room, cutSpots(old.steps[0], was))) {
        const spots = cutSpots(next.steps[0], step);
        if (!throughFloor(now, spots)) { out.push(msg("build.fix.notThrough", { part: named, what })); continue; }
        const longer = reachOf(spots)[1][2] - reachOf(cutSpots(old.steps[0], was))[1][2];
        if (put || kindDef(step.kind).sizes.some((size) => !size.type && Math.abs(was.v[size.key] - step.v[size.key]) > 1e-3)) {
          out.push(msg("build.fix.through", { part: named, what, by: { mm: longer } }));
          continue;
        }
      }
      for (const size of kindDef(step.kind).sizes) {
        if (size.type) continue;
        if (was && Math.abs(was.v[size.key] - step.v[size.key]) > 1e-3) {
          out.push(msg("build.fix.size", { part: named, what: msg(sizeName(step.kind, size.key)), from: { mm: was.v[size.key] }, to: { mm: step.v[size.key] } }));
        }
      }
      // A step that was put higher because the floor under it got thicker, or the top edge it is on went up.
      const from = was && Math.hypot(...step.pose.t.map((n, i) => n - was.pose.t[i]));
      if (was && from && from > 1e-3 && put) {
        const onTop = room && now && Math.abs(now.top - room.top) > 1e-6 && step.kind !== "part" && !standsIn(room, stepBox(old.steps[0], was)) && restsOn(room, stepBox(old.steps[0], was));
        out.push(msg(onTop ? "build.fix.stepOnTop" : "build.fix.stepLifted", { part: named, what, by: { mm: from } }));
      }
    }
    // Only a place that was rewritten is told of. What follows a size by its own sum has not been changed.
    const far = Math.hypot(...next.pose.t.map((n, i) => n - old.pose.t[i]));
    if (far > 1e-3 && part.at.some((text, i) => text !== old.part.at[i])) {
      const onTop = !old.part.seat && old.steps.length > 0 && taller.some((body) => body.id !== old.id && restsOn(body.room, boxSeenFrom(old, body.full)));
      out.push(msg(onTop ? "build.fix.onTop" : moved, { part: named, by: { mm: far } }));
    }
  }
  return out;
}

export const withPart = (design: Design, id: string, change: Partial<Design["parts"][number]>): Design =>
  ({ ...design, parts: design.parts.map((part) => (part.id === id ? { ...part, ...change } : part)) });

/** Every fix here has been run through the same test and passes. */
export function suggestFixes(design: Design, test: TestId, report: TestReport): Fix[] {
  const out: Fix[] = [];
  const offer = (id: string, label: Msg, next: Design | null, changes?: Msg[]) => {
    if (!next || out.length >= 4 || out.some((fix) => JSON.stringify(fix.design) === JSON.stringify(next))) return;
    const list = changes ?? describe(design, next);
    if (next !== design && (test === "pressure" || test === "spray") && runTest(next, test).strong) list.push(msg("build.fix.liquidOpen"));
    out.push({ id, label, changes: list, design: next });
  };
  const passes = (next: Design, id: TestId = test) => (settled(runTest(next, id)) ? next : null);

  if (test === "make" || test === "fit") {
    // One button for each warning or failure that a single size settles.
    for (const finding of report.findings) {
      if (!finding.lever || finding.level === "ok") continue;
      const { step, key, mm } = finding.lever;
      const next = setSize(design, step, key, mm);
      if (!resolveDesign(next).parts.every((part) => part.part.hidden || isSound(part))) continue;
      const done = test === "make"
        ? !testStill(next, finding.id, finding.part) && failures(runTest(next, "make")) <= failures(report)
        : fitSettled(next, finding.part, finding.id);
      if (done) offer(`${finding.id}:${step}`, msg("build.fix.label.size"), next);
    }
    return out;
  }

  const wrong = failures(runTest(design, "make"));
  // A change that leaves something that cannot be made is no help.
  const makes = (next: Design) => (failures(runTest(next, "make")) <= wrong ? passes(next) : null);
  if (test === "spray") {
    const spray = report as SprayReport;
    if (spray.suggest) {
      const vesselNozzle = resolveDesign(design).parts.find((part) => part.steps[0]?.kind === "nozzle" && part.part.seat);
      if (vesselNozzle) {
        let next = setSize(design, vesselNozzle.steps[0].id, "hole", spray.suggest.hole);
        const bar = spray.suggest.bar;
        next = { ...next, tests: { ...next.tests, pressure: { ...next.tests.pressure, bar } } };
        if (spray.stopper === "pressure") {
          const wall = runTest(next, "pressure");
          const strong = wall.verdict === "fail" ? strengthen(next, "pressure", wall) : next;
          if (strong) offer("spray-walls", msg("build.fix.label.stronger"), makes(strong), [...describe(design, strong), msg("build.fix.bar", { bar })]);
        } else if (settled(report)) {
          const same = Math.abs(sizeOf(design, vesselNozzle.steps[0].id, "hole") - spray.suggest.hole) < 0.005 && Math.abs(design.tests.pressure.bar - bar) < 0.01;
          if (!same) offer("spray-use", msg("build.fix.label.use"), makes(next), [...describe(design, next), msg("build.fix.bar", { bar })]);
        }
      }
      return out;
    }
    if (report.verdict !== "fail") return out;
    const walls = runTest(design, "pressure");
    if (walls.verdict === "fail") {
      const strong = strengthen(design, "pressure", walls);
      if (strong) offer("stronger", msg("build.fix.label.stronger"), makes(strong));
      const safe = safePressure(design, walls);
      if (safe) offer("lower", msg("build.fix.label.lower", { bar: safe.tests.pressure.bar }), passes(safe), [msg("build.fix.bar", { bar: safe.tests.pressure.bar })]);
    }
    return out;
  }

  if (report.verdict === "pass") return out;
  if (test === "pressure") {
    // Once the parts fit, the walls may turn out too weak. The fix has to cover both.
    const finished = (next: Design): Design | null => {
      const result = runTest(next, "pressure");
      return result.verdict === "fail" ? strengthen(next, "pressure", result) : passes(next);
    };
    for (const finding of report.findings) {
      const closure = resolveDesign(design).byId.get(finding.part ?? "");
      const on = closure?.part.seat && resolveDesign(design).byId.get(closure.part.seat.on);
      if (!closure?.steps[0] || !on) continue;
      if (finding.id === "unsealed") {
        for (const kind of ["screwed", "glued"] as JoinKind[]) {
          const joins = [...design.joins.filter((join) => ![join.a, join.b].includes(closure.id) || ![join.a, join.b].includes(on.id)), { id: `${closure.id}-${on.id}`, a: on.id, b: closure.id, kind, glue: "epoxy" }];
          const next = { ...design, joins };
          const good = finished(next);
          if (good) offer(kind, msg(`build.fix.label.${kind}`), good, [msg("build.fix.join", { join: msg(`build.join.${kind}`) }), ...describe(design, good)]);
        }
        return out;
      }
      const step = closure.steps[0];
      const gap = closureGap(on, closure);
      const settle = (key: string, mm: number) => {
        offer(finding.id, msg("build.fix.label.size"), finished(setSize(design, step.id, key, mm)));
      };
      if ((finding.id === "tooWide" || finding.id === "tooNarrow") && gap) settle("fits", gap.best);
      if (finding.id === "flangeShort") settle("flange", on.steps[0].v.outside);
      if (finding.id === "plugsMeet" && gap) {
        const half = Math.floor(gap.depth * 4.5) / 10;
        const both = resolveDesign(design).parts.filter((item) => item.part.seat?.on === on.part.id && !item.part.hidden && (item.steps[0]?.v.plug ?? 0) > half);
        offer(finding.id, msg("build.fix.label.size"), finished(both.reduce((next, item) => setSize(next, item.steps[0].id, "plug", half), design)));
      }
      if (finding.id === "plugLong" && gap) settle("plug", Math.floor(gap.depth * 5) / 10);
    }
    if (out.length) return out;
  }
  if (report.verdict !== "fail") return out;

  const strong = strengthen(design, test, report);
  if (strong) offer("stronger", msg("build.fix.label.stronger"), makes(strong));
  const culprit = report.findings.find((finding) => finding.level === "fail")?.part;
  const part = design.parts.find((item) => item.id === culprit);
  if (part) {
    if (part.making === "printed") {
      for (const up of AXES) if (up !== part.up) offer(`up-${up}`, msg("build.fix.label.up"), makes(withPart(design, part.id, { up })), [msg("build.fix.up", { part: msg("build.plainText", { text: part.name }), axis: msg(`build.axis.${up}`) })]);
    }
    for (const making of makingsOf(part.material)) {
      if (making !== part.making) offer(`make-${making}`, msg(`build.fix.label.${making}`), makes(withPart(design, part.id, { making })), [msg("build.fix.making", { part: msg("build.plainText", { text: part.name }), making: msg(`build.making.${making}`) })]);
    }
  }
  if (test === "pressure") {
    const safe = safePressure(design, report);
    if (safe) offer("lower", msg("build.fix.label.lower", { bar: safe.tests.pressure.bar }), passes(safe), [msg("build.fix.bar", { bar: safe.tests.pressure.bar })]);
  }
  return out;
}

function safePressure(design: Design, report: TestReport): Design | null {
  const { safeBar } = report as TestReport & { safeBar?: number | null };
  const bar = Math.floor((safeBar ?? 0) * 10) / 10;
  return bar >= 0.1 ? { ...design, tests: { ...design.tests, pressure: { ...design.tests.pressure, bar } } } : null;
}

export const failures = (report: TestReport): number => report.findings.filter((finding) => finding.level === "fail").length;
const testStill = (design: Design, id: string, part?: string): boolean => runTest(design, "make").findings.some((finding) => finding.id === id && finding.part === part);

function fitSettled(design: Design, partId: string | undefined, id: string): boolean {
  const resolved = resolveDesign(design);
  const closure = resolved.byId.get(partId ?? "");
  const on = closure?.part.seat && resolved.byId.get(closure.part.seat.on);
  const found = on && closure ? closureGap(on, closure) : null;
  return Boolean(found && (id === "tooLong" ? !found.tooLong : found.gap >= 0 && found.gap <= 0.5));
}
