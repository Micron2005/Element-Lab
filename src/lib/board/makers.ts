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
  /** Thinnest track and gap by copper. The first that is thick enough counts. */
  lines: [copper: number, mm: number][];
  hole: number;
  /** Copper around a hole: of a via, and of a leg. */
  ring: number;
  ringPad: number;
  edge: number;
  holesApart: number;
  viasApart: number;
  smallest: number;
  /** Thinnest track and gap in a coil, where the maker asks for more than elsewhere. */
  coil?: number;
  largest: [number, number];
}
export const MAKERS: Record<Maker, Limits> = {
  jlcpcb: {
    name: "JLCPCB", url: "https://jlcpcb.com/capabilities/pcb-capabilities", read: "2026-12-29", layers: [1, 2, 4, 6], thick: [0.4, 0.6, 0.8, 1, 1.2, 1.6, 2], thinnest: { 1: 0.4, 2: 0.4, 4: 0.6, 6: 0.8 },
    copper: [35, 70], lines: [[35, 0.1], [70, 0.16]], hole: 0.15, ring: 0.05, ringPad: 0.18, edge: 0.2, holesApart: 0.45, viasApart: 0.2, smallest: 3, coil: 0.15, largest: [1020, 600],
  },
  pcbway: {
    name: "PCBWay", url: "https://www.pcbway.com/capabilities.html", read: "2026-12-29", layers: [1, 2, 4, 6], thick: [0.4, 0.6, 0.8, 1, 1.2, 1.6, 2, 2.4, 3.2], thinnest: { 1: 0.3, 2: 0.3, 4: 0.6, 6: 0.9 },
    copper: [35, 70, 105], lines: [[35, 0.1], [70, 0.16], [105, 0.25]], hole: 0.15, ring: 0.15, ringPad: 0.15, edge: 0.25, holesApart: 0.45, viasApart: 0.2, smallest: 3, largest: [1200, 600],
  },
  oshpark: {
    name: "OSH Park", url: "https://docs.oshpark.com/services/two-layer/", read: "2026-12-29", layers: [2], thick: [1.6], thinnest: { 2: 1.6 },
    copper: [35], lines: [[35, 0.1524]], hole: 0.254, ring: 0.127, ringPad: 0.127, edge: 0.381, holesApart: 0.25, viasApart: 0.13, smallest: 6.4, largest: [406, 558],
  },
};
export const lineOf = (maker: Maker, copper: number): number => { const { lines } = MAKERS[maker]; return (lines.find(([um]) => copper <= um) ?? lines[lines.length - 1])[1]; };
export const thicknesses = ({ maker, layers }: Pick<Board, "maker" | "layers">): number[] => MAKERS[maker].thick.filter((mm) => mm >= (MAKERS[maker].thinnest[layers] ?? Infinity) - 1e-9);
