"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ago, discard, mine, putBack, type Mine, type Undo } from "@/lib/mine";
import { useT } from "./LocaleProvider";
import ToolIcon from "./ToolIcon";

const keyOf = (item: Mine) => `${item.tool}:${item.id}`;

/** What was made in this browser. With `most` it is the short list of the front page, which is not there while nothing was made. */
export default function MineList({ most }: { most?: number }) {
  const { locale, t } = useT();
  const [kept, setKept] = useState<{ list: Mine[]; now: number } | null>(null);
  const [sure, setSure] = useState("");
  const [said, setSaid] = useState<{ text: string; undo?: Undo; name?: string } | null>(null);
  const note = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let gone = false;
    const read = () => void mine().then((list) => { if (!gone) setKept({ list, now: Date.now() }); });
    read();
    window.addEventListener("storage", read);
    return () => { gone = true; window.removeEventListener("storage", read); };
  }, []);
  // The button that was pressed is gone with its card, so the line that says so takes its place.
  useEffect(() => { if (said) note.current?.focus(); }, [said]);
  const list = kept?.list ?? [];
  if (most && !list.length) return null;
  if (!kept) return <p role="status">{t("build.loading")}</p>;
  const nameOf = (item: Mine) => item.name.trim() || t("mine.nameless");
  const drop = (item: Mine) => {
    if (sure !== keyOf(item)) return setSure(keyOf(item));
    setSure("");
    const undo = discard(item);
    setSaid(undo ? { text: t("mine.deleted", { name: nameOf(item) }), undo, name: nameOf(item) } : { text: t("mine.notDeleted") });
  };
  const back = () => { if (said?.undo) setSaid({ text: putBack(said.undo) ? t("mine.back", { name: said.name ?? "" }) : t("mine.notBack") }); };
  const line = !most && said && (
    <div className="mine-said" role="status" tabIndex={-1} ref={note}>
      <span>{said.text}</span>
      {said.undo && <button type="button" className="button button-secondary" onClick={back}>{t("mine.undo")}</button>}
    </div>
  );
  if (!list.length) return <>{line}<p className="mine-none">{t("mine.none")} <Link href="/">{t("mine.start")}</Link></p></>;
  const shown = most && list.length > most ? list.slice(0, most - 1) : list;
  return (
    <>
      {line}
      <section className="mine" aria-labelledby={most ? "mine-title" : undefined} aria-label={most ? undefined : t("menu.mine")}>
        {most && <h2 id="mine-title">{t("mine.on")}</h2>}
        <ul>
          {shown.map((item) => {
            const more = [t(`home.tool.${item.tool}`), item.of && t("mine.of", { name: item.of }), ago(item.at, kept.now, locale)].filter(Boolean).join(" · ");
            const asked = sure === keyOf(item);
            return (
              <li key={keyOf(item)}>
                <Link href={`/${item.tool}?open=${encodeURIComponent(item.id)}`}><ToolIcon tool={item.tool} size={30} /><span><strong>{nameOf(item)}</strong><small>{more}</small></span></Link>
                {!most && (
                  <button type="button" className={`mine-drop${asked ? " is-sure" : ""}`} aria-label={`${t(asked ? "mine.sure" : "mine.delete")}: ${nameOf(item)}`} onBlur={() => setSure("")} onClick={() => drop(item)}>
                    {asked ? t(item.of ? "mine.sureOf" : "mine.sure") : <span aria-hidden="true">×</span>}
                  </button>
                )}
              </li>
            );
          })}
          {shown.length < list.length && <li><Link className="mine-all" href="/mine"><span><strong>{t("mine.all")}</strong><small>{t("mine.count", { n: list.length })}</small></span></Link></li>}
        </ul>
      </section>
    </>
  );
}
