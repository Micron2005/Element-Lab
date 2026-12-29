import { programs } from "../code/brains";
import { pinAmps } from "./amps";
import type { BoardAsk, BoardReply, Flow } from "./live";
import { autoRoute, finish, freeParts, look, makeBoard, repair, suggest, type Made } from "./make";

const port = self as unknown as { onmessage: ((event: MessageEvent<BoardAsk>) => void) | null; postMessage: (reply: BoardReply) => void };
port.onmessage = ({ data }) => {
  const { run, circuit, board, job, key } = data;
  try {
    programs.clear();
    for (const [code, program] of data.programs) programs.set(code, program);
    const flow: Flow = data.flow ?? { key, ...pinAmps(circuit, Date.now() + 6000) };
    const { amps } = flow;
    const tell = (done: number) => port.postMessage({ run, done });
    let made: Made | null = null;
    if (job.do === "new") made = makeBoard(circuit, suggest(circuit, board, amps), amps, { tell });
    else if (job.do === "make") made = makeBoard(circuit, board, amps, { tell });
    else if (job.do === "route") made = autoRoute(circuit, board, amps, { keep: job.keep });
    else if (job.do === "move") made = autoRoute(circuit, freeParts(circuit, board, new Set(job.parts)), amps, { keep: true });
    else if (job.do === "fix") made = repair(circuit, board, amps, job.fix);
    port.postMessage({ run, flow, made: made ?? look(circuit, board, amps), helped: Boolean(made), ...(job.do === "files" ? { finished: finish(circuit, board) } : {}) });
  } catch (error) {
    port.postMessage({ run, fault: error instanceof Error ? error.message : String(error) });
  }
};
