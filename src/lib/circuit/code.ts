import { chipOf, langOf, pinId } from "../code/boards";
import { pinsOf, programOf } from "../code/brains";
import { hasRadio } from "../air/room";
import { isPython } from "../code/program";
import { ranAll } from "../code/uno";
import { everyLine } from "../python/check";
import type { PinUse, Use } from "../code/use";
import { reach, runsCode, supplies, type Graph, type PinMode } from "./graph";
import type { Trial } from "./trial";
import { type Level, type Setting, type Spot, spotRef } from "./whatIf";
import { amount, msg, type Circuit, type CircuitPart, type Finding, type Msg } from "./types";

/** Is it the code or the wiring? Compares what the program was seen to do with what is joined to each pin. */

/** What reads differently for a board that runs Python. */
const PYTHON = new Set(["noPinMode", "watchdog", "pullupPlus", "pulldownMinus", "slowLook", "brief", "servoFast", "noWait"]);
const python = (part: CircuitPart) => langOf(part.kind) === "python";
const say = (board: CircuitPart, key: string, vars: Msg["vars"]) => msg(`circuit.code.${python(board) && PYTHON.has(key) ? "py." : ""}${key}`, vars);
const levelName = (board: CircuitPart, level: Level) => (python(board) ? (level === "low" ? "0" : "1") : level === "low" ? "LOW" : "HIGH");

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
const LEAST: (keyof PinUse)[] = ["pwmLeast", "hzLeast", "pulseLeast"];
const FIRST: (keyof PinUse)[] = ["outputLine", "wroteHigh", "wroteLow", "pwmLine", "readLine", "analogLine", "servo", "noAngleLine", "tone"];
export function boards(circuit: Circuit, runs: Trial[]): Board[] {
  return circuit.parts.filter(runsCode).flatMap((part) => {
    const all = runs.flatMap((run) => run.boards.get(part.id) ?? []);
    if (!all.length) return [];
    // A short look says little about how often it gets round, when there was a longer one.
    const long = all.filter((item) => item.seconds > 0.6 * Math.max(...all.map((other) => other.seconds)));
    const slowest = long.reduce((a, b) => (b.use.loops < a.use.loops || (b.use.loops === a.use.loops && b.seconds > a.seconds) ? b : a));
    const pins = all[0].use.pins.map((_, n) => {
      const seen = all.map((item) => item.use.pins[n]);
      return Object.fromEntries(Object.keys(seen[0]).map((name) => {
        const key = name as keyof PinUse;
        const values = seen.map((item) => item[key]);
        if (typeof values[0] === "boolean") return [key, values.some(Boolean)];
        const numbers = values as number[];
        return [key, FIRST.includes(key) ? numbers.find(Boolean) ?? 0 : LEAST.includes(key) ? Math.min(...(numbers.some(Boolean) && key !== "pwmLeast" ? numbers.filter(Boolean) : numbers)) : Math.max(...numbers)];
      })) as unknown as PinUse;
    });
    const program = programOf(part);
    const ran = new Uint8Array(all[0].use.ran.length);
    for (const { use } of all) use.ran.forEach((was, k) => { if (was) ran[k] = 1; });
    const whole = Boolean(program) && (isPython(program!) ? everyLine(program!.code, ran) : ranAll(program!, ran));
    const settled = whole && !pins.some((pin) => pin.readLine || pin.analogLine) && !/\b(?:millis|micros|random|TCNT\d|PORT[BCD]|ticks_\w+|rand\w+|choice|uniform|Timer|irq|input|stdin)\b/.test(part.code ?? "");
    return [{ settled, part, pins, loops: slowest.use.loops, seconds: Math.max(...all.map((item) => item.seconds)), line: slowest.use.line, stuckFor: slowest.seconds - slowest.use.since, endless: slowest.use.endless, uses: all.map((item) => item.use) }];
  });
}

const modeOf = (pin: PinUse): PinMode => (pin.output ? "drive" : pin.pullup || pin.pulldown ? "pull" : pin.readLine || pin.analogLine ? "read" : "idle");
export const usesOf = (all: Board[]): Map<string, PinMode> => new Map(all.flatMap(({ part, pins }) => pins.map((pin, n) => [`${part.id}.${pinId(part.kind, n)}`, modeOf(pin)] as const)));

/** Everything that stands at plus or minus by itself. */
const rails = (graph: Graph): number[] => [...supplies(graph).flatMap(({ plus, minus }) => [plus, minus]), ...graph.parts.flatMap(({ part, pins }) => pins.filter((pin) => pin.role === "give" || pin.role === "minus").map((pin) => graph.netOf(part.id, pin.id)))].filter((net): net is number => net !== undefined);
/** The pins of a board that lead to a part without going through a supply. */
export function pinsNear(graph: Graph, board: CircuitPart, part: CircuitPart): number[] {
  const mine = graph.parts.find((item) => item.part.id === part.id)!.pins.map((pin) => graph.netOf(part.id, pin.id));
  const near = reach(graph, mine, { nets: rails(graph), parts: (item, def) => def.group === "board" });
  return Array.from({ length: pinsOf(board) }, (_, n) => n).filter((n) => { const net = graph.netOf(board.id, pinId(board.kind, n)); return net !== undefined && near.has(net); });
}
const loose = (graph: Graph, board: CircuitPart, n: number) => graph.netOf(board.id, pinId(board.kind, n)) === undefined;
/** Now and then a place in the program belongs to no line of the code. */
const line = (n: number): Msg => (n > 0 ? msg("circuit.code.line", { n }) : msg("circuit.code.somewhere"));
const ref = (part: CircuitPart, n: number) => ({ part: part.id, pin: pinId(part.kind, n) });

/** Does the code name this pin anywhere? Numbers that are clearly a time, a text or something to compare with do not count. */
export function mentions(board: CircuitPart, n: number): boolean {
  const code = board.code ?? "";
  if (python(board)) {
    // Z17-31: a number a value is compared with is no pin either. "button.value() == 0" used to count as naming GP0,
    // so a loose wire was offered that pin before the one the program really drives.
    const text = code.replace(/#[^\n]*/g, " ").replace(/\b(?:sleep|sleep_ms|sleep_us|freq|duty\w*|randint|print)\s*\([^()]*\)/g, " ").replace(/[<>!=]=\s*-?\d+|[<>]\s*\d+|-?\d+\s*[<>!=]=/g, " ");
    // Pins that are counted out in a loop may be any of them.
    return /\brange\s*\(/.test(text) || new RegExp(`(?<![\\w.])(?:GP)?${chipOf(board.kind).gpio[n]}(?![\\w.])`).test(text);
  }
  let text = code.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, " ");
  text = text.replace(/\b(?:delay|delayMicroseconds|random|randomSeed|Serial\s*\.\s*\w+)\s*\([^()]*\)/g, " ").replace(/[<>!=]=\s*-?\d+|[<>]\s*\d+|-?\d+\s*[<>!=]=/g, " ");
  const names = n < 14 ? [`${n}`, ...(n === 13 ? ["LED_BUILTIN"] : [])] : [`A${n - 14}`, `${n}`, ...(/\banalogRead\s*\(/.test(text) ? [`${n - 14}`] : [])];
  // Ports of the chip by name: any pin may be meant.
  return /\b(?:PORT|DDR|PIN)[BCD]\b/.test(text) || new RegExp(`(?<![\\w.])(?:${names.join("|")})(?![\\w.])`).test(text);
}

/** Mistakes with an explanation of their own. */
const FAULTS = new Set(["NameError", "AttributeError", "TypeError", "ValueError", "IndexError", "KeyError", "ZeroDivisionError", "ImportError", "OSError", "MemoryError", "RuntimeError", "AssertionError"]);
const HANDS = ["button", "switch", "tilt", "knob"];
/** So many changes a second come of a loop in which nothing waits. By hand nobody dims a light faster than that. */
const WAITLESS = 20000;
/** Pins that are switched on and off again without any wait between, where that is for a light, a motor or the like: a chip that is talked to may well be told things that fast. */
export function noWait(graph: Graph, all: Board[]): Finding[] {
  return all.flatMap(({ part, pins, seconds }) => pins.flatMap((pin, n): Finding[] => {
    if (!pin.output || pin.pwmLine || pin.tone || pin.servo || pin.changes < 200 || pin.changes < WAITLESS * seconds) return [];
    const near = graph.nets[graph.netOf(part.id, pinId(part.kind, n)) ?? -1] ?? [];
    if (near.length < 2 || near.some((node) => node.part.id !== part.id && ["module", "sense", "drive", "board"].includes(node.def.group))) return [];
    // Z17-19: a loop that waits in microseconds does wait. A motor or an infrared light switched twenty thousand times a
    // second that way is meant to be, and the delay() this would ask for, in thousandths, would stop it working at all.
    if (/delayMicroseconds\s*\(|sleep_us\s*\(|ticks_us\s*\(/.test(part.code ?? "")) return [];
    const at = pinId(part.kind, n);
    return [{ id: `code.noWait:${part.id}.${at}`, level: "fail", part: part.id, pin: at, where: "code", text: say(part, "noWait", { pin: ref(part, n), line: line(pin.wroteHigh || pin.wroteLow) }) }];
  }));
}
/** Things in the code, or between the code and the wiring, that are wrong or about to be, whatever the circuit is for. `idle`: something does not work. */
export function codeTrouble(graph: Graph, all: Board[], idle: boolean): Finding[] {
  const found: Finding[] = [];
  const hard = idle ? "fail" : "warn";
  for (const { part, pins, uses } of all) {
    const add = (id: string, level: Finding["level"], vars: Msg["vars"] = {}, more: Partial<Finding> = {}) => found.push({ id: `code.${id}:${part.id}${more.pin ? `.${more.pin}` : ""}`, level, part: part.id, text: say(part, id, { board: { part: part.id }, ...vars }), where: "code", ...more });
    const any = (test: (use: Use) => boolean) => uses.some(test);
    const chip = chipOf(part.kind);
    const pinName = (n: number) => pinId(part.kind, n);
    const around = (n: number) => graph.nets[graph.netOf(part.id, pinName(n)) ?? -1] ?? [];
    const lowest = Math.min(...uses.map((use) => use.lowest));
    if (any((use) => use.dips > 0)) add("dips", "fail", {}, { where: "wiring" });
    else if (lowest < chip.sure) add("lowVolts", "warn", { now: amount(lowest, "V"), least: amount(chip.sure, "V") }, { where: "wiring" });
    const strapped = uses.find((use) => use.strapped >= 0)?.strapped;
    if (strapped !== undefined) add("strapped", "fail", { pin: ref(part, strapped) }, { pin: pinName(strapped), where: "wiring" });
    const absent = uses.find((use) => use.absent)?.absent;
    if (absent) add(absent.needs ? "absentNeeds" : "absent", "unknown", { what: absent.what, line: line(absent.line) });
    const fault = (uses.find((use) => use.fault?.stopped) ?? uses.find((use) => use.fault))?.fault;
    // A plain Pico has no radio, and so nothing to import for it.
    const radio = fault && part.kind === "pico" && !hasRadio(part) && /no module named '(?:u?(?:network|socket|bluetooth|requests|ssl)|aioble|ntptime|umqtt[\w.]*)'/.test(fault.words);
    if (radio) add("noRadio", "fail", {}, { text: msg("circuit.air.noRadio", { board: { part: part.id }, line: line(fault.line) }) });
    else if (fault) add(!fault.stopped ? "faultBetween" : FAULTS.has(fault.kind) ? `fault.${fault.kind}` : "fault", "fail", { line: line(fault.line), words: fault.words });
    const shared = uses.find((use) => use.shares)?.shares;
    if (shared) add("shares", "warn", { pin: ref(part, shared.a), to: ref(part, shared.b), now: amount(shared.hz, "Hz"), line: line(shared.line) }, { pin: pinName(shared.b) });
    const twins = uses.find((use) => use.twins)?.twins;
    if (twins) add("twins", "warn", { pin: ref(part, twins.a), to: ref(part, twins.b), line: line(twins.line) }, { pin: pinName(twins.b) });
    const noFreq = uses.find((use) => use.noFreq)?.noFreq;
    if (noFreq) add("noFreq", hard, { pin: ref(part, noFreq.n), line: line(noFreq.line) }, { pin: pinName(noFreq.n) });
    if (any((use) => use.full) && !["MemoryError", "RuntimeError"].includes(fault?.kind ?? "")) add("full", "fail");
    else if (any((use) => use.crashes > 0)) add("crashed", "fail");
    if (any((use) => use.bites > 0)) add("watchdog", "warn");
    else if (any((use) => use.restarts > 0)) add("restarts", "warn");
    const silent = uses.find((use) => use.unsent)?.unsent;
    if (silent) add("unsent", "warn", { line: line(silent) });
    if (any((use) => use.sleeps)) add("sleeps", "unknown");
    if (any((use) => use.hears) && chip.serial && around(chip.serial[1]).some((node) => node.pin.role === "both" && node.part.id !== part.id)) add("rxWire", "unknown", { pin: ref(part, chip.serial[1]) }, { pin: pinName(chip.serial[1]) });
    pins.slice(0, chip.ports.length).forEach((pin, n) => {
      const at = { pin: ref(part, n) };
      const more = { pin: pinName(n) };
      // HIGH on a pin that is read turns on its pull-up. That is how it was done before INPUT_PULLUP.
      // A library that sets a pin of its own high, as a second serial port does with the pin it listens on, knows what it is doing.
      const ownLine = python(part) || /digitalWrite|PORT[B-D]|bitSet|\bsbi\b/.test((part.code ?? "").split("\n")[pin.wroteHigh - 1] ?? "digitalWrite");
      if (pin.wroteHigh && ownLine && !pin.output && !pin.readLine && !pin.analogLine && !loose(graph, part, n) && !around(n).some((node) => node.pin.role === "out" || /^(SDA|SCL)$/.test(node.pin.mark ?? ""))) add("noPinMode", hard, { ...at, line: line(pin.wroteHigh) }, more);
      if (pin.pwmLine && !chip.dims.has(n) && pin.pwmMost > 0 && pin.pwmLeast < 255) add("cannotDim", "warn", { ...at, line: line(pin.pwmLine) }, more);
      // Pins 9 and 10 have a timer that counts further, so there it is simply on.
      if (!python(part) && pin.pwmLine && (pin.pwmMost > 255 || pin.pwmLeast < 0) && chip.dims.has(n)) add(n === 9 || n === 10 ? "dimWide" : "dimRange", "warn", { ...at, line: line(pin.pwmLine), now: pin.pwmMost > 255 ? pin.pwmMost : pin.pwmLeast }, more);
      if (pin.pwmLine && (n === 9 || n === 10) && pins.some((item) => item.servo)) add("servoTakes", "warn", { ...at, line: line(pin.pwmLine) }, more);
      if (pin.pwmLine && (n === 3 || n === 11) && pins.some((item) => item.tone)) add("toneTakes", "warn", { ...at, line: line(pin.pwmLine) }, more);
      const servo = around(n).find((node) => node.def.kind === "servo" && node.pin.id === "signal");
      const fast = python(part) ? pin.hzMost > 100 : true;
      if (servo && pin.noAngleLine) add("servoAngle", hard, { ...at, part: { part: servo.part.id }, line: line(pin.noAngleLine), now: pin.noAngle }, more);
      if (pin.pwmLine && servo && fast) add("servoFast", "warn", { ...at, part: { part: servo.part.id }, line: line(pin.pwmLine), now: amount(pin.hzMost, "Hz") }, more);
      // A pulse the servo cannot make sense of, by a mistake in the sum for it.
      const odd = oddPulse(pin);
      if (servo && pin.pulseMost && !fast && odd) add("servoPulse", "warn", { ...at, part: { part: servo.part.id }, line: line(pin.pwmLine), now: amount(odd, "s") }, more);
      if (pin.hzMost > 60 && !servo && pin.pwmMost > 0 && pin.pwmMost < 1300) add("dimSmall", "warn", { ...at, line: line(pin.pwmLine), now: pin.pwmMost, whole: 65535 }, more);
      if (pin.unsure > 0) add("unsure", "warn", at, { ...more, where: "wiring" });
      if (chip.serial?.includes(n) && any((use) => use.serial) && !loose(graph, part, n)) add("serialPins", "warn", at, more);
      const button = around(n).find((node) => node.def.kind === "button" || node.def.kind === "switch");
      // Not where the board kept starting again: then it is that, and no delay(), which kept it from looking.
      if (button?.def.kind === "button" && pin.gap > 0.4 && pin.reads > 1 && !any((use) => use.dips > 0)) add("slowLook", "warn", { ...at, now: amount(pin.gap, "s") }, more);
      // Up already, and pressing it only joins it to plus once more. Or down already, and it joins it to minus.
      if (button && pin.pullup !== pin.pulldown && pin.readLine) {
        const others = button.def.pins(button.part).filter((leg) => leg.id !== button.pin.id).map((leg) => graph.netOf(button.part.id, leg.id)).filter((net): net is number => net !== undefined);
        if (others.length && others.every((net) => graph.nets[net].some((node) => node.pin.role === (pin.pullup ? "give" : "minus")))) add(pin.pullup ? "pullupPlus" : "pulldownMinus", hard, { ...at, part: { part: button.part.id } }, { ...more, where: "wiring" });
      }
    });
    // Read, but joined to nothing: then the button or sensor may well be one hole further on.
    const near = (kinds: (node: Graph["parts"][number]) => boolean) => new Set(graph.parts.filter(kinds).flatMap((item) => pinsNear(graph, part, item.part)));
    const [hands, lights] = [near(({ def }) => HANDS.includes(def.kind) || def.group === "sense"), near(({ def }) => Boolean(def.output))];
    pins.slice(0, chip.ports.length).forEach((pin, n) => {
      const first = pin.readLine || pin.analogLine;
      if (!first || pin.output || !loose(graph, part, n)) return;
      const waiting = pins.findIndex((other, k) => hands.has(k) && !lights.has(k) && !other.output && !other.readLine && !other.analogLine && (pin.analogLine ? chip.analog.has(k) : k < chip.ports.length));
      if (waiting >= 0) return add("wrongInput", "fail", { pin: ref(part, n), to: ref(part, waiting), line: line(first) }, { pin: pinName(n), where: "wiring", move: { from: pinName(waiting), to: pinName(n) } });
      // An empty pin is a good place to get a random number from, once, at the start.
      if (pin.analogLine && !pin.readLine && !pin.loopReads) return;
      add("readsNothing", pin.pullup || pin.pulldown ? "warn" : "fail", { pin: ref(part, n), line: line(first) }, { pin: pinName(n), where: "wiring" });
    });
  }
  return found;
}

/** How long a pulse is that no servo knows what to do with. */
const oddPulse = (pin: PinUse) => [pin.pulseLeast, pin.pulseMost].find((time) => time > 0 && (time < 4e-4 || time > 2.6e-3));
/** A pin that is on for less than this, and hardly ever, cannot be noticed. */
const BRIEF = 0.005;
const GLIMPSE = 2e-4;
/** Why the program does not make this part do anything. Null when no code could, so the reason is in the wiring. */
export function whyCode(graph: Graph, part: CircuitPart, all: Board[], attempt: (spots: Spot[], lacks: (k: number, level: Level) => boolean) => Setting | "none" | null): Finding | null {
  const spots = all.flatMap(({ part: board }) => pinsNear(graph, board, part).map((n): Spot => ({ board: board.id, n, pin: pinId(board.kind, n) })));
  if (!spots.length) return null;
  const boardOf = (spot: Spot) => all.find((item) => item.part.id === spot.board)!;
  const deeds = (spot: Spot) => boardOf(spot).pins[spot.n];
  // Between pinMode and digitalWrite a pin is LOW for a few millionths of a second. That was not what the code was after.
  const did = (spot: Spot, level: Level | "any") => {
    if (level === "any") return true;
    const use = deeds(spot);
    if (!use.output) return false;
    return level === "high" ? use.high && (use.highFor > GLIMPSE || use.wroteHigh > 0) : level === "low" ? use.low && (use.lowFor > GLIMPSE || use.wroteLow > 0) : use.changes > 1;
  };
  const way = attempt(spots, (k, level) => !did(spots[k], level));
  if (way === "none" || (way === null && spots.some((spot) => did(spot, "high")))) return null;
  const goal: Setting = way ?? spots.map(() => "high");
  let lacking = spots.flatMap((spot, k) => (did(spot, goal[k]) ? [] : [{ spot, level: goal[k] as Level }]));
  const why = (id: string, level: Finding["level"], spot: Spot, vars: Msg["vars"] = {}, more: Partial<Finding> = {}): Finding => ({ id: `code.${id}:${part.id}`, level, part: part.id, where: "code", text: say(boardOf(spot).part, id, { part: { part: part.id }, board: { part: spot.board }, pin: spotRef(spot), ...vars }), ...more });

  const flat = spots.find((spot) => { const use = deeds(spot); return use.pwmLine && !chipOf(boardOf(spot).part.kind).dims.has(spot.n) && use.pwmMost < 128; });
  if (flat) return why("cannotDim", "fail", flat, { line: line(deeds(flat).pwmLine) }, { part: flat.board, pin: flat.pin, id: `code.cannotDim:${flat.board}.${flat.pin}` });
  if (!lacking.length) {
    // Pulses it cannot make sense of are the reason, and are told of already.
    const odd = part.kind === "servo" ? spots.find((spot) => python(boardOf(spot).part) && oddPulse(deeds(spot))) : undefined;
    if (odd) return why("servoPulse", "fail", odd, { line: line(deeds(odd).pwmLine), now: amount(oddPulse(deeds(odd))!, "s") }, { part: odd.board, pin: odd.pin, id: `code.servoPulse:${odd.board}.${odd.pin}` });
    // Each pin has been where it should be, only not for long enough, or not at the same time.
    const quick = spots.findIndex((spot, k) => { if (goal[k] === "any") return false; const use = deeds(spot); const time = goal[k] === "low" ? use.lowFor : use.highFor; return time / (use.changes / 2 + 1) < BRIEF && time < 0.01 * boardOf(spot).seconds; });
    if (quick >= 0) return why("brief", boardOf(spots[quick]).settled ? "fail" : "unknown", spots[quick], { level: levelName(boardOf(spots[quick]).part, goal[quick] as Level), now: amount((goal[quick] === "low" ? deeds(spots[quick]).lowFor : deeds(spots[quick]).highFor) / (deeds(spots[quick]).changes / 2 + 1), "s") });
    // Z17-29: not every line of the program has run, so the board does not count as settled, but its loop has been round three
    // times or more. What it does with these pins has been seen that often, whatever other lines it keeps for later, so it is said
    // as a fault and not as "the app cannot tell yet". Below three rounds the wording above this one holds: not seen is not done.
    const round = spots.every((spot) => boardOf(spot).loops >= 3);
    return why("together", round || spots.every((spot) => boardOf(spot).settled) ? "fail" : "unknown", spots[0]);
  }
  // One side of it hangs on a pin that the code drives, and the other leads to nothing but a pin that the code listens to, as by way of a button: that side was to go to the supply.
  const heard = lacking.find(({ spot }) => { const use = deeds(spot); return !use.output && (use.readLine || use.analogLine); });
  if (heard && spots.some((spot) => deeds(spot).output)) {
    const { spot, level } = heard;
    const board = boardOf(spot).part;
    const to = graph.netOf(board.id, spot.pin);
    const side = graph.parts.find((item) => item.part.id === part.id)!.pins.find((pin) => to !== undefined && reach(graph, [graph.netOf(part.id, pin.id)], { nets: rails(graph), parts: (item, def) => item.id === part.id || def.group === "board" }).has(to));
    // By way of a resistor or another part it may reach that pole all the same. Then the wiring is right, and it is the code that has to do its part.
    const poles = new Set(graph.parts.flatMap(({ part: item, pins }) => pins.filter((pin) => pin.role === (level === "low" ? "minus" : "give")).map((pin) => graph.netOf(item.id, pin.id))));
    const leads = side && [...reach(graph, [graph.netOf(part.id, side.id)], { nets: [], parts: (item, def) => item.id === part.id || def.group === "board" || def.group === "power" })].some((net) => poles.has(net));
    if (side && !leads) return why("noWayBack", "fail", spot, { leg: { part: part.id, pin: side.id }, line: line(deeds(spot).readLine || deeds(spot).analogLine), pole: msg(level === "low" ? "circuit.code.pole.minus" : "circuit.code.pole.plus") }, { id: `${level === "low" ? "noMinus" : "noPlus"}:${part.id}.${side.id}`, pin: side.id, where: "wiring" });
    // Then it is not that pin that is waited for either, but the one that the code drives.
    if (leads && lacking.some((item) => deeds(item.spot).output)) lacking = lacking.filter((item) => item !== heard);
  }
  // noTone() writes LOW to a pin as well, without making it an output.
  const forgot = lacking.find(({ spot, level }) => !deeds(spot).output && (deeds(spot).wroteHigh || deeds(spot).pwmLine || (level === "low" && deeds(spot).wroteLow && !/\bnoTone\b/.test(boardOf(spot).part.code ?? ""))));
  if (forgot) {
    const { spot } = forgot;
    return why("noPinMode", "fail", spot, { line: line(deeds(spot).wroteHigh || deeds(spot).wroteLow || deeds(spot).pwmLine) }, { part: spot.board, pin: spot.pin, id: `code.noPinMode:${spot.board}.${spot.pin}` });
  }
  // A program that has stopped does nothing more, whatever comes after that line.
  const halted = boardOf(lacking[0].spot).uses.find((use) => use.absent || use.strapped >= 0 || use.fault?.stopped);
  if (halted) return why("stopped", halted.absent ? "unknown" : "fail", lacking[0].spot, {}, { part: part.id });
  const { spot, level } = lacking.find((item) => !deeds(item.spot).output) ?? lacking[0];
  const { part: board, pins, loops, seconds, line: at, stuckFor, endless, settled } = boardOf(spot);
  if (!deeds(spot).output && (settled || !mentions(board, spot.n))) {
    // The pin that messages go out on is high all the time, whatever the code does.
    const lit = (pin: PinUse, n: number) => pin.output && ((pin.high && n !== chipOf(board.kind).serial?.[0]) || pin.wroteHigh || pin.pwmLine || pin.servo || pin.tone) && loose(graph, board, n);
    const lone = [...pins.keys()].sort((a, b) => Number(a === chipOf(board.kind).led) - Number(b === chipOf(board.kind).led) || a - b).filter((n) => lit(pins[n], n));
    // With several of them, the first belongs to the first pin that waits, and so on.
    const waits = [...pins.keys()].filter((n) => !pins[n].output && graph.parts.some(({ part: item, def }) => def.output && pinsNear(graph, board, item).includes(n)));
    const other = lone[Math.min(lone.length - 1, Math.max(0, waits.indexOf(spot.n)))];
    if (other !== undefined) {
      const { wroteHigh, pwmLine, servo, tone, outputLine } = pins[other];
      return why("wrongPin", "fail", spot, { pin: ref(board, other), to: spotRef(spot), line: line(wroteHigh || pwmLine || servo || tone || outputLine) }, { part: board.id, where: "wiring", ...(other < pinsOf(board) ? { move: { from: spot.pin, to: pinId(board.kind, other) } } : {}) });
    }
    if (loops >= 3) return why("neverUsed", "fail", spot);
  }
  // The program was only followed for a while. What it would have done later is not known.
  const now = { level: levelName(board, level), now: amount(Number(seconds.toPrecision(2)), "s") };
  if (endless) return why("endless", "fail", spot, { ...now, line: line(at) });
  if (loops < (settled ? 2 : 3) && at) return why("waiting", "unknown", spot, { ...now, line: line(at), long: amount(Number(stuckFor.toPrecision(2)), "s") });
  return settled ? why("never", "fail", spot, now) : why("neverYet", "unknown", spot, now);
}

/** "The code did its share": the pins it turned on that lead to these parts. */
export const codeDid = (graph: Graph, parts: CircuitPart[], all: Board[]): Finding[] => all.flatMap(({ part: board, pins }) => [...new Set(parts.flatMap((part) => pinsNear(graph, board, part)))].filter((n) => pins[n].output && (pins[n].high || pins[n].low)).slice(0, 4)
  .map((n): Finding => ({ id: `code.did:${board.id}.${pinId(board.kind, n)}`, level: "ok", part: board.id, pin: pinId(board.kind, n), where: "code", text: say(board, "did", { pin: ref(board, n), line: line(pins[n].wroteHigh || pins[n].wroteLow || pins[n].pwmLine || pins[n].servo || pins[n].tone || pins[n].outputLine) }) })));
