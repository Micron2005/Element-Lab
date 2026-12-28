import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { headers } from "./kit.mjs";
import { tool } from "./tool.mjs";
const [folder, wanted, ...sources] = process.argv.slice(2);
const files = headers((process.env.LIBS ?? "").split(" ").filter(Boolean).map((flag) => flag.replace(/^-I/, "")));
// Only the name of the file is allowed to differ.
const plain = (text) => text.replace(/^\t\.file.*\n/gm, "").replace(/^( ;  \d+ ").*\/(\S+")/gm, "$1$2").replace(/_GLOBAL__sub_I_\S*?(?=[\s,]|$)/gm, "_GLOBAL__sub_I");
let bad = 0;
for (const from of sources) {
  const name = basename(from, ".cpp");
  const made = await tool(folder, "cc1plus", ["-quiet", "-imultilib", "avr5", "-isystem", "/i/gcc", "-isystem", "/i/avr", "-I/i/core", "-I/i/lib", "-D__AVR_ATmega328P__", "-D__AVR_DEVICE_NAME__=atmega328p", "-DF_CPU=16000000L", "-DARDUINO=10819",
    "-DARDUINO_AVR_UNO", "-DARDUINO_ARCH_AVR", from, "-mn-flash=1", "-mno-skip-bug", "-mmcu=avr5", "-Os", "-w", "-std=gnu++11", "-fpermissive", "-ffunction-sections", "-fdata-sections", "-fno-exceptions",
    "-fno-threadsafe-statics", "-fno-rtti", "-fno-enforce-eh-specs", "-o", "/o.s"], { ...files, [from]: readFileSync(from) }, "/o.s");
  const same = made.out && plain(Buffer.from(made.out).toString()) === plain(readFileSync(`${wanted}/${name}.s`, "utf8"));
  if (process.env.KEEP) {
    writeFileSync(`${process.env.KEEP}/${name}.s`, made.out);
    writeFileSync(`${process.env.KEEP}/${name}.ref.s`, readFileSync(`${wanted}/${name}.s`));
  }
  if (!same) { bad += 1; console.log(`${name}: different`, made.said.slice(0, 3)); }
}
console.log(`${sources.length - bad} of ${sources.length} the same`);
process.exit(bad ? 1 : 0);
