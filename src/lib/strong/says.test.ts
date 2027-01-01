import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { cleanDesign } from "../build/clean";
import { resolveDesign } from "../build/resolve";
import type { Kernel } from "../build/shape";
import { runTest } from "../build/tests";
import type { Design, TestSettings } from "../build/types";
import { CannotRun } from "./field";
import { judgeDesign, tryFixes } from "./fixes";
import { judge } from "./judge";
import { strongReport, troubleReport } from "./report";
import { ask, bar, droopOf, make, say, see, step } from "./testkit";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

describe("what the strength test says", () => {
  it("gives a verdict in words for a shape no formula covers, and marks the place", () => {
    const design = make(bar(), { material: "pla", making: "printed", up: "z" }, { kg: 60 }, [step("bar", { length: 30, width: 8, height: 40, edge: 0 }, {}, { op: "cut" })]);
    const { asked, strong } = see(k, design);
    const report = strongReport(design, asked, strong);
    expect(report.verdict).toBe("fail");
    expect(runTest(design, "load", undefined, resolveDesign(design), null, asked).headline.key).toBe("build.strong.waiting");
    const whole = runTest(design, "load", undefined, resolveDesign(design), strong, asked);
    expect(whole.findings.some((finding) => finding.place)).toBe(true);
    say(whole);
  }, 30_000);

  it("only offers changes that pass the very same test", () => {
    const design = make(bar(), { material: "pla", making: "printed", up: "x" }, { kg: 12 }, [step("hole", { across: 6, depth: 40 }, {}, { op: "cut" })]);
    const { asked, strong } = see(k, design);
    const report = strongReport(design, asked, strong);
    expect(report.verdict).toBe("fail");
    const fixes: Design[] = [];
    tryFixes(k, design, design.parts[0].id, report, (fix) => fixes.push(fix.design), () => {});
    expect(fixes.length).toBeGreaterThan(0);
    expect(judgeDesign(k, fixes[0], design.parts[0].id)?.verdict).toBe("pass");
  }, 120_000);

  it("lets a part that lies on two supports tilt at its ends, as the beam formula does", () => {
    for (const length of [200, 400]) {
      const steel = { material: "steel", making: "cut" } as const;
      const load = { kg: 20, held: "both", where: "tip" } as const;
      const plain = make(step("bar", { length, width: 20, height: 10, edge: 0 }), steel, load);
      // A small hole on the middle line, away from the middle, changes next to nothing, but no formula covers it.
      const holed = make(step("bar", { length, width: 20, height: 10, edge: 0 }), steel, load, [step("hole", { across: 3, depth: 40 }, { along: "y" }, { op: "cut", at: [String(-0.3 * length), "0", "5"] })]);
      const formula = runTest(plain, "load", undefined, resolveDesign(plain));
      const seen = see(k, holed);
      const report = strongReport(holed, seen.asked, seen.strong);
      const used = (list: { id: string; used?: number }[]) => Math.max(...list.filter((item) => item.id !== "droop").map((item) => item.used ?? 0));
      expect(report.verdict).toBe("pass");
      // Gripped at both ends it would carry twice as much and sag a quarter as far.
      expect(used(report.findings) / used(formula.findings)).toBeGreaterThan(0.9);
      expect(used(report.findings) / used(formula.findings)).toBeLessThan(1.1);
      const sag = (20 * 9.81 * length ** 3) / (48 * 200_000 * ((20 * 10 ** 3) / 12));
      expect(droopOf(seen) / sag).toBeGreaterThan(0.9);
      expect(droopOf(seen) / sag).toBeLessThan(1.1);
    }
  }, 120_000);

  it("says what is missing when it cannot run", () => {
    const run = (load: Partial<TestSettings["load"]>) => {
      const design = make(bar(), { material: "petg", making: "printed" }, load);
      const asked = ask(k, design);
      try { judge(asked); return ""; } catch (error) {
        if (!(error instanceof CannotRun)) throw error;
        say(troubleReport(asked.target, { trouble: error.why }));
        return error.why;
      }
    };
    expect(run({ held: "picked", heldAt: [] })).toBe("nothingHeld");
    expect(run({ where: "picked" })).toBe("nothingPushed");
    expect(run({ held: "right", where: "right" })).toBe("same");
  }, 30_000);

  it("keeps the new settings when a design is saved and opened, and drops nonsense", () => {
    const design = make(bar(), { hollowInfill: true, infill: 35, walls: 1.2 }, { held: "picked", heldAt: [[0, 0, 0]], where: "top", way: "twist", turn: 3 });
    const back = cleanDesign(JSON.parse(JSON.stringify(design)))!;
    expect(back.tests.load).toMatchObject({ held: "picked", heldAt: [[0, 0, 0]], where: "top", way: "twist", turn: 3 });
    expect(back.parts[0]).toMatchObject({ infill: 35, walls: 1.2 });
    const odd = JSON.parse(JSON.stringify(design));
    Object.assign(odd.tests.load, { held: "nowhere", way: 7, turn: "x", whereAt: [[1, "a", 2]] });
    const cleaned = cleanDesign(odd)!.tests.load;
    expect(cleaned.held).toBe("one");
    expect(cleaned.way ?? "bottom").toBe("bottom");
  });
});
