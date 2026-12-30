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

/** A plain typed number, or what is wrong with it. */
export function readNumber(raw: string): Evaluated {
  const text = raw.trim();
  if (!text) return { error: msg("build.expr.empty") };
  const unclear = text.match(UNCLEAR);
  if (unclear) return { error: msg("build.expr.comma", { found: unclear[0] }) };
  const value = /^[-+]?(\d+[.,]?\d*|[.,]\d+)(e[-+]?\d+)?$/i.test(text) ? Number(text.replace(",", ".")) : NaN;
  return Number.isFinite(value) ? { value } : { error: msg("build.expr.notNumber") };
}
/** What is used of a typed number: nothing when it is no number or out of range, and the nearest whole one for things that are counted. */
export function usedNumber(typed: string, min: number, max: number, whole = false): number | undefined {
  const { value } = readNumber(typed);
  return value === undefined || value < min || value > max ? undefined : whole ? Math.round(value) : value;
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
