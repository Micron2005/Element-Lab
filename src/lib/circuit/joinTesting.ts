import { describe, expect, it } from "vitest";
import { build } from "../code/testing";
import { circuitEn, circuitEs } from "../i18n/messages/circuit";
import { make } from "../motion/better";
import { fromItem } from "../motion/bought";
import { emptyDesign } from "../motion/doc";
import { EXAMPLES } from "../motion/examples";
import { easyJob } from "../motion/size";
import type { Design } from "../motion/types";
import { cleanCircuit } from "./clean";
import { makeSay } from "./format";
import { ELECTRIC_ITEMS, fromMotion, wireUp } from "./fromMotion";
import { runTest } from "./tests";
import type { Msg } from "./types";

const all: { id: string; make: () => Design }[] = [
  ...ELECTRIC_ITEMS.map((item) => ({ id: item.id, make: () => easyJob({ ...emptyDesign(item.id, "bought"), bought: fromItem(item) }) })),
  // The bicycle and the drill ask more than these drivers can give for long, and the tests say so.
  ...EXAMPLES.filter((entry) => !["engine", "bought"].includes(entry.how) && !["bike", "drill"].includes(entry.id)).map((entry) => ({ id: `example ${entry.id}`, make: () => make({ ...emptyDesign(entry.id, "motor"), job: entry.job }, entry.how, entry.volts) })),
];
const books = [circuitEn, circuitEs] as Record<string, string>[];

/** Every motor and actuator a circuit can drive, in the circuit made for it: the code runs, it does its job, and nothing gets past a limit. In parts, so they can be tested at the same time. */
export const joinedPart = (part: number, of: number) => describe(`motors and actuators in their own circuits, part ${part + 1} of ${of}`, () => {
  it.each(all.filter((_, k) => k % of === part).map((entry) => [entry.id, entry.make] as const))("%s", { timeout: 60_000 }, async (_, design) => {
    const made = fromMotion(design());
    if ("why" in made) throw new Error(`Cannot be a part: ${made.why}`);
    const wired = wireUp(made, "x");
    if (!wired) throw new Error("No driver for it");
    const { mistakes } = await build(wired.circuit.parts.find((item) => item.kind === "uno")!.code!);
    expect(mistakes).toEqual([]);
    const saved = cleanCircuit(JSON.parse(JSON.stringify(wired.circuit)))!;
    expect(saved).toEqual(wired.circuit);
    const report = runTest(wired.circuit, "work");
    expect(report.findings.filter((item) => item.level === "fail" || item.id.startsWith("limit"))).toEqual([]);
    expect(report.verdict).toBe("pass");
    for (const book of books) {
      const say = makeSay((key, vars = {}) => { expect(book[key], key).toBeDefined(); return book[key].replace(/\{(\w+)\}/g, (_gap, name) => { expect(vars[name], `${key} ${name}`).toBeDefined(); return String(vars[name]); }); }, "en-US", wired.circuit);
      for (const message of [report.headline, ...report.findings.map((item) => item.text), ...report.notes, ...report.numbers.flatMap((item) => [item.label, item.value])]) say(message as Msg);
    }
  });
});
