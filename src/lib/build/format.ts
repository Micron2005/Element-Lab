import { MM_PER } from "./resolve";
import type { Length, Msg, Unit } from "./types";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** Three figures at most: more would claim a certainty these estimates do not have. */
export function nice(value: number, locale: string): string {
  if (!Number.isFinite(value)) return "∞";
  const size = Math.abs(value);
  const digits = size >= 100 ? 0 : size >= 10 ? 1 : size >= 1 ? 2 : size === 0 ? 0 : Math.min(6, 1 - Math.floor(Math.log10(size)));
  return value.toLocaleString(locale, { maximumFractionDigits: digits });
}

export const showLength = (mm: number, unit: Unit, locale: string): string => {
  const value = mm / MM_PER[unit];
  return `${value.toLocaleString(locale, { maximumFractionDigits: unit === "in" ? 3 : Math.abs(value) < 0.1 ? 3 : 2 })}\u00a0${unit}`;
};

const isLength = (value: object): value is Length => "mm" in value;

/** Turns a message into words, with lengths in the design's unit. */
export function makeSay(t: Translate, locale: string, unit: Unit): (message: Msg) => string {
  const say = (message: Msg): string => {
    const vars: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(message.vars ?? {})) {
      vars[key] = typeof value === "number" ? nice(value, locale) : typeof value === "string" ? value : isLength(value) ? showLength(value.mm, unit, locale) : say(value);
    }
    const text = t(message.key, vars);
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  };
  return say;
}
