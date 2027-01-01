import { writeNumber, type Evaluated, type NumberLocale } from "./expr";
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
  // A hundredth of a millimetre is 0.0004 in. Three figures after the point would show such a gap as none at all (B11-12).
  const fine = unit === "in" && Math.abs(value) >= 0.00005 && Math.abs(value) < 0.001;
  if (fine) return `${value.toLocaleString(locale, { maximumFractionDigits: 4 })}\u00a0${unit}`;
  return `${value.toLocaleString(locale, { maximumFractionDigits: unit === "in" ? 3 : Math.abs(value) < 0.1 ? 3 : 2 })}\u00a0${unit}`;
};

const isLength = (value: object): value is Length => "mm" in value;

/** Texts under this key are single words for the inside of a sentence. */
const WORD = "build.word.";

/** Turns a message into words, with lengths in the design's unit. */
export function makeSay(t: Translate, locale: string, unit: Unit): (message: Msg) => string {
  const say = (message: Msg): string => {
    const vars: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(message.vars ?? {})) {
      vars[key] = typeof value === "number" ? nice(value, locale) : typeof value === "string" ? value : isLength(value) ? showLength(value.mm, unit, locale) : say(value);
    }
    const text = t(message.key, vars);
    // A text starts with a capital letter. A single word that is put inside a sentence ("build.word.") keeps its small one.
    return message.key.startsWith(WORD) ? text : text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  };
  return say;
}

/** The range a number box asks for. Its limits are written as the box itself writes a number, so that what is read there can be typed as it stands. */
export const numberRange = (t: Translate, locale: NumberLocale, min: number, max: number): string => t("build.number.range", { min: writeNumber(min, locale), max: writeNumber(max, locale) });

/**
 * What a number box says under itself when the number typed in it is not used: why, and which value is still in use. Empty when it is used.
 * Every number in it is written as the box writes one: under a box that shows 1000 it says "Still using 1000.", not "1,000", and a value of
 * 1234.5 is not rounded to 1,235.
 */
export function numberProblem(t: Translate, locale: NumberLocale, read: Evaluated, value: number, min: number, max: number): string {
  const why = read.error ? makeSay(t, locale === "es" ? "es" : "en-US", "mm")(read.error) : read.value < min || read.value > max ? numberRange(t, locale, min, max) : "";
  return why && t("build.number.notUsed", { why, value: writeNumber(value, locale) });
}
