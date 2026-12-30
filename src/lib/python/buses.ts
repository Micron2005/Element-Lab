import type { Links } from "../circuit/modules/links";
import { SerialEar } from "../circuit/modules/device";
import { HIGH, LOW, PULLS, READS, type Use } from "../code/use";
import type { Chip } from "../code/boards";
import { fn, read } from "./builtins";
import { Bytes, Cls, List, Mod, Thing, Tuple, type Value } from "./values";
import type { Vm } from "./vm";

/** The buses that modules speak, on a Pico and an ESP32: what the drivers written in Python stand on. Names, defaults and mistakes follow MicroPython's own source. */
export interface Pins {
  vm: Vm;
  use: Use;
  chip: Chip;
  pico: boolean;
  links: () => Links;
  supply: () => number;
  /** Which place a value from the program stands for. */
  place: (v: Value) => number;
  joined: (n: number) => boolean;
  /** Takes PWM and whatever else off the pin, and gives it this state. */
  set: (n: number, state: number) => void;
  /** Changes a pin at a moment that may lie a little ahead. Only modules that hang straight on it are told. */
  flick: (n: number, state: number, at: number) => void;
  state: (n: number) => number;
  isHigh: (n: number) => boolean;
  exact: (n: number) => number;
  /** Something that happens later, whatever the program does. */
  later: (key: unknown, at: number, go: (at: number) => void) => void;
}

const none = (v: Value) => v === undefined || v === null;
interface TwoWire { sda: number; scl: number; hz: number; soft: boolean; patience: number }
interface FourWire { sck: number; mosi: number; miso: number; hz: number; off: boolean; lsb: boolean }
interface Uart { id: number; tx: number; rx: number; baud: number; got: number[]; room: number; wait: number; between: number; ear: SerialEar | null; free: number }

export function buses(mod: Mod, p: Pins) {
  const { vm, use, chip, pico } = p;
  const line = () => use.line || -1;
  const buffer = (v: Value): number[] => { const raw = vm.raw(v); if (raw instanceof Bytes) return raw.d; if (typeof raw === "string") return [...new TextEncoder().encode(raw)]; throw vm.error("TypeError", "object with buffer protocol required"); };
  const room = (v: Value): number[] => { const raw = vm.raw(v); if (raw instanceof Bytes && raw.mut) return raw.d; throw vm.error("TypeError", "object with buffer protocol required"); };
  const kindOf = (name: string) => { const cls = new Cls(name, [vm.kinds.object]); mod.d.set(name, cls); return cls; };
  const pinAt = (gpio: number) => chip.gpio.indexOf(gpio);
  const self = <T>(v: Value) => (vm.raw(v) as Thing<T>).data;
  const oserror = (code: number) => vm.error("OSError", code);
  /** Which of a Pico's two blocks a pin belongs to, and what it is there. */
  const role = (gpio: number, every: number) => ({ block: (gpio >> (every === 4 ? 1 : 3)) & 1, what: gpio & (every === 4 ? 1 : 3) });

  // ---- Two wires: I2C ----
  const rests = (n: number) => { if (!p.joined(n)) return p.state(n) === PULLS; const links = p.links(); return links.direct(n) ? links.level(n, p.state(n), vm.time) ?? false : p.exact(n) > 0.52 * p.supply(); };
  const talk = (bus: TwoWire, address: number, reading: boolean, count: number, body: (at: () => number, wire: ReturnType<Links["i2c"]>) => boolean, asking = true): boolean => {
    if (!rests(bus.sda) || !rests(bus.scl)) { use.busLow ||= line(); vm.time += bus.patience; throw oserror(bus.soft && !pico ? 110 : pico && !bus.soft ? 5 : 110); }
    const bit = 1 / bus.hz;
    const wire = p.links().i2c(bus.sda, bus.scl);
    let at = vm.time + 10 * bit;
    const answered = wire.start(address, reading, at);
    const known = use.asked.get(address);
    if (known) known.answered ||= answered; else if (asking) use.asked.set(address, { line: line(), answered, crossed: wire.crossed.length > 0 });
    const good = answered && body(() => (at += 9 * bit), wire);
    if (!answered) at += count ? bit : 0;
    vm.time = at + bit;
    return good;
  };
  const send = (bus: TwoWire, address: number, bytes: number[], stop = true): number => {
    let acks = 0;
    if (!talk(bus, address, false, bytes.length, (at, wire) => { for (const byte of bytes) { if (!wire.write(byte, at())) break; acks += 1; } if (stop) wire.stop(vm.time); return true; })) throw oserror(pico && !bus.soft ? 5 : 19);
    return acks;
  };
  const fetch = (bus: TwoWire, address: number, into: number[], stop = true) => {
    if (!talk(bus, address, true, into.length, (at, wire) => { for (let k = 0; k < into.length; k += 1) into[k] = wire.read(at()); if (stop) wire.stop(vm.time); return true; })) throw oserror(pico && !bus.soft ? 5 : 19);
  };
  const place = (memory: Value, size: Value): number[] => { const bits = none(size) ? 8 : vm.int(size); if (bits & 7 || bits > 32) throw vm.error("ValueError", "invalid addrsize"); const at = vm.int(memory); return Array.from({ length: bits / 8 }, (_, k) => Math.floor(at / 2 ** (bits - 8 - 8 * k)) & 255); };
  for (const soft of [false, true]) {
    const cls = kindOf(soft ? "SoftI2C" : "I2C");
    const begin = (bus: TwoWire, sda: Value, scl: Value, freq: Value) => {
      if (!none(scl)) bus.scl = p.place(scl);
      if (!none(sda)) bus.sda = p.place(sda);
      if (!none(freq)) bus.hz = Math.max(1000, Math.min(pico ? 1e6 : soft ? 5e5 : 1e6, vm.int(freq)));
      for (const n of [bus.sda, bus.scl]) {
        // The chip's own block switches the weak resistors inside the pins on. The one made of code does so only on an ESP32.
        p.set(n, soft && pico ? (p.state(n) === PULLS ? PULLS : READS) : PULLS);
        use.pins[n].readLine ||= line();
      }
    };
    cls.make = (_, args, kw) => {
      const given = read(vm, args, kw, soft ? ["scl", "sda"] : ["id", "scl", "sda"], soft ? ["freq", "timeout"] : ["freq", "timeout"]);
      const bus: TwoWire = { sda: -1, scl: -1, hz: 400000, soft, patience: none(given.timeout) ? 0.05 : vm.int(given.timeout) / 1e6 };
      if (!soft) {
        const id = none(given.id) && pico ? (none(given.sda) ? 0 : role(chip.gpio[p.place(given.sda)], 4).block) : vm.int(given.id);
        if (id !== 0 && id !== 1) throw vm.error("ValueError", `I2C(${id}) doesn't exist`);
        [bus.sda, bus.scl] = (pico ? [[4, 5], [6, 7]] : [[19, 18], [26, 25]])[id].map(pinAt);
        if (pico) for (const [name, v, want] of [["SCL", given.scl, 1], ["SDA", given.sda, 0]] as const) {
          if (none(v)) continue;
          const { block, what } = role(chip.gpio[p.place(v)], 4);
          if (block !== id || what !== want) throw vm.error("ValueError", `bad ${name} pin`);
        }
      } else if (none(given.scl) || none(given.sda)) throw vm.error("TypeError", "function missing required positional argument #1");
      for (const v of [given.sda, given.scl]) if (!none(v) && chip.listens.has(p.place(v))) throw vm.error("ValueError", "invalid pin");
      begin(bus, given.sda, given.scl, given.freq);
      return new Thing(cls, bus);
    };
    const on = (name: string, least: number, most: number, f: (bus: TwoWire, args: Value[], kw: Map<string, Value>) => Value, cost = 12) => cls.d.set(name, fn(name, least + 1, most + 1, (_, [me, ...args], kw) => f(self<TwoWire>(me), args, kw), cost));
    const yes = (v: Value) => v === undefined || vm.truth(v);
    on("init", 0, 2, (bus, args, kw) => { const given = read(vm, args, kw, ["scl", "sda"], ["freq", "timeout"]); begin(bus, given.sda, given.scl, given.freq); return null; });
    on("scan", 0, 0, (bus) => { const found: number[] = []; for (let address = 8; address < 0x78; address += 1) if (talk(bus, address, false, 0, (_, wire) => { wire.stop(vm.time); return true; }, false)) found.push(address); return new List(found); });
    on("readfrom", 2, 3, (bus, [address, n, stop]) => { const into = Array<number>(vm.int(n)).fill(0); fetch(bus, vm.int(address), into, yes(stop)); return new Bytes(into); });
    on("readfrom_into", 2, 3, (bus, [address, into, stop]) => { fetch(bus, vm.int(address), room(into), yes(stop)); return null; });
    on("writeto", 2, 3, (bus, [address, bytes, stop]) => send(bus, vm.int(address), buffer(bytes), yes(stop)));
    on("writevto", 2, 3, (bus, [address, list, stop]) => send(bus, vm.int(address), vm.list(list).flatMap(buffer), yes(stop)));
    const memory = (bus: TwoWire, address: Value, at: Value, size: Value, into: number[]) => { send(bus, vm.int(address), place(at, size), false); fetch(bus, vm.int(address), into); };
    on("readfrom_mem", 3, 4, (bus, [address, at, n, size], kw) => { const into = Array<number>(vm.int(n ?? kw.get("nbytes"))).fill(0); memory(bus, address, at, size ?? kw.get("addrsize"), into); return new Bytes(into); });
    on("readfrom_mem_into", 3, 4, (bus, [address, at, into, size], kw) => { memory(bus, address, at, size ?? kw.get("addrsize"), room(into)); return null; });
    on("writeto_mem", 3, 4, (bus, [address, at, bytes, size], kw) => { send(bus, vm.int(address), [...place(at, size ?? kw.get("addrsize")), ...buffer(bytes)]); return null; });
    on("deinit", 0, 0, () => null);
    cls.d.set("__repr__", fn("__repr__", 1, 1, (_, [me]) => { const bus = self<TwoWire>(me); return `${soft ? "SoftI2C(" : `I2C(${pico ? role(chip.gpio[bus.sda], 4).block : 0}, `}${soft || !pico ? "" : `freq=${bus.hz}, `}scl=${chip.gpio[bus.scl]}, sda=${chip.gpio[bus.sda]}${soft || !pico ? `, freq=${bus.hz}` : ""})`; }));
  }

  // ---- Four wires: SPI ----
  for (const soft of [false, true]) {
    const cls = kindOf(soft ? "SoftSPI" : "SPI");
    const begin = (bus: FourWire, given: Record<string, Value | undefined>) => {
      for (const name of ["sck", "mosi", "miso"] as const) if (!none(given[name]) && vm.raw(given[name]) !== -1) bus[name] = p.place(given[name]);
      // A Pico can only divide its clock by whole even numbers. Bits made one by one in code come far slower.
      if (!none(given.baudrate)) { const want = Math.max(1, vm.int(given.baudrate)); const half = (pico ? 125e6 : 80e6) / 2; bus.hz = soft ? Math.min(want, 5e5) : half / Math.max(1, Math.ceil(half / want)); }
      if (!none(given.bits) && vm.int(given.bits) !== 8) throw vm.error("NotImplementedError", "");
      if (!none(given.firstbit)) bus.lsb = vm.int(given.firstbit) === 1;
      if (bus.lsb && pico && !soft) throw vm.error("NotImplementedError", "LSB");
      if (bus.sck >= 0) p.set(bus.sck, !none(given.polarity) && vm.int(given.polarity) ? HIGH : LOW);
      if (bus.mosi >= 0) p.set(bus.mosi, LOW);
      if (bus.miso >= 0) p.set(bus.miso, READS);
    };
    cls.make = (_, args, kw) => {
      const given = read(vm, args, kw, soft ? ["baudrate", "polarity", "phase"] : ["id", "baudrate", "polarity", "phase"], ["bits", "firstbit", "sck", "mosi", "miso"].concat(soft ? [] : []));
      const bus: FourWire = { sck: -1, mosi: -1, miso: -1, hz: soft ? 5e5 : 1e6, off: false, lsb: false };
      if (!soft) {
        const id = vm.int(given.id);
        if (pico ? id !== 0 && id !== 1 : id !== 1 && id !== 2) throw vm.error("ValueError", `SPI(${id}) doesn't exist`);
        [bus.sck, bus.mosi, bus.miso] = (pico ? [[18, 19, 16], [10, 11, 8]][id] : [[14, 13, 12], [18, 23, 19]][id - 1]).map(pinAt);
        if (pico) {
          for (const [name, want] of [["sck", 2], ["mosi", 3], ["miso", 0]] as const) {
            if (none(given[name])) continue;
            const { block, what } = role(chip.gpio[p.place(given[name])], 8);
            if (block !== id || what !== want) throw vm.error("ValueError", `bad ${name.toUpperCase()} pin`);
          }
          if (given.miso === null) bus.miso = -1;
        }
      } else if (none(given.sck) || none(given.mosi) || none(given.miso)) throw vm.error("ValueError", "must specify all of sck/mosi/miso");
      begin(bus, given);
      return new Thing(cls, bus);
    };
    const move = (bus: FourWire, out: (k: number) => number, count: number, into?: number[]) => {
      if (bus.off) throw oserror(5);
      const wire = p.links().spi(bus.sck, bus.mosi, bus.miso);
      if (!wire.size) use.spiAlone ||= line();
      const turn = (byte: number) => { if (!bus.lsb) return byte; let back = 0; for (let k = 0; k < 8; k += 1) back |= ((byte >> k) & 1) << (7 - k); return back; };
      if (into && bus.miso >= 0) use.pins[bus.miso].readLine ||= line();
      let at = vm.time;
      for (let k = 0; k < count; k += 1) { at += 8 / bus.hz; const back = turn(wire.byte(turn(out(k) & 255), at, bus.hz)); if (into) into[k] = back; }
      if (wire.tooFast) use.spiFast ??= { ...wire.tooFast, line: line() };
      vm.time = at;
    };
    const on = (name: string, least: number, most: number, f: (bus: FourWire, args: Value[], kw: Map<string, Value>) => Value) => cls.d.set(name, fn(name, least + 1, most + 1, (_, [me, ...args], kw) => f(self<FourWire>(me), args, kw), 5));
    on("init", 0, 3, (bus, args, kw) => { bus.off = false; begin(bus, read(vm, args, kw, soft || pico ? ["baudrate", "polarity", "phase"] : ["baudrate", "polarity", "phase"], ["bits", "firstbit", "sck", "mosi", "miso"])); return null; });
    on("deinit", 0, 0, (bus) => { bus.off = true; return null; });
    on("write", 1, 1, (bus, [bytes]) => { const out = buffer(bytes); move(bus, (k) => out[k], out.length); return null; });
    on("read", 1, 2, (bus, [n, fill]) => { const into = Array<number>(vm.int(n)).fill(0); move(bus, () => (none(fill) ? 0 : vm.int(fill)), into.length, into); return new Bytes(into); });
    on("readinto", 1, 2, (bus, [v, fill]) => { const into = room(v); move(bus, () => (none(fill) ? 0 : vm.int(fill)), into.length, into); return null; });
    on("write_readinto", 2, 2, (bus, [bytes, v]) => { const out = buffer(bytes).slice(); const into = room(v); if (out.length !== into.length) throw vm.error("ValueError", "buffers must be the same length"); move(bus, (k) => out[k], out.length, into); return null; });
    cls.d.set("MSB", 0);
    cls.d.set("LSB", 1);
    cls.d.set("__repr__", fn("__repr__", 1, 1, (_, [me]) => { const bus = self<FourWire>(me); return `${soft ? "SoftSPI" : "SPI"}(baudrate=${Math.round(bus.hz)}, polarity=0, phase=0, bits=8, sck=${chip.gpio[bus.sck]}, mosi=${chip.gpio[bus.mosi]}, miso=${chip.gpio[bus.miso] ?? "None"})`; }));
  }

  // ---- One wire each way: UART ----
  const ports = new Map<number, Thing<Uart>>();
  const cls = kindOf("UART");
  const begin = (u: Uart, given: Record<string, Value | undefined>) => {
    if (!none(given.baudrate)) u.baud = Math.max(50, vm.int(given.baudrate));
    for (const name of ["tx", "rx"] as const) if (!none(given[name]) && vm.raw(given[name]) !== -1) u[name] = p.place(given[name]);
    if (!none(given.timeout)) u.wait = vm.int(given.timeout) / 1000;
    if (!none(given.timeout_char)) u.between = vm.int(given.timeout_char) / 1000;
    if (!none(given.rxbuf)) u.room = Math.max(32, vm.int(given.rxbuf));
    if (u.tx >= 0) p.set(u.tx, HIGH);
    if (u.rx >= 0) { p.set(u.rx, pico ? READS : PULLS); use.pins[u.rx].readLine ||= line(); }
    u.ear = new SerialEar(() => u.baud, (byte) => { if (u.got.length < u.room) u.got.push(byte); });
    if (u.rx >= 0 && p.joined(u.rx)) listen(u, vm.time);
  };
  /** Goes from one change on the wire to the next, whatever the program is doing. */
  const listen = (u: Uart, at: number) => {
    const links = p.links();
    const direct = links.direct(u.rx);
    const high = direct ? links.level(u.rx, p.state(u.rx), at) ?? true : p.exact(u.rx) > 0.5 * p.supply();
    u.ear!.edge(high, at);
    const next = Math.min(direct ? links.next(u.rx, at) : at + 0.2 / u.baud, u.ear!.due);
    p.later(u, Math.max(at + 1e-7, Number.isFinite(next) ? next : at + 0.01), (now) => { if (ports.get(u.id)?.data === u) listen(u, now); });
  };
  cls.make = (_, args, kw) => {
    const given = read(vm, args, kw, ["id", "baudrate"], ["bits", "parity", "stop", "tx", "rx", "rts", "cts", "txbuf", "rxbuf", "timeout", "timeout_char", "invert", "flow"]);
    const id = vm.int(given.id);
    if (id < 0 || id > (pico ? 1 : 2)) throw vm.error("ValueError", `UART(${id}) doesn't exist`);
    if (pico) for (const [name, want] of [["tx", 0], ["rx", 1]] as const) {
      if (none(given[name])) continue;
      const gpio = chip.gpio[p.place(given[name])];
      if ((gpio & 3) !== want || ((gpio + 4) >> 3) % 2 !== id) throw vm.error("ValueError", `bad ${name.toUpperCase()} pin`);
    }
    const [tx, rx] = (pico ? [[0, 1], [4, 5]] : [[1, 3], [10, 9], [17, 16]])[id].map(pinAt);
    const u: Uart = { id, tx, rx, baud: 115200, got: [], room: 256, wait: 0, between: 0, ear: null, free: 0 };
    const thing = new Thing(cls, u);
    ports.set(id, thing);
    begin(u, given);
    return thing;
  };
  const on = (name: string, least: number, most: number, f: (u: Uart, args: Value[], kw: Map<string, Value>) => Value) => cls.d.set(name, fn(name, least + 1, most + 1, (_, [me, ...args], kw) => f(self<Uart>(me), args, kw), 4));
  on("init", 0, 1, (u, args, kw) => { begin(u, read(vm, args, kw, ["baudrate"], ["bits", "parity", "stop", "tx", "rx", "txbuf", "rxbuf", "timeout", "timeout_char", "invert", "flow", "rts", "cts"])); return null; });
  on("deinit", 0, 0, (u) => { ports.delete(u.id); return null; });
  on("any", 0, 0, (u) => u.got.length);
  const take = (u: Uart, enough: () => boolean, cut: () => Value): Value => { if (enough() || !u.wait) return cut(); vm.wait = { until: vm.time + u.wait, ready: enough, result: cut }; return null; };
  on("read", 0, 1, (u, [n]) => { const most = none(n) || vm.int(n) < 0 ? Infinity : vm.int(n); return take(u, () => u.got.length >= most, () => (u.got.length ? new Bytes(u.got.splice(0, most)) : null)); });
  on("readinto", 1, 2, (u, [v, n]) => { const into = room(v); const most = none(n) ? into.length : Math.min(into.length, vm.int(n)); return take(u, () => u.got.length >= most, () => { const part = u.got.splice(0, most); part.forEach((byte, k) => { into[k] = byte; }); return part.length || null; }); });
  on("readline", 0, 0, (u) => take(u, () => u.got.includes(10), () => { const end = u.got.indexOf(10); return u.got.length ? new Bytes(u.got.splice(0, end < 0 ? Infinity : end + 1)) : null; }));
  on("write", 1, 1, (u, [v]) => {
    const bytes = buffer(v);
    const bit = 1 / u.baud;
    if (u.tx >= 0 && p.joined(u.tx)) {
      const edges: { at: number; high: boolean }[] = [];
      let at = Math.max(vm.time, u.free);
      for (const byte of bytes) { edges.push({ at, high: false }); for (let k = 0; k < 8; k += 1) edges.push({ at: at + (k + 1) * bit, high: Boolean((byte >> k) & 1) }); edges.push({ at: at + 9 * bit, high: true }); at += 10 * bit; }
      u.free = at;
      const go = (now: number) => { while (edges.length && edges[0].at <= now + 1e-9) { const edge = edges.shift()!; p.flick(u.tx, edge.high ? HIGH : LOW, edge.at); } if (edges.length) p.later(edges, edges[0].at, go); };
      if (edges.length) p.later(edges, edges[0].at, go);
    } else u.free = Math.max(vm.time, u.free) + bytes.length * 10 * bit;
    return bytes.length;
  });
  on("flush", 0, 0, (u) => { vm.wait = { until: Math.max(vm.time, u.free) }; return null; });
  on("txdone", 0, 0, (u) => vm.time >= u.free);
  on("sendbreak", 0, 0, () => null);
  cls.d.set("__repr__", fn("__repr__", 1, 1, (_, [me]) => { const u = self<Uart>(me); return `UART(${u.id}, baudrate=${u.baud}, bits=8, parity=None, stop=1, tx=${chip.gpio[u.tx]}, rx=${chip.gpio[u.rx]})`; }));

  // ---- Made for one kind of module ----
  mod.d.set("bitstream", fn("bitstream", 4, 4, (_, [which, , timing, bytes]) => {
    const n = p.place(which);
    const [zero, zeroLow, one, oneLow] = vm.list(timing).map((v) => vm.int(v) * 1e-9);
    let at = vm.time;
    use.pins[n].outputLine ||= line();
    use.pins[n].output = true;
    for (const byte of buffer(bytes)) for (let k = 7; k >= 0; k -= 1) {
      const long = (byte >> k) & 1;
      p.flick(n, HIGH, at);
      p.flick(n, LOW, (at += long ? one : zero));
      at += long ? oneLow : zeroLow;
    }
    vm.time = at;
    return null;
  }, 8));
  mod.d.set("dht_readinto", fn("dht_readinto", 2, 2, (_, [which, v]) => {
    const n = p.place(which);
    const into = room(v);
    if (into.length < 5) throw vm.error("ValueError", "buffer too small");
    p.set(n, PULLS);
    vm.time += pico ? 0.25 : 1e-3;
    p.set(n, LOW);
    vm.time += 0.018;
    p.set(n, PULLS);
    for (const [level, most] of [[false, 1e-4], [true, 1e-4], [false, 1e-4]] as const) if (until(n, level, most) < 0) throw oserror(110);
    for (let k = 0; k < 40; k += 1) {
      if (until(n, true, 1e-4) < 0) throw oserror(110);
      const long = until(n, false, 1e-4);
      if (long < 0) throw oserror(110);
      into[k >> 3] = ((into[k >> 3] << 1) | (long > 48e-6 ? 1 : 0)) & 255;
    }
    return null;
  }, 5));
  /** Lets time pass until the wire is high or low. Gives how long that took, or -1 when it did not come. */
  const until = (n: number, high: boolean, most: number): number => {
    const from = vm.time;
    const links = p.links();
    while (p.isHigh(n) !== high) {
      const next = links.direct(n) && p.joined(n) ? links.next(n, vm.time) : vm.time + 2e-6;
      if (next - from > most) { vm.time = from + most; return -1; }
      vm.time = Math.max(vm.time + 1e-7, next);
    }
    return vm.time - from;
  };
  return (): Mod => {
    const one = new Mod("_onewire");
    const wait = (us: number) => { vm.time += us * 1e-6; };
    const set = (name: string, args: number, f: (n: number, v: Value) => Value) => one.d.set(name, fn(name, args, args, (_, [which, v]) => f(p.place(which), v), 2));
    const get = (n: number) => { p.set(n, LOW); wait(5); p.set(n, PULLS); wait(5); const bit = Number(p.isHigh(n)); wait(40); return bit; };
    const put = (n: number, bit: number) => { p.set(n, LOW); wait(bit ? 5 : 60); p.set(n, PULLS); wait(bit ? 60 : 10); };
    set("reset", 1, (n) => { p.set(n, LOW); wait(480); p.set(n, PULLS); wait(70); const there = !p.isHigh(n); wait(410); return there; });
    set("readbit", 1, (n) => get(n));
    set("readbyte", 1, (n) => { let byte = 0; for (let k = 0; k < 8; k += 1) byte |= get(n) << k; return byte; });
    set("writebit", 2, (n, v) => { put(n, vm.int(v) & 1); return null; });
    set("writebyte", 2, (n, v) => { const byte = vm.int(v); for (let k = 0; k < 8; k += 1) put(n, (byte >> k) & 1); return null; });
    one.d.set("crc8", fn("crc8", 1, 1, (_, [v]) => buffer(v).reduce((crc, byte) => { for (let k = 0; k < 8; k += 1) { const mix = (crc ^ (byte >> k)) & 1; crc >>= 1; if (mix) crc ^= 0x8c; } return crc; }, 0)));
    return one;
  };
}
export { Tuple };
