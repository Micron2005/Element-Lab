import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { MATERIALS } from "../build/materials";
import type { Kernel } from "../build/shape";
import type { Asked, Strong } from "./judge";
import { make, see, step } from "./testkit";

let k: Kernel;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; });

describe("the strength of hollow and rubbery parts", () => {
  it("is within a third of measured strips of hollow PLA, and follows how full they are", () => {
    // Stiffness of strips 15 by 4 mm with a skin of 0.4 mm, in MPa (Ahmed and Susmel, 2018).
    const own = MATERIALS.pla.makings.printed!.stiffnessGPa! * 1000;
    let before = 0;
    for (const [infill, measured] of [[10, 660], [50, 966], [80, 1693]]) {
      const seen = see(k, make(step("bar", { length: 60, width: 15, height: 4, edge: 0 }), { material: "pla", making: "printed", up: "z", hollowInfill: true, infill, walls: 0.4 }, { held: "left", where: "right", way: "right", kg: 10 }));
      const stiffness = (asked: Asked, strong: Strong) => (asked.force * 60) / 60 / Math.hypot(...strong.loadMove.map((v) => v * asked.force));
      const share = stiffness(seen.asked, seen.strong) / own;
      expect(share / (measured / 3479)).toBeGreaterThan(0.67);
      expect(share / (measured / 3479)).toBeLessThan(1.4);
      expect(share).toBeGreaterThan(before);
      before = share;
    }
  }, 60_000);

  it("stretches rubbery parts along the maker's curve", () => {
    // 11.1 MPa at double its length: at a quarter of the way far less than a straight line would give.
    const { strong } = see(k, make(step("bar", { length: 50, width: 10, height: 10, edge: 0 }), { material: "tpu", making: "printed" }, { held: "left", where: "right", way: "right", kg: 40 }));
    expect(strong.bent!.steps.length).toBeGreaterThan(1);
    const step1 = strong.bent!.steps.find((s) => Math.abs(s.force - 40 * 9.81) < 1)!;
    const stretch = step1.moves / 50;
    expect(stretch).toBeGreaterThan(0.12);
    expect(stretch).toBeLessThan(0.3);
  }, 60_000);
});

