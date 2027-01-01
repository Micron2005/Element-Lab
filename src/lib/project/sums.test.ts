import { beforeAll, describe, expect, it } from "vitest";
import { newDesign, newPart, newStep } from "../build/doc";
import { MATERIALS } from "../build/materials";
import type { Design } from "../build/types";
import { wire } from "../circuit/doc";
import type { Circuit, TestReport as CircuitReport } from "../circuit/types";
import { newProject } from "./clean";
import { hollowsOf } from "./hollows";
import { moversOf } from "./movers";
import { ROOM_C, SKIN_W, testProject } from "./run";
import { figureOf, find, passing, quick, realTools, wordsOf } from "./testing";
import type { Project, Tools } from "./types";

/** The sums of a whole project, each against a sum done by hand: what it weighs, whether the electronics go in, how warm they get, how long they run. */
let tools: Tools;
beforeAll(async () => { tools = quick(await realTools()); });

/** With plain spaces, where the app puts ones that do not break between a number and its unit. */
const plain = (words: string[]) => words.join(" ").replace(/\s/g, " ");
const sized = (sizes: Record<string, number>) => Object.fromEntries(Object.entries(sizes).map(([key, value]) => [key, String(value)]));
/** A box with walls and a floor 2 mm thick, with or without a lid on it. */
function boxed(length: number, width: number, height: number, lid = false): Design {
  const design = newDesign("Box");
  const box = newPart("Box", newStep("box", "mm", sized({ length, width, height, wall: 2, floor: 2 })));
  design.parts = lid ? [box, newPart("Lid", newStep("lid", "mm", sized({ length, width, thick: 2, lip: 4, inset: 2.2 })), { seat: { on: box.id, end: "top" } })] : [box];
  return design;
}
/** A board, a 9 V battery, a slide switch and a small motor. With no program, the switch alone runs the motor. */
const circuit = (): Circuit => wire("Motor", { u: ["uno"], p: ["nine"], s: ["switch"], m: ["motor"] }, ["p.plus s.1 u.vin", "s.2 m.1", "m.2 p.minus u.gnd"], []);
const joined = (design: Design, made: Circuit, sits: boolean): Project => ({ ...newProject("Sums"), body: design.id, circuit: made.id, sits: sits ? design.parts[0].id : null, links: [] });

describe("what a project weighs", () => {
  it("adds up the body by its volume and the electronics by what such parts weigh", async () => {
    const [design, made] = [boxed(100, 70, 45), circuit()];
    const report = await testProject(joined(design, made, false), design, made, tools);
    const weight = find(report, "weight")!;
    // The box: 100 x 70 x 45 outside, less the 96 x 66 x 43 inside it, is 42.552 cm³. In PETG at 1.27 g/cm³ that is 54.04 g.
    const body = ((100 * 70 * 45 - 96 * 66 * 43) / 1000) * MATERIALS.petg.density;
    expect(design.parts[0].material).toBe("petg");
    expect(body).toBeCloseTo(54.04, 2);
    // An Uno 25 g, a 9 V battery 45 g, a slide switch 0.5 g, a small motor 17 g.
    const electronics = 25 + 45 + 0.5 + 17;
    expect(weight).toMatchObject({ level: "ok", text: { key: "project.weight.ok" } });
    expect(figureOf(weight, "n.body")).toBeCloseTo(body, 3);
    expect(figureOf(weight, "n.electronics")).toBeCloseTo(electronics, 9);
    expect(figureOf(weight, "n.fluid")).toBe(0);
    expect(figureOf(weight, "n.total")).toBeCloseTo(body + electronics, 3);
    expect(plain(wordsOf(report, "mm", made).en)).toContain("It weighs about 142 g: 54 g of body, 87.5 g of electronics and 0 g of liquid.");
  });

  it("says what it could not count, and does not call the rest the whole", async () => {
    const [design, made] = [boxed(100, 70, 45), circuit()];
    design.parts[0] = { ...design.parts[0], material: "mix:gone" };
    const report = await testProject(joined(design, made, false), design, made, tools);
    expect(find(report, "weight")).toMatchObject({ level: "unknown", blame: "limit", text: { key: "project.weight.unsure", vars: { count: 1, names: "Box" } } });
    expect(figureOf(find(report, "weight"), "n.body")).toBe(0);
  });
});

describe("whether the electronics go into the body", () => {
  it("passes when everything goes in with room to spare, and says how much is taken", async () => {
    const [design, made] = [boxed(100, 70, 45), circuit()];
    const report = await testProject(joined(design, made, true), design, made, tools);
    const room = find(report, "room")!;
    // Inside 96 x 66 x 43. The board takes 68.6 x 53.4 x 15 and the battery 48.5 x 26.5 x 17.5: 28% of the room.
    const share = (68.6 * 53.4 * 15 + 48.5 * 26.5 * 17.5) / (96 * 66 * 43);
    expect(hollowsOf(design)[0]).toMatchObject({ shape: "box", inside: [96, 66, 43], closed: false });
    expect(room).toMatchObject({ level: "ok", text: { key: "project.room.ok" } });
    expect(figureOf(room, "n.used")).toBeCloseTo(100 * share, 6);
    // An open box: nothing is shut in, so nothing is said about warmth.
    expect(find(report, "warmth")).toBeUndefined();
  });

  it("fails, blaming the body, when the board cannot go in", async () => {
    const [design, made] = [boxed(60, 50, 30), circuit()];
    const report = await testProject(joined(design, made, true), design, made, tools);
    // Inside 56 x 46 x 28: an Uno is 68.6 mm long.
    expect(find(report, "room")).toMatchObject({ level: "fail", blame: "body", open: "build", text: { key: "project.room.no", vars: { thing: { part: "u" }, part: "Box" } } });
    expect(report.verdict).toBe("fail");
    expect(plain(wordsOf(report, "mm", made).en)).toContain("Arduino Uno does not go into Box, neither laid straight nor at a slant. It is 68.6 mm by 53.4 mm by 15 mm, and the room inside is 56 mm by 46 mm by 28 mm.");
  });

  it("warns when it all goes in but leaves no room for wires", async () => {
    const [design, made] = [boxed(74, 59, 35), circuit()];
    const report = await testProject(joined(design, made, true), design, made, tools);
    // Inside 70 x 55 x 33: the battery lies on the board (15 + 17.5 = 32.5 mm high), and together they take 61% of it.
    const room = find(report, "room")!;
    expect(room).toMatchObject({ level: "warn", blame: "body", text: { key: "project.room.tight" } });
    expect(figureOf(room, "n.used")).toBeCloseTo((100 * (68.6 * 53.4 * 15 + 48.5 * 26.5 * 17.5)) / (70 * 55 * 33), 6);
  });

  it("fails when each goes in by itself but the two do not go in together", async () => {
    const [design, made] = [boxed(75, 60, 24), circuit()];
    const report = await testProject(joined(design, made, true), design, made, tools);
    // Inside 71 x 56 x 22. Stacked they are 32.5 mm high. Side by side, the 68.6 mm board leaves 2.4 mm one way and 2.6 mm the other, and the battery is 17.5 mm at its thinnest.
    // This used to read "they go in, but it is tight" from the volumes alone: 89%.
    const room = find(report, "room")!;
    expect(room).toMatchObject({ level: "fail", blame: "body", open: "build", text: { key: "project.room.notTogether", vars: { count: 2 } } });
    expect(figureOf(room, "n.used")).toBeCloseTo((100 * (68.6 * 53.4 * 15 + 48.5 * 26.5 * 17.5)) / (71 * 56 * 22), 6);
    expect(report.verdict).toBe("fail");
  });

  it("fails, blaming the joining, when the part they sit in has no room inside", async () => {
    const design = boxed(100, 70, 45, true);
    const made = circuit();
    const report = await testProject({ ...joined(design, made, false), sits: design.parts[1].id }, design, made, tools);
    expect(find(report, "room")).toMatchObject({ level: "fail", blame: "joined", text: { key: "project.room.notHollow", vars: { part: "Lid" } } });
  });
});

describe("power and warmth", () => {
  it("takes the hours from the current the battery really gave, and the watts from the circuit as it ran", async () => {
    const [design, made] = [boxed(100, 70, 45, true), circuit()];
    const battery: CircuitReport = { ...passing, numbers: [{ label: { key: "circuit.battery.on" }, value: { key: "circuit.amount", vars: { n: { n: 0.2, u: "A" } } } }, { label: { key: "circuit.battery.hours" }, value: { key: "circuit.amount", vars: { n: { n: 2.5, u: "h" } } } }] };
    const followed: { watts?: number; heat?: number; amps?: number } = {};
    const report = await testProject(joined(design, made, true), design, made, {
      ...tools,
      circuitTest: async (_, id) => (id === "battery" ? battery : passing),
      follow: async (...args) => { const out = await tools.follow(...args); followed.watts = out.watts; followed.heat = Object.values(out.heat).reduce((sum, watts) => sum + watts, 0); followed.amps = out.drawn.p; return out; },
    });
    const power = find(report, "power")!;
    expect(power).toMatchObject({ level: "ok", text: { key: "project.power.battery" } });
    // A 9 V block holds 0.6 Ah at a trickle and less the harder it is drawn on: 0.6 / (1 + amps / 0.12). The battery test was made to say 2.5 h here, and that is not what is shown.
    const holds = 0.6 / (1 + followed.amps! / 0.12);
    expect(figureOf(power, "n.amps")).toBe(followed.amps);
    expect(figureOf(power, "n.store")).toBeCloseTo(holds, 9);
    expect(figureOf(power, "n.hours")).toBeCloseTo(holds / followed.amps!, 9);
    expect(power.notes!.find((note) => note.key === "project.power.note.alone")!.vars).toEqual({ hours: { n: 2.5, u: "h" } });
    // What the battery gives is volts times amps out of it, on average over the time it was followed: a 9 V battery running a small motor and a board.
    expect(followed.watts!).toBeGreaterThan(0.3);
    expect(followed.watts!).toBeLessThan(10 * followed.amps!);
    expect(followed.watts!).toBeGreaterThan(5 * followed.amps!);
    expect(figureOf(power, "n.watts")).toBe(Math.max(followed.watts!, followed.heat!));

    // Shut in a box with a lid on: all of that is taken to end as heat inside, and leaves through the skin of the box into still air.
    const warmth = find(report, "warmth")!;
    const watts = figureOf(power, "n.watts")!;
    const skin = (2 * (100 * 70 + 100 * 45 + 70 * 45)) / 1e6;
    expect(hollowsOf(design)[0]).toMatchObject({ closed: true, skin: skin * 1e6 });
    expect(warmth.text.vars).toMatchObject({ part: "Box", soft: MATERIALS.petg.softC });
    expect(warmth.text.vars!.low).toBeCloseTo(ROOM_C + watts / (SKIN_W[1] * skin), 9);
    expect(warmth.text.vars!.high).toBeCloseTo(ROOM_C + watts / (SKIN_W[0] * skin), 9);
    const high = warmth.text.vars!.high as number;
    expect(warmth.level).toBe(high > MATERIALS.petg.softC ? "fail" : high > MATERIALS.petg.softC - 10 ? "warn" : "ok");
    wordsOf(report, "mm", made);
  });

  it("fails, blaming the body, when a small shut box would get past where its material goes soft", async () => {
    // A power resistor across the battery, shut into a box the size of a matchbox.
    const heater = wire("Heater", { p: ["lithium", { cells: "2", ah: 2, most: 4 }], r: ["resistor", { ohms: 10 }] }, ["p.plus r.1", "r.2 p.minus"], []);
    // One made for 5 W: a small one would burn through at once.
    const made = { ...heater, parts: heater.parts.map((part) => (part.kind === "resistor" ? { ...part, options: { ...part.options, watts: "5" } } : part)) };
    const design = boxed(40, 30, 20, true);
    const report = await testProject(joined(design, made, true), design, made, tools);
    const warmth = find(report, "warmth")!;
    const watts = figureOf(warmth, "n.inside")!;
    // About 7 V across 10 Ω is about 5 W. Through 0.0052 m² of skin at 8 W/m²K that is far past 100 °C, and PETG goes soft at 68 °C.
    expect(watts).toBeGreaterThan(3);
    expect(watts).toBeLessThan(8);
    expect(warmth).toMatchObject({ level: "fail", blame: "body", open: "build", text: { key: "project.warm.fail" } });
    expect(warmth.text.vars!.low as number).toBeGreaterThan(MATERIALS.petg.softC);
    expect(report.verdict).toBe("fail");
  });

  it("says that it runs from a plug when it has no battery", async () => {
    const [design, made] = [boxed(100, 70, 45), wire("Plug", { b: ["bench", { volts: 5, most: 1 }], m: ["motor"] }, ["b.plus m.1", "m.2 b.minus"], [])];
    const report = await testProject(joined(design, made, false), design, made, tools);
    expect(find(report, "power")).toMatchObject({ level: "ok", text: { key: "project.power.plug" } });
    expect(figureOf(find(report, "power"), "n.watts")!).toBeGreaterThan(0);
    // A supply on the bench is not carried: only the motor counts.
    expect(figureOf(find(report, "weight"), "n.electronics")).toBe(17);
    expect(moversOf(made).map((mover) => [mover.id, mover.kind, mover.most])).toEqual([["m", "motor", null]]);
  });
});
