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
    const result = analyze(PRESETS.find((preset) => preset.nameKey === "formula.preset.silkAdhesive")!.parts);
    // Y9: the number is the Bench's for a strand made by people and not drawn out: far below the 1,000 MPa of a spider's own thread.
    // Before, this expected more than 500, the Lab's own figure for natural silk.
    expect(result.tensileMPa).toBeGreaterThan(50);
    expect(result.tensileMPa).toBeLessThan(300);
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
    // Y9: the line is the Bench's, in its words and at its level. That nothing was made shows in "not a solid".
    expect(result.checks.some((check) => check.level === "warn" && /does not dissolve in this liquid/i.test(check.text))).toBe(true);
    expect(result.solid).toBe(false);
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
    // Y9: dry nylon in room air is powder, as on the Bench there. Melting it is "Heat cure" on the Bench, and the line says so.
    expect(analyze([{ id: "nylon66", pct: 100 }]).solid).toBe(false);
    expect(analyze([{ id: "nylon66", pct: 100 }]).checks.map(({ text }) => text).join(" ")).toMatch(/Or melt it dry: choose “Heat cure”/);
  });

  it("alginate sets at once only with calcium, and water alone never sets", () => {
    // Y9: the times are the Bench's: a minute for a strand to dry, less than that where calcium gels it first. Before, the Lab had 120 s and 1 s of its own.
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "water", pct: 97 }]).cureSeconds).toBe(60);
    // Y15: the set time is when the strand is dry, the same minute. That calcium makes it hold its shape sooner goes by its own name
    // (before, the set time itself was less than the minute).
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "cacl2", pct: 0.1 }, { id: "water", pct: 96.9 }]).cureSeconds).toBe(60);
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "cacl2", pct: 0.1 }, { id: "water", pct: 96.9 }]).holdsSeconds).toBeLessThan(60);
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "water", pct: 97 }]).holdsSeconds).toBeUndefined();
    expect(analyze([{ id: "alginate", pct: 3 }, { id: "cacl2", pct: 0.1 }, { id: "water", pct: 96.9 }]).cure).toContain("ionic-bath");
    expect(analyze([{ id: "water", pct: 100 }])).toMatchObject({ cureSeconds: 0, cure: [] });
  });

  it("a trace of linker changes next to nothing", () => {
    const stretch = (pct: number) => analyze([{ id: "chitosan", pct: 5 }, { id: "acetic-acid", pct: 95 - pct }, ...(pct ? [{ id: "genipin", pct }] : [])]).elongationPct;
    expect(stretch(0.00001) / stretch(0)).toBeCloseTo(1, 3);
    // Y12: genipin needs four hours, and this page stands for a strand left one. Before, all of its links were counted (0.82).
    // Y15: links form fast at first, so 56 % of them are there after the hour, not the quarter of a straight line:
    // they take about a tenth off the stretch (about a twentieth before, above 0.9).
    // Y16: genipin needs a day, not four hours (Solorio et al. 2010), so after this page's hour an eighth of its links
    // are there and they take a fortieth off the stretch (between 0.85 and 0.93 before).
    expect(stretch(0.1) / stretch(0)).toBeGreaterThan(0.95);
    expect(stretch(0.1) / stretch(0)).toBeLessThan(0.99);
  });
});
