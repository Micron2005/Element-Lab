import { newId } from "../circuit/doc";

export { newId };
/** Ohm metres of copper at 50 °C, and how well it carries heat. */
const RHO = 1.92e-8;
const CARRIES = 390;
const MIL2 = 1 / 0.0254 ** 2;

/** How much warmer a long track gets, by the old and careful IPC-2221 curves. mm, thousandths of a mm, amps. */
export function warmer(amps: number, width: number, um: number, inside = false): number {
  const area = width * (um / 1000) * MIL2;
  return (Math.abs(amps) / ((inside ? 0.024 : 0.048) * area ** 0.725)) ** (1 / 0.44);
}
/** The same the other way round: how wide it has to be. */
export function widthFor(amps: number, um: number, rise: number, inside = false): number {
  return (Math.abs(amps) / ((inside ? 0.024 : 0.048) * rise ** 0.44)) ** (1 / 0.725) / MIL2 / (um / 1000);
}
/** A short narrow piece between wide ones gives its heat to them, so it stays cooler than a long one. */
export const neckWarmer = (amps: number, width: number, um: number, long: number, inside = false): number =>
  Math.min(warmer(amps, width, um, inside), (amps ** 2 * RHO * (long / 1000) ** 2) / (8 * CARRIES * (width * um * 1e-9) ** 2));
export const ohmsOf = (long: number, width: number, um: number): number => (RHO * long) / 1000 / (width * um * 1e-9);
/** The copper on the wall of a plated hole is about this thick. */
const WALL = 20;
export const viaAmps = (hole: number, rise: number): number => 0.048 * rise ** 0.44 * (Math.PI * hole * (WALL / 1000) * MIL2) ** 0.725;
