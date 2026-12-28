import { compile, type Compiled, type Tools } from "./compile";
import { fromSite, tools } from "./tools";

/** Compiles in a worker of its own, so a page never waits for it and it can be stopped at any time. */
export type CompileSaid = { got: number } | { ready: true } | { run: number; made: Compiled } | { run: number; fault: string };

const port = self as unknown as { location: Location; onmessage: ((event: MessageEvent<{ run: number; code: string }>) => void) | null; postMessage: (said: CompileSaid) => void };
let ready: Promise<Tools> | null = null;
let told = 0;

port.onmessage = async ({ data: { run, code } }) => {
  try {
    ready ??= tools(fromSite(port.location.origin, (got) => {
      if (got - told < 50_000) return;
      told = got;
      port.postMessage({ got });
    }));
    const kit = await ready;
    port.postMessage({ ready: true });
    port.postMessage({ run, made: await compile(code, kit) });
  } catch (error) {
    // Without a connection the next try has to fetch again.
    ready = null;
    told = 0;
    port.postMessage({ run, fault: error instanceof Error ? error.message : String(error) });
  }
};
