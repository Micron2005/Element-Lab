import { describe, expect, it } from "vitest";
import { sheetSlip, TORQUE_UNITS } from "./agrees";
import { better, run } from "./better";
import { boughtMover, boughtTurner, cleanBought, FAMILY_NAMES, type Family, fromItem, jobsFor, needsOf } from "./bought";
import { emptyDesign, JOB } from "./doc";
import { LIBRARY } from "./library";
import { stepSheet } from "./step";
import { type Design, type Job, type Msg, type Report, type Test } from "./types";

const TESTS: Test[] = ["job", "most", "jam"];
const TURN = Math.PI / 30;
function part(id: string, job: Partial<Job> = {}, more: Partial<Design["bought"]> = {}): Design {
  const design = { ...emptyDesign("x", "bought"), bought: { ...fromItem(LIBRARY.find((one) => one.id === id)!), ...more } };
  return { ...design, job: { ...JOB, kind: jobsFor(design)[0], ...job } };
}
function typed(family: Family, n: Record<string, number>, job: Partial<Job> = {}): Design {
  const design = { ...emptyDesign("x", "bought"), bought: cleanBought({ family, n }) };
  return { ...design, job: { ...JOB, kind: jobsFor(design)[0], ...job } };
}
const row = (report: Report, id: string) => report.numbers.find((item) => item.label.key === `motion.num.${id}`);
const amount = (text: Msg | undefined, key = "n") => (text?.vars?.[key] as { n: number; u: string } | undefined)?.n;
const changes = (design: Design, test: Test) => { const steps = better(design, test); let step = steps.next(); while (!step.done) step = steps.next(); return step.value; };
const refused = (report: Report) => report.findings[0]?.id === "sheet";

describe("M9-1: a typed sheet that gives out more than goes in is refused, and the unit that mends it is named", () => {
  // Pololu 3042 (N20, 150:1, 6 V): 220 rpm and 0.08 A with nothing to turn, 1.8 kg·cm and 0.75 A held still. 1.8 kg·cm is 0.1765 N·m.
  const sheet = { volts: 6, idleRpm: 220, idleAmps: 0.08, stallAmps: 0.75 };
  it("typed right, 0.1765 N·m, it is tested as before", () => {
    const design = typed("geared", { ...sheet, stallNm: 0.1765 }, { kind: "spin", torque: 0.05, rpm: 100, minutes: 1 });
    expect(sheetSlip(design.bought)).toBeNull();
    expect(run(design, "job").verdict).toBe("pass");
    // The most it gives is under the 4.5 W that 6 V and 0.75 A are.
    expect(amount(run(design, "most").headline, "watts")).toBeLessThan(4.5);
  });
  it("with 1.8 typed where newton metres are asked, no test passes and 0.1765 N·m is offered and re-run", () => {
    const design = typed("geared", { ...sheet, stallNm: 1.8 }, { kind: "spin", torque: 0.5, rpm: 100, minutes: 1 });
    for (const test of TESTS) {
      const report = run(design, test);
      expect(report.verdict, test).toBe("fail");
      expect(report.headline.key, test).toBe("motion.head.sheet");
      expect(report.numbers, test).toEqual([]);
      // 6 V over 0.75 A is 8 Ω; (6 - 0.08 x 8) V at 23.04 rad/s is 0.2326 V·s; times 0.67 A is 0.156 N·m. 1.8 is 11.55 times that.
      expect(amount(report.findings[0].text, "can"), test).toBeCloseTo(0.1559, 3);
      expect(report.findings[0].text.vars!.n, test).toBeCloseTo(11.5, 1);
      const slips = report.findings.filter((item) => item.id.startsWith("slip-") && item.text.key === "motion.sheet.slip");
      // The page keys its list by these: two alike left the hint standing after the sheet was mended.
      expect(new Set(report.findings.map((item) => item.id)).size).toBe(report.findings.length);
      expect(slips.map((item) => item.text.vars!.unit), test).toEqual(["kg·cm"]);
      expect(amount(slips[0].text, "now"), test).toBeCloseTo(0.177, 3);
      const offered = changes(design, test);
      expect(offered.map((one) => one.id), test).toEqual(["slip-stallNm-kg·cm"]);
      expect(offered[0].design.bought.n.stallNm, test).toBeCloseTo(0.177, 3);
      expect(refused(run(offered[0].design, test)), test).toBe(false);
    }
    expect(changes(design, "most")[0].passes).toBe(true);
  });
  it("names ounce inches and millinewton metres the same way", () => {
    // 1.8 kg·cm is 25 oz·in and 176.5 mN·m.
    for (const [says, unit] of [[25, "oz·in"], [176.5, "mN·m"]] as const) {
      const slip = sheetSlip(typed("geared", { ...sheet, stallNm: says }).bought)!;
      expect(slip.slips[0].unit).toBe(unit);
      expect(slip.slips[0].now).toBeCloseTo(0.1765, 2);
    }
  });
  it("a speed in radians a second, or currents in milliamps, are named too", () => {
    // 5000 rpm is 523.6 rad/s.
    const slow = sheetSlip(typed("brushed", { volts: 12, idleRpm: 523.6, idleAmps: 0.2, stallNm: 0.1, stallAmps: 5 }).bought)!;
    expect(slow.slips.map((one) => [one.key, one.unit, one.now])).toEqual([["idleRpm", "rad/s", 5000]]);
    const milli = sheetSlip(typed("brushed", { volts: 12, idleRpm: 5000, idleAmps: 80, stallNm: 0.1, stallAmps: 5000 }).bought)!;
    expect(milli.slips[0].patch).toEqual({ stallAmps: 5, idleAmps: 0.08 });
  });
  it("every other kind of sheet has its own check, with the hand sum", () => {
    // A stepper of 285 g with 1.68 A in 1.65 Ω holds 0.36 N·m, which is 3.67 kg·cm.
    const stepper = sheetSlip(typed("step", { stepDeg: 1.8, gear: 1, amps: 1.68, ohms: 1.65, mH: 3.2, holdNm: 3.67, volts: 24, grams: 285 }).bought)!;
    expect(stepper.slips[0]).toMatchObject({ key: "holdNm", unit: "kg·cm" });
    expect(stepper.slips[0].now).toBeCloseTo(0.36, 2);
    expect(sheetSlip(typed("step", { stepDeg: 1.8, gear: 1, amps: 1.68, ohms: 1.65, mH: 0, holdNm: 3.67, volts: 24, grams: 0 }).bought)!.slips[0].unit).toBe("kg·cm");
    // Inductance typed in henries: the coil would pull a thousandth of what it does.
    expect(sheetSlip(typed("step", { stepDeg: 1.8, gear: 1, amps: 1.68, ohms: 1.65, mH: 0.0032 * 3.2, holdNm: 0.36, volts: 24, grams: 285 }).bought)!.text.key).toBe("motion.sheet.stepCoil");
    // A servo: 11 kg·cm (1.08 N·m) and 0.14 s for 60°. 11 N·m x 7.48 rad/s / 4 = 20.6 W, of the 15 W that 6 V x 2.5 A are.
    const servo = sheetSlip(typed("servo", { volts: 6, stallNm: 11, sec60: 0.14, stallAmps: 2.5, idleAmps: 0.01, angle: 180, grams: 55 }).bought)!;
    expect(amount(servo.text, "out")).toBeCloseTo(20.6, 1);
    expect(servo.slips[0]).toMatchObject({ key: "stallNm", unit: "kg·cm", now: 1.08 });
    // A linear actuator: 1500 N at 300 mm a second would be 450 W out of 12 V x 5 A = 60 W. At 300 mm a minute it is 7.5 W.
    const screw = sheetSlip(typed("screw", { volts: 12, far: 100, pushN: 1500, speedIdle: 600, speedLoad: 300, ampsLoad: 5, ampsIdle: 1 }).bought)!;
    expect(amount(screw.text, "out")).toBeCloseTo(450, 0);
    expect(screw.slips[0]).toMatchObject({ key: "speedLoad", unit: "mm/min", now: 5 });
    // A solenoid of 50 g: 200, 500 and 2000 over 10 mm is 9 J, and iron this heavy does 2.5 J at the very most. In grams it is 0.088 J.
    const solenoid = sheetSlip(typed("solenoid", { volts: 12, ohms: 12, far: 10, farN: 200, midN: 500, nearN: 2000, duty: 100, grams: 50 }).bought)!;
    expect(solenoid.slips[0].patch).toMatchObject({ farN: 1.96, midN: 4.9, nearN: 19.6 });
    // An engine: 110 kW at 6000 rpm is 175 N·m, more than its best of 140 N·m. 110 hp is 82 kW, which is 130.5 N·m.
    const engine = sheetSlip(typed("engine", { cc: 1500, peakNm: 140, peakRpm: 4000, kw: 110, kwRpm: 6000, maxRpm: 6500 }).bought)!;
    expect(amount(engine.text, "at")).toBeCloseTo(175.1, 1);
    // Or its 140 is lb·ft: 190 N·m, of which 175 is 0.92. A horsepower (0.746 kW) and a lb·ft (0.738 of a newton metre) mend it alike and
    // nothing in the sheet tells which, so one of each is named (round 10, M10-7). Before, the two horsepowers took both places.
    expect(engine.slips.map((one) => one.unit).sort()).toEqual(["PS", "lb·ft"]);
    expect(engine.slips.find((one) => one.unit === "lb·ft")!.now).toBeCloseTo(190, 0);
    // 1.5 L typed as 1.5 cc: 111 N·m from 1.5 cc.
    expect(sheetSlip(typed("engine", { cc: 1.5, peakNm: 0, peakRpm: 4000, kw: 70, kwRpm: 6000, maxRpm: 6500 }).bought)!.slips[0]).toMatchObject({ key: "cc", unit: "L", now: 1500 });
    // Muscle wire: Dynalloy gives its 0.25 mm wire 891 grams of pull, 8.74 N.
    expect(sheetSlip(typed("wire", { across: 0.25, long: 250, ohmsM: 18.5, pullN: 891, shrink: 4, amps: 1, cools: 5.5 }).bought)!.slips[0]).toMatchObject({ key: "pullN", unit: "g", now: 8.74 });
    // A holding magnet 30 mm across: 2 tesla on 707 mm² is 1.12 kN, so 10 kN cannot be.
    expect(amount(sheetSlip(typed("magnet", { volts: 12, watts: 5, holdN: 10000, across: 30 }).bought)!.text, "most")).toBeCloseTo(1124, -1);
    // A piezo stack: 800 N x 20 µm is 16 mJ of the 33.8 mJ that 1.5 µF holds at 150 V. With 20000 typed it is 16 J.
    expect(sheetSlip(typed("piezo", { volts: 150, freeUm: 20, blockN: 800, uF: 1.5 }).bought)).toBeNull();
    expect(sheetSlip(typed("piezo", { volts: 150, freeUm: 20000, blockN: 800, uF: 1.5 }).bought)!.slips[0]).toMatchObject({ key: "freeUm", unit: "nm", now: 20 });
    // A car motor: 250 N·m at 12000 rpm is 314 kW at most.
    expect(sheetSlip(typed("car", { kw: 400, peakNm: 250, maxRpm: 12000 }).bought)!.text.key).toBe("motion.sheet.car");
  });
  it("no part of the library is refused", () => {
    expect(LIBRARY.filter((item) => sheetSlip(fromItem(item))).map((item) => item.id)).toEqual([]);
  });
  it("random sheets never give more out than goes in, a useful share over 100 %, or a range the wrong way round", () => {
    let seed = 7;
    const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    const wrong: string[] = [];
    let tested = 0;
    for (const family of FAMILY_NAMES) for (let k = 0; k < 40; k += 1) {
      // Each figure near that of a real sheet: up to 3, 30 or 1000 times off, as rounding and wrong units make them.
      const wide = Math.log([3, 30, 1000][k % 3]);
      const n = Object.fromEntries(Object.entries(needsOf(family)).map(([key, [least, most, start, unknown]]) => [key, unknown === 0 && random() < 0.3 ? 0 : Math.min(most, Math.max(least, (start || Math.sqrt(least * most)) * Math.exp((random() * 2 - 1) * wide)))]));
      const design = typed(family, n);
      for (const kind of jobsFor(design).slice(0, 2)) for (const test of TESTS) {
        const report = run({ ...design, job: { ...design.job, kind } }, test);
        const about = `${family} ${test} ${JSON.stringify(design.bought.n)}`;
        if (new Set(report.findings.map((item) => item.id)).size !== report.findings.length) wrong.push(`${about}: two findings with one id`);
        if (refused(report)) { if (report.verdict !== "fail" || report.numbers.length) wrong.push(`${about}: refused, yet ${report.verdict}`); continue; }
        tested += 1;
        const useful = amount(row(report, "useful")?.value);
        if (useful !== undefined && useful > 100.5) wrong.push(`${about}: useful ${useful}`);
        for (const item of report.numbers) if (item.range && (item.range[0] > item.range[1] || amount(item.value)! < item.range[0] * 0.999 || amount(item.value)! > item.range[1] * 1.001)) wrong.push(`${about}: ${item.label.key} ${amount(item.value)} in ${item.range}`);
        const takes = amount(row(report, "takes")?.value);
        const out = test === "most" ? amount(report.headline, "watts") : amount(row(report, "out")?.value);
        if (takes !== undefined && out !== undefined && out > takes * 1.01) wrong.push(`${about}: ${out} W out of ${takes} W`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(tested).toBeGreaterThan(400);
  });
  it("what a brushed or geared motor gives is never more than volts times amps, anywhere on its curve", () => {
    for (const item of LIBRARY.filter((one) => one.family === "brushed" || one.family === "geared")) {
      const turner = boughtTurner(fromItem(item))!;
      for (let k = 1; k < 40; k += 1) {
        const omega = (turner.top * TURN * k) / 40;
        const torque = turner.most(omega);
        if (torque > 0) expect(torque * omega, `${item.id} at ${k}/40`).toBeLessThanOrEqual(turner.run(torque, omega, 20).takes * 1.001);
      }
    }
  });
});

describe("M9-2: a stepper's force at speed follows its maker's curve at every size", () => {
  const at = (id: string, rpm: number) => { const turner = boughtTurner(fromItem(LIBRARY.find((one) => one.id === id)!))!; return { most: turner.most(rpm * TURN), range: turner.spread!(rpm * TURN) }; };
  it("SOYO SY20STH30-0604A (NEMA 8) at 24 V: 10.3, 9.8 and 8.3 mN·m at 1200, 1500 and 1950 rpm", () => {
    // Read from the curve of force at speed in the maker's sheet (pololu.com/file/0J635), in g·cm at half steps: 105, 100 and 85.
    for (const [rpm, maker] of [[225, 0.0137], [600, 0.0118], [1200, 0.0103], [1500, 0.0098], [1950, 0.0083]]) {
      const { most, range } = at("soyo-sy20sth30-0604a", rpm);
      expect(Math.abs(most / maker - 1), `${rpm} rpm: ${most}`).toBeLessThan(0.15);
      expect(range[0], `${rpm} rpm`).toBeLessThanOrEqual(maker);
      expect(range[1], `${rpm} rpm`).toBeGreaterThanOrEqual(maker);
    }
  });
  it("the two larger ones fit as well as before, and the NEMA 23 near its top speed better", () => {
    // SY42STH38-1684A at 24 V (0J714) and SY57STH76-2804A at 30 V (0J629), read from their curves.
    for (const [rpm, maker] of [[270, 0.24], [450, 0.22], [600, 0.195], [750, 0.185]]) expect(Math.abs(at("soyo-sy42sth38-1684a", rpm).most / maker - 1), `SY42 ${rpm} rpm`).toBeLessThan(0.1);
    for (const [rpm, maker] of [[150, 1.28], [240, 1.15], [315, 1.08], [420, 0.95], [510, 0.8], [675, 0.65]]) expect(Math.abs(at("soyo-sy57sth76-2804a", rpm).most / maker - 1), `SY57 ${rpm} rpm`).toBeLessThan(0.16);
    // At 840 rpm its maker has 0.20 N·m. It was 0.32 here.
    const near = at("soyo-sy57sth76-2804a", 840);
    expect(near.most).toBeGreaterThan(0.17);
    expect(near.most).toBeLessThan(0.25);
    expect(near.range[0]).toBeLessThan(0.2);
    expect(near.range[1]).toBeGreaterThan(0.2);
  });
  it("a stepper with no current driver, whose full current takes the whole supply, loses nothing to a driver at a crawl", () => {
    // 28BYJ-48 (the Kiatronics sheet in library.ts): 0.1 A through 50 Ω is its 5 V. By hand: 34.3 mN·m held, over root two while it
    // runs, nine tenths through its gears: 21.8 mN·m. It was 20.5, and 14.9 at 1.5 turns a minute, a tenth of its top speed. The sheet
    // itself has more than 34.3 mN·m while running at 120 steps a second, which the app does not reach: see the report.
    const hand = (0.0343 / Math.SQRT2) * 0.9;
    const crawl = at("28byj-48-5v", 0.15).most;
    expect(crawl).toBeGreaterThan(hand * 0.985);
    expect(crawl).toBeLessThanOrEqual(hand);
    expect(at("28byj-48-5v", 1.5).most).toBeGreaterThan(hand * 0.95);
    // Its fastest is still the sheet's: 1000 half steps a second, 15 turns a minute.
    expect(boughtTurner(fromItem(LIBRARY.find((one) => one.id === "28byj-48-5v")!))!.top).toBeCloseTo(15, 1);
  });
});

// Round 10 (M10-3): this said 30 %. Twelve more sheets (round10.test.ts) cannot all lie inside 30 % by any rule of frame and length,
// so the rule was set again over all twenty-two and the page states 35 %. The ten here are checked against that.
describe("M9-3: a stepper you make holds what makers publish for its size, within the 35 % the page states", () => {
  // Frame x length in mm, amps, ohms of one coil, holding force in N·m, from each maker's sheet (named beside STRENGTH in step.ts).
  const SHEETS: [string, number, number, number, number, number][] = [
    ["SOYO SY20STH30-0604A", 20, 30, 0.6, 6.5, 0.01765], ["StepperOnline 11HS12-0674S", 28.2, 33, 0.67, 5.6, 0.07], ["StepperOnline 17HS08-1004S", 42.3, 20.5, 1, 3.7, 0.16], ["SOYO SY42STH38-1684A", 42.3, 38, 1.68, 1.65, 0.36],
    ["StepperOnline 17HS19-2004S1", 42.3, 48, 2, 1.4, 0.59], ["StepperOnline 23HS22-2804S", 57.3, 56, 2.8, 0.9, 1.2], ["SOYO SY57STH76-2804A", 56.4, 76, 2.8, 1.13, 1.89], ["StepperOnline 23HS45-4204S", 57.3, 113, 4.2, 0.88, 3.0],
    ["ATO FY86EL400A", 86, 118, 4, 0.97, 8.5], ["StepperOnline 34HS59-5004D", 86, 151.5, 5, 1, 13],
  ];
  it("each of ten sheets lies inside the range shown", () => {
    for (const [name, frame, long, amps, ohms, maker] of SHEETS) {
      const sheet = stepSheet({ ...emptyDesign("x", "step").step, frame, long, amps, ohms, volts: 48, steps: 200 });
      expect(sheet.off, name).toBe(0.35);
      expect(sheet.holdNm * (1 - sheet.off), `${name}: ${sheet.holdNm}`).toBeLessThanOrEqual(maker);
      expect(sheet.holdNm * (1 + sheet.off), `${name}: ${sheet.holdNm}`).toBeGreaterThanOrEqual(maker);
    }
  });
});

describe("M9-4: a jam that the headline says burns is red, and a motor near its rated point still only warns", () => {
  it("a Mabuchi FA-130, a TT gearmotor and a FEETECH FS90R jammed at full power", () => {
    for (const id of ["mabuchi-fa-130ra-18100", "adafruit-3777-tt", "feetech-fs90r"]) {
      const report = run(part(id), "jam");
      expect(report.headline.key, id).toBe("motion.head.jamBurns");
      expect(report.verdict, id).toBe("fail");
      expect(report.findings.find((item) => item.id === "heat")!.level, id).toBe("fail");
    }
  });
  it("whatever the part, the jam headline and the colour agree", () => {
    for (const item of LIBRARY) {
      const report = run(part(item.id), "jam");
      if (report.headline.key === "motion.head.jamBurns") expect(report.verdict, item.id).toBe("fail");
      if (report.headline.key === "motion.head.jamMay") expect(report.verdict, item.id).toBe("warn");
      if (report.headline.key === "motion.head.jamHolds") expect(report.verdict, item.id).toBe("pass");
    }
  });
  it("a Mabuchi RS-540 at its best-efficiency point for half an hour is still close, not a failure", () => {
    expect(run(part("mabuchi-rs-540sh-5045", { kind: "spin", torque: 0.031, rpm: 14900, minutes: 30 }), "job").verdict).toBe("warn");
  });
});

describe("M9-12: a piezo stack with nothing to push reaches the end of its own travel", () => {
  it("at its free travel and no load it gets there; with a load it says the force that is missing", () => {
    const item = LIBRARY.find((one) => one.family === "piezo")!;
    const far = boughtMover(fromItem(item))!.far;
    const free = run(part(item.id, { kind: "push", force: 0, travel: far, moveKg: 0, within: 1 }), "job");
    expect(free.findings.filter((one) => one.level === "fail").map((one) => one.id)).toEqual([]);
    expect(free.verdict).not.toBe("fail");
    const loaded = run(part(item.id, { kind: "push", force: item.n.blockN / 2, travel: far, moveKg: 0, within: 1 }), "job");
    expect(loaded.verdict).toBe("fail");
    expect(amount(loaded.findings.find((one) => one.id === "force")!.text, "need")).toBeCloseTo(item.n.blockN / 2, 3);
  });
});

describe("M9-13: an engine gives its most power at the speed its sheet says", () => {
  it("O.S. 95AX: 2.13 kW at 15,000 rpm, not at its 16,000 rpm limit", () => {
    const report = run(part("eng-os-95ax"), "most");
    expect(amount(report.headline, "rpm")).toBe(15000);
    expect(amount(report.headline, "watts")).toBeCloseTo(2130, 0);
  });
});

describe("M9-16: small things on the page", () => {
  it("a figure past a million of its unit gets the next prefix, not thousands of mega", async () => {
    const { showAmount } = await import("./format");
    // It read "40,374 MV".
    expect(showAmount({ n: 4.0374e10, u: "V" }, "en-US").replace(/\u00a0/g, " ")).toBe("40.4 GV");
    expect(showAmount({ n: 2.5e6, u: "W" }, "en-US").replace(/\u00a0/g, " ")).toBe("2.5 MW");
  });
  it("a stepper says why the current in its coils is not the current from the supply", async () => {
    const { tr } = await import("../i18n");
    const item = LIBRARY.find((one) => one.family === "step")!;
    const design = { ...emptyDesign("x", "bought"), bought: fromItem(item) };
    design.job = { ...design.job, kind: "spin", torque: 0.01, rpm: 300, minutes: 5 } as typeof design.job;
    const report = run(design, "job");
    expect(report.notes.map((note) => note.key)).toContain("motion.note.chopper");
    for (const locale of ["en", "es"] as const) expect(tr(locale, "motion.note.chopper")).toMatch(/supply|alimentación/);
  });
});

describe("M9-1: the form takes a turning force in the unit the sheet gives it in", () => {
  it("1.8 kg·cm is kept as 0.1765 N·m, 25 oz·in as 0.1765 N·m too, and the sheet then agrees with itself", () => {
    // 1 kgf·cm = 9.80665 N x 0.01 m; 1 ozf·in = 0.2780139 N x 0.0254 m.
    expect(1.8 * TORQUE_UNITS["kg·cm"]).toBeCloseTo(0.17652, 5);
    expect(25 * TORQUE_UNITS["oz·in"]).toBeCloseTo(0.17654, 5);
    expect(176.5 * TORQUE_UNITS["mN·m"]).toBeCloseTo(0.1765, 6);
    expect(TORQUE_UNITS["N·m"]).toBe(1);
    const sheet = (stallNm: number) => cleanBought({ family: "geared", n: { volts: 6, idleRpm: 220, idleAmps: 0.08, stallAmps: 0.75, stallNm, grams: 10 } });
    expect(sheetSlip(sheet(1.8 * TORQUE_UNITS["kg·cm"]))).toBeNull();
    expect(sheetSlip(sheet(1.8))).not.toBeNull();
  });
});
