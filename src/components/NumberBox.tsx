"use client";

import { useState, type InputHTMLAttributes } from "react";

/** A number box that leaves alone what is being typed. What is out of range, or empty, is put right on leaving it. */
export default function NumberBox({ value, min, max, onChange, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "min" | "max" | "onChange" | "type"> & {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      value={draft ?? String(value)}
      onChange={(event) => {
        const raw = event.target.value.replace(/^0+(?=\d)/, "");
        setDraft(raw);
        const next = Number(raw);
        if (raw.trim() !== "" && Number.isFinite(next) && next >= min && next <= max) onChange(next);
      }}
      onBlur={() => {
        const next = Number(draft);
        if (draft !== null && draft.trim() !== "" && Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
        setDraft(null);
      }}
    />
  );
}
