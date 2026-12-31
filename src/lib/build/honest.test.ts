import { describe, expect, it } from "vitest";
import { benchById } from "../bench/library";
import { benchPresets } from "../bench/presets";
import type { BenchIngredient } from "../bench/types";
import { changeUnit, cleanDesign } from "./clean";
import { newDesign, newPart, newStep } from "./doc";
import { addPart } from "./edits";
import { keepLastGood, type Shapes } from "./engine";
import { evaluate, readNumber } from "./expr";
import { suggestFixes } from "./fix";
import { flopsOver, testLoad } from "./load";
import { attackOn, HARMLESS } from "./materials";
import { fluidById, runMix, stockOf } from "./mixes";
import { endPull, jointPull, testPressure } from "./pressure";
import { resolveDesign } from "./resolve";
import { testSpray } from "./spray";
import { starter } from "./starters";
import { designIn, saveDesign } from "./store";
import { runTest } from "./tests";
import type { Design, Part, SavedMix, Step } from "./types";

/** Cases a second pair of eyes found, where the app once said "passes" or lost something. None may come back. */
const bottle = (change: (design: Design) => void = () => {}): Design => {
  const design = starter("bottle", (key) => key);
  change(design);
  return design;
};
const single = (part: Part, load: Partial<Design["tests"]["load"]> = {}): Design => {
  const design = { ...newDesign("t"), parts: [part] };
  Object.assign(design.tests.load, load);
  return design;
};
const pressure = (design: Design) => testPressure(design, resolveDesign(design));
const load = (design: Design) => testLoad(design, resolveDesign(design));
const hole = (x: number, y: number, across = 10): Step => ({ ...newStep("hole", "mm", { across: String(across), depth: "40" }), at: [String(x), String(y), "0"] });
const plate = (...holes: Step[]) => {
  const part = newPart("p", newStep("plate", "mm", { length: "200", width: "40", thick: "10" }), { material: "steel", making: "cut" });
  part.steps.push(...holes);
  return part;
};
const mix = (more: Partial<SavedMix>): SavedMix => ({ id: "m", name: "Mix", use: "fluid", custom: [], experiment: benchPresets[0].experiment, ...more });
const resin = (more: Partial<BenchIngredient>): BenchIngredient => ({
  id: "custom-r1", name: "Resin", category: "polymer", formula: "", tags: [], tack: 0, density: 1.1, costPerKg: 1, toxicity: 0, skin: 0, edible: false, water: "resists", biodegradable: false, notes: "n", bonding: "b",
  tensileMPa: 20, elongationPct: 3, viscosityPas: 0.5, ...more,
} as BenchIngredient);
const alone = { ...benchPresets[0].experiment, parts: [{ id: "custom-r1", pct: 100 }] };

describe("containers", () => {
  // Finite-element results for a tube with a flat floor: pull along the wall, on its inside face just above the floor.
  it.each([[15, 2.5, 5.5, 12.45], [15, 2.5, 10, 9.09], [15, 2, 5, 16.38], [15, 2.5, 3, 20.35], [15, 5, 6, 5.72], [15, 8, 10, 2.65], [40, 3, 8, 43.52], [10, 1, 2, 34.69]])("counts the bending where a wall meets a floor: %s, %s, %s", (inner, wall, floor, model) => {
    const found = jointPull(inner, wall, floor);
    expect(found / model).toBeGreaterThan(0.93);
    expect(found / model).toBeLessThan(1.35);
    expect(found).toBeGreaterThan(3 * endPull(inner, inner + wall));
  });
  it("fails a plug whose own wall is thin", () => {
    const strong = (wall: string) => pressure(bottle((design) => {
      design.names[1].value = "12";
      design.parts[0].steps[0].sizes.floor = "14";
      Object.assign(design.parts[1].steps[0].sizes, { thick: "14", tip: "2", straight: "14", wall });
      design.tests.pressure.bar = 2;
    }));
    expect(strong("8").findings.find((item) => item.id === "plug")!.level).toBe("ok");
    expect(strong("0.8")).toMatchObject({ verdict: "fail", worst: { id: "plug" } });
  });
  it("will not judge side holes that nearly touch", () => {
    const two = (z: string, along = "x") => pressure(bottle((design) => {
      design.parts[0].steps.push({ ...newStep("hole", "mm", { across: "4", depth: "60" }, { along: "x" }), at: ["0", "0", "40"] }, { ...newStep("hole", "mm", { across: "4", depth: "60" }, { along }), at: ["0", "0", z] });
    })).findings[0].id;
    expect(two("45")).toBe("closeHoles");
    expect(two("60")).not.toBe("closeHoles");
    expect(two("40", "y")).not.toBe("closeHoles");
  });
  it("still finds a fix for the starter bottle that passes", () => {
    const design = bottle();
    const fixes = suggestFixes(design, "pressure", pressure(design));
    expect(fixes[0].id).toBe("stronger");
    expect(pressure(fixes[0].design).verdict).toBe("pass");
  });
});

describe("liquids", () => {
  it("knows, or says it does not know, every ingredient on the Bench", () => {
    for (const item of Object.values(benchById)) {
      const { worst, unknown } = attackOn("petg", [{ id: item.id, pct: 100 }]);
      if (item.viscosityPas !== undefined && worst === "ok" && !unknown.length) expect(["water", "ethanol", "methanol"]).toContain(item.id);
      if (HARMLESS.has(item.id)) expect(["solvent", "acid-base", "salt"], item.id).not.toContain(item.id === "caco3" ? "" : item.category);
    }
    expect(attackOn("abs", [{ id: "custom-acetone", pct: 100 }]).unknown).toEqual(["custom-acetone"]);
    expect(attackOn("steel", [{ id: "oil", pct: 100 }])).toMatchObject({ worst: "ok", unknown: [] });
  });
  const mild = (material: string, fluid: string, staysOn = true) => bottle((design) => {
    design.tests.pressure.bar = 0.05;
    design.tests.pressure.staysOn = staysOn;
    design.tests.spray.fluid = fluid;
    for (const part of design.parts) part.material = material;
  });
  it("never passes a container when nobody knows what the liquid does to it", () => {
    for (const design of [mild("petg", "plain:oil"), mild("petg", "mix:gone"), mild("pla", "plain:water")]) {
      expect(pressure(design)).toMatchObject({ verdict: "unknown", blame: "limit", strong: true, headline: { key: "build.pressure.strongBut" } });
    }
    expect(pressure(mild("pla", "plain:water", false)).verdict).toBe("pass");
    expect(pressure(mild("petg", "plain:water")).verdict).toBe("pass");
    expect(testSpray(mild("petg", "plain:oil"), resolveDesign(mild("petg", "plain:oil"))).verdict).not.toBe("pass");
  });
  it("still offers a stronger wall, and says the liquid stays open", () => {
    const design = mild("pla", "plain:water");
    design.tests.pressure.bar = 2;
    const fix = suggestFixes(design, "pressure", pressure(design))[0];
    expect(fix.changes.at(-1)!.key).toBe("build.fix.liquidOpen");
    expect(pressure(fix.design).strong).toBe(true);
  });
  it("calls a dribble a miss", () => {
    const design = bottle((d) => { Object.assign(d.tests.spray, { mode: "now", fluid: "plain:glycerine" }); d.tests.pressure.bar = 0.01; });
    expect(runTest(design, "spray")).toMatchObject({ verdict: "fail", headline: { key: "build.spray.dribbles" } });
  });
});

describe("mixes", () => {
  it("treats a mix that stretches like rubber as rubber", () => {
    const latex = benchPresets.find((preset) => preset.id === "vulcanized-latex")!.experiment;
    const design = { ...newDesign("t"), mixes: [mix({ use: "material", experiment: latex })] };
    expect(stockOf(design, { material: "mix:m", making: "moulded" })?.family).toBe("rubbery");
    const container = bottle((d) => { d.mixes = design.mixes; d.tests.pressure.staysOn = false; for (const part of d.parts) Object.assign(part, { material: "mix:m", making: "moulded" }); });
    expect(pressure(container).headline.key).toBe("build.cannot.stretchy");
  });
  it("works nothing out from a mix that lost an ingredient", () => {
    const design = bottle((d) => { d.mixes = [mix({ experiment: { ...benchPresets[0].experiment, parts: [{ id: "water", pct: 50 }, { id: "custom-gone", pct: 50 }] } })]; d.tests.spray.fluid = "mix:m"; });
    expect(fluidById(design, "mix:m")!.blocked!.key).toBe("build.mix.incomplete");
    const once = cleanDesign(JSON.parse(JSON.stringify(design)))!;
    const twice = cleanDesign(JSON.parse(JSON.stringify(once)))!;
    expect(twice.mixes[0].dropped).toEqual(["custom-gone"]);
    expect(runTest(twice, "spray").headline.key).toBe("build.mix.incomplete");
    twice.mixes[0].use = "material";
    expect(stockOf(twice, { material: "mix:m", making: "moulded" })).toBeNull();
  });
  it("keeps two ingredients with the same id apart", () => {
    const [a, b] = [mix({ id: "a", experiment: alone, custom: [resin({ viscosityPas: 0.5 })] }), mix({ id: "b", experiment: alone, custom: [resin({ viscosityPas: 50 })] })];
    const design = { ...newDesign("t"), mixes: [a, b] };
    expect(fluidById(design, "mix:b")!.viscosityPas! / fluidById(design, "mix:a")!.viscosityPas!).toBeCloseTo(100, 6);
    runMix(a);
    expect(benchById["custom-r1"]).toBeUndefined();
  });
});

describe("loads", () => {
  it("adds up holes side by side, and refuses thin webs", () => {
    const used = (...holes: Step[]) => load(single(plate(...holes), { kg: 5 })).findings.find((item) => item.id === "hole")?.used;
    // One 6 mm hole leaves 34 of 40 mm; two leave 28.
    expect(used(hole(-60, 10, 6), hole(-60, -10, 6))! / used(hole(-60, 10, 6))!).toBeCloseTo(34 / 28, 6);
    expect(used(hole(-60, 0, 6), hole(40, 0, 6))! / used(hole(-60, 0, 6))!).toBeCloseTo(1, 6);
    expect(load(single(plate(hole(-60, 0), hole(-60, -12), hole(-60, 12)), { kg: 19 }))).toMatchObject({ verdict: "unknown", headline: { key: "build.load.closeHoles" } });
  });
  it("sees a tall thin bar flop over sideways", () => {
    const ruler = (more: Partial<Design["tests"]["load"]>) => load(single(newPart("b", newStep("bar", "mm", { length: "1000", width: "1", height: "100" }), { material: "steel", making: "cut" }), more));
    expect(ruler({ kg: 15 })).toMatchObject({ verdict: "fail", worst: { id: "sideways" } });
    expect(ruler({ kg: 0.1, held: "both" }).headline.key).toBe("build.load.fallsOver");
    // Timoshenko: 4.013 √(E·I·G·J) / L² for a load at mid height. On the top edge it is a little less.
    const E = 200_000;
    const beam = { length: 1000, width: 1, height: 100, round: false };
    const plain = (4.013 * E * Math.sqrt((100 / 12) * (100 / 3) * 0.38)) / 1e6;
    expect(1 / flopsOver(beam, E, "metal", "one", 1, 0) / plain).toBeGreaterThan(0.9);
    expect(1 / flopsOver(beam, E, "metal", "one", 1, 0) / plain).toBeLessThan(1);
    expect(flopsOver({ ...beam, width: 100 }, E, "metal", "one", 1, 0)).toBe(0);
  });
  it("does not say it only sags when it would also break", () => {
    const design = starter("bracket", (key) => key);
    design.tests.load.kg = 1000;
    expect(load(design).headline.key).toBe("build.load.fail.corner");
    design.tests.load.kg = 3;
    expect(load(design).headline.key).toBe("build.load.fail.droop");
  });
  it("gives a safe weight that really is safe, whatever limits it", () => {
    let tried = 0;
    for (const kind of ["bar", "bracket"] as const) for (const [material, making] of [["pla", "printed"], ["petg", "printed"], ["steel", "cut"], ["pine", "cut"]] as const) for (const where of ["tip", "spread"] as const) for (const size of ["80", "300", "1000"]) for (const thick of ["3", "10", "40"]) for (const kg of [0, 0.5, 5, 50]) {
      const step = kind === "bar" ? newStep("bar", "mm", { length: size, width: "20", height: thick }) : newStep("bracket", "mm", { arm: size, height: "120", width: "30", thick, corner: "5" });
      const design = single(newPart("p", step, { material, making, up: "y" }), { kg, where });
      const { safeKg } = load(design);
      if (!safeKg) continue;
      tried += 1;
      design.tests.load.kg = safeKg * 0.9999;
      expect(load(design).verdict, `${kind} ${material} ${size} ${thick}`).toBe("pass");
      design.tests.load.kg = safeKg * 1.001;
      expect(load(design).verdict).toBe("fail");
    }
    expect(tried).toBeGreaterThan(150);
  });
});

describe("numbers and files", () => {
  it("asks about a comma that could mean a thousand", () => {
    for (const text of ["1,000", "1,000,000", "12,500 + 1"]) expect(evaluate(text, new Map()).error?.key, text).toBe("build.expr.comma");
    expect(readNumber("1,000").error?.key).toBe("build.expr.comma");
    expect([readNumber("2,5").value, readNumber("0,125").value, readNumber(" -3 ").value, evaluate("2,5 * 2", new Map()).value]).toEqual([2.5, 0.125, -3, 5]);
    expect(["abc", "1.2.3", "5 kg", "1e999"].map((text) => readNumber(text).error?.key)).toEqual(Array(4).fill("build.expr.notNumber"));
  });
  it("gives the same answer in inches", () => {
    for (const [material, making, thick] of [["pine", "cut", "3"], ["aluminium", "moulded", "2"]] as const) {
      const design = single(newPart("p", newStep("plate", "mm", { thick, length: "2000" }), { material, making }));
      const inches = changeUnit(design, "in");
      expect(resolveDesign(inches).parts[0].errors).toEqual({});
      expect(runTest(inches, "make").verdict).toBe(runTest(design, "make").verdict);
    }
  });
  it("refuses ids that every object already has", () => {
    for (const id of ["constructor", "__proto__", "toString"]) {
      const design = single(newPart("p", newStep("bar")));
      design.parts[0].steps[0].id = id;
      expect(cleanDesign(JSON.parse(JSON.stringify(design)))!.parts[0].steps).toEqual([]);
    }
  });
  it("reads the other tab's version from what that tab wrote", () => {
    const design = bottle();
    let text = "";
    saveDesign({ getItem: () => null, setItem: (key, value) => { if (key.endsWith("designs")) text = value; }, removeItem: () => {} }, { ...design, name: "Theirs" }, 1);
    expect(designIn(text, design.id)?.name).toBe("Theirs");
    expect(designIn(text, "other")).toBeNull();
    expect(designIn(null, design.id)).toBeNull();
  });
});

describe("shapes that were added", () => {
  it("finds an added shape that runs through the tube a cap sits on", () => {
    let design = addPart(newDesign("t"), "tube", "T")!.design;
    design = addPart(design, "cap", "C")!.design;
    const [a, b] = design.parts.map((part) => part.id);
    expect(runTest(design, "fit", [{ a, b, overlap: 0, gap: 0.05 }]).verdict).toBe("pass");
    expect(runTest(design, "fit", [{ a, b, overlap: 75, gap: 0 }])).toMatchObject({ verdict: "fail", headline: { key: "build.fit.overlap" } });
  });
  it("measures the whole part against the printer", () => {
    const part = newPart("p", newStep("plate"));
    part.steps.push({ ...newStep("bar", "mm", { length: "150" }), at: ["150", "0", "0"] });
    expect(runTest(single(part), "make").findings[0].id).toBe("tooBig");
    part.steps[1].at = ["0", "0", "0"];
    expect(runTest(single(part), "make").verdict).toBe("pass");
  });
  it("keeps the last good shape while a size is being retyped", () => {
    const design = bottle();
    const mesh = { points: new Float32Array(9), triangles: new Uint32Array(3) } as unknown as Shapes["parts"][number]["mesh"];
    const empty = { points: new Float32Array(0), triangles: new Uint32Array(0) } as unknown as typeof mesh;
    const shape = (of: Design, part: typeof mesh, volume: number): Shapes => ({ design: of, contacts: null, ms: 0, parts: of.parts.map(({ id }) => ({ id, key: `k${volume}`, mesh: part, volume, errors: {} })) });
    const before = keepLastGood(null, shape(design, mesh, 5));
    const wrong = structuredClone(design);
    wrong.parts[1].steps[0].sizes.thick = "";
    const now = keepLastGood(before, shape(wrong, empty, 0));
    expect(now.parts[1]).toMatchObject({ key: "k5", volume: undefined });
    expect(now.parts[1].mesh.triangles.length).toBe(3);
  });
});

describe("what gives way first", () => {
  const bar = (kg: number) => single(newPart("Bar", newStep("bar", "mm", { length: "80", width: "15", height: "5" }), { material: "pla" }), { kg, where: "tip", held: "one", staysOn: false, margin: 2, droop: 20 });
  it("tells how much it holds and when it sags too far as two limits", () => {
    const report = testLoad(bar(2), resolveDesign(bar(2)));
    expect(report.headline.key).toBe("build.load.fail.root");
    // The headline gives the weight to count on, which is the lower of the two, and names both limits.
    const told = report.headline.vars!.limit as { key: string; vars: Record<"holds" | "safe", number> };
    expect(told.key).toBe("build.load.limit.sag");
    const [holds, sags] = [told.vars.holds, told.vars.safe];
    expect(sags).toBeLessThan(holds);
    expect([report.headline.vars!.safe, report.safeKg]).toEqual([sags, sags]);
    expect(testLoad(bar(sags * 0.99), resolveDesign(bar(sags * 0.99))).verdict).toBe("pass");
    const near = testLoad(bar(holds * 0.99), resolveDesign(bar(holds * 0.99)));
    expect(near.headline.key).toBe("build.load.fail.droop");
  });
  it("says whether the air was counted", () => {
    for (const whole of [true, false]) {
      const design = bottle((item) => { item.tests.spray.whole = whole; });
      expect(testSpray(design, resolveDesign(design)).notes[0].key).toBe(whole ? "build.spray.note.reach" : "build.spray.note.air");
    }
  });
  it("never offers a change to a sprayer that cannot be made", () => {
    let seen = 0;
    for (const fluid of ["plain:water", "plain:oil", "plain:glycerine"]) for (const mode of ["now", "wanted", "best"] as const) for (const distanceM of [0.5, 3, 12]) for (const strandMm of [0.3, 2]) {
      const design = bottle((item) => Object.assign(item.tests.spray, { fluid, mode, distanceM, strandMm }));
      const failing = (item: Design) => runTest(item, "make").findings.filter((entry) => entry.level === "fail").length;
      const before = failing(design);
      for (const fix of suggestFixes(design, "spray", runTest(design, "spray"))) { seen += 1; expect(failing(fix.design), `${fluid} ${mode} ${distanceM} ${strandMm} ${fix.id}`).toBeLessThanOrEqual(before); }
    }
    expect(seen).toBeGreaterThan(0);
  });
});
