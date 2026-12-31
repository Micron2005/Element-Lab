import Module from "manifold-3d";
import type { Kernel } from "../build/shape";
import type { Unit } from "../build/types";
import { build } from "../code/testing";
import type { Circuit, TestReport as CircuitReport } from "../circuit/types";
import { en, es, tr } from "../i18n";
import { makeSay, messagesOf } from "./format";
import { directTools } from "./tools";
import type { Finding, Msg, ProjectReport, Tools } from "./types";

/** For the tests of this folder: the real engines on this thread. Not for a page. */
let made: Promise<Kernel> | undefined;
export const kernel = (): Promise<Kernel> => (made ??= Module().then((m) => { m.setup(); return m; }));
export const realTools = async (): Promise<Tools> => directTools(await kernel());

/** Builds the programs of a circuit, as the page does before it tests one. Throws when one does not build. */
export async function ready<T extends Circuit>(circuit: T): Promise<T> {
  for (const part of circuit.parts) {
    if (!part.code) continue;
    const built = await build(part.code);
    if (!built.program) throw new Error(JSON.stringify(built.mistakes));
  }
  return circuit;
}

/** The same tools, with the tests of Circuits answered at once: for cases that are about the joining, where their seconds would only be waited for. */
export const passing: CircuitReport = { verdict: "pass", headline: { key: "circuit.work.pass" }, findings: [], notes: [], numbers: [] };
export const quick = (tools: Tools): Tools => ({ ...tools, circuitTest: async () => passing });

export const findingsOf = (report: ProjectReport): Finding[] => report.sections.flatMap((section) => section.findings);
export const find = (report: ProjectReport, id: string): Finding | undefined => findingsOf(report).find((item) => item.id === id);
/** A figure of a finding, by the end of its label's key: the number itself, whatever its unit. */
export function figureOf(finding: Finding | undefined, label: string): number | undefined {
  const value = finding?.numbers?.find((item) => item.label.key.endsWith(label))?.value.vars?.n;
  return typeof value === "number" ? value : typeof value === "object" && value !== null && "n" in value && typeof value.n === "number" ? value.n : typeof value === "object" && value !== null && "mm" in value ? value.mm : undefined;
}

const keysOf = (message: Msg): string[] => [message.key, ...Object.values(message.vars ?? {}).flatMap((value) => (typeof value === "object" && "key" in value ? keysOf(value) : []))];
/** Everything a report says, in both languages. Throws when a message has no words, or a gap in it was left unfilled. */
export function wordsOf(report: ProjectReport, unit: Unit, circuit: Circuit | null): { en: string[]; es: string[] } {
  const out = { en: [] as string[], es: [] as string[] };
  for (const message of messagesOf(report)) {
    for (const key of keysOf(message)) if (!(key in en) || !(key in es)) throw new Error(`no words for ${key}`);
    for (const locale of ["en", "es"] as const) {
      const say = makeSay((key, vars) => tr(locale, key as never, vars), locale === "en" ? "en-US" : "es-ES", unit, circuit);
      const text = say(message);
      if (/[{}]|undefined|NaN/.test(text)) throw new Error(`unfilled: ${message.key}: ${text}`);
      out[locale].push(text);
    }
  }
  return out;
}
