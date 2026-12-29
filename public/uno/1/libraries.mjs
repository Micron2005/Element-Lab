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
rmSync(temp, { recursive: true });
console.log(names.length, "files", readFileSync(`${out}modules.gz`).length, "bytes", failed, "failed");
