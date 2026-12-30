import { expect } from "vitest";
import { newDesign, newPart, newStep } from "../build/doc";
import { makeSay } from "../build/format";
import { resolveDesign } from "../build/resolve";
import { buildDesign, meshOf, type Kernel } from "../build/shape";
import type { Design, Part, Step, TestReport, TestSettings } from "../build/types";
import { tr } from "../i18n";
import { askFor, judge, type Asked, type Strong } from "./judge";

const says = (["en", "es"] as const).map((locale) => makeSay((key, vars) => tr(locale, key as Parameters<typeof tr>[1], vars), locale === "es" ? "es" : "en-US", "mm"));
/** Every sentence must be real words: no missing text, no unfilled gap, no broken number. */
export function say(report: TestReport) {
  const all = [report.headline, ...report.notes, ...report.findings.map((item) => item.text), ...report.numbers.flatMap((item) => [item.label, item.value])];
  for (const one of says) for (const message of all) expect(one(message), message.key).not.toMatch(/\{\w+\}|\bbuild\.|undefined|NaN|\[object/);
}

export const step = (kind: Step["kind"], sizes: Record<string, number>, options: Record<string, string> = {}, more: Partial<Step> = {}): Step =>
  ({ ...newStep(kind, "mm", Object.fromEntries(Object.entries(sizes).map(([key, v]) => [key, String(v)])), options), ...more });
export const make = (first: Step, part: Partial<Part>, load: Partial<TestSettings["load"]>, extra: Step[] = []): Design => {
  const design = newDesign("t");
  const p = newPart("P", first, part);
  p.steps.push(...extra);
  design.parts = [p];
  design.tests.load = { ...design.tests.load, part: p.id, staysOn: false, ...load };
  return design;
};
export const ask = (k: Kernel, design: Design): Asked => {
  const resolved = resolveDesign(design);
  const target = resolved.parts[0];
  return askFor(design, target, meshOf(buildDesign(k, resolved).get(target.id)!.shape))!;
};
export const see = (k: Kernel, design: Design): { asked: Asked; strong: Strong } => { const asked = ask(k, design); return { asked, strong: judge(asked) }; };
export const droopOf = ({ asked, strong }: { asked: Asked; strong: Strong }) => Math.hypot(...strong.loadMove.map((v, i) => v * asked.force + strong.ownMove[i]));
export const bar = (more = {}) => step("bar", { length: 100, width: 20, height: 10, edge: 0, ...more });

