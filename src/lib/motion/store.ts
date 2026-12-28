import { makeStore } from "../shelf";
import { cleanDesign } from "./doc";
import type { Design } from "./types";

export const MOTION_KEY = "elementlab.motion.designs";
export const MOTION_OPEN_KEY = "elementlab.motion.open";
export const motions = makeStore<Design>(MOTION_KEY, MOTION_OPEN_KEY, cleanDesign);
const MARK = "element-lab-motion";
export const toFile = (design: Design) => JSON.stringify({ app: MARK, v: 1, design }, null, 1);
export function fromFile(text: string): Design | null {
  try {
    const raw = JSON.parse(text) as { app?: unknown; design?: unknown };
    return raw?.app === MARK ? cleanDesign(raw.design) : null;
  } catch {
    return null;
  }
}
