import { nice } from "../build/format";
import type { Amount, Msg } from "./types";

type Translate = (key: string, vars?: Record<string, string | number>) => string;
const SCALED = new Set(["V", "A", "Ω", "W", "N·m", "N", "T"]);
const PREFIXES: [number, string][] = [[1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"]];

/** An amount the way people write it: 0.012 A is 12 mA, 1500 g is 1.5 kg. */
export function showAmount({ n, u }: Amount, locale: string): string {
  if (u === "g" && Math.abs(n) >= 1000) return `${nice(n / 1000, locale)}\u00a0kg`;
  if (u === "mm/s" && Math.abs(n) >= 1000) return `${nice(n / 1000, locale)}\u00a0m/s`;
  if (u === "mm" && Math.abs(n) >= 10000) return `${nice(n / 1000, locale)}\u00a0m`;
  if (u === "mL" && Math.abs(n) >= 1000) return `${nice(n / 1000, locale)}\u00a0L`;
  if (u === "s" && n >= 7200) return `${nice(n / 3600, locale)}\u00a0h`;
  if (u === "s" && n >= 300) return `${nice(n / 60, locale)}\u00a0min`;
  if (u === "h" && n < 1) return `${nice(n * 60, locale)}\u00a0min`;
  if (u === "L/h" && n < 0.1) return `${nice(n * 1000, locale)}\u00a0mL/h`;
  if (u === "%") return `${nice(Math.round(n), locale)}%`;
  if (u === "rpm") return `${nice(Number(n.toPrecision(3)), locale)}\u00a0rpm`;
  if (!SCALED.has(u)) return `${nice(n, locale)}\u00a0${u}`;
  const size = Math.abs(n);
  if (size < 1e-9) return `0\u00a0${u}`;
  const [scale, prefix] = PREFIXES.find(([at]) => size >= at * 0.9995) ?? PREFIXES[PREFIXES.length - 1];
  return `${nice(n / scale, locale)}\u00a0${prefix}${u}`;
}
export function makeSay(t: Translate, locale: string): (message: Msg) => string {
  const one = (value: string | number | Amount | Msg): string =>
    typeof value === "string" ? value : typeof value === "number" ? nice(value, locale) : "u" in value ? showAmount(value, locale) : t(value.key, inside(value.vars));
  const inside = (vars: Msg["vars"] = {}) => Object.fromEntries(Object.entries(vars).map(([key, value]) => [key, one(value)]));
  return (message) => {
    const text = t(message.key, inside(message.vars));
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  };
}
