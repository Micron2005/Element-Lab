import type { Shaft } from "../circuit/engine";
import type { Hand, Item, Joint, Robot, Spot } from "./types";
import { DEG } from "./world";

const G = 9.81;
export interface Moving { joint: Joint; shaft?: Shaft; /** Where the motor stood at the start. */ zero: number }
interface Live extends Moving {
  at: number;
  speed: number;
  /** What the piece itself weighs at this joint now, in N·m, and the most it ever did. */
  needs: number;
  needsMost: number;
  /** It ran into the end of its way. */
  ended: boolean;
  /** Seconds it pushed against an end, in all. */
  endedFor: number;
}

/** What happened to the thing it was to carry. */
export interface Carried {
  state: "waits" | "held" | "falls" | "down" | "lost" | "broken";
  at: Spot;
  /** Seconds from the start: when it was first held, let go and lost. */
  taken: number | null;
  put: number | null;
  lost: number | null;
  /** The hardest squeeze, and the most that was needed to hold it, in newtons on each finger. */
  most: number;
  needs: number;
  /** Fingers closed somewhere else, with nothing between them, and how far off the nearest try was. */
  missed: number | null;
  /** They closed on it, but too weakly to lift it. */
  weak: boolean;
}
/** Two fingers that one motor closes, and what is between them. */
export class Grip {
  /** From 0, open, to 1, closed. */
  shut = 0;
  squeeze = 0;
  readonly carried: Carried;
  private slips = 0;
  private tries = 0;
  private fall = 0;
  constructor(readonly hand: Hand, private readonly item: Item, private readonly robot: Robot, private readonly shaft: Shaft | undefined, private readonly zero: number) {
    this.carried = { state: "waits", at: [...(robot.job.spots[0] ?? [0, 0])] as Spot, taken: null, put: null, lost: null, most: 0, needs: 0, missed: null, weak: false };
  }
  get gap() { return this.hand.open * (1 - this.shut); }
  /** Kilograms it adds to the end of the arm. */
  get weighs() { return this.hand.grams / 1000 + (this.carried.state === "held" ? this.item.grams / 1000 : 0); }
  step(h: number, t: number, end: Spot, felt: Spot) {
    const { hand, item, shaft, carried, robot } = this;
    const near = robot.job.near / 1000;
    const [ax, ay] = carried.at;
    const off = Math.hypot(end[0] - ax, end[1] - ay);
    const between = carried.state === "held" || ((carried.state === "waits" || carried.state === "down") && off <= near);
    const way = hand.way * DEG;
    if (shaft) {
      const sign = hand.gear * (hand.flip ? -1 : 1);
      const heavy = shaft.inertia * hand.gear ** 2 + 1e-9;
      let speed = shaft.speed / sign;
      const least = this.gap >= item.wide || carried.state === "held" ? 1 - item.wide / hand.open : 1;
      const stop = between && item.wide < hand.open ? least : 1;
      const next = this.shut + (speed * h) / way;
      let force = 0;
      if (next > stop && speed > 0) {
        // What the motor still wants to give goes into the squeeze. One turn of the motor moves both fingers.
        const left = ((stop - this.shut) * way) / h;
        force = (((speed - Math.max(0, left)) * heavy) / h) * (way / (hand.open / 1000));
        speed = Math.max(0, left);
      } else if (next < 0 && speed < 0) speed = (-this.shut * way) / h;
      this.squeeze += (Math.max(0, force) - this.squeeze) * (1 - Math.exp(-h / 0.02));
      this.shut = Math.min(1, Math.max(0, this.shut + (speed * h) / way));
      shaft.speed = speed * sign;
      shaft.at = this.zero + this.shut * way * sign;
    }
    const pull = Math.hypot(...felt);
    const needs = (item.grams / 1000) * pull / (2 * hand.grip);
    if (carried.state === "waits" || carried.state === "down") {
      const closes = between && item.wide < hand.open && this.gap <= item.wide + 0.2;
      if (closes && this.squeeze >= needs) { carried.state = "held"; carried.taken ??= t; carried.put = null; carried.weak = false; this.slips = 0; }
      else if (closes && carried.taken === null) { this.tries += h; carried.needs = Math.max(carried.needs, needs); carried.weak ||= this.tries > 0.25; }
      else if (carried.state === "waits" && !between && this.shut > 0.5 && (carried.missed === null || off < carried.missed)) carried.missed = off;
    } else if (carried.state === "held") {
      carried.at = [...end] as Spot;
      carried.needs = Math.max(carried.needs, needs);
      this.slips = this.squeeze < needs ? this.slips + h : 0;
      if (this.slips > 0.02) {
        const to = robot.job.spots[1];
        const there = to && Math.hypot(end[0] - to[0], end[1] - to[1]) <= near;
        // It is put down where something is there to carry it: at its new place, or back where it was.
        const from = robot.job.spots[0];
        if (there) { carried.state = "down"; carried.put = t; }
        else if (from && Math.hypot(end[0] - from[0], end[1] - from[1]) <= near) { carried.state = "waits"; carried.at = [...from] as Spot; }
        else { carried.state = "falls"; carried.lost = t; }
      }
    } else if (carried.state === "falls" && !robot.flat) {
      this.fall += G * h;
      carried.at = [carried.at[0], carried.at[1] - this.fall * h];
      const ground = Math.min(0, ...robot.job.spots.map(([, y]) => y)) - item.wide / 2000;
      if (carried.at[1] <= ground) { carried.at = [carried.at[0], ground]; carried.state = "lost"; }
    } else if (carried.state === "falls") carried.state = "lost";
    if (carried.state !== "falls" && carried.state !== "lost" && between) {
      carried.most = Math.max(carried.most, this.squeeze);
      if (this.squeeze > item.breaks) { carried.state = "broken"; carried.lost = t; }
    }
  }
}

/** An arm of stiff pieces, each on a joint. Every piece pulls on every joint before it. */
export class Arm {
  readonly live: Live[];
  /** What the thing at its end feels: gravity and its own speeding up, in m/s². */
  felt: Spot = [0, G];
  private went: Spot = [0, 0];
  private t = 0;
  constructor(private readonly robot: Robot, joints: Moving[], readonly grip: Grip | null = null) {
    this.live = joints.map((item) => ({ ...item, at: item.joint.rest * DEG, speed: 0, needs: 0, needsMost: 0, ended: false, endedFor: 0 }));
  }
  /** Where each joint is, and at last the end of the arm, in metres. */
  places(): Spot[] {
    const out: Spot[] = [[0, 0]];
    let a = 0;
    for (const { joint, at } of this.live) {
      a += at;
      const [x, y] = out[out.length - 1];
      out.push([x + (joint.long / 1000) * Math.cos(a), y + (joint.long / 1000) * Math.sin(a)]);
    }
    return out;
  }
  step(h: number) {
    const { live, robot } = this;
    const n = live.length;
    const g = robot.flat ? 0 : G;
    const places = this.places();
    const M = Array.from({ length: n }, () => new Float64Array(n));
    const force = new Float64Array(n);
    // Speeds of the pieces as the joints move: every weight is put where it is, with how it swings round itself.
    const spins: number[] = [];
    live.reduce((sum, { speed }, k) => (spins[k] = sum + speed), 0);
    /** What it takes to keep a point on its round path, from the joints before it. */
    const bend = (k: number, share: number): Spot => {
      let [x, y] = [0, 0];
      for (let j = 0; j <= k; j += 1) {
        const part = j === k ? share : 1;
        x -= spins[j] ** 2 * (places[j + 1][0] - places[j][0]) * part;
        y -= spins[j] ** 2 * (places[j + 1][1] - places[j][1]) * part;
      }
      return [x, y];
    };
    const add = (k: number, share: number, mass: number, round: number) => {
      const [ax, ay] = places[k];
      const [px, py] = [ax + (places[k + 1][0] - ax) * share, ay + (places[k + 1][1] - ay) * share];
      const [bx, by] = bend(k, share);
      for (let i = 0; i <= k; i += 1) {
        const [ix, iy] = [-(py - places[i][1]), px - places[i][0]];
        force[i] -= mass * (ix * bx + iy * (by + g));
        for (let j = 0; j <= k; j += 1) M[i][j] += mass * (ix * -(py - places[j][1]) + iy * (px - places[j][0])) + round;
      }
    };
    live.forEach(({ joint }, k) => {
      const mass = Math.max(1e-6, joint.grams / 1000);
      add(k, 0.5, mass, (mass * (joint.long / 1000) ** 2) / 12);
      if (k === n - 1) add(k, 1, Math.max(1e-7, robot.load / 1000 + (this.grip?.weighs ?? 0)), 0);
      // The motor of the next joint rides on the end of this piece: its weight is in the grams of the piece.
    });
    const held = live.map((item, k) => {
      const { joint, shaft } = item;
      // Without speed this is the pull of the weights alone.
      item.needs = -force[k];
      item.needsMost = Math.max(item.needsMost, Math.abs(item.needs));
      const felt = shaft ? shaft.inertia * joint.gear ** 2 : 1e-9;
      const wanted = shaft ? (shaft.speed / joint.gear) * (joint.flip ? -1 : 1) : item.speed;
      M[k][k] += felt;
      // To lift, the motor also has to make up for what its gears lose.
      const lost = !shaft ? 1 : item.needs * wanted > 0 ? 1 / shaft.keeps : 1;
      return force[k] * h * lost + M[k].reduce((sum, m, j) => sum + (m - (j === k ? felt : 0)) * live[j].speed, 0) + felt * wanted;
    });
    // (weights + motors) · new speed = what each had + what pulls.
    let stopped = live.map(() => false);
    for (let round = 0; round <= n; round += 1) {
      const next = solve(M, held, stopped);
      const past = next.map((speed, k) => { const to = (live[k].at + speed * h) / DEG; const { low, high } = live[k].joint; return (to < low && speed < 0) || (to > high && speed > 0); });
      live.forEach((item, k) => { item.ended = stopped[k]; });
      if (past.some(Boolean)) { stopped = stopped.map((was, k) => was || past[k]); continue; }
      live.forEach((item, k) => {
        if (item.ended) item.endedFor += h;
        item.speed = next[k];
        item.at += next[k] * h;
        if (!item.shaft) return;
        const ratio = item.joint.gear * (item.joint.flip ? -1 : 1);
        item.shaft.speed = next[k] * ratio;
        item.shaft.at = item.zero + (item.at - item.joint.rest * DEG) * ratio;
      });
      break;
    }
    this.t += h;
    if (!this.grip) return;
    const [end, was] = [this.places()[n], places[n]];
    const now: Spot = [(end[0] - was[0]) / h, (end[1] - was[1]) / h];
    const soft = 1 - Math.exp(-h / 0.01);
    // Lying flat, its weight still has to be held, only not in the plane that is drawn.
    this.felt = [0, 1].map((k) => this.felt[k] + ((now[k] - this.went[k]) / h + (k ? G : 0) - this.felt[k]) * soft) as Spot;
    this.went = now;
    this.grip.step(h, this.t, end, this.felt);
  }
}

function solve(M: Float64Array[], b: number[], stopped: boolean[]): number[] {
  const n = b.length;
  const m = M.map((row, r) => (stopped[r] ? [...row.map((_, c) => (c === r ? 1 : 0)), 0] : [...row, b[r]]));
  for (let k = 0; k < n; k += 1) {
    let best = k;
    for (let r = k + 1; r < n; r += 1) if (Math.abs(m[r][k]) > Math.abs(m[best][k])) best = r;
    [m[k], m[best]] = [m[best], m[k]];
    for (let r = 0; r < n; r += 1) if (r !== k) { const f = m[r][k] / m[k][k]; for (let c = k; c <= n; c += 1) m[r][c] -= f * m[k][c]; }
  }
  return m.map((row, k) => row[n] / row[k]);
}
