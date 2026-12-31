import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { resolveDesign } from "../build/resolve";
import { buildDesign, meshOf, type Kernel } from "../build/shape";
import { runTest } from "../build/tests";
import { newCopies } from "../build/doc";
import type { Design, Msg, Part, Step, TestReport } from "../build/types";
import { tr } from "../i18n";
import { makeSay } from "../build/format";
import { bendsEasyWay } from "./bend";
import { cutUp, trianglesOf } from "./grid";
import { sharpInside } from "./field";
import { backOf, boresOf, judge, stuffIn, type Strong } from "./judge";
import { deepOf, notchFactor } from "./limits";
import { stockOf } from "../build/mixes";
import { strongReport, type StrongReport } from "./report";
import { ask, make, say, step } from "./testkit";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

const en = makeSay((key, vars) => tr("en", key as Parameters<typeof tr>[1], vars), "en-US", "mm");
const es = makeSay((key, vars) => tr("es", key as Parameters<typeof tr>[1], vars), "es", "mm");
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
const solved = (design: Design, quick = false): { report: StrongReport; strong: Strong } => { const asked = ask(k, design); const strong = judge(asked, () => {}, quick); return { report: strongReport(design, asked, strong), strong }; };
/** What the page shows: the formulas where they can answer, with the solver's answer beside them. */
const onPage = (design: Design, strong: Strong): TestReport => runTest(design, "load", null, resolveDesign(design), strong, ask(k, design));
const bar = (length: number, width: number, height: number) => step("bar", { length, width, height, edge: 0 });
const meshed = (design: Design) => { const resolved = resolveDesign(design); return trianglesOf(meshOf(buildDesign(k, resolved).get(resolved.parts[0].id)!.shape)); };
const alu = { material: "aluminium", making: "cut" } as const;

describe("a strip bent the easy way sags, and never gives way sideways (B9-2)", () => {
  it("knows which shapes have nowhere to fall over to: by how far their stuff lies from the middle, along the push and across it", () => {
    const down = [0, 0, -1];
    // Lying flat, 10 wide and 2 thick: wider across the push than deep along it.
    expect(bendsEasyWay(meshed(make(bar(500, 10, 2), alu, {})), down)).toBe(true);
    // The same strip on its edge is deeper than wide: that one twists and flops over.
    expect(bendsEasyWay(meshed(make(bar(500, 2, 10), alu, {})), down)).toBe(false);
    // Pressed on its end like a ruler, whichever way it lies: deepest along the push.
    expect(bendsEasyWay(meshed(make(bar(500, 10, 2), alu, {})), [1, 0, 0])).toBe(false);
    // Pushed sideways in its own plane, the flat strip is a tall thin beam again.
    expect(bendsEasyWay(meshed(make(bar(500, 10, 2), alu, {})), [0, 1, 0])).toBe(false);
    // Square and round bars, and a sheet, have no easier way to go.
    expect(bendsEasyWay(meshed(make(bar(500, 10, 10), alu, {})), down)).toBe(true);
    expect(bendsEasyWay(meshed(make(step("bar", { length: 500, width: 10, height: 10 }, { shape: "round" }), alu, {})), down)).toBe(true);
    expect(bendsEasyWay(meshed(make(step("plate", { length: 300, width: 300, thick: 1, corners: 0, edge: 0 }), alu, {})), down)).toBe(true);
    // A bracket is deeper than it is wide, and a twist has no way to ask about.
    expect(bendsEasyWay(meshed(make(step("bracket", { arm: 60, height: 50, width: 25, thick: 5, corner: 4, screw: 4, edge: 0 }), alu, {})), down)).toBe(false);
    expect(bendsEasyWay(meshed(make(bar(500, 10, 2), alu, {})), null)).toBe(false);
  });

  it("500 x 10 x 2 mm of aluminium on two supports: no sideways finding, and the safe weight of the hand sum", () => {
    // By hand: the weight in the middle bends it by F L / 4, its own weight (0.53 N/m) by 16.6 N mm. Z = 10 x 2 x 2 / 6 = 6.67 mm3.
    // Half of 276 MPa is 138: (138 - 2.5) / (245.25 / 6.67) x 0.2 kg = 0.74 kg.
    const design = make(bar(500, 10, 2), alu, { kg: 0.2, held: "both", where: "tip", droop: 2 });
    const { report, strong } = solved(design);
    expect(strong.sideways).toBe(Infinity);
    expect(strong.sidewaysUnsure).toBeUndefined();
    expect(report.findings.map((item) => item.id)).toEqual(["strength", "droop"]);
    expect(report.verdict).toBe("pass");
    expect(report.safeKg! / 0.736).toBeGreaterThan(0.95);
    expect(report.safeKg! / 0.736).toBeLessThan(1.1);
    say(report);
  }, 60_000);

  it("2000 x 10 x 2 mm: the page counts on the 0.13 kg of the hand sum, not on 0 kg", () => {
    // By hand: own weight 0.53 N/m x 2 m bends it by w L L / 8 = 265 N mm, which is 39.7 MPa. That leaves (138 - 39.7) MPa for the weight:
    // 98.3 x 6.67 x 4 / 2000 = 1.31 N = 0.134 kg. Before, a sideways collapse was reported at 0.0 N and the page said "Count on 0 kg".
    const design = make(bar(2000, 10, 2), alu, { kg: 0.05, held: "both", where: "tip", droop: 2 });
    const { report, strong } = solved(design);
    expect(strong.sideways).toBe(Infinity);
    expect(report.verdict).toBe("pass");
    expect(report.findings.some((item) => item.id === "sideways")).toBe(false);
    expect(report.safeKg! / 0.134).toBeGreaterThan(0.9);
    expect(report.safeKg! / 0.134).toBeLessThan(1.1);
    const page = onPage(design, strong);
    expect(page.verdict).toBe("pass");
    expect(page.headline.key).toBe("build.load.pass");
    expect(plain(en(page.headline))).not.toMatch(/Count on|0 kg\b(?!\.\d)/);
    expect(page.numbers.map((item) => item.label.key)).not.toContain("build.load.number.safeSecond");
    say(page);
  }, 90_000);

  it("a strip on its edge still twists and flops over where the hand sum says", () => {
    // By hand, held at one end with the weight at the tip: 4.013 x sqrt(E Iy x G J) / L^2. Iy = 10 x 2^3 / 12 = 6.67 mm4,
    // J = 10 x 2^3 / 3 x (1 - 0.63 x 0.2) = 23.3 mm4, E = 68.9 GPa, G = 26 GPa: 4.013 x 5.28e5 / 2000^2 = 0.53 N.
    const { strong } = solved(make(bar(2000, 2, 10), alu, { kg: 0.02, droop: 500 }));
    expect(strong.sidewaysUnsure).toBeUndefined();
    expect(strong.sideways / 0.53).toBeGreaterThan(0.85);
    expect(strong.sideways / 0.53).toBeLessThan(1.3);
  }, 60_000);

  it("a sideways sum that did not settle is said not to have been made: no load of 0, no pass, no made-up failure", () => {
    const design = make(bar(300, 4, 20), alu, { kg: 0.5, droop: 50 });
    const asked = ask(k, design);
    const strong: Strong = { ...judge(asked, () => {}, true), sidewaysUnsure: true };
    const report = strongReport(design, asked, strong);
    expect(report.verdict).toBe("unknown");
    expect(report.blame).toBe("limit");
    expect(report.headline.key).toBe("build.strong.sidewaysUnknown");
    expect(report.findings.find((item) => item.id === "sideways-unknown")).toMatchObject({ level: "unknown" });
    expect(report.findings.some((item) => item.id === "sideways")).toBe(false);
    // What its material and its sag allow is still told, and is not 0.
    expect(report.safeKg!).toBeGreaterThan(0.5);
    expect(plain(en(report.headline))).toMatch(/^P holds 0\.5 kg as far as its material goes, and sags [\d.]+ mm\. /);
    expect(plain(en(report.headline))).toContain("Whether it gives way sideways first, all at once, could not be worked out");
    for (const one of [en, es]) for (const text of [report.headline, ...report.findings.map((item) => item.text)]) expect(one(text).length, text.key).toBeLessThanOrEqual(220);
    say(report);
    // And the same answer with a sum that failed outright is still a failure by what did fail.
    const heavy = make(bar(300, 4, 20), alu, { kg: 500, droop: 50 });
    const failed = strongReport(heavy, ask(k, heavy), { ...judge(ask(k, heavy), () => {}, true), sidewaysUnsure: true });
    expect(failed.verdict).toBe("fail");
    expect(failed.findings.some((item) => item.id === "sideways-unknown")).toBe(true);
  }, 60_000);
});

type Amount = Msg & { vars: { n: number } };
/** Both ends of "a real one most likely gives way at". */
const range = (report: TestReport): [number, number] => {
  const { low, high } = report.numbers.find((item) => item.label.key === "build.number.breaks")!.value.vars as unknown as Record<"low" | "high", Amount>;
  return [low.vars.n, high.vars.n];
};
const keys = (report: TestReport) => report.notes.map((note) => note.key);
const steel = { material: "steel", making: "cut" } as const;

describe("a part screwed on through holes in its flat back has that back against the wall (B9-3, B11)", () => {
  const bracket = (held: "one" | "holes", extra: Step[] = []) => make(step("bracket", { arm: 60, height: 50, width: 25, thick: 5, corner: 4, screw: 4, edge: 0 }), steel, { kg: 20, held }, extra);
  /** A J-hook cut from 10 mm steel: a stem 6 wide and 60 tall against the wall, screws through the stem, the weight in the hook. */
  const hook = (holes: number[]) => make(step("drawn", { height: 10, edge: 0, twist: 0 }, { made: "pulled", line: "straight" }, { outline: [[0, 0], [30, 0], [30, 20], [24, 20], [24, 6], [6, 6], [6, 60], [0, 60]].map(([x, y]) => ({ x, y, r: 0 })) } as Partial<Step>),
    { ...steel, turn: ["90", "0", "0"] }, { kg: 20, held: "holes", where: "picked", whereAt: [[15, 6, 5]] }, holes.map((y) => step("hole", { across: 4, depth: 30 }, { along: "x" }, { at: ["3", String(y), "5"] })));
  const plate = () => make(step("plate", { length: 120, width: 120, thick: 4, corners: 0, edge: 0 }), alu, { kg: 50, held: "holes", where: "spread" },
    [step("hole", { across: 5, depth: 30 }, { along: "z" }, { at: ["-50", "-50", "0"], copies: { ...newCopies("row", "mm"), count: "2", gap: "100", rows: "2", rowGap: "100" } })]);
  const backIn = (design: Design) => { const target = resolveDesign(design).parts[0]; return backOf(meshed(design), boresOf(target)); };

  it("finds the back: the one flat outer face the holes open on, and none where a plate has two", () => {
    expect(backIn(bracket("holes"))!.toward).toEqual([-1, 0, 0]);
    expect(backIn(bracket("holes"))!.bores).toHaveLength(2);
    expect(backIn(hook([52, 40]))!.toward).toEqual([-1, 0, 0]);
    // Holes right through a flat plate open on both faces: nothing says which one is the back.
    expect(boresOf(resolveDesign(plate()).parts[0])).toHaveLength(4);
    expect(backIn(plate())).toBeNull();
    // A hole down through the arm opens on the underside. Most holes still open on the back.
    const holed = bracket("holes", [step("hole", { across: 3, depth: 10 }, { along: "z" }, { op: "cut", at: ["45", "0", "0"] })]);
    expect(backIn(holed)!.toward).toEqual([-1, 0, 0]);
  });

  it("steel bracket 60/50/25/5 with 20 kg: by its holes and by its back are one answer, and the range holds the hand sum", () => {
    // By hand the bracket gives way at 45 to 48 kg. Before, by its holes it failed at 15.6 kg with a range of 29.4 to 44.2 kg: the back was
    // held at its two holes with no wall behind it, while the note spoke of a wall.
    const [back, holes] = [bracket("one"), bracket("holes")].map((design) => ({ design, ...solved(design) }));
    expect(holes.report.verdict).toBe("pass");
    expect(holes.report.safeKg!).toBeCloseTo(back.report.safeKg!, 6);
    expect(holes.report.safeKg!).toBeGreaterThan(20);
    expect(keys(holes.report)).toEqual(keys(back.report));
    expect(keys(holes.report)).toContain("build.strong.note.leans");
    // On the page both are the formula's bracket with the solver beside it: the same words and the same numbers.
    const [pageBack, pageHoles] = [back, holes].map((item) => onPage(item.design, item.strong));
    expect(pageHoles.verdict).toBe("pass");
    expect(en(pageHoles.headline)).toBe(en(pageBack.headline));
    expect(pageHoles.numbers.map((item) => en(item.value))).toEqual(pageBack.numbers.map((item) => en(item.value)));
    expect((pageHoles as StrongReport).safeKg!).toBeCloseTo(22.6, 1);
    const [low, high] = range(pageHoles);
    expect(low).toBeLessThan(45);
    expect(high).toBeGreaterThan(48);
    say(pageHoles);
  }, 90_000);

  it("a hook screwed on through its stem leans on the wall below the screw: the hand sum with the wall", () => {
    // By hand: the weight hangs 12 mm in front of the stem's middle and turns the hook's foot into the wall. The top screw (52 mm up) and
    // the wall at the foot make the couple: each F x 12 / 52. The stem bends most just above the hook, by F x 12 x 46 / 52 = 10.6 F, on
    // 6 x 10 mm: F / 60 + 10.6 F / 60 = 0.193 F. Steel yields at 250 MPa: 1,294 N = 132 kg, and half of that is 66 kg.
    // (With nothing behind the stem it would bend by 12 F at the lower hole: 35 kg.)
    const { report } = solved(hook([52, 40]));
    expect(report.verdict).toBe("pass");
    expect(report.safeKg! / 66).toBeGreaterThan(0.85);
    expect(report.safeKg! / 66).toBeLessThan(1.2);
    expect(keys(report)).toContain("build.strong.note.leans");
    expect(keys(report)).not.toContain("build.strong.note.single");
    say(report);
  }, 60_000);

  it("held by one screw alone, the page says that it is counted as not swinging round it (B11)", () => {
    const { report } = solved(hook([52]), true);
    expect(keys(report)).toContain("build.strong.note.single");
    const text = report.notes.find((note) => note.key === "build.strong.note.single")!;
    expect(en(text)).toBe("One screw alone holds it. It is counted as not swinging round that screw: a real one swings unless the screw is tight or something else stops it.");
    expect(es(text).length).toBeLessThanOrEqual(220);
    say(report);
    // Two screws, or a bracket with its two: no such note.
    expect(keys(solved(bracket("one"), true).report)).not.toContain("build.strong.note.single");
    // A short bracket has room for one screw only.
    const short = make(step("bracket", { arm: 60, height: 20, width: 25, thick: 5, corner: 0, screw: 4, edge: 0 }), steel, { kg: 2, held: "one" });
    expect(boresOf(resolveDesign(short).parts[0])).toHaveLength(1);
    const strong = solved(short, true);
    expect(keys(strong.report)).toContain("build.strong.note.single");
    // The page answers a plain bracket by formula: the note is there too, with the second way's answer beside it or without.
    expect(runTest(short, "load").notes.map((note) => note.key)).toContain("build.strong.note.single");
    expect(onPage(short, strong.strong).notes.map((note) => note.key).filter((key) => key === "build.strong.note.single")).toHaveLength(1);
    expect(runTest(bracket("one"), "load").notes.map((note) => note.key)).not.toContain("build.strong.note.single");
  }, 60_000);

  it("a plate on four screws with nothing behind it says so, and names no wall", () => {
    const { report } = solved(plate(), true);
    expect(keys(report)).toContain("build.strong.note.bare");
    expect(keys(report)).not.toContain("build.load.note.screws");
    expect(keys(report)).not.toContain("build.strong.note.leans");
    const text = report.notes.find((note) => note.key === "build.strong.note.bare")!;
    expect(en(text)).toContain("with nothing behind it");
    expect(es(text).length).toBeLessThanOrEqual(220);
    say(report);
  }, 60_000);
});

describe("one rule for an inside corner, for the formulas and for the solver (B9-4)", () => {
  const sharp = (part: Partial<Part>, corner: number, holed = false) => make(step("bracket", { arm: 60, height: 50, width: 25, thick: 5, corner, screw: 4, edge: 0 }), part, { kg: 3, droop: 8 },
    holed ? [step("hole", { across: 2, depth: 20 }, { along: "z" }, { at: ["55", "0", "0"] })] : []);
  const acrylic: Partial<Part> = { material: "acrylic", making: "cut" };
  const pla: Partial<Part> = { material: "pla", making: "printed", up: "y" };
  const deep = (part: Partial<Part>) => { const design = sharp(part, 0); return deepOf(stockOf(design, design.parts[0])!); };
  /** What the page says to count on. */
  const counted = (report: TestReport) => Math.min((report as StrongReport).safeKg ?? Infinity, (report as { lowerKg?: number }).lowerKg ?? Infinity);

  it("a corner counts as no sharper than the material can feel: acrylic 0.1 mm, PLA 1.2 mm, and metal takes no factor", () => {
    expect(deep(acrylic)).toBe(0.1);
    expect(deep(pla)).toBe(1.2);
    expect(deep(steel)).toBe(Infinity);
    // Roark's 0.907 (r / t)^(-1/3): a sharp corner in 5 mm of acrylic counts 3.3 times, in PLA 1.5 times (Ahmed and Susmel's length).
    expect(notchFactor(0.1, 0, 5)).toBeCloseTo(3.34, 1);
    expect(notchFactor(1.2, 0, 5)).toBeCloseTo(1.46, 1);
    expect(notchFactor(Infinity, 0, 5)).toBe(1);
    // A rounding larger than that counts as drawn, and a generous one takes the factor away.
    expect(notchFactor(0.1, 1, 5)).toBeCloseTo(0.907 * 0.2 ** -0.333, 6);
    expect(notchFactor(1.2, 1, 5)).toBe(notchFactor(1.2, 0, 5));
    expect(notchFactor(0.1, 5, 5)).toBe(1);
    for (const d of [0.1, 0.3, 1.2]) for (const r of [0, 0.2, 0.5, 1, 2, 4]) expect(notchFactor(d, r, 5)).toBeGreaterThanOrEqual(notchFactor(d, r + 0.5, 5));
  });

  it("finds the sharp inside corners of a skin, and none on a box or along a drawn rounding", () => {
    const corners = sharpInside(meshed(sharp(acrylic, 0)));
    // The one corner between arm and back, right across the width, in one piece or in a few.
    expect(corners.length).toBeGreaterThan(0);
    for (const { from, to, radius } of corners) { expect(radius).toBe(0); for (const p of [from, to]) { expect(p[0]).toBeCloseTo(5, 6); expect(p[2]).toBeCloseTo(5, 6); } }
    expect(corners.reduce((sum, { from, to }) => sum + Math.abs(to[1] - from[1]), 0)).toBeCloseTo(25, 6);
    expect(sharpInside(meshed(sharp(acrylic, 2)))).toHaveLength(0);
    expect(sharpInside(meshed(make(bar(100, 20, 10), alu, {})))).toHaveLength(0);
    // The rim of a hole is an outside corner: nothing to crack from.
    expect(sharpInside(meshed(make(bar(100, 20, 10), alu, {}, [step("hole", { across: 6, depth: 30 }, { along: "z" }, { op: "cut" })])))).toHaveLength(0);
  });

  it("the formulas use it: sharp acrylic stays where it was, sharp PLA is no longer judged like glass", () => {
    // By hand, 3 kg at the tip of a 55 mm arm 25 x 5 mm: 29.4 N x 55 mm / 104.2 mm3 = 15.5 MPa, plus a little for its own weight.
    // Acrylic holds 70 MPa: with 3.34 and a margin of 2 that is 2.19 kg. PLA printed with its layers along the arm holds 48 MPa:
    // with 1.46, 3.17 kg (before, with 3.34 for every plastic, 1.38 kg).
    const a = runTest(sharp(acrylic, 0), "load") as StrongReport;
    expect(a.verdict).toBe("fail");
    expect(a.safeKg!).toBeCloseTo(2.19, 1);
    const p = runTest(sharp(pla, 0), "load") as StrongReport;
    expect(p.verdict).toBe("pass");
    expect(p.safeKg! / 3.17).toBeGreaterThan(0.97);
    expect(p.safeKg! / 3.17).toBeLessThan(1.03);
    // Rounded by more than the material's own measure, nothing changed.
    expect((runTest(sharp(pla, 2), "load") as StrongReport).safeKg!).toBeCloseTo(3.76, 1);
    expect((runTest(sharp(acrylic, 2), "load") as StrongReport).safeKg!).toBeCloseTo(5.96, 1);
  });

  it.each([["acrylic, sharp", acrylic, 0, "fail"], ["acrylic, rounded 0.5 mm", acrylic, 0.5, "pass"], ["PLA, sharp", pla, 0, "pass"]] as const)(
    "a 2 mm hole at the tip of the arm, where nothing pulls, does not flip the verdict or move the weight to count on: %s", (_, part, corner, verdict) => {
      // Before: the plain bracket went by the formulas and the holed one by the bricks, which read a sharp corner 2.5 to 2.7 times milder:
      // acrylic 2.19 kg against 5.47 kg (fail turned into pass), PLA 1.38 kg against 3.70 kg.
      const [plain, holed] = [false, true].map((hole) => { const design = sharp(part, corner, hole); return onPage(design, solved(design).strong); });
      expect(plain.verdict).toBe(verdict);
      expect(holed.verdict).toBe(verdict);
      expect(holed.headline.key.startsWith("build.strong.")).toBe(true);
      const ratio = counted(holed) / counted(plain);
      // The page gives a real one a range of 1 to 2.6 or more: the two ways stay far inside it.
      expect(ratio).toBeGreaterThan(0.85);
      expect(ratio).toBeLessThan(1.15);
      const [low, high] = range(plain);
      expect(high / low).toBeGreaterThan(1.3);
      expect(counted(holed)).toBeLessThan(high);
      say(holed);
    }, 90_000);
});

describe("a print with a hollow infill weighs its skin and the filled share of its inside, as the solver weighs it (B9-10)", () => {
  const P = { material: "pla", making: "printed" as const, up: "z" as const };
  const load = { held: "left" as const, where: "right" as const, way: "bottom" as const, kg: 0.1 };

  it("a solid part, a cut part and a print without the tick weigh all of their volume", () => {
    expect(stuffIn({ making: "printed", hollowInfill: false }, 32000, 10080)).toBe(32000);
    expect(stuffIn({ making: "cut", hollowInfill: true, infill: 20, walls: 0.9 }, 32000, 10080)).toBe(32000);
    // Without a surface to go by it stays solid: the heavy side.
    expect(stuffIn({ making: "printed", hollowInfill: true }, 32000, undefined)).toBe(32000);
    expect(stuffIn({ making: "printed", hollowInfill: true, infill: 100 }, 32000, 10080)).toBe(32000);
  });

  it("a plate 80 x 50 x 8 at 20 % with walls of 0.9 mm: by hand 13,305 mm3 of the 32,000, not all of it", () => {
    // By hand: inside the skin 78.2 x 48.2 x 6.2 = 23,369; skin 8,631; 8,631 + 0.2 x 23,369 = 13,305 (41.6 %).
    const part = { making: "printed" as const, hollowInfill: true, infill: 20, walls: 0.9 };
    const got = stuffIn(part, 32000, 2 * (80 * 50 + 80 * 8 + 50 * 8));
    expect(got / 13305).toBeGreaterThan(0.99);
    expect(got / 13305).toBeLessThan(1.05);
    // A wall thinner than twice the skin is all skin.
    expect(stuffIn(part, 80 * 50 * 1.5, 2 * (80 * 50 + 80 * 1.5 + 50 * 1.5))).toBeCloseTo(80 * 50 * 1.5, 6);
    // Fuller and thicker-skinned is heavier, and never more than solid.
    expect(stuffIn({ ...part, infill: 50 }, 32000, 10080)).toBeGreaterThan(got);
    expect(stuffIn({ ...part, walls: 2 }, 32000, 10080)).toBeGreaterThan(got);
    expect(stuffIn({ ...part, walls: 50 }, 32000, 10080)).toBe(32000);
  });

  it.each([
    ["plate 80 x 50 x 8", step("plate", { length: 80, width: 50, thick: 8, corners: 0, edge: 0 }), 20, 0.9],
    ["block 40 x 30 x 20", step("bar", { length: 40, width: 30, height: 20, edge: 0 }), 20, 0.9],
    ["bar 100 x 20 x 10, half full", bar(100, 20, 10), 50, 1.2],
  ] as const)("%s: within 6 in 100 of the share the solver's own bricks weigh", (_name, first, infill, walls) => {
    const asked = ask(k, make(first, { ...P, hollowInfill: true, infill, walls }, load));
    expect(asked.job.hollow).toEqual(expect.objectContaining({ skin: walls, heavy: infill / 100 }));
    const tri = trianglesOf(asked.job.mesh);
    const grid = cutUp(tri, { size: Math.max(...tri.high.map((n, i) => n - tri.low[i])) / 24, hollow: asked.job.hollow });
    const share = stuffIn(asked.target.part, tri.volume, tri.area) / tri.volume;
    expect(share / grid.heavy).toBeGreaterThan(0.94);
    expect(share / grid.heavy).toBeLessThan(1.06);
    expect(share).toBeLessThan(0.75);
  }, 60_000);
});

describe("one word for it in the headline and in the row (B9-12)", () => {
  const told = (way: "bottom" | "right") => solved(make(bar(100, 20, 10), alu, { held: "left", where: "right", way, kg: 2 })).report;

  it("pushed down it sags, in the headline as in the row and the check", () => {
    const report = told("bottom");
    expect(plain(en(report.headline))).toMatch(/ holds 2 kg and sags [\d.]+ mm\.$/);
    expect(en(report.headline)).not.toMatch(/gives by/);
    expect(report.numbers.map((row) => en(row.label))).toContain("Sags");
    expect(en(report.findings.find((item) => item.id === "droop")!.text)).toMatch(/^Sags /);
    expect(plain(es(report.headline))).toMatch(/ aguanta 2 kg y cede [\d,]+ mm\.$/);
    expect(es(report.headline)).not.toMatch(/[{}]/);
  }, 60_000);

  it("pulled along its length it gives, in the headline as in the row", () => {
    const report = told("right");
    expect(plain(en(report.headline))).toMatch(/ and gives by [\d.]+ mm\.$/);
    expect(report.numbers.map((row) => en(row.label))).toContain("Gives by");
    expect(report.numbers.map((row) => en(row.label))).not.toContain("Sags");
  }, 60_000);
});

describe("what sags too far under its own weight alone is told with that sag, not with the sag under the load (seen with B9-2)", () => {
  it("2000 x 10 x 2 mm of aluminium with 50 g in the middle: 240 mm of its own in the headline, 418 mm with the weight in the row", () => {
    // By hand: its own 0.53 N/m sags it 5 w L^4 / (384 E I) = 5 x 0.00053 x 2000^4 / (384 x 68,900 x 6.67) = 240 mm.
    // The 50 g adds F L^3 / (48 E I) = 0.49 x 2000^3 / (48 x 68,900 x 6.67) = 178 mm. Before, the headline said "sags 418 mm under its own weight alone".
    const design = make(bar(2000, 10, 2), alu, { kg: 0.05, held: "both", where: "tip", droop: 100 });
    const own = (report: TestReport | StrongReport) => (report.headline.vars!.droop as { mm: number }).mm;
    const row = (report: TestReport | StrongReport) => (report.findings.find((item) => item.id === "droop")!.text.vars!.droop as { mm: number }).mm;
    const byFormula = runTest(design, "load");
    expect(byFormula.headline.key).toBe("build.load.fail.droopOwn");
    expect(own(byFormula) / 240).toBeGreaterThan(0.98);
    expect(own(byFormula) / 240).toBeLessThan(1.02);
    expect(row(byFormula) / 418).toBeGreaterThan(0.98);
    expect(row(byFormula) / 418).toBeLessThan(1.02);
    expect(plain(en(byFormula.headline))).toMatch(/^P does not snap, but sags 24\d(\.\d+)? mm under its own weight alone\. That is more than you allow\.$/);
    const { report } = solved(design);
    expect(report.headline.key).toBe("build.load.fail.droopOwn");
    expect(own(report) / 240).toBeGreaterThan(0.9);
    expect(own(report) / 240).toBeLessThan(1.1);
    expect(row(report) / 418).toBeGreaterThan(0.9);
    expect(row(report) / 418).toBeLessThan(1.1);
  }, 60_000);
});
