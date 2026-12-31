import { lapsThatFit, spaceAsDrawn } from "../board/coil";
import { lineOf, MAKERS } from "../board/makers";
import type { Block, Ring } from "./field";
import { drawn, factorOf, lineAt, lengthOf, ohmsPerMetre, type Outline, solveFlat, type Turn, wound } from "./flat";
import type { Grade, MotorDesign } from "./types";

/** Strength in tesla at 20 °C, how much of it goes per degree, the heat it stands, and weight in kg per cubic metre. */
export const GRADES: Record<Grade, { br: number; fades: number; hot: number; density: number }> = {
  N35: { br: 1.19, fades: 0.0012, hot: 80, density: 7500 },
  N42: { br: 1.3, fades: 0.0012, hot: 80, density: 7500 },
  N42SH: { br: 1.3, fades: 0.0012, hot: 150, density: 7500 },
  N52: { br: 1.45, fades: 0.0012, hot: 70, density: 7500 },
  SmCo: { br: 1.05, fades: 0.0004, hot: 300, density: 8300 },
  ferrite: { br: 0.39, fades: 0.002, hot: 250, density: 4900 },
};
/** Watts taken from each square metre of coil for each degree. Rough: the surroundings decide. */
export const COOLING = { still: 9, open: 16, fan: 45, metal: 90 };
/** Copper as it lies in a wound coil: this share is metal, the rest is lacquer, glue and air. */
const PACKED = 0.55;
const OUTSIDE = 25;
export const outside = OUTSIDE;
export const coilStands = (motor: MotorDesign) => (motor.coils === "board" ? 130 : 155);

export interface MotorFacts {
  problem: string | null;
  /** Volts per radian a second in one phase, top of the wave; three phases in a star. Also newton metres per amp, over 1.5. */
  ke: number;
  ohms: number;
  /** Turns in one coil. */
  turns: number;
  metres: number;
  copperKg: number;
  magnetKg: number;
  steelKg: number;
  /** Joules a degree, and watts a degree, of the coils. */
  heat: number;
  loses: number;
  tesla: number;
  /** Watts lost in the copper from the magnets passing, per (radian a second) squared. */
  eddy: number;
  bearing: number;
  /** Rubbing of the real one against the sum. */
  rubs: number;
  /** Pull between the two sides, newtons. */
  pull: number;
  /** Speed at which glue lets go of the magnets, turns a minute. */
  flies: number;
  /** Across the magnets, metres. */
  radius: number;
}
export const coilOutline = (motor: MotorDesign): Outline => ({ shape: "wedge", inner: motor.hole / 2000, outer: motor.out / 2000, span: (2 * Math.PI) / motor.count, side: (motor.coils === "board" ? motor.space / 2 : Math.max(0.1, motor.out * 0.004)) / 1000 });
export const coilTall = (motor: MotorDesign) => (motor.coils === "board" ? motor.board : motor.tall) / 1000;
export const bundleWide = (motor: MotorDesign) => (motor.turns * (Math.PI / 4) * motor.wire ** 2) / PACKED / motor.tall / 1000;
const steelThick = (motor: MotorDesign) => Math.max(0.5, (motor.magnetOut * Math.PI) / motor.poles / 6) / 1000;
export { steelThick };

export function blockOf(motor: MotorDesign): Block {
  const [a, b] = [motor.magnetHole / 2000, motor.magnetOut / 2000];
  if (motor.magnet === "arc") return { shape: "arc", inner: a, outer: b, span: ((2 * Math.PI) / motor.poles) * motor.cover };
  if (motor.magnet === "disc") return { shape: "disc", across: b - a, at: (a + b) / 2 };
  return { shape: "block", long: b - a, wide: ((Math.PI * (a + b)) / motor.poles) * motor.cover, at: (a + b) / 2 };
}
/** Why it cannot be made like this, or null. */
/** Across the largest round board that can be bought, mm: the short side of the largest that the makers in `board/makers` etch. */
export const LARGEST_BOARD = Math.max(...Object.values(MAKERS).map((maker) => Math.min(...maker.largest)));
export function problemOf(motor: MotorDesign): string | null {
  const [a, b] = [motor.magnetHole / 2, motor.magnetOut / 2];
  if (motor.hole >= motor.out * 0.9) return "motion.cannot.hole";
  if (a >= b * 0.95) return "motion.cannot.magnetHole";
  if (motor.count % 3 || motor.poles % 2) return "motion.cannot.count";
  if (factorOf(motor.count, motor.poles, 3) < 0.5) return "motion.cannot.match";
  if (motor.magnet === "disc" && 2 * ((a + b) / 2) * Math.sin(Math.PI / motor.poles) < b - a) return "motion.cannot.discs";
  // Straight sides of neighbouring blocks meet first at their inner ends.
  if (motor.magnet === "block" && 2 * a * Math.tan(Math.PI / motor.poles) < ((Math.PI * (a + b)) / motor.poles) * motor.cover) return "motion.cannot.blocks";
  if (motor.coils === "wire" && !lineAt(coilOutline(motor), bundleWide(motor))) return "motion.cannot.wire";
  // The largest board any maker in the list etches in one piece is 600 mm on its short side (JLCPCB 1020 × 600, PCBWay 1200 × 600).
  if (motor.coils === "board" && motor.out > LARGEST_BOARD) return "motion.cannot.boardSize";
  if (motor.coils === "board" && !turnsOnLayer(motor)) return "motion.cannot.track";
  return null;
}
/** Laps of track on one layer, leaving room in the middle for the holes that join the layers. */
/** The thinnest track and gap that board makers etch, by how thick the copper is. */
export const finest = (copper: number): number => lineOf("pcbway", copper);
/** Tracks thin enough for a few laps in each coil, that can still be made. The first way that does it, or else the one with the most laps. */
export function fitTracks(motor: MotorDesign): Pick<MotorDesign, "track" | "space" | "copper"> {
  const ways = [...new Set([motor.copper, Math.min(motor.copper, 35)])].flatMap((copper) => {
    const least = finest(copper);
    return [...new Set([Math.max(least, motor.track), ...[0.3, 0.2, 0.15, 0.127].filter((n) => n < motor.track && n > least), least])].map((track) => { const space = Math.max(least, Math.min(motor.space, track)); return { track, space, copper, laps: lapsThatFit({ ...motor, track, space }) }; });
  });
  const { track, space, copper } = ways.find((way) => way.laps >= 4) ?? ways.reduce((best, way) => (way.laps > best.laps ? way : best));
  return { track, space, copper };
}
export const turnsOnLayer = (motor: MotorDesign): number => lapsThatFit(motor);
export function coilTurns(motor: MotorDesign): { turns: Turn[]; each: number } {
  const low = motor.gap / 1000;
  if (motor.coils === "wire") return wound(coilOutline(motor), { turns: motor.turns, width: bundleWide(motor), thick: motor.tall / 1000, middle: low + motor.tall / 2000 });
  const heights = Array.from({ length: motor.layers }, (_, k) => low + ((motor.layers === 1 ? 1 : k / (motor.layers - 1)) * motor.board) / 1000);
  // Every lap is followed through the field. A few laps standing for their neighbours was tried and put the force up to 8 % off for a large board.
  return { turns: drawn(coilOutline(motor), { track: motor.track / 1000, gap: spaceAsDrawn(motor) / 1000, most: turnsOnLayer(motor), heights }), each: 1 };
}
export function ringsOf(motor: MotorDesign): Ring[] {
  const ring: Ring = { magnet: blockOf(motor), poles: motor.poles, br: GRADES[motor.grade].br, thick: motor.thick / 1000, face: 0, towards: 1, steel: motor.steel };
  return motor.sides === 1 ? [ring] : [ring, { ...ring, face: (2 * motor.gap) / 1000 + coilTall(motor), towards: -1 }];
}

const known = new Map<string, MotorFacts>();
/** What the shape alone decides. Volts, limit and cooling do not change the slow part, so that is kept. */
export function factsOf({ fit, ...motor }: MotorDesign): MotorFacts {
  const key = JSON.stringify({ ...motor, volts: 0, limit: 0, cooling: "open" });
  let facts = known.get(key);
  if (!facts) {
    facts = work(motor);
    if (known.size > 200) known.clear();
    known.set(key, facts);
  }
  const { flux = 1, ohms = 1, drag = 1, cool = 1 } = fit ?? {};
  return { ...facts, ke: facts.ke * flux, ohms: facts.ohms * ohms, rubs: drag, bearing: facts.bearing * drag, eddy: facts.eddy * drag, loses: facts.loses * COOLING[motor.cooling] * cool };
}
function work(motor: MotorDesign): MotorFacts {
  const problem = problemOf(motor);
  const none = { ke: 0, ohms: 0, turns: 0, metres: 0, copperKg: 0, magnetKg: 0, steelKg: 0, heat: 1, loses: 1, tesla: 0, eddy: 0, bearing: 0, rubs: 1, pull: 0, flies: Infinity, radius: motor.magnetOut / 2000 };
  if (problem) return { problem, ...none };
  const { turns, each } = coilTurns(motor);
  const metal = motor.coils === "wire" ? (Math.PI / 4) * (motor.wire / 1000) ** 2 : (motor.track / 1000) * (motor.copper * 1e-6);
  const rings = ringsOf(motor);
  const fine = motor.poles * motor.sides > 40 ? 48 : 64;
  const solved = solveFlat({ rings, winding: { turns, coils: motor.count, phases: 3, area: metal, parallel: 1 } }, fine, 20, 3);
  const metres = turns.reduce((sum, turn) => sum + lengthOf(turn.line), 0) * each * motor.count;
  const [r, inner] = [motor.out / 2000, motor.hole / 2000];
  const ringArea = Math.PI * (r * r - inner * inner);
  const tall = coilTall(motor);
  const copperKg = metres * metal * 8960;
  // The rest of the coil ring is board, glue or lacquer.
  const filler = Math.max(0, ringArea * tall - metres * metal) * 1700;
  const magnet = blockOf(motor);
  const face = magnet.shape === "arc" ? (magnet.span! / 2) * (magnet.outer! ** 2 - magnet.inner! ** 2) : magnet.shape === "disc" ? (Math.PI / 4) * magnet.across! ** 2 : magnet.long! * magnet.wide!;
  const grade = GRADES[motor.grade];
  const big = motor.magnetOut / 2000;
  const middle = (motor.magnetOut + motor.magnetHole) / 4000;
  const width = motor.coils === "wire" ? motor.wire / Math.sqrt(motor.strands) / 1000 : motor.track / 1000;
  return {
    problem: null,
    ke: solved.ke * each,
    ohms: (ohmsPerMetre(metal) * metres) / 3,
    turns: turns.length * each,
    metres, copperKg,
    magnetKg: face * (motor.thick / 1000) * grade.density * motor.poles * motor.sides,
    steelKg: motor.steel ? Math.PI * (big ** 2 - (motor.magnetHole / 2000) ** 2) * steelThick(motor) * 7850 * motor.sides : 0,
    heat: copperKg * 385 + filler * 1100,
    loses: 2 * ringArea + 2 * Math.PI * r * tall,
    tesla: solved.tesla,
    // Six tenths of the copper lies under the magnets.
    eddy: ((0.6 * metres * metal) * ((motor.poles / 2) * solved.tesla * width) ** 2) / ((motor.coils === "wire" ? 32 : 24) * 1.724e-8),
    // Two small ball bearings that suit the size.
    bearing: 0.00015 * (motor.out / 22) ** 2.5, rubs: 1,
    pull: motor.sides === 2 ? (solved.tesla ** 2 / (2 * 4e-7 * Math.PI)) * face * motor.poles * 0.6 : 0,
    // Glue holds 10 newtons on each square millimetre at best; a third of that is what one can count on.
    flies: Math.sqrt(3.3e6 / (grade.density * (motor.thick / 1000) * middle)) * (30 / Math.PI),
    radius: big,
  };
}

/** Drag of the air on the spinning magnets, newton metres: a smooth disc with two faces. */
export function airDrag(radius: number, omega: number): number {
  if (omega <= 0) return 0;
  const flow = (omega * radius ** 2) / 1.5e-5;
  return 0.5 * 1.2 * omega ** 2 * radius ** 5 * (flow < 3e5 ? 3.87 / Math.sqrt(flow) : 0.146 / flow ** 0.2);
}
export interface Running {
  /** Amps at the top of the wave. */
  amps: number;
  /** Volts one phase needs, against what the supply can give it. */
  volts: number;
  has: number;
  copper: number;
  other: number;
  /** Watts from the supply. */
  takes: number;
}
export const phaseVolts = (motor: MotorDesign) => motor.volts / Math.sqrt(3);
const magnetHeat = (coil: number) => OUTSIDE + 0.4 * (coil - OUTSIDE);
export const magnetAt = magnetHeat;
/** What it takes to give this force at this speed with coils this warm. */
export function running(motor: MotorDesign, facts: MotorFacts, torque: number, omega: number, coil: number): Running {
  const ke = facts.ke * Math.max(0.05, 1 - GRADES[motor.grade].fades * (magnetHeat(coil) - 20));
  const ohms = facts.ohms * (1 + 0.00393 * (coil - 20));
  const drag = (omega > 0 ? facts.bearing : 0) + facts.rubs * airDrag(facts.radius, omega);
  const eddy = facts.eddy * omega ** 2;
  const amps = (torque + drag + (omega > 0 ? eddy / omega : 0)) / (1.5 * ke);
  const copper = 1.5 * amps ** 2 * ohms;
  return { amps, volts: amps * ohms + ke * omega, has: phaseVolts(motor), copper, other: drag * omega + eddy, takes: copper + drag * omega + eddy + torque * omega };
}
export interface Warmth { at: number; /** Seconds until the coil is as hot as it stands, if it gets there. */ until: number | null; second: number; minute: number }
/** Follows the coil's heat. `amps` holds the current instead of the force, for a motor that is jammed. */
export function warm(motor: MotorDesign, facts: MotorFacts, torque: number, omega: number, seconds: number, amps?: (ohms: number) => number): Warmth {
  const most = coilStands(motor);
  let [time, coil, until] = [0, OUTSIDE, null as number | null];
  let [second, minute] = [OUTSIDE, OUTSIDE];
  while (time < seconds) {
    const ohms = facts.ohms * (1 + 0.00393 * (coil - 20));
    const loss = amps ? 1.5 * amps(ohms) ** 2 * ohms : (() => { const now = running(motor, facts, torque, omega, coil); return now.copper + facts.eddy * omega ** 2; })();
    // Steps small enough that the coil warms by a degree or two at most.
    const speed = Math.abs(loss - facts.loses * (coil - OUTSIDE)) / facts.heat;
    const step = Math.min(seconds - time, Math.max(1e-6, Math.min(1.5 / Math.max(1e-9, speed), (0.1 * facts.heat) / facts.loses)));
    const settled = loss / facts.loses + OUTSIDE;
    const next = settled + (coil - settled) * Math.exp((-step * facts.loses) / facts.heat);
    if (time < 1 && time + step >= 1) second = next;
    if (time < 60 && time + step >= 60) minute = next;
    if (until === null && next >= most) until = time + step * Math.min(1, (most - coil) / Math.max(1e-9, next - coil));
    time += step;
    coil = next;
    if (coil > 600 || (speed < 1e-6 && time > 60)) break;
  }
  return { at: coil, until, second: seconds < 1 ? coil : coil > 600 && time < 1 ? coil : second, minute: time < 60 ? coil : minute };
}
/** The most current it can be held at, jammed, for as long as you like. Rounded down, with room for the heat being a rough sum. */
export function safeAmps(motor: MotorDesign): number {
  const facts = factsOf(motor);
  if (facts.problem) return 0;
  const room = coilStands(motor) - OUTSIDE;
  const amps = Math.sqrt((room * facts.loses * 0.7) / (1.5 * facts.ohms * (1 + 0.00393 * (coilStands(motor) - 20))));
  const step = 10 ** (Math.floor(Math.log10(amps)) - 1);
  return Number((Math.floor(amps / step) * step).toPrecision(2));
}
/** The most force it gives at a speed with cool coils, for a moment. */
export function mostTorque(motor: MotorDesign, facts: MotorFacts, omega: number): number {
  const drag = (omega > 0 ? facts.bearing : 0) + facts.rubs * airDrag(facts.radius, omega) + facts.eddy * omega;
  const byVolts = (phaseVolts(motor) - facts.ke * omega) / facts.ohms;
  const amps = motor.limit > 0 ? Math.min(byVolts, motor.limit) : byVolts;
  return Math.max(0, 1.5 * facts.ke * amps - drag);
}
/** Turns a minute with nothing to turn. */
export function topSpeed(motor: MotorDesign, facts: MotorFacts): number {
  let [low, high] = [0, phaseVolts(motor) / facts.ke];
  for (let k = 0; k < 40; k += 1) { const mid = (low + high) / 2; if (mostTorque(motor, facts, mid) > 0) low = mid; else high = mid; }
  return low * (30 / Math.PI);
}
