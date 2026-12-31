import type { Board, Maker } from "./types";

/** What a board maker can do at its normal price, as written on its own page on the day it was read. */
export interface Limits {
  name: string;
  url: string;
  read: string;
  layers: number[];
  thick: number[];
  /** Thinnest board by number of layers. */
  thinnest: Record<number, number>;
  copper: number[];
  /** Thinnest track, and the least gap between two, by copper. The first row that is thick enough counts. */
  lines: [copper: number, track: number, gap: number][];
  hole: number;
  /** Copper around a hole, by copper: of a via, and of a leg. The first row that is thick enough counts. */
  rings: [copper: number, via: number, leg: number][];
  edge: number;
  holesApart: number;
  viasApart: number;
  smallest: number;
  /** Thinnest track and gap in a coil, where the maker asks for more than elsewhere. */
  coil?: number;
  largest: [number, number];
}
/**
 * Every number has beside it the page it was read from and the words of that page. PCBWay writes in mil (0.0254 mm) and rounds
 * to a hundredth of a millimetre itself ("0.1mm/4mil", "0.15mm(6mil)"), so its mil are written here the same way.
 */
export const MAKERS: Record<Maker, Limits> = {
  jlcpcb: {
    name: "JLCPCB",
    url: "https://jlcpcb.com/capabilities/pcb-capabilities",
    read: "2026-12-31",
    layers: [1, 2, 4, 6], // https://jlcpcb.com/capabilities/pcb-capabilities "1-32 Layers": those the app draws
    thick: [0.4, 0.6, 0.8, 1, 1.2, 1.6, 2], // https://jlcpcb.com/capabilities/pcb-capabilities "Thickness for FR4 are: 0.4/0.6/0.8/1.0/1.2/1.6/2.0 mm"
    thinnest: { 1: 0.4, 2: 0.4, 4: 0.6, 6: 0.8 }, // 1 and 2 layers: the same row of the page. 4 and 6 layers: not on that page, kept as they were
    copper: [35, 70], // https://jlcpcb.com/capabilities/pcb-capabilities "Multi-layer: 1 oz / 2 oz" (two layers also come thicker)
    lines: [
      [35, 0.1, 0.1], // https://jlcpcb.com/capabilities/pcb-capabilities 1 oz, 1-2 layers "0.10 / 0.10 mm (4 / 4 mil)" (multilayer 0.09 / 0.09 mm)
      [70, 0.16, 0.16], // https://jlcpcb.com/capabilities/pcb-capabilities 2 oz "2-layer: 0.16 / 0.16 mm (6.5 / 6.5 mil)" (multilayer 0.15 / 0.15 mm)
    ],
    hole: 0.15, // https://jlcpcb.com/capabilities/pcb-capabilities "Min. Via hole size/diameter: 0.15/0.25mm"
    rings: [
      [35, 0.05, 0.18], // https://jlcpcb.com/capabilities/pcb-capabilities "Via diameter should be 0.1mm(0.15mm preferred) larger than Via hole size"; legs, 1 oz "absolute minimum 0.18 mm"
      [70, 0.05, 0.254], // https://jlcpcb.com/capabilities/pcb-capabilities the same for vias; legs "2 oz: 0.254 mm or above"
    ],
    edge: 0.2, // https://jlcpcb.com/capabilities/pcb-capabilities "Copper clearance from routed board edges: ≧0.2 mm"
    holesApart: 0.45, // https://jlcpcb.com/capabilities/pcb-capabilities "Pad Hole-to-Hole Spacing: 0.45mm"
    viasApart: 0.2, // https://jlcpcb.com/capabilities/pcb-capabilities "Via Hole-to-Hole Spacing: 0.2mm"
    smallest: 3, // https://jlcpcb.com/capabilities/pcb-capabilities "FR4/Rogers/PTFE: 3 × 3 mm"
    coil: 0.15, // https://jlcpcb.com/capabilities/pcb-capabilities "Trace coils: 0.15/0.15mm" under solder mask, 1 oz
    largest: [1020, 600], // https://jlcpcb.com/capabilities/pcb-capabilities "2-layer FR4 PCBs can reach a maximum size of 1020 × 600 mm"
  },
  pcbway: {
    name: "PCBWay",
    url: "https://www.pcbway.com/capabilities.html",
    read: "2026-12-31",
    layers: [1, 2, 4, 6], // https://www.pcbway.com/capabilities.html "1-14 layers": those the app draws
    thick: [0.4, 0.6, 0.8, 1, 1.2, 1.6, 2, 2.4, 3.2], // https://www.pcbway.com/capabilities.html "0.2,0.4, 0.6, 0.8, 1.0, 1.2, 1.6, 2.0, 2.4, 2.6, 2.8, 3.0, 3.2mm"
    thinnest: { 1: 0.3, 2: 0.3, 4: 0.6, 6: 0.9 }, // https://www.pcbway.com/capabilities.html single or double side "≥0.3mm", 4L "≥0.60mm", 6L "≥0.9mm"
    copper: [35, 70, 105], // https://www.pcbway.com/capabilities.html "1oz/2oz/3oz/… (35um/70um/105um/…)"
    lines: [
      [35, 0.1, 0.1], // https://www.pcbway.com/capabilities.html "Min Trace 0.1mm/4mil", "Min manufacturable spacing is 4mil(0.1mm)"
      [70, 0.18, 0.2], // https://www.pcbway.com/capabilities.html width/spacing of outer layer, copper thickness 70um, normal process "≥7/8mil"
      [105, 0.25, 0.3], // https://www.pcbway.com/capabilities.html width/spacing of outer layer, copper thickness 105um, normal process "≥10/12 mil"
    ],
    hole: 0.15, // https://www.pcbway.com/capabilities.html "Min drill size is 0.15mm"
    rings: [
      [35, 0.15, 0.25], // https://www.pcbway.com/capabilities.html "Min Width of Annular Ring 0.15mm(6mil)"; component hole, 35um, normal process "≥10mil"
      [70, 0.18, 0.3], // https://www.pcbway.com/capabilities.html minimum weld ring, 70um, normal process: via hole "≥7mil", component hole "≥12mil"
      [105, 0.2, 0.36], // https://www.pcbway.com/capabilities.html minimum weld ring, 105um, normal process: via hole "≥8mil", component hole "≥14mil"
    ],
    edge: 0.25, // https://www.pcbway.com/capabilities.html line to board edge distance, CNC milling, normal process "0.25mm"
    holesApart: 0.41, // https://www.pcbway.com/capabilities.html hole to hole spacing, component hole, normal process "≥16MIL"
    viasApart: 0.28, // https://www.pcbway.com/capabilities.html hole to hole spacing, via (≤0.45mm), normal process "≥11MIL"
    smallest: 3, // https://www.pcbway.com/capabilities.html "(min 3*3mm)"
    largest: [1200, 600], // https://www.pcbway.com/capabilities.html "Single-sided PCB and double-sided PCB: 600*1200mm" (multilayer 560*1150mm)
  },
  oshpark: {
    name: "OSH Park",
    url: "https://docs.oshpark.com/services/two-layer/",
    read: "2026-12-31",
    layers: [2], // https://docs.oshpark.com/services/two-layer/ the two layer service
    thick: [1.6], // https://docs.oshpark.com/services/two-layer/ "63mil (1.6mm) nominal"
    thinnest: { 2: 1.6 }, // the same row
    copper: [35], // https://docs.oshpark.com/services/two-layer/ "1oz". Thicker copper is another service, with limits of its own
    lines: [[35, 0.1524, 0.1524]], // https://docs.oshpark.com/services/two-layer/ trace width and spacing "6mil (0.1524mm)"
    hole: 0.254, // https://docs.oshpark.com/services/two-layer/ drill "10mil (0.254mm)"
    rings: [[35, 0.127, 0.127]], // https://docs.oshpark.com/services/two-layer/ annular ring "5mil (0.127mm)"
    edge: 0.381, // https://docs.oshpark.com/services/two-layer/ "15mil (0.381) from nominal board edge"
    holesApart: 0.25, // https://docs.oshpark.com/services/two-layer/ asks for less, see the next line: twice that is kept between legs
    viasApart: 0.13, // https://docs.oshpark.com/services/two-layer/ "5 mil (0.127mm) clearance is recommended between holes"
    smallest: 6.4, // https://docs.oshpark.com/services/two-layer/ "0.25in (6.35mm) by 0.25in (6.35mm)"
    largest: [406, 558], // https://docs.oshpark.com/services/two-layer/ "16in (406.4mm) by 22in (558.8mm)"
  },
};
const rowOf = <Row extends [number, number, number]>(rows: Row[], copper: number): Row => rows.find(([um]) => copper <= um) ?? rows[rows.length - 1];
/** The thinnest track a maker etches in copper this thick, and the least gap it leaves between two. */
export const leastTrack = (maker: Maker, copper: number): number => rowOf(MAKERS[maker].lines, copper)[1];
export const leastGap = (maker: Maker, copper: number): number => rowOf(MAKERS[maker].lines, copper)[2];
/** One number that does for both a track and the gap beside it. */
export const lineOf = (maker: Maker, copper: number): number => Math.max(leastTrack(maker, copper), leastGap(maker, copper));
/** The least copper around the hole of a via. */
export const ringOf = (maker: Maker, copper: number): number => rowOf(MAKERS[maker].rings, copper)[1];
export const thicknesses = ({ maker, layers }: Pick<Board, "maker" | "layers">): number[] => MAKERS[maker].thick.filter((mm) => mm >= (MAKERS[maker].thinnest[layers] ?? Infinity) - 1e-9);
