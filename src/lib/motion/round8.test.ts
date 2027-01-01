import { describe, expect, it } from "vitest";
import { run } from "./better";
import { boughtMover, boughtTurner, fromItem, jobsFor } from "./bought";
import { emptyDesign, JOB } from "./doc";
import { guard, wild } from "./guard";
import { LIBRARY } from "./library";
import { LARGEST_BOARD, problemOf } from "./motor";
import { tryTurner, type Turner } from "./turner";
import { type Design, type Job, KINDS, type Msg, type Report, type Test } from "./types";

const TESTS: Test[] = ["job", "most", "jam"];
function bought(id: string, job: Partial<Job> = {}, more: Partial<Design["bought"]> = {}): Design {
  const item = LIBRARY.find((one) => one.id === id)!;
  const base = emptyDesign("x", "bought");
  const design = { ...base, bought: { ...fromItem(item), ...more } };
  return { ...design, job: { ...JOB, kind: jobsFor(design)[0], ...job } };
}
const row = (report: Report, id: string) => report.numbers.find((item) => item.label.key === `motion.num.${id}`);
const amount = (text: Msg | undefined, key = "n") => (text?.vars?.[key] as { n: number; u: string } | undefined)?.n;
const found = (report: Report, id: string) => report.findings.find((item) => item.id === id);
/** What every result keeps to: nothing passes beside something that fails, and no text shows a number that is none. */
function sound(report: Report, about: string) {
  if (report.verdict === "pass" || report.verdict === "warn") expect(report.findings.filter((item) => item.level === "fail").map((item) => item.id), about).toEqual([]);
  for (const text of [report.headline, ...report.findings.map((item) => item.text), ...report.numbers.map((item) => item.value), ...report.notes]) expect(wild(text), `${about}: ${JSON.stringify(text)}`).toBe(false);
  for (const item of report.numbers) if (item.range) expect(item.range.every(Number.isFinite), `${about}: ${item.label.key}`).toBe(true);
}

describe("M3: a result never passes beside something that fails", () => {
  it("a 3 V motor on 30 V fails the test of the most it can give, and no power is promised", () => {
    const report = run(bought("mabuchi-fa-130ra-18100", {}, { supply: 30 }), "most");
    expect(report.verdict).toBe("fail");
    expect(report.headline).toEqual({ key: "motion.head.fails", vars: { why: { key: "motion.why.over", vars: undefined } } });
    // It said: "At most it gives 130 W, at 65,800 rpm."
    expect(report.numbers.map((item) => item.label.key).filter((key) => /top|stall|lasting|power/.test(key))).toEqual([]);
    expect(report.curve).toEqual([]);
  });
  it("the guard turns a pass beside a failure into a failure that names it, and a number that is none into no pass", () => {
    const base: Report = { verdict: "pass", headline: { key: "motion.head.most", vars: { watts: { n: 130, u: "W" } } }, numbers: [], findings: [{ id: "over", level: "fail", used: 5, text: { key: "motion.find.overNo" } }], notes: [], curve: [], need: null, off: 0.1 };
    expect(guard(base)).toMatchObject({ verdict: "fail", headline: { key: "motion.head.fails" } });
    const lost = guard({ ...base, findings: [{ id: "heat", level: "ok", text: { key: "motion.find.heat", vars: { at: { n: Infinity, u: "°C" } } } }], numbers: [{ label: { key: "motion.num.end" }, value: { key: "motion.amount", vars: { n: { n: NaN, u: "°C" } } } }] });
    expect(lost.verdict).toBe("unknown");
    expect(lost.numbers).toEqual([]);
    expect(lost.findings[0].text.key).toBe("motion.find.noSum");
    const fine: Report = { ...base, findings: [] };
    expect(guard(fine)).toBe(fine);
  });
  it("something that gives no power at any speed does not pass with ‘at most 0 W’", () => {
    const dead = { problem: null, volts: 12, limit: 0, stands: 125, room: 10, off: 0.1, most: () => 0, lasting: () => 0, top: 1, run: () => ({ amps: 0, volts: 0, has: 12, copper: 0, takes: 0 }), warm: () => ({ at: 25, body: 25, until: null, second: 25, minute: 25 }), jam: () => ({ amps: 0, torque: 0, takes: 0, hot: 0, warm: { at: 25, body: 25, until: null, second: 25, minute: 25 }, safe: 1 }), flies: Infinity, magnets: null, extra: [], notes: [], size: [] } as unknown as Turner;
    const report = guard(tryTurner(dead, { job: JOB }, "most"));
    expect(report.verdict).toBe("fail");
    expect(report.headline.key).toBe("motion.head.fails");
  });
  it.each(LIBRARY.map((item) => item.id))("every test of %s keeps to it", (id) => {
    for (const test of TESTS) sound(run(bought(id), test), `${id} ${test}`);
    // And on ten times and a tenth of the volts it is made for.
    const { supply } = bought(id).bought;
    for (const times of [10, 0.1]) for (const test of TESTS) sound(run(bought(id, {}, { supply: supply * times }), test), `${id} ${test} ×${times}`);
  }, 120_000);
  it.each(KINDS.filter((kind) => kind !== "bought"))("every test of the %s the page starts with keeps to it", (kind) => {
    for (const test of TESTS) sound(run(emptyDesign("x", kind), test), `${kind} ${test}`);
  }, 120_000);
});

describe("M5: a brushless motor gives 8.27/Kv for each amp its maker counts", () => {
  // ODrive D6374 150 KV, from its maker (docs.odriverobotics.com, read 2026-12-31): 0.055 N·m/A, 2.756 N·m at 50 A all day, 4.96 N·m at 90 A for 3 s, free speed 5,616 rpm at 48 V on its S1 driver.
  const design = bought("odrive-d6374-150kv");
  const turner = boughtTurner(design.bought)!;
  it("4.96 N·m at its 90 A (it showed 5.73), and 50 A for 2.756 N·m", () => {
    expect(turner.most(0)).toBeCloseTo((8.27 / 150) * 90, 2);
    expect(turner.most(0)).toBeCloseTo(4.96, 2);
    expect(turner.run(2.756, 300, 20).amps).toBeCloseTo(50, 0);
    expect(turner.jam().amps).toBeCloseTo(90, 6);
  });
  it("the maker's own two points pass, and its figures lie in the ranges shown", () => {
    expect(run({ ...design, job: { ...JOB, kind: "spin", torque: 4.96, rpm: 1000, minutes: 0.05 } }, "job").verdict).toBe("pass");
    expect(run({ ...design, job: { ...JOB, kind: "spin", torque: 2.756, rpm: 3000, minutes: 600 } }, "job").verdict).toBe("pass");
    const most = run(design, "most");
    const [stall, top] = [row(most, "stall")!, row(most, "top")!];
    expect(stall.range![0]).toBeLessThan(4.96);
    expect(stall.range![1]).toBeGreaterThan(4.96);
    // Volts times Kv is 7,200 rpm. Its maker's driver stops at 5,616.
    expect(amount(top.value)).toBeCloseTo(7200, -1);
    expect(top.range![0]).toBeLessThan(5616);
    expect(most.notes.map((note) => note.key)).toContain("motion.note.kv");
  });
  it("more than its sheet gives does not pass: 5.6 N·m needs 102 A of the 90 A it may take", () => {
    const over = run({ ...design, job: { ...JOB, kind: "spin", torque: 5.6, rpm: 1000, minutes: 0.05 } }, "job");
    expect(over.verdict).not.toBe("pass");
    expect(found(over, "limit")!.used).toBeCloseTo(5.6 / 4.962, 2);
  });
});

describe("M6: the share of the time a coil may be on is the maker's own", () => {
  it.each([["sol-zho-0420s-5v", 25], ["sol-adafruit-413-12v", 50], ["rot-ledex-1e-45", 50]] as const)("%s: %d %, at the volts it is made for", (id, duty) => {
    // It showed 47 % for 25 %, and 94 % for 50 %.
    expect(amount(row(run(bought(id), "most"), "always")!.value)).toBeCloseTo(duty, 6);
  });
  it("on at exactly that share passes, and on more than a tenth longer fails", () => {
    const mover = boughtMover(bought("sol-adafruit-413-12v").bought)!;
    const level = (keep: number) => mover.extra({ load: 1, mass: 0.01, way: 5 }, { ...JOB, kind: "push", often: 10, keep }, 0).find((item) => item.id === "duty")?.level;
    // Ten times a minute: 3 s on each time is half of the time.
    expect(level(3)).toBe("ok");
    expect(level(3.2)).toBe("warn");
    expect(level(3.6)).toBe("fail");
  });
});

describe("M8: heat that is guessed from the weight says so", () => {
  it("a Mabuchi RS-540 at its best-efficiency point for half an hour: not a plain failure, and what would change it is said", () => {
    const report = run(bought("mabuchi-rs-540sh-5045", { kind: "spin", torque: 0.031, rpm: 14900, minutes: 30 }), "job");
    // It said, as a fact: "It cannot do the job: the coils get too hot."
    expect(report.verdict).toBe("warn");
    expect((report.headline.vars!.why as Msg).key).toBe("motion.why.heatGuess");
    expect(found(report, "heat")!.text.key).toBe("motion.find.burnsGuess");
    expect(found(report, "volts")!.level).toBe("ok");
  });
  it("the note gives the doubt that is really used: 50 % for a guess, 35 % from a sheet, 30 % for one that is designed here", () => {
    const off = (report: Report) => report.notes.find((note) => note.key === "motion.note.heat")?.vars?.n;
    expect(off(run(bought("mabuchi-rs-540sh-5045"), "job"))).toBe(50);
    expect(off(run(bought("maxon-re-40-148867"), "job"))).toBe(35);
    expect(off(run(emptyDesign("x", "motor"), "job"))).toBe(30);
  });
});

describe("M9: near its top speed a stepper's force is shown as unsure as it is", () => {
  // SOYO SY57STH76-2804A at 30 V. Read from its maker's curve of force at speed: 1.29 N·m at 150 rpm, 0.95 at 420, 0.65 at 675, about 0.2 at 840.
  it.each([[150, 1.29], [420, 0.95], [675, 0.65], [840, 0.2]])("at %d rpm the maker's %f N·m lies within the range", (rpm, sheet) => {
    const gives = row(run(bought("soyo-sy57sth76-2804a", { kind: "spin", torque: sheet, rpm, minutes: 30 }), "job"), "gives")!;
    expect(gives.range![0]).toBeLessThanOrEqual(sheet);
    expect(gives.range![1]).toBeGreaterThanOrEqual(sheet);
  });
  it("at 840 rpm it showed 0.257 to 0.385 N·m, and a job at the maker's 0.2 is too close to call, as the range now says", () => {
    const report = run(bought("soyo-sy57sth76-2804a", { kind: "spin", torque: 0.2, rpm: 840, minutes: 30 }), "job");
    expect(report.verdict).toBe("warn");
    expect(row(report, "gives")!.range![0]).toBeLessThan(0.2);
    expect(report.notes.map((note) => note.key)).toContain("motion.note.stepFast");
  });
});

describe("M10: the point its maker's sheet gives passes", () => {
  it("Mabuchi FA-130 at its best-efficiency point: 0.74 mN·m at 9,710 rpm on 3 V", () => {
    const report = run(bought("mabuchi-fa-130ra-18100", { kind: "spin", torque: 0.00074, rpm: 9710, minutes: 30 }), "job");
    expect(report.verdict).toBe("pass");
    expect(found(report, "volts")!.level).toBe("ok");
  });
  it("maxon RE 40 at its nominal point all day: 177 mN·m at 6,940 rpm on 24 V, 6 A", () => {
    const report = run(bought("maxon-re-40-148867", { kind: "spin", torque: 0.177, rpm: 6940, minutes: 600 }), "job");
    expect(report.verdict).toBe("pass");
    // Its sheet is measured cold. Warm it turns about 2 % slower, and the finding says so.
    expect(found(report, "volts")!.text.key).toBe("motion.find.voltsSheetWarm");
    expect(found(report, "heat")).toMatchObject({ level: "ok", text: { key: "motion.find.heatAllowed" } });
  });
  it("past the sheet it is in doubt again, and twice the current for ten minutes still burns it", () => {
    expect(run(bought("maxon-re-40-148867", { kind: "spin", torque: 0.25, rpm: 6940, minutes: 600 }), "job").verdict).not.toBe("pass");
    const twice = run(bought("maxon-re-40-148867", { kind: "spin", torque: 0.354, rpm: 6000, minutes: 10 }), "job");
    expect(twice.verdict).toBe("fail");
    expect(found(twice, "heat")!.level).toBe("fail");
  });
});

describe("M11 and M12: the test of the most it can give leaves the job out", () => {
  it.each(LIBRARY.filter((item) => item.family === "servo" || item.family === "screw").map((item) => item.id))("%s passes it, with nothing said about the job", (id) => {
    const report = run(bought(id), "most");
    // Every one of these was "warn", for strain or duty in a job that this test does not run.
    expect(report.verdict).toBe("pass");
    expect(report.findings.filter((item) => item.id === "strain" || item.id === "duty")).toEqual([]);
  });
  it("what a stepper holds for hours is told at a speed of its own, not at the job's", () => {
    const at = (rpm: number) => run(bought("soyo-sy57sth76-2804a", { kind: "spin", torque: 0.3, rpm, minutes: 30 }), "most").numbers.find((item) => item.label.key === "motion.num.lastingAt")!;
    expect(at(100).label.vars!.rpm).toEqual(at(800).label.vars!.rpm);
    expect(amount(at(100).value)).toBe(amount(at(800).value));
    expect(row(run(bought("soyo-sy57sth76-2804a"), "most"), "lasting")).toBeUndefined();
  });
});

describe("M13: a rotary solenoid has to turn its own plate", () => {
  it("Ledex 1E, 45°, with nothing on it: 13 ms, not 5", () => {
    const mover = boughtMover(bought("rot-ledex-1e-45").bought)!;
    const { there } = mover.go({ load: 0, mass: 0, way: 45 });
    // By hand: a plate of 0.33 × 42.5 g and a third of the body across is 3.7e-7 kg·m²; 45° with a mean 7.3 mN·m takes 8.9 ms, and the current 5 ms to grow.
    expect(there!).toBeGreaterThan(0.011);
    expect(there!).toBeLessThan(0.02);
  });
});

describe("M14: the engine the page starts with", () => {
  it("passes the test of the most it can give: its rod is of steel, as in every such engine", () => {
    const report = run(emptyDesign("x", "engine"), "most");
    // It failed with "the rod is too weak" (2.3 times what the rod stands).
    expect(report.verdict).toBe("pass");
    expect(found(report, "rod")!.used).toBeLessThan(0.6);
  });
  it("no engine turns less than nothing into useful work", () => {
    const base = emptyDesign("x", "engine");
    // A long thin cylinder made to turn at 20,000 rpm rubs away more than its fuel gives: it showed "−2,873 %" here (bore 8, stroke 400).
    for (const [bore, stroke, bestAt] of [[8, 400, 20000], [68, 177, 20000], [28, 400, 20000], [20, 10, 3600], [60, 60, 3600], [200, 400, 3600]]) for (const test of TESTS) {
      const report = run({ ...base, engine: { ...base.engine, bore, stroke, bestAt } }, test);
      sound(report, `bore ${bore} stroke ${stroke} ${test}`);
      for (const item of report.numbers) if (/useful|power|gives|force/.test(item.label.key)) expect(amount(item.value) ?? 0, `${bore} × ${stroke} ${test} ${item.label.key}`).toBeGreaterThanOrEqual(0);
    }
    const dead = run({ ...base, engine: { ...base.engine, bore: 8, stroke: 400, bestAt: 20000 } }, "most");
    expect(dead.verdict).toBe("fail");
    expect(dead.numbers.find((item) => item.label.key === "motion.num.useful")).toBeUndefined();
  }, 120_000);
});

describe("M7: a diesel's peak pressure is never under what squeezing alone gives", () => {
  it("squeeze 18 without a turbo: 69 bar (it showed 45; squeezing alone is 49.5)", () => {
    const base = emptyDesign("x", "engine");
    const report = run({ ...base, engine: { ...base.engine, fuel: "diesel", squeeze: 18, boost: 0 } }, "most");
    const bar = amount(found(report, "wall")?.text, "bar")!;
    // 1 bar × 18^1.35 = 49.5 bar from squeezing (Heywood, ch. 9), and the burn adds four tenths on top.
    expect(18 ** 1.35).toBeCloseTo(49.5, 1);
    expect(bar).toBeGreaterThan(60);
    expect(bar).toBeLessThan(90);
    expect(bar).toBeCloseTo(18 ** 1.35 * 1.4, 0);
  });
});

describe("M15: a flat motor whose magnets give no field", () => {
  it("is told that it cannot work and why, in every test, with no ∞ anywhere", () => {
    const base = emptyDesign("x", "motor");
    for (const test of TESTS) {
      const report = run({ ...base, motor: { ...base.motor, gap: 200 } }, test);
      expect(report.verdict).toBe("fail");
      expect(report.findings.map((item) => item.text.key)).toEqual(["motion.cannot.noField"]);
      expect(report.headline.key).toBe("motion.head.noWork");
      sound(report, `gap 200 ${test}`);
    }
  });
});

describe("M4: a board motor larger than any board that can be bought says so", () => {
  it("700 mm across", () => {
    const base = emptyDesign("x", "motor");
    // The message names this figure: JLCPCB etches up to 1020 × 600 mm and PCBWay up to 1200 × 600 mm (board/makers).
    expect(LARGEST_BOARD).toBe(600);
    expect(problemOf({ ...base.motor, coils: "board", magnet: "arc", out: 700, hole: 300, magnetOut: 690, magnetHole: 320 })).toBe("motion.cannot.boardSize");
    expect(problemOf({ ...base.motor, coils: "wire", magnet: "arc", out: 700, hole: 300, magnetOut: 690, magnetHole: 320 })).not.toBe("motion.cannot.boardSize");
  });
});
