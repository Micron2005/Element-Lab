import type { Compiled } from "../code/compile";
import type { PyProgram } from "../code/program";
import type { Mistake } from "../code/sketch";
import { install } from "./builtins";
import { type Code, type MakeFunction, NAME, GLOBAL, SET_GLOBAL, SET_NAME, IMPORT_ALL } from "./compile";
import { madeOf } from "./machine";
import { KEYWORDS, Wrong } from "./parse";
import { Vm } from "./vm";

export interface Checked extends Omit<Compiled, "program"> { program?: PyProgram }

/** Has every part of the code been run? What each function does by itself at its very end does not count. */
export const everyLine = (code: string, ran: Uint8Array): boolean => [...codes(madeOf(code).main)].every((one) => one.op.every((_, k) => ran[one.from + k] || k >= one.op.length - 2));

/** Every function in the code, and the code around them. */
function* codes(code: Code): Generator<Code> {
  yield code;
  for (const arg of code.arg) if (arg && typeof arg === "object" && "code" in arg) yield* codes((arg as MakeFunction).code);
}
let given: Set<string> | undefined;
/** What every program has at hand. */
function atHand(): Set<string> {
  if (!given) {
    const vm = new Vm(madeOf("pass"), { slow: 1, single: true, heap: 1e5, deepest: 40, say: () => undefined, module: () => null }, install);
    given = new Set([...vm.builtins.keys(), "input", "__name__", "__file__", "open", "eval", "exec", "__import__", "__build_class__", "__module__", "__qualname__"]);
  }
  return given;
}
/** What an Arduino word is in MicroPython. */
const ARDUINO: Record<string, string> = { pinMode: "Pin(…, Pin.OUT)", digitalWrite: "pin.value(1)", digitalRead: "pin.value()", analogWrite: "PWM, duty_u16()", analogRead: "ADC, read_u16()", delay: "time.sleep_ms()", delayMicroseconds: "time.sleep_us()", millis: "time.ticks_ms()", micros: "time.ticks_us()", Serial: "print()", HIGH: "1", LOW: "0", OUTPUT: "Pin.OUT", INPUT: "Pin.IN", INPUT_PULLUP: "Pin.PULL_UP", tone: "PWM, freq()", Servo: "PWM, duty_ns()" };
/** How many letters have to be changed, up to 3. Two neighbours that changed places count as one change, as in "tmie" for "time". */
function apart(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let [before, row]: number[][] = [[], Array.from({ length: b.length + 1 }, (_, k) => k)];
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    [before, row] = [row, next];
  }
  return Math.min(3, row[b.length]);
}
/** The closest of these names, or none when all are far. Of two that are as close, the one that comes first wins. */
export function nearest(name: string, all: Iterable<string>): string {
  let [best, least] = ["", Math.min(3, Math.max(2, Math.ceil(name.length / 3) + 1))];
  for (const other of all) {
    const far = other.toLowerCase() === name.toLowerCase() ? 0.5 : apart(name, other);
    if (far < least) [best, least] = [other, far];
  }
  return best;
}

/** Names that nothing in the code makes. MicroPython only finds out when it gets to that line, which may be after hours. */
function unknown(main: Code): Mistake[] {
  const all = [...codes(main)];
  if (all.some((code) => code.op.includes(IMPORT_ALL))) return [];
  // What the program itself brings in or makes comes first: of two names as close, that is the one that was meant.
  const made = new Set<string>();
  for (const code of all) code.op.forEach((op, k) => { if (op === SET_NAME || op === SET_GLOBAL) made.add(code.arg[k] as string); });
  for (const name of atHand()) made.add(name);
  const seen = new Set<string>();
  return all.flatMap((code) => code.op.flatMap((op, k): Mistake[] => {
    const name = code.arg[k] as string;
    if ((op !== NAME && op !== GLOBAL) || made.has(name) || seen.has(name)) return [];
    seen.add(name);
    if (ARDUINO[name]) return [{ id: "py.arduino", line: code.line[k], column: 1, mild: true, name, better: ARDUINO[name], raw: `NameError: name '${name}' isn't defined` }];
    return [{ id: ["machine", "time", "math", "random", "json", "sys", "Pin", "PWM", "ADC", "sleep"].includes(name) ? "py.needsImport" : "py.name", line: code.line[k], column: 1, mild: true, name, better: nearest(name, [...code.locals, ...code.cells, ...made].filter((item) => !item.startsWith("_"))), raw: `NameError: name '${name}' isn't defined` }];
  }));
}

/** Reads the code the way the board does before it runs it. */
export function check(code: string): Checked {
  try {
    const { main } = madeOf(code);
    return { program: { lang: "python", code }, mistakes: unknown(main), said: "" };
  } catch (error) {
    if (error instanceof Wrong) {
      // Tabs and spaces look the same, and that is mostly why lines that seem to match do not.
      const tabs = ["indent", "dedent", "needBlock"].includes(error.id) && /^\t/m.test(code) && /^ /m.test(code);
      return { mistakes: [{ id: `py.${tabs ? "tabs" : error.id}`, line: error.line, column: error.column, name: error.name, better: error.better || (KEYWORDS.has(error.name) ? "" : nearest(error.name, KEYWORDS)), raw: error.raw }], said: "" };
    }
    if (error instanceof RangeError) return { mistakes: [{ id: "py.tooDeep", line: 0, column: 0, raw: error.message }], said: "" };
    throw error;
  }
}
