import Module from "manifold-3d";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { changeUnit } from "./clean";
import { newDesign, newPart, newStep } from "./doc";
import { keepLastGood, type Shapes } from "./engine";
import { suggestFixes } from "./fix";
import { MAX_SHAPES, resolveDesign, withFaults } from "./resolve";
import { buildDesign, meshOf, weldParts, type Kernel } from "./shape";
import { starter } from "./starters";
import { clearMix, deviceShelf, leaveMix, listDesigns, saveDesign } from "./store";
import { runTest } from "./tests";
import { TEST_IDS, type Design, type Msg, type Part } from "./types";

let kernel: Kernel;
beforeAll(async () => {
  const m = await Module();
  m.setup();
  kernel = m;
});

const bar = (name: string, x = 0): Part => ({ ...newPart(name, newStep("bar", "mm", { length: "100", width: "10", height: "10" })), at: [String(x), "0", "0"] });
const design = (...parts: Part[]): Design => ({ ...newDesign("t"), parts });
const copyOf = (part: Part, x: string) => ({ ...newStep("part", "mm", {}, { part: part.id }), at: [x, "0", "0"] as [string, string, string] });
const faultsOf = (of: Design): Record<string, Msg> => Object.assign({}, ...[...buildDesign(kernel, resolveDesign(of)).values()].map((part) => part.errors));

describe("a cut the shape builder could not make", () => {
  const missed = () => {
    const made = design(bar("A"), bar("B", 200));
    made.parts[0].steps.push({ ...newStep("hole", "mm", { across: "5", depth: "30" }), at: ["80", "0", "5"] });
    return made;
  };
  it("stops every test that uses the part from passing", () => {
    const made = missed();
    made.tests.load.kg = 0.1;
    const faults = faultsOf(made);
    expect(faults[made.parts[0].steps[1].id].key).toBe("build.fault.missed");
    const flagged = withFaults(resolveDesign(made), faults);
    for (const id of ["load", "make", "fit"] as const) {
      const report = runTest(made, id, [], flagged);
      expect(report.verdict, id).not.toBe("pass");
      expect(suggestFixes(made, id, report), id).toEqual([]);
    }
    const bottle = starter("bottle", (key) => key);
    bottle.tests.pressure.bar = 0.1;
    expect(runTest(bottle, "pressure").verdict).toBe("pass");
    const cut = bottle.parts[0].steps[0].id;
    for (const id of TEST_IDS.filter((item) => item !== "load")) expect(runTest(bottle, id, [], withFaults(resolveDesign(bottle), { [cut]: faults[made.parts[0].steps[1].id] })).verdict, id).not.toBe("pass");
  });
  it("also marks the parts made from that part", () => {
    const made = missed();
    const other = newPart("C", copyOf(made.parts[0], "0"));
    made.parts.push(other);
    const flagged = withFaults(resolveDesign(made), faultsOf(made));
    expect(flagged.byId.get(other.id)!.errors[other.steps[0].id].key).toBe("build.fault.partBroken");
    expect(flagged.byId.get(made.parts[1].id)!.errors).toEqual({});
    made.parts[0].steps[0].sizes.length = "";
    expect(resolveDesign(made).byId.get(other.id)!.errors[other.steps[0].id].key).toBe("build.fault.partBroken");
  });
  it("keeps the shape in view but offers no weight and no download", () => {
    const made = missed();
    const built = buildDesign(kernel, resolveDesign(made));
    const now: Shapes = { design: made, contacts: null, ms: 0, parts: made.parts.map(({ id }) => ({ id, key: id, mesh: meshOf(built.get(id)!.shape), volume: 1, errors: built.get(id)!.errors })) };
    const [a, b] = keepLastGood(null, now).parts;
    expect([a.volume, b.volume]).toEqual([undefined, 1]);
    expect(a.mesh.triangles.length).toBeGreaterThan(0);
  });
});

describe("downloading the whole design", () => {
  const joined = (x: number) => {
    const made = design(bar("A"), bar("B", x), bar("C", 500));
    made.joins = [{ id: "j", a: made.parts[0].id, b: made.parts[1].id, kind: "one-piece", glue: "epoxy" }];
    return made;
  };
  it("makes one solid of parts joined as one piece, and leaves the others apart", () => {
    const made = joined(60);
    const solids = weldParts(kernel, resolveDesign(made), made.joins);
    expect(solids.map((solid) => [Math.round(solid.volume()), solid.decompose().length])).toEqual([[16000, 1], [10000, 1]]);
    // Without the join each keeps its own walls.
    expect(weldParts(kernel, resolveDesign(made), []).map((solid) => Math.round(solid.volume()))).toEqual([10000, 10000, 10000]);
    made.parts[1].hidden = true;
    expect(weldParts(kernel, resolveDesign(made), made.joins).length).toBe(2);
  });
  it("says so when one piece is really two", () => {
    const made = joined(200);
    const [a, b] = made.parts.map((part) => part.id);
    const fit = (overlap: number, gap: number | null) => runTest(made, "fit", [{ a, b, overlap, gap }]);
    expect(fit(0, 100).headline.key).toBe("build.fit.notOne");
    expect(fit(0, null).verdict).toBe("fail");
    expect(fit(0, 0).verdict).toBe("pass");
    expect(fit(4000, 0).verdict).toBe("pass");
  });
});

describe("designs made to be too much", () => {
  it("stops copies of copies before they swamp the app", () => {
    const parts = [bar("0")];
    for (let i = 1; i < 30; i += 1) {
      const part = newPart(String(i), copyOf(parts[i - 1], "0"));
      part.steps.push(copyOf(parts[i - 1], String(i)));
      parts.push(part);
    }
    const start = performance.now();
    const resolved = resolveDesign(design(...parts));
    expect(performance.now() - start).toBeLessThan(500);
    const first = resolved.parts.findIndex((part) => Object.keys(part.errors).length);
    expect(2 ** (first - 1)).toBeLessThanOrEqual(MAX_SHAPES);
    expect(2 ** first).toBeGreaterThan(MAX_SHAPES);
    expect(Object.values(resolved.parts[first].errors)[0].key).toBe("build.fault.tooMany");
    expect(resolved.parts.slice(first).every((part) => Object.keys(part.errors).length)).toBe(true);
  });
});

describe("changing the unit", () => {
  it("keeps sizes that use names of names tied to them", () => {
    const made = design(bar("A"));
    // Listed out of order on purpose: each uses one that comes later.
    made.names = [{ name: "offset", value: "total - 10" }, { name: "total", value: "wall + 10" }, { name: "twice", value: "wall * 2" }, { name: "wall", value: "10" }];
    made.parts[0].steps[0].sizes = { length: "offset * 10", width: "twice", height: "wall" };
    const inches = changeUnit(made, "in");
    expect(resolveDesign(inches).parts[0].steps[0].v.length).toBeCloseTo(100, 1);
    expect(inches.parts[0].steps[0].sizes).toEqual({ length: "offset * 10", width: "twice", height: "wall" });
    expect(inches.names.find((item) => item.name === "twice")!.value).toBe("wall * 2");
    for (const [name, mm] of [["wall", 10], ["total", 20], ["offset", 10], ["twice", 20]] as const) expect(resolveDesign(inches).names.get(name)!.value! * 25.4, name).toBeCloseTo(mm, 2);
    const loop = { ...made, names: [{ name: "a", value: "b" }, { name: "b", value: "a" }] };
    expect(changeUnit(loop, "in").names).toEqual(loop.names);
  });
});

describe("a browser that refuses storage", () => {
  it("is told apart from a full one, and never crashes the page", () => {
    vi.stubGlobal("window", { get localStorage() { throw new DOMException("no", "SecurityError"); } });
    try {
      expect(() => clearMix(deviceShelf())).not.toThrow();
      expect(listDesigns(deviceShelf())).toEqual([]);
      expect(saveDesign(deviceShelf(), design(bar("A")), 1)).toBe("blocked");
      expect(leaveMix(deviceShelf(), {} as never)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
