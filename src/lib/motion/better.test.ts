import { describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { better, make, run } from "./better";
import { blank } from "./bought";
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

describe("what is told is what is done", () => {
  it("at the ends of what an engine may be", () => {
    const base = make({ ...startOf("x", "engine") }, "engine", 12);
    for (const engine of [{ ...base.engine, squeeze: 24.5 }, { ...base.engine, squeeze: 5.5 }, { ...base.engine, bestAt: 1000 }]) {
      for (const change of changes({ ...base, engine, job: { ...base.job, rpm: 60000, torque: 50 } })) {
        if (/^squeeze/.test(change.id)) expect(change.text.vars?.n).toBe(change.design.engine.squeeze);
        if (change.id === "bestAt") expect(change.text.vars?.n).toMatchObject({ n: change.design.engine.bestAt });
      }
    }
  }, 60_000);
  it("an idle speed that no coil gives is not kept quiet", () => {
    const step = startOf("x", "bought");
    const sheet = { family: "step" as const, item: "", supply: 24, limit: 0, n: { volts: 3, amps: 1.5, ohms: 2, mH: 3, holdNm: 0.4, idleRpm: 9000, teeth: 200 } };
    const design = { ...step, bought: { ...blank("step"), ...sheet, n: { ...blank("step").n, ...sheet.n } } };
    expect(run(design, "job").notes.map((note) => note.key)).toContain("motion.note.idleKnown");
  });
});
