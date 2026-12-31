import { KINDS } from "./motion/types";

/**
 * What could not be used of a file that was opened. The cleaners put something that works in place of a value they cannot read,
 * and that must never happen without a word: another number changes what a test answers.
 */
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const idOf = (value: unknown) => (isObject(value) && typeof value.id === "string" ? value.id : null);
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** Nothing written at all, or switched off. Losing it, or getting it, changes nothing. */
const isBlank = (value: unknown): boolean => value === undefined || value === null || value === "" || value === false || (typeof value === "object" && Object.values(value).every(isBlank));
/** What stands for "not there" once a place is filled in: also no turn, no shift. */
const isNone = (value: unknown): boolean => isBlank(value) || value === 0 || value === "0" || (typeof value === "object" && Object.values(value as object).every(isNone));
/** A motion design has a place for every sort of motor. Those that it is not play no part. */
const isOther = (key: string, kind: unknown) => (KINDS as readonly unknown[]).includes(kind) && key !== kind && (KINDS as readonly string[]).includes(key);
/** Names and ids change nothing that is worked out. An unreadable one gets another without a word. */
const isLabel = (key: string) => key === "id" || key === "name";

/** The places in the file, as "job.rpm", whose value was left out, was not there or is another one now. */
export function replaced(raw: unknown, clean: unknown, path = ""): string[] {
  const at = (key: string | number) => (path ? `${path}.${key}` : String(key));
  if (raw === null || raw === undefined) return path && !isBlank(clean) ? [path] : [];
  if (Array.isArray(raw)) {
    if (!Array.isArray(clean)) return raw.length ? [path] : [];
    // One that was left out moves the others up, so those with a name are looked up by it.
    const added = clean.slice(raw.length).flatMap((item, n) => (isNone(item) ? [] : [at(raw.length + n + 1)]));
    return raw.flatMap((item, n) => {
      const id = idOf(item);
      const twin = id !== null && raw.filter((other) => idOf(other) === id).length === 1 && raw.length !== clean.length ? clean.find((other) => idOf(other) === id) : clean[n];
      return twin === undefined ? [at(n + 1)] : replaced(item, twin, at(n + 1));
    }).concat(added);
  }
  if (isObject(raw)) {
    if (!isObject(clean)) return Object.keys(raw).length ? [path] : [];
    return [
      ...Object.entries(raw).flatMap(([key, value]) => (isLabel(key) ? [] : key in clean ? replaced(value, clean[key], at(key)) : isBlank(value) ? [] : [at(key)])),
      ...Object.entries(clean).flatMap(([key, value]) => (isLabel(key) || key in raw || isNone(value) || isOther(key, clean.kind) ? [] : [at(key)])),
    ];
  }
  if (typeof raw === "number" && typeof clean === "number") return near(raw, clean) ? [] : [path];
  if (typeof raw === "string" && typeof clean === "string" && (raw.startsWith(clean) && clean.length >= 60)) return [];
  return raw === clean ? [] : [path];
}
/** What is inside the wrapping of a file this app made. */
export function insideOf(text: string): unknown {
  try {
    const raw = JSON.parse(text) as Record<string, unknown> | null;
    return raw && (raw.design ?? raw.circuit ?? raw.robot ?? raw.machine);
  } catch {
    return undefined;
  }
}
