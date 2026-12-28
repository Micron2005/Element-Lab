import { programs } from "../code/brains";
import { type PinUse, pinId, ranAll, SURE_VOLTS, type Use } from "../code/uno";
import { reach, runsCode, supplies, type Graph, type PinMode } from "./graph";
import type { Trial } from "./trial";
import { type Level, type Setting, type Spot, spotRef } from "./whatIf";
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
  /** Every instruction of the code was seen to run, and nothing from outside or from the clock can make it do something else. */
  settled: boolean;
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
    const program = programs.get(part.code ?? "");
    const ran = new Uint8Array(0x4000);
    for (const { use } of all) use.ran.forEach((was, k) => { if (was) ran[k] = 1; });
    const settled = Boolean(program && ranAll(program, ran)) && !pins.some((pin) => pin.readLine || pin.analogLine) && !/\b(?:millis|micros|random|TCNT\d|PORT[BCD])\b/.test(part.code ?? "");
    return [{ settled, part, pins, loops: slowest.use.loops, seconds: Math.max(...all.map((item) => item.seconds)), line: slowest.use.line, stuckFor: slowest.seconds - slowest.use.since, endless: slowest.use.endless, uses: all.map((item) => item.use) }];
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

/** Does the code name this pin anywhere? Numbers that are clearly a time, a text or something to compare with do not count. */
function mentions(code: string, n: number): boolean {
  let text = code.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, " ");
  text = text.replace(/\b(?:delay|delayMicroseconds|random|randomSeed|Serial\s*\.\s*\w+)\s*\([^()]*\)/g, " ").replace(/[<>]=?\s*\d+/g, " ");
  const names = n < 14 ? [`${n}`, ...(n === 13 ? ["LED_BUILTIN"] : [])] : [`A${n - 14}`, `${n}`, ...(/\banalogRead\s*\(/.test(text) ? [`${n - 14}`] : [])];
  // Ports of the chip by name: any pin may be meant.
  return /\b(?:PORT|DDR|PIN)[BCD]\b/.test(text) || new RegExp(`(?<![\\w.])(?:${names.join("|")})(?![\\w.])`).test(text);
}

const HANDS = ["button", "switch", "tilt", "knob"];
/** Things in the code, or between the code and the wiring, that are wrong or about to be, whatever the circuit is for. `idle`: something does not work. */
export function codeTrouble(graph: Graph, all: Board[], idle: boolean): Finding[] {
  const found: Finding[] = [];
  const hard = idle ? "fail" : "warn";
  for (const { part, pins, uses } of all) {
    const add = (id: string, level: Finding["level"], vars: Msg["vars"] = {}, more: Partial<Finding> = {}) => found.push({ id: `code.${id}:${part.id}${more.pin ? `.${more.pin}` : ""}`, level, part: part.id, text: say(id, { board: { part: part.id }, ...vars }), where: "code", ...more });
    const any = (test: (use: Use) => boolean) => uses.some(test);
    const around = (n: number) => graph.nets[graph.netOf(part.id, pinId(n)) ?? -1] ?? [];
    const lowest = Math.min(...uses.map((use) => use.lowest));
    if (any((use) => use.dips > 0)) add("dips", "fail", {}, { where: "wiring" });
    else if (lowest < SURE_VOLTS) add("lowVolts", "warn", { now: amount(lowest, "V") }, { where: "wiring" });
    if (any((use) => use.full)) add("full", "fail");
    else if (any((use) => use.crashes > 0)) add("crashed", "fail");
    if (any((use) => use.bites > 0)) add("watchdog", "warn");
    else if (any((use) => use.restarts > 0)) add("restarts", "warn");
    const silent = uses.find((use) => use.unsent)?.unsent;
    if (silent) add("unsent", "warn", { line: line(silent) });
    if (any((use) => use.sleeps)) add("sleeps", "unknown");
    if (any((use) => use.hears) && around(0).some((node) => node.pin.role === "both" && node.part.id !== part.id)) add("rxWire", "unknown", { pin: ref(part, 0) }, { pin: pinId(0) });
    pins.forEach((pin, n) => {
      const at = { pin: ref(part, n) };
      const more = { pin: pinId(n) };
      // HIGH on a pin that is read turns on its pull-up. That is how it was done before INPUT_PULLUP.
      if (pin.wroteHigh && !pin.output && !pin.readLine && !pin.analogLine && !loose(graph, part, n)) add("noPinMode", hard, { ...at, line: line(pin.wroteHigh) }, more);
      if (pin.pwmLine && !DIMS.includes(n) && pin.pwmMost > 0 && pin.pwmLeast < 255) add("cannotDim", "warn", { ...at, line: line(pin.pwmLine) }, more);
      // Pins 9 and 10 have a timer that counts further, so there it is simply on.
      if (pin.pwmLine && (pin.pwmMost > 255 || pin.pwmLeast < 0) && DIMS.includes(n)) add(n === 9 || n === 10 ? "dimWide" : "dimRange", "warn", { ...at, line: line(pin.pwmLine), now: pin.pwmMost > 255 ? pin.pwmMost : pin.pwmLeast }, more);
      if (pin.pwmLine && (n === 9 || n === 10) && pins.some((item) => item.servo)) add("servoTakes", "warn", { ...at, line: line(pin.pwmLine) }, more);
      if (pin.pwmLine && (n === 3 || n === 11) && pins.some((item) => item.tone)) add("toneTakes", "warn", { ...at, line: line(pin.pwmLine) }, more);
      const servo = around(n).find((node) => node.def.kind === "servo" && node.pin.id === "signal");
      if (pin.pwmLine && servo) add("servoFast", "warn", { ...at, part: { part: servo.part.id }, line: line(pin.pwmLine) }, more);
      if (pin.unsure > 0) add("unsure", "warn", at, { ...more, where: "wiring" });
      if ((n === 0 || n === 1) && any((use) => use.serial) && !loose(graph, part, n)) add("serialPins", "warn", at, more);
      const button = around(n).find((node) => node.def.kind === "button" || node.def.kind === "switch");
      if (button?.def.kind === "button" && pin.gap > 0.4 && pin.reads > 1) add("slowLook", "warn", { ...at, now: amount(pin.gap, "s") }, more);
      // Up already, and pressing it only joins it to plus once more.
      if (button && pin.pullup && pin.readLine) {
        const others = button.def.pins(button.part).filter((leg) => leg.id !== button.pin.id).map((leg) => graph.netOf(button.part.id, leg.id)).filter((net): net is number => net !== undefined);
        if (others.length && others.every((net) => graph.nets[net].some((node) => node.pin.role === "give"))) add("pullupPlus", hard, { ...at, part: { part: button.part.id } }, { ...more, where: "wiring" });
      }
    });
    // Read, but joined to nothing: then the button or sensor may well be one hole further on.
    const near = (kinds: (node: Graph["parts"][number]) => boolean) => new Set(graph.parts.filter(kinds).flatMap((item) => pinsNear(graph, part, item.part)));
    const [hands, lights] = [near(({ def }) => HANDS.includes(def.kind) || def.group === "sense"), near(({ def }) => Boolean(def.output))];
    pins.forEach((pin, n) => {
      const first = pin.readLine || pin.analogLine;
      if (!first || pin.output || !loose(graph, part, n)) return;
      const waiting = pins.findIndex((other, k) => hands.has(k) && !lights.has(k) && !other.output && !other.readLine && !other.analogLine && (pin.analogLine ? k >= 14 : true));
      if (waiting >= 0) return add("wrongInput", "fail", { pin: ref(part, n), to: ref(part, waiting), line: line(first) }, { pin: pinId(n), where: "wiring", move: { from: pinId(waiting), to: pinId(n) } });
      // An empty pin is a good place to get a random number from, once, at the start.
      if (pin.analogLine && !pin.readLine && !pin.loopReads) return;
      add("readsNothing", pin.pullup ? "warn" : "fail", { pin: ref(part, n), line: line(first) }, { pin: pinId(n), where: "wiring" });
    });
  }
  return found;
}

/** A pin that is on for less than this, and hardly ever, cannot be noticed. */
const BRIEF = 0.005;
const GLIMPSE = 2e-4;
/** Why the program does not make this part do anything. Null when no code could, so the reason is in the wiring. */
export function whyCode(graph: Graph, part: CircuitPart, all: Board[], attempt: (spots: Spot[], lacks: (k: number, level: Level) => boolean) => Setting | "none" | null): Finding | null {
  const spots = all.flatMap(({ part: board }) => pinsNear(graph, board, part).map((n): Spot => ({ board: board.id, n })));
  if (!spots.length) return null;
  const boardOf = (spot: Spot) => all.find((item) => item.part.id === spot.board)!;
  const deeds = (spot: Spot) => boardOf(spot).pins[spot.n];
  // Between pinMode and digitalWrite a pin is LOW for a few millionths of a second. That was not what the code was after.
  const did = (spot: Spot, level: Level) => {
    const use = deeds(spot);
    if (!use.output) return false;
    return level === "high" ? use.high && (use.highFor > GLIMPSE || use.wroteHigh > 0) : level === "low" ? use.low && (use.lowFor > GLIMPSE || use.wroteLow > 0) : use.changes > 1;
  };
  const way = attempt(spots, (k, level) => !did(spots[k], level));
  if (way === "none" || (way === null && spots.some((spot) => did(spot, "high")))) return null;
  const goal: Setting = way ?? spots.map(() => "high");
  const lacking = spots.flatMap((spot, k) => (did(spot, goal[k]) ? [] : [{ spot, level: goal[k] }]));
  const why = (id: string, level: Finding["level"], spot: Spot, vars: Msg["vars"] = {}, more: Partial<Finding> = {}): Finding => ({ id: `code.${id}:${part.id}`, level, part: part.id, where: "code", text: say(id, { part: { part: part.id }, board: { part: spot.board }, pin: spotRef(spot), ...vars }), ...more });

  const flat = spots.find((spot) => { const use = deeds(spot); return use.pwmLine && !DIMS.includes(spot.n) && use.pwmMost < 128; });
  if (flat) return why("cannotDim", "fail", flat, { line: line(deeds(flat).pwmLine) }, { part: flat.board, pin: pinId(flat.n), id: `code.cannotDim:${flat.board}.${pinId(flat.n)}` });
  if (!lacking.length) {
    // Each pin has been where it should be, only not for long enough, or not at the same time.
    const quick = spots.findIndex((spot, k) => { const use = deeds(spot); const time = goal[k] === "low" ? use.lowFor : use.highFor; return time / (use.changes / 2 + 1) < BRIEF && time < 0.01 * boardOf(spot).seconds; });
    if (quick >= 0) return why("brief", boardOf(spots[quick]).settled ? "fail" : "unknown", spots[quick], { level: goal[quick].toUpperCase(), now: amount((goal[quick] === "low" ? deeds(spots[quick]).lowFor : deeds(spots[quick]).highFor) / (deeds(spots[quick]).changes / 2 + 1), "s") });
    return why("together", spots.every((spot) => boardOf(spot).settled) ? "fail" : "unknown", spots[0]);
  }
  // noTone() writes LOW to a pin as well, without making it an output.
  const forgot = lacking.find(({ spot, level }) => !deeds(spot).output && (deeds(spot).wroteHigh || deeds(spot).pwmLine || (level === "low" && deeds(spot).wroteLow && !/\bnoTone\b/.test(boardOf(spot).part.code ?? ""))));
  if (forgot) {
    const { spot } = forgot;
    return why("noPinMode", "fail", spot, { line: line(deeds(spot).wroteHigh || deeds(spot).wroteLow || deeds(spot).pwmLine) }, { part: spot.board, pin: pinId(spot.n), id: `code.noPinMode:${spot.board}.${pinId(spot.n)}` });
  }
  const { spot, level } = lacking.find((item) => !deeds(item.spot).output) ?? lacking[0];
  const { part: board, pins, loops, seconds, line: at, stuckFor, endless, settled } = boardOf(spot);
  if (!deeds(spot).output && (settled || !mentions(board.code ?? "", spot.n))) {
    const lit = (pin: PinUse, n: number) => pin.output && (pin.high || pin.wroteHigh || pin.pwmLine || pin.servo || pin.tone) && loose(graph, board, n);
    const other = [...pins.keys()].sort((a, b) => Number(a === 13) - Number(b === 13)).find((n) => lit(pins[n], n));
    if (other !== undefined) {
      const { wroteHigh, pwmLine, servo, tone, outputLine } = pins[other];
      return why("wrongPin", "fail", spot, { pin: ref(board, other), to: spotRef(spot), line: line(wroteHigh || pwmLine || servo || tone || outputLine) }, { part: board.id, where: "wiring", move: { from: pinId(spot.n), to: pinId(other) } });
    }
    if (loops >= 3) return why("neverUsed", "fail", spot);
  }
  // The program was only followed for a while. What it would have done later is not known.
  const now = { level: level === "low" ? "LOW" : "HIGH", now: amount(Number(seconds.toPrecision(2)), "s") };
  if (endless) return why("endless", "fail", spot, { ...now, line: line(at) });
  if (loops < 3 && at) return why("waiting", "unknown", spot, { ...now, line: line(at), long: amount(Number(stuckFor.toPrecision(2)), "s") });
  return settled ? why("never", "fail", spot, now) : why("neverYet", "unknown", spot, now);
}

/** "The code did its share": the pins it turned on that lead to these parts. */
export const codeDid = (graph: Graph, parts: CircuitPart[], all: Board[]): Finding[] => all.flatMap(({ part: board, pins }) => [...new Set(parts.flatMap((part) => pinsNear(graph, board, part)))].filter((n) => pins[n].output && (pins[n].high || pins[n].low)).slice(0, 4)
  .map((n): Finding => ({ id: `code.did:${board.id}.${pinId(n)}`, level: "ok", part: board.id, pin: pinId(n), where: "code", text: say("did", { pin: ref(board, n), line: line(pins[n].wroteHigh || pins[n].wroteLow || pins[n].pwmLine || pins[n].servo || pins[n].tone || pins[n].outputLine) }) })));
