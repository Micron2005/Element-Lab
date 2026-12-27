"use client";

import { useMemo, useState } from "react";
import { CATALOG, GROUPS, partDef, type PartDef } from "@/lib/circuit/catalog";
import { makePart } from "@/lib/circuit/doc";
import { shapeOf, STEP } from "@/lib/circuit/layout";
import { OWN } from "@/lib/circuit/own";
import type { Circuit } from "@/lib/circuit/types";
import { hasRoom } from "@/lib/circuit/view";
import { useT } from "../LocaleProvider";
import { PartArt, STILL } from "./art";

const plain = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** The parts drawer: every part drawn as it looks, by group, with a search. */
export default function Library({ circuit, onAdd, onOwn }: { circuit: Circuit; onAdd: (kind: string) => void; onOwn: () => void }) {
  const { t } = useT();
  const [search, setSearch] = useState("");
  const all = useMemo(() => [
    ...CATALOG.map((def) => ({ def, name: t(`circuit.part.${def.kind}`), about: t(`circuit.part.${def.kind}.for`) })),
    ...circuit.own.map((own) => ({ def: partDef(OWN + own.id, circuit.own)!, name: own.name, about: t(`circuit.own.behaviour.${own.behaviour}`) })),
  ], [circuit.own, t]);
  // The part number printed on a chip is often all a person has to go by.
  const words = plain(search).split(/\s+/).filter(Boolean);
  const found = all.filter(({ def, name, about }) => { const text = plain([name, about, def.sheet?.label, ...def.options.flatMap((item) => (item.plain ? item.values : [])), t(`circuit.group.${def.group}`)].join(" ")); return words.every((word) => text.includes(word)); });
  const full = !hasRoom(circuit);
  return (
    <section className="panel circuit-library" aria-label={t("circuit.add")}>
      <div className="build-field">
        <label htmlFor="circuit-search">{t("circuit.add.search")}</label>
        <input id="circuit-search" className="input" type="search" autoComplete="off" value={search} maxLength={60} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <p role="status" className="build-hint">{full ? t("circuit.add.full") : found.length ? "" : t("circuit.add.none")}</p>
      {GROUPS.map((group) => {
        const list = found.filter(({ def }) => def.group === group);
        if (!list.length) return null;
        return (
          <details key={group} open={words.length > 0 || ["power", "basic", "light", "own"].includes(group) || undefined}>
            <summary>{t(`circuit.group.${group}`)} <span className="circuit-count">({list.length})</span></summary>
            <ul className="circuit-parts">
              {list.map(({ def, name, about }) => (
                <li key={def.kind}>
                  <button type="button" disabled={full} onClick={() => onAdd(def.kind)}>
                    <Picture def={def} />
                    <span><strong>{name}</strong><span>{about}</span>{def.level === "limits" && <em className="badge badge-warn">{t("circuit.level.limits")}</em>}</span>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        );
      })}
      <button type="button" className="button button-secondary" onClick={onOwn}>{t("circuit.own.new")}</button>
    </section>
  );
}

function Picture({ def }: { def: PartDef }) {
  const part = useMemo(() => makePart(def.kind, [], { id: "x", options: Object.fromEntries(def.options.map((item) => [item.key, item.values[0]])), values: Object.fromEntries(def.values.map((item) => [item.key, item.start])) }), [def]);
  const shape = shapeOf(def, part);
  const half = Math.max(shape.w, shape.h, 5) * STEP * 0.62;
  return <svg viewBox={`${-half} ${-half} ${2 * half} ${2 * half}`} width={52} height={52} aria-hidden="true"><PartArt part={part} def={def} shape={shape} show={{ ...STILL, angle: 90, light: 0.5, rgb: [0.4, 0.4, 0.4] }} symbols={false} /></svg>;
}
