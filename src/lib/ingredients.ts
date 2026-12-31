import type { Locale } from "./i18n";
import { INGREDIENT_TEXT_ES } from "./i18n/data/es/ingredients";

export type Role =
  | "polymer"
  | "crosslinker"
  | "adhesive"
  | "plasticizer"
  | "solvent"
  | "filler";

export type CureMechanism =
  | "evaporation"
  | "ionic-bath"
  | "moisture"
  | "anionic"
  | "shear"
  | "cooling"
  | "covalent"
  | "none";

export type Hazard = 0 | 1 | 2 | 3;

export interface Ingredient {
  id: string;
  name: string;
  role: Role;
  formula: string;
  /** Only for single compounds: PubChem's compound list has no polymers. */
  pubchemName?: string;
  /** Tensile strength of the cured solid, MPa (polymers / fillers). */
  tensileMPa?: number;
  /** Elongation at break, % (polymers). */
  elongationPct?: number;
  /** Stickiness 0-10. */
  tack: number;
  density: number;
  cure: CureMechanism[];
  /**
   * 0 safe, 1 mild, 2 harmful, 3 toxic. Held against the GHS classes of the substance (C16):
   * 3: toxic or fatal by any route (H300, H301, H310, H311, H330, H331), damage to organs (H370), or may damage fertility, cause cancer or genetic defects (H360, H350, H340);
   * 2: harmful (H302, H312, H332), sensitises the airways (H334), suspected of the long-term harms (H361, H351, H341), organ damage on repeated exposure (H373);
   * 1: irritant (H315, H319, H335) or simply not food; 0: not classified.
   * A value above what these classes give was left where the substance is corrosive or binds skin (lye, HFIP, superglue).
   */
  toxicity: Hazard;
  /** 3: burns or is toxic through skin (H314, H310, H311), or bonds skin; 2: sensitises skin or damages eyes (H317, H318, H312); 1: irritates skin or eyes (H315, H319); 0: none. */
  skin: Hazard;
  edible: boolean;
  /** The largest share of a mix, in percent, at which an edible ingredient is still food, where a figure is published (the source stands beside each). */
  edibleUpToPct?: number;
  /** A food eaten as a main ingredient (water, gelatin, milk and plant proteins, weak vinegar): any share of it is food. */
  foodAtAnyShare?: true;
  // Edible ingredients with neither have no published share. US food law lists them "with no limitation other than
  // current good manufacturing practice": citric acid (21 CFR 184.1033), sodium bicarbonate (184.1736) and potassium
  // chloride (184.1622), checked on ecfr.gov; table salt (182.1), sodium citrate (184.1751), calcium carbonate
  // (184.1191) and glycerin (182.1320), from memory. For those, and for chitosan, silk fibroin, cellulose fibres and
  // the enzyme, the Bench says above FOOD_MAIN_SHARE_PCT of a mix that the app does not know a safe share.
  /** How water treats the cured material. */
  water: "dissolves" | "swells" | "resists";
  biodegradable: boolean;
  costPerKg: number;
  bonding: string;
  notes: string;
}

const INGREDIENT_FORMULA_ES: Record<string, string> = {
  "Protein (Gly/Ala-rich repeats)": "Proteína (repeticiones ricas en Gly/Ala)",
  "Protein (Gly-Ala-Gly-Ala-Gly-Ser repeats)": "Proteína (repeticiones Gly-Ala-Gly-Ala-Gly-Ser)",
  "Protein (collagen-derived)": "Proteína (derivada del colágeno)",
  "-[NH-CO-O]- urethane links": "-[NH-CO-O]- enlaces de uretano",
  "(C5H8)n cis-polyisoprene": "(C5H8)n cis-poliisopreno",
  "C (oxidized sheets)": "C (láminas oxidadas)",
  "C2H4O2 in H2O": "C2H4O2 en H2O",
  "Protein (collagen triple helix)": "Proteína (triple hélice de colágeno)",
  "Milk phosphoprotein": "Fosfoproteína de la leche",
  "Milk protein mixture": "Mezcla de proteínas de la leche",
  "Plant protein mixture": "Mezcla de proteínas vegetales",
  Polysaccharide: "Polisacárido",
  "Corn prolamin protein": "Proteína prolamina del maíz",
  "Structural protein": "Proteína estructural",
  "Repeating elastin-like peptide": "Péptido repetitivo similar a elastina",
  "Catechol-rich adhesive protein": "Proteína adhesiva rica en catecol",
  Enzyme: "Enzima",
  "Enzyme (protease)": "Enzima (proteasa)",
};

export function localizeIngredientFormula(formula: string, locale: Locale): string {
  if (locale !== "es") return formula;
  return INGREDIENT_FORMULA_ES[formula] ?? formula.replace(/(\s)in(\s)/g, "$1en$2");
}

export const INGREDIENTS: Ingredient[] = [
  {
    id: "spider-silk",
    name: "Recombinant spider silk protein (MaSp)",
    role: "polymer",
    formula: "Protein (Gly/Ala-rich repeats)",
    tensileMPa: 1100,
    elongationPct: 30,
    tack: 1,
    density: 1.3,
    cure: ["shear", "evaporation"],
    toxicity: 0,
    skin: 0,
    // C16: a recombinant protein made for fibres; not an approved food (from memory).
    edible: false,
    water: "resists",
    biodegradable: true,
    costPerKg: 600,
    bonding:
      "Poly-alanine blocks stack into beta-sheet nanocrystals held by hydrogen bonds (the strength); glycine-rich regions form amorphous springs (the stretch). Shear and water loss while leaving the spinneret lock the beta-sheets in.",
    notes:
      "The real thing. Lab-spun fibers usually reach 300-1100 MPa; natural dragline silk ~1100 MPa. Expensive and hard to make in bulk.",
  },
  {
    id: "silk-fibroin",
    name: "Silkworm silk fibroin",
    role: "polymer",
    formula: "Protein (Gly-Ala-Gly-Ala-Gly-Ser repeats)",
    tensileMPa: 500,
    elongationPct: 18,
    tack: 1,
    density: 1.35,
    cure: ["shear", "evaporation"],
    toxicity: 0,
    skin: 0,
    edible: true,
    water: "resists",
    biodegradable: true,
    costPerKg: 150,
    bonding:
      "Same beta-sheet hydrogen-bond crystals as spider silk, but shorter and less elastic. Alcohol or shear converts the soluble random-coil form into insoluble beta-sheets.",
    notes:
      "Cheap source of silk protein (from cocoons). Regenerated fibroin fibers are weaker than natural ones.",
  },
  {
    id: "pva",
    name: "Polyvinyl alcohol (PVA)",
    role: "polymer",
    formula: "(C2H4O)n",
    tensileMPa: 60,
    elongationPct: 200,
    tack: 3,
    density: 1.19,
    cure: ["evaporation"],
    toxicity: 0,
    skin: 0,
    edible: false,
    water: "dissolves",
    biodegradable: true,
    costPerKg: 3,
    bonding:
      "Long carbon chains with an -OH on every other carbon. Chains hydrogen-bond to each other, and borate or other crosslinkers tie the -OH groups together.",
    notes: "Glue-stick and slime polymer. Cheap and safe but dissolves in water unless crosslinked.",
  },
  {
    id: "alginate",
    name: "Sodium alginate",
    role: "polymer",
    formula: "(C6H7NaO6)n",
    tensileMPa: 40,
    elongationPct: 10,
    tack: 2,
    density: 1.6,
    cure: ["ionic-bath"],
    toxicity: 0,
    skin: 0,
    edible: true,
    // C18: sodium alginate, 21 CFR 184.1724(c): at most 10 % of a food as served (hard candy); 6 % in pimento ribbon, 4 % in
    // gelatins and puddings, 1 % in other foods. https://www.ecfr.gov/current/title-21/section-184.1724
    edibleUpToPct: 10,
    // The sodium salt dissolves. Only the gel that calcium, iron, zinc or copper makes of it does not.
    water: "dissolves",
    biodegradable: true,
    costPerKg: 15,
    bonding:
      "Seaweed sugar chains with -COO- groups. Calcium ions (Ca2+) bridge two chains at once (the \"egg-box\" model), turning liquid into gel instantly.",
    notes: "Used for food spheres. Gels instantly in calcium, but the gel is brittle and weak when wet.",
  },
  {
    id: "gelatin",
    name: "Gelatin",
    role: "polymer",
    formula: "Protein (collagen-derived)",
    tensileMPa: 70,
    elongationPct: 8,
    tack: 4,
    density: 1.35,
    cure: ["cooling", "evaporation"],
    toxicity: 0,
    skin: 0,
    edible: true,
    // C18: a food eaten as a main ingredient (a jelly is 5 to 10 % gelatin, gummy sweets more).
    foodAtAnyShare: true,
    water: "dissolves",
    biodegradable: true,
    costPerKg: 10,
    bonding:
      "Protein chains reform collagen-like triple helices as they cool (physical gel). Melts again above ~35 C unless crosslinked.",
    notes: "Edible and sticky when warm, but melts near body temperature.",
  },
  {
    id: "chitosan",
    name: "Chitosan",
    role: "polymer",
    formula: "(C6H11NO4)n",
    tensileMPa: 80,
    elongationPct: 15,
    tack: 3,
    density: 1.4,
    cure: ["ionic-bath", "evaporation"],
    toxicity: 0,
    skin: 0,
    edible: true,
    water: "resists",
    biodegradable: true,
    costPerKg: 30,
    bonding:
      "Shellfish-shell sugar with -NH2 groups. Dissolves in weak acid (NH3+), and solidifies when the acid is neutralized or a negative crosslinker (tripolyphosphate, genipin) bridges the amines.",
    notes: "Must be dissolved in dilute acid (vinegar-strength). Mild antibacterial.",
  },
  {
    id: "pu",
    name: "Polyurethane prepolymer (moisture-cure)",
    role: "polymer",
    formula: "-[NH-CO-O]- urethane links",
    tensileMPa: 45,
    elongationPct: 550,
    tack: 6,
    density: 1.1,
    cure: ["moisture"],
    toxicity: 2,
    skin: 2,
    edible: false,
    water: "resists",
    biodegradable: false,
    costPerKg: 8,
    bonding:
      "Isocyanate (-NCO) ends react with water vapor in the air, releasing CO2 and forming urea links that join chains into a stretchy rubber network.",
    notes:
      "Cures from air humidity, so it must be stored sealed and dry. Uncured isocyanates are respiratory and skin sensitizers.",
  },
  {
    id: "latex",
    name: "Natural rubber latex",
    role: "polymer",
    formula: "(C5H8)n cis-polyisoprene",
    tensileMPa: 25,
    elongationPct: 800,
    tack: 7,
    density: 0.93,
    cure: ["evaporation"],
    toxicity: 1,
    skin: 2,
    edible: false,
    water: "resists",
    biodegradable: true,
    costPerKg: 2,
    bonding:
      "Rubber particles in water fuse when the water leaves; tangled polyisoprene chains slide and recoil, giving huge stretch.",
    notes: "Very stretchy and tacky. Common latex allergy; ammonia stabilizer smells.",
  },
  {
    id: "nylon66",
    name: "Nylon 6,6",
    role: "polymer",
    formula: "(C12H22N2O2)n",
    tensileMPa: 85,
    elongationPct: 60,
    tack: 0,
    density: 1.14,
    cure: ["cooling", "evaporation"],
    toxicity: 0,
    skin: 0,
    edible: false,
    water: "resists",
    biodegradable: false,
    costPerKg: 4,
    bonding:
      "Amide groups between chains hydrogen-bond into crystalline sheets. Drawn fibers align chains and reach ~900 MPa.",
    notes: "Bulk value shown; drawn fibers are 10x stronger. Needs melting (~260 C) or a harsh solvent to spin.",
  },
  {
    id: "dopamine",
    name: "Dopamine (mussel-glue chemistry)",
    role: "adhesive",
    formula: "C8H11NO2",
    pubchemName: "dopamine",
    tack: 8,
    density: 1.26,
    cure: ["covalent"],
    // C16: harmful if swallowed (H302) and suspected of damaging fertility or the unborn child (H361): ECHA C&L, https://pubchem.ncbi.nlm.nih.gov/compound/681.
    toxicity: 2,
    skin: 1,
    edible: false,
    water: "resists",
    biodegradable: true,
    costPerKg: 400,
    bonding:
      "Catechol groups grab almost any surface (hydrogen bonds, metal coordination, pi stacking) even when wet, like mussels on rocks. Oxidized catechols crosslink to protein amines.",
    notes: "Adds wet stickiness. Oxidizes (turns brown) in air at basic pH.",
  },
  {
    id: "cyanoacrylate",
    name: "Methyl cyanoacrylate (super glue)",
    role: "adhesive",
    formula: "C5H5NO2",
    pubchemName: "methyl cyanoacrylate",
    tensileMPa: 20,
    elongationPct: 2,
    tack: 10,
    density: 1.1,
    cure: ["anionic"],
    toxicity: 2,
    skin: 3,
    edible: false,
    water: "resists",
    biodegradable: false,
    costPerKg: 60,
    bonding:
      "Trace water (OH-) on any surface starts a chain reaction that links monomers in seconds. Bonds skin instantly.",
    notes: "Extremely sticky but brittle once cured, and glues skin. Never let it touch you.",
  },
  {
    id: "pib",
    name: "Polyisobutylene (pressure-sensitive tack)",
    role: "adhesive",
    formula: "(C4H8)n",
    tensileMPa: 5,
    elongationPct: 700,
    tack: 9,
    density: 0.92,
    cure: ["none"],
    toxicity: 0,
    skin: 0,
    edible: false,
    water: "resists",
    biodegradable: false,
    costPerKg: 6,
    bonding:
      "Soft chains flow into surface bumps and stick by van der Waals forces; never fully cures, so it stays tacky (chewing-gum base).",
    notes: "Permanent tack that doesn't irritate skin. Weak on its own.",
  },
  {
    id: "cacl2",
    name: "Calcium chloride",
    role: "crosslinker",
    formula: "CaCl2",
    pubchemName: "calcium chloride",
    tack: 0,
    density: 2.15,
    cure: ["ionic-bath"],
    toxicity: 1,
    skin: 1,
    edible: true,
    // C16: a food additive only in small amounts: at most 2 % of a food "as served" (plant protein products; 0.05 to 0.4 % elsewhere),
    // 21 CFR 184.1193(d), https://www.ecfr.gov/current/title-21/section-184.1193. A 20 % solution is a brine that irritates (H319), not food.
    edibleUpToPct: 2,
    water: "dissolves",
    biodegradable: true,
    costPerKg: 2,
    bonding: "Ca2+ ions bridge alginate chains (egg-box junctions).",
    notes: "Must meet the alginate at the nozzle or in the air (e.g. a mist), not in the cartridge, or it gels inside.",
  },
  {
    id: "borax",
    name: "Borax (sodium borate)",
    role: "crosslinker",
    formula: "Na2B4O7·10H2O",
    pubchemName: "borax",
    tack: 0,
    density: 1.73,
    cure: ["covalent"],
    // C16: may damage fertility or the unborn child (H360, Repr. 1B: 93 % of notifiers in the ECHA C&L inventory, https://pubchem.ncbi.nlm.nih.gov/compound/16211214).
    // The highest class, as for what is toxic at once; eye irritation (H319) is the skin value.
    toxicity: 3,
    skin: 1,
    edible: false,
    water: "dissolves",
    biodegradable: false,
    costPerKg: 3,
    bonding: "Borate ions form reversible bonds between PVA -OH groups (slime).",
    notes: "Classified as a reproductive toxicant (GHS H360). The bonds are reversible, so the result creeps and flows.",
  },
  {
    id: "genipin",
    name: "Genipin",
    role: "crosslinker",
    formula: "C11H14O5",
    pubchemName: "genipin",
    tack: 0,
    density: 1.3,
    cure: ["covalent"],
    // C1: toxic if swallowed (H301, Acute Tox. 3: every notifier in the ECHA C&L inventory, https://pubchem.ncbi.nlm.nih.gov/compound/442424;
    // supplier sheets give an oral LD50 of 237 mg/kg in mice). Not a food, however little links a gel.
    toxicity: 3,
    skin: 1,
    edible: false,
    water: "resists",
    biodegradable: true,
    costPerKg: 2000,
    bonding: "Reacts with protein/chitosan amines to form permanent covalent bridges (turns blue).",
    notes: "Plant-derived and milder than glutaraldehyde, but toxic if swallowed (GHS H301): not for food. Slow (hours to days).",
  },
  {
    id: "glutaraldehyde",
    name: "Glutaraldehyde",
    role: "crosslinker",
    formula: "C5H8O2",
    pubchemName: "glutaraldehyde",
    tack: 0,
    density: 1.06,
    cure: ["covalent"],
    toxicity: 3,
    skin: 3,
    edible: false,
    water: "resists",
    biodegradable: false,
    costPerKg: 20,
    bonding: "Two aldehyde ends bridge amines (or -OH under acid) on neighboring chains.",
    notes: "Fast and strong, but toxic and a sensitizer. Avoid for anything touching skin.",
  },
  {
    id: "glycerol",
    name: "Glycerol",
    role: "plasticizer",
    formula: "C3H8O3",
    pubchemName: "glycerol",
    tack: 2,
    density: 1.26,
    cure: ["none"],
    toxicity: 0,
    skin: 0,
    edible: true,
    water: "dissolves",
    biodegradable: true,
    costPerKg: 2,
    bonding: "Small molecule that wedges between chains and replaces chain-to-chain hydrogen bonds, so chains can slide.",
    notes: "More stretch, less strength. Keeps fibers from going brittle when dry.",
  },
  {
    id: "sorbitol",
    name: "Sorbitol",
    role: "plasticizer",
    formula: "C6H14O6",
    pubchemName: "sorbitol",
    tack: 1,
    density: 1.49,
    cure: ["none"],
    toxicity: 0,
    skin: 0,
    edible: true,
    // C18: 21 CFR 184.1835(d): up to 99 % of hard candy (98 % of soft candy, 12 % of other foods). Over 50 g a day it
    // loosens the bowels (paragraph (e)). https://www.ecfr.gov/current/title-21/section-184.1835
    edibleUpToPct: 99,
    water: "dissolves",
    biodegradable: true,
    costPerKg: 3,
    bonding: "Like glycerol but bigger, so it plasticizes less and pulls less moisture.",
    notes: "Milder plasticizer.",
  },
  {
    id: "graphene-oxide",
    name: "Graphene oxide",
    role: "filler",
    formula: "C (oxidized sheets)",
    tensileMPa: 3000,
    tack: 0,
    density: 2.0,
    cure: ["none"],
    toxicity: 2,
    skin: 1,
    edible: false,
    water: "swells",
    biodegradable: false,
    costPerKg: 500,
    bonding: "One-atom-thick carbon sheets whose -OH/-COOH edges hydrogen-bond to the polymer, carrying load across chains.",
    notes: "A few % can raise strength a lot; more than ~3% clumps and makes it brittle. Inhalation hazard as powder.",
  },
  {
    id: "cnf",
    name: "Cellulose nanofibrils",
    role: "filler",
    formula: "(C6H10O5)n",
    tensileMPa: 1500,
    tack: 0,
    density: 1.5,
    cure: ["none"],
    toxicity: 0,
    skin: 0,
    edible: true,
    water: "swells",
    biodegradable: true,
    costPerKg: 40,
    bonding: "Stiff wood-derived nanofibers hydrogen-bond to the polymer like rebar in concrete.",
    notes: "Safe reinforcement; best below ~10%.",
  },
  {
    id: "water",
    name: "Water",
    role: "solvent",
    formula: "H2O",
    pubchemName: "water",
    tack: 0,
    density: 1.0,
    cure: ["evaporation"],
    toxicity: 0,
    skin: 0,
    edible: true,
    foodAtAnyShare: true,
    water: "dissolves",
    biodegradable: true,
    costPerKg: 0,
    bonding: "Hydrogen-bonds to the polymer so chains move apart and flow.",
    notes: "Slow to evaporate, so thin strands stay wet for a while.",
  },
  {
    id: "ethanol",
    name: "Ethanol",
    role: "solvent",
    formula: "C2H6O",
    pubchemName: "ethanol",
    tack: 0,
    density: 0.79,
    cure: ["evaporation"],
    toxicity: 1,
    skin: 1,
    edible: false,
    water: "dissolves",
    biodegradable: true,
    costPerKg: 2,
    bonding: "Evaporates fast and pulls water out of proteins, which pushes silk into beta-sheets.",
    notes: "Flammable. Good co-solvent to speed drying.",
  },
  {
    id: "acetic-acid",
    name: "Dilute acetic acid (2%)",
    role: "solvent",
    formula: "C2H4O2 in H2O",
    pubchemName: "acetic acid",
    tack: 0,
    density: 1.0,
    cure: ["evaporation"],
    toxicity: 1,
    skin: 1,
    edible: true,
    // C18: this is vinegar at 2 % acetic acid, weaker than table vinegar: at any share under the 9 % of acetic acid
    // allowed in condiments (21 CFR 184.1005(d), https://www.ecfr.gov/current/title-21/section-184.1005).
    foodAtAnyShare: true,
    water: "dissolves",
    biodegradable: true,
    costPerKg: 1,
    bonding: "Protonates chitosan's amines (NH2 to NH3+) so the chains repel each other and dissolve.",
    notes: "Vinegar-strength. Needed for chitosan.",
  },
  {
    id: "formic-acid",
    name: "Formic acid",
    role: "solvent",
    formula: "CH2O2",
    pubchemName: "formic acid",
    tack: 0,
    density: 1.22,
    cure: ["evaporation"],
    // C16: toxic if inhaled (H331), harmful if swallowed (H302), burns (H314): https://pubchem.ncbi.nlm.nih.gov/compound/284.
    toxicity: 3,
    skin: 3,
    edible: false,
    water: "dissolves",
    biodegradable: true,
    costPerKg: 2,
    bonding: "Strong hydrogen-bond breaker that dissolves silk and nylon.",
    notes: "Corrosive; causes burns. Its vapour is toxic to breathe (GHS H331).",
  },
  {
    id: "hfip",
    name: "Hexafluoroisopropanol (HFIP)",
    role: "solvent",
    formula: "C3H2F6O",
    pubchemName: "hexafluoroisopropanol",
    tack: 0,
    density: 1.6,
    cure: ["evaporation"],
    toxicity: 3,
    skin: 3,
    edible: false,
    water: "dissolves",
    biodegradable: false,
    costPerKg: 300,
    bonding: "Breaks the hydrogen bonds that hold silk and nylon crystals together, fully dissolving them.",
    notes: "Lab solvent for spinning silk. Corrosive and toxic; fume hood only.",
  },
];

export const byId = Object.fromEntries(INGREDIENTS.map((i) => [i.id, i]));

export function localizeIngredient(ingredient: Ingredient, locale: Locale): Ingredient {
  if (locale !== "es") return ingredient;
  const overlay = INGREDIENT_TEXT_ES[ingredient.id];
  return overlay ? { ...ingredient, ...overlay } : ingredient;
}
