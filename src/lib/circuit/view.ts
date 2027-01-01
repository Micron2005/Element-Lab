import { partDef } from "./catalog";
import { fits, LIMITS } from "./clean";
import type { PartState } from "./engine";
import { runsCode } from "./graph";
import { freeSpot } from "./layout";
import { findNets } from "./nets";
import type { Circuit, CircuitPart, TestReport } from "./types";

const pick = (part: CircuitPart, circuit: Circuit, live: boolean) => {
  const def = partDef(part.kind, circuit.own);
  const keep = (set: Record<string, unknown>, liveKeys: string[]) => Object.entries(set).filter(([key]) => liveKeys.includes(key) === live).sort(([a], [b]) => (a < b ? -1 : 1));
  // What a board's pins do is changed while it runs, just as code would.
  const options = [...(def?.options.filter((item) => item.live).map((item) => item.key) ?? []), ...(def?.group === "board" ? def.pins(part).map((pin) => pin.id) : [])];
  return [part.id, part.kind, keep(part.values, def?.values.filter((item) => item.live).map((item) => item.key) ?? []), keep(part.options, options), ...(live ? [...(part.texts ? [part.texts] : []), ...(part.written ? ["written"] : [])] : runsCode(part) ? [part.code ?? ""] : [])];
};
/** Everything that makes it a different circuit, so it has to start again. Turning a knob or moving a part does not. */
export const buildKey = (circuit: Circuit): string => JSON.stringify([circuit.parts.map((part) => pick(part, circuit, false)), circuit.wires.map(({ a, b }) => [a, b]), circuit.own]);
/** Everything a test depends on: not names, places or how it is drawn. */
export const testKey = (circuit: Circuit): string => JSON.stringify([buildKey(circuit), circuit.parts.map((part) => pick(part, circuit, true)), circuit.tests]);

/** What stands under "What would fix it": the fixes, that they are being looked for, that time ran out, that there is none, or nothing at all. A result that passes has nothing wrong with it, so there only fixes that were found are worth a line. */
export function fixNote(verdict: TestReport["verdict"], fixes: readonly unknown[] | null, ranOut: boolean): "list" | "looking" | "ranOut" | "nofix" | null {
  if (fixes?.length) return "list";
  if (verdict === "pass") return null;
  return !fixes ? "looking" : ranOut ? "ranOut" : "nofix";
}

/** The line above the list of fixes: that each was tried, or, when none of them puts everything right alone, that more than one change is needed. */
export const fixHint = (fixes: readonly { leaves?: readonly unknown[] }[]): "checked" | "partly" => (fixes.some((fix) => !fix.leaves?.length) ? "checked" : "partly");

/** Takes over what a fix changed, but keeps names and places as they are now. */
export function takeFix(now: Circuit, fixed: Circuit): Circuit {
  if (!fits(fixed)) return now;
  const old = new Map(now.parts.map((part) => [part.id, part]));
  let next: Circuit = { ...fixed, id: now.id, name: now.name, parts: fixed.parts.map((part) => { const was = old.get(part.id); return was ? { ...part, name: was.name, at: was.at, turn: was.turn, ...(was.code === undefined ? {} : { code: was.code }) } : part; }) };
  for (const part of next.parts) if (!old.has(part.id)) {
    const at = freeSpot(next, part, part.at);
    next = { ...next, parts: next.parts.map((item) => (item.id === part.id ? { ...item, at } : item)) };
  }
  return next;
}
/** The circuit as it is on the desk: a board does what was last put on it, not what is being typed. */
export const asLoaded = (circuit: Circuit, loaded: ReadonlyMap<string, string>): Circuit => (circuit.parts.some(runsCode) ? { ...circuit, parts: circuit.parts.map((part) => (runsCode(part) ? { ...part, code: loaded.get(part.id), ...(!loaded.has(part.id) && (part.code ?? "").trim() ? { written: true } : {}) } : part)) } : circuit);
export const hasRoom = (circuit: Circuit) => circuit.parts.length < LIMITS.parts;

export type Tone = "plus" | "minus" | number;
/** The colour of each wire: red for a plus side, grey for a minus side, and one colour for each other net. */
export function wireTones(circuit: Circuit): Map<string, Tone> {
  const { of } = findNets(circuit);
  const tone = new Map<number, Tone>();
  const claim = (part: CircuitPart, pin: string | undefined, as: Tone) => { const net = pin === undefined ? undefined : of.get(`${part.id}.${pin}`); if (net !== undefined && tone.get(net) !== "minus") tone.set(net, as); };
  for (const part of circuit.parts) {
    const def = partDef(part.kind, circuit.own);
    claim(part, def?.minus, "minus");
    if (def?.group === "board") for (const pin of def.pins(part)) if (pin.role === "minus") claim(part, pin.id, "minus");
  }
  for (const part of circuit.parts) claim(part, partDef(part.kind, circuit.own)?.plus, "plus");
  let next = 0;
  return new Map(circuit.wires.map((wire) => {
    const net = of.get(wire.a)!;
    if (!tone.has(net)) tone.set(net, next++);
    return [wire.id, tone.get(net)!];
  }));
}

export interface WireFlow {
  volts: number;
  /** From end a to end b. */
  amps: number;
}
/** What flows in each wire. Where wires make a loop, one of them is spare and carries nothing. */
export function wireFlows(circuit: Circuit, parts: Record<string, PartState>): Map<string, WireFlow> {
  const flows = new Map<string, WireFlow>();
  const pins = new Map<string, { volts: number; amps: number }>();
  for (const part of circuit.parts) {
    const state = parts[part.id];
    if (state) partDef(part.kind, circuit.own)?.pins(part).forEach((pin, k) => pins.set(`${part.id}.${pin.id}`, { volts: state.volts[k] ?? 0, amps: state.amps[k] ?? 0 }));
  }
  const ends = new Map<string, { id: string; to: string; forward: boolean }[]>();
  for (const { id, a, b } of circuit.wires) {
    ends.set(a, [...(ends.get(a) ?? []), { id, to: b, forward: true }]);
    ends.set(b, [...(ends.get(b) ?? []), { id, to: a, forward: false }]);
  }
  const seen = new Set<string>();
  /** Amps that parts beyond this pin take out of the wires. */
  const walk = (pin: string): number => {
    seen.add(pin);
    let taken = pins.get(pin)?.amps ?? 0;
    for (const { id, to, forward } of ends.get(pin) ?? []) {
      if (flows.has(id)) continue;
      const volts = pins.get(pin)?.volts ?? 0;
      flows.set(id, { volts, amps: 0 });
      if (seen.has(to)) continue;
      const beyond = walk(to);
      flows.set(id, { volts, amps: forward ? beyond : -beyond });
      taken += beyond;
    }
    return taken;
  };
  for (const pin of ends.keys()) if (!seen.has(pin)) walk(pin);
  return flows;
}

const TIMES: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, "µ": 1e-6, "μ": 1e-6, m: 1e-3, "": 1, k: 1e3, K: 1e3, M: 1e6 };
/** Reads "4.7k", "100 nF", "0,33" or "4k7" the way people write part values. */
export function readAmount(text: string, locale = "en"): number | undefined {
  // "10,000" is ten thousand, and in Spanish so is "10.000". "0,330" and "1.234k" are not in thousands.
  const thousands = locale === "es" ? /^[1-9]\d{0,2}([.,]\d{3})+(?![\dpnuµμmkKM])/u : /^[1-9]\d{0,2}(,\d{3})+(?![\dpnuµμmkKM])/u;
  const tidy = text.trim().replace(/\s+/g, "").replace(thousands, (whole) => whole.replace(/[.,]/g, "")).replace(",", ".").replace(/(?:Ω|ohms?|[VAFHWs]|Hz|Ah)$/u, "");
  const found = /^(\d*\.?\d+|\d+\.)([pnuµμmkKM]?)$/u.exec(tidy);
  if (found) return Number(found[1]) * TIMES[found[2]];
  const between = /^(\d+)([pnuµμmkKM])(\d+)$/u.exec(tidy);
  return between ? Number(`${between[1]}.${between[3]}`) * TIMES[between[2]] : undefined;
}
/** The same in the shortest form, for the box it is typed in. */
export function writeAmount(value: number, locale = "en"): string {
  if (!value) return "0";
  const [scale, prefix] = ([[1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"]] as const).find(([at]) => Math.abs(value) >= at * 0.9999) ?? [1e-12, "p"];
  const short = `${Number((value / scale).toPrecision(4))}`;
  // "1.234" would be read as a thousand and more in Spanish.
  return !prefix && locale === "es" && /^\d\.\d{3}$/.test(short) ? `${short.replace(".", "")}m` : `${short}${prefix}`;
}

const BANDS = ["#1c1c1c", "#7a4a22", "#c23b2e", "#d9772b", "#e2c231", "#3e8e4b", "#3b67b5", "#8250a8", "#8b8f92", "#eceff0"];
/** The colour rings a real resistor of this value wears: two digits, how many zeros, and gold for 5 %. */
export function bandsOf(ohms: number): string[] {
  const power = Math.floor(Math.log10(ohms) + 1e-9) - 1;
  const digits = Math.round(ohms / 10 ** power);
  const [d, p] = digits > 99 ? [10, power + 1] : [digits, power];
  return [BANDS[Math.floor(d / 10)], BANDS[d % 10], p === -1 ? "#c9a441" : p === -2 ? "#b9bec2" : BANDS[Math.max(0, Math.min(9, p))], "#c9a441"];
}
