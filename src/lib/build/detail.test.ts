import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { changeUnit, cleanDesign, fromFile, toFile } from "./clean";
import { addStep, firstCopies, madeAs } from "./edits";
import { gearLoop, letterLoops, wide, type Kernel } from "./detail";
import { newCopies, newDesign, newPart, newStep } from "./doc";
import { sectionArea, secondMoment, testLoad } from "./load";
import { boundsOf, testMaking } from "./making";
import { crosses, loopOf, mostRound, startOutline, startProfile } from "./outline";
import { FINE_KINDS, KINDS } from "./parts";
import { resolveDesign, withFaults } from "./resolve";
import { buildDesign, buildKind, meshOf } from "./shape";
import { starter } from "./starters";
import type { Design, QuickKind, Step } from "./types";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

const step = (kind: QuickKind, sizes: Record<string, string> = {}, options: Record<string, string> = {}, more: Partial<Step> = {}): Step => { const s = newStep(kind); return { ...s, sizes: { ...s.sizes, ...sizes }, options: { ...s.options, ...options }, ...more }; };
const design = (...steps: Step[]): Design => ({ ...newDesign("t"), parts: [{ ...newPart("p", steps[0]), steps }] });
const solved = (...steps: Step[]) => { const r = resolveDesign(design(...steps)); expect(Object.values(r.parts[0].errors)).toEqual([]); return r; };
const solid = (...steps: Step[]) => { const r = solved(...steps); return buildDesign(k, r).get(r.parts[0].id)!.shape; };
const problem = (s: Step) => Object.values(resolveDesign(design(s)).parts[0].errors)[0]?.key;
const near = (got: number, want: number, share: number) => expect(Math.abs(got / want - 1), `${got} against ${want}`).toBeLessThan(share);

describe("shapes for finer work", { timeout: 30_000 }, () => {
  it.each(Object.keys(KINDS) as QuickKind[])("%s: one whole solid, inside the space it says it takes", (kind) => {
    if (KINDS[kind].cutOnly) return;
    const s = step(kind, KINDS[kind].sizes.some((item) => item.key === "edge") ? { edge: "0.5" } : {});
    const shape = solid(s);
    expect(shape.status()).toBe("NoError");
    expect(shape.volume()).toBeGreaterThan(0);
    const [low, high] = boundsOf(solved(s).parts[0].steps[0]);
    const box = shape.boundingBox();
    const slack = kind === "text" ? 4 : 1e-3;
    for (let i = 0; i < 3; i += 1) { expect(box.min[i]).toBeGreaterThan(low[i] - slack); expect(box.max[i]).toBeLessThan(high[i] + slack); expect(high[i] - low[i]).toBeLessThan((box.max[i] - box.min[i]) * 1.2 + 0.1); }
    expect(meshOf(shape).points.every(Number.isFinite)).toBe(true);
  });

  it("have the volumes that the textbook gives", () => {
    near(solid(step("ball", { across: "30" })).volume(), (Math.PI / 6) * 30 ** 3, 0.003);
    near(solid(step("ball", { across: "30" }, { part: "half" })).volume(), (Math.PI / 12) * 30 ** 3, 0.003);
    near(solid(step("cone", { across: "20", top: "10", height: "30" })).volume(), (Math.PI * 30 * (100 + 50 + 25)) / 3, 0.003);
    near(solid(step("cone", { across: "0", top: "10", height: "30" })).volume(), (Math.PI * 30 * 25) / 3, 0.01);
    near(solid(step("polygon", { sides: "6", across: "20", height: "10" })).volume(), (Math.sqrt(3) / 2) * 400 * 10, 1e-6);
    near(solid(step("donut", { outside: "40", thick: "6" })).volume(), 2 * Math.PI ** 2 * 17 * 9, 0.004);
    near(solid(step("spring", { outside: "20", wire: "2", length: "40", turns: "6" })).volume(), Math.PI * Math.hypot(2 * Math.PI * 9 * 6, 38), 0.01);
    // A rounded edge takes away r² (1 − π/4) all along its length.
    const [l, w, h, r] = [100, 40, 20, 3];
    near(solid(step("bar", { length: `${l}`, width: `${w}`, height: `${h}`, edge: `${r}` })).volume(),
      (l - 2 * r) * (w - 2 * r) * (h - 2 * r) + 2 * r * ((l - 2 * r) * (w - 2 * r) + (l - 2 * r) * (h - 2 * r) + (w - 2 * r) * (h - 2 * r)) + Math.PI * r * r * (l + w + h - 6 * r) + (4 / 3) * Math.PI * r ** 3, 0.001);
  });

  it("softens the edges of a bent outline as it does those of a plain one", () => {
    const square = [{ x: -20, y: -10, r: 0 }, { x: 20, y: -10, r: 0 }, { x: 20, y: 10, r: 0 }, { x: -20, y: 10, r: 0 }];
    for (const edges of ["round", "bevel"]) near(solid(step("drawn", { height: "10", edge: "2" }, { edges }, { outline: square })).volume(), solid(step("plate", { length: "40", width: "20", thick: "10", edge: "2" }, { edges })).volume(), 1e-4);
    // Too tight to move every side in: the slower way takes over.
    const notch = [{ x: 0, y: 0, r: 0 }, { x: 30, y: 0, r: 0 }, { x: 30, y: 20, r: 0 }, { x: 16, y: 20, r: 0 }, { x: 15, y: 19, r: 0 }, { x: 14, y: 20, r: 0 }, { x: 0, y: 20, r: 0 }];
    const [sharp, soft] = ["0", "2"].map((edge) => solid(step("drawn", { height: "10", edge }, {}, { outline: notch })).volume());
    expect(soft).toBeLessThan(sharp);
    expect(soft).toBeGreaterThan(sharp * 0.9);
  });

  it("makes gears that turn together without touching, and touch when they stand too close", () => {
    // The first gear has a tooth pointing along x. The second needs a gap there, or for a ring the space for a tooth.
    const pair = (a: number, b: number, inside: boolean, closer: number, turned: number) => {
      const one = k.Manifold.extrude([gearLoop(a, 2, 0.1, false)], 5).rotate([0, 0, turned]);
      const two = k.Manifold.extrude([gearLoop(b, 2, 0.1, inside)], 5);
      return inside
        ? one.translate([b - a + closer, 0, 0]).intersect(k.Manifold.cylinder(5, b + 8, b + 8, 96).subtract(two).rotate([0, 0, (turned * a) / b])).volume()
        : one.intersect(two.rotate([0, 0, 180 + 180 / b - (turned * a) / b]).translate([a + b - closer, 0, 0])).volume();
    };
    for (const turned of [0, 2, 5, 9, 13]) {
      expect(pair(20, 31, false, 0, turned)).toBeLessThan(0.02);
      expect(pair(18, 40, false, 0, turned)).toBeLessThan(0.02);
      expect(pair(20, 60, true, 0, turned)).toBeLessThan(0.02);
    }
    expect(pair(20, 31, false, 0.8, 5)).toBeGreaterThan(0.5);
    expect(pair(20, 60, true, 0.8, 5)).toBeGreaterThan(0.5);
  });

  it("makes a screw that fits the hole cut for it, and one without room that does not", () => {
    const screw = (sizes: Record<string, string>) => solid(step("thread", { across: "8", pitch: "1.25", length: "10", ...sizes }));
    const nut = (play: string, hand = "right") => solid(step("polygon", { across: "13", height: "10" }), step("thread", { across: "8", pitch: "1.25", length: "10", play }, { hand }, { op: "cut" }));
    expect(screw({}).intersect(nut("0.2")).volume()).toBeLessThan(0.01);
    expect(screw({ across: "8.4" }).intersect(nut("0")).volume()).toBeGreaterThan(5);
    expect(screw({}).intersect(nut("0.2", "left")).volume()).toBeGreaterThan(20);
    // It holds: half a turn's worth of pull and the teeth meet.
    expect(screw({}).translate([0, 0, 0.625]).intersect(nut("0.2")).volume()).toBeGreaterThan(20);
  });

  it("writes every letter it knows, each the right way out", () => {
    for (const c of "ABCabc123ñÑáéíóúü¿¡@&%8Øß°") near(k.Manifold.extrude(new k.CrossSection(letterLoops(c, 20)), 1).volume(), Math.abs(k.Manifold.extrude(new k.CrossSection(letterLoops(c, 20)), 1).volume()), 1e-9);
    expect(k.Manifold.extrude(new k.CrossSection(letterLoops("O", 20)), 1).genus()).toBe(1);
    expect(k.Manifold.extrude(new k.CrossSection(letterLoops("8", 20)), 1).genus()).toBe(2);
    const plate = step("plate", { length: "60", width: "20", thick: "4" });
    const cut = solid(plate, step("text", { tall: "10", deep: "1" }, {}, { op: "cut", text: "Hi", at: ["0", "0", "4"] }));
    const raised = solid(plate, step("text", { tall: "10", deep: "1" }, {}, { text: "Hi", at: ["0", "0", "4"] }));
    near(4800 - cut.volume(), raised.volume() - 4800, 0.001);
    expect(raised.decompose()).toHaveLength(1);
    expect(wide("Hi", 10)).toBeGreaterThan(8);
    const [thin, plain, fat] = ["light", "normal", "bold"].map((weight) => solid(step("text", {}, { weight }, { text: "Hi" })).volume());
    expect(thin).toBeLessThan(plain);
    expect(fat).toBeGreaterThan(plain * 1.3);
  });

  it("copies in rows, circles and mirrors, and cuts each of them", () => {
    const plate = step("plate", { length: "100", width: "100", thick: "4" });
    const one = 40_000 - solid(plate, step("hole", { across: "5", depth: "20" })).volume();
    const cut = (copies: Partial<NonNullable<Step["copies"]>>, at: Step["at"]) => (40_000 - solid(plate, step("hole", { across: "5", depth: "20" }, {}, { at, copies: { ...newCopies("row", "mm"), ...copies } })).volume()) / one;
    expect(cut({ count: "4", gap: "10" }, ["-20", "0", "0"])).toBeCloseTo(4, 3);
    expect(cut({ count: "4", gap: "10", rows: "3", rowGap: "-12" }, ["-20", "0", "0"])).toBeCloseTo(12, 3);
    expect(cut({ way: "circle", along: "z", count: "6" }, ["30", "0", "0"])).toBeCloseTo(6, 3);
    expect(cut({ way: "circle", along: "z", count: "3", angle: "90" }, ["30", "0", "0"])).toBeCloseTo(3, 3);
    expect(cut({ way: "mirror", along: "x" }, ["30", "0", "0"])).toBeCloseTo(2, 3);
    const places = solved(plate, step("hole", {}, {}, { at: ["30", "0", "0"], copies: { ...newCopies("circle", "mm"), count: "3", angle: "90" } })).parts[0].steps.slice(1).map((item) => item.pose.t.map((n) => Math.round(n) + 0));
    expect(places).toEqual([[30, 0, 0], [21, 21, 0], [0, 30, 0]]);
    // A mirrored right-hand screw is a left-hand one, and still a solid.
    expect(solid(step("thread", {}, {}, { at: ["20", "0", "0"], copies: { ...newCopies("mirror", "mm") } })).volume()).toBeGreaterThan(0);
  });

  it("copies another part from where that part stands, joined and cut", () => {
    const base = newPart("base", step("plate", { length: "100", width: "100", thick: "4" }), { at: ["7", "0", "0"] });
    const block = newPart("block", step("bar", { length: "6", width: "6", height: "10" }), { at: ["37", "0", "0"], turn: ["0", "0", "90"] });
    const volume = (op: "add" | "cut", copies: Partial<NonNullable<Step["copies"]>>) => {
      const joined = { ...newStep("part"), op, options: { part: block.id }, copies: { ...newCopies("row", "mm"), ...copies } };
      const r = resolveDesign({ ...newDesign("t"), parts: [{ ...base, steps: [...base.steps, joined] }, block] });
      const shape = buildDesign(k, r).get(base.id)!.shape;
      return { volume: shape.volume(), box: shape.boundingBox() };
    };
    const one = volume("add", { count: "1" }).volume - 40_000;
    expect(one).toBeGreaterThan(100);
    for (const [copies, n] of [[{ count: "3", gap: "-20" }, 3], [{ way: "circle", along: "z", count: "4" }, 4], [{ way: "mirror", along: "x" }, 2]] as const) {
      expect((volume("add", copies).volume - 40_000) / one).toBeCloseTo(n, 3);
      expect((40_000 - volume("cut", copies).volume) / (40_000 - volume("cut", { count: "1" }).volume)).toBeCloseTo(n, 3);
    }
  });

  it("cuts letters as deep as asked, from where they are put", () => {
    const plate = step("plate", { length: "60", width: "20", thick: "4" });
    const gone = (deep: string) => 4800 - solid(plate, step("text", { tall: "10", deep }, {}, { op: "cut", text: "Hi", at: ["0", "0", "4"] })).volume();
    expect(gone("2") / gone("1")).toBeCloseTo(2, 3);
    expect(gone("0.5") / gone("1")).toBeCloseTo(0.5, 3);
    const d = design(plate);
    const added = addStep(d, d.parts[0].id, "text", "cut");
    expect(added.design.parts[0].steps[1].at[2]).toBe("4");
  });

  it("says so when soft edges eat a whole drawing", () => {
    const outline = [[-20, -10], [20, -10], [20, 10], [-20, 10]].map(([x, y]) => ({ x, y, r: 0 }));
    const eaten = design(step("drawn", { height: "30", edge: "11" }, {}, { outline }));
    const id = eaten.parts[0].id;
    const { errors } = buildDesign(k, resolveDesign(eaten)).get(id)!;
    expect(Object.values(errors)[0]?.key).toBe("build.fault.edgeEats");
    expect(testMaking(eaten, withFaults(resolveDesign(eaten), errors)).verdict).toBe("fail");
    expect(solid(step("drawn", { height: "30", edge: "3" }, {}, { outline })).volume()).toBeGreaterThan(20_000);
  });

  it("keeps wide drawings whole when they are spun, saved and pulled again", () => {
    const wideOne = step("drawn", {}, {}, { outline: [[-1000, 0], [1000, 0], [1000, 20], [-1000, 20]].map(([x, y]) => ({ x, y, r: 0 })) });
    const spun = madeAs(wideOne, "spun");
    expect(spun.outline!.map((p) => p.x)).toEqual([0, 2000, 2000, 0]);
    expect(cleanDesign(JSON.parse(JSON.stringify(design(spun))))!.parts[0].steps[0].outline).toEqual(spun.outline);
    expect(madeAs(spun, "pulled").outline).toEqual(wideOne.outline);
    expect(madeAs(step("drawn"), "pulled").outline).toEqual(step("drawn").outline);
  });

  it("starts a row of holes with solid between them", () => {
    for (const kind of ["hole", "screwhole"] as const) {
      const holes = step(kind);
      const d = design(step("plate"), holes);
      const copies = firstCopies(d, d.parts[0].id, holes.id, "row");
      expect(Number(copies.gap)).toBeGreaterThan(Number(holes.sizes.head ?? holes.sizes.across));
      expect(Number(copies.rowGap)).toBe(Number(copies.gap));
    }
  });

  it("knows how much room a drawing takes that is spun part of the way", () => {
    const outline = [[100, 0], [120, 0], [120, 10], [100, 10]].map(([x, y]) => ({ x, y, r: 0 }));
    for (const round of [30, 90, 135, 200, 300, 360]) {
      const s = step("drawn", { round: String(round) }, { made: "spun" }, { outline });
      const [low, high] = boundsOf(solved(s).parts[0].steps[0]);
      const box = solid(s).boundingBox();
      for (let i = 0; i < 3; i += 1) { expect(Math.abs(low[i] - box.min[i]), `${round}`).toBeLessThan(0.2); expect(Math.abs(high[i] - box.max[i]), `${round}`).toBeLessThan(0.2); }
      const ids = testMaking(design(s), resolveDesign(design(s))).findings.map((item) => item.id);
      // Up to 135 degrees it is at most 205 mm wide, and the printer takes 220.
      expect(ids.includes("tooBig")).toBe(round > 135);
    }
  });

  it("says what is wrong with sizes that cannot be made", () => {
    expect(problem(step("plate", { corners: "30" }))).toBe("build.fault.cornersBig");
    expect(problem(step("plate", { edge: "3" }))).toBe("build.fault.edgeBig");
    expect(problem(step("box", { edge: "3" }))).toBe("build.fault.edgeWall");
    expect(problem(step("polygon", { sides: "5.5" }))).toBe("build.fault.whole");
    expect(problem(step("polygon", { sides: "2" }))).toBe("build.fault.few");
    expect(problem(step("gear", { teeth: "900" }))).toBe("build.fault.many");
    expect(problem(step("gear", { bore: "36" }))).toBe("build.fault.boreBig");
    expect(problem(step("thread", { pitch: "7" }))).toBe("build.fault.pitchBig");
    expect(problem(step("thread", { pitch: "0.1", length: "100" }))).toBe("build.fault.threadLong");
    expect(problem(step("spring", { length: "10" }))).toBe("build.fault.coilsTouch");
    expect(problem(step("text", {}, {}, { text: "  " }))).toBe("build.fault.noText");
    expect(problem(step("drawn", {}, {}, { outline: [] }))).toBe("build.fault.outlineFew");
    expect(problem(step("drawn", {}, { made: "spun" }))).toBe("build.fault.outlineAxis");
    expect(problem(step("drawn", {}, {}, { outline: [{ x: 0, y: 0, r: 0 }, { x: 10, y: 10, r: 0 }, { x: 10, y: 0, r: 0 }, { x: 0, y: 10, r: 0 }] }))).toBe("build.fault.outlineCrosses");
    expect(problem(step("ball", {}, {}, { copies: { ...newCopies("row", "mm"), count: "2.5" } }))).toBe("build.fault.whole");
    expect(problem(step("ball", {}, {}, { copies: { ...newCopies("row", "mm"), count: "400", rows: "400" } }))).toBe("build.fault.many");
  });

  it("rounds a corner no further than its sides allow, and never makes a crossing by it", () => {
    const start = startOutline();
    for (const r of [0, 1, 5, 50, 1000]) for (const smooth of [false, true]) expect(crosses(loopOf(start.map((p) => ({ ...p, r })), smooth))).toBe(false);
    expect(crosses(loopOf(startProfile(), false))).toBe(false);
    expect(mostRound([{ x: 0, y: 0, r: 0 }, { x: 10, y: 0, r: 0 }, { x: 10, y: 10, r: 0 }, { x: 0, y: 10, r: 0 }], 0)).toBeCloseTo(5, 6);
  });

  it("keeps everything when saved, opened and changed to inches", () => {
    const d = design(...FINE_KINDS.map((kind, i) => ({ ...step(kind), op: i && KINDS[kind].cutOnly ? "cut" as const : "add" as const, ...(i === 2 ? { copies: newCopies("circle", "mm") } : {}) })));
    d.parts[0].colour = "#aa3300";
    expect(fromFile(toFile(d))).toEqual(d);
    const inches = resolveDesign(changeUnit(d, "in"));
    const before = resolveDesign(d);
    before.parts[0].steps.forEach((s, i) => { for (const [key, value] of Object.entries(s.v)) expect(inches.parts[0].steps[i].v[key]).toBeCloseTo(value, 2); s.pose.t.forEach((n, j) => expect(inches.parts[0].steps[i].pose.t[j]).toBeCloseTo(n, 2)); });
    expect(changeUnit(d, "in").parts[0].steps[2].copies!.count).toBe("6");
    // Designs from before these sizes existed still open as they were.
    const old = JSON.parse(JSON.stringify(design(step("plate"))));
    delete old.parts[0].steps[0].sizes.edge; delete old.parts[0].steps[0].sizes.corners; delete old.parts[0].steps[0].options.edges;
    expect(solid(cleanDesign(old)!.parts[0].steps[0]).volume()).toBeCloseTo(16_000, 3);
  });

  it("weakens a bar as much as its rounded edges take away", () => {
    const b = { length: 100, width: 10, height: 10, round: false };
    // Rounded all the way, a square bar is a round one.
    expect(secondMoment({ ...b, edge: 5 })).toBeCloseTo((Math.PI / 64) * 1e4, 0);
    expect(sectionArea({ ...b, edge: 5 })).toBeCloseTo(Math.PI * 25, 6);
    // Bevelled all the way, it stands on its corner: a⁴/12 with a = 10/√2.
    expect(secondMoment({ ...b, edge: 5, bevel: true })).toBeCloseTo(2500 / 12, 3);
    const safe = (edge: string) => { const d = design(step("bar", { edge })); d.tests.load.part = d.parts[0].id; return testLoad(d, resolveDesign(d)).safeKg!; };
    expect(safe("2") / safe("0")).toBeGreaterThan(0.85);
    expect(safe("2") / safe("0")).toBeLessThan(0.97);
  });

  it("says what is hard to make, once for all copies", () => {
    const d = design(step("plate"), step("hole", { across: "1", depth: "20" }, {}, { copies: newCopies("row", "mm") }));
    expect(testMaking(d, resolveDesign(d)).findings.filter((item) => item.id === "closesUp")).toHaveLength(1);
    const ids = (s: Step) => { const one = design(s); return testMaking(one, resolveDesign(one)).findings.map((item) => item.id); };
    expect(ids(step("thread", { pitch: "0.5" }))).toContain("fineThread");
    expect(ids(step("gear", { teeth: "9" }))).toContain("fewTeeth");
    expect(ids(step("text", { tall: "2" }))).toContain("thin");
    expect(ids(step("text", { tall: "20", deep: "2" }))).not.toContain("thin");
  });

  it("builds one kind on its own", () => { expect(buildKind(k, solved(step("cone")).parts[0].steps[0]).volume()).toBeGreaterThan(0); });
});

it("the example with two gears has nothing wrong and nothing that touches, however far it is turned", { timeout: 30_000 }, () => {
  const made = starter("gears", (key) => key);
  const resolved = resolveDesign(made);
  const shapes = buildDesign(k, resolved);
  const [base, small, large, knob] = resolved.parts.map((part) => { expect(part.errors).toEqual({}); const built = shapes.get(part.id)!; expect(built.errors).toEqual({}); return { shape: built.shape, pose: part.pose }; });
  const placed = ({ shape, pose }: typeof base, turn = 0) => shape.rotate([0, 0, turn + (Math.atan2(pose.r[1][0], pose.r[0][0]) * 180) / Math.PI]).translate(pose.t);
  for (const turn of [0, 4, 11]) {
    const all = [placed(base), placed(small, turn), placed(large, -turn / 2), placed(knob, turn)];
    for (let i = 0; i < 4; i += 1) for (let j = i + 1; j < 4; j += 1) expect(all[i].intersect(all[j]).volume(), `${i} and ${j}`).toBeLessThan(0.05);
  }
});
