import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { make } from "../motion/better";
import { fromItem } from "../motion/bought";
import { emptyDesign, ENGINE } from "../motion/doc";
import { EXAMPLES } from "../motion/examples";
import { LIBRARY } from "../motion/library";
import { strains } from "../motion/tryEngine";
import { askFor, judge } from "../strong/judge";
import { cleanDesign } from "./clean";
import { suggestFixes } from "./fix";
import { buildFrom } from "./fromMotion";
import { MATERIALS } from "./materials";
import { resolveDesign } from "./resolve";
import { buildDesign, meshOf, placed, type Kernel } from "./shape";
import { runTest } from "./tests";
import type { Contact } from "./protocol";
import type { Design } from "./types";

let kernel: Kernel;
beforeAll(async () => {
  const m = await Module();
  m.setup();
  kernel = m;
});

/** Builds it for real, and says which parts share space. */
function builtOf(design: Design) {
  const resolved = resolveDesign(design);
  const built = buildDesign(kernel, resolved);
  const errors = [...built.entries()].flatMap(([id, part]) => Object.values(part.errors).map((why) => `${design.parts.find((item) => item.id === id)!.name}: ${why.key}`));
  const shapes = resolved.parts.map((part) => ({ id: part.id, shape: placed(built.get(part.id)!.shape, part.pose), faults: [part.placeError, ...Object.values(part.errors)].filter(Boolean) }));
  const contacts: Contact[] = [];
  for (let i = 0; i < shapes.length; i += 1) for (let j = i + 1; j < shapes.length; j += 1) {
    const overlap = Math.max(0, shapes[i].shape.intersect(shapes[j].shape).volume());
    contacts.push({ a: shapes[i].id, b: shapes[j].id, overlap, gap: overlap > 0 ? 0 : shapes[i].shape.minGap(shapes[j].shape, 50) });
  }
  return { resolved, contacts, errors: [...errors, ...shapes.flatMap((part) => part.faults.map((fault) => fault!.key))] };
}
const say = (key: string) => key;
/** The strength test with the solver's answer, as the page shows it. */
function strengthOf(design: Design) {
  const resolved = resolveDesign(design);
  const target = resolved.byId.get(design.tests.load.part)!;
  const asked = askFor(design, target, meshOf(buildDesign(kernel, resolved).get(target.id)!.shape))!;
  return runTest(design, "load", null, resolved, judge(asked), asked);
}

const cases = [
  ...LIBRARY.map((item) => [item.id, { ...emptyDesign("x", "bought"), bought: fromItem(item) }] as const),
  ...EXAMPLES.filter((item) => item.how !== "bought").map((item) => [`example ${item.id}`, make({ ...emptyDesign("x", "motor"), job: item.job }, item.how, item.volts)] as const),
];

describe("a motor in the Build page", () => {
  it.each(cases)("%s fits in its housing", (_, motion) => {
    const design = buildFrom(motion, say);
    if ("why" in design) {
      expect(["wire", "muscle", "engine"]).toContain(motion.bought.family);
      return;
    }
    expect(cleanDesign(JSON.parse(JSON.stringify(design)))).toEqual(design);
    const { resolved, contacts, errors } = builtOf(design);
    expect(errors).toEqual([]);
    const fit = runTest(design, "fit", contacts, resolved);
    expect(fit.findings.filter((item) => item.level === "fail" || item.level === "warn").map((item) => `${item.id} ${JSON.stringify(item.text)}`)).toEqual([]);
  });
  it("a housing past the size of a printer is cut from metal, and no shaft is too thin to make", () => {
    const big = { ...emptyDesign("x", "round") };
    const huge = buildFrom({ ...big, round: { ...big.round, iron: big.round.iron * 5, hole: big.round.hole * 5, shell: big.round.shell * 5, tooth: big.round.tooth * 5, yoke: big.round.yoke * 5, thick: big.round.thick * 5, gap: big.round.gap * 2 } }, say);
    if ("why" in huge) throw new Error(huge.why);
    expect(huge.parts.filter((part) => ["build.motor.housing", "build.motor.lid"].includes(part.name)).map((part) => part.making)).toEqual(["cut", "cut"]);
    expect(runTest(huge, "make").verdict).not.toBe("fail");
    const small = { ...emptyDesign("x", "swing") };
    const by = 0.15;
    const tiny = buildFrom({ ...small, swing: { ...small.swing, hole: small.swing.hole * by, tall: small.swing.tall * by, magnet: small.swing.magnet * by, thick: small.swing.thick * by, away: small.swing.away * by } }, say);
    if (!("why" in tiny)) expect(runTest(tiny, "make").findings.filter((item) => item.level === "fail").map((item) => item.id)).toEqual([]);
  });
  it.each([{}, { bore: 100, stroke: 110, squeeze: 18, fuel: "diesel" as const }, { boost: 0.8 }])("a cylinder is tested at the peak pressure of its engine: %o", (own) => {
    const motion = { ...emptyDesign("x", "engine"), engine: { ...ENGINE, ...own } };
    const design = buildFrom(motion, say);
    if ("why" in design) throw new Error(design.why);
    expect(design.tests.pressure.bar).toBe(Math.round(strains(motion.engine, motion.engine.bestAt).peak / 1e5));
    expect(design.tests.pressure.bar).toBeGreaterThan(35);
  });
  it("an engine of any bore arrives with a piston that can be made (X6)", () => {
    const least = MATERIALS.aluminium.makings.cut!.minWall;
    for (let bore = 8; bore <= 300; bore += bore < 40 ? 1 : 13) for (const [stroke, wall, rod] of [[0.75 * bore, Math.max(1.5, 0.1 * bore), 0.25 * bore], [1.2 * bore, Math.max(1, 0.06 * bore), Math.max(2, 0.2 * bore)]]) {
      const design = buildFrom({ ...emptyDesign("x", "engine"), engine: { ...ENGINE, bore, stroke, wall, rod } }, say);
      if ("why" in design) throw new Error(`bore ${bore}: ${design.why}`);
      const skirt = resolveDesign(design).parts[1].steps[0].v.wall;
      expect(skirt, `bore ${bore}`).toBeGreaterThanOrEqual(least);
      // Above the small ones it is the six hundredths of the bore that it always was.
      expect(skirt, `bore ${bore}`).toBeCloseTo(Math.max(least, 0.06 * bore), 2);
      expect(runTest(design, "make").findings.filter((item) => item.level === "fail").map((item) => `bore ${bore}: ${item.id}`)).toEqual([]);
      expect(runTest(design, "pressure").verdict, `bore ${bore}`).toBe("pass");
    }
  }, 60_000);
  it.each([["winch", "twist", 0.12, "pass"], ["winch", "twist", 4.9, "fail"], ["table", "twist", 0.19, "pass"], ["latch", undefined, 0.51, "pass"]] as const)("what comes out of the motor of the %s is tested with what its job asks", { timeout: 40_000 }, (id, way, much, verdict) => {
    const item = EXAMPLES.find((one) => one.id === id)!;
    const motion = make({ ...emptyDesign("x", "motor"), job: item.job }, item.how, item.volts);
    // The winch again without its gears: the thin shaft gets all of it.
    const design = buildFrom(verdict === "fail" ? { ...motion, job: { ...motion.job, gear: 1 } } : motion, say);
    if ("why" in design) throw new Error(design.why);
    const { load } = design.tests;
    expect(load.way).toBe(way);
    expect(way ? load.turn : load.kg).toBeCloseTo(much, 6);
    const shaft = resolveDesign(design).byId.get(load.part)!.steps[0].v;
    const report = strengthOf(design);
    expect(report.verdict).toBe(verdict);
    // Only one kind of load is tested at a time, and it says so where that leaves something out.
    expect(report.notes.some((note) => note.key === "build.strong.note.twistOnly")).toBe(Boolean(way));
    if (!way) return;
    // The textbook twist of a round bar: 16 T / (pi d3), and steel gives way to it at 1 / sqrt(3) of its pull.
    const used = (Math.sqrt(3) * 16 * load.turn! * 1000 * load.margin) / (Math.PI * shaft.width ** 3) / MATERIALS.steel.makings.cut!.along;
    const found = report.findings.find((finding) => finding.id === "strength")!.used! / used;
    expect(found).toBeGreaterThan(0.85);
    expect(found).toBeLessThan(1.15);
  });
  it.each([{}, { bore: 100, stroke: 110, squeeze: 18, fuel: "diesel" as const, wall: 12 }])("a cylinder with its piston in it gets a real answer, and a change that really holds: %o", { timeout: 60_000 }, (own) => {
    const sent = buildFrom({ ...emptyDesign("x", "engine"), engine: { ...ENGINE, ...own } }, say);
    if ("why" in sent) throw new Error(sent.why);
    // As it arrives, its two flat faces are thick enough for the peak it fires at, and no thicker than real ones.
    const arrives = runTest(sent, "pressure");
    expect(arrives.verdict).toBe("pass");
    const [, face] = resolveDesign(sent).parts;
    expect(face.steps[0].v.floor / (face.steps[0].v.outside)).toBeGreaterThan(0.085);
    expect(face.steps[0].v.floor / (face.steps[0].v.outside)).toBeLessThan(0.2);
    // With both faces made thin, it fails, and says so for each of them.
    const design: Design = { ...sent, names: sent.names.map((item) => (item.name === "head" ? { ...item, value: "3" } : item)), parts: sent.parts.map((part, i) => (i ? { ...part, steps: part.steps.map((step) => ({ ...step, sizes: { ...step.sizes, floor: "3" } })) } : part)) };
    const report = runTest(design, "pressure");
    expect(report.findings.map((item) => item.id)).toEqual(expect.arrayContaining(["wall", "floor"]));
    // Both flat faces count: the end of the cylinder and the face of the piston.
    expect(new Set(report.findings.filter((item) => item.id === "floor").map((item) => item.part)).size).toBe(2);
    expect(report.findings.filter((item) => item.id === "floor").every((item) => item.level === "fail")).toBe(true);
    expect(report.verdict).toBe("fail");
    const stronger = suggestFixes(design, "pressure", report).find((fix) => fix.id === "stronger")!;
    expect(runTest(stronger.design, "pressure").verdict).toBe("pass");
    const { contacts, errors } = builtOf(stronger.design);
    expect(errors).toEqual([]);
    expect(contacts.map((contact) => contact.overlap)).toEqual([0]);
    // The room that burns stays as big as it was.
    const room = (of: Design) => { const [cylinder, piston] = resolveDesign(of).parts; return piston.pose.t[2] - cylinder.steps[0].v.floor; };
    expect(room(stronger.design)).toBeCloseTo(room(design), 2);
    // Without the piston, or with one that leaves a gap, it is open.
    expect(runTest({ ...design, parts: [design.parts[0]] }, "pressure").headline.key).toBe("build.vessel.openTop");
    const loose = { ...design, parts: design.parts.map((part, i) => (i ? { ...part, steps: part.steps.map((step) => ({ ...step, sizes: { ...step.sizes, outside: "30" } })) } : part)) };
    expect(runTest(loose, "pressure").headline.key).toBe("build.vessel.openTop");
  });
});
