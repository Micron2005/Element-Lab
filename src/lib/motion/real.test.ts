import { describe, expect, it } from "vitest";
import { runAt, sureness } from "./engine";
import type { Ring } from "./field";
import { solveFlat, type Turn, wound } from "./flat";
import { realEngines } from "./realEngines";

describe("engines that exist", () => {
  it.each(realEngines)("%s gives what its maker says, within what the app promises", (_, engine, points) => {
    for (const [rpm, torque] of points) expect(Math.abs(runAt(engine, rpm).torque / torque - 1), `${rpm}`).toBeLessThanOrEqual(sureness(engine).off);
  });
  it("is within 15 % for nearly all four-stroke petrol engines", () => {
    const misses = realEngines.filter(([, engine]) => engine.strokes === 4 && engine.fuel === "petrol").flatMap(([, engine, points]) => points.map(([rpm, torque]) => Math.abs(runAt(engine, rpm).torque / torque - 1)));
    expect(misses.length).toBeGreaterThan(35);
    expect(misses.filter((miss) => miss > 0.15).length).toBeLessThanOrEqual(2);
  });
  it("uses about as much fuel as published", () => {
    const grams = (name: string, rpm: number) => { const at = runAt(realEngines.find((row) => row[0] === name)![1], rpm); return (at.fuel * 3.6e9) / at.watts; };
    // Published at part load, where every engine is a little thirstier.
    expect(grams("Honda GX160", 3600) / 357).toBeGreaterThan(0.8);
    expect(grams("Honda GX160", 3600) / 357).toBeLessThan(1.15);
    expect(grams("Husqvarna 550 saw", 10200) / 432).toBeGreaterThan(0.7);
    expect(grams("Kubota D722 gross", 2000) / 252).toBeGreaterThan(0.75);
    expect(grams("Kubota D722 gross", 2000) / 252).toBeLessThan(1.25);
  });
});

const mm = 1e-3;
const both = (magnet: Ring["magnet"], poles: number, br: number, thick: number, gap: number): Ring[] => [
  { magnet, poles, br, thick: thick * mm, face: 0, towards: 1, steel: true },
  { magnet, poles, br, thick: thick * mm, face: gap * mm, towards: -1, steel: true },
];
const solve = (rings: Ring[], { turns, each }: { turns: Turn[]; each: number }, coils: number) => {
  const result = solveFlat({ rings, winding: { turns, coils, phases: 3, area: 1e-6, parallel: 1 } });
  return { ke: result.ke * each, top: result.top * each };
};
const speed = (rpm: number) => (rpm * 2 * Math.PI) / 60;

/** Three generators without iron in their coils, measured on a bench. Nothing was adjusted to them. */
describe("flat machines that were measured", () => {
  it("Durham, 12 round coils: 11.03 V in each coil at 100 turns a minute", () => {
    const coil = wound({ shape: "round", across: 75 * mm, at: 178.25 * mm }, { turns: 276, width: 22.5 * mm, thick: 14 * mm, middle: 13 * mm });
    const { ke } = solve(both({ shape: "disc", across: 60 * mm, at: 178.25 * mm }, 16, 1.2, 8, 26), coil, 12);
    expect(Math.abs(((ke / 4) * speed(100)) / Math.SQRT2 / 11.03 - 1)).toBeLessThan(0.15);
  });
  it("Brunel, 12 wedge coils: 36.3 V at the top in each phase at 375 turns a minute", () => {
    const coil = wound({ shape: "wedge", inner: 48 * mm, outer: 110 * mm, span: Math.PI / 6 }, { turns: 60, width: 10 * mm, thick: 10 * mm, middle: 5.5 * mm });
    const { top } = solve(both({ shape: "arc", inner: 58 * mm, outer: 100 * mm, span: Math.PI / 9 }, 16, 1.21, 5, 11), coil, 12);
    expect(Math.abs((top * speed(375)) / 36.3 - 1)).toBeLessThan(0.15);
  });
  it("Cracow, 21 coils and 28 poles: 61.8 V in each phase at 206 turns a minute", () => {
    const coil = wound({ shape: "box", long: 100 * mm, wide: 80 * mm, at: 290 * mm, round: 30 * mm }, { turns: 140, width: 30 * mm, thick: 20 * mm, middle: 13 * mm });
    const { ke } = solve(both({ shape: "block", long: 40 * mm, wide: 18 * mm, at: 290 * mm }, 28, 1.2, 10, 26), coil, 21);
    expect(Math.abs((ke * speed(206)) / Math.SQRT2 / 61.8 - 1)).toBeLessThan(0.15);
  });
});
