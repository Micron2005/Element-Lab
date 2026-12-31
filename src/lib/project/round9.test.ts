import { beforeAll, describe, expect, it } from "vitest";
import { newDesign, newPart, newStep } from "../build/doc";
import type { Design, Part } from "../build/types";
import { cleanCircuit } from "../circuit/clean";
import { wire } from "../circuit/doc";
import { OWN } from "../circuit/own";
import type { Circuit, CircuitPart, TestReport as CircuitReport } from "../circuit/types";
import { en, es, tr } from "../i18n";
import { flowAt } from "../machine/flow";
import type { Flow } from "../machine/types";
import { fluidById } from "../build/mixes";
import { cleanProject, NEEDS, newProject } from "./clean";
import { examples, wired } from "./examples";
import { LIMIT_KEYS } from "./keys";
import { testProject } from "./run";
import { figureOf, find, findingsOf, passing, quick, ready, realTools, wordsOf } from "./testing";
import { verdictOf, type Finding, type Link, type Project, type ProjectReport, type Tools } from "./types";

/**
 * The cases of the second review of the whole-project test (round 9, E9-1 and E9-3 to E9-12 in docs/BUGS.md), each with the numbers of its hand sum.
 * What they have in common: a mover that was not driven, or not for long enough, is not "too weak"; what a container gives is what its pressure can
 * really deliver, and where nothing keeps that pressure up the answer says so; a piston has an end of its way.
 * The body tests and the circuit with its real program run for real. The three tests of Circuits on its own are answered at once, except where a test says otherwise.
 */
const say = (key: string) => tr("en", key as keyof typeof en);
const SLOW = 170_000;
let real: Tools;
let tools: Tools;
/** The work test of Circuits for real, since some answers pass its sentence on; its other two tests answered at once. */
let working: Tools;
beforeAll(async () => {
  real = await realTools();
  tools = quick(real);
  working = { ...real, circuitTest: async (circuit, id) => (id === "work" ? real.circuitTest(circuit, id) : passing) };
});

const sized = (sizes: Record<string, number>): Record<string, string> => Object.fromEntries(Object.entries(sizes).map(([key, value]) => [key, String(value)]));
const setPart = (circuit: Circuit, id: string, change: (part: CircuitPart) => void): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => { if (part.id !== id) return part; const next = { ...part, values: { ...part.values }, options: { ...part.options } }; change(next); return next; }) });
const codeOf = (circuit: Circuit) => circuit.parts.find((part) => part.kind === "uno")!.code!;
const setCode = (circuit: Circuit, code: string): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => (part.kind === "uno" ? { ...part, code } : part)) });
const moverId = (circuit: Circuit) => circuit.parts.find((part) => part.kind.startsWith(OWN))!.id;
const joined = (design: Design, circuit: Circuit, links: Link[], sits: string | null = null): Project => ({ ...newProject("Thing"), body: design.id, circuit: circuit.id, sits, links });
const english = (report: ProjectReport, design: Design, circuit: Circuit | null) => wordsOf(report, design.unit, circuit).en.join("\n").replace(/\u00a0/g, " ");
const keysOf = (item: Finding | undefined) => (item?.notes ?? []).map((note) => note.key);
/** The figures of a mover's own sheet, as the circuit carries them. */
const sheetOf = (circuit: Circuit, id = "m") => circuit.own.find((own) => own.id === circuit.parts.find((part) => part.id === id)!.kind.slice(OWN.length))!.numbers;
const labelsOf = (item: Finding | undefined) => (item?.numbers ?? []).map((figure) => figure.label.key.replace("project.n.", ""));
/** A duration as a finding shows it: in seconds below a minute, in hours from there. */
const secondsOf = (item: Finding | undefined, label: string): number | undefined => {
  const value = item?.numbers?.find((figure) => figure.label.key.endsWith(label))?.value.vars?.n as { n: number; u: string } | undefined;
  return value === undefined ? undefined : value.u === "h" ? value.n * 3600 : value.n;
};

/** What every answer has to keep to: what was not told is never a pass, and the verdict is that of its findings. */
function honest(report: ProjectReport) {
  for (const item of findingsOf(report)) if (item.level === "ok") expect(item.blame, item.id).toBeUndefined();
  expect(report.verdict).toBe(verdictOf(findingsOf(report)));
}
async function run(design: Design, circuit: Circuit, project: Project, using: Tools = tools): Promise<{ report: ProjectReport; circuit: Circuit }> {
  const built = await ready(circuit);
  const report = await testProject(project, design, built, using);
  honest(report);
  // Every text has words in both languages, with nothing left unfilled.
  expect(wordsOf(report, design.unit, built).es.length).toBeGreaterThan(0);
  return { report, circuit: built };
}
/** A syringe: a tube 19 mm wide outside and 80 mm long with walls of 2 mm, a nozzle with a hole of 0.8 mm on it, and water. It holds 9.87 mL. */
function syringe(bar = 0.5) {
  const design = newDesign("Syringe");
  const barrel = newPart("Barrel", newStep("tube", "mm", sized({ outside: 19, wall: 2, length: 80, floor: 0 })));
  const nozzle = newPart("Nozzle", newStep("nozzle", "mm", sized({ fits: 14.8, flange: 19, thick: 3, plug: 6, wall: 1.5, tip: 8, hole: 0.8, straight: 4 })), { seat: { on: barrel.id, end: "top" } });
  const plunger: Part = newPart("Plunger", newStep("bar", "mm", sized({ length: 12, width: 14.9, height: 14.9 }), { shape: "round" }), { at: ["-7.45", "0", "16"], turn: ["0", "90", "0"] });
  design.parts = [barrel, nozzle, plunger];
  design.joins = [{ id: `${nozzle.id}-${barrel.id}`, a: barrel.id, b: nozzle.id, kind: "screwed", glue: "epoxy" }];
  design.tests.pressure = { ...design.tests.pressure, part: barrel.id, bar };
  design.tests.spray = { ...design.tests.spray, mode: "now", fluid: "plain:water" };
  return { design, barrel };
}
const BORE = 15;
const FACE = (Math.PI / 4) * BORE ** 2;

describe("E9-1: a mover that is not driven, or not for long enough, is not too weak", () => {
  const bolt = (change: (code: string) => string) => { const made = examples.bolt(say); return { ...made, circuit: setCode(made.circuit, change(codeOf(made.circuit))) }; };
  const waits = (ms: number) => bolt((code) => code.replace("delay(1500)", `delay(${ms})`));

  it("both direction pins high: the program is blamed, in the words of the work test, and no force of nought is shown", async () => {
    // The bridge brakes with both pins high, so the actuator never moves. It read "cannot push Bolt: that takes 2.94 N, and it gives 0 N at most",
    // blamed on the circuit, while the Circuits section of the same answer said the program never sets the pins the way it needs.
    const made = bolt((code) => code.replace("digitalWrite(pin, HIGH);", "digitalWrite(out, HIGH); digitalWrite(back, HIGH);"));
    const { report, circuit } = await run(made.design, made.circuit, made.project, working);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "code", text: { key: "project.link.never.says" } });
    // The sentence passed on is the one the work test of Circuits gives for this mover, about its program.
    const says = link.text.vars!.says as { key: string };
    expect(says.key).toMatch(/^circuit\.code\./);
    expect(find(report, "circuit.work")!.level).not.toBe("ok");
    expect(labelsOf(link)).not.toContain("gives");
    expect(english(report, made.design, circuit)).not.toMatch(/gives 0 N|too weak/);
    expect(report.verdict).toBe("fail");
  }, SLOW);

  it("on for 20 ms at a time: the program is blamed, with how long it was on, how far it went and how long its travel takes; that wait makes it arrive", async () => {
    // It read "At its strongest it gives 45 N, but it does not keep that up while it runs: it carries less than 368 mN", blamed on the circuit.
    // 368 mN is 2.94 N halved three times: a figure of the search, not of the actuator, which pushed with all it has for the 20 ms it was on.
    const made = waits(20);
    const { report, circuit } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "code", text: { key: "project.link.brief" } });
    expect(labelsOf(link)).not.toContain("carries");
    const [needs, gives, on, went, pace, whole] = [figureOf(link, "n.needs")!, figureOf(link, "n.gives")!, secondsOf(link, "n.fedFor")!, figureOf(link, "n.went")!, figureOf(link, "n.pace")!, secondsOf(link, "n.travelTime")!];
    expect(gives).toBeGreaterThan(10 * needs);
    // It had current for the 20 ms of the program each time, to within one look of the board.
    expect(on).toBeGreaterThanOrEqual(0.02);
    expect(on).toBeLessThan(0.03);
    // In that time it cannot have gone farther than at its pace, out and back again: and it went too little to count as having moved.
    expect(went).toBeLessThanOrEqual(2 * pace * on);
    expect(went).toBeLessThan(1);
    // Its pace by its own sheet: the volts left over from what the load takes, over its volts for each metre a second.
    // A full battery gives a little more than the volts the sheet names, so up to a tenth more than that; and not less than half of it.
    const sheet = sheetOf(circuit);
    const amps = (sheet.rub + needs / (sheet.keeps / 100)) / sheet.each;
    const bySheet = (((sheet.maxVolts ?? 12) - amps * sheet.ohms) / sheet.each) * 1000;
    expect(pace).toBeGreaterThan(0.5 * bySheet);
    expect(pace).toBeLessThanOrEqual(1.1 * bySheet);
    expect(whole).toBeCloseTo(sheet.far / pace + 0.05, 6);
    const words = english(report, made.design, circuit);
    expect(words).toMatch(/is strong enough: this takes 2\.94 N and held still it gives \d+(\.\d+)? N\. But it has current for only 2\d(\.\d+)? ms at a time/);
    expect(words).not.toMatch(/carries less than|too weak|does not keep that up/);

    // The fix that is offered, applied: on for the time its whole travel takes. It passes, and with that load on it the actuator arrives at its end.
    const mended = waits(Math.ceil(whole * 1000));
    const again = await run(mended.design, mended.circuit, mended.project);
    expect(find(again.report, "link.m")).toMatchObject({ level: "ok", text: { key: "project.push.ok" } });
    expect(again.report.verdict).toBe("pass");
    const loaded = await ready(setPart(mended.circuit, "m", (part) => { part.values.against = needs; }));
    expect((await tools.follow(loaded, 6)).movers.m.most.way).toBeGreaterThan(0.98 * sheet.far);
  }, 2 * SLOW);

  it("a sweep of waits around the one it needs: the program is blamed until it moves, then nothing is, and it is never called too weak", async () => {
    // What decides is how far it gets at its pace in the time it is on: far too short a wait moves it less than half a millimetre,
    // a wait a few times longer than it takes to get going moves it some millimetres. The pace is read from the first answer.
    const brief = waits(20);
    const first = await run(brief.design, brief.circuit, brief.project);
    const pace = figureOf(find(first.report, "link.m"), "n.pace")!;
    expect(pace).toBeGreaterThan(0);
    const reach = (ms: number) => pace * Math.max(0, ms / 1000 - 0.05);
    for (const ms of [30, 250, 700]) {
      const made = waits(ms);
      const { report } = await run(made.design, made.circuit, made.project);
      const link = find(report, "link.m")!;
      expect(link.text.key, String(ms)).not.toMatch(/weak|slips/);
      expect(labelsOf(link), String(ms)).not.toContain("carries");
      if ((pace * ms) / 1000 < 0.5) expect(link, String(ms)).toMatchObject({ level: "fail", blame: "code", text: { key: "project.link.brief" } });
      else { expect(reach(ms), String(ms)).toBeGreaterThan(2); expect(link, String(ms)).toMatchObject({ level: "ok" }); expect(report.verdict, String(ms)).toBe("pass"); }
    }
  }, 3 * SLOW);
});

describe("E9-6: a battery that cuts out is not a mover that is too weak", () => {
  it("the join passes on why the work test says the valve never pulls in, names the battery, and a battery that gives enough passes", async () => {
    // The soap dispenser with a battery that switches itself off above 0.2 A. The solenoid takes about 1 A (12 V across its coil).
    // It read "is too weak for what it has to move" at the join, with the reason only in the Circuits section.
    const made = examples.soap(say);
    const small = setPart(made.circuit, "p", (part) => { part.values.ah = 0.1; part.values.most = 0.2; });
    const { report, circuit } = await run(made.design, small, made.project, working);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "circuit", text: { key: "project.valve.weak.says" } });
    expect((link.text.vars!.says as { key: string }).key).toBe("circuit.why.tripped");
    expect(figureOf(link, "n.cellGives")).toBe(0.2);
    const takes = figureOf(link, "n.moverTakes")!;
    const coil = sheetOf(circuit);
    expect(takes).toBeGreaterThan(0.2);
    expect(takes).toBeLessThanOrEqual((coil.maxVolts ?? 12.6) / coil.ohms * 1.05);
    expect(keysOf(link)).toContain("project.valve.note.cell");
    expect(english(report, made.design, circuit)).not.toMatch(/too weak for what it has to move/);

    // The fix that is offered, applied: a battery that gives what the mover takes and some more for the rest.
    const stout = setPart(small, "p", (part) => { part.values.most = Math.ceil(takes + 1); });
    const again = await run(made.design, stout, made.project, working);
    expect(find(again.report, "link.m")).toMatchObject({ level: "ok", text: { key: "project.valve.dose" } });
  }, 2 * SLOW);
});

describe("E9-3, E9-4, E9-8: what a container gives is what its pressure can deliver", () => {
  const soap = (link: Partial<Link> = {}, change: (code: string) => string = (code) => code) => {
    const made = examples.soap(say);
    const circuit = setCode(made.circuit, change(codeOf(made.circuit)));
    return { design: made.design, circuit, project: { ...made.project, links: [{ ...made.project.links[0], ...link }] }, bottle: made.design.parts[0] };
  };

  it("with nothing said about what keeps the pressure up, the shots from one filling are only a warning with its condition", async () => {
    // The soap bottle: 239 mL at 0.1 bar. "One filling gives about 50" took the pressure to stay at 0.1 bar to the last drop, and said so nowhere.
    const made = soap({ keeps: undefined });
    const { report, circuit } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "warn", blame: "joined", text: { key: "project.valve.doseIf", vars: { bar: 0.1 } } });
    expect(figureOf(link, "n.dose")).toBeCloseTo(figureOf(link, "n.rate")! * figureOf(link, "n.open")!, 6);
    expect(figureOf(link, "n.fills")).toBe(Math.floor(figureOf(link, "n.contains")! / figureOf(link, "n.dose")!));
    expect(english(report, made.design, circuit)).toMatch(/only if something keeps the pressure at 0\.1 bar all the while/);
    // A warning, not a failure: the rest of it is as it was.
    expect(report.verdict).toBe("pass");

    // Said to be kept up from outside: the same figures, as a plain answer that names what it rests on.
    const steady = soap({ keeps: "steady" });
    const kept = find((await run(steady.design, steady.circuit, steady.project)).report, "link.m")!;
    expect(kept).toMatchObject({ level: "ok", text: { key: "project.valve.dose" } });
    expect(keysOf(kept)).toContain("project.valve.note.steady");
    expect(figureOf(kept, "n.fills")).toBe(figureOf(link, "n.fills"));
  }, 2 * SLOW);

  it("with air shut in, the air swells and the bottle stops long before it is empty; the weight does not count it full", async () => {
    // Half of the 239 mL is air at 0.1 bar. It stops when the air is down to the pressure outside:
    // 119.5 mL × ((1.113 / 1.013)^(1/1.2) − 1) = 9.7 mL in all, which is two shots of about 4 mL and not fifty.
    const made = soap({ keeps: "air", air: 50 });
    const { report, circuit } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "warn", blame: "joined", text: { key: "project.valve.air" } });
    // Half and half: as much air as liquid.
    const gas = figureOf(link, "n.air")!;
    expect(gas).toBeCloseTo(figureOf(link, "n.contains")!, 6);
    expect(gas).toBeGreaterThan(118);
    expect(gas).toBeLessThan(121);
    const ever = gas * (((1.013 + 0.1) / 1.013) ** (1 / 1.2) - 1);
    expect(ever).toBeGreaterThan(9.5);
    expect(ever).toBeLessThan(9.9);
    expect(figureOf(link, "n.everOut")!).toBeGreaterThan(0.97 * ever);
    expect(figureOf(link, "n.everOut")!).toBeLessThanOrEqual(ever);
    // The first shot is less than at a steady 0.1 bar, since the pressure falls while it runs, and the shots that give at least half of it are two.
    expect(figureOf(link, "n.dose")!).toBeLessThan(figureOf(link, "n.rate")! * figureOf(link, "n.open")!);
    expect(figureOf(link, "n.dose")!).toBeGreaterThan(0.8 * figureOf(link, "n.rate")! * figureOf(link, "n.open")!);
    expect(figureOf(link, "n.fills")).toBe(2);
    expect(english(report, made.design, circuit)).toMatch(/2 times give at least half of that, and in all 9\.7\d? of the 1(19|20)(\.\d)? mL come out/);
    // The weight: half of the bottle is liquid.
    const weight = find(report, "weight")!;
    const full = find((await run(soap().design, soap().circuit, soap().project)).report, "weight")!;
    expect(figureOf(weight, "n.fluid")!).toBeCloseTo(figureOf(full, "n.fluid")! / 2, 6);
    expect(keysOf(weight)).toContain("project.weight.note.air");
  }, 2 * SLOW);

  it("a valve that never shuts again gives no shots: it says when the container is empty", async () => {
    // 239 mL at 12.5 mL a second: empty after 19 s. It showed "comes out each time" and "times from one filling" for a valve that never shut.
    const made = soap({}, (code) => code.replace("digitalWrite(valve, LOW);", ""));
    const { report, circuit } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "warn", blame: "code", text: { key: "project.valve.staysEmpty" } });
    expect(labelsOf(link)).not.toContain("dose");
    expect(labelsOf(link)).not.toContain("fills");
    expect(labelsOf(link)).not.toContain("open");
    const [rate, holds] = [figureOf(link, "n.rate")!, figureOf(link, "n.contains")!];
    expect(secondsOf(link, "n.empties")).toBeCloseTo(holds / rate, 6);
    expect(holds / rate).toBeGreaterThan(18);
    expect(holds / rate).toBeLessThan(20.5);
    expect(english(report, made.design, circuit)).toMatch(/Bottle is empty after 19(\.\d)? s\./);
  }, SLOW);

  it("a pump and a valve on one container: the valve lets out what the pump pushes in between two openings", async () => {
    // The syringe pump of the examples (a small geared stepper on a screw of 2 mm a turn, a piston 15 mm wide) with the soap dispenser's valve on
    // the same barrel. The pump pushes about 0.011 mL a second and the valve opens once in the 6 s followed: 0.066 mL at most each time.
    // The valve's answer took the 0.5 bar of the pressure test as given and said several mL a shot, beside a pump that "never reaches 0.5 bar".
    const [pump, valve] = [examples.pump(say), examples.soap(say)];
    const re = (ref: string) => { const [id, pin] = ref.split("."); return `${id}z.${pin}`; };
    const merged = { ...pump.circuit, own: [...pump.circuit.own, ...valve.circuit.own.filter((own) => !pump.circuit.own.some((one) => one.id === own.id))], parts: [...pump.circuit.parts, ...valve.circuit.parts.map((part) => ({ ...part, id: `${part.id}z` }))], wires: [...pump.circuit.wires, ...valve.circuit.wires.map((item) => ({ ...item, id: `${item.id}b`, a: re(item.a), b: re(item.b) }))] };
    const circuit = cleanCircuit(JSON.parse(JSON.stringify(merged)))!;
    const barrel = pump.design.parts[0].id;
    const project = cleanProject(JSON.parse(JSON.stringify(joined(pump.design, circuit, [{ mover: "m", does: "squeeze", part: barrel, bore: BORE, lead: 2 }, { mover: "mz", does: "valve", part: barrel }]))))!;
    const { report, circuit: built } = await run(pump.design, circuit, project);
    const [squeeze, slow, link] = [find(report, "link.m")!, find(report, "link.m.slow")!, find(report, "link.mz")!];
    expect(squeeze).toMatchObject({ level: "ok" });
    expect(link).toMatchObject({ level: "ok", text: { key: "project.valve.pumped" } });
    const flow = figureOf(slow, "n.flow")!;
    expect(flow).toBeGreaterThan(0.005);
    expect(flow).toBeLessThan(0.03);
    expect(figureOf(link, "n.pumpRate")).toBe(flow);
    // One opening in the time followed: the time between openings is that time.
    const every = secondsOf(link, "n.every")!;
    expect(every).toBeCloseTo(6, 6);
    expect(figureOf(link, "n.doseMost")).toBeCloseTo(flow * every, 9);
    expect(figureOf(link, "n.fills")).toBe(Math.floor(figureOf(link, "n.contains")! / (flow * every)));
    // Not the figure of a steady 0.5 bar at the opening, which is some hundred times more.
    expect(labelsOf(link)).not.toContain("rate");
    expect(labelsOf(link)).not.toContain("dose");
    expect(keysOf(link)).toContain("project.valve.note.pumped");
    // The valve shuts the way out, so the pump does press against a blocked way out: that is no longer an "if ever".
    expect(find(report, "link.m.blocked")!.text.vars!.when).toEqual({ key: "project.squeeze.when.shut" });
    expect(english(report, pump.design, built)).toMatch(/What comes out is what .+ pushes in: 0\.01\d* mL a second, so no more than 0\.0\d+ mL each time, once every 6 s as here\./);
  }, 2 * SLOW);
});

describe("E9-5: a piston has an end of its way", () => {
  it("an actuator with less travel than the barrel is long can never empty it, and the answer says how much it pushes out", async () => {
    // A linear actuator with 20 mm of travel straight on a piston 15 mm wide: 20 × π/4 × 15² = 3.53 mL of the barrel's 9.87 mL, 36% of it.
    const { design, barrel } = syringe();
    const circuit = wired("actuonix-pq12-63-12", "Pump");
    const { report, circuit: built } = await run(design, circuit, joined(design, circuit, [{ mover: moverId(circuit), does: "squeeze", part: barrel.id, bore: BORE }]));
    const travel = find(report, "link.m.travel")!;
    expect(travel).toMatchObject({ level: "warn", blame: "joined", text: { key: "project.squeeze.short" } });
    const far = sheetOf(built).far;
    expect(figureOf(travel, "n.pushesOut")).toBeCloseTo((far * FACE) / 1000, 9);
    expect((20 * FACE) / 1000).toBeCloseTo(3.534, 3);
    const holds = figureOf(travel, "n.contains")!;
    expect(holds).toBeGreaterThan(9.8);
    expect(holds).toBeLessThan(9.95);
    expect(travel.text.vars!.share).toBeCloseTo((100 * far * FACE) / 1000 / holds, 6);
    expect(english(report, design, built)).toMatch(/goes 20 mm at most\. That pushes 3\.53 mL out of Barrel, which holds 9\.87 mL: 35\.8% of it\. It can never empty it\./);
    // It switches itself off at its own end, so nothing stalls: no end of the container is reached.
    expect(find(report, "link.m.end")).toBeUndefined();
  }, SLOW);

  it("a stepper that empties the barrel inside the time followed: it says when, the stall there is certain, and stopping the program in time mends it", async () => {
    // A NEMA 17 on a screw of 8 mm a turn and a piston 15 mm wide. At full speed it pushes about 3.3 mL a second out of 9.87 mL: that alone is 3.0 s,
    // and its program starts it slowly, so it is some tenths later, inside the 6 s followed. It then presses on with all it has, far past what
    // the barrel holds. That read as a warning "if the way out is ever blocked".
    const { design, barrel } = syringe();
    const circuit = wired("stepperonline-17hs19-2004s1", "Pump");
    const project = joined(design, circuit, [{ mover: moverId(circuit), does: "squeeze", part: barrel.id, bore: BORE, lead: 8 }]);
    const { report, circuit: built } = await run(design, circuit, project);
    const end = find(report, "link.m.end")!;
    expect(end).toMatchObject({ level: "warn", blame: "code", text: { key: "project.squeeze.end" } });
    const [speed, travel, after, out] = [figureOf(end, "n.speed")!, figureOf(end, "n.travel")!, secondsOf(end, "n.atEnd")!, figureOf(end, "n.pushesOut")!];
    // The way of the piston is what the barrel holds over the face of the piston, and the time is that way at its pace.
    expect(travel).toBeCloseTo((out * 1000) / FACE, 9);
    expect(out).toBeGreaterThan(9.8);
    expect(out).toBeLessThan(9.95);
    // The pace is the one of the pump's own answer: mL a second over the face of the piston. At that pace all the way it would take travel / pace;
    // it starts slowly, so it gets there later than that, and not by more than the second and a half its program takes to get to full speed.
    expect(speed).toBeCloseTo((figureOf(find(report, "link.m.slow") ?? find(report, "link.m.fast"), "n.flow")! * 1000) / FACE, 6);
    expect(after).toBeGreaterThanOrEqual(travel / speed);
    expect(after).toBeLessThan(travel / speed + 1.5);
    expect(after).toBeLessThan(6);
    const blocked = find(report, "link.m.blocked")!;
    expect(blocked.text.vars!.when).toEqual({ key: "project.squeeze.when.end" });
    expect(blocked).toMatchObject({ level: "fail", blame: "code", text: { key: "project.squeeze.blocked.bursts" } });
    expect(report.verdict).toBe("fail");
    expect(english(report, design, built)).toMatch(/has the piston at the end of Barrel after about \d(\.\d+)? s: it is empty then, 9\.87 mL out\./);

    // The fix that is offered, applied: the program stops stepping a little before that time. The piston is not at the end, nothing stalls,
    // and what is left is the warning about a way out that may be blocked one day.
    const stop = Math.floor(after * 0.9 * 1000);
    const mended = setCode(circuit, codeOf(circuit).replace("void loop() {", `void loop() {\n  if (millis() > ${stop}) return;`));
    const again = await run(design, mended, project);
    expect(find(again.report, "link.m.end")).toBeUndefined();
    const later = find(again.report, "link.m.blocked")!;
    expect(later.text.vars!.when).toEqual({ key: "project.squeeze.when.blocked" });
    expect(later).toMatchObject({ level: "warn", blame: "body" });
    expect(again.report.verdict).toBe("pass");
    // Its pace is still the one it had while it ran, not that mixed with standing still afterwards: at least half of the full pace, and not more than it.
    const flowOf = (one: ProjectReport) => figureOf(find(one, "link.m.slow") ?? find(one, "link.m.fast"), "n.flow")!;
    expect(flowOf(again.report)).toBeGreaterThan(0.5 * flowOf(report));
    expect(flowOf(again.report)).toBeLessThan(1.05 * flowOf(report));
  }, 3 * SLOW);
});

describe("E9-7: a hose between the container and the way out", () => {
  it("less comes out through a hose, by the sums of the flow test of Machines; without one the limit is said", async () => {
    // The soap bottle at 0.1 bar with water: 12.5 mL a second through the opening alone. Through half a metre of 3 mm hose with two bends
    // the flow test of Machines gives 7.99 mL a second, through a metre of 2 mm hose 3.15.
    const made = examples.soap(say);
    const link = made.project.links[0];
    const rate = async (hose: Partial<Link>) => { const out = await run(made.design, made.circuit, { ...made.project, links: [{ ...link, ...hose }] }); return { link: find(out.report, "link.m")!, words: english(out.report, made.design, out.circuit) }; };
    const bare = await rate({});
    const [wide, thin] = [await rate({ hose: 500, hoseWide: 3, bends: 2 }), await rate({ hose: 1000, hoseWide: 2, bends: 0 })];
    expect(keysOf(bare.link)).toContain("project.valve.note.noHose");
    expect(keysOf(wide.link)).toContain("project.valve.note.hose");
    expect(keysOf(wide.link)).not.toContain("project.valve.note.noHose");
    const through = figureOf(bare.link, "n.rate")!;
    expect(figureOf(wide.link, "n.bare")).toBe(through);
    // The same sums as the flow test of Machines, called here with the same sizes: a tank kept at 0.1 bar, the hose, and the nozzle of the bottle.
    // The bottle's nozzle has a hole of 2 mm, 4 mm long.
    const flow = (long: number, hole: number, bends: number): Flow => ({
      source: "tank", fluid: "", mix: null, liquid: 0, gas: 1, bar: 0.1, steady: true, inner: 0, wall: 0, of: "pla", most: 0, lpm: 0, bore: 0, push: 0, stroke: 0, height: 0,
      hole, long, bends, hoseWall: 0, hose: "pvc", valve: 0, end: "nozzle", nozzle: 2, straight: 4, ram: 0, load: 0, way: 0, reach: 0, seconds: 0,
    });
    const water = fluidById(made.design, "plain:water")!;
    for (const [got, sizes, about] of [[wide, [500, 3, 2], 7.99], [thin, [1000, 2, 0], 3.15]] as const) {
      const machines = flowAt(flow(sizes[0], sizes[1], sizes[2]), water, 0) * 1e6;
      expect(figureOf(got.link, "n.rate")!).toBeCloseTo(machines, 6);
      expect(Math.abs(machines - about) / about).toBeLessThan(0.1);
      expect(figureOf(got.link, "n.dose")).toBeCloseTo(figureOf(got.link, "n.rate")! * figureOf(got.link, "n.open")!, 6);
    }
    expect(figureOf(thin.link, "n.rate")!).toBeLessThan(figureOf(wide.link, "n.rate")!);
    expect(figureOf(wide.link, "n.rate")!).toBeLessThan(through);
    expect(wide.words).toMatch(/Counted with a hose of 500 mm, 3 mm wide inside, with 2 bends, by the sums of the flow test of Machines\./);
  }, 3 * SLOW);

  it("a pump with a hose: the same stream takes more pressure in the barrel, and the opening sees what the hose leaves", async () => {
    // The NEMA 17 on a screw of 8 mm a turn pushes about 3.3 mL a second through the 0.8 mm opening at about 0.3 bar: under the 0.5 bar asked for.
    // Through a metre of 1.5 mm hose that stream takes more than 0.5 bar in the barrel, and the opening still sees what it saw without the hose.
    const { design, barrel } = syringe();
    const circuit = wired("stepperonline-17hs19-2004s1", "Pump");
    const link: Link = { mover: moverId(circuit), does: "squeeze", part: barrel.id, bore: BORE, lead: 8 };
    const bare = (await run(design, circuit, joined(design, circuit, [link]))).report;
    const hosed = (await run(design, circuit, joined(design, circuit, [{ ...link, hose: 1000, hoseWide: 1.5, bends: 0 }]))).report;
    const [slow, fast] = [find(bare, "link.m.slow")!, find(hosed, "link.m.fast")!];
    expect(slow).toMatchObject({ level: "warn" });
    expect(fast).toMatchObject({ level: "warn", text: { key: "project.squeeze.fast" } });
    expect(keysOf(find(hosed, "link.m"))).toContain("project.squeeze.note.hose");
    const { low, bar: high } = fast.text.vars as { low: number; bar: number };
    expect(low).toBeGreaterThan(0.5);
    expect(low).toBeGreaterThan(figureOf(slow, "n.bar")!);
    // By the flow test of Machines, called here with the same sizes: at the pressure it settles at, about what the pump pushes gets through.
    const through = (bar: number) => flowAt({
      source: "tank", fluid: "", mix: null, liquid: 0, gas: 1, bar, steady: true, inner: 0, wall: 0, of: "pla", most: 0, lpm: 0, bore: 0, push: 0, stroke: 0, height: 0,
      hole: 1.5, long: 1000, bends: 0, hoseWall: 0, hose: "pvc", valve: 0, end: "nozzle", nozzle: 0.8, straight: 4, ram: 0, load: 0, way: 0, reach: 0, seconds: 0,
    }, fluidById(design, "plain:water")!, 0) * 1e6;
    const flow = figureOf(fast, "n.flow")!;
    expect(through(low)).toBeLessThanOrEqual(flow * 1.02);
    expect(through(high)).toBeGreaterThan(flow * 0.9);
    // The same stream through the same opening: the pressure there is the one it took without a hose, to within the little the mover slows.
    const [at, was] = [find(hosed, "link.m.spray")!, find(bare, "link.m.spray")!];
    expect(at.text.key).toBe("project.squeeze.jet.hose");
    expect(was.text.key).toBe("project.squeeze.jet");
    expect(Math.abs((at.text.vars!.bar as number) - (was.text.vars!.bar as number)) / (was.text.vars!.bar as number)).toBeLessThan(0.1);
  }, 3 * SLOW);

  it("the page lists what is not counted on the way out, and the form keeps a hose only with its sizes", () => {
    expect(LIMIT_KEYS).toContain("project.limit.hose");
    for (const words of [en, es]) expect(words["project.limit.hose"].length).toBeGreaterThan(40);
    expect(NEEDS.valve).toEqual(expect.arrayContaining(["keeps", "air", "hose", "hoseWide", "bends"]));
    expect(NEEDS.squeeze).toEqual(expect.arrayContaining(["hose", "hoseWide", "bends"]));
    const kept = (link: Record<string, unknown>) => cleanProject({ ...newProject("Thing"), links: [{ mover: "m", does: "valve", part: "p1", ...link }] })!.links[0];
    expect(kept({ keeps: "air", air: 30, hose: 500, hoseWide: 3, bends: 2 })).toMatchObject({ keeps: "air", air: 30, hose: 500, hoseWide: 3, bends: 2 });
    // Air only where air is said to keep the pressure; bends only with a hose; anything else is dropped.
    expect(kept({ keeps: "steady", air: 30, bends: 2 })).toEqual({ mover: "m", does: "valve", part: "p1", keeps: "steady" });
    expect(kept({ keeps: "magic", air: 500 })).toEqual({ mover: "m", does: "valve", part: "p1" });
    expect(cleanProject({ ...newProject("Thing"), links: [{ mover: "m", does: "push", part: "p1", keeps: "steady", hose: 5 }] })!.links[0]).toEqual({ mover: "m", does: "push", part: "p1" });
  });
});

describe("E9-9: a servo that is sent back before it gets there", () => {
  it("says how far it swung from shut, and that it turned round without coming to rest", async () => {
    // A servo on the way out, written to 90 and back to 0 after 60 ms. At 0.21 s for 60 degrees it gets only part of the way.
    // The answer counted the opening as one to the angle written.
    const made = examples.soap(say);
    const circuit = setCode(wired("hitec-hs-422", "Thing"), "#include <Servo.h>\nServo s;\nvoid setup() { s.attach(9); s.write(0); delay(1000); }\nvoid loop() { s.write(90); delay(60); s.write(0); delay(2500); }\n");
    const project = joined(made.design, circuit, [{ mover: moverId(circuit), does: "valve", part: made.design.parts[0].id, keeps: "steady", shut: 0 }]);
    const { report, circuit: built } = await run(made.design, circuit, project);
    const link = find(report, "link.m")!;
    const far = figureOf(link, "n.swings")!;
    // This servo's shaft goes through 120 degrees for the 180 a program writes: 90 is 60 at the shaft. In 60 ms it cannot get there.
    expect(far).toBeGreaterThan(10);
    expect(far).toBeLessThan(40);
    expect(keysOf(link)).toContain("project.valve.note.turned");
    expect(english(report, made.design, built)).toMatch(/It is sent back before it comes to rest: it swings \d+° from where it is shut and turns round at once\./);

    // Left there for a second, it comes to rest where it was sent: the swing is the whole 60 degrees, and nothing is said about turning round.
    const rests = setCode(circuit, codeOf(circuit).replace("delay(60)", "delay(1000)"));
    const again = find((await run(made.design, rests, project)).report, "link.m")!;
    expect(Math.abs(figureOf(again, "n.swings")! - 60)).toBeLessThanOrEqual(1);
    expect(keysOf(again)).not.toContain("project.valve.note.turned");
  }, 2 * SLOW);
});

describe("E9-10: who is blamed", () => {
  /** A power resistor across a battery, shut into a box the size of a matchbox. */
  const heater = () => {
    const base = wire("Heater", { p: ["lithium", { cells: "2", ah: 2, most: 4 }], r: ["resistor", { ohms: 10 }] }, ["p.plus r.1", "r.2 p.minus"], []);
    const circuit = { ...base, parts: base.parts.map((part) => (part.kind === "resistor" ? { ...part, options: { ...part.options, watts: "5" } } : part)) };
    const design = newDesign("Box");
    const box = newPart("Box", newStep("box", "mm", sized({ length: 40, width: 30, height: 20, wall: 2, floor: 2 })));
    design.parts = [box, newPart("Lid", newStep("lid", "mm", sized({ length: 40, width: 30, thick: 2, lip: 4, inset: 2.2 })), { seat: { on: box.id, end: "top" } })];
    return { design, circuit, project: { ...newProject("Heat"), body: design.id, circuit: circuit.id, sits: box.id, links: [] } as Project };
  };

  it("warmth names the part that makes most of the heat; the body is blamed only while the parts are within their own limits", async () => {
    const made = heater();
    const report = await testProject(made.project, made.design, made.circuit, tools);
    const warmth = find(report, "warmth")!;
    expect(warmth).toMatchObject({ level: "fail", blame: "body", text: { key: "project.warm.fail" } });
    expect(warmth.numbers!.find((figure) => figure.label.key === "project.n.hottest")!.value.vars).toMatchObject({ part: { part: "r" } });
    expect(warmth.notes!.find((note) => note.key === "project.warm.note.hottest")!.vars).toMatchObject({ part: { part: "r" } });
    // Nearly all of it comes from the resistor.
    const from = (warmth.notes!.find((note) => note.key === "project.warm.note.hottest")!.vars!.watts as { n: number }).n;
    expect(from).toBeGreaterThan(0.9 * figureOf(warmth, "n.inside")!);
    expect(wordsOf(report, "mm", made.circuit).en.join("\n")).toMatch(/Most of the heat comes from Resistor/);

    // The burn test of Circuits says a part is past its own limit: air holes do not mend that, and the circuit is what has to change.
    const burnt: CircuitReport = { ...passing, verdict: "fail", headline: { key: "circuit.burn.fail", vars: { part: { part: "r" } } } };
    const hot = await testProject(made.project, made.design, made.circuit, { ...tools, circuitTest: async (_, id) => (id === "burn" ? burnt : passing) });
    expect(find(hot, "warmth")).toMatchObject({ level: "fail", blame: "circuit", text: { key: "project.warm.part", vars: { from: { part: "r" } } } });
    expect(keysOf(find(hot, "warmth"))).toContain("project.warm.note.burns");
    wordsOf(hot, "mm", made.circuit);
  }, SLOW);

  it("a stepper that presses slowly: its pace is set by the program, and both warnings about it blame the program", async () => {
    // The syringe pump of the examples steps as fast as its program tells it. "It presses slowly" was blamed on the circuit.
    const made = examples.pump(say);
    const { report } = await run(made.design, made.circuit, made.project);
    expect(find(report, "link.m.slow")).toMatchObject({ level: "warn", blame: "code" });
    for (const item of findingsOf(report).filter((one) => one.id === "link.m.spray" && one.level === "warn")) expect(item.blame).toBe("code");
  }, SLOW);
});

describe("E9-11 and E9-12: seconds, and one word for one thing", () => {
  it("a time under a minute is written in seconds", async () => {
    // "Empty after" read 0.05 min for three seconds.
    const { design, barrel } = syringe();
    const circuit = wired("stepperonline-17hs19-2004s1", "Pump");
    const { report, circuit: built } = await run(design, circuit, joined(design, circuit, [{ mover: moverId(circuit), does: "squeeze", part: barrel.id, bore: BORE, lead: 8 }]));
    const slow = find(report, "link.m.slow") ?? find(report, "link.m.fast");
    const empties = slow!.numbers!.find((figure) => figure.label.key === "project.n.empties")!.value.vars!.n as { n: number; u: string };
    expect(empties.u).toBe("s");
    expect(empties.n).toBeGreaterThan(1);
    expect(empties.n).toBeLessThan(60);
    expect(english(report, design, built)).not.toMatch(/\d min\b/);
  }, SLOW);

  it("Spanish keeps to one word for the container, the battery and what moves", () => {
    const words = Object.entries(es).filter(([key]) => key.startsWith("project."));
    // "Depósito" stays only where a tank is named as a shape to make; "motor" only for the syringe pump's own motor, the kinds a circuit may have,
    // the Motors library by its name, and the engines of the app.
    const allowed: Record<string, string[]> = { "depósito": ["project.link.noVessels"], motor: ["project.example.pump.copy", "project.movers.none"], motores: ["project.link.unknownForce", "project.run.start"], pila: [], pilas: [] };
    for (const [word, keys] of Object.entries(allowed)) {
      const found = words.filter(([, text]) => new RegExp(`(^|[^\\p{L}])${word}([^\\p{L}]|$)`, "iu").test(text)).map(([key]) => key);
      expect(found.sort(), word).toEqual([...keys].sort());
    }
    // The sentence about what was not worked out says what the power is of.
    expect(es["project.code.waits.together"]).toMatch(/gasta el circuito/);
    for (const [key, text] of words) expect(text.length, key).toBeLessThanOrEqual(220);
  });
});
