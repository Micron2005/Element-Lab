import { expect } from "vitest";
import { programs } from "../code/brains";
import { build } from "../code/testing";
import { airEn, airEs } from "../i18n/messages/air";
import { circuitEn, circuitEs } from "../i18n/messages/circuit";
import { check } from "../python/check";
import { wire } from "./doc";
import { fixesFor } from "./fix";
import { makeSay } from "./format";
import { runTest } from "./tests";
import type { Circuit, Msg, TestReport } from "./types";

/** For the tests of boards that run code. */
export type Parts = Parameters<typeof wire>[1];
export const uno: Parts[string] = ["uno", { by: "code" }];
/** An LED on a pin of a board that runs this code, and whatever else is asked for. */
export async function lit(code: string, { pin = "d5", parts = {}, nets = [] as string[], back = false }: { pin?: string; parts?: Parts; nets?: string[]; back?: boolean } = {}): Promise<Circuit> {
  return coded(code, wire("x", { u: uno, r: ["resistor", { ohms: 330 }], l: ["led"], ...parts }, [`u.${pin} r.1`, `r.2 l.${back ? "k" : "a"}`, `l.${back ? "a" : "k"} u.gnd`, ...nets]));
}
export async function coded(code: string, circuit: Circuit): Promise<Circuit> {
  const { program, mistakes } = await build(code);
  if (!program) throw new Error(JSON.stringify(mistakes));
  return { ...circuit, parts: circuit.parts.map((part) => (part.kind === "uno" ? { ...part, code } : part)) };
}
export const button = { parts: { b: ["button"] } as Parts, nets: ["u.d2 b.1", "b.2 u.gnd"] };
export const sketch = (setup: string, loop = "", top = "") => `${top}void setup() {\n${setup}\n}\nvoid loop() {\n${loop}\n}\n`;
export const OUT = "pinMode(5, OUTPUT);";
export const ON = "digitalWrite(5, HIGH);";
export const blink = sketch(OUT, `${ON}\ndelay(300);\ndigitalWrite(5, LOW);\ndelay(300);`);

/** Every message has words in both languages, and no gap is left open. */
export function read(circuit: Circuit, report: TestReport, more: Msg[] = []) {
  for (const book of [{ ...circuitEn, ...airEn }, { ...circuitEs, ...airEs }] as Record<string, string>[]) {
    const say = makeSay((key, vars = {}) => { if (!book[key]) throw new Error(`no words for ${key}`); return book[key].replace(/\{(\w+)\}/g, (gap, name) => String(vars[name] ?? gap)); }, "en-US", circuit);
    for (const message of [report.headline, ...report.findings.map((item) => item.text), ...report.notes, ...more]) expect(say(message)).not.toMatch(/[{}](?! )|undefined/);
  }
}
export const look = (circuit: Circuit) => { const report = runTest(circuit, "work"); read(circuit, report); return { ...report, ids: report.findings.map((item) => item.id), first: report.findings[0] }; };
export const repaired = (circuit: Circuit, report: TestReport) => { const fixes = fixesFor(circuit, "work", report); read(circuit, report, fixes.flatMap((fix) => [...(fix.steps ?? [fix.text]), ...(fix.why ? [fix.why] : [])])); return fixes.some((fix) => runTest(fix.circuit, "work").verdict === "pass"); };

/** The same, for a board that runs Python. */
export const board = (kind: "pico" | "esp32"): Parts[string] => [kind, { by: "code" }];
export function onBoard(code: string, { kind = "pico", pin = kind === "pico" ? "gp15" : "io18", parts = {}, nets = [] as string[] }: { kind?: "pico" | "esp32"; pin?: string; parts?: Parts; nets?: string[] } = {}): Circuit {
  const made = wire("x", { u: board(kind), r: ["resistor", { ohms: 220 }], l: ["led"], ...parts }, [`u.${pin} r.1`, "r.2 l.a", "l.k u.gnd", ...nets]);
  const { program, mistakes } = check(code);
  if (!program) throw new Error(JSON.stringify(mistakes));
  programs.set(code, program);
  return { ...made, parts: made.parts.map((part) => (part.kind === kind ? { ...part, code } : part)) };
}
