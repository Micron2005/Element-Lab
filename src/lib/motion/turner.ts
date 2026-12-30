import { needOf } from "./job";
import { ranged } from "./ranges";
import type { CurvePoint, Design, Finding, Msg, Report, Test } from "./types";
import type { Warmth } from "./heat";

export const TURN = Math.PI / 30;
export const m = (key: string, vars?: Msg["vars"]): Msg => ({ key: `motion.${key}`, vars });
export const a = (n: number, u: string) => ({ n, u });
export const row = (label: string, n: number, u: string) => ({ label: m(`num.${label}`), value: m("amount", { n: a(n, u) }) });
/** Heat is the roughest sum here: what stands around a motor changes how fast it cools. */
export const HEAT_OFF = 0.3;
export const level = (used: number, off: number): Finding["level"] => (used * (1 - off) > 1 ? "fail" : used * (1 + off) > 1 ? "warn" : "ok");
// Two digits say all that such a sum knows.
const two = (n: number) => Number(n.toPrecision(2));
export const time = (seconds: number): Msg => (two(seconds) === 1 ? m("time.s1") : seconds < 0.1 && two(seconds * 1000) === 1 ? m("time.ms1") : seconds < 0.1 ? m("time.ms", { n: two(seconds * 1000) }) : seconds < 90 ? m("time.s", { n: two(seconds) }) : seconds < 5400 ? m("time.min", { n: two(seconds / 60) }) : m("time.h", { n: two(seconds / 3600) }));
export const outside = 25;

export interface Turning { amps: number; /** Volts it needs, against what it can get. */ volts: number; has: number; copper: number; /** Watts from the supply. */ takes: number }
/** Anything electric that goes on turning, whatever is inside. Speeds in radians a second, forces in newton metres. */
export interface Turner {
  problem: string | null;
  volts: number;
  /** What the driver lets through, amps. 0 is no limit. */
  limit: number;
  /** Hottest the coil may get, and what may leave it by then, in watts. */
  stands: number;
  room: number;
  off: number;
  heatOff?: number;
  /** Its wire was measured. */
  ohmsSure?: boolean;
  most: (omega: number) => number;
  lasting: (omega: number) => number;
  /** Fastest with nothing to turn, turns a minute. */
  top: number;
  /** What it takes to give this force at this speed with a coil this warm. */
  run: (torque: number, omega: number, coil: number) => Turning;
  warm: (torque: number, omega: number, seconds: number) => Warmth;
  /** Everything is held still with full volts on it. */
  jam: () => { amps: number; torque: number; takes: number; hot: number; warm: Warmth; safe: number };
  flies: number;
  /** What turns inside it, kg m². */
  inertia?: number;
  magnets: { hot: number; at: (warmth: Warmth) => number } | null;
  /** Most force its own gears stand. */
  teeth?: number;
  size: Report["numbers"];
  extra: Finding[];
  notes: Msg[];
  /** Left out where a data sheet does not say. */
  knows?: { heat: boolean };
}

export function curveOf(turner: Turner): CurvePoint[] {
  return Array.from({ length: 41 }, (_, k) => {
    const rpm = (turner.top * k) / 40;
    const torque = turner.most(rpm * TURN);
    return { rpm, torque, watts: torque * rpm * TURN, ...(turner.knows?.heat === false ? {} : { hold: turner.lasting(rpm * TURN) }) };
  });
}
/** Share of the heat it stands. Past the point where the copper runs away, by how much more heat comes in than can leave. */
export function heatUsed(at: number, stands: number, loss: number, room: number): number {
  const used = (at - outside) / (stands - outside);
  return at < 600 ? used : Math.max(used, loss / room);
}
const close = (findings: Finding[]) => [...findings].sort((x, y) => (y.used ?? 0) - (x.used ?? 0))[0];
/** What the findings of a job add up to. */
export function sumUp(findings: Finding[]): Pick<Report, "verdict" | "headline"> {
  const failed = findings.some((item) => item.level === "fail");
  // What to name is the worst of those that really fail.
  const worst = close(failed ? findings.filter((item) => item.level === "fail") : findings);
  const used = close(findings)?.used ?? 0;
  const doubt = findings.some((item) => item.level === "warn" && item.used !== undefined);
  return {
    verdict: failed ? "fail" : doubt ? "warn" : "pass",
    headline: failed ? m("head.no", { why: m(`why.${worst.id}`) }) : doubt ? m("head.close", { why: m(`why.${worst.id}`) }) : used > 0.97 ? m("head.yesJust") : m("head.yes", { spare: a(Math.min(999, (1 / Math.max(used, 0.01) - 1) * 100), "%") }),
  };
}
export const cannot = (problem: string, off: number): Report => ({ verdict: "fail", headline: m("head.cannot"), findings: [{ id: "made", level: "fail", text: { key: problem }, used: 9 }], numbers: [], notes: [], curve: [], need: null, off });

/** Numbers worth showing. Past 400 °C a coil is gone, and how hot the sum says it gets means nothing. */
export const meant = ({ value }: Report["numbers"][number]) => { const { n, u } = value.vars!.n as { n: number; u: string }; return Number.isFinite(n) && !(u === "°C" && n > 400); };
export function tryTurner(turner: Turner, design: Pick<Design, "job">, test: Test): Report {
  const report = turnerReport(turner, design, test);
  return { ...report, numbers: ranged(report.numbers, { off: turner.off, heat: turner.heatOff ?? HEAT_OFF, ohms: turner.ohmsSure }) };
}
function turnerReport(turner: Turner, { job }: Pick<Design, "job">, test: Test): Report {
  const { off, stands, room } = turner;
  const heatOff = turner.heatOff ?? HEAT_OFF;
  const knows = turner.knows?.heat !== false;
  if (turner.problem) return cannot(turner.problem, off);
  const curve = curveOf(turner);
  const need = needOf(job, turner.inertia);
  const omega = need.rpm * TURN;
  const notes = [...turner.notes, ...(knows && heatOff >= HEAT_OFF ? [m("note.heat")] : []), ...(["lift", "drive"].includes(job.kind) && test === "job" ? [m("note.speeding")] : []), ...(job.kind === "push" && test === "job" ? [m("note.screw")] : [])];
  const base = { curve, notes, off };

  if (test === "jam") {
    const jam = turner.jam();
    const { warm } = jam;
    const burns = warm.until !== null;
    const used = heatUsed(warm.at, stands, jam.hot, room);
    const findings: Finding[] = [];
    if (knows) findings.push({ id: "heat", level: level(used, heatOff), used, text: burns ? m("find.jamBurns", { time: time(warm.until!), most: a(stands, "°C") }) : m("find.jamHolds", { at: a(warm.at, "°C"), most: a(stands, "°C") }) });
    if (knows && burns) findings.push({ id: "limit", level: "warn", text: m("find.jamLimit", { n: a(jam.safe, "A") }) });
    const over = turner.teeth ? jam.torque / turner.teeth : 0;
    if (over > 0) findings.push({ id: "teeth", used: over, level: over > 1.5 ? "fail" : over > 1 ? "warn" : "ok", text: m(over > 1 ? "find.teethBreak" : "find.teeth", { most: a(turner.teeth!, "N·m") }) });
    const broken = findings.some((item) => item.level === "fail");
    const shaky = findings.some((item) => item.level === "warn" && item.used !== undefined);
    return {
      ...base, need: null, findings,
      verdict: broken ? "fail" : !knows ? "unknown" : shaky ? "warn" : "pass",
      headline: over > 1.5 && !(knows && burns && warm.until! < 1) ? m("head.jamTeeth") : !knows ? m("head.jamUnknown") : burns ? m("head.jamBurns", { time: time(warm.until!) }) : findings.some((item) => item.id === "heat" && item.level === "warn") ? m("head.close", { why: m("why.heat") }) : m("head.jamHolds"),
      numbers: [row("holding", jam.torque, "N·m"), row("amps", jam.amps, "A"), row("takes", jam.takes, "W"), ...(burns || !knows ? [] : [row("hour", warm.at, "°C")])],
    };
  }
  if (test === "most") {
    const { top, flies } = turner;
    // What it gives past the speed where the magnets come off is never reached.
    const last = Math.min(top, flies);
    const edge = turner.most(last * TURN);
    const best = curve.filter((point) => point.rpm <= last).reduce((x, y) => (y.watts > x.watts ? y : x), { rpm: last, torque: edge, watts: edge * last * TURN });
    const findings: Finding[] = [...turner.extra];
    const flying = (top / flies) ** 2;
    if (Number.isFinite(flies)) findings.push({ id: "flies", level: flying > 1 ? "fail" : flying > 0.6 ? "warn" : "ok", used: flying, text: m("find.flies", { n: a(flies, "rpm") }) });
    const teeth = turner.teeth ? curve[0].torque / turner.teeth : 0;
    if (teeth > 0) findings.push({ id: "teeth", used: teeth, level: teeth > 1 ? "warn" : "ok", text: m(teeth > 1 ? "find.teethBreak" : "find.teeth", { most: a(turner.teeth!, "N·m") }) });
    return {
      ...base, need: null, findings, verdict: flying > 1 || teeth > 1 ? "warn" : "pass",
      headline: m("head.most", { watts: a(best.watts, "W"), rpm: a(best.rpm, "rpm") }),
      numbers: [row("top", top, "rpm"), row("stall", curve[0].torque, "N·m"), ...(knows ? [row("lasting", turner.lasting(Math.min(omega, last * TURN * 0.6)), "N·m")] : []), ...turner.size],
    };
  }

  // The job. Force and volts are judged warm, since that is how it spends its time.
  const seconds = job.minutes * 60;
  const heat = turner.warm(need.long.torque, need.long.rpm * TURN, seconds);
  const coil = Math.min(heat.at, stands);
  const now = turner.run(need.torque, omega, coil);
  const long = turner.run(need.long.torque, need.long.rpm * TURN, coil);
  const findings: Finding[] = [];
  const volts = now.volts / now.has;
  // Shown as volts of the supply, which is what one can buy.
  const [asks, has] = [volts * turner.volts, turner.volts];
  if (turner.limit > 0) { const used = now.amps / turner.limit; findings.push({ id: "limit", used, level: level(used, off), text: m("find.limit", { n: a(now.amps, "A"), most: a(turner.limit, "A") }) }); }
  findings.push({ id: "volts", used: volts, level: level(volts, off), text: m(volts > 1 ? "find.voltsLow" : "find.volts", { n: a(asks, "V"), has: a(has, "V") }) });
  if (need.torque > 0) { const used = need.torque / Math.max(1e-12, curve[0].torque); if (used > 0.5) findings.push({ id: "start", used, level: level(used, off), text: m(used > 1 ? "find.startNo" : "find.start") }); }
  if (knows) {
    const hot = heatUsed(heat.at, stands, long.copper, room);
    findings.push({ id: "heat", used: hot, level: level(hot, heatOff), text: heat.until !== null ? m("find.burns", { time: time(heat.until), most: a(stands, "°C") }) : m("find.heat", { at: a(heat.at, "°C"), most: a(stands, "°C"), time: time(seconds) }) });
    if (turner.magnets) {
      const magnets = (turner.magnets.at({ ...heat, at: Math.min(heat.at, 400), body: Math.min(heat.body, 400) }) - outside) / (turner.magnets.hot - outside);
      if (magnets > 0.7) findings.push({ id: "magnets", used: magnets, level: level(magnets, heatOff), text: m("find.magnets", { hot: a(turner.magnets.hot, "°C") }) });
    }
  }
  const flying = (need.rpm / turner.flies) ** 2;
  if (flying > 0.3) findings.push({ id: "flies", used: flying, level: flying > 1 ? "fail" : flying > 0.6 ? "warn" : "ok", text: m("find.flies", { n: a(turner.flies, "rpm") }) });
  if (turner.teeth && need.torque > 0) { const used = need.torque / turner.teeth; findings.push({ id: "teeth", used, level: used > 1.2 ? "fail" : used > 0.9 ? "warn" : "ok", text: m(used > 1 ? "find.teethBreak" : "find.teeth", { most: a(turner.teeth, "N·m") }) }); }
  findings.push(...turner.extra);
  return {
    ...base, findings, need: { rpm: need.rpm, torque: need.torque }, ...sumUp(findings),
    numbers: [
      row("needs", need.torque, "N·m"), row("at", need.rpm, "rpm"), row("gives", turner.most(omega), "N·m"),
      // What it would take means nothing when the supply cannot give it.
      ...(volts > 1 ? [] : [row("takes", now.takes, "W"), row("useful", (100 * need.watts) / Math.max(1e-12, now.takes), "%"), row("supply", now.takes / turner.volts, "A")]),
      ...(knows ? [row("second", heat.second, "°C"), ...(seconds >= 60 ? [row("minute", heat.minute, "°C")] : []), row("end", heat.at, "°C")] : []),
    ].filter(meant),
  };
}
