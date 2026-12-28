import { describe, expect, it } from "vitest";
import { better, run, suggestEngine, suggestMotor } from "./better";
import { cleanDesign, emptyDesign, ENGINE, JOB, MOTOR } from "./doc";
import { EXAMPLES } from "./examples";
import { enginePieces, motorPieces } from "./mesh";
import { type Change, type Design, type EngineDesign, type Job, type MotorDesign, type Test } from "./types";

const design = (kind: Design["kind"], parts: { motor?: Partial<MotorDesign>; engine?: Partial<EngineDesign>; job?: Partial<Job> } = {}): Design => ({ ...emptyDesign("x", kind), motor: { ...MOTOR, ...parts.motor }, engine: { ...ENGINE, ...parts.engine }, job: { ...JOB, ...parts.job } });
const kept = new Map<string, Design>();
const made = (id: string): Design => {
  if (kept.has(id)) return kept.get(id)!;
  const item = EXAMPLES.find((one) => one.id === id)!;
  const from = { ...emptyDesign(id, item.kind), job: item.job };
  const start = item.kind === "motor" ? suggestMotor(from, item.volts) : suggestEngine(from);
  kept.set(id, start);
  return start;
};
const all = (from: Design, test: Test): Change[] => { const search = better(from, test); for (;;) { const step = search.next(); if (step.done) return step.value; } };

describe("a start from nothing but a job", () => {
  it.each(EXAMPLES.map((item) => item.id))("%s does its job", { timeout: 20_000 }, (id) => {
    const start = made(id);
    const report = run(start, "job");
    expect(report.verdict).toBe("pass");
    expect(cleanDesign(start)).toEqual(start);
    const pieces = start.kind === "motor" ? motorPieces(start.motor, 0) : enginePieces(start.engine).pieces;
    for (const { mesh } of pieces) expect([...mesh.points].every(Number.isFinite) && mesh.triangles.length > 0).toBe(true);
    // Flat out on a stand nothing else may give way before the job's own speed.
    expect(run(start, "most").curve.length).toBeGreaterThan(20);
  });
  it("gives sizes a person would recognise", { timeout: 20_000 }, () => {
    expect(made("turntable").motor.out).toBeLessThan(25);
    expect(made("fan").motor.out).toBeGreaterThan(25);
    expect(made("fan").motor.out).toBeLessThan(120);
    const { engine } = made("car");
    const litres = ((Math.PI / 4) * engine.bore ** 2 * engine.stroke * engine.cylinders) / 1e6;
    expect(litres).toBeGreaterThan(0.6);
    expect(litres).toBeLessThan(1.8);
  });
});

describe("what would make it better", () => {
  const weak: [string, Design][] = [
    ["a motor with too few volts", design("motor", { motor: { volts: 6 }, job: { torque: 0.3, rpm: 1500 } })],
    ["a motor that burns", design("motor", { motor: { volts: 48, sides: 1, steel: false, turns: 60, wire: 0.4 }, job: { torque: 0.9, rpm: 900, minutes: 60 } })],
    ["a board motor", design("motor", { motor: { coils: "board", out: 60, hole: 20, magnet: "arc", magnetOut: 58, magnetHole: 24, sides: 1, thick: 3, volts: 12 }, job: { torque: 0.05, rpm: 2000 } })],
    ["an engine that is too weak", design("engine", { job: { torque: 14, rpm: 3000 } })],
    ["an engine whose rod breaks", design("engine", { engine: { rod: 5 }, job: { torque: 6, rpm: 3000 } })],
  ];
  it.each(weak)("%s: every promise holds when it is tested again", { timeout: 20_000 }, (_, from) => {
    expect(run(from, "job").verdict).toBe("fail");
    const changes = all(from, "job");
    expect(changes.length).toBeGreaterThan(0);
    expect(changes[0].passes).toBe(true);
    for (const change of changes) if (change.passes) expect(run(change.design, "job").verdict).not.toBe("fail");
  });
  it("never mends a jam by making the motor too weak for its job", { timeout: 20_000 }, () => {
    for (const id of ["fan", "winch"]) {
      const from = made(id);
      expect(run(from, "job").verdict).toBe("pass");
      const changes = all(from, "jam");
      expect(changes.length).toBeGreaterThan(0);
      for (const change of changes) expect(run(change.design, "job").verdict).toBe("pass");
    }
  });
});
