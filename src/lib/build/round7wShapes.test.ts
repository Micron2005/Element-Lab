import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { tr } from "../i18n";
import { newDesign, newPart, newStep } from "./doc";
import { describe as changesOf, setBoxHeight, setBoxWall, setWall, suggestFixes } from "./fix";
import { makeSay } from "./format";
import { flatEnd, type PressureReport } from "./pressure";
import { resolveDesign } from "./resolve";
import { drawnWay, sideOf, unsureCuts } from "./making";
import { buildDesign, cutOpens, placed, trackShapes, type Kernel } from "./shape";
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

describe("a thicker floor keeps a cut through it, and a taller container takes up what lies on it (W12)", () => {
  const step = (kind: Step["kind"], sizes: Record<string, string>, at: Step["at"], more: Partial<Step> = {}, options: Record<string, string> = {}): Step => ({ ...newStep(kind, "mm", sizes, options), at, ...more });
  const cutOut = (kind: Step["kind"], sizes: Record<string, string>, at: Step["at"], options: Record<string, string> = {}) => step(kind, sizes, at, { op: "cut" }, options);
  /** On the real shape: nothing of the first part is left on a thin line straight up from under it to this height. */
  const clear = (design: Design, x: number, y: number, to: number): boolean => {
    const free = trackShapes(k);
    try {
      const shape = buildDesign(k, resolveDesign(design)).get(design.parts[0].id)!.shape;
      return k.Manifold.cylinder(to + 1, 0.05, 0.05, 12).translate([x, y, -1]).intersect(shape).volume() < 1e-9;
    } finally { free(); }
  };
  const lines = (said: Msg[], key: string) => said.filter((item) => item.key === key).map((item) => [(item.vars!.part as Msg).vars!.text, (item.vars!.what as Msg | undefined)?.key.replace("build.kind.", ""), (item.vars!.by as { mm: number } | undefined)?.mm]);

  it("in a box: a hole, a slot and a screw hole through the floor are made longer, and a ball that cannot be is told of", () => {
    const box = newPart("Box", newStep("box", "mm", { length: "100", width: "60", height: "40", wall: "t", floor: "t" }), { material: "pla" });
    box.steps.push(
      // From 1 under the box to 1 above its floor.
      cutOut("hole", { across: "3", depth: "4" }, ["20", "10", "1"], { along: "z" }),
      // Long enough for any floor: left alone.
      cutOut("hole", { across: "4", depth: "20" }, ["0", "0", "0"], { along: "z" }),
      cutOut("bar", { length: "10", width: "4", height: "3" }, ["-20", "0", "-0.5"]),
      // Drilled from inside the box, its head on the floor.
      cutOut("screwhole", { across: "3", depth: "3", head: "5" }, ["-20", "-15", "2.5"], { along: "z" }),
      cutOut("ball", { across: "5" }, ["30", "-15", "-2"]),
      // Only a dent from below.
      cutOut("hole", { across: "3", depth: "2" }, ["-30", "15", "0"], { along: "z" }),
    );
    const design: Design = { ...newDesign("b"), parts: [box], names: [{ name: "t", value: "2" }] };
    const through: [number, number][] = [[20, 10], [0, 0], [-20, 0], [-20, -15], [30, -15]];
    expect(through.map(([x, y]) => clear(design, x, y, 2.2))).toEqual([true, true, true, true, true]);
    expect(clear(design, -30, 15, 2.2)).toBe(false);

    const next = setBoxWall(design, box.id, resolveDesign(design).parts[0].steps[0], 4);
    const now = resolveDesign(next).parts[0].steps;
    expect(now[0].v.floor).toBe(4);
    // Each is as far under the box as it was, and as far above the floor.
    expect([now[1].v.depth, now[1].pose.t[2]]).toEqual([6, 2]);
    expect([now[2].v.depth, now[2].pose.t[2]]).toEqual([20, 0]);
    expect([now[3].v.height, now[3].pose.t[2], now[3].v.length, now[3].v.width]).toEqual([5, -0.5, 10, 4]);
    expect([now[4].v.depth, now[4].pose.t[2], now[4].v.across, now[4].v.head]).toEqual([5, 4.5, 3, 5]);
    expect([now[5].v.across, now[5].pose.t[2]]).toEqual([5, -2]);
    expect([now[6].v.depth, now[6].pose.t[2]]).toEqual([2, 0]);
    // On the real shape they go through the thicker floor, all but the ball.
    expect(through.map(([x, y]) => clear(next, x, y, 4.2))).toEqual([true, true, true, true, false]);

    const said = changesOf(design, next, "build.fix.lifted");
    expect(lines(said, "build.fix.through")).toEqual([["Box", "hole", expect.closeTo(2, 6)], ["Box", "bar", expect.closeTo(2, 6)], ["Box", "screwhole", expect.closeTo(2, 6)]]);
    expect(lines(said, "build.fix.notThrough")).toEqual([["Box", "ball", undefined]]);
    // Told once each, in words: no bare size line for them, and none said to stand in the room.
    expect(said.filter((item) => item.key === "build.fix.stepLifted")).toHaveLength(0);
    expect(said.filter((item) => item.key === "build.fix.size").map((item) => (item.vars!.what as Msg).key)).toEqual(["length", "width", "height", "wall", "floor"].map((key) => expect.stringContaining(key)));
    for (const item of said) told(item);
    expect(told(said.find((item) => item.key === "build.fix.through")!)).toBe("Box, Hole: this cut is made 2 mm longer, so it still goes through the thicker floor");
    expect(told(said.find((item) => item.key === "build.fix.notThrough")!)).toContain("The app could not make it longer by itself");
  });

  it("in a tube whose floor has the wall's name: the hole through its floor is made longer", () => {
    const tube = newPart("Pot", newStep("tube", "mm", { outside: "40", wall: "t", length: "50", floor: "t" }), { material: "pla" });
    tube.steps.push(cutOut("hole", { across: "4", depth: "5" }, ["5", "0", "1.5"], { along: "z" }), cutOut("hole", { across: "3", depth: "8" }, ["20", "0", "30"], { along: "x" }));
    const design: Design = { ...newDesign("p"), parts: [tube], names: [{ name: "t", value: "3" }] };
    expect(clear(design, 5, 0, 3.2)).toBe(true);
    const next = setWall(design, tube.id, resolveDesign(design).parts[0].steps[0], 5);
    const now = resolveDesign(next).parts[0].steps;
    expect([now[0].v.floor, now[0].v.length, now[0].v.outside]).toEqual([5, 52, 44]);
    expect([now[1].v.depth, now[1].pose.t[2]]).toEqual([7, 2.5]);
    expect(clear(next, 5, 0, 5.2)).toBe(true);
    // The hole in its side is where it was.
    expect([now[2].v.depth, now[2].pose.t]).toEqual([8, [20, 0, 30]]);
    expect(lines(changesOf(design, next, "build.fix.lifted"), "build.fix.through")).toEqual([["Pot", "hole", expect.closeTo(2, 6)]]);
  });

  it("a box made taller: a lid and a handle put on it by plain numbers go up with its top edge, and so does what was added to or cut into that edge", () => {
    const box = newPart("Box", newStep("box", "mm", { length: "100", width: "60", height: "high", wall: "2", floor: "2" }), { material: "pla" });
    box.steps.push(step("bar", { length: "4", width: "10", height: "5" }, ["-49", "0", "40"]), cutOut("bar", { length: "10", width: "6", height: "6" }, ["50", "0", "37"]), step("bar", { length: "6", width: "6", height: "5" }, ["30", "15", "2"]));
    const lid = newPart("Lid", newStep("lid", "mm", { length: "100", width: "60", thick: "2", lip: "5", inset: "2.3" }), { material: "pla", at: ["0", "0", "40"] });
    const handle = newPart("Handle", newStep("bar", "mm", { length: "120", width: "10", height: "8" }), { material: "pla", at: ["0", "20", "40"] });
    const board = newPart("Board", newStep("plate", "mm", { length: "80", width: "40", thick: "1.6" }), { material: "pla", at: ["0", "0", "7"] });
    const beside = newPart("Stand", newStep("bar", "mm", { length: "20", width: "20", height: "40" }), { material: "pla", at: ["80", "0", "0"] });
    const above = newPart("Lamp", newStep("bar", "mm", { length: "20", width: "20", height: "5" }), { material: "pla", at: ["0", "0", "90"] });
    const follows = newPart("Sign", newStep("plate", "mm", { length: "30", width: "20", thick: "2" }), { material: "pla", at: ["30", "-15", "high"] });
    const design: Design = { ...newDesign("b"), parts: [box, lid, handle, board, beside, above, follows], names: [{ name: "high", value: "40" }] };
    const next = setBoxHeight(design, box.id, resolveDesign(design).parts[0].steps[0], 46);
    const [was, now] = [resolveDesign(design).parts, resolveDesign(next).parts];
    expect(now[0].steps[0].v.height).toBe(46);
    expect(now.map((part, n) => part.pose.t[2] - was[n].pose.t[2])).toEqual([0, 6, 6, 0, 0, 0, 6]);
    // The post on the edge and the notch in it are where they were on it. The post on the floor stays.
    expect(now[0].steps.slice(1).map((item) => item.pose.t[2])).toEqual([46, 43, 2]);
    // What follows the height by its own sum is left as it was written, and is not told of.
    expect(next.parts[6].at).toEqual(["30", "-15", "high"]);
    expect(next.names).toEqual([{ name: "high", value: "46" }]);
    const said = changesOf(design, next, "build.fix.lifted");
    expect(lines(said, "build.fix.onTop")).toEqual([["Lid", undefined, 6], ["Handle", undefined, 6]]);
    expect(lines(said, "build.fix.stepOnTop")).toEqual([["Box", "bar", 6], ["Box", "bar", 6]]);
    expect(said.filter((item) => ["build.fix.lifted", "build.fix.moved", "build.fix.stepLifted"].includes(item.key))).toHaveLength(0);
    for (const item of said) told(item);
    expect(told(said.find((item) => item.key === "build.fix.onTop")!)).toBe("Lid: moved up 6 mm with the top edge, so it lies on it as before");
    expect(says.es(said.find((item) => item.key === "build.fix.onTop")!).replace(/\u00a0|\u202f/g, " ")).toBe("Lid: sube 6 mm con el borde de arriba, para seguir apoyándose en él como antes");
  });

  it("a box whose floor has the wall's name: the lid put on it goes up as far as the box got taller, the board in it as far as the floor", () => {
    const box = newPart("Box", newStep("box", "mm", { length: "100", width: "60", height: "40", wall: "t", floor: "t" }), { material: "pla" });
    const lid = newPart("Lid", newStep("plate", "mm", { length: "100", width: "60", thick: "3" }), { material: "pla", at: ["0", "0", "40"] });
    const board = newPart("Board", newStep("plate", "mm", { length: "80", width: "40", thick: "1.6" }), { material: "pla", at: ["0", "0", "7"] });
    const design: Design = { ...newDesign("b"), parts: [box, lid, board], names: [{ name: "t", value: "2" }] };
    const next = setBoxWall(design, box.id, resolveDesign(design).parts[0].steps[0], 5);
    expect(resolveDesign(next).parts.map((part) => part.pose.t[2])).toEqual([0, 43, 10]);
    const said = changesOf(design, next, "build.fix.lifted");
    expect(lines(said, "build.fix.onTop")).toEqual([["Lid", undefined, 3]]);
    expect(lines(said, "build.fix.lifted")).toEqual([["Board", undefined, 3]]);
  });

  it("a tube under pressure whose floor gets thicker: the collar lying on its top goes up with it, and the fix passes", () => {
    const body = cylinder("4");
    const collar = newPart("Collar", newStep("ring", "mm", { outside: "80", inside: "40", height: "6" }), { ...al, at: ["0", "0", "110"] });
    const above = newPart("Stop", newStep("bar", "mm", { length: "30", width: "30", height: "5" }), { ...al, at: ["0", "0", "300"] });
    const design = under([body, cup({ at: ["0", "0", "9.6"] }, { floor: "7" }), upright("Rod", 20, 120, 113.6), collar, above], 52);
    const report = pressed(design);
    expect([report.verdict, report.findings.find((item) => item.level === "fail")?.id]).toEqual(["fail", "floor"]);
    const fix = suggestFixes(design, "pressure", report).find((item) => item.id === "stronger")!;
    expect(pressed(fix.design).verdict).toBe("pass");
    const [was, now] = [resolveDesign(design).parts, resolveDesign(fix.design).parts];
    const more = now[0].steps[0].v.floor - 4;
    expect(more).toBeGreaterThan(1);
    expect(now[0].steps[0].v.length).toBeCloseTo(110 + more, 6);
    expect(now.map((part, n) => part.pose.t[2] - was[n].pose.t[2])).toEqual([0, ...[1, 2, 3].map(() => expect.closeTo(more, 4)), 0]);
    expect(lines(fix.changes, "build.fix.onTop")).toEqual([["Collar", undefined, expect.closeTo(more, 4)]]);
    expect(fix.changes.filter((item) => item.key === "build.fix.moved").map((item) => (item.vars!.part as Msg).vars!.text)).toEqual(["Piston", "Rod"]);
  });
});

describe("a tank and a cut of a kind the making test does not follow (W13)", () => {
  const cut = (kind: Step["kind"], sizes: Record<string, string>, at: Step["at"], options: Record<string, string> = {}, turn: Step["turn"] = ["0", "0", "0"], more: Partial<Step> = {}): Step => ({ ...newStep(kind, "mm", sizes, options), op: "cut", at, turn, ...more });
  /** Outside 60, wall 5, length 100: the room is 25 from the middle line, from 5 to 95 up. */
  const tank = (ends: string, ...steps: Step[]): Design => {
    const part = newPart("Tank", newStep("tank", "mm", { outside: "60", wall: "5", length: "100" }, { ends }), al);
    part.steps.push(...steps);
    return { ...newDesign("t"), parts: [part] };
  };
  const about = ["closed", "narrowIn", "cutUnsure"];
  const said = (design: Design, opens?: Record<string, boolean>) => runTest(design, "make", null, undefined, undefined, undefined, opens).findings.map((item) => item.id).filter((id) => about.includes(id));
  /** On the real shape: with the tank taken out of a big block, the room is a piece of its own only while it is closed. */
  const reallyOpen = (design: Design): boolean => {
    const free = trackShapes(k);
    try {
      const built = buildDesign(k, resolveDesign(design)).get(design.parts[0].id)!;
      expect(built.errors).toEqual({});
      const pieces = k.Manifold.cube([400, 400, 400], true).subtract(built.shape).decompose();
      const air = pieces.filter((piece) => piece.volume() > 1e-4).length;
      return air === 1;
    } finally { free(); }
  };
  const cases: [name: string, step: Step][] = [
    // A ring of round wire.
    ["donut standing in the wall", cut("donut", { outside: "40", thick: "6" }, ["30", "0", "30"], {}, ["90", "0", "0"])],
    ["donut round the tank that only makes a groove", cut("donut", { outside: "66", thick: "4" }, ["0", "0", "50"])],
    ["donut round the tank that cuts it in two", cut("donut", { outside: "66", thick: "12" }, ["0", "0", "50"])],
    ["donut far from the tank's wall, in its end", cut("donut", { outside: "20", thick: "3" }, ["0", "0", "98"])],
    ["thread across the wall", cut("thread", { across: "8", pitch: "1.25", length: "40", play: "0.2" }, ["10", "0", "50"], {}, ["0", "90", "0"])],
    ["thread a little way into the end", cut("thread", { across: "8", pitch: "1.25", length: "20", play: "0.2" }, ["0", "0", "97"])],
    ["thread through the end", cut("thread", { across: "8", pitch: "1.25", length: "20", play: "0.2" }, ["0", "0", "90"])],
    ["gear through the end", cut("gear", { teeth: "20", tooth: "2", thick: "8", bore: "5", slant: "0", play: "0.1" }, ["0", "0", "94"], { side: "out" })],
    ["gear that dents the end", cut("gear", { teeth: "20", tooth: "2", thick: "8", bore: "5", slant: "0", play: "0.1" }, ["0", "0", "97"], { side: "out" })],
    ["gear beside the tank, into its side", cut("gear", { teeth: "20", tooth: "2", thick: "8", bore: "5", slant: "0", play: "0.1" }, ["46", "0", "50"], { side: "out" })],
    ["ring gear inside, into the wall from the room", cut("gear", { teeth: "20", tooth: "2", thick: "8", rim: "5", slant: "0", play: "0.1" }, ["0", "0", "46"], { side: "in" })],
    ["ring gear wider than the tank, which cuts it in two", cut("gear", { teeth: "20", tooth: "2", thick: "8", rim: "8", slant: "0", play: "0.1" }, ["0", "0", "46"], { side: "in" })],
    ["spring across the wall", cut("spring", { outside: "20", wire: "3", length: "40", turns: "4" }, ["10", "0", "50"], {}, ["0", "90", "0"])],
    ["spring round the tank that only makes a groove", cut("spring", { outside: "64", wire: "3", length: "40", turns: "4" }, ["0", "0", "30"])],
    ["spring round the tank, its wire as thick as the wall and more", cut("spring", { outside: "66", wire: "9", length: "40", turns: "2" }, ["0", "0", "30"])],
    ["letters through the end", cut("text", { tall: "12", deep: "8" }, ["0", "0", "101"], { weight: "bold" }, ["0", "0", "0"], { text: "OK" })],
    ["letters scratched into the end", cut("text", { tall: "12", deep: "2" }, ["0", "0", "100"], { weight: "bold" }, ["0", "0", "0"], { text: "OK" })],
    ["letters through the side", cut("text", { tall: "12", deep: "9" }, ["32", "0", "50"], { weight: "normal" }, ["0", "90", "0"], { text: "I.I" })],
    ["letters deep in the side, not through it", cut("text", { tall: "12", deep: "6" }, ["32", "0", "50"], { weight: "normal" }, ["0", "90", "0"], { text: "I.I" })],
    ["bracket with its arm through the side", cut("bracket", { arm: "60", height: "50", width: "25", thick: "5", corner: "4", screw: "0" }, ["0", "0", "50"])],
    ["bracket whose empty corner is where the wall is", cut("bracket", { arm: "20", height: "20", width: "10", thick: "2", corner: "0", screw: "0" }, ["27", "0", "97"], {}, ["0", "180", "0"])],
    ["bracket laid on the end, a little way in", cut("bracket", { arm: "30", height: "10", width: "20", thick: "3", corner: "0", screw: "0" }, ["-15", "0", "98"])],
  ];
  const seen = { open: new Set<string>(), shut: new Set<string>(), asked: new Set<string>() };
  it.each(cases)("%s: the real shape is asked, and without it nothing is claimed", (_name, step) => {
    for (const ends of ["flat", "domed"]) {
      const design = tank(ends, step);
      const real = reallyOpen(design);
      const steps = resolveDesign(design).parts[0].steps;
      const unsure = unsureCuts(steps, steps[0]);
      (real ? seen.open : seen.shut).add(step.kind);
      if (!unsure.length) {
        // The space it takes does not reach both the room and the open, so it cannot have gone through: that needs no real shape.
        expect(real, ends).toBe(false);
        expect(said(design), ends).toEqual(["closed"]);
        continue;
      }
      seen.asked.add(step.kind);
      // Without the real shape: not known. Never "closed" for a tank that is open, and never a way in that is not there.
      const blind = runTest(design, "make");
      expect(said(design), ends).toEqual(["cutUnsure"]);
      expect(blind.verdict, ends).toBe("unknown");
      expect(told(blind.headline)).toContain("the app cannot tell here whether the cut of this kind");
      // With it: the one cut alone says what the whole part says.
      const free = trackShapes(k);
      let fact: boolean;
      try { fact = cutOpens(k, steps[0], unsure[0]); } finally { free(); }
      expect(fact, ends).toBe(real);
      // Through: a thread is as wide as it is across. A ring, a spring, letters, a gear or a bracket leave a way in of a width the app does not name.
      const known = runTest(design, "make", null, undefined, undefined, undefined, { [step.id]: fact });
      const ids = known.findings.map((item) => item.id).filter((id) => [...about, "cutWidth"].includes(id));
      expect(ids, ends).toEqual(!real ? ["closed"] : step.kind === "thread" ? ["narrowIn"] : ["cutWidth"]);
      expect(known.verdict, ends).toBe(!real || step.kind === "thread" ? "fail" : "unknown");
      if (real && step.kind !== "thread") expect(told(known.headline)).toContain("How wide the way in is, the app cannot tell");
    }
  });
  it("covers every kind outside the list, each of them both open and shut on the real shape", () => {
    const kinds = ["donut", "thread", "gear", "spring", "text", "bracket"];
    expect([...seen.asked].sort()).toEqual([...kinds].sort());
    expect([...seen.open].sort()).toEqual([...kinds].sort());
    expect([...seen.shut].sort()).toEqual([...kinds].sort());
  });
  it("a cut that is not known does not hide one that is: a wide enough hole settles it, a narrow one does not", () => {
    const spring = cut("spring", { outside: "64", wire: "3", length: "40", turns: "4" }, ["0", "0", "30"]);
    const hole = (across: string) => cut("hole", { across, depth: "20" }, ["0", "0", "100"], { along: "z" });
    // As wide as the room: open whatever the spring does.
    expect(said(tank("flat", spring, hole("50")))).toEqual([]);
    // Narrower: the spring might be the wider way in, so neither a width nor "closed" is said until the real shape answers.
    expect(said(tank("flat", spring, hole("10")))).toEqual(["cutUnsure"]);
    expect(said(tank("flat", spring, hole("10")), { [spring.id]: false })).toEqual(["narrowIn"]);
    // Through, of a width that is not known: then "opens only 10 wide" cannot be said either.
    expect(runTest(tank("flat", spring, hole("10")), "make", null, undefined, undefined, undefined, { [spring.id]: true }).findings.map((item) => item.id).filter((id) => [...about, "cutWidth"].includes(id))).toEqual(["cutWidth"]);
    expect(said(tank("flat", spring, hole("50")), { [spring.id]: true })).toEqual([]);
  });
  it("a printed tank: what is not known is a thing to take care of, as a closed one would be, and never a refusal", () => {
    const thread = cut("thread", { across: "8", pitch: "1.25", length: "40", play: "0.2" }, ["10", "0", "50"], {}, ["0", "90", "0"]);
    const design = tank("flat", thread);
    design.parts[0] = { ...design.parts[0], material: "petg", making: "printed" };
    const blind = runTest(design, "make");
    expect(blind.findings.filter((item) => ["trapped", "narrowOut", "cutUnsure"].includes(item.id)).map((item) => [item.id, item.level])).toEqual([["cutUnsure", "warn"]]);
    expect(blind.verdict).toBe("pass");
    // Told by the real shape that it goes through: an opening 8 wide, which may be too narrow to get the support plastic out.
    const known = runTest(design, "make", null, undefined, undefined, undefined, { [thread.id]: true });
    expect(known.findings.filter((item) => ["trapped", "narrowOut", "cutUnsure"].includes(item.id)).map((item) => [item.id, item.level])).toEqual([["narrowOut", "warn"]]);
    expect((known.findings.find((item) => item.id === "narrowOut")!.text.vars as { size: { mm: number } }).size.mm).toBe(8);
  });
  it("another part that is cut away: the real shape says whether it goes through, and how wide is not claimed", () => {
    const punch = (z: string) => newPart("Punch", newStep("bar", "mm", { length: "10", width: "10", height: "30" }), { ...al, at: ["0", "0", z] });
    for (const [z, open] of [["85", true], ["97", false], ["96.5", false], ["94", true]] as const) {
      const other = punch(z);
      const step: Step = { ...newStep("part", "mm", {}, { part: other.id }), op: "cut" };
      const design = tank("flat", step);
      design.parts.push(other);
      expect(reallyOpen(design), z).toBe(open);
      // Without the real shape nothing is claimed: not "closed", and not a width of nothing.
      expect(said(design), z).toEqual(["cutUnsure"]);
      expect(runTest(design, "make").findings.some((item) => item.id === "narrowIn"), z).toBe(false);
      const free = trackShapes(k);
      let fact: boolean;
      try {
        const resolved = resolveDesign(design);
        fact = cutOpens(k, resolved.parts[0].steps[0], resolved.parts[0].steps[1], resolved, buildDesign(k, resolved), resolved.parts[0]);
      } finally { free(); }
      expect(fact, z).toBe(open);
      const known = runTest(design, "make", null, undefined, undefined, undefined, { [step.id]: fact });
      expect(known.findings.map((item) => item.id).filter((id) => [...about, "cutWidth"].includes(id)), z).toEqual(open ? ["cutWidth"] : ["closed"]);
      if (open) expect(told(known.findings.find((item) => item.id === "cutWidth")!.text)).toContain("How wide the way in is, the app cannot tell");
    }
  });
});

describe("how wide a drawn cut is, against the real shape (W13)", () => {
  const drawn = (points: [number, number][], sizes: Record<string, string>, options: Record<string, string> = {}): Step =>
    ({ ...newStep("drawn", "mm", sizes, { made: "pulled", ...options }), outline: points.map(([x, y]) => ({ x, y, r: 0 })) });
  /** The real shape of a drawn step, and whether a round thing fits in it: a bar of this width standing at a spot, or a ball. */
  const fits = (step: Step, width: number, at: [number, number], way: "bar" | "ball", from = 0, to?: number): boolean => {
    const free = trackShapes(k);
    try {
      const design: Design = { ...newDesign("d"), parts: [newPart("Shape", { ...step, op: "add" }, al)] };
      const resolved = resolveDesign(design);
      const built = buildDesign(k, resolved).get(design.parts[0].id)!;
      expect(built.errors).toEqual({});
      const spun = step.options.made === "spun";
      const tall = to ?? (spun ? Math.max(...step.outline!.map((p) => p.y)) : resolved.parts[0].steps[0].v.height);
      const probe = way === "ball" ? k.Manifold.sphere(width / 2, 96).translate([at[0], 0, at[1]])
        : k.Manifold.cylinder(tall - from - 0.02, width / 2, width / 2, 96).translate(spun ? [0, 0, from + 0.01] : [at[0], at[1], from + 0.01]);
      return probe.subtract(built.shape).volume() < probe.volume() * 1e-6;
    } finally { free(); }
  };
  const ell: [number, number][] = [[0, 0], [40, 0], [40, 10], [10, 10], [10, 40], [0, 40]];
  const pulled: [name: string, step: Step, width: number][] = [
    // At its elbow a circle touches both outer sides and the inner corner.
    ["an L with arms 10 wide and 40 long", drawn(ell, { height: "20" }), 20 * (2 - Math.SQRT2)],
    ["a slot 30 by 8", drawn([[0, 0], [30, 0], [30, 8], [0, 8]], { height: "12" }), 8],
    ["a three-cornered one", drawn([[0, 0], [30, 0], [0, 30]], { height: "12" }), 2 * (30 / (2 + Math.SQRT2))],
    ["a slot with slanted edges 2 wide at its ends", drawn([[0, 0], [30, 0], [30, 12], [0, 12]], { height: "12", edge: "2" }, { edges: "bevel" }), 8],
    ["a square twisted a quarter turn about its middle", drawn([[-6, -6], [6, -6], [6, 6], [-6, 6]], { height: "20", twist: "90" }), 12],
  ];
  it.each(pulled)("pulled, %s: the widest round bar that goes through it", (_name, step, width) => {
    const design: Design = { ...newDesign("d"), parts: [newPart("Shape", { ...step, op: "add" }, al)] };
    const way = drawnWay(resolveDesign(design).parts[0].steps[0]);
    expect(way.way).toBe("bar");
    expect(way.width).toBeCloseTo(width, 2);
    // On the real shape a bar a hair thinner goes through there, and one a little thicker goes through nowhere.
    expect(fits(step, way.width - 0.1, way.at, "bar")).toBe(true);
    const spots: [number, number][] = [];
    for (let x = -8; x <= 42; x += 1) for (let y = -8; y <= 42; y += 1) spots.push([x, y]);
    expect(fits(step, way.width + 0.6, way.at, "bar")).toBe(false);
    expect(spots.filter((at) => Math.hypot(at[0] - way.at[0], at[1] - way.at[1]) < 60).some((at, n) => n % 7 === 0 && fits(step, way.width + 1.5, at, "bar"))).toBe(false);
    // The space it takes says something else for the L: 40.
    if (step.outline!.length === 6) expect(way.width).toBeLessThan(12);
  });
  it("spun, a funnel: the widest bar along the line it is spun about, and only where a wall is when one is named", () => {
    const funnel = drawn([[0, 0], [4, 0], [10, 12], [0, 12]], { round: "360" }, { made: "spun" });
    const step = resolveDesign({ ...newDesign("d"), parts: [newPart("Shape", { ...funnel, op: "add" }, al)] }).parts[0].steps[0];
    const whole = drawnWay(step);
    expect([whole.way, whole.at[0]]).toEqual(["bar", 0]);
    expect(whole.width).toBeCloseTo(8, 1);
    expect(fits(funnel, whole.width - 0.15, [0, 0], "bar")).toBe(true);
    expect(fits(funnel, whole.width + 0.6, [0, 0], "bar")).toBe(false);
    // Between 5 and 10 up it is wider: 13 at its narrowest there.
    const part = drawnWay(step, (spot) => (spot[2] < 5 ? 1 : spot[2] > 10 ? -1 : 0));
    expect(part.width).toBeCloseTo(13, 0);
    expect(fits(funnel, part.width - 0.2, [0, 0], "bar", 5, 10)).toBe(true);
    expect(fits(funnel, part.width + 0.6, [0, 0], "bar", 5, 10)).toBe(false);
  });
  it("spun, a groove that does not reach the line it is spun about: the widest ball that fits in it", () => {
    const groove = drawn([[20, 0], [26, 0], [26, 9], [20, 9]], { round: "360" }, { made: "spun" });
    const way = drawnWay(resolveDesign({ ...newDesign("d"), parts: [newPart("Shape", { ...groove, op: "add" }, al)] }).parts[0].steps[0]);
    expect(way.way).toBe("ball");
    expect(way.width).toBeCloseTo(6, 2);
    expect(way.at[0]).toBeCloseTo(23, 2);
    expect(fits(groove, way.width - 0.15, way.at, "ball")).toBe(true);
    expect(fits(groove, way.width + 0.6, way.at, "ball")).toBe(false);
    // Half way round, its flat ends are in the way no more than its sides: still 6. A sliver of 20 degrees is narrower than that.
    const part = (round: string) => drawnWay(resolveDesign({ ...newDesign("d"), parts: [newPart("Shape", { ...drawn([[20, 0], [26, 0], [26, 9], [20, 9]], { round }, { made: "spun" }), op: "add" }, al)] }).parts[0].steps[0]).width;
    expect(part("180")).toBeCloseTo(6, 2);
    expect(part("10")).toBeLessThan(4.5);
    expect(part("10")).toBeGreaterThan(2 * 20 * Math.sin(Math.PI / 36) - 0.01);
  });
  it("in a tank: an L cut through the end is said to open it as wide as its elbow, not as wide as its arms are long, and a funnel as wide as it is in the wall", () => {
    const tankWith = (step: Step): Design => {
      const part = newPart("Tank", newStep("tank", "mm", { outside: "60", wall: "5", length: "100" }, { ends: "flat" }), al);
      part.steps.push(step);
      return { ...newDesign("t"), parts: [part] };
    };
    const narrow = (design: Design) => runTest(design, "make").findings.find((item) => item.id === "narrowIn")?.text.vars as { size: { mm: number }; room: { mm: number } } | undefined;
    // The L is 24 long each way: the space it takes is 24 by 24, and it is 6 wide.
    const l = { ...drawn([[0, 0], [24, 0], [24, 6], [6, 6], [6, 24], [0, 24]], { height: "10" }), op: "cut" as const, at: ["-12", "-12", "93"] as Step["at"] };
    expect(narrow(tankWith(l))).toMatchObject({ size: { mm: expect.closeTo(12 * (2 - Math.SQRT2), 2) }, room: { mm: 50 } });
    // An L whose arms are each as long as the room is wide is still only a slit, not "as open as a cup". Its elbow lies beside the tank,
    // where nothing leads into the room: only what of its arms lies over the room counts, and that is 6 wide at its widest.
    const long = { ...drawn([[0, 0], [50, 0], [50, 6], [6, 6], [6, 50], [0, 50]], { height: "10" }), op: "cut" as const, at: ["-25", "-25", "93"] as Step["at"] };
    expect(Math.abs(narrow(tankWith(long))!.size.mm - 6)).toBeLessThan(0.15);
    // On the real tank: a bar a little thinner, where the drawing says, goes from above the tank into its room without touching it.
    for (const step of [l, long]) {
      const design = tankWith(step);
      const [first, cutStep] = resolveDesign(design).parts[0].steps;
      const way = drawnWay(cutStep, sideOf(first, cutStep));
      const at = [way.at[0] + Number(step.at[0]), way.at[1] + Number(step.at[1])];
      expect(Math.hypot(at[0], at[1]) + way.width / 2).toBeLessThan(25.1);
      const free = trackShapes(k);
      try {
        const shape = buildDesign(k, resolveDesign(design)).get(design.parts[0].id)!.shape;
        const hit = (wide: number) => k.Manifold.cylinder(8, wide / 2, wide / 2, 96).translate([at[0], at[1], 94]).intersect(shape).volume();
        expect(hit(way.width - 0.4)).toBeLessThan(1e-6);
        expect(hit(way.width + 0.8)).toBeGreaterThan(1e-3);
      } finally { free(); }
    }
    // Pulled out sideways through the side wall, the same slot is no way in that the drawing can measure: the app says so instead of a width.
    const sideways = { ...drawn([[0, 0], [30, 0], [30, 6], [0, 6]], { height: "10" }), op: "cut" as const, at: ["10", "-3", "45"] as Step["at"] };
    const told13 = runTest(tankWith(sideways), "make");
    expect(told13.findings.map((item) => item.id).filter((id) => ["closed", "narrowIn", "cutWidth"].includes(id))).toEqual(["cutWidth"]);
    expect(told13.verdict).toBe("unknown");
    // The funnel stands from 90 to 102: the end wall is from 95 to 100, where it is 13 wide and more.
    const funnel = { ...drawn([[0, 0], [4, 0], [10, 12], [0, 12]], { round: "360" }, { made: "spun" }), op: "cut" as const, at: ["0", "0", "90"] as Step["at"] };
    const design = tankWith(funnel);
    const size = narrow(design)!.size.mm;
    expect(size).toBeCloseTo(13, 0);
    // On the real tank a bar that wide goes through the wall there, and one a little wider does not.
    const free = trackShapes(k);
    try {
      const shape = buildDesign(k, resolveDesign(design)).get(design.parts[0].id)!.shape;
      const bar = (wide: number) => k.Manifold.cylinder(5, wide / 2, wide / 2, 96).translate([0, 0, 95]).intersect(shape).volume();
      expect(bar(size - 0.2)).toBeLessThan(1e-6);
      expect(bar(size + 0.6)).toBeGreaterThan(1e-3);
    } finally { free(); }
  });
});
