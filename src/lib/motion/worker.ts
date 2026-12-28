import { better, make, run } from "./better";
import type { Change, Design, Report, Test, With } from "./types";

export type Ask = { id: number } & ({ do: "test"; design: Design; test: Test } | { do: "make"; design: Design; how: With; volts: number });
export type Reply = { id: number } & ({ report: Report } | { changes: Change[] } | { made: Design });

const post = (reply: Reply) => (self as unknown as Worker).postMessage(reply);
let newest = 0;
const rest = () => new Promise((done) => setTimeout(done));

self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  newest = data.id;
  if (data.do === "make") return post({ id: data.id, made: make(data.design, data.how, data.volts) });
  // Quick typing sends many designs: only the last one is worth working out.
  await rest();
  if (newest !== data.id) return;
  post({ id: data.id, report: run(data.design, data.test) });
  const search = better(data.design, data.test);
  for (;;) {
    await rest();
    if (newest !== data.id) return;
    const step = search.next();
    if (step.done) return post({ id: data.id, changes: step.value });
  }
};
