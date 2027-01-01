"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { download, fileName } from "@/lib/download";
import { howOf, voltsOf } from "@/lib/motion/better";
import { fromItem } from "@/lib/motion/bought";
import { cleanDesign, emptyDesign, JOB, newId, slim, startOf } from "@/lib/motion/doc";
import { EXAMPLES } from "@/lib/motion/examples";
import { makeSay } from "@/lib/motion/format";
import { LIBRARY } from "@/lib/motion/library";
import { startTester, type Tester } from "@/lib/motion/live";
import { fromFile, MOTION_KEY, MOTION_OPEN_KEY, motions, toFile } from "@/lib/motion/store";
import { easyJob } from "@/lib/motion/size";
import type { Change, Design, Job, Report, Test, With } from "@/lib/motion/types";
import { decodeShare, readShareHash, type SharePayload } from "@/lib/share";
import { change, deviceShelf, printOf, redo, startHistory, undo, type History, type SaveResult } from "@/lib/shelf";
import { insideOf, replaced } from "@/lib/replaced";
import { useT } from "../LocaleProvider";
import { useArrival } from "../useArrival";
import Workspace, { reveal, WorkBar } from "../Workspace";
import { useMeanwhile } from "../useMeanwhile";
import ShareButton from "../ShareButton";
import MatchPanel from "./MatchPanel";
import MotionTests from "./MotionTests";
import Panels, { type Edit } from "./Panels";
import Picture from "./Picture";
import StartForm from "./StartForm";
import UseMotor from "./UseMotor";

const FILE_END = ".motion.json";
interface Notice { key: string; bad?: boolean }

/** What a link in the address holds. The link is taken once: afterwards the design is the reader's own. */
function linked(): { design: Design | null } | null {
  const link = readShareHash(window.location.hash);
  if (link === null) return null;
  const payload = decodeShare(link)?.payload;
  return { design: payload?.kind === "motion" ? { ...payload.motion, id: newId() } : null };
}
function open(): { design: Design | null; notice: Notice | null } {
  try {
    const link = linked();
    if (link) return { design: link.design, notice: link.design ? { key: "motion.opened.link" } : { key: "motion.opened.badLink", bad: true } };
    const last = deviceShelf().getItem(MOTION_OPEN_KEY);
    return { design: last ? motions.load(deviceShelf(), last) : null, notice: null };
  } catch {
    return { design: null, notice: null };
  }
}
function safeSave(design: Design): SaveResult {
  try {
    return motions.save(deviceShelf(), design, Date.now());
  } catch {
    return "blocked";
  }
}
const TONE = { pass: "good", warn: "warn", unknown: "warn", fail: "bad" } as const;
/** What the answer depends on: everything but the name. */
const keyOf = (design: Design, test: Test) => JSON.stringify([test, design.kind, design[design.kind], design.job]);

export default function MotionDesk() {
  const { locale, t } = useT();
  const [opening] = useState(open);
  const [history, setHistory] = useState<History<Design> | null>(() => opening.design && startHistory(opening.design));
  const design = history?.now ?? null;
  const [notice, setNotice] = useState<Notice | null>(opening.notice);
  const [test, setTest] = useState<Test>("job");
  const [group, setGroup] = useState("job");
  /** The design that a new size is looked for, or null on the first screen. */
  const [making, setMaking] = useState<{ from: Design | null } | null>(null);
  const [fault, setFault] = useState("");
  const [found, setFound] = useState<{ key: string; report: Report; changes: Change[] | null } | null>(null);
  const [saved, setSaved] = useState<{ design: Design | null; how: SaveResult }>({ design: opening.notice ? null : opening.design, how: "saved" });
  const [theirs, setTheirs] = useState<Design | null>(null);
  const [waiting, setWaiting] = useState<{ design: Design | null; why: SaveResult } | null>(null);
  const say = useMemo(() => makeSay(t, locale === "es" ? "es" : "en-US"), [t, locale]);
  const edit: Edit = useCallback((make, tag = "") => setHistory((now) => { if (!now) return now; const next = make(now.now); return next === now.now ? now : change(now, next, tag, Date.now()); }), []);

  const show = useCallback((next: Design | null) => {
    setWaiting(null);
    setTheirs(null);
    setTest("job");
    setGroup("job");
    setHistory(next && startHistory(next));
    if (!next) try { deviceShelf().removeItem(MOTION_OPEN_KEY); } catch { /* Nothing was remembered then. */ }
  }, []);
  /** Nothing made is ever dropped: the present design is saved first, and if that fails the reader decides. Null goes to the first screen. */
  const openDesign = useCallback((next: Design | null) => {
    const how = !design || (saved.design === design && saved.how === "saved") ? "saved" : safeSave(design);
    if (design) setSaved({ design, how });
    if (how === "saved") show(next);
    else setWaiting({ design: next, why: how });
  }, [design, saved, show]);

  const latest = useRef({ design, saved: saved.design, openDesign });
  useEffect(() => { latest.current = { design, saved: saved.design, openDesign }; }, [design, saved, openDesign]);

  const tester = useRef<Tester | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let made: Tester | null = null;
    try {
      made = startTester({
        report: (from, id, report) => setFound({ key: keyOf(from, id), report, changes: null }),
        changes: (from, id, changes) => setFound((now) => (now?.key === keyOf(from, id) ? { ...now, changes } : now)),
        made: (from, asked) => {
          setMaking(null);
          // A new size for the design on the desk is one more change to it, which can be undone. One that was changed meanwhile asks for something else.
          if (asked === latest.current.design) edit((now) => ({ ...from, name: now.name }));
          else if (asked.id !== latest.current.design?.id) {
            const open = latest.current.design;
            if (!open || printOf(open) !== printOf(from)) latest.current.openDesign(motions.twin(deviceShelf(), from, open?.id) ?? from);
          }
        },
        fault: (why) => { setMaking(null); setFault(why); },
      });
    } catch (error) {
      queueMicrotask(() => setFault(String(error)));
    }
    tester.current = made;
    // Coming back to the page starts a new worker, which has to be asked again.
    queueMicrotask(() => setAsked((n) => n + 1));
    return () => { made?.stop(); tester.current = null; setMaking(null); };
  }, [edit]);
  const key = design && keyOf(design, test);
  useEffect(() => {
    if (!asked || !key) return;
    const timer = window.setTimeout(() => { if (latest.current.design) tester.current?.test(latest.current.design, test); }, 250);
    return () => window.clearTimeout(timer);
  }, [key, test, asked]);

  const id = design?.id;
  useEffect(() => {
    if (readShareHash(window.location.hash) !== null) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    // A link opened while this page is already here only changes the address.
    const address = () => {
      const link = linked();
      if (!link) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setNotice(link.design ? { key: "motion.opened.link" } : { key: "motion.opened.badLink", bad: true });
      if (link.design) latest.current.openDesign(link.design);
    };
    const other = (event: StorageEvent) => { if (id && event.key === MOTION_KEY) setTheirs(motions.inText(event.newValue, id)); };
    window.addEventListener("hashchange", address);
    window.addEventListener("storage", other);
    return () => {
      window.removeEventListener("hashchange", address);
      window.removeEventListener("storage", other);
    };
  }, [id]);
  useEffect(() => {
    if (!design || saved.design === design) return;
    const timer = window.setTimeout(() => setSaved({ design, how: safeSave(design) }), 400);
    return () => window.clearTimeout(timer);
  }, [design, saved]);
  // Closing the page, or going to another tool, inside that moment must not lose the last change.
  useEffect(() => {
    const leave = () => { const last = latest.current; if (last.design && last.saved !== last.design) setSaved({ design: last.design, how: safeSave(last.design) }); };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  useMeanwhile(design?.id, (key) => motions.load(deviceShelf(), key), setTheirs);

  const otherVersion = useMemo(() => (theirs && design && JSON.stringify(theirs) !== JSON.stringify(cleanDesign(design)) ? theirs : null), [theirs, design]);
  const share = useCallback((): SharePayload => ({ v: 1, kind: "motion", motion: slim(latest.current.design ?? emptyDesign("", "motor")) }), []);
  function make(job: Job, how: With, volts: number, name: string) {
    if (!tester.current) return;
    setMaking({ from: null });
    setFault("");
    tester.current.make({ ...startOf(name, how, job), job }, how, volts);
  }
  // An answer to another question is not shown while this one is worked out. An old answer to this one is, dimmed.
  const answer = found && key && found.key.split(",{")[0] === key.split(",{")[0] ? found : null;

  useArrival(({ start, open: id }) => {
    const example = EXAMPLES.find((item) => item.id === start);
    const real = LIBRARY.find((item) => `item:${item.id}` === start);
    const kept = id ? motions.load(deviceShelf(), id) : null;
    if (start === "new") { if (design) openDesign(null); }
    else if (example) make(example.job, example.how, example.volts, t(`motion.example.${example.id}`));
    else if (real) openDesign(easyJob({ ...startOf(real.name.slice(0, 80), "bought", JOB), bought: fromItem(real) }));
    else if (kept && kept.id !== design?.id) openDesign(kept);
    else if (id && !kept) setNotice({ key: "mine.gone", bad: true });
  });
  const notes = (
    <>
      {notice && (
        <div className={`share-banner${notice.bad ? " share-banner-invalid" : ""}`} role="status">
          <div className="share-banner-copy"><p>{t(notice.key)}</p></div>
          <button type="button" className="share-banner-close" aria-label={t("build.dismiss")} onClick={() => setNotice(null)}><span aria-hidden="true">×</span></button>
        </div>
      )}
      {otherVersion && (
        <div className="share-banner" role="status">
          <div className="share-banner-copy"><p>{t("build.save.elsewhere")}</p></div>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => { edit(() => otherVersion); setTheirs(null); }}>{t("build.save.useOther")}</button>
          <button type="button" className="share-banner-close" aria-label={t("build.dismiss")} onClick={() => setTheirs(null)}><span aria-hidden="true">×</span></button>
        </div>
      )}
      {waiting && design && (
        <div className="share-banner share-banner-invalid" role="alert">
          <div className="share-banner-copy"><p>{t("build.leave", { name: design.name })} {t(`build.save.${waiting.why}`)}</p></div>
          <button type="button" className="button button-primary share-banner-action" onClick={() => { download(fileName(design.name, FILE_END), toFile(design), "application/json"); show(waiting.design); }}>{t("build.leave.download")}</button>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => show(waiting.design)}>{t("build.leave.anyway")}</button>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => setWaiting(null)}>{t("build.leave.stay")}</button>
        </div>
      )}
      {fault && <p className="build-problem build-problem-box" role="alert">{t("motion.fault", { detail: fault })}</p>}
    </>
  );
  const files = (
    <>
      <Files design={design} saved={saved.design} onOpen={openDesign}>{design && <ShareButton build={share} label={t("build.share")} />}</Files>
      <p className="build-hint">{t("motion.safety")}</p>
    </>
  );

  return (
    <div className="build motion">
      {!design && notes}
      {!design && making && <div className="share-banner" role="status"><div className="share-banner-copy"><p>{t("motion.start.making")}</p></div></div>}
      {!design ? <StartForm making={making !== null} onMake={make} onOwn={(how, job) => openDesign(startOf(t("motion.untitled"), how, job))} onOpen={openDesign} /> : (
        <Workspace stageLabel={t("motion.title")} notes={notes}
          bar={
            <WorkBar id="motion-name" label={t("motion.name")} name={design.name} max={80} onName={(name) => edit((now) => ({ ...now, name }), "name")} back={Boolean(history?.past.length)} forth={Boolean(history?.future.length)} onBack={() => setHistory((now) => now && undo(now))} onForth={() => setHistory((now) => now && redo(now))}
              saved={saved.design !== design ? t("build.saving") : saved.how === "saved" ? t("build.saved") : t(`build.save.${saved.how}`)} bad={saved.how !== "saved"} />
          }
          stage={
            <>
              <Picture key={design.id} design={design} onOpen={(next) => { setGroup(next); reveal(`motion-${next}`); }} />
            </>
          }
          tabs={[
            { id: "settings", label: t("work.tab.settings"), body: <Panels design={design} edit={edit} open={group} onOpen={setGroup} /> },
            { id: "test", label: t("motion.test.title"), about: `${t("motion.test.title")}: ${t(`motion.test.${test}`)}`, mark: answer && answer.key === key ? { tone: TONE[answer.report.verdict], words: t(answer.report.verdict === "warn" ? "motion.verdict.warn" : `build.test.verdict.${answer.report.verdict}`) } : undefined, body: <MotionTests design={design} test={test} onTest={setTest} report={answer?.report ?? null} current={answer?.key === key} changes={answer?.changes ?? null} say={say}
            making={making?.from === design} onResize={() => { setMaking({ from: design }); tester.current?.make(design, howOf(design), voltsOf(design)); }}
            onChange={(next) => edit((now) => ({ ...next, id: now.id, name: now.name }))} /> },
            { id: "more", label: t("work.tab.more"), body: <><MatchPanel key={`${design.id}-match`} design={design} edit={edit} say={say} /><UseMotor design={design} /></> },
            { id: "file", label: t("work.tab.file"), body: files },
          ]} />
      )}
      {!design && files}
    </div>
  );
}

function Files({ design, saved, onOpen, children }: { design: Design | null; saved: Design | null; onOpen: (design: Design | null) => void; children: React.ReactNode }) {
  const { t } = useT();
  const [problem, setProblem] = useState(false);
  const [lost, setLost] = useState<string[]>([]);
  const [sure, setSure] = useState("");
  const [gone, setGone] = useState(0);
  // Read again after each save or delete.
  const list = useMemo(() => {
    void saved;
    void gone;
    try {
      return motions.list(deviceShelf());
    } catch {
      return [];
    }
  }, [saved, gone]);
  async function upload(file: File | undefined) {
    if (!file) return;
    const text = file.size > 2_000_000 ? "" : await file.text().catch(() => "");
    const found = fromFile(text);
    setProblem(!found);
    setLost(found ? replaced(insideOf(text), found) : []);
    // Always a copy: another tab may hold a newer save of the same one.
    if (found) onOpen({ ...found, id: newId() });
  }
  return (
    <section className="panel build-files" aria-labelledby="motion-files-title">
      <h2 id="motion-files-title">{t("build.files")}</h2>
      <div className="build-row">
        {design && <button type="button" className="button button-secondary" onClick={() => onOpen(null)}>{t("build.files.new")}</button>}
        {design && <button type="button" className="button button-secondary" onClick={() => download(fileName(design.name, FILE_END), toFile(design), "application/json")}>{t("build.files.download")}</button>}
        <label className="button button-secondary build-upload"><input type="file" accept=".json,application/json" onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />{t("build.files.upload")}</label>
        {children}
      </div>
      {lost.length > 0 && <p className="build-problem" role="alert">{t("build.files.replaced", { count: lost.length, list: lost.slice(0, 8).join(", ") + (lost.length > 8 ? "…" : "") })}</p>}
      {problem && <p className="build-problem" role="alert">{t("build.files.bad")}</p>}
      <h3>{t("build.files.mine")}</h3>
      {list.length === 0 ? <p className="build-hint">{t("build.files.none")}</p> : (
        <ul className="build-list">
          {list.map((item) => (
            <li key={item.id}>
              <button type="button" className="button button-secondary" disabled={item.id === design?.id} onClick={() => { const found = motions.load(deviceShelf(), item.id); if (found) onOpen(found); else setProblem(true); }}>{t("build.files.open", { name: item.name })}{item.id === design?.id ? ` (${t("build.files.now")})` : ""}</button>
              {item.id !== design?.id && (
                <button type="button" className="button button-secondary" aria-label={sure === item.id ? `${t("build.files.confirm")}: ${item.name}` : t("build.files.delete", { name: item.name })} onBlur={() => setSure("")} onClick={() => {
                  if (sure !== item.id) return setSure(item.id);
                  motions.remove(deviceShelf(), item.id);
                  setSure("");
                  setGone(gone + 1);
                }}>{sure === item.id ? t("build.files.confirm") : "×"}</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
