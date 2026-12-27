import type { Fix } from "./fix";
import type { Break, PartState } from "./engine";
import type { Circuit, TestId, TestReport } from "./types";

/** What the page asks of the worker. `wiring` starts the circuit afresh; `settings` only turns knobs and presses buttons. */
export type Ask =
  | { do: "run"; circuit: Circuit }
  | { do: "set"; circuit: Circuit }
  | { do: "pace"; speed: number }
  | { do: "pause" }
  | { do: "go" };
export type Ran =
  | { t: number; parts: Record<string, PartState>; breaks: Break[]; pace: number }
  | { stuck: true; fault?: string };
export type TestAsk = { run: number; circuit: Circuit; test: TestId };
export type TestReply = { run: number; report: TestReport } | { run: number; fixes: Fix[]; ranOut: boolean };

export interface Live {
  ask: (ask: Ask) => void;
  stop: () => void;
}
export function startLive(onRan: (ran: Ran) => void): Live {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<Ran>) => onRan(event.data);
  worker.onerror = (event) => {
    event.preventDefault();
    onRan({ stuck: true, fault: event.message || "worker" });
  };
  return { ask: (ask) => worker.postMessage(ask), stop: () => worker.terminate() };
}

export interface Tester {
  /** Tests the newest circuit. One that is still being tested is given up, as its answer is no longer wanted. */
  test: (circuit: Circuit, test: TestId) => void;
  stop: () => void;
}
export function startTester(on: { report: (circuit: Circuit, test: TestId, report: TestReport) => void; fixes: (circuit: Circuit, fixes: Fix[], ranOut: boolean) => void; fault: (why: string) => void }): Tester {
  let worker: Worker | null = null;
  let busy: (TestAsk & { answered: boolean }) | null = null;
  let run = 0;
  const start = () => {
    worker = new Worker(new URL("./testWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<TestReply>) => {
      if (!busy || data.run !== busy.run) return;
      if ("report" in data) on.report(busy.circuit, busy.test, data.report);
      else {
        on.fixes(busy.circuit, data.fixes, data.ranOut);
        busy = null;
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      busy = null;
      on.fault(event.message || "worker");
    };
  };
  return {
    test: (circuit, test) => {
      if (busy) {
        worker?.terminate();
        worker = null;
      }
      if (!worker) start();
      run += 1;
      busy = { run, circuit, test, answered: false };
      worker!.postMessage({ run, circuit, test } satisfies TestAsk);
    },
    stop: () => worker?.terminate(),
  };
}
