import type { Design, Unit } from "../build/types";
import { cleanCircuit } from "../circuit/clean";
import type { Circuit } from "../circuit/types";
import type { Shelf } from "../shelf";
import { verdictOf, type Blame, type Figure, type Finding, type Level, type Msg, type Opens, type Project, type ProjectReport, type Section } from "./types";

/** The last report of each project, kept in this browser beside the projects themselves. */
export const REPORT_KEY = "elementlab.project.reports";
/** How a kept report is written. Goes up only when that changes. Whether the test itself still answers the same is told by `build`. */
const FORMAT_V = 1;
/** Reports are long. Only the latest few are kept, so they never crowd out the designs. */
export const KEPT_REPORTS = 10;

export interface KeptReport {
  /** When the test ran. */
  at: number;
  /** Which build of the app ran it. Empty: not known. Another build may answer differently, so its answer is shown as one of an earlier version. */
  build: string;
  /** What it was run on, as stampOf gives it. Another stamp now means the answer is about how it was. */
  stamp: string;
  /** What the words of the report need: the unit of the body, and the circuit whose parts they name, as they were then. */
  unit: Unit;
  circuit: Circuit | null;
  report: ProjectReport;
}

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const own = (raw: Raw, key: string): unknown => (Object.prototype.hasOwnProperty.call(raw, key) ? raw[key] : undefined);

/** The same thing written with its keys in another order is still the same thing. */
const ordered = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(ordered);
  if (!isRaw(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().filter((key) => value[key] !== undefined).map((key) => [key, ordered(value[key])]));
};
/** A project as text, the same however its keys were ordered: to tell whether two copies of it say the same. */
export const written = (project: Project): string => JSON.stringify(ordered(project));
/**
 * Everything the answer of a test depends on, as one short text: how the project joins its pieces, the body and the circuit.
 * The name of the project is left out, as it changes nothing about what a test finds.
 */
export function stampOf(project: Project | null, body: Design | null, circuit: Circuit | null): string {
  const text = JSON.stringify(ordered([FORMAT_V, project && { ...project, name: "" }, body, circuit]));
  // Two 32-bit sums side by side (cyrb53): far more than enough to tell "the same" from "changed".
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let k = 0; k < text.length; k += 1) {
    const code = text.charCodeAt(k);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${(b >>> 0).toString(36)}.${(a >>> 0).toString(36)}.${text.length.toString(36)}`;
}

const LEVELS: Level[] = ["ok", "warn", "fail", "unknown"];
const BLAMED: Blame[] = ["body", "circuit", "code", "joined", "limit", "fault"];
const OPENED: Opens[] = ["build", "circuits", "project"];
const KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,99}$/;
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

function cleanMsg(raw: unknown, depth = 0): Msg | null {
  if (!isRaw(raw) || typeof raw.key !== "string" || !KEY.test(raw.key) || depth > 6) return null;
  if (raw.vars === undefined) return { key: raw.key };
  if (!isRaw(raw.vars)) return null;
  const vars: NonNullable<Msg["vars"]> = {};
  const entries = Object.entries(raw.vars);
  if (entries.length > 24) return null;
  for (const [name, value] of entries) {
    // "constructor" and its like already mean something on every object.
    if (!NAME.test(name) || name in {}) return null;
    if (typeof value === "string") vars[name] = value.slice(0, 600);
    else if (typeof value === "number") vars[name] = value;
    else if (!isRaw(value)) return null;
    else if (typeof value.mm === "number") vars[name] = { mm: value.mm };
    else if (typeof value.n === "number" && typeof value.u === "string" && value.u.length <= 8) vars[name] = { n: value.n, u: value.u } as NonNullable<Msg["vars"]>[string];
    else if (typeof value.part === "string" && value.part.length <= 64) vars[name] = { part: value.part, ...(typeof value.pin === "string" && value.pin.length <= 64 ? { pin: value.pin } : {}) };
    else {
      const inner = cleanMsg(value, depth + 1);
      if (!inner) return null;
      vars[name] = inner;
    }
  }
  return { key: raw.key, vars };
}

function cleanFinding(raw: unknown): Finding | null {
  if (!isRaw(raw) || typeof raw.id !== "string" || !raw.id || raw.id.length > 120 || !LEVELS.includes(raw.level as Level)) return null;
  const text = cleanMsg(raw.text);
  if (!text) return null;
  const finding: Finding = { id: raw.id, level: raw.level as Level, text };
  if (raw.blame !== undefined) {
    if (!BLAMED.includes(raw.blame as Blame)) return null;
    finding.blame = raw.blame as Blame;
  }
  if (raw.open !== undefined) {
    if (!OPENED.includes(raw.open as Opens)) return null;
    finding.open = raw.open as Opens;
  }
  if (raw.numbers !== undefined) {
    if (!Array.isArray(raw.numbers) || raw.numbers.length > 60) return null;
    const numbers: Figure[] = [];
    for (const item of raw.numbers) {
      const [label, value] = isRaw(item) ? [cleanMsg(item.label), cleanMsg(item.value)] : [null, null];
      if (!label || !value) return null;
      numbers.push({ label, value });
    }
    finding.numbers = numbers;
  }
  if (raw.aside !== undefined) {
    if (raw.aside !== true) return null;
    finding.aside = true;
  }
  if (raw.notes !== undefined) {
    if (!Array.isArray(raw.notes) || raw.notes.length > 60) return null;
    const notes: Msg[] = [];
    for (const item of raw.notes) {
      const note = cleanMsg(item);
      if (!note) return null;
      notes.push(note);
    }
    finding.notes = notes;
  }
  return finding;
}

/**
 * Turns what was kept of a report into one that is safe to show, or null. Never throws.
 * A report with anything in it that cannot be read is not shown at all: half an answer could pass for a whole one.
 */
export function cleanReport(raw: unknown): ProjectReport | null {
  try {
    if (!isRaw(raw) || !Array.isArray(raw.sections) || raw.sections.length > 3) return null;
    const sections: Section[] = [];
    const seen = new Set<string>();
    for (const id of ["body", "circuit", "together"] as const) {
      const found = raw.sections.filter((item) => isRaw(item) && item.id === id);
      if (found.length > 1) return null;
      const list: unknown = found.length ? (found[0] as Raw).findings : [];
      if (!Array.isArray(list) || list.length > 300) return null;
      const findings: Finding[] = [];
      for (const item of list) {
        const finding = cleanFinding(item);
        if (!finding || seen.has(finding.id)) return null;
        seen.add(finding.id);
        findings.push(finding);
      }
      sections.push({ id, findings });
    }
    if (raw.sections.some((item) => !isRaw(item) || !["body", "circuit", "together"].includes(item.id as string))) return null;
    // The verdict is worked out again from what is shown, so the two can never disagree.
    const all = sections.flatMap((section) => section.findings);
    // A test always finds something. One with nothing in it was not kept whole, and nothing checked must not read as a pass.
    if (!all.length) return null;
    return { verdict: verdictOf(all), sections };
  } catch {
    return null;
  }
}

/** What was kept for one project, made safe, or null. Never throws. */
export function cleanKept(raw: unknown): KeptReport | null {
  try {
    if (!isRaw(raw) || raw.v !== FORMAT_V || typeof raw.at !== "number" || !Number.isFinite(raw.at) || raw.at <= 0) return null;
    if (typeof raw.stamp !== "string" || !/^[a-z0-9.]{1,60}$/.test(raw.stamp) || (raw.unit !== "mm" && raw.unit !== "in")) return null;
    const circuit = raw.circuit === null ? null : cleanCircuit(raw.circuit);
    if (raw.circuit !== null && !circuit) return null;
    const report = cleanReport(raw.report);
    // One that was kept before builds were told apart comes from an earlier one.
    const build = typeof raw.build === "string" && /^[A-Za-z0-9._-]{1,64}$/.test(raw.build) ? raw.build : "";
    return report ? { at: raw.at, build, stamp: raw.stamp, unit: raw.unit, circuit, report } : null;
  } catch {
    return null;
  }
}

// A number such as "no limit" has no way of being written in this kind of text, so it is written as words and read back.
const write = (_key: string, value: unknown): unknown => (typeof value === "number" && !Number.isFinite(value) ? { $n: String(value) } : value);
const read = (_key: string, value: unknown): unknown => (isRaw(value) && typeof value.$n === "string" && Object.keys(value).length === 1 ? Number(value.$n) : value);
const readAll = (shelf: Pick<Shelf, "getItem">): Raw => {
  const raw: unknown = JSON.parse(shelf.getItem(REPORT_KEY) ?? "{}", read);
  return isRaw(raw) ? raw : {};
};

/** The last report of this project, or null when none was kept or it cannot be read. */
export function loadReport(shelf: Pick<Shelf, "getItem">, id: string): KeptReport | null {
  try {
    return cleanKept(own(readAll(shelf), id));
  } catch {
    return null;
  }
}
/**
 * Keeps this report as the last one of its project. `alive` are the ids of the projects that still exist: what was kept for any other goes.
 * False when it could not be kept (storage full or refused). That loses nothing but the report after a reload.
 */
export function saveReport(shelf: Shelf, id: string, kept: KeptReport, alive: readonly string[]): boolean {
  try {
    let all: Raw = {};
    try { all = readAll(shelf); } catch (error) { if (!(error instanceof SyntaxError)) throw error; }
    const others = alive.filter((key) => key !== id).map((key) => [key, own(all, key)] as const).filter((item): item is readonly [string, Raw] => isRaw(item[1]));
    others.sort((a, b) => (Number(b[1].at) || 0) - (Number(a[1].at) || 0));
    shelf.setItem(REPORT_KEY, JSON.stringify(Object.fromEntries([[id, { v: FORMAT_V, ...kept }], ...others.slice(0, KEPT_REPORTS - 1)]), write));
    return true;
  } catch {
    return false;
  }
}
/** Forgets what was kept for this project. */
export function dropReport(shelf: Shelf, id: string): void {
  try {
    const all = readAll(shelf);
    if (!Object.prototype.hasOwnProperty.call(all, id)) return;
    shelf.setItem(REPORT_KEY, JSON.stringify(Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)), write));
  } catch {
    // Nothing could be read or written: there is nothing to forget either.
  }
}
