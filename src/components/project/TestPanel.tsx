"use client";

import { useEffect, useId, useMemo, useRef } from "react";
import type { Design } from "@/lib/build/types";
import type { Circuit } from "@/lib/circuit/types";
import { makeSay } from "@/lib/project/format";
import { VERDICT_KEYS } from "@/lib/project/keys";
import type { Level, Opens, Project } from "@/lib/project/types";
import { useT } from "../LocaleProvider";
import { APP_BUILD } from "@/lib/project/build";
import Report from "./Report";
import Technical from "./Technical";
import type { ProjectTest } from "./useProjectTest";

const LEVELS: Level[] = ["fail", "unknown", "warn", "ok"];

/** "Test the whole project": the button, which step runs, and the report. */
export default function TestPanel({ project, body, circuit, stamp, test, onOpen }: {
  project: Project;
  body: Design | null;
  circuit: Circuit | null;
  stamp: string;
  test: ProjectTest;
  onOpen: (what: Opens | "made") => void;
}) {
  const { locale, t } = useT();
  const id = useId();
  const words = locale === "es" ? "es" : "en-US";
  const { running, busy, tested } = test;
  const result = useRef<HTMLHeadingElement>(null);
  // When a test ends, the reader is taken to its result.
  const done = tested?.n;
  const shown = useRef(done);
  useEffect(() => {
    if (done !== undefined && shown.current !== done) result.current?.focus();
    shown.current = done;
  }, [done]);

  const sayNow = useMemo(() => makeSay(t, words, body?.unit ?? "mm", circuit), [t, words, body, circuit]);
  const sayThen = useMemo(() => makeSay(t, words, tested?.unit ?? "mm", tested?.circuit ?? null), [t, words, tested]);
  const when = useMemo(() => (tested ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(tested.at) : ""), [locale, tested]);
  const step = running.at === "test" && running.step ? t("project.run.step", { n: running.step.n, of: running.step.of, text: sayNow(running.step.text) }) : running.at === "test" ? t("project.run.start") : running.at === "code" ? t("project.run.code") : "";
  const counts = useMemo(() => {
    const all = tested?.report.sections.flatMap((section) => section.findings) ?? [];
    return Object.fromEntries(LEVELS.map((level) => [level, all.filter((item) => item.level === level).length])) as Record<Level, number>;
  }, [tested]);
  const summary = tested ? t("project.result.counts", counts) : "";
  // One place that speaks: the step that runs, then the verdict.
  const spoken = busy ? step : running.at === "stopped" ? t("project.run.stopped") : tested ? t("project.result.said", { verdict: t(VERDICT_KEYS[tested.report.verdict]), counts: summary }) : "";
  const stale = Boolean(tested) && tested!.stamp !== stamp;

  return (
    <section className="panel build-tests" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t("project.run.title")}</h2>
      <p className="project-copy">{t("project.run.copy")}</p>
      <div className="build-row">
        <button type="button" className={`button project-toggle ${busy ? "button-secondary" : "button-primary"}`} onClick={() => (busy ? test.stop() : test.start(project, body, circuit, stamp))}>
          {t(busy ? "project.run.stop" : tested ? "project.run.again" : "project.run.do")}
        </button>
      </div>
      <p className="project-live" role="status" aria-live="polite" aria-atomic="true">{spoken}</p>
      {busy && (
        <div className="project-running" aria-hidden="true">
          <p>{step}</p>
          <progress className="build-progress" value={running.at === "test" && running.step ? running.step.n - 1 : 0} max={running.at === "test" && running.step ? running.step.of : 1} />
        </div>
      )}
      {running.at === "stopped" && <p className="build-hint" aria-hidden="true">{t("project.run.stopped")}</p>}
      {(running.at === "fault" || running.at === "unloaded") && (
        <div className="build-problem-box project-fault">
          <p role="alert">{t(running.at === "unloaded" ? "project.run.unloaded" : "project.run.fault")}</p>
          <Technical text={running.why} />
        </div>
      )}
      {tested && <Report report={tested.report} say={sayThen} summary={summary} when={when} stale={stale} earlier={tested.build !== APP_BUILD} busy={busy} headingRef={result} onOpen={onOpen} />}
    </section>
  );
}
