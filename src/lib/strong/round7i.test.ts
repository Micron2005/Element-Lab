import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import type { Kernel } from "../build/shape";
import type { Design, Msg, TestReport, TestSettings } from "../build/types";
import { judgeDesign, tryFixes } from "./fixes";
import { judge, type Strong } from "./judge";
import { strongReport } from "./report";
import { ask, bar, make, say, step } from "./testkit";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

const withLoad = (design: Design, load: Partial<TestSettings["load"]>): Design => ({ ...design, tests: { ...design.tests, load: { ...design.tests.load, ...load } } });
/** The sums are done once, with coarse bricks, and asked about many weights and margins, as on the page. */
const solve = (design: Design): Strong => { const asked = ask(k, design); asked.job.most = 2500; return judge(asked); };
const told = (design: Design, strong: Strong) => strongReport(design, ask(k, design), strong);
type Kg = Msg & { vars: { n: number } };
/** Both ends of "a real one most likely gives way at", in kg. */
const range = (report: TestReport): [number, number] => {
  const { low, high } = report.numbers.find((item) => item.label.key === "build.number.breaks")!.value.vars as unknown as Record<"low" | "high", Kg>;
  return [low.vars.n, high.vars.n];
};

describe("where a real one gives way does not move with the weight typed (I10)", () => {
  it("is the same range from no weight to far too much, when the weight pulls and the part's own weight bends", () => {
    // Pulled along its length, held by the other end. Under no weight at all the only stress is the bend from its own weight.
    const design = make(bar({ length: 160, width: 12, height: 6 }), { material: "pla", making: "printed", up: "z" }, { held: "left", where: "right", way: "out", kg: 5, margin: 2 });
    const strong = solve(design);
    const all = [0, 0.01, 1, 5, 40, 400, 4000].map((kg) => range(told(withLoad(design, { kg }), strong)));
    for (const [low, high] of all) {
      expect(low).toBeCloseTo(all[0][0], 6);
      expect(high).toBeCloseTo(all[0][1], 6);
    }
    expect(all[0][1]).toBeGreaterThan(all[0][0]);
  }, 60_000);
});

describe("nothing passes above the low end of the range, by the solver too (I3)", () => {
  const cases: [string, Parameters<typeof make>[1], Partial<TestSettings["load"]>][] = [
    ["printed PLA", { material: "pla", making: "printed", up: "z" }, {}],
    ["printed PETG across its layers", { material: "petg", making: "printed", up: "x" }, {}],
    ["moulded ABS", { material: "abs", making: "moulded" }, {}],
    ["cut acrylic", { material: "acrylic", making: "cut" }, {}],
    ["cut aluminium", { material: "aluminium", making: "cut" }, {}],
    ["cut pine", { material: "pine", making: "cut" }, {}],
    ["printed PLA, pulled", { material: "pla", making: "printed", up: "z" }, { held: "left", where: "right", way: "out" }],
  ];
  it.each(cases)("%s: lasting and short loads, margins 1 to 4", (_name, part, load) => {
    let [byRange, byMargin] = [0, 0];
    for (const staysOn of [true, false]) {
      const design = make(bar(), part, { kg: 2, droop: 1, staysOn, ...load }, [step("hole", { across: 5, depth: 40 }, {}, { op: "cut" })]);
      const strong = solve(design);
      for (const margin of [1, 1.5, 2, 3, 4]) {
        const row = `${staysOn ? "lasting" : "short"} margin ${margin}`;
        const report = told(withLoad(design, { margin }), strong);
        expect(report.safeKg!, row).toBeLessThanOrEqual(range(report)[0] * (1 + 1e-9));
        const [under, over] = [0.999, 1.002].map((share) => told(withLoad(design, { margin, kg: report.safeKg! * share }), strong));
        expect(under.verdict, row).not.toBe("fail");
        expect(over.verdict, row).toBe("fail");
        expect(over.safeKg, row).toBeCloseTo(report.safeKg!, 9);
        say(under);
        say(over);
        const limits = report.findings.some((item) => item.id === "real");
        expect(under.notes.some((note) => note.key === "build.strong.note.realLimits"), row).toBe(limits);
        // The headline names the limit that the safe load comes from.
        const limit = over.headline.vars?.limit as Msg | undefined;
        if (limits) { expect(over.headline.key, row).toBe("build.strong.fail.real"); expect(limit?.key, row).toBe("build.strong.limit.count"); byRange += 1; } else byMargin += 1;
        if (limit) expect((limit.vars!.safe as Kg).vars.n, row).toBeCloseTo((over.numbers.find((item) => item.label.key === "build.number.safeLoad")!.value.vars as { n: number }).n, 9);
      }
    }
    // A margin of 4 always asks for more than the range does. A margin of 1 never does.
    expect(byMargin).toBeGreaterThan(0);
    expect(byRange).toBeGreaterThan(0);
  }, 120_000);

  it("only offers changes that pass by the same rule", () => {
    const start = make(bar(), { material: "pla", making: "printed", up: "z" }, { kg: 1, droop: 1, staysOn: true, margin: 2 }, [step("hole", { across: 5, depth: 40 }, {}, { op: "cut" })]);
    const first = judgeDesign(k, start, start.parts[0].id)!;
    const note = first.notes.find((item) => item.key === "build.strong.note.realLimits")!;
    const holds = (note.vars!.holds as Kg).vars.n;
    expect(holds).toBeGreaterThan(first.safeKg!);
    // Between the two limits: the margin is kept, and still it is above the low end of the range.
    const design = withLoad(start, { kg: (first.safeKg! + holds) / 2 });
    const report = judgeDesign(k, design, design.parts[0].id)!;
    expect(report.verdict).toBe("fail");
    expect(report.findings.filter((item) => item.level === "fail").map((item) => item.id)).toEqual(["real"]);
    const fixes: Design[] = [];
    tryFixes(k, design, design.parts[0].id, report, (fix) => fixes.push(fix.design), () => {});
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) {
      const after = judgeDesign(k, fix, fix.parts[0].id)!;
      expect(after.verdict).toBe("pass");
      expect(after.safeKg!).toBeLessThanOrEqual(range(after)[0] * (1 + 1e-9));
      expect(after.safeKg!).toBeGreaterThanOrEqual(fix.tests.load.kg * (1 - 1e-9));
    }
  }, 180_000);
});

describe("the headline of the solver gives the load to count on (I13)", () => {
  it("names the sag limit when that is the lower one", () => {
    const design = make(bar({ length: 80, width: 15, height: 5 }), { material: "pla", making: "printed", up: "z" }, { kg: 5, margin: 2, droop: 20 }, [step("hole", { across: 3, depth: 40 }, {}, { op: "cut" })]);
    const report = told(design, solve(design));
    expect(report.verdict).toBe("fail");
    const limit = report.headline.vars!.limit as Msg;
    expect(limit.key).toBe("build.strong.limit.sag");
    const [holds, safe] = [limit.vars!.holds, limit.vars!.safe].map((amount) => (amount as Kg).vars.n);
    expect(safe).toBeLessThan(holds);
    expect(safe).toBeCloseTo(report.safeKg!, 9);
    expect(report.headline.vars!.safe).toEqual(limit.vars!.safe);
    say(report);
  }, 60_000);
});
