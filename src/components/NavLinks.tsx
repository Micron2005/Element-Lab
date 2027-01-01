"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * The links of the top bar. On a narrow screen they are one row that scrolls sideways:
 * the link of the page that is open is brought into sight, and an edge fades where more links lie beyond it.
 */
export default function NavLinks({ items }: { items: readonly { href: string; label: string }[] }) {
  const pathname = usePathname();
  const row = useRef<HTMLDivElement>(null);
  const here = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  useEffect(() => {
    const box = row.current;
    if (!box) return;
    const mark = () => {
      const more = box.scrollWidth - box.clientWidth;
      const left = box.scrollLeft > 2;
      const right = box.scrollLeft < more - 2;
      box.dataset.more = left && right ? "both" : left ? "left" : right ? "right" : "none";
    };
    // Only the row is moved, never the page: the link of this page goes to the middle of it.
    const link = [...box.children].find((item) => item.getAttribute("aria-current") === "page");
    if (link && box.scrollWidth > box.clientWidth) {
      const [outer, inner] = [box.getBoundingClientRect(), link.getBoundingClientRect()];
      box.scrollLeft += inner.left - outer.left - (outer.width - inner.width) / 2;
    }
    mark();
    box.addEventListener("scroll", mark, { passive: true });
    window.addEventListener("resize", mark);
    return () => {
      box.removeEventListener("scroll", mark);
      window.removeEventListener("resize", mark);
    };
  }, [pathname]);

  return (
    <div className="nav-links" ref={row}>
      {items.map(({ href, label }) => <Link href={href} key={href} aria-current={here(href) ? "page" : undefined}>{label}</Link>)}
    </div>
  );
}
