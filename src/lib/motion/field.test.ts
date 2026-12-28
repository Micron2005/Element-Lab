import { describe, expect, it } from "vitest";
import { fieldAt, type Ring } from "./field";
import { drawn, factorOf, ohmsPerMetre, solveFlat, type Winding } from "./flat";

const disc = (across: number, thick: number, br: number): Ring => ({ magnet: { shape: "disc", across, at: 0 }, poles: 1, br, thick, face: 0, towards: 1, steel: false });
/** Textbook: field on the axis of a disc magnet, z above its face. */
const onAxis = (r: number, t: number, br: number, z: number) => (br / 2) * ((z + t) / Math.hypot(z + t, r) - z / Math.hypot(z, r));

describe("the field of a magnet", () => {
  it("is what the textbook says over a disc, from coin size to plate size", () => {
    for (const [across, thick] of [[0.005, 0.002], [0.02, 0.01], [0.2, 0.03]]) for (const far of [0.25, 0.5, 1, 2]) {
      const z = across * far;
      expect(fieldAt([disc(across, thick, 1.3)], 0, 0, z) / onAxis(across / 2, thick, 1.3, z)).toBeCloseTo(1, 2);
    }
  });
  it("is what the textbook says over a block", () => {
    const [l, w, t, br, z] = [0.046, 0.03, 0.01, 1.3, 0.01];
    const part = (h: number) => Math.atan((l * w) / (2 * h * Math.sqrt(4 * h * h + l * l + w * w)));
    const exact = (br / Math.PI) * (part(z) - part(z + t));
    const ring: Ring = { magnet: { shape: "block", long: l, wide: w, at: 0 }, poles: 1, br, thick: t, face: 0, towards: 1, steel: false };
    expect(fieldAt([ring], 0, 0, z) / exact).toBeCloseTo(1, 2);
  });
  it("steel behind a magnet acts as a magnet twice as thick", () => {
    const steel = { ...disc(0.02, 0.005, 1.3), steel: true };
    expect(fieldAt([steel], 0, 0, 0.008) / onAxis(0.01, 0.01, 1.3, 0.008)).toBeCloseTo(1, 2);
  });
});

describe("coils", () => {
  it("copper has the resistance the tables give: 1 mm wire is 21.9 ohms a kilometre", () => {
    expect(ohmsPerMetre(Math.PI * 0.0005 ** 2) * 1000).toBeCloseTo(21.9, 0);
  });
  it("coils of a phase add up as the winding tables say", () => {
    expect(factorOf(6, 8, 3)).toBeCloseTo(1, 3);
    expect(factorOf(9, 12, 3)).toBeCloseTo(1, 3);
    expect(factorOf(12, 10, 3)).toBeCloseTo(0.966, 2);
    expect(factorOf(9, 8, 3)).toBeCloseTo(0.96, 1);
  });
  it("force does not depend on how finely it is worked out, and doubles with twice the turns", () => {
    const rings: Ring[] = [{ magnet: { shape: "arc", inner: 0.01, outer: 0.02, span: Math.PI / 4 }, poles: 8, br: 1.3, thick: 0.003, face: 0, towards: 1, steel: true }];
    const winding = (heights: number[]): Winding => ({ turns: drawn({ shape: "wedge", inner: 0.009, outer: 0.021, span: Math.PI / 3 }, { track: 0.0002, gap: 0.0002, most: 6, heights }), coils: 6, phases: 3, area: 0.0002 * 35e-6, parallel: 1 });
    const one = solveFlat({ rings, winding: winding([0.001]) });
    const fine = solveFlat({ rings, winding: winding([0.001]) }, 192, 48);
    const two = solveFlat({ rings, winding: winding([0.001, 0.001000001]) });
    expect(fine.ke / one.ke).toBeCloseTo(1, 1);
    expect(two.ke / one.ke).toBeCloseTo(2, 2);
    expect(two.ohms / one.ohms).toBeCloseTo(2, 5);
  });
});
