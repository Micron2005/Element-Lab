import { describe, expect, it } from "vitest";
import { insideFor } from "../inside";
import { DEFAULT_CONDITIONS } from "./conditions";
import { benchLibrary } from "./library";
import { simulate } from "./simulate";
import type { Conditions, Experiment } from "./types";

const mix = (parts: Record<string, number>, conditions: Partial<Conditions> = {}): Experiment => ({ parts: Object.entries(parts).map(([id, pct]) => ({ id, pct })), conditions: { ...DEFAULT_CONDITIONS, ...conditions } });
const product = (parts: Record<string, number>, conditions: Partial<Conditions> = {}) => simulate(mix(parts, conditions), "en").product;

describe("mixes that must never be made", () => {
  it.each<[string, Record<string, number>]>([
    ["sodium in alcohol", { "sodium-metal": 5, ethanol: 95 }], ["potassium in glycerol", { "element-k": 5, glycerol: 95 }], ["lithium in latex", { "element-li": 5, latex: 95 }],
    ["aluminium in bromine", { "element-al": 20, "element-br": 80 }], ["sodium in chlorine", { "sodium-metal": 40, "element-cl": 60 }],
    ["hydrogen with oxygen", { "element-h": 11, "element-o": 89 }], ["hydrogen with chlorine", { "element-h": 3, "element-cl": 97 }],
    ["fluorine in water", { "element-f": 10, water: 90 }], ["fluorine on rubber", { "element-f": 10, latex: 90 }], ["white phosphorus in air", { "element-p": 100 }], ["caesium in air", { "element-cs": 100 }],
    ["strong peroxide in alcohol", { "hydrogen-peroxide": 50, ethanol: 50 }], ["strong peroxide on silver", { "hydrogen-peroxide": 30, water: 69, "silver-np": 1 }], ["strong peroxide on iron salt", { "hydrogen-peroxide": 30, water: 68, fecl3: 2 }],
    ["zinc with sulfur", { "element-zn": 67, sulfur: 33 }],
  ])("%s", (_, parts) => {
    for (const locale of ["en", "es"] as const) {
      const result = simulate(mix(parts), locale);
      expect(result.product).toBe("dangerous");
      expect([result.wetToxicity, result.skin, result.edible]).toEqual([3, 3, false]);
      expect(result.warnings.filter((item) => item.level === "bad").length).toBeGreaterThan(1);
      expect(insideFor(mix(parts), result, locale).dangerous).toBe(true);
    }
  });
  it.each<[string, Record<string, number>, Partial<Conditions>?]>([
    ["phosphorus under water", { "element-p": 5, water: 95 }], ["phosphorus in nitrogen", { "element-p": 100 }, { atmosphere: "nitrogen" }],
    ["drugstore peroxide with silver", { "hydrogen-peroxide": 3, water: 96, "silver-np": 1 }], ["a little peroxide in gelatin", { gelatin: 10, "hydrogen-peroxide": 1, hrp: 1, water: 88 }],
    ["sulfur in latex", { latex: 95, sulfur: 3, zno: 2 }], ["hydrogen in nitrogen", { "element-h": 10, "element-n": 90 }], ["neon with fluorine", { "element-ne": 50, "element-f": 50 }],
    ["a millionth of sodium", { "sodium-metal": 0.0001, water: 99.9999 }], ["sodium beside dry citric acid", { "sodium-metal": 50, "citric-acid": 50 }],
  ])("%s is not one of them", (_, parts, conditions) => expect(product(parts, conditions)).not.toBe("dangerous"));
});

describe("how dangerous a trace is", () => {
  const hazard = (id: string, pct: number) => simulate(mix({ [id]: pct, water: 100 - pct }), "en").wetToxicity;
  it("radiation counts however little there is", () => {
    for (const id of ["element-po", "element-pu", "element-ra"]) expect(hazard(id, 0.0001), id).toBe(3);
    expect(simulate(mix({ "element-pu": 0.0001, water: 99.9999 }), "en").warnings.some((item) => /radioactive/.test(item.text))).toBe(true);
  });
  it("the worst poisons count from a tenth of a percent, and less below that", () => {
    for (const { id } of benchLibrary.filter((item) => item.toxicity === 3 && ["glutaraldehyde", "element-hg"].includes(item.id))) expect([0.4, 0.1, 0.05, 0.005, 0.0001].map((pct) => hazard(id, pct)), id).toEqual([3, 3, 2, 1, 0]);
    // C9-17: methanol left this list. Its label has limits of its own: damage to organs from 10 %, "may cause" from 3 %
    // (CLP Annex VI). Under 3 % in water it is not classed, where the model had it toxic from a tenth of a percent.
    expect([15, 5, 1, 0.4].map((pct) => hazard("methanol", pct))).toEqual([3, 2, 1, 0]);
    expect([5, 0.1].map((pct) => hazard("cacl2", pct))).toEqual([1, 0]);
  });
});
