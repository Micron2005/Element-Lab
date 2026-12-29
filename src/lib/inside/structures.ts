import data from "./structures.data.json";

/** Any of the 118 symbols in elements.data.json. */
export type ElementSymbol = string;

/**
 * molecule: the whole thing. chain: a repeating piece, open where the chain carries on.
 * piece: a typical part of something larger. crystal: a block cut from a pattern that repeats.
 * ions: one set of charged groups. atom: a single atom, when no larger arrangement is known to the app.
 */
export type StructureKind = "molecule" | "chain" | "piece" | "crystal" | "ions" | "atom";

export interface StructureAtom {
  el: ElementSymbol;
  x: number;
  y: number;
  z: number;
  /** Charge as drawn in the structural formula. */
  charge: number;
  /** The chain carries on from this atom. */
  open: boolean;
}

export interface StructureBond {
  a: number;
  b: number;
  order: 1 | 2 | 3;
  /** Neighbours that touch or attract, rather than share a pair of electrons. */
  contact: boolean;
}

export interface Structure {
  id: string;
  kind: StructureKind;
  atoms: StructureAtom[];
  bonds: StructureBond[];
}

/** New things a reaction makes, shown beside the ingredients. */
export type ProductStructureId =
  | "carbon-dioxide" | "hydrogen" | "calcium-link" | "zinc-link" | "copper-link" | "iron-link" | "iron-catechol"
  | "borate-link" | "isopeptide" | "quinone" | "dityrosine" | "imine-bridge"
  | "cyanoacrylate-chain" | "urea-link" | "sulfur-bridge";

interface RawStructure {
  k: string;
  a: (string | number)[][];
  b: number[][];
  o?: number[];
}

const raw = data as Record<string, RawStructure>;
const cache = new Map<string, Structure>();

function build(key: string): Structure | undefined {
  if (!Object.hasOwn(raw, key)) return undefined;
  const cached = cache.get(key);
  if (cached) return cached;
  const source = raw[key];
  const open = new Set(source.o);
  const structure: Structure = {
    id: key,
    kind: source.k as StructureKind,
    atoms: source.a.map(([el, x, y, z, charge], index) => ({
      el: el as ElementSymbol,
      x: x as number,
      y: y as number,
      z: z as number,
      charge: (charge as number | undefined) ?? 0,
      open: open.has(index),
    })),
    bonds: source.b.map(([a, b, order, contact]) => ({
      a,
      b,
      order: order as 1 | 2 | 3,
      contact: contact === 1,
    })),
  };
  cache.set(key, structure);
  return structure;
}

export const structureIds = (): string[] => Object.keys(raw);
export const structureFor = (ingredientId: string): Structure | undefined => build(ingredientId);
export const productStructure = (id: ProductStructureId): Structure => build(`new:${id}`)!;

export interface Neighbor {
  el: ElementSymbol;
  order: 1 | 2 | 3;
  contact: boolean;
  count: number;
}

/** What one atom is joined to, grouped by element and kind of link. */
export function neighborsOf(structure: Structure, atomIndex: number): Neighbor[] {
  const groups = new Map<string, Neighbor>();
  for (const { a, b, order, contact } of structure.bonds) {
    if (a !== atomIndex && b !== atomIndex) continue;
    const { el } = structure.atoms[a === atomIndex ? b : a];
    const key = `${el}-${order}-${contact}`;
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { el, order, contact, count: 1 });
  }
  return [...groups.values()];
}

/** Elements in a structure with how many atoms of each are drawn, most common first. */
export function elementsIn(structure: Structure): { el: ElementSymbol; count: number }[] {
  const counts = new Map<ElementSymbol, number>();
  for (const { el } of structure.atoms) counts.set(el, (counts.get(el) ?? 0) + 1);
  return [...counts].map(([el, count]) => ({ el, count })).sort((a, b) => b.count - a.count);
}

/** The atom to describe first: the one with the most links, so edges of a cut block are not picked. */
export function exampleAtom(structure: Structure, el: ElementSymbol): number {
  let best = -1;
  let bestLinks = -1;
  structure.atoms.forEach((atom, index) => {
    if (atom.el !== el) return;
    const links = structure.bonds.filter(({ a, b }) => a === index || b === index).length;
    if (links > bestLinks) {
      best = index;
      bestLinks = links;
    }
  });
  return best;
}
