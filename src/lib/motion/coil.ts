import { MU0 } from "./iron";

/** Complete elliptic integrals of the first and second kind, by the arithmetic-geometric mean. */
export function elliptic(m: number): [number, number] {
  let [a, b, c, sum, power] = [1, Math.sqrt(1 - m), Math.sqrt(m), m / 2, 1];
  for (let k = 0; k < 30 && Math.abs(c) > 1e-15; k += 1) {
    c = (a - b) / 2;
    [a, b] = [(a + b) / 2, Math.sqrt(a * b)];
    sum += power * c * c;
    power *= 2;
  }
  const first = Math.PI / (2 * a);
  return [first, first * (1 - sum)];
}
/** Field of one round loop of radius `a` carrying one amp, at `r` from its axis and `z` above it: along the axis, and away from it. */
export function loopField(a: number, r: number, z: number): [number, number] {
  const far = (a + r) ** 2 + z * z;
  const near = (a - r) ** 2 + z * z;
  const [K, E] = elliptic(Math.min(1 - 1e-12, (4 * a * r) / far));
  const f = MU0 / (2 * Math.PI * Math.sqrt(far));
  return [f * (K + ((a * a - r * r - z * z) / near) * E), r < 1e-12 ? 0 : ((f * z) / r) * (-K + ((a * a + r * r + z * z) / near) * E)];
}
