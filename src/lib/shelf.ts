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

/** Before something is written over what could not be read, the old text goes under a name of its own. Nothing is ever thrown away unread. */
export function putAside(shelf: Pick<Shelf, "getItem" | "setItem">, key: string): void {
  const text = shelf.getItem(key);
  if (!text) return;
  for (let k = 1; ; k += 1) {
    const spot = `${key}.damaged${k > 1 ? k : ""}`;
    const there = shelf.getItem(spot);
    if (there === text) return;
    if (there === null || k >= 9) { shelf.setItem(spot, text); return; }
  }
}

/** What a design holds, whatever the random names of its pieces are: two fresh copies of one example read the same. */
export function printOf(design: unknown): string {
  const ids: string[] = [];
  const look = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(look);
    else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) { if (key === "id" && typeof inner === "string" && inner.length > 11 && !ids.includes(inner)) ids.push(inner); else look(inner); }
  };
  look(design);
  return ids.reduce((text, id, n) => text.split(id).join(`#${n}#`), JSON.stringify(design));
}
/** Where whole projects are kept: they name designs of other tools by their id. */
const PROJECTS = "elementlab.project.designs";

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
  /** What is there, with whatever cannot be read put aside before it is written over. */
  const readForWriting = (shelf: Shelf): Kept<T>[] => {
    let kept: Kept<T>[] = [];
    let whole = false;
    try {
      kept = read(shelf);
      whole = kept.length === (JSON.parse(shelf.getItem(key) ?? "[]") as unknown[]).length;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    if (!whole) putAside(shelf, key);
    return kept;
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
    /**
     * The same thing, already saved and never changed: an example opened twice is one card in "My things", not two (U14). One that a project
     * is made of is left alone, as a change to it would change the project.
     */
    twin(shelf: Shelf, design: T, open?: string): T | null {
      try {
        const [print, used] = [printOf(clean(design)), shelf.getItem(PROJECTS) ?? ""];
        const found = read(shelf).find((item) => item.design.id !== open && !used.includes(item.design.id) && printOf(clean(item.design)) === print);
        return found ? clean(found.design) : null;
      } catch {
        return null;
      }
    },
    /** One design out of the text another tab just wrote. */
    inText: (text: string | null, id: string): T | null => load({ getItem: () => text }, id),
    /** Reads what is there first, so a second tab's other designs are kept. */
    save(shelf: Shelf, design: T, now: number): SaveResult {
      let kept: Kept<T>[];
      try {
        kept = readForWriting(shelf);
      } catch (error) {
        return error instanceof DOMException && error.name === "QuotaExceededError" ? "full" : "blocked";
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
        shelf.setItem(key, JSON.stringify(readForWriting(shelf).filter((item) => item.design.id !== id)));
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
