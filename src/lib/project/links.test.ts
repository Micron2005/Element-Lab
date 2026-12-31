import { beforeAll, describe, expect, it } from "vitest";
import { newDesign, newPart, newStep } from "../build/doc";
import type { Design } from "../build/types";
import { wire } from "../circuit/doc";
import type { Circuit } from "../circuit/types";
import { en, tr } from "../i18n";
import { LIBRARY } from "../motion/library";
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
  it("works, and says what happens to the part if it jams, pushed the way the link says", async () => {
    const made = examples.bolt(say);
    expect(made.project.links[0].way).toBe("in");
    const report = await run(made);
    const link = find(report, "link.m")!;
    // 0.3 kg at the end of the bolt is 2.94 N, and the actuator gives far more.
    expect(link).toMatchObject({ level: "ok", text: { key: "project.push.ok" } });
    expect(figureOf(link, "n.needs")).toBeCloseTo(0.3 * G, 6);
    // It is counted with the 45 N of its data sheet. Held still at 12 V the sums give more, and the answer says both.
    expect(figureOf(link, "n.gives")).toBeCloseTo(45, 2);
    expect(link.notes!.map((note) => note.key)).toContain("project.link.note.rated");
    // Build's own strength test bends the bolt sideways. The actuator pushes along it, so what it takes to move it is tried that way as well.
    const takes = find(report, "link.m.takes")!;
    expect(takes).toMatchObject({ level: "ok", text: { key: "project.push.holds", vars: { force: { n: 0.3 * G, u: "N" } } } });
    expect(takes.numbers![0]).toEqual({ label: { key: "project.n.way" }, value: { key: "build.test.way.in" } });
    // Held still it pushes with all it has, and that goes into the strength test of the bolt, along the bolt: a 10 mm bar holds that.
    const jam = find(report, "link.m.jam")!;
    expect(jam).toMatchObject({ level: "ok", text: { key: "project.jam.holds" } });
    expect((jam.text.vars!.force as { n: number }).n).toBeGreaterThan(figureOf(link, "n.gives")!);
    expect(link.notes!.find((note) => note.key === "project.link.note.rated")!.vars!.stall).toEqual(jam.text.vars!.force);
    expect(jam.numbers![0]).toEqual({ label: { key: "project.n.way" }, value: { key: "build.test.way.in" } });
    // The way was said here, so nothing has to be taken on trust about it.
    expect(jam.notes!.map((note) => note.key)).toEqual(["project.jam.note.burn"]);
    expect(report.verdict).not.toBe("fail");
  }, SLOW);

  it("left as the strength test of Build is set, it is tried that way, and the answer says so", async () => {
    const made = examples.bolt(say);
    const link = made.project.links[0];
    const asSet = await run({ ...made, project: { ...made.project, links: [{ mover: link.mover, does: "push", part: link.part }] } });
    // Sideways at its end, as Build's test is set, the bolt is far weaker: the same push would break it. Whether the mover pushes that way is for the reader to check.
    const jam = find(asSet, "link.m.jam")!;
    expect(jam).toMatchObject({ level: "warn", blame: "body", open: "build", text: { key: "project.jam.breaks" } });
    expect(jam.notes!.map((note) => note.key)).toEqual(["project.jam.note.way", "project.jam.note.burn"]);
    expect(jam.numbers!.some((item) => item.label.key === "project.n.way")).toBe(false);
    expect(find(asSet, "link.m.takes")).toBeUndefined();
    expect(asSet.verdict).not.toBe("fail");
    // Said to be the very way Build's test is set (down, on the same part): Build's own answer already covers what it takes, and the note is not needed.
    const same = await run({ ...made, project: { ...made.project, links: [{ ...link, way: "bottom" }] } });
    expect(find(same, "link.m.takes")).toBeUndefined();
    expect(find(same, "link.m.jam")).toMatchObject({ level: "warn", blame: "body", text: { key: "project.jam.breaks" } });
    expect(find(same, "link.m.jam")!.notes!.map((note) => note.key)).toEqual(["project.jam.note.burn"]);
    expect(find(same, "link.m.jam")!.text.vars!.says).toEqual(jam.text.vars!.says);
  }, SLOW);

  it("fails, blaming the body, when the part does not hold what it takes to move it, pushed that way", async () => {
    const made = examples.bolt(say);
    // Down on its end the bolt holds about 2 kg with the margin. Pushed to the side instead, 5 kg is as much too much, and Build's own test does not show it: it pushes down.
    made.design.tests.load = { ...made.design.tests.load, kg: 5 };
    const report = await run({ ...made, project: { ...made.project, links: [{ ...made.project.links[0], way: "front" }] } });
    expect(find(report, "link.m.takes")).toMatchObject({ level: "fail", blame: "body", open: "build", text: { key: "project.push.breaks" } });
    expect(report.verdict).toBe("fail");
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
    // A stepper goes as fast as its program steps it: its pace is the program's to change (round 9, E9-10). It read "circuit".
    expect(slow).toMatchObject({ level: "warn", blame: "code", text: { key: "project.squeeze.drips" } });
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

  // The pump's little geared stepper, by its own sheet: it holds 34.3 mN·m, and pulls in as much at 120 steps a second. The program steps slower than that.
  // Where exactly the model of it loses its place lies somewhere below that figure and moves when the model is set against makers' curves again,
  // so these cases stand on the sheet: well under it the pump works, over it it cannot, and what "loses its place" does to the answer is tried by itself.
  const SHEET_NM = LIBRARY.find((item) => item.id === "28byj-48-5v")!.n.holdNm;
  /** What a pressure takes of the motor: bar x 0.1 N/mm² x 176.7 mm² of piston, through a screw of 2 mm a turn that passes on 30%. 1 bar is 17.7 N and 18.75 mN·m. */
  const takes = (bar: number) => (bar * 0.1 * (Math.PI / 4) * 15 ** 2 * 0.002) / (2 * Math.PI * 0.3);
  const pumpAt = (bar: number) => {
    const made = examples.pump(say);
    made.design.tests.pressure = { ...made.design.tests.pressure, bar };
    return made;
  };

  it("presses 1 bar, which takes about half of what its sheet says it holds", async () => {
    expect(takes(1)).toBeCloseTo(0.01875, 6);
    expect(takes(1)).toBeLessThan(0.6 * SHEET_NM);
    const report = await run(pumpAt(1));
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.squeeze.ok" } });
    expect(figureOf(link, "n.needs")).toBeCloseTo(takes(1), 9);
    expect(figureOf(link, "n.gives")!).toBeGreaterThanOrEqual(takes(1));
    // No more than the sheet promises, at the current this circuit gives it.
    expect(figureOf(link, "n.gives")!).toBeLessThanOrEqual(SHEET_NM);
    expect(figureOf(link, "n.carries")).toBeUndefined();
    // What it gives is read held still, so it is the same figure whatever pressure was asked for: and so is the pressure with the way out blocked.
    // (Read while it turns, the rotor's swing behind its field showed more the harder it worked: 23.8 mN·m at 0.5 bar and 27.8 at 1 bar, 1.27 and 1.48 bar blocked.)
    const half = await run(pumpAt(0.5));
    expect(figureOf(find(half, "link.m"), "n.gives")).toBeCloseTo(figureOf(link, "n.gives")!, 9);
    const [shut, shutHalf] = [find(report, "link.m.blocked")!, find(half, "link.m.blocked")!];
    expect(shut.text.vars!.bar).toBeCloseTo(figureOf(link, "n.gives")! / takes(1), 9);
    expect(shutHalf.text.vars!.bar).toBeCloseTo(shut.text.vars!.bar as number, 9);
    expect(shutHalf.level).toBe(shut.level);
  }, 2 * SLOW);

  it("fails, blaming the circuit, when the pressure takes more than its sheet says it holds", async () => {
    // 2 bar takes 37.5 mN·m, and it holds 34.3.
    expect(takes(2)).toBeGreaterThan(SHEET_NM);
    const report = await run(pumpAt(2));
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "circuit", open: "circuits" });
    expect(["project.squeeze.weak", "project.squeeze.slips"]).toContain(link.text.key);
    expect(figureOf(link, "n.needs")).toBeCloseTo(takes(2), 9);
    // How far it gets is what it gives, or carries, of what was asked: under 2 bar, and never past what its sheet's 34.3 mN·m make.
    const [gives, bar] = [figureOf(link, "n.gives")!, figureOf(link, "n.bar")!];
    expect(bar).toBeCloseTo(((figureOf(link, "n.carries") ?? gives) / takes(2)) * 2, 6);
    expect(bar).toBeGreaterThan(0);
    expect(bar).toBeLessThanOrEqual(SHEET_NM / takes(1));
    expect(report.verdict).toBe("fail");
  }, SLOW);

  it("just under what it gives held still it works, or says that it loses its place: never that it is too weak", async () => {
    // The pressure comes from the motor's own figure: 95% of what it gives held still. Turning, a stepper carries less than standing, so today it loses
    // its place here (it gives 23.8 mN·m, this takes 22.6, and it carries about 21). A model that carries more makes this pass, and both are honest.
    const gives = figureOf(find(await run(pumpAt(0.5)), "link.m"), "n.gives")!;
    const wanted = (0.95 * gives) / takes(1);
    const report = await run(pumpAt(wanted));
    const link = find(report, "link.m")!;
    const needs = figureOf(link, "n.needs")!;
    expect(needs).toBeCloseTo(0.95 * gives, 9);
    expect(figureOf(link, "n.gives")).toBeCloseTo(gives, 9);
    const lost = link.text.key === "project.squeeze.slips";
    expect(link.text.key).toBe(lost ? "project.squeeze.slips" : "project.squeeze.ok");
    expect(link.level).toBe(lost ? "fail" : "ok");
    expect(link.blame).toBe(lost ? "circuit" : undefined);
    // When it loses its place, what it carries is under what the pressure takes, and it gets as far as that share of the pressure asked for.
    const carries = figureOf(link, "n.carries") ?? needs;
    expect(figureOf(link, "n.carries") !== undefined).toBe(lost);
    expect(carries).toBeGreaterThan(0);
    expect(carries < needs).toBe(lost);
    expect(figureOf(link, "n.bar") ?? wanted).toBeCloseTo((wanted * carries) / needs, 6);
    expect(lost && report.verdict !== "fail").toBe(false);
  }, 2 * SLOW);

  it("says so when the mover loses its place under the load: what it carries while it runs, and how far that gets", async () => {
    // The same pump, with a mover that is made to lose its place whenever it works against more than 15 mN·m: everything else is as the circuit runs.
    // 1 bar takes 18.75 mN·m. Held still it gives more than that, so the most it carries is looked for in three tries, each halfway between
    // what it carried and what it did not: 9.4 carried, 14.1 carried, 16.4 not. It carries about 14.1 mN·m, three quarters of what 1 bar takes: 0.75 bar.
    const LOSES_NM = 0.015;
    const made = pumpAt(1);
    const mover = made.project.links[0].mover;
    const slipping: Tools = {
      ...tools,
      follow: async (circuit, seconds) => {
        const followed = await tools.follow(circuit, seconds);
        const track = followed.movers[mover];
        const part = circuit.parts.find((one) => one.id === mover)!;
        // Held still it turns nowhere, and has no place to lose.
        return part.options.jam === "yes" || part.values.against <= LOSES_NM ? followed : { ...followed, movers: { ...followed.movers, [mover]: { ...track, most: { ...track.most, slips: 1 } } } };
      },
    };
    const report = await testProject(made.project, made.design, await ready(made.circuit), slipping);
    expect(wordsOf(report, made.design.unit, made.circuit).es.length).toBeGreaterThan(0);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "circuit", open: "circuits", text: { key: "project.squeeze.slips" } });
    // Held still it gives more than is needed, yet while it runs it carries less: the pressure it gets to is lower than the one asked for.
    const [needs, gives, carries, bar] = [figureOf(link, "n.needs")!, figureOf(link, "n.gives")!, figureOf(link, "n.carries")!, figureOf(link, "n.bar")!];
    expect(needs).toBeCloseTo(takes(1), 9);
    expect(gives).toBeGreaterThan(needs);
    expect(carries).toBeCloseTo(0.75 * needs, 9);
    expect(carries).toBeLessThanOrEqual(LOSES_NM);
    expect(bar).toBeCloseTo(0.75, 6);
    // What comes out and whether the container holds are then looked at for the pressure it gets to, and not for the one asked.
    expect(find(report, "link.m.pressure")).toMatchObject({ level: "ok" });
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

  it("fails, blaming the program, when a program could not be built", async () => {
    const made = examples.bolt(say);
    const board = made.circuit.parts.find((part) => part.code)!.id;
    // The page builds the programs. One that has a mistake is not there, and the page says which board that is.
    const asked: string[] = [];
    const steps: number[] = [];
    const watched: Tools = { ...tools, circuitTest: async (circuit, id) => { asked.push(id); return tools.circuitTest(circuit, id); }, follow: async (circuit, seconds) => { asked.push("follow"); return tools.follow(circuit, seconds); }, tell: (step) => { steps.push(step.of); } };
    const report = await testProject(made.project, made.design, coded(made.circuit, "void setup() {"), watched, { broken: [board, "nobody"] });
    expect(find(report, `code.${board}`)).toMatchObject({ level: "fail", blame: "code", open: "circuits", text: { key: "project.code.broken" } });
    expect(find(report, "code.nobody")).toBeUndefined();
    expect(report.sections.find((section) => section.id === "circuit")!.findings[0].id).toBe(`code.${board}`);
    expect(report.verdict).toBe("fail");
    // That is the one failure. A board that does nothing is not run, so nothing that only follows from it is blamed on the circuit.
    const all = report.sections.flatMap((section) => section.findings);
    expect(all.filter((item) => item.level === "fail").map((item) => item.id)).toEqual([`code.${board}`]);
    expect(asked).toEqual([]);
    expect(find(report, "code.waits")).toMatchObject({ level: "unknown", blame: "code", open: "circuits", text: { key: "project.code.waits.circuit", vars: { board: { part: board } } } });
    expect(find(report, "code.waits.together")).toMatchObject({ level: "unknown", blame: "code", open: "circuits", text: { key: "project.code.waits.together" } });
    for (const id of ["circuit.work", "circuit.burn", "circuit.battery", "link.m", "link.m.jam", "power", "warmth"]) expect(find(report, id), id).toBeUndefined();
    // What does not hang on the program is still worked out.
    for (const id of ["body.fit", "body.make", "body.load", "weight", "room"]) expect(find(report, id), id).toBeDefined();
    // The steps that are shown count only what runs: three tests of the body, and putting it together.
    expect(new Set(steps)).toEqual(new Set([4]));
    expect(wordsOf(report, made.design.unit, made.circuit).en[0].length).toBeGreaterThan(0);
  }, SLOW);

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
