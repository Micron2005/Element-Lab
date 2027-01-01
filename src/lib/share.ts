import { INGREDIENTS } from "./ingredients";
import { benchLibrary } from "./bench/library";
import { elementIngredients } from "./bench/elementIngredients";
import { DEFAULT_CONDITIONS, LAB_TIMES, labMinutes, MAX_CURE_MINUTES } from "./bench/conditions";
import { isBathCategory } from "./bench/bath";
import { parseStoredCustom } from "./bench/custom";
import { PROJECTILES } from "./nuclearFusion";
import type { Part as FormulaPart } from "./formula";
import { cleanDesign } from "./build/clean";
import type { Design } from "./build/types";
import { cleanCircuit } from "./circuit/clean";
import type { Circuit } from "./circuit/types";
import { cleanDesign as cleanMotion } from "./motion/doc";
import type { Design as Motion } from "./motion/types";
import { cleanMachine } from "./machine/doc";
import type { Machine } from "./machine/types";
import { cleanRobot } from "./robot/doc";
import type { Robot } from "./robot/types";
import { sanitizePackContents } from "./play/packs";
import type { QuestTemplate } from "./play/templates";
import type {
  BenchIngredient,
  Conditions,
  Experiment,
  Part as BenchPart,
} from "./bench/types";

export type BenchTestId =
  | "shoot"
  | "stretch"
  | "heat"
  | "dissolve"
  | "stick"
  | "drop";

export type SharePayload =
  | {
      v: 1;
      kind: "bench";
      experiment: Experiment;
      custom?: BenchIngredient[];
      testId?: BenchTestId;
    }
  | {
      v: 1;
      kind: "nucleus";
      z: number;
      n: number;
      fusion?: { projectileId: string; beamLabMeV: number };
    }
  /** `minutes` is how long the Lab leaves the strand. A link without it, as all older ones are, means the hour. */
  | { v: 1; kind: "formula"; parts: FormulaPart[]; minutes?: number }
  | { v: 1; kind: "build"; design: Design }
  | { v: 1; kind: "circuit"; circuit: Circuit }
  | { v: 1; kind: "motion"; motion: Motion }
  | { v: 1; kind: "machine"; machine: Machine }
  | { v: 1; kind: "robot"; robot: Robot }
  | { v: 1; kind: "pack"; pack: { title: string; author?: string; quests: QuestTemplate[] } };

const BENCH_TEST_IDS = new Set<BenchTestId>([
  "shoot",
  "stretch",
  "heat",
  "dissolve",
  "stick",
  "drop",
]);
const BUILTIN_FORMULA_IDS = new Set(INGREDIENTS.map((ingredient) => ingredient.id));
const PROJECTILE_IDS = new Set(PROJECTILES.map((projectile) => projectile.id));
const ATMOSPHERES = new Set(["air", "nitrogen", "vacuum"]);
const FORMING_METHODS = new Set([
  "beaker",
  "extrude-air",
  "extrude-bath",
  "cast-film",
  "heat-cure",
]);
export const MAX_ENCODED_LENGTH = 12_000;

export function isBenchTestId(value: unknown): value is BenchTestId {
  return typeof value === "string" && BENCH_TEST_IDS.has(value as BenchTestId);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function base64UrlEncode(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value: string): string | null {
  if (
    value.length > MAX_ENCODED_LENGTH ||
    !/^[A-Za-z0-9_-]*$/.test(value) ||
    value.length % 4 === 1
  ) {
    return null;
  }

  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function clampPercentage(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function sanitizeParts(
  raw: unknown,
  knownIds: Set<string>,
  dropped: Set<string>,
): BenchPart[] {
  if (!Array.isArray(raw)) return [];
  const parts: BenchPart[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string") continue;
    if (!knownIds.has(item.id)) {
      dropped.add(item.id);
      continue;
    }
    parts.push({ id: item.id, pct: clampPercentage(item.pct) });
  }
  return parts;
}

function numericCondition(
  conditions: Record<string, unknown>,
  key: keyof Pick<
    Conditions,
    "tempC" | "pressureKPa" | "humidityPct" | "mixRpm" | "mixMinutes" | "cureMinutes"
  >,
  min: number,
  max: number,
): number {
  const value = conditions[key];
  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
  ) {
    return value;
  }
  return DEFAULT_CONDITIONS[key];
}

function sanitizeConditions(raw: unknown, ingredients: Map<string, BenchIngredient>): Conditions {
  const conditions = isRecord(raw) ? raw : {};
  const rawBathId = conditions.bathId;
  const bath = typeof rawBathId === "string" ? ingredients.get(rawBathId) : undefined;
  // C10-2: the same rule as the page's bath list (salts, liquids, and acids or bases), so a run with a lye or an
  // acid bath keeps its bath when it is opened from a link, from storage or from a design file.
  const bathId = bath && isBathCategory(bath.category) ? bath.id : DEFAULT_CONDITIONS.bathId;

  return {
    tempC: numericCondition(conditions, "tempC", -20, 200),
    pressureKPa: numericCondition(conditions, "pressureKPa", 0.1, 300),
    atmosphere: ATMOSPHERES.has(String(conditions.atmosphere))
      ? (conditions.atmosphere as Conditions["atmosphere"])
      : DEFAULT_CONDITIONS.atmosphere,
    humidityPct: numericCondition(conditions, "humidityPct", 0, 100),
    mixRpm: numericCondition(conditions, "mixRpm", 0, 3000),
    mixMinutes: numericCondition(conditions, "mixMinutes", 0, 240),
    // Up to ten days (one day before): a link that asks for no more than a day opens as it always did.
    cureMinutes: numericCondition(conditions, "cureMinutes", 0, MAX_CURE_MINUTES),
    forming: FORMING_METHODS.has(String(conditions.forming))
      ? (conditions.forming as Conditions["forming"])
      : DEFAULT_CONDITIONS.forming,
    ...(bathId === undefined ? {} : { bathId }),
  };
}

/** Checks an experiment that came from outside, such as a design file. */
export function cleanExperiment(raw: unknown, custom: BenchIngredient[]): { experiment: Experiment; dropped: string[] } {
  const { payload, dropped } = sanitizeBench({ experiment: raw, custom });
  return { experiment: payload.kind === "bench" ? payload.experiment : { parts: [], conditions: DEFAULT_CONDITIONS }, dropped };
}

function sanitizeBench(raw: Record<string, unknown>): {
  payload: SharePayload;
  dropped: string[];
} {
  const custom = parseStoredCustom(raw.custom);
  const ingredients = new Map<string, BenchIngredient>(
    [...benchLibrary, ...elementIngredients, ...custom].map(
      (ingredient): [string, BenchIngredient] => [ingredient.id, ingredient],
    ),
  );
  const knownIds = new Set(ingredients.keys());
  const dropped = new Set<string>();
  const rawExperiment = isRecord(raw.experiment) ? raw.experiment : {};
  const experiment: Experiment = {
    parts: sanitizeParts(rawExperiment.parts, knownIds, dropped),
    conditions: sanitizeConditions(rawExperiment.conditions, ingredients),
  };
  const testId =
    isBenchTestId(raw.testId) ? raw.testId : undefined;

  return {
    payload: {
      v: 1,
      kind: "bench",
      experiment,
      ...(custom.length ? { custom } : {}),
      ...(testId ? { testId } : {}),
    },
    dropped: [...dropped],
  };
}

function sanitizeInteger(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function sanitizeNucleus(raw: Record<string, unknown>): {
  payload: SharePayload;
  dropped: string[];
} {
  const z = sanitizeInteger(raw.z, 1, 200, 1);
  const n = sanitizeInteger(raw.n, 0, 320, 0);
  const fusion = isRecord(raw.fusion) ? raw.fusion : undefined;
  const projectileId = fusion?.projectileId;
  const beamLabMeV = fusion?.beamLabMeV;
  const validFusion =
    typeof projectileId === "string" &&
    PROJECTILE_IDS.has(projectileId) &&
    typeof beamLabMeV === "number" &&
    Number.isFinite(beamLabMeV) &&
    beamLabMeV >= 0.001 &&
    beamLabMeV <= 2000;

  return {
    payload: {
      v: 1,
      kind: "nucleus",
      z,
      n,
      ...(validFusion ? { fusion: { projectileId, beamLabMeV } } : {}),
    },
    dropped: [],
  };
}

function sanitizeFormula(raw: Record<string, unknown>): {
  payload: SharePayload;
  dropped: string[];
} {
  const dropped = new Set<string>();
  const parts = sanitizeParts(raw.parts, BUILTIN_FORMULA_IDS, dropped);
  const minutes = labMinutes(raw.minutes);
  return {
    payload: { v: 1, kind: "formula", parts, ...(minutes === LAB_TIMES[0] ? {} : { minutes }) },
    dropped: [...dropped],
  };
}

export function encodeShare(payload: SharePayload): string {
  return base64UrlEncode(JSON.stringify(payload));
}

export function decodeShare(
  value: string,
): { payload: SharePayload; dropped: string[] } | null {
  const json = base64UrlDecode(value);
  if (json === null) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (!isRecord(parsed) || parsed.v !== 1) return null;
    if (parsed.kind === "bench") return sanitizeBench(parsed);
    if (parsed.kind === "nucleus") return sanitizeNucleus(parsed);
    if (parsed.kind === "formula") return sanitizeFormula(parsed);
    if (parsed.kind === "build") {
      const design = cleanDesign(parsed.design);
      return design ? { payload: { v: 1, kind: "build", design }, dropped: [] } : null;
    }
    if (parsed.kind === "circuit") {
      const circuit = cleanCircuit(parsed.circuit);
      return circuit ? { payload: { v: 1, kind: "circuit", circuit }, dropped: [] } : null;
    }
    if (parsed.kind === "motion") {
      const motion = cleanMotion(parsed.motion);
      return motion ? { payload: { v: 1, kind: "motion", motion }, dropped: [] } : null;
    }
    if (parsed.kind === "machine") {
      const machine = cleanMachine(parsed.machine);
      return machine ? { payload: { v: 1, kind: "machine", machine }, dropped: [] } : null;
    }
    if (parsed.kind === "robot") {
      const robot = cleanRobot(parsed.robot);
      return robot ? { payload: { v: 1, kind: "robot", robot }, dropped: [] } : null;
    }
    if (parsed.kind === "pack") {
      const sanitized = sanitizePackContents(parsed.pack);
      if (!sanitized) return null;
      return {
        payload: { v: 1, kind: "pack", pack: sanitized.pack },
        dropped: sanitized.dropped,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** Null when it is too much for a link: such a link would not open. */
export function shareUrl(origin: string, path: string, payload: SharePayload): string | null {
  const encoded = encodeShare(payload);
  return encoded.length > MAX_ENCODED_LENGTH ? null : `${origin}${path}#share=${encoded}`;
}

export function readShareHash(hash: string): string | null {
  const match = /^#share=(.*)$/.exec(hash);
  return match ? match[1] : null;
}

type CurrentShareBuilder = {
  pathname: string;
  build: () => SharePayload;
};

const currentShareBuilders: CurrentShareBuilder[] = [];

export function registerCurrentShareBuilder(pathname: string, build: () => SharePayload): () => void {
  const registration = { pathname, build };
  currentShareBuilders.push(registration);
  return () => {
    const index = currentShareBuilders.indexOf(registration);
    if (index >= 0) currentShareBuilders.splice(index, 1);
  };
}

export function buildCurrentShareUrl(
  origin: string,
  pathAndSearch: string,
  hash: string,
): string | null {
  const page = new URL(pathAndSearch, origin);
  const builder = [...currentShareBuilders].reverse().find(({ pathname }) => pathname === page.pathname);
  if (builder) {
    try {
      return shareUrl(origin, `${page.pathname}${page.search}`, builder.build());
    } catch {
      return null;
    }
  }
  const encoded = readShareHash(hash);
  const decoded = encoded ? decodeShare(encoded) : null;
  return decoded ? shareUrl(origin, `${page.pathname}${page.search}`, decoded.payload) : null;
}
