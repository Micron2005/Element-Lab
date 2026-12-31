import { beforeAll, describe, expect, it } from "vitest";
import { cleanDesign } from "../build/clean";
import { cleanCircuit } from "../circuit/clean";
import { ROOM_C } from "../circuit/engine";
import { en, es, tr } from "../i18n";
import { cleanProject } from "./clean";
import { examples, EXAMPLES, type Made } from "./examples";
import { hollowsOf } from "./hollows";
import { moversOf } from "./movers";
import { testProject } from "./run";
import { figureOf, find, findingsOf, ready, realTools, wordsOf } from "./testing";
import type { ProjectReport, Tools } from "./types";

/**
 * The three examples, each through the whole test with every engine for real: Build's tests with real contacts, the tests of Circuits,
 * and the circuit followed with its compiled program. Nothing is answered in advance here.
 */
const SLOW = 110_000;
const say = (key: string) => tr("en", key as keyof typeof en);
/** The sheet of the pump's 28BYJ-48 (Kiatronics) gives its rise in temperature as less than 40 K, at 120 steps a second. */
const SHEET_RISE_C = 40;
let tools: Tools;
beforeAll(async () => { tools = await realTools(); });

const levels = (report: ProjectReport, section: "body" | "circuit" | "together") => Object.fromEntries(report.sections.find((item) => item.id === section)!.findings.map((item) => [item.id, item.level]));
async function whole(made: Made): Promise<ProjectReport> {
  const circuit = await ready(made.circuit);
  const report = await testProject(made.project, made.design, circuit, tools);
  // Every text of it has words in English and in Spanish, with nothing left unfilled.
  expect(wordsOf(report, made.design.unit, circuit).es.length).toBeGreaterThan(10);
  // Whoever is to blame can be opened, except where the app itself is the limit.
  for (const item of findingsOf(report)) if (item.blame && item.blame !== "limit" && item.blame !== "fault") expect(item.open, item.id).toBeDefined();
  return report;
}
/** How long the battery lasts, as the battery test of Circuits itself said it in this very run. */
const batteryHours = (report: ProjectReport) => figureOf(find(report, "circuit.battery"), "battery.hours");

describe("the examples", () => {
  it("are whole: a body, a circuit and a project that names both, in either language", async () => {
    expect(EXAMPLES).toEqual(["soap", "bolt", "pump"]);
    for (const id of EXAMPLES) {
      for (const locale of ["en", "es"] as const) {
        const { design, circuit, project } = examples[id]((key) => tr(locale, key as keyof typeof en));
        expect(key(`project.example.${id}`, locale)).toBe(project.name);
        expect([project.body, project.circuit]).toEqual([design.id, circuit.id]);
        // What is saved comes back the same from the cleaners of Build, of Circuits and of this folder.
        expect(cleanDesign(JSON.parse(JSON.stringify(design)))).toEqual(design);
        expect(cleanCircuit(JSON.parse(JSON.stringify(circuit)))?.parts.map((part) => part.id)).toEqual(circuit.parts.map((part) => part.id));
        expect(cleanProject(JSON.parse(JSON.stringify(project)))).toEqual(project);
        // Each link names a mover of the circuit and a part of the body, and the electronics sit in a part with room inside.
        const movers = moversOf(circuit);
        expect(project.links).toHaveLength(1);
        expect(movers.map((mover) => mover.id)).toContain(project.links[0].mover);
        expect(design.parts.map((part) => part.id)).toContain(project.links[0].part);
        if (project.sits) expect(hollowsOf(design).map((hollow) => hollow.id)).toContain(project.sits);
        // The program builds, with its notes in this language.
        await ready(circuit);
      }
    }
  }, SLOW);

  /**
   * Soap dispenser: PASS, with things to watch.
   * The bottle (239 mL, 0.1 bar asked, good for 0.29 bar) holds, and a 2 mm way out lets 12.5 mL a second through.
   * The program opens the 12 V solenoid for 400 ms at each press; it is pulled in for 0.38 s of that, so about 4.7 mL come out, 50 times from one filling.
   * Nothing burns. The 3-cell battery of 2 Ah holds 1.9 Ah; used once every 6 s, as it is followed here, it gives 114 mA on average and lasts about 17 h
   * (the battery test of Circuits, which leaves it switched on and waiting, says about 42 h, and the report says why the two differ).
   * The board and the battery take 44% of the housing and go in side by side, and 1.4 W shut inside warms it to about 31 °C against 68 °C for PETG.
   * Watch: the lid sits loose in the housing, two parts need supports, and the program misses a press shorter than its own 400 ms wait. None of these stops it working.
   */
  it("soap dispenser: passes, and says how much comes out at each press", async () => {
    const made = examples.soap(say);
    const report = await whole(made);
    expect(report.verdict).toBe("pass");
    expect(levels(report, "body")).toEqual({ "body.fit": "warn", "body.make": "warn", "body.pressure": "ok", "body.spray": "ok" });
    expect(levels(report, "circuit")).toMatchObject({ "circuit.work": "warn", "circuit.battery": "ok" });
    expect(["ok", "warn"]).toContain(levels(report, "circuit")["circuit.burn"]);
    expect(Object.keys(levels(report, "together"))).toEqual(["link.m", "weight", "room", "power", "warmth"]);

    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.valve.dose" } });
    expect(figureOf(link, "n.open")!).toBeGreaterThan(0.33);
    expect(figureOf(link, "n.open")!).toBeLessThan(0.42);
    expect(figureOf(link, "n.dose")!).toBeGreaterThan(4);
    expect(figureOf(link, "n.dose")!).toBeLessThan(5.5);
    expect(figureOf(link, "n.fills")!).toBeGreaterThanOrEqual(43);
    expect(figureOf(link, "n.fills")!).toBeLessThanOrEqual(59);
    // One charge: the hours it lasts when used once every six seconds, in uses. Thousands, because the solenoid is on so briefly.
    expect(figureOf(link, "n.charge")).toBe(Math.floor((figureOf(find(report, "power"), "n.hours")! * 3600) / 6));
    expect(figureOf(link, "n.charge")!).toBeGreaterThan(2000);
    // What comes out is never more than the bottle holds.
    expect(figureOf(link, "n.contains")!).toBeGreaterThan(230);
    expect(figureOf(link, "n.dose")!).toBeLessThan(figureOf(link, "n.contains")!);

    // Weight: the liquid is the 239 mL the pressure test found, at the 0.998 g/mL of water.
    const weight = find(report, "weight")!;
    const holds = find(report, "body.pressure")!.numbers!.map((item) => item.value).find((value) => value.key === "build.unit.ml")!.vars!.n as number;
    expect(holds).toBeGreaterThan(230);
    expect(holds).toBeLessThan(250);
    expect(figureOf(weight, "n.fluid")).toBeCloseTo(holds * 0.998, 6);
    expect(figureOf(weight, "n.total")).toBeCloseTo(figureOf(weight, "n.body")! + figureOf(weight, "n.electronics")! + figureOf(weight, "n.fluid")!, 6);
    // By hand: the solenoid 144 g by its data sheet, three round 2 Ah cells at 47 g each, the board 25 g, a transistor 2 g,
    // a capacitor and two resistors 0.5 g each, a diode and a push button 0.3 g each.
    expect(figureOf(weight, "n.electronics")).toBeCloseTo(144 + 3 * 47 + 25 + 2 + 3 * 0.5 + 2 * 0.3, 6);

    expect(find(report, "room")).toMatchObject({ level: "ok" });
    expect(figureOf(find(report, "room"), "n.used")!).toBeLessThan(60);
    // Power: the hours are those of the current the battery really gave here. By hand: 1.9 Ah over about 0.114 A is about 17 h.
    const power = find(report, "power")!;
    expect(power).toMatchObject({ level: "ok", text: { key: "project.power.battery" } });
    expect(figureOf(power, "n.store")).toBeCloseTo(2 * 0.95, 9);
    expect(figureOf(power, "n.amps")!).toBeGreaterThan(0.09);
    expect(figureOf(power, "n.amps")!).toBeLessThan(0.14);
    expect(figureOf(power, "n.hours")).toBeCloseTo(figureOf(power, "n.store")! / figureOf(power, "n.amps")!, 9);
    expect(figureOf(power, "n.hours")!).toBeGreaterThan(13);
    expect(figureOf(power, "n.hours")!).toBeLessThan(21);
    // The battery test of Circuits leaves it switched on and waiting, and says more hours. The report says that the two are not the same thing.
    expect(batteryHours(report)!).toBeGreaterThan(20);
    expect(power.notes!.map((note) => note.key)).toContain("project.power.note.alone");
    expect(figureOf(power, "n.watts")!).toBeGreaterThan(0.5);
    expect(figureOf(power, "n.watts")!).toBeLessThan(3);
    expect(find(report, "warmth")).toMatchObject({ level: "ok" });
    expect(find(report, "warmth")!.text.vars!.high as number).toBeLessThan(45);
  }, SLOW);

  /**
   * Door bolt: PASS.
   * Sliding the bolt takes 0.3 kg at its end, 2.94 N. The small linear actuator is counted with the 45 N of its data sheet
   * ((0.21 A x 648.6 N/A - 34.05 N) x 44.05%); held still at 12 V the sums give about 68 N, and that is what the jam check uses. It does its job.
   * The link says the actuator pushes along the bolt, straight into its end. That way a 10 mm PETG bolt is good for about 17 kg with the margin,
   * so it holds what it takes to move it, and it holds the 68 N (6.9 kg) the actuator puts on it if it ever jams.
   * (Sideways at its end, the way Build's own strength test is set, it would be good for about 2 kg only: links.test.ts tries that.)
   * The program runs the actuator for 1.5 s and then switches it off, so held still it only gets hot to the touch (about 82 °C of 130 °C) and nothing burns.
   * Used once every 6 s the battery gives about 62 mA on average, mostly for the idle board, and its 1.9 Ah last about 30 h
   * (the battery test of Circuits, run its own way, says about 18 h). Board and battery take 46% of the housing, which stays under 30 °C inside.
   */
  it("door bolt: passes, and the bolt holds the actuator's whole push along it if it jams", async () => {
    const made = examples.bolt(say);
    const report = await whole(made);
    expect(report.verdict).toBe("pass");
    expect(levels(report, "body")).toMatchObject({ "body.fit": "ok", "body.load": "ok" });
    expect(Object.keys(levels(report, "body"))).toEqual(["body.fit", "body.make", "body.load"]);
    for (const level of Object.values(levels(report, "circuit"))) expect(["ok", "warn"]).toContain(level);
    expect(levels(report, "together")).toEqual({ "link.m": "ok", "link.m.takes": "ok", "link.m.jam": "ok", weight: "ok", room: "ok", power: "ok", warmth: "ok" });

    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.push.ok" } });
    expect(figureOf(link, "n.needs")).toBeCloseTo(0.3 * 9.81, 6);
    // What it is counted with is its data sheet's 45 N, not the 68 N the sums give held still.
    expect(figureOf(link, "n.gives")).toBeCloseTo((0.21 * 648.6 - 34.05) * 0.4405, 3);
    expect(link.notes!.map((note) => note.key)).toContain("project.link.note.rated");
    expect(find(report, "link.m.takes")).toMatchObject({ level: "ok", text: { key: "project.push.holds" } });
    expect(find(report, "link.m.jam")).toMatchObject({ level: "ok", text: { key: "project.jam.holds" } });
    // The safe push along the bolt is well above all the actuator can put on it, held still.
    const jammed = (find(report, "link.m.jam")!.text.vars!.force as { n: number }).n;
    expect(jammed).toBeGreaterThan(60);
    expect(jammed).toBeLessThan(75);
    expect(figureOf(find(report, "link.m.jam"), "safeLoad")! * 9.81).toBeGreaterThan(jammed);
    expect(find(report, "room")).toMatchObject({ level: "ok", text: { key: "project.room.ok" } });
    // 1.9 Ah over the 62 mA it gave on average: about 30 h.
    const power = find(report, "power")!;
    expect(figureOf(power, "n.hours")).toBeCloseTo((2 * 0.95) / figureOf(power, "n.amps")!, 9);
    expect(figureOf(power, "n.hours")!).toBeGreaterThan(24);
    expect(figureOf(power, "n.hours")!).toBeLessThan(37);
    expect(batteryHours(report)!).toBeGreaterThan(8);
    expect(find(report, "warmth")).toMatchObject({ level: "ok" });
    expect(figureOf(find(report, "weight"), "n.fluid")).toBe(0);
  }, SLOW);

  /**
   * Syringe pump: PASS, with a warning about what such a pump really does.
   * Pressing 0.5 bar onto a 15 mm piston takes 8.8 N; through a plain screw of 2 mm a turn (30% passed on) that is 9.4 mN·m, and the little geared stepper gives about 22 mN·m: strong enough.
   * But it turns at 1.8 turns a minute, so the plunger moves 0.06 mm a second and 0.011 mL a second come out: through a 0.8 mm way out that runs with next to no pressure.
   * It drips, the 0.5 bar are never reached, and the 9.9 mL last a quarter of an hour. Blame: the circuit (the mover), though for a pump that doses this is what is wanted.
   * With the way out blocked it presses up to about 1.2 bar, and the barrel is good for 1.3 bar. It runs from a USB plug: no battery, and nothing burns.
   * Both coils of the stepper are on all the time, about 0.6 W, which warms it by some 35 °C: its sheet allows a rise of 40. In a room at 25 °C that is
   * about 60 °C, right where Circuits begins to call a part hot to the touch. Whichever side of 60 it lands on, the report says so and it is no failure.
   */
  it("syringe pump: passes, and says that it drips and does not spray", async () => {
    const made = examples.pump(say);
    const report = await whole(made);
    expect(report.verdict).toBe("pass");
    expect(levels(report, "body")).toMatchObject({ "body.fit": "ok", "body.pressure": "ok", "body.spray": "ok" });
    // No battery, so no battery test. Nowhere to sit, so no room and no warmth.
    expect(Object.keys(levels(report, "circuit"))).toEqual(["circuit.work", "circuit.burn"]);
    expect(find(report, "circuit.work")).toMatchObject({ level: "ok" });
    // Nothing burns. The one thing the burn test may have to say is that the stepper is hot to the touch: over 60 °C, and no more than its sheet's 40 °C above the room.
    const burn = find(report, "circuit.burn")!;
    const said = (burn.notes ?? []).filter((note) => note.key.startsWith("circuit.burn.") && note.vars?.part !== undefined);
    const touch = said.filter((note) => note.key === "circuit.burn.touch");
    expect(said).toEqual(touch);
    expect(burn.level).toBe(touch.length ? "warn" : "ok");
    expect(burn.blame).toBeUndefined();
    for (const note of touch) {
      expect(note.vars!.part).toEqual({ part: made.project.links[0].mover });
      const hot = (note.vars!.now as { n: number }).n;
      expect(hot).toBeGreaterThan(60);
      expect(hot).toBeLessThanOrEqual(ROOM_C + SHEET_RISE_C);
    }
    expect(touch.length).toBeLessThanOrEqual(1);
    expect(Object.keys(levels(report, "together"))).toEqual(["link.m", "link.m.slow", "link.m.blocked", "weight", "power"]);

    const link = find(report, "link.m")!;
    expect(link).toMatchObject({ level: "ok", text: { key: "project.squeeze.ok" } });
    expect(figureOf(link, "n.needs")).toBeCloseTo(0.009375, 6);
    expect(figureOf(link, "n.gives")!).toBeGreaterThan(0.015);
    const slow = find(report, "link.m.slow")!;
    // A stepper goes as fast as its program steps it: its pace is the program's to change (round 9, E9-10). It read "circuit".
    expect(slow).toMatchObject({ level: "warn", blame: "code", text: { key: "project.squeeze.drips" } });
    expect(figureOf(slow, "n.flow")!).toBeGreaterThan(0.005);
    expect(figureOf(slow, "n.flow")!).toBeLessThan(0.02);
    // Hours: the 9.9 mL of the barrel at that flow.
    expect(figureOf(slow, "n.empties")! * 60).toBeGreaterThan(8);
    expect(figureOf(slow, "n.empties")! * 60).toBeLessThan(33);
    expect(find(report, "link.m.blocked")).toMatchObject({ level: "ok" });
    expect(find(report, "power")).toMatchObject({ level: "ok", text: { key: "project.power.plug" } });
    expect(figureOf(find(report, "weight"), "n.fluid")!).toBeGreaterThan(9);
    expect(figureOf(find(report, "weight"), "n.fluid")!).toBeLessThan(10.5);
  }, SLOW);
});

function key(id: string, locale: "en" | "es"): string {
  return (locale === "en" ? en : es)[id as keyof typeof en];
}
