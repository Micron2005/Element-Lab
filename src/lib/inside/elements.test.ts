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
