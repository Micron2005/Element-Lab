import type { Report } from "./types";

type Row = Report["numbers"][number];
/** Copper wire is drawn to within a few per cent, and nobody winds a coil exactly alike. */
const WIRE = 0.1;
const wide = (n: number, off: number): [number, number] => [n * (1 - off), n * (1 + off)];
/** Of what falls when force grows: speed for its volts, amps for its force. */
const under = (n: number, off: number): [number, number] => [n / (1 + off), n / (1 - Math.min(0.9, off))];
const warm = (n: number, off: number): [number, number] => [25 + (n - 25) * (1 - off), 25 + (n - 25) * (1 + off)];
const FORCE = new Set(["peak", "holding", "stall", "lasting", "lastingAt", "mostUnder", "gives", "weakest", "stuck", "stallE", "power", "fuel", "gapTesla", "tesla"]);
const HEAT = new Set(["second", "minute", "hour", "end"]);
const LIGHT = new Set(["top", "supply", "tank"]);
/** Fields in air: none is stronger than the magnet that makes it (see `magnet`). */
const FIELD = new Set(["tesla", "peak", "gapTesla"]);
/** Between what a real one will be, next to each number that is worked out and not asked. `magnet` is the strength of its magnets, in tesla. */
export function ranged(rows: Row[], sure: { off: number; heat: number; ohms?: boolean; magnet?: number }): Row[] {
  const n = (id: string) => { const row = rows.find((item) => item.label.key === `motion.num.${id}`); return (row?.value.vars?.n as { n: number } | undefined)?.n; };
  const { off, heat } = sure;
  const wire = sure.ohms ? 0.03 : WIRE;
  return rows.map((row) => {
    const id = row.label.key.replace("motion.num.", "");
    const amount = row.value.vars?.n;
    const value = typeof amount === "object" && "u" in amount ? amount.n : undefined;
    // A row that brings its own range keeps it.
    if (value === undefined || !Number.isFinite(value) || value <= 0 || row.range) return row;
    // Of the watts it takes, the useful ones are fixed by the job. The rest are lost in the wire, with the square of the amps.
    const useful = n("useful");
    const lost = (by: number) => { const good = (value * (useful ?? 0)) / 100; return good + (value - good) * by; };
    const range = FORCE.has(id) ? wide(value, off) : HEAT.has(id) ? (value > 25.5 ? warm(value, heat) : null) : LIGHT.has(id) ? under(value, off)
      : id === "takes" && useful !== undefined ? [lost((1 + off) ** -2), lost((1 - Math.min(0.9, off)) ** -2)] : id === "useful" ? [Math.min(value, 100 / (1 + (100 / value - 1) * (1 - Math.min(0.9, off)) ** -2)), 100 / (1 + (100 / value - 1) * (1 + off) ** -2)]
      : ["ohms", "ohmsAll", "amps", "amps1", "takes", "takesOn", "average"].includes(id) ? wide(value, wire) : id === "there" || id === "free" ? [value / Math.sqrt(1 + off), value / Math.sqrt(1 - Math.min(0.9, off))]
      : id === "weight" || id === "weightAll" || id === "moving" ? wide(value, 0.1) : null;
    // The doubt is about the force; the field can only be as strong as the magnet itself (N42: 1.3 T), however far off the sums are.
    if (range && sure.magnet && FIELD.has(id)) range[1] = Math.max(value, Math.min(range[1], sure.magnet));
    return range ? { ...row, range: range as [number, number] } : row;
  });
}
