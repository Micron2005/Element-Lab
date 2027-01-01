import type { Running } from "../engine";
import { HIGH, LOW, PULLS, PULLS_DOWN } from "../../code/use";
import { isShifter, type Shift } from "./levels";
import type { Device, I2cTalk, Module, SpiTalk } from "./device";

/** Something on the same wire as a pin of a board. */
export interface Near {
  run: Running;
  pin: number;
  /** A resistor of this many ohms sits in between. */
  ohms: number;
  /** For a resistor on the wire: volts at its other end. */
  far?: () => number;
  /** It is on the other side of a level shifter, at this pin of it. */
  via?: Via;
  /** It has no minus in common with the board, so neither can tell what the other says. */
  apart?: true;
}
interface Via { shift: Shift; pin: number }
export const isModule = (run: Running): run is Module => "device" in run;

interface End { module: Module; pin: string; listens: boolean; talks: boolean; via?: Via }
interface Wire { ends: End[]; pulls: { ohms: number; volts: () => number }[] }

/** Volts that surely count as high for this module. Below them it often works all the same, but no maker promises it. */
export const surely = (module: Module) => module.spec.sure?.(module.volts()) ?? 0.7 * Math.min(module.volts(), module.spec.logic ?? Infinity);

/**
 * The wires from one board to modules, and what is said over them. A wire with only the board, modules and resistors on it is
 * followed edge by edge, at the exact moment. On any other the circuit works out the volts, as for every other part.
 */
export class Links {
  private readonly wires: (Wire | null)[];
  private readonly near: Near[][];
  constructor(count: number, near: (pin: number) => Near[], private readonly supply: () => number, /** Ohms of the weak resistors inside the board's pins. */ private readonly pull: number) {
    this.near = Array.from({ length: count }, (_, n) => near(n));
    this.wires = this.near.map((list) => {
      if (!list.some(({ run }) => isModule(run))) return null;
      // A resistor too strong for the one wire of a probe is told as that (module.pullStrong). What is said over it is followed as if it were right: pulse by pulse it would take half a minute.
      const shared = list.some(({ run, pin }) => isModule(run) && run.spec.pins[pin] === "dq");
      const wire: Wire = { ends: [], pulls: [] };
      for (const { run, pin, ohms, far, via, apart } of list) {
        if (apart) return null;
        if (isShifter(run)) { wire.pulls.push({ ohms: run.shift.holds, volts: () => run.shift.high(pin) }); continue; }
        if (far) { if (ohms < 900 && !shared) { if (via || !list.some((other) => other.ohms === ohms && !other.far && isModule(other.run))) return null; } else wire.pulls.push({ ohms, volts: far }); continue; }
        if (!isModule(run)) return null;
        const name = run.spec.pins[pin];
        const [listens, talks] = [run.spec.ins.includes(name), run.spec.outs?.includes(name) ?? false];
        // Behind a resistor, only what listens is as good as joined.
        if ((!listens && !talks) || (ohms && talks)) return null;
        // Only one that passes on lows can carry a wire that both ends talk over.
        if (via && !via.shift.soft && listens && talks) return null;
        wire.ends.push({ module: run, pin: name, listens, talks, via });
        if (run.spec.pulls?.[name]) wire.pulls.push({ ohms: run.spec.pulls[name] + ohms, volts: () => Math.min(run.volts(), run.spec.logic ?? Infinity) });
      }
      for (const { module, pin } of wire.ends) module.handled.add(pin);
      return wire;
    });
  }
  /** This pin is followed here, edge by edge. */
  direct(n: number) { return this.wires[n] !== undefined && this.wires[n] !== null; }
  get any() { return this.wires.some(Boolean); }

  private readonly states: number[] = [];
  private readonly starts = new Map<Module, number>();
  /** A module that has just come on is told how its wires stand. */
  greet(t: number) {
    this.wires.forEach((wire) => wire?.ends.forEach(({ module }) => {
      if (!module.awake() || this.starts.get(module) === module.starts()) return;
      this.starts.set(module, module.starts());
      this.levels.delete(module.device);
      this.wires.forEach((other, n) => { if (other?.ends.some((end) => end.module === module)) this.put(n, this.states[n] ?? 0, t); });
    }));
  }
  /** The board does something else with a pin. */
  put(n: number, state: number, t: number) {
    this.states[n] = state;
    const wire = this.wires[n];
    if (!wire) return;
    const level = state === HIGH ? true : state === LOW ? false : this.held(n, state) ?? false;
    for (const { module, pin, listens, via } of wire.ends) if (listens && module.awake()) {
      const volts = via ? via.shift.high(via.pin) : this.supply();
      // Without power on both sides, what is behind a level shifter stays as its resistors hold it.
      const high = via && !via.shift.works() ? via.shift.soft : level;
      this.tell(module, pin, high && (state !== HIGH || volts > 0.55 * Math.min(module.volts(), module.spec.logic ?? Infinity)), t + (high && via ? via.shift.late(via.pin) : 0));
    }
  }
  private readonly told = new Map<Device, number>();
  private readonly levels = new Map<Device, Record<string, boolean>>();
  private tell(module: Module, pin: string, high: boolean, t: number) {
    let known = this.levels.get(module.device);
    if (!known) this.levels.set(module.device, (known = {}));
    if (known[pin] === high) return;
    known[pin] = high;
    // What comes late through a level shifter may not overtake what came before.
    const last = this.told.get(module.device) ?? 0;
    this.told.set(module.device, Math.max(t, last));
    module.device.edge?.(pin, high, Math.max(t, last));
  }

  /** Whether a pin that listens is high now. Null: nothing holds it either way. */
  level(n: number, state: number, t: number): boolean | null {
    const wire = this.wires[n]!;
    let high = false;
    for (const { module, pin, talks, via } of wire.ends) {
      const now = talks && module.awake() && (!via || via.shift.works()) ? module.device.drives?.(pin, t) ?? null : null;
      if (now === 0) return false;
      if (now === 1) high = true;
    }
    return high ? true : this.held(n, state);
  }
  /** Whether resistors hold the wire high while nobody does anything with it. */
  private held(n: number, state: number): boolean | null {
    const wire = this.wires[n]!;
    let [g, gv] = [0, 0];
    for (const { ohms, volts } of wire.pulls) { g += 1 / ohms; gv += volts() / ohms; }
    if (state === PULLS) { g += 1 / this.pull; gv += this.supply() / this.pull; } else if (state === PULLS_DOWN) g += 1 / this.pull;
    return g ? gv / g > 0.5 * this.supply() : null;
  }
  /** When a module next changes this wire. */
  next(n: number, t: number): number {
    let soon = Infinity;
    for (const { module, talks } of this.wires[n]?.ends ?? []) if (talks && module.awake() && module.device.next) soon = Math.min(soon, module.device.next(t));
    return soon;
  }

  /** All that hangs on these two wires and speaks the two-wire bus. */
  i2c(sda: number, scl: number): I2cBus { return new I2cBus(this.speak(sda, scl, "i2c") as I2cEnd[], this.speak(scl, sda, "i2c") as I2cEnd[]); }
  private speak(a: number, b: number, how: "i2c"): I2cEnd[] {
    const on = (n: number, run: Module, pin: string) => this.near[n]?.some((near) => near.run === run && !near.apart && !near.far && near.ohms <= 2200 && (!near.via || (near.via.shift.soft && near.via.shift.works())) && run.spec.pins[near.pin] === pin);
    const seen = new Set<Module>();
    for (const near of this.near[a] ?? []) if (isModule(near.run) && near.run.device[how]) seen.add(near.run);
    return [...seen].flatMap((module) => { const { sda, scl, talk } = module.device.i2c!; return on(a, module, sda) && on(b, module, scl) ? [{ module, talk }] : []; });
  }
  spi(sck: number, mosi: number, miso: number): SpiBus {
    const list: SpiEnd[] = [];
    for (const { run } of this.near[sck] ?? []) {
      if (!isModule(run) || !run.device.spi || list.some((end) => end.module === run)) continue;
      const { talk, ...pins } = run.device.spi;
      const on = (n: number, pin?: string) => (pin === undefined ? undefined : this.near[n]?.find((near) => near.run === run && !near.apart && !near.far && near.ohms <= 2200 && run.spec.pins[near.pin] === pin));
      const clock = on(sck, pins.sck);
      const [hears, says] = [on(mosi, pins.mosi), on(miso, pins.miso)];
      const vias = [clock, hears, says].flatMap((near) => (near?.via ? [near.via] : []));
      // The clock has to get up and down again in each half of its beat.
      const hz = () => Math.min(...vias.map(({ shift, pin }) => (shift.works() ? 0.5 / Math.max(1e-9, shift.late(pin)) : 0)));
      if (clock) list.push({ module: run, talk, hears: !!hears, says: !!says, hz });
    }
    return new SpiBus(list);
  }
}

interface I2cEnd { module: Module; talk: I2cTalk }
interface SpiEnd { module: Module; talk: SpiTalk; hears: boolean; says: boolean; /** The fastest clock that gets through to it. */ hz: () => number }

/** One conversation after another over two wires. */
export class I2cBus {
  private spoken: I2cTalk[] = [];
  /** `crossed` are modules whose two wires are swapped. */
  constructor(private readonly ends: I2cEnd[], readonly crossed: I2cEnd[] = []) {}
  get size() { return this.ends.length; }
  start(address: number, reading: boolean, t: number): boolean {
    this.spoken = this.ends.flatMap(({ module, talk }) => (module.awake() && talk.answers(address) && talk.start(address, reading, t) ? [talk] : []));
    return this.spoken.length > 0;
  }
  write(byte: number, t: number): boolean { return this.spoken.map((talk) => talk.write(byte, t)).some(Boolean); }
  /** When two answer at once, a low of either wins. */
  read(t: number): number { return this.spoken.reduce((byte, talk) => byte & talk.read(t), 0xff); }
  stop(t: number) { for (const talk of this.spoken) talk.stop(t); this.spoken = []; }
}
export class SpiBus {
  /** A level shifter on the way could not follow this clock. */
  tooFast: { hz: number; most: number } | null = null;
  constructor(private readonly ends: SpiEnd[]) {}
  get size() { return this.ends.length; }
  /** A wire that nobody drives mostly reads high. */
  byte(value: number, t: number, hz: number): number {
    let back = 0xff;
    for (const { module, talk, hears, says, hz: most } of this.ends) {
      if (!module.awake()) continue;
      if (hz > most()) { this.tooFast = { hz, most: most() }; continue; }
      const answer = talk.byte(hears ? value : 0xff, t);
      if (answer !== null && says) back &= answer;
    }
    return back;
  }
}
