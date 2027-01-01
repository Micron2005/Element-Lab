"use client";

import { useDeferredValue, useMemo, useRef, type KeyboardEvent } from "react";
import { suggestFixes, type Fix } from "@/lib/build/fix";
import { nice } from "@/lib/build/format";
import { loadTargets } from "@/lib/build/load";
import { MIX, PLAIN_FLUIDS } from "@/lib/build/mixes";
import type { Resolved } from "@/lib/build/resolve";
import { SIDES, TEST_IDS, type Design, type Msg, type TestId, type TestReport, type TestSettings } from "@/lib/build/types";
import { boresOf } from "@/lib/strong/judge";
import { seeksFixes } from "@/lib/strong/report";
import { vesselBodies } from "@/lib/build/vessel";
import { useBeta } from "../BetaProvider";
import { useT } from "../LocaleProvider";
import ReportProblemButton from "../ReportProblemButton";
import { Choice, NumberField, Tick } from "./fields";
import type { Edit } from "./StepsPanel";
import type { StrongState } from "./useStrong";

export type Choosing = "held" | "where" | null;

/** The fit test needs the shapes, which take a moment. */
export const isWaiting = (report: TestReport) => report.headline.key === "build.fit.waiting" || report.headline.key === "build.strong.waiting";

export default function TestsPanel({ design, resolved, test, onTest, report, onFix, edit, say, strong, choosing, onChoose }: {
  design: Design;
  resolved: Resolved;
  test: TestId;
  onTest: (test: TestId) => void;
  report: TestReport;
  onFix: (fix: Fix) => void;
  edit: Edit;
  say: (message: Msg) => string;
  strong: StrongState;
  /** Which faces are being chosen on the picture. */
  choosing: Choosing;
  onChoose: (what: Choosing) => void;
}) {
  const { locale, t } = useT();
  const { isOn } = useBeta();
  const tabs = useRef<HTMLDivElement>(null);
  const input = useDeferredValue(useMemo(() => ({ design, test, report }), [design, test, report]));
  const byStrong = test === "load" && report.headline.key.startsWith("build.strong.");
  const quick = useMemo(() => {
    if (input.report.headline.key.startsWith("build.strong.")) return [];
    try {
      return suggestFixes(input.design, input.test, input.report);
    } catch (error) {
      console.error(error);
      return [];
    }
  }, [input]);
  const fixes = byStrong ? strong.fixes : quick;
  const settled = byStrong || input.report === report;
  // Changes are tried only after a failure they can mend: not for a part in pieces, which no size or material joins.
  const sought = byStrong && seeksFixes(report);

  function key(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (TEST_IDS.indexOf(test) + step + TEST_IDS.length) % TEST_IDS.length;
    onTest(TEST_IDS[next]);
    tabs.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next]?.focus();
  }

  const failed = report.verdict === "fail";
  const waiting = isWaiting(report);
  const pressurised = test === "pressure" || test === "spray";
  return (
    <section className="panel build-tests" id="build-tests" aria-labelledby="build-tests-title">
      <h2 id="build-tests-title">{t("build.test.title")}</h2>
      <div className="build-tabs" role="tablist" aria-labelledby="build-tests-title" ref={tabs} onKeyDown={key}>
        {TEST_IDS.map((id) => (
          <button key={id} type="button" role="tab" id={`build-tab-${id}`} aria-selected={id === test} aria-controls="build-test" tabIndex={id === test ? 0 : -1} onClick={() => onTest(id)}>{t(`build.test.${id}`)}</button>
        ))}
      </div>
      <div className="build-test" id="build-test" role="tabpanel" aria-labelledby={`build-tab-${test}`}>
        <div className={`build-result is-${report.verdict}`}>
          <div aria-live="polite" aria-atomic="true">
            {!waiting && <span className={`badge ${report.verdict === "pass" ? "badge-good" : failed ? "badge-bad" : "badge-warn"}`}>{t(`build.test.verdict.${report.verdict}`)}</span>}
            <p className="build-headline">{report.blame && !waiting && <strong>{t(`build.test.blame.${report.blame}`)} </strong>}{say(report.headline)}</p>
          </div>
          {waiting && test === "load" && <progress className="build-progress" max={100} value={Math.round(strong.share * 100)} aria-label={t("build.strong.progress")} />}
          {waiting && test === "load" && strong.asked?.soft && <p className="build-hint">{t("build.strong.waitingSoft")}</p>}
          {test === "load" && !byStrong && report.verdict === "pass" && strong.pending && <p className="build-hint" role="status">{t("build.strong.checkingSecond")}</p>}
          {report.blame === "limit" && !waiting && <p className="build-hint">{t("build.test.limit")}</p>}
          {report.blame === "fault" && !isOn("report-problem") && <ReportProblemButton />}

          {settled && fixes.length > 0 && (
            <div className="build-fixes">
              <h3>{t("build.test.fixes")}</h3>
              <p className="build-hint">{t("build.test.fix.checked")}</p>
              <ul>
                {fixes.map((fix) => (
                  <li key={fix.id}>
                    <div><strong>{say(fix.label)}</strong><ul>{fix.changes.map((change, i) => <li key={i}>{say(change)}</li>)}</ul></div>
                    <button type="button" className="button button-primary" aria-label={`${t("build.test.fix")}: ${say(fix.label)}`} onClick={() => onFix(fix)}>{t("build.test.fix")}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {sought && strong.trying && <p className="build-hint" role="status">{t("build.strong.trying")}</p>}
          {settled && failed && !fixes.length && !(sought && strong.trying) && report.blame === "design" && report.findings.some((item) => item.used) && <p className="build-hint">{t("build.test.nofix")}</p>}

          {report.numbers.length > 0 && <dl className="build-facts">{report.numbers.map((item) => <div key={item.label.key}><dt>{say(item.label)}</dt><dd>{say(item.value)}</dd></div>)}</dl>}
          {report.findings.length > 0 && !(report.findings.length === 1 && say(report.findings[0].text) === say(report.headline)) && (
            <details open={test === "make" || test === "fit" || undefined}>
              <summary>{t("build.test.details")}</summary>
              <ul className="build-findings">
                {report.findings.map((item, i) => (
                  <li key={i} className={`is-${item.level}`}>
                    <span>{say(item.text)}</span>
                    {item.used !== undefined && <em>{t("build.test.used", { percent: nice(item.used * 100, locale) })}</em>}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {report.notes.length > 0 && (
            <details>
              <summary>{t("build.test.notes")}</summary>
              <ul className="build-notes">{report.notes.map((note) => <li key={note.key}>{say(note)}</li>)}</ul>
            </details>
          )}
          {pressurised && report.numbers.length > 0 && <p className="build-safety">{t("build.test.safety")}</p>}
          {test === "load" && report.numbers.length > 0 && <p className="build-hint">{t("build.test.loadSafety")}</p>}
        </div>
        <Settings design={design} resolved={resolved} test={test} edit={edit} choosing={choosing} onChoose={onChoose} />
      </div>
    </section>
  );
}

type Load = TestSettings["load"];

function Settings({ design, resolved, test, edit, choosing, onChoose }: { design: Design; resolved: Resolved; test: TestId; edit: Edit; choosing: Choosing; onChoose: (what: Choosing) => void }) {
  const { locale, t } = useT();
  const { pressure, spray, load } = design.tests;
  const setup = <h3>{t("build.test.setup")}</h3>;
  const set = <K extends keyof TestSettings>(id: K, change: Partial<TestSettings[K]>) =>
    edit((now) => ({ ...now, tests: { ...now.tests, [id]: { ...now.tests[id], ...change } } }), `test:${id}:${Object.keys(change)[0]}`);
  const parts = (list: Resolved["parts"], value: string, change: (part: string) => void) => (list.length > 1
    ? <Choice label={t("build.test.part")} value={list.some((part) => part.id === value) ? value : list[0].id} options={list.map((part) => ({ value: part.id, label: part.part.name }))} onChange={change} /> : null);
  const margin = (value: number, change: (margin: number) => void) => <NumberField label={t("build.test.margin")} value={value} min={1} max={20} onChange={change} hint={t("build.test.margin.hint", { n: nice(value, locale) })} />;
  const bar = <NumberField label={t("build.test.bar")} value={pressure.bar} min={0.01} max={10_000} onChange={(value) => set("pressure", { bar: value })} />;
  const mixes = design.mixes.filter((mix) => mix.use === "fluid");
  const fluid = (
    <Choice label={t("build.test.fluid")} value={spray.fluid} onChange={(value) => set("spray", { fluid: value })} hint={t("build.test.fluid.hint")}>
      {!PLAIN_FLUIDS.some((item) => item.id === spray.fluid) && !mixes.some((mix) => MIX + mix.id === spray.fluid) && <option value={spray.fluid}>…</option>}
      <optgroup label={t("build.test.fluid.plain")}>{PLAIN_FLUIDS.map((item) => <option key={item.id} value={item.id}>{t(item.name.key)}</option>)}</optgroup>
      {mixes.length > 0 && <optgroup label={t("build.test.fluid.mixes")}>{mixes.map((mix) => <option key={mix.id} value={MIX + mix.id}>{mix.name}</option>)}</optgroup>}
    </Choice>
  );
  const vessel = parts(vesselBodies(resolved), pressure.part, (part) => set("pressure", { part }));
  const stays = <Tick label={t("build.test.stays")} checked={pressure.staysOn} onChange={(staysOn) => set("pressure", { staysOn })} />;

  if (test === "load") {
    const targets = loadTargets(resolved);
    const target = targets.find((part) => part.id === load.part) ?? targets[0];
    const hangs = target?.steps[0]?.kind === "bracket";
    const holes = (now: string) => (now === "holes" || (target && boresOf(target).length > 0) ? ["holes" as const] : []);
    const held: { value: Load["held"]; label: string }[] = [
      ...(hangs ? [{ value: load.held === "both" ? "both" as const : "one" as const, label: t("build.test.held.wall") }] : [{ value: "one" as const, label: t("build.test.held.one") }, { value: "both" as const, label: t("build.test.held.both") }]),
      ...holes(load.held).map((value) => ({ value, label: t("build.test.held.holes") })),
      ...SIDES.map((value) => ({ value, label: t(`build.test.side.${value}`) })), { value: "picked", label: t("build.test.held.picked") },
    ];
    const where: { value: Load["where"]; label: string }[] = [
      { value: "tip", label: t("build.test.where.tip") }, { value: "spread", label: t("build.test.where.spread") },
      ...holes(load.where).map((value) => ({ value, label: t("build.test.where.holes") })),
      ...SIDES.map((value) => ({ value, label: t(`build.test.side.${value}`) })), { value: "picked", label: t("build.test.where.picked") },
    ];
    const way = load.way ?? "bottom";
    const picker = (what: "held" | "where") => {
      const key = what === "held" ? "heldAt" as const : "whereAt" as const;
      const count = load[key]?.length ?? 0;
      return load[what] === "picked" && (
        <div className="build-field build-pick">
          <button type="button" id={`build-pick-${what}`} aria-describedby={`build-pick-${what}-keys`} className={`button ${choosing === what ? "button-primary" : "button-secondary"}`} aria-pressed={choosing === what} onClick={() => onChoose(choosing === what ? null : what)}>{t(choosing === what ? "build.test.pick.done" : `build.test.pick.${what}`)}</button>
          <span className="build-hint" role="status">{choosing === what ? `${t("build.test.pick.on", { part: target?.part.name ?? "" })} ` : ""}{t("build.test.pick.count", { n: count })}</span>
          {/* This button goes away with the last face, so what is in use moves to the one beside it first. */}
          {count > 0 && <button type="button" className="button button-secondary" onClick={() => { document.getElementById(`build-pick-${what}`)?.focus(); set("load", { [key]: undefined }); }}>{t("build.test.pick.clear")}</button>}
          <span className="build-hint" id={`build-pick-${what}-keys`}>{t("build.test.pick.keys")}</span>
        </div>
      );
    };
    return (
      <div className="build-settings">
        {setup}
        {parts(targets, load.part, (part) => set("load", { part }))}
        {way === "twist" ? <NumberField label={t("build.test.turn")} value={load.turn ?? 1} min={0} max={1e6} onChange={(turn) => set("load", { turn })} hint={t("build.test.turn.hint")} />
          : <NumberField label={t(way === "bottom" ? "build.test.kg" : "build.test.push")} value={load.kg} min={0} max={1e6} onChange={(kg) => set("load", { kg })} />}
        <Choice label={t("build.test.where")} value={load.where} options={where} onChange={(value) => { set("load", { where: value }); if (value === "picked") onChoose("where"); }} />
        {picker("where")}
        <Choice label={t("build.test.way")} value={way} options={([...SIDES, "in", "out", "twist"] as const).map((value) => ({ value, label: t(`build.test.way.${value}`) }))} onChange={(value) => set("load", { way: value })} />
        <Choice label={t("build.test.held")} value={load.held} options={held} onChange={(value) => { set("load", { held: value }); if (value === "picked") onChoose("held"); }} />
        {picker("held")}
        <Tick label={t("build.test.stays")} checked={load.staysOn} onChange={(staysOn) => set("load", { staysOn })} />
        {margin(load.margin, (value) => set("load", { margin: value }))}
        <NumberField label={t("build.test.droop")} value={load.droop} min={1} max={1000} onChange={(droop) => set("load", { droop })} />
      </div>
    );
  }
  if (test === "pressure") return <div className="build-settings">{setup}{vessel}{bar}{fluid}{stays}{margin(pressure.margin, (value) => set("pressure", { margin: value }))}</div>;
  if (test === "spray") {
    return (
      <div className="build-settings">
        {setup}
        {vessel}
        {fluid}
        <Choice label={t("build.test.mode")} value={spray.mode} options={(["now", "best", "wanted"] as const).map((value) => ({ value, label: t(`build.test.mode.${value}`) }))} onChange={(mode) => set("spray", { mode })} />
        {spray.mode === "now" && bar}
        {spray.mode === "wanted" && (
          <>
            <NumberField label={t("build.test.distance")} value={spray.distanceM} min={0.05} max={200} onChange={(distanceM) => set("spray", { distanceM })} />
            <NumberField label={t("build.test.strand")} value={spray.strandMm} min={0.05} max={50} onChange={(strandMm) => set("spray", { strandMm })} />
          </>
        )}
        <Tick label={t("build.test.whole")} checked={spray.whole} onChange={(whole) => set("spray", { whole })} />
        {stays}
        {margin(pressure.margin, (value) => set("pressure", { margin: value }))}
      </div>
    );
  }
  return null;
}
