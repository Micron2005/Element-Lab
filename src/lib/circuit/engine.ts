import { partDef } from "./catalog";
import type { Shown } from "./modules/device";
import { isShifter } from "./modules/levels";
import { isModule, type Near } from "./modules/links";
import { apart, graphOf, type Graph } from "./graph";
import { findNets } from "./nets";
import type { Circuit, CircuitPart } from "./types";
import { clock } from "./clock";

/**
 * Works out the voltage of every joined set of pins, step by step in time.
 *
 * Each part describes itself, at the present guess, as conductances and current sources between its own terminals.
 * Those are added into one set of equations and solved again until the guess stops moving (Newton's method).
 * Steps look back twice where all goes smoothly, so that a swing keeps its size, and once right after something switched.
 * Either way they never ring by themselves, and they shrink wherever voltages bend.
 */

const [G, I, GM] = [0, 1, 2];

/** What one part puts into the equations, in its own terminal numbers. */
export class Stamps {
  readonly list: number[] = [];
  private readonly regions: number[] = [];
  private at = 0;
  /** A part was not yet where its voltages say it should be, so this answer is not final. */
  moving = false;
  /** The last region asked about has just changed. */
  turned = false;
  clear() {
    this.list.length = 0;
    this.at = 0;
    this.moving = false;
  }
  /**
   * For parts with sharp corners, such as a supply that stops at a set current. Going from one state to the next one step
   * at a time keeps the search from jumping back and forth across the corner.
   */
  region(wanted: number): number {
    const was = this.regions[this.at] ?? 0;
    const now = was + Math.sign(wanted - was);
    if (now !== wanted) this.moving = true;
    this.turned = now !== was;
    this.regions[this.at] = now;
    this.at += 1;
    return now;
  }
  /** A conductance between two terminals. */
  g(a: number, b: number, siemens: number) { this.list.push(G, a, b, 0, 0, siemens); }
  /** Amps that flow through the part from a to b, whatever the voltage. */
  i(a: number, b: number, amps: number) { this.list.push(I, a, b, 0, 0, amps); }
  /** Amps from a to b for each volt of c above d. */
  gm(a: number, b: number, c: number, d: number, siemens: number) { this.list.push(GM, a, b, c, d, siemens); }
  /** A curve, given its value and slope at voltage v from a to b. */
  curve(a: number, b: number, v: number, amps: number, slope: number) {
    this.g(a, b, slope);
    this.i(a, b, amps - slope * v);
  }
}

/** The world outside a part, as it sees it. */
export interface View {
  /** Voltage of a terminal. */
  v: (terminal: number) => number;
  /** Is this pin joined to anything? */
  joined: (terminal: number) => boolean;
  t: number;
  dt: number;
  /** The step before this one. 0 when something has just changed, so that what came before says nothing about what comes next. */
  before: number;
}
export type Readings = Record<string, number>;

export interface Limit {
  /** Names the message: "circuit.limit.<id>". */
  id: string;
  now: number;
  max: number;
  /** Past this the part breaks at once, as with too many volts. Otherwise only heat breaks it. */
  breaks?: boolean;
  pin?: number;
  /** It may go on up to `max`, but the makers advise to stay below this. */
  wise?: number;
  /** Another message for the same limit, where the reason is another: "circuit.limit.<say>". */
  say?: string;
  /**
   * What it stands for a moment, from the "peak" or "pulsed" line of its sheet. `max` is judged on what it carries over a tenth of a second,
   * which is what warms it; this is judged on what it carries at each instant, since no pulse may go past it however short the on-time is.
   */
  peak?: number;
  /**
   * For what is only too much once it has warmed something up, as the heat in a board's own regulator. Each pair is a share of the warming and the
   * seconds it takes. What is judged is then what it carries on average, and of every shorter burst only the share that is there by then.
   */
  warms?: readonly (readonly [share: number, seconds: number])[];
}

/** A motor with three wires, for a driver that is joined to it and to nothing else. Its pairs of wires then need not be followed one by one. */
export interface Mate {
  /** Volts it makes against the driver, ohms of two wires in line with what speeding up adds to them, as they are over this step. */
  against: (dt: number) => [volts: number, ohms: number];
  /** Gives it these amps, through two of its wires at a time, for this step. */
  turn: (amps: number, volts: number, view: View) => void;
}
/** The same for a motor that moves in steps: each of its two coils by itself. */
export interface StepMate {
  against: (coil: number, dt: number) => [volts: number, ohms: number, henry: number, amps: number];
  turn: (amps: [number, number], view: View) => void;
}
/** The turning end of a motor, for something fixed to it that follows laws of its own, such as a robot on its wheels. */
export interface Shaft {
  /** Radians a second after its own gears. Whatever is fixed to it may change this. */
  speed: number;
  /** Radians turned since the start. It moves on by itself, and whatever is fixed to it corrects it. */
  at: number;
  /** What turns inside, as it is felt after the gears, in kg·m². */
  readonly inertia: number;
  /** The share its gears pass on. */
  readonly keeps: number;
}
/** A part while it runs. */
export interface Running {
  /** Asking for it takes the place of the load that is set by hand. */
  shaft?: () => Shaft;
  mate?: Mate;
  stepMate?: StepMate;
  /** Told once, before it starts, what each of its pins is joined to. */
  meet?: (near: (pin: number) => { run: Running; pin: number }[]) => void;
  /** Terminals beyond the pins, used only inside the part. */
  inner?: number;
  stamp: (s: Stamps, view: View) => void;
  /** One of many alike whose output leads to the next one's input. When two would switch in the same instant, one is always a little sooner. */
  alone?: boolean;
  /** Would a switch inside the part change over at these voltages? The step is then cut short to find the moment. */
  flips?: (view: View, amps: ArrayLike<number>) => boolean;
  /** Keeps what the next step needs. */
  settle?: (view: View, amps: ArrayLike<number>) => void;
  /** Was this step too long for what went on inside the part? Above 1 it was longer than it should be. */
  rough?: (view: View) => number;
  /** The next moment something happens by the clock. */
  next?: (t: number) => number;
  /** The longest step, in seconds, in which what goes on inside can still be followed. */
  stride?: () => number;
  /** Heat made inside, in watts. Without this, all the power going in. */
  heat?: (view: View, amps: ArrayLike<number>) => number;
  limits?: (view: View, amps: ArrayLike<number>) => Limit[];
  read?: (view: View, amps: ArrayLike<number>) => Readings;
  /** What a screen or a row of lights shows. */
  show?: () => Shown | undefined;
  /** Changed settings, such as a pressed button. */
  change?: () => void;
  /** What a program makes each of a board's pins do. */
  tell?: (states: Uint8Array) => void;
  /** What it takes on top of the rest, in amps. */
  draw?: (amps: number) => void;
}

/** A program that runs on one of the parts, and works with the circuit through the pins of that part. */
export interface Brain {
  join: (host: BrainHost) => void;
  /** Works up to this moment. */
  run: (until: number) => void;
  /** How long the circuit may go on before the program wants to look at its pins again, in seconds. */
  readonly look: number;
  readonly time: number;
  /** Paused on a line. */
  readonly stopped: boolean;
}
export interface BrainHost {
  now: () => number;
  /** Brings the circuit up to this moment, so that its voltages are those of now. */
  catchUp: (t: number) => void;
  volts: (pin: number) => number;
  joined: (pin: number) => boolean;
  /** The voltage the chip itself runs on. */
  supply: () => number;
  tell: (states: Uint8Array) => void;
  /** What shares the wire of this pin, also what listens beyond a resistor on it. */
  near: (pin: number) => Near[];
  /** What the chip takes on top of the rest, in amps, as a radio does. */
  draw?: (amps: number) => void;
}

/** How a part warms up. Above `max` it stops working. */
export interface Thermal {
  /** Degrees hotter for each watt. */
  perWatt: number;
  /** Seconds to get most of the way there. */
  seconds: number;
  max: number;
}

export const ROOM_C = 25;
/** Joins everything very weakly, so a part with a loose end still has an answer. */
const LEAK = 1e-9;
const MIN_STEP = 1e-7;
const OPEN = -2;
const ZERO = -1;

/**
 * A part breaks at once when it gets this much of what it can take. Half a percent above its rating is still at its rating: no supply is set closer
 * than that, and where a supply leaves its current limit the answer here swings a few thousandths of a volt past what the supply is set to.
 */
export const BREAKS_PAST = 1.005;
/** A current has to last about this long, in seconds, to count as a pulse against a rating for a moment. */
const PULSE = 2e-5;
export interface Peak extends Limit {
  used: number;
  /** The most it was for a moment, where what is judged is what it was over a while. */
  top?: number;
  /** The most it was for longer than a spike of a few millionths of a second: what is held against `peak`. */
  sharp?: number;
  /** One with `warms`: the most its quick share came to, as a share of `max`. */
  burst?: number;
}
/** What a limit with `warms` has come to since the last `measure`. */
interface Warming {
  limit: Limit;
  /** The share of `max` it carried, times seconds; and what `max` was, times the seconds it was asked. */
  used: number;
  most: number;
  asked: number;
  /** Its quick share now, and the most that was. */
  quick: number;
  burst: number;
}
/** Shares that are there within this many seconds are followed burst by burst. The rest goes by the average. */
const QUICK = 1;
const keyOf = (limit: Limit) => (limit.pin === undefined ? limit.id : `${limit.id}:${limit.pin}`);
export interface Break {
  part: string;
  limit: string;
  now: number;
  max: number;
  t: number;
}

interface Held {
  part: CircuitPart;
  run: Running;
  /** Equation of each terminal; ZERO for the one all others are measured from, OPEN for a pin joined to nothing. */
  nodes: number[];
  pins: number;
  stamps: Stamps;
  amps: Float64Array;
  view: View;
  temp: number;
  thermal?: Thermal;
  broken: boolean;
  watts: number;
  peaks: Map<string, Peak>;
  slow: Map<string, number>;
  /** The same over a few hundred thousandths of a second, for what has a rating for a moment. */
  quick: Map<string, number>;
  warming: Map<string, Warming>;
  /** Since the start, whatever `measure` forgets: amp-seconds, joules, and the shares of what only counts once it has warmed something, times seconds. */
  allCharge: number;
  allJoules: number;
  allWarm: Map<string, number>;
  /** Most amps in any pin, over about a tenth of a second, and the most that ever was. */
  felt: number;
  feltMost: number;
  /** Watts over time, to work out how hot it would end up. */
  joules: number;
  /** Amp-seconds out of the first pin, for how fast a battery empties. */
  charge: number;
  seconds: number;
  /** Volts, amps and watts times time since the last look: a pulse too fast to see shows as its average. */
  seen: Float64Array;
  seenFor: number;
  /** Seconds since its limits were last looked at. */
  unjudged: number;
}

export interface PartState {
  volts: number[];
  amps: number[];
  watts: number;
  temp: number;
  broken: boolean;
  read: Readings;
  limits: Limit[];
  show?: Shown | "same";
}

export class Unsettled extends Error {}
/** More work than was allowed. */
/** Steps a program may go over before even that is too much. */
const FAR_OVER = 20000;
class Exhausted extends Error {}

const shown = ({ run, broken }: Held): { show?: Shown } => { const show = broken ? undefined : run.show?.(); return show ? { show } : {}; };

export class Sim {
  t = 0;
  readonly breaks: Break[] = [];
  /** Steps taken, to see whether it can keep up with real time. */
  steps = 0;
  private held: Held[] = [];
  private size = 0;
  private volts = new Float64Array(0);
  private before = new Float64Array(0);
  private start = new Float64Array(0);
  private guess = new Float64Array(0);
  private lastDt = 0;
  private dt = 1e-6;
  private fresh = true;
  private heading = new Float64Array(0);
  private A = new Float64Array(0);
  private B = new Float64Array(0);
  private X = new Float64Array(0);

  private readonly brains: Brain[] = [];
  private left = Infinity;
  private end = Infinity;
  private each?: (switched: boolean) => void;

  private graph?: Graph;
  private readonly apartOf = new Map<string, boolean>();
  constructor(private readonly circuit: Circuit, private readonly most = 0.02, brains: ReadonlyMap<string, Brain> = new Map(), private readonly judges = 0) {
    this.load(circuit);
    for (const [id, brain] of brains) this.employ(id, brain, circuit);
  }

  private employ(id: string, brain: Brain, circuit: Circuit) {
    const item = this.held.find((entry) => entry.part.id === id);
    const def = item && partDef(item.part.kind, circuit.own);
    if (!item?.run.tell || !def?.ports) return;
    const pins = def.pins(item.part);
    const place = (name: string) => pins.findIndex((pin) => pin.id === name);
    const at = def.ports.map(place);
    const [rail, ground] = [place(def.rail!), place(def.minus!)];
    const { view } = item;
    this.brains.push(brain);
    brain.join({
      now: () => this.t,
      catchUp: (t) => { if (t > this.t) this.advance(t); },
      volts: (n) => (item.broken ? 0 : view.v(at[n]) - view.v(ground)),
      joined: (n) => item.nodes[at[n]] !== OPEN,
      supply: () => (item.broken ? 0 : view.v(rail) - view.v(ground)),
      tell: (states) => {
        // What it did until now ends here, so this is the moment to see it, however short it was.
        this.each?.(true);
        item.run.tell!(states);
        this.fresh = true;
        this.dt = 1e-6;
      },
      near: (n) => this.near(item, at[n], ground),
      draw: (amps) => { this.each?.(true); item.run.draw?.(amps); this.fresh = true; this.dt = 1e-6; },
    });
  }
  /**
   * A module and the board that talks to it, with no minus in common. What is said between them is then not followed word by word:
   * the circuit works out what volts each end sees, and those mean nothing.
   */
  private lost(from: Held, end: Held): { apart?: true } {
    if (!isModule(end.run)) return {};
    const key = `${from.part.id} ${end.part.id}`;
    if (!this.apartOf.has(key)) this.apartOf.set(key, apart((this.graph ??= graphOf(this.circuit)), from.part.id, end.part.id));
    return this.apartOf.get(key) ? { apart: true } : {};
  }
  private near(from: Held, pin: number, ground: number): Near[] {
    const node = from.nodes[pin];
    if (node === OPEN) return [];
    const on = (wire: number, but: Held) => this.held.flatMap((other) => (other === but ? [] : other.nodes.flatMap((at, k) => (at === wire && k < other.pins ? [{ held: other, pin: k }] : []))));
    return on(node, from).flatMap(({ held, pin: k }): Near[] => {
      if (isShifter(held.run)) {
        const { run } = held;
        const other = run.shift.other(k);
        const wire = other === null ? OPEN : held.nodes[other];
        return [{ run, pin: k, ohms: 0 }, ...(wire < 0 ? [] : on(wire, held).map((end): Near => ({ run: end.held.run, pin: end.pin, ohms: end.held.part.kind === "resistor" ? end.held.part.values.ohms : 0, via: { shift: run.shift, pin: other! }, ...this.lost(from, end.held), ...(end.held.part.kind === "resistor" ? { far: () => { const at = end.held.nodes[1 - end.pin]; return (at >= 0 ? this.volts[at] : 0) - from.view.v(ground); } } : {}) })))];
      }
      if (held.part.kind !== "resistor") return [{ run: held.run, pin: k, ohms: 0, ...this.lost(from, held) }];
      const [far, ohms] = [held.nodes[1 - k], held.part.values.ohms];
      const beyond = on(far, held);
      const listens = beyond.length > 0 && beyond.every((end) => isModule(end.held.run) && end.held.run.spec.ins.includes(end.held.run.spec.pins[end.pin]) && !end.held.run.spec.outs?.includes(end.held.run.spec.pins[end.pin]));
      return [{ run: held.run, pin: k, ohms, far: () => (far >= 0 ? this.volts[far] : 0) - from.view.v(ground) }, ...(listens ? beyond.map((end) => ({ run: end.held.run, pin: end.pin, ohms, ...this.lost(from, end.held) })) : [])];
    });
  }

  private load(circuit: Circuit) {
    const { of, pins } = findNets(circuit);
    const zero = zeroNet(circuit, of);
    const at = pins.map((_, index) => (index === zero ? ZERO : this.size + index - (zero >= 0 && index > zero ? 1 : 0)));
    this.size = pins.length - (zero >= 0 ? 1 : 0);
    for (const part of structuredClone(circuit.parts)) {
      const def = partDef(part.kind, circuit.own);
      if (!def) continue;
      const names = def.pins(part);
      const nodes = names.map((pin) => {
        const net = of.get(`${part.id}.${pin.id}`);
        // A loose pin on a small part has a voltage worth showing. On a big chip it would only slow things down.
        // Everything a chip does is measured from its minus pin, so that one always counts.
        return net !== undefined ? at[net] : names.length > 8 && pin.id !== def.rail && pin.id !== def.minus ? OPEN : this.size++;
      });
      const run = def.run(part);
      for (let i = 0; i < (run.inner ?? 0); i += 1) nodes.push(this.size++);
      const base = names.findIndex((pin) => pin.id === def.minus);
      this.held.push({
        part, run, felt: 0, feltMost: 0, nodes, pins: names.length, stamps: new Stamps(), amps: new Float64Array(nodes.length), temp: ROOM_C, thermal: def.thermal?.(part), broken: false, watts: 0,
        peaks: new Map(), slow: new Map(), quick: new Map(), warming: new Map(), allCharge: 0, allJoules: 0, allWarm: new Map(), joules: 0, charge: 0, seconds: 0, seen: new Float64Array(names.length * 2 + 1), seenFor: 0, unjudged: 0,
        view: { t: 0, dt: this.dt, before: 0, v: (k) => {
          const node = nodes[k];
          if (node >= 0) return this.volts[node];
          // A pin of a chip that is joined to nothing sits at the chip's own minus, wherever that is.
          return node === OPEN && nodes[base] >= 0 ? this.volts[nodes[base]] : 0;
        }, joined: (k) => nodes[k] !== OPEN },
      });
    }
    for (const { run, nodes } of this.held) run.meet?.((pin) => this.held.flatMap((other) => other.nodes.flatMap((node, k) => (node === nodes[pin] && other.run !== run ? [{ run: other.run, pin: k }] : []))));
    this.order();
    this.volts = new Float64Array(this.size);
    this.before = new Float64Array(this.size);
    this.start = new Float64Array(this.size);
    this.guess = new Float64Array(this.size);
    this.heading = new Float64Array(this.size);
    this.A = new Float64Array(this.size * this.size);
    this.B = new Float64Array(this.size);
    this.X = new Float64Array(this.size);
  }

  /** Numbers the equations so that those that touch the fewest others are worked away first. That leaves far less to work out. */
  private order() {
    const near = Array.from({ length: this.size }, () => new Set<number>());
    for (const { nodes } of this.held) for (const a of nodes) for (const b of nodes) if (a >= 0 && b >= 0 && a !== b) near[a].add(b);
    const place = new Int32Array(this.size).fill(-1);
    for (let k = 0; k < this.size; k += 1) {
      let best = -1;
      for (let i = 0; i < this.size; i += 1) if (place[i] < 0 && (best < 0 || near[i].size < near[best].size)) best = i;
      place[best] = k;
      for (const a of near[best]) {
        near[a].delete(best);
        for (const b of near[best]) if (a !== b) near[a].add(b);
      }
    }
    for (const { nodes } of this.held) nodes.forEach((node, k) => { if (node >= 0) nodes[k] = place[node]; });
  }

  /** New settings for the same wiring: a pressed button or a turned knob. */
  update(circuit: Circuit) {
    const next = new Map(circuit.parts.map((part) => [part.id, part]));
    for (const item of this.held) {
      const now = next.get(item.part.id);
      if (!now) continue;
      // The running part reads its settings from this same object.
      Object.assign(item.part.values, now.values);
      Object.assign(item.part.options, now.options);
      item.run.change?.();
    }
    this.fresh = true;
    this.dt = 1e-6;
  }

  shaft(id: string): Shaft | undefined { return this.held.find((item) => item.part.id === id)?.run.shaft?.(); }
  /** What a sensor sees now. Unlike `update` this is for many times a second, as things around it move. */
  sense(id: string, values: Record<string, number>, options: Record<string, string> = {}, moves?: readonly number[]) {
    const item = this.held.find((entry) => entry.part.id === id);
    if (!item) return;
    Object.assign(item.part.values, values);
    if (moves) item.part.moves = moves;
    if (!Object.entries(options).some(([key, value]) => item.part.options[key] !== value)) return;
    Object.assign(item.part.options, options);
    item.run.change?.();
    this.fresh = true;
    this.dt = 1e-6;
  }

  /**
   * Some circuits, such as two transistors that switch each other off, tip over from one state to another so fast that no step can follow.
   * What sets the pace then is the little charge that every wire and leg holds. So with the clock stopped, each net is given
   * such a charge, and the circuit slides from where it was to where it comes to rest.
   */
  private edge: -1 | 0 | 1 = 1;
  private creep(dt: number, begin: Float64Array): boolean {
    const { volts } = this;
    const from = new Float64Array(begin);
    // A nudge, as noise gives, for one that stands balanced on the edge.
    for (let i = 0; i < this.size; i += 1) from[i] += 1e-3 * (((i * 7) % 5) - 2);
    volts.set(from);
    let hold = 0.1;
    for (let round = 0; round < 600; round += 1) {
      // Held less firmly than it tips, it would only be balanced once more.
      if (!this.solve(dt, hold, from) || this.edge < 0) {
        hold *= 4;
        if (hold > 1e6) return false;
        volts.set(from);
        continue;
      }
      let moved = 0;
      for (let i = 0; i < this.size; i += 1) moved = Math.max(moved, Math.abs(volts[i] - from[i]));
      from.set(volts);
      if (moved < 0.3) hold /= moved < 0.05 ? 3 : 1.5;
      if (hold > 1e-7) continue;
      if (this.solve(dt)) return true;
      volts.set(from);
      return false;
    }
    return false;
  }

  /** One round of Newton's method after another until nothing moves. Leaves the answer in `volts`. `hold` ties every net to where it was. */
  private solve(dt: number, hold = 0, from?: Float64Array): boolean {
    const { size: n, A, B, X, volts } = this;
    const { heading } = this;
    for (let round = 0; round < 120; round += 1) {
      A.fill(0);
      B.fill(0);
      for (let i = 0; i < n; i += 1) A[i * n + i] = LEAK;
      // Never all alike: otherwise two equal halves would stay balanced on the edge for ever.
      if (from) for (let i = 0; i < n; i += 1) { const tie = hold * (1 + 0.1 * (i % 7)); A[i * n + i] += tie; B[i] += tie * from[i]; }
      let moving = false;
      for (const item of this.held) {
        if (item.broken) continue;
        item.view.t = this.t + dt;
        item.view.dt = dt;
        item.view.before = this.fresh ? 0 : this.lastDt;
        item.stamps.clear();
        item.run.stamp(item.stamps, item.view);
        moving ||= item.stamps.moving;
        const { list } = item.stamps;
        for (let k = 0; k < list.length; k += 6) {
          const kind = list[k];
          const a = item.nodes[list[k + 1]];
          const b = item.nodes[list[k + 2]];
          const x = list[k + 5];
          // Nothing can flow in or out of a pin that is joined to nothing.
          if (a === OPEN || b === OPEN) continue;
          if (kind === I) {
            if (a >= 0) B[a] -= x;
            if (b >= 0) B[b] += x;
          } else {
            const c = kind === G ? a : item.nodes[list[k + 3]];
            const d = kind === G ? b : item.nodes[list[k + 4]];
            if (a >= 0 && c >= 0) A[a * n + c] += x;
            if (a >= 0 && d >= 0) A[a * n + d] -= x;
            if (b >= 0 && c >= 0) A[b * n + c] -= x;
            if (b >= 0 && d >= 0) A[b * n + d] += x;
          }
        }
      }
      this.edge = eliminate(A, B, X, n);
      if (!this.edge) return false;
      let worst = 0;
      let moved = 0;
      let same = 0;
      for (let i = 0; i < n; i += 1) {
        const change = Math.abs(X[i] - volts[i]);
        same += (X[i] - volts[i]) * heading[i];
        heading[i] = X[i] - volts[i];
        if (!Number.isFinite(change)) return false;
        worst = Math.max(worst, change / (5e-5 + 2e-5 * Math.abs(X[i])));
        moved = Math.max(moved, change);
      }
      // Late rounds take smaller strides, which settles pairs of parts that push each other back and forth.
      // Unless it goes the same way every time: then it is only a long way off, and small strides would keep it from ever getting there.
      const stride = round < 15 || (same > 0 && moved < 1) ? 1 : round < 40 ? 0.5 : 0.2;
      for (let i = 0; i < n; i += 1) volts[i] += stride * (X[i] - volts[i]);
      // The guess carried on from the last step: when the first round already agrees with it, it is the answer.
      if (worst < 1 && !moving) {
        volts.set(X);
        return true;
      }
      if (moved === 0 && !moving) return true;
    }
    return false;
  }

  private flows(item: Held) {
    item.amps.fill(0);
    if (item.broken) return;
    const { list } = item.stamps;
    const { v } = item.view;
    for (let k = 0; k < list.length; k += 6) {
      const kind = list[k];
      const a = list[k + 1];
      const b = list[k + 2];
      const x = list[k + 5];
      if (item.nodes[a] === OPEN || item.nodes[b] === OPEN) continue;
      const amps = kind === I ? x : kind === G ? x * (v(a) - v(b)) : x * (v(list[k + 3]) - v(list[k + 4]));
      item.amps[a] += amps;
      item.amps[b] -= amps;
    }
  }

  /** Takes one step of its own choosing, never past `until`. */
  step(until: number) {
    let dt = Math.min(this.dt, this.most, until - this.t);
    let event = false;
    for (const item of this.held) if (!item.broken && item.run.next) {
      const wait = item.run.next(this.t) - this.t;
      if (wait > MIN_STEP / 10 && wait <= dt) {
        dt = wait;
        event = true;
      }
    }
    for (const item of this.held) if (!item.broken && item.run.stride) dt = Math.min(dt, Math.max(MIN_STEP, item.run.stride()));
    const { start, guess } = this;
    start.set(this.volts);
    for (;;) {
      // The first guess carries on in a straight line.
      const slope = this.fresh || !this.lastDt ? 0 : dt / this.lastDt;
      for (let i = 0; i < this.size; i += 1) this.volts[i] = start[i] + slope * (start[i] - this.before[i]);
      guess.set(this.volts);
      let good = this.solve(dt);
      if (!good) {
        this.volts.set(start);
        good = this.solve(dt);
      }
      const small = dt <= MIN_STEP * 1.01;
      if (!good && small) good = this.creep(dt, start);
      else if (good && this.edge < 0) {
        // The equations are met, but the least noise would tip it over.
        const found = new Float64Array(this.volts);
        if (!this.creep(dt, found)) {
          this.volts.set(found);
          this.solve(dt);
        }
      }
      if (!good) {
        if (small) throw new Unsettled("no answer");
        dt = Math.max(MIN_STEP, dt / 8);
        continue;
      }
      for (const item of this.held) this.flows(item);
      if (!small && this.held.some((item) => !item.broken && item.run.flips?.(item.view, item.amps))) {
        dt = Math.max(MIN_STEP, dt / 6);
        continue;
      }
      let off = 0;
      if (!this.fresh) for (let i = 0; i < this.size; i += 1) off = Math.max(off, Math.abs(this.volts[i] - guess[i]) / (0.02 + 0.01 * Math.abs(this.volts[i])));
      let rough = 0;
      for (const item of this.held) if (!item.broken && item.run.rough) rough = Math.max(rough, item.run.rough(item.view));
      off = Math.max(off, rough);
      if (off > 2 && !small) {
        dt = Math.max(MIN_STEP, dt / (off > 20 ? 6 : 2));
        continue;
      }
      this.before.set(start);
      this.lastDt = dt;
      // Nearly still: the next step can be much longer. It is checked against its guess all the same.
      this.dt = Math.min(this.most, dt * (!this.fresh && off < 0.02 ? 10 : off < 0.1 ? 3 : off < 0.3 ? 2 : off < 1 ? 1.3 : 0.8));
      // More than about twice as long, and the next step could not look back.
      if (rough > 0.05) this.dt = Math.min(this.dt, 2 * dt);
      break;
    }
    // Something switches by the clock now: what came before says nothing about what comes next.
    this.fresh = event;
    if (event) this.dt = Math.min(this.dt, 2e-5);
    this.t += dt;
    this.steps += 1;
    clock.steps += 1;
    this.switched = false;
    for (const item of this.held) this.finish(item, dt);
  }

  private switched = false;
  private finish(item: Held, dt: number) {
    if (item.broken) {
      item.temp += (ROOM_C - item.temp) * (1 - Math.exp(-dt / (item.thermal?.seconds ?? 5)));
      return;
    }
    const { run, view, amps } = item;
    const flips = run.flips?.(view, amps) ?? false;
    if (flips) {
      this.fresh = true;
      this.dt = 1e-6;
    }
    const waits = flips && run.alone && this.switched;
    if (flips && run.alone) this.switched = true;
    item.watts = run.heat ? run.heat(view, amps) : power(item);
    item.joules += item.watts * dt;
    item.seconds += dt;
    item.charge -= amps[0] * dt;
    item.allCharge -= amps[0] * dt;
    item.allJoules += item.watts * dt;
    for (let k = 0; k < item.pins; k += 1) {
      item.seen[k] += view.v(k) * dt;
      item.seen[item.pins + k] += amps[k] * dt;
    }
    // Eyes and ears take in about a tenth of a second at a time.
    const fade = 1 - Math.exp(-dt / 0.1);
    let flow = 0;
    for (let k = 0; k < item.pins; k += 1) flow = Math.max(flow, Math.abs(amps[k]));
    item.felt += (flow - item.felt) * fade;
    item.feltMost = Math.max(item.feltMost, item.felt);
    item.seen[item.pins * 2] += item.watts * dt;
    item.seenFor += dt;
    if (item.thermal) {
      const goal = ROOM_C + Math.max(0, item.watts) * item.thermal.perWatt;
      item.temp += (goal - item.temp) * (1 - Math.exp(-dt / item.thermal.seconds));
    }
    // For something that runs for long, what each part can take is only looked at every so often and at every change.
    item.unjudged += dt;
    if (item.unjudged < this.judges && !this.fresh) {
      run.settle?.(view, amps);
      return;
    }
    const faded = 1 - Math.exp(-item.unjudged / 0.1);
    // A spike while something charges lasts a millionth of a second or less and is no pulse; one switching round of a dimmed pin lasts a thousandth.
    const brief = 1 - Math.exp(-item.unjudged / PULSE);
    const soon = 1 - Math.exp(-item.unjudged / 0.01);
    // Every pulse of too many volts does its harm, so what was seen on a pin hardly fades while the pin is low again.
    const lasts = 1 - Math.exp(-item.unjudged / 1);
    const onPin = (id: string) => /^pin(Volts|Below)/.test(id);
    const passed = item.unjudged;
    item.unjudged = 0;
    for (const warm of item.warming.values()) warm.quick *= Math.exp(-passed / quickly(warm.limit)[1]);
    const judged = new Set<string>();
    for (const limit of run.limits?.(view, amps) ?? []) {
      const id = keyOf(limit);
      if (limit.warms) {
        const used = limit.now / limit.max;
        const warm = item.warming.get(id) ?? { limit, used: 0, most: 0, asked: 0, quick: 0, burst: 0 };
        warm.limit = limit;
        warm.used += used * passed;
        item.allWarm.set(id, (item.allWarm.get(id) ?? 0) + used * passed);
        warm.most += limit.max * passed;
        warm.asked += passed;
        const [share, lasts] = quickly(limit);
        warm.quick += used * share * (1 - Math.exp(-passed / lasts));
        warm.burst = Math.max(warm.burst, warm.quick);
        item.warming.set(id, warm);
        continue;
      }
      // Current is judged over a tenth of a second: a pulse is not a load. Volts count at once, and on a chip's pin after a hundredth.
      let now = limit.now;
      if (!limit.breaks && onPin(limit.id)) {
        // What a pin stands can hang on the supply of its chip, and that can sink within the hundredth. So it is the share of what it stands that is followed,
        // or the volts of a moment ago would be held against a supply that has given way since: a pin that was never above its supply would seem to be.
        const [old, part] = [item.slow.get(id) ?? 0, limit.now / limit.max];
        const share = old + (part - old) * (part > old ? soon : lasts);
        item.slow.set(id, share);
        judged.add(id);
        now = share * limit.max;
      } else if (!limit.breaks) {
        const old = item.slow.get(id) ?? 0;
        now = old + (limit.now - old) * faded;
        item.slow.set(id, now);
        judged.add(id);
      }
      const used = now / limit.max;
      const peak = item.peaks.get(id);
      const top = limit.breaks ? undefined : Math.max(peak?.top ?? 0, limit.now);
      let sharp: number | undefined;
      if (limit.peak !== undefined && !limit.breaks) {
        const old = item.quick.get(id) ?? 0;
        const quick = old + (limit.now - old) * brief;
        item.quick.set(id, quick);
        sharp = Math.max(peak?.sharp ?? 0, quick);
      }
      if (!peak || used > peak.used) item.peaks.set(id, { ...limit, now, used, ...(top === undefined ? {} : { top }), ...(sharp === undefined ? {} : { sharp }) });
      else { if (top !== undefined) peak.top = top; if (sharp !== undefined) peak.sharp = sharp; }
      if (limit.breaks && used > BREAKS_PAST) this.destroy(item, limit.id, limit.now, limit.max);
    }
    // What is over for now counts for less and less.
    for (const [id, old] of item.slow) if (!judged.has(id)) item.slow.set(id, old * (1 - (onPin(id) ? lasts : faded)));
    for (const [id, old] of item.quick) if (!judged.has(id)) item.quick.set(id, old * (1 - brief));
    if (item.thermal && item.temp > item.thermal.max) this.destroy(item, "heat", item.temp, item.thermal.max);
    if (!item.broken && !waits) run.settle?.(view, amps);
  }

  private destroy(item: Held, limit: string, now: number, max: number) {
    if (item.broken) return;
    item.broken = true;
    item.watts = 0;
    item.amps.fill(0);
    this.breaks.push({ part: item.part.id, limit, now, max, t: this.t });
    this.fresh = true;
    this.dt = 1e-6;
  }

  /** Runs to a moment in time. Gives up, and says so, after too much work. `each` is told of every step, and whether something switched in it. */
  run(until: number, budget = Infinity, each?: (switched: boolean) => void, end = Infinity): boolean {
    [this.left, this.each, this.end] = [budget, each, end];
    try {
      if (!this.brains.length) this.advance(until);
      // Programs go first, a little at a time, and the circuit follows. Whenever a pin changes or is looked at, it catches up at once.
      while (this.t < until - 1e-12) {
        let goal = until;
        for (const brain of this.brains) goal = Math.min(goal, this.t + (this.brains.length > 1 ? Math.min(1e-4, brain.look) : brain.look));
        // A program is never cut off in the middle of what it does with a pin: it would do half of it twice.
        this.inside = true;
        for (const brain of this.brains) brain.run(goal);
        this.inside = false;
        const stopped = this.brains.find((brain) => brain.stopped);
        if (stopped) {
          if (stopped.time > this.t) this.advance(stopped.time);
          return true;
        }
        this.advance(goal);
        if (clock.now() > end) return false;
      }
      return true;
    } catch (error) {
      this.inside = false;
      if (error instanceof Exhausted) return false;
      throw error;
    }
  }
  private inside = false;
  private advance(until: number) {
    while (this.t < until - 1e-12) {
      if (this.left <= (this.inside ? -FAR_OVER : 0) || (this.steps % 64 === 0 && clock.now() > this.end + (this.inside ? 1500 : 0))) throw new Exhausted();
      this.step(until);
      this.each?.(this.fresh);
      this.left -= 1;
    }
  }

  /** Forgets the peaks and averages so far, so a new stretch can be measured. Too many volts on a chip's pin do harm at any moment, so those stay. */
  measure() {
    for (const item of this.held) {
      for (const id of item.peaks.keys()) if (!/^pin(Volts|Below)/.test(id)) item.peaks.delete(id);
      item.warming.clear();
      item.joules = 0;
      item.charge = 0;
      item.seconds = 0;
    }
  }

  state(id: string): PartState | undefined {
    const item = this.held.find((entry) => entry.part.id === id);
    if (!item) return undefined;
    const volts = Array.from({ length: item.pins }, (_, k) => item.view.v(k));
    return {
      volts, amps: [...item.amps.subarray(0, item.pins)], watts: item.watts, temp: item.temp, broken: item.broken,
      read: item.broken ? {} : item.run.read?.(item.view, item.amps) ?? {}, limits: item.broken ? [] : item.run.limits?.(item.view, item.amps) ?? [], ...shown(item),
    };
  }

  /** Like `state` for every part, but averaged over the time since the last look. */
  glance(): Record<string, PartState> {
    return Object.fromEntries(this.held.map((item) => {
      const { pins, seen, seenFor, broken, run } = item;
      const mean = seenFor > 0 && !broken ? seen.map((sum) => sum / seenFor) : null;
      const volts = Array.from({ length: pins }, (_, k) => mean?.[k] ?? item.view.v(k));
      const amps = Array.from({ length: pins }, (_, k) => mean?.[pins + k] ?? item.amps[k]);
      seen.fill(0);
      item.seenFor = 0;
      return [item.part.id, { volts, amps, watts: mean?.[pins * 2] ?? item.watts, temp: item.temp, broken, read: broken ? {} : run.read?.({ ...item.view, v: (k) => volts[k] ?? item.view.v(k) }, amps) ?? {}, limits: [], ...shown(item) }];
    }));
  }

  peaks(id: string): Peak[] {
    const item = this.held.find((entry) => entry.part.id === id);
    if (!item) return [];
    // What only counts once it has warmed something: the average since `measure`, and the worst burst on top of it as far as that is there by then.
    const warm = [...item.warming.values()].map(({ limit, used, most, asked, burst }): Peak => {
      const mean = item.seconds > 0 ? used / item.seconds : 0;
      const all = Math.max(mean, (1 - quickly(limit)[0]) * mean + burst);
      const max = most / asked;
      return { ...limit, max, now: all * max, used: all, burst };
    });
    return [...item.peaks.values(), ...warm];
  }

  /** Where the temperature is heading if things go on as they were since `measure`. */
  finalTemp(id: string): { temp: number; max: number } | null {
    const item = this.held.find((entry) => entry.part.id === id);
    if (!item?.thermal || !item.seconds) return null;
    return { temp: Math.max(item.temp, ROOM_C + (item.joules / item.seconds) * item.thermal.perWatt), max: item.thermal.max };
  }

  /** How fast this part warms up and how much, for one that can get too hot. */
  thermal(id: string) { return this.held.find((entry) => entry.part.id === id)?.thermal ?? null; }
  /** What went through every part since the start, as `part|what`: q is amp-seconds out of its first pin and j is joules. */
  sums(): Map<string, number> {
    const out = new Map<string, number>();
    for (const { part, allCharge, allJoules, allWarm } of this.held) {
      out.set(`${part.id}|q`, allCharge).set(`${part.id}|j`, allJoules);
      for (const [key, sum] of allWarm) out.set(`${part.id}|${key}`, sum);
    }
    return out;
  }

  /** The most current that lasted long enough to be seen or heard, in any of its pins. */
  felt(id: string): number { return this.held.find((entry) => entry.part.id === id)?.feltMost ?? 0; }

  /** Average amps out of the first pin since `measure`. */
  average(id: string): number {
    const item = this.held.find((entry) => entry.part.id === id);
    return item?.seconds ? item.charge / item.seconds : 0;
  }

  get ids(): string[] {
    return this.held.map((item) => item.part.id);
  }
}

/** The quick share of a limit that warms something, and the seconds it takes. */
const quickly = (limit: Limit) => limit.warms!.find(([, seconds]) => seconds <= QUICK) ?? [0, 1];

const power = (item: Held): number => {
  let watts = 0;
  for (let k = 0; k < item.nodes.length; k += 1) watts += item.view.v(k) * item.amps[k];
  return Math.max(0, watts);
};

/** Measure from the minus side of the supply with the most joined to it, as a person would. */
function zeroNet(circuit: Circuit, of: Map<string, number>): number {
  let [best, most] = [-1, 0];
  const count = new Map<number, number>();
  for (const net of of.values()) count.set(net, (count.get(net) ?? 0) + 1);
  for (const part of circuit.parts) {
    const def = partDef(part.kind, circuit.own);
    // A board has several ground pins, and any of them will do.
    for (const pin of def?.minus ? def.pins(part) : []) {
      const net = pin.role === "minus" ? of.get(`${part.id}.${pin.id}`) : undefined;
      if (net !== undefined && count.get(net)! > most) [best, most] = [net, count.get(net)!];
    }
  }
  return best;
}

/**
 * Gauss elimination. It keeps to the given order unless a pivot is much smaller than another in its column, and passes over
 * everything that is zero, which is most of it. False when there is no single answer.
 */
let filled = new Int32Array(64);
/** Gives 0 when there is no answer. Otherwise the sign tells whether the answer is one it would stay at (1) or a balance on the edge (-1). */
function eliminate(A: Float64Array, B: Float64Array, X: Float64Array, n: number): -1 | 0 | 1 {
  let sign: -1 | 1 = 1;
  if (filled.length < n) filled = new Int32Array(n * 2);
  const columns = filled;
  for (let p = 0; p < n; p += 1) {
    let best = p;
    let most = Math.abs(A[p * n + p]);
    const own = most;
    for (let r = p + 1, at = r * n + p; r < n; r += 1, at += n) {
      const size = Math.abs(A[at]);
      if (size > most) {
        most = size;
        best = r;
      }
    }
    if (!(most >= 1e-14)) return 0;
    if (own >= most * 0.1) best = p;
    const row = p * n;
    if (best !== p) {
      sign = sign > 0 ? -1 : 1;
      for (let c = p, from = best * n; c < n; c += 1) {
        const held = A[row + c];
        A[row + c] = A[from + c];
        A[from + c] = held;
      }
      const held = B[p];
      B[p] = B[best];
      B[best] = held;
    }
    const pivot = A[row + p];
    if (pivot < 0) sign = sign > 0 ? -1 : 1;
    let count = 0;
    for (let c = p + 1; c < n; c += 1) if (A[row + c] !== 0) columns[count++] = c;
    for (let r = p + 1; r < n; r += 1) {
      const to = r * n;
      if (A[to + p] === 0) continue;
      const f = A[to + p] / pivot;
      for (let k = 0; k < count; k += 1) A[to + columns[k]] -= f * A[row + columns[k]];
      B[r] -= f * B[p];
    }
  }
  for (let r = n - 1; r >= 0; r -= 1) {
    let sum = B[r];
    for (let c = r + 1, row = r * n; c < n; c += 1) sum -= A[row + c] * X[c];
    X[r] = sum / A[r * n + r];
  }
  return sign;
}
