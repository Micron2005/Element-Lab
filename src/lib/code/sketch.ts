import { SKETCH } from "./link";

/**
 * What the Arduino program does to code before it is compiled, and what the compiler's answers mean.
 * Nothing here runs the code.
 */

/** The code with comments, text and # lines blanked out, every character still in its place. */
export function bare(code: string, hash?: (at: number, end: number) => void): string {
  const out = code.split("");
  const blank = (from: number, to: number) => { for (let k = from; k < to; k += 1) if (out[k] !== "\n") out[k] = " "; };
  let lineStart = true;
  for (let k = 0; k < code.length;) {
    const two = code.slice(k, k + 2);
    let end = k + 1;
    if (two === "//") { end = code.indexOf("\n", k); if (end < 0) end = code.length; blank(k, end); }
    else if (two === "/*") { end = code.indexOf("*/", k + 2); end = end < 0 ? code.length : end + 2; blank(k, end); }
    else if (code[k] === '"' || code[k] === "'") {
      while (end < code.length && code[end] !== code[k] && code[end] !== "\n") end += code[end] === "\\" ? 2 : 1;
      end = Math.min(code.length, code[end] === code[k] ? end + 1 : end);
      blank(k + 1, end - 1);
    } else if (code[k] === "#" && lineStart) {
      while (end < code.length && (code[end] !== "\n" || code[end - 1] === "\\")) end += 1;
      hash?.(k, end);
      blank(k, end);
    }
    if (code[k] === "\n") lineStart = true;
    else if (/\S/.test(code[k])) lineStart = false;
    k = end;
  }
  return out.join("");
}

const NOT_A_FUNCTION = /^\s*(?:class|struct|union|enum|namespace|extern|template|typedef|using|if|for|while|switch|do|else|return)\b|=|::|\boperator\b/;
/** The name in "int twice(int a)". Read from the back, so that a page of prose above the code takes no longer than the code. */
function nameOf(head: string): string | null {
  const all = head.trim();
  if (!all.endsWith(")")) return null;
  let [depth, open] = [0, all.length - 1];
  for (; open >= 0; open -= 1) {
    if (all[open] === ")") depth += 1;
    else if (all[open] === "(") depth -= 1;
    if (!depth) break;
  }
  const before = all.slice(0, Math.max(0, open)).trimEnd();
  let start = before.length;
  while (start > 0 && /\w/.test(before[start - 1])) start -= 1;
  const [type, name] = [before.slice(0, start), before.slice(start)];
  return /^[A-Za-z_]\w*$/.test(name) && /^[A-Za-z_][\w<>, \s*&]*$/.test(type) && /[\s*&]$/.test(type) ? name : null;
}
/** Functions written at the top level: where each begins, and its first line as a promise that it will come. */
export function functions(code: string): { at: number; promise: string; name: string }[] {
  const text = bare(code);
  const found: { at: number; promise: string; name: string }[] = [];
  let [depth, from] = [0, 0];
  for (let k = 0; k < text.length; k += 1) {
    const c = text[k];
    if (c === "{") {
      if (depth === 0) {
        const head = text.slice(from, k);
        const name = nameOf(head);
        if (name && !NOT_A_FUNCTION.test(head)) found.push({ at: from + head.search(/\S/), promise: `${head.trim().replace(/\s+/g, " ")};`, name });
      }
      depth += 1;
    } else if (c === "}") {
      depth = Math.max(0, depth - 1);
      if (depth === 0) from = k + 1;
    } else if (c === ";" && depth === 0) from = k + 1;
  }
  return found;
}

/** One side of an #if: which one, and the # lines that lead to it. */
interface Side { id: number; lines: string[] }
/** The # lines that matter to a promise: what each function is inside of, and the names given to values. */
function hashes(code: string, places: number[]): { sides: Side[][]; names: { at: number; name: string; value: string }[] } {
  const lines: { at: number; text: string }[] = [];
  bare(code, (at, end) => lines.push({ at, text: code.slice(at, end).replace(/\/\*[^]*?(?:\*\/|$)|\/\/.*/g, " ").trimEnd() }));
  const names: { at: number; name: string; value: string }[] = [];
  let open: Side[] = [];
  let next = 0;
  const sides = places.map((place) => {
    for (; next < lines.length && lines[next].at < place; next += 1) {
      const { text } = lines[next];
      if (/^#\s*if/.test(text)) open = [...open, { id: next, lines: [text] }];
      else if (/^#\s*el/.test(text) && open.length) open = [...open.slice(0, -1), { id: next, lines: [...open[open.length - 1].lines, text] }];
      else if (/^#\s*endif/.test(text)) open = open.slice(0, -1);
    }
    return open;
  });
  for (const { at, text } of lines) {
    const [, name, value] = /^#\s*define\s+(\w+)[ \t]+([^]+)$/.exec(text) ?? [];
    if (name) names.push({ at, name, value: value.replace(/\\\n/g, " ").trim() });
  }
  return { sides, names };
}

/**
 * The source as the compiler gets it. Lines and columns stay those of the code.
 * All functions are promised before the first. If that one is inside an #if it may be left out, so they are promised again
 * further on, until a place that always counts. Names #defined later on are filled in, as the Arduino program does.
 */
export function wrap(code: string): string {
  const all = functions(code);
  const { sides, names } = hashes(code, all.map((item) => item.at));
  const promises = (place: number, later = names.filter((item) => item.at > all[place].at)) => all.map(({ at, promise }, k) => {
    let text = promise;
    for (let round = 0; later.length && round < 4; round += 1) for (const item of later) if (item.at < at && text.includes(item.name)) text = text.replace(new RegExp(`\\b${item.name}\\b`, "g"), () => item.value);
    const inside = sides[k].filter((side) => !sides[place].some((other) => other.id === side.id));
    return [...inside.flatMap((side) => side.lines), text, ...inside.map(() => "#endif")].join("\n");
  }).join("\n");
  let out = `#include <Arduino.h>\n#line 1 "${SKETCH}"\n`;
  let from = 0;
  const done = new Set<number>();
  for (let k = 0; k < all.length && done.size < 20; k += 1) {
    const side = sides[k].at(-1)?.id ?? -1;
    if (done.has(side)) continue;
    done.add(side);
    const { at } = all[k];
    const before = code.slice(0, at);
    out += `${code.slice(from, at)}\n${promises(k)}\n#line ${before.split("\n").length} "${SKETCH}"\n${" ".repeat(at - (before.lastIndexOf("\n") + 1))}`;
    from = at;
    if (side < 0) break;
  }
  return `${out}${code.slice(from)}\n`;
}

/** The message is "code.mistake.<id>". Lines count from 1; 0 when it is about the whole program. */
export interface Mistake {
  id: string;
  line: number;
  column: number;
  /** It runs all the same, but probably not as meant. */
  mild?: boolean;
  name?: string;
  better?: string;
  /** The compiler's own words. */
  raw: string;
}

const KNOWN = ("setup loop pinMode digitalWrite digitalRead analogWrite analogRead analogReference delay delayMicroseconds millis micros pulseIn pulseInLong shiftIn shiftOut tone noTone attachInterrupt detachInterrupt digitalPinToInterrupt "
  + "interrupts noInterrupts map constrain random randomSeed min max abs sq sqrt pow sin cos tan round floor ceil bitRead bitWrite bitSet bitClear bit lowByte highByte isDigit isAlpha HIGH LOW INPUT OUTPUT INPUT_PULLUP LED_BUILTIN A0 A1 A2 A3 A4 A5 "
  + "RISING FALLING CHANGE Serial String Servo Wire SPI Stepper true false int long float double char byte bool boolean word void unsigned const static volatile if else for while do switch case break continue return default sizeof struct PROGMEM F").split(" ");
const MEMBERS = "begin end print println write read available peek flush parseInt parseFloat readString readStringUntil setTimeout find attach detach attached writeMicroseconds readMicroseconds length charAt indexOf substring toInt toFloat equals setSpeed step".split(" ");
export const LIBRARIES = ["Servo.h", "Stepper.h", "EEPROM.h", "Arduino.h", "Wire.h", "SPI.h", "SoftwareSerial.h", "Adafruit_GFX.h", "Adafruit_SSD1306.h", "Adafruit_ILI9341.h", "Adafruit_NeoPixel.h", "Adafruit_BME280.h", "Adafruit_MPU6050.h", "Adafruit_Sensor.h", "Adafruit_PWMServoDriver.h",
  "FastLED.h", "LiquidCrystal.h", "LiquidCrystal_I2C.h", "LedControl.h", "DHT.h", "OneWire.h", "DallasTemperature.h", "NewPing.h", "BH1750.h", "HX711.h", "RTClib.h", "MFRC522.h", "SD.h", "TinyGPS++.h", "IRremote.hpp", "Keypad.h", "Encoder.h", "AccelStepper.h"];

const steps = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
};
/** The name that was probably meant. */
export function meant(name: string, among: readonly string[]): string | undefined {
  const low = name.toLowerCase();
  const same = among.find((item) => item !== name && item.toLowerCase() === low);
  if (same) return same;
  if (name.length < 4) return name.length === 3 ? among.find((item) => item.length === 3 && [...item].sort().join() === [...name].sort().join() && item !== name) : undefined;
  let [best, least] = [undefined as string | undefined, name.length < 7 ? 2 : 3];
  for (const item of among) if (item !== name && Math.abs(item.length - name.length) < least) {
    const far = steps(low, item.toLowerCase());
    if (far < least) [best, least] = [item, far];
  }
  return best;
}

/** Where the last bit of code before this place ends. A missing ; belongs there, not where the compiler noticed. */
function endBefore(code: string, line: number, column: number): { line: number; column: number } {
  const lines = bare(code).split("\n");
  let row = Math.min(line, lines.length) - 1;
  let text = (lines[row] ?? "").slice(0, Math.max(0, column - 1));
  while (row > 0 && !text.trim()) text = lines[row -= 1];
  return { line: row + 1, column: text.trimEnd().length };
}

/** The { that has no } of its own. When the lines are indented, the first pair that does not line up gives it away. */
export function unclosed(code: string): { line: number; column: number } | null {
  const lines = bare(code).split("\n");
  const open: { line: number; column: number; indent: number }[] = [];
  for (const [row, text] of lines.entries()) {
    const indent = text.search(/\S/);
    for (let k = 0; k < text.length; k += 1) {
      if (text[k] === "{") open.push({ line: row + 1, column: k + 1, indent });
      if (text[k] !== "}") continue;
      const was = open.pop();
      if (!was) return null;
      if (k === indent && was.line !== row + 1 && indent < was.indent) return { line: was.line, column: was.column };
    }
  }
  const last = open.at(-1);
  return last ? { line: last.line, column: last.column } : null;
}

const RULES: [RegExp, id: string][] = [
  [/^expected (?:'[,;]'(?: or )?)*';'?(?: or '[^']*')* (?:before|at end)|^expected ',' or ';' before|^expected initializer before|^expected ';'/, "semicolon"],
  [/^a function-definition is not allowed here|^expected '}' at end of input/, "unclosed"],
  [/^expected declaration before '}'/, "extraBrace"],
  [/^expected '\)'/, "paren"],
  [/^expected '\('/, "openParen"],
  [/^'else' without a previous 'if'/, "elseAlone"],
  [/^expected unqualified-id before|^expected constructor, destructor, or type conversion/, "outside"],
  [/^'([^']+)' was not declared in this scope/, "name"],
  [/^'([^']+)' does not name a type/, "type"],
  [/ has no member named '([^']+)'/, "member"],
  [/^too few arguments to function '[^(]*?(\w+)\(/, "few"],
  [/^too many arguments to function '[^(]*?(\w+)\(/, "many"],
  [/^no matching function for call to '[^(]*?(\w+)\(/, "match"],
  [/^([\w./-]+): No such file or directory/, "library"],
  [/^lvalue required as left operand of assignment|^assignment of read-only variable '([^']+)'/, "fixed"],
  [/^suggest parentheses around assignment used as truth value/, "assign"],
  [/^missing terminating/, "quote"],
  [/^character constant too long|^multi-character character constant/, "singleQuotes"],
  [/^(?:redefinition|redeclaration) of '(?:[^'(]*?)(\w+)(?:\([^']*)?'|^conflicting declaration '[^']*?(\w+)'/, "twice"],
  [/^stray '/, "stray"],
  [/^suggest braces around empty body/, "emptyBody"],
  [/^large integer implicitly truncated|^overflow in (?:implicit constant conversion|constant expression)|^integer overflow in expression|^integer constant is too large/, "overflow"],
  [/^no return statement in function returning non-void/, "noReturn"],
  [/^division by zero/, "zero"],
  [/^'([^']+)' (?:is|may be) used uninitialized/, "unset"],
  [/^this '(\w+)' clause does not guard/, "guard"],
  [/^invalid conversion from|^cannot convert|^invalid operands|^could not convert/, "kind"],
];

/** Every mistake the compiler or the linker reported, the likeliest cause first. */
export function explain(code: string, said: string): Mistake[] {
  const found: Mistake[] = [];
  const lines = said.split("\n");
  const own = [...new Set(bare(code).match(/[A-Za-z_]\w*/g) ?? [])];
  const uses = (name: string) => bare(code).match(new RegExp(`\\b${name}\\b`, "g"))?.length ?? 0;
  for (const [k, text] of lines.entries()) {
    const undefined_ = /undefined reference to `(\w+)/.exec(text);
    if (undefined_) {
      const name = undefined_[1];
      const id = name === "loop" ? "noLoop" : name === "setup" ? "noSetup" : "notWritten";
      if (!found.some((item) => item.id === id && item.name === name)) found.push({ id, line: Number(/sketch\.ino:(\d+):/.exec(text)?.[1] ?? 0), column: 0, name, better: id === "notWritten" ? undefined : functions(code).map((item) => item.name).find((item) => meant(item, [name])), raw: text.trim() });
      continue;
    }
    // More variables or more code than the chip has room for.
    const over = /not within region `(data|text)'|region `(data|text)' overflowed/.exec(text);
    if (over) {
      const id = (over[1] ?? over[2]) === "data" ? "tooMuch" : "tooLong";
      if (!found.some((item) => item.id === id)) found.push({ id, line: 0, column: 0, raw: text.trim() });
      continue;
    }
    const match = /^(.*?):(\d+):(\d+): (?:fatal )?(error|warning): (.*)$/.exec(text);
    if (!match) continue;
    let [line, column] = [Number(match[2]), Number(match[3])];
    const [words, mild] = [match[5].replace(/ \[-W[^\]]*\]$/, ""), match[4] === "warning"];
    if (match[1] !== SKETCH) {
      // Something like HIGH stands for text in another file. What matters is where the code uses it.
      const next = lines.slice(k + 1).findIndex((item) => /: (?:fatal )?(?:error|warning): /.test(item));
      const notes = lines.slice(k + 1, next < 0 ? undefined : k + 1 + next).map((item) => new RegExp(`^${SKETCH}:(\\d+):(\\d+): note: in expansion`).exec(item)).find(Boolean);
      if (!notes) { if (!mild) found.push({ id: "other", line: 0, column: 0, raw: text }); continue; }
      [line, column] = [Number(notes[1]), Number(notes[2])];
    }
    const rule = RULES.find(([is]) => is.test(words));
    const parts = rule?.[0].exec(words);
    const item: Mistake = { id: rule?.[1] ?? "other", line, column, mild: mild || undefined, name: parts?.slice(1).find(Boolean), raw: `${SKETCH}:${line}:${column}: ${words}` };
    if (item.id === "semicolon" && /\bfor\s*\(/.test(bare(code).split("\n")[line - 1] ?? "")) item.id = "forParts";
    if (item.id === "semicolon") Object.assign(item, endBefore(code, line, column));
    if (item.id === "unclosed") {
      const at = unclosed(code);
      if (at) Object.assign(item, at);
    }
    if (item.id === "quote" && item.mild) continue;
    if (item.id === "library") {
      item.better = meant(item.name!, LIBRARIES);
      if (item.better) item.id = "libraryName";
    }
    if ((item.id === "name" || item.id === "type") && LIBRARIES.includes(`${item.name}.h`)) item.id = "needsLibrary";
    if (item.id === "name" || item.id === "type") {
      // A name of their own only counts when it is used elsewhere too: the misspelt one is in the code as well.
      item.better = meant(item.name!, [...KNOWN, ...own.filter((name) => uses(name) > uses(item.name!))]) ?? meant(item.name!, own.filter((name) => name !== item.name && uses(name) >= 1));
      if (item.better) item.id = "spelling";
      else if (item.id === "type" && KNOWN.includes(item.name!)) item.id = "outside";
      else if (item.id === "type" && /^\s*(?:\(|\.|=|\[)/.test((code.split("\n")[line - 1] ?? "").slice(column - 1 + item.name!.length))) item.id = "outside";
    }
    if (item.id === "member") {
      item.better = meant(item.name!, MEMBERS);
      if (item.better) item.id = "spelling";
    }
    // One slip often sets off a row of complaints.
    if (!found.some((other) => (other.line === item.line && !other.mild === !item.mild) || (other.id === "unclosed" && item.id === "unclosed") || (other.id === item.id && other.name && other.name === item.name))) found.push(item);
  }
  // After a missing ; or ", what follows it makes no sense to the compiler either.
  const text = bare(code).split("\n");
  const words = (item: Mistake) => item.raw.replace(/^\S+ /, "");
  const lost = (item: Mistake) => found.some((other) => other !== item && (other.id === "semicolon" || other.id === "quote") && !other.mild && item.line > other.line && (item.id === "other" || words(item) === words(other))
    && !text.slice(other.line, item.line - 1).some((row) => row.trim()));
  const hard = found.filter((item) => !item.mild && !lost(item)).sort((a, b) => a.line - b.line);
  const missing = hard.find((item) => item.id === "unclosed");
  if (missing) return [missing];
  return [...hard, ...found.filter((item) => item.mild), ...advice(code).filter((item) => !found.some((other) => other.id === item.id && other.line === item.line))].slice(0, 8);
}

/** Things the compiler does not mind but a person will: said before the board does something odd. */
function advice(code: string): Mistake[] {
  const text = bare(code);
  const found: Mistake[] = [];
  const at = (index: number) => { const before = text.slice(0, index).split("\n"); return { line: before.length, column: before.at(-1)!.length + 1 }; };
  for (const match of text.matchAll(/\b(if|for|while)\s*\(/g)) {
    let [depth, k] = [0, match.index + match[0].length - 1];
    for (; k < text.length; k += 1) { if (text[k] === "(") depth += 1; else if (text[k] === ")" && (depth -= 1) === 0) break; }
    const rest = /^\)\s*;[^\S\n]*\n?\s*\{/.exec(text.slice(k));
    if (rest) found.push({ id: "emptyBody", ...at(k + 1), mild: true, name: match[1], raw: `${match[1]} (…);` });
  }
  // Lined up as if the "if" counted for both lines. Without { } it only counts for the first.
  const rows = text.split("\n");
  const indent = (row: string) => row.search(/\S/);
  for (let k = 0; k + 2 < rows.length; k += 1) {
    const [head, first, second] = [rows[k], rows[k + 1], rows[k + 2]];
    if (/^\s*(?:\}\s*)?(?:else\s+)?(?:if|for|while)\s*\(.*\)\s*$/.test(head) && /;\s*$/.test(first) && indent(first) > indent(head) && indent(second) === indent(first)) found.push({ id: "guard", line: k + 3, column: indent(second) + 1, mild: true, name: /if|for|while/.exec(head)![0], raw: rows[k].trim() });
  }
  return found;
}
