import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { tr } from "../i18n";
import { newDesign, newPart, newStep } from "./doc";
import { describe as changesOf, setBoxWall, setSize, setWall, suggestFixes } from "./fix";
import { makeSay } from "./format";
import { factsOfDesign, factsOfMesh, piecesOfMesh, type ShapeFacts } from "./real";
import { resolveDesign } from "./resolve";
import { buildDesign, meshOf, type Kernel } from "./shape";
import { runTest } from "./tests";
import type { Design, Msg, Part, Step, TestReport, TestSettings } from "./types";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

const says = { en: makeSay((key, vars) => tr("en", key as Parameters<typeof tr>[1], vars), "en-US", "mm"), es: makeSay((key, vars) => tr("es", key as Parameters<typeof tr>[1], vars), "es", "mm") };
const step = (kind: Step["kind"], sizes: Record<string, number | string>, options: Record<string, string> = {}, more: Partial<Step> = {}): Step =>
  ({ ...newStep(kind, "mm", Object.fromEntries(Object.entries(sizes).map(([key, v]) => [key, String(v)])), options), ...more });
const make = (first: Step, part: Partial<Part>, load: Partial<TestSettings["load"]>, extra: Step[] = []): Design => {
  const design = newDesign("t");
  const p = newPart("P", first, part);
  p.steps.push(...extra);
  design.parts = [p];
  design.tests.load = { ...design.tests.load, part: p.id, staysOn: false, ...load };
  return design;
};
/** Numbers are written with a space that does not break before their unit. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
const bar = (length = 100, width = 20, height = 5) => step("bar", { length, width, height, edge: 0 });
const load = (design: Design) => runTest(design, "load");
const safe = (design: Design) => (load(design) as { safeKg?: number }).safeKg!;

describe("on the formula path a turn of the grain or of the print is offered too (B7)", () => {
  it("pine with the grain across: 'Turn the grain' is offered, and passes with no size changed", () => {
    // By hand: 59 MPa along the grain, stress 6 x F x 100 / (20 x 25) = 1.2 F MPa: breaks at 49.2 N = 5.01 kg, 2.5 kg with a margin of 2.
    const design = make(bar(), { material: "pine", making: "cut", grain: "y" }, { kg: 1 });
    const report = load(design);
    expect(report.verdict).toBe("fail");
    const fixes = suggestFixes(design, "load", report);
    expect(fixes.map((fix) => fix.id)).toEqual(["stronger", "grain-x"]);
    const turned = fixes[1];
    expect(says.en(turned.label)).toBe("Turn the grain");
    expect(turned.changes.map(says.en).map(plain)).toEqual(["P, with the grain running this way: Left to right (x)"]);
    expect(turned.changes.map(says.es).map(plain)).toEqual(["P, con la veta en esta dirección: De izquierda a derecha (x)"]);
    expect(load(turned.design).verdict).toBe("pass");
    expect(safe(turned.design)).toBeCloseTo(2.5, 1);
    expect(resolveDesign(turned.design).parts[0].steps[0].v.height).toBe(5);
  });

  it("PLA printed on end: lying down alone still sags too far, so the turn is offered with the smaller change it then takes", () => {
    // By hand: on end the layers hold 14 MPa: 0.59 kg. Lying down 48 MPa holds, but 1 kg sags 7.14 mm against 5: 6 mm high does it, not 7.
    const design = make(bar(), { material: "pla", making: "printed", up: "x" }, { kg: 1 });
    const fixes = suggestFixes(design, "load", load(design));
    expect(fixes.map((fix) => fix.id)).toEqual(["stronger", "up-y-stronger"]);
    expect(fixes[0].changes.map(says.en).map(plain)).toEqual(["P, Height: 5 mm → 7 mm"]);
    expect(says.en(fixes[1].label)).toBe("Print it another way up");
    expect(fixes[1].changes.map(says.en).map(plain)).toEqual(["P printed with this way up: Front to back (y)", "P, Height: 5 mm → 6 mm"]);
    expect(load(fixes[1].design).verdict).toBe("pass");
    // A bar that already lies down gets no turn offered that would not help.
    const flat = make(bar(), { material: "pla", making: "printed", up: "z" }, { kg: 1 });
    expect(suggestFixes(flat, "load", load(flat)).map((fix) => fix.id)).toEqual(["stronger"]);
  });
});

describe("texts of the strength test by formula (B9)", () => {
  it("the weight that was asked for has its unit: 'holds 0.59 kg, not 1 kg.'", () => {
    const report = load(make(bar(), { material: "pla", making: "printed", up: "x" }, { kg: 1 }));
    expect(says.en(report.headline)).toBe("P breaks where it is held. With your safety margin it holds 0.59 kg, not 1 kg.");
    expect(says.es(report.headline)).toBe("P se rompe donde está sujeta. Con tu margen de seguridad aguanta 0,59 kg, no 1 kg.");
    for (const key of ["margin", "sag", "real", "count", "countSag"] as const) {
      expect(tr("en", `build.load.limit.${key}`, { safe: 2, kg: 3, holds: 2 })).toMatch(/not 3 kg\.$/);
      expect(tr("es", `build.load.limit.${key}`, { safe: 2, kg: 3, holds: 2 })).toMatch(/no 3 kg\.$/);
    }
  });

  it("a bar that gives way under its own weight says so, and not 'holds 0 kg, not 0.'", () => {
    // By hand: steel 2000 x 20 x 5 weighs 1.57 kg = 15.4 N, bending at the held end 15.4 x 1000 = 15,400 N·mm on 20 x 25 / 6 = 83.3 mm3: 185 MPa against 250 / 2.
    const report = load(make(bar(2000, 20, 5), { material: "steel", making: "cut" }, { kg: 0 }));
    expect(report.verdict).toBe("fail");
    expect(says.en(report.headline)).toBe("P breaks where it is held. It does not even carry its own weight.");
    expect(says.es(report.headline)).toBe("P se rompe donde está sujeta. No aguanta ni su propio peso.");
    // And one that only sags too far under its own weight.
    // 1500 long it weighs 11.6 N: 104 MPa at the held end, under 125, but it sags 11.6 x 1500^3 / (8 x 200,000 x 208.3) = 117 mm against 75.
    const sagging = load(make(bar(1500, 20, 5), { material: "steel", making: "cut" }, { kg: 0 }));
    expect(sagging.verdict).toBe("fail");
    expect(sagging.headline.key).toBe("build.load.fail.droopOwn");
    expect(plain(says.en(sagging.headline))).toMatch(/^P does not snap, but sags [\d.]+ mm under its own weight alone\. That is more than you allow\.$/);
    expect(says.es(sagging.headline)).toContain("solo con su propio peso");
  });
});

describe("a fix that sets a size written as a sum keeps the sum (W17)", () => {
  it("'t / 2' becomes 't / 2 + 3.5' and still follows t", () => {
    const design = make(step("bar", { length: "10*t", width: "t+10", height: "t/2", edge: 0 }), { material: "pla", making: "printed", up: "z" }, { kg: 3 });
    design.names = [{ name: "t", value: "10" }];
    const [fix] = suggestFixes(design, "load", load(design));
    expect(fix.changes.map(says.en).map(plain)).toEqual(["P, Height: 5 mm → 8.5 mm"]);
    expect(fix.design.parts[0].steps[0].sizes.height).toBe("t/2 + 3.5");
    expect(fix.design.parts[0].steps[0].sizes.width).toBe("t+10");
    expect(load(fix.design).verdict).toBe("pass");
    // It still follows the name it was written with.
    const wider = { ...fix.design, names: [{ name: "t", value: "12" }] };
    expect(resolveDesign(wider).parts[0].steps[0].v.height).toBeCloseTo(9.5, 9);
  });
});

describe("a fix that thickens a floor or a wall follows every copy of a cut, and says what it cannot follow (W17)", () => {
  const cutOut = (kind: Step["kind"], sizes: Record<string, number | string>, at: Step["at"], options: Record<string, string> = {}, more: Partial<Step> = {}): Step => ({ ...step(kind, sizes, options), at, op: "cut", ...more });
  const lines = (said: Msg[], key: string) => said.filter((item) => item.key === key).map((item) => [(item.vars!.part as Msg).vars!.text, (item.vars!.what as Msg | undefined)?.key.replace("build.kind.", "")]);
  const row = (count: number, gap: number): Step["copies"] => ({ way: "row", along: "x", count: String(count), gap: String(gap), beside: "y", rows: "1", rowGap: "0", angle: "360" });
  const said = (text: Msg) => { for (const say of [says.en, says.es]) { expect(say(text)).not.toMatch(/[{}]|NaN|undefined/); expect(say(text).length).toBeLessThanOrEqual(220); } return plain(says.en(text)); };

  it("(b) a hole with two copies whose first is in the wall and whose second goes through the floor is made longer with the floor", () => {
    const box = newPart("Box", newStep("box", "mm", { length: "100", width: "60", height: "40", wall: "t", floor: "t" }), { material: "pla" });
    // From 1 under the box to 1 above its floor. The first copy is in the wall, where there is no room over it: the second is in the room.
    box.steps.push(cutOut("hole", { across: 1, depth: 4 }, ["-49", "10", "1"], { along: "z" }, { copies: row(2, 30) }));
    const design: Design = { ...newDesign("b"), parts: [box], names: [{ name: "t", value: "2" }] };
    const next = setBoxWall(design, box.id, resolveDesign(design).parts[0].steps[0], 4);
    const now = resolveDesign(next).parts[0].steps;
    expect(now[0].v.floor).toBe(4);
    // As far under the box as it was, and as far above the floor: 2 longer.
    expect([now[1].v.depth, now[1].pose.t[2]]).toEqual([6, 2]);
    expect(lines(changesOf(design, next, "build.fix.lifted"), "build.fix.through")).toEqual([["Box", "hole"]]);
  });

  it("(b) where no size can do it for the copy that went through, that is told once", () => {
    const box = newPart("Box", newStep("box", "mm", { length: "100", width: "60", height: "40", wall: "t", floor: "t" }), { material: "pla" });
    // The first is in the wall, the other two come up into the room.
    box.steps.push(cutOut("ball", { across: 4 }, ["-51", "10", "-1"], {}, { copies: row(3, 30) }));
    const design: Design = { ...newDesign("b"), parts: [box], names: [{ name: "t", value: "2" }] };
    const next = setBoxWall(design, box.id, resolveDesign(design).parts[0].steps[0], 4);
    const told = changesOf(design, next, "build.fix.lifted");
    expect(lines(told, "build.fix.notThrough")).toEqual([["Box", "ball"]]);
  });

  it("(c) a hole in the side just above the floor that ends up in the thicker floor is told of, in words that say where it is now", () => {
    const tube = newPart("Pot", newStep("tube", "mm", { outside: "40", wall: "3", length: "50", floor: "3" }), { material: "pla" });
    // From 0.1 to 3.1 above the floor, out through the side.
    tube.steps.push(cutOut("hole", { across: 3, depth: 6 }, ["20", "0", "4.6"], { along: "x" }), cutOut("hole", { across: 3, depth: 6 }, ["20", "0", "30"], { along: "x" }));
    const design: Design = { ...newDesign("p"), parts: [tube] };
    const next = setSize(design, tube.steps[0].id, "floor", 7);
    const told = changesOf(design, next, "build.fix.lifted");
    // Only the low one: the one at 30 still opens into the room.
    expect(lines(told, "build.fix.inFloor")).toEqual([["Pot", "hole"]]);
    expect(said(told.find((item) => item.key === "build.fix.inFloor")!)).toBe("Pot, Hole: this cut went through the side wall and is now in the thicker floor, so it no longer opens into the room. Move it up by hand.");
    // With the walls thicker as well it is still the floor that it is in, and it is not said to end in the wall.
    const named: Design = { ...design, parts: [{ ...tube, steps: [{ ...tube.steps[0], sizes: { ...tube.steps[0].sizes, wall: "t", floor: "t" } }, ...tube.steps.slice(1)] }], names: [{ name: "t", value: "3" }] };
    const both = changesOf(named, setWall(named, tube.id, resolveDesign(named).parts[0].steps[0], 7), "build.fix.lifted");
    expect(lines(both, "build.fix.inFloor")).toEqual([["Pot", "hole"]]);
    expect(lines(both, "build.fix.notThroughWall")).toEqual([]);
    // The one higher up is made longer, as before.
    expect(lines(both, "build.fix.throughWall")).toEqual([["Pot", "hole"]]);
  });

  it("(d) a cut made by another part through the wall of a box is not followed, and the line says so", () => {
    const rod = newPart("Rod", newStep("bar", "mm", { length: "30", width: "4", height: "4" }), { material: "steel", making: "cut", at: ["50", "0", "20"] });
    const box = newPart("Box", newStep("box", "mm", { length: "100", width: "60", height: "40", wall: "t", floor: "t" }), { material: "pla" });
    box.steps.push({ ...newStep("part", "mm", {}, { part: rod.id }), op: "cut" });
    // A second one that is nowhere near a wall or the floor: nothing is said of it.
    const peg = newPart("Peg", newStep("bar", "mm", { length: "10", width: "4", height: "4" }), { material: "steel", making: "cut", at: ["0", "0", "20"] });
    box.steps.push({ ...newStep("part", "mm", {}, { part: peg.id }), op: "cut" });
    const design: Design = { ...newDesign("b"), parts: [box, rod, peg], names: [{ name: "t", value: "2" }] };
    expect(Object.keys(resolveDesign(design).parts[0].errors)).toEqual([]);
    const next = setBoxWall(design, box.id, resolveDesign(design).parts[0].steps[0], 4);
    const told = changesOf(design, next, "build.fix.lifted");
    expect(lines(told, "build.fix.cutInDoubt")).toEqual([["Box", "part"]]);
    expect(said(told.find((item) => item.key === "build.fix.cutInDoubt")!)).toContain("look whether it still goes through");
  });
});

describe("the making test reads the finished shape, and says what it did not look at (B5, B6)", () => {
  const one = (first: Step, part: Partial<Part>, ...more: Step[]): Design => { const design = newDesign("t"); const p = newPart("P", first, part); p.steps.push(...more); design.parts = [p]; return design; };
  const at = (kind: Step["kind"], sizes: Record<string, number | string>, place: Step["at"], more: Partial<Step> = {}, options: Record<string, string> = {}): Step => ({ ...step(kind, sizes, options), at: place, ...more });
  /** The making test as the page runs it, with what the shape worker reads, and as whoever has no shape runs it. */
  const made = (design: Design): { read: TestReport; blind: TestReport; facts: Record<string, ShapeFacts> } => {
    const resolved = resolveDesign(design);
    const facts = factsOfDesign(k, resolved);
    return { read: runTest(design, "make", null, resolved, undefined, undefined, undefined, facts), blind: runTest(design, "make", null, resolved), facts };
  };
  const ids = (report: TestReport) => report.findings.map((item) => `${item.level}:${item.id}`);
  const all = (report: TestReport) => { for (const text of [report.headline, ...report.notes, ...report.findings.map((item) => item.text)]) for (const say of [says.en, says.es]) { expect(say(text), text.key).not.toMatch(/\{\w+\}|\bbuild\.|undefined|NaN/); expect(say(text).length, text.key).toBeLessThanOrEqual(220); } };
  const pla: Partial<Part> = { material: "pla", making: "printed", up: "z" };
  const steel: Partial<Part> = { material: "steel", making: "cut" };
  const abs: Partial<Part> = { material: "abs", making: "moulded" };
  const box = (more: Partial<Step> = {}) => ({ ...step("box", { length: 80, width: 50, height: 30, wall: 2, floor: 2, corners: 0, edge: 0 }), ...more });

  it("without the finished shape it says that only the sizes were looked at, and never that nothing stands in the way", () => {
    const { blind, read } = made(one(step("plate", { length: 100, width: 40, thick: 4, corners: 0, edge: 0 }), pla));
    expect(blind.verdict).toBe("pass");
    expect(blind.headline.key).toBe("build.make.passSizes");
    expect(blind.findings.map((item) => item.text.key)).toEqual(["build.make.fineSizes"]);
    expect(blind.notes.map((note) => note.key)).toContain("build.make.note.notLooked");
    expect(plain(says.en(blind.notes[0]))).toContain("overhangs, closed hollows, inside corners, thin leftovers, undercuts and loose pieces were not checked");
    // With the shape read, a plain plate passes as before, and the note says what was looked at and what was not.
    expect(read.headline.key).toBe("build.make.pass");
    expect(read.findings.map((item) => item.text.key)).toEqual(["build.make.fine"]);
    expect(read.notes.map((note) => note.key)).toContain("build.make.note.looked.printed");
    // The rule of thumb for small ledges is said with every printed part, and that a fine surface is only sampled is said where it is.
    expect(read.notes.map((note) => note.key)).toContain("build.make.note.ledge");
    expect(read.notes.map((note) => note.key)).not.toContain("build.make.note.sampled");
    // Round 10: a ball 40 mm across, 9,024 faces, is now looked at from every one of them, so the note is asked of a finer shape (B10-3).
    expect(Object.values(made(one(step("ball", { across: 40 }), { material: "steel", making: "cut" })).facts)[0].sampled).toBeUndefined();
    const fine = made(one(step("ball", { across: 150 }), { material: "steel", making: "cut" }));
    expect(Object.values(fine.facts)[0].sampled).toBe(true);
    expect(fine.read.notes.map((note) => note.key)).toContain("build.make.note.sampled");
    expect(fine.read.notes.map((note) => note.key)).not.toContain("build.make.note.ledge");
    all(blind); all(read); all(fine.read);
  });

  it("printed: a wide plate on a thin post hangs in the air, and so does the floor of a box turned floor-up", () => {
    // By hand: the underside of the top plate is 100 x 100 less the 5 x 5 post = 9,975 mm2, 37 mm above the bed.
    const mushroom = made(one(step("plate", { length: 20, width: 20, thick: 3, corners: 0, edge: 0 }), pla, at("bar", { length: 5, width: 5, height: 40, edge: 0 }, ["0", "0", "0"]), at("plate", { length: 100, width: 100, thick: 5, corners: 0, edge: 0 }, ["0", "0", "40"])));
    expect(mushroom.blind.findings.map((item) => item.id)).toEqual(["fine"]);
    expect(Object.values(mushroom.facts)[0].printed![2].hangs).toBeCloseTo(9975, 0);
    expect(ids(mushroom.read)).toEqual(["warn:hangs"]);
    expect(mushroom.read.headline.key).toBe("build.make.passCare");
    // By hand: the room is 76 x 46 = 3,496 mm2 of floor over empty space. The right way up nothing hangs.
    const turned = made(one(box({ turn: ["180", "0", "0"], at: ["0", "0", "30"] }), pla));
    expect(Object.values(turned.facts)[0].printed![2].hangs).toBeCloseTo(3496, 0);
    expect(ids(turned.read)).toEqual(["warn:hangs"]);
    expect(ids(made(one(box(), pla)).read)).toEqual(["ok:fine"]);
    all(mushroom.read); all(turned.read);
  });

  it("printed: a cone on its point touches the bed with almost nothing, and a spring's wire hangs all the way up", () => {
    const cone = made(one(step("cone", { across: 0, top: 60, height: 30 }), pla));
    expect(ids(cone.blind)).toEqual(["ok:fine"]);
    expect(ids(cone.read)).toEqual(["warn:littleFoot"]);
    // The same cone on its wide end is fine.
    expect(ids(made(one(step("cone", { across: 60, top: 0, height: 30 }), pla)).read)).toEqual(["ok:fine"]);
    expect(ids(made(one(step("spring", { outside: 20, wire: 2, length: 40, turns: 6 }), pla)).read)).toEqual(["warn:hangs", "warn:littleFoot"]);
    all(cone.read);
  });

  it("printed: narrow strips that are held up along their rim are left alone: a screw hole lying down, a thread standing up", () => {
    const bracket = made(one(step("bracket", { arm: 60, height: 50, width: 25, thick: 5, corner: 4, screw: 4, edge: 0 }), pla));
    expect(ids(bracket.read)).toEqual(["ok:fine"]);
    const thread = made(one(step("thread", { across: 8, pitch: 1.25, length: 20, play: 0.2 }), pla));
    expect(ids(thread.read)).toEqual(["ok:fine"]);
    // Its surface is drawn too coarsely to be read, and that is said.
    expect(thread.read.notes.map((note) => note.key)).toContain("build.make.note.thread");
    all(thread.read);
  });

  it("printed: another way up that prints without the trouble is offered, and is right by the same reading", () => {
    // A box on its side: its inner walls hang. Standing on its floor nothing does.
    const design = one(box(), { ...pla, up: "x" });
    const { read, facts } = made(design);
    expect(ids(read)).toContain("warn:hangs");
    expect(read.findings.find((item) => item.id === "hangs")?.turn).toBe("z");
    const fixes = suggestFixes(design, "make", read);
    expect(fixes.map((fix) => fix.id)).toEqual([`up-z:${design.parts[0].id}`]);
    expect(plain(says.en(fixes[0].changes[0]))).toBe("P printed with this way up: Up and down (z)");
    // The shape is the same, so the same reading holds for the fix.
    const after = runTest(fixes[0].design, "make", null, resolveDesign(fixes[0].design), undefined, undefined, undefined, facts);
    expect(ids(after)).toEqual(["ok:fine"]);
  });

  it("cut: a square pocket has four inside corners no round cutter makes, a closed hollow cannot be reached, and 0.05 mm of steel is too thin", () => {
    const pocket = made(one(step("plate", { length: 100, width: 60, thick: 10, corners: 0, edge: 0 }), steel, at("bar", { length: 40, width: 20, height: 6, edge: 0 }, ["0", "0", "4"], { op: "cut" })));
    expect(ids(pocket.blind)).toEqual(["ok:fine"]);
    expect(ids(pocket.read)).toEqual(["warn:insideCorners"]);
    expect(pocket.read.findings[0].text.vars).toMatchObject({ n: 4 });
    // A slot open at both ends is cut from the side, sharp: no corner is claimed.
    expect(ids(made(one(step("plate", { length: 100, width: 60, thick: 10, corners: 0, edge: 0 }), steel, at("bar", { length: 120, width: 20, height: 6, edge: 0 }, ["0", "0", "4"], { op: "cut" }))).read)).toEqual(["ok:fine"]);

    const hollow = made(one(step("ball", { across: 40 }), steel, at("ball", { across: 30 }, ["0", "0", "5"], { op: "cut" })));
    expect(ids(hollow.blind)).toEqual(["ok:fine"]);
    expect(Object.values(hollow.facts)[0]).toMatchObject({ pieces: [expect.anything()], hollows: [expect.anything()] });
    // By hand: a ball 30 across is 14,137 mm3.
    expect(Object.values(hollow.facts)[0].hollows[0].volume / 14137).toBeCloseTo(1, 2);
    expect(ids(hollow.read)).toEqual(["fail:hollow"]);
    expect(hollow.read.verdict).toBe("fail");

    // By hand: a bar 10 wide with a hole 9.9 across through its middle leaves 0.05 mm on each side.
    const thin = made(one(step("bar", { length: 100, width: 10, height: 10, edge: 0 }), steel, at("hole", { across: 9.9, depth: 20 }, ["0", "0", "5"], { op: "cut" }, { along: "z" })));
    expect(ids(thin.blind)).toEqual(["ok:fine"]);
    expect(Object.values(thin.facts)[0].thin!.mm).toBeGreaterThan(0.045);
    expect(Object.values(thin.facts)[0].thin!.mm).toBeLessThan(0.06);
    expect(ids(thin.read)).toEqual(["fail:thinPlace"]);
    all(pocket.read); all(hollow.read); all(thin.read);
  });

  it("cut: a spring is said to be wound from wire", () => {
    const spring = made(one(step("spring", { outside: 20, wire: 2, length: 40, turns: 6 }), steel));
    expect(ids(spring.read)).toEqual(["warn:wound"]);
    expect(ids(spring.blind)).toEqual(["warn:wound"]);
    all(spring.read);
  });

  it("moulded: a hole in the side of a box is caught whichever way the mould opens, and a plain box or a donut is not", () => {
    const holed = made(one(box(), abs, at("hole", { across: 8, depth: 10 }, ["40", "0", "15"], { op: "cut" }, { along: "x" })));
    expect(ids(holed.blind)).toEqual(["warn:draft"]);
    expect(ids(holed.read)).toEqual(["warn:undercut", "warn:draft"]);
    // By hand: the hole's wall is 8 x pi x 2 = 50.3 mm2, and half of it looks up or down across the way the mould opens.
    expect(Math.min(...Object.values(holed.facts)[0].undercut!)).toBeGreaterThan(20);
    expect(ids(made(one(box(), abs)).read)).toEqual(["warn:draft"]);
    expect(Math.min(...Object.values(made(one(box(), abs)).facts)[0].undercut!)).toBe(0);
    expect(ids(made(one(step("donut", { outside: 40, thick: 3 }), abs)).read)).toEqual(["warn:draft"]);
    all(holed.read);
  });

  it("a part in two pieces cannot be made as one part, whatever the way: the loose piece is named", () => {
    const rod = () => step("bar", { length: 100, width: 10, height: 10, edge: 0 });
    const slotted = made(one(rod(), pla, at("bar", { length: 5, width: 50, height: 50, edge: 0 }, ["0", "0", "-10"], { op: "cut" })));
    expect(slotted.blind.verdict).toBe("pass");
    expect(slotted.read.verdict).toBe("fail");
    expect(ids(slotted.read)).toEqual(["fail:pieces"]);
    expect(plain(says.en(slotted.read.headline))).toBe("P is in 2 pieces that do not touch: a cut goes right through it. The loose piece is about 47.5 mm × 10 mm × 10 mm. Make the cut smaller, or make two parts.");
    const beside = made(one(rod(), steel, at("bar", { length: 20, width: 10, height: 10, edge: 0 }, ["0", "50", "0"])));
    expect(beside.blind.verdict).toBe("pass");
    expect(plain(says.en(beside.read.headline))).toBe("P is in 2 pieces that do not touch. Step 2 (Bar) stands apart from the rest. Move it until it touches, or make it a part of its own.");
    // The kernel says how many pieces there are, and the surface alone says the same.
    const resolved = resolveDesign(one(rod(), steel, at("bar", { length: 20, width: 10, height: 10, edge: 0 }, ["0", "50", "0"])));
    const mesh = meshOf(buildDesign(k, resolved).get(resolved.parts[0].id)!.shape);
    expect(piecesOfMesh(mesh).map((piece) => Math.round(piece.volume))).toEqual([10000, 2000]);
    expect(factsOfMesh(mesh, "cut").pieces).toHaveLength(2);
    // Letters alone are loose letters: a warning, since that can be what is wanted.
    const letters = made(one({ ...step("text", { tall: 10, deep: 1 }), text: "AB" }, pla));
    expect(ids(letters.read)).toEqual(["warn:pieces"]);
    all(slotted.read); all(beside.read); all(letters.read);
  });

  it("reading a fine shape stays quick: a ball of 9,000 faces in well under half a second, each way of making", () => {
    const resolved = resolveDesign(one(step("ball", { across: 40 }), steel));
    const mesh = meshOf(buildDesign(k, resolved).get(resolved.parts[0].id)!.shape);
    for (const making of ["printed", "cut", "moulded"]) {
      const start = performance.now();
      factsOfMesh(mesh, making);
      expect(performance.now() - start).toBeLessThan(500);
    }
  });
});
