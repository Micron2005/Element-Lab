import { afterEach, describe, expect, it, vi } from "vitest";
import { keep, keepText, peek, readKept } from "./keep";
import { loadPacks, MAX_PACKS, PACKS_KEY, savePack } from "./play/packs";
import { PROGRESS_KEY, recordStars } from "./play/progress";
import { makeStore } from "./shelf";

const pack = (n: number) => ({ title: `Pack ${n}`, quests: [{ type: "molecule" as const, moleculeId: "ethane" }] });

/** A browser's storage that can be full, or closed altogether. */
const shelf = (state: "fine" | "full" | "closed" = "fine", start: Record<string, string> = {}) => {
  const all = new Map(Object.entries(start));
  const stop = (name: string) => { throw new DOMException("no", name); };
  const store = {
    getItem: (key: string) => (state === "closed" ? stop("SecurityError") : all.get(key) ?? null),
    setItem: (key: string, text: string) => { if (state !== "fine") stop(state === "full" ? "QuotaExceededError" : "SecurityError"); all.set(key, text); },
    removeItem: (key: string) => { all.delete(key); },
  };
  vi.stubGlobal("window", { localStorage: store });
  vi.stubGlobal("localStorage", store);
  return all;
};
afterEach(() => { vi.unstubAllGlobals(); });

describe("small things that are remembered", () => {
  it("come back as they were", () => {
    shelf();
    expect(keep("a", { n: [1, "ñ"] })).toBe("saved");
    expect(readKept("a")).toEqual({ value: { n: [1, "ñ"] }, damaged: false });
    expect(readKept("b")).toEqual({ value: undefined, damaged: false });
  });
  it("damaged text is put aside and not lost", () => {
    const all = shelf("fine", { a: '{"n": [1,' });
    expect(readKept("a")).toEqual({ value: undefined, damaged: true });
    keep("a", 5);
    expect(all.get("a.damaged")).toBe('{"n": [1,');
  });
  it("a full or closed browser stops nothing and says so", () => {
    shelf("full", { a: "7" });
    expect(keepText("a", "8")).toBe("full");
    expect(peek("a")).toBe("7");
    shelf("closed");
    expect(keepText("a", "8")).toBe("blocked");
    expect(peek("a")).toBeNull();
    expect(readKept("a")).toEqual({ value: undefined, damaged: false });
  });
  it("nothing unread is written over: designs, stars, packs", () => {
    const store = makeStore<{ id: string; name: string }>("d", "open", (raw) => raw as { id: string; name: string });
    for (const text of ['[{"at":1,"design":{"id":"old"', '{"no":"list"}', '[{"at":1,"design":{"id":"a","name":"a"}},{"gone":true}]']) {
      const all = shelf("fine", { d: text });
      expect(store.save(window.localStorage, { id: "new", name: "new" }, 5)).toBe("saved");
      expect(all.get("d.damaged")).toBe(text);
      expect(store.list(window.localStorage).map((item) => item.id)).toContain("new");
    }
    for (const text of ["{broken", '{"stars":[]}', '{"stars":{"a":3,"b":"lots"}}']) {
      const all = shelf("fine", { [PROGRESS_KEY]: text });
      recordStars("x", 2);
      expect(all.get(`${PROGRESS_KEY}.damaged`)).toBe(text);
    }
    const all = shelf("fine", { [PACKS_KEY]: "[{" });
    expect(savePack(pack(1))?.saved).toBe("saved");
    expect(all.get(`${PACKS_KEY}.damaged`)).toBe("[{");
  });
  it("what is whole is not copied, and two damaged texts are both kept", () => {
    const all = shelf("fine", { [PROGRESS_KEY]: '{"stars":{"a":3}}' });
    recordStars("x", 2);
    expect([...all.keys()]).toEqual([PROGRESS_KEY]);
    for (const text of ["{one", "{two", "{two"]) { all.set(PROGRESS_KEY, text); recordStars("x", 1); }
    expect([all.get(`${PROGRESS_KEY}.damaged`), all.get(`${PROGRESS_KEY}.damaged2`), all.get(`${PROGRESS_KEY}.damaged3`)]).toEqual(["{one", "{two", undefined]);
  });
  it("one pack too many pushes none out, and a full device says so", () => {
    shelf();
    for (let n = 0; n < MAX_PACKS; n += 1) expect(savePack(pack(n))?.saved).toBe("saved");
    expect(savePack(pack(99))?.saved).toBe("limit");
    expect(loadPacks()).toHaveLength(MAX_PACKS);
    expect(loadPacks().some((item) => item.title === "Pack 0")).toBe(true);
    shelf("full");
    expect(savePack(pack(1))?.saved).toBe("full");
  });
});
