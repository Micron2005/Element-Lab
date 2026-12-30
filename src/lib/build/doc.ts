import { KINDS, kindDef } from "./parts";
import { startOutline } from "./outline";
import { MM_PER } from "./resolve";
import type { Copies, Design, Part, Step, StepKind, TestSettings, Unit } from "./types";

let counter = 0;
/** Short ids that stay unique when designs are merged from files and other tabs. */
export const newId = (): string => `${Date.now().toString(36)}${(counter += 1).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Trims the noise of dividing by 25.4 without losing anything that could be measured. */
export const tidy = (value: number): string => String(Number(value.toPrecision(10)) === 0 ? 0 : Number(Number(value.toFixed(5)).toPrecision(10)));

export function newStep(kind: StepKind, unit: Unit = "mm", sizes: Record<string, string> = {}, options: Record<string, string> = {}): Step {
  const def = kindDef(kind);
  return {
    id: newId(),
    kind,
    op: def.cutOnly ? "cut" : "add",
    sizes: { ...Object.fromEntries(def.sizes.map((size) => [size.key, tidy(size.start / (size.type ? 1 : MM_PER[unit]))])), ...sizes },
    options: { ...Object.fromEntries(def.options.map((option) => [option.key, option.values[0]])), ...options },
    at: ["0", "0", "0"],
    turn: ["0", "0", "0"],
    hidden: false,
    ...(kind === "text" ? { text: "ABC" } : {}), ...(kind === "drawn" ? { outline: startOutline() } : {}),
  };
}

export const newCopies = (way: Copies["way"], unit: Unit): Copies => ({ way, along: way === "circle" ? "z" : "x", count: way === "circle" ? "6" : "3", gap: tidy(15 / MM_PER[unit]), beside: "y", rows: "1", rowGap: tidy(15 / MM_PER[unit]), angle: "360" });

export function newPart(name: string, step: Step, more: Partial<Part> = {}): Part {
  return {
    id: newId(), name, material: "petg", making: "printed", up: "z", grain: "x", hollowInfill: false, seat: null,
    at: ["0", "0", "0"], turn: ["0", "0", "0"], steps: [step], hidden: false, ...more,
  };
}

export const newTests = (): TestSettings => ({
  pressure: { part: "", bar: 5, margin: 4, staysOn: true },
  spray: { mode: "now", fluid: "plain:water", whole: false, distanceM: 5, strandMm: 2 },
  load: { part: "", kg: 5, where: "tip", held: "one", staysOn: true, margin: 2, droop: 20 },
});

export const newDesign = (name: string, unit: Unit = "mm"): Design => ({
  v: 1, id: newId(), name, unit, names: [], parts: [], joins: [], mixes: [], tests: newTests(),
});

export const isQuick = (kind: string): kind is keyof typeof KINDS => Object.hasOwn(KINDS, kind);
