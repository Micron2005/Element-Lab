import { deviceShelf, type Listed, type Shelf } from "./shelf";
import type { Tool } from "./find";
import { tr } from "./i18n";

export interface Mine extends Listed {
  tool: Tool;
  /** The name of the whole project that it is a piece of. */
  of?: string;
}

/** Where the Bench keeps its runs and the Formula lab its formulas. Both are plain lists, not designs. */
export const NOTEBOOK_KEY = "elementlab.notebook";
export const FORMULAS_KEY = "elementlab.saved";
const KEYS: Record<Tool, string> = {
  build: "elementlab.build.designs", circuits: "elementlab.circuit.designs", motors: "elementlab.motion.designs", machines: "elementlab.machine.designs",
  robots: "elementlab.robot.designs", project: "elementlab.project.designs", bench: NOTEBOOK_KEY, lab: FORMULAS_KEY,
};

type Raw = Record<string, unknown> | null;
const rows = (shelf: Pick<Shelf, "getItem">, key: string): Raw[] => {
  const raw: unknown = JSON.parse(shelf.getItem(key) ?? "[]");
  return Array.isArray(raw) ? raw : [];
};
const text = (value: unknown) => (typeof value === "string" ? value : "");
const size = (value: unknown) => (Array.isArray(value) ? value.length : 0);

/**
 * Every run on the Bench is kept there, which is a long list while someone tries amounts. Here the last one of each name is enough, and of
 * those that were never named the very last. The list itself has the newest first.
 */
const lastRuns = (runs: Raw[]): Raw[] => {
  const seen = new Set<string>();
  return runs.filter((run) => {
    const name = UNNAMED.test(text(run!.name)) ? "" : text(run!.name);
    return !seen.has(name) && seen.add(name);
  });
};
/** The name a run is given when none was typed: the word for it and the time, in either language. */
const UNNAMED = new RegExp(`^(${(["en", "es"] as const).map((locale) => tr(locale, "bench.experiment")).join("|")}) \\d`);

/** Everything kept in this browser, of every tool, the newest first. Loaded when it is asked for: each list comes with its tool. */
export async function mine(shelf: Shelf = deviceShelf()): Promise<Mine[]> {
  const [build, circuit, motion, machine, robot, project] = await Promise.all([
    import("./build/store"), import("./circuit/store"), import("./motion/store"), import("./machine/store"), import("./robot/store"), import("./project/store"),
  ]);
  const of = (tool: Tool, list: () => Omit<Mine, "tool">[]): Mine[] => {
    try {
      return list().map((item) => ({ ...item, tool }));
    } catch {
      return [];
    }
  };
  const pieces = new Map<string, string>();
  for (const item of of("project", () => project.projects.list(shelf))) {
    const whole = project.projects.load(shelf, item.id);
    for (const id of [whole?.body, whole?.circuit]) if (id) pieces.set(id, item.name);
  }
  const named = (list: Listed[]) => list.map((item) => (pieces.has(item.id) ? { ...item, of: pieces.get(item.id) } : item));
  return [
    ...of("build", () => named(build.listDesigns(shelf))), ...of("circuits", () => named(circuit.circuits.list(shelf))), ...of("motors", () => motion.motions.list(shelf)),
    ...of("machines", () => machine.machines.list(shelf)), ...of("robots", () => robot.robots.list(shelf)), ...of("project", () => project.projects.list(shelf)),
    ...of("bench", () => lastRuns(rows(shelf, NOTEBOOK_KEY).filter((item) => item && text(item.id))).map((item) => ({
      id: text(item!.id), name: text(item!.name), at: Date.parse(text(item!.createdAt)) || 0, parts: size((item!.experiment as Raw)?.parts),
    }))),
    // A formula is known by its name alone, and when it was saved was never written down.
    ...of("lab", () => rows(shelf, FORMULAS_KEY).filter((item) => item && text(item.name)).map((item) => ({ id: text(item!.name), name: text(item!.name), at: 0, parts: size(item!.parts) }))),
  ].sort((a, b) => b.at - a.at);
}

/** What puts a deleted thing back. */
export interface Undo { key: string; was: string; now: string }

/** A page that is kept behind this one holds a list of its own: it hears of this as it would of another tab's change. */
const tell = (key: string, newValue: string) => { if (typeof window !== "undefined") window.dispatchEvent(new StorageEvent("storage", { key, newValue })); };

/** Takes one thing away. Null when the browser will not let it, or it was gone already. */
export function discard(item: Pick<Mine, "tool" | "id">, shelf: Shelf = deviceShelf()): Undo | null {
  const key = KEYS[item.tool];
  try {
    const was = shelf.getItem(key) ?? "[]";
    const all = rows(shelf, key);
    const idOf = (row: Raw) => (item.tool === "bench" ? row?.id : item.tool === "lab" ? row?.name : (row?.design as Raw)?.id);
    // What cannot be read stays where it is: only this one goes.
    const left = all.filter((row) => idOf(row) !== item.id);
    if (left.length === all.length) return null;
    const now = JSON.stringify(left);
    shelf.setItem(key, now);
    tell(key, now);
    return { key, was, now };
  } catch {
    return null;
  }
}

/** Puts it back, unless something else was saved there since: that would be thrown away. */
export function putBack({ key, was, now }: Undo, shelf: Shelf = deviceShelf()): boolean {
  try {
    if (shelf.getItem(key) !== now) return false;
    shelf.setItem(key, was);
    tell(key, was);
    return true;
  } catch {
    return false;
  }
}

/** How long ago, in words: "yesterday", "3 days ago". */
export function ago(at: number, now: number, locale: string): string {
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  const say = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (!at || days < 0) return "";
  if (days < 14) return say.format(-days, "day");
  if (days < 60) return say.format(-Math.round(days / 7), "week");
  return say.format(-Math.round(days / 30.4), "month");
}
