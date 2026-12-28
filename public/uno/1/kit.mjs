// The headers and libraries a sketch is built with, by the path the compiler finds them at.
import { readdirSync, readFileSync, statSync } from "node:fs";
export const ARDUINO = "/usr/share/arduino/hardware/arduino/avr";
export function headers(libraries = []) {
  const files = {};
  const add = (from, to) => {
    for (const name of readdirSync(from)) {
      const path = `${from}/${name}`;
      if (statSync(path).isDirectory()) { if (name !== "mbed" && !/^(megaavr|nrf52|renesas|sam|samd|stm32f4|xmc)$/.test(name)) add(path, `${to}/${name}`); }
      // Of the headers for each kind of chip, only the one for the Uno's.
      else if ((/\.(h|def|inc)$/.test(name) || name === "new") && !(/^io[a-z]*\d.*\.h$/.test(name) && name !== "iom328p.h")) files[`${to}/${name}`] = readFileSync(path);
    }
  };
  add("/usr/lib/gcc/avr/7.3.0/include", "/i/gcc");
  add("/usr/lib/avr/include", "/i/avr");
  add(`${ARDUINO}/cores/arduino`, "/i/core");
  add(`${ARDUINO}/variants/standard`, "/i/core");
  for (const from of libraries) add(from, "/i/lib");
  return files;
}
