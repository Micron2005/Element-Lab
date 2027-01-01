"use client";

import { useMemo, useRef, useState } from "react";
import { benchIdForElement } from "@/lib/bench/elementIngredients";
import { benchById, localizeBenchIngredient } from "@/lib/bench/library";
import { ELEMENT_COUNT, elementColor, elementFacts, elementLook, elementStructure } from "@/lib/inside/elements";
import ElementCard from "./ElementCard";
import { useT } from "./LocaleProvider";
import { isCalm } from "./useReducedMotion";
import { Panel } from "./shared";
import Structure3D from "./Structure3D";
import "./inside.css";

function cell(z: number, period: number, group: number | null): { gridRow: number; gridColumn: number } {
  if (z >= 57 && z <= 71) return { gridRow: 8, gridColumn: z - 57 + 3 };
  if (z >= 89 && z <= 103) return { gridRow: 9, gridColumn: z - 89 + 3 };
  return { gridRow: period, gridColumn: group ?? 1 };
}

export default function PeriodicTable({ onOpenNucleus }: { onOpenNucleus: (z: number) => void }) {
  const { locale, t } = useT();
  const [z, setZ] = useState(6);
  const [query, setQuery] = useState("");
  const all = useMemo(() => Array.from({ length: ELEMENT_COUNT }, (_, index) => elementFacts(index + 1, locale)), [locale]);
  const wanted = query.trim().toLowerCase();
  const matches = (item: (typeof all)[number]) =>
    !wanted || item.name.toLowerCase().includes(wanted) || item.symbol.toLowerCase() === wanted || String(item.z) === wanted;
  const found = all.filter(matches);
  const chosen = all[z - 1];
  const details = useRef<HTMLDivElement>(null);
  // What was picked is said where it was picked: its picture and its facts are further down (U9).
  const number = (value: number) => value.toLocaleString(locale === "es" ? "es" : "en-US", { maximumSignificantDigits: 5 });
  const short = [
    chosen.state && t(`inside.state.${chosen.state}`),
    chosen.meltC !== undefined && `${t("inside.fact.melts")} ${number(chosen.meltC)} °C`,
    chosen.meltC === undefined && chosen.sublimesC !== undefined && `${t("inside.fact.sublimes")} ${number(chosen.sublimesC)} °C`,
    `${t("inside.fact.weight")} ${number(chosen.weight)}`,
  ].filter(Boolean).join(" · ");
  const picked = (
    <>
      <b style={{ borderColor: elementColor(chosen.symbol) }} aria-hidden="true">{chosen.symbol}</b>
      <p><strong>{chosen.name}</strong> <span>{chosen.familyLabel}</span><small>{short}</small></p>
      <button type="button" className="button button-secondary" onClick={() => details.current?.scrollIntoView({ block: "start", behavior: isCalm() ? "auto" : "smooth" })}>{t("inside.table.more")}</button>
    </>
  );
  const benchId = benchIdForElement(chosen.symbol);

  function search(value: string) {
    setQuery(value);
    const text = value.trim().toLowerCase();
    const exact = all.find(({ symbol, name, z: number }) => [symbol.toLowerCase(), name.toLowerCase(), String(number)].includes(text));
    const first = exact ?? (text ? all.find(({ name }) => name.toLowerCase().startsWith(text)) : undefined);
    if (first) setZ(first.z);
  }

  return (
    <Panel title={t("inside.table.title")} subtitle={t("inside.table.subtitle")} className="periodic-panel">
      <div className="periodic-tools">
        <label>
          <span>{t("inside.table.search")}</span>
          <input className="input" type="search" value={query} onChange={(event) => search(event.target.value)} />
        </label>
      </div>
      <p className={`inside-note${wanted ? "" : " periodic-slide"}`} role="status">{wanted ? t("inside.table.found", { count: found.length }) : t("inside.table.scroll")}</p>
      <div className="periodic-scroll" role="group" aria-label={t("inside.table.title")}>
        <div className="periodic-grid">
          {all.map((item) => (
            <button
              key={item.symbol}
              type="button"
              className={`periodic-cell periodic-${item.family}${matches(item) ? "" : " is-dim"}`}
              style={cell(item.z, item.period, item.group)}
              aria-pressed={item.z === z}
              aria-label={`${item.z} ${item.symbol} ${item.name}`}
              title={item.name}
              onClick={() => setZ(item.z)}
            >
              <small>{item.z}</small> {item.symbol}
            </button>
          ))}
          <div className="periodic-picked is-inside">{picked}</div>
        </div>
      </div>
      <div className="periodic-picked is-under">{picked}</div>
      <div ref={details} className="inside-viewer periodic-detail" style={{ borderColor: elementColor(chosen.symbol) }}>
        <div>
          <Structure3D key={chosen.symbol} structure={elementStructure(chosen.symbol)} label={chosen.name} />
          <p className="inside-note">{elementLook(chosen.symbol, locale)}</p>
        </div>
        <div>
          <ElementCard symbol={chosen.symbol} heading="h3" />
          <p className="inside-note">
            {benchId
              ? t("inside.table.onBench", { name: localizeBenchIngredient(benchById[benchId], locale).name })
              : t("inside.table.notOnBench")}
          </p>
          <button type="button" className="button button-secondary" onClick={() => onOpenNucleus(z)}>{t("inside.table.nucleus")}</button>
        </div>
      </div>
    </Panel>
  );
}
