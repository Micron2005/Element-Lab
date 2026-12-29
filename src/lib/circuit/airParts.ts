import type { PartDef } from "./catalog";
import type { Running } from "./engine";

/** Things that have no wires at all: they are on the desk or somewhere in the house, and the boards reach them through the air. */
const still = (): Running => ({ stamp: () => {}, heat: () => 0, limits: () => [], read: () => ({ on: 1 }) });
export const METRES = { key: "metres", unit: "m", start: 0, min: 0, max: 200, live: true } as const;
export const WALLS = { key: "walls", unit: "×", start: 0, min: 0, max: 8, live: true } as const;
export const AIR: PartDef[] = [
  { kind: "router", group: "air", look: "router", pins: () => [], values: [{ ...METRES, start: 5 }, WALLS], options: [{ key: "internet", values: ["yes", "no"], live: true }, { key: "band", values: ["both", "five"], live: true }], run: still, inside: ["Si", "Cu"] },
  { kind: "phone", group: "air", look: "phone", pins: () => [], values: [{ ...METRES, start: 1 }, WALLS], options: [], run: still, inside: ["Li", "Si"] },
];
