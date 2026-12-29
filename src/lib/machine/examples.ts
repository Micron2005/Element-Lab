import { emptyMachine, newLink } from "./doc";
import type { Flow, Link, LinkKind, Machine, Source, Specs, Work } from "./types";

type Part = { [K in LinkKind]: [K, Partial<Specs[K]>] }[LinkKind];
export interface Example { id: string; kind: Machine["kind"]; source?: Partial<Source>; links?: Part[]; work?: Partial<Work>; flow?: Partial<Flow> }
/** Everyday machines, sized so that each one works. Names and copy: machine.example.<id>. */
export const EXAMPLES: Example[] = [
  { id: "winch", kind: "moves", source: { kind: "sheet", stall: 2.4, free: 3000, hold: 0.8 }, links: [["worm", { starts: 1, z2: 40, module: 1.5, dia: 22, width: 14, of: "brass" }], ["shaft", { dia: 12, long: 60, bearing: "6001" }], ["drum", { dia: 40, rope: 2 }]], work: { kind: "lift", kg: 30, speed: 0.08, travel: 2000, minutes: 1, hours: 50 } },
  { id: "crane", kind: "moves", source: { kind: "crank", handle: 200, hand: 50, turns: 40 }, links: [["gears", { z1: 15, z2: 60, module: 2, width: 16, of: "steel" }], ["drum", { dia: 80, rope: 4 }], ["tackle", { lines: 2, balls: true, rope: 4, line: "steel" }]], work: { kind: "lift", kg: 100, speed: 0.01, travel: 1500, minutes: 5, hours: 20 } },
  { id: "slide", kind: "moves", source: { kind: "sheet", stall: 0.45, free: 1200, hold: 0.3 }, links: [["belt", { z1: 20, z2: 40, centre: 90 }], ["screw", { dia: 8, lead: 8, long: 300 }]], work: { kind: "push", force: 60, speed: 0.03, travel: 250, hours: 500 } },
  { id: "clamp", kind: "moves", source: { kind: "push", push: 80, speed: 0.2, travel: 90 }, links: [["lever", { near: 150, far: 15, wide: 6, tall: 20, of: "steel" }]], work: { kind: "push", force: 600, speed: 0.01, travel: 5, hours: 10 } },
  { id: "rover", kind: "moves", source: { kind: "sheet", stall: 0.23, free: 8000, hold: 0.04 }, links: [["gears", { z1: 14, z2: 56, module: 0.5, width: 5, of: "steel" }], ["gears", { z1: 14, z2: 56, module: 0.8, width: 8, of: "steel" }], ["shaft", { dia: 6, long: 30, out: 15, bearing: "626" }], ["wheel", { dia: 90, kg: 2, grip: "good" }]], work: { kind: "push", force: 5, speed: 1, travel: 10000, hits: "bumps", hours: 200 } },
  { id: "bike", kind: "moves", source: { kind: "crank", handle: 170, hand: 90, turns: 70 }, links: [["chain", { type: "c40", z1: 38, z2: 19, centre: 430 }], ["wheel", { dia: 680, kg: 55, grip: "good" }]], work: { kind: "push", force: 12, speed: 4.5, travel: 100000, hits: "bumps", hours: 2000 } },
  { id: "saw", kind: "moves", source: { kind: "sheet", stall: 1.4, free: 3000, hold: 0.45 }, links: [["belt", { type: "gt3", z1: 20, z2: 100, width: 9, centre: 160 }], ["crank", { arm: 20, rod: 90, wide: 6, tall: 14, of: "aluminium" }]], work: { kind: "push", force: 60, speed: 0.9, travel: 40, hits: "bumps", hours: 300 } },
  { id: "spring", kind: "moves", source: { kind: "spring", rate: 1.2, from: 45, to: 15 }, links: [["lever", { near: 30, far: 60, wide: 5, tall: 10, of: "aluminium" }]], work: { kind: "push", force: 6, speed: 0.5, travel: 50, hours: 5 } },
  { id: "sprayer", kind: "flows", flow: { source: "tank", liquid: 700, gas: 600, bar: 2.5, inner: 90, wall: 4, of: "pom", hole: 6, long: 600, hoseWall: 2, valve: 4, nozzle: 1.5, straight: 3, reach: 4, seconds: 15 } },
  { id: "pump", kind: "flows", flow: { source: "pump", most: 2, lpm: 8, liquid: 20000, hole: 8, long: 2000, hoseWall: 2, valve: 0, nozzle: 3, straight: 6, reach: 3 } },
  { id: "arm", kind: "flows", flow: { source: "syringe", bore: 16, push: 60, stroke: 80, hole: 4, long: 800, bends: 1, hoseWall: 1, hose: "pu", valve: 0, end: "cylinder", ram: 20, load: 60, way: 45 } },
  { id: "tower", kind: "flows", flow: { source: "height", height: 6, liquid: 100000, hole: 16, long: 12000, bends: 4, hoseWall: 3, valve: 14, end: "open", seconds: 60 } },
];
export function exampleOf(item: Example, name: string): Machine {
  const base = emptyMachine(name, item.kind);
  return { ...base, source: { ...base.source, ...item.source }, links: (item.links ?? []).map(([kind, specs]) => ({ ...newLink(kind), ...specs }) as Link), work: { ...base.work, ...item.work }, flow: { ...base.flow, ...item.flow } };
}
