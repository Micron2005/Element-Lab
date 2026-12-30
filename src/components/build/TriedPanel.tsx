"use client";

import type { Stock } from "@/lib/build/mixes";
import { setTried, TRIED_LIMITS, triedKey, triedNotes, withTried } from "@/lib/build/tried";
import { msg, type Design, type Msg, type Part, type Tried } from "@/lib/build/types";
import { useT } from "../LocaleProvider";
import { ReadField } from "./fields";

/** Sets the strength of a material by a strip of it that was really broken. */
export default function TriedPanel({ design, part, book, edit, say }: { design: Design; part: Part; book: Stock; edit: (change: (now: Design) => Design, tag?: string) => void; say: (message: Msg) => string }) {
  const { t } = useT();
  const key = triedKey(part);
  const tried = design.tried?.[key] ?? {};
  const wood = book.family === "wood";
  const now = withTried(design, part, book);
  const set = (name: keyof Tried, value: number | undefined) => edit((from) => { const next: Tried = { ...from.tried?.[key] }; if (value === undefined) delete next[name]; else next[name] = value; return setTried(from, key, next); }, `tried:${key}:${name}`);
  // Only what is made in layers or has a grain is weaker one way.
  const names: (keyof Tried)[] = ["span", "wide", "thick", "broke", ...(wood || part.making === "printed" ? ["up" as const] : []), "sagKg", "sag"];
  const mpa = (n: number) => say(msg("build.unit.mpa", { n }));
  const gpa = (n: number | null) => (n === null ? "–" : say(msg("build.unit.gpa", { n })));
  const rows: [string, string, string][] = [
    [t("build.tried.row"), mpa(book.grade.along), mpa(now.grade.along)],
    ...(now.grade.across < now.grade.along ? [[t("build.tried.row.across"), mpa(book.grade.across), mpa(now.grade.across)] as [string, string, string]] : []),
    [t("build.tried.row.stiff"), gpa(book.grade.stiffnessGPa), gpa(now.grade.stiffnessGPa)],
  ];
  return (
    <details className="build-place">
      <summary>{t("build.tried.title")}</summary>
      <p className="build-hint">{t("build.tried.about")}</p>
      <div className="build-fields">{names.map((name) => <ReadField key={name} label={t(name === "up" && wood ? "build.tried.up.wood" : `build.tried.${name}`)} hint={name === "up" ? t(wood ? "build.tried.up.hint.wood" : "build.tried.up.hint") : undefined} value={tried[name]} limits={TRIED_LIMITS[name]} onChange={(value) => set(name, value)} />)}</div>
      <div aria-live="polite">
        {now.tried && (
          <>
            <table className="build-table">
              <thead><tr><th scope="col">{t("build.tried.what")}</th><th scope="col">{t("build.tried.book")}</th><th scope="col">{t("build.tried.yours")}</th></tr></thead>
              <tbody>{rows.map(([name, was, is]) => <tr key={name}><th scope="row">{name}</th><td>{was}</td><td>{is}</td></tr>)}</tbody>
            </table>
            <ul className="build-findings">{triedNotes(book, tried).map((note) => <li key={note.text.key} className={`is-${note.level}`}><span>{say(note.text)}</span></li>)}</ul>
          </>
        )}
      </div>
      {Object.keys(tried).length > 0 && <button type="button" className="button button-secondary" onClick={() => edit((from) => setTried(from, key, {}))}>{t("build.tried.forget")}</button>}
    </details>
  );
}
