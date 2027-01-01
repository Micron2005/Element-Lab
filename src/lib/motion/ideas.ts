import { sheetDoubt, sheetSlip } from "./agrees";
import { boughtMover, boughtTurner, ELECTRIC, FAMILIES, gramsOf } from "./bought";
import { problemOfPull, type PullDesign, pullFacts, type SwingDesign, swingFacts, swingWide } from "./pull";
import { problemOfRound, type RoundDesign, slotOf } from "./round";
import { biggerPull, biggerRound, biggerSwing, neat, suits, tryLibrary, woundPull, woundRound } from "./size";
import type { StepDesign } from "./step";
import { pullMover, swingMover } from "./tryPull";
import { roundTurner } from "./tryRound";
import type { Design, Job, Msg } from "./types";

/** One change to try. Whether it helps is found out by testing it. */
export interface Idea { id: string; text: Msg; design: Design }
const m = (key: string, vars?: Msg["vars"]): Msg => ({ key: `motion.better.${key}`, vars });
const a = (n: number, u: string) => ({ n, u });
/** Another winding, told by what it is and what it was: with more strands, more turns are not always of thinner wire. */
export const wind = (was: { turns: number; wire: number; strands?: number }, next: { turns: number; wire: number; strands?: number }): Msg => m((next.strands ?? 1) > 1 ? "windStrands" : "wind", { n: next.turns, wire: a(next.wire, "mm"), was: was.turns, strands: next.strands ?? 1 });
const COOLER = { still: "fan", open: "fan", fan: "metal" } as const;

/** Makes a list of changes to one part of a design, with its job. */
function list<K extends "round" | "step" | "pull" | "swing" | "bought">(design: Design, kind: K) {
  const out: Idea[] = [];
  const add = (id: string, text: Msg, patch: Partial<Design[K]>, more: Partial<Job> = {}) => { out.push({ id, text, design: { ...design, [kind]: { ...design[kind], ...patch }, job: { ...design.job, ...more } } }); };
  const gears = (test = true) => { if (test && !["turn", "push", "spin", "lift", "drive"].includes(design.job.kind)) return; for (const by of [3, 2, 0.5]) { const gear = neat(design.job.gear * by); if (gear >= 0.02 && gear <= 1000) add(`gear${by}`, m("gear", { n: gear }), {}, { gear }); } };
  return { out, add, gears };
}
export function roundIdeas(design: Design): Idea[] {
  const d: RoundDesign = design.round;
  const { out, add, gears } = list(design, "round");
  if (d.grade !== "N52") add("grade", m("grade"), { grade: "N52" });
  if (d.grade !== "SmCo") add("cooler", m("cooler"), { grade: "SmCo" });
  if (d.grade !== "SmCo" && d.grade !== "N42SH") add("sh", m("sh"), { grade: "N42SH" });
  for (const by of [1.5, 0.67, 0.4]) { const next = woundRound(d, d.turns * by); if (next.turns !== d.turns) add(`turns${by}`, wind(d, next), next); }
  const { fill } = slotOf(d);
  if (fill < 0.6) { const wire = neat(d.wire * Math.sqrt(0.7 / fill)); add("fill", m("fill", { n: a(wire, "mm") }), { wire }); }
  if (d.gap > 0.25) { const gap = neat(Math.max(0.2, d.gap * 0.6)); add("gap", m("gap", { n: a(gap, "mm") }), { gap }); }
  add("long", m("long", { n: a(neat(d.long * 1.4), "mm") }), { long: neat(d.long * 1.4) });
  add("size", m("size"), biggerRound(d, 1.25));
  const tooth = neat(d.tooth * 1.2);
  if (!problemOfRound({ ...d, tooth })) add("tooth", m("tooth", { n: a(tooth, "mm") }), { tooth, yoke: neat(d.yoke * 1.2) });
  if (d.sheet > 0.2) add("sheet", m("sheet"), { sheet: 0.2 });
  add("volts", m("volts", { n: a(neat(d.volts * 1.5), "V") }), { volts: neat(d.volts * 1.5) });
  if (!problemOfRound(d)) { const { safe } = roundTurner(d).jam(); if (safe > 0 && (d.limit === 0 || safe < d.limit)) add("limitTo", m("limitTo", { n: a(safe, "A") }), { limit: safe }); }
  if (d.limit > 0) add("limit", m("limit", { n: a(neat(d.limit * 1.5), "A") }), { limit: neat(d.limit * 1.5) });
  gears();
  if (d.cooling !== "metal") add("cool", m(COOLER[d.cooling]), { cooling: COOLER[d.cooling] });
  return out;
}
export function stepIdeas(design: Design): Idea[] {
  const d: StepDesign = design.step;
  const { out, add, gears } = list(design, "step");
  const next = [20, 28, 35, 42, 57, 86, 110].find((n) => n > d.frame * 1.05);
  if (next) { const by = next / d.frame; add("frame", m("frame", { n: a(next, "mm") }), { frame: next, long: neat(d.long * by), amps: neat(d.amps * Math.sqrt(by)) }); }
  add("long", m("long", { n: a(neat(d.long * 1.4), "mm") }), { long: neat(d.long * 1.4) });
  for (const by of [1.5, 2.5]) add(`volts${by}`, m("volts", { n: a(neat(d.volts * by), "V") }), { volts: neat(d.volts * by) });
  for (const by of [1.4, 0.7]) add(`amps${by}`, m("amps", { n: a(neat(d.amps * by), "A") }), { amps: neat(d.amps * by) });
  gears();
  if (d.cooling !== "metal") add("cool", m(COOLER[d.cooling]), { cooling: COOLER[d.cooling] });
  return out;
}
export function pullIdeas(design: Design): Idea[] {
  const d: PullDesign = design.pull;
  const { job } = design;
  const { out, add } = list(design, "pull");
  const fits = (id: string, text: Msg, next: PullDesign) => { if (!problemOfPull(next)) add(id, text, next); };
  const facts = pullFacts(d);
  const watts = facts.problem ? 5 : d.volts ** 2 / facts.ohms;
  for (const by of [4, 2, 0.5, 0.25]) { const next = woundPull(d, watts * by); if (next.turns !== d.turns) fits(`turns${by}`, wind(d, next), next); }
  if (d.works === "plunger") {
    fits("face", m(d.face === "flat" ? "cone" : "flat"), { ...d, face: d.face === "flat" ? "cone" : "flat" });
    if (d.spring > 0) fits("spring", m("spring", { n: a(neat(d.spring * 0.5), "N") }), { ...d, spring: neat(d.spring * 0.5) });
    if (job.travel > d.stroke) { const long = Math.max(d.long, neat(d.long + (job.travel - d.stroke) * 2)); fits("stroke", m("stroke2", { n: a(job.travel, "mm") }), woundPull({ ...d, stroke: job.travel, long }, watts)); }
    if (d.spring === 0) fits("addSpring", m("addSpring", { n: a(neat(Math.max(0.1, job.force * 0.1)), "N") }), { ...d, spring: neat(Math.max(0.1, job.force * 0.1)) });
  }
  if (d.works === "voice") {
    if (d.grade !== "N52") fits("grade", m("grade"), { ...d, grade: "N52" });
    fits("thick", m("thick", { n: a(neat(d.thick * 1.5), "mm") }), { ...d, thick: neat(d.thick * 1.5), long: neat(d.long + d.thick * 0.5) });
    if (job.travel > d.stroke) fits("stroke", m("stroke2", { n: a(job.travel, "mm") }), woundPull({ ...d, stroke: job.travel, tall: neat(d.plate + job.travel + 1) }, watts));
    fits("metal", m("light"), { ...d, metal: "aluminium" });
  }
  // The way to go is set by the job, not by the size.
  for (const by of [1.25, 1.6]) { const big = { ...biggerPull(d, by), stroke: d.stroke }; fits(`size${by}`, m(by < 1.5 ? "sizeAll" : "sizeMore"), woundPull(big, watts * by ** 2)); }
  add("volts", m("volts", { n: a(neat(d.volts * 1.5), "V") }), { volts: neat(d.volts * 1.5) });
  if (!facts.problem) { const { safe } = pullMover(d); if (safe && (d.limit === 0 || safe < d.limit)) add("limitTo", m("limitTo", { n: a(safe, "A") }), { limit: safe }); }
  if (d.limit > 0) add("limit", m("limit", { n: a(neat(d.limit * 1.5), "A") }), { limit: neat(d.limit * 1.5) });
  if (d.cooling !== "metal") add("cool", m(COOLER[d.cooling]), { cooling: COOLER[d.cooling] });
  return out;
}
export function swingIdeas(design: Design): Idea[] {
  const d: SwingDesign = design.swing;
  const { out, add } = list(design, "swing");
  const keep = (id: string, text: Msg, patch: Partial<SwingDesign>) => { if (!swingFacts({ ...d, ...patch }).problem) add(id, text, patch); };
  if (d.grade !== "N52") keep("grade", m("grade"), { grade: "N52" });
  for (const by of [1.5, 0.67, 0.4]) { const turns = Math.max(2, Math.round(d.turns * by)); const wire = Number((d.wire * Math.sqrt(d.turns / turns)).toPrecision(3)); keep(`turns${by}`, wind(d, { turns, wire }), { turns, wire }); }
  const twice = d.turns * 2;
  keep("copper", m("moreCopper", { n: twice, wide: a(neat(swingWide({ ...d, turns: twice })), "mm") }), { turns: twice });
  keep("magnet", m("longMagnet", { n: a(neat(d.thick * 1.4), "mm") }), { thick: neat(d.thick * 1.4), hole: neat(d.hole * 1.2) });
  if (d.coils === 1) keep("pair", m("pair"), { coils: 2, away: neat(Math.max(0.3, d.magnet / 2 + 0.5)) });
  if (d.angle < design.job.angle) keep("angle", m("angle", { n: a(design.job.angle, "°") }), { angle: Math.min(170, design.job.angle) });
  if (d.spring > 0) keep("spring", m("springNone"), { spring: 0 });
  for (const by of [1.25, 1.6]) keep(`size${by}`, m(by < 1.5 ? "sizeAll" : "sizeMore"), biggerSwing(d, by));
  keep("volts", m("volts", { n: a(neat(d.volts * 1.5), "V") }), { volts: neat(d.volts * 1.5) });
  if (!swingFacts(d).problem) { const { safe } = swingMover(d); if (safe && (d.limit === 0 || safe < d.limit)) keep("limitTo", m("limitTo", { n: a(safe, "A") }), { limit: safe }); }
  if (d.limit > 0) keep("limit", m("limit", { n: a(neat(d.limit * 1.5), "A") }), { limit: neat(d.limit * 1.5) });
  if (d.cooling !== "metal") keep("cool", m(COOLER[d.cooling]), { cooling: COOLER[d.cooling] });
  return out;
}
export function boughtIdeas(design: Design, failing: boolean): Idea[] {
  const { bought } = design;
  const { out, add, gears } = list(design, "bought");
  const { n, family, supply, limit } = bought;
  // A sheet that cannot be is mended first, by the unit that fits: nothing else helps until then.
  const slip = sheetSlip(bought);
  for (const one of (slip ?? sheetDoubt(bought))?.slips ?? []) add(one.id, m("slip", { what: { key: `motion.bought.${one.key}` }, unit: one.unit, now: a(one.now, one.show) }), { n: { ...n, ...one.patch }, item: "" });
  if (slip) return out;
  if (FAMILIES[family].acts === "turn") gears();
  if (ELECTRIC(family)) {
    const rated = n.volts;
    if (supply !== rated) add("rated", m("volts", { n: a(rated, "V") }), { supply: rated });
    // More than it is made for is no advice, but the coils of a stepper have a driver that holds the current.
    else if (family === "step") add("volts", m("volts", { n: a(neat(rated * 2), "V") }), { supply: neat(rated * 2) });
    const safe = (boughtTurner(bought)?.jam() ?? boughtMover(bought))?.safe;
    if (safe && Number.isFinite(safe) && safe > 0 && family !== "step" && (limit === 0 || safe < limit)) add("limitTo", m("limitTo", { n: a(safe, "A") }), { limit: safe });
    if (limit > 0) add("limit", m("limit", { n: a(neat(limit * 1.5), "A") }), { limit: neat(limit * 1.5) });
  }
  // Another real part is the most useful answer when this one is wrong for the job.
  if (failing) {
    const burns = (one: string) => one === "engine";
    const heavy = 20 * Math.max(50, gramsOf(bought));
    const others = [...tryLibrary(design)].filter((other) => other.design.bought.item !== bought.item && other.report.verdict === "pass" && burns(other.design.bought.family) === burns(family) && gramsOf(other.design.bought) <= heavy)
      // First those that run on the supply that is there.
      .sort((x, y) => Number(suits(y.design.bought, supply)) - Number(suits(x.design.bought, supply)) || x.grams - y.grams);
    // The lightest of the same sort, and the lightest of two other sorts.
    const sorts = new Map<string, (typeof others)[number]>();
    for (const other of others) if (!sorts.has(other.design.bought.family)) sorts.set(other.design.bought.family, other);
    const picks = [sorts.get(family), ...[...sorts.values()].filter((other) => other.design.bought.family !== family).slice(0, 2)];
    for (const other of picks) if (other) {
      const { bought: next, job: { gear } } = other.design;
      const name = other.name + (ELECTRIC(next.family) && next.supply !== supply ? ` · ${next.supply} V` : "");
      out.push({ id: `swap-${next.item}`, text: gear === 1 ? m("swap", { name }) : m("swapGear", { name, n: gear }), design: other.design });
    }
  }
  return out;
}
