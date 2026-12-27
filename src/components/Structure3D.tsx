"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { chargeLabel, elementColor, elementRadius } from "@/lib/inside/elements";
import type { Structure } from "@/lib/inside/structures";
import { useT } from "./LocaleProvider";
import { useReducedMotion } from "./useReducedMotion";
import "./inside.css";

const SCALE = 100;
const START = { yaw: -0.48, pitch: 0.24 };
const TAP_SLOP_PX = 6;
const TURN = 0.14;
const clampPitch = (value: number) => Math.max(-Math.PI / 2, Math.min(Math.PI / 2, value));

function mix(hex: string, target: number, amount: number): string {
  const parts = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  return `rgb(${parts.map((part) => Math.round(part + (target - part) * amount)).join(" ")})`;
}

function textColor(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 130 ? "#10181a" : "#ffffff";
}

function bondOffsets(order: number): number[] {
  if (order === 3) return [-9, 0, 9];
  return order === 2 ? [-6, 6] : [0];
}

export default function Structure3D({
  structure,
  label,
  selected,
  onSelect,
}: {
  structure: Structure;
  label: string;
  selected?: number;
  onSelect?: (atomIndex: number) => void;
}) {
  const { t } = useT();
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const reducedMotion = useReducedMotion();
  const [spinChoice, setSpinChoice] = useState<boolean | null>(null);
  const spinning = structure.atoms.length > 1 && (spinChoice ?? !reducedMotion);
  const [view, setView] = useState(START);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number; moved: number; atom: number | null } | null>(null);

  useEffect(() => {
    if (!spinning || !svg.current) return;
    let frame = 0;
    let previous = 0;
    const tick = (time: number) => {
      if (previous > 0) {
        const turn = Math.min(time - previous, 50) * 0.00032;
        setView((current) => ({ ...current, yaw: current.yaw + turn }));
      }
      previous = time;
      frame = window.requestAnimationFrame(tick);
    };
    // Off screen, turning it would only drain the battery.
    const observer = new IntersectionObserver(([entry]) => {
      window.cancelAnimationFrame(frame);
      previous = 0;
      if (entry.isIntersecting) frame = window.requestAnimationFrame(tick);
    });
    observer.observe(svg.current);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [spinning]);

  const elements = useMemo(() => [...new Set(structure.atoms.map(({ el }) => el))], [structure]);
  const reach = useMemo(
    () => Math.max(...structure.atoms.map(({ el, x, y, z }) => Math.hypot(x, y, z) + elementRadius(el) * 0.6)) * SCALE + 12,
    [structure],
  );
  const crystal = structure.kind === "crystal";

  const atoms = useMemo(() => {
    const [yawCos, yawSin, pitchCos, pitchSin] = [Math.cos(view.yaw), Math.sin(view.yaw), Math.cos(view.pitch), Math.sin(view.pitch)];
    return structure.atoms.map((atom, index) => {
      const depth = -atom.x * yawSin + atom.z * yawCos;
      const near = (atom.y * pitchSin + depth * pitchCos) * SCALE;
      const shade = Math.max(0, Math.min(1, (near / reach + 1) / 2));
      return {
        index,
        atom,
        x: (atom.x * yawCos + atom.z * yawSin) * SCALE,
        y: -(atom.y * pitchCos - depth * pitchSin) * SCALE,
        z: near,
        shade,
        radius: elementRadius(atom.el) * (crystal ? 36 : 45) * (0.9 + shade * 0.15),
      };
    });
  }, [structure, view, reach, crystal]);

  const items = [
    ...structure.bonds.map((bond, index) => ({ kind: "bond" as const, z: (atoms[bond.a].z + atoms[bond.b].z) / 2, bond, index })),
    ...atoms.map((atom) => ({ kind: "atom" as const, z: atom.z, atom })),
  ].sort((a, b) => a.z - b.z);

  function onKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    const turns: Record<string, [number, number]> = {
      ArrowLeft: [-TURN, 0], ArrowRight: [TURN, 0], ArrowUp: [0, -TURN], ArrowDown: [0, TURN],
    };
    const turn = turns[event.key];
    if (!turn) return;
    event.preventDefault();
    setSpinChoice(false);
    setView((current) => ({ yaw: current.yaw + turn[0], pitch: clampPitch(current.pitch + turn[1]) }));
  }

  function onPointerDown(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return;
    // Captured pointers report the svg as their target later, so note the atom now.
    const hit = (event.target as Element).closest("[data-atom]")?.getAttribute("data-atom");
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: 0, atom: hit ? Number(hit) : null };
    setSpinChoice(false);
  }

  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    current.moved += Math.hypot(dx, dy);
    current.x = event.clientX;
    current.y = event.clientY;
    if (current.moved < TAP_SLOP_PX) return;
    setView((value) => ({ yaw: value.yaw + dx * 0.012, pitch: clampPitch(value.pitch + dy * 0.012) }));
  }

  function onPointerEnd(event: PointerEvent<SVGSVGElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    if (event.type === "pointerup" && current.moved < TAP_SLOP_PX && current.atom !== null) onSelect?.(current.atom);
  }

  return (
    <div className="structure3d">
      <svg
        ref={svg}
        className="structure3d-scene"
        viewBox={`${-reach} ${-reach} ${reach * 2} ${reach * 2}`}
        role="img"
        tabIndex={0}
        aria-label={t("ui.moleculeRotate", { label })}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onKeyDown={onKeyDown}
      >
        <defs>
          {elements.map((el) => {
            const color = elementColor(el);
            return (
              <radialGradient key={el} id={`${id}-${el}`} cx="32%" cy="26%" r="76%">
                <stop offset="0%" stopColor={mix(color, 255, 0.6)} />
                <stop offset="50%" stopColor={color} />
                <stop offset="100%" stopColor={mix(color, 0, 0.6)} />
              </radialGradient>
            );
          })}
        </defs>
        {items.map((item) => {
          if (item.kind === "bond") {
            const [a, b] = [atoms[item.bond.a], atoms[item.bond.b]];
            const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            const [px, py] = [-(b.y - a.y) / length, (b.x - a.x) / length];
            const { contact, order } = item.bond;
            return (
              <g key={`b${item.index}`} opacity={0.45 + ((a.shade + b.shade) / 2) * 0.5}>
                {bondOffsets(contact ? 1 : order).map((offset) => (
                  <line
                    key={offset}
                    x1={a.x + px * offset}
                    y1={a.y + py * offset}
                    x2={b.x + px * offset}
                    y2={b.y + py * offset}
                    stroke={contact ? "#7fa3a0" : "#d7e3e1"}
                    strokeWidth={contact ? 4 : 7}
                    strokeDasharray={contact ? "10 9" : undefined}
                    strokeLinecap="round"
                  />
                ))}
              </g>
            );
          }
          const { atom, index, x, y, radius, shade } = item.atom;
          return (
            <g key={`a${index}`} data-atom={index} opacity={0.72 + shade * 0.28}>
              {atom.open && <circle cx={x} cy={y} r={radius + 13} fill="none" stroke="#f0bd69" strokeWidth="4" strokeDasharray="7 8" />}
              {selected === index && <circle cx={x} cy={y} r={radius + 8} fill="none" stroke="#49d5c2" strokeWidth="7" />}
              <circle cx={x} cy={y} r={radius} fill={`url(#${id}-${atom.el})`} stroke="rgb(0 0 0 / 50%)" strokeWidth="2" />
              <text
                x={x}
                y={y}
                fill={textColor(elementColor(atom.el))}
                fontSize={radius * (atom.el.length > 1 ? 0.8 : 1)}
                fontWeight="700"
                textAnchor="middle"
                dominantBaseline="central"
                pointerEvents="none"
              >
                {atom.el}
                {atom.charge !== 0 && (
                  <tspan fontSize={radius * 0.55} dy={-radius * 0.35}>{chargeLabel(atom.charge).replace(/^1/, "")}</tspan>
                )}
              </text>
            </g>
          );
        })}
      </svg>
      {structure.atoms.length > 1 && (
        <div className="structure3d-controls">
          <button type="button" className="button button-secondary" aria-pressed={spinning} onClick={() => setSpinChoice(!spinning)}>
            {t("play.spin")}
          </button>
          <button type="button" className="button button-secondary" onClick={() => setView(START)}>{t("play.resetView")}</button>
        </div>
      )}
    </div>
  );
}
