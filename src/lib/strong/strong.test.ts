import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { MATERIALS } from "../build/materials";
import type { Kernel } from "../build/shape";
import { shown } from "./report";
import { bar, droopOf, make, see, step } from "./testkit";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

describe("the strength of any shape", () => {
  it.each([["petg", "printed"], ["aluminium", "cut"], ["pine", "cut"], ["acrylic", "cut"]] as const)("bends a bar of %s as the beam formula says", (material, making) => {
    const seen = see(k, make(bar(), { material, making }, { kg: 2 }));
    const E = MATERIALS[material].makings[making]!.stiffnessGPa! * 1000;
    const stiff = E * 20 * 10 ** 3 / 12;
    const own = MATERIALS[material].density * 1e-6 * 200 * 9.81;
    const want = (2 * 9.81 * 100 ** 3) / (3 * stiff) + (own * 100 ** 4) / (8 * stiff);
    expect(droopOf(seen) / want).toBeGreaterThan(0.9);
    expect(droopOf(seen) / want).toBeLessThan(1.1);
  }, 30_000);

  it("finds when a thin column gives way sideways, and never says so of a stout bracket", () => {
    // A column held at its foot gives way at pi squared E I over four times its length squared.
    const { strong } = see(k, make(step("bar", { length: 200, width: 10, height: 5, edge: 0 }), { material: "aluminium", making: "cut" }, { held: "left", where: "right", way: "left", kg: 10 }));
    const E = MATERIALS.aluminium.makings.cut!.stiffnessGPa! * 1000;
    const want = (Math.PI ** 2 * E * 10 * 5 ** 3) / 12 / (4 * 200 ** 2);
    expect(strong.sideways / want).toBeGreaterThan(0.9);
    expect(strong.sideways / want).toBeLessThan(1.1);
    const bracket = see(k, make(step("bracket", {}), { material: "petg", making: "printed" }, { kg: 2 }));
    expect(bracket.strong.sideways).toBeGreaterThan(500);
  }, 30_000);

  it("pushes on the thin rim of a box, not on its sides", () => {
    const design = make(step("box", { length: 80, width: 50, height: 30, wall: 2 }), { material: "pla", making: "printed" }, { held: "bottom", where: "top", kg: 5 });
    const { asked, strong } = see(k, design);
    const { at, pushed } = strong.field;
    const top = Math.max(...at.filter((_, i) => i % 3 === 2));
    const low = Math.min(...Array.from(pushed, (on, i) => (on ? at[i * 3 + 2] : Infinity)));
    expect(top - low).toBeLessThan(0.01);
    const view = shown(design, asked, strong, 1, 80);
    expect(view.points.every(Number.isFinite)).toBe(true);
  }, 30_000);
});
