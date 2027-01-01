import { ROOM_C, Sim, Unsettled, type Brain, type Break, type Peak } from "./engine";
import { Visitor, type Heard } from "../air/visitor";
import { brainsFor, programOf, roomOf, type Coded } from "../code/brains";
import type { Use } from "../code/use";
import type { Shown } from "./modules/device";
import { graphOf, inputsOf, withInputs, type Input } from "./graph";
import type { Circuit } from "./types";
import { partDef } from "./catalog";
import { clock } from "./clock";
import { Rounds, type Round } from "./round";
import { everyLine } from "../python/check";
import { ranAll } from "../code/uno";
import { isPython } from "../code/program";

/** What one part did during a trial. */
export interface Seen {
  /** Largest of each reading, and largest voltage across the first two pins either way round. */
  most: Record<string, number>;
  least: Record<string, number>;
  volts: [number, number];
  amps: number;
  /** Amps that lasted long enough to be seen or heard. */
  felt: number;
  /** How fast it turned before any program had set a pin. Until then a chip holds nothing, so a motor may twitch. */
  twitch: number;
  peaks: Peak[];
  /** Where its temperature is heading. */
  hot: number;
  /** How hot it would get if it went on as in its hardest fifth of the time looked at: a program that works for a second and then rests may have rested when `hot` was made out. */
  top?: number;
  /** Held still by a program that rests in between: how hot it gets after many rounds, where the look at a few seconds was cool. */
  slowly?: number;
  hotMax: number;
  /** At each pin, the current that lasted at least a fifth of a second, as heat counts it. */
  flow: number[];
  /** What its screen or lights showed, in short, to tell one picture from another. */
  shown: string;
}
export interface Trial {
  set: [Input, boolean][];
  parts: Map<string, Seen>;
  breaks: Break[];
  /** Average amps out of each supply. */
  drawn: Map<string, number>;
  /** False when it was too much work to follow to the end. */
  finished: boolean;
  /** The moment it got to, in seconds, and whether it stopped there because the equations had no answer. */
  reached: number;
  stuck: boolean;
  /** Followed for a shorter time than usual, since so much happens in it. */
  cut?: boolean;
  /** A capacitor was still filling or emptying when it ended. */
  changing: boolean;
  /** What the program of each board did, how long it was followed, and what it sent. */
  boards: Map<string, { use: Use; seconds: number; said: string }>;
  /** Something heavy was still getting faster when it ended. How hot it all gets once that is over cannot be told from this. */
  speeding: string[];
  /** What went through the air, when a board has a radio. */
  air?: Heard;
  /** One whole round of its program, where that was asked for. Null when none could be made out. */
  round?: Round | null;
}

const SAMPLES = 60;
/** Hotter than this is told, since it hurts to touch. */
export const TOUCH = 60;
/** So many of them are a fifth of a second, in a trial of the usual length. */
const FIFTH = 10;
/** Programs often do something the moment a button goes down, so they get to see it happen, once they have got to loop(). */
const PRESS_AT = 0.5;
/** A program that has not set a pin so long after its first line is not going to at once. */
const WAKES_BY = 0.05;
/** Did this program look at a pin, or ask a module for something? Or does it wait for messages? */
export const readsOutside = (code: string, use: Use) => use.asked.size > 0 || /\bSerial\d?\s*\.\s*(?:available|read\w*|parse\w+|find\w*)|\b(?:stdin|input)\b/.test(code) || use.pins.some((pin) => pin.readLine || pin.analogLine);
/** Has it parts that look at the world? Those may need a moment to answer. */
export const hasSenses = (circuit: Circuit) => circuit.parts.some((part) => partDef(part.kind, circuit.own)?.group === "sense");
/** How long a whole round is looked for, in milliseconds of our own time, and whether every output has worked by then. */
export interface Asked { ms: number; done: (parts: Map<string, Seen>) => boolean }
/** What is known of what the programs will do: `reads` that they looked at something outside, and `sure` that every line was seen to run and none of it hangs on chance or on that. */
export function knownOf(circuit: Circuit, brains: Map<string, Coded>): () => { reads: boolean; sure: boolean } {
  const boards = circuit.parts.flatMap((part) => { const [program, brain] = [programOf(part), brains.get(part.id)]; return program && brain ? [{ code: part.code ?? "", program, use: brain.use, chance: /\b(?:random|rand\w+|choices?|shuffle|sample|gauss|triangular|normalvariate|uniform|input|stdin|irq|attachInterrupt)\b/.test(part.code ?? "") }] : []; });
  return () => {
    const reads = boards.some(({ code, use }) => readsOutside(code, use));
    return { reads, sure: !reads && boards.every(({ program, use, chance }) => !chance && (isPython(program) ? everyLine(program.code, use.ran) : ranAll(program, use.ran))) };
  };
}
/** Light and warmth are there before the power comes on, and a program may look at them only once, in setup(). */
const there = (input: Input) => input.key === "light" || input.key === "celsius";

/** A few letters that differ for nearly any two pictures. */
const brief = (show: Shown): string => { if (show.is === "files") return JSON.stringify(show.list.map((file) => [file.name, file.size])); if (show.is === "text") return show.rows.join("\n"); let sum = 7; for (const byte of show.data) sum = (Math.imul(sum, 31) + byte) | 0; return String(sum); };
/** What springs back by itself when the hand comes off it: a button, not a switch that stays where it is put. */
const springs = (input: Input) => input.person && !input.stays;
/** Runs a circuit from switched off, with these switches and sensors as set, and then lets go of them. */
export function runTrial(circuit: Circuit, set: [Input, boolean][], seconds = 1.2, { budget = 60000, end = Infinity, enough, given, bounce = false, rounds }: { budget?: number; end?: number; /** What drives the boards instead of their programs. */ given?: ReadonlyMap<string, Brain>; /** Contacts jump a few times as they close, as real ones do. */ bounce?: boolean; /** Nothing more to wait for: it may stop here. */ enough?: (parts: Map<string, Seen>) => boolean; /** Look for a whole round of the program, and take averages and heat from that. */ rounds?: Asked } = {}): Trial {
  const brains: Map<string, Coded> = given ? new Map() : brainsFor(circuit);
  const later = brains.size > 0 && set.some(([input, on]) => on && !there(input));
  const sim = new Sim(withInputs(circuit, later ? set.map(([input, on]) => [input, on && there(input)]) : set), Math.max(0.02, seconds / 100), given ?? brains);
  let pressed = !later;
  const room = roomOf(brains);
  const visitor = room && new Visitor(room, circuit.parts.map((part) => part.code ?? ""));
  let busy = false;
  const parts = new Map<string, Seen>(sim.ids.map((id) => [id, { most: {}, least: {}, volts: [0, 0], amps: 0, felt: 0, twitch: 0, peaks: [], hot: ROOM_C, hotMax: Infinity, flow: [], shown: "" }]));
  const last = new Map<string, number[][]>(sim.ids.map((id) => [id, []]));
  const worked = new Map<string, number[]>();
  const drawn = new Map<string, number>();
  const caps = circuit.parts.filter((part) => part.kind === "cap").map((part) => part.id);
  const filled = new Map<string, number[]>();
  let finished = true;
  let stuck = false;
  // Between two samples a pin may have pulsed many times, so it is also looked at just before each change.
  // Such a moment counts for what a part gets at most, not for a battery that dips for an instant.
  let awake = brains.size ? Infinity : 0;
  const wakes = WAKES_BY + Math.max(0, ...[...brains.values()].map((brain) => brain.start).filter((start) => start > 0.1));
  const seenRounds = rounds && brains.size > 0 ? new Rounds(sim, brains, circuit.parts.flatMap((part) => (brains.has(part.id) ? [part.code ?? ""] : [])), hasSenses(circuit)) : null;
  let round: Round | null = null;
  const look = (switched: boolean, steady = false) => {
    if (!switched && !steady) return;
    const waking = sim.t < awake;
    if (awake === Infinity && (sim.t > wakes || [...brains.values()].some((brain) => brain.use.pins.some((pin) => pin.output)))) awake = sim.t + 0.001;
    for (const [id, seen] of parts) {
      const state = sim.state(id)!;
      if (waking) seen.twitch = Math.max(seen.twitch, Math.abs(state.read.rpm ?? 0));
      else for (const [key, value] of Object.entries(state.read)) {
        seen.most[key] = Math.max(seen.most[key] ?? -Infinity, value);
        if (steady) seen.least[key] = Math.min(seen.least[key] ?? Infinity, value);
      }
      const across = (state.volts[0] ?? 0) - (state.volts[1] ?? 0);
      seen.volts = [Math.min(seen.volts[0], across), Math.max(seen.volts[1], across)];
      seen.amps = Math.max(seen.amps, Math.abs(state.amps[0] ?? 0));
      seen.felt = sim.felt(id);
      if (!steady) continue;
      const thermal = brains.size ? sim.thermal(id) : null;
      if (thermal) {
        const warm = worked.get(id) ?? worked.set(id, []).get(id)!;
        warm.push(state.watts);
        if (warm.length > FIFTH) warm.shift();
        seen.top = Math.max(seen.top ?? 0, ROOM_C + (thermal.perWatt * warm.reduce((sum, watts) => sum + watts, 0)) / FIFTH);
      }
      const recent = last.get(id)!;
      recent.push(state.amps.map((amps) => amps * amps));
      if (recent.length > FIFTH) recent.shift();
      if (recent.length === FIFTH) recent[0].forEach((_, pin) => { seen.flow[pin] = Math.max(seen.flow[pin] ?? 0, Math.sqrt(recent.reduce((sum, item) => sum + item[pin], 0) / FIFTH)); });
    }
  };
  try {
    for (let k = 1; (k <= SAMPLES || (busy && k <= 2 * SAMPLES)) && finished; k += 1) {
      // Starting up is not how it will run for hours, so heat is judged from the second half.
      if (k === SAMPLES / 2) sim.measure();
      const before = sim.steps;
      if (!pressed && sim.t >= PRESS_AT && (sim.t >= seconds / 2 || [...brains.values()].every((brain) => brain.use.loops > 0 || brain.use.ended))) {
        const on = withInputs(circuit, set);
        if (bounce) for (const [next, wait] of [[on, 4e-4], [withInputs(circuit, set.map(([input, now]) => [input, now && !springs(input)])), 6e-4]] as const) {
          sim.update(next);
          sim.run(sim.t + wait, budget, look, end);
        }
        sim.update(on);
        pressed = true;
      }
      finished = sim.run((seconds * k) / SAMPLES, budget, look, end);
      budget -= sim.steps - before;
      look(false, true);
      seenRounds?.note();
      if (visitor) busy = visitor.step(sim.t);
      if (k % (SAMPLES / 4) === 0) for (const id of caps) filled.set(id, [...(filled.get(id) ?? []), sim.state(id)?.read.volts ?? 0]);
      if (k > SAMPLES / 2 && pressed && enough?.(parts)) break;
    }
    if (seenRounds && rounds && finished && !sim.breaks.length && !visitor) {
      const until = Math.min(end, clock.now() + rounds.ms);
      let more = 400000;
      round = seenRounds.follow((time) => {
        const before = sim.steps;
        const ran = sim.run(sim.t + time, more, look, until);
        more -= sim.steps - before;
        look(false, true);
        return ran;
      }, () => clock.now() > until, () => rounds.done(parts), knownOf(circuit, brains));
    }
    for (const [id, one] of Object.entries(sim.glance())) if (one.show && one.show !== "same") parts.get(id)!.shown = brief(one.show);
    keep(sim, parts);
    for (const id of sim.ids) drawn.set(id, round ? round.amps(id) : sim.average(id));
    if (round) for (const [id, seen] of parts) {
      const hot = round.temp(id);
      if (hot !== null) seen.hot = hot;
      for (const peak of seen.peaks) if (peak.warms) { peak.used = round.warm(id, peak); peak.now = peak.used * peak.max; }
    }
    // Letting go is when a coil kicks back.
    if (finished && set.some(([input, on]) => on && springs(input))) {
      sim.update(withInputs(circuit, set.map(([input, on]) => [input, on && !springs(input)])));
      sim.measure();
      finished = sim.run(sim.t + seconds * 0.2, budget, brains.size ? look : undefined, end);
      // Some programs only do something once the button is let go.
      if (brains.size) look(true);
      keep(sim, parts, false);
    } else if (finished && !round && brains.size && set.some(([input]) => springs(input))) {
      // One with which nobody did anything is followed for as long, or the two cannot be laid side by side.
      finished = sim.run(sim.t + seconds * 0.2, budget, look, end);
      look(true);
    }
  } catch (error) {
    if (!(error instanceof Unsettled)) throw error;
    finished = false;
    stuck = true;
  }
  const changing = [...filled.values()].some(([, half, late, last]) => Math.abs(last - late) > 0.01 && Math.sign(last - late) === Math.sign(late - half) && Math.abs(last - late) > 0.01 * Math.abs(last));
  const boards = new Map([...brains].map(([id, brain]) => [id, { use: brain.finish(), seconds: sim.t, said: brain.hear() }]));
  const speeding = sim.ids.filter((id) => sim.state(id)?.read.speeding === 1);
  return { speeding, ...(seenRounds ? { round } : {}), ...(visitor ? { air: visitor.heard(sim.t) } : {}), set, parts, breaks: [...sim.breaks], drawn, finished, reached: sim.t, stuck, changing, boards };
}

/**
 * A program that works for two seconds and then rests for ten has not been seen resting in a short look, so it seems to get far too hot.
 * This follows one whole round of its loop() for those parts and puts right where their temperature is heading.
 */
export function followRest(circuit: Circuit, runs: Trial[], end: number, /** Says when every output has worked. With it, one that had not got round is followed until it has, for what it only does later on. */ done?: Asked["done"], /** Every motor is held still. What only gets too hot after many rounds of that is another matter than what does so while it moves. */ held = false): void {
  const tooHot = (run: Trial) => Math.max(0, ...[...run.parts.values()].flatMap((seen) => [(seen.hot - ROOM_C) / (seen.hotMax - ROOM_C), ...seen.peaks.map((peak) => (peak.warms ? peak.used : 0))]));
  // One that is only cool because it rested when that was made out.
  const couldBe = (run: Trial) => [...run.parts.values()].some((seen) => seen.top !== undefined && seen.hotMax < Infinity && seen.top - ROOM_C > 0.8 * (seen.hotMax - ROOM_C));
  const slow = runs.filter((run) => run.finished && !run.breaks.length && run.boards.size > 0 && (tooHot(run) > 0.8 || couldBe(run) || (done && [...run.parts.values()].some((seen) => seen.hot > TOUCH))) && [...run.boards.values()].every(({ use }) => !use.ended && use.loops < 6)).sort((a, b) => tooHot(b) - tooHot(a)).filter((run, k) => k < (tooHot(run) > 0.8 || couldBe(run) ? 2 : 1));
  const late = !slow.length && done ? runs.find((run) => run.finished && !run.breaks.length && !run.air && run.boards.size > 0 && !done(run.parts) && [...run.boards.values()].some(({ use }) => !use.ended && !use.endless)) : undefined;
  if (late) {
    const again = runTrial(circuit, late.set, 2.5, { budget: 400000, end, rounds: { ms: Math.min(3000, Math.max(500, (end - clock.now()) / 2)), done: done! } });
    if (again.round || again.breaks.length) runs.push(again);
  }
  for (const run of slow) {
    const again = runTrial(circuit, run.set, 2.5, { budget: 400000, end, rounds: { ms: Math.max(500, (end - clock.now()) / 2), done: () => true } });
    if (!again.round) continue;
    for (const [id, seen] of run.parts) {
      const whole = again.parts.get(id);
      if (!whole) continue;
      if (held && seen.hot <= seen.hotMax && whole.hot > seen.hotMax) seen.slowly = whole.hot;
      else if (whole.hotMax < Infinity) seen.hot = whole.hot;
      for (const peak of seen.peaks) { const same = peak.warms && whole.peaks.find((item) => item.warms && item.id === peak.id && item.pin === peak.pin); if (same) Object.assign(peak, same); }
    }
  }
}

/**
 * A button that switches off what another one switched on does nothing by itself, nor when both are held down.
 * This presses and lets go of another one first, then this one or not, and tells whether that makes a difference to these parts.
 */
export function mattersAfter(circuit: Circuit, input: Input, others: Input[], watched: string[], end: number): boolean {
  const all = [input, ...others];
  const at = (down: Input | null) => withInputs(circuit, all.map((item): [Input, boolean] => [item, item === down]));
  const after = (first: Input, second: Input | null): number[] | null => {
    const brains = brainsFor(circuit);
    const sim = new Sim(at(null), 0.01, brains);
    const wakes = Math.max(0.3, ...[...brains.values()].map((brain) => brain.start + 0.4));
    const steps = [first, null, second, null].map((down, n) => [down, wakes + n * 0.3] as const);
    try {
      if (!sim.run(wakes, 200000, undefined, end)) return null;
      for (const [down, from] of steps) {
        sim.update(at(down));
        sim.measure();
        if (!sim.run(from + 0.3, 200000, undefined, end)) return null;
      }
    } catch (error) {
      if (error instanceof Unsettled) return null;
      throw error;
    }
    return watched.map((id) => Math.abs(sim.average(id)));
  };
  return others.some((first) => {
    const [plain, pressed] = [after(first, null), after(first, input)];
    return plain !== null && pressed !== null && plain.some((amps, k) => Math.abs(amps - pressed[k]) > 0.1 * Math.max(amps, pressed[k]) + 1e-5);
  });
}

function keep(sim: Sim, parts: Map<string, Seen>, heat = true) {
  const busy = sim.ids.some((id) => sim.state(id)?.read.speeding === 1);
  for (const [id, seen] of parts) {
    for (const peak of sim.peaks(id)) {
      // The moment after letting go is no average of anything.
      if (peak.warms && !heat) continue;
      const old = seen.peaks.find((item) => item.id === peak.id && item.pin === peak.pin && !item.warms === !peak.warms);
      if (!old) { seen.peaks.push(peak); continue; }
      const top = Math.max(old.top ?? 0, peak.top ?? 0);
      const sharp = Math.max(old.sharp ?? 0, peak.sharp ?? 0);
      if (peak.used > old.used) Object.assign(old, peak);
      if (top > 0) old.top = top;
      if (sharp > 0) old.sharp = sharp;
    }
    const warm = heat ? (busy ? { temp: sim.state(id)!.temp, max: sim.finalTemp(id)?.max ?? Infinity } : sim.finalTemp(id)) : null;
    if (warm && warm.temp > seen.hot) [seen.hot, seen.hotMax] = [warm.temp, warm.max];
    else if (warm) seen.hotMax = warm.max;
  }
}

/** Some circuits act only while a sensor reads something in the middle. These are the setting it has now and two steps between its ends, with every switch open and closed. */
export function between(circuit: Circuit): [Input, boolean][][] {
  const inputs = inputsOf(graphOf(circuit));
  const sensors = inputs.filter((input) => !input.person && typeof input.low === "number");
  if (!sensors.length) return [];
  const at = (input: Input, share: number | null): Input => {
    const [low, high] = [input.low as number, input.high as number];
    const own = circuit.parts.find((part) => part.id === input.part)!.values[input.key];
    // Light goes by how many times more there is, everything else by how much more.
    return { ...input, high: share === null ? own : input.key === "light" ? low * (high / low) ** share : low + (high - low) * share };
  };
  const hands = inputs.some((input) => !sensors.includes(input)) ? [false, true] : [false];
  return [null, 1 / 3, 2 / 3].flatMap((share) => hands.map((on) => inputs.map((input): [Input, boolean] => (sensors.includes(input) ? [at(input, share), true] : [input, on]))));
}

/** Every way there is, for what only comes on with the right few pressed, as a lock with a code does. Null when that is too many. */
export function everyWay(circuit: Circuit): [Input, boolean][][] | null {
  const inputs = inputsOf(graphOf(circuit));
  if (inputs.length > 9) return null;
  return Array.from({ length: 2 ** inputs.length }, (_, n) => inputs.map((input, k): [Input, boolean] => [input, Boolean(n & (1 << k))]));
}

/** Ways to set the switches and sensors: all of them for up to four, otherwise none, each alone, all but each one, and all together. */
export function combinations(circuit: Circuit, few = false): [Input, boolean][][] {
  const inputs = inputsOf(graphOf(circuit));
  if (inputs.length <= (few ? 1 : 4)) return Array.from({ length: 2 ** inputs.length }, (_, n) => inputs.map((input, k) => [input, Boolean(n & (1 << k))]));
  return [inputs.map((input) => [input, false]), ...inputs.map((one) => inputs.map((input): [Input, boolean] => [input, input === one])), inputs.map((input) => [input, true]), ...(few ? [] : inputs.map((one) => inputs.map((input): [Input, boolean] => [input, input !== one])))];
}
