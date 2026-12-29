/**
 * Best results of real experiments that made heavy elements: beam (protons, mass), target (protons, mass), and the cross section in barns
 * where the most was made. From the tables in Wikipedia's "Isotopes of nobelium … oganesson", which cite each experiment (read December 2026);
 * oganesson, tennessine and moscovium are the values their finders give for the best energy.
 */
export const MEASURED_YIELD: readonly (readonly [number, number, number, number, number])[] = [
  [20, 48, 82, 208, 2.05e-6], [20, 48, 82, 207, 1.31e-6], [20, 48, 82, 206, 5.15e-7], [20, 48, 82, 204, 1.32e-8], [12, 26, 90, 232, 9e-9], [10, 22, 92, 238, 2e-7], [10, 22, 92, 236, 2.5e-8],
  [22, 50, 82, 208, 3.8e-8], [22, 50, 82, 207, 4.8e-9], [22, 50, 82, 206, 2.4e-9], [22, 50, 82, 204, 1.9e-10], [12, 26, 92, 238, 1.1e-9], [10, 22, 94, 244, 4e-9], [8, 18, 96, 248, 1.3e-8],
  [23, 51, 82, 208, 1.8e-9], [22, 50, 83, 209, 4.64e-9], [10, 22, 95, 241, 3.6e-9], [9, 19, 96, 248, 1e-9], [8, 18, 97, 249, 1e-8],
  [24, 54, 82, 208, 4.23e-9], [24, 52, 82, 208, 2.81e-10], [14, 30, 92, 238, 8e-11], [10, 22, 96, 248, 2.5e-10],
  [25, 55, 82, 208, 5.9e-10], [24, 54, 83, 209, 5.1e-10], [24, 52, 83, 209, 5.9e-11], [10, 22, 97, 249, 9.6e-11],
  [26, 58, 82, 208, 6.9e-11], [20, 48, 88, 226, 9e-12], [16, 36, 92, 238, 8e-13], [16, 34, 92, 238, 2.5e-12], [12, 26, 96, 248, 7e-12],
  [26, 58, 83, 209, 7.5e-12], [27, 59, 82, 208, 2.6e-12], [28, 64, 82, 208, 1.5e-11], [28, 62, 82, 208, 3.5e-12], [28, 64, 83, 209, 3.5e-12], [29, 65, 82, 208, 1.7e-12], [30, 70, 82, 208, 5e-13], [30, 70, 83, 209, 2.6e-14],
  [20, 48, 92, 238, 2.5e-12], [20, 48, 93, 237, 9e-13], [20, 48, 94, 242, 4.5e-12], [20, 48, 94, 244, 5.3e-12], [20, 48, 95, 243, 8.5e-12], [20, 48, 96, 248, 3.3e-12], [20, 48, 96, 245, 3.7e-12], [20, 48, 97, 249, 3e-12], [20, 48, 98, 249, 5e-13],
  [22, 50, 94, 244, 4.4e-13], [22, 50, 94, 242, 3.2e-13], [24, 54, 92, 238, 3.6e-14],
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
 * With each experiment hidden in turn the answer is typically 5 times too high or too low, and at worst 60 times. It also stays under what
 * the five searches that saw nothing allow, which were not used to set it.
 */
export function heavyShift(projectile: Kind, target: Kind, heat: number): number {
  const [z, n] = [projectile.z + target.z, projectile.n + target.n];
  const share = Math.min(1, Math.max(0, (z - 84) / 16));
  if (!share) return 0;
  const rich = (target.n - 0.55 * target.z) / 10 - 9.5;
  return share * (-2.973 - 0.126 * (z - 108) + 2.53 * Math.exp(-(((n - 184) / 10) ** 2)) - 0.0902 * Math.max(0, 34 - heat) + (target.z === 82 || target.z === 83 ? 4.201 : 0) + 1.98 * Math.max(-3, rich));
}
export const TYPICAL_MISS = 5;

/** Half-lives of the longest-lived kinds that beams or reactors make, and of targets: protons, neutrons, then how long. NUBASE2020 and later finds, as those same tables list them. */
export const HEAVY_HALF_LIFE: readonly (readonly [number, number, string])[] = [
  [83, 126, "years:20100000000000000000"], [85, 126, "hours:7.2"], [88, 138, "years:1600"], [90, 142, "years:14000000000"], [92, 143, "years:704000000"], [92, 146, "years:4470000000"],
  [93, 144, "years:2140000"], [94, 145, "years:24100"], [94, 148, "years:375000"], [94, 150, "years:81300000"], [95, 146, "years:433"], [95, 148, "years:7350"], [96, 149, "years:8250"], [96, 152, "years:348000"],
  [97, 152, "days:327"], [98, 151, "years:351"], [98, 154, "years:2.6"], [99, 155, "days:276"], [100, 157, "days:100"], [101, 157, "days:51.6"],
  [102, 151, "minutes:1.6"], [102, 152, "seconds:51"], [102, 153, "minutes:3.5"], [102, 157, "minutes:58"], [103, 152, "seconds:31"], [103, 163, "hours:11"],
  [104, 153, "seconds:4.4"], [104, 163, "minutes:48"], [105, 157, "seconds:34"], [105, 158, "seconds:27"], [105, 163, "hours:16"], [106, 159, "seconds:8.5"], [106, 163, "minutes:13"],
  [107, 160, "seconds:17"], [107, 163, "minutes:2.4"], [108, 161, "seconds:13"], [108, 162, "seconds:7.6"], [108, 163, "seconds:46"], [109, 169, "seconds:4.5"], [110, 169, "seconds:0.2"], [110, 171, "seconds:14"],
  [111, 169, "seconds:3.9"], [111, 171, "seconds:130"], [112, 171, "seconds:3.8"], [112, 173, "seconds:28"], [113, 165, "ms:2.0"], [113, 169, "ms:61"], [113, 170, "ms:123"], [113, 171, "seconds:0.9"], [113, 173, "seconds:9.5"],
  [114, 171, "ms:100"], [114, 172, "ms:105"], [114, 173, "ms:360"], [114, 174, "ms:653"], [114, 175, "seconds:1.9"], [115, 172, "ms:38"], [115, 173, "ms:193"], [115, 174, "ms:250"], [115, 175, "ms:650"],
  [116, 174, "ms:8.3"], [116, 175, "ms:19"], [116, 176, "ms:16"], [116, 177, "ms:57"], [117, 176, "ms:22"], [117, 177, "ms:51"], [118, 176, "ms:0.7"],
];
