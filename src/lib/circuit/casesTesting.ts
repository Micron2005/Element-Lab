import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { afterAll, expect, it } from "vitest";
import { build } from "../code/testing";
import { programs } from "../code/brains";
import { check } from "../python/check";
import { findFixes as search, fixesFor as searchFor } from "./fix";
import type { Circuit } from "./types";

/**
 * The broken circuits of the tests, kept as a list: every circuit that a test asks fixes for.
 * `tabsTesting` holds the fixes of each of them, on every tab, against the tests of the other tabs.
 * A test file takes `findFixes` and `fixesFor` from here and calls `keepCases` once. The list is a file beside it, written again with RECORD_CASES=1.
 */
export interface Case { name: string; circuit: Circuit }

const asked = new Map<string, Case>();
const keyOf = (circuit: Circuit) => JSON.stringify([circuit.parts.map((part) => [part.id, part.kind, part.values, part.options, part.code ?? ""]), circuit.wires.map((wire) => [wire.a, wire.b]), circuit.own, circuit.tests]);
/** Only circuits as a test draws them. One that comes of a fix has parts with made-up names, which are others each time. */
const drawn = (circuit: Circuit) => circuit.parts.every((part) => part.id.length < 8);
const note = (circuit: Circuit) => { if (drawn(circuit) && !asked.has(keyOf(circuit))) asked.set(keyOf(circuit), { name: expect.getState().currentTestName ?? "", circuit }); return circuit; };
export const findFixes: typeof search = (circuit, ...rest) => search(note(circuit), ...rest);
export const fixesFor: typeof searchFor = (circuit, ...rest) => searchFor(note(circuit), ...rest);

const fileOf = (name: string) => `${process.cwd()}/src/lib/circuit/cases.${name}.json`;
/** The list as it was last written. */
export const casesOf = (name: string): Case[] => (existsSync(fileOf(name)) ? (JSON.parse(readFileSync(fileOf(name), "utf8")) as Case[]) : []);
/** Makes the code of each board of a circuit ready to run. */
export async function ready(circuit: Circuit): Promise<Circuit> {
  for (const part of circuit.parts) if (part.code && !programs.has(part.code)) programs.set(part.code, (part.kind === "esp32" || part.kind === "pico" ? check(part.code) : await build(part.code)).program!);
  return circuit;
}
/** Called once at the end of a test file: writes the list when asked to, and otherwise says when a test asks fixes for a circuit that is not in it. */
export function keepCases(name: string) {
  afterAll(() => { if (process.env.RECORD_CASES) writeFileSync(fileOf(name), `${JSON.stringify([...asked.values()], null, 1)}\n`); });
  it("every circuit that a test above asks fixes for is in the list that the tabs are held against each other for", () => {
    const kept = new Set(casesOf(name).map((item) => keyOf(item.circuit)));
    // With RECORD_CASES=1 the list is written after this test. A new broken circuit in a test is added to it that way.
    if (!process.env.RECORD_CASES) expect([...asked].filter(([key]) => !kept.has(key)).map(([, item]) => item.name)).toEqual([]);
  });
}
