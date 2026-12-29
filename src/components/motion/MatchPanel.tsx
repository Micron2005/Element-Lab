"use client";

import { useDeferredValue, useId, useMemo, useState } from "react";
import { readNumber } from "@/lib/build/expr";
import { nice } from "@/lib/build/format";
import { showAmount } from "@/lib/motion/format";
import { changedSince, groupsOf, matchTo, MEASURE_LIMITS, type Measure, type Real, withReal } from "@/lib/motion/match";
import type { Design, Msg } from "@/lib/motion/types";
import { useT } from "../LocaleProvider";
import type { Edit } from "./Panels";

/** What was read on the real one. Empty is allowed: only what was measured counts. */
function Read({ label, hint, value, limits, onChange }: { label: string; hint?: string; value: number | undefined; limits: [number, number]; onChange: (value: number | undefined) => void }) {
  const { locale, t } = useT();
  const id = useId();
  const [draft, setDraft] = useState<{ text: string; used: number | undefined } | null>(null);
  const text = draft && draft.used === value ? draft.text : null;
  const typed = text?.trim() ? readNumber(text).value : undefined;
  const bad = !!text?.trim() && (typed === undefined || typed < limits[0] || typed > limits[1]);
  return (
    <div className="build-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" type="text" inputMode="decimal" autoComplete="off" value={text ?? (value === undefined ? "" : String(Number(value.toPrecision(6))))} aria-invalid={bad || undefined} aria-describedby={[bad && `${id}-problem`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined}
        onChange={(event) => {
          const next = event.target.value.trim() ? readNumber(event.target.value).value : undefined;
          const good = next === undefined ? !event.target.value.trim() : next >= limits[0] && next <= limits[1];
          setDraft({ text: event.target.value, used: good ? next : value });
          if (good) onChange(next);
        }} onBlur={() => { if (!bad) setDraft(null); }} />
      {bad && <span className="build-problem" id={`${id}-problem`} role="alert">{t("build.number.range", { min: nice(limits[0], locale), max: nice(limits[1], locale) })}</span>}
      {hint && <span className="build-hint" id={`${id}-hint`}>{hint}</span>}
    </div>
  );
}

/** Sets all sums by one that was really built and measured. */
export default function MatchPanel({ design, edit, say }: { design: Design; edit: Edit; say: (message: Msg) => string }) {
  const { locale, t } = useT();
  const words = locale === "es" ? "es" : "en-US";
  const [open, setOpen] = useState(!!design.real);
  const groups = groupsOf(design);
  const real = design.real ?? {};
  const changed = changedSince(design);
  const later = useDeferredValue(design);
  const matched = useMemo(() => (later.real && !changedSince(later) ? matchTo(later, later.real) : null), [later]);
  if (!groups.length) return null;
  const set = (key: Measure, value: number | undefined) => edit((now) => { const next: Real = { ...now.real }; if (value === undefined) delete next[key]; else next[key] = value; return withReal(now, next); }, `real:${key}`);
  const show = (n: number, u: string) => showAmount({ n, u }, words);
  const has = (key: string) => t(key) !== key;
  // A turning force is read as a weight on a lever; what it is called depends on what pulls.
  const kind = design.kind === "pull" ? design.pull.works : design.kind === "round" ? design.round.drive : design.kind;
  const word = (key: string) => (has(`${key}.${kind}`) ? `${key}.${kind}` : key);
  return (
    <section className="panel motion-match" aria-labelledby="motion-match-title">
      <h2 id="motion-match-title"><button type="button" aria-expanded={open} aria-controls="motion-match" onClick={() => setOpen(!open)}><span>{t("motion.match.title")}</span><span aria-hidden="true">{open ? "−" : "+"}</span></button></h2>
      {open && (
        <div id="motion-match" className="motion-inside">
          <p>{t("motion.match.about")}</p>
          {changed ? (
            <>
              <p>{t("motion.match.changed")}</p>
              <div className="build-row"><button type="button" className="button button-secondary" onClick={() => edit((now) => withReal(now, {}))}>{t("motion.match.again")}</button></div>
            </>
          ) : (
            <>
              {groups.map((group) => (
                <fieldset key={group.id} className="motion-measure">
                  <legend>{t(`motion.match.${group.id}`)}</legend>
                  <p className="build-hint">{t(word(`motion.match.${group.id}.how`))}</p>
                  <div className="build-fields">{[...group.needs, ...group.also].map((key) => <Read key={key} label={t(word(`motion.measure.${key}`))} hint={key === "air" ? t("motion.measure.air.hint") : undefined} value={real[key]} limits={MEASURE_LIMITS[key]} onChange={(value) => set(key, value)} />)}</div>
                </fieldset>
              ))}
              {design.real && <div className="build-row"><button type="button" className="button button-secondary" onClick={() => edit((now) => withReal(now, {}))}>{t("motion.match.forget")}</button></div>}
            </>
          )}
          <div aria-live="polite">
            {matched && matched.rows.length > 0 && (
              <>
                <div className="motion-table"><div tabIndex={0} role="group" aria-label={t("motion.match.table")}><table>
                  <thead><tr><th scope="col">{t("motion.match.what")}</th><th scope="col">{t("motion.match.yours")}</th><th scope="col">{t("motion.match.before")}</th><th scope="col">{t("motion.match.now")}</th></tr></thead>
                  <tbody>{matched.rows.map((row) => <tr key={row.id}><th scope="row">{t(`motion.match.row.${row.id}`)}</th><td>{show(row.is, row.u)}</td><td>{show(row.before, row.u)}</td><td>{show(row.now, row.u)}</td></tr>)}</tbody>
                </table></div></div>
                <ul className="build-findings">{matched.notes.map((note) => <li key={note.text.key} className={`is-${note.level}`}><span>{say(note.text)}</span></li>)}</ul>
              </>
            )}
            {matched && matched.rows.length === 0 && <p className="build-hint">{t("motion.match.more")}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
