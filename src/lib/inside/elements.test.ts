import { describe, expect, it } from "vitest";
import { ELEMENT_COUNT, atomicNumber, elementFacts } from "./elements";

describe("commonest isotope", () => {
  it.each([["H", 0], ["Fe", 30], ["Cu", 34], ["Ag", 60], ["U", 146]])("gives %s its usual neutron count", (symbol, neutrons) => {
    expect(elementFacts(atomicNumber(symbol)!, "en").neutrons).toBe(neutrons);
  });

  it("gives every element a whole neutron count", () => {
    for (let z = 1; z <= ELEMENT_COUNT; z += 1) {
      const { neutrons } = elementFacts(z, "en");
      expect(Number.isInteger(neutrons) && neutrons >= 0, `Z=${z}`).toBe(true);
    }
  });
});

describe("facts that are easy to get wrong", () => {
  const facts = (symbol: string) => elementFacts(atomicNumber(symbol)!, "en");
  it("arsenic turns straight to gas, and no element melts after it boils", () => {
    expect(facts("As")).toMatchObject({ sublimesC: 616, meltC: undefined, boilC: undefined });
    for (let z = 1; z <= ELEMENT_COUNT; z += 1) {
      const { meltC, boilC, symbol } = elementFacts(z, "en");
      if (meltC !== undefined && boilC !== undefined) expect(meltC, symbol).toBeLessThan(boilC);
    }
  });
  it("nobelium is usually 2+, its neighbours 3+", () => {
    expect(["Md", "No", "Lr"].map((symbol) => facts(symbol).charges)).toEqual([[3], [2], [3]]);
  });
});
