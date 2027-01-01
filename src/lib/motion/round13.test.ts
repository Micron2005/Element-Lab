import { describe, expect, it } from "vitest";
import { tr } from "../i18n";
import { FORCE_UNITS, TORQUE_UNITS, unitsFor } from "./agrees";
import { FAMILY_NAMES, needsOf } from "./bought";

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
