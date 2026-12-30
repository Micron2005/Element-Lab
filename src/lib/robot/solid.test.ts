import { describe, expect, it } from "vitest";
import { emptyThing } from "./doc";
import { exampleOf, EXAMPLES } from "./examples";
import { placed, placeOf, robotPieces, rolled, trailBits } from "./solid";
import type { Frame } from "./types";

const low = (robot: Parameters<typeof placed>[0], frame: Frame | null, want: (id: string) => boolean) => {
  const now = placed(robot, frame, null);
  let least = Infinity;
  for (const piece of robotPieces(robot)) if (want(piece.id)) for (const { mesh: { points } } of piece.bits) {
    const { pose: { r, t }, see } = placeOf(now, piece.id);
    if (see) for (let k = 0; k < points.length; k += 6) least = Math.min(least, r[2][0] * points[k] + r[2][1] * points[k + 1] + r[2][2] * points[k + 2] + t[2]);
  }
  return least;
};

describe("robots to look at", () => {
  it.each(EXAMPLES)("%s has all its pieces, each in its place", (id) => {
    const robot = exampleOf(id, "x");
    const pieces = robotPieces(robot);
    const { parts } = placed(robot, null, null);
    expect(new Set(pieces.map((piece) => piece.id)).size).toBe(pieces.length);
    for (const piece of pieces) {
      if (!["room", "marks"].includes(piece.id) && !piece.id.startsWith("thing:") && !(robot.kind === "arm" && piece.id === "body")) expect(parts.has(piece.id), piece.id).toBe(true);
      for (const { mesh } of piece.bits) expect(mesh.points.every(Number.isFinite), piece.id).toBe(true);
      const { r } = placeOf({ parts } as ReturnType<typeof placed>, piece.id).pose;
      for (let a = 0; a < 3; a += 1) for (let b = 0; b < 3; b += 1) expect(r[a][0] * r[b][0] + r[a][1] * r[b][1] + r[a][2] * r[b][2]).toBeCloseTo(a === b ? 1 : 0, 9);
      expect(r[0][0] * (r[1][1] * r[2][2] - r[1][2] * r[2][1]) - r[0][1] * (r[1][0] * r[2][2] - r[1][2] * r[2][0]) + r[0][2] * (r[1][0] * r[2][1] - r[1][1] * r[2][0])).toBeCloseTo(1, 9);
    }
    // Before anything has run it stands on the floor: not in it, and not above it.
    if (robot.kind !== "arm") { const least = low(robot, null, (piece) => !["room", "marks"].includes(piece) && !piece.startsWith("thing:")); expect(Math.abs(least)).toBeLessThan(6); }
  });
  it("turns a wheel as far as the test did", () => {
    const frames = [0, 0.5, 1].map((t): Frame => ({ t, at: [0, 0, 0], turns: [60, -30], eyes: [], watts: 0, line: 0 }));
    expect([...rolled(frames)[2]]).toEqual([360, -180]);
    const robot = exampleOf("line", "x");
    const k = robot.wheels.findIndex((wheel) => wheel.kind === "wheel");
    // The lowest point of a wheel goes back when the robot goes ahead.
    const { r } = placed({ ...robot, world: { ...robot.world, start: { x: 1, y: 1, turn: 0 } } }, null, robot.wheels.map(() => 10)).parts.get(`wheel:${robot.wheels[k].id}`)!.pose;
    expect(-r[0][2]).toBeLessThan(0);
  });
  it("lays the way it went on top of a ramp", () => {
    const base = exampleOf("line", "x");
    const robot = { ...base, world: { ...base.world, things: [emptyThing("ramp", { x: 1, y: 1, long: 1, wide: 1, much: 10 })] } };
    const [{ mesh }] = trailBits(robot, [[0.2, 1], [1.45, 1]], 10);
    let high = 0;
    for (let k = 2; k < mesh.points.length; k += 6) high = Math.max(high, mesh.points[k]);
    expect(high).toBeCloseTo(950 * Math.tan((10 * Math.PI) / 180) + 1.6, 0);
    expect(trailBits(robot, [], 10)).toEqual([]);
  });
});
