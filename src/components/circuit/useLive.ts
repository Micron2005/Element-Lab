import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Break, PartState } from "@/lib/circuit/engine";
import { startLive, type Live, type Ran } from "@/lib/circuit/live";
import type { Circuit } from "@/lib/circuit/types";
import { buildKey } from "@/lib/circuit/view";

export interface Now {
  t: number;
  parts: Record<string, PartState>;
  breaks: Break[];
  /** Of the speed asked for, how much is kept up. */
  kept: number;
  stuck: boolean;
  fault: string;
}
const NOTHING: Now = { t: 0, parts: {}, breaks: [], kept: 1, stuck: false, fault: "" };

/** The readings, kept outside React so that only what shows them is drawn twenty times a second. */
export interface Readings {
  get: () => Now;
  subscribe: (heard: () => void) => () => void;
}
class Store implements Readings {
  private now = NOTHING;
  private readonly heard = new Set<() => void>();
  get = () => this.now;
  subscribe = (heard: () => void) => {
    this.heard.add(heard);
    return () => { this.heard.delete(heard); };
  };
  set(next: Now) {
    this.now = next;
    for (const heard of this.heard) heard();
  }
}
export const useNow = (readings: Readings): Now => useSyncExternalStore(readings.subscribe, readings.get, () => NOTHING);
/** Only one thing out of the readings. Drawn again only when that changes. */
export const useReading = <T extends string | number | boolean>(readings: Readings, pick: (now: Now) => T): T => useSyncExternalStore(readings.subscribe, () => pick(readings.get()), () => pick(NOTHING));

export function useLive(circuit: Circuit, going: boolean, slower: number) {
  const [store] = useState(() => new Store());
  const [again, setAgain] = useState(0);
  const live = useRef<Live | null>(null);
  const last = useRef("");
  const wanted = useRef({ going, slower });
  useEffect(() => { wanted.current = { going, slower }; }, [going, slower]);

  useEffect(() => {
    const heard = (ran: Ran) => {
      const now = store.get();
      if ("stuck" in ran) return store.set({ ...now, stuck: !ran.fault, fault: ran.fault ?? "" });
      // Averaged over about a second, as one slow moment is not worth a word.
      const kept = Math.min(1, ran.pace * wanted.current.slower);
      store.set({ t: ran.t, parts: ran.parts, breaks: ran.breaks, kept: now.kept * 0.95 + kept * 0.05, stuck: false, fault: "" });
    };
    try {
      live.current = startLive(heard);
    } catch (error) {
      heard({ stuck: true, fault: String(error) });
    }
    return () => {
      live.current?.stop();
      live.current = null;
      last.current = "";
    };
  }, [store]);

  useEffect(() => {
    const key = `${again}${buildKey(circuit)}`;
    if (last.current === key) {
      live.current?.ask({ do: "set", circuit });
      return;
    }
    last.current = key;
    store.set(NOTHING);
    live.current?.ask({ do: "pace", speed: 1 / wanted.current.slower });
    live.current?.ask({ do: "run", circuit });
    if (!wanted.current.going) live.current?.ask({ do: "pause" });
  }, [circuit, again, store]);
  useEffect(() => { live.current?.ask({ do: "pace", speed: 1 / slower }); }, [slower]);
  useEffect(() => { live.current?.ask({ do: going ? "go" : "pause" }); }, [going]);

  return { readings: store as Readings, restart: useCallback(() => setAgain((n) => n + 1), []) };
}
