import { describe, expect, it } from "vitest";
import { tr } from "../i18n";
import { FORCE_UNITS, TORQUE_UNITS, unitsFor } from "./agrees";
import { boughtTurner, cleanBought, FAMILY_NAMES, needsOf } from "./bought";
import { startOf } from "./doc";
import { tryTurner } from "./turner";

describe("every force on a data sheet can be typed in the sheet's own unit (M11-10)", () => {
  it("knows the units: the weight of a pound is 4.448 N, of a kilogram 9.807 N, and 16 ounces are a pound", () => {
    expect(FORCE_UNITS.lbf).toBeCloseTo(0.45359237 * 9.80665, 5);
    expect(FORCE_UNITS.kgf).toBe(9.80665);
    expect(16 * FORCE_UNITS.ozf).toBeCloseTo(FORCE_UNITS.lbf, 5);
    expect(unitsFor("pushN")?.units).toBe(FORCE_UNITS);
    expect(unitsFor("holdNm")?.units).toBe(TORQUE_UNITS);
    expect(unitsFor("volts")).toBeNull();
  });
  it("and every force box names its unit, so the name can follow the choice", () => {
    for (const family of FAMILY_NAMES) for (const key of Object.keys(needsOf(family))) {
      const force = unitsFor(key);
      if (force) for (const locale of ["en", "es"] as const) expect(tr(locale, `motion.bought.${key}` as Parameters<typeof tr>[1]), `${family} ${key}`).toMatch(/\((N·m|newtons)\)/);
    }
  });
});

describe("a job inside the range shown is no plain no (M11-9)", () => {
  // StepperOnline's 17HS13-0404S on 24 V: its maker shows 0.040 N·m at 900 rpm. The sums have nothing left there, and the page said it could not do it.
  const turner = boughtTurner(cleanBought({ family: "step", supply: 24, n: { stepDeg: 1.8, gear: 1, grams: 0, amps: 0.4, ohms: 30, mH: 37, holdNm: 0.26 } }))!;
  const asked = (torque: number, rpm: number) => { const { job } = startOf("round", "motor"); return tryTurner(turner, { job: { ...job, kind: "spin", torque, rpm, minutes: 1 } }, "job"); };
  it("0.03 N·m at 900 rpm is close, 0.2 is a no, and 0.03 at 100 rpm a yes", () => {
    expect(turner.spread!(900 * Math.PI / 30)[1]).toBeGreaterThan(0.04);
    expect(asked(0.03, 900).verdict).toBe("warn");
    expect(asked(0.2, 900).verdict).toBe("fail");
    expect(asked(0.03, 100).verdict).toBe("pass");
  });
});
