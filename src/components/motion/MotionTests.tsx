"use client";

import { useRef, type KeyboardEvent } from "react";
import { nice } from "@/lib/build/format";
import { beside } from "@/lib/motion/examples";
import { differs } from "@/lib/motion/differs";
import { showAmount } from "@/lib/motion/format";
import { TESTS, type Change, type Design, type Msg, type Report, type Test } from "@/lib/motion/types";
import { useT } from "../LocaleProvider";
import Curve from "./Curve";

const BADGE = { pass: "badge-good", fail: "badge-bad", warn: "badge-warn", unknown: "badge-warn" };
const RANK = { fail: 0, warn: 1, ok: 2 };
const [MOST, HOLD] = ["#3987e5", "#d95926"];

/** What the page leaves out, said on the page: nobody should take silence for a pass. */
const NOT_HERE = ["props", "battery", "poles", "air", "ac", "pulse", "pullIn"] as const;

export default function MotionTests({ design, test, onTest, report, current, changes, say, onChange, making, onResize }: {
  design: Design;
  test: Test;
  onTest: (test: Test) => void;
  report: Report | null;
  /** False while the answer belongs to the design of a moment ago. */
  current: boolean;
  changes: Change[] | null;
  say: (message: Msg) => string;
  onChange: (design: Design) => void;
  making: boolean;
  /** Works out a new one from the job alone. */
  onResize: () => void;
}) {
  const { locale, t } = useT();
  const words = locale === "es" ? "es" : "en-US";
  const tabs = useRef<HTMLDivElement>(null);
  function key(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (TESTS.indexOf(test) + step + TESTS.length) % TESTS.length;
    onTest(TESTS[next]);
    tabs.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  }
  const burner = design.kind === "engine" || (design.kind === "bought" && design.bought.family === "engine");
  const failing = report?.verdict === "fail" || report?.verdict === "warn";
  const real = design.kind === "engine" && test === "most" ? beside(design.engine) : [];
  const hold = report?.curve[0]?.hold !== undefined;
  const show = (n: number, u: string) => showAmount({ n, u }, words);
  // Both ends in the units of the number itself.
  const between = ({ value, range }: Report["numbers"][number]) => { const { u } = value.vars!.n as { u: string }; return t("motion.between", { low: show(range![0], u), high: show(range![1], u) }); };
  const told = (change: Change) => test === "most" ? t("motion.test.better.unit") : !failing ? t(test === "jam" ? "motion.test.better.cooler" : "motion.test.better.saves", { percent: nice(Math.round((1 - change.after / change.before) * 100), locale) }) : t(change.passes ? "motion.test.better.passes" : change.close ? "motion.test.better.maybe" : change.after >= change.before * 0.999 ? "motion.test.better.part" : "motion.test.better.closer");
  return (
    <section className="panel build-tests" aria-labelledby="motion-tests-title">
      <h2 id="motion-tests-title">{t("motion.test.title")}</h2>
      <div className="build-tabs" role="tablist" aria-labelledby="motion-tests-title" ref={tabs} onKeyDown={key}>
        {TESTS.map((id) => <button key={id} type="button" role="tab" id={`motion-tab-${id}`} aria-selected={id === test} aria-controls="motion-test" tabIndex={id === test ? 0 : -1} onClick={() => onTest(id)}>{t(`motion.test.${id}`)}</button>)}
      </div>
      <div className="motion-test" id="motion-test" role="tabpanel" aria-labelledby={`motion-tab-${test}`}>
        <div className={`build-result is-${report?.verdict ?? "unknown"}${current ? "" : " is-old"}`}>
          <div aria-live="polite" aria-atomic="true">
            {!report ? <p className="build-headline">{t("motion.working")}</p> : (
              <>
                <span className={`badge ${BADGE[report.verdict]}`}>{t(report.verdict === "warn" ? "motion.verdict.warn" : `build.test.verdict.${report.verdict}`)}</span>
                <p className="build-headline">{say(report.headline)}</p>
              </>
            )}
          </div>
          {report && (
            <>
              {report.numbers.length > 0 && <dl className="build-facts">{report.numbers.map((item) => <div key={item.label.key}><dt>{say(item.label)}</dt><dd>{say(item.value)}{item.range && <small className="motion-range">{between(item)}</small>}</dd></div>)}</dl>}
              {report.numbers.some((item) => item.range) && <p className="build-hint">{t("motion.range.about")}</p>}
              {report.findings.length > 0 && (
                <ul className="build-findings">
                  {[...report.findings].sort((a, b) => RANK[a.level] - RANK[b.level] || (b.used ?? 0) - (a.used ?? 0)).map((item) => (
                    <li key={item.id} className={`is-${item.level}`}><span>{say(item.text)}</span>{item.used !== undefined && item.used < 9 && <em>{t("build.test.used", { percent: nice(Math.round(item.used * 100), locale) })}</em>}</li>
                  ))}
                </ul>
              )}
              {(test !== "most" || !!changes?.length) && !(burner && test === "jam") && report.verdict !== "unknown" && (
                <div className="build-fixes" aria-live="polite">
                  <h3>{t("motion.test.better")}</h3>
                  {!current || !changes ? <p className="build-hint">{t("motion.test.better.busy")}</p> : !changes.length ? <p className="build-hint">{t(failing ? "motion.test.better.none" : "motion.test.better.fine")}</p> : (
                    <>
                      <p className="build-hint">{t("motion.test.better.checked")}</p>
                      <ul>{changes.map((change) => (
                        <li key={change.id}>
                          <div><strong>{say(change.text)}</strong>{((steps) => (change.many || steps.length > 1) && <ul className="build-notes">{steps.map((step) => <li key={step}>{step}</li>)}</ul>)(differs(design, change.design, t as (key: string) => string, words))}<span className="build-hint">{told(change)}</span></div>
                          <button type="button" className="button button-primary" aria-label={`${t("motion.test.better.do")}: ${say(change.text)}`} onClick={() => onChange(change.design)}>{t("motion.test.better.do")}</button>
                        </li>
                      ))}</ul>
                    </>
                  )}
                  {failing && test === "job" && current && changes && !changes.some((change) => change.passes) && (
                    <div className="build-row"><button type="button" className="button button-primary" disabled={making} onClick={onResize}>{t(making ? "motion.start.making" : "motion.test.resize")}</button></div>
                  )}
                </div>
              )}
              {report.curve.length > 1 && test !== "jam" && report.curve[report.curve.length - 1].rpm > 0 && (
                <>
                  <div className="motion-curves">
                    <Curve title={t(report.along ? "motion.chart.push" : "motion.chart.torque", { unit: report.unit ?? "N·m" })} unit={report.unit ?? "N·m"} points={report.curve} along={report.along}
                      band={report.off} range={report.band} lines={hold ? [{ name: t("motion.chart.most"), colour: MOST, of: (point) => point.torque }, { name: t("motion.chart.hold"), colour: HOLD, of: (point) => point.hold ?? 0 }] : [{ name: t("motion.chart.push", { unit: report.unit ?? "N·m" }), colour: MOST, of: (point) => point.torque }]}
                      need={report.need && { rpm: report.need.rpm, value: report.need.torque, name: t("motion.chart.need") }} />
                    {!report.along && <Curve title={t("motion.chart.watts")} unit="W" points={report.curve} lines={[{ name: t("motion.chart.watts"), colour: MOST, of: (point) => point.watts }]}
                      need={report.need && { rpm: report.need.rpm, value: (report.need.torque * report.need.rpm * Math.PI) / 30, name: t("motion.chart.need") }} />}
                  </div>
                  <p className="build-hint">{t("motion.chart.band")}</p>
                  <details className="motion-table">
                    <summary>{t("motion.chart.table")}</summary>
                    <div tabIndex={0} role="group" aria-label={t("motion.chart.table")}><table>
                      <thead><tr><th scope="col">{t(report.along ? "motion.chart.left" : "motion.chart.rpm", { unit: report.along ?? "" })}</th><th scope="col">{t(hold ? "motion.chart.most" : "motion.num.stallE")}</th>{hold && <th scope="col">{t("motion.chart.hold")}</th>}{!report.along && <th scope="col">{t("motion.num.power")}</th>}</tr></thead>
                      <tbody>{report.curve.filter((_, k) => k % 4 === 0).map((point) => <tr key={point.rpm}><th scope="row">{report.along ? show(point.rpm, report.along) : Math.round(point.rpm).toLocaleString(words)}</th><td>{show(point.torque, report.unit ?? "N·m")}</td>{hold && <td>{show(point.hold ?? 0, "N·m")}</td>}{!report.along && <td>{show(point.watts, "W")}</td>}</tr>)}</tbody>
                    </table></div>
                  </details>
                </>
              )}
              {real.length > 0 && (
                <div className="motion-table">
                  <h3>{t("motion.real.title")}</h3>
                  <p className="build-hint">{t("motion.real.about")}</p>
                  <div tabIndex={0} role="group" aria-label={t("motion.real.title")}><table>
                    <thead><tr><th scope="col">{t("motion.real.kind")}</th><th scope="col">{t("motion.num.size")}</th><th scope="col">{t("motion.num.stallE")}</th><th scope="col">{t("motion.num.power")}</th></tr></thead>
                    <tbody>{real.map((item) => <tr key={`${item.id}${item.cc}`}><th scope="row">{t(`motion.real.${item.id}`)}</th><td>{show(item.cc, "cc")}</td><td>{show(item.torque, "N·m")} ({show(item.at, "rpm")})</td><td>{show(item.kw * 1000, "W")} ({show(item.top, "rpm")})</td></tr>)}</tbody>
                  </table></div>
                </div>
              )}
              <ul className="build-notes">{report.notes.map((note) => <li key={note.key}>{say(note)}</li>)}</ul>
              <details className="motion-table">
                <summary>{t("motion.notHere.title")}</summary>
                <ul className="build-notes">{NOT_HERE.map((id) => <li key={id}>{t(`motion.notHere.${id}`)}</li>)}</ul>
              </details>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
