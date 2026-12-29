import type { Link, LinkKind, Source, SourceKind, Work } from "./types";

/** Sizes that mean something of their own on one part. The others share one name, such as "Width". */
const OWN = new Set(["gears.z1", "gears.z2", "worm.starts", "worm.z2", "worm.dia", "shaft.dia", "shaft.bore", "shaft.long", "shaft.out", "limiter.slips", "rack.z1", "screw.dia", "screw.lead", "screw.long", "drum.dia", "wheel.dia", "wheel.kg", "crank.arm", "crank.rod", "arm.long", "lever.near", "lever.far", "tackle.lines"]);
const HINTS = new Set(["module", "worm.starts", "shaft.bore", "shaft.out"]);
/** The words for one size of one part. */
export function labelOf(kind: LinkKind, key: string): { label: string; hint?: string } {
  const own = `${(kind === "belt" || kind === "chain") && (key === "z1" || key === "z2") ? "gears" : kind}.${key}`;
  const name = OWN.has(own) ? own : key;
  return { label: `machine.f.${name}`, ...(HINTS.has(name) ? { hint: `machine.f.${name}.hint` } : {}) };
}
/** The words for the choices of one size, such as every kind of belt. */
export function choiceOf(kind: LinkKind, key: string, value: string): string {
  const list = key === "of" || key === "nut" ? "stock" : key === "line" ? "rope" : key === "type" ? kind : key;
  return `machine.${list}.${value}`;
}
export const keysOf = (link: Link) => Object.keys(link).filter((key) => key !== "id" && key !== "kind");
type SourceKey = Exclude<keyof Source, "kind" | "motor">;
export const SOURCE_FIELDS: Record<SourceKind, SourceKey[]> = {
  motor: [], sheet: ["stall", "free", "hold"], crank: ["handle", "hand", "turns"], push: ["push", "speed", "travel"], spring: ["rate", "from", "to"], cylinder: ["bore", "bar", "flow", "travel"], weight: ["kg", "travel"],
};
export const SOURCE_HINTS = new Set<SourceKey>(["hold", "hand", "push", "flow"]);
type WorkKey = Exclude<keyof Work, "kind" | "hits">;
export const WORK_FIELDS: Record<Work["kind"], WorkKey[]> = { turn: ["torque", "rpm"], push: ["force", "speed", "travel"], lift: ["kg", "speed", "travel"] };
