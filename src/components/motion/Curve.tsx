"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { showAmount } from "@/lib/motion/format";
import type { CurvePoint } from "@/lib/motion/types";
import { useT } from "../LocaleProvider";

const HEIGHT = 220;
const [LEFT, RIGHT, TOP, BOTTOM] = [58, 16, 14, 40];
/** Round steps for an axis: 1, 2 or 5 and noughts. */
export function ticks(most: number, about = 4): number[] {
  if (!(most > 0)) return [0];
  const rough = most / about;
  const ten = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * ten).find((n) => n >= rough)!;
  return Array.from({ length: Math.floor(most / step + 1e-9) + 1 }, (_, k) => Number((k * step).toPrecision(6)));
}

/** One quantity against speed, or against the way still to go. `lines` are drawn in the order given. */
export default function Curve({ title, unit, points, lines, need, along, x: axis }: {
  title: string;
  unit: string;
  points: CurvePoint[];
  lines: { name: string; colour: string; of: (point: CurvePoint) => number }[];
  need?: { rpm: number; value: number; name: string } | null;
  along?: "mm" | "°";
  /** What goes along the bottom, when it is neither turns nor the way to go. */
  x?: { unit: string; label: string; about: string };
}) {
  const { locale, t } = useT();
  const words = locale === "es" ? "es" : "en-US";
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(520);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const watcher = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    watcher.observe(box.current);
    return () => watcher.disconnect();
  }, []);
  // A job far outside the curve would squash it, so then the job is left out and the words above tell it.
  const top = Math.max(...points.flatMap((point) => lines.map((line) => line.of(point))));
  const fits = need && need.value <= top * 3 && need.rpm <= points[points.length - 1].rpm * 1.6 ? need : null;
  const across = Math.max(points[points.length - 1].rpm, fits?.rpm ?? 0);
  const high = Math.max(top, fits?.value ?? 0) * 1.08 || 1;
  const x = (rpm: number) => LEFT + ((width - LEFT - RIGHT) * rpm) / across;
  const y = (value: number) => HEIGHT - BOTTOM - ((HEIGHT - TOP - BOTTOM) * value) / high;
  const show = (n: number) => showAmount({ n, u: unit }, words);
  const speed = (n: number) => showAmount({ n, u: axis?.unit ?? along ?? "rpm" }, words);
  const nearest = (rpm: number) => points.reduce((best, point, k) => (Math.abs(point.rpm - rpm) < Math.abs(points[best].rpm - rpm) ? k : best), 0);
  function move(event: PointerEvent<SVGSVGElement>) {
    const left = event.currentTarget.getBoundingClientRect().left;
    setAt(nearest(((event.clientX - left - LEFT) / (width - LEFT - RIGHT)) * across));
  }
  function key(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    setAt((now) => Math.max(0, Math.min(points.length - 1, (now ?? (step > 0 ? -1 : points.length)) + step)));
  }
  const now = at === null ? null : points[Math.min(at, points.length - 1)];
  return (
    <figure className="motion-curve">
      <figcaption>{title}</figcaption>
      {lines.length > 1 && <ul className="motion-legend">{lines.map((line) => <li key={line.name}><svg width="18" height="8" aria-hidden="true"><line x1="1" x2="17" y1="4" y2="4" stroke={line.colour} strokeWidth="2" strokeLinecap="round" /></svg>{line.name}</li>)}</ul>}
      <div ref={box} className="motion-plot">
        <svg width={width} height={HEIGHT} role="img" tabIndex={0} aria-label={`${title}. ${axis?.about ?? t(along ? "motion.chart.aboutLeft" : "motion.chart.about")}`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onKeyDown={key}>
          {ticks(high).map((n) => <g key={n}><line className="motion-grid" x1={LEFT} x2={width - RIGHT} y1={y(n)} y2={y(n)} /><text x={LEFT - 8} y={y(n) + 4} textAnchor="end">{showAmount({ n, u: unit }, words)}</text></g>)}
          {ticks(across, width < 380 ? 3 : 5).map((n) => <text key={n} x={x(n)} y={HEIGHT - BOTTOM + 18} textAnchor="middle">{n.toLocaleString(words)}</text>)}
          <text x={(LEFT + width - RIGHT) / 2} y={HEIGHT - 5} textAnchor="middle">{axis?.label ?? t(along ? "motion.chart.left" : "motion.chart.rpm", { unit: along ?? "" })}</text>
          {lines.map((line) => <path key={line.name} fill="none" stroke={line.colour} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" d={points.map((point, k) => `${k ? "L" : "M"}${x(point.rpm).toFixed(1)} ${y(line.of(point)).toFixed(1)}`).join("")} />)}
          {fits && (
            <g>
              <circle cx={x(fits.rpm)} cy={y(fits.value)} r="6" className="motion-need" />
              <text className="motion-need-name" x={x(fits.rpm) + (x(fits.rpm) > width * 0.7 ? -11 : 11)} y={y(fits.value) - 8} textAnchor={x(fits.rpm) > width * 0.7 ? "end" : "start"}>{fits.name}</text>
            </g>
          )}
          {now && <line className="motion-cross" x1={x(now.rpm)} x2={x(now.rpm)} y1={TOP} y2={HEIGHT - BOTTOM} />}
          {now && lines.map((line) => <circle key={line.name} cx={x(now.rpm)} cy={y(line.of(now))} r="4.5" fill={line.colour} className="motion-dot" />)}
        </svg>
        {now && (
          <div className="motion-tip" role="status" style={x(now.rpm) > width / 2 ? { right: width - x(now.rpm) + 10 } : { left: x(now.rpm) + 10 }}>
            <span>{speed(now.rpm)}</span>
            {lines.map((line) => <span key={line.name}><svg width="14" height="8" aria-hidden="true"><line x1="1" x2="13" y1="4" y2="4" stroke={line.colour} strokeWidth="2" /></svg><strong>{show(line.of(now))}</strong>{lines.length > 1 ? ` ${line.name}` : ""}</span>)}
          </div>
        )}
      </div>
    </figure>
  );
}
