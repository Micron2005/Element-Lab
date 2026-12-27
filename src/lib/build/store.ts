import { cleanDesign } from "./clean";
import type { Design, SavedMix } from "./types";

export const BUILD_KEY = "elementlab.build.designs";
export const BUILD_OPEN_KEY = "elementlab.build.open";
/** Where the Bench leaves a mix for the Build page to pick up. */
export const BUILD_MIX_KEY = "elementlab.build.mix";
export const MAX_DESIGNS = 50;

type Shelf = Pick<Storage, "getItem" | "setItem" | "removeItem">;
interface Kept {
  at: number;
  design: Design;
}

export type SaveResult = "saved" | "full" | "limit" | "blocked";

/** The browser's storage. Where even asking for it is refused, one that refuses each use, so every caller's own handling applies. */
export function deviceShelf(): Shelf {
  try {
    return window.localStorage;
  } catch {
    const refuse = (): never => { throw new DOMException("blocked", "SecurityError"); };
    return { getItem: refuse, setItem: refuse, removeItem: refuse };
  }
}

const read = (shelf: Pick<Shelf, "getItem">): Kept[] => {
  const raw: unknown = JSON.parse(shelf.getItem(BUILD_KEY) ?? "[]");
  return Array.isArray(raw) ? raw.filter((item): item is Kept => Boolean(item?.design)) : [];
};

export interface Listed {
  id: string;
  name: string;
  at: number;
  parts: number;
}

export function listDesigns(shelf: Shelf): Listed[] {
  try {
    return read(shelf).map(({ at, design }) => ({ id: String(design.id), name: String(design.name), at: Number(at) || 0, parts: Array.isArray(design.parts) ? design.parts.length : 0 })).sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

export function loadDesign(shelf: Pick<Shelf, "getItem">, id: string): Design | null {
  try {
    return cleanDesign(read(shelf).find((item) => item.design.id === id)?.design);
  } catch {
    return null;
  }
}

/** One design out of the text another tab just wrote. */
export function designIn(text: string | null, id: string): Design | null {
  return loadDesign({ getItem: () => text }, id);
}

/** Reads what is there first, so a second tab's other designs are kept. */
export function saveDesign(shelf: Shelf, design: Design, now: number): SaveResult {
  let kept: Kept[];
  try {
    kept = read(shelf);
  } catch (error) {
    if (!(error instanceof SyntaxError)) return "blocked";
    kept = [];
  }
  const others = kept.filter((item) => item.design.id !== design.id);
  if (others.length === kept.length && kept.length >= MAX_DESIGNS) return "limit";
  try {
    shelf.setItem(BUILD_KEY, JSON.stringify([{ at: now, design }, ...others]));
    shelf.setItem(BUILD_OPEN_KEY, design.id);
    return "saved";
  } catch (error) {
    return error instanceof DOMException && error.name === "SecurityError" ? "blocked" : "full";
  }
}

export function deleteDesign(shelf: Shelf, id: string): boolean {
  try {
    shelf.setItem(BUILD_KEY, JSON.stringify(read(shelf).filter((item) => item.design.id !== id)));
    return true;
  } catch {
    return false;
  }
}

export function leaveMix(shelf: Shelf, mix: SavedMix): boolean {
  try {
    shelf.setItem(BUILD_MIX_KEY, JSON.stringify(mix));
    return true;
  } catch {
    return false;
  }
}

/** The mix the Bench left. It stays until it is cleared, so reading twice does no harm. */
export function peekMix(shelf: Shelf): SavedMix | null {
  try {
    const raw = shelf.getItem(BUILD_MIX_KEY);
    return raw ? cleanDesign({ v: 1, parts: [], mixes: [JSON.parse(raw)] })?.mixes[0] ?? null : null;
  } catch {
    return null;
  }
}

export function clearMix(shelf: Shelf): void {
  try {
    shelf.removeItem(BUILD_MIX_KEY);
  } catch {
    // Storage is blocked, so there is nothing to clear.
  }
}

/** Undo and redo. Quick changes to the same field count as one step. */
export interface History {
  past: Design[];
  now: Design;
  future: Design[];
  tag: string;
  at: number;
}

const KEEP = 100;
export const startHistory = (design: Design): History => ({ past: [], now: design, future: [], tag: "", at: 0 });
export function change(history: History, design: Design, tag: string, at: number): History {
  if (design === history.now) return history;
  const joined = tag !== "" && tag === history.tag && at - history.at < 1500;
  return { past: joined ? history.past : [...history.past, history.now].slice(-KEEP), now: design, future: [], tag, at };
}
export const undo = (h: History): History => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], future: [h.now, ...h.future], tag: "", at: 0 } : h);
export const redo = (h: History): History => (h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1), tag: "", at: 0 } : h);
