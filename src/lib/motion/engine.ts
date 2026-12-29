/**
 * What a piston engine gives, from its sizes. Heat from the air it can breathe, how much of that a cycle can turn into work, and what
 * friction takes. How a cycle works comes from textbooks (Heywood, Taylor). How well each kind breathes was set on 30 published engines from a
 * 7.5 cc glow motor to a 12.8 litre truck diesel; every constant is shared, none belongs to one engine.
 */

export type Fuel = "petrol" | "diesel" | "glow";
/**
 * How well it breathes at its best speed. small: garden tools held in the hand, with a tiny carburettor and silencer; simple: mowers, pumps
 * and generators; good: ordinary cars and motorcycles; tuned: pipes and timing matched to one speed, as for sport.
 */
export type Breathing = "small" | "simple" | "good" | "tuned";

/** Metres, pascals. */
export interface Engine {
  /** How well a real one fills itself, against the sum. */
  breathes?: number;
  bore: number;
  stroke: number;
  cylinders: number;
  /** Volume at the bottom over volume at the top. */
  squeeze: number;
  strokes: 2 | 4;
  fuel: Fuel;
  valves?: number;
  breathing: Breathing;
  /** Speed the valve timing, or ports and pipe, are made for: revolutions a minute. */
  bestAt: number;
  /** Timing that changes with speed keeps it breathing well over a wider range. */
  variable?: boolean;
  /** Extra pressure from a turbo, above the air outside. */
  boost?: number;
  /** The turbo keeps that pressure up to this speed. Above it, it can pass no more air. */
  holdsTo?: number;
  /** Diesel that burns in a side chamber, as many small old ones do. It loses more heat. */
  chamber?: boolean;
  /** Diesel: air for each part of fuel, against what is just enough. */
  lean?: number;
}
export interface EngineAt {
  rpm: number;
  /** Newton metres at the crank. */
  torque: number;
  watts: number;
  /** Kilograms a second. */
  fuel: number;
  /** Share of the fuel's energy that comes out as work. */
  share: number;
  /** Metres a second, on average. */
  piston: number;
  /** Share of its own size it fills with outside air. */
  fill: number;
  /** Pascals, averaged over the stroke: what gas gives, and what friction takes. */
  gas: number;
  drag: number;
}

const FUELS = {
  petrol: { joules: 43e6, air: 14.6, lean: 0.88 },
  diesel: { joules: 42.8e6, air: 14.5, lean: 1.35 },
  // Methanol with a fifth of nitromethane and a fifth of oil, which hardly burns.
  glow: { joules: 14.5e6, air: 4.3, lean: 0.8 },
};
/** Share of its own size an engine fills at best. In a two-stroke part of the charge is lost, unless a tuned pipe pushes it back in. */
export const TUNE = {
  four: { small: 0.58, simple: 0.79, good: 0.97, tuned: 1.09 },
  two: { small: 0.34, simple: 0.52, good: 0.38, tuned: 0.82 },
  below: 0.32, above: 0.06, variable: 0.44, rush: 0.2, free: 0.5, chamber: 0.05, size: 0.2, twoValves: 0.89, sootFree: 1.7,
};
const OUTSIDE = { pascals: 99_000, kelvin: 298 };
const SOUND = 346;

export const sizeOf = ({ bore, stroke, cylinders }: Engine) => (Math.PI / 4) * bore ** 2 * stroke * cylinders;
/** Air valves: one or two of a size that fits the head. */
const valveArea = (bore: number, valves: number) => (valves >= 4 ? 2 * (0.37 * bore) ** 2 : (0.46 * bore) ** 2);

export function runAt(engine: Engine, rpm: number): EngineAt {
  const { bore, stroke, squeeze, strokes, fuel, valves = 2, breathing, bestAt, variable, boost = 0 } = engine;
  const kind = FUELS[fuel];
  const lean = fuel === "diesel" ? engine.lean ?? (boost ? kind.lean : TUNE.sootFree) : kind.lean;
  const piston = (2 * stroke * rpm) / 60;

  // Breathing: best at the speed it is made for, and choked when air has to rush through the valves.
  const off = Math.log(rpm / bestAt);
  let fill = TUNE[strokes === 2 ? "two" : "four"][breathing] * Math.max(0.2, 1 - (off < 0 ? TUNE.below : TUNE.above) * (variable ? TUNE.variable : 1) * off * off);
  if (strokes === 4) {
    if (valves < 4) fill *= TUNE.twoValves;
    const rush = (bore ** 2 / valveArea(bore, valves)) * (piston / (0.35 * SOUND));
    if (rush > TUNE.free) fill *= Math.max(0.3, 1 - TUNE.rush * (rush - TUNE.free));
  }
  fill *= engine.breathes ?? 1;
  // Pressed air is warmer, even behind a cooler.
  const pressed = Math.max(1, (1 + boost / OUTSIDE.pascals) * Math.min(1, (engine.holdsTo ?? Infinity) / rpm));
  const warm = 1 + 0.35 * (pressed ** 0.41 - 1);
  const density = (OUTSIDE.pascals * pressed) / (287 * OUTSIDE.kelvin * warm);

  // Heat, per cubic metre of cylinder. With too much fuel only what finds air burns.
  const airBurnt = Math.min(1, 1 / lean);
  const heat = density * fill * (kind.joules / kind.air) * airBurnt * (lean < 1 ? 1.03 : 1);
  // What a perfect cycle with real gases turns into work; more air than fuel does better.
  const real = 1 - squeeze ** -(0.27 + 0.05 * Math.min(1, Math.max(0, lean - 1)));
  // Heat into the walls: small and slow engines lose more. Then the time burning takes, and opening the exhaust early.
  const walls = 0.11 * (0.086 / bore) ** TUNE.size * (11 / Math.max(1, piston)) ** 0.2;
  const gas = heat * real * (1 - walls - (fuel === "diesel" ? 0.08 : 0.05) - (engine.chamber ? TUNE.chamber : 0));

  // Friction against piston speed, as Honda measured on a two-litre car engine at 5000, 7000 and 8500 turns a minute. Crankcase pumping replaces the valve gear in a two-stroke.
  const drag = 1e5 * (0.98 + 0.0039 * piston ** 2) * (fuel === "diesel" ? 1.25 : 1) * (strokes === 2 ? 0.8 : 1);
  const size = sizeOf(engine);
  const torque = ((gas - drag) * size) / (2 * Math.PI * (strokes / 2));
  const watts = (torque * 2 * Math.PI * rpm) / 60;
  // Tools and pumps are set to run rich, which cools them and costs fuel.
  const mix = fuel === "petrol" && (breathing === "small" || breathing === "simple") ? 0.75 : lean;
  const flow = ((density * fill * size) / (kind.air * mix) / (strokes === 2 ? 0.72 : 1)) * (rpm / 60 / (strokes / 2));
  return { rpm, torque, watts, fuel: flow, share: watts / (flow * kind.joules), piston, fill, gas, drag };
}

/**
 * How far off the answer can be, as a share. Found by hiding each published engine in turn, setting the constants on the others, and
 * comparing: about the worst miss in its group. `proven` is false where there were too few engines, or they missed by too much.
 */
export function sureness(engine: Engine): { off: number; proven: boolean } {
  const { strokes, fuel, breathing, boost = 0 } = engine;
  // The published engines have cylinders of 25 to 800 cc on petrol and up to 2100 on diesel. Far outside that nothing was checked.
  const each = (sizeOf(engine) / engine.cylinders) * 1e6;
  if (each < 18 || each > (fuel === "diesel" ? 2600 : 1000)) return { off: 0.6, proven: false };
  if (strokes === 2) return breathing === "tuned" && fuel === "petrol" ? { off: 0.15, proven: true } : breathing === "small" && fuel === "petrol" ? { off: 0.3, proven: true } : { off: 0.6, proven: false };
  if (fuel === "petrol") return boost ? { off: 0.15, proven: true } : { off: 0.2, proven: true };
  return fuel === "diesel" && boost ? { off: 0.25, proven: true } : { off: 0.6, proven: false };
}
