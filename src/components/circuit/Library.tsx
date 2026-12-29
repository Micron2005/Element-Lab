"use client";

import { useEffect, useMemo, useState } from "react";
import { CATALOG, GROUPS, partDef, type PartDef } from "@/lib/circuit/catalog";
import { makePart } from "@/lib/circuit/doc";
import { shapeOf, STEP } from "@/lib/circuit/layout";
import { OWN, ownDef } from "@/lib/circuit/own";
import type { Shelved } from "@/lib/circuit/shelf";
import type { Circuit, OwnPart } from "@/lib/circuit/types";
import { hasRoom } from "@/lib/circuit/view";
import { motions } from "@/lib/motion/store";
import { deviceShelf } from "@/lib/shelf";
import { useT } from "../LocaleProvider";
import { PartArt, STILL } from "./art";

const plain = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const SHELVES = [...GROUPS, "designs", "library"];
/** Stands for any motor of your own in the list: what it is exactly is worked out when it is added. */
const DESIGN = partDef("motor")!;
interface Entry { id: string; group: string; def: PartDef; name: string; about: string; add: () => void }
const mine = () => { try { return motions.list(deviceShelf()); } catch { return []; } };

/** The parts drawer: every part drawn as it looks, by group, with a search. */
export default function Library({ circuit, onAdd, onAddOwn, onOwn }: { circuit: Circuit; onAdd: (kind: string) => void; onAddOwn: (own: OwnPart) => boolean; onOwn: () => void }) {
  const { t } = useT();
  const [search, setSearch] = useState("");
  const [bought, setBought] = useState<Shelved[] | null>(null);
  const [problem, setProblem] = useState("");
  const [designs, setDesigns] = useState(mine);
  // The motors come with a lot of sums, so they are fetched after the drawer is open.
  useEffect(() => {
    let here = true;
    // Designs may have been made since this drawer was last in sight.
    queueMicrotask(() => { if (here) setDesigns(mine()); });
    void import("@/lib/circuit/shelf").then(({ shelved }) => { if (here) setBought(shelved()); }, () => { if (here) setBought([]); });
    return () => { here = false; };
  }, []);
  const own = (part: OwnPart) => setProblem(onAddOwn(part) ? "" : t("circuit.add.tooMany"));
  async function addDesign(id: string, name: string) {
    try {
      const { fromMotion } = await import("@/lib/circuit/fromMotion");
      const design = motions.load(deviceShelf(), id);
      const made = design && fromMotion(design);
      if (made && "own" in made) own(made.own);
      else setProblem(t("circuit.add.cannot", { name, why: made ? t(`motion.use.why.${made.why}`) : "" }));
    } catch (error) {
      setProblem(t("motion.use.why.fault", { detail: String(error) }));
    }
  }
  const all: Entry[] = [
    ...CATALOG.map((def) => ({ id: def.kind, group: def.group, def, name: t(`circuit.part.${def.kind}`), about: t(`circuit.part.${def.kind}.for`), add: () => onAdd(def.kind) })),
    ...circuit.own.map((part) => ({ id: part.id, group: "own", def: partDef(OWN + part.id, circuit.own)!, name: part.name, about: t(`circuit.own.behaviour.${part.behaviour}`), add: () => onAdd(OWN + part.id) })),
    ...designs.map((item) => ({ id: item.id, group: "designs", def: DESIGN, name: item.name, about: "", add: () => void addDesign(item.id, item.name) })),
    ...(bought ?? []).map((item) => ({ id: item.id, group: "library", def: ownDef(item.own), name: item.name, about: t(`motion.family.${item.family}`), add: () => own(item.own) })),
  ];
  // The part number printed on a chip is often all a person has to go by.
  const words = plain(search).split(/\s+/).filter(Boolean);
  const found = all.filter(({ def, group, name, about }) => { const text = plain([name, about, def.sheet?.label, ...def.options.flatMap((item) => (item.plain ? item.values : [])), t(`circuit.group.${group}`)].join(" ")); return words.every((word) => text.includes(word)); });
  const full = !hasRoom(circuit);
  return (
    <section className="panel circuit-library" aria-label={t("circuit.add")}>
      <div className="build-field">
        <label htmlFor="circuit-search">{t("circuit.add.search")}</label>
        <input id="circuit-search" className="input" type="search" autoComplete="off" value={search} maxLength={60} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <p role="status" className="build-hint">{full ? t("circuit.add.full") : found.length ? bought ? "" : t("circuit.add.loading") : t("circuit.add.none")}</p>
      {problem && <p role="alert" className="build-problem">{problem}</p>}
      {SHELVES.map((group) => {
        const list = found.filter((item) => item.group === group);
        if (!list.length) return null;
        return (
          <details key={group} open={words.length > 0 || ["power", "basic", "light", "own"].includes(group) || undefined}>
            <summary>{t(`circuit.group.${group}`)} <span className="circuit-count">({list.length})</span></summary>
            <ul className="circuit-parts">
              {list.map(({ id, def, name, about, add }) => (
                <li key={id}>
                  <button type="button" disabled={full} onClick={add}>
                    <Picture def={def} />
                    <span><strong>{name}</strong>{about && <span>{about}</span>}{def.level === "limits" && <em className="badge badge-warn">{t("circuit.level.limits")}</em>}</span>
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
