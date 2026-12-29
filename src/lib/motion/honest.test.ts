import { describe, expect, it } from "vitest";
import { better, make, run, voltsOf } from "./better";
import { fromItem, gramsOf } from "./bought";
import { emptyDesign, startOf } from "./doc";
import { LIBRARY } from "./library";
import { easyJob } from "./size";
import type { Change, Design, Job, Test } from "./types";

const changes = (design: Design, test: Test): Change[] => { const search = better(design, test); for (;;) { const step = search.next(); if (step.done) return step.value; } };
const bought = (id: string, job: Partial<Job> = {}): Design => { const from = easyJob({ ...emptyDesign(id, "bought"), bought: fromItem(LIBRARY.find((item) => item.id === id)!) }); return { ...from, job: { ...from.job, ...job } }; };
const at = (design: Design, supply: number): Design => ({ ...design, bought: { ...design.bought, supply } });

describe("what a real part could not do", () => {
  it("every part weighs something, and the big ones weigh a lot", () => {
    for (const item of LIBRARY) expect(gramsOf(fromItem(item)), item.id).toBeGreaterThan(0);
    for (const item of LIBRARY.filter((entry) => entry.family === "car")) expect(gramsOf(fromItem(item)), item.id).toBeGreaterThan(10_000);
  });
  it.each(["mabuchi-fa-130ra-18100", "hitec-hs-422", "progressive-pa-01-6-112", "actuonix-l12-50-100-12"])("%s does not survive 100 V, and is never told to use more than it is made for", (id) => {
    const design = bought(id);
    expect(run(design, "job").verdict).not.toBe("fail");
    const high = run(at(design, 100), "job");
    expect(high.verdict).toBe("fail");
    expect(high.findings.some((item) => item.id === "over" || item.id === "volts")).toBe(true);
    const heavy = { ...design, job: { ...design.job, force: design.job.force * 6, torque: design.job.torque * 6, armKg: design.job.armKg * 6 } };
    for (const change of changes(heavy, "job")) if (change.design.kind === "bought" && change.design.bought.item === design.bought.item) expect(change.design.bought.supply, change.id).toBeLessThanOrEqual(design.bought.n.volts * 1.001);
  });
  it("more time never makes a solenoid fail", () => {
    const design = bought("sol-zho-0420s-5v");
    const used = [0.05, 0.2, 1, 5].map((within) => Math.max(...run({ ...design, job: { ...design.job, within: Math.max(within, design.job.within) } }, "job").findings.filter((item) => item.id !== "time").map((item) => item.used ?? 0)));
    expect(Math.max(...used)).toBeLessThanOrEqual(used[0] * 1.001);
  });
  it("held still, everything a brushed motor draws from its supply turns into heat, its brushes included", () => {
    const job: Job = { ...emptyDesign("x", "round").job, kind: "spin", torque: 0.02, rpm: 3000, minutes: 60 };
    const from = make({ ...startOf("x", "brushed", job), job }, "brushed", 6);
    expect(from.round.drive).toBe("brushed");
    const { numbers } = run({ ...from, round: { ...from.round, limit: 0 } }, "jam");
    const [amps, takes] = ["amps", "takes"].map((id) => (numbers.find((item) => item.label.key.endsWith(`.${id}`))!.value.vars!.n as { n: number }).n);
    expect(takes / (amps * voltsOf(from))).toBeCloseTo(1, 1);
  });
});

describe("what is offered", () => {
  it("is never something the app cannot judge", () => {
    for (const id of ["mabuchi-fa-130ra-18100", "progressive-pa-01-6-112", "sol-zho-0420s-5v"]) for (const by of [4, 40]) {
      const design = bought(id);
      const heavy = { ...design, job: { ...design.job, torque: design.job.torque * by, force: design.job.force * by } };
      for (const change of changes(heavy, "job")) expect(run(change.design, "job").verdict, `${id} ${change.id}`).not.toBe("unknown");
    }
  });
});

describe("the job it opens with", () => {
  it("a part that has to rest most of the time is given that rest", () => {
    expect(run(bought("progressive-pa-01-6-112"), "job").verdict).toBe("pass");
  });
  it("a warning is never told as good news", () => {
    for (const item of LIBRARY) {
      const report = run(bought(item.id), "jam");
      if (report.verdict === "warn") expect(report.headline.key, item.id).not.toBe("motion.head.jamHolds");
    }
  });
});
