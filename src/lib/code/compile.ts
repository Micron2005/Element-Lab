import { toProgram, SKETCH } from "./link";
import { FLASH_BYTES, RAM_BYTES, type UnoProgram } from "./program";
import { explain, functions, wrap, type Mistake } from "./sketch";

/** Turns code into a program for the Uno, the way the Arduino program does it: with its compiler, assembler and linker. */

/** What is the same for every sketch: the headers and libraries, and a way to run each tool on some files. */
export interface Tools {
  kit: ReadonlyMap<string, Uint8Array>;
  /** Libraries for add-on modules. They are many, so they are only fetched for a sketch that asks for one. */
  more: () => Promise<ReadonlyMap<string, Uint8Array>>;
  run: (tool: "cc1plus" | "as" | "ld", args: string[], files: Iterable<[path: string, data: Uint8Array | string]>, wanted: string) => Promise<{ said: string; out: Uint8Array | null; died: boolean }>;
}
export interface Compiled {
  program?: UnoProgram;
  mistakes: Mistake[];
  /** All the tools said, word for word. */
  said: string;
}

const FLAGS = ["-quiet", "-imultilib", "avr5", "-isystem", "/i/gcc", "-isystem", "/i/avr", "-I/i/core", "-I/i/lib", "-D__AVR_ATmega328P__", "-D__AVR_DEVICE_NAME__=atmega328p", "-DF_CPU=16000000L", "-DARDUINO=10819", "-DARDUINO_AVR_UNO",
  "-DARDUINO_ARCH_AVR", "/w/sketch.cpp", "-mn-flash=1", "-mno-skip-bug", "-mmcu=avr5", "-gdwarf-2", "-Os", "-std=gnu++11", "-fpermissive", "-ffunction-sections", "-fdata-sections", "-fno-exceptions", "-fno-threadsafe-statics", "-fno-rtti",
  "-fno-enforce-eh-specs", "-fno-diagnostics-show-caret", "-Wparentheses", "-Woverflow", "-Wreturn-type", "-Wuninitialized", "-Wempty-body", "-Wdiv-by-zero", "-o", "/w/o.s"];
const LINK = ["-mavr5", "-T", "/l/avr5.xn", "-Tdata", "0x800100", "--gc-sections", "-o", "/w/o.elf", "/l/crt.o", "/w/o.o", "/l/libcore.a", "--start-group", "/l/libgcc.a", "/l/libm.a", "/l/libc.a", "/l/libdev.a", "--end-group"];

/** It includes something that is not among the libraries every sketch gets. */
export const needsMore = (code: string) => [...code.matchAll(/^\s*#\s*include\s*[<"]([^>"]+)[>"]/gm)].some(([, name]) => !["Arduino.h", "Servo.h", "Stepper.h", "EEPROM.h"].includes(name) && !/^(avr|util|std\w+|math|string|ctype|limits|float|inttypes)\b/.test(name));

export async function compile(code: string, { kit, more, run }: Tools): Promise<Compiled> {
  // Without these two the linker would give up in words that help no one.
  const names = functions(code).map((item) => item.name);
  const missing = ["setup", "loop"].filter((name) => !names.includes(name) && !new RegExp(`\\b${name}\\s*\\(`).test(code));
  if (missing.length) return { mistakes: explain(code, missing.map((name) => `undefined reference to \`${name}'`).join("\n")), said: "" };
  const modules = needsMore(code) ? await more() : null;
  // The two largest are left out unless they are asked for by name.
  const LARGE = ["FastLED", "IRremote"].filter((name) => !new RegExp(name, "i").test(code));
  const part = (folder: string) => [...kit, ...(modules ?? [])].filter(([path]) => path.startsWith(folder) && !LARGE.some((name) => path.includes(`/mod/${name}`)));
  const folders = modules ? [...new Set([...modules.keys()].flatMap((path) => path.match(/^\/i\/mod\/[^/]+(?:\/utility)?(?=\/)/) ?? []))].filter((path) => !LARGE.some((name) => path.includes(name))).map((path) => `-I${path}`) : [];
  const archives = modules ? part("/l/mod/").map(([path]) => path) : [];

  const text = await run("cc1plus", [...FLAGS, ...folders], [...part("/i/"), ["/w/sketch.cpp", wrap(code)]], "/w/o.s");
  const mistakes = explain(code, text.said);
  if (text.died && !mistakes.some((item) => !item.mild)) return { mistakes: [{ id: "gaveUp", line: 0, column: 0, raw: text.said.slice(-300) }, ...mistakes], said: text.said };
  if (!text.out || / (?:fatal )?error: /.test(text.said)) return { mistakes: mistakes.some((item) => !item.mild) ? mistakes : [{ id: "other", line: 0, column: 0, raw: text.said.slice(0, 2000) }, ...mistakes], said: text.said };
  const object = await run("as", ["-mmcu=avr5", "/w/o.s", "-o", "/w/o.o"], [["/w/o.s", text.out]], "/w/o.o");
  if (!object.out) return { mistakes: [{ id: "other", line: 0, column: 0, raw: object.said.slice(0, 2000) }], said: object.said };
  const linked = await run("ld", archives.length ? LINK.flatMap((word) => (word === "/l/libcore.a" ? ["--start-group", ...archives, word, "--end-group"] : [word])) : LINK, [...part("/l/"), ["/w/o.o", object.out]], "/w/o.elf");
  if (!linked.out || linked.said.includes("undefined reference")) {
    const why = explain(code, linked.said).filter((item) => !item.mild);
    return { mistakes: why.length ? why : [{ id: "other", line: 0, column: 0, raw: linked.said.slice(0, 2000) }], said: linked.said };
  }
  const program = toProgram(linked.out, code);
  const raw = `${program.flash.length} / ${FLASH_BYTES}, ${program.ram} / ${RAM_BYTES}`;
  if (program.flash.length > FLASH_BYTES) return { mistakes: [{ id: "tooLong", line: 0, column: 0, raw }], said: text.said };
  if (program.ram > RAM_BYTES) return { mistakes: [{ id: "tooMuch", line: 0, column: 0, raw }], said: text.said };
  // As the Arduino program does: what is left has to hold everything the code needs while it runs.
  if (program.ram > RAM_BYTES * 0.75) mistakes.push({ id: "littleLeft", line: 0, column: 0, mild: true, raw });
  return { program, mistakes, said: text.said };
}

/** Unpacks the kit: a list of names and sizes, then the files one after another. */
export function unpack(data: Uint8Array): Map<string, Uint8Array> {
  let at = data.indexOf(10) + 1;
  const files = new Map<string, Uint8Array>();
  for (const [name, size] of JSON.parse(new TextDecoder().decode(data.subarray(0, at))) as [string, number][]) files.set(name, data.subarray(at, at += size));
  return files;
}
export { SKETCH };
