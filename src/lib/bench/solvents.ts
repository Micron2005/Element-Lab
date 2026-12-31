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

/**
 * C11-5: how much of a chain former its liquid takes, in parts of 100 of the two together. `usual` is the range
 * solutions are worked at; above `ceiling` it is a stiff paste that cannot be poured or spun, and the model treats
 * the chain former as not dissolved. Sources, from memory where no paper is named:
 * - alginate: spun from 2 to 6 % solutions, thick to stir at 8 (Qin, Polym. Int. 57, 171, 2008).
 * - chitosan: 3 to 5 % in dilute acetic acid (East and Qin, J. Appl. Polym. Sci. 50, 1773, 1993, spun 5 %).
 * - PVA: films are cast from 5 to 20 %, fibre dopes go to 30 (Sakurada, "Polyvinyl Alcohol Fibers", 1985).
 * - silk fibroin: 10 to 30 %; the silkworm's gland holds about 26 to 30.
 * - spider silk: made in the laboratory it is worked at 10 to 30 %; the spider's gland holds about 50 % weight in
 *   volume (Hijirida and others, Biophys. J. 71, 3442, 1996; Vollrath and Knight, Nature 410, 541, 2001).
 * - gelatin: 5 to 40 % (capsule dips are 30 to 40); hide glue, a gelatin, is made up at one part to one of water.
 * - collagen: a true solution only at about 1 % in dilute acid (Kato and Silver, Biomaterials 11, 169, 1990, pushed
 *   out 1 %); the acid-swollen dough that sausage casings are made of is 4 to 6 %.
 * The rest are round figures from memory, set so that no paste passes for a solution; none is from a table:
 * - hyaluronic acid: 0.5 to 2 % (skin fillers are 2 to 2.5 % and already a stiff gel); the ceiling is 5.
 * - casein (as caseinate) 10 to 20 %, like honey at 20; soy protein 5 to 15 %; whey protein 10 to 30 %.
 * - zein in strong alcohol 10 to 30 %, and coating and spinning dopes go to 40 or 50.
 * - nylon 6,6 in formic acid 10 to 20 % for spinning; keratin in HFIP 5 to 15 %.
 * - mussel foot protein: made in the laboratory it is worked at 5 to 25 %.
 */
export const DOPE_RANGE: Record<string, { usual: readonly [number, number]; ceiling: number }> = {
  alginate: { usual: [2, 8], ceiling: 10 },
  chitosan: { usual: [3, 5], ceiling: 8 },
  pva: { usual: [5, 20], ceiling: 30 },
  "silk-fibroin": { usual: [10, 30], ceiling: 30 },
  "spider-silk": { usual: [10, 30], ceiling: 50 },
  gelatin: { usual: [5, 40], ceiling: 50 },
  collagen: { usual: [0.5, 1], ceiling: 6 },
  "hyaluronic-acid": { usual: [0.5, 2], ceiling: 5 },
  casein: { usual: [10, 20], ceiling: 30 },
  "soy-protein": { usual: [5, 15], ceiling: 25 },
  "whey-protein": { usual: [10, 30], ceiling: 45 },
  zein: { usual: [10, 30], ceiling: 50 },
  nylon66: { usual: [10, 20], ceiling: 30 },
  keratin: { usual: [5, 15], ceiling: 25 },
  mfp5: { usual: [5, 25], ceiling: 40 },
};
/**
 * Collagen dissolves in dilute acid, not in plain water: acid-soluble collagen is taken up at pH 2 to 4, and near
 * neutral it comes out as fibrils (the same fact the bath rule uses). The model draws the line at pH 4.5.
 */
export const COLLAGEN_DISSOLVES_BELOW_PH = 4.5;
/**
 * Heated in water, collagen comes apart into gelatin. Dissolved collagen unfolds near 40 °C; hide and bone are
 * cooked at 60 to 90 °C for hours to make gelatin (from memory). From this temperature the model takes it as dissolved.
 */
export const COLLAGEN_TO_GELATIN_C = 60;
