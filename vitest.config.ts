import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Only acts for the tests under src/lib/circuit and src/lib/project: their time is counted in work done, not in seconds.
    setupFiles: ["./src/lib/circuit/clockSetup.ts"],
    // The heavy ones take a few seconds, and longer when all run at once.
    testTimeout: 30_000,
  },
});
