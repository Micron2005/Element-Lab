import { describe, expect, it } from "vitest";
import { type Engine, runAt, sureness } from "./engine";
import type { Ring } from "./field";
import { solveFlat, type Turn, wound } from "./flat";

/**
 * Real engines and what their makers publish: turns a minute, then newton metres. Collected on 2026-12-28 from makers' sheets, or copies of
 * them. The model's constants were set on these. Where a maker gives no pressure ratio or boost, the value here is an assumption: both
 * two-stroke saw and glow engine, the kart engines, and the boost of the 2.0 diesel and the truck.
 */
type Point = [rpm: number, torque: number];
const size = (bore: number, stroke: number) => ({ bore: bore / 1000, stroke: stroke / 1000 });
const kw = (rpm: number, power: number): Point => [rpm, (power * 60000) / (2 * Math.PI * rpm)];
const p4 = { strokes: 4 as const, fuel: "petrol" as const };
const p2 = { strokes: 2 as const, fuel: "petrol" as const, cylinders: 1 };
const d = { strokes: 4 as const, fuel: "diesel" as const };

const realEngines: [name: string, engine: Engine, points: Point[]][] = [
  ["OS 46AX glow 7.5cc",{...size(22, 19.6),cylinders:1,squeeze:9,strokes:2,fuel:"glow",breathing:"simple",bestAt:12000},[kw(16000,1.21)]],
  ["Husqvarna 550 saw",{...size(43, 34.5),cylinders:1,squeeze:9,strokes:2,fuel:"petrol",breathing:"small",bestAt:7800},[[7800,3.15],kw(10200,3.0)]],
  ["Rotax 125 kart",{...size(54, 54.5),cylinders:1,squeeze:11,strokes:2,fuel:"petrol",breathing:"tuned",bestAt:9000},[[9000,21],kw(11500,22)]],
  ["Honda GX35",{...size(39, 30),cylinders:1,squeeze:8,strokes:4,fuel:"petrol",valves:2,breathing:"small",bestAt:5500},[[5500,1.6],kw(7000,1.0)]],
  ["Honda GX160",{...size(68, 45),cylinders:1,squeeze:9,strokes:4,fuel:"petrol",valves:2,breathing:"simple",bestAt:2500},[[2500,10.3],kw(3600,3.6)]],
  ["Honda GX390",{...size(88, 64),cylinders:1,squeeze:8.2,strokes:4,fuel:"petrol",valves:2,breathing:"simple",bestAt:2500},[[2500,26.5],kw(3600,8.7)]],
  ["Honda CB125F",{...size(50, 63.1),cylinders:1,squeeze:10,strokes:4,fuel:"petrol",valves:2,breathing:"good",bestAt:6000},[[6000,10.9],kw(7500,8)]],
  ["Yamaha R6",{...size(67, 42.5),cylinders:4,squeeze:13.1,strokes:4,fuel:"petrol",valves:4,breathing:"tuned",variable:true,bestAt:10500},[[10500,61.7],kw(14500,87.1)]],
  ["VW 2.0 8V",{...size(82.5, 92.8),cylinders:4,squeeze:10.5,strokes:4,fuel:"petrol",valves:2,breathing:"good",bestAt:2400},[[2400,170],kw(5200,85)]],
  ["Toyota 2ZR-FE",{...size(80.5, 88.3),cylinders:4,squeeze:10,strokes:4,fuel:"petrol",valves:4,breathing:"good",variable:true,bestAt:4400},[[4400,174],kw(6000,98),[2000,153]]],
  ["Honda F20C",{...size(87, 84),cylinders:4,squeeze:11,strokes:4,fuel:"petrol",valves:4,breathing:"tuned",variable:true,bestAt:7500},[[7500,207],kw(8300,179)]],
  ["GM LS3 V8",{...size(103.25, 92),cylinders:8,squeeze:10.7,strokes:4,fuel:"petrol",valves:2,breathing:"tuned",bestAt:4600},[[4600,575],kw(5900,321)]],
  ["Audi 2.0 turbo",{...size(82.5, 92.8),cylinders:4,squeeze:9.3,strokes:4,fuel:"petrol",valves:4,breathing:"good",variable:true,bestAt:3500,boost:120000,holdsTo:5500},[[3500,380],kw(5500,221)]],
  ["VW 2.0 TDI",{...size(81, 95.5),cylinders:4,squeeze:16.5,strokes:4,fuel:"diesel",valves:4,breathing:"good",bestAt:2100,boost:140000,holdsTo:2500},[[2100,320],kw(4000,103)]],
  ["Kubota D722 gross",{...size(67, 68),cylinders:3,squeeze:23.5,strokes:4,fuel:"diesel",valves:2,chamber:true,breathing:"good",bestAt:2600},[[2600,45.8],kw(3600,14.9)]],
  ["Volvo D13",{...size(131, 158),cylinders:6,squeeze:18.1,strokes:4,fuel:"diesel",valves:4,breathing:"good",bestAt:1200,boost:150000,holdsTo:1400},[[1200,2000],kw(1800,294)]],
  ["Trimmer 25cc 2-stroke",{...size(34, 28),...p2,squeeze:8,breathing:"small",bestAt:6500},[[6500,1.18],kw(7500,.9)]],
  ["RC-car 25cc 2-stroke",{...size(34, 28),...p2,squeeze:8.8,breathing:"good",bestAt:9000},[[9000,1.6],kw(12500,1.82)]],
  ["Kart 125cc 2-stroke",{...size(54, 54),...p2,squeeze:13,breathing:"tuned",bestAt:10400},[[10400,19.5],kw(11100,22)]],
  ["Honda GX25",{...size(35, 26),...p4,cylinders:1,squeeze:8,breathing:"small",bestAt:5000},[[5000,1.0],kw(7000,.72)]],
  ["Yamaha MX200",{...size(70, 50),...p4,cylinders:1,squeeze:8.5,breathing:"simple",bestAt:2400},[[2400,12.3],kw(3600,4.2)]],
  ["Royal Enfield 350",{...size(72, 85.8),...p4,cylinders:1,squeeze:9.5,breathing:"good",bestAt:4000},[[4000,27],kw(6100,14.87)]],
  ["Ducati V4 1.1",{...size(81, 53.5),...p4,cylinders:4,squeeze:14,valves:4,breathing:"tuned",variable:true,bestAt:11000},[[11000,120.6],kw(13500,160.4)]],
  ["Kawasaki 1.0",{...size(76, 55),...p4,cylinders:4,squeeze:13,valves:4,breathing:"tuned",bestAt:11400},[[11400,114.9],kw(13200,149.3)]],
  ["Mazda 1.5",{...size(74.5, 85.8),...p4,cylinders:4,squeeze:13,valves:4,breathing:"good",variable:true,bestAt:4500},[[4500,152],kw(7000,97)]],
  ["Volvo 2.3",{...size(96, 80),...p4,cylinders:4,squeeze:9.8,breathing:"good",bestAt:2750},[[2750,185],kw(5400,85)]],
  ["Mustang 5.0 V8",{...size(93, 92.7),...p4,cylinders:8,squeeze:12,valves:4,breathing:"tuned",variable:true,bestAt:4900},[[4900,563],kw(7150,358)]],
  ["Audi 2.5 turbo",{...size(82.5, 92.8),...p4,cylinders:5,squeeze:10,valves:4,breathing:"good",variable:true,boost:150000,bestAt:3900,holdsTo:5600},[[3900,500],kw(6300,294)]],
  ["Audi 3.0 twin-turbo diesel",{...size(83, 91.4),...d,cylinders:6,squeeze:16,valves:4,breathing:"good",boost:220000,bestAt:2100,holdsTo:2800},[[2100,650],kw(4200,230)]],
  ["Hatz diesel 460cc",{...size(88, 76),...d,cylinders:1,squeeze:20.5,breathing:"good",bestAt:2200},[[2000,23.4],kw(3600,7.3)]],
];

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

describe("engines matched to one published point", () => {
  // Set by the first point alone, the others have to come out better than without it.
  it("come closer at the other points", () => {
    const misses = { before: [] as number[], after: [] as number[] };
    for (const [, engine, points] of realEngines) {
      const [[rpm, torque], ...others] = points;
      if (!others.length) continue;
      let breathes = 1;
      for (let k = 0; k < 60; k += 1) breathes *= (torque / runAt({ ...engine, breathes }, rpm).torque) ** 0.7;
      for (const [at, is] of others) { misses.before.push(Math.abs(runAt(engine, at).torque / is - 1)); misses.after.push(Math.abs(runAt({ ...engine, breathes }, at).torque / is - 1)); }
    }
    const mean = (list: number[]) => list.reduce((sum, n) => sum + n, 0) / list.length;
    expect(mean(misses.after)).toBeLessThan(mean(misses.before));
    expect(mean(misses.after)).toBeLessThan(0.075);
    expect(Math.max(...misses.after)).toBeLessThan(0.2);
  });
});
