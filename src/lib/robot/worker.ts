import { programs } from "../code/brains";
import type { Ask, Reply } from "./live";
import { progress, ranOf } from "./report";
import { trip } from "./sim";

const port = self as unknown as { onmessage: ((event: MessageEvent<Ask>) => void) | null; postMessage: (reply: Reply) => void };
/** Longer than this nobody waits, and for a change that is only tried it is less. */
const MOST_MS = 180_000;
const TRIAL_MS = 90_000;
port.onmessage = ({ data: { run, robot, programs: made, trial, seed } }) => {
  programs.clear();
  for (const [code, program] of made) programs.set(code, program);
  try {
    const out = trip(robot, { seed, end: Date.now() + (trial ? TRIAL_MS : MOST_MS), ...(trial ? {} : { onFrames: (frames) => port.postMessage({ run, frames }) }) });
    const ran = ranOf(robot, out, trial ? undefined : (other) => trip(other, { end: Date.now() + TRIAL_MS / 2 }));
    port.postMessage({ run, ran: trial ? { ...ran, frames: [], said: [] } : ran, progress: progress(robot, out) });
  } catch (error) {
    port.postMessage({ run, fault: error instanceof Error ? error.message : String(error) });
  }
};
