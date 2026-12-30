import { describe, expect, it } from "vitest";
import { cleanDesign } from "./clean";
import { newDesign, newPart, newStep } from "./doc";
import { testLoad } from "./load";
import { bookStock, stockOf } from "./mixes";
import { testPressure } from "./pressure";
import { resolveDesign } from "./resolve";
import { starter } from "./starters";
import { learned, setTried, triedKey, triedNotes, withTried } from "./tried";
import type { Design, Tried } from "./types";

/** A strip of 10 × 4 mm over 80 mm. */
const strip = { span: 80, wide: 10, thick: 4 };
/** The same strip as a part, lying on its two ends with the weight in its middle. */
const asPart = (kg: number, margin = 1): Design => {
  const bar = newPart("bar", newStep("bar", "mm", { length: "80", width: "10", height: "4" }), { material: "pla", making: "printed" });
  const design = { ...newDesign("t"), parts: [bar] };
  return { ...design, tests: { ...design.tests, load: { part: bar.id, kg, where: "tip", held: "both", staysOn: false, margin, droop: 1 } } };
};
const load = (design: Design) => testLoad(design, resolveDesign(design));
const with_ = (design: Design, tried: Tried) => setTried(design, triedKey(design.parts[0]), tried);
const range = (design: Design, key: string) => { const { low, high } = load(design).numbers.find((item) => item.label.key === key)!.value.vars as unknown as Record<"low" | "high", { vars: { n: number | { mm: number } } }>; return [low, high].map(({ vars: { n } }) => (typeof n === "number" ? n : n.mm)); };

describe("a strip that was really broken", () => {
  it("gives the strength and stiffness of the textbook", () => {
    // 3FL / 2bt²: 10 kg over 80 mm is 73.6 MPa. FL³ / 4bt³d: 2 kg that bends it 1.5 mm is 2.62 GPa.
    expect(learned({ ...strip, broke: 10 }, "plastic").along! * 1.5 / 0.85).toBeCloseTo(73.6, 1);
    expect(learned({ ...strip, sagKg: 2, sag: 1.5 }, "plastic").stiffnessGPa).toBeCloseTo(2.616, 3);
    expect(learned({ span: 80, broke: 10 }, "plastic")).toEqual({});
  });
  it("tells that the same strip breaks at the same weight, and bends as far", () => {
    const design = with_(asPart(2), { ...strip, broke: 10, sagKg: 2, sag: 1.5 });
    const [low, high] = range(design, "build.number.breaks");
    expect(low).toBeLessThan(10);
    expect(high).toBeGreaterThan(10);
    expect(high / low).toBeLessThan(1.5);
    const [least, most] = range(design, "build.number.droopReal");
    expect(least).toBeLessThan(1.5);
    expect(most).toBeGreaterThan(1.5);
    const before = range(asPart(2), "build.number.breaks");
    expect(before[1] / before[0]).toBeGreaterThan(high / low);
    expect(load(design).notes.map((note) => note.key)).toContain("build.tried.used");
  });
  it("keeps the weak way in step, or takes it from a strip of its own", () => {
    const design = asPart(1);
    const plain = stockOf(design, design.parts[0])!.grade;
    const one = stockOf(with_(design, { ...strip, broke: 8 }), design.parts[0])!.grade;
    expect(one.across / one.along).toBeCloseTo(plain.across / plain.along, 6);
    const two = stockOf(with_(design, { ...strip, broke: 8, up: 2 }), design.parts[0])!.grade;
    expect(two.across / two.along).toBeCloseTo(0.25, 6);
  });
  it("never lets a good strip make a bottle look safer", () => {
    const design = starter("bottle", (key) => key);
    const safe = (from: Design) => testPressure(from, resolveDesign(from)).safeBar!;
    const all = (tried: Tried) => design.parts.reduce((from, part) => setTried(from, triedKey(part), tried), design);
    expect(safe(all({ ...strip, broke: 40, up: 30 }))).toBeCloseTo(safe(design), 9);
    expect(safe(all({ ...strip, broke: 3, up: 0.5 }))).toBeLessThan(safe(design) * 0.8);
  });
  it("points at strips that cannot be right", () => {
    const part = { material: "pla", making: "printed" as const };
    const book = bookStock(newDesign("t"), part)!;
    const notes = (tried: Tried) => triedNotes(book, { ...strip, ...tried }).map((note) => note.text.key.slice(12));
    expect(notes({ broke: 10 })).toEqual(["good"]);
    expect(notes({ broke: 2 })).toEqual(["weak"]);
    expect(notes({ broke: 40 })).toEqual(["strong"]);
    expect(notes({ broke: 10, up: 14 })).toEqual(["swapped"]);
    expect(notes({ broke: 10, thick: 8 })).toContain("short");
    expect(notes({ sagKg: 1, sag: 40 })).toEqual(["sagOdd"]);
  });
  it("gives a mix of your own the stiffness that nobody published", () => {
    const design = with_(asPart(1), { ...strip, sagKg: 2, sag: 1.5 });
    const book = bookStock(design, design.parts[0])!;
    const made = withTried(design, design.parts[0], { ...book, known: undefined, grade: { ...book.grade, stiffnessGPa: null } });
    expect(made.grade.stiffnessGPa).toBeCloseTo(2.616, 3);
    expect(made.grade.along).toBe(book.grade.along);
  });
  it("is kept in files, and rubbish is not", () => {
    const design = with_(asPart(1), { ...strip, broke: 10 });
    expect(cleanDesign(JSON.parse(JSON.stringify(design)))!.tried).toEqual(design.tried);
    expect(cleanDesign({ ...design, tried: { "pla|printed": { span: -1, wide: "9" }, "__proto__|cut": { span: 5 }, x: { span: 50 } } })).not.toHaveProperty("tried");
    expect(with_(design, {})).not.toHaveProperty("tried");
  });
});
