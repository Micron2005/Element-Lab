import { describe, expect, it } from "vitest";
import { en } from "./i18n/en";
import { es } from "./i18n/es";
import { isSplitPiece, originOf, routesTo } from "./makeElement";
import { realBeam, realResult } from "./nuclearFusion";

describe("M10-12: technetium and promethium are pieces of split uranium, and actinium-225 from radium is the measured figure", () => {
  it("the two are told apart from the elements reactors build up with neutrons", () => {
    expect([43, 61].map(originOf)).toEqual(["reactor", "reactor"]);
    expect([43, 61].every(isSplitPiece)).toBe(true);
    // Neptunium to fermium are built up: uranium takes neutrons and decays upwards.
    expect([93, 94, 95, 96, 97, 98, 99, 100].some(isSplitPiece)).toBe(false);
    const text = { en: en as Record<string, string>, es: es as Record<string, string> };
    expect(text.en["make.head.split"]).toMatch(/uranium splits/);
    expect(text.en["make.head.split"]).not.toMatch(/adding neutrons/);
    expect(text.es["make.head.split"]).toMatch(/partirse el uranio/);
    expect(text.en["make.head.reactor"]).toMatch(/adding neutrons/);
  });
  it("protons on radium-226: 710 mb at 16.8 MeV, two neutrons off (Apostolidis 2005; EXFOR O1236). The model alone read 157 mb", () => {
    const [proton, radium] = [{ z: 1, n: 0 }, { z: 88, n: 138 }];
    const real = realResult(proton, radium)!;
    expect(real.barn).toBe(0.71);
    expect(real.neutrons).toBe(2);
    expect(realBeam(proton, radium)).toBeCloseTo(16.8, 1);
    const route = routesTo(89).find((one) => one.projectile.z === 1 && one.projectile.n === 0 && one.target.z === 88)!;
    expect(route.measured).toBe(true);
    expect(route.barn).toBeCloseTo(0.71, 2);
    expect(route.beamLabMeV).toBeCloseTo(16.8, 1);
    expect([route.made.z, route.made.z + route.made.n]).toEqual([89, 225]);
  });
});
