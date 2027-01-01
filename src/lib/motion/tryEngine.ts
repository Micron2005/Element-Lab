import { type Engine, type EngineAt, runAt, sizeOf, sureness } from "./engine";
import { forceSure } from "./fitted";
import { needOf } from "./job";
import { ranged } from "./ranges";
import type { Design, EngineDesign, Finding, Msg, Report, Test } from "./types";

const TURN = Math.PI / 30;
const m = (key: string, vars?: Msg["vars"]): Msg => ({ key: `motion.${key}`, vars });
const a = (n: number, u: string) => ({ n, u });
const row = (label: string, n: number, u: string) => ({ label: m(`num.${label}`), value: m("amount", { n: a(n, u) }) });
/** Force a metal stands again and again, millions of times, warm as it is in an engine. Pascals. */
export const LASTS = { iron: 110e6, aluminium: 80e6, steel: 350e6 };
const KILOS = { petrol: 0.745, diesel: 0.84, glow: 0.87 };

export const engineOf = (design: EngineDesign): Engine => ({
  bore: design.bore / 1000, stroke: design.stroke / 1000, cylinders: design.cylinders, squeeze: design.squeeze, strokes: design.strokes, fuel: design.fuel,
  valves: design.valves, breathing: design.breathing, bestAt: design.bestAt, variable: design.variable, boost: design.boost * 1e5,
  // A turbo is chosen to blow freely up to a bit above the speed the engine is made for.
  holdsTo: design.boost > 0 ? design.bestAt * 1.3 : undefined, breathes: design.fit?.flux,
});
/**
 * What squeezing alone brings the air to, before anything burns: p × r^n. n = 1.35 is the usual figure for a warm engine that loses
 * some heat to its walls (Heywood, Internal Combustion Engine Fundamentals, ch. 9 gives 1.3 to 1.37; from memory).
 */
export const squeezed = (engine: Engine) => (1e5 + (engine.boost ?? 0)) * engine.squeeze ** 1.35;
/**
 * A diesel burns on top of that. 1.4 times the squeezed pressure puts engines without a turbo at 59 to 91 bar for ratios of 16 to 22,
 * which is the 60 to 90 bar such engines are measured at (the reviewer's range; Heywood ch. 10, from memory).
 */
const DIESEL_RISE = 1.4;
/** The highest pressure when it burns, from the average over the stroke. A diesel never stays below what its own squeeze and burn give. */
export const peakOf = (engine: Engine, at: EngineAt) => (engine.fuel === "diesel" ? Math.max(at.gas * 7, squeezed(engine) * DIESEL_RISE) : at.gas * (engine.boost ? 5 : 5.8));
/** Where the engine is worked hardest: at the speed it is made for. */
export function strains(design: EngineDesign, rpm: number) {
  const engine = engineOf(design);
  const peak = peakOf(engine, runAt(engine, design.bestAt));
  const [bore, wall, rod] = [design.bore / 1000, design.wall / 1000, design.rod / 1000];
  const ring = (peak * bore) / (2 * wall);
  // A rod shaped like an I fills six tenths of the square round it. The piston and half the rod are thrown to and fro.
  const area = 0.6 * rod * rod;
  const push = (peak * (Math.PI / 4) * bore * bore) / area;
  const throws = 800 * bore ** 3 * (design.stroke / 2000) * (rpm * TURN) ** 2 * 1.3;
  return { peak, wall: ring / LASTS[design.block], rod: Math.max(push, throws / area) / LASTS[design.rodOf] };
}
const level = (used: number, soft = 0.85): Finding["level"] => (used > 1 ? "fail" : used > soft ? "warn" : "ok");

/** What can break or go wrong at this speed and share of its force. */
function harms(design: EngineDesign, rpm: number, watts: number): Finding[] {
  const engine = engineOf(design);
  const strain = strains(design, rpm);
  const out: Finding[] = [
    { id: "wall", used: strain.wall, level: level(strain.wall), text: m("find.wall", { bar: a(strain.peak / 1e5, "bar") }) },
    { id: "rod", used: strain.rod, level: level(strain.rod), text: m("find.rod") },
  ];
  // Engines that are built to last stay under 15 metres a second, racing ones reach 25.
  const piston = (2 * engine.stroke * rpm) / 60;
  out.push({ id: "piston", used: piston / 26, level: piston > 26 ? "fail" : piston > 19 ? "warn" : "ok", text: m("find.piston", { n: a(piston, "m/s") }) });
  if (design.fuel === "petrol") {
    // The engines this was checked with go up to 14 without a turbo and about 16 with one, on the best fuel. Those are cooled by water and
    // have four valves with the spark in the middle. Z17-7: a hot air-cooled head and a spark at the edge of a two-valve one make petrol
    // go off sooner: such engines are sold with 8.5 to 11 (air, two valves) and up to 12 (air, four valves). From memory of maker's sheets.
    const knock = design.squeeze * Math.sqrt(1 + design.boost) + (design.cooling === "air" ? 1.5 : 0) + (design.valves === 2 ? 1 : 0);
    out.push({ id: "knock", used: knock / 16.5, level: knock > 16.5 ? "fail" : knock > 13.5 ? "warn" : "ok", text: m(knock > 16.5 ? "find.knocks" : knock > 13.5 ? "find.knockNear" : "find.knock") });
  } else if (design.fuel === "diesel" && design.squeeze < 15) out.push({ id: "cold", used: 14 / design.squeeze, level: design.squeeze < 13 ? "fail" : "warn", text: m("find.cold") });
  // Kilowatts for each square centimetre of piston, against what air and water have carried off in engines that exist.
  const load = watts / 1000 / (design.cylinders * (Math.PI / 4) * (design.bore / 10) ** 2);
  const most = design.cooling === "air" ? 0.55 : 1.5;
  out.push({ id: "cool", used: load / most, level: level(load / most, 0.8), text: m(design.cooling === "air" ? "find.air" : "find.water") });
  return out;
}

export function tryEngine(design: Design, test: Test): Report {
  const report = engineReport(design, test);
  return { ...report, numbers: ranged(report.numbers, { off: report.off, heat: 0 }) };
}
function engineReport(design: Design, test: Test): Report {
  const { job } = design;
  const plan = design.engine;
  const engine = engineOf(plan);
  const checked = sureness(engine);
  // One that was measured needs no other to be compared with.
  const [off, proven] = [forceSure(plan, checked.off), checked.proven || plan.fit?.flux !== undefined];
  const need = needOf(job);
  const slowest = plan.bestAt * 0.25;
  const fastest = Math.min(plan.bestAt * 1.8, (26 * 30) / engine.stroke);
  const curve = proven ? Array.from({ length: 41 }, (_, k) => slowest + ((fastest - slowest) * k) / 40).map((rpm) => { const at = runAt(engine, rpm); return { rpm, torque: Math.max(0, at.torque), watts: Math.max(0, at.watts) }; }) : [];
  const size = row("size", sizeOf(engine) * 1e6, "cc");
  const notes = [m(plan.fit ? "note.matched" : proven ? "note.engine" : "note.unproven", { off: a(off * 100, "%") }), m("note.exhaust"), m("note.parts"), ...(job.kind === "spin" || test !== "job" ? [] : [m("note.speeding")])];
  const base = { curve, notes, off };
  const cannot: Finding[] = [];
  if (plan.rod > plan.bore * 0.6) cannot.push({ id: "made", used: 9, level: "fail", text: m("cannot.rod") });
  if (plan.strokes === 2 && plan.fuel === "diesel" && !plan.boost) cannot.push({ id: "made", used: 9, level: "fail", text: m("cannot.blower") });
  if (cannot.length) return { ...base, curve: [], need: null, numbers: [size], findings: cannot, verdict: "fail", headline: m("head.cannot") };

  if (test === "jam") return { ...base, need: null, numbers: [size], findings: [{ id: "stalls", level: "ok", text: m("find.stalls") }], verdict: "pass", headline: m("head.stalls") };
  if (test === "most") {
    const top = curve.reduce((x, y) => (y.watts > x.watts ? y : x), { rpm: plan.bestAt, torque: 0, watts: 0 });
    const pull = curve.reduce((x, y) => (y.torque > x.torque ? y : x), top);
    // What is shown is what is judged: heat is left out where the power it comes from is not known.
    const findings = harms(plan, top.rpm, top.watts).filter((item) => proven || item.id !== "cool");
    // Its own rubbing takes more than the burning gives, at every speed: it cannot run at all.
    const dead = proven && !(top.watts > 0);
    if (dead) findings.unshift({ id: "force", used: 9, level: "fail", text: m("find.noPower") });
    const broken = findings.filter((item) => item.level === "fail").sort((x, y) => (y.used ?? 0) - (x.used ?? 0))[0];
    const at = runAt(engine, top.rpm);
    return {
      ...base, need: null, findings, verdict: broken ? "fail" : proven ? "pass" : "unknown",
      headline: dead ? m("head.fails", { why: m("why.noPower") }) : broken ? m("head.breaks", { rpm: a(top.rpm, "rpm"), why: m(`why.${broken.id}`) }) : !proven ? m("head.unproven") : m("head.most", { watts: a(top.watts, "W"), rpm: a(top.rpm, "rpm") }),
      numbers: proven && !dead ? [size, row("power", top.watts, "W"), row("stallE", pull.torque, "N·m"), row("pullAt", pull.rpm, "rpm"), row("useful", at.share * 100, "%"), row("fuel", (at.fuel * 3600) / KILOS[plan.fuel], "L/h")] : [size],
    };
  }

  const at = runAt(engine, Math.max(1, need.rpm));
  const findings: Finding[] = [];
  if (need.rpm < slowest) findings.push({ id: "slow", used: slowest / Math.max(1, need.rpm), level: "fail", text: m("find.slow", { n: a(need.rpm, "rpm"), least: a(slowest, "rpm") }) });
  else if (proven) {
    const used = at.torque > 0 ? need.torque / at.torque : 9;
    findings.push({ id: "force", used, level: used > 1 + off ? "fail" : used > 1 - off ? "warn" : "ok", text: m(used > 1 ? "find.forceLow" : "find.force", { need: a(need.torque, "N·m"), has: a(Math.max(0, at.torque), "N·m") }) });
  }
  findings.push(...harms(plan, need.rpm, (need.torque * need.rpm * TURN)));
  const rank = { fail: 2, warn: 1, ok: 0 };
  const worst = [...findings].sort((x, y) => rank[y.level] - rank[x.level] || (y.used ?? 0) - (x.used ?? 0))[0];
  // Less than full force burns less, but friction still has to be fed.
  const swept = sizeOf(engine) / (2 * Math.PI * (engine.strokes / 2));
  const share = Math.min(1, (need.torque / swept + at.drag) / at.gas);
  const litres = (at.fuel * share * 3600) / KILOS[plan.fuel];
  const useful = need.watts / Math.max(1e-9, (litres / 3600) * KILOS[plan.fuel] * (plan.fuel === "glow" ? 14.5e6 : 43e6));
  const spare = findings[0].id === "force" ? (1 / Math.max(0.01, findings[0].used!) - 1) * 100 : 0;
  const works = worst.level !== "fail" && need.rpm >= slowest;
  return {
    ...base, findings, need: { rpm: need.rpm, torque: need.torque },
    verdict: worst.level === "fail" ? "fail" : !proven ? "unknown" : findings[0].level === "warn" ? "warn" : worst.level === "warn" ? "warn" : "pass",
    headline: worst.level === "fail" ? m("head.no", { why: m(`why.${worst.id}`) }) : !proven ? m("head.unproven") : findings[0].level === "warn" ? m("head.close", { why: m("why.force") }) : worst.level === "warn" ? m("head.yesBut", { why: m(`why.${worst.id}`) }) : m("head.yes", { spare: a(Math.min(999, spare), "%") }),
    numbers: [
      row("needs", need.torque, "N·m"), row("at", need.rpm, "rpm"), ...(proven ? [row("gives", Math.max(0, at.torque), "N·m")] : []), row("out", need.watts, "W"),
      ...(proven && works && need.torque <= at.torque ? [row("fuel", litres, "L/h"), row("useful", useful * 100, "%"), row("tank", plan.tank / litres, "h")] : []), size,
    ],
  };
}
