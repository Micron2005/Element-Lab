"use client";

import { useEffect } from "react";
import { CONTROLS, goOn, isOff, type Place } from "@/lib/focus";

const seen = (item: Element) => item.isConnected && item.getClientRects().length > 0;

/**
 * Whoever uses the keyboard or a screen reader must not be thrown back to the top when the thing they just pressed is gone:
 * a line that was deleted, "Undo" after the last step, an example that opens in place of the list. This moves them to what is nearest.
 */
export default function KeepFocus() {
  useEffect(() => {
    let last: { item: HTMLElement; path: Place[] } | null = null;
    let added = new Set<Element>();
    let asked = 0;
    const usable = (item: HTMLElement) => seen(item) && !isOff(item);
    const note = (event: FocusEvent) => {
      const item = event.target as HTMLElement;
      const path: Place[] = [];
      for (let child: Element = item; child.parentElement && child.id !== "main-content"; child = child.parentElement) path.push({ host: child.parentElement, index: [...child.parentElement.children].indexOf(child) });
      last = path.at(-1)?.host.id === "main-content" ? { item, path } : null;
    };
    // Somebody who clicks beside everything has left on purpose. A browser says the same when the thing itself goes, so that is looked at a moment later.
    const left = () => { const was = last; requestAnimationFrame(() => { if (last === was && was && usable(was.item) && document.activeElement !== was.item) last = null; }); };
    const look = () => {
      asked = 0;
      const fresh = [...added].filter((item) => item.isConnected).sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
      added = new Set();
      if (!last || usable(last.item) || (document.activeElement && document.activeElement !== document.body && document.activeElement !== last.item)) return;
      const { item, path } = last;
      last = null;
      const found = goOn(path, fresh, seen(item), seen);
      if (!found) return;
      const to = found.to as HTMLElement;
      if (!to.matches(CONTROLS) && !to.hasAttribute("tabindex")) to.tabIndex = -1;
      // What has just opened may be out of sight. What was there before is not worth a jump of the page.
      to.focus({ preventScroll: !found.opened });
    };
    // The tool may move the reader itself. That comes first.
    const watch = new MutationObserver((changes) => {
      if (!last) return;
      for (const change of changes) for (const node of change.addedNodes) if (node instanceof Element) added.add(node);
      if (!asked) asked = requestAnimationFrame(() => { asked = requestAnimationFrame(look); });
    });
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
