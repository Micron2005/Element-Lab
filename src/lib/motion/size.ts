import { boughtMover, boughtTurner, cleanBought, ELECTRIC, FAMILIES, fromItem, gramsOf, jobsFor } from "./bought";
import { BRUSHED, ENGINE_LIMITS, HOLD, MOTOR_LIMITS, PULL, PULL_LIMITS, ROUND, ROUND_LIMITS, STEP, STEP_LIMITS, SWING, SWING_LIMITS, VOICE } from "./doc";
import { ohmsPerMetre } from "./flat";
import { gearKeeps, needOf } from "./job";
import { LIBRARY } from "./library";
import { type PullDesign, pullFacts, problemOfPull, pullShape, type SwingDesign, swingFacts } from "./pull";
import { lacquered, problemOfRound, type RoundDesign, slotOf, TIGHT } from "./round";
import { stepKg, usualWatts } from "./step";
import { tryBought } from "./bought";
import { tryPull, trySwing } from "./tryPull";
import { roundTurner, tryRound } from "./tryRound";
import { tryStep } from "./step";
import type { Design, Job, Report, With } from "./types";
import { strokeOf } from "./mover";
import { TURN } from "./turner";

export const neat = (n: number) => Number(n.toPrecision(Math.abs(n) >= 100 ? 3 : 2));
const held = (value: number, limit?: [number, number]) => (limit ? Math.min(limit[1], Math.max(limit[0], value)) : value);
function grown<T extends object>(from: T, keys: readonly (keyof T)[], limits: Partial<Record<keyof T, [number, number]>>, by: number): T {
  const out = { ...from };
  for (const key of keys) (out as Record<keyof T, unknown>)[key] = held(Number(((from[key] as number) * by).toPrecision(3)), limits[key]);
  return out;
}
const ROUND_SIZES = ["iron", "hole", "shell", "long", "tooth", "yoke", "gap", "thick", "wire"] as const;
const PULL_SIZES = ["out", "long", "core", "stroke", "wire", "thick", "gap", "plate", "tall"] as const;
const SWING_SIZES = ["hole", "tall", "away", "wire", "magnet", "thick"] as const;
export const biggerRound = (d: RoundDesign, by: number) => grown(d, ROUND_SIZES, ROUND_LIMITS, by);
export const biggerPull = (d: PullDesign, by: number) => grown(d, PULL_SIZES, PULL_LIMITS, by);
export const biggerSwing = (d: SwingDesign, by: number) => grown(d, SWING_SIZES, SWING_LIMITS, by);
/** The same thing in another size. Bought parts come as they are. */
export function resized(design: Design, by: number): Design {
  switch (design.kind) {
    case "motor": return { ...design, motor: { ...grown(design.motor, ["out", "hole", "magnetOut", "magnetHole", "thick", "gap", "tall", "wire"], MOTOR_LIMITS, by), board: design.motor.board } };
    case "round": return { ...design, round: biggerRound(design.round, by) };
    case "step": return { ...design, step: grown(design.step, ["frame", "long"], STEP_LIMITS, by) };
    case "pull": return { ...design, pull: biggerPull(design.pull, by) };
    case "swing": return { ...design, swing: biggerSwing(design.swing, by) };
    case "engine": return { ...design, engine: grown(design.engine, ["bore", "stroke", "wall", "rod"], ENGINE_LIMITS, by) };
    default: return design;
  }
}

/** A gear that brings a job to a speed the motor likes, from the ones that are easy to buy. */
export function geared(job: Job, low: number, high: number): Job {
  const { rpm } = needOf({ ...job, gear: 1 });
  if (rpm >= low && rpm <= high) return { ...job, gear: 1 };
  // Slow motors are geared up only when nothing else helps: gears that speed things up lose much and rattle.
  const choices = [...(rpm > high * 2.5 ? [0.2, 0.33, 0.5] : [1]), 2, 3, 5, 10, 20, 30, 50, 100, 200, 300, 500, 1000];
  const wish = Math.sqrt(low * high) / Math.max(1e-6, rpm);
  return { ...job, gear: choices.reduce((x, y) => (Math.abs(Math.log(y / wish)) < Math.abs(Math.log(x / wish)) ? y : x)) };
}
export const worst = (report: Report) => Math.max(0, ...report.findings.map((item) => (item.level === "ok" && item.used === undefined ? 0 : item.used ?? 0)));

/** Tries sizes from small to big and keeps the smallest that does the job with some to spare, or the one that came closest. */
function smallest(at: (size: number) => Design | null, run: (design: Design) => Report, from: number, to: number, by = 1.25): Design | null {
  const tried = (size: number) => {
    const plan = at(size);
    if (!plan) return null;
    const report = run(plan);
    return { plan, used: worst(report), good: report.verdict === "pass" && worst(report) < 0.8 };
  };
  let best: ReturnType<typeof tried> = null;
  let last = from;
  for (let size = from; size <= to; size *= by) {
    const now = tried(size);
    if (now?.good) {
      best = now;
      let [low, high] = [last, size];
      for (let k = 0; k < 2; k += 1) { const half = tried(Math.sqrt(low * high)); if (half?.good) { best = half; high = Math.sqrt(low * high); } else low = Math.sqrt(low * high); }
      break;
    }
    if (now && (!best || now.used < best.used)) best = now;
    last = size;
  }
  return best?.plan ?? null;
}

// ---- Round motors --------------------------------------------------------------------------------------------------------
/** Another number of turns in the same slots. Copper thicker than a millimetre is split, or it cannot be bent around a tooth. */
export function woundRound(d: RoundDesign, turns: number): RoundDesign {
  const n = Math.min(3000, Math.max(1, Math.round(turns)));
  const metal = d.wire * d.wire * d.strands * (d.turns / n);
  const strands = Math.min(1000, Math.max(1, Math.ceil(metal)));
  let next = { ...d, turns: n, strands, wire: held(Number(Math.sqrt(metal / strands).toPrecision(3)), ROUND_LIMITS.wire) };
  // Lacquer takes more of the room when wire gets thin.
  // No further than a slot that can be wound by hand (it was 0.8, which the result now cautions about).
  for (let k = 0; k < 20 && slotOf(next).fill > TIGHT; k += 1) next = { ...next, wire: Number((next.wire * 0.97).toPrecision(3)) };
  return next;
}
function suitedRound(d: RoundDesign, job: Job): RoundDesign | null {
  let at = d;
  for (let k = 0; k < 2; k += 1) {
    if (problemOfRound(at)) return at;
    const turner = roundTurner(at);
    const need = needOf(job, turner.inertia);
    const now = turner.run(need.torque, need.rpm * TURN, 90);
    // Too small to give the force at all: no winding can help that.
    if (!(now.volts > 0) || now.amps > 1e5) return null;
    at = woundRound(at, (at.turns * 0.68 * now.has) / now.volts);
  }
  return at;
}
export function suggestRound(design: Design, volts: number, drive: RoundDesign["drive"]): Design {
  const { watts } = needOf(design.job);
  const pace = Math.min(9000, Math.max(400, 3500 * (50 / Math.max(1, watts)) ** 0.25));
  const job = geared(design.job, pace / 4, pace * 2);
  // Bigger brushed motors have more poles and slots, and stronger magnets.
  const base = drive === "brushless" ? ROUND : watts < 60 ? BRUSHED : { ...BRUSHED, poles: 4, slots: 14, tooth: 2.2, yoke: 2.4, hole: 6, cover: 0.8, turns: 20, wire: 0.4 };
  const at = (size: number): Design | null => {
    const round = suitedRound({ ...biggerRound(base, size), sheet: base.sheet, volts, limit: 0 }, job);
    return !round || problemOfRound(round) ? null : { ...design, kind: "round", job, round };
  };
  const plan = smallest(at, (one) => tryRound(one, "job"), 0.15, 14) ?? { ...design, kind: "round" as const, job, round: { ...base, volts } };
  if (problemOfRound(plan.round)) return plan;
  const turner = roundTurner(plan.round);
  const need = needOf(job, turner.inertia);
  const amps = neat(2 * turner.run(need.torque, need.rpm * TURN, 90).amps);
  return { ...plan, round: { ...plan.round, limit: Math.min(3000, amps) } };
}

// ---- Steppers ------------------------------------------------------------------------------------------------------------
export function suggestStep(design: Design, volts: number): Design {
  // Steppers pull best when slow. How slow depends on the volts.
  const tries = [600, 300, 150].map((fastest) => stepAt(design, volts, geared(design.job, 1, fastest)));
  return (tries.find((one) => one.good) ?? tries.reduce((x, y) => (y.used < x.used ? y : x))).plan;
}
function stepAt(design: Design, volts: number, job: Job) {
  const plans: Design[] = [];
  for (const frame of [20, 28, 35, 42, 57, 86, 110]) for (const long of [0.7, 0.95, 1.35, 1.9]) for (const share of [1, 0.6, 0.35]) {
    const size = { frame, long: Math.round(frame * long) };
    const watts = usualWatts(size);
    // Wound so that it needs an eighth of the supply when still. The rest pushes current in at speed.
    const own = Math.max(0.5, volts / 8);
    const full = held(neat(watts / 2 / own), STEP_LIMITS.amps);
    // Less current than it could take keeps it cool where the job does not need all its force.
    plans.push({ ...design, kind: "step", job, step: { ...STEP, ...size, volts, amps: held(neat(full * share), STEP_LIMITS.amps), ohms: held(neat(own / full), STEP_LIMITS.ohms) } });
  }
  plans.sort((x, y) => stepKg(x.step) - stepKg(y.step));
  const tried = plans.map((plan) => ({ plan, report: tryStep(plan, "job") }));
  const good = tried.find(({ report }) => report.verdict === "pass" && worst(report) < 0.8);
  const { plan, report } = good ?? tried.reduce((x, y) => (worst(y.report) < worst(x.report) ? y : x));
  return { plan, good: Boolean(good), used: worst(report) };
}

// ---- Coils that pull, slide, hold and swing -----------------------------------------------------------------------------------
/** Wire that fills this share of the room and takes this many watts from the supply. */
export function woundPull(d: PullDesign, watts: number, fill = 0.68): PullDesign {
  const s = pullShape(d);
  const voice = d.works === "voice";
  const [area, round] = voice ? [d.gap * 0.6 * d.tall, Math.PI * (d.core + d.gap)] : [(s.coilOut - s.coilIn) * s.tall, Math.PI * (s.coilIn + s.coilOut)];
  if (area <= 0) return d;
  const goal = d.volts ** 2 / Math.max(1e-6, watts);
  const turnsOf = (wire: number) => Math.max(5, Math.floor((fill * area) / lacquered(wire) ** 2));
  let [low, high] = PULL_LIMITS.wire!;
  for (let k = 0; k < 40; k += 1) {
    const mid = Math.sqrt(low * high);
    const ohms = (ohmsPerMetre((Math.PI / 4) * (mid / 1000) ** 2) * (d.metal === "aluminium" ? 1.64 : 1) * turnsOf(mid) * round) / 1000;
    if (ohms > goal) low = mid; else high = mid;
  }
  const wire = Number(Math.sqrt(low * high).toPrecision(3));
  return { ...d, wire, turns: Math.min(50000, turnsOf(wire)) };
}
/** Watts it can shed for this share of the time, with some to spare. */
const shed = (facts: { coil: { loses: number }; body: { loses: number } }, share: number) => (0.6 * 105) / (1 / facts.coil.loses + 1 / facts.body.loses) / Math.max(0.02, share);
export function suggestPull(design: Design, volts: number, works: PullDesign["works"]): Design {
  const { job } = design;
  const share = works === "hold" ? 1 : Math.min(1, (job.often * (job.within + job.keep)) / 60);
  const at = (size: number): Design | null => {
    let pull: PullDesign;
    if (works === "voice") {
      const [core, plate] = [neat(18 * size), neat(3.5 * size)];
      const gap = neat(1.2 * Math.sqrt(size) + 0.2);
      pull = { ...VOICE, core, plate, gap, thick: neat(6 * size), out: neat((core + 2 * gap) * 1.6), long: neat(17 * size), stroke: job.travel, tall: neat(plate + job.travel + 1), volts };
    } else if (works === "hold") pull = { ...HOLD, ...grown(HOLD, ["out", "long", "core"], PULL_LIMITS, size), volts };
    else {
      const out = neat(20 * size);
      const [core, end] = [neat(0.38 * out), 0.1 * out];
      const long = neat(Math.max(1.3 * out, job.travel / 0.55 + 2 * end + 2));
      pull = { ...PULL, out, core, long, stroke: job.travel, face: job.travel > core * 0.3 ? "cone" : "flat", spring: 0, volts };
      const weight = (Math.PI / 4) * (core / 1000) ** 2 * ((long * 0.75 + job.travel) / 1000) * 7850 * 9.81;
      pull.spring = neat(Math.max(0.05 * job.force, 2 * weight));
    }
    // How warm it may get sets the watts, which set the wire.
    const first = pullFacts(woundPull(pull, 5));
    if (first.problem) return null;
    pull = woundPull(pull, Math.min(shed(first, share), 60 * size ** 2 + 5));
    return problemOfPull(pull) ? null : { ...design, kind: "pull", pull };
  };
  return smallest(at, (one) => tryPull(one, "job"), 0.3, works === "hold" ? 14 : 12) ?? { ...design, kind: "pull", pull: { ...(works === "voice" ? VOICE : works === "hold" ? HOLD : PULL), volts } };
}
function woundSwing(d: SwingDesign, watts: number, wide: number): SwingDesign {
  const goal = d.volts ** 2 / Math.max(1e-6, watts);
  const turnsOf = (wire: number) => Math.max(2, Math.floor((0.8 * d.tall * wide) / lacquered(wire) ** 2));
  let [low, high] = SWING_LIMITS.wire!;
  for (let k = 0; k < 40; k += 1) {
    const mid = Math.sqrt(low * high);
    const ohms = (ohmsPerMetre((Math.PI / 4) * (mid / 1000) ** 2) * d.coils * turnsOf(mid) * Math.PI * (d.hole + wide)) / 1000;
    if (ohms > goal) low = mid; else high = mid;
  }
  const wire = Number(Math.sqrt(low * high).toPrecision(3));
  return { ...d, wire, turns: Math.min(20000, turnsOf(wire)) };
}
export function suggestSwing(design: Design, volts: number): Design {
  const { job } = design;
  const share = Math.min(1, (job.often * (job.within + job.keep)) / 60);
  const at = (size: number): Design | null => {
    let swing: SwingDesign = { ...biggerSwing(SWING, size), volts, angle: Math.min(170, job.angle), grade: "N42" };
    const wide = 4 * size;
    const facts = swingFacts(woundSwing(swing, 2, wide));
    if (facts.problem) return null;
    swing = woundSwing(swing, (0.6 * 105 * facts.coil.loses) / Math.max(0.05, share), wide);
    return { ...design, kind: "swing", swing };
  };
  return smallest(at, (one) => trySwing(one, "job"), 0.3, 14) ?? { ...design, kind: "swing", swing: { ...SWING, volts } };
}

// ---- From the library ----------------------------------------------------------------------------------------------------
/** Every real part that can be given this job, tried with gears that suit it. `grams` counts what has to be built around it as well. */
export function* tryLibrary(design: Design): Generator<{ design: Design; report: Report; name: string; grams: number }> {
  for (const item of LIBRARY) {
    const bought = cleanBought(fromItem(item));
    const plan: Design = { ...design, kind: "bought", bought };
    if (!jobsFor(plan).includes(design.job.kind) || item.family === "vibration") continue;
    const acts = FAMILIES[item.family].acts;
    let job = { ...design.job, gear: 1 };
    if (acts === "turn") {
      const top = item.family === "engine" ? item.n.kwRpm : item.family === "car" ? item.n.maxRpm : boughtTurner(bought)?.top ?? 1000;
      const { rpm } = needOf(job);
      const wish = (top * (item.family === "step" ? 0.15 : 0.7)) / Math.max(1e-6, rpm);
      // A motor that already has gears, or only just turns too fast, needs no more of them.
      if (wish > 1.7 || wish < 1) job = { ...job, gear: held(neat(wish), [0.02, 1000]) };
      // Gears past these are a machine of their own. Then it is the wrong motor.
      if (job.gear < 0.2 || job.gear > 60) continue;
      if (gearKeeps(job.gear) < 0.7 && item.family === "engine") continue;
    }
    // A part that does the whole job by itself beats one that still needs a screw or a tall gearbox built around it.
    const extra = (acts === "turn" && ["push", "turn"].includes(job.kind) ? 6 : 1) * (job.gear > 12 ? job.gear / 6 : job.gear < 1 ? 3 : 1);
    yield { design: { ...plan, job }, report: tryBought({ ...plan, job }, "job"), name: item.name, grams: extra * gramsOf(plan.bought) };
  }
}
/** Runs on about these volts. */
export const suits = (bought: Design["bought"], volts: number, loose = 1) => ELECTRIC(bought.family) && bought.supply <= volts * 1.35 * loose && bought.supply >= (volts * 0.7) / loose;
export function suggestBought(design: Design, volts: number): Design {
  const every = [...tryLibrary(design)];
  if (!every.length) return design;
  // One for the supply that is there, when any of those can do it.
  const wired = every.filter((one) => ELECTRIC(one.design.bought.family));
  const all = [...[1, 2].map((loose) => wired.filter((one) => suits(one.design.bought, volts, loose))), wired].find((some) => some.some(({ report }) => report.verdict === "pass")) ?? every;
  const good = all.filter(({ report }) => report.verdict === "pass" && worst(report) < 0.9);
  return (good.length ? good.reduce((x, y) => (y.grams < x.grams ? y : x)) : all.reduce((x, y) => (worst(y.report) < worst(x.report) ? y : x))).design;
}
/** An everyday job for a part that was picked without one: about a third of what it can do. */
export function easyJob(design: Design): Design {
  const { bought, job } = design;
  const { n, family } = bought;
  const acts = FAMILIES[family].acts;
  const at = (patch: Partial<Job>): Design => ({ ...design, job: { ...job, gear: 1, ...patch } });
  if (acts === "hold") return at({ kind: "hold", force: neat(n.holdN * 0.3), apart: 0 });
  if (acts === "shake") return at({ kind: "spin" });
  if (acts === "turn") {
    if (family === "engine") return at({ kind: "spin", rpm: neat(n.kwRpm * 0.8), torque: neat((n.kw * 9549 * 0.4) / n.kwRpm) });
    if (family === "car") return at({ kind: "spin", rpm: neat(n.maxRpm * 0.3), torque: neat(n.peakNm * 0.15) });
    const turner = boughtTurner(bought);
    if (!turner || turner.problem) return design;
    const rpm = neat(turner.top * (family === "step" ? 0.1 : 0.6));
    return at({ kind: "spin", rpm, torque: neat(0.35 * Math.min(turner.most(rpm * TURN), turner.lasting(rpm * TURN) || Infinity)) });
  }
  const mover = boughtMover(bought);
  if (!mover || mover.problem) return design;
  const way = mover.far * 0.6;
  const last = mover.fromStart ? mover.far - way : 0;
  const force = 0.3 * Math.min(mover.force(last), mover.force(last + way), mover.force(last + way / 2));
  if (!(force > 0)) return design;
  const rests = { often: 2, keep: 0, minutes: 30 };
  const start = acts === "swing" ? at({ ...rests, kind: "turn", angle: neat(way), armKg: neat(force / 9.81 / 0.05), arm: 50, upright: true, rub: 0, within: 30 }) : at({ ...rests, kind: "push", travel: neat(way), force: neat(force), moveKg: neat(force / 20), within: 30 });
  const { there: spent, home } = mover.go(strokeOf(start.job, mover.unit));
  // A part that has to rest most of the time is not asked to work more often than that allows, with plenty to spare.
  if (spent && n.duty > 0 && n.duty < 100) start.job.often = Math.min(start.job.often, Math.max(0.1, Number(((60 * 0.4 * n.duty) / 100 / (spent + (home ?? 0))).toPrecision(1))));
  return spent ? { ...start, job: { ...start.job, within: neat(Math.max(0.0005, spent * 2)) } } : start;
}
/** Which ways of making it fit a job. The first is the usual answer. */
export const WITH: Record<Job["kind"], readonly With[]> = {
  spin: ["round", "brushed", "motor", "step", "bought", "engine"], lift: ["round", "brushed", "motor", "step", "bought", "engine"], drive: ["round", "brushed", "motor", "bought", "engine"],
  push: ["pull", "voice", "step", "round", "bought"], turn: ["swing", "step", "round", "bought"], hold: ["hold", "bought"],
};
