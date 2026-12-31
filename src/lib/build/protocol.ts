import type { ShapeFacts } from "./real";
import type { MeshData } from "./shape";
import type { Design, Msg } from "./types";

export interface Contact {
  a: string;
  b: string;
  /** Shared volume, mm³. */
  overlap: number;
  /** Smallest distance in mm, or null when they are further apart than anyone would call a gap. */
  gap: number | null;
}

export interface PartShape {
  id: string;
  /** Changes only when the shape does. */
  key: string;
  /** Left out when the page already has this key. */
  mesh?: MeshData;
  volume: number;
  errors: Record<string, Msg>;
  /** For cuts in a tank that the making test cannot follow by itself: whether each goes through to the room, by step, as the real shape has it. */
  opens?: Record<string, boolean>;
  /** What the finished shape says about making it the way the part is made: pieces, hollows, thin places and so on. */
  facts?: ShapeFacts;
}

export interface BuildRequest {
  run: number;
  design: Design;
  /** Keys the page already holds. */
  have: string[];
  contacts: boolean;
  /** Asks instead for the whole design as it would be printed. */
  weld?: boolean;
}

export type BuildReply =
  | { run: number; parts: PartShape[]; contacts: Contact[] | null; ms: number }
  | { run: number; welded: MeshData[] }
  | { run: number; fault: string };
