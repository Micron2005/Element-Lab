"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { makeSay, partNames } from "@/lib/circuit/format";
import { runsCode } from "@/lib/circuit/graph";
import { TOOLS_BYTES } from "@/lib/code/tools";
import { nice } from "@/lib/build/format";
import { download, fileName } from "@/lib/download";
import { circuits } from "@/lib/circuit/store";
import { takeOver } from "@/lib/handover";
import { cleanRobot, emptyRobot, newId, withCircuit } from "@/lib/robot/doc";
import { isServo, motorsOf } from "@/lib/robot/parts";
import { exampleOf, EXAMPLES } from "@/lib/robot/examples";
import type { Often } from "@/lib/robot/differs";
import { startRunner, type Runner, type Tried } from "@/lib/robot/live";
import { missing } from "@/lib/robot/report";
import { fromFile, ROBOT_KEY, ROBOT_OPEN_KEY, robots, toFile } from "@/lib/robot/store";
import type { Frame, Ran, Robot } from "@/lib/robot/types";
import { decodeShare, readShareHash, type SharePayload } from "@/lib/share";
import { change, deviceShelf, printOf, redo, startHistory, undo, type History, type SaveResult } from "@/lib/shelf";
import { insideOf, replaced } from "@/lib/replaced";
import { useCode } from "../circuit/useCode";
import { useT } from "../LocaleProvider";
import { useArrival } from "../useArrival";
import Workspace, { reveal, WorkBar } from "../Workspace";
import { useMeanwhile } from "../useMeanwhile";
import ShareButton from "../ShareButton";
import Panels, { type Edit } from "./Panels";
import RobotTests from "./RobotTests";
import RobotView from "./RobotView";
import StartForm from "./StartForm";

const FILE_END = ".robot.json";
interface Notice { key: string; bad?: boolean }

/** What a link in the address holds. The link is taken once: afterwards the robot is the reader's own. */
function linked(): Robot | null | undefined {
  const link = readShareHash(window.location.hash);
  if (link === null) return undefined;
  const payload = decodeShare(link)?.payload;
  return payload?.kind === "robot" ? { ...payload.robot, id: newId() } : null;
}
function open(): { robot: Robot | null; notice: Notice | null } {
  try {
    const link = linked();
    if (link !== undefined) return { robot: link, notice: link ? { key: "robot.opened.link" } : { key: "robot.opened.badLink", bad: true } };
    const last = deviceShelf().getItem(ROBOT_OPEN_KEY);
    return { robot: last ? robots.load(deviceShelf(), last) : null, notice: null };
  } catch {
    return { robot: null, notice: null };
  }
}
function safeSave(robot: Robot): SaveResult {
  try {
    return robots.save(deviceShelf(), robot, Date.now());
  } catch {
    return "blocked";
  }
}
/** What a run depends on: everything but the name. */
const keyOf = (robot: Robot) => JSON.stringify({ ...robot, name: "", circuit: robot.circuit && { ...robot.circuit, name: "", boards: [], parts: robot.circuit.parts.map((part) => ({ ...part, at: 0, turn: 0 })) } });
const coded = (robot: Robot) => robot.circuit?.parts.filter(runsCode) ?? [];

export default function RobotDesk() {
  const { locale, t } = useT();
  const words = locale === "es" ? "es" : "en-US";
  const [opening] = useState(open);
  const [history, setHistory] = useState<History<Robot> | null>(() => opening.robot && startHistory(opening.robot));
  const robot = history?.now ?? null;
  const [notice, setNotice] = useState<Notice | null>(opening.notice);
  const [group, setGroup] = useState("");
  const [saved, setSaved] = useState<{ robot: Robot | null; how: SaveResult }>({ robot: opening.notice ? null : opening.robot, how: "saved" });
  const [theirs, setTheirs] = useState<Robot | null>(null);
  const [waiting, setWaiting] = useState<{ robot: Robot | null; why: SaveResult } | null>(null);
  const edit: Edit = useCallback((make, tag = "") => setHistory((now) => { if (!now) return now; const next = make(now.now); return next === now.now ? now : change(now, next, tag, Date.now()); }), []);

  // ---- Running it ----
  const [state, setState] = useState<"" | "code" | "run">("");
  const [problem, setProblem] = useState("");
  const [film, setFilm] = useState<{ n: number; key: string; frames: Frame[] }>({ n: 0, key: "", frames: [] });
  const [ran, setRan] = useState<Ran | null>(null);
  const [tried, setTried] = useState<{ list: Tried[]; left: number; stopped?: boolean } | null>(null);
  const [often, setOften] = useState<(Often & { stopped?: boolean }) | null>(null);
  const [shown, setShown] = useState<Frame | null>(null);
  const code = useCode(useCallback(() => undefined, []));
  const runner = useRef<Runner | null>(null);
  const { empty } = code;
  const halt = useCallback(() => { runner.current?.stop(); setState(""); }, []);
  useEffect(() => {
    const made = startRunner({
      frames: (frames) => setFilm((now) => ({ ...now, frames: [...now.frames, ...frames] })),
      ran: (_, result) => { setRan(result); setFilm((now) => ({ ...now, frames: result.frames })); setState(""); },
      tried: (_, list, left) => setTried({ list, left }),
      often: setOften,
      fault: (why) => { setState(""); setProblem(why); },
    });
    runner.current = made;
    return () => { made.stop(); runner.current = null; setState(""); setTried((now) => now && now.left > 0 ? { ...now, left: 0, stopped: true } : now); setOften((now) => now && now.left > 0 ? { ...now, stopped: true } : now); };
  }, []);
  const clear = useCallback(() => { halt(); setProblem(""); setRan(null); setTried(null); setOften(null); setShown(null); setFilm((now) => ({ n: now.n + 1, key: "", frames: [] })); }, [halt]);

  const show = useCallback((next: Robot | null) => {
    setWaiting(null);
    setTheirs(null);
    setGroup(next && !next.circuit ? "circuit" : "");
    empty();
    clear();
    setHistory(next && startHistory(next));
    if (!next) try { deviceShelf().removeItem(ROBOT_OPEN_KEY); } catch { /* Nothing was remembered then. */ }
  }, [empty, clear]);
  /** Nothing made is ever dropped: the present robot is saved first, and if that fails the reader decides. Null goes to the first screen. */
  const openRobot = useCallback((next: Robot | null) => {
    const how = !robot || (saved.robot === robot && saved.how === "saved") ? "saved" : safeSave(robot);
    if (robot) setSaved({ robot, how });
    if (how === "saved") show(next);
    else setWaiting({ robot: next, why: how });
  }, [robot, saved, show]);
  const latest = useRef({ robot, saved: saved.robot, openRobot });
  useEffect(() => { latest.current = { robot, saved: saved.robot, openRobot }; }, [robot, saved, openRobot]);

  // The Circuits page sent a circuit. This page may have been open before.
  useEffect(() => {
    const sent = takeOver("robots");
    const found = sent ? circuits.load(deviceShelf(), sent) : null;
    if (!found) return;
    const arm = motorsOf(found).every((part) => isServo(part, found));
    queueMicrotask(() => {
      latest.current.openRobot(withCircuit(emptyRobot(found.name || t("robot.untitled"), arm ? "arm" : "wheels"), found));
      setNotice({ key: "robot.opened.circuit" });
    });
  }, [t]);

  const start = useCallback((from: Robot) => {
    clear();
    const lacks = missing(from);
    if (lacks) {
      setProblem(t(`robot.missing.${lacks}`));
      setGroup({ circuit: "circuit", motor: from.circuit ? ({ arm: "joints", legs: "legs", drone: "props", wheels: "wheels", balance: "wheels" }[from.kind]) : "circuit", spots: "job", twoSpots: "job", held: "job", hand: "hand", line: "room", place: "room", code: "circuit" }[lacks] ?? "");
      return;
    }
    for (const part of coded(from)) if (code.loaded.get(part.id) !== part.code) code.upload(part);
    setState("code");
  }, [clear, code, t]);
  // Once every board has its program it can go. A mistake in the code is shown beside the code.
  useEffect(() => {
    if (state !== "code" || !robot || code.waiting.length) return;
    const parts = coded(robot);
    const bad = parts.find((part) => code.loaded.get(part.id) !== part.code);
    queueMicrotask(() => {
      if (!bad) {
        setFilm((now) => ({ n: now.n + 1, key: keyOf(robot), frames: [] }));
        setState("run");
        runner.current?.run(cleanRobot(robot) ?? robot, code.programs);
        return;
      }
      const answer = code.answers.get(bad.id);
      // Written on while it was being made ready: then it is made ready again.
      if (answer && answer.code !== bad.code) return code.upload(bad);
      setState("");
      if (answer?.fault) setProblem(t("code.fault", { detail: answer.fault }));
      else { setProblem(t("robot.missing.mistake")); setGroup("circuit"); }
    });
  }, [state, robot, code, t]);

  const id = robot?.id;
  useEffect(() => {
    if (readShareHash(window.location.hash) !== null) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    // A link opened while this page is already here only changes the address.
    const address = () => {
      const link = linked();
      if (link === undefined) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setNotice(link ? { key: "robot.opened.link" } : { key: "robot.opened.badLink", bad: true });
      if (link) latest.current.openRobot(link);
    };
    const other = (event: StorageEvent) => { if (id && event.key === ROBOT_KEY) setTheirs(robots.inText(event.newValue, id)); };
    window.addEventListener("hashchange", address);
    window.addEventListener("storage", other);
    return () => {
      window.removeEventListener("hashchange", address);
      window.removeEventListener("storage", other);
    };
  }, [id]);
  useEffect(() => {
    if (!robot || saved.robot === robot) return;
    const timer = window.setTimeout(() => setSaved({ robot, how: safeSave(robot) }), 400);
    return () => window.clearTimeout(timer);
  }, [robot, saved]);
  // Closing the page, or going to another tool, inside that moment must not lose the last change.
  useEffect(() => {
    const leave = () => { const last = latest.current; if (last.robot && last.saved !== last.robot) setSaved({ robot: last.robot, how: safeSave(last.robot) }); };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  useMeanwhile(robot?.id, (key) => robots.load(deviceShelf(), key), setTheirs);

  const otherVersion = useMemo(() => (theirs && robot && JSON.stringify(theirs) !== JSON.stringify(cleanRobot(robot)) ? theirs : null), [theirs, robot]);
  const share = useCallback((): SharePayload => ({ v: 1, kind: "robot", robot: latest.current.robot ?? emptyRobot("", "wheels") }), []);
  const { circuit } = robot ?? { circuit: null };
  const names = useMemo(() => (circuit ? partNames(circuit, t) : new Map<string, string>()), [circuit, t]);
  const say = useMemo(() => makeSay(t, words, circuit ?? { v: 1, id: "", name: "", parts: [], wires: [], own: [], tests: { burn: { jam: true }, battery: { hoursPerDay: 1 } } }), [t, words, circuit]);
  const stale = useMemo(() => Boolean(robot && film.key && keyOf(robot) !== film.key), [robot, film.key]);
  const openGroup = useCallback((next: string) => setGroup(next), []);
  const goTo = (next: string) => { setGroup(next); reveal(`robot-${next}`); };
  const last = film.frames[film.frames.length - 1]?.t ?? 0;
  const busy = state === "code" ? (code.got === null ? t("robot.busy.code") : t("code.getting", { now: nice(code.got / 1e6, locale), all: nice(TOOLS_BYTES / 1e6, locale) })) : state === "run" ? t("robot.busy.run", { t: nice(Math.round(last), locale), all: nice(robot?.job.seconds ?? 0, locale) }) : "";

  const openReady = (made: Robot) => { if (!robot || printOf(robot) !== printOf(made)) openRobot(robots.twin(deviceShelf(), made, robot?.id) ?? made); };
  useArrival(({ start, open: id }) => {
    const example = EXAMPLES.find((item) => item === start);
    const kept = id ? robots.load(deviceShelf(), id) : null;
    if (start === "new") { if (robot) openRobot(null); }
    else if (example) openReady(exampleOf(example, t(`robot.example.${example}`), locale === "es"));
    else if (kept && kept.id !== robot?.id) openRobot(kept);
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
      {waiting && robot && (
        <div className="share-banner share-banner-invalid" role="alert">
          <div className="share-banner-copy"><p>{t("build.leave", { name: robot.name })} {t(`build.save.${waiting.why}`)}</p></div>
          <button type="button" className="button button-primary share-banner-action" onClick={() => { download(fileName(robot.name, FILE_END), toFile(robot), "application/json"); show(waiting.robot); }}>{t("build.leave.download")}</button>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => show(waiting.robot)}>{t("build.leave.anyway")}</button>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => setWaiting(null)}>{t("build.leave.stay")}</button>
        </div>
      )}
    </>
  );
  const files = (
    <>
      <Files robot={robot} saved={saved.robot} onOpen={openRobot}>{robot && <ShareButton build={share} label={t("build.share")} />}</Files>
      <p className="build-hint">{t("robot.safety")}</p>
    </>
  );

  return (
    <div className="build motion machine robot">
      {!robot && notes}
      {!robot ? <StartForm onNew={(kind) => openRobot(emptyRobot(t("robot.untitled"), kind))} onExample={(next) => openReady(exampleOf(next, t(`robot.example.${next}`), locale === "es"))} /> : (
        <Workspace stageLabel={t("robot.title")} notes={notes}
          bar={
            <WorkBar id="robot-name" label={t("robot.name")} name={robot.name} max={60} onName={(name) => edit((now) => ({ ...now, name }), "name")} back={Boolean(history?.past.length)} forth={Boolean(history?.future.length)} onBack={() => setHistory((now) => now && undo(now))} onForth={() => setHistory((now) => now && redo(now))}
              saved={saved.robot !== robot ? t("build.saving") : saved.how === "saved" ? t("build.saved") : t(`build.save.${saved.how}`)} bad={saved.how !== "saved"} />
          }
          stage={
            <>
              <div className="robot-go panel">
                {state ? <button type="button" className="button button-primary" onClick={() => { empty(); halt(); }}>{t("robot.stop")}</button> : <button type="button" className="button button-primary" onClick={() => start(robot)}>{t(ran ? "robot.run.again" : "robot.run")}</button>}
                <p className="build-hint">{t("robot.run.about")}</p>
              </div>
              {problem && <p className="build-problem build-problem-box" role="alert">{problem}</p>}
              <RobotView run={`${robot.id}:${film.n}`} robot={robot} frames={stale && !state ? [] : film.frames} reached={ran?.reached ?? []} busy={state === "run"} until={robot.job.seconds} onFrame={setShown} edit={edit} onOpen={openGroup} names={names} />
            </>
          }
          tabs={[
            { id: "settings", label: t("work.tab.settings"), body: <Panels robot={robot} edit={edit} names={names} open={group} onOpen={setGroup} answers={code.answers} line={shown?.line ?? 0} /> },
            { id: "test", label: t("robot.test.title"), about: ran && !stale && !busy ? t("robot.test.title") : undefined, mark: ran && !stale && !busy ? { tone: ran.report.verdict === "pass" ? "good" : ran.report.verdict === "fail" ? "bad" : "warn", words: t(`build.test.verdict.${ran.report.verdict}`) } : undefined, body: <RobotTests ran={ran} stale={stale} busy={busy} tried={tried} often={often} blind={robot.kind === "drone" ? "drone" : robot.kind === "wheels" && robot.job.kind === "spots" && !robot.eyes.some((eye) => eye.sees !== "nothing") ? "wheels" : ""} say={say} onOften={() => { setTried((now) => now && now.left > 0 ? { ...now, left: 0, stopped: true } : now); runner.current?.often(cleanRobot(robot) ?? robot, code.programs); }} onTake={(next) => { edit((now) => ({ ...next, id: now.id, name: now.name })); start({ ...next, id: robot.id, name: robot.name }); }} onOpen={goTo} /> },
            { id: "file", label: t("work.tab.file"), body: files },
          ]} />
      )}
      {!robot && files}
    </div>
  );
}

function Files({ robot, saved, onOpen, children }: { robot: Robot | null; saved: Robot | null; onOpen: (robot: Robot | null) => void; children: React.ReactNode }) {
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
      return robots.list(deviceShelf());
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
    <section className="panel build-files" aria-labelledby="robot-files-title">
      <h2 id="robot-files-title">{t("build.files")}</h2>
      <div className="build-row">
        {robot && <button type="button" className="button button-secondary" onClick={() => onOpen(null)}>{t("build.files.new")}</button>}
        {robot && <button type="button" className="button button-secondary" onClick={() => download(fileName(robot.name, FILE_END), toFile(robot), "application/json")}>{t("build.files.download")}</button>}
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
              <button type="button" className="button button-secondary" disabled={item.id === robot?.id} onClick={() => { const found = robots.load(deviceShelf(), item.id); if (found) onOpen(found); else setProblem(true); }}>{t("build.files.open", { name: item.name })}{item.id === robot?.id ? ` (${t("build.files.now")})` : ""}</button>
              {item.id !== robot?.id && (
                <button type="button" className="button button-secondary" aria-label={sure === item.id ? `${t("build.files.confirm")}: ${item.name}` : t("build.files.delete", { name: item.name })} onBlur={() => setSure("")} onClick={() => {
                  if (sure !== item.id) return setSure(item.id);
                  robots.remove(deviceShelf(), item.id);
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
