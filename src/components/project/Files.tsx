"use client";

import { useId } from "react";
import { EXAMPLE_IDS, type ExampleId } from "@/lib/project/keys";
import type { Listed } from "@/lib/shelf";
import { useT } from "../LocaleProvider";

function Examples({ busy, onExample }: { busy: boolean; onExample: (id: ExampleId) => void }) {
  const { t } = useT();
  return <>{EXAMPLE_IDS.map((id) => <li key={id}><button type="button" aria-disabled={busy || undefined} onClick={() => { if (!busy) onExample(id); }}><strong>{t(`project.example.${id}`)}</strong><span>{t(`project.example.${id}.copy`)}</span></button></li>)}</>;
}

/** With no project open: start with nothing, or from an example. */
export function Start({ busy, onNew, onExample, headingRef }: { busy: boolean; onNew: () => void; onExample: (id: ExampleId) => void; headingRef: (item: HTMLElement | null) => void }) {
  const { t } = useT();
  const id = useId();
  return (
    <section className="panel build-start" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} tabIndex={-1} ref={headingRef}>{t("project.start.title")}</h2>
      <p className="project-copy">{t("project.start.copy")}</p>
      <p className="build-hint">{t("project.examples.copy")}</p>
      <ul className="build-picker">
        <Examples busy={busy} onExample={onExample} />
        <li><button type="button" onClick={onNew}><strong>{t("project.start.empty")}</strong><span>{t("project.start.empty.copy")}</span></button></li>
      </ul>
    </section>
  );
}

/** The projects kept in this browser: open one, delete one, make another. */
export default function Files({ list, openId, busy, examples, onOpen, onNew, onDelete, onExample }: {
  list: Listed[];
  openId: string | null;
  busy: boolean;
  /** Offer the examples here too. The start screen has them already. */
  examples: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onExample: (id: ExampleId) => void;
}) {
  const { t } = useT();
  const id = useId();
  if (!examples && list.length === 0) return null;
  const name = (item: Listed) => item.name.trim() || t("project.untitled");
  return (
    <section className="panel build-files" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t("project.files.title")}</h2>
      <p className="project-copy">{t("project.files.copy")}</p>
      {examples && <div className="build-row"><button type="button" className="button button-secondary" onClick={onNew}>{t("project.files.new")}</button></div>}
      {list.length === 0 ? <p className="build-hint">{t("project.files.none")}</p> : (
        <ul className="build-list project-list">
          {list.map((item) => (
            <li key={item.id}>
              <button type="button" className="button button-secondary" aria-current={item.id === openId || undefined} aria-disabled={item.id === openId || undefined} onClick={() => { if (item.id !== openId) onOpen(item.id); }}>{t("build.files.open", { name: name(item) })}{item.id === openId ? ` (${t("build.files.now")})` : ""}</button>
              <button type="button" className="button button-secondary" aria-label={t("build.files.delete", { name: name(item) })} onClick={() => onDelete(item.id)}><span aria-hidden="true">×</span></button>
            </li>
          ))}
        </ul>
      )}
      {examples && (
        <>
          <h3 className="project-sub">{t("project.examples.title")}</h3>
          <p className="build-hint">{t("project.examples.copy")}</p>
          <ul className="build-picker"><Examples busy={busy} onExample={onExample} /></ul>
        </>
      )}
    </section>
  );
}
