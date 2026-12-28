import type { Compiled } from "./compile";
import type { CompileSaid } from "./compileWorker";

/** Real code for this chip takes about a second. Code that keeps the compiler busy for this long never gets done. */
const LONGEST_MS = 60_000;

export interface Compiler {
  /** Resolves to null when it was stopped, or when newer code was asked for. */
  compile: (code: string) => Promise<Compiled | null>;
  stop: () => void;
}
/** `onGot` tells how many bytes have come in while the compiler itself is being fetched, which only happens once. */
export function startCompiler(onGot: (bytes: number | null) => void): Compiler {
  let worker: Worker | null = null;
  let run = 0;
  let busy: { run: number; done: (made: Compiled | null) => void; fail: (why: Error) => void } | null = null;
  let timer = 0;
  const end = (kill: boolean) => {
    window.clearTimeout(timer);
    if (kill) {
      worker?.terminate();
      worker = null;
    }
    const was = busy;
    busy = null;
    onGot(null);
    return was;
  };
  const start = () => {
    worker = new Worker(new URL("./compileWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<CompileSaid>) => {
      if ("got" in data) return onGot(data.got);
      if ("ready" in data) {
        onGot(null);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => end(true)?.done({ mistakes: [{ id: "endless", line: 0, column: 0, raw: "" }], said: "" }), LONGEST_MS);
        return;
      }
      if (data.run !== busy?.run) return;
      if ("fault" in data) end(false)?.fail(new Error(data.fault));
      else end(false)?.done(data.made);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      end(true)?.fail(new Error(event.message || "worker"));
    };
  };
  return {
    compile: (code) => new Promise((done, fail) => {
      if (busy) end(true)?.done(null);
      if (!worker) start();
      run += 1;
      busy = { run, done, fail };
      worker!.postMessage({ run, code });
    }),
    stop: () => end(true)?.done(null),
  };
}
