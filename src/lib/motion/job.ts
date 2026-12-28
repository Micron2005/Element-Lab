import type { Job } from "./types";

/** Part of the force that gears lose. */
export const gearKeeps = (gear: number) => (gear === 1 ? 1 : gear <= 10 && gear >= 0.1 ? 0.92 : gear <= 60 ? 0.8 : 0.65);
/** Part of the force a plain greased screw passes on. */
export const SCREW_KEEPS = 0.4;
/** Kilogram square metres of the thing that is swung, and the turning force its weight asks at worst, with the rubbing. */
export const armOf = (job: Job) => ({ inertia: job.armKg * (job.arm / 1000) ** 2, weight: job.upright ? job.armKg * 9.81 * (job.arm / 1000) : 0, rub: job.rub });
/** Share of the time it is moving, and that it is kept in place at the far end. */
export function shares(job: Job, seconds = job.within) {
  const moving = Math.min(1, (job.often * seconds) / 60);
  return { moving, kept: Math.min(1 - moving, (job.often * job.keep) / 60) };
}

export interface Need {
  /** At the thing it turns or moves. */
  out: { rpm: number; torque: number };
  /** At the motor, at the worst moment. */
  rpm: number;
  torque: number;
  watts: number;
  /** What warms it just as much, all the time. Only less than the worst moment for jobs that rest in between. */
  long: { rpm: number; torque: number };
}
/** What the job asks at the thing it turns, and what that is at the motor. `own` is the motor's own kg m², which it has to swing as well. */
export function needOf(job: Job, own = 0): Need {
  let [rpm, torque] = [job.rpm, job.torque];
  const keeps = gearKeeps(job.gear);
  if (job.kind === "turn") {
    // Speeding up for the first half of the way, braking for the second.
    const way = (job.angle * Math.PI) / 180;
    const { inertia, weight, rub } = armOf(job);
    const speeding = (4 * way) / job.within ** 2;
    const still = weight + rub;
    const fast = inertia * speeding;
    const mine = own * speeding * job.gear;
    const { moving, kept } = shares(job);
    const at = (force: number) => force / job.gear / keeps;
    const [peak, usual, held] = [at(fast + still) + mine, Math.hypot(at(fast) + mine, at(still)), at(weight)];
    const omega = (2 * way) / job.within;
    return { out: { rpm: omega * (30 / Math.PI), torque: fast + still }, rpm: omega * (30 / Math.PI) * job.gear, torque: peak, watts: (fast + still) * omega, long: { rpm: (omega / 2) * (30 / Math.PI) * job.gear * moving, torque: Math.sqrt(moving * usual ** 2 + kept * held ** 2) } };
  }
  if (job.kind === "push" || job.kind === "hold") {
    // Through a screw: each turn moves it on by one thread.
    const speed = job.kind === "hold" ? 0 : job.travel / job.within;
    rpm = (speed / job.screw) * 60;
    const turned = (force: number) => (force * job.screw) / 1000 / (2 * Math.PI) / SCREW_KEEPS;
    torque = turned(job.force);
    const { moving } = job.kind === "hold" ? { moving: 1 } : shares(job);
    // The first quarter of the way is for getting up to speed, the load and the motor itself.
    const quarter = job.within / 4;
    const load = turned((job.moveKg * speed) / 1000 / quarter) / job.gear / keeps;
    const mine = (own * rpm * job.gear * Math.PI) / 30 / quarter;
    const at = { rpm: rpm * job.gear, torque: torque / job.gear / keeps };
    return { out: { rpm, torque }, rpm: at.rpm, torque: at.torque + load + mine, watts: (job.force * speed) / 1000, long: { rpm: at.rpm * moving, torque: Math.hypot(at.torque, (load + mine) / Math.SQRT2) * Math.sqrt(moving) } };
  }
  if (job.kind === "lift") {
    const radius = job.drum / 2000;
    torque = job.liftKg * 9.81 * radius;
    rpm = (job.liftSpeed / radius) * (30 / Math.PI);
  } else if (job.kind === "drive") {
    const radius = job.wheel / 2000;
    const speed = job.kmh / 3.6;
    const angle = Math.atan(job.slope / 100);
    // Tyres on a road take about 1.5 % of the weight; the air about half of what it would on a flat plate.
    const force = job.driveKg * 9.81 * (Math.sin(angle) + 0.015 * Math.cos(angle)) + 0.5 * 1.2 * 0.5 * job.front * speed ** 2;
    torque = force * radius;
    rpm = (speed / radius) * (30 / Math.PI);
  }
  const watts = (torque * rpm * Math.PI) / 30;
  const at = { rpm: rpm * job.gear, torque: torque / job.gear / keeps };
  return { out: { rpm, torque }, ...at, watts, long: at };
}
