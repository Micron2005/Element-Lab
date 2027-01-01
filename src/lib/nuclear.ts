// What was measured (nuclides.ts), and beyond it the semi-empirical (liquid-drop) mass formula, coefficients in MeV (Krane).
import { DEFAULT_LOCALE, tr, type Locale, type MessageKey } from "./i18n";
import { ELEMENT_NAMES_EN } from "./i18n/data/en/elements";
import { ELEMENT_NAMES_ES } from "./i18n/data/es/elements";
import { kindsOf, nuclide, YEAR, type Decay } from "./nuclides";
const aV = 15.75, aS = 17.8, aC = 0.711, aA = 23.7, aP = 11.18;
const MAGIC = [2, 8, 20, 28, 50, 82, 126, 184];

export const SYMBOLS = (
  "H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og"
).split(" ");

export const NAMES = ELEMENT_NAMES_EN;

const ROOTS = ["nil", "un", "bi", "tri", "quad", "pent", "hex", "sept", "oct", "enn"];

export function elementName(z: number) {
  if (z >= 1 && z <= 118) return { name: NAMES[z - 1], symbol: SYMBOLS[z - 1], known: true };
  const digits = String(z).split("").map(Number);
  let name = digits.map((d) => ROOTS[d]).join("") + "ium";
  name = name.replace("biium", "bium").replace("triium", "trium").replace("ennnil", "ennil");
  const symbol = digits.map((d) => ROOTS[d][0]).join("");
  return {
    name: name[0].toUpperCase() + name.slice(1),
    symbol: symbol[0].toUpperCase() + symbol.slice(1),
    known: false,
  };
}

export function localizeElementName(z: number, locale: Locale = DEFAULT_LOCALE): string {
  const english = elementName(z).name;
  if (locale !== "es") return english;
  if (z >= 1 && z <= ELEMENT_NAMES_EN.length) return ELEMENT_NAMES_ES[z];
  return english.replace(/ium$/i, "io");
}

export function bindingEnergy(z: number, n: number) {
  const a = z + n;
  if (z < 1 || n < 0 || a < 2) return 0;
  const pair = z % 2 === 0 && n % 2 === 0 ? aP : z % 2 === 1 && n % 2 === 1 ? -aP : 0;
  return (
    aV * a -
    aS * Math.cbrt(a * a) -
    (aC * z * (z - 1)) / Math.cbrt(a) -
    (aA * (a - 2 * z) ** 2) / a +
    pair / Math.sqrt(a)
  );
}

const MN = 939.565, MH = 938.783, ME = 0.511;

const borrowed = new Map<string, number>();
/**
 * What holds a nucleus together, in MeV: measured where it was. Where it was not, the formula, moved by as much as it is wrong for the
 * nearest nuclei that were, so that the two can be set against each other.
 */
export function bestBinding(z: number, n: number): number {
  if (z < 1) return 0;
  const own = nuclide(z, n);
  if (own) return own.binding;
  const key = `${z},${n}`;
  let off = borrowed.get(key);
  if (off === undefined) {
    const near: [distance: number, off: number][] = [];
    for (let z1 = Math.max(8, Math.min(118, z) - 8); z1 <= Math.min(118, z + 8); z1 += 1) for (const [n1, kind] of kindsOf(z1)) near.push([(z1 - z) ** 2 + (n1 - n) ** 2, kind.binding - bindingEnergy(z1, n1)]);
    near.sort((a, b) => a[0] - b[0]);
    const best = near.slice(0, 8);
    const total = best.reduce((sum, [distance]) => sum + 1 / distance, 0);
    off = total ? best.reduce((sum, [distance, wrong]) => sum + wrong / distance, 0) / total : 0;
    borrowed.set(key, off);
  }
  return bindingEnergy(z, n) + off;
}

/** Most stable Z for a given mass number (beta-stability line). */
export function stableZ(a: number) {
  return a / (2 + 0.0155 * Math.cbrt(a * a));
}

export interface NucleusReport {
  z: number;
  n: number;
  a: number;
  name: string;
  symbol: string;
  known: boolean;
  bindingMeV: number;
  perNucleonMeV: number;
  stableN: number;
  qAlpha: number;
  qBetaMinus: number;
  qBetaPlus: number;
  /** The same, when the nucleus swallows one of its own electrons and needs no energy to make a positron. */
  qCapture: number;
  sn: number;
  sp: number;
  fissility: number;
  magicZ: boolean;
  magicN: boolean;
  bound: boolean;
  /** The half-life was measured, not estimated. */
  timed: boolean;
  modes: string[];
  modeIds: NuclearModeId[];
  verdict: string;
  halfLife: string;
  halfLifeSeconds: number;
}

export type NuclearModeId =
  | "neutron-drip"
  | "proton-drip"
  | "instant-fission"
  | "spontaneous-fission"
  | "alpha"
  | "beta-minus"
  | "beta-plus"
  | "two-neutrons"
  | "two-protons"
  | "double-beta"
  | "double-capture";

/** Half-lives in words. An estimate gets a ~ and fewer digits. */
export function lastsText(seconds: number, timed: boolean, locale: Locale = DEFAULT_LOCALE): string {
  if (!Number.isFinite(seconds)) return tr(locale, "elements.time.stable");
  if (seconds < 1e-21) return tr(locale, "elements.time.instant");
  const [unit, size] = seconds < 1e-6 ? ["seconds", 1] : seconds < 1e-3 ? ["us", 1e-6] : seconds < 1 ? ["ms", 1e-3] : seconds < 120 ? ["seconds", 1] : seconds < 7200 ? ["minutes", 60]
    : seconds < 172800 ? ["hours", 3600] : seconds < 2 * YEAR ? ["days", 86400] : ["years", YEAR];
  const amount = seconds / Number(size);
  const words = locale === "es" ? "es" : "en-US";
  const digits = timed ? 3 : 2;
  const exponent = Math.floor(Math.log10(Number(amount.toPrecision(digits))));
  const value = exponent >= 6 || exponent < -3
    ? `${Number((amount / 10 ** exponent).toPrecision(digits)).toLocaleString(words)}×10^${exponent}`
    : amount.toLocaleString(words, { maximumSignificantDigits: digits });
  return `${timed ? "" : "~"}${tr(locale, `elements.measured.${unit}` as MessageKey, { value })}`;
}

/**
 * A proton with nothing to hold it still has to get through the wall of electric push around a heavy nucleus, and that can take long. Seconds,
 * from the chance of getting through at each try (WKB, no spin). Set against real ones: bismuth-185 lasts 58 millionths of a second.
 */
function protonLeak(z: number, a: number, energy: number): number {
  const radius = 1.2 * (1 + Math.cbrt(a - 1));
  const wall = (1.44 * (z - 1)) / radius;
  if (energy >= wall) return 1e-22;
  const x = energy / wall;
  const wave = Math.sqrt(((2 * 938.3 * (a - 1)) / a) * energy) / 197.327;
  const through = 2 * wave * ((1.44 * (z - 1)) / energy) * (Math.acos(Math.sqrt(x)) - Math.sqrt(x * (1 - x)));
  return 1e-21 * Math.exp(Math.min(120, through));
}

const MODE: Record<Decay, NuclearModeId> = {
  b: "beta-minus", e: "beta-plus", a: "alpha", f: "spontaneous-fission", n: "neutron-drip", N: "two-neutrons", p: "proton-drip", P: "two-protons", d: "double-beta", D: "double-capture",
};
const MODE_KEY = {
  "neutron-drip": "elements.mode.neutronDrip",
  "proton-drip": "elements.mode.protonDrip",
  "two-neutrons": "elements.mode.twoNeutrons",
  "two-protons": "elements.mode.twoProtons",
  "instant-fission": "elements.mode.instantFission",
  "spontaneous-fission": "elements.mode.spontaneousFission",
  alpha: "elements.mode.alpha",
  "beta-minus": "elements.mode.betaMinus",
  "beta-plus": "elements.mode.betaPlus",
  "double-beta": "elements.mode.doubleBeta",
  "double-capture": "elements.mode.doubleBeta",
} as const satisfies Record<NuclearModeId, MessageKey>;
/** Losing a particle this fast, it was never one nucleus. */
const HELD = 1e-12;

/** Protons and neutrons are counted: whole, and never fewer than none. Anything else is read as the nearest count there can be. */
const count = (value: number, least: number) => (Number.isFinite(value) ? Math.max(least, Math.round(value)) : least);
export function analyzeNucleus(protons: number, neutrons: number, locale: Locale = DEFAULT_LOCALE): NucleusReport {
  // The page only sends counts. Asked for a negative number or one that is none, it answers for the nearest real nucleus and does not break.
  const [z, n] = [count(protons, 0), count(neutrons, 0)];
  const a = z + n;
  const real = nuclide(z, n);
  const B = bestBinding(z, n);
  const el = elementName(z);
  const qAlpha = z > 2 && n > 1 ? bestBinding(z - 2, n - 2) + bestBinding(2, 2) - B : -99;
  // Q(beta-) = M(Z,N) - M(Z+1,N-1) using atomic masses.
  const qBetaMinus = n > 0 ? bestBinding(z + 1, n - 1) - B + (MN - MH) : -99;
  const qCapture = z > 1 ? bestBinding(z - 1, n + 1) - B - (MN - MH) : -99;
  const qBetaPlus = qCapture - 2 * ME;
  const sn = n > 0 ? B - bestBinding(z, n - 1) : 0;
  const sp = z > 1 ? B - bestBinding(z - 1, n) : 0;
  const fissility = (z * z) / a / 50.9;

  // The quickest way comes first.
  let ways: [NuclearModeId, number][] = [];
  let bound: boolean;
  let halfS: number;
  let timed = false;
  const falls = real?.decays.length && "nNpP".includes(real.decays[0]);
  if (real && (real.seconds !== undefined || falls)) {
    halfS = real.seconds ?? 0;
    timed = real.timed;
    bound = !(falls && halfS < HELD);
    ways = real.decays.map((decay) => [MODE[decay], halfS]);
  } else {
    const leak = sp <= 0 && z >= 30 ? protonLeak(z, a, Math.max(0.01, -sp)) : sp <= 0 && z > 1 ? 0 : Infinity;
    bound = (n === 0 ? z === 1 : sn > 0 && B > 0) && leak > 1e-6;
    if (!bound) ways.push([sn <= 0 && n > 0 ? "neutron-drip" : "proton-drip", 1e-22]);
    else if (leak < 1e6) ways.push(["proton-drip", leak]);
    if (fissility >= 1) ways.push(["instant-fission", 1e-22]);
    else if (fissility > 0.75) {
      const shell = MAGIC.includes(n) || MAGIC.includes(z) || (z >= 112 && z <= 126 && n >= 178 && n <= 190);
      ways.push(["spontaneous-fission", 10 ** (40 * (1 - fissility) - 7 + (shell ? 6 : 0))]);
    }
    // Viola-Seaborg systematics (Sobiczewski 1989 coefficients).
    if (qAlpha > 0 && a > 100) ways.push(["alpha", 10 ** ((1.66175 * z - 8.5166) / Math.sqrt(qAlpha) - 0.20228 * z - 33.9069)]);
    const beta = (q: number) => 10 ** (4 - 2.5 * Math.log10(Math.max(q, 0.05)));
    if (qBetaMinus > 0) ways.push(["beta-minus", beta(qBetaMinus)]);
    if (qBetaPlus > 0) ways.push(["beta-plus", beta(qBetaPlus)]);
    ways.sort((x, y) => x[1] - y[1]);
    halfS = ways[0]?.[1] ?? Infinity;
  }
  const modeIds = ways.map(([id]) => id);
  const modes = [...new Set(modeIds.map((id) => tr(locale, MODE_KEY[id], id === "alpha" ? { q: Number(qAlpha.toFixed(1)).toLocaleString(locale === "es" ? "es" : "en-US", { minimumFractionDigits: 1 }) } : undefined)))];

  const sz = stableZ(a);
  const stableN = Math.round(a - sz);
  const nearIsland = !real && z >= 112 && z <= 126 && n >= 176 && n <= 190;
  const verdictKey = !bound
    ? "elements.verdict.unbound"
    : fissility >= 1 && !real
      ? "elements.verdict.repulsion"
      : !isFinite(halfS)
        ? "elements.verdict.stable"
        : halfS > 1.5e16
          ? "elements.verdict.slow"
        : halfS > 1
          ? "elements.verdict.study"
          : halfS > 1e-6
            ? "elements.verdict.shortLived"
            : "elements.verdict.instant";
  const verdict = `${tr(locale, verdictKey)}${nearIsland ? ` ${tr(locale, "elements.verdict.island")}` : ""}`;

  return {
    z,
    n,
    a,
    name: localizeElementName(z, locale),
    symbol: el.symbol,
    known: el.known,
    bindingMeV: B,
    perNucleonMeV: a ? B / a : 0,
    stableN,
    qAlpha,
    qBetaMinus,
    qBetaPlus,
    qCapture,
    sn,
    sp,
    fissility,
    magicZ: MAGIC.includes(z),
    magicN: MAGIC.includes(n),
    bound,
    timed,
    modes,
    modeIds,
    verdict,
    halfLife: lastsText(halfS, timed, locale),
    halfLifeSeconds: halfS,
  };
}
