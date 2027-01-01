import type { Contact } from "./protocol";
import { flatsFor } from "./detail";
import { stockOf } from "./mixes";
import { SITS_ON } from "./parts";
import { applyPose, isSound, SAME_MM, type Resolved, type ResolvedPart } from "./resolve";
import { msg, type Design, type Finding, type Part, type TestReport, type Vec } from "./types";

/** Overlaps smaller than this are only the flats of round shapes touching. */
const REAL_OVERLAP_MM3 = 0.05;
/** A gap that lets most printed or cut parts slide together. An app estimate. */
const LOOSE_MM = 1;

/**
 * The least room on each side that lets one part go into another, by the way they are made. Rules of thumb, and said as such on the page:
 * - printed, 0.1 mm: the app's own rule for printed closures (0.2 mm across), which is what printer makers give for a close fit;
 * - cut, 0.01 mm: the least a sliding fit leaves. H7/g6 of ISO 286 has 0.004 to 0.007 mm across at its tightest for sizes of 3 to 30 mm,
 *   and 0.01 to 0.02 mm a side as a rule. Two cut parts of the same size on paper are no fit at all: they may or may not go together;
 * - moulded, 0.05 mm: the general tolerance of small moulded plastic sizes (ISO 20457, formerly DIN 16742).
 * Of two parts, the rougher way of making counts.
 */
export const CLEARANCE: Record<Part["making"], number> = { printed: 0.1, cut: 0.01, moulded: 0.05 };
const roughest = (a: Part, b: Part): Part["making"] => (CLEARANCE[a.making] >= CLEARANCE[b.making] ? a.making : b.making);
/**
 * A pin wider than its hole by no more than this share of the hole, or by this many mm, is a press fit: it stretches the hole by 1 to 2 %,
 * which is what design guides for pressed plastic and metal pins allow at most (Shigley, press and shrink fits, section 3-16, for the
 * stress). The app does not work that stress out. Any more, and the pin does not go in.
 */
const PRESS_SHARE = 0.02;
const PRESS_MM = 0.1;
/**
 * Metal in metal takes far less: past about 0.25 % of the width the wall of the hole stays bent (aluminium 6061 yields at 0.4 % stretch,
 * mild steel at 0.13 %), and the tightest usual fits of ISO 286, H7/s6 and H7/u6, ask for 0.05 to 0.25 % from 20 mm up. Below 12 mm they
 * ask for up to about 0.03 mm (B11-10).
 */
const METAL_PRESS_SHARE = 0.0025;
const METAL_PRESS_MM = 0.03;

/** A round shape standing out of a part, or a round hole in one, along its middle line, in the mm of the whole design. */
interface Round { from: Vec; to: Vec; r: number; step: string; /** The size that makes it, and what that is larger by than the hole: the wall of a tube on both sides. */ key?: string; more?: number }
const AXIS = { x: 0, y: 1, z: 2 } as const;

/** The round pins and round holes of a part, read from its steps. */
function roundsOf(part: ResolvedPart): { pegs: Round[]; bores: Round[] } {
  const [pegs, bores]: [Round[], Round[]] = [[], []];
  for (const step of part.steps) {
    const at = (p: Vec): Vec => applyPose(part.pose, applyPose(step.pose, p));
    const put = (list: Round[], from: Vec, to: Vec, across: number, key?: string, more = 0) => { if (across > 0) list.push({ from: at(from), to: at(to), r: across / 2, step: step.id, ...(key ? { key, more } : {}) }); };
    const v = step.v;
    if (step.op === "cut") {
      if (step.kind === "hole") {
        const half: Vec = [0, 0, 0];
        half[AXIS[step.options.along as "x" | "y" | "z"]] = v.depth / 2;
        put(bores, half.map((n) => -n) as Vec, half, v.across, "across");
      }
      continue;
    }
    if (step.kind === "cone" && Math.abs(v.across - v.top) < SAME_MM) put(pegs, [0, 0, 0], [0, 0, v.height], v.across);
    else if (step.kind === "bar" && step.options.shape === "round" && Math.abs(v.width - v.height) < SAME_MM) put(pegs, [-v.length / 2, 0, v.height / 2], [v.length / 2, 0, v.height / 2], v.width);
    else if (step.kind === "tube") { put(pegs, [0, 0, 0], [0, 0, v.length], v.outside); put(bores, [0, 0, v.floor], [0, 0, v.length], v.outside - 2 * v.wall, "outside", 2 * v.wall); }
    else if (step.kind === "ring") { put(pegs, [0, 0, 0], [0, 0, v.height], v.outside); put(bores, [0, 0, 0], [0, 0, v.height], v.inside, "inside"); }
    else if (step.kind === "gear" && v.bore > 0) put(bores, [0, 0, 0], [0, 0, v.thick], v.bore, "bore");
  }
  return { pegs, bores };
}

/**
 * How much of a pin's cross-section can poke through the flats of its hole at most, in mm²: the area between a round and the shape with that
 * many flats drawn in it. A pin that is narrower than the flats lie, or off the middle line, cannot do so, and has none.
 */
function flatsPoke(pin: number, bore: number, offset: number): number {
  const flats = Math.min(flatsFor(2 * pin), flatsFor(2 * bore));
  if (offset >= SAME_MM || pin <= bore * Math.cos(Math.PI / flats)) return 0;
  return bore * bore * (Math.PI - (flats / 2) * Math.sin((2 * Math.PI) / flats));
}

/** A round pin of one part in a round hole of another, or a box-shaped peg in a box-shaped pocket. */
export interface PinFit {
  /** The part with the pin, and the part with the hole. */
  pin: string; hole: string;
  /** The room on each side where there is least, as the two are drawn, in mm. Negative when the pin cuts into the wall of the hole. */
  side: number;
  /** The room on each side with the pin in the middle of its hole, in mm: half of what the hole is wider by. Negative when the pin is wider. */
  room: number;
  /** How much wider than the hole the pin is, in mm. Negative when it is narrower. */
  wider: number;
  /** How wide the hole is, in mm. */
  across: number;
  /** Whether the two share a middle line. */
  centred: boolean;
  /** How much of the two would take up the same space, in mm³, when the pin is wider. */
  shared: number;
  /**
   * Round shapes are drawn with flats. A pin as wide as its hole but turned a little in it, or drawn with other flats, pokes its corners
   * through the flats of the hole: this much at most, in mm³ (the ring between the round and its flats). It is no shared space (B11-7).
   */
  flats: number;
  /** The least room on each side for the way these two are made. */
  least: number;
  making: Part["making"];
  /** The step that makes the hole. */
  step: string;
  /** The hole's step, its size to change, and the size that leaves the least room. `also`: a second size of a pocket that is as tight. */
  lever?: { step: string; key: string; mm: number; also?: { key: string; mm: number }[] };
}

/** A box-shaped piece of a part, or a box-shaped pocket in one: its middle, its half sizes and the ways its sides lie, in the mm of the whole design. */
interface Block { at: Vec; half: Vec; ways: [Vec, Vec, Vec]; step: string; keys?: [string, string, string]; /** What that size is larger by than the pocket: the walls of a box. */ more?: number; walls: [boolean, boolean, boolean] }
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const inner = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * The box-shaped pieces of a part, and the box-shaped pockets in it, read from its steps: bars, plates and boxes, and what is cut out
 * with a bar or a plate. A pocket has a wall on one of its sides only where a box-shaped piece of the part stands behind it: a cut that
 * runs out of the part is open there, and nothing is held against air.
 */
function blocksOf(part: ResolvedPart): { pegs: Block[]; pockets: Block[] } {
  const [pegs, cuts, pockets]: [Block[], Block[], Block[]] = [[], [], []];
  for (const step of part.steps) {
    const at = (p: Vec): Vec => applyPose(part.pose, applyPose(step.pose, p));
    const origin = at([0, 0, 0]);
    const ways = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((way) => minus(at(way as Vec), origin)) as [Vec, Vec, Vec];
    const block = (middle: Vec, half: Vec, keys?: [string, string, string]): Block => ({ at: at(middle), half, ways, step: step.id, ...(keys ? { keys } : {}), walls: [false, false, false] });
    const v = step.v;
    const flat = step.kind === "bar" ? (step.options.shape === "round" ? null : { high: v.height, key: "height" }) : step.kind === "plate" ? { high: v.thick, key: "thick" } : null;
    if (flat && v.length > 0 && v.width > 0 && flat.high > 0) (step.op === "cut" ? cuts : pegs).push(block([0, 0, flat.high / 2], [v.length / 2, v.width / 2, flat.high / 2], ["length", "width", flat.key]));
    else if (step.kind === "box" && step.op !== "cut") {
      pegs.push(block([0, 0, v.height / 2], [v.length / 2, v.width / 2, v.height / 2]));
      // The inside of a box is a pocket with a wall on all four sides, open at the top.
      if (v.length > 2 * v.wall && v.width > 2 * v.wall && v.height > v.floor) pockets.push({ ...block([0, 0, (v.height + v.floor) / 2], [v.length / 2 - v.wall, v.width / 2 - v.wall, (v.height - v.floor) / 2], ["length", "width", "height"]), more: 2 * v.wall, walls: [true, true, false] });
    }
  }
  const within = (q: Vec, solid: Block) => solid.ways.every((way, i) => Math.abs(inner(minus(q, solid.at), way)) <= solid.half[i] + 1e-6);
  for (const cut of cuts) {
    const backed = (i: number, sign: number) => {
      const q = cut.at.map((n, axis) => n + sign * (cut.half[i] + 0.3) * cut.ways[i][axis]) as Vec;
      return pegs.some((solid) => within(q, solid));
    };
    pockets.push({ ...cut, walls: [0, 1, 2].map((i) => backed(i, 1) && backed(i, -1)) as Block["walls"] });
  }
  return { pegs, pockets };
}

/**
 * Every round pin of one visible part that stands in a round hole of another, and every box-shaped peg that stands between the walls of
 * a box-shaped pocket of another, read from the steps alone.
 */
export function pinFits(resolved: Resolved): PinFit[] {
  const shown = resolved.parts.filter((part) => !part.part.hidden && isSound(part));
  const rounds = new Map(shown.map((part) => [part.id, roundsOf(part)]));
  const out: PinFit[] = [];
  const [sub, dot] = [(a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]];
  for (const pinPart of shown) {
    for (const holePart of shown) {
      // A closure in its own body is measured by its own sizes.
      if (pinPart === holePart || pinPart.part.seat?.on === holePart.id || holePart.part.seat?.on === pinPart.id) continue;
      for (const peg of rounds.get(pinPart.id)!.pegs) {
        for (const bore of rounds.get(holePart.id)!.bores) {
          const line = sub(bore.to, bore.from);
          const long = Math.hypot(...line);
          const along = sub(peg.to, peg.from);
          if (long < SAME_MM || Math.abs(dot(line, along)) < 0.9999 * long * Math.hypot(...along)) continue;
          const way = line.map((n) => n / long) as Vec;
          const [start, end] = [dot(sub(peg.from, bore.from), way), dot(sub(peg.to, bore.from), way)];
          const inside = Math.min(long, Math.max(start, end)) - Math.max(0, Math.min(start, end));
          // The pin has to reach into the hole, and not only lie against its mouth.
          if (inside < Math.min(0.5, long / 2)) continue;
          const off = sub(sub(peg.from, bore.from), way.map((n) => n * start) as Vec);
          const offset = Math.hypot(...off);
          const making = roughest(pinPart.part, holePart.part);
          const least = CLEARANCE[making];
          const side = bore.r - peg.r - offset;
          // Further than this from the wall of the hole, the pin is simply loose in it or stands in another place.
          if (side > 1) continue;
          const mm = Math.ceil((2 * (peg.r + least) + (bore.more ?? 0) - 1e-9) * 100) / 100;
          out.push({
            pin: pinPart.id, hole: holePart.id, step: bore.step, side, room: bore.r - peg.r, wider: 2 * (peg.r - bore.r), across: 2 * bore.r, centred: offset < SAME_MM, least, making,
            shared: peg.r > bore.r ? Math.PI * (peg.r * peg.r - bore.r * bore.r) * inside : 0,
            flats: flatsPoke(peg.r, bore.r, offset) * inside,
            ...(bore.key ? { lever: { step: bore.step, key: bore.key, mm } } : {}),
          });
        }
      }
    }
  }
  const blocks = new Map(shown.map((part) => [part.id, blocksOf(part)]));
  for (const pegPart of shown) {
    for (const holePart of shown) {
      if (pegPart === holePart || pegPart.part.seat?.on === holePart.id || holePart.part.seat?.on === pegPart.id) continue;
      for (const peg of blocks.get(pegPart.id)!.pegs) {
        for (const pocket of blocks.get(holePart.id)!.pockets) {
          // The sides of the peg have to lie along those of the pocket.
          const order = pocket.ways.map((way) => peg.ways.findIndex((own) => Math.abs(dot(way, own)) > 0.9999));
          if (order.includes(-1) || new Set(order).size < 3) continue;
          const middle = pocket.ways.map((way) => dot(sub(peg.at, pocket.at), way));
          const half = order.map((j) => peg.half[j]);
          const low = middle.map((c, i) => c - half[i] + pocket.half[i]);
          const high = middle.map((c, i) => pocket.half[i] - c - half[i]);
          const inside = middle.map((c, i) => Math.min(c + half[i], pocket.half[i]) - Math.max(c - half[i], -pocket.half[i]));
          // The peg has to reach into the pocket, and not only lie against its mouth.
          if (inside.some((n, i) => n < Math.min(0.5, pocket.half[i]))) continue;
          // Held between two walls: near both of them, or wider than the pocket by no more than half. A peg held on all six sides is
          // shut in a closed room, and nothing goes into that.
          const held = [0, 1, 2].filter((i) => pocket.walls[i] && low[i] <= 1 && high[i] <= 1 && half[i] - pocket.half[i] <= 0.5 * pocket.half[i]);
          if (!held.length || held.length > 2) continue;
          const roomOf = (i: number) => pocket.half[i] - half[i];
          const worst = held.reduce((a, b) => (roomOf(b) < roomOf(a) ? b : a));
          const making = roughest(pegPart.part, holePart.part);
          const least = CLEARANCE[making];
          // What the two would share: the peg as wide as it is between the walls, less the part of it that is in the pocket.
          const shared = [0, 1, 2].reduce((volume, i) => volume * (held.includes(i) ? 2 * half[i] : inside[i]), 1) - inside.reduce((volume, n) => volume * n, 1);
          const sizes = pocket.keys ? held.filter((i) => roomOf(i) < least - SAME_MM).map((i) => ({ key: pocket.keys![i], mm: Math.ceil((2 * (half[i] + least) + (pocket.more ?? 0) - 1e-9) * 100) / 100 })) : [];
          out.push({
            pin: pegPart.id, hole: holePart.id, step: pocket.step, side: Math.min(...held.map((i) => Math.min(low[i], high[i]))), room: roomOf(worst), wider: -2 * roomOf(worst), across: 2 * pocket.half[worst],
            centred: held.every((i) => Math.abs(middle[i]) < SAME_MM), least, making, shared: Math.max(0, shared), flats: 0,
            ...(sizes.length ? { lever: { step: pocket.step, ...sizes[0], ...(sizes.length > 1 ? { also: sizes.slice(1) } : {}) } } : {}),
          });
        }
      }
    }
  }
  return out;
}

const sittingOn = (resolved: Resolved, part: ResolvedPart): ResolvedPart | undefined => (part.part.seat ? resolved.byId.get(part.part.seat.on) : undefined);
const seated = (resolved: Resolved, a: string, b: string): ResolvedPart | undefined =>
  [resolved.byId.get(a), resolved.byId.get(b)].find((part, i) => part && sittingOn(resolved, part)?.id === (i ? a : b));

/** The gap round a closure, all the way round, in mm. Negative when it is too big to go in. */
export function closureGap(on: ResolvedPart, closure: ResolvedPart): {
  gap: number; key: "fits" | "inset"; best: number; tooLong: boolean; depth: number;
  /** The least gap on each side for the way the two are made, the way of making that sets it, and the size that leaves just that. */
  least: number; making: Part["making"]; snug: number;
  /** Whether the closure goes inside its body at all: a lid with no lip only lies on it. */
  inside: boolean;
  /** The gap on the sides where it is widest: the lid of a shorter box fits across and not along (U1). */
  widest: number;
  /** How much of the opening stays open on a side, in mm. Zero or less when the lid covers it. */
  open: number;
} | null {
  const base = on.steps[0];
  const step = closure.steps[0];
  if (!base || !step || SITS_ON[step.kind] !== base.kind) return null;
  const making = roughest(closure.part, on.part);
  const least = CLEARANCE[making];
  // The gap a fix for a closure that is too big or too loose aims at, as before round 10.
  const slack = closure.part.making === "printed" || on.part.making === "printed" ? 0.1 : 0.05;
  if (base.kind === "tube") {
    const bore = base.v.outside - 2 * base.v.wall;
    const depth = base.v.length - base.v.floor;
    return { gap: (bore - step.v.fits) / 2, key: "fits", best: bore - 2 * slack, tooLong: step.v.plug > depth + SAME_MM, depth, least, making, snug: bore - 2 * least, inside: true, widest: (bore - step.v.fits) / 2, open: 0 };
  }
  // A lid drops inside the walls: the lip is set in from the lid's own edge.
  const gaps = (["length", "width"] as const).map((side) => (base.v[side] - 2 * base.v.wall - (step.v[side] - 2 * step.v.inset)) / 2);
  const gap = Math.min(...gaps);
  const depth = base.v.height - base.v.floor;
  return {
    gap: step.v.lip > 0 ? gap : 0, key: "inset", best: step.v.inset + (2 * slack - gap), tooLong: step.v.lip > depth + SAME_MM, depth,
    least, making, snug: Math.ceil((step.v.inset + (least - gap) - 1e-9) * 100) / 100, inside: step.v.lip > 0,
    widest: step.v.lip > 0 ? Math.max(...gaps) : 0, open: Math.max(...(["length", "width"] as const).map((side) => (base.v[side] - 2 * base.v.wall - step.v[side]) / 2)),
  };
}

export function testFit(design: Design, resolved: Resolved, contacts: Contact[] | null): TestReport {
  const shown = resolved.parts.filter((part) => !part.part.hidden);
  const nothing = (key: string): TestReport => ({ verdict: "unknown", blame: "limit", headline: msg(key), findings: [{ id: key, level: "unknown", text: msg(key) }], notes: [], numbers: [] });
  if (shown.length < 2) return nothing("build.fit.onePart");
  const broken = shown.find((part) => !isSound(part));
  if (broken) {
    const text = msg("build.fit.broken", { part: msg("build.plainText", { text: broken.part.name }) });
    return { verdict: "fail", blame: "design", headline: text, findings: [{ id: "broken", level: "fail", text, part: broken.id }], notes: [], numbers: [] };
  }
  if (!contacts) return nothing("build.fit.waiting");

  const name = (part: ResolvedPart) => msg("build.plainText", { text: part.part.name });
  const findings: Finding[] = [];
  /** The ways of making whose usual room to spare something was judged by. */
  const judged = new Set<Part["making"]>();
  const pins = pinFits(resolved);
  let unread = false;
  for (const closure of shown) {
    const on = sittingOn(resolved, closure);
    const found = on && !on.part.hidden ? closureGap(on, closure) : null;
    if (!on || !found) continue;
    const vars = { a: name(closure), b: name(on), gap: { mm: Math.abs(found.gap) } };
    const step = closure.steps[0].id;
    const lever = { step, key: found.key, mm: Math.round(found.best * 100) / 100 };
    const joined = design.joins.find((join) => (join.a === on.id && join.b === closure.id) || (join.b === on.id && join.a === closure.id))?.kind;
    // A lid smaller than the opening one way is no lid, however well it fits the other way.
    if (found.open > SAME_MM) findings.push({ id: "uncovered", level: "fail", text: msg("build.fit.uncovered", { ...vars, gap: { mm: found.open } }), part: closure.id });
    else if (found.gap < -0.005) findings.push({ id: "tooWide", level: "fail", text: msg("build.fit.tooWide", vars), part: closure.id, lever });
    // The same size as the room it goes into, or nearly: parts do not come out exact, so it may not go in (B10-4).
    else if (found.inside && found.gap < found.least - SAME_MM) {
      findings.push({ id: "tight", level: "warn", text: msg(`build.fit.tight.${found.making}`, { ...vars, least: { mm: found.least } }), part: closure.id, lever: { step, key: found.key, mm: found.snug } });
      judged.add(found.making);
    }
    else if (found.widest > LOOSE_MM) findings.push({ id: "wobbly", level: "warn", text: msg("build.fit.wobbly", { ...vars, gap: { mm: found.widest } }), part: closure.id, lever });
    else if (joined === "push-fit" && found.widest > 0.15) findings.push({ id: "slack", level: "warn", text: msg("build.fit.slack", { ...vars, gap: { mm: found.widest } }), part: closure.id });
    else findings.push({ id: "good", level: "ok", text: msg("build.fit.good", vars), part: closure.id });
    if (found.tooLong) {
      const key = closure.steps[0].kind === "lid" ? "lip" : "plug";
      findings.push({ id: "tooLong", level: "fail", text: msg("build.fit.tooLong", { ...vars, size: { mm: found.depth } }), part: closure.id, lever: { step, key, mm: Math.floor(found.depth * 5) / 10 } });
    }
  }
  for (const { a, b, overlap, gap } of contacts) {
    const [first, second] = [resolved.byId.get(a), resolved.byId.get(b)];
    if (!first || !second || first.part.hidden || second.part.hidden) continue;
    const closure = seated(resolved, a, b);
    if (closure) {
      // A closure that is too big or too long was named above. Any other shared space comes from a shape that was added.
      const found = closureGap(sittingOn(resolved, closure)!, closure);
      if ((found && (found.gap < -0.005 || found.tooLong)) || overlap <= REAL_OVERLAP_MM3) continue;
    }
    const vars = { a: name(first), b: name(second) };
    const onePiece = design.joins.some((join) => join.kind === "one-piece" && [join.a, join.b].includes(a) && [join.a, join.b].includes(b));
    // A round pin in a round hole, and a square peg in a square pocket, are judged by the room they have, by the way the two are made (B10-4).
    const between = onePiece ? [] : pins.filter((pin) => (pin.pin === a && pin.hole === b) || (pin.pin === b && pin.hole === a));
    let told = false;
    let shared = 0;
    const real = REAL_OVERLAP_MM3 + Math.max(0, ...between.map((pin) => pin.flats));
    for (const pin of between) {
      const said = { a: name(resolved.byId.get(pin.pin)!), b: name(resolved.byId.get(pin.hole)!) };
      const lever = pin.lever ? { lever: pin.lever } : {};
      // Wider than its hole, and the two really share space there
      // (a pin up to half as wide again as its hole: a wide sleeve round a part with a small bore in it is no pin in that bore).
      if (pin.side < -SAME_MM && pin.centred && overlap > REAL_OVERLAP_MM3 && pin.wider <= 0.5 * pin.across) {
        // Wider than its hole. A little is a press fit, which the app does not test; more does not go in.
        const metal = [pin.pin, pin.hole].every((id) => stockOf(design, resolved.byId.get(id)!.part)?.family === "metal");
        const press = pin.wider <= (metal ? Math.max(METAL_PRESS_MM, METAL_PRESS_SHARE * pin.across) : Math.max(PRESS_MM, PRESS_SHARE * pin.across)) + SAME_MM;
        // Too wide for metal, though a pin of plastic this much wider would still be pressed in.
        const hard = metal && pin.wider <= Math.max(PRESS_MM, PRESS_SHARE * pin.across) + SAME_MM;
        shared += pin.shared;
        if (press) findings.push({ id: "press", level: "unknown", text: msg("build.fit.press", { ...said, gap: { mm: pin.wider } }), part: pin.pin });
        else findings.push({ id: "tooBig", level: "fail", text: msg(hard ? "build.fit.tooBigMetal" : "build.fit.tooBig", { ...said, gap: { mm: pin.wider } }), part: pin.pin, ...lever });
        told = true;
      } else if (pin.side >= -SAME_MM && pin.room < pin.least - SAME_MM && overlap <= real && gap !== null && gap <= pin.side + 0.02) {
        // The room is what the hole is wider by, a half on each side: a pin drawn against one wall of a wide hole has room enough.
        findings.push({ id: "tight", level: "warn", text: msg(`build.fit.tight.${pin.making}`, { ...said, gap: { mm: Math.max(0, pin.room) }, least: { mm: pin.least } }), part: pin.pin, ...lever });
        judged.add(pin.making);
        told = true;
      }
    }
    // What the two share is the pin in its hole and nothing else: that was said, in mm, and is no call to move or cut anything.
    if (told && overlap <= 1.3 * shared + real) continue;
    if (overlap > real && !onePiece) findings.push({ id: "overlap", level: "fail", text: msg("build.fit.overlap", { ...vars, volume: overlap }), part: b });
    else if (onePiece && overlap <= real && (gap === null || gap >= 0.005)) findings.push({ id: "notOne", level: "fail", text: msg("build.fit.notOne", vars), part: b });
    else if (overlap <= real && gap === null) findings.push({ id: "apart", level: "ok", text: msg("build.fit.apart", vars), part: b });
    else if (overlap <= real) {
      findings.push({ id: "gap", level: "ok", text: msg(gap! < 0.005 ? "build.fit.touch" : "build.fit.gap", { ...vars, gap: { mm: gap! } }), part: b });
      // Two parts that touch, with no pin, peg or closure read between them: whether one goes into the other was not judged, and that is said.
      if (gap! < 0.005 && !between.length && !closure) unread = true;
    }
  }
  const order = { fail: 0, unknown: 1, warn: 2, ok: 3 };
  findings.sort((x, y) => order[x.level] - order[y.level]);
  const bad = findings.find((finding) => finding.level === "fail");
  // A press fit is not tested: with nothing else wrong, the answer is that the app cannot say.
  const open = bad ? undefined : findings.find((finding) => finding.level === "unknown");
  const notes = [...judged].map((making) => msg(`build.fit.note.${making}`, { least: { mm: CLEARANCE[making] } }));
  if (findings.some((finding) => finding.id === "press")) notes.push(msg("build.fit.note.press"));
  if (unread) notes.push(msg("build.fit.note.shapes"));
  return {
    verdict: bad ? "fail" : open ? "unknown" : "pass", ...(bad ? { blame: "design" as const } : open ? { blame: "limit" as const } : {}),
    headline: bad?.text ?? open?.text ?? msg(findings.some((finding) => finding.level === "warn") ? "build.fit.passCare" : "build.fit.pass"),
    findings, notes, numbers: [],
  };
}
