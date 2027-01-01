"use client";

import { useRef, type KeyboardEvent } from "react";
import { nice } from "@/lib/build/format";
import type { Answer, Better, Machine, MachineTest, Msg } from "@/lib/machine/types";
import { showAmount } from "@/lib/motion/format";
import { useT } from "../LocaleProvider";
import Curve from "../motion/Curve";

const TESTS: MachineTest[] = ["job", "jam", "most"];
const BADGE = { pass: "badge-good", fail: "badge-bad", warn: "badge-warn", unknown: "badge-warn" };
const RANK = { fail: 0, warn: 1, ok: 2 };
const [MOST, HOLD] = ["#3987e5", "#d95926"];

/** What the page leaves out, said on the page: nobody should take silence for a pass. */
const NOT_HERE = ["belt", "couplings", "flywheels", "cams", "fourBar", "suction", "gas"] as const;

export default function MachineTests({ machine, test, onTest, answer, changes, say, onChange }: {
  machine: Machine;
  test: MachineTest;
  onTest: (test: MachineTest) => void;
  answer: Answer;
  /** Null while they are being tried. */
  changes: Better[] | null;
  say: (message: Msg) => string;
  onChange: (machine: Machine) => void;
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
  const show = (n: number, u: string) => showAmount({ n, u }, words);
  const { curve, unit = "N·m", lines, verdict } = answer;
  const across = answer.x ?? "rpm";
  const axis = { unit: across, label: across === "s" ? t("machine.chart.time") : t("machine.chart.speed", { unit: across }), about: t("machine.chart.about") };
  const hold = curve[0]?.hold !== undefined;
  const title = t(unit === "N" ? "machine.chart.push" : "machine.chart.turn");
  return (
    <section className="panel build-tests" aria-labelledby="machine-tests-title">
      <h2 id="machine-tests-title">{t("machine.test.title")}</h2>
      <div className="build-tabs" role="tablist" aria-labelledby="machine-tests-title" ref={tabs} onKeyDown={key}>
        {TESTS.map((id) => <button key={id} type="button" role="tab" id={`machine-tab-${id}`} aria-selected={id === test} aria-controls="machine-test" tabIndex={id === test ? 0 : -1} onClick={() => onTest(id)}>{t(`machine.test.${id === "jam" && machine.kind === "flows" ? "block" : id}`)}</button>)}
      </div>
      <div className="motion-test" id="machine-test" role="tabpanel" aria-labelledby={`machine-tab-${test}`}>
        <div className={`build-result is-${verdict}`}>
          <div aria-live="polite" aria-atomic="true">
            <span className={`badge ${BADGE[verdict]}`}>{t(verdict === "warn" ? "machine.verdict.warn" : `build.test.verdict.${verdict}`)}</span>
            <p className="build-headline">{say(answer.headline)}</p>
          </div>
          {answer.numbers.length > 0 && <dl className="build-facts">{answer.numbers.map((item) => <div key={item.label.key}><dt>{say(item.label)}</dt><dd>{say(item.value)}</dd></div>)}</dl>}
          {answer.findings.length > 0 && (
            <ul className="build-findings">
              {[...answer.findings].sort((a, b) => RANK[a.level] - RANK[b.level] || (b.used ?? 0) - (a.used ?? 0)).map((item) => (
                <li key={item.id} className={`is-${item.level}`}><span>{say(item.text)}</span>{item.used !== undefined && item.used < 9 && <em>{t("build.test.used", { percent: nice(Math.round(item.used * 100), locale) })}</em>}</li>
              ))}
            </ul>
          )}
          {test !== "most" && verdict !== "unknown" && (
            <div className="build-fixes" aria-live="polite">
              <h3>{t("machine.better")}</h3>
              {!changes ? <p className="build-hint">{t("motion.test.better.busy")}</p> : !changes.length ? <p className="build-hint">{t(verdict === "fail" ? "machine.better.none" : verdict === "warn" ? "machine.better.warn" : "machine.better.fine")}</p> : (
                <>
                  <p className="build-hint">{t("machine.better.checked")}</p>
                  <ul>{changes.map((change) => (
                    <li key={change.id}>
                      <div><strong>{say(change.text)}</strong>{change.steps && <ul className="build-notes">{change.steps.map((step, k) => <li key={k}>{say(step)}</li>)}</ul>}<span className="build-hint">{t(change.passes ? "motion.test.better.passes" : change.close ? "motion.test.better.maybe" : change.after >= change.before * 0.999 ? "motion.test.better.part" : "motion.test.better.closer")}</span></div>
                      <button type="button" className="button button-primary" aria-label={`${t("motion.test.better.do")}: ${say(change.text)}`} onClick={() => onChange(change.machine)}>{t("motion.test.better.do")}</button>
                    </li>
                  ))}</ul>
                </>
              )}
            </div>
          )}
          {curve.length > 1 && curve[curve.length - 1].rpm > 0 && (
            <>
              <Curve title={title} unit={unit} points={curve} x={axis}
                lines={hold ? [{ name: t("motion.chart.most"), colour: MOST, of: (point) => point.torque }, { name: t("motion.chart.hold"), colour: HOLD, of: (point) => point.hold ?? 0 }] : [{ name: title, colour: MOST, of: (point) => point.torque }]}
                need={answer.need && { rpm: answer.need.rpm, value: answer.need.torque, name: t("motion.chart.need") }} />
              <Table head={[axis.label, ...(hold ? [t("motion.chart.most"), t("motion.chart.hold")] : [title])]} rows={thin(curve).map((point) => [show(point.rpm, across), show(point.torque, unit), ...(hold ? [show(point.hold ?? 0, unit)] : [])])} />
            </>
          )}
          {lines && (
            <>
              <div className="motion-curves">
                {lines.map((line) => <Curve key={line.title.key} title={`${say(line.title)} (${line.unit})`} unit={line.unit} points={line.points.map(([rpm, torque]) => ({ rpm, torque, watts: 0 }))} x={axis} lines={[{ name: say(line.title), colour: MOST, of: (point) => point.torque }]} />)}
              </div>
              <Table head={[axis.label, ...lines.map((line) => say(line.title))]} rows={thin(lines[0].points.map((_, k) => k)).map((k) => [show(lines[0].points[k][0], "s"), ...lines.map((line) => show(line.points[k][1], line.unit))])} />
            </>
          )}
          <ul className="build-notes">{answer.notes.map((note) => <li key={note.key}>{say(note)}</li>)}</ul>
          <details className="motion-table">
            <summary>{t("machine.notHere.title")}</summary>
            <ul className="build-notes">{NOT_HERE.map((id) => <li key={id}>{t(`machine.notHere.${id}`)}</li>)}</ul>
          </details>
        </div>
      </div>
    </section>
  );
}
/** About ten rows, with the first and the last. */
function thin<T>(list: T[]): T[] {
  const step = Math.max(1, Math.ceil((list.length - 1) / 10));
  return list.filter((_, k) => k % step === 0 || k === list.length - 1);
}
function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  const { t } = useT();
  return (
    <details className="motion-table">
      <summary>{t("machine.chart.table")}</summary>
      <div tabIndex={0} role="group" aria-label={t("machine.chart.table")}><table>
        <thead><tr>{head.map((text) => <th key={text} scope="col">{text}</th>)}</tr></thead>
        <tbody>{rows.map((row, k) => <tr key={k}>{row.map((text, i) => (i ? <td key={i}>{text}</td> : <th key={i} scope="row">{text}</th>))}</tr>)}</tbody>
      </table></div>
    </details>
  );
}
