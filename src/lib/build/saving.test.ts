import Module from "manifold-3d";
import { describe, expect, it } from "vitest";
import { benchPresets } from "../bench/presets";
import { decodeShare, encodeShare } from "../share";
import { changeUnit, cleanDesign, fromFile, removePart, toFile } from "./clean";
import { newPart, newStep } from "./doc";
import { resolveDesign, HOME } from "./resolve";
import { buildDesign, meshOf, trackShapes } from "./shape";
import { STARTERS, starter } from "./starters";
import { makeStl, printPose } from "./stl";
import { BUILD_KEY, change, clearMix, leaveMix, listDesigns, loadDesign, MAX_DESIGNS, peekMix, redo, saveDesign, startHistory, undo } from "./store";
import { AXES, type Design } from "./types";

const shelf = (limit = Infinity) => {
  const held = new Map<string, string>();
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    removeItem: (key: string) => void held.delete(key),
    setItem: (key: string, value: string) => {
      if (value.length > limit) throw new DOMException("full", "QuotaExceededError");
      held.set(key, value);
    },
  };
};
const make = (id: (typeof STARTERS)[number] = "bottle"): Design => {
  const design = starter(id, (key) => key);
  design.mixes = [{ id: "m1", name: "Glue", use: "fluid", experiment: benchPresets[5].experiment, custom: [] }];
  return design;
};
const sizes = (design: Design) => resolveDesign(design).parts.map((part) => part.steps.map((step) => ({ ...step.v })));

describe("keeping designs", () => {
  it("comes back the same from a file, a link and the device", () => {
    for (const id of STARTERS) {
      const design = make(id);
      expect(fromFile(toFile(design))).toEqual(design);
      const link = decodeShare(encodeShare({ v: 1, kind: "build", design }));
      expect(link?.payload).toEqual({ v: 1, kind: "build", design });
      const store = shelf();
      expect(saveDesign(store, design, 5)).toBe("saved");
      expect(loadDesign(store, design.id)).toEqual(design);
    }
  });
  it.each<[string, string]>([["nothing", ""], ["not JSON", "{oops"], ["another app's file", "{\"kind\":\"x\"}"], ["a list", "[]"], ["no parts", JSON.stringify({ kind: "element-lab-build", design: { v: 1, parts: [1, 2] } })], ["a newer version", JSON.stringify({ kind: "element-lab-build", design: { v: 9, parts: [] } })]])("refuses %s", (_, content) => {
    expect(fromFile(content)).toBeNull();
  });
  it("cleans a hostile file", () => {
    const design = make();
    const raw = JSON.parse(JSON.stringify(design));
    raw.names.push({ name: "constructor()", value: "1" }, { name: "ok", value: 7 });
    raw.parts[0].name = "<img>\u202Eevil".padEnd(500, "x");
    raw.parts[1].seat = { on: "missing" };
    raw.parts[0].steps.push({ id: "z", kind: "__proto__" }, { id: "q", kind: "hole", sizes: { across: { a: 1 } } });
    raw.joins.push({ a: "missing", b: raw.parts[0].id });
    raw.tests.pressure.bar = "NaN";
    raw.mixes[0].experiment.parts.push({ id: "nope", pct: 1e9 });
    const clean = cleanDesign(raw)!;
    expect(clean.names.map((item) => item.name)).toEqual(["inside", "wall", "ok"]);
    expect(clean.parts[0].name.length).toBe(60);
    expect(clean.parts[0].name).not.toContain("\u202E");
    expect(clean.parts[1].seat).toBeNull();
    expect(clean.parts[0].steps.map((step) => step.kind)).toEqual(["tube", "hole"]);
    expect(clean.joins).toHaveLength(1);
    expect(clean.tests.pressure.bar).toBe(5);
    expect(clean.mixes[0].experiment.parts.every((part) => part.pct <= 100 && part.id !== "nope")).toBe(true);
    expect(cleanDesign(clean)).toEqual(clean);
  });
  it("keeps fifty, says when full, and survives broken storage", () => {
    const store = shelf();
    for (let i = 0; i < MAX_DESIGNS; i += 1) expect(saveDesign(store, make(), i)).toBe("saved");
    const extra = make();
    expect(saveDesign(store, extra, 99)).toBe("limit");
    expect(listDesigns(store)).toHaveLength(MAX_DESIGNS);
    expect(saveDesign(shelf(100), extra, 1)).toBe("full");
    const broken = shelf();
    broken.held.set(BUILD_KEY, "{oops");
    expect(listDesigns(broken)).toEqual([]);
    expect(saveDesign(broken, extra, 1)).toBe("saved");
  });
  it("hands a Bench mix over once", () => {
    const store = shelf();
    expect(leaveMix(store, make().mixes[0])).toBe(true);
    expect(peekMix(store)?.name).toBe("Glue");
    clearMix(store);
    expect(peekMix(store)).toBeNull();
  });
  it("undoes and redoes, joining quick typing into one step", () => {
    const [a, b, c, d] = [make(), make(), make(), make()];
    let h = startHistory(a);
    h = change(h, b, "size", 1000);
    h = change(h, c, "size", 1500);
    h = change(h, d, "other", 1600);
    expect(undo(h).now).toBe(c);
    expect(undo(undo(h)).now).toBe(a);
    expect(redo(undo(h)).now).toBe(d);
  });
});

describe("millimetres and inches", () => {
  it("changes no real size, and keeps sums that still work", () => {
    const design = make();
    design.names.push({ name: "gap", value: "wall + 1" });
    design.parts[0].at = ["gap", "0", "5"];
    design.parts[0].turn = ["0", "45", "0"];
    const inches = changeUnit(design, "in");
    const [before, after] = [sizes(design), sizes(inches)];
    before.forEach((steps, i) => steps.forEach((step, j) => Object.entries(step).forEach(([key, value]) => expect(after[i][j][key]).toBeCloseTo(value, 3))));
    expect(inches.parts[0].steps[0].sizes.outside).toBe("inside + 2*wall");
    // Round 10 (B10-10): "wall + 1" used to become the plain number 0.11811. It stays a sum now, with its 1 mm converted, and gives the same 3 mm.
    expect(inches.names[2].value).toBe("wall + 0.03937");
    expect(Number(inches.names[1].value) + 0.03937).toBeCloseTo(3 / 25.4, 4);
    expect(inches.parts[0].turn[1]).toBe("45");
    const back = sizes(changeUnit(inches, "mm"));
    before.forEach((steps, i) => steps.forEach((step, j) => Object.entries(step).forEach(([key, value]) => expect(back[i][j][key]).toBeCloseTo(value, 3))));
  });
});

describe("removing and printing", () => {
  it("lets go of everything that pointed at a removed part", () => {
    const design = make();
    const left = removePart(design, design.parts[0].id);
    expect(left.parts[0].seat).toBeNull();
    expect(left.joins).toEqual([]);
  });
  it("writes an STL with the right volume, standing on the bed", async () => {
    const m = await Module();
    m.setup();
    const free = trackShapes(m);
    const design = make("bracket");
    design.parts.push(newPart("b", newStep("bar", "mm", { length: "30", width: "10", height: "5" })));
    const built = buildDesign(m, resolveDesign(design));
    for (const up of AXES) {
      const { shape } = built.get(design.parts[1].id)!;
      const view = new DataView(makeStl([{ mesh: meshOf(shape), pose: printPose(up) }], true));
      let volume = 0;
      let low = Infinity;
      let high = -Infinity;
      for (let i = 0; i < view.getUint32(80, true); i += 1) {
        const n = Array.from({ length: 9 }, (_, j) => view.getFloat32(84 + i * 50 + 12 + j * 4, true));
        volume += (n[0] * (n[4] * n[8] - n[5] * n[7]) - n[1] * (n[3] * n[8] - n[5] * n[6]) + n[2] * (n[3] * n[7] - n[4] * n[6])) / 6;
        for (const z of [n[2], n[5], n[8]]) [low, high] = [Math.min(low, z), Math.max(high, z)];
      }
      expect(volume).toBeCloseTo(1500, 1);
      expect(low).toBeCloseTo(0, 5);
      expect(high).toBeCloseTo({ x: 30, y: 10, z: 5 }[up], 4);
    }
    const bracket = makeStl([{ mesh: meshOf(built.get(design.parts[0].id)!.shape), pose: HOME }]);
    expect(bracket.byteLength).toBeGreaterThan(1000);
    free();
  });
});
