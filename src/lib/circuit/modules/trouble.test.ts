import { describe, expect, it } from "vitest";
import { clock } from "../clock";
import { fixesFor } from "../fix";
import { runTest } from "../tests";
import type { Circuit } from "../types";
import { demo } from "./demos";
import { change, ready } from "./demoTesting";

/** One mistake in a circuit that works: is it named, and does the repair that is offered help? */
const pico = (kind: string) => demo(kind, "pico", kind)!;
const swap = (circuit: Circuit, a: string, b: string): Circuit => { const turn = (ref: string) => (ref === a ? b : ref === b ? a : ref); return { ...circuit, wires: circuit.wires.map((wire) => ({ ...wire, a: turn(wire.a), b: turn(wire.b) })) }; };
const cut = (circuit: Circuit, ...refs: string[]): Circuit => ({ ...circuit, wires: circuit.wires.filter((wire) => !refs.includes(wire.a) && !refs.includes(wire.b)) });
const without = (circuit: Circuit, id: string): Circuit => ({ ...circuit, parts: circuit.parts.filter((part) => part.id !== id), wires: circuit.wires.filter((wire) => ![wire.a, wire.b].some((ref) => ref.startsWith(`${id}.`))) });
const option = (circuit: Circuit, id: string, options: Record<string, string>) => change(circuit, id, (part) => ({ options: { ...part.options, ...options } }));
const recode = (circuit: Circuit, from: string, to: string) => change(circuit, "p", (part) => { expect(part.code).toContain(from); return { code: part.code!.replace(from, to) }; });
const kind = (circuit: Circuit, id: string, next: string) => change(circuit, id, () => ({ kind: next }));

const LIST: [what: string, make: () => Circuit, first: string, repaired?: string, mild?: true][] = [
  ["the two wires swapped", () => swap(pico("oled"), "m.sda", "m.scl"), "module.crossed", "swapPins"],
  ["another address than in the code", () => option(pico("oled"), "m", { address: "0x3D" }), "module.address", "address"],
  ["another address, on a sensor", () => option(pico("bme280"), "m", { address: "0x77" }), "module.address", "address"],
  ["one wire of the bus missing", () => cut(pico("oled"), "m.sda"), "module.busLoose", "joinPin"],
  ["no power", () => cut(pico("oled"), "m.vcc"), "loose", "joinPin"],
  // On a board that runs Python the driver switches the pin's own weak pull-up on, so on short wires this works: a warning, with the same repair.
  // On an Uno, which has no such thing, it still fails: round7.test.ts. (This row said "fail" until round 8, A2.)
  ["nothing that holds the probe's wire high", () => without(pico("wire1"), "r"), "module.needsPull", "pullWith", true],
  ["colours that are never sent", () => recode(pico("strip"), "strip.write()", "pass"), "idle.strip"],
  ["no card inside", () => option(pico("sd"), "m", { card: "no" }), "module.noCard", "cardIn"],
  ["a screen without contrast", () => change(pico("lcdWires"), "k", (part) => ({ values: { ...part.values, turn: 90 } })), "idle.lcdWires"],
  ["5 V on a card reader", () => { const circuit = pico("rfid"); return { ...circuit, wires: circuit.wires.map((wire) => ({ ...wire, a: wire.a === "p.3v3" ? "p.vbus" : wire.a })) }; }, "broke"],
  ["the bus through a shifter that cannot carry it", () => kind(pico("lcd"), "s", "levelsFast"), "module.shiftBus", "shiftKind"],
  ["a clock too fast for a level shifter", () => recode(kind(pico("matrix"), "s", "levels"), "baudrate=1_000_000", "baudrate=8_000_000"), "module.shiftFast", "shiftKind"],
];
describe("what is wrong with a module", { timeout: 60_000 }, () => {
  it.each(LIST)("%s", async (_, make, first, repaired, mild) => {
    const circuit = await ready(make(), "pico");
    const report = runTest(circuit, "work", clock.now() + 40_000);
    expect(report.verdict).toBe(mild ? "pass" : "fail");
    const shown = mild ? report.findings.filter((item) => item.level === "warn") : report.findings;
    expect(shown[0].id.split(":")[0], report.findings.map((item) => item.id).join()).toBe(first);
    if (!repaired) return;
    const fixes = fixesFor(circuit, "work", report);
    expect(fixes.map((fix) => fix.text.key)).toContain(`circuit.fix.${repaired}`);
    for (const fix of fixes) {
      const after = runTest(fix.circuit, "work", clock.now() + 40_000);
      expect(after.verdict).toBe("pass");
      if (mild) expect(after.findings.map((item) => item.id.split(":")[0])).not.toContain(first);
    }
  });
  it("a program that looks for every address is no mistake", async () => {
    const circuit = await ready(change(pico("bh1750"), "p", () => ({ code: "from machine import Pin, I2C\nprint(I2C(0, sda=Pin(4), scl=Pin(5)).scan())\n" })), "pico");
    expect(runTest(circuit, "work").verdict).toBe("pass");
  });
});
