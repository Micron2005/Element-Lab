"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ago, mine, type Mine } from "@/lib/mine";
import { useT } from "./LocaleProvider";
import ToolIcon from "./ToolIcon";

/** What was made in this browser. With `most` it is the short list of the front page, which is not there while nothing was made. */
export default function MineList({ most }: { most?: number }) {
  const { locale, t } = useT();
  const [kept, setKept] = useState<{ list: Mine[]; now: number } | null>(null);
  useEffect(() => {
    let gone = false;
    const read = () => void mine().then((list) => { if (!gone) setKept({ list, now: Date.now() }); });
    read();
    window.addEventListener("storage", read);
    return () => { gone = true; window.removeEventListener("storage", read); };
  }, []);
  const list = kept?.list ?? [];
  if (most && !list.length) return null;
  if (!kept) return <p role="status">{t("build.loading")}</p>;
  if (!list.length) return <p className="mine-none">{t("mine.none")} <Link href="/">{t("mine.start")}</Link></p>;
  const shown = most && list.length > most ? list.slice(0, most - 1) : list;
  return (
    <section className="mine" aria-labelledby={most ? "mine-title" : undefined} aria-label={most ? undefined : t("menu.mine")}>
      {most && <h2 id="mine-title">{t("mine.on")}</h2>}
      <ul>
        {shown.map((item) => (
          <li key={`${item.tool}${item.id}`}><Link href={`/${item.tool}?open=${encodeURIComponent(item.id)}`}><ToolIcon tool={item.tool} size={30} /><span><strong>{item.name}</strong><small>{t(`home.tool.${item.tool}`)}{ago(item.at, kept.now, locale) && `, ${ago(item.at, kept.now, locale)}`}</small></span></Link></li>
        ))}
        {shown.length < list.length && <li><Link className="mine-all" href="/mine"><span><strong>{t("mine.all")}</strong><small>{t("mine.count", { n: list.length })}</small></span></Link></li>}
      </ul>
    </section>
  );
}
