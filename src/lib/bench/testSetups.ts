import {
  DEFAULT_DISSOLVE,
  DEFAULT_DROP,
  DEFAULT_HEAT,
  DEFAULT_STICK,
  DEFAULT_STRETCH,
  DISSOLVE_LIQUID_LABEL_KEYS,
  DROP_FLOOR_LABEL_KEYS,
  STICK_SURFACE_LABEL_KEYS,
  type DissolveSetup,
  type DropSetup,
  type HeatSetup,
  type StickSetup,
  type StretchSetup,
} from "./materialTests";
import { DEFAULT_SHOT, type ShotSetup } from "./shootTest";

export const TEST_SETUPS_STORAGE = "elementlab.bench.testSetups";

export interface TestSetups {
  shoot: ShotSetup;
  stretch: StretchSetup;
  heat: HeatSetup;
  dissolve: DissolveSetup;
  stick: StickSetup;
  drop: DropSetup;
}

export interface Limit {
  min: number;
  max: number;
  step: number;
}

type NumberKeys<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];

/** Ranges for the test controls. Saved values are clamped to the same ranges. */
export const TEST_LIMITS: { [Id in keyof TestSetups]: Record<NumberKeys<TestSetups[Id]>, Limit> } = {
  shoot: {
    nozzleMm: { min: 0.05, max: 10, step: 0.05 },
    speedMs: { min: 0.5, max: 200, step: 0.5 },
    distanceM: { min: 0.5, max: 100, step: 0.5 },
    nozzleLengthMm: { min: 0.5, max: 100, step: 0.5 },
    cartridgeMl: { min: 1, max: 1000, step: 1 },
  },
  stretch: {
    diameterMm: { min: 0.05, max: 20, step: 0.05 },
    lengthMm: { min: 10, max: 1000, step: 1 },
    pullMmPerMin: { min: 1, max: 10000, step: 1 },
  },
  heat: {
    maxTempC: { min: 25, max: 1000, step: 1 },
    minutes: { min: 1, max: 120, step: 1 },
  },
  dissolve: {
    tempC: { min: 0, max: 100, step: 1 },
    thicknessMm: { min: 0.01, max: 50, step: 0.01 },
  },
  stick: {
    areaCm2: { min: 0.1, max: 100, step: 0.1 },
    pressMinutes: { min: 0, max: 1440, step: 1 },
  },
  drop: {
    heightM: { min: 0.1, max: 100, step: 0.1 },
    diameterMm: { min: 1, max: 200, step: 1 },
  },
};

const DEFAULTS: TestSetups = {
  shoot: DEFAULT_SHOT,
  stretch: DEFAULT_STRETCH,
  heat: DEFAULT_HEAT,
  dissolve: DEFAULT_DISSOLVE,
  stick: DEFAULT_STICK,
  drop: DEFAULT_DROP,
};

const CHOICES: Record<string, readonly string[]> = {
  atmosphere: ["air", "nitrogen"],
  liquid: Object.keys(DISSOLVE_LIQUID_LABEL_KEYS),
  surface: Object.keys(STICK_SURFACE_LABEL_KEYS),
  floor: Object.keys(DROP_FLOOR_LABEL_KEYS),
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseSetup<Id extends keyof TestSetups>(id: Id, raw: unknown): TestSetups[Id] {
  const defaults = DEFAULTS[id];
  if (!isRecord(raw)) return { ...defaults };
  const limits = TEST_LIMITS[id] as Record<string, Limit>;
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => {
    const value = raw[key];
    if (typeof fallback === "number") {
      if (typeof value !== "number" || !Number.isFinite(value)) return [key, fallback];
      const { min, max } = limits[key];
      return [key, Math.max(min, Math.min(max, value))];
    }
    if (typeof fallback === "boolean") return [key, typeof value === "boolean" ? value : fallback];
    return [key, typeof value === "string" && CHOICES[key].includes(value) ? value : fallback];
  })) as unknown as TestSetups[Id];
}

export function parseTestSetups(raw: string | null): TestSetups {
  let stored: unknown = null;
  try {
    stored = raw ? JSON.parse(raw) : null;
  } catch {
    stored = null;
  }
  const source = isRecord(stored) ? stored : {};
  return {
    shoot: parseSetup("shoot", source.shoot),
    stretch: parseSetup("stretch", source.stretch),
    heat: parseSetup("heat", source.heat),
    dissolve: parseSetup("dissolve", source.dissolve),
    stick: parseSetup("stick", source.stick),
    drop: parseSetup("drop", source.drop),
  };
}

function readAll(): TestSetups {
  try {
    return parseTestSetups(window.localStorage.getItem(TEST_SETUPS_STORAGE));
  } catch {
    return parseTestSetups(null);
  }
}

export function loadTestSetup<Id extends keyof TestSetups>(id: Id): TestSetups[Id] {
  return readAll()[id];
}

export function saveTestSetup<Id extends keyof TestSetups>(id: Id, setup: TestSetups[Id]): void {
  try {
    window.localStorage.setItem(TEST_SETUPS_STORAGE, JSON.stringify({ ...readAll(), [id]: setup }));
  } catch {
    // The test still works with the values on screen when storage is unavailable.
  }
}
