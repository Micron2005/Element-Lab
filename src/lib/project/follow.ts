import { brainsFor, type Coded } from "../code/brains";
import { HIGH, LOW } from "../code/use";
import { partDef } from "../circuit/catalog";
import { Sim, Unsettled, type BrainHost } from "../circuit/engine";
import { graphOf, inputsOf, runsCode, withInputs, type Input } from "../circuit/graph";
import type { Circuit } from "../circuit/types";
import { Rounds } from "../circuit/round";
import { hasSenses, knownOf } from "../circuit/trial";
import { clock } from "../circuit/clock";
import { moversOf } from "./movers";
import type { Followed, Reading, Track } from "./types";

/** How long a circuit is followed when nothing asks for longer, and when its push buttons go down and up again. All in seconds. */
export const FOLLOW_S = 6;
export const PRESS: [from: number, to: number] = [0.5, 1.5];
/** With more than one push button or sensor each is set off by itself first, one every so many seconds, and then all of them together: what the tests of Circuits try as well. */
export const TURN_S = 2;
export const TURNS_MOST = 12;
/** After the last one is let go it is followed for at least this long. */
const AFTER_S = 2.5;
/** The longest it is ever followed: a program that waits a minute between two rounds is not waited for. */
export const FOLLOW_MOST_S = 30;
/** Looks this often, so a short pull is not missed between two looks. */
const LOOK_S = 0.05;
/** Less current than this through a mover is what leaks through a switched-off transistor. */
export const LEAK_A = 0.001;
/** How long a whole round of the program is looked for after that, in milliseconds of our own time. */
const ROUND_MS = 3000;
/** About how long a small closed plastic box takes to warm up, in seconds: 2 mm of wall and what is in it hold some 5 kJ for each degree and square metre, and 8 W for each leave it (an estimate). */
const BOX_S = 600;

export interface FollowOptions {
  /** Steps of the sums it may take, and the moment of the clock by which it has to stop. */
  budget?: number;
  end?: number;
  /** As if a pin that is switched off for only a moment stayed on: what the circuit does with all the power the program holds back. */
  full?: boolean;
  /** As if every step and wait of the program took this many times as long. */
  slower?: number;
}

/** A pin that comes back on within this many seconds was only off to give less power. An Uno does so 490 times a second. */
const DIM_S = 0.025;
/** Keeps every dimmed pin of a board on for as long as the program gives it any power at all. */
function keptOn(brain: Coded): void {
  const [join, run] = [brain.join.bind(brain), brain.run.bind(brain)];
  let host: BrainHost | null = null;
  let told: Uint8Array | null = null;
  let sent: Uint8Array | null = null;
  const highAt = new Map<number, number>();
  const send = (t: number) => {
    if (!host || !told) return;
    const next = told.map((state, n) => (state === LOW && brain.use.pins[n]?.pwmLine && !brain.use.pins[n].servo && t - (highAt.get(n) ?? -Infinity) < DIM_S ? HIGH : state));
    if (sent && next.every((state, n) => state === sent![n])) return;
    sent = next;
    host.tell(next);
  };
  brain.join = (to) => {
    host = to;
    join({ ...to, tell: (states) => {
      const t = to.now();
      // One that went low just now was high until now.
      states.forEach((state, n) => { if (state === HIGH || told?.[n] === HIGH) highAt.set(n, t); });
      told = states.slice();
      send(t);
    } });
  };
  brain.run = (until) => { run(until); send(until); };
}

/** Lets a board live through its time this many times more slowly than the circuit does. */
function slowed(brain: Coded, times: number): void {
  const [join, run] = [brain.join.bind(brain), brain.run.bind(brain)];
  // Both are worked out afresh each time they are asked for, in the class of the board.
  const own = (key: "look" | "time") => { let from: object | null = brain; while (from && !Object.getOwnPropertyDescriptor(from, key)) from = Object.getPrototypeOf(from); return from ? Object.getOwnPropertyDescriptor(from, key) : undefined; };
  for (const key of ["look", "time"] as const) {
    const was = own(key);
    let value = was?.value as number;
    // The board itself sets how soon it wants to look again.
    Object.defineProperty(brain, key, { configurable: true, get: () => (was?.get ? (was.get.call(brain) as number) : value) * times, set: (next: number) => { value = next; } });
  }
  brain.join = (to) => join({ ...to, now: () => to.now() / times, catchUp: (t) => to.catchUp(t * times) });
  brain.run = (until) => run(until / times);
}

const isSupply = (circuit: Circuit, kind: string) => partDef(kind, circuit.own)?.group === "power";
/** A slide switch stays on. A push button, and whatever else a person or the world sets off, comes and goes. */
const stays = (circuit: Circuit, input: Input) => circuit.parts.find((part) => part.id === input.part)?.kind === "switch";

/**
 * Runs a circuit with its program from switched off, the way it would be used once: switches on, its push button pressed from 0.5 s to 1.5 s
 * (a sensor is set off for that time as well), and then left alone. With more than one of them, each is pressed by itself for a second, one after the other,
 * and then all together: two buttons that drive a motor forwards and back are not a failure for braking it when both are down. Says what every mover did meanwhile.
 * The programs must have been built before, as for the tests of Circuits.
 */
export function followCircuit(circuit: Circuit, seconds: number = FOLLOW_S, { budget = 600000, end = Infinity, full = false, slower = 1 }: FollowOptions = {}): Followed {
  const brains = brainsFor(circuit);
  if (full) for (const brain of brains.values()) keptOn(brain);
  if (slower !== 1) for (const brain of brains.values()) slowed(brain, slower);
  const inputs = inputsOf(graphOf(circuit));
  const comes = inputs.filter((input) => !stays(circuit, input));
  const at = (down: readonly Input[]) => withInputs(circuit, inputs.map((input): [Input, boolean] => [input, stays(circuit, input) || down.includes(input)]));
  // What is held down from when: each by itself, then all of them.
  const inTurn = comes.length > 1 ? Math.min(comes.length, TURNS_MOST) : 0;
  const slots: [from: number, to: number, down: Input[]][] = !comes.length ? [] : [...comes.slice(0, inTurn).map((input, k): [number, number, Input[]] => [PRESS[0] + k * TURN_S, PRESS[1] + k * TURN_S, [input]]), [PRESS[0] + inTurn * TURN_S, PRESS[1] + inTurn * TURN_S, comes]];
  const changes = slots.flatMap(([from, to, down]): [number, Input[]][] => [[from, down], [to, []]]);
  const sim = new Sim(at([]), 0.02, brains);
  const movers = moversOf(circuit);
  const supplies = circuit.parts.filter((part) => isSupply(circuit, part.kind)).map((part) => part.id);
  const tracks = new Map<string, Track>(movers.map((mover) => [mover.id, { t: [], read: [], amps: [], most: {}, last: {}, mostAmps: 0, fed: { total: 0, longest: 0 }, on: false, pulls: [] }]));
  /** How long each has had current without a break, up to now. */
  const stretch = new Map<string, number>();
  /** What each supply had between its pins, times seconds. */
  const volts = new Map<string, number>();
  let joules = 0;
  let before = 0;
  let finished = true;

  const look = (keep: boolean) => {
    const dt = sim.t - before;
    before = sim.t;
    for (const id of supplies) {
      const state = sim.state(id);
      // Out of its plus pin: what it gives, not what is lost inside it.
      if (state) volts.set(id, (volts.get(id) ?? 0) + ((state.volts[0] ?? 0) - (state.volts[1] ?? 0)) * dt);
      if (state && !state.broken) joules += Math.max(0, ((state.volts[0] ?? 0) - (state.volts[1] ?? 0)) * -(state.amps[0] ?? 0)) * dt;
    }
    for (const mover of movers) {
      const track = tracks.get(mover.id)!;
      const state = sim.state(mover.id);
      if (!state) continue;
      const read: Reading = state.read;
      const amps = Math.max(0, ...state.amps.map(Math.abs));
      for (const [key, value] of Object.entries(read)) track.most[key] = Math.max(track.most[key] ?? -Infinity, value);
      track.mostAmps = Math.max(track.mostAmps, amps);
      if (amps > LEAK_A && !state.broken) track.on = true;
      // Counted at every step of the sums, and not only when a moment is kept: a mover that is on for a fiftieth of a second is seen too.
      const run = amps > LEAK_A && !state.broken ? (stretch.get(mover.id) ?? 0) + dt : 0;
      stretch.set(mover.id, run);
      if (run > 0) { track.fed!.total += dt; track.fed!.longest = Math.max(track.fed!.longest, run); }
      const open = track.pulls[track.pulls.length - 1];
      if (read.pulled === 1 && (!open || open[1] !== null)) track.pulls.push([sim.t, null]);
      else if (read.pulled !== 1 && open && open[1] === null) open[1] = sim.t;
      track.last = read;
      if (keep) { track.t.push(sim.t); track.read.push({ ...read }); track.amps.push(amps); }
    }
  };

  const round = () => (brains.size ? Math.min(...[...brains.values()].map((brain) => brain.use.loops)) : 0);
  // When it was first seen to have got round, and how many rounds it had done by then: the time one round takes is counted from there.
  let first: [number, number] | null = null;
  let roundS: number | null = null;
  let done = 0;
  const base = Math.min(FOLLOW_MOST_S, Math.max(1, seconds, slots.length > 1 ? slots[slots.length - 1][1] + AFTER_S : 0));
  let until = base;
  // Left alone it does the same again and again, and how long its battery lasts is the average over one such round. One that is used by pressing something is not.
  const rounds = brains.size && !comes.length && !full ? new Rounds(sim, brains, circuit.parts.flatMap((part) => (brains.has(part.id) ? [part.code ?? ""] : [])), hasSenses(circuit)) : null;
  try {
    sim.measure();
    for (let goal = LOOK_S; finished && sim.t < until - 1e-9; goal = Math.min(until, sim.t + LOOK_S)) {
      const left = budget - sim.steps;
      const next = changes[done];
      finished = sim.run(next ? Math.min(goal, next[0]) : goal, left, () => look(false), end);
      look(true);
      rounds?.note();
      if (next && sim.t >= next[0] - 1e-9) { sim.update(at(next[1])); done += 1; }
      // A program that has not got round twice has not shown all it does: it gets a little longer, once.
      if (brains.size && first === null && round() > 0) first = [sim.t, round()];
      if (brains.size && first !== null && round() > first[1] && sim.t > first[0]) roundS = (sim.t - first[0]) / (round() - first[1]);
      if (sim.t >= until - 1e-9 && until === base && brains.size && round() < 2 && [...brains.values()].every((brain) => !brain.use.ended)) until = Math.min(FOLLOW_MOST_S, 2 * until);
    }
  } catch (error) {
    if (!(error instanceof Unsettled)) throw error;
    finished = false;
  }
  const lasted = Math.max(sim.t, 1e-9);
  const heat: Record<string, number> = {};
  for (const [id, state] of Object.entries(sim.glance())) heat[id] = Math.max(0, state.watts);
  const got = brains.size ? Math.max(0, round() - 1) : null;
  const broke = sim.breaks.map((item) => item.part);
  const over = sim.ids.filter((id) => sim.peaks(id).some((peak) => !peak.warms && peak.used > 1.001));
  const [drawn, watts] = [Object.fromEntries(supplies.map((id) => [id, sim.average(id)])), joules / lasted];
  const uses = [...brains.values()].map((brain) => brain.finish());
  const drove = uses.some((use) => use.pins.some((pin) => pin.output && (pin.highFor > 0 || pin.pwmMost > 0)));
  const dims = uses.some((use) => use.pins.some((pin) => pin.pwmLine && !pin.servo && pin.pwmMost > 0));
  for (const mover of movers) {
    const track = tracks.get(mover.id)!;
    // One with a signal wire draws a little whenever it has power. It is on once it has been told where to go.
    if (mover.behaviour === "servo") track.on = (track.most.holds ?? 0) > 0 || (track.most.did ?? 0) > 0 || (track.most.moved ?? 0) > 1;
  }
  // Only after all that, for as far as it takes: what the movers did was taken down before.
  const acted = () => movers.every((mover) => tracks.get(mover.id)!.on || later.has(mover.id));
  const later = new Set<string>();
  let whole: Followed["whole"] = null;
  if (rounds && finished && !broke.length) {
    const until = Math.min(end, clock.now() + ROUND_MS);
    let more = 400000;
    try {
      const round = rounds.follow((time) => {
        const was = sim.steps;
        const ran = sim.run(sim.t + time, more, () => { for (const { id } of movers) if (Math.max(0, ...(sim.state(id)?.amps ?? []).map(Math.abs)) > LEAK_A) later.add(id); }, until);
        more -= sim.steps - was;
        return ran;
      }, () => clock.now() > until, acted, knownOf(circuit, brains));
      const each = new Map(supplies.map((id) => [id, (volts.get(id) ?? 0) / lasted]));
      const busy = round?.busiest(BOX_S, each);
      if (round && busy) whole = {
        seconds: round.seconds, drawn: Object.fromEntries(supplies.map((id) => [id, round.amps(id)])),
        watts: supplies.reduce((sum, id) => sum + Math.max(0, round.amps(id) * each.get(id)!), 0), heat: Object.fromEntries(sim.ids.map((id) => [id, Math.max(0, round.watts(id))])),
        steps: Object.fromEntries(supplies.map((id) => [id, round.steps(id)])), busiest: { watts: busy.watts, heat: Object.fromEntries(busy.parts) },
      };
    } catch (error) { if (!(error instanceof Unsettled)) throw error; }
  }
  return {
    seconds: lasted, finished, movers: Object.fromEntries(tracks), drawn, watts, heat, ...(rounds ? { whole } : {}),
    pressed: done > 0 ? [PRESS[0], Math.min(PRESS[1], lasted)] : null, inTurn, inputs: comes.length, rounds: got, round: roundS, coded: circuit.parts.some((part) => runsCode(part) && brains.has(part.id)), drove, broke, ...(full ? { over } : {}), ...(dims ? { dims } : {}), ...(later.size ? { later: [...later].filter((id) => !tracks.get(id)!.on) } : {}),
  };
}
