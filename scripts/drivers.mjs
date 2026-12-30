// Puts MicroPython drivers for add-on modules into src/lib/python/drivers.ts, without their comments. Where they are from, and who wrote them, stays on top of each.
// Usage: node scripts/drivers.mjs <folder with the .py files>
import { readFileSync, writeFileSync } from "node:fs";

const LIB = "micropython/micropython-lib, MIT licence";
/** Name, where from, and whether it comes with MicroPython on these boards or has to be copied onto them. */
const LIST = [
  ["neopixel", LIB, true], ["dht", LIB, true], ["onewire", LIB, true], ["ds18x20", LIB, true], ["ssd1306", LIB], ["sdcard", LIB],
  ["bme280", "robert-hh/BME280, (c) Adafruit Industries, Paul Cunnane, Peter Dahlberg and Robert Hammelrath, MIT licence"],
  ["mpu6050", "TimHanewich/MicroPython-Collection, (c) 2023 Tim Hanewich, MIT licence"], ["ds3231", "peterhinch/micropython-samples, (c) 2023 Peter Hinch, MIT licence"],
  ["hx711", "robert-hh/hx711, (c) 2019 Robert Hammelrath, MIT licence"], ["max7219", "mcauser/micropython-max7219, (c) 2017 Mike Causer, MIT licence"],
  ["mfrc522", "danjperron/micropython-mfrc522, (c) 2016 Stefan Wendler, changed by Daniel Perron, MIT licence"], ["lcd_api", "dhylands/python_lcd, (c) 2013 Dave Hylands, MIT licence"],
  ["machine_i2c_lcd", "dhylands/python_lcd, (c) 2013 Dave Hylands, MIT licence"], ["micropyGPS", "inmcm/micropyGPS, (c) 2017 Michael Calvin McCoy, MIT licence"],
  ["pca9685", "adafruit/micropython-adafruit-pca9685, (c) 2016 Radomir Dopieralski and Adafruit Industries, MIT licence"], ["ili9341", "rdagger/micropython-ili9341, (c) 2018 rdagger, MIT licence"],
];
const strip = (text) => text.replace(/\r/g, "").replace(/^[ \t]*("""|''')[\s\S]*?\1[ \t]*$/gm, (all) => (/^[ \t]*/.exec(all)[0].length ? `${/^[ \t]*/.exec(all)[0]}pass` : "")).split("\n").filter((line) => line.trim() && !/^\s*#/.test(line)).map((line) => line.trimEnd()).join("\n");
const from = process.argv[2];
const out = LIST.map(([name, by, own]) => `  // ${by}\n  ${name}: { ${own ? "own: true, " : ""}code: ${JSON.stringify(`${strip(readFileSync(`${from}/${name}.py`, "utf8"))}\n`)} },`);
writeFileSync(new URL("../src/lib/python/drivers.ts", import.meta.url), `/**
 * Drivers for add-on modules, as real boards run them, word for word apart from their comments. Made by scripts/drivers.mjs.
 * Each is under the MIT licence: anyone may use, change and pass it on as long as its author and this licence are named. It comes without any warranty.
 */
export interface Driver { /** It comes with MicroPython. The others have to be copied onto the board. */ own?: boolean; code: string }
export const DRIVERS: Record<string, Driver> = {
${out.join("\n")}
};
`);
