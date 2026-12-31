import { expect } from "vitest";
import { brainsFor, programs } from "../../code/brains";
import { build } from "../../code/testing";
import { check } from "../../python/check";
import { partDef } from "../catalog";
import { clock } from "../clock";
import { Sim } from "../engine";
import { runTest } from "../tests";
import { pinOf, type Circuit, type CircuitPart } from "../types";
import type { Shown } from "./device";
import { demo, type DemoBoard } from "./demos";

/** For the tests: gets the program of a circuit ready, and says what is wrong with it. */
export async function ready(circuit: Circuit, board: DemoBoard): Promise<Circuit> {
  const code = circuit.parts.find((part) => part.id === "p")!.code!;
  const made = board === "uno" ? await build(code) : check(code);
  expect(made.mistakes, code).toEqual([]);
  programs.set(code, made.program!);
  return circuit;
}
export const change = (circuit: Circuit, id: string, set: (part: CircuitPart) => Partial<CircuitPart>): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => (part.id === id ? { ...part, ...set(part) } : part)) });
/** Every pin named in it exists, and the circuit does what it should without a single complaint. */
export async function works(kind: string, board: DemoBoard, locale: string) {
  const circuit = await ready(demo(kind, board, kind, locale)!, board);
  for (const wire of circuit.wires) for (const ref of [wire.a, wire.b]) { const [id, pin] = pinOf(ref); expect(partDef(circuit.parts.find((part) => part.id === id)!.kind)!.pins(circuit.parts.find((part) => part.id === id)!).map((one) => one.id), ref).toContain(pin); }
  const report = runTest(circuit, "work", clock.now() + 60_000);
  expect({ verdict: report.verdict, found: report.findings.filter((item) => item.level !== "ok").map((item) => item.id) }, kind).toEqual({ verdict: "pass", found: [] });
}
/** Runs it for a while with these values, and gives back what it said and what it shows. */
export async function runs(kind: string, board: DemoBoard, values: Record<string, number> = {}, options: Record<string, string> = {}, seconds = 3, then?: (sim: Sim) => void) {
  const circuit = await ready(change(demo(kind, board, kind)!, "m", (part) => ({ values: { ...part.values, ...values }, options: { ...part.options, ...options } })), board);
  const brains = brainsFor(circuit);
  const sim = new Sim(circuit, undefined, brains);
  sim.run(then ? seconds / 2 : seconds);
  if (then) { then(sim); sim.run(seconds); }
  const show = sim.glance().m.show as Shown | undefined;
  return { said: brains.get("p")!.hear().trim().split(/\r?\n/), show, breaks: sim.breaks };
}
