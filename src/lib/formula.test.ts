import { describe, expect, it } from "vitest";
import { analyze, PRESETS } from "./formula";
import { localizeIngredientFormula } from "./ingredients";

describe("analyze", () => {
  it("localizes prose connectors in displayed ingredient formulas without changing English", () => {
    const formula = "C2H4O2 in H2O";
    expect(localizeIngredientFormula(formula, "es")).toBe("C2H4O2 en H2O");
    expect(localizeIngredientFormula(formula, "en")).toBe(formula);
  });

  it("estimates silk adhesive strength and flags that it is not edible", () => {
    const result = analyze(PRESETS.find((preset) => preset.name.startsWith("Silk adhesive"))!.parts);
    expect(result.tensileMPa).toBeGreaterThan(500);
    expect(result.checks.some((check) => check.level === "bad")).toBe(false);
    expect(result.edible).toBe(false);
  });

  it("describes PVA, borax, and water as dissolving and flags borax", () => {
    const result = analyze([
      { id: "pva", pct: 8 },
      { id: "borax", pct: 0.5 },
      { id: "water", pct: 91.5 },
    ]);
    // Borax links let go again: in plenty of water the slime comes apart and dissolves. This line expected "swells" before, against the Bench.
    expect(result.water).toBe("dissolves");
    expect(result.checks.some((check) => check.text.toLowerCase().includes("borax"))).toBe(true);
  });

  it("flags nylon polymer mixed with water as a bad solvent match", () => {
    const result = analyze([{ id: "nylon66", pct: 20 }, { id: "water", pct: 80 }]);
    expect(result.checks.some((check) => check.level === "bad" && /won.t dissolve/i.test(check.text))).toBe(true);
  });

  it("flags an empty formula as missing structural polymer", () => {
    const result = analyze([]);
    expect(result.checks.some((check) => check.text.includes("No structural polymer"))).toBe(true);
    expect(result.edible).toBe(false);
    expect(result.biodegradable).toBe(false);
  });

  it("what does not dissolve holds nothing, and melted nylon still does", () => {
    expect(analyze([{ id: "nylon66", pct: 15 }, { id: "water", pct: 85 }]).tensileMPa).toBe(0);
    expect(analyze([{ id: "nylon66", pct: 15 }, { id: "formic-acid", pct: 85 }]).tensileMPa).toBeGreaterThan(50);
    expect(analyze([{ id: "nylon66", pct: 100 }]).tensileMPa).toBeGreaterThan(50);
  });

  it("alginate sets at once only with calcium, and water alone never sets", () => {
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "water", pct: 97 }]).cureSeconds).toBe(120);
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "cacl2", pct: 0.1 }, { id: "water", pct: 96.9 }]).cureSeconds).toBe(1);
    expect(analyze([{ id: "water", pct: 100 }])).toMatchObject({ cureSeconds: 0, cure: [] });
  });

  it("a trace of linker changes next to nothing", () => {
    const stretch = (pct: number) => analyze([{ id: "chitosan", pct: 5 }, { id: "acetic-acid", pct: 95 - pct }, ...(pct ? [{ id: "genipin", pct }] : [])]).elongationPct;
    expect(stretch(0.00001) / stretch(0)).toBeCloseTo(1, 3);
    expect(stretch(0.1) / stretch(0)).toBeCloseTo(0.75, 2);
  });
});
