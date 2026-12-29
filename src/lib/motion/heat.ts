/** Warming of a coil that sits on a body that stands in air at 25 °C. */
export const OUTSIDE = 25;
/** Joules it takes to warm by a degree, and watts that leave for each degree: from the coil to the body, from the body to the air. */
export interface Store { heat: number; loses: number }
export interface Warmth {
  at: number;
  body: number;
  /** Seconds until the coil is as hot as it stands, if it gets there. */
  until: number | null;
  second: number;
  minute: number;
}
/** `watts` gives what is lost in the coil and in the body at a coil temperature. Steps grow with time, since heat settles more and more slowly. */
export function warmBoth(coil: Store, body: Store, watts: (coil: number, body: number) => [number, number], seconds: number, stands: number): Warmth {
  let [time, c, b, until] = [0, OUTSIDE, OUTSIDE, null as number | null];
  let [second, minute] = [OUTSIDE, OUTSIDE];
  const quick = Math.min(coil.heat / coil.loses, seconds) / 60;
  let step = Math.min(quick, seconds / 50);
  while (time < seconds - 1e-9) {
    step = Math.min(seconds - time, Math.max(quick, time * 0.04));
    let next: [number, number] = [c, b];
    // Copper loses more the hotter it is: steps are halved until one adds no more than a few degrees.
    for (let tries = 0; tries < 30; tries += 1) {
      const [p, q] = watts(c, b);
      // Backwards Euler for the pair: never overshoots, however long the step.
      const [a1, a2] = [coil.heat / step + coil.loses, -coil.loses];
      const [d1, d2] = [-coil.loses, body.heat / step + coil.loses + body.loses];
      const [r1, r2] = [p + (coil.heat / step) * c, q + (body.heat / step) * b + body.loses * OUTSIDE];
      const det = a1 * d2 - a2 * d1;
      next = [(r1 * d2 - a2 * r2) / det, (a1 * r2 - d1 * r1) / det];
      if (Math.abs(next[0] - c) < 6 || step < 1e-7) break;
      step /= 2;
    }
    if (time < 1 && time + step >= 1) second = next[0];
    if (time < 60 && time + step >= 60) minute = next[0];
    if (until === null && next[0] >= stands) until = time + step * Math.min(1, (stands - c) / Math.max(1e-9, next[0] - c));
    time += step;
    const still = Math.abs(next[0] - c) + Math.abs(next[1] - b) < 1e-6 * step && time > 10 * (coil.heat / coil.loses) && time > 60;
    [c, b] = next;
    if (c > 600 || still) break;
  }
  if (c > 600) { if (time < 1) second = c; if (time < 60) minute = c; }
  else { if (seconds < 1 || time < 1) second = c; if (time < 60) minute = c; }
  return { at: c, body: b, until, second, minute };
}
/** Long enough for any motor here to settle: what is still cool enough by then stays so. */
export const FOR_GOOD = 3600 * 24;
/** Copper's resistance at a temperature, as a share of that at 20 °C. */
export const hotter = (celsius: number) => 1 + 0.00393 * (celsius - 20);
