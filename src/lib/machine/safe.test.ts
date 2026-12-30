import { describe, expect, it } from "vitest";
import { better } from "./better";
import { emptyMachine } from "./doc";
import { EXAMPLES, exampleOf } from "./examples";
import { runMachine } from "./run";
import type { Flow, Machine } from "./types";

const flows = (flow: Partial<Flow>): Machine => { const base = emptyMachine("x", "flows"); return { ...base, flow: { ...base.flow, ...flow } }; };
/** What the pressure does to the hose and to the tank when nothing gets out, each against what it may take. */
const strain = (machine: Machine) => runMachine(machine, "jam").findings.map((item) => item.used!);
const machines = [
  ...EXAMPLES.map((item) => exampleOf(item, "x")).filter((machine) => machine.kind === "flows"),
  ...([{ source: "tank" }, { source: "tank", steady: true }, { source: "pump" }, { source: "syringe" }] as const).flatMap((source) => ([{ end: "nozzle" }, { end: "cylinder" }, { end: "open", seconds: 60 }] as const).map((end) => flows({ ...source, ...end }))),
];

describe("changes to a machine that flows", () => {
  it("offers nothing for being blocked when it holds that, though its job goes badly", () => {
    let held = 0;
    for (const from of machines) for (const by of [1, 3, 10]) {
      const machine = { ...from, flow: { ...from.flow, reach: from.flow.reach * by, load: from.flow.load * by } };
      if (runMachine(machine, "jam").verdict !== "pass" || runMachine(machine, "job").verdict !== "fail") continue;
      held += 1;
      expect(better(machine, "jam")).toEqual([]);
    }
    expect(held).toBeGreaterThan(5);
  });
  it("never puts more pressure on something than it holds to get the job done", () => {
    let offered = 0;
    for (const from of machines) for (const by of [1.5, 3, 10]) for (const bar of [1, 2]) {
      const machine = { ...from, flow: { ...from.flow, reach: from.flow.reach * by, load: from.flow.load * by, seconds: from.flow.seconds * by, bar: from.flow.bar * bar, most: from.flow.most * bar } };
      const before = strain(machine);
      for (const change of better(machine, "job")) {
        offered += 1;
        for (const [k, used] of strain(change.machine).entries()) expect(used, `${machine.flow.source} ${machine.flow.end} ${change.id}`).toBeLessThanOrEqual(Math.max(1, before[k]) + 1e-6);
        expect(runMachine(change.machine, "job").verdict === "fail").toBe(!change.passes);
      }
    }
    expect(offered).toBeGreaterThan(20);
  });
  it("makes it hold being blocked without spoiling what it is for", () => {
    let offered = 0;
    for (const from of machines) for (const by of [2, 4]) {
      const machine = { ...from, flow: { ...from.flow, hoseWall: from.flow.hoseWall / by / 2, wall: from.flow.wall / by } };
      const works = (now: Machine) => { const thick = { ...now, flow: { ...now.flow, hoseWall: 50, wall: 500 } }; return runMachine(thick, "job").verdict !== "fail"; };
      for (const change of better(machine, "jam")) {
        offered += 1;
        expect(runMachine(change.machine, "jam").verdict === "pass").toBe(change.passes);
        if (works(machine)) expect(works(change.machine), change.id).toBe(true);
      }
    }
    expect(offered).toBeGreaterThan(10);
  });
});
