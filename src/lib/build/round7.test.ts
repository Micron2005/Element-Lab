import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { newDesign, newPart, newStep } from "./doc";
import { describe as changesOf, setBoxWall, suggestFixes } from "./fix";
import { flatEnd, type PressureReport } from "./pressure";
import { resolveDesign } from "./resolve";
import { buildDesign, placed, trackShapes, type Kernel } from "./shape";
import { starter } from "./starters";
import { runTest } from "./tests";
import type { Design, Join, Part, Step } from "./types";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

const al: Partial<Part> = { material: "aluminium", making: "cut" };
/** Bore 68, so a part 67.93 across slides in it. */
const cylinder = (floor: string) => newPart("Cylinder", newStep("tube", "mm", { outside: "80", wall: "6", length: "110", floor }), al);
const cup = (more: Partial<Part>, sizes: Record<string, string> = {}) => newPart("Piston", newStep("tube", "mm", { outside: "67.93", wall: "4", length: "44", floor: "8", ...sizes }), { ...al, ...more });
/** A round bar lies along its own x and stands on its own zero: turned upright, its middle line is half its width to one side. */
const plunger = (z: string, sizes: Record<string, string> = {}, more: Partial<Part> = {}) =>
  newPart("Plunger", newStep("bar", "mm", { length: "44", width: "67.93", height: "67.93", ...sizes }, { shape: "round" }), { ...al, at: ["-33.965", "0", z], turn: ["0", "90", "0"], ...more });
const under = (parts: Part[], bar = 30, joins: Join[] = []): Design => {
  const design = { ...newDesign("p"), parts, joins };
  design.tests.pressure = { part: parts[0].id, bar, margin: 2, staysOn: false };
  return design;
};
const pressed = (design: Design) => runTest(design, "pressure") as PressureReport;
const BORE = Math.PI * 34 ** 2;
const HOLLOW = Math.PI * 29.965 ** 2;

describe("a piston in a tube (X2)", () => {
  it("is a cup either way up, or a solid round bar, and the face on the room is what the pressure is worked out on", () => {
    const down = under([cylinder("10"), cup({ at: ["0", "0", "20"] })]);
    const up = under([cylinder("10"), cup({ at: ["0", "0", "64"], turn: ["180", "0", "0"] })]);
    const solid = under([cylinder("10"), plunger("42")]);
    const reports = [down, up, solid].map(pressed);
    for (const report of reports) {
      expect(report.verdict).toBe("pass");
      expect(report.vessel!.ends.map((end) => `${end.where} ${end.kind}`)).toEqual(["top piston", "bottom floor"]);
    }
    // The room is the bore from the floor to the piston. A cup with its open side down adds its own hollow.
    expect(reports.map((report) => report.vessel!.volumeMl * 1000)).toEqual([BORE * 10, BORE * 10 + HOLLOW * 36, BORE * 10].map((mm3) => expect.closeTo(mm3, 3)));
    // Where the pressure meets the closed face.
    expect(reports.map((report) => report.vessel!.ends[0].place[2])).toEqual([20, 56, 20].map((z) => expect.closeTo(z, 6)));
    const stress = (n: number, id: string) => reports[n].findings.find((item) => item.id === id && item.part === [down, up, solid][n].parts[1].id)!.text.vars!.stress;
    // A plate held at its rim, at 3 MPa: the closed face of the cup across its hollow, and the whole bar, as thick as it is long.
    expect(stress(0, "floor")).toBeCloseTo(3 * flatEnd(29.965, 8), 9);
    expect(stress(1, "floor")).toBeCloseTo(3 * flatEnd(29.965, 8), 9);
    expect(stress(2, "face")).toBeCloseTo(3 * flatEnd(33.965, 44), 9);
    expect(reports[2].findings.some((item) => item.id === "joint")).toBe(false);
  });
  it("leaves the room that the real shapes leave", () => {
    const free = trackShapes(k);
    try {
      for (const [piston, top] of [[cup({ at: ["0", "0", "64"], turn: ["180", "0", "0"] }), 56], [cup({ at: ["0", "0", "20"] }), 20], [plunger("42"), 20]] as const) {
        const design = under([cylinder("10"), piston]);
        const resolved = resolveDesign(design);
        const built = buildDesign(k, resolved);
        const [, slider] = resolved.parts.map((part) => placed(built.get(part.id)!.shape, part.pose));
        // The bore from the floor up to the closed face, less what the piston takes of it.
        const room = k.Manifold.cylinder(top - 10, 34, 34, 384).translate([0, 0, 10]).subtract(slider).volume();
        expect(pressed(design).vessel!.volumeMl * 1000 / room).toBeGreaterThan(0.997);
        expect(pressed(design).vessel!.volumeMl * 1000 / room).toBeLessThan(1.001);
      }
    } finally { free(); }
  });
  it("closes the bottom of an open tube too, either way up, under a cap", () => {
    const parts = (piston: Part): [Part[], Join[]] => {
      const body = cylinder("0");
      const cap = newPart("Cap", newStep("cap", "mm", { fits: "67.8", flange: "80", thick: "10", plug: "10", wall: "5" }), { ...al, seat: { on: body.id, end: "top" } });
      return [[body, cap, piston], [{ id: "j", a: body.id, b: cap.id, kind: "screwed", glue: "epoxy" }]];
    };
    const rooms = [cup({ at: ["0", "0", "60"], turn: ["180", "0", "0"] }), cup({ at: ["0", "0", "16"] }), plunger("38")].map((piston) => {
      const [all, joins] = parts(piston);
      const report = pressed(under(all, 30, joins));
      expect(report.verdict).toBe("pass");
      expect(report.vessel!.ends.map((end) => `${end.where} ${end.kind}`)).toEqual(["top closure", "bottom piston"]);
      return report.vessel!.volumeMl;
    });
    // All three have their top at 60. The cup with its open side up adds its hollow.
    expect(rooms[2]).toBeCloseTo(rooms[0], 6);
    expect((rooms[1] - rooms[0]) * 1000).toBeCloseTo(HOLLOW * 36, 3);
  });
  it("still has to be round, in the middle, as wide as the bore and off the floor", () => {
    const open = (piston: Part) => pressed(under([cylinder("10"), piston])).headline.key;
    // Turned upright but not moved to the middle line, it stands half in the wall.
    expect(open(plunger("42", {}, { at: ["0", "0", "42"] }))).toBe("build.vessel.openTop");
    expect(open(plunger("42", { height: "67" }))).toBe("build.vessel.openTop");
    expect(open(plunger("42", { width: "60", height: "60" }, { at: ["-30", "0", "42"] }))).toBe("build.vessel.openTop");
    expect(open(newPart("Block", newStep("bar", "mm", { length: "44", width: "48", height: "48" }), { ...al, at: ["-24", "0", "42"], turn: ["0", "90", "0"] }))).toBe("build.vessel.openTop");
    expect(open(cup({ at: ["1", "0", "20"] }))).toBe("build.vessel.openTop");
    // With its closed face on the floor there is no room left. With its open side there, its hollow is the room.
    expect(open(cup({ at: ["0", "0", "10"] }))).toBe("build.vessel.openTop");
    expect(pressed(under([cylinder("10"), cup({ at: ["0", "0", "54"], turn: ["180", "0", "0"] })])).vessel!.volumeMl * 1000).toBeCloseTo(HOLLOW * 36, 3);
  });
  it("closes one end only: a tube open at both ends needs two", () => {
    expect(pressed(under([cylinder("0"), cup({ at: ["0", "0", "20"] })])).headline.key).toBe("build.vessel.openBottom");
    const [high, low] = [cup({ at: ["0", "0", "70"] }), cup({ at: ["0", "0", "40"], turn: ["180", "0", "0"] })];
    for (const pair of [[high, low], [low, high]]) {
      const report = pressed(under([cylinder("0"), ...pair]));
      expect(report.vessel!.ends.map((end) => `${end.where} ${end.kind} ${end.part.id === high.id ? "high" : "low"}`)).toEqual(["top piston high", "bottom piston low"]);
      expect(report.vessel!.volumeMl * 1000).toBeCloseTo(BORE * 30, 3);
    }
    // With a floor, the room ends at the lowest of two.
    const stacked = pressed(under([cylinder("10"), cup({ at: ["0", "0", "66"] }, { length: "30" }), cup({ at: ["0", "0", "20"] }, { length: "30" })]));
    expect(stacked.vessel!.volumeMl * 1000).toBeCloseTo(BORE * 10, 3);
  });
});

describe("a stronger cylinder keeps the room in front of its piston (X3)", () => {
  const room = (design: Design) => pressed(design).vessel!.volumeMl;
  const stronger = (design: Design) => {
    const report = pressed(design);
    expect(report.verdict).toBe("fail");
    const fix = suggestFixes(design, "pressure", report).find((item) => item.id === "stronger")!;
    expect(pressed(fix.design).verdict).toBe("pass");
    // Sizes are written back to five places, which in inches is a tenth of a thousandth of a millimetre.
    expect(room(fix.design) * 1000).toBeCloseTo(room(design) * 1000, 0);
    return fix;
  };
  const moved = (fix: { changes: { key: string; vars?: Record<string, unknown> }[] }) => fix.changes.filter((item) => item.key === "build.fix.moved").map((item) => (item.vars!.by as { mm: number }).mm);
  it.each(["mm", "in"] as const)("when the floor gets thicker under a piston placed by a plain number, in %s", (unit) => {
    const size = (mm: number) => String(mm / (unit === "in" ? 25.4 : 1));
    const body = newPart("Cylinder", newStep("tube", unit, { outside: size(80), wall: size(6), length: size(110), floor: size(4) }), al);
    const piston = newPart("Piston", newStep("tube", unit, { outside: size(67.93), wall: size(4), length: size(44), floor: size(7) }), { ...al, at: ["0", "0", size(9.6)] });
    const design: Design = { ...under([body, piston], 52), unit };
    expect(room(design)).toBeCloseTo(20.337, 3);
    const fix = stronger(design);
    const [tube, slider] = resolveDesign(fix.design).parts;
    expect(tube.steps[0].v.floor).toBeGreaterThan(4);
    // It stands as far above the floor as it did, and that it was moved is said.
    expect(slider.pose.t[2] - tube.steps[0].v.floor).toBeCloseTo(5.6, 3);
    expect(moved(fix)).toEqual([expect.closeTo(tube.steps[0].v.floor - 4, 3)]);
    expect(fix.changes.filter((item) => item.key === "build.fix.size")).toHaveLength(2);
  });
  it("says nothing of a piston whose place follows the floor by its own sum", () => {
    const design = under([cylinder("4"), cup({ at: ["0", "0", "9.6"] }, { floor: "7" })], 52);
    design.names = [{ name: "head", value: "4" }];
    design.parts[0].steps[0].sizes.floor = "head";
    design.parts[1].at = ["0", "0", "head + 5.6"];
    const fix = stronger(design);
    expect(moved(fix)).toEqual([]);
    expect(fix.design.parts[1].at).toEqual(["0", "0", "head + 5.6"]);
  });
  it("when the piston itself is too thin: a cup with its open side to the room, and a solid one, get thicker away from the room", () => {
    const thinCup = stronger(under([cylinder("12"), cup({ at: ["0", "0", "64"], turn: ["180", "0", "0"] }, { floor: "3" })], 52));
    const cupNow = resolveDesign(thinCup.design).parts[1];
    // Its rim stays at 20 and its hollow stays 41 deep.
    expect(cupNow.pose.t[2] - cupNow.steps[0].v.length).toBeCloseTo(20, 4);
    expect(cupNow.steps[0].v.length - cupNow.steps[0].v.floor).toBeCloseTo(41, 4);
    expect(moved(thinCup)).toEqual([expect.closeTo(cupNow.steps[0].v.floor - 3, 4)]);
    const disc = stronger(under([cylinder("12"), plunger("42", { length: "3" })], 52));
    const discNow = resolveDesign(disc.design).parts[1];
    // Its face on the room stays at 40.5.
    expect(discNow.pose.t[2] - discNow.steps[0].v.length / 2).toBeCloseTo(40.5, 4);
    expect(moved(disc)).toEqual([expect.closeTo((discNow.steps[0].v.length - 3) / 2, 4)]);
  });
});

describe("a tank cut open by the edge of a cut (X4)", () => {
  const cut = (kind: Step["kind"], sizes: Record<string, string>, at: Step["at"], options: Record<string, string> = {}, turn: Step["turn"] = ["0", "0", "0"]): Step => ({ ...newStep(kind, "mm", sizes, options), op: "cut", at, turn });
  /** Outside 60, wall 5, length 100: the room is 25 from the middle line, from 5 to 95 up. */
  const tank = (ends: string, step: Step): Design => {
    const part = newPart("Tank", newStep("tank", "mm", { outside: "60", wall: "5", length: "100" }, { ends }), al);
    part.steps.push(step);
    return { ...newDesign("t"), parts: [part] };
  };
  const said = (design: Design) => runTest(design, "make").findings.map((item) => item.id).filter((id) => ["closed", "narrowIn"].includes(id));
  /** On the real shape: with the tank taken out of a big block, the room is a piece of its own only while it is closed. */
  const reallyOpen = (design: Design): boolean => {
    const free = trackShapes(k);
    try {
      const resolved = resolveDesign(design);
      const pieces = k.Manifold.cube([400, 400, 400], true).subtract(buildDesign(k, resolved).get(design.parts[0].id)!.shape).decompose();
      const air = pieces.filter((piece) => piece.volume() > 0.5).length;
      pieces.forEach((piece) => piece.delete());
      return air === 1;
    } finally { free(); }
  };
  const cases: [name: string, ends: string, step: Step, open: boolean][] = [
    // The three that were called closed all round.
    ["a hole 10 across along x, 26 off the middle line", "flat", cut("hole", { across: "10", depth: "80" }, ["0", "26", "50"], { along: "x" }), true],
    ["a bar cut 40 x 40 x 20 at a corner", "flat", cut("bar", { length: "40", width: "40", height: "20" }, ["30", "30", "40"]), true],
    ["a hole 6 across along x, high in a dome", "domed", cut("hole", { across: "6", depth: "100" }, ["0", "0", "96"], { along: "x" }), true],
    // The same a little further out, where they stay in the wall.
    ["a hole 10 across along x, 30.1 off the middle line", "flat", cut("hole", { across: "10", depth: "80" }, ["0", "30.1", "50"], { along: "x" }), false],
    ["a hole 6 across along y, higher in a dome", "domed", cut("hole", { across: "6", depth: "100" }, ["0", "0", "98.1"], { along: "y" }), false],
    ["a bar cut at a corner, with that corner rounded away", "flat", cut("plate", { length: "24.64", width: "16.44", thick: "8.22", corners: "4" }, ["-23.45", "29.78", "9.86"]), false],
    // Edges of other shapes.
    ["a hole whose rim reaches the corner of the room slantwise", "flat", cut("hole", { across: "8", depth: "80" }, ["0", "27.7", "97.7"], { along: "x" }), true],
    ["the same a little further off", "flat", cut("hole", { across: "8", depth: "80" }, ["0", "28", "98"], { along: "x" }), false],
    ["a ball that reaches in slantwise", "flat", cut("ball", { across: "20" }, ["24", "24", "40"]), true],
    ["a ball that only dents the wall", "flat", cut("ball", { across: "20" }, ["27", "27", "40"]), false],
    ["a round bar standing beside the room", "flat", cut("bar", { length: "40", width: "20", height: "20" }, ["24.9", "0", "50"], { shape: "round" }, ["0", "90", "0"]), true],
    ["the same a little further off", "flat", cut("bar", { length: "40", width: "20", height: "20" }, ["25.1", "0", "50"], { shape: "round" }, ["0", "90", "0"]), false],
    ["a three-sided cut whose flat side leans into the room", "domed", cut("polygon", { sides: "3", across: "16.81", height: "26.34" }, ["11.63", "-17.76", "6.28"], {}, ["0", "220.46", "292.21"]), true],
    ["a six-sided cut with a corner towards the room", "flat", cut("polygon", { sides: "6", across: "20", height: "30" }, ["35.1", "0", "40"], {}, ["0", "0", "30"]), true],
    ["a cone lying down whose wide rim reaches in", "flat", cut("cone", { across: "30", top: "4", height: "30" }, ["24.9", "0", "35"], {}, ["0", "90", "0"]), true],
    ["the same a little further off", "flat", cut("cone", { across: "30", top: "4", height: "30" }, ["25.1", "0", "35"], {}, ["0", "90", "0"]), false],
    ["a screw hole too short to come through, whose head room does not either", "flat", cut("screwhole", { across: "4", depth: "4.8", head: "8" }, ["0", "0", "100"], { along: "z" }), false],
    ["a screw hole that comes through", "flat", cut("screwhole", { across: "4", depth: "5.2", head: "8" }, ["0", "0", "100"], { along: "z" }), true],
    // Those that were right before.
    ["a hole through the wall", "flat", cut("hole", { across: "6", depth: "20" }, ["28", "0", "50"], { along: "x" }), true],
    ["a blind hole in the wall", "flat", cut("hole", { across: "6", depth: "6" }, ["29", "0", "50"], { along: "x" }), false],
    ["a hole along the wall", "flat", cut("hole", { across: "3", depth: "200" }, ["27.5", "0", "50"], { along: "z" }), false],
    ["a slanted hole through the top", "flat", cut("hole", { across: "5", depth: "40" }, ["0", "0", "95"], { along: "z" }, ["0", "45", "0"]), true],
    ["a hole turned to run along the wall", "flat", cut("hole", { across: "5", depth: "80" }, ["28", "0", "50"], { along: "x" }, ["0", "0", "90"]), false],
    ["a ball through the wall", "flat", cut("ball", { across: "14" }, ["27.5", "0", "50"]), true],
    ["a bar cut from inside that does not come out", "flat", cut("bar", { length: "20", width: "20", height: "20" }, ["15", "0", "40"]), false],
    ["a hole in the top of a dome", "domed", cut("hole", { across: "4", depth: "20" }, ["0", "0", "100"], { along: "z" }), true],
    ["a blind hole in the top of a dome", "domed", cut("hole", { across: "4", depth: "4" }, ["0", "0", "100"], { along: "z" }), false],
    ["a slot through the wall", "flat", cut("plate", { length: "30", width: "8", thick: "3" }, ["20", "0", "50"]), true],
    ["a hole across the whole tank", "domed", cut("hole", { across: "8", depth: "200" }, ["0", "0", "50"], { along: "y" }), true],
    ["a cone through the end", "flat", cut("cone", { across: "30", top: "0", height: "12" }, ["0", "0", "92"]), true],
  ];
  it.each(cases)("%s", (_, ends, step, open) => {
    const design = tank(ends, step);
    expect(reallyOpen(design)).toBe(open);
    expect(said(design)).toEqual([open ? "narrowIn" : "closed"]);
  });
});

describe("a box whose floor has the same name as its wall (X5)", () => {
  it("gets taller by as much as its floor gets thicker, so it stays as deep inside, and says so", () => {
    const design = starter("box", (key) => key.split(".").at(-1)!);
    const [box] = resolveDesign(design).parts;
    const next = setBoxWall(design, box.id, box.steps[0], 5.5);
    const [now, lid] = resolveDesign(next).parts.map((part) => part.steps[0].v);
    expect([now.wall, now.floor, now.length, now.width, now.height]).toEqual([5.5, 5.5, 87, 57, 33.5]);
    expect(now.height - now.floor).toBe(box.steps[0].v.height - box.steps[0].v.floor);
    expect([lid.length, lid.width]).toEqual([87, 57]);
    expect(runTest(next, "fit").findings.filter((item) => item.level === "fail")).toEqual([]);
    const told = changesOf(design, next).map((item) => `${(item.vars!.what as { key: string }).key} ${(item.vars!.from as { mm: number }).mm} ${(item.vars!.to as { mm: number }).mm}`);
    expect(told).toContain("build.size.height 30 33.5");
    expect(told).toContain("build.size.floor 2 5.5");
  });
  it("stays as tall when its floor is a number of its own", () => {
    const box = newPart("Box", newStep("box", "mm", { length: "80", width: "50", height: "30", wall: "2", floor: "2" }), { material: "petg" });
    const design: Design = { ...newDesign("b"), parts: [box] };
    const { v } = resolveDesign(setBoxWall(design, box.id, resolveDesign(design).parts[0].steps[0], 4)).parts[0].steps[0];
    expect([v.wall, v.floor, v.height]).toEqual([4, 2, 30]);
  });
});
