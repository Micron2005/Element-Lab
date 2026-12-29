import { describe, expect, it } from "vitest";
import { build } from "../code/testing";
import { fromItem } from "../motion/bought";
import { make, run } from "../motion/better";
import { emptyDesign, startOf } from "../motion/doc";
import { easyJob } from "../motion/size";
import { brainsFor } from "../code/brains";
import { partDef } from "./catalog";
import { Sim } from "./engine";
import { fixesFor } from "./fix";
import { ELECTRIC_ITEMS, fromMotion, wireUp } from "./fromMotion";
import { runTest } from "./tests";
import type { Circuit } from "./types";

const wired = async (id: string) => {
  const item = ELECTRIC_ITEMS.find((entry) => entry.id === id)!;
  const made = fromMotion(easyJob({ ...emptyDesign(id, "bought"), bought: fromItem(item) }));
  if ("why" in made) throw new Error(made.why);
  const { circuit } = wireUp(made, "x")!;
  await build(circuit.parts.find((part) => part.kind === "uno")!.code!);
  return { circuit, goal: made.own.numbers.goal };
};
/** Held still, or loaded with as much as the page lets a person set. */
const change = (circuit: Circuit, to: { jam?: boolean; most?: boolean }): Circuit => ({
  ...circuit,
  parts: circuit.parts.map((part) => (part.values.against === undefined ? part : { ...part, options: to.jam ? { ...part.options, jam: "yes" } : part.options, values: { ...part.values, against: to.most ? partDef(part.kind, circuit.own)!.values.find((item) => item.key === "against")!.max : part.values.against } })),
});
const first = (circuit: Circuit) => runTest(circuit, "work").findings[0].id.split(":")[0];

describe("why a motor or actuator does not move", { timeout: 240_000 }, () => {
  it.each([
    ["mabuchi-fa-130ra-18100", "one coil with brushes"], ["tmotor-f60-pro-iv-1750", "a brushless one behind its controller"], ["soyo-sy20sth30-0604a", "a stepper behind its driver"],
    ["feetech-fs90", "a servo"], ["actuonix-l12-50-100-12", "a pushing motor"], ["sol-zho-0420s-5v", "a solenoid"], ["voice-h2w-ncm02-05", "a voice coil"], ["swing-h2w-tmr-060", "a swinging magnet"],
  ])("%s: %s", async (id) => {
    const { circuit } = await wired(id);
    expect(runTest(circuit, "work").verdict).toBe("pass");
    expect(first(change(circuit, { jam: true }))).toBe("jammed");
    const heavy = change(circuit, { most: true });
    const report = runTest(heavy, "work");
    expect(report.findings[0].id.split(":")[0]).toBe("tooHeavy");
    expect(fixesFor(heavy, "work", report).length).toBeGreaterThan(0);
  });
  it("a controller that was never shown low throttle", async () => {
    const { circuit } = await wired("tmotor-f60-pro-iv-1750");
    const uno = circuit.parts.find((part) => part.kind === "uno")!;
    const code = uno.code!.replace("writeMicroseconds(1000)", "writeMicroseconds(1500)");
    await build(code);
    expect(first({ ...circuit, parts: circuit.parts.map((part) => (part === uno ? { ...uno, code } : part)) })).toBe("unarmed");
  });
});

describe("steppers reach the speed they were made for, without a jolt", { timeout: 240_000 }, () => {
  it.each(["soyo-sy20sth30-0604a", "stepperonline-17hs19-2004s1", "soyo-sy57sth76-2804a"])("%s", async (id) => {
    const { circuit, goal } = await wired(id);
    // The same run cut into steps of time of several sizes: none may lose its place.
    for (const longest of [0.02, 0.04]) {
      const sim = new Sim(circuit, longest, brainsFor(circuit));
      let before = 0;
      for (let k = 1; k <= 15; k += 1) {
        sim.run(k * 0.25);
        const { rpm, slips } = sim.state("m")!.read;
        expect(slips).toBe(0);
        if (k > 2) expect(rpm).toBeLessThan(before * 1.6 + 5);
        before = rpm;
      }
      expect(Math.abs(before / goal - 1)).toBeLessThan(0.06);
    }
  });
  it("a part that has to rest is given that rest by its program", async () => {
    const { circuit } = await wired("progressive-pa-01-6-112");
    for (const test of ["work", "burn"] as const) expect(runTest(circuit, test).verdict, test).toBe("pass");
  });
  it("a solenoid that only has to go part of its way", async () => {
    const item = ELECTRIC_ITEMS.find((entry) => entry.id === "sol-zho-0420s-5v")!;
    const from = easyJob({ ...emptyDesign("x", "bought"), bought: fromItem(item) });
    const made = fromMotion({ ...from, job: { ...from.job, travel: from.job.travel / 2 } });
    if ("why" in made) throw new Error(made.why);
    const { circuit } = wireUp(made, "x")!;
    await build(circuit.parts.find((part) => part.kind === "uno")!.code!);
    expect(runTest(circuit, "work").verdict).toBe("pass");
  });
  it.each([[6, 0.02, 3000], [12, 0.05, 4000], [12, 0.2, 1500], [24, 0.5, 1500]])("an own motor with brushes on %d V that does its job on the Motors page does it in a circuit too", async (volts, torque, rpm) => {
    const job = { ...emptyDesign("x", "round").job, kind: "spin" as const, torque, rpm, minutes: 60 };
    const design = make({ ...startOf("x", "brushed", job), job }, "brushed", volts);
    expect(run(design, "job").verdict).toBe("pass");
    const made = fromMotion(design);
    if ("why" in made) throw new Error(made.why);
    const { circuit } = wireUp(made, "x")!;
    await build(circuit.parts.find((part) => part.kind === "uno")!.code!);
    const report = runTest(circuit, "work");
    expect(report.verdict, JSON.stringify(report.headline)).toBe("pass");
  });
});
