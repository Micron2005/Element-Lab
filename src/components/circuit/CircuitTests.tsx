"use client";

import { runsCode } from "@/lib/circuit/graph";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { nice } from "@/lib/build/format";
import { BOARDS } from "@/lib/circuit/catalog";
import type { Fix } from "@/lib/circuit/fix";
import { startTester, type Programs, type Tester } from "@/lib/circuit/live";
import { TEST_IDS, type Circuit, type Msg, type TestId, type TestReport } from "@/lib/circuit/types";
import { fixHint, fixNote, testKey } from "@/lib/circuit/view";
import { NumberField, Tick } from "../build/fields";
import { useBeta } from "../BetaProvider";
import { useT } from "../LocaleProvider";
import ReportProblemButton from "../ReportProblemButton";
import type { Chosen } from "./CircuitView";
import { FixItem } from "./FixItem";
import type { Edit } from "./PartPanel";

interface Found {
  key: string;
  report: TestReport;
  fixes: Fix[] | null;
  ranOut?: boolean;
  looking?: boolean;
}

/** Tests the circuit in the background a moment after each change, and looks for fixes when something is wrong. */
function useTests(circuit: Circuit, test: TestId, programs: Programs, onFault: (why: string) => void) {
  const tester = useRef<Tester | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const key = useMemo(() => `${test}${testKey(circuit)}`, [circuit, test]);
  const latest = useRef({ circuit, programs, onFault });
  useEffect(() => { latest.current = { circuit, programs, onFault }; }, [circuit, programs, onFault]);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    const keyOf = (from: Circuit, id: TestId) => `${id}${testKey(from)}`;
    let made: Tester | null = null;
    try {
      made = startTester({
        report: (from, id, report) => setFound({ key: keyOf(from, id), report, fixes: null }),
        fixes: (from, fixes, ranOut, looking) => setFound((now) => (now && now.key.endsWith(testKey(from)) ? { ...now, fixes, ranOut, looking } : now)),
        fault: (why) => latest.current.onFault(why),
      });
    } catch (error) {
      queueMicrotask(() => latest.current.onFault(String(error)));
    }
    tester.current = made;
    // Coming back to the page starts a new worker, which has to be asked again.
    queueMicrotask(() => setAsked((n) => n + 1));
    return () => { made?.stop(); tester.current = null; };
  }, []);
  useEffect(() => {
    if (!asked) return;
    const timer = window.setTimeout(() => tester.current?.test(latest.current.circuit, test, latest.current.programs), 350);
    return () => window.clearTimeout(timer);
  }, [key, test, asked]);
  return found && { ...found, current: found.key === key };
}

export default function CircuitTests({ circuit, programs, test, onTest, say, edit, onFix, onShow, onFault }: {
  circuit: Circuit;
  programs: Programs;
  test: TestId;
  onTest: (test: TestId) => void;
  say: (message: Msg) => string;
  edit: Edit;
  onFix: (fix: Fix) => void;
  /** `inCode`: what was found is in the code of that board. */
  onShow: (chosen: Chosen, inCode: boolean) => void;
  onFault: (why: string) => void;
}) {
  const { locale, t } = useT();
  const { isOn } = useBeta();
  const tabs = useRef<HTMLDivElement>(null);
  const found = useTests(circuit, test, programs, onFault);
  const [wasTest, setWasTest] = useState(test);
  // An answer to another question is not shown while this one is worked out. An old answer to this one is, dimmed.
  const [stale, setStale] = useState(false);
  if (wasTest !== test) { setWasTest(test); setStale(true); }
  if (stale && found?.current) setStale(false);
  const report = found && !stale ? found.report : null;
  const current = Boolean(found?.current);

  function key(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (TEST_IDS.indexOf(test) + step + TEST_IDS.length) % TEST_IDS.length;
    onTest(TEST_IDS[next]);
    tabs.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  }
  const set = (change: (tests: Circuit["tests"]) => Circuit["tests"], tag: string) => edit((now) => ({ ...now, tests: change(now.tests) }), tag);
  const wrong = report?.findings.some((item) => !item.id.startsWith("vary:") && (item.level === "fail" || item.level === "warn"));
  const fixes = current ? found?.fixes ?? null : null;
  // On a result that passes, only fixes that were found are worth a line: that none was found says nothing there.
  const note = wrong && report && report.blame !== "fault" ? fixNote(report.verdict, fixes, Boolean(found?.ranOut)) : null;
  return (
    <section className="panel build-tests" id="circuit-tests" aria-labelledby="circuit-tests-title">
      <h2 id="circuit-tests-title">{t("circuit.test.title")}</h2>
      <div className="build-tabs" role="tablist" aria-labelledby="circuit-tests-title" ref={tabs} onKeyDown={key}>
        {TEST_IDS.map((id) => <button key={id} type="button" role="tab" id={`circuit-tab-${id}`} aria-selected={id === test} aria-controls="circuit-test" tabIndex={id === test ? 0 : -1} onClick={() => onTest(id)}>{t(`circuit.test.${id}`)}</button>)}
      </div>
      <div className="circuit-test" id="circuit-test" role="tabpanel" aria-labelledby={`circuit-tab-${test}`}>
        {test === "burn" && <Tick label={t("circuit.test.jam")} checked={circuit.tests.burn.jam} onChange={(jam) => set((tests) => ({ ...tests, burn: { jam } }), "")} />}
        {test === "battery" && <NumberField label={t("circuit.test.hours")} value={circuit.tests.battery.hoursPerDay} min={0.01} max={24} onChange={(hoursPerDay) => set((tests) => ({ ...tests, battery: { ...tests.battery, hoursPerDay } }), "test:hours")} />}
        {test === "battery" && circuit.parts.some((part) => BOARDS[part.kind] && part.options.usb === "yes") && <Tick label={t("circuit.test.cable")} checked={circuit.tests.battery.usb === true} onChange={(usb) => set((tests) => ({ ...tests, battery: { hoursPerDay: tests.battery.hoursPerDay, ...(usb ? { usb } : {}) } }), "")} />}
        <div className={`build-result is-${report?.verdict ?? "unknown"}${current ? "" : " is-old"}`}>
          <div aria-live="polite" aria-atomic="true">
            {!report ? <p className="build-headline">{t("circuit.test.busy")}</p> : (
              <>
                <span className={`badge ${report.verdict === "pass" ? "badge-good" : report.verdict === "fail" ? "badge-bad" : "badge-warn"}`}>{t(`build.test.verdict.${report.verdict}`)}</span>
                <p className="build-headline">{report.blame && report.blame !== "design" && <strong>{t(`build.test.blame.${report.blame}`)} </strong>}{say(report.headline)}</p>
              </>
            )}
          </div>
          {report && (
            <>
              {report.blame === "limit" && <p className="build-hint">{t("circuit.test.limitNote")}</p>}
              {report.blame === "fault" && !isOn("report-problem") && <ReportProblemButton />}
              {report.numbers.length > 0 && <dl className="build-facts">{report.numbers.map((item) => <div key={item.label.key}><dt>{say(item.label)}</dt><dd>{say(item.value)}</dd></div>)}</dl>}
              {report.findings.length > 0 && (
                <ul className="build-findings">
                  {[...report.findings].sort((a, b) => RANK[a.level] - RANK[b.level]).map((item) => (
                    <li key={item.id} className={`is-${item.level}`}>
                      <span>{item.where && item.level !== "ok" && <strong>{t(`circuit.where.${item.where}`)} </strong>}{say(item.text)}</span>
                      <span className="circuit-finding-end">
                        {item.used !== undefined && item.used < 10 && <em>{t("build.test.used", { percent: nice(item.used * 100, locale) })}</em>}
                        {item.part && circuit.parts.some((part) => part.id === item.part) && <button type="button" className="button button-secondary" aria-label={`${t("circuit.test.show")}: ${say(item.text)}`} onClick={() => onShow({ part: item.part! }, item.where === "code" && circuit.parts.some((part) => part.id === item.part && runsCode(part)))}>{t("circuit.test.show")}</button>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {note && (
                <div className="build-fixes" aria-live="polite">
                  <h3>{t("circuit.test.fixes")}</h3>
                  {note === "looking" ? <p className="build-hint">{t("circuit.test.fixing")}</p> : note !== "list" || !fixes ? <p className="build-hint">{t(note === "ranOut" ? "circuit.test.ranOut" : "circuit.test.nofix")}</p> : (
                    <>
                      <p className="build-hint">{t(fixHint(fixes) === "partly" ? "circuit.test.partly" : "circuit.test.checked")}</p>
                      <ul>{fixes.map((fix) => <FixItem key={fix.id} fix={fix} say={say} t={t} onFix={() => onFix(fix)} />)}</ul>
                      {found?.looking && <p className="build-hint">{t("circuit.test.more")}</p>}
                    </>
                  )}
                </div>
              )}
              <ul className="build-notes">{report.notes.map((note) => <li key={note.key}>{say(note)}</li>)}<li>{t("circuit.test.estimate")}</li></ul>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
const RANK = { fail: 0, unknown: 1, warn: 2, ok: 3 };
