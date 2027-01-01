import { describe, expect, it } from "vitest";
import { typedNumber } from "../bench/custom";
import { tr } from "../i18n";
import { newDesign, newPart, newStep } from "./doc";
import { readNumber, readSum, usedNumber, writeNumber, type NumberLocale } from "./expr";
import { suggestFixes } from "./fix";
import { makeSay, nice, showLength } from "./format";
import { testLoad, type LoadReport } from "./load";
import { MATERIALS } from "./materials";
import type { PressureReport } from "./pressure";
import { resolveDesign } from "./resolve";
import { runTest } from "./tests";
import type { Design, Msg, Part, TestReport, TestSettings } from "./types";

const LANGS: NumberLocale[] = ["en", "es"];
/** The language the pages print numbers in. */
const printsIn = { en: "en-US", es: "es" } as const;
const says = { en: makeSay((key, vars) => tr("en", key as Parameters<typeof tr>[1], vars), "en-US", "mm"), es: makeSay((key, vars) => tr("es", key as Parameters<typeof tr>[1], vars), "es", "mm") };
const value = (text: string, lang?: NumberLocale) => readNumber(text, lang).value;
const asks = (text: string, lang?: NumberLocale) => readNumber(text, lang).error?.key;

describe("a number box reads numbers the way its language writes them (I1)", () => {
  it("reads Spanish thousands with points, decimals with a comma, and groups parted by spaces", () => {
    expect(value("2.000", "es")).toBe(2000);
    expect(value("1.000.000", "es")).toBe(1_000_000);
    expect(value("16.817,18", "es")).toBe(16817.18);
    expect(value("200.000", "es")).toBe(200_000);
    expect(value("1 500", "es")).toBe(1500);
    expect(value("1\u00a0500,5", "es")).toBe(1500.5);
    expect(value("0,5", "es")).toBe(0.5);
    expect(value("1,375", "es")).toBe(1.375);
    // A point that cannot be between thousands is the decimal sign, as on a number pad.
    expect(value("0.5", "es")).toBe(0.5);
    expect(value("1.5", "es")).toBe(1.5);
    expect(value("-2.500,25", "es")).toBe(-2500.25);
  });
  it("reads English thousands with commas, as the app prints them, and groups parted by spaces", () => {
    expect(value("1,000", "en")).toBe(1000);
    expect(value("16,817.18", "en")).toBe(16817.18);
    expect(value("1,000,000", "en")).toBe(1_000_000);
    expect(value("1 500", "en")).toBe(1500);
    expect(value("1.375", "en")).toBe(1.375);
    expect(value("2,5", "en")).toBe(2.5);
    expect(value("1e3", "en")).toBe(1000);
  });
  it("asks about a form that could mean two numbers, and names both", () => {
    for (const [text, lang] of [["2.000", "en"], ["1.250", "en"], ["12.340", "en"], ["2,000", "es"], ["1,250", "es"], ["-2,000", "es"]] as const) {
      const read = readNumber(text, lang);
      expect(read.value, `${text} ${lang}`).toBeUndefined();
      expect(read.error?.key, `${text} ${lang}`).toBe("build.expr.unclear");
      const told = says[lang](read.error as Msg);
      expect(told).not.toMatch(/\{\w+\}|build\./);
      const [one, other] = [read.error!.vars!.one as string, read.error!.vars!.other as string];
      // Either of the two it offers is then read without a question, as the number meant.
      expect(Math.abs(value(other, lang)! / value(one, lang)!)).toBeCloseTo(1000, 6);
      expect(told).toContain(one);
      expect(told).toContain(other);
    }
    expect(says.en(readNumber("2.000", "en").error as Msg)).toBe("\"2.000\" could mean 2 or 2000. Type it as 2 or as 2000.");
    expect(says.es(readNumber("2,000", "es").error as Msg)).toBe("«2,000» podría ser 2 o 2000. Escríbelo como 2 o como 2000.");
  });
  it("refuses what is no number in that language, with a reason", () => {
    for (const [text, lang] of [["1.000.000", "en"], ["16.817,18", "en"], ["1,000,000", "es"], ["1 50", "es"], ["1  500", "en"], ["12 3456", "en"], ["1.2.3", "es"], ["abc", "en"], ["0x10", "es"], ["Infinity", "en"], ["1,,5", "es"]] as const) {
      expect(value(text, lang), `${text} ${lang}`).toBeUndefined();
      expect(asks(text, lang), `${text} ${lang}`).toBe("build.expr.notNumber");
    }
    expect(asks("  ", "es")).toBe("build.expr.empty");
  });
  it("keeps the range and whole-number rules with a language", () => {
    expect(usedNumber("2.000", 0, 1e6, false, "es")).toBe(2000);
    expect(usedNumber("1.000.000", 0, 1e6, false, "es")).toBe(1e6);
    expect(usedNumber("2.000.000", 0, 1e6, false, "es")).toBeUndefined();
    expect(usedNumber("2,6", 0, 10, true, "es")).toBe(3);
    expect(usedNumber("2.000", 0, 1e6, false, "en")).toBeUndefined();
  });
  it("still asks about \"1,000\" in a size, which is kept in the design and has no language", () => {
    expect(asks("1,000")).toBe("build.expr.comma");
    expect(value("2.000")).toBe(2);
    // A Spanish reader's thousands never reach the design with their points in: the box turns them into the design's form first (W10).
    expect(readSum("2.000", "es")).toEqual({ text: "2000" });
    expect(readSum("width + 12.500", "es")).toEqual({ text: "width + 12500" });
    for (const plain of ["2.5", "2.001", "1.375", "20.5", "0.250", "width * 2"]) expect(readSum(plain, "en"), plain).toEqual({ text: plain });
  });

  const SPREAD = [0, 0.001, 0.004, 0.05, 0.0625, 0.125, 0.5, 0.999, 1, 1.375, 2, 2.5, 9.99, 12.7, 25.4, 99.95, 100, 123.456, 999, 999.999, 1000, 1234.5, 2000, 2500, 9999.99, 10_000, 16_817.18, 123_456.789, 200_000, 999_999, 1_000_000, 1_234_567.891, 25_400_000, 1e9];
  it("reads back every length the app prints, in both languages, in mm and in inches", () => {
    let seen = 0;
    for (const size of SPREAD.flatMap((n) => [n, -n])) for (const unit of ["mm", "in"] as const) {
      const shown = unit === "in" ? size * 25.4 : size;
      const read = LANGS.map((lang) => {
        const printed = showLength(shown, unit, printsIn[lang]).replace(`\u00a0${unit}`, "");
        const got = readNumber(printed, lang);
        expect(got.error, `${printed} (${lang}, ${unit})`).toBeUndefined();
        // The Bench reads it as the same number.
        expect(typedNumber(printed, lang), `${printed} (${lang}, ${unit})`).toBe(got.value);
        return got.value!;
      });
      expect(read[0], `${size} ${unit}`).toBe(read[1]);
      // Inches are printed to a thousandth, millimetres to a hundredth.
      expect(Math.abs(read[0] - size), `${size} ${unit}`).toBeLessThanOrEqual((unit === "in" ? 0.00051 : 0.0051) + Math.abs(size) * 1e-12);
      seen += 1;
    }
    expect(seen).toBe(SPREAD.length * 4);
    expect(showLength(16817.18, "mm", "es")).toBe("16.817,18\u00a0mm");
    expect(showLength(1.375 * 25.4, "in", "es")).toBe("1,375\u00a0in");
    expect(showLength(16817.18, "mm", "en-US")).toBe("16,817.18\u00a0mm");
  });
  it("reads back every other number the app prints, in both languages", () => {
    for (const n of [...SPREAD, 0.000123, 0.0456, 3.14159, 47.25, 5.04, 4.95, 33.9, 150_000, 0.59, 0.95].flatMap((n) => [n, -n])) {
      const read = LANGS.map((lang) => {
        const printed = nice(n, printsIn[lang]);
        const got = readNumber(printed, lang);
        expect(got.error, `${printed} (${lang})`).toBeUndefined();
        expect(typedNumber(printed, lang), `${printed} (${lang})`).toBe(got.value);
        // What was read is printed again as the very same text.
        expect(nice(got.value!, printsIn[lang])).toBe(printed);
        return got.value!;
      });
      expect(read[0], String(n)).toBe(read[1]);
      expect(Math.abs(read[0] - n)).toBeLessThanOrEqual(Math.abs(n) * 0.051);
    }
    expect(nice(200_000, "es")).toBe("200.000");
    expect(nice(1000, "en-US")).toBe("1,000");
  });
  it("agrees with the Bench on every form, apart from asking where the Bench guesses and reading a decimal comma in English", () => {
    const forms = ["0", "7", "2000", "2.5", "2,5", "0,5", "0.5", ".5", ",5", "1.5", "1.50", "1.500", "1,500", "2.000", "2,000", "1.250", "1,250", "1.375", "1,375", "10,00", "10.00", "1.000.000", "1,000,000",
      "16.817,18", "16,817.18", "1 500", "1 500,5", "1 500.5", "100 000", "1\u202f234\u202f567", "1234,567", "1234.567", "200.000", "200,000", "1e3", "-3", "+4", "-2.000", "12.340", "12,340", "abc", "", "1 50", "0x10", "1,,5", "1.2.3", "0.250", "0,250"];
    for (const lang of LANGS) for (const form of forms) {
      const [build, bench] = [readNumber(form, lang), typedNumber(form, lang)];
      if (build.value !== undefined && Number.isFinite(bench)) expect(build.value, `${form} ${lang}`).toBe(bench);
      else if (build.value !== undefined) expect(lang === "en" && /^[-+]?[\d ]*,\d*$/.test(form), `only Build reads ${form} ${lang}`).toBe(true);
      else if (Number.isFinite(bench)) expect(build.error?.key, `only the Bench reads ${form} ${lang}`).toBe("build.expr.unclear");
    }
  });
});

describe("a number box shows plain digits (I14)", () => {
  it("never writes an exponent, and uses a comma in Spanish", () => {
    expect(writeNumber(0.0000001)).toBe("0.0000001");
    expect(writeNumber(0.0000001, "es")).toBe("0,0000001");
    expect(writeNumber(1.5e-7, "es")).toBe("0,00000015");
    expect(writeNumber(2.5e-10)).toBe("0.00000000025");
    expect(writeNumber(1e21)).toBe("1000000000000000000000");
    expect(writeNumber(1234.5, "es")).toBe("1234,5");
    expect(writeNumber(2000, "es")).toBe("2000");
    expect(writeNumber(0.1 + 0.2)).toBe("0.3");
    expect(writeNumber(-0.000000123456789, "es")).toBe("-0,000000123457");
  });
  it("is read back as the same number in the same language", () => {
    for (const n of [0, 1e-7, 1.5e-7, 2.5e-10, 1e-12, 0.001, 0.25, 1, 2, 2.5, 1.375, 999.999, 1000, 2000, 2500, 16817.18, 123456, 1e6, 1e9, 1e21, 123456e20].flatMap((n) => [n, -n])) {
      for (const lang of LANGS) {
        const shown = writeNumber(n, lang);
        expect(shown, String(n)).not.toMatch(/e/i);
        expect(readNumber(shown, lang).value, `${shown} ${lang}`).toBe(Number(n.toPrecision(6)));
      }
    }
  });
});

/** A bar of one material under a weight. It may sag by its length divided by `droop`. */
const bar = (part: Partial<Part>, load: Partial<TestSettings["load"]>, sizes: Record<string, string> = { length: "100", width: "20", height: "10" }): Design => {
  const own = newPart("Bar", newStep("bar", "mm", sizes), part);
  const design = { ...newDesign("t"), parts: [own] };
  return { ...design, tests: { ...design.tests, load: { ...design.tests.load, part: own.id, kg: 1, where: "tip", held: "one", staysOn: false, margin: 2, droop: 20, ...load } } };
};
const tank = (part: Partial<Part>, pressure: Partial<TestSettings["pressure"]>, ends = "domed"): Design => {
  const own = newPart("Tank", newStep("tank", "mm", { outside: "60", wall: "2", length: "120" }, { ends }), part);
  const design = { ...newDesign("t"), parts: [own] };
  return { ...design, tests: { ...design.tests, pressure: { ...design.tests.pressure, part: own.id, bar: 1, margin: 4, staysOn: true, ...pressure } } };
};
const loaded = (design: Design) => testLoad(design, resolveDesign(design)) as LoadReport;
const withLoad = (design: Design, load: Partial<TestSettings["load"]>): Design => ({ ...design, tests: { ...design.tests, load: { ...design.tests.load, ...load } } });
/** The low end of "a real one most likely gives way at". */
const lowEnd = (report: TestReport, label: string): number => (report.numbers.find((item) => item.label.key === label)!.value.vars as unknown as { low: { vars: { n: number } } }).low.vars.n;
const MAKINGS = ["printed", "cut", "moulded"] as const;
const MARGINS = [1, 1.5, 2, 3, 4];

describe("nothing passes above the low end of the app's own range (I3)", () => {
  it("holds for every material and making, lasting and short loads, margins 1 to 4", () => {
    let [judged, byRange, byMargin] = [0, 0, 0];
    for (const material of Object.keys(MATERIALS)) for (const making of MAKINGS) for (const staysOn of [true, false]) for (const margin of MARGINS) for (const held of ["one", "both"] as const) for (const droop of [1, 200]) {
      const design = bar({ material, making }, { staysOn, margin, held, droop });
      const report = loaded(design);
      if (report.safeKg === undefined) continue;
      const row = `${material} ${making} ${staysOn ? "lasting" : "short"} margin ${margin} ${held} droop ${droop}`;
      const low = lowEnd(report, "build.number.breaks");
      expect(report.safeKg, row).toBeLessThanOrEqual(low * (1 + 1e-9));
      // The verdict goes by the same number: just under it passes, just over it does not.
      const [under, over] = [0.999, 1.002].map((share) => loaded(withLoad(design, { kg: report.safeKg! * share })));
      expect(under.verdict, row).not.toBe("fail");
      expect(over.verdict, row).toBe("fail");
      expect(over.safeKg, row).toBeCloseTo(report.safeKg, 9);
      judged += 1;
      const told = report.notes.some((note) => note.key === "build.load.note.realLimits");
      expect(told, row).toBe(report.findings.some((finding) => finding.id === "real"));
      if (told) byRange += 1; else byMargin += 1;
    }
    expect(judged).toBeGreaterThan(400);
    // Both kinds of row are in the table: where the range is what limits, and where the margin or the sag is.
    expect(byRange).toBeGreaterThan(40);
    expect(byMargin).toBeGreaterThan(40);
  });
  it("gives the reviewer's printed part under a lasting load a safe weight at the low end, and says why", () => {
    const design = bar({ material: "pla", making: "printed" }, { staysOn: true, margin: 2, droop: 1 });
    const report = loaded(design);
    const low = lowEnd(report, "build.number.breaks");
    expect(report.verdict).toBe("pass");
    expect(report.safeKg).toBeCloseTo(low, 9);
    const note = report.notes.find((item) => item.key === "build.load.note.realLimits")!;
    expect(note.vars!.safe).toBe(report.safeKg);
    expect(note.vars!.holds as number).toBeGreaterThan(report.safeKg!);
    expect(says.en(note)).toMatch(/^The safe weight is [\d.]+ kg because a real one may give way from there\. Your safety margin alone would allow [\d.]+ kg\.$/);
    expect(says.es(note)).toMatch(/^El peso seguro es [\d,]+ kg porque una de verdad puede ceder desde ahí\./);
    // Between the two limits it fails, and the headline says which limit it is.
    const between = loaded(withLoad(design, { kg: (report.safeKg! + (note.vars!.holds as number)) / 2 }));
    expect(between.verdict).toBe("fail");
    expect(between.headline.key).toBe("build.load.fail.real");
    expect(between.findings.filter((finding) => finding.level === "fail").map((finding) => finding.id)).toEqual(["real"]);
    for (const lang of LANGS) expect(says[lang](between.headline)).not.toMatch(/\{\w+\}|build\./);
    // A short load on a cut metal part is limited by the margin, and nothing is said of the range.
    const metal = loaded(bar({ material: "aluminium", making: "cut" }, { margin: 2 }));
    expect(metal.notes.some((item) => item.key === "build.load.note.realLimits")).toBe(false);
    expect(metal.findings.some((finding) => finding.id === "real")).toBe(false);
  });
  it("only offers fixes that pass by the same rule", () => {
    const start = bar({ material: "pla", making: "printed" }, { staysOn: true, margin: 2, droop: 1 });
    const first = loaded(start);
    const holds = first.notes.find((item) => item.key === "build.load.note.realLimits")!.vars!.holds as number;
    const design = withLoad(start, { kg: (first.safeKg! + holds) / 2 });
    const report = runTest(design, "load");
    expect(report.verdict).toBe("fail");
    const fixes = suggestFixes(design, "load", report);
    expect(fixes.length).toBeGreaterThan(0);
    for (const fix of fixes) {
      const after = runTest(fix.design, "load") as LoadReport;
      expect(after.verdict, fix.id).toBe("pass");
      expect(after.safeKg!, fix.id).toBeGreaterThanOrEqual(fix.design.tests.load.kg * (1 - 1e-9));
      expect(after.safeKg!, fix.id).toBeLessThanOrEqual(lowEnd(after, "build.number.breaks") * (1 + 1e-9));
    }
  });
  it("holds for pressure too: the safe pressure is never above the low end of its range", () => {
    let [judged, byRange] = [0, 0];
    for (const material of Object.keys(MATERIALS)) for (const making of MAKINGS) for (const staysOn of [true, false]) for (const margin of MARGINS) for (const ends of ["domed", "flat"]) {
      const design = tank({ material, making }, { staysOn, margin }, ends);
      const report = runTest(design, "pressure") as PressureReport;
      if (typeof report.safeBar !== "number") continue;
      const row = `${material} ${making} ${staysOn ? "lasting" : "short"} margin ${margin} ${ends}`;
      expect(report.safeBar, row).toBeLessThanOrEqual(lowEnd(report, "build.number.gives") * (1 + 1e-9));
      const at = (share: number) => runTest({ ...design, tests: { ...design.tests, pressure: { ...design.tests.pressure, bar: report.safeBar! * share } } }, "pressure") as PressureReport;
      const [under, over] = [at(0.999), at(1.002)];
      expect(under.findings.filter((finding) => finding.used !== undefined).every((finding) => finding.level !== "fail"), row).toBe(true);
      expect(over.findings.some((finding) => finding.used !== undefined && finding.level === "fail"), row).toBe(true);
      const limit = over.headline.vars?.limit as Msg | undefined;
      if (limit) {
        expect(limit.vars!.safe, row).toBeCloseTo(report.safeBar, 9);
        for (const lang of LANGS) expect(says[lang](over.headline), row).not.toMatch(/\{\w+\}|build\./);
      }
      judged += 1;
      const told = under.notes.some((note) => note.key === "build.pressure.note.realLimits");
      expect(told, row).toBe(limit?.key === "build.pressure.limit.real");
      if (told) byRange += 1;
    }
    expect(judged).toBeGreaterThan(100);
    expect(byRange).toBeGreaterThan(20);
    expect(judged - byRange).toBeGreaterThan(20);
  });
});

describe("the headline gives the weight to count on, and says which limit it is (I13)", () => {
  it("names the sag limit when that is the lower one", () => {
    const design = bar({ material: "pla", making: "printed" }, { kg: 5, margin: 2, droop: 20 }, { length: "80", width: "15", height: "5" });
    const report = loaded(design);
    expect(report.verdict).toBe("fail");
    const limit = report.headline.vars!.limit as Msg;
    expect(limit.key).toBe("build.load.limit.sag");
    expect(limit.vars!.holds as number).toBeGreaterThan(report.safeKg!);
    expect(report.headline.vars!.safe).toBe(report.safeKg);
    expect(limit.vars!.safe).toBe(report.safeKg);
    const safe = nice(report.safeKg!, "en-US");
    expect(says.en(report.headline)).toContain(`from ${safe} kg it sags more than you allow. Count on ${safe} kg, not 5 kg.`);
    expect(says.en({ key: "build.unit.kg", vars: { n: report.safeKg! } })).toBe(says.en(report.numbers.find((item) => item.label.key === "build.number.safeLoad")!.value));
    expect(says.es(report.headline)).toContain(`Cuenta con ${nice(report.safeKg!, "es")} kg, no 5 kg.`);
  });
  it("never names a weight above the safe weight as what it holds, whatever limits", () => {
    let seen = 0;
    const kinds = new Set<string>();
    for (const material of ["pla", "petg", "acrylic", "aluminium", "steel", "pine"]) for (const making of MAKINGS) for (const staysOn of [true, false]) for (const margin of MARGINS) for (const droop of [1, 20, 60, 1000]) for (const times of [1.01, 1.6, 4]) {
      const first = loaded(bar({ material, making }, { staysOn, margin, droop }));
      if (first.safeKg === undefined) continue;
      const report = loaded(bar({ material, making }, { staysOn, margin, droop, kg: first.safeKg * times }));
      expect(report.verdict).toBe("fail");
      expect(report.headline.vars!.safe, report.headline.key).toBeCloseTo(report.safeKg!, 9);
      const limit = report.headline.vars!.limit as Msg | undefined;
      if (limit) { expect(limit.vars!.safe).toBeCloseTo(report.safeKg!, 9); kinds.add(limit.key); } else expect(report.headline.key).toBe("build.load.fail.droop");
      for (const lang of LANGS) expect(says[lang](report.headline)).not.toMatch(/\{\w+\}|build\.|undefined|NaN/);
      seen += 1;
    }
    expect(seen).toBeGreaterThan(300);
    expect([...kinds].sort()).toEqual(["build.load.limit.count", "build.load.limit.countSag", "build.load.limit.margin", "build.load.limit.real", "build.load.limit.sag"]);
  });
});
