"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { showLength } from "@/lib/build/format";
import type { Unit, Vec } from "@/lib/build/types";
import { useT } from "../LocaleProvider";
import type { BuildScene, ScenePart, Spotted, View } from "./scene";

const CORNER: View = { yaw: -0.7, pitch: 0.5, zoom: 1 };
const VIEWS = { front: { yaw: 0, pitch: 0 }, top: { yaw: 0, pitch: Math.PI / 2 - 0.0001 }, side: { yaw: Math.PI / 2, pitch: 0 }, corner: { yaw: CORNER.yaw, pitch: CORNER.pitch } };
const NEAR: View = { ...CORNER, zoom: 1.4 };
const TAP = 6;
const pitchLimit = (value: number) => Math.max(-VIEWS.top.pitch, Math.min(VIEWS.top.pitch, value));
const zoomLimit = (value: number) => Math.max(0.3, Math.min(40, value));

function overall(parts: ScenePart[]): Vec | null {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const { mesh, rest, pose: now, room, see } of parts) {
    if (!see) continue;
    const points = rest ?? mesh.points;
    const pose = room ?? now;
    for (let i = 0; i < points.length; i += 6) for (let axis = 0; axis < 3; axis += 1) {
      const row = pose.r[axis];
      const at = row[0] * points[i] + row[1] * points[i + 1] + row[2] * points[i + 2] + pose.t[axis];
      if (at < low[axis]) low[axis] = at;
      if (at > high[axis]) high[axis] = at;
    }
  }
  return Number.isFinite(low[0]) ? (high.map((n, i) => n - low[i]) as Vec) : null;
}

export default function BuildView({ parts, selected, onSelect, mark, sags, working, unit, cutAt = 0, aim, plain = false, label: words, onNone, onSpot }: {
  parts: ScenePart[];
  selected: string;
  onSelect: (part: string) => void;
  mark: Vec | null;
  /** The mark shows where it bends furthest, not where it breaks. */
  sags: boolean;
  working: boolean;
  unit: Unit;
  /** How far it is cut open to begin with. */
  cutAt?: number;
  /** What to look at, when that is not everything. */
  aim?: { at: Vec; far: number };
  /** A picture to look at only: without lines, measures and the cut. */
  plain?: boolean;
  /** What the picture is of, for who does not see it. */
  label?: string;
  /** Told when this device cannot show it. */
  onNone?: () => void;
  /** Asks where a tap landed instead of choosing the part. */
  onSpot?: (spot: Spotted) => void;
}) {
  const { locale, t } = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const scene = useRef<BuildScene | null>(null);
  const [state, setState] = useState<"starting" | "on" | "none">("starting");
  // What lies flat fills less of its frame than it could.
  const home = plain ? NEAR : CORNER;
  const [view, setView] = useState(home);
  const [cut, setCut] = useState(cutAt);
  const [lines, setLines] = useState(!plain);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);

  useEffect(() => {
    let live = true;
    let watcher: ResizeObserver | undefined;
    import("./scene").then(({ startScene }) => {
      if (!live || !canvas.current) return;
      try {
        scene.current = startScene(canvas.current, (at) => {
          if (!label.current) return;
          label.current.hidden = !at;
          if (at) label.current.style.cssText = `left:${at.x}%;top:${at.y}%`;
        });
      } catch {
        setState("none");
        return;
      }
      watcher = new ResizeObserver(() => scene.current?.resize());
      watcher.observe(canvas.current);
      scene.current.resize();
      setState("on");
    }).catch(() => live && setState("none"));
    return () => {
      live = false;
      watcher?.disconnect();
      scene.current?.end();
      scene.current = null;
    };
  }, []);

  useEffect(() => { if (state === "none") onNone?.(); }, [state, onNone]);
  useEffect(() => { if (state === "on") scene.current?.look(view); }, [view, state]);
  useEffect(() => { if (state === "on") scene.current?.show({ parts, selected, cut, mark, lines, aim, bare: plain }); }, [parts, selected, cut, mark, lines, aim, plain, state]);

  // The page must keep scrolling under the pointer unless the picture has focus, or it is a pinch.
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    const wheel = (event: WheelEvent) => {
      if (document.activeElement !== node && !event.ctrlKey) return;
      event.preventDefault();
      setView((now) => ({ ...now, zoom: zoomLimit(now.zoom * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015))) }));
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, []);

  const turn = (yaw: number, pitch: number) => setView((now) => ({ ...now, yaw: now.yaw + yaw, pitch: pitchLimit(now.pitch + pitch) }));
  const zoom = (by: number) => setView((now) => ({ ...now, zoom: zoomLimit(now.zoom * by) }));

  function down(event: PointerEvent<HTMLCanvasElement>) {
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.current.size === 1) moved.current = 0;
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    const last = fingers.current.get(event.pointerId);
    if (!last) return;
    const [dx, dy] = [event.clientX - last.x, event.clientY - last.y];
    const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1];
    moved.current += Math.hypot(dx, dy);
    if (other) {
      const before = Math.hypot(last.x - other.x, last.y - other.y);
      const after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      if (before > 10 && after > 10) zoom(after / before);
    } else if (moved.current > TAP) turn(-dx * 0.009, dy * 0.009);
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  function up(event: PointerEvent<HTMLCanvasElement>) {
    if (!fingers.current.delete(event.pointerId) || moved.current > TAP || event.type !== "pointerup") return;
    const box = event.currentTarget.getBoundingClientRect();
    const hit = scene.current?.pick((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
    if (hit && onSpot) onSpot(hit);
    else if (hit) onSelect(hit.part);
  }
  function key(event: KeyboardEvent<HTMLCanvasElement>) {
    const act: Record<string, () => void> = {
      ArrowLeft: () => turn(-0.15, 0), ArrowRight: () => turn(0.15, 0), ArrowUp: () => turn(0, 0.15), ArrowDown: () => turn(0, -0.15),
      "+": () => zoom(1.2), "=": () => zoom(1.2), "-": () => zoom(1 / 1.2), Home: () => setView(home),
    };
    if (!act[event.key] || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    act[event.key]();
  }

  // While something turns, only its pose changes, so the size is not measured again.
  const shape = plain ? "" : parts.map((part) => `${part.key}${part.see}${part.room ? "" : JSON.stringify(part.pose)}`).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const size = useMemo(() => (plain ? null : overall(parts)), [shape]);
  const icon = (name: string, sign: string, act: () => void) => (
    <button type="button" className="button button-secondary build-icon" aria-label={t(name)} title={t(name)} onClick={act}><span aria-hidden="true">{sign}</span></button>
  );
  return (
    <div className="build-view">
      <div className="build-scene">
        <canvas ref={canvas} role="img" tabIndex={state === "none" ? -1 : 0} aria-label={words ?? t("build.view.label")} hidden={state === "none"}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} />
        <span className="build-weak" ref={label} hidden>{t(sags ? "build.view.sags" : "build.view.weak")}</span>
        {state === "none" && <p className="build-no3d">{t("build.view.none")}</p>}
        {size && <span className="build-overall">{t("build.view.size", { x: showLength(size[0], unit, locale), y: showLength(size[1], unit, locale), z: showLength(size[2], unit, locale) })}</span>}
        <span className="build-working" role="status">{working ? t("build.view.working") : ""}</span>
      </div>
      {state !== "none" && (
        <div className="build-view-tools">
          <div className="build-row">
            {(["corner", "front", "top", "side"] as const).map((name) => (
              <button key={name} type="button" className="button button-secondary" onClick={() => setView((now) => ({ ...VIEWS[name], zoom: name === "corner" ? home.zoom : now.zoom }))}>{t(`build.view.${name}`)}</button>
            ))}
            {icon("build.view.left", "↺", () => turn(-0.35, 0))}
            {icon("build.view.right", "↻", () => turn(0.35, 0))}
            {icon("build.view.out", "−", () => zoom(1 / 1.25))}
            {icon("build.view.in", "+", () => zoom(1.25))}
          </div>
          {!plain && <label className="build-cut"><span>{t("build.view.cut")}</span>
            <input type="range" min={0} max={95} value={Math.round(cut * 100)} aria-valuetext={cut ? `${Math.round(cut * 100)}%` : t("build.view.cut.off")} onChange={(event) => setCut(Number(event.target.value) / 100)} />
          </label>}
          {!plain && <label className="build-tick"><input type="checkbox" checked={lines} onChange={(event) => setLines(event.target.checked)} />{t("build.view.lines")}</label>}
        </div>
      )}
    </div>
  );
}
