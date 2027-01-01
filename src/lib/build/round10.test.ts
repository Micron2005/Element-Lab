import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { tr } from "../i18n";
import { newDesign, newPart, newStep } from "./doc";
import { suggestFixes } from "./fix";
import { makeSay } from "./format";
import { buildEs } from "../i18n/messages/build";
import { strongEs } from "../i18n/messages/strong";
import { changeUnit } from "./clean";
import { CLEARANCE, pinFits } from "./fit";
import { coilOf, isCoil, type LoadReport } from "./load";
import type { Contact } from "./protocol";
import { factsOfDesign, type ShapeFacts } from "./real";
import { isSound, resolveDesign } from "./resolve";
import { buildDesign, placed, trackShapes, type Kernel } from "./shape";
import { starter } from "./starters";
import { runTest } from "./tests";
import type { Design, Part, Step, TestReport, TestSettings } from "./types";

let k: Kernel;
let freeAll: () => void;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; freeAll = trackShapes(k); });

const says = { en: makeSay((key, vars) => tr("en", key as Parameters<typeof tr>[1], vars), "en-US", "mm"), es: makeSay((key, vars) => tr("es", key as Parameters<typeof tr>[1], vars), "es", "mm") };
const step = (kind: Step["kind"], sizes: Record<string, number | string>, options: Record<string, string> = {}, more: Partial<Step> = {}): Step =>
  ({ ...newStep(kind, "mm", Object.fromEntries(Object.entries(sizes).map(([key, v]) => [key, String(v)])), options), ...more });
const one = (steps: Step[], part: Partial<Part>, load: Partial<TestSettings["load"]> = {}): Design => {
  const design = newDesign("t");
  const p = newPart("P", steps[0], part);
  p.steps.push(...steps.slice(1));
  design.parts = [p];
  design.tests = { ...design.tests, load: { ...design.tests.load, part: p.id, ...load } };
  return design;
};
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
/** Every text of a report, in both languages: nothing left unfilled, and no Spanish headline past 220 characters. */
const all = (report: TestReport) => {
  for (const text of [report.headline, ...report.notes, ...report.findings.map((item) => item.text), ...report.numbers.flatMap((n) => [n.label, n.value])]) {
    for (const say of [says.en, says.es]) expect(say(text), text.key).not.toMatch(/\{\w+\}|\bbuild\.|undefined|NaN|Infinity/);
  }
  expect(says.es(report.headline).length, says.es(report.headline)).toBeLessThanOrEqual(220);
};
const G = 9.81;
/** What the finished shapes of a design say, read as the page's shape worker reads them, and the making test with them. */
const factsOf = (design: Design): Record<string, ShapeFacts> => { const resolved = resolveDesign(design); try { return factsOfDesign(k, resolved, buildDesign(k, resolved)); } finally { freeAll(); } };
const made = (design: Design) => { const facts = factsOf(design); return { facts: Object.values(facts)[0], report: runTest(design, "make", null, resolveDesign(design), undefined, undefined, undefined, facts) }; };
const ids = (report: TestReport) => report.findings.map((item) => `${item.level}:${item.id}`);

describe("a coil spring is worked out as a spring, by the textbook, and not by bricks that tie its coils together (B10-2)", () => {
  const STEEL: Partial<Part> = { material: "steel", making: "cut" };
  const spring = (outside: number, wire: number, turns: number, length: number) => step("spring", { outside, wire, turns, length });
  const pushed = (kg: number, more: Partial<TestSettings["load"]> = {}): Partial<TestSettings["load"]> => ({ kg, held: "bottom", where: "top", way: "bottom", ...more });
  const load = (design: Design) => runTest(design, "load") as LoadReport;
  const used = (report: TestReport, id: string) => report.findings.find((item) => item.id === id);
  /** Shigley's Mechanical Engineering Design, ch. 10, written out again here: k = G d^4 / (8 D^3 n), Kw = (4C - 1) / (4C - 4) + 0.615 / C, tau = Kw 8 F D / (pi d^3). */
  const book = (outside: number, wire: number, turns: number, shear: number) => {
    const D = outside - wire;
    const C = D / wire;
    const wahl = (4 * C - 1) / (4 * C - 4) + 0.615 / C;
    return { rate: (shear * wire ** 4) / (8 * D ** 3 * turns), wahl, perN: (wahl * 8 * D) / (Math.PI * wire ** 3) };
  };
  // Steel: E 200 GPa, G = E / 2.6 = 76,923 MPa, gives way at 250 MPa in pull and so at 0.577 x 250 = 144 MPa in shear.
  const SHEAR = 200_000 / 2.6;

  it("six steel springs: the rate and the stress in the wire are the textbook's, to 1 %", () => {
    // outside, wire, turns, length, then the rate in N/mm and the shear for 1 N in MPa, worked out by hand.
    const six: [number, number, number, number, number, number][] = [
      [16, 2, 5, 30, 11.21, 5.405],
      [16, 2, 10, 60, 5.607, 5.405],
      [30, 5, 4, 50, 96.15, 0.6674],
      [11, 1, 12, 40, 0.8013, 29.15],
      [40, 4, 8, 100, 6.595, 1.6646],
      [24, 3, 6, 45, 14.02, 2.4022],
    ];
    for (const [outside, wire, turns, length, rate, perN] of six) {
      const hand = book(outside, wire, turns, SHEAR);
      expect(hand.rate / rate, `hand rate ${outside}/${wire}/${turns}`).toBeGreaterThan(0.995);
      expect(hand.rate / rate).toBeLessThan(1.005);
      expect(hand.perN / perN, `hand stress ${outside}/${wire}/${turns}`).toBeGreaterThan(0.995);
      expect(hand.perN / perN).toBeLessThan(1.005);
      const sum = coilOf({ outside, wire, turns, length }, 200_000, SHEAR);
      expect(sum.rate).toBeCloseTo(hand.rate, 6);
      expect(sum.stressPerN).toBeCloseTo(hand.perN, 6);
      // And on the page: how far it gives under 0.5 kg, the stress it says, and the safe weight with margin 2.
      const report = load(one([spring(outside, wire, turns, length)], STEEL, pushed(0.5, { way: "out" })));
      all(report);
      const gives = used(report, "droop")!.text.vars!.droop as { mm: number };
      expect(gives.mm / ((0.5 * G) / rate), `gives ${outside}/${wire}/${turns}`).toBeGreaterThan(0.99);
      expect(gives.mm / ((0.5 * G) / rate)).toBeLessThan(1.01);
      const wireCheck = used(report, "wire")!;
      expect((wireCheck.text.vars!.stress as number) / (0.5 * G * perN)).toBeGreaterThan(0.99);
      expect((wireCheck.text.vars!.stress as number) / (0.5 * G * perN)).toBeLessThan(1.01);
      expect(wireCheck.text.vars!.holds as number).toBeCloseTo(0.577 * 250, 1);
      const safe = Math.min((0.577 * 250) / perN / G / 2, (rate * (length / 20)) / G);
      expect(report.safeKg! / safe, `safe ${outside}/${wire}/${turns}`).toBeGreaterThan(0.99);
      expect(report.safeKg! / safe).toBeLessThan(1.01);
    }
  });

  it("the reviewer's spring, 16 outside, wire 2, 5 turns, 30 long, steel, 1 kg: gives 0.875 mm (it said 0.31), 53 MPa in the wire, safe 1.36 kg", () => {
    const report = load(one([spring(16, 2, 5, 30)], STEEL, pushed(1)));
    all(report);
    expect(report.verdict).toBe("pass");
    expect(report.alone).toBe(true);
    expect(plain(says.en(report.headline))).toBe("P holds 1 kg and sags 0.87 mm.");
    expect(plain(says.es(report.headline))).toBe("P aguanta 1 kg y cede 0,87 mm.");
    expect((used(report, "droop")!.text.vars!.droop as { mm: number }).mm).toBeCloseTo(0.875, 2);
    expect(used(report, "wire")!.text.vars!.stress as number).toBeCloseTo(53.0, 0);
    expect(report.safeKg!).toBeCloseTo(1.36, 2);
    expect(report.numbers.map((n) => plain(says.en(n.value)))).toEqual(["1.36 kg", "2.58 kg to 3.81 kg", "11.2 N/mm", "0.87 mm", "0.83 mm to 0.92 mm"]);
    expect(report.notes.map((note) => note.key)).toEqual(["build.coil.note.how", "build.coil.note.seats", "build.strong.note.once"]);
    expect(says.en(report.notes[0])).toMatch(/coil spring from the textbook.*Wahl's factor/);
    expect(says.es(report.notes[0])).toMatch(/muelle helicoidal.*factor de Wahl/);
    // Twice the turns and twice as long: half as stiff. It said 0.49 mm.
    const long = load(one([spring(16, 2, 10, 60)], STEEL, pushed(1)));
    expect((used(long, "droop")!.text.vars!.droop as { mm: number }).mm).toBeCloseTo(1.75, 2);
    // 30 outside, wire 5, 4 turns, 20 kg: 2.04 mm (it said 0.44), and 131 MPa with margin 2 is past the 144 the wire holds.
    const stout = load(one([spring(30, 5, 4, 50)], STEEL, pushed(20)));
    all(stout);
    expect((used(stout, "droop")!.text.vars!.droop as { mm: number }).mm).toBeCloseTo(2.04, 2);
    expect(stout.verdict).toBe("fail");
    expect(stout.headline.key).toBe("build.coil.fail.wire");
    expect(stout.safeKg!).toBeCloseTo(11.0, 1);
  });

  it("squeezed, a long thin spring bows out sideways, and coils that touch are said: Shigley eq. 10-10", () => {
    // 10 outside, wire 1, 20 turns, 120 long: 0.5 L / D = 6.67, gives 120 x 0.8125 x (1 - sqrt(1 - 6.866 / 44.4)) = 7.85 mm before it bows, at 0.6595 N/mm: 5.18 N.
    const sum = coilOf({ outside: 10, wire: 1, turns: 20, length: 120 }, 200_000, SHEAR);
    expect(sum.bowsAt).toBeGreaterThan(5.18 * 0.99);
    expect(sum.bowsAt).toBeLessThan(5.18 * 1.01);
    // Shorter than 5.26 times its middle width between flat seats, a steel spring never bows.
    expect(coilOf({ outside: 16, wire: 2, turns: 5, length: 73 }, 200_000, SHEAR).bowsAt).toBe(Infinity);
    expect(coilOf({ outside: 16, wire: 2, turns: 5, length: 75 }, 200_000, SHEAR).bowsAt).toBeLessThan(Infinity);
    const report = load(one([spring(10, 1, 20, 120)], STEEL, pushed(0.3)));
    all(report);
    expect(report.verdict).toBe("fail");
    expect(report.headline.key).toBe("build.coil.fail.bows");
    expect(plain(says.en(report.headline))).toMatch(/bows out sideways from 0\.53 kg unless it runs on a rod or in a tube/);
    expect(report.safeKg!).toBeCloseTo(0.264, 2);
    // Pulled, the same spring cannot bow: only its wire and how far it gives count.
    const pulled = load(one([spring(10, 1, 20, 120)], STEEL, pushed(0.3, { way: "out" })));
    expect(pulled.findings.map((item) => item.id)).not.toContain("sideways");
    expect(pulled.findings.map((item) => item.id)).not.toContain("solid");
    // 16 outside, wire 2, 12 turns, 40 long: the coils touch after 40 - 2 x 13 = 14 mm.
    const tight = load(one([spring(16, 2, 12, 40)], STEEL, pushed(1, { droop: 2 })));
    expect((used(tight, "solid")!.text.vars!.travel as { mm: number }).mm).toBeCloseTo(14, 6);
  });

  it("any other way of loading a coil, or more than a coil in the part, is not judged at all, and says how it can be", () => {
    for (const design of [
      one([spring(16, 2, 5, 30)], STEEL, { kg: 1 }),
      one([spring(16, 2, 5, 30)], STEEL, pushed(1, { way: "left" })),
      one([spring(16, 2, 5, 30)], STEEL, pushed(1, { way: "twist", turn: 1 })),
      one([spring(16, 2, 5, 30)], STEEL, pushed(1, { held: "left", where: "right" })),
      one([spring(16, 2, 5, 30), step("plate", { length: 20, width: 20, thick: 2 }, {}, { at: ["0", "0", "30"] })], STEEL, pushed(1)),
    ]) {
      const report = load(design);
      all(report);
      expect(report.verdict).toBe("unknown");
      expect(report.headline.key).toBe("build.coil.only");
      expect(report.alone).toBe(true);
      expect(isCoil(resolveDesign(design).parts[0])).toBe(true);
    }
    expect(isCoil(resolveDesign(one([step("bar", { length: 100, width: 10, height: 10 })], STEEL)).parts[0])).toBe(false);
    expect(says.en(load(one([spring(16, 2, 5, 30)], STEEL, { kg: 1 })).headline)).toMatch(/hold one end and push the other, straight\. Any other way, or with more in the part, it cannot/);
  });

  it("a spring that fails is offered thicker wire, and the changed spring passes the same test", () => {
    for (const design of [one([spring(30, 5, 4, 50)], STEEL, pushed(20)), one([spring(10, 1, 20, 120)], STEEL, pushed(0.3)), one([spring(16, 2, 5, 30)], STEEL, pushed(3, { way: "out" }))]) {
      const report = load(design);
      expect(report.verdict).toBe("fail");
      const fixes = suggestFixes(design, "load", report);
      expect(fixes.map((fix) => fix.id)).toContain("stronger");
      for (const fix of fixes) expect(load(fix.design).verdict, fix.id).toBe("pass");
      const wire = (d: Design) => resolveDesign(d).parts[0].steps[0].v.wire;
      expect(wire(fixes[0].design)).toBeGreaterThan(wire(design));
    }
  });
});

describe("a thread, or any other finely drawn thing on a part, does not switch off the reading of the rest of it (B10-3)", () => {
  const PLA: Partial<Part> = { material: "pla", making: "printed", up: "z" };
  const ALU: Partial<Part> = { material: "aluminium", making: "cut" };
  const plate = (length = 80, width = 40, thick = 10) => step("plate", { length, width, thick, corners: 0, edge: 0 });
  const thread = (across: number, pitch: number, at: [number, number, number], length = 10, form = "sharp", op: "cut" | "add" = "cut") =>
    step("thread", { across, pitch, length, play: 0.2 }, { form }, { op, at: at.map(String) as Step["at"] });
  const hole = (across: number, at: [number, number, number], depth = 200) => step("hole", { across, depth }, { along: "z" }, { at: at.map(String) as Step["at"] });
  /** A pocket that leaves a floor 0.3 mm thick. */
  const pocket = step("bar", { length: 20, width: 20, height: 9.7, edge: 0 }, {}, { op: "cut", at: ["20", "0", "0.3"] });
  const thin = (report: TestReport) => (report.findings.find((item) => item.id === "thinPlace")?.text.vars?.size as { mm: number } | undefined)?.mm;

  it("a floor 0.3 mm thick fails alone, and fails the same with a thread, a printed bolt, a knob or a spring on the part", () => {
    const alone = made(one([plate(), pocket], PLA));
    expect(ids(alone.report)).toEqual(["fail:thinPlace"]);
    expect(thin(alone.report)).toBeCloseTo(0.3, 2);
    const more: Record<string, Step> = {
      "an M8 thread cut 40 mm away": thread(8, 1.25, [-20, 0, 0]),
      "a printed bolt M10 standing on it": thread(10, 1.5, [-20, 0, 10], 15, "sharp", "add"),
      "half a ball for a knob": step("ball", { across: 16 }, { part: "half" }, { at: ["-20", "0", "10"] }),
      "a spring on top": step("spring", { outside: 16, wire: 2, length: 20, turns: 5 }, {}, { at: ["-20", "0", "9"] }),
    };
    for (const [name, extra] of Object.entries(more)) {
      const { report, facts } = made(one([plate(), pocket, extra], PLA));
      expect(report.verdict, name).toBe("fail");
      expect(report.headline.key, name).toBe("build.make.thinPlace");
      expect(thin(report), name).toBeCloseTo(0.3, 2);
      // Every face outside the thread was looked from: nothing is said to be sampled.
      if (name !== "a spring on top") expect(facts.sampled, name).toBeUndefined();
    }
    // Cut from aluminium with a fine thread M4 x 0.7, 22,000 small faces: the same.
    const cut = made(one([plate(), pocket, thread(4, 0.7, [-20, 0, 0])], ALU));
    expect(ids(cut.report)).toContain("fail:thinPlace");
    expect(thin(cut.report)).toBeCloseTo(0.3, 2);
  }, 60_000);

  it("two holes 0.3 mm apart fail with a thread on the part as without, whatever its form and length", () => {
    const holes = [hole(6, [17, 0, 0]), hole(6, [23.3, 0, 0])];
    const alone = made(one([plate(), ...holes], PLA));
    expect(ids(alone.report)).toEqual(["fail:thinPlace"]);
    for (const [form, length] of [["sharp", 10], ["square", 10], ["sharp", 20]] as const) {
      const { report } = made(one([plate(80, 40, length), thread(8, 1.25, [-20, 0, 0], length, form), ...holes], PLA));
      expect(ids(report), `${form} ${length}`).toEqual(["fail:thinPlace"]);
      expect(thin(report)! / thin(alone.report)!, `${form} ${length}`).toBeCloseTo(1, 1);
    }
  }, 60_000);

  it("a room that no cutter reaches, and one that no mould lets go of, are found with a thread 37 mm away as without", () => {
    const room = step("bar", { length: 12, width: 12, height: 4, edge: 0 }, {}, { op: "cut", at: ["20", "0", "3"] });
    const way = step("hole", { across: 3, depth: 5 }, { along: "z" }, { at: ["20", "0", "8"] });
    const far = thread(8, 1.25, [-20, 0, 0]);
    const [alone, threaded] = [made(one([plate(), room, way], ALU)), made(one([plate(), room, way, far], ALU))];
    expect(ids(alone.report)).toEqual(["fail:unreached", "warn:insideCorners"]);
    expect(ids(threaded.report)).toEqual(["fail:unreached", "warn:insideCorners"]);
    // The area nobody reaches is the same to within a tenth: the room's faces are looked from one by one, and stand for themselves.
    expect(threaded.facts.unreached! / alone.facts.unreached!).toBeGreaterThan(0.9);
    expect(threaded.facts.unreached! / alone.facts.unreached!).toBeLessThan(1.1);
    const abs: Partial<Part> = { material: "abs", making: "moulded" };
    const [cast, castThreaded] = [made(one([plate(), room, way], abs)), made(one([plate(), room, way, far], abs))];
    expect(ids(cast.report)).toContain("warn:undercut");
    expect(ids(castThreaded.report)).toContain("warn:undercut");
    for (let axis = 0; axis < 3; axis += 1) expect(castThreaded.facts.undercut![axis] / cast.facts.undercut![axis]).toBeCloseTo(1, 1);
  }, 60_000);

  it("0.3 to 0.4 mm of wall left beside a thread fails for the square form as for the sharp one, and reads what is really left", () => {
    for (const form of ["sharp", "square"]) {
      for (const part of [PLA, ALU]) {
        // A plain hole 6 mm across whose edge is 0.3 mm from the root of an M8 thread cut with 0.2 mm of play: 7.4 - 3 - 4.1.
        const beside = made(one([plate(60, 40, 10), thread(8, 1.25, [-10, 0, 0], 10, form), hole(6, [-2.6, 0, 0])], part));
        expect(ids(beside.report), `${form} ${part.making}`).toContain("fail:thinPlace");
        expect(thin(beside.report)!, `${form} ${part.making}`).toBeGreaterThan(0.27);
        expect(thin(beside.report)!, `${form} ${part.making}`).toBeLessThan(0.36);
        // The same thread in a boss 9 mm across: 4.5 - 4.1 = 0.4 mm at the root.
        const boss = made(one([step("ring", { outside: 9, inside: 6, height: 10, edge: 0 }), thread(8, 1.25, [0, 0, 0], 10, form)], part));
        expect(ids(boss.report), `boss ${form} ${part.making}`).toContain("fail:thinPlace");
        expect(thin(boss.report)!, `boss ${form} ${part.making}`).toBeGreaterThan(0.36);
        expect(thin(boss.report)!, `boss ${form} ${part.making}`).toBeLessThan(0.46);
        // 0.3 mm from the edge of a plate: 10 - 5.6 - 4.1.
        const edge = made(one([plate(40, 20, 10), thread(8, 1.25, [0, 5.6, 0], 10, form)], part));
        expect(thin(edge.report)!, `edge ${form} ${part.making}`).toBeGreaterThan(0.27);
        expect(thin(edge.report)!, `edge ${form} ${part.making}`).toBeLessThan(0.36);
      }
    }
  }, 120_000);

  it("what passes with a plain hole passes with a thread of that size: through the edge of a plate, and in a block with room beside it", () => {
    for (const part of [PLA, ALU]) {
      expect(made(one([plate(40, 20, 10), hole(8.2, [0, 8, 0])], part)).report.verdict).toBe("pass");
      const through = made(one([plate(40, 20, 10), thread(8, 1.25, [0, 8, 0])], part));
      expect(ids(through.report), part.making).toEqual(["ok:fine"]);
      expect(ids(made(one([plate(), thread(8, 1.25, [0, 0, 0])], part)).report), part.making).toEqual(["ok:fine"]);
    }
    // Cast aluminium wants 2 mm. A block 6 mm wide leaves 1.9 mm beside a hole 2.2 mm across, plain or threaded (M2 with its play): both fail.
    const cast: Partial<Part> = { material: "aluminium", making: "moulded" };
    const small = step("plate", { length: 8, width: 6, thick: 5, corners: 0, edge: 0 });
    const plainHole = made(one([small, hole(2.2, [0, 0, 0])], cast));
    const tapped = made(one([small, step("thread", { across: 2, pitch: 0.4, length: 15, play: 0.2 }, {}, { op: "cut", at: ["0", "0", "-5"] })], cast));
    expect(thin(plainHole.report)).toBeCloseTo(1.9, 1);
    expect(thin(tapped.report)).toBeCloseTo(1.9, 1);
  }, 60_000);

  it("a surface so fine that most of it was not looked at is no plain yes, and says how much was", () => {
    // A spring with 20 turns is drawn with 61,504 faces: the largest 10,000 and every fifth or so of the rest are looked from.
    const long = made(one([step("spring", { outside: 10, wire: 1, length: 120, turns: 20 })], { material: "steel", making: "cut" }));
    expect(long.facts.sampled).toBe(true);
    expect(long.facts.seen!).toBeGreaterThan(0.2);
    expect(long.facts.seen!).toBeLessThan(0.5);
    expect(ids(long.report)).toEqual(["warn:wound", "warn:partlyRead"]);
    expect(long.report.headline.key).toBe("build.make.passCare");
    const said = long.report.findings.find((item) => item.id === "partlyRead")!.text;
    expect(plain(says.en(said))).toMatch(/^P has so many small faces that only about \d\d% of its surface was looked at closely, the largest faces first\./);
    expect(plain(says.es(said))).toMatch(/^P tiene tantas caras pequeñas que solo se miró de cerca un \d\d % de su superficie/);
    expect(says.es(said).length).toBeLessThanOrEqual(220);
    all(long.report);
    // An everyday spring, 18,496 faces, is looked at whole.
    const everyday = made(one([step("spring", { outside: 20, wire: 2, length: 40, turns: 6 })], { material: "steel", making: "cut" }));
    expect(everyday.facts.sampled).toBeUndefined();
    expect(ids(everyday.report)).toEqual(["warn:wound"]);
  }, 60_000);
});

describe("a part inside another is judged by the room it has, by the way the two are made, and a press fit is called one (B10-4)", () => {
  /** What touches what, measured as the page's shape worker measures it. */
  const contactsOf = (design: Design): Contact[] => {
    const resolved = resolveDesign(design);
    try {
      const built = buildDesign(k, resolved);
      const shown = resolved.parts.filter((part) => !part.part.hidden && isSound(part));
      const shapes = shown.map((part) => placed(built.get(part.id)!.shape, part.pose));
      const found: Contact[] = [];
      for (let i = 0; i < shown.length; i += 1) for (let j = i + 1; j < shown.length; j += 1) {
        const overlap = Math.max(0, shapes[i].intersect(shapes[j]).volume());
        const gap = overlap > 0 ? 0 : shapes[i].minGap(shapes[j], 50);
        found.push({ a: shown[i].id, b: shown[j].id, overlap, gap: gap >= 50 ? null : gap });
      }
      return found;
    } finally { freeAll(); }
  };
  const fit = (design: Design) => runTest(design, "fit", contactsOf(design), resolveDesign(design));
  /** A block 30 x 30 x 20 with a hole right through, and a round pin standing in it. */
  const two = (pin: number, hole: number, block: Partial<Part> = { material: "pla", making: "printed" }, rod: Partial<Part> = block, at: [number, number] = [0, 0]): Design => {
    const design = newDesign("t");
    const a = newPart("Block", step("bar", { length: 30, width: 30, height: 20, edge: 0 }), block);
    a.steps.push(step("hole", { across: hole, depth: 100 }, { along: "z" }, { at: ["0", "0", "0"] }));
    const b = { ...newPart("Pin", step("cone", { across: pin, top: pin, height: 30 }), rod), at: [String(at[0]), String(at[1]), "0"] as Part["at"] };
    design.parts = [a, b];
    return design;
  };
  const text = (report: TestReport, id: string) => report.findings.find((item) => item.id === id)!.text;

  it("the rule: 0.1 mm a side printed, 0.05 mm moulded, 0.01 mm cut, and the rougher of two ways counts", () => {
    expect(CLEARANCE).toEqual({ printed: 0.1, cut: 0.01, moulded: 0.05 });
    const mixed = pinFits(resolveDesign(two(6, 6, { material: "aluminium", making: "cut" }, { material: "pla", making: "printed" })));
    expect(mixed).toHaveLength(1);
    expect(mixed[0]).toMatchObject({ side: 0, wider: 0, across: 6, centred: true, least: 0.1, making: "printed" });
    // The hole that leaves just that room: 6 + 2 x 0.1.
    expect(mixed[0].lever?.mm).toBeCloseTo(6.2, 6);
  });

  it("a printed pin 6.00 in a printed hole 6.00 is no plain 'The parts fit.': it has nothing to spare, and the fix shown leaves 0.1 mm", () => {
    const design = two(6, 6);
    const report = fit(design);
    expect(ids(report)).toEqual(["warn:tight"]);
    expect(report.verdict).toBe("pass");
    expect(report.headline.key).toBe("build.fit.passCare");
    expect(plain(says.en(text(report, "tight")))).toBe("Pin goes into Block with only 0 mm to spare on each side. Printers are not exact: leave at least 0.1 mm on each side or it may not go in.");
    expect(plain(says.es(text(report, "tight")))).toBe("Pin entra en Block con solo 0 mm de holgura por lado. Las impresoras no son exactas: deja al menos 0,1 mm por lado o puede que no entre.");
    expect(report.notes.map((note) => note.key)).toEqual(["build.fit.note.printed"]);
    all(report);
    // The fix is tried by the fit test itself: the hole becomes 6.2 mm, and nothing is left to watch.
    const fixes = suggestFixes(design, "fit", report);
    expect(fixes).toHaveLength(1);
    expect(resolveDesign(fixes[0].design).parts[0].steps[1].v.across).toBeCloseTo(6.2, 6);
    expect(ids(fit(fixes[0].design))).toEqual(["ok:gap"]);
    expect(fit(fixes[0].design).headline.key).toBe("build.fit.pass");
    // 0.05 mm a side is still too little for a printer, and 0.1 mm is enough.
    expect(ids(fit(two(6, 6.1)))).toEqual(["warn:tight"]);
    expect(plain(says.en(text(fit(two(6, 6.1)), "tight")))).toContain("only 0.05 mm to spare");
    expect(ids(fit(two(6, 6.2)))).toEqual(["ok:gap"]);
  });

  it("cut parts are held to the 0.01 mm of a sliding fit and moulded ones to 0.05 mm, each with its own words and its own note", () => {
    const metal = two(6, 6, { material: "aluminium", making: "cut" }, { material: "steel", making: "cut" });
    const cut = fit(metal);
    expect(ids(cut)).toEqual(["warn:tight"]);
    expect(plain(says.en(text(cut, "tight")))).toBe("Pin goes into Block with only 0 mm to spare on each side. Two cut parts of the same size may not go together: leave at least 0.01 mm on each side, and have them made to a sliding fit.");
    expect(cut.notes.map((note) => note.key)).toEqual(["build.fit.note.cut"]);
    expect(plain(says.en(cut.notes[0]))).toContain("H7/g6 of ISO 286");
    all(cut);
    const fixes = suggestFixes(metal, "fit", cut);
    expect(resolveDesign(fixes[0].design).parts[0].steps[1].v.across).toBeCloseTo(6.02, 6);
    expect(ids(fit(fixes[0].design))).toEqual(["ok:gap"]);
    const moulded = fit(two(6, 6.04, { material: "abs", making: "moulded" }));
    expect(ids(moulded)).toEqual(["warn:tight"]);
    expect(plain(says.en(text(moulded, "tight")))).toContain("only 0.02 mm to spare on each side. Moulded parts shrink a little unevenly: leave at least 0.05 mm");
    expect(moulded.notes.map((note) => note.key)).toEqual(["build.fit.note.moulded"]);
    all(moulded);
    // 0.02 mm a side is enough for two cut parts (a piston in its cylinder has about 0.03), and 0.05 mm is not for a printed pin in a cut hole.
    expect(ids(fit(two(6, 6.04, { material: "aluminium", making: "cut" })))).toEqual(["ok:gap"]);
    expect(ids(fit(two(6, 6.1, { material: "aluminium", making: "cut" }, { material: "pla", making: "printed" })))).toEqual(["warn:tight"]);
  });

  it("a pin 0.05 mm wider than its hole is a press fit that the app does not test, and not two parts 'in the same space'", () => {
    const report = fit(two(6.05, 6));
    expect(ids(report)).toEqual(["unknown:press"]);
    expect(report.verdict).toBe("unknown");
    expect(report.blame).toBe("limit");
    expect(plain(says.en(report.headline))).toBe("Pin is 0.05 mm wider than its hole in Block. That is a press fit, forced or warmed in. The app does not test press fits: it cannot say whether Pin goes in, holds, or splits Block.");
    expect(plain(says.es(report.headline))).toBe("Pin mide 0,05 mm más de ancho que su agujero en Block. Es un ajuste a presión, metido a la fuerza o en caliente. La app no los prueba: no sabe si Pin entra, si aguanta o si raja Block.");
    expect(report.notes.map((note) => note.key)).toEqual(["build.fit.note.press"]);
    // No change of size is offered for it: the fit may be meant.
    expect(suggestFixes(two(6.05, 6), "fit", report)).toEqual([]);
    all(report);
    // Up to 2 % of the hole, or 0.1 mm: 0.12 mm on 6 mm is the most that is still called a press fit.
    expect(ids(fit(two(6.12, 6)))).toEqual(["unknown:press"]);
    expect(ids(fit(two(6.13, 6)))).toEqual(["fail:tooBig"]);
  });

  it("a pin 0.3 mm wider than its hole does not go in: said in mm, with a fix that the fit test passes", () => {
    const design = two(6.3, 6);
    const report = fit(design);
    expect(ids(report)).toEqual(["fail:tooBig"]);
    expect(plain(says.en(report.headline))).toBe("Pin is 0.3 mm wider than its hole in Block: it will not go in. Make the hole bigger or Pin thinner.");
    expect(plain(says.es(report.headline))).toBe("Pin mide 0,3 mm más de ancho que su agujero en Block: no va a entrar. Agranda el agujero o adelgaza Pin.");
    all(report);
    const fixes = suggestFixes(design, "fit", report);
    expect(fixes).toHaveLength(1);
    expect(resolveDesign(fixes[0].design).parts[0].steps[1].v.across).toBeCloseTo(6.5, 6);
    expect(ids(fit(fixes[0].design))).toEqual(["ok:gap"]);
  });

  it("what is no pin in a hole is read as before: a pin standing on a block, one off its hole, one cutting into the wall", () => {
    // Standing on top of a block with no hole under it: the two touch, and that is fine.
    const onTop = two(6, 6);
    onTop.parts[0].steps.pop();
    onTop.parts[1] = { ...onTop.parts[1], at: ["0", "0", "20"] };
    expect(ids(fit(onTop))).toEqual(["ok:gap"]);
    expect(fit(onTop).findings[0].text.key).toBe("build.fit.touch");
    // A thin pin loose in a wide hole.
    expect(ids(fit(two(4, 8)))).toEqual(["ok:gap"]);
    // The same pin pushed 3 mm aside cuts into the wall: the two do take up the same space, and that is still said.
    const aside = fit(two(4, 8, undefined, undefined, [3, 0]));
    expect(ids(aside)).toEqual(["fail:overlap"]);
    // The starter gears turn on their pins with 0.15 mm a side: nothing to watch.
    const gears = fit(starter("gears", (key) => key));
    expect(gears.verdict).toBe("pass");
    expect(gears.findings.every((item) => item.level === "ok")).toBe(true);
  });

  /** A block 30 x 30 x 20 with a square pocket 10 deep in its top, and a peg standing in the pocket. */
  const pegged = (peg: [number, number], pocket: [number, number], part: Partial<Part> = { material: "pla", making: "printed" }, at: [number, number] = [0, 0]): Design => {
    const design = newDesign("t");
    const a = newPart("Block", step("bar", { length: 30, width: 30, height: 20, edge: 0 }), part);
    a.steps.push(step("bar", { length: pocket[0], width: pocket[1], height: 10, edge: 0 }, {}, { op: "cut", at: ["0", "0", "10"] }));
    const b = { ...newPart("Peg", step("bar", { length: peg[0], width: peg[1], height: 25, edge: 0 }), part), at: [String(at[0]), String(at[1]), "10"] as Part["at"] };
    design.parts = [a, b];
    return design;
  };

  it("a square peg in a square pocket is held to the same rule as a round pin: same size is tight, a little wider a press fit, more does not go in", () => {
    // Before: "The parts fit.", with "Block and Peg touch."
    const tight = pegged([10, 10], [10, 10]);
    const same = fit(tight);
    expect(ids(same)).toEqual(["warn:tight"]);
    expect(plain(says.en(text(same, "tight")))).toBe("Peg goes into Block with only 0 mm to spare on each side. Printers are not exact: leave at least 0.1 mm on each side or it may not go in.");
    // Both sizes of the pocket are tight, and the one fix changes both. The fit test passes what it leaves.
    const [fix] = suggestFixes(tight, "fit", same);
    const pocket = resolveDesign(fix.design).parts[0].steps[1].v;
    expect([pocket.length, pocket.width]).toEqual([10.2, 10.2]);
    expect(fit(fix.design).headline.key).toBe("build.fit.pass");
    // Tight one way only: that size alone is changed.
    const oneWay = pegged([10, 9.5], [10, 10]);
    const [narrow] = suggestFixes(oneWay, "fit", fit(oneWay));
    expect([resolveDesign(narrow.design).parts[0].steps[1].v.length, resolveDesign(narrow.design).parts[0].steps[1].v.width]).toEqual([10.2, 10]);
    // 0.1 mm a side is enough, and so is a peg drawn against one wall of a pocket 0.6 mm wider: it has 0.3 mm a side.
    expect(fit(pegged([10, 10], [10.2, 10.2])).headline.key).toBe("build.fit.pass");
    expect(fit(pegged([10, 10], [10.6, 10.6], undefined, [0.3, 0])).headline.key).toBe("build.fit.pass");
    // Wider than its pocket. Before: "take up the same space … cut one from the other".
    expect(ids(fit(pegged([10.05, 10.05], [10, 10])))).toEqual(["unknown:press"]);
    const wide = pegged([10.4, 10.4], [10, 10]);
    const big = fit(wide);
    expect(ids(big)).toEqual(["fail:tooBig"]);
    expect(fit(suggestFixes(wide, "fit", big)[0].design).headline.key).toBe("build.fit.pass");
    // Cut metal: the 0.01 mm of a sliding fit.
    const cut = pegged([10, 10], [10, 10], { material: "aluminium", making: "cut" });
    expect(text(fit(cut), "tight").key).toBe("build.fit.tight.cut");
    expect(resolveDesign(suggestFixes(cut, "fit", fit(cut))[0].design).parts[0].steps[1].v.length).toBeCloseTo(10.02, 6);
  });

  it("a tray as wide as the inside of its box, a shelf from wall to wall and a tongue as thick as its groove are tight too", () => {
    const boxed = (length: number, width: number): Design => {
      const design = newDesign("t");
      const box = newPart("Box", step("box", { length: 40, width: 30, height: 20, wall: 2, floor: 2 }), { material: "pla", making: "printed" });
      const tray = { ...newPart("Tray", step("plate", { length, width, thick: 3, corners: 0, edge: 0 }), { material: "pla", making: "printed" }), at: ["0", "0", "2"] as Part["at"] };
      design.parts = [box, tray];
      return design;
    };
    expect(ids(fit(boxed(36, 26)))).toEqual(["warn:tight"]);
    expect(ids(fit(boxed(36, 10)))).toEqual(["warn:tight"]);
    expect(fit(boxed(35.6, 25.6)).headline.key).toBe("build.fit.pass");
    // A small thing lying in a corner of the box, against two of its walls, is not held between walls.
    const corner = boxed(10, 10);
    corner.parts[1] = { ...corner.parts[1], at: ["-13", "-8", "2"] };
    expect(fit(corner).headline.key).toBe("build.fit.pass");
    // A groove right through the block has two walls, and a notch at its edge has two as well: the open ways do not count.
    const groove = pegged([20, 4], [60, 4]);
    expect(ids(fit(groove))).toEqual(["warn:tight"]);
    expect(fit(groove).findings[0].lever).toMatchObject({ key: "width", mm: 4.2 });
    const notch = pegged([10, 10], [10, 10]);
    notch.parts[0].steps[1] = { ...notch.parts[0].steps[1], at: ["10", "0", "10"] };
    notch.parts[1] = { ...notch.parts[1], at: ["10", "0", "10"] };
    expect(fit(notch).findings[0].lever).toEqual({ step: notch.parts[0].steps[1].id, key: "width", mm: 10.2 });
  });

  it("parts that only touch, with no pin, peg or closure read between them, say that the room was not judged", () => {
    const design = newDesign("t");
    const base = newPart("Base", step("plate", { length: 40, width: 30, thick: 5, corners: 0, edge: 0 }), { material: "pla", making: "printed" });
    const block = { ...newPart("Block", step("bar", { length: 10, width: 10, height: 10, edge: 0 }), { material: "pla", making: "printed" }), at: ["0", "0", "5"] as Part["at"] };
    design.parts = [base, block];
    const report = fit(design);
    expect(report.headline.key).toBe("build.fit.pass");
    expect(report.notes.map((note) => note.key)).toEqual(["build.fit.note.shapes"]);
    expect(plain(says.en(report.notes[0]))).toBe("Parts that only touch: whether one has room to go into the other is judged for round pins, square pegs, lids and plugs. For any other shape, check the room yourself.");
    expect(says.es(report.notes[0]).length).toBeLessThanOrEqual(220);
    // Where the room was judged, and is enough, there is nothing to add.
    expect(fit(pegged([10, 10], [10.2, 10.2])).notes).toEqual([]);
    expect(fit(two(6, 6.2)).notes).toEqual([]);
  });

  it("a lid whose lip is as wide as the box inside is no 'goes in with a 0 mm gap all round': it is tight, and the fix leaves 0.1 mm", () => {
    const tight = starter("box", (key) => key);
    tight.parts[1].steps[0].sizes.inset = "2";
    const report = fit(tight);
    expect(ids(report)).toEqual(["warn:tight"]);
    expect(report.headline.key).toBe("build.fit.passCare");
    expect(plain(says.en(text(report, "tight")))).toMatch(/goes into .* with only 0 mm to spare on each side\. Printers are not exact: leave at least 0\.1 mm on each side/);
    all(report);
    const fixes = suggestFixes(tight, "fit", report);
    expect(fixes).toHaveLength(1);
    const after = fit(fixes[0].design);
    expect(ids(after)).toEqual(["ok:good"]);
    expect((after.findings[0].text.vars!.gap as { mm: number }).mm).toBeCloseTo(0.1, 6);
    // A lid with no lip only lies on its box: nothing goes inside, and nothing is tight.
    const flat = starter("box", (key) => key);
    flat.parts[1].steps[0].sizes.lip = "0";
    expect(ids(fit(flat)).includes("warn:tight")).toBe(false);
  });
});

describe("a thread is held to the part it is cut in (B10-6, B10-7)", () => {
  const PLA: Partial<Part> = { material: "pla", making: "printed", up: "z" };
  const ALU: Partial<Part> = { material: "aluminium", making: "cut" };
  const thread = (across: number, pitch: number, length: number, at: [number, number, number] = [0, 0, 0]) =>
    step("thread", { across, pitch, length, play: 0.2 }, { form: "sharp" }, { op: "cut", at: at.map(String) as Step["at"] });

  it("M8 cut in a boss 7 mm across fails: no whole turn is left of it", () => {
    const { report, facts } = made(one([step("ring", { outside: 7, inside: 5, height: 10, edge: 0 }), thread(8, 1.25, 10)], PLA));
    expect(facts.tapped).toHaveLength(1);
    expect(facts.tapped![0].round).toBe(0);
    expect(ids(report)).toContain("fail:threadWide");
    expect(report.verdict).toBe("fail");
    const said = report.findings.find((item) => item.id === "threadWide")!.text;
    expect(plain(says.en(said))).toBe("P: the thread is wider than the place it is cut in. No whole turn is left, only loose slivers: make the part wider there, or pick a smaller thread.");
    expect(plain(says.es(said))).toBe("P: la rosca es más ancha que el sitio donde se corta. No queda ninguna vuelta entera, solo tiras sueltas: ensancha la pieza ahí o elige una rosca más pequeña.");
    all(report);
    // In a boss 14 mm across the same thread has material all round, and passes.
    const wide = made(one([step("ring", { outside: 14, inside: 5, height: 10, edge: 0 }), thread(8, 1.25, 10)], PLA));
    expect(wide.facts.tapped![0].round).toBe(1);
    expect(ids(wide.report)).toEqual(["ok:fine"]);
    // Through the edge of a plate two thirds of the way round are left: an open thread, and no failure, like the plain hole there.
    const edge = made(one([step("plate", { length: 40, width: 20, thick: 10, corners: 0, edge: 0 }), thread(8, 1.25, 10, [0, 8, 0])], PLA));
    expect(edge.facts.tapped![0].round).toBeGreaterThan(0.6);
    expect(ids(edge.report)).toEqual(["ok:fine"]);
  }, 60_000);

  it("fewer than about three turns in the material is warned of: M8 in a 1 mm sheet has under one", () => {
    const sheet = made(one([step("plate", { length: 40, width: 30, thick: 1, corners: 0, edge: 0 }), thread(8, 1.25, 1)], ALU));
    // 1 mm of sheet over 1.25 mm a turn is 0.8 of a turn.
    expect(sheet.facts.tapped![0].turns).toBeCloseTo(0.8, 1);
    expect(ids(sheet.report)).toEqual(["warn:fewTurns"]);
    expect(sheet.report.headline.key).toBe("build.make.passCare");
    const said = sheet.report.findings[0].text;
    expect(plain(says.en(said))).toBe("P: the thread has little to hold by. Turns of it in the material: about 1. A screw needs about 3: make it thicker there, use a finer thread, or put a nut behind it.");
    expect(plain(says.es(said))).toBe("P: la rosca tiene poco donde agarrar. Vueltas dentro del material: cerca de 1. Un tornillo necesita unas 3: pon más grosor ahí, una rosca más fina o una tuerca detrás.");
    all(sheet.report);
    // A longer thread drawn through the same sheet still has only the sheet to hold by.
    const long = made(one([step("plate", { length: 40, width: 30, thick: 1, corners: 0, edge: 0 }), thread(8, 1.25, 12, [0, 0, -5])], ALU));
    expect(long.facts.tapped![0].turns).toBeLessThan(1.3);
    expect(ids(long.report)).toEqual(["warn:fewTurns"]);
    // 3 mm of plate under M8 x 1.25 is 2.4 turns: warned. 4 mm is 3.2 turns: not. A fine thread M8 x 1 in 3 mm has its 3 turns.
    const plate = (thick: number, pitch: number) => made(one([step("plate", { length: 40, width: 30, thick, corners: 0, edge: 0 }), thread(8, pitch, thick)], ALU));
    expect(ids(plate(3, 1.25).report)).toEqual(["warn:fewTurns"]);
    expect(ids(plate(4, 1.25).report)).toEqual(["ok:fine"]);
    expect(ids(plate(3, 1).report)).toEqual(["ok:fine"]);
    // And the making test says, wherever a thread is cut, that what it holds is not judged.
    for (const report of [sheet.report, plate(4, 1.25).report]) {
      const note = report.notes.find((item) => item.key === "build.make.note.threadGrip")!;
      expect(plain(says.en(note))).toBe("How much a thread holds is not judged: that depends on the screw, the material and how many turns grip. Fewer than about 3 whole turns in the material gets a warning.");
      expect(says.es(note).length).toBeLessThanOrEqual(220);
    }
    // A part with no thread has no such note.
    expect(made(one([step("plate", { length: 40, width: 30, thick: 4, corners: 0, edge: 0 })], ALU)).report.notes.some((item) => item.key === "build.make.note.threadGrip")).toBe(false);
  }, 60_000);
});

describe("what the load sums do not count is said, and a sag too large for them has its caution (B10-8, B9-13)", () => {
  const ALU: Partial<Part> = { material: "aluminium", making: "cut" };
  const bar = (length: number, width: number, height: number) => step("bar", { length, width, height, edge: 0 });
  const keys = (report: TestReport) => report.notes.map((note) => note.key);

  it("every answer by formula says: room temperature, a load put on once", () => {
    const beam = runTest(one([bar(200, 20, 5)], ALU, { kg: 1, held: "one", where: "tip" }), "load");
    const bracket = runTest(one([step("bracket", { arm: 60, height: 50, width: 25, thick: 5, corner: 4, screw: 4, edge: 0 })], { material: "pla", making: "printed" }, { kg: 1, held: "holes", where: "tip" }), "load");
    const spring = runTest(one([step("spring", { outside: 16, wire: 2, turns: 5, length: 30 })], { material: "steel", making: "cut" }, { kg: 1, held: "bottom", where: "top", way: "bottom" }), "load");
    for (const report of [beam, bracket, spring]) {
      expect(report.verdict).not.toBe("unknown");
      expect(keys(report)).toContain("build.strong.note.once");
      const note = report.notes.find((item) => item.key === "build.strong.note.once")!;
      expect(plain(says.en(note))).toBe("Counted at room temperature, for a load put on once. Plastics soften when warm (PLA from about 55 °C), and any material tires when it is flexed very many times: neither is counted.");
      expect(plain(says.es(note))).toBe("Se cuenta a temperatura ambiente y con la carga puesta una sola vez. Los plásticos se ablandan con el calor (el PLA desde unos 55 °C) y todo material se cansa si se dobla muchísimas veces: eso no se cuenta.");
      expect(says.es(note).length).toBeLessThanOrEqual(220);
    }
  });

  it("a 2 m strip that 'sags 418 mm', a fifth of its span, says that these sums become rough there", () => {
    // By hand: I = 10 x 2^3 / 12 = 6.667 mm4. The 0.05 kg in the middle: 0.4905 x 2000^3 / (48 x 68900 x 6.667) = 178 mm. Its own weight,
    // 2.7 g/cm3 x 20 mm2 = 0.53 N/m: 5 x 0.00053 x 2000^4 / (384 x 68900 x 6.667) = 240 mm. Together 418 mm.
    const report = runTest(one([bar(2000, 10, 2)], ALU, { kg: 0.05, held: "both", where: "tip" }), "load") as LoadReport;
    const sag = (report.findings.find((item) => item.id === "droop")!.text.vars!.droop as { mm: number }).mm;
    expect(sag / 418).toBeGreaterThan(0.98);
    expect(sag / 418).toBeLessThan(1.02);
    expect(keys(report)).toContain("build.strong.note.bigBend");
    expect(plain(says.en(report.notes.find((item) => item.key === "build.strong.note.bigBend")!))).toBe("It bends so far that these sums become rough. A real one bends a little less than this.");
    all(report);
    // The same strip 500 mm long sags 2.6 mm under it, a 190th of its span: no such caution.
    const short = runTest(one([bar(500, 10, 2)], ALU, { kg: 0.05, held: "both", where: "tip" }), "load");
    expect(keys(short)).not.toContain("build.strong.note.bigBend");
    // A cantilever counts by its own length: 300 x 10 x 1 mm of PLA with 20 g at its tip hangs far more than an eighth of it.
    const limp = runTest(one([bar(300, 10, 1)], { material: "pla", making: "printed" }, { kg: 0.02, held: "one", where: "tip" }), "load");
    expect((limp.findings.find((item) => item.id === "droop")!.text.vars!.droop as { mm: number }).mm).toBeGreaterThan(0.12 * 300);
    expect(keys(limp)).toContain("build.strong.note.bigBend");
  });
});

describe("Spanish says the same thing the same way everywhere (B10-9)", () => {
  it("a percentage is written with its space, and a real part is 'una de verdad'", () => {
    for (const [name, texts] of [["strong", strongEs], ["build", buildEs]] as const) {
      for (const [key, text] of Object.entries(texts)) {
        expect(text, `${name} ${key}`).not.toMatch(/\}%/);
        expect(text, `${name} ${key}`).not.toMatch(/\buno de verdad\b|\buna real\b/i);
      }
    }
    expect(strongEs["build.strong.check.stuff"]).toContain("{percent} % de lo que aguanta");
    expect(strongEs["build.strong.number.givesReal"]).toBe("Cede en una de verdad");
    // The row above it on the page said "Uno de verdad" where this one said "una".
    expect(buildEs["build.number.breaks"]).toBe("Una de verdad cede seguramente con");
    expect(strongEs["build.strong.limit.real"]).toMatch(/^Una de verdad puede ceder/);
    expect(strongEs["build.strong.note.unsettled"]).toContain("un {percent} %");
  });
});

describe("a change of unit and back keeps the sums that sizes were written as (B10-10)", () => {
  const texts = (design: Design) => ({
    names: design.names.map((item) => `${item.name} = ${item.value}`),
    sizes: design.parts.map((part) => [part.at, ...part.steps.map((item) => [item.sizes, item.at])]),
  });
  /** Every size and place of a design in mm, whatever unit it is written in. */
  const real = (design: Design) => resolveDesign(design).parts.flatMap((part) => [...part.pose.t, ...part.steps.flatMap((item) => [...Object.values(item.v), ...item.pose.t])]);
  const shift = (a: Design, b: Design) => { const [x, y] = [real(a), real(b)]; return Math.max(...x.map((v, i) => Math.abs(v - y[i]))); };

  it("the starters come back from inches word for word: 'wall + 0.2', 'inside - 0.2', and the gears' sum with its tooth counts", () => {
    for (const id of ["bracket", "box", "bottle", "gears"] as const) {
      const design = starter(id, (key) => key);
      const inches = changeUnit(design, "in");
      const back = changeUnit(inches, "mm");
      expect(texts(back), id).toEqual(texts(design));
      // No real size moves by more than a fifth of a thousandth of a mm, either way.
      expect(shift(design, inches), id).toBeLessThan(2e-4);
      expect(shift(design, back), id).toBeLessThan(1e-9);
    }
  });

  it("in inches a sum is still a sum: lengths in it are converted, counts are not", () => {
    const box = changeUnit(starter("box", (key) => key), "in");
    expect(box.names.map((item) => `${item.name} = ${item.value}`)).toEqual(["long = 3.14961", "wide = 1.9685", "wall = 0.07874"]);
    expect(box.parts[1].steps[0].sizes.inset).toBe("wall + 0.00787");
    const gears = changeUnit(starter("gears", (key) => key), "in");
    // Teeth are counted, not measured: 20 and 40 stay, and the tooth size is written fine enough for the sum that multiplies it by 30.
    expect(gears.names.map((item) => `${item.name} = ${item.value}`)).toEqual(["small = 20", "large = 40", "tooth = 0.0590551"]);
    const sums = gears.parts.flatMap((part) => [...part.at, ...part.steps.flatMap((item) => [...Object.values(item.sizes), ...item.at])]).filter((value) => /[a-z]/i.test(value));
    expect(sums).toEqual(["(small + large) * tooth / 2 - 1.25984", "small", "tooth", "(small + large) * tooth / 2 - 1.25984", "large", "tooth"]);
  });

  it("a sum that cannot stay right becomes the number it stood for, as before, and plain sizes convert as before", () => {
    const design = one([step("plate", { length: 80, width: 40, thick: "wall * 4", corners: 0, edge: 0 }), step("hole", { across: "wall * wall", depth: 20 }, { along: "z" })], { material: "pla", making: "printed" });
    design.names = [{ name: "wall", value: "2.5" }];
    const inches = changeUnit(design, "in");
    expect(inches.names[0].value).toBe("0.09843");
    expect(inches.parts[0].steps[0].sizes).toMatchObject({ length: "3.14961", width: "1.5748", thick: "wall * 4" });
    // 2.5 x 2.5 = 6.25 mm is no length times a number: no reading keeps it, so it is the number, 0.24606 in.
    expect(inches.parts[0].steps[1].sizes.across).toBe("0.24606");
    const back = changeUnit(inches, "mm");
    expect(back.names[0].value).toBe("2.5");
    expect(back.parts[0].steps[0].sizes).toMatchObject({ length: "80", width: "40", thick: "wall * 4" });
    expect(shift(design, back)).toBeLessThan(2e-3);
  });
});
