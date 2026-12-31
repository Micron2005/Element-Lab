import { describe, expect, it } from "vitest";
import { casesOf, ready, type Case } from "./casesTesting";
import { fixesFor } from "./fix";
import { starter, STARTERS } from "./starters";
import { runTest } from "./tests";
import type { Circuit, Finding, Msg, TestReport } from "./types";

/** The tabs that fixes are looked for on. The test of what the parts may be, on the fourth, sends its fixes to the first. */
export const TABS = ["work", "burn", "battery"] as const;
type Tab = (typeof TABS)[number];

const fails = (report: TestReport) => report.findings.filter((item) => item.level === "fail");
/**
 * What a text is about, without its numbers and pins: the same finding reads a little differently from one test to the next.
 * Pushed to the worst, it may be another pin of the same part that gets the most.
 */
const about = (text: Msg): string => JSON.stringify([text.key, Object.values(text.vars ?? {}).flatMap((value) => (typeof value === "object" && value !== null && "part" in value ? [value.part] : []))]);
/** A fix as it is said, whichever finding it stands with. */
const saidAs = (fix: { text: Msg; steps?: Msg[] }): string => JSON.stringify(fix.steps ?? [fix.text]);
/** The parts that a change puts in, sets otherwise or wires otherwise. */
function touched(before: Circuit, after: Circuit): Set<string> {
  const set = (circuit: Circuit, id: string) => { const part = circuit.parts.find((item) => item.id === id); return part ? JSON.stringify([part.kind, part.values, part.options]) : ""; };
  const wires = (circuit: Circuit, id: string) => circuit.wires.filter((wire) => [wire.a, wire.b].some((end) => end.startsWith(`${id}.`))).map((wire) => [wire.a, wire.b].sort().join(" ")).sort().join();
  return new Set(after.parts.map((part) => part.id).filter((id) => set(before, id) !== set(after, id) || wires(before, id) !== wires(after, id)));
}

export interface Across {
  /** How many fixes were offered, on all tabs together. */
  offered: number;
  /** A fix that, put in, makes the test of another tab fail for something that did not fail before, and does not say so. */
  breaks: string[];
  /** A fix that leaves a part it changes failing on another tab as it did before, and does not say so. */
  stays: string[];
  /** A finding that two tabs both have a fix for, where neither tab offers the fix of the other at all. A fix that both offer may stand with another finding on each. */
  differs: string[];
}

/**
 * Every fix that is offered for a circuit on any tab, put in and held against the tests of the other tabs.
 * What a fix says it leaves counts as said, whichever test it shows in.
 */
export function across(circuit: Circuit, tabs: readonly Tab[] = TABS): Across {
  const before = Object.fromEntries(TABS.map((tab) => [tab, runTest(circuit, tab)])) as Record<Tab, TestReport>;
  const was = Object.fromEntries(TABS.map((tab) => [tab, new Set(fails(before[tab]).map((item) => item.id))])) as Record<Tab, Set<string>>;
  const found = Object.fromEntries(tabs.map((tab) => [tab, fixesFor(circuit, tab, before[tab])])) as Record<Tab, ReturnType<typeof fixesFor>>;
  const out: Across = { offered: 0, breaks: [], stays: [], differs: [] };
  const ids = (list: Finding[]) => list.map((item) => item.id).join(", ");
  for (const tab of tabs) for (const fix of found[tab]) {
    out.offered += 1;
    const said = new Set((fix.leaves ?? []).map(about));
    const parts = touched(circuit, fix.circuit);
    for (const other of TABS) {
      if (other === tab) continue;
      const left = fails(runTest(fix.circuit, other)).filter((item) => !said.has(about(item.text)));
      const fresh = left.filter((item) => !was[other].has(item.id));
      const same = left.filter((item) => was[other].has(item.id) && item.part !== undefined && parts.has(item.part));
      if (fresh.length) out.breaks.push(`${tab}: ${fix.id} -> ${other}: ${ids(fresh)}`);
      if (same.length) out.stays.push(`${tab}: ${fix.id} -> ${other}: ${ids(same)}`);
    }
  }
  for (const [k, tab] of tabs.entries()) for (const other of tabs.slice(k + 1)) for (const fix of found[tab]) {
    const there = found[other].find((item) => item.finding === fix.finding);
    const shared = (one: (typeof found)[Tab][number], list: (typeof found)[Tab]) => list.some((item) => saidAs(item) === saidAs(one));
    if (there && there.id !== fix.id && !shared(fix, found[other]) && !shared(there, found[tab])) out.differs.push(`${fix.finding}: ${tab} ${fix.id.split("/")[1]}, ${other} ${there.id.split("/")[1]}`);
  }
  return out;
}

/** The circuits that the fixes are held across the tabs for: every starter, and every broken circuit of the tests that keep a list of theirs. */
export const heldCases = (): Case[] => [...STARTERS.map((id) => ({ name: `the starter "${id}"`, circuit: starter(id, id) })), ...casesOf("round7"), ...casesOf("round6")];
/**
 * One part of them, as tests. They are spread over files so that no file takes long.
 * For each circuit, on each tab: no fix makes another tab's test fail for something new without saying so, none leaves a part it changes failing there without saying so,
 * and where two tabs both have a fix for a finding, at least one of the two fixes is offered on both tabs.
 */
export const heldPart = (part: number, of: number) => describe(`every fix, on every tab, held against the tests of the other tabs, part ${part + 1} of ${of}`, { timeout: 180_000 }, () => {
  const mine = heldCases().map((item, k) => ({ ...item, name: `${k}: ${item.name}` })).filter((_, k) => k % of === part);
  it.each(mine)("$name", async ({ circuit }) => {
    const { breaks, stays, differs } = across(await ready(circuit));
    expect({ breaks, stays, differs }).toEqual({ breaks: [], stays: [], differs: [] });
  });
});
