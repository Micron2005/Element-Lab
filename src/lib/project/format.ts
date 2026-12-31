import { nice, showLength } from "../build/format";
import type { Unit } from "../build/types";
import { partNames, pinName, showAmount } from "../circuit/format";
import type { Circuit } from "../circuit/types";
import type { Finding, Msg, ProjectReport } from "./types";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/**
 * Turns a message of a project's report into words. It can hold messages of Build and of Circuits inside it,
 * so lengths come out in the unit of the body and parts of the circuit by the names they have there.
 */
export function makeSay(t: Translate, locale: string, unit: Unit, circuit: Circuit | null): (message: Msg) => string {
  const names = circuit ? partNames(circuit, t) : new Map<string, string>();
  const one = (value: NonNullable<Msg["vars"]>[string]): string => {
    if (typeof value === "string") return value;
    if (typeof value === "number") return nice(value, locale);
    if ("mm" in value) return showLength(value.mm, unit, locale);
    if ("u" in value) return showAmount(value.n, value.u, locale);
    if ("key" in value) return t(value.key, inside(value.vars));
    const part = circuit?.parts.find((item) => item.id === value.part);
    const name = names.get(value.part) ?? "?";
    return circuit && part && value.pin ? t("circuit.pinOf", { pin: pinName(circuit, part, value.pin, t), part: name }) : name;
  };
  const inside = (vars: Msg["vars"] = {}) => Object.fromEntries(Object.entries(vars).map(([key, value]) => [key, one(value)]));
  return (message) => {
    const text = t(message.key, inside(message.vars));
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  };
}

/** Every message a report holds, for a page that wants to read it out or look through it. */
export const messagesOf = (report: ProjectReport): Msg[] => report.sections.flatMap((section) => section.findings.flatMap((item: Finding) => [item.text, ...(item.notes ?? []), ...(item.numbers ?? []).flatMap((number) => [number.label, number.value])]));
