import { describe, expect, it } from "vitest";
import {
  beamForBarrier,
  fmtCrossSection,
  fmtOneIn,
  fuse,
  FUSION_RECIPES,
  measuredHalfLife,
  oneInPhrase,
  recipeBeam,
  PROJECTILES,
} from "./nuclearFusion";
import { tr } from "./i18n";
import { bestBinding } from "./nuclear";

function projectile(id: string) {
  const found = PROJECTILES.find((item) => item.id === id);
  if (!found) throw new Error(`Missing projectile ${id}`);
  return found;
}

function recipeRun(id: string) {
  const recipe = FUSION_RECIPES.find((item) => item.id === id);
  if (!recipe) throw new Error(`Missing recipe ${id}`);
  const shot = projectile(recipe.projectileId);
  const beamLabMeV = recipeBeam(recipe, shot);
  return { recipe, shot, beamLabMeV, report: fuse(shot, recipe.target, beamLabMeV) };
}

describe("nuclear fusion model", () => {
  it("uses measured bindings for light nuclei and falls back to the liquid-drop model", () => {
    expect(bestBinding(2, 2)).toBeCloseTo(28.2957, 3);
    expect(bestBinding(0, 1)).toBe(0);
    expect(bestBinding(1, 0)).toBeCloseTo(0, 3);
    expect(bestBinding(12, 14)).toBeGreaterThan(0);
  });

  it("reports the D-T fusion recipe", () => {
    const { report } = recipeRun("dt");
    expect(report.residue.map(({ z, n }) => [z, n])).toEqual([[2, 2]]);
    expect(report.emitted).toContainEqual({ type: "n", count: 1 });
    expect(report.energyReleasedMeV).toBeCloseTo(17.59, 2);
    expect(report.light).toBe(true);
    expect(report.chancePerCollision).toBeGreaterThan(0.01);
    expect(report.chancePerCollision).toBeLessThan(0.5);
    expect(report.dominant).toBe("bounce");
    expect(report.steps.map((step) => step.kind)).toEqual([
      "bounce",
      "fusion",
      "evaporation",
    ]);
  });

  it("models Cockcroft and Walton's two-alpha reaction", () => {
    const { report } = recipeRun("pli");
    expect(report.residue.map(({ z, n }) => [z, n])).toEqual([
      [2, 2],
      [2, 2],
    ]);
    expect(report.energyReleasedMeV).toBeCloseTo(17.35, 2);
  });

  it("follows the easier D-D branch to tritium and a proton", () => {
    const { report } = recipeRun("dd");
    expect(report.residue.map(({ z, n }) => [z, n])).toEqual([[1, 2]]);
    expect(measuredHalfLife(1, 2)).toBe("12.3 years");
    expect(report.steps.at(-1)?.halfLife).toBe("12.3 years");
    expect(report.emitted).toContainEqual({ type: "p", count: 1 });
    expect(report.energyReleasedMeV).toBeCloseTo(4.03, 2);
    expect(report.notes.join(" ")).not.toContain("falls apart instantly");
  });

  it("uses the measured stable half-life for helium-4", () => {
    const { report } = recipeRun("dt");
    expect(measuredHalfLife(2, 2)).toBe("stable");
    expect(report.steps.at(-1)?.halfLife).toBe("stable");
  });

  it("predicts the Oganesson recipe within the specified heavy-ion bounds", () => {
    const { beamLabMeV, report } = recipeRun("oganesson");
    expect(report.barrierMeV).toBeGreaterThan(195);
    expect(report.barrierMeV).toBeLessThan(212);
    expect(beamLabMeV).toBeGreaterThan(245);
    expect(beamLabMeV).toBeLessThan(265);
    expect(report.reaction).toContain("Og-297*");
    expect(report.emitted.find(({ type }) => type === "n")?.count).toBeGreaterThanOrEqual(3);
    expect(report.emitted.find(({ type }) => type === "n")?.count).toBeLessThanOrEqual(5);
    expect(report.dominant).toBe("quasi-fission");
    expect(report.crossSectionBarn).toBeGreaterThan(1e-15);
    expect(report.crossSectionBarn).toBeLessThan(1e-9);
    expect(report.residue[0].z).toBe(118);
  });

  it("reports no residue or energy release for a sub-barrier Ca-48 + Cf-249 shot", () => {
    const report = fuse(projectile("ca48"), { z: 98, n: 151 }, 150);
    expect(report.dominant).toBe("bounce");
    expect(report.crossSectionBarn).toBeLessThan(1e-20);
    expect(report.energyReleasedMeV).toBe(0);
    expect(report.residue).toEqual([]);
  });

  it("makes very low-energy D-T collisions overwhelmingly bounce", () => {
    const report = fuse(projectile("d"), { z: 1, n: 2 }, 0.001);
    expect(report.dominant).toBe("bounce");
    expect(report.chancePerCollision).toBeLessThan(1e-4);
  });

  it("does not provide a success path for a supercritical compound nucleus", () => {
    const report = fuse(projectile("zn70"), { z: 170, n: 300 }, 1000);
    expect(report.successPossible).toBe(false);
    expect(report.dominant).toBe("fusion-fission");
  });

  it("labels element 120 as a prediction", () => {
    const { report } = recipeRun("e120");
    expect(report.residue[0].z).toBe(120);
    expect(report.notes.join(" ")).toContain("prediction, not a discovery");
  });

  it("solves the lab beam energy needed for a chosen barrier factor", () => {
    const shot = projectile("ca48");
    const target = { z: 98, n: 151 };
    const beamLabMeV = beamForBarrier(shot, target, 1.03);
    const report = fuse(shot, target, beamLabMeV);
    expect(report.ecmMeV / report.barrierMeV).toBeCloseTo(1.03, 10);
  });

  it("formats cross sections across the supported units", () => {
    expect(fmtCrossSection(2.4)).toBe("2.4 b");
    expect(fmtCrossSection(1e-3)).toBe("1 mb");
    expect(fmtCrossSection(1e-6)).toBe("1 µb");
    expect(fmtCrossSection(1e-9)).toBe("1 nb");
    expect(fmtCrossSection(1e-12)).toBe("1 pb");
    expect(fmtCrossSection(1e-15)).toBe("1 fb");
    expect(fmtCrossSection(0.99e-15)).toBe("< 1 fb");
    expect(fmtCrossSection(0)).toBe("< 1 fb");
  });

  it("formats one-in odds and handles edge probabilities", () => {
    expect(fmtOneIn(1 / 3)).toBe("1 in 3");
    expect(fmtOneIn(1 / 2400)).toBe("1 in 2,400");
    expect(fmtOneIn(1e-12)).toBe("1 in 10^12");
    expect(fmtOneIn(0.5)).toBe("most hits");
    expect(fmtOneIn(0)).toBe("never");
    expect(fmtOneIn(-0.1)).toBe("never");
  });

  it("formats common and very rare odds without duplicating either locale's prefix", () => {
    expect(fmtOneIn(1 / 12, "en")).toBe("1 in 12");
    expect(fmtOneIn(1 / 12, "es")).toBe("1 de cada 12");
    expect(oneInPhrase(1 / 12, "en")).toBe("12");
    expect(oneInPhrase(1 / 12, "es")).toBe("12");

    expect(fmtOneIn(1 / 3.3e12, "en")).toBe("1 in 3.3×10^12");
    expect(fmtOneIn(1 / 3.3e12, "es")).toBe("1 de cada 3,3×10^12");
    expect(oneInPhrase(1 / 3.3e12, "en")).toBe("3.3×10^12");
    expect(oneInPhrase(1 / 3.3e12, "es")).toBe("3,3×10^12");
  });

  it("uses one localized prefix for fusion probabilities", () => {
    const products = "H-3 + p";
    expect(tr("es", "fusion.successCaption", {
      odds: oneInPhrase(1 / 18, "es"),
      products,
    })).toBe("1 impacto de cada 18: H-3 + p.");
    expect(tr("en", "fusion.successCaption", {
      odds: oneInPhrase(1 / 18, "en"),
      products,
    })).toBe("1 hit in 18: H-3 + p.");
  });

  it("gives what really comes out of light pairs", () => {
    const out = (p: [number, number], t: [number, number], mev: number) => {
      const report = fuse({ z: p[0], n: p[1] }, { z: t[0], n: t[1] }, mev);
      return { pieces: report.residue.map(({ z, n }) => `${z},${n}`).sort(), loose: Object.fromEntries(report.emitted.map(({ type, count }) => [type, count])), energy: report.energyReleasedMeV, works: report.successPossible, report };
    };
    // Two protons cannot hold, and helium or oxygen let a proton go again or keep it only with a gamma ray.
    expect(out([1, 0], [1, 0], 1).works).toBe(false);
    expect(out([1, 0], [1, 0], 1).report.notes.join(" ")).toContain("Sun");
    expect(out([1, 0], [2, 2], 5).works).toBe(false);
    expect(out([1, 0], [8, 8], 5)).toMatchObject({ pieces: ["9,8"], loose: { gamma: 1 } });
    expect(out([1, 0], [8, 8], 5).energy).toBeCloseTo(0.6, 1);
    const dHe3 = out([1, 1], [2, 1], 0.5);
    expect(dHe3).toMatchObject({ pieces: ["2,2"], loose: { p: 1 } });
    expect(dHe3.energy).toBeCloseTo(18.35, 1);
    const he3 = out([2, 1], [2, 1], 1);
    expect(he3).toMatchObject({ pieces: ["2,2"], loose: { p: 2 } });
    expect(he3.energy).toBeCloseTo(12.86, 1);
    // Boron and a proton: three alphas. Rutherford's nitrogen and alpha: oxygen-17 and a proton. Chadwick's beryllium: a neutron.
    expect(out([1, 0], [5, 6], 0.7).pieces).toEqual(["2,2", "2,2", "2,2"]);
    expect(out([1, 0], [5, 6], 0.7).energy).toBeCloseTo(8.68, 1);
    expect(out([2, 2], [7, 7], 7)).toMatchObject({ pieces: ["8,9"], loose: { p: 1 } });
    expect(out([2, 2], [4, 5], 5)).toMatchObject({ pieces: ["6,6"], loose: { n: 1 } });
    expect(out([2, 2], [6, 6], 3)).toMatchObject({ pieces: ["8,8"], loose: { gamma: 1 } });
  });

  it.each([
    // Carbon and oxygen burning in stars, copper, a tracer for scans, and the helium that makes astatine.
    [[6, 6], [6, 6], 18, ["10,10", "2,2"], {}, 4.62], [[8, 8], [8, 8], 20, ["15,16"], { p: 1 }, 7.68], [[2, 2], [13, 14], 7, ["14,16"], { p: 1 }, 2.37],
    [[1, 0], [29, 34], 8, ["30,33"], { n: 1 }, -4.15], [[1, 0], [28, 36], 11, ["29,35"], { n: 1 }, -2.46], [[1, 0], [42, 58], 20, ["43,56"], { n: 2 }, -7.72], [[1, 0], [30, 38], 22, ["31,36"], { n: 2 }, -11.98], [[2, 2], [83, 126], 29, ["85,126"], { n: 2 }, -20.33],
  ] as [[number, number], [number, number], number, string[], object, number][])("%j on %j throws off what it does in a lab", (p, t, mev, pieces, loose, energy) => {
    const report = fuse({ z: p[0], n: p[1] }, { z: t[0], n: t[1] }, mev);
    expect(report.residue.map(({ z, n }) => `${z},${n}`).sort()).toEqual(pieces.sort());
    expect(Object.fromEntries(report.emitted.filter(({ type }) => type === "n" || type === "p").map(({ type, count }) => [type, count]))).toEqual(loose);
    expect(report.energyReleasedMeV).toBeCloseTo(energy, 1);
  });

  it("never makes nothing new, nor loses a particle", { timeout: 60_000 }, () => {
    for (const shot of PROJECTILES) for (let z = 1; z <= 98; z += 1) for (const n of [z, Math.round(z * 1.3)]) {
      const report = fuse(shot, { z, n }, beamForBarrier(shot, { z, n }, 1.05));
      if (!report.successPossible) continue;
      const loose = (type: string) => report.emitted.find((item) => item.type === type)?.count ?? 0;
      expect(report.residue.reduce((sum, item) => sum + item.z, 0) + loose("p"), `${shot.id} on ${z},${n}`).toBe(shot.z + z);
      expect(report.residue.reduce((sum, item) => sum + item.n, 0) + loose("n"), `${shot.id} on ${z},${n}`).toBe(shot.n + n);
      const pieces = report.residue.map((item) => `${item.z},${item.n}`).sort().join(" ");
      expect(pieces, `${shot.id} on ${z},${n}`).not.toBe([`${shot.z},${shot.n}`, `${z},${n}`].sort().join(" "));
    }
  });

  it("keeps a proton only rarely when nothing but light can leave", () => {
    for (const [z, n] of [[28, 30], [20, 20], [26, 28]]) {
      const report = fuse({ z: 1, n: 0 }, { z, n }, 8);
      expect(report.dominant).toBe("bounce");
      expect(report.crossSectionBarn).toBeLessThan(1e-3);
    }
    expect(fuse({ z: 1, n: 0 }, { z: 29, n: 36 }, 10).crossSectionBarn).toBeGreaterThan(0.1);
  });
  it("does not say one hit in most hits", () => {
    const { report } = { report: fuse(projectile("d"), { z: 1, n: 2 }, 3) };
    expect(report.steps.map((step) => step.caption).join(" ")).toContain("Most hits: He-4 + n.");
  });
});
