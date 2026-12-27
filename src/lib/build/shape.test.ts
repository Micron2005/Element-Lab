import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { newDesign, newPart, newStep } from "./doc";
import { evaluate, resolveNames } from "./expr";
import { isSound, resolveDesign } from "./resolve";
import { buildDesign, flatsFor, meshOf, type Kernel } from "./shape";
import type { Design, StepKind } from "./types";

let kernel: Kernel;
beforeAll(async () => {
  const m = await Module();
  m.setup();
  kernel = m;
});

const value = (text: string, names: Record<string, string> = {}) =>
  evaluate(text, resolveNames(Object.entries(names).map(([name, v]) => ({ name, value: v }))));

describe("sizes typed as text", () => {
  it.each([["1.5*2+1", 4], ["(2+3)*-2", -10], ["10/4", 2.5], ["2,5", 2.5], [" .5 ", 0.5], ["1e2", 100], ["2 - -3", 5]])("works out %s", (text, expected) => {
    expect(value(text).value).toBeCloseTo(expected, 12);
  });
  it("uses names in any order", () => {
    expect(value("outer - 2*wall", { outer: "bore + 2*wall", bore: "21", wall: "1.5" }).value).toBe(21);
  });
  it.each([["", "empty"], ["1/0", "zero"], ["1e999", "tooBig"], ["2 +", "unfinished"], ["(2", "bracket"], ["2 3", "unexpected"], ["gone*2", "unknownName"], ["alert(1)", "unknownName"], ["constructor", "unknownName"], ["2;3", "unexpected"], ["(".repeat(60) + "1", "tooDeep"]])("refuses %s", (text, key) => {
    expect(value(text).error?.key).toBe(`build.expr.${key}`);
  });
  it("names a loop instead of hanging", () => {
    const names = resolveNames([{ name: "a", value: "b" }, { name: "b", value: "a" }]);
    expect(names.get("a")?.error).toBeDefined();
    expect(names.get("b")?.error).toBeDefined();
  });
});

/** How much smaller the flats make a round area. */
const disc = (across: number) => (flatsFor(across) / 8) * across ** 2 * Math.sin((2 * Math.PI) / flatsFor(across));

function one(kind: StepKind, sizes: Record<string, number>, options: Record<string, string> = {}): Design {
  const design = newDesign("t");
  design.parts = [newPart("p", newStep(kind, "mm", Object.fromEntries(Object.entries(sizes).map(([k, v]) => [k, String(v)])), options))];
  return design;
}
const volume = (design: Design, index = 0) => buildDesign(kernel, resolveDesign(design)).get(design.parts[index].id)!.shape.volume();

describe("quick part shapes", () => {
  it("makes exact volumes", () => {
    const near = (design: Design, expected: number) => expect(Math.abs(volume(design) / expected - 1)).toBeLessThan(0.002);
    near(one("tube", { outside: 24, wall: 1.5, length: 60, floor: 3 }), disc(24) * 60 - disc(21) * 57);
    near(one("tube", { outside: 24, wall: 1.5, length: 60, floor: 0 }), (disc(24) - disc(21)) * 60);
    near(one("tank", { outside: 30, wall: 2, length: 80 }, { ends: "flat" }), disc(30) * 80 - disc(26) * 76);
    const capsule = (d: number, l: number) => (Math.PI / 4) * d * d * (l - d) + (Math.PI / 6) * d ** 3;
    near(one("tank", { outside: 30, wall: 2, length: 80 }), capsule(30, 80) - capsule(26, 76));
    near(one("cap", { fits: 21, flange: 24, thick: 4, plug: 10, wall: 1.5 }), disc(24) * 4 + (disc(21) - disc(18)) * 10);
    near(one("nozzle", { fits: 21, flange: 24, thick: 4, plug: 10, wall: 1.5, tip: 0, hole: 2, straight: 4 }), (disc(24) - disc(2)) * 4 + (disc(21) - disc(18)) * 10);
    near(one("bar", { length: 100, width: 10, height: 20 }), 20000);
    near(one("bar", { length: 100, width: 10, height: 10 }, { shape: "round" }), disc(10) * 100);
    near(one("plate", { length: 100, width: 40, thick: 4 }), 16000);
    near(one("box", { length: 80, width: 50, height: 30, wall: 2, floor: 2 }), 80 * 50 * 30 - 76 * 46 * 28);
    near(one("lid", { length: 80, width: 50, thick: 2, lip: 5, inset: 2 }), 8000 + 76 * 46 * 5);
    near(one("ring", { outside: 30, inside: 20, height: 5 }), (disc(30) - disc(20)) * 5);
    near(one("bracket", { arm: 60, height: 50, width: 25, thick: 5, corner: 4, screw: 0 }), 25 * (60 * 5 + 45 * 5 + 16 * (1 - Math.PI / 4)));
    near(one("bracket", { arm: 60, height: 50, width: 25, thick: 5, corner: 0, screw: 4 }), 25 * 525 - 2 * 5 * disc(4));
  });

  it("starts every kind with sizes that work", () => {
    for (const kind of ["tube", "tank", "nozzle", "cap", "bar", "plate", "box", "lid", "bracket", "ring"] as const) {
      const design = one(kind, {});
      const resolved = resolveDesign(design);
      expect(isSound(resolved.parts[0]), kind).toBe(true);
      const mesh = meshOf(buildDesign(kernel, resolved).get(design.parts[0].id)!.shape);
      expect(mesh.triangles.length, kind).toBeGreaterThan(20);
      expect(mesh.points.every(Number.isFinite), kind).toBe(true);
      const length = Math.hypot(mesh.points[3], mesh.points[4], mesh.points[5]);
      expect(length, kind).toBeCloseTo(1, 4);
    }
  });

  it("moves a closure with the tube it sits on, whichever way the tube is turned", () => {
    const design = one("tube", { outside: 24, wall: 1.5, length: 60, floor: 0 });
    design.parts[0].turn = ["0", "90", "0"];
    const cap = (end: "top" | "bottom") => newPart(end, newStep("cap"), { seat: { on: design.parts[0].id, end } });
    design.parts.push(cap("top"), cap("bottom"));
    const at = () => resolveDesign(design).parts.map((part) => part.pose.t.map((n) => Math.round(n)));
    expect(at()).toEqual([[0, 0, 0], [60, 0, 0], [0, 0, 0]]);
    design.parts[0].steps[0].sizes.length = "80";
    expect(at()[1]).toEqual([80, 0, 0]);
    design.parts[0].steps[0] = newStep("plate");
    expect(resolveDesign(design).parts[1].placeError?.key).toBe("build.fault.seatWrong");
    design.parts.shift();
    expect(resolveDesign(design).parts[0].placeError?.key).toBe("build.fault.seatGone");
  });

  it("names what is wrong and stops there", () => {
    const design = one("plate", {});
    const hole = newStep("hole");
    const late = newStep("bar");
    design.parts[0].steps.push(hole, late);
    hole.at = ["500", "0", "0"];
    const built = buildDesign(kernel, resolveDesign(design)).get(design.parts[0].id)!;
    expect(built.errors[hole.id].key).toBe("build.fault.missed");
    expect(built.shape.volume()).toBeCloseTo(16000, 5);
    for (const [text, key] of [["", "size"], ["0", "small"], ["-3", "small"], ["99999", "large"], ["gone", "size"]]) {
      hole.sizes.across = text;
      expect(resolveDesign(design).parts[0].errors[hole.id].key).toBe(`build.fault.${key}`);
      expect(resolveDesign(design).parts[0].steps).toHaveLength(1);
    }
  });

  it("joins and cuts with another part, but never with itself", () => {
    const design = one("plate", {});
    design.parts.push(newPart("peg", newStep("bar", "mm", { length: "10", width: "10", height: "30" })));
    const [plate, peg] = design.parts;
    const step = { ...newStep("part"), op: "cut" as const, options: { part: peg.id } };
    plate.steps.push(step);
    expect(volume(design)).toBeCloseTo(16000 - 400, 5);
    peg.steps.push({ ...newStep("part"), options: { part: plate.id } });
    const resolved = resolveDesign(design);
    expect(resolved.parts[0].errors[step.id].key).toBe("build.fault.usesItself");
    expect(() => buildDesign(kernel, resolved)).not.toThrow();
  });

  it("rebuilds 50 steps quickly", () => {
    const design = one("plate", { length: 200, width: 100, thick: 5 });
    for (let i = 0; i < 49; i += 1) design.parts[0].steps.push({ ...newStep("hole"), at: [String(-90 + (i % 10) * 20), String(-40 + Math.floor(i / 10) * 20), "0"] });
    volume(design);
    const start = performance.now();
    const { shape, errors } = buildDesign(kernel, resolveDesign(design)).get(design.parts[0].id)!;
    meshOf(shape);
    expect(errors).toEqual({});
    expect(performance.now() - start).toBeLessThan(400); // a slow test machine; the browser check holds the real 100 ms bar
    console.log("50 steps", Math.round(performance.now() - start), "ms");
  });
});
