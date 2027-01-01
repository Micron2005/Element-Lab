import { FOR_GOOD, type Warmth } from "./heat";
import { armOf } from "./job";
import { ranged } from "./ranges";
import { failHead } from "./guard";
import { a, BRIEF, cannot, HEAT_OFF, heatUsed, level, m, meant, outside, row, sumUp, time } from "./turner";
import type { Design, Finding, Msg, Report, Test } from "./types";

/** What it moves: a steady force against it (newtons or newton metres), a weight to speed up (kg or kg m²) and how far (mm or degrees). */
export interface Stroke { load: number; mass: number; way: number }
/** Anything that moves to and fro over a set way: a coil that pulls, a servo, a cylinder, a wire that shrinks. */
export interface Mover {
  problem: string | null;
  unit: "N" | "N·m";
  /** Longest way it can go, mm or degrees. */
  far: number;
  /** Force with this much of its way still to go, at rest, with full supply. */
  force: (left: number) => number;
  /** A job shorter than its way uses the first part of it. The others are set so that they arrive at the end, where a coil is strongest. */
  fromStart?: true;
  /** What brings it back: itself, a spring in it, or nothing. */
  back: "itself" | "spring" | "nothing";
  /** Seconds there and back, or null when it never arrives. */
  go: (stroke: Stroke) => { there: number | null; home: number | null };
  /** Force it keeps at the end of its way without any supply. */
  locks?: number;
  /** Nothing of it is electric, or its sheet does not say. */
  electric: { volts: number; amps: number; /** Watts while it moves, and while it only holds. */ takes: number; holds: number } | null;
  /** How warm it gets when it moves and holds for these shares of the time. */
  heat: { stands: number; room: number; /** Share of the time it may be on by its maker's own rating, at this supply. Left out where no maker says. */ share?: number; run: (moving: number, kept: number, seconds: number) => Warmth; loss: (moving: number, kept: number) => number } | null;
  /** Left on while something keeps it from moving. */
  jam: "holds" | "burns" | "unknown" | "heats";
  safe?: number;
  off: number;
  heatOff?: number;
  ohmsSure?: boolean;
  /** Strength of its magnets, tesla. */
  br?: number;
  size: Report["numbers"];
  extra: (stroke: Stroke, job: Design["job"], /** Seconds it takes to get there. */ spent: number) => Finding[];
  uses?: (stroke: Stroke, job: Design["job"]) => Report["numbers"];
  notes: Msg[];
}
const PLACE = { N: "mm", "N·m": "°" };
/** Findings that say how the job works a part, not what the part can do. */
const OF_JOB = new Set(["strain", "duty"]);

export function strokeOf(job: Design["job"], unit: Mover["unit"]): Stroke {
  if (unit === "N·m") { const arm = armOf(job); return { load: arm.weight + arm.rub, mass: arm.inertia, way: job.angle }; }
  return { load: job.force, mass: job.moveKg, way: job.kind === "hold" ? job.apart : job.travel };
}
export function tryMover(mover: Mover, design: Pick<Design, "job">, test: Test): Report {
  const report = moverReport(mover, design, test);
  return { ...report, numbers: ranged(report.numbers, { off: mover.off, heat: mover.heatOff ?? HEAT_OFF, ohms: mover.ohmsSure, magnet: mover.br }) };
}
function moverReport(mover: Mover, { job }: Pick<Design, "job">, test: Test): Report {
  const { off, unit, far } = mover;
  const heatOff = mover.heatOff ?? HEAT_OFF;
  if (mover.problem) return cannot(mover.problem, off);
  const place = PLACE[unit];
  const curve = Array.from({ length: 41 }, (_, k) => { const left = (far * k) / 40; return { rpm: left, torque: Math.max(0, mover.force(left)), watts: 0 }; });
  const base = { curve, off, notes: [...mover.notes, ...(mover.heat && heatOff >= HEAT_OFF ? [m("note.heat", { n: Math.round(heatOff * 100) })] : [])], along: place as Report["along"], unit };
  const stroke = strokeOf(job, unit);
  const { electric, heat } = mover;

  if (test === "jam") {
    const stuck = Math.max(0, mover.force(far));
    const numbers = [row("stuck", stuck, unit), ...(electric ? [row("amps", electric.amps, "A"), row("takes", electric.takes, "W")] : [])];
    if (mover.jam === "unknown") return { ...base, need: null, numbers, findings: [], verdict: "unknown", headline: m("head.jamUnknown") };
    if (mover.jam === "holds" || !heat) return { ...base, need: null, numbers, findings: [{ id: "stalls", level: "ok", text: m("find.stopsSafe") }], verdict: "pass", headline: m("head.stopsSafe") };
    const warm = heat.run(1, 0, FOR_GOOD);
    const used = heatUsed(warm.at, heat.stands, heat.loss(1, 0), heat.room);
    const burns = warm.until !== null;
    // As for what turns: stuck, no air moves, so the wide doubt of a heat guessed from its weight is not given to it.
    const findings: Finding[] = [{ id: "heat", level: level(used, Math.min(heatOff, HEAT_OFF)), used, text: burns ? m("find.jamBurns", { time: time(warm.until!), most: a(heat.stands, "°C") }) : m("find.jamHolds", { at: a(warm.at, "°C"), most: a(heat.stands, "°C") }) }];
    if (stuck <= 0) findings.push({ id: "force", level: "warn", text: m("find.noPull") });
    if (burns && mover.safe) findings.push({ id: "limit", level: "warn", text: m("find.jamLimit", { n: a(mover.safe, "A") }) });
    return { ...base, need: null, findings, numbers: [...numbers, ...(burns ? [] : [row("hour", warm.at, "°C")])], verdict: findings[0].level === "fail" ? "fail" : findings[0].level === "warn" ? "warn" : "pass", headline: burns && findings[0].level === "fail" ? m("head.jamBurns", { time: time(warm.until!) }) : burns ? m("head.jamMay", { time: time(warm.until!) }) : findings[0].level === "warn" ? m("head.close", { why: m("why.heat") }) : m("head.jamHolds") };
  }
  if (test === "most") {
    const free = mover.go({ load: 0, mass: 0, way: far }).there;
    // Only what holds whatever it is asked to do: too many volts, too much pressure, a rod its own push bends. How hard and how often the job works it belongs to the job.
    const findings = mover.extra({ load: Math.max(0, mover.force(0)), mass: 0, way: far }, job, free ?? job.within).filter((item) => !OF_JOB.has(item.id));
    const until = heat?.run(1, 0, BRIEF).until ?? Infinity;
    if (until < BRIEF) findings.push({ id: "brief", level: "warn", text: m("find.brief", { time: time(until), most: a(heat!.stands, "°C") }) });
    const failed = findings.filter((item) => item.level === "fail").sort((x, y) => (y.used ?? 0) - (x.used ?? 0))[0];
    return {
      ...base, need: null, findings, verdict: failed ? "fail" : findings.some((item) => item.level !== "ok") ? "warn" : "pass",
      headline: failed ? failHead(failed) : far > 0 ? m("head.mostPush", { from: a(Math.max(0, mover.force(far)), unit), to: a(Math.max(0, mover.force(0)), unit) }) : m("head.mostHold", { n: a(mover.force(0), unit) }),
      numbers: [row("far", far, place), ...(free ? [row("free", free, "s")] : []), ...(mover.locks ? [row("locks", mover.locks, unit)] : []), ...(electric ? [row("amps1", electric.amps, "A"), row("takes", electric.takes, "W")] : []), ...(heat ? [row("always", Math.min(100, heat.share !== undefined ? 100 * heat.share : (100 * heat.room) / Math.max(1e-12, heat.loss(1, 0))), "%")] : []), ...mover.size],
    };
  }

  const findings: Finding[] = [];
  const holds = job.kind === "hold";
  const reach = stroke.way / Math.max(1e-9, far);
  if (!holds) findings.push({ id: "reach", used: reach > 1.0001 ? reach : Math.min(1, reach) * 0.5, level: reach > 1.0001 ? "fail" : "ok", text: m(reach > 1.0001 ? "find.reachNo" : "find.reach", { far: a(far, place) }) });
  // The weakest place of the way decides.
  const last = mover.fromStart ? Math.max(0, far - stroke.way) : 0;
  const spots = holds ? [stroke.way] : Array.from({ length: 21 }, (_, k) => last + (Math.min(far, stroke.way) * k) / 20);
  const weakest = spots.reduce((x, y) => (mover.force(y) < mover.force(x) ? y : x));
  const has = mover.force(weakest);
  const force = stroke.load / Math.max(1e-12, has);
  // With nothing asked of it, having nothing left at the end of its own way is no failure: that is what its free travel means.
  if (stroke.load > 0 || has < 0 || (has <= 0 && !mover.fromStart)) findings.push({ id: "force", used: Math.min(99, has <= 0 ? 99 : force), level: has <= 0 ? "fail" : level(force, off), text: m(`find.push${force > 1 || has <= 0 ? "Low" : ""}${weakest === 0 ? "All" : ""}`, { need: a(stroke.load, unit), has: a(Math.max(0, has), unit), left: a(weakest, place) }) });
  const go = holds ? { there: 0, home: 0 } : mover.go(stroke);
  const round = 60 / job.often;
  if (!holds) {
    if (go.there === null) { if (force <= 1) findings.push({ id: "time", used: 99, level: "fail", text: m("find.never") }); }
    else {
      const used = go.there / job.within;
      findings.push({ id: "time", used, level: level(used, Math.min(0.4, off + 0.1)), text: m(used > 1 ? "find.timeLow" : "find.time", { n: time(go.there), most: time(job.within) }) });
      const busy = (Math.max(go.there, 0) + job.keep + (go.home ?? 0)) / round;
      if (busy > 0.5) findings.push({ id: "often", used: busy, level: level(busy, 0.15), text: m(busy > 1 ? "find.oftenNo" : "find.often", { n: a(60 / Math.max(1e-9, go.there + job.keep + (go.home ?? 0)), "/min") }) });
      if (mover.back === "nothing") findings.push({ id: "return", level: "warn", text: m("find.noReturn") });
      else if (go.home === null) findings.push({ id: "return", level: "warn", text: m("find.weakReturn") });
    }
  }
  const spent = go.there ?? job.within;
  const moving = holds ? 0 : Math.min(1, spent / Math.max(round, spent));
  const kept = holds ? 1 : Math.min(1 - moving, job.keep / round);
  const seconds = job.minutes * 60;
  const warm = heat ? heat.run(moving, kept, seconds) : null;
  if (heat && warm) {
    const hot = heatUsed(warm.at, heat.stands, heat.loss(moving, kept), heat.room);
    findings.push({ id: "heat", used: hot, level: level(hot, heatOff), text: warm.until !== null ? m("find.burns", { time: time(warm.until), most: a(heat.stands, "°C") }) : m("find.heat", { at: a(warm.at, "°C"), most: a(heat.stands, "°C"), time: time(seconds) }) });
    // One long stroke can burn it before the rest between strokes helps.
    if (!holds && moving + kept < 0.99) {
      const once = heat.run(1, 0, spent + job.keep);
      const single = heatUsed(once.at, heat.stands, heat.loss(1, 0), heat.room);
      // It takes the place of the line above: one answer about the heat, the worse one. (Two lines with one id also stay behind on the page.)
      if (single > hot && once.until !== null) findings.splice(findings.findIndex((item) => item.id === "heat"), 1, { id: "heat", used: single, level: "fail", text: m("find.burns", { time: time(once.until), most: a(heat.stands, "°C") }) });
    }
  }
  if (mover.locks !== undefined && job.keep > 0 && stroke.load > 0 && !holds) { const used = stroke.load / Math.max(1e-12, mover.locks); findings.push({ id: "locks", used, level: level(used, 0.1), text: m(used > 1 ? "find.locksNo" : "find.locks", { n: a(mover.locks, unit) }) }); }
  findings.push(...mover.extra(stroke, job, spent));
  // Too weak to move the load comes first: that it would also slip back without power is the smaller trouble.
  const weak = findings.find((item) => item.id === "force")?.level ?? "ok";
  const slips = findings.find((item) => item.id === "locks")?.level;
  const led = weak === "fail" || (weak === "warn" && slips !== "fail") ? findings.filter((item) => item.id !== "locks") : findings;
  const average = electric ? electric.takes * moving + electric.holds * kept : 0;
  return {
    ...base, findings, need: { rpm: mover.fromStart ? last : Math.min(far, stroke.way), torque: stroke.load }, ...sumUp(led),
    numbers: [
      row("needs", stroke.load, unit), row("weakest", Math.max(0, has), unit), ...(!holds && go.there !== null ? [row("there", go.there, "s")] : []),
      ...(electric ? [row("takesOn", holds ? electric.holds : electric.takes, "W"), row("average", average, "W"), row("supply", (holds ? electric.holds : electric.takes) / electric.volts, "A")] : []),
      ...(mover.uses?.(stroke, job) ?? []), ...(warm ? [row("end", warm.at, "°C")] : []),
    ].filter(meant),
  };
}
export { outside };
