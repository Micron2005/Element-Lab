"use client";

import { useImperativeHandle, useRef, type KeyboardEvent, type Ref } from "react";
import { useT } from "../LocaleProvider";

export interface EditorHandle {
  /** Puts the cursor at a line, counted from 1. */
  goTo: (line: number, column?: number) => void;
}
export type LineMark = "bad" | "mild" | "here";
/** The height of a line, the same as in the style sheet. */
const ROW = 22;

/** A plain text box, so that typing, selecting and screen readers work as everywhere, with line numbers beside it. */
export default function CodeEditor({ value, marks, label, hint, ref, python = false, onChange, onRun }: { value: string; marks: ReadonlyMap<number, LineMark>; label: string; hint: string; ref: Ref<EditorHandle>; /** Python moves text in by 4, after a line that ends in a colon. */ python?: boolean; onChange: (value: string) => void; onRun: () => void }) {
  const { t } = useT();
  const box = useRef<HTMLTextAreaElement>(null);
  const side = useRef<HTMLDivElement>(null);
  // After Escape, Tab leaves the box as it does everywhere else.
  const leaving = useRef(false);
  const deep = python ? 4 : 2;
  const lines = value.split("\n").length;
  const follow = () => { if (box.current && side.current) side.current.style.transform = `translateY(${-box.current.scrollTop}px)`; };

  useImperativeHandle(ref, () => ({
    goTo: (line, column = 1) => {
      const area = box.current;
      if (!area) return;
      const rows = area.value.split("\n");
      const at = rows.slice(0, line - 1).reduce((sum, row) => sum + row.length + 1, 0) + Math.min(Math.max(0, column - 1), rows[line - 1]?.length ?? 0);
      area.focus();
      area.setSelectionRange(at, at);
      area.scrollTop = Math.max(0, (line - 4) * ROW);
      follow();
    },
  }), []);

  /** Types for the person, so that undo in the box still works. */
  function put(text: string) {
    const area = box.current!;
    if (document.execCommand("insertText", false, text)) return;
    area.setRangeText(text, area.selectionStart, area.selectionEnd, "end");
    onChange(area.value);
  }
  function indent(area: HTMLTextAreaElement, back: boolean) {
    const [from, to] = [area.selectionStart, area.selectionEnd];
    const start = area.value.lastIndexOf("\n", from - 1) + 1;
    if (from === to && !back) return put(" ".repeat(python ? deep - ((from - start) % deep) : deep));
    const end = area.value.indexOf("\n", to > from ? to - 1 : to);
    const old = area.value.slice(start, end < 0 ? undefined : end);
    const next = old.split("\n").map((row) => (back ? row.replace(python ? /^( {1,4}|\t)/ : /^( {1,2}|\t)/, "") : row && `${" ".repeat(deep)}${row}`)).join("\n");
    if (next === old) return;
    area.setSelectionRange(start, start + old.length);
    put(next);
    if (from === to) area.setSelectionRange(Math.max(start, from - (old.length - next.length)), Math.max(start, from - (old.length - next.length)));
    else area.setSelectionRange(start, start + next.length);
  }
  function key(event: KeyboardEvent<HTMLTextAreaElement>) {
    const area = event.currentTarget;
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") { leaving.current = true; return; }
    if (event.key === "Tab" && !leaving.current && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      indent(area, event.shiftKey);
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      onRun();
    } else if (event.key === "Enter" && !event.shiftKey) {
      // The next line starts where this one does, and further in after a { or, in Python, a colon.
      event.preventDefault();
      const before = area.value.slice(0, area.selectionStart);
      const row = before.slice(before.lastIndexOf("\n") + 1);
      put(`\n${/^\s*/.exec(row)![0]}${(python ? /:\s*(?:#.*)?$/ : /\{\s*$/).test(row) ? " ".repeat(deep) : ""}`);
    } else if (python && event.key === "Backspace" && area.selectionStart === area.selectionEnd) {
      // Back out a whole step at once, as the lines have to match exactly.
      const before = area.value.slice(0, area.selectionStart);
      const row = before.slice(before.lastIndexOf("\n") + 1);
      if (!/^ +$/.test(row)) return;
      event.preventDefault();
      area.setSelectionRange(area.selectionStart - (((row.length - 1) % deep) + 1), area.selectionStart);
      put("");
    } else if (!python && event.key === "}") {
      const before = area.value.slice(0, area.selectionStart);
      const row = before.slice(before.lastIndexOf("\n") + 1);
      if (area.selectionStart === area.selectionEnd && row && !row.trim() && row.length >= 2) {
        event.preventDefault();
        area.setSelectionRange(area.selectionStart - 2, area.selectionStart);
        put("}");
      }
    }
    if (event.key !== "Shift") leaving.current = false;
  }
  return (
    <div className="code-editor">
      <div className="code-side" aria-hidden="true"><div ref={side}>{Array.from({ length: lines }, (_, k) => <span key={k} className={marks.has(k + 1) ? `is-${marks.get(k + 1)}` : undefined}>{k + 1}</span>)}</div></div>
      <textarea ref={box} value={value} aria-label={label} aria-describedby={hint} aria-invalid={[...marks.values()].includes("bad") || undefined} wrap="off" spellCheck={false} autoCapitalize="none" autoCorrect="off" autoComplete="off" placeholder={t(python ? "code.placeholder.py" : "code.placeholder")}
        onChange={(event) => onChange(event.target.value)} onKeyDown={key} onScroll={follow} onFocus={() => { leaving.current = false; }} />
    </div>
  );
}
