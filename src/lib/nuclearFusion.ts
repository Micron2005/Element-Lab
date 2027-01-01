import { analyzeNucleus, bestBinding, lastsText, type NucleusReport } from "./nuclear";
import { nuclide } from "./nuclides";
import {
  fissionProducts,
  nucleusRef,
  type Emission,
  type NuclearStep,
  type NucleusRef,
} from "./nuclearScene";
import { beamCeiling, heavyShift, madeSeconds, MEASURED_YIELD, REAL_BEAM, TYPICAL_MISS, WORST_MISS } from "./heavyData";
import { DEFAULT_LOCALE, tr, type Locale, type MessageKey } from "./i18n";

const AMU_MEV = 931.494;
const ALPHA = 1 / 137.036;
const HBAR_OMEGA_MEV = 4;
const BOLTZMANN_MEV_PER_K = 8.617e-11;
/** Seconds, where it was measured. Infinity when it lasts. */
export function measuredSeconds(z: number, n: number): number | undefined {
  const real = nuclide(z, n);
  return real?.timed ? real.seconds : undefined;
}

export interface Projectile {
  id: string;
  label: string;
  z: number;
  n: number;
}

export const PROJECTILES: Projectile[] = [
  { id: "p", label: "p", z: 1, n: 0 },
  { id: "d", label: "d", z: 1, n: 1 },
  { id: "t", label: "t", z: 1, n: 2 },
  { id: "he3", label: "He-3", z: 2, n: 1 },
  { id: "he4", label: "He-4", z: 2, n: 2 },
  { id: "c12", label: "C-12", z: 6, n: 6 },
  { id: "o16", label: "O-16", z: 8, n: 8 },
  { id: "o18", label: "O-18", z: 8, n: 10 },
  { id: "ne22", label: "Ne-22", z: 10, n: 12 },
  { id: "mg26", label: "Mg-26", z: 12, n: 14 },
  { id: "ca48", label: "Ca-48", z: 20, n: 28 },
  { id: "ti50", label: "Ti-50", z: 22, n: 28 },
  { id: "v51", label: "V-51", z: 23, n: 28 },
  { id: "cr54", label: "Cr-54", z: 24, n: 30 },
  { id: "fe58", label: "Fe-58", z: 26, n: 32 },
  { id: "ni64", label: "Ni-64", z: 28, n: 36 },
  { id: "zn70", label: "Zn-70", z: 30, n: 40 },
];

export interface FusionRecipe {
  id: string;
  labelKey: MessageKey;
  projectileId: string;
  target: { z: number; n: number };
  /** real: the energy the experiments used. */
  beam: { labMeV: number } | { barrierFactor: number } | "real";
  realNoteKey: MessageKey;
}

export const FUSION_RECIPES: FusionRecipe[] = [
  {
    id: "dt",
    labelKey: "elements.recipe.dt",
    projectileId: "d",
    target: { z: 1, n: 2 },
    beam: { labMeV: 0.107 },
    realNoteKey: "elements.recipeNote.dt",
  },
  {
    id: "dd",
    labelKey: "elements.recipe.dd",
    projectileId: "d",
    target: { z: 1, n: 1 },
    beam: { labMeV: 0.1 },
    realNoteKey: "elements.recipeNote.dd",
  },
  {
    id: "pli",
    labelKey: "elements.recipe.pli",
    projectileId: "p",
    target: { z: 3, n: 4 },
    beam: { labMeV: 0.4 },
    realNoteKey: "elements.recipeNote.pli",
  },
  {
    id: "nobelium",
    labelKey: "elements.recipe.nobelium",
    projectileId: "ca48",
    target: { z: 82, n: 126 },
    beam: "real",
    realNoteKey: "elements.recipeNote.nobelium",
  },
  {
    id: "nihonium",
    labelKey: "elements.recipe.nihonium",
    projectileId: "zn70",
    target: { z: 83, n: 126 },
    beam: "real",
    realNoteKey: "elements.recipeNote.nihonium",
  },
  {
    id: "oganesson",
    labelKey: "elements.recipe.oganesson",
    projectileId: "ca48",
    target: { z: 98, n: 151 },
    beam: "real",
    realNoteKey: "elements.recipeNote.oganesson",
  },
  {
    id: "tennessine",
    labelKey: "elements.recipe.tennessine",
    projectileId: "ca48",
    target: { z: 97, n: 152 },
    beam: "real",
    realNoteKey: "elements.recipeNote.tennessine",
  },
  {
    id: "e120",
    labelKey: "elements.recipe.e120",
    projectileId: "ti50",
    target: { z: 98, n: 151 },
    beam: { barrierFactor: 1.03 },
    realNoteKey: "elements.recipeNote.e120",
  },
];

export interface FusionReport {
  light: boolean;
  reaction: string;
  dominant: "bounce" | "quasi-fission" | "fusion-fission" | "fuses";
  successPossible: boolean;
  headline: string;
  barrierMeV: number;
  ecmMeV: number;
  qMeV: number;
  excitationMeV: number;
  emitted: Emission[];
  energyReleasedMeV: number;
  chancePerCollision: number;
  chancePerTouch: number;
  crossSectionBarn?: number;
  atomsPerDay?: number;
  plasmaMillionC?: number;
  residue: NucleusRef[];
  residueReport?: NucleusReport;
  residueMeasured: boolean;
  notes: string[];
  steps: NuclearStep[];
}

interface Separation {
  type: "n" | "p" | "alpha";
  energy: number;
  z: number;
  n: number;
}

function massKey(z: number, n: number): string {
  return `${z},${n}`;
}

export function measuredHalfLife(
  z: number,
  n: number,
  locale: Locale = DEFAULT_LOCALE,
): string | undefined {
  const seconds = measuredSeconds(z, n);
  return seconds === undefined ? undefined : seconds === Infinity ? "stable" : lastsText(seconds, true, locale);
}

function barrierMeV(
  projectile: { z: number; n: number },
  target: { z: number; n: number },
): number {
  const a1 = projectile.z + projectile.n;
  const a2 = target.z + target.n;
  const radius = 1.4 * (Math.cbrt(a1) + Math.cbrt(a2));
  return (1.44 * projectile.z * target.z) / radius;
}

export function beamForBarrier(
  projectile: { z: number; n: number },
  target: { z: number; n: number },
  factor: number,
): number {
  const a1 = projectile.z + projectile.n;
  const a2 = target.z + target.n;
  return (barrierMeV(projectile, target) * factor * (a1 + a2)) / a2;
}

function compactNumber(value: number, locale: Locale = "en"): string {
  const rounded = Number(value.toPrecision(3));
  return locale === "es"
    ? rounded.toLocaleString("es", { useGrouping: false, maximumSignificantDigits: 3 })
    : rounded.toString();
}

export function fmtCrossSection(barn: number, locale: "en" | "es" = "en"): string {
  if (!Number.isFinite(barn) || barn < 1e-15) return "< 1 fb";
  const scales = [
    [1, "b"],
    [1e-3, "mb"],
    [1e-6, "µb"],
    [1e-9, "nb"],
    [1e-12, "pb"],
    [1e-15, "fb"],
  ] as const;
  const [scale, unit] = scales.find(([threshold]) => barn >= threshold)!;
  const value = compactNumber(barn / scale);
  return `${locale === "es" ? value.replace(".", ",") : value} ${unit}`;
}

export function fmtOneIn(probability: number, locale: "en" | "es" = "en"): string {
  if (!Number.isFinite(probability) || probability <= 0) return tr(locale, "elements.fusion.never");
  if (probability >= 0.5) return tr(locale, "elements.fusion.mostHits");
  const odds = 1 / probability;
  if (odds >= 1e12) {
    const [coefficient, exponent] = odds.toExponential(1).split("e").map(Number);
    return coefficient === 1
      ? tr(locale, "elements.fusion.oneInPower", { exponent })
      : tr(locale, "elements.fusion.oneInScaled", {
        coefficient: compactNumber(coefficient, locale),
        exponent,
      });
  }
  return tr(locale, "elements.fusion.oneIn", {
    value: Math.round(odds).toLocaleString(locale === "es" ? "es" : "en-US"),
  });
}

/** Everything small a hot light nucleus can throw off, with what it costs. */
function separations(z: number, n: number): Separation[] {
  const binding = bestBinding(z, n);
  const way = (type: Separation["type"], dz: number, dn: number): Separation[] =>
    z - dz >= 1 && n - dn >= 0 ? [{ type, energy: binding - bestBinding(dz, dn) - bestBinding(z - dz, n - dn), z: z - dz, n: n - dn }] : [];
  return [...way("n", 0, 1), ...way("p", 1, 0), ...(z + n > 4 ? way("alpha", 2, 2) : [])];
}

/** A nucleus that falls apart before anyone could see it, down to pieces that last. */
function settle(z: number, n: number): { pieces: { z: number; n: number }[]; free: Separation["type"][] } {
  const pieces: { z: number; n: number }[] = [];
  const free: Separation["type"][] = [];
  let [z1, n1] = [z, n];
  for (let k = 0; k < 8; k += 1) {
    const real = nuclide(z1, n1);
    const way = real?.decays[0];
    if (!real || (real.seconds ?? 0) >= 1e-12 || !way || !"nNpPa".includes(way)) break;
    if (way === "a") { free.push("alpha"); pieces.push({ z: 2, n: 2 }); [z1, n1] = [z1 - 2, n1 - 2]; continue; }
    const type = way === "n" || way === "N" ? "n" : "p";
    free.push(type);
    if (type === "n") n1 -= 1; else z1 -= 1;
  }
  return { pieces: [...pieces, { z: z1, n: n1 }], free };
}

function addEmission(emitted: Emission[], type: Emission["type"], count = 1): void {
  const existing = emitted.find((item) => item.type === type);
  if (existing) existing.count += count;
  else emitted.push({ type, count });
}

function formatNucleus(ref: NucleusRef): string {
  return `${ref.symbol}-${ref.z + ref.n}`;
}

function reactionProducts(residue: NucleusRef[], emitted: Emission[]): string[] {
  const products = residue.map(formatNucleus);
  for (const { type, count } of emitted) {
    if (type === "alpha") continue;
    const name = type === "gamma" ? "γ" : type;
    products.push(`${count > 1 ? `${count} ` : ""}${name}`);
  }
  return products;
}

function reactionLabel(
  projectile: NucleusRef,
  target: NucleusRef,
  compound: NucleusRef,
  residue: NucleusRef[],
  emitted: Emission[],
  locale: Locale,
): string {
  const products = reactionProducts(residue, emitted);
  return `${formatNucleus(projectile)} + ${formatNucleus(target)} → ${formatNucleus(compound)}* → ${products.length ? products.join(" + ") : tr(locale, "elements.fusion.noProduct")}`;
}

function mostHits(dominant: FusionReport["dominant"], locale: Locale): string {
  if (dominant === "bounce") return tr(locale, "elements.fusion.bounce");
  if (dominant === "quasi-fission") {
    return tr(locale, "elements.fusion.quasiFission");
  }
  if (dominant === "fusion-fission") {
    return tr(locale, "elements.fusion.fusionFission");
  }
  return tr(locale, "elements.fusion.fuses");
}

export function oneInPhrase(probability: number, locale: Locale): string {
  const value = fmtOneIn(probability, locale);
  const prefix = tr(locale, "elements.fusion.oneIn", { value: "" }).trimEnd();
  return value.startsWith(`${prefix} `) ? value.slice(prefix.length + 1) : value;
}

function failureStep(
  dominant: Exclude<FusionReport["dominant"], "fuses">,
  target: NucleusRef,
  projectile: NucleusRef,
  compound: NucleusRef,
  locale: Locale,
): NuclearStep {
  if (dominant === "fusion-fission") {
    return {
      kind: dominant,
      from: target,
      projectile,
      ...fissionProducts(compound.z, compound.n, locale),
      halfLife: "",
      caption: mostHits(dominant, locale),
    };
  }
  return {
    kind: dominant,
    from: target,
    projectile,
    to: dominant === "bounce" ? [target] : [projectile, target],
    emitted: [],
    energyMeV: 0,
    halfLife: "",
    caption: mostHits(dominant, locale),
  };
}

function fusionStep(
  target: NucleusRef,
  projectile: NucleusRef,
  compound: NucleusRef,
  excitationMeV: number,
  caption: string,
): NuclearStep {
  return {
    kind: "fusion",
    from: target,
    projectile,
    to: [compound],
    emitted: [],
    energyMeV: excitationMeV,
    halfLife: "",
    caption,
  };
}

function survivalFactor(fissility: number): number {
  const exponent = Math.max(-3, Math.min(3, -12 * (fissility - 0.72)));
  const r = 10 ** exponent;
  return r / (1 + r);
}

interface RealResult { barn: number; neutrons: number; heat: number }
/** What experiments got from this pair: the most they made, how many neutrons boiled off, and the heat it was made with. */
export function realResult(projectile: { z: number; n: number }, target: { z: number; n: number }): RealResult | undefined {
  const found = MEASURED_YIELD.find(([z1, a1, z2, a2]) => z1 === projectile.z && a1 === projectile.z + projectile.n && z2 === target.z && a2 === target.z + target.n);
  if (!found) return undefined;
  // Where the beam the laboratory used is known, the heat is counted from it with the app's own weights, so that the beam shown is theirs.
  const lab = REAL_BEAM.find(([z1, a1, z2, a2]) => z1 === projectile.z && a1 === projectile.z + projectile.n && z2 === target.z && a2 === target.z + target.n)?.[4];
  const [a1, a2] = [projectile.z + projectile.n, target.z + target.n];
  return { barn: found[4], neutrons: found[5], heat: lab === undefined ? found[6] : (lab * a2) / (a1 + a2) + fusionQ(projectile, target) };
}
/** The beam that leaves the heat with which the experiments made the most. */
export function realBeam(projectile: { z: number; n: number }, target: { z: number; n: number }): number | undefined {
  const real = realResult(projectile, target);
  if (!real) return undefined;
  const [a1, a2] = [projectile.z + projectile.n, target.z + target.n];
  return ((real.heat - fusionQ(projectile, target)) * (a1 + a2)) / a2;
}
export const fusionQ = (projectile: { z: number; n: number }, target: { z: number; n: number }): number =>
  bestBinding(projectile.z + target.z, projectile.n + target.n) - bestBinding(projectile.z, projectile.n) - bestBinding(target.z, target.n);
export function recipeBeam(recipe: FusionRecipe, projectile: Projectile): number {
  if (recipe.beam === "real") return realBeam(projectile, recipe.target) ?? beamForBarrier(projectile, recipe.target, 1);
  return "labMeV" in recipe.beam ? recipe.beam.labMeV : beamForBarrier(projectile, recipe.target, recipe.beam.barrierFactor);
}

/**
 * What the model alone makes of a pair at its best energy, measured or not: barns before and after it is brought to the experiments, and the
 * heat left over there. For holding the model against experiments that it is not allowed to look up.
 */
export function modelPeak(projectile: { z: number; n: number }, target: { z: number; n: number }): { bare: number; barn: number; heat: number } {
  let [most, heat] = [0, 34];
  for (let k = 0.9; k < 1.3; k += 0.01) {
    const report = finishReport(projectile, target, beamForBarrier(projectile, target, k), DEFAULT_LOCALE, true);
    if ((report.crossSectionBarn ?? 0) > most) [most, heat] = [report.crossSectionBarn!, report.excitationMeV];
  }
  return { bare: most, barn: projectile.z + target.z <= 84 ? most : capped(projectile, target, most, heat) * most, heat };
}
/** The share that brings the bare model to the experiments, and under what they allow for a beam this heavy. */
function capped(projectile: { z: number; n: number }, target: { z: number; n: number }, most: number, heat: number): number {
  const share = 10 ** heavyShift(projectile, target, heat);
  const ceiling = beamCeiling(projectile, target);
  return ceiling === undefined || most <= 0 ? share : Math.min(share, ceiling / most);
}
const corrections = new Map<string, number>();
/** What the bare model is multiplied by for a pair nobody has measured. */
function correction(projectile: { z: number; n: number }, target: { z: number; n: number }): number {
  if (projectile.z + target.z <= 84) return 1;
  const key = `${massKey(projectile.z, projectile.n)}+${massKey(target.z, target.n)}`;
  let share = corrections.get(key);
  if (share === undefined) {
    let [most, heat] = [0, 34];
    for (let k = 0.9; k < 1.3; k += 0.01) {
      const report = finishReport(projectile, target, beamForBarrier(projectile, target, k), DEFAULT_LOCALE, true);
      if ((report.crossSectionBarn ?? 0) > most) [most, heat] = [report.crossSectionBarn!, report.excitationMeV];
    }
    share = capped(projectile, target, most, heat);
    corrections.set(key, share);
  }
  return share;
}

function finishReport(
  projectile: { z: number; n: number },
  target: { z: number; n: number },
  beamLabMeV: number,
  locale: Locale,
  /** The bare barrier model, not yet brought to real experiments. */
  raw = false,
): FusionReport {
  const a1 = projectile.z + projectile.n;
  const a2 = target.z + target.n;
  const compoundZ = projectile.z + target.z;
  const compoundN = projectile.n + target.n;
  const compoundA = compoundZ + compoundN;
  const compound = nucleusRef(compoundZ, compoundN, locale);
  const projectileRef = nucleusRef(projectile.z, projectile.n, locale);
  const targetRef = nucleusRef(target.z, target.n, locale);
  const ecmMeV = (beamLabMeV * a2) / (a1 + a2);
  const radius = 1.4 * (Math.cbrt(a1) + Math.cbrt(a2));
  const barrier = (1.44 * projectile.z * target.z) / radius;
  const qMeV = fusionQ(projectile, target);
  const excitationMeV = ecmMeV + qMeV;
  const light = compoundA <= 20;
  const notes = [tr(locale, "elements.fusion.modelNote")];
  const steps: NuclearStep[] = [];
  let dominant: FusionReport["dominant"];
  let successPossible = true;
  let chancePerTouch = 1;
  let chancePerCollision = 0;
  let crossSectionBarn: number | undefined;
  let atomsPerDay: number | undefined;
  let plasmaMillionC: number | undefined;
  const emitted: Emission[] = [];
  let residue: NucleusRef[] = [];
  let energyReleasedMeV = 0;
  let residueReport: NucleusReport | undefined;

  // Out the way they came in is not a reaction.
  const same = (item: Separation) => {
    const [dz, dn] = item.type === "n" ? [0, 1] : item.type === "p" ? [1, 0] : [2, 2];
    return (dz === projectile.z && dn === projectile.n) || (item.z === projectile.z && item.n === projectile.n);
  };

  if (light) {
    const reducedMass = (a1 * a2 * AMU_MEV) / (a1 + a2);
    const egMeV =
      2 * reducedMass * (Math.PI * ALPHA * projectile.z * target.z) ** 2;
    const pTouch =
      ecmMeV >= barrier
        ? 1
        : ecmMeV > 0
          ? Math.exp(
              -(
                Math.sqrt(egMeV / ecmMeV) -
                Math.sqrt(egMeV / barrier)
              ),
            )
          : 0;
    dominant = pTouch < 0.5 ? "bounce" : "fuses";
    chancePerCollision = pTouch;
    plasmaMillionC = ecmMeV / BOLTZMANN_MEV_PER_K / 1e6;
    notes.push(
      tr(locale, "elements.fusion.lightFuelNote"),
    );

    const ways = separations(compoundZ, compoundN).filter((item) => !same(item) && item.energy < excitationMeV).sort((left, right) => left.energy - right.energy);
    const easiest = ways[0];
    const held = settle(compoundZ, compoundN);
    if (easiest) {
      if (ways.length > 1) notes.push(tr(locale, "elements.fusion.otherWays"));
      const rest = settle(easiest.z, easiest.n);
      addEmission(emitted, easiest.type);
      for (const type of rest.free) addEmission(emitted, type);
      for (const item of rest.pieces) if (item.z === 1 && item.n === 0) addEmission(emitted, "p");
      residue = [...(easiest.type === "alpha" ? [{ z: 2, n: 2 }] : []), ...rest.pieces].filter((item) => item.z > 1 || item.n > 0).map((item) => nucleusRef(item.z, item.n, locale));
    } else if (!held.free.length && nuclide(compoundZ, compoundN)) {
      addEmission(emitted, "gamma");
      residue = [compound];
      chancePerCollision *= 1e-4;
      dominant = "bounce";
      notes.push(tr(locale, "elements.fusion.gammaNote"));
    } else {
      successPossible = false;
      dominant = "bounce";
      chancePerCollision = 0;
      notes.push(tr(locale, compoundZ === 2 && compoundN === 0 ? "elements.fusion.sun" : "elements.fusion.nothing"));
    }
    // Loose protons weigh what they weigh; they hold nothing.
    energyReleasedMeV = successPossible ? residue.reduce((sum, item) => sum + bestBinding(item.z, item.n), 0) - bestBinding(projectile.z, projectile.n) - bestBinding(target.z, target.n) : 0;
  } else {
    const exponent = (2 * Math.PI * (ecmMeV - barrier)) / HBAR_OMEGA_MEV;
    const logOnePlusExp =
      exponent > 0
        ? exponent + Math.log1p(Math.exp(-exponent))
        : Math.log1p(Math.exp(exponent));
    const sigmaCaptureFm2 =
      ecmMeV > 0
        ? ((HBAR_OMEGA_MEV * radius ** 2) / (2 * ecmMeV)) *
          logOnePlusExp
        : 0;
    const touchFrac = Math.min(1, sigmaCaptureFm2 / (Math.PI * radius ** 2));
    const zProduct = projectile.z * target.z;
    const pCompound =
      zProduct <= 1600 ? 1 : Math.exp(-(zProduct - 1600) / 80);
    const real = raw ? undefined : realResult(projectile, target);
    const known = raw || real ? 1 : correction(projectile, target);
    // Real yields rise and fall within a few MeV: a narrow hill for a cool start, a wider one for a hot one.
    const wide = real && real.heat < 25 ? 4 : 7;
    const near = real !== undefined && Math.abs(excitationMeV - real.heat) <= wide;
    const compoundFissility = (compoundZ ** 2) / compoundA / 50.9;

    if (excitationMeV < 0) {
      successPossible = false;
      dominant = "bounce";
      chancePerTouch = 0;
    } else if (compoundFissility >= 1 && !real) {
      successPossible = false;
      dominant = "fusion-fission";
      chancePerTouch = 0;
    } else {
      let currentZ = compoundZ;
      // Light and middling nuclei throw off protons and helium as readily as neutrons. Heavy ones hold those in with their charge.
      const allWays = !real && !raw && compoundZ < 84;
      const alphas: NucleusRef[] = [];
      let currentN = compoundN;
      let remainingExcitation = excitationMeV;
      let survival = 1;
      let onlyLight = false;
      let neutronCount = 0;
      for (let index = 0; index < 10; index += 1) {
        if (currentN <= 0 || (near && neutronCount === real.neutrons)) break;
        const fissility = (currentZ ** 2) / (currentZ + currentN) / 50.9;
        if (allWays) {
          // What gets out easiest: held least, with the hill that its charge has to get over.
          const hill = (item: Separation) => { const [dz, da] = item.type === "n" ? [0, 1] : item.type === "p" ? [1, 1] : [2, 4]; return (1.44 * dz * item.z) / (1.4 * (Math.cbrt(da) + Math.cbrt(item.z + item.n))); };
          const [way] = separations(currentZ, currentN).filter((item) => item.energy + 0.8 * hill(item) < remainingExcitation && nuclide(item.z, item.n) && !(currentZ === compoundZ && currentN === compoundN && same(item))).sort((x, y) => x.energy + hill(x) - y.energy - hill(y));
          if (!way) break;
          if (way.type !== "n") {
            const kinetic = Math.min(hill(way) + 2 * Math.sqrt((10 * remainingExcitation) / (currentZ + currentN)), remainingExcitation - way.energy);
            remainingExcitation = Math.max(0, remainingExcitation - way.energy - kinetic);
            survival *= survivalFactor(fissility);
            [currentZ, currentN] = [way.z, way.n];
            addEmission(emitted, way.type);
            if (way.type === "alpha") alphas.push(nucleusRef(2, 2, locale));
            continue;
          }
        }
        const neutronSeparation =
          bestBinding(currentZ, currentN) -
          bestBinding(currentZ, currentN - 1);
        if (!near && neutronSeparation > 0 && remainingExcitation <= neutronSeparation) {
          break;
        }
        if (neutronSeparation > 0) {
          // A neutron that boils off takes twice the temperature with it.
          const kinetic = Math.min(2 * Math.sqrt((10 * remainingExcitation) / (currentZ + currentN)), Math.max(0, remainingExcitation - neutronSeparation));
          remainingExcitation = Math.max(0, remainingExcitation - neutronSeparation - kinetic);
        }
        survival *= survivalFactor(fissility);
        currentN -= 1;
        neutronCount += 1;
      }
      if (neutronCount === 0 && currentZ === compoundZ) {
        survival *= survivalFactor(compoundFissility);
        // Only what came in has the energy to leave again. That is quick, and shining the energy off is slow.
        if (allWays && projectile.z > 0) {
          survival *= 1e-4;
          onlyLight = true;
          notes.push(tr(locale, "elements.fusion.gammaNote"));
        }
      }
      if (remainingExcitation > 0.1) addEmission(emitted, "gamma");
      if (neutronCount > 0) addEmission(emitted, "n", neutronCount);
      residue = [nucleusRef(currentZ, currentN, locale), ...alphas];
      energyReleasedMeV =
        bestBinding(currentZ, currentN) +
        alphas.length * bestBinding(2, 2) -
        bestBinding(projectile.z, projectile.n) -
        bestBinding(target.z, target.n);
      if (real) {
        crossSectionBarn = real.barn * Math.exp(-(((excitationMeV - real.heat) / wide) ** 2));
        chancePerCollision = Math.min(1, crossSectionBarn / (0.01 * Math.PI * radius ** 2));
        chancePerTouch = touchFrac > 0 ? Math.min(1, chancePerCollision / touchFrac) : 0;
      } else {
        chancePerTouch = Math.min(1, pCompound * survival * known);
        chancePerCollision = touchFrac * chancePerTouch;
        crossSectionBarn = sigmaCaptureFm2 * 0.01 * chancePerTouch;
      }
      if (compoundZ > 84) notes.push(tr(locale, real ? "elements.fusion.realNote" : "elements.fusion.heavyNote", { n: TYPICAL_MISS, worst: WORST_MISS }));
      atomsPerDay = crossSectionBarn * 5.184e11;

      if (ecmMeV < 0.999 * barrier || onlyLight) dominant = "bounce";
      else if (pCompound < 0.5) dominant = "quasi-fission";
      else if (survival < 0.5) dominant = "fusion-fission";
      else dominant = "fuses";
    }

    if (!successPossible) {
      chancePerCollision = 0;
      crossSectionBarn = 0;
      atomsPerDay = 0;
      energyReleasedMeV = 0;
    }
  }

  if (residue.length === 0) energyReleasedMeV = 0;

  const residueMeasured =
    residue.length > 0 &&
    residue.every((item) => nuclide(item.z, item.n)?.weighed);
  if (residue.length === 1) {
    residueReport = analyzeNucleus(residue[0].z, residue[0].n, locale);
  }
  if (residue.some((item) => item.z >= 119)) {
    const predictedZ = Math.max(...residue.map((item) => item.z));
    notes.push(
      tr(locale, "elements.fusion.noLabElement", { z: predictedZ }),
    );
  }
  if (
    residue.some((item) => {
      const report = analyzeNucleus(item.z, item.n, locale);
      return !report.bound || report.halfLifeSeconds < 1e-14;
    })
  ) {
    notes.push(tr(locale, "elements.fusion.instantFallApart"));
  }

  const reaction = reactionLabel(
    projectileRef,
    targetRef,
    compound,
    residue,
    emitted,
    locale,
  );
  const products = reactionProducts(residue, emitted);
  const successCaption = tr(locale, chancePerCollision >= 0.5 ? "elements.fusion.successMost" : "fusion.successCaption", {
    odds: oneInPhrase(chancePerCollision, locale),
    products: products.join(" + ") || tr(locale, "elements.fusion.compoundForms"),
  });
  if (dominant !== "fuses") {
    steps.push(failureStep(dominant, targetRef, projectileRef, compound, locale));
  }
  if (successPossible && chancePerCollision >= 1e-30) {
    steps.push(
      fusionStep(
        targetRef,
        projectileRef,
        compound,
        excitationMeV,
        successCaption,
      ),
    );
    steps.push({
      kind: "evaporation",
      from: compound,
      projectile: projectileRef,
      to: residue,
      emitted,
      energyMeV: energyReleasedMeV,
      halfLife:
        residue.length === 1
          ? (((state) => (state === undefined ? undefined : lastsText(state, true, locale)))(madeSeconds(projectile, target, residue[0])) ??
            measuredHalfLife(residue[0].z, residue[0].n, locale) ??
            residueReport?.halfLife ??
            "")
          : "",
      caption: tr(locale, "elements.fusion.compoundCools", {
        products: products.join(" + ") || tr(locale, "elements.fusion.noResidue"),
      }),
    });
  }

  return {
    light,
    reaction,
    dominant,
    successPossible,
    headline:
      dominant === "fuses"
        ? mostHits(dominant, locale)
        : `${mostHits(dominant, locale)}${successPossible && chancePerCollision >= 1e-30 ? ` ${successCaption}` : ""}`,
    barrierMeV: barrier,
    ecmMeV,
    qMeV,
    excitationMeV,
    emitted,
    energyReleasedMeV,
    chancePerCollision,
    chancePerTouch,
    ...(crossSectionBarn === undefined ? {} : { crossSectionBarn }),
    ...(atomsPerDay === undefined ? {} : { atomsPerDay }),
    ...(plasmaMillionC === undefined ? {} : { plasmaMillionC }),
    residue,
    ...(residueReport ? { residueReport } : {}),
    residueMeasured,
    notes,
    steps,
  };
}

export function fuse(
  projectile: { z: number; n: number },
  target: { z: number; n: number },
  beamLabMeV: number,
  locale: Locale = DEFAULT_LOCALE,
): FusionReport {
  return finishReport(projectile, target, Math.max(0, beamLabMeV), locale);
}
