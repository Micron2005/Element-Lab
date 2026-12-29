import { TEXTS } from "../air/room";
import { partDef } from "./catalog";
import type { Circuit, CircuitPart, OwnPart, TestSettings } from "./types";

let count = 0;
export const newId = (): string => `${Date.now().toString(36)}${(count += 1).toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export const startTests = (): TestSettings => ({ burn: { jam: true }, battery: { hoursPerDay: 1 } });
export const emptyCircuit = (name: string): Circuit => ({ v: 1, id: newId(), name, parts: [], wires: [], own: [], tests: startTests() });

export function makePart(kind: string, own: readonly OwnPart[] = [], more: Partial<CircuitPart> = {}): CircuitPart {
  const def = partDef(kind, own);
  return {
    id: newId(), kind, name: "", at: [0, 0], turn: 0, ...more,
    values: { ...Object.fromEntries((def?.values ?? []).map((item) => [item.key, item.start])), ...more.values },
    options: { ...Object.fromEntries((def?.options ?? []).map((item) => [item.key, item.values[0]])), ...more.options },
  };
}

type Spec = [kind: string, values?: Record<string, number | string>, at?: [number, number], turn?: CircuitPart["turn"]];
/** A circuit from short notes: parts by name, and lists of pins that are joined. */
export function wire(name: string, parts: Record<string, Spec>, nets: string[], own: OwnPart[] = []): Circuit {
  return {
    ...emptyCircuit(name), own,
    parts: Object.entries(parts).map(([id, [kind, set = {}, at = [0, 0], turn = 0]]) => {
      const numbers = Object.entries(set).filter((item): item is [string, number] => typeof item[1] === "number");
      const words = Object.entries(set).filter((item): item is [string, string] => typeof item[1] === "string");
      const written = (key: string) => TEXTS[kind]?.some((item) => item.key === key) ?? false;
      const texts = words.filter(([key]) => written(key));
      return makePart(kind, own, { id, at: [at[0], at[1]], turn, values: Object.fromEntries(numbers), options: Object.fromEntries(words.filter(([key]) => !written(key))), ...(texts.length ? { texts: Object.fromEntries(texts) } : {}) });
    }),
    wires: nets.flatMap((net, n) => net.split(" ").slice(1).map((b, k, all) => ({ id: `w${n}-${k}`, a: k ? all[k - 1] : net.split(" ")[0], b }))),
  };
}
