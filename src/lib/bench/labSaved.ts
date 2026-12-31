import type { Part } from "../formula";

/** A formula kept under a name in the Lab. `minutes` is how long its strand is left; one without it, as all older ones are, is left the hour. */
export type SavedFormula = { name: string; parts: Part[]; minutes?: number };

/** What "Undo" beside the saved formulas puts back, and what it says it undoes. `now` is the list it was made for. */
export interface SavedUndo {
  was: SavedFormula[];
  now: SavedFormula[];
  what: "savedOver" | "deleted";
  name: string;
}

const HOUR = 60;
const sameMix = (a: SavedFormula, b: SavedFormula) => JSON.stringify(a.parts) === JSON.stringify(b.parts) && (a.minutes ?? HOUR) === (b.minutes ?? HOUR);

/** Keeps a mix and its waiting time under a name. Only when another mix had that name is there something to put back. */
export function saveAs(saved: SavedFormula[], name: string, parts: Part[], minutes: number = HOUR): { next: SavedFormula[]; undo: SavedUndo | null } {
  const old = saved.find((item) => item.name === name);
  // The hour is not written down, so a list saved before there was a choice reads the same as one saved now.
  const kept: SavedFormula = minutes === HOUR ? { name, parts } : { name, parts, minutes };
  const next = [...saved.filter((item) => item.name !== name), kept];
  return { next, undo: old && !sameMix(old, kept) ? { was: saved, now: next, what: "savedOver", name } : null };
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
