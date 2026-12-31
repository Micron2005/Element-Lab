import { wild } from "../motion/guard";
import { runFlow } from "./flow";
import { runTrain } from "./train";
import type { Answer, Machine, MachineTest } from "./types";

/**
 * What every answer keeps to, whatever is inside the machine: no number that is none (∞, or not a number) is shown, a sum that broke
 * down is not a pass, and nothing passes beside a check that fails. Answers that keep to it come back untouched.
 */
export function sound(answer: Answer): Answer {
  let out = answer;
  if (out.numbers.some((item) => wild(item.value))) out = { ...out, numbers: out.numbers.filter((item) => !wild(item.value)) };
  const lost = out.findings.some((item) => wild(item.text) || (item.used !== undefined && !Number.isFinite(item.used)));
  if (lost || wild(out.headline)) {
    const findings = out.findings.map((item) => (wild(item.text) || (item.used !== undefined && !Number.isFinite(item.used)) ? { id: item.id, level: item.level === "fail" ? "fail" as const : "warn" as const, text: { key: "machine.find.noSum" } } : item));
    out = { ...out, findings, ...(wild(out.headline) || out.verdict !== "fail" ? { verdict: out.verdict === "fail" ? "fail" as const : "unknown" as const, headline: { key: "machine.noSum" } } : {}) };
  }
  if (out.findings.some((item) => item.level === "fail") && (out.verdict === "pass" || out.verdict === "warn")) out = { ...out, verdict: "fail", headline: { key: "machine.fails" } };
  return out;
}
export const runMachine = (machine: Machine, test: MachineTest): Answer => sound(machine.kind === "flows" ? runFlow(machine, test) : runTrain(machine, test));
