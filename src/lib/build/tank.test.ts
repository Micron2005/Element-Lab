import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { tryFixes } from "../strong/fixes";
import { strongReport } from "../strong/report";
import { make, see, step as shape } from "../strong/testkit";
import { newDesign, newPart, newStep } from "./doc";
import { setBoxWall, suggestFixes } from "./fix";
import type { PressureReport } from "./pressure";
import { resolveDesign } from "./resolve";
import type { Kernel } from "./shape";
import { starter } from "./starters";
import { runTest } from "./tests";
import type { Design, Part, Step } from "./types";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

const tank = (sizes: Record<string, string>, options: Record<string, string>, part: Partial<Part>, ...cuts: Step[]): Design => {
  const first = newStep("tank", "mm", sizes, options);
  const own = newPart("Tank", first, part);
  own.steps.push(...cuts);
  return { ...newDesign("t"), parts: [own] };
};
const roomOf = (design: Design) => (runTest(design, "pressure") as PressureReport).vessel!.volumeMl;

describe("a stronger container", () => {
  it.each(["flat", "domed"])("with %s ends keeps the room inside, and tells of every size that changed", (ends) => {
    const design = tank({ outside: "60", wall: "2", length: "120" }, { ends }, { material: "petg" });
    design.tests.pressure.bar = 2;
    const report = runTest(design, "pressure");
    expect(report.verdict).toBe("fail");
    const fix = suggestFixes(design, "pressure", report).find((item) => item.id === "stronger")!;
    expect(roomOf(fix.design) / roomOf(design)).toBeCloseTo(1, 3);
    expect(fix.changes.filter((item) => item.key === "build.fix.size").length).toBe(3);
  });
  it("with a floor of its own keeps the room above it", () => {
    const design = starter("bottle", (key) => key);
    design.tests.pressure.bar = 5;
    const report = runTest(design, "pressure");
    expect(report.verdict).toBe("fail");
    const fix = suggestFixes(design, "pressure", report).find((item) => item.id === "stronger")!;
    const inside = (of: Design) => { const { v } = resolveDesign(of).parts[0].steps[0]; return [v.floor, v.outside - 2 * v.wall, v.length - v.floor]; };
    const [now, was] = [inside(fix.design), inside(design)];
    expect(now[0]).toBeGreaterThan(was[0]);
    expect(now[1]).toBeCloseTo(was[1], 6);
    expect(now[2]).toBeCloseTo(was[2], 6);
  });
  it("keeps it too when a load is what the wall was too thin for", { timeout: 90_000 }, () => {
    const design = make(shape("tank", { outside: 30, wall: 1, length: 90 }), { material: "pla", making: "printed" }, { kg: 12 });
    const { asked, strong } = see(k, design);
    const inside = (of: Design) => { const { v } = resolveDesign(of).parts[0].steps[0]; return [v.outside - 2 * v.wall, v.length - 2 * v.wall]; };
    let wider: Design | undefined;
    // Looks no further than the first change with a thicker wall.
    const stop = new Error("found");
    try {
      tryFixes(k, design, design.parts[0].id, strongReport(design, asked, strong), (fix) => { if (resolveDesign(fix.design).parts[0].steps[0].v.wall > 1) { wider = fix.design; throw stop; } }, () => {});
    } catch (error) { if (error !== stop) throw error; }
    inside(wider!).forEach((mm, i) => expect(mm).toBeCloseTo(inside(design)[i], 2));
  });
});

describe("a tank with an opening", () => {
  const hole = (across: string, depth: string, at: Step["at"], along = "z"): Step => ({ ...newStep("hole", "mm", { across, depth }, { along }), at });
  const ids = (design: Design) => runTest(design, "make").findings.map((item) => item.id);
  const [sizes, printed, cut] = [{ outside: "40", wall: "3", length: "80" }, { material: "petg" }, { material: "aluminium", making: "cut" } as Partial<Part>];
  it("is only called closed all round when it is", () => {
    for (const ends of ["flat", "domed"]) {
      expect(ids(tank(sizes, { ends }, printed))).toContain("trapped");
      expect(ids(tank(sizes, { ends }, cut))).toContain("closed");
      // Through the top, and through the side.
      for (const open of [hole("10", "20", ["0", "0", "80"]), hole("10", "20", ["20", "0", "40"], "x")]) {
        expect(ids(tank(sizes, { ends }, printed, open)).filter((id) => ["trapped", "narrowOut"].includes(id))).toEqual(["narrowOut"]);
        expect(ids(tank(sizes, { ends }, cut, open)).filter((id) => ["closed", "narrowIn"].includes(id))).toEqual(["narrowIn"]);
      }
      // A dent that does not come through, and a hole made from inside that does not either.
      expect(ids(tank(sizes, { ends }, printed, hole("10", "4", ["0", "0", "80"])))).toContain("trapped");
      expect(ids(tank(sizes, { ends }, printed, hole("10", "74", ["0", "0", "40"])))).toContain("trapped");
    }
  });
  it("as wide as its room is as easy to reach into as a cup", () => {
    const open = hole("34", "20", ["0", "0", "80"]);
    expect(ids(tank(sizes, { ends: "flat" }, printed, open)).filter((id) => ["trapped", "narrowOut"].includes(id))).toEqual([]);
    expect(runTest(tank(sizes, { ends: "flat" }, cut, open), "make").verdict).toBe("pass");
    // The whole top sawn off does the same.
    const saw: Step = { ...newStep("bar", "mm", { length: "60", width: "60", height: "20" }), op: "cut", at: ["0", "0", "70"] };
    expect(runTest(tank(sizes, { ends: "flat" }, cut, saw), "make").verdict).toBe("pass");
  });
  it("cut open with a hollow shape is open too, and nothing is said where another part does the cutting", () => {
    for (const kind of ["tube", "ring", "box"] as const) {
      const cutter: Step = { ...newStep(kind, "mm", kind === "box" ? { length: "12", width: "12", height: "20" } : kind === "ring" ? { outside: "12", inside: "8", height: "20" } : { outside: "12", wall: "2", length: "20" }), op: "cut", at: ["0", "0", "70"] };
      expect(ids(tank(sizes, { ends: "flat" }, cut, cutter)).filter((id) => ["closed", "narrowIn"].includes(id)), kind).toEqual(["narrowIn"]);
    }
    const other = newPart("Punch", newStep("bar", "mm", { length: "10", width: "10", height: "30" }), { at: ["0", "0", "65"] });
    const design = tank(sizes, { ends: "flat" }, cut, { ...newStep("part", "mm", {}, { part: other.id }), op: "cut" });
    const found = ids({ ...design, parts: [...design.parts, other] });
    expect(found).not.toContain("closed");
  });
});

describe("a box with thicker walls", () => {
  it("grows outwards, and its lid with it", () => {
    const box = newPart("Box", newStep("box", "mm", { length: "80", width: "50", height: "30", wall: "2", floor: "2" }), { material: "petg" });
    const lid = newPart("Lid", newStep("lid", "mm", { length: "80", width: "50", thick: "2", lip: "5", inset: "2.1" }), { material: "petg", seat: { on: box.id, end: "top" } });
    const design: Design = { ...newDesign("b"), parts: [box, lid] };
    const next = setBoxWall(design, box.id, resolveDesign(design).byId.get(box.id)!.steps[0], 4);
    const [now, top] = resolveDesign(next).parts.map((part) => part.steps[0].v);
    expect([now.wall, now.length, now.width, now.height]).toEqual([4, 84, 54, 30]);
    expect([now.length - 2 * now.wall, now.width - 2 * now.wall]).toEqual([76, 46]);
    expect([top.length, top.width]).toEqual([84, 54]);
    expect(top.inset).toBeCloseTo(4.1, 6);
    expect(runTest(next, "fit").findings.filter((item) => item.level === "fail")).toEqual([]);
  });
});
