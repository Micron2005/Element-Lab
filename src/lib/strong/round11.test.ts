import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { makeSay } from "../build/format";
import type { LoadReport } from "../build/load";
import { resolveDesign } from "../build/resolve";
import type { Kernel } from "../build/shape";
import { runTest } from "../build/tests";
import type { Design, Msg, Part, Step, TestReport, TestSettings, Vec } from "../build/types";
import { tr } from "../i18n";
import { most, slantedGaps, usedAt } from "./field";
import { tryFixes } from "./fixes";
import { cutUp, trianglesOf } from "./grid";
import { infillStiffness, judge, type Strong } from "./judge";
import type { Limits } from "./limits";
import { pickSkin } from "./places";
import { strongReport, type StrongReport } from "./report";
import { skinOf } from "./solid";
import { ask, make, say, step } from "./testkit";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

const en = makeSay((key, vars) => tr("en", key as Parameters<typeof tr>[1], vars), "en-US", "mm");
const G = 9.81;
type Load = Partial<TestSettings["load"]>;
type Made = Partial<Part>;
const ALU: Made = { material: "aluminium", making: "cut" };
const STEEL: Made = { material: "steel", making: "cut" };
const ACRYLIC: Made = { material: "acrylic", making: "cut" };
const FR4: Made = { material: "fr4", making: "cut" };
const pla = (up: Part["up"]): Made => ({ material: "pla", making: "printed", up });
const pine = (grain: Part["grain"]): Made => ({ material: "pine", making: "cut", grain });
const at = (x: number, y: number, z: number): Step["at"] => [String(x), String(y), String(z)];
const bar = (length: number, width: number, height: number, where: Step["at"] = at(0, 0, 0), more: Partial<Step> = {}, options: Record<string, string> = {}) => step("bar", { length, width, height, edge: 0 }, options, { at: where, ...more });
const block = (length: number, width: number, thick: number, z = 0) => step("plate", { length, width, thick, corners: 0, edge: 0 }, {}, { at: at(0, 0, z) });
const post = (across: number, height: number, z: number) => step("cone", { across, top: across, height }, {}, { at: at(0, 0, z) });

interface Solved { report: StrongReport; strong: Strong; /** kg with a margin of 2, before any limit on sag. */ safe: number; /** kg at which something first gives way, by strength or by a crushed face. */ breaks: number }
const firstOf = (limits: Limits, strong: Strong) => Math.min(most((f) => strong.spots.reduce((top, spot) => Math.max(top, usedAt(limits, spot, f).used), 0)), ...(strong.bearing ?? []).map((face) => 1 / face.perN));
/** What the solver says of a design. The sag limit is opened wide: these tests are about what breaks. */
const solved = (design: Design): Solved => {
  design.tests.load.droop = 1;
  const asked = ask(k, design);
  const strong = judge(asked);
  const report = strongReport(design, asked, strong);
  say(report);
  return { report, strong, safe: report.safeKg!, breaks: firstOf(asked.job.limits, strong) / G };
};
const ends = (length: number, height: number): Vec[] => [[-length / 2, 0, height / 2], [length / 2, 0, height / 2]];

describe("metal is read where it is bent, not a seventh of the part's length away (B11-1)", () => {
  // Hand sums, W the section and y the yield stress (276 aluminium, 250 steel): first yield when the outermost fibre reaches y, collapse when
  // whole sections do (1.5 times for a flat bar). What is called safe, times the margin of 2, may never pass the collapse load.
  const [L, W, T] = [200, 20, 10];
  const bend = (y: number, l = L, w = W, t = T) => (y * w * t * t) / 6 / l / G;
  const gripped: Load = { held: "picked", heldAt: ends(L, T), where: "top", way: "bottom", kg: 50 };
  const pin = (across: number, length: number) => make(block(40, 40, 40), ALU, { kg: 5, held: "left", where: "right", way: "bottom" }, [bar(length, across, across, at(20 + length / 2, 0, 20 - across / 2), {}, { shape: "round" })]);
  const boss = (across: number, height: number, part = ALU) => make(block(60, 60, 30), part, { kg: 100, held: "bottom", where: "top", way: "bottom" }, [post(across, height, 30)]);
  const cases: [string, () => Design, number, number][] = [
    // Gripped at both ends, spread: ends give first at W L / 12, the bar falls at 16 Mp / L. Aluminium 563 and 1,126 kg; it was safe to 1,086.
    ["aluminium gripped at both ends", () => make(bar(L, W, T), ALU, gripped), 12 * bend(276), 24 * bend(276)],
    ["steel gripped at both ends", () => make(bar(L, W, T), STEEL, gripped), 12 * bend(250), 24 * bend(250)],
    // A pad 20 wide in the middle: 375 and 563 kg.
    ["with a pad in the middle", () => make(bar(L, W, T), ALU, { ...gripped, where: "picked", whereAt: [[0, 0, T + 0.5]] }, [bar(20, 20, 0.5, at(0, 0, T))]), 8 * bend(276), 12 * bend(276)],
    ["a boss 10 across, 5 high, on a block", () => boss(10, 5), (276 * Math.PI * 25) / G, (276 * Math.PI * 25) / G],
    ["a pin 6 across, 20 long, out of a block", () => pin(6, 20), (276 * Math.PI * 216) / 32 / 20 / G, (276 * 216) / 6 / 20 / G],
    ["a plain cantilever", () => make(bar(L, W, T), ALU, { ...gripped, heldAt: [ends(L, T)[0]] }), 2 * bend(276), 3 * bend(276)],
    // And a sweep of others.
    ["a shelf pushed at its tip", () => make(bar(120, 30, 6), ALU, { held: "left", where: "right", way: "bottom", kg: 5 }), bend(276, 120, 30, 6), 1.5 * bend(276, 120, 30, 6)],
    ["short and deep, gripped at both ends", () => make(bar(100, 10, 20), ALU, { ...gripped, heldAt: ends(100, 20) }), 12 * bend(276, 100, 10, 20), 24 * bend(276, 100, 10, 20)],
    ["on two supports, spread", () => make(bar(120, 30, 6), STEEL, { held: "both", where: "spread", way: "bottom", kg: 5 }), 8 * bend(250, 120, 30, 6), 12 * bend(250, 120, 30, 6)],
    ["on two supports, in the middle", () => make(bar(L, W, T), ALU, { held: "both", where: "tip", way: "bottom", kg: 5 }), 4 * bend(276), 6 * bend(276)],
    ["a neck 6 across, pulled", () => make(block(40, 40, 30), ALU, { held: "bottom", where: "top", way: "top", kg: 5 }, [post(6, 12, 30), post(16, 8, 42)]), (276 * Math.PI * 9) / G, (276 * Math.PI * 9) / G],
    ["a pin 10 across, 25 long, out of a block", () => pin(10, 25), (276 * Math.PI * 1000) / 32 / 25 / G, (276 * 1000) / 6 / 25 / G],
    ["a boss 20 across, 1 high", () => boss(20, 1, STEEL), (250 * Math.PI * 100) / G, (250 * Math.PI * 100) / G],
    ["a boss 10 across, 2 high: pushed on top, not on the block round it", () => boss(10, 2), (276 * Math.PI * 25) / G, (276 * Math.PI * 25) / G],
  ];
  it.each(cases)("%s", (_name, design, yields, falls) => {
    const { safe } = solved(design());
    expect(2 * safe).toBeLessThanOrEqual(1.005 * falls);
    // First yield is where the app stops: within a sixth above, for the ends of a real grip are not quite rigid, and not far below.
    expect((2 * safe) / yields).toBeGreaterThan(0.75);
    expect((2 * safe) / yields).toBeLessThan(1.3);
  }, 90_000);

  it("a thin strip that is pulled is not torn by the push itself", () => {
    // 20 x 1 mm of aluminium: 5,520 N, 563 kg. The pull was put on at a few points of the narrow end and read as eight times itself: 134 kg safe.
    const { safe } = solved(make(bar(200, 20, 1), ALU, { held: "left", where: "right", way: "right", kg: 2 }));
    expect(2 * safe).toBeLessThanOrEqual(563);
    expect(2 * safe).toBeGreaterThan(0.7 * 563);
  }, 60_000);
});

/** Both ends of "a real one most likely gives way at", kg. */
const range = (report: TestReport): [number, number] => {
  const { low, high } = report.numbers.find((item) => item.label.key === "build.number.breaks")!.value.vars as unknown as Record<"low" | "high", Msg & { vars: { n: number } }>;
  return [low.vars.n, high.vars.n];
};

describe("the face the load sits on is judged as well (B11-2)", () => {
  // A shelf 120 x 40 x 6 gripped at its left end, loaded on top: pulled along that very top at the wall, sigma = 6 W (L / 2) / (w t^2).
  it("an acrylic shelf breaks at 31 kg and a printed one with its layers across at 5.7 kg, in the face that is pushed", () => {
    // Acrylic 76 MPa: 2 x 76 x 1440 / 6 / 120 = 304 N = 31.0 kg. It was called safe to 28.7 kg.
    const shelf = solved(make(bar(120, 40, 6), ACRYLIC, { held: "left", where: "top", way: "bottom", kg: 5 }));
    expect(shelf.breaks).toBeGreaterThan(0.85 * 31);
    expect(shelf.breaks).toBeLessThan(1.02 * 31);
    expect(shelf.safe).toBeLessThanOrEqual(15.6);
    // Layers across the length: 5.7 kg. It was called safe to 7.92 kg.
    const layers = solved(make(bar(120, 40, 6), pla("x"), { held: "left", where: "top", way: "bottom", kg: 1 }));
    expect(layers.breaks).toBeGreaterThan(0.85 * 5.7);
    expect(layers.breaks).toBeLessThan(1.02 * 5.7);
    expect(layers.safe).toBeLessThanOrEqual(2.9);
  }, 60_000);

  it.each([["acrylic", ACRYLIC], ["FR4", FR4], ["PLA, layers across", pla("x")], ["PLA, layers flat", pla("z")], ["pine across the grain", pine("y")]] as const)("%s: the bricks and the formulas give the same load, however it is held and pushed", (_name, part) => {
    for (const held of ["one", "both"] as const) for (const where of ["tip", "spread"] as const) {
      const design = make(bar(120, 40, 6), part, { held, where, kg: 0.01, droop: 1 });
      const formula = runTest(design, "load", null, resolveDesign(design)) as LoadReport;
      const said = `${held} ${where}`;
      const [low] = range(formula);
      const { report, safe } = solved(design);
      // The bricks read the edges of a grip as well, so they may say less. They may not say more than the formula by over 6 in 100.
      expect(range(report)[0] / low, said).toBeGreaterThan(0.8);
      expect(range(report)[0] / low, said).toBeLessThan(1.06);
      expect(safe / formula.safeKg!, said).toBeLessThan(1.06);
      // So the page has no second, lower number to give that lies outside the first one's range.
      expect(range(report)[1], said).toBeGreaterThan(low);
    }
  }, 120_000);
});

describe("a pressed face is judged by the push over the face (B11-3)", () => {
  it("5,000 kg on a boss 10 across, 2 mm proud of an aluminium block, is a failure and says why", () => {
    // 78.5 mm2 x 276 MPa = 21.7 kN = 2,210 kg. It passed, "safe to 18,329 kg".
    const { report, safe } = solved(make(block(60, 60, 30), ALU, { held: "bottom", where: "picked", whereAt: [[0, 0, 32]], way: "bottom", kg: 5000 }, [post(10, 2, 30)]));
    expect(report.verdict).toBe("fail");
    expect(report.headline.key).toBe("build.strong.fail.pressed.pushed");
    expect(safe).toBeGreaterThan(0.95 * 1105);
    expect(safe).toBeLessThanOrEqual(1105);
    expect(report.findings.find((item) => item.id === "pressed-pushed")).toMatchObject({ level: "fail" });
    expect(tr("es", "build.strong.fail.pressed.pushed").length).toBeLessThanOrEqual(220);
  }, 60_000);

  const BOSS = Math.PI * 25;
  // Printed PLA: 48 MPa pulled, and 1.25 times that squeezed.
  const PLA_SQUEEZED = 60;
  const proud = (part: Made) => make(block(60, 60, 30), part, { held: "bottom", where: "top", way: "bottom", kg: 10 }, [post(10, 2, 30)]);
  const pad = (part: Made) => make(block(60, 60, 30), part, { held: "bottom", where: "top", way: "bottom", kg: 10 }, [bar(12, 8, 1, at(0, 0, 30))]);
  // Stood on its one small foot, with the load on the wide face.
  const foot = (part: Made) => make(block(40, 40, 20, 10), part, { held: "bottom", where: "top", way: "bottom", kg: 10 }, [bar(12, 12, 10)]);
  it.each([
    ["boss, aluminium", proud, ALU, BOSS * 276], ["pad, aluminium", pad, ALU, 96 * 276], ["foot, aluminium", foot, ALU, 144 * 276],
    ["boss, steel", proud, STEEL, BOSS * 250], ["pad, steel", pad, STEEL, 96 * 250], ["foot, steel", foot, STEEL, 144 * 250],
    ["boss, PLA", proud, pla("z"), BOSS * PLA_SQUEEZED], ["pad, PLA", pad, pla("z"), 96 * PLA_SQUEEZED], ["foot, PLA", foot, pla("z"), 144 * PLA_SQUEEZED],
    // Pine pressed across its grain takes 3 MPa.
    ["boss, pine across the grain", proud, pine("x"), BOSS * 3], ["pad, pine across the grain", pad, pine("x"), 96 * 3], ["foot, pine across the grain", foot, pine("x"), 144 * 3],
  ] as const)("%s: never safe past half of what crushes the face, and it does not break far below that", (_name, shape, part, crushes) => {
    const { safe, breaks } = solved(shape(part));
    expect(2 * safe).toBeLessThanOrEqual(1.005 * (crushes / G));
    // It may say less than the plain crushing sum: the corner at the root of a foot or boss is loaded too, and layers slide there (PLA foot 0.64).
    expect(breaks).toBeGreaterThan(0.6 * (crushes / G));
  }, 60_000);
});

/** Euler for a flat strip fixed at one end and pushed into at the other, kg: pi^2 E I / (4 L^2). A wide strip is up to 1 / (1 - v^2) stiffer. */
const euler = (E: number, wide: number, thick: number, long: number) => (Math.PI ** 2 * E * wide * thick ** 3) / 12 / (4 * long * long) / G;

describe("a slender strut gives way sideways where the hand sum says, whichever way it runs (B11-4)", () => {
  it.each([0, 15, 30, 45, 60])("a strut 150 x 20 x 3 at %s degrees", (degrees) => {
    const a = (degrees * Math.PI) / 180;
    const turned = (x: number, z: number): Vec => [Math.cos(a) * x - Math.sin(a) * z, 0, Math.sin(a) * x + Math.cos(a) * z];
    const { strong } = solved(make(bar(150, 20, 3, at(0, 0, 0), { turn: ["0", String(-degrees), "0"] }), ALU, { held: "picked", heldAt: [turned(-75, 1.5)], where: "picked", whereAt: [turned(75, 1.5)], way: "in", kg: 1 }));
    const hand = euler(68_900, 20, 3, 150);
    expect(hand).toBeCloseTo(34.7, 0);
    expect(strong.sidewaysUnsure).toBeUndefined();
    expect(strong.sideways / G / hand).toBeGreaterThan(0.95);
    expect(strong.sideways / G / hand).toBeLessThan(1.14);
  }, 90_000);

  it("a bracket on a slanted strut: 457 to 522 kg by hand, not 777", () => {
    // Back 6 x 20 x 116, arm 100 x 20 x 10, strut 150 x 20 x 3 at 45 degrees. The strut has 141 mm free and is all but clamped at both ends.
    const design = make(bar(6, 20, 116, at(3, 0, 0)), ALU, { held: "left", where: "right", way: "bottom", kg: 20 }, [bar(100, 20, 10, at(56, 0, 100)), bar(150, 20, 3, at(53 + (Math.SQRT1_2 * 3) / 2, 0, 47 - (Math.SQRT1_2 * 3) / 2), { turn: ["0", "-45", "0"] })]);
    const { job } = ask(k, design);
    expect(slantedGaps(trianglesOf(job.mesh)).length).toBeGreaterThan(0);
    const { strong, safe } = solved(design);
    // Coarse bricks filled the narrow gap where the strut meets the arm. Finer ones there bring it down until it rests.
    expect(strong.sidewaysUnsure).toBeUndefined();
    expect(strong.sidewaysChange).toBeLessThan(0.2);
    expect(strong.sideways / G).toBeGreaterThan(0.95 * 457);
    expect(strong.sideways / G).toBeLessThan(1.06 * 522);
    expect(safe).toBeLessThan(280);
  }, 180_000);

  it("where even the finest look still moves it by more than a fifth, the check counts as not made", () => {
    const design = make(bar(150, 20, 3), ALU, { held: "left", where: "right", way: "in", kg: 5 });
    const asked = ask(k, design);
    const strong = judge(asked);
    const report = strongReport(design, asked, { ...strong, sideways: 10 * G, sidewaysChange: 0.3, sidewaysUnsure: true });
    expect(report.verdict).toBe("unknown");
    // And one that moved a little is told with a range that is as much wider.
    const [calm, moved] = [{}, { sidewaysChange: 0.15 }].map((more) => range(strongReport(design, asked, { ...strong, change: 0, ...more })));
    expect(moved[0]).toBeCloseTo(0.85 * calm[0], 6);
    expect(moved[1]).toBeCloseTo(1.15 * calm[1], 6);
  }, 60_000);
});

describe("slanted legs are held at their feet (B11-5)", () => {
  const stool = (degrees: number) => make(step("plate", { length: 140, width: 120, thick: 10, corners: 0, edge: 0 }, {}, { at: at(0, 0, 140) }), ALU, { held: "bottom", where: "top", way: "bottom", kg: 10 }, [
    ...[[-60, -40], [-60, 40], [60, -40], [60, 40]].map(([x, y]) => bar(4, 4, 156, at(x, y, -4), { turn: ["0", String(x < 0 ? degrees : -degrees), "0"] })),
    { ...block(600, 400, 60, -60), op: "cut" as const },
  ]);
  it("four legs 4 x 4 splayed 12 degrees under a top at 140: 282 kg by hand, not 351", () => {
    // Each leg clamped at both ends and free to sway, 143 mm long: 4 x pi^2 E I / L^2 x cos 12 = 4 x 9.87 x 68,900 x 21.3 / 143^2 x 0.978 = 2.77 kN.
    const { strong } = solved(stool(12));
    expect(strong.sideways / G).toBeGreaterThan(0.88 * 282);
    expect(strong.sideways / G).toBeLessThan(1.05 * 282);
  }, 120_000);

  it("picks the four feet and nothing further up; a boss is pushed on its top alone; a round end is still held by a band", () => {
    const picked = (design: Design, toward: Vec) => { const tri = trianglesOf(ask(k, design).job.mesh); return pickSkin(tri, { kind: "end", toward })(skinOf(tri, 2, undefined, 60_000)); };
    const area = (skin: { area: number }[]) => skin.reduce((sum, q) => sum + q.area, 0);
    const feet = picked(stool(12), [0, 0, -1]);
    expect(Math.max(...feet.map((q) => q.at[2]))).toBeLessThan(0.01);
    expect(area(feet)).toBeCloseTo((4 * 16) / Math.cos((12 * Math.PI) / 180), 0);
    expect(area(picked(make(block(60, 60, 30), ALU, {}, [post(10, 2, 30)]), [0, 0, 1]))).toBeCloseTo(78.4, 0);
    expect(area(picked(make(step("ball", { across: 40 }), ALU, {}), [0, 0, 1]))).toBeGreaterThan(100);
  });
});

describe("a thin flat wall keeps its own bricks (B11-6)", () => {
  const tube = (wall: number) => make(bar(40, 40, 100), ALU, { held: "bottom", where: "top", way: "bottom", kg: 100 }, [{ ...bar(40 - 2 * wall, 40 - 2 * wall, 110, at(0, 0, -5)), op: "cut" as const }]);
  it("cuts the bricks at both faces of a wall of 0.8 and of 0.4 mm in a tube 40 wide", () => {
    for (const wall of [1, 0.8, 0.4]) {
      const [x] = cutUp(trianglesOf(ask(k, tube(wall)).job.mesh), { size: 9 }).planes;
      for (const face of [-20, -20 + wall, 20 - wall, 20]) expect(Math.min(...[...x].map((v) => Math.abs(v - face))), `${wall} at ${face}`).toBeLessThan(1e-3);
    }
  });
  it("0.8 mm wrinkles at about half of what 1.0 mm takes, not at a tenth", () => {
    // Four plates held at their edges: 4 pi^2 E / (12 (1 - v^2)) (t / b)^2 x the area, which goes with t^3: 2,604 and 1,327 kg, a ratio of 0.51.
    // The bricks say about 0.6 of that for both: the loaded top edge is free to move and wrinkles first. That is on the safe side.
    const [thick, thin] = [1, 0.8].map((wall) => solved(tube(wall)).strong.sideways / G);
    expect(thin / thick).toBeGreaterThan(0.42);
    expect(thin / thick).toBeLessThan(0.6);
    expect(thin).toBeGreaterThan(0.5 * 1327);
    expect(thin).toBeLessThan(1327);
    expect(thick).toBeLessThan(2604);
  }, 180_000);
});

describe("the factor for a sharp corner is for one that is pulled open (B11-8)", () => {
  it("an acrylic L pushed down takes about 23 kg, pushed up 6.6", () => {
    // Back 6 x 40 x 60 gripped, arm 80 x 40 x 6 on top of it. Pushed down, the inside corner is squeezed shut and the arm breaks at its plain
    // upper face: 76 x 240 / 80 = 228 N = 23.2 kg. Pushed up the corner opens, and its sharp root takes about 3.6 times less.
    const corner = (way: "bottom" | "top") => solved(make(bar(6, 40, 60, at(3, 0, -54)), ACRYLIC, { held: "left", where: "right", way, kg: 2 }, [bar(80, 40, 6, at(46, 0, 0))]));
    const [down, up] = [corner("bottom"), corner("top")];
    expect(down.breaks).toBeGreaterThan(0.85 * 23.2);
    expect(down.breaks).toBeLessThan(1.05 * 23.2);
    expect(up.breaks).toBeGreaterThan(0.8 * 6.5);
    expect(up.breaks).toBeLessThan(1.2 * 6.5);
  }, 60_000);
});

describe("the smaller ones", () => {
  it("a part held by its own thread is worked out with no more bricks than any other (B11-9)", () => {
    const { strong } = solved(make(block(30, 30, 6), ALU, { held: "holes", where: "top", way: "top", kg: 300 }, [step("thread", { across: 8, pitch: 1.25, length: 8, play: 0.2 }, {}, { op: "cut", at: at(0, 0, -1) })]));
    expect(strong.bricks).toBeLessThan(1500);
  }, 120_000);

  it("what bows out sideways is mended by a thicker section, never by more height (B11-11)", () => {
    const fixesOf = (design: Design) => {
      const asked = ask(k, design);
      const found: Design[] = [];
      tryFixes(k, design, design.parts[0].id, strongReport(design, asked, judge(asked)), (fix) => { if (fix.id.startsWith("section-")) { found.push(fix.design); expect(new Set(fix.changes.map(en)).size).toBe(fix.changes.length); } }, () => {});
      return found.map((next) => next.parts[0].steps.map((item) => item.sizes));
    };
    // A column drawn as a bar: 6 x 10 x 200 bows out at 78 kg. For 400 kg with a margin of 2 it needs 800 x 4 L^2 / (pi^2 E) = 1,847 mm4: 12.2 mm square.
    const [column] = fixesOf(make(bar(6, 10, 200), ALU, { held: "bottom", where: "top", way: "bottom", kg: 400 }));
    expect(column[0].height).toBe("200");
    expect(Number(column[0].length)).toBeGreaterThanOrEqual(12.2);
    expect(Number(column[0].width)).toBeGreaterThanOrEqual(12.2);
    expect(Number(column[0].length)).toBeLessThan(14);
    // Four legs: all four of them.
    const legs = [[45, 45], [-45, 45], [-45, -45], [45, -45]].map(([x, y]) => bar(4, 4, 150, at(x, y, 0)));
    const [table] = fixesOf(make(block(100, 100, 8, 150), ALU, { held: "bottom", where: "top", way: "bottom", kg: 250 }, legs));
    expect(table[0].thick).toBe("8");
    for (const leg of table.slice(1)) { expect(leg.height).toBe("150"); expect(Number(leg.length)).toBeGreaterThan(4.5); expect(leg).toEqual(table[1]); }
  }, 180_000);

  it("says how much of what a pulled strip gives by is its own weight (B11-13)", () => {
    const { report } = solved(make(bar(200, 20, 1), pla("z"), { held: "left", where: "right", way: "right", kg: 0.5 }));
    const note = report.notes.find((item) => item.key === "build.strong.note.ownSag")!;
    expect(note).toBeDefined();
    // A strip held at one end sags by q L^4 / (8 E I) in the end: 0.00124 x 9.81e-3 x 20 N/mm, about 0.04 mm.
    expect(en(note)).toMatch(/Its own weight does 0\.0[34]\d*\smm of that/);
  }, 60_000);

  it("an infill has no jump between 99 and 100 percent (B11-15)", () => {
    // As measured from 10 to 90 percent (hollow.test.ts), and from there in a straight line to solid.
    for (const share of [0.1, 0.5, 0.8, 0.9]) expect(infillStiffness(share)).toBeCloseTo(share ** 2 / 2, 9);
    expect(infillStiffness(1)).toBeCloseTo(1, 9);
    expect(infillStiffness(0.99)).toBeGreaterThan(0.9);
    for (let n = 1; n < 100; n += 1) expect(infillStiffness((n + 1) / 100)).toBeGreaterThanOrEqual(infillStiffness(n / 100));
  });

  it("a rubbery column keeps its margin from bowing out (B11-16)", () => {
    // TPU, 10 x 10 x 100, held at its foot: pi^2 x 33.6 x 833 / (4 x 100^2) = 6.9 N = 0.70 kg. At 0.5 kg, 71 % of that, it passed.
    const { report, strong, safe } = solved(make(bar(10, 10, 100), { material: "tpu", making: "printed", up: "z" }, { held: "bottom", where: "top", way: "bottom", kg: 0.5 }));
    expect(strong.sideways / G).toBeGreaterThan(0.66);
    expect(strong.sideways / G).toBeLessThan(0.76);
    expect(report.verdict).toBe("fail");
    expect(safe).toBeLessThanOrEqual(0.38);
  }, 90_000);
});
