import { makeStore, type Shelf } from "../shelf";
import { cleanDesign } from "./clean";
import type { Design, SavedMix } from "./types";

export { change, deviceShelf, MAX_DESIGNS, redo, startHistory, undo, type Listed, type SaveResult } from "../shelf";
export type History = import("../shelf").History<Design>;
export const BUILD_KEY = "elementlab.build.designs";
export const BUILD_OPEN_KEY = "elementlab.build.open";
/** Where the Bench leaves a mix for the Build page to pick up. */
export const BUILD_MIX_KEY = "elementlab.build.mix";
export const { load: loadDesign, list: listDesigns, inText: designIn, save: saveDesign, remove: deleteDesign } = makeStore<Design>(BUILD_KEY, BUILD_OPEN_KEY, cleanDesign);

export function leaveMix(shelf: Shelf, mix: SavedMix): boolean {
  try {
    shelf.setItem(BUILD_MIX_KEY, JSON.stringify(mix));
    return true;
  } catch {
    return false;
  }
}

/** The mix the Bench left. It stays until it is cleared, so reading twice does no harm. */
export function peekMix(shelf: Shelf): SavedMix | null {
  try {
    const raw = shelf.getItem(BUILD_MIX_KEY);
    return raw ? cleanDesign({ v: 1, parts: [], mixes: [JSON.parse(raw)] })?.mixes[0] ?? null : null;
  } catch {
    return null;
  }
}

export function clearMix(shelf: Shelf): void {
  try {
    shelf.removeItem(BUILD_MIX_KEY);
  } catch {
    // Storage is blocked, so there is nothing to clear.
  }
}
