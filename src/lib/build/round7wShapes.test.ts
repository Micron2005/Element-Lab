import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { tr } from "../i18n";
import { newDesign, newPart, newStep } from "./doc";
import { describe as changesOf, setBoxWall, suggestFixes } from "./fix";
import { makeSay } from "./format";
import { flatEnd, type PressureReport } from "./pressure";
import { resolveDesign } from "./resolve";
import { buildDesign, placed, trackShapes, type Kernel } from "./shape";
import { runTest } from "./tests";
import type { Design, Join, Msg, Part, Step } from "./types";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

const al: Partial<Part> = { material: "aluminium", making: "cut" };
const says = { en: makeSay((key, vars) => tr("en", key as Parameters<typeof tr>[1], vars), "en-US", "mm"), es: makeSay((key, vars) => tr("es", key as Parameters<typeof tr>[1], vars), "es", "mm") };
/** Bore 68, so a part 67.93 across slides in it. The tube is 110 long. */
const cylinder = (floor: string) => newPart("Cylinder", newStep("tube", "mm", { outside: "80", wall: "6", length: "110", floor }), al);
const cup = (more: Partial<Part>, sizes: Record<string, string> = {}) => newPart("Piston", newStep("tube", "mm", { outside: "67.93", wall: "4", length: "44", floor: "8", ...sizes }), { ...al, ...more });
/** A round bar lies along its own x: turned upright, its middle line is half its width to one side, and `z` is the middle of its length. */
const upright = (name: string, across: number, long: number, z: number, more: Partial<Part> = {}) =>
  newPart(name, newStep("bar", "mm", { length: String(long), width: String(across), height: String(across) }, { shape: "round" }), { ...al, at: [String(-across / 2), "0", String(z)], turn: ["0", "90", "0"], ...more });
const post = (z: string, sizes: Record<string, string> = {}, more: Partial<Part> = {}) => newPart("Post", newStep("cone", "mm", { across: "67.93", top: "67.93", height: "44", ...sizes }), { ...al, at: ["0", "0", z], ...more });
const cap = (on: Part) => newPart("Cap", newStep("cap", "mm", { fits: "67.8", flange: "80", thick: "10", plug: "10", wall: "5" }), { ...al, seat: { on: on.id, end: "top" } });
const under = (parts: Part[], bar = 30, joins: Join[] = []): Design => {
  const design = { ...newDesign("p"), parts, joins };
  design.tests.pressure = { part: parts[0].id, bar, margin: 2, staysOn: false };
  return design;
};
const pressed = (design: Design) => runTest(design, "pressure") as PressureReport;
const ends = (report: PressureReport) => report.vessel?.ends.map((end) => `${end.where} ${end.kind}`);
const BORE = Math.PI * 34 ** 2;
const HOLLOW = Math.PI * 29.965 ** 2;
/** Both languages say it, in one short text with every number filled in. */
const told = (text: Msg): string => {
  for (const say of [says.en, says.es]) {
    expect(say(text)).not.toMatch(/[{}]|NaN|undefined/);
    expect(say(text).length).toBeLessThanOrEqual(220);
  }
  // Without the spaces that keep a number and its unit on one line.
  return says.en(text).replace(/\u00a0|\u202f/g, " ");
};

describe("a piston that sticks out of the tube (W8)", () => {
  it("with only a little of it inside is not taken as one, and the reason is said", () => {
    // Its closed face is 2 mm inside the top of the tube, and 42 mm of it are outside.
    const piston = cup({ at: ["0", "0", "108"] });
    const report = pressed(under([cylinder("10"), piston]));
    expect(report.verdict).toBe("unknown");
    expect(report.blame).toBe("limit");
    expect(report.headline.key).toBe("build.vessel.pistonShallow");
    expect(report.findings[0].part).toBe(piston.id);
    expect(report.headline.vars).toMatchObject({ inside: { mm: expect.closeTo(2, 6) }, need: { mm: expect.closeTo(17, 6) } });
    expect(told(report.headline)).toContain("Only 2 mm of the piston is inside the tube");
    expect(says.es(report.headline).replace(/\u00a0|\u202f/g, " ")).toContain("Solo 2 mm del pistón");
    // The same from below, in a tube with a cap on it: 4 mm inside.
    const [body, low] = [cylinder("0"), cup({ at: ["0", "0", "4"], turn: ["180", "0", "0"] })];
    const lid = cap(body);
    const below = pressed(under([body, lid, low], 30, [{ id: "j", a: body.id, b: lid.id, kind: "screwed", glue: "epoxy" }]));
    expect([below.verdict, below.headline.key, below.findings[0].part]).toEqual(["unknown", "build.vessel.pistonShallow", low.id]);
  });
  it("needs a quarter of the tube's inside width in it, and all of it inside is taken as drawn however short", () => {
    // 17 mm of 68. With that much inside it is a piston, and the room is what is in front of its face.
    const enough = pressed(under([cylinder("10"), cup({ at: ["0", "0", "93"] })]));
    expect([enough.verdict, ends(enough)]).toEqual(["pass", ["top piston", "bottom floor"]]);
    expect(enough.vessel!.volumeMl * 1000).toBeCloseTo(BORE * 83, 3);
    expect(pressed(under([cylinder("10"), cup({ at: ["0", "0", "93.5"] })])).headline.key).toBe("build.vessel.pistonShallow");
    // A long bar pushed 20 mm into the tube, like the plunger of a syringe.
    expect(ends(pressed(under([cylinder("10"), upright("Plunger", 67.93, 200, 190)])))).toEqual(["top piston", "bottom floor"]);
    expect(pressed(under([cylinder("10"), upright("Plunger", 67.93, 200, 200)])).headline.key).toBe("build.vessel.pistonShallow");
    // A disc 5 mm thick, all of it in the tube, and the same disc half out of it.
    expect(ends(pressed(under([cylinder("10"), upright("Disc", 67.93, 5, 60)])))).toEqual(["top piston", "bottom floor"]);
    expect(pressed(under([cylinder("10"), upright("Disc", 67.93, 5, 110)])).headline.key).toBe("build.vessel.pistonShallow");
  });
  it("a cup open to the room must have its whole hollow in the tube, where the tube backs its wall", () => {
    // Open side down, rim at 106: its hollow reaches to 142, far out of a tube 110 long.
    const out = cup({ at: ["0", "0", "150"], turn: ["180", "0", "0"] });
    const report = pressed(under([cylinder("10"), out]));
    expect([report.verdict, report.blame, report.headline.key, report.findings[0].part]).toEqual(["unknown", "limit", "build.vessel.pistonHollowOut", out.id]);
    expect(told(report.headline)).toContain("reaches out of the tube");
    // With the inside of its closed end just at the top of the tube it is a piston, and its hollow is part of the room.
    const inside = pressed(under([cylinder("10"), cup({ at: ["0", "0", "118"], turn: ["180", "0", "0"] })]));
    expect([inside.verdict, ends(inside)]).toEqual(["pass", ["top piston", "bottom floor"]]);
    expect(inside.vessel!.volumeMl * 1000).toBeCloseTo(BORE * 64 + HOLLOW * 36, 3);
    expect(pressed(under([cylinder("10"), cup({ at: ["0", "0", "118.1"], turn: ["180", "0", "0"] })])).headline.key).toBe("build.vessel.pistonHollowOut");
  });
});

describe("what stands in a tube like a piston (W5)", () => {
  it("a cone as wide at the top as at the bottom is a round bar, and is worked out as one", () => {
    const [standing, turned, bar] = [post("20"), post("64", {}, { turn: ["180", "0", "0"] }), upright("Plunger", 67.93, 44, 42)];
    const reports = [standing, turned, bar].map((piston) => pressed(under([cylinder("10"), piston])));
    for (const [n, report] of reports.entries()) {
      expect([report.verdict, ends(report)]).toEqual(["pass", ["top piston", "bottom floor"]]);
      expect(report.vessel!.volumeMl * 1000).toBeCloseTo(BORE * 10, 3);
      expect(report.vessel!.ends[0].place[2]).toBeCloseTo(20, 6);
      // A plate held at its rim, at 3 MPa, as thick as the bar is long.
      expect(report.findings.find((item) => item.id === "face" && item.part === [standing, turned, bar][n].id)!.text.vars!.stress).toBeCloseTo(3 * flatEnd(33.965, 44), 9);
    }
  });
  it("leaves the room that the real shape leaves", () => {
    const free = trackShapes(k);
    try {
      for (const piston of [post("20"), post("64", {}, { turn: ["180", "0", "0"] })]) {
        const design = under([cylinder("10"), piston]);
        const resolved = resolveDesign(design);
        const built = buildDesign(k, resolved);
        const [, slider] = resolved.parts.map((part) => placed(built.get(part.id)!.shape, part.pose));
        const room = k.Manifold.cylinder(10, 34, 34, 384).translate([0, 0, 10]).subtract(slider).volume();
        expect(pressed(design).vessel!.volumeMl * 1000 / room).toBeGreaterThan(0.997);
        expect(pressed(design).vessel!.volumeMl * 1000 / room).toBeLessThan(1.001);
      }
    } finally { free(); }
  });
  it("too thin, such a cone gets taller away from the room, whichever way up it stands", () => {
    for (const piston of [post("40.5", { height: "3" }), post("43.5", { height: "3" }, { turn: ["180", "0", "0"] })]) {
      const design = under([cylinder("12"), piston], 52);
      const report = pressed(design);
      expect(report.verdict).toBe("fail");
      const fix = suggestFixes(design, "pressure", report).find((item) => item.id === "stronger")!;
      const after = pressed(fix.design);
      expect(after.verdict).toBe("pass");
      // Its face on the room stays at 40.5, so the room is as large as it was.
      expect(after.vessel!.ends[0].place[2]).toBeCloseTo(40.5, 4);
      expect(after.vessel!.volumeMl).toBeCloseTo(report.vessel!.volumeMl, 6);
      const now = resolveDesign(fix.design).parts[1].steps[0].v;
      expect(now.height).toBeGreaterThan(3);
      expect(now.top).toBe(now.across);
      // Only the one standing on its head has to be moved for that.
      expect(fix.changes.filter((item) => item.key === "build.fix.moved").map((item) => (item.vars!.by as { mm: number }).mm)).toEqual(piston.turn[0] === "180" ? [expect.closeTo(now.height - 3, 4)] : []);
    }
  });
  const spun = (points: [number, number][]): Step => ({ ...newStep("drawn", "mm", {}, { made: "spun" }), outline: points.map(([x, y]) => ({ x, y, r: 0 })) });
  const grooved = (): Part => { const part = cup({ at: ["0", "0", "20"] }); part.steps.push({ ...newStep("ring", "mm", { outside: "70", inside: "62", height: "3" }), op: "cut", at: ["0", "0", "20"] }); return part; };
  const withRod = (): Part => { const part = cup({ at: ["0", "0", "20"] }); part.steps.push({ ...newStep("cone", "mm", { across: "16", top: "16", height: "120" }), at: ["0", "0", "8"] }); return part; };
  const strangers: [name: string, part: () => Part][] = [
    ["a cone that gets narrower", () => post("20", { top: "40" })],
    ["a drawn shape, spun", () => newPart("Drawn", spun([[0, 0], [33.965, 0], [33.965, 30], [20, 44], [0, 44]]), { ...al, at: ["0", "0", "20"] })],
    ["a drawn shape, pulled up", () => newPart("Drawn", { ...newStep("drawn", "mm", { height: "30" }, { made: "pulled" }), outline: Array.from({ length: 4 }, (_, n) => ({ x: n === 0 || n === 3 ? -33.965 : 33.965, y: n < 2 ? -33.965 : 33.965, r: 33.965 })) }, { ...al, at: ["0", "0", "20"] })],
    ["a ball", () => newPart("Ball", newStep("ball", "mm", { across: "67.93" }), { ...al, at: ["0", "0", "20"] })],
    ["a cup with a groove cut round it", grooved],
    ["a cup with a rod added to it", withRod],
  ];
  it.each(strangers)("%s is not called a piston, and the end is not called open either: the app says it cannot tell", (_, make) => {
    const part = make();
    const design = under([cylinder("10"), part]);
    expect(resolveDesign(design).parts[1].errors).toEqual({});
    const report = pressed(design);
    expect([report.verdict, report.blame, report.headline.key, report.findings[0].part]).toEqual(["unknown", "limit", "build.vessel.oddPiston", part.id]);
    expect(told(report.headline)).toContain("fills the tube like a piston");
    // Nothing is offered that would only hide it.
    expect(suggestFixes(design, "pressure", report)).toEqual([]);
  });
  it("what leaves a way through, is too narrow, or stands beside the middle line leaves the end open as before", () => {
    const open = (part: Part) => pressed(under([cylinder("10"), part])).headline.key;
    expect(open(newPart("Sleeve", newStep("tube", "mm", { outside: "67.93", wall: "4", length: "44", floor: "0" }), { ...al, at: ["0", "0", "20"] }))).toBe("build.vessel.openTop");
    expect(open(newPart("Washer", newStep("ring", "mm", { outside: "67.93", inside: "20", height: "5" }), { ...al, at: ["0", "0", "20"] }))).toBe("build.vessel.openTop");
    expect(open(post("20", { across: "60", top: "60" }))).toBe("build.vessel.openTop");
    expect(open(post("20", { top: "40" }, { at: ["1", "0", "20"] }))).toBe("build.vessel.openTop");
    expect(open(post("120", { top: "40" }))).toBe("build.vessel.openTop");
    // With a cap on the tube the end is closed, whatever else stands in it.
    const body = cylinder("10");
    const lid = cap(body);
    const capped = pressed(under([body, lid, post("20", { top: "40" })], 30, [{ id: "j", a: body.id, b: lid.id, kind: "screwed", glue: "epoxy" }]));
    expect(ends(capped)).toEqual(["top closure", "bottom floor"]);
  });
});

describe("a thicker floor lifts all that stands on it (W6)", () => {
  const moves = (before: Design, after: Design) => resolveDesign(after).parts.map((part, n) => part.pose.t.map((to, i) => to - resolveDesign(before).parts[n].pose.t[i]));
  it("in a tube: the piston, the rod on it, a second piston and a loose thing, but nothing outside it", () => {
    // The piston's face is 5.6 above a floor 4 thick. The rod stands on the piston and comes out of the tube.
    const body = cylinder("4");
    const parts = [body, cup({ at: ["0", "0", "9.6"] }, { floor: "7" }), upright("Rod", 20, 120, 113.6), cup({ at: ["0", "0", "60"] }, { outside: "67.9", length: "30" }),
      newPart("Pin", newStep("bar", "mm", { length: "5", width: "5", height: "9" }), { ...al, at: ["20", "0", "53.6"] }),
      newPart("Foot", newStep("bar", "mm", { length: "30", width: "30", height: "20" }), { ...al, at: ["70", "0", "0"] }),
      upright("Follower", 10, 30, 140)];
    const design = under(parts, 52);
    design.names = [{ name: "high", value: "140" }];
    design.parts[6].at = ["-5", "0", "high"];
    const report = pressed(design);
    expect([report.verdict, report.findings.find((item) => item.level === "fail")?.id]).toEqual(["fail", "floor"]);
    const fix = suggestFixes(design, "pressure", report).find((item) => item.id === "stronger")!;
    const after = pressed(fix.design);
    expect(after.verdict).toBe("pass");
    expect(after.vessel!.volumeMl).toBeCloseTo(report.vessel!.volumeMl, 6);
    const more = resolveDesign(fix.design).parts[0].steps[0].v.floor - 4;
    expect(more).toBeGreaterThan(1);
    expect(moves(design, fix.design)).toEqual([[0, 0, 0], ...[1, 2, 3, 4].map(() => [0, 0, expect.closeTo(more, 4)]), [0, 0, 0], [0, 0, 0]]);
    // Each one that was moved is told of, and what has its own sum is left as it was written.
    expect(fix.changes.filter((item) => item.key === "build.fix.moved").map((item) => (item.vars!.part as Msg).vars!.text)).toEqual(["Piston", "Rod", "Piston", "Pin"]);
    expect(fix.design.parts[6].at).toEqual(["-5", "0", "high"]);
  });
  it("in a box whose floor has the wall's name: a part lying in it and the posts added to it, but not a hole through its floor or its side", () => {
    const step = (kind: Step["kind"], sizes: Record<string, string>, at: Step["at"], more: Partial<Step> = {}, options: Record<string, string> = {}): Step => ({ ...newStep(kind, "mm", sizes, options), at, ...more });
    const box = newPart("Box", newStep("box", "mm", { length: "100", width: "60", height: "40", wall: "t", floor: "t" }), { material: "pla" });
    box.steps.push(
      step("bar", { length: "6", width: "6", height: "5" }, ["30", "15", "2"]),
      step("bar", { length: "6", width: "6", height: "5" }, ["-30", "-15", "t"]),
      // Sunk a little into the floor so that the two become one piece.
      step("bar", { length: "6", width: "6", height: "5.5" }, ["30", "-15", "1.5"]),
      step("hole", { across: "3", depth: "4" }, ["30", "15", "6"], { op: "cut" }, { along: "z" }),
      step("hole", { across: "4", depth: "20" }, ["0", "0", "0"], { op: "cut" }, { along: "z" }),
      step("hole", { across: "8", depth: "10" }, ["50", "0", "20"], { op: "cut" }, { along: "x" }),
    );
    const board = newPart("Board", newStep("plate", "mm", { length: "80", width: "40", thick: "1.6" }), { material: "pla", at: ["0", "0", "7"] });
    const beside = newPart("Stand", newStep("bar", "mm", { length: "20", width: "20", height: "30" }), { material: "pla", at: ["80", "0", "0"] });
    const design: Design = { ...newDesign("b"), parts: [box, board, beside], names: [{ name: "t", value: "2" }] };
    const next = setBoxWall(design, box.id, resolveDesign(design).parts[0].steps[0], 4);
    const [was, now] = [resolveDesign(design).parts, resolveDesign(next).parts];
    expect([now[0].steps[0].v.floor, now[0].steps[0].v.height, now[0].steps[0].v.length, now[0].steps[0].v.width]).toEqual([4, 42, 104, 64]);
    // The board lies 5 above the floor as before, and what stands beside the box stays.
    expect(now[1].pose.t).toEqual([0, 0, 9]);
    expect(now[2].pose.t).toEqual(was[2].pose.t);
    // The posts stand on the floor, the hole in one of them is as high in it, and the holes through the floor and the side are where they were.
    expect(now[0].steps.slice(1).map((item) => item.pose.t[2])).toEqual([4, 4, 3.5, 8, 0, 20]);
    expect(next.parts[0].steps[2].at).toEqual(["-30", "-15", "t"]);
    const said = changesOf(design, next, "build.fix.lifted");
    expect(said.filter((item) => item.key === "build.fix.lifted").map((item) => [(item.vars!.part as Msg).vars!.text, (item.vars!.by as { mm: number }).mm])).toEqual([["Board", 2]]);
    expect(said.filter((item) => item.key === "build.fix.stepLifted")).toHaveLength(3);
    for (const item of said) told(item);
    expect(told(said.find((item) => item.key === "build.fix.lifted")!)).toBe("Board: moved up 2 mm with the floor, so it stands in the room as before");
  });
});


describe("a tank and a cut that is hollow or drawn (W7)", () => {
  const cut = (kind: Step["kind"], sizes: Record<string, string>, at: Step["at"], options: Record<string, string> = {}, turn: Step["turn"] = ["0", "0", "0"]): Step => ({ ...newStep(kind, "mm", sizes, options), op: "cut", at, turn });
  const drawn = (points: [number, number][], sizes: Record<string, string>, at: Step["at"], options: Record<string, string> = {}, turn: Step["turn"] = ["0", "0", "0"]): Step =>
    ({ ...cut("drawn", sizes, at, { made: "pulled", ...options }, turn), outline: points.map(([x, y]) => ({ x, y, r: 0 })) });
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
  /** An L with arms 10 wide: its corner is at zero, and the middle of the space it takes is not in it. */
  const ell = (long: number): [number, number][] => [[0, 0], [long, 0], [long, 10], [10, 10], [10, long], [0, long]];
  const box = (r0: number, r1: number, z0: number, z1: number): [number, number][] => [[r0, z0], [r1, z0], [r1, z1], [r0, z1]];
  const cases: [name: string, ends: string, step: Step, open: boolean][] = [
    // Round the tank without touching it: nothing is cut, so it is as closed as before.
    ["a ring round the tank", "flat", cut("ring", { outside: "90", inside: "70", height: "20" }, ["0", "0", "40"]), false],
    ["a ring with soft edges round the tank", "domed", cut("ring", { outside: "90", inside: "70", height: "20", edge: "3" }, ["0", "0", "40"]), false],
    ["a tube round the tank", "flat", cut("tube", { outside: "90", wall: "5", length: "50", floor: "0" }, ["0", "0", "25"]), false],
    ["a box round the tank, its floor under it", "flat", cut("box", { length: "90", width: "90", height: "130", wall: "5", floor: "5" }, ["0", "0", "-10"]), false],
    ["a ring that only makes a groove in the wall", "flat", cut("ring", { outside: "62", inside: "56", height: "20" }, ["0", "0", "40"]), false],
    ["a tube that runs inside the wall from end to end", "flat", cut("tube", { outside: "58", wall: "3", length: "100", floor: "0" }, ["0", "0", "0"]), false],
    // The same shapes where their wall or floor does go through.
    ["a tube round the tank whose floor goes through it", "flat", cut("tube", { outside: "90", wall: "5", length: "50", floor: "4" }, ["0", "0", "25"]), true],
    ["a box round the tank whose floor goes through it", "flat", cut("box", { length: "90", width: "90", height: "40", wall: "5", floor: "5" }, ["0", "0", "30"]), true],
    ["a ring through the top", "flat", cut("ring", { outside: "56", inside: "44", height: "20" }, ["0", "0", "90"]), true],
    ["a ring as deep as the wall and a little more", "flat", cut("ring", { outside: "62", inside: "49", height: "20" }, ["0", "0", "40"]), true],
    ["a small tube through the side", "flat", cut("tube", { outside: "12", wall: "2", length: "20", floor: "0" }, ["20", "0", "50"], {}, ["0", "90", "0"]), true],
    // Drawn: the real shape counts, not the middle of the space it takes.
    ["a drawn L whose one arm comes in through the wall", "flat", drawn(ell(40), { height: "20" }, ["-5", "-62", "40"]), true],
    ["the same L a little further off", "flat", drawn(ell(40), { height: "20" }, ["-5", "-66", "40"]), false],
    ["a drawn L round a corner of the tank without touching it", "flat", drawn(ell(80), { height: "20" }, ["-45", "-45", "40"]), false],
    ["a drawn L with soft edges, standing on the top, not deep enough", "flat", drawn(ell(40), { height: "20", edge: "3" }, ["-5", "-5", "95.5"], { edges: "bevel" }), false],
    ["the same a little deeper", "flat", drawn(ell(40), { height: "20", edge: "3" }, ["-5", "-5", "94"], { edges: "bevel" }), true],
    ["a drawn bar that turns into the tank as it rises", "flat", drawn([[-3, -30], [3, -30], [3, 0], [-3, 0]], { height: "60", twist: "90" }, ["-50", "0", "20"]), true],
    ["the same turning the other way", "flat", drawn([[-3, -30], [3, -30], [3, 0], [-3, 0]], { height: "60", twist: "-90" }, ["-50", "0", "20"]), false],
    ["a spun groove round the tank without touching it", "flat", drawn(box(40, 50, 0, 10), {}, ["0", "0", "45"], { made: "spun" }), false],
    ["a spun groove that only goes into the wall", "domed", drawn(box(27, 50, 0, 10), {}, ["0", "0", "45"], { made: "spun" }), false],
    ["a spun groove that goes through the wall", "flat", drawn(box(24, 50, 0, 10), {}, ["0", "0", "45"], { made: "spun" }), true],
    ["a spun groove a quarter of the way round, beside the tank, that reaches in at its end", "flat", drawn(box(20, 30, 0, 10), { round: "90" }, ["-44", "0", "45"], { made: "spun" }), true],
    ["the same turned away", "flat", drawn(box(20, 30, 0, 10), { round: "90" }, ["-44", "0", "45"], { made: "spun" }, ["0", "0", "180"]), false],
  ];
  it.each(cases)("%s", (_, ends, step, open) => {
    const design = tank(ends, step);
    expect(resolveDesign(design).parts[0].errors).toEqual({});
    expect(reallyOpen(design)).toBe(open);
    // An opening as wide as the room is as easy to reach into as a cup, and then nothing is said.
    if (open) expect(said(design)).not.toContain("closed");
    else expect(said(design)).toEqual(["closed"]);
  });
});
