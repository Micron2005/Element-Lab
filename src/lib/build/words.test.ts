import Module from "manifold-3d";
import { describe, expect, it } from "vitest";
import { benchPresets } from "../bench/presets";
import { tr } from "../i18n";
import { addPart, addStep, copyPart, firstCopies, seatOn, setJoin, sizeToFit } from "./edits";
import { newDesign } from "./doc";
import { suggestFixes } from "./fix";
import { makeSay, nice, showLength } from "./format";
import { MATERIAL_IDS } from "./materials";
import { PLAIN_FLUIDS } from "./mixes";
import { FINE_KINDS, KINDS, STARTER_KINDS } from "./parts";
import { resolveDesign } from "./resolve";
import { buildDesign } from "./shape";
import { STARTERS, starter } from "./starters";
import { runTest } from "./tests";
import { TEST_IDS, type Design, type JoinKind, type Msg, type QuickKind } from "./types";

const name = (key: string) => tr("en", key as Parameters<typeof tr>[1]);
const says = (["en", "es"] as const).map((locale) => makeSay((key, vars) => tr(locale, key as Parameters<typeof tr>[1], vars), locale === "es" ? "es" : "en-US", "mm"));

/** Every sentence must be real words: no missing text, no unfilled gap, no broken number. */
function check(message: Msg) {
  for (const say of says) {
    const text = say(message);
    expect(text, message.key).not.toMatch(/\{\w+\}|\bbuild\.|undefined|NaN|\[object/);
    expect(text.length, message.key).toBeGreaterThan(0);
  }
}
function checkAll(design: Design, fixes = false) {
  const resolved = resolveDesign(design);
  for (const part of resolved.parts) {
    Object.values(part.errors).forEach(check);
    if (part.placeError) check(part.placeError);
  }
  for (const id of TEST_IDS) {
    const report = runTest(design, id, null, resolved);
    expect(report.blame, `${id}: ${says[0](report.headline)}`).not.toBe("fault");
    check(report.headline);
    report.findings.forEach((item) => check(item.text));
    report.notes.forEach(check);
    report.numbers.forEach((item) => { check(item.label); check(item.value); });
    if (fixes) for (const fix of suggestFixes(design, id, report)) { check(fix.label); fix.changes.forEach(check); }
  }
}

describe("what people read", () => {
  it.each(STARTERS)("has words for everything about the %s", (id) => {
    checkAll(starter(id, name), true);
  });
  it("has words for every material, way of making and liquid", () => {
    for (const material of MATERIAL_IDS) for (const making of ["printed", "cut", "moulded"] as const) for (const id of STARTERS) {
      const design = starter(id, name);
      design.parts.forEach((part) => Object.assign(part, { material, making }));
      checkAll(design);
    }
    for (const fluid of PLAIN_FLUIDS) for (const mode of ["now", "best", "wanted"] as const) for (const whole of [true, false]) {
      const design = starter("bottle", name);
      Object.assign(design.tests.spray, { fluid: fluid.id, mode, whole });
      checkAll(design, true);
    }
  });
  it("has words for every shape alone, squashed and stretched", () => {
    for (const kind of STARTER_KINDS) for (const value of ["", "0", "-4", "0.3", "7", "900", "99999", "3 +", "(2", "1/0", "x", "2 $"]) {
      for (const size of KINDS[kind].sizes) {
        const { design } = addPart(newDesign("t"), kind, name(`build.kind.${kind}`));
        design.parts[0].steps[0].sizes[size.key] = value;
        checkAll(design);
      }
    }
  });
  it("has words for every Bench mix used either way", () => {
    for (const preset of benchPresets) for (const use of ["fluid", "material"] as const) {
      const design = starter(use === "fluid" ? "bottle" : "bracket", name);
      design.mixes.push({ id: "m", name: preset.name, use, experiment: preset.experiment, custom: [] });
      if (use === "fluid") Object.assign(design.tests.spray, { fluid: "mix:m", mode: "best" });
      else Object.assign(design.parts[0], { material: "mix:m", making: "moulded" });
      checkAll(design);
    }
  });
});

describe("numbers and lengths", () => {
  it("shows about three figures and the design's own unit", () => {
    expect(nice(1234.56, "en-US")).toBe("1,235");
    expect(nice(12.345, "en-US")).toBe("12.3");
    expect(nice(0.01234, "en-US")).toBe("0.012");
    expect(nice(1.5, "es")).toBe("1,5");
    expect(nice(0, "en-US")).toBe("0");
    expect(showLength(25.4, "in", "en-US")).toBe("1\u00a0in");
    expect(showLength(2.456, "mm", "en-US")).toBe("2.46\u00a0mm");
    expect(showLength(0.054, "mm", "en-US")).toBe("0.054\u00a0mm");
  });
});

describe("adding parts", () => {
  const add = (kinds: QuickKind[]) => kinds.reduce((design, kind) => addPart(design, kind, kind).design, newDesign("t"));
  const clean = (design: Design) => resolveDesign(design).parts.forEach((part) => expect([part.errors, part.placeError ?? null]).toEqual([{}, null]));

  it("starts every shape without a problem, in both units", () => {
    for (const unit of ["mm", "in"] as const) for (const kind of STARTER_KINDS) clean(addPart({ ...newDesign("t"), unit }, kind, kind).design);
  });
  it("seats a nozzle on a tube at the right size, and a lid on a box", () => {
    const tube = add(["tube", "nozzle"]);
    expect(tube.parts[1].seat).toMatchObject({ on: tube.parts[0].id, end: "top" });
    expect(tube.joins[0].kind).toBe("screwed");
    clean(tube);
    const fit = runTest(tube, "fit", []);
    expect(fit.verdict).toBe("pass");
    const box = add(["box", "lid"]);
    expect(box.joins[0].kind).toBe("push-fit");
    expect(runTest(box, "fit", []).verdict).toBe("pass");
    box.parts[0].steps[0].sizes.length = "140";
    expect(runTest(sizeToFit(box, box.parts[1].id), "fit", []).verdict).toBe("pass");
  });
  it("puts finer shapes where they touch the part, in both units, with copies side by side", async () => {
    const m = await Module();
    m.setup();
    for (const unit of ["mm", "in"] as const) for (const kind of FINE_KINDS) for (const op of ["add", "cut"] as const) {
      const { design, part } = addPart({ ...newDesign("t"), unit }, "plate", "plate");
      const before = buildDesign(m, resolveDesign(design)).get(part.id)!.shape.volume();
      const added = addStep(design, part.id, kind, op);
      const step = added.design.parts[0].steps[1];
      const one = (now: Design) => { const built = buildDesign(m, resolveDesign(now)).get(part.id)!; expect(built.errors, `${kind} ${op}`).toEqual({}); return built.shape; };
      const [plain, sign] = [one(added.design).volume() - before, step.op === "cut" ? -1 : 1];
      expect(plain * sign, `${kind} ${op} ${unit}`).toBeGreaterThan(1);
      if (kind !== "text") continue;
      step.copies = { ...firstCopies(added.design, part.id, step.id, "row"), along: "y", count: "2" };
      step.copies.gap = step.copies.rowGap;
      expect((one(added.design).volume() - before) / plain, unit).toBeCloseTo(2, 2);
    }
  });
  it("gives each part its own name and room of its own", () => {
    const design = add(["bar", "bar", "plate", "bracket", "bar"]);
    expect(new Set(design.parts.map((part) => part.name)).size).toBe(5);
    const at = resolveDesign(design).parts.map((part) => part.pose.t[0]);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
  it("cuts a new hole right through, and drops the join when a part is lifted off", () => {
    for (const kind of STARTER_KINDS) {
      const { design, part } = addPart(newDesign("t"), kind, kind);
      clean(addStep(design, part.id, "hole", "cut").design);
    }
    const tube = add(["tube", "cap"]);
    expect(seatOn(tube, tube.parts[1].id, null).joins).toHaveLength(0);
  });
  it("changes one join without adding a second, and copies a part beside the first", () => {
    const tube = add(["tube", "cap"]);
    const [a, b] = tube.parts.map((part) => part.id);
    for (const kind of ["glued", "screwed", "loose"] as JoinKind[]) expect(setJoin(tube, b, a, kind).joins).toMatchObject([{ kind }]);
    const copy = copyPart(tube, b, "copy")!;
    expect(copy.part.id).not.toBe(b);
    expect(copy.part.seat).toBeNull();
    clean(copy.design);
  });
});
