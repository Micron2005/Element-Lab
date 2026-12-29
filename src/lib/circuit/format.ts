import { nice } from "../build/format";
import { partDef } from "./catalog";
import type { Amount, Circuit, CircuitPart, Msg, Ref, Unit } from "./types";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

const SCALED: Unit[] = ["V", "A", "Ω", "W", "F", "H", "Hz", "Ah", "s", "N·m", "N", "N·m/A", "N/A"];
const PREFIXES: [number, string][] = [[1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"]];
/** Below this a reading is only noise from the way the sums are done. */
const NOTHING: Partial<Record<Unit, number>> = { A: 1e-6, V: 1e-4, W: 1e-6, "N·m": 1e-7 };

/** An amount in the size of unit people use: 0.012 A is 12 mA. */
export function showAmount(n: number, unit: Unit, locale: string): string {
  if (unit === "h" && n < 1) return `${nice(n * 60, locale)}\u00a0min`;
  if (unit === "%" || unit === "°") return `${nice(n, locale)}${unit}`;
  if (unit === "×") return `${nice(n, locale)}×`;
  if (!SCALED.includes(unit)) return `${nice(n, locale)}\u00a0${unit}`;
  const size = Math.abs(n);
  if (size < (NOTHING[unit] ?? 0) || size === 0) return `0\u00a0${unit}`;
  // 999.9 mA would be written as 1000 mA, so it already counts as 1 A.
  const [scale, prefix] = PREFIXES.find(([at]) => size >= at * 0.9995 && !(unit === "s" && at > 1)) ?? PREFIXES[PREFIXES.length - 1];
  return `${nice(n / scale, locale)}\u00a0${prefix}${unit}`;
}

/** What each part is called: its own name or its kind, numbered when there is more than one. */
export function partNames(circuit: Circuit, t: Translate): Map<string, string> {
  const plain = (part: CircuitPart) => part.name.trim() || (part.kind.startsWith("own:") ? circuit.own.find((own) => `own:${own.id}` === part.kind)?.name ?? t("circuit.part.own") : t(`circuit.part.${part.kind === "pico" && part.options.radio === "yes" ? "picoW" : part.kind}`));
  const names = circuit.parts.map(plain);
  return new Map(circuit.parts.map((part, k) => {
    const same = names.filter((name) => name === names[k]).length;
    return [part.id, same > 1 ? t("circuit.named", { name: names[k], n: names.slice(0, k + 1).filter((name) => name === names[k]).length }) : names[k]];
  }));
}
export function pinName(circuit: Circuit, part: CircuitPart, pin: string, t: Translate): string {
  return partDef(part.kind, circuit.own)?.pins(part).find((item) => item.id === pin)?.mark ?? (/^gp\d+$/.test(pin) ? pin.toUpperCase() : t(`circuit.pin.${pin}`));
}

/** Turns messages into words, with this circuit's own names for parts and pins. */
export function makeSay(t: Translate, locale: string, circuit: Circuit): (message: Msg) => string {
  const names = partNames(circuit, t);
  const one = (value: string | number | Msg | Amount | Ref): string => {
    if (typeof value === "string") return value;
    if (typeof value === "number") return nice(value, locale);
    if ("u" in value) return showAmount(value.n, value.u, locale);
    if ("key" in value) return t(value.key, inside(value.vars));
    const part = circuit.parts.find((item) => item.id === value.part);
    const name = names.get(value.part) ?? "?";
    return part && value.pin ? t("circuit.pinOf", { pin: pinName(circuit, part, value.pin, t), part: name }) : name;
  };
  const inside = (vars: Msg["vars"] = {}) => Object.fromEntries(Object.entries(vars).map(([key, value]) => [key, one(value)]));
  return (message) => {
    const text = t(message.key, inside(message.vars));
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  };
}
