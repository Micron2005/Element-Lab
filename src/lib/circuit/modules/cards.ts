import type { Device, Shown, SpiTalk } from "./device";

const crcA = (bytes: ArrayLike<number>) => { let crc = 0x6363; for (let k = 0; k < bytes.length; k += 1) { let b = (bytes[k] ^ crc) & 255; b = (b ^ (b << 4)) & 255; crc = ((crc >> 8) ^ (b << 8) ^ (b << 3) ^ (b >> 4)) & 0xffff; } return [crc & 255, crc >> 8]; };

/** Cards and tags that can be held to the reader, by the number each was made with. */
export const CARDS: Record<string, number[]> = { card: [0xde, 0xad, 0xbe, 0xef], tag: [0x73, 0x2a, 0x91, 0x0c] };
/** Reads the cards that open doors: MFRC522 with MIFARE Classic cards. Places and orders by its data sheet. */
export function rc522(held: () => string): Device {
  const own = new Uint8Array(64);
  let fifo: number[] = [];
  let [chosen, place, first] = [false, 0, true];
  let timeout = Infinity;
  let state: "off" | "idle" | "ready" | "chosen" | "halted" = "off";
  let open = -1;
  let shown = "none";
  let [writes, block] = [false, 0];
  const memory = new Map<string, Uint8Array>();
  const cardMemory = (name: string) => {
    let data = memory.get(name);
    if (!data) {
      data = new Uint8Array(1024);
      const id = CARDS[name];
      data.set([...id, id.reduce((a, b) => a ^ b), 0x08, 0x04, 0]);
      for (let k = 3; k < 64; k += 4) data.set([255, 255, 255, 255, 255, 255, 0xff, 0x07, 0x80, 0x69, 255, 255, 255, 255, 255, 255], k * 16);
      memory.set(name, data);
    }
    return data;
  };
  const reset = () => { own.fill(0); own[0x01] = 0x20; own[0x04] = 0x14; own[0x14] = 0x80; own[0x37] = 0x92; own[0x26] = 0x48; own[0x21] = own[0x22] = 0xff; fifo = []; timeout = Infinity; state = "off"; open = -1; };
  reset();
  /** The card itself: what it says back, in bytes, and how many bits of the last one count. Null: nothing. */
  const card = (sent: number[], bits: number): { bytes: number[]; last?: number } | null => {
    const now = held();
    if (now !== shown) { shown = now; state = "idle"; open = -1; writes = false; }
    // Without its field a card has no power, and forgets everything.
    if (now === "none" || !(own[0x14] & 3)) { state = "idle"; open = -1; return null; }
    const id = CARDS[now];
    const data = cardMemory(now);
    const plain = (bytes: number[]) => ({ bytes: [...bytes, ...crcA(bytes)] });
    if (bits === 7) { if (sent[0] === 0x52 || (sent[0] === 0x26 && state !== "halted")) { state = "ready"; open = -1; return { bytes: [0x04, 0x00] }; } return null; }
    const good = sent.length > 2 && crcA(sent.slice(0, -2)).every((b, k) => b === sent[sent.length - 2 + k]);
    if (writes) { writes = false; if (!good || sent.length !== 18 || block === 0) return { bytes: [0x01], last: 4 }; data.set(sent.slice(0, 16), block * 16); return { bytes: [0x0a], last: 4 }; }
    if (sent[0] === 0x93 && state === "ready") {
      const all = [...id, id.reduce((a, b) => a ^ b)];
      if (sent[1] === 0x20) return { bytes: all };
      if (sent[1] === 0x70 && good && all.every((b, k) => b === sent[2 + k])) { state = "chosen"; return plain([0x08]); }
      return null;
    }
    if (!good || state !== "chosen") return null;
    if (sent[0] === 0x50) { state = "halted"; return null; }
    if ((sent[0] === 0x30 || sent[0] === 0xa0) && open === sent[1] >> 2) {
      if (sent[0] === 0x30) return plain([...data.subarray(sent[1] * 16, sent[1] * 16 + 16)].map((b, k) => ((sent[1] & 3) === 3 && k < 6 ? 0 : b)));
      writes = true; block = sent[1];
      return { bytes: [0x0a], last: 4 };
    }
    return { bytes: [0x04], last: 4 };
  };
  const wait = () => { const steps = (((own[0x2a] & 15) << 8) | own[0x2b]) * 2 + 1; return (steps * (((own[0x2c] << 8) | own[0x2d]) + 1)) / 13.56e6; };
  const send = (t: number) => {
    const sent = fifo;
    fifo = [];
    own[0x04] |= 0x40;
    const back = card(sent, own[0x0d] & 7);
    own[0x0d] &= 0x7f;
    if (!back) { timeout = t + wait(); return; }
    fifo = [...back.bytes];
    own[0x0c] = (own[0x0c] & ~7) | (back.last ?? 0);
    own[0x04] |= 0x30;
    own[0x06] = 0;
  };
  const order = (what: number, t: number) => {
    own[1] = (own[1] & 0x20) | what;
    if (what === 0x0f) reset();
    else if (what === 0) timeout = Infinity;
    else if (what === 3) { const [a, b] = crcA(fifo); own[0x22] = a; own[0x21] = b; own[0x05] |= 4; } else if (what === 0x0e) {
      const now = held();
      const [kind, to, ...rest] = fifo;
      fifo = [];
      const keys = now === "none" || now !== shown ? null : cardMemory(now).subarray((to | 3) * 16 + (kind === 0x61 ? 10 : 0), (to | 3) * 16 + (kind === 0x61 ? 16 : 6));
      if (keys && state === "chosen" && keys.every((b, k) => b === rest[k])) { open = to >> 2; own[0x08] |= 8; own[0x04] |= 0x10; } else { open = -1; state = "idle"; timeout = t + wait(); }
    }
  };
  const talk: SpiTalk = { byte: (value, t) => {
    if (!chosen) return null;
    if (t >= timeout) { own[0x04] |= 1; timeout = Infinity; }
    const read = () => {
      if (place === 9) return fifo.shift() ?? 0;
      if (place === 10) return Math.min(64, fifo.length);
      return own[place];
    };
    if (first) { first = false; place = (value >> 1) & 63; reading = (value & 128) > 0; return 0; }
    if (reading) { const now = read(); place = (value >> 1) & 63; return now; }
    if (place === 9) { if (fifo.length < 64) fifo.push(value); } else if (place === 1) order(value & 15, t);
    else if (place === 4 || place === 5) { if (value & 128) own[place] |= value & 127; else own[place] &= ~value; } else if (place === 10) { if (value & 128) fifo = []; } else if (place === 13) { own[13] = value; if (value & 128 && (own[1] & 15) === 12) send(t); } else if (place !== 0x37) own[place] = value;
    return 0;
  } };
  let reading = false;
  return {
    spi: { sck: "sck", mosi: "mosi", miso: "miso", talk },
    edge: (pin, high) => { if (pin === "sda") { chosen = !high; first = true; } else if (pin === "rst" && !high) reset(); },
    power: () => { reset(); chosen = false; },
    amps: () => (own[0x14] & 3 ? 0.026 : 0.007),
    read: () => ({ field: own[0x14] & 3 ? 1 : 0 }),
  };
}

const SECTOR = 512;
/** A memory card of 32 MB, set up the way a computer does it (FAT16), with whatever files the program makes on it. */
export function sd(holds: () => boolean): Device {
  const disk = new Map<number, Uint8Array>();
  const sector = (n: number) => { let s = disk.get(n); if (!s) disk.set(n, (s = new Uint8Array(SECTOR))); return s; };
  const [PART, FATS, ROOT, EACH, TOTAL] = [64, 64, 32, 4, 65408];
  const put = (to: Uint8Array, at: number, value: number, bytes: number) => { for (let k = 0; k < bytes; k += 1) to[at + k] = Math.floor(value / 256 ** k) & 255; };
  const words = (to: Uint8Array, at: number, text: string) => to.set(new TextEncoder().encode(text), at);
  const table = sector(0);
  table.set([0, 1, 1, 0, 6, 1, 1, 0], 446); put(table, 454, PART, 4); put(table, 458, TOTAL, 4); table.set([0x55, 0xaa], 510);
  const boot = sector(PART);
  boot.set([0xeb, 0x3c, 0x90]); words(boot, 3, "MSDOS5.0"); put(boot, 11, SECTOR, 2); boot[13] = EACH; put(boot, 14, 1, 2); boot[16] = 2; put(boot, 17, ROOT * 16, 2); put(boot, 19, TOTAL, 2); boot[21] = 0xf8; put(boot, 22, FATS, 2); put(boot, 24, 63, 2); put(boot, 26, 255, 2); put(boot, 28, PART, 4); boot[36] = 0x80; boot[38] = 0x29; put(boot, 39, 0x5c1e17ab, 4); words(boot, 43, "SCIENCE LAB"); words(boot, 54, "FAT16   "); boot.set([0x55, 0xaa], 510);
  for (const at of [PART + 1, PART + 1 + FATS]) put(sector(at), 0, 0xfffffff8, 4);
  const root = PART + 1 + 2 * FATS;
  const files = (): Extract<Shown, { is: "files" }>["list"] => {
    const list: { name: string; size: number; text: string }[] = [];
    let long = "";
    for (let s = 0; s < ROOT; s += 1) for (let k = 0; k < SECTOR; k += 32) {
      const entry = sector(root + s).subarray(k, k + 32);
      if (!entry[0]) return list;
      if (entry[0] === 0xe5) { long = ""; continue; }
      if (entry[11] === 15) { let part = ""; for (const at of [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30]) { const c = entry[at] | (entry[at + 1] << 8); if (!c || c === 0xffff) break; part += String.fromCharCode(c); } long = part + long; continue; }
      const whole = long;
      long = "";
      if (entry[11] & 0x18) continue;
      const name = (from: number, to: number) => { const word = String.fromCharCode(...entry.subarray(from, to)).trimEnd(); return entry[12] & (from ? 16 : 8) ? word.toLowerCase() : word; };
      const size = entry[28] | (entry[29] << 8) | (entry[30] << 16) | (entry[31] << 24);
      let cluster = entry[26] | (entry[27] << 8);
      const bytes: number[] = [];
      while (cluster >= 2 && cluster < 0xfff0 && bytes.length < Math.min(size, 4000)) { for (let n = 0; n < EACH; n += 1) bytes.push(...sector(root + ROOT + (cluster - 2) * EACH + n)); const fat = sector(PART + 1 + (cluster >> 8)); cluster = fat[(cluster & 255) * 2] | (fat[(cluster & 255) * 2 + 1] << 8); }
      list.push({ name: whole || name(0, 8) + (name(8, 11) ? `.${name(8, 11)}` : ""), size, text: new TextDecoder().decode(Uint8Array.from(bytes.slice(0, Math.min(size, 4000)))) });
    }
    return list;
  };
  let [chosen, ready, app] = [false, false, false];
  let order: number[] = [];
  let out: number[] = [];
  let store: { at: number; got: number[]; on: boolean; many: boolean } | null = null;
  let many = -1;
  let shown: Extract<Shown, { is: "files" }> | undefined;
  const pictured = () => (shown ??= { is: "files", list: files() });
  const block = (at: number) => [0xff, 0xfe, ...sector(at), 0, 0];
  const run = ([what, a, b, c, d]: number[]) => {
    const [id, to] = [what & 63, ((a << 24) | (b << 16) | (c << 8) | d) >>> 0];
    const idle = ready ? 0 : 1;
    const special = app;
    app = false;
    many = -1;
    const say = (...bytes: number[]) => { out = [0xff, ...bytes]; };
    if (id === 0) { ready = false; say(1); } else if (id === 8) say(idle, 0, 0, 1, d);
    else if (id === 55) { app = true; say(idle); } else if (id === 41 && special) { ready = true; say(0); } else if (id === 1) { ready = true; say(0); } else if (id === 58) say(idle, 0xc0, 0xff, 0x80, 0);
    else if (id === 9 || id === 10) { const info = new Uint8Array(16); if (id === 9) info.set([0x40, 0x0e, 0, 0x32, 0x5b, 0x59, 0, 0, 0, 63, 0x7f, 0x80, 0x0a, 0x40, 0, 1]); else words(info, 3, "SLAB1"); say(0, 0xff, 0xfe, ...info, 0, 0); } else if (id === 17) say(...(to < PART + TOTAL ? [0, ...block(to)] : [0x20]));
    else if (id === 18) { say(0, ...block(to)); many = to + 1; } else if (id === 24 || id === 25) { store = { at: to, got: [], on: false, many: id === 25 }; say(0); } else if (id === 12) say(0xff, 0); else if (id === 13) say(0, 0); else if ([16, 23, 32, 33, 38, 59].includes(id)) say(0); else say(4 | idle);
  };
  const talk: SpiTalk = { byte: (value) => {
    if (!chosen || !holds()) return null;
    if (!out.length && many >= 0) out = block(many++);
    const back = out.shift() ?? 0xff;
    if (store && !order.length && (store.on || value === 0xfe || value === 0xfc || value === 0xfd)) {
      if (!store.on) { if (value === 0xfd) { store = null; out = [0xff, 0]; } else store.on = true; return back; }
      store.got.push(value);
      if (store.got.length === SECTOR + 2) { sector(store.at).set(store.got.slice(0, SECTOR)); shown = undefined; out = [5, 0, 0]; store = store.many ? { ...store, at: store.at + 1, got: [], on: false } : null; }
      return back;
    }
    if (order.length || (value & 0xc0) === 0x40) { order.push(value); if (order.length === 6) { const now = order; order = []; run(now); } }
    return back;
  } };
  return {
    spi: { sck: "sck", mosi: "mosi", miso: "miso", talk },
    edge: (pin, high) => { if (pin === "cs") { chosen = !high; if (high) { order = []; out = []; many = -1; } } },
    power: () => { ready = false; chosen = false; order = []; out = []; store = null; many = -1; app = false; },
    amps: () => (ready ? 0.02 : 0.001),
    read: () => ({ card: holds() ? 1 : 0, text: (holds() && pictured()?.list.length) || 0 }),
    show: pictured,
  };
}
