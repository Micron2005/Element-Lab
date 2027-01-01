import { pinsOf } from "../code/brains";
import { type Brain, type BrainHost } from "./engine";
import { graphOf, inputsOf, runsCode } from "./graph";
import { runTrial, type Seen } from "./trial";
import type { Circuit, CircuitPart } from "./types";
import { clock } from "./clock";

/**
 * Could any code make this part work with the wiring as it is? The pins that lead to it are held in every way there is,
 * without a program. If one of them works, the wiring is fine and the code never got there. If none does, no code would help.
 */

export type Level = "high" | "low" | "servo";
/** A pin of a board, by its number in the app and its name. */
export interface Spot { board: string; n: number; pin: string }
/** "any" for a pin that makes no difference to the part. */
export type Setting = (Level | "any")[];

/** Holds the pins of a board still, or sends one of them what a servo listens to. */
class Held implements Brain {
  time = 0;
  readonly stopped = false;
  readonly look: number;
  private host!: BrainHost;
  private readonly states: Uint8Array;
  constructor(pins: number, private readonly levels: ReadonlyMap<number, Level>) {
    this.states = new Uint8Array(pins);
    this.look = [...levels.values()].includes("servo") ? 0.0005 : 1;
  }
  join(host: BrainHost) { this.host = host; this.put(0); }
  run(until: number) {
    this.time = until;
    if (this.look < 1) this.put(until);
  }
  private put(t: number) {
    let changed = !t;
    for (const [n, level] of this.levels) {
      // A millisecond is well away from the middle, where a servo starts.
      const next = level === "low" || (level === "servo" && (t + 1e-6) % 0.02 >= 0.001) ? 1 : 2;
      changed ||= this.states[n] !== next;
      this.states[n] = next;
    }
    if (!changed) return;
    this.host.catchUp(t);
    this.host.tell(this.states);
  }
}

/** More pins than this give too many ways to try them all. */
const MOST = 7;
const LONGEST_MS = 6000;

/**
 * The way of holding these pins that makes the part work and asks the least that the code did not do already.
 * "none" when there is none, null when there was no telling. With `still` nobody touches a switch meanwhile.
 */
export function wayToWork(circuit: Circuit, part: CircuitPart, spots: Spot[], lacks: (k: number, level: Level) => boolean, works: (part: CircuitPart, seen: Seen) => boolean, end: number, still = false): Setting | "none" | null {
  if (spots.length > MOST) return null;
  const until = Math.min(end, clock.now() + LONGEST_MS);
  const levels: Level[] = part.kind === "servo" ? ["servo", "high", "low"] : ["high", "low"];
  const ways = Array.from({ length: levels.length ** spots.length }, (_, k): Level[] => spots.map((__, n) => levels[Math.floor(k / levels.length ** n) % levels.length]));
  const asks = (way: Level[]) => way.filter((level, k) => lacks(k, level)).length;
  const inputs = still ? [] : inputsOf(graphOf(circuit));
  const sets = [inputs.map(() => false), ...(inputs.length ? [inputs.map(() => true)] : []), ...(inputs.length > 1 && inputs.length < 4 ? inputs.map((one) => inputs.map((input) => input === one)) : [])];
  // What only fills up slowly gets the time for it.
  const seconds = circuit.parts.some((item) => item.kind === "cap" || item.kind === "own") ? 1 : 0.3;
  const holds = (way: Level[], set: boolean[]) => {
    const given = new Map(circuit.parts.filter(runsCode).map((board) => [board.id, new Held(pinsOf(board), new Map(spots.flatMap((spot, k) => (spot.board === board.id ? [[spot.n, way[k]] as const] : []))))]));
    const run = runTrial(circuit, inputs.map((input, k) => [input, set[k]]), seconds, { budget: 20000, end: until, given });
    return { works: works(part, run.parts.get(part.id)!), finished: run.finished };
  };
  /** Pins of another part on the same chip lead here as well. One that may just as well be the other way round is not what is missing. */
  const only = (way: Level[], set: boolean[]): Setting => {
    const asked = way.flatMap((level, k) => (lacks(k, level) ? [k] : []));
    if (asked.length < 2) return way;
    const free = asked.filter((k) => clock.now() < until && holds(way.map((level, n) => (n === k ? (level === "low" ? "high" : "low") : level)), set).works);
    return free.length === asked.length ? way : way.map((level, k) => (free.includes(k) ? "any" : level));
  };
  for (const way of ways.map((item) => [asks(item), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item)) for (const set of sets) {
    if (clock.now() > until) return null;
    const run = holds(way, set);
    if (run.works) return only(way, set);
    if (!run.finished && clock.now() > until) return null;
  }
  return "none";
}
export const spotRef = ({ board, pin }: Spot) => ({ part: board, pin });
