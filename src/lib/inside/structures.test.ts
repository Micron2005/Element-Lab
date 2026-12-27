import { describe, expect, it } from "vitest";
import { benchLibrary } from "../bench/library";
import { elementsIn, exampleAtom, neighborsOf, structureFor, structureIds, type ElementSymbol } from "./structures";

const counts = (id: string) => Object.fromEntries(elementsIn(structureFor(id)!).map(({ el, count }) => [el, count]));
const RADIUS: Record<ElementSymbol, number> = {
  H: 0.31, B: 0.84, C: 0.76, N: 0.71, O: 0.66, F: 0.57, Na: 1.66, Si: 1.11, P: 1.07, S: 1.05, Cl: 1.02,
  K: 2.03, Ca: 1.76, Fe: 1.32, Cu: 1.32, Zn: 1.22, Ag: 1.45, Au: 1.36,
};
const MAX_SHARED: Partial<Record<ElementSymbol, number>> = { H: 1, C: 4, F: 1, Si: 4, S: 6, P: 5 };

describe("structures", () => {
  it("has a shape for every ingredient in the library", () => {
    for (const { id } of benchLibrary) expect(structureFor(id), id).toBeDefined();
  });

  it("does not invent shapes for user-made or unknown ingredients", () => {
    for (const id of ["custom-1", "toString", "__proto__", "new:unknown"]) expect(structureFor(id)).toBeUndefined();
  });

  it.each(structureIds())("%s is a possible arrangement", (id) => {
    const { atoms, bonds } = structureFor(id)!;
    const distance = (a: number, b: number) =>
      Math.hypot(atoms[a].x - atoms[b].x, atoms[a].y - atoms[b].y, atoms[a].z - atoms[b].z);
    const shared = atoms.map(() => 0);
    for (const { a, b, order, contact } of bonds) {
      expect(atoms[a] && atoms[b] && a !== b, `${id} link ${a}-${b}`).toBe(true);
      const ideal = RADIUS[atoms[a].el] + RADIUS[atoms[b].el];
      if (!contact) {
        shared[a] += order;
        shared[b] += order;
        expect(distance(a, b), `${id} ${atoms[a].el}-${atoms[b].el}`).toBeGreaterThan(ideal * 0.72);
        expect(distance(a, b), `${id} ${atoms[a].el}-${atoms[b].el}`).toBeLessThan(ideal * 1.25);
      } else {
        expect(distance(a, b), `${id} contact`).toBeGreaterThan(1.6);
        expect(distance(a, b), `${id} contact`).toBeLessThan(4);
      }
    }
    atoms.forEach((atom, index) => {
      const limit = MAX_SHARED[atom.el];
      if (limit) expect(shared[index], `${id} ${atom.el}${index}`).toBeLessThanOrEqual(limit);
      for (let other = index + 1; other < atoms.length; other += 1) {
        expect(distance(index, other), `${id} atoms ${index} and ${other}`).toBeGreaterThan(0.65);
      }
    });
  });

  it("matches known formulas", () => {
    expect(counts("water")).toEqual({ H: 2, O: 1 });
    expect(counts("sulfur")).toEqual({ S: 8 });
    expect(counts("glycerol")).toEqual({ C: 3, H: 8, O: 3 });
    expect(counts("citric-acid")).toEqual({ C: 6, H: 8, O: 7 });
    expect(counts("genipin")).toEqual({ C: 11, H: 14, O: 5 });
    expect(counts("dopamine")).toEqual({ C: 8, H: 11, N: 1, O: 2 });
    expect(counts("cyanoacrylate")).toEqual({ C: 5, H: 5, N: 1, O: 2 });
    expect(counts("chitosan")).toEqual({ C: 6, H: 11, N: 1, O: 4 });
    expect(counts("nylon66")).toEqual({ C: 12, H: 22, N: 2, O: 2 });
    expect(counts("sodium-citrate")).toEqual({ Na: 3, C: 6, H: 5, O: 7 });
  });

  it("balances the charges in every set of ions", () => {
    for (const id of ["cuso4", "sodium-citrate", "sodium-hydroxide", "sodium-bicarbonate", "borax"]) {
      expect(structureFor(id)!.atoms.reduce((sum, { charge }) => sum + charge, 0), id).toBe(0);
    }
  });

  it("gives each metal its known number of neighbours", () => {
    const touching = (id: string, el: ElementSymbol) => {
      const structure = structureFor(id)!;
      return neighborsOf(structure, exampleAtom(structure, el)).reduce((sum, { count }) => sum + count, 0);
    };
    expect(touching("nacl", "Cl")).toBe(6);
    expect(touching("cacl2", "Ca")).toBe(6);
    expect(touching("fecl3", "Fe")).toBe(6);
    expect(touching("zncl2", "Zn")).toBe(4);
    expect(touching("zno", "Zn")).toBe(4);
    expect(touching("silica", "Si")).toBe(4);
    expect(touching("caco3", "Ca")).toBe(6);
    expect(touching("iron-powder", "Fe")).toBe(8);
    expect(touching("graphene", "C")).toBe(3);
  });

  it("leaves chains open and closes whole molecules", () => {
    for (const id of structureIds()) {
      const structure = structureFor(id)!;
      const ends = structure.atoms.filter(({ open }) => open).length;
      if (structure.kind === "chain") expect(ends, id).toBe(2);
      if (structure.kind === "molecule" || structure.kind === "crystal" || structure.kind === "ions") expect(ends, id).toBe(0);
    }
  });
});
