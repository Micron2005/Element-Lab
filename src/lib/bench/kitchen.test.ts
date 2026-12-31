import { describe, expect, it } from "vitest";
import { DEFAULT_CONDITIONS } from "./conditions";
import { DEFAULT_DISSOLVE, DEFAULT_HEAT, dissolveTest, heatTest } from "./materialTests";
import { simulate } from "./simulate";
import type { Conditions, Experiment } from "./types";

const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({
  parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })),
  conditions: { ...DEFAULT_CONDITIONS, ...conditions },
});
const film = { forming: "cast-film" as const, cureMinutes: 1440 };
const said = (experiment: Experiment) => simulate(experiment).warnings.map(({ text }) => text).join(" ");

describe("what these really do", () => {
  it("nanopaper and graphene-oxide paper are strong without any polymer, and swell in water", () => {
    for (const [id, least, most] of [["cnf", 100, 200], ["graphene-oxide", 50, 120]] as const) {
      const run = simulate(mix({ [id]: 2, water: 98 }, film));
      expect(run.product).toBe("film");
      expect(run.tensileMPa).toBeGreaterThan(least);
      expect(run.tensileMPa).toBeLessThan(most);
      expect(run.water).toBe("swells");
      // C11-8: graphene oxide now carries its line about weighing the dry powder. Nothing else is said.
      expect(run.warnings.filter(({ text }) => !/weighing the dry powder/.test(text))).toEqual([]);
      expect(run.warnings).toHaveLength(id === "graphene-oxide" ? 1 : 0);
    }
  });
  it("a silk film dissolves until its chains have folded into sheets", () => {
    const loose = simulate(mix({ "silk-fibroin": 10, water: 90 }, film));
    const folded = simulate(mix({ "silk-fibroin": 10, water: 85, methanol: 5 }, film));
    expect(loose.water).toBe("dissolves");
    expect(folded.water).toBe("resists");
    expect(folded.tensileMPa).toBeGreaterThan(loose.tensileMPa * 2);
  });
  it("grains that do not dissolve are held by at least as much of something that sets, and it says so", () => {
    expect(simulate(mix({ cyanoacrylate: 50, nylon66: 50 })).product).toBe("adhesive");
    expect(said(mix({ cyanoacrylate: 50, nylon66: 50 }))).toMatch(/stays as grains/);
    // C3: given two hours. At 60 % humidity the bead holds after about 70 minutes (about 60 before, when the cure
    // counted as "80 % active" at that humidity and took 24 h whatever the air), so the hour of before falls just short.
    expect(simulate(mix({ pu: 80, gelatin: 20 }, { humidityPct: 60, cureMinutes: 120 })).product).toBe("solid");
    expect(simulate(mix({ cyanoacrylate: 10, nylon66: 90 })).product).toBe("clumps");
    expect(said(mix({ nylon66: 100 }))).toMatch(/Dry powder/);
  });
  it("milk protein curdles near pH 4.6 and not without acid", () => {
    expect(simulate(mix({ casein: 5, "acetic-acid": 5, water: 90 })).product).toBe("clumps");
    expect(simulate(mix({ casein: 5, water: 95 })).product).toBe("solution");
    expect(simulate(mix({ "whey-protein": 5, "acetic-acid": 5, water: 90 })).product).toBe("solution");
  });
  it("whey sets when it is hot, long enough and not too thin", () => {
    const hot = { tempC: 80, cureMinutes: 30 };
    expect(simulate(mix({ "whey-protein": 12, water: 88 }, hot)).product).toBe("gel");
    expect(simulate(mix({ "whey-protein": 12, water: 88 }, { tempC: 62, cureMinutes: 30 })).product).toBe("solution");
    expect(simulate(mix({ "whey-protein": 3, water: 97 }, hot)).product).toBe("solution");
    expect(simulate(mix({ casein: 12, water: 88 }, hot)).product).toBe("solution");
  });
  it("copper sets alginate as zinc does", () => {
    expect(simulate(mix({ alginate: 2, cuso4: 1, water: 97 })).product).toBe("gel");
  });
  it("lye dissolves hair, and cured rubber is not sticky", () => {
    expect(simulate(mix({ keratin: 5, "sodium-hydroxide": 2, water: 93 })).product).toBe("solution");
    // C9-3: with zinc oxide the cure takes about 3 hours at 140 °C. The half hour that stood here was enough only
    // under the old rule, which had rubber fully cured after ten minutes.
    expect(simulate(mix({ latex: 95, sulfur: 3, zno: 2 }, { forming: "heat-cure", tempC: 140, cureMinutes: 180 })).tack).toBeLessThan(1);
  });
  it("no trace is more poisonous cured than it was wet", () => {
    const run = simulate(mix({ pib: 99.54, cyanoacrylate: 0.46 }));
    expect(run.curedToxicity).toBeLessThanOrEqual(run.wetToxicity);
  });
});

describe("heating and dissolving", () => {
  const heat = (experiment: Experiment, maxTempC: number) => heatTest(experiment, simulate(experiment), { ...DEFAULT_HEAT, maxTempC });
  const dissolve = (experiment: Experiment, liquid: "water" | "alkaline" | "acidic") => dissolveTest(experiment, simulate(experiment), { ...DEFAULT_DISSOLVE, liquid });
  it("baking soda loses 37 % and peroxide everything", () => {
    expect(heat(mix({ "sodium-bicarbonate": 100 }), 150).massLostPct).toBeCloseTo(37, 0);
    expect(heat(mix({ caco3: 100 }), 900).massLostPct).toBeCloseTo(44, 0);
    expect(heat(mix({ "hydrogen-peroxide": 100 }), 150).massLostPct).toBe(100);
  });
  it("a dry film has no water or acid left to boil off, a solution has", () => {
    // C11-12: this read "stable" at 120 °C. A dry PVA film softens at about 85 °C; it still loses no weight.
    expect(heat(mix({ pva: 10, water: 90 }, film), 80)).toMatchObject({ verdict: "stable", massLostPct: 0 });
    expect(heat(mix({ pva: 10, water: 90 }, film), 120)).toMatchObject({ verdict: "softens", massLostPct: 0 });
    expect(heat(mix({ nylon66: 15, "formic-acid": 85 }, film), 150).notes).toEqual([]);
    expect(heat(mix({ pva: 10, water: 90 }), 120).massLostPct).toBe(90);
  });
  it("lye eats aluminium, and zinc much slower; water eats neither", () => {
    const [al, zn] = ["element-al", "element-zn"].map((id) => dissolve(mix({ [id]: 100 }), "alkaline"));
    expect([al.verdict, zn.verdict]).toEqual(["dissolves", "dissolves"]);
    expect(zn.timeSeconds!).toBeGreaterThan(10 * al.timeSeconds!);
    expect(dissolve(mix({ "element-al": 100 }), "water").verdict).toBe("no-change");
    expect(dissolve(mix({ "element-cu": 100 }), "alkaline").verdict).toBe("no-change");
  });
  it("dopamine dissolves, and darkens in alkaline water", () => {
    expect(dissolve(mix({ dopamine: 100 }), "water").verdict).toBe("dissolves");
    expect(dissolve(mix({ dopamine: 100 }), "alkaline").notes.join()).toMatch(/black/);
  });
});
