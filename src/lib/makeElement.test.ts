import { describe, expect, it } from "vitest";
import { MEASURED_YIELD, NOT_SEEN } from "./heavyData";
import { answerFor, EXISTS, isGasTarget, routesTo } from "./makeElement";
import { analyzeNucleus } from "./nuclear";
import { beamForBarrier, fuse, measuredHalfLife, realBeam } from "./nuclearFusion";

const peak = (projectile: { z: number; n: number }, target: { z: number; n: number }) => {
  let most = 0;
  for (let k = 0.9; k < 1.3; k += 0.01) most = Math.max(most, fuse(projectile, target, beamForBarrier(projectile, target, k)).crossSectionBarn ?? 0);
  return most;
};
const names = (z: number) => routesTo(z).map(({ projectile, target }) => `${projectile.id}+${target.z}-${target.z + target.n}`);

describe("could I make this element?", () => {
  it("gives what real experiments measured, and the same nucleus", () => {
    for (const [z1, a1, z2, a2, barn, neutrons] of MEASURED_YIELD) {
      const [shot, target] = [{ z: z1, n: a1 - z1 }, { z: z2, n: a2 - z2 }];
      const report = fuse(shot, target, realBeam(shot, target)!);
      expect(report.crossSectionBarn! / barn, `${z1}-${a1} on ${z2}-${a2}`).toBeCloseTo(1, 5);
      expect(report.residue.map(({ z, n }) => [z, n])).toEqual([[z1 + z2, a1 + a2 - z1 - z2 - neutrons]]);
      expect(peak(shot, target) / barn).toBeLessThan(1.01);
    }
  });
  it("stays under what searches that saw nothing allow", () => {
    for (const [z1, a1, z2, a2, barn] of NOT_SEEN) expect(peak({ z: z1, n: a1 - z1 }, { z: z2, n: a2 - z2 }), `${z1}-${a1} on ${z2}-${a2}`).toBeLessThan(barn);
  });
  it("finds the pairs that laboratories really use", () => {
    expect(names(118)[0]).toBe("ca48+98-249");
    expect(names(117)[0]).toBe("ca48+97-249");
    expect(names(110)[0]).toBe("ni64+82-208");
    expect(names(119)[0]).toBe("ti50+97-249");
    expect(names(119).slice(0, 4)).toContain("v51+96-248");
    expect(names(120)[0]).toBe("ti50+98-249");
  });
  it("answers plainly", () => {
    const answer = (z: number) => answerFor(z, routesTo(z)[0]);
    expect([1, 4, 26, 79, 83, 90, 92].map(answer)).toEqual(Array(7).fill("buy"));
    expect([88, 94, 101, 103, 118].map(answer)).toEqual(Array(5).fill("done"));
    expect(answer(130)).toBe("none");
    expect(["reach", "years"]).toContain(answer(119));
  });
  it("every pair adds up, and every way shown gives that element", () => {
    for (let z = 1; z <= 130; z += 1) for (const route of routesTo(z)) {
      expect(route.projectile.z + route.target.z).toBe(z);
      expect(route.made.z).toBe(z);
      expect(route.perDay).toBeGreaterThan(0);
      expect(Number.isNaN(route.lasts)).toBe(false);
    }
  }, 30000);
  it("a nucleus with a loose proton lasts as long as the wall around it holds", () => {
    // Bismuth-185 really lasts 58 millionths of a second.
    const { halfLifeSeconds } = analyzeNucleus(121, 180);
    expect(halfLifeSeconds).toBeGreaterThan(EXISTS);
    expect(analyzeNucleus(6, 1).bound).toBe(false);
    expect(measuredHalfLife(118, 176)).toBe("700 µs");
    expect(measuredHalfLife(92, 146)).toBe("4.46×10^9 years");
  });
});

describe("the route a laboratory would really take", () => {
  it("makes light elements with a small machine, and what is made lasts", () => {
    for (const z of [20, 21, 25, 29, 31, 38, 47, 55, 79]) {
      const [route] = routesTo(z);
      expect([z, route.machine]).toEqual([z, "cyclotron"]);
      expect(route.lasts).toBeGreaterThan(600);
    }
  });
  it("knows which targets are gases", () => {
    expect(isGasTarget({ z: 18, n: 22, supply: "plain" })).toBe(true);
    expect(isGasTarget({ z: 20, n: 24, supply: "plain" })).toBe(false);
  });
});
