import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { tr } from "../i18n";
import { newDesign, newPart, newStep } from "./doc";
import { makeSay, showLength } from "./format";
import type { Contact } from "./protocol";
import { isSound, resolveDesign } from "./resolve";
import { buildDesign, placed, trackShapes, type Kernel } from "./shape";
import { runTest } from "./tests";
import type { Design, Part, Step, TestReport } from "./types";

let k: Kernel;
let freeAll: () => void;
beforeAll(async () => { const m = await Module(); m.setup(); k = m; freeAll = trackShapes(k); });

const says = (["en", "es"] as const).map((locale) => makeSay((key, vars) => tr(locale, key as Parameters<typeof tr>[1], vars), locale === "es" ? "es" : "en-US", "mm"));
const step = (kind: Step["kind"], sizes: Record<string, number>, options: Record<string, string> = {}, more: Partial<Step> = {}): Step =>
  ({ ...newStep(kind, "mm", Object.fromEntries(Object.entries(sizes).map(([key, v]) => [key, String(v)])), options), ...more });
type Made = Pick<Part, "material" | "making">;
const STEEL: Made = { material: "steel", making: "cut" };
const ALU: Made = { material: "aluminium", making: "cut" };
const PLA: Made = { material: "pla", making: "printed" };

/** The shapes as the page's worker measures them: what two parts share, and the gap between them. */
const contactsOf = (design: Design): Contact[] => {
  const resolved = resolveDesign(design);
  try {
    const built = buildDesign(k, resolved);
    const shown = resolved.parts.filter(isSound);
    const shapes = shown.map((part) => placed(built.get(part.id)!.shape, part.pose));
    return shown.flatMap((a, i) => shown.slice(i + 1).map((b, j) => {
      const overlap = Math.max(0, shapes[i].intersect(shapes[i + 1 + j]).volume());
      const gap = overlap > 0 ? 0 : shapes[i].minGap(shapes[i + 1 + j], 50);
      return { a: a.id, b: b.id, overlap, gap: gap >= 50 ? null : gap };
    }));
  } finally { freeAll(); }
};
const fit = (design: Design): TestReport => {
  const report = runTest(design, "fit", contactsOf(design), resolveDesign(design));
  for (const say of says) for (const text of [report.headline, ...report.notes, ...report.findings.map((item) => item.text)]) expect(say(text), text.key).not.toMatch(/\{\w+\}|\bbuild\.|undefined|NaN/);
  expect(says[1](report.headline).length).toBeLessThanOrEqual(220);
  return report;
};
const ids = (report: TestReport) => report.findings.map((item) => `${item.level}:${item.id}`);
const two = (hole: Step, pin: Step, of: Made, pinOf: Made = of): Design => {
  const design = newDesign("t");
  design.parts = [newPart("Bearing", hole, of), newPart("Shaft", pin, pinOf)];
  return design;
};
const ring = (bore: number) => step("ring", { outside: bore + 14, inside: bore, height: 7 });
/** The same shaft drawn two ways: as a round bar turned upright, and as a cone with no taper. */
const asBar = (across: number) => step("bar", { length: 40, width: across, height: across }, { shape: "round" }, { turn: ["0", "90", "0"], at: [String(-across / 2), "0", "0"] });
const asCone = (across: number) => step("cone", { across, top: across, height: 40 }, {}, { at: ["0", "0", "-10"] });

describe("a round bar in a hole of its own size is a tight fit, not shared space (B11-7)", () => {
  // Drawn with 96 flats in a hole with 48, a bar 8.00 wide poked its corners through the flats of an 8.00 bore: 0.75 mm3 of "shared space".
  it.each([[8, 8, "warn:tight"], [8, 8.01, "warn:tight"], [8, 8.02, "ok:gap"], [8.02, 8, "unknown:press"], [3, 3, "warn:tight"], [14, 14, "warn:tight"]] as const)("steel shaft %s in a bore of %s: %s, however the shaft is drawn", (shaft, bore, said) => {
    const [bar, cone] = [fit(two(ring(bore), asBar(shaft), STEEL)), fit(two(ring(bore), asCone(shaft), STEEL))];
    expect(ids(cone)).toEqual([said]);
    expect(ids(bar)).toEqual(ids(cone));
    expect(says[0](bar.headline)).toBe(says[0](cone.headline));
  });

  it("printed as well, and in a hole that is drilled through a block along the bar", () => {
    expect(ids(fit(two(ring(25), asBar(25), PLA)))).toEqual(["warn:tight"]);
    const design = two(step("bar", { length: 20, width: 30, height: 30, edge: 0 }), step("bar", { length: 40, width: 8, height: 8 }, { shape: "round" }, { at: ["0", "0", "11"] }), STEEL);
    design.parts[0].steps.push(step("hole", { across: 8, depth: 100 }, { along: "x" }, { at: ["0", "0", "15"] }));
    expect(ids(fit(design))).toEqual(["warn:tight"]);
  });

  it("and turned a little about its own line, so that its corners point at the flats of the hole", () => {
    const pin = { ...asCone(14), turn: ["0", "0", "2.8"] as Step["turn"] };
    const design = two(ring(14), pin, STEEL);
    expect(contactsOf(design)[0].overlap).toBeGreaterThan(0.05);
    expect(ids(fit(design))).toEqual(["warn:tight"]);
  });

  it("a shaft that really cuts into the wall is still said to", () => {
    // 6 mm in a 6.4 hole, drawn 0.5 mm off the middle: it cuts 0.3 mm into the wall, 28 mm3 over 20 mm.
    const design = two(step("bar", { length: 30, width: 30, height: 20, edge: 0 }), step("cone", { across: 6, top: 6, height: 30 }, {}, { at: ["0.5", "0", "0"] }), PLA);
    design.parts[0].steps.push(step("hole", { across: 6.4, depth: 100 }, { along: "z" }));
    expect(ids(fit(design))).toEqual(["fail:overlap"]);
  });
});

describe("between two metal parts a press fit is a hair, not two percent (B11-10)", () => {
  // ISO 286, H7/u6 at 200 mm: 0.19 to 0.27 mm, about 0.13 % of the width. 0.25 % of stretch is past the yield of mild steel (250 / 200,000 = 0.13 %).
  it("4 mm wider in a 200 mm steel hole does not go in; 0.3 mm wider is a press fit; plastic still takes two percent", () => {
    const wide = fit(two(ring(200), asCone(204), STEEL));
    expect(ids(wide)).toEqual(["fail:tooBig"]);
    expect(wide.headline.key).toBe("build.fit.tooBigMetal");
    expect(ids(fit(two(ring(200), asCone(200.3), STEEL)))).toEqual(["unknown:press"]);
    expect(ids(fit(two(ring(8), asCone(8.02), ALU, STEEL)))).toEqual(["unknown:press"]);
    expect(ids(fit(two(ring(8), asCone(8.1), ALU, STEEL)))).toEqual(["fail:tooBig"]);
    expect(ids(fit(two(ring(8), asCone(8.1), PLA, STEEL)))).toEqual(["unknown:press"]);
  });
});

describe("a small gap in inches is not nothing (B11-12)", () => {
  it("0.01 mm reads 0.0004 in; no gap still reads 0 in, and larger sizes keep three figures", () => {
    const plain = (mm: number) => showLength(mm, "in", "en-US").replace("\u00a0", " ");
    expect(plain(0.01)).toBe("0.0004 in");
    expect(plain(0.005)).toBe("0.0002 in");
    expect(plain(0)).toBe("0 in");
    expect(plain(0.1)).toBe("0.004 in");
    expect(plain(25.4)).toBe("1 in");
    expect(showLength(0.01, "mm", "en-US").replace("\u00a0", " ")).toBe("0.01 mm");
  });
});
