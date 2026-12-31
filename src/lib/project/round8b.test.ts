import { beforeAll, describe, expect, it } from "vitest";
import { newDesign, newPart, newStep } from "../build/doc";
import type { Design, Part, Step } from "../build/types";
import { wire } from "../circuit/doc";
import { OWN } from "../circuit/own";
import type { Circuit } from "../circuit/types";
import { en, tr } from "../i18n";
import { newProject } from "./clean";
import { examples, wired } from "./examples";
import { hollowsOf } from "./hollows";
import { testProject, VALVE_AWAY_DEG } from "./run";
import { figureOf, find, findingsOf, quick, ready, realTools, wordsOf } from "./testing";
import { verdictOf, type Finding, type Link, type Project, type ProjectReport, type Tools } from "./types";

/**
 * The follow-ups to the review of the whole-project test (E16 and E17 in docs/BUGS.md), each with the numbers of its hand sum.
 * E17: the tests of the body look at the finished shapes, as they do on the Build page, and a pass that says "count on less" is judged by the lower weight.
 * E16: an opening at the start is told by itself, an angle typed in as "shut" is read the way that fits where the mover stands, and one thing may lie at a slant.
 * The body tests and the circuit with its real program run for real. The three tests of Circuits on its own are answered at once.
 */
const say = (key: string) => tr("en", key as keyof typeof en);
const SLOW = 110_000;
const G = 9.81;
let tools: Tools;
beforeAll(async () => { tools = quick(await realTools()); });

const sized = (sizes: Record<string, number>): Record<string, string> => Object.fromEntries(Object.entries(sizes).map(([key, value]) => [key, String(value)]));
const step = (kind: Step["kind"], sizes: Record<string, number>, more: Partial<Step> = {}): Step => ({ ...newStep(kind, "mm", sized(sizes)), ...more });
const setCode = (circuit: Circuit, code: string): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => (part.kind === "uno" ? { ...part, code } : part)) });
const moverId = (circuit: Circuit) => circuit.parts.find((part) => part.kind.startsWith(OWN))!.id;
const joined = (design: Design, circuit: Circuit | null, links: Link[], sits: string | null = null): Project => ({ ...newProject("Thing"), body: design.id, circuit: circuit?.id ?? null, sits, links });
const english = (report: ProjectReport, design: Design, circuit: Circuit | null) => wordsOf(report, design.unit, circuit).en.join("\n").replace(/\u00a0/g, " ");
const keysOf = (item: Finding | undefined) => (item?.notes ?? []).map((note) => note.key);

/** What every answer has to keep to: what was not told is never a pass, and the verdict is that of its findings. */
function honest(report: ProjectReport) {
  for (const item of findingsOf(report)) if (item.level === "ok") expect(item.blame, item.id).toBeUndefined();
  expect(report.verdict).toBe(verdictOf(findingsOf(report)));
}
async function run(design: Design, circuit: Circuit | null, project: Project): Promise<{ report: ProjectReport; circuit: Circuit | null }> {
  const built = circuit && (await ready(circuit));
  const report = await testProject(project, design, built, tools);
  honest(report);
  // Every text has words in both languages, with nothing left unfilled.
  expect(wordsOf(report, design.unit, built).es.length).toBeGreaterThan(0);
  return { report, circuit: built };
}
/** One part, with the strength test of Build set to it: held at one end, the weight on the other. */
function one(name: string, first: Step, part: Partial<Part>, kg: number, extra: Step[] = []): { design: Design; part: Part } {
  const design = newDesign("Thing");
  const made = newPart(name, first, part);
  made.steps.push(...extra);
  design.parts = [made];
  design.tests.load = { ...design.tests.load, part: made.id, kg, where: "tip", held: "one", staysOn: false };
  return { design, part: made };
}

describe("E17: the tests of the body look at the finished shapes", () => {
  it("a part with a loose piece fails, blamed on the body, and the piece is named", async () => {
    // A bar of 100 x 10 x 10 mm, and a second one of 20 mm that stands 50 mm beside it and touches nothing.
    // By the sizes of its steps it could be made, and the formula for a bar passed 0.2 kg on it: the answer used to be "it should work".
    const { design } = one("Arm", step("bar", { length: 100, width: 10, height: 10 }), { material: "pla", making: "printed" }, 0.2, [step("bar", { length: 20, width: 10, height: 10 }, { at: ["0", "50", "0"] })]);
    const { report } = await run(design, null, joined(design, null, []));
    const make = find(report, "body.make")!;
    expect(make).toMatchObject({ level: "fail", blame: "body", open: "build" });
    const load = find(report, "body.load")!;
    expect(load).toMatchObject({ level: "fail", blame: "body", open: "build", text: { vars: { says: { key: "build.strong.pieces" } } } });
    expect(report.verdict).toBe("fail");
    const words = english(report, design, null);
    expect(words).toContain("Arm is in 2 pieces that do not touch. Step 2 (Bar) stands apart from the rest. Move it until it touches, or make it a part of its own.");
    expect(words).toContain("Arm is in 2 pieces that do not touch, so nothing is carried from one to the other. The loose piece is about 20 mm × 10 mm × 10 mm.");
    // The finished shapes were looked at, and the answer says so.
    expect(keysOf(make)).toContain("build.make.note.looked.printed");
    expect(keysOf(make)).not.toContain("build.make.note.notLooked");
  }, SLOW);

  it("a box printed with its floor up carries Build's warning about what hangs in the air", async () => {
    // A box of 80 x 50 x 30 mm with walls of 2 mm, turned over: the inside of its floor, 76 x 46 = 3,496 mm², lies 28 mm above the bed with nothing under it.
    const upside = (turned: boolean) => one("Tray", step("box", { length: 80, width: 50, height: 30, wall: 2, floor: 2 }, turned ? { turn: ["180", "0", "0"], at: ["0", "0", "30"] } : {}), { material: "pla", making: "printed" }, 0.1).design;
    const design = upside(true);
    design.tests.load = { ...design.tests.load, part: "" };
    const { report } = await run(design, null, joined(design, null, []));
    const make = find(report, "body.make")!;
    expect(make).toMatchObject({ level: "warn", open: "build" });
    const hangs = make.notes!.find((note) => note.key === "build.make.hangs")!;
    expect(hangs).toBeDefined();
    // Its whole surface: 4,000 mm² under the floor, 7,800 outside the walls, 504 on the rim, 6,832 inside the walls and the 3,496: 22,632 mm². 3,496 of that is 15.4%.
    expect(Number(hangs.vars!.percent)).toBeGreaterThanOrEqual(14);
    expect(Number(hangs.vars!.percent)).toBeLessThanOrEqual(17);
    expect(english(report, design, null)).toMatch(/Tray: this way up, about \d+% of its surface looks down over empty space\. Print it with supports, or turn it\./);
    // The right way up nothing hangs, and nothing is warned of.
    const right = upside(false);
    right.tests.load = { ...right.tests.load, part: "" };
    const fine = find((await run(right, null, joined(right, null, []))).report, "body.make")!;
    expect(fine.level).toBe("ok");
    expect(keysOf(fine)).not.toContain("build.make.hangs");
  }, SLOW);

  it("a pushed part that the formulas pass and the second way of checking does not is judged by the lower weight", async () => {
    // A bar of 100 x 20 x 5 mm printed on end, held at one end. Its layers hold 14 MPa: 6 x F x 100 / (20 x 5 x 5) = 1.2 F MPa, so it parts at 11.7 N,
    // which is 0.59 kg with a margin of 2. Checked with small bricks it is safe to about 0.55 kg. What it takes to move it is set to 0.57 kg: 5.59 N.
    // The formulas pass that, and it used to read "it should work". The lower weight is the one to count on.
    const bar = (kg: number) => one("Tab", step("bar", { length: 100, width: 20, height: 5, edge: 0 }), { material: "pla", making: "printed", up: "x" }, kg);
    const { design, part } = bar(0.57);
    const circuit = wired("actuonix-pq12-63-12", "Thing");
    const { report, circuit: built } = await run(design, circuit, joined(design, circuit, [{ mover: moverId(circuit), does: "push", part: part.id }]));
    // Build's own answer is a pass that says "count on less": that is no plain pass here.
    const load = find(report, "body.load")!;
    expect(load).toMatchObject({ level: "warn", blame: "body", text: { vars: { says: { key: "build.load.passLower" } } } });
    const lower = figureOf(load, "safeSecond")!;
    expect(lower).toBeGreaterThan(0.5);
    expect(lower).toBeLessThan(0.57);
    // The mover is strong enough for the 5.59 N. The part is not: by the lower weight it is safe to about 5.4 N.
    expect(find(report, "link.m")).toMatchObject({ level: "ok" });
    const takes = find(report, "link.m.takes")!;
    expect(takes).toMatchObject({ level: "fail", blame: "body", open: "build", text: { key: "project.push.lower", vars: { part: "Tab", force: { n: 0.57 * G, u: "N" }, lower: { n: lower * G, u: "N" } } } });
    expect(report.verdict).toBe("fail");
    expect(english(report, design, built)).toMatch(/Pushed this way, Tab holds the 5\.59 N it takes to move it by the beam formulas only\. Checked a second way, it is safe up to 5\.[2-5]\d? N\. The lower one counts: make it stouter\./);
    // Under both weights nothing is taken back: 0.5 kg is 4.9 N.
    const under = bar(0.5);
    const { report: fine } = await run(under.design, circuit, joined(under.design, circuit, [{ mover: moverId(circuit), does: "push", part: under.part.id }]));
    expect(find(fine, "body.load")).toMatchObject({ level: "ok" });
    expect(find(fine, "link.m.takes")).toBeUndefined();
    // The second way was run all the same, and the answer says what it gave.
    expect(keysOf(find(fine, "body.load"))).toContain("build.strong.note.second");
  }, 3 * SLOW);
});

describe("E16: a mover with a signal wire that opens the way out", () => {
  /** The soap dispenser's body with a servo on its way out. This servo's shaft goes through 120 degrees for the 180 a program writes: 90 is 60, 20 is 13.3, 160 is 106.7. */
  const valve = (setup: string, loop: string, shut?: number) => {
    const made = examples.soap(say);
    const circuit = setCode(wired("hitec-hs-422", "Thing"), `#include <Servo.h>\nServo s;\nvoid setup() { s.attach(9); ${setup} }\nvoid loop() { ${loop} }\n`);
    return { design: made.design, circuit, project: joined(made.design, circuit, [{ mover: moverId(circuit), does: "valve", part: made.design.parts[0].id, keeps: "steady", ...(shut === undefined ? {} : { shut }) }]) };
  };
  const isAt = (angle: unknown, at: number) => expect(Math.abs(Number(angle) - at)).toBeLessThanOrEqual(1);

  it("held in the middle before the program first sends it anywhere: that opening is told by itself and not averaged in", async () => {
    // It waits 2 s in the middle, and then opens for half a second every three. The 2 s were counted as an opening like the others:
    // "open each time" read 1.5 s, the mean of 2.3 s and 0.7 s, and the dose with it.
    const made = valve("s.write(90); delay(2000);", "s.write(0); delay(2500); s.write(180); delay(500);");
    const { report, circuit } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.valve.dose" } });
    expect(figureOf(link, "n.rest")).toBe(0);
    // Half a second and the swing back: 120 degrees at 0.21 s for 60 is 0.42 s, less the last 10 degrees.
    expect(figureOf(link, "n.open")!).toBeGreaterThanOrEqual(0.5);
    expect(figureOf(link, "n.open")!).toBeLessThan(1);
    expect(figureOf(link, "n.dose")).toBeCloseTo(figureOf(link, "n.rate")! * figureOf(link, "n.open")!, 6);
    // The start: 2 s at 60 degrees, and the swing down to nought.
    const start = find(report, "link.m.start")!;
    expect(start).toMatchObject({ level: "warn", blame: "code", text: { key: "project.valve.start", vars: { angle: 60, rest: 0 } } });
    const seconds = Number(start.text.vars!.seconds);
    expect(seconds).toBeGreaterThanOrEqual(2);
    expect(seconds).toBeLessThan(2.5);
    expect(start.numbers!.map((item) => item.label.key)).toEqual(["project.n.start", "project.n.rest"]);
    expect(link.notes!.find((note) => note.key === "project.valve.note.start")!.vars).toEqual({ angle: 60, seconds });
    expect(english(report, made.design, circuit)).toMatch(/At the start .+ is held at 60° for 2(\.\d+)? s and never comes back there\. The way out is shut at 0°, so it is open once at the start for that long\./);
  }, SLOW);

  it("going from there straight to where it is open: the wait is the start, and the opening after it is one of the swing", async () => {
    // A second and a half where being attached alone holds it (its middle pulse: 61.5 degrees of this shaft), then 0.5 s open and 2.5 s shut, again and again.
    // The first opening used to be the wait and the half second in one: 2 s and more.
    const made = valve("delay(1500);", "s.write(160); delay(500); s.write(20); delay(2500);");
    const { report } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.valve.dose" } });
    isAt(figureOf(link, "n.rest"), (20 * 120) / 180);
    expect(figureOf(link, "n.open")!).toBeGreaterThanOrEqual(0.5);
    expect(figureOf(link, "n.open")!).toBeLessThan(1);
    const start = find(report, "link.m.start")!;
    expect(start).toMatchObject({ level: "warn", text: { key: "project.valve.start", vars: { angle: 61 } } });
    expect(Number(start.text.vars!.seconds)).toBeGreaterThanOrEqual(1.3);
    expect(Number(start.text.vars!.seconds)).toBeLessThan(1.7);
  }, SLOW);

  it("sent to one angle after the start and left there: it never opens again, and that is not one opening each time", async () => {
    // A second in the middle, then to 20 and nothing more. It used to read "opens the way out for 1 s each time".
    const made = valve("delay(1000); s.write(20);", "delay(100);");
    const { report, circuit } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "code", text: { key: "project.valve.stillAfter", vars: { start: 61 } } });
    isAt(link.text.vars!.angle, (20 * 120) / 180);
    expect(figureOf(link, "n.open")).toBeUndefined();
    expect(figureOf(link, "n.dose")).toBeUndefined();
    const start = find(report, "link.m.start")!;
    expect(start).toMatchObject({ level: "warn", text: { key: "project.valve.start", vars: { angle: 61 } } });
    // The second in the middle and the swing down from there: 48 degrees at 0.21 s for 60, less the last 10.
    expect(Number(start.text.vars!.seconds)).toBeGreaterThanOrEqual(1);
    expect(Number(start.text.vars!.seconds)).toBeLessThan(1.4);
    expect(english(report, made.design, circuit)).toContain("so the way out is never opened again");
    expect(report.verdict).toBe("fail");
  }, SLOW);

  it("one that never moves, with the angle of the program typed in as shut: it stands where it is shut, and is not read as open", async () => {
    // The program writes 90 once: the shaft stands at 60 degrees. "Shut at 90" was held against the 60 as it stood: 30 degrees away, "the way out stays open".
    const made = valve("s.write(90);", "delay(100);", 90);
    const { report, circuit } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "code", text: { key: "project.valve.still", vars: { angle: 60 } } });
    expect(figureOf(link, "n.shut")).toBe(60);
    // Which of the two angles was meant is said.
    expect(link.notes!.find((note) => note.key === "project.valve.note.read.program")!.vars).toEqual({ said: 90, at: 60, range: 120 });
    expect(english(report, made.design, circuit)).toContain("The 90° set as shut was read as an angle of the program. The shaft of this mover turns 120° for the program's 180°, so it stands at 60° then.");
    expect(find(report, "link.m.start")).toBeUndefined();
  }, SLOW);

  it("the same with the angle of the shaft typed in, and with an angle it does not stand at by either reading", async () => {
    // 60 is where the shaft stands: shut, and never opened. Read as an angle of the program it would be 40 degrees of the shaft.
    const shaft = valve("s.write(90);", "delay(100);", 60);
    const { report } = await run(shaft.design, shaft.circuit, shaft.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", text: { key: "project.valve.still", vars: { angle: 60 } } });
    expect(link.notes!.find((note) => note.key === "project.valve.note.read.shaft")!.vars).toEqual({ said: 60, other: 40 });
    // 20 is 40 degrees from where it stands as an angle of the shaft, and 47 as one of the program (13 degrees of the shaft): open all the time, either way.
    // It used to read "still holds the way out open when the 6 s are over", with a dose for those seconds.
    const away = valve("s.write(90);", "delay(100);", 20);
    const { report: open, circuit } = await run(away.design, away.circuit, away.project);
    const stuck = find(open, "link.m")!;
    expect(stuck).toMatchObject({ level: "fail", blame: "code", text: { key: "project.valve.open", vars: { angle: 60, shut: 20 } } });
    expect(stuck.numbers!.map((item) => item.label.key)).toEqual(["project.n.stands", "project.n.shut"]);
    expect(figureOf(stuck, "n.dose")).toBeUndefined();
    expect(stuck.notes!.find((note) => note.key === "project.valve.note.read.shaft")!.vars).toEqual({ said: 20, other: 13 });
    expect(english(open, away.design, circuit)).toContain("is held at 60° the whole time and never moves. The way out is shut at 20°, so it is open all the time.");
    expect(open.verdict).toBe("fail");
  }, 2 * SLOW);

  it("an angle of the program does not read the wrong way round where the other end lies nearer to the number", async () => {
    // Shut at 90 of the program (60 degrees of the shaft) for 2.5 s, open at 160 (106.7) for half a second.
    // As a number, 90 is nearer to 106.7 than to 60: the open end was taken as shut, and it read "open for 2.5 s each time".
    const made = valve("", "s.write(90); delay(2500); s.write(160); delay(500);", 90);
    const { report } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.valve.dose" } });
    expect(figureOf(link, "n.shut")).toBe(60);
    expect(figureOf(link, "n.open")!).toBeGreaterThanOrEqual(0.5);
    expect(figureOf(link, "n.open")!).toBeLessThan(1);
    expect(link.notes!.find((note) => note.key === "project.valve.note.shut")!.vars).toEqual({ angle: 60, said: 90, away: VALVE_AWAY_DEG });
    expect(keysOf(link)).toContain("project.valve.note.read.program");
  }, SLOW);
});

describe("E16: whether one thing goes into the body at a slant", () => {
  /** A box with walls and a floor of 2 mm, of this size inside. */
  const boxed = (x: number, y: number, z: number): Design => {
    const design = newDesign("Box");
    design.parts = [newPart("Box", step("box", { length: x + 4, width: y + 4, height: z + 2, wall: 2, floor: 2 }))];
    return design;
  };

  it("a small board that only goes in leaning is said to go in, at a slant, and is not failed", async () => {
    // A Pico is 51 x 21 x 4 mm. Inside 45 x 22 x 32 mm it does not lie along any wall: 51 mm is too long for all three.
    // Leaning across the wall of 45 x 32 mm it takes 31.05 mm of the height. It used to read "does not go into Box".
    const design = boxed(45, 22, 32);
    expect(hollowsOf(design)[0]).toMatchObject({ shape: "box", inside: [45, 22, 32] });
    const circuit = wire("Pico", { u: ["pico"] }, [], []);
    const { report, circuit: built } = await run(design, circuit, joined(design, circuit, [], design.parts[0].id));
    const room = find(report, "room")!;
    expect(room).toMatchObject({ level: "warn", blame: "body", text: { key: "project.room.slant", vars: { thing: { part: "u" }, part: "Box" } } });
    expect(english(report, design, built)).toContain("goes into Box only at a slant, corner to corner. It is 51 mm by 21 mm by 4 mm, and the room inside is 45 mm by 22 mm by 32 mm.");
    // Two millimetres lower and it does not go in at any slant: that is a failure, and it says what was tried.
    const low = boxed(45, 22, 30);
    const { report: tight, circuit: again } = await run(low, circuit, joined(low, circuit, [], low.parts[0].id));
    expect(find(tight, "room")).toMatchObject({ level: "fail", blame: "body", text: { key: "project.room.no" } });
    expect(english(tight, low, again)).toContain("does not go into Box, neither laid straight nor at a slant.");
  }, SLOW);

  it("with a battery beside it, a board that only goes in at a slant leaves it open whether both go in", async () => {
    // Inside 49 x 27 x 32 mm: the 9 V block (48.5 x 26.5 x 17.5 mm) lies along the walls, the Pico (51 mm) only leans. Together at a slant is not tried.
    const design = boxed(49, 27, 32);
    const circuit = wire("Pico", { u: ["pico"], p: ["nine"] }, [], []);
    const { report } = await run(design, circuit, joined(design, circuit, [], design.parts[0].id));
    expect(find(report, "room")).toMatchObject({ level: "unknown", blame: "limit", open: "build", text: { key: "project.room.slantMore", vars: { thing: { part: "u" }, count: 2 } } });
  }, SLOW);
});
