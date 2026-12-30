import { describe, expect, it } from "vitest";
import type { DemoBoard } from "./demos";
import { runs } from "./demoTesting";

/** What the real libraries and drivers read must be what the module was set to. */
const last = (said: string[]) => said[said.length - 1];
const numbers = (line: string) => [...line.matchAll(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g)].map(Number);
const BOARDS: DemoBoard[] = ["uno", "pico"];

describe.each(BOARDS)("readings on the %s", { timeout: 60_000 }, (board) => {
  it.each([
    ["dht", { celsius: -7.3, damp: 61.2 }, [-7.3, 61.2], 0.06],
    ["wire1", { celsius: 21.37 }, [21.37], 0.05],
    ["bh1750", { light: 432 }, [432], 1],
    ["mpu6050", { tiltY: 0, tiltX: 0 }, [0], 1],
    ["scale", { kg: 0 }, [0], 0.001],
    ["gps", { north: -33.85678, east: 151.21528 }, [-33.85678, 151.21528], 0.00002],
  ] as const)("%s", async (kind, values, want, near) => {
    const { said, breaks } = await runs(kind, board, values);
    expect(breaks).toEqual([]);
    const got = numbers(last(said).replace(/'S'|'W'/g, ""));
    // This driver gives south as a letter.
    want.forEach((value, k) => expect(kind === "gps" ? Math.abs(got[k]) : got[k], last(said)).toBeCloseTo(kind === "gps" ? Math.abs(value) : value, -Math.log10(2 * near)));
  });
  it("weather", async () => {
    const got = numbers(last((await runs("bme280", board, { celsius: 23.4, damp: 51, hpa: 987.6 })).said));
    expect(got.map(Math.round).sort((a, b) => a - b)).toEqual([23, 51, 988]);
  });
  it("distance, as the speed of sound at this temperature gives it", async () => {
    const got = numbers(last((await runs("sonar", board, { cm: 87 })).said))[0];
    expect(got).toBeGreaterThan(84);
    expect(got).toBeLessThan(89);
  });
  it("a weight put on later", async () => {
    const { said } = await runs("scale", board, {}, {}, 4, (sim) => sim.sense("m", { kg: 0.5 }, {}));
    expect(Number.parseFloat(last(said))).toBeCloseTo(0.5, 2);
  });
  it("the date and time go on", async () => {
    const { said } = await runs("clock", board, {}, {}, 3.5);
    const seconds = said.map((line) => numbers(line).pop()!);
    expect(Math.max(...seconds)).toBeGreaterThanOrEqual(3 - 1);
    expect(last(said).replace(/\D+/g, " ").trim()).toMatch(/^2027 0?1 0?1 12 0?0 /);
  });
  it("turning and pressing", async () => {
    expect(Number(last((await runs("turner", board, {}, {}, 2, (sim) => sim.sense("m", { place: 5 }, {}))).said))).toBe(5);
    expect(last((await runs("keypad", board, {}, {}, 1.5, (sim) => sim.sense("m", {}, { press: "7" }))).said)).toBe("7");
    expect(Number(last((await runs("infrared", board, {}, {}, 1.5, (sim) => sim.sense("m", {}, { press: "5" }))).said))).toBeGreaterThan(0);
  });
  it("the number of a card", async () => {
    const said = last((await runs("rfid", board, {}, { held: "card" }, 2)).said).toLowerCase().replace(/0x|[^0-9a-f]/g, "");
    expect(said).toContain("deadbeef");
  });
  it("what it writes on a card can be read", async () => {
    const { show } = await runs("sd", board, {}, {}, 2.6);
    expect(show).toMatchObject({ is: "files" });
    const [file] = show!.is === "files" ? show!.list : [];
    expect(file.name.toLowerCase()).toBe("log.csv");
    expect(file.text.trim().split(/\r?\n/).length).toBeGreaterThanOrEqual(3);
    expect(file.text).toMatch(/^\d+,\d+\r?\n/);
  });
  it("screens show what the code draws", async () => {
    expect((await runs("lcd", board, {}, {}, 1.5)).show).toMatchObject({ is: "text", lit: true, rows: [expect.stringMatching(/^Hello! +$/), expect.stringMatching(/^[01] +$/)] });
    expect((await runs("lcdWires", board, {}, {}, 1.5)).show).toMatchObject({ is: "text", rows: [expect.stringMatching(/^Hello! +$/), expect.any(String)] });
    for (const kind of ["oled", "matrix", "tft", "strip"]) {
      const { show } = await runs(kind, board, {}, {}, 2);
      expect(show, kind).toMatchObject({ lit: true });
      expect(show && "data" in show ? show.data.some(Boolean) : false, kind).toBe(true);
    }
  });
});
