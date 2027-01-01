"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useT } from "./LocaleProvider";
import { isCalm } from "./useReducedMotion";
import "./workspace.css";

export interface WorkTab {
  id: string;
  label: string;
  body: ReactNode;
  /** What a test says, as a dot on its tab: in colour, and in words for a screen reader. */
  mark?: { tone: "good" | "warn" | "bad"; words: string };
  /** What is being tested. With it the answer also stands under the picture, where a press opens this tab. */
  about?: string;
  /** Code and tables want more room beside the picture. */
  wide?: boolean;
}

/** Opens the tab that something is on. Whether there was one to open. */
export function uncover(node: HTMLElement | null | undefined): boolean {
  const panel = node?.closest<HTMLElement>(".workspace-panel");
  const tab = panel?.hidden && document.getElementById(panel.getAttribute("aria-labelledby") ?? "");
  if (tab) tab.click();
  return Boolean(tab);
}

/** Brings something in a workspace into sight: opens the tab it is on first, if that is not the open one. `focus` finds what inside it to go to; without `go` the tab is opened and nothing moves. */
export function reveal(id: string, focus?: string, go = true): void {
  // What is asked for may only be drawn after the press that asked for it.
  window.setTimeout(() => {
    const show = () => {
      const node = document.getElementById(id);
      node?.scrollIntoView({ block: "nearest", behavior: isCalm() ? "auto" : "smooth" });
      if (focus) node?.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
    };
    const opened = uncover(document.getElementById(id));
    if (!go) return;
    if (opened) window.setTimeout(show);
    else show();
  });
}

/** The tabs of something: which one is open, moving between them with the arrow keys, and the strip and the panels to draw. Every panel stays as it was left. */
function useTabs(tabs: readonly WorkTab[], start: string | undefined, onChosen?: (id: string) => void) {
  const { t } = useT();
  const base = useId();
  const [tab, setTab] = useState(start ?? tabs[0].id);
  const now = tabs.find((item) => item.id === tab) ?? tabs[0];
  const choose = (id: string) => { setTab(id); onChosen?.(id); };
  const key = (event: KeyboardEvent<HTMLButtonElement>) => {
    const at = tabs.indexOf(now);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    setTab(next.id);
    document.getElementById(`${base}-${next.id}`)?.focus();
  };
  const strip = (
    <div className="workspace-tabs" role="tablist" aria-label={t("work.tabs")}>
      {tabs.map((item) => (
        <button key={item.id} type="button" role="tab" id={`${base}-${item.id}`} aria-selected={item === now} aria-controls={`${base}-${item.id}-panel`} tabIndex={item === now ? 0 : -1} onClick={() => choose(item.id)} onKeyDown={key}>
          {item.label}
          {item.mark && <span className={`workspace-mark is-${item.mark.tone}`}><span className="sr-only">: {item.mark.words}</span></span>}
        </button>
      ))}
    </div>
  );
  const panels = tabs.map((item) => <div key={item.id} role="tabpanel" id={`${base}-${item.id}-panel`} aria-labelledby={`${base}-${item.id}`} className="workspace-panel" hidden={item !== now}>{item.body}</div>);
  return { base, now, choose, strip, panels };
}

/** A page that would be very long, one part at a time. */
export function PageTabs({ tabs, start }: { tabs: readonly WorkTab[]; start?: string }) {
  const { strip, panels } = useTabs(tabs, start);
  return <div className="page-tabs">{strip}{panels}</div>;
}

/** Where the tabs lie under the picture, as on a phone (the same line as in workspace.css). */
const STACKED = "(max-width: 999px), (max-height: 559px)";

/**
 * On a phone a tab that was pressed near the foot of the screen changed nothing that could be seen: what it opens lies further down (U3).
 * So the page moves up until the tabs are under the bar for an answer, and no lower than four tenths of the screen for settings, where the
 * picture they change stays in sight.
 */
function bringUp(side: HTMLElement | null, answer: boolean) {
  if (!side || !window.matchMedia(STACKED).matches) return;
  const bar = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 60;
  const top = side.getBoundingClientRect().top;
  const want = answer || top < bar ? bar : Math.max(bar, window.innerHeight * 0.4);
  if (top > want + 1 || top < bar - 1) window.scrollBy({ top: top - want, behavior: isCalm() ? "auto" : "smooth" });
}

/**
 * Where a design is worked on, the same in every tool: what can be added on the left, the design itself large in the middle,
 * and tabs on the right for its settings, its tests and its file. On a wide screen it fills the window and only the side scrolls;
 * on a phone the design stays at the top and the tabs lie under it.
 */
export default function Workspace({ bar, notes, add, addLabel, stage, stageLabel, tabs, start }: {
  bar: ReactNode; notes?: ReactNode; add?: ReactNode; addLabel?: string; stage: ReactNode; stageLabel: string; tabs: readonly WorkTab[]; start?: string;
}) {
  const { t } = useT();
  const side = useRef<HTMLDivElement>(null);
  const told = tabs.find((item) => item.about);
  const { now, choose, strip, panels } = useTabs(tabs, start, (id) => {
    if (side.current) side.current.scrollTop = 0;
    // What the tab shows is only drawn after this press.
    window.setTimeout(() => bringUp(side.current?.parentElement ?? null, id === told?.id));
  });

  // The page around it makes room: no large heading and no foot, which are for reading pages.
  useEffect(() => {
    document.documentElement.dataset.work = "on";
    return () => { delete document.documentElement.dataset.work; };
  }, []);

  return (
    <div className={`workspace${add ? " has-add" : ""}${now.wide ? " is-wide" : ""}`}>
      <div className="workspace-bar">{bar}</div>
      {notes}
      <div className="workspace-body">
        {add && <section className="workspace-add" aria-label={addLabel}>{add}</section>}
        <section className="workspace-stage" aria-label={stageLabel}>
          {stage}
          {told && (
            <button type="button" className="workspace-verdict" onClick={() => choose(told.id)}>
              <span>{told.about}</span><span role="status">{told.mark ? <span className={`badge badge-${told.mark.tone}`}>{told.mark.words}</span> : t("work.busy")}</span>
            </button>
          )}
        </section>
        <div className="workspace-side">
          {strip}
          <div className="workspace-panels" ref={side}>{panels}</div>
        </div>
      </div>
    </div>
  );
}

/** The name of a design, stepping back and forth, and whether it is kept. The same in the bar of every tool. */
export function WorkBar({ id, label, name, max, onName, back, forth, onBack, onForth, saved, bad, children }: {
  id: string; label: string; name: string; max: number; onName: (name: string) => void; back: boolean; forth: boolean; onBack: () => void; onForth: () => void; saved: string; bad: boolean; children?: ReactNode;
}) {
  const { t } = useT();
  return (
    <>
      <label className="sr-only" htmlFor={id}>{label}</label>
      <input id={id} className="input workspace-name" value={name} maxLength={max} autoComplete="off" onChange={(event) => onName(event.target.value)} />
      {children}
      <span className="workspace-steps">
        <button type="button" className="button button-secondary build-icon" aria-label={t("build.undo")} title={t("build.undo")} disabled={!back} onClick={onBack}><span aria-hidden="true">↶</span></button>
        <button type="button" className="button button-secondary build-icon" aria-label={t("build.redo")} title={t("build.redo")} disabled={!forth} onClick={onForth}><span aria-hidden="true">↷</span></button>
      </span>
      <span className={`workspace-saved${bad ? " is-bad" : ""}`} role="status">{saved}</span>
    </>
  );
}
