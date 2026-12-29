import { makeStore } from "../shelf";
import { cleanMachine } from "./doc";
import type { Machine } from "./types";

export const MACHINE_KEY = "elementlab.machine.designs";
export const MACHINE_OPEN_KEY = "elementlab.machine.open";
export const machines = makeStore<Machine>(MACHINE_KEY, MACHINE_OPEN_KEY, cleanMachine);
const MARK = "element-lab-machine";
export const toFile = (machine: Machine) => JSON.stringify({ app: MARK, v: 1, machine }, null, 1);
export function fromFile(text: string): Machine | null {
  try {
    const raw = JSON.parse(text) as { app?: unknown; machine?: unknown };
    return raw?.app === MARK ? cleanMachine(raw.machine) : null;
  } catch {
    return null;
  }
}
