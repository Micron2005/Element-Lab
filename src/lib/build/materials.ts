import type { Making } from "./types";

export type MaterialId =
  | "pla" | "petg" | "abs" | "nylon" | "pc" | "tpu" | "acrylic" | "fr4"
  | "aluminium" | "steel" | "stainless" | "brass" | "titanium" | "pine" | "plywood";

export type Family = "plastic" | "rubbery" | "metal" | "wood";

/** One way of making a material, at the weak end of what is published. Strengths in MPa. */
export interface Grade {
  /** Pull it can take before it stays bent or breaks, along its strong direction. */
  along: number;
  /** The same across printed layers or across the grain. */
  across: number;
  /** Stiffness in GPa, or null where the simple formulas do not hold. */
  stiffnessGPa: number | null;
  /** Thinnest and thickest sensible wall, mm. */
  minWall: number;
  maxWall?: number;
  /** Stiffness left when it bends across its grain. */
  stiffAcross?: number;
  /** True when `across` is the app's own estimate. */
  acrossGuess?: boolean;
  /** Set when choosing this way swaps in another alloy or grade. */
  swap?: "a356" | "cf8";
  sources: string[];
}

export interface Material {
  id: MaterialId;
  family: Family;
  density: number;
  /** Where it starts to go soft, °C. */
  softC: number;
  /** Rough price of the stock, US dollars per kg. An app estimate. */
  costPerKg: number;
  /** Part of the quick strength it keeps under a load that never lets up. */
  longTerm: number;
  longTermGuess: boolean;
  makings: Partial<Record<Making, Grade>>;
  /** Shapes in structures.data.json, or an element symbol after "el:". */
  atoms: string;
  colour: string;
}

const PRUSA_PLA = "https://www.matterhackers.com/r/xFvGl8";
const PRUSA_PETG = "https://www.3dprintergear.com.au/assets/files/technical-data-sheet%20(1).pdf";
const POLY_ABS = "https://cdn.shopify.com/s/files/1/0789/2979/files/PolyLite_ABS_TDS_V5.2.pdf";
const POLY_PC = "https://polymaker.com/wp-content/tech-docs/PolyMax_PC_PIS_EN_V1.1.pdf";
const POLY_TABLE = "https://wiki.polymaker.com/polymaker-products/polymaker-filaments/technical-data-at-a-glance";
const POLY_TPU = "https://cdn.shopify.com/s/files/1/1339/4265/files/Polymaker_PolyFlex_TPU95_TDS_V4.pdf";
const NYLON = "https://www.protolabs.com/media/slyigq1s/2026-026-cnc-material-data-sheet_nylon-6-6.pdf";
const LEXAN = "https://www.boedeker.com/Product/Lexan-9034";
const ACRYLIC = "https://plaskolite.com/docs/default-source/bro/bro068_psk_guide_us.pdf";
const FR4 = "https://www.boedeker.com/Product/G-10-FR-4-Natural";
const FR4_TDS = "https://www.electro-tech-online.com/custompdfs/2010/08/Phenolic_G10_FR4.pdf";
const AL6061 = "https://quickparts.com/wp-content/uploads/2024/05/Aluminum-6061.pdf";
const A356 = "https://batesvilleproducts.com/resource/comparing-casting-alloys/";
const A36 = "https://www.azom.com/article.aspx?ArticleID=6117";
const SS304 = "https://www.azom.com/properties.aspx?ArticleID=965";
const CF8 = "https://www.totalmateria.com/en-us/material/1260377";
const C360 = "https://alloys.copper.org/alloy/C36000";
const TI64 = "https://docs.rs-online.com/adc1/A700000015817787.pdf";
const TI64_E = "https://www.aerospacemetals.com/wp-content/uploads/2023/07/Titanium-Ti-6Al-4V-Grade-5-Annealed.pdf";
const WOOD = "https://research.fs.usda.gov/download/treesearch/62244.pdf";
const PLY = "https://koskisen.fi/wp-content/uploads/materials/Handbook-of-Finnish-Plywood.pdf";
const WALLS_PRINT = "https://www.hubs.com/knowledge-base/key-design-considerations-3d-printing/";
const WALLS_MOULD = "https://www.protolabs.com/services/injection-molding/plastic-injection-molding/design-guidelines/";
/** 14 CFR 25.621 asks for 1.25 times the strength from ordinary inspected castings. */
export const CASTING_SOURCE = "https://www.law.cornell.edu/cfr/text/14/25.621";
export const CASTING_ALLOWANCE = 1 / 1.25;
/** Where no maker publishes strength between layers. PLA and PETG measure a little over a third. */
const LAYER_GUESS = 1 / 3;

const printed = (along: number, across: number | null, stiffnessGPa: number | null, ...sources: string[]): Grade => ({
  along, across: across ?? along * LAYER_GUESS, stiffnessGPa, minWall: 0.8, sources: [...sources, WALLS_PRINT], ...(across === null ? { acrossGuess: true } : {}),
});
const cut = (strength: number, stiffnessGPa: number | null, minWall: number, ...sources: string[]): Grade => ({ along: strength, across: strength, stiffnessGPa, minWall, sources });
const moulded = (strength: number, stiffnessGPa: number | null, minWall: number, maxWall: number, ...sources: string[]): Grade => ({
  along: strength, across: strength, stiffnessGPa, minWall, maxWall, sources: [...sources, WALLS_MOULD, CASTING_SOURCE],
});

const IN = 25.4;

export const MATERIALS: Record<MaterialId, Material> = {
  pla: { id: "pla", family: "plastic", density: 1.24, softC: 55, costPerKg: 20, longTerm: 0.25, longTermGuess: true, atoms: "build:pla", colour: "#7fc8a9",
    makings: { printed: printed(48, 14, 2.2, PRUSA_PLA), moulded: moulded(48, 2.2, 0.8, 3.8, PRUSA_PLA) } },
  petg: { id: "petg", family: "plastic", density: 1.27, softC: 68, costPerKg: 22, longTerm: 0.25, longTermGuess: true, atoms: "build:petg", colour: "#5fb3d9",
    makings: { printed: printed(45, 14, 1.4, PRUSA_PETG), cut: cut(45, 1.4, 0.8, PRUSA_PETG), moulded: moulded(45, 1.4, 0.025 * IN, 0.125 * IN, PRUSA_PETG) } },
  abs: { id: "abs", family: "plastic", density: 1.12, softC: 98, costPerKg: 22, longTerm: 0.25, longTermGuess: true, atoms: "build:abs", colour: "#d8d2c0",
    makings: { printed: printed(32.5, 24.6, 1.89, POLY_ABS), cut: cut(32.5, 1.89, 0.8, POLY_ABS), moulded: moulded(32.5, 1.89, 0.045 * IN, 0.14 * IN, POLY_ABS) } },
  nylon: { id: "nylon", family: "plastic", density: 1.14, softC: 90, costPerKg: 45, longTerm: 0.25, longTermGuess: true, atoms: "nylon66", colour: "#e9e4d4",
    makings: { printed: printed(55, null, 1.4, POLY_TABLE), cut: cut(55, 1.4, 0.8, NYLON), moulded: moulded(55, 1.4, 0.03 * IN, 0.115 * IN, NYLON) } },
  pc: { id: "pc", family: "plastic", density: 1.19, softC: 112, costPerKg: 40, longTerm: 0.25, longTermGuess: true, atoms: "build:pc", colour: "#b9cfe0",
    makings: { printed: printed(53, null, 1.98, POLY_PC, POLY_TABLE), cut: cut(62, 2.38, 0.8, LEXAN), moulded: moulded(62, 2.38, 0.04 * IN, 0.15 * IN, LEXAN) } },
  tpu: { id: "tpu", family: "rubbery", density: 1.2, softC: 80, costPerKg: 35, longTerm: 0.25, longTermGuess: true, atoms: "build:tpu", colour: "#e08b6d",
    makings: { printed: printed(26, null, null, POLY_TPU), moulded: moulded(26, null, 0.08 * IN, 0.75 * IN, POLY_TPU) } },
  acrylic: { id: "acrylic", family: "plastic", density: 1.19, softC: 80, costPerKg: 15, longTerm: 10.4 / 76, longTermGuess: false, atoms: "build:acrylic", colour: "#cfe8ef",
    makings: { cut: cut(76, 3.38, 1.5, ACRYLIC, "https://www.interstateplastics.com/materialspecs/cast-acrylic-product-info-062718.pdf"), moulded: moulded(76, 3.38, 0.025 * IN, 0.5 * IN, ACRYLIC) } },
  fr4: { id: "fr4", family: "plastic", density: 1.8, softC: 120, costPerKg: 25, longTerm: 0.25, longTermGuess: true, atoms: "silica", colour: "#3f8f6b",
    makings: { cut: cut(241, 16.5, 0.2, FR4, FR4_TDS) } },
  aluminium: { id: "aluminium", family: "metal", density: 2.7, softC: 170, costPerKg: 8, longTerm: 1, longTermGuess: false, atoms: "el:Al", colour: "#c7ccd1",
    makings: { cut: cut(276, 68.9, 0.8, AL6061), moulded: { ...moulded(180, 68.9, 2, 12, A356), swap: "a356" } } },
  steel: { id: "steel", family: "metal", density: 7.85, softC: 400, costPerKg: 2.5, longTerm: 1, longTermGuess: false, atoms: "el:Fe", colour: "#8c959c",
    makings: { cut: cut(250, 200, 0.5, A36) } },
  stainless: { id: "stainless", family: "metal", density: 8, softC: 750, costPerKg: 6, longTerm: 1, longTermGuess: false, atoms: "build:stainless", colour: "#b4bcc2",
    makings: { cut: cut(205, 190, 0.5, SS304), moulded: { ...moulded(205, 190, 3, 25, CF8), swap: "cf8" } } },
  brass: { id: "brass", family: "metal", density: 8.5, softC: 200, costPerKg: 11, longTerm: 1, longTermGuess: false, atoms: "el:Cu", colour: "#cda94f",
    makings: { cut: cut(124, 96.5, 0.5, C360) } },
  titanium: { id: "titanium", family: "metal", density: 4.43, softC: 330, costPerKg: 60, longTerm: 1, longTermGuess: false, atoms: "el:Ti", colour: "#a59f98",
    makings: { cut: cut(825, 113.8, 0.8, TI64, TI64_E) } },
  pine: { id: "pine", family: "wood", density: 0.35, softC: 100, costPerKg: 4, longTerm: 0.6, longTermGuess: false, atoms: "cnf", colour: "#d9b27c",
    makings: { cut: cut(59, 8.5, 3, WOOD) } },
  plywood: { id: "plywood", family: "wood", density: 0.68, softC: 100, costPerKg: 6, longTerm: 0.6, longTermGuess: false, atoms: "cnf", colour: "#e0c391",
    makings: { cut: cut(37, 9.2, 3, PLY, WOOD) } },
};
// Wood is far weaker, and bends far more, across its grain. Plywood's figures are for the thinnest (three-layer) sheet.
Object.assign(MATERIALS.pine.makings.cut!, { across: 2.1, stiffAcross: 0.04 });
Object.assign(MATERIALS.plywood.makings.cut!, { across: 10.6, stiffAcross: 0.06 });

export const MATERIAL_IDS = Object.keys(MATERIALS) as MaterialId[];
export const MAKINGS: Making[] = ["printed", "cut", "moulded"];
export const isMaterial = (id: string): id is MaterialId => Object.hasOwn(MATERIALS, id);

export interface Glue {
  id: string;
  /** Sideways pull each square millimetre holds, N, at the weak end, by what is glued. */
  metal: number;
  plastic: number;
  source?: string;
}

/** Makers publish glue strength for clean, sanded surfaces. Unknown pairs are left out, not guessed. */
export const GLUES: Record<string, Glue> = {
  epoxy: { id: "epoxy", metal: 14, plastic: 3, source: "https://cdn.shopify.com/s/files/1/0193/1996/files/3M_DP420_Epoxy_TDS.pdf" },
};
/** Plastics 3M measured with this glue. Others are reported as unknown. */
export const GLUE_TESTED = new Set<string>(["abs", "pc", "aluminium", "steel", "stainless"]);

// ---- Liquids that attack materials -------------------------------------------------------------------------------

const PLASTIC_CHART = "https://ehs.web.baylor.edu/sites/g/files/ecbvkj1581/files/2024-02/fisher-chemical-chemical-resistance-of-plastic-technical-bulletin.pdf";
const PLASTIC_CHART_2 = "https://www.professionalplastics.com/professionalplastics/content/downloads/ChemicalResistanceChartofPlastics.pdf";
const METAL_CHART = "https://www.engineeringtoolbox.com/metal-corrosion-resistance-d_491.html";
export const ATTACK_SOURCES = { plastic: [PLASTIC_CHART, PLASTIC_CHART_2], metal: [METAL_CHART, "https://www.calpaclab.com/aluminum-chemical-compatibility-chart"] };

/** ok: listed as fine. care: some effect. bad: listed as not for use. Missing means nobody was found to have listed it. */
export type Attack = "ok" | "care" | "bad";
type Row = Partial<Record<MaterialId, Attack>>;

/**
 * Only what the charts list, plus three plain facts: PLA slowly breaks down in water, and aluminium and brass hold drinking water.
 * A pair nobody was found to have listed stays missing, and the tests then say "unknown".
 */
const CLASSES: Record<string, Row> = {
  water: { petg: "ok", abs: "ok", nylon: "care", pc: "ok", tpu: "ok", acrylic: "ok", pla: "care", steel: "care", stainless: "ok", titanium: "ok", aluminium: "ok", brass: "ok" },
  alcohol: { petg: "ok", abs: "care", nylon: "care", pc: "ok", tpu: "care", acrylic: "bad", steel: "ok", stainless: "ok", titanium: "ok" },
  "weak-acid": { petg: "ok", abs: "ok", nylon: "care", pc: "ok", tpu: "ok", acrylic: "ok", steel: "bad", stainless: "care", titanium: "ok" },
  "strong-acid": { petg: "bad", abs: "care", nylon: "bad", pc: "bad", tpu: "care", acrylic: "bad", steel: "bad", stainless: "care", titanium: "care" },
  base: { petg: "bad", abs: "ok", nylon: "care", pc: "bad", tpu: "bad", acrylic: "care", steel: "ok", stainless: "ok", titanium: "ok", aluminium: "bad" },
  oxidiser: { petg: "bad", nylon: "bad", pc: "bad", tpu: "bad", acrylic: "bad", steel: "care", stainless: "ok", titanium: "ok" },
  "iron-chloride": { steel: "bad", stainless: "bad", titanium: "ok", aluminium: "bad" },
  salt: { steel: "bad", stainless: "care", titanium: "ok" },
  oil: { steel: "ok", stainless: "ok", titanium: "ok" },
};

/** Strong enough from this percentage of the mix up. Below it a chemical counts as its weak form, or as nothing. */
const LIQUID_CLASS: Record<string, { from: number; cls: string; weak?: string }> = {
  water: { from: 1, cls: "water" }, oil: { from: 1, cls: "oil" },
  ethanol: { from: 5, cls: "alcohol" }, methanol: { from: 5, cls: "alcohol" }, isopropanol: { from: 5, cls: "alcohol" }, hfip: { from: 1, cls: "strong-acid" },
  "acetic-acid": { from: 30, cls: "strong-acid", weak: "weak-acid" }, "formic-acid": { from: 30, cls: "strong-acid", weak: "weak-acid" }, "citric-acid": { from: 60, cls: "strong-acid", weak: "weak-acid" },
  "sodium-hydroxide": { from: 0.5, cls: "base" }, "hydrogen-peroxide": { from: 3, cls: "oxidiser" },
  fecl3: { from: 0.1, cls: "iron-chloride" }, nacl: { from: 0.5, cls: "salt" }, kcl: { from: 0.5, cls: "salt" }, cacl2: { from: 0.5, cls: "salt" }, zncl2: { from: 0.1, cls: "iron-chloride" },
};

/** Solids that only sit in a mix or make it thicker. Everything else without a chart entry is reported as unknown. */
export const HARMLESS = new Set([
  "graphene", "graphene-oxide", "cnt", "cnf", "silica", "caco3", "zno", "gold-np", "silver-np", "iron-powder",
  "spider-silk", "silk-fibroin", "collagen", "gelatin", "casein", "whey-protein", "soy-protein", "zein", "keratin", "elastin-like", "mfp5",
  "transglutaminase", "tyrosinase", "laccase", "hrp", "trypsin", "papain", "proteinase-k",
  "pva", "alginate", "chitosan", "nylon66", "hyaluronic-acid", "sorbitol",
]);

export interface AttackResult {
  worst: Attack;
  by: string[];
  unknown: string[];
}

/** What a mix does to a material. `parts` are ingredient ids with their share in percent. */
export function attackOn(material: MaterialId, parts: readonly { id: string; pct: number }[]): AttackResult {
  const rank: Attack[] = ["ok", "care", "bad"];
  const out: AttackResult = { worst: "ok", by: [], unknown: [] };
  for (const { id, pct } of parts) {
    if (!(pct > 0)) continue;
    const entry = LIQUID_CLASS[id];
    if (!entry) {
      if (!HARMLESS.has(id)) out.unknown.push(id);
      continue;
    }
    const cls = pct >= entry.from ? entry.cls : entry.weak;
    if (!cls) continue;
    const found = CLASSES[cls][material];
    if (!found) out.unknown.push(id);
    else if (rank.indexOf(found) > rank.indexOf(out.worst)) Object.assign(out, { worst: found, by: [id] });
    else if (found === out.worst && found !== "ok") out.by.push(id);
  }
  return out;
}
