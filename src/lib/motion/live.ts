import type { Change, Design, Report, Test, With } from "./types";
import type { Ask, Reply } from "./worker";

export interface Tester {
  test: (design: Design, test: Test) => void;
  make: (design: Design, how: With, volts: number) => void;
  stop: () => void;
}
/** Works everything out beside the page, so the page never stops. Answers to older questions are dropped. Looking for a size takes long, so that has a worker of its own and tests go on meanwhile. */
export function startTester(on: { report: (design: Design, test: Test, report: Report) => void; changes: (design: Design, test: Test, changes: Change[]) => void; made: (design: Design, asked: Design) => void; fault: (why: string) => void }): Tester {
  const start = () => {
    const made = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    made.onerror = (event) => { event.preventDefault(); on.fault(event.message || "worker"); };
    return made;
  };
  const worker = start();
  let maker: Worker | null = null;
  let id = 0;
  let asked: Extract<Ask, { do: "test" }> | null = null;
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    if (!asked || data.id !== asked.id) return;
    if ("report" in data) on.report(asked.design, asked.test, data.report);
    else if ("changes" in data) on.changes(asked.design, asked.test, data.changes);
  };
  return {
    test: (design, test) => { asked = { id: (id += 1), do: "test", design, test }; worker.postMessage(asked); },
    make: (design, how, volts) => {
      maker?.terminate();
      const own = (maker = start());
      own.onmessage = ({ data }: MessageEvent<Reply>) => { own.terminate(); if (maker === own) maker = null; if ("made" in data) on.made(data.made, design); };
      own.postMessage({ id: 0, do: "make", design, how, volts } satisfies Ask);
    },
    stop: () => { worker.terminate(); maker?.terminate(); },
  };
}
