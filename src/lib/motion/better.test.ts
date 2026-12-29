import { describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { better, make, run } from "./better";
import { startOf } from "./doc";
import { EXAMPLES } from "./examples";
import type { Change, Design } from "./types";

const changes = (design: Design): Change[] => { const search = better(design, "job"); for (;;) { const step = search.next(); if (step.done) return step.value; } };

describe("what a change is said to do", () => {
  it.each(EXAMPLES.map((item) => item.id))("%s with three times the load", (id) => {
    const { how, volts, job } = EXAMPLES.find((item) => item.id === id)!;
    const design = make({ ...startOf(id, how, job), job }, how, volts);
    const heavy = { ...design, job: { ...design.job, torque: design.job.torque * 3 } };
    const first = run(heavy, "job").verdict;
    if (first !== "fail" && first !== "warn") return;
    for (const change of changes(heavy)) {
      const { verdict } = run(change.design, "job");
      expect(change.passes, `${change.id} ${verdict}`).toBe(verdict === "pass");
      if (first === "fail") expect(Boolean(change.close), `${change.id} ${verdict}`).toBe(verdict === "warn");
    }
    expect(en["motion.test.better.maybe"]).toBeTruthy();
  }, 60_000);
});
