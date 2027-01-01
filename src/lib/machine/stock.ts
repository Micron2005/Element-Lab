import type { BearingId, BeltId, ChainId, Grip, HoseId, RopeId, StockId } from "./types";

export interface Stock {
  /** MPa it takes once, and MPa it takes for millions of turns, for a bending tooth or bar. */
  once: number;
  long: number;
  /** MPa where two rounded faces of it press together, for ten million or more turns. Above that, faces pit and wear. */
  face: number;
  stiff: number;
  density: number;
  plastic: boolean;
}
/**
 * Rounded from tables for gear and shaft design (Lewis bending without a stress raiser), at the weak side.
 * Printed ones lie flat, so that the pull runs along the layers. "steel" is C45 as rolled, "hard" is case-hardened gear steel.
 */
export const STOCK: Record<StockId, Stock> = {
  pla: { once: 40, long: 11, face: 25, stiff: 2.4, density: 1.24, plastic: true },
  petg: { once: 38, long: 10, face: 22, stiff: 1.6, density: 1.27, plastic: true },
  nylonPrint: { once: 45, long: 16, face: 35, stiff: 1.3, density: 1.12, plastic: true },
  pom: { once: 62, long: 28, face: 65, stiff: 2.8, density: 1.41, plastic: true },
  nylon: { once: 58, long: 26, face: 50, stiff: 1.6, density: 1.14, plastic: true },
  brass: { once: 124, long: 60, face: 300, stiff: 97, density: 8.5, plastic: false },
  aluminium: { once: 276, long: 90, face: 250, stiff: 69, density: 2.7, plastic: false },
  stainless: { once: 205, long: 120, face: 400, stiff: 190, density: 8, plastic: false },
  steel: { once: 370, long: 190, face: 550, stiff: 206, density: 7.85, plastic: false },
  hard: { once: 800, long: 350, face: 1350, stiff: 206, density: 7.85, plastic: false },
};
export const STOCK_IDS = Object.keys(STOCK) as StockId[];
/**
 * MPa of pull round the wall a hose or pipe bursts at, set so that common sizes burst where their makers say, and how fast a knock of
 * pressure runs through the liquid in it (m/s). Soft ones swell first, so they burst early and soften knocks.
 */
export const HOSE: Record<HoseId, { bursts: number; knock: number }> = {
  silicone: { bursts: 2, knock: 120 }, pvc: { bursts: 6, knock: 250 }, pu: { bursts: 8, knock: 300 }, nylon: { bursts: 22, knock: 550 }, copper: { bursts: 210, knock: 1300 }, steel: { bursts: 330, knock: 1350 },
};
/** Pull it breaks at, MPa over the whole thickness of the rope, and how many times its own thickness it may be bent round. */
export const ROPE: Record<RopeId, { breaks: number; bend: number }> = {
  steel: { breaks: 850, bend: 18 }, dyneema: { breaks: 1100, bend: 8 }, polyester: { breaks: 330, bend: 6 }, nylon: { breaks: 330, bend: 6 },
};
/** Steps between teeth (mm), and the pull each mm of width can work with (N). From the makers' design tables, rounded down. */
/**
 * `least` is the fewest teeth a pulley for it should have: a belt bent tighter cracks at the roots of its teeth long before its cords
 * give. Gates, "Light Power & Precision Drive Design Manual" (read 2026-12-31 from a copy of the PDF at maxiparts.com.au), the rating
 * tables "Rated Torque for Small Sprocket", whose smallest sprocket is the smallest Gates rates the belt on: 2MGT from 12 grooves,
 * 3MGT from 16, PowerGrip HTD 5M from 14 (and HTD 3M from 10, 5MGT from 18). That manual stops at 5 mm: the 22 grooves for 8 mm HTD
 * are from memory of Gates' heavier manual and could not be read. Makers differ: a search result for Elatech's polyurethane HTD 8M
 * sheet names 18 teeth with steel or aramid cords and 24 with stainless ones (read 2026-12-31, the sheet itself could not be opened).
 * So this only cautions and never fails a drive (`sharp` in train.ts), and the maker's own table decides for a belt that must
 * last. Before, 12 was asked of every belt, which let an 8 mm belt run on a pulley half as wide as it may. The same manual, drive
 * selection step D: "Belt speeds in excess of 6,500 fpm (33.02 m/s) require special sprocket materials and dynamic balancing"; the
 * page does not check belt speed and says so, with that figure.
 */
export const BELT: Record<BeltId, { pitch: number; pull: number; least: number }> = { gt2: { pitch: 2, pull: 4.4, least: 12 }, gt3: { pitch: 3, pull: 20, least: 16 }, htd5: { pitch: 5, pull: 18, least: 14 }, htd8: { pitch: 8, pull: 45, least: 22 } };
/** Step (mm), and the pull that breaks it (N). ISO 606 / ANSI B29.1 least values. */
export const CHAIN: Record<ChainId, { pitch: number; breaks: number }> = { c25: { pitch: 6.35, breaks: 3500 }, c06b: { pitch: 9.525, breaks: 8900 }, c40: { pitch: 12.7, breaks: 13900 }, c50: { pitch: 15.875, breaks: 21800 }, c60: { pitch: 19.05, breaks: 31300 } };
/** Hole, outside, thickness (mm), and the load ratings in the maker's catalogue (N): turning and standing still. */
export const BEARING: Record<Exclude<BearingId, "none" | "plain">, { bore: number; out: number; thick: number; turning: number; still: number }> = {
  623: { bore: 3, out: 10, thick: 4, turning: 540, still: 180 }, 624: { bore: 4, out: 13, thick: 5, turning: 806, still: 280 }, 625: { bore: 5, out: 16, thick: 5, turning: 1140, still: 380 },
  626: { bore: 6, out: 19, thick: 6, turning: 2340, still: 950 }, 608: { bore: 8, out: 22, thick: 7, turning: 3450, still: 1370 }, 6000: { bore: 10, out: 26, thick: 8, turning: 4750, still: 1960 },
  6001: { bore: 12, out: 28, thick: 8, turning: 5400, still: 2360 }, 6002: { bore: 15, out: 32, thick: 9, turning: 5850, still: 2850 }, 6003: { bore: 17, out: 35, thick: 10, turning: 6370, still: 3250 },
  6004: { bore: 20, out: 42, thick: 12, turning: 9950, still: 5000 }, 6005: { bore: 25, out: 47, thick: 12, turning: 11900, still: 6550 }, 6006: { bore: 30, out: 55, thick: 13, turning: 13800, still: 8300 },
  6008: { bore: 40, out: 68, thick: 15, turning: 17800, still: 11000 }, 6010: { bore: 50, out: 80, thick: 16, turning: 22900, still: 16000 },
};
export const BEARING_IDS: BearingId[] = ["none", "plain", "623", "624", "625", "626", "608", "6000", "6001", "6002", "6003", "6004", "6005", "6006", "6008", "6010"];
/** Share of the weight on the wheel it can push with before it slips. */
export const GRIP: Record<Grip, number> = { good: 0.7, wet: 0.4, smooth: 0.3, loose: 0.35 };
export const HITS = { smooth: 1, bumps: 1.25, knocks: 1.75 };
