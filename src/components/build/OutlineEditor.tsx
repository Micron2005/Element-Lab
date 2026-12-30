"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { nice } from "@/lib/build/format";
import { DRAWN_MOST, loopOf, MAX_POINTS, READY, type ReadyId } from "@/lib/build/outline";
import { MM_PER } from "@/lib/build/resolve";
import type { OutlinePoint, Unit } from "@/lib/build/types";
import { useT } from "../LocaleProvider";
import { Choice, NumberField } from "./fields";

const [WIDE, HIGH, EDGE] = [420, 320, 34];
const STEPS = { mm: ["0.1", "0.5", "1", "5"], in: ["0.005", "0.02", "0.05", "0.25"] } as const;
/** A round distance between grid lines that leaves them at least 18 dots apart. */
const gridFor = (mmPerDot: number) => { const least = 18 * mmPerDot; const ten = 10 ** Math.floor(Math.log10(least)); return [1, 2, 5, 10].map((n) => n * ten).find((n) => n >= least)!; };

export default function OutlineEditor({ points, smooth, spun, unit, onChange, onReady }: {
  points: OutlinePoint[];
  smooth: boolean;
  spun: boolean;
  unit: Unit;
  onChange: (points: OutlinePoint[], tag?: string) => void;
  onReady: (id: ReadyId, points: OutlinePoint[]) => void;
}) {
  const { locale, t } = useT();
  const [chosen, setChosen] = useState(0);
  const [snap, setSnap] = useState<string>(STEPS[unit][2]);
  /** The view holds still while a point is dragged, or it would run away under the finger. */
  const [held, setHeld] = useState<{ x: number; y: number; scale: number } | null>(null);
  const area = useRef<SVGSVGElement>(null);
  const step = Number((STEPS[unit] as readonly string[]).includes(snap) ? snap : STEPS[unit][2]) * MM_PER[unit];
  const at = Math.min(chosen, points.length - 1);
  const point = points[at];

  const fit = () => {
    const xs = [...points.map((p) => p.x), ...(spun ? [0] : [])];
    const ys = points.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs, 0), Math.max(...xs, 1), Math.min(...ys, 0), Math.max(...ys, 1)];
    const scale = Math.min((WIDE - 2 * EDGE) / Math.max(1, x1 - x0), (HIGH - 2 * EDGE) / Math.max(1, y1 - y0));
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, scale };
  };
  const view = held ?? fit();
  const sx = (x: number) => WIDE / 2 + (x - view.x) * view.scale;
  const sy = (y: number) => HIGH / 2 - (y - view.y) * view.scale;
  const round = (n: number) => Math.round(Math.round(n / step) * step * 1e4) / 1e4;
  // Spun, only the right half is drawn, so it may reach twice as far.
  const [least, most] = spun ? [0, 2 * DRAWN_MOST] : [-DRAWN_MOST, DRAWN_MOST];
  const limit = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
  const move = (i: number, x: number, y: number, tag: string) => onChange(points.map((p, k) => (k === i ? { ...p, x: limit(x, least, most), y: limit(y, -DRAWN_MOST, DRAWN_MOST) } : p)), tag);

  function drag(event: PointerEvent<SVGGElement>, i: number) {
    if (!held || !area.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = area.current.getBoundingClientRect();
    const dot = WIDE / box.width;
    move(i, round((((event.clientX - box.left) * dot - WIDE / 2) / view.scale) + view.x), round(view.y - ((event.clientY - box.top) * dot - HIGH / 2) / view.scale), `outline:${i}`);
  }
  function key(event: KeyboardEvent<SVGGElement>, i: number) {
    const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (by[event.key]) { event.preventDefault(); setChosen(i); move(i, points[i].x + by[event.key][0], points[i].y + by[event.key][1], `outline:${i}`); }
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setChosen(i); }
    if (event.key === "Delete" && points.length > 3) { event.preventDefault(); onChange(points.filter((_, k) => k !== i)); setChosen(Math.max(0, i - 1)); }
  }
  const add = (i: number) => {
    const next = points[(i + 1) % points.length];
    onChange([...points.slice(0, i + 1), { x: round((points[i].x + next.x) / 2), y: round((points[i].y + next.y) / 2), r: 0 }, ...points.slice(i + 1)]);
    setChosen(i + 1);
  };
  const shown = (mm: number) => nice(mm / MM_PER[unit], locale);
  const grid = gridFor(1 / view.scale);
  const lines = (from: number, to: number) => Array.from({ length: Math.max(0, Math.floor(to / grid) - Math.ceil(from / grid) + 1) }, (_, i) => (Math.ceil(from / grid) + i) * grid);
  const [halfX, halfY] = [WIDE / 2 / view.scale, HIGH / 2 / view.scale];
  const loop = points.length > 2 ? loopOf(points, smooth) : points.map((p): [number, number] => [p.x, p.y]);
  /** What is right of the middle, and the same again on the left. */
  const even = () => {
    const right = points.map((p, i) => ({ p, i })).filter(({ p }) => p.x >= -1e-6);
    // Starts after the largest jump in the order, so the right half is one run.
    const from = right.findIndex(({ i }, k) => k > 0 && i !== right[k - 1].i + 1);
    const run = (from > 0 ? [...right.slice(from), ...right.slice(0, from)] : right).map(({ p }) => p);
    onChange([...run, ...[...run].reverse().filter((p) => p.x > 1e-6).map((p) => ({ ...p, x: -p.x }))].slice(0, MAX_POINTS));
    setChosen(0);
  };

  return (
    <fieldset className="build-draw">
      <legend>{t("build.draw.title")}</legend>
      <p className="build-hint" id="build-draw-how">{t("build.draw.how")}</p>
      <svg ref={area} viewBox={`0 0 ${WIDE} ${HIGH}`} role="group" aria-label={t("build.draw.title")} aria-describedby="build-draw-how">
        <g className="build-draw-grid" aria-hidden="true">
          {lines(view.x - halfX, view.x + halfX).map((x) => <line key={`x${x.toFixed(4)}`} x1={sx(x)} x2={sx(x)} y1={0} y2={HIGH} className={Math.abs(x) < 1e-9 ? "is-axis" : undefined} />)}
          {lines(view.y - halfY, view.y + halfY).map((y) => <line key={`y${y.toFixed(4)}`} x1={0} x2={WIDE} y1={sy(y)} y2={sy(y)} className={Math.abs(y) < 1e-9 ? "is-axis" : undefined} />)}
        </g>
        {spun && <path className="build-draw-ghost" d={`M${loop.map(([x, y]) => `${sx(-x).toFixed(1)} ${sy(y).toFixed(1)}`).join("L")}Z`} />}
        <path className="build-draw-line" d={`M${loop.map(([x, y]) => `${sx(x).toFixed(1)} ${sy(y).toFixed(1)}`).join("L")}Z`} />
        {spun && <line className="build-draw-spin" x1={sx(0)} x2={sx(0)} y1={0} y2={HIGH} />}
        {points.length < MAX_POINTS && points.map((p, i) => {
          const next = points[(i + 1) % points.length];
          const [x, y] = [(sx(p.x) + sx(next.x)) / 2, (sy(p.y) + sy(next.y)) / 2];
          if (held || Math.hypot(sx(p.x) - sx(next.x), sy(p.y) - sy(next.y)) < 52) return null;
          return (
            <g key={`add${i}`} className="build-draw-add" role="button" tabIndex={0} aria-label={t("build.draw.add", { n: i + 1 })} onClick={() => add(i)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); add(i); } }}>
              <circle cx={x} cy={y} r={14} className="is-touch" /><circle cx={x} cy={y} r={8} /><path d={`M${x - 4} ${y}h8M${x} ${y - 4}v8`} />
            </g>
          );
        })}
        {points.map((p, i) => (
          <g key={i} className={`build-draw-point${i === at ? " is-chosen" : ""}`} role="button" tabIndex={0} aria-pressed={i === at} aria-label={t("build.draw.point", { n: i + 1, x: shown(p.x), y: shown(p.y) })}
            onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); setChosen(i); setHeld(fit()); }} onPointerMove={(event) => drag(event, i)} onPointerUp={() => setHeld(null)} onPointerCancel={() => setHeld(null)} onKeyDown={(event) => key(event, i)}>
            <circle cx={sx(p.x)} cy={sy(p.y)} r={24} className="is-touch" /><circle cx={sx(p.x)} cy={sy(p.y)} r={7} />
          </g>
        ))}
        <text className="build-draw-scale" x={10} y={HIGH - 10}>{`▦ ${shown(grid)} ${unit}`}</text>
      </svg>
      {spun && <p className="build-hint"><span aria-hidden="true">┆ </span>{t("build.draw.axis")}</p>}
      {point && (
        <div className="build-fields">
          <NumberField key={`x${at}`} label={`${t("build.draw.x")} (${unit})`} value={point.x / MM_PER[unit]} min={least / MM_PER[unit]} max={most / MM_PER[unit]} onChange={(x) => move(at, x * MM_PER[unit], point.y, `outline:${at}:x`)} />
          <NumberField key={`y${at}`} label={`${t("build.draw.y")} (${unit})`} value={point.y / MM_PER[unit]} min={-DRAWN_MOST / MM_PER[unit]} max={DRAWN_MOST / MM_PER[unit]} onChange={(y) => move(at, point.x, y * MM_PER[unit], `outline:${at}:y`)} />
          {!smooth && <NumberField key={`r${at}`} label={`${t("build.draw.r")} (${unit})`} value={point.r / MM_PER[unit]} min={0} max={DRAWN_MOST / MM_PER[unit]} onChange={(r) => onChange(points.map((p, k) => (k === at ? { ...p, r: r * MM_PER[unit] } : p)), `outline:${at}:r`)} />}
          <Choice label={t("build.draw.snap")} value={snap} options={STEPS[unit].map((value) => ({ value: value as string, label: `${nice(Number(value), locale)} ${unit}` }))} onChange={setSnap} />
        </div>
      )}
      <div className="build-row">
        <button type="button" className="button button-secondary" disabled={points.length <= 3} onClick={() => { onChange(points.filter((_, k) => k !== at)); setChosen(Math.max(0, at - 1)); }}>{t("build.draw.delete")}</button>
        {!spun && <button type="button" className="button button-secondary" disabled={points.filter((p) => p.x >= -1e-6).length < 2} onClick={even}>{t("build.draw.even")}</button>}
      </div>
      <Choice label={t("build.draw.from")} value="" onChange={(id) => { if (id) { onReady(id as ReadyId, READY[id as ReadyId]()); setChosen(0); } }}>
        <option value="">{t("build.draw.keep")}</option>
        {(Object.keys(READY) as ReadyId[]).map((id) => <option key={id} value={id}>{t(`build.draw.shape.${id}`)}</option>)}
      </Choice>
    </fieldset>
  );
}
