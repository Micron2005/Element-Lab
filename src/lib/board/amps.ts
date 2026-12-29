import { partDef } from "../circuit/catalog";
import { combinations, runTrial } from "../circuit/trial";
import type { Circuit } from "../circuit/types";

/** The most that flows at each pin for longer than a moment, with every switch and sensor tried. Tracks are made for this. */
export function pinAmps(circuit: Circuit, end = Date.now() + 8000): { amps: Record<string, number>; whole: boolean } {
  const amps: Record<string, number> = {};
  let whole = true;
  // A motor may only run with the power on and one button pressed, so with many switches also all but one, and every pair.
  const basic = combinations(circuit);
  const inputs = basic[0].map(([input]) => input);
  const sets = inputs.length <= 4 ? basic : [...basic, ...inputs.map((off) => inputs.map((input): (typeof basic)[0][0] => [input, input !== off])), ...inputs.flatMap((a, k) => inputs.slice(k + 1).map((b) => inputs.map((input): (typeof basic)[0][0] => [input, input === a || input === b])))];
  for (const set of [...sets].reverse()) {
    if (Date.now() > end) { whole = false; break; }
    const run = runTrial(circuit, set, 1.2, { end });
    whole &&= run.finished;
    for (const part of circuit.parts) {
      const seen = run.parts.get(part.id);
      const pins = partDef(part.kind, circuit.own)?.pins(part) ?? [];
      if (seen) pins.forEach((pin, k) => { const key = `${part.id}.${pin.id}`; amps[key] = Math.max(amps[key] ?? 0, Math.round((seen.flow[k] ?? 0) * 1e4) / 1e4); });
    }
  }
  return { amps, whole };
}
