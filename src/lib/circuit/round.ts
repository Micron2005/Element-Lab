import type { Coded } from "../code/brains";
import { Micro } from "../python/machine";
import { Uno } from "../code/uno";
import { ROOM_C, type Brain, type Peak, type Sim } from "./engine";

/**
 * One whole round of what a program does, for what only an average over all of it can tell: how long a battery lasts, and how hot a part gets that
 * works for five seconds and then rests for ten minutes. Nobody waits ten minutes for that. While a program only waits and the circuit has come to
 * rest, the rest of the wait goes by at once, and what flowed just then is counted for as long as that wait would have lasted.
 */

/** Lets the time a program waits for go by. Nothing else is changed: its timers, its pulses and the circuit go on as they were. */
interface Skip {
  /** Seconds left of the wait it is in. Nothing when it is not waiting, or when that cannot be told. */
  left: () => number;
  /** Takes about so many seconds off that wait, and says how many. */
  skip: (seconds: number) => number;
  /** Its clock jumps ahead, for a program that only looks at the time again and again. Says how far. */
  jump: (seconds: number) => number;
  /** Seconds until one of its own timers calls something. */
  rings: () => number;
  /** Times it woke up from a sleep that starts it over. */
  woken: () => number;
}
const NO_SKIP: Skip = { left: () => 0, skip: () => 0, jump: () => 0, rings: () => Infinity, woken: () => 0 };

interface Insides { ops: ((cpu: { data: Uint8Array; cycles: number }, opcode: number) => void)[]; words: Uint16Array; cpu: { data: Uint8Array; cycles: number }; program: { at: Record<string, number | undefined> } }
/** delay() as the Arduino core is compiled: the milliseconds left are in r12 to r15 and the microseconds it started at in r8 to r11. A null is an address that differs. */
const DELAY = [0x928f, 0x929f, 0x92af, 0x92bf, 0x92cf, 0x92df, 0x92ef, 0x92ff, 0x016b, 0x017c, 0x940e, null, 0x014b, 0x015c, 0x14c1, 0x04d1, 0x04e1, 0x04f1, null, 0x940e, null, 0x940e, null, 0x1968, 0x0979, 0x098a, 0x099b, 0x3e68, 0x4073];
/** Where in it the next millisecond begins, and where the address of micros() is. */
const [DELAY_HEAD, MICROS_AT] = [14, 11];
/** millis(): it reads its four bytes with interrupts off. */
const MILLIS = [0xb72f, 0x94f8, 0x9160, null, 0x9170, null, 0x9180, null, 0x9190, null, 0xbf2f, 0x9508];
const find = (words: Uint16Array, shape: (number | null)[]) => { for (let k = 0; k + shape.length < words.length; k += 1) if (shape.every((word, n) => word === null || words[k + n] === word)) return k; return -1; };
const get4 = (data: Uint8Array, at: number) => (data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24)) >>> 0;
const put4 = (data: Uint8Array, at: number, n: number) => { for (let k = 0; k < 4; k += 1) data[at + k] = (n >>> (8 * k)) & 255; };
/** The Uno counts time in steps of 1.024 ms, and 125 of those are 128 ms to the microsecond. */
const [STEP_MS, WHOLE_MS, WHOLE_STEPS] = [1.024, 128, 125];

function unoSkip(brain: Uno): Skip {
  const chip = brain as unknown as Insides;
  const delay = find(chip.words, DELAY);
  const micros = delay < 0 ? -1 : chip.words[delay + MICROS_AT];
  const millis = find(chip.words, MILLIS);
  // micros() reads how often its timer ran over, millis() the milliseconds that were worked out from it.
  const over = micros >= 0 && chip.words[micros + 2] === 0x9180 ? chip.words[micros + 3] : -1;
  const ms = millis < 0 ? -1 : chip.words[millis + 3];
  const ahead = (steps: number, by: number) => { const { data } = chip.cpu; if (over >= 0) put4(data, over, get4(data, over) + steps); if (ms >= 0) put4(data, ms, get4(data, ms) + by); };
  let [rest, seen, take, jump] = [0, -1, 0, 0];
  const at = (word: number, go: () => void) => { const op = chip.ops[word]; chip.ops[word] = (cpu, opcode) => { go(); op(cpu, opcode); }; };
  if (delay >= 0 && over >= 0) at(delay + DELAY_HEAD, () => {
    const { data } = chip.cpu;
    if (take) {
      const by = Math.min(take, Math.floor(get4(data, 12) / WHOLE_MS) * WHOLE_MS);
      put4(data, 12, get4(data, 12) - by);
      put4(data, 8, get4(data, 8) + by * 1000);
      ahead((by / WHOLE_MS) * WHOLE_STEPS, by);
      take = 0;
    }
    [rest, seen] = [get4(data, 12) / 1000, chip.cpu.cycles];
  });
  const leap = () => { if (jump) { const steps = Math.round(jump / STEP_MS); ahead(steps, Math.round(steps * STEP_MS)); jump = 0; } };
  const places = [chip.program.at.loop === undefined ? -1 : chip.program.at.loop >> 1, millis, micros].filter((word) => word >= 0);
  for (const word of new Set(places)) at(word, leap);
  return {
    // It gets there again within microseconds, so one that was not there for a millisecond has left.
    left: () => (seen >= 0 && !take && chip.cpu.cycles - seen < 16000 && chip.cpu.cycles >= seen ? rest : 0),
    skip: (seconds) => { take = Math.max(0, Math.floor((seconds * 1000) / WHOLE_MS) * WHOLE_MS); return take / 1000; },
    // Not again before the program has looked at the clock, or it would go too far.
    jump: (seconds) => { if (jump || (over < 0 && ms < 0)) return 0; const steps = Math.round((seconds * 1000) / STEP_MS); jump += steps * STEP_MS; return (steps * STEP_MS) / 1000; },
    rings: () => Infinity,
    woken: () => 0,
  };
}

interface Ring { every: number; from: number; until: number }
interface Snake { vm: { wait: { until: number; ready?: unknown; step?: unknown } | null; time: number }; events: Map<unknown, { at: number }>; from: number; wakes: number; powered: boolean; plan: () => void }
function microSkip(brain: Micro): Skip {
  const board = brain as unknown as Snake;
  /** What its Timers call comes sooner too. Its pulses go on as they were. */
  const timers = () => [...board.events].flatMap(([key, event]) => (typeof (key as Partial<Ring> | null)?.every === "number" ? [{ ring: key as Ring, event }] : []));
  const room = (until: number) => Math.min(until, ...timers().map(({ event }) => event.at)) - board.vm.time;
  const sooner = (by: number) => {
    for (const { ring, event } of timers()) { event.at -= by; ring.from -= by; ring.until -= by; }
    board.from -= by;
    board.plan();
  };
  let [woken, last, jumped] = [0, 0, -1];
  return {
    left: () => {
      const { wait, time } = board.vm;
      // In a deep sleep it is off until it starts over.
      if (board.powered && Number.isFinite(board.wakes) && board.wakes > time) return board.wakes - time;
      return wait && !wait.step && Number.isFinite(wait.until) ? Math.max(0, room(wait.until)) : 0;
    },
    skip: (seconds) => {
      const { wait, time } = board.vm;
      if (board.wakes > time) { board.wakes -= seconds; board.from -= seconds; last -= seconds; return seconds; }
      wait!.until -= seconds;
      sooner(seconds);
      return seconds;
    },
    jump: (seconds) => { if (brain.use.loops === jumped) return 0; const by = Math.min(seconds, room(Infinity) - 1e-3); if (!(by > 0)) return 0; jumped = brain.use.loops; sooner(by); return by; },
    rings: () => room(Infinity),
    woken: () => { if (Number.isFinite(board.wakes) && board.wakes > last + 1e-9) { if (last) woken += 1; last = board.wakes; } return woken; },
  };
}
const skipOf = (brain: Coded): Skip => {
  const skip = bare(brain);
  // One that has come to its end is never the one to wait for.
  const over = () => brain.use.ended || brain.use.endless;
  return { left: () => (over() ? Infinity : skip.left()), skip: (seconds) => (over() ? seconds : skip.skip(seconds)), jump: (seconds) => (over() ? seconds : skip.jump(seconds)), rings: () => (over() ? Infinity : skip.rings()), woken: skip.woken };
};
const bare = (brain: Brain): Skip => (brain instanceof Uno ? unoSkip(brain) : brain instanceof Micro && !(brain as unknown as { wireless?: unknown }).wireless ? microSkip(brain) : NO_SKIP);

/** What a battery goes through. */
export interface Course { lead: [number, number][]; round: [number, number][] }
/** What a whole round came to. */
export interface Round {
  /** How long one takes. Nothing when it goes on the same for ever. */
  seconds: number;
  /** Average amps out of the first pin of each part. */
  amps: (id: string) => number;
  /** The same piece by piece, as seconds and amps in them: `lead` is what comes once, before the round that is then gone through again and again. */
  steps: (id: string) => Course;
  /** What all supplies with these volts give, and what each part gives off, when it is at its hottest in something that takes so many seconds to warm up. */
  busiest: (lasts: number, volts: Map<string, number>) => { watts: number; parts: Map<string, number> };
  watts: (id: string) => number;
  /** The hottest a part gets when this goes on and on. */
  temp: (id: string) => number | null;
  /** The most that a limit which warms something comes to then, as a share of what it stands. */
  warm: (id: string, peak: Peak) => number;
  /**
   * Z17-22: the seconds in which a part drew current before the round began and none within the round itself, such as a valve
   * pulled open once in `setup()`. 0 where it also works within the round, or did nothing before it.
   */
  onlyAtStart: (id: string) => number;
  /**
   * Z17-30: how many rounds of the program `seconds` covers, where the figures are the average over several of them because
   * the circuit was still settling at the start. One, or nothing, where `seconds` is one round of the program itself.
   */
  loops?: number;
}

/** Hours until a battery is flat that goes through such rounds from the start. `share` is the part of it that an hour at so many amps takes, and `has` what there is. */
export function through(steps: readonly [number, number][], share: (amps: number) => number, has: number, /** What comes once, before the first of them. */ lead: readonly [number, number][] = []): number {
  let before = 0;
  for (const [seconds, amps] of lead) {
    const takes = (seconds / 3600) * share(amps);
    if (takes > 0 && takes >= has) return before + has / share(amps);
    has -= takes;
    before += seconds / 3600;
  }
  const each = steps.map(([seconds, amps]) => (seconds / 3600) * share(amps));
  const round = each.reduce((sum, item) => sum + item, 0);
  if (!(round > 0)) return Infinity;
  // The last of them is gone through step by step, also where it comes out even: it is flat with the last of the work, and not with the rest after it.
  const whole = Math.max(0, Math.ceil(has / round - 1e-9) - 1);
  let hours = before + whole * steps.reduce((sum, [seconds]) => sum + seconds / 3600, 0);
  let left = has - whole * round;
  for (const [k, [seconds, amps]] of steps.entries()) {
    if (each[k] >= left) return hours + (each[k] > 0 ? left / share(amps) : 0);
    left -= each[k];
    hours += seconds / 3600;
  }
  return hours;
}

/**
 * The same, but only where the order matters: when something that lasts as long as a good part of it goes on. Null where the average says it as well or better.
 * A battery that gives a second of work at a time is used up by the average of it, and not as if it worked all the time.
 */
export function inOrder({ lead, round }: Course, share: (amps: number) => number, has: number): number | null {
  const [before, each] = [lead, round].map((steps) => steps.reduce((sum, [seconds]) => sum + seconds / 3600, 0));
  if (before + each < 1 / 60) return null;
  const hours = through(round, share, has, lead);
  return Number.isFinite(hours) && Math.max(before, round.length > 1 ? each : 0) > hours / 4 ? hours : null;
}

/** A stretch in which everything flowed as it did, on average. */
interface Piece { dt: number; rates: Map<string, number> }
/** It has come to rest when what flows stays the same to within half a percent for so long. Some modules take most of a second to answer. */
const [STILL, STILL_MODULE, SAME, SAME_AMPS] = [0.4, 0.8, 0.005, 5e-5];
/** Where it has been at rest before just like this, a moment is enough. */
const STILL_AGAIN = 0.08;
/** Of a wait, this much is always left, so that it ends by itself. */
const LEAVES = 0.05;
/** A clock that jumps ahead goes too far by this share of the quiet before it, at most. */
const CREEP = 0.04;
/** Something that did nothing for more than a day is taken to do nothing. */
const DAY = 90000;
/** Two rounds are alike when they take as long and use as much, to within this. */
const ALIKE = 0.05;
/** Rounds this short say nothing about what the program does in the end: it only looks at the clock or at its pins. */
const SHORT = 0.25;
const MOST_ROUNDS = 12;
/** Words with which a program lets chance have a say. */
const CHANCE = /\b(?:random|randint|randrange|uniform|urandom|getrandbits|rand|choices?|shuffle|sample|gauss|triangular|normalvariate)\s*\(/;
/** With chance in a program, so many looks at it have to say the same to within this, as the spread of their average. */
const [LOOKS, SPREAD] = [8, 0.05];
/** So many seconds are really followed for it at most, the ones that went by at once not counted. For an Uno that is some three seconds of work, and Python takes far less. */
const [MOST_S, MOST_S_UNO] = [60, 15];

/** Does as much flow in every part as did then? */
const like = (rates: Map<string, number>, was: Map<string, number>) => { for (const [key, rate] of rates) if (key.endsWith("|q") && Math.abs(rate - (was.get(key) ?? 0)) > SAME * Math.abs(rate) + SAME_AMPS) return false; return true; };

export class Rounds {
  private readonly pieces: Piece[] = [];
  private total = 0;
  /** Where a round of a program began: after how many pieces. */
  private readonly starts: number[] = [];
  private readonly skips: Skip[];
  /** Z17-30: beside each piece, what every output pin had done up to it. See `highs`. */
  private readonly drives: number[][] = [];
  private sums = new Map<string, number>();
  private at: number;
  private loops = 0;
  private woken = 0;
  private still = 0;
  /** When in that stillness a wait that is worth the name was last going on. */
  private waited = 0;
  private quiet = 0;
  private calm: Map<string, number> | null = null;
  /** What flowed each time it had come to rest. One of these again needs no long look. */
  private readonly rests: Map<string, number>[] = [];
  /** It goes round many times in a moment, so its rounds say nothing. */
  private fast = false;
  private readonly clocked: boolean;
  /** Chance has a say in how long things take or how strong they are. */
  private readonly chance: boolean;
  /**
   * Z17-16: the longest jump ahead that is safe, in seconds. Where the program times its work by the clock within a round of
   * its own, as `millis() % 60000 < 2000` does, a jump could land past the whole window in which it works, and the battery
   * would be told to last far longer than it does. A two-hundredth of that round is short enough for any window worth the name.
   */
  private readonly window: number;

  /** `codes` are the programs, and `slow` says that there are modules which need a moment to answer. */
  constructor(private readonly sim: Sim, private readonly brains: Map<string, Coded>, codes: string[], private readonly slow: boolean) {
    this.skips = [...brains.values()].map(skipOf);
    this.at = sim.t;
    this.sums = sim.sums();
    this.chance = codes.some((code) => CHANCE.test(code));
    this.clocked = codes.some((code) => /\b(?:millis|micros|ticks_\w+|time|time_ns|RTC|datetime|localtime|now)\s*\(/.test(code));
    this.window = Math.min(...codes.flatMap((code) => [...code.matchAll(/\b(millis|micros|ticks_ms|ticks_us)\s*\(\s*\)\s*%\s*(\d+)/g)]
      .map(([, clocked, much]) => Number(much) / (clocked === "micros" || clocked === "ticks_us" ? 1e6 : 1e3) / 200)));
  }

  /** Takes down what happened since the last time. To be called after every stretch the circuit ran. */
  note() {
    const { sim } = this;
    const dt = sim.t - this.at;
    if (dt <= 1e-9) return;
    const now = sim.sums();
    const rates = new Map<string, number>();
    for (const [key, sum] of now) rates.set(key, (sum - (this.sums.get(key) ?? 0)) / dt);
    const loops = Math.min(...[...this.brains.values()].map((brain) => brain.use.loops));
    const woken = this.skips.reduce((sum, skip) => sum + skip.woken(), 0);
    if (loops === this.loops + 1 || woken > this.woken) {
      const slowest = [...this.brains.values()].reduce((a, b) => (b.use.loops < a.use.loops ? b : a));
      const first = loops > this.loops ? Math.min(dt, Math.max(0, slowest.use.lastLoop - this.at)) : dt;
      if (first > 0) this.add(first, rates);
      this.starts.push(this.pieces.length);
      if (dt > first) this.add(dt - first, rates);
    } else {
      // More than one in such a short time: it goes round and round.
      if (loops > this.loops) { this.starts.length = 0; this.fast = true; }
      this.add(dt, rates);
    }
    [this.loops, this.woken, this.sums, this.at] = [loops, woken, now, sim.t];
    if (this.calm && like(rates, this.calm)) { this.still += dt; this.quiet += dt; } else { this.still = 0; this.quiet = 0; this.calm = rates; }
    // A wait of a few milliseconds is how a program goes round and round, not something it waits for.
    if (this.skips.some((skip) => { const left = skip.left(); return left > 2 * LEAVES && left < Infinity; })) this.waited = this.still;
    else this.waited = Math.min(this.waited, this.still);
  }
  private add(dt: number, rates: Map<string, number>) { this.pieces.push({ dt, rates }); this.drives.push(this.highs()); this.total += dt; }
  /** For every output pin of every board, the seconds it has been high and the times it has changed, up to now. */
  private highs(): number[] { return [...this.brains.values()].flatMap(({ use }) => use.pins.map((pin) => pin.highFor + pin.changes)); }
  /**
   * Z17-30: is everything the program did in the loops before this piece done again within the window that follows it? Only
   * then may that start be left out of the round. A valve opened once an hour is high in those first loops and in none of the
   * later ones, and leaving them out would give the hours of a circuit that never opens it, so it is asked pin by pin.
   * What happened before the first loop began is `setup()`, which runs once whatever the hours are, and is not counted here.
   */
  private covered(at: number, since: number): boolean {
    const [base, start, end] = [this.drives[since], this.drives[at], this.drives[this.drives.length - 1]];
    if (base === undefined || start === undefined || end === undefined) return false;
    return start.every((was, k) => was - base[k] <= 1e-9 || end[k] - was > 1e-9);
  }

  /** Goes on until a whole round has been seen, for no longer than until `end`. `run` lets the circuit run on for a moment; `done` says that every output has worked. */
  follow(run: (seconds: number) => boolean, end: () => boolean, done: () => boolean, known: () => { reads: boolean; sure: boolean }): Round | null {
    const from = this.sim.t;
    const most = [...this.brains.values()].some((brain) => brain instanceof Uno) ? MOST_S_UNO : MOST_S;
    for (let n = 1; ; n += 1) {
      if (n % 5 === 1) {
        const { sure, reads } = known();
        const steady = this.steady(sure);
        // Where a part of the code has not run yet, and something has never come on, what comes next may be just that. What hangs on a sensor is another matter.
        const all = sure || reads || done();
        if (steady && all) return this.round(this.pieces.length - 1, this.pieces.length, 0);
        const found = this.find(sure);
        if (found && all) return this.round(found[0], found[1]);
      }
      if (end() || this.sim.t - from > most || this.sim.breaks.length) break;
      const long = this.slow ? STILL_MODULE : STILL;
      const rest = this.still >= long || (!this.slow && this.still >= STILL_AGAIN && this.rests.some((was) => like(this.calm!, was)));
      if (this.still >= long && this.rests.length < 20 && !this.rests.some((was) => like(this.calm!, was))) this.rests.push(this.calm!);
      const left = rest ? Math.min(...this.skips.map((skip) => skip.left())) : 0;
      let creeps = false;
      const rings = rest && !this.clocked && this.quiet > 1 ? Math.min(...this.skips.map((skip) => skip.rings())) : Infinity;
      if (rings > 2 * LEAVES && rings < Infinity && rings > left) {
        // Only its own timer can do something next, and when that is, is known.
        const by = Math.min(...this.skips.map((skip) => skip.jump(rings - LEAVES)));
        if (by > 0) { this.add(by, this.calm!); this.quiet += by; }
      } else if (left > 2 * LEAVES && left < Infinity) {
        const by = Math.min(...this.skips.map((skip) => skip.skip(left - LEAVES)));
        if (by > 0) { this.add(by, this.calm!); this.quiet += by; this.still = 0; }
      } else if (rest && this.clocked && this.quiet < DAY) {
        const by = Math.min(...this.skips.map((skip) => skip.jump(Math.min(CREEP * this.quiet, this.window))));
        if (by > 0) { this.add(by, this.calm!); this.quiet += by; creeps = true; }
      }
      if (!run(creeps ? 0.004 : 0.04)) return null;
      this.note();
    }
    // No two rounds were alike, as where chance or a sensor has a say. When the first half of them took as much as the second, the average still holds.
    if (this.chance && !this.clocked && this.loops >= 7) { const { sure, reads } = known(); if ((sure || reads || done()) && this.even()) return this.round(0, this.pieces.length); }
    const marks = this.fast ? this.onsets() : this.starts;
    if (marks.length < 7) return null;
    const { sure, reads } = known();
    if (!sure && !reads && !done()) return null;
    /** Does it take as much over the first half of these loops as over the second? Then the average over them is the round. */
    const settled = (from: number, to: number) => {
      const middle = from + ((to - from) >> 1);
      const [a, b] = [this.mean(marks[from], marks[middle]), this.mean(marks[middle], marks[to])];
      return Math.abs(a.power - b.power) <= ALIKE * Math.max(a.power, b.power);
    };
    const over = marks.length - 1;
    if (settled(0, over)) return this.round(marks[0], marks[over]);
    /**
     * Z17-30: a coil or a big capacitor takes the first loops to settle, and draws more while it does. A light that blinks beside
     * an idle solenoid took 44 mW over the first quarter of its loops and 31.8 mW over each of the other three, which put the two
     * halves 15 % apart and left the battery with "no way to tell". So the start is left out and the later loops are asked again:
     * where those take the same from one half to the other, that is what this circuit draws round after round.
     */
    for (const from of [over >> 2, over >> 1]) if (over - from >= 6 && settled(from, over) && this.covered(marks[from], marks[0])) return this.round(marks[from], marks[over], undefined, over - from);
    return null;
  }

  /** Does it draw as much from one look to the next, for all the chance in it? Told by the amps, since those of the board itself count too. */
  private even(): boolean {
    const [sums, each] = [new Array<number>(LOOKS).fill(0), this.total / LOOKS];
    let t = 0;
    for (const piece of this.pieces) { let amps = 0; for (const [key, rate] of piece.rates) if (key.endsWith("|q")) amps += Math.abs(rate); sums[Math.min(LOOKS - 1, Math.floor((t + piece.dt / 2) / each))] += piece.dt * amps; t += piece.dt; }
    const mean = sums.reduce((sum, item) => sum + item, 0) / LOOKS;
    const off = Math.sqrt(sums.reduce((sum, item) => sum + (item - mean) ** 2, 0) / (LOOKS - 1) / LOOKS);
    return mean > 0 && off <= SPREAD * mean;
  }
  private power(piece: Piece) { let sum = 0; for (const [key, rate] of piece.rates) if (key.endsWith("|j")) sum += Math.max(0, rate); return sum; }
  private mean(from: number, to: number) {
    let [dt, joules] = [0, 0];
    for (let k = from; k < to; k += 1) { dt += this.pieces[k].dt; joules += this.pieces[k].dt * this.power(this.pieces[k]); }
    return { dt, power: dt > 0 ? joules / dt : 0 };
  }

  /** Is this how it will be for ever? */
  private steady(whole: boolean): boolean {
    const over = [...this.brains.values()].every(({ use }) => use.ended || use.endless);
    if (this.still < (over ? STILL : 1)) return false;
    if (over) return true;
    // Just before a wait ends it looks the same as when nothing was ever waited for.
    if (this.still - this.waited < 1) return false;
    // One that looks at the clock may do something in an hour. One that does not, and goes round in no time, has nothing left to wait for.
    return this.clocked ? this.quiet >= DAY : whole || this.starts.length === 0 || this.total > 10;
  }

  /** The last round, or the last few when only those together are alike: from which piece, up to which. */
  private find(sure: boolean): [number, number] | null {
    const rounds = this.alike(this.starts, sure && !this.clocked);
    // Something that only happens every so many rounds is not in the last few. Then it is the time from one such moment to the next that counts.
    if (rounds && !this.misses(rounds)) return rounds;
    const often = rounds || this.fast || (this.starts.length > 1 && this.mean(this.starts[0], this.starts[this.starts.length - 1]).dt / (this.starts.length - 1) <= SHORT);
    return often ? this.alike(this.onsets(), false) : null;
  }
  /** Did more flow at some time since the first round than in any moment of these? */
  private misses([from, to]: [number, number]): boolean {
    const most = (a: number, b: number) => { let out = 0; for (let k = a; k < b; k += 1) if (this.pieces[k].dt > 0.01) out = Math.max(out, this.power(this.pieces[k])); return out; };
    return most(this.starts[0] ?? 0, this.pieces.length) > 1.2 * most(from, to) + 1e-3;
  }
  private alike(starts: number[], once: boolean): [number, number] | null {
    const parts = starts.slice(1).map((to, k) => this.mean(starts[k], to));
    const last = starts.length - 1;
    const near = (a: { dt: number; power: number }, b: { dt: number; power: number }) => Math.abs(a.dt - b.dt) <= ALIKE * Math.max(a.dt, b.dt) + 0.02 && Math.abs(a.power * a.dt - b.power * b.dt) <= ALIKE * Math.max(a.power * a.dt, b.power * b.dt) + 1e-3 * a.dt;
    // With chance in it, two rounds can be alike by luck. Only when every one so far was the same does chance have no say in this.
    if (this.chance) return parts.length >= 4 && parts.every((part) => near(part, parts[0])) && this.mean(starts[0], starts[last]).dt >= 1.5 ? [starts[0], starts[last]] : null;
    // A program that looks at nothing and has run to its last line does the same the next time.
    if (once && parts.length === 1 && parts[0].dt > 2) return [starts[0], starts[1]];
    for (let k = 1; 2 * k <= parts.length && k <= MOST_ROUNDS; k += 1) {
      const same = (n: number) => near(parts[n], parts[n - k]);
      let n = parts.length - 1;
      while (n >= k && same(n)) n -= 1;
      const seen = parts.length - 1 - n;
      if (seen < k) continue;
      let dt = 0;
      for (let m = n - k + 1; m < parts.length; m += 1) dt += m >= 0 ? parts[m].dt : 0;
      if (dt < 1.5) continue;
      // As many as make a fair stretch: short ones are taken together.
      let rounds = k;
      while (rounds + k <= seen && this.mean(starts[last - rounds], starts[last]).dt < 1) rounds += k;
      return [starts[last - rounds], starts[last]];
    }
    return null;
  }
  /** Where something came on, for a program whose rounds say nothing because it only ever looks at the clock. */
  private onsets(): number[] {
    const all = this.pieces.map((piece) => this.power(piece));
    const [low, high] = [Math.min(...all), Math.max(...all)];
    if (high - low < 0.02 * high || high - low < 1e-4) return [];
    const out: number[] = [];
    let on = true;
    all.forEach((power, k) => {
      if (on && power < low + 0.35 * (high - low)) on = false;
      else if (!on && power > low + 0.65 * (high - low)) { on = true; out.push(k); }
    });
    return out;
  }

  private round(from: number, to: number, seconds?: number, loops?: number): Round {
    const { pieces, sim } = this;
    const span = pieces.slice(from, to);
    const dt = span.reduce((sum, piece) => sum + piece.dt, 0);
    const mean = (key: string) => span.reduce((sum, piece) => sum + piece.dt * (piece.rates.get(key) ?? 0), 0) / dt;
    /** The most it comes to: from cold up to now, and then round after round. */
    const peak = (key: string, scale: number, lasts: number) => {
      let [now, most] = [0, 0];
      const pass = (list: Piece[]) => { for (const piece of list) { now += ((piece.rates.get(key) ?? 0) * scale - now) * (1 - Math.exp(-piece.dt / lasts)); most = Math.max(most, now); } };
      pass(pieces);
      now = 0;
      const was = most;
      pass(span);
      most = was;
      now /= 1 - Math.exp(-dt / lasts);
      if (seconds === 0) return Math.max(most, mean(key) * scale);
      pass(span);
      return most;
    };
    /** The seconds of these pieces in which this part had current worth the name, whichever way it flowed. */
    const drew = (list: Piece[], id: string) => list.reduce((sum, piece) => sum + (Math.abs(piece.rates.get(`${id}|q`) ?? 0) > 0.002 ? piece.dt : 0), 0);
    return {
      seconds: seconds ?? dt,
      onlyAtStart: (id) => { const before = drew(pieces.slice(0, from), id); return before > 0.05 && drew(span, id) === 0 ? before : 0; },
      ...(loops !== undefined && loops > 1 ? { loops } : {}),
      amps: (id) => mean(`${id}|q`),
      steps: (id) => {
        const course = (list: Piece[]) => {
          const out: [number, number][] = [];
          for (const piece of list) {
            const [amps, last] = [Math.max(0, piece.rates.get(`${id}|q`) ?? 0), out[out.length - 1]];
            if (last && Math.abs(last[1] - amps) <= 0.01 * Math.max(amps, last[1]) + 1e-6) { last[1] = (last[0] * last[1] + piece.dt * amps) / (last[0] + piece.dt); last[0] += piece.dt; } else out.push([piece.dt, amps]);
          }
          return out;
        };
        return { lead: course(pieces.slice(0, from)), round: seconds === 0 ? [[3600, Math.max(0, mean(`${id}|q`))]] : course(span) };
      },
      busiest: (lasts, volts) => {
        const now = new Map<string, number>();
        let [best, most, all] = [new Map<string, number>(), -1, 0];
        const given = (piece: Piece) => [...volts].reduce((sum, [id, each]) => sum + Math.max(0, (piece.rates.get(`${id}|q`) ?? 0) * each), 0);
        const keys = [...new Set(span.flatMap((piece) => [...piece.rates.keys()]))].filter((key) => key.endsWith("|j"));
        const go = (list: Piece[]) => { for (const piece of list) {
          const gain = 1 - Math.exp(-piece.dt / lasts);
          for (const key of keys) { const was = now.get(key) ?? 0; now.set(key, was + (Math.max(0, piece.rates.get(key) ?? 0) - was) * gain); }
          all += (given(piece) - all) * gain;
          if (all > most) { most = all; best = new Map(now); }
        } };
        // What comes only once can be the warmest of all.
        go(pieces.slice(0, from));
        const even = span.reduce((sum, piece) => sum + piece.dt * given(piece), 0) / dt;
        // Rounds far shorter than that are all average. Otherwise it is gone through until it starts as warm as the round before left it.
        if (seconds === 0 || dt < lasts / 15) { if (even >= most) [best, most] = [new Map(keys.map((key) => [key, Math.max(0, mean(key))])), even]; }
        else for (let turn = 0; turn < Math.min(50, 2 + Math.ceil((3 * lasts) / dt)); turn += 1) go(span);
        return { watts: Math.max(0, most), parts: new Map([...best].map(([key, watts]) => [key.slice(0, -2), watts])) };
      },
      watts: (id) => mean(`${id}|j`),
      temp: (id) => { const thermal = sim.thermal(id); return thermal && ROOM_C + Math.max(0, peak(`${id}|j`, thermal.perWatt, thermal.seconds)); },
      warm: (id, item) => (item.warms ?? []).reduce((sum, [share, lasts]) => sum + share * peak(`${id}|${item.id}${item.pin === undefined ? "" : `:${item.pin}`}`, 1, lasts), 0),
    };
  }
}
