"use client";

import { useState } from "react";

/** A number you can type freely: half-typed or empty is fine, and it settles inside its limits when you leave. */
export default function NumberInput({ id, value, min, max, step = 1, whole = false, className = "input", describedBy, onChange }: {
  id: string; value: number; min: number; max: number; step?: number | "any"; whole?: boolean; className?: string; describedBy?: string; onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const read = (raw: string) => { const next = Number(raw); return raw.trim() === "" || !Number.isFinite(next) ? null : whole ? Math.round(next) : next; };
  return (
    <input id={id} className={className} type="number" min={min} max={max} step={step} value={draft ?? String(value)} aria-describedby={describedBy}
      onChange={(event) => {
        setDraft(event.target.value);
        const next = read(event.target.value);
        if (next !== null && next >= min && next <= max) onChange(next);
      }}
      onBlur={() => {
        const next = draft === null ? null : read(draft);
        if (next !== null) onChange(Math.max(min, Math.min(max, next)));
        setDraft(null);
      }} />
  );
}
