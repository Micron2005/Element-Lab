import type { Limit, Running, Stamps, View } from "./engine";
import { BODY, Reserve, sink, source, stampDiode, supply } from "./models";

/** Diodes that come with the way such a chip is made. They only matter when it is joined up wrongly: in, minus, out. */
function strays(s: Stamps, view: View, back = true) {
  stampDiode(s, view, 1, 0, BODY);
  stampDiode(s, view, 1, 2, BODY);
  if (back) stampDiode(s, view, 2, 0, BODY);
}
const amps = (now: number, max: number): Limit => ({ id: "amps", now: Math.abs(now), max });

/** A regulator that burns off what is left over. Pins: in, minus, out. */
export function linear(volts: number, drop: number, most: number, limit: number, own: number): Running {
  return {
    stamp: (s, view) => {
      const vin = view.v(0) - view.v(1);
      // What the chip itself uses. As a smooth curve: a step at 1 V left the solver standing there while a capacitor drained.
      sink(s, view, 0, 1, own);
      const ohms = 0.05;
      const region = s.region(vin - drop >= volts ? 0 : vin > drop ? 1 : 2);
      strays(s, view);
      if (region === 0) return source(s, view, 1, 2, volts, ohms, most * 1.5, 0, 0);
      if (region === 2) return s.g(0, 2, 1e-7);
      // Too little comes in: the output follows the input, a fixed amount below it.
      // Just above where it starts it can only give a little. A sudden start would leave no answer for one whose minus is loose.
      const share = Math.min(1, (vin - drop) / 0.3);
      const cap = most * 1.5 * share;
      source(s, view, 0, 2, -drop, ohms, cap, 0);
      if (share < 1 && (view.v(0) - view.v(2) - drop) / ohms > cap) {
        const slope = (most * 1.5) / 0.3;
        s.gm(0, 2, 0, 1, slope);
        s.i(0, 2, -slope * vin);
      }
    },
    limits: (view, i) => [...supply(view, 0, 1, limit), amps(i[2], most)],
    heat: (view, i) => Math.max(0, (view.v(0) - view.v(1)) * i[0] + (view.v(2) - view.v(1)) * i[2]),
    read: (view, i) => ({ volts: view.v(2) - view.v(1), short: view.v(0) - view.v(1) - drop < volts * 0.97 ? 1 : 0, amps: -i[2] }),
  };
}

/** A converter that swaps volts for amps, less a little lost as heat. `leaks` is what gets through it even when it does nothing, as in one that raises the voltage. Pins: in, minus, out. */
export function converter(goal: () => number, works: (vin: number) => boolean, reach: (vin: number) => number, most: number, limit: number, leaks: (vin: number) => number = () => 0): Running {
  let drawn = 0;
  let ramp = 0;
  const reserve = new Reserve(() => 2.2e-4, 0);
  let fed = 0;
  const target = () => (works(fed) ? Math.min(goal(), reach(fed)) : 0) * ramp;
  const given = (i: ArrayLike<number>) => Math.max(0, -i[2]);
  return {
    stamp: (s, view) => {
      const vin = view.v(0) - view.v(1);
      strays(s, view, false);
      // It holds back a little above its rating, so asking for too much shows.
      source(s, view, 1, 2, Math.max(target(), leaks(fed)), 0.05, most * 1.3, 0);
      reserve.stamp(s, view, 1, 2);
      // What goes in is kept from the step before, and fades as the supply gives way.
      s.g(0, 1, vin > 0.5 ? (drawn + 0.005) / vin : 1e-6);
    },
    settle: (view, i) => {
      const vin = view.v(0) - view.v(1);
      fed = vin;
      reserve.settle(view, 1, 2);
      const wanted = vin > 0.5 ? (given(i) * (view.v(2) - view.v(1))) / 0.88 / vin : 0;
      drawn += (wanted - drawn) * (1 - Math.exp(-view.dt / 2e-4));
      ramp = works(vin) ? Math.min(1, ramp + view.dt / 0.002) : 0;
    },
    next: (t) => (ramp > 0 && ramp < 1 ? t + 2e-4 : Infinity),
    heat: (view, i) => given(i) * (view.v(2) - view.v(1)) * 0.136,
    limits: (view, i) => [...supply(view, 0, 1, limit), amps(i[2], most)],
    read: (view, i) => ({ volts: view.v(2) - view.v(1), amps: given(i), short: ramp && works(fed) && reach(fed) >= goal() ? 0 : Math.max(target(), leaks(fed)) < goal() * 0.97 ? 1 : 0 }),
  };
}

/** Its output runs towards wherever makes its two inputs equal. Pins: +, −, out, V+, V−. */
export function amplifier(most: number, limit: number, speed = 6e6): Running {
  // Measured from V−.
  let out = 0;
  const ohms = 30;
  return {
    stamp: (s, view) => {
      const span = view.v(3) - view.v(4);
      s.g(3, 4, 1e-4 / Math.max(1, span));
      const gain = Math.min(1e5, speed * view.dt);
      const across = view.v(0) - view.v(1);
      const wants = out + gain * across;
      const v = view.v(2) - view.v(4);
      const top = Math.max(0, span);
      const side = s.region(wants > top ? 1 : wants < 0 ? -1 : 0);
      const goal = side > 0 ? top : side < 0 ? 0 : wants;
      const free = (goal - v) / ohms;
      // Just after a change of side the old voltage says nothing about how much it must give.
      const over = s.region(s.turned ? 0 : free > most ? 1 : free < -most ? -1 : 0);
      // It pushes out of the plus side and pulls into the minus side.
      const rail = free >= 0 ? 3 : 4;
      if (over) {
        const soft = 1e-6;
        s.gm(rail, 2, 4, 2, soft);
        return s.i(rail, 2, over * most + soft * v);
      }
      if (side) return s.g(side > 0 ? 3 : 4, 2, 1 / ohms);
      s.gm(rail, 2, 4, 2, 1 / ohms);
      s.gm(rail, 2, 0, 1, gain / ohms);
      s.i(rail, 2, out / ohms);
    },
    settle: (view) => {
      const wants = out + Math.min(1e5, speed * view.dt) * (view.v(0) - view.v(1));
      out = Math.max(0, Math.min(Math.max(0, view.v(3) - view.v(4)), wants));
    },
    limits: (view, i) => [...supply(view, 3, 4, limit), amps(i[2], most)],
    read: (view) => ({ volts: view.v(2) - view.v(4) }),
  };
}
