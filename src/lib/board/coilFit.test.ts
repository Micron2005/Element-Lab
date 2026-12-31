import { describe, expect, it } from "vitest";
import { closest, type CoilSpec, drawCoils, lapsThatFit, MOST, sameAsWhole } from "./coil";

const spec = (out: number, hole: number, track: number, space: number, count = 9, layers: 2 | 4 | 6 = 4): CoilSpec => ({ out, hole, count, poles: (count * 2) / 3, layers, track, space, copper: 35, thick: 1, turns: MOST });

describe("M4: how many laps fit is answered at once, at any size", () => {
  // The laps that the slow search gave, before it was made quick. The two largest took 53 s and more than ten minutes on the page thread.
  const cases: [number, number, number, number, number][] = [[90, 34, 0.15, 0.15, 34], [90, 0, 0.15, 0.15, 34], [150, 34, 0.15, 0.15, 60], [150, 0, 0.3, 0.05, 51], [200, 60, 0.15, 0.15, 80], [200, 0, 0.3, 0.05, 69], [300, 100, 0.3, 0.3, 60], [300, 0, 0.3, 0.05, 105]];
  it.each(cases)("%d mm with a %d mm hole, %f mm tracks %f mm apart: %d laps, as before", (out, hole, track, space, laps) => {
    const began = performance.now();
    expect(lapsThatFit(spec(out, hole, track, space))).toBe(laps);
    // Well under a second on a quiet machine. The bound leaves room for a loaded one, and is far below the 15 s to never of before.
    expect(performance.now() - began).toBeLessThan(5000);
  }, 60_000);
  it("the largest the form allows, 2 m across with the thinnest tracks, stops at the most laps there are and still answers", () => {
    const began = performance.now();
    expect(lapsThatFit(spec(2000, 0, 0.1, 0.1, 6, 6))).toBe(MOST);
    expect(lapsThatFit(spec(600, 0, 0.1, 0.1, 9, 4))).toBe(373);
    expect(performance.now() - began).toBeLessThan(10_000);
  }, 60_000);
  it("checking the first and last laps, and the middle ones two at a time, gives what checking the whole coil gives", () => {
    // Among these are sizes where only laps in the middle come too close (60 mm, 0.3 mm tracks 0.2 mm apart).
    for (const [out, hole, track, space, count, layers] of [[60, 0, 0.3, 0.2, 9, 4], [60, 30, 0.3, 0.2, 6, 2], [40, 0, 0.15, 0.15, 12, 4], [90, 34, 0.3, 0.2, 9, 4], [150, 0, 0.3, 0.05, 9, 6], [20, 4, 0.1, 0.1, 3, 2], [90, 45, 0.5, 0.127, 24, 4], [150, 75, 1, 0.2, 12, 4]] as const) {
      const { whole, ends } = sameAsWhole(spec(out, hole, track, space, count, layers));
      expect(ends, JSON.stringify([out, hole, track, space, count, layers])).toEqual(whole);
    }
  }, 120_000);
  it("what is drawn with that many laps keeps its tracks apart", () => {
    const sizes = spec(200, 0, 0.3, 0.2);
    const drawn = drawCoils({ ...sizes, turns: lapsThatFit(sizes) })!;
    expect(closest(drawn)).toBeGreaterThanOrEqual(sizes.space - 0.005);
  }, 60_000);
});
