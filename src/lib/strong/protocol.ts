import type { Fix } from "../build/fix";
import type { MeshData } from "../build/shape";
import type { Design } from "../build/types";
import type { Trouble } from "./field";
import type { Strong } from "./judge";

export type StrongRequest =
  | { run: number; kind: "judge"; design: Design; part: string; mesh: MeshData }
  /** Tries changes to a part that failed. */
  | { run: number; kind: "fixes"; design: Design; part: string };
export type StrongReply = { run: number } & (
  | { share: number }
  | { strong: Strong }
  | { fix: Fix }
  | { done: true }
  | { trouble: Trouble | "app"; detail?: string }
);
