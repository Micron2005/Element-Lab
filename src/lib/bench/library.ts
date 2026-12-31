import { byId, localizeIngredient, localizeIngredientFormula } from "../ingredients";
import { LOCALES, tr, type Locale, type MessageKey } from "../i18n";
import { BENCH_LIBRARY_TEXT_ES } from "../i18n/data/es/benchLibrary";
import { CUSTOM_PREFIX } from "./custom";
import { elementIngredients, elementIngredientText, elementSymbolOf } from "./elementIngredients";
import type { BenchIngredient, Category, Experiment, Hazard, Tag, WaterBehavior } from "./types";
import type { Ingredient } from "../ingredients";

type IngredientOptions = Partial<
  Pick<
    BenchIngredient,
    | "tensileMPa"
    | "elongationPct"
    | "tack"
    | "density"
    | "costPerKg"
    | "toxicity"
    | "skin"
    | "edible"
    | "water"
    | "biodegradable"
    | "acidBase"
    | "viscosityPas"
    | "surfaceTensionNm"
    | "volatile"
    | "boilC"
    | "enzyme"
    | "dissolvesOnlyBelowPH"
    | "foodAtAnyShare"
    | "edibleUpToPct"
    | "notes"
    | "bonding"
    | "pubchemName"
  >
>;

const legacy = (
  id: string,
  category: Category,
  tags: Tag[],
  options: IngredientOptions = {},
): BenchIngredient => {
  const source = (byId as Record<string, Ingredient>)[id];
  if (!source) throw new Error(`UNKNOWN_LEGACY_INGREDIENT:${id}`);
  return {
    id,
    name: source.name,
    category,
    formula: source.formula,
    pubchemName: source.pubchemName,
    tags,
    tensileMPa: source.tensileMPa,
    elongationPct: source.elongationPct,
    tack: source.tack,
    density: source.density,
    costPerKg: source.costPerKg,
    toxicity: source.toxicity,
    skin: source.skin,
    edible: source.edible,
    edibleUpToPct: source.edibleUpToPct,
    foodAtAnyShare: source.foodAtAnyShare,
    water: source.water,
    biodegradable: source.biodegradable,
    notes: source.notes,
    bonding: source.bonding,
    ...options,
  };
};

const added = (
  id: string,
  name: string,
  category: Category,
  formula: string,
  tags: Tag[],
  options: IngredientOptions & {
    density?: number;
    toxicity?: Hazard;
    skin?: Hazard;
    edible?: boolean;
    water?: WaterBehavior;
    biodegradable?: boolean;
    costPerKg?: number;
    notes: string;
    bonding: string;
  },
): BenchIngredient => ({
  id,
  name,
  category,
  formula,
  tags,
  tack: 0,
  density: 1,
  costPerKg: 0,
  toxicity: 1,
  skin: 1,
  edible: false,
  water: "resists",
  biodegradable: false,
  ...options,
});

export const benchLibrary: BenchIngredient[] = [
  added("graphene", "Graphene (carbon)", "element", "C", ["inert"], {
    density: 2.2,
    costPerKg: 1000,
    toxicity: 1,
    skin: 1,
    notes: "A very strong carbon sheet; modeled here only as a reinforcing filler.",
    bonding: "Sheets can reinforce a compatible polymer when they are well dispersed.",
  }),
  added("cnt", "Carbon nanotubes", "element", "C", ["inert"], {
    density: 1.8,
    costPerKg: 2000,
    toxicity: 2,
    skin: 2,
    notes: "Nanoscale carbon tubes; reinforcement is limited by agglomeration.",
    bonding: "Physical reinforcement in the filler rule; no chemical bond is assumed.",
  }),
  added("silica", "Silicon dioxide nanoparticles", "element", "SiO₂", ["inert"], {
    density: 2.2,
    costPerKg: 20,
    toxicity: 1,
    skin: 1,
    notes: "Silica nanoparticles are treated as a dispersed filler.",
    bonding: "Physical reinforcement only; surface chemistry is not modeled.",
  }),
  added("iron-powder", "Iron powder", "element", "Fe", ["inert"], {
    density: 7.87,
    costPerKg: 3,
    toxicity: 1,
    skin: 1,
    notes: "An inert filler in this model; acids can produce hydrogen gas.",
    bonding: "No bond is assumed unless a modeled acid reaction is present.",
  }),
  added("sulfur", "Sulfur", "element", "S₈", ["inert"], {
    density: 2.07,
    costPerKg: 1,
    toxicity: 1,
    skin: 1,
    notes: "Sulfur does not vulcanize latex at room temperature.",
    bonding: "Heat enables sulfur crosslinks in natural latex.",
  }),
  added("zno", "Zinc oxide", "element", "ZnO", ["inert"], {
    density: 5.6,
    costPerKg: 3,
    toxicity: 1,
    skin: 1,
    notes: "Zinc oxide can lower the modeled latex vulcanization temperature.",
    bonding: "Acts as an activator in the latex-and-sulfur rule.",
  }),
  added("silver-np", "Silver nanoparticles", "element", "Ag", ["inert"], {
    density: 10.5,
    costPerKg: 500,
    toxicity: 2,
    skin: 1,
    notes: "Antimicrobial filler; nanoparticle behavior is simplified.",
    bonding: "Physical reinforcement only; surface reactions are not modeled.",
  }),
  added("gold-np", "Gold nanoparticles", "element", "Au", ["inert"], {
    density: 19.3,
    costPerKg: 60000,
    toxicity: 1,
    skin: 1,
    notes: "A costly nanoparticle filler with a low modeled loading limit.",
    bonding: "Physical reinforcement only; surface reactions are not modeled.",
  }),
  added(
    "sodium-metal",
    "Sodium metal",
    "element",
    "Na",
    ["water-reactive"],
    {
      density: 0.97,
      costPerKg: 5,
      toxicity: 3,
      skin: 3,
      notes: "reacts violently with water — hydrogen fire risk",
      bonding: "Reacts violently with water and forms sodium hydroxide.",
      acidBase: { molPerPct: 0.435, pKas: [], cations: 1 },
    },
  ),

  legacy("cacl2", "salt", ["ionic-gelling", "cation-2plus"]),
  added("caco3", "Calcium carbonate", "salt", "CaCO₃", ["ionic-gelling", "cation-2plus"], {
    density: 2.71,
    costPerKg: 1,
    toxicity: 0,
    skin: 0,
    edible: true,
    water: "resists",
    biodegradable: true,
    notes: "Only supplies modeled calcium crosslinks below pH 6.",
    bonding: "Calcium ions can form ionic junctions with alginate in acidic conditions.",
  }),
  added("fecl3", "Iron(III) chloride", "salt", "FeCl₃", ["ionic-gelling", "cation-3plus"], {
    density: 2.9,
    costPerKg: 2,
    toxicity: 2,
    // C16: causes severe skin burns (H314, 75 % of notifiers; H302): ECHA C&L, https://pubchem.ncbi.nlm.nih.gov/compound/24380.
    skin: 3,
    water: "dissolves",
    biodegradable: true,
    notes: "Can crosslink alginate or coordinate with catechol groups.",
    bonding: "Iron(III) forms ionic alginate junctions and catechol coordination bonds.",
    acidBase: { molPerPct: 0.0617, pKas: [2.2] },
  }),
  added("zncl2", "Zinc chloride", "salt", "ZnCl₂", ["ionic-gelling", "cation-2plus"], {
    density: 2.9,
    costPerKg: 3,
    toxicity: 2,
    // C16: causes severe skin burns (H314, over 99.9 % of notifiers; H302): ECHA C&L, https://pubchem.ncbi.nlm.nih.gov/compound/5727.
    skin: 3,
    water: "dissolves",
    biodegradable: true,
    notes: "A zinc source for the simplified alginate crosslinking rule.",
    bonding: "Zinc ions form weaker ionic junctions with alginate.",
    acidBase: { molPerPct: 0.0734, pKas: [9] },
  }),
  added("cuso4", "Copper(II) sulfate", "salt", "CuSO₄", ["cation-2plus"], {
    density: 2.3,
    costPerKg: 2,
    toxicity: 2,
    skin: 2,
    water: "dissolves",
    biodegradable: true,
    notes: "Its interaction with most proteins is not modeled.",
    bonding: "No interaction is assumed unless a listed rule applies.",
    acidBase: { molPerPct: 0.0627, pKas: [8] },
  }),
  added("nacl", "Sodium chloride", "salt", "NaCl", ["inert"], {
    density: 2.16,
    costPerKg: 1,
    toxicity: 0,
    skin: 0,
    edible: true,
    water: "dissolves",
    biodegradable: true,
    notes: "Salt can affect ionic materials, but those effects are not modeled here.",
    bonding: "No specific crosslinking reaction is modeled.",
  }),
  added("sodium-citrate", "Sodium citrate", "salt", "Na₃C₆H₅O₇", ["carboxyl"], {
    density: 1.7,
    costPerKg: 2,
    toxicity: 0,
    skin: 0,
    edible: true,
    water: "dissolves",
    biodegradable: true,
    notes: "Can bind calcium and reduce alginate-calcium crosslink activity.",
    bonding: "Chelates calcium; also serves as the modeled ionic bath for chitosan.",
    acidBase: { molPerPct: 0.0387, pKas: [3.13, 4.76, 6.4], cations: 3 },
  }),
  added("kcl", "Potassium chloride", "salt", "KCl", ["inert"], {
    density: 1.98,
    costPerKg: 1,
    toxicity: 0,
    skin: 0,
    edible: true,
    water: "dissolves",
    biodegradable: true,
    notes: "Potassium chloride is a trigger for silk β-sheet formation in this model.",
    bonding: "A salt-triggered silk conformational change is approximated.",
  }),

  legacy("spider-silk", "protein", ["protein", "beta-sheet"]),
  legacy("silk-fibroin", "protein", [
    "protein",
    "lysine-glutamine",
    "tyrosine",
    "beta-sheet",
  ]),
  added("collagen", "Collagen", "protein", "Protein (collagen triple helix)", [
    "protein",
    "lysine-glutamine",
    "amine",
  ], {
    tensileMPa: 100,
    elongationPct: 15,
    density: 1.3,
    costPerKg: 50,
    toxicity: 0,
    skin: 0,
    edible: true,
    // C18: a food protein, eaten as a main ingredient.
    foodAtAnyShare: true,
    water: "swells",
    biodegradable: true,
    notes: "Approximate dry-film properties; collagen type and processing vary widely.",
    bonding: "Protein chains can form covalent links with transglutaminase or crosslinkers.",
  }),
  legacy("gelatin", "protein", [
    "protein",
    "lysine-glutamine",
    "amine",
    "tyrosine",
    "thermo-gel",
  ]),
  added("casein", "Casein", "protein", "Milk phosphoprotein", [
    "protein",
    "lysine-glutamine",
    "amine",
  ], {
    tensileMPa: 40,
    elongationPct: 5,
    density: 1.3,
    costPerKg: 8,
    toxicity: 0,
    skin: 0,
    edible: true,
    // C18: a food protein, eaten as a main ingredient.
    foodAtAnyShare: true,
    water: "swells",
    biodegradable: true,
    notes: "Approximate protein-film properties; composition and humidity matter.",
    bonding: "Can be crosslinked through lysine-glutamine sites or amine groups.",
  }),
  added("whey-protein", "Whey protein", "protein", "Milk protein mixture", [
    "protein",
    "lysine-glutamine",
  ], {
    tensileMPa: 25,
    elongationPct: 10,
    density: 1.3,
    costPerKg: 15,
    toxicity: 0,
    skin: 0,
    edible: true,
    // C18: a food protein, eaten as a main ingredient.
    foodAtAnyShare: true,
    water: "dissolves",
    biodegradable: true,
    notes: "Approximate film properties; real results depend on formulation.",
    bonding: "Transglutaminase can link compatible protein sites.",
  }),
  added("soy-protein", "Soy protein", "protein", "Plant protein mixture", [
    "protein",
    "lysine-glutamine",
  ], {
    tensileMPa: 30,
    elongationPct: 8,
    density: 1.3,
    costPerKg: 5,
    toxicity: 0,
    skin: 0,
    edible: true,
    // C18: a food protein, eaten as a main ingredient.
    foodAtAnyShare: true,
    water: "swells",
    biodegradable: true,
    notes: "Approximate protein-film properties; real results depend on processing.",
    bonding: "Transglutaminase can link compatible protein sites.",
  }),
  added("zein", "Zein", "protein", "Corn prolamin protein", ["protein"], {
    tensileMPa: 20,
    elongationPct: 4,
    density: 1.3,
    costPerKg: 25,
    toxicity: 0,
    skin: 0,
    edible: true,
    // C18: a food protein, eaten as a main ingredient.
    foodAtAnyShare: true,
    water: "resists",
    biodegradable: true,
    notes: "A water-resistant corn protein; approximate film properties.",
    bonding: "Protein chains form a film; detailed solvent effects are not modeled.",
  }),
  added("keratin", "Keratin", "protein", "Structural protein", [
    "protein",
    "lysine-glutamine",
    "thiol",
  ], {
    tensileMPa: 200,
    elongationPct: 25,
    density: 1.3,
    costPerKg: 30,
    toxicity: 0,
    skin: 0,
    edible: false,
    water: "resists",
    biodegradable: true,
    notes: "Approximate property values; keratin source and treatment vary.",
    bonding: "Protein chains can form transglutaminase links; disulfide chemistry is not modeled.",
  }),
  added("elastin-like", "Elastin-like polypeptide", "protein", "Repeating elastin-like peptide", [
    "protein",
    "elastomer",
  ], {
    tensileMPa: 2,
    elongationPct: 200,
    density: 1.2,
    costPerKg: 500,
    toxicity: 0,
    skin: 0,
    edible: false,
    water: "swells",
    biodegradable: true,
    notes: "Illustrative elastomeric protein values, not a material specification.",
    bonding: "Elastic protein chains; sequence-specific behavior is not modeled.",
  }),
  added("mfp5", "Mussel foot protein (mfp-5)", "protein", "Catechol-rich adhesive protein", [
    "protein",
    "catechol",
    "phenol",
    "amine",
  ], {
    tensileMPa: 15,
    elongationPct: 30,
    tack: 6,
    density: 1.3,
    costPerKg: 1000,
    toxicity: 0,
    skin: 0,
    edible: false,
    water: "resists",
    biodegradable: true,
    notes: "Catechol-rich mussel adhesive protein; oxidation is condition dependent.",
    bonding: "Catechol oxidation and iron coordination provide modeled adhesion.",
  }),

  added("transglutaminase", "Microbial transglutaminase", "enzyme", "Enzyme", ["inert"], {
    density: 1.2,
    costPerKg: 100,
    // C16: a food enzyme (used at up to about 1 %), so the mix stays food.
    // C9-5: its powder sensitises the airways as every enzyme powder does (H334, Resp. Sens. 1: the enzyme makers'
    // association AMFEP classes all enzymes so; from memory). On the app's scale that is 2, as for trypsin, papain,
    // tyrosinase and laccase: one rule for all enzyme powders.
    toxicity: 2,
    skin: 0,
    edible: true,
    water: "dissolves",
    biodegradable: true,
    enzyme: { optT: 50, minT: 5, denatureT: 65, optPH: 6, pHRange: [4, 9] },
    notes: "Activity is estimated from temperature, pH, and water content.",
    bonding: "Joins compatible protein chains at lysine and glutamine sites.",
  }),
  added("tyrosinase", "Tyrosinase", "enzyme", "Enzyme", ["inert"], {
    density: 1.2,
    costPerKg: 200,
    // C16: sensitises the airways as a powder (H334, Resp. Sens. 1), as enzyme powders in general (from memory).
    toxicity: 2,
    skin: 1,
    water: "dissolves",
    biodegradable: true,
    enzyme: { optT: 30, minT: 10, denatureT: 55, optPH: 6.5, pHRange: [5, 8], needsO2: true },
    notes: "Requires oxygen; estimated activity falls outside its temperature and pH window.",
    bonding: "Oxidizes phenol and catechol groups into reactive quinones.",
  }),
  added("laccase", "Laccase", "enzyme", "Enzyme", ["inert"], {
    density: 1.2,
    costPerKg: 200,
    // C16: sensitises the airways as a powder (H334, Resp. Sens. 1): Sigma-Aldrich 38429 and 53739 (laccase from Trametes versicolor).
    toxicity: 2,
    skin: 1,
    water: "dissolves",
    biodegradable: true,
    enzyme: { optT: 40, minT: 20, denatureT: 65, optPH: 5, pHRange: [3, 7], needsO2: true },
    notes: "Requires oxygen; estimated activity falls outside its temperature and pH window.",
    bonding: "Oxidizes phenol and catechol groups into reactive quinones.",
  }),
  added("hrp", "Horseradish peroxidase (HRP)", "enzyme", "Enzyme", ["inert"], {
    density: 1.2,
    costPerKg: 100,
    // C16: sensitises the airways as a powder (H334, Resp. Sens. 1) and skin (H317): Sigma-Aldrich 516531, Selleckchem, Glentham GZ9372. A laboratory enzyme, not a food.
    toxicity: 2,
    skin: 2,
    edible: false,
    water: "dissolves",
    biodegradable: true,
    enzyme: { optT: 30, minT: 10, denatureT: 60, optPH: 7, pHRange: [5, 9] },
    notes: "Requires a controlled small amount of hydrogen peroxide in this model.",
    bonding: "Peroxidase couples compatible phenol and tyrosine groups.",
  }),
  added("trypsin", "Trypsin", "enzyme", "Enzyme (protease)", ["protein"], {
    density: 1.2,
    costPerKg: 100,
    // C16: sensitises the airways as a powder (H334, Resp. Sens. 1), with H315, H319, H335: supplier sheets (Agilent 204310, SCIEX 4445250, EDQM).
    toxicity: 2,
    skin: 1,
    water: "dissolves",
    biodegradable: true,
    enzyme: { optT: 37, minT: 17, denatureT: 55, optPH: 8, pHRange: [7, 9] },
    notes: "Protease; high activity reduces modeled protein strength.",
    bonding: "Cuts protein chains rather than joining them.",
  }),
  added("papain", "Papain", "enzyme", "Enzyme (protease)", ["protein"], {
    density: 1.2,
    costPerKg: 100,
    // C16: sensitises the airways as a powder (H334, Resp. Sens. 1), as the other proteases (from memory).
    toxicity: 2,
    skin: 1,
    water: "dissolves",
    biodegradable: true,
    enzyme: { optT: 65, minT: 10, denatureT: 80, optPH: 6.5, pHRange: [5, 8] },
    notes: "Protease; high activity reduces modeled protein strength.",
    bonding: "Cuts protein chains rather than joining them.",
  }),
  added("proteinase-k", "Proteinase K", "enzyme", "Enzyme (protease)", ["protein"], {
    density: 1.2,
    costPerKg: 150,
    // C16: sensitises the airways as a powder (H334, Resp. Sens. 1), as the other proteases (from memory).
    toxicity: 2,
    skin: 1,
    water: "dissolves",
    biodegradable: true,
    enzyme: { optT: 55, minT: 20, denatureT: 70, optPH: 8, pHRange: [4, 12] },
    notes: "Protease; high activity reduces modeled protein strength.",
    bonding: "Cuts protein chains rather than joining them.",
  }),

  legacy("pva", "polymer", ["diol"]),
  legacy("alginate", "polymer", ["carboxyl"]),
  legacy("chitosan", "polymer", ["amine"], {
    dissolvesOnlyBelowPH: 6.5,
    acidBase: { molPerPct: 0.0528, pKas: [6.5], chargeProtonated: 1 },
  }),
  // C10-4: cured polyurethane glue is a rubber (it stretches to several times its length and comes back), so it
  // carries the elastomer tag: rubbery behaviour now goes by this tag, not by a stretch above 200 %.
  legacy("pu", "polymer", ["moisture-cure", "elastomer"], {
    viscosityPas: 5,
    surfaceTensionNm: 0.04,
    volatile: false,
  }),
  legacy("latex", "polymer", ["elastomer"], {
    viscosityPas: 0.05,
    surfaceTensionNm: 0.04,
    volatile: false,
  }),
  legacy("nylon66", "polymer", ["inert"]),
  legacy("cyanoacrylate", "polymer", ["water-reactive"], {
    viscosityPas: 0.005,
    surfaceTensionNm: 0.033,
    volatile: false,
  }),
  legacy("pib", "polymer", ["elastomer", "inert"]),
  legacy("cnf", "filler", ["inert"]),
  added("hyaluronic-acid", "Hyaluronic acid", "polymer", "Polysaccharide", [
    "carboxyl",
  ], {
    tensileMPa: 5,
    elongationPct: 20,
    density: 1.4,
    costPerKg: 100,
    toxicity: 0,
    skin: 0,
    edible: false,
    water: "swells",
    biodegradable: true,
    notes: "Hydrophilic polymer; the listed ionic crosslinking interactions are simplified.",
    bonding: "Carboxyl groups may participate in ionic interactions.",
  }),

  legacy("borax", "additive", ["inert"], {
    acidBase: { molPerPct: 0.0262, pKas: [9.24], sites: 4, cations: 2 },
  }),
  legacy("genipin", "additive", ["inert"]),
  legacy("glutaraldehyde", "additive", ["inert"]),
  legacy("dopamine", "additive", ["amine", "phenol", "catechol"], { water: "dissolves" }),
  added("hydrogen-peroxide", "Hydrogen peroxide", "additive", "H₂O₂", ["oxidizer"], {
    density: 1.45,
    costPerKg: 1,
    // C9-5: the neat liquid burns skin (H314, 99.6 % of notifiers) and may cause fire or explosion (H271, 90.4 %);
    // harmful if swallowed or inhaled (H302, H332): ECHA C&L, https://pubchem.ncbi.nlm.nih.gov/compound/784.
    // Thinned, its skin level follows its strength: see PEROXIDE_SKIN in simulate.ts.
    toxicity: 2,
    skin: 3,
    water: "dissolves",
    biodegradable: true,
    notes: "HRP activity is reduced above 1% modeled mix share.",
    bonding: "Provides oxidant for the HRP crosslinking rule.",
  }),
  legacy("glycerol", "additive", ["inert"], {
    viscosityPas: 1.41,
    surfaceTensionNm: 0.063,
    volatile: false,
  }),
  legacy("sorbitol", "additive", ["inert"]),
  legacy("graphene-oxide", "filler", ["inert"]),

  legacy("water", "solvent", ["inert"], {
    boilC: 100,
    viscosityPas: 0.00089,
    surfaceTensionNm: 0.072,
    volatile: true,
  }),
  legacy("ethanol", "solvent", ["inert"], {
    boilC: 78.4,
    viscosityPas: 0.0011,
    surfaceTensionNm: 0.022,
    volatile: true,
  }),
  added("methanol", "Methanol bath", "solvent", "CH₄O", ["inert"], {
    density: 0.79,
    costPerKg: 2,
    toxicity: 3,
    // C16: toxic in contact with skin (H311, 99.9 % of notifiers; H301, H331, H370): ECHA C&L, https://pubchem.ncbi.nlm.nih.gov/compound/887.
    skin: 3,
    water: "dissolves",
    biodegradable: true,
    boilC: 64.7,
    viscosityPas: 0.00054,
    surfaceTensionNm: 0.0226,
    volatile: true,
    notes: "A silk precipitation bath; toxic and not suitable for ingestion.",
    bonding: "Solvent exchange promotes silk chain association in the simplified model.",
  }),
  legacy("acetic-acid", "acid-base", ["inert"], {
    acidBase: { molPerPct: 0.00333, pKas: [4.76] },
    viscosityPas: 0.00113,
    surfaceTensionNm: 0.027,
    volatile: true,
  }),
  legacy("formic-acid", "acid-base", ["inert"], {
    acidBase: { molPerPct: 0.217, pKas: [3.75] },
    viscosityPas: 0.0016,
    surfaceTensionNm: 0.037,
    volatile: true,
  }),
  legacy("hfip", "solvent", ["inert"], {
    boilC: 58.2,
    viscosityPas: 0.0016,
    surfaceTensionNm: 0.016,
    volatile: true,
  }),
  added("sodium-hydroxide", "Sodium hydroxide", "acid-base", "NaOH", ["inert"], {
    density: 2.13,
    costPerKg: 1,
    toxicity: 3,
    skin: 3,
    water: "dissolves",
    biodegradable: true,
    acidBase: { molPerPct: 0.25, pKas: [], cations: 1 },
    notes: "Strong base; handling hazards are represented by the high skin rating.",
    bonding: "Raises pH as sodium and hydroxide ions enter the charge balance.",
  }),
  added("citric-acid", "Citric acid", "acid-base", "C₆H₈O₇", ["carboxyl"], {
    density: 1.66,
    costPerKg: 2,
    toxicity: 0,
    // C16: causes serious eye irritation (H319, 85 % of notifiers): ECHA C&L, https://pubchem.ncbi.nlm.nih.gov/compound/311. Still a food acid.
    skin: 1,
    edible: true,
    water: "dissolves",
    biodegradable: true,
    acidBase: { molPerPct: 0.0521, pKas: [3.13, 4.76, 6.4] },
    notes: "Acid component for the effective-pH estimate.",
    bonding: "Lowers effective pH and can bind metal ions; detailed equilibria are not modeled.",
  }),
  added("sodium-bicarbonate", "Sodium bicarbonate", "acid-base", "NaHCO₃", ["inert"], {
    density: 2.2,
    costPerKg: 1,
    toxicity: 0,
    skin: 0,
    edible: true,
    water: "dissolves",
    biodegradable: true,
    acidBase: { molPerPct: 0.119, pKas: [6.35, 10.33], cations: 1 },
    notes: "Can release carbon dioxide when mixed with an acid.",
    bonding: "Acid-base neutralization and bubbling are simplified.",
  }),
];

export const benchById: Record<string, BenchIngredient> = Object.fromEntries(
  [...benchLibrary, ...elementIngredients].map((ingredient) => [ingredient.id, ingredient]),
);

/** Everything that takes part in a run, with the bath when something is pushed into it. */
export function usedIn({ parts, conditions }: Experiment): string[] {
  const used = parts.filter(({ pct }) => pct > 0).map(({ id }) => id);
  if (conditions.forming === "extrude-bath" && conditions.bathId) used.push(conditions.bathId);
  return [...new Set(used)];
}
/** What of that is no longer there: an own ingredient that was deleted. */
export function missingFrom(experiment: Experiment): string[] {
  return usedIn(experiment).filter((id) => !benchById[id]);
}

/** The words an own ingredient gets when none are typed. They were kept in the language of that day. */
function ownWords(text: string, key: MessageKey, locale: Locale): string {
  return LOCALES.some((one) => tr(one, key) === text) ? tr(locale, key) : text;
}

export function localizeBenchIngredient(
  ingredient: BenchIngredient,
  locale: Locale,
): BenchIngredient {
  if (ingredient.id.startsWith(CUSTOM_PREFIX)) {
    const notes = ownWords(ingredient.notes, "bench.custom.notesDefault", locale);
    const bonding = ownWords(ingredient.bonding, "bench.custom.bondingDefault", locale);
    return notes === ingredient.notes && bonding === ingredient.bonding ? ingredient : { ...ingredient, notes, bonding };
  }
  if (locale !== "es") return ingredient;
  const symbol = elementSymbolOf(ingredient.id);
  if (symbol) return { ...ingredient, ...elementIngredientText(symbol, locale) };
  const source = byId[ingredient.id];
  const sourceText = source ? localizeIngredient(source, locale) : undefined;
  const overlay = BENCH_LIBRARY_TEXT_ES[ingredient.id];
  return {
    ...ingredient,
    ...(sourceText
      ? { name: sourceText.name, notes: sourceText.notes, bonding: sourceText.bonding }
      : {}),
    ...overlay,
  };
}

export function benchIngredientFormulaLabel(
  ingredient: Pick<BenchIngredient, "id" | "formula">,
  locale: Locale,
): string {
  if (locale !== "es" || ingredient.id.startsWith(CUSTOM_PREFIX)) return ingredient.formula;
  return localizeIngredientFormula(ingredient.formula, locale);
}

let customList: BenchIngredient[] = [];

export function setCustomIngredients(list: BenchIngredient[]): void {
  for (const id of Object.keys(benchById)) {
    if (id.startsWith(CUSTOM_PREFIX)) delete benchById[id];
  }
  customList = list.filter((ingredient) => ingredient.id.startsWith(CUSTOM_PREFIX));
  for (const ingredient of customList) {
    benchById[ingredient.id] = ingredient;
  }
}

export function customIngredients(): BenchIngredient[] {
  return customList;
}

export function allBenchIngredients(): BenchIngredient[] {
  return [...benchLibrary, ...elementIngredients, ...customList];
}

/** What the mix finder may try. The model gives pure elements no useful effect, so searching them wastes the budget. */
export function searchableBenchIngredients(): BenchIngredient[] {
  return [...benchLibrary, ...customList];
}
