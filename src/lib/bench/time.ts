import { DEFAULT_LOCALE, tr, type Locale } from "../i18n";

/** A time in seconds, written short. It lives here so that the Bench's model needs nothing from the Lab, which asks the Bench. */
export function fmtTime(s: number, locale: Locale = DEFAULT_LOCALE) {
  if (s < 60) return `${Math.round(s).toLocaleString(locale === "es" ? "es" : "en-US")} s`;
  if (s < 3600) return `${Math.round(s / 60).toLocaleString(locale === "es" ? "es" : "en-US")} min`;
  // Up to ten days, the longest the Bench can wait, in hours; beyond that in days, and from three years in years.
  if (s <= 240 * 3600) return `${(s / 3600).toLocaleString(locale === "es" ? "es" : "en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`;
  const days = Math.round(s / 86400);
  if (days < 1096) return tr(locale, "bench.time.days", { count: days.toLocaleString(locale === "es" ? "es" : "en-US") });
  return tr(locale, "bench.time.years", { count: Math.round(days / 365.25).toLocaleString(locale === "es" ? "es" : "en-US") });
}

/**
 * A waiting time given in minutes, in days, hours and minutes: "4 days", "1 day 12 h", "1 h 30 min".
 * Empty below an hour, where the minutes say it already.
 */
export function longTime(minutes: number, locale: Locale = DEFAULT_LOCALE): string {
  if (!Number.isFinite(minutes) || minutes < 60) return "";
  const whole = Math.round(minutes);
  const [days, hours, left] = [Math.floor(whole / 1440), Math.floor((whole % 1440) / 60), whole % 60];
  return [
    days ? tr(locale, days === 1 ? "bench.time.day" : "bench.time.days", { count: days }) : "",
    hours ? `${hours} h` : "",
    left ? `${left} min` : "",
  ].filter(Boolean).join(" ");
}

/** Minutes as the Bench's reports give them: the number, and in days and hours beside it once that reads easier. */
export function minutesText(minutes: number, shown: string, locale: Locale = DEFAULT_LOCALE): string {
  const long = minutes >= 600 ? longTime(minutes, locale) : "";
  return long ? `${shown} min (${long})` : `${shown} min`;
}
