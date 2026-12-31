import type { Design } from "../build/types";
import type { Programs } from "../circuit/live";
import type { Circuit } from "../circuit/types";
import type { Project, ProjectReport, Step } from "./types";

/** What the page asks of the worker: one whole test. The programs come built, as the worker has no compiler. */
export interface ProjectAsk {
  run: number;
  project: Project;
  body: Design | null;
  circuit: Circuit | null;
  programs: Programs;
  /** The boards whose program could not be built. */
  broken: string[];
}
export type ProjectReply = { run: number; step: Step } | { run: number; report: ProjectReport } | { run: number; fault: string };

export interface ProjectTester {
  /** Tests this project. One that is still being tested is given up: its answer is no longer wanted. */
  test: (ask: Omit<ProjectAsk, "run">) => void;
  /** Gives up the test that runs. Nothing more is heard of it. */
  stop: () => void;
}

/** The engines are slow and block the thread they run on, so they get one of their own. Stopping ends that thread, and the next test starts a new one. */
export function startProjectTester(on: { step: (step: Step) => void; report: (report: ProjectReport) => void; fault: (why: string) => void }): ProjectTester {
  let worker: Worker | null = null;
  let run = 0;
  let busy = false;
  const end = () => {
    if (busy) worker?.terminate();
    if (busy) worker = null;
    busy = false;
  };
  const start = () => {
    const made = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    made.onmessage = ({ data }: MessageEvent<ProjectReply>) => {
      if (made !== worker || !busy || data.run !== run) return;
      if ("step" in data) return on.step(data.step);
      busy = false;
      if ("report" in data) on.report(data.report);
      else { made.terminate(); worker = null; on.fault(data.fault); }
    };
    made.onerror = (event) => {
      event.preventDefault();
      if (made !== worker) return;
      made.terminate();
      worker = null;
      if (!busy) return;
      busy = false;
      on.fault(event.message || "worker");
    };
    worker = made;
  };
  return {
    test: (ask) => {
      end();
      if (!worker) start();
      run += 1;
      busy = true;
      worker!.postMessage({ ...ask, run } satisfies ProjectAsk);
    },
    stop: () => {
      end();
      // An idle one is let go too: the page is going away.
      worker?.terminate();
      worker = null;
    },
  };
}
