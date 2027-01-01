"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { download, fileName } from "@/lib/download";
import { better } from "@/lib/machine/better";
import { cleanMachine, emptyMachine, newId } from "@/lib/machine/doc";
import { exampleOf, EXAMPLES } from "@/lib/machine/examples";
import { clear, motorFrom, peek, type Sent } from "@/lib/machine/hand";
import { runMachine } from "@/lib/machine/run";
import { fromFile, MACHINE_KEY, MACHINE_OPEN_KEY, machines, toFile } from "@/lib/machine/store";
import type { Machine, MachineTest } from "@/lib/machine/types";
import { makeSay } from "@/lib/motion/format";
import { startTester, type Tester } from "@/lib/motion/live";
import type { Design } from "@/lib/motion/types";
import { decodeShare, readShareHash, type SharePayload } from "@/lib/share";
import { change, deviceShelf, printOf, redo, startHistory, undo, type History, type SaveResult } from "@/lib/shelf";
import { insideOf, replaced } from "@/lib/replaced";
import { useT } from "../LocaleProvider";
import { useArrival } from "../useArrival";
import Workspace, { reveal, WorkBar } from "../Workspace";
import { useMeanwhile } from "../useMeanwhile";
import ShareButton from "../ShareButton";
import MachineTests from "./MachineTests";
import Panels from "./Panels";
import Picture from "./Picture";
import StartForm from "./StartForm";

const FILE_END = ".machine.json";
interface Notice { key: string; bad?: boolean }
export type Edit = (make: (machine: Machine) => Machine, tag?: string) => void;
interface Opening { machine: Machine | null; notice: Notice | null; motor?: Design }

/** What a link in the address holds. The link is taken once: afterwards the machine is the reader's own. */
function linked(): Machine | null | undefined {
  const link = readShareHash(window.location.hash);
  if (link === null) return undefined;
  const payload = decodeShare(link)?.payload;
  return payload?.kind === "machine" ? { ...payload.machine, id: newId() } : null;
}
/** A new machine round what another page sent. */
function madeFor(sent: Sent, untitled: string): Opening {
  if ("mix" in sent) {
    const base = emptyMachine(sent.mix.name, "flows");
    return { machine: { ...base, flow: { ...base.flow, fluid: "mix", mix: sent.mix } }, notice: { key: "machine.opened.mix" } };
  }
  const base = emptyMachine(sent.motor.name || untitled, "moves");
  return { machine: { ...base, source: { ...base.source, kind: "motor" } }, notice: { key: "machine.opened.motor" }, motor: sent.motor };
}
function open(untitled: string): Opening {
  try {
    const link = linked();
    if (link !== undefined) return { machine: link, notice: link ? { key: "machine.opened.link" } : { key: "machine.opened.badLink", bad: true } };
    const sent = peek(deviceShelf());
    if (sent) return madeFor(sent, untitled);
    const last = deviceShelf().getItem(MACHINE_OPEN_KEY);
    return { machine: last ? machines.load(deviceShelf(), last) : null, notice: null };
  } catch {
    return { machine: null, notice: null };
  }
}
function safeSave(machine: Machine): SaveResult {
  try {
    return machines.save(deviceShelf(), machine, Date.now());
  } catch {
    return "blocked";
  }
}

const TONE = { pass: "good", warn: "warn", unknown: "warn", fail: "bad" } as const;

export default function MachineDesk() {
  const { locale, t } = useT();
  const [opening] = useState(() => open(t("machine.untitled")));
  const [history, setHistory] = useState<History<Machine> | null>(() => opening.machine && startHistory(opening.machine));
  const machine = history?.now ?? null;
  const [notice, setNotice] = useState<Notice | null>(opening.notice);
  const [test, setTest] = useState<MachineTest>("job");
  const [group, setGroup] = useState("work");
  const [motor, setMotor] = useState<"" | "busy" | "bad">("");
  const [saved, setSaved] = useState<{ machine: Machine | null; how: SaveResult }>({ machine: opening.notice ? null : opening.machine, how: "saved" });
  const [theirs, setTheirs] = useState<Machine | null>(null);
  const [waiting, setWaiting] = useState<{ machine: Machine | null; why: SaveResult } | null>(null);
  const say = useMemo(() => makeSay(t, locale === "es" ? "es" : "en-US"), [t, locale]);
  const edit: Edit = useCallback((make, tag = "") => setHistory((now) => { if (!now) return now; const next = make(now.now); return next === now.now ? now : change(now, next, tag, Date.now()); }), []);

  const show = useCallback((next: Machine | null) => {
    setWaiting(null);
    setTheirs(null);
    setTest("job");
    setGroup("work");
    setMotor("");
    setHistory(next && startHistory(next));
    if (!next) try { deviceShelf().removeItem(MACHINE_OPEN_KEY); } catch { /* Nothing was remembered then. */ }
  }, []);
  /** Nothing made is ever dropped: the present machine is saved first, and if that fails the reader decides. Null goes to the first screen. */
  const openMachine = useCallback((next: Machine | null) => {
    const how = !machine || (saved.machine === machine && saved.how === "saved") ? "saved" : safeSave(machine);
    if (machine) setSaved({ machine, how });
    if (how === "saved") show(next);
    else setWaiting({ machine: next, why: how });
  }, [machine, saved, show]);

  const latest = useRef({ machine, saved: saved.machine, openMachine });
  useEffect(() => { latest.current = { machine, saved: saved.machine, openMachine }; }, [machine, saved, openMachine]);

  // A motor is worked out by the Motors page's own tester, beside the page, and only when one is chosen.
  const tester = useRef<Tester | null>(null);
  const askedFor = useRef("");
  const fresh = useRef(true);
  const takeMotor = useCallback((design: Design, into?: string) => {
    const bad = () => setMotor("bad");
    try {
      tester.current ??= startTester({
        report: (from, _, report) => {
          const found = motorFrom(from.name, report);
          setMotor(found ? "" : "bad");
          // Another machine may be open by now.
          if (found && latest.current.machine?.id === askedFor.current) edit((now) => ({ ...now, source: { ...now.source, kind: "motor", motor: found } }));
        },
        changes: () => undefined, made: () => undefined, fault: bad,
      });
      askedFor.current = into ?? latest.current.machine?.id ?? "";
      setMotor("busy");
      tester.current.test(design, "most");
    } catch {
      bad();
    }
  }, [edit]);
  useEffect(() => {
    // The page can still be here from an earlier visit, so something may be sent long after it first opened.
    const sent = peek(deviceShelf());
    clear(deviceShelf());
    const now = fresh.current ? opening : sent ? madeFor(sent, t("machine.untitled")) : null;
    if (!fresh.current && now?.machine) {
      latest.current.openMachine(now.machine);
      setNotice(now.notice);
    }
    fresh.current = false;
    if (now?.motor) queueMicrotask(() => takeMotor(now.motor!, now.machine!.id));
    return () => { tester.current?.stop(); tester.current = null; setMotor((state) => (state === "busy" ? "" : state)); };
  }, [opening, takeMotor, t]);

  const id = machine?.id;
  useEffect(() => {
    if (readShareHash(window.location.hash) !== null) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    // A link opened while this page is already here only changes the address.
    const address = () => {
      const link = linked();
      if (link === undefined) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setNotice(link ? { key: "machine.opened.link" } : { key: "machine.opened.badLink", bad: true });
      if (link) latest.current.openMachine(link);
    };
    const other = (event: StorageEvent) => { if (id && event.key === MACHINE_KEY) setTheirs(machines.inText(event.newValue, id)); };
    window.addEventListener("hashchange", address);
    window.addEventListener("storage", other);
    return () => {
      window.removeEventListener("hashchange", address);
      window.removeEventListener("storage", other);
    };
  }, [id]);
  useEffect(() => {
    if (!machine || saved.machine === machine) return;
    const timer = window.setTimeout(() => setSaved({ machine, how: safeSave(machine) }), 400);
    return () => window.clearTimeout(timer);
  }, [machine, saved]);
  // Closing the page, or going to another tool, inside that moment must not lose the last change.
  useEffect(() => {
    const leave = () => { const last = latest.current; if (last.machine && last.saved !== last.machine) setSaved({ machine: last.machine, how: safeSave(last.machine) }); };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  useMeanwhile(machine?.id, (key) => machines.load(deviceShelf(), key), setTheirs);

  const otherVersion = useMemo(() => (theirs && machine && JSON.stringify(theirs) !== JSON.stringify(cleanMachine(machine)) ? theirs : null), [theirs, machine]);
  const share = useCallback((): SharePayload => ({ v: 1, kind: "machine", machine: latest.current.machine ?? emptyMachine("", "moves") }), []);
  const found = useMemo(() => {
    if (!machine) return null;
    try {
      return { answer: runMachine(machine, test), fault: "" };
    } catch (error) {
      return { answer: null, fault: String(error) };
    }
  }, [machine, test]);
  // Trying changes takes longer, so it waits until the typing stops.
  const settled = useDeferredValue(machine);
  const tried = useMemo(() => {
    try {
      return { machine: settled, test, list: settled ? better(settled, test) : [], fault: "" };
    } catch (error) {
      return { machine: settled, test, list: [], fault: String(error) };
    }
  }, [settled, test]);

  const openReady = (made: Machine) => { if (!machine || printOf(machine) !== printOf(made)) openMachine(machines.twin(deviceShelf(), made, machine?.id) ?? made); };
  useArrival(({ start, open: id }) => {
    const example = EXAMPLES.find((item) => item.id === start);
    const kept = id ? machines.load(deviceShelf(), id) : null;
    if (start === "new") { if (machine) openMachine(null); }
    else if (example) openReady(exampleOf(example, t(`machine.example.${example.id}`)));
    else if (kept && kept.id !== machine?.id) openMachine(kept);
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
      {waiting && machine && (
        <div className="share-banner share-banner-invalid" role="alert">
          <div className="share-banner-copy"><p>{t("build.leave", { name: machine.name })} {t(`build.save.${waiting.why}`)}</p></div>
          <button type="button" className="button button-primary share-banner-action" onClick={() => { download(fileName(machine.name, FILE_END), toFile(machine), "application/json"); show(waiting.machine); }}>{t("build.leave.download")}</button>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => show(waiting.machine)}>{t("build.leave.anyway")}</button>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => setWaiting(null)}>{t("build.leave.stay")}</button>
        </div>
      )}
      {(found?.fault || tried.fault) && <p className="build-problem build-problem-box" role="alert">{t("machine.fault", { detail: found?.fault || tried.fault })}</p>}
    </>
  );
  const files = (
    <>
      <Files machine={machine} saved={saved.machine} onOpen={openMachine}>{machine && <ShareButton build={share} label={t("build.share")} />}</Files>
      <p className="build-hint">{t("machine.safety")}</p>
    </>
  );

  return (
    <div className="build motion machine">
      {!machine && notes}
      {!machine ? <StartForm onNew={(kind) => openMachine(emptyMachine(t("machine.untitled"), kind))} onExample={(item) => openReady(exampleOf(item, t(`machine.example.${item.id}`)))} /> : (
        <Workspace stageLabel={t("machine.title")} notes={notes}
          bar={
            <WorkBar id="machine-name" label={t("machine.name")} name={machine.name} max={80} onName={(name) => edit((now) => ({ ...now, name }), "name")} back={Boolean(history?.past.length)} forth={Boolean(history?.future.length)} onBack={() => setHistory((now) => now && undo(now))} onForth={() => setHistory((now) => now && redo(now))}
              saved={saved.machine !== machine ? t("build.saving") : saved.how === "saved" ? t("build.saved") : t(`build.save.${saved.how}`)} bad={saved.how !== "saved"} />
          }
          stage={
            <>
              <Picture key={machine.id} machine={machine} say={say} answer={found?.answer ?? null} onOpen={(next) => { setGroup(next); reveal(`machine-${next}`); }} />
            </>
          }
          tabs={[
            { id: "settings", label: t("work.tab.settings"), body: <Panels machine={machine} edit={edit} open={group} onOpen={setGroup} motor={motor} onMotor={takeMotor} /> },
            ...(found?.answer ? [{ id: "test", label: t("machine.test.title"), about: `${t("machine.test.title")}: ${t(`machine.test.${test}`)}`, mark: { tone: TONE[found.answer.verdict], words: t(found.answer.verdict === "warn" ? "machine.verdict.warn" : `build.test.verdict.${found.answer.verdict}`) }, body: <MachineTests machine={machine} test={test} onTest={setTest} answer={found.answer} changes={tried.machine === machine && tried.test === test ? tried.list : null} say={say} onChange={(next) => edit((now) => ({ ...(cleanMachine(next) ?? next), id: now.id, name: now.name }))} /> }] : []),
            { id: "file", label: t("work.tab.file"), body: files },
          ]} />
      )}
      {!machine && files}
    </div>
  );
}

function Files({ machine, saved, onOpen, children }: { machine: Machine | null; saved: Machine | null; onOpen: (machine: Machine | null) => void; children: React.ReactNode }) {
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
      return machines.list(deviceShelf());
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
    <section className="panel build-files" aria-labelledby="machine-files-title">
      <h2 id="machine-files-title">{t("build.files")}</h2>
      <div className="build-row">
        {machine && <button type="button" className="button button-secondary" onClick={() => onOpen(null)}>{t("build.files.new")}</button>}
        {machine && <button type="button" className="button button-secondary" onClick={() => download(fileName(machine.name, FILE_END), toFile(machine), "application/json")}>{t("build.files.download")}</button>}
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
              <button type="button" className="button button-secondary" disabled={item.id === machine?.id} onClick={() => { const found = machines.load(deviceShelf(), item.id); if (found) onOpen(found); else setProblem(true); }}>{t("build.files.open", { name: item.name })}{item.id === machine?.id ? ` (${t("build.files.now")})` : ""}</button>
              {item.id !== machine?.id && (
                <button type="button" className="button button-secondary" aria-label={sure === item.id ? `${t("build.files.confirm")}: ${item.name}` : t("build.files.delete", { name: item.name })} onBlur={() => setSure("")} onClick={() => {
                  if (sure !== item.id) return setSure(item.id);
                  machines.remove(deviceShelf(), item.id);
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
