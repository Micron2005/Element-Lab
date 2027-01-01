import { cleanBoard, cleanCoil } from "../board/clean";
import { TEXTS } from "../air/room";
import { partDef, PIN_MODES } from "./catalog";
import { newId, startTests } from "./doc";
import { BEHAVIOURS, OWN, OWN_PINS, OWN_SHAPE } from "./own";
import { pinOf, type Circuit, type CircuitPart, type OwnPart, type Wire } from "./types";

export const LIMITS = { code: 50000, parts: 60, wires: 300, own: 20, boards: 4, name: 60, mark: 12, sheet: 300 };
/** More than this would be left out when it is opened again. */
export const fits = (circuit: Circuit) => circuit.parts.length <= LIMITS.parts && circuit.wires.length <= LIMITS.wires;
export const FILE_KIND = "element-lab-circuit";

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown, most: number): Raw[] => (Array.isArray(value) ? value.filter(isRaw).slice(0, most) : []);
const text = (value: unknown, most: number, fallback = ""): string => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").slice(0, most) : fallback);
/** Code keeps its lines and tabs. Letters that show text in another order than it is in are left out: they can hide what it does. */
export const cleanCode = (value: unknown): string | undefined => (typeof value === "string" ? value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").slice(0, LIMITS.code) : undefined);
/** "constructor" and its like already mean something on every object, so they cannot be ids. */
const isId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value) && !(value in {});
const pick = <T extends string>(value: unknown, from: readonly T[], fallback: T): T => (from.includes(value as T) ? (value as T) : fallback);
const number = (value: unknown, low: number, high: number, fallback: number): number => (typeof value === "number" && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback);

/** Only an ordinary web address may become a link. */
export function safeLink(value: unknown): string {
  const found = text(value, LIMITS.sheet);
  try {
    const { protocol, href } = new URL(found);
    return protocol === "https:" || protocol === "http:" ? href : "";
  } catch {
    return "";
  }
}

export function cleanOwn(raw: Raw): OwnPart | null {
  if (!isId(raw.id)) return null;
  const behaviour = pick(raw.behaviour, BEHAVIOURS, "none");
  const { roles, numbers } = OWN_SHAPE[behaviour];
  const given = isRaw(raw.numbers) ? raw.numbers : {};
  const marks = (Array.isArray(raw.pins) ? raw.pins : []).slice(0, OWN_PINS).map((mark, k) => text(mark, LIMITS.mark) || String(k + 1));
  while (marks.length < roles.length) marks.push(String(marks.length + 1));
  const coil = isRaw(raw.coil) && behaviour === "three" ? cleanCoil(raw.coil) : null;
  return { id: raw.id, name: text(raw.name, LIMITS.name) || "?", sheet: safeLink(raw.sheet), behaviour, pins: marks, numbers: Object.fromEntries(numbers.map((item) => [item.key, number(given[item.key], item.min, item.max, item.start)])), ...(coil ? { coil } : {}) };
}

function cleanPart(raw: Raw, own: OwnPart[], seen: Set<string>): CircuitPart | null {
  if (!isId(raw.id) || seen.has(raw.id) || typeof raw.kind !== "string" || raw.kind.length > 80) return null;
  const def = partDef(raw.kind, own);
  if (!def) return null;
  seen.add(raw.id);
  const values = isRaw(raw.values) ? raw.values : {};
  const options = isRaw(raw.options) ? raw.options : {};
  const at = Array.isArray(raw.at) ? raw.at : [];
  const part: CircuitPart = {
    id: raw.id, kind: raw.kind, name: text(raw.name, LIMITS.name),
    values: Object.fromEntries(def.values.map((item) => [item.key, number(values[item.key], item.min, item.max, item.start)])),
    options: Object.fromEntries(def.options.map((item) => [item.key, pick(options[item.key], item.values, item.values[0])])),
    at: [Math.round(number(at[0], -400, 400, 0)), Math.round(number(at[1], -400, 400, 0))],
    turn: raw.turn === 90 || raw.turn === 180 || raw.turn === 270 ? raw.turn : 0,
  };
  if (def.group === "board") for (const pin of def.pins(part)) if (pin.role === "both" && options[pin.id] !== undefined) part.options[pin.id] = pick(options[pin.id], PIN_MODES, "read");
  const code = def.ports ? cleanCode(raw.code) : undefined;
  if (code !== undefined) part.code = code;
  const said = isRaw(raw.texts) ? raw.texts : {};
  const texts = (TEXTS[raw.kind] ?? []).flatMap(({ key, start, most, lines }) => { const found = lines ? cleanCode(said[key])?.slice(0, most) : typeof said[key] === "string" ? text(said[key], most) : undefined; return found === undefined || found === start ? [] : [[key, found]]; });
  if (texts.length) part.texts = Object.fromEntries(texts);
  return part;
}

/** Turns anything (a file, a link, old storage) into a circuit that is safe to use, or null when it is not one. */
export function cleanCircuit(raw: unknown): Circuit | null {
  if (!isRaw(raw) || raw.v !== 1 || !Array.isArray(raw.parts)) return null;
  const own: OwnPart[] = [];
  for (const item of list(raw.own, LIMITS.own)) {
    const found = cleanOwn(item);
    if (found && !own.some((other) => other.id === found.id)) own.push(found);
  }
  const seen = new Set<string>();
  const parts = list(raw.parts, LIMITS.parts).map((part) => cleanPart(part, own, seen)).filter((part) => part !== null);
  if (raw.parts.length && !parts.length) return null;
  const pins = new Set(parts.flatMap((part) => partDef(part.kind, own)!.pins(part).map((pin) => `${part.id}.${pin.id}`)));
  const wires: Wire[] = [];
  const pairs = new Set<string>();
  for (const item of list(raw.wires, LIMITS.wires)) {
    const { a, b } = item;
    if (typeof a !== "string" || typeof b !== "string" || a === b || !pins.has(a) || !pins.has(b)) continue;
    const pair = [a, b].sort().join("|");
    if (pairs.has(pair)) continue;
    pairs.add(pair);
    wires.push({ id: isId(item.id) && !wires.some((wire) => wire.id === item.id) ? item.id : `w${wires.length}-${newId()}`, a, b });
  }
  const boards = list(raw.boards, LIMITS.boards).map((item) => cleanBoard(item, new Set(parts.map((part) => part.id)), pins)).filter((item) => item !== null);
  const base = startTests();
  const tests = isRaw(raw.tests) ? raw.tests : {};
  const burn = isRaw(tests.burn) ? tests.burn : {};
  const battery = isRaw(tests.battery) ? tests.battery : {};
  return {
    v: 1, id: isId(raw.id) ? raw.id : newId(), name: text(raw.name, LIMITS.name) || "?", parts, wires, own,
    tests: { burn: { jam: typeof burn.jam === "boolean" ? burn.jam : base.burn.jam }, battery: { hoursPerDay: number(battery.hoursPerDay, 0.01, 24, base.battery.hoursPerDay), ...(battery.usb === true ? { usb: true } : {}) } },
    ...(boards.length ? { boards } : {}),
  };
}

export const toFile = (circuit: Circuit): string => JSON.stringify({ kind: FILE_KIND, circuit }, null, 1);
export function fromFile(content: string): Circuit | null {
  try {
    const raw: unknown = JSON.parse(content);
    return isRaw(raw) && raw.kind === FILE_KIND ? cleanCircuit(raw.circuit) : null;
  } catch {
    return null;
  }
}

// ---- Changes to a circuit ---------------------------------------------------------------------------------------------

export const joined = (circuit: Circuit, a: string, b: string) => circuit.wires.some((wire) => (wire.a === a && wire.b === b) || (wire.a === b && wire.b === a));
export function connect(circuit: Circuit, a: string, b: string): Circuit {
  return a === b || joined(circuit, a, b) || circuit.wires.length >= LIMITS.wires ? circuit : { ...circuit, wires: [...circuit.wires, { id: newId(), a, b }] };
}
export const cut = (circuit: Circuit, id: string): Circuit => ({ ...circuit, wires: circuit.wires.filter((wire) => wire.id !== id) });
export const removePart = (circuit: Circuit, id: string): Circuit => ({ ...circuit, parts: circuit.parts.filter((part) => part.id !== id), wires: circuit.wires.filter((wire) => pinOf(wire.a)[0] !== id && pinOf(wire.b)[0] !== id) });
/** New settings for a part. A setting can take a pin away, as a NOT gate has one input, and its wires go with it. */
export function patch(circuit: Circuit, id: string, make: (part: CircuitPart) => CircuitPart): Circuit {
  const next = { ...circuit, parts: circuit.parts.map((part) => (part.id === id ? make(part) : part)) };
  const part = next.parts.find((item) => item.id === id);
  if (!part) return circuit;
  const pins = new Set(partDef(part.kind, next.own)?.pins(part).map((pin) => pin.id));
  const lost = (ref: string) => { const [owner, pin] = pinOf(ref); return owner === id && !pins.has(pin); };
  return next.wires.some((wire) => lost(wire.a) || lost(wire.b)) ? { ...next, wires: next.wires.filter((wire) => !lost(wire.a) && !lost(wire.b)) } : next;
}
/** Adds or changes a part of one's own. Pins that are gone take their wires with them. */
export function keepOwn(circuit: Circuit, own: OwnPart): Circuit {
  const others = circuit.own.filter((item) => item.id !== own.id);
  return cleanCircuit({ ...circuit, own: circuit.own.some((item) => item.id === own.id) ? circuit.own.map((item) => (item.id === own.id ? own : item)) : [...others, own] }) ?? circuit;
}
/** Adds the numbers of a part to a circuit once, however often it is used. Null when it holds too many of them. */
export function withOwn(circuit: Circuit, own: OwnPart): { circuit: Circuit; kind: string } | null {
  const same = circuit.own.find((item) => item.name === own.name && item.behaviour === own.behaviour && JSON.stringify(item.numbers) === JSON.stringify(own.numbers));
  if (same) return { circuit, kind: OWN + same.id };
  const mine = { ...own, id: newId() };
  const next = keepOwn(circuit, mine);
  return next.own.some((item) => item.id === mine.id) ? { circuit: next, kind: OWN + mine.id } : null;
}
export const dropOwn = (circuit: Circuit, id: string): Circuit => {
  const kind = OWN + id;
  const next = circuit.parts.filter((part) => part.kind === kind).reduce((now, part) => removePart(now, part.id), circuit);
  return { ...next, own: next.own.filter((item) => item.id !== id) };
};
