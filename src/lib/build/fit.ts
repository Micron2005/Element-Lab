import type { Contact } from "./protocol";
import { SITS_ON } from "./parts";
import { isSound, SAME_MM, type Resolved, type ResolvedPart } from "./resolve";
import { msg, type Design, type Finding, type TestReport } from "./types";

/** Overlaps smaller than this are only the flats of round shapes touching. */
const REAL_OVERLAP_MM3 = 0.05;
/** A gap that lets most printed or cut parts slide together. An app estimate. */
const LOOSE_MM = 1;

const sittingOn = (resolved: Resolved, part: ResolvedPart): ResolvedPart | undefined => (part.part.seat ? resolved.byId.get(part.part.seat.on) : undefined);
const seated = (resolved: Resolved, a: string, b: string): ResolvedPart | undefined =>
  [resolved.byId.get(a), resolved.byId.get(b)].find((part, i) => part && sittingOn(resolved, part)?.id === (i ? a : b));

/** The gap round a closure, all the way round, in mm. Negative when it is too big to go in. */
export function closureGap(on: ResolvedPart, closure: ResolvedPart): { gap: number; key: "fits" | "inset"; best: number; tooLong: boolean; depth: number } | null {
  const base = on.steps[0];
  const step = closure.steps[0];
  if (!base || !step || SITS_ON[step.kind] !== base.kind) return null;
  const slack = closure.part.making === "printed" || on.part.making === "printed" ? 0.1 : 0.05;
  if (base.kind === "tube") {
    const bore = base.v.outside - 2 * base.v.wall;
    const depth = base.v.length - base.v.floor;
    return { gap: (bore - step.v.fits) / 2, key: "fits", best: bore - 2 * slack, tooLong: step.v.plug > depth + SAME_MM, depth };
  }
  // A lid drops inside the walls: the lip is set in from the lid's own edge.
  const gaps = (["length", "width"] as const).map((side) => (base.v[side] - 2 * base.v.wall - (step.v[side] - 2 * step.v.inset)) / 2);
  const gap = Math.min(...gaps);
  const depth = base.v.height - base.v.floor;
  return { gap: step.v.lip > 0 ? gap : 0, key: "inset", best: step.v.inset + (2 * slack - gap), tooLong: step.v.lip > depth + SAME_MM, depth };
}

export function testFit(design: Design, resolved: Resolved, contacts: Contact[] | null): TestReport {
  const shown = resolved.parts.filter((part) => !part.part.hidden);
  const nothing = (key: string): TestReport => ({ verdict: "unknown", blame: "limit", headline: msg(key), findings: [{ id: key, level: "unknown", text: msg(key) }], notes: [], numbers: [] });
  if (shown.length < 2) return nothing("build.fit.onePart");
  const broken = shown.find((part) => !isSound(part));
  if (broken) {
    const text = msg("build.fit.broken", { part: msg("build.plainText", { text: broken.part.name }) });
    return { verdict: "fail", blame: "design", headline: text, findings: [{ id: "broken", level: "fail", text, part: broken.id }], notes: [], numbers: [] };
  }
  if (!contacts) return nothing("build.fit.waiting");

  const name = (part: ResolvedPart) => msg("build.plainText", { text: part.part.name });
  const findings: Finding[] = [];
  for (const closure of shown) {
    const on = sittingOn(resolved, closure);
    const found = on && !on.part.hidden ? closureGap(on, closure) : null;
    if (!on || !found) continue;
    const vars = { a: name(closure), b: name(on), gap: { mm: Math.abs(found.gap) } };
    const step = closure.steps[0].id;
    const lever = { step, key: found.key, mm: Math.round(found.best * 100) / 100 };
    const joined = design.joins.find((join) => (join.a === on.id && join.b === closure.id) || (join.b === on.id && join.a === closure.id))?.kind;
    if (found.gap < -0.005) findings.push({ id: "tooWide", level: "fail", text: msg("build.fit.tooWide", vars), part: closure.id, lever });
    else if (found.gap > LOOSE_MM) findings.push({ id: "wobbly", level: "warn", text: msg("build.fit.wobbly", vars), part: closure.id, lever });
    else if (joined === "push-fit" && found.gap > 0.15) findings.push({ id: "slack", level: "warn", text: msg("build.fit.slack", vars), part: closure.id });
    else findings.push({ id: "good", level: "ok", text: msg("build.fit.good", vars), part: closure.id });
    if (found.tooLong) {
      const key = closure.steps[0].kind === "lid" ? "lip" : "plug";
      findings.push({ id: "tooLong", level: "fail", text: msg("build.fit.tooLong", { ...vars, size: { mm: found.depth } }), part: closure.id, lever: { step, key, mm: Math.floor(found.depth * 5) / 10 } });
    }
  }
  for (const { a, b, overlap, gap } of contacts) {
    const [first, second] = [resolved.byId.get(a), resolved.byId.get(b)];
    if (!first || !second || first.part.hidden || second.part.hidden) continue;
    const closure = seated(resolved, a, b);
    if (closure) {
      // A closure that is too big or too long was named above. Any other shared space comes from a shape that was added.
      const found = closureGap(sittingOn(resolved, closure)!, closure);
      if ((found && (found.gap < -0.005 || found.tooLong)) || overlap <= REAL_OVERLAP_MM3) continue;
    }
    const vars = { a: name(first), b: name(second) };
    const onePiece = design.joins.some((join) => join.kind === "one-piece" && [join.a, join.b].includes(a) && [join.a, join.b].includes(b));
    if (overlap > REAL_OVERLAP_MM3 && !onePiece) findings.push({ id: "overlap", level: "fail", text: msg("build.fit.overlap", { ...vars, volume: overlap }), part: b });
    else if (onePiece && overlap <= REAL_OVERLAP_MM3 && (gap === null || gap >= 0.005)) findings.push({ id: "notOne", level: "fail", text: msg("build.fit.notOne", vars), part: b });
    else if (overlap <= REAL_OVERLAP_MM3 && gap === null) findings.push({ id: "apart", level: "ok", text: msg("build.fit.apart", vars), part: b });
    else if (overlap <= REAL_OVERLAP_MM3) findings.push({ id: "gap", level: "ok", text: msg(gap! < 0.005 ? "build.fit.touch" : "build.fit.gap", { ...vars, gap: { mm: gap! } }), part: b });
  }
  const order = { fail: 0, unknown: 1, warn: 2, ok: 3 };
  findings.sort((x, y) => order[x.level] - order[y.level]);
  const bad = findings.find((finding) => finding.level === "fail");
  return {
    verdict: bad ? "fail" : "pass", ...(bad ? { blame: "design" as const } : {}),
    headline: bad?.text ?? msg(findings.some((finding) => finding.level === "warn") ? "build.fit.passCare" : "build.fit.pass"),
    findings, notes: [], numbers: [],
  };
}
