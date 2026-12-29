import { LATER_HALF_LIFE } from "./heavyData";
import { NUCLIDE_ROWS } from "./nuclides.data";

/** What was really measured about a nucleus. Anything not in here has to be worked out by the simple model in `nuclear.ts`. */

const MN = 8.071318;
const MH = 7.288971;
const UNIT: Record<string, number> = {
  Yy: 1e24, Zy: 1e21, Ey: 1e18, Py: 1e15, Ty: 1e12, Gy: 1e9, My: 1e6, ky: 1e3, y: 1,
};
const SECOND: Record<string, number> = { d: 86400, h: 3600, m: 60, s: 1, ms: 1e-3, us: 1e-6, ns: 1e-9, ps: 1e-12, fs: 1e-15, as: 1e-18, zs: 1e-21, ys: 1e-24 };
export const YEAR = 31556926;

/** b, e: beta minus and plus (or an electron swallowed). a: alpha. f: splits. n, p: loses one; N, P: more than one. d, D: two betas at once. */
export type Decay = "b" | "e" | "a" | "f" | "n" | "N" | "p" | "P" | "d" | "D";
export interface Nuclide {
  /** All that holds it together, in MeV. */
  binding: number;
  /** Its weight is an estimate from its neighbours. */
  weighed: boolean;
  /** Infinity when nobody has seen it decay. Not there when nobody knows. */
  seconds?: number;
  /** The half-life itself was measured. */
  timed: boolean;
  /** How it decays, the usual way first. */
  decays: Decay[];
}

/** How these decay is well known, but the list gives only a half-life. */
const KNOWN_WAYS: Record<string, string> = { "11,7": "p", "71,80": "pe", "75,94": "ea", "78,104": "ea", "82,111": "e", "94,138": "ea", "100,141": "fa", "107,158": "a" };
let table: Map<number, Nuclide>[] | null = null;
function rows(): Map<number, Nuclide>[] {
  if (table) return table;
  const later = new Map(LATER_HALF_LIFE.map(([z, n, seconds]) => [`${z},${n}`, seconds]));
  table = NUCLIDE_ROWS.map((row, z) => {
    const [from, ...entries] = row.split(";");
    const own = new Map<number, Nuclide>();
    entries.forEach((entry, k) => {
      if (!entry) return;
      const n = Number(from) + k;
      const [mass, time, decays] = entry.split(",");
      const guessed = time.startsWith("~");
      const [, amount, unit] = /^~?([\d.]+)(\w+)$/.exec(time) ?? [];
      const found = later.get(`${z},${n}`);
      own.set(n, {
        binding: z * MH + n * MN - Number(mass.replace("~", "")) / 1000,
        weighed: !mass.endsWith("~"),
        seconds: found ?? (time === "*" ? Infinity : time === "0" ? 0 : unit ? Number(amount) * (UNIT[unit] ? UNIT[unit] * YEAR : SECOND[unit]) : undefined),
        timed: found !== undefined || (time !== "" && !guessed),
        decays: [...(decays || KNOWN_WAYS[`${z},${n}`] || "")] as Decay[],
      });
    });
    return own;
  });
  return table;
}

export const nuclide = (z: number, n: number): Nuclide | undefined => rows()[z]?.get(n);
/** Everything there is of one element. */
export const kindsOf = (z: number): ReadonlyMap<number, Nuclide> => rows()[z] ?? new Map();
