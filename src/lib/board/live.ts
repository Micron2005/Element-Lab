import type { Programs } from "../circuit/live";
import type { Circuit } from "../circuit/types";
import type { Repair } from "./check";
import type { Amps, Finished, Made } from "./make";
import type { Board } from "./types";

/** What the page asks for. `new` also chooses copper and fills, `move` joins parts again that were moved. */
export type Job = { do: "new" } | { do: "make" } | { do: "route"; keep: boolean } | { do: "look" } | { do: "fix"; fix: Repair } | { do: "move"; parts: string[] } | { do: "files" };
export interface Flow { key: string; amps: Amps; whole: boolean }
export interface BoardAsk { run: number; circuit: Circuit; board: Board; job: Job; programs: Programs; flow: Flow | null; key: string }
export type BoardReply = { run: number; done: number } | { run: number; flow: Flow; made: Made; helped: boolean; finished?: Finished } | { run: number; fault: string };

export interface BoardWorker { ask: (ask: Omit<BoardAsk, "run" | "flow">) => void; stop: () => void }
/** One job at a time. A new one takes the place of the one that is running. */
export function startBoards(on: { done: (done: number) => void; made: (ask: BoardAsk, reply: Extract<BoardReply, { made: Made }>) => void; fault: (why: string) => void }): BoardWorker {
  let worker: Worker | null = null;
  let busy: BoardAsk | null = null;
  let run = 0;
  // Finding out what flows takes longest, so it is kept for as long as the circuit stays the same.
  let flow: Flow | null = null;
  const start = () => {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<BoardReply>) => {
      if (!busy || data.run !== busy.run) return;
      if ("done" in data) return on.done(data.done);
      const asked = busy;
      busy = null;
      if ("fault" in data) return on.fault(data.fault);
      flow = data.flow;
      on.made(asked, data);
    };
    worker.onerror = (event) => { event.preventDefault(); busy = null; on.fault(event.message || "worker"); };
  };
  return {
    ask: (ask) => {
      if (busy) { worker?.terminate(); worker = null; }
      if (!worker) start();
      busy = { ...ask, run: (run += 1), flow: flow?.key === ask.key ? flow : null };
      worker!.postMessage(busy);
    },
    stop: () => { worker?.terminate(); worker = null; busy = null; },
  };
}
