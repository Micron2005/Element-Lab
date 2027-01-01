import { ROOM_C } from "../engine";
import { Line, registers, type Device } from "./device";

type Get<K extends string = string> = (key: K) => number;

/** Finds where a rising (or falling) formula gives this answer. Chips hand out raw numbers, and the program works backwards from them. */
function find(f: (raw: number) => number, wanted: number, low: number, high: number): number {
  const up = f(high) > f(low);
  while (high - low > 1) { const mid = Math.floor((low + high) / 2); if (f(mid) < wanted === up) low = mid; else high = mid; }
  return Math.abs(f(low) - wanted) < Math.abs(f(high) - wanted) ? low : high;
}

/** Numbers that a BME280 is given in the factory, here those of the example in its data sheet, and the maker's own formulas. */
const T = [27504, 26435, -1000];
const P = [36477, -10685, 3024, 2855, 140, -7, 15500, -14600, 6000];
const H = [75, 362, 0, 313, 50, 30];
const fine = (raw: number) => (raw / 16384 - T[0] / 1024) * T[1] + (raw / 131072 - T[0] / 8192) ** 2 * T[2];
function pascal(raw: number, warm: number): number {
  let a = warm / 2 - 64000;
  const b = ((a * a * P[5]) / 32768 + a * P[4] * 2) / 4 + P[3] * 65536;
  a = (1 + ((P[2] * a * a) / 524288 + P[1] * a) / 524288 / 32768) * P[0];
  const p = ((1048576 - raw - b / 4096) * 6250) / a;
  return p + ((P[8] * p * p) / 2147483648 + (p * P[7]) / 32768 + P[6]) / 16;
}
function damp(raw: number, warm: number): number {
  const a = warm - 76800;
  const h = (raw - (H[3] * 64 + (H[4] / 16384) * a)) * (H[1] / 65536) * (1 + (H[5] / 67108864) * a * (1 + (H[2] / 67108864) * a));
  return h * (1 - (H[0] * h) / 524288);
}
export const bmeFormulas = { fine, pascal, damp };

/** Warmth, damp and air pressure: BME280. */
export function bme280(get: Get<"celsius" | "damp" | "hpa">, address: () => number): Device {
  const own = new Uint8Array(256);
  const reset = () => { own.fill(0); own[0xd0] = 0x60; const put = (at: number, value: number) => { own[at] = value & 255; own[at + 1] = (value >> 8) & 255; }; T.forEach((v, k) => put(0x88 + 2 * k, v)); P.forEach((v, k) => put(0x8e + 2 * k, v)); own[0xa1] = H[0]; put(0xe1, H[1]); own[0xe3] = H[2]; own[0xe4] = H[3] >> 4; own[0xe5] = (H[3] & 15) | ((H[4] & 15) << 4); own[0xe6] = H[4] >> 4; own[0xe7] = H[5]; own.set([0x80, 0, 0, 0x80, 0, 0, 0x80, 0], 0xf7); };
  reset();
  const measure = () => {
    const t = find((raw) => fine(raw) / 5120, get("celsius"), 0, 1048575);
    const warm = fine(t);
    const p = find((raw) => pascal(raw, warm), get("hpa") * 100, 0, 1048575);
    const h = find((raw) => damp(raw, warm), get("damp"), 0, 65535);
    const [ct, cp, ch] = [(own[0xf4] >> 5) & 7, (own[0xf4] >> 2) & 7, own[0xf2] & 7];
    // What it was told not to measure keeps saying 0x80000.
    const [pv, tv, hv] = [cp ? p : 0x80000, ct ? t : 0x80000, ch ? h : 0x8000];
    own.set([pv >> 12, (pv >> 4) & 255, (pv & 15) << 4, tv >> 12, (tv >> 4) & 255, (tv & 15) << 4, hv >> 8, hv & 255], 0xf7);
  };
  let due = -1;
  return {
    i2c: { sda: "sda", scl: "scl", talk: registers(address, {
      begin: (t) => { if ((own[0xf4] & 3) === 3) measure(); else if (due >= 0 && t >= due) { measure(); due = -1; own[0xf4] &= 0xfc; } },
      get: (at, t) => (at === 0xf3 ? (due >= 0 && t < due ? 8 : 0) : own[at]),
      set: (at, value, t) => { if (at === 0xe0) { if (value === 0xb6) reset(); } else if (at === 0xf2 || at === 0xf4 || at === 0xf5) { own[at] = value; if (at === 0xf4 && (value & 3) % 3) due = t + 0.01; } },
      // Writing takes pairs of place and value, so nothing moves on by itself there; reading does.
      after: (at) => (at + 1) & 255,
    }) },
    power: () => { reset(); due = -1; },
    amps: () => 0.0007,
  };
}

/** Tilt and turning: MPU-6050. It wakes up asleep. On a robot, `moves` is what it feels there: in g along its three directions, and in degrees a second round them. */
export function mpu6050(get: Get<"tiltX" | "tiltY" | "spin">, address: () => number, moves: () => readonly number[] | undefined = () => undefined): Device {
  const own = new Uint8Array(128);
  const reset = () => { own.fill(0); own[0x6b] = 0x40; own[0x75] = 0x68; };
  reset();
  const measure = () => {
    if (own[0x6b] & 0x40) return;
    const [x, y] = [(get("tiltX") * Math.PI) / 180, (get("tiltY") * Math.PI) / 180];
    const g = 16384 / 2 ** ((own[0x1c] >> 3) & 3);
    const d = 131 / 2 ** ((own[0x1b] >> 3) & 3);
    // Tilted about one side and then the other, this is how gravity falls on its three directions.
    const [ax, ay, az, gx, gy, gz] = moves() ?? [-Math.sin(y), Math.sin(x) * Math.cos(y), Math.cos(x) * Math.cos(y), 0, 0, get("spin")];
    const now = [ax * g, ay * g, az * g, (ROOM_C + 3 - 36.53) * 340, gx * d, gy * d, gz * d];
    now.forEach((value, k) => { const n = Math.round(Math.max(-32768, Math.min(32767, value))); own[0x3b + 2 * k] = (n >> 8) & 255; own[0x3c + 2 * k] = n & 255; });
  };
  return {
    i2c: { sda: "sda", scl: "scl", talk: registers(address, { begin: measure, get: (at) => (at === 0x3a ? 1 : own[at & 127]), set: (at, value) => { if (at === 0x6b && value & 0x80) reset(); else if (at !== 0x75) own[at & 127] = value; }, after: (at) => (at === 0x74 ? at : (at + 1) & 127) }) },
    power: reset,
    amps: () => (own[0x6b] & 0x40 ? 0.0012 : 0.005),
    read: () => ({ awake: own[0x6b] & 0x40 ? 0 : 1 }),
  };
}

/** Light in lux: BH1750. */
export function bh1750(get: Get<"light">, address: () => number): Device {
  let [on, mode, ready, value, high] = [false, 0, Infinity, 0, true];
  const settle = (t: number) => { if (t < ready) return; value = Math.min(65535, Math.round(get("light") * 1.2 * ((mode & 3) === 1 ? 2 : 1))); if ((mode & 3) === 3) value &= ~3; if (mode & 0x20) { on = false; ready = Infinity; } };
  return {
    i2c: { sda: "sda", scl: "scl", talk: {
      answers: (to) => to === address(), stop: () => {},
      start: (_, reading, t) => { high = true; if (reading) settle(t); return true; },
      write: (byte, t) => { if (byte === 0) on = false; else if (byte === 1) on = true; else if (byte === 7) { if (on) value = 0; } else if (byte & 0x30) { mode = byte; on = true; ready = t + ((byte & 3) === 3 ? 0.016 : 0.12); } return true; },
      read: () => { const byte = high ? value >> 8 : value & 255; high = !high; return byte; },
    } },
    power: () => { [on, mode, ready, value] = [false, 0, Infinity, 0]; },
    amps: () => (on ? 0.0002 : 0.00005),
  };
}

const bcd = (n: number) => (Math.floor(n / 10) << 4) | n % 10;
/** Noon on the first of January 2026, a Thursday. */
const BEGAN = Date.UTC(2026, 0, 1, 12);
/** A clock that keeps going on its own battery: DS3231. */
export function ds3231(): Device {
  const own = new Uint8Array(19);
  let base = BEGAN;
  const fresh = () => { own.fill(0); own[0x0e] = 0x1c; own[0x0f] = 0x88; };
  fresh();
  const load = (t: number) => {
    const now = new Date(base + Math.floor(t * 1000));
    own.set([bcd(now.getUTCSeconds()), bcd(now.getUTCMinutes()), bcd(now.getUTCHours()), now.getUTCDay() || 7, bcd(now.getUTCDate()), bcd(now.getUTCMonth() + 1) | 0x80, bcd(now.getUTCFullYear() % 100)]);
    const c = Math.round((ROOM_C + 0.25) * 4);
    own[0x11] = c >> 2; own[0x12] = (c & 3) << 6;
  };
  const from = (byte: number) => (byte >> 4) * 10 + (byte & 15);
  return {
    i2c: { sda: "sda", scl: "scl", talk: registers(() => 0x68, {
      begin: load, get: (at) => own[at % 19],
      set: (at, value, t) => {
        if (at > 6) { own[at % 19] = at === 15 ? value & (own[15] | 0x7f) : value; return; }
        load(t);
        own[at] = value;
        const hour = own[2] & 0x40 ? (from(own[2] & 0x1f) % 12) + (own[2] & 0x20 ? 12 : 0) : from(own[2] & 0x3f);
        base = Date.UTC(2000 + from(own[6]), from(own[5] & 0x1f) - 1, from(own[4]), hour, from(own[1]), from(own[0])) - Math.floor(t * 1000);
      }, after: (at) => (at + 1) % 19,
    }) },
    amps: () => 0.0002,
  };
}

/** Sixteen outputs that switch by themselves, for servos and lights: PCA9685. */
export function pca9685(address: () => number): Device {
  const own = new Uint8Array(256);
  const reset = () => { own.fill(0); own[0] = 0x11; own[1] = 4; own[0xfe] = 0x1e; for (let k = 0; k < 16; k += 1) own[9 + 4 * k] = 0x10; };
  reset();
  const round = () => ((own[0xfe] + 1) * 4096) / 25e6;
  const word = (at: number) => own[at] | (own[at + 1] << 8);
  const list = Array.from({ length: 16 }, (_, k) => `ch${k}`);
  return {
    i2c: { sda: "sda", scl: "scl", talk: registers(address, {
      get: (at) => own[at],
      set: (at, value) => { if (at >= 0xfa && at <= 0xfd) { for (let k = 0; k < 16; k += 1) own[6 + 4 * k + at - 0xfa] = value; } else if (at === 0xfe) { if (own[0] & 0x10) own[at] = Math.max(3, value); } else if (at === 0) own[0] = value & 0x7f; else own[at] = value; },
      after: (at) => (own[0] & 0x20 ? (at + 1) & 255 : at),
    }) },
    power: reset,
    drives: (pin, t) => {
      const at = 6 + 4 * Number(pin.slice(2));
      const [on, off] = [word(at), word(at + 2)];
      if (own[0] & 0x10 || off & 0x1000) return 0;
      if (on & 0x1000) return 1;
      const now = ((t / round()) % 1) * 4096;
      return (on <= off ? now >= on && now < off : now >= on || now < off) ? 1 : 0;
    },
    next: (t) => {
      if (own[0] & 0x10) return Infinity;
      const size = round();
      let soon = Infinity;
      for (let k = 0; k < 16; k += 1) {
        const at = 6 + 4 * k;
        const [on, off] = [word(at), word(at + 2)];
        if ((on | off) & 0x1000 || on === off) continue;
        for (const edge of [on, off]) { let when = (Math.floor(t / size) + edge / 4096) * size; if (when <= t + 1e-9) when += size; soon = Math.min(soon, when); }
      }
      return soon;
    },
    amps: () => 0.006,
    read: () => Object.fromEntries(list.map((pin, k) => [pin, (word(8 + 4 * k) & 0x1000 ? 0 : (word(8 + 4 * k) - word(6 + 4 * k) + 4096) % 4096) / 4096])),
  };
}

/** Warmth and damp over one wire: DHT22 and the simpler DHT11. */
export function dht(get: Get<"celsius" | "damp">, simple: () => boolean): Device {
  const line = new Line(null);
  let [fell, ready, last] = [-1, 1, [0, 0, 0, 0]];
  const measure = () => {
    const [c, h] = [get("celsius"), get("damp")];
    if (simple()) return [Math.round(Math.min(95, Math.max(20, h))), 0, Math.round(Math.min(50, Math.max(0, c))), 0];
    const [a, b] = [Math.round(h * 10), Math.round(Math.abs(c) * 10) | (c < 0 ? 0x8000 : 0)];
    return [a >> 8, a & 255, b >> 8, b & 255];
  };
  let known = -9;
  return {
    edge: (_, high, t) => {
      if (!high) { if (t > line.last) fell = t; return; }
      const long = fell >= 0 ? t - fell : 0;
      fell = -1;
      // Asked by holding the wire low for a moment. The simpler one needs far longer.
      if (long < (simple() ? 0.016 : 0.0008) || t < ready || t < line.last) return;
      if (t - known > (simple() ? 1 : 2)) { last = measure(); known = t; }
      const bytes = [...last, last.reduce((a, b) => a + b, 0) & 255];
      line.clear(null);
      let at = t + 3e-5;
      // It only ever pulls the wire low and lets go of it again: its resistor is what makes a high. So a board that still holds the wire low
      // while it answers carries no more than that resistor lets through. (That it has an open output is from memory, not from its data sheet.)
      line.set(at, 0); line.set((at += 8e-5), null); at += 8e-5;
      for (const byte of bytes) for (let bit = 7; bit >= 0; bit -= 1) { line.set(at, 0); at += 5e-5; line.set(at, null); at += (byte >> bit) & 1 ? 7e-5 : 2.7e-5; }
      line.set(at, 0);
      line.set(at + 5e-5, null);
    },
    drives: (_, t) => line.at(t), next: (t) => line.next(t),
    power: (_, t) => { line.clear(null); ready = t + 1; known = -9; fell = -1; },
    amps: () => 0.0005,
  };
}

/** How far away something is, by the time an echo takes: HC-SR04. Beyond four metres nothing comes back. */
export function sonar(get: Get<"cm">): Device {
  const line = new Line(0);
  let rose = -1;
  return {
    edge: (_, high, t) => {
      if (high) { rose = t; return; }
      const long = rose >= 0 ? t - rose : 0;
      rose = -1;
      if (long < 5e-6 || t < line.last) return;
      const cm = get("cm");
      const from = t + 4.5e-4;
      line.set(from, 1);
      line.set(from + (cm > 400 ? 0.038 : (2 * Math.max(2, cm)) / 100 / (331.3 + 0.606 * ROOM_C)), 0);
    },
    drives: (_, t) => line.at(t), next: (t) => line.next(t),
    power: () => { line.clear(0); rose = -1; },
    amps: (t) => (line.next(t) < Infinity ? 0.015 : 0.002),
  };
}

const crc8 = (bytes: number[]) => bytes.reduce((crc, byte) => { for (let k = 0; k < 8; k += 1) { const mix = (crc ^ (byte >> k)) & 1; crc >>= 1; if (mix) crc ^= 0x8c; } return crc; }, 0);
/** Warmth over one wire that many of them can share: DS18B20. */
export function ds18b20(get: Get<"celsius">, serial: number): Device {
  const line = new Line(null);
  const id = [0x28, serial & 255, (serial >> 8) & 255, (serial >> 16) & 255, 0, 0, 0];
  id.push(crc8(id));
  const idBit = (k: number) => (id[k >> 3] >> (k & 7)) & 1;
  let [state, fell, held, count, byte] = ["idle" as "idle" | "rom" | "match" | "search" | "do" | "say" | "store" | "busy", -1, false, 0, 0];
  let say: number[] = [];
  let store: number[] = [];
  let pad = [0x50, 0x05, 0x4b, 0x46, 0x7f];
  let done = -1;
  const settle = (t: number) => { if (done >= 0 && t >= done) { const bits = 9 + ((pad[4] >> 5) & 3); const raw = Math.round(get("celsius") * 2 ** (bits - 8)) * 2 ** (12 - bits); pad[0] = raw & 255; pad[1] = (raw >> 8) & 255; done = -1; } };
  const whole = () => { const list = [...pad, 0xff, 0x0c, 0x10]; return [...list, crc8(list)]; };
  const order = (what: number, t: number) => {
    count = 0; byte = 0;
    if (state === "rom") state = what === 0xcc ? "do" : what === 0x55 ? "match" : what === 0xf0 ? "search" : what === 0x33 ? ((say = [...id]), "say") : "idle";
    else if (what === 0x44) { done = t + 0.75 / 2 ** (3 - ((pad[4] >> 5) & 3)); state = "busy"; } else if (what === 0xbe) { settle(t); say = whole(); state = "say"; } else if (what === 0x4e) { store = []; state = "store"; } else if (what === 0xb4) { say = [0xff]; state = "say"; } else state = "idle";
  };
  /** A bit from the program. */
  const bit = (b: number, t: number) => {
    if (state === "search") { if (count % 3 === 2) { if (b !== idBit(Math.floor(count / 3))) state = "idle"; else if (count === 191) state = "idle"; } count += 1; return; }
    if (state === "match") { if (b !== idBit(count)) { state = "idle"; return; } count += 1; if (count === 64) { state = "do"; count = 0; byte = 0; } return; }
    if (state !== "rom" && state !== "do" && state !== "store") return;
    byte |= b << count;
    count += 1;
    if (count < 8) return;
    if (state === "store") { store.push(byte); count = 0; byte = 0; if (store.length === 3) { pad = [pad[0], pad[1], store[0], store[1], store[2] | 0x1f]; state = "idle"; } } else order(byte, t);
  };
  /** Does it answer in this slot, and with what? */
  const answer = (t: number): number | null => {
    if (state === "say") { const b = (say[count >> 3] ?? 255) >> (count & 7) & 1; count += 1; return b; }
    if (state === "busy") { settle(t); return done < 0 ? 1 : 0; }
    if (state === "search" && count % 3 < 2) { const b = idBit(Math.floor(count / 3)); const now = count % 3 ? 1 - b : b; count += 1; return now; }
    return null;
  };
  return {
    edge: (_, high, t) => {
      if (!high) {
        fell = t;
        const now = answer(t);
        held = now !== null;
        if (now === 0) { line.set(t, 0); line.set(t + 3e-5, null); }
        return;
      }
      if (fell < 0) return;
      const long = t - fell;
      fell = -1;
      if (long > 4.5e-4) { state = "rom"; count = 0; byte = 0; line.clear(null); line.set(t + 3e-5, 0); line.set(t + 1.5e-4, null); return; }
      if (!held) bit(long < 2.5e-5 ? 1 : 0, t);
      held = false;
    },
    drives: (_, t) => line.at(t), next: (t) => line.next(t),
    power: () => { state = "idle"; pad = [0x50, 0x05, 0x4b, 0x46, 0x7f]; done = -1; line.clear(null); fell = -1; },
    amps: (t) => (done >= 0 && t < done ? 0.001 : 1e-6),
  };
}

/** Hears a remote control: TSOP38238 and its like. The button pressed is a setting, sent the way most remotes do (NEC). */
export const REMOTE = ["none", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "+", "-", "ok"];
const CODES: Record<string, number> = { "0": 0x16, "1": 0x0c, "2": 0x18, "3": 0x5e, "4": 0x08, "5": 0x1c, "6": 0x5a, "7": 0x42, "8": 0x52, "9": 0x4a, "+": 0x15, "-": 0x07, ok: 0x43 };
export function infrared(button: () => string): Device {
  const line = new Line(1);
  let [was, now, again] = ["none", 0, Infinity];
  const send = (t: number) => {
    const bytes = [0, 0xff, CODES[button()], 255 - CODES[button()]];
    let at = Math.max(t, line.last) + 1e-4;
    const start = at;
    line.set(at, 0); line.set((at += 9e-3), 1); at += 4.5e-3;
    for (const byte of bytes) for (let k = 0; k < 8; k += 1) { line.set(at, 0); line.set((at += 5.6e-4), 1); at += (byte >> k) & 1 ? 1.69e-3 : 5.6e-4; }
    line.set(at, 0); line.set(at + 5.6e-4, 1);
    again = start + 0.11;
  };
  const repeat = (t: number) => { while (button() !== "none" && again < t + 0.05) { line.set(again, 0); line.set(again + 9e-3, 1); line.set(again + 11.25e-3, 0); line.set(again + 11.81e-3, 1); again += 0.11; } };
  const look = (t: number) => { now = Math.max(now, t); if (button() !== was) { was = button(); if (was !== "none") send(t); else again = Infinity; } else repeat(t); };
  return {
    drives: (_, t) => { look(t); return line.at(t); },
    next: (t) => { look(t); return Math.min(line.next(t), was === "none" ? Infinity : again + 1e-6); },
    power: () => { line.clear(1); was = "none"; again = Infinity; },
    amps: () => 0.0004,
  };
}

/** Where it is, how fast and what time it is, from satellites: a NEO-6M and its like. It says so once a second, as lines of text. */
export function gps(get: Get<"north" | "east" | "speed" | "course">, sees: () => boolean): Device {
  const line = new Line(1);
  let next = Infinity;
  /** Where it was set to be, how many degrees north and east it has gone since, and when it last said so. */
  let [base, went, sent]: [[number, number], [number, number], number | null] = [[NaN, NaN], [0, 0], null];
  const sum = (text: string) => { let x = 0; for (const letter of text) x ^= letter.charCodeAt(0); return `$${text}*${x.toString(16).toUpperCase().padStart(2, "0")}\r\n`; };
  const angle = (value: number, wide: number, [plus, minus]: string) => { const a = Math.abs(value); const min = (a - Math.floor(a)) * 60; return `${String(Math.floor(a)).padStart(wide, "0")}${min.toFixed(5).padStart(8, "0")},${value < 0 ? minus : plus}`; };
  const send = (t: number) => {
    const now = new Date(BEGAN + Math.floor(t) * 1000);
    const two = (n: number) => String(n).padStart(2, "0");
    const clock = `${two(now.getUTCHours())}${two(now.getUTCMinutes())}${two(now.getUTCSeconds())}.00`;
    // It gets on by what it goes: a degree to the north is 111.32 km, and one to the east the less the further it is from the equator.
    const spot: [number, number] = [get("north"), get("east")];
    if (spot[0] !== base[0] || spot[1] !== base[1]) [base, went] = [spot, [0, 0]];
    else if (sent !== null) {
      const [way, turn] = [(get("speed") / 3600) * (t - sent), (get("course") * Math.PI) / 180];
      went = [went[0] + (way * Math.cos(turn)) / 111.32, went[1] + (way * Math.sin(turn)) / (111.32 * Math.max(0.01, Math.cos((base[0] * Math.PI) / 180)))];
    }
    sent = t;
    const place = `${angle(Math.max(-90, Math.min(90, base[0] + went[0])), 2, "NS")},${angle(((((base[1] + went[1] + 180) % 360) + 360) % 360) - 180, 3, "EW")}`;
    const text = sees()
      ? sum(`GPRMC,${clock},A,${place},${(get("speed") / 1.852).toFixed(3)},${get("course").toFixed(2)},${two(now.getUTCDate())}${two(now.getUTCMonth() + 1)}${two(now.getUTCFullYear() % 100)},,,A`) + sum(`GPGGA,${clock},${place},1,08,1.01,35.0,M,47.0,M,,`)
      : sum(`GPRMC,${clock},V,,,,,,,${two(now.getUTCDate())}${two(now.getUTCMonth() + 1)}${two(now.getUTCFullYear() % 100)},,,N`) + sum("GPGGA,,,,,,0,00,99.99,,,,,,");
    line.send(t, new TextEncoder().encode(text), 9600);
  };
  return {
    drives: (_, t) => { if (t >= next) { send(next); next += 1; } return line.at(t); },
    next: (t) => { if (t >= next) { send(next); next += 1; } return Math.min(line.next(t), next); },
    power: (on, t) => { line.clear(1); next = on ? t + 1 : Infinity; },
    amps: () => 0.045,
  };
}

/** Sees warm things move: HC-SR501. It stays on for a while after. */
export function motion(moving: () => boolean, get: Get<"hold">): Device {
  let until = -1;
  let on = false;
  const look = (t: number) => { if (moving()) { until = t + get("hold"); } on = t < until; return on; };
  return { drives: (_, t) => (look(t) ? 1 : 0), next: (t) => (look(t) ? (moving() ? t + 0.05 : until + 1e-6) : t + 0.05), amps: () => 6e-5, read: () => ({ high: on ? 1 : 0 }), power: () => { until = -1; } };
}

/** Weighs with a bar that bends, and a chip that measures how much: HX711. */
export function scale(get: Get<"kg">, most: () => number): Device {
  const line = new Line(1);
  let [ready, value, count, rose, asleep] = [0.4, 0, 0, -1, false];
  /** Nobody's scale starts at nothing, and the last digits are never quite still. */
  const raw = (t: number) => Math.round(84213 + (get("kg") / most()) * 0.001 * 256 * 8388608 + 60 * Math.sin(t * 977.3) + 45 * Math.sin(t * 311.7));
  const out = (t: number) => {
    // Nobody took the last number: it is replaced by the next one, and for a moment the line goes high.
    while (!count && t >= ready + 0.1) { ready += 0.1; line.set(ready, 1); line.set(ready + 5e-5, 0); value = raw(ready) & 0xffffff; }
    if (t >= ready && !count && line.at(t) !== 0) { value = Math.max(-8388608, Math.min(8388607, raw(ready))) & 0xffffff; line.set(Math.max(ready, line.last), 0); }
  };
  return {
    edge: (_, high, t) => {
      out(t);
      if (high) {
        rose = t;
        if (t < ready) return;
        count += 1;
        line.set(t, count <= 24 ? (((value >> (24 - count)) & 1) as 0 | 1) : 1);
        if (count === 25) ready = t + 0.1;
        return;
      }
      if (rose >= 0 && t - rose > 6e-5) { asleep = true; ready = t + 0.4; line.set(t, 1); count = 0; } else asleep = false;
      if (count >= 25) count = 0;
    },
    drives: (_, t) => { out(t); return line.at(t); },
    next: (t) => Math.min(line.next(t), t < ready ? ready : count ? Infinity : ready + 0.1),
    power: (_, t) => { line.clear(1); ready = t + 0.4; count = 0; rose = -1; },
    amps: () => (asleep ? 1e-6 : 0.0015),
  };
}

/** Turns three wires into eight outputs: 74HC595. */
export function shifter(): Device {
  let [data, clock, latch, off, clear] = [false, false, false, false, false];
  let bits = 0;
  let out = 0;
  /** How many bits went in, and how often what went in was shown. */
  let [moved, shown] = [0, 0];
  return {
    edge: (pin, high) => {
      if (pin === "ser") data = high;
      else if (pin === "srclk") { if (high && !clock) { moved += 1; if (!clear) bits = ((bits << 1) | (data ? 1 : 0)) & 255; } clock = high; } else if (pin === "rclk") { if (high && !latch) { shown += 1; out = bits; } latch = high; } else if (pin === "oe") off = high;
      else if (pin === "mr") { clear = !high; if (clear) bits = 0; }
    },
    spi: { sck: "srclk", mosi: "ser", talk: { byte: (value) => { moved += 8; if (!clear) bits = value; return null; } } },
    drives: (pin) => (pin === "qh" ? ((bits >> 7) as 0 | 1) : off ? null : (((out >> Number(pin.slice(1))) & 1) as 0 | 1)),
    power: () => { bits = 0; out = 0; },
    amps: () => 1e-5,
    // No program shows more often than it puts bits in, and with the two wires changed round it is eight times as often.
    read: () => ({ out, latched: shown >= 8 && moved > 0 && shown > 3 * moved ? 1 : 0 }),
  };
}

/** A knob that clicks round without end, and can be pressed: KY-040. Its place is a setting. */
export function turner(place: () => number, pressed: () => boolean): Device {
  const lines = { clk: new Line(null), dt: new Line(null) };
  let was = Number.NaN;
  const look = (t: number) => {
    const now = Math.round(place());
    if (Number.isNaN(was)) was = now;
    // One click after the other, about 60 a second, the one contact always a little before the other.
    let at = Math.max(t, lines.clk.last, lines.dt.last) + 1e-3;
    for (; was !== now; was += Math.sign(now - was)) {
      const [a, b] = now > was ? [lines.clk, lines.dt] : [lines.dt, lines.clk];
      a.set(at, 0); b.set(at + 4e-3, 0); a.set(at + 8e-3, null); b.set(at + 12e-3, null);
      at += 16e-3;
    }
  };
  return { drives: (pin, t) => { look(t); return pin === "sw" ? (pressed() ? 0 : null) : lines[pin as "clk" | "dt"].at(t); }, next: (t) => { look(t); return Math.min(lines.clk.next(t), lines.dt.next(t), t + 0.02); }, power: () => { was = Number.NaN; }, amps: () => 1e-6 };
}
