import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import type { Kernel } from "../build/shape";
import type { Design, Msg, TestReport, TestSettings } from "../build/types";
import { judge, type Strong } from "./judge";
import { strongReport } from "./report";
import { ask, bar, make, step } from "./testkit";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

const withLoad = (design: Design, load: Partial<TestSettings["load"]>): Design => ({ ...design, tests: { ...design.tests, load: { ...design.tests.load, ...load } } });
/** The sums as the page does them for the weight that is in the box at that moment. `most`: fewer bricks, to keep a test short. */
const solve = (design: Design, most?: number): Strong => { const asked = ask(k, design); if (most) asked.job.most = most; return judge(asked); };
const told = (design: Design, strong: Strong) => strongReport(design, ask(k, design), strong);
type Amount = Msg & { vars: { n: number } };
/** Both ends of "a real one most likely gives way at". */
const range = (report: TestReport): [number, number] => {
  const { low, high } = report.numbers.find((item) => item.label.key === "build.number.breaks")!.value.vars as unknown as Record<"low" | "high", Amount>;
  return [low.vars.n, high.vars.n];
};
const usedOf = (report: TestReport, id: string) => report.findings.find((item) => item.id === id)!.used!;

describe("the answer does not hang on the weight that was in the box when the sums ran (W9)", () => {
  it("a printed bracket: the same range and safe weight from sums done at 0, 5 and 500 kg", () => {
    // As found: done at 0 kg the range came out 1.14 to 8.04 kg, done at 5 kg 1.14 to 9.09 kg, and the page keeps whichever it did first.
    const design = make(step("bracket", {}), { material: "petg", making: "printed" }, { margin: 2, staysOn: true });
    const typed = [0, 5, 500];
    const sums = typed.map((kg) => solve(withLoad(design, { kg })));
    for (const kg of typed) {
      const all = sums.map((strong) => told(withLoad(design, { kg }), strong));
      for (const report of all) {
        const row = `asked about ${kg} kg`;
        expect(range(report)[0] / range(all[0])[0], row).toBeCloseTo(1, 3);
        expect(range(report)[1] / range(all[0])[1], row).toBeCloseTo(1, 3);
        expect(report.safeKg! / all[0].safeKg!, row).toBeCloseTo(1, 3);
        expect(report.verdict, row).toBe(all[0].verdict);
      }
    }
    const [low, high] = range(told(withLoad(design, { kg: 0 }), sums[0]));
    expect(high).toBeGreaterThan(low * 2);
  }, 120_000);

  it.each([
    ["a pulled bar that its own weight bends", make(bar({ length: 160, width: 12, height: 6 }), { material: "pla", making: "printed", up: "z" }, { held: "left", where: "right", way: "out", margin: 2 }), [0, 5, 500]],
    ["a bar with a hole, pushed down at its end", make(bar(), { material: "pla", making: "printed", up: "z" }, { margin: 2 }, [step("hole", { across: 5, depth: 40 }, {}, { op: "cut" })]), [0, 0.2, 2000]],
  ] as [string, Design, number[]][])("%s: the same at every weight typed", (_name, design, typed) => {
    const sums = typed.map((kg) => solve(withLoad(design, { kg }), 2500));
    for (const kg of typed) {
      const all = sums.map((strong) => told(withLoad(design, { kg }), strong));
      for (const report of all) {
        expect(range(report)[0] / range(all[0])[0]).toBeCloseTo(1, 4);
        expect(range(report)[1] / range(all[0])[1]).toBeCloseTo(1, 4);
        expect(report.safeKg! / all[0].safeKg!).toBeCloseTo(1, 4);
        expect(usedOf(report, "strength") / usedOf(all[0], "strength")).toBeCloseTo(1, 4);
      }
    }
    for (const strong of sums) { expect(strong.bricks).toBe(sums[0].bricks); expect(strong.change).toBeCloseTo(sums[0].change, 6); }
  }, 120_000);

  it("a long steel bar that is twisted: what its own weight uses is found although the twist is worst somewhere else", () => {
    // The twist loads the middle of every side, all along. Its own weight bends it most on top, at the end that is held: 3 ρ g L² / h.
    const design = make(bar({ length: 1000, width: 20, height: 20 }), { material: "steel", making: "cut" }, { held: "left", where: "right", way: "twist", margin: 2, kg: 0 });
    const sums = [0, 200].map((turn) => solve(withLoad(design, { turn }), 2500));
    const asked = ask(k, withLoad(design, { turn: 0 }));
    const byHand = (3 * 7850 * 9.81 * 1 ** 2) / 0.02 / 1e6 / asked.stock.grade.along;
    for (const strong of sums) {
      const report = told(withLoad(design, { turn: 0 }), strong);
      // `used` counts the margin in.
      expect(usedOf(report, "strength") / 2 / byHand).toBeGreaterThan(0.9);
      expect(usedOf(report, "strength") / 2 / byHand).toBeLessThan(1.1);
    }
    const twisted = sums.map((strong) => told(withLoad(design, { turn: 100 }), strong));
    expect(range(twisted[1])[0] / range(twisted[0])[0]).toBeCloseTo(1, 4);
    expect(range(twisted[1])[1] / range(twisted[0])[1]).toBeCloseTo(1, 4);
    expect(twisted[1].safeKg! / twisted[0].safeKg!).toBeCloseTo(1, 4);
  }, 120_000);
});
