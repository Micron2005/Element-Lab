/** Drivers that do not come with MicroPython: on a real board their files have to be copied onto it first. */
export const COPIED = ["ssd1306", "sdcard", "bme280", "mpu6050", "ds3231", "hx711", "max7219", "mfrc522", "lcd_api", "machine_i2c_lcd", "micropyGPS", "pca9685", "ili9341"];
const NEEDS: Record<string, string[]> = { machine_i2c_lcd: ["lcd_api"] };
/** The files this program needs beside it. */
export function filesFor(code: string): string[] {
  const asked = [...code.matchAll(/^[ \t]*(?:from[ \t]+(\w+)[ \t]+import|import[ \t]+([\w, \t]+))/gm)].flatMap(([, one, many]) => (one ? [one] : many.split(",").map((name) => name.trim().split(/\s/)[0])));
  const found = COPIED.filter((name) => asked.includes(name));
  return [...new Set(found.flatMap((name) => [name, ...(NEEDS[name] ?? [])]))];
}
/** Packages of MicroPython that this board does not come with. They are fetched with its package manager. */
export const packagesFor = (code: string, kind: string): string[] => [...new Set([...code.matchAll(/^[ \t]*(?:from|import)[ \t]+(aioble|umqtt(?:\.\w+)?)\b/gm)].map((m) => m[1]).filter((name) => (name === "aioble" ? kind === "esp32" : kind === "pico")))];
/** What is in one of those files. */
export const driverFile = async (name: string): Promise<string> => (await import("./drivers")).DRIVERS[name].code;
