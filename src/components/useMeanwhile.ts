"use client";

import { useEffect, useRef } from "react";

/**
 * A page that is out of sight hears nothing of what other tabs save. So it notes what was kept when it went out of sight,
 * and says so when it comes back and finds something else there. To be used after the effect that saves on leaving.
 */
export function useMeanwhile<T>(id: string | undefined, load: (id: string) => T | null, found: (theirs: T) => void) {
  const before = useRef<{ id: string; text: string } | null>(null);
  const now = useRef({ load, found });
  useEffect(() => { now.current = { load, found }; });
  useEffect(() => {
    if (!id) return;
    const was = before.current;
    if (was?.id === id) {
      const theirs = now.current.load(id);
      if (theirs && JSON.stringify(theirs) !== was.text) queueMicrotask(() => now.current.found(theirs));
    }
    return () => { before.current = { id, text: JSON.stringify(now.current.load(id)) }; };
  }, [id]);
}
