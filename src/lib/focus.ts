/** What the keyboard can be moved to without opening one on the screen, so no text fields. Links and the like are not checked for being switched off, as they never are. */
export const CONTROLS = ["a", "summary", "button", "select"].join();
export const isOff = (item: Element) => (item as HTMLButtonElement).disabled === true;
/** Where the next line is a good place to go on. Anywhere else it is the heading. */
export const isList = (item: Element) => /^(UL|OL|TBODY)$/.test(item.tagName) || /^(group|toolbar)$/.test(item.getAttribute("role") ?? "") || /\b(build|button)-row\b/.test(item.className);

const HEADINGS = "h1, h2, h3, h4";
/** Something only said, not opened. */
const isSaid = (item: Element) => /^(status|alert)$/.test(item.getAttribute("role") ?? "");
const controls = (item: Element) => (item.matches(CONTROLS) ? [item] : [...item.querySelectorAll(CONTROLS)]);
const headings = (item: Element) => (item.matches(HEADINGS) ? [item] : [...item.querySelectorAll(HEADINGS)]);
/** What comes after a place first, then what is before it, nearest first. */
const around = (host: Element, index: number, after: number) => { const all = [...host.children]; return [...all.slice(after), ...all.slice(0, index).reverse()]; };

export type Place = { host: Element; index: number };
/**
 * Where to go on when the thing that was just pressed is gone or switched off. "path" says where it stood, from the inside out,
 * and "added" is what came onto the page at the same moment, in the order of the page.
 */
export function goOn(path: Place[], added: Element[], stays: boolean, seen: (item: Element) => boolean): { to: Element; opened: boolean } | null {
  const usable = (item: Element) => seen(item) && !isOff(item);
  const near = (host: Element, index: number, after = index) => around(host, index, after).flatMap(controls).find(usable);
  // Still there but switched off, as "Undo" after the last step: the one beside it.
  const beside = stays && path.length ? near(path[0].host, path[0].index, path[0].index + 1) : undefined;
  if (beside) return { to: beside, opened: false };
  const fresh = stays ? [] : added.filter((item) => !isSaid(item));
  for (const { host, index } of path) {
    if (!seen(host)) continue;
    // A line that was deleted: the next line, whatever else changed.
    const next = isList(host) ? near(host, index) : undefined;
    if (next && /^(UL|OL|TBODY)$/.test(host.tagName)) return { to: next, opened: false };
    // Something opened in its place or elsewhere. It may stand before the old place, so that is not where to look for it.
    const open = fresh.flatMap(headings).find(seen) ?? (next ? undefined : fresh.flatMap(controls).find(usable));
    if (open) return { to: open, opened: true };
    if (next) return { to: next, opened: false };
    const heading = [...(host.children[index] ? headings(host.children[index]) : []), ...headings(host)].find(seen);
    if (heading) return { to: heading, opened: false };
  }
  return null;
}
