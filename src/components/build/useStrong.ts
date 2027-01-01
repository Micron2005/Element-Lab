"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Shapes } from "@/lib/build/engine";
import type { Fix } from "@/lib/build/fix";
import { isCoil, loadTarget } from "@/lib/build/load";
import { applyPose, invert, isSound, type Resolved } from "@/lib/build/resolve";
import type { MeshData } from "@/lib/build/shape";
import type { Design, TestReport, Vec } from "@/lib/build/types";
import { startStrong, strongKey, type StrongEngine } from "@/lib/strong/engine";
import { trianglesOf } from "@/lib/strong/grid";
import { askFor, type Asked } from "@/lib/strong/judge";
import { faceAt } from "@/lib/strong/places";
import { seeksFixes, shown, strongReport, type Solved } from "@/lib/strong/report";
import type { ScenePart } from "./scene";

/** What the panel and the picture need to know about the solver at work. */
export interface StrongState {
  asked: Asked | null;
  solved: Solved;
  /** How far it is, 0 to 1. */
  share: number;
  /** Changes that passed so far, and whether more are being tried. */
  fixes: Fix[];
  trying: boolean;
  /** The solver has been asked and has not answered yet. */
  pending: boolean;
}

const KEEP = 12;
const fixesKey = (design: Design, key: string) => { const { kg, turn, margin, droop } = design.tests.load; return JSON.stringify([key, kg, turn, margin, droop, design.names, design.parts, design.unit]); };

/** Asks the solver about the part under load, whenever something that matters has changed. */
export function useStrong(on: boolean, design: Design, resolved: Resolved, shapes: Shapes | null) {
  const engine = useRef<StrongEngine | null>(null);
  const [answers, setAnswers] = useState<Record<string, Solved>>({});
  const [share, setShare] = useState({ key: "", share: 0 });
  const [found, setFound] = useState<{ key: string; fixes: Fix[]; done: boolean }>({ key: "", fixes: [], done: false });
  useEffect(() => {
    const made = startStrong({
      solved: (key, solved) => setAnswers((now) => Object.fromEntries([...Object.entries(now).filter(([id]) => id !== key).slice(1 - KEEP), [key, solved]])),
      share: (key, value) => setShare({ key, share: value }),
      fix: (key, fix) => setFound((now) => (now.key === key ? { ...now, fixes: [...now.fixes, fix] } : now)),
      done: (key) => setFound((now) => (now.key === key ? { ...now, done: true } : now)),
    });
    engine.current = made;
    return () => { made.stop(); engine.current = null; };
  }, []);

  const { asked, key, mesh, part } = useMemo(() => {
    const target = on ? loadTarget(design, resolved) : undefined;
    // Another weight or margin leaves every shape as it was.
    const fresh = shapes && (shapes.design === design || (shapes.design.parts === design.parts && shapes.design.names === design.names && shapes.design.unit === design.unit));
    // A coil spring is worked out by its own formulas: the bricks cannot follow its wire, so they are not asked.
    const shape = target && isSound(target) && fresh && !isCoil(target) ? shapes.parts.find((item) => item.id === target.id && item.volume !== undefined && item.mesh.triangles.length) : undefined;
    const about = target && shape ? askFor(design, target, shape.mesh) : null;
    return { asked: about, key: about && target && shape ? strongKey(design, target, shape.key) : "", mesh: shape?.mesh, part: target?.id ?? "" };
  }, [on, design, resolved, shapes]);
  const solved = answers[key] ?? null;
  const wanted = Boolean(key) && !solved && !(asked!.lasting && asked!.stock.longTerm === null);
  const now = useRef({ design, mesh });
  useEffect(() => { now.current = { design, mesh }; }, [design, mesh]);
  useEffect(() => {
    if (!wanted) return;
    // Waits until the typing stops: each start throws away the work before it.
    const timer = window.setTimeout(() => { if (now.current.mesh) engine.current?.judge(key, now.current.design, part, now.current.mesh); }, 350);
    return () => window.clearTimeout(timer);
  }, [wanted, key, part]);

  const id = fixesKey(design, key);
  const mine = found.key === id ? found : null;
  const state: StrongState = { asked, solved, share: share.key === key ? share.share : 0, fixes: mine?.fixes ?? [], trying: !mine?.done, pending: wanted };
  /** Looks for changes once a part that only the solver can judge has failed. */
  const seek = (report: TestReport) => Boolean(solved) && seeksFixes(report);
  return { state, id, seek, find: () => { if (found.key === id) return; setFound({ key: id, fixes: [], done: false }); engine.current?.fixes(id, now.current.design, part); } };
}

/** The part under load as the picture shows it: bent and coloured, or with the faces that were chosen. */
export function paintedPart(design: Design, part: ScenePart, strong: StrongState, choosing: "held" | "where" | null): { part: ScenePart; times: number; move: (at: Vec) => Vec } | null {
  const { asked, solved } = strong;
  if (choosing) {
    const tri = trianglesOf(part.mesh);
    const faces = (spots: Vec[] | undefined) => new Set((spots ?? []).flatMap((at) => [...faceAt(tri, at)]));
    const { heldAt, whereAt, held, where } = design.tests.load;
    const [a, b] = [faces(held === "picked" ? heldAt : []), faces(where === "picked" ? whereAt : [])];
    const { points, triangles } = part.mesh;
    const own = new Float32Array(triangles.length * 6);
    triangles.forEach((p, i) => own.set(points.subarray(p * 6, p * 6 + 6), i * 6));
    const paint = Float32Array.from(triangles, (_, i) => { const t = Math.floor(i / 3); return a.has(t) ? -1 : b.has(t) ? -2 : 0; });
    return { part: { ...part, key: `${part.key}:faces:${JSON.stringify([heldAt, whereAt])}`, mesh: { points: own, triangles: Uint32Array.from(triangles, (_, i) => i) }, paint }, times: 0, move: (at) => at };
  }
  if (!asked || !solved || "trouble" in solved) return null;
  const size = Math.max(...trianglesOf(part.mesh).high.map((v, i) => v - trianglesOf(part.mesh).low[i]));
  const report = strongReport(design, asked, solved);
  const view = shown(design, asked, solved, report.worstUsed ?? 1, size);
  const { at, out } = solved.field;
  const rest = new Float32Array(at.length * 2);
  for (let i = 0; i < at.length; i += 3) { rest.set(at.subarray(i, i + 3), i * 2); rest.set(out.subarray(i, i + 3), i * 2 + 3); }
  const move = (world: Vec): Vec => {
    // The mark goes along with the place it marks.
    const home = applyPose(invert(part.pose), world);
    let [best, far] = [0, Infinity];
    for (let i = 0; i < at.length; i += 3) { const d = (at[i] - home[0]) ** 2 + (at[i + 1] - home[1]) ** 2 + (at[i + 2] - home[2]) ** 2; if (d < far) [best, far] = [i / 3, d]; }
    return applyPose(part.pose, [view.points[best * 6], view.points[best * 6 + 1], view.points[best * 6 + 2]]);
  };
  const { kg, turn, margin } = design.tests.load;
  return { part: { ...part, key: `${part.key}:bent:${solved.ms}:${kg}:${turn}:${margin}`, mesh: { points: view.points, triangles: view.triangles }, paint: view.used, rest }, times: view.times, move };
}

/** Adds the face under a tap to those chosen, or takes it away again. */
export function toggleFace(mesh: MeshData, spots: Vec[], at: Vec): Vec[] {
  const tri = trianglesOf(mesh);
  const face = faceAt(tri, at);
  const others = spots.filter((spot) => { const other = faceAt(tri, spot); return ![...other].some((t) => face.has(t)); });
  return others.length < spots.length ? others : [...spots, at.map((v) => Number(v.toFixed(3))) as Vec].slice(-24);
}
