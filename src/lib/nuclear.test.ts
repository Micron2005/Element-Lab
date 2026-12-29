import { describe, expect, it } from "vitest";
import { analyzeNucleus, elementName } from "./nuclear";

describe("analyzeNucleus", () => {
  it("predicts no decay modes for iron-56", () => {
    expect(analyzeNucleus(26, 30).modes).toEqual([]);
  });

  it("includes alpha decay with a half-life in years for uranium-238", () => {
    const result = analyzeNucleus(92, 146);
    expect(result.modes.some((mode) => mode.startsWith("Alpha decay"))).toBe(true);
    expect(result.halfLife).toContain("years");
  });

  it("localizes uranium decay modes and half-life to Spanish", () => {
    const result = analyzeNucleus(92, 146, "es");
    expect(result.modes.some((mode) => mode.startsWith("Decaimiento alfa"))).toBe(true);
    expect(result.halfLife).toContain("años");
  });

  it("marks a neutron-rich helium nucleus as unbound", () => {
    const result = analyzeNucleus(2, 10);
    expect(result.bound).toBe(false);
  });
});

describe("what is really known", () => {
  const kind = (z: number, a: number) => analyzeNucleus(z, a - z);
  it("calls stable what is stable, for every element that has one", () => {
    for (const [z, ...all] of [[1, 1, 2], [2, 3, 4], [6, 12, 13], [7, 14, 15], [8, 16, 17, 18], [19, 39, 41], [20, 40, 44], [26, 54, 56, 57, 58], [28, 58, 60], [53, 127], [55, 133], [67, 165], [79, 197], [82, 206, 207, 208]]) for (const a of all) {
      expect(kind(z, a), `${z}-${a}`).toMatchObject({ halfLifeSeconds: Infinity, bound: true, modes: [], timed: true });
      expect(kind(z, a).verdict).toMatch(/^Stable/);
    }
  });
  it("knows the half-lives people use", () => {
    const [d, y] = [86400, 31556926];
    for (const [z, a, seconds] of [[1, 3, 12.32 * y], [6, 14, 5700 * y], [27, 60, 5.27 * y], [38, 90, 28.9 * y], [43, 99, 211100 * y], [53, 131, 8.02 * d], [55, 137, 30.0 * y], [84, 210, 138.4 * d], [86, 222, 3.82 * d], [88, 226, 1600 * y], [92, 235, 7.04e8 * y], [92, 238, 4.46e9 * y], [94, 239, 24110 * y], [118, 294, 7e-4]]) {
      expect(kind(z, a).halfLifeSeconds / seconds, `${z}-${a}`).toBeCloseTo(1, 1);
      expect(kind(z, a).timed).toBe(true);
    }
    expect(kind(6, 14).verdict).toMatch(/^Radioactive/);
    expect(kind(92, 238).verdict).toContain("before the Earth");
    expect(kind(4, 8).verdict).toContain("blink");
    expect(kind(2, 5).bound).toBe(false);
  });
  it("names the usual way first", () => {
    expect(kind(6, 14).modeIds[0]).toBe("beta-minus");
    expect(kind(19, 40).modeIds).toEqual(["beta-minus", "beta-plus"]);
    expect(kind(88, 226).modeIds[0]).toBe("alpha");
    expect(kind(52, 130).modeIds).toEqual(["double-beta"]);
    expect(kind(98, 254).modeIds[0]).toBe("spontaneous-fission");
  });
  it("goes on smoothly where the known nuclei end", () => {
    // One step past the last known tin or uranium the hold on a neutron stays a few MeV.
    for (const [z, n] of [[50, 90], [92, 152], [82, 139]]) expect(Math.abs(analyzeNucleus(z, n + 1).sn - analyzeNucleus(z, n - 1).sn), `${z},${n}`).toBeLessThan(4);
    expect(analyzeNucleus(120, 180).timed).toBe(false);
  });
});

describe("elementName", () => {
  it("returns systematic names for undiscovered elements", () => {
    expect(elementName(120)).toEqual({ name: "Unbinilium", symbol: "Ubn", known: false });
    expect(elementName(119)).toEqual({ name: "Ununennium", symbol: "Uue", known: false });
  });
});
