import { type PinUse, pinId, SURE_VOLTS, type Use } from "../code/uno";
import { reach, runsCode, supplies, type Graph, type PinMode } from "./graph";
import type { Trial } from "./trial";
import { amount, msg, type Circuit, type CircuitPart, type Finding, type Msg } from "./types";

/** Is it the code or the wiring? Compares what the program was seen to do with what is joined to each pin. */

const DIMS = [3, 5, 6, 9, 10, 11];
const say = (key: string, vars: Msg["vars"]) => msg(`circuit.code.${key}`, vars);

/** One board over all runs. */
export interface Board {
  part: CircuitPart;
  pins: PinUse[];
  loops: number;
  /** The longest it was followed, in seconds. */
  seconds: number;
  /** Where it was at the end of the run in which it got round the fewest times. */
  line: number;
  stuckFor: number;
  endless: boolean;
  uses: Use[];
}
const LEAST: (keyof PinUse)[] = ["pwmLeast"];
const FIRST: (keyof PinUse)[] = ["outputLine", "wroteHigh", "wroteLow", "pwmLine", "readLine", "analogLine", "servo", "tone"];
export function boards(circuit: Circuit, runs: Trial[]): Board[] {
  return circuit.parts.filter(runsCode).flatMap((part) => {
    const all = runs.flatMap((run) => run.boards.get(part.id) ?? []);
    if (!all.length) return [];
    const slowest = all.reduce((a, b) => (b.use.loops < a.use.loops || (b.use.loops === a.use.loops && b.seconds > a.seconds) ? b : a));
    const pins = all[0].use.pins.map((_, n) => {
      const seen = all.map((item) => item.use.pins[n]);
      return Object.fromEntries(Object.keys(seen[0]).map((name) => {
        const key = name as keyof PinUse;
        const values = seen.map((item) => item[key]);
        if (typeof values[0] === "boolean") return [key, values.some(Boolean)];
        const numbers = values as number[];
        return [key, FIRST.includes(key) ? numbers.find(Boolean) ?? 0 : LEAST.includes(key) ? Math.min(...numbers) : Math.max(...numbers)];
      })) as unknown as PinUse;
    });
    return [{ part, pins, loops: slowest.use.loops, seconds: Math.max(...all.map((item) => item.seconds)), line: slowest.use.line, stuckFor: slowest.seconds - slowest.use.since, endless: slowest.use.endless, uses: all.map((item) => item.use) }];
  });
}

const modeOf = (pin: PinUse): PinMode => (pin.output ? "drive" : pin.pullup ? "pull" : pin.readLine || pin.analogLine ? "read" : "idle");
export const usesOf = (all: Board[]): Map<string, PinMode> => new Map(all.flatMap(({ part, pins }) => pins.map((pin, n) => [`${part.id}.${pinId(n)}`, modeOf(pin)] as const)));

/** The pins of a board that lead to a part without going through a supply. */
function pinsNear(graph: Graph, board: CircuitPart, part: CircuitPart): number[] {
  const rails = [...supplies(graph).flatMap(({ plus, minus }) => [plus, minus]), ...graph.parts.flatMap(({ part: item, pins }) => pins.filter((pin) => pin.role === "give" || pin.role === "minus").map((pin) => graph.netOf(item.id, pin.id)))].filter((net): net is number => net !== undefined);
  const mine = graph.parts.find((item) => item.part.id === part.id)!.pins.map((pin) => graph.netOf(part.id, pin.id));
  const near = reach(graph, mine, { nets: rails, parts: (item, def) => def.group === "board" });
  return Array.from({ length: 20 }, (_, n) => n).filter((n) => { const net = graph.netOf(board.id, pinId(n)); return net !== undefined && near.has(net); });
}
const loose = (graph: Graph, board: CircuitPart, n: number) => graph.netOf(board.id, pinId(n)) === undefined;
/** Now and then a place in the program belongs to no line of the code. */
const line = (n: number): Msg => (n > 0 ? msg("circuit.code.line", { n }) : msg("circuit.code.somewhere"));
const ref = (part: CircuitPart, n: number) => ({ part: part.id, pin: pinId(n) });

/** Things in the code, or between the code and the wiring, that are wrong or about to be, whatever the circuit is for. */
export function codeTrouble(graph: Graph, all: Board[]): Finding[] {
  const found: Finding[] = [];
  for (const { part, pins, uses } of all) {
    const add = (id: string, level: Finding["level"], vars: Msg["vars"] = {}, more: Partial<Finding> = {}) => found.push({ id: `code.${id}:${part.id}${more.pin ? `.${more.pin}` : ""}`, level, part: part.id, text: say(id, { board: { part: part.id }, ...vars }), where: "code", ...more });
    const any = (test: (use: Use) => boolean) => uses.some(test);
    const lowest = Math.min(...uses.map((use) => use.lowest));
    if (any((use) => use.dips > 0)) add("dips", "fail", {}, { where: "wiring" });
    else if (lowest < SURE_VOLTS) add("lowVolts", "warn", { now: amount(lowest, "V") }, { where: "wiring" });
    if (any((use) => use.full)) add("full", "fail");
    else if (any((use) => use.crashes > 0)) add("crashed", "fail");
    const silent = uses.find((use) => use.unsent)?.unsent;
    if (silent) add("unsent", "warn", { line: line(silent) });
    if (any((use) => use.sleeps)) add("sleeps", "unknown");
    pins.forEach((pin, n) => {
      const at = { pin: ref(part, n) };
      const more = { pin: pinId(n) };
      if (pin.wroteHigh && !pin.output && !loose(graph, part, n)) add("noPinMode", "fail", { ...at, line: line(pin.wroteHigh) }, more);
      if (pin.pwmLine && !DIMS.includes(n) && pin.pwmMost > 0 && pin.pwmLeast < 255) add("cannotDim", "warn", { ...at, line: line(pin.pwmLine) }, more);
      if (pin.pwmLine && (pin.pwmMost > 255 || pin.pwmLeast < 0)) add("dimRange", "warn", { ...at, line: line(pin.pwmLine), now: pin.pwmMost > 255 ? pin.pwmMost : pin.pwmLeast }, more);
      if (pin.pwmLine && (n === 9 || n === 10) && pins.some((item) => item.servo)) add("servoTakes", "warn", { ...at, line: line(pin.pwmLine) }, more);
      if (pin.pwmLine && (n === 3 || n === 11) && pins.some((item) => item.tone)) add("toneTakes", "warn", { ...at, line: line(pin.pwmLine) }, more);
      if (pin.unsure > 0) add("unsure", "warn", at, { ...more, where: "wiring" });
      if ((n === 0 || n === 1) && any((use) => use.serial) && !loose(graph, part, n)) add("serialPins", "warn", at, more);
      const button = graph.nets[graph.netOf(part.id, pinId(n)) ?? -1]?.some((node) => node.def.kind === "button");
      if (button && pin.gap > 0.4 && pin.reads > 1) add("slowLook", "warn", { ...at, now: amount(pin.gap, "s") }, more);
    });
    // Read, but joined to nothing: then the button or sensor may well be one hole further on.
    pins.forEach((pin, n) => {
      const first = pin.readLine || pin.analogLine;
      if (!first || pin.output || !loose(graph, part, n)) return;
      const waiting = pins.findIndex((other, k) => !loose(graph, part, k) && !other.output && !other.readLine && !other.analogLine && (pin.analogLine ? k >= 14 : true) && !graph.nets[graph.netOf(part.id, pinId(k))!].some((node) => node.pin.role === "in"));
      if (waiting >= 0) add("wrongInput", "fail", { pin: ref(part, n), to: ref(part, waiting), line: line(first) }, { pin: pinId(n), where: "wiring", move: { from: pinId(waiting), to: pinId(n) } });
      else add("readsNothing", pin.pullup ? "warn" : "fail", { pin: ref(part, n), line: line(first) }, { pin: pinId(n), where: "wiring" });
    });
  }
  return found;
}

/** Why the program does not make this part do anything. Null when the code did its share, so the reason is in the wiring. */
export function whyCode(graph: Graph, part: CircuitPart, all: Board[]): Finding | null {
  for (const { part: board, pins, loops, seconds, line: at, stuckFor, endless } of all) {
    const near = pinsNear(graph, board, part);
    if (!near.length) continue;
    const why = (id: string, level: Finding["level"], vars: Msg["vars"] = {}, more: Partial<Finding> = {}): Finding => ({ id: `code.${id}:${part.id}`, level, part: part.id, where: "code", text: say(id, { part: { part: part.id }, board: { part: board.id }, ...vars }), ...more });
    const used = near.filter((n) => pins[n].output);
    if (used.some((n) => pins[n].high) || (used.length && used.length === near.length && used.every((n) => pins[n].wroteLow && pins[n].low) && graph.nets[graph.netOf(board.id, pinId(used[0]))!].some((node) => node.pin.role === "pull"))) continue;
    if (!used.length) {
      const forgot = near.find((n) => pins[n].wroteHigh || pins[n].pwmLine);
      if (forgot !== undefined) return why("noPinMode", "fail", { pin: ref(board, forgot), line: line(pins[forgot].wroteHigh || pins[forgot].pwmLine) }, { part: board.id, pin: pinId(forgot), id: `code.noPinMode:${board.id}.${pinId(forgot)}` });
      const other = pins.findIndex((pin, n) => pin.output && (pin.high || pin.wroteHigh || pin.pwmLine || pin.servo) && loose(graph, board, n));
      if (other >= 0) {
        const { wroteHigh, pwmLine, servo, outputLine } = pins[other];
        return why("wrongPin", "fail", { pin: ref(board, other), to: ref(board, near[0]), line: line(wroteHigh || pwmLine || servo || outputLine) }, { part: board.id, where: "wiring", move: { from: pinId(near[0]), to: pinId(other) } });
      }
      if (loops >= 3) return why("neverUsed", "fail", { pin: ref(board, near[0]) });
    }
    const flat = near.find((n) => pins[n].pwmLine && !DIMS.includes(n) && pins[n].pwmMost < 128);
    if (flat !== undefined) return why("cannotDim", "fail", { pin: ref(board, flat), line: line(pins[flat].pwmLine) }, { part: board.id, pin: pinId(flat), id: `code.cannotDim:${board.id}.${pinId(flat)}` });
    // The program was only followed for a while. What it would have done later is not known.
    const now = { pin: ref(board, used[0] ?? near[0]), now: amount(Number(seconds.toPrecision(2)), "s") };
    if (endless) return why("endless", "fail", { pin: ref(board, used[0] ?? near[0]), line: line(at) });
    if (loops < 3 && at) return why("waiting", "unknown", { ...now, line: line(at), long: amount(Number(stuckFor.toPrecision(2)), "s") });
    return why("neverOn", "unknown", now);
  }
  return null;
}

/** "The code did its share": the pins it turned on that lead to these parts. */
export const codeDid = (graph: Graph, parts: CircuitPart[], all: Board[]): Finding[] => all.flatMap(({ part: board, pins }) => [...new Set(parts.flatMap((part) => pinsNear(graph, board, part)))].filter((n) => pins[n].output && pins[n].high).slice(0, 4)
  .map((n): Finding => ({ id: `code.did:${board.id}.${pinId(n)}`, level: "ok", part: board.id, pin: pinId(n), where: "code", text: say("did", { pin: ref(board, n), line: line(pins[n].wroteHigh || pins[n].pwmLine || pins[n].servo || pins[n].tone || pins[n].outputLine) }) })));
