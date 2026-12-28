import type { Change, Design, Kind, Report, Test } from "./types";
import type { Ask, Reply } from "./worker";

export interface Tester {
  test: (design: Design, test: Test) => void;
  make: (design: Design, kind: Kind, volts: number) => void;
  stop: () => void;
}
/** Works everything out beside the page, so the page never stops. Answers to older questions are dropped. */
export function startTester(on: { report: (design: Design, test: Test, report: Report) => void; changes: (design: Design, test: Test, changes: Change[]) => void; made: (design: Design) => void; fault: (why: string) => void }): Tester {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  let id = 0;
  let asked: Ask | null = null;
  const send = (ask: Ask) => { asked = ask; worker.postMessage(ask); };
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    if (!asked || data.id !== asked.id) return;
    if ("made" in data) on.made(data.made);
    else if (asked.do === "test") {
      if ("report" in data) on.report(asked.design, asked.test, data.report);
      else on.changes(asked.design, asked.test, data.changes);
    }
  };
  worker.onerror = (event) => { event.preventDefault(); on.fault(event.message || "worker"); };
  return {
    test: (design, test) => send({ id: (id += 1), do: "test", design, test }),
    make: (design, kind, volts) => send({ id: (id += 1), do: "make", design, kind, volts }),
    stop: () => worker.terminate(),
  };
}
