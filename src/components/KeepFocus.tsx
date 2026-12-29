"use client";

import { useEffect } from "react";
import { CONTROLS, isList, isOff } from "@/lib/focus";

const seen = (item: Element) => item.isConnected && item.getClientRects().length > 0;

/**
 * Whoever uses the keyboard or a screen reader must not be thrown back to the top when the thing they just pressed is gone:
 * a line that was deleted, "Undo" after the last step, an example that opens in place of the list. This moves them to what is nearest.
 */
export default function KeepFocus() {
  useEffect(() => {
    let last: { item: HTMLElement; path: { host: Element; index: number }[] } | null = null;
    let asked = 0;
    const usable = (item: HTMLElement) => seen(item) && !isOff(item);
    const note = (event: FocusEvent) => {
      const item = event.target as HTMLElement;
      const path: { host: Element; index: number }[] = [];
      for (let child: Element = item; child.parentElement && child.id !== "main-content"; child = child.parentElement) path.push({ host: child.parentElement, index: [...child.parentElement.children].indexOf(child) });
      last = path.at(-1)?.host.id === "main-content" ? { item, path } : null;
    };
    // Somebody who clicks beside everything has left on purpose. A browser says the same when the thing itself goes, so that is looked at a moment later.
    const left = () => { const was = last; requestAnimationFrame(() => { if (last === was && was && usable(was.item) && document.activeElement !== was.item) last = null; }); };
    const look = () => {
      asked = 0;
      if (!last || usable(last.item) || (document.activeElement && document.activeElement !== document.body && document.activeElement !== last.item)) return;
      const { path } = last;
      last = null;
      for (const { host, index } of path) {
        if (!seen(host)) continue;
        if (isList(host)) {
          const lines = [...host.children];
          const next = [...lines.slice(index), ...lines.slice(0, index).reverse()].flatMap((line) => (line.matches(CONTROLS) ? [line] : [...line.querySelectorAll(CONTROLS)])).find((item) => seen(item) && !isOff(item));
          if (next) return (next as HTMLElement).focus({ preventScroll: true });
        }
        const heading = [...(host.children[index]?.querySelectorAll("h1, h2, h3, h4") ?? []), ...host.querySelectorAll("h1, h2, h3, h4")].find(seen) as HTMLElement | undefined;
        if (!heading) continue;
        if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
        return heading.focus({ preventScroll: true });
      }
    };
    // The tool may move the reader itself. That comes first.
    const watch = new MutationObserver(() => { if (last && !asked) asked = requestAnimationFrame(() => { asked = requestAnimationFrame(look); }); });
    const main = document.getElementById("main-content");
    if (!main) return;
    document.addEventListener("focusin", note);
    document.addEventListener("focusout", left);
    watch.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "style", "hidden"] });
    return () => {
      document.removeEventListener("focusin", note);
      document.removeEventListener("focusout", left);
      watch.disconnect();
      cancelAnimationFrame(asked);
    };
  }, []);
  return null;
}
