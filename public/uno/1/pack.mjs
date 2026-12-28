// Puts everything the page needs to compile a sketch into public/uno/<version>, packed with gzip.
// Usage: node scripts/uno/pack.mjs <work folder of build.sh> <folder with the Servo and Stepper libraries>
// Needs gcc-avr 7.3.0, avr-libc and arduino-core-avr 1.8.6 (Ubuntu packages) for the headers and to compile the Arduino core once.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { constants, gzipSync } from "node:zlib";
import { ARDUINO, headers } from "./kit.mjs";

const [work, libraries] = process.argv.slice(2);
const out = new URL("../../public/uno/1/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const pack = (data) => gzipSync(data, { level: constants.Z_BEST_COMPRESSION });
const run = (name, ...args) => execFileSync(name, args, { stdio: ["ignore", "pipe", "inherit"] });

const own = [`${libraries}/Servo/src`, `${libraries}/Stepper/src`, `${ARDUINO}/libraries/EEPROM/src`];
const temp = mkdtempSync(join(tmpdir(), "uno-"));
const flags = ["-mmcu=atmega328p", "-DF_CPU=16000000L", "-DARDUINO=10819", "-DARDUINO_AVR_UNO", "-DARDUINO_ARCH_AVR", "-Os", "-w", "-ffunction-sections", "-fdata-sections", `-I${ARDUINO}/cores/arduino`, `-I${ARDUINO}/variants/standard`, ...own.map((path) => `-I${path}`)];
const core = readdirSync(`${ARDUINO}/cores/arduino`).filter((name) => /\.(c|cpp|S)$/.test(name) && !/^(USB|CDC|PluggableUSB|HardwareSerial[1-3])/.test(name)).map((name) => `${ARDUINO}/cores/arduino/${name}`);
const objects = [...core, `${libraries}/Servo/src/avr/Servo.cpp`, `${libraries}/Stepper/src/Stepper.cpp`].map((from) => {
  const to = `${temp}/${basename(from)}.o`;
  if (from.endsWith(".cpp")) run("avr-g++", ...flags, "-std=gnu++11", "-fpermissive", "-fno-exceptions", "-fno-threadsafe-statics", "-c", from, "-o", to);
  else run("avr-gcc", ...flags, ...(from.endsWith(".S") ? ["-x", "assembler-with-cpp"] : ["-std=gnu11"]), "-c", from, "-o", to);
  return to;
});
run("avr-ar", "rcsD", `${temp}/libcore.a`, ...objects);

const files = headers(own);
const lib = "/usr/lib/avr/lib/avr5";
Object.assign(files, {
  "/l/crt.o": readFileSync(`${lib}/crtatmega328p.o`), "/l/libcore.a": readFileSync(`${temp}/libcore.a`), "/l/libm.a": readFileSync(`${lib}/libm.a`), "/l/libc.a": readFileSync(`${lib}/libc.a`),
  "/l/libdev.a": readFileSync(`${lib}/libatmega328p.a`), "/l/libgcc.a": readFileSync("/usr/lib/gcc/avr/7.3.0/avr5/libgcc.a"), "/l/avr5.xn": readFileSync(`${work}/b/binutils/ld/ldscripts/avr5.xn`),
});
// A list of names and sizes, a line break, then the files one after another.
const names = Object.keys(files).sort();
writeFileSync(`${out}kit.gz`, pack(Buffer.concat([Buffer.from(`${JSON.stringify(names.map((name) => [name, files[name].length]))}\n`), ...names.map((name) => files[name])])));
for (const name of ["cc1plus", "as", "ld"]) {
  writeFileSync(`${out}${name}.wasm.gz`, pack(readFileSync(`${work}/out/${name}.wasm`)));
  copyFileSync(`${work}/out/${name}.mjs`, `${out}${name}.mjs`);
}
// How to make it again goes with it, as its licence asks.
for (const name of ["build.sh", "entry.c", "pack.mjs", "kit.mjs", "compare.sh", "compare.mjs", "tool.mjs", "LICENSES.txt"]) copyFileSync(new URL(name, import.meta.url), `${out}${name}`);
rmSync(temp, { recursive: true });
let sum = 0;
for (const name of readdirSync(out)) { const size = readFileSync(out + name).length; sum += size; console.log(name.padEnd(16), size); }
console.log("together", sum, `${names.length} files in the kit`);
