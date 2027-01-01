"use client";

import { useId, useState } from "react";
import { readNumber, readSum, showSum, usedNumber, writeNumber } from "@/lib/build/expr";
import { makeSay, nice, numberProblem, numberRange, showLength } from "@/lib/build/format";
import type { Unit } from "@/lib/build/types";
import { useT } from "../LocaleProvider";

/**
 * A size typed as a number, a name or a sum. What is typed is kept even while it is wrong. The design keeps the sum in one form for everyone
 * (a point for the decimals); the box shows and reads it as the reader's language writes numbers, and asks when a number could be two.
 */
export function SizeField({ label, value, mm, unit, problem, step, least, suffix, shared, onChange }: {
  label: string;
  value: string;
  /** What it works out to, in mm (or the plain number for angles). */
  mm?: number;
  unit: Unit;
  problem?: string;
  step: number;
  least: number;
  suffix?: string;
  /** The size is one that other places use too, by this name: what is typed changes them all, unless it is taken off the name. */
  shared?: { name: string; alone: () => void };
  onChange: (value: string) => void;
}) {
  const { locale, t } = useT();
  const id = useId();
  // What was typed stays in the box for as long as it is what the design holds, or what was asked about.
  const [draft, setDraft] = useState<{ text: string; kept: string; locale: string; ask?: string } | null>(null);
  const mine = draft && draft.kept === value && draft.locale === locale ? draft : null;
  const typed = readNumber(value).value;
  const plain = typed !== undefined && !mine?.ask;
  const current = typed ?? 0;
  const nudge = (by: number) => onChange(String(Number(Math.max(least, current + by).toFixed(4))));
  const shown = showSum(value, locale);
  // A number that could be two is not used: the size stays as it was until it is typed one way or the other.
  const wrong = mine?.ask ? t("build.number.notUsed", { why: mine.ask, value: shown }) : problem;
  const type = (text: string) => {
    const read = readSum(text, locale);
    if (read.error) return setDraft({ text, kept: value, locale, ask: makeSay(t, locale === "es" ? "es" : "en-US", "mm")(read.error) });
    setDraft({ text, kept: read.text, locale });
    if (read.text !== value) onChange(read.text);
  };
  return (
    <div className="build-field">
      <label htmlFor={id}>{label}</label>
      <div className="build-size">
        {plain && <button type="button" className="build-nudge" aria-label={t("build.sizes.less", { what: label })} onClick={() => nudge(-step)}><span aria-hidden="true">−</span></button>}
        <input id={id} className="input" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} value={mine ? mine.text : shown} maxLength={120}
          aria-invalid={wrong ? true : undefined} aria-describedby={[wrong ? `${id}-problem` : plain ? "" : `${id}-is`, shared ? `${id}-shared` : ""].filter(Boolean).join(" ") || undefined} onChange={(event) => type(event.target.value)}
          onBlur={() => { if (!mine?.ask) setDraft(null); }} />
        <span className="build-suffix" aria-hidden="true">{suffix ?? unit}</span>
        {plain && <button type="button" className="build-nudge" aria-label={t("build.sizes.more", { what: label })} onClick={() => nudge(step)}><span aria-hidden="true">+</span></button>}
      </div>
      {!plain && !wrong && mm !== undefined && <span className="build-hint" id={`${id}-is`}>{t("build.sizes.is", { size: suffix !== undefined ? `${nice(mm, locale)}${suffix}` : showLength(mm, unit, locale) })}</span>}
      {wrong && <span className="build-problem" id={`${id}-problem`} role={mine?.ask ? "alert" : undefined}>{wrong}</span>}
      {shared && (
        <span className="build-hint build-shared">
          <span id={`${id}-shared`}>{t("build.sizes.shared", { name: shared.name })}</span>{" "}
          <button type="button" aria-label={t("build.sizes.aloneWhat", { what: label })} onClick={shared.alone}>{t("build.sizes.alone")}</button>
        </span>
      )}
    </div>
  );
}

/** A plain number. What is typed stays in the box, and when it cannot be used the box says so and names the value still in use. */
export function NumberField({ label, value, min, max, onChange, hint, whole }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void; hint?: string; /** For things that are counted: the nearest whole number is used. */ whole?: boolean }) {
  const { locale, t } = useT();
  const id = useId();
  const [draft, setDraft] = useState<{ text: string; used: number; before: number } | null>(null);
  // Undo, a fix or another design can change the value from outside. Then the old typing no longer counts.
  const text = draft && draft.used === value ? draft.text : null;
  const read = text === null ? { value } : readNumber(text, locale);
  // The line names the value still in use the way the box shows it.
  const problem = numberProblem(t, locale, read, value, min, max);
  return (
    <div className="build-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" type="text" inputMode="decimal" autoComplete="off" value={text ?? writeNumber(value, locale)} aria-invalid={problem ? true : undefined} aria-describedby={[problem && `${id}-problem`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined}
        onChange={(event) => {
          const next = usedNumber(event.target.value, min, max, whole, locale);
          // A number that is too large is not half used: the "1" on the way to 1e9 gives way to what was there before the typing (U15).
          const before = draft && draft.used === value ? draft.before : value;
          const typed = readNumber(event.target.value, locale).value;
          const use = next ?? (typed === undefined ? value : before);
          setDraft({ text: event.target.value, used: use, before });
          if (use !== value || next !== undefined) onChange(use);
        }}
        onBlur={() => { if (!problem || !text?.trim()) setDraft(null); }} />
      {problem && <span className="build-problem" id={`${id}-problem`} role="alert">{problem}</span>}
      {hint && <span className="build-hint" id={`${id}-hint`}>{hint}</span>}
    </div>
  );
}

/** What was read on the real one. Empty is allowed: only what was measured counts. */
export function ReadField({ label, hint, value, limits, onChange }: { label: string; hint?: string; value: number | undefined; limits: [number, number]; onChange: (value: number | undefined) => void }) {
  const { locale, t } = useT();
  const id = useId();
  const [draft, setDraft] = useState<{ text: string; used: number | undefined } | null>(null);
  const text = draft && draft.used === value ? draft.text : null;
  const read = text?.trim() ? readNumber(text, locale) : undefined;
  const typed = read?.value;
  const bad = !!text?.trim() && (typed === undefined || typed < limits[0] || typed > limits[1]);
  // What is wrong with the typing itself comes before the range it has to be in.
  const why = read?.error ? makeSay(t, locale === "es" ? "es" : "en-US", "mm")(read.error) : numberRange(t, locale, limits[0], limits[1]);
  return (
    <div className="build-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" type="text" inputMode="decimal" autoComplete="off" value={text ?? (value === undefined ? "" : writeNumber(value, locale))} aria-invalid={bad || undefined} aria-describedby={[bad && `${id}-problem`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined}
        onChange={(event) => {
          const next = event.target.value.trim() ? readNumber(event.target.value, locale).value : undefined;
          const good = next === undefined ? !event.target.value.trim() : next >= limits[0] && next <= limits[1];
          setDraft({ text: event.target.value, used: good ? next : value });
          if (good) onChange(next);
        }} onBlur={() => { if (!bad) setDraft(null); }} />
      {bad && <span className="build-problem" id={`${id}-problem`} role="alert">{why}</span>}
      {hint && <span className="build-hint" id={`${id}-hint`}>{hint}</span>}
    </div>
  );
}

export function Choice<T extends string>({ label, value, options, onChange, hint, children }: {
  label: string;
  value: T;
  options?: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  hint?: string;
  children?: React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="build-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value} aria-describedby={hint ? `${id}-hint` : undefined} onChange={(event) => onChange(event.target.value as T)}>
        {options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        {children}
      </select>
      {hint && <span className="build-hint" id={`${id}-hint`}>{hint}</span>}
    </div>
  );
}

export function Tick({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="build-tick"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>{label}</span></label>;
}
