import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import type { Kernel } from "../build/shape";
import type { Design, Msg, TestReport, TestSettings } from "../build/types";
import { judge, type Strong } from "./judge";
import { strongReport } from "./report";
import { times, type Blocks } from "./sparse";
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
/** What the sideways check of the twisted steel bar gave before it told of its progress, N·mm. */
const SIDEWAYS = 8398855.32932438;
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

describe("the sums for a twisted bar take less work, and say how far they are (W14)", () => {
  const twisted = () => make(bar({ length: 1000, width: 20, height: 20 }), { material: "steel", making: "cut" }, { held: "left", where: "right", way: "twist", margin: 2, kg: 0, turn: 100 });

  it("the same numbers to the last digit, with far fewer looks at every place on the skin, and news of every stage of a round", () => {
    const design = twisted();
    const asked = ask(k, design);
    asked.job.most = 2500;
    // Every look at a place asks how much of its strength is used there.
    let looks = 0;
    const { used } = asked.job.limits;
    asked.job.limits = { ...asked.job.limits, used: (...all) => { looks += 1; return used(...all); } };
    const shares: number[] = [];
    const strong = judge(asked, (share) => shares.push(share));
    const report = strongReport(design, asked, strong);
    // As before the work was cut down: not one digit moved.
    expect(strong.points).toBe(3975);
    // The range alone moved once since, by 0.17 %: metal is now read no deeper than the part is thick at that place (B11-1). By hand the bar,
    // 20 x 20 of steel (250 MPa pulled, 250 / 1.732 = 144 MPa sheared), starts to give at 0.208 x 20^3 x 144 = 240 N·m and turns freely at
    // 20^3 / 3 x 144 = 385 N·m: the low end lies between the two, and what is called safe is under half of the second.
    expect(range(report)[0]).toBeCloseTo(297.80887594844825, 9);
    expect(range(report)[1]).toBeCloseTo(438.87623823981846, 9);
    expect(range(report)[0]).toBeGreaterThan(240);
    expect(range(report)[0]).toBeLessThan(385);
    expect(2 * report.safeKg!).toBeLessThan(385);
    expect(report.safeKg!).toBeCloseTo(156.60241422250448, 9);
    expect(strong.turns / 5.719421444968116e-7).toBeCloseTo(1, 11);
    // Finding the twist that breaks it went over all 52 896 places 22 times a round: four times more, again and again, from 1 N·mm up. Now 14 times.
    expect(looks).toBeLessThan(1_700_000);
    // A round used to be heard of once, at its end: the bar on the page stood still for seconds. Now at five stages of each.
    for (let i = 1; i < shares.length; i += 1) expect(shares[i]).toBeGreaterThanOrEqual(shares[i - 1]);
    expect(shares.filter((share) => share < 0.25 * 0.85 - 1e-9).length).toBeGreaterThanOrEqual(4);
    expect(shares[shares.length - 1]).toBe(1);
  }, 120_000);

  it("sums written out for groups of three and six give the same as plain ones, to the last bit", () => {
    // A made-up table of groups, r down and c across, and the plain sum: row by row, group by group, left to right.
    let seed = 7;
    const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
    for (const [r, c] of [[3, 3], [3, 6], [6, 3], [6, 6], [2, 5]]) {
      const [rows, cols] = [40, 31];
      const start = [0];
      const col: number[] = [];
      for (let i = 0; i < rows; i += 1) { for (let j = 0; j < cols; j += 1) if ((i * 7 + j * 3) % 5 < 2) col.push(j); start.push(col.length); }
      const a: Blocks = { rows, cols, r, c, start: Int32Array.from(start), col: Int32Array.from(col), val: Float64Array.from({ length: col.length * r * c }, next) };
      const x = Float64Array.from({ length: cols * c }, next);
      const y = new Float64Array(rows * r);
      times(a, x, y);
      for (let i = 0; i < rows; i += 1) for (let u = 0; u < r; u += 1) {
        let sum = 0;
        if (r === 3 && c === 3) for (let n = start[i]; n < start[i + 1]; n += 1) { const p = (n * r + u) * c; sum += a.val[p] * x[col[n] * 3] + a.val[p + 1] * x[col[n] * 3 + 1] + a.val[p + 2] * x[col[n] * 3 + 2]; }
        else for (let n = start[i]; n < start[i + 1]; n += 1) for (let v = 0; v < c; v += 1) sum += a.val[(n * r + u) * c + v] * x[col[n] * c + v];
        expect(y[i * r + u], `${r} by ${c}, row ${i}`).toBe(sum);
      }
    }
  });
});

describe("the sideways check at the end of the sums says how far it is (W16)", () => {
  it("between 85 % and the end the bar on the page moves on, and the answer is the same to the last bit", () => {
    const design = make(bar({ length: 1000, width: 20, height: 20 }), { material: "steel", making: "cut" }, { held: "left", where: "right", way: "twist", margin: 2, kg: 0, turn: 100 });
    const asked = ask(k, design);
    asked.job.most = 2500;
    const shares: number[] = [];
    const strong = judge(asked, (share) => shares.push(share));
    // The rounds end at 85 %. The check for giving way sideways comes after them: setting it up, one sum for the push, then round after round.
    const late = shares.filter((share) => share > 0.85 + 1e-9);
    expect(shares.filter((share) => Math.abs(share - 0.85) < 1e-9).length).toBeGreaterThanOrEqual(1);
    expect(late[late.length - 1]).toBe(1);
    expect(new Set(late).size).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < shares.length; i += 1) expect(shares[i]).toBeGreaterThanOrEqual(shares[i - 1]);
    for (const share of late) expect(share).toBeLessThanOrEqual(1);
    // The page hears of a share only when it is more than 2 % further than the last it heard of: it still hears of at least four on the way.
    let [last, heard] = [0.85, 0];
    for (const share of late) if (share > last + 0.02) { last = share; heard += 1; }
    expect(heard).toBeGreaterThanOrEqual(4);
    // No step is a jump of more than 6 % of the whole.
    [0.85, ...late].forEach((share, i, all) => { if (i) expect(share - all[i - 1]).toBeLessThanOrEqual(0.06 + 1e-9); });
    // Telling changes nothing that is worked out.
    expect(strong.sideways).toBe(SIDEWAYS);
    expect(strong.points).toBe(3975);
    expect(strong.turns / 5.719421444968116e-7).toBeCloseTo(1, 11);
  }, 120_000);
});
