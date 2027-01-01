import type { Shaft } from "../circuit/engine";
import type { Robot, Spot, Wheel } from "./types";
import { DEG, FLOORS, footOf, slopeAt, touches, turnBy, wallsOf, type Box, type Hit } from "./world";

const G = 9.81;
/** Rubber on a clean hard floor. */
export const RUBBER = 0.9;
/** A ball in a socket slides a little inside it. */
const BALL_RUB = 0.05;
/** The small rollers of a wheel that goes sideways turn on plain pins, under a load. */
const ROLLER_RUB = 0.08;
/** A track bends round its wheels all the time, and that costs this share of the weight on top of what the floor takes. */
const BELT = 0.05;
/** Which way a wheel pushes on the floor, away from straight ahead. */
const SLANT = { none: 0, across: 0, left: 45, right: -45 } as const;

export interface Turning { wheel: Wheel; shaft?: Shaft; steer?: Shaft; /** Where the motor stood at the start, and the angle of the servo that is straight ahead. */ zero: number; middle: number }
interface Live extends Turning {
  /** Radians a second, and turned since the start. */
  spin: number;
  turned: number;
  radius: number;
  /** What the wheel itself takes to get going. */
  own: number;
  press: number;
  /** Metres its rim slid over the floor while it was driven. */
  slid: number;
  rolled: number;
  /** What it last gave the floor. */
  pushed: number;
  /** N·m at the wheel that a driven one has to give here just to keep going at a steady speed: its share of the pull of the slope and of what rolling costs. Smoothed over a tenth of a second. */
  needs: number;
  /** Where it stands on the floor, from the middle of the robot, in metres. A track does so all along its length. */
  feet: Spot[];
}
/** Places along a track that carry its weight. */
const LINKS = 5;

/** How the weight spreads over what the robot stands on, as if each stood on a stiff spring. A point that would have to pull is off the floor. */
export function pressOn(points: { x: number; y: number }[], mass: number, x: number, y: number): number[] | null {
  let down = points.map(() => true);
  for (let round = 0; round <= points.length; round += 1) {
    const used = points.filter((_, k) => down[k]);
    if (used.length < 3) return null;
    // Force = a + b·x + c·y, so that the sum is the weight and it pulls at the middle of the weight.
    const m = [[0, 0, 0, mass * G], [0, 0, 0, mass * G * x], [0, 0, 0, mass * G * y]];
    for (const point of used) for (const [r, w] of [1, point.x, point.y].entries()) { m[r][0] += w; m[r][1] += w * point.x; m[r][2] += w * point.y; }
    const size = Math.max(1e-6, ...used.map((point) => Math.hypot(point.x, point.y)));
    for (let k = 0; k < 3; k += 1) {
      let best = k;
      for (let r = k + 1; r < 3; r += 1) if (Math.abs(m[r][k]) > Math.abs(m[best][k])) best = r;
      [m[k], m[best]] = [m[best], m[k]];
      if (Math.abs(m[k][k]) < 1e-9 * (k ? size ** 2 : 1)) return null;
      for (let r = 0; r < 3; r += 1) if (r !== k) { const f = m[r][k] / m[k][k]; for (let c = k; c < 4; c += 1) m[r][c] -= f * m[k][c]; }
    }
    const [a, b, c] = [0, 1, 2].map((k) => m[k][3] / m[k][k]);
    const force = points.map((point, k) => (down[k] ? a + b * point.x + c * point.y : 0));
    if (force.every((value) => value >= -1e-6 * mass)) return force.map((value) => Math.max(0, value));
    const worst = force.indexOf(Math.min(...force));
    down = down.map((is, k) => is && k !== worst);
  }
  return null;
}

/** A robot on wheels in its room. Motors push it, and it pushes back on them. */
export class Drive {
  x: number;
  y: number;
  turn: number;
  vx = 0;
  vy = 0;
  spin = 0;
  tipped = false;
  private loose = 0;
  hits: Hit[] = [];
  readonly live: Live[];
  readonly walls: Box[];
  private press: number[] = [];
  private readonly mass: number;
  private readonly round: number;
  /** Speed gained in the last moment, smoothed, which moves the weight from one wheel to another. */
  private ax = 0;
  private ay = 0;
  private slope: Spot = [0, 0];

  constructor(private readonly robot: Robot, wheels: Turning[]) {
    const { body, world } = robot;
    [this.x, this.y, this.turn] = [world.start.x, world.start.y, world.start.turn * DEG];
    this.mass = body.grams / 1000;
    // Its weight is spread evenly over the whole plate.
    this.round = (this.mass * ((body.long / 1000) ** 2 + (body.wide / 1000) ** 2)) / 12 + 1e-9;
    this.walls = wallsOf(world, true);
    this.live = wheels.map((item) => {
      const radius = item.wheel.size / 2000;
      // A light wheel of plastic and rubber, about a third as wide as it is high.
      const { kind, x, y, long } = item.wheel;
      // The belt of a track, about as heavy as a bar of rubber round both of its wheels, moves with them.
      const weighs = 500 * Math.PI * radius ** 3 * 0.66 * (kind === "track" ? 2 + (2 * long) / 1000 / (Math.PI * radius) : 1);
      const feet = kind === "track" ? Array.from({ length: LINKS }, (_, k): Spot => [(x + long * (k / (LINKS - 1) - 0.5)) / 1000, y / 1000]) : [[x / 1000, y / 1000] as Spot];
      return { ...item, spin: 0, turned: 0, radius, own: kind === "ball" ? 0 : 0.6 * weighs * radius ** 2, press: 0, slid: 0, rolled: 0, pushed: 0, needs: 0, feet };
    });
  }

  /** What a sensor on it feels: the push of everything but gravity, in g, and how fast it turns, in degrees a second. */
  motion(x: number, y: number): { push: [number, number, number]; spin: [number, number, number] } {
    const [rx, ry] = turnBy(x / 1000, y / 1000, this.turn);
    const [px, py] = this.slope;
    const [fx, fy] = turnBy((this.ax - this.spin ** 2 * rx) / G - px, (this.ay - this.spin ** 2 * ry) / G - py, -this.turn);
    return { push: [fx, fy, Math.sqrt(Math.max(0, 1 - px * px - py * py))], spin: [0, 0, this.spin / DEG] };
  }
  /** One short moment, after the motors have had theirs. */
  step(h: number) {
    const { robot, live, mass, round } = this;
    const { body, world } = robot;
    const floor = FLOORS[world.floor];
    const [px, py] = slopeAt(world, this.x, this.y);
    const flat = Math.sqrt(Math.max(0, 1 - px * px - py * py));
    const before = [this.vx, this.vy];
    this.vx += px * G * h;
    this.vy += py * G * h;
    // On a slope, or while it speeds up, the weight leans to one side. The higher it is, the more.
    const [leanX, leanY] = turnBy(px - this.ax / G, py - this.ay / G, -this.turn);
    const press = pressOn(live.flatMap(({ feet }) => feet.map(([x, y]) => ({ x, y }))), mass * flat, body.ahead / 1000 + (leanX / flat) * (body.high / 1000), (leanY / flat) * (body.high / 1000));
    // For an instant a wheel may lift. Only when it stays like that does the robot fall over.
    this.loose = press ? 0 : this.loose + h;
    if (this.loose > 0.12) { this.tipped = true; return; }

    if (press) this.press = press;
    let place = 0;
    const parts = live.flatMap((item) => {
      const { wheel, shaft, steer, radius, own } = item;
      const at = place;
      place += item.feet.length;
      item.press = 0;
      for (let k = at; k < place; k += 1) item.press += this.press[k] ?? 0;
      const sign = wheel.flip ? -1 : 1;
      const way = this.turn + (steer ? steer.at - item.middle : 0);
      // The motor sped up by itself in this moment, and the wheel comes along.
      const felt = shaft ? shaft.inertia * wheel.gear ** 2 : 0;
      if (shaft) item.spin = (felt * ((shaft.speed / wheel.gear) * sign) + own * item.spin) / (felt + own);
      const slant = SLANT[wheel.rollers] * DEG;
      const [dx, dy] = [Math.cos(way + slant), Math.sin(way + slant)];
      // Under a load, the gears of a driven wheel lose some on top. When the floor turns the motor they lose it the other way.
      const lost = !shaft || !item.pushed ? 1 : item.pushed * item.spin > 0 ? 1 / shaft.keeps : shaft.keeps;
      // How much of what the rim does goes along the push, and how much goes across it, where the rollers let it slide.
      const [rim, rimAcross] = [Math.cos(slant), -Math.sin(slant)];
      return item.feet.map(([fx, fy], n) => {
        const press = this.press[at + n] ?? 0;
        const [rx, ry] = turnBy(fx, fy, this.turn);
        const arm = (ax: number, ay: number) => rx * ay - ry * ax;
        const most = wheel.kind === "ball" ? BALL_RUB * press * h : wheel.grip * floor.grip * press * h;
        return {
          item, rx, ry, dx, dy, rim, rimAcross, heavy: felt + own, lost, most, slides: wheel.rollers === "none" ? null : Math.min(most, ROLLER_RUB * press * h),
          // Rolling costs a little of the weight, always against the way it goes.
          roll: wheel.kind === "ball" ? 0 : (floor.roll + (wheel.kind === "track" ? BELT : 0)) * press * h * radius,
          rolls: 0, along: 0, across: 0, inAlong: 1 / mass + arm(dx, dy) ** 2 / round, inAcross: 1 / mass + arm(-dy, dx) ** 2 / round, ball: wheel.kind === "ball",
        };
      });
    });
    // The hand sum for a climb: weight × (slope + rolling) × wheel radius, shared by the wheels that are driven. Speeding up and turning on the spot are not in it.
    const driven = live.filter((item) => item.shaft && item.wheel.kind !== "ball");
    const pace = Math.hypot(this.vx, this.vy);
    const ahead = driven.reduce((sum, item) => sum + item.spin, 0) < 0 ? -1 : 1;
    const [wx, wy] = pace > 0.02 ? [this.vx / pace, this.vy / pace] : [ahead * Math.cos(this.turn), ahead * Math.sin(this.turn)];
    const climb = Math.max(0, -mass * G * (px * wx + py * wy));
    const rolling = live.reduce((sum, item) => sum + item.press * (item.wheel.kind === "ball" ? BALL_RUB : floor.roll + (item.wheel.kind === "track" ? BELT : 0)), 0);
    for (const item of driven) item.needs += (((climb + rolling) * item.radius) / driven.length - item.needs) * (1 - Math.exp(-h / 0.1));
    const push = (rx: number, ry: number, fx: number, fy: number) => { this.vx += fx / mass; this.vy += fy / mass; this.spin += (rx * fy - ry * fx) / round; };
    this.hits = touches(footOf(robot, this.x, this.y, this.turn), this.walls);
    const walls = this.hits.map((hit) => ({ hit, rx: hit.x - this.x, ry: hit.y - this.y, out: 0, side: 0 }));
    for (let pass = 0; pass < 12; pass += 1) {
      for (const part of parts) {
        const { item, rx, ry, dx, dy, rim, rimAcross, most, slides, ball } = part;
        const vx = this.vx - this.spin * ry;
        const vy = this.vy + this.spin * rx;
        const inRim = ball ? 0 : (item.radius ** 2 * part.lost) / part.heavy;
        const slip = vx * dx + vy * dy - (ball ? 0 : item.spin * item.radius * rim);
        const side = vy * dx - vx * dy - (ball ? 0 : item.spin * item.radius * rimAcross);
        let along = part.along - slip / (part.inAlong + inRim * rim ** 2);
        let across = part.across - side / (part.inAcross + inRim * rimAcross ** 2);
        const both = Math.hypot(along, across);
        if (slides !== null) { along = Math.min(most, Math.max(-most, along)); across = Math.min(slides, Math.max(-slides, across)); }
        else if (both > most) { along *= most / both; across *= most / both; }
        const [a, c] = [along - part.along, across - part.across];
        [part.along, part.across] = [along, across];
        push(rx, ry, a * dx - c * dy, a * dy + c * dx);
        if (ball) continue;
        item.spin -= ((a * rim + c * rimAcross) * item.radius * part.lost) / part.heavy;
        const rolls = Math.min(part.roll, Math.max(-part.roll, part.rolls - item.spin * part.heavy));
        item.spin += (rolls - part.rolls) / part.heavy;
        part.rolls = rolls;
      }
      for (const wall of walls) {
        const { hit: { nx, ny, deep }, rx, ry } = wall;
        const v = (this.vx - this.spin * ry) * nx + (this.vy + this.spin * rx) * ny;
        const weight = 1 / mass + (rx * ny - ry * nx) ** 2 / round;
        const out = Math.max(0, wall.out - (v - Math.min(0.2, Math.max(0, deep - 5e-4) * 40)) / weight);
        push(rx, ry, (out - wall.out) * nx, (out - wall.out) * ny);
        wall.out = out;
        const along = (this.vx - this.spin * ry) * -ny + (this.vy + this.spin * rx) * nx;
        const weightAlong = 1 / mass + (rx * nx + ry * ny) ** 2 / round;
        const side = Math.min(0.3 * out, Math.max(-0.3 * out, wall.side - along / weightAlong));
        push(rx, ry, (side - wall.side) * -ny, (side - wall.side) * nx);
        wall.side = side;
      }
    }
    for (const item of live) {
      const mine = parts.filter((part) => part.item === item);
      item.turned += item.spin * h;
      if (item.shaft) {
        const ratio = item.wheel.gear * (item.wheel.flip ? -1 : 1);
        item.shaft.speed = item.spin * ratio;
        item.shaft.at = item.zero + item.turned * ratio;
      }
      item.pushed = mine.reduce((sum, part) => sum + part.along * part.rim + part.across * part.rimAcross, 0);
      if (item.wheel.kind === "ball") continue;
      const [ox, oy] = turnBy(item.wheel.x / 1000, item.wheel.y / 1000, this.turn);
      const way = this.turn + (item.steer ? item.steer.at - item.middle : 0);
      const { dx, dy, rim } = mine[0];
      const [gx, gy] = [this.vx - this.spin * oy, this.vy + this.spin * ox];
      // Slanted rollers go along with whatever is across their push, so only what is missing along it is a slip.
      const ground = item.wheel.rollers === "none" ? gx * Math.cos(way) + gy * Math.sin(way) : (gx * dx + gy * dy) / rim;
      item.rolled += Math.abs(item.spin * item.radius) * h;
      if (item.shaft) item.slid += Math.abs(item.spin * item.radius - ground) * h;
    }
    const soft = 1 - Math.exp(-h / 0.05);
    this.ax += ((this.vx - before[0]) / h - this.ax) * soft;
    this.ay += ((this.vy - before[1]) / h - this.ay) * soft;
    this.slope = [px, py];
    this.x += this.vx * h;
    this.y += this.vy * h;
    this.turn += this.spin * h;
  }
}
