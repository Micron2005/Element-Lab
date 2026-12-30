import { describe, expect, it } from "vitest";
import { CATALOG } from "../catalog";
import { DEMOS } from "./demos";
import { works } from "./demoTesting";
import { MODULES } from "./parts";
import { PLAIN_MODULES } from "./plain";

/** Every module comes with a finished circuit for each board. Someone who opens one gets something that works. */
describe("ready-made circuits", { timeout: 60_000 }, () => {
  it("there is one for each module", () => {
    expect([...DEMOS].sort()).toEqual([...MODULES, ...PLAIN_MODULES].map((def) => def.kind).sort());
    expect(new Set(CATALOG.map((def) => def.kind)).size).toBe(CATALOG.length);
  });
  it.each(DEMOS)("%s works with a Pico", async (kind) => { await works(kind, "pico", "en"); await works(kind, "pico", "es"); });
});
