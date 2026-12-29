"use client";

import { nice } from "@/lib/build/format";
import type { Msg } from "@/lib/circuit/types";
import type { Tried } from "@/lib/robot/live";
import type { Ran, Robot } from "@/lib/robot/types";
import { useT } from "../LocaleProvider";

const BADGE = { pass: "badge-good", fail: "badge-bad", unknown: "badge-warn" };

/** What came of the last run, why, and what would make it better. */
export default function RobotTests({ ran, stale, busy, tried, say, onTake, onOpen }: {
  ran: Ran | null;
  stale: boolean;
  /** What it is doing now, in words. */
  busy: string;
  tried: { list: Tried[]; left: number; stopped?: boolean } | null;
  say: (message: Msg) => string;
  onTake: (robot: Robot) => void;
  onOpen: (group: string) => void;
}) {
  const { locale, t } = useT();
  const report = ran?.report;
  return (
    <section className="panel build-tests" aria-labelledby="robot-tests-title">
      <h2 id="robot-tests-title">{t("robot.test.title")}</h2>
      {busy ? <p className="circuit-state" role="status">{busy}</p> : !report ? <p className="build-hint">{t("robot.test.first")}</p> : stale && <p className="circuit-state" role="status">{t("robot.test.stale")}</p>}
      {report && !busy && (
        <div className={`motion-test build-result is-${report.verdict}`}>
          <div aria-live="polite" aria-atomic="true">
            <span className={`badge ${BADGE[report.verdict]}`}>{t(`build.test.verdict.${report.verdict}`)}</span>
            <p className="build-headline">{say(report.headline)}</p>
            {report.where && <p className="robot-where">{t(`robot.where.${report.where}`)}</p>}
          </div>
          {["code", "circuit", "told"].includes(report.where ?? "") && <button type="button" className="button button-secondary" onClick={() => onOpen("circuit")}>{t("robot.where.open")}</button>}
          {report.numbers.length > 0 && <dl className="build-facts">{report.numbers.map((item) => <div key={item.label.key}><dt>{say(item.label)}</dt><dd>{say(item.value)}</dd></div>)}</dl>}
          {report.findings.length > 0 && (
            <ul className="build-findings">
              {report.findings.map((item) => <li key={item.id} className={`is-${item.level === "unknown" ? "warn" : item.level}`}><span>{say(item.text)}</span>{item.used !== undefined && item.used < 9 && <em>{t("build.test.used", { percent: nice(Math.round(item.used * 100), locale) })}</em>}</li>)}
            </ul>
          )}
          {report.verdict === "fail" && tried && (
            <div className="build-fixes" aria-live="polite">
              <h3>{t("machine.better")}</h3>
              {tried.left > 0 && <p className="build-hint">{t("robot.better.busy", { n: tried.left })}</p>}
              {tried.stopped && <p className="build-hint">{t("robot.better.stopped")}</p>}
              {tried.list.length ? (
                <ul>{tried.list.map((item) => (
                  <li key={item.id}>
                    <div><strong>{say(item.text)}</strong><span className="build-hint">{t(item.works ? "motion.test.better.passes" : "motion.test.better.closer")}</span></div>
                    <button type="button" className="button button-primary" disabled={stale} aria-label={`${t("motion.test.better.do")}: ${say(item.text)}`} onClick={() => onTake(item.robot)}>{t("motion.test.better.do")}</button>
                  </li>
                ))}</ul>
              ) : tried.left === 0 && !tried.stopped && <p className="build-hint">{t(report.where === "body" ? "robot.better.none" : "robot.better.code")}</p>}
            </div>
          )}
          {ran.said.length > 0 && (
            <details className="motion-table">
              <summary>{t("robot.said")}</summary>
              <pre className="robot-said" tabIndex={0}>{ran.said.map((item) => item.text).join("").slice(0, 8000)}</pre>
            </details>
          )}
          <ul className="build-notes">{report.notes.map((note) => <li key={note.key}>{say(note)}</li>)}</ul>
        </div>
      )}
    </section>
  );
}
