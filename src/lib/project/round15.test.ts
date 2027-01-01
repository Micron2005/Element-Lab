import { beforeAll, expect, it } from "vitest";
import { newDesign, newPart, newStep } from "../build/doc";
import type { Circuit } from "../circuit/types";
import { en, tr } from "../i18n";
import { newProject } from "./clean";
import { examples, wired } from "./examples";
import { testProject } from "./run";
import { figureOf, find, quick, ready, realTools } from "./testing";
import type { Link, Project, ProjectReport, Tools } from "./types";

// Round 15 of the review (docs/BUGS.md: Z15-4 to Z15-6), for whole projects.
const say = (key: string) => tr("en", key as keyof typeof en);
const SLOW = 170_000;
let tools: Tools;
beforeAll(async () => { tools = quick(await realTools()); });
const setCode = (circuit: Circuit, code: string): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => (part.kind === "uno" ? { ...part, code } : part)) });
const run = async (made: { design: ReturnType<typeof newDesign>; circuit: Circuit; project: Project }): Promise<ProjectReport> => testProject(made.project, made.design, await ready(made.circuit), tools);

/** The soap dispenser without its button: the valve opens by itself. */
const timed = (loop: string) => {
  const soap = examples.soap(say);
  const circuit = { ...soap.circuit, parts: soap.circuit.parts.filter((part) => part.id !== "k"), wires: soap.circuit.wires.filter((one) => !one.a.startsWith("k.") && !one.b.startsWith("k.")) };
  return { ...soap, circuit: setCode(circuit, `void setup() {\n  pinMode(9, OUTPUT);\n}\nvoid loop() {\n  ${loop}\n}\n`) };
};
const hours = (report: ProjectReport) => (find(report, "power")!.numbers!.find((one) => one.label.key.endsWith(".hours"))!.value.vars!.n as { n: number }).n;
const H = 3_600_000;

it("Z15-4: a valve open for two hours and shut for 22 empties its battery in the first two", async () => {
  const [always, day] = [await run(timed("digitalWrite(9, HIGH); delay(1000);")), await run(timed(`digitalWrite(9, HIGH); delay(${2 * H}UL); digitalWrite(9, LOW); delay(${22 * H}UL);`))];
  expect(hours(always)).toBeLessThan(2);
  expect(Math.abs(hours(day) / hours(always) - 1)).toBeLessThan(0.1);
  expect(JSON.stringify(find(day, "power"))).toContain("project.power.note.roundLong");
}, SLOW);

it("Z15-5: how warm a closed box gets goes by its warmest stretch, not by the average over the day", async () => {
  const inside = (report: ProjectReport) => figureOf(find(report, "warmth"), "inside");
  const [always, day, blink] = [await run(timed("digitalWrite(9, HIGH); delay(1000);")), await run(timed(`digitalWrite(9, HIGH); delay(${2 * H}UL); digitalWrite(9, LOW); delay(${22 * H}UL);`)), await run(timed("digitalWrite(9, HIGH); delay(1000); digitalWrite(9, LOW); delay(3000);"))];
  const [a, d, b] = [inside(always)!, inside(day)!, inside(blink)!];
  expect(Math.abs(d / a - 1)).toBeLessThan(0.05);
  expect(b).toBeLessThan(0.6 * a);
}, SLOW);

it("Z15-6: a program that holds a 12 V motor back on 24 V is not told to let it all through", async () => {
  const design = newDesign("Wheel");
  const arm = newPart("Arm", newStep("bar", "mm", { length: "40", width: "20", height: "20" }));
  design.parts = [arm];
  design.tests.load = { ...design.tests.load, part: arm.id, kg: 0.1, where: "tip", held: "one", staysOn: false, way: "twist", turn: 1 };
  const base = wired("pololu-4752-37d-30", "W");
  const code = base.parts.find((part) => part.kind === "uno")!.code!.replace("level < 255", "level < 60").replace("level = 74", "level = 20");
  const on = (volts: number) => { const circuit = { ...setCode(base, code), parts: setCode(base, code).parts.map((part) => (part.kind === "bench" ? { ...part, values: { ...part.values, volts } } : part.kind === "cap" ? { ...part, values: { ...part.values, rated: 50 } } : part)) }; return { design, circuit, project: { ...newProject("Thing"), body: design.id, circuit: circuit.id, links: [{ mover: "m", does: "twist", part: arm.id } as Link] } as Project }; };
  // On the 12 V it is made for, the level is all that is wrong.
  const right = on(12);
  right.design.tests.load.turn = 0.8;
  expect(find(await run(right), "link.m"), "12 V").toMatchObject({ blame: "code", text: { key: "project.link.dimmed" } });
  const over = on(24);
  over.design.tests.load.turn = 1.6;
  const link = find(await run(over), "link.m")!;
  expect(link.level, "24 V").toBe("fail");
  expect(link.text.key, "24 V").not.toBe("project.link.dimmed");
}, SLOW);
