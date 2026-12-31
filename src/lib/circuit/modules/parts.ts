import type { OptionDef, PartDef, PinDef, Role, ValueDef } from "../catalog";
import type { CircuitPart, Unit } from "../types";
import { stampDiode } from "../models";
import { rc522, sd } from "./cards";
import { runDevice, type DeviceSpec } from "./device";
import { bh1750, bme280, dht, ds18b20, ds3231, gps, infrared, motion, mpu6050, pca9685, REMOTE, scale, shifter, sonar, turner } from "./sensors";
import { lcdTwoWire, lcdWires, matrix, oled, strip, tft } from "./screens";

const pin = (id: string, role: Role, mark: string, spare?: boolean): PinDef => ({ id, role, mark, ...(spare ? { spare } : {}) });
const [vcc, gnd] = [pin("vcc", "plus", "VCC"), pin("gnd", "minus", "GND")];
const two = [pin("sda", "both", "SDA"), pin("scl", "in", "SCL")];
const live = (key: string, unit: Unit, start: number, min: number, max: number): ValueDef => ({ key, unit, start, min, max, live: true });
const pick = (key: string, ...values: string[]): OptionDef => ({ key, values, plain: true });
const at = (part: CircuitPart) => () => Number(part.options.address);
const value = (part: CircuitPart) => (key: string) => part.values[key];
/** What a module is like to wire up: everything but what goes on inside. */
type Like = Omit<DeviceSpec, "pins" | "plus" | "minus" | "make"> & Partial<Pick<DeviceSpec, "plus" | "minus">>;
interface Made { kind: string; pins: PinDef[] | ((part: CircuitPart) => PinDef[]); like: Like | ((part: CircuitPart) => Like); make: (part: CircuitPart) => ReturnType<DeviceSpec["make"]>; values?: ValueDef[]; options?: OptionDef[]; inside?: string[]; sheet: [string, string]; output?: boolean; group?: PartDef["group"] }
const part = ({ kind, pins, like, make, values = [], options = [], inside = ["Si"], sheet, output, group = "module" }: Made): PartDef => {
  const list = typeof pins === "function" ? pins : () => pins;
  return {
    kind, group, pins: list, look: "module", inside, values, options, ...(output ? { output } : {}), sheet: { label: sheet[0], url: sheet[1] },
    run: (item) => { const own = typeof like === "function" ? like(item) : like; return runDevice({ plus: "vcc", minus: "gnd", ...own, pins: list(item).map((p) => p.id), make: () => make(item) }); },
  };
};
/** Most small boards have resistors of 4.7 to 10 kΩ that hold the two wires of the bus high. */
const held = (ohms: number) => ({ sda: ohms, scl: ohms });
const ada = (name: string) => `https://cdn-shop.adafruit.com/datasheets/${name}.pdf`;
const four = [pin("sck", "in", "SCK"), pin("mosi", "in", "MOSI"), pin("miso", "out", "MISO")];

/*
 * What an input survives (`stand`, or `over` above the module's own supply), from the limiting values of each data sheet:
 *  - oled: SSD1306, table 11-1: VDD + 0.3 V. The board makes 3.3 V for the chip, so 3.6 V.
 *  - tft: ILI9341, 18.1: VDDI + 0.3 V, with 3.3 V from the board's regulator: 3.6 V.
 *  - mpu6050: MPU-6000/6050 product specification, 6.9: VDD + 0.5 V, with 3.3 V from the board's regulator: 3.8 V.
 *  - bh1750: its sheet names no limit for the inputs. 4.5 V is the most its supply may be, and no more is taken for them.
 *  - bme280: the chip alone stands VDDIO + 0.3 V; this is the kind of board with a regulator and level shifting on it, good for 3 V and 5 V logic.
 *  - rfid: MFRC522, table 155: PVDD + 0.5 V, so 3.8 V on 3.3 V. Signals of 5 V are past that.
 *  - gps: NEO-6, absolute maximum ratings: 3.6 V on any input.
 *  - sd: the board passes its signals through an SN74LVC125A, which stands 6.5 V on its inputs.
 *  - clock (DS3231) and wire1 (DS18B20): 6 V on any pin, whatever the supply. matrix: MAX7219, 6 V on DIN, CLK and LOAD.
 *  - strip: WS2812B, VDD + 0.5 V. servos16: PCA9685, 5.5 V on any pin. turner: switches and resistors only.
 * Where nothing is said, an input stands 0.6 V above the supply, as the diodes at the inputs of most chips do.
 */
export const MODULES: PartDef[] = [
  // Screens and lights
  part({ kind: "oled", pins: [gnd, vcc, pin("scl", "in", "SCL"), two[0]], like: { least: 2.8, most: 6, logic: 3.3, stand: 3.6, pulls: held(4700), ins: ["sda", "scl"], outs: [] }, options: [pick("rows", "64", "32"), pick("address", "0x3C", "0x3D")], make: (item) => oled(() => Number(item.options.rows), at(item)), inside: ["C"], output: true, sheet: ["SSD1306", ada("SSD1306")] }),
  part({ kind: "lcd", pins: [gnd, vcc, ...two], like: { least: 4.3, most: 7, pulls: held(4700), ins: ["sda", "scl"], outs: [] }, options: [pick("size", "16 × 2", "20 × 4"), pick("address", "0x27", "0x3F")], make: (item) => lcdTwoWire(() => (item.options.size === "20 × 4" ? 4 : 2), () => (item.options.size === "20 × 4" ? 20 : 16), at(item)), output: true, sheet: ["HD44780 + PCF8574", "https://www.sparkfun.com/datasheets/LCD/HD44780.pdf"] }),
  part({ kind: "lcdWires", pins: [pin("vss", "minus", "VSS"), pin("vdd", "plus", "VDD"), pin("v0", "set", "V0"), pin("rs", "in", "RS"), pin("rw", "in", "RW"), pin("e", "in", "E"), ...[0, 1, 2, 3].map((k) => pin(`d${k}`, "in", `D${k}`, true)), ...[4, 5, 6, 7].map((k) => pin(`d${k}`, "in", `D${k}`)), pin("a", "end", "A", true), pin("k", "end", "K", true)],
    like: { plus: "vdd", minus: "vss", least: 4.3, most: 7, ins: ["rs", "rw", "e", "d0", "d1", "d2", "d3", "d4", "d5", "d6", "d7"], senses: ["vdd", "v0", "a"], sure: () => 2.2,
      extra: (s, view, k) => { s.g(k("v0"), k("vdd"), 1e-5); stampDiode(s, view, k("a"), k("k"), { is: 1e-22, n: 3, rs: 95 }); } },
    options: [pick("size", "16 × 2", "20 × 4")], make: (item) => lcdWires(() => (item.options.size === "20 × 4" ? 4 : 2), () => (item.options.size === "20 × 4" ? 20 : 16)), output: true, sheet: ["HD44780", "https://www.sparkfun.com/datasheets/LCD/HD44780.pdf"] }),
  part({ kind: "strip", pins: [pin("vcc", "plus", "5V"), pin("din", "in", "DIN"), gnd], like: { least: 3, most: 6, over: 0.5, ins: ["din"], sure: (v) => 0.7 * v }, values: [{ key: "count", unit: "×", start: 8, min: 1, max: 300 }], options: [{ key: "shape", values: ["row", "ring", "square"] }], make: (item) => strip(() => Math.round(item.values.count), () => (item.options.shape === "square" ? Math.ceil(Math.sqrt(item.values.count)) : Math.round(item.values.count))), inside: ["Ga", "In", "N"], output: true, sheet: ["WS2812B", ada("WS2812B")] }),
  part({ kind: "matrix", pins: [vcc, gnd, pin("din", "in", "DIN"), pin("cs", "in", "CS"), pin("clk", "in", "CLK")], like: { least: 4, most: 6, stand: 6, ins: ["din", "cs", "clk"], sure: () => 3.5 }, options: [pick("blocks", "1", "4")], make: (item) => matrix(() => Number(item.options.blocks)), inside: ["Ga", "As"], output: true, sheet: ["MAX7219", "https://www.analog.com/media/en/technical-documentation/data-sheets/max7219-max7221.pdf"] }),
  part({ kind: "tft", pins: [vcc, gnd, pin("cs", "in", "CS"), pin("rst", "in", "RESET"), pin("dc", "in", "DC"), pin("mosi", "in", "MOSI"), pin("sck", "in", "SCK"), pin("led", "end", "LED"), pin("miso", "out", "MISO", true)], like: { least: 3, most: 6, logic: 3.3, stand: 3.6, ins: ["cs", "rst", "dc", "mosi", "sck"], outs: ["miso"], senses: ["led"], extra: (s, view, k) => stampDiode(s, view, k("led"), k("gnd"), { is: 1e-20, n: 2.4, rs: 9 }), limits: (_, i, k) => [{ id: "amps", now: Math.abs(i[k("led")]), max: 0.12, pin: k("led") }] }, make: () => tft(), output: true, sheet: ["ILI9341", ada("ILI9341")] }),
  // Sensors
  part({ kind: "sonar", group: "sense", pins: [vcc, pin("trig", "in", "TRIG"), pin("echo", "out", "ECHO"), gnd], like: { least: 4.5, most: 6, ins: ["trig"], outs: ["echo"], slow: true, ohms: 200, sure: () => 2.4 }, values: [live("cm", "cm", 60, 2, 500)], make: (item) => sonar(value(item)), inside: ["Pb", "Zr"], sheet: ["HC-SR04", "https://cdn.sparkfun.com/datasheets/Sensors/Proximity/HCSR04.pdf"] }),
  part({ kind: "dht", group: "sense", pins: [vcc, pin("data", "both", "DATA"), gnd], like: { least: 3, most: 6, ins: ["data"], outs: ["data"], pulls: { data: 10000 } }, values: [live("celsius", "°C", 22, -40, 80), live("damp", "%", 45, 0, 100)], options: [pick("type", "DHT22", "DHT11")], make: (item) => dht(value(item), () => item.options.type === "DHT11"), sheet: ["DHT22", "https://cdn.sparkfun.com/datasheets/Sensors/Temperature/DHT22.pdf"] }),
  part({ kind: "wire1", group: "sense", pins: [gnd, pin("dq", "both", "DQ"), pin("vcc", "plus", "VDD")], like: (item) => ({ least: 2.8, most: 6, stand: 6, ins: ["dq"], outs: ["dq"], sure: () => 2.2, ...(item.options.pull === "yes" ? { pulls: { dq: 4700 } } : {}) }), values: [live("celsius", "°C", 22, -55, 125)], options: [{ key: "pull", values: ["no", "yes"] }], make: (item) => ds18b20(value(item), [...item.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) & 0xffffff, 0x51ab)), sheet: ["DS18B20", "https://www.analog.com/media/en/technical-documentation/data-sheets/ds18b20.pdf"] }),
  part({ kind: "bme280", group: "sense", pins: [vcc, gnd, pin("scl", "in", "SCL"), two[0]], like: { least: 1.8, most: 6, logic: 3.3, stand: 6, pulls: held(10000), ins: ["sda", "scl"], outs: [] }, values: [live("celsius", "°C", 22, -40, 85), live("damp", "%", 45, 0, 100), live("hpa", "hPa", 1013.25, 300, 1100)], options: [pick("address", "0x76", "0x77")], make: (item) => bme280(value(item), at(item)), sheet: ["BME280", "https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bme280-ds002.pdf"] }),
  part({ kind: "mpu6050", group: "sense", pins: [vcc, gnd, pin("scl", "in", "SCL"), two[0], pin("ad0", "in", "AD0", true)], like: { least: 3, most: 6, logic: 3.3, stand: 3.8, pulls: held(4700), ins: ["sda", "scl", "ad0"], outs: [] }, values: [live("tiltX", "°", 0, -180, 180), live("tiltY", "°", 0, -90, 90), live("spin", "°/s", 0, -2000, 2000)], make: (item) => { let up = false; const own = mpu6050(value(item), () => (up ? 0x69 : 0x68), () => item.moves); return { ...own, edge: (name, high) => { if (name === "ad0") up = high; }, power: () => { up = false; own.power?.(true, 0); } }; }, sheet: ["MPU-6050", "https://cdn.sparkfun.com/datasheets/Sensors/Accelerometers/RM-MPU-6000A.pdf"] }),
  part({ kind: "bh1750", group: "sense", pins: [vcc, gnd, pin("scl", "in", "SCL"), two[0]], like: { least: 2.6, most: 6, logic: 3.3, stand: 4.5, pulls: held(4700), ins: ["sda", "scl"], outs: [] }, values: [live("light", "lx", 300, 0.1, 50000)], options: [pick("address", "0x23", "0x5C")], make: (item) => bh1750(value(item), at(item)), sheet: ["BH1750", "https://www.mouser.com/datasheet/2/348/bh1750fvi-e-186247.pdf"] }),
  part({ kind: "pir", group: "sense", pins: [vcc, pin("out", "out", "OUT"), gnd], like: { least: 4.5, most: 20, logic: 3.3, ins: [], outs: ["out"], slow: true, ohms: 1000 }, values: [{ key: "hold", unit: "s", start: 3, min: 1, max: 200 }], options: [{ key: "moving", values: ["no", "yes"], live: true }], make: (item) => motion(() => item.options.moving === "yes", value(item)), sheet: ["HC-SR501", "https://www.mpja.com/download/31227sc.pdf"] }),
  part({ kind: "scale", group: "sense", pins: [vcc, pin("sck", "in", "SCK"), pin("dt", "out", "DT"), gnd], like: { least: 2.7, most: 6, ins: ["sck"], outs: ["dt"], ohms: 100 }, values: [live("kg", "kg", 0, 0, 200)], options: [pick("cell", "1", "5", "20", "200")], make: (item) => scale(value(item), () => Number(item.options.cell)), inside: ["Cu"], sheet: ["HX711", "https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/hx711_english.pdf"] }),
  part({ kind: "infrared", group: "sense", pins: [pin("out", "out", "OUT"), gnd, vcc], like: { least: 2.5, most: 6, ins: [], outs: ["out"], ohms: 100, pulls: { out: 30000 } }, options: [{ key: "press", values: REMOTE, live: true, plain: true }], make: (item) => infrared(() => item.options.press), sheet: ["TSOP38238", "https://www.vishay.com/docs/82491/tsop382.pdf"] }),
  part({ kind: "turner", group: "switch", pins: [gnd, pin("vcc", "plus", "+"), pin("sw", "out", "SW"), pin("dt", "out", "DT"), pin("clk", "out", "CLK")], like: { least: 1, most: 20, stand: 20, ins: [], outs: ["sw", "dt", "clk"], ohms: 1, slow: true, pulls: { dt: 10000, clk: 10000 } }, values: [live("place", "×", 0, -200, 200)], options: [{ key: "press", values: ["no", "yes"], live: true }], make: (item) => turner(() => item.values.place, () => item.options.press === "yes"), sheet: ["KY-040", "https://www.handsontec.com/dataspecs/module/Rotary%20Encoder.pdf"] }),
  // Clocks, cards, places
  part({ kind: "clock", pins: [gnd, vcc, ...two], like: { least: 2.3, most: 6, stand: 6, pulls: held(4700), ins: ["sda", "scl"], outs: [] }, make: () => ds3231(), sheet: ["DS3231", "https://www.analog.com/media/en/technical-documentation/data-sheets/ds3231.pdf"] }),
  part({ kind: "rfid", pins: [pin("vcc", "plus", "3.3V"), pin("rst", "in", "RST"), gnd, pin("irq", "out", "IRQ", true), four[2], four[1], four[0], pin("sda", "in", "SDA")], like: { least: 2.5, most: 4, over: 0.5, ins: ["rst", "mosi", "sck", "sda"], outs: ["miso", "irq"] }, options: [{ key: "held", values: ["none", "card", "tag"], live: true }], make: (item) => rc522(() => item.options.held), sheet: ["MFRC522", "https://www.nxp.com/docs/en/data-sheet/MFRC522.pdf"] }),
  part({ kind: "sd", pins: [gnd, vcc, four[2], four[1], four[0], pin("cs", "in", "CS")], like: { least: 4.3, most: 6, logic: 3.3, stand: 6, ins: ["mosi", "sck", "cs"], outs: ["miso"] }, options: [{ key: "card", values: ["yes", "no"] }], make: (item) => sd(() => item.options.card === "yes"), sheet: ["SD card (SPI)", "https://www.sdcard.org/downloads/pls/"] }),
  part({ kind: "gps", pins: [vcc, pin("rx", "in", "RX", true), pin("tx", "out", "TX"), gnd], like: { least: 3, most: 6, logic: 3.3, stand: 3.6, ins: ["rx"], outs: ["tx"], ohms: 200 }, values: [live("north", "°", 48.85837, -90, 90), live("east", "°", 2.29448, -180, 180), live("speed", "km/h", 0, 0, 500), live("course", "°", 0, 0, 360)], options: [{ key: "sky", values: ["yes", "no"], live: true }], make: (item) => gps(value(item), () => item.options.sky === "yes"), sheet: ["u-blox NEO-6M", "https://content.u-blox.com/sites/default/files/products/documents/NEO-6_DataSheet_%28GPS.G6-HW-09005%29.pdf"] }),
  // Helpers with more outputs
  part({ kind: "shifter", group: "chip", pins: [pin("ser", "in", "SER"), pin("oe", "in", "OE"), pin("rclk", "in", "RCLK"), pin("srclk", "in", "SRCLK"), pin("mr", "in", "SRCLR"), pin("vcc", "plus", "VCC"), gnd, ..."abcdefgh".split("").map((k, n) => pin(`q${n}`, "out", `Q${k.toUpperCase()}`, true)), pin("qh", "out", "QH′", true)],
    like: { least: 2, most: 7, ins: ["ser", "oe", "rclk", "srclk", "mr"], outs: ["q0", "q1", "q2", "q3", "q4", "q5", "q6", "q7", "qh"], ohms: 45, sure: (v) => 0.7 * v, limits: (_, i, k) => Array.from({ length: 8 }, (_, n) => ({ id: "amps", now: Math.abs(i[k(`q${n}`)]), max: 0.035, pin: k(`q${n}`) })) }, make: () => shifter(), sheet: ["SN74HC595", "https://www.ti.com/lit/ds/symlink/sn74hc595.pdf"] }),
  part({ kind: "servos16", group: "drive", pins: [gnd, vcc, ...two, ...Array.from({ length: 16 }, (_, n) => pin(`ch${n}`, "out", String(n), true))], like: { least: 2.3, most: 6, stand: 5.5, pulls: held(10000), ins: ["sda", "scl"], outs: Array.from({ length: 16 }, (_, n) => `ch${n}`), ohms: 220 }, options: [pick("address", "0x40", "0x41", "0x42", "0x43")], make: (item) => pca9685(at(item)), sheet: ["PCA9685", ada("PCA9685")] }),
];
