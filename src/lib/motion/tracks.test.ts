import { describe, expect, it } from "vitest";
import { lapsThatFit } from "../board/coil";
import { better, run, scaled } from "./better";
import { MOTOR, startOf } from "./doc";
import { finest, fitTracks } from "./motor";

const board = (size: number, more = {}) => {
  const design = startOf("x", "motor");
  return { ...design, job: { ...design.job, torque: 0.0003, rpm: 300 }, motor: { ...scaled(MOTOR, size), shaft: 1, volts: 3.7, coils: "board" as const, ...more } };
};
describe("coils made of tracks", () => {
  it("chooses tracks that fit when a coil gets small", () => {
    const { motor } = board(0.25, { track: 0.5, space: 0.4 });
    const thin = fitTracks(motor);
    expect(thin.track).toBeLessThan(0.5);
    expect(lapsThatFit({ ...motor, ...thin })).toBeGreaterThanOrEqual(4);
    expect(fitTracks(board(1).motor)).toEqual({ track: MOTOR.track, space: MOTOR.space, copper: MOTOR.copper });
    for (const copper of [35, 70, 105]) { const way = fitTracks({ ...motor, copper }); expect(Math.min(way.track, way.space)).toBeGreaterThanOrEqual(finest(way.copper)); }
  });
  it("finds a way out of a design that cannot be made at all", () => {
    const design = board(0.25, { track: 1.2, space: 0.8 });
    expect(run(design, "job").findings[0].text.key).toBe("motion.cannot.track");
    const steps = better(design, "job");
    let now = steps.next();
    while (!now.done) now = steps.next();
    expect(now.value.length).toBeGreaterThan(0);
    for (const change of now.value.filter((item) => item.passes)) expect(run(change.design, "job").verdict).not.toBe("fail");
  });
});
