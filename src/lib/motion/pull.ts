import type { Fit } from "./fitted";
import { elliptic, loopField } from "./coil";
import { ohmsPerMetre } from "./flat";
import { MU0, push } from "./iron";
import { COOLING, GRADES } from "./motor";
import { lacquered } from "./round";
import type { Grade } from "./types";

export type Metal = "copper" | "aluminium";
/** Something a coil pulls or pushes along a line. Sizes in millimetres, spring in newtons. */
export interface PullDesign {
  /** An iron plunger pulled into a coil; a coil that slides in a magnet's gap, as in a loudspeaker; an electromagnet that holds steel. */
  works: "plunger" | "voice" | "hold";
  /** Outside of the case, and its length. */
  out: number;
  long: number;
  /** Across the plunger, the middle pole, or the magnet in a voice coil. */
  core: number;
  stroke: number;
  face: "flat" | "cone";
  /** What pushes the plunger back out when the current stops. */
  spring: number;
  turns: number;
  wire: number;
  /** Voice coil: magnet, slot the coil slides in, height of the steel beside that slot, and of the coil. */
  grade: Grade;
  thick: number;
  gap: number;
  plate: number;
  tall: number;
  metal: Metal;
  volts: number;
  limit: number;
  cooling: "still" | "open" | "fan" | "metal";
  fit?: Fit;
}
/** A coil that turns a magnet to and fro between stops, with no iron near. */
export interface SwingDesign {
  /** Room in the middle of the coil, its thickness along that way, and how many coils sit side by side with the magnet between or within them. */
  hole: number;
  tall: number;
  coils: 1 | 2;
  /** From the middle of the magnet to the nearest face of a coil. Below 0 the magnet sits inside the coil. */
  away: number;
  turns: number;
  wire: number;
  /** A round magnet, magnetised across. Its shaft goes through the middle. */
  magnet: number;
  thick: number;
  grade: Grade;
  /** How far it may turn from stop to stop, degrees. */
  angle: number;
  /** Turning force that brings it back to the middle, newton millimetres at the stops. */
  spring: number;
  volts: number;
  limit: number;
  cooling: "still" | "open" | "fan" | "metal";
  fit?: Fit;
}

export interface PullFacts {
  problem: string | null;
  ohms: number;
  /** Newtons at this distance still to go (millimetres) with this many amps. Voice coils: distance from the middle. */
  force: (left: number, amps: number) => number;
  /** Turns times flux: what the current has to build up before it pulls, webers. */
  linked: (left: number, amps: number) => number;
  coil: { heat: number; loses: number };
  body: { heat: number; loses: number };
  movingKg: number;
  copperKg: number;
  ironKg: number;
  magnetKg: number;
  tesla: number;
  /** Share of the room for the coil that wire takes. */
  fill: number;
  shape: { wall: number; end: number; bobbin: number; coilOut: number; layers: number };
}
const OHMS: Record<Metal, number> = { copper: 1, aluminium: 1.64 };
const KILOS: Record<Metal, number> = { copper: 8960, aluminium: 2700 };
const JOULES: Record<Metal, number> = { copper: 385, aluminium: 897 };
/**
 * Paint, plating, roughness and faces that are not quite square keep steel from truly touching steel. This, the looseness of the sleeve,
 * the depth of the seat, the reach of a cone and the leak to the case were set on three sizes of bought solenoid and then checked on three others.
 */
const TOUCH = 0.2e-3;
const mm = 1e-3;

/** Where the steel is and what room it leaves for the coil. */
export function pullShape(d: PullDesign) {
  // The case carries what the core carries, so it gets as much steel. No thinner than sheet that can be drawn.
  const wall = Math.max(0.6, d.out / 2 - Math.sqrt(Math.max(0, (d.out / 2) ** 2 - (d.core / 2) ** 2)));
  const end = Math.max(0.6, d.core / 4);
  const bobbin = Math.min(1, 0.012 * d.out + 0.25);
  const coilOut = d.out / 2 - wall;
  const coilIn = d.core / 2 + bobbin;
  const tall = d.long - (d.works === "hold" ? 1 : 2) * end - 2 * bobbin;
  return { wall, end, bobbin, coilOut, coilIn, tall, layers: 0 };
}
export function problemOfPull(d: PullDesign): string | null {
  if (d.works === "voice") {
    if (d.core + 2 * d.gap > d.out * 0.92) return "motion.cannot.voiceCase";
    const room = d.gap * 0.6;
    if ((d.turns * lacquered(d.wire) ** 2) / (room * d.tall) > 0.95 || lacquered(d.wire) > room) return "motion.cannot.voiceCoil";
    return null;
  }
  const { coilIn, coilOut, tall } = pullShape(d);
  if (coilOut - coilIn < 0.04 * d.out || tall < 0.1 * d.long) return "motion.cannot.pullRoom";
  if (d.works === "plunger" && d.stroke > 0.6 * tall) return "motion.cannot.stroke";
  if ((d.turns * lacquered(d.wire) ** 2) / ((coilOut - coilIn) * tall) > 1) return "motion.cannot.pullCoil";
  return null;
}
const known = new Map<string, PullFacts>();
export function pullFacts({ fit, ...d }: PullDesign): PullFacts {
  const facts = plainPull(d);
  if (!fit || facts.problem) return facts;
  const { flux = 1, ohms = 1, cool = 1 } = fit;
  // Force goes with the square of the field, what the coil links with the field itself. A voice coil has only the one field.
  return { ...facts, ohms: facts.ohms * ohms, force: (left, amps) => facts.force(left, amps) * flux, linked: (left, amps) => facts.linked(left, amps) * flux, coil: { ...facts.coil, loses: facts.coil.loses * cool }, body: { ...facts.body, loses: facts.body.loses * cool } };
}
function plainPull(d: PullDesign): PullFacts {
  const key = JSON.stringify({ ...d, volts: 0, limit: 0, spring: 0 });
  let facts = known.get(key);
  if (!facts) { if (known.size > 300) known.clear(); known.set(key, facts = d.works === "voice" ? voice(d) : iron(d)); }
  return facts;
}
const skin = (d: PullDesign) => Math.PI * d.out * mm * d.long * mm + (Math.PI / 2) * (d.out * mm) ** 2;
const broken = (problem: string, shape: PullFacts["shape"]): PullFacts => ({ problem, ohms: 1, force: () => 0, linked: () => 0, coil: { heat: 1, loses: 1 }, body: { heat: 1, loses: 1 }, movingKg: 0, copperKg: 0, ironKg: 0, magnetKg: 0, tesla: 0, fill: 9, shape });

/** Energy (joules for each cubic metre) that steel gives back when pushed this hard: the area under its curve of field against push. */
const PUSHES = Array.from({ length: 220 }, (_, k) => 5 * 1.075 ** k);
const FIELDS = PUSHES.map((h) => { let [low, high] = [0, 40]; for (let k = 0; k < 50; k += 1) { const mid = (low + high) / 2; if (push(mid, "steel") < h) low = mid; else high = mid; } return low; });
const GIVES = FIELDS.reduce<number[]>((sums, b, k) => [...sums, k ? sums[k - 1] + ((b + FIELDS[k - 1]) / 2) * (PUSHES[k] - PUSHES[k - 1]) : (b * PUSHES[0]) / 2], []);
function steel(h: number): { b: number; slope: number; gives: number } {
  const size = Math.abs(h);
  if (size <= PUSHES[0]) { const slope = FIELDS[0] / PUSHES[0]; return { b: h * slope, slope, gives: (slope * h * h) / 2 }; }
  const k = Math.min(PUSHES.length - 2, Math.floor(Math.log(size / PUSHES[0]) / Math.log(1.075)));
  const slope = (FIELDS[k + 1] - FIELDS[k]) / (PUSHES[k + 1] - PUSHES[k]);
  const b = FIELDS[k] + slope * (size - PUSHES[k]);
  return { b: Math.sign(h) * b, slope, gives: GIVES[k] + ((b + FIELDS[k]) / 2) * (size - PUSHES[k]) };
}
/**
 * Plunger or holding magnet. The core is cut into slices from its foot to the open end. Each slice gets its share of the coil's push,
 * loses some magnetism sideways to the case, and fills up on its own. The force is how much energy the whole gives back for each
 * metre that the plunger moves, so it also counts what a full plunger is still drawn in by.
 */
function iron(d: PullDesign): PullFacts {
  const s = pullShape(d);
  const problem = problemOfPull(d);
  if (problem) return broken(problem, s);
  const r = (d.core / 2) * mm;
  const area = Math.PI * r * r;
  const tall = s.tall * mm;
  const metal = (Math.PI / 4) * (d.wire * mm) ** 2;
  const metres = d.turns * Math.PI * (s.coilIn + s.coilOut) * mm;
  // Magnetism that takes the short way from the core to the case, for each metre of coil.
  const leak = (1.2 * (2 * Math.PI * MU0)) / Math.log((s.coilOut * mm) / r);
  const rim = Math.PI * ((d.out / 2) ** 2 - s.coilOut ** 2) * mm * mm;
  const holds = d.works === "hold";
  /** How easily magnetism crosses the air between the two faces. */
  const cross = (x: number): number => {
    // In at the middle and out at the rim, both across the same small distance.
    if (holds) { const [inner, outer] = [area / x + 1.63 * r + 2 * r * Math.log(1 + r / x), rim / x + 2 * 1.63 * s.coilOut * mm]; return (MU0 * inner * outer) / (inner + outer); }
    const round = 1.63 * r + 2 * r * Math.log(1 + r / x);
    if (d.face === "flat") return MU0 * (area / x + round);
    // A cone of 60 degrees reaches into its seat: the way between the two slanted faces is less than half of the way still to go.
    const tip = r / Math.tan(Math.PI / 6);
    const into = Math.max(0, 1 - x / tip);
    // What is no longer inside the seat faces it from further off.
    const slanted = (area * into ** 2 * 2) / (x * 0.4) + (area * (1 - into ** 2)) / x;
    return MU0 * (slanted + round);
  };
  // The plunger slides through the end of the case in a thin sleeve. A magnet's core is one piece with its base.
  const slide = holds ? Infinity : (MU0 * Math.PI * d.core * mm * s.end * mm) / (1.6 * (0.1 + 0.004 * d.core) * mm);
  const foot = holds ? tall : 0.12 * tall;
  interface Link { long: number; iron: boolean }
  const state = (x: number, amps: number) => {
    const density = (d.turns * Math.abs(amps)) / tall;
    const total = density * tall;
    const across = cross(x);
    const out = holds ? across : slide;
    // Slices from the foot to the open end. The gap is one of them, so that nothing jumps when it closes.
    const links: Link[] = [];
    const cut = (long: number, parts: number) => { for (let k = 0; k < parts; k += 1) links.push({ long: long / parts, iron: true }); };
    if (holds) cut(tall, 24);
    else { cut(foot, 10); links.push({ long: x, iron: false }); cut(Math.max(0.05 * tall, tall - foot - x), 18); }
    const n = links.length;
    // Magnetism leaving sideways between the middles of two slices.
    const side = links.map((l, k) => leak * (l.long / 2 + (k < n - 1 ? links[k + 1].long / 2 : 0)));
    side[n - 1] += Number.isFinite(out) ? out : 0;
    const link = (l: Link, push: number) => {
      if (!l.iron) return { flux: push * across, rate: across, gives: (across * push * push) / 2 };
      const { b, slope, gives } = steel(push / l.long);
      return { flux: b * area, rate: (slope * area) / l.long, gives: gives * area * l.long };
    };
    // Push left over at each cut, against the case. Newton's way on the energy, which has one lowest point.
    const u = new Float64Array(n + 1);
    const energyOf = (at: Float64Array) => links.reduce((sum, l, k) => sum + link(l, density * l.long + at[k] - at[k + 1]).gives + (side[k] * at[k + 1] ** 2) / 2, 0);
    let energy = energyOf(u);
    const [diag, upper, rest, move] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n + 1)];
    for (let turn = 0; turn < 80; turn += 1) {
      for (let k = 0; k < n; k += 1) { diag[k] = side[k]; rest[k] = -u[k + 1] * side[k]; upper[k] = 0; }
      links.forEach((l, k) => {
        const { flux, rate } = link(l, density * l.long + u[k] - u[k + 1]);
        rest[k] += flux; diag[k] += rate;
        if (k) { rest[k - 1] -= flux; diag[k - 1] += rate; upper[k - 1] -= rate; }
      });
      // Three numbers in each row: solved from one end to the other and back.
      for (let k = 1; k < n; k += 1) { const by = upper[k - 1] / diag[k - 1]; diag[k] -= by * upper[k - 1]; rest[k] -= by * rest[k - 1]; }
      let most = 0;
      for (let k = n - 1; k >= 0; k -= 1) { move[k + 1] = (rest[k] - (k < n - 1 ? upper[k] * move[k + 2] : 0)) / diag[k]; most = Math.max(most, Math.abs(move[k + 1])); }
      if (most < 1e-9 * total) break;
      let share = 1;
      let next = u;
      let now = energy;
      for (; share > 1e-4; share /= 2) { next = u.map((value, k) => value + share * move[k]); now = energyOf(next); if (now <= energy * (1 + 1e-14)) break; }
      u.set(next);
      energy = now;
    }
    const core = links.reduce((sum, l, k) => sum + (link(l, density * l.long + u[k] - u[k + 1]).flux * l.long) / tall, 0);
    return { energy, core };
  };
  const solve = (left: number, amps: number) => {
    if (!amps) return { force: 0, core: 0 };
    const x = Math.max(0, left) * mm + TOUCH;
    const by = Math.max(2e-6, x * 0.02);
    const [near, far] = [state(x - by, amps), state(x + by, amps)];
    return { force: Math.max(0, (near.energy - far.energy) / (2 * by)), core: (near.core + far.core) / 2 };
  };
  const copperKg = metres * metal * KILOS.copper;
  const plungerKg = holds ? 0 : area * (d.long * 0.75 + d.stroke) * mm * 7850;
  const ironKg = (rim * d.long * mm + Math.PI * (s.coilOut * mm) ** 2 * s.end * mm * (holds ? 1 : 2) + (holds ? area * d.long * mm : area * d.long * 0.35 * mm)) * 7850;
  const inner = 2 * Math.PI * s.coilIn * mm * tall + 2 * Math.PI * s.coilOut * mm * tall;
  return {
    problem: null, ohms: ohmsPerMetre(metal) * metres,
    force: (left, amps) => solve(left, amps).force,
    linked: (left, amps) => d.turns * solve(left, amps).core,
    coil: { heat: copperKg * 385 + Math.max(0, Math.PI * (s.coilOut ** 2 - s.coilIn ** 2) * mm * mm * tall - metres * metal) * 1500, loses: 120 * inner },
    body: { heat: (ironKg + plungerKg) * 460, loses: COOLING[d.cooling] * skin(d) },
    movingKg: plungerKg, copperKg, ironKg, magnetKg: 0, tesla: 0,
    fill: (d.turns * lacquered(d.wire) ** 2) / ((s.coilOut - s.coilIn) * s.tall), shape: s,
  };
}
function voice(d: PullDesign): PullFacts {
  const problem = problemOfPull(d);
  const base = { wall: 0, end: d.plate, bobbin: d.gap * 0.2, coilOut: d.core / 2 + d.gap * 0.8, layers: Math.max(1, Math.round((d.turns * lacquered(d.wire)) / d.tall)) };
  if (problem) return broken(problem, base);
  const grade = GRADES[d.grade];
  const [r, slot, plate, thick, tall] = [(d.core / 2) * mm, d.gap * mm, d.plate * mm, d.thick * mm, d.tall * mm];
  const mid = r + slot / 2;
  const area = Math.PI * r * r;
  // The field bulges out above and below the steel by about the slot.
  const across = (MU0 * 2 * Math.PI * mid * (plate + slot)) / slot;
  // From the side of the magnet to the case, the push growing from nothing at its foot.
  const leak = (MU0 * 2 * Math.PI * mid * thick) / (slot * 3);
  const own = (1.05 * MU0 * area) / thick;
  let push0 = (grade.br * area) / (across + leak + own);
  // The steel beside the slot takes at most about 1.9 tesla.
  const most = 1.9 * 2 * Math.PI * r * plate;
  if (push0 * across > most) push0 = most / across;
  const tesla = (MU0 * push0) / slot;
  const metal = (Math.PI / 4) * (d.wire * mm) ** 2;
  const metres = d.turns * 2 * Math.PI * mid;
  const field = plate + 2 * slot;
  const inField = (left: number) => { const at = Math.abs(left) * mm; return Math.max(0, Math.min(field / 2, at + tall / 2) - Math.max(-field / 2, at - tall / 2)) / tall; };
  const kg = metres * metal * KILOS[d.metal];
  const yoke = d.out / 2 - d.core / 2 - d.gap;
  const ironKg = (Math.PI * ((d.out / 2) ** 2 - (d.out / 2 - yoke) ** 2) * (d.plate + d.thick) + Math.PI * (d.out / 2) ** 2 * Math.max(1, d.core / 5) + Math.PI * (d.core / 2) ** 2 * d.plate) * 1e-9 * 7850;
  const sides = 2 * Math.PI * mid * tall * 2;
  return {
    problem: null, ohms: ohmsPerMetre(metal) * OHMS[d.metal] * metres,
    force: (left, amps) => tesla * metres * inField(left) * amps,
    linked: (_, amps) => ((MU0 * d.turns ** 2 * area) / (tall + r)) * amps,
    coil: { heat: kg * JOULES[d.metal] * 1.2, loses: (sides * 0.03) / (slot * 0.2) },
    body: { heat: (ironKg + area * thick * grade.density) * 460, loses: COOLING[d.cooling] * skin(d) },
    movingKg: kg * 1.4, copperKg: kg, ironKg, magnetKg: area * thick * grade.density, tesla,
    fill: (d.turns * lacquered(d.wire) ** 2) / (d.gap * 0.6 * d.tall), shape: base,
  };
}

// ---- Swinging ------------------------------------------------------------------------------------------------------------
export interface SwingFacts {
  problem: string | null;
  ohms: number;
  /** Newton metres for each amp when the magnet lies across the coil's field. Falls with the cosine of the angle. */
  each: number;
  inertia: number;
  coil: { heat: number; loses: number };
  copperKg: number;
  magnetKg: number;
  /** Thickness of the winding outwards, millimetres. */
  wide: number;
  tesla: number;
}
/** Wire lies in about three quarters of the room. */
export const swingWide = (d: SwingDesign) => (d.turns * lacquered(d.wire) ** 2) / (0.8 * d.tall);
export function problemOfSwing(d: SwingDesign): string | null {
  // Beside the coil it may be of any size; within it, it has to turn freely.
  if (d.away < d.magnet / 2 && Math.hypot(d.magnet, d.thick) >= d.hole) return "motion.cannot.swingRoom";
  if (d.coils === 2 && d.away < 0) return "motion.cannot.swingPair";
  return null;
}
const swings = new Map<string, SwingFacts>();
export function swingFacts({ fit, ...d }: SwingDesign): SwingFacts {
  const facts = plainSwing(d);
  const { flux = 1, ohms = 1, cool = 1 } = fit ?? {};
  return fit ? { ...facts, each: facts.each * flux, ohms: facts.ohms * ohms, coil: { ...facts.coil, loses: facts.coil.loses * cool } } : facts;
}
function plainSwing(d: SwingDesign): SwingFacts {
  const key = JSON.stringify({ ...d, volts: 0, limit: 0, angle: 0, spring: 0 });
  let facts = swings.get(key);
  if (!facts) { if (swings.size > 300) swings.clear(); swings.set(key, facts = swing(d)); }
  return facts;
}
function swing(d: SwingDesign): SwingFacts {
  const problem = problemOfSwing(d);
  const wide = swingWide(d);
  const grade = GRADES[d.grade];
  const volume = (Math.PI / 4) * d.magnet ** 2 * d.thick * 1e-9;
  const magnetKg = volume * grade.density;
  const metal = (Math.PI / 4) * (d.wire * mm) ** 2;
  const metres = d.coils * d.turns * Math.PI * (d.hole + wide) * mm;
  const copperKg = metres * metal * 8960;
  const [inner, outer] = [d.hole / 2, d.hole / 2 + wide];
  // Average of the coil's field over the magnet: the magnet's shaft stands across the coil's axis.
  let field = 0;
  const [rings, tiers] = [5, 5];
  const spots: [number, number, number][] = [];
  for (let i = 0; i < 4; i += 1) for (let k = 0; k < 8; k += 1) for (let h = 0; h < 4; h += 1) {
    const [q, angle, y] = [(d.magnet / 2) * Math.sqrt((i + 0.5) / 4), ((k + 0.5) * Math.PI) / 4, d.thick * ((h + 0.5) / 4 - 0.5)];
    spots.push([q * Math.cos(angle), q * Math.sin(angle), y]);
  }
  const middle = d.away + d.tall / 2;
  for (const [along, side, up] of spots) for (let i = 0; i < rings; i += 1) for (let k = 0; k < tiers; k += 1) {
    const a = inner + ((i + 0.5) * wide) / rings;
    const at = middle + d.tall * ((k + 0.5) / tiers - 0.5);
    field += loopField(a * mm, Math.max(1e-9, Math.hypot(side, up) * mm), (along - at) * mm)[0];
    if (d.coils === 2) field += loopField(a * mm, Math.max(1e-9, Math.hypot(side, up) * mm), (along + at) * mm)[0];
  }
  const each = (field * d.turns) / (spots.length * rings * tiers);
  const skinOf = d.coils * (2 * Math.PI * outer * d.tall + 2 * Math.PI * (outer ** 2 - inner ** 2)) * mm * mm;
  return {
    problem, ohms: ohmsPerMetre(metal) * metres, each: (each * grade.br * volume) / MU0, inertia: 0.5 * magnetKg * ((d.magnet / 2) * mm) ** 2,
    coil: { heat: copperKg * 385 * 1.15, loses: COOLING[d.cooling] * skinOf }, copperKg, magnetKg, wide, tesla: each,
  };
}
export { elliptic };
