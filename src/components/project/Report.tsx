"use client";

import { useId, type RefObject } from "react";
import { BLAMES, LIMIT_KEYS, SECTION_KEYS, VERDICT_KEYS } from "@/lib/project/keys";
import type { Finding, Level, Msg, Opens, ProjectReport } from "@/lib/project/types";
import { useT } from "../LocaleProvider";
import Technical from "./Technical";

/** A sign beside the word, so the level never rests on colour alone. */
const SIGN: Record<Level, string> = { ok: "✓", warn: "!", fail: "✕", unknown: "?" };
const BADGE = { pass: "badge-good", fail: "badge-bad", unknown: "badge-warn" } as const;
const VERDICT_SIGN = { pass: SIGN.ok, fail: SIGN.fail, unknown: SIGN.unknown } as const;

function Found({ item, say, onOpen }: { item: Finding; say: (message: Msg) => string; onOpen: (what: Opens | "made") => void }) {
  const { t } = useT();
  const text = say(item.text);
  // What the engine itself said when the app went wrong is not part of the sentence.
  const raw = item.text.key === "project.fault" && typeof item.text.vars?.detail === "string" ? item.text.vars.detail : "";
  // A piece that is missing is chosen at the top of the page. Everything else about the joining is in its own panel.
  const where: Opens | "made" | undefined = item.open === "project" && /^(gone|none)\.(body|circuit)$/.test(item.id) ? "made" : item.open;
  return (
    <li className={`project-finding is-${item.level}`}>
      <p className="project-said"><span className={`project-mark is-${item.level}`}><span aria-hidden="true">{SIGN[item.level]}</span> {t(`project.level.${item.level}`)}</span> <span>{text}</span></p>
      {item.numbers && item.numbers.length > 0 && <dl className="build-facts">{item.numbers.map((number, k) => <div key={k}><dt>{say(number.label)}</dt><dd>{say(number.value)}</dd></div>)}</dl>}
      {item.notes && item.notes.length > 0 && <ul className="build-notes" aria-label={t("project.notes")}>{item.notes.map((note, k) => <li key={k}>{say(note)}</li>)}</ul>}
      <Technical text={raw} />
      {(item.blame || where) && (
        <p className="project-todo">
          {item.blame && <strong>{t(BLAMES[item.blame])}</strong>}
          {where && <button type="button" className="button button-secondary" aria-label={`${t(`project.open.${where === "made" ? "project" : where}`)}: ${text}`} onClick={() => onOpen(where)}>{t(`project.open.${where === "made" ? "project" : where}`)}</button>}
        </p>
      )}
    </li>
  );
}

/** What a whole test found: one verdict, then the body, the circuit with its program, and the two together. */
export default function Report({ report, say, summary, when, stale, earlier, busy, headingRef, onOpen }: {
  report: ProjectReport;
  say: (message: Msg) => string;
  summary: string;
  /** When the test ran, in words. A report can be from an earlier visit. */
  when: string;
  /** Another build of the app ran this test: the one there is now may answer differently. */
  earlier: boolean;
  /** The project has changed since: this is about how it was. */
  stale: boolean;
  busy: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onOpen: (what: Opens | "made") => void;
}) {
  const { t } = useT();
  const id = useId();
  return (
    <div className={`build-result project-result is-${report.verdict}${stale || earlier || busy ? " is-old" : ""}`}>
      <h3 tabIndex={-1} ref={headingRef}>{t("project.result")}</h3>
      <p className="project-verdict"><span className={`badge ${BADGE[report.verdict]}`}><span aria-hidden="true">{VERDICT_SIGN[report.verdict]}</span> {t(VERDICT_KEYS[report.verdict])}</span> <span className="build-hint">{summary}</span></p>
      <p className="build-hint project-when">{t("project.result.when", { when })}</p>
      {earlier && !busy && <p className="build-safety project-earlier">{t("project.result.earlier")}</p>}
      {stale && !busy && <p className="build-safety">{t("project.result.old")}</p>}
      {report.sections.map((section) => (
        <section key={section.id} className="project-group" aria-labelledby={`${id}-${section.id}`}>
          <h4 id={`${id}-${section.id}`}>{t(SECTION_KEYS[section.id])}</h4>
          {section.findings.length === 0 ? <p className="build-hint">{t("project.result.none")}</p>
            : <ul className="project-findings">{section.findings.map((item) => <Found key={item.id} item={item} say={say} onOpen={onOpen} />)}</ul>}
        </section>
      ))}
      <section className="project-group" aria-labelledby={`${id}-limits`}>
        <h4 id={`${id}-limits`}>{t("project.limits.title")}</h4>
        <ul className="build-notes">{LIMIT_KEYS.map((key) => <li key={key}>{t(key)}</li>)}</ul>
      </section>
    </div>
  );
}
