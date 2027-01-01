import { describe, expect, it } from "vitest";
import { build } from "../code/testing";
import { programs } from "../code/brains";
import { check } from "../python/check";
import { fixesFor } from "./fix";
import { graphOf } from "./graph";
import { starter } from "./starters";
import { runTest } from "./tests";
import type { Circuit } from "./types";

async function ready(circuit: Circuit) {
  for (const part of circuit.parts) if (part.code && !programs.has(part.code)) programs.set(part.code, (part.kind === "uno" ? await build(part.code) : check(part.code)).program!);
  return circuit;
}
// The first example with an Arduino, with each of its wires taken away in turn (docs/BUGS.md, round 13: U5). Every time the app has to say which wire is missing and where it goes.
const CASES = [
  ["uno", "p.d2", "s.1", "fail"], ["uno", "p.d9", "r.1", "fail"], ["uno", "r.2", "l.a", "fail"], ["uno", "l.k", "p.gnd3", "fail"],
  ["picoLed", "p.gp14", "s.1", "fail"], ["picoLed", "p.gp15", "r.1", "fail"], ["picoLed", "l.k", "p.gnd4", "fail"],
] as const;
describe("one wire taken away", () => {
  for (const [id, a, b, verdict] of CASES) it(`${id}: ${a} to ${b}`, async () => {
    const made = await ready(starter(id, id, "en"));
    const broken = { ...made, wires: made.wires.filter((one) => ![one.a, one.b].every((end) => end === a || end === b)) };
    expect(broken.wires).toHaveLength(made.wires.length - 1);
    const report = runTest(broken, "work");
    expect(report.verdict).toBe(verdict);
    const [first] = fixesFor(broken, "work", report);
    expect(first?.leaves ?? []).toEqual([]);
    // The same two groups of pins are joined again, by whichever of their pins.
    const graph = graphOf(first.circuit);
    const at = (ref: string) => graph.netOf(ref.split(".")[0], ref.split(".")[1]);
    expect([a, b].map((ref) => (ref.startsWith("p.gnd") ? graph.nets[at("l.k")!].some((node) => node.part.id === "p" && node.pin.id.startsWith("gnd")) : at(ref) !== undefined && at(ref) === at(ref === a ? b : a)))).toContain(true);
    expect(runTest(first.circuit, "work").verdict).toBe("pass");
  }, 90000);
});
