import { fluidById } from "../build/mixes";
import { nozzleEntry } from "../build/resolve";
import { speedAt } from "../build/spray";
import type { Design } from "../build/types";
import type { Vessel } from "../build/vessel";
import { flowAt, lossesAt, pushOf } from "../machine/flow";
import type { Flow } from "../machine/types";
import type { Link } from "./types";

/**
 * What a container can really deliver through its way out. Nothing is worked out here that another tool already knows: with nothing in between,
 * the stream is the one Build's spray test gives for the opening as it is drawn; a hose in between is counted by the sums of Machines' flow test,
 * called as they are; and air shut in with the liquid loses its pressure by the gas law that flow test uses.
 */
export interface Hose { long: number; wide: number; bends: number }
/** The hose a link names between the container and the way out. Null: the way out sits on the container. */
export const hoseOf = (link: Link): Hose | null => ((link.hose ?? 0) > 0 && (link.hoseWide ?? 0) > 0 ? { long: link.hose!, wide: link.hoseWide!, bends: Math.max(0, Math.round(link.bends ?? 0)) } : null);
/** The share of the container that is air, when the link says air shut in keeps the pressure up: half of it when no share is given. */
export const airShare = (link: Link): number | null => (link.keeps === "air" ? Math.min(0.99, Math.max(0.01, (link.air ?? 50) / 100)) : null);

const area = (mm: number) => (Math.PI / 4) * (mm / 1000) ** 2;

export interface Outflow {
  hose: Hose | null;
  /** mL a second that get out with this many bar in the container. */
  rate: (bar: number) => number;
  /** Bar that are left at the way out itself, after the hose has taken its share. */
  atOpening: (bar: number) => number;
  /** Bar that air shut in still gives after this many mL are out: it started at `bar` with `gas` mL of room. */
  airBar: (bar: number, gas: number, out: number) => number;
}

/** Null when the container has no opening to get out of, or the liquid is not known. */
export function outflowOf(body: Design, vessel: Vessel, link: Link): Outflow | null {
  const v = vessel.nozzle?.step.v;
  const fluid = fluidById(body, body.tests.spray.fluid);
  if (!v || !fluid || !(v.hole > 0)) return null;
  const hose = hoseOf(link);
  const tank = (bar: number, gas: number, steady: boolean): Flow => ({
    source: "tank", fluid: "", mix: null, liquid: 0, gas, bar, steady, inner: 0, wall: 0, of: "pla", most: 0, lpm: 0, bore: 0, push: 0, stroke: 0, height: 0,
    hole: hose?.wide ?? nozzleEntry(v), long: hose?.long ?? 0, bends: hose?.bends ?? 0, hoseWall: 0, hose: "pvc", valve: 0, end: "nozzle", nozzle: v.hole, straight: v.straight, ram: 0, load: 0, way: 0, reach: 0, seconds: 0,
  });
  // A hose needs the thickness of the liquid for its rubbing. Without one it is left out, as the limits say.
  const through = hose !== null && Number(fluid.viscosityPas) > 0;
  const rate = (bar: number) => (!(bar > 0) ? 0 : through ? flowAt(tank(bar, 1, true), fluid, 0) * 1e6 : speedAt(fluid, bar * 1e5, v.hole, v.straight, nozzleEntry(v)) * area(v.hole) * 1e6);
  return {
    hose: through ? hose : null,
    rate,
    atOpening: (bar) => (through && bar > 0 ? lossesAt(tank(bar, 1, true), fluid, rate(bar) / 1e6).end / 1e5 : bar),
    airBar: (bar, gas, out) => pushOf(tank(bar, gas, false), fluid, out, 0) / 1e5,
  };
}

export interface Emptying {
  /** mL the first opening lets out, and each one after it until next to nothing comes. */
  doses: number[];
  /** mL that ever get out. */
  total: number;
}
/** A container with air shut in, opened again and again for `open` seconds: each opening lets out less, because the air has more room and presses less. */
export function emptyWithAir(out: Outflow, bar: number, gas: number, liquid: number, open: number): Emptying {
  const doses: number[] = [];
  let gone = 0;
  const steps = 40;
  for (let k = 0; k < 2000 && gone < liquid - 1e-9; k += 1) {
    let dose = 0;
    for (let i = 0; i < steps; i += 1) {
      const now = out.airBar(bar, gas, gone);
      if (!(now > 0)) break;
      const some = Math.min((out.rate(now) * open) / steps, liquid - gone);
      dose += some;
      gone += some;
    }
    // Less than a hundredth of the first: it has stopped, for all that matters.
    if (!(dose > 0) || (doses.length > 0 && dose < doses[0] / 100)) { gone -= dose; break; }
    doses.push(dose);
  }
  return { doses, total: gone };
}
