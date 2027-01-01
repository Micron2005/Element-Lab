"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { freshHref, READING, TOOLS, type Reading, type Tool } from "@/lib/find";
import { useT } from "./LocaleProvider";
import ToolIcon from "./ToolIcon";
import { arrive } from "./useArrival";

type Which = "make" | "learn";
const LISTS: Record<Which, readonly (Tool | Reading)[]> = { make: TOOLS, learn: READING };

/** The three ways on from anywhere: something to make, what was made, and something to read. Every tool is two presses away. */
export default function SiteMenu() {
  const { t } = useT();
  const path = usePathname();
  // A list belongs to the page it was opened on: going to another closes it.
  const [shown, setShown] = useState<{ which: Which; on: string } | null>(null);
  const open = shown?.on === path ? shown.which : null;
  const box = useRef<HTMLDivElement>(null);
  const isHere = (tool: string) => path === `/${tool}` || path.startsWith(`/${tool}/`);

  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => { if (!box.current?.contains(event.target as Node)) setShown(null); };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setShown(null);
      document.getElementById(`menu-${open}-button`)?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const menu = (which: Which) => (
    <div className="site-menu-item">
      <button type="button" id={`menu-${which}-button`} className={LISTS[which].some(isHere) ? "is-here" : undefined} aria-expanded={open === which} aria-controls={`menu-${which}`} onClick={() => setShown(open === which ? null : { which, on: path })}>
        {t(`menu.${which}`)}<span className="site-menu-arrow" aria-hidden="true" />
      </button>
      <ul id={`menu-${which}`} className="site-menu-list" hidden={open !== which}>
        {LISTS[which].map((tool) => (
          <li key={tool}>
            <Link href={freshHref(tool)} aria-current={isHere(tool) ? "page" : undefined} onClick={(event) => {
              setShown(null);
              // On the same page only the address would change. A press that opens a new tab is left alone.
              if (path !== `/${tool}` || event.ctrlKey || event.metaKey || event.shiftKey) return;
              event.preventDefault();
              if (freshHref(tool) !== path) arrive({ start: "new", open: "" });
            }}>
              <ToolIcon tool={tool} size={30} /><span><strong>{t(`home.tool.${tool}`)}</strong><small>{t(`home.tool.${tool}.copy`)}</small></span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className="site-menu" ref={box}>
      {menu("make")}
      <div className="site-menu-item"><Link className={isHere("mine") ? "is-here" : undefined} href="/mine" aria-current={isHere("mine") ? "page" : undefined}>{t("menu.mine")}</Link></div>
      {menu("learn")}
    </div>
  );
}
