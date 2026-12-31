import { describe, expect, it } from "vitest";
import { tr } from "../i18n";
import { evaluate, readNumber, readSum, showSum, writeNumber, type Evaluated } from "./expr";
import { makeSay } from "./format";
import { buildEn } from "../i18n/messages/build";
import { strongEn } from "../i18n/messages/strong";
import { msg, type Msg } from "./types";

const says = { en: makeSay((key, vars) => tr("en", key as Parameters<typeof tr>[1], vars), "en-US", "mm"), es: makeSay((key, vars) => tr("es", key as Parameters<typeof tr>[1], vars), "es", "mm") };
const NAMES = new Map<string, Evaluated>([["ancho", { value: 40 }], ["width", { value: 40 }]]);
/** What a size box makes of what is typed: the number the design then holds, or the key of what it asks. */
const typed = (text: string, lang: "en" | "es"): number | string => {
  const read = readSum(text, lang);
  if (read.error) return read.error.key;
  const got = evaluate(read.text, NAMES);
  return got.error ? got.error.key : got.value;
};

describe("a size box reads numbers as the reader's language writes them (W10)", () => {
  it("Spanish: points between thousands, a comma or a lone point for the decimals", () => {
    const cases: [string, number][] = [
      ["1.000.000", 1_000_000], ["2.000", 2000], ["2.500", 2500], ["12.345", 12_345], ["16.817,18", 16_817.18], ["1.234.567,5", 1_234_567.5],
      ["2,5", 2.5], ["2.5", 2.5], ["0,25", 0.25], [",5", 0.5], ["20", 20], ["1500", 1500], ["12,345", 12.345], ["0,250", 0.25], ["1234,560", 1234.56], ["1 000 000", 1_000_000], ["2\u00a0500,5", 2500.5],
    ];
    for (const [text, value] of cases) {
      expect(typed(text, "es"), text).toBe(value);
      // A size box and a number box read the same thing as the same number.
      expect(readNumber(text, "es").value, text).toBe(value);
    }
  });
  it("Spanish: the same inside a sum, with names and brackets left alone", () => {
    expect(readSum("ancho/2 + 1,5", "es")).toEqual({ text: "ancho/2 + 1.5" });
    expect(readSum("(ancho + 2.000) * 1,5", "es")).toEqual({ text: "(ancho + 2000) * 1.5" });
    expect(typed("ancho*1,5 + 1.000", "es")).toBe(1060);
    expect(typed("1.000.000/4", "es")).toBe(250_000);
    expect(typed("-2.000,5", "es")).toBe(-2000.5);
    expect(typed("1,5e3", "es")).toBe(1500);
    // A name with digits in it is no number.
    expect(readSum("lado2 * 2", "es")).toEqual({ text: "lado2 * 2" });
  });
  it("Spanish: asks when a number could be two, as the number boxes do, and names both", () => {
    for (const text of ["2,500", "2,000", "ancho + 12,340", "(1,250)*2"]) {
      expect(typed(text, "es"), text).toBe("build.expr.unclear");
    }
    expect(says.es(readSum("2,500", "es").error as Msg)).toBe("«2,500» podría ser 2,5 o 2500. Escríbelo como 2,5 o como 2500.");
    expect(says.es(readSum("2,500", "es").error as Msg)).toBe(says.es(readNumber("2,500", "es").error as Msg));
    // English thousands in a Spanish box are asked about too, by the design's own rule.
    expect(typed("1,000,000", "es")).toBe("build.expr.comma");
  });
  it("keeps what cannot be read as typed, so that the box can say what is wrong", () => {
    for (const text of ["1.000.00", "1.2.3", "2..5", "abc +", "1.000.000.0"]) {
      expect(readSum(text, "es"), text).toEqual({ text });
      expect(typeof typed(text, "es"), text).toBe("string");
    }
  });
  it("English is kept as typed, and one number alone may have spaces between its thousands", () => {
    for (const text of ["2.5", "2,5", "width/2 + 1.5", "2.000", "1,000", "1.000.000"]) expect(readSum(text, "en"), text).toEqual({ text });
    expect(typed("1,000", "en")).toBe("build.expr.comma");
    expect(typed("1 000 000", "en")).toBe(1_000_000);
    expect(typed("12 500.5", "en")).toBe(12_500.5);
  });
  it("shows a sum from the design with a comma in Spanish, and reads its own writing back as the same number", () => {
    expect(showSum("2.5", "es")).toBe("2,5");
    expect(showSum("width/2 + 1.5", "es")).toBe("width/2 + 1,5");
    expect(showSum("2000", "es")).toBe("2000");
    expect(showSum("2.5", "en")).toBe("2.5");
    // Never in a form that would be asked about: 2.500 in a design is two and a half.
    expect(showSum("2.500", "es")).toBe("2,5");
    expect(showSum("2.000 + a", "es")).toBe("2 + a");
    const kept = ["0", "2", "2.5", "0.25", ".5", "2.", "12.345", "2.500", "2.000", "0.250", "1234.560", "1500", "1000000", "1234567.891", "2,5", "width/2 + 1.5", "(width + 2.50) * 1.5", "width*1.250", "2.5e3", "1e-3", "width2 * 2", "-0.001"];
    for (const text of kept) {
      const back = readSum(showSum(text, "es"), "es");
      expect(back.error, text).toBeUndefined();
      expect(evaluate(back.text!, NAMES), text).toEqual(evaluate(text, NAMES));
      // What the design keeps has no comma between thousands and no point that a Spanish reader would take for one.
      expect(showSum(back.text!, "es"), text).toBe(showSum(text, "es"));
    }
    // Every number the app writes itself, both ways round.
    for (const n of [0, 0.001, 0.05, 0.125, 1, 1.375, 2.5, 12.7, 99.95, 123.456, 999.999, 1000, 1234.5, 2000, 2500, 16_817.18, 123_456.789, 1_000_000, 25_400_000].flatMap((v) => [v, -v])) {
      // The app writes six digits that count.
      expect(typed(writeNumber(n, "es"), "es"), String(n)).toBe(n === 0 ? 0 : Number(n.toPrecision(6)));
      expect(typed(showSum(String(n), "es"), "es"), String(n)).toBe(n === 0 ? 0 : n);
    }
  });
});

describe("a headline put together from two texts stays short enough to read (W11)", () => {
  // A long name for a part, and amounts with five digits.
  const NAME = "Soporte trasero de la bomba de agua n.º 2";
  const part = msg("build.plainText", { text: NAME });
  const kg = (n: number) => msg("build.unit.kg", { n });
  const nm = (n: number) => msg("build.unit.nm", { n });
  const length = (headline: Msg) => (["en", "es"] as const).map((lang) => {
    const text = says[lang](headline);
    expect(text, headline.key).not.toMatch(/\{\w+\}|build\./);
    return [...text].length;
  });
  /** The limits the code can put behind a headline: behind "a real one may give way sooner", only what to count on. */
  const behind = (fail: string) => (fail.endsWith(".real") ? ["count", "countSag"] : ["margin", "sag", "real"]);
  const failsOf = (all: Record<string, string>, start: string) => Object.keys(all).filter((key) => key.startsWith(start) && all[key].includes("{limit}"));

  it("the beam formulas: every breaking headline with every limit, both languages", () => {
    expect(NAME.length).toBeGreaterThanOrEqual(40);
    const fails = failsOf(buildEn, "build.load.fail.");
    expect(fails.length).toBeGreaterThanOrEqual(7);
    let seen = 0;
    for (const fail of fails) for (const limit of behind(fail)) {
      const headline = msg(fail, { part, kg: 12_345.6, real: 12_345.6, safe: 12_345.6, limit: msg(`build.load.limit.${limit}`, { holds: 12_345.6, safe: 12_345.6, kg: 12_345.6 }) });
      for (const size of length(headline)) expect(size, `${fail} + ${limit}`).toBeLessThanOrEqual(220);
      seen += 1;
    }
    expect(seen).toBeGreaterThanOrEqual(20);
  });
  it("the solver: every breaking headline with every limit, in kg and in N·m", () => {
    const fails = failsOf(strongEn, "build.strong.fail.");
    expect(fails.length).toBeGreaterThanOrEqual(8);
    for (const amount of [kg, nm]) for (const fail of fails) for (const limit of behind(fail)) {
      const a = amount(12_345.6);
      const headline = msg(fail, { part, load: a, real: a, safe: a, limit: msg(`build.strong.limit.${limit}`, { holds: a, safe: a, load: a }) });
      for (const size of length(headline)) expect(size, `${fail} + ${limit}`).toBeLessThanOrEqual(220);
    }
  });
  it("the pressure test: every breaking headline with both limits", () => {
    const fails = failsOf(buildEn, "build.pressure.fail.");
    expect(fails.length).toBeGreaterThanOrEqual(13);
    for (const fail of fails) for (const limit of ["margin", "real"]) {
      const headline = msg(fail, { part, bar: 123.45, safe: 123.45, limit: msg(`build.pressure.limit.${limit}`, { holds: 123.45, safe: 123.45, bar: 123.45 }) });
      for (const size of length(headline)) expect(size, `${fail} + ${limit}`).toBeLessThanOrEqual(220);
    }
  });
});
