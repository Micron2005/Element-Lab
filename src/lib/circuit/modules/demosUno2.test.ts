import { describe, it } from "vitest";
import { DEMOS } from "./demos";
import { works } from "./demoTesting";

/** Each is compiled with the real Arduino libraries. In two files, so that both can run at once. */
describe("ready-made circuits with an Arduino Uno", { timeout: 90_000 }, () => {
  it.each(DEMOS.filter((_, k) => k % 2 === 1))("%s works", async (kind) => { await works(kind, "uno", "es"); });
});
