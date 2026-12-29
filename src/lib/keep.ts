import { deviceShelf, putAside } from "./shelf";

/** Small things the tools remember between visits. A browser that is full, or lets nothing be saved, must never stop a page. */
export type Kept = "saved" | "full" | "blocked";

/** The text as it is stored, or null where there is none or it may not be read. */
export function peek(key: string): string | null {
  try {
    return deviceShelf().getItem(key);
  } catch {
    return null;
  }
}
/** What was kept. Damaged text is put aside under another name, so that nothing is written over it, and undefined comes back. */
export function readKept(key: string): { value: unknown; damaged: boolean } {
  const text = peek(key);
  if (text === null) return { value: undefined, damaged: false };
  try {
    return { value: JSON.parse(text), damaged: false };
  } catch {
    aside(key);
    return { value: undefined, damaged: true };
  }
}
function aside(key: string): void {
  try {
    putAside(deviceShelf(), key);
  } catch {
    // No room or not allowed: then the next save does not work either.
  }
}
/** To be called before a list is written again: when less of it could be read than is there, the old text is put aside first. */
export function keepUnread(key: string, count: (value: unknown) => number, read: number): void {
  const text = peek(key);
  if (!text) return;
  try {
    if (count(JSON.parse(text)) === read) return;
  } catch {
    // Not even readable as text.
  }
  aside(key);
}
/** How many entries there are in a list, or in one part of an object. Not a number where there is none. */
export const entries = (part?: string) => (value: unknown): number => {
  const inside = part === undefined ? value : (value as Record<string, unknown> | null)?.[part];
  return part === undefined ? (Array.isArray(inside) ? inside.length : NaN) : inside && typeof inside === "object" && !Array.isArray(inside) ? Object.keys(inside).length : NaN;
};
export function keepText(key: string, text: string): Kept {
  try {
    deviceShelf().setItem(key, text);
    return "saved";
  } catch (error) {
    return error instanceof DOMException && error.name === "SecurityError" ? "blocked" : "full";
  }
}
export const keep = (key: string, value: unknown): Kept => keepText(key, JSON.stringify(value));
