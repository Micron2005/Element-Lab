import { msg, type Msg, type NamedSize } from "./types";

export type Evaluated = { value: number; error?: undefined } | { value?: undefined; error: Msg };

export const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,23}$/;
const MAX_LENGTH = 120;
const MAX_DEPTH = 30;

const fail = (key: string, vars?: Msg["vars"]): never => {
  throw msg(key, vars);
};

/** Numbers, names, + - * / and brackets. Nothing else, so a design file can never run code. */
function parse(text: string, lookup: (name: string) => number): number {
  const tokens = text.match(/\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+|[A-Za-z_][A-Za-z0-9_]*|[-+*/()]|\S/g) ?? [];
  let at = 0;
  let depth = 0;

  function atom(): number {
    if ((depth += 1) > MAX_DEPTH) fail("build.expr.tooDeep");
    const token = tokens[at++];
    let value: number;
    if (token === undefined) return fail("build.expr.unfinished");
    if (token === "-") value = -atom();
    else if (token === "+") value = atom();
    else if (token === "(") {
      value = sum();
      if (tokens[at++] !== ")") fail("build.expr.bracket");
    } else if (/^[\d.]/.test(token) && token !== ".") value = Number(token);
    else if (/^[A-Za-z_]/.test(token)) value = lookup(token);
    else return fail("build.expr.unexpected", { found: token });
    depth -= 1;
    return value;
  }
  function product(): number {
    let value = atom();
    while (tokens[at] === "*" || tokens[at] === "/") {
      const divide = tokens[at++] === "/";
      const next = atom();
      if (divide && next === 0) fail("build.expr.zero");
      value = divide ? value / next : value * next;
    }
    return value;
  }
  function sum(): number {
    let value = product();
    while (tokens[at] === "+" || tokens[at] === "-") value = tokens[at++] === "+" ? value + product() : value - product();
    return value;
  }

  const value = sum();
  if (at < tokens.length) fail("build.expr.unexpected", { found: tokens[at] });
  return value;
}

/** "1,000" is a thousand to some people and one to others, so it is asked about, never guessed. */
const UNCLEAR = /(?<![\d.,])[1-9]\d{0,2}(?:,\d{3})+(?![\d,])/;

/** The language a number is typed in. */
export type NumberLocale = "en" | "es";
const GROUP_SPACES = /[ \u00a0\u2009\u202f]/g;
const SPACED_GROUPS = /^[-+]?[1-9]\d{0,2}(?:[ \u00a0\u2009\u202f]\d{3})+(?:[.,]\d*)?$/;
const ONE_SIGN = /^[-+]?(\d+[.,]?\d*|[.,]\d+)(e[-+]?\d+)?$/i;
/** Thousands parted by one sign, and after them the decimals behind the other. */
const GROUPED = { en: /^[-+]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d*)?$/, es: /^[-+]?[1-9]\d{0,2}(?:\.\d{3})+(?:,\d*)?$/ } as const;
/**
 * Three decimals that end in a zero, behind one to three digits: "2.000" in English, "2,500" in Spanish. Nobody needs that zero for a decimal,
 * and it is how the other language writes thousands. The app itself never prints one, so what it prints is never asked about.
 */
const TRAP = { en: /^[-+]?[1-9]\d{0,2}\.\d\d0$/, es: /^[-+]?[1-9]\d{0,2},\d\d0$/ } as const;

/** A number the way the boxes show it: plain digits, six that count, no sign between thousands, and a comma for the decimals in Spanish. */
export function writeNumber(value: number, locale: NumberLocale = "en"): string {
  if (!Number.isFinite(value)) return "";
  const six = Number(value.toPrecision(6));
  const size = Math.abs(six);
  // Very small and very large numbers would come out as "1e-7".
  const text = size !== 0 && size < 1e-6 ? six.toFixed(Math.min(100, 5 - Math.floor(Math.log10(size)))).replace(/\.?0+$/, "") : size >= 1e21 ? BigInt(six).toString() : String(six);
  return locale === "es" ? text.replace(".", ",") : text;
}

/**
 * A plain typed number, or what is wrong with it.
 * With a language it is read as that language writes it, and as the app prints it there. English: a point for the decimals, commas between
 * thousands ("1,000" is a thousand). Spanish: a comma for the decimals, points between thousands ("2.000" is two thousand). In both a space
 * may part groups of three, and where a sign cannot be between thousands it is the decimal sign ("2,5" in English, "0.5" in Spanish).
 * A form that could well be meant the other way round is asked about, never guessed.
 * Without a language it is a number as a size is written in a design, which is the same for everyone: there "1,000" is asked about.
 * The Bench reads its boxes by the same rule (`typedNumber` in bench/custom.ts), only without asking; a test holds the two together.
 */
export function readNumber(raw: string, locale?: NumberLocale): Evaluated {
  let text = raw.trim();
  if (!text) return { error: msg("build.expr.empty") };
  const done = (value: number): Evaluated => (Number.isFinite(value) ? { value } : { error: msg("build.expr.notNumber") });
  if (!locale) {
    const unclear = text.match(UNCLEAR);
    if (unclear) return { error: msg("build.expr.comma", { found: unclear[0] }) };
    return done(ONE_SIGN.test(text) ? Number(text.replace(",", ".")) : NaN);
  }
  if (text.search(GROUP_SPACES) >= 0) {
    if (!SPACED_GROUPS.test(text)) return { error: msg("build.expr.notNumber") };
    text = text.replace(GROUP_SPACES, "");
  }
  const [group, decimal] = locale === "es" ? [".", ","] : [",", "."];
  if (GROUPED[locale].test(text)) return done(Number(text.replaceAll(group, "").replace(decimal, ".")));
  if (!ONE_SIGN.test(text)) return { error: msg("build.expr.notNumber") };
  const value = Number(text.replace(",", "."));
  if (TRAP[locale].test(text) && Number.isFinite(value)) {
    return { error: msg("build.expr.unclear", { found: text, one: writeNumber(value, locale), other: writeNumber(value * 1000, locale) }) };
  }
  return done(value);
}
/** What is used of a typed number: nothing when it is no number or out of range, and the nearest whole one for things that are counted. */
export function usedNumber(typed: string, min: number, max: number, whole = false, locale?: NumberLocale): number | undefined {
  const { value } = readNumber(typed, locale);
  return value === undefined || value < min || value > max ? undefined : whole ? Math.round(value) : value;
}
/** A number inside a sum as somebody types it: digits with points and commas, not part of a name. */
const TYPED_NUMBER = /(?<![\w.,])(?:\d[\d.,]*|[.,]\d[\d.,]*)(?:[eE][-+]?\d+)?(?![\w.,])/g;
/** A number inside a sum as the design keeps it: a point for the decimals and nothing between thousands. */
const KEPT_NUMBER = /(?<![\w.,])(?:\d+\.\d*|\.\d+)(?![\w.,])/g;

/**
 * What is typed in a size box, as the sum the design keeps. A size is a sum, the same for everyone who opens the design: a point for the
 * decimals, nothing between thousands. Each number in it is read as the number boxes read one in the reader's language. Spanish: "1.000.000"
 * is a million, "2.000" two thousand, "2,5" and "2.5" two and a half, and "2,500" is asked about. English: "1,000" is a thousand, "2,5" and
 * "2.5" two and a half, and "2.000" is asked about. Names, signs and brackets stay as typed, and so does a number that cannot be read, so
 * that the box can say what is wrong with it. One number alone may have spaces between its thousands, as in the number boxes.
 */
export function readSum(typed: string, locale: NumberLocale): { text: string; error?: undefined } | { text?: undefined; error: Msg } {
  const alone = SPACED_GROUPS.test(typed.trim()) ? typed.trim().replace(GROUP_SPACES, "") : typed;
  const [group, decimal] = locale === "es" ? [".", ","] : [",", "."];
  let error: Msg | undefined;
  const text = alone.replace(TYPED_NUMBER, (found) => {
    const [digits, power = ""] = found.split(/(?=[eE])/);
    const read = readNumber(digits, locale);
    if (read.error) { if (read.error.key === "build.expr.unclear") error ??= read.error; return found; }
    if (GROUPED[locale].test(digits)) return digits.replaceAll(group, "").replace(decimal, ".") + power;
    return digits.replace(",", ".") + power;
  });
  return error ? { error } : { text };
}

/**
 * A sum from the design as its box shows it: in Spanish with a comma for the decimals, and in neither language in a form that would be
 * asked about when it is typed ("2.500" is shown as 2.5, or 2,5), so that what a box shows can always be read back.
 */
export function showSum(kept: string, locale: NumberLocale): string {
  return kept.replace(KEPT_NUMBER, (found) => (TRAP.en.test(found) ? writeNumber(Number(found), locale) : locale === "es" ? found.replace(".", ",") : found));
}

export function evaluate(raw: string, names: ReadonlyMap<string, Evaluated>): Evaluated {
  // "2,5" is how many people type 2.5.
  const unclear = raw.match(UNCLEAR);
  if (unclear) return { error: msg("build.expr.comma", { found: unclear[0] }) };
  const text = raw.trim().replace(/(\d),(\d)/g, "$1.$2");
  if (!text) return { error: msg("build.expr.empty") };
  if (text.length > MAX_LENGTH) return { error: msg("build.expr.tooDeep") };
  try {
    const value = parse(text, (name) => {
      const found = names.get(name);
      if (!found) return fail("build.expr.unknownName", { name });
      if (found.error) return fail("build.expr.badName", { name });
      return found.value;
    });
    return Number.isFinite(value) && Math.abs(value) < 1e9 ? { value } : { error: msg("build.expr.tooBig") };
  } catch (error) {
    if (error && typeof error === "object" && "key" in error) return { error: error as Msg };
    throw error;
  }
}

export const namesIn = (text: string): string[] => text.match(/[A-Za-z_][A-Za-z0-9_]*/g)?.filter((n) => !/^\d/.test(n)) ?? [];

/** Works out every named size. A name can use other names, in any order, but not itself. */
export function resolveNames(list: readonly NamedSize[]): Map<string, Evaluated> {
  const source = new Map(list.map((item) => [item.name, item.value]));
  const done = new Map<string, Evaluated>();
  const visiting = new Set<string>();
  const visit = (name: string): void => {
    if (done.has(name) || !source.has(name)) return;
    if (visiting.has(name)) {
      done.set(name, { error: msg("build.expr.loop", { name }) });
      return;
    }
    visiting.add(name);
    const text = source.get(name)!;
    for (const other of namesIn(text)) visit(other);
    visiting.delete(name);
    if (!done.has(name)) done.set(name, evaluate(text, done));
  };
  for (const { name } of list) visit(name);
  return done;
}
