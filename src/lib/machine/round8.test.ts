import { describe, expect, it } from "vitest";
import { emptyMachine, newLink } from "./doc";
import { EXAMPLES, exampleOf } from "./examples";
import { runMachine, sound } from "./run";
import type { Answer, Flow, Link, LinkKind, Machine, MachineTest, Msg, Source, Specs, Work } from "./types";

const TESTS: MachineTest[] = ["job", "jam", "most"];
const made = (source: Partial<Source>, links: { [K in LinkKind]: [K, Partial<Specs[K]>] }[LinkKind][], work: Partial<Work>): Machine => {
  const base = emptyMachine("x", "moves");
  return { ...base, source: { ...base.source, ...source }, links: links.map(([kind, specs]) => ({ ...newLink(kind), ...specs }) as Link), work: { ...base.work, ...work } };
};
const flows = (flow: Partial<Flow>): Machine => { const base = emptyMachine("x", "flows"); return { ...base, flow: { ...base.flow, ...flow } }; };
const row = (answer: Answer, id: string) => answer.numbers.find((item) => item.label.key === `machine.num.${id}`);
/** Every number in a text, however deep it lies. */
function figures(text: unknown, into: number[] = []): number[] {
  if (typeof text === "number") into.push(text);
  else if (text && typeof text === "object") for (const value of Object.values(text)) figures(value, into);
  return into;
}
function kept(answer: Answer, about: string) {
  if (answer.verdict === "pass" || answer.verdict === "warn") expect(answer.findings.filter((item) => item.level === "fail").map((item) => item.id), about).toEqual([]);
  const texts: Msg[] = [answer.headline, ...answer.findings.map((item) => item.text), ...answer.numbers.map((item) => item.value), ...answer.notes];
  for (const text of texts) expect(figures(text.vars).every(Number.isFinite), `${about}: ${JSON.stringify(text)}`).toBe(true);
}

describe("M16: the test of the most it can do tells what that takes", () => {
  // Gears 15 to 45 teeth on a motor of 0.4 N·m and 300 rpm, for a job of 0.3 N·m at 60 rpm.
  const gears = made({}, [["gears", {}]], { kind: "turn", torque: 0.3, rpm: 60 });
  it("power going in is that of the most, not of the job: 0.401 N·m at 60 rpm through 94 % is 2.68 W", () => {
    const most = runMachine(gears, "most");
    const [out] = figures(most.headline.vars);
    expect(out).toBeCloseTo(0.401, 2);
    // It showed the job's 2.01 W here (0.3 N·m × 60 rpm ÷ 0.94).
    expect(figures(row(most, "powerMost")!.value.vars)[0]).toBeCloseTo((out * 60 * Math.PI) / 30 / 0.94, 1);
    expect(figures(row(most, "powerMost")!.value.vars)[0]).toBeCloseTo(2.68, 1);
    expect(row(most, "power")).toBeUndefined();
    // And what is asked of the motor: 0.401 ÷ 3 ÷ 0.94 = 0.142 N·m at 180 rpm.
    expect(figures(row(most, "inMost")!.value.vars)).toEqual(expect.arrayContaining([expect.closeTo(0.142, 2), expect.closeTo(180, 0)]));
  });
  it("a jammed wheel shows how much of its grip is used: 23 N of the 34.3 N at which it slips", () => {
    const wheel = made({ stall: 1.2, free: 200, hold: 0.4 }, [["wheel", { dia: 100, kg: 5, grip: "good" }]], { kind: "push", force: 20, speed: 0.5, travel: 1000 });
    const grip = runMachine(wheel, "jam").findings.find((item) => item.id.endsWith("grip"))!;
    // 1.2 N·m ÷ 0.05 m × 0.96 = 23 N; 0.7 × 5 kg × 9.81 = 34.3 N. It showed 0.000 beside them.
    expect(grip.used).toBeCloseTo(23.04 / 34.34, 2);
  });
  it("a flow that never empties does not pass", () => {
    // The last is one the page lets through: five litres through a 0.05 mm nozzle, which takes eleven days.
    for (const flow of [{ hole: 0.1 }, { nozzle: 0.01 }, { valve: 0.01 }, { nozzle: 0.05, liquid: 5000, gas: 5000 }]) {
      const answer = runMachine(flows(flow), "job");
      // Each of these passed, beside "Empty after = Never".
      expect(answer.verdict, JSON.stringify(flow)).toBe("fail");
      expect(answer.headline.key).toBe("machine.flow.drips");
    }
    expect(runMachine(flows({}), "job").verdict).toBe("pass");
  });
  it("when even the least is too much, the headline says for what speed and the finding says why", () => {
    const weak = made({ stall: 0.001, free: 300, hold: 0.0005 }, [["gears", {}]], { kind: "turn", torque: 0.3, rpm: 290 });
    const most = runMachine(weak, "most");
    expect(most.verdict).toBe("fail");
    expect(most.headline.key).toBe("machine.most.noneFor");
    expect(most.findings.length).toBeGreaterThan(0);
    expect(most.findings.every((item) => item.level === "fail")).toBe(true);
  });
});

describe("M3: no answer passes beside something that fails, or shows a number that is none", () => {
  it.each(EXAMPLES.map((item) => item.id))("%s, as it is and far too hard", (id) => {
    const machine = exampleOf(EXAMPLES.find((item) => item.id === id)!, id);
    for (const test of TESTS) kept(runMachine(machine, test), `${id} ${test}`);
    const hard: Machine = { ...machine, work: { ...machine.work, torque: machine.work.torque * 50, force: machine.work.force * 50, kg: machine.work.kg * 50 }, flow: { ...machine.flow, nozzle: machine.flow.nozzle / 50, load: machine.flow.load * 50 } };
    for (const test of TESTS) kept(runMachine(hard, test), `${id} hard ${test}`);
  }, 120_000);
  it("nothing to give, and nothing to move it with", () => {
    for (const flow of [{ gas: 0 }, { source: "pump" as const, lpm: 0 }, { ram: 0.1, end: "cylinder" as const }]) for (const test of TESTS) kept(runMachine(flows(flow), test), `${JSON.stringify(flow)} ${test}`);
    for (const source of [{ stall: 0 }, { free: 0 }]) for (const test of TESTS) kept(runMachine(made(source, [["gears", {}]], {}), test), `${JSON.stringify(source)} ${test}`);
  }, 120_000);
  it("the guard itself: a pass beside a failure becomes a failure, and a number that is none never a pass", () => {
    const base = runMachine(made({}, [["gears", {}]], { kind: "turn", torque: 0.1, rpm: 60 }), "job");
    expect(base.verdict).toBe("pass");
    const broken = sound({ ...base, findings: [...base.findings, { id: "x", level: "fail", used: 3, text: { key: "machine.find.noSum" } }] });
    expect(broken.verdict).toBe("fail");
    expect(broken.headline.key).toBe("machine.fails");
    const lost = sound({ ...base, findings: [{ id: "x", level: "ok", used: NaN, text: { key: "machine.find.noSum" } }] });
    expect(lost.verdict).toBe("unknown");
    expect(lost.headline.key).toBe("machine.noSum");
  });
});
