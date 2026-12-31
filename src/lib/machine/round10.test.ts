import { describe, expect, it } from "vitest";
import { emptyMachine, newLink } from "./doc";
import { runMachine } from "./run";
import { BELT } from "./stock";
import type { Link, Machine } from "./types";

const link = (kind: Link["kind"], specs: object) => ({ ...newLink(kind), ...specs }) as Link;
function machine(source: object, links: Link[], work: object): Machine {
  const base = emptyMachine("x", "moves");
  return { ...base, source: { ...base.source, ...source }, links, work: { ...base.work, ...work } } as Machine;
}
/** The reviewer's sprayer: a 1 mm nozzle on 2 m of 4 mm hose with a 1 mm wall, from a tank. */
const sprayer = (specs: object): Machine => {
  const base = emptyMachine("x", "flows");
  return { ...base, flow: { ...base.flow, source: "tank", steady: true, hole: 4, long: 2000, bends: 2, valve: 0, end: "nozzle", nozzle: 1, straight: 2, hose: "pu", hoseWall: 1, inner: 80, wall: 3, ...specs } } as Machine;
};
const reachAt = (specs: object, bar: number) => runMachine(sprayer({ ...specs, bar }), "job").need?.torque ?? 0;

describe("M10-4: the most a jet reaches is its farthest at any pressure that is safe", () => {
  it("a 1 mm nozzle reaches 5.6 m at 3 bar and 4.1 m at the hose's 8 bar: the answer is the farthest, and the pressure it is at", () => {
    // What the job test gives, pressure by pressure: 5.34 m at 2 bar, 5.63 m at 3 bar, 5.29 m at 4, 4.65 m at 6, 4.14 m at 8.
    expect(reachAt({}, 3)).toBeCloseTo(5.63, 1);
    expect(reachAt({}, 8)).toBeCloseTo(4.14, 1);
    const most = runMachine(sprayer({ bar: 2 }), "most");
    expect(most.headline.key).toBe("machine.flow.most.nozzleBest");
    const vars = most.headline.vars as unknown as Record<string, { n: number }>;
    const [best, reach, safe] = [vars.best.n, vars.reach.n, vars.bar.n];
    // It said: "safe up to 8 bar. Then it reaches 4.14 m".
    expect(safe).toBeCloseTo(8, 0);
    expect(best).toBeGreaterThan(2);
    expect(best).toBeLessThan(3.5);
    for (const bar of [1, 2, 3, 4, 6, 8]) expect(reach, `at ${bar} bar`).toBeGreaterThanOrEqual(reachAt({}, bar) - 0.005);
    // And it is what the job test gives at that very pressure.
    expect(reachAt({}, best)).toBeCloseTo(reach, 2);
    // The same answer whatever pressure the tank happens to be filled to.
    expect((runMachine(sprayer({ bar: 6 }), "most").headline.vars as typeof vars).best.n).toBeCloseTo(best, 3);
  });
  it("where more pressure still adds reach up to the safe one, the answer is as before", () => {
    // A 3 mm nozzle on a wide hose with a thin wall: safe to under 2 bar, and the jet is still gaining there.
    const specs = { nozzle: 3, hole: 10, hoseWall: 0.2 };
    const most = runMachine(sprayer({ ...specs, bar: 1 }), "most");
    const vars = most.headline.vars as unknown as Record<string, { n: number }>;
    expect(vars.bar.n).toBeLessThan(2);
    expect(most.headline.key).toBe("machine.flow.most.nozzle");
    expect(vars.reach.n).toBeCloseTo(reachAt(specs, vars.bar.n), 2);
    expect(vars.reach.n).toBeGreaterThan(reachAt(specs, vars.bar.n * 0.7));
  });
});

describe("M10-11: the fewest teeth a belt's pulley may have go by the belt", () => {
  const sharp = (type: string, z1: number) => {
    const answer = runMachine(machine({ kind: "sheet", stall: 1, free: 600, hold: 1 }, [link("belt", { type, z1, z2: z1 * 2, width: 15, centre: 200 })], { torque: 0.05, rpm: 60 }), "job");
    const found = JSON.stringify(answer).match(/"machine\.check\.sharp","vars":\{"z":(\d+),"least":(\d+)\}/);
    return found ? Number(found[2]) : 0;
  };
  it("Gates' least: 12 grooves for 2 mm GT2, 16 for 3 mm GT2, 14 for 5 mm HTD, 22 for 8 mm HTD (it was 12 for all)", () => {
    expect([BELT.gt2.least, BELT.gt3.least, BELT.htd5.least, BELT.htd8.least]).toEqual([12, 16, 14, 22]);
    // An 8 mm belt on 14 teeth is a pulley 36 mm across where 56 mm is the least: it passed.
    expect(sharp("htd8", 14)).toBe(22);
    expect(sharp("htd8", 21)).toBe(22);
    expect(sharp("htd8", 22)).toBe(0);
    expect(sharp("htd5", 12)).toBe(14);
    expect(sharp("htd5", 14)).toBe(0);
    expect(sharp("gt3", 14)).toBe(16);
    expect(sharp("gt3", 16)).toBe(0);
    expect(sharp("gt2", 11)).toBe(12);
    expect(sharp("gt2", 12)).toBe(0);
  });
});
