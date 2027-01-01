"use client";

import { useEffect, useRef } from "react";

/** What a link from the front page, the menu or "My things" asks a tool for: a ready-made example ("new" is an empty start), or something saved. */
export interface Arrival { start: string; open: string }
const NEWS = "science-lab:arrival";

/** For a link to the tool that is already on the screen: its address would change, but the page would not start again. */
export const arrive = (wanted: Arrival) => window.dispatchEvent(new CustomEvent<Arrival>(NEWS, { detail: wanted }));

/** Runs when the page is reached through such a link. The address is cleaned at once, so a reload comes back to the reader's own work. */
export function useArrival(act: (wanted: Arrival) => void): void {
  const now = useRef(act);
  useEffect(() => { now.current = act; });
  useEffect(() => {
    const again = (event: Event) => now.current((event as CustomEvent<Arrival>).detail);
    window.addEventListener(NEWS, again);
    const asked = new URLSearchParams(window.location.search);
    const wanted = { start: asked.get("start") ?? "", open: asked.get("open") ?? "" };
    if (wanted.start || wanted.open) {
      asked.delete("start");
      asked.delete("open");
      const rest = asked.toString();
      window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
      // After the other first steps of the page: a worker it needs is started by then.
      queueMicrotask(() => now.current(wanted));
    }
    return () => window.removeEventListener(NEWS, again);
  }, []);
}
