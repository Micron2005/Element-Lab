import { DEFAULT_LOCALE, type Locale } from "../i18n";

/** A time in seconds, written short. It lives here so that the Bench's model needs nothing from the Lab, which asks the Bench. */
export function fmtTime(s: number, locale: Locale = DEFAULT_LOCALE) {
  if (s < 60) return `${Math.round(s).toLocaleString(locale === "es" ? "es" : "en-US")} s`;
  if (s < 3600) return `${Math.round(s / 60).toLocaleString(locale === "es" ? "es" : "en-US")} min`;
  return `${(s / 3600).toLocaleString(locale === "es" ? "es" : "en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`;
}
