"use client";

import { useId, useState } from "react";
import { loadTargets } from "@/lib/build/load";
import { MM_PER, type Resolved } from "@/lib/build/resolve";
import type { Design, Unit } from "@/lib/build/types";
import { vesselBodies } from "@/lib/build/vessel";
import type { Circuit } from "@/lib/circuit/types";
import { linkOf, NEEDS, setLink } from "@/lib/project/clean";
import type { Hollow } from "@/lib/project/hollows";
import type { Mover } from "@/lib/project/movers";
import { DOES, KEEPS, WAYS, type Does, type Keeps, type Link, type Project, type Through, type Way } from "@/lib/project/types";
import { Choice, ReadField } from "../build/fields";
import { useT } from "../LocaleProvider";

interface Named { id: string; name: string }

/**
 * A length that may be left empty. It is kept in mm and shown in the unit of the body, with three decimals at most.
 * Showing fewer decimals changes nothing that is kept: only typing does. While it is typed, the box holds exactly what was typed.
 */
function Length({ label, hint, mm, unit, limits, onChange }: { label: string; hint: string; mm: number | undefined; unit: Unit; limits: [number, number]; onChange: (mm: number | undefined) => void }) {
  const per = MM_PER[unit];
  const [typed, setTyped] = useState<{ value: number; mm: number } | null>(null);
  const shown = mm === undefined ? undefined : typed && typed.mm === mm ? typed.value : Number((mm / per).toFixed(3));
  return (
    <div className="project-length" onBlur={() => setTyped(null)}>
      <ReadField label={label} hint={hint} value={shown} limits={[limits[0] / per, limits[1] / per]} onChange={(value) => {
        setTyped(value === undefined ? null : { value, mm: value * per });
        onChange(value === undefined ? undefined : value * per);
      }} />
    </div>
  );
}

/** One mover of the circuit: what it does to the body, and only the boxes that job needs. */
function MoverRow({ mover, name, link, body, targets, vessels, onLink }: {
  mover: Mover;
  name: string;
  link: Link;
  body: Design;
  targets: Named[];
  vessels: Named[];
  onLink: (link: Link) => void;
}) {
  const { t } = useT();
  const needs = NEEDS[link.does];
  const contains = link.does === "squeeze" || link.does === "valve";
  const parts = contains ? vessels : targets;
  // A mover that already moves the way its job asks needs nothing in between.
  const direct = link.does === "twist" ? mover.motion === "turns" : mover.motion === "pushes";
  const unit = body.unit;
  // A mover that turns pushes through a lever or through a screw, never both in one sum: only the box of the one that counts is shown.
  const either = needs.includes("by") && !direct;
  const by: Through = link.by ?? ((link.lead ?? 0) > 0 && !((link.arm ?? 0) > 0) ? "screw" : "lever");
  /** Another job starts on the part Build's own test of that kind is about, when there is one. */
  const take = (does: Does) => {
    const list = does === "squeeze" || does === "valve" ? vessels : targets;
    const usual = does === "squeeze" || does === "valve" ? body.tests.pressure.part : body.tests.load.part;
    const part = list.some((item) => item.id === link.part) ? link.part : (list.find((item) => item.id === usual) ?? list[0])?.id;
    onLink({ ...link, does, part });
  };
  return (
    <fieldset className="project-mover">
      <legend>{name}</legend>
      <div className="build-settings">
        <Choice label={t("project.mover.does")} value={link.does} options={DOES.map((value) => ({ value, label: t(`project.does.${value}`) }))} hint={t(`project.does.${link.does}.hint`)} onChange={take} />
        {needs.includes("part") && (
          <Choice label={t(contains ? "project.link.vessel" : "project.link.part")} value={link.part ?? ""} hint={parts.length ? undefined : t(contains ? "project.link.noVessels" : "project.link.noParts")} onChange={(part) => onLink({ ...link, part: part || undefined })}>
            {!link.part && <option value="">{t("project.choose")}</option>}
            {link.part && !parts.some((item) => item.id === link.part) && <option value={link.part}>{t("project.link.gone")}</option>}
            {parts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Choice>
        )}
        {needs.includes("way") && (
          <Choice<Way | ""> label={t("project.link.way")} value={link.way ?? ""} hint={t("project.link.way.hint")} onChange={(way) => onLink({ ...link, way: way || undefined })}
            options={[{ value: "", label: t("project.link.way.asSet") }, ...WAYS.map((value) => ({ value, label: t(`build.test.way.${value}`) }))]} />
        )}
        {needs.includes("shut") && mover.behaviour === "servo" && <ReadField label={t("project.link.shut")} hint={t("project.link.shut.hint")} value={link.shut} limits={[0, 180]} onChange={(shut) => onLink({ ...link, shut })} />}
        {needs.includes("bore") && <Length label={t("project.link.bore", { unit })} hint={t("project.link.bore.hint")} mm={link.bore} unit={unit} limits={[0.1, 2000]} onChange={(bore) => onLink({ ...link, bore })} />}
        {either && (
          <Choice<Through> label={t("project.link.by")} value={by} hint={t("project.link.by.hint")} onChange={(next) => onLink({ ...link, by: next })}
            options={[{ value: "lever", label: t("project.link.by.lever") }, { value: "screw", label: t("project.link.by.screw") }]} />
        )}
        {needs.includes("arm") && !direct && (!either || by === "lever") && <Length label={t("project.link.arm", { unit })} hint={t("project.link.arm.hint")} mm={link.arm} unit={unit} limits={[0, 5000]} onChange={(arm) => onLink({ ...link, arm, ...(either ? { by } : {}) })} />}
        {needs.includes("lead") && !direct && (!either || by === "screw") && <Length label={t("project.link.lead", { unit })} hint={t("project.link.lead.hint")} mm={link.lead} unit={unit} limits={[0, 500]} onChange={(lead) => onLink({ ...link, lead, ...(either ? { by } : {}) })} />}
        {needs.includes("keeps") && (
          <Choice<Keeps | ""> label={t("project.link.keeps")} value={link.keeps ?? ""} hint={t("project.link.keeps.hint")} onChange={(keeps) => onLink({ ...link, keeps: keeps || undefined, ...(keeps === "air" ? {} : { air: undefined }) })}
            options={[{ value: "", label: t("project.link.keeps.unsaid") }, ...KEEPS.map((value) => ({ value, label: t(value === "air" ? "project.link.keeps.air" : "project.link.keeps.steady") }))]} />
        )}
        {needs.includes("air") && link.keeps === "air" && <ReadField label={t("project.link.air")} hint={t("project.link.air.hint")} value={link.air} limits={[1, 99]} onChange={(air) => onLink({ ...link, air })} />}
        {needs.includes("hose") && <Length label={t("project.link.hose", { unit })} hint={t("project.link.hose.hint")} mm={link.hose} unit={unit} limits={[1, 100000]} onChange={(hose) => onLink({ ...link, hose, ...(hose === undefined ? { hoseWide: undefined, bends: undefined } : {}) })} />}
        {needs.includes("hoseWide") && link.hose !== undefined && <Length label={t("project.link.hoseWide", { unit })} hint={t("project.link.hoseWide.hint")} mm={link.hoseWide} unit={unit} limits={[0.1, 500]} onChange={(hoseWide) => onLink({ ...link, hoseWide })} />}
        {needs.includes("bends") && link.hose !== undefined && <ReadField label={t("project.link.bends")} hint={t("project.link.bends.hint")} value={link.bends} limits={[0, 100]} onChange={(bends) => onLink({ ...link, bends })} />}
      </div>
      {needs.includes("arm") && direct && <p className="build-hint">{t(link.does === "twist" ? "project.link.direct.turn" : "project.link.direct.push", { mover: name })}</p>}
    </fieldset>
  );
}

/** "How do they belong together?": where the electronics sit, and what each mover does to the body. */
export default function Joins({ project, body, resolved, circuit, movers, names, hollows, onChange, headingRef }: {
  project: Project;
  body: Design | null;
  resolved: Resolved | null;
  circuit: Circuit | null;
  movers: Mover[];
  names: ReadonlyMap<string, string>;
  hollows: Hollow[];
  onChange: (project: Project) => void;
  headingRef: (item: HTMLElement | null) => void;
}) {
  const { t } = useT();
  const id = useId();
  const named = (list: { id: string; part: { name: string } }[]): Named[] => list.map((item) => ({ id: item.id, name: item.part.name }));
  const targets = resolved ? named(loadTargets(resolved)) : [];
  const vessels = resolved ? named(vesselBodies(resolved)) : [];
  return (
    <section className="panel" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} tabIndex={-1} ref={headingRef}>{t("project.join.title")}</h2>
      <p className="project-copy">{t("project.join.copy")}</p>
      {!body || !circuit ? <p className="build-hint">{t("project.join.first")}</p> : (
        <>
          <div className="project-sits">
            <Choice label={t("project.sits")} value={project.sits ?? ""} hint={t(hollows.length ? "project.sits.hint" : "project.sits.none")} onChange={(sits) => onChange({ ...project, sits: sits || null })}>
              <option value="">{t("project.sits.outside")}</option>
              {project.sits && !hollows.some((item) => item.id === project.sits) && <option value={project.sits}>{t("project.link.gone")}</option>}
              {hollows.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </Choice>
          </div>
          <h3 className="project-sub">{t("project.movers")}</h3>
          {movers.length === 0 ? <p className="build-hint">{t("project.movers.none")}</p>
            : movers.map((mover) => <MoverRow key={mover.id} mover={mover} name={names.get(mover.id) ?? "?"} link={linkOf(project, mover.id)} body={body} targets={targets} vessels={vessels} onLink={(link) => onChange(setLink(project, link))} />)}
        </>
      )}
    </section>
  );
}
