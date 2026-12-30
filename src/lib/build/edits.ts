import { seatsFor } from "./clean";
import { newCopies, newId, newPart, newStep, tidy } from "./doc";
import { closureGap } from "./fit";
import { setSize } from "./fix";
import { boundsOf, reach } from "./making";
import { DRAWN_MOST } from "./outline";
import { FINE_KINDS, kindDef, SITS_ON } from "./parts";
import { MM_PER, resolveDesign } from "./resolve";
import type { Copies, Design, JoinKind, Part, QuickKind, Step, StepKind } from "./types";

export const patchPart = (design: Design, id: string, patch: Partial<Part>): Design =>
  ({ ...design, parts: design.parts.map((part) => (part.id === id ? { ...part, ...patch } : part)) });

export const joinBetween = (design: Design, a: string, b: string) => design.joins.find((join) => (join.a === a && join.b === b) || (join.a === b && join.b === a));

export function setJoin(design: Design, a: string, b: string, kind: JoinKind): Design {
  const old = joinBetween(design, a, b);
  return { ...design, joins: old ? design.joins.map((join) => (join === old ? { ...join, kind } : join)) : [...design.joins, { id: newId(), a, b, kind, glue: "epoxy" }] };
}

/** Sizes a cap, nozzle or lid from what it sits on, leaving room to go in. */
export function sizeToFit(design: Design, id: string): Design {
  const resolved = resolveDesign(design);
  const closure = resolved.byId.get(id);
  const on = closure?.part.seat ? resolved.byId.get(closure.part.seat.on) : undefined;
  const step = closure?.part.steps.find((item) => !item.hidden);
  const base = on?.steps[0];
  if (!step || !base || SITS_ON[step.kind] !== base.kind) return design;
  let next = design;
  const set = (key: string, mm: number) => { next = setSize(next, step.id, key, mm); };
  if (base.kind === "tube") {
    const bore = base.v.outside - 2 * base.v.wall;
    set("fits", Math.max(0.5, bore - 0.2));
    set("flange", base.v.outside);
    const now = resolveDesign(next).byId.get(id)!;
    const deep = base.v.length - base.v.floor;
    if (now.steps[0]?.v.plug > deep) set("plug", deep / 2);
  } else {
    set("length", base.v.length);
    set("width", base.v.width);
    const gap = closureGap(resolveDesign(next).byId.get(on!.id)!, resolveDesign(next).byId.get(id)!);
    set("inset", gap ? gap.best : base.v.wall + 0.2);
  }
  return next;
}

export function seatOn(design: Design, id: string, seat: Part["seat"]): Design {
  const before = design.parts.find((part) => part.id === id);
  let next = patchPart(design, id, { seat });
  if (before?.seat && before.seat.on !== seat?.on) next = { ...next, joins: next.joins.filter((join) => join !== joinBetween(next, id, before.seat!.on)) };
  if (!seat || before?.seat?.on === seat.on) return next;
  const kind = before?.steps[0]?.kind;
  return sizeToFit(setJoin(next, seat.on, id, kind === "lid" ? "push-fit" : "screwed"), id);
}

/** Adds a part beside the others, or on the end it was made for. */
export function addPart(design: Design, kind: QuickKind, name: string): { design: Design; part: Part } {
  const taken = new Set(design.parts.map((part) => part.name));
  let called = name;
  for (let i = 2; taken.has(called); i += 1) called = `${name} ${i}`;
  const last = design.parts[design.parts.length - 1];
  const part = newPart(called, newStep(kind, design.unit), last ? { material: last.material, making: last.making } : {});
  const next: Design = { ...design, parts: [...design.parts, part] };
  for (const other of seatsFor(next, part)) {
    const used = design.parts.filter((item) => item.seat?.on === other.id).map((item) => item.seat!.end);
    const open = resolveDesign(design).byId.get(other.id)?.steps[0];
    const end = !used.includes("top") ? "top" as const : open?.kind === "tube" && open.v.floor === 0 && !used.includes("bottom") ? "bottom" as const : null;
    if (end) return { design: seatOn(next, part.id, { on: other.id, end }), part };
  }
  let edge = -Infinity;
  const resolved = resolveDesign(next);
  for (const item of resolved.parts) {
    if (item.id === part.id || !item.steps.length) continue;
    edge = Math.max(edge, item.pose.t[0] + (item.steps[0].kind === "bracket" ? item.steps[0].v.arm : Math.max(...reach(item.steps[0])) / 2));
  }
  const own = resolved.byId.get(part.id)!.steps[0];
  const x = edge === -Infinity ? 0 : Math.ceil(edge + 10 + (kind === "bracket" ? 0 : reach(own)[0] / 2));
  return { design: patchPart(next, part.id, { at: [tidy(x / MM_PER[design.unit]), "0", "0"] }), part };
}

/** Adds a step, with a hole starting where it goes right through. */
export function addStep(design: Design, partId: string, kind: StepKind, op: "add" | "cut", other = ""): { design: Design; step: string } {
  const step = { ...newStep(kind, design.unit), op: kind !== "part" && kindDef(kind).cutOnly ? "cut" as const : op };
  if (kind === "part") step.options = { part: other };
  const base = resolveDesign(design).byId.get(partId)?.steps[0];
  if (kind === "hole" && base) {
    const [, , height] = reach(base);
    const across = ["tube", "tank", "ring", "cap", "nozzle"].includes(base.kind) ? "x" : "z";
    const size = (mm: number) => tidy(mm / MM_PER[design.unit]);
    step.options = { along: across };
    step.sizes.depth = size(Math.ceil(Math.max(...reach(base)) * 2 + 2));
    if (across === "x") step.at = ["0", "0", size(base.kind === "cap" || base.kind === "nozzle" ? base.v.thick / 2 : height / 2)];
    if (base.kind === "bracket") step.at = [size(base.v.arm * 0.7), "0", "0"];
  }
  if (base && FINE_KINDS.includes(kind as QuickKind)) {
    // Finer things start where they can be seen: on top of the part, or cut into its top.
    const size = (mm: number) => tidy(mm / MM_PER[design.unit]);
    const top = boundsOf(base)[1][2];
    if (step.op === "add" || kind === "screwhole" || kind === "text") step.at = ["0", "0", size(top)];
    else if (kind === "thread") step.sizes.length = size(Math.min(200, Math.max(1, top)));
  }
  return { design: { ...design, parts: design.parts.map((part) => (part.id === partId ? { ...part, steps: [...part.steps, step] } : part)) }, step: step.id };
}

/** Moves a drawing to where it can be spun or pulled, always inside what the drawing board and a saved file can hold. */
export function madeAs(step: Step, made: string): Step {
  const xs = (step.outline ?? []).map((point) => point.x);
  const by = made === "spun" ? -Math.min(0, ...xs) : Math.min(0, DRAWN_MOST - Math.max(0, ...xs));
  return { ...step, options: { ...step.options, made }, ...(by && step.outline ? { outline: step.outline.map((point) => ({ ...point, x: point.x + by })) } : {}) };
}

/** Copies of a step, set apart by its own size so that they start beside each other. */
export function firstCopies(design: Design, partId: string, stepId: string, way: Copies["way"]): Copies {
  const made = newCopies(way, design.unit);
  const { byId } = resolveDesign(design);
  const step = byId.get(partId)?.steps.find((item) => item.id === stepId);
  if (way !== "row" || !step) return made;
  // Holes need solid between them. Another part is as wide as what it starts with.
  const hole = step.kind === "hole" || step.kind === "screwhole" ? 2 * (step.v.head ?? step.v.across) : 0;
  const own = step.source ? byId.get(step.source)?.steps[0] : step;
  const wide = hole ? [hole, hole] : own && !own.source ? reach(own).map((n) => n * 1.25) : [];
  if (!(wide[0] > 0 && wide[1] > 0)) return made;
  const [x, y] = [0, 1].map((i) => tidy(Math.min(5000, Math.ceil(wide[i])) / MM_PER[design.unit]));
  return { ...made, gap: x, rowGap: y };
}

export function copyPart(design: Design, id: string, name: string): { design: Design; part: Part } | null {
  const source = design.parts.find((part) => part.id === id);
  if (!source) return null;
  const part: Part = { ...structuredClone(source), id: newId(), name, seat: null, steps: source.steps.map((step) => ({ ...structuredClone(step), id: newId() })) };
  const first = resolveDesign(design).byId.get(id)?.steps[0];
  const shift = first ? Math.max(...reach(first)) + 10 : 20;
  const from = resolveDesign(design).byId.get(id)?.pose.t ?? [0, 0, 0];
  part.at = [tidy((from[0] + shift) / MM_PER[design.unit]), tidy(from[1] / MM_PER[design.unit]), tidy((source.seat ? 0 : from[2]) / MM_PER[design.unit])];
  return { design: { ...design, parts: [...design.parts, part] }, part };
}
