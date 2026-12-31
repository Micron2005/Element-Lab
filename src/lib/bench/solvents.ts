export const WATERY: readonly string[] = ["water", "acetic-acid"];
/** The liquids of the bench that dissolve each chain former. */
export const solutionSolvents: Record<string, readonly string[]> = {
  "spider-silk": [...WATERY, "hfip", "formic-acid"],
  "silk-fibroin": [...WATERY, "hfip", "formic-acid"],
  pva: WATERY,
  alginate: WATERY,
  chitosan: [...WATERY, "formic-acid"],
  // Gelatin threads are spun from formic acid, and from HFIP as collagen is.
  gelatin: [...WATERY, "formic-acid", "hfip"],
  mfp5: WATERY,
  collagen: [...WATERY, "hfip"],
  casein: WATERY,
  "whey-protein": WATERY,
  "soy-protein": WATERY,
  zein: ["ethanol", "hfip"],
  keratin: ["hfip"],
  "hyaluronic-acid": WATERY,
  nylon66: ["hfip", "formic-acid"],
};
