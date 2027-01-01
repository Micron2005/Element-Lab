import type { Limit, Running, Shaft, Stamps, View } from "./engine";

/** Shared behaviour that the parts in the catalogue are put together from. */

/** Thermal voltage at room temperature. */
export const VT = 0.02585;

/** Solves w + ln w = x, which turns a diode with a small resistance in series into one smooth curve. */
function wright(x: number): number {
  let w = x > 1 ? x - Math.log(x) : Math.exp(x - Math.exp(Math.min(x, 0)) * 0.5);
  if (x < -30) return Math.exp(x);
  for (let i = 0; i < 6; i += 1) {
    const step = (w + Math.log(w) - x) / (1 + 1 / w);
    w = Math.max(w - step, w / 10);
    if (Math.abs(step) < 1e-12 * w) break;
  }
  return w;
}

export interface Junction {
  /** Saturation current, how sharply it turns on, and the resistance in series. */
  is: number;
  n: number;
  rs: number;
  /** Reverse voltage at which it gives way, and how stiffly. */
  back?: number;
  backOhms?: number;
}

/** How softly a diode starts to give way when pushed backwards: amps at that voltage, and volts for each step up. */
const [SOFT, KNEE] = [0.002, 0.02];
/** Amps through a diode at a voltage, and how fast they rise. */
export function diode({ is, n, rs, back = Infinity, backOhms = 1 }: Junction, v: number): [amps: number, slope: number] {
  // Giving way starts softly. A sharp corner here would let a search for the answer stop at the corner itself.
  if (v < -back + 1) {
    const w = wright(Math.log((SOFT * backOhms) / KNEE) - (v + back) / KNEE);
    return [(-KNEE / backOhms) * w - is, w / (1 + w) / backOhms + 1e-12];
  }
  const nvt = n * VT;
  const w = wright(Math.log((is * rs) / nvt) + (v + is * rs) / nvt);
  const amps = (nvt / rs) * w - is;
  return [amps, w / (1 + w) / rs + 1e-12];
}

export function stampDiode(s: Stamps, view: View, a: number, k: number, junction: Junction) {
  const v = view.v(a) - view.v(k);
  const [amps, slope] = diode(junction, v);
  s.curve(a, k, v, amps, slope);
}

/** Lets current through only from `k` to `a`, once it is pushed past this many volts. The other way round it does nothing: that is up to the rest of the part. */
export function stampGivesWay(s: Stamps, view: View, a: number, k: number, back: number, backOhms = 1) {
  const v = view.v(a) - view.v(k);
  const past = v < -back + 1 ? diode({ is: 0, n: 1, rs: 1, back, backOhms }, v) : [0, 0];
  s.curve(a, k, v, past[0] + 1e-12 * v, past[1] + 1e-12);
}

/**
 * A voltage behind a resistance, held between `minus` and `plus`, that gives between `least` and `most` amps out of `plus`.
 * The amps come in at `from`, which for a regulator is its supply pin.
 */
export function source(s: Stamps, view: View, minus: number, plus: number, volts: number, ohms: number, most = Infinity, least = -Infinity, from = minus) {
  const v = view.v(plus) - view.v(minus);
  const free = (volts - v) / ohms;
  const region = s.region(free > most ? 1 : free < least ? -1 : 0);
  const held = region > 0 ? most : region < 0 ? least : free;
  // Never quite flat, so there is always one answer. With a small limit the slope is smaller still, or what leaks past it would be a good part of the limit itself.
  const limit = Math.abs(region > 0 ? most : least);
  const soft = !region ? 1 : limit > 0 && Number.isFinite(limit) ? Math.min(1e-5, (5e-5 * limit * ohms) / Math.max(1, Math.abs(volts))) : 1e-5;
  const g = soft / ohms;
  s.gm(from, plus, minus, plus, g);
  s.i(from, plus, held + (free - held) * soft + g * v);
}

/** The capacitors at the way out of a supply. They take up what a motor sends back for a moment. */
export class Reserve {
  private volts: number;
  private earlier: number;
  constructor(private readonly farads: () => number, at: number, private readonly ohms = 0.05) { this.volts = this.earlier = at; }
  stamp(s: Stamps, view: View, minus: number, plus: number) {
    const [now, last, first] = rate(view);
    const c = this.farads() / view.dt;
    const share = 1 + this.ohms * c * now;
    s.g(plus, minus, (c * now) / share);
    s.i(minus, plus, (c * (last * this.volts - first * this.earlier)) / share);
  }
  settle(view: View, minus: number, plus: number) {
    const [now, last, first] = rate(view);
    const c = this.farads() / view.dt;
    const next = ((view.v(plus) - view.v(minus)) / this.ohms + c * (last * this.volts - first * this.earlier)) / (1 / this.ohms + c * now);
    this.earlier = this.volts;
    this.volts = next;
  }
}

/**
 * How fast something changes, from its value now and the two before it: (now × first − last × second + earlier × third) / dt.
 * Looking back twice keeps a swing between a coil and a capacitor from dying too soon.
 */
export function rate({ dt, before }: View): [now: number, last: number, earlier: number] {
  const r = before ? dt / before : 0;
  return !r || r > 2.2 ? [1, 1, 0] : [(1 + 2 * r) / (1 + r), 1 + r, (r * r) / (1 + r)];
}

/** Resistance and inductance in series. Remembers its current. */
export class Coil {
  amps = 0;
  private earlier = 0;
  constructor(readonly ohms: () => number, readonly henry: () => number) {}
  /** Something else sets its current. */
  hold(amps: number) { [this.earlier, this.amps] = [amps, amps]; }
  /** `push` is a voltage inside the coil that works against the current, as a turning motor makes. */
  stamp(s: Stamps, view: View, a: number, b: number, push = 0, extraOhms = 0) {
    const l = this.henry() / view.dt;
    const [now, last, earlier] = rate(view);
    const g = 1 / (this.ohms() + extraOhms + l * now);
    s.g(a, b, g);
    s.i(a, b, g * (l * (last * this.amps - earlier * this.earlier) - push));
  }
  private next(view: View, a: number, b: number, push: number, extraOhms: number) {
    const l = this.henry() / view.dt;
    const [now, last, earlier] = rate(view);
    return (view.v(a) - view.v(b) - push + l * (last * this.amps - earlier * this.earlier)) / (this.ohms() + extraOhms + l * now);
  }
  settle(view: View, a: number, b: number, push = 0, extraOhms = 0) {
    const next = this.next(view, a, b, push, extraOhms);
    this.earlier = this.amps;
    this.amps = next;
    this.most = Math.max(Math.abs(next), this.most * Math.exp(-view.dt / 0.01));
  }
  private most = 0;
  /**
   * How much too long this step is for what the current does in it; 1 is as long as it should be.
   * A step that does not look back counts all of it at the current it ends with. In a converter, which lives off a coil
   * that empties into a capacitor, that would lose most of what the coil held.
   */
  rough(view: View, a: number, b: number) {
    const change = Math.abs(this.next(view, a, b, 0, 0) - this.amps);
    return change / ((rate(view)[2] ? 0.2 : 0.03) * Math.max(1e-3, this.most, Math.abs(this.amps)));
  }
}

/** Reads inputs as on or off, with a gap between the two so they do not chatter. */
export class Inputs {
  readonly on: boolean[];
  constructor(readonly pins: number[], private readonly ground: number, private readonly high: (view: View) => number, private readonly low: (view: View) => number) {
    this.on = pins.map(() => false);
  }
  private now(view: View, i: number) {
    const v = view.v(this.pins[i]) - view.v(this.ground);
    return this.on[i] ? v > this.low(view) : v > this.high(view);
  }
  flips(view: View) {
    return this.pins.some((_, i) => this.now(view, i) !== this.on[i]);
  }
  settle(view: View) {
    for (let i = 0; i < this.pins.length; i += 1) this.on[i] = this.now(view, i);
  }
}

/** A chip that only works above some voltage. After dropping out it needs a moment to start again, as real ones do. */
export class Awake {
  on = false;
  /** When it last came on. */
  from = 0;
  private since = -1;
  constructor(private readonly plus: number, private readonly minus: number, private readonly least: () => number) {}
  settle(view: View) {
    const v = view.v(this.plus) - view.v(this.minus);
    if (this.on && v < this.least() * 0.92) {
      this.on = false;
      this.since = view.t;
    } else if (!this.on && v > this.least() && (this.since < 0 || view.t - this.since > 0.02)) {
      this.on = true;
      this.from = view.t;
    }
  }
}

/** The diode that is inside most chips and transistors without being asked for. */
export const BODY: Junction = { is: 1e-9, n: 1.5, rs: 0.05 };
export type Side = "high" | "low" | "off";
/** One output that can be joined to the plus side, the minus side or neither. Coil current can always find its way back. */
export function halfBridge(s: Stamps, view: View, plus: number, minus: number, out: number, side: Side, ohms: number) {
  if (side === "high") s.g(plus, out, 1 / ohms);
  else if (side === "low") s.g(out, minus, 1 / ohms);
  else {
    stampDiode(s, view, minus, out, BODY);
    stampDiode(s, view, out, plus, BODY);
  }
}

export interface Bipolar {
  is: number;
  beta: number;
  /** Collector current at which the gain has halved. */
  knee: number;
  /** Ohms on the way to the collector. */
  rc: number;
}
const BASE_OHMS = 10;
/** Ebers-Moll. `sign` is 1 for NPN and -1 for PNP. Takes two terminals of its own: the base and the collector behind their resistance. */
export class BipolarModel {
  private gain: number;
  private near = 0;
  constructor(private readonly p: () => Bipolar, private readonly sign: 1 | -1) {
    this.gain = p().beta;
  }
  stamp(s: Stamps, view: View, collector: number, base: number, e: number, c: number, b: number) {
    const { is, rc } = this.p();
    const { sign } = this;
    const back = 4;
    s.g(collector, c, 1 / rc);
    s.g(base, b, 1 / BASE_OHMS);
    for (const [other, beta] of [[e, this.gain], [c, back]] as const) {
      const v = sign * (view.v(b) - view.v(other));
      const [amps, slope] = diode({ is: is / beta, n: 1, rs: 0.1 }, v);
      s.curve(b, other, view.v(b) - view.v(other), sign * amps, slope);
      // The large current this small one lets through, from the far terminal to this one.
      const far = other === e ? c : e;
      s.gm(far, other, b, other, beta * slope);
      s.i(far, other, sign * beta * amps - beta * slope * (view.v(b) - view.v(other)));
    }
  }
  settle(collector: number) {
    const { beta, knee } = this.p();
    this.near += (Math.abs(collector) - this.near) * 0.5;
    this.gain = beta / (1 + this.near / knee);
  }
}

export interface Fet {
  threshold: number;
  /** Resistance that no gate voltage removes. */
  rd: number;
  k: number;
  /** Drain voltage at which it gives way. */
  back: number;
}
/** Channel, body diode and breakdown. `sign` is 1 for N-channel and -1 for P-channel. */
export function stampFet(s: Stamps, view: View, d: number, g: number, src: number, p: Fet, sign: 1 | -1) {
  const vds = sign * (view.v(d) - view.v(src));
  // The channel works both ways round: the lower side acts as the source.
  const [hi, lo] = vds >= 0 ? [d, src] : [src, d];
  const v = Math.abs(vds);
  const over = sign * (view.v(g) - view.v(lo)) - p.threshold;
  let [amps, byGate, byDrain] = [0, 0, 1e-9];
  if (over > 0) {
    const a = (p.rd * p.k) / 2;
    const b = 1 + p.rd * p.k * over;
    const inside = (2 * v) / (b + Math.sqrt(Math.max(0, b * b - 4 * a * v)));
    if (inside < over) {
      const g0 = p.k * (over - inside);
      amps = p.k * (over * inside - (inside * inside) / 2);
      byDrain = g0 / (1 + g0 * p.rd) + 1e-9;
      byGate = (p.k * inside) / (1 + g0 * p.rd);
    } else {
      amps = (p.k / 2) * over * over;
      byGate = p.k * over;
    }
  }
  s.g(hi, lo, byDrain);
  s.gm(hi, lo, g, lo, byGate);
  s.i(hi, lo, sign * amps - byDrain * (view.v(hi) - view.v(lo)) - byGate * (view.v(g) - view.v(lo)));
  const [anode, cathode] = sign > 0 ? [src, d] : [d, src];
  stampDiode(s, view, anode, cathode, { ...BODY, back: p.back, backOhms: 0.5 });
}

/** A direct-current motor: a coil that pushes back harder the faster it turns. */
export interface MotorSpec {
  volts: number;
  /** Speed and amps with nothing to turn, and amps when held still, all at `volts`. */
  rpm: number;
  idle: number;
  stall: number;
  /** Turning force when held still, N·m, at the shaft that comes out. */
  torque: number;
  gear: number;
  /** The share its gears pass on. Left out, it is what makes the sheet's own turning force come out: see `motorKeeps`. */
  keeps?: number;
}
/** Volts for each radian a second at the motor inside, which is also newton metres for each amp: from how fast it turns with nothing on it. */
const motorEach = (spec: MotorSpec) => (spec.volts - spec.idle * (spec.volts / spec.stall)) / (((spec.rpm * spec.gear) / 60) * 2 * Math.PI);
/**
 * The share of the motor's turning force that comes out of its gears.
 * A sheet gives speed and amps with nothing on, and amps and turning force held still. The first three fix what the current makes inside
 * (the 6 V gear motor: 0.348 N·m after its 48 to 1). The sheet's own figure is lower (0.078 N·m): gears, brushes and rounding take the
 * rest, and that loss is put here, in the gears, so that all four figures of the sheet come out. Never more than all of it: a sheet whose
 * turning force is above what its current can make keeps the smaller figure.
 */
export const motorKeeps = (spec: MotorSpec): number => spec.keeps ?? Math.min(1, spec.torque / Math.max(1e-12, motorEach(spec) * (spec.stall - spec.idle) * spec.gear));
export function motor(spec: MotorSpec, load: () => number, jammed: () => boolean): Running & { speed: () => number } {
  const ohms = spec.volts / spec.stall;
  const kt = motorEach(spec);
  const keeps = motorKeeps(spec);
  const inertia = (0.06 * kt * kt) / ohms;
  const drag = kt * spec.idle;
  const coil = new Coil(() => ohms, () => ohms * 2e-4);
  let speed = 0;
  let turned = 0;
  let still = true;
  const share = () => Math.max(0, load());
  /**
   * Friction and the load, as a share of what its sheet says it turns with when it is held still. Both only ever slow it down.
   * That figure is what is left after its own friction, so all of it is where it stops, at the current of its sheet: counted from
   * all the current instead, it stopped at nine tenths and would have taken more than its sheet's most with all of it on.
   */
  const against = () => drag + share() * kt * (spec.stall - spec.idle);
  const terms = (dt: number): [push: number, ohms: number] => {
    if (jammed() || still) return [0, 0];
    const slowing = Math.sign(speed) * against();
    return [kt * (speed - (dt / inertia) * slowing), (dt * kt * kt) / inertia];
  };
  return {
    speed: () => speed,
    stamp: (s, view) => coil.stamp(s, view, 0, 1, ...terms(view.dt)),
    settle: (view) => {
      const [push, extra] = terms(view.dt);
      coil.settle(view, 0, 1, push, extra);
      if (jammed()) {
        speed = 0;
        still = true;
      } else if (still) {
        still = kt * Math.abs(coil.amps) <= against();
        if (!still) speed = Math.sign(coil.amps) * 1e-3;
      } else {
        const next = speed + (view.dt / inertia) * (kt * coil.amps - Math.sign(speed) * against());
        still = next * speed <= 0;
        speed = still ? 0 : next;
      }
      turned += speed * view.dt;
    },
    shaft: () => ({
      get speed() { return speed / spec.gear; },
      set speed(next) { if (jammed()) return; speed = next * spec.gear; still = speed === 0; },
      get at() { return turned / spec.gear; },
      set at(next) { turned = next * spec.gear; },
      inertia: inertia * spec.gear ** 2, keeps,
    }),
    heat: () => coil.amps ** 2 * ohms,
    read: () => ({ rpm: (speed * 60) / (2 * Math.PI) / spec.gear, torque: share() * spec.torque * (still ? 0 : 1), jammed: jammed() || (still && Math.abs(coil.amps) > spec.stall * 0.2) ? 1 : 0 }),
  };
}

/**
 * A servo that has something real fixed to its arm. Inside it is a motor with gears that gets more push the further it is from where it was told to be,
 * so it gives way a little under a weight, and all the way under too much of it.
 */
export class ServoDrive implements Shaft {
  speed = 0;
  at: number;
  /** The share of all its strength it uses now. */
  used = 0;
  readonly keeps = 1;
  readonly inertia: number;
  /** Strength in N·m and speed in radians a second, both at the voltage they are given for. Angles are in radians. */
  constructor(private readonly stall: number, private readonly free: number, start: number) {
    this.at = start;
    // By itself it is up to speed in about a thirtieth of a second.
    this.inertia = (0.03 * stall) / free;
  }
  go(dt: number, goal: number, on: boolean, share: number) {
    const { stall, free, inertia } = this;
    const rub = 0.06 * stall;
    // What its sheet gives is what comes out of it: it turns with that, and it gets to that speed, after what it rubs away inside.
    const most = on ? stall * share + rub : 0;
    const [stiff, calm] = [most / 0.05, (most * 0.03) / 0.05];
    const wanted = (this.speed + (dt / inertia) * stiff * (goal - this.at)) / (1 + (dt / inertia) * (calm + stiff * dt));
    const push = Math.min(most, Math.max(-most, stiff * (goal - this.at - wanted * dt) - calm * wanted));
    const slows = on ? stall / free : 0;
    this.used = most ? Math.min(1, Math.abs(push - slows * this.speed) / most) : 0;
    const next = (this.speed + (dt / inertia) * push) / (1 + (dt / inertia) * slows);
    const slower = (dt / inertia) * rub;
    this.speed = Math.abs(next) <= slower ? 0 : next - Math.sign(next) * slower;
    this.at += this.speed * dt;
  }
}

/** Reads a value off a table of points, in a straight line between them. */
export function between(points: readonly (readonly [number, number])[], x: number): number {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i += 1) if (x <= points[i][0]) {
    const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return points[points.length - 1][1];
}

/** Something that takes a steady current once it has about a volt. */
export function sink(s: Stamps, view: View, plus: number, minus: number, amps: number) {
  const v = view.v(plus) - view.v(minus);
  const soft = 0.2;
  if (v <= 0) return s.g(plus, minus, amps / soft);
  s.curve(plus, minus, v, (amps * v) / (v + soft), (amps * soft) / (v + soft) ** 2);
}

/** Signal pins get more than they can take, or go below the chip's own minus. */
export const signals = (view: View, pins: readonly number[], minus: number, max: number, below = 0.5): Limit[] => pins.map((pin) => {
  const v = view.v(pin) - view.v(minus);
  return v < 0 ? { id: "pinBelow", now: -v, max: below, pin } : { id: "pinVolts", now: v, max, pin };
});
export const volts = (view: View, a: number, b: number, max: number, id = "volts", breaks = true): Limit => ({ id, now: Math.abs(view.v(a) - view.v(b)), max, breaks });
/** Plus and minus of a chip: too many volts, or the wrong way round, ends it. */
export const supply = (view: View, plus: number, minus: number, max: number): Limit[] => {
  const v = view.v(plus) - view.v(minus);
  return v < 0 ? [{ id: "backwards", now: -v, max: 0.5, breaks: true }] : [{ id: "volts", now: v, max, breaks: true }];
};

/** What a pin that is held by nothing picks up from the wiring in the walls and from its neighbours, in volts. It never settles. */
export const hum = (pin: number, t: number): number => Math.min(5, Math.max(0, 2.1 + 2.3 * Math.sin(2 * Math.PI * 50 * t + pin * 1.7) + 0.9 * Math.sin(2 * Math.PI * 133.7 * t + pin * 2.9)));
