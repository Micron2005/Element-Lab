"use client";

import { useId, useState } from "react";
import { showLength } from "@/lib/build/format";
import type { Unit } from "@/lib/build/types";
import { useT } from "../LocaleProvider";

/** A size typed as a number, a name or a sum. What is typed is kept even while it is wrong. */
export function SizeField({ label, value, mm, unit, problem, step, least, suffix, onChange }: {
  label: string;
  value: string;
  /** What it works out to, in mm (or the plain number for angles). */
  mm?: number;
  unit: Unit;
  problem?: string;
  step: number;
  least: number;
  suffix?: string;
  onChange: (value: string) => void;
}) {
  const { locale, t } = useT();
  const id = useId();
  const plain = /^\s*-?[\d.,]+\s*$/.test(value);
  const current = Number(value.replace(",", "."));
  const nudge = (by: number) => onChange(String(Number(Math.max(least, current + by).toFixed(4))));
  return (
    <div className="build-field">
      <label htmlFor={id}>{label}</label>
      <div className="build-size">
        {plain && <button type="button" className="build-nudge" aria-label={t("build.sizes.less", { what: label })} onClick={() => nudge(-step)}><span aria-hidden="true">−</span></button>}
        <input id={id} className="input" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} value={value} maxLength={120}
          aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-problem` : plain ? undefined : `${id}-is`} onChange={(event) => onChange(event.target.value)} />
        <span className="build-suffix" aria-hidden="true">{suffix ?? unit}</span>
        {plain && <button type="button" className="build-nudge" aria-label={t("build.sizes.more", { what: label })} onClick={() => nudge(step)}><span aria-hidden="true">+</span></button>}
      </div>
      {!plain && !problem && mm !== undefined && <span className="build-hint" id={`${id}-is`}>{t("build.sizes.is", { size: suffix ? `${mm}${suffix}` : showLength(mm, unit, locale) })}</span>}
      {problem && <span className="build-problem" id={`${id}-problem`}>{problem}</span>}
    </div>
  );
}

/** A plain number. Half-typed values stay in the box and only good ones are used. */
export function NumberField({ label, value, min, max, onChange, hint }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void; hint?: string }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="build-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" type="text" inputMode="decimal" autoComplete="off" value={draft ?? String(Number(value.toPrecision(6)))} aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => {
          setDraft(event.target.value);
          const next = Number(event.target.value.replace(",", "."));
          if (event.target.value.trim() && Number.isFinite(next) && next >= min && next <= max) onChange(next);
        }}
        onBlur={() => setDraft(null)} />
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
