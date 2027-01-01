import { describe, expect, it } from "vitest";
import { didNotArrive } from "./live";

describe("didNotArrive", () => {
  it("knows a file that did not arrive, however the browser words it", () => {
    for (const why of [
      "Failed to fetch",
      "TypeError: Failed to fetch",
      "Load failed",
      "NetworkError when attempting to fetch resource.",
      "Aborted(NetworkError: Failed to execute 'send' on 'XMLHttpRequest': Failed to load 'http://localhost/x.wasm'.)",
      "Loading chunk 12 failed.",
      "ChunkLoadError",
      "Importing a module script failed.",
      "Failed to fetch dynamically imported module: http://localhost/_next/static/chunks/a.js",
      "avr-gcc.gz: 404",
      "cc1plus.mjs: 503",
    ]) expect(didNotArrive(why), why).toBe(true);
  });
  it("does not take a mistake in the app for one", () => {
    for (const why of ["", "worker", "Uncaught Error: thread fell over", "Cannot read properties of undefined (reading 'x')", "RuntimeError: unreachable", "memory access out of bounds", "port: 4040", "takes 404 steps"]) expect(didNotArrive(why), why).toBe(false);
  });
  it("takes anything for one while there is no connection", () => {
    expect(didNotArrive("Cannot read properties of undefined", false)).toBe(true);
    expect(didNotArrive("", false)).toBe(true);
  });
});
