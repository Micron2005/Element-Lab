/**
 * The time that a test and the search for fixes are held to, and a count of the work the simulator has done.
 *
 * It is the real clock. A test of the app itself may put one in its place that counts work instead of seconds,
 * so that what it says about time does not hang on how busy the machine is.
 */
export const clock = { now: (): number => Date.now(), steps: 0 };
