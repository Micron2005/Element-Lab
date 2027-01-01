import type { Break } from "./engine";
import { amount, msg, type Msg } from "./types";

const UNITS: Record<string, "V" | "A" | "W" | "°C" | "N"> = { heat: "°C", watts: "W", load: "N", regulator: "W" };
export const limitAmount = (id: string, n: number) => amount(n, UNITS[id] ?? (/volts|gate|backwards|below/i.test(id) ? "V" : "A"));

/** Why a part broke, in the same words live as in the tests. */
export const brokeText = (item: Break): Msg => msg(`circuit.broke.${item.limit}`, { part: { part: item.part }, now: limitAmount(item.limit, item.now), max: limitAmount(item.limit, item.max), after: amount(item.t, "s") });
