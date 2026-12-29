import { readElf } from "./elf";
import { WATCHED, type UnoProgram } from "./program";

/** Name the code is compiled under, so that its lines can be told from those of the libraries. */
export const SKETCH = "sketch.ino";

export function toProgram(linked: Uint8Array, code: string): UnoProgram {
  const { flash, symbols, lines, ram, own } = readElf(linked, SKETCH);
  const at: UnoProgram["at"] = {};
  for (const [name, symbol] of Object.entries(WATCHED)) { const where = symbols.get(symbol); if (where !== undefined) at[name] = where; }
  // Places in memory are written from 0x800000 up.
  const heap = symbols.get("__heap_start") ?? symbols.get("_end");
  if (heap !== undefined) at.heap = heap & 0xffff;
  const top = symbols.get("__brkval");
  if (top !== undefined) at.__brkval = top & 0xffff;
  return { code, flash, lines: lines.flatMap(([address, line]) => [address, line]), at, ram, own };
}
