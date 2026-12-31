import { beforeAll, describe, expect, it } from "vitest";
import { newDesign, newPart, newStep } from "../build/doc";
import type { Design } from "../build/types";
import { wire } from "../circuit/doc";
import type { Circuit } from "../circuit/types";
import { en, tr } from "../i18n";
import { newProject } from "./clean";
import { examples, type Made } from "./examples";
import { testProject } from "./run";
import { figureOf, find, findingsOf, quick, ready, realTools, wordsOf } from "./testing";
import type { Project, ProjectReport, Tools } from "./types";

/**
 * How a body and a circuit are joined, one kind of link at a time: a case that works, and cases that fail, each for its own reason.
 * The body tests, the strength formulas and the circuit with its real program all run for real. Only the three tests of Circuits on its own
 * are answered at once here: they take ten seconds and more, and the examples run them (examples.test.ts).
 */
const say = (key: string) => tr("en", key as keyof typeof en);
const SLOW = 90_000;
const G = 9.81;
let tools: Tools;
beforeAll(async () => { tools = quick(await realTools()); });

/** A program that looks at its button and never sets a pin. */
const IDLE = "void setup() {\n  pinMode(2, INPUT_PULLUP);\n}\n\nvoid loop() {\n  delay(10);\n}\n";
const coded = (circuit: Circuit, code: string): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => (part.code ? { ...part, code } : part)) });
const run = async ({ project, design, circuit }: Made): Promise<ProjectReport> => {
  const report = await testProject(project, design, await ready(circuit), tools);
  // Every text has words in both languages, with nothing left unfilled.
  expect(wordsOf(report, design.unit, circuit).es.length).toBeGreaterThan(0);
  return report;
};
const partOf = (made: Made) => made.project.links[0].part!;
const rod = (): Design => {
  const design = newDesign("Rod");
  const bar = newPart("Rod", newStep("bar", "mm", { length: "60", width: "8", height: "8" }, { shape: "round" }));
  design.parts = [bar];
  design.tests.load = { ...design.tests.load, part: bar.id, kg: 0.2, where: "tip", held: "one", staysOn: false };
  return design;
};
/** A solenoid of the catalogue on a battery and a slide switch: no program, and nothing known about its force. */
const plain = (): Circuit => wire("Plain", { p: ["nine"], s: ["switch"], m: ["solenoid"] }, ["p.plus s.1", "s.2 m.1", "m.2 p.minus"], []);

describe("a mover that pushes a part", () => {
  it("works, and says what happens to the part if it jams", async () => {
    const made = examples.bolt(say);
    const report = await run(made);
    const link = find(report, "link.m")!;
    // 0.3 kg at the end of the bolt is 2.94 N, and the actuator gives far more.
    expect(link).toMatchObject({ level: "ok", text: { key: "project.push.ok" } });
    expect(figureOf(link, "n.needs")).toBeCloseTo(0.3 * G, 6);
    expect(figureOf(link, "n.gives")!).toBeGreaterThan(20);
    // Held still it pushes with all it has, and that goes into the strength test of the bolt: more than the bolt holds. The body is to change.
    const jam = find(report, "link.m.jam")!;
    expect(jam).toMatchObject({ level: "warn", blame: "body", open: "build", text: { key: "project.jam.breaks" } });
    expect(jam.text.vars!.force).toEqual({ n: figureOf(link, "n.gives"), u: "N" });
    expect(report.verdict).not.toBe("fail");
  }, SLOW);

  it("fails, blaming the circuit, when the mover is too weak", async () => {
    const made = examples.bolt(say);
    made.design.tests.load = { ...made.design.tests.load, kg: 10 };
    const report = await run(made);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "circuit", open: "circuits", text: { key: "project.push.weak" } });
    expect(figureOf(link, "n.needs")).toBeCloseTo(10 * G, 6);
    expect(figureOf(link, "n.gives")!).toBeLessThan(10 * G);
    expect(report.verdict).toBe("fail");
  }, SLOW);

  it("fails, blaming the program, when the program never switches it on", async () => {
    const made = examples.bolt(say);
    const report = await run({ ...made, circuit: coded(made.circuit, IDLE) });
    expect(find(report, "link.m")).toMatchObject({ level: "fail", blame: "code", open: "circuits", text: { key: "project.link.never.code" } });
    expect(find(report, "link.m.jam")).toBeUndefined();
    expect(report.verdict).toBe("fail");
  }, SLOW);

  it("fails, blaming the joining, when its part or its mover is gone", async () => {
    const made = examples.bolt(say);
    const gonePart = await run({ ...made, project: { ...made.project, links: [{ ...made.project.links[0], part: "gone" }] } });
    expect(find(gonePart, "link.m")).toMatchObject({ level: "fail", blame: "joined", open: "project", text: { key: "project.gone.part" } });
    expect(gonePart.verdict).toBe("fail");
    const goneMover = await run({ ...made, project: { ...made.project, sits: "gone", links: [{ mover: "nobody", does: "push", part: partOf(made) }] } });
    expect(find(goneMover, "link.nobody")).toMatchObject({ level: "fail", blame: "joined", text: { key: "project.gone.mover" } });
    expect(find(goneMover, "gone.sits")).toMatchObject({ level: "fail", blame: "joined" });
    // The mover that is there has no job now, and that is said.
    expect(find(goneMover, "link.m")).toMatchObject({ level: "ok", text: { key: "project.link.free" } });
  }, SLOW);

  it("cannot tell with a mover whose force nobody knows, and says what would be needed", async () => {
    const [design, circuit] = [rod(), plain()];
    const project: Project = { ...newProject("Plain"), body: design.id, circuit: circuit.id, links: [{ mover: "m", does: "push", part: design.parts[0].id }] };
    const report = await run({ design, circuit, project });
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "unknown", blame: "limit", open: "circuits", text: { key: "project.link.unknownForce" } });
    expect(figureOf(link, "n.needs")).toBeCloseTo(0.2 * G, 6);
    expect(wordsOf(report, "mm", circuit).en.join(" ")).toContain("Pick one from the Motors library");
    expect(report.verdict).toBe("unknown");
  }, SLOW);
});

describe("a mover that presses on a liquid", () => {
  it("works: strong enough, and it says how slowly a screw presses", async () => {
    const made = examples.pump(say);
    const report = await run(made);
    const link = find(report, "link.m")!;
    // 0.5 bar on a piston 15 mm across is 8.84 N. Through a screw of 2 mm a turn that passes on 30%, that is 9.4 mN·m.
    const force = 0.5 * 0.1 * (Math.PI / 4) * 15 ** 2;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.squeeze.ok" } });
    expect(figureOf(link, "n.needs")).toBeCloseTo((force * 0.002) / (2 * Math.PI * 0.3), 6);
    expect(figureOf(link, "n.gives")!).toBeGreaterThan(figureOf(link, "n.needs")!);
    // The screw moves the plunger so slowly that next to no pressure builds up: the liquid drips out. That is the mover's doing.
    const slow = find(report, "link.m.slow")!;
    expect(slow).toMatchObject({ level: "warn", blame: "circuit", text: { key: "project.squeeze.drips" } });
    const [speed, flow] = [figureOf(slow, "n.speed")!, figureOf(slow, "n.flow")!];
    expect(speed).toBeGreaterThan(0.02);
    expect(speed).toBeLessThan(0.2);
    expect(flow).toBeCloseTo((speed * (Math.PI / 4) * 15 ** 2) / 1000, 9);
    expect(find(report, "link.m.blocked")).toMatchObject({ level: "ok", text: { key: "project.squeeze.blocked.holds" } });
    // The screw is said to be a plain one, and the size of the piston was given, so nothing is said about guessing it.
    expect(link.notes!.map((note) => note.key)).toContain("project.link.note.screw");
    expect(link.notes!.map((note) => note.key)).not.toContain("project.squeeze.note.bore");
    expect(report.verdict).toBe("pass");
  }, SLOW);

  it("fails, blaming the circuit, when the mover loses its place under the load", async () => {
    const made = examples.pump(say);
    made.design.tests.pressure = { ...made.design.tests.pressure, bar: 1 };
    const report = await run(made);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "circuit", open: "circuits", text: { key: "project.squeeze.slips" } });
    // Held still it gives more than is needed, yet while it runs it carries less: the pressure it gets to is lower than the one asked for.
    const [needs, gives, carries, bar] = [figureOf(link, "n.needs")!, figureOf(link, "n.gives")!, figureOf(link, "n.carries")!, figureOf(link, "n.bar")!];
    expect(gives).toBeGreaterThan(needs);
    expect(carries).toBeGreaterThan(0);
    expect(carries).toBeLessThan(needs);
    expect(bar).toBeCloseTo(carries / needs, 6);
    expect(report.verdict).toBe("fail");
  }, SLOW);

  it("warns, blaming the body, when the container bursts with the way out blocked", async () => {
    const made = examples.pump(say);
    // Twice the safety margin halves what the barrel is good for: fine at the 0.5 bar asked for, not at what the stepper presses with when held.
    made.design.tests.pressure = { ...made.design.tests.pressure, margin: made.design.tests.pressure.margin * 2 };
    const report = await run(made);
    expect(find(report, "link.m")).toMatchObject({ level: "ok" });
    expect(find(report, "link.m.blocked")).toMatchObject({ level: "warn", blame: "body", open: "build", text: { key: "project.squeeze.blocked.bursts" } });
  }, SLOW);

  it("cannot tell, blaming the joining, when a turning mover has neither lever nor screw", async () => {
    const made = examples.pump(say);
    const report = await run({ ...made, project: { ...made.project, links: [{ mover: "m", does: "squeeze", part: partOf(made), bore: 15 }] } });
    expect(find(report, "link.m")).toMatchObject({ level: "unknown", blame: "joined", open: "project", text: { key: "project.link.noArm" } });
    // With no size for the piston it is taken to fill the barrel, and that is said.
    const guessed = await run({ ...made, project: { ...made.project, links: [{ mover: "m", does: "squeeze", part: partOf(made), lead: 2 }] } });
    expect(find(guessed, "link.m")!.notes!.map((note) => note.key)).toContain("project.squeeze.note.bore");
    expect(figureOf(find(guessed, "link.m"), "n.needs")).toBeCloseTo(0.009375, 6);
  }, SLOW);
});

describe("a mover that opens the way out", () => {
  it("works: how long it is open, how much comes out, and how often", async () => {
    const made = examples.soap(say);
    const report = await run(made);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.valve.dose" } });
    // The program holds the valve for 400 ms. The solenoid takes a moment to pull in, so the way out is open a little less.
    const [open, dose, fills] = [figureOf(link, "n.open")!, figureOf(link, "n.dose")!, figureOf(link, "n.fills")!];
    expect(open).toBeGreaterThan(0.3);
    expect(open).toBeLessThanOrEqual(0.4 + 0.05);
    // What comes out is what the spray test of the body says leaves in a second, for as long as it is open.
    const spray = find(report, "body.spray")!;
    const perSecond = spray.numbers!.map((item) => item.value).find((value) => value.key === "build.unit.mlPerS")!.vars!.n as number;
    expect(dose).toBeCloseTo(perSecond * open, 6);
    const holds = find(report, "body.pressure")!.numbers!.map((item) => item.value).find((value) => value.key === "build.unit.ml")!.vars!.n as number;
    expect(fills).toBe(Math.floor(holds / dose));
  }, SLOW);

  it("fails, blaming the program, when the program never opens it", async () => {
    const made = examples.soap(say);
    const report = await run({ ...made, circuit: coded(made.circuit, IDLE) });
    expect(find(report, "link.m")).toMatchObject({ level: "fail", blame: "code", open: "circuits", text: { key: "project.link.never.code" } });
    expect(report.verdict).toBe("fail");
  }, SLOW);

  it("warns, blaming the circuit, when nothing ever shuts it again", async () => {
    const [design, circuit] = [rod(), plain()];
    const project: Project = { ...newProject("Plain"), body: design.id, circuit: circuit.id, links: [{ mover: "m", does: "valve", part: design.parts[0].id }] };
    const report = await run({ design, circuit, project });
    expect(find(report, "link.m")).toMatchObject({ level: "warn", blame: "circuit", text: { key: "project.valve.stays" } });
  }, SLOW);
});

describe("a mover that is not joined", () => {
  it("is said to be free, and nothing is checked for it", async () => {
    const made = examples.soap(say);
    for (const links of [[], [{ mover: "m", does: "free" as const }]]) {
      const report = await run({ ...made, project: { ...made.project, links } });
      const together = report.sections.find((section) => section.id === "together")!.findings;
      expect(together.filter((item) => item.id.startsWith("link."))).toEqual([expect.objectContaining({ id: "link.m", level: "ok", text: { key: "project.link.free", vars: { mover: { part: "m" } } } })]);
    }
  }, SLOW);
});

describe("pieces that are missing, and faults", () => {
  it("fails, blaming the joining, when the body or the circuit was deleted", async () => {
    const made = examples.bolt(say);
    const noBody = await testProject(made.project, null, await ready(made.circuit), tools);
    expect(find(noBody, "gone.body")).toMatchObject({ level: "fail", blame: "joined", open: "project" });
    expect(noBody.sections.find((section) => section.id === "body")!.findings).toEqual([]);
    expect(noBody.verdict).toBe("fail");
    const noCircuit = await testProject(made.project, made.design, null, tools);
    expect(find(noCircuit, "gone.circuit")).toMatchObject({ level: "fail", blame: "joined" });
    expect(noCircuit.verdict).toBe("fail");
    wordsOf(noBody, "mm", made.circuit);
    wordsOf(noCircuit, "mm", null);
  }, SLOW);

  it("cannot tell when nothing was chosen yet", async () => {
    const report = await testProject(newProject("Empty"), null, null, tools);
    expect(findingsOf(report).map((item) => [item.id, item.level, item.blame])).toEqual([["none.body", "unknown", "joined"], ["none.circuit", "unknown", "joined"]]);
    expect(report.verdict).toBe("unknown");
    wordsOf(report, "mm", null);
  });

  it("turns a crash inside into a finding, and never into a pass", async () => {
    const made = examples.bolt(say);
    const circuit = await ready(made.circuit);
    const broken: Tools = {
      ...tools,
      bodyTest: async (design, id) => { if (id === "make") throw new Error("boom"); return tools.bodyTest(design, id); },
      follow: async () => { throw new Error("no sim"); },
      volumes: async () => { throw new Error("no kernel"); },
      tell: () => { throw new Error("no page"); },
    };
    const report = await testProject(made.project, made.design, circuit, broken);
    for (const id of ["body.make", "follow", "weight"]) expect(find(report, id)).toMatchObject({ level: "unknown", blame: "fault", text: { key: "project.fault" } });
    expect(report.verdict).toBe("unknown");
    // Without the circuit having been followed, nothing is said about the link: not that it works, and not that it fails.
    expect(find(report, "link.m")).toBeUndefined();
    wordsOf(report, "mm", circuit);
  }, SLOW);

  it("says which step runs", async () => {
    const made = examples.pump(say);
    const steps: string[] = [];
    await testProject(made.project, made.design, await ready(made.circuit), { ...tools, tell: (step) => steps.push(`${step.n}/${step.of} ${step.at} ${step.text.key}`) });
    expect(steps[0]).toBe(`1/${steps.length} body project.step.test`);
    expect(steps[steps.length - 1]).toBe(`${steps.length}/${steps.length} together project.step.together`);
    expect(steps.filter((step) => step.includes("project.step.follow"))).toHaveLength(1);
  }, SLOW);
});
