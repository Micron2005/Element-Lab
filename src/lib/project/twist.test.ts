import { beforeAll, describe, expect, it } from "vitest";
import { newDesign, newPart, newStep } from "../build/doc";
import type { Design } from "../build/types";
import { newProject } from "./clean";
import { wired } from "./examples";
import { moversOf } from "./movers";
import { testProject } from "./run";
import { figureOf, find, quick, ready, realTools, wordsOf } from "./testing";
import type { Project, Tools } from "./types";

/**
 * A mover that turns a part: a small servo from the Motors library, wired the way Circuits wires it (6 V from a bench supply), twists a rod.
 * The strength of a twisted rod comes from the strength solver, twice in each case, so these take a quarter of a minute each.
 */
const SLOW = 110_000;
let tools: Tools;
beforeAll(async () => { tools = quick(await realTools()); });

function rod(turn: number | null): Design {
  const design = newDesign("Rod");
  const bar = newPart("Rod", newStep("bar", "mm", { length: "60", width: "8", height: "8" }, { shape: "round" }));
  design.parts = [bar];
  design.tests.load = { ...design.tests.load, part: bar.id, where: "tip", held: "one", staysOn: false, ...(turn === null ? { kg: 0.1 } : { way: "twist" as const, turn }) };
  return design;
}
const joined = (design: Design, circuit: { id: string }, arm?: number): Project => ({ ...newProject("Twist"), body: design.id, circuit: circuit.id, links: [{ mover: "m", does: "twist", part: design.parts[0].id, ...(arm ? { arm } : {}) }] });

describe("a mover that turns a part", () => {
  it("works, and what it gives when held goes into the strength test of the part", async () => {
    const [design, circuit] = [rod(0.05), await ready(wired("feetech-fs90", "Twist"))];
    expect(moversOf(circuit)).toMatchObject([{ id: "m", behaviour: "servo", motion: "turns", unit: "N·m" }]);
    const report = await testProject(joined(design, circuit), design, circuit, tools);
    const link = find(report, "link.m")!;
    // The twist test of the body asks for 0.05 N·m. The servo turns the rod itself, so that is what it works against.
    expect(link).toMatchObject({ level: "ok", text: { key: "project.twist.ok" } });
    expect(figureOf(link, "n.needs")).toBe(0.05);
    const gives = figureOf(link, "n.gives")!;
    expect(gives).toBeGreaterThan(0.1);
    expect(gives).toBeLessThan(0.2);
    // An 8 mm rod of PETG holds what this servo gives, by the solver.
    const jam = find(report, "link.m.jam")!;
    expect(jam).toMatchObject({ level: "ok", text: { key: "project.jam.holds", vars: { force: { n: gives, u: "N·m" } } } });
    expect(report.verdict).toBe("pass");
    wordsOf(report, "mm", circuit);
  }, SLOW);

  it("fails, blaming the circuit, when the part takes more than the mover gives", async () => {
    const [design, circuit] = [rod(0.3), await ready(wired("feetech-fs90", "Twist"))];
    const report = await testProject(joined(design, circuit), design, circuit, tools);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "circuit", open: "circuits", text: { key: "project.twist.weak" } });
    expect(figureOf(link, "n.needs")).toBe(0.3);
    expect(figureOf(link, "n.gives")!).toBeLessThan(0.3);
    expect(report.verdict).toBe("fail");
    wordsOf(report, "mm", circuit);
  }, SLOW);

  it("cannot tell, blaming the joining, when the body does not say how hard the part is to turn", async () => {
    const [design, circuit] = [rod(null), await ready(wired("feetech-fs90", "Twist"))];
    const report = await testProject(joined(design, circuit), design, circuit, tools);
    expect(find(report, "link.m")).toMatchObject({ level: "unknown", blame: "joined", open: "build", text: { key: "project.link.noTwist" } });
    wordsOf(report, "mm", circuit);
  }, SLOW);
});
