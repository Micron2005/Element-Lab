import type { Shaft } from "../circuit/engine";
import { heavyOf, nearFloor, pullOf } from "./props";
import { add, apply, cross, less, looks, size, times, Tree, turned, unit, type Piece, type Touch, type V3 } from "./tree";
import type { Joint, Prop, Robot, Wheel } from "./types";
import { DEG, FLOORS, footOf, groundAt, touches, wallsOf, type Box, type Hit } from "./world";

const G = 9.81;
/** What the body and the pieces are made of slides on the floor about like this. */
const HARD = 0.35;
/** What the air takes from a flying robot, as a share of its speed each second, while its propellers carry it. Measured on small ones: 0.3 to 0.5. */
const DRAG = 0.4;

export interface Mover { id: string; flip: boolean; gear: number; shaft?: Shaft; zero: number }
interface Live { id: string; mover: Mover; piece: number; /** Radians a second, and turned since the start. */ speed: number; turned: number; wheel?: Wheel; joint?: Joint; prop?: Prop; needsMost: number; /** Added up over time, for the usual one. */ needsSum: number; endedFor: number; slid: number; rolled: number }

const bar = (mass: number, long: number): Pick<Piece, "mass" | "mid" | "round"> => ({ mass, mid: [long / 2, 0, 0], round: [mass * 4e-5, (mass * long ** 2) / 12 + mass * 4e-5, (mass * long ** 2) / 12 + mass * 4e-5] });

/** A robot that can lean, lift and fall: on two wheels, on legs or in the air. */
export class Stand {
  readonly tree: Tree;
  readonly live: Live[] = [];
  readonly walls: Box[];
  hits: Hit[] = [];
  tipped = false;
  /** Its feet, in the axes of the piece they end. */
  private readonly feet: { piece: number; at: V3; rub: number; key: string }[] = [];
  /** Corners and knees that can hit the floor. */
  private readonly knocks: { piece: number; at: V3; key: string }[] = [];
  private readonly mass: number;
  private readonly floor: (typeof FLOORS)[keyof typeof FLOORS];
  /** From where its place is told to the underside of its body. */
  private readonly under: number;
  private readonly pushes = new Map<string, number>();
  private wasSpin: V3 = [0, 0, 0];
  private curl: V3 = [0, 0, 0];

  /** `luck` gives numbers between 0 and 1: no two propellers push quite alike, and no hand lets go of something exactly upright. */
  constructor(private readonly robot: Robot, movers: Map<string, Mover>, private readonly luck: () => number = () => 0.5) {
    const { body, world, kind } = robot;
    this.walls = wallsOf(world);
    this.floor = FLOORS[world.floor];
    const [long, wide, tall] = [body.long / 1000, body.wide / 1000, body.tall / 1000];
    const all = body.grams / 1000;
    const pieces: Piece[] = [];
    const of = (id: string): Mover => movers.get(id) ?? { id, flip: false, gear: 1, zero: 0 };
    const live = (id: string, piece: number, more: Partial<Live>) => this.live.push({ id, mover: of(id), piece, speed: 0, turned: 0, needsMost: 0, needsSum: 0, endedFor: 0, slid: 0, rolled: 0, ...more });
    const free = { low: -1e12, high: 1e12, start: 0 };
    // Where the body is told to be: between the wheels, between the hips, or on the floor under a drone.
    const wheels = kind === "balance" ? robot.wheels.filter((wheel) => wheel.kind === "wheel") : [];
    const axle = Math.max(0, ...wheels.map((wheel) => wheel.size / 2000));
    const low = kind === "legs" ? -tall / 2 : 0;
    this.under = low;
    const high = kind === "legs" ? body.high / 1000 : body.high / 1000 - axle;
    const others = wheels.reduce((sum, wheel) => sum + wheelMass(wheel), 0) + (kind === "legs" ? robot.legs.reduce((sum, leg) => sum + leg.joints.reduce((of2, joint) => of2 + joint.grams / 1000, 0), 0) : 0);
    // All of it is told together with its wheels. The legs come on top.
    const main = kind === "balance" ? Math.max(all * 0.2, all - others) : all;
    this.mass = kind === "legs" ? all + others : all;
    pieces.push({ on: -1, at: [0, 0, 0], stands: turned([0, 0, 1], 0), pin: [0, 0, 1], mass: main, mid: [body.ahead / 1000, 0, high], round: [(main * (wide ** 2 + tall ** 2)) / 12, (main * (long ** 2 + tall ** 2)) / 12, (main * (long ** 2 + wide ** 2)) / 12], ...free });
    for (const wheel of wheels) {
      const mass = Math.min(wheelMass(wheel), (all * 0.8) / wheels.length);
      const r = wheel.size / 2000;
      pieces.push({ on: 0, at: [wheel.x / 1000, wheel.y / 1000, r - axle], stands: turned([0, 0, 1], 0), pin: [0, 1, 0], mass, mid: [0, 0, 0], round: [0.35 * mass * r * r, 0.6 * mass * r * r, 0.35 * mass * r * r], ...free });
      live(wheel.id, pieces.length - 1, { wheel });
    }
    if (kind === "legs") for (const leg of robot.legs) {
      let on = 0;
      let at: V3 = [leg.x / 1000, leg.y / 1000, 0];
      let stands = turned([0, 0, 1], leg.turn * DEG);
      leg.joints.forEach((joint, k) => {
        const reach = joint.long / 1000;
        const pin: V3 = joint.way === "turn" ? [0, 0, 1] : joint.way === "roll" ? [1, 0, 0] : [0, -1, 0];
        pieces.push({ on, at, stands, pin, ...bar(Math.max(1e-3, joint.grams / 1000), reach), low: joint.low * DEG, high: joint.high * DEG, start: joint.rest * DEG });
        on = pieces.length - 1;
        live(joint.id, on, { joint });
        if (k) this.knocks.push({ piece: on, at: [0, 0, 0], key: `knee${on}` });
        [at, stands] = [[reach, 0, 0], turned([0, 0, 1], 0)];
      });
      if (on) this.feet.push({ piece: on, at, rub: leg.grip, key: `foot${on}` });
    }
    if (kind === "drone") for (const prop of robot.props) { live(prop.id, 0, { prop }); this.pushes.set(prop.id, 1 + (luck() - 0.5) * 0.06); }
    const top = kind === "balance" ? Math.max(tall - axle, 0.01) : low + tall;
    for (const [a, b, c] of [[1, 1, 0], [1, -1, 0], [-1, 1, 0], [-1, -1, 0], [1, 1, 1], [1, -1, 1], [-1, 1, 1], [-1, -1, 1]]) this.knocks.push({ piece: 0, at: [(a * long) / 2, (b * wide) / 2, c ? top : low], key: `edge${a}${b}${c}` });

    const { x, y, turn } = world.start;
    const stand = turned([0, 0, 1], turn * DEG);
    // Set down on the floor with nothing in it.
    const probe = new Tree(pieces, [x, y, 0], stand);
    const lift = kind === "balance" ? Math.max(...wheels.map((wheel) => groundAt(world, ...flat(probe.spot(0, [wheel.x / 1000, wheel.y / 1000, 0]))).z)) + axle
      : Math.max(...[...this.feet, ...this.knocks].map(({ piece, at }) => { const spot = probe.spot(piece, at); return groundAt(world, spot[0], spot[1]).z - spot[2]; }));
    this.tree = new Tree(pieces, [x, y, Math.max(0, lift)], stand);
  }
  get x() { return this.tree.place[0]; }
  get y() { return this.tree.place[1]; }
  get turn() { return looks(this.tree.axes[0]).turn; }
  /** How far its underside is above what is under it, in metres. */
  get height() { const [x, y, z] = this.tree.spot(0, [0, 0, this.under]); return z - groundAt(this.robot.world, x, y).z; }
  get up(): [number, number, number] { const { nose, side } = looks(this.tree.axes[0]); return [this.height, nose / DEG, side / DEG]; }
  /** From a sensor on its underside to the floor, straight out of the body, in metres. */
  below(x: number, y: number): number {
    const [sx, sy, sz] = this.tree.spot(0, [x / 1000, y / 1000, this.under]);
    const steep = this.tree.axes[0][8];
    return steep < 0.3 ? 5 : Math.max(0, sz - groundAt(this.robot.world, sx, sy).z) / steep;
  }
  /** The push of all its propellers, as a share of its weight. */
  lifts = 0;
  /** Rounds a minute of what goes round, and the angle of what only bends. */
  turns() { return this.live.map((item) => (item.joint ? this.tree.angles[item.piece] / DEG : (item.speed * 30) / Math.PI)); }

  /** What a sensor fixed there feels, in its own axes: the push of everything but gravity, in g, and how fast it turns, in degrees a second. */
  motion(x: number, y: number): { push: V3; spin: V3 } {
    const { tree } = this;
    const at = apply(tree.axes[0], [x / 1000, y / 1000, 0]);
    const w = tree.spinOf(0);
    const felt = add(tree.felt, add(cross(this.curl, at), cross(w, cross(w, at))));
    const R = tree.axes[0];
    const mine = (a: V3): V3 => [R[0] * a[0] + R[3] * a[1] + R[6] * a[2], R[1] * a[0] + R[4] * a[1] + R[7] * a[2], R[2] * a[0] + R[5] * a[1] + R[8] * a[2]];
    return { push: times(mine(felt), 1 / G), spin: times(mine(w), 1 / DEG) };
  }

  private t = 0;
  private freed = false;
  step(h: number) {
    const { tree, robot } = this;
    this.t += h;
    if (this.t <= robot.job.held) {
      // In somebody's hands. Its wheels stand on the floor and do not turn.
      for (const { mover: { shaft, zero } } of this.live) if (shaft) { shaft.speed = 0; shaft.at = zero; }
      return;
    }
    if (robot.kind === "balance" && !this.freed) {
      // The hand that lets go gives it a little push, between 2 and 5 degrees a second, to one side or the other.
      this.freed = true;
      const push = (this.luck() - 0.5) * 6;
      const spin = (push + Math.sign(push || 1) * 2) * DEG;
      tree.start([0, 0, 0, -Math.sin(this.turn) * spin, Math.cos(this.turn) * spin, 0, ...this.live.map(() => 0)]);
    }
    const { world } = robot;
    const contact: Touch[] = [];
    const down = (key: string, piece: number, spot: V3, rub: number) => {
      const ground = groundAt(world, spot[0], spot[1], spot[2]);
      // How far it is into the floor, straight out of it.
      const deep = ground.side ? ground.side.deep : (ground.z - spot[2]) * ground.out[2];
      if (deep > -0.01) contact.push({ key, piece, spot, out: ground.side ? ground.side.out : ground.out, deep, rub: rub * this.floor.grip });
    };
    const heavy: { piece: number; heavy: number; gain: number }[] = [];
    const push: { piece: number; spot: V3; force: V3 }[] = [];
    const twist: V3[] = [];
    const R = tree.axes[0];
    const top: V3 = [R[2], R[5], R[8]];

    for (const item of this.live) {
      const { shaft, gear, flip } = item.mover;
      const wanted = shaft ? (shaft.speed / gear) * (flip ? -1 : 1) : 0;
      if (item.prop) {
        // The propeller turns on its motor alone, and pushes on the body.
        const { prop } = item;
        const spot = tree.spot(0, [prop.x / 1000, prop.y / 1000, prop.up / 1000]);
        const side = prop.way === "left" ? 1 : -1;
        const rises = tree.speedAt(0, spot);
        const { push: lifts, holds } = pullOf(prop, item.speed, rises[0] * top[0] + rises[1] * top[1] + rises[2] * top[2]);
        const own = heavyOf(prop) + 1e-9;
        const felt = shaft ? shaft.inertia * gear ** 2 : 0;
        const before = item.speed;
        const next = shaft ? (felt * wanted + own * before) / (felt + own) : before;
        // What holds it back can stop it, but not turn it round.
        const slowed = next - (holds * h) / (felt + own);
        item.speed = next * slowed < 0 ? 0 : slowed;
        item.turned += item.speed * h;
        const high = spot[2] - groundAt(world, spot[0], spot[1]).z;
        push.push({ piece: 0, spot, force: times(top, lifts * this.pushes.get(prop.id)! * (lifts > 0 ? nearFloor(prop, high) : 1)) });
        twist.push(times(top, -side * (holds + (own * (item.speed - before)) / h)));
        if (shaft) { shaft.speed = item.speed * gear * (flip ? -1 : 1); shaft.at = item.mover.zero + item.turned * gear * (flip ? -1 : 1); }
        continue;
      }
      if (!shaft) continue;
      const felt = shaft.inertia * gear ** 2;
      const now = tree.speeds[item.piece + 5];
      const gain = felt * (wanted - now);
      // Gears lose some of what goes through them, whichever way it goes.
      const way = Math.tanh((gain * now) / (1e-9 + Math.abs(gain) * 0.2));
      heavy.push({ piece: item.piece, heavy: felt, gain: gain * (way > 0 ? 1 + (shaft.keeps - 1) * way : 1 - (1 / Math.max(0.3, shaft.keeps) - 1) * way * 0.5) });
      const needs = this.smooth(item, gain / h, h);
      item.needsMost = Math.max(item.needsMost, needs);
      item.needsSum += needs * h;
    }
    for (const item of this.live) if (item.wheel) {
      const pin = apply(tree.axes[item.piece], [0, 1, 0]);
      const r = item.wheel.size / 2000;
      const middle = tree.pins[item.piece];
      const { out } = groundAt(world, middle[0], middle[1]);
      const drop = unit(less(out, times(pin, out[0] * pin[0] + out[1] * pin[1] + out[2] * pin[2])));
      const key = `wheel${item.piece}`;
      down(key, item.piece, add(middle, times(drop, -r)), item.wheel.grip);
      // Rolling costs a little of the weight on it, and can stop it but not turn it round.
      const press = size(tree.pushed.get(key) ?? [0, 0, 0]);
      const now = tree.speeds[item.piece + 5];
      const most = this.floor.roll * press * r * h;
      heavy.push({ piece: item.piece, heavy: 0, gain: -Math.sign(now) * Math.min(most, Math.abs(now) * 0.5 * tree.pieces[item.piece].round[1]) });
    }
    for (const { key, piece, at, rub } of this.feet) down(key, piece, tree.spot(piece, at), rub);
    for (const { key, piece, at } of this.knocks) down(key, piece, tree.spot(piece, at), HARD);
    const { x, y, turn } = this;
    this.hits = touches(footOf(robot, x, y, turn), this.walls);
    for (const [k, hit] of this.hits.entries()) contact.push({ key: `wall${k}`, piece: 0, spot: [hit.x, hit.y, tree.mids[0][2]], out: [hit.nx, hit.ny, 0], deep: hit.deep, rub: 0.3 });
    if (robot.kind === "drone") {
      const v: V3 = [tree.speeds[0], tree.speeds[1], tree.speeds[2]];
      const lifted = this.lifts = push.reduce((sum, item) => sum + size(item.force), 0) / (this.mass * G);
      const flat2 = (robot.body.long * robot.body.wide) / 1e6;
      push.push({ piece: 0, spot: tree.mids[0], force: add(times([v[0], v[1], 0], -DRAG * this.mass * Math.min(1.5, lifted)), times(v, -0.5 * 1.204 * flat2 * 0.5 * size(v))) });
    }
    tree.step(h, { turns: heavy, push, twist, touches: contact });

    const w = tree.spinOf(0);
    const soft = 1 - Math.exp(-h / 0.002);
    this.curl = add(this.curl, times(less(times(less(w, this.wasSpin), 1 / h), this.curl), soft));
    this.wasSpin = w;
    for (const item of this.live) {
      if (item.prop) continue;
      const { mover: { shaft, gear, flip, zero } } = item;
      item.speed = tree.speeds[item.piece + 5];
      item.turned = tree.angles[item.piece] - tree.pieces[item.piece].start;
      if (shaft) { const sign = gear * (flip ? -1 : 1); shaft.speed = item.speed * sign; shaft.at = zero + item.turned * sign; }
      if (item.wheel) {
        const r = item.wheel.size / 2000;
        const [cx, cy] = tree.speedAt(0, tree.pins[item.piece]);
        const ahead = cx * Math.cos(turn) + cy * Math.sin(turn);
        item.rolled += Math.abs(item.speed * r) * h;
        const lean = w[0] * -Math.sin(turn) + w[1] * Math.cos(turn);
        if (tree.pushed.has(`wheel${item.piece}`)) item.slid += Math.abs((item.speed + lean) * r - ahead) * h;
      }
      if (item.joint && (tree.angles[item.piece] >= tree.pieces[item.piece].high - 1e-3 || tree.angles[item.piece] <= tree.pieces[item.piece].low + 1e-3)) item.endedFor += h;
    }
    // Once it leans this far nothing on it can bring it back.
    const flatness = tree.axes[0][8];
    if (robot.kind === "drone") this.tipped ||= flatness < 0.65 && this.height < robot.body.long / 1000;
    else this.tipped ||= flatness < (robot.kind === "balance" ? 0.55 : 0.5);
  }
  private readonly even = new Map<Live, number>();
  /** The turning force on a joint without its short jerks. */
  private smooth(item: Live, now: number, h: number): number {
    const next = (this.even.get(item) ?? 0) + (now - (this.even.get(item) ?? 0)) * (1 - Math.exp(-h / 0.05));
    this.even.set(item, next);
    return Math.abs(next);
  }
}
const flat = ([x, y]: V3): [number, number] => [x, y];
/** A light wheel of plastic and rubber, about a third as wide as it is high. */
const wheelMass = (wheel: Wheel) => 500 * Math.PI * (wheel.size / 2000) ** 3 * 0.66;
