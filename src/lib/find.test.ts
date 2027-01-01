import { beforeAll, describe, expect, it } from "vitest";
import { find, findable, NEW, READING, TOOLS } from "./find";
import { tr, type Locale, type MessageKey } from "./i18n";
import { ago } from "./mine";

type Entries = Awaited<ReturnType<typeof findable>>;
const all = {} as Record<Locale, Entries>;
const top = (typed: string, locale: Locale = "en") => find(all[locale], typed, locale).map((item) => item.href);

describe("finding something to make from the front page", () => {
  beforeAll(async () => {
    for (const locale of ["en", "es"] as const) all[locale] = await findable((key) => tr(locale, key as MessageKey), locale);
  });

  it("knows every tool and page, and each thing once, with a name in both languages", () => {
    for (const locale of ["en", "es"] as const) {
      const links = all[locale].map((item) => item.href);
      expect(new Set(links).size).toBe(links.length);
      for (const tool of [...TOOLS, ...READING]) expect(links.some((href) => href.split("?")[0] === `/${tool}`)).toBe(true);
      // A text that is missing is shown as its key.
      for (const item of all[locale]) expect(item.title, item.href).not.toMatch(/^[a-z]+\.[a-zA-Z.]+$/);
    }
    expect(all.en.length).toBe(all.es.length);
  });

  it.each([
    ["a small fan", "/motors?start=fan"],
    ["I want to make a night light", "/circuits?start=night"],
    ["slime", "/bench?start=borax-slime"],
    ["soap dispenser", "/project?start=soap"],
    ["drone", "/robots?start=drone"],
    ["shelf bracket", "/build?start=bracket"],
    ["a lamp I can switch with my phone", "/circuits?start=webLamp"],
    ["gears", "/build?start=gears"],
    ["glue", "/bench?start=mussel-glue"],
    ["robot", `/robots?start=${NEW}`],
    ["periodic table", "/elements"],
    ["17HS19", "/motors?start=item%3A"],
    ["vinegar", "/bench?start=baking-soda-vinegar"],
    ["thermometer", "/circuits?start=demo%3Adht"],
  ])("%s: %s is among the first three", (typed, href) => {
    expect(top(typed).slice(0, 3).some((found) => found.startsWith(href)), top(typed).join(" ")).toBe(true);
  });

  it.each([
    ["un ventilador pequeño", "/motors?start=fan"],
    ["luz nocturna", "/circuits?start=night"],
    ["dron", "/robots?start=drone"],
    ["jabon", "/project?start=soap"],
    ["JABÓN", "/project?start=soap"],
    ["pegamento", "/bench?start=mussel-glue"],
  ])("in Spanish, %s: %s is among the first three", (typed, href) => {
    expect(top(typed, "es").slice(0, 3), top(typed, "es").join(" ")).toContain(href);
  });

  it.each([
    ["en", "brackit", "/build?start=bracket"], ["en", "arduno", "/circuits?start="], ["en", "bridge", `/build?start=${NEW}`], ["en", "phone stand", `/build?start=${NEW}`], ["en", "table leg", `/build?start=${NEW}`],
    ["en", "chair", `/build?start=${NEW}`], ["en", "toy for my kid", `/build?start=${NEW}`], ["en", "salt", "/bench"], ["en", "lava", "/bench?start=baking-soda-vinegar"],
    ["es", "sirkuito", `/circuits?start=${NEW}`], ["es", "silla", `/build?start=${NEW}`], ["es", "puente", `/build?start=${NEW}`], ["es", "sal", "/bench"],
  ] as const)("the first answer, in %s, to %s is %s, spelled wrong or not (U12)", (locale, typed, href) => {
    expect(top(typed, locale)[0], top(typed, locale).join(" ")).toMatch(new RegExp(`^${href.replace("?", "\\?")}`));
  });

  it("help alone is no bicycle that helps", () => expect(top("help").filter((href) => href.includes("bike"))).toEqual([]));

  it("says nothing for nothing, and nothing for what it does not know", () => {
    for (const typed of ["", "   ", "?!", "qqzzxx"]) expect(top(typed)).toEqual([]);
  });
});

describe("when something was last changed", () => {
  const now = new Date(2026, 5, 15, 12).getTime();
  it.each([[0, "today"], [1, "yesterday"], [3, "3 days ago"], [21, "3 weeks ago"], [90, "3 months ago"]])("%d days ago: %s", (days, words) => {
    expect(ago(new Date(2026, 5, 15 - days, 9).getTime(), now, "en")).toBe(words);
  });
  it("says nothing without a date", () => expect(ago(0, now, "en")).toBe(""));
});
