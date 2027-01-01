import { describe, expect, it } from "vitest";
import { better } from "./better";
import { emptyMachine, newLink } from "./doc";
import { EXAMPLES, exampleOf } from "./examples";
import { runMachine } from "./run";
import type { Link, Machine } from "./types";

const link = (kind: Link["kind"], specs: object) => ({ ...newLink(kind), ...specs }) as Link;
function machine(source: object, links: Link[], work: object): Machine {
  const base = emptyMachine("x", "moves");
  return { ...base, source: { ...base.source, ...source }, links, work: { ...base.work, ...work } } as Machine;
}

describe("M9-5: what is said of an offered change is what the test says when it is run again", () => {
  it("over every example at 1, 2, 5 and 20 times its load: a change that only warns is called close, and none leaves the worst share worse", () => {
    let offered = 0;
    for (const example of EXAMPLES) for (const by of [1, 2, 5, 20]) for (const test of ["job", "jam"] as const) {
      const base = exampleOf(example, example.id);
      const loaded = { ...base, work: { ...base.work, torque: base.work.torque * by, force: base.work.force * by, kg: base.work.kg * by }, flow: { ...base.flow, reach: base.flow.reach * by, seconds: base.flow.seconds * by, load: base.flow.load * by } };
      for (const change of better(loaded, test)) {
        offered += 1;
        const about = `${example.id} x${by} ${test} ${change.id}`;
        const again = runMachine(change.machine, test).verdict;
        expect(change.passes, about).toBe(again === "pass");
        expect(change.close ?? false, about).toBe(again === "warn");
        if (again !== "pass") expect(change.after, about).toBeLessThanOrEqual(change.before * (1 + 1e-9));
        if (change.id === "all") expect(change.text.key, about).toBe(again === "fail" ? "machine.change.some" : "machine.change.all");
      }
    }
    expect(offered).toBeGreaterThan(100);
  }, 120_000);
});

describe("M9-6: teeth that wear out long before the hours asked fail the job", () => {
  // Steel gears of 20 and 60 teeth, module 1.5, 12 mm wide, 200 hours wanted at 300 rpm out.
  const gears = (torque: number) => machine({ kind: "sheet", stall: 60, free: 3000, hold: 30 }, [link("gears", { z1: 20, z2: 60, module: 1.5, width: 12, of: "steel" })], { kind: "turn", torque, rpm: 300, hours: 200 });
  const wear = (torque: number) => { const answer = runMachine(gears(torque), "job"); return { answer, found: answer.findings.find((item) => JSON.stringify(item.text).includes("machine.check.wear"))! }; };
  it("with 34 N·m they last about 7.7 of the 200 hours: that is a failure, with the hours in it", () => {
    const { answer, found } = wear(34);
    expect(answer.verdict).toBe("fail");
    expect(found.level).toBe("fail");
    const told = JSON.stringify(answer.findings);
    expect(told).toContain("machine.check.wear");
    const at = /"hours":\{"n":([\d.]+)/.exec(told)!;
    expect(Number(at[1])).toBeCloseTo(7.69, 1);
  });
  it("lasting between a third and all of the hours warns, and lasting them all passes", () => {
    // Life goes with the pressing to the power 13.2, and the pressing with the root of the force: 6.6 in all.
    // From 7.69 h at 34 N·m: 200 h at 34 x (7.69 / 200)^(1/6.6) = 20.7 N·m, 200 / 3 h at 24.5 N·m and 600 h at 17.6 N·m.
    expect(wear(23).answer.verdict).toBe("warn");
    expect(wear(23).found.level).toBe("warn");
    expect(wear(26).found.level).toBe("fail");
    // Lasting the hours, but under three times them, is still close. (It said close up to 8.5 times the hours.)
    expect(wear(19).found.level).toBe("warn");
    expect(wear(17).found.level).toBe("ok");
  });
});

describe("M9-14: the note on a thin gear names the least width that it tests", () => {
  const thin = (width: number) => runMachine(machine({ kind: "sheet", stall: 2, free: 3000, hold: 1 }, [link("gears", { z1: 20, z2: 60, module: 2, width, of: "steel" })], { kind: "turn", torque: 1, rpm: 100, hours: 10 }), "job").findings.map((item) => JSON.stringify(item.text)).find((text) => text.includes("machine.check.thin"));
  it("module 2: 11 mm is thin and is told to use 12 mm; 12 mm is not thin", () => {
    expect(thin(11)).toContain('"least":{"n":12');
    expect(thin(12)).toBeUndefined();
    // 9 mm was thin before as well, and was told 12 mm; 10 mm was told nothing though the advice was 12.
    expect(thin(10)).toContain('"least":{"n":12');
  });
});

describe("M20: a flow that only drips is offered a change, tried", () => {
  // 50 mm of height through 5 m of 1 mm hose: about 0.002 mL/s, so a litre is still running after three days.
  const drips = (): Machine => { const base = emptyMachine("x", "flows"); return { ...base, flow: { ...base.flow, source: "height", height: 0.05, liquid: 1000, hole: 1, long: 5000, bends: 0, valve: 0, end: "open", seconds: 60 } } as Machine; };
  it("it fails as a drip, and there is at least one change that makes it run, each one run again", () => {
    const first = runMachine(drips(), "job");
    expect(first.verdict).toBe("fail");
    expect(first.headline.key).toBe("machine.flow.drips");
    const changes = better(drips(), "job");
    expect(changes.length).toBeGreaterThan(0);
    for (const change of changes) {
      const again = runMachine(change.machine, "job");
      expect(change.passes, change.id).toBe(again.verdict === "pass");
      if (change.passes) expect(again.headline.key).not.toBe("machine.flow.drips");
    }
    expect(changes.some((change) => runMachine(change.machine, "job").headline.key !== "machine.flow.drips")).toBe(true);
  });
});
