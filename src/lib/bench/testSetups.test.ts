import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DISSOLVE, DEFAULT_DROP, DEFAULT_HEAT, DEFAULT_STICK, DEFAULT_STRETCH } from "./materialTests";
import { DEFAULT_SHOT } from "./shootTest";
import { loadTestSetup, parseTestSetups, saveTestSetup, TEST_LIMITS, TEST_SETUPS_STORAGE } from "./testSetups";

const DEFAULTS = {
  shoot: DEFAULT_SHOT,
  stretch: DEFAULT_STRETCH,
  heat: DEFAULT_HEAT,
  dissolve: DEFAULT_DISSOLVE,
  stick: DEFAULT_STICK,
  drop: DEFAULT_DROP,
};

function stubStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    },
  });
  return store;
}

afterEach(() => vi.unstubAllGlobals());

describe("saved Bench test settings", () => {
  it("falls back to the defaults for missing or unreadable data", () => {
    for (const raw of [null, "", "{", "[]", "7", '{"shoot":null,"heat":"hot"}']) {
      expect(parseTestSetups(raw), String(raw)).toEqual(DEFAULTS);
    }
  });

  it("clamps numbers to the control range and keeps the other fields", () => {
    const parsed = parseTestSetups(JSON.stringify({ shoot: { nozzleMm: 999, speedMs: 40, distanceM: "far" } }));
    expect(parsed.shoot).toEqual({ ...DEFAULT_SHOT, nozzleMm: TEST_LIMITS.shoot.nozzleMm.max, speedMs: 40 });
  });

  it("rejects unknown choices", () => {
    const parsed = parseTestSetups(JSON.stringify({
      stick: { surface: "lava", areaCm2: 5 },
      dissolve: { liquid: "acidic", stirred: "yes" },
      heat: { atmosphere: "nitrogen" },
      drop: { floor: "toString" },
    }));
    expect(parsed.stick).toEqual({ ...DEFAULT_STICK, areaCm2: 5 });
    expect(parsed.dissolve).toEqual({ ...DEFAULT_DISSOLVE, liquid: "acidic" });
    expect(parsed.heat.atmosphere).toBe("nitrogen");
    expect(parsed.drop).toEqual(DEFAULT_DROP);
  });

  it("keeps every default inside its control range", () => {
    expect(parseTestSetups(JSON.stringify(DEFAULTS))).toEqual(DEFAULTS);
  });

  it("round-trips one test without disturbing the others", () => {
    stubStorage();
    saveTestSetup("shoot", { ...DEFAULT_SHOT, nozzleMm: 2 });
    saveTestSetup("drop", { ...DEFAULT_DROP, heightM: 3 });
    expect(loadTestSetup("shoot").nozzleMm).toBe(2);
    expect(loadTestSetup("drop").heightM).toBe(3);
    expect(loadTestSetup("stretch")).toEqual(DEFAULT_STRETCH);
  });

  it("still works when storage is unavailable", () => {
    vi.stubGlobal("window", {
      get localStorage() { throw new Error("blocked"); },
    });
    expect(() => saveTestSetup("shoot", DEFAULT_SHOT)).not.toThrow();
    expect(loadTestSetup("shoot")).toEqual(DEFAULT_SHOT);
  });

  it("uses a stable storage key", () => {
    const store = stubStorage();
    saveTestSetup("heat", DEFAULT_HEAT);
    expect(TEST_SETUPS_STORAGE).toBe("elementlab.bench.testSetups");
    expect(store.has(TEST_SETUPS_STORAGE)).toBe(true);
  });
});
