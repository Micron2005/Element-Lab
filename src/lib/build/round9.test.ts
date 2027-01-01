import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { tr } from "../i18n";
import { newDesign, newPart, newStep } from "./doc";
import { makeSay } from "./format";
import { factsOfDesign, type ShapeFacts } from "./real";
import { resolveDesign } from "./resolve";
import { buildDesign, trackShapes, type Kernel } from "./shape";
import { runTest } from "./tests";
import { bookStock, layerPercent, PLAIN_FLUIDS } from "./mixes";
import { SHORT_STRIP, triedNotes } from "./tried";
import { jetAt, lasts, LEAST_SHOT_S, reachInAir, WIND, type SprayReport } from "./spray";
import { starter } from "./starters";
import type { Design, Part, Step, TestReport } from "./types";

let k: Kernel;
let freeAll: () => void;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; freeAll = trackShapes(k); });

const says = { en: makeSay((key, vars) => tr("en", key as Parameters<typeof tr>[1], vars), "en-US", "mm"), es: makeSay((key, vars) => tr("es", key as Parameters<typeof tr>[1], vars), "es", "mm") };
const step = (kind: Step["kind"], sizes: Record<string, number | string>, options: Record<string, string> = {}, more: Partial<Step> = {}): Step =>
  ({ ...newStep(kind, "mm", Object.fromEntries(Object.entries(sizes).map(([key, v]) => [key, String(v)])), options), ...more });
const one = (steps: Step[], part: Partial<Part>): Design => { const design = newDesign("t"); const p = newPart("P", steps[0], part); p.steps.push(...steps.slice(1)); design.parts = [p]; return design; };
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
/** What the finished shapes of a design say, read as the page's shape worker reads them. */
const factsOf = (design: Design): Record<string, ShapeFacts> => { const resolved = resolveDesign(design); try { return factsOfDesign(k, resolved, buildDesign(k, resolved)); } finally { freeAll(); } };
const madeWith = (design: Design, facts: Record<string, ShapeFacts>): TestReport => runTest(design, "make", null, resolveDesign(design), undefined, undefined, undefined, facts);
const made = (design: Design) => madeWith(design, factsOf(design));
const ids = (report: TestReport) => report.findings.map((item) => `${item.level}:${item.id}`);
const all = (report: TestReport) => { for (const text of [report.headline, ...report.notes, ...report.findings.map((item) => item.text)]) for (const say of [says.en, says.es]) { expect(say(text), text.key).not.toMatch(/\{\w+\}|\bbuild\.|undefined|NaN/); expect(say(text).length, text.key).toBeLessThanOrEqual(220); } };

describe("a thread is judged by its own size, and its flanks and run-out are no thin walls and no place a cutter must reach (B9-1)", () => {
  const plate = (thick = 8, wide = 50) => step("plate", { length: 80, width: wide, thick, corners: 0, edge: 0 });
  const tapped = (sizes: Record<string, number> = {}, options: Record<string, string> = {}, at: Step["at"] = ["0", "0", "-5"]) => step("thread", { length: 30, ...sizes }, options, { op: "cut", at });
  const alu: Partial<Part> = { material: "aluminium", making: "cut" };

  it("a plate with the default thread 8 x 1.25 cut through it can be made, whichever way: tapped, printed, or moulded with a core that screws out", () => {
    const cut = made(one([plate(), tapped()], alu));
    expect(ids(cut)).toEqual(["ok:fine"]);
    expect(cut.notes.map((note) => note.key)).toContain("build.make.note.threadCut");
    const steel = made(one([plate(), tapped()], { material: "steel", making: "cut" }));
    expect(steel.verdict).toBe("pass");
    expect(ids(steel)).not.toContain("fail:thinPlace");
    expect(ids(steel)).not.toContain("fail:unreached");
    const printed = made(one([plate(), tapped()], { material: "pla", making: "printed", up: "z" }));
    expect(ids(printed)).toEqual(["ok:fine"]);
    expect(printed.notes.map((note) => note.key)).toContain("build.make.note.threadPrinted");
    // Moulded: the thread inside holds the core, which has to screw out. That is said of the thread, and not as a shape nobody can name.
    const moulded = made(one([plate(3), tapped()], { material: "abs", making: "moulded" }));
    // Round 10 (B10-7): 3 mm of plate under a thread of 1.25 mm a turn is 2.4 turns, fewer than the three a screw wants. That is warned of now.
    expect(ids(moulded)).toEqual(["warn:fewTurns", "warn:threadMould", "warn:draft"]);
    expect(ids(made(one([plate(3)], { material: "abs", making: "moulded" })))).toEqual(["warn:draft"]);
    expect(plain(says.en(moulded.findings.find((item) => item.id === "threadMould")!.text))).toBe("P: a thread inside a moulded part needs a core that screws out of it, or a metal insert pressed in afterwards.");
    expect(moulded.notes.map((note) => note.key)).toContain("build.make.note.threadMould");
    for (const report of [cut, steel, printed, moulded]) all(report);
    expect(plain(says.en(printed.notes.find((note) => note.key === "build.make.note.threadPrinted")!))).toContain("turns of 1 mm or more (M6 and up)");
  });

  it("the reviewer's other cases: M12 x 1.75, a blind tapped hole, a hex nut, and a square-form thread on its own", () => {
    expect(ids(made(one([plate(), tapped({ across: 12, pitch: 1.75 })], alu)))).toEqual(["ok:fine"]);
    expect(ids(made(one([plate(20), tapped({ length: 12 }, {}, ["0", "0", "8"])], alu)))).toEqual(["ok:fine"]);
    expect(ids(made(one([step("polygon", { sides: 6, across: 13, height: 6.5 }), tapped({ length: 20 })], alu)))).toEqual(["ok:fine"]);
    for (const part of [{ material: "pla", making: "printed", up: "z" }, alu, { material: "steel", making: "cut" }] as Partial<Part>[]) {
      expect(ids(made(one([step("thread", {}, { form: "square" })], part))), part.material).toEqual(["ok:fine"]);
    }
    expect(ids(made(one([step("thread", { across: 12, pitch: 3 }, { form: "square" })], alu)))).toEqual(["ok:fine"]);
  });

  it("a long fine thread, drawn with fewer faces to the turn, is read the same way: 80 turns through a block, and standing alone", () => {
    const block = [step("bar", { length: 30, width: 20, height: 40, edge: 0 }), step("thread", { across: 6, pitch: 0.5, length: 50 }, {}, { op: "cut", at: ["0", "0", "-5"] })];
    expect(ids(made(one(block, alu)))).toEqual(["ok:fine"]);
    expect(ids(made(one([step("thread", { across: 6, pitch: 0.5, length: 40 })], alu)))).toEqual(["ok:fine"]);
  });

  it("bolts pass as before, and a thread too fine to print is still told", () => {
    const bolt = [step("polygon", { sides: 6, across: 13, height: 5 }), step("thread", { length: 20 }, {}, { at: ["0", "0", "5"] })];
    expect(ids(made(one(bolt, alu)))).toEqual(["ok:fine"]);
    expect(ids(made(one(bolt, { material: "pla", making: "printed", up: "z" })))).toEqual(["ok:fine"]);
    const fine = made(one([plate(), tapped({ across: 4, pitch: 0.7 })], { material: "pla", making: "printed", up: "z" }));
    expect(ids(fine)).toEqual(["warn:fineThread"]);
    // An outside thread in a mould is split along its length: no core to screw out, and no undercut is claimed for its flanks.
    const mouldedBolt = made(one([step("thread", { across: 3, pitch: 0.5, length: 10 })], { material: "abs", making: "moulded" }));
    expect(ids(mouldedBolt)).not.toContain("warn:threadMould");
    expect(ids(mouldedBolt)).not.toContain("warn:undercut");
    expect(mouldedBolt.notes.map((note) => note.key)).toContain("build.make.note.threadMould");
    all(mouldedBolt);
  });

  it("what is thin beside a thread is still found: 0.4 mm of bar left on each side of a tapped hole, and a real wall in a nut", () => {
    // By hand: a bar 9 wide with a thread 8 across and 0.2 of play through it leaves (9 - 8.2) / 2 = 0.4 mm on each side.
    const thin = one([step("bar", { length: 40, width: 9, height: 10, edge: 0 }), tapped()], alu);
    const facts = factsOf(thin);
    expect(Object.values(facts)[0].thin!.mm).toBeGreaterThan(0.38);
    expect(Object.values(facts)[0].thin!.mm).toBeLessThan(0.5);
    expect(ids(madeWith(thin, facts))).toEqual(["fail:thinPlace"]);
    // And a closed hollow or a pocket elsewhere in a tapped plate is found as in any other.
    const pocket = made(one([plate(10), tapped({}, {}, ["-25", "0", "-5"]), step("bar", { length: 20, width: 20, height: 6, edge: 0 }, {}, { op: "cut", at: ["20", "0", "4"] })], alu));
    expect(ids(pocket)).toEqual(["warn:insideCorners"]);
  });

  it("a thread cut by another part, a bolt taken out of a plate, is read the same way", () => {
    const design = newDesign("t");
    const bolt = newPart("Bolt", step("thread", { length: 30 }), { material: "steel", making: "cut", at: ["0", "0", "-5"] });
    const body = newPart("Plate", plate(), { material: "aluminium", making: "cut" });
    body.steps.push({ ...newStep("part", "mm", {}, { part: bolt.id }), op: "cut" });
    design.parts = [body, bolt];
    const report = made(design);
    expect(report.findings.filter((item) => item.part === body.id).map((item) => `${item.level}:${item.id}`)).toEqual(["ok:fine"]);
  });

  /**
   * Kept sweep: the metric coarse sizes from M2 to M48, fine ones and four square ones, as a hole right through, as a blind hole and as a
   * thread standing on a head, printed, cut and moulded, in three materials each. None fails, and none is called thin or out of reach.
   */
  it("sweep: no size of thread, cut or added, fails for 'thin' or 'reach' in any making", () => {
    const sizes: [number, number, string][] = [[3, 0.5, "sharp"], [4, 0.7, "sharp"], [5, 0.8, "sharp"], [6, 1, "sharp"], [8, 1.25, "sharp"], [10, 1.5, "sharp"], [12, 1.75, "sharp"], [16, 2, "sharp"], [20, 2.5, "sharp"], [24, 3, "sharp"],
      [8, 1, "sharp"], [12, 1.25, "sharp"], [8, 1.5, "square"], [10, 2, "square"], [12, 3, "square"], [16, 4, "square"],
      [2, 0.4, "sharp"], [6, 0.5, "sharp"], [30, 3.5, "sharp"], [48, 5, "sharp"]];
    const makings: [Part["making"], string[]][] = [["printed", ["pla", "petg", "abs"]], ["cut", ["aluminium", "steel", "brass"]], ["moulded", ["abs", "nylon", "aluminium"]]];
    const bad: string[] = [];
    let seen = 0;
    for (const [across, pitch, form] of sizes) {
      for (const [making, materials] of makings) {
        // A wall thick enough for every material here, so that only the thread is in question.
        const thick = making === "moulded" ? 5 : Math.max(8, across);
        // Round 10: at least 2.9 mm is left beside the thread. The block for M2 used to be 6 mm wide, which leaves 1.9 mm beside the hole: less
        // than the 2 mm cast aluminium wants, a real thin wall that a plain hole of the same size is failed for too, and that is now found (B10-3).
        const block = () => step("plate", { length: across * 4, width: Math.max(across * 3, across + 6), thick, corners: 0, edge: 0 });
        const shapes: Record<string, Step[]> = {
          through: [block(), step("thread", { across, pitch, length: thick + 10 }, { form }, { op: "cut", at: ["0", "0", "-5"] })],
          // The floor under a blind hole is half the block: 2.5 mm in a mould, which every material here allows.
          blind: [block(), step("thread", { across, pitch, length: thick }, { form }, { op: "cut", at: ["0", "0", String(thick / 2)] })],
          added: [step("polygon", { sides: 6, across: across * 1.6, height: 3 }), step("thread", { across, pitch, length: Math.max(6, across) }, { form }, { at: ["0", "0", "3"] })],
        };
        for (const [name, steps] of Object.entries(shapes)) {
          // The shape is read once for each way of making, and judged for each material.
          const first = one(steps, { material: materials[0] as Part["material"], making, up: "z" });
          const facts = Object.values(factsOf(first))[0];
          for (const material of materials) {
            const design = one(steps, { material: material as Part["material"], making, up: "z" });
            const report = madeWith(design, { [design.parts[0].id]: facts });
            seen += 1;
            // The one real finding in the sweep: a cast aluminium pin wants 2 mm, and the core of an M2 screw is 2 - 2 x 0.6134 x 0.4 = 1.51 mm
            // (1.6 mm as it is drawn, with flat faces). That is the pin across, a wall like any other, and it is still found.
            if (name === "added" && making === "moulded" && material === "aluminium" && across === 2) {
              expect(report.findings.map((item) => `${item.level}:${item.id}`)).toEqual(["fail:thinPlace"]);
              expect(plain(says.en(report.findings[0].text))).toContain("only 1.6 mm thick");
              continue;
            }
            const wrong = report.findings.filter((item) => item.level === "fail" || ["thinPlace", "unreached", "undercut", "thin", "hangs", "insideCorners"].includes(item.id));
            if (wrong.length || report.verdict === "fail") bad.push(`${across} x ${pitch} ${form} ${name} ${making} ${material}: ${wrong.map((item) => `${item.level}:${item.id} ${plain(says.en(item.text))}`).join(" | ")}`);
          }
        }
      }
    }
    expect(bad).toEqual([]);
    expect(seen).toBe(20 * 3 * 3 * 3);
  }, 240_000);
});

describe("the best shot is one that lasts, and its drops are no larger than the air lets them stay (B9-5)", () => {
  const water = PLAIN_FLUIDS[0];
  const bottle = (mode: "now" | "best", whole = false): Design => { const design = starter("bottle", (key) => key); Object.assign(design.tests.pressure, { bar: 1, staysOn: false }); Object.assign(design.tests.spray, { mode, whole }); return design; };
  const spray = (design: Design) => runTest(design, "spray") as SprayReport;

  it("the starter bottle: no more a 14.89 mm opening that empties it in 0.02 s, and the answer says how long the shot lasts", () => {
    // Before: 14.89 mm at 1.67 bar, 2,901 mL a second, "Empty in 0.02 seconds", reach 9.05 m.
    const report = spray(bottle("best"));
    expect(report.verdict).toBe("pass");
    const volume = 2901 * 0.02;
    const seconds = (report.headline.vars as { seconds: number }).seconds;
    expect(seconds).toBeGreaterThanOrEqual(LEAST_SHOT_S);
    expect(seconds).toBeLessThan(2);
    expect(seconds * report.jet!.mlPerS / volume).toBeGreaterThan(0.9);
    expect(seconds * report.jet!.mlPerS / volume).toBeLessThan(1.1);
    // At 16.4 m/s one second of water through a round opening is 58 mL: 2.1 mm across at most.
    expect(report.hole!).toBeLessThan(2.2);
    expect(report.hole!).toBeGreaterThan(1.5);
    expect(plain(says.en(report.headline))).toMatch(/^The furthest safe shot that lasts reaches up to [\d.]+ m, through an opening of [\d.]+ mm at 1\.67 bar\. It lasts about 1\.\d+ s\.$/);
    expect(says.es(report.headline).length).toBeLessThanOrEqual(220);
    expect(report.notes.map((note) => note.key)).toContain("build.spray.note.lasts");
    expect(report.suggest!.bar).toBeLessThanOrEqual(report.safeBar! + 0.01);
    all(report);
  });

  it("asked about a wide opening of its own, the page says that it is all out at once", () => {
    const design = bottle("now");
    design.parts.forEach((part) => part.steps.forEach((item) => { if (item.kind === "nozzle") item.sizes = { ...item.sizes, hole: "6" }; }));
    const report = spray(design);
    const brief = report.notes.find((note) => note.key === "build.spray.note.brief")!;
    expect((brief.vars as { seconds: number }).seconds).toBeLessThan(0.3);
    expect(plain(says.en(brief))).toMatch(/^It is all out in about 0\.\d+ s: a short burst, not a steady jet/);
    // The starter's own 2 mm opening at 1 bar lasts a second and a half: nothing of the kind is said.
    expect(spray(bottle("now")).notes.map((note) => note.key)).not.toContain("build.spray.note.brief");
    all(report);
  });

  it("a shot lasts when the container holds a second of it and more than one unbroken length", () => {
    const vessel = { volumeMl: 58 };
    const wide = jetAt(water, 16.7, 14.89, 4);
    // 58 mL through 14.89 mm is a slug 0.33 m long, gone in 0.02 s: no jet at all.
    expect(lasts(vessel, water, wide, 14.89)).toBe(false);
    expect(lasts(vessel, water, jetAt(water, 16.4, 2, 4), 2)).toBe(true);
    // A thimble of 0.5 mL feeds a 1 mm jet at 5 m/s for an eighth of a second.
    expect(lasts({ volumeMl: 0.5 }, water, jetAt(water, 5, 1, 4), 1)).toBe(false);
  });

  it("drops from a wide opening are capped at the largest the air lets stay whole: 2.6 mm of water at 16.7 m/s, not 28 mm", () => {
    const jet = jetAt(water, 16.7, 14.89, 4);
    // By hand: the largest drop has a Weber number of 12 in the air: 12 x 0.072 N/m / (1.2 kg/m3 x 16.7^2) = 2.6 mm.
    const drop = (12 * water.surfaceTensionNm) / (1.2 * 16.7 ** 2);
    expect(drop * 1000).toBeCloseTo(2.6, 1);
    const whole = Math.min(jet.fallsM, jet.wholeM ?? 8.51 * 0.01489 * ((water.densityKgM3 * 16.7 ** 2 * 0.01489) / water.surfaceTensionNm) ** 0.32);
    const re = (1.2 * 16.7 * drop) / 1.81e-5;
    const drag = re < 1000 ? (24 / re) * (1 + 0.15 * re ** 0.687) : 0.44;
    const slows = (0.75 * drag * 1.2) / (water.densityKgM3 * drop);
    const byHand = whole + Math.log(1 + slows * 16.7 * ((jet.fallsM - whole) / 16.7)) / slows;
    expect(reachInAir(water, jet, 14.89)).toBeCloseTo(byHand, 6);
    // With drops of 28 mm it came to 9.05 m of the 9.23 m it would fly with no air at all.
    expect(reachInAir(water, jet, 14.89)).toBeLessThan(8.3);
    // A thin jet's drops are below the cap and fly as before: 1.9 times the opening.
    const thin = jetAt(water, 5, 1, 4);
    const small = 1.9e-3;
    const reS = (1.2 * 5 * small) / 1.81e-5;
    const slowsS = (0.75 * (24 / reS) * (1 + 0.15 * reS ** 0.687) * 1.2) / (water.densityKgM3 * small);
    const wholeS = Math.min(thin.fallsM, thin.wholeM!);
    expect(reachInAir(water, thin, 1)).toBeCloseTo(wholeS + Math.log(1 + slowsS * 5 * ((thin.fallsM - wholeS) / 5)) / slowsS, 6);
  });
});

describe("an ordinary jet is not called spray (B9-8)", () => {
  const water = PLAIN_FLUIDS[0];
  /** The Weber number of the air on a 2 mm jet of water. */
  const weber = (speed: number) => (1.2 * speed * speed * 0.002) / water.surfaceTensionNm;

  it("Lin and Reitz: a jet up to a Weber number of about 13, drops smaller than the jet from there, spray from about 40", () => {
    expect(WIND).toEqual({ fine: 13, spray: 40.3 });
    // 10 m/s: 3.3. The wind helps it break, and it breaks as a jet: Grant and Middleman's length, not "torn".
    expect(weber(10)).toBeCloseTo(3.3, 1);
    const jet = jetAt(water, 10, 2, 4);
    expect(jet.weberGas).toBeCloseTo(weber(10), 6);
    expect(jet.wholeM).toBeCloseTo(8.51 * 0.002 * ((water.densityKgM3 * 100 * 0.002) / water.surfaceTensionNm) ** 0.32, 6);
    // 25 m/s: 20.8. Still a jet, with a length.
    expect(weber(25)).toBeGreaterThan(WIND.fine);
    expect(jetAt(water, 25, 2, 4).wholeM).toBeGreaterThan(0);
    // 40 m/s: 53. Spray.
    expect(weber(40)).toBeGreaterThan(WIND.spray);
    expect(jetAt(water, 40, 2, 4).wholeM).toBeNull();
    // A slow smooth jet in still air keeps Weber's length.
    const slow = jetAt(water, 0.8, 2, 4);
    expect(slow.reynolds).toBeLessThan(2000);
    expect(slow.wholeM).toBeCloseTo(12 * 0.002 * Math.sqrt((water.densityKgM3 * 0.64 * 0.002) / water.surfaceTensionNm) * (1 + 3 * (water.viscosityPas! / Math.sqrt(water.densityKgM3 * water.surfaceTensionNm * 0.002))), 6);
  });

  it("the starter bottle at 1 bar, asked to arrive in one piece: a jet 0.25 m long, not \"the air tears it into spray\"", () => {
    const design = starter("bottle", (key) => key);
    Object.assign(design.tests.pressure, { bar: 1, staysOn: false });
    Object.assign(design.tests.spray, { mode: "now", whole: true });
    const report = runTest(design, "spray") as SprayReport;
    // 12.7 m/s through 2 mm: the air's Weber number is 5.4. Before, anything above about 1.2 was "torn".
    expect(report.jet!.weberGas!).toBeGreaterThan(5);
    expect(report.jet!.weberGas!).toBeLessThan(6);
    expect(report.headline.key).toBe("build.spray.now");
    expect(report.verdict).toBe("pass");
    expect(report.jet!.wholeM!).toBeCloseTo(0.25, 1);
    expect(report.notes.map((note) => note.key)).not.toContain("build.spray.note.fine");
    all(report);
  });

  it("says so when the air strips drops smaller than the jet off it", () => {
    const design = starter("bottle", (key) => key);
    Object.assign(design.tests.pressure, { bar: 1.6, staysOn: false });
    Object.assign(design.tests.spray, { mode: "now", whole: false });
    design.parts.forEach((part) => part.steps.forEach((one) => { if (one.kind === "nozzle") one.sizes = { ...one.sizes, hole: "3.5" }; }));
    const report = runTest(design, "spray") as SprayReport;
    expect(report.notes.map((note) => note.key)).toContain("build.spray.note.fine");
    expect(report.jet!.weberGas!).toBeGreaterThan(WIND.fine);
    expect(report.jet!.weberGas!).toBeLessThan(WIND.spray);
    all(report);
  });
});

describe("a round hole lying down prints without supports up to about 10 mm across (B9-6)", () => {
  const holed = (across: number, more: Step[] = []) => one([step("plate", { length: 60, width: 40, thick: across + 6, corners: 0, edge: 0 }),
    step("hole", { across, depth: 200 }, { along: "y" }, { op: "cut", at: ["0", "0", String((across + 6) / 2)] }), ...more], { material: "pla", making: "printed", up: "z" });

  it.each([4, 6, 8, 10])("%d mm across: no supports asked for", (across) => {
    // Before, from about 4.3 mm on: "about 2% of its surface looks down over empty space. Print it with supports, or turn it."
    const report = made(holed(across));
    expect(ids(report)).not.toContain("warn:hangs");
    expect(ids(report)).toEqual(["ok:fine"]);
  });

  it.each([12, 16])("%d mm across: the top sags, and supports are asked for", (across) => {
    expect(ids(made(holed(across)))).toContain("warn:hangs");
  });

  it("through a thin wall as through a thick one: 8 and 10 mm holes across a wall of 10 and 12 mm", () => {
    const wall = (across: number, thick: number) => one([step("bar", { length: 40, width: thick, height: across + 12, edge: 0 }),
      step("hole", { across, depth: 200 }, { along: "y" }, { op: "cut", at: ["0", "0", String((across + 12) / 2)] })], { material: "pla", making: "printed", up: "z" });
    // Before: "about 1% of its surface looks down over empty space. Print it with supports, or turn it."
    expect(ids(made(wall(8, 10)))).toEqual(["ok:fine"]);
    expect(ids(made(wall(10, 12)))).toEqual(["ok:fine"]);
    expect(ids(made(wall(16, 12)))).toContain("warn:hangs");
  });

  it("what is held up on one side only is still narrow at 3 mm: a ledge 6 mm out is not excused, and neither is a thin arm in the air", () => {
    const arm = one([step("bar", { length: 20, width: 20, height: 20, edge: 0 }), step("bar", { length: 30, width: 5, height: 3, edge: 0 }, {}, { at: ["25", "0", "17"] })], { material: "pla", making: "printed", up: "z" });
    expect(ids(made(arm))).toContain("warn:hangs");
    const ledge = one([step("bar", { length: 20, width: 20, height: 20, edge: 0 }), step("bar", { length: 6, width: 20, height: 4, edge: 0 }, {}, { at: ["13", "0", "16"] })], { material: "pla", making: "printed", up: "z" });
    expect(ids(made(ledge))).toContain("warn:hangs");
  });
});

describe("a part cut in two is not blamed on the step that was cut (B9-7)", () => {
  const P: Partial<Part> = { material: "pla", making: "printed", up: "z" };
  const plate = step("plate", { length: 80, width: 50, thick: 6, corners: 0, edge: 0 });
  const slot = step("bar", { length: 4, width: 100, height: 30, edge: 0 }, {}, { op: "cut", at: ["20", "0", "-5"] });
  const pieces = (report: TestReport) => report.findings.find((item) => item.id === "pieces")!;

  it("a plate with a post, cut right across: \"a cut goes right through it\", not \"Step 1 (plate) stands apart\"", () => {
    // The main piece is the rest of the plate with the post on it: an L, whose middle lies in neither step's room.
    const report = made(one([plate, step("bar", { length: 10, width: 10, height: 30, edge: 0 }, {}, { at: ["-30", "0", "6"] }), slot], P));
    expect(report.verdict).toBe("fail");
    expect(pieces(report).text.key).toBe("build.make.pieces.cut");
    expect(plain(says.en(pieces(report).text))).toMatch(/a cut goes right through it\. The loose piece is about 18 mm × 50 mm × 6 mm\./);
    all(report);
  });

  it("the same with the post on the piece that comes loose, and with no post at all", () => {
    expect(pieces(made(one([plate, step("bar", { length: 10, width: 10, height: 30, edge: 0 }, {}, { at: ["30", "0", "6"] }), slot], P))).text.key).toBe("build.make.pieces.cut");
    expect(pieces(made(one([plate, slot], P))).text.key).toBe("build.make.pieces.cut");
  });

  it("a step that really stands apart is still named, also when the part has a cut elsewhere and its main piece is an L", () => {
    const apart = made(one([step("bar", { length: 30, width: 10, height: 10, edge: 0 }), step("bar", { length: 30, width: 10, height: 10, edge: 0 }, {}, { at: ["50", "0", "0"] })], P));
    expect(pieces(apart).text.key).toBe("build.make.pieces.step");
    expect((pieces(apart).text.vars as { step: number }).step).toBe(2);
    const hole = step("hole", { across: 4, depth: 200 }, { along: "z" }, { op: "cut", at: ["-30", "0", "0"] });
    const post = step("bar", { length: 10, width: 10, height: 30, edge: 0 }, {}, { at: ["30", "0", "6"] });
    const far = step("bar", { length: 10, width: 10, height: 10, edge: 0 }, {}, { at: ["0", "0", "20"] });
    const report = made(one([plate, post, hole, far], P));
    expect(pieces(report).text.key).toBe("build.make.pieces.step");
    expect((pieces(report).text.vars as { step: number }).step).toBe(4);
  });
});

describe("the layer note gives the material's own figure (B9-9)", () => {
  const beam = (material: string) => {
    const design = one([step("bar", { length: 100, width: 20, height: 10, edge: 0 })], { material, making: "printed", up: "x" });
    design.tests.load = { ...design.tests.load, part: design.parts[0].id, kg: 40, held: "one", where: "tip", margin: 2 };
    return runTest(design, "load");
  };
  const note = (report: TestReport) => report.notes.find((item) => item.key === "build.pressure.note.layers")!;

  it("ABS: about 76 %, not \"about a third\"", () => {
    // Its maker's figures: 32.5 MPa along the layers, 24.6 MPa between them.
    expect(layerPercent(bookStock(newDesign("t"), { material: "abs", making: "printed" })!)).toBe(76);
    const report = beam("abs");
    expect(report.verdict).toBe("fail");
    expect(note(report).vars).toEqual({ percent: 76 });
    expect(plain(says.en(note(report)))).toMatch(/^Printed layers of this material hold each other with about 76% of the strength they have along them\./);
    expect(plain(says.es(note(report)))).toMatch(/con cerca del 76 % de la fuerza/);
    expect(says.en(note(report))).not.toMatch(/third/);
    all(report);
  });

  it("PLA and PETG: 29 % and 31 %; nylon, which nobody publishes: the third the app says it uses", () => {
    expect(note(beam("pla")).vars).toEqual({ percent: 29 });
    expect(note(beam("petg")).vars).toEqual({ percent: 31 });
    const nylon = beam("nylon");
    expect(note(nylon).vars).toEqual({ percent: 33 });
    expect(nylon.notes.map((item) => item.key)).toContain("build.note.layerGuess");
  });
});

describe("the test-strip warning says the number it uses (B9-11)", () => {
  const book = bookStock(newDesign("t"), { material: "pla", making: "printed" })!;
  const strip = { span: 60, wide: 15, thick: 4, broke: 10 };
  const short = (tried: typeof strip) => triedNotes(book, tried).find((item) => item.text.key === "build.tried.short");

  it("warns below 12 thicknesses and names 12, with the span that makes for this strip", () => {
    expect(SHORT_STRIP).toBe(12);
    expect(short({ ...strip, span: 48 })).toBeUndefined();
    expect(short({ ...strip, span: 47 })!.text.vars).toEqual({ times: 12, span: { mm: 48 } });
    expect(plain(says.en(short({ ...strip, span: 47 })!.text))).toBe("The supports are close together for such a thick strip, so it does not simply bend. Set them at least 12 times its thickness apart: 48 mm for this strip.");
    expect(plain(says.es(short({ ...strip, span: 47 })!.text))).toMatch(/al menos 12 veces su grosor: 48 mm para esta tira\.$/);
    expect(says.en(short({ ...strip, span: 47 })!.text)).not.toMatch(/16/);
  });
});
