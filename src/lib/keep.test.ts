import { afterEach, describe, expect, it, vi } from "vitest";
import { keep, keepText, peek, readKept } from "./keep";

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
});
