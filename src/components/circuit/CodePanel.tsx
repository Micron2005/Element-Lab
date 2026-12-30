"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { nice } from "@/lib/build/format";
import { cleanCode, LIMITS, patch } from "@/lib/circuit/clean";
import { showAmount } from "@/lib/circuit/format";
import { runsCode } from "@/lib/circuit/graph";
import type { BoardNow } from "@/lib/circuit/live";
import type { Circuit, CircuitPart } from "@/lib/circuit/types";
import { example, EXAMPLES, type ExampleId } from "@/lib/code/examples";
import { langOf } from "@/lib/code/boards";
import { FLASH_BYTES, isPython, RAM_BYTES } from "@/lib/code/program";
import type { Mistake } from "@/lib/code/sketch";
import { TOOLS_AT, TOOLS_BYTES } from "@/lib/code/tools";
import { download, fileName } from "@/lib/download";
import { driverFile, filesFor, packagesFor } from "@/lib/python/copies";
import { Choice } from "../build/fields";
import { useT } from "../LocaleProvider";
import CodeEditor, { type EditorHandle, type LineMark } from "./CodeEditor";
import type { Edit } from "./PartPanel";
import type { Code } from "./useCode";
import { useReading, type Readings } from "./useLive";

interface Props {
  circuit: Circuit;
  names: Map<string, string>;
  readings: Readings;
  code: Code;
  going: boolean;
  edit: Edit;
  onGoing: (going: boolean) => void;
  onStep: (part: string) => void;
  onType: (part: string, text: string) => void;
  onClear: (part: string) => void;
}

/** The code of a board: writing it, putting it on the board, and what it says back. */
export default function CodePanel(props: Props & { chosen: string | null }) {
  const { t } = useT();
  const boards = props.circuit.parts.filter(runsCode);
  const [picked, setPicked] = useState("");
  const [wasChosen, setWasChosen] = useState(props.chosen);
  // Choosing a board on the desk also opens its code.
  if (wasChosen !== props.chosen) {
    setWasChosen(props.chosen);
    if (boards.some((part) => part.id === props.chosen)) setPicked(props.chosen!);
  }
  const part = boards.find((item) => item.id === picked) ?? boards[0];
  if (!part) return null;
  return (
    <section className="panel code-panel" id="circuit-code" aria-labelledby="circuit-code-title">
      <h2 id="circuit-code-title">{t("code.title", { board: props.names.get(part.id) ?? "" })}</h2>
      {boards.length > 1 && <Choice label={t("code.board")} value={part.id} options={boards.map((item) => ({ value: item.id, label: props.names.get(item.id) ?? "" }))} onChange={setPicked} />}
      <OneBoard key={part.id} {...props} part={part} />
    </section>
  );
}

function OneBoard({ circuit, names, readings, code, going, edit, onGoing, onStep, onType, onClear, part }: Props & { part: CircuitPart }) {
  const { locale, t } = useT();
  const id = useId();
  const editor = useRef<EditorHandle>(null);
  const [bad, setBad] = useState<"bad" | "long" | null>(null);
  const text = part.code ?? "";
  const python = langOf(part.kind) === "python";
  const write = (next: string, tag = `${part.id}:code`) => {
    // Cutting it off would leave a program that is broken for no reason anyone can see.
    setBad(next.length > LIMITS.code ? "long" : null);
    if (next.length > LIMITS.code) return;
    edit((now) => patch(now, part.id, (item) => ({ ...item, code: cleanCode(next) ?? "" })), tag);
  };
  const loaded = code.loaded.get(part.id);
  const answer = code.answers.get(part.id);
  const same = answer?.code === text;
  const busy = code.waiting.includes(part.id);
  const queued = busy && code.waiting[0] !== part.id;
  // While it stands still, the line it is at. Only when that is the code on the board.
  const line = useReading(readings, (now) => (going || loaded !== text ? 0 : now.boards[part.id]?.line ?? 0));
  const marks = useMemo(() => {
    const map = new Map<number, LineMark>();
    if (line > 0) map.set(line, "here");
    if (answer && same) for (const item of answer.mistakes) if (item.line && map.get(item.line) !== "bad") map.set(item.line, item.mild ? "mild" : "bad");
    return map;
  }, [answer, same, line]);
  const upload = () => { if (text.trim() && !busy) code.upload(part); };
  async function openFile(file: File | undefined) {
    if (!file) return;
    const found = file.size > 1_000_000 ? "x".repeat(LIMITS.code + 1) : await file.text().catch(() => "");
    if (found.trim()) write(found, "");
    else setBad("bad");
  }
  const files = useMemo(() => (python ? filesFor(text) : []), [python, text]);
  const packages = python ? packagesFor(text, part.kind) : [];
  const hard = answer?.mistakes.filter((item) => !item.mild).length ?? 0;
  return (
    <>
      <div className="code-row">
        <Choice label={t("code.examples")} value="" onChange={(next) => { if (next) write(example(next as ExampleId, locale, part.kind), ""); }}>
          <option value="">{t("code.examples.pick")}</option>
          {EXAMPLES.map((item) => <option key={item} value={item}>{t(`code.example.${item}`)}</option>)}
        </Choice>
        <button type="button" className="button button-secondary" disabled={!text.trim()} onClick={() => download(fileName(python ? "main" : circuit.name, python ? ".py" : ".ino"), text, "text/plain")}>{t(python ? "code.download.py" : "code.download")}</button>
        <label className="button button-secondary build-upload"><input type="file" accept={python ? ".py,.txt,text/plain" : ".ino,.cpp,.txt,text/plain"} onChange={(event) => { void openFile(event.target.files?.[0]); event.target.value = ""; }} />{t("code.open")}</label>
      </div>
      {bad && <p className="build-problem" role="alert">{t(`code.open.${bad}`, { most: nice(LIMITS.code, locale) })}</p>}
      <CodeEditor ref={editor} value={text} marks={marks} label={t("code.label", { board: names.get(part.id) ?? "" })} hint={`${id}-keys`} onChange={(next) => write(next)} onRun={upload} python={python} />
      <p className="build-hint" id={`${id}-keys`}>{t("code.keys")}</p>
      <div className="code-row">
        {busy ? <button type="button" className="button button-primary" onClick={() => code.cancel(part.id)}>{t("code.stop")}</button> : <button type="button" className="button button-primary" disabled={!text.trim()} onClick={upload}>{t("code.upload")}</button>}
        <button type="button" className="button button-secondary" disabled={loaded === undefined} onClick={() => onGoing(!going)}>{t(going ? "circuit.run.pause" : "circuit.run.go")}</button>
        <button type="button" className="button button-secondary" disabled={loaded === undefined} onClick={() => { onGoing(false); onStep(part.id); }}>{t("code.step")}</button>
      </div>

      <div className={`code-answer${same || busy ? "" : " is-old"}`}>
        <div aria-live="polite">
          {queued ? <p className="circuit-state">{t("code.queued")}</p> : busy ? <p className="circuit-state">{code.got === null ? t("code.busy") : t("code.getting", { now: nice(code.got / 1e6, locale), all: nice(TOOLS_BYTES / 1e6, locale) })}</p>
            : answer?.fault ? <p className="circuit-state is-bad">{t("code.fault", { detail: answer.fault })}</p>
              : answer?.program ? <p className="circuit-state">{isPython(answer.program) ? t("code.done.py") : t("code.done", { flash: nice(answer.program.flash.length, locale), flashMost: nice(FLASH_BYTES, locale), ram: nice(answer.program.ram, locale), ramMost: nice(RAM_BYTES, locale) })}</p>
                : hard ? <p className="circuit-state is-bad">{t(hard === 1 ? "code.wrong.one" : "code.wrong", { count: hard })}</p>
                  : !answer && loaded === undefined ? <p className="build-hint">{t("code.notYet")}</p> : null}
        </div>
        {!busy && answer && answer.mistakes.length > 0 && (
          <ul className="code-mistakes">
            {answer.mistakes.map((item, k) => (
              <li key={k} className={item.mild ? "is-warn" : "is-fail"}>
                <span>{item.line > 0 && <strong>{t("code.atLine", { line: item.line })} </strong>}{wordsFor(item, t)}</span>
                {item.line > 0 && <button type="button" className="button button-secondary" aria-label={t("code.show.line", { line: item.line })} onClick={() => editor.current?.goTo(item.line, item.column)}>{t("code.show")}</button>}
              </li>
            ))}
          </ul>
        )}
        {!busy && answer && answer.said.trim() && answer.mistakes.length > 0 && <details className="circuit-more"><summary>{t(python ? "code.said.py" : "code.said")}</summary><pre className="code-said" tabIndex={0}>{answer.said.trim().slice(0, 6000)}</pre></details>}
      </div>
      {loaded !== undefined && loaded !== text && !busy && <p className="circuit-state">{t("code.changed")}</p>}
      {loaded !== undefined && <Doing part={part} readings={readings} going={going} />}
      <Messages part={part} readings={readings} ready={loaded !== undefined} python={python} onType={onType} onClear={onClear} />
      {python && files.length > 0 && (
        <div className="code-files">
          <p>{t("code.files")}</p>
          <div className="code-row">{files.map((name) => <button key={name} type="button" className="button button-secondary" onClick={() => { void driverFile(name).then((text) => download(`${name}.py`, text, "text/plain")); }}>{t("code.files.save", { name: `${name}.py` })}</button>)}</div>
        </div>
      )}
      {packages.length > 0 && <p className="build-hint">{t("code.packages", { name: packages.join(", ") })}</p>}
      <p className="build-hint">{python ? <>{t("code.real.py")} <a href={`${TOOLS_AT}LIBRARIES.txt`} className="code-licences" target="_blank" rel="noreferrer">{t("code.source")}</a></> : <>{t("code.real")} <a href={`${TOOLS_AT}LICENSES.txt`} className="code-licences" target="_blank" rel="noreferrer">{t("code.source")}</a></>}</p>
    </>
  );
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;
/** These say something else when there is no better word to name. */
const ALONE = new Set(["py.name", "py.sign", "py.closing"]);
export const wordsFor = (item: Mistake, t: Translate) => t(`code.mistake.${item.id}${ALONE.has(item.id) && !item.better ? "Alone" : ""}`, { name: item.name ?? "", better: item.better ?? "", raw: item.raw.replace(/^\S+: /, "").slice(0, 200) });

/** Where it is now, and anything that went wrong while it ran. */
function Doing({ part, readings, going }: { part: CircuitPart; readings: Readings; going: boolean }) {
  const { locale, t } = useT();
  const line = useReading(readings, (now) => now.boards[part.id]?.line ?? 0);
  // Only told once it stays somewhere, or the number would change too fast to read.
  const long = useReading(readings, (now) => { const board = now.boards[part.id]; const s = !board || board.fault?.stopped || board.absent || board.ended ? 0 : board.stuckFor; return s < 2 ? 0 : Math.floor(s); });
  const wrong = useReading(readings, (now) => { const board = now.boards[part.id]; return !board ? "" : [board.dips ? "dips" : "", board.full ? "full" : board.crashed ? "crashed" : "", board.lost ? "lost" : ""].filter(Boolean).join(" "); });
  const fault = useReading(readings, (now) => { const found = now.boards[part.id]?.fault; return found ? JSON.stringify(found) : ""; });
  const absent = useReading(readings, (now) => { const found = now.boards[part.id]?.absent; return found ? JSON.stringify(found) : ""; });
  const ended = useReading(readings, (now) => now.boards[part.id]?.ended ?? false);
  const strapped = useReading(readings, (now) => now.boards[part.id]?.strapped ?? false);
  const [bad, lacks] = [fault && (JSON.parse(fault) as NonNullable<BoardNow["fault"]>), absent && (JSON.parse(absent) as NonNullable<BoardNow["absent"]>)];
  return (
    <>
      {going ? long > 0 && line > 0 && <p className="build-hint">{t("code.waiting", { line, time: showAmount(long, "s", locale) })}</p> : line > 0 && <p className="circuit-state">{t("code.here", { line })}</p>}
      {ended && <p className="build-hint">{t("code.ended")}</p>}
      <div role="alert">
        {bad && <p className="circuit-state is-bad">{t(bad.stopped ? "code.live.fault" : "code.live.faultBetween", { line: bad.line, words: bad.words })}</p>}
        {lacks && <p className="circuit-state is-bad">{t(lacks.needs ? "code.live.absentNeeds" : "code.live.absent", { what: lacks.what, line: lacks.line })}</p>}
        {strapped && <p className="circuit-state is-bad">{t("code.live.strapped")}</p>}
        {wrong.split(" ").filter(Boolean).map((item) => <p key={item} className="circuit-state is-bad">{t(`code.live.${item}`)}</p>)}
      </div>
    </>
  );
}

/** What the program prints, and a line to send something back. */
function Messages({ part, readings, ready, python, onType, onClear }: { part: CircuitPart; readings: Readings; ready: boolean; python: boolean; onType: (part: string, text: string) => void; onClear: (part: string) => void }) {
  const { locale, t } = useT();
  const id = useId();
  const text = useReading(readings, (now) => now.sent[part.id] ?? "");
  const baud = useReading(readings, (now) => now.boards[part.id]?.baud ?? 0);
  const [line, setLine] = useState("");
  const box = useRef<HTMLPreElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => { if (atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [text]);
  const send = (event: FormEvent) => {
    event.preventDefault();
    onType(part.id, `${line}\n`);
    setLine("");
  };
  return (
    <div className="code-messages">
      <h3 id={`${id}-title`}>{t("code.messages")}</h3>
      <pre ref={box} role="log" aria-labelledby={`${id}-title`} tabIndex={0} onScroll={(event) => { const { scrollTop, scrollHeight, clientHeight } = event.currentTarget; atEnd.current = scrollHeight - scrollTop - clientHeight < 24; }}>{text || <span>{t(`code.messages.${ready ? "none" : "before"}${python ? ".py" : ""}`)}</span>}</pre>
      <form className="code-row" onSubmit={send}>
        <div className="build-field code-send">
          <label htmlFor={`${id}-send`}>{t("code.send.label")}</label>
          <input id={`${id}-send`} className="input" value={line} maxLength={200} autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={!ready} onChange={(event) => setLine(event.target.value)} />
        </div>
        <button type="submit" className="button button-secondary" disabled={!ready}>{t("code.send")}</button>
        <button type="button" className="button button-secondary" disabled={!text} onClick={() => onClear(part.id)}>{t("code.clear")}</button>
      </form>
      {baud > 0 && !python && <p className="build-hint">{t("code.baud", { baud: nice(Math.round(baud / 100) * 100, locale) })}</p>}
    </div>
  );
}
