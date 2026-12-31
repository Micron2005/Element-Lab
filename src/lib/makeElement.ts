import { FAR_MISS, madeSeconds, NOT_SEEN, TESTED, TYPICAL_MISS } from "./heavyData";
import data from "./inside/elements.data.json";
import { analyzeNucleus } from "./nuclear";
import { beamForBarrier, fuse, PROJECTILES, realBeam, realResult, type FusionReport, type Projectile } from "./nuclearFusion";

/** From an element someone wants, back to what they would need: which beam on which target, how hard, how long, and whether it would last. */

type Nucleus = { z: number; n: number };
/** How a target is had. plain: bought by the gram; guarded: only with a licence; reactor: made a little at a time in a few reactors. */
export type Supply = "plain" | "guarded" | "reactor";
export interface Target extends Nucleus { supply: Supply; /** Rough most there is for one target, against a normal one of about a third of a milligram a square centimetre. */ scarce?: boolean }

const raw = data as { n: number; ra: boolean }[];
const HEAVY: Target[] = [
  { z: 82, n: 125, supply: "plain" }, { z: 82, n: 124, supply: "plain" }, { z: 83, n: 126, supply: "plain" },
  { z: 88, n: 138, supply: "guarded" }, { z: 90, n: 142, supply: "guarded" }, { z: 92, n: 146, supply: "guarded" },
  { z: 93, n: 144, supply: "reactor" }, { z: 94, n: 145, supply: "reactor" }, { z: 94, n: 148, supply: "reactor" }, { z: 94, n: 150, supply: "reactor" },
  { z: 95, n: 146, supply: "reactor" }, { z: 95, n: 148, supply: "reactor" }, { z: 96, n: 149, supply: "reactor" }, { z: 96, n: 152, supply: "reactor" },
  { z: 97, n: 152, supply: "reactor" }, { z: 98, n: 151, supply: "reactor" }, { z: 99, n: 155, supply: "reactor", scarce: true },
];
/** The commonest kind of every element that lasts, and the heavy ones that last long enough to be made into a target. */
/** Sold enriched for hospitals: it is what scandium for scans is made from. */
const CALCIUM_44: Target = { z: 20, n: 24, supply: "plain" };
export const TARGETS: Target[] = [...raw.flatMap((item, k): Target[] => (item.ra ? [] : [{ z: k + 1, n: item.n, supply: "plain" }])), CALCIUM_44, ...HEAVY];

/** These have to be held in a cell, or in a compound: there is no foil of them. */
const GASES = new Set([1, 2, 7, 8, 9, 10, 17, 18, 36, 54]);
/** Bromine and mercury are liquids. */
export const isLiquidTarget = (target: Target): boolean => target.supply === "plain" && (target.z === 35 || target.z === 80);
export const isGasTarget = (target: Target): boolean => target.supply === "plain" && GASES.has(target.z);

export type Machine = "cyclotron" | "light" | "heavy";
export interface Route {
  projectile: Projectile;
  target: Target;
  beamLabMeV: number;
  report: FusionReport;
  made: Nucleus;
  barn: number;
  /** A real experiment gave this number. */
  measured: boolean;
  /** Tried for real and not seen, down to this many barns. */
  limit?: number;
  /** Atoms a day with this beam. */
  perDay: number;
  /** Seconds it lasts, on average half of them. Measured where it can be. */
  lasts: number;
  lastsMeasured: boolean;
  machine: Machine;
  /** Laboratories keep the beam under this many MeV here, though more would make more atoms: see KEPT_UNDER for why. */
  keptUnder?: number;
}
/** How sure one collision number is, as a factor either way. */
export const missOf = (route: Pick<Route, "measured" | "made">): number => (route.measured ? 2 : route.made.z > TESTED.to ? FAR_MISS : route.made.z >= 92 ? TYPICAL_MISS : 3);
/** Past the heaviest element made, nothing has tested the estimate: the page has to say so, and not "usually within 5 times". */
export const isUntested = (route: Pick<Route, "measured" | "made">): boolean => !route.measured && route.made.z > TESTED.to;

/** Particles in a beam, in millionths of an amp of whole nuclei: what is usual, and the most any machine gives. */
export const BEAMS: Record<Machine, { usual: number; most: number }> = { cyclotron: { usual: 50, most: 500 }, light: { usual: 5, most: 50 }, heavy: { usual: 1, most: 10 } };
const machineOf = (projectile: Projectile): Machine => (projectile.z <= 2 ? "cyclotron" : projectile.z <= 12 ? "light" : "heavy");
/** A light beam gets through about a hundred times more target before it is too slow. `atomsPerDay` counts 10¹⁸ atoms in each square centimetre and one millionth of an amp. */
const THICK: Record<Machine, number> = { cyclotron: 100, light: 2, heavy: 1 };

/** Below this it is not an element at all: the electrons have no time to gather. */
export const EXISTS = 1e-14;
/** It has to fly out of the target and through a magnet to be caught. */
export const CAUGHT = 1e-6;

export function perDayOf(barn: number, machine: Machine, beam: number, scarce?: boolean): number {
  return barn * 5.184e11 * THICK[machine] * beam * (scarce ? 1e-3 : 1);
}

/**
 * Pairs where laboratories keep the beam lower than what makes the most atoms, in MeV: beam (protons, mass), target (protons, mass).
 * Helium on bismuth-209: above about 29 MeV a third neutron boils off and astatine-210 comes with the astatine-211. Astatine-210
 * turns into polonium-210, which lasts 138 days and is a strong poison, so those who make astatine-211 for medicine stay at 28 to
 * 29 MeV (Zalutsky and Pruszyński, Current Radiopharmaceuticals 4, 2011; Lindegren and others, J. Nucl. Med. 61, 2020: from memory).
 */
export const KEPT_UNDER: readonly (readonly [number, number, number, number, number])[] = [[2, 4, 83, 209, 29]];
export const keptUnder = (projectile: { z: number; n: number }, target: { z: number; n: number }): number | undefined =>
  KEPT_UNDER.find(([z1, a1, z2, a2]) => z1 === projectile.z && a1 === projectile.z + projectile.n && z2 === target.z && a2 === target.z + target.n)?.[4];

/**
 * How much a longer life counts when two ways give about as many atoms: ten times longer is worth as much as 1.4 times more atoms.
 * So of two kinds made at nearly the same rate the one that can be held comes first, and a rare one never leads for its life alone.
 */
const LIFE = 0.15;
const lifeOf = (seconds: number) => LIFE * Math.log10(Math.min(1e7, Math.max(1e-6, seconds)));
const lastsOf = (projectile: Nucleus, target: Nucleus, made: Nucleus) => madeSeconds(projectile, target, made) ?? analyzeNucleus(made.z, made.n).halfLifeSeconds;

function best(projectile: Projectile, target: Target, z: number): { beam: number; barn: number } | null {
  const real = realResult(projectile, target);
  if (real) return { beam: realBeam(projectile, target)!, barn: real.barn };
  // One pair makes several kinds of the element, each at its own energy: the most of each is kept, and then the kind is chosen.
  const kinds = new Map<number, { beam: number; barn: number; k: number }>();
  const cap = keptUnder(projectile, target) ?? Infinity;
  const look = (from: number, to: number, step: number, only?: number) => {
    for (let k = from; k <= to + 1e-9; k += step) {
      const beam = Math.min(cap, beamForBarrier(projectile, target, k));
      const report = fuse(projectile, target, beam);
      const barn = report.crossSectionBarn ?? 0;
      const made = report.residue.find((item) => item.z === z);
      if (made && (only === undefined || made.n === only) && barn > (kinds.get(made.n)?.barn ?? 0)) kinds.set(made.n, { beam, barn, k });
    }
  };
  look(0.9, projectile.z <= 2 ? 2.4 : 1.3, 0.05);
  let found: { n: number; worth: number } | null = null;
  for (const [n, kind] of kinds) {
    const worth = Math.log10(kind.barn) + lifeOf(lastsOf(projectile, target, { z, n }));
    if (!found || worth > found.worth) found = { n, worth };
  }
  if (!found) return null;
  look(kinds.get(found.n)!.k - 0.04, kinds.get(found.n)!.k + 0.04, 0.01, found.n);
  const { beam, barn } = kinds.get(found.n)!;
  return { beam, barn };
}

/** A beam and a target whose protons add up to this element, whether or not anything of it is left: the heaviest target first. */
export function pairFor(z: number): { projectile: Projectile; target: Target } | undefined {
  for (const target of [...TARGETS].reverse()) {
    const projectile = PROJECTILES.find((item) => item.id !== "t" && item.id !== "he3" && item.z + target.z === z && item.z + item.n + target.z + target.n > 20);
    if (projectile) return { projectile, target };
  }
  return undefined;
}

/** Every pair whose protons add up, best first. */
export function routesTo(z: number, share = 1): Route[] {
  const routes: Route[] = [];
  for (const projectile of PROJECTILES) {
    if (projectile.id === "t" || projectile.id === "he3") continue;
    for (const target of TARGETS) {
      // The light ones are the model of a plasma, which has no cross section.
      if (projectile.z + target.z !== z || projectile.z + projectile.n + target.z + target.n <= 20) continue;
      const top = best(projectile, target, z);
      if (!top) continue;
      const report = fuse(projectile, target, top.beam);
      const made = report.residue.find((item) => item.z === z)!;
      const analysis = analyzeNucleus(made.z, made.n);
      const state = madeSeconds(projectile, target, made);
      const machine = machineOf(projectile);
      routes.push({
        projectile, target, beamLabMeV: top.beam, report, made: { z: made.z, n: made.n }, barn: top.barn, machine,
        measured: realResult(projectile, target) !== undefined,
        limit: NOT_SEEN.find(([z1, a1, z2, a2]) => z1 === projectile.z && a1 === projectile.z + projectile.n && z2 === target.z && a2 === target.z + target.n)?.[4],
        perDay: perDayOf(top.barn, machine, BEAMS[machine].usual * share, target.scarce),
        lasts: state ?? analysis.halfLifeSeconds, lastsMeasured: state !== undefined || analysis.timed,
        ...(keptUnder(projectile, target) !== undefined ? { keptUnder: keptUnder(projectile, target) } : {}),
      });
    }
  }
  // What has really been done comes first, then what lasts long enough to hold, then what gives the most.
  const lasting = originOf(z) === "nature" ? 1e9 : z <= 100 ? 86400 : EXISTS;
  const most = Math.max(...routes.map((route) => route.perDay));
  // Up to bismuth a small cyclotron does it, and nobody would book one of the few great machines for that.
  const easy = (route: Route) => (z <= 83 && route.machine === "cyclotron" && route.lasts >= 60 ? 2.5 : 0);
  const worth = (route: Route) => easy(route) + (route.measured && route.perDay > most / 1000 ? 4 : 0) + (route.lasts >= lasting ? 2 : 0) + (route.lasts >= 3600 ? 0.5 : 0) + (route.lasts >= EXISTS ? 1 : 0);
  // Among ways that are worth the same, the most atoms come first, and of two that give about as many the one that lasts longer.
  const rate = (route: Route) => Math.log10(Math.max(1e-300, route.perDay)) + lifeOf(route.lasts);
  return routes.sort((a, b) => worth(b) - worth(a) || rate(b) - rate(a));
}

/** Where an element comes from now. nature: dug up; trace: a few atoms among billions, in the ores of uranium and thorium. */
export type Origin = "nature" | "trace" | "reactor" | "beam" | "nobody";
const REACTOR = new Set([43, 61, 93, 94, 95, 96, 97, 98, 99, 100]);
const TRACE = new Set([84, 85, 86, 87, 88, 89, 91]);
/**
 * Of the elements reactors make, the two that are pieces of split uranium and not uranium with neutrons added: technetium (the
 * technetium-99 in used fuel, six of each hundred splits, and the molybdenum-99 that hospitals' technetium-99m comes from) and
 * promethium (promethium-147, two of each hundred). IAEA, "Chart of fission yields" for uranium-235 with slow neutrons, from memory.
 */
const SPLIT = new Set([43, 61]);
export const isSplitPiece = (z: number): boolean => SPLIT.has(z);
export const originOf = (z: number): Origin => (z > 118 ? "nobody" : REACTOR.has(z) ? "reactor" : z > 100 ? "beam" : TRACE.has(z) ? "trace" : "nature");

/** buy: it is in the ground already; done: it has been made like this; reach: a large laboratory could, if the number is right; years: only with years of beam; beyond: not with anything there is; gone: it would not last; none: no pair adds up. */
export type Answer = "buy" | "done" | "reach" | "years" | "beyond" | "gone" | "none";
export function answerFor(z: number, route: Route | undefined): Answer {
  if (originOf(z) === "nature") return "buy";
  if (!route) return "none";
  if (z <= 118) return "done";
  if (route.lasts < EXISTS) return "gone";
  const days = 1 / route.perDay;
  return days < 100 ? "reach" : days < 3650 ? "years" : "beyond";
}
/** How far it is from the full shell of neutrons that theory expects to last longer. */
export const FULL_SHELL = 184;
