import type { Stock } from "./mixes";
import { msg, type Design, type Finding, type Msg, type Part, type Tried } from "./types";

/**
 * A strip of the same stuff, made the same way, laid across two supports with a weight hung from its middle.
 * The oldest strength test there is, and one that a kitchen can do.
 */
export const TRIED_LIMITS: Record<keyof Tried, [number, number]> = {
  span: [10, 2000], wide: [1, 300], thick: [0.3, 100], broke: [0.01, 5000], up: [0.01, 5000], sagKg: [0.001, 5000], sag: [0.05, 300],
};
export const TRIED = Object.keys(TRIED_LIMITS) as (keyof Tried)[];
export const triedKey = (part: Pick<Part, "material" | "making">) => `${part.material}|${part.making}`;
/** Metal is made to a standard and hardly to be broken at home. Rubber bends out of the way. */
export const canTry = (stock: Stock) => stock.family === "plastic" || stock.family === "wood";

/**
 * A bent plastic strip carries more than a pulled one, because its outside gives a little and the inside takes over: half as much again for a
 * flat strip that gives all the way through. What is published for wood is measured by bending already.
 */
export const bendsMore = (family: Stock["family"]) => (family === "wood" ? 1 : 1.5);
/** Two strips from the same printer or plank differ. So does the next part, and it should not be the weak one. */
const HELD_BACK = { plastic: 0.85, wood: 0.75, metal: 1, rubbery: 1 } as const;
const G = 9.81;
const stress = (tried: Tried, kg: number) => (3 * kg * G * tried.span!) / (2 * tried.wide! * tried.thick! ** 2);
export interface Learned { along?: number; across?: number; stiffnessGPa?: number }
export function learned(tried: Tried | undefined, family: Stock["family"]): Learned {
  if (!tried?.span || !tried.wide || !tried.thick) return {};
  const holds = (kg: number) => (stress(tried, kg) / bendsMore(family)) * HELD_BACK[family];
  return {
    ...(tried.broke ? { along: holds(tried.broke) } : {}), ...(tried.up ? { across: holds(tried.up) } : {}),
    ...(tried.sagKg && tried.sag ? { stiffnessGPa: (tried.sagKg * G * tried.span ** 3) / (4 * tried.wide * tried.thick ** 3 * tried.sag) / 1000 } : {}),
  };
}

/** `careful` is for things that burst: a strip that did better than what is published is not counted there. */
export function withTried(design: Design, part: Pick<Part, "material" | "making">, stock: Stock, careful = false): Stock {
  if (!canTry(stock)) return stock;
  const now = learned(design.tried?.[triedKey(part)], stock.family);
  if (now.along === undefined && now.across === undefined && now.stiffnessGPa === undefined) return stock;
  const { grade } = stock;
  const kept = (value: number, book: number) => (careful ? Math.min(value, book) : value);
  const along = now.along === undefined ? grade.along : kept(now.along, grade.along);
  // Without a strip of its own the weak way keeps its share of the strong way.
  const across = now.across !== undefined ? kept(now.across, grade.across) : grade.across * (along / grade.along);
  return {
    ...stock, tried: { strength: now.along !== undefined, layers: now.across !== undefined, bends: now.stiffnessGPa !== undefined },
    grade: { ...grade, along, across: Math.min(along, across), stiffnessGPa: now.stiffnessGPa ?? grade.stiffnessGPa, ...(now.across !== undefined ? { acrossGuess: false } : {}) },
  };
}

/** A strip on supports closer together than this many times its thickness does not simply bend. The warning says this same number. */
export const SHORT_STRIP = 12;

/** What stands out when a strip is set beside what is published for the same stuff. */
export function triedNotes(book: Stock, tried: Tried | undefined): { level: Finding["level"]; text: Msg }[] {
  const now = learned(tried, book.family);
  const out: { level: Finding["level"]; text: Msg }[] = [];
  const say = (key: string, level: Finding["level"] = "warn", vars?: Msg["vars"]) => out.push({ level, text: msg(`build.tried.${key}`, vars) });
  if (tried?.span && tried.thick && tried.span < SHORT_STRIP * tried.thick) say("short", "warn", { times: SHORT_STRIP, span: { mm: SHORT_STRIP * tried.thick } });
  if (book.known && now.along !== undefined) { const share = now.along / book.grade.along; if (share < 0.5) say("weak"); else if (share > 1.9) say("strong"); }
  if (now.across !== undefined && now.along !== undefined && now.across > now.along * 1.1) say("swapped");
  if (book.known && book.grade.stiffnessGPa !== null && now.stiffnessGPa !== undefined) { const share = now.stiffnessGPa / book.grade.stiffnessGPa; if (share < 0.4 || share > 2.2) say("sagOdd"); }
  if (!out.length && (now.along !== undefined || now.stiffnessGPa !== undefined)) say("good", "ok");
  return out;
}

/**
 * Where a real one most likely gives way, as shares of what the sums say. The sums use the weak end of what is published, and count bent plastic
 * as if it were pulled, so most real ones hold more. The app's own estimate.
 */
export function givesWay(stock: Stock, part: Pick<Part, "making">, bent: boolean, staysOn: boolean): [number, number] {
  const more = bent ? bendsMore(stock.family) : 1;
  const range: [number, number] = stock.tried?.strength && (bent || stock.family !== "plastic") ? [more, more / HELD_BACK[stock.family] ** 2]
    : stock.family === "metal" ? [0.95, 1.4] : stock.family === "wood" ? [0.6, 1.5] : [part.making === "printed" ? 0.7 : 0.8, more * 1.4];
  return staysOn && stock.longTermGuess ? [range[0] * 0.7, range[1] * 1.6] : range;
}
export const between = (n: number, [low, high]: [number, number], unit: "kg" | "bar"): Msg => msg("build.between", { low: msg(`build.unit.${unit}`, { n: n * low }), high: msg(`build.unit.${unit}`, { n: n * high }) });
/** The same for how far it bends. */
export const bendsOff = (stock: Stock, staysOn: boolean): number => (stock.tried?.bends ? 0.12 : stock.family === "metal" ? 0.05 : stock.family === "wood" ? 0.3 : 0.25) + (staysOn && stock.family !== "metal" ? 0.25 : 0);
export function cleanTried(raw: unknown): Record<string, Tried> | undefined {
  if (typeof raw !== "object" || !raw || Array.isArray(raw)) return undefined;
  const out: Record<string, Tried> = {};
  for (const [key, from] of Object.entries(raw).slice(0, 60)) {
    if (!/^[\w:.-]{1,80}\|(printed|cut|moulded)$/.test(key) || key.startsWith("__") || typeof from !== "object" || !from) continue;
    const tried: Tried = {};
    for (const name of TRIED) { const value = (from as Record<string, unknown>)[name]; if (typeof value === "number" && value >= TRIED_LIMITS[name][0] && value <= TRIED_LIMITS[name][1]) tried[name] = value; }
    if (Object.keys(tried).length) out[key] = tried;
  }
  return Object.keys(out).length ? out : undefined;
}
export function setTried(design: Design, key: string, tried: Tried): Design {
  const all = { ...design.tried };
  if (Object.keys(tried).length) all[key] = tried; else delete all[key];
  const next = { ...design, tried: all };
  if (!Object.keys(all).length) delete (next as Partial<Design>).tried;
  return next;
}
