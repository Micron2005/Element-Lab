import { describe, expect, it } from "vitest";
import { sheetDoubt, sheetSlip, TORQUE_UNITS } from "./agrees";
import { better, run } from "./better";
import { blank, boughtTurner, cleanBought, fromItem, type Family } from "./bought";
import { emptyDesign, MOTOR, PULL, VOICE } from "./doc";
import { LIBRARY } from "./library";
import { GRADES } from "./motor";
import type { Change, Design, Finding, MotorDesign, Msg, Report, Test } from "./types";
import { en } from "../i18n/en";
import { es } from "../i18n/es";

const TURN = Math.PI / 30;
const KG = TORQUE_UNITS["kg·cm"];
const OZ = TORQUE_UNITS["oz·in"];
const sheet = (family: Family, n: Record<string, number>) => cleanBought({ family, n });
const design = (family: Family, n: Record<string, number>, job: Partial<Design["job"]> = {}): Design => {
  const base = emptyDesign("x", "bought");
  return { ...base, bought: sheet(family, n), job: { ...base.job, ...job } };
};
const tried = (family: Family, n: Record<string, number>, test: Test = "most", job: Partial<Design["job"]> = {}) => run(design(family, n, job), test);
const offers = (one: Design, test: Test): Change[] => { const work = better(one, test); for (;;) { const step = work.next(); if (step.done) return step.value; } };
const why = (report: Report) => (report.headline.vars?.why as Msg | undefined)?.key;
const find = (report: Report, id: string): Finding | undefined => report.findings.find((one) => one.id === id);

/** Two steppers with slow coils, read off their maker's half-step curves (stepperonline, 23HS41-1804S and 34HS46-5004D). */
const S41 = { stepDeg: 1.8, gear: 1, amps: 1.8, ohms: 2.55, mH: 12, holdNm: 2.4, volts: 48, grams: 0 };
const S46 = { stepDeg: 1.8, gear: 1, amps: 5, ohms: 1, mH: 11, holdNm: 8.5, volts: 36, grams: 0 };
const SLOW: [string, Record<string, number>, [number, number][]][] = [
  ["23HS41-1804S at 48 V", S41, [[60, 2.2], [90, 1.6], [120, 1.24], [150, 1.24], [180, 1.12], [210, 1.1], [240, 0.96], [270, 0.76], [300, 0.44]]],
  ["34HS46-5004D at 36 V", S46, [[60, 7.1], [75, 6.9], [90, 6.7], [120, 6.3], [150, 5.7], [180, 5.3], [210, 3.8], [225, 3.2], [240, 2.7], [270, 1.4], [300, 0.6]]],
];

describe("M11-1: steppers with slow coils on a high supply", () => {
  it.each(SLOW)("%s: its maker's curve lies inside the range shown at every speed", (_, n, points) => {
    const turner = boughtTurner(sheet("step", n))!;
    for (const [rpm, maker] of points) {
      const [low, high] = turner.spread!(rpm * TURN);
      expect(maker, `${rpm} rpm, low`).toBeGreaterThanOrEqual(low);
      expect(maker, `${rpm} rpm, high`).toBeLessThanOrEqual(high);
    }
  });
  it("a job its maker's motor does not do is no plain pass: 0.8 N·m at 300 rpm, where the maker has 0.44", () => {
    const report = tried("step", S41, "job", { kind: "spin", gear: 1, torque: 0.8, rpm: 300, minutes: 1 });
    expect(report.verdict).toBe("warn");
    // 48 V is ten times the 4.6 V of its own coils: that is where drivers differ.
    expect(why(report)).toBe("motion.why.driver");
    const found = find(report, "driver")!;
    expect(found).toMatchObject({ level: "warn", text: { key: "motion.find.stepSlow" } });
    const { low, has } = found.text.vars as Record<string, { n: number }>;
    expect(low.n).toBeLessThan(0.44);
    expect(has.n).toBeGreaterThan(0.8);
  });
  it("a job under the lower end passes, and one above the figure fails for its force", () => {
    const low = boughtTurner(sheet("step", S41))!.spread!(300 * TURN)[0];
    const easy = tried("step", S41, "job", { kind: "spin", gear: 1, torque: low * 0.7, rpm: 300, minutes: 1 });
    expect(find(easy, "driver")).toBeUndefined();
    expect(easy.verdict).toBe("pass");
    expect(tried("step", S41, "job", { kind: "spin", gear: 1, torque: 3, rpm: 300, minutes: 1 }).verdict).toBe("fail");
  });
  it("no job between the lower end and the figure passes, for any stepper of the library at any speed", () => {
    for (const item of LIBRARY.filter((one) => one.family === "step")) {
      const base = emptyDesign("x", "bought");
      const bought = fromItem(item);
      const turner = boughtTurner(bought)!;
      for (const part of [0.1, 0.3, 0.5, 0.7]) {
        const rpm = turner.top * part;
        const [low] = turner.spread!(rpm * TURN);
        const has = turner.most(rpm * TURN);
        if (!(has > low * 1.05)) continue;
        for (const share of [0.1, 0.5, 0.9]) {
          const torque = low + (has - low) * share;
          const report = run({ ...base, bought, job: { ...base.job, kind: "spin", gear: 1, torque, rpm, minutes: 0.1 } }, "job");
          // What the page asks of the shaft adds nothing to a plain turning job.
          expect(report.verdict, `${item.id} ${rpm.toFixed(0)} rpm ${torque.toFixed(4)} of ${low.toFixed(4)} to ${has.toFixed(4)}`).not.toBe("pass");
        }
      }
    }
  });
  it("the page draws that range and not a plain fifth either way, and is quick about it", () => {
    const report = tried("step", S41);
    const at = report.band!.reduce((x, y) => (Math.abs(y.rpm - 300) < Math.abs(x.rpm - 300) ? y : x));
    expect(at.low).toBeLessThan(0.6);
    expect(at.high).toBeGreaterThan(1.35);
    const start = performance.now();
    for (let k = 0; k < 20; k += 1) tried("step", S41);
    expect((performance.now() - start) / 20).toBeLessThan(60);
    // Other motors have no range of their own.
    expect(tried("brushed", blank("brushed").n).band).toBeUndefined();
  });
  it("M11-8: it says that steppers shake and can stall at some speeds, and that small steps add no force", () => {
    expect(tried("step", S41).notes.map((one) => one.key)).toEqual(expect.arrayContaining(["motion.note.stepBand", "motion.note.stepSlow"]));
    // Quick coils: nothing about slow ones.
    const quick = tried("step", { stepDeg: 1.8, gear: 1, amps: 4.2, ohms: 0.88, mH: 3.8, holdNm: 3, volts: 12, grams: 0 }).notes.map((one) => one.key);
    expect(quick).toContain("motion.note.stepBand");
    expect(quick).not.toContain("motion.note.stepSlow");
    expect((en as Record<string, string>)["motion.note.stepBand"]).toMatch(/microstepping.*no force/);
  });
});

const S3003 = { volts: 4.8, stallNm: 3.2 * KG, sec60: 0.23, stallAmps: 0, idleAmps: 0, angle: 180, grams: 37 };
/** Real strong servos, by their makers' sheets (from memory, but for the DS3235 of the library). */
const STRONG: [string, Record<string, number>][] = [
  ["HS-645MG", { volts: 6, stallNm: 9.6 * KG, sec60: 0.2, stallAmps: 2, idleAmps: 0.009, angle: 180, grams: 55 }],
  ["SC-1256TG", { volts: 6, stallNm: 20 * KG, sec60: 0.15, stallAmps: 3.2, idleAmps: 0.005, angle: 120, grams: 52.4 }],
  ["MG90S", { volts: 4.8, stallNm: 1.8 * KG, sec60: 0.1, stallAmps: 0.7, idleAmps: 0.006, angle: 180, grams: 13.4 }],
  ["S3003", S3003],
  ["S3003 with its current", { ...S3003, stallAmps: 0.8 }],
];

describe("M11-2: a servo's force left in the wrong unit", () => {
  it("S3003 with 3.2 kg·cm typed as 3.2 N·m and its 0.8 A is refused: 3.64 W out, where 4.8 V x 0.8 A / 4 = 0.96 W is the most", () => {
    // 3.2 N·m x (60° / 0.23 s = 4.55 rad/s) / 4 = 3.64 W: 3.8 times what its motor can give.
    const slip = sheetSlip(sheet("servo", { ...S3003, stallNm: 3.2, stallAmps: 0.8 }))!;
    expect(slip.text.key).toBe("motion.sheet.servo");
    expect((slip.text.vars!.can as { n: number }).n).toBeCloseTo(0.96, 6);
    expect((slip.text.vars!.out as { n: number }).n).toBeCloseTo(3.64, 2);
    expect(slip.slips.map((one) => one.unit)).toContain("kg·cm");
    expect(slip.slips.find((one) => one.unit === "kg·cm")!.now).toBeCloseTo(0.314, 3);
  });
  it("without a current it is tested, but never as a plain pass: 86 N·m for each kg, and the right unit is offered and mends it", () => {
    const wrong = { ...S3003, stallNm: 3.2 };
    expect(sheetSlip(sheet("servo", wrong))).toBeNull();
    const report = tried("servo", wrong);
    expect(report.verdict).toBe("warn");
    expect(report.headline.key).toBe("motion.head.unit");
    expect(report.findings[0]).toMatchObject({ id: "unit", level: "warn", text: { key: "motion.doubt.servo" } });
    expect((report.findings[0].text.vars!.each as { n: number }).n).toBeCloseTo(86.5, 1);
    for (const test of ["most", "job"] as const) {
      const change = offers(design("servo", wrong), test).find((one) => one.id === "slip-stallNm-kg·cm")!;
      expect(change, test).toBeDefined();
      expect(change.design.bought.n.stallNm).toBeCloseTo(0.314, 3);
      expect(run(change.design, test).findings.find((one) => one.id === "unit")).toBeUndefined();
    }
  });
  it("44.4 oz·in typed while the form stood on kg·cm (4.36 N·m) is caught both ways, and oz·in is offered", () => {
    const typed = ((3.2 * KG) / OZ) * KG;
    expect(typed).toBeCloseTo(4.36, 2);
    const refused = sheetSlip(sheet("servo", { ...S3003, stallNm: typed, stallAmps: 0.8 }))!;
    expect(refused.slips.find((one) => one.unit === "oz·in")!.now).toBeCloseTo(0.314, 3);
    const doubt = sheetDoubt(sheet("servo", { ...S3003, stallNm: typed }))!;
    expect(doubt.slips.find((one) => one.unit === "oz·in")!.now).toBeCloseTo(0.314, 3);
  });
  it("beyond anything made it is still refused, and no unit's line comes twice", () => {
    const slip = sheetSlip(sheet("servo", { ...S3003, stallNm: 6 }))!;
    expect(slip.text.key).toBe("motion.sheet.servoForce");
    expect(new Set(slip.slips.map((one) => one.id)).size).toBe(slip.slips.length);
  });
  it.each(STRONG)("%s, a real one, is taken with no caution", (_, n) => {
    expect(sheetSlip(sheet("servo", n))).toBeNull();
    expect(sheetDoubt(sheet("servo", n))).toBeNull();
  });
  it("every part of the library is taken with no caution", () => {
    for (const item of LIBRARY) {
      expect(sheetSlip(fromItem(item)), item.id).toBeNull();
      expect(sheetDoubt(fromItem(item)), item.id).toBeNull();
    }
  });
});

describe("M11-3: slips that went through without a word", () => {
  const emax = { kv: 935, ohms: 0.18, idleAmps: 0.4, volts: 11.1, maxAmps: 15, contAmps: 0, grams: 55 };
  it("a brushless motor's Kv given in radians a second for each volt: 97.9, and 935 is offered", () => {
    const doubt = sheetDoubt(sheet("brushless", { ...emax, kv: 935 / (30 / Math.PI) }))!;
    expect(doubt.text.key).toBe("motion.doubt.kv");
    expect(doubt.slips[0]).toMatchObject({ key: "kv", unit: "rad/s/V" });
    expect(doubt.slips[0].now).toBeCloseTo(935, -1);
    expect(sheetDoubt(sheet("brushless", emax))).toBeNull();
  });
  it("a servo's speed given in degrees a second (300) or turns a minute (50): 0.2 s for 60° is offered", () => {
    for (const [typed, unit] of [[300, "°/s"], [50, "rpm"]] as const) {
      const doubt = sheetDoubt(sheet("servo", { ...STRONG[0][1], sec60: typed }))!;
      expect(doubt.text.key, unit).toBe("motion.doubt.sec60");
      expect(doubt.slips.find((one) => one.unit === unit)!.now, unit).toBeCloseTo(0.2, 6);
    }
  });
  // Progressive PA-14, 150 lb, 12 V: 667 N at 10 mm/s with 5 A. 6.67 W of push from 60 W: 11 %.
  const pa14 = { volts: 12, far: 101.6, pushN: 667, locksN: 667, speedIdle: 15, speedLoad: 10, ampsLoad: 5, ampsIdle: 1, duty: 25, grams: 1130 };
  it.each([
    ["pounds as newtons", { pushN: 150, locksN: 150 }, "lb", 667],
    ["kilograms as newtons", { pushN: 68, locksN: 68 }, "kg", 667],
    ["milliamps as amps", { ampsLoad: 5000, ampsIdle: 1000 }, "mA", 5],
  ] as const)("a screw actuator with %s", (_, patch, unit, now) => {
    const doubt = sheetDoubt(sheet("screw", { ...pa14, ...patch }))!;
    expect(doubt.text.key).toBe("motion.doubt.screw");
    const slip = doubt.slips.find((one) => one.unit === unit)!;
    expect(slip.now / now).toBeCloseTo(1, 2);
    // Both figures in that unit are mended together, and the mended sheet is in doubt no more.
    expect(sheetDoubt(sheet("screw", { ...pa14, ...patch, ...slip.patch }))).toBeNull();
    expect(slip.patch).not.toHaveProperty("grams");
    expect(tried("screw", { ...pa14, ...patch }).verdict).toBe("warn");
  });
  it("the real one is taken", () => { expect(sheetDoubt(sheet("screw", pa14))).toBeNull(); });
});

describe("M11-4: no field is shown above the strength of the magnet that makes it", () => {
  it("the flat motor and the voice coil, each grade", () => {
    expect([GRADES.N35.br, GRADES.N42.br, GRADES.N52.br]).toEqual([1.19, 1.3, 1.45]);
    let seen = 0;
    for (const grade of ["N35", "N42", "N52"] as const) {
      const flat = emptyDesign("x", "motor");
      const voice = emptyDesign("x", "pull");
      const round = emptyDesign("x", "round");
      for (const one of [
        { ...flat, motor: { ...MOTOR, grade } }, { ...flat, motor: { ...MOTOR, coils: "board", gap: 0.1, grade } as MotorDesign },
        { ...voice, pull: { ...VOICE, grade } }, { ...round, round: { ...round.round, grade } },
      ]) for (const row of run(one, "most").numbers) {
        if (!row.range || !["motion.num.tesla", "motion.num.peak", "motion.num.gapTesla"].includes(row.label.key)) continue;
        seen += 1;
        expect(row.range[1], `${grade} ${one.kind} ${row.label.key}`).toBeLessThanOrEqual(Math.max(GRADES[grade].br, (row.value.vars!.n as { n: number }).n) + 1e-9);
        expect(row.range[0]).toBeLessThan(row.range[1]);
      }
    }
    expect(seen).toBeGreaterThan(8);
  });
});

describe("M11-5: which amps a brushless motor's sheet counts", () => {
  const item = (id: string) => fromItem(LIBRARY.find((one) => one.id === id)!);
  const most = (bought: ReturnType<typeof item>) => boughtTurner(bought)!.most(0);
  it("T-Motor F60 Pro IV 1750 Kv, sold by its 39 A from the battery: 9.549 / 1750 x (39 - 1.2) = 206 mN·m (it said 178)", () => {
    expect(most(item("tmotor-f60-pro-iv-1750"))).toBeCloseTo((30 / Math.PI / 1750) * (39 - 1.2), 4);
    expect(tried("brushless", item("tmotor-f60-pro-iv-1750").n).notes.map((one) => one.key)).toContain("motion.note.kvBattery");
  });
  it("ODrive's D6374 is sold by the peak in each wire, and keeps its sheet's 4.96 N·m at 90 A", () => {
    expect(most(item("odrive-d6374-150kv"))).toBeCloseTo((30 / Math.PI / 150) * (Math.sqrt(3) / 2) * 90, 3);
    expect(most(item("odrive-d6374-150kv"))).toBeCloseTo(4.96, 1);
  });
  it("the same sheet read the other way gives √3/2 as much before what it loses by itself", () => {
    const n = { ...item("tmotor-f60-pro-iv-1750").n };
    const wires = most(sheet("brushless", { ...n, wireAmps: 1 }));
    const rub = (30 / Math.PI / 1750) * 1.2;
    expect((wires + rub) / (most(sheet("brushless", { ...n, wireAmps: 0 })) + rub)).toBeCloseTo(Math.sqrt(3) / 2, 4);
  });
  it("designs saved before the page asked are read as the library has them, and typed ones by whether they have a lasting current", () => {
    for (const [id, wires] of [["tmotor-f60-pro-iv-1750", 0], ["odrive-d6374-150kv", 1], ["odrive-botwheel", 1], ["iflight-gm4108h-120t", 1]] as const) {
      const { n, ...rest } = item(id);
      expect(cleanBought({ ...rest, n: Object.fromEntries(Object.entries(n).filter(([key]) => key !== "wireAmps")) }).n.wireAmps, id).toBe(wires);
    }
    const typed = { kv: 150, ohms: 0.078, volts: 48, maxAmps: 90, idleAmps: 1, grams: 890 };
    expect(cleanBought({ family: "brushless", n: { ...typed, contAmps: 50 } }).n.wireAmps).toBe(1);
    expect(cleanBought({ family: "brushless", n: { ...typed, contAmps: 0 } }).n.wireAmps).toBe(0);
    expect(cleanBought({ family: "brushless", n: { ...typed, contAmps: 50, wireAmps: 0 } }).n.wireAmps).toBe(0);
  });
});

describe("M11-6: a peak that lasts less than a second says so", () => {
  it("a solenoid of 12 turns on 12 V and a flat motor with one turn: a caution with its time, and no plain pass", () => {
    const pull = emptyDesign("x", "pull");
    const coil = run({ ...pull, pull: { ...PULL, turns: 12 } }, "most");
    expect(find(coil, "brief")).toMatchObject({ level: "warn", text: { key: "motion.find.brief" } });
    expect(coil.verdict).not.toBe("pass");
    const flat = emptyDesign("x", "motor");
    const motor = run({ ...flat, motor: { ...MOTOR, turns: 1, limit: 0 } }, "most");
    expect(find(motor, "brief")).toBeDefined();
    expect(motor.verdict).not.toBe("pass");
  });
  it("the parts the page starts with last longer, and say nothing", () => {
    for (const kind of ["motor", "round", "step", "pull", "swing"] as const) expect(find(run(emptyDesign("x", kind), "most"), "brief"), kind).toBeUndefined();
  });
});

describe("M11-7: too weak comes before slipping back", () => {
  it("60 N on an actuator that pushes 42 and holds 22 without power: 'not strong enough' leads, and the slipping is still told", () => {
    const l12 = LIBRARY.find((one) => one.id === "actuonix-l12-50-100-12")!;
    const base = emptyDesign("x", "bought");
    // One slow stroke a minute, so that neither its time nor its rest is what fails.
    const slow = { moveKg: 0, travel: 20, within: 30, often: 0.5, keep: 2, minutes: 1 };
    const report = run({ ...base, bought: fromItem(l12), job: { ...base.job, kind: "push", ...slow, force: 60 } }, "job");
    expect(report.verdict).toBe("fail");
    expect(find(report, "force")!.level).toBe("fail");
    expect(find(report, "locks")!.level).toBe("fail");
    expect(find(report, "locks")!.used!).toBeGreaterThan(find(report, "force")!.used!);
    expect(why(report)).toBe("motion.why.force");
    // 30 N it can push: then the slipping leads as before.
    expect(why(run({ ...base, bought: fromItem(l12), job: { ...base.job, kind: "push", ...slow, force: 30 } }, "job"))).toBe("motion.why.locks");
  });
});

describe("M11-8: what the pages do not work out is said on them, in both languages", () => {
  it("servo pulses, drivers that hold with less current; four-bar links and ratchets", () => {
    for (const text of [en, es] as Record<string, string>[]) {
      for (const id of ["motion.notHere.pulse", "motion.notHere.pullIn", "machine.notHere.fourBar"]) expect(text[id], id).toBeTruthy();
      expect(text["motion.note.servo"]).toMatch(/90/);
    }
  });
});
