import { describe, expect, it } from "vitest";
import { tr } from "../i18n";
import { evaluate, readNumber, readSum, showSum, writeNumber, type Evaluated } from "./expr";
import { makeSay, numberProblem } from "./format";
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
  it("one number alone may have spaces between its thousands in English too", () => {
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

describe("size boxes and number boxes read by one rule, in both languages (W12)", () => {
  /** What a number box makes of it: the number, "ask" when it could be two, "no" when it is none. */
  const boxed = (text: string, lang: "en" | "es"): number | "ask" | "no" => {
    const read = readNumber(text, lang);
    return read.value !== undefined ? read.value : read.error.key === "build.expr.unclear" ? "ask" : "no";
  };
  const sized = (text: string, lang: "en" | "es"): number | "ask" | "no" => {
    const got = typed(text, lang);
    return typeof got === "number" ? got : got === "build.expr.unclear" ? "ask" : "no";
  };
  // The form, then what it is in English and in Spanish.
  const TABLE: [string, number | "ask" | "no", number | "ask" | "no"][] = [
    ["0", 0, 0], ["7", 7, 7], ["2000", 2000, 2000], ["-3", -3, -3], ["+4", 4, 4], ["1e3", 1000, 1000],
    ["2.5", 2.5, 2.5], ["2,5", 2.5, 2.5], ["0.5", 0.5, 0.5], ["0,5", 0.5, 0.5], [".5", 0.5, 0.5], [",5", 0.5, 0.5], ["1.50", 1.5, 1.5], ["10,00", 10, 10], ["1.375", 1.375, 1375], ["1,375", 1375, 1.375],
    ["0.250", 0.25, 0.25], ["0,250", 0.25, 0.25], ["1234.567", 1234.567, 1234.567], ["1234,567", 1234.567, 1234.567],
    // Thousands: commas in English, points in Spanish.
    ["1,000", 1000, "ask"], ["1.000", "ask", 1000], ["2,000", 2000, "ask"], ["2.000", "ask", 2000], ["2,500", 2500, "ask"], ["2.500", "ask", 2500], ["12,340", 12_340, "ask"], ["12.340", "ask", 12_340],
    ["-2,000", -2000, "ask"], ["-2.000", "ask", -2000], ["200,000", 200_000, "ask"], ["200.000", "ask", 200_000], ["12,345", 12_345, 12.345], ["12.345", 12.345, 12_345],
    ["1,000,000", 1_000_000, "no"], ["1.000.000", "no", 1_000_000], ["16,817.18", 16_817.18, "no"], ["16.817,18", "no", 16_817.18], ["1,234,567.5", 1_234_567.5, "no"], ["1.234.567,5", "no", 1_234_567.5],
    // Spaces between groups of three, in both.
    ["1 500", 1500, 1500], ["1 500.5", 1500.5, 1500.5], ["1 500,5", 1500.5, 1500.5], ["100 000", 100_000, 100_000], ["1\u202f234\u202f567", 1_234_567, 1_234_567], ["2\u00a0500,5", 2500.5, 2500.5],
    // No number in either.
    ["abc", "no", "no"], ["1.2.3", "no", "no"], ["1,,5", "no", "no"], ["1 50", "no", "no"], ["0x10", "no", "no"], ["", "no", "no"],
  ];
  it("every form is the same number, the same question or the same refusal in a size box as in a number box", () => {
    let seen = 0;
    for (const [form, en, es] of TABLE) for (const [lang, want] of [["en", en], ["es", es]] as const) {
      expect(boxed(form, lang), `number box, ${JSON.stringify(form)} ${lang}`).toBe(want);
      expect(sized(form, lang), `size box, ${JSON.stringify(form)} ${lang}`).toBe(want);
      seen += 1;
    }
    expect(seen).toBe(TABLE.length * 2);
  });
  it("English: commas between thousands inside a sum, and the design keeps none of them", () => {
    expect(readSum("1,000", "en")).toEqual({ text: "1000" });
    expect(readSum("16,817.18", "en")).toEqual({ text: "16817.18" });
    expect(readSum("(width + 2,000) * 1.5", "en")).toEqual({ text: "(width + 2000) * 1.5" });
    expect(readSum("width/2 + 1,5", "en")).toEqual({ text: "width/2 + 1.5" });
    expect(typed("width*1.5 + 1,000", "en")).toBe(1060);
    expect(typed("1,000,000/4", "en")).toBe(250_000);
    expect(typed("-2,000.5", "en")).toBe(-2000.5);
    expect(readSum("side2 * 2", "en")).toEqual({ text: "side2 * 2" });
    // What is kept is the same whichever language it was typed in.
    expect(readSum("2,000.5 + width", "en")).toEqual(readSum("2.000,5 + width", "es"));
  });
  it("English: asks when a number could be two, with the words of the number boxes", () => {
    for (const text of ["2.000", "2.500", "width + 12.340", "(1.250)*2"]) expect(typed(text, "en"), text).toBe("build.expr.unclear");
    expect(says.en(readSum("2.000", "en").error as Msg)).toBe("\"2.000\" could mean 2 or 2000. Type it as 2 or as 2000.");
    expect(says.en(readSum("2.500", "en").error as Msg)).toBe(says.en(readNumber("2.500", "en").error as Msg));
    // What cannot be read stays as typed, so that the box can say what is wrong.
    for (const text of ["1.000.000", "16.817,18", "1.2.3", "2..5"]) {
      expect(readSum(text, "en"), text).toEqual({ text });
      expect(typeof typed(text, "en"), text).toBe("string");
    }
  });
  it("what a size box shows is read back as the same number, in both languages", () => {
    expect(showSum("2.500", "en")).toBe("2.5");
    expect(showSum("2.000 + a", "en")).toBe("2 + a");
    expect(showSum("12.340", "en")).toBe("12.34");
    expect(showSum("width/2 + 1.5", "en")).toBe("width/2 + 1.5");
    expect(showSum("1.375", "en")).toBe("1.375");
    const kept = ["0", "2", "2.5", "0.25", ".5", "2.", "12.345", "2.500", "2.000", "0.250", "1234.560", "1500", "1000000", "1234567.891", "width/2 + 1.5", "(width + 2.50) * 1.5", "width*1.250", "2.5e3", "1e-3", "width2 * 2", "-0.001", "999.990"];
    for (const lang of ["en", "es"] as const) for (const text of kept) {
      const shown = showSum(text, lang);
      const back = readSum(shown, lang);
      expect(back.error, `${text} ${lang}`).toBeUndefined();
      expect(evaluate(back.text!, NAMES), `${text} ${lang}`).toEqual(evaluate(text, NAMES));
      expect(showSum(back.text!, lang), `${text} ${lang}`).toBe(shown);
    }
    for (const n of [0, 0.001, 0.05, 0.125, 1, 1.375, 2.5, 12.7, 99.95, 123.456, 999.999, 1000, 1234.5, 2000, 2500, 16_817.18, 123_456.789, 1_000_000, 25_400_000].flatMap((v) => [v, -v])) {
      for (const lang of ["en", "es"] as const) {
        expect(typed(writeNumber(n, lang), lang), `${n} ${lang}`).toBe(n === 0 ? 0 : Number(n.toPrecision(6)));
        expect(typed(showSum(String(n), lang), lang), `${n} ${lang}`).toBe(n === 0 ? 0 : n);
      }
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
    // The word for how far it moves is put in by the report: "sags" when pushed down, "gives" any other way (B9-12).
    const worded = [{ gives: msg("build.word.sags"), yields: msg("build.word.sags") }, { gives: msg("build.word.givesBy"), yields: msg("build.word.gives") }];
    for (const amount of [kg, nm]) for (const fail of fails) for (const limit of behind(fail)) for (const words of worded) {
      const a = amount(12_345.6);
      const headline = msg(fail, { part, load: a, real: a, safe: a, ...words, limit: msg(`build.strong.limit.${limit}`, { holds: a, safe: a, load: a, ...words }) });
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

describe("a number box names the value still in use the way the box shows it (W16)", () => {
  const t = { en: (key: string, vars?: Record<string, string | number>) => tr("en", key as Parameters<typeof tr>[1], vars), es: (key: string, vars?: Record<string, string | number>) => tr("es", key as Parameters<typeof tr>[1], vars) };
  /** What the box says under itself when this is typed in it while it holds `value`. */
  const line = (lang: "en" | "es", text: string, value: number, min = 1, max = 100_000) => numberProblem(t[lang], lang, readNumber(text, lang), value, min, max);

  it("out of range: the value and the limits are plain digits, as in the box, in both languages", () => {
    expect(line("en", "5000000", 1000)).toBe("Use a number from 1 to 100000. Still using 1000.");
    expect(line("es", "5000000", 1000)).toBe("Usa un número de 1 a 100000. Se sigue usando 1000.");
    expect(line("es", "0", 16817.18, 0.5, 20000)).toBe("Usa un número de 0,5 a 20000. Se sigue usando 16817,2.");
    for (const lang of ["en", "es"] as const) for (const value of [1000, 1234.5, 16817.18, 0.25, 2500000]) {
      // Whatever it says is still used is what the box shows, sign for sign, so it reads back as the same number.
      const shown = writeNumber(value, lang);
      expect(line(lang, "0", value, 1, 1e7)).toContain(lang === "en" ? `Still using ${shown}.` : `Se sigue usando ${shown}.`);
      expect(readNumber(shown, lang).value).toBe(Number(value.toPrecision(6)));
      expect(line(lang, "0", value, 1, 1e7)).not.toMatch(/\d[.,]\d{3}[.,]|\d,\d{3}(?!\d)\.$/);
    }
    // Not rounded to three figures either: 1234.5 stays 1234.5.
    expect(line("en", "0", 1234.5)).toBe("Use a number from 1 to 100000. Still using 1234.5.");
  });

  it("a number that could be two, and one that is no number: the same form", () => {
    expect(line("en", "2.000", 1000)).toMatch(/Still using 1000\.$/);
    expect(line("es", "2,500", 1000)).toMatch(/Se sigue usando 1000\.$/);
    expect(line("en", "abc", 12500)).toMatch(/Still using 12500\.$/);
    for (const lang of ["en", "es"] as const) expect(line(lang, "2.000", 1000).length).toBeLessThanOrEqual(220);
  });

  it("says nothing while the number is used", () => {
    expect(line("en", "1,000", 1000)).toBe("");
    expect(line("es", "1.000", 1000)).toBe("");
    expect(line("en", "100000", 5)).toBe("");
  });
});
