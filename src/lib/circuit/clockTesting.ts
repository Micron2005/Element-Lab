import { clock } from "./clock";

/** Steps of the simulation that count as one millisecond on the clock of work: what one busy core does with a board that blinks a light. */
export const STEPS_PER_MS = 12;

/**
 * Runs something on a clock that counts work instead of seconds, and hands it a way to ask how much has been spent.
 *
 * A test or a search for fixes that is given 3000 ms then stops after 36 000 steps of the simulation, on any machine and however busy it is.
 * So what a test says about time, that something stops when its time is up or is done well inside it, is the same on every run.
 */
export function byWork<T>(run: (spent: () => number) => T): T {
  const real = clock.now;
  const [from, zero] = [clock.steps, real()];
  const spent = () => (clock.steps - from) / STEPS_PER_MS;
  clock.now = () => zero + spent();
  try { return run(spent); } finally { clock.now = real; }
}
