import type { Limit, Running, Stamps, View } from "./engine";
import { BODY, diode, Reserve, sink, source, stampDiode, supply, type Junction } from "./models";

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

/** What a switching converter needs to know about itself. */
export interface Converts {
  goal: () => number;
  /** Volts going in at which it starts, and the lower voltage at which it stops again. The gap keeps it from chattering. */
  starts: number;
  stops: number;
  /** The most it can give out for what comes in. */
  reach: (vin: number) => number;
  most: number;
  limit: number;
  /** One that raises the voltage has a coil and a diode from IN to OUT that nothing can shut, so what comes in always gets through. */
  through?: Junction;
}
/** After it cut out, it takes this long to start again. */
const RESTART = 0.02;
/** Below about this many volts there is too little left to take its current from. */
const FADES = 0.25;
/**
 * A converter that swaps volts for amps, less a little lost as heat. Pins: in, minus, out.
 * What it takes in follows what it gives out a moment later, as the current in its coil does. A supply that cannot give that much
 * sinks under it, and below the voltage the chip needs it stops, the supply gets up again, and it starts afresh: it keeps cutting out.
 */
export function converter({ goal, starts, stops, reach, most, limit, through }: Converts): Running {
  let drawn = 0;
  let ramp = 0;
  let on = false;
  /** When it last stopped, and how often it started again the moment it could: the sign of a supply that gives way under it. */
  let since = -1;
  let cuts = 0;
  const reserve = new Reserve(() => 2.2e-4, 0);
  let fed = 0;
  const target = () => (on ? Math.min(goal(), reach(fed)) * ramp : 0);
  const given = (i: ArrayLike<number>) => Math.max(0, -i[2]);
  const passes = (view: View) => (through ? Math.max(0, diode(through, view.v(0) - view.v(2))[0]) : 0);
  return {
    stamp: (s, view) => {
      const vin = view.v(0) - view.v(1);
      strays(s, view, false);
      if (through) stampDiode(s, view, 0, 2, through);
      // It holds back a little above its rating, so asking for too much shows.
      source(s, view, 1, 2, target(), 0.05, most * 1.3, 0);
      reserve.stamp(s, view, 1, 2);
      // What goes in is kept from the step before. With hardly any voltage left it fades away smoothly: a sudden end would leave no answer.
      const amps = drawn + 0.005;
      if (vin <= 0) return s.g(0, 1, amps / FADES);
      const gone = Math.exp(-vin / FADES);
      s.curve(0, 1, vin, amps * (1 - gone), (amps / FADES) * gone + 1e-9);
    },
    flips: (view) => on && view.v(0) - view.v(1) < stops,
    settle: (view, i) => {
      const vin = view.v(0) - view.v(1);
      const out = view.v(2) - view.v(1);
      // What its own switching gave in this step, which leaves out what came straight through.
      const gave = on ? Math.max(0, given(i) - passes(view)) : 0;
      fed = vin;
      reserve.settle(view, 1, 2);
      if (on && vin < stops) {
        on = false;
        since = view.t;
      } else if (!on && vin > starts && (since < 0 || view.t - since >= RESTART)) {
        on = true;
        if (since >= 0 && view.t - since < RESTART * 1.5) cuts += 1;
      }
      const wanted = on ? (gave * Math.max(0, out)) / 0.88 / Math.max(vin, stops) : 0;
      drawn += (wanted - drawn) * (1 - Math.exp(-view.dt / 2e-4));
      ramp = on ? Math.min(1, ramp + view.dt / 0.002) : 0;
    },
    next: (t) => (ramp > 0 && ramp < 1 ? t + 2e-4 : !on && since >= 0 && fed > starts ? since + RESTART : Infinity),
    heat: (view, i) => given(i) * (view.v(2) - view.v(1)) * 0.136 + passes(view) * Math.max(0, view.v(0) - view.v(2)),
    limits: (view, i) => [...supply(view, 0, 1, limit), amps(i[2], most)],
    read: (view, i) => ({ volts: view.v(2) - view.v(1), amps: given(i), short: on && reach(fed) >= goal() ? 0 : target() < goal() * 0.97 ? 1 : 0, low: on ? 0 : 1, cuts, starts }),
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
