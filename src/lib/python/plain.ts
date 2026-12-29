import { install } from "./builtins";
import { compile } from "./compile";
import { Files, Flash } from "./files";
import { plainModule } from "./modules";
import { parse } from "./parse";
import { Mod } from "./values";
import { fn } from "./builtins";
import { Vm } from "./vm";

/** Runs a program that has no board around it, and gives what it printed. For comparing with MicroPython itself. */
export function runPlain(code: string, { single = false, seconds = 20 } = {}): string {
  let out = "";
  let vm: Vm;
  try {
    vm = new Vm(compile(parse(code)), { slow: 1, single, heap: 180_000, deepest: 100, say: (text) => { out += text; }, module: (at, name) => {
      // Streams of asyncio look at sockets, and there are none here.
      if (name === "_net") { const net = new Mod("_net"); net.d.set("readable", fn("readable", 1, 1, () => false)); return net; }
      if (name !== "time") return plainModule(at, name, "test");
      const mod = new Mod("time");
      const wait = (by: number) => fn("sleep", 1, 1, (_, [v]) => { at.time += Math.max(0, at.float(v)) * by; return null; });
      mod.d.set("sleep", wait(1)); mod.d.set("sleep_ms", wait(1e-3));
      mod.d.set("ticks_ms", fn("ticks_ms", 0, 0, () => Math.floor(at.time * 1000)));
      mod.d.set("ticks_diff", fn("ticks_diff", 2, 2, (_, [a, b]) => at.bin("-", a, b)));
      mod.d.set("ticks_add", fn("ticks_add", 2, 2, (_, [a, b]) => at.bin("+", a, b)));
      return mod;
    } }, install);
    vm.builtins.set("open", new Files(vm, new Flash(868_352, () => {})).open());
  } catch (error) { return `${error instanceof Error ? error.message : String(error)}\n`; }
  vm.run(seconds);
  return out;
}
