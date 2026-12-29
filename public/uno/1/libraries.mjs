// Puts the libraries for add-on modules into public/uno/1/modules.gz: their headers, and each of them compiled once.
// Usage: node scripts/uno/libraries.mjs <folder with the libraries, unpacked under the names below>
// Needs gcc-avr 7.3.0, avr-libc and arduino-core-avr 1.8.6 (Ubuntu packages). Where each library is from: LICENSES.txt.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { constants, gzipSync } from "node:zlib";
import { ARDUINO } from "./kit.mjs";

const from = process.argv[2];
const own = (name) => `${ARDUINO}/libraries/${name}/src`;
/** Name, folder, and what in it is not for the Uno. */
const LIST = [
  ["Wire", own("Wire")], ["SPI", own("SPI")], ["SoftwareSerial", own("SoftwareSerial")],
  ...["BusIO", "Sensor", "GFX", "SSD1306", "BME280", "MPU6050", "ILI9341", "NeoPixel", "DHT", "PWMServo", "OneWire", "Dallas", "LCDI2C", "HX711", "BH1750", "Encoder", "Keypad", "NewPing", "AccelStepper", "RTClib", "LiquidCrystal", "LedControl", "MFRC522", "TinyGPS", "SD", "FastLED", "IRremote"].map((name) => [name, [`${from}/${name}/src`, `${from}/${name}`].find(existsSync)]),
];
const SKIP = /(^|\/)(examples?|extras?|test|tests|docs|platforms\/(?!avr|shared|fastpin|gpio|null)|keywords|assets|fontconvert|\.github|private\/stubs|tools|ci|lib8tion\/\.)/i;
const list = (dir, base = "") => readdirSync(dir).flatMap((name) => {
  const path = base + name;
  if (SKIP.test(path) || name.startsWith(".")) return [];
  return statSync(`${dir}/${name}`).isDirectory() ? list(`${dir}/${name}`, `${path}/`) : [path];
});
const temp = mkdtempSync(join(tmpdir(), "mods-"));
const paths = LIST.flatMap(([, dir]) => [`-I${dir}`, ...(existsSync(`${dir}/utility`) ? [`-I${dir}/utility`] : [])]);
const flags = ["-mmcu=atmega328p", "-DF_CPU=16000000L", "-DARDUINO=10819", "-DARDUINO_AVR_UNO", "-DARDUINO_ARCH_AVR", "-Os", "-w", "-ffunction-sections", "-fdata-sections", `-I${ARDUINO}/cores/arduino`, `-I${ARDUINO}/variants/standard`, ...paths];
const files = {};
// Some of them ask for this one of the compiler's own headers.
for (const name of ["limits.h", "syslimits.h"]) files[`/i/gcc/${name}`] = readFileSync(`/usr/lib/gcc/avr/7.3.0/include-fixed/${name}`);
let failed = 0;
for (const [name, dir] of LIST) {
  const objects = [];
  for (const path of list(dir)) {
    if (/\.(h|hpp|inc|cpp\.hpp|tpp)$/.test(path)) files[`/i/mod/${name}/${path}`] = readFileSync(`${dir}/${path}`);
    else if (/\.(c|cpp|S)$/.test(path)) {
      const to = `${temp}/${name}-${path.replace(/\W/g, "_")}.o`;
      const how = path.endsWith(".cpp") ? ["avr-g++", "-std=gnu++11", "-fpermissive", "-fno-exceptions", "-fno-threadsafe-statics"] : ["avr-gcc", ...(path.endsWith(".S") ? ["-x", "assembler-with-cpp"] : ["-std=gnu11"])];
      try { execFileSync(how[0], [...flags, ...how.slice(1), "-c", `${dir}/${path}`, "-o", to], { stdio: ["ignore", "pipe", "pipe"] }); objects.push(to); } catch (error) { failed += 1; console.log(name, path, String(error.stderr).split("\n").find((line) => /error/.test(line))); }
    }
  }
  if (objects.length) { execFileSync("avr-ar", ["rcsD", `${temp}/${name}.a`, ...objects]); files[`/l/mod/${name}.a`] = readFileSync(`${temp}/${name}.a`); }
  console.log(name.padEnd(16), objects.length, "compiled");
}
const names = Object.keys(files).sort();
const out = new URL("../../public/uno/1/", import.meta.url).pathname;
writeFileSync(`${out}modules.gz`, gzipSync(Buffer.concat([Buffer.from(`${JSON.stringify(names.map((name) => [name, files[name].length]))}\n`), ...names.map((name) => files[name])]), { level: constants.Z_BEST_COMPRESSION }));
for (const name of ["libraries.mjs", "LICENSES.txt"]) copyFileSync(new URL(name, import.meta.url), `${out}${name}`);
// What each of them asks to be passed on with it: its licence, or where it has none in a file of its own, what stands on top of its header.
const notice = ([name, dir]) => {
  const root = existsSync(`${dir}/library.properties`) ? dir : dir.replace(/\/src$/, "");
  const has = readdirSync(root);
  const about = has.includes("library.properties") ? readFileSync(`${root}/library.properties`, "utf8") : "";
  const say = (key) => new RegExp(`^${key}=(.*)$`, "m").exec(about)?.[1].trim();
  const file = has.find((one) => /^(licen[cs]e|copying|unlicense)/i.test(one));
  const header = list(dir).filter((path) => /\.(h|hpp|cpp)$/.test(path)).map((path) => readFileSync(`${dir}/${path}`, "utf8")).map((text) => /^\s*(\/\*[\s\S]*?\*\/|(?:\/\/.*\n)+)/.exec(text)?.[1] ?? "").filter((text) => /licen[cs]e|copyright/i.test(text)).sort((a, b) => b.length - a.length)[0];
  const text = file ? readFileSync(`${root}/${file}`, "utf8") : header ?? "";
  // The long GNU texts are the same for all: named here, and at the address that LICENSES.txt gives.
  const gnu = /GNU (LESSER )?GENERAL PUBLIC LICENSE\s+Version (\d)/i.exec(text.slice(0, 400));
  if (!text) console.log(name, "has no licence text");
  return `${"=".repeat(100)}\n${say("name") ?? name} ${say("version") ?? ""}\n${say("url") ?? ""}\n${say("author") ?? ""}\n\n${gnu ? `GNU ${gnu[1] ? "Lesser " : ""}General Public License, version ${gnu[2]}` : /Apache License/.test(text.slice(0, 200)) ? "Apache License, version 2.0 - http://www.apache.org/licenses/LICENSE-2.0" : text.trim()}\n`;
};
const drivers = readFileSync(new URL("../drivers.mjs", import.meta.url), "utf8").split("const LIST = [")[1].split("\n];")[0].replaceAll(" LIB", ' "micropython/micropython-lib, (c) MicroPython contributors, MIT licence"');
const mit = "Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the \"Software\"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.";
writeFileSync(`${out}LIBRARIES.txt`, `Libraries for add-on modules, and who made them\n\nArduino libraries, unchanged, compiled by libraries.mjs:\n\n${LIST.map(notice).join("\n")}\n${"=".repeat(100)}\nMicroPython drivers, without their comments:\n\n${[...drivers.matchAll(/\["(\w+)", "([^"]+)"/g)].map(([, name, by]) => `${name}.py - ${by}`).join("\n")}\n\nThe MIT licence:\n\n${mit}\n`);
rmSync(temp, { recursive: true });
console.log(names.length, "files", readFileSync(`${out}modules.gz`).length, "bytes", failed, "failed");
