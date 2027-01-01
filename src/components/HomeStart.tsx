"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { find, findable, freshHref, READING, TOOLS, type Found } from "@/lib/find";
import { useT } from "./LocaleProvider";
import MineList from "./MineList";
import ToolIcon from "./ToolIcon";

type Entries = Awaited<ReturnType<typeof findable>>;

/** The front page: what do you want to make? Typed, or picked; or going on with what was made before. */
export default function HomeStart() {
  const { locale, t } = useT();
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [lists, setLists] = useState<{ locale: string; entries: Entries } | null>(null);
  const [wanted, setWanted] = useState(false);
  const entries = lists?.locale === locale ? lists.entries : null;
  useEffect(() => {
    if (!wanted || entries) return;
    let gone = false;
    void findable(t, locale).then((made) => { if (!gone) setLists({ locale, entries: made }); });
    return () => { gone = true; };
  }, [wanted, entries, t, locale]);
  const asked = typed.trim();
  const found: Found[] | null = entries && asked ? find(entries, asked, locale) : null;

  return (
    <div className="home">
      <h1>{t("home.title")}</h1>
      <form className="home-find" role="search" onSubmit={(event) => { event.preventDefault(); if (found?.length) router.push(found[0].href); }}>
        <label className="sr-only" htmlFor="home-find">{t("home.title")}</label>
        <input id="home-find" type="search" autoComplete="off" enterKeyHint="go" maxLength={80} placeholder={t("home.find.hint")} value={typed} onFocus={() => setWanted(true)} onChange={(event) => { setWanted(true); setTyped(event.target.value); }} />
        <p className="sr-only" role="status">{found ? t("home.find.count", { n: found.length }) : ""}</p>
        {asked && found && (found.length ? (
          <ul className="home-found">
            {found.map((item) => <li key={item.href}><Link href={item.href}><ToolIcon tool={item.tool} size={28} /><span><strong>{item.title}</strong><small>{t(`home.tool.${item.tool}`)}</small></span></Link></li>)}
          </ul>
        ) : <p className="home-none">{t("home.find.none")}</p>)}
      </form>
      <ul className="home-tiles" aria-label={t("home.tools")}>
        {TOOLS.map((tool) => <li key={tool}><Link href={freshHref(tool)}><ToolIcon tool={tool} size={56} /><strong>{t(`home.tool.${tool}`)}</strong><small>{t(`home.tool.${tool}.copy`)}</small></Link></li>)}
      </ul>
      <MineList most={4} />
      <section className="home-read" aria-labelledby="home-read-title">
        <h2 id="home-read-title">{t("home.read")}</h2>
        <ul>{READING.map((page) => <li key={page}><Link href={`/${page}`}><ToolIcon tool={page} size={24} />{t(`home.tool.${page}`)}</Link></li>)}</ul>
      </section>
    </div>
  );
}
