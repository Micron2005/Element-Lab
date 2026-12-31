import { describe, expect, it } from "vitest";
import { benchPresets } from "../bench/presets";
import { newDesign, newPart, newStep } from "./doc";
import { setSize, suggestFixes } from "./fix";
import { bend, cornerFactor, testLoad } from "./load";
import { attackOn, MATERIAL_IDS, MATERIALS } from "./materials";
import { makingsOf, PLAIN_FLUIDS, stockOf } from "./mixes";
import { ballPull, endPull, flatEnd, testPressure, wallPull, wallShear } from "./pressure";
import type { Contact } from "./protocol";
import { resolveDesign } from "./resolve";
import { jetAt, pressureFor, testSpray } from "./spray";
import { STARTERS, starter } from "./starters";
import { runTest } from "./tests";
import { TEST_IDS, type Design, type Part, type SavedMix } from "./types";

const same = (key: string) => key;
const bottle = (change: (design: Design) => void = () => {}): Design => {
  const design = starter("bottle", same);
  change(design);
  return design;
};
const pressure = (design: Design) => testPressure(design, resolveDesign(design));
const spray = (design: Design) => testSpray(design, resolveDesign(design));
const single = (part: Part): Design => ({ ...newDesign("t"), parts: [part] });

describe("materials", () => {
  it("gives every offered pair numbers and a source", () => {
    for (const id of MATERIAL_IDS) for (const making of makingsOf(id)) {
      const stock = stockOf(newDesign("t"), { material: id, making })!;
      expect(stock.grade.along).toBeGreaterThan(0);
      expect(stock.grade.across).toBeGreaterThan(0);
      expect(stock.grade.across).toBeLessThanOrEqual(stock.grade.along);
      expect(stock.grade.sources[0]).toMatch(/^https:/);
      expect(MATERIALS[id].longTerm).toBeGreaterThan(0);
    }
  });
  it("switches to casting alloys in a mould and allows for bubbles", () => {
    const cast = stockOf(newDesign("t"), { material: "aluminium", making: "moulded" })!;
    expect(cast.name.key).toBe("build.material.a356");
    expect(cast.grade.along).toBeCloseTo(144, 6);
    expect(stockOf(newDesign("t"), { material: "plywood", making: "printed" })).toBeNull();
  });
  it("never calls an unlisted liquid fine", () => {
    expect(attackOn("pla", [{ id: "ethanol", pct: 90 }]).unknown).toEqual(["ethanol"]);
    expect(attackOn("acrylic", [{ id: "ethanol", pct: 90 }])).toMatchObject({ worst: "bad", by: ["ethanol"] });
    expect(attackOn("petg", [{ id: "water", pct: 100 }])).toEqual({ worst: "ok", by: [], unknown: [] });
  });
});

describe("pressure", () => {
  it("matches the textbook formulas", () => {
    expect(wallPull(10, 12)).toBeCloseTo(244 / 44, 10);
    expect(wallShear(10, 12)).toBeCloseTo(288 / 44, 10);
    expect(endPull(10, 12)).toBeCloseTo(100 / 44, 10);
    expect(wallPull(100, 101)).toBeCloseTo(100.5, 1);
    expect(ballPull(10, 12)).toBeCloseTo(3.5604, 4);
    expect(ballPull(100, 101)).toBeCloseTo(50, -1);
    expect(flatEnd(10, 5)).toBeCloseTo(4.95, 10);
  });
  it("knows which way a print is weak", () => {
    expect(pressure(bottle()).findings.map((item) => item.id)).toContain("axial-split");
    const lying = pressure(bottle((design) => { design.parts[0].up = "x"; }));
    const used = (id: string) => lying.findings.find((item) => item.id === id)!.used!;
    expect(used("wall-split")).toBeGreaterThan(used("wall"));
  });
  it("finds the same limit it reports", () => {
    const { safeBar } = pressure(bottle());
    expect(pressure(bottle((design) => { design.tests.pressure.bar = safeBar! * 0.999; })).verdict).toBe("pass");
    expect(pressure(bottle((design) => { design.tests.pressure.bar = safeBar! * 1.001; })).verdict).toBe("fail");
  });
  it("tests the join as well as the walls", () => {
    const thread = (plug: string) => pressure(bottle((design) => { design.parts[1].steps[0].sizes.plug = plug; })).findings.find((item) => item.id === "thread")!;
    expect(thread("12").level).toBe("ok");
    expect(thread("2.5").level).toBe("fail");
  });
  it.each<[string, (design: Design) => void, string, string]>([
    ["a push-fit end", (d) => { d.joins[0].kind = "push-fit"; }, "unknown", "unsealed"],
    ["no closure", (d) => { d.parts.pop(); }, "fail", "openTop"],
    ["a bore that changed", (d) => { d.parts[1].steps[0].sizes.fits = "33"; d.parts[1].steps[0].sizes.flange = "40"; }, "fail", "tooWide"],
    ["a rubbery wall", (d) => { d.parts[0].material = "tpu"; }, "unknown", "build.cannot.stretchy"],
    ["hollow infill", (d) => { d.parts[0].hollowInfill = true; }, "unknown", "build.cannot.hollow"],
    ["wood", (d) => { d.parts[0].material = "pine"; d.parts[0].making = "cut"; }, "unknown", "build.cannot.wood"],
    ["an added shape", (d) => { d.parts[0].steps.push(newStep("plate")); }, "unknown", "extraShape"],
    ["an unfinished size", (d) => { d.parts[0].steps[0].sizes.wall = ""; }, "fail", "broken"],
    ["glue nobody tested on PETG", (d) => { d.joins[0].kind = "glued"; }, "unknown", "build.cannot.glue"],
  ])("refuses to guess for %s", (_, change, verdict, id) => {
    const report = pressure(bottle(change));
    expect([report.verdict, report.findings[0].id]).toEqual([verdict, id]);
  });
  it("counts a side hole, and refuses a crooked one", () => {
    const hole = (along: string, z: string) => bottle((design) => design.parts[0].steps.push({ ...newStep("hole", "mm", { across: "4", depth: "60" }, { along }), at: ["0", "0", z] }));
    expect(pressure(hole("x", "45")).findings.some((item) => item.id === "port")).toBe(true);
    expect(pressure(hole("z", "45")).findings[0].id).toBe("oddHole");
  });
  it("fails a container its liquid eats", () => {
    const report = pressure(bottle((design) => {
      design.tests.pressure.bar = 0.1;
      design.tests.spray.fluid = "plain:alcohol";
      for (const part of design.parts) Object.assign(part, { material: "acrylic", making: "cut" });
    }));
    expect(report.verdict).toBe("fail");
    expect(report.headline.key).toBe("build.attack.bad");
  });
});

describe("load", () => {
  const beam = { length: 100, width: 10, height: 10, round: false };
  const E = 200_000;
  const I = 10_000 / 12;
  it.each<[string, "one" | "both", number, number, number, number]>([
    ["tip", "one", 10, 0, 1000, (10 * 1e6) / (3 * E * I)],
    ["spread, one end", "one", 0, 10, 500, (10 * 1e6) / (8 * E * I)],
    ["middle, both ends", "both", 10, 0, 250, (10 * 1e6) / (48 * E * I)],
    ["spread, both ends", "both", 0, 10, 125, (5 * 10 * 1e6) / (384 * E * I)],
  ])("bends as the textbook says: %s", (_, held, tip, spread, moment, droop) => {
    const result = bend(beam, E, held, tip, spread);
    expect(result.moment).toBeCloseTo(moment, 8);
    expect(result.droop).toBeCloseTo(droop, 10);
  });
  it("raises the stress in a sharp corner", () => {
    expect(cornerFactor(0, 10)).toBeGreaterThan(cornerFactor(5, 10));
    expect(cornerFactor(100, 10)).toBe(1);
  });
  const bar = (more: Partial<Part> = {}, kind: "bar" | "plate" = "bar") => single(newPart("b", newStep(kind, "mm", { length: "100", width: "20", ...(kind === "bar" ? { height: "10" } : { thick: "10" }) }), { material: "abs", ...more }));
  const load = (design: Design) => testLoad(design, resolveDesign(design));
  it("adds the bar's own weight and uses weak layers when stood up", () => {
    const flat = load(bar());
    const upright = load(bar({ up: "x" }));
    expect(flat.findings.find((item) => item.id === "root")!.used!).toBeLessThan(upright.findings.find((item) => item.id === "root")!.used!);
    const steel = bar({ material: "steel", making: "cut" });
    steel.tests.load.kg = 1;
    // (9.81*100 + weight*50) / section, with weight = 7.85e-6*20000*9.81 N
    const stress = (9.81 * 100 + 7.85e-6 * 20_000 * 9.81 * 50) / (20 * 100 / 6);
    expect((load(steel).findings.find((item) => item.id === "root")!.used! * 250) / 2).toBeCloseTo(stress, 6);
  });
  it("finds the most it can hold", () => {
    const design = bar();
    const safe = load(design).safeKg!;
    design.tests.load.kg = safe * 0.99;
    expect(load(design).verdict).toBe("pass");
    design.tests.load.kg = safe * 1.02;
    expect(load(design).verdict).toBe("fail");
  });
  it("is weaker with a screw hole, and refuses what it cannot work out", () => {
    const holed = bar({}, "plate");
    holed.parts[0].steps.push({ ...newStep("hole", "mm", { across: "6", depth: "40" }), at: ["-40", "0", "0"] });
    expect(load(holed).worst!.id === "hole" || load(holed).findings.some((item) => item.id === "hole")).toBe(true);
    const stubby = bar();
    stubby.parts[0].steps[0].sizes.length = "25";
    expect(load(stubby).findings[0].id).toBe("build.load.stubby");
    const leaning = bar({ turn: ["0", "30", "0"] });
    expect(load(leaning).verdict).toBe("unknown");
    expect(load(single(newPart("t", newStep("tube")))).verdict).toBe("unknown");
  });
  it("works in inches", () => {
    const inches = bar();
    inches.unit = "in";
    inches.parts[0].steps[0].sizes = { length: String(100 / 25.4), width: String(20 / 25.4), height: String(10 / 25.4) };
    expect(load(inches).safeKg!).toBeCloseTo(load(bar()).safeKg!, 6);
  });
});

describe("spray", () => {
  const water = PLAIN_FLUIDS[0];
  it("uses slow-flow and fast-flow friction where each is true", () => {
    const thick = { ...water, viscosityPas: 10 };
    expect(pressureFor(thick, 0.001, 1, 3) / ((32 * 10 * 0.003 * 0.001) / 1e-6)).toBeCloseTo(1, 3);
    const re = (998 * 10 * 0.002) / 0.001;
    expect(pressureFor(water, 10, 2, 4)).toBeCloseTo(0.5 * 998 * 100 * (0.316 * re ** -0.25 * 2 + 1.2), 3);
  });
  it("tears a very fast thin jet, so gives no unbroken length", () => {
    expect(jetAt(water, 60, 2, 4).wholeM).toBeNull();
    expect(jetAt(water, 3, 2, 4).wholeM).toBeGreaterThan(0);
  });
  it("never suggests more than the walls hold", () => {
    for (const fluid of PLAIN_FLUIDS) {
      const report = spray(bottle((design) => Object.assign(design.tests.spray, { mode: "best", fluid: fluid.id })));
      if (report.suggest) expect(report.suggest.bar).toBeLessThanOrEqual(report.safeBar! + 0.01);
    }
  });
  const mix = (id: string): SavedMix => ({ id: "m", name: "My mix", use: "fluid", custom: [], experiment: benchPresets.find((preset) => preset.id === id)!.experiment });
  it("shoots any mix from the Bench, or says why not", () => {
    for (const preset of benchPresets) {
      const report = spray(bottle((design) => { design.mixes = [mix(preset.id)]; Object.assign(design.tests.spray, { mode: "best", fluid: "mix:m", whole: true }); }));
      expect(["pass", "fail", "unknown"]).toContain(report.verdict);
      if (report.verdict !== "pass") expect(report.headline.key).toMatch(/^build\.(mix|attack|spray|vessel)\./);
    }
  });
  it("names what stops a shot that is asked for", () => {
    const report = spray(bottle((design) => { design.mixes = [mix("mussel-glue")]; Object.assign(design.tests.spray, { mode: "wanted", fluid: "mix:m", whole: true, distanceM: 10, strandMm: 0.5 }); }));
    expect(report.verdict).toBe("fail");
    expect(report.stopper).toBeDefined();
  });
  it("says so when the fluid is gone", () => {
    expect(spray(bottle((design) => { design.tests.spray.fluid = "mix:gone"; })).headline.key).toBe("build.spray.noFluid");
  });
});

describe("fixes", () => {
  const broken: [string, Design][] = [
    ["bottle", bottle()],
    ["bottle at 8 bar", bottle((design) => { design.tests.pressure.bar = 8; })],
    ["wide nozzle", bottle((design) => { design.parts[1].steps[0].sizes.fits = "33"; design.parts[1].steps[0].sizes.flange = "40"; })],
    ["loose nozzle", bottle((design) => { design.joins = []; })],
    ["thin wall", bottle((design) => { design.names[1].value = "0.5"; })],
    ["heavy bracket", (() => { const d = starter("bracket", same); d.tests.load.kg = 20; return d; })()],
    ["bracket printed standing up", (() => { const d = starter("bracket", same); d.parts[0].up = "z"; d.tests.load.kg = 4; return d; })()],
    ["odd sheet", (() => { const d = starter("bracket", same); d.parts = [newPart("p", newStep("plate", "mm", { thick: "4.4" }), { material: "acrylic", making: "cut" })]; return d; })()],
  ];
  it("offers only fixes that pass when run again", () => {
    let offered = 0;
    for (const [name, design] of broken) for (const id of TEST_IDS) {
      const report = runTest(design, id);
      for (const fix of suggestFixes(design, id, report)) {
        offered += 1;
        const after = runTest(fix.design, id);
        expect(fix.changes.length, `${name} ${id} ${fix.id}`).toBeGreaterThan(0);
        if (id === "load" || id === "spray" || id === "pressure") expect(after.verdict, `${name} ${id} ${fix.id}`).toBe("pass");
        else expect(after.findings.filter((item) => item.level === "fail").length).toBeLessThanOrEqual(report.findings.filter((item) => item.level === "fail").length);
      }
    }
    expect(offered).toBeGreaterThan(8);
  });
  it("keeps the inside the same when a wall grows", () => {
    const design = bottle();
    const [fix] = suggestFixes(design, "pressure", pressure(design));
    const body = resolveDesign(fix.design).parts[0].steps[0].v;
    expect(body.outside - 2 * body.wall).toBeCloseTo(30, 6);
    expect(fix.design.names.find((item) => item.name === "inside")!.value).toBe("30");
    expect(fix.design.parts[0].steps[0].sizes.outside).toBe("inside + 2*wall");
  });
  it("changes the name when a size is only a name", () => {
    const design = bottle();
    expect(setSize(design, design.parts[0].steps[0].id, "wall", 3).names[1].value).toBe("3");
    // A sum is added to, so it still follows the names in it (W17): it was replaced by the plain number before.
    const wider = setSize(design, design.parts[0].steps[0].id, "outside", 40);
    expect(wider.parts[0].steps[0].sizes.outside).toBe("inside + 2*wall + 6");
    expect(resolveDesign(wider).parts[0].steps[0].v.outside).toBeCloseTo(40, 9);
  });
});

describe("fit and making", () => {
  it("checks a lid, a nozzle and overlapping parts", () => {
    const box = starter("box", same);
    const none: Contact[] = [];
    expect(runTest(box, "fit", none).verdict).toBe("pass");
    box.parts[1].steps[0].sizes.inset = "1.5";
    const tight = runTest(box, "fit", none);
    expect(tight.findings[0].id).toBe("tooWide");
    expect(suggestFixes(box, "fit", tight)[0].changes.length).toBe(1);
    const two = starter("bracket", same);
    two.parts.push(newPart("other", newStep("plate")));
    const [a, b] = two.parts.map((part) => part.id);
    expect(runTest(two, "fit", [{ a, b, overlap: 100, gap: 0 }]).verdict).toBe("fail");
    expect(runTest(two, "fit", [{ a, b, overlap: 0, gap: 2 }]).verdict).toBe("pass");
    expect(runTest(two, "fit").verdict).toBe("unknown");
  });
  it.each<[string, Part, string]>([
    ["a closed tank cut from solid", newPart("p", newStep("tank"), { material: "aluminium", making: "cut" }), "closed"],
    ["a wall thinner than a printer lays down", newPart("p", newStep("tube", "mm", { wall: "0.4" })), "thin"],
    ["a part bigger than the printer", newPart("p", newStep("bar", "mm", { length: "400" })), "tooBig"],
    ["plywood in a printer", newPart("p", newStep("plate"), { material: "plywood", making: "printed" }), "wrongWay"],
  ])("fails %s", (_, part, id) => {
    const report = runTest(single(part), "make");
    expect(report.verdict).toBe("fail");
    expect(report.findings[0].id).toBe(id);
  });
  it("gives every starter a plain first answer", () => {
    for (const id of STARTERS) for (const test of TEST_IDS) expect(runTest(starter(id, same), test).blame).not.toBe("fault");
  });
});

describe("what a second look found", () => {
  it("two plugs that meet inside the tube are refused, and a shorter one settles it", () => {
    const design = starter("bottle", same);
    const tube = design.parts[0].steps[0];
    const inside = resolveDesign(design).byId.get(design.parts[0].id)!.steps[0].v;
    const open = { ...design, parts: [...design.parts] };
    if (inside.floor > 0) {
      const long = setSize(open, tube.id, "floor", 0);
      const nozzle = long.parts.find((part) => part.seat)!;
      const cap = { ...newPart("cap", "moulded" as never), ...nozzle, id: "other", name: "other", seat: { ...nozzle.seat!, end: "bottom" as const }, steps: nozzle.steps.map((step) => ({ ...step, id: `${step.id}b` })) };
      const both = { ...long, parts: [...long.parts, cap], joins: [...long.joins, ...long.joins.filter((join) => join.a === nozzle.id || join.b === nozzle.id).map((join) => ({ ...join, id: "j2", a: join.a === nozzle.id ? "other" : join.a, b: join.b === nozzle.id ? "other" : join.b }))] };
      const plug = (mm: number) => nozzle.steps.concat(cap.steps).reduce((all, step) => setSize(all, step.id, "plug", mm), { ...both, tests: { ...both.tests, pressure: { ...both.tests.pressure, bar: 0.3 } } } as Design);
      const deep = inside.length;
      const bad = pressure(plug(deep * 0.7));
      expect(bad.headline.key).toBe("build.vessel.plugsMeet");
      expect(pressure(plug(deep * 0.2)).headline.key).not.toBe("build.vessel.plugsMeet");
      expect(suggestFixes(plug(deep * 0.7), "pressure", bad).length).toBeGreaterThan(0);
    } else throw new Error("the bottle has no floor any more");
  });
  it("counts the air when drops are fine", () => {
    const at = (mode: string, distanceM = 8) => spray(bottle((design) => Object.assign(design.tests.spray, { mode, whole: false, distanceM, strandMm: 0.5 })));
    const wanted = at("wanted", 3);
    const reached = (report: ReturnType<typeof spray>) => (report.numbers.find((item) => item.label.key === "build.number.air")!.value.vars!.n) as number;
    expect(reached(wanted)).toBeGreaterThanOrEqual(3);
    const far = at("wanted", 60);
    expect([far.verdict, far.headline.key]).toEqual(["fail", "build.spray.fail.air"]);
    const best = at("best");
    expect(best.headline.vars!.reach).toBeCloseTo(reached(best), 6);
  });
  it("names the thin side of a bar", () => {
    const step = newStep("bar");
    const report = runTest(single(newPart("x", { ...step, sizes: { ...step.sizes, width: "0.3", height: "20" } })), "make");
    expect(JSON.stringify(report.findings.find((item) => item.id === "thin"))).toContain("build.size.width");
  });
});
