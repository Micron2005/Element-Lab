import type { Device, I2cTalk, Shown, SpiTalk } from "./device";

/** A screen of 128 dots across, one colour, with an SSD1306 chip. Commands by its data sheet. */
export function oled(rows: () => number, address: () => number): Device {
  const ram = new Uint8Array(1024);
  let [on, pump, invert, all, mode, column, page, from, to, first, last, remap, down, start, offset, contrast] = [false, false, false, false, 2, 0, 0, 0, 127, 0, 7, false, false, 0, 0, 127];
  let wants: number[] = [];
  let shown: Shown | undefined;
  let lit = 0;
  /** The number of rows its code set it up for, or 0 while it has not. */
  let rowsTold = 0;
  const reset = () => { [on, pump, invert, all, mode, column, page, from, to, first, last, remap, down, start, offset, contrast] = [false, false, false, false, 2, 0, 0, 0, 127, 0, 7, false, false, 0, 0, 127]; wants = []; shown = undefined; rowsTold = 0; };
  const more: Record<number, number> = { 0x20: 1, 0x21: 2, 0x22: 2, 0x26: 6, 0x27: 6, 0x29: 5, 0x2a: 5, 0x81: 1, 0x8d: 1, 0xa3: 2, 0xa8: 1, 0xd3: 1, 0xd5: 1, 0xd9: 1, 0xda: 1, 0xdb: 1 };
  const command = (byte: number) => {
    shown = undefined;
    if (!wants.length && more[byte]) { wants = [byte]; return; }
    if (wants.length) {
      wants.push(byte);
      if (wants.length <= more[wants[0]]) return;
      const [what, a, b] = wants;
      wants = [];
      if (what === 0x20) mode = a & 3;
      else if (what === 0x21) { [from, to] = [a & 127, b & 127]; column = from; } else if (what === 0x22) { [first, last] = [a & 7, b & 7]; page = first; } else if (what === 0x81) contrast = a;
      else if (what === 0x8d) pump = (a & 4) > 0;
      else if (what === 0xd3) offset = a & 63;
      else if (what === 0xa8) rowsTold = (a & 63) + 1;
      return;
    }
    if (byte < 0x10) column = (column & 0xf0) | byte;
    else if (byte < 0x20) column = ((byte & 7) << 4) | (column & 15);
    else if (byte >= 0x40 && byte < 0x80) start = byte & 63;
    else if (byte === 0xa0 || byte === 0xa1) remap = byte === 0xa1;
    else if (byte === 0xa4 || byte === 0xa5) all = byte === 0xa5;
    else if (byte === 0xa6 || byte === 0xa7) invert = byte === 0xa7;
    else if (byte === 0xae || byte === 0xaf) on = byte === 0xaf;
    else if (byte >= 0xb0 && byte < 0xb8) page = byte & 7;
    else if (byte === 0xc0 || byte === 0xc8) down = byte === 0xc8;
  };
  const data = (byte: number) => {
    shown = undefined;
    ram[page * 128 + (remap ? column : 127 - column)] = byte;
    if (mode === 2) column = (column + 1) & 127;
    else if (mode === 0) { if (column === to) { column = from; page = page === last ? first : (page + 1) & 7; } else column = (column + 1) & 127; } else if (page === last) { page = first; column = column === to ? from : (column + 1) & 127; } else page = (page + 1) & 7;
  };
  let [control, next] = [0, true];
  const talk: I2cTalk = {
    answers: (to) => to === address(),
    start: () => { next = true; return true; },
    write: (byte) => {
      if (next) { control = byte; next = false; return true; }
      if (control & 0x40) data(byte); else command(byte);
      if (control & 0x80) next = true;
      return true;
    },
    read: () => (on ? 0 : 0x40), stop: () => {},
  };
  const draw = (): Shown => {
    const h = rows();
    const dots = new Uint8Array(128 * h);
    lit = 0;
    if (on && pump) for (let y = 0; y < h; y += 1) {
      const line = ((down ? y : h - 1 - y) + start + offset) & 63;
      for (let x = 0; x < 128; x += 1) {
        const dot = all || (((ram[(line >> 3) * 128 + x] >> (line & 7)) & 1) === 1) !== invert;
        if (dot) { dots[y * 128 + x] = 1; lit += 1; }
      }
    }
    return { is: "dots", w: 128, h, data: dots, lit: on && pump };
  };
  return {
    i2c: { sda: "sda", scl: "scl", talk },
    power: (up) => { if (!up) reset(); else for (let k = 0; k < ram.length; k += 1) ram[k] = (k * 73 + (k >> 5) * 29) & 0xff; },
    // A screen full of light takes about 20 mA more than a dark one.
    amps: () => (on && pump ? 0.002 + 0.02 * (lit / (128 * rows())) * (0.3 + (0.7 * contrast) / 255) : 0.0003),
    read: () => ({ lit: on && pump ? 1 : 0, ...(rowsTold ? { rowsTold } : {}) }),
    show: () => (shown ??= draw()),
    change: () => { shown = undefined; },
  };
}

/** The chip in nearly every screen of letters: HD44780. It takes a whole byte, or one half after the other. */
export class Letters {
  private readonly text = new Uint8Array(80).fill(32);
  private readonly drawn = new Uint8Array(64);
  private half = false;
  private wide = true;
  private high = -1;
  private at = 0;
  private signs = false;
  private step = 1;
  private moves = false;
  private shift = 0;
  private two = false;
  private busy = 0;
  on = false;
  dirty = true;
  constructor(private readonly rows: () => number, private readonly cols: () => number) {}
  power(t: number) { this.text.fill(32); this.half = false; this.wide = true; this.high = -1; this.at = 0; this.signs = false; this.step = 1; this.moves = false; this.shift = 0; this.two = false; this.on = false; this.busy = t + 0.01; this.dirty = true; }
  /** What stands on its wires at the end of a pulse. */
  take(letter: boolean, value: number, t: number, halves: boolean) {
    // Woken with only four wires joined, it takes each half for a whole byte until it is told.
    if (this.wide) { if (t >= this.busy) this.byte(letter, halves ? value & 0xf0 : value, t); return; }
    if (this.high < 0) { this.high = value & 0xf0; return; }
    const byte = this.high | (value >> 4);
    this.high = -1;
    if (t >= this.busy) this.byte(letter, byte, t);
  }
  private move(by: number) { this.at = this.two ? (this.at + by + 80) % 80 : (this.at + by + 80) % 80; }
  private byte(letter: boolean, byte: number, t: number) {
    this.dirty = true;
    this.busy = t + 3e-5;
    if (letter) {
      if (this.signs) { this.drawn[this.at & 63] = byte & 31; this.at = (this.at + this.step + 64) & 63; return; }
      this.text[this.at] = byte;
      this.move(this.step);
      if (this.moves) this.shift += this.step;
      return;
    }
    if (byte & 0x80) { const to = byte & 0x7f; this.signs = false; this.at = this.two ? (to >= 0x40 ? 40 + ((to - 0x40) % 40) : to % 40) : to % 80; } else if (byte & 0x40) { this.signs = true; this.at = byte & 63; } else if (byte & 0x20) { this.wide = (byte & 16) > 0; this.two = (byte & 8) > 0; this.high = -1; } else if (byte & 0x10) { const by = byte & 4 ? 1 : -1; if (byte & 8) this.shift -= by; else this.move(by); } else if (byte & 8) this.on = (byte & 4) > 0;
    else if (byte & 4) { this.step = byte & 2 ? 1 : -1; this.moves = (byte & 1) > 0; } else if (byte & 3) { if (byte & 1) { this.text.fill(32); this.step = 1; } this.at = 0; this.signs = false; this.shift = 0; this.busy = t + 0.0013; }
  }
  show(light: boolean, clear = true): Shown {
    const [rows, cols] = [this.rows(), this.cols()];
    const sign = (code: number) => (code < 16 ? String.fromCharCode(0xe000 + (code & 7)) : code === 0x7e ? "→" : code === 0x7f ? "←" : code === 0x5c ? "¥" : code === 0xdf ? "°" : code === 0xff ? "█" : code === 0xe4 ? "µ" : code === 0xf4 ? "Ω" : code === 0xe0 ? "α" : code === 0xf7 ? "π" : code < 0x7e && code > 31 ? String.fromCharCode(code) : code === 0x20 ? " " : "▒");
    const line = (row: number) => Array.from({ length: cols }, (_, x) => {
      if (!clear) return " ";
      // Before it is told that it has two lines, its first one shows as full blocks and the other stays empty.
      if (!this.two && rows > 1 && row > 0) return " ";
      const from = row % 2 ? 40 : 0;
      const place = (row > 1 ? cols : 0) + x + this.shift;
      return this.on ? sign(this.text[from + (((place % 40) + 40) % 40)]) : this.two ? " " : "█";
    }).join("");
    return { is: "text", rows: Array.from({ length: rows }, (_, row) => line(row)), lit: light, glyphs: this.drawn.slice() };
  }
}

/** A screen of letters with the small board on its back (PCF8574) that turns two wires into eight. */
export function lcdTwoWire(rows: () => number, cols: () => number, address: () => number): Device {
  const letters = new Letters(rows, cols);
  let port = 0xff;
  let light = true;
  let shown: Shown | undefined;
  return {
    i2c: { sda: "sda", scl: "scl", talk: {
      answers: (to) => to === address(), start: () => true, stop: () => {}, read: () => port,
      write: (byte, t) => {
        const fell = (port & 4) > 0 && !(byte & 4);
        // What counts stands on the wires as the pulse ends.
        if (fell && !(port & 2)) letters.take((byte & 1) > 0, byte & 0xf0, t, true);
        if (((byte & 8) > 0) !== light) { light = (byte & 8) > 0; shown = undefined; }
        port = byte;
        return true;
      },
    } },
    power: (up, t) => { port = 0xff; light = true; if (up) letters.power(t); shown = undefined; },
    amps: () => (light ? 0.022 : 0.0025),
    read: () => ({ lit: light ? 1 : 0, text: letters.on ? 1 : 0 }),
    show: () => { if (letters.dirty || !shown) { letters.dirty = false; shown = letters.show(light); } return shown; },
    change: () => { shown = undefined; },
  };
}
/** The same screen without that board: six wires from the program, and one that sets how dark the letters are. */
export function lcdWires(rows: () => number, cols: () => number): Device {
  const letters = new Letters(rows, cols);
  const pins: Record<string, boolean> = {};
  let [contrast, light, volts, at] = [false, false, 0, 0];
  let shown: Shown | undefined;
  return {
    edge: (pin, high, t) => {
      pins[pin] = high;
      if (pin !== "e" || high || pins.rw) return;
      let value = 0;
      for (let k = 0; k < 8; k += 1) if (pins[`d${k}`]) value |= 1 << k;
      letters.take(Boolean(pins.rs), value, t, false);
    },
    sense: (pin, now) => {
      if (pin === "vdd") volts = now;
      else if (pin === "a") { if (now > 2.9 !== light) { light = now > 2.9; shown = undefined; } } else if (pin === "v0") { at = now; const clear = volts - now > 3.4; if (clear !== contrast) { contrast = clear; shown = undefined; } }
    },
    power: (up, t) => { for (const pin of Object.keys(pins)) delete pins[pin]; if (up) letters.power(t); shown = undefined; },
    amps: () => 0.0015,
    read: () => ({ lit: light ? 1 : 0, text: letters.on && contrast ? 1 : 0, clear: contrast ? 1 : 0, begun: letters.on ? 1 : 0, contrastAt: at }),
    show: () => { if (letters.dirty || !shown) { letters.dirty = false; shown = letters.show(light, contrast); } return shown; },
    change: () => { shown = undefined; },
  };
}

/** A colour screen of 240 by 320 dots with an ILI9341 chip. */
export function tft(): Device {
  const [W, H] = [240, 320];
  const ram = new Uint8Array(W * H * 3);
  let [chosen, asData, awake, on, invert, turned, sixteen] = [false, false, false, false, false, 0, false];
  /** Whether a dot was ever sent to it. Without one it shows nothing, however well it was started. */
  let drawn = false;
  let [x0, x1, y0, y1, x, y] = [0, W - 1, 0, H - 1, 0, 0];
  let what = 0;
  let args: number[] = [];
  let shown: Shown | undefined;
  let light = false;
  const reset = () => { [awake, on, invert, turned, sixteen] = [false, false, false, 0, false]; [x0, x1, y0, y1, x, y] = [0, W - 1, 0, H - 1, 0, 0]; what = 0; args = []; shown = undefined; drawn = false; };
  const dot = (r: number, g: number, b: number) => {
    drawn = true;
    let [px, py] = turned & 0x20 ? [y, x] : [x, y];
    if (turned & 0x40) px = W - 1 - px;
    if (turned & 0x80) py = H - 1 - py;
    // Upright on the module, its own columns run from the right.
    px = W - 1 - px;
    if (px >= 0 && px < W && py >= 0 && py < H) ram.set(turned & 8 ? [r, g, b] : [b, g, r], (py * W + px) * 3);
    if (++x > x1) { x = x0; if (++y > y1) y = y0; }
    shown = undefined;
  };
  const talk: SpiTalk = { byte: (value) => {
    if (!chosen) return null;
    if (!asData) {
      what = value;
      args = [];
      shown = undefined;
      if (value === 1) reset();
      else if (value === 0x10) awake = false;
      else if (value === 0x11) awake = true;
      else if (value === 0x20 || value === 0x21) invert = value === 0x21;
      else if (value === 0x28 || value === 0x29) on = value === 0x29;
      else if (value === 0x2c) { x = x0; y = y0; }
      return 0;
    }
    args.push(value);
    if (what === 0x2c || what === 0x3c) {
      if (sixteen && args.length === 2) { const c = (args[0] << 8) | args[1]; args = []; dot(((c >> 11) * 255) / 31, (((c >> 5) & 63) * 255) / 63, ((c & 31) * 255) / 31); } else if (!sixteen && args.length === 3) { const [r, g, b] = args; args = []; dot(r & 0xfc, g & 0xfc, b & 0xfc); }
    } else if (what === 0x2a && args.length === 4) [x0, x1] = [(args[0] << 8) | args[1], (args[2] << 8) | args[3]];
    else if (what === 0x2b && args.length === 4) [y0, y1] = [(args[0] << 8) | args[1], (args[2] << 8) | args[3]];
    else if (what === 0x36 && args.length === 1) turned = value;
    else if (what === 0x3a && args.length === 1) sixteen = (value & 7) === 5;
    return 0;
  } };
  return {
    spi: { sck: "sck", mosi: "mosi", miso: "miso", talk },
    edge: (pin, high) => { if (pin === "cs") chosen = !high; else if (pin === "dc") asData = high; else if (pin === "rst" && !high) reset(); },
    sense: (_, volts) => { if (volts > 2.4 !== light) { light = volts > 2.4; shown = undefined; } },
    power: () => { reset(); chosen = true; asData = false; },
    amps: () => 0.012,
    read: () => ({ lit: light ? 1 : 0, text: on && awake && drawn ? 1 : 0, begun: on && awake ? 1 : 0 }),
    show: () => (shown ??= { is: "colours", w: W, h: H, data: on && awake ? (invert ? ram.map((v) => 255 - v) : ram.slice()) : new Uint8Array(W * H * 3).fill(on || !light ? 0 : 235), lit: light }),
  };
}

/** Coloured lights in a row (WS2812B). Each takes the first 24 bits it gets and hands on the rest; a longer pulse is a 1. */
export function strip(count: () => number, wide: () => number): Device {
  let now = new Uint8Array(0);
  let bits = 0;
  let coming = new Uint8Array(0);
  let [rose, fell] = [-1, 0];
  let shown: Shown | undefined;
  let sum = 0;
  const size = () => count() * 3;
  const latch = () => { if (bits < 24) { bits = 0; return; } const whole = Math.min(size(), Math.floor(bits / 24) * 3); now = Uint8Array.from({ length: size() }, (_, k) => (k < whole ? coming[k] : now[k] ?? 0)); bits = 0; sum = now.reduce((a, b) => a + b, 0); shown = undefined; };
  let last = 0;
  return {
    edge: (_, high, t) => {
      last = t;
      if (high) { if (t - fell > 5e-5) latch(); rose = t; return; }
      fell = t;
      if (rose < 0) return;
      const wideEnough = t - rose > 5.8e-7;
      if (t - rose < 1e-7) return;
      if (coming.length !== size()) coming = new Uint8Array(size());
      const byte = bits >> 3;
      if (byte < coming.length) { const mask = 128 >> (bits & 7); coming[byte] = wideEnough ? coming[byte] | mask : coming[byte] & ~mask; }
      bits += 1;
    },
    power: () => { now = new Uint8Array(size()); bits = 0; rose = -1; sum = 0; shown = undefined; },
    amps: (t) => { if (bits && t - last > 5e-5) latch(); return count() * 0.0008 + (sum / 255) * 0.016; },
    read: () => ({ lit: sum > 0 ? 1 : 0, glow: sum / Math.max(1, size() * 255) }),
    // Colours come in as green, red, blue.
    show: () => (shown ??= { is: "colours", w: Math.min(wide(), count()), h: Math.ceil(count() / wide()), lit: sum > 0, data: Uint8Array.from({ length: Math.ceil(count() / wide()) * Math.min(wide(), count()) * 3 }, (_, k) => now[Math.floor(k / 3) * 3 + [1, 0, 2][k % 3]] ?? 0) }),
    change: () => { shown = undefined; },
  };
}

/** Eight by eight lights with a MAX7219 chip, any number of them in a row. */
export function matrix(blocks: () => number): Device {
  let chips: { digit: Uint8Array; on: boolean; test: boolean; bright: number; scan: number; decode: number }[] = [];
  let bits: number[] = [];
  let [chosen, data, clock] = [true, false, false];
  let shown: Shown | undefined;
  const fresh = () => { chips = Array.from({ length: blocks() }, () => ({ digit: new Uint8Array(8), on: false, test: false, bright: 0, scan: 0, decode: 0 })); bits = []; shown = undefined; };
  const push = (bit: number) => { bits.push(bit); if (bits.length > 16 * blocks()) bits.shift(); };
  const latch = () => {
    // The word that came in last is for the first block; those before it have been handed on.
    chips.forEach((chip, k) => {
      const word = bits.slice(-16 * (k + 1), bits.length - 16 * k);
      if (word.length < 16) return;
      const [to, value] = [word.slice(4, 8), word.slice(8)].map((list) => list.reduce((a, b) => a * 2 + b, 0));
      if (to >= 1 && to <= 8) chip.digit[to - 1] = value;
      else if (to === 9) chip.decode = value;
      else if (to === 10) chip.bright = value & 15;
      else if (to === 11) chip.scan = value & 7;
      else if (to === 12) chip.on = (value & 1) > 0;
      else if (to === 15) chip.test = (value & 1) > 0;
    });
    shown = undefined;
  };
  const lights = () => chips.reduce((sum, chip) => sum + (chip.test ? 64 * 16 : chip.on ? [...chip.digit].slice(0, chip.scan + 1).reduce((a, row) => a + (row.toString(2).match(/1/g)?.length ?? 0), 0) * (chip.bright + 0.5) : 0), 0);
  return {
    spi: { sck: "clk", mosi: "din", talk: { byte: (value) => { for (let k = 7; k >= 0; k -= 1) push((value >> k) & 1); return null; } } },
    edge: (pin, high) => {
      if (pin === "din") data = high;
      else if (pin === "clk") { if (high && !clock) push(data ? 1 : 0); clock = high; } else { if (high && !chosen) latch(); chosen = high; }
    },
    power: () => fresh(),
    // Its eight rows take turns, so each light gets an eighth of 40 mA.
    amps: () => 0.008 * blocks() + (lights() * 0.04) / 8 / 16,
    read: () => ({ lit: lights() > 0 ? 1 : 0 }),
    show: () => {
      if (shown) return shown;
      const w = blocks() * 8;
      const dots = new Uint8Array(w * 8);
      chips.forEach((chip, k) => { for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) if (chip.test || (chip.on && y <= chip.scan && (chip.digit[y] >> (7 - x)) & 1)) dots[y * w + (blocks() - 1 - k) * 8 + x] = 1; });
      return (shown = { is: "dots", w, h: 8, data: dots, lit: lights() > 0 });
    },
    change: () => { if (chips.length !== blocks()) fresh(); },
  };
}
