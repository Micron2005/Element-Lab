import type { Limit, Mate, Running, StepMate, Stamps, View } from "./engine";
import { Awake, Coil, halfBridge, Inputs, ServoDrive, signals, sink, supply } from "./models";
import type { CircuitPart, OwnBehaviour } from "./types";

/**
 * Motors and actuators described by their own numbers: resistance, how strongly they pull for each amp, what turns inside,
 * and what they have to turn or move. All sums are in metres, radians, newtons and kilograms.
 */
export const MOVES = ["turns", "three", "steps", "slides", "flips", "voice", "swings", "holds", "servo", "travels", "warms"] as const satisfies readonly OwnBehaviour[];
export type Moves = (typeof MOVES)[number];
export const isMove = (behaviour: OwnBehaviour): behaviour is Moves => (MOVES as readonly string[]).includes(behaviour);

const DEG = Math.PI / 180;
/** What a controller that goes round with a three-wire motor takes from its supply, for one amp of peak in each wire: √3/2. */
export const PER_WIRE = Math.sqrt(3) / 2;
/** g·cm² in kg·m². */
const GCM = 1e-7;

/** Something with weight that friction holds back and stops keep in. */
export class Body {
  at = 0;
  speed = 0;
  /** Held by friction right now, or by a stop. */
  get still() { return this.speed === 0; }
  constructor(private readonly mass: () => number, private readonly ends?: [low: number, high: number]) {}
  /** `quick` is how fast it can swing by itself, in radians a second: the time is cut into pieces that are short beside that. */
  go(dt: number, push: (at: number) => number, grip: number, quick = 0) {
    const pieces = Math.min(500, Math.max(1, Math.ceil(dt * quick * 6)));
    const h = dt / pieces;
    const mass = this.mass();
    for (let k = 0; k < pieces; k += 1) {
      const force = push(this.at);
      if (this.speed === 0) {
        if (Math.abs(force) <= grip) return;
        this.speed = (h / mass) * (force - Math.sign(force) * grip);
      } else {
        const next = this.speed + (h / mass) * (force - Math.sign(this.speed) * grip);
        this.speed = next * this.speed < 0 && Math.abs(force) <= grip ? 0 : next;
      }
      this.at += this.speed * h;
      if (this.ends && (this.at < this.ends[0] || this.at > this.ends[1])) {
        this.at = Math.min(this.ends[1], Math.max(this.ends[0], this.at));
        this.speed = 0;
      }
    }
  }
}

type Numbers = (key: string) => number;
const now = (part: CircuitPart) => ({ load: () => part.values.against ?? 0, jam: () => part.options.jam === "yes", weighs: () => part.options.pull === "weighs" });

/** The most of it, as a share of what one coil gives at its usual current. Together with what turns inside it was set by the Motors page: see round16.test.ts. */
const LOSES = 0.94;

/** One or more coils that turn a shaft. `each` says how strongly each coil turns it at an angle, in newton metres for an amp. */
function turner(part: CircuitPart, num: Numbers, coils: { ends: [number, number]; each: (at: number) => number }[], kind: "turns" | "three" | "steps"): Running {
  const { load, jam, weighs } = now(part);
  const [gear, keeps] = [num("gear") || 1, (num("keeps") || 100) / 100];
  const mass = () => (num("inertia") + num("loadInertia") / gear ** 2) * GCM;
  const body = new Body(mass);
  const wires = coils.map(() => new Coil(() => num("ohms"), () => num("henry")));
  const most = kind === "steps" ? Math.max(1, num("steps") / 4) : kind === "three" ? num("poles") / 2 : 0;
  /** Friction at the motor's own shaft, and a weight that always pulls the same way. */
  /**
   * What its iron and its gears take the more of the faster it goes, for a stepper whose maker says how fast it turns with nothing on it: by then they take
   * all it has. How they get there is the force at speed that the Motors page reckons for such a motor (a 28BYJ-48: 94 % of it left at a fifth of
   * that speed, 64 % at a third, 16 % at two thirds). It goes by how fast it turns over some steps, and not by each little jump.
   */
  let pace = 0;
  const top = kind === "steps" ? num("top") * (Math.PI / 30) * gear : 0;
  const lags = () => { if (!(top > 0) || pace <= 0) return 0; const x = pace / top; return LOSES * num("each") * num("amps") * ((1 - 0.07 * Math.min(1.2, x) ** 4) / (1 + (0.305 / x) ** 4) + 5 * Math.max(0, x - 1.15)); };
  const grip = () => num("rub") + lags() + (load() / gear) * (weighs() ? Math.max(0, 1 / keeps - 1) : 1 / keeps);
  const weight = () => (weighs() ? load() / gear : 0);
  const drop = num("drop");
  const small = Math.max(1e-6, (0.03 * num("maxVolts")) / num("ohms"));
  const terms = (dt: number, k: number): [push: number, ohms: number] => {
    // Brushes take a nearly steady voltage, whichever way the current goes.
    const amps = wires[k].amps;
    const brush: [number, number] = !drop ? [0, 0] : Math.abs(amps) < small ? [0, drop / small] : [Math.sign(amps) * drop, 0];
    if (jam() || body.still) return brush;
    const e = coils[k].each(body.at);
    const slowed = body.speed - (dt / mass()) * (Math.sign(body.speed) * grip() + weight());
    return [brush[0] + e * slowed, brush[1] + (dt * e * e) / mass()];
  };
  let [rpm, turned, slips, target, last, lit] = [0, 0, 0, 0, 0, false];
  let [did, settled, speeding, before, looked] = [0, 0, 0, 0, 0];
  /** How far its own coils took it, in radians at the motor, and how far it went at all, whichever way and whatever turned it. */
  let [drove, went] = [0, 0];
  /** Which way the field of coils that take turns last went round, and when. */
  let [field, fieldAt] = [0, -1];
  const pulls = () => wires.reduce((sum, wire, k) => sum + coils[k].each(body.at) * wire.amps, 0);
  const swift = () => Math.sqrt((most * Math.hypot(...wires.map((wire) => wire.amps)) * (num("each") || 1e-9)) / mass());
  /** Amps from a driver that goes round with it by itself, or null while it is fed through its wires. */
  let led: { amps: number; volts: number } | null = null;
  const PAIR = 1.654;
  /** The peak in each wire for one amp that such a driver takes from its supply. Makers count that peak, and so do the limits and reads of this part. */
  const peak = (amps: number) => Math.abs(amps) / PER_WIRE;
  const mate: Mate = {
    against: (dt) => {
      const k = PAIR * num("each");
      const free = jam() || body.still;
      return [free ? 0 : k * (body.speed - (dt / mass()) * (Math.sign(body.speed) * grip() + weight())), 2 * num("ohms") + (free ? 0 : (dt * k * k) / mass())];
    },
    turn: (amps, volts, { dt, t }) => {
      led = { amps, volts };
      const was = body.at;
      if (jam()) body.speed = 0;
      else { const force = PAIR * num("each") * amps - weight(); body.go(dt, () => force, grip()); }
      seen(body.at - was, dt, t, 0.01, amps);
    },
  };
  /** Moves on what turns, now that the current in each coil is known. */
  const move = (view: View) => {
    const { dt } = view;
    const was = body.at;
    if (top > 0) pace += (Math.abs(body.speed) - pace) * (1 - Math.exp(-dt / 0.01));
    // Which way its coils push it now. Coils that take turns pull it towards where they point: ahead of the magnets or behind them.
    // Coils that take turns drive it the way their field goes round. Where they point against where the magnets stand says nothing of that:
    // the two are counted from where they were when the current came on, and a field that stands still holds it and takes it nowhere.
    const pushed = !most ? pulls() : lit && view.t - fieldAt < 0.1 ? field : 0;
    if (jam()) body.speed = 0;
    else if (!most) { const force = pulls() - weight(); body.go(dt, () => force, grip()); }
    else body.go(dt, (at) => wires.reduce((sum, wire, k) => sum + coils[k].each(at) * wire.amps, 0) - weight(), grip(), swift());
    seen(body.at - was, dt, view.t, most ? 0.06 : 0.002, pushed);
    if (!most) return;
    // Where the coils point, against where the magnets are. A whole round apart, and it has lost its place.
    const [x, y] = kind === "steps" ? [wires[0].amps, wires[1].amps] : [wires[0].amps, (wires[1].amps - wires[2].amps) / Math.sqrt(3)];
    if (Math.hypot(x, y) < 0.02 * (num("maxVolts") / num("ohms")) && Math.hypot(x, y) < 0.2 * (num("amps") || 1)) { lit = false; return; }
    const angle = Math.atan2(y, x);
    if (!lit) { target = body.at * most; last = angle; lit = true; return; }
    const step = ((angle - last + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    target += step;
    if (Math.abs(step) > 1e-9) [field, fieldAt] = [Math.sign(step), view.t];
    last = angle;
    if (Math.abs(target - body.at * most) > 2.2 * Math.PI) { slips += 1; target = body.at * most; }
  };
  let stepped = false;
  /** While the current in a coil of a stepper that is held still is changing over: a step longer than the coil takes for that makes it shoot past what the volts can drive through it. */
  let [swings, held] = [false, [0, 0]];
  const coilTime = () => (swings && jam() ? (0.5 * num("henry")) / num("ohms") : Infinity);
  const stepMate: StepMate = {
    against: (k, dt) => { const [push, ohms] = terms(dt, k); return [push, num("ohms") + ohms, num("henry"), wires[k].amps]; },
    turn: (amps, view) => { stepped = true; amps.forEach((now, k) => { wires[k].hold(now); }); move(view); },
  };
  /**
   * What an onlooker notes: how fast, how far, and whether that still changes. `pushed` has the sign of the way its coils push it.
   * It did something once its coils took it a little way. A weight that drags it round against them, or with no current in them, is not that.
   */
  const seen = (way: number, dt: number, t: number, slow: number, pushed: number) => {
    turned += way;
    went += Math.abs(way);
    if (way * pushed > 0) drove += way;
    // From how far it went, not from its speed at the end: a stepper jerks along, and would be caught at the same moment of every jerk.
    if (dt > 0) rpm += (((way / dt) * 30) / Math.PI / gear - rpm) * (1 - Math.exp(-dt / slow));
    if (Math.abs(drove) > 0.5 && Math.abs(drove / gear) > 0.09) did = 1;
    if (t - looked > 0.15) { settled = Math.abs(rpm) > 0 && Math.abs(rpm - before) < 0.02 * Math.abs(rpm) ? 1 : 0; speeding = Math.abs(rpm) > 1.02 * Math.abs(before) ? 1 : 0; [before, looked] = [rpm, t]; }
  };
  return {
    ...(kind === "three" ? { mate } : kind === "steps" ? { stepMate } : {}),
    inner: kind === "three" ? 1 : 0,
    stamp: (s, view) => coils.forEach(({ ends }, k) => (led || stepped ? s.g(ends[0], ends[1], 1e-3) : wires[k].stamp(s, view, ends[0], ends[1], ...terms(view.dt, k)))),
    shaft: () => ({
      get speed() { return body.speed / gear; },
      set speed(next) { if (!jam()) body.speed = next * gear; },
      get at() { return turned / gear; },
      set at(next) { const way = next * gear - turned; turned += way; body.at += way; },
      get inertia() { return mass() * gear ** 2; },
      keeps,
    }),
    // Coils that take turns have to be followed around: a fifteenth of one round of the magnets at a time.
    stride: () => (led ? Infinity : most && !body.still ? Math.max(2e-6, 0.42 / most / Math.max(1, Math.abs(body.speed))) : coilTime()),
    settle: (view) => {
      if (led || stepped) return;
      const all = coils.map((_, k) => terms(view.dt, k));
      coils.forEach(({ ends }, k) => wires[k].settle(view, ends[0], ends[1], ...all[k]));
      if (kind === "steps") { const now = wires.map((wire) => wire.amps); swings = now.some((amps, k) => Math.abs(amps - held[k]) > 0.02 * num("amps")); held = now; }
      move(view);
    },
    heat: () => (led ? led.amps ** 2 * 2 * num("ohms") : wires.reduce((sum, wire) => sum + wire.amps ** 2 * num("ohms") + Math.abs(wire.amps) * drop, 0)),
    limits: (view, i) => limits(num, led ? led.volts : kind === "steps" ? Math.max(Math.abs(view.v(0) - view.v(1)), Math.abs(view.v(2) - view.v(3))) : kind === "three" ? Math.max(Math.abs(view.v(0) - view.v(1)), Math.abs(view.v(1) - view.v(2)), Math.abs(view.v(2) - view.v(0))) : Math.abs(view.v(0) - view.v(1)), led ? peak(led.amps) : stepped ? Math.max(...wires.map((wire) => Math.abs(wire.amps))) : Math.max(...coils.map(({ ends }) => Math.abs(i[ends[0]]))), kind === "steps"),
    read: () => {
      const stuck = jam() || (body.still && Math.max(...wires.map((wire) => Math.abs(wire.amps))) > (0.2 * num("maxVolts")) / num("ohms"));
      // What comes out at the shaft: what the coils make, less what the motor rubs away itself, through the gears.
      // A stepper's sheet gives what it holds with, standing: nothing is rubbed away of that.
      const force = Math.max(0, Math.abs(led ? PAIR * num("each") * led.amps : pulls()) - (kind === "steps" ? 0 : num("rub"))) * gear * keeps;
      const angle = turned / gear / DEG;
      return {
        did, moved: went / gear / DEG, settled, speeding, rpm, torque: force, angle: ((angle % 360) + 360) % 360,
        ...(most ? { slips: slips && !jam() ? 1 : 0, coil: led ? peak(led.amps) : Math.max(...wires.map((wire) => Math.abs(wire.amps))) } : {}), ...(kind === "turns" ? { jammed: stuck ? 1 : 0 } : {}),
      };
    },
  };
}
/** More volts than it is made for only matters through the current: that heats it. Its insulation and brushes still have a limit. */
const limits = (num: Numbers, across: number, amps: number, chopped = false): Limit[] => [
  ...(chopped ? [] : [{ id: "volts", now: across, max: num("maxVolts") * 1.5, wise: num("maxVolts") * 1.05 }]),
  ...(num("maxAmps") ? [{ id: "amps", now: amps, max: num("maxAmps") }] : []),
];

/** A coil that draws a core in. Its pull grows with the square of the current until the iron is full, and as the gap closes. */
function plunger(part: CircuitPart, num: Numbers, turns: boolean): Running {
  const { load, jam } = now(part);
  const unit = turns ? DEG : 1e-3;
  const far = num("far") * unit;
  const [open, mid, near] = [num("farN"), num("midN") || Math.sqrt(num("farN") * (num("nearN") || num("farN"))), num("nearN") || num("midN") || num("farN")];
  const line = (share: number) => (share >= 0.5 ? mid * (open / mid) ** ((share - 0.5) * 2) : near * (mid / near) ** (share * 2));
  const coil = new Coil(() => num("ohms"), () => num("henry"));
  const body = new Body(() => (turns ? num("moving") * GCM : num("moving") / 1000), [0, far]);
  /** Some have a magnet inside that keeps the core in without current. Current the other way lets go of it. */
  const locks = turns ? 0 : num("locks");
  const pull = (at: number) => {
    const share = coil.amps / num("amps");
    if (!locks) return line(1 - at / far) * Math.min(1.6, share ** 2);
    return line(1 - at / far) * Math.min(1.6, Math.max(0, share) ** 2) + (at > far * 0.97 ? locks * Math.max(0, 1 + 1.4 * Math.min(0, share)) ** 2 : 0);
  };
  let did = 0;
  return {
    stamp: (s, view) => coil.stamp(s, view, 0, 1),
    stride: () => (body.still ? Infinity : 1e-3),
    settle: (view) => {
      coil.settle(view, 0, 1);
      if (jam()) body.speed = 0;
      else body.go(view.dt, (at) => pull(at) - num("spring") - load(), 0.02 * open, 2000);
      if (body.at > far * 0.995) did = 1;
    },
    heat: () => coil.amps ** 2 * num("ohms"),
    limits: (view, i) => limits(num, Math.abs(view.v(0) - view.v(1)), Math.abs(i[0])),
    read: () => ({ did, pulled: body.at > far * 0.995 ? 1 : 0, way: body.at / unit, push: pull(body.at), needs: num("spring") + load(), jammed: jam() ? 1 : 0 }),
  };
}

/** A coil beside a magnet: it pushes either way, in step with the current. A spring may bring it back to the middle. */
function coilMover(part: CircuitPart, num: Numbers, turns: boolean): Running {
  const { load, jam } = now(part);
  const unit = turns ? DEG : 1e-3;
  const half = (num("far") / 2) * unit;
  const coil = new Coil(() => num("ohms"), () => num("henry"));
  const mass = () => (turns ? num("moving") * GCM : num("moving") / 1000);
  const body = new Body(mass, [-half, half]);
  const each = (at: number) => num("each") * (turns ? Math.cos(at) : 1);
  const stiff = num("spring") / half;
  const grip = () => load() + 0.01 * num("each") * num("amps");
  let [travelled, did] = [0, 0];
  const terms = (dt: number): [number, number] => {
    if (jam() || body.still) return [0, 0];
    const e = each(body.at);
    return [e * (body.speed - (dt / mass()) * (Math.sign(body.speed) * grip() + stiff * body.at)), (dt * e * e) / mass()];
  };
  return {
    stamp: (s, view) => coil.stamp(s, view, 0, 1, ...terms(view.dt)),
    stride: () => (body.still ? Infinity : Math.max(5e-5, Math.min(2e-3, 0.15 / Math.sqrt(stiff / mass() + 1)))),
    settle: (view) => {
      const [push, extra] = terms(view.dt);
      coil.settle(view, 0, 1, push, extra);
      const was = body.at;
      if (jam()) body.speed = 0;
      else body.go(view.dt, (at) => each(at) * coil.amps - stiff * at, grip(), Math.sqrt(stiff / mass()));
      travelled += Math.abs(body.at - was);
      if (Math.abs(body.at) > 0.25 * half) did = 1;
    },
    heat: () => coil.amps ** 2 * num("ohms"),
    limits: (view, i) => limits(num, Math.abs(view.v(0) - view.v(1)), Math.abs(i[0])),
    read: () => ({ did, [turns ? "angle" : "way"]: body.at / unit, push: Math.abs(each(body.at) * coil.amps), needs: grip(), moved: travelled / unit, jammed: jam() ? 1 : 0 }),
  };
}

/** A magnet that is only one while current flows. */
function holder(part: CircuitPart, num: Numbers): Running {
  const { load } = now(part);
  const coil = new Coil(() => num("ohms"), () => num("henry"));
  const force = () => num("farN") * Math.min(1.2, (coil.amps / num("amps")) ** 2);
  return {
    stamp: (s, view) => coil.stamp(s, view, 0, 1), settle: (view) => coil.settle(view, 0, 1), heat: () => coil.amps ** 2 * num("ohms"),
    limits: (view, i) => limits(num, Math.abs(view.v(0) - view.v(1)), Math.abs(i[0])),
    read: () => ({ did: force() > Math.max(load(), 0.05 * num("farN")) ? 1 : 0, pulled: force() > Math.max(load(), 0.05 * num("farN")) ? 1 : 0, push: force(), needs: load() }),
  };
}

/** A motor with gears and its own electronics, that goes to the angle it is told. */
function servo(part: CircuitPart, num: Numbers): Running {
  const { load, jam } = now(part);
  const line = new Inputs([2], 1, () => 1.8, () => 1.2);
  const range = num("far");
  let [angle, goal, since, travelled, share] = [range / 2, range / 2, -1, 0, 1];
  let told = false;
  const alive = new Awake(0, 1, () => num("maxVolts") * 0.6);
  const moving = () => Math.abs(goal - angle) > 1;
  const strong = () => num("stallNm") * share;
  const stuck = () => jam() || load() >= strong();
  /** What it carries is something real, which tells it by itself how heavy it is. */
  let real: ServoDrive | null = null;
  return {
    stamp: (s, view) => {
      s.g(2, 1, 1e-5);
      if (real) return sink(s, view, 0, 1, (alive.on ? num("idleAmps") * 0.1 + num("stallAmps") * real.used * share : 0) + 1e-6);
      const used = Math.min(1, load() / Math.max(1e-9, strong()));
      sink(s, view, 0, 1, (!alive.on ? 0 : !moving() ? 0.01 + used * 0.5 * num("stallAmps") : stuck() ? num("stallAmps") * share : num("idleAmps") + (num("stallAmps") - num("idleAmps")) * used) + 1e-6);
    },
    flips: (view) => line.flips(view),
    settle: (view) => {
      const was = line.on[0];
      line.settle(view);
      alive.settle(view);
      share = Math.min(1.3, Math.max(0, view.v(0) - view.v(1)) / num("maxVolts"));
      if (line.on[0] && !was) since = view.t;
      if (!line.on[0] && was && since >= 0) {
        const wide = view.t - since;
        told = wide > 0.0004 && wide < 0.003;
        // The usual library sends 0.544 to 2.4 thousandths of a second for its whole range.
        if (told) goal = Math.max(0, Math.min(range, ((wide - 0.000544) / 0.001856) * range));
      }
      if (real) {
        real.go(view.dt, goal * DEG, alive.on && told, share);
        travelled += Math.abs(real.at / DEG - angle);
        angle = real.at / DEG;
      } else if (alive.on && moving() && !stuck()) {
        const step = Math.min(Math.abs(goal - angle), (60 / num("sec60")) * share * (1 - load() / strong()) * view.dt);
        angle += Math.sign(goal - angle) * step;
        travelled += step;
      }
    },
    stride: () => (moving() ? 0.005 : Infinity),
    shaft: () => (real ??= new ServoDrive(num("stallNm"), (60 * DEG) / num("sec60"), angle * DEG)),
    heat: (view, i) => Math.max(0, (view.v(0) - view.v(1)) * i[0]) * (real ? 0.6 + 0.4 * real.used : stuck() ? 1 : 0.6),
    limits: (view) => [...supply(view, 0, 1, num("maxVolts") * 1.4), ...signals(view, [2], 1, 7)],
    // `told`: it has power and its orders. `stuck`: it has both and cannot follow them, held still or with more on it than it turns.
    // Then `holds` and `did` are 0, and `jammed` says that it strains towards an angle it is not at.
    read: () => ({ did: travelled > 1 || (told && alive.on && !stuck()) ? 1 : 0, angle, moved: travelled, told: told && alive.on ? 1 : 0, stuck: told && alive.on && (real ? real.used > 0.98 && Math.abs(goal - angle) > 2 : stuck()) ? 1 : 0, holds: told && alive.on && !stuck() ? 1 : 0, jammed: stuck() && moving() && alive.on ? 1 : 0, push: strong(), needs: load() }),
  };
}

/** A motor that drives a rod out and in, with switches inside that stop it at both ends. */
function rod(part: CircuitPart, num: Numbers): Running {
  const { load, jam } = now(part);
  const far = num("far") * 1e-3;
  const coil = new Coil(() => num("ohms"), () => num("ohms") * 5e-4);
  const e = num("each");
  // Up to speed in about a twentieth of a second.
  const mass = Math.max(1e-6, (0.05 * e * e) / num("ohms"));
  const body = new Body(() => mass);
  const grip = () => num("rub") + load() / (num("keeps") / 100);
  /**
   * The most its sheet lets it be loaded with: what comes out at the current it takes at full load. Held still it takes more current
   * than that, and by the line through the speeds of its sheet it pushes harder then (a PQ12: 64 N at the 210 mA its sheet gives for
   * standstill, against the 45 N it may be loaded with; its sheet's own point of most power, 30 N at 8 mm/s, lies on that line). So it
   * does here, as on a bench. Fed with more on it than its sheet allows, it is past a limit of its sheet, and the tests say so.
   */
  const most = () => Math.max(0, e * num("amps") - num("rub")) * (num("keeps") / 100);
  let travelled = 0;
  const ended = (view: View) => { const v = view.v(0) - view.v(1); return (body.at >= far && v > 0) || (body.at <= 0 && v < 0); };
  const terms = (dt: number): [number, number] => (jam() || body.still ? [0, 0] : [e * (body.speed - (dt / mass) * Math.sign(body.speed) * grip()), (dt * e * e) / mass]);
  let off = false;
  return {
    stamp: (s, view) => (off ? s.g(0, 1, 1e-7) : coil.stamp(s, view, 0, 1, ...terms(view.dt))),
    stride: () => (body.still ? Infinity : Math.max(1e-4, Math.min(0.02, (0.02 * far) / Math.max(1e-9, Math.abs(body.speed))))),
    settle: (view) => {
      if (off) coil.hold(0);
      else coil.settle(view, 0, 1, ...terms(view.dt));
      const was = body.at;
      if (jam() || off) body.speed = 0;
      else body.go(view.dt, () => e * coil.amps, grip());
      body.at = Math.min(far, Math.max(0, body.at));
      travelled += Math.abs(body.at - was);
      off = ended(view);
      if (off) body.speed = 0;
    },
    heat: () => coil.amps ** 2 * num("ohms"),
    // The load counts against its sheet while it is fed and works against it. With no current it only holds, which is another figure of its sheet.
    limits: (view, i) => [...limits(num, Math.abs(view.v(0) - view.v(1)), Math.abs(i[0])), ...(most() > 0 && !off && !jam() && Math.abs(i[0]) > 0.5 * num("amps") ? [{ id: "load", now: load(), max: most() }] : [])],
    read: () => ({ did: travelled > Math.min(1e-3, 0.05 * far) ? 1 : 0, way: body.at * 1e3, moved: travelled * 1e3, push: Math.max(0, Math.abs(e * coil.amps) - num("rub")) * (num("keeps") / 100), needs: load(), jammed: jam() || (!off && body.still && Math.abs(coil.amps) > num("amps")) ? 1 : 0,
      // For the page, so that both figures stand there at all times: the most its sheet lets it be loaded with, and what it pushes held still at its full voltage.
      ...(most() > 0 ? { allowed: most(), held: Math.max(0, (e * num("maxVolts")) / num("ohms") - num("rub")) * (num("keeps") / 100) } : {}) }),
  };
}

/** A wire that shortens when current makes it hot, and lets go as it cools. */
function memory(part: CircuitPart, num: Numbers): Running {
  const { load } = now(part);
  let heat = 0;
  let amps = 0;
  const short = () => { const x = Math.min(1, Math.max(0, (heat - 0.6) / 0.4)); return load() > num("farN") ? 0 : x * x * (3 - 2 * x); };
  return {
    stamp: (s) => s.g(0, 1, 1 / num("ohms")),
    settle: (view, i) => {
      amps = i[0];
      const share = (amps / num("amps")) ** 2;
      // Below about a third of its rated current the air takes the heat as fast as it comes.
      const cools = share < 0.12 * heat ? 2.3 / num("cools") : 0.12 / 0.88;
      const goal = share / 0.88 / cools;
      heat += (goal - heat) * (1 - Math.exp(-view.dt * cools));
    },
    stride: () => 0.05,
    heat: () => amps ** 2 * num("ohms"),
    limits: (view, i) => [{ id: "amps", now: Math.abs(i[0]), max: num("amps") * 1.8, wise: num("amps") * 1.3 }],
    read: () => ({ did: short() > 0.9 ? 1 : 0, pulled: short() > 0.9 ? 1 : 0, way: short() * num("far"), push: num("farN"), needs: load() }),
  };
}

export function runMove(behaviour: Moves, num: Numbers, part: CircuitPart): Running {
  switch (behaviour) {
    case "turns": return turner(part, num, [{ ends: [0, 1], each: () => num("each") }], "turns");
    case "three": { const p = num("poles") / 2; return turner(part, num, [0, 1, 2].map((k) => ({ ends: [k, 3] as [number, number], each: (at: number) => -num("each") * Math.sin(p * at - (k * 2 * Math.PI) / 3) })), "three"); }
    case "steps": { const p = num("steps") / 4; return turner(part, num, [{ ends: [0, 1], each: (at) => -num("each") * Math.sin(p * at) }, { ends: [2, 3], each: (at) => num("each") * Math.cos(p * at) }], "steps"); }
    case "slides": return plunger(part, num, false);
    case "flips": return plunger(part, num, true);
    case "voice": return coilMover(part, num, false);
    case "swings": return coilMover(part, num, true);
    case "holds": return holder(part, num);
    case "servo": return servo(part, num);
    case "travels": return rod(part, num);
    case "warms": return memory(part, num);
  }
}

// ---- Drivers that measure the current --------------------------------------------------------------------------------------

/** One coil's worth of a driver that chops: it gives the current it is told to, as far as its supply can push it. */
export class Chopper {
  /** 0 while the current is as wanted, 1 or -1 while the whole supply pushes it up or down. */
  private mode = 0;
  constructor(private readonly plus: number, private readonly minus: number, private readonly a: number, private readonly b: number, private readonly ohms: number) {}
  stamp(s: Stamps, view: View, want: number) {
    const { plus, minus, a, b, ohms } = this;
    const rail = view.v(plus) - view.v(minus);
    const across = view.v(a) - view.v(b);
    const both = 2 * ohms;
    const go = this.mode === 0 ? (across > rail ? 1 : across < -rail ? -1 : 0) : this.mode > 0 ? ((rail - across) / both > want ? 0 : 1) : ((-rail - across) / both < want ? 0 : -1);
    this.mode = s.region(go);
    if (this.mode) {
      halfBridge(s, view, plus, minus, this.mode > 0 ? a : b, "high", ohms);
      return halfBridge(s, view, plus, minus, this.mode > 0 ? b : a, "low", ohms);
    }
    const [out, back] = want >= 0 ? [a, b] : [b, a];
    s.g(back, minus, 1 / ohms);
    s.g(out, minus, 1e-6);
    s.i(minus, out, Math.abs(want));
    // The supply only pays for the power that takes.
    s.g(plus, minus, Math.max(0, Math.abs(want) * (Math.abs(across) + Math.abs(want) * both)) / Math.max(1, rail) ** 2);
  }
}

interface Stepping {
  plus: number; minus: number; a: [number, number]; b: [number, number];
  /** Of each of the two switches a coil's current goes through. */
  ohms: number;
  least: number; most: number; amps: number;
  limit: () => number;
  /** Parts each full step is cut into. */
  size: () => number;
  inputs: Inputs; step: number; dir: number;
  off: () => boolean; ready: () => boolean; reset: () => boolean;
}
/** A driver that moves on by one step for each pulse, and holds the current in both coils at what it is set to. */
export function stepping(d: Stepping): Running {
  const live = new Awake(d.plus, d.minus, () => d.least);
  const [one, two] = [new Chopper(d.plus, d.minus, ...d.a, d.ohms), new Chopper(d.plus, d.minus, ...d.b, d.ohms)];
  // In quarter rounds. It starts half way, with both coils equal.
  let place = 0.5;
  let steps = 0;
  const place$ = (pin: number) => d.inputs.pins.indexOf(pin);
  const [step, dir] = [place$(d.step), place$(d.dir)];
  /** The motor, when its coils are joined to this and to nothing else: which of its coils is on each side, and which way round. */
  let mate: { motor: StepMate; coils: [number, number]; ways: [number, number] } | null = null;
  const amps: [number, number] = [0, 0];
  let takes = 0;
  const wants = (): [number, number] => { const angle = (place * Math.PI) / 2; return [d.limit() * Math.cos(angle), d.limit() * Math.sin(angle)]; };
  const working = () => live.on && d.ready() && !d.off();
  return {
    stamp: (s, view) => {
      s.g(d.plus, d.minus, 2e-4);
      if (mate) { s.g(d.plus, d.minus, takes / Math.max(1, view.v(d.plus) - view.v(d.minus)) ** 2); return; }
      if (!working()) { for (const out of [...d.a, ...d.b]) halfBridge(s, view, d.plus, d.minus, out, "off", d.ohms); return; }
      // In full steps both coils always get the same: 0.71 of the limit each.
      const [x, y] = wants();
      one.stamp(s, view, x);
      two.stamp(s, view, y);
    },
    meet: (near) => {
      const [a1, a2, b1, b2] = [...d.a, ...d.b].map(near);
      const motor = a1[0]?.run;
      if (!motor?.stepMate || [a1, a2, b1, b2].some((list) => list.length !== 1 || list[0].run !== motor)) return;
      const [p, q, r, t] = [a1, a2, b1, b2].map(([one]) => one.pin);
      const pair = (from: number, to: number) => from >> 1 === to >> 1 && from !== to;
      if (pair(p, q) && pair(r, t) && p >> 1 !== r >> 1) mate = { motor: motor.stepMate, coils: [p >> 1, r >> 1], ways: [p < q ? 1 : -1, r < t ? 1 : -1] };
    },
    stride: () => (mate && working() ? 0.002 : Infinity),
    flips: (view) => d.inputs.flips(view),
    settle: (view) => {
      if (mate) {
        const { motor, coils, ways } = mate;
        const rail = Math.max(0, view.v(d.plus) - view.v(d.minus));
        const goal = working() ? wants() : [0, 0];
        const next: [number, number] = [0, 0];
        takes = 0;
        coils.forEach((coil, k) => {
          const [push, ohms, henry, was] = motor.against(coil, view.dt);
          const r = ohms + 2 * d.ohms;
          const l = henry / view.dt;
          const want = goal[k] * ways[k];
          // As many volts as that takes, but never more than the supply has. That is why a stepper is weaker the faster it turns.
          const volts = Math.min(rail, Math.max(-rail, want * r + l * (want - was) + push));
          next[coil] = (volts - push + l * was) / (r + l);
          amps[k] = Math.abs(next[coil]);
          takes += volts * next[coil];
        });
        takes = Math.max(0, takes);
        motor.turn(next, view);
      }
      const was = d.inputs.on[step];
      d.inputs.settle(view);
      live.settle(view);
      if (d.reset()) place = 0.5;
      else if (live.on && d.ready() && d.inputs.on[step] && !was) { place += (d.inputs.on[dir] ? 1 : -1) / d.size(); steps += 1; }
    },
    heat: (_, i) => (mate ? amps[0] ** 2 + amps[1] ** 2 : i[d.a[0]] ** 2 + i[d.b[0]] ** 2) * d.ohms * 2 + 0.15,
    limits: (view, i) => [...supply(view, d.plus, d.minus, d.most), { id: "amps", now: mate ? Math.max(...amps) : Math.max(Math.abs(i[d.a[0]]), Math.abs(i[d.b[0]])), max: d.amps }],
    read: () => ({ low: live.on ? 0 : 1, on: steps > 0 ? 1 : 0 }),
  };
}
