/**
 * Best results of real experiments that made heavy elements: beam (protons, mass), target (protons, mass), and the cross section in barns
 * where the most was made. From the tables in Wikipedia's "Isotopes of nobelium … oganesson", which cite each experiment (read December 2026);
 * oganesson, tennessine and moscovium are the values their finders give for the best energy. Then how many neutrons boiled off, and the heat in
 * MeV it was made with; where the table gives no heat, it is the usual one for that many neutrons (14, 23, 36, 41, 50).
 */
export const MEASURED_YIELD: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [20, 48, 82, 208, 2.05e-6, 2, 22.3], [20, 48, 82, 207, 1.31e-6, 2, 22.4], [20, 48, 82, 206, 5.15e-7, 2, 23.3], [20, 48, 82, 204, 1.32e-8, 2, 23.2], [12, 26, 90, 232, 9e-9, 5, 50], [10, 22, 92, 238, 2e-7, 5, 50], [10, 22, 92, 236, 2.5e-8, 5, 50],
  [22, 50, 82, 208, 3.8e-8, 1, 17], [22, 50, 82, 207, 4.8e-9, 1, 14], [22, 50, 82, 206, 2.4e-9, 2, 21.5], [22, 50, 82, 204, 1.9e-10, 1, 15.6], [12, 26, 92, 238, 1.1e-9, 5, 50], [10, 22, 94, 244, 4e-9, 5, 50], [8, 18, 96, 248, 1.3e-8, 5, 50],
  [23, 51, 82, 208, 1.8e-9, 2, 23.7], [22, 50, 83, 209, 4.64e-9, 1, 16.4], [10, 22, 95, 241, 3.6e-9, 5, 50], [9, 19, 96, 248, 1e-9, 5, 50], [8, 18, 97, 249, 1e-8, 4, 41],
  [24, 54, 82, 208, 4.23e-9, 1, 13], [24, 52, 82, 208, 2.81e-10, 1, 11], [14, 30, 92, 238, 8e-11, 5, 51], [10, 22, 96, 248, 2.5e-10, 5, 50],
  [25, 55, 82, 208, 5.9e-10, 1, 14.1], [24, 54, 83, 209, 5.1e-10, 1, 15.8], [24, 52, 83, 209, 5.9e-11, 1, 15], [10, 22, 97, 249, 9.6e-11, 4, 41],
  [26, 58, 82, 208, 6.9e-11, 1, 13.9], [20, 48, 88, 226, 9e-12, 4, 41], [16, 36, 92, 238, 8e-13, 4, 41], [16, 34, 92, 238, 2.5e-12, 5, 50], [12, 26, 96, 248, 7e-12, 5, 50],
  [26, 58, 83, 209, 7.5e-12, 1, 14], [27, 59, 82, 208, 2.6e-12, 1, 14.9], [28, 64, 82, 208, 1.5e-11, 1, 9.9], [28, 62, 82, 208, 3.5e-12, 1, 14], [28, 64, 83, 209, 3.5e-12, 1, 12.5], [29, 65, 82, 208, 1.7e-12, 1, 13.2], [30, 70, 82, 208, 5e-13, 1, 11], [30, 70, 83, 209, 2.6e-14, 1, 14],
  [20, 48, 92, 238, 2.5e-12, 3, 35], [20, 48, 93, 237, 9e-13, 3, 36], [20, 48, 94, 242, 4.5e-12, 4, 40], [20, 48, 94, 244, 5.3e-12, 4, 40], [20, 48, 95, 243, 8.5e-12, 3, 36], [20, 48, 96, 248, 3.3e-12, 4, 38.9], [20, 48, 96, 245, 3.7e-12, 3, 37.9], [20, 48, 97, 249, 3e-12, 4, 41], [20, 48, 98, 249, 5e-13, 3, 36],
  [22, 50, 94, 244, 4.4e-13, 4, 41], [22, 50, 94, 242, 3.2e-13, 3, 36], [24, 54, 92, 238, 3.6e-14, 4, 41],
];

/** Searches that saw nothing: the same, with the most it can have been. */
export const NOT_SEEN: readonly (readonly [number, number, number, number, number])[] = [
  [22, 50, 97, 249, 6.5e-14], [22, 50, 98, 249, 2e-13], [24, 54, 96, 248, 5.8e-13], [28, 64, 92, 238, 9e-14], [26, 58, 94, 244, 4e-13],
];

type Kind = { z: number; n: number };
/**
 * The simple barrier model makes the heaviest elements far too easily, about a hundred times on average. This brings it to the experiments
 * above, in powers of ten: a slope with the number of protons, the help of a nearly full shell of 184 neutrons, less for a very cool start
 * (`heat`: MeV left over at the best energy), more for lead and bismuth with their full shells, and more for targets rich in neutrons.
 * With each experiment hidden in turn the answer is within 2.6 times for half of them, usually within 5, and at worst 50 times off. It also stays under what
 * the five searches that saw nothing allow, which were not used to set it.
 */
export function heavyShift(projectile: Kind, target: Kind, heat: number): number {
  const [z, n] = [projectile.z + target.z, projectile.n + target.n];
  const share = Math.min(1, Math.max(0, (z - 84) / 16));
  if (!share) return 0;
  const rich = (target.n - 0.55 * target.z) / 10 - 9.5;
  return share * (-2.679 - 0.163 * (z - 108) + 2.515 * Math.exp(-(((n - 184) / 10) ** 2)) - 0.058 * Math.max(0, 34 - heat) + (target.z === 82 || target.z === 83 ? 2.323 : 0) + 1.792 * Math.max(-3, rich));
}
export const TYPICAL_MISS = 5;
export const WORST_MISS = 50;

/** Half-lives measured again after the table in `nuclides.data.ts` was made: protons, neutrons, seconds. As those same pages list them. */
export const LATER_HALF_LIFE: readonly (readonly [number, number, number])[] = [
  [103, 163, 39600], [104, 153, 4.4], [104, 163, 2880], [105, 163, 57600], [106, 163, 780], [107, 160, 17], [107, 163, 144], [108, 161, 13], [108, 162, 7.6], [108, 163, 46], [109, 169, 4.5], [111, 169, 3.9], [112, 171, 3.8], [113, 165, 0.002], [113, 169, 0.061], [113, 170, 0.123], [113, 173, 9.5], [114, 171, 0.1], [114, 172, 0.105], [114, 173, 0.36], [114, 175, 1.9], [115, 172, 0.038], [115, 174, 0.25], [115, 175, 0.65], [116, 175, 0.019], [116, 177, 0.057], [117, 176, 0.022], [117, 177, 0.051],
];
