import type { Job } from "./types";

/** Part of the force that gears lose. */
export const gearKeeps = (gear: number) => (gear === 1 ? 1 : gear <= 10 && gear >= 0.1 ? 0.92 : gear <= 60 ? 0.8 : 0.65);

/** What the job asks at the thing it turns, and what that is at the motor. */
export function needOf(job: Job): { out: { rpm: number; torque: number }; rpm: number; torque: number; watts: number } {
  let [rpm, torque] = [job.rpm, job.torque];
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
  return { out: { rpm, torque }, rpm: rpm * job.gear, torque: torque / job.gear / gearKeeps(job.gear), watts };
}
