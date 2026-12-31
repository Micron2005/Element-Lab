import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import type { Fix } from "../build/fix";
import { factsOfDesign } from "../build/real";
import { resolveDesign } from "../build/resolve";
import { trackShapes, type Kernel } from "../build/shape";
import { runTest } from "../build/tests";
import type { Design, Msg, Part, TestReport } from "../build/types";
import { tr } from "../i18n";
import { holdsOnPage, judgeDesign, shownFor, tryFixes } from "./fixes";
import { judge, SOFT_WAIT } from "./judge";
import { seeksFixes, strongReport, type StrongReport } from "./report";
import { ask, make, say, step } from "./testkit";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

type Amount = Msg & { vars: { n: number } };
/** Both ends of "a real one most likely gives way at". */
const range = (report: TestReport): [number, number] => {
  const { low, high } = report.numbers.find((item) => item.label.key === "build.number.breaks")!.value.vars as unknown as Record<"low" | "high", Amount>;
  return [low.vars.n, high.vars.n];
};
/** What the solver says of a design, `quick`: with few bricks. */
const solved = (design: Design, quick = false): StrongReport => { const asked = ask(k, design); return strongReport(design, asked, judge(asked, () => {}, quick)); };
const byFormula = (design: Design) => runTest(design, "load") as StrongReport;

describe("a bracket hangs on its screw and leans on the wall, which only pushes back (B1)", () => {
  const bracket = (screw = 4) => step("bracket", { arm: 60, height: 50, width: 25, thick: 5, corner: 4, screw, edge: 0 });
  const hole = () => step("hole", { across: 3, depth: 10 }, { along: "z" }, { op: "cut", at: ["45", "0", "0"] });
  const of = (part: Partial<Part>, kg: number, holed = false, screw = 4) => make(bracket(screw), part, { kg }, holed ? [hole()] : []);
  const pineAlongArm: Partial<Part> = { material: "pine", making: "cut", grain: "x" };

  it("pine with the grain along the arm and a 3 mm hole in the arm: the back splits across its grain, as by hand, and not 21 times later", () => {
    // By hand: the back bends across the grain at the inside corner. 24.5 N x 55 mm / (25 x 5 x 5 / 6 mm3) = 12.9 MPa against 2.1 MPa:
    // it splits at about 0.4 kg, and with a margin of 2 the formula for the plain bracket allows 0.19 kg.
    const plain = byFormula(of(pineAlongArm, 2.5));
    expect(plain.verdict).toBe("fail");
    expect(plain.safeKg).toBeCloseTo(0.189, 2);
    const report = solved(of(pineAlongArm, 2.5, true));
    expect(report.verdict).toBe("fail");
    expect(report.findings.find((item) => item.id === "strength")!.text.key).toBe("build.strong.check.grain");
    // Before: safe to 4.08 kg. Now inside what the formula says a real one gives way at (0.23 kg to 0.57 kg).
    expect(report.safeKg!).toBeGreaterThan(0.19 * 0.9);
    expect(report.safeKg!).toBeLessThan(range(plain)[1]);
    const [low, high] = range(report);
    expect(low).toBeLessThan(0.41);
    expect(high).toBeGreaterThan(0.41);
    // The page says how it is held, in both languages, and no longer that the end cannot tilt.
    const notes = report.notes.map((note) => note.key);
    expect(notes).toContain("build.strong.note.leans");
    expect(notes).toContain("build.load.note.screws");
    expect(notes).not.toContain("build.load.note.fixed");
    expect(tr("en", "build.strong.note.leans")).toContain("only pushing back");
    expect(tr("es", "build.strong.note.leans").length).toBeLessThanOrEqual(220);
  }, 120_000);

  it.each<[string, Partial<Part>]>([
    ["pine, grain along the arm", { material: "pine", making: "cut", grain: "x" }],
    ["pine, grain along the back", { material: "pine", making: "cut", grain: "z" }],
    ["PLA printed on its side", { material: "pla", making: "printed", up: "y" }],
    ["PLA printed standing, layers across the back", { material: "pla", making: "printed", up: "z" }],
    ["steel", { material: "steel", making: "cut" }],
  ])("%s: formula and solver agree on the plain bracket within the range the formula states, with and without a small hole", (_, part) => {
    const formula = byFormula(of(part, 1));
    const [low, high] = range(formula);
    for (const holed of [false, true]) {
      const report = solved(of(part, 1, holed), true);
      // The load to count on by the solver is not above what the formula says a real one gives way at, and not under two thirds of the formula's.
      expect(report.safeKg!).toBeLessThan(high);
      expect(report.safeKg!).toBeGreaterThan(formula.safeKg! * 0.66);
      // And the two ranges for a real one overlap.
      const [from, to] = range(report);
      expect(from).toBeLessThan(high);
      expect(to).toBeGreaterThan(low);
      // Never the many times that came of a foot glued to the wall.
      expect(report.safeKg! / formula.safeKg!).toBeLessThan(1.75);
    }
  }, 120_000);

  it("a bracket printed hollow does not read stronger than the same one solid", () => {
    const solid = byFormula(of({ material: "pla", making: "printed", up: "y" }, 1));
    const hollow = solved(of({ material: "pla", making: "printed", up: "y", hollowInfill: true }, 1), true);
    const full = solved(of({ material: "pla", making: "printed", up: "y" }, 1), true);
    expect(hollow.safeKg!).toBeLessThan(solid.safeKg!);
    expect(hollow.safeKg!).toBeLessThan(full.safeKg!);
  }, 120_000);

  it("without screw holes it is held along the far end of its back, not glued on all over: the back still carries the bend", () => {
    const formula = byFormula(of(pineAlongArm, 1, false, 0));
    const report = solved(of(pineAlongArm, 1, false, 0), true);
    // Before: 3.3 kg against the formula's 0.2 kg.
    expect(report.verdict).toBe("fail");
    expect(report.safeKg! / formula.safeKg!).toBeLessThan(1.75);
    expect(report.safeKg! / formula.safeKg!).toBeGreaterThan(0.66);
    // The formula counts the back as giving too, up to its top end.
    const sag = (r: TestReport) => (r.findings.find((item) => item.id === "droop")!.text.vars!.droop as { mm: number }).mm;
    expect(sag(byFormula(of({ material: "pla", making: "printed", up: "y" }, 1, false, 0)))).toBeGreaterThan(sag(byFormula(of({ material: "pla", making: "printed", up: "y" }, 1))));
  }, 120_000);

  it("a push straight at the wall is held by all of the back, and a pull away from it by every screw", () => {
    const at = (way: "in" | "out") => ask(k, make(bracket(), { material: "pla", making: "printed", up: "y" }, { kg: 1, way })).job.hold;
    expect(at("out").map((region) => (region.kind === "bores" ? `${region.bores.length} screws` : region.kind))).toEqual(["2 screws", "leans"]);
    expect(at("in").map((region) => (region.kind === "bores" ? `${region.bores.length} screws` : region.kind))).toEqual(["2 screws", "leans"]);
    const down = ask(k, make(bracket(), { material: "pla", making: "printed", up: "y" }, { kg: 1 })).job.hold;
    expect(down.map((region) => (region.kind === "bores" ? `${region.bores.length} screws` : region.kind))).toEqual(["1 screws", "leans"]);
    // Pushed into the wall it does not come loose: the wall holds it.
    const pressed = solved(make(bracket(), { material: "pla", making: "printed", up: "y" }, { kg: 1, way: "in" }), true);
    expect(pressed.verdict).toBe("pass");
  }, 120_000);
});

/** What the page shows for a design, worked out here step by step: the formulas, with the solver's answer handed in as on the page. */
const onPage = (design: Design): StrongReport => { const asked = ask(k, design); return runTest(design, "load", null, resolveDesign(design), judge(asked), asked) as StrongReport; };
class Enough extends Error {}
/** The first changes that the search for fixes offers. */
const firstFixes = (design: Design, count: number): Fix[] => {
  const free = trackShapes(k);
  const found: Fix[] = [];
  try {
    const report = judgeDesign(k, design, design.parts[0].id)!;
    free();
    expect(report.verdict).toBe("fail");
    tryFixes(k, design, design.parts[0].id, report, (fix) => { found.push(fix); }, () => { free(); if (found.length >= count) throw new Enough(); });
  } catch (error) {
    if (!(error instanceof Enough)) throw error;
  } finally {
    free();
  }
  return found;
};

describe("a fix is offered only if it passes the very test the page shows for it afterwards (B2, B3, B10)", () => {
  const hollowBar = () => make(step("bar", { length: 100, width: 20, height: 5, edge: 0 }), { material: "pla", making: "printed", up: "z", hollowInfill: true }, { kg: 0.703 });

  it("a hollow bar: 'Print it solid' is not offered, because solid it is judged by the formulas and sags 5.05 mm against 5", () => {
    // By hand, solid: 0.703 x 9.81 x 100^3 / (3 x 2200 x 20 x 5^3 / 12) = 5.02 mm from the weight, with its own weight 5.05 mm. The limit is 100 / 20 = 5 mm.
    const solid = { ...hollowBar(), parts: hollowBar().parts.map((part) => ({ ...part, hollowInfill: false })) };
    const page = onPage(solid);
    expect(page.verdict).toBe("fail");
    expect(page.headline.key).toBe("build.load.fail.droop");
    // The answer a fix is tried with is the page's, and not the solver's alone, which lets it pass.
    const tried = shownFor(k, solid, solid.parts[0].id)!;
    expect(tried.verdict).toBe("fail");
    expect(tried.headline.key).toBe(page.headline.key);
    const [first] = firstFixes(hollowBar(), 1);
    expect(first.id).not.toBe("solid");
    expect(onPage(first.design).verdict).toBe("pass");
  }, 200_000);

  it("an aluminium tube: a fix is tried with the page's own bricks, so 'outside width 20 to 30.5 mm' (29.7 kg on the page, not 30) is not let through", () => {
    const tube = (outside: number) => make(step("tube", { outside, wall: 1, length: 300, floor: 0 }), { material: "aluminium", making: "cut", turn: ["0", "90", "0"] }, { kg: 30 });
    const design = tube(30.5);
    const page = onPage(design);
    expect(page.verdict).toBe("fail");
    expect(page.safeKg!).toBeGreaterThan(29);
    expect(page.safeKg!).toBeLessThan(30);
    const tried = judgeDesign(k, design, design.parts[0].id)!;
    expect(tried.verdict).toBe("fail");
    expect(tried.safeKg!).toBeCloseTo(page.safeKg!, 6);
    expect(holdsOnPage(shownFor(k, design, design.parts[0].id))).toBe(false);
  }, 200_000);
});

describe("a pass does not sit above the lower of the two safe weights without the headline saying so (B8)", () => {
  it("a bar printed on end: the formulas allow 0.59 kg, the second way 0.55 kg, and at 0.57 kg the headline says which to count on", () => {
    // By hand: layers hold 14 MPa, stress 6 x F x 100 / (20 x 5 x 5) = 1.2 F MPa: comes apart at 11.7 N = 1.19 kg, 0.59 kg with a margin of 2.
    const bar = (kg: number) => make(step("bar", { length: 100, width: 20, height: 5, edge: 0 }), { material: "pla", making: "printed", up: "x" }, { kg });
    const close = onPage(bar(0.57)) as StrongReport & { lowerKg?: number };
    expect(byFormula(bar(0.57)).verdict).toBe("pass");
    expect(byFormula(bar(0.57)).safeKg!).toBeCloseTo(0.59, 2);
    expect(close.verdict).toBe("pass");
    expect(close.headline.key).toBe("build.load.passLower");
    expect(close.lowerKg!).toBeGreaterThan(0.5);
    expect(close.lowerKg!).toBeLessThan(0.57);
    expect(tr("en", "build.load.passLower", { part: "P", kg: 0.57, lower: 0.55 })).toContain("Count on 0.55 kg");
    expect(holdsOnPage(close)).toBe(false);
    // The row of numbers shows the lower weight beside the formulas' own, and not the higher one alone.
    const rows = close.numbers.map((item) => [item.label.key, (item.value.vars as { n?: number } | undefined)?.n]);
    expect(rows[0]).toEqual(["build.number.safeLoad", byFormula(bar(0.57)).safeKg]);
    expect(rows[1]).toEqual(["build.load.number.safeSecond", close.lowerKg]);
    say(close);
    // Under both, nothing is added.
    const under = onPage(bar(0.5)) as StrongReport & { lowerKg?: number };
    expect(under.headline.key).toBe("build.load.pass");
    expect(under.lowerKg).toBeUndefined();
    expect(under.numbers.map((item) => item.label.key)).not.toContain("build.load.number.safeSecond");
    expect(holdsOnPage(under)).toBe(true);
  }, 120_000);
});

describe("a rubbery part gets an answer inside the stated wait at any load, with progress (B4)", () => {
  it("a TPU strip pulled with 20 kg: an answer within half a minute, the bar moving all the while, and what was seen told at the pull it was seen at", () => {
    const design = make(step("bar", { length: 100, width: 10, height: 2, edge: 0 }), { material: "tpu", making: "printed", up: "z" }, { kg: 20, way: "out" });
    const asked = ask(k, design);
    const shares: number[] = [];
    const strong = judge(asked, (share) => { shares.push(share); });
    // Before: 45 s to 56 s, and nothing between 45 % and 90 % of the bar.
    expect(strong.ms).toBeLessThan(SOFT_WAIT + 5000);
    expect(SOFT_WAIT).toBe(30_000);
    expect([...shares].sort((a, b) => a - b)).toEqual(shares);
    const steps = shares.map((share, i) => share - (shares[i - 1] ?? 0));
    expect(Math.max(...steps)).toBeLessThan(0.3);
    expect(new Set(shares.map((share) => Math.round(share * 20))).size).toBeGreaterThan(6);
    const report = strongReport(design, asked, strong);
    say(report);
    if (strong.bent!.stopped === "slow") {
      // It did not get to 20 kg in time: nothing is said of 20 kg that was not seen.
      const reached = strong.bent!.steps[strong.bent!.steps.length - 1].force / 9.81;
      expect(reached).toBeLessThan(20);
      expect(report.verdict).toBe("fail");
      expect(report.headline.key).toBe("build.strong.fail.droop");
      expect((report.headline.vars!.load as Msg).vars!.n).toBeCloseTo(reached, 6);
      expect(report.findings.find((item) => item.id === "not-followed")!.level).toBe("unknown");
      expect(report.findings.some((item) => item.id === "runs-away")).toBe(false);
      expect(report.notes.map((note) => note.key)).toContain("build.strong.note.slow");
    } else {
      expect(strong.bent!.steps.some((item) => item.force >= 20 * 9.81 * 0.999)).toBe(true);
    }
  }, 120_000);

  it("what stopped it is told in words: followed part of the way with nothing wrong yet is neither a pass nor a fail", () => {
    const design = make(step("bar", { length: 100, width: 10, height: 2, edge: 0 }), { material: "tpu", making: "printed", up: "z" }, { kg: 2, way: "out", droop: 1 });
    const asked = ask(k, design);
    const strong = judge(asked);
    expect(strong.bent!.stopped === null || strong.bent!.stopped === "late").toBe(true);
    // The same sums, had the time run out at half the pull.
    const half = { ...strong, bent: { ...strong.bent!, steps: strong.bent!.steps.filter((item) => item.force < 2 * 9.81 * 0.9), stopped: "slow" as const } };
    const report = strongReport(design, asked, half);
    say(report);
    expect(report.verdict).toBe("unknown");
    expect(report.headline.key).toBe("build.strong.slow");
    expect(tr("en", "build.strong.slow", { part: "P", load: "2 kg", reached: "1 kg", droop: "3 mm", gives: tr("en", "build.word.givesBy") })).toBe("P could not be followed as far as 2 kg in the half minute this test takes. Up to 1 kg it holds and gives by 3 mm.");
    // Torn at half the pull: it fails as torn, and is not said to have run away.
    const torn = { ...strong, bent: { ...strong.bent!, steps: strong.bent!.steps.filter((item) => item.force < 2 * 9.81 * 0.9).map((item) => ({ ...item, used: 1.2 })), stopped: "torn" as const } };
    const told = strongReport(design, asked, torn);
    say(told);
    expect(told.verdict).toBe("fail");
    expect(told.headline.key).toBe("build.strong.fail.stuff");
    expect(told.findings.some((item) => item.id === "runs-away")).toBe(false);
    expect(tr("es", "build.strong.trouble.slow", { part: "P" }).length).toBeLessThanOrEqual(220);
  }, 120_000);
});

describe("a part in pieces is said at once, and nothing is worked out (B5)", () => {
  const steel: Partial<Part> = { material: "steel", making: "cut" };
  const rod = () => step("bar", { length: 100, width: 10, height: 10, edge: 0 });
  const cases: [string, Design, string][] = [
    ["cut in two by a slot", make(rod(), steel, { kg: 1 }, [step("bar", { length: 5, width: 50, height: 50, edge: 0 }, {}, { op: "cut", at: ["0", "0", "-10"] })]), "47.5 mm × 10 mm × 10 mm"],
    ["a second bar beside it that does not touch", make(rod(), steel, { kg: 1 }, [step("bar", { length: 20, width: 10, height: 10, edge: 0 }, {}, { at: ["0", "50", "0"] })]), "20 mm × 10 mm × 10 mm"],
    ["a loose piece beyond the tip", make(rod(), steel, { kg: 1 }, [step("bar", { length: 20, width: 10, height: 10, edge: 0 }, {}, { at: ["80", "0", "0"] })]), "20 mm × 10 mm × 10 mm"],
  ];
  it.each(cases)("%s: the strength test fails with the loose piece's size, in well under a second, and never gives a sag", (_, design, size) => {
    const start = performance.now();
    const asked = ask(k, design);
    expect(asked.pieces?.length).toBe(2);
    let why = "";
    try { judge(asked); } catch (error) { why = (error as { why?: string }).why ?? "?"; }
    expect(why).toBe("pieces");
    // The page has the question before the solver has answered, and says it then. It says the same once the solver has.
    for (const solved of [null, { trouble: "pieces" as const }]) {
      const report = runTest(design, "load", null, resolveDesign(design), solved, asked);
      expect(report.verdict).toBe("fail");
      expect(report.headline.key).toBe("build.strong.pieces");
      expect(report.numbers).toEqual([]);
      // No size or material joins two pieces, so the page does not say that changes are being tried.
      expect(seeksFixes(report)).toBe(false);
      say(report);
      const text = tr("en", report.headline.key as Parameters<typeof tr>[1], Object.fromEntries(Object.entries(report.headline.vars ?? {}).map(([key, value]) => [key, typeof value === "object" && "mm" in value ? `${value.mm} mm` : typeof value === "object" ? "P" : value])) as Record<string, string | number>);
      expect(text).toContain(size);
      expect(text).toContain("check that all its pieces touch");
    }
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("without the mesh, what the finished shape says is used: a bar beside a loose block is not called safe by the formula", () => {
    const design = cases[1][1];
    const resolved = resolveDesign(design);
    expect(runTest(design, "load").headline.key).not.toBe("build.strong.pieces");
    const facts = factsOfDesign(k, resolved);
    const report = runTest(design, "load", null, resolved, undefined, undefined, undefined, facts);
    expect(report.verdict).toBe("fail");
    expect(report.headline.key).toBe("build.strong.pieces");
  });

  it("a whole part is not held up: one piece, and the answer as before", () => {
    const asked = ask(k, make(rod(), steel, { kg: 1 }));
    expect(asked.pieces).toBeUndefined();
    // A ball with a hollow in it is one piece with two skins.
    const hollow = ask(k, make(step("ball", { across: 40 }), steel, { kg: 1 }, [step("ball", { across: 30 }, {}, { op: "cut", at: ["0", "0", "5"] })]));
    expect(hollow.pieces).toBeUndefined();
    // A whole part that breaks is one that changes are tried for.
    const broken = solved(make(rod(), { material: "pla", making: "printed", up: "x" }, { kg: 500, way: "right" }), true);
    expect(broken.verdict).toBe("fail");
    expect(seeksFixes(broken)).toBe(true);
  });
});

describe("what the solver's numbers are called fits what was asked (B9)", () => {
  const labels = (report: TestReport) => report.numbers.map((item) => item.label.key);
  it("a twist is given as a safe twist, not as a safe weight", () => {
    const report = solved(make(step("bar", { length: 100, width: 10, height: 10, edge: 0 }), { material: "steel", making: "cut" }, { way: "twist", kg: 1 }), true);
    expect(labels(report)).toContain("build.strong.number.safeTwist");
    expect(labels(report)).not.toContain("build.number.safeLoad");
    say(report);
  });
  it("a straight pull gives, it does not sag", () => {
    const report = solved(make(step("bar", { length: 100, width: 10, height: 10, edge: 0 }), { material: "steel", making: "cut" }, { way: "right", kg: 50 }), true);
    expect(labels(report)).toContain("build.strong.number.gives");
    expect(labels(report)).not.toContain("build.number.droop");
    expect(report.findings.find((item) => item.id === "droop")?.text.key).toBe("build.strong.check.gives");
    say(report);
  });
  it("a push down still sags", () => {
    const report = solved(make(step("box", { length: 80, width: 50, height: 30, wall: 2, floor: 2, corners: 0, edge: 0 }), { material: "pla", making: "printed", up: "z" }, { kg: 1 }), true);
    expect(labels(report)).toContain("build.number.droop");
    expect(labels(report)).toContain("build.number.safeLoad");
  });
  it("Spanish says 'intervalo' for a range, not 'margen', which is the safety margin", () => {
    expect(tr("es", "build.strong.note.unsettled", { percent: 12 })).toContain("intervalo");
    expect(tr("es", "build.strong.note.unsettled", { percent: 12 })).not.toContain("margen");
  });
});
