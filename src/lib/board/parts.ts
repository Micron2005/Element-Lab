import { partDef } from "../circuit/catalog";
import { showAmount } from "../circuit/format";
import type { Circuit, Unit } from "../circuit/types";
import type { Item, Laid } from "./netlist";

/** One line of a shopping list: the same part, with the same value and shape. */
export interface Buy { marks: string[]; items: string[]; kind: string; name: string; value: string; foot: string; off: boolean; hard: 1 | 2 | 3; helper: boolean }

/** What has to be known to buy this one: its size, and which model. */
export function valueOf(item: Item, circuit: Circuit, locale: string): string {
  if (item.need) return [showAmount(item.need.value, item.need.kind === "cap" ? "F" : "Ω", locale), item.need.volts && showAmount(item.need.volts, "V", locale)].filter(Boolean).join(", ");
  const part = item.part!;
  const def = partDef(part.kind, circuit.own);
  const plain = (key: string, unit: Unit) => (part.values[key] === undefined ? "" : showAmount(part.values[key], unit, locale));
  // The same sign for decimals as in the rest of the line.
  if (part.kind === "resistor") return [plain("ohms", "Ω"), `${new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(Number(part.options.watts ?? 0.25))} W`].join(", ");
  if (part.kind === "cap") return [plain("farads", "F"), plain("rated", "V")].filter(Boolean).join(", ");
  if (part.kind === "coil") return plain("henry", "H");
  if (part.kind === "knob") return plain("ohms", "Ω");
  return part.options.model ?? def?.sheet?.label ?? "";
}
/** Everything to buy. What is not soldered on, such as a motor, is on the list with the place its wires go. */
export function shopping(laid: Laid, circuit: Circuit, names: Map<string, string>, words: { cap: string; resistor: string }, locale: string): Buy[] {
  const list = new Map<string, Buy>();
  for (const item of laid.items) {
    if (item.foot.coils) continue;
    const kind = item.need?.kind ?? item.part!.kind;
    const name = item.need ? words[item.need.kind] : item.part!.kind.startsWith("own:") ? names.get(item.id) ?? "" : item.part!.kind;
    const value = valueOf(item, circuit, locale);
    const key = [kind, value, item.foot.id].join("|");
    const old = list.get(key);
    if (old) { old.marks.push(item.mark); old.items.push(item.id); old.helper &&= Boolean(item.need); } else list.set(key, { marks: [item.mark], items: [item.id], kind, name, value, foot: item.foot.id, off: Boolean(item.foot.off), hard: item.foot.hard, helper: Boolean(item.need) });
  }
  return [...list.values()];
}
/** Spreadsheets run what starts like a sum, so such a cell gets a quote in front. */
const cell = (text: string) => { const safe = /^[=+@\t\r-]/.test(text) && !/^-?\d+(\.\d+)?(mm)?$/.test(text) ? `'${text}` : text; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
export const table = (rows: string[][]): string => `\ufeff${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
/** Where a machine puts each part, in the columns that board makers ask for. y goes up there. */
export function placement(laid: Laid): string {
  const rows = laid.items.filter((item) => !item.foot.off && !item.foot.coils && !item.waiting).map((item) => [item.mark, `${item.place.at[0].toFixed(3)}mm`, `${(-item.place.at[1]).toFixed(3)}mm`, item.place.side === "top" ? "Top" : "Bottom", String((360 - item.place.turn) % 360)]);
  return table([["Designator", "Mid X", "Mid Y", "Layer", "Rotation"], ...rows]);
}
