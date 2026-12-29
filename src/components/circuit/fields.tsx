"use client";

import { useId, useState } from "react";
import { partDef, type OptionDef, type ValueDef } from "@/lib/circuit/catalog";
import { pinName, showAmount } from "@/lib/circuit/format";
import type { Circuit, CircuitPart, Unit } from "@/lib/circuit/types";
import { readAmount, writeAmount } from "@/lib/circuit/view";
import { Choice, Tick } from "../build/fields";
import { useT } from "../LocaleProvider";

/** A value typed as "4.7k" or "100n". What is typed stays, and when it cannot be used the box says which value still counts. */
export function AmountField({ label, value, unit, min, max, onChange }: { label: string; value: number; unit: Unit; min: number; max: number; onChange: (value: number) => void }) {
  const { locale, t } = useT();
  const id = useId();
  const [draft, setDraft] = useState<{ text: string; used: number } | null>(null);
  // Undo, a fix or another part can change the value from outside. Then the old typing no longer counts.
  const text = draft && draft.used === value ? draft.text : null;
  const read = text === null ? value : readAmount(text, locale);
  const bad = read === undefined || read < min || read > max;
  return (
    <div className="build-field">
      <label htmlFor={id}>{label}</label>
      <div className="build-size">
        <input id={id} className="input" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={20} value={text ?? writeAmount(value, locale)} aria-invalid={bad || undefined} aria-describedby={bad ? `${id}-problem` : undefined}
          onChange={(event) => {
            const next = readAmount(event.target.value, locale);
            const good = next !== undefined && next >= min && next <= max;
            setDraft({ text: event.target.value, used: good ? next : value });
            if (good) onChange(next);
          }}
          onBlur={() => { if (!bad || !text?.trim()) setDraft(null); }} />
        <span className="build-suffix" aria-hidden="true">{unit}</span>
      </div>
      {bad && <span className="build-problem" id={`${id}-problem`} role="alert">{t("circuit.number.bad", { min: showAmount(min, unit, locale), max: showAmount(max, unit, locale), example: unit === "Ω" ? "4.7k" : unit === "F" ? "100n" : writeAmount(value, locale), now: showAmount(value, unit, locale) })}</span>}
    </div>
  );
}

/** From a bright day to a dark room is far more than one slider can show evenly, so light goes in equal steps of "times as much". */
const isWide = (def: ValueDef) => def.unit === "lx" || def.unit === "Hz";
/** Places on Earth and small weights are far finer than one step. */
const stepOf = (def: ValueDef) => (def.key === "north" || def.key === "east" ? 0.001 : def.max - def.min > 20 ? 1 : 0.1);
export function Slider({ def, label, value, onChange }: { def: ValueDef; label: string; value: number; onChange: (value: number) => void }) {
  const { locale } = useT();
  const id = useId();
  const wide = isWide(def);
  // From nothing up to all a motor can give, small or huge: finer at the low end.
  const fine = (def.key === "against" || def.unit === "kg" || def.unit === "ppm") && def.min === 0;
  const [low, high] = fine ? [0, 100] : wide ? [Math.log10(def.min), Math.log10(def.max)] : [def.min, def.max];
  const from = (next: number) => (fine ? Number((def.max * (next / 100) ** 2).toPrecision(2)) : wide ? Number((10 ** next).toPrecision(2)) : next);
  return (
    <div className="build-field circuit-slider">
      <label htmlFor={id}>{label}<output htmlFor={id}>{showAmount(value, def.unit, locale)}</output></label>
      <input id={id} type="range" min={low} max={high} step={fine ? 1 : wide ? 0.05 : stepOf(def)} value={fine ? 100 * Math.sqrt(Math.max(0, value) / def.max) : wide ? Math.log10(value) : value} aria-valuetext={showAmount(value, def.unit, locale)}
        onChange={(event) => { const next = Number(event.target.value); onChange(Math.min(def.max, Math.max(def.min, from(next)))); }} />
    </div>
  );
}

export function OptionField({ def, value, label: own, onChange }: { def: OptionDef; value: string; label?: string; onChange: (value: string) => void }) {
  const { t } = useT();
  const label = own ?? t(`circuit.option.${def.key}`);
  if (def.values.length === 2 && def.values.includes("yes")) return <Tick label={label} checked={value === "yes"} onChange={(checked) => onChange(checked ? "yes" : "no")} />;
  return <Choice label={label} value={value} options={[...def.values].sort(def.plain && def.values.every((item) => !Number.isNaN(Number(item))) ? (a, b) => Number(a) - Number(b) : () => 0).map((item) => ({ value: item, label: def.plain && item !== "none" ? item : t(`circuit.choice.${item}`) }))} onChange={onChange} />;
}

/** Every pin of the circuit, by part. */
export function PinChoice({ label, circuit, names, value, not, onChange }: { label: string; circuit: Circuit; names: Map<string, string>; value: string; not?: string; onChange: (ref: string) => void }) {
  const { t } = useT();
  return (
    <Choice label={label} value={value} onChange={onChange}>
      <option value="">{t("circuit.chosen.pick")}</option>
      {circuit.parts.filter((part) => part.id !== not).map((part) => <optgroup key={part.id} label={names.get(part.id)}>{pinsOf(circuit, part, t).map((pin) => <option key={pin.id} value={`${part.id}.${pin.id}`}>{t("circuit.pinOf", { pin: pin.name, part: names.get(part.id) ?? "" })}</option>)}</optgroup>)}
    </Choice>
  );
}
/** Pins with their names, telling apart those that share one, such as the many GND pins of a board. */
export function pinsOf(circuit: Circuit, part: CircuitPart, t: Parameters<typeof pinName>[3]) {
  const list = (partDef(part.kind, circuit.own)?.pins(part) ?? []).map((pin) => ({ ...pin, name: pinName(circuit, part, pin.id, t) }));
  return list.map((pin, k) => (list.some((other, n) => n !== k && other.name === pin.name) ? { ...pin, name: `${pin.name} ${list.slice(0, k + 1).filter((other) => other.name === pin.name).length}` } : pin));
}
