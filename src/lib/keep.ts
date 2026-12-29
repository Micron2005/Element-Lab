import { deviceShelf } from "./shelf";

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
    keepText(`${key}.damaged`, text);
    return { value: undefined, damaged: true };
  }
}
export function keepText(key: string, text: string): Kept {
  try {
    deviceShelf().setItem(key, text);
    return "saved";
  } catch (error) {
    return error instanceof DOMException && error.name === "SecurityError" ? "blocked" : "full";
  }
}
export const keep = (key: string, value: unknown): Kept => keepText(key, JSON.stringify(value));
