import { parseStoredCustom } from "../bench/custom";
import { cleanExperiment } from "../share";
import { isQuick, newDesign, newTests, tidy } from "./doc";
import { evaluate, NAME_PATTERN, namesIn, resolveNames, type Evaluated } from "./expr";
import { DRAWN_MOST, MAX_POINTS } from "./outline";
import { kindDef, SITS_ON, unwritten } from "./parts";
import { MM_PER } from "./resolve";
import { cleanTried } from "./tried";
import { AXES, SIDES, type Copies, type Design, type Join, type JoinKind, type Making, type NamedSize, type OutlinePoint, type Part, type SavedMix, type Step, type StepKind, type Unit, type Vec } from "./types";

export const LIMITS = { parts: 40, steps: 100, names: 60, mixes: 20, text: 120, name: 60, words: 60 };
export const FILE_KIND = "element-lab-build";
export const JOIN_KINDS: JoinKind[] = ["one-piece", "glued", "screwed", "push-fit", "loose"];

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown, most: number): Raw[] => (Array.isArray(value) ? value.filter(isRaw).slice(0, most) : []);
const text = (value: unknown, most: number, fallback = ""): string =>
  (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").slice(0, most) : fallback);
const size = (value: unknown, fallback = ""): string => (typeof value === "number" && Number.isFinite(value) ? tidy(value) : text(value, LIMITS.text, fallback));
/** "constructor" and its like already mean something on every object, so they cannot be ids. */
const isId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value) && !(value in {});
const pick = <T extends string>(value: unknown, from: readonly T[], fallback: T): T => (from.includes(value as T) ? (value as T) : fallback);
const number = (value: unknown, low: number, high: number, fallback: number): number =>
  (typeof value === "number" && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback);
const three = (value: unknown): [string, string, string] => [0, 1, 2].map((i) => size(Array.isArray(value) ? value[i] : undefined, "0")) as [string, string, string];

function cleanCopies(raw: unknown): Copies | null {
  if (!isRaw(raw) || !["row", "circle", "mirror"].includes(String(raw.way))) return null;
  const along = pick(raw.along, AXES, "x");
  return {
    way: raw.way as Copies["way"], along, count: size(raw.count, "1"), gap: size(raw.gap, "0"),
    beside: pick(raw.beside, AXES.filter((axis) => axis !== along), along === "x" ? "y" : "x"), rows: size(raw.rows, "1"), rowGap: size(raw.rowGap, "0"), angle: size(raw.angle, "360"),
  };
}

function cleanStep(raw: Raw, seen: Set<string>): Step | null {
  if (!isId(raw.id) || seen.has(raw.id) || typeof raw.kind !== "string" || (raw.kind !== "part" && !isQuick(raw.kind))) return null;
  seen.add(raw.id);
  const kind = raw.kind as StepKind;
  const def = kindDef(kind);
  const sizes = isRaw(raw.sizes) ? raw.sizes : {};
  const options = isRaw(raw.options) ? raw.options : {};
  const copies = cleanCopies(raw.copies);
  return {
    id: raw.id, kind, op: def.cutOnly ? "cut" : pick(raw.op, ["add", "cut"], "add"),
    sizes: Object.fromEntries(def.sizes.map((item) => [item.key, size(sizes[item.key], unwritten(item))])),
    options: kind === "part" ? { part: isId(options.part) ? options.part : "" } : Object.fromEntries(def.options.map((item) => [item.key, pick(options[item.key], item.values, item.values[0])])),
    at: three(raw.at), turn: three(raw.turn), hidden: raw.hidden === true,
    ...(kind === "text" ? { text: text(raw.text, LIMITS.words) } : {}),
    ...(kind === "drawn" ? { outline: list(raw.outline, MAX_POINTS).map((point): OutlinePoint => ({ x: number(point.x, -DRAWN_MOST, 2 * DRAWN_MOST, 0), y: number(point.y, -DRAWN_MOST, DRAWN_MOST, 0), r: number(point.r, 0, DRAWN_MOST, 0) })) } : {}),
    ...(copies ? { copies } : {}),
  };
}

function cleanPart(raw: Raw, seen: Set<string>): Part | null {
  if (!isId(raw.id) || seen.has(raw.id)) return null;
  seen.add(raw.id);
  const seat = isRaw(raw.seat) && isId(raw.seat.on) && raw.seat.on !== raw.id ? { on: raw.seat.on, end: pick(raw.seat.end, ["top", "bottom"], "top") } : null;
  return {
    id: raw.id, name: text(raw.name, LIMITS.name) || "?", material: text(raw.material, 80, "petg"), making: pick<Making>(raw.making, ["printed", "cut", "moulded"], "printed"),
    up: pick(raw.up, AXES, "z"), grain: pick(raw.grain, AXES, "x"), hollowInfill: raw.hollowInfill === true, ...(raw.infill === undefined ? {} : { infill: number(raw.infill, 0, 100, 20) }), ...(raw.walls === undefined ? {} : { walls: number(raw.walls, 0.1, 100, 0.9) }), seat, at: three(raw.at), turn: three(raw.turn),
    steps: list(raw.steps, LIMITS.steps).map((step) => cleanStep(step, seen)).filter((step) => step !== null), hidden: raw.hidden === true,
    ...(typeof raw.colour === "string" && /^#[0-9a-f]{6}$/i.test(raw.colour) ? { colour: raw.colour.toLowerCase() } : {}),
  };
}

/** Turns anything (a file, a link, old storage) into a design that is safe to use, or null when it is not one. */
export function cleanDesign(raw: unknown): Design | null {
  if (!isRaw(raw) || raw.v !== 1 || !Array.isArray(raw.parts)) return null;
  const base = newDesign(text(raw.name, LIMITS.name) || "?", pick<Unit>(raw.unit, ["mm", "in"], "mm"));
  const seen = new Set<string>();
  const parts = list(raw.parts, LIMITS.parts).map((part) => cleanPart(part, seen)).filter((part) => part !== null);
  if (raw.parts.length && !parts.length) return null;
  const known = new Set(parts.map((part) => part.id));
  const names: NamedSize[] = [];
  for (const item of list(raw.names, LIMITS.names)) {
    const name = text(item.name, 40);
    if (NAME_PATTERN.test(name) && !names.some((other) => other.name === name)) names.push({ name, value: size(item.value) });
  }
  const pairs = new Set<string>();
  const joins: Join[] = [];
  for (const item of list(raw.joins, LIMITS.parts * 3)) {
    const pair = [item.a, item.b].map(String).sort().join("|");
    if (!known.has(String(item.a)) || !known.has(String(item.b)) || item.a === item.b || pairs.has(pair)) continue;
    pairs.add(pair);
    joins.push({ id: isId(item.id) ? item.id : pair.replace("|", "-").slice(0, 64), a: String(item.a), b: String(item.b), kind: pick(item.kind, JOIN_KINDS, "loose"), glue: "epoxy" });
  }
  const mixes: SavedMix[] = [];
  for (const item of list(raw.mixes, LIMITS.mixes)) {
    if (!isId(item.id) || mixes.some((mix) => mix.id === item.id)) continue;
    const custom = parseStoredCustom(item.custom);
    const { experiment, dropped } = cleanExperiment(item.experiment, custom);
    const lost = [...new Set([...(Array.isArray(item.dropped) ? item.dropped.filter(isId) : []), ...dropped.map((id) => text(id, 64))])].slice(0, 20);
    mixes.push({ id: item.id, name: text(item.name, LIMITS.name) || "?", use: pick(item.use, ["fluid", "material"], "fluid"), experiment, custom, ...(lost.length ? { dropped: lost } : {}) });
  }
  const tried = cleanTried(raw.tried);
  const tests = isRaw(raw.tests) ? raw.tests : {};
  const [p, s, l] = [tests.pressure, tests.spray, tests.load].map((item) => (isRaw(item) ? item : {}));
  const d = newTests();
  const spots = (key: "heldAt" | "whereAt", raw: unknown) => {
    const list = (Array.isArray(raw) ? raw : []).filter((at): at is Vec => Array.isArray(at) && at.length === 3 && at.every((v) => typeof v === "number" && Math.abs(v) <= 1e5)).slice(0, 24).map((at) => [...at] as Vec);
    return list.length ? { [key]: list } : {};
  };
  const part = (value: unknown) => (known.has(String(value)) ? String(value) : "");
  return {
    ...base, id: isId(raw.id) ? raw.id : base.id, names, joins, mixes,
    parts: parts.map((item) => ({ ...item, seat: item.seat && known.has(item.seat.on) ? item.seat : null })),
    ...(tried ? { tried } : {}),
    tests: {
      pressure: { part: part(p.part), bar: number(p.bar, 0.01, 10_000, d.pressure.bar), margin: number(p.margin, 1, 20, d.pressure.margin), staysOn: p.staysOn !== false },
      spray: { mode: pick(s.mode, ["now", "best", "wanted"], d.spray.mode), fluid: text(s.fluid, 80, d.spray.fluid), whole: s.whole === true, distanceM: number(s.distanceM, 0.05, 200, d.spray.distanceM), strandMm: number(s.strandMm, 0.05, 50, d.spray.strandMm) },
      load: {
        part: part(l.part), kg: number(l.kg, 0, 1e6, d.load.kg), where: pick(l.where, ["tip", "spread", ...SIDES, "holes", "picked"], "tip"), held: pick(l.held, ["one", "both", ...SIDES, "holes", "picked"], "one"),
        staysOn: l.staysOn !== false, margin: number(l.margin, 1, 20, d.load.margin), droop: number(l.droop, 1, 1000, d.load.droop),
        ...(l.way === undefined ? {} : { way: pick(l.way, [...SIDES, "in", "out", "twist"] as const, "bottom") }), ...(l.turn === undefined ? {} : { turn: number(l.turn, 0, 1e6, 1) }),
        ...spots("heldAt", l.heldAt), ...spots("whereAt", l.whereAt),
      },
    },
  };
}

/** One mix on its own, made safe to use. */
export const cleanMix = (raw: unknown): SavedMix | null => cleanDesign({ v: 1, parts: [], mixes: [raw] })?.mixes[0] ?? null;

export const toFile = (design: Design): string => JSON.stringify({ kind: FILE_KIND, design }, null, 1);

export function fromFile(content: string): Design | null {
  if (content.length > 2_000_000) return null;
  try {
    const raw: unknown = JSON.parse(content);
    return isRaw(raw) && raw.kind === FILE_KIND ? cleanDesign(raw.design) : null;
  } catch {
    return null;
  }
}

/** The plain numbers and the names of a sum, as the sums themselves are read: a digit inside a name is no number. */
const WORDS = /\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+|[A-Za-z_][A-Za-z0-9_]*/g;
/** With more names than this, or more plain numbers in one sum, not every reading is tried. */
const NAMES_TRIED = 8;
const NUMBERS_TRIED = 4;

/**
 * Changes the unit without changing any real size. A sum stays a sum wherever it can still give the same length (B10-10):
 * - a name is a length (20 mm becomes 0.7874 in) or a plain count (20 teeth stay 20). Nothing in the file says which, so every reading
 *   is tried, and the one that keeps the most sums is taken. With nothing to tell them apart, a name is a length;
 * - a plain number inside a sum may be a length too ("wall + 0.2"): the fewest such numbers are converted that make the sum right.
 * A sum that no reading keeps right becomes the number it stood for, as before.
 */
export function changeUnit(design: Design, unit: Unit): Design {
  if (unit === design.unit) return design;
  const factor = MM_PER[design.unit] / MM_PER[unit];
  const before = resolveNames(design.names);
  // Finer than anything a workshop can measure, and coarse enough that going there and back gives 30, not 29.99994.
  const digits = unit === "mm" ? 3 : 5;
  const neat = (value: number) => tidy(Number(value.toFixed(digits)));
  const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) <= 2 * 10 ** -digits;
  const plain = (value: string) => /^\s*[-+]?[\d.,]+(e[-+]?\d+)?\s*$/i.test(value);

  /** The sum as it is if it gives `want` with these names, or with the fewest of its plain numbers converted. Null when nothing does. */
  const keep = (value: string, want: number, names: Map<string, Evaluated>, by: number): string | null => {
    if (plain(value)) return null;
    if (near(evaluate(value, names).value, want)) return value;
    const numbers = by === 1 ? [] : [...value.matchAll(WORDS)].filter((found) => /^[\d.]/.test(found[0]));
    if (!numbers.length || numbers.length > NUMBERS_TRIED) return null;
    const bits = (pick: number) => pick.toString(2).replace(/0/g, "").length;
    const picks = Array.from({ length: 2 ** numbers.length - 1 }, (_, n) => n + 1).sort((a, b) => bits(a) - bits(b) || a - b);
    for (const pick of picks) {
      let next = value;
      for (let n = numbers.length - 1; n >= 0; n -= 1) {
        if (!(pick & (1 << n))) continue;
        const found = numbers[n];
        next = next.slice(0, found.index) + neat(Number(found[0]) * by) + next.slice(found.index! + found[0].length);
      }
      if (near(evaluate(next, names).value, want)) return next;
    }
    return null;
  };

  // Every length and every count in the design that is written as a sum, with what its value is multiplied by.
  const uses: [string, number][] = [];
  const note = (value: string, by: number): void => { if (!plain(value) && namesIn(value).length) uses.push([value, by]); };
  const scaleOf = (step: Step, key: string) => (kindDef(step.kind).sizes.find((item) => item.key === key)?.type ? 1 : factor);
  for (const part of design.parts) {
    part.at.forEach((value) => note(value, factor));
    part.turn.forEach((value) => note(value, 1));
    for (const step of part.steps) {
      for (const [key, value] of Object.entries(step.sizes)) note(value, scaleOf(step, key));
      step.at.forEach((value) => note(value, factor));
      step.turn.forEach((value) => note(value, 1));
      if (step.copies) { note(step.copies.gap, factor); note(step.copies.rowGap, factor); note(step.copies.count, 1); note(step.copies.rows, 1); note(step.copies.angle, 1); }
    }
  }

  // Sizes used by others go first, so each sum is judged against what its names have become.
  const source = new Map(design.names.map((item) => [item.name, item]));
  // A name that many sums multiply carries its rounding into all of them. Written two digits finer, it does not.
  const finer = (value: number) => (Math.abs(value) < 1e-4 ? neat(value) : String(Number(value.toFixed(digits + 2))));
  /**
   * The names after the change, when the names whose bit is set in `counts` are plain counts and the others are lengths. With `fine`, the
   * lengths among them are written two digits finer.
   */
  const read = (counts: number, fine = false): { done: Map<string, NamedSize>; after: Map<string, Evaluated>; kept: number } => {
    const done = new Map<string, NamedSize>();
    const after = new Map<string, Evaluated>();
    let kept = 0;
    const visit = (item: NamedSize): void => {
      if (done.has(item.name)) return;
      done.set(item.name, item);
      for (const other of namesIn(item.value)) if (source.has(other)) visit(source.get(other)!);
      const old = before.get(item.name)?.value;
      const by = counts & (1 << design.names.indexOf(item)) ? 1 : factor;
      const same = old === undefined ? item.value : plain(item.value) ? (by === 1 ? item.value : null) : keep(item.value, old * by, after, by);
      if (same !== null && old !== undefined && !plain(item.value)) kept += 1;
      const next = same !== null ? (same === item.value ? item : { ...item, value: same }) : { ...item, value: by === 1 ? tidy(old!) : (fine ? finer : neat)(old! * by) };
      done.set(item.name, next);
      after.set(item.name, evaluate(next.value, after));
    };
    design.names.forEach(visit);
    for (const [value, by] of uses) { const old = evaluate(value, before).value; if (old !== undefined && keep(value, old * by, after, by) !== null) kept += 1; }
    return { done, after, kept };
  };
  // All lengths first: with nothing to choose between two readings, the one with fewer counts stays, and the plainer numbers.
  let best = read(0);
  if (design.names.length <= NAMES_TRIED) {
    const bits = (pick: number) => pick.toString(2).replace(/0/g, "").length;
    const readings = Array.from({ length: 2 ** design.names.length }, (_, n) => n).sort((a, b) => bits(a) - bits(b) || a - b);
    for (const fine of [false, true]) for (const counts of readings) { const tried = read(counts, fine); if (tried.kept > best.kept) best = tried; }
  } else { const tried = read(0, true); if (tried.kept > best.kept) best = tried; }
  const { done, after } = best;
  const names = design.names.map((item) => done.get(item.name)!);
  const convert = (value: string, by: number): string => {
    const old = evaluate(value, before).value;
    if (old === undefined) return value;
    if (plain(value)) return by === 1 ? value : neat(old * by);
    return keep(value, old * by, after, by) ?? (by === 1 ? tidy(old) : neat(old * by));
  };
  const lengths = (values: [string, string, string]) => values.map((value) => convert(value, factor)) as [string, string, string];
  const angles = (values: [string, string, string]) => values.map((value) => convert(value, 1)) as [string, string, string];
  return {
    ...design, unit, names,
    parts: design.parts.map((part) => ({
      ...part, at: lengths(part.at), turn: angles(part.turn),
      steps: part.steps.map((step) => ({ ...step, sizes: Object.fromEntries(Object.entries(step.sizes).map(([key, value]) => [key, convert(value, scaleOf(step, key))])),
        ...(step.copies ? { copies: { ...step.copies, gap: convert(step.copies.gap, factor), rowGap: convert(step.copies.rowGap, factor), count: convert(step.copies.count, 1), rows: convert(step.copies.rows, 1), angle: convert(step.copies.angle, 1) } } : {}), at: lengths(step.at), turn: angles(step.turn) })),
    })),
  };
}

/** Removes a part and everything that pointed at it. */
export function removePart(design: Design, id: string): Design {
  return {
    ...design,
    parts: design.parts.filter((part) => part.id !== id).map((part) => (part.seat?.on === id ? { ...part, seat: null } : part)),
    joins: design.joins.filter((join) => join.a !== id && join.b !== id),
  };
}

/** What kind of part this closure could sit on, among those in the design. */
export const seatsFor = (design: Design, part: Part): Part[] => {
  const first = part.steps.find((step) => !step.hidden)?.kind;
  return first && SITS_ON[first] ? design.parts.filter((other) => other.id !== part.id && other.steps.find((step) => !step.hidden)?.kind === SITS_ON[first]) : [];
};
