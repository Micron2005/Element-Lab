import { describe, expect, it } from "vitest";
import { better } from "./better";
import { emptyMachine, newLink } from "./doc";
import { runMachine } from "./run";
import type { Link, Machine } from "./types";

const base = emptyMachine("x", "moves");
const make = (source: Partial<Machine["source"]>, work: Partial<Machine["work"]>, links: Link[] = []): Machine => ({ ...base, source: { ...base.source, ...source }, work: { ...base.work, ...work }, links });

describe("a machine at the edge", () => {
  it("is too weak, even when the speed asked for is a hair over the top one by rounding", () => {
    const tackle = { ...newLink("tackle"), lines: 3 } as Link;
    const answer = runMachine(make({ kind: "push", push: 20, speed: 0.3, travel: 400 }, { kind: "push", force: 200, speed: 0.1, travel: 100 }, [tackle]), "job");
    expect(answer.verdict).toBe("fail");
    expect(JSON.stringify(answer)).toContain("machine.source.weak");
  });
  it("gives every link that an idea adds a name of its own", () => {
    const gears = { ...newLink("gears"), z1: 7, z2: 24, module: 1, width: 8, of: "pom" } as Link;
    const machine = make({ kind: "sheet", stall: 2, free: 600, hold: 1 }, { kind: "turn", torque: 0.3, rpm: 60 }, [gears]);
    for (const test of ["job", "jam", "most"] as const) for (const idea of better(machine, test)) {
      const ids = idea.machine.links.map((link) => link.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.filter((id) => /^(pair|limit)\d+$/.test(id))).toEqual([]);
    }
  });
});
