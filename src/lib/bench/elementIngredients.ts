import { tr, type Locale } from "../i18n";
import { atomicNumber, ELEMENT_COUNT, elementFacts, elementLesson } from "../inside/elements";
import type { BenchIngredient, Hazard } from "./types";

const PREFIX = "element-";

/** Elements the Bench already offers in a more specific form. */
export const ELEMENT_BENCH_ALIASES: Readonly<Record<string, string>> = {
  C: "graphene",
  Na: "sodium-metal",
  S: "sulfur",
  Fe: "iron-powder",
  Ag: "silver-np",
  Au: "gold-np",
};

/** Metals that react with water at room temperature and give hydrogen. */
const WATER_REACTIVE = ["Li", "K", "Rb", "Cs", "Ca", "Sr", "Ba", "Ra"] as const;
export const WATER_REACTIVE_METAL_IDS: readonly string[] = [
  "sodium-metal",
  ...WATER_REACTIVE.map((symbol) => `${PREFIX}${symbol.toLowerCase()}`),
];

/** [poison, skin], for the element itself. Anything radioactive is 3, except bismuth. */
const HAZARDS: Record<string, readonly [Hazard, Hazard]> = {
  Li: [2, 3], Be: [3, 2], F: [3, 3], P: [3, 3], Cl: [3, 3], K: [2, 3], Ca: [1, 2], V: [2, 1], Co: [2, 2],
  Ni: [2, 2], As: [3, 2], Se: [2, 2], Br: [3, 3], Rb: [2, 3], Sr: [1, 2], Cd: [3, 1], In: [2, 1], Sb: [2, 1],
  Te: [2, 1], I: [2, 2], Cs: [2, 3], Ba: [3, 2], Os: [3, 2], Hg: [3, 2], Tl: [3, 3], Pb: [3, 1],
};
const BURNS = new Set(["H", "Mg", "P", "Ti", "Zr", "Hf"]);
const OXIDIZERS = new Set(["O", "F", "Cl", "Br"]);

export const elementSymbolOf = (id: string): string | undefined => {
  if (!id.startsWith(PREFIX)) return undefined;
  const raw = id.slice(PREFIX.length);
  const symbol = raw.charAt(0).toUpperCase() + raw.slice(1);
  return atomicNumber(symbol) ? symbol : undefined;
};

/** The Bench ingredient for an element, or undefined when nobody can weigh any out. */
export function benchIdForElement(symbol: string): string | undefined {
  const z = atomicNumber(symbol);
  if (!z) return undefined;
  if (ELEMENT_BENCH_ALIASES[symbol]) return ELEMENT_BENCH_ALIASES[symbol];
  return elementFacts(z, "en").density === undefined ? undefined : `${PREFIX}${symbol.toLowerCase()}`;
}

export function elementIngredientText(
  symbol: string,
  locale: Locale,
): Pick<BenchIngredient, "name" | "notes" | "bonding"> {
  const z = atomicNumber(symbol) as number;
  const facts = elementFacts(z, locale);
  const lesson = elementLesson(z, locale);
  const water = WATER_REACTIVE_METAL_IDS.includes(`${PREFIX}${symbol.toLowerCase()}`);
  const notes = [
    lesson.use,
    facts.state === "gas" ? tr(locale, "inside.element.note.gas") : "",
    facts.radioactive && symbol !== "Bi" ? tr(locale, "inside.element.note.radioactive") : "",
    water ? tr(locale, "inside.element.note.water") : "",
    BURNS.has(symbol) ? tr(locale, "inside.element.note.burns") : "",
    OXIDIZERS.has(symbol) ? tr(locale, "inside.element.note.oxidizer") : "",
    facts.costPerKg === undefined ? tr(locale, "inside.element.note.noPrice") : "",
  ];
  return {
    name: tr(locale, "inside.element.pureName", { element: facts.name }),
    notes: notes.filter(Boolean).join(" "),
    bonding: lesson.bonds,
  };
}

function elementIngredient(z: number): BenchIngredient | undefined {
  const facts = elementFacts(z, "en");
  const { symbol } = facts;
  if (facts.density === undefined || ELEMENT_BENCH_ALIASES[symbol]) return undefined;
  const id = `${PREFIX}${symbol.toLowerCase()}`;
  const waterReactive = WATER_REACTIVE_METAL_IDS.includes(id);
  const [toxicity, skin]: readonly [Hazard, Hazard] =
    facts.radioactive && symbol !== "Bi" ? [3, 3] : HAZARDS[symbol] ?? [1, facts.family === "noble" ? 0 : 1];
  return {
    id,
    ...elementIngredientText(symbol, "en"),
    category: "element",
    formula: ["H", "N", "O", "F", "Cl", "Br", "I"].includes(symbol) ? `${symbol}₂` : symbol === "P" ? "P₄" : symbol,
    tags: [facts.family === "noble" ? "inert" : waterReactive ? "water-reactive" : "pure-element"],
    tack: 0,
    density: facts.density,
    costPerKg: facts.costPerKg ?? 0,
    toxicity,
    skin,
    edible: false,
    water: "resists",
    biodegradable: false,
    ...(waterReactive
      ? { acidBase: { molPerPct: 10 / facts.weight, pKas: [], cations: facts.family === "alkali" ? 1 : 2 } }
      : {}),
  };
}

export const elementIngredients: BenchIngredient[] = Array.from({ length: ELEMENT_COUNT }, (_, index) =>
  elementIngredient(index + 1),
).filter((item): item is BenchIngredient => item !== undefined);

/** A gas bubbles away, so it adds nothing to the liquid's weight or volume. */
export const isGasElement = (id: string): boolean => {
  const symbol = elementSymbolOf(id);
  return Boolean(symbol && elementFacts(atomicNumber(symbol) as number, "en").state === "gas");
};
