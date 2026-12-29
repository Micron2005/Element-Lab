// Semi-empirical (liquid-drop) mass formula, coefficients in MeV (Krane).
import { DEFAULT_LOCALE, tr, type Locale } from "./i18n";
import { ELEMENT_NAMES_EN } from "./i18n/data/en/elements";
import { ELEMENT_NAMES_ES } from "./i18n/data/es/elements";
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

const MN = 939.565, MH = 938.783, ME = 0.511, B_HE4 = 28.296;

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
  sn: number;
  sp: number;
  fissility: number;
  magicZ: boolean;
  magicN: boolean;
  bound: boolean;
  modes: string[];
  modeIds: NuclearModeId[];
  verdict: string;
  halfLife: string;
  halfLifeSeconds: number;
}

type NuclearModeId =
  | "neutron-drip"
  | "proton-drip"
  | "instant-fission"
  | "spontaneous-fission"
  | "alpha"
  | "beta-minus"
  | "beta-plus";

function fmtSeconds(s: number, locale: Locale = DEFAULT_LOCALE) {
  if (!isFinite(s)) return tr(locale, "elements.time.stable");
  if (s < 1e-21) return tr(locale, "elements.time.instant");
  if (s < 1e-6) return `~${s.toExponential(0)} s`;
  if (s < 1) return `~${(s * 1000).toPrecision(2)} ms`;
  if (s < 3600) return `~${s.toPrecision(2)} s`;
  if (s < 86400 * 365) return `~${(s / 3600).toPrecision(2)} ${tr(locale, "elements.time.hours")}`;
  const y = s / (86400 * 365.25);
  return y > 1e9
    ? `~${y.toExponential(1)} ${tr(locale, "elements.time.years")}`
    : `~${y.toPrecision(2)} ${tr(locale, "elements.time.years")}`;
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

export function analyzeNucleus(z: number, n: number, locale: Locale = DEFAULT_LOCALE): NucleusReport {
  const a = z + n;
  const B = bindingEnergy(z, n);
  const el = elementName(z);
  const qAlpha = z > 2 && n > 2 ? bindingEnergy(z - 2, n - 2) + B_HE4 - B : -99;
  // Q(beta-) = M(Z,N) - M(Z+1,N-1) using atomic masses.
  const qBetaMinus = n > 0 ? bindingEnergy(z + 1, n - 1) - B + (MN - MH) : -99;
  const qBetaPlus = z > 1 ? bindingEnergy(z - 1, n + 1) - B - (MN - MH) - 2 * ME : -99;
  const sn = n > 0 ? B - bindingEnergy(z, n - 1) : 0;
  const sp = z > 1 ? B - bindingEnergy(z - 1, n) : 0;
  const fissility = (z * z) / a / 50.9;
  const leak = sp <= 0 && z >= 30 ? protonLeak(z, a, Math.max(0.01, -sp)) : sp <= 0 ? 0 : Infinity;
  const bound = sn > 0 && B > 0 && leak > 1e-6;

  const modeIds: NuclearModeId[] = [];
  if (!bound) modeIds.push(sn <= 0 ? "neutron-drip" : "proton-drip");
  if (fissility >= 1) modeIds.push("instant-fission");
  else if (fissility > 0.75) modeIds.push("spontaneous-fission");
  if (qAlpha > 0 && a > 100) modeIds.push("alpha");
  if (qBetaMinus > 0) modeIds.push("beta-minus");
  if (qBetaPlus > 0) modeIds.push("beta-plus");
  const modeMessageKeys = {
    "neutron-drip": "elements.mode.neutronDrip",
    "proton-drip": "elements.mode.protonDrip",
    "instant-fission": "elements.mode.instantFission",
    "spontaneous-fission": "elements.mode.spontaneousFission",
    alpha: "elements.mode.alpha",
    "beta-minus": "elements.mode.betaMinus",
    "beta-plus": "elements.mode.betaPlus",
  } as const;
  if (bound && leak < 1e6) modeIds.push("proton-drip");
  const modes = modeIds.map((id) => tr(
    locale,
    modeMessageKeys[id],
    id === "alpha" ? { q: qAlpha.toFixed(1) } : undefined,
  ));

  let halfS = leak;
  if (!bound || fissility >= 1) halfS = 1e-22;
  else {
    if (qAlpha > 0 && a > 100) {
      // Viola-Seaborg systematics (Sobiczewski 1989 coefficients).
      const log10T = (1.66175 * z - 8.5166) / Math.sqrt(qAlpha) - 0.20228 * z - 33.9069;
      halfS = Math.min(halfS, 10 ** log10T);
    }
    const qb = Math.max(qBetaMinus, qBetaPlus);
    if (qb > 0) halfS = Math.min(halfS, 10 ** (4 - 2.5 * Math.log10(Math.max(qb, 0.05))));
    if (fissility > 0.75) {
      const shell = MAGIC.includes(n) || MAGIC.includes(z) || (z >= 112 && z <= 126 && n >= 178 && n <= 190);
      const fissionS = 10 ** (40 * (1 - fissility) - 7 + (shell ? 6 : 0));
      halfS = Math.min(halfS, fissionS);
    }
  }

  const sz = stableZ(a);
  const stableN = Math.round(a - sz);
  const nearIsland = z >= 112 && z <= 126 && n >= 176 && n <= 190;
  const verdictKey = !bound
    ? "elements.verdict.unbound"
    : fissility >= 1
      ? "elements.verdict.repulsion"
      : !isFinite(halfS) || halfS > 3e16
        ? "elements.verdict.stable"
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
    sn,
    sp,
    fissility,
    magicZ: MAGIC.includes(z),
    magicN: MAGIC.includes(n),
    bound,
    modes,
    modeIds,
    verdict,
    halfLife: fmtSeconds(halfS, locale),
    halfLifeSeconds: halfS,
  };
}
