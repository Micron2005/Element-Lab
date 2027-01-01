"use client";

import { useId } from "react";
import type { Design } from "@/lib/build/types";
import type { Circuit } from "@/lib/circuit/types";
import { LIMITS } from "@/lib/project/clean";
import type { Project } from "@/lib/project/types";
import type { Listed } from "@/lib/shelf";
import { Choice } from "../build/fields";
import { useT } from "../LocaleProvider";

/** One of the two pieces: which saved one it is, with a way to its own tool. */
function Piece({ what, chosen, found, list, onPick, onOpen }: {
  what: "body" | "circuit";
  /** The id the project names, and whether that one is still saved. */
  chosen: string | null;
  found: boolean;
  list: Listed[];
  onPick: (id: string | null) => void;
  onOpen: () => void;
}) {
  const { locale, t } = useT();
  const when = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const lost = Boolean(chosen) && !found;
  const at = found ? list.find((item) => item.id === chosen)?.at ?? 0 : 0;
  return (
    <div className="project-piece">
      <Choice label={t(`project.${what}`)} value={chosen ?? ""} onChange={(id) => onPick(id || null)}>
        {!chosen && <option value="">{t("project.choose")}</option>}
        {lost && <option value={chosen!}>{t("project.deleted")}</option>}
        {list.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </Choice>
      {/* On a line of its own: inside the box a narrow screen would cut it off. */}
      {at > 0 && <p className="build-hint project-when">{t("project.changed", { when: when.format(at) })}</p>}
      {lost && <p className="build-problem" role="status">{t(`project.gone.${what}`)}</p>}
      {list.length === 0 && <p className="build-hint">{t(`project.${what}.none`)}</p>}
      <div className="build-row">
        <button type="button" className="button button-secondary" onClick={onOpen}>{t(chosen && found ? `project.${what}.open` : `project.${what}.go`)}</button>
      </div>
    </div>
  );
}

/** "What is your project made of?": its name, its body and its circuit. */
export default function Pieces({ project, designs, circuits, body, circuit, onChange, onOpen, headingRef }: {
  project: Project;
  designs: Listed[];
  circuits: Listed[];
  body: Design | null;
  circuit: Circuit | null;
  onChange: (project: Project) => void;
  onOpen: (tool: "build" | "circuits") => void;
  headingRef: (item: HTMLElement | null) => void;
}) {
  const { t } = useT();
  const id = useId();
  return (
    <section className="panel" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} tabIndex={-1} ref={headingRef}>{t("project.made.title")}</h2>
      <p className="project-copy">{t("project.made.copy")}</p>
      <div className="build-field project-name">
        <label htmlFor={`${id}-name`}>{t("project.name")}</label>
        <input id={`${id}-name`} className="input" type="text" autoComplete="off" maxLength={LIMITS.name} value={project.name} onChange={(event) => onChange({ ...project, name: event.target.value })} />
      </div>
      <div className="project-pieces">
        {/* Another body has other parts: what was joined to the old one is kept, and the report says what no longer fits. */}
        <Piece what="body" chosen={project.body} found={Boolean(body)} list={designs} onPick={(next) => onChange({ ...project, body: next })} onOpen={() => onOpen("build")} />
        <Piece what="circuit" chosen={project.circuit} found={Boolean(circuit)} list={circuits} onPick={(next) => onChange({ ...project, circuit: next })} onOpen={() => onOpen("circuits")} />
      </div>
    </section>
  );
}
