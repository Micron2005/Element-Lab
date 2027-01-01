import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AirAct, AirNow, Fetched } from "@/lib/air/now";
import type { Break, PartState } from "@/lib/circuit/engine";
import { startLive, type BoardNow, type Live, type Programs, type Ran } from "@/lib/circuit/live";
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
  /** Boards that run code, and everything each has sent so far. */
  boards: Record<string, BoardNow>;
  sent: Record<string, string>;
  /** What goes on without wires. Null when no board that runs has a radio. */
  air: AirNow | null;
}
const NOTHING: Now = { t: 0, parts: {}, breaks: [], kept: 1, stuck: false, fault: "", boards: {}, sent: {}, air: null };
/** The message window keeps the newest letters. */
const KEEP = 20000;

/** The readings, kept outside React so that only what shows them is drawn twenty times a second. */
export interface Readings {
  get: () => Now;
  subscribe: (heard: () => void) => () => void;
  /** Answers for the scripts of a page that a phone shows. */
  fetched: (heard: (answer: Fetched) => void) => () => void;
}
class Store implements Readings {
  private now = NOTHING;
  private readonly heard = new Set<() => void>();
  get = () => this.now;
  subscribe = (heard: () => void) => {
    this.heard.add(heard);
    return () => { this.heard.delete(heard); };
  };
  private readonly asks = new Set<(answer: Fetched) => void>();
  fetched = (heard: (answer: Fetched) => void) => { this.asks.add(heard); return () => { this.asks.delete(heard); }; };
  answer(answer: Fetched) { for (const heard of this.asks) heard(answer); }
  set(next: Now) {
    this.now = next;
    for (const heard of this.heard) heard();
  }
}
/** For a drawing of a circuit that is not run. */
export const STILL: Readings = { get: () => NOTHING, subscribe: () => () => {}, fetched: () => () => {} };
export const useNow = (readings: Readings): Now => useSyncExternalStore(readings.subscribe, readings.get, () => NOTHING);
/** Only one thing out of the readings. Drawn again only when that changes. */
export const useReading = <T extends string | number | boolean>(readings: Readings, pick: (now: Now) => T): T => useSyncExternalStore(readings.subscribe, () => pick(readings.get()), () => pick(NOTHING));

export function useLive(circuit: Circuit, going: boolean, slower: number, programs: Programs) {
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
      const talked = Object.entries(ran.boards).filter(([, board]) => board.said);
      const sent = talked.length ? { ...now.sent, ...Object.fromEntries(talked.map(([id, board]) => [id, `${now.sent[id] ?? ""}${board.said}`.slice(-KEEP)])) } : now.sent;
      const parts = Object.fromEntries(Object.entries(ran.parts).map(([id, part]) => [id, part.show === "same" ? { ...part, show: now.parts[id]?.show } : part]));
      store.set({ t: ran.t, parts, breaks: ran.breaks, kept: now.kept * 0.95 + kept * 0.05, stuck: false, fault: "", boards: ran.boards, sent, air: ran.air === undefined ? now.air : ran.air });
      for (const answer of ran.fetched ?? []) store.answer(answer);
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
    live.current?.ask({ do: "run", circuit, programs });
    if (!wanted.current.going) live.current?.ask({ do: "pause" });
  }, [circuit, again, store, programs]);
  useEffect(() => { live.current?.ask({ do: "pace", speed: 1 / slower }); }, [slower]);
  useEffect(() => { live.current?.ask({ do: going ? "go" : "pause" }); }, [going]);

  return {
    readings: store as Readings, restart: useCallback(() => setAgain((n) => n + 1), []),
    step: useCallback((part: string) => live.current?.ask({ do: "step", part }), []),
    type: useCallback((part: string, text: string) => live.current?.ask({ do: "type", part, text }), []),
    air: useCallback((act: AirAct) => live.current?.ask({ do: "air", act }), []),
    clear: useCallback((part: string) => { const now = store.get(); store.set({ ...now, sent: { ...now.sent, [part]: "" } }); }, [store]),
  };
}
