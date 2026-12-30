import { describe, expect, it } from "vitest";
import { run } from "./better";
import { BRUSHED, cleanDesign, emptyDesign, fitJob, HOLD, slim, VOICE } from "./doc";
import { changedSince, groupsOf, matchTo, type Real, withReal } from "./match";
import { factsOf } from "./motor";
import { pullFacts, swingFacts } from "./pull";
import { roundFacts } from "./round";
import type { Fit } from "./fitted";
import { flatTurner } from "./tryMotor";
import { pullMover, swingMover } from "./tryPull";
import { roundTurner } from "./tryRound";
import { stepSheet, stepTurner } from "./step";
import { TURN } from "./turner";
import type { Design } from "./types";

/** A real one that differs from the sums in ways the app does not know, and what somebody would measure on it. */
const hidden: Fit = { of: "", off: 0.1, flux: 0.82, ohms: 1.25, drag: 1.9, cool: 0.7 };
const root = 2 / Math.sqrt(3);
const grams = (nm: number, lever: number) => (nm / 9.81 / (lever / 1000)) * 1000;
const spun = (design: Design, turner: (volts: number, limit: number) => ReturnType<typeof roundTurner>, ohms: number, three: boolean): Real => {
  const volts = 11.5;
  const free = turner(volts, 0);
  const amps = three ? 2.4 : 1;
  const held = turner(1000, amps * (three ? root : 1));
  void design;
  return { ohms: ohms * (three ? 2 : 1), volts, rpm: free.top, free: free.run(0, free.top * TURN, 30).takes / volts, amps, lever: 60, grams: grams(held.most(0), 60), hotA: amps, minutes: 25, air: 21, hot: held.warm(held.most(0), 0, 1500).at - 4 };
};
const plain = emptyDesign("x", "round");
const cases: [string, Design, Real][] = [
  ["a round motor", plain, spun(plain, (volts, limit) => roundTurner({ ...plain.round, volts, limit, fit: hidden }), roundFacts({ ...plain.round, fit: hidden }).r, true)],
  (() => { const design = { ...emptyDesign("x", "round"), round: BRUSHED }; return ["a motor with brushes", design, spun(design, (volts, limit) => roundTurner({ ...BRUSHED, volts, limit, fit: hidden }), roundFacts({ ...BRUSHED, fit: hidden }).r, false)]; })(),
  (() => { const design = emptyDesign("x", "motor"); return ["a flat motor", design, spun(design, (volts, limit) => flatTurner({ ...design.motor, volts, limit, fit: hidden }), factsOf({ ...design.motor, fit: hidden }).ohms, true)]; })(),
  (() => { const design = emptyDesign("x", "step"); const sheet = stepSheet({ ...design.step, fit: hidden }); return ["a stepper", design, { amps: 1, lever: 50, grams: grams((sheet.holdNm * 1) / design.step.amps, 50), minutes: 40, hot: stepTurner(sheet, []).warm(0, 0, 2400).at }]; })(),
  ...([["a solenoid", emptyDesign("x", "pull").pull, 1.5], ["a voice coil", VOICE, 3], ["a lifting magnet", HOLD, 0.2]] as const).map(([name, pull, left]): [string, Design, Real] => {
    const real = { ...pull, fit: hidden };
    const facts = pullFacts(real);
    const force = facts.force(pull.works === "voice" ? left - pull.stroke / 2 : left, 9 / facts.ohms) - (pull.works === "plunger" ? pull.spring : 0);
    return [name, fitJob({ ...emptyDesign("x", "pull"), pull }), { ohms: facts.ohms, volts: 9, left, grams: (force / 9.81) * 1000, hotV: 9, minutes: 15, hot: pullMover({ ...real, volts: 9, limit: 0 }).heat!.run(1, 0, 900).at }];
  }),
  (() => { const design = emptyDesign("x", "swing"); const real = { ...design.swing, fit: hidden }; const facts = swingFacts(real); return ["a swinging magnet", design, { ohms: facts.ohms, volts: 4, left: 20, lever: 30, grams: grams(((facts.each * 4) / facts.ohms) * Math.cos((20 * Math.PI) / 180), 30), hotV: 4, minutes: 10, hot: swingMover({ ...real, volts: 4, limit: 0 }).heat!.run(1, 0, 600).at }]; })(),
];

describe("matching a real one", () => {
  it.each(cases)("finds how %s differs from the sums", { timeout: 60_000 }, (_, design, real) => {
    const { fit, rows, notes } = matchTo(design, real);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) expect(row.now / row.is, `${row.id} ${JSON.stringify(notes)}`).toBeCloseTo(1, 2);
    expect(fit!.flux! / hidden.flux!).toBeCloseTo(1, 1);
    if (real.ohms) expect(fit!.ohms! / hidden.ohms!).toBeCloseTo(1, 2);
    if (real.free) expect(fit!.drag! / hidden.drag!).toBeCloseTo(1, 1);
    expect(notes.map((note) => note.text.key)).not.toContain("motion.match.soon");
    expect(Math.abs(fit!.cool! / hidden.cool! - 1)).toBeLessThan(0.05);
    // Kept in a file and a link, and all its results follow.
    const matched = withReal(design, real);
    expect(cleanDesign(JSON.parse(JSON.stringify(matched)))).toEqual(matched);
    expect(cleanDesign(JSON.parse(JSON.stringify(slim(matched))))!.real).toEqual(real);
    expect(changedSince(matched)).toBe(false);
    const [before, after] = [run(design, "most"), run(matched, "most")];
    expect(after.off).toBeLessThan(before.off);
    expect(after.notes.map((note) => note.key)).toContain("motion.note.matched");
    expect(withReal(matched, {})).toEqual(design);
  });
  it("carries over to a changed design, but is less sure of it", () => {
    const [, design, real] = cases[0];
    const matched = withReal(design, real);
    const more = { ...matched, round: { ...matched.round, turns: matched.round.turns + 4 } };
    expect(changedSince(more)).toBe(true);
    const off = (from: Design) => run(from, "most").off;
    expect(off(more)).toBeGreaterThan(off(matched));
    expect(off(more)).toBeLessThan(off(design));
    // Other volts do not make it another motor.
    expect(changedSince({ ...matched, round: { ...matched.round, volts: 6 } })).toBe(false);
  });
  it("tells when measurements do not go together, or are far from what the sizes allow", () => {
    const [, design, real] = cases[0];
    const keys = (more: Real) => matchTo(design, { ...real, ...more }).notes.map((note) => note.text.key);
    expect(keys({ grams: real.grams! * 1.5 })).toContain("motion.match.apart");
    expect(keys({ ohms: real.ohms! * 3 })).toContain("motion.match.ohmsHigh");
    expect(keys({ rpm: real.rpm! * 2, grams: real.grams! / 2 })).toContain("motion.match.fluxLow");
    expect(keys({ hotA: 0.05 })).toContain("motion.match.soon");
  });
  it("asks for nothing of a bought part, whose numbers can be typed over", () => expect(groupsOf(emptyDesign("x", "bought"))).toEqual([]));
  it("shows a range that holds the number itself", () => {
    for (const [, design] of cases) for (const test of ["job", "most", "jam"] as const) for (const { label, value, range } of run(design, test).numbers) if (range) {
      const { n } = value.vars!.n as { n: number };
      expect(range[0], label.key).toBeLessThanOrEqual(n);
      expect(range[1], label.key).toBeGreaterThanOrEqual(n);
    }
  });
});
