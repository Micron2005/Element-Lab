import { beforeAll, describe, expect, it } from "vitest";
import { newDesign, newPart, newStep } from "../build/doc";
import type { Design, Part } from "../build/types";
import { wire } from "../circuit/doc";
import { arrange } from "../circuit/layout";
import { OWN } from "../circuit/own";
import { starter } from "../circuit/starters";
import type { Circuit, CircuitPart, TestReport as CircuitReport } from "../circuit/types";
import { en, es, tr } from "../i18n";
import { cleanProject, newProject } from "./clean";
import { examples, wired } from "./examples";
import { followCircuit } from "./follow";
import { lengthIn } from "./format";
import { hollowsOf } from "./hollows";
import { moversOf } from "./movers";
import { goesInTogether } from "./pack";
import { leverOf, SCREW_KEEPS, testProject, VALVE_AWAY_DEG, VALVE_EVEN } from "./run";
import { figureOf, find, findingsOf, passing, quick, ready, realTools, wordsOf } from "./testing";
import { verdictOf, type Finding, type Link, type Project, type ProjectReport, type Tools } from "./types";
import { lithiumCellGrams, typicalOf } from "./weights";

/**
 * The cases of the review of the whole-project test by hand sums (round 8, E1 to E14 in docs/BUGS.md), each with the numbers of its hand sum.
 * Every one of them read wrongly before: a pass that was not one, a failure blamed on the wrong piece, or a number that was not the one used.
 * The body tests and the circuit with its real program run for real. The three tests of Circuits on its own are answered at once, except where a test says otherwise.
 */
const say = (key: string) => tr("en", key as keyof typeof en);
const SLOW = 110_000;
const G = 9.81;
let tools: Tools;
beforeAll(async () => { tools = quick(await realTools()); });

const sized = (sizes: Record<string, number>): Record<string, string> => Object.fromEntries(Object.entries(sizes).map(([key, value]) => [key, String(value)]));
const joint = (a: Part, b: Part): Design["joins"][number] => ({ id: `${b.id}-${a.id}`, a: a.id, b: b.id, kind: "screwed", glue: "epoxy" });
/** A housing with a lid, and a round bar of 10 mm that sticks out of it: the part a mover works on. */
function boxBody(load: Partial<Design["tests"]["load"]> = {}) {
  const design = newDesign("Thing");
  const box = newPart("Housing", newStep("box", "mm", sized({ length: 110, width: 75, height: 40, wall: 3, floor: 3 })));
  const lid = newPart("Lid", newStep("lid", "mm", sized({ length: 110, width: 75, thick: 3, lip: 4, inset: 3.2 })), { seat: { on: box.id, end: "top" } });
  const rod = newPart("Rod", newStep("bar", "mm", sized({ length: 70, width: 10, height: 10 }), { shape: "round" }), { at: ["100", "0", "15"] });
  design.parts = [box, lid, rod];
  design.joins = [joint(box, lid)];
  design.tests.load = { ...design.tests.load, part: rod.id, kg: 0.3, where: "tip", held: "one", staysOn: false, ...load };
  return { design, box, rod };
}
const setPart = (circuit: Circuit, id: string, change: (part: CircuitPart) => void): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => { if (part.id !== id) return part; const next = { ...part, values: { ...part.values }, options: { ...part.options } }; change(next); return next; }) });
const setCode = (circuit: Circuit, code: string): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => (part.kind === "uno" ? { ...part, code } : part)) });
const moverId = (circuit: Circuit) => circuit.parts.find((part) => part.kind.startsWith(OWN))!.id;
/** The bench supply out, a battery in: the board and the mover both run from it. */
function onBattery(base: Circuit, battery: [string, Record<string, string | number>?]): Circuit {
  const swap = (ref: string) => (ref === "b.plus" ? "p.plus" : ref === "b.minus" ? "p.minus" : ref);
  const more = wire(base.name, { p: battery }, ["p.plus u.vin"], base.own);
  return arrange({
    ...base,
    parts: [...base.parts.filter((part) => part.id !== "b").map((part) => (part.kind === "uno" ? { ...part, options: { ...part.options, usb: "no" } } : part)), ...more.parts],
    wires: [...base.wires.map((item) => ({ ...item, a: swap(item.a), b: swap(item.b) })).filter((item) => item.a !== item.b), ...more.wires.map((item) => ({ ...item, id: `x${item.id}` }))],
  });
}
const joined = (design: Design, circuit: Circuit, links: Link[], sits: string | null = null): Project => ({ ...newProject("Thing"), body: design.id, circuit: circuit.id, sits, links });

/** What every answer has to keep to, whatever the case: the rules a real test goes by. */
function honest(report: ProjectReport) {
  for (const item of findingsOf(report)) {
    const [needs, gives] = [figureOf(item, "n.needs"), figureOf(item, "n.gives")];
    // A mover is only said to do its job when it gives at least what the job takes, by the two numbers the sentence itself shows.
    if (/^link\.[^.]+$/.test(item.id) && item.level === "ok" && needs !== undefined && gives !== undefined) expect(gives, item.id).toBeGreaterThanOrEqual(needs);
    // No more comes out of a container at one opening than it holds.
    const [dose, contains] = [figureOf(item, "n.dose"), figureOf(item, "n.contains")];
    if (dose !== undefined && contains !== undefined) expect(dose, item.id).toBeLessThanOrEqual(contains);
    // What the app could not tell is the app's limit, or a fault, or something the user left open: never a piece that is said to be broken.
    if (item.level === "unknown") expect(["limit", "fault", "joined", "code", "body", "circuit"], item.id).toContain(item.blame);
    if (item.level === "ok") expect(item.blame, item.id).toBeUndefined();
  }
  expect(report.verdict).toBe(verdictOf(findingsOf(report)));
}
async function run(design: Design, circuit: Circuit, project: Project, with_: Tools = tools): Promise<{ report: ProjectReport; circuit: Circuit }> {
  const built = await ready(circuit);
  const report = await testProject(project, design, built, with_);
  honest(report);
  // Every text has words in both languages, with nothing left unfilled.
  expect(wordsOf(report, design.unit, built).es.length).toBeGreaterThan(0);
  return { report, circuit: built };
}
const english = (report: ProjectReport, design: Design, circuit: Circuit) => wordsOf(report, design.unit, circuit).en.join("\n").replace(/\u00a0/g, " ");
const keysOf = (item: Finding | undefined) => (item?.notes ?? []).map((note) => note.key);

describe("E1: a load that pulls the mover backwards", () => {
  /** A geared motor winds a weight up on a drum of 10 mm. The weight hangs on it: let go, it turns the motor backwards. */
  const winch = (kg: number) => {
    const { design, rod } = boxBody({ kg });
    let circuit = wired("pololu-3042-n20-150", "Winch");
    const mover = moverId(circuit);
    circuit = setPart(circuit, mover, (part) => { part.options.pull = "weighs"; });
    return { design, circuit, project: joined(design, circuit, [{ mover, does: "push", part: rod.id, arm: 10 }]) };
  };

  it("is a failure: turning the wrong way under a weight too heavy for it is not doing the job", async () => {
    // 5.3 kg on 10 mm is 5.3 x 9.81 x 0.010 = 0.520 N·m. At this supply the motor gives about 0.13 N·m. The weight runs the drum backwards,
    // and that turning used to count as "it moved": the answer was "ok: takes 520 mN·m, can give 127 mN·m".
    const made = winch(5.3);
    const { report } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "circuit", open: "circuits", text: { key: "project.push.weak" } });
    expect(figureOf(link, "n.needs")).toBeCloseTo(5.3 * G * 0.01, 9);
    expect(figureOf(link, "n.gives")!).toBeGreaterThan(0.1);
    expect(figureOf(link, "n.gives")!).toBeLessThan(0.25);
    expect(report.verdict).toBe("fail");
  }, SLOW);

  it("is a failure for the reviewer's 1 kg on a 30 mm lever too: 294 mN·m against 127", async () => {
    const { design, rod } = boxBody({ kg: 1 });
    let circuit = wired("pololu-3042-n20-150", "Winch");
    circuit = setPart(circuit, moverId(circuit), (part) => { part.options.pull = "weighs"; });
    const { report } = await run(design, circuit, joined(design, circuit, [{ mover: moverId(circuit), does: "push", part: rod.id, arm: 30 }]));
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "circuit" });
    expect(figureOf(link, "n.needs")).toBeCloseTo(1 * G * 0.03, 9);
    expect(figureOf(link, "n.gives")!).toBeLessThan(figureOf(link, "n.needs")!);
  }, SLOW);

  it("still passes a weight it can lift: 0.5 kg on 10 mm takes 49 mN·m", async () => {
    const made = winch(0.5);
    const { report } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.push.ok" } });
    expect(figureOf(link, "n.needs")).toBeCloseTo(0.5 * G * 0.01, 9);
    expect(figureOf(link, "n.gives")!).toBeGreaterThan(figureOf(link, "n.needs")!);
  }, SLOW);
});

describe("E2 and E10: a mover with a signal wire that is never told where to go", () => {
  it("is the program's doing, and it is not said to lose its place", async () => {
    // A servo with power and an empty program. It used to read "held still it gives 384 mN·m, but while it runs it loses its place", blaming the circuit.
    const { design, rod } = boxBody({ way: "twist", turn: 0.1 });
    const circuit = setCode(wired("hitec-hs-422", "Thing"), "void setup() {}\nvoid loop() {}\n");
    const { report, circuit: built } = await run(design, circuit, joined(design, circuit, [{ mover: moverId(circuit), does: "twist", part: rod.id }]));
    expect(find(report, "link.m")).toMatchObject({ level: "fail", blame: "code", open: "circuits", text: { key: "project.link.never.signal" } });
    expect(english(report, design, built)).not.toContain("loses its place");
  }, SLOW);

  it("is told from one that is told and is too weak: that one is the circuit's", async () => {
    // A micro servo against 0.3 N·m: it is sent to an angle and strains, and gives less than half of that.
    const { design, rod } = boxBody({ way: "twist", turn: 0.3 });
    const circuit = wired("feetech-fs90", "Thing");
    const { report } = await run(design, circuit, joined(design, circuit, [{ mover: moverId(circuit), does: "twist", part: rod.id }]));
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "circuit", text: { key: "project.twist.weak" } });
    expect(figureOf(link, "n.gives")!).toBeLessThan(0.3);
  }, SLOW);

  it("as a valve, held at one angle: the program never moves it, and it is not called too weak", async () => {
    // Attached and sent to 0 degrees once. It used to read "still holds the way out open, 5.8 s, 72.4 mL" though it never opens anything.
    const made = examples.soap(say);
    const circuit = setCode(wired("hitec-hs-422", "Thing"), "#include <Servo.h>\nServo s;\nvoid setup() { s.attach(9); s.write(0); }\nvoid loop() {}\n");
    const { report } = await run(made.design, circuit, joined(made.design, circuit, [{ mover: moverId(circuit), does: "valve", part: made.design.parts[0].id, keeps: "steady" }]));
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "fail", blame: "code", open: "circuits", text: { key: "project.valve.still" } });
    expect(figureOf(link, "n.dose")).toBeUndefined();
    expect(report.verdict).toBe("fail");
  }, SLOW);
});

describe("E3: the part a mover works on is tested at the force it takes", () => {
  /** A pin of 2 mm by 2 mm, 60 mm long, beside the 10 mm rod that Build's own strength test is set to. */
  const withPin = (load: Partial<Design["tests"]["load"]>) => {
    const made = boxBody(load);
    const pin = newPart("Thin pin", newStep("bar", "mm", sized({ length: 60, width: 2, height: 2 })), { at: ["0", "100", "15"] });
    made.design.parts.push(pin);
    return { ...made, pin };
  };

  it("pushing: a pin that gives way under a few grams does not pass under 4.9 N", async () => {
    // Build's test says the rod holds 0.5 kg. The mover pushes the pin, which was never tried: by Build's own sums it is good for 0.008 kg.
    // 0.5 kg is 4.905 N. The answer used to be "pass": the actuator is strong enough, and nobody asked the pin.
    const { design, pin } = withPin({ kg: 0.5 });
    const circuit = wired("actuonix-pq12-63-12", "Thing");
    const { report } = await run(design, circuit, joined(design, circuit, [{ mover: moverId(circuit), does: "push", part: pin.id }]));
    expect(find(report, "body.load")).toMatchObject({ level: "ok" });
    expect(find(report, "link.m")).toMatchObject({ level: "ok" });
    const takes = find(report, "link.m.takes")!;
    expect(takes).toMatchObject({ level: "fail", blame: "body", open: "build", text: { key: "project.push.breaks", vars: { part: "Thin pin", force: { n: 0.5 * G, u: "N" } } } });
    expect(keysOf(takes)).toContain("project.takes.note.other");
    expect(report.verdict).toBe("fail");
  }, SLOW);

  it("twisting: a pin whose layers part at 0.02 N·m does not pass under 0.2 N·m", async () => {
    const { design, pin } = withPin({ way: "twist", turn: 0.2 });
    const circuit = wired("hitec-hs-422", "Thing");
    const { report } = await run(design, circuit, joined(design, circuit, [{ mover: moverId(circuit), does: "twist", part: pin.id }]));
    expect(find(report, "link.m")).toMatchObject({ level: "ok", text: { key: "project.twist.ok" } });
    expect(find(report, "link.m.takes")).toMatchObject({ level: "fail", blame: "body", open: "build", text: { key: "project.twist.breaks", vars: { part: "Thin pin", force: { n: 0.2, u: "N·m" } } } });
    expect(report.verdict).toBe("fail");
  }, SLOW);

  it("is not tried twice where Build's own test already is that test", async () => {
    const { design, rod } = withPin({ way: "twist", turn: 0.2 });
    const circuit = wired("hitec-hs-422", "Thing");
    const { report } = await run(design, circuit, joined(design, circuit, [{ mover: moverId(circuit), does: "twist", part: rod.id }]));
    expect(find(report, "body.load")).toMatchObject({ level: "ok" });
    expect(find(report, "link.m.takes")).toBeUndefined();
    expect(find(report, "link.m")).toMatchObject({ level: "ok" });
  }, SLOW);
});

describe("E4: what comes out when a mover opens the way out", () => {
  it("is that of the opening as it is drawn, whatever Build's spray test is set to look for", async () => {
    // The soap bottle: 2 mm way out, 0.1 bar, 12.5 mL a second, open 0.38 s: 4.7 mL, 50 from the 239 mL.
    // With the spray test set to "find the best opening" this read 539 mL from the 239 mL bottle, "0 from one filling", marked ok.
    const made = examples.soap(say);
    made.design.tests.spray = { ...made.design.tests.spray, mode: "best" };
    const { report } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.valve.dose" } });
    expect(figureOf(link, "n.dose")!).toBeGreaterThan(4);
    expect(figureOf(link, "n.dose")!).toBeLessThan(5.5);
    expect(figureOf(link, "n.fills")!).toBeGreaterThanOrEqual(43);
    expect(figureOf(link, "n.fills")!).toBeLessThanOrEqual(59);
    expect(figureOf(link, "n.contains")!).toBeGreaterThan(230);
    expect(figureOf(link, "n.contains")!).toBeLessThan(250);
    // Build's own spray test stays what it is set to, and says that no sum here is made with it.
    expect(keysOf(find(report, "body.spray"))).toContain("project.spray.note.asSet");
    expect(link.notes!.some((note) => note.key === "project.valve.note.asDrawn")).toBe(true);
    expect(report.verdict).toBe("pass");
  }, SLOW);

  it("is never more than the container holds: a long opening empties it, and that is not marked ok", async () => {
    // A bottle 25 mm long instead of 130 holds about 33 mL. Opened for 4 s at each round: 12.5 mL a second for 4 s is 50 mL, more than is in it.
    const made = examples.soap(say);
    const bottle = made.design.parts[0];
    made.design.parts[0] = { ...bottle, steps: bottle.steps.map((step, k) => (k ? step : { ...step, sizes: { ...step.sizes, length: "25" } })) };
    const circuit = setCode(made.circuit, "void setup() { pinMode(9, OUTPUT); }\nvoid loop() { digitalWrite(9, HIGH); delay(4000); digitalWrite(9, LOW); delay(1500); }\n");
    const { report } = await run(made.design, circuit, { ...made.project, sits: null });
    const link = find(report, "link.m")!;
    const [rate, contains] = [figureOf(link, "n.rate")!, figureOf(link, "n.contains")!];
    expect(contains).toBeGreaterThan(25);
    expect(contains).toBeLessThan(40);
    expect(figureOf(link, "n.open")!).toBeGreaterThan(3.8);
    expect(rate * figureOf(link, "n.open")!).toBeGreaterThan(contains);
    expect(link).toMatchObject({ level: "warn", blame: "code", text: { key: "project.valve.empties" } });
    expect(figureOf(link, "n.dose")).toBe(contains);
    expect(figureOf(link, "n.fills")).toBeUndefined();
    expect(figureOf(link, "n.empties")).toBeCloseTo(contains / rate, 9);
  }, SLOW);
});

describe("E5: a mover with a signal wire that opens the way out", () => {
  it("is open while it stands away from where it rests, wherever that is", async () => {
    // It rests at 0 degrees and goes to 90 for half a second every three: open 0.5 s and the time to swing back, 0.5 to 0.7 s.
    // At 12.5 mL a second that is 6 to 9 mL. It used to count the 2.5 s at rest as open: 2.65 s and 33 mL, "still open at the end".
    const made = examples.soap(say);
    const circuit = setCode(wired("hitec-hs-422", "Thing"), "#include <Servo.h>\nServo s;\nvoid setup() { s.attach(9); s.write(0); }\nvoid loop() { s.write(90); delay(500); s.write(0); delay(2500); }\n");
    const { report } = await run(made.design, circuit, joined(made.design, circuit, [{ mover: moverId(circuit), does: "valve", part: made.design.parts[0].id, keeps: "steady" }]));
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.valve.dose" } });
    expect(figureOf(link, "n.rest")).toBe(0);
    expect(figureOf(link, "n.open")!).toBeGreaterThanOrEqual(0.5);
    expect(figureOf(link, "n.open")!).toBeLessThan(0.75);
    expect(figureOf(link, "n.dose")!).toBeGreaterThan(6);
    expect(figureOf(link, "n.dose")!).toBeLessThan(9.5);
    // How "open" was told is said, for the reader to check against the thing as built.
    expect(link.notes!.find((note) => note.key === "project.valve.note.rest")!.vars).toEqual({ angle: 0, away: VALVE_AWAY_DEG });
  }, SLOW);

  // E15: one that swings evenly between two angles has no rest. Which end shuts the way out is in how it is built on, and the circuit does not say.
  const sweep = (code: string, shut?: number) => {
    const made = examples.soap(say);
    const circuit = setCode(wired("hitec-hs-422", "Thing"), `#include <Servo.h>\nServo s;\nvoid setup() { s.attach(9); }\nvoid loop() { ${code} }\n`);
    return { design: made.design, circuit, project: joined(made.design, circuit, [{ mover: moverId(circuit), does: "valve", part: made.design.parts[0].id, keeps: "steady", ...(shut === undefined ? {} : { shut }) }]) };
  };
  const EVEN = "s.write(20); delay(1000); s.write(160); delay(1000);";
  /** The angles are those of the shaft. This servo's shaft goes through 120 degrees for the 180 a program writes: 20 is 13.3 degrees, 160 is 106.7. To the degree. */
  const [LOW, HIGH] = [(20 * 120) / 180, (160 * 120) / 180];
  const isAt = (angle: number, end: number) => expect(Math.abs(angle - end)).toBeLessThanOrEqual(1);

  it("that stays as long at one end as at the other: which end is shut cannot be told, and no dose is made up", async () => {
    // A second at one end, a second at the other, again and again. It used to take the first of the two as shut, and gave a dose as if that were known.
    const made = sweep(EVEN);
    const { report, circuit } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "unknown", blame: "joined", open: "project", text: { key: "project.valve.even" } });
    const { a, b, seconds, other } = link.text.vars as { a: number; b: number; seconds: number; other: number };
    const [low, high] = [a, b].sort((x, y) => x - y);
    isAt(low, LOW);
    isAt(high, HIGH);
    // Each stay is the second of the program less the time the swing takes (140 degrees, well under half a second).
    for (const stay of [seconds, other]) { expect(stay).toBeGreaterThan(0.5); expect(stay).toBeLessThanOrEqual(1.01); }
    expect(Math.min(seconds, other)).toBeGreaterThanOrEqual(VALVE_EVEN * Math.max(seconds, other));
    expect(figureOf(link, "n.dose")).toBeUndefined();
    expect(figureOf(link, "n.open")).toBeUndefined();
    expect(report.verdict).toBe("unknown");
    // What to do is said with the two numbers to choose from.
    expect(english(report, made.design, circuit)).toMatch(/stays as long at (13|10[67])° \([\d.]+ s\) as at (13|10[67])° \([\d.]+ s\), so it cannot be told which of the two shuts the way out\. Put (13 or 10[67]|10[67] or 13) in the box "Shut at", where they are joined\./);
    expect(link.numbers!.map((item) => item.label.key)).toEqual(["project.n.stays", "project.n.staysToo"]);
  }, SLOW);

  it("also when the time followed ends in the middle of a stay: the longest stay at each end counts, and not the sum", async () => {
    // Two seconds at 0, two at 90. In the 6 s followed that is about 4 s at 0 and 2 s at 90: by the sum, 0 would look like the rest.
    const made = sweep("s.write(0); delay(2000); s.write(90); delay(2000);");
    const { report } = await run(made.design, made.circuit, made.project);
    expect(find(report, "link.m")).toMatchObject({ level: "unknown", blame: "joined", text: { key: "project.valve.even" } });
  }, SLOW);

  it("where it waits before the program first sends it anywhere is not an end of its swing", async () => {
    // It waits 2 s in the middle, and then opens for half a second every three: 2.3 s at rest each time, and one wait of 2 s that never comes again.
    // Counted as a stay like the others, that wait would be "as long" as the rest, and the answer would be "cannot tell".
    const made = examples.soap(say);
    const circuit = setCode(wired("hitec-hs-422", "Thing"), "#include <Servo.h>\nServo s;\nvoid setup() { s.attach(9); s.write(90); delay(2000); }\nvoid loop() { s.write(0); delay(2500); s.write(180); delay(500); }\n");
    const { report } = await run(made.design, circuit, joined(made.design, circuit, [{ mover: moverId(circuit), does: "valve", part: made.design.parts[0].id, keeps: "steady" }]));
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.valve.dose" } });
    expect(figureOf(link, "n.rest")).toBe(0);
    // Away from where it rests, the way out is open during that wait too: 2 s and a swing. That is told by itself (E16),
    // and "each time" is the 0.5 s and a swing of the openings that come again, not a mean with the wait in it.
    expect(figureOf(link, "n.open")!).toBeGreaterThan(0.5);
    expect(figureOf(link, "n.open")!).toBeLessThan(1);
    expect(find(report, "link.m.start")).toMatchObject({ level: "warn", blame: "code", text: { key: "project.valve.start", vars: { angle: 60, rest: 0 } } });
  }, SLOW);

  it("and once the maker says at which angle it is shut, that counts, at either end", async () => {
    // Shut at the low end: open from when it leaves there until it is back, the second at the high end and the two swings. Shut at the high end: the same the other way round.
    // At 12.5 mL a second, 1 to 1.5 s is 12.5 to 19 mL. The angle may be given as the report shows it (13, 106) or as the program writes it (20, 160):
    // the place it stays at that is nearest is meant, and the report says which one was taken.
    for (const [shut, end] of [[13, LOW], [106, HIGH], [20, LOW], [160, HIGH]]) {
      const made = sweep(EVEN, shut);
      const { report } = await run(made.design, made.circuit, made.project);
      const link = find(report, "link.m")!;
      expect(link).toMatchObject({ level: "ok", text: { key: "project.valve.dose" } });
      const taken = figureOf(link, "n.shut")!;
      isAt(taken, end);
      expect(figureOf(link, "n.rest")).toBeUndefined();
      expect(figureOf(link, "n.open")!).toBeGreaterThanOrEqual(1);
      expect(figureOf(link, "n.open")!).toBeLessThan(1.5);
      expect(figureOf(link, "n.dose")).toBeCloseTo(figureOf(link, "n.rate")! * figureOf(link, "n.open")!, 6);
      expect(link.notes!.find((note) => note.key === "project.valve.note.shut")!.vars).toEqual({ angle: taken, said: shut, away: VALVE_AWAY_DEG });
      honest(report);
    }
  }, 4 * SLOW);

  it("a said angle also turns round one that is open most of the time", async () => {
    // Shut for half a second every three, and open the rest: by where it stays longest it would read the other way round.
    const made = sweep("s.write(90); delay(500); s.write(0); delay(2500);", 90);
    const { report } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    // It stays at 60 degrees of its shaft (written as 90) and at 0. The 90 that was said is nearest to the 60.
    expect(figureOf(link, "n.shut")).toBe(60);
    expect(figureOf(link, "n.open")!).toBeGreaterThan(2.3);
    expect(figureOf(link, "n.open")!).toBeLessThan(2.9);
  }, SLOW);

  it("the angle is kept with the join of a way out only, and within what such a mover can turn to", () => {
    const links = (list: unknown[]) => cleanProject({ ...newProject("Thing"), links: list })!.links;
    expect(links([{ mover: "m", does: "valve", part: "p", shut: 160 }])).toEqual([{ mover: "m", does: "valve", part: "p", shut: 160 }]);
    expect(links([{ mover: "m", does: "valve", part: "p", shut: 400 }])[0].shut).toBe(180);
    expect(links([{ mover: "m", does: "valve", part: "p", shut: -5 }])[0].shut).toBe(0);
    expect(links([{ mover: "m", does: "valve", part: "p", shut: "90" }])[0]).not.toHaveProperty("shut");
    expect(links([{ mover: "m", does: "push", part: "p", shut: 90 }])[0]).not.toHaveProperty("shut");
  });
});

describe("E6: more than one push button", () => {
  it("are pressed one at a time and then together, as the tests of Circuits do", async () => {
    // Two buttons and an H-bridge: one drives the motor forwards, the other back, and both together brake it.
    const circuit = await ready(starter("driver", "Thing"));
    const followed = followCircuit(circuit, 6);
    expect(followed).toMatchObject({ inputs: 2, inTurn: 2, pressed: [0.5, 1.5], finished: true });
    // The first alone from 0.5 s, the second alone from 2.5 s, both from 4.5 s to 5.5 s, and then a while with nothing pressed.
    expect(followed.seconds).toBeCloseTo(8, 6);
    const track = followed.movers[moversOf(circuit)[0].id];
    expect(track.on).toBe(true);
    const rpm = (from: number, to: number) => track.read.filter((_, k) => track.t[k] > from && track.t[k] < to).map((read) => read.rpm ?? 0);
    // It goes one way under the first button, and the other way under the second.
    expect(Math.max(...rpm(1, 1.5))).toBeGreaterThan(10);
    expect(Math.min(...rpm(3, 3.5))).toBeLessThan(-10);
  }, SLOW);

  it("so an H-bridge that works is not said to never get current", async () => {
    // It used to read: "Gear motor never gets current. Nothing switches it on.", verdict fail, blame circuit, though Circuits says it works.
    const { design, rod } = boxBody();
    const circuit = starter("driver", "Thing");
    const mover = moversOf(circuit)[0].id;
    const { report, circuit: built } = await run(design, circuit, joined(design, circuit, [{ mover, does: "push", part: rod.id, arm: 10 }]));
    const link = find(report, `link.${mover}`)!;
    // A motor of the catalogue: it moves, and how hard it pushes is not known. That is the app's limit, and it is not a failure.
    expect(link).toMatchObject({ level: "unknown", blame: "limit", text: { key: "project.link.unknownForce" } });
    expect(figureOf(link, "n.needs")).toBeCloseTo(0.3 * G * 0.01, 9);
    expect(link.notes![0]).toEqual({ key: "project.follow.noteTurns", vars: { seconds: followCircuit(built, 6).seconds, count: 2, of: 2 } });
    expect(findingsOf(report).filter((item) => item.level === "fail")).toEqual([]);
    expect(english(report, design, built)).toContain("Its 2 push buttons and sensors were set off one after the other for 1 s each, and then all 2 together");
  }, SLOW);
});

describe("E7: a mover that pushes faster than the way out passes", () => {
  /** The syringe of the pump example (15 mm piston, 0.8 mm way out), pressed by another mover through a coarser screw. */
  const syringe = (item: string, lead: number, bar: number) => {
    const made = examples.pump(say);
    made.design.tests.pressure.bar = bar;
    const circuit = wired(item, "Thing");
    return { design: made.design, circuit, project: joined(made.design, circuit, [{ mover: moverId(circuit), does: "squeeze", part: made.design.parts[0].id, bore: 15, lead }]) };
  };

  it("has a real pressure above the wanted one, where the mover has slowed to what gets out", async () => {
    // Wanted 0.2 bar. That takes 0.2 x 0.1 x 176.7 mm² = 3.53 N, and through a screw of 16 mm a turn at 30%: 30 mN·m of the motor's 127.
    // At that load it turns 115 times a minute: 30.7 mm a second, 5.4 mL a second. At 0.2 bar only 2.7 mL a second get out of 0.8 mm.
    // So the pressure rises. The motor slows in a straight line to nothing at 127 mN·m (0.85 bar): it pushes 7.09 x (1 - 1.18 P) mL a second,
    // and 6.01 x sqrt(P) get out. The two meet at P = 0.39 to 0.40 bar. It used to say: "At 0.2 bar the container holds", and nothing more.
    const made = syringe("pololu-3042-n20-150", 16, 0.2);
    const { report } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.squeeze.ok" } });
    expect(figureOf(link, "n.needs")).toBeCloseTo((0.2 * 0.1 * (Math.PI / 4) * 15 ** 2 * 0.016) / (2 * Math.PI * SCREW_KEEPS), 9);
    const fast = find(report, "link.m.fast")!;
    expect(fast).toMatchObject({ level: "warn", blame: "code", open: "circuits", text: { key: "project.squeeze.fast" } });
    const { low, bar: high } = fast.text.vars as { low: number; bar: number };
    expect(low).toBeGreaterThan(0.2);
    expect(low).toBeLessThanOrEqual(0.4);
    expect(high).toBeGreaterThanOrEqual(0.39);
    expect(high).toBeLessThan(0.5);
    expect(figureOf(fast, "n.flow")).toBeCloseTo((figureOf(fast, "n.speed")! * (Math.PI / 4) * 15 ** 2) / 1000, 9);
    // The container is tested at the pressure it really gets, at the upper end of what was found.
    expect(find(report, "link.m.pressure")).toMatchObject({ level: "ok", text: { key: "project.squeeze.holds", vars: { bar: high } } });
    expect(find(report, "link.m.spray")!.text.vars!.bar).toBe(high);
  }, SLOW);

  it("or the mover cannot press that hard and gives up: that is a failure, and not a pass at the wanted pressure", async () => {
    // A stepper keeps its pace or loses its place. Through a screw of 40 mm a turn it pushes 16.7 mL a second, which gets out of 0.8 mm only above 7 bar.
    // Held still it gives 303 mN·m, which is 0.81 bar here; it loses its place a little below that.
    const made = syringe("soyo-sy42sth38-1684a", 40, 0.2);
    const { report } = await run(made.design, made.circuit, made.project);
    expect(find(report, "link.m")).toMatchObject({ level: "ok" });
    const fast = find(report, "link.m.fast")!;
    expect(fast).toMatchObject({ level: "fail", blame: "code", text: { key: "project.squeeze.stalls" } });
    const { bar, low, most } = fast.text.vars as { bar: number; low: number; most: number };
    expect(bar).toBeGreaterThan(5);
    expect(low).toBeGreaterThan(0.2);
    expect(most).toBeLessThanOrEqual(figureOf(fast, "n.blocked")!);
    expect(figureOf(fast, "n.blocked")!).toBeGreaterThan(0.7);
    expect(figureOf(fast, "n.blocked")!).toBeLessThan(0.9);
    expect(report.verdict).toBe("fail");
  }, SLOW);

  // E15: the case of the review itself, with its hand sum. The syringe example at 0.5 bar, a NEMA 17 stepper on a screw, a piston of 15 mm.
  // The sum is done here from the figures the circuit and the report themselves give, and not from numbers typed in: the pace this motor
  // is run at comes from the Motors model, which is set against makers' curves now and then (131.9 turns a minute at the review, 138.7
  // since round 9, 163 with round 10), and the sum has to hold for whichever pace that is.
  const NEMA = "stepperonline-17hs19-2004s1";
  const AREA = (Math.PI / 4) * 15 ** 2;
  /** The turns a minute the circuit was made for: its program steps at that pace. A figure Circuits keeps with the mover. */
  const paceOf = (circuit: Circuit) => circuit.own!.find((own) => `${OWN}${own.id}` === circuit.parts.find((part) => part.id === moverId(circuit))!.kind)!.numbers.goal;
  /** What gets out of the 0.8 mm way out at the 0.5 bar asked for, by Build's spray test: 8.53 m a second through 0.503 mm² is 4.29 mL a second. */
  const passesAt = (report: ProjectReport) => {
    const passes = figureOf(find(report, "body.spray"), "build.number.flow")!;
    expect(passes).toBeGreaterThan(4.2);
    expect(passes).toBeLessThan(4.4);
    return passes;
  };
  /** The piston's speed is the pace times what the screw goes in one turn, and what it pushes is that times the piston's 176.7 mm². */
  const pushed = (fast: Finding, circuit: Circuit, lead: number) => {
    const speed = (paceOf(circuit) / 60) * lead;
    // The pace is kept as a whole number of turns a minute, and the program's own sums take a little time: within 2%.
    expect(Math.abs(figureOf(fast, "n.speed")! - speed) / speed).toBeLessThan(0.02);
    const flow = figureOf(fast, "n.flow")!;
    expect(flow).toBeCloseTo((figureOf(fast, "n.speed")! * AREA) / 1000, 6);
    return flow;
  };

  it("the review's own case, screw of 20 mm a turn: its pace takes more pressure than the container is safe for", async () => {
    // At 138.7 turns a minute: x 20 mm = 46.1 mm a second x 176.7 mm² = 8.15 mL a second. The way out passes 4.29 mL a second at 0.5 bar,
    // so it takes 0.5 x (8.15 / 4.29)² = 1.80 bar to get that out. Held still it makes 2.2 bar, so it keeps its pace up to there: too fast, and it bursts.
    // At 163 turns a minute (the stepper model of round 10): 9.57 mL a second, which takes 0.5 x (9.57 / 4.29)² = 2.49 bar. That is more than the
    // 2.2 bar it makes held still: it gives up on the way there, a little under that, which is still more than the container is safe for.
    // Which of the two it is follows from the motor's own figures, and so does what is expected here.
    const made = syringe(NEMA, 20, 0.5);
    const { report } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.squeeze.ok" } });
    const needs = (0.5 * 0.1 * AREA * 0.02) / (2 * Math.PI * SCREW_KEEPS);
    expect(figureOf(link, "n.needs")).toBeCloseTo(needs, 9);
    const fast = find(report, "link.m.fast")!;
    const [flow, passes] = [pushed(fast, made.circuit, 20), passesAt(report)];
    expect(flow).toBeGreaterThan(passes);
    // What the pace takes, by the square of the flow, against what it makes held still: as many times the 0.5 bar as it gives times what 0.5 bar takes.
    const square = 0.5 * (flow / passes) ** 2;
    const blocked = figureOf(fast, "n.blocked")!;
    expect(blocked).toBeCloseTo((figureOf(link, "n.gives")! / needs) * 0.5, 6);
    // The spray test of Build finds the pressure the pace takes within a few per cent of that square. Only where the two lie closer together than that is either answer right.
    if (Math.abs(square - blocked) / blocked > 0.06) expect(fast.text.key).toBe(square > blocked ? "project.squeeze.stalls" : "project.squeeze.fast");
    const pressure = find(report, "link.m.pressure")!;
    const safe = figureOf(pressure, "build.number.safe")!;
    expect(safe).toBeGreaterThan(1.25);
    expect(safe).toBeLessThan(1.4);
    if (fast.text.key === "project.squeeze.fast") {
      expect(fast).toMatchObject({ level: "warn", blame: "code", open: "circuits" });
      // The pressure that pace takes lands within 4% of the sum by the square of the flow.
      const needed = figureOf(fast, "n.barNeeded")!;
      expect(Math.abs(needed - square) / square).toBeLessThan(0.04);
      const { low, bar: high } = fast.text.vars as { low: number; bar: number };
      expect(high).toBeLessThanOrEqual(needed);
      expect(high).toBeGreaterThan(0.9 * needed);
      // Both ends of what was found lie above what the container is safe for: it does not hold, and it is the pace that has to change.
      expect(low).toBeGreaterThan(safe);
      expect(pressure).toMatchObject({ level: "fail", blame: "code", open: "circuits", text: { key: "project.squeeze.bursts", vars: { bar: high } } });
      // Held still it makes more than its pace takes, so it keeps its pace.
      expect(blocked).toBeGreaterThan(needed);
    } else {
      expect(fast).toMatchObject({ level: "fail", blame: "code", open: "circuits", text: { key: "project.squeeze.stalls" } });
      const { bar, low, most } = fast.text.vars as { bar: number; low: number; most: number };
      // The pressure its pace would take: Build lets a faster stream through a little more easily than the plain square says, so a few per cent under it.
      expect(bar).toBeLessThanOrEqual(square);
      expect((square - bar) / square).toBeLessThan(0.06);
      // It cannot press that hard: it gives up somewhere under what it makes held still, and that is still more than the container is safe for.
      expect(blocked).toBeLessThan(bar);
      expect(most).toBeLessThanOrEqual(blocked);
      expect(low).toBeGreaterThan(safe);
      expect(low).toBeLessThanOrEqual(most);
      expect(pressure).toMatchObject({ level: "fail", open: "circuits", text: { key: "project.squeeze.bursts" } });
    }
    expect(report.verdict).toBe("fail");
  }, SLOW);

  it("the review's own case, screw of 40 mm a turn: its pace would take several times the pressure it can make, so it stalls", async () => {
    // Twice as far in one turn: 16.3 mL a second, which gets out only at 0.5 x (16.3 / 4.29)² = 7.2 bar. Through the coarser screw it makes half as much: 1.11 bar.
    const made = syringe(NEMA, 40, 0.5);
    const { report } = await run(made.design, made.circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok" });
    const needs = (0.5 * 0.1 * AREA * 0.04) / (2 * Math.PI * SCREW_KEEPS);
    expect(figureOf(link, "n.needs")).toBeCloseTo(needs, 9);
    const fast = find(report, "link.m.fast")!;
    expect(fast).toMatchObject({ level: "fail", blame: "code", text: { key: "project.squeeze.stalls" } });
    const { bar, low, most } = fast.text.vars as { bar: number; low: number; most: number };
    // Build lets a faster stream through a little more easily than the plain square of the flow says, so this far up it lands a few per cent under it.
    const square = 0.5 * (pushed(fast, made.circuit, 40) / passesAt(report)) ** 2;
    expect(bar).toBeLessThanOrEqual(square);
    expect((square - bar) / square).toBeLessThan(0.06);
    // What it makes held still, by the same sum as above, is a fraction of that: it cannot press that hard.
    const blocked = figureOf(fast, "n.blocked")!;
    expect(blocked).toBeCloseTo((figureOf(link, "n.gives")! / needs) * 0.5, 6);
    expect(blocked).toBeLessThan(bar / 3);
    expect(low).toBeGreaterThanOrEqual(0.5);
    expect(most).toBeLessThanOrEqual(blocked);
    expect(report.verdict).toBe("fail");
  }, SLOW);
});

describe("E8: a program that waits longer than it was followed", () => {
  it("was not seen to switch its mover on, and that is not known: it is not a failure", async () => {
    // It waits 20 s and then opens the valve for half a second. Followed for 12 s at most, it never got through its loop once.
    // It used to read: "is never switched on. The program never sets its pin high.", verdict fail.
    const made = examples.soap(say);
    const circuit = setCode(made.circuit, "void setup() { pinMode(9, OUTPUT); }\nvoid loop() { delay(20000); digitalWrite(9, HIGH); delay(500); digitalWrite(9, LOW); }\n");
    const { report } = await run(made.design, circuit, made.project);
    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "unknown", blame: "limit", text: { key: "project.link.never.waiting" } });
    expect(link.text.vars!.seconds as number).toBeCloseTo(12, 6);
    expect(report.verdict).toBe("unknown");
  }, SLOW);

  it("but one that got through its loop and never set the pin is the program's failure", async () => {
    const made = examples.soap(say);
    const circuit = setCode(made.circuit, "void setup() { pinMode(2, INPUT_PULLUP); }\nvoid loop() { delay(10); }\n");
    const { report } = await run(made.design, circuit, made.project);
    expect(find(report, "link.m")).toMatchObject({ level: "fail", blame: "code", text: { key: "project.link.never.code" } });
  }, SLOW);
});

describe("E9: how long the battery lasts", () => {
  it("is worked out from the current it really gave here, with the load of this project", async () => {
    // A geared motor lifts 0.8 kg on a 10 mm drum from three 2 Ah lithium cells. Saved by itself the circuit carries next to nothing, and its
    // battery test says 10.9 h. With the 78 mN·m of this project the battery gives 5.2 W, about 0.41 to 0.47 A: 1.9 Ah of it last 4.1 to 4.7 h.
    const { design, rod } = boxBody({ kg: 0.8 });
    const circuit = onBattery(wired("pololu-3042-n20-150", "Winch"), ["lithium", { cells: "3", ah: 2, most: 4 }]);
    const alone: CircuitReport = { ...passing, numbers: [{ label: { key: "circuit.battery.hours" }, value: { key: "circuit.amount", vars: { n: { n: 10.9, u: "h" } } } }] };
    const { report } = await run(design, circuit, joined(design, circuit, [{ mover: moverId(circuit), does: "push", part: rod.id, arm: 10 }]), { ...tools, circuitTest: async (_, id) => (id === "battery" ? alone : passing) });
    expect(find(report, "link.m")).toMatchObject({ level: "ok" });
    const power = find(report, "power")!;
    expect(power).toMatchObject({ level: "ok", text: { key: "project.power.battery" } });
    const [amps, store, hours] = [figureOf(power, "n.amps")!, figureOf(power, "n.store")!, figureOf(power, "n.hours")!];
    expect(store).toBeCloseTo(2 * 0.95, 9);
    expect(amps).toBeGreaterThan(0.38);
    expect(amps).toBeLessThan(0.5);
    expect(hours).toBeCloseTo(store / amps, 9);
    expect(hours).toBeGreaterThan(3.8);
    expect(hours).toBeLessThan(5);
    // The 10.9 h of the circuit by itself are not the ones shown, and the reader is told why there are two.
    expect(power.text.vars!.hours).toEqual({ n: hours, u: "h" });
    expect(power.notes!.find((note) => note.key === "project.power.note.alone")!.vars).toEqual({ hours: { n: 10.9, u: "h" } });
  }, SLOW);
});

describe("E11: a tube that is only a housing", () => {
  const pipe = () => {
    const design = newDesign("Case");
    const tube = newPart("Pipe", newStep("tube", "mm", sized({ outside: 40, wall: 3, length: 120, floor: 3 })));
    design.parts = [tube];
    return { design, tube, circuit: wired("sol-adafruit-413-12v", "Case") };
  };

  it("is not failed for holding no pressure: nothing in the project asks it to", async () => {
    // An open tube holds no pressure, and Build's pressure test at its usual 5 bar says so. That used to fail the whole project.
    const { design, circuit } = pipe();
    const { report } = await run(design, circuit, joined(design, circuit, []));
    expect(find(report, "body.pressure")).toBeUndefined();
    expect(find(report, "body.spray")).toBeUndefined();
    expect(find(report, "body.dry")).toMatchObject({ level: "ok", text: { key: "project.body.dry" } });
    expect(findingsOf(report).filter((item) => item.level === "fail")).toEqual([]);
  }, SLOW);

  it("is still tested where a container was chosen for the pressure test in Build", async () => {
    const { design, tube, circuit } = pipe();
    design.tests.pressure = { ...design.tests.pressure, part: tube.id };
    const { report } = await run(design, circuit, joined(design, circuit, []));
    expect(find(report, "body.pressure")).toMatchObject({ level: "fail", blame: "body" });
    expect(find(report, "body.dry")).toBeUndefined();
  }, SLOW);
});

describe("E12: whether the boards and batteries go in together", () => {
  it("fails when each goes in alone and the two do not", async () => {
    // Inside 114 x 56 x 27 mm. The board is 68.6 x 53.4 x 15 and the battery 65 x 55.2 x 18.4. Side by side they are 133.6 mm long,
    // or 71.8 mm wide, or (the battery on edge) 87 mm long; stacked they are 33.4 mm high. It used to read "they go into it, but it is tight: 70%".
    const design = newDesign("Case");
    const box = newPart("Housing", newStep("box", "mm", sized({ length: 120, width: 62, height: 30, wall: 3, floor: 3 })));
    design.parts = [box];
    const circuit = onBattery(wired("sol-adafruit-413-12v", "Case"), ["lithium", { cells: "3", ah: 2, most: 4 }]);
    expect(hollowsOf(design)[0]).toMatchObject({ shape: "box", inside: [114, 56, 27] });
    const { report, circuit: built } = await run(design, circuit, joined(design, circuit, [], box.id));
    const room = find(report, "room")!;
    expect(room).toMatchObject({ level: "fail", blame: "body", open: "build", text: { key: "project.room.notTogether", vars: { count: 2 } } });
    expect(figureOf(room, "n.used")).toBeCloseTo((100 * (68.6 * 53.4 * 15 + 65 * 55.2 * 18.4)) / (114 * 56 * 27), 6);
    expect(english(report, design, built)).not.toContain("go into Housing");
  }, SLOW);

  it("finds a lay-out where there is one, and says so when it cannot tell", () => {
    const box = (x: number, y: number, z: number) => ({ id: "h", name: "H", shape: "box" as const, inside: [x, y, z] as [number, number, number], volume: x * y * z, skin: 0, closed: false });
    const block = (a: number, b: number, c: number) => ({ shape: "block" as const, size: [a, b, c] as [number, number, number] });
    const [board, battery] = [block(68.6, 53.4, 15), block(65, 55.2, 18.4)];
    expect(goesInTogether([board], box(70, 55, 16))).toBe("yes");
    expect(goesInTogether([board, battery], box(114, 56, 27))).toBe("no");
    // Stacked: 15 + 18.4 = 33.4 mm.
    expect(goesInTogether([board, battery], box(114, 56, 33.4))).toBe("yes");
    expect(goesInTogether([board, battery], box(114, 56, 33.3))).toBe("no");
    // End to end: 68.6 + 65 = 133.6 mm.
    expect(goesInTogether([board, battery], box(133.6, 56, 19))).toBe("yes");
    // The battery on its edge beside the board: 68.6 + 18.4 = 87 mm long, 55.2 mm wide, 65 mm high.
    expect(goesInTogether([board, battery], box(87, 55.2, 65))).toBe("yes");
    // More in total than there is room for: never. 54.9 + 2 x 66.0 cm³ into 172.4 cm³.
    expect(goesInTogether([board, battery, battery], box(114, 56, 27))).toBe("no");
    // Three that have room by volume and no lay-out the search finds: not known, and not "no".
    expect(goesInTogether([block(50, 50, 10), block(50, 50, 10), block(50, 50, 10)], box(52, 52, 31))).toBe("yes");
    expect(goesInTogether([block(60, 40, 10), block(60, 40, 10), block(60, 40, 10)], box(61, 61, 20))).toBe("unknown");
  });
});

describe("E13: a lever and a screw are not both counted", () => {
  const mover = (motion: "turns" | "pushes") => ({ id: "m", kind: "x", behaviour: "servo", motion, unit: motion === "turns" ? "N·m" : "N", most: 1, rated: null, pulls: false }) as ReturnType<typeof moversOf>[number];
  const link = (more: Partial<Link>): Link => ({ mover: "m", does: "push", part: "p", ...more });

  it("goes by one of them in every sum, and by the one that was chosen", () => {
    // 2.943 N on a lever of 20 mm is 58.9 mN·m. Through a screw of 2 mm a turn that passes on 30% it is 2.943 x 0.002 / (2 x pi x 0.3) = 3.12 mN·m.
    const force = 0.3 * G;
    const both = leverOf(link({ arm: 20, lead: 2 }), mover("turns"), "push")!;
    expect(both).toMatchObject({ through: "lever", both: true });
    expect(both.toMover(force)).toBeCloseTo(force * 0.02, 12);
    const screw = leverOf(link({ arm: 20, lead: 2, by: "screw" }), mover("turns"), "push")!;
    expect(screw).toMatchObject({ through: "screw", both: false });
    expect(screw.toMover(force)).toBeCloseTo((force * 0.002) / (2 * Math.PI * SCREW_KEEPS), 12);
    expect(screw.toBody(screw.toMover(force))).toBeCloseTo(force, 12);
    expect(leverOf(link({ arm: 20, lead: 2, by: "lever" }), mover("turns"), "push")).toMatchObject({ through: "lever", both: false });
    expect(leverOf(link({ lead: 2 }), mover("turns"), "push")).toMatchObject({ through: "screw", both: false });
    // The one chosen has to be filled in: a screw with no lead is not quietly a lever.
    expect(leverOf(link({ arm: 20, by: "screw" }), mover("turns"), "push")).toBeNull();
    expect(leverOf(link({ arm: 20, lead: 2 }), mover("pushes"), "push")).toMatchObject({ through: "direct" });
  });

  it("and the answer says which one counted", async () => {
    const { design, rod } = boxBody();
    const circuit = wired("hitec-hs-422", "Thing");
    const id = moverId(circuit);
    const { report } = await run(design, circuit, joined(design, circuit, [{ mover: id, does: "push", part: rod.id, arm: 20, lead: 2 }]));
    const byLever = find(report, "link.m")!;
    expect(figureOf(byLever, "n.needs")).toBeCloseTo(0.3 * G * 0.02, 9);
    expect(byLever.numbers!.find((item) => item.label.key === "project.n.through")!.value).toEqual({ key: "project.through.lever", vars: { size: { mm: 20 } } });
    expect(keysOf(byLever)).toContain("project.link.note.both");
    const chosen = await run(design, circuit, joined(design, circuit, [{ mover: id, does: "push", part: rod.id, arm: 20, lead: 2, by: "screw" }]));
    const byScrew = find(chosen.report, "link.m")!;
    expect(figureOf(byScrew, "n.needs")).toBeCloseTo((0.3 * G * 0.002) / (2 * Math.PI * SCREW_KEEPS), 9);
    expect(byScrew.numbers!.find((item) => item.label.key === "project.n.through")!.value).toEqual({ key: "project.through.screw", vars: { size: { mm: 2 } } });
    expect(keysOf(byScrew)).not.toContain("project.link.note.both");
    expect(keysOf(byScrew)).toContain("project.link.note.screw");
  }, SLOW);
});

describe("E14: the smaller things", () => {
  it("a weight that is not all known is said on its own line, and does not make the whole answer unknown", async () => {
    // A small solenoid of the library whose data sheet gives no weight. Everything else passes.
    const { design } = boxBody();
    const circuit = wired("sol-zho-0420s-5v", "Thing");
    const { report } = await run(design, circuit, joined(design, circuit, []));
    const weight = find(report, "weight")!;
    expect(weight).toMatchObject({ level: "unknown", blame: "limit", aside: true, text: { key: "project.weight.unsure", vars: { count: 1 } } });
    expect(keysOf(weight)).toContain("project.weight.note.aside");
    expect(findingsOf(report).filter((item) => item.level === "unknown" && !item.aside)).toEqual([]);
    expect(report.verdict).toBe("pass");
  }, SLOW);

  it("the verdict leaves out what is said aside, and nothing else", () => {
    const one = (level: Finding["level"], aside = false): Finding => ({ id: "x", level, text: { key: "k" }, ...(aside ? { aside: true as const } : {}) });
    expect(verdictOf([one("ok"), one("unknown", true)])).toBe("pass");
    expect(verdictOf([one("ok"), one("unknown")])).toBe("unknown");
    expect(verdictOf([one("ok"), one("warn")])).toBe("pass");
    expect(verdictOf([one("unknown"), one("fail")])).toBe("fail");
    // Nothing that counts was found: that is not a pass.
    expect(verdictOf([])).toBe("unknown");
    expect(verdictOf([one("unknown", true)])).toBe("unknown");
  });

  it("a lithium pack weighs what its cells weigh: three round 2 Ah cells are 141 g, not 83 g", () => {
    expect(lithiumCellGrams(2)).toBe(47);
    expect(lithiumCellGrams(3.4)).toBe(47);
    // A small flat cell: about 23 g for each amp hour.
    expect(lithiumCellGrams(0.5)).toBeCloseTo(11.5, 9);
    const circuit = onBattery(wired("sol-adafruit-413-12v", "Case"), ["lithium", { cells: "3", ah: 2, most: 4 }]);
    const typical = typicalOf(circuit, circuit.parts.find((part) => part.id === "p")!, "power");
    expect(typical).toMatchObject({ grams: 141 });
  });

  it("a small length on a body in inches is not shown as nothing", () => {
    // A sag of 0.0053 mm is 0.00021 in. It used to read "0 in".
    expect(lengthIn(0.0053, "in", "en-US").replace(/\u00a0/g, " ")).toBe("0.00021 in");
    expect(lengthIn(0.053, "in", "en-US").replace(/\u00a0/g, " ")).toBe("0.0021 in");
    expect(lengthIn(0.48, "in", "en-US").replace(/\u00a0/g, " ")).toBe("0.019 in");
    expect(lengthIn(25.4, "in", "en-US").replace(/\u00a0/g, " ")).toBe("1 in");
    expect(lengthIn(0, "in", "en-US").replace(/\u00a0/g, " ")).toBe("0 in");
    expect(lengthIn(0.82, "mm", "en-US").replace(/\u00a0/g, " ")).toBe("0.82 mm");
  });

  it("strong enough is not called strength to spare in Spanish", () => {
    for (const [key, text] of Object.entries(es)) if (key.startsWith("project.")) expect(text, key).not.toContain("fuerza de sobra");
    expect(es["project.squeeze.slow"]).toContain("tiene fuerza suficiente");
    expect(es["project.squeeze.drips"]).toContain("tiene fuerza suficiente");
  });

  it("a linear actuator is counted with the force of its data sheet", async () => {
    // Actuonix PQ12-63-12: 45 N. From its own numbers: (0.21 A x 648.6 N/A - 34.05 N of rubbing) x 44.05% = 45.0 N. Held still at 12 V the sums give 64 to 68 N.
    const circuit = wired("actuonix-pq12-63-12", "Thing");
    expect(moversOf(circuit)[0].rated).toBeCloseTo(45, 2);
    const { design, rod } = boxBody();
    const { report } = await run(design, circuit, joined(design, circuit, [{ mover: moverId(circuit), does: "push", part: rod.id }]));
    const link = find(report, "link.m")!;
    expect(figureOf(link, "n.gives")).toBeCloseTo(45, 2);
    const note = link.notes!.find((item) => item.key === "project.link.note.rated")!;
    expect((note.vars!.stall as { n: number }).n).toBeGreaterThan(60);
    // What it can do to the part if it jams is still all it has.
    expect(find(report, "link.m.jam")!.text.vars!.force).toEqual(note.vars!.stall);
  }, SLOW);
});
