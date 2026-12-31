import { describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS } from "../bench/conditions";
import { holdsAfter, simulate } from "../bench/simulate";
import type { Experiment } from "../bench/types";
import { whyNotFluid } from "./mixes";

describe("a mix that sets inside the container", () => {
  it("is told when it stops flowing, not when it has dried", () => {
    const experiment: Experiment = {
      parts: [{ id: "alginate", pct: 2 }, { id: "water", pct: 97 }, { id: "cacl2", pct: 1 }],
      conditions: { ...DEFAULT_CONDITIONS, forming: "extrude-air" },
    };
    const result = simulate(experiment);
    // The strand is done when it is dry, a minute on; it stops flowing after seconds, and that is what blocks a container.
    expect(result.holdsSeconds).toBeDefined();
    expect(result.holdsSeconds!).toBeLessThan(result.setSeconds);
    const why = whyNotFluid({ experiment, custom: [] }, result);
    expect(why?.key).toBe("build.mix.setsInside");
    expect(why?.vars?.seconds).toBe(holdsAfter(result));
    expect(why?.vars?.seconds).toBe(result.holdsSeconds);
  });
});
