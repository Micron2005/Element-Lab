import { describe, failures, setBoxHeight, setBoxWall, setSize, setWall, withPart, type Fix } from "../build/fix";
import { MATERIALS, MATERIAL_IDS, type MaterialId } from "../build/materials";
import { isSound, resolveDesign, type ResolvedStep } from "../build/resolve";
import { buildDesign, meshOf, type Kernel } from "../build/shape";
import { forSolver, loadTarget, type LoadReport } from "../build/load";
import { runTest } from "../build/tests";
import { AXES, msg, type Design, type Msg, type TestReport } from "../build/types";
import { CannotRun } from "./field";
import { askFor, judge, type Asked } from "./judge";
import { strongReport, type StrongReport } from "./report";

const MOST = 4;
/** Nobody wants a part that is more than about three times as thick to hold the same thing. */
const MUCH = 3.2;
/** Sizes that make a shape stouter, the most telling first. */
const STOUTER = ["thick", "wall", "height", "wire", "width", "across", "outside"];

const rounded = (mm: number): number => (mm < 2 ? Math.ceil(mm * 10) / 10 : Math.ceil(mm * 2) / 2);

/** The three outer sizes of a plain block or post, by name. A round post has its two widths under two names that change together. */
const OUTER: Partial<Record<ResolvedStep["kind"], string[]>> = { bar: ["length", "width", "height"], plate: ["length", "width", "thick"], box: ["length", "width", "height"], cone: ["height", "across"], tube: ["length", "outside"], ring: ["height", "outside"] };
/** Whether this size is the long way of a slender piece: more of it makes the piece longer, not stouter. */
const lengthens = (step: ResolvedStep, key: string): boolean => { const all = OUTER[step.kind]?.map((name) => step.v[name]); return !!all && step.v[key] > 1.5 * Math.min(...all) && step.v[key] >= Math.max(...all); };
/**
 * How slender a plain post or bar is, and the sizes of a section that takes `more` times the squeeze before it bows out. That push goes with
 * the thinner side cubed times the other, so the thinner side grows alone until it would pass the other one, and then both are made the same.
 */
function sectionOf(step: ResolvedStep): { slender: number; thicker: (more: number) => Record<string, number> } | null {
  if (step.kind === "cone") return { slender: step.v.height / Math.max(1e-9, Math.min(step.v.across, step.v.top)), thicker: (more) => ({ across: step.v.across * more ** 0.25, top: step.v.top * more ** 0.25 }) };
  if (step.kind !== "bar" && step.kind !== "plate") return null;
  const [thin, other, long] = OUTER[step.kind]!.slice().sort((a, b) => step.v[a] - step.v[b]);
  const [a, b] = [step.v[thin], step.v[other]];
  // Round and oval bars are drawn by the same two sizes.
  const thicker = (more: number): Record<string, number> => { const alone = a * Math.cbrt(more); const both = (more * a ** 3 * b) ** 0.25; return alone <= b ? { [thin]: alone } : { [thin]: both, [other]: Math.max(b, both) }; };
  return { slender: step.v[long] / a, thicker };
}

/** Four legs that change alike read the same four times: once says it. */
const once = (list: Msg[]): Msg[] => [...new Map(list.map((item) => [JSON.stringify(item), item])).values()];

/** Everything the solver needs to judge one part of a design, or null when the part cannot be built. */
function askOf(k: Kernel, design: Design, partId: string): Asked | null {
  const resolved = resolveDesign(design);
  const target = resolved.byId.get(partId);
  if (!target || !isSound(target)) return null;
  const built = buildDesign(k, resolved, new Set([partId])).get(partId);
  if (!built || Object.keys(built.errors).length || built.shape.isEmpty()) return null;
  return askFor(design, target, meshOf(built.shape));
}

/** What the solver says of a part, with the same bricks as the page uses: a change that only just passes with fewer would fail there. */
export function judgeDesign(k: Kernel, design: Design, partId: string): StrongReport | null {
  const asked = askOf(k, design, partId);
  if (!asked) return null;
  try {
    // A rough look first: what clearly fails there needs no closer one. What passes goes through the whole test.
    if (!asked.soft) {
      const rough = strongReport(design, asked, judge(asked, undefined, true));
      if (Math.max(0, ...rough.findings.map((item) => (item.level === "fail" ? item.used ?? 2 : 0))) > 1.15) return rough;
    }
    return strongReport(design, asked, judge(asked));
  } catch (error) {
    if (error instanceof CannotRun) return null;
    throw error;
  }
}

/**
 * The very answer the page gives once this design is on it: by the formulas where they serve, with the solver as the second way, and by the
 * solver alone where they do not. A change is only worth offering if it passes this, and not some other test.
 */
export function shownFor(k: Kernel, design: Design, partId: string): TestReport | null {
  const resolved = resolveDesign(design);
  if (loadTarget(design, resolved)?.id !== partId) return judgeDesign(k, design, partId);
  const formula = runTest(design, "load", null, resolved);
  if (forSolver(formula)) return judgeDesign(k, design, partId);
  // What the formulas fail, the page fails. What they pass is checked the second way too, as on the page.
  if (formula.verdict !== "pass") return formula;
  const asked = askOf(k, design, partId);
  if (!asked) return formula;
  try {
    return runTest(design, "load", null, resolved, judge(asked), asked);
  } catch (error) {
    if (error instanceof CannotRun) return formula;
    throw error;
  }
}

/** Passes, and the headline does not take it back: a pass by the formulas that the second way does not bear out says so there. */
export const holdsOnPage = (report: TestReport | null): boolean => report?.verdict === "pass" && (report as LoadReport).lowerKg === undefined;

/** Tries changes one after another and tells of each one that passes the same test. */
export function tryFixes(k: Kernel, design: Design, partId: string, report: StrongReport, tell: (fix: Fix) => void, free: () => void): void {
  const part = design.parts.find((item) => item.id === partId);
  const steps = resolveDesign(design).byId.get(partId)?.steps ?? [];
  if (!part || !steps.length) return;
  const named = msg("build.plainText", { text: part.name });
  const [wrong, loose] = [failures(runTest(design, "make")), failures(runTest(design, "fit"))];
  const before = report.findings.filter((item) => item.level === "fail" && item.used);
  const strength = Math.max(1, ...before.filter((item) => item.id !== "droop").map((item) => item.used!));
  const sag = before.find((item) => item.id === "droop")?.used ?? 1;
  let told = 0;
  const seen = new Set<string>();
  const good = (next: Design): TestReport | null => { const found = shownFor(k, next, partId); free(); return found; };
  // The wall of a tube, tank or box grows outwards, so the room inside stays.
  // A box made taller takes what lies on its top edge up with it.
  const sized = (from: Design, step: ResolvedStep, key: string, mm: number) => (key === "height" && step.kind === "box" && step === steps[0] ? setBoxHeight(from, partId, step, mm)
    : key !== "wall" ? setSize(from, step.id, key, mm)
    : step.kind === "tube" || step.kind === "tank" ? setWall(from, partId, step, mm) : step.kind === "box" ? setBoxWall(from, partId, step, mm) : setSize(from, step.id, key, mm));
  // A change after which it cannot be made, or its cap or lid no longer fits, is no help.
  const makes = (next: Design) => failures(runTest(next, "make")) <= wrong && failures(runTest(next, "fit")) <= loose;
  const offer = (id: string, label: string, next: Design, changes: Msg[]) => {
    const key = JSON.stringify(next);
    if (told >= MOST || seen.has(key)) return;
    seen.add(key);
    told += 1;
    tell({ id, label: msg(`build.fix.label.${label}`), changes, design: next });
  };

  if (part.making === "printed" && part.hollowInfill) {
    const next = withPart(design, partId, { hollowInfill: false });
    if (makes(next) && holdsOnPage(good(next))) offer("solid", "solid", next, [msg("build.fix.solid", { part: named })]);
  }
  // Which way it was printed, or runs its grain, changes no size at all.
  if (strength > 1 && part.making === "printed") {
    for (const up of AXES) {
      if (up === part.up) continue;
      const next = withPart(design, partId, { up });
      if (makes(next) && holdsOnPage(good(next))) { offer(`up-${up}`, "up", next, [msg("build.fix.up", { part: named, axis: msg(`build.axis.${up}`) })]); break; }
    }
  }
  if (MATERIALS[part.material as MaterialId]?.family === "wood") {
    for (const grain of AXES) {
      if (grain === part.grain) continue;
      const next = withPart(design, partId, { grain });
      if (holdsOnPage(good(next))) { offer(`grain-${grain}`, "grain", next, [msg("build.fix.grain", { part: named, axis: msg(`build.axis.${grain}`) })]); break; }
    }
  }
  // What bows out sideways under a squeeze needs a thicker section, and never more height: that only makes it bow out sooner. Legs and posts
  // that are alike are made thicker together, for one stout leg among four thin ones holds nothing up.
  const aside = before.find((item) => item.id === "sideways")?.used ?? 0;
  let stouter = 0;
  if (aside > 1) {
    const alike = new Map<string, ResolvedStep[]>();
    for (const step of steps) if (step === steps[0] || step.op === "add") { const name = `${step.kind} ${JSON.stringify(step.options)} ${JSON.stringify(step.v)}`; alike.set(name, [...(alike.get(name) ?? []), step]); }
    const slender = [...alike.values()].flatMap((group) => { const section = sectionOf(group[0]); return section ? [{ group, ...section }] : []; }).sort((a, b) => b.slender - a.slender).slice(0, 2);
    for (const { group, thicker } of slender) {
      if (stouter) break;
      let wanted = aside * 1.1;
      for (let go = 0; go < 3; go += 1) {
        const sizes = thicker(wanted);
        if (Object.entries(sizes).some(([key, mm]) => mm > MUCH * group[0].v[key])) break;
        const next = group.reduce((all, step) => Object.entries(sizes).reduce((now, [key, mm]) => setSize(now, step.id, key, rounded(mm)), all), design);
        if (!isSound(resolveDesign(next).byId.get(partId)!)) break;
        const found = good(next);
        // What gives way sideways first and is mended so needs nothing else made thicker.
        if (holdsOnPage(found)) { if (makes(next)) { offer(`section-${group[0].id}`, "stronger", next, once(describe(design, next, "build.fix.lifted"))); stouter = 2; } break; }
        wanted *= Math.max(1.2, ...(found?.findings ?? []).map((item) => (item.level === "fail" ? (item.used ?? 1) * 1.1 : 0)));
      }
    }
  }
  // Stouter where it counts: first the shape it starts from, then what was added to it.
  const levers = steps.filter((step, i) => i === 0 || step.op === "add").slice(0, 3).flatMap((step) => STOUTER.filter((key) => step.v[key] > 0 && !(aside > 1 && lengthens(step, key))).slice(0, step === steps[0] ? 2 : 1).map((key) => ({ step, key })));
  for (const { step, key } of levers) {
    if (stouter >= 2) break;
    // A bend takes stress down with the square of the height and sag with its cube.
    let by = Math.min(MUCH, Math.max(1.08, Math.sqrt(strength) * 1.04, Math.cbrt(sag) * 1.03));
    let [worst, was] = [Math.max(strength, sag), 1];
    for (let go = 0; go < 3; go += 1) {
      const mm = step.v[key] * by;
      const next = sized(design, step, key, rounded(mm));
      if (!isSound(resolveDesign(next).byId.get(partId)!)) break;
      const found = good(next);
      if (!found) break;
      if (holdsOnPage(found)) {
        if (makes(next)) { offer(`size-${step.id}-${key}`, "stronger", next, describe(design, next, "build.fix.lifted")); stouter += 1; }
        break;
      }
      const now = Math.max(...found.findings.map((item) => (item.level === "fail" ? item.used ?? 1 : 0)), 1.001);
      // How much the last change helped says how much more it takes. If that is a lot, another size does better.
      const helps = Math.log(worst / now) / Math.log(by / was);
      if (!(helps > 0.2)) break;
      const more = by * Math.max(1.05, now ** (1 / helps) * 1.03);
      if (more > MUCH) break;
      [worst, was, by] = [now, by, more];
    }
  }
  // Where no single size does it, a little of each may.
  const together = levers.filter((item) => item.step === steps[0]);
  if (!stouter && together.length > 1) {
    let by = Math.min(MUCH, Math.max(1.1, Math.cbrt(strength) * 1.05, sag ** 0.25 * 1.05));
    for (let go = 0; go < 2 && by <= MUCH; go += 1) {
      const next = together.reduce((now, { step, key }) => sized(now, step, key, rounded(step.v[key] * by)), design);
      if (!isSound(resolveDesign(next).byId.get(partId)!)) break;
      const found = good(next);
      if (holdsOnPage(found)) { if (makes(next)) offer("size-all", "stronger", next, describe(design, next, "build.fix.lifted")); break; }
      by *= Math.max(1.08, Math.cbrt(Math.max(1, ...(found?.findings ?? []).map((item) => (item.level === "fail" ? item.used ?? 1 : 0)))) * 1.05);
    }
  }
  // Something stronger or stiffer, the cheapest first that ought to do.
  const own = MATERIALS[part.material as MaterialId]?.makings[part.making];
  if (own && told < MOST) {
    const lasting = (id: MaterialId) => (design.tests.load.staysOn ? MATERIALS[id].longTerm : 1);
    const others = MATERIAL_IDS.flatMap((id) => (["printed", "cut"] as const).flatMap((making) => {
      const grade = MATERIALS[id].makings[making];
      if (!grade || MATERIALS[id].family === "rubbery" || id === part.material) return [];
      const stronger = (grade.along * lasting(id)) / (own.along * lasting(part.material as MaterialId));
      const stiffer = grade.stiffnessGPa && own.stiffnessGPa ? grade.stiffnessGPa / own.stiffnessGPa : Infinity;
      return stronger > strength * 1.05 && stiffer > sag * 1.05 ? [{ id, making, cost: MATERIALS[id].costPerKg * MATERIALS[id].density * (making === part.making ? 0.5 : 1) }] : [];
    })).sort((a, b) => a.cost - b.cost).slice(0, 2);
    for (const { id, making } of others) {
      const next = withPart(design, partId, { material: id, making });
      if (makes(next) && holdsOnPage(good(next))) offer(`stuff-${id}-${making}`, "stuff", next, [msg("build.fix.stuff", { part: named, material: msg(`build.material.${id}`), making: msg(`build.making.${making}`) })]);
    }
  }
}
