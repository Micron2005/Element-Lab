import type { Family } from "../build/materials";
import type { Stock } from "../build/mixes";
import type { Part, Vec } from "../build/types";
import { even, grained, type Stuff } from "./solid";

/** How much stiffness is left after a long time under load. Wood: its handbook. Plastic and rubbery: app estimates. */
export const LASTING_STIFFNESS: Record<Family, number> = { metal: 1, wood: 1 / 2, plastic: 1 / 3, rubbery: 1 / 2 };
const AXES = { x: 0, y: 1, z: 2 } as const;
/** How much it thins when it is pulled long. */
const THINS: Record<Family, number> = { metal: 0.3, plastic: 0.36, rubbery: 0.47, wood: 0.35 };
/** How much more it takes squashed than pulled. Acrylic and FR-4: their data sheets. The rest: usual figures. */
const SQUASHED: Record<string, number> = { acrylic: 1.6, fr4: 1.3 };
/**
 * A sharp corner hurts less than the sums at its very tip say: what counts is the stress a little way in, in mm. PLA was measured (half of L = 2.4 mm,
 * Ahmed and Susmel, 2018). The others follow from usual toughness figures and are app estimates.
 */
const DEEP: Record<string, number> = { pla: 1.2, petg: 1.2, abs: 1.2, nylon: 1.2, pc: 0.8, acrylic: 0.1, fr4: 0.2 };
/** Weak against grain: shear along it and squashing, eastern white pine, Wood Handbook table 5-3a, MPa. */
const PINE = { along: 59, across: 2.1, shear: 6.2, press: 3, pressAlong: 33.1 };
/** Slip stiffness of wood as shares of its stiffness along the grain (Wood Handbook table 5-1). */
const WOOD_SLIP = [1 / 16, 0.01] as const;

/** TPU: 33.6 MPa stiff at first, 11.1 MPa at double length. In between a curve through both. Polymaker PolyFlex TPU95 data sheet. */
export const SOFT = { mpa: 33.6, source: "https://wiki.polymaker.com/polymaker-products/more-about-our-products/documents/technical-data-sheets/tpu/polyflex-tm-tpu95" };

export type Way = "stuff" | "layers" | "grain" | "squash";
export interface Limits {
  /** Uses of its strength, the largest first in `way`: 1 is where it breaks or stays bent. Stress in MPa: xx, yy, zz, yz, xz, xy. `mid`: the same half way through, which tells a bend from a plain squash. */
  used: (s: ArrayLike<number>, at?: number, mid?: ArrayLike<number>) => { used: number; way: Way };
  /** How far under the skin the stress counts, mm. Infinity: only as much as its thickness allows. */
  deep: number;
}

export function stuffOf(stock: Stock, part: Pick<Part, "grain">, lasting: boolean): { stuff: Stuff; known: boolean } {
  const { family, grade } = stock;
  const left = lasting ? LASTING_STIFFNESS[family] : 1;
  // Where a load goes through a part does not hang on how stiff it is, so the stress is right even when nobody knows the stiffness.
  const known = grade.stiffnessGPa !== null || stock.known === "tpu";
  // The handbook's stiffness comes from bending, which hides a little slip: about a tenth more is left without it.
  const E = (family === "wood" ? 1.1 : 1) * (stock.known === "tpu" ? SOFT.mpa : (grade.stiffnessGPa ?? 2) * 1000) * left;
  if (family !== "wood") return { stuff: even(E, THINS[family]), known };
  return { stuff: grained(AXES[part.grain], E, E * (grade.stiffAcross ?? 0.05), E * WOOD_SLIP[0], E * WOOD_SLIP[1], [THINS.wood, 0.4]), known };
}

/** How far in the stress counts, mm: the material's own measure of how sharp a corner it can feel. Metal gives before it cracks: no such depth. */
export const deepOf = (stock: Pick<Stock, "family" | "known">): number =>
  stock.family === "metal" ? Infinity : stock.family === "wood" ? 1 : stock.family === "rubbery" ? 1 : DEEP[stock.known ?? ""] ?? 0.3;

/**
 * The one rule for an inside corner, for the formulas and for the solver alike: how much more than the plain bending stress beside it counts
 * there. Roark's fit for the inside corner of a bent L, 0.907 (r / t)^(-1/3), with a corner never counted as sharper than the material can
 * feel (`deep`): acrylic 0.1 mm, so a sharp corner in it counts 3.3 times in 5 mm; PLA 1.2 mm, half the length Ahmed and Susmel (2018)
 * measured on notched printed PLA, so 1.5 times. Metal bends there before it cracks, and takes no such factor.
 */
export function notchFactor(deep: number, radius: number, thick: number): number {
  if (!Number.isFinite(deep) || !(thick > 0)) return 1;
  return Math.max(1, 0.907 * (Math.max(radius, deep, 1e-6) / thick) ** -0.333);
}

export function limitsOf(stock: Stock, part: Pick<Part, "making" | "up" | "grain">, lasting: boolean): Limits {
  const { family, grade } = stock;
  const kept = lasting ? stock.longTerm ?? 1 : 1;
  const along = grade.along * kept;
  const across = grade.across * kept;
  const deep = deepOf(stock);
  const one = (s: ArrayLike<number>, at: number): Vec => [s[at], s[at + 1], s[at + 2]];
  if (family === "wood") {
    const g = AXES[part.grain];
    // Shear and squashing scale with how strong this wood is along its grain, unless it is the pine they were measured on.
    const share = (grade.along / PINE.along) * kept;
    const [shear, press, pressAlong] = [Math.min(PINE.shear, 8) * share, Math.max(PINE.press * share, across * 0.5), PINE.pressAlong * share];
    const [p, q] = [0, 1, 2].filter((i) => i !== g);
    const slip = [3, 4, 5].filter((i) => i !== g + 3);
    return { deep, used: (s, at = 0, mid) => {
      const n = one(s, at);
      // The strongest pull square to the grain.
      const half = (n[p] + n[q]) / 2;
      const r = Math.hypot((n[p] - n[q]) / 2, s[at + g + 3]);
      const [pull, push] = [half + r, half - r];
      const slide = Math.hypot(s[at + slip[0]], s[at + slip[1]]) / shear;
      const open = Math.hypot(Math.max(0, pull) / across, slide);
      // Wood gives in to a plain squash far sooner than to a bend: each part counts against its own strength.
      const plain = mid ? Math.min(-n[g], Math.max(0, -mid[g])) : 0;
      const lengthways = n[g] > 0 ? n[g] / along : plain / Math.min(pressAlong, along) + (-n[g] - plain) / along;
      const squash = Math.max(0, -push) / press;
      const together = Math.hypot(lengthways, open);
      return squash > together ? { used: squash, way: "squash" } : { used: together, way: open > lengthways ? "grain" : "stuff" };
    } };
  }
  const m = family === "metal" ? 1 : SQUASHED[stock.known ?? ""] ?? 1.25;
  const up = part.making === "printed" && across < along ? AXES[part.up] : -1;
  return { deep, used: (s, at = 0) => {
    const [x, y, z] = one(s, at);
    const [a, b, c] = [s[at + 3], s[at + 4], s[at + 5]];
    const all = x + y + z;
    const mises2 = ((x - y) ** 2 + (y - z) ** 2 + (z - x) ** 2) / 2 + 3 * (a * a + b * b + c * c);
    const same = ((m - 1) * all + Math.sqrt((m - 1) ** 2 * all * all + 4 * m * mises2)) / (2 * m);
    const body = { used: same / along, way: (family !== "metal" && all < -Math.sqrt(mises2) * 0.7 ? "squash" : "stuff") as Way };
    if (up < 0) return body;
    // Between printed layers only a pull or a slide hurts.
    const slide = Math.hypot(...[3, 4, 5].filter((i) => i !== up + 3).map((i) => s[at + i]));
    const open = Math.hypot(Math.max(0, s[at + up]), slide) / across;
    return open > body.used ? { used: open, way: "layers" } : body;
  } };
}
