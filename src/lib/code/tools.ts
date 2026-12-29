import { unpack, type Tools } from "./compile";

/** Gets the compiler and runs it. In the browser this only happens inside a worker of its own, which can be stopped at any time. */

/** Changes whenever one of the files does, so an old copy is never mixed with a new one. */
export const TOOLS_AT = "/uno/1/";
/** What has to come in the first time. */
export const TOOLS_BYTES = 5_370_000;
const KEPT = "elementlab.uno.1";

interface Module {
  FS: { mkdirTree: (path: string) => void; writeFile: (path: string, data: Uint8Array | string) => void; readFile: (path: string) => Uint8Array };
  HEAP32: Int32Array;
  _malloc: (size: number) => number;
  _start: (count: number, table: number) => number;
  stringToUTF8: (text: string, at: number, size: number) => void;
}
type Make = (options: Record<string, unknown>) => Promise<Module>;

/** How the files are got: over the network here, from the disk in the tests. */
export interface Source {
  file: (name: string) => Promise<Uint8Array>;
  loader: (name: string) => Promise<Make>;
}

export async function tools({ file, loader }: Source): Promise<Tools> {
  const kit = unpack(await file("kit"));
  let modules: Promise<Map<string, Uint8Array>> | null = null;
  const ready = new Map<string, Promise<[WebAssembly.Module, Make]>>();
  const get = (name: string) => ready.get(name) ?? ready.set(name, Promise.all([file(`${name}.wasm`).then((bytes) => WebAssembly.compile(bytes as BufferSource)), loader(name)])).get(name)!;
  // All at once, so the second and third do not have to be waited for later.
  await Promise.all(["cc1plus", "as", "ld"].map(get));
  return {
    kit,
    more: () => (modules ??= file("modules").then(unpack).catch((error: unknown) => { modules = null; throw error; })),
    run: async (name, args, files, wanted) => {
      const [wasm, make] = await get(name);
      const said: string[] = [];
      const say = (text: string) => { if (said.length < 400) said.push(text); };
      // Each run starts with memory of its own: these tools were made to do one thing and stop.
      const m = await make({
        print: say, printErr: say, noExitRuntime: true,
        instantiateWasm: (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance) => void) => { void WebAssembly.instantiate(wasm, imports).then(done); return {}; },
      });
      for (const [path, data] of files) {
        m.FS.mkdirTree(path.slice(0, path.lastIndexOf("/")) || "/");
        m.FS.writeFile(path, data);
      }
      const all = [name, ...args];
      const table = m._malloc((all.length + 1) * 4);
      all.forEach((text, k) => {
        const at = m._malloc(text.length * 3 + 1);
        m.stringToUTF8(text, at, text.length * 3 + 1);
        m.HEAP32[(table >> 2) + k] = at;
      });
      m.HEAP32[(table >> 2) + all.length] = 0;
      let died = false;
      try {
        m._start(all.length, table);
      } catch (error) {
        // They stop by throwing. Anything else means it broke off half-way, as when there is no memory left.
        died = typeof (error as { status?: unknown })?.status !== "number";
        if (died) said.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
      let out: Uint8Array | null = null;
      try { if (!died) out = m.FS.readFile(wanted); } catch { /* it made nothing, and has said why */ }
      return { said: said.join("\n"), out, died };
    },
  };
}

/** Files from the site, kept for later so that it also works without a connection. */
export function fromSite(origin: string, onBytes: (got: number) => void): Source {
  const got = new Map<string, number>();
  const count = (name: string, more: number) => { got.set(name, (got.get(name) ?? 0) + more); onBytes([...got.values()].reduce((sum, n) => sum + n, 0)); };
  const kept = async (name: string): Promise<Response> => {
    const url = `${origin}${TOOLS_AT}${name}`;
    // Private windows may not have a place to keep things.
    const box = await caches.open(KEPT).catch(() => null);
    const old = await box?.match(url).catch(() => undefined);
    if (old) return old;
    const fresh = await fetch(url);
    if (!fresh.ok) throw new Error(`${name}: ${fresh.status}`);
    await box?.put(url, fresh.clone()).catch(() => undefined);
    return fresh;
  };
  return {
    file: async (name) => {
      const answer = await kept(`${name}.gz`);
      const counted = answer.body!.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform: (part, on) => { count(name, part.length); on.enqueue(part); } }));
      return new Uint8Array(await new Response(counted.pipeThrough(new DecompressionStream("gzip") as unknown as TransformStream<Uint8Array, Uint8Array>)).arrayBuffer());
    },
    loader: async (name) => {
      const text = await (await kept(`${name}.mjs`)).text();
      const url = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
      try {
        return ((await import(/* turbopackIgnore: true */ /* webpackIgnore: true */ /* @vite-ignore */ url)) as { default: Make }).default;
      } finally {
        URL.revokeObjectURL(url);
      }
    },
  };
}
