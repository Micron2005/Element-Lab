import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import type { Kernel } from "../build/shape";
import type { Design, Part, Step } from "../build/types";
import { cutUp, trianglesOf } from "./grid";
import { judge } from "./judge";
import { assemble, even } from "./solid";
import { ask, make, step } from "./testkit";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

const G = 9.81;
const ALU: Partial<Part> = { material: "aluminium", making: "cut" };
const bar = (length: number, width: number, height: number, at: number[], more: Partial<Step> = {}): Step => step("bar", { length, width, height, edge: 0 }, {}, { at: at.map(String) as Step["at"], ...more });
/** A back plate, an arm 100 x 20 x 10 held out from it, and a strut 20 wide under the arm, from the plate up to 10 mm before the arm's end. */
const bracket = (degrees: number, thick: number): Design => {
  const a = (degrees * Math.PI) / 180;
  const foot = 100 - 90 * Math.tan(a);
  const low = Math.min(0, foot - 15);
  return make(bar(6, 20, 110 - low, [3, 0, low]), ALU, { held: "left", where: "right", way: "bottom", kg: 5 }, [
    bar(100, 20, 10, [56, 0, 100]),
    bar(90 / Math.cos(a) + 8.6, 20, thick, [51 + (Math.sin(a) * thick) / 2, 0, (foot + 100) / 2 - (Math.cos(a) * thick) / 2], { turn: ["0", String(-degrees), "0"] }),
  ]);
};

describe("a thin slanted strut bows out where sums for a frame of beams say (B11-17)", () => {
  // By another way altogether: a flat frame of beams with the same sizes, every joint stiff, solved for the load at which it bows out. The
  // first number is for a narrow strut, the second for one so wide that it cannot thin sideways, 1 / (1 - v^2) stiffer. 20 mm lies between.
  it.each([[20, 1.5, 69.8, 77.4], [30, 2, 177.5, 198], [45, 1.5, 66.3, 74], [60, 3, 305.4, 341.6]])("at %s degrees, %s mm thick: %s to %s kg", (degrees, thick, low, high) => {
    const strong = judge(ask(k, bracket(degrees, thick)));
    expect(strong.sidewaysUnsure).toBeUndefined();
    expect(strong.sidewaysChange).toBeLessThan(0.12);
    expect(strong.sideways / G).toBeGreaterThan(0.97 * low);
    expect(strong.sideways / G).toBeLessThan(1.03 * high);
  }, 120_000);
});

describe("bricks taken apart", () => {
  it("two pieces in one brick become two bricks that share no point", () => {
    // Two plates 1 mm apart, tied together at one end only: with one brick through both, each plate has bricks of its own.
    const mesh = ask(k, make(bar(60, 10, 2, [0, 0, 0]), ALU, { held: "left", where: "right", way: "bottom", kg: 1 }, [bar(60, 10, 2, [0, 0, 3]), bar(6, 10, 5, [-27, 0, 0])])).job.mesh;
    const tri = trianglesOf(mesh);
    const turn = [[Math.cos(0.3), 0, Math.sin(0.3)], [0, 1, 0], [-Math.sin(0.3), 0, Math.cos(0.3)]] as const;
    const fine = { size: 9, turn: turn.map((row) => [...row]) as unknown as [[number, number, number], [number, number, number], [number, number, number]] };
    const whole = cutUp(tri, fine);
    const split = cutUp(tri, { ...fine, split: true });
    const room = (grid: typeof whole) => grid.filled.reduce((sum, share, b) => { const s = assemble(grid, even(1, 0.3)).size(b); return sum + share * s[0] * s[1] * s[2]; }, 0);
    expect(room(split)).toBeCloseTo(room(whole), 6);
    expect(split.bricks.length).toBeGreaterThanOrEqual(whole.bricks.length);
    const solid = assemble(split, even(1, 0.3));
    for (const copies of split.apart!.copies.values()) {
      const [one, two] = copies.map((b) => new Set(solid.points.subarray(b * 27, b * 27 + 27)));
      expect([...one].filter((p) => two.has(p)).length).toBeLessThan(27);
    }
  }, 30_000);
});
