import { nice } from "../build/format";
import { FAMILIES, itemOf } from "./bought";
import type { Design } from "./types";

type Translate = (key: string) => string;
/** Everything that is set differently in the second design, in the words its own fields have: what it was and what it becomes. */
export function differs(from: Design, to: Design, t: Translate, locale: string): string[] {
  const out: string[] = [];
  const known = (key: string) => t(key) !== key;
  const show = (value: unknown, label: string) =>
    typeof value === "number" ? nice(value, locale) : typeof value === "boolean" ? t(value ? "ui.yes" : "ui.no") : known(`${label}.${value}`) ? t(`${label}.${value}`) : String(value);
  const add = (label: string, was: unknown, now: unknown) => {
    if (was === now || (typeof was === "number" && typeof now === "number" && show(was, label) === show(now, label))) return;
    out.push(`${t(label)}: ${show(was, label)} → ${show(now, label)}`);
  };
  const { kind } = to;
  if (kind === "bought") {
    const [was, now] = [from.bought, to.bought];
    const name = (one: typeof was) => itemOf(one)?.name ?? t(`motion.family.${one.family}`);
    if (was.item !== now.item || was.family !== now.family) out.push(`${t("motion.library.item")}: ${name(was)} → ${name(now)}`);
    if ("volts" in FAMILIES[now.family].needs) { add("motion.m.volts", was.supply, now.supply); add("motion.m.limit", was.limit, now.limit); }
  } else {
    const [was, now] = [from[kind], to[kind]] as unknown as Record<string, unknown>[];
    const own = kind === "motor" ? "m" : kind === "engine" ? "e" : kind;
    // A share of its place is asked for in percent.
    const as = (key: string, value: unknown) => (key === "cover" ? Math.round((value as number) * 100) : value);
    for (const key of Object.keys(now)) {
      const label = [`motion.${own}.${key}`, `motion.m.${key}`].find(known);
      if (label) add(label, as(key, was[key]), as(key, now[key]));
    }
  }
  add("motion.job.gear", from.job.gear, to.job.gear);
  return out;
}
