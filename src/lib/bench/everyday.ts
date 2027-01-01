import type { Locale } from "../i18n";
import { EVERYDAY } from "../i18n/data/everydayWords";

/** The ones that differ from what the word stands for at home. Their words are `bench.everyday.<id>`. */
export const EVERYDAY_NOTES: ReadonlySet<string> = new Set(["acetic-acid", "citric-acid", "pva", "hydrogen-peroxide", "ethanol"]);

export const plainWords = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

/** The everyday name that was typed, or begun, in either language. */
export function everyday(id: string, typed: string, locale: Locale): string | undefined {
  const asked = plainWords(typed);
  if (asked.length < 3) return undefined;
  return [...(EVERYDAY[locale][id] ?? []), ...(EVERYDAY[locale === "en" ? "es" : "en"][id] ?? [])].find((name) => ` ${name}`.includes(` ${asked}`) || ` ${asked} `.includes(` ${name} `));
}
export const everydayIds = () => Object.keys(EVERYDAY.en);
