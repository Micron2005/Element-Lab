import type { Finding, Msg, Report } from "./types";

const m = (key: string, vars?: Msg["vars"]): Msg => ({ key: `motion.${key}`, vars });
/** Reasons that have a short sentence of their own for a headline. */
const WHY = new Set(["limit", "volts", "start", "heat", "magnets", "flies", "wall", "rod", "piston", "knock", "cold", "cool", "force", "slow", "reach", "time", "often", "locks", "teeth", "full", "return", "over", "strain", "duty", "burst", "bend", "warmWire", "tooFast", "always"]);

/** A number in a text that is none: not a number, or without end. */
export function wild(text: Msg | undefined): boolean {
  if (!text?.vars) return false;
  return Object.values(text.vars).some((value) => {
    if (typeof value === "number") return !Number.isFinite(value);
    if (value && typeof value === "object") return "key" in value ? wild(value as Msg) : "n" in value && typeof value.n === "number" && !Number.isFinite(value.n);
    return false;
  });
}
const worstOf = (findings: Finding[]) => [...findings].sort((x, y) => (y.used ?? 0) - (x.used ?? 0))[0];
/** The headline for something that fails: its short reason, or else the finding in its own words. */
export const failHead = (finding: Finding): Msg => (WHY.has(finding.id) ? m("head.fails", { why: m(`why.${finding.id}`) }) : finding.id === "made" ? m("head.cannot") : m("head.failsBecause", { why: finding.text }));

/**
 * What every result has to keep to, whatever part and test it came from:
 * it never says pass or "close" beside a finding that fails, and no text shows a number that is not one.
 * Results that keep to it come back untouched.
 */
export function guard(report: Report): Report {
  let out = report;
  // A number that could not be worked out is left out, never shown as ∞ or NaN.
  const off = (range: [number, number] | undefined) => !!range && !range.every(Number.isFinite);
  if (out.numbers.some((item) => wild(item.value) || off(item.range))) out = { ...out, numbers: out.numbers.filter((item) => !wild(item.value)).map((item) => (off(item.range) ? { label: item.label, value: item.value } : item)) };
  const lost = out.findings.filter((item) => wild(item.text));
  if (lost.length || wild(out.headline)) {
    // The sum behind a finding broke down. That is not a pass: say that it could not be worked out.
    const findings = out.findings.map((item): Finding => (wild(item.text) ? { id: item.id, level: item.level === "fail" ? "fail" : "warn", text: m("find.noSum") } : item));
    out = { ...out, findings, ...(wild(out.headline) || out.verdict === "pass" ? { verdict: out.verdict === "fail" ? "fail" : "unknown", headline: m("head.noSum") } : {}) };
  }
  // A range the wrong way round is no range, and neither is one that leaves out its own number.
  const turned = ({ value, range }: Report["numbers"][number]) => { const n = (value.vars?.n as { n?: number } | undefined)?.n; return !!range && (range[0] > range[1] || (typeof n === "number" && (n < range[0] * 0.999 || n > range[1] * 1.001))); };
  if (out.numbers.some(turned)) out = { ...out, numbers: out.numbers.map((item) => (turned(item) ? { label: item.label, value: item.value } : item)) };
  // More useful work than power taken cannot be: whatever sums gave it, nothing passes on them.
  const useful = out.numbers.find((item) => item.label.key === "motion.num.useful");
  if (((useful?.value.vars?.n as { n?: number } | undefined)?.n ?? 0) > 100.5) {
    out = { ...out, numbers: out.numbers.filter((item) => !["motion.num.useful", "motion.num.takes", "motion.num.supply"].includes(item.label.key)), findings: [...out.findings, { id: "sums", level: "fail", used: 9, text: m("find.overUnity") }] };
  }
  const failed = out.findings.filter((item) => item.level === "fail");
  if (failed.length && (out.verdict === "pass" || out.verdict === "warn")) out = { ...out, verdict: "fail", headline: failHead(worstOf(failed)) };
  return out;
}
