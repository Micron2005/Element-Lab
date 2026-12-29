"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Checked } from "@/lib/board/check";
import { outline } from "@/lib/board/gerber";
import { padOnLayer, solidsOf, type Laid, type PadOn } from "@/lib/board/netlist";
import { silk } from "@/lib/board/silk";
import { middleLayer, type Board, type Place, type XY } from "@/lib/board/types";
import type { Circuit } from "@/lib/circuit/types";
import { useT } from "../../LocaleProvider";

export type Picked = { item: string } | { track: string } | { via: string } | { hole: string } | null;
export const COPPER = ["#ef6a5b", "#d9b23c", "#59c27c", "#b58cf2", "#e58bc4", "#5aa2f0"];
/** The top is red and the bottom is blue, however many there are. */
export const copperColor = (layer: number, layers: number) => (layer === layers - 1 && layers > 1 ? COPPER[5] : COPPER[layer]);
const LEAST = 2;
const MOST = 60;
const SLIP = 5;
const path = (points: XY[]) => `M${points.map(([x, y]) => `${Number(x.toFixed(3))} ${Number(y.toFixed(3))}`).join("L")}`;
const half = (n: number) => Math.round(n * 2) / 2 + 0;
/** Tracks go straight or at half a right angle. This is the corner between the two. */
export function bend(from: XY, to: XY): XY[] {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const both = Math.min(Math.abs(dx), Math.abs(dy));
  const corner: XY = Math.abs(dx) > Math.abs(dy) ? [to[0] - Math.sign(dx) * both, from[1]] : [from[0], to[1] - Math.sign(dy) * both];
  return Math.hypot(corner[0] - from[0], corner[1] - from[1]) < 0.01 || Math.hypot(corner[0] - to[0], corner[1] - to[1]) < 0.01 ? [to] : [corner, to];
}
export interface Drawing { layer: number; points: XY[] }

export default function BoardView({ circuit, board, laid, checked, names, layer, below, tool, picked, mark, onPick, onMove, onTurn, onDraw, onHole, onDelete }: {
  circuit: Circuit;
  board: Board;
  laid: Laid;
  checked: Checked | null;
  names: Map<string, string>;
  /** The layer in front, or -1 for all. */
  layer: number;
  below: boolean;
  tool: "move" | "draw" | "hole";
  picked: Picked;
  /** A place to point at. */
  mark: XY | null;
  onPick: (picked: Picked) => void;
  onMove: (id: string, at: XY) => void;
  onTurn: (id: string) => void;
  onDraw: (drawing: Drawing) => void;
  onHole: (at: XY) => void;
  onDelete: () => void;
}) {
  const { t } = useT();
  const frame = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<XY>([0, 0]);
  const [zoom, setZoom] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ id: string; by: XY } | null>(null);
  const [line, setLine] = useState<Drawing | null>(null);
  const [over, setOver] = useState<XY | null>(null);
  const hold = useRef<{ id: string; x: number; y: number; moved: boolean; again: boolean } | null>(null);
  const [W, H] = board.shape === "round" ? [board.size[0], board.size[0]] : board.size;

  const area = useMemo(() => {
    let [l, tp, r, b] = [-W / 2, -H / 2, W / 2, H / 2];
    for (const item of laid.items) for (const box of solidsOf(item)) [l, tp, r, b] = [Math.min(l, box[0]), Math.min(tp, box[1]), Math.max(r, box[2]), Math.max(b, box[3])];
    return { x: l - 3, y: tp - 3, w: r - l + 6, h: b - tp + 6 };
  }, [laid, W, H]);
  const fit = Math.max(LEAST, Math.min(24, size[0] / area.w || 4, size[1] / area.h || 4));
  const px = zoom ?? fit;
  const room = [Math.max(area.w, size[0] / px - 0.1), Math.max(area.h, size[1] / px - 0.1)];
  const view = { x: area.x - (room[0] - area.w) / 2, y: area.y - (room[1] - area.h) / 2, w: room[0], h: room[1] };
  useEffect(() => {
    const box = frame.current!;
    const watch = new ResizeObserver(() => setSize([box.clientWidth, box.clientHeight]));
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    const box = svg.current!;
    const keep = (event: TouchEvent) => { if (hold.current) event.preventDefault(); };
    box.addEventListener("touchstart", keep, { passive: false });
    return () => box.removeEventListener("touchstart", keep);
  }, []);
  // Zooming keeps the middle in the middle.
  const seen = useRef({ x: view.x, y: view.y, px });
  useLayoutEffect(() => {
    const box = frame.current!;
    const was = seen.current;
    const [cx, cy] = [was.x + (box.scrollLeft + box.clientWidth / 2) / was.px, was.y + (box.scrollTop + box.clientHeight / 2) / was.px];
    box.scrollLeft = (cx - view.x) * px - box.clientWidth / 2;
    box.scrollTop = (cy - view.y) * px - box.clientHeight / 2;
    seen.current = { x: view.x, y: view.y, px };
  }, [view.x, view.y, px]);
  useEffect(() => {
    if (!mark) return;
    const box = frame.current!;
    box.scrollTo({ left: ((below ? 2 * view.x + view.w - mark[0] : mark[0]) - view.x) * px - box.clientWidth / 2, top: (mark[1] - view.y) * px - box.clientHeight / 2 });
    // Only when there is something new to point at.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mark]);

  // A line that was begun is given up when something else is wanted.
  const [was, setWas] = useState({ tool, layers: board.layers });
  if (was.tool !== tool || was.layers !== board.layers) { setWas({ tool, layers: board.layers }); setLine(null); }
  const front = layer < 0 ? 0 : layer;
  const now = line && line.layer !== front ? { ...line, layer: front } : line;

  const point = (event: { clientX: number; clientY: number }): XY => {
    const box = svg.current!.getBoundingClientRect();
    const x = view.x + (event.clientX - box.left) / px;
    return [below ? 2 * view.x + view.w - x : x, view.y + (event.clientY - box.top) / px];
  };
  const padNear = ([x, y]: XY): PadOn | undefined => laid.pads.filter((pad) => padOnLayer(pad, front, board.layers)).find((pad) => Math.abs(pad.at[0] - x) < pad.size[0] / 2 + 5 / px && Math.abs(pad.at[1] - y) < pad.size[1] / 2 + 5 / px);
  const snap = (at: XY): XY => { const pad = padNear(at); if (pad) return pad.at; const grid = 0.25; return [Math.round(at[0] / grid) * grid, Math.round(at[1] / grid) * grid]; };

  function down(event: PointerEvent<SVGSVGElement>) {
    if (event.button) return;
    const at = point(event);
    if (tool === "hole") return onHole([half(at[0]), half(at[1])]);
    if (tool === "draw") {
      const to = snap(at);
      if (!now) return setLine({ layer: front, points: [to] });
      const last = now.points[now.points.length - 1];
      if (Math.hypot(to[0] - last[0], to[1] - last[1]) < 0.05) return finish(now);
      const next = { ...now, points: [...now.points, ...bend(last, to)] };
      return padNear(at) ? finish(next) : setLine(next);
    }
    const target = event.target as Element;
    const name = (key: string) => target.closest(`[data-${key}]`)?.getAttribute(`data-${key}`);
    const [item, track, via, hole] = [name("item"), name("track"), name("via"), name("hole")];
    if (item) {
      hold.current = { id: item, x: event.clientX, y: event.clientY, moved: false, again: Boolean(picked && "item" in picked && picked.item === item) };
      svg.current!.setPointerCapture(event.pointerId);
      onPick({ item });
    } else onPick(track ? { track } : via ? { via } : hole ? { hole } : null);
  }
  function finish(done: Drawing) {
    setLine(null);
    if (done.points.length > 1) onDraw(done);
  }
  function move(event: PointerEvent<SVGSVGElement>) {
    if (tool === "draw") return setOver(snap(point(event)));
    const held = hold.current;
    if (!held || (!held.moved && Math.hypot(event.clientX - held.x, event.clientY - held.y) < SLIP)) return;
    held.moved = true;
    setDrag({ id: held.id, by: [half((event.clientX - held.x) / px) * (below ? -1 : 1), half((event.clientY - held.y) / px)] });
  }
  function up(event: PointerEvent<SVGSVGElement>) {
    const held = hold.current;
    hold.current = null;
    if (held && drag && event.type === "pointerup" && (drag.by[0] || drag.by[1])) { const { at } = laid.items.find((item) => item.id === held.id)!.place; onMove(held.id, [at[0] + drag.by[0], at[1] + drag.by[1]]); }
    setDrag(null);
    // A second tap on a part reaches what lies under it.
    if (held?.again && !held.moved && event.type === "pointerup") for (const under of document.elementsFromPoint(event.clientX, event.clientY)) for (const kind of ["track", "via"] as const) { const id = under.closest(`[data-${kind}]`)?.getAttribute(`data-${kind}`); if (id) return onPick(kind === "track" ? { track: id } : { via: id }); }
  }
  function key(event: KeyboardEvent, id: string, at: XY) {
    const by = { ArrowLeft: [below ? 1 : -1, 0], ArrowRight: [below ? -1 : 1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (by) onMove(id, [at[0] + by[0] * 0.5, at[1] + by[1] * 0.5]);
    else if (event.key === "r" || event.key === "R") onTurn(id);
    else if (event.key === "Enter" || event.key === " ") onPick({ item: id });
    else return;
    event.preventDefault();
  }
  function frameKey(event: KeyboardEvent) {
    if (event.key === "Escape" && line) setLine(null);
    else if ((event.key === "Delete" || event.key === "Backspace") && picked && !("item" in picked)) onDelete();
    else return;
    event.preventDefault();
  }
  const zoomTo = (next: number) => setZoom(Math.max(LEAST, Math.min(MOST, next)));
  const print = useMemo(() => silk(laid, circuit.own, ""), [laid, circuit.own]);
  const shown = Array.from({ length: board.layers }, (_, k) => k).filter((k) => k !== front || layer < 0);
  // The layer that is looked at lies on top, then the one nearest to the eye.
  const order = [...(below ? shown : [...shown].reverse()), ...(layer < 0 ? [] : [front])];
  const preview = now && over ? [...now.points, ...bend(now.points[now.points.length - 1], over)] : now?.points;
  const rim = path(outline(board)) + "Z";
  const middle = board.middle ? `M${board.middle / 2} 0A${board.middle / 2} ${board.middle / 2} 0 1 0 ${-board.middle / 2} 0A${board.middle / 2} ${board.middle / 2} 0 1 0 ${board.middle / 2} 0Z` : "";
  return (
    <div className="circuit-view board-view">
      <div className="circuit-tools">
        <button type="button" className="button button-secondary circuit-icon" aria-label={t("circuit.view.bigger")} onClick={() => zoomTo(px * 1.3)}><span aria-hidden="true">+</span></button>
        <button type="button" className="button button-secondary circuit-icon" aria-label={t("circuit.view.smaller")} onClick={() => zoomTo(px / 1.3)}><span aria-hidden="true">−</span></button>
        <button type="button" className="button button-secondary" onClick={() => setZoom(null)}>{t("circuit.view.fit")}</button>
        <p className="build-hint">{t(tool === "draw" ? (line ? "board.help.drawing" : "board.help.draw") : tool === "hole" ? "board.help.hole" : "board.help.move")}</p>
      </div>
      <div className="circuit-frame" ref={frame} tabIndex={0} role="region" aria-label={t("board.view.label")} onKeyDown={frameKey}>
        <svg ref={svg} className={`circuit-svg board-svg is-${tool}`} role="group" aria-label={t("board.view.label")} width={view.w * px} height={view.h * px} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => setOver(null)}>
          <g transform={below ? `translate(${2 * view.x + view.w} 0) scale(-1 1)` : undefined}>
            <path d={rim + middle} fillRule="evenodd" className="board-plate" />
            {order.map((k) => <Copper key={k} laid={laid} checked={checked} layer={k} dim={layer >= 0 && k !== front} rim={rim + middle} picked={picked && "track" in picked ? picked.track : ""} />)}
            <g className="board-print">
              {print.lines.map((one, k) => <path key={k} d={path(one.points)} strokeWidth={one.width} className={one.side === (below ? "bottom" : "top") ? "" : "is-far"} />)}
            </g>
            {board.vias.map((via) => <g key={via.id} data-via={via.id} className={picked && "via" in picked && picked.via === via.id ? "board-via is-chosen" : "board-via"}><circle cx={via.at[0]} cy={via.at[1]} r={via.across / 2} /><circle cx={via.at[0]} cy={via.at[1]} r={via.hole / 2} className="board-bore" /></g>)}
            {board.holes.map((hole) => <circle key={hole.id} data-hole={hole.id} cx={hole.at[0]} cy={hole.at[1]} r={hole.across / 2} className={picked && "hole" in picked && picked.hole === hole.id ? "board-hole is-chosen" : "board-hole"} />)}
            {laid.items.map((item) => {
              const [l, tp, r, b] = solidsOf(item).reduce((all, one) => [Math.min(all[0], one[0]), Math.min(all[1], one[1]), Math.max(all[2], one[2]), Math.max(all[3], one[3])]);
              const moved = drag?.id === item.id ? drag.by : null;
              return (
                <g key={item.id} data-item={item.id} tabIndex={0} role="button" aria-pressed={Boolean(picked && "item" in picked && picked.item === item.id)} aria-label={t("board.part.label", { mark: item.mark, name: item.need ? t(`circuit.part.${item.need.kind}`) : names.get(item.id) ?? "" })}
                  transform={moved ? `translate(${moved[0]} ${moved[1]})` : undefined} className={`board-item${picked && "item" in picked && picked.item === item.id ? " is-chosen" : ""}`} onKeyDown={(event) => key(event, item.id, item.place.at)}>
                  <rect x={l} y={tp} width={r - l} height={b - tp} className="board-room" />
                  {item.waiting && <text x={(l + r) / 2} y={tp - 0.6} textAnchor="middle" fontSize={1.8}>{item.mark}</text>}
                </g>
              );
            })}
            {/* Pads lie above the parts, so that copper is never hidden. They let the pointer through. */}
            <g className="board-pads">{laid.pads.map((pad, k) => { const by = drag?.id === pad.item ? drag.by : [0, 0]; return <Pad key={k} pad={pad} x={pad.at[0] + by[0]} y={pad.at[1] + by[1]} far={!pad.hole && pad.side !== (below ? "bottom" : "top")} />; })}</g>
            <g className="board-open">{(drag ? [] : checked?.open ?? []).map((gap, k) => <line key={k} x1={gap.from[0]} y1={gap.from[1]} x2={gap.to[0]} y2={gap.to[1]} strokeWidth={1.6 / px} />)}</g>
            {preview && preview.length > 0 && <path d={path(preview.length > 1 ? preview : [preview[0], preview[0]])} className="board-new" stroke={copperColor(front, board.layers)} strokeWidth={board.width} />}
            {mark && <circle cx={mark[0]} cy={mark[1]} r={Math.max(1.5, 16 / px)} strokeWidth={2.5 / px} className="board-mark" />}
          </g>
        </svg>
      </div>
      {tool === "draw" && line && <div className="build-row board-line"><button type="button" className="button button-primary" onClick={() => finish(now!)}>{t("board.draw.end")}</button><button type="button" className="button button-secondary" onClick={() => setLine(null)}>{t("board.draw.drop")}</button></div>}
    </div>
  );
}

const Pad = memo(function Pad({ pad, x, y, far }: { pad: PadOn; x: number; y: number; far: boolean }) {
  const [w, h] = pad.size;
  return (
    <g className={far ? "is-far" : ""}>
      <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={pad.round ? Math.min(w, h) / 2 : 0} />
      {pad.hole > 0 && <circle cx={x} cy={y} r={pad.hole / 2} className="board-bore" />}
    </g>
  );
});

/** Tracks and filled copper of one layer. */
const Copper = memo(function Copper({ laid, checked, layer, dim, rim, picked }: { laid: Laid; checked: Checked | null; layer: number; dim: boolean; rim: string; picked: string }) {
  const { board } = laid;
  const color = copperColor(layer, board.layers);
  const fill = board.fills.find((item) => item.layer === layer);
  const net = fill && laid.netOf.get(fill.pin);
  const id = `board-fill-${layer}`;
  const others = net === undefined ? [] : board.tracks.filter((track) => track.layer === layer && checked?.owner.get(track.id) !== net);
  return (
    <g className={`board-copper${dim ? " is-dim" : ""}${middleLayer(board, layer) ? " is-inside" : ""}`}>
      {net !== undefined && (
        <>
          <mask id={id} maskUnits="userSpaceOnUse" x={-board.size[0]} y={-Math.max(...board.size)} width={2 * board.size[0]} height={2 * Math.max(...board.size)}>
            <path d={rim} fillRule="evenodd" fill="#fff" stroke="#000" strokeWidth={0.8} />
            {others.map((track) => <path key={track.id} d={path(track.points)} fill="none" stroke="#000" strokeWidth={track.width + 2 * board.gap} strokeLinecap="round" strokeLinejoin="round" />)}
            {laid.pads.filter((pad) => padOnLayer(pad, layer, board.layers) && (pad.net !== net || pad.hole)).map((pad, k) => { const [w, h] = [pad.size[0] + 2 * board.gap, pad.size[1] + 2 * board.gap]; return <rect key={k} x={pad.at[0] - w / 2} y={pad.at[1] - h / 2} width={w} height={h} rx={pad.round ? Math.min(w, h) / 2 : 0} fill="#000" />; })}
            {laid.pads.filter((pad) => pad.hole && pad.net === net).map((pad, k) => { const [w, h] = [pad.size[0] / 2 + board.gap + 0.2, pad.size[1] / 2 + board.gap + 0.2]; return <path key={k} d={`M${pad.at[0] - w} ${pad.at[1]}H${pad.at[0] + w}M${pad.at[0]} ${pad.at[1] - h}V${pad.at[1] + h}`} stroke="#fff" strokeWidth={0.5} />; })}
            {board.vias.filter((via) => checked?.owner.get(via.id) !== net).map((via) => <circle key={via.id} cx={via.at[0]} cy={via.at[1]} r={via.across / 2 + board.gap} fill="#000" />)}
            {board.holes.map((hole) => <circle key={hole.id} cx={hole.at[0]} cy={hole.at[1]} r={hole.across / 2 + 0.4} fill="#000" />)}
          </mask>
          <path d={rim} fillRule="evenodd" style={{ fill: color }} mask={`url(#${id})`} className="board-fill" />
        </>
      )}
      {laid.coils.flatMap((coil) => coil.lines.filter((one) => one.layer === layer).map((one, k) => <path key={`${coil.item}${k}`} d={path(one.points)} stroke={color} strokeWidth={one.width} className="board-coil" />))}
      {laid.coils.flatMap((coil) => coil.dots.map((dot, k) => <g key={`${coil.item}d${k}`}><circle cx={dot.at[0]} cy={dot.at[1]} r={dot.across / 2} fill={color} /><circle cx={dot.at[0]} cy={dot.at[1]} r={dot.hole / 2} className="board-bore" /></g>))}
      {board.tracks.filter((track) => track.layer === layer).map((track) => <path key={track.id} data-track={track.id} d={path(track.points)} stroke={color} strokeWidth={track.width} className={`board-track${picked === track.id ? " is-chosen" : ""}`} />)}
    </g>
  );
});
export const turnOf = (place: Place): Place["turn"] => ((place.turn + 90) % 360) as Place["turn"];
