import { HOSE, BEARING_IDS, BELT, CHAIN, GRIP, HITS, ROPE, STOCK } from "./stock";
import type { Flow, Link, LinkKind, Machine, Source, SourcePoint, Specs, Work } from "./types";
import { cleanMix } from "../build/clean";

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const MAX_LINKS = 16;

export const SPECS: Specs = {
  gears: { z1: 15, z2: 45, module: 1, width: 8, of: "pom" },
  worm: { starts: 1, z2: 30, module: 1, dia: 14, width: 10, of: "brass", oiled: true },
  belt: { z1: 20, z2: 40, type: "gt2", width: 6, centre: 80 },
  chain: { z1: 13, z2: 39, type: "c06b", centre: 250 },
  shaft: { dia: 8, bore: 0, long: 60, out: 0, of: "steel", bearing: "608" },
  limiter: { slips: 1 },
  rack: { z1: 16, module: 1, width: 8, of: "pom" },
  screw: { dia: 8, lead: 8, balls: false, long: 200, of: "stainless", nut: "brass", oiled: true },
  drum: { dia: 30, rope: 2, line: "steel" },
  wheel: { dia: 100, kg: 5, grip: "good" },
  crank: { arm: 15, rod: 60, wide: 5, tall: 10, of: "aluminium" },
  arm: { long: 100, wide: 5, tall: 15, of: "aluminium" },
  lever: { near: 100, far: 25, wide: 6, tall: 20, of: "steel" },
  tackle: { lines: 2, balls: false, rope: 4, line: "polyester" },
};
export const SOURCE: Source = {
  kind: "sheet", motor: null, stall: 0.4, free: 300, hold: 0.12, handle: 120, hand: 40, turns: 60, push: 80, speed: 0.2, travel: 60, rate: 2, from: 30, to: 10, bore: 25, bar: 6, flow: 50, kg: 5,
};
export const WORK: Work = { kind: "turn", torque: 0.3, rpm: 60, force: 50, kg: 5, speed: 0.05, travel: 100, hits: "smooth", minutes: 10, hours: 200 };
export const FLOW: Flow = {
  source: "tank", fluid: "plain:water", mix: null, liquid: 500, gas: 500, bar: 3, steady: false, inner: 80, wall: 1.5, of: "aluminium", most: 4, lpm: 5, bore: 20, push: 60, stroke: 60, height: 2,
  hole: 6, long: 500, bends: 2, hoseWall: 1.5, hose: "pvc", valve: 4, end: "nozzle", nozzle: 2, straight: 4, ram: 25, load: 100, way: 100, reach: 0, seconds: 0,
};

type Limits<T> = { [K in keyof T as T[K] extends number ? K : never]: [number, number] };
type Choices<T> = { [K in keyof T as T[K] extends string ? K : never]: readonly string[] };
const stock = Object.keys(STOCK);
export const SPEC_LIMITS: { [K in LinkKind]: Limits<Specs[K]> } = {
  gears: { z1: [6, 400], z2: [6, 400], module: [0.2, 20], width: [0.5, 300] },
  worm: { starts: [1, 6], z2: [10, 200], module: [0.2, 10], dia: [3, 200], width: [1, 200] },
  belt: { z1: [8, 200], z2: [8, 400], width: [2, 150], centre: [5, 5000] },
  chain: { z1: [7, 120], z2: [7, 200], centre: [10, 10000] },
  shaft: { dia: [0.5, 200], bore: [0, 190], long: [1, 5000], out: [0, 2000] },
  limiter: { slips: [0.0001, 100000] },
  rack: { z1: [6, 200], module: [0.2, 20], width: [0.5, 300] },
  screw: { dia: [2, 120], lead: [0.2, 100], long: [5, 6000] },
  drum: { dia: [2, 3000], rope: [0.1, 60] },
  wheel: { dia: [4, 4000], kg: [0.001, 50000] },
  crank: { arm: [0.5, 1000], rod: [1, 5000], wide: [0.5, 300], tall: [0.5, 300] },
  arm: { long: [1, 10000], wide: [0.5, 500], tall: [0.5, 1000] },
  lever: { near: [1, 10000], far: [1, 10000], wide: [0.5, 500], tall: [0.5, 1000] },
  tackle: { lines: [1, 12], rope: [0.1, 60] },
};
export const SPEC_CHOICES: { [K in LinkKind]: Choices<Specs[K]> } = {
  gears: { of: stock }, worm: { of: ["pom", "nylon", "brass", "steel", "nylonPrint", "petg", "pla"] }, belt: { type: Object.keys(BELT) }, chain: { type: Object.keys(CHAIN) }, shaft: { of: stock, bearing: BEARING_IDS }, limiter: {},
  rack: { of: stock }, screw: { of: ["steel", "stainless"], nut: ["brass", "pom"] }, drum: { line: Object.keys(ROPE) }, wheel: { grip: Object.keys(GRIP) }, crank: { of: stock }, arm: { of: stock }, lever: { of: stock }, tackle: { line: Object.keys(ROPE) },
};
export const LINK_KINDS = Object.keys(SPECS) as LinkKind[];
export const SOURCE_KINDS: Source["kind"][] = ["motor", "sheet", "crank", "push", "spring", "cylinder", "weight"];
export const SOURCE_LIMITS: Limits<Omit<Source, "motor">> = {
  stall: [0.00001, 100000], free: [0.1, 200000], hold: [0, 100000], handle: [5, 1000], hand: [1, 500], turns: [5, 200], push: [0.01, 1e6], speed: [0.0001, 20], travel: [0.1, 20000],
  rate: [0.001, 10000], from: [0, 2000], to: [0, 2000], bore: [2, 500], bar: [0.05, 700], flow: [0.01, 5000], kg: [0.001, 100000],
};
export const WORK_LIMITS: Limits<Work> = { torque: [0, 1e6], rpm: [0.001, 200000], force: [0, 1e7], kg: [0, 1e6], speed: [0.00001, 100], travel: [0.01, 100000], minutes: [0.01, 600], hours: [0.01, 200000] };
export const FLOW_LIMITS: Limits<Omit<Flow, "mix">> = {
  liquid: [0.1, 1e6], gas: [0.1, 1e6], bar: [0.01, 300], inner: [2, 2000], wall: [0.2, 100], most: [0.01, 700], lpm: [0.001, 5000], bore: [1, 500], push: [0.1, 1e5], stroke: [1, 2000], height: [0.01, 200],
  hole: [0.2, 200], long: [1, 100000], bends: [0, 50], hoseWall: [0.1, 30], valve: [0, 200], nozzle: [0.05, 100], straight: [0.1, 200], ram: [2, 500], load: [0, 1e6], way: [1, 5000], reach: [0, 100], seconds: [0, 86400],
};
const CHOICES = {
  source: { kind: SOURCE_KINDS }, work: { kind: ["turn", "push", "lift"], hits: Object.keys(HITS) },
  flow: { source: ["tank", "pump", "syringe", "height"], of: stock, hose: Object.keys(HOSE), end: ["nozzle", "cylinder", "open"], fluid: ["plain:water", "plain:alcohol", "plain:oil", "plain:glycerine", "mix"] },
};
const WHOLE = new Set(["z1", "z2", "starts", "lines", "bends"]);

function clean<T extends object>(raw: unknown, base: T, limits: object, choices: object): T {
  const from = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...base } as Record<string, unknown>;
  for (const key of Object.keys(base)) {
    const value = from[key];
    const range = (limits as Record<string, [number, number]>)[key];
    const allowed = (choices as Record<string, readonly string[]>)[key];
    if (range) { if (typeof value === "number" && Number.isFinite(value)) out[key] = Math.min(range[1], Math.max(range[0], WHOLE.has(key) ? Math.round(value) : value)); }
    else if (allowed) { if (allowed.includes(value as string)) out[key] = value; }
    else if (typeof out[key] === "boolean" && typeof value === "boolean") out[key] = value;
  }
  return out as T;
}
const goodId = (id: unknown) => (typeof id === "string" && /^[\w-]{1,40}$/.test(id) ? id : newId());
function cleanMotor(raw: unknown): Source["motor"] {
  const from = raw as { name?: unknown; curve?: unknown } | null;
  if (!from || !Array.isArray(from.curve)) return null;
  const good = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0 && x < 1e7;
  const curve = from.curve.slice(0, 80).filter((point): point is SourcePoint => Array.isArray(point) && good(point[0]) && good(point[1]) && (point[2] === null || good(point[2])))
    .map(([a, b, c]): SourcePoint => [a, b, c]).sort((a, b) => a[0] - b[0]);
  return curve.length > 1 ? { name: String(from.name ?? "").slice(0, 80), curve } : null;
}
export function newLink(kind: LinkKind): Link { return { id: newId(), kind, ...SPECS[kind] } as Link; }
function cleanLink(raw: unknown): Link | null {
  const kind = (raw as { kind?: unknown } | null)?.kind as LinkKind;
  if (!LINK_KINDS.includes(kind)) return null;
  return { id: goodId((raw as { id?: unknown }).id), kind, ...clean(raw, SPECS[kind], SPEC_LIMITS[kind], SPEC_CHOICES[kind]) } as Link;
}
/** Anything from storage, a file or a link, made safe to use. Null when it is not a machine at all. */
export function cleanMachine(raw: unknown): Machine | null {
  if (!raw || typeof raw !== "object") return null;
  const from = raw as Record<string, unknown>;
  if (from.kind !== "moves" && from.kind !== "flows") return null;
  const seen = new Set<string>();
  const links = (Array.isArray(from.links) ? from.links.slice(0, MAX_LINKS) : []).map(cleanLink).filter((link): link is Link => link !== null).map((link) => { const id = seen.has(link.id) ? newId() : link.id; seen.add(id); return { ...link, id }; });
  const sent = (from.flow as { mix?: unknown } | undefined)?.mix;
  const mix = sent ? cleanMix(sent) : null;
  const flow = { ...clean(from.flow, FLOW, FLOW_LIMITS, CHOICES.flow), mix };
  if (flow.fluid === "mix" && !mix) flow.fluid = FLOW.fluid;
  return {
    id: goodId(from.id), name: String(from.name ?? "").slice(0, 80), kind: from.kind, links, flow,
    source: { ...clean(from.source, SOURCE, SOURCE_LIMITS, CHOICES.source), motor: cleanMotor((from.source as { motor?: unknown } | undefined)?.motor) },
    work: clean(from.work, WORK, WORK_LIMITS, CHOICES.work),
  };
}
export const emptyMachine = (name: string, kind: Machine["kind"]): Machine => ({ id: newId(), name, kind, source: { ...SOURCE }, links: [], work: { ...WORK }, flow: { ...FLOW } });
