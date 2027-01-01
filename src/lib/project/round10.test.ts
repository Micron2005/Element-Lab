import { beforeAll, describe, expect, it } from "vitest";
import { newDesign, newPart, newStep } from "../build/doc";
import type { Circuit } from "../circuit/types";
import { en, tr } from "../i18n";
import { newProject } from "./clean";
import { examples, wired } from "./examples";
import { testProject } from "./run";
import { figureOf, find, quick, ready, realTools, wordsOf } from "./testing";
import type { Link, Project, ProjectReport, Tools } from "./types";

/** The third review of the whole-project test (round 10, E10-1 to E10-3 in docs/BUGS.md). The circuits run with their real programs. */
const say = (key: string) => tr("en", key as keyof typeof en);
const SLOW = 170_000;
let tools: Tools;
/** The work test of Circuits for real, since an answer may pass its sentence on. */
let working: Tools;
beforeAll(async () => { const real = await realTools(); tools = quick(real); working = { ...tools, circuitTest: async (circuit, id) => (id === "work" ? real.circuitTest(circuit, id) : tools.circuitTest(circuit, id)) }; });
const codeOf = (circuit: Circuit) => circuit.parts.find((part) => part.kind === "uno")!.code!;
const setCode = (circuit: Circuit, code: string): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => (part.kind === "uno" ? { ...part, code } : part)) });
async function run(made: { design: ReturnType<typeof newDesign>; circuit: Circuit; project: Project }, using = tools): Promise<ProjectReport> {
  const report = await testProject(made.project, made.design, await ready(made.circuit), using);
  expect(wordsOf(report, made.design.unit, made.circuit).es.join("\n")).not.toMatch(/\{\w+\}/);
  return report;
}

describe("E10-1: how long a battery lasts is the average over a whole round of the program", () => {
  /** The soap dispenser without its button: the valve opens by itself, for so many seconds of every so many. */
  const timed = (loop: string) => {
    const soap = examples.soap(say);
    const circuit = { ...soap.circuit, parts: soap.circuit.parts.filter((part) => part.id !== "k"), wires: soap.circuit.wires.filter((one) => !one.a.startsWith("k.") && !one.b.startsWith("k.")) };
    return { ...soap, circuit: setCode(circuit, `void setup() {\n  pinMode(9, OUTPUT);\n}\nvoid loop() {\n${loop}}\n`) };
  };
  const on = (ms: number) => `  digitalWrite(9, HIGH);\n  delay(${ms});\n  digitalWrite(9, LOW);\n`;
  const hours = (report: ProjectReport) => (find(report, "power")!.numbers!.find((one) => one.label.key.endsWith(".hours"))!.value.vars!.n as { n: number }).n;
  it("5 s in 10 minutes, and 1 s in 30 s whichever comes first", async () => {
    const [rare, first, last] = [await run(timed(`${on(5000)}  delay(595000);\n`)), await run(timed(`${on(1000)}  delay(29000);\n`)), await run(timed(`  delay(29000);\n${on(1000)}`))];
    // The same round, only begun elsewhere: the same hours. They were 1.5 and 32.
    expect(Math.abs(hours(first) / hours(last) - 1)).toBeLessThan(0.03);
    // On for a 120th instead of a 30th of the time: it lasts longer.
    expect(hours(rare)).toBeGreaterThan(1.2 * hours(first));
    expect(hours(rare)).toBeLessThan(60);
  }, SLOW);
  it("where no round can be made out there is no number", async () => {
    // Once an hour, after counting 3,600 waits of a second: too long to be followed, and every round of loop() but one looks as if nothing ever came on.
    const report = await run(timed(`  static int n = 3600;\n  if (++n > 3600) {\n    n = 0;\n${on(5000)}  }\n  delay(1000);\n`));
    expect(find(report, "power")).toMatchObject({ level: "unknown", blame: "limit", text: { key: "project.power.noRound" } });
  }, SLOW);
});

describe("E10-2: a push that is weak because of the program is the program's doing", () => {
  const wheel = (nm: number, change: (code: string) => string = (code) => code) => {
    const design = newDesign("Wheel");
    const arm = newPart("Arm", newStep("bar", "mm", { length: "40", width: "20", height: "20" }));
    design.parts = [arm];
    design.tests.load = { ...design.tests.load, part: arm.id, kg: 0.1, where: "tip", held: "one", staysOn: false, way: "twist", turn: nm };
    const base = wired("pololu-4752-37d-30", "W");
    const circuit = setCode(base, change(codeOf(base)));
    return { design, circuit, project: { ...newProject("Thing"), body: design.id, circuit: circuit.id, links: [{ mover: "m", does: "twist", part: arm.id } as Link] } as Project };
  };
  const dim = (code: string) => code.replace("level < 255", "level < 60").replace("level = 74", "level = 20");
  it("level 60 of 255: the program is named, with what it gives at full power, and that is enough for a pass", async () => {
    const link = find(await run(wheel(0.5, dim)), "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "code", text: { key: "project.link.dimmed" } });
    const whole = (link.text.vars!.whole as { n: number }).n;
    const right = find(await run(wheel(0.5)), "link.m")!;
    expect(right.level).toBe("ok");
    // What it was told to give with the whole level is what it then gives.
    expect(Math.abs(whole / figureOf(right, "n.gives")! - 1)).toBeLessThan(0.03);
  }, SLOW);
  it("a load that is too much even at full power stays the motor's, dimmed or not", async () => {
    for (const change of [dim, (code: string) => code]) expect(find(await run(wheel(5, change)), "link.m")).toMatchObject({ level: "fail", blame: "circuit", text: { key: "project.twist.weak" } });
  }, SLOW);
  // A 28BYJ-48 gives less and less the faster it is stepped: its sheet starts it at 550 steps a second with nothing on it.
  // At 333 a second (3 ms) it loses steps against this syringe; at 125 (8 ms) it keeps up. Both are the rate, which is the program's.
  it("a stepper stepped every 1 ms or 3 ms is too fast, which is the program; every 8 ms is right", async () => {
    const pump = examples.pump(say);
    const at = (ms: number) => ({ ...pump, circuit: setCode(pump.circuit, codeOf(pump.circuit).replace("float wait = 16;", `float wait = ${ms};`)) });
    for (const ms of [1, 3]) expect(find(await run(at(ms)), "link.m")).toMatchObject({ level: "fail", blame: "code" });
    expect(find(await run(at(8)), "link.m")).toMatchObject({ level: "ok" });
  }, SLOW);
});

describe("E10-3: one that is switched off on its way says how far it got", () => {
  const bolt = (ms: number) => { const made = examples.bolt(say); return { ...made, circuit: setCode(made.circuit, codeOf(made.circuit).replace("delay(1500)", `delay(${ms})`)) }; };
  it("100 ms moves a bolt under 2 of its 20 mm: that is said", async () => {
    const report = await run(bolt(100));
    expect(find(report, "link.m")).toMatchObject({ level: "ok" });
    const short = find(report, "link.m.short")!;
    expect(short).toMatchObject({ level: "warn", blame: "code" });
    const went = (short.text.vars!.went as { mm: number }).mm;
    expect(went).toBeGreaterThan(0.5);
    expect(went).toBeLessThan(2);
    expect(short.text.vars!.far).toEqual({ mm: 20 });
  }, SLOW);
  it("the example, which gets there, has nothing of the kind", async () => {
    expect(find(await run(bolt(1500)), "link.m.short")).toBeUndefined();
  }, SLOW);
});

it("E10-4: an empty loop without end is told as that, and not as something that may still come", async () => {
  const made = examples.bolt(say);
  const report = await run({ ...made, circuit: setCode(made.circuit, codeOf(made.circuit).replace("void loop() {", "void loop() {\n  while (true) {}")) }, working);
  expect(find(report, "link.m")).toMatchObject({ level: "fail", blame: "code", text: { key: "project.link.never.says", vars: { says: { key: "circuit.code.endless" } } } });
}, SLOW);
