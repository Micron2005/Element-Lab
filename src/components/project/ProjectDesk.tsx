"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cleanDesign } from "@/lib/build/clean";
import { resolveDesign } from "@/lib/build/resolve";
import { BUILD_KEY, BUILD_OPEN_KEY, deleteDesign, listDesigns, loadDesign, saveDesign } from "@/lib/build/store";
import type { Design } from "@/lib/build/types";
import { cleanCircuit } from "@/lib/circuit/clean";
import { partNames } from "@/lib/circuit/format";
import { CIRCUIT_KEY, CIRCUIT_OPEN_KEY, circuits } from "@/lib/circuit/store";
import type { Circuit } from "@/lib/circuit/types";
import { handOver } from "@/lib/handover";
import { cleanProject, LIMITS, newProject } from "@/lib/project/clean";
import { dropReport, loadReport, saveReport, stampOf, written, type KeptReport } from "@/lib/project/kept";
import { didNotArrive } from "@/lib/project/live";
import { EXAMPLE_IDS, VERDICT_KEYS, type ExampleId } from "@/lib/project/keys";
import { hollowsOf } from "@/lib/project/hollows";
import { moversOf } from "@/lib/project/movers";
import { PROJECT_KEY, PROJECT_OPEN_KEY, projects } from "@/lib/project/store";
import type { Opens, Project } from "@/lib/project/types";
import { deviceShelf, printOf, type Listed, type SaveResult } from "@/lib/shelf";
import { useArrival } from "../useArrival";
import Workspace, { uncover } from "../Workspace";
import { useT } from "../LocaleProvider";
import Files, { Start } from "./Files";
import Joins from "./Joins";
import Pictures from "./Pictures";
import Pieces from "./Pieces";
import TestPanel from "./TestPanel";
import { useProjectTest, type Tested } from "./useProjectTest";

/** What is saved in this browser, as it was when it was last looked at. */
interface Kept {
  list: Listed[];
  designs: Listed[];
  circuits: Listed[];
  /** The two pieces the open project names. Null when it names none, or when that one is no longer saved. */
  body: Design | null;
  circuit: Circuit | null;
}
function look(project: Project | null): Kept {
  const shelf = deviceShelf();
  return {
    list: projects.list(shelf), designs: listDesigns(shelf), circuits: circuits.list(shelf),
    body: project?.body ? loadDesign(shelf, project.body) : null,
    circuit: project?.circuit ? circuits.load(shelf, project.circuit) : null,
  };
}
function openLast(): Project | null {
  try {
    const last = deviceShelf().getItem(PROJECT_OPEN_KEY);
    return last ? projects.load(deviceShelf(), last) : null;
  } catch {
    return null;
  }
}
/** A project as it would come back out of storage, as text: two copies that say the same give the same text. */
const textOf = (project: Project): string => { const clean = cleanProject(project); return clean ? written(clean) : ""; };
const idsOf = (): string[] => projects.list(deviceShelf()).map((item) => item.id);
/** The last answer that was kept for this project, as the page shows one. */
function lastOf(id: string | undefined): Tested | null {
  const kept = id ? loadReport(deviceShelf(), id) : null;
  return kept && { ...kept, n: 0 };
}
function safeSave(project: Project): SaveResult {
  try {
    return projects.save(deviceShelf(), project, Date.now());
  } catch {
    return "blocked";
  }
}
/** Notes which project is open, so a reload comes back to it. Null: none is. */
function noteOpen(id: string | null): void {
  try {
    if (id) deviceShelf().setItem(PROJECT_OPEN_KEY, id);
    else deviceShelf().removeItem(PROJECT_OPEN_KEY);
  } catch {
    // Storage is blocked: the reader is told when something is saved.
  }
}
const peek = (key: string): string | null => { try { return deviceShelf().getItem(key); } catch { return null; } };
const put = (key: string, value: string | null): void => { try { if (value === null) deviceShelf().removeItem(key); else deviceShelf().setItem(key, value); } catch { /* Blocked: nothing was changed either. */ } };

/** `seen`: the picture of the body. `made`: where the two pieces are chosen. */
type Spot = "seen" | "made" | "join" | "start" | "notice" | "undo";

export default function ProjectDesk() {
  const { t } = useT();
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(openLast);
  const [kept, setKept] = useState<Kept>(() => look(project));
  /** What was just done, said once. With a deleted project it carries the way back, and the last answer that was kept for it. */
  const [notice, setNotice] = useState<{ text: string; bad?: boolean; undo?: { project: Project; report: KeptReport | null } } | null>(null);
  const [making, setMaking] = useState(false);
  const keep = useCallback((id: string, tested: Tested) => {
    // A report that cannot be kept is only missing after a reload: nothing to stop for.
    saveReport(deviceShelf(), id, { at: tested.at, build: tested.build, stamp: tested.stamp, unit: tested.unit, circuit: tested.circuit, report: tested.report }, idsOf());
  }, []);
  const [opened] = useState(() => ({ last: lastOf(project?.id), text: project ? textOf(project) : null }));
  const test = useProjectTest(() => opened.last, keep);
  const latest = useRef(project);
  useEffect(() => { latest.current = project; }, [project]);

  // The same project can be open in a second tab. What this tab last read or wrote is remembered, so a newer version from there is noticed and never written over without a word.
  const base = useRef<string | null>(opened.text);
  const [theirs, setTheirs] = useState<Project | null>(null);
  /** The open project is no longer among the saved ones: another tab deleted it. */
  const [lost, setLostNow] = useState(false);
  const waiting = useRef(false);
  const gone = useRef(false);
  const setOther = useCallback((other: Project | null) => { waiting.current = Boolean(other); setTheirs(other); }, []);
  const setLost = useCallback((now: boolean) => { gone.current = now; setLostNow(now); }, []);
  /** Whether a project that this tab knows as saved is missing from what is saved. Never true when the browser will not let the app look. */
  const missing = useCallback((id: string): boolean => {
    try {
      deviceShelf().getItem(PROJECT_KEY);
    } catch {
      return false;
    }
    return base.current !== null && !projects.load(deviceShelf(), id);
  }, []);
  /** What is saved for this project when it is neither what this tab last knew nor what it shows now. */
  const elsewhere = useCallback((mine: Project): Project | null => {
    const stored = projects.load(deviceShelf(), mine.id);
    if (!stored) return null;
    const there = textOf(stored);
    if (there === base.current || there === textOf(mine)) { base.current = there; return null; }
    return stored;
  }, []);

  // After an action the reader is put where its result is, so the keyboard never ends up nowhere.
  const spots = useRef<Partial<Record<Spot, HTMLElement | null>>>({});
  const [goTo, setGoTo] = useState<{ spot: Spot; n: number } | null>(null);
  const go = useCallback((spot: Spot) => setGoTo((now) => ({ spot, n: (now?.n ?? 0) + 1 })), []);
  useEffect(() => {
    const to = goTo && spots.current[goTo.spot];
    if (!to) return;
    // On a tab that is not open it can only be gone to once that is.
    if (!uncover(to)) return to.focus();
    const timer = window.setTimeout(() => to.focus());
    return () => window.clearTimeout(timer);
  }, [goTo]);
  const spot = useCallback((name: Spot) => (item: HTMLElement | null) => { spots.current[name] = item; }, []);

  // This page stays alive behind the other tools. Each time it comes back into sight, and whenever another tab saves, what is saved is read again.
  useEffect(() => {
    const again = () => {
      const now = latest.current;
      setKept(look(now));
      if (!now) { setLost(false); return setOther(null); }
      const wasGone = gone.current;
      setLost(missing(now.id));
      if (gone.current) return setOther(null);
      if (!waiting.current && !wasGone) return setOther(elsewhere(now));
      // A choice is still waited for, or the project that was deleted elsewhere was put back there. It is only settled without a choice when what is saved is what is shown here.
      const stored = projects.load(deviceShelf(), now.id);
      if (stored && textOf(stored) === textOf(now)) { base.current = textOf(now); setOther(null); } else if (stored) setOther(stored);
    };
    queueMicrotask(again);
    // A tool that was just left may still be saving its last change.
    const timer = window.setTimeout(again, 700);
    const other = (event: StorageEvent) => { if (event.key === null || [BUILD_KEY, CIRCUIT_KEY, PROJECT_KEY].includes(event.key)) again(); };
    window.addEventListener("storage", other);
    window.addEventListener("focus", again);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("storage", other);
      window.removeEventListener("focus", again);
    };
  }, [elsewhere, setOther, missing, setLost]);

  const failed = useCallback((how: SaveResult) => setNotice({ text: t(`project.save.${how}`), bad: true }), [t]);
  /** A change to the open project: shown, and saved at once. */
  const change = useCallback((next: Project) => {
    const was = latest.current;
    setProject(next);
    latest.current = next;
    // A project that another tab deleted is not quietly saved again, and while another tab's newer version waits for a choice, nothing is written here.
    const other = waiting.current ? projects.load(deviceShelf(), next.id) : elsewhere(was?.id === next.id ? was : next);
    const isGone = missing(next.id);
    setLost(isGone);
    if (isGone) setOther(null);
    else if (other) setOther(other);
    else {
      const how = safeSave(next);
      if (how !== "saved") failed(how);
      else {
        base.current = textOf(next);
        setOther(null);
        setNotice((now) => (now?.bad ? null : now));
      }
    }
    setKept((now) => (was && was.body === next.body && was.circuit === next.circuit ? { ...now, list: projects.list(deviceShelf()) } : look(next)));
  }, [failed, elsewhere, setOther, missing, setLost]);
  const { restore, tested: shownReport } = test;
  /** Shows another project, or none. It is one that was just read or written, so it is what this tab knows to be saved. */
  const show = useCallback((next: Project | null, to: Spot) => {
    restore(lastOf(next?.id));
    setProject(next);
    latest.current = next;
    base.current = next ? textOf(next) : null;
    setOther(null);
    setLost(false);
    noteOpen(next?.id ?? null);
    setKept(look(next));
    go(to === "made" && next?.body ? "seen" : to);
  }, [restore, setOther, setLost, go]);
  /** "Keep it here": the project that another tab deleted is saved again as it is shown, with the report that is shown. */
  const keepLost = useCallback(() => {
    const now = latest.current;
    if (!now) return setLost(false);
    const how = safeSave(now);
    if (how !== "saved") return failed(how);
    base.current = textOf(now);
    setLost(false);
    noteOpen(now.id);
    if (shownReport) keep(now.id, shownReport);
    setKept(look(now));
    go("made");
  }, [failed, setLost, shownReport, keep, go]);
  /** "Close it": nothing is saved, and the page goes back to its start. */
  const closeLost = useCallback(() => show(null, "start"), [show]);
  const takeTheirs = useCallback(() => {
    const now = latest.current;
    const newest = now && projects.load(deviceShelf(), now.id);
    if (newest) show(newest, "made");
    else setOther(null);
  }, [show, setOther]);
  const keepMine = useCallback(() => {
    const now = latest.current;
    if (!now) return setOther(null);
    const how = safeSave(now);
    if (how !== "saved") return failed(how);
    base.current = textOf(now);
    setOther(null);
    setKept(look(now));
    go("made");
  }, [failed, setOther, go]);

  const start = useCallback(() => {
    const made = newProject(t("project.untitled"));
    const how = safeSave(made);
    if (how !== "saved") return failed(how);
    // The way back to a project that was just deleted stays until something else is said.
    setNotice((now) => (now?.undo ? now : null));
    show(made, "made");
  }, [t, failed, show]);

  const example = useCallback(async (id: ExampleId) => {
    setMaking(true);
    try {
      const { examples } = await import("@/lib/project/examples");
      const made = examples[id]((key) => t(key));
      const shelf = deviceShelf();
      // Opened before and never changed: that one is opened again, and not three more things kept beside it.
      const print = (project: Project | null, body: Design | null, circuit: Circuit | null) => printOf([cleanDesign(body), cleanCircuit(circuit), project]);
      const fresh = print(made.project, made.design, made.circuit);
      const before = projects.list(shelf).map((item) => projects.load(shelf, item.id)).find((item) => item?.body && item.circuit && print(item, loadDesign(shelf, item.body), circuits.load(shelf, item.circuit)) === fresh);
      if (before) { if (before.id !== latest.current?.id) show(before, "made"); return; }
      // Build and Circuits keep the design they had open: an example must not take its place there.
      const [build, circuit] = [peek(BUILD_OPEN_KEY), peek(CIRCUIT_OPEN_KEY)];
      const now = Date.now();
      let how: SaveResult = "blocked";
      try {
        how = saveDesign(shelf, made.design, now);
        if (how === "saved") how = circuits.save(shelf, made.circuit, now);
        if (how === "saved") how = projects.save(shelf, made.project, now);
      } catch {
        how = "blocked";
      }
      put(BUILD_OPEN_KEY, build);
      put(CIRCUIT_OPEN_KEY, circuit);
      if (how !== "saved") {
        // Half an example helps nobody.
        deleteDesign(shelf, made.design.id);
        circuits.remove(shelf, made.circuit.id);
        failed(how);
        setKept(look(latest.current));
        return go("notice");
      }
      setNotice({ text: t("project.example.made", { name: made.project.name }) });
      show(made.project, "made");
    } catch (error) {
      // The examples are fetched when first asked for: without a connection that is what fails.
      const why = error instanceof Error ? `${error.name} ${error.message}` : String(error);
      setNotice({ text: t(didNotArrive(why, typeof navigator === "undefined" || navigator.onLine !== false) ? "project.run.unloaded" : "project.example.fault"), bad: true });
      go("notice");
    } finally {
      setMaking(false);
    }
  }, [t, failed, show, go]);

  const open = useCallback((id: string) => {
    const found = projects.load(deviceShelf(), id);
    if (!found) { setKept(look(latest.current)); return; }
    setNotice((now) => (now?.undo ? now : null));
    show(found, "made");
  }, [show]);

  useArrival(({ start: wanted, open: id }) => {
    const ready = EXAMPLE_IDS.find((item) => item === wanted);
    if (wanted === "new") start();
    else if (ready) void example(ready);
    else if (id && projects.load(deviceShelf(), id)) { if (id !== latest.current?.id) open(id); }
    else if (id) setNotice({ text: t("mine.gone"), bad: true });
  });

  const remove = useCallback((id: string) => {
    const found = latest.current?.id === id ? latest.current : projects.load(deviceShelf(), id);
    const report = loadReport(deviceShelf(), id);
    if (!found || !projects.remove(deviceShelf(), id)) return failed("blocked");
    dropReport(deviceShelf(), id);
    setNotice({ text: t("project.files.deleted", { name: found.name.trim() || t("project.untitled") }), undo: { project: found, report } });
    if (latest.current?.id === id) show(null, "undo");
    else { setKept(look(latest.current)); go("undo"); }
  }, [t, failed, show, go]);
  const undo = notice?.undo;
  const putBack = useCallback(() => {
    if (!undo) return;
    const how = safeSave(undo.project);
    if (how !== "saved") return failed(how);
    if (undo.report) saveReport(deviceShelf(), undo.project.id, undo.report, idsOf());
    setNotice({ text: t("project.files.back", { name: undo.project.name.trim() || t("project.untitled") }) });
    // With nothing open it is opened again. Otherwise the open one stays, and this one is back in the list.
    if (!latest.current) show(undo.project, "notice");
    else { noteOpen(latest.current.id); setKept(look(latest.current)); go("notice"); }
  }, [undo, t, failed, show, go]);

  const { body, circuit } = kept;
  const resolved = useMemo(() => { try { return body ? resolveDesign(body) : null; } catch { return null; } }, [body]);
  const hollows = useMemo(() => (body && resolved ? hollowsOf(body, resolved) : []), [body, resolved]);
  const movers = useMemo(() => (circuit ? moversOf(circuit) : []), [circuit]);
  const names = useMemo(() => (circuit ? partNames(circuit, t) : new Map<string, string>()), [circuit, t]);
  const stamp = useMemo(() => stampOf(project, body, circuit), [project, body, circuit]);

  const toTool = useCallback((what: Opens | "made") => {
    const now = latest.current;
    if (what === "project" || what === "made") return go(what === "made" ? "made" : "join");
    const id = what === "build" ? now?.body : now?.circuit;
    if (id) handOver(what, id);
    router.push(what === "build" ? "/build" : "/circuits");
  }, [go, router]);

  // Said over the pictures while it is being tested, and then only as long as it is the answer for what is there now.
  const fresh = test.tested && test.tested.stamp === stamp && !test.busy ? test.tested.report.verdict : null;
  const about = test.busy || fresh ? t("project.run.title") : undefined;
  const mark = fresh ? { tone: fresh === "pass" ? "good" as const : fresh === "fail" ? "bad" as const : "warn" as const, words: t(VERDICT_KEYS[fresh]) } : undefined;
  const files = <Files list={kept.list} openId={project?.id ?? null} busy={making} examples={Boolean(project)} onOpen={open} onNew={start} onDelete={remove} onExample={(id) => void example(id)} />;
  return (
    <div className="build project">
      {notice && (
        <p className={notice.bad ? "build-problem-box project-notice" : "project-notice"} role="status" tabIndex={-1} ref={spot("notice")}>
          <span>{notice.text}</span>
          {undo && <button type="button" className="button button-secondary" ref={spot("undo")} onClick={putBack}>{t("project.files.undo")}</button>}
        </p>
      )}
      {theirs && project && (
        <div className="project-notice project-other" role="alert">
          <span>{t("project.other")}</span>
          <button type="button" className="button button-primary" onClick={takeTheirs}>{t("project.other.load")}</button>
          <button type="button" className="button button-secondary" onClick={keepMine}>{t("project.other.keep")}</button>
        </div>
      )}
      {lost && project && (
        <div className="project-notice project-other project-lost" role="alert">
          <span>{t("project.lost")}</span>
          <button type="button" className="button button-primary" onClick={keepLost}>{t("project.lost.keep")}</button>
          <button type="button" className="button button-secondary" onClick={closeLost}>{t("project.lost.close")}</button>
        </div>
      )}
      {!project ? <Start busy={making} onNew={start} onExample={(id) => void example(id)} headingRef={spot("start")} /> : (
        <Workspace stageLabel={t("project.title")}
          bar={
            <>
              <label className="sr-only" htmlFor="project-name">{t("project.name")}</label>
              <input id="project-name" className="input workspace-name" type="text" autoComplete="off" maxLength={LIMITS.name} value={project.name} onChange={(event) => change({ ...project, name: event.target.value })} />
            </>
          }
          stage={<Pictures body={body} circuit={circuit} names={names} onOpen={toTool} headingRef={spot("seen")} />}
          tabs={[
          { id: "pieces", label: t("work.tab.pieces"), body: <Pieces project={project} designs={kept.designs} circuits={kept.circuits} body={body} circuit={circuit} onChange={change} onOpen={toTool} headingRef={spot("made")} /> },
          { id: "joins", label: t("work.tab.joins"), body: <Joins project={project} body={body} resolved={resolved} circuit={circuit} movers={movers} names={names} hollows={hollows} onChange={change} headingRef={spot("join")} /> },
          { id: "test", label: t("build.test.title"), about, mark, body: <TestPanel key={project.id} project={project} body={body} circuit={circuit} stamp={stamp} test={test} onOpen={toTool} /> },
          { id: "file", label: t("work.tab.file"), body: files },
          ]} />
      )}
      {!project && files}
    </div>
  );
}
