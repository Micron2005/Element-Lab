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

/**
 * Steps that count as one millisecond for a whole file of tests. Measured over all the tests of circuits on a busy machine:
 * circuits without a program did 28 steps a millisecond over all and up to 69, those with one 12 over all and up to 116.
 * Set near the fast end on purpose. A test then gets at least the work a quick, idle machine would do in its 10 or 30 seconds,
 * so nothing is cut short here that the app would have had time for. The longest test here needs 287 000 steps; 30 s are 1 500 000.
 */
export const SUITE_STEPS_PER_MS = 50;

/**
 * Puts the clock of work in place for as long as a test file runs. Named in vitest.config.ts by way of clockSetup.ts.
 *
 * A test of a circuit is given 10 s, or 30 s with a program, and a search for fixes its own time. On the real clock a busy machine
 * uses that up sooner, and a verdict turns to "not known". On this one the same test stops after the same work on every run.
 * `byWork` still works inside it, with its own count: it starts from where this clock stands.
 */
export function onWorkClock(): void {
  const [from, zero] = [clock.steps, clock.now()];
  clock.now = () => zero + (clock.steps - from) / SUITE_STEPS_PER_MS;
}
