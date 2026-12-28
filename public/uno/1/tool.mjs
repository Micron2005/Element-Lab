// Runs one of the built tools in Node: files in, a file out. The page has its own version of this in src/lib/code.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
globalThis.self ??= globalThis;
globalThis.location ??= { href: "http://x/" };
export async function tool(folder, name, args, files, wanted) {
  const { default: make } = await import(pathToFileURL(`${folder}/${name}.mjs`).href);
  const said = [];
  const m = await make({ wasmBinary: readFileSync(`${folder}/${name}.wasm`), print: (text) => said.push(text), printErr: (text) => said.push(text) });
  for (const [path, data] of Object.entries(files)) { m.FS.mkdirTree(path.slice(0, path.lastIndexOf("/")) || "/"); m.FS.writeFile(path, data); }
  const all = [name, ...args];
  const table = m._malloc((all.length + 1) * 4);
  all.forEach((text, k) => { const at = m._malloc(text.length * 3 + 1); m.stringToUTF8(text, at, text.length * 3 + 1); m.HEAP32[(table >> 2) + k] = at; });
  m.HEAP32[(table >> 2) + all.length] = 0;
  let code;
  try { code = m._start(all.length, table); } catch (error) { if (error?.status === undefined) throw error; code = error.status; }
  let out = null;
  try { out = m.FS.readFile(wanted); } catch { /* it made nothing */ }
  return { code, said, out };
}
