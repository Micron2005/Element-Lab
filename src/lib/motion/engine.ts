/**
 * What a piston engine gives, from its sizes. Heat from the air it can breathe, how much of that a cycle can turn into work, and what
 * friction takes. The constants come from textbooks (Heywood, Taylor) and are the same for every engine; none is set per engine.
 */

export type Fuel = "petrol" | "diesel" | "glow";
/** How well it breathes at its best speed. simple: small carburettor and plain silencer; good: ordinary car; tuned: long matched intake pipes. */
export type Breathing = "simple" | "good" | "tuned";

/** Metres, pascals. */
export interface Engine {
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
const FILL = { simple: 0.78, good: 0.92, tuned: 1.02 };
const OUTSIDE = { pascals: 99_000, kelvin: 298 };
const SOUND = 346;

export const sizeOf = ({ bore, stroke, cylinders }: Engine) => (Math.PI / 4) * bore ** 2 * stroke * cylinders;
/** Air valves: one or two of a size that fits the head. */
const valveArea = (bore: number, valves: number) => (valves >= 4 ? 2 * (0.37 * bore) ** 2 : (0.46 * bore) ** 2);

export function runAt(engine: Engine, rpm: number): EngineAt {
  const { bore, stroke, squeeze, strokes, fuel, valves = 2, breathing, bestAt, variable, boost = 0 } = engine;
  const kind = FUELS[fuel];
  const lean = fuel === "diesel" ? engine.lean ?? kind.lean : kind.lean;
  const piston = (2 * stroke * rpm) / 60;

  // Breathing: best at the speed it is made for, and choked when air has to rush through the valves.
  const off = rpm / bestAt - 1;
  let fill = FILL[breathing] * Math.max(0.2, 1 - (off < 0 ? 0.45 : 0.35) * (variable ? 0.4 : 1) * off * off);
  if (strokes === 4) {
    const rush = (bore ** 2 / valveArea(bore, valves)) * (piston / (0.35 * SOUND));
    if (rush > 0.5) fill *= Math.max(0.3, 1 - 0.8 * (rush - 0.5));
  } else fill *= 0.72; // Part of the fresh charge leaves with the old one, and part of the old one stays.
  // Pressed air is warmer, even behind a cooler.
  const pressed = 1 + boost / OUTSIDE.pascals;
  const warm = 1 + 0.35 * (pressed ** 0.41 - 1);
  const density = (OUTSIDE.pascals * pressed) / (287 * OUTSIDE.kelvin * warm);

  // Heat, per cubic metre of cylinder. With too much fuel only what finds air burns.
  const airBurnt = Math.min(1, 1 / lean);
  const heat = density * fill * (kind.joules / kind.air) * airBurnt * (lean < 1 ? 1.03 : 1);
  // What a perfect cycle with real gases turns into work; more air than fuel does better.
  const real = 1 - squeeze ** -(0.27 + 0.05 * Math.min(1, Math.max(0, lean - 1)));
  // Heat into the walls: small and slow engines lose more. Then the time burning takes, and opening the exhaust early.
  const walls = 0.11 * (0.086 / bore) ** 0.2 * (11 / Math.max(1, piston)) ** 0.2;
  const gas = heat * real * (1 - walls - (fuel === "diesel" ? 0.08 : 0.05));

  // Friction, measured on many engines, against piston speed. Crankcase pumping replaces the valve gear in a two-stroke.
  const drag = 1e5 * 0.85 * (0.97 + 0.053 * piston + 0.0062 * piston ** 2) * (fuel === "diesel" ? 1.25 : 1) * (strokes === 2 ? 0.8 : 1);
  const size = sizeOf(engine);
  const torque = ((gas - drag) * size) / (2 * Math.PI * (strokes / 2));
  const watts = (torque * 2 * Math.PI * rpm) / 60;
  const flow = ((density * fill * size) / (kind.air * lean) / (strokes === 2 ? 0.72 : 1)) * (rpm / 60 / (strokes / 2));
  return { rpm, torque, watts, fuel: flow, share: watts / (flow * kind.joules), piston, fill, gas, drag };
}
