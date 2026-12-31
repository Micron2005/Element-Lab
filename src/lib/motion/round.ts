import type { Fit } from "./fitted";
import { ohmsPerMetre } from "./flat";
import { longerGap, MU0, push, sheetLoss, waveAt, windFactor } from "./iron";
import { airDrag, COOLING, GRADES } from "./motor";
import type { Grade } from "./types";

/** A round motor: coils wound in the slots of an iron core, magnets around it or inside it. Sizes in millimetres. */
export interface RoundDesign {
  /** Brushed: the iron turns inside still magnets, and brushes switch the current. Brushless: a driver does. */
  drive: "brushless" | "brushed";
  /** Where the magnets are, seen from the iron. Always outside when brushed. */
  magnets: "outside" | "inside";
  /** Across the iron where it faces the magnets. */
  iron: number;
  /** Magnets outside: the hole through the iron. Magnets inside: across the outside of the iron. */
  hole: number;
  shell: number;
  long: number;
  slots: number;
  poles: number;
  /** Width of a tooth, and of the ring that joins the teeth. */
  tooth: number;
  yoke: number;
  gap: number;
  thick: number;
  cover: number;
  grade: Grade;
  /** Thickness of the iron sheets. */
  sheet: number;
  turns: number;
  wire: number;
  strands: number;
  join: "star" | "delta";
  brush: "metal" | "carbon";
  volts: number;
  limit: number;
  cooling: "still" | "open" | "fan" | "metal";
  fit?: Fit;
}

export interface RoundFacts {
  problem: string | null;
  /** 1.5 for three phases, 1 for brushes: force per amp is this times `e`. */
  m: number;
  /** Volts per radian a second and ohms at 20 °C: of one phase of a star, top of the wave, or of the whole motor with brushes. */
  e: number;
  r: number;
  /** Volts lost in the brushes. */
  drop: number;
  /** Share of the force for each amp that is left at this current, once the iron fills up. */
  full: (amps: number) => number;
  /** Turning force lost at a speed: bearings, brushes, air and iron. */
  drag: (omega: number) => number;
  ironWatts: (omega: number) => number;
  /** Joules a degree, and watts a degree: coils to iron, iron to the air. */
  coil: { heat: number; loses: number };
  body: { heat: number; loses: number };
  flies: number;
  tesla: number;
  toothTesla: number;
  /** Share of the room in the slots that is taken by wire with its lacquer. */
  fill: number;
  copperKg: number; magnetKg: number; ironKg: number;
  /** Of what turns, kg m². */
  inertia: number;
  /** Outside of the motor and steel ring, millimetres. */
  across: number; ring: number;
  deep: number;
  metres: number;
}

/** Copper with its lacquer, millimetres. */
export const lacquered = (wire: number) => wire * 1.06 + 0.015;
export const slotDeep = (d: RoundDesign) => (outsideOf(d) ? (d.iron - d.hole) / 2 : (d.shell - d.iron) / 2) - d.yoke;
export const outsideOf = (d: RoundDesign) => d.drive === "brushed" || d.magnets === "outside";
const lip = (d: RoundDesign) => Math.max(0.2, Math.min(0.3 * d.tooth, 0.2 * slotDeep(d)));

/** Thickness of the shoe at the face of a tooth, and how many teeth a coil goes around. */
export const windowOf = (d: RoundDesign) => ({ lip: lip(d), span: d.drive === "brushed" ? Math.max(1, Math.floor(d.slots / d.poles)) : windFactor(d.slots, d.poles).span });
/** The share of a slot above which wire wound by hand may not go in. */
export const TIGHT = 0.7;
export function slotOf(d: RoundDesign): { area: number; wide: number; narrow: number; fill: number } {
  const [deep, tip] = [slotDeep(d), lip(d)];
  const way = outsideOf(d) ? -1 : 1;
  const [a, b] = [d.iron / 2 + way * tip, d.iron / 2 + way * deep];
  const wide = (Math.PI * (a + b)) / d.slots - d.tooth;
  const area = (Math.PI * Math.abs(a * a - b * b)) / d.slots - d.tooth * (deep - tip);
  // Paper or paint lines the slot.
  const lined = Math.max(0, area - 2 * (deep - tip) * Math.min(0.25, 0.04 * d.tooth + 0.05));
  return { area: lined, wide, narrow: (2 * Math.PI * Math.min(a, b)) / d.slots - d.tooth, fill: (2 * d.turns * d.strands * lacquered(d.wire) ** 2) / Math.max(1e-9, lined) };
}
export function problemOfRound(d: RoundDesign): string | null {
  if (outsideOf(d) ? d.hole >= d.iron * 0.9 : d.shell <= d.iron * 1.08) return "motion.cannot.round";
  if (!outsideOf(d) && d.iron / 2 - d.gap - d.thick < d.iron * 0.06) return "motion.cannot.rotor";
  if (d.poles % 2 || (d.drive === "brushless" && d.slots % 3)) return "motion.cannot.count";
  if (d.drive === "brushless" && windFactor(d.slots, d.poles).factor < 0.45) return "motion.cannot.match";
  if (d.drive === "brushed" && (d.slots < 3 || d.slots <= d.poles)) return "motion.cannot.brushSlots";
  if (slotDeep(d) < 0.08 * d.tooth || slotDeep(d) <= 0) return "motion.cannot.yoke";
  const slot = slotOf(d);
  if (slot.narrow < 0.03 * d.tooth || slot.wide <= 0) return "motion.cannot.tooth";
  // Round wire can at best lie so that nine tenths of the squares around it fit.
  if (slot.fill > 0.92) return "motion.cannot.slot";
  return null;
}

function work(d: RoundDesign): RoundFacts {
  const problem = problemOfRound(d);
  const brushed = d.drive === "brushed";
  const outside = outsideOf(d);
  const none = { heat: 1, loses: 1 };
  if (problem) return { problem, m: 1, e: 0, r: 0, drop: 0, full: () => 1, drag: () => 0, ironWatts: () => 0, coil: none, body: none, flies: Infinity, tesla: 0, toothTesla: 0, fill: slotOf(d).fill, copperKg: 0, magnetKg: 0, ironKg: 0, inertia: 0, across: outside ? d.iron : d.shell, ring: 0, deep: Math.max(0, slotDeep(d)), metres: 0 };
  const mm = 1e-3;
  const grade = GRADES[d.grade];
  const [R, L, gap, thick, tooth, yoke] = [(d.iron / 2) * mm, d.long * mm, d.gap * mm, d.thick * mm, d.tooth * mm, d.yoke * mm];
  const p = d.poles / 2;
  const deep = slotDeep(d) * mm;
  const pitch = (2 * Math.PI * R) / d.slots;
  const slot = slotOf(d);
  const open = Math.min(0.35 * pitch, Math.max(0.0003, pitch - 1.7 * tooth));
  const real = longerGap(gap, pitch, open);
  const way = outside ? 1 : -1;
  const at = R + (way * gap) / 2;
  // Magnets around the outside squeeze their field together towards the iron; magnets inside spread it.
  const squeeze = (R + way * (gap + thick / 2)) / R;
  const wind = brushed ? { factor: 1, span: Math.max(1, Math.floor(d.slots / d.poles)) } : windFactor(d.slots, d.poles);
  const series = brushed ? 0 : (d.turns * d.slots) / 3;
  const yokeAt = outside ? R - deep - yoke / 2 : R + deep + yoke / 2;
  const [stacked, turnsAll] = [0.95, 2 * d.turns * d.slots];
  const theta = (2 * Math.PI) / d.slots;
  const toToothLeak = MU0 * L * ((2 * deep) / (3 * slot.wide * mm) + 1.2);
  /** Field in the gap and in the iron with this much current: the iron is asked for as much as it can still give. */
  const solve = (amps: number) => {
    const mine = d.join === "delta" && !brushed ? amps / Math.sqrt(3) : amps;
    // What the coils add at right angles to the magnets, seen by a tooth.
    const force = brushed ? (turnsAll * mine) / d.poles / d.poles / 2 : ((3 / Math.PI) * wind.factor * series * mine) / p;
    const own = (MU0 * force) / (real + thick);
    const leak = toToothLeak * d.turns * (brushed ? mine / d.poles : mine);
    const through = (b: number) => {
      const flux = (2 * b * R * L * Math.sin(Math.min(Math.PI / 2, (p * theta) / 2))) / p;
      const added = (own * pitch * L * 0.9) + leak;
      const inTooth = Math.hypot(flux, added) / (tooth * L * stacked);
      const inYoke = Math.hypot((b * R * L) / p, 0.5 * added) / (yoke * L * stacked);
      return { inTooth, inYoke };
    };
    const short = (b: number) => {
      const { inTooth, inYoke } = through(b);
      // The iron's share of the push, as if it were more air. Fields go through the yoke for half the way between two poles, less at the ends.
      const extra = (MU0 * (push(inTooth) * deep + 0.35 * push(inYoke) * ((Math.PI * yokeAt) / d.poles))) / Math.max(1e-6, b);
      const far = real + Math.min(1, extra);
      const uniform = (squeeze * (thick + far)) / (thick + far * squeeze);
      return waveAt(grade.br, d.cover, 1, p / at, thick, far) * uniform;
    };
    let [low, high] = [0, 2.2];
    for (let k = 0; k < 40; k += 1) { const mid = (low + high) / 2; if (short(mid) > mid) low = mid; else high = mid; }
    return { b: low, ...through(low) };
  };
  const idle = solve(0);
  const steps = 1.35;
  const kept: number[] = [];
  const full = (amps: number) => {
    // Looked up between currents a third apart, since this is asked for thousands of times.
    const size = Math.abs(amps);
    if (size < 1e-6) return 1;
    const place = Math.log(size / 0.01) / Math.log(steps);
    if (place <= 0) return 1;
    const k = Math.floor(place);
    // Force levels off once the iron is full. It never falls when the current rises.
    for (let n = kept.length; n <= Math.min(k + 1, 70); n += 1) kept[n] = Math.max(solve(0.01 * steps ** n).b / idle.b, n ? kept[n - 1] / steps : 0);
    if (k + 1 > 70) return (kept[70] * 0.01 * steps ** 70) / size;
    return kept[k] + (kept[k + 1] - kept[k]) * (place - k);
  };

  // Wire.
  const side = (slot.wide * mm) / 2;
  const midPitch = (2 * Math.PI * (outside ? R - deep / 2 : R + deep / 2)) / d.slots;
  const lap = wind.span === 1 ? 2 * L + 2 * tooth + Math.PI * side + 0.0012 : 2 * L + Math.PI * wind.span * midPitch + 4 * side;
  const metal = (Math.PI / 4) * (d.wire * mm) ** 2 * d.strands;
  const metres = lap * d.turns * d.slots;
  const copperKg = metres * metal * 8960;
  let [e, r, drop] = [0, 0, 0];
  if (brushed) {
    // All the field that passes through one coil, every wave of it.
    let through = 0;
    for (let n = 1; n < 20; n += 2) through += ((2 * waveAt(grade.br, d.cover, n, p / at, thick, real) * Math.sin((n * p * wind.span * theta) / 2)) / (n * p)) * R * L;
    const lost = idle.b / Math.max(1e-9, waveAt(grade.br, d.cover, 1, p / at, thick, real));
    e = (turnsAll * through * lost) / (2 * Math.PI);
    r = (ohmsPerMetre(metal) * metres) / d.poles ** 2;
    drop = d.brush === "metal" ? 0.2 : 1.2;
  } else {
    // Set once against 22 bought motors: a tenth of the magnetism slips past the coils, and leads and loose loops add a fifth to the wire.
    e = 2 * wind.factor * series * idle.b * R * L * 0.9;
    r = (1.2 * ohmsPerMetre(metal) * metres) / 3;
    if (d.join === "delta") { e /= Math.sqrt(3); r /= 3; }
  }

  // Weights. The ring behind the magnets is as thick as their field needs.
  const back = Math.max(0.0008, (idle.b * R) / p / 1.6);
  const magnetIn = outside ? R + gap : R - gap - thick;
  const magnetKg = Math.PI * ((magnetIn + thick) ** 2 - magnetIn ** 2) * d.cover * L * grade.density;
  const toothKg = d.slots * tooth * deep * L * 7650 * stacked;
  const yokeKg = Math.PI * 2 * yokeAt * yoke * L * 7650 * stacked;
  const ringKg = Math.PI * Math.abs((outside ? magnetIn + thick + back : magnetIn) ** 2 - (outside ? magnetIn + thick : Math.max(0, magnetIn - back)) ** 2) * L * 7850;
  const across = 2 * (outside ? magnetIn + thick + back : R + deep + yoke);
  const ironWatts = (omega: number) => {
    const hertz = (p * omega) / (2 * Math.PI);
    // Punching, welding and uneven fields double what the sheet makers measure.
    return 2 * (toothKg * sheetLoss(hertz, idle.inTooth, d.sheet * mm) + yokeKg * sheetLoss(hertz, idle.inYoke, d.sheet * mm));
  };
  const bearing = 0.00015 * ((across * 1000) / 28) ** 2.5;
  // Carbon is pressed on hard so that it does not jump; metal fingers hardly touch.
  const rub = brushed ? (d.brush === "carbon" ? 0.25 * 60000 * 2 * (0.35 * R) ** 3 : 0.15 * 0.1 * 0.2 * R) : 0;
  const turning = outside && !brushed ? across / 2 : outside ? R : R - gap;
  const drag = (omega: number) => (omega > 0 ? bearing + rub + ironWatts(omega) / omega + 0.5 * airDrag(turning, omega) : 0);
  const wall = d.slots * L * (2 * deep + side * 2);
  const skin = Math.PI * across * (L + 2 * side + 0.004) + (Math.PI / 2) * across ** 2;
  const rim = brushed ? 45 : outside ? Math.sqrt((200e6 * back) / (7850 * back + grade.density * thick)) : Math.sqrt((3.3e6 * (R - gap)) / (grade.density * thick));
  return {
    problem: null, m: brushed ? 1 : 1.5, e, r, drop, full, drag, ironWatts,
    coil: { heat: copperKg * 385 + (slot.area * d.slots * mm * mm * L - Math.min(slot.area * d.slots * mm * mm * L, metal * 2 * d.turns * d.slots * L)) * 1500, loses: 330 * wall },
    body: { heat: (toothKg + yokeKg) * 460, loses: COOLING[d.cooling] * skin },
    flies: (rim / turning) * (30 / Math.PI),
    tesla: idle.b, toothTesla: idle.inTooth, fill: slot.fill, copperKg, magnetKg, ironKg: toothKg + yokeKg + ringKg,
    inertia: brushed ? 0.5 * (toothKg + yokeKg + copperKg) * R ** 2 : outside ? (magnetKg + ringKg) * (magnetIn + thick) ** 2 : magnetKg * (R - gap) ** 2 + 0.5 * ringKg * magnetIn ** 2,
    across: across * 1000, ring: back * 1000, deep: deep * 1000, metres,
  };
}
const known = new Map<string, RoundFacts>();
export function roundFacts({ fit, ...d }: RoundDesign): RoundFacts {
  const key = JSON.stringify({ ...d, volts: 0, limit: 0 });
  let facts = known.get(key);
  if (!facts) {
    if (known.size > 300) known.clear();
    known.set(key, facts = work(d));
  }
  if (!fit || facts.problem) return facts;
  const { flux = 1, ohms = 1, drag = 1, cool = 1 } = fit;
  const { drag: rubs, ironWatts, coil, body } = facts;
  return { ...facts, e: facts.e * flux, r: facts.r * ohms, drag: (omega) => rubs(omega) * drag, ironWatts: (omega) => ironWatts(omega) * drag, coil: { ...coil, loses: coil.loses * cool }, body: { ...body, loses: body.loses * cool } };
}
/** Turns a minute for each volt, the number drone and model motors are sold by. */
export const kvOf = (facts: RoundFacts) => (facts.m === 1 ? 30 / Math.PI / facts.e : 30 / Math.PI / (Math.sqrt(3) * 0.955 * facts.e));
