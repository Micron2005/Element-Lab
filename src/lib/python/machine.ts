import { hum } from "../circuit/models";
import type { Brain, BrainHost } from "../circuit/engine";
import { Ble } from "./ble";
import { EspNow } from "./espnow";
import { netModule, socketReady, Wifi, type OnAir, type Wireless } from "./net";
import { Links } from "../circuit/modules/links";
import { chipOf, type Chip } from "../code/boards";
import { HIGH, LOW, newUse, type PinUse, PULLS, PULLS_DOWN, READS, type Use } from "../code/use";
import { fn, install, missing, read } from "./builtins";
import { buses } from "./buses";
import { compile, type Made } from "./compile";
import { Files, Flash } from "./files";
import { plainModule } from "./modules";
import { parse } from "./parse";
import { Bytes, Cls, List, Mod, type Obj, Thing, Tuple, type Value } from "./values";
import { Halt, Vm } from "./vm";

/**
 * A Raspberry Pi Pico or an ESP32 with MicroPython on it, joined to a circuit. The program is followed step by step, and
 * whenever it sets a pin or looks at one the circuit is brought up to that moment. How the pins, PWM and the rest behave,
 * and the words for mistakes, follow MicroPython's own source for each of the two boards.
 */

interface Kind {
  name: string;
  /** From the power coming on until the first line runs, in seconds. Measured boards differ by about a third. */
  boot: number;
  /** Below this it switches itself off, or its memory chip does. */
  least: number;
  hz: number;
  slow: number;
  heap: number;
  /** How deep functions can call each other. */
  deepest: number;
  /** Shares of the supply that surely read low or high, and where it really turns over on a typical board. */
  sure: [low: number, high: number];
  turns: [falls: number, rises: number];
  /** What each pin does while it wakes up. The rest only listens. */
  asleep: (gpio: number) => number;
  /** The clock before anyone sets it, in seconds, and the year it counts from. */
  epoch: number;
  began: number;
}
const PULLED: Record<number, number> = { 0: PULLS, 1: PULLS, 2: PULLS_DOWN, 3: PULLS, 4: PULLS_DOWN, 5: PULLS, 12: PULLS_DOWN, 13: PULLS_DOWN, 14: PULLS, 15: PULLS };
const KINDS: Record<string, Kind> = {
  pico: { name: "Raspberry Pi Pico with RP2040", boot: 0.15, least: 2.6, hz: 125e6, slow: 1, heap: 190_000, deepest: 40, sure: [0.24, 0.61], turns: [0.4, 0.52], asleep: () => PULLS_DOWN, epoch: Date.UTC(1970, 0, 1), began: Date.UTC(2021, 0, 1) },
  esp32: { name: "Generic ESP32 module with ESP32", boot: 0.35, least: 2.43, hz: 160e6, slow: 0.8, heap: 160_000, deepest: 70, sure: [0.25, 0.75], turns: [0.43, 0.54], asleep: (n) => PULLED[n] ?? READS, epoch: Date.UTC(2000, 0, 1), began: Date.UTC(2000, 0, 1) },
};
/** What only a board with a radio knows. */
const AIR_ONLY = new Set(["network", "socket", "usocket", "requests", "urequests", "bluetooth", "ubluetooth", "aioble", "ntptime", "ssl", "ussl", "tls", "lwip", "umqtt", "umqtt.simple", "umqtt.robust", "webrepl"]);
/** Pins of the ESP32 that are read with its second converter. */
const SECOND = new Set([0, 2, 4, 12, 13, 14, 15, 25, 26, 27]);
const [FINE, COARSE] = [2e-6, 1e-4];
/** What time.ticks_ms counts up to before it starts over. */
const TICKS = 2 ** 30;
/** The voltages at which an ESP32 gives these readings, for each attenuation. It is not a straight line, on real ones neither. */
const CURVES: [volts: number, reading: number][][] = [
  [[0.06, 0], [0.95, 3700], [1.05, 4095]], [[0.07, 0], [1.25, 3680], [1.4, 4095]], [[0.09, 0], [1.75, 3600], [2, 4095]], [[0.14, 0], [1.65, 1878], [2.6, 3060], [3.15, 4095]],
];
const CLEAR: [number, number][] = [[0.1, 1.05], [0.1, 1.4], [0.15, 2], [0.15, 3.15]];

interface PinData { n: number; gpio: number; out: boolean; drain: boolean; pull: number; level: boolean; irq: { f: Value; when: number } | null }
interface PwmData { n: number; slice: number; /** Pins with the same number are one and the same output of the chip. */ output: number; /** Where this very pin was told how much. */ own: number; hz: number; share: number; set: "none" | "half" | "share" | "ns"; ns: number; flip: boolean; from: number; round: number; up: number; on: boolean; /** The code said how much, rather than leaving it as it comes. */ said: boolean; /** Whole pulses it has sent. */ sent: number }
interface Slice { hz: number; top: number; /** Nanoseconds for each step it counts. */ tick: number; /** Switched off by deinit, with its pins left as they were. */ off?: boolean }
interface TimerData { id: number; f: Value; every: number; once: boolean; thing: Value; from: number; until: number }
const made = new Map<string, Made>();
/** What the code turns into. Raises a mistake when it is not good Python. */
export function madeOf(code: string): Made {
  let out = made.get(code);
  if (!out) {
    out = compile(parse(code));
    if (made.size > 30) made.clear();
    made.set(code, out);
  }
  return out;
}

export class Micro implements Brain {
  private readonly chip: Chip;
  private readonly kind: Kind;
  private readonly made: Made;
  private readonly pins: number;
  private vm!: Vm;
  private host!: BrainHost;
  private readonly states: Uint8Array;
  private readonly level: boolean[];
  private readonly volts: Float64Array;
  private readonly seenAt: Float64Array;
  private readonly slope: Float64Array;
  private readonly since: Float64Array;
  private things: (Thing<PinData> | null)[] = [];
  private pwms = new Map<number, PwmData>();
  private slices = new Map<number, Slice>();
  private events = new Map<unknown, { at: number; go: (at: number) => void }>();
  /** Functions of the program that wait for their turn. */
  private due: { f: Value; v: Value; /** What it is called with after that. */ more?: Value[] }[] = [];
  private masked = false;
  private links!: Links;
  /** Pins on wires that are followed edge by edge, and how each was when last looked at for a function of the program. */
  private straight: number[] = [];
  private readonly was: boolean[] = [];
  /** The circuit has not heard yet of what these did. */
  private untold = false;
  private onewire: (() => Mod) | null = null;
  private powered = false;
  private goodSince = -1;
  /** When the first line runs. */
  private wakes = Infinity;
  private from = 0;
  private supply = 0;
  private inbox = "";
  private said = "";
  private lit = 0;
  private litFrom = -1;
  private looked = 0;
  private stepping = false;
  private cause = 1;
  private clock = 0;
  lost = false;
  look = 0.005;
  readonly use: Use;
  readonly start: number;

  /** `wireless` is there on a board with a radio. */
  constructor(kind: string, code: string, private readonly wireless?: Wireless & { tick: (now: number) => void }) {
    this.chip = chipOf(kind);
    this.kind = KINDS[kind];
    this.start = this.kind.boot;
    this.made = madeOf(code);
    this.pins = this.chip.gpio.length;
    this.use = newUse(this.pins, this.made.size);
    this.states = new Uint8Array(this.pins);
    this.level = Array(this.pins).fill(false);
    [this.volts, this.seenAt, this.slope, this.since] = [0, 1, 2, 3].map(() => new Float64Array(this.pins));
    this.seenAt.fill(-1);
    this.fresh();
  }

  get time() { return this.vm.time; }
  get stopped() { return this.vm.stopped; }
  get baud() { return this.powered ? 115200 : 0; }

  /** A program that begins again from its first line, with nothing left of the last time. */
  private fresh() {
    const { use, kind } = this;
    this.things = Array(this.pins).fill(null);
    this.pwms = new Map();
    this.slices = new Map();
    this.events = new Map();
    this.due = [];
    this.masked = false;
    this.clock = 0;
    const was = this.vm?.time ?? 0;
    const flash = (this.flash ??= new Flash(kind === KINDS.pico ? 868_352 : 2_097_152, (seconds) => { this.vm.time += seconds; }));
    const vm: Vm = new Vm(this.made, { slow: kind.slow, single: true, heap: kind.heap, deepest: kind.deepest, say: (text) => this.tell(text), module: (_, name) => this.module(name), copied: (name) => use.copies.add(name), files: () => files }, install);
    this.vm = vm;
    this.goOnAir(vm);
    const files = new Files(vm, flash);
    vm.builtins.set("open", files.open());
    vm.time = was;
    // A loop on one line stands still once a round. A longer one already does at its first line.
    let moved = false;
    vm.onLine = (line) => {
      moved = true;
      use.line = line;
      use.since = vm.time;
      if (this.stepping) vm.stopped = true;
    };
    vm.onRound = () => {
      use.loops += 1;
      use.lastLoop = vm.time;
      if (this.stepping && !moved) vm.stopped = true;
      moved = false;
    };
    vm.onCallback = (error) => this.blame(error, false);
    vm.event = () => this.happen();
    vm.schedule = (f, v) => { this.due.push({ f, v }); this.plan(); };
    const type = (name: string, f: Parameters<typeof fn>[3], cost?: number) => vm.builtins.set(name, fn(name, 0, 1, f, cost));
    type("input", (_, [prompt]) => { if (prompt !== undefined) this.tell(vm.str(prompt)); return this.waitLine((line) => line.replace(/\n$/, ""), true); });
  }

  private wifi: Wifi | null = null;
  private blue: Ble | null = null;
  private espNow: EspNow | null = null;
  private onAir: OnAir | null = null;
  /** What its radio takes: all the time, and while it sends. */
  private takes = 0;
  private burst = 0;
  private goOnAir(vm: Vm) {
    const { wireless } = this;
    if (!wireless) return;
    this.wifi?.end();
    this.blue?.end();
    this.espNow?.end();
    [this.takes, this.burst] = [0, 0];
    const mine = () => this.vm === vm;
    this.onAir = {
      ...wireless, vm, esp: this.kind === KINDS.esp32, line: () => this.use.line,
      draw: (amps, seconds) => {
        if (!mine()) return;
        if (seconds === undefined) { if (amps === this.takes) return; this.takes = amps; } else if (this.burst) return; else this.burst = amps;
        this.host.catchUp(vm.time);
        this.host.draw?.(this.takes + this.burst);
        if (seconds !== undefined) this.set("burst", vm.time + seconds, (at) => {
          this.host.catchUp(at);
          // This is when a weak supply gives in: for a moment only, and long enough for the board to start over.
          if (this.host.supply() < this.kind.least) this.sagged = true;
          this.burst = 0;
          this.host.draw?.(this.takes);
        });
      },
      at: (key, when, go) => { if (mine()) this.set(key, when, go); },
      soon: (f, v, ...more) => { if (mine()) { this.due.push({ f, v, more }); this.plan(); } },
    };
    this.wifi = new Wifi(this.onAir);
    this.blue = new Ble(this.onAir);
    this.espNow = null;
  }
  private sagged = false;

  join(host: BrainHost) {
    this.host = host;
    const count = this.chip.ports.length;
    this.links = new Links(count, (n) => host.near(n), () => this.supply, this.kind === KINDS.pico ? 55000 : 45000);
    this.straight = Array.from({ length: count }, (_, n) => n).filter((n) => this.links.direct(n));
    this.sleep();
  }
  /** Every pin as it is while the board wakes up. */
  private sleep() {
    for (let n = 0; n < this.pins; n += 1) this.put(n, this.kind.asleep(this.chip.gpio[n]));
  }

  // ---- Its pins ----
  private put(n: number, state: number, at = this.vm.time) {
    const was = this.states[n];
    if (was === state) return;
    const pin = this.use.pins[n];
    const direct = n < this.chip.ports.length && this.links.direct(n);
    if (!direct && this.joined(n)) this.host.catchUp(at);
    this.states[n] = state;
    if (was === HIGH) pin.highFor += at - this.since[n];
    else if (was === LOW) pin.lowFor += at - this.since[n];
    this.since[n] = at;
    this.seenAt[n] = -1;
    if (state === HIGH || state === LOW) {
      pin.output = true;
      if (was === HIGH || was === LOW) pin.changes += 1;
      if (state === HIGH) pin.high = true;
      else pin.low = true;
      pin.outputLine ||= this.use.line;
    }
    if (n === this.chip.led) { if (state === HIGH) this.litFrom = at; else if (this.litFrom >= 0) { this.lit += at - this.litFrom; this.litFrom = -1; } }
    if (direct) { this.links.put(n, state, at); this.untold = true; this.aim(at); return; }
    if (n < this.chip.ports.length) this.tellAll();
    if (this.joined(n)) this.seenAt.fill(-1);
  }
  private tellAll() { this.untold = false; this.host.tell(this.states.subarray(0, this.chip.ports.length)); }
  /** Functions of the program that wait for a wire of a module are called at the very moment it changes. */
  private aim(now: number) {
    for (const n of this.straight) {
      const irq = this.things[n]?.data.irq;
      if (!irq) continue;
      const high = this.links.level(n, this.states[n], now) ?? this.was[n];
      if (high !== this.was[n]) {
        this.was[n] = high;
        if (irq.when & (high ? this.rising : this.falling) && this.due.length < 8) this.due.push({ f: irq.f, v: this.things[n] });
      }
      const next = this.links.next(n, now);
      if (Number.isFinite(next)) this.events.set(irq, { at: Math.max(next, now + 1e-7), go: (at) => this.aim(at) }); else this.events.delete(irq);
    }
    if (this.straight.length) this.plan();
  }
  private readonly joined = (n: number) => n < this.chip.ports.length && this.host.joined(n);
  private measure(n: number, now: number) {
    const [was, before] = [this.volts[n], this.seenAt[n]];
    this.volts[n] = this.host.volts(n);
    this.slope[n] = before >= 0 && now > before ? Math.abs(this.volts[n] - was) / (now - before) : Infinity;
    this.seenAt[n] = now;
    const share = this.volts[n] / this.supply;
    this.level[n] = share > this.kind.turns[this.level[n] ? 0 : 1];
  }
  private patience(n: number): number {
    if (this.seenAt[n] < 0) return 0;
    if (this.slope[n] === 0) return COARSE;
    const edge = this.supply * this.kind.turns[this.level[n] ? 0 : 1];
    return Math.min(COARSE, Math.max(FINE, (0.25 * Math.abs(edge - this.volts[n])) / this.slope[n]));
  }
  /** What a loose pin picks up out of the air. */
  private air(n: number, t: number) { const s = this.states[n]; return s === HIGH || s === PULLS ? this.supply : s === LOW || s === PULLS_DOWN ? 0 : hum(n, t) * (this.chip.volts / 5); }
  private isHigh(n: number): boolean {
    const now = this.vm.time;
    if (n < this.chip.ports.length && this.links.direct(n)) {
      const high = this.states[n] === HIGH ? true : this.states[n] === LOW ? false : this.links.level(n, this.states[n], now);
      return (this.level[n] = high ?? this.air(n, now) / this.supply > this.kind.turns[this.level[n] ? 0 : 1]);
    }
    if (!this.joined(n)) return (this.level[n] = this.air(n, now) / this.supply > this.kind.turns[this.level[n] ? 0 : 1]);
    if (now - this.seenAt[n] >= this.patience(n)) { this.host.catchUp(now); this.measure(n, now); }
    return this.level[n];
  }
  private exact(n: number): number {
    if (!this.joined(n)) return this.chip.gpio[n] === 29 ? 5 / 3 : this.air(n, this.vm.time);
    this.host.catchUp(this.vm.time);
    return this.host.volts(n);
  }
  private note(pin: PinUse, n: number, analog: boolean) {
    const now = this.vm.time;
    if (analog) pin.analogLine ||= this.use.line || -1;
    else pin.readLine ||= this.use.line || -1;
    // One that calls a function when it changes need not be looked at.
    if (pin.lastRead >= 0 && !this.things[n]?.data.irq) pin.gap = Math.max(pin.gap, now - pin.lastRead);
    pin.lastRead = now;
    pin.reads += 1;
    if (this.use.loops) pin.loopReads += 1;
    if (analog || !this.joined(n) || this.states[n] === HIGH || this.states[n] === LOW || this.seenAt[n] < 0) return;
    const share = this.volts[n] / this.supply;
    if (share > this.kind.sure[0] && share < this.kind.sure[1]) pin.unsure += 1;
  }
  private place(v: Value, vm = this.vm): number {
    const { gpio, ports, lang } = this.chip;
    const pico = lang === "python" && this.kind === KINDS.pico;
    v = vm.raw(v);
    if (v instanceof Thing && "gpio" in Object(v.data)) return (v.data as PinData).n;
    if (typeof v === "string" && pico) {
      const n = v === "LED" ? gpio.indexOf(25) : /^GP\d+$/.test(v) ? gpio.indexOf(Number(v.slice(2))) : -1;
      if (n < 0 || (n >= ports.length && gpio[n] !== 25)) throw vm.error("ValueError", `unknown named pin "${v}"`);
      return n;
    }
    // On a Pico W this one leads to the radio chip, and the light hangs on that chip instead.
    if (pico && this.wireless && Number(v) === 25) { this.wireless.air.blame(this.wireless.radio.id, "light25", "25", this.use.line); return gpio.indexOf(24); }
    const n = typeof v === "number" || typeof v === "boolean" ? gpio.indexOf(Number(v)) : -1;
    if (n < 0) throw vm.error("ValueError", "invalid pin");
    return n;
  }
  private pin(n: number, cls: Cls): Thing<PinData> { return (this.things[n] ??= new Thing(cls, { n, gpio: this.chip.gpio[n], out: false, drain: false, pull: 0, level: false, irq: null })); }
  /** What a pin that Python holds does now. */
  private show(p: PinData) {
    const pull = p.pull & this.pullUp ? PULLS : p.pull ? PULLS_DOWN : READS;
    this.put(p.n, p.out ? (p.level ? HIGH : LOW) : p.drain && !p.level ? LOW : p.pull < 0 ? this.kind.asleep(p.gpio) : pull);
    if (p.pull > 0) this.use.pins[p.n][p.pull & this.pullUp ? "pullup" : "pulldown"] = true;
  }
  private get pullUp() { return this.kind === KINDS.pico ? 1 : 2; }

  // ---- What comes in between ----
  private set(key: unknown, at: number, go: (at: number) => void) { this.events.set(key, { at, go }); this.plan(); }
  private unset(key: unknown) { this.events.delete(key); this.plan(); }
  private plan() {
    let soon = this.due.length && !this.masked ? this.vm.time : Infinity;
    for (const { at } of this.events.values()) if (at < soon) soon = at;
    this.vm.nextEvent = soon;
  }
  private happen() {
    const { vm } = this;
    for (let k = 0; k < 50; k += 1) {
      let first: unknown = null;
      let best = Infinity;
      for (const [key, { at }] of this.events) if (at < best) [first, best] = [key, at];
      if (best > vm.time) break;
      const { go } = this.events.get(first)!;
      this.events.delete(first);
      go(best);
    }
    // One at a time, as on the board: the next waits until the one before is through.
    if (this.due.length && !this.masked && !vm.frames.some((frame) => frame.how === "drop")) {
      const { f, v, more = [] } = this.due.shift()!;
      vm.interrupt(f, [v, ...more]);
    }
    this.plan();
  }
  /** Pins that call a function when they change are watched even while the program does something else. */
  private watch(until: number) {
    this.look = this.inbox ? 2e-4 : 0.005;
    const at = this.host.now();
    for (const thing of this.things) {
      if (!thing?.data.irq) continue;
      const { n, irq } = thing.data;
      if (this.straight.includes(n)) continue;
      const was = this.level[n];
      if (this.joined(n)) { if (at <= until) this.measure(n, at); } else this.level[n] = this.air(n, at) / this.supply > this.kind.turns[was ? 0 : 1];
      if (this.level[n] !== was && irq.when & (this.level[n] ? this.rising : this.falling) && this.due.length < 8) { this.due.push({ f: irq.f, v: thing }); this.plan(); }
      this.look = Math.min(this.look, Math.max(2e-5, this.joined(n) ? this.patience(n) : COARSE));
    }
  }
  private get rising() { return this.kind === KINDS.pico ? 8 : 1; }
  private get falling() { return this.kind === KINDS.pico ? 4 : 2; }

  // ---- Running ----
  run(until: number) {
    const { use, kind } = this;
    this.supply = this.sagged ? 0 : this.host.supply();
    this.sagged = false;
    this.wireless?.tick(this.host.now());
    if (this.supply < kind.least) {
      if (this.powered) { use.dips += 1; this.cause = 1; this.kept = []; this.reset(until); }
      this.powered = false;
      this.wakes = Infinity;
      this.goodSince = -1;
      return;
    }
    if (!this.powered) {
      this.powered = true;
      this.goodSince = this.host.now();
      this.wakes = this.goodSince + kind.boot;
      this.from = this.goodSince;
    }
    if (this.untold) this.tellAll();
    if (this.straight.length) { this.links.greet(Math.max(this.host.now(), this.vm.time)); this.aim(Math.max(this.host.now(), this.vm.time)); }
    if (until < this.wakes) { this.look = 0.005; return; }
    use.lowest = Math.min(use.lowest, this.supply);
    if (this.vm.time < this.wakes) {
      this.vm.time = this.wakes;
      // An ESP32 looks at this pin to know which voltage its memory chip needs. High gives it too little, and nothing starts.
      const strap = kind === KINDS.esp32 ? this.chip.gpio.indexOf(12) : -1;
      if (strap >= 0 && this.joined(strap) && this.host.volts(strap) > kind.sure[1] * this.supply) { use.strapped = strap; this.wakes = Infinity; return; }
      // Messages go out of these pins on an ESP32, from the start.
      if (this.chip.serial) { this.put(this.chip.serial[0], HIGH); this.put(this.chip.serial[1], PULLS); }
    }
    this.watch(until);
    this.vm.run(until);
    const { vm } = this;
    if (vm.halted === "reset") { this.reset(vm.time); this.wakes = Math.max(vm.time, this.dozing) + kind.boot; this.from = this.wakes - kind.boot; this.dozing = 0; } else if (vm.halted === "endless") use.endless = true;
    if (vm.done && !use.ended && !vm.halted) {
      use.ended = !vm.ended;
      if (vm.ended) this.blame(vm.ended, true);
    }
    if (vm.missing && !use.absent) use.absent = { what: vm.missing, line: use.line, needs: Boolean(vm.needs) };
  }
  private flash: Flash | null = null;
  private dozing = 0;
  /** What RTC().memory() holds. */
  private kept: number[] = [];
  private reset(at: number) {
    this.vm.time = Math.max(this.vm.time, at);
    this.sleep();
    this.fresh();
  }
  private blame(error: Obj, stopped: boolean) {
    const at = error.trace.find((item) => !item.file);
    if (error.cls.name === "MemoryError" || (error.cls.name === "RuntimeError" && String(error.args[0]).includes("recursion"))) this.use.full = true;
    if (this.vm.missing) return;
    if (!this.use.fault || (stopped && !this.use.fault.stopped)) this.use.fault = { line: at?.line ?? 0, kind: error.cls.name, words: this.vm.words(error).slice(0, 300), stopped };
  }

  finish(): Use {
    const now = this.vm.time;
    this.use.pins.forEach((pin, n) => {
      pin.state = this.states[n];
      if (pin.state === HIGH) pin.highFor += now - this.since[n];
      else if (pin.state === LOW) pin.lowFor += now - this.since[n];
      this.since[n] = now;
    });
    this.use.ran = this.vm.ran;
    // A Pico waits to be told how fast before a PWM pin does anything at all.
    const waits = [...this.pwms.values()].find((p) => p.own && !this.slices.has(p.slice));
    if (waits) this.use.noFreq = { n: waits.n, line: waits.own };
    // A program that got to its end has nothing more to come.
    if (this.use.ended) this.use.loops = Math.max(this.use.loops, 3);
    return this.use;
  }
  type(text: string) { this.inbox = (this.inbox + text).slice(0, 1000); }
  private tell(text: string) {
    this.use.serial = true;
    this.use.said += text.length;
    if (this.said.length < 4000) this.said += text;
    else this.lost = true;
  }
  hear(): string { const { said } = this; this.said = ""; return said; }
  glow(): number {
    const now = Math.max(this.vm.time, this.looked);
    if (this.litFrom >= 0) { this.lit += now - this.litFrom; this.litFrom = now; }
    const share = now > this.looked ? Math.min(1, this.lit / (now - this.looked)) : 0;
    this.lit = 0;
    this.looked = now;
    return share;
  }
  step() { this.stepping = true; this.vm.stopped = false; }
  free() { this.stepping = false; this.vm.stopped = false; }

  /** Waits for a line that is typed in the message window. */
  private waitLine(cut: (line: string) => Value, echo = false): Value {
    this.use.hears = true;
    this.vm.wait = { until: Infinity, ready: () => this.inbox.includes("\n"), result: () => { const end = this.inbox.indexOf("\n") + 1; const line = this.inbox.slice(0, end); this.inbox = this.inbox.slice(end); if (echo) this.tell(line); return cut(line); } };
    return null;
  }

  // ---- Modules ----
  private module(name: string): Mod | null {
    if (name === "machine" || name === "umachine") return this.machine();
    if (name === "time" || name === "utime") return this.timing();
    if (name === "select" || name === "uselect") return this.select();
    if (name === "rp2" || name === "_rp2") return this.kind === KINDS.pico ? this.rp2() : null;
    if (name === "esp" || name === "esp32") { if (this.kind !== KINDS.esp32) return null; if (name === "esp") return this.esp(); }
    // A Pico without a radio does not have these at all, and nor does a Pico W have the one for boards that talk without a network.
    if (this.kind === KINDS.pico && (AIR_ONLY.has(name) ? !this.onAir : /^(aio)?espnow$/.test(name))) return null;
    if (this.onAir) { const own = netModule(name, this.onAir, this.wifi!, this.blue!, () => (this.espNow ??= new EspNow(this.onAir!, this.wifi!))); if (own) return own; }
    if (name === "_net") {
      const mod = new Mod("_net");
      mod.d.set("readable", fn("readable", 1, 1, (vm, [what]) => this.readable(what, vm)));
      return mod;
    }
    if (name === "_onewire") { this.vm.import("machine"); return this.onewire!(); }
    const mod = plainModule(this.vm, name, this.wireless && this.kind === KINDS.pico ? this.kind.name.replace("Pico", "Pico W") : this.kind.name);
    if (mod && (name === "sys" || name === "usys")) {
      const input = new Cls("TextIOWrapper", [this.vm.kinds.object]);
      const part = (want: number) => { this.use.hears = true; this.vm.wait = { until: Infinity, ready: () => this.inbox.length >= want, result: () => { const text = this.inbox.slice(0, want); this.inbox = this.inbox.slice(want); return text; } }; return null; };
      input.d.set("readline", fn("readline", 1, 1, () => this.waitLine((line) => line)));
      input.d.set("read", fn("read", 1, 2, (vm, [, n]) => part(n === undefined ? 1 : vm.int(n))));
      mod.d.set("stdin", new Thing(input, null));
    }
    return mod;
  }
  private rp2(): Mod {
    const mod = new Mod("rp2");
    const { vm } = this;
    let land = "XX";
    mod.d.set("country", fn("country", 0, 1, (_, [v]) => { if (v === undefined) return land; const text = vm.str(v); if (text.length !== 2) throw vm.error("ValueError"); land = text; return null; }));
    mod.d.set("bootsel_button", fn("bootsel_button", 0, 0, () => 0));
    mod.lacks = new Set(["PIO", "StateMachine", "asm_pio", "asm_pio_encode", "PIOASMError", "DMA", "Flash", "const"]);
    return mod;
  }
  private esp(): Mod {
    const mod = new Mod("esp");
    mod.d.set("osdebug", fn("osdebug", 0, 2, () => null));
    mod.d.set("flash_size", fn("flash_size", 0, 0, () => 4 * 1024 * 1024));
    for (const [k, name] of ["LOG_NONE", "LOG_ERROR", "LOG_WARNING", "LOG_INFO", "LOG_DEBUG", "LOG_VERBOSE"].entries()) mod.d.set(name, k);
    mod.lacks = new Set(["flash_read", "flash_write", "flash_erase", "flash_user_start"]);
    return mod;
  }
  /** What can be done with something a program waits for: 1 there is something to read, 4 it can be written to, 16 the other end is gone. */
  private state(what: Value, vm: Vm): number {
    const v = vm.raw(what);
    const socket = v instanceof Thing ? socketReady(v.data, vm.time) : null;
    if (socket !== null) return socket;
    const any = v instanceof Thing ? v.cls.find("any") : undefined;
    if (any !== undefined) return (vm.truth(vm.call(any, [v])) ? 1 : 0) | 4;
    this.use.hears = true;
    return this.inbox ? 1 : 0;
  }
  private readable(what: Value, vm: Vm) { return (this.state(what, vm) & 17) !== 0; }
  private select(): Mod {
    const { vm } = this;
    const mod = new Mod("select");
    const poll = new Cls("poll", [vm.kinds.object]);
    type List1 = { list: { what: Value; mask: number }[] };
    const listOf = (self: Value) => (self as Thing<List1>).data;
    /** Those of them that have something, now or as soon as one has. */
    const wait = (seconds: number, list: List1["list"], answer: (ready: { what: Value; is: number }[]) => Value) => {
      const now = () => list.map(({ what, mask }) => ({ what, is: this.state(what, vm) & (mask | 24) })).filter((item) => item.is);
      const ready = now();
      if (ready.length || seconds === 0) return answer(ready);
      vm.wait = { until: vm.time + seconds, ready: () => now().length > 0, step: () => 0.001, result: () => answer(now()) };
      return null;
    };
    poll.make = () => new Thing(poll, { list: [] } satisfies List1);
    poll.d.set("register", fn("register", 2, 3, (_, [self, what, mask]) => { const own = listOf(self); own.list = [...own.list.filter((item) => item.what !== what), { what, mask: mask === undefined ? 5 : vm.int(mask) }]; return null; }));
    poll.d.set("modify", fn("modify", 3, 3, (_, [self, what, mask]) => { const found = listOf(self).list.find((item) => item.what === what); if (!found) throw vm.error("OSError", 2); found.mask = vm.int(mask); return null; }));
    poll.d.set("unregister", fn("unregister", 2, 2, (_, [self, what]) => { const own = listOf(self); own.list = own.list.filter((item) => item.what !== what); return null; }));
    for (const name of ["poll", "ipoll"]) poll.d.set(name, fn(name, 1, 3, (_, [self, ms]) => wait(ms === undefined || ms === null || vm.num(ms) < 0 ? Infinity : vm.num(ms) / 1000, listOf(self).list, (ready) => new List(ready.map(({ what, is }) => new Tuple([what, is]))))));
    mod.d.set("poll", poll);
    mod.d.set("select", fn("select", 3, 4, (_, [reads, writes, , s]) => {
      const [a, b] = [vm.list(reads), vm.list(writes)];
      return wait(s === undefined || s === null || vm.num(s) < 0 ? Infinity : vm.num(s), [...a.map((what) => ({ what, mask: 1 })), ...b.map((what) => ({ what, mask: 4 }))], (ready) => new Tuple([new List(ready.filter(({ what, is }) => a.includes(what) && is & 17).map(({ what }) => what)), new List(ready.filter(({ what, is }) => b.includes(what) && is & 4).map(({ what }) => what)), new List([])]));
    }));
    for (const [name, v] of [["POLLIN", 1], ["POLLOUT", 4], ["POLLERR", 8], ["POLLHUP", 16]] as const) mod.d.set(name, v);
    return mod;
  }

  private timing(): Mod {
    const { vm, kind } = this;
    const mod = new Mod("time");
    const set = (name: string, least: number, most: number, f: (args: Value[]) => Value, cost?: number) => mod.d.set(name, fn(name, least, most, (_, args) => f(args), cost));
    const wait = (seconds: number) => { vm.wait = { until: vm.time + Math.max(0, seconds) }; return null; };
    set("sleep", 1, 1, ([s]) => wait(vm.float(s)));
    set("sleep_ms", 1, 1, ([ms]) => wait(vm.int(ms) / 1000));
    set("sleep_us", 1, 1, ([us]) => wait(vm.int(us) / 1e6));
    const ticks = (by: number) => () => Math.floor((vm.time - this.from) * by + 1e-6) % TICKS;
    set("ticks_ms", 0, 0, ticks(1000));
    set("ticks_us", 0, 0, ticks(1e6));
    set("ticks_cpu", 0, 0, ticks(1e6));
    const half = TICKS / 2;
    set("ticks_diff", 2, 2, ([a, b]) => ((((vm.int(a) - vm.int(b) + half) % TICKS) + TICKS) % TICKS) - half);
    set("ticks_add", 2, 2, ([a, b]) => { const by = vm.int(b); if (Math.abs(by) >= half) throw vm.error("OverflowError", "ticks interval overflow"); return (((vm.int(a) + by) % TICKS) + TICKS) % TICKS; });
    const parts = (seconds: Value) => { const at = new Date(seconds === undefined || seconds === null ? this.now() : kind.epoch + Math.floor(vm.num(seconds)) * 1000); return new Tuple(this.date(at)); };
    set("time", 0, 0, () => Math.floor((this.now() - kind.epoch) / 1000));
    set("time_ns", 0, 0, () => BigInt(Math.floor(this.now() - kind.epoch)) * BigInt(1_000_000));
    set("localtime", 0, 1, ([s]) => parts(s));
    set("gmtime", 0, 1, ([s]) => parts(s));
    set("mktime", 1, 1, ([v]) => { const [y, mo, d, h, mi, s] = vm.list(v).map((item) => vm.int(item)); return Math.floor((Date.UTC(y, mo - 1, d, h, mi, s) - kind.epoch) / 1000); });
    return mod;
  }
  private now() { return this.kind.began + this.clock + (this.vm.time - this.from) * 1000; }
  private date(at: Date): number[] { const day = (at.getUTCDay() + 6) % 7; return [at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate(), at.getUTCHours(), at.getUTCMinutes(), at.getUTCSeconds(), day, Math.floor((at.getTime() - Date.UTC(at.getUTCFullYear(), 0, 1)) / 86400000) + 1]; }

  private machine(): Mod {
    const { vm, use, chip, kind } = this;
    const pico = kind === KINDS.pico;
    const mod = new Mod("machine");
    const none = (v: Value) => v === undefined || v === null;
    const data = <T>(v: Value) => { const thing = vm.raw(v); if (!(thing instanceof Thing)) throw vm.error("TypeError", `can't convert '${vm.name(v)}' object to a pin or timer`); return (thing as Thing<T>).data; };
    const kindOf = (name: string) => { const cls = new Cls(name, [vm.kinds.object]); mod.d.set(name, cls); return cls; };

    // ---- Pin ----
    const Pin = kindOf("Pin");
    const start = (p: PinData, args: Value[], kw: Map<string, Value>) => {
      const given = read(vm, args, kw, ["mode", "pull"], ["value", "alt", "drive", "hold"]);
      const mode = none(given.mode) || given.mode === -1 ? null : vm.int(given.mode);
      const pin = use.pins[p.n];
      if (mode !== null || (pico && "pull" in given)) this.drop(p.n);
      if (mode !== null && (pico ? mode < 0 || mode > 3 : ![1, 3, 7].includes(mode))) throw missing(vm, `Pin mode ${mode}`);
      if (mode !== null && chip.listens.has(p.n) && mode !== 1) throw vm.error("ValueError", "pin can only be input");
      if (!none(given.value)) p.level = vm.truth(given.value);
      // Told to only pull low, and not told what to begin with, a Pico lets go of the pin.
      else if (pico && mode === 2) p.level = true;
      // A Pico forgets the pull with every mode. An ESP32 keeps it unless told otherwise.
      if ("pull" in given && given.pull !== -1) p.pull = none(given.pull) ? 0 : vm.int(given.pull);
      else if (mode !== null) p.pull = pico ? 0 : p.pull || -1;
      if (mode !== null) { p.out = pico ? mode === 1 : mode === 3; p.drain = pico ? mode === 2 : mode === 7; }
      if (p.out) { pin.output = true; pin.outputLine ||= use.line || -1; }
      if (mode !== null || "pull" in given) this.show(p);
      else if (!none(given.value)) write(p, p.level);
    };
    const write = (p: PinData, high: boolean) => {
      const pin = use.pins[p.n];
      if (high) pin.wroteHigh ||= use.line || -1;
      else pin.wroteLow ||= use.line || -1;
      p.level = high;
      // With PWM on it, the pin is out of the program's hands.
      if ((p.out || p.drain) && !this.pwms.has(p.n)) this.show(p);
    };
    const looks = (p: PinData) => { const high = this.isHigh(p.n); this.note(use.pins[p.n], p.n, false); return Number(high); };
    Pin.make = (_, [which, ...args], kw) => {
      if (which === undefined && kw.has("id")) { which = kw.get("id"); kw = new Map([...kw].filter(([name]) => name !== "id")); }
      if (which === undefined) throw vm.error("TypeError", "function missing 1 required positional arguments");
      const thing = this.pin(this.place(which), Pin);
      if (args.length || kw.size) start(thing.data, args, kw);
      return thing;
    };
    const on = (name: string, least: number, most: number, f: (p: PinData, args: Value[], kw: Map<string, Value>, self: Value) => Value, cost = 1.5) => Pin.d.set(name, fn(name, least + 1, most + 1, (_, [self, ...args], kw) => f(data<PinData>(self), args, kw, self), cost));
    const value = (p: PinData, args: Value[]) => { if (!args.length) return looks(p); write(p, vm.truth(args[0])); return null; };
    on("init", 0, 2, (p, args, kw) => { start(p, args, kw); return null; }, 5);
    on("value", 0, 1, value);
    on("__call__", 0, 1, value);
    on("on", 0, 0, (p) => { write(p, true); return null; });
    on("off", 0, 0, (p) => { write(p, false); return null; });
    on("toggle", 0, 0, (p) => { write(p, !p.level); return null; });
    if (pico) { on("high", 0, 0, (p) => { write(p, true); return null; }); on("low", 0, 0, (p) => { write(p, false); return null; }); }
    on("__repr__", 0, 0, (p) => (pico ? `Pin(${chip.gpio[p.n] === 25 ? (this.wireless ? "WL_GPIO0" : "LED") : `GPIO${p.gpio}`}, mode=${p.out ? "OUT" : p.drain ? "OPEN_DRAIN" : "IN"}${p.pull > 0 ? `, pull=PULL_${p.pull & 1 ? "UP" : "DOWN"}` : ""})` : `Pin(${p.gpio})`));
    const Irq = new Cls("irq", [vm.kinds.object]);
    Irq.d.set("flags", fn("flags", 1, 1, (_, [self]) => (this.level[data<PinData>(self).n] ? this.rising : this.falling)));
    Irq.d.set("trigger", fn("trigger", 1, 2, (_, [self]) => data<PinData>(self).irq?.when ?? 0));
    on("irq", 0, 2, (p, args, kw) => {
      const given = read(vm, args, kw, pico ? ["handler", "trigger", "hard"] : ["handler", "trigger", "wake"]);
      const irq = new Thing(Irq, p);
      if (none(given.handler)) { p.irq = null; return irq; }
      use.pins[p.n].readLine ||= use.line || -1;
      this.was[p.n] = this.isHigh(p.n);
      p.irq = { f: given.handler, when: none(given.trigger) ? this.rising | this.falling : vm.int(given.trigger) };
      if (this.straight.includes(p.n)) this.aim(vm.time);
      return irq;
    }, 10);
    const names: [string, Value][] = pico ? [["IN", 0], ["OUT", 1], ["OPEN_DRAIN", 2], ["ALT", 3], ["PULL_UP", 1], ["PULL_DOWN", 2], ["IRQ_RISING", 8], ["IRQ_FALLING", 4]] : [["IN", 1], ["OUT", 3], ["OPEN_DRAIN", 7], ["PULL_UP", 2], ["PULL_DOWN", 1], ["IRQ_RISING", 1], ["IRQ_FALLING", 2], ["WAKE_LOW", 4], ["WAKE_HIGH", 5]];
    for (const [name, v] of names) Pin.d.set(name, v);
    const board = new Cls("board", [vm.kinds.object]);
    chip.gpio.forEach((gpio, n) => { if (gpio <= 28) board.d.set(`GP${gpio}`, this.pin(n, Pin)); });
    if (pico) { board.d.set("LED", this.pin(chip.led, Pin)); Pin.d.set("board", board); }

    // ---- Signal ----
    const Signal = kindOf("Signal");
    Signal.make = (_, args, kw) => {
      const flip = kw.has("invert") && vm.truth(kw.get("invert"));
      const rest = new Map([...kw].filter(([name]) => name !== "invert"));
      const first = vm.raw(args[0]);
      return new Thing(Signal, { pin: first instanceof Thing ? first : Pin.make!(vm, args, rest), flip });
    };
    const turn = (v: Value) => data<{ pin: Thing<PinData>; flip: boolean }>(v);
    for (const name of ["value", "__call__"]) Signal.d.set(name, fn(name, 1, 2, (_, [self, v]) => { const { pin, flip } = turn(self); if (v === undefined) return Number(Boolean(looks(pin.data)) !== flip); write(pin.data, vm.truth(v) !== flip); return null; }, 1.5));
    Signal.d.set("on", fn("on", 1, 1, (_, [self]) => { const { pin, flip } = turn(self); write(pin.data, !flip); return null; }, 1.5));
    Signal.d.set("off", fn("off", 1, 1, (_, [self]) => { const { pin, flip } = turn(self); write(pin.data, flip); return null; }, 1.5));

    this.pwm(mod, Pin);
    this.adc(mod, Pin);

    // ---- Timer ----
    const Timer = kindOf("Timer");
    const begin = (t: TimerData, args: Value[], kw: Map<string, Value>) => {
      const given = read(vm, args, kw, [], ["mode", "callback", "period", "tick_hz", "freq", "hard"]);
      const per = none(given.tick_hz) ? 1000 : vm.int(given.tick_hz);
      const hz = none(given.freq) ? 0 : vm.float(given.freq);
      if (!pico && !none(given.hard) && vm.truth(given.hard)) throw vm.error("ValueError", "hard Timers are not implemented");
      if (per === 0 || (!none(given.freq) && hz === 0)) throw vm.error("ZeroDivisionError", "divide by zero");
      if (!pico && (hz < 0 || hz > 1e6 || (none(given.freq) && !none(given.period) && Math.floor((vm.int(given.period) * 1e6) / per) === 0))) throw vm.error("ValueError", "Timer period is too short for this timer");
      t.every = Math.max(1e-5, hz > 0 ? 1 / hz : (none(given.period) ? 2 ** 32 - 1 : vm.int(given.period)) / per);
      t.once = !none(given.mode) && vm.int(given.mode) === 0;
      t.f = none(given.callback) ? null : given.callback;
      const go = (at: number) => {
        // One that comes round before its last call was even begun is left out.
        if (t.f && !this.due.some((item) => item.v === t.thing)) this.due.push({ f: t.f, v: t.thing });
        if (t.once) t.until = at;
        else { t.from = at; this.events.set(t, { at: Math.max(at + t.every, vm.time - t.every), go }); }
      };
      [t.from, t.until] = [vm.time, Infinity];
      this.set(t, vm.time + t.every, go);
    };
    Timer.make = (_, args, kw) => {
      const first = args.length ? vm.int(args[0]) : -1;
      if (pico && first !== -1) throw vm.error("ValueError", "Timer doesn't exist");
      if (!pico && first > 3) throw vm.error("ValueError", `Timer(${first}) doesn't exist, there are only 4 hardware timers`);
      const old = !pico && first >= 0 ? this.timers.get(first) : undefined;
      const thing = old ?? new Thing<TimerData>(Timer, { id: first, f: null, every: 0, once: true, thing: null, from: 0, until: 0 });
      thing.data.thing = thing;
      if (!pico && first >= 0) this.timers.set(first, thing);
      if (args.length > 1 || kw.size) begin(thing.data, args.slice(1), kw);
      return thing;
    };
    this.timers = new Map();
    Timer.d.set("init", fn("init", 1, 1, (_, [self], kw) => { begin(data<TimerData>(self), [], kw); return null; }, 10));
    Timer.d.set("deinit", fn("deinit", 1, 1, (_, [self]) => { const t = data<TimerData>(self); this.unset(t); [t.from, t.until, t.every, t.once] = [0, 0, 0, true]; return null; }));
    if (!pico) Timer.d.set("value", fn("value", 1, 1, (_, [self]) => { const t = data<TimerData>(self); return Math.max(0, Math.floor((Math.min(vm.time, t.until) - t.from) * 1000 + 1e-6)); }));
    Timer.d.set("__repr__", fn("__repr__", 1, 1, (_, [self]) => { const t = data<TimerData>(self); const mode = t.once ? "ONE_SHOT" : "PERIODIC"; return pico ? `Timer(mode=${mode}, tick_hz=1000000, period=${Math.round(t.every * 1e6)})` : `Timer(${t.id}, mode=${mode}, period=${Math.floor(t.every * 1000 + 1e-6)})`; }));
    Timer.d.set("ONE_SHOT", 0);
    Timer.d.set("PERIODIC", 1);

    // ---- The rest ----
    const Dog = kindOf("WDT");
    let limit = 5;
    const feed = () => this.set("dog", vm.time + limit, () => { use.bites += 1; this.cause = 3; vm.halted = "reset"; throw new Halt("reset"); });
    Dog.make = (_, args, kw) => {
      const given = read(vm, args, kw, ["id", "timeout"]);
      const ms = none(given.timeout) ? 5000 : vm.int(given.timeout);
      if (pico && ms > 8388) throw vm.error("ValueError", "timeout exceeds 8388");
      if (ms <= 0) throw vm.error("ValueError", "WDT timeout too short");
      limit = ms / 1000;
      feed();
      return new Thing(Dog, null);
    };
    Dog.d.set("feed", fn("feed", 1, 1, () => { feed(); return null; }));
    const Clock = kindOf("RTC");
    Clock.make = () => new Thing(Clock, null);
    Clock.d.set("datetime", fn("datetime", 1, 2, (_, [, v]) => {
      if (none(v)) { const [y, mo, d, h, mi, s, day] = this.date(new Date(this.now())); return new Tuple([y, mo, d, day, h, mi, s, 0]); }
      const list = vm.list(v).map((item) => vm.int(item));
      if (list.length !== 8) throw vm.error("ValueError", "requested length 8 but object has length " + list.length);
      const [y, mo, d, , h, mi, s] = list;
      this.clock = Date.UTC(y, mo - 1, d, h, mi, s) - kind.began - (vm.time - this.from) * 1000;
      return null;
    }));
    // An ESP32 keeps a little memory going while it sleeps deeply, or starts over. Only losing its power empties it.
    if (!pico) Clock.d.set("memory", fn("memory", 1, 2, (_, [, v]) => {
      if (v === undefined) return new Bytes(this.kept.slice());
      const kept = v instanceof Bytes ? v.d.slice() : typeof v === "string" ? [...new TextEncoder().encode(v)] : null;
      if (!kept) throw vm.error("TypeError", "object with buffer protocol required");
      if (kept.length > 2048) throw vm.error("ValueError", "buffer too long");
      this.kept = kept;
      return null;
    }));
    const set = (name: string, least: number, most: number, f: (args: Value[]) => Value, cost?: number) => mod.d.set(name, fn(name, least, most, (_, args) => f(args), cost));
    const again = (why: number, after = 0) => { this.cause = why; this.dozing = after; if (!after) use.restarts += 1; throw new Halt("reset"); };
    set("reset", 0, 0, () => again(pico ? 3 : 2));
    set("soft_reset", 0, 0, () => again(pico ? this.cause : 5));
    set("deepsleep", 0, 1, ([ms]) => { if (none(ms)) throw new Halt("exit"); return again(pico ? 3 : 4, vm.time + Math.max(1e-6, vm.int(ms) / 1000)); });
    set("lightsleep", 0, 1, ([ms]) => { vm.wait = { until: none(ms) ? Infinity : vm.time + vm.int(ms) / 1000, ready: () => false }; return null; });
    set("idle", 0, 0, () => { vm.time += 1e-4; return null; });
    set("reset_cause", 0, 0, () => this.cause);
    for (const [name, v] of [["PWRON_RESET", 1], ["WDT_RESET", 3], ...(pico ? [] : [["HARD_RESET", 2], ["DEEPSLEEP_RESET", 4], ["SOFT_RESET", 5], ["PIN_WAKE", 2], ["EXT0_WAKE", 2], ["EXT1_WAKE", 3], ["TIMER_WAKE", 4], ["TOUCHPAD_WAKE", 5], ["ULP_WAKE", 6]] as const)] as const) mod.d.set(name, v);
    if (!pico) set("wake_reason", 0, 0, () => (this.cause === 4 ? 4 : 0));
    set("disable_irq", 0, 0, () => { const was = !this.masked; this.masked = true; this.plan(); return was; });
    set("enable_irq", 0, 1, ([was]) => { this.masked = !none(was) && !vm.truth(was); this.plan(); return null; });
    set("unique_id", 0, 0, () => new Bytes(pico ? [0xe6, 0x61, 0x38, 0x52, 0x83, 0x4b, 0x7a, 0x2c] : [0x24, 0x6f, 0x28, 0x1a, 0x5c, 0x90]));
    set("freq", 0, 2, ([hz]) => {
      if (hz === undefined) return this.hz;
      const want = vm.int(hz);
      if (pico ? want < 10e6 || want > 270e6 : ![20e6, 40e6, 80e6, 160e6, 240e6].includes(want)) throw vm.error("ValueError", pico ? "cannot change frequency" : "frequency must be 20MHz, 40MHz, 80Mhz, 160MHz or 240MHz");
      this.hz = want;
      vm.board.slow = (kind.slow * kind.hz) / want;
      return null;
    });
    this.hz = kind.hz;
    set("time_pulse_us", 2, 3, ([which, level, most]) => {
      const p = this.pin(this.place(which), Pin).data;
      const want = vm.truth(level);
      const limit = none(most) ? 1 : vm.int(most) / 1e6;
      use.pins[p.n].readLine ||= use.line || -1;
      let [stage, from, answer] = [0, vm.time, -2];
      const step = () => (this.straight.includes(p.n) ? Math.max(1e-7, Math.min(1e-3, this.links.next(p.n, vm.time) - vm.time)) : this.joined(p.n) ? Math.max(5e-6, this.patience(p.n)) : 5e-5);
      vm.wait = { until: Infinity, step, ready: () => {
        const high = this.isHigh(p.n) === want;
        if (stage === 0 && high) [stage, from] = [1, vm.time];
        else if (stage === 1 && !high) { answer = Math.round((vm.time - from) * 1e6); return true; } else if (vm.time - from >= limit) { answer = stage ? -1 : -2; return true; }
        return false;
      }, result: () => answer };
      return null;
    });
    this.onewire = buses(mod, {
      vm, use, chip, pico, links: () => this.links, supply: () => this.supply, place: (v) => this.place(v), joined: (n) => this.joined(n),
      set: (n, state) => { this.drop(n); const p = this.pin(n, Pin).data; p.out = false; if (state === PULLS) { p.pull = this.pullUp; use.pins[n].pullup = true; } this.put(n, state); },
      flick: (n, state, at) => { this.drop(n); this.put(n, state, at); }, state: (n) => this.states[n], isHigh: (n) => this.isHigh(n), exact: (n) => this.exact(n),
      later: (key, at, go) => this.set(key, at, go),
    });
    for (const name of ["I2S", "bootloader", "mem8", "mem16", "mem32", "USBDevice", ...(pico ? [] : ["ADCBlock"]), "I2CTarget", ...(pico ? [] : ["Counter", "Encoder", "SDCard", "PCNT", "DAC", "TouchPad", "sleep"])]) mod.d.set(name, fn(name, 0, 99, () => { throw missing(vm, `machine.${name}`); }));
    return mod;
  }
  private timers = new Map<number, Thing<TimerData>>();
  private hz = 0;

  /** Takes the PWM off a pin. */
  private drop(n: number) {
    const p = this.pwms.get(n);
    if (!p) return;
    this.pwms.delete(n);
    this.unset(p);
  }
  private pwm(mod: Mod, Pin: Cls) {
    const { vm, use, chip, kind } = this;
    const pico = kind === KINDS.pico;
    const cls = new Cls("PWM", [vm.kinds.object]);
    mod.d.set("PWM", cls);
    const none = (v: Value) => v === undefined || v === null;
    const self = (v: Value) => (vm.raw(v) as Thing<PwmData>).data;
    const pass = (p: PwmData, at: number) => {
      const up = at < p.from + p.up - 1e-12;
      this.put(p.n, up !== p.flip ? HIGH : LOW, at);
      const next = up ? p.from + p.up : p.from + p.round;
      if (p.up <= 0 || p.up >= p.round - 1e-12) return;
      // The very first pulse may still be from before the code said how long it should be.
      if (!up && (p.sent += 1) > 1) {
        const pin = use.pins[p.n];
        const hz = 1 / p.round;
        [pin.hzLeast, pin.hzMost, pin.pulseLeast, pin.pulseMost] = pin.hzMost ? [Math.min(pin.hzLeast, hz), Math.max(pin.hzMost, hz), Math.min(pin.pulseLeast, p.up), Math.max(pin.pulseMost, p.up)] : [hz, hz, p.up, p.up];
      }
      this.events.set(p, { at: next, go: (now) => { if (!up) p.from += p.round; pass(p, now); } });
    };
    /** Puts what was asked for into the timer. A change takes effect with the next round, as in the chip, so no pulse is cut in two. */
    const apply = (p: PwmData) => {
      const slice = this.slices.get(p.slice);
      // On a Pico, a pin that was made an ordinary one since no longer shows what its PWM does.
      if (!slice || slice.off || p.set === "none" || this.pwms.get(p.n) !== p) return;
      const { hz, top } = slice;
      const share = p.set === "ns" ? Math.min(1, p.ns * 1e-9 * hz) : p.share;
      const count = pico ? steps(p, slice) : Math.round(share * top);
      const round = 1 / hz;
      const up = (count / (pico ? top + 1 : top)) * round;
      const pin = use.pins[p.n];
      pin.pwmLine ||= use.line || -1;
      pin.output = true;
      pin.outputLine ||= use.line || -1;
      const value = Math.round(share * 65535);
      if (p.set !== "half") {
        [pin.pwmLeast, pin.pwmMost] = p.said ? [Math.min(pin.pwmLeast, value), Math.max(pin.pwmMost, value)] : [value, value];
        p.said = true;
      } else if (!p.said) pin.pwmLeast = pin.pwmMost = value;
      if (p.on && p.round === round && p.up === up) return;
      const now = vm.time;
      const change = (at: number) => { p.on = true; p.from = at; p.round = round; p.up = up; pass(p, at); };
      if (!p.on || p.up <= 0 || p.up >= p.round - 1e-12) { change(now); this.plan(); return; }
      const wrap = p.from + p.round;
      const still = p.from + p.up > now ? p.from + p.up : 0;
      if (wrap <= now) { change(now); this.plan(); return; }
      if (still) this.set(p, still, (at) => { this.put(p.n, p.flip ? HIGH : LOW, at); this.events.set(p, { at: wrap, go: change }); });
      else this.set(p, wrap, change);
    };
    /** How far a Pico's timer counts before the pin goes low. */
    const steps = (p: PwmData, { top, tick }: Slice) => (p.set === "none" ? 0 : Math.min(top + 1, Math.floor(p.set === "ns" ? p.ns / tick + 0.5 : (Math.round(p.share * 65535) * (top + 1) + 32767) / 65535)));
    const speed = (p: PwmData, v: Value) => {
      const want = vm.int(v);
      if (!pico) {
        if (want < 1 || want > 40e6) throw vm.error("ValueError", "frequency must be from 1Hz to 40MHz");
        const others = new Set([...this.pwms.values()].filter((item) => item !== p && item.hz !== want).map((item) => item.hz));
        if (others.size >= 8) throw vm.error("RuntimeError", "out of PWM timers:8");
        p.hz = want;
        this.slices.set(p.slice, { hz: want, top: 2 ** Math.min(16, Math.max(1, Math.floor(Math.log2(80e6 / want)))), tick: 0 });
        apply(p);
        return;
      }
      // As in MicroPython's own code: the smallest divider that still lets it count all the way.
      if (want <= 0) throw vm.error("ValueError", "freq too small");
      const source = this.hz * 16;
      let div = Math.max(16, Math.ceil(source / (65534 * want)));
      let top = Math.round(source / (div * want)) - 1;
      if (top > 65534) { div += 1; top = Math.round(source / (div * want)) - 1; }
      if (top < 1) throw vm.error("ValueError", "freq too large");
      if (div >= 256 * 16) throw vm.error("ValueError", "freq too small");
      const hz = source / (div * (top + 1));
      const other = [...this.pwms.values()].find((item) => item !== p && item.slice === p.slice);
      const was = this.slices.get(p.slice);
      if (other && was && Math.abs(was.hz - hz) > 0.01 * hz) use.shares ??= { a: other.n, b: p.n, hz: want, line: use.line };
      this.slices.set(p.slice, { hz, top, tick: (div / source) * 1e9, off: was?.off });
      if (p.set === "none") { for (const item of this.pwms.values()) if (item !== p && item.slice === p.slice) apply(item); } else wake(p);
    };
    /** On a Pico both outputs of a timer go on together, and pins that are the same output do the same. */
    const wake = (p: PwmData) => {
      if (!pico) { apply(p); return; }
      const slice = this.slices.get(p.slice);
      if (!slice) return;
      slice.off = false;
      for (const item of this.pwms.values()) {
        if (item !== p && item.output === p.output) [item.set, item.share, item.ns, item.flip] = [p.set, p.share, p.ns, p.flip];
        if (item.slice === p.slice) apply(item);
      }
    };
    /** Two pins that cannot differ, told to differ. */
    const compare = (p: PwmData) => {
      p.own = use.line || -1;
      const twin = pico ? [...this.pwms.values()].find((item) => item !== p && item.output === p.output && item.own) : undefined;
      if (twin && (twin.set !== p.set || Math.abs(twin.share - p.share) > 0.01 || twin.ns !== p.ns)) use.twins ??= { a: twin.n, b: p.n, line: use.line };
    };
    const start = (p: PwmData, args: Value[], kw: Map<string, Value>) => {
      const given = read(vm, args, kw, ["freq"], [ "duty_u16", "duty_ns", "invert", ...(pico ? [] : ["duty", "lightsleep"])]);
      if (!none(given.invert)) p.flip = vm.truth(given.invert);
      if (!pico && p.set === "none" && none(given.duty) && none(given.duty_u16) && none(given.duty_ns)) [p.set, p.share] = ["half", 0.5];
      if (!none(given.duty_u16)) duty(p, given.duty_u16, 65535, "duty_u16", false);
      if (!none(given.duty)) duty(p, given.duty, 1023, "duty", false);
      if (!none(given.duty_ns)) { [p.set, p.ns] = ["ns", vm.int(given.duty_ns)]; compare(p); }
      if (!none(given.freq)) speed(p, given.freq);
      else if (!pico && !this.slices.has(p.slice)) speed(p, 5000);
      else if (p.set !== "none") wake(p);
    };
    const duty = (p: PwmData, v: Value, most: number, name: string, now = true) => {
      let want = vm.int(v);
      if (want < 0 || want > most) { if (!pico) throw vm.error("ValueError", `${name} must be from 0 to ${most}`); want = want < 0 ? (want % 65536 + 65536) % 65536 : Math.min(want, 65535); }
      p.set = "share";
      p.share = want / most;
      p.ns = 0;
      compare(p);
      if (now) wake(p);
    };
    cls.make = (_, [which, ...args], kw) => {
      if (which === undefined) throw vm.error("TypeError", "function missing 1 required positional arguments");
      const n = this.place(which);
      if (chip.listens.has(n)) throw vm.error("ValueError", "invalid pin");
      if (pico && this.wireless && n === chip.led) throw vm.error("ValueError", "expecting a regular GPIO Pin");
      const gpio = chip.gpio[n];
      const slice = pico ? (gpio >> 1) & 7 : n;
      const output = pico ? gpio & 15 : n;
      let p = this.pwms.get(n);
      if (pico && p) p.flip = false;
      if (!p) {
        const twin = pico ? [...this.pwms.values()].find((item) => item.output === output) : undefined;
        p = { n, slice, output, own: 0, hz: 0, share: 0, set: "none", ns: 0, flip: false, from: 0, round: 0, up: 0, on: false, said: false, sent: 0 };
        this.pwms.set(n, p);
        const pin = this.pin(n, Pin).data;
        pin.out = false;
        this.put(n, LOW);
        // It shows at once what the other pin on the same output does.
        if (twin) { [p.set, p.share, p.ns, p.flip] = [twin.set, twin.share, twin.ns, twin.flip]; apply(p); }
      }
      start(p, args, kw);
      return new Thing(cls, p);
    };
    const add = (name: string, f: (p: PwmData, args: Value[], kw: Map<string, Value>) => Value, most = 1) => cls.d.set(name, fn(name, 1, most + 1, (_, [me, ...args], kw) => f(self(me), args, kw), 3));
    const live = (p: PwmData) => { if (this.pwms.get(p.n) === p) return; if (!pico) throw vm.error("RuntimeError", "PWM is inactive"); };
    add("init", (p, args, kw) => { live(p); start(p, args, kw); return null; }, 2);
    add("freq", (p, [v]) => { live(p); if (v !== undefined) { speed(p, v); return null; } return Math.round(this.slices.get(p.slice)?.hz ?? 0); });
    add("duty_u16", (p, [v]) => { live(p); if (v !== undefined) { duty(p, v, 65535, "duty_u16"); return null; } const slice = this.slices.get(p.slice); if (pico) return slice ? Math.floor((steps(p, slice) * 65535 + (slice.top + 1) / 2) / (slice.top + 1)) : 0; return Math.round((p.set === "ns" ? p.ns * 1e-9 * (slice?.hz ?? 0) : p.share) * 65535); });
    add("duty_ns", (p, [v]) => {
      live(p);
      const hz = this.slices.get(p.slice)?.hz ?? 0;
      if (v === undefined && pico) { const slice = this.slices.get(p.slice); return slice ? Math.round(steps(p, slice) * slice.tick) : 0; }
      if (v === undefined) return Math.round(p.set === "ns" ? p.ns : (p.share / Math.max(hz, 1)) * 1e9);
      const ns = vm.int(v);
      if (!pico && (ns < 0 || ns > Math.round(1e9 / hz))) throw vm.error("ValueError", `duty_ns must be from 0 to ${Math.round(1e9 / hz)} ns`);
      p.set = "ns";
      p.ns = Math.max(0, ns);
      p.share = 0;
      compare(p);
      wake(p);
      return null;
    });
    if (!pico) add("duty", (p, [v]) => { live(p); if (v !== undefined) { duty(p, v, 1023, "duty"); return null; } return Math.round(p.share * 1023); });
    add("deinit", (p) => {
      if (this.pwms.get(p.n) !== p && !pico) return null;
      if (pico) {
        // The whole timer stands still, and both of its pins stay as they are at this moment.
        const slice = this.slices.get(p.slice);
        if (slice) slice.off = true;
        for (const item of this.pwms.values()) if (item.slice === p.slice) { this.unset(item); item.on = false; }
        return null;
      }
      this.drop(p.n); p.on = false; p.set = "none"; this.put(p.n, LOW);
      return null;
    });
    cls.d.set("__repr__", fn("__repr__", 1, 1, (_, [me]) => { const p = self(me); return pico ? `<PWM slice=${p.slice} channel=${chip.gpio[p.n] & 1} invert=${Number(p.flip)}>` : `PWM(Pin(${chip.gpio[p.n]}), freq=${Math.round(p.hz)}, duty_u16=${Math.round(p.share * 65535)})`; }));
  }

  private adc(mod: Mod, Pin: Cls) {
    const { vm, use, chip, kind } = this;
    const pico = kind === KINDS.pico;
    const cls = new Cls("ADC", [vm.kinds.object]);
    mod.d.set("ADC", cls);
    interface Sensor { n: number; atten: number; bits: number }
    const self = (v: Value) => (vm.raw(v) as Thing<Sensor>).data;
    cls.make = (_, [which], kw) => {
      which = vm.raw(which ?? kw.get("id"));
      let n: number;
      if (pico && typeof which === "number" && which >= 0 && which <= 4) n = which === 4 ? -1 : chip.gpio.indexOf(26 + which);
      else {
        n = this.place(which);
        if (!chip.analog.has(n)) throw vm.error("ValueError", pico ? "Pin doesn't have ADC capabilities" : "invalid pin");
      }
      if (n >= 0) {
        this.drop(n);
        const pin = this.pin(n, Pin).data;
        pin.out = pin.drain = false;
        if (pico) pin.pull = 0;
        else if (!pin.pull) pin.pull = -1;
        this.show(pin);
        use.pins[n].analogLine ||= use.line || -1;
      }
      const sensor = new Thing<Sensor>(cls, { n, atten: 3, bits: 12 });
      if (!pico && kw.has("atten")) atten(sensor.data, kw.get("atten"));
      return sensor;
    };
    const atten = (s: Sensor, v: Value) => { const k = vm.int(v); if (k < 0 || k > 3) throw vm.error("ValueError", "invalid attenuation"); s.atten = k; };
    const reading = (s: Sensor) => {
      // The Pico has a thermometer inside, here in a room of 25 degrees.
      if (s.n < 0) return Math.round(((0.706 - (25 - 27) * 0.001721) / 3.3) * 4095);
      // Wi-Fi uses the second converter for itself.
      if (!pico && this.wifi?.active && SECOND.has(chip.gpio[s.n])) { this.wireless!.air.blame(this.wireless!.radio.id, "adc2", String(chip.gpio[s.n]), use.line); throw vm.error("OSError", 116); }
      const volts = this.exact(s.n);
      this.note(use.pins[s.n], s.n, true);
      if (pico) return Math.min(4095, Math.max(0, Math.floor((volts / Math.max(this.supply, 1)) * 4096)));
      const curve = CURVES[s.atten];
      if (volts <= curve[0][0]) return 0;
      for (let k = 1; k < curve.length; k += 1) if (volts <= curve[k][0]) { const [[a, x], [b, y]] = [curve[k - 1], curve[k]]; return Math.round(x + ((y - x) * (volts - a)) / (b - a)); }
      return 4095;
    };
    const add = (name: string, f: (s: Sensor, args: Value[]) => Value, cost: number) => cls.d.set(name, fn(name, 1, 2, (_, [me, ...args]) => f(self(me), args), cost));
    add("read_u16", (s) => { const raw = reading(s); return (raw << 4) | (raw >> 8); }, pico ? 4 : 45);
    if (pico) { cls.d.set("CORE_TEMP", 4); return; }
    add("read", (s) => reading(s) >> (12 - s.bits), 45);
    add("read_uv", (s) => { reading(s); const [low, high] = CLEAR[s.atten]; return Math.round(Math.min(high, Math.max(low, this.volts[s.n] = this.exact(s.n))) * 1000) * 1000; }, 60);
    add("atten", (s, [v]) => { atten(s, v); return null; }, 5);
    add("width", (s, [v]) => { const bits = vm.int(v); if (bits < 9 || bits > 12) throw vm.error("ValueError", "invalid bit-width"); s.bits = bits; return null; }, 5);
    for (const [name, v] of [["ATTN_0DB", 0], ["ATTN_2_5DB", 1], ["ATTN_6DB", 2], ["ATTN_11DB", 3], ["WIDTH_9BIT", 9], ["WIDTH_10BIT", 10], ["WIDTH_11BIT", 11], ["WIDTH_12BIT", 12]] as const) cls.d.set(name, v);
  }
}
