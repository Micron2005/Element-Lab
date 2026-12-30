import { type BoughtDesign, itemOf } from "./bought";
import { ENGINE } from "./doc";
import { enginePieces, enginePose, motorPieces, type P, PHASES, type Piece, type Pose, Shape, spun, STILL, turned } from "./mesh";
import { problemOf } from "./motor";
import { problemOfPull, type PullDesign, pullShape, problemOfSwing, type SwingDesign, swingWide } from "./pull";
import { outsideOf, problemOfRound, type RoundDesign, roundFacts, windowOf } from "./round";
import type { StepDesign } from "./step";
import type { Design } from "./types";

/** What a design looks like, and where its moving pieces are at each moment. `angle` runs from 0 to 4π and starts again. */
export interface Look { pieces: Piece[]; pose: (piece: Piece, angle: number) => Pose; /** Where to cut it open at first, 0 is not at all. */ cut: number; /** Whether it can be pulled apart. */ apart: boolean }
const COLOUR = { steel: "#7f8d92", iron: "#5c676c", shaft: "#c4cdd0", north: "#cf5b5b", south: "#5b7fd0", copper: "#d08a45", case: "#8c989d", plastic: "#39474d", brass: "#c9ab5a", spring: "#b8c4c8", tube: "#2f3b40" };
/** What each colour above is made of, for how it shines. The rest is plain metal. */
const MADE: Record<string, string> = {
  [COLOUR.iron]: "iron", [COLOUR.shaft]: "shaft", [COLOUR.north]: "magnet", [COLOUR.south]: "magnet", [COLOUR.copper]: "copper", [COLOUR.plastic]: "plastic", [COLOUR.brass]: "brass", [COLOUR.spring]: "spring", [COLOUR.tube]: "painted",
  "#aab7bc": "aluminium", "#d3dbde": "aluminium", "#bcc7cb": "aluminium", "#6d777b": "iron", "#1f5c43": "pcb", "#e4e0d2": "painted",
};
/** The surface of a piece, and whether its colour is only a coat that tells it from others. */
export const surfaceOf = (colour: string): { of: string; dyed: boolean } => {
  const of = PHASES.indexOf(colour) > 0 ? "copper" : MADE[colour] ?? "steel";
  return { of, dyed: ["magnet", "plastic", "painted", "pcb"].includes(of) || PHASES.indexOf(colour) > 0 };
};
const arc = (r: number, from: number, to: number): P[] => { const steps = Math.max(2, Math.ceil(Math.abs(to - from) / 0.12)); return Array.from({ length: steps + 1 }, (_, k) => { const by = from + ((to - from) * k) / steps; return [r * Math.cos(by), r * Math.sin(by)]; }); };
const slab = (x: P, y: P, by: number) => { const [out, inn] = [turned([[x[1], y[0]], [x[1], y[1]]], by), turned([[x[0], y[0]], [x[0], y[1]]], by)]; return [out, inn] as const; };
/** To and fro, resting nowhere: 0 at the start, 1 half-way round. */
const sway = (angle: number) => (1 - Math.cos(angle)) / 2;
const shifted = (z: number): Pose => ({ r: STILL.r, t: [0, 0, z] });

function roundPieces(d: RoundDesign, apart: number): Piece[] {
  const facts = roundFacts(d);
  const [out, brushed] = [outsideOf(d), d.drive === "brushed"];
  const way = out ? -1 : 1;
  const half = d.long / 2;
  const R = d.iron / 2;
  const { deep, ring } = facts;
  const base = R + way * deep;
  const away = apart * Math.max(d.long * 1.8, d.iron * 0.5);
  const pieces: Piece[] = [];
  const add = (id: string, part: string, shape: Shape, colour: string, moves: boolean) => pieces.push({ id, part, mesh: shape.done(), colour, moves: moves ? "spin" : undefined });
  // Iron with teeth. In a brushed motor it is the iron that turns.
  const iron = new Shape();
  if (out) iron.ring(base - d.yoke, base, -half, half, 96); else iron.ring(base, base + d.yoke, -half, half, 96);
  const pitch = (2 * Math.PI) / d.slots;
  const lip = windowOf(d).lip;
  const tipSpan = Math.min(pitch * 0.93, (1.7 * d.tooth) / R);
  const phases = brushed ? [new Shape()] : PHASES.map(() => new Shape());
  const wound = brushed || windowOf(d).span > 1;
  const over = wound ? Math.min(d.long * 0.35, deep) : 0;
  for (let k = 0; k < d.slots; k += 1) {
    const by = k * pitch;
    const [near, far] = out ? [base - d.yoke * 0.3, R - lip * 0.5] : [R + lip * 0.5, base + d.yoke * 0.3];
    iron.band(...slab([near, far], [-d.tooth / 2, d.tooth / 2], by), -half, half, false);
    const [low, high] = out ? [R - lip, R] : [R, R + lip];
    iron.band(arc(high, by - tipSpan / 2, by + tipSpan / 2), arc(low, by - tipSpan / 2, by + tipSpan / 2), -half, half, false);
    // Copper on both sides of the tooth and over its ends, as thick as there is room for and as the wire makes it.
    const theta = ((k * d.poles) / 2 / d.slots) * 360;
    const shape = phases[brushed ? 0 : [0, 2, 1][Math.round((theta % 180) / 60) % 3]];
    const share = Math.min(0.94, 0.35 + 0.6 * facts.fill);
    const room = (r: number) => Math.max(0.02 * d.tooth, (Math.PI * r) / d.slots - d.tooth / 2) * share;
    const [r0, r1] = out ? [base + 0.02 * deep, R - lip * 1.15] : [R + lip * 1.15, base - 0.02 * deep];
    if (r1 <= r0) continue;
    const end = wound ? 0 : room((r0 + r1) / 2);
    for (const side of [-1, 1]) {
      const edge = (side * d.tooth) / 2;
      const wide = (r: number) => edge + side * room(r);
      const [lineOut, lineIn]: [P[], P[]] = side > 0 ? [[[r1, edge], [r1, wide(r1)]], [[r0, edge], [r0, wide(r0)]]] : [[[r1, wide(r1)], [r1, edge]], [[r0, wide(r0)], [r0, edge]]];
      shape.band(turned(lineOut, by), turned(lineIn, by), -half - end, half + end, false);
      if (!wound) shape.band(...slab([r0, r1], [-d.tooth / 2, d.tooth / 2], by), side > 0 ? half : -half - end, side > 0 ? half + end : -half, false);
    }
    if (wound && k === 0) for (const side of [-1, 1]) phases[0].ring(r0, r1, side > 0 ? half : -half - over, side > 0 ? half + over : -half, 64);
  }
  add("iron", "iron", iron, COLOUR.iron, brushed);
  phases.forEach((shape, k) => add(`coils${k}`, "coils", shape, PHASES[k], brushed));
  // Magnets and the steel behind them.
  const poles = [new Shape(), new Shape()];
  const inner = out ? R + d.gap : R - d.gap - d.thick;
  const span = ((2 * Math.PI) / d.poles) * d.cover;
  for (let k = 0; k < d.poles; k += 1) { const by = (2 * Math.PI * k) / d.poles; poles[k % 2].band(arc(inner + d.thick, by - span / 2, by + span / 2), arc(inner, by - span / 2, by + span / 2), -half, half, false); }
  const slide = (shape: Shape) => { const mesh = shape.done(); for (let i = 2; i < mesh.points.length; i += 6) mesh.points[i] += away; return mesh; };
  poles.forEach((shape, k) => pieces.push({ id: `magnet${k}`, part: "magnets", mesh: slide(shape), colour: k ? COLOUR.south : COLOUR.north, moves: brushed ? undefined : "spin" }));
  const axle = Math.max(0.4, brushed ? d.hole / 2 : out ? Math.min(d.hole * 0.3, R * 0.16) : inner * 0.4);
  const more = d.long * 0.35 + 2;
  const steel = new Shape();
  if (out) {
    steel.ring(inner + d.thick, inner + d.thick + ring, -half, half, 96);
    // The bell that ties the ring to the shaft. A brushed motor has a case with a lid instead.
    steel.ring(brushed ? axle * 1.3 : axle, inner + d.thick + ring, half + over + d.long * 0.06, half + over + d.long * 0.06 + ring, 96);
    if (over) steel.ring(inner + d.thick, inner + d.thick + ring, half, half + over + d.long * 0.06, 96);
  } else steel.ring(axle, inner, -half, half, 64);
  pieces.push({ id: "ring", part: "magnets", mesh: slide(steel), colour: COLOUR.steel, moves: brushed ? undefined : "spin" });
  const shaft = new Shape().ring(axle * 0.02, axle, -half - more - over, half + more + over, 32);
  pieces.push({ id: "shaft", part: "power", mesh: brushed ? shaft.done() : slide(shaft), colour: COLOUR.shaft, moves: "spin" });
  if (brushed) {
    // Copper bars on the shaft, and the two brushes that press on them.
    const [r, low] = [Math.max(axle * 1.7, R * 0.4), -half - over - d.long * 0.3 - 1];
    const bars = new Shape();
    for (let k = 0; k < d.slots; k += 1) { const by = k * pitch; bars.band(arc(r, by, by + pitch * 0.88), arc(axle * 1.05, by, by + pitch * 0.88), low, -half - over - 0.3, false); }
    add("bars", "coils", bars, COLOUR.brass, true);
    const brushes = new Shape();
    for (const by of [Math.PI / d.poles, Math.PI / d.poles + (d.poles === 2 ? Math.PI : (2 * Math.PI) / d.poles)]) brushes.band(...slab([r, r + R * 0.35], [-r * 0.25, r * 0.25], by), low + d.long * 0.05, low + d.long * 0.25 + 0.5, false);
    add("brushes", "power", brushes, COLOUR.tube, false);
  }
  return pieces;
}

const square = (wide: number, corner: number, steps = 64): P[] => Array.from({ length: steps }, (_, k) => { const by = (2 * Math.PI * k) / steps; const [c, s] = [Math.cos(by), Math.sin(by)]; const r = Math.min(wide / 2 / Math.max(Math.abs(c), Math.abs(s)), (wide / 2) * Math.SQRT2 - corner); return [r * c, r * s]; });
const circle = (r: number, steps = 64): P[] => Array.from({ length: steps }, (_, k) => [r * Math.cos((2 * Math.PI * k) / steps), r * Math.sin((2 * Math.PI * k) / steps)]);
function stepPieces(d: Pick<StepDesign, "frame" | "long" | "steps">, apart: number): Piece[] {
  const { frame, long } = d;
  const away = apart * long * 0.9;
  const [cap, bore] = [long * 0.22, frame * 0.26];
  const [low, high] = [-long / 2 + cap, long / 2 - cap];
  const stack = new Shape().band(square(frame, frame * 0.12), circle(frame * 0.42), low, high, true);
  const coils = [new Shape(), new Shape()];
  for (let k = 0; k < 8; k += 1) {
    const by = (Math.PI * k) / 4;
    stack.band(...slab([bore + frame * 0.02, frame * 0.44], [-frame * 0.05, frame * 0.05], by), low, high, false);
    stack.band(arc(bore + frame * 0.035, by - 0.3, by + 0.3), arc(bore, by - 0.3, by + 0.3), low, high, false);
    for (const side of [-1, 1]) coils[k % 2].band(...slab([bore + frame * 0.05, frame * 0.4], side > 0 ? [frame * 0.05, frame * 0.085] : [-frame * 0.085, -frame * 0.05], by), low - cap * 0.35, high + cap * 0.35, false);
  }
  const [teeth, r] = [d.steps / 4, bore - frame * 0.006];
  const line = Array.from({ length: teeth * 4 }, (_, k): P => { const by = (2 * Math.PI * k) / (teeth * 4); const at = k % 4 < 2 ? r : r - frame * 0.012; return [at * Math.cos(by), at * Math.sin(by)]; });
  const rotor = (from: number, to: number) => new Shape().band(line, circle(frame * 0.07, line.length), from, to, true);
  const ends = (side: number) => { const [from, to] = side > 0 ? [high + away, high + cap + away] : [low - cap - away, low - away]; return new Shape().band(square(frame, frame * 0.12), circle(frame * 0.065), to - cap * 0.35 * (side > 0 ? 1 : 0) - (side > 0 ? 0 : cap), side > 0 ? to : to - cap * 0.65, true).band(square(frame, frame * 0.12), circle(frame * 0.43), from + (side > 0 ? 0 : cap * 0.35), to - (side > 0 ? cap * 0.35 : 0), true); };
  return [
    { id: "stack", part: "size", mesh: stack.done(), colour: COLOUR.iron }, { id: "coilsA", part: "power", mesh: coils[0].done(), colour: PHASES[0] }, { id: "coilsB", part: "power", mesh: coils[1].done(), colour: PHASES[1] },
    { id: "rotorA", part: "size", mesh: rotor(low, -long * 0.02).done(), colour: COLOUR.north, moves: "spin" }, { id: "rotorB", part: "size", mesh: rotor(long * 0.02, high).done(), colour: COLOUR.south, moves: "spin" },
    { id: "capA", part: "size", mesh: ends(1).done(), colour: "#aab7bc" }, { id: "capB", part: "size", mesh: ends(-1).done(), colour: "#aab7bc" },
    { id: "shaft", part: "size", mesh: new Shape().ring(0.02, frame * 0.06, -long / 2 - 1, long / 2 + frame * 0.5, 32).done(), colour: COLOUR.shaft, moves: "spin" },
  ];
}

/** Everything stands on z = 0, with the way it moves pointing up. */
function pullPieces(d: PullDesign): { pieces: Piece[]; far: number } {
  const s = pullShape(d);
  const [R, r] = [d.out / 2, d.core / 2];
  if (d.works === "voice") {
    const foot = Math.max(1, d.core / 5);
    const top = foot + d.thick + d.plate;
    const slot = r + d.gap;
    const yoke = new Shape().lathe([[0.01, 0], [R, 0], [R, top], [slot, top], [slot, top - d.plate], [Math.min(R * 0.86, slot * 1.12), top - d.plate], [Math.min(R * 0.86, slot * 1.12), foot], [0.01, foot]]);
    const middle = top - d.plate / 2;
    const coil = [r + d.gap * 0.2, r + d.gap * 0.8];
    const [low, high] = [middle - d.tall / 2, middle + d.tall / 2];
    const former = new Shape().ring(r + d.gap * 0.12, r + d.gap * 0.2, low, Math.max(top, high) + d.stroke + 2).ring(0.01, r + d.gap * 0.2, Math.max(top, high) + d.stroke + 2, Math.max(top, high) + d.stroke + 3);
    return { far: d.stroke, pieces: [
      { id: "yoke", part: "body", mesh: yoke.done(), colour: COLOUR.steel }, { id: "magnet", part: "body", mesh: new Shape().ring(0.01, r, foot, foot + d.thick).done(), colour: COLOUR.north },
      { id: "plate", part: "body", mesh: new Shape().ring(0.01, r, foot + d.thick, top).done(), colour: COLOUR.iron }, { id: "coil", part: "coil", mesh: new Shape().ring(coil[0], coil[1], low, high).done(), colour: COLOUR.copper, moves: "slide", at: -0.5 },
      { id: "former", part: "coil", mesh: former.done(), colour: COLOUR.spring, moves: "slide", at: -0.5 },
    ] };
  }
  const hold = d.works === "hold";
  const coil = { from: s.end + s.bobbin, to: d.long - (hold ? 0 : s.end) - s.bobbin };
  const bobbin = new Shape().ring(r + s.bobbin * 0.35, r + s.bobbin, coil.from, coil.to).ring(r + s.bobbin * 0.35, s.coilOut - s.bobbin * 0.1, coil.from - s.bobbin * 0.95, coil.from).ring(r + s.bobbin * 0.35, s.coilOut - s.bobbin * 0.1, coil.to, coil.to + s.bobbin * 0.95);
  const pieces: Piece[] = [{ id: "bobbin", part: "coil", mesh: bobbin.done(), colour: COLOUR.plastic }, { id: "coil", part: "coil", mesh: new Shape().ring(r + s.bobbin * 1.05, s.coilOut - s.bobbin * 0.2, coil.from + s.bobbin * 0.05, coil.to - s.bobbin * 0.05).done(), colour: COLOUR.copper }];
  if (hold) {
    pieces.unshift({ id: "pot", part: "body", mesh: new Shape().lathe([[0.01, 0], [R, 0], [R, d.long], [s.coilOut, d.long], [s.coilOut, s.end], [r, s.end], [r, d.long], [0.01, d.long]]).done(), colour: COLOUR.steel });
    const lift = Math.max(1, d.out * 0.12);
    pieces.push({ id: "steel", part: "body", mesh: new Shape().ring(0.01, R * 1.15, d.long + 0.05, d.long + 0.05 + s.end * 1.2).done(), colour: COLOUR.shaft, moves: "slide" });
    return { pieces, far: lift };
  }
  const inside = r + s.bobbin * 0.25;
  pieces.unshift({ id: "case", part: "body", mesh: new Shape().lathe([[0.01, 0], [R, 0], [R, d.long], [inside, d.long], [inside, d.long - s.end], [s.coilOut, d.long - s.end], [s.coilOut, s.end], [0.01, s.end]]).done(), colour: COLOUR.steel });
  // The fixed stop, with a seat for a cone. At rest the plunger waits a whole stroke above it.
  const seat = s.end + 0.12 * s.tall;
  const cone = d.face === "cone" ? Math.min(r * 1.6, d.long * 0.3) : 0;
  pieces.push({ id: "stop", part: "body", mesh: new Shape().lathe(cone ? [[0.01, s.end * 0.9], [r, s.end * 0.9], [r, seat + cone], [r * 0.12, seat], [0.01, seat]] : [[0.01, s.end * 0.9], [r, s.end * 0.9], [r, seat], [0.01, seat]]).done(), colour: COLOUR.iron });
  const top = d.long + d.stroke + Math.max(2, d.out * 0.12);
  const from = seat + 0.05;
  pieces.push({ id: "plunger", part: "body", mesh: new Shape().lathe(cone ? [[0.01, from], [r * 0.12, from], [r, from + cone], [r, top], [0.01, top]] : [[0.01, from], [r, from], [r, top], [0.01, top]]).ring(r, Math.min(R, r * 1.5), top - Math.max(0.6, d.out * 0.04), top).done(), colour: COLOUR.shaft, moves: "slide" });
  if (d.spring > 0) for (let k = 0; k < 5; k += 1) { const z = d.long + ((top - d.long - d.stroke) * (k + 0.5)) / 6; pieces.push({ id: `spring${k}`, part: "body", mesh: new Shape().ring(r * 1.12, r * 1.24 + 0.2, z, z + Math.max(0.2, d.out * 0.012)).done(), colour: COLOUR.spring, moves: "slide", phase: (k + 0.5) / 6 }); }
  return { pieces, far: d.stroke };
}
function swingPieces(d: SwingDesign): Piece[] {
  const wide = swingWide(d);
  const coils = [new Shape().ring(d.hole / 2, d.hole / 2 + wide, d.away, d.away + d.tall)];
  if (d.coils === 2) coils.push(new Shape().ring(d.hole / 2, d.hole / 2 + wide, -d.away - d.tall, -d.away));
  const half = (from: number) => new Shape().band(arc(d.magnet / 2, from, from + Math.PI), arc(d.magnet * 0.09, from, from + Math.PI), -d.thick / 2, d.thick / 2, false);
  const reach = Math.max(d.hole / 2 + wide, d.thick / 2) + d.magnet * 0.3;
  return [
    ...coils.map((shape, k) => ({ id: `coil${k}`, part: "coil", mesh: shape.laid("x"), colour: PHASES[0] })),
    { id: "north", part: "rotor", mesh: half(0).done(), colour: COLOUR.north, moves: "swing" as const }, { id: "south", part: "rotor", mesh: half(Math.PI).done(), colour: COLOUR.south, moves: "swing" as const },
    { id: "shaft", part: "rotor", mesh: new Shape().ring(0.01, d.magnet * 0.08, -d.thick / 2 - 0.5, reach).done(), colour: COLOUR.shaft, moves: "swing" as const },
    { id: "arm", part: "job", mesh: new Shape().box([0, Math.max(d.hole / 2 + wide, d.magnet)], [-d.magnet * 0.12, d.magnet * 0.12], [reach - d.magnet * 0.1, reach]).done(), colour: COLOUR.brass, moves: "swing" as const },
  ];
}

/** A bought part, drawn from its kind, size and weight. Not its maker's drawing. */
function boughtPieces(b: BoughtDesign): Look {
  const { n, family } = b;
  const size = itemOf(b)?.size ?? [];
  const cm3 = (n.grams || 100) / 5;
  const long = size[2] || 0;
  const plain = (pieces: Piece[], pose: Look["pose"] = (piece, angle) => (piece.moves === "spin" ? spun(angle) : STILL), cut = 0): Look => ({ pieces, pose, cut, apart: false });
  const body = (id: string, shape: Shape, colour: string, moves?: Piece["moves"]): Piece => ({ id, part: "bought", mesh: shape.done(), colour, moves });
  const slide = (far: number): Look["pose"] => (piece, angle) => (piece.moves === "slide" ? shifted(far * sway(angle)) : STILL);
  const swing = (far: number): Look["pose"] => (piece, angle) => (piece.moves === "swing" ? spun(((sway(angle) - 0.5) * Math.min(far, 340) * Math.PI) / 180) : STILL);
  switch (family) {
    case "brushed": case "geared": case "brushless": case "car": case "vibration": {
      const across = size[0] || 10 * ((4 * cm3) / Math.PI / 1.5) ** (1 / 3);
      const deep = long || across * (family === "brushless" ? 0.8 : 1.5);
      const [R, axle] = [across / 2, Math.max(0.3, across * 0.06)];
      const pieces = [body("case", new Shape().lathe([[0.01, 0], [R * 0.96, 0], [R, R * 0.06], [R, deep * 0.94], [R * 0.94, deep], [0.01, deep]]), family === "brushless" ? COLOUR.tube : COLOUR.case, family === "brushless" ? "spin" : undefined), body("shaft", new Shape().ring(0.01, axle, deep, deep + across * (family === "vibration" ? 0.45 : 0.6)).box([0, axle * 2.2], [-axle * 0.4, axle * 0.4], [deep + across * 0.3, deep + across * 0.4]), COLOUR.shaft, "spin")];
      if (family === "geared") pieces.push(body("gears", new Shape().ring(axle * 1.4, R * 0.98, deep * 0.62, deep * 0.995), COLOUR.brass));
      if (family === "brushless") pieces.push(body("foot", new Shape().ring(0.01, R * 0.8, -deep * 0.12, -0.05), COLOUR.steel));
      // An uneven weight is what makes it shake.
      if (family === "vibration") pieces.push(body("weight", new Shape().band(arc(R * 0.9, 0, Math.PI), arc(axle, 0, Math.PI), deep + across * 0.1, deep + across * 0.4, false), COLOUR.brass, "spin"));
      return plain(pieces);
    }
    case "step": { const frame = size[0] || 10 * cm3 ** (1 / 3); const deep = long || (cm3 * 1000) / frame ** 2; return { pieces: stepPieces({ frame, long: deep, steps: 200 }, 0).map((piece) => ({ ...piece, part: "bought" })), pose: (piece, angle) => (piece.moves ? spun(angle) : STILL), cut: 0, apart: false }; }
    case "servo": {
      const [w, h, l] = [size[0] || 10 * (cm3 / 2.6) ** (1 / 3) * 1.8, size[1] || 10 * (cm3 / 2.6) ** (1 / 3) * 0.85, long || 10 * (cm3 / 2.6) ** (1 / 3) * 1.7];
      const [a, b2] = [Math.max(w, l), Math.min(w, h, l)];
      const tall = [w, h, l].sort((x, y) => x - y)[1];
      return plain([body("case", new Shape().box([-a * 0.28, a * 0.72], [-b2 / 2, b2 / 2], [0, tall]).box([-a * 0.45, a * 0.89], [-b2 / 2, b2 / 2], [tall * 0.68, tall * 0.75]), COLOUR.plastic), body("horn", new Shape().ring(0.01, b2 * 0.2, tall, tall + b2 * 0.3).box([-b2 * 0.12, b2 * 0.95], [-b2 * 0.14, b2 * 0.14], [tall + b2 * 0.3, tall + b2 * 0.42]), COLOUR.shaft, "swing")], swing(n.angle));
    }
    case "screw": {
      const wide = Math.max(8, 10 * Math.sqrt(cm3 / Math.max(3, n.far / 10 + 4)));
      const tube = n.far + wide * 1.2;
      return plain([body("tube", new Shape().ring(wide * 0.2, wide * 0.4, 0, tube, 48), COLOUR.case), body("motor", new Shape().ring(0.01, wide * 0.42, 0, Math.min(tube, wide * 2.4), 48, [wide * 0.86, 0]), COLOUR.tube), body("gears", new Shape().box([-wide * 0.45, wide * 1.32], [-wide * 0.45, wide * 0.45], [-wide * 0.5, 0]), COLOUR.plastic), body("rod", new Shape().ring(0.01, wide * 0.19, wide * 0.3, tube + wide * 0.4), COLOUR.shaft, "slide")], slide(n.far));
    }
    case "solenoid": case "voice": {
      const wide = size[0] || 10 * ((4 * cm3) / Math.PI / 1.4) ** (1 / 3);
      const deep = long || wide * 1.4;
      return plain([body("case", new Shape().ring(wide * 0.2, wide / 2, 0, deep), COLOUR.steel), body("rod", new Shape().ring(0.01, wide * 0.19, deep * 0.2, deep + n.far + wide * 0.25), COLOUR.shaft, "slide")], (piece, angle) => (piece.moves ? shifted((family === "solenoid" ? -1 : 0) * n.far * sway(angle) + (family === "voice" ? n.far * (sway(angle) - 0.5) : 0)) : STILL));
    }
    case "rotary": case "swing": {
      const wide = size[0] || 10 * ((4 * cm3) / Math.PI / 0.7) ** (1 / 3);
      const deep = long || wide * 0.7;
      return plain([body("case", new Shape().ring(wide * 0.1, wide / 2, 0, deep), COLOUR.steel), body("arm", new Shape().ring(0.01, wide * 0.09, 0, deep + wide * 0.3).box([0, wide * 0.7], [-wide * 0.06, wide * 0.06], [deep + wide * 0.2, deep + wide * 0.28]), COLOUR.brass, "swing")], swing(n.angle));
    }
    case "magnet": { const [R, deep] = [n.across / 2, size[2] || n.across * 0.7]; return plain([body("pot", new Shape().lathe([[0.01, 0], [R, 0], [R, deep], [R * 0.86, deep], [R * 0.86, deep * 0.25], [R * 0.5, deep * 0.25], [R * 0.5, deep], [0.01, deep]]), COLOUR.steel), body("coil", new Shape().ring(R * 0.51, R * 0.85, deep * 0.26, deep * 0.97), COLOUR.copper), body("steel", new Shape().ring(0.01, R * 1.1, deep + 0.1, deep * 1.2 + 0.1), COLOUR.shaft, "slide")], slide(n.across * 0.15)); }
    case "air": case "oil": {
      const [R, r, wall] = [n.bore / 2, n.rod / 2, Math.max(1, n.bore * (family === "oil" ? 0.12 : 0.06))];
      const cap = n.bore * 0.5;
      const tube = n.far + cap * 0.6;
      return plain([body("tube", new Shape().ring(R, R + wall, 0, tube), COLOUR.case), body("caps", new Shape().ring(0.01, R + wall * 1.6, -cap, 0).ring(r * 1.05, R + wall * 1.6, tube, tube + cap), COLOUR.tube), body("rod", new Shape().ring(0.01, R * 0.98, 0.5, cap * 0.5).ring(0.01, r, cap * 0.5, tube + cap + n.bore * 0.4), COLOUR.shaft, "slide")], slide(n.far), 0.5);
    }
    case "muscle": {
      const R = n.across / 2;
      const deep = n.long;
      return plain([body("hose", new Shape().ring(R * 0.7, R, 0, deep), COLOUR.tube), body("low", new Shape().ring(0.01, R * 1.25, -R * 2, 0), COLOUR.case), body("high", new Shape().ring(0.01, R * 1.25, deep, deep + R * 2), COLOUR.case, "slide")], slide((-deep * n.shrink) / 100));
    }
    case "wire": { const thick = Math.max(n.long / 300, n.across); return plain([body("wire", new Shape().ring(0.001, thick / 2, 0, n.long, 16), COLOUR.copper), body("end", new Shape().ring(0.01, n.long / 40, -n.long / 30, 0), COLOUR.case), body("load", new Shape().ring(0.01, n.long / 40, n.long, n.long * 1.03), COLOUR.shaft, "slide")], slide((-n.long * n.shrink) / 100)); }
    case "piezo": {
      const wide = 10 * Math.cbrt(cm3 / 1.6 / 3);
      const layers = new Shape();
      for (let k = 0; k < 24; k += 1) layers.box([-wide / 2, wide / 2], [-wide / 2, wide / 2], [(k * wide) / 8, (k * wide) / 8 + wide / 10]);
      return plain([body("stack", layers, COLOUR.brass), body("tip", new Shape().ring(0.01, wide * 0.35, wide * 3, wide * 3.2), COLOUR.shaft, "slide")], slide(wide * 0.1));
    }
    default: {
      const cylinders = n.cc <= 450 ? 1 : n.cc <= 1000 ? 2 : n.cc <= 3000 ? 4 : n.cc <= 5000 ? 6 : 8;
      const bore = Math.cbrt((4 * n.cc * 1000) / cylinders / Math.PI / 0.95);
      const made = enginePieces({ ...ENGINE, bore, stroke: bore * 0.95, cylinders, wall: Math.max(2, bore * 0.06), rod: bore * 0.2, squeeze: 10, cooling: n.cc < 450 ? "air" : "water" });
      return { pieces: made.pieces.map((piece) => ({ ...piece, part: "bought" })), pose: (piece, angle) => enginePose(piece, made, angle), cut: made.cut, apart: false };
    }
  }
}

/** Null when it cannot be made, and so cannot be drawn. */
export function lookOf(design: Design, apart: number): Look | null {
  const spinning: Look["pose"] = (piece, angle) => (piece.moves ? spun(angle) : STILL);
  switch (design.kind) {
    case "motor": return problemOf(design.motor) ? null : { pieces: motorPieces(design.motor, apart), pose: spinning, cut: 0, apart: true };
    case "round": return problemOfRound(design.round) ? null : { pieces: roundPieces(design.round, apart), pose: spinning, cut: 0, apart: true };
    case "step": return { pieces: stepPieces(design.step, apart), pose: spinning, cut: 0, apart: true };
    case "pull": {
      if (problemOfPull(design.pull)) return null;
      const { pieces, far } = pullPieces(design.pull);
      // Iron is drawn in when the current comes. A voice coil goes both ways.
      const way = design.pull.works === "plunger" ? -1 : 1;
      return { pieces, cut: 0.5, apart: false, pose: (piece, angle) => (piece.moves ? shifted(way * far * (piece.phase ?? 1) * (sway(angle) + (piece.at ?? 0))) : STILL) };
    }
    case "swing": return problemOfSwing(design.swing) ? null : { pieces: swingPieces(design.swing), cut: 0, apart: false, pose: (piece, angle) => (piece.moves ? spun(((sway(angle) - 0.5) * design.swing.angle * Math.PI) / 180) : STILL) };
    case "engine": { if (design.engine.rod > design.engine.bore * 0.6) return null; const made = enginePieces(design.engine); return { pieces: made.pieces, pose: (piece, angle) => enginePose(piece, made, angle), cut: made.cut, apart: false }; }
    default: return boughtPieces(design.bought);
  }
}
/** Only what changes the picture, so that it is not drawn anew for a change of volts. */
export function looksOf(design: Design): string {
  const own = { ...(design[design.kind] as unknown as Record<string, unknown>) };
  for (const key of ["volts", "limit", "cooling", "supply", "ohms", "amps", "grade", "sheet"]) if (design.kind !== "bought") delete own[key];
  if (design.kind === "motor" && design.motor.coils === "board") delete own.turns;
  return JSON.stringify([design.kind, own]);
}
