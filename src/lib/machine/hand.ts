import { cleanMix } from "../build/clean";
import type { SavedMix } from "../build/types";
import { cleanDesign } from "../motion/doc";
import type { Design, Report } from "../motion/types";
import type { Shelf } from "../shelf";
import type { Source, SourcePoint } from "./types";

/** Where another page leaves a mix or a motor for this one to pick up. */
const KEY = "elementlab.machine.sent";
export type Sent = { mix: SavedMix } | { motor: Design };
export function send(shelf: Shelf, what: Sent): boolean {
  try {
    shelf.setItem(KEY, JSON.stringify(what));
    return true;
  } catch {
    return false;
  }
}
/** What was left. It stays until it is cleared, so reading twice does no harm. */
export function peek(shelf: Shelf): Sent | null {
  try {
    const raw = JSON.parse(shelf.getItem(KEY) ?? "null") as { mix?: unknown; motor?: unknown } | null;
    const mix = raw?.mix ? cleanMix(raw.mix) : null;
    if (mix) return { mix };
    const motor = raw?.motor ? cleanDesign(raw.motor) : null;
    return motor ? { motor } : null;
  } catch {
    return null;
  }
}
export function clear(shelf: Shelf): void {
  try { shelf.removeItem(KEY); } catch { /* Storage is blocked, so there is nothing to clear. */ }
}
/** What a motor can do, taken from its report on the Motors page. Null when it does not go round and round. */
export function motorFrom(name: string, report: Report): Source["motor"] {
  if (report.along || report.curve.length < 2 || !(report.curve[report.curve.length - 1].rpm > 0)) return null;
  // A stepper has no figure for hours: it is made to stand at full current.
  const known = report.curve.some((point) => (point.hold ?? 0) > 0);
  const six = (value: number) => Number(Math.max(0, value).toPrecision(5));
  return { name: name.slice(0, 80), curve: report.curve.map((point): SourcePoint => [six(point.rpm), six(point.torque), known ? six(point.hold ?? 0) : null]) };
}
