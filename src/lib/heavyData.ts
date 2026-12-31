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
  // Not a heavy element, but the one light beam here with a measured figure the model missed 4.5 times: protons on radium-226 make
  // actinium-225 with 710 ± 68 mb at 16.8 MeV, two neutrons off (Apostolidis and others, Appl. Radiat. Isot. 62 (2005) 383; the IAEA's
  // EXFOR entry O1236 lists it, read 2026-12-31). The model alone gave 157 mb.
  [1, 1, 88, 226, 0.71, 2, 21.7],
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
 * the five searches that saw nothing allow, which were not used to set it. All of that is for elements 102 to 118 (`TESTED`). Past them
 * nothing holds it: see `beamCeiling` for the one thing the experiments do say there.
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
/** The elements whose real experiments the rule was set on and checked against. Past them nothing says how far off it is. */
export const TESTED = { from: 102, to: 118 } as const;
/** The factor either way that is shown for an element past the tested ones. It is no measure: there is nothing to measure it with. */
export const FAR_MISS = 100;

/**
 * What a heavier beam costs on targets from radium up. For one and the same nucleus the measured yield falls 8 to 12 times with each two
 * protons more in the beam: element 116 by calcium-48 on curium-248 3.3 pb, by titanium-50 on plutonium-244 0.44 pb, by chromium-54 on
 * uranium-238 0.036 pb (all in the table above). The model follows that as far as iron. Then it makes nickel-64 and zinc-70 too easy,
 * as they start cool and their nuclei come near 184 neutrons, where the rule adds a help that no experiment has reached.
 * So no estimate for a beam heavier than calcium may lie above this line: the most that calcium-48 made of that element or of any
 * heavier one (which is generous past 118, as the yield falls from 116 to 118), less the gentler of the measured steps, 7.5 times
 * for two protons. The three measured ones lie under it (it is 0.49 pb and 0.066 pb at element 116, for 0.44 and 0.036 measured).
 */
export const BEAM_STEP = Math.log10(3.3 / 0.44) / 2;
export function beamCeiling(projectile: Kind, target: Kind): number | undefined {
  if (projectile.z <= 20 || target.z < 88) return undefined;
  const z = Math.min(TESTED.to, projectile.z + target.z);
  const calcium = Math.max(0, ...MEASURED_YIELD.filter(([z1, a1, z2]) => z1 === 20 && a1 === 48 && z2 >= 88 && z1 + z2 >= z).map((row) => row[4]));
  return calcium * 10 ** (-BEAM_STEP * (projectile.z - 20));
}

/**
 * The beam the laboratory really used where it made the most, in MeV: beam (protons, mass), target (protons, mass). The heat in the
 * table above is what the experimenters worked out with the weights they expected for nuclei nobody had weighed. The app's weights
 * for those differ by 2 to 5 MeV, so counting back from the heat put the calcium beams 3 to 5 MeV too high.
 * Oganesson: 251 MeV in the 2005 run (Wikipedia "Oganesson", read December 2026). The others from memory of the Dubna papers
 * (Oganessian and others, Phys. Rev. C 69 054607, 70 064609, 74 044602, 76 011601, 87 014302; Phys. Rev. Lett. 104 142502).
 */
export const REAL_BEAM: readonly (readonly [number, number, number, number, number])[] = [
  [20, 48, 92, 238, 234], [20, 48, 93, 237, 244], [20, 48, 94, 242, 244], [20, 48, 94, 244, 243], [20, 48, 95, 243, 243.4],
  [20, 48, 96, 248, 247], [20, 48, 96, 245, 249], [20, 48, 97, 249, 252], [20, 48, 98, 249, 251],
  // Protons on radium-226: the 16.8 MeV at which the most actinium-225 was made (the same paper as in the table above).
  [1, 1, 88, 226, 16.8],
];

/**
 * Pairs that leave the nucleus in a state other than the one the table of half-lives lists: beam, target, what is made (protons,
 * neutrons), seconds. Oxygen-18 on curium-248 and neon-22 on plutonium-244 make rutherfordium-261 in its high-spin state, half gone
 * in 74 s by alpha decay. The 2.1 s in the table is the other state, which is reached when heavier nuclei fall apart
 * (NUBASE2020 as listed in Wikipedia "Isotopes of rutherfordium", read December 2026).
 */
export const MADE_STATE: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [8, 18, 96, 248, 104, 157, 74], [10, 22, 94, 244, 104, 157, 74],
];
export const madeSeconds = (projectile: Kind, target: Kind, made: Kind): number | undefined =>
  MADE_STATE.find(([z1, a1, z2, a2, z, n]) => z1 === projectile.z && a1 === projectile.z + projectile.n && z2 === target.z && a2 === target.z + target.n && z === made.z && n === made.n)?.[6];

/** Half-lives measured again after the table in `nuclides.data.ts` was made: protons, neutrons, seconds. As those same pages list them. */
export const LATER_HALF_LIFE: readonly (readonly [number, number, number])[] = [
  [103, 163, 39600], [104, 153, 4.4], [104, 163, 2880], [105, 163, 57600], [106, 163, 780], [107, 160, 17], [107, 163, 144], [108, 161, 13], [108, 162, 7.6], [108, 163, 46], [109, 169, 4.5], [111, 169, 3.9], [112, 171, 3.8], [113, 165, 0.002], [113, 169, 0.061], [113, 170, 0.123], [113, 173, 9.5], [114, 171, 0.1], [114, 172, 0.105], [114, 173, 0.36], [114, 175, 1.9], [115, 172, 0.038], [115, 174, 0.25], [115, 175, 0.65], [116, 175, 0.019], [116, 177, 0.057], [117, 176, 0.022], [117, 177, 0.051],
];
