import { describe, failures, setBoxHeight, setBoxWall, setSize, setWall, withPart, type Fix } from "../build/fix";
import { MATERIALS, MATERIAL_IDS, type MaterialId } from "../build/materials";
import { isSound, resolveDesign, type ResolvedStep } from "../build/resolve";
import { buildDesign, meshOf, type Kernel } from "../build/shape";
import { runTest } from "../build/tests";
import { AXES, msg, type Design, type Msg } from "../build/types";
import { CannotRun } from "./field";
import { askFor, judge } from "./judge";
import { strongReport, type StrongReport } from "./report";

/** Fewer bricks than the first look: a try has to be quick, and each one still goes through the whole test. */
const TRY_POINTS = 7000;
const MOST = 4;
/** Nobody wants a part that is more than about three times as thick to hold the same thing. */
const MUCH = 3.2;
/** Sizes that make a shape stouter, the most telling first. */
const STOUTER = ["thick", "wall", "height", "wire", "width", "across", "outside"];

const rounded = (mm: number): number => (mm < 2 ? Math.ceil(mm * 10) / 10 : Math.ceil(mm * 2) / 2);

export function judgeDesign(k: Kernel, design: Design, partId: string): StrongReport | null {
  const target = resolveDesign(design).byId.get(partId);
  if (!target || !isSound(target)) return null;
  const built = buildDesign(k, resolveDesign(design), new Set([partId])).get(partId);
  if (!built || Object.keys(built.errors).length || built.shape.isEmpty()) return null;
  const asked = askFor(design, target, meshOf(built.shape));
  if (!asked) return null;
  asked.job.most = TRY_POINTS;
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
  const good = (next: Design): StrongReport | null => { const found = judgeDesign(k, next, partId); free(); return found; };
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
    if (makes(next) && good(next)?.verdict === "pass") offer("solid", "solid", next, [msg("build.fix.solid", { part: named })]);
  }
  // Which way it was printed, or runs its grain, changes no size at all.
  if (strength > 1 && part.making === "printed") {
    for (const up of AXES) {
      if (up === part.up) continue;
      const next = withPart(design, partId, { up });
      if (makes(next) && good(next)?.verdict === "pass") { offer(`up-${up}`, "up", next, [msg("build.fix.up", { part: named, axis: msg(`build.axis.${up}`) })]); break; }
    }
  }
  if (MATERIALS[part.material as MaterialId]?.family === "wood") {
    for (const grain of AXES) {
      if (grain === part.grain) continue;
      const next = withPart(design, partId, { grain });
      if (good(next)?.verdict === "pass") { offer(`grain-${grain}`, "grain", next, [msg("build.fix.grain", { part: named, axis: msg(`build.axis.${grain}`) })]); break; }
    }
  }
  // Stouter where it counts: first the shape it starts from, then what was added to it.
  const levers = steps.filter((step, i) => i === 0 || step.op === "add").slice(0, 3).flatMap((step) => STOUTER.filter((key) => step.v[key] > 0).slice(0, step === steps[0] ? 2 : 1).map((key) => ({ step, key })));
  let stouter = 0;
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
      if (found.verdict === "pass") {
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
      if (found?.verdict === "pass") { if (makes(next)) offer("size-all", "stronger", next, describe(design, next, "build.fix.lifted")); break; }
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
      if (makes(next) && good(next)?.verdict === "pass") offer(`stuff-${id}-${making}`, "stuff", next, [msg("build.fix.stuff", { part: named, material: msg(`build.material.${id}`), making: msg(`build.making.${making}`) })]);
    }
  }
}
