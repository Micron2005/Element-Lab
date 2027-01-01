import { tidy } from "./doc";
import { closureGap, pinFits } from "./fit";
import { evaluate, readNumber, resolveNames } from "./expr";
import { boundsOf, boxSeenFrom, followsCut, sideOf, spotsIn, unsureCuts } from "./making";
import { MATERIALS, type MaterialId } from "./materials";
import { makingsOf } from "./mixes";
import { kindDef, sizeName, SITS_ON } from "./parts";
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

/**
 * Sets a size in mm. A size that is only a name changes the name. A sum is kept and added to, so it still follows what it followed:
 * "t / 2" becomes "t / 2 + 3.5". Only a sum too long to add to, or one that cannot be read, becomes the plain number.
 */
export function setSize(design: Design, stepId: string, key: string, mm: number): Design {
  const current = design.parts.flatMap((part) => part.steps).find((step) => step.id === stepId)?.sizes[key]?.trim() ?? "";
  if (design.names.some((item) => item.name === current)) {
    return { ...design, names: design.names.map((item) => (item.name === current ? { ...item, value: tidy(mm / MM_PER[design.unit]) } : item)) };
  }
  const now = current && readNumber(current).value === undefined ? evaluate(current, resolveNames(design.names)).value : undefined;
  const text = now === undefined ? tidy(mm / MM_PER[design.unit]) : Math.abs(mm - now * MM_PER[design.unit]) < 1e-9 ? current : plus(design, current, mm - now * MM_PER[design.unit]);
  return {
    ...design,
    parts: design.parts.map((part) => (part.steps.some((step) => step.id === stepId)
      ? { ...part, steps: part.steps.map((step) => (step.id === stepId ? { ...step, sizes: { ...step.sizes, [key]: text } } : step)) } : part)),
  };
}

/** Sizes a cap, nozzle or lid from what it sits on, leaving room to go in. */
export function sizeToFit(design: Design, id: string): Design {
  const resolved = resolveDesign(design);
  const closure = resolved.byId.get(id);
  const on = closure?.part.seat ? resolved.byId.get(closure.part.seat.on) : undefined;
  const step = closure?.part.steps.find((item) => !item.hidden);
  const base = on?.steps[0];
  if (!step || !base || SITS_ON[step.kind] !== base.kind) return design;
  let next = design;
  const set = (key: string, mm: number) => { next = setSize(next, step.id, key, mm); };
  if (base.kind === "tube") {
    const bore = base.v.outside - 2 * base.v.wall;
    set("fits", Math.max(0.5, bore - 0.2));
    set("flange", base.v.outside);
    const now = resolveDesign(next).byId.get(id)!;
    const deep = base.v.length - base.v.floor;
    if (now.steps[0]?.v.plug > deep) set("plug", deep / 2);
  } else {
    set("length", base.v.length);
    set("width", base.v.width);
    const gap = closureGap(resolveDesign(next).byId.get(on!.id)!, resolveDesign(next).byId.get(id)!);
    set("inset", gap ? gap.best : base.v.wall + 0.2);
  }
  return next;
}

const sizeOf = (design: Design, stepId: string, key: string): number => {
  const step = design.parts.flatMap((part) => part.steps).find((item) => item.id === stepId);
  return (step ? evaluate(step.sizes[key] ?? "", resolveNames(design.names)).value ?? NaN : NaN) * MM_PER[design.unit];
};
const round = (mm: number): number => (mm < 2 ? Math.ceil(mm * 10 - 1e-6) / 10 : Math.ceil(mm * 2 - 1e-6) / 2);

/**
 * A size or a place as it is written, made larger by so many mm. A plain number becomes the new number. A name or a sum is kept and added to:
 * "t" becomes "t + 2", so it still follows what it followed. Only a sum too long to add to becomes a plain number.
 */
function plus(design: Design, text: string, mm: number): string {
  const by = mm / MM_PER[design.unit];
  const plain = readNumber(text).value;
  if (plain !== undefined) return tidy(plain + by);
  const names = resolveNames(design.names);
  const now = evaluate(text, names).value;
  if (now === undefined) return text;
  // The number added is written with five decimals at most, as every number in a design is.
  const added = tidy(Math.abs(by));
  const longer = `${text.trim()} ${by < 0 ? "-" : "+"} ${added}`;
  const then = evaluate(longer, names).value;
  return then !== undefined && Math.abs(then - now - Math.sign(by) * Number(added)) < 1e-9 ? longer : tidy(now + by);
}

/** Puts a part that stands free at this spot, mm. Only what has to change is rewritten: a plain number as the new number, a sum with the way added to it. */
function placeAt(design: Design, partId: string, to: Vec): Design {
  const now = resolveDesign(design).byId.get(partId)?.pose.t;
  if (!now || now.every((n, i) => Math.abs(n - to[i]) < 1e-3)) return design;
  const at = design.parts.find((part) => part.id === partId)!.at.map((text, i) => (Math.abs(now[i] - to[i]) < 1e-3 ? text : plus(design, text, to[i] - now[i]))) as Part["at"];
  return withPart(design, partId, { at });
}

/** The same for one step of a part: its place is counted from the part. */
function placeStepAt(design: Design, partId: string, stepId: string, to: Vec): Design {
  const now = resolveDesign(design).byId.get(partId)?.steps.find((step) => step.id === stepId)?.pose.t;
  if (!now || now.every((n, i) => Math.abs(n - to[i]) < 1e-3)) return design;
  return withPart(design, partId, { steps: design.parts.find((part) => part.id === partId)!.steps.map((step) => (step.id !== stepId ? step
    : { ...step, at: step.at.map((text, i) => (Math.abs(now[i] - to[i]) < 1e-3 ? text : plus(design, text, to[i] - now[i]))) as typeof step.at })) });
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
/**
 * The same for a later step of the container itself. A drilled hole is its middle line, and in a round room both its ends have to be in the
 * round: one that goes out through the side wall beside the middle line does not stand in the room.
 */
const stepStandsIn = (room: Room, box: Box, drilled: boolean): boolean => standsIn(room, box)
  && (!room.round || !drilled || [box[0], box[1]].every((a) => [box[0], box[1]].every((b) => Math.hypot(a[0], b[1]) <= room.half[0] + SAME_MM)));
/** Lies on the top edge: over the container, touching its top or reaching down into it from there, and not down to its floor. */
const restsOn = (room: Room, [low, high]: Box): boolean => !standsIn(room, [low, high]) && [0, 1].every((i) => low[i] < room.outer[i] - SAME_MM && high[i] > -room.outer[i] + SAME_MM)
  && low[2] <= room.top + SAME_MM && high[2] >= room.top - SAME_MM && high[2] > room.floor + SAME_MM && low[2] > room.floor + SAME_MM;
/** Lies on another part: over it, reaching above its top, and touching that top or let into it from above. Both seen along the same directions. */
const liesOn = ([low, high]: Box, [under, top]: Box): boolean => [0, 1].every((i) => low[i] < top[i] - SAME_MM && high[i] > under[i] + SAME_MM)
  && high[2] > top[2] + SAME_MM && low[2] <= top[2] + SAME_MM && low[2] >= under[2] - SAME_MM;
/** The space a step takes, in the coordinates of the first step of its part. A drilled hole is its middle line. */
function stepBox(first: ResolvedStep, step: ResolvedStep): Box {
  const lies = AXES.indexOf(step.options.along as "x" | "y" | "z");
  const drilled = step.kind === "hole" || step.kind === "screwhole";
  const ends: Box = drilled ? [0, 1].map((end) => AXES.map((_, i) => (i === lies ? step.v.depth * (step.kind === "hole" ? end - 0.5 : end - 1) : 0)) as Vec) as Box : boundsOf(step);
  const seen = compose(invert(first.pose), step.pose);
  const corners = Array.from({ length: 8 }, (_, corner) => applyPose(seen, [0, 1, 2].map((i) => ends[(corner >> i) & 1][i]) as Vec));
  return [[0, 1, 2].map((i) => Math.min(...corners.map((p) => p[i]))) as Vec, [0, 1, 2].map((i) => Math.max(...corners.map((p) => p[i]))) as Vec];
}
/**
 * Spots that are in a cut for sure, in its own coordinates, in groups that hang together: all over it for the kinds that are followed spot
 * by spot, and the middle line of a thread, which is solid there. None for a ring of wire, a spring, a gear, letters, a bracket or another
 * part: the space they take does not say where they are, so nothing is claimed of them.
 */
const sureSpots = (cut: ResolvedStep): Vec[][] => (followsCut(cut.kind) ? spotsIn(cut) : cut.kind === "thread" ? [spotsIn(cut)[2]] : []);
/** The same in the coordinates of the first step of its part. */
const cutSpots = (first: ResolvedStep, cut: ResolvedStep): Vec[][] => { const seen = compose(invert(first.pose), cut.pose); return sureSpots(cut).map((spots) => spots.map((spot) => applyPose(seen, spot))); };
/** A cut that goes from the underside up through the floor into the room. */
function throughFloor(room: Room, spots: Vec[][]): boolean {
  const over = (p: Vec): boolean => p[2] >= room.floor - SAME_MM && (room.round ? Math.hypot(p[0], p[1]) <= room.half[0] + SAME_MM : Math.abs(p[0]) <= room.half[0] + SAME_MM && Math.abs(p[1]) <= room.half[1] + SAME_MM);
  return spots.some((group) => group.some((p) => p[2] <= SAME_MM) && group.some(over));
}
const reachOf = (spots: Vec[][]): Box => { const all = spots.flat(); return [[0, 1, 2].map((i) => Math.min(...all.map((p) => p[i]))) as Vec, [0, 1, 2].map((i) => Math.max(...all.map((p) => p[i]))) as Vec]; };

/** The same seen with the cut: whether it goes through the floor of the container it is in. */
const goesThroughFloor = (first: ResolvedStep, cut: ResolvedStep): boolean => { const room = roomOf(first); return Boolean(room && throughFloor(room, cutSpots(first, cut))); };
/**
 * A cut that goes from the room out through the side wall of a tube or box: one piece of it is in the room and at or past the outer skin.
 * In a tank, which is closed all round: out through its skin anywhere, its ends too.
 */
function throughWall(first: ResolvedStep, cut: ResolvedStep): boolean {
  if (first.kind === "tank") {
    const side = sideOf(first, cut);
    return sureSpots(cut).some((group) => {
      let [room, open] = [false, false];
      for (const spot of group) {
        const where = side(spot);
        if (where > 0) room = true;
        else if (where < 0) open = true;
        if (room && open) return true;
      }
      return false;
    });
  }
  const room = roomOf(first);
  if (!room) return false;
  const high = (p: Vec): boolean => p[2] <= room.top + SAME_MM;
  const inside = (p: Vec): boolean => high(p) && p[2] >= room.floor - SAME_MM
    && (room.round ? Math.hypot(p[0], p[1]) <= room.half[0] + SAME_MM : Math.abs(p[0]) <= room.half[0] + SAME_MM && Math.abs(p[1]) <= room.half[1] + SAME_MM);
  const past = (p: Vec): boolean => high(p) && p[2] >= -SAME_MM
    && (room.round ? Math.hypot(p[0], p[1]) >= room.outer[0] - SAME_MM : Math.abs(p[0]) >= room.outer[0] - SAME_MM || Math.abs(p[1]) >= room.outer[1] - SAME_MM);
  return cutSpots(first, cut).some((group) => group.some(past) && group.some(inside));
}

/**
 * A cut of a kind that is not followed, where the wall or the floor it may go through got thicker: it cannot be said whether it still does.
 * In a tank: one whose space reaches both the room and the open. In a tube or a box: one whose space reaches into the room and down to
 * the underside, or out to the side of the container as it was.
 */
function cutInDoubt(first: ResolvedStep, cut: ResolvedStep, floor: boolean, wall: boolean, other?: Box | null): boolean {
  if (cut.op !== "cut" || cut === first || sureSpots(cut).length > 0) return false;
  if (first.kind === "tank") return unsureCuts([first, cut], first).length > 0;
  const room = roomOf(first);
  // A cut made by another part takes the room that part takes: `other`. Without it nothing can be said.
  if (!room || (cut.kind === "part" && !other)) return false;
  const [low, high] = cut.kind === "part" ? other! : stepBox(first, cut);
  const inRoom = [0, 1].every((i) => low[i] < room.half[i] - SAME_MM && high[i] > -room.half[i] + SAME_MM) && high[2] > room.floor + SAME_MM && low[2] < room.top - SAME_MM;
  const down = floor && low[2] < SAME_MM;
  const out = wall && high[2] > SAME_MM && low[2] < room.top - SAME_MM && [0, 1].some((i) => high[i] > room.outer[i] - SAME_MM || low[i] < -room.outer[i] + SAME_MM);
  return inRoom && (down || out);
}

/** The room that a cut made by another part takes, in the coordinates of the first step of the part it is cut from. */
function partCutBox(all: Resolved, body: ResolvedPart, first: ResolvedStep, cut: ResolvedStep): Box | null {
  const other = cut.kind === "part" ? all.byId.get(cut.source ?? "") : undefined;
  return other && other.steps.some((step) => step.op === "add") ? boxSeenFrom(other, compose(body.pose, compose(invert(cut.pose), first.pose))) : null;
}

/** Every copy of a step, in the order they are made. They share its name. */
const copiesOf = (part: ResolvedPart | undefined, id: string): ResolvedStep[] => part?.steps.filter((step) => step.id === id) ?? [];

/**
 * A cut made longer at one of its ends, so that it goes `through` again: by the first of `amounts` that does it. Its other end stays where
 * it is, and it gets no wider. Whichever of its sizes does just that is the one changed: a plain number becomes the new number, and a name
 * or a sum is added to. `baseId` is the tube, box or tank it is cut into. Null when no size does it.
 */
function keepThrough(design: Design, partId: string, baseId: string, cutId: string, amounts: number[], through: (first: ResolvedStep, cut: ResolvedStep) => boolean, went: boolean[] = [true]): Design | null {
  const found = (d: Design) => { const part = resolveDesign(d).byId.get(partId); return part && isSound(part) ? part : undefined; };
  const steps = (d: Design) => { const part = found(d); return part ? [baseId, cutId].map((id) => part.steps.find((step) => step.id === id)) : []; };
  // Of a cut with copies, each copy that went through has to go through again: `went`, by copy.
  const allThrough = (d: Design): boolean => { const part = found(d); const base = part?.steps.find((step) => step.id === baseId); const copies = copiesOf(part, cutId); return Boolean(base) && went.every((must, i) => !must || (copies[i] !== undefined && through(base!, copies[i]))); };
  const [first, cut] = steps(design);
  const typed = design.parts.find((part) => part.id === partId)?.steps.find((step) => step.id === cutId);
  if (!first || !cut || !typed) return null;
  // The space it takes, along its own directions.
  const before = reachOf(spotsIn(cut));
  for (const more of amounts) for (const size of kindDef(cut.kind).sizes) {
    if (size.type || !(cut.v[size.key] > 0)) continue;
    const text = plus(design, typed.sizes[size.key] ?? tidy(cut.v[size.key] / MM_PER[design.unit]), more);
    const sized = withPart(design, partId, { steps: design.parts.find((part) => part.id === partId)!.steps.map((step) => (step.id === cutId ? { ...step, sizes: { ...step.sizes, [size.key]: text } } : step)) });
    const longer = steps(sized)[1];
    if (!longer) continue;
    const after = reachOf(spotsIn(longer));
    const grown = [0, 1, 2].map((i) => after[1][i] - after[0][i] - (before[1][i] - before[0][i]));
    for (let i = 0; i < 3; i += 1) {
      // Longer along one of its directions only, and by just this much.
      if (grown.some((n, j) => Math.abs(n - (j === i ? more : 0)) > 1e-6)) continue;
      for (const end of [1, 0]) {
        // Put back so that its other end, and its sides, are where they were.
        const back = [0, 1, 2].map((j) => before[j === i ? 1 - end : 0][j] - after[j === i ? 1 - end : 0][j]);
        const to = longer.pose.t.map((n, k) => n + AXES.reduce((sum, axis, j) => sum + back[j] * axisOf(longer.pose, axis)[k], 0)) as Vec;
        const next = placeStepAt(sized, partId, cutId, to);
        if (allThrough(next)) return next;
      }
    }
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
  const done = new Set<string>();
  for (const later of body.steps.slice(body.steps.findIndex((item) => item.id === step.id) + 1)) {
    // A step with copies is one step: it is moved once, by where its first copy is, and its cut is judged by every copy.
    if (later.kind === "part" || done.has(later.id)) continue;
    done.add(later.id);
    const box = stepBox(step, later);
    // A hole drilled in a post goes up with the post. One that comes out under the floor does not stand in the room.
    const by = stepStandsIn(room, box, later.kind === "hole" || later.kind === "screwhole") ? more : restsOn(room, box) ? higher : 0;
    if (Math.abs(by) > 1e-9) { out = placeStepAt(out, body.id, later.id, later.pose.t.map((n, i) => n + by * own[i]) as Vec); continue; }
    const went = copiesOf(body, later.id).map((copy) => goesThroughFloor(step, copy));
    if (later.op !== "cut" || !(more > 1e-9) || !went.some(Boolean)) continue;
    // As it is now: one whose length follows the floor by its own sum has grown already.
    const now = resolveDesign(out).byId.get(body.id);
    const base = now?.steps.find((item) => item.id === step.id);
    const copies = copiesOf(now, later.id);
    if (!base || !copies.length || went.every((must, i) => !must || (copies[i] !== undefined && goesThroughFloor(base, copies[i])))) continue;
    out = keepThrough(out, body.id, step.id, later.id, [more], goesThroughFloor, went) ?? out;
  }
  // What lies on a part that has gone up goes with it: a handle on a lid, whether the lid is held on the container or was put there by numbers.
  const free = was.parts.filter((part) => part !== body && !part.placeError && part.steps.length);
  const boxes = new Map(free.map((part) => [part.id, boxSeenFrom(part, full)]));
  const now = resolveDesign(out);
  const gone = new Map<string, Vec>();
  for (const part of free) {
    const way = now.byId.get(part.id)?.pose.t.map((n, i) => n - part.pose.t[i]) as Vec | undefined;
    if (way && Math.hypot(...way) > 1e-9) gone.set(part.id, way);
  }
  for (let again = gone.size > 0; again;) {
    again = false;
    for (const part of free) {
      if (part.part.seat || gone.has(part.id)) continue;
      const under = free.find((other) => gone.has(other.id) && liesOn(boxes.get(part.id)!, boxes.get(other.id)!));
      if (!under) continue;
      const way = gone.get(under.id)!;
      out = placeAt(out, part.id, part.pose.t.map((n, i) => n + way[i]) as Vec);
      gone.set(part.id, way);
      again = true;
    }
  }
  return out;
}

/**
 * Walls that got thicker by `more` have grown outwards. A cut that went from the room out through the wall is made longer at its outer end,
 * so that it still does. One that is long enough as it is, is left alone.
 */
function keepWallCuts(was: Resolved, next: Design, partId: string, step: ResolvedStep, more: number): Design {
  const body = was.byId.get(partId);
  const from = body?.steps.findIndex((item) => item.id === step.id) ?? -1;
  if (!body || from < 0 || !(more > 1e-9)) return next;
  let out = next;
  const done = new Set<string>();
  for (const later of body.steps.slice(from + 1)) {
    if (later.op !== "cut" || later.kind === "part" || done.has(later.id)) continue;
    done.add(later.id);
    const went = copiesOf(body, later.id).map((copy) => throughWall(step, copy));
    if (!went.some(Boolean)) continue;
    const now = resolveDesign(out).byId.get(partId);
    const base = now?.steps.find((item) => item.id === step.id);
    const copies = copiesOf(now, later.id);
    if (!base || !copies.length || went.every((must, i) => !must || (copies[i] !== undefined && throughWall(base, copies[i])))) continue;
    // Through the wall as it would be with the floor as it was: one that has ended up in a thicker floor is not helped by being longer, and is
    // told of. It is still made long enough for the wall, so that moving it up is all that is left to do.
    const reaches = (first: ResolvedStep, cut: ResolvedStep) => throughWall(first.kind === "tank" ? first : { ...first, v: { ...first.v, floor: step.v.floor } }, cut);
    if (went.every((must, i) => !must || (copies[i] !== undefined && reaches(base, copies[i])))) continue;
    // A cut that meets the wall at a slant needs more than the wall got thicker.
    out = keepThrough(out, partId, step.id, later.id, [1, 1.5, 2, 3].map((times) => times * more), reaches, went) ?? out;
  }
  return out;
}

/** Kinds that are used as a lid and lie flat: `length` runs along their own x and `width` along their own y. */
const FLAT_LIDS = ["lid", "plate"];
/** How much wider than before the container is on each side, across its x and y. */
const grownOut = (room: Room, now: Room): [number, number] => [now.outer[0] - room.outer[0], now.outer[1] - room.outer[1]];
/** As wide as the container along one of its directions: from one outer side to the other. */
const coversAll = (room: Room, [low, high]: Box, i: number): boolean => Math.abs(low[i] + room.outer[i]) < 0.01 && Math.abs(high[i] - room.outer[i]) < 0.01;

/**
 * Walls that grew outwards leave a lid that was as large as the container too small. One that is held on it is seen to where the walls are
 * changed. This is for a lid that was only put on the top edge by numbers: a lid, a plate or a cap as wide as the container is made as much
 * wider as the container is now, and the lip of a lid stays where the opening is. Anything else that was as wide is told of by `describe`.
 */
function widenLids(was: Resolved, next: Design, body: ResolvedPart, step: ResolvedStep): Design {
  const [room, wider] = [roomOf(step), roomOf(resolveDesign(next).byId.get(body.id)?.steps.find((item) => item.id === step.id))];
  if (!room || !wider || step.kind === "tank") return next;
  const grew = grownOut(room, wider);
  const full = compose(body.pose, step.pose);
  let out = next;
  for (const part of was.parts) {
    const lid = part.steps[0];
    if (part === body || part.part.seat || part.placeError || !lid) continue;
    const box = boxSeenFrom(part, full);
    if (!restsOn(room, box)) continue;
    let tried = out;
    const set = (key: string, mm: number) => { if (Math.abs(sizeOf(tried, lid.id, key) - mm) > 1e-3) tried = setSize(tried, lid.id, key, mm); };
    const own = compose(part.pose, lid.pose);
    if (FLAT_LIDS.includes(lid.kind)) {
      // Which of its two sizes runs along which side of the container.
      const keys = [0, 1].map((i) => (["length", "width"] as const).find((_, a) => Math.abs(dot(axisOf(own, AXES[a]), axisOf(full, AXES[i]))) > 1 - 1e-6));
      const wide = [0, 1].filter((i) => grew[i] > 1e-6 && keys[i] && coversAll(room, box, i) && Math.abs(lid.v[keys[i]!] - 2 * room.outer[i]) < 0.01);
      // A lip is counted from the edge of the lid, by one size for all four sides: it stays where the opening is only when the lid grows on all four.
      const lip = lid.kind === "lid" && lid.v.lip > 0;
      if (lip && (wide.length < 2 || Math.abs(grew[0] - grew[1]) > 1e-6)) continue;
      for (const i of wide) set(keys[i]!, lid.v[keys[i]!] + 2 * grew[i]);
      if (lip && wide.length) set("inset", lid.v.inset + grew[0]);
    } else if ((lid.kind === "cap" || lid.kind === "nozzle") && room.round && grew[0] > 1e-6 && coversAll(room, box, 0) && coversAll(room, box, 1) && Math.abs(lid.v.flange - 2 * room.outer[0]) < 0.01) {
      set("flange", lid.v.flange + 2 * grew[0]);
    }
    if (tried === out) continue;
    // Kept only when it now covers the container from side to side again.
    const seen = resolveDesign(tried);
    const [put, under] = [seen.byId.get(part.id), seen.byId.get(body.id)];
    const base = under?.steps.find((item) => item.id === step.id);
    if (put && under && base && isSound(put) && [0, 1].every((i) => !coversAll(room, box, i) || coversAll(wider, boxSeenFrom(put, compose(under.pose, base.pose)), i))) out = tried;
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
  const was = resolveDesign(design);
  const body = was.byId.get(partId);
  next = keepWallCuts(was, keepRoom(design, next, step), partId, step, wall - step.v.wall);
  return body ? widenLids(was, next, body, step) : next;
}

/** A box keeps its room too: thicker walls go outwards, and a lid as large as the box stays as large, with its lip where the opening is. */
export function setBoxWall(design: Design, partId: string, step: ResolvedStep, wall: number): Design {
  const more = wall - step.v.wall;
  let next = setSize(design, step.id, "wall", wall);
  const lids = design.parts.filter((part) => part.seat?.on === partId && part.steps[0]?.kind === "lid").map((part) => part.steps[0]);
  for (const key of ["length", "width"]) {
    const want = step.v[key] + 2 * more;
    if (Math.abs(sizeOf(next, step.id, key) - want) > 1e-3) next = setSize(next, step.id, key, want);
  }
  for (const lid of lids) {
    const wide = ["length", "width"].filter((key) => Math.abs(sizeOf(design, lid.id, key) - step.v[key]) < 0.01);
    // The lip is counted from the edge of the lid, by one size for all four sides. It stays where the opening is when the lid grows on all
    // four with the box, and when it does not grow at all. A lid with a lip that is as large as the box one way only is left as it is.
    const lip = sizeOf(design, lid.id, "lip") > 0;
    if (lip && wide.length === 1) continue;
    for (const key of wide) if (Math.abs(sizeOf(next, lid.id, key) - (step.v[key] + 2 * more)) > 1e-3) next = setSize(next, lid.id, key, step.v[key] + 2 * more);
    const want = sizeOf(design, lid.id, "inset") + more;
    if (wide.length === 2 && Math.abs(sizeOf(next, lid.id, "inset") - want) > 1e-3) next = setSize(next, lid.id, "inset", want);
  }
  // A floor that has the wall's name gets thicker with it. The box gets taller by as much, so it stays as deep inside, and what stands in it goes up.
  const higher = sizeOf(next, step.id, "floor") - step.v.floor;
  const tall = step.v.height + higher;
  if (Math.abs(sizeOf(next, step.id, "height") - tall) > 1e-3) next = setSize(next, step.id, "height", tall);
  const was = resolveDesign(design);
  const body = was.byId.get(partId);
  if (!body) return next;
  if (Math.abs(higher) > 1e-6) next = liftRoom(was, next, body, step, higher);
  return widenLids(was, keepWallCuts(was, next, partId, step, more), body, step);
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
    // A spring: thicker wire is stiffer and is twisted less hard. The coil stays as wide outside.
    if (step.kind === "spring") return single("wire");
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
  // Tubes and boxes whose walls have grown outwards, as they were and as they are.
  const wider = a.parts.flatMap((old) => {
    const next = b.byId.get(old.id);
    const [room, now] = [roomOf(old.steps[0]), roomOf(next?.steps[0])];
    return room && now && next && old.steps[0].kind !== "tank" && Math.max(...grownOut(room, now)) > 1e-6 && !old.placeError && !next.placeError
      ? [{ id: old.id, name: old.part.name, room, now, full: compose(old.pose, old.steps[0].pose), fullNow: compose(next.pose, next.steps[0].pose) }] : [];
  });
  const wayOf = (id: string): Vec | undefined => { const [old, next] = [a.byId.get(id), b.byId.get(id)]; return old && next ? next.pose.t.map((n, i) => n - old.pose.t[i]) as Vec : undefined; };
  for (const part of after.parts) {
    const [old, next] = [a.byId.get(part.id), b.byId.get(part.id)];
    if (!old || !next) continue;
    const named = msg("build.plainText", { text: part.name });
    const [room, now] = [roomOf(old.steps[0]), roomOf(next.steps[0])];
    const thicker = room && now && now.floor - room.floor > 1e-6 ? now.floor - room.floor : 0;
    const stouter = Boolean(room && now && Math.max(...grownOut(room, now)) > 1e-6);
    // A step with copies is told of once. Its cut is judged by every copy that went through.
    const seen = new Set<string>();
    for (const step of next.steps) {
      if (seen.has(step.id)) continue;
      seen.add(step.id);
      const was = old.steps.find((item) => item.id === step.id);
      const copies = copiesOf(old, step.id).flatMap((before, i): [ResolvedStep, ResolvedStep][] => { const after = copiesOf(next, step.id)[i]; return after ? [[before, after]] : []; });
      const typed = [part, old.part].map((of) => of.steps.find((item) => item.id === step.id)?.at);
      const put = Boolean(typed[0] && typed[1] && typed[0].some((text, i) => text !== typed[1]![i]));
      const wrote = [part, old.part].map((of) => of.steps.find((item) => item.id === step.id)?.sizes);
      const what = msg(`build.kind.${step.kind}`);
      const down = was && was !== old.steps[0] && step.op === "cut" && step.kind !== "part" && thicker && room && now ? copies.filter(([before]) => throughFloor(room, cutSpots(old.steps[0], before))) : [];
      if (was && room && now && down.length) {
        if (down.some(([, after]) => !throughFloor(now, cutSpots(next.steps[0], after)))) { out.push(msg("build.fix.notThrough", { part: named, what })); continue; }
        const longer = reachOf(cutSpots(next.steps[0], down[0][1]))[1][2] - reachOf(cutSpots(old.steps[0], down[0][0]))[1][2];
        if (put || kindDef(step.kind).sizes.some((size) => !size.type && Math.abs(was.v[size.key] - step.v[size.key]) > 1e-3)) {
          out.push(msg("build.fix.through", { part: named, what, by: { mm: longer } }));
          if (plainNow(wrote[1], wrote[0])) out.push(msg("build.fix.plainSum", { part: named, what }));
          continue;
        }
      }
      // A cut of a kind that is not followed: said plainly, not guessed. What else was done to it is told below as for any step.
      if (was && (thicker || stouter) && cutInDoubt(old.steps[0], was, thicker > 0, stouter, partCutBox(a, old, old.steps[0], was))) out.push(msg("build.fix.cutInDoubt", { part: named, what }));
      // The same for a cut out through a wall that has grown outwards. One that is in a thicker floor now no longer opens into the room.
      const side = was && was !== old.steps[0] && step.op === "cut" && step.kind !== "part" && (stouter || thicker) ? copies.filter(([before]) => throughWall(old.steps[0], before)) : [];
      if (was && side.length) {
        const shut = side.filter(([, after]) => !throughWall(next.steps[0], after));
        if (shut.length) { out.push(msg(shut.every(([, after]) => inFloor(old.steps[0], next.steps[0], after)) ? "build.fix.inFloor" : "build.fix.notThroughWall", { part: named, what })); continue; }
        const longer = Math.max(...kindDef(step.kind).sizes.map((size) => (size.type ? 0 : step.v[size.key] - was.v[size.key])));
        if (longer > 1e-3) {
          out.push(msg("build.fix.throughWall", { part: named, what, by: { mm: longer } }));
          if (plainNow(wrote[1], wrote[0])) out.push(msg("build.fix.plainSum", { part: named, what }));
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
      const free = !old.part.seat && old.steps.length > 0;
      const onTop = free && taller.some((body) => body.id !== old.id && restsOn(body.room, boxSeenFrom(old, body.full)));
      // Not on the container itself and not in its room, but on something that went up as far: on its lid.
      const way = wayOf(old.id)!;
      const under = free && !onTop ? taller.filter((body) => !standsIn(body.room, boxSeenFrom(old, body.full))).flatMap((body) => a.parts.filter((other) => {
        const gone = wayOf(other.id);
        return other.id !== old.id && other.id !== body.id && other.steps.length > 0 && !other.placeError && gone && gone.every((n, i) => Math.abs(n - way[i]) < 1e-3)
          && liesOn(boxSeenFrom(old, body.full), boxSeenFrom(other, body.full));
      }))[0] : undefined;
      out.push(under ? msg("build.fix.onPart", { part: named, by: { mm: far }, on: msg("build.plainText", { text: under.part.name }) })
        : msg(onTop ? "build.fix.onTop" : moved, { part: named, by: { mm: far } }));
    }
    // It lay on the top edge and was as wide as the container, which is wider now, and it is not.
    if (old.steps.length > 0 && !old.placeError && !next.placeError) {
      for (const body of wider) {
        if (body.id === old.id) continue;
        const [box, grew] = [boxSeenFrom(old, body.full), grownOut(body.room, body.now)];
        if (!restsOn(body.room, box)) continue;
        const seen = boxSeenFrom(next, body.fullNow);
        const short = [0, 1].filter((i) => grew[i] > 1e-6 && coversAll(body.room, box, i) && !coversAll(body.now, seen, i));
        if (short.length) out.push(msg("build.fix.lidShort", { part: named, on: msg("build.plainText", { text: body.name }), by: { mm: Math.max(...short.map((i) => grew[i])) } }));
      }
    }
  }
  return out;
}

/** A cut that no longer goes out through the wall only because the floor is thicker: with the floor as it was, it still would. */
const inFloor = (before: ResolvedStep, first: ResolvedStep, cut: ResolvedStep): boolean => first.kind !== "tank" && first.v.floor > before.v.floor + 1e-6 && throughWall({ ...first, v: { ...first.v, floor: before.v.floor } }, cut);

/** A size that was written as a name or a sum and is a plain number now. */
const plainNow = (before: Record<string, string> | undefined, after: Record<string, string> | undefined): boolean => Boolean(before && after
  && Object.keys(after).some((key) => before[key] !== undefined && before[key] !== after[key] && readNumber(before[key]).value === undefined && readNumber(after[key]).value !== undefined));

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
      // The finished shape says which way up prints without the trouble. What the sizes say of that way up is tried here.
      const turned = test === "make" && finding.turn && finding.part ? withPart(design, finding.part, { up: finding.turn }) : null;
      if (turned && finding.turn && failures(runTest(turned, "make")) <= failures(report)) {
        const part = design.parts.find((item) => item.id === finding.part);
        offer(`up-${finding.turn}:${finding.part}`, msg("build.fix.label.up"), turned, [msg("build.fix.up", { part: msg("build.plainText", { text: part?.name ?? "" }), axis: msg(`build.axis.${finding.turn}`) })]);
      }
      if (!finding.lever || finding.level === "ok") continue;
      const { step, key, mm } = finding.lever;
      const next = (finding.lever.also ?? []).reduce((changed, more) => setSize(changed, step, more.key, more.mm), setSize(design, step, key, mm));
      if (!resolveDesign(next).parts.every((part) => part.part.hidden || isSound(part))) continue;
      const done = test === "make"
        ? !testStill(next, finding.id, finding.part) && failures(runTest(next, "make")) <= failures(report)
        : fitSettled(next, finding.part, finding.id, step);
      if (done) offer(`${finding.id}:${step}`, msg("build.fix.label.size"), next);
    }
    // A lid that is right one way and wrong the other needs more than one size: all of them from what it sits on.
    if (test === "fit") for (const { id, part } of report.findings) {
      if (!part || !["uncovered", "tooWide", "wobbly"].includes(id) || out.some((fix) => fix.id.startsWith(`${id}:`))) continue;
      const next = sizeToFit(design, part);
      if (resolveDesign(next).parts.every((item) => item.part.hidden || isSound(item)) && fitSettled(next, part, id)) offer(`${id}:${part}`, msg("build.fix.label.size"), next);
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
    const named = msg("build.plainText", { text: part.name });
    // Which way it is printed, or its grain runs, changes no size at all. Where that alone is not enough, it may still take less material
    // than making the part as it lies stout enough: then the turn and the smaller change are offered together.
    const turns: { id: string; label: Msg; next: Design; says: Msg }[] = [
      ...(part.making === "printed" ? AXES.filter((up) => up !== part.up).map((up) => ({ id: `up-${up}`, label: msg("build.fix.label.up"), next: withPart(design, part.id, { up }), says: msg("build.fix.up", { part: named, axis: msg(`build.axis.${up}`) }) })) : []),
      ...(test === "load" && MATERIALS[part.material as MaterialId]?.family === "wood" ? AXES.filter((grain) => grain !== part.grain).map((grain) => ({ id: `grain-${grain}`, label: msg("build.fix.label.grain"), next: withPart(design, part.id, { grain }), says: msg("build.fix.grain", { part: named, axis: msg(`build.axis.${grain}`) }) })) : []),
    ];
    let alone = false;
    for (const turn of turns) {
      const good = makes(turn.next);
      if (good) { offer(turn.id, turn.label, good, [turn.says]); alone = true; }
    }
    if (test === "load" && !alone) {
      const bulk = (of: Design | null): number => { const first = of && resolveDesign(of).byId.get(part.id)?.steps[0]; return first ? Object.values(first.v).reduce((all, v) => (v > 0 ? all * v : all), 1) : Infinity; };
      const both = turns.flatMap((turn) => {
        const first = runTest(turn.next, test);
        const stout = first.verdict === "fail" ? strengthen(turn.next, test, first) : null;
        return stout && makes(stout) ? [{ ...turn, stout, bulk: bulk(stout) }] : [];
      }).sort((a, b) => a.bulk - b.bulk)[0];
      if (both && both.bulk < bulk(strong) * 0.999) offer(`${both.id}-stronger`, both.label, both.stout, [both.says, ...describe(both.next, both.stout)]);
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

function fitSettled(design: Design, partId: string | undefined, id: string, step?: string): boolean {
  const resolved = resolveDesign(design);
  const closure = resolved.byId.get(partId ?? "");
  const on = closure?.part.seat && resolved.byId.get(closure.part.seat.on);
  const found = on && closure ? closureGap(on, closure) : null;
  // A pin in a hole of another part: after the change, every pin in that hole has the room its way of making asks for, and is not loose.
  if (!found && (id === "tight" || id === "tooBig")) {
    const pins = pinFits(resolved).filter((pin) => pin.step === step);
    return pins.length > 0 && pins.every((pin) => pin.side >= -SAME_MM && pin.room >= pin.least - SAME_MM && pin.room <= 0.5);
  }
  if (found && (found.open > SAME_MM || (id !== "tooLong" && found.widest > 0.5))) return false;
  if (found && id === "tight") return found.gap >= found.least - SAME_MM && found.gap <= 0.5;
  return Boolean(found && (id === "tooLong" ? !found.tooLong : found.gap >= 0 && found.gap <= 0.5));
}
