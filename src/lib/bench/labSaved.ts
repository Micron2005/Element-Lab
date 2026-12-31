import type { Part } from "../formula";

/** A formula kept under a name in the Lab. */
export type SavedFormula = { name: string; parts: Part[] };

/** What "Undo" beside the saved formulas puts back, and what it says it undoes. `now` is the list it was made for. */
export interface SavedUndo {
  was: SavedFormula[];
  now: SavedFormula[];
  what: "savedOver" | "deleted";
  name: string;
}

const sameParts = (a: Part[], b: Part[]) => JSON.stringify(a) === JSON.stringify(b);

/** Keeps a mix under a name. Only when another mix had that name is there something to put back. */
export function saveAs(saved: SavedFormula[], name: string, parts: Part[]): { next: SavedFormula[]; undo: SavedUndo | null } {
  const old = saved.find((item) => item.name === name);
  const next = [...saved.filter((item) => item.name !== name), { name, parts }];
  return { next, undo: old && !sameParts(old.parts, parts) ? { was: saved, now: next, what: "savedOver", name } : null };
}

/** Takes a saved formula away. */
export function dropSaved(saved: SavedFormula[], name: string): { next: SavedFormula[]; undo: SavedUndo | null } {
  if (!saved.some((item) => item.name === name)) return { next: saved, undo: null };
  const next = saved.filter((item) => item.name !== name);
  return { next, undo: { was: saved, now: next, what: "deleted", name } };
}

/** The undo is only good for the list it was made for: once that is another one, putting the old list back would throw away what came since. */
export function stillFits(undo: SavedUndo | null, saved: SavedFormula[]): SavedUndo | null {
  return undo && JSON.stringify(undo.now) === JSON.stringify(saved) ? undo : null;
}
