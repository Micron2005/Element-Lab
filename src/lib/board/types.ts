/** Everything on a board is in millimetres, from its middle. x goes right and y goes down, as on the screen, seen from the top. */
export type XY = [x: number, y: number];
export type Side = "top" | "bottom";

/** Where a part sits. */
export interface Place {
  at: XY;
  turn: 0 | 90 | 180 | 270;
  side: Side;
  /** Which of its possible shapes it has. */
  foot: string;
}
export interface Track {
  id: string;
  /** 0 is the top, the last one the bottom. */
  layer: number;
  width: number;
  points: XY[];
}
/** A plated hole that joins all layers. */
export interface Via {
  id: string;
  at: XY;
  hole: number;
  across: number;
}
/** A screw hole, without copper. */
export interface Hole {
  id: string;
  at: XY;
  across: number;
}
/** A layer whose empty space is filled with copper that belongs to one net, named by one of its pins. */
export interface Fill {
  layer: number;
  pin: string;
}
export type Maker = "jlcpcb" | "pcbway" | "oshpark";
export const LAYERS = [1, 2, 4, 6] as const;

export interface Board {
  /** A board that is nothing but the coils of one part. */
  only?: string;
  shape: "rect" | "round";
  /** Across and down. A round one uses only the first. */
  size: XY;
  corner: number;
  /** A round hole in the middle, 0 for none. */
  middle: number;
  /** The app may make it bigger when things do not fit. */
  grows: boolean;
  layers: (typeof LAYERS)[number];
  thick: number;
  /** Copper in thousandths of a millimetre, outside and inside. */
  copper: number;
  inner: number;
  /** Parts with legs are easy to solder by hand. Small ones need less room. */
  style: "easy" | "small";
  /** Thinnest track, and the least room between two that are not joined. */
  width: number;
  gap: number;
  maker: Maker;
  /**
   * Copper around the holes for legs, at least: pads that have less in their drawing are made larger, as far as the other pads of
   * their part leave room. Nothing or 0 leaves every pad as it is drawn.
   */
  ring?: number;
  /** The same for single parts, by their name. */
  rings?: Record<string, number>;
  /** How much warmer than the air a track may get, °C. */
  warmer: number;
  places: Record<string, Place>;
  tracks: Track[];
  vias: Via[];
  holes: Hole[];
  fills: Fill[];
}

export const middleLayer = (board: Pick<Board, "layers">, layer: number) => layer > 0 && layer < board.layers - 1;
