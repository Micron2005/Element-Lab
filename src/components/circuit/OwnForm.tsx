"use client";

import { useEffect, useRef, useState } from "react";
import { LIMITS, safeLink } from "@/lib/circuit/clean";
import { newId } from "@/lib/circuit/doc";
import { isMove } from "@/lib/circuit/moves";
import { BEHAVIOURS, MOVE_MARKS, OWN_PINS, OWN_SHAPE } from "@/lib/circuit/own";
import type { OwnBehaviour, OwnPart } from "@/lib/circuit/types";
import { Choice, NumberField } from "../build/fields";
import { useT } from "../LocaleProvider";
import { AmountField } from "./fields";

const marksFor = (behaviour: OwnBehaviour, old: string[] = []) => { if (isMove(behaviour)) return [...MOVE_MARKS[behaviour]]; const { roles } = OWN_SHAPE[behaviour]; const start = { plus: "V+", minus: "GND", in: "IN", out: "OUT", give: "OUT", end: "SW" } as Record<string, string>; return Array.from({ length: Math.max(roles.length, old.length) }, (_, k) => old[k] ?? `${start[roles[k]] ?? "P"}${roles.filter((role) => role === roles[k]).length > 1 ? roles.slice(0, k + 1).filter((role) => role === roles[k]).length : roles[k] ? "" : k + 1}`); };

/** A part typed in from its data sheet: any chip there is, as well as its maker describes it. */
export default function OwnForm({ own, onKeep, onCancel, onDrop }: { own: OwnPart | null; onKeep: (own: OwnPart) => void; onCancel: () => void; onDrop?: () => void }) {
  const { t } = useT();
  const [part, setPart] = useState<OwnPart>(() => own ?? { id: newId(), name: "", sheet: "", behaviour: "none", pins: marksFor("none"), numbers: {} });
  const { roles, numbers } = OWN_SHAPE[part.behaviour];
  const set = (change: Partial<OwnPart>) => setPart({ ...part, ...change });
  // It opens above the list that its button is in, so it is brought into view, with the first thing to fill in ready.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.scrollIntoView({ block: "start" });
    form.current?.querySelector<HTMLInputElement>("#circuit-own-name")?.focus({ preventScroll: true });
  }, []);
  return (
    <form ref={form} className="panel circuit-own" aria-labelledby="circuit-own-title" onSubmit={(event) => { event.preventDefault(); onKeep({ ...part, name: part.name.trim() || t("circuit.part.own"), sheet: safeLink(part.sheet) }); }}>
      <h2 id="circuit-own-title">{t("circuit.own.title")}</h2>
      <p>{t("circuit.own.copy")}</p>
      <div className="build-fields">
        <div className="build-field"><label htmlFor="circuit-own-name">{t("circuit.own.name")}</label><input id="circuit-own-name" className="input" value={part.name} maxLength={LIMITS.name} autoComplete="off" onChange={(event) => set({ name: event.target.value })} /></div>
        <div className="build-field"><label htmlFor="circuit-own-sheet">{t("circuit.own.sheet")}</label><input id="circuit-own-sheet" className="input" type="url" placeholder="https://" value={part.sheet} maxLength={LIMITS.sheet} autoComplete="off" onChange={(event) => set({ sheet: event.target.value })} /></div>
        <Choice<OwnBehaviour> label={t("circuit.own.behaviour")} value={part.behaviour} options={BEHAVIOURS.map((value) => ({ value, label: t(`circuit.own.behaviour.${value}`) }))} onChange={(behaviour) => set({ behaviour, pins: marksFor(behaviour, own || part.pins.length > roles.length ? part.pins : []) })} />
        {!isMove(part.behaviour) && <NumberField label={t("circuit.own.pins.count")} value={part.pins.length} min={roles.length} max={OWN_PINS} onChange={(count) => set({ pins: Array.from({ length: Math.round(count) }, (_, k) => part.pins[k] ?? `P${k + 1}`) })} />}
      </div>
      <h3>{t("circuit.own.pins")}</h3>
      <div className="build-fields">
        {part.pins.map((mark, k) => <div key={k} className="build-field"><label htmlFor={`circuit-own-pin-${k}`}>{t("circuit.own.pin", { n: k + 1, role: t(`circuit.own.role.${roles[k] === "end" && isMove(part.behaviour) ? "coil" : roles[k] ?? "both"}`) })}</label><input id={`circuit-own-pin-${k}`} className="input" value={mark} maxLength={LIMITS.mark} autoComplete="off" onChange={(event) => set({ pins: part.pins.map((item, n) => (n === k ? event.target.value : item)) })} /></div>)}
      </div>
      <h3>{t("circuit.own.numbers")}</h3>
      <div className="build-fields">
        {numbers.map((item) => <AmountField key={item.key} label={t(`circuit.own.num.${item.word}`)} value={part.numbers[item.key] ?? item.start} unit={item.unit} min={item.min} max={item.max} onChange={(value) => set({ numbers: { ...part.numbers, [item.key]: value } })} />)}
      </div>
      <div className="build-row">
        <button type="submit" className="button button-primary">{t(own ? "circuit.own.update" : "circuit.own.save")}</button>
        <button type="button" className="button button-secondary" onClick={onCancel}>{t("circuit.own.cancel")}</button>
        {onDrop && <button type="button" className="button button-secondary" onClick={onDrop}>{t("circuit.own.delete")}</button>}
      </div>
    </form>
  );
}
