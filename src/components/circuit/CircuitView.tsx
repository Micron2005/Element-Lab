"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { partDef, type PartDef } from "@/lib/circuit/catalog";
import type { PartState } from "@/lib/circuit/engine";
import { pinName, showAmount } from "@/lib/circuit/format";
import { roomOf, shapeOf, spotOf, STEP, type Spot } from "@/lib/circuit/layout";
import { pinOf, type Circuit, type CircuitPart, type Wire } from "@/lib/circuit/types";
import { wireFlows, wireTones, type Tone, type WireFlow } from "@/lib/circuit/view";
import { useT } from "../LocaleProvider";
import { marksInside, PartArt, STILL, type Show } from "./art";
import { useNow, type Readings } from "./useLive";

export type Chosen = { part: string } | { wire: string } | null;
const LEAST = 0.35;
const MOST = 2.5;
/** How near a tap must be to a pin, in pixels on the screen. A finger is less exact than a mouse. */
const NEAR = { mouse: 11, touch: 22 };
const SLIP = 5;

const TONES = ["#4fc3f7", "#ffd54f", "#81c784", "#ba8cff", "#ff9e57", "#f48fb1", "#4dd0c0", "#c5d86d"];
const toneOf = (tone: Tone | undefined) => (tone === "plus" ? "#ff6a5e" : tone === "minus" ? "#93a4aa" : TONES[(tone ?? 0) % TONES.length]);
const OUT: Record<Spot["side"], [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };

interface Line {
  d: string;
  /** The middle of it, where its volts are written. */
  at: [number, number];
}
const straight = (points: [number, number][], at: [number, number]): Line => ({ d: `M${points.map((point) => point.join(" ")).join("L")}`, at });

/** Round like a jumper wire, or square like a drawn diagram. A wire that has to go back hangs below the parts instead of running behind them. */
function lineOf(a: Spot, b: Spot, square: boolean, lane: number): Line {
  const [ax, ay, bx, by] = [a.x * STEP, a.y * STEP, b.x * STEP, b.y * STEP];
  const [[adx, ady], [bdx, bdy]] = [OUT[a.side], OUT[b.side]];
  const back = [adx * (bx - ax) < 0, bdx * (ax - bx) < 0];
  if (!square) {
    const far = Math.hypot(bx - ax, by - ay);
    const reach = Math.min(80, 16 + far * 0.3);
    const hang = back.some(Boolean) ? Math.min(150, 36 + Math.abs(bx - ax) * 0.3) + (lane % 4) * 7 : 0;
    const [c, e] = [[ax + adx * (back[0] ? Math.max(48, reach) : reach), ay + ady * reach + (adx ? hang * (back[0] ? 1 : 0.6) : 0)], [bx + bdx * (back[1] ? Math.max(48, reach) : reach), by + bdy * reach + (bdx ? hang * (back[1] ? 1 : 0.6) : 0)]];
    return { d: `M${ax} ${ay}C${c.join(" ")} ${e.join(" ")} ${bx} ${by}`, at: [(ax + 3 * c[0] + 3 * e[0] + bx) / 8, (ay + 3 * c[1] + 3 * e[1] + by) / 8] };
  }
  const out = STEP * (1 + (lane % 3) * 0.6);
  const [cx, cy, dx, dy] = [ax + adx * out, ay + ady * out, bx + bdx * out, by + bdy * out];
  // Leave each pin straight, then turn as few times as it takes.
  if (adx && bdx) {
    const beside = adx === bdx && Math.abs(ax - bx) < 9 * STEP;
    if (back.some(Boolean) && !beside) {
      const low = Math.max(ay, by) + STEP * (4 + (lane % 4) * 0.8);
      return straight([[ax, ay], [cx, ay], [cx, low], [dx, low], [dx, by], [bx, by]], [(cx + dx) / 2, low]);
    }
    const mid = adx === bdx ? (adx > 0 ? Math.max(cx, dx) : Math.min(cx, dx)) : (cx + dx) / 2;
    return straight([[ax, ay], [mid, ay], [mid, by], [bx, by]], [mid, (ay + by) / 2]);
  }
  if (ady && bdy) {
    const mid = ady === bdy ? (ady > 0 ? Math.max(cy, dy) : Math.min(cy, dy)) : (cy + dy) / 2;
    return straight([[ax, ay], [ax, mid], [bx, mid], [bx, by]], [(ax + bx) / 2, mid]);
  }
  return adx ? straight([[ax, ay], [cx, ay], [cx, dy], [bx, dy], [bx, by]], [(cx + bx) / 2, dy]) : straight([[ax, ay], [ax, cy], [dx, cy], [dx, by], [bx, by]], [(ax + dx) / 2, cy]);
}

/** Seven speeds, from a thousandth of a milliamp to amps. */
const speedOf = (amps: number) => { const size = Math.abs(amps); return size < 5e-6 ? 0 : Math.sign(amps) * Math.max(1, Math.min(7, Math.round(Math.log10(size) + 6))); };
const round = (value: number, step: number) => Math.round(value / step) * step;

function showOf(part: CircuitPart, def: PartDef | undefined, state: PartState | undefined, going: boolean, locale: string): Show {
  const closed = part.options.closed === "yes" || part.options.tilted === "yes";
  if (!state || state.broken) return { ...STILL, on: closed, angle: 90 };
  const { read } = state;
  const rpm = read.rpm ?? 0;
  return {
    light: round(Math.min(1, Math.sqrt(Math.max(0, read.light ?? read.glow ?? 0))), 0.04),
    ...(read.red === undefined ? {} : { rgb: [read.red, read.green, read.blue].map((level) => round(Math.min(1, Math.sqrt(level)), 0.05)) as [number, number, number] }),
    spin: going && Math.abs(rpm) > 1 ? Math.sign(rpm) * Math.max(1, Math.min(8, Math.round(Math.log2(Math.abs(rpm)) - 4))) : 0,
    angle: round(def?.moves === "flips" ? read.way : read.angle ?? 90, 1), out: def?.far && read.way !== undefined ? round(def.moves === "voice" ? 0.5 + read.way / def.far : read.way / def.far, 0.04) : 0,
    on: closed || read.pulled === 1 || read.sound === 1 || (def?.look === "module" && read.on === 1) || (part.kind === "relay" && read.pulled === 1), blown: read.blown === 1,
    ...(state.show && state.show !== "same" ? { shown: state.show } : {}),
    text: part.kind === "bench" ? showAmount(read.volts ?? 0, "V", locale) : "",
  };
}

export default function CircuitView({ circuit, names, readings, going, symbols, volts, chosen, onChoose, onMove, onJoin, onDelete, onPress, onToggle }: {
  circuit: Circuit;
  names: Map<string, string>;
  readings: Readings;
  going: boolean;
  symbols: boolean;
  volts: boolean;
  chosen: Chosen;
  onChoose: (chosen: Chosen) => void;
  onMove: (id: string, at: [number, number]) => void;
  onJoin: (a: string, b: string) => void;
  onDelete: (chosen: Chosen) => void;
  onPress: (id: string, down: boolean) => void;
  onToggle: (id: string) => void;
}) {
  const { t } = useT();
  const frame = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<[number, number]>([0, 0]);
  const [zoom, setZoom] = useState<number | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; at: [number, number] } | null>(null);
  const [band, setBand] = useState<[number, number] | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const hold = useRef<{ kind: "pin"; ref: string; x: number; y: number; moved: boolean } | { kind: "part"; id: string; x: number; y: number; at: [number, number]; moved: boolean; pressing: boolean } | null>(null);

  const placed = useMemo(() => (drag ? { ...circuit, parts: circuit.parts.map((part) => (part.id === drag.id ? { ...part, at: drag.at } : part)) } : circuit), [circuit, drag]);
  // A pin that went away with its part or a changed setting cannot still be waiting for a wire.
  const start = from && spotOf(placed, from) ? from : null;
  // The paper does not change size under a part that is being dragged.
  const area = useMemo(() => {
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const part of circuit.parts) {
      const [w, h] = roomOf(circuit, part);
      [left, top, right, bottom] = [Math.min(left, part.at[0] - w), Math.min(top, part.at[1] - h), Math.max(right, part.at[0] + w), Math.max(bottom, part.at[1] + h)];
    }
    if (left > right) [left, top, right, bottom] = [-10, -8, 10, 8];
    return { left, top, right: right + 1, bottom: bottom + 2 };
  }, [circuit]);
  const fit = Math.max(LEAST, Math.min(1.35, size[0] / ((area.right - area.left + 4) * STEP) || 1, size[1] / ((area.bottom - area.top + 4) * STEP) || 1));
  const scale = zoom ?? fit;
  // At least as big as the frame, with room to move things out to every side.
  const px = STEP * scale;
  const pad = [Math.max(2, (size[0] / px - (area.right - area.left)) / 2 - 0.1), Math.max(2, (size[1] / px - (area.bottom - area.top)) / 2 - 0.1)];
  const extra = zoom === null ? 0 : 8;
  const view = { x: area.left - pad[0] - extra, y: area.top - pad[1] - extra, w: area.right - area.left + 2 * (pad[0] + extra), h: area.bottom - area.top + 2 * (pad[1] + extra) };

  useEffect(() => {
    const box = frame.current!;
    const watch = new ResizeObserver(() => setSize([box.clientWidth, box.clientHeight]));
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  // The browser would scroll the page and take the finger away. Beside the parts it still does.
  useEffect(() => {
    const box = svg.current!;
    const keep = (event: TouchEvent) => { if (hold.current) event.preventDefault(); };
    box.addEventListener("touchstart", keep, { passive: false });
    return () => box.removeEventListener("touchstart", keep);
  }, []);
  // Zooming keeps the middle in the middle, and new room on the left or top does not push what is seen away.
  const seen = useRef({ x: view.x, y: view.y, px });
  useLayoutEffect(() => {
    const box = frame.current!;
    const was = seen.current;
    const [cx, cy] = [was.x + (box.scrollLeft + box.clientWidth / 2) / was.px, was.y + (box.scrollTop + box.clientHeight / 2) / was.px];
    box.scrollLeft = (cx - view.x) * px - box.clientWidth / 2;
    box.scrollTop = (cy - view.y) * px - box.clientHeight / 2;
    seen.current = { x: view.x, y: view.y, px };
  }, [view.x, view.y, px]);

  const point = (event: { clientX: number; clientY: number }): [number, number] => { const box = svg.current!.getBoundingClientRect(); return [view.x + (event.clientX - box.left) / px, view.y + (event.clientY - box.top) / px]; };
  const pins = useMemo(() => placed.parts.flatMap((part) => (partDef(part.kind, placed.own)?.pins(part) ?? []).map((pin) => { const ref = `${part.id}.${pin.id}`; return { ref, spot: spotOf(placed, ref)! }; })), [placed]);
  const pinNear = ([x, y]: [number, number], how: string, not?: string, onPart = false) => {
    let best: string | null = null;
    // On the body of a part only its very edge is a pin, or a small part on a phone could not be picked at all.
    let near = Math.max(Math.min((how === "mouse" ? NEAR.mouse : NEAR.touch) / px, onPart ? 1.1 : Infinity), 0.6);
    for (const { ref, spot } of pins) {
      const far = Math.hypot(spot.x - x, spot.y - y);
      if (ref !== not && far < near) [best, near] = [ref, far];
    }
    return best;
  };

  function down(event: PointerEvent<SVGSVGElement>) {
    if (event.button) return;
    const at = point(event);
    const target = event.target as Element;
    const id = target.closest("[data-part]")?.getAttribute("data-part");
    const ref = pinNear(at, event.pointerType, undefined, Boolean(id));
    const wire = target.closest("[data-wire]")?.getAttribute("data-wire");
    if (ref) {
      hold.current = { kind: "pin", ref, x: event.clientX, y: event.clientY, moved: false };
      svg.current!.setPointerCapture(event.pointerId);
      event.preventDefault();
    } else if (id) {
      const part = circuit.parts.find((item) => item.id === id)!;
      const pressing = part.kind === "button";
      hold.current = { kind: "part", id, x: event.clientX, y: event.clientY, at: part.at, moved: false, pressing };
      svg.current!.setPointerCapture(event.pointerId);
      if (pressing) onPress(id, true);
      onChoose({ part: id });
    } else if (wire) onChoose({ wire });
    else if (from) setFrom(null);
  }
  function move(event: PointerEvent<SVGSVGElement>) {
    const now = hold.current;
    if (!now) {
      if (event.pointerType === "mouse") setOver(pinNear(point(event), "mouse", undefined, Boolean((event.target as Element).closest("[data-part]"))));
      return;
    }
    if (!now.moved && Math.hypot(event.clientX - now.x, event.clientY - now.y) < SLIP) return;
    now.moved = true;
    if (now.kind === "pin") {
      const at = point(event);
      setFrom(now.ref);
      setBand(at);
      setOver(pinNear(at, event.pointerType, now.ref));
      return;
    }
    if (now.pressing) onPress(now.id, false);
    now.pressing = false;
    setDrag({ id: now.id, at: [Math.round(now.at[0] + (event.clientX - now.x) / px), Math.round(now.at[1] + (event.clientY - now.y) / px)] });
  }
  function up(event: PointerEvent<SVGSVGElement>) {
    const now = hold.current;
    hold.current = null;
    setBand(null);
    setOver(null);
    if (!now) return;
    if (now.kind === "part") {
      if (now.pressing) onPress(now.id, false);
      if (drag && event.type === "pointerup") onMove(now.id, drag.at);
      else if (!now.moved && event.type === "pointerup") onToggle(now.id);
      setDrag(null);
      return;
    }
    const target = now.moved ? pinNear(point(event), event.pointerType, now.ref) : now.ref;
    if (event.type !== "pointerup") return setFrom(null);
    if (now.moved) {
      if (target) onJoin(now.ref, target);
      setFrom(null);
    } else if (!from) setFrom(now.ref);
    else {
      if (from !== now.ref) onJoin(from, now.ref);
      setFrom(null);
    }
  }
  function key(event: KeyboardEvent<SVGGElement>, part: CircuitPart) {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (by) onMove(part.id, [part.at[0] + by[0], part.at[1] + by[1]]);
    else if (event.key === "Enter" || event.key === " ") onChoose({ part: part.id });
    else if (event.key === "Delete" || event.key === "Backspace") onDelete({ part: part.id });
    else return;
    event.preventDefault();
  }
  const say = (ref: string) => { const [id, pin] = pinOf(ref); const part = circuit.parts.find((item) => item.id === id); return part ? t("circuit.pinOf", { pin: pinName(circuit, part, pin, t), part: names.get(id) ?? "" }) : ""; };
  const spot = start ? spotOf(placed, start) : null;
  const tip = over && !band ? over : null;

  return (
    <div className="circuit-view">
      <div className="circuit-frame" ref={frame} onKeyDown={(event) => { if (event.key === "Escape") setFrom(null); }}>
        <svg ref={svg} width={view.w * px} height={view.h * px} viewBox={`${view.x * STEP} ${view.y * STEP} ${view.w * STEP} ${view.h * STEP}`} role="group" aria-label={t("circuit.view.label")}
          style={{ "--big": Math.min(1.7, Math.max(1, 0.95 / scale)) } as CSSProperties}
          className={`circuit-svg${start ? " is-joining" : ""}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => setOver(null)}>
          <defs><pattern id="circuit-dots" width={STEP * 2} height={STEP * 2} patternUnits="userSpaceOnUse"><circle cx={STEP} cy={STEP} r={0.9} fill="#2a3d42" /></pattern></defs>
          <rect x={view.x * STEP} y={view.y * STEP} width={view.w * STEP} height={view.h * STEP} fill="url(#circuit-dots)" />
          <Moving circuit={placed} names={names} readings={readings} going={going} symbols={symbols} volts={volts} chosen={chosen} onKey={key} onFocusPart={(id) => { if (!hold.current) onChoose({ part: id }); }} />
          <g className="circuit-pins" aria-hidden="true">
            {pins.map(({ ref, spot: at }) => <circle key={ref} cx={at.x * STEP} cy={at.y * STEP} r={ref === start || ref === over ? 6.5 : 4} className={`circuit-pin${ref === start ? " is-start" : ref === over ? " is-over" : ""}`} />)}
          </g>
          {spot && band && <path d={`M${spot.x * STEP} ${spot.y * STEP}L${band[0] * STEP} ${band[1] * STEP}`} className="circuit-band" aria-hidden="true" />}
          {tip && spotOf(placed, tip) && <Tip at={spotOf(placed, tip)!} text={say(tip)} scale={scale} />}
        </svg>
      </div>
      <div className="circuit-tools">
        <button type="button" className="button button-secondary circuit-icon" aria-label={t("circuit.view.smaller")} disabled={scale <= LEAST} onClick={() => setZoom(Math.max(LEAST, scale / 1.3))}><span aria-hidden="true">−</span></button>
        <button type="button" className="button button-secondary circuit-icon" aria-label={t("circuit.view.bigger")} disabled={scale >= MOST} onClick={() => setZoom(Math.min(MOST, scale * 1.3))}><span aria-hidden="true">+</span></button>
        <button type="button" className="button button-secondary" disabled={zoom === null} onClick={() => setZoom(null)}>{t("circuit.view.fit")}</button>
        <p className="build-hint" role="status">{start ? t("circuit.view.from", { pin: say(start) }) : t("circuit.view.hint")}</p>
      </div>
    </div>
  );
}

function Tip({ at, text, scale }: { at: Spot; text: string; scale: number }) {
  const big = 12 / scale;
  return <text x={at.x * STEP} y={at.y * STEP - 14 / scale} fontSize={big} textAnchor="middle" className="circuit-tip" aria-hidden="true">{text}</text>;
}

/** Everything the readings change. */
function Moving({ circuit, names, readings, going, symbols, volts, chosen, onKey, onFocusPart }: {
  circuit: Circuit; names: Map<string, string>; readings: Readings; going: boolean; symbols: boolean; volts: boolean; chosen: Chosen;
  onKey: (event: KeyboardEvent<SVGGElement>, part: CircuitPart) => void; onFocusPart: (id: string) => void;
}) {
  const { locale, t } = useT();
  const now = useNow(readings);
  const tones = useMemo(() => wireTones(circuit), [circuit]);
  const flows = useMemo(() => wireFlows(circuit, now.parts), [circuit, now.parts]);
  // One label for each net: on its longest wire, where there is most room.
  const labels = useMemo(() => {
    const best = new Map<Tone, { id: string; long: number }>();
    for (const wire of circuit.wires) {
      const [a, b] = [spotOf(circuit, wire.a), spotOf(circuit, wire.b)];
      const tone = tones.get(wire.id)!;
      if (!a || !b || tone === "minus") continue;
      const long = Math.hypot(a.x - b.x, a.y - b.y);
      if (long > 3 && long > (best.get(tone)?.long ?? 0)) best.set(tone, { id: wire.id, long });
    }
    return new Set([...best.values()].map((item) => item.id));
  }, [circuit, tones]);
  const partId = chosen && "part" in chosen ? chosen.part : null;
  const wireId = chosen && "wire" in chosen ? chosen.wire : null;
  return (
    <>
      <g>
        {circuit.wires.map((wire, k) => {
          const flow = flows.get(wire.id);
          return <WireLine key={wire.id} circuit={circuit} wire={wire} tone={tones.get(wire.id)} speed={going ? speedOf(flow?.amps ?? 0) : 0} square={symbols} lane={k} chosen={wire.id === wireId || (partId !== null && (pinOf(wire.a)[0] === partId || pinOf(wire.b)[0] === partId))} picked={wire.id === wireId}
            label={flow && now.t > 0 && (wire.id === wireId ? labelOf(flow, locale) : volts && labels.has(wire.id) ? showAmount(round(flow.volts, 0.01), "V", locale) : "") || ""} />;
        })}
      </g>
      {circuit.parts.map((part) => {
        const state = now.parts[part.id];
        const show = showOf(part, partDef(part.kind, circuit.own), state, going, locale);
        return <PartOnDesk key={part.id} circuit={circuit} part={part} name={names.get(part.id) ?? ""} show={show} shown={JSON.stringify({ ...show, shown: undefined })} broken={state?.broken ?? false} hot={state && state.temp > 60 ? showAmount(round(state.temp, 1), "°C", locale) : ""} symbols={symbols} chosen={part.id === partId}
          words={t("circuit.view.part", { part: names.get(part.id) ?? "", state: t(state?.broken ? "circuit.view.broken" : "circuit.view.ok") }) + (show.text ? ` ${show.text}` : "")} onKey={onKey} onFocusPart={onFocusPart} />;
      })}
    </>
  );
}
const labelOf = (flow: WireFlow, locale: string) => `${showAmount(flow.volts, "V", locale)} · ${showAmount(Math.abs(flow.amps), "A", locale)}`;

const WireLine = memo(function WireLine({ circuit, wire, tone, speed, square, lane, chosen, picked, label }: { circuit: Circuit; wire: Wire; tone: Tone | undefined; speed: number; square: boolean; lane: number; chosen: boolean; picked: boolean; label: string }) {
  const [a, b] = [spotOf(circuit, wire.a), spotOf(circuit, wire.b)];
  if (!a || !b) return null;
  const { d, at } = lineOf(a, b, square, lane);
  return (
    <g data-wire={wire.id} aria-hidden="true">
      <path d={d} className="circuit-reach" />
      <path d={d} className={`circuit-wire${chosen ? " is-near" : ""}${picked ? " is-chosen" : ""}`} stroke={toneOf(tone)} strokeWidth={square ? 2 : 3.6} />
      {speed !== 0 && <path d={d} className={`circuit-flow is-${Math.abs(speed)}${speed < 0 ? " is-back" : ""}`} />}
      {label && <text x={at[0]} y={at[1] - 5} className="circuit-volts">{label}</text>}
    </g>
  );
});

interface OnDesk {
  circuit: Circuit; part: CircuitPart; name: string; show: Show; shown: string; broken: boolean; hot: string; symbols: boolean; chosen: boolean; words: string;
  onKey: (event: KeyboardEvent<SVGGElement>, part: CircuitPart) => void; onFocusPart: (id: string) => void;
}
const PartOnDesk = memo(function PartOnDesk({ circuit, part, name, show, broken, hot, symbols, chosen, words, onKey, onFocusPart }: OnDesk) {
  const def = partDef(part.kind, circuit.own);
  if (!def) return null;
  const shape = shapeOf(def, part);
  const [w, h] = [shape.w * STEP, shape.h * STEP];
  const [, room] = roomOf(circuit, part);
  const pins = def.pins(part);
  const inside = marksInside(def, symbols);
  // Words stay upright when the part is turned.
  const upright = part.turn ? `rotate(${-part.turn})` : undefined;
  const place = `translate(${part.at[0] * STEP} ${part.at[1] * STEP})`;
  return (
    <>
    <g data-part={part.id} transform={place} className={`circuit-part${chosen ? " is-chosen" : ""}${broken ? " is-broken" : ""}`} tabIndex={0} role="button" aria-label={words} aria-pressed={chosen} onKeyDown={(event) => onKey(event, part)} onFocus={() => onFocusPart(part.id)}>
      <g transform={part.turn ? `rotate(${part.turn})` : undefined}>
        <rect x={-w / 2 - 6} y={-h / 2 - 6} width={w + 12} height={h + 12} rx={8} className="circuit-body" />
        {(inside || (def.group === "power" && !symbols)) && pins.map((pin) => { const spot = shape.pins[pin.id]; const [dx, dy] = OUT[spot.side]; return <path key={pin.id} d={`M${spot.x * STEP} ${spot.y * STEP}l${-dx * STEP} ${-dy * STEP}`} stroke="#a9b4b8" strokeWidth={symbols ? 1.8 : 3} />; })}
        <PartArt part={part} def={def} shape={shape} show={show} symbols={symbols} />
      </g>
      {broken && !symbols && <ellipse rx={Math.min(w, 60) / 2} ry={Math.min(h, 48) / 2} fill="url(#cs-burnt)" className="circuit-burnt" />}
      {broken && <path d="M-15 -15L15 15M15 -15L-15 15" className="circuit-cross" />}
    </g>
    <g transform={place} className="circuit-words" aria-hidden="true">
      <g transform={part.turn ? `rotate(${part.turn})` : undefined}>
        {pins.map((pin) => {
          if (!pin.mark) return null;
          const spot = shape.pins[pin.id];
          const [dx, dy] = OUT[spot.side];
          // On a board the names stand beside its rows of sockets.
          const off = inside ? (def.look === "board" && !symbols ? -1.95 : -1.35) : 0.9;
          const [x, y] = inside ? [(spot.x + dx * off) * STEP, (spot.y + dy * off) * STEP] : dx ? [(spot.x - dx * 0.3) * STEP, spot.y * STEP - 8] : [spot.x * STEP, (spot.y - dy) * STEP];
          return <text key={pin.id} transform={`translate(${x} ${y})${upright ? ` ${upright}` : ""}`} dy={3.4} textAnchor={part.turn || !inside || dy ? "middle" : dx > 0 ? "end" : "start"} className="circuit-mark">{pin.mark}</text>;
        })}
      </g>
      <text y={(room - 0.35) * STEP + 6} textAnchor="middle" className="circuit-name">{name}</text>
      {hot && !broken && <text y={-(room - 0.6) * STEP} textAnchor="middle" className="circuit-hot">{hot}</text>}
    </g>
    </>
  );
}, (a, b) => a.part === b.part && a.shown === b.shown && a.show.shown === b.show.shown && a.name === b.name && a.broken === b.broken && a.hot === b.hot && a.symbols === b.symbols && a.chosen === b.chosen && a.words === b.words && a.circuit.own === b.circuit.own);
