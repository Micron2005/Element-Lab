import { describe, expect, it } from "vitest";
import { partDef } from "./catalog";
import { checkWiring } from "./check";
import { wire } from "./doc";
import { Sim } from "./engine";
import { runTest } from "./tests";
import type { Circuit } from "./types";

/** Every ground pin of a board is the same place, so it cannot matter which one a wire goes to. */
const boards = { uno: ["d9", "5v"], pico: ["gp15", "3v3"], esp32: ["io18", "3v3"] } as const;
const minuses = (kind: string) => partDef(kind)!.pins(wire("x", { p: [kind] }, []).parts[0]).filter((pin) => pin.role === "minus").map((pin) => pin.id);

describe("ground pins", { timeout: 30_000 }, () => {
  it.each(Object.keys(boards) as (keyof typeof boards)[])("%s: each one gives the same answers", (kind) => {
    const [pin, five] = boards[kind];
    const about = (gnd: string) => {
      const made = (extra: string[]): Circuit => wire("x", { p: [kind, { [pin]: "high" }], r: ["resistor", { ohms: 330 }], l: ["led"], k: ["resistor", { ohms: 10000 }] }, [`p.${pin} r.1`, "r.2 l.a", `l.k k.1 p.${gnd}`, `k.2 p.${five}`, ...extra]);
      const sim = new Sim(made([]), 0.01);
      sim.run(0.05, 20000);
      const report = runTest(made([]), "work");
      const shorted = runTest(wire("x", { p: [kind], k: ["resistor", { ohms: 100 }] }, [`p.${five} p.${gnd} k.1`]), "work");
      return { volts: [...sim.state("l")!.volts, ...sim.state("k")!.volts].map((v) => Number(v.toFixed(2))), verdict: report.verdict, ids: report.findings.map((item) => item.id), shorted: [shorted.verdict, shorted.findings.map((item) => item.id)] };
    };
    const all = minuses(kind);
    expect(all.length).toBeGreaterThan(1);
    const first = about(all[0]);
    expect(first.verdict).toBe("pass");
    expect(first.volts[1]).toBe(0);
    for (const other of all.slice(1)) expect(about(other), other).toEqual(first);
  });
  it("servo and battery meet at any of them", () => {
    const at = (gnd: string) => runTest(wire("x", { p: ["pico", { gp15: "servo", angle: 120 }], b: ["aa", { cells: "4" }], s: ["servo"] }, ["b.plus s.plus", `b.minus s.minus p.${gnd}`, "p.gp15 s.signal"]), "work");
    const first = at("gnd");
    for (const other of minuses("pico").slice(1)) expect([at(other).verdict, at(other).findings.map((item) => item.id)], other).toEqual([first.verdict, first.findings.map((item) => item.id)]);
  });
});

it("two level shifters joined to each other in a ring do not stop the test", () => {
  const ring = wire("x", { s1: ["levelsFast"], s2: ["levelsFast"], q: ["nmos"] }, ["s1.a1 s2.a1", "s1.b1 s2.b1 q.g"]);
  expect(checkWiring(ring).length).toBeGreaterThan(0);
});
