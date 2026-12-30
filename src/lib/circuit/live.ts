import type { AirAct, AirNow, Fetched } from "../air/now";
import type { Fix } from "./fix";
import type { Break, PartState } from "./engine";
import type { Program } from "../code/program";
import type { Use } from "../code/use";
import type { Circuit, TestId, TestReport } from "./types";

/** What the page asks of the worker. `wiring` starts the circuit afresh; `settings` only turns knobs and presses buttons. */
export type Ask =
  | { do: "run"; circuit: Circuit; programs: Programs }
  | { do: "set"; circuit: Circuit }
  | { do: "pace"; speed: number }
  | { do: "pause" }
  | { do: "go" }
  /** Runs on until the code of this board gets to another line. */
  | { do: "step"; part: string }
  /** Text sent to the board from the message window. */
  | { do: "type"; part: string; text: string }
  /** Something done with a phone, or a message sent over the internet. */
  | { do: "air"; act: AirAct };
/** Compiled code, by the code it was made from. */
export type Programs = [code: string, program: Program][];
/** What a board that runs code is up to. */
export interface BoardNow {
  /** What it sent since the last time, and whether there was more than could be kept. */
  said: string;
  lost: boolean;
  baud: number;
  line: number;
  /** How long it has been at that line, in seconds. */
  stuckFor: number;
  dips: number;
  full: boolean;
  crashed: boolean;
  fault: Use["fault"];
  absent: Use["absent"];
  /** Python: the program got to its end. */
  ended: boolean;
  /** The board never started, because of what is joined to one of its pins. */
  strapped: boolean;
  /** Some pins switch too fast to follow by eye. */
  pulses: boolean;
}
export type Ran =
  | { t: number; parts: Record<string, PartState>; breaks: Break[]; pace: number; boards: Record<string, BoardNow>; /** Only when it is another than before. Null when nothing has a radio. */ air?: AirNow | null; fetched?: Fetched[] }
  | { stuck: true; fault?: string };
export type TestAsk = { run: number; circuit: Circuit; test: TestId; programs: Programs };
export type TestReply = { run: number; report: TestReport } | { run: number; fixes: Fix[]; ranOut: boolean; /** There may be more to come. */ looking?: boolean };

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
  test: (circuit: Circuit, test: TestId, programs: Programs) => void;
  stop: () => void;
}
export function startTester(on: { report: (circuit: Circuit, test: TestId, report: TestReport) => void; fixes: (circuit: Circuit, fixes: Fix[], ranOut: boolean, looking: boolean) => void; fault: (why: string) => void }): Tester {
  let worker: Worker | null = null;
  let busy: (TestAsk & { answered: boolean }) | null = null;
  let run = 0;
  const start = () => {
    worker = new Worker(new URL("./testWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<TestReply>) => {
      if (!busy || data.run !== busy.run) return;
      if ("report" in data) on.report(busy.circuit, busy.test, data.report);
      else {
        on.fixes(busy.circuit, data.fixes, data.ranOut, data.looking ?? false);
        if (!data.looking) busy = null;
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      busy = null;
      on.fault(event.message || "worker");
    };
  };
  return {
    test: (circuit, test, programs) => {
      if (busy) {
        worker?.terminate();
        worker = null;
      }
      if (!worker) start();
      run += 1;
      busy = { run, circuit, test, programs, answered: false };
      worker!.postMessage({ run, circuit, test, programs } satisfies TestAsk);
    },
    stop: () => worker?.terminate(),
  };
}
