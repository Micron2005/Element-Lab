import type { Shaft } from "../circuit/engine";
import type { Joint, Robot, Spot } from "./types";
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

/** An arm of stiff pieces, each on a joint. Every piece pulls on every joint before it. */
export class Arm {
  readonly live: Live[];
  constructor(private readonly robot: Robot, joints: Moving[]) {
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
      if (k === n - 1) add(k, 1, Math.max(1e-7, robot.load / 1000), 0);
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
