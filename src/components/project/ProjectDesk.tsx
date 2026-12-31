"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveDesign } from "@/lib/build/resolve";
import { BUILD_KEY, BUILD_OPEN_KEY, deleteDesign, listDesigns, loadDesign, saveDesign } from "@/lib/build/store";
import type { Design } from "@/lib/build/types";
import { partNames } from "@/lib/circuit/format";
import { CIRCUIT_KEY, CIRCUIT_OPEN_KEY, circuits } from "@/lib/circuit/store";
import type { Circuit } from "@/lib/circuit/types";
import { handOver } from "@/lib/handover";
import { newProject } from "@/lib/project/clean";
import type { ExampleId } from "@/lib/project/keys";
import { hollowsOf } from "@/lib/project/hollows";
import { moversOf } from "@/lib/project/movers";
import { PROJECT_KEY, PROJECT_OPEN_KEY, projects } from "@/lib/project/store";
import type { Opens, Project } from "@/lib/project/types";
import { deviceShelf, type Listed, type SaveResult } from "@/lib/shelf";
import { useT } from "../LocaleProvider";
import Files, { Start } from "./Files";
import Joins from "./Joins";
import Pieces from "./Pieces";
import TestPanel from "./TestPanel";
import { useProjectTest } from "./useProjectTest";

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

type Spot = "made" | "join" | "start" | "notice" | "undo";

export default function ProjectDesk() {
  const { t } = useT();
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(openLast);
  const [kept, setKept] = useState<Kept>(() => look(project));
  /** What was just done, said once. With a deleted project it carries the way back. */
  const [notice, setNotice] = useState<{ text: string; bad?: boolean; undo?: Project } | null>(null);
  const [making, setMaking] = useState(false);
  const test = useProjectTest();
  const latest = useRef(project);
  useEffect(() => { latest.current = project; }, [project]);

  // After an action the reader is put where its result is, so the keyboard never ends up nowhere.
  const spots = useRef<Partial<Record<Spot, HTMLElement | null>>>({});
  const [goTo, setGoTo] = useState<{ spot: Spot; n: number } | null>(null);
  const go = useCallback((spot: Spot) => setGoTo((now) => ({ spot, n: (now?.n ?? 0) + 1 })), []);
  useEffect(() => { if (goTo) spots.current[goTo.spot]?.focus(); }, [goTo]);
  const spot = useCallback((name: Spot) => (item: HTMLElement | null) => { spots.current[name] = item; }, []);

  // This page stays alive behind the other tools. Each time it comes back into sight, and whenever another tab saves, what is saved is read again.
  useEffect(() => {
    const again = () => setKept(look(latest.current));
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
  }, []);

  const failed = useCallback((how: SaveResult) => setNotice({ text: t(`project.save.${how}`), bad: true }), [t]);
  /** A change to the open project: shown, and saved at once. */
  const change = useCallback((next: Project) => {
    const was = latest.current;
    setProject(next);
    latest.current = next;
    const how = safeSave(next);
    if (how !== "saved") failed(how);
    else setNotice((now) => (now?.bad ? null : now));
    setKept((now) => (was && was.body === next.body && was.circuit === next.circuit ? { ...now, list: projects.list(deviceShelf()) } : look(next)));
  }, [failed]);
  const { forget } = test;
  const show = useCallback((next: Project | null, to: Spot) => {
    forget();
    setProject(next);
    latest.current = next;
    noteOpen(next?.id ?? null);
    setKept(look(next));
    go(to);
  }, [forget, go]);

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
      setNotice({ text: t("project.run.fault", { detail: error instanceof Error ? error.message.slice(0, 160) : String(error).slice(0, 160) }), bad: true });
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

  const remove = useCallback((id: string) => {
    const found = latest.current?.id === id ? latest.current : projects.load(deviceShelf(), id);
    if (!found || !projects.remove(deviceShelf(), id)) return failed("blocked");
    setNotice({ text: t("project.files.deleted", { name: found.name.trim() || t("project.untitled") }), undo: found });
    if (latest.current?.id === id) show(null, "undo");
    else { setKept(look(latest.current)); go("undo"); }
  }, [t, failed, show, go]);
  const gone = notice?.undo;
  const putBack = useCallback(() => {
    if (!gone) return;
    const how = safeSave(gone);
    if (how !== "saved") return failed(how);
    setNotice({ text: t("project.files.back", { name: gone.name.trim() || t("project.untitled") }) });
    // With nothing open it is opened again. Otherwise the open one stays, and this one is back in the list.
    if (!latest.current) show(gone, "notice");
    else { noteOpen(latest.current.id); setKept(look(latest.current)); go("notice"); }
  }, [gone, t, failed, show, go]);

  const { body, circuit } = kept;
  const resolved = useMemo(() => { try { return body ? resolveDesign(body) : null; } catch { return null; } }, [body]);
  const hollows = useMemo(() => (body && resolved ? hollowsOf(body, resolved) : []), [body, resolved]);
  const movers = useMemo(() => (circuit ? moversOf(circuit) : []), [circuit]);
  const names = useMemo(() => (circuit ? partNames(circuit, t) : new Map<string, string>()), [circuit, t]);
  // The name of a project changes nothing about what a test finds.
  const stamp = useMemo(() => JSON.stringify([project && { ...project, name: "" }, body, circuit]), [project, body, circuit]);

  const toTool = useCallback((what: Opens | "made") => {
    const now = latest.current;
    if (what === "project" || what === "made") return go(what === "made" ? "made" : "join");
    const id = what === "build" ? now?.body : now?.circuit;
    if (id) handOver(what, id);
    router.push(what === "build" ? "/build" : "/circuits");
  }, [go, router]);

  return (
    <div className="build project">
      {notice && (
        <p className={notice.bad ? "build-problem-box project-notice" : "project-notice"} role="status" tabIndex={-1} ref={spot("notice")}>
          <span>{notice.text}</span>
          {gone && <button type="button" className="button button-secondary" ref={spot("undo")} onClick={putBack}>{t("project.files.undo")}</button>}
        </p>
      )}
      {!project ? <Start busy={making} onNew={start} onExample={(id) => void example(id)} headingRef={spot("start")} /> : (
        <>
          <Pieces project={project} designs={kept.designs} circuits={kept.circuits} body={body} circuit={circuit} onChange={change} onOpen={toTool} headingRef={spot("made")} />
          <Joins project={project} body={body} resolved={resolved} circuit={circuit} movers={movers} names={names} hollows={hollows} onChange={change} headingRef={spot("join")} />
          <TestPanel key={project.id} project={project} body={body} circuit={circuit} stamp={stamp} test={test} onOpen={toTool} />
        </>
      )}
      <Files list={kept.list} openId={project?.id ?? null} busy={making} examples={Boolean(project)} onOpen={open} onNew={start} onDelete={remove} onExample={(id) => void example(id)} />
    </div>
  );
}
