import { ADCMuxInputType, ADCReference, adcConfig, AVRADC, AVREEPROM, AVRIOPort, AVRSPI, AVRTimer, AVRTWI, AVRUSART, AVRWatchdog, AVRClock, clockConfig, CPU, EEPROMMemoryBackend, eepromConfig, portBConfig, portCConfig, portDConfig, spiConfig, timer0Config, timer1Config, timer2Config, twiConfig, usart0Config, watchdogConfig } from "avr8js";
import { hum } from "../circuit/models";
import type { Brain, BrainHost } from "../circuit/engine";
import { SerialEar } from "../circuit/modules/device";
import { Links } from "../circuit/modules/links";
import { NOTHING, OPS, type Op } from "./instructions";
import { RAM_BYTES, WATCHED, type UnoProgram as Program } from "./program";
import { HIGH, LOW, newUse, type PinUse, PULLS, READS, type Use } from "./use";

/**
 * The chip of an Arduino Uno (ATmega328P) running a real, compiled program, one instruction at a time, joined to a circuit.
 * avr8js does the instructions, timers and the rest of the chip; what it sees on its pins comes from the circuit.
 */

export const HZ = 16e6;
/** Below this the chip is held still, and it starts again a moment after the power is back. */
const LEAST_VOLTS = 2.7;
const START_SECONDS = 0.065;
/** A pin only reads one way for sure above and below these shares of the supply. Between them, real chips differ. */
const [SURE_LOW, SURE_HIGH] = [0.3, 0.6];
const [FALLS_AT, RISES_AT] = [0.42, 0.52];
const [FINE, COARSE] = [2e-6, 1e-4];

/** Pins 0 to 13, then A0 to A5 as 14 to 19. */
export const PINS = 20;

const decoded = new Map<number, Op>();
const decode = (opcode: number): Op => {
  let op = decoded.get(opcode);
  if (!op) decoded.set(opcode, (op = OPS.find(([is]) => is(opcode))?.[1] ?? NOTHING));
  return op;
};
const table = new WeakMap<Program, Op[]>();
const [ICALL, IJMP] = [0x9509, 0x9409];
const [SLEEP, RETI, SEI, JUMP_TO_SELF, SLEEP_BITS, UART_ON, HEAP] = [0x9588, 0x9518, 0x9478, 0xcfff, 0x53, 0xc1, "__brkval"];

export class Uno implements Brain {
  /** When the program began, in the circuit's time. */
  private from = 0;
  private cpu!: CPU;
  private ports!: AVRIOPort[];
  private adc!: AVRADC;
  private usart!: AVRUSART;
  private readonly ops: Op[];
  private readonly words = new Uint16Array(0x4000);
  private readonly states = new Uint8Array(PINS);
  private readonly level: boolean[] = Array(PINS).fill(false);
  private readonly volts = new Float64Array(PINS);
  private readonly seenAt = new Float64Array(PINS).fill(-1);
  private readonly slope = new Float64Array(PINS);
  private readonly since = new Float64Array(PINS);
  private host!: BrainHost;
  private wired: number[] = [];
  /** Wires to modules, and the pins on them that need no help from the circuit. */
  private links!: Links;
  private straight: number[] = [];
  /** The circuit has yet to be told what those pins do. */
  private untold = false;
  private aimed = Infinity;
  private readonly ear = new SerialEar(() => this.usart.baudRate, (byte) => { if (this.usart.rxEnable) this.inbox.push(byte); });
  private changed = false;
  private asleep = false;
  private powered = false;
  private goodSince = -1;
  private supply = 0;
  private heap = 0;
  private sending = 0;
  private lit = 0;
  private litFrom = -1;
  private looked = 0;
  private inbox: number[] = [];
  /** Kept through a restart, as on the real chip. */
  private readonly eeprom = new EEPROMMemoryBackend(1024);
  /** Text sent since it was last taken. */
  private said = "";
  /** Letters beyond plain English are sent as more than one byte. */
  private readonly letters = new TextDecoder();
  lost = false;
  look = 0.005;
  readonly start = START_SECONDS;
  readonly use: Use;
  /** Stops at the start of the next line of the code. */
  private stepping = false;
  stopped = false;

  constructor(private readonly program: Program) {
    new Uint8Array(this.words.buffer).fill(0xff);
    new Uint8Array(this.words.buffer).set(program.flash.subarray(0, 0x8000));
    // Working out what each word means takes a moment, so tests that run the same program again and again share it.
    this.ops = (table.get(program) ?? table.set(program, Array.from(this.words, decode)).get(program)!).slice();
    this.use = newUse(PINS, 0x4000);
    this.watch();
  }

  /** Listens in at places in the program, without changing what it does or how long that takes. */
  private watch() {
    const { program, use } = this;
    const at = (byte: number, note: (cpu: CPU) => void) => {
      const op = this.ops[byte >> 1];
      this.ops[byte >> 1] = (cpu, opcode) => { note(cpu); op(cpu, opcode); };
    };
    for (let k = 0; k < program.lines.length; k += 2) {
      const line = program.lines[k + 1];
      // A function and its first line often share a place. The last one named there is the one that is about to run.
      if (program.lines[k + 2] === program.lines[k]) continue;
      at(program.lines[k], () => {
        if (line === use.line) return;
        use.line = line;
        use.since = this.time;
        if (this.stepping) this.stopped = true;
      });
    }
    const call = (name: keyof typeof WATCHED, note: (pin: PinUse, cpu: CPU, n: number) => void) => {
      const byte = program.at[name];
      if (byte !== undefined) at(byte, (cpu) => { const n = cpu.data[24]; if (n < PINS) note(use.pins[n], cpu, n); });
    };
    if (program.at.loop !== undefined) at(program.at.loop, () => {
      use.loops += 1;
      use.lastLoop = this.time;
      // A loop() of a single line never gets to another one, but each round is a step.
      if (this.stepping) this.stopped = true;
    });
    call("pinMode", (pin, cpu) => { if (cpu.data[22] === 1) { pin.output = true; pin.outputLine ||= use.line; } else if (cpu.data[22] === 2) pin.pullup = true; });
    call("digitalWrite", (pin, cpu) => { if (cpu.data[22]) pin.wroteHigh ||= use.line || -1; else pin.wroteLow ||= use.line || -1; });
    call("digitalRead", (pin, _, n) => this.reads(pin, n, false));
    call("pulseIn", (pin, _, n) => this.reads(pin, n, false));
    call("analogWrite", (pin, cpu) => {
      const value = ((cpu.data[22] | (cpu.data[23] << 8)) << 16) >> 16;
      pin.pwmLeast = pin.pwmLine ? Math.min(pin.pwmLeast, value) : value;
      pin.pwmMost = pin.pwmLine ? Math.max(pin.pwmMost, value) : value;
      pin.pwmLine ||= use.line || -1;
    });
    call("tone", (pin) => { pin.tone ||= use.line || -1; });
    // analogRead takes 0 to 5 as well as A0 to A5.
    const analog = program.at.analogRead;
    if (analog !== undefined) at(analog, (cpu) => { const n = cpu.data[24] >= 14 ? cpu.data[24] : cpu.data[24] + 14; if (n < PINS) this.reads(use.pins[n], n, true); });
    // The servo's own place in memory comes first, then the pin.
    const arms = new Map<number, number>();
    for (const name of ["attach", "attachWide"] as const) {
      const byte = program.at[name];
      if (byte !== undefined) at(byte, (cpu) => { const n = cpu.data[22]; if (n < PINS) { use.pins[n].servo ||= use.line || -1; arms.set(cpu.data[24] | (cpu.data[25] << 8), n); } });
    }
    // Servo.write() takes 0 to 180. From 544 up it takes the number for a pulse in microseconds, and in between it goes to the end.
    // So a knob put straight into it, 0 to 1023, sweeps in the first sixth of its way, then stands still, and then starts over.
    if (program.at.turn !== undefined) at(program.at.turn, (cpu) => {
      const [n, value] = [arms.get(cpu.data[24] | (cpu.data[25] << 8)), cpu.data[22] | (cpu.data[23] << 8)];
      if (n !== undefined && value >= 200 && value < 544) { use.pins[n].noAngle = Math.max(use.pins[n].noAngle, value); use.pins[n].noAngleLine ||= use.line || -1; }
    });
    if (program.at.write !== undefined) at(program.at.write, (cpu) => { if (!(cpu.data[UART_ON] & 8)) use.unsent ||= use.line || -1; });
  }
  private reads(pin: PinUse, n: number, analog: boolean) {
    const now = this.time;
    if (analog) pin.analogLine ||= this.use.line || -1;
    else pin.readLine ||= this.use.line || -1;
    if (pin.lastRead >= 0) pin.gap = Math.max(pin.gap, now - pin.lastRead);
    pin.lastRead = now;
    pin.reads += 1;
    if (this.use.loops) pin.loopReads += 1;
    if (!analog && this.host.joined(n) && this.states[n] === READS) {
      const share = this.volts[n] / this.supply;
      if (this.seenAt[n] >= 0 && share > SURE_LOW && share < SURE_HIGH) pin.unsure += 1;
    }
  }

  get time() { return this.from + this.cpu.cycles / HZ; }

  join(host: BrainHost) {
    this.host = host;
    this.links = new Links(PINS, (n) => host.near(n), () => this.supply, 35000);
    const joined = Array.from({ length: PINS }, (_, n) => n).filter((n) => host.joined(n));
    this.straight = joined.filter((n) => this.links.direct(n));
    this.wired = joined.filter((n) => !this.links.direct(n));
    this.reset(0);
  }

  /** As it wakes up: every pin listens, and the program starts from its first instruction. */
  private reset(at: number) {
    this.from = at;
    const cpu = new CPU(this.words, RAM_BYTES);
    this.cpu = cpu;
    // Memory starts with whatever was in it. Zero would hide variables that were never set.
    let seed = 0x2545f491;
    for (let k = 0x100; k < cpu.data.length; k += 1) { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; cpu.data[k] = seed >>> 16; }
    this.asleep = false;
    this.heap = this.program.at.heap ?? 0x100;
    for (const config of [timer0Config, timer1Config, timer2Config]) new AVRTimer(cpu, config);
    this.ports = [portDConfig, portBConfig, portCConfig].map((config) => new AVRIOPort(cpu, config));
    this.ports.forEach((port, k) => {
      port.addListener(() => { this.changed = true; });
      cpu.readHooks[port.portConfig.PIN] = (address) => { this.refresh(k); return cpu.data[address]; };
    });
    this.adc = new AVRADC(cpu, adcConfig);
    this.adc.onADCRead = (input) => {
      const { adc } = this;
      const all = adc.sampleCycles;
      // The voltage is taken a moment after the start, and worked out during the rest.
      const taken = Math.round((all > 14 * adc.prescaler ? 13.5 : 1.5) * adc.prescaler);
      let value = 0;
      cpu.addClockEvent(() => {
        const volts = input.type === ADCMuxInputType.SingleEnded ? this.exact(14 + input.channel) : input.type === ADCMuxInputType.Constant ? input.voltage : input.type === ADCMuxInputType.Temperature ? 0.314 : 0;
        const against = adc.referenceVoltageType === ADCReference.Internal1V1 ? 1.1 : this.supply;
        value = Math.min(1023, Math.max(0, Math.floor((volts / against) * 1024)));
        cpu.addClockEvent(() => adc.completeADCRead(value), all - taken);
      }, taken);
    };
    this.usart = new AVRUSART(cpu, usart0Config, HZ);
    this.usart.onByteTransmit = (byte) => {
      if (!this.usart.txEnable) return;
      this.use.serial = true;
      this.use.said += 1;
      if (this.said.length < 4000) this.said += this.letters.decode(Uint8Array.of(byte), { stream: true });
      else this.lost = true;
      this.send(byte);
    };
    this.usart.onConfigurationChange = () => { this.changed = true; this.use.hears ||= this.usart.rxEnable; };
    new AVREEPROM(cpu, this.eeprom, eepromConfig);
    this.buses(cpu);
    new AVRWatchdog(cpu, watchdogConfig, new AVRClock(cpu, HZ, clockConfig));
    this.sending = 0;
    this.level.fill(false);
    this.seenAt.fill(-1);
    this.aimed = Infinity;
    this.changed = true;
  }

  /** The two buses that modules speak. A whole byte goes over at a time, and takes as long as on the real wires. */
  private buses(cpu: CPU) {
    const spi = new AVRSPI(cpu, spiConfig, HZ);
    const four = this.links.spi(13, 11, 12);
    spi.onByte = (value) => {
      if (this.changed) this.report();
      if (!four.size) this.use.spiAlone ||= this.use.line || -1;
      const turned = (byte: number) => (spi.dataOrder === "msbFirst" ? byte : Array.from({ length: 8 }, (_, k) => ((byte >> k) & 1) << (7 - k)).reduce((a, b) => a | b));
      const back = turned(four.byte(turned(value), this.time + spi.transferCycles / HZ, (8 * HZ) / spi.transferCycles));
      if (four.tooFast) this.use.spiFast ??= { ...four.tooFast, line: this.use.line || -1 };
      cpu.addClockEvent(() => spi.completeTransfer(back), spi.transferCycles);
    };
    const twi = new AVRTWI(cpu, twiConfig, HZ);
    const two = this.links.i2c(18, 19);
    const after = (bits: number, go: () => void) => cpu.addClockEvent(go, Math.round((bits * HZ) / twi.sclFrequency));
    twi.eventHandler = {
      start: () => {
        if (this.changed) this.report();
        // Held low, the chip waits for the wires to come up, for ever.
        if (!this.rests(18) || !this.rests(19)) { this.use.busLow ||= this.use.line || -1; return; }
        after(1, () => twi.completeStart());
      },
      stop: () => after(1, () => { two.stop(this.time); twi.completeStop(); }),
      connectToSlave: (address, write) => after(9, () => {
        const answered = two.start(address, !write, this.time);
        const known = this.use.asked.get(address);
        if (known) known.answered ||= answered; else this.use.asked.set(address, { line: this.use.line, answered, crossed: two.crossed.length > 0 });
        twi.completeConnect(answered);
      }),
      writeByte: (value) => after(9, () => twi.completeWrite(two.write(value, this.time))),
      readByte: () => after(9, () => twi.completeRead(two.read(this.time))),
    };
  }
  /** Is this wire high while nobody speaks? */
  private rests(n: number): boolean {
    if (!this.host.joined(n)) return this.states[n] === PULLS;
    return this.links.direct(n) ? this.links.level(n, this.states[n], this.time) ?? false : this.exact(n) > this.supply * FALLS_AT;
  }

  /** Modules change their wires at moments known beforehand. The program is told at just that moment, as it may be set to be interrupted. */
  private aim() {
    const now = this.time;
    let soon = this.ear.due;
    for (const n of this.straight) if (this.states[n] !== HIGH && this.states[n] !== LOW) soon = Math.min(soon, this.links.next(n, now));
    if (soon >= this.aimed || soon === Infinity) return;
    this.aimed = soon;
    this.cpu.addClockEvent(() => {
      if (this.aimed !== soon) return;
      this.aimed = Infinity;
      this.lookAt();
      this.ear.upTo(this.time);
      this.aim();
    }, Math.max(1, Math.ceil((soon - now) * HZ)));
  }
  private lookAt(first = 0, last = PINS - 1) {
    const now = this.time;
    for (const n of this.straight) {
      if (n < first || n > last || this.states[n] === HIGH || this.states[n] === LOW) continue;
      const high = this.links.level(n, this.states[n], now);
      const was = this.level[n];
      this.put(n, high === null ? hum(n, now) : high ? this.supply : 0);
      if (n === 0 && this.level[0] !== was) this.ear.edge(this.level[0], now);
    }
  }

  /** What Serial sends also comes out of pin 1, one bit after another. */
  private send(byte: number) {
    if (!this.host.joined(1)) return;
    const bit = HZ / this.usart.baudRate;
    const bits = (byte << 1) | (1 << (1 + this.usart.bitsPerChar));
    for (let k = 0; k < 2 + this.usart.bitsPerChar; k += 1) this.cpu.addClockEvent(() => { this.sending = (bits >> k) & 1 ? 0 : 1; this.changed = true; }, Math.round(bit * k));
  }

  private stateOf(n: number): number {
    const [port, bit] = n < 8 ? [0, n] : n < 14 ? [1, n - 8] : [2, n - 14];
    if (n === 1 && this.usart.txEnable) return this.sending ? LOW : HIGH;
    const { portConfig } = this.ports[port];
    const mask = 1 << bit;
    if (n === 0 && this.usart.rxEnable) return this.cpu.data[portConfig.PORT] & mask ? PULLS : READS;
    // pinState is 0 low, 1 high, 2 listening, 3 listening with the pull-up on.
    return [LOW, HIGH, READS, PULLS][this.ports[port].pinState(bit)];
  }

  /** Tells the circuit what the pins do now, after the circuit has caught up with this moment. */
  private report() {
    this.changed = false;
    let told = false;
    const now = this.time;
    for (let n = 0; n < PINS; n += 1) {
      const state = this.stateOf(n);
      if (state === this.states[n]) continue;
      const straight = this.links.direct(n);
      if (straight) this.untold = true;
      else if (!told && this.wired.includes(n)) { this.host.catchUp(now); told = true; }
      const [was, pin] = [this.states[n], this.use.pins[n]];
      this.states[n] = state;
      if (was === HIGH) pin.highFor += now - this.since[n];
      else if (was === LOW) pin.lowFor += now - this.since[n];
      this.since[n] = now;
      if (state === HIGH || state === LOW) {
        pin.output = true;
        if (was === HIGH || was === LOW) pin.changes += 1;
        if (state === HIGH) pin.high = true;
        else pin.low = true;
        pin.outputLine ||= this.use.line;
      } else if (state === PULLS) pin.pullup = true;
      if (straight) this.links.put(n, state, now);
      if (n === 13) { if (state === HIGH) this.litFrom = now; else if (this.litFrom >= 0) { this.lit += now - this.litFrom; this.litFrom = -1; } }
    }
    if (told) {
      this.host.tell(this.states);
      this.untold = false;
      this.seenAt.fill(-1);
    }
    if (this.straight.length) this.aim();
  }

  /** The voltage of a pin right now. A pin that is joined to nothing picks up whatever is in the air. */
  private exact(n: number): number {
    if (n >= PINS) return 0;
    if (!this.host.joined(n)) return this.states[n] === PULLS || this.states[n] === HIGH ? this.supply : this.states[n] === LOW ? 0 : hum(n, this.time);
    this.host.catchUp(this.time);
    return this.host.volts(n);
  }

  private measure(n: number, now: number) {
    const [was, before] = [this.volts[n], this.seenAt[n]];
    this.volts[n] = this.host.volts(n);
    this.slope[n] = before >= 0 && now > before ? Math.abs(this.volts[n] - was) / (now - before) : Infinity;
    this.seenAt[n] = now;
  }
  /** How long until this pin could read the other way, going by how fast it moves. */
  private patience(n: number): number {
    if (this.seenAt[n] < 0) return 0;
    if (this.slope[n] === 0) return COARSE;
    const edge = this.supply * (this.level[n] ? FALLS_AT : RISES_AT);
    return Math.min(COARSE, Math.max(FINE, (0.25 * Math.abs(edge - this.volts[n])) / this.slope[n]));
  }
  private put(n: number, volts: number) {
    const now = volts > this.supply * (this.level[n] ? FALLS_AT : RISES_AT);
    if (now === this.level[n]) return;
    this.level[n] = now;
    if (n < 8) this.ports[0].setPin(n, now);
    else if (n < 14) this.ports[1].setPin(n - 8, now);
    else this.ports[2].setPin(n - 14, now);
  }
  /** The program looks at its pins: brings those of one port up to date, no more often than what they do needs. */
  private refresh(port: number) {
    if (this.changed) this.report();
    const [first, last] = [[0, 7], [8, 13], [14, 19]][port];
    const now = this.time;
    let due = false;
    for (const n of this.wired) if (n >= first && n <= last && this.states[n] !== HIGH && this.states[n] !== LOW && now - this.seenAt[n] >= this.patience(n)) due = true;
    if (due) this.host.catchUp(now);
    if (this.straight.length) this.lookAt(first, last);
    for (let n = first; n <= last; n += 1) {
      if (this.states[n] === HIGH || this.states[n] === LOW || this.links.direct(n)) continue;
      if (!this.host.joined(n)) this.put(n, this.states[n] === PULLS ? this.supply : hum(n, now));
      else if (due) { this.measure(n, now); this.put(n, this.volts[n]); }
    }
  }

  run(until: number) {
    const { use } = this;
    this.supply = this.host.supply();
    if (this.supply < LEAST_VOLTS) {
      if (this.powered) {
        use.dips += 1;
        this.powered = false;
        this.reset(until);
        this.report();
      }
      this.goodSince = -1;
      return;
    }
    if (!this.powered) {
      if (this.goodSince < 0) this.goodSince = this.host.now();
      if (until < this.goodSince + START_SECONDS) return;
      this.powered = true;
      this.reset(this.goodSince + START_SECONDS);
      this.report();
    }
    use.lowest = Math.min(use.lowest, this.supply);
    if (this.untold) { this.untold = false; this.host.tell(this.states); }
    if (this.straight.length) { this.links.greet(this.time); this.aim(); }
    // Pins that interrupt the program are watched even while it does not look at them.
    this.watchPins(until);
    if (this.inbox.length && this.usart.rxEnable && !this.usart.rxBusy && !(this.cpu.data[0xc0] & 128)) this.usart.writeByte(this.inbox.shift()!);
    // The watchdog makes it a chip that has just woken up, so it goes on from there.
    while (this.go(Math.ceil((until - this.from) * HZ - 1e-3)));
    this.memory();
  }

  private watchPins(now: number) {
    const { data } = this.cpu;
    const armed = [data[0x68] & 4 ? data[0x6d] : 0, data[0x68] & 1 ? data[0x6b] : 0, data[0x68] & 2 ? data[0x6c] : 0];
    armed[0] |= (data[0x3d] & 3) << 2;
    this.look = this.inbox.length ? 2e-4 : 0.005;
    if (!armed[0] && !armed[1] && !armed[2]) return;
    const at = this.host.now();
    if (at > now) return;
    for (let n = 0; n < PINS; n += 1) {
      const [port, bit] = n < 8 ? [0, n] : n < 14 ? [1, n - 8] : [2, n - 14];
      if (!(armed[port] & (1 << bit)) || this.links.direct(n) || this.states[n] === HIGH || this.states[n] === LOW) continue;
      if (!this.host.joined(n)) this.put(n, this.states[n] === PULLS ? this.supply : hum(n, at));
      else { this.measure(n, at); this.put(n, this.volts[n]); }
      this.look = Math.min(this.look, Math.max(2e-5, this.host.joined(n) ? this.patience(n) : COARSE));
    }
  }

  /** True when the watchdog ended it before that time. */
  private go(to: number): boolean {
    const { cpu, ops, words, use: { ran } } = this;
    while (cpu.cycles < to && !this.stopped) {
      if (this.asleep) {
        // Nothing happens until a timer or a pin wakes it.
        const next = (cpu as unknown as { nextClockEvent: { cycles: number } | null }).nextClockEvent;
        if (cpu.nextInterrupt < 0) cpu.cycles = Math.min(to, next ? Math.max(cpu.cycles + 1, next.cycles) : to);
        else this.asleep = false;
        this.tick(false);
        if (cpu.pc === 0) return this.bite();
        if (cpu.nextInterrupt >= 0) this.asleep = false;
        if (this.changed) this.report();
        continue;
      }
      const { pc } = cpu;
      const opcode = words[pc];
      ran[pc] = 1;
      ops[pc](cpu, opcode);
      cpu.pc = (cpu.pc + 1) & 0x3fff;
      cpu.cycles += 1;
      if (cpu.pc === 0) this.crash(opcode);
      const back = cpu.pc === 0;
      if (opcode === SLEEP && cpu.data[SLEEP_BITS] & 1) {
        this.asleep = true;
        if (cpu.data[SLEEP_BITS] & 14) this.use.sleeps = true;
      }
      const due = (cpu as unknown as { nextClockEvent: { cycles: number } | null }).nextClockEvent;
      if (cpu.nextInterrupt >= 0 || (due && due.cycles <= cpu.cycles)) this.tick(opcode === RETI || opcode === SEI);
      if (cpu.pc === 0 && !back) return this.bite();
      if (this.changed) this.report();
    }
    return false;
  }
  private bite(): boolean {
    this.use.bites += 1;
    this.reset(this.time);
    this.report();
    return true;
  }

  /** Timers and interrupts. After "interrupts on" the chip always does one more instruction first. */
  private tick(hold: boolean) {
    const { cpu } = this;
    if (!hold && cpu.nextInterrupt >= 0 && cpu.interruptsEnabled) {
      cpu.tick();
      // The chip takes 4 cycles to get there; avr8js counts 2.
      cpu.cycles += 2;
      return;
    }
    if (!hold || !cpu.interruptsEnabled) return cpu.tick();
    cpu.data[95] &= 127;
    cpu.tick();
    cpu.data[95] |= 128;
  }

  /** Back at the first instruction without a reset. A jump to it is made on purpose; a return to it means the program has lost its way. */
  private crash(opcode: number) {
    if (this.cpu.cycles < 10) return;
    if (opcode === ICALL || opcode === IJMP || (opcode & 0xfe0c) === 0x940c || (opcode & 0xf000) === 0xc000) this.use.restarts += 1;
    else this.use.crashes += 1;
  }
  private memory() {
    const { cpu, program } = this;
    const at = program.at[HEAP];
    const top = at === undefined ? 0 : cpu.data[at] | (cpu.data[at + 1] << 8);
    const sp = cpu.dataView.getUint16(93, true);
    if (this.use.loops + this.use.line > 0 && sp <= Math.max(this.heap, top >= 0x100 && top < 0x900 ? top : 0)) this.use.full = true;
  }

  /** What it did, up to now. */
  finish(): Use {
    this.use.endless = this.powered && this.words[this.cpu.pc] === JUMP_TO_SELF;
    this.use.pins.forEach((pin, n) => {
      pin.state = this.states[n];
      if (pin.state === HIGH) pin.highFor += this.time - this.since[n];
      else if (pin.state === LOW) pin.lowFor += this.time - this.since[n];
      this.since[n] = this.time;
    });
    return this.use;
  }

  /** Text typed in the message window. */
  type(text: string) { this.inbox.push(...new TextEncoder().encode(text).subarray(0, 1000)); }
  /** What was sent since the last time. */
  hear(): string {
    const { said } = this;
    this.said = "";
    return said;
  }
  get baud() { return this.usart.txEnable ? this.usart.baudRate : 0; }
  /** How much of the time since the last look the board's own light, on pin 13, was lit. */
  glow(): number {
    const now = Math.max(this.time, this.looked);
    if (this.litFrom >= 0) { this.lit += now - this.litFrom; this.litFrom = now; }
    const share = now > this.looked ? Math.min(1, this.lit / (now - this.looked)) : 0;
    this.lit = 0;
    this.looked = now;
    return share;
  }
  /** Goes on until the code gets to another line. */
  step() { this.stepping = true; this.stopped = false; }
  free() { this.stepping = false; this.stopped = false; }
}

/** Has every instruction of the code itself run? Then nothing it can do is still waiting to be seen. */
export function ranAll({ flash, own }: Program, ran: Uint8Array): boolean {
  for (let k = 0; k < own.length; k += 2) for (let at = own[k]; at < own[k + 1]; at += 2) {
    if (!ran[at >> 1]) return false;
    const opcode = flash[at] | (flash[at + 1] << 8);
    // Jumps, calls and memory by address take two words.
    if ((opcode & 0xfe0c) === 0x940c || (opcode & 0xfc0f) === 0x9000) at += 2;
  }
  return own.length > 0;
}
