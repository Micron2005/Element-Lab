import type { Locale } from "..";

/** What people call these at home or in a shop. Only names for the same stuff: where the shop's is thinner or stronger, a note says so. */
export const EVERYDAY: Record<Locale, Record<string, string[]>> = {
  en: {
    "acetic-acid": ["vinegar"], "sodium-bicarbonate": ["baking soda", "bicarb", "bicarbonate of soda"], nacl: ["salt", "table salt", "sea salt", "rock salt"], kcl: ["salt substitute", "low sodium salt"],
    cacl2: ["ice melt", "de-icer", "road salt"], caco3: ["chalk", "limestone", "eggshell", "marble"], "iron-powder": ["iron filings"], "citric-acid": ["lemon juice", "sour salt", "descaler"],
    "sodium-hydroxide": ["lye", "caustic soda", "drain cleaner"], "hydrogen-peroxide": ["peroxide"], glycerol: ["glycerine", "glycerin"], ethanol: ["alcohol", "spirit"],
    pva: ["white glue", "school glue", "pva glue", "slime glue"], cyanoacrylate: ["super glue", "superglue", "instant glue", "crazy glue"], gelatin: ["jelly", "jello", "gelatine"], casein: ["milk protein", "curd"],
    transglutaminase: ["meat glue"], papain: ["meat tenderiser", "meat tenderizer", "papaya"], zein: ["corn protein"], cuso4: ["bluestone", "blue vitriol"], fecl3: ["etchant", "ferric chloride"], latex: ["rubber"],
    alginate: ["seaweed"], keratin: ["hair", "wool"], cnf: ["cellulose", "wood pulp"], pu: ["polyurethane glue"],
  },
  es: {
    "acetic-acid": ["vinagre"], "sodium-bicarbonate": ["bicarbonato"], nacl: ["sal", "sal de mesa", "sal marina"], kcl: ["sal sin sodio"],
    cacl2: ["sal para hielo", "deshielo"], caco3: ["tiza", "caliza", "cascara de huevo", "marmol"], "iron-powder": ["limaduras de hierro"], "citric-acid": ["jugo de limon", "zumo de limon", "limon"],
    "sodium-hydroxide": ["sosa caustica", "soda caustica", "desatascador"], "hydrogen-peroxide": ["agua oxigenada"], glycerol: ["glicerina"], ethanol: ["alcohol"],
    pva: ["cola blanca", "pegamento escolar"], cyanoacrylate: ["superpegamento", "pegamento rapido"], gelatin: ["gelatina"], casein: ["proteina de la leche", "cuajada"],
    transglutaminase: ["pegamento de carne"], papain: ["ablandador de carne", "papaya"], zein: ["proteina de maiz"], cuso4: ["piedra azul", "vitriolo azul"], fecl3: ["cloruro ferrico", "atacador"], latex: ["goma", "caucho"],
    alginate: ["algas"], keratin: ["pelo", "lana"], cnf: ["celulosa", "pulpa de madera"], pu: ["pegamento de poliuretano"],
  },
};
