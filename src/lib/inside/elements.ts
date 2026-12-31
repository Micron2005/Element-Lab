import { tr, type Locale } from "../i18n";
import { localizeElementName } from "../nuclear";
import data from "./elements.data.json";
import { ELEMENT_USES, GROUP_12_EN, GROUP_12_ES, FAMILY_LESSONS_EN, FAMILY_LESSONS_ES, type ElementFamily } from "./elementLessons";
import type { Structure, StructureAtom, StructureBond } from "./structures";

interface RawElement {
  s: string;
  f: string;
  g: number | null;
  p: number;
  n: number;
  e: string;
  w: number;
  r: number;
  en: number | null;
  q: number[];
  ra: boolean;
  c: string | null;
  st?: string | null;
  d?: number;
  m?: number | null;
  b?: number | null;
  l?: string;
  a?: number;
  cost?: number;
}

const raw = data as RawElement[];

export interface ElementFacts {
  z: number;
  symbol: string;
  name: string;
  family: ElementFamily;
  familyLabel: string;
  group: number | null;
  period: number;
  /** Neutrons in the commonest isotope, or the longest-lived one when none is natural. */
  neutrons: number;
  config: string;
  weight: number;
  covalentRadius: number;
  electronegativity: number | null;
  charges: number[];
  radioactive: boolean;
  /** At 25 °C and normal pressure. Undefined when nobody has ever had enough of it to see. */
  state?: "solid" | "liquid" | "gas";
  density?: number;
  meltC?: number;
  boilC?: number;
  /** Where it turns straight from solid to gas. It then has no melting or boiling point at normal pressure. */
  sublimesC?: number;
  costPerKg?: number;
}

export interface ElementLesson {
  is: string;
  bonds: string;
  deeper: string;
  use: string;
}

const zBySymbol = new Map(raw.map(({ s }, index) => [s, index + 1]));
export const ELEMENT_COUNT = raw.length;
export const atomicNumber = (symbol: string): number | undefined => zBySymbol.get(symbol);

export function elementFacts(z: number, locale: Locale): ElementFacts {
  const item = raw[z - 1];
  const family = item.f as ElementFamily;
  // Its liquid is only there under high pressure, as with arsenic: gas at 616 °C, or liquid at 817 °C and some 36 bar.
  const sublimes = typeof item.m === "number" && typeof item.b === "number" && item.m >= item.b;
  return {
    z,
    symbol: item.s,
    name: localizeElementName(z, locale),
    family,
    familyLabel: (locale === "es" ? FAMILY_LESSONS_ES : FAMILY_LESSONS_EN)[family].label,
    group: item.g,
    period: item.p,
    neutrons: item.n,
    config: item.e,
    weight: item.w,
    covalentRadius: item.r,
    electronegativity: item.en,
    charges: item.q,
    radioactive: item.ra,
    state: (item.st as ElementFacts["state"]) ?? undefined,
    density: item.d,
    meltC: sublimes ? undefined : item.m ?? undefined,
    boilC: sublimes ? undefined : item.b ?? undefined,
    sublimesC: sublimes ? item.b ?? undefined : undefined,
    costPerKg: item.cost,
  };
}

/** 2 → "2+", -1 → "1−". */
export const chargeLabel = (charge: number): string =>
  charge === 0 ? "0" : `${Math.abs(charge)}${charge > 0 ? "+" : "−"}`;

export function elementLesson(z: number, locale: Locale): ElementLesson {
  const item = raw[z - 1];
  const family = {
    ...(locale === "es" ? FAMILY_LESSONS_ES : FAMILY_LESSONS_EN)[item.f as ElementFamily],
    ...(item.g === 12 && item.f === "transition" ? (locale === "es" ? GROUP_12_ES : GROUP_12_EN) : {}),
  };
  const missing = z === 1 ? 1 : 18 - (item.g ?? 18);
  const charges = item.q.map(chargeLabel).join(", ");
  return {
    is: family.is,
    bonds: family.bonds.replaceAll("{n}", String(missing)).replace("{charges}", charges),
    // Nobelium is the one late actinide whose usual charge is not 3+: losing two electrons leaves its 5f shell full.
    // Its card gives 2+ as the usual charge, so the family text that ends on "3+ is most common" gets a sentence after it.
    deeper: item.s === "No" ? `${family.deeper} ${tr(locale, "inside.element.nobelium")}` : family.deeper,
    use: ELEMENT_USES[z - 1][locale === "es" ? 1 : 0],
  };
}

const FALLBACK_COLOR = "#8d99a6";
export const elementColor = (symbol: string): string => {
  const z = zBySymbol.get(symbol);
  return (z && raw[z - 1].c) || FALLBACK_COLOR;
};
export const elementRadius = (symbol: string): number => {
  const z = zBySymbol.get(symbol);
  return z ? raw[z - 1].r : 1;
};

const DIATOMIC: Record<string, { length: number; order: 1 | 2 | 3 }> = {
  H: { length: 0.74, order: 1 },
  N: { length: 1.1, order: 3 },
  O: { length: 1.21, order: 2 },
  F: { length: 1.41, order: 1 },
  Cl: { length: 1.99, order: 1 },
  Br: { length: 2.28, order: 1 },
  I: { length: 2.67, order: 1 },
};

type Point = readonly [number, number, number];

function structure(symbol: string, kind: Structure["kind"], points: Point[], bonds: StructureBond[]): Structure {
  const mean = [0, 1, 2].map((axis) => points.reduce((sum, point) => sum + point[axis], 0) / points.length);
  const atoms: StructureAtom[] = points.map(([x, y, z]) => ({
    el: symbol, x: x - mean[0], y: y - mean[1], z: z - mean[2], charge: 0, open: false,
  }));
  return { id: `element:${symbol}`, kind, atoms, bonds };
}

function linkWithin(points: Point[], reach: number, contact: boolean): StructureBond[] {
  const bonds: StructureBond[] = [];
  for (let a = 0; a < points.length; a += 1) {
    for (let b = a + 1; b < points.length; b += 1) {
      if (Math.hypot(...points[a].map((value, axis) => value - points[b][axis])) <= reach) {
        bonds.push({ a, b, order: 1, contact });
      }
    }
  }
  return bonds;
}

const CORNERS: Point[] = [0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, 1].map((z): Point => [x, y, z])));
const FACES: Point[] = [[0.5, 0.5, 0], [0.5, 0.5, 1], [0.5, 0, 0.5], [0.5, 1, 0.5], [0, 0.5, 0.5], [1, 0.5, 0.5]];
const times = (a: number) => ([x, y, z]: Point): Point => [x * a, y * a, z * a];
/** Elements listed as hexagonal that are not simple close-packed metals. */
const NOT_CLOSE_PACKED = new Set(["C", "Se", "Te"]);

/** The arrangement of a pure element, or a single atom when the app does not hold its pattern. */
export function elementStructure(symbol: string): Structure {
  const z = zBySymbol.get(symbol);
  const single = structure(symbol, "atom", [[0, 0, 0]], []);
  if (!z) return single;
  const pair = DIATOMIC[symbol];
  if (pair) {
    return structure(symbol, "molecule", [[0, 0, 0], [pair.length, 0, 0]], [{ a: 0, b: 1, order: pair.order, contact: false }]);
  }
  if (symbol === "P") {
    const points = ([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]] as Point[]).map(times(2.21 / Math.sqrt(8)));
    return structure(symbol, "molecule", points, linkWithin(points, 2.3, false));
  }
  const { l: lattice, a, st: state } = raw[z - 1];
  if (!a || state !== "solid" || NOT_CLOSE_PACKED.has(symbol)) return single;
  if (lattice === "FCC") {
    const points = [...CORNERS, ...FACES].map(times(a));
    return structure(symbol, "crystal", points, linkWithin(points, (a / Math.SQRT2) * 1.03, true));
  }
  if (lattice === "BCC") {
    const points = [...CORNERS, [0.5, 0.5, 0.5] as Point].map(times(a));
    return structure(symbol, "crystal", points, linkWithin(points, ((a * Math.sqrt(3)) / 2) * 1.03, true));
  }
  if (lattice === "SC") {
    const points = [0, 1, 2].flatMap((x) => [0, 1, 2].flatMap((y) => [0, 1, 2].map((w): Point => [x * a, y * a, w * a])));
    return structure(symbol, "crystal", points, linkWithin(points, a * 1.03, true));
  }
  if (lattice === "HEX") {
    const layer = (height: number): Point[] => [
      [0, 0, height],
      ...[0, 1, 2, 3, 4, 5].map((step): Point => [a * Math.cos((step * Math.PI) / 3), a * Math.sin((step * Math.PI) / 3), height]),
    ];
    const gap = a * Math.sqrt(2 / 3);
    const middle = [0, 1, 2].map((step): Point => {
      const angle = Math.PI / 6 + (step * 2 * Math.PI) / 3;
      return [(a / Math.sqrt(3)) * Math.cos(angle), (a / Math.sqrt(3)) * Math.sin(angle), gap];
    });
    const points = [...layer(0), ...middle, ...layer(gap * 2)];
    return structure(symbol, "crystal", points, linkWithin(points, a * 1.03, true));
  }
  if (lattice === "DIA") {
    const inside: Point[] = [[0.25, 0.25, 0.25], [0.75, 0.75, 0.25], [0.75, 0.25, 0.75], [0.25, 0.75, 0.75]];
    const points = [...FACES, ...inside, ...([[0, 0, 0], [1, 1, 0], [1, 0, 1], [0, 1, 1]] as Point[])].map(times(a));
    return structure(symbol, "crystal", points, linkWithin(points, ((a * Math.sqrt(3)) / 4) * 1.05, false));
  }
  return single;
}

/** What the drawing of a pure element shows, and what it leaves out. */
export function elementLook(symbol: string, locale: Locale): string {
  const z = zBySymbol.get(symbol) as number;
  const { kind, atoms } = elementStructure(symbol);
  if (kind === "molecule") return tr(locale, atoms.length === 4 ? "inside.element.look.p4" : "inside.element.look.pair");
  if (kind === "crystal") {
    const lattice = raw[z - 1].l;
    if (lattice === "HEX") return tr(locale, "inside.element.look.hex");
    if (lattice === "BCC") return tr(locale, "inside.element.look.bcc");
    if (lattice === "DIA") return tr(locale, "inside.element.look.dia");
    if (lattice === "SC") return tr(locale, "inside.element.look.sc");
    return tr(locale, "inside.element.look.fcc");
  }
  if (raw[z - 1].f === "noble") return tr(locale, "inside.element.look.noble");
  return tr(locale, raw[z - 1].st ? "inside.element.look.complex" : "inside.element.look.neverSeen");
}
