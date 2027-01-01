import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { tr } from "../i18n";
import { newDesign, newPart, newStep } from "./doc";
import { suggestFixes } from "./fix";
import { makeSay } from "./format";
import type { Contact } from "./protocol";
import { isSound, resolveDesign } from "./resolve";
import { buildDesign, placed, trackShapes, type Kernel } from "./shape";
import { starter } from "./starters";
import { runTest } from "./tests";
import type { Design, Part, Step, TestReport } from "./types";

let k: Kernel;
let freeAll: () => void;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; freeAll = trackShapes(k); });

const says = (["en", "es"] as const).map((locale) => makeSay((key, vars) => tr(locale, key as Parameters<typeof tr>[1], vars), locale === "es" ? "es" : "en-US", "mm"));
const step = (kind: Step["kind"], sizes: Record<string, number>, options: Record<string, string> = {}, more: Partial<Step> = {}): Step =>
  ({ ...newStep(kind, "mm", Object.fromEntries(Object.entries(sizes).map(([key, v]) => [key, String(v)])), options), ...more });
type Made = Pick<Part, "material" | "making">;
const ALU: Made = { material: "aluminium", making: "cut" };
const PLA: Made = { material: "pla", making: "printed" };

/** The shapes as the page's worker measures them: what two parts share, and the gap between them. */
const contactsOf = (design: Design): Contact[] => {
  const resolved = resolveDesign(design);
  try {
    const built = buildDesign(k, resolved);
    const shown = resolved.parts.filter(isSound);
    const shapes = shown.map((part) => placed(built.get(part.id)!.shape, part.pose));
    return shown.flatMap((a, i) => shown.slice(i + 1).map((b, j) => {
      const overlap = Math.max(0, shapes[i].intersect(shapes[i + 1 + j]).volume());
      const gap = overlap > 0 ? 0 : shapes[i].minGap(shapes[i + 1 + j], 50);
      return { a: a.id, b: b.id, overlap, gap: gap >= 50 ? null : gap };
    }));
  } finally { freeAll(); }
};
const fit = (design: Design): TestReport => {
  const report = runTest(design, "fit", contactsOf(design), resolveDesign(design));
  for (const say of says) for (const text of [report.headline, ...report.notes, ...report.findings.map((item) => item.text)]) expect(say(text), text.key).not.toMatch(/\{\w+\}|\bbuild\.|undefined|NaN/);
  expect(says[1](report.headline).length).toBeLessThanOrEqual(220);
  return report;
};
const ids = (report: TestReport) => report.findings.map((item) => `${item.level}:${item.id}`);
const two = (hole: Step, pin: Step, of: Made, pinOf: Made = of): Design => {
  const design = newDesign("t");
  design.parts = [newPart("Outer", hole, of), newPart("Inner", pin, pinOf)];
  return design;
};

describe("something too tight in the bore of a tube, or in a box, gets a button that makes room (B10-11)", () => {
  const LAID = (across: number, length: number) => step("cone", { across, top: across, height: length }, {}, { at: ["0", "0", "3"] });
  it.each([["printed", PLA, 0.1], ["cut", ALU, 0.01]] as const)("a pin as wide as the bore, %s: the tube grows, and its wall stays", (_, made, least) => {
    const design = two(step("tube", { outside: 26, wall: 3, length: 40, floor: 2 }), LAID(20, 37), made);
    const report = fit(design);
    expect(ids(report)).toEqual(["warn:tight"]);
    const [fix, ...more] = suggestFixes(design, "fit", report);
    expect(more).toEqual([]);
    const tube = resolveDesign(fix.design).parts[0].steps[0].v;
    expect(tube.outside).toBeCloseTo(26 + 2 * least, 6);
    expect(tube.wall).toBe(3);
    expect(ids(fit(fix.design))).toEqual(["ok:gap"]);
  });
  it("a tray as long and as wide as the room in a box: the box grows both ways", () => {
    const design = two(step("box", { length: 60, width: 40, height: 20, wall: 2, floor: 2 }), step("plate", { length: 56, width: 36, thick: 5, corners: 0, edge: 0 }, {}, { at: ["0", "0", "4"] }), PLA);
    const report = fit(design);
    expect(ids(report)).toEqual(["warn:tight"]);
    const [fix] = suggestFixes(design, "fit", report);
    const box = resolveDesign(fix.design).parts[0].steps[0].v;
    expect([box.length, box.width, box.wall]).toEqual([60.2, 40.2, 2]);
    expect(ids(fit(fix.design))).toEqual(["ok:gap"]);
  });
});

describe("a lid has to fit both ways (U1)", () => {
  const longer = (length: string, width: string) => {
    const design = starter("box", (key) => tr("en", key as Parameters<typeof tr>[1]));
    const sizes = { ...design.parts[0].steps[0].sizes, length, width };
    return { ...design, parts: [{ ...design.parts[0], steps: [{ ...design.parts[0].steps[0], sizes }] }, design.parts[1]] };
  };
  it.each([["longer", "123", "50", "fail:uncovered"], ["a little longer", "83", "50", "warn:wobbly"], ["shorter", "70", "50", "fail:tooWide"], ["longer and narrower", "123", "40", "fail:uncovered"]])("a box %s than its lid is told, and the button makes the lid fit", (_, length, width, told) => {
    const design = longer(length, width);
    const report = fit(design);
    expect(ids(report)).toContain(told);
    const fixes = suggestFixes(design, "fit", report);
    expect(fixes.length).toBeGreaterThan(0);
    const after = fixes[0].design;
    expect(fit(after).verdict).toBe("pass");
    // The box stays as it was typed.
    expect(resolveDesign(after).parts[0].steps[0].v.length).toBe(Number(length));
  });
});
