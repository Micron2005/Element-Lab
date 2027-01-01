import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { resolveDesign } from "../build/resolve";
import type { Kernel } from "../build/shape";
import { runTest } from "../build/tests";
import type { Design, Msg, Step, TestReport } from "../build/types";
import { tr } from "../i18n";
import { makeSay } from "../build/format";
import { stockOf } from "../build/mixes";
import { squeezeOf } from "./bend";
import { setUp, sizeFor } from "./field";
import { trianglesOf } from "./grid";
import { boresOf, judge, type Strong } from "./judge";
import { strongReport, withCrushing, type StrongReport } from "./report";
import { solver } from "./sparse";
import { ask, make, say, step } from "./testkit";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

const en = makeSay((key, vars) => tr("en", key as Parameters<typeof tr>[1], vars), "en-US", "mm");
const es = makeSay((key, vars) => tr("es", key as Parameters<typeof tr>[1], vars), "es", "mm");
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
/** `most`: fewer bricks for the strength sums, where only the sideways sum is asked about. That one has its own bricks. */
const solved = (design: Design, most?: number): { report: StrongReport; strong: Strong; E: number } => {
  const asked = ask(k, design);
  if (most) asked.job.most = most;
  const strong = judge(asked);
  return { report: strongReport(design, asked, strong), strong, E: stockOf(design, design.parts[0])!.grade.stiffnessGPa! * 1000 };
};
const onPage = (design: Design, strong: Strong): TestReport => runTest(design, "load", null, resolveDesign(design), strong, ask(k, design));
const bar = (length: number, width: number, height: number, more: Partial<Step> = {}) => step("bar", { length, width, height, edge: 0 }, {}, more);
const alu = { material: "aluminium", making: "cut" } as const;
const GRAVITY = 9.81;
/** What the member test says of a design, on the bricks the sideways sum starts with. */
const squeezed = (design: Design) => {
  const { job } = ask(k, design);
  const tri = trianglesOf(job.mesh);
  const setup = setUp(job, tri, { size: sizeFor(tri, 160) });
  const first = solver(setup.solid.stiff, setup.solid.ways).solve(setup.force);
  expect(first.left).toBeLessThan(0.03);
  return squeezeOf(setup.solid, first.x);
};
/** A top on legs: square legs of this side and length under a plate, held at the feet, the weight on the top. */
const onLegs = (feet: number[][], side: number, long: number, top: { wide: number; thick: number }, part: Parameters<typeof make>[1], kg: number): Design =>
  make(step("plate", { length: top.wide, width: top.wide, thick: top.thick, corners: 0, edge: 0 }, {}, { at: ["0", "0", String(long)] }), part, { kg, held: "bottom", where: "top", way: "bottom" },
    feet.map(([x, y]) => step("bar", { length: side, width: side, height: long, edge: 0 }, {}, { at: [String(x), String(y), "0"] })));
/** Euler for one leg that is held at its foot and carries a stiff top of thickness `a` with the weight on it: k L tan(k L) = L / a. */
const underStiffTop = (EI: number, L: number, a: number): number => {
  let [low, high] = [1e-6, Math.PI / 2 - 1e-9];
  for (let i = 0; i < 80; i += 1) { const mid = (low + high) / 2; if (mid * Math.tan(mid) < L / a) low = mid; else high = mid; }
  return EI * (low / L) ** 2;
};

describe("a wide top on thin legs is still thin legs: the sideways sum is asked member by member (B10-1)", () => {
  it("says which members can give way sideways from where the push goes in them, not from the shape of the whole part", () => {
    // Lying flat on two supports, a strip is squeezed on top and stretched below: nowhere to fall over to.
    expect(squeezed(make(bar(500, 10, 2), alu, { kg: 0.2, held: "both", where: "tip" }))).toBeNull();
    // So are a square bar, a round bar and a sheet.
    expect(squeezed(make(bar(300, 10, 10), alu, { kg: 2 }))).toBeNull();
    expect(squeezed(make(step("bar", { length: 300, width: 10, height: 10 }, { shape: "round" }), alu, { kg: 2 }))).toBeNull();
    expect(squeezed(make(step("plate", { length: 200, width: 200, thick: 2, corners: 0, edge: 0 }), alu, { kg: 1, held: "both", where: "tip" }))).toBeNull();
    // On its edge the same strip is bent the stiff way, and its squeezed edge can move aside. So can a bar only twice as deep as wide.
    expect(squeezed(make(bar(500, 2, 10), alu, { kg: 0.2 }))).toMatchObject({ whole: false });
    expect(squeezed(make(bar(300, 5, 10), alu, { kg: 2 }))).toMatchObject({ whole: false });
    // A column is squeezed as a whole.
    expect(squeezed(make(bar(300, 6, 6), alu, { kg: 10, held: "left", where: "right", way: "in" }))).toMatchObject({ whole: true });
    // The whole of a post under a wide head is "wider than deep". The post is squeezed all the same, and so are four legs under a top.
    expect(squeezed(make(bar(4, 4, 150), alu, { kg: 50, held: "bottom", where: "top", way: "bottom" }, [step("plate", { length: 100, width: 100, thick: 20, corners: 0, edge: 0 }, {}, { at: ["0", "0", "150"] })]))).toMatchObject({ whole: true });
    expect(squeezed(onLegs([[-90, -90], [90, -90], [-90, 90], [90, 90]], 3, 150, { wide: 200, thick: 20 }, alu, 20))).toMatchObject({ whole: true });
    // An angle with its legs up: the toes are thin walls squeezed along their length, 30 mm wide.
    const angle = squeezed(make(bar(1000, 30, 2), alu, { kg: 5, held: "both", where: "tip" }, [bar(1000, 2, 30, { at: ["0", "-14", "0"] })]));
    expect(angle).not.toBeNull();
    expect(angle!.width).toBeGreaterThan(20);
    expect(angle!.width).toBeLessThan(40);
  }, 120_000);

  it("aluminium post 4 x 4 x 150 under a head 100 x 100 x 20 with 50 kg on top: fails, and counts on 6.4 kg", () => {
    // By hand: E I = 68,900 x 4^4 / 12 = 1.47e6 N mm2. Held at the foot and free at the top, Euler gives pi^2 E I / (2 x 150)^2 = 161 N
    // = 16.4 kg, for a weight at the top of the post. The weight sits 20 mm higher, on a head that stays stiff and leans with the post:
    // k L tan(k L) = L / a = 7.5, k L = 1.386, P = E I k^2 = 125.5 N = 12.8 kg. Half of that is 6.4 kg. Before, the page passed 50 kg
    // and called 214 kg safe: the whole part is wider than deep, so the sideways sum was never made.
    const design = make(bar(4, 4, 150), alu, { kg: 50, held: "bottom", where: "top", way: "bottom" }, [step("plate", { length: 100, width: 100, thick: 20, corners: 0, edge: 0 }, {}, { at: ["0", "0", "150"] })]);
    const { report, strong } = solved(design);
    expect(underStiffTop(1.47e6, 150, 20) / 125.5).toBeCloseTo(1, 2);
    expect(strong.sidewaysUnsure).toBeUndefined();
    expect(strong.sideways / 125.5).toBeGreaterThan(0.85);
    expect(strong.sideways / 125.5).toBeLessThan(1.15);
    expect(report.verdict).toBe("fail");
    expect(report.headline.key).toBe("build.strong.fail.sideways");
    expect(report.safeKg! / 6.4).toBeGreaterThan(0.85);
    expect(report.safeKg! / 6.4).toBeLessThan(1.15);
    // Never more than plain Euler with the margin, whichever hand sum is taken.
    expect(report.safeKg!).toBeLessThan(8.2);
    const page = onPage(design, strong);
    expect(page.verdict).toBe("fail");
    say(report);
    say(page);
  }, 90_000);

  it("a top 200 x 200 x 20 on four legs 3 x 3 x 150 of aluminium: the legs sway at 83 kg, and the page counts on half", () => {
    // By hand: the top cannot tilt on four legs, so each leg bows like a column held straight at both ends that sways: pi^2 E I / L^2
    // = pi^2 x 68,900 x 6.75 / 150^2 = 204 N. Four of them: 816 N = 83 kg. Before: safe weight 460 kg.
    const design = onLegs([[-90, -90], [90, -90], [-90, 90], [90, 90]], 3, 150, { wide: 200, thick: 20 }, alu, 20);
    const { report, strong } = solved(design);
    expect(strong.sidewaysUnsure).toBeUndefined();
    expect(strong.sideways / 816).toBeGreaterThan(0.85);
    expect(strong.sideways / 816).toBeLessThan(1.15);
    expect(report.safeKg! / 41.6).toBeGreaterThan(0.85);
    expect(report.safeKg! / 41.6).toBeLessThan(1.15);
    expect(report.verdict).toBe("pass");
    expect(report.findings.find((item) => item.id === "sideways")?.level).toBe("ok");
    // 45 kg is more than half of 83 kg.
    const heavy = { ...design, tests: { ...design.tests, load: { ...design.tests.load, kg: 45 } } };
    expect(strongReport(heavy, ask(k, heavy), strong).verdict).toBe("fail");
    say(report);
  }, 120_000);

  it("an angle 30 x 30 x 2 with its legs up, 2 m on two supports: gives way sideways between 10.8 and 14.3 kg, not at 21.6", () => {
    // By hand (AISC 360 F10, bent about a geometric axis with the toes squeezed): Mcr = 53.2 kN mm with Cb = 1 and 70 kN mm with
    // Cb = 1.32 for a weight in the middle. P = 4 M / L = 106 to 140 N = 10.8 to 14.3 kg. Yield would take 26 kg. Before, the page
    // called 10.8 kg safe, which is the load it gives way at.
    const design = make(bar(2000, 30, 2), alu, { kg: 8, held: "both", where: "tip" }, [bar(2000, 2, 30, { at: ["0", "-14", "0"] })]);
    const { report, strong } = solved(design);
    expect(strong.sidewaysUnsure).toBeUndefined();
    expect(strong.sideways).toBeGreaterThan(0.85 * 106);
    expect(strong.sideways).toBeLessThan(1.15 * 140);
    expect(report.safeKg!).toBeGreaterThan(0.85 * 5.4);
    expect(report.safeKg!).toBeLessThan(1.15 * 7.15);
    expect(report.verdict).toBe("fail");
    expect(report.headline.key).toBe("build.strong.fail.sideways");
    say(report);
  }, 240_000);

  // Legs 4 x 4 mm: r = 1.155 mm, so a slenderness of 20, 50, 100 and 200 is a length of 23, 58, 115 and 231 mm.
  const places: Record<number, number[][]> = { 1: [[0, 0]], 2: [[-50, 0], [50, 0]], 3: [[-50, -50], [50, -50], [0, 50]], 4: [[-50, -50], [50, -50], [-50, 50], [50, 50]] };
  const stuffs = {
    aluminium: { material: "aluminium", making: "cut" },
    steel: { material: "steel", making: "cut" },
    pla: { material: "pla", making: "printed", up: "z" },
    pine: { material: "pine", making: "cut" },
  } as const;
  const sweep: [number, number, keyof typeof stuffs][] = [
    [1, 100, "aluminium"], [1, 200, "pla"], [2, 50, "steel"], [2, 200, "pine"], [3, 100, "pla"], [3, 20, "aluminium"],
    [4, 200, "steel"], [4, 50, "pine"], [4, 100, "aluminium"], [4, 20, "pla"],
  ];
  for (const legs of [1, 2, 3, 4]) it(`tops on ${legs} leg${legs > 1 ? "s" : ""}: the safe weight never passes Euler with the margin by more than 15 %`, () => {
    for (const [, slender, stuff] of sweep.filter(([n]) => n === legs)) {
      const long = Math.round((slender * 4) / Math.sqrt(12));
      const design = onLegs(places[legs], 4, long, { wide: 120, thick: 10 }, stuffs[stuff], 1);
      const { report, strong, E } = solved(design, 2500);
      // Young's modulus from the book (along the grain, printed solid) gives the highest Euler load there could be.
      const EI = (E * 4 ** 4) / 12;
      // One leg, or two in a line, let the top lean: each is a post under a stiff top. Three or more hold it level: each sways, straight at both ends.
      const euler = legs <= 2 ? legs * underStiffTop(EI, long, 10) : (legs * Math.PI ** 2 * EI) / long ** 2;
      const margin = design.tests.load.margin;
      const name = `${legs} legs, slenderness ${slender}, ${stuff}`;
      // The sum was made: before, every one of these was "wider than deep" and passed without it.
      expect(Number.isFinite(strong.sideways), name).toBe(true);
      expect(strong.sidewaysUnsure, name).toBeUndefined();
      expect(strong.sideways / euler, name).toBeLessThan(1.15);
      expect((report.safeKg! * GRAVITY * margin) / euler, name).toBeLessThan(1.15);
      // Metals are the same every way: slender legs of them come out near Euler from below too.
      if (slender >= 100 && (stuff === "aluminium" || stuff === "steel")) expect(strong.sideways / euler, name).toBeGreaterThan(0.8);
    }
  }, 300_000);
});

describe("tops on legs, every leg count at every slenderness, wood with its grain along the legs: never past Euler with the margin (B10-1)", () => {
  const FEET: Record<number, number[][]> = { 1: [[0, 0]], 2: [[-20, 0], [20, 0]], 3: [[-20, -12], [20, -12], [0, 22]], 4: [[-20, -20], [20, -20], [-20, 20], [20, 20]] };
  // Wood with its grain along the legs: across it, a leg is some twenty times softer and no hand sum for a plain column fits.
  const PARTS = [alu, { material: "steel", making: "cut" }, { material: "pla", making: "printed", up: "z" }, { material: "pine", making: "cut", grain: "z" }] as const;
  const SLENDER = [20, 50, 100, 200];
  const SIDE = 4;
  const TOP = 10;

  it.each([1, 2, 3, 4])("%i legs 4 x 4 mm under a top 60 x 60 x 10, slenderness 20 to 200, aluminium, steel, PLA and pine", (legs) => {
    for (const [i, slender] of SLENDER.entries()) {
      const part = PARTS[(i + legs - 1) % 4];
      const long = Math.round(((slender * SIDE) / Math.sqrt(12)) * 10) / 10;
      const design = onLegs(FEET[legs], SIDE, long, { wide: 60, thick: TOP }, part, 1);
      const { report, strong, E } = solved(design, 600);
      const EI = (E * SIDE ** 4) / 12;
      // One leg, or two in a line: the top leans with them, and each is a post held at its foot under a stiff head with the weight on it.
      // Three or four: the top cannot lean, the legs sway, and each bows like a column held straight at both ends.
      const plain = (legs * Math.PI ** 2 * EI) / ((legs <= 2 ? 2 : 1) * long) ** 2;
      const hand = legs <= 2 ? legs * underStiffTop(EI, long, TOP) : plain;
      const said = `${legs} legs, slenderness ${slender}, ${part.material}`;
      // The sum is made, and came to rest.
      expect(Number.isFinite(strong.sideways), said).toBe(true);
      expect(strong.sidewaysUnsure, said).toBeUndefined();
      // Never more than Euler's load with the margin, by more than 15 %.
      const margin = design.tests.load.margin;
      expect((report.safeKg! * GRAVITY) / (plain / margin), said).toBeLessThan(1.15);
      expect((report.safeKg! * GRAVITY) / (hand / margin), said).toBeLessThan(1.15);
      // Long legs give way as the hand sum says. Short ones are crushed first, or sheared, and stay below it.
      expect(strong.sideways / hand, said).toBeLessThan(1.15);
      if (slender >= 100) expect(strong.sideways / hand, said).toBeGreaterThan(0.85);
    }
  }, 120_000);
});

describe("a column of middle length gives way to crushing and bowing out together (B10-5)", () => {
  it("Johnson's parabola: Euler where the column is long, less than either where it is of middle length, nothing far away", () => {
    // Long: the sideways load is under half the crushing load.
    expect(withCrushing(1000, 400)).toBe(400);
    expect(withCrushing(1000, 500)).toBe(500);
    // Middle: crush x (1 - crush / (4 x sideways)).
    expect(withCrushing(1000, 1000)).toBeCloseTo(750, 6);
    expect(withCrushing(27_600, 42_100)).toBeCloseTo(27_600 * (1 - 27_600 / (4 * 42_100)), 6);
    expect(withCrushing(1000, 3000)).toBeCloseTo(1000 * (1 - 1 / 12), 6);
    // It fades out between three and four times, without a step, and never passes either load.
    expect(withCrushing(1000, 3500)).toBeCloseTo(1000 * (1 - 0.5 / 14), 6);
    expect(withCrushing(1000, 3999.999)).toBeCloseTo(1000, 3);
    expect(withCrushing(1000, 4000)).toBe(4000);
    expect(withCrushing(1000, Infinity)).toBe(Infinity);
    expect(withCrushing(Infinity, 700)).toBe(700);
    for (let s = 100; s < 5000; s += 37) { const both = withCrushing(1000, s); if (s < 4000) expect(both).toBeLessThanOrEqual(Math.min(1000, s) + 1e-9); expect(both).toBeGreaterThan(0.49 * Math.min(1000, s)); }
  });

  it("aluminium 10 x 10 x 58 held at one end and pushed in (K L / r = 40): the range comes down to Johnson's 2,352 kg", () => {
    // By hand: Euler pi^2 x 68,900 x 833 / 116^2 = 42.1 kN, crushing 276 x 100 = 27.6 kN. Johnson: 27.6 x (1 - 27.6 / (4 x 42.1))
    // = 23.1 kN = 2,352 kg; AISC 360 E3: 0.658^(27.6 / 42.1) x 27.6 = 21.0 kN = 2,139 kg. Before: "gives way at 2,636 to 3,920 kg".
    const design = make(bar(58, 10, 10), alu, { kg: 1000, held: "left", where: "right", way: "in" });
    const { report, strong } = solved(design);
    expect(strong.sideways / 42_100).toBeGreaterThan(0.9);
    expect(strong.sideways / 42_100).toBeLessThan(1.1);
    const range = report.numbers.find((item) => item.label.key === "build.number.breaks")!.value;
    const [low, high] = [(range.vars!.low as Msg).vars!.n as number, (range.vars!.high as Msg).vars!.n as number];
    expect(low).toBeLessThan(2352);
    expect(high).toBeGreaterThan(2352);
    expect(low / 2139).toBeLessThan(1.05);
    // The safe weight is half of Johnson's load, not half of the crushing load.
    expect(report.safeKg! / 1176).toBeGreaterThan(0.95);
    expect(report.safeKg! / 1176).toBeLessThan(1.03);
    expect(report.notes.map((note) => note.key)).toContain("build.strong.note.middle");
    const note = report.notes.find((item) => item.key === "build.strong.note.middle")!;
    expect(plain(en(note))).toMatch(/^Neither short nor long: alone, bowing out sideways would take 4,2\d\d kg and crushing 2,[78]\d\d kg\. A column like this gives way to both at once, at about 2,3\d\d kg \(Johnson's rule for columns of middle length\)\.$/);
    expect(plain(es(note))).toMatch(/^Ni corta ni larga: vencerse de lado pediría 4\.?2\d\d kg y aplastarse 2\.?[78]\d\d kg\. Una columna así cede con las dos cosas a la vez, hacia 2\.?3\d\d kg \(regla de Johnson para columnas de largo medio\)\.$/);
    expect(es(note).length).toBeLessThanOrEqual(220);
    say(report);
    // A long column is left to Euler alone, and says nothing of the kind.
    const long = solved(make(bar(300, 6, 6), alu, { kg: 10, held: "left", where: "right", way: "in" }));
    expect(long.strong.sideways / 204).toBeGreaterThan(0.95);
    expect(long.strong.sideways / 204).toBeLessThan(1.05);
    expect(long.report.safeKg! / 10.4).toBeGreaterThan(0.95);
    expect(long.report.safeKg! / 10.4).toBeLessThan(1.05);
    expect(long.report.notes.map((item) => item.key)).not.toContain("build.strong.note.middle");
  }, 120_000);
});

describe("a hole with a thread cut in it is a hole to hold the part by (B10-7)", () => {
  const tapped = (x: number) => step("thread", { across: 6, pitch: 1, length: 5, play: 0 }, { form: "sharp" }, { op: "cut", at: [String(x), "0", "0"] });
  const drilled = (x: number) => step("hole", { across: 6, depth: 30 }, { along: "z" }, { at: [String(x), "0", "5"] });
  const strip = (holes: Step[]) => make(bar(100, 20, 5), alu, { kg: 2, held: "holes", where: "right", way: "bottom" }, holes);

  it("is found among the part's holes, with the depth its turns reach in", () => {
    const bores = boresOf(resolveDesign(strip([tapped(-40), tapped(-25)])).parts[0]);
    expect(bores).toHaveLength(2);
    expect(bores[0]).toMatchObject({ from: [-40, 0, 0], to: [-40, 0, 5], r: 3 });
    // A sharp thread of 1 mm a turn is 0.6134 mm deep.
    expect(bores[0].deep).toBeCloseTo(0.6134, 3);
    // A plain hole has no such depth.
    expect(boresOf(resolveDesign(strip([drilled(-40)])).parts[0])[0].deep).toBeUndefined();
  });

  it("a strip held by two tapped M6 holes is worked out, and holds what it holds on two plain holes of 6 mm", () => {
    // Before: "nothing holds the part", since a thread was no hole. Held at its holes, the strip sticks out 65 mm past the nearer one.
    const threaded = solved(strip([tapped(-40), tapped(-25)]));
    const drilledOnes = solved(strip([drilled(-40), drilled(-25)]));
    expect(threaded.report.verdict).toBe("pass");
    expect(drilledOnes.report.verdict).toBe("pass");
    expect(threaded.report.safeKg! / drilledOnes.report.safeKg!).toBeGreaterThan(0.85);
    // By hand, at the middle of the nearer hole, 75 mm from the load: what is left of the width is 14 mm beside a hole of 6, and up to 15.2 mm
    // beside a thread, whose core is 4.77 mm. So the strip starts to give at 276 x 14 x 25 / 6 / 75 N = 21.9 kg and at 23.8 kg, and folds at
    // 1.5 times that. A thread may hold up to 1.09 times as much, and the two answers may each be a little off (it was: at most 1.15 in all).
    expect(threaded.report.safeKg! / drilledOnes.report.safeKg!).toBeLessThan(1.15 * 1.09);
    for (const [{ report }, gives] of [[drilledOnes, 21.9], [threaded, 23.8]] as const) {
      expect(2 * report.safeKg!).toBeGreaterThan(0.9 * gives);
      expect(2 * report.safeKg!).toBeLessThan(1.5 * gives);
    }
    expect(threaded.report.notes.map((note) => note.key)).toContain("build.strong.note.bare");
    say(threaded.report);
  }, 120_000);
});

describe("every answer says what it does not count: warmth, and a load that comes and goes (B10-8)", () => {
  it("the note is in the answer by small bricks, in both languages", () => {
    const { report } = solved(make(bar(100, 20, 5), alu, { kg: 2, held: "one", where: "tip" }), 600);
    const note = report.notes.find((item) => item.key === "build.strong.note.once")!;
    expect(plain(en(note))).toBe("Counted at room temperature, for a load put on once. Plastics soften when warm (PLA from about 55 °C), and any material tires when it is flexed very many times: neither is counted.");
    expect(plain(es(note))).toContain("a temperatura ambiente y con la carga puesta una sola vez");
    expect(es(note).length).toBeLessThanOrEqual(220);
  }, 60_000);
});

describe("a plain strip lying flat keeps its plain answer when its sums for giving way sideways do not come to rest (B10-1)", () => {
  it("2000 x 10 x 2 mm on two supports: nothing is said of giving way sideways, not even that it could not be worked out", () => {
    const { report, strong } = solved(make(bar(2000, 10, 2), alu, { kg: 0.05, held: "both", where: "tip", droop: 2 }));
    expect(strong.sideways).toBe(Infinity);
    expect(strong.sidewaysUnsure).toBeUndefined();
    expect(report.findings.map((item) => item.id).filter((id) => id.startsWith("sideways"))).toEqual([]);
  }, 120_000);
});
