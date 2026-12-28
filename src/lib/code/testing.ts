import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { programs } from "./brains";
import { compile, type Compiled } from "./compile";
import { tools } from "./tools";

/** For the tests: the same compiler as on the page, read from the disk. */
const at = `${process.cwd()}/public/uno/1/`;
let ready: ReturnType<typeof tools> | undefined;
export async function build(code: string): Promise<Compiled> {
  Object.assign(globalThis, { self: globalThis, location: { href: "http://x/" } });
  ready ??= tools({ file: async (name) => new Uint8Array(gunzipSync(readFileSync(`${at}${name}.gz`))), loader: async (name) => ((await import(/* @vite-ignore */ pathToFileURL(`${at}${name}.mjs`).href)) as { default: never }).default });
  const made = await compile(code, await ready);
  if (made.program) programs.set(code, made.program);
  return made;
}
