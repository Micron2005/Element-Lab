import type { Mate, Running, Stamps, View } from "./engine";
import { Awake, halfBridge, Inputs, supply } from "./models";

/**
 * A speed controller for motors with three wires. It drives two wires at a time and listens on the third: the voltage the
 * turning magnets make there tells it when to go on to the next pair. That is how the ones without sensors work.
 * Its fast switching is taken as an average, so ripple and switching losses are not in it. When its three wires go straight to one motor,
 * the changes from pair to pair are taken as an average as well: at full speed there are many thousands of them in a second.
 */
const PAIRS = [[0, 1, 2], [0, 2, 1], [1, 2, 0], [1, 0, 2], [2, 0, 1], [2, 1, 0]] as const;
/** Seconds of low throttle before it will start, for safety. */
const ARM = 0.5;
/** Without a new pulse for this long it stops. */
const QUIET = 0.25;
/** At standstill nothing can be heard on the free wire, so the first steps go by the clock. */
const FIRST = 0.012;
const SLOWEST = 0.03;

export function speedControl(most: () => number): Running {
  const ohms = () => 0.12 / most();
  const line = new Inputs([2], 1, () => 1.8, () => 1.2);
  const live = new Awake(0, 1, () => (most() <= 10 ? 2.9 : 5.5));
  let [since, seen, low, armed] = [-1, -1, -1, false];
  let [want, duty] = [0, 0];
  let [step, begun, wait, heard, next] = [0, 0, FIRST, 0, Infinity];
  /** Voltage of the free wire beside the middle of the other two, a step ago. */
  let [was, wasAt] = [NaN, 0];
  let spins = false;
  let losses = 0;
  let mate: Mate | null = null;
  let [pull, pullVolts, resting] = [0, 0, 0];
  /** Two of its switches are in line with the motor. */
  const flow = (view: View): [slope: number, amps: number] => { const [volts, r] = mate!.against(view.dt); const all = r + 2 * ohms(); return [duty / all, -volts / all]; };
  const stop = () => { spins = false; duty = 0; heard = 0; next = Infinity; wait = FIRST; was = NaN; };
  const go = (t: number) => { step = (step + 1) % 6; begun = t; next = Infinity; was = NaN; };
  const drive = (s: Stamps, view: View) => {
    const r = ohms();
    const [high, down, free] = PAIRS[step].map((k) => 4 + k);
    // The switched side gives a share of the supply's volts, and takes the same share of the amps from it.
    s.g(high, 1, 1 / r);
    s.gm(1, high, 0, 1, duty / r);
    s.gm(0, 1, 0, 1, (duty * duty) / r);
    s.gm(0, 1, high, 1, -duty / r);
    s.g(down, 1, 1 / r);
    halfBridge(s, view, 0, 1, free, "off", r);
  };
  return {
    stamp: (s, view) => {
      s.g(2, 1, 1e-5);
      s.g(3, 1, 100);
      s.g(0, 1, 1e-3);
      if (mate) {
        if (!spins) return;
        // What it takes from the supply is a share of what goes round in the motor.
        const [slope, amps] = flow(view);
        s.g(0, 1, duty * slope);
        s.i(0, 1, duty * amps);
      } else if (spins) drive(s, view);
      else for (const out of [4, 5, 6]) halfBridge(s, view, 0, 1, out, "off", 1);
    },
    flips: (view) => line.flips(view),
    meet: (near) => {
      const others = [4, 5, 6].map(near);
      const motor = others[0][0]?.run;
      if (motor?.mate && others.every((list) => list.length === 1 && list[0].run === motor) && new Set(others.map(([one]) => one.pin)).size === 3) mate = motor.mate;
    },
    next: () => (spins && !mate ? next : Infinity),
    stride: () => (!spins ? 0.02 : mate ? 0.004 : Math.max(5e-6, wait / 8)),
    settle: (view, i) => {
      const { t } = view;
      if (mate) {
        const [slope, amps] = spins ? flow(view) : [0, 0];
        pull = spins ? slope * (view.v(0) - view.v(1)) + amps : 0;
        pullVolts = duty * (view.v(0) - view.v(1));
        mate.turn(pull, pullVolts, view);
      }
      const before = line.on[0];
      line.settle(view);
      live.settle(view);
      if (line.on[0] && !before) since = t;
      if (!line.on[0] && before && since >= 0) {
        const wide = t - since;
        if (wide > 0.0007 && wide < 0.0025) {
          seen = t;
          want = Math.max(0, Math.min(1, (wide - 0.00106) / 0.0008));
          if (want > 0) low = -1;
          else if (low < 0) low = t;
        }
      }
      if (!live.on || seen < 0 || t - seen > QUIET) { stop(); armed = false; low = -1; return; }
      if (!armed) { armed = low >= 0 && t - low > ARM; if (!armed) return; }
      if (want === 0) { if (spins) stop(); return; }
      if (!spins) { spins = true; begun = t; wait = FIRST; heard = 0; was = NaN; }
      if (mate) {
        const turning = mate.against(1e-9)[0] > Math.max(0.05, 0.01 * (view.v(0) - view.v(1)));
        if (turning) { heard = 20; begun = t; }
        // Little force at first, then more, and after a while without any turning a rest before it tries again.
        else if (t - begun > 0.8) { heard = 0; losses += 1; resting = t + 0.4; begun = resting; }
        if (t < resting) { duty = 0; return; }
        const goal = turning ? want : Math.min(want, 0.06 + 0.5 * (t - begun));
        duty += Math.max(-view.dt * 10, Math.min(view.dt * (turning ? 3 : 10), goal - duty));
        return;
      }
      // Gentle until it hears the motor, then up to what was asked in about a third of a second.
      const goal = heard > 12 ? want : Math.min(want, 0.12);
      duty += Math.max(-view.dt * 10, Math.min(view.dt * 3, goal - duty));
      if (t >= next) return go(t);
      const [high, down, free] = PAIRS[step].map((k) => 4 + k);
      const quiet = Math.abs(i[free]) < 0.02 * (Math.abs(i[high]) + 0.01);
      const now = view.v(free) - (view.v(high) + view.v(down)) / 2;
      const way = step % 2 ? 1 : -1;
      if (next === Infinity && quiet && t - begun > wait * 0.15) {
        if (now * way > 0 && (Number.isNaN(was) || was * way <= 0) && Math.abs(now) > 0.0005) {
          const at = Number.isNaN(was) ? t : wasAt + ((t - wasAt) * was) / (was - now);
          // The next pair is due half as long again after this as it took to get here.
          const half = Math.max(5e-6, at - begun);
          wait = heard ? wait * 0.6 + 2 * half * 0.4 : Math.min(wait, 2 * half);
          heard += 1;
          next = Math.max(t + 1e-6, at + wait / 2);
        }
        [was, wasAt] = [now, t];
      }
      // Nothing heard: the motor did not follow. Go on by the clock, and after a few of those start again.
      if (next === Infinity && t - begun > (heard > 12 ? 3 : 1) * wait) {
        if (heard > 12) losses += 1;
        heard = heard > 12 ? 0 : Math.max(0, heard - 2);
        wait = heard ? Math.min(SLOWEST, wait * 1.3) : FIRST;
        if (!heard) duty = Math.min(duty, 0.12);
        go(t);
      }
    },
    heat: (_, i) => (mate ? 2 * pull ** 2 * ohms() + 0.2 : (i[4] ** 2 + i[5] ** 2 + i[6] ** 2) * ohms() * 2 + 0.2),
    limits: (view, i) => [...supply(view, 0, 1, most() >= 100 ? 61 : 26), { id: "amps", now: mate ? Math.abs(pull) : Math.max(Math.abs(i[4]), Math.abs(i[5]), Math.abs(i[6])), max: most() }],
    read: () => ({ low: live.on ? 0 : 1, on: spins && heard > 12 ? 1 : 0, unarmed: live.on && !armed ? 1 : 0, told: armed && want > 0 ? 1 : 0, lost: losses > 2 ? 1 : 0 }),
  };
}
