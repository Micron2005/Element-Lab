import { analyzeNucleus, bestBinding, elementName, localizeElementName } from "./nuclear";
import { DEFAULT_LOCALE, tr, type Locale } from "./i18n";

export type NuclearStepKind = "stable" | "neutron-drip" | "proton-drip" | "fission" | "alpha" | "beta-minus" | "beta-plus" | "neutron-capture" | "knock-out" | "bounce" | "quasi-fission" | "fusion-fission" | "fusion" | "evaporation";
export interface NucleusRef { z: number; n: number; symbol: string; name: string }
export interface Emission { type: "n" | "p" | "alpha" | "e-" | "e+" | "gamma" | "neutrino"; count: number }
export interface NuclearStep { kind: NuclearStepKind; from: NucleusRef; to: NucleusRef[]; emitted: Emission[]; energyMeV: number; halfLife: string; caption: string; projectile?: NucleusRef }

function assertNucleus(z: number, n: number, locale: Locale = DEFAULT_LOCALE): void {
  if (!Number.isInteger(z) || z < 1 || !Number.isInteger(n) || n < 0) {
    throw new RangeError(tr(locale, "elements.scene.invalidInput"));
  }
}

export function nucleusRef(z: number, n: number, locale: Locale = DEFAULT_LOCALE): NucleusRef {
  const element = elementName(z);
  return {
    z,
    n,
    symbol: element.symbol,
    name: `${localizeElementName(z, locale)}-${z + n}`,
  };
}

export function fissionProducts(z: number, n: number, locale: Locale = DEFAULT_LOCALE): {
  to: NucleusRef[];
  emitted: Emission[];
  energyMeV: number;
} {
  const neutronCount = z + n >= 240 ? 3 : 2;
  const z1 = Math.round(0.42 * z);
  const z2 = z - z1;
  const n1 = Math.round(((n - neutronCount) * z1) / z);
  const n2 = n - neutronCount - n1;
  const energyMeV =
    bestBinding(z1, n1) +
    bestBinding(z2, n2) -
    bestBinding(z, n);
  return {
    to: [nucleusRef(z1, n1, locale), nucleusRef(z2, n2, locale)],
    emitted: [{ type: "n", count: neutronCount }],
    energyMeV,
  };
}

function stableStep(z: number, n: number, halfLife: string, locale: Locale): NuclearStep {
  const nucleus = nucleusRef(z, n, locale);
  return {
    kind: "stable",
    from: nucleus,
    to: [nucleus],
    emitted: [],
    energyMeV: 0,
    halfLife,
    caption: tr(locale, "elements.scene.stable", { name: nucleus.name }),
  };
}

function stepForMode(z: number, n: number, locale: Locale): NuclearStep {
  const report = analyzeNucleus(z, n, locale);
  const from = nucleusRef(z, n, locale);
  const mode = report.modeIds[0];
  if (!mode) return stableStep(z, n, report.halfLife, locale);

  if (mode === "two-neutrons" || mode === "two-protons") {
    const out = mode === "two-neutrons";
    if (out ? n < 2 : z < 3) return stableStep(z, n, report.halfLife, locale);
    const to = out ? nucleusRef(z, n - 2, locale) : nucleusRef(z - 2, n, locale);
    return {
      kind: out ? "neutron-drip" : "proton-drip",
      from,
      to: [to],
      emitted: [{ type: out ? "n" : "p", count: 2 }],
      energyMeV: Math.max(0, bestBinding(to.z, to.n) - bestBinding(z, n)),
      halfLife: report.halfLife,
      caption: tr(locale, out ? "elements.scene.twoNeutrons" : "elements.scene.twoProtons", { from: from.name, to: to.name }),
    };
  }

  if (mode === "double-beta" || mode === "double-capture") {
    const minus = mode === "double-beta";
    const to = minus ? nucleusRef(z + 2, n - 2, locale) : nucleusRef(z - 2, n + 2, locale);
    return {
      kind: minus ? "beta-minus" : "beta-plus",
      from,
      to: [to],
      emitted: minus ? [{ type: "e-", count: 2 }, { type: "neutrino", count: 2 }] : [{ type: "neutrino", count: 2 }],
      energyMeV: bestBinding(to.z, to.n) - bestBinding(z, n) + (minus ? 2 : -2) * 0.782,
      halfLife: report.halfLife,
      caption: tr(locale, minus ? "elements.scene.doubleBeta" : "elements.scene.doubleCapture", { from: from.name, to: to.name }),
    };
  }

  if (mode === "neutron-drip") {
    if (n === 0) return stableStep(z, n, report.halfLife, locale);
    const to = nucleusRef(z, n - 1, locale);
    return {
      kind: "neutron-drip",
      from,
      to: [to],
      emitted: [{ type: "n", count: 1 }],
      energyMeV: Math.abs(report.sn),
      halfLife: report.halfLife,
      caption: tr(locale, "elements.scene.neutronDrip", { from: from.name, to: to.name }),
    };
  }

  if (mode === "proton-drip") {
    if (z <= 1) return stableStep(z, n, report.halfLife, locale);
    const to = nucleusRef(z - 1, n, locale);
    return {
      kind: "proton-drip",
      from,
      to: [to],
      emitted: [{ type: "p", count: 1 }],
      energyMeV: Math.abs(report.sp),
      halfLife: report.halfLife,
      caption: tr(locale, "elements.scene.protonDrip", { from: from.name, to: to.name }),
    };
  }

  if (mode === "instant-fission" || mode === "spontaneous-fission") {
    const fission = fissionProducts(z, n, locale);
    return {
      kind: "fission",
      from,
      ...fission,
      halfLife: report.halfLife,
      caption: tr(locale, "elements.scene.fission", { from: from.name, products: fission.to.map((fragment) => fragment.name).join(" + ") }),
    };
  }

  if (mode === "alpha") {
    if (z <= 2 || n < 2) return stableStep(z, n, report.halfLife, locale);
    const to = nucleusRef(z - 2, n - 2, locale);
    return {
      kind: "alpha",
      from,
      to: [to],
      emitted: [{ type: "alpha", count: 1 }],
      energyMeV: report.qAlpha,
      halfLife: report.halfLife,
      caption: tr(locale, "elements.scene.alpha", { from: from.name, to: to.name }),
    };
  }

  if (mode === "beta-minus") {
    if (n <= 0) return stableStep(z, n, report.halfLife, locale);
    const to = nucleusRef(z + 1, n - 1, locale);
    return {
      kind: "beta-minus",
      from,
      to: [to],
      emitted: [
        { type: "e-", count: 1 },
        { type: "neutrino", count: 1 },
      ],
      energyMeV: report.qBetaMinus,
      halfLife: report.halfLife,
      caption: tr(locale, "elements.scene.betaMinus", { from: from.name, to: to.name }),
    };
  }

  if (mode === "beta-plus") {
    if (z <= 1) return stableStep(z, n, report.halfLife, locale);
    const to = nucleusRef(z - 1, n + 1, locale);
    return {
      kind: "beta-plus",
      from,
      to: [to],
      // Without the energy to make a positron, it can only swallow an electron.
      emitted: report.qBetaPlus > 0 ? [{ type: "e+", count: 1 }, { type: "neutrino", count: 1 }] : [{ type: "neutrino", count: 1 }],
      energyMeV: report.qBetaPlus > 0 ? report.qBetaPlus : Math.max(0, report.qCapture),
      halfLife: report.halfLife,
      caption: tr(locale, report.qBetaPlus > 0 ? "elements.scene.betaPlus" : "elements.scene.capturesElectron", { from: from.name, to: to.name }),
    };
  }

  return stableStep(z, n, report.halfLife, locale);
}

export function decayChain(z: number, n: number, maxSteps = 8, locale: Locale = DEFAULT_LOCALE): NuclearStep[] {
  assertNucleus(z, n, locale);
  const steps: NuclearStep[] = [];
  const limit = Math.max(0, Math.floor(maxSteps));
  let currentZ = z;
  let currentN = n;
  for (let index = 0; index < limit; index += 1) {
    const step = stepForMode(currentZ, currentN, locale);
    steps.push(step);
    if (step.kind === "stable" || step.kind === "fission") break;
    const daughter = step.to[0];
    currentZ = daughter.z;
    currentN = daughter.n;
  }
  return steps;
}

/** Light nuclei that a slow neutron breaks a piece off, far more often than they keep it. What leaves, by protons and neutrons of the target. */
const KNOCKS: Record<string, "alpha" | "p"> = { "2,1": "p", "3,3": "alpha", "4,3": "p", "5,5": "alpha", "7,7": "p", "11,11": "p" };

export function neutronHit(z: number, n: number, locale: Locale = DEFAULT_LOCALE): NuclearStep {
  assertNucleus(z, n, locale);
  const from = nucleusRef(z, n, locale);
  const compoundN = n + 1;
  const compound = analyzeNucleus(z, compoundN, locale);
  // A slow neutron splits it when the energy it brings is above the wall that keeps the two halves together, about 6 MeV: uranium-235, not 238.
  if (z > 100 || (z >= 90 && compound.sn > 5.9)) {
    const fission = fissionProducts(z, compoundN, locale);
    return {
      kind: "fission",
      from,
      ...fission,
      energyMeV: fission.energyMeV + compound.sn,
      // It splits at once. Left alone, the same nucleus could last millions of years.
      halfLife: "",
      caption: tr(locale, "elements.scene.neutronFission", { from: from.name, products: fission.to.map((fragment) => fragment.name).join(" + ") }),
    };
  }
  const out = KNOCKS[`${z},${n}`];
  if (out) {
    const left = out === "alpha" ? nucleusRef(z - 2, compoundN - 2, locale) : nucleusRef(z - 1, compoundN, locale);
    return {
      kind: "knock-out",
      from,
      to: [left],
      emitted: [{ type: out, count: 1 }],
      energyMeV: bestBinding(left.z, left.n) + (out === "alpha" ? bestBinding(2, 2) : 0) - bestBinding(z, n),
      halfLife: analyzeNucleus(left.z, left.n, locale).halfLife,
      caption: tr(locale, out === "alpha" ? "elements.scene.knocksAlpha" : "elements.scene.knocksProton", { from: from.name, to: left.name }),
    };
  }
  // One more would fall straight out again, so a slow neutron only bounces off.
  if (compound.sn <= 0) {
    return { kind: "bounce", from, to: [from], emitted: [], energyMeV: 0, halfLife: analyzeNucleus(z, n, locale).halfLife, caption: tr(locale, "elements.scene.neutronBounces", { from: from.name }) };
  }
  const to = nucleusRef(z, compoundN, locale);
  return {
    kind: "neutron-capture",
    from,
    to: [to],
    emitted: [{ type: "gamma", count: 1 }],
    energyMeV: compound.sn,
    halfLife: compound.halfLife,
    caption: tr(locale, "elements.scene.capture", { from: from.name, to: to.name }),
  };
}
