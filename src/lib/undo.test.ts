import { describe, expect, it } from "vitest";
import { undoTo } from "./undo";

const same = (a: string, b: string) => a === b;

describe("taking back what a click replaced", () => {
  it("leads back to what was typed, however many examples were looked at", () => {
    const first = undoTo(null, "typed", "example 1", same);
    const second = undoTo(first, "example 1", "example 2", same);
    expect([first, second]).toEqual(["typed", "typed"]);
    expect(undoTo(second, "example 2", "typed", same)).toBeNull();
  });
  it("starts again after an edit", () => {
    expect(undoTo(null, "example 1, changed", "example 2", same)).toBe("example 1, changed");
  });
  it("has nothing to give back for an empty page or the same mix", () => {
    expect(undoTo(null, null, "example 1", same)).toBeNull();
    expect(undoTo(null, "example 1", "example 1", same)).toBeNull();
  });
});
