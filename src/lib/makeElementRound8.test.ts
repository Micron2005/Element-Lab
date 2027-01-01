import { describe, expect, it } from "vitest";
import { KEPT_UNDER, keptUnder, routesTo } from "./makeElement";
import { analyzeNucleus } from "./nuclear";
import { beamForBarrier, fuse } from "./nuclearFusion";

describe("M18: astatine is made the way laboratories make it", () => {
  const [helium, bismuth] = [{ z: 2, n: 2 }, { z: 83, n: 126 }];
  it("helium on bismuth-209 at no more than 29 MeV, which gives astatine-211", () => {
    const [first] = routesTo(85);
    expect([first.projectile.id, first.target.z, first.target.z + first.target.n]).toEqual(["he4", 83, 209]);
    // It chose 42.3 MeV, where the most atoms come: astatine-210, which turns into polonium-210 (138 days, a strong poison).
    expect(first.beamLabMeV).toBeLessThanOrEqual(29);
    expect(first.beamLabMeV).toBeGreaterThanOrEqual(28);
    expect([first.made.z, first.made.z + first.made.n]).toEqual([85, 211]);
    expect(first.keptUnder).toBe(29);
  });
  it("the model agrees with why: under 29 MeV two neutrons leave, well above it three", () => {
    const made = (beam: number) => fuse(helium, bismuth, beam).residue[0];
    expect(made(28).z + made(28).n).toBe(211);
    expect(made(29).z + made(29).n).toBe(211);
    expect(made(42.3).z + made(42.3).n).toBe(210);
    expect(beamForBarrier(helium, bismuth, 1)).toBeLessThan(29);
  });
  it("no other pair is held back", () => {
    expect(KEPT_UNDER).toHaveLength(1);
    expect(keptUnder(helium, { z: 82, n: 126 })).toBeUndefined();
    for (const z of [43, 61, 84, 93]) expect(routesTo(z).every((route) => route.keptUnder === undefined), String(z)).toBe(true);
  });
});

describe("M19: a nucleus that cannot be still gets an answer", () => {
  it("fewer protons or neutrons than none, or a number that is none, read as the nearest there can be", () => {
    // Each of the first two threw "Cannot read properties of undefined".
    for (const [z, n] of [[-1, 2], [NaN, 2], [2, NaN], [3, -1], [Infinity, 1], [1.4, 2.6], [-5, -5]]) {
      const report = analyzeNucleus(z, n);
      expect(Number.isInteger(report.z) && report.z >= 0, `${z}, ${n}`).toBe(true);
      expect(Number.isInteger(report.n) && report.n >= 0, `${z}, ${n}`).toBe(true);
      expect(report.a).toBe(report.z + report.n);
    }
    expect(analyzeNucleus(-1, 2)).toEqual(analyzeNucleus(0, 2));
    expect(analyzeNucleus(1.4, 2.6)).toEqual(analyzeNucleus(1, 3));
  });
  it("and what the page does send is answered as before", () => {
    const helium = analyzeNucleus(2, 2);
    expect([helium.symbol, helium.a, helium.halfLifeSeconds]).toEqual(["He", 4, Infinity]);
    expect(helium.bindingMeV).toBeCloseTo(28.2956, 3);
  });
});
