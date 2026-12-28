/** Designs kept in this browser, and stepping back and forth through changes. Shared by the tools that keep designs. */
export type Shelf = Pick<Storage, "getItem" | "setItem" | "removeItem">;
interface Named {
  id: string;
  name: string;
  parts?: unknown[];
}
interface Kept<T> {
  at: number;
  design: T;
}

export type SaveResult = "saved" | "full" | "limit" | "blocked";
export const MAX_DESIGNS = 50;

/** The browser's storage. Where even asking for it is refused, one that refuses each use, so every caller's own handling applies. */
export function deviceShelf(): Shelf {
  try {
    return window.localStorage;
  } catch {
    const refuse = (): never => { throw new DOMException("blocked", "SecurityError"); };
    return { getItem: refuse, setItem: refuse, removeItem: refuse };
  }
}

export interface Listed {
  id: string;
  name: string;
  at: number;
  parts: number;
}

export function makeStore<T extends Named>(key: string, openKey: string, clean: (raw: unknown) => T | null) {
  const read = (shelf: Pick<Shelf, "getItem">): Kept<T>[] => {
    const raw: unknown = JSON.parse(shelf.getItem(key) ?? "[]");
    return Array.isArray(raw) ? raw.filter((item): item is Kept<T> => Boolean(item?.design)) : [];
  };
  const load = (shelf: Pick<Shelf, "getItem">, id: string): T | null => {
    try {
      return clean(read(shelf).find((item) => item.design.id === id)?.design);
    } catch {
      return null;
    }
  };
  return {
    load,
    list(shelf: Shelf): Listed[] {
      try {
        return read(shelf).map(({ at, design }) => ({ id: String(design.id), name: String(design.name), at: Number(at) || 0, parts: Array.isArray(design.parts) ? design.parts.length : 0 })).sort((a, b) => b.at - a.at);
      } catch {
        return [];
      }
    },
    /** One design out of the text another tab just wrote. */
    inText: (text: string | null, id: string): T | null => load({ getItem: () => text }, id),
    /** Reads what is there first, so a second tab's other designs are kept. */
    save(shelf: Shelf, design: T, now: number): SaveResult {
      let kept: Kept<T>[];
      try {
        kept = read(shelf);
      } catch (error) {
        if (!(error instanceof SyntaxError)) return "blocked";
        kept = [];
      }
      const others = kept.filter((item) => item.design.id !== design.id);
      if (others.length === kept.length && kept.length >= MAX_DESIGNS) return "limit";
      try {
        shelf.setItem(key, JSON.stringify([{ at: now, design }, ...others]));
        shelf.setItem(openKey, design.id);
        return "saved";
      } catch (error) {
        return error instanceof DOMException && error.name === "SecurityError" ? "blocked" : "full";
      }
    },
    remove(shelf: Shelf, id: string): boolean {
      try {
        shelf.setItem(key, JSON.stringify(read(shelf).filter((item) => item.design.id !== id)));
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** Undo and redo. Quick changes to the same field count as one step. */
export interface History<T> {
  past: T[];
  now: T;
  future: T[];
  tag: string;
  at: number;
}

const KEEP = 100;
export const startHistory = <T>(design: T): History<T> => ({ past: [], now: design, future: [], tag: "", at: 0 });
export function change<T>(history: History<T>, design: T, tag: string, at: number): History<T> {
  if (design === history.now) return history;
  const joined = tag !== "" && tag === history.tag && at - history.at < 1500;
  return { past: joined ? history.past : [...history.past, history.now].slice(-KEEP), now: design, future: [], tag, at };
}
export const undo = <T>(h: History<T>): History<T> => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], future: [h.now, ...h.future], tag: "", at: 0 } : h);
export const redo = <T>(h: History<T>): History<T> => (h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1), tag: "", at: 0 } : h);
