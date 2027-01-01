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
  /** A bought part: whether this point is one its maker's sheet gives (coils cold, at the volts it is made for), and whether its maker allows the current for it all day. */
  rated?: (torque: number, omega: number) => { point: boolean; always: boolean };
  /** Between what the most force at a speed really is, where that is not simply so many per cent either way. */
  spread?: (omega: number) => [number, number];
  /** A job that the figure passes and its range does not: the finding that says what decides, or nothing. */
  unsure?: (torque: number, omega: number) => Finding | null;
  /** Between what its top speed really is, where the driver has a say in it. */
  topSpread?: [number, number];
  /** How it cools is guessed from its weight, with still air around it. */
  guessed?: boolean;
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
  magnets: { hot: number; at: (warmth: Warmth) => number; /** Their own strength, tesla: no field here is above it. */ br?: number } | null;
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
/** The same between its ends, a quarter past its top speed, for a turner that brings its own range. */
export function rangeOf(turner: Turner): Report["band"] {
  const { spread, top } = turner;
  return spread && Array.from({ length: 41 }, (_, k) => { const rpm = (1.25 * top * k) / 40; const [low, high] = spread(rpm * TURN); return { rpm, low, high }; });
}
/** What burns in less than this many seconds is a peak that nobody can use for long: the page says so beside it. */
export const BRIEF = 1;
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
/** These can be made, and then do nothing: the headline says that, and the finding why. */
const NO_WORK = new Set(["motion.cannot.noField"]);
export const cannot = (problem: string, off: number): Report => ({ verdict: "fail", headline: m(NO_WORK.has(problem) ? "head.noWork" : "head.cannot"), findings: [{ id: "made", level: "fail", text: { key: problem }, used: 9 }], numbers: [], notes: [], curve: [], need: null, off });

/** Numbers worth showing. Past 400 °C a coil is gone, and how hot the sum says it gets means nothing. */
export const meant = ({ value }: Report["numbers"][number]) => { const { n, u } = value.vars!.n as { n: number; u: string }; return Number.isFinite(n) && !(u === "°C" && n > 400); };
export function tryTurner(turner: Turner, design: Pick<Design, "job">, test: Test): Report {
  const report = turnerReport(turner, design, test);
  return { ...report, numbers: ranged(report.numbers, { off: turner.off, heat: turner.heatOff ?? HEAT_OFF, ohms: turner.ohmsSure, magnet: turner.magnets?.br }) };
}
function turnerReport(turner: Turner, { job }: Pick<Design, "job">, test: Test): Report {
  const { off, stands, room } = turner;
  const heatOff = turner.heatOff ?? HEAT_OFF;
  const knows = turner.knows?.heat !== false;
  if (turner.problem) return cannot(turner.problem, off);
  const curve = curveOf(turner);
  const need = needOf(job, turner.inertia);
  const omega = need.rpm * TURN;
  const notes = [...turner.notes, ...(knows && heatOff >= HEAT_OFF ? [m("note.heat", { n: Math.round(heatOff * 100) })] : []), ...(["lift", "drive"].includes(job.kind) && test === "job" ? [m("note.speeding")] : []), ...(job.kind === "push" && test === "job" ? [m("note.screw")] : [])];
  const band = test === "jam" ? undefined : rangeOf(turner);
  const base = { curve, notes, off, ...(band ? { band } : {}) };

  if (test === "jam") {
    const jam = turner.jam();
    const { warm } = jam;
    const burns = warm.until !== null;
    const used = heatUsed(warm.at, stands, jam.hot, room);
    const findings: Finding[] = [];
    // Jammed, nothing turns and no air moves: a motor then sheds less than the guess from its weight, never more. So the wide doubt of a
    // guessed heat (half either way, for one that runs) is not given to a jam, and one that the sum says burns in a minute is not let off.
    const heat = level(used, Math.min(heatOff, HEAT_OFF));
    if (knows) findings.push({ id: "heat", level: heat, used, text: burns ? m("find.jamBurns", { time: time(warm.until!), most: a(stands, "°C") }) : m("find.jamHolds", { at: a(warm.at, "°C"), most: a(stands, "°C") }) });
    if (knows && burns) findings.push({ id: "limit", level: "warn", text: m("find.jamLimit", { n: a(jam.safe, "A") }) });
    const over = turner.teeth ? jam.torque / turner.teeth : 0;
    if (over > 0) findings.push({ id: "teeth", used: over, level: over > 1.5 ? "fail" : over > 1 ? "warn" : "ok", text: m(over > 1 ? "find.teethBreak" : "find.teeth", { most: a(turner.teeth!, "N·m") }) });
    // Held still is where gears break: a sheet with no figure for them is said here too, and passes nothing by its silence.
    findings.push(...turner.extra.filter((item) => item.id === "teethUnknown"));
    const broken = findings.some((item) => item.level === "fail");
    const shaky = findings.some((item) => item.level === "warn" && item.used !== undefined);
    return {
      ...base, need: null, findings,
      verdict: broken ? "fail" : !knows ? "unknown" : shaky ? "warn" : "pass",
      headline: over > 1.5 && !(knows && burns && warm.until! < 1) ? m("head.jamTeeth") : !knows ? m("head.jamUnknown") : burns && heat === "fail" ? m("head.jamBurns", { time: time(warm.until!) }) : burns ? m("head.jamMay", { time: time(warm.until!) }) : heat === "warn" ? m("head.close", { why: m("why.heat") }) : m("head.jamHolds"),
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
    // A force it has for the blink of an eye is told as that. Held still it is hottest; at its best power it is what the headline names.
    const until = Math.min(...(knows ? [turner.jam().warm.until, turner.warm(best.torque, best.rpm * TURN, BRIEF).until] : []).map((time) => time ?? Infinity));
    if (until < BRIEF) findings.push({ id: "brief", level: "warn", text: m("find.brief", { time: time(until), most: a(stands, "°C") }) });
    // No power at any speed is no answer to how much it can give.
    if (!(best.watts > 0)) findings.push({ id: "start", used: 9, level: "fail", text: m("find.nothing") });
    // What cannot be run like this at all leads, never the power it would give if it could.
    const failed = findings.filter((item) => item.level === "fail").sort((x, y) => (y.used ?? 0) - (x.used ?? 0))[0];
    // With nothing to turn it would pass the speed its magnets stand: the curve ends there, and the test says so.
    const head = !failed ? m("head.most", { watts: a(best.watts, "W"), rpm: a(best.rpm, "rpm") }) : failed.id === "flies" ? m("head.breaks", { rpm: a(flies, "rpm"), why: m("why.flies") }) : m("head.fails", { why: m(`why.${failed.id}`) });
    // What it keeps up for hours, at the speed where it gives the most power. The job has no part in this test.
    const steady = Math.min(best.rpm, last * 0.6);
    return {
      ...base, need: null, findings, verdict: failed ? "fail" : teeth > 1 || findings.some((item) => item.level === "warn" && item.id === "flies") ? "warn" : "pass", headline: head,
      // Past what it is made for, its speed and force are those of a part that has burnt: only what its sheet says stays.
      numbers: failed && failed.id !== "flies" ? [...turner.size] : [{ ...row("top", top, "rpm"), ...(turner.topSpread ? { range: turner.topSpread } : {}) }, row("stall", curve[0].torque, "N·m"), ...(knows ? [{ label: m("num.lastingAt", { rpm: a(Number(steady.toPrecision(2)), "rpm") }), value: m("amount", { n: a(turner.lasting(Number(steady.toPrecision(2)) * TURN), "N·m") }) }] : []),
        // Held under the speed where it breaks, it still gives this much: the one power figure that can be reached.
        ...(failed?.id === "flies" && best.watts > 0 ? [{ label: m("num.mostUnder", { rpm: a(best.rpm, "rpm") }), value: m("amount", { n: a(best.watts, "W") }) }] : []), ...turner.size],
      ...(failed && failed.id !== "flies" ? { curve: [] } : {}),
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
  // A point that its maker's own sheet gives is not in doubt: the sheet is where the doubt comes from. Sheets are measured with cold coils.
  const [rated, ratedLong] = [turner.rated?.(need.torque, omega), turner.rated?.(need.long.torque, need.long.rpm * TURN)];
  // And a job that lies inside the range shown for this speed is no plain no: a real one may well do it.
  const might = need.torque > 0 && !!turner.spread && need.torque <= turner.spread(omega)[1];
  const sure = (used: number, rule: Finding["level"]): Finding["level"] => (rated?.point && used <= 1.0005 ? "ok" : rule === "fail" && might ? "warn" : rule);
  if (turner.limit > 0) { const used = now.amps / turner.limit; findings.push({ id: "limit", used, level: sure(used, level(used, off)), text: m("find.limit", { n: a(now.amps, "A"), most: a(turner.limit, "A") }) }); }
  // A sheet gives the ohms at 20 °C.
  const cold = turner.run(need.torque, omega, 20);
  const onSheet = !!rated?.point && cold.volts / cold.has <= 1.0005;
  // How much slower than its sheet says it turns once the coils are warm.
  const slower = onSheet && volts > 1 ? (now.volts - now.has) / Math.max(1e-9, now.volts - now.copper / Math.max(1e-12, now.amps)) : 0;
  findings.push({ id: "volts", used: onSheet ? Math.min(volts, 1) : volts, level: onSheet ? "ok" : sure(volts, level(volts, off)), text: onSheet && volts * (1 + off) > 1 ? m(volts > 1 ? "find.voltsSheetWarm" : "find.voltsSheet", { has: a(has, "V"), at: a(coil, "°C"), slow: a(Math.max(0.1, Number((100 * slower).toPrecision(2))), "%") }) : m(volts > 1 ? "find.voltsLow" : "find.volts", { n: a(asks, "V"), has: a(has, "V") }) });
  if (need.torque > 0) { const used = need.torque / Math.max(1e-12, curve[0].torque); if (used > 0.5) findings.push({ id: "start", used, level: sure(used, level(used, off)), text: m(used > 1 ? "find.startNo" : "find.start") }); }
  if (knows) {
    const hot = heatUsed(heat.at, stands, long.copper, room);
    // The current its maker allows all day is not a guess of the app either.
    const allowed = !!ratedLong?.always && hot <= 1 && heat.until === null;
    const vars = { most: a(stands, "°C"), time: time(heat.until ?? seconds), at: a(heat.at, "°C") };
    findings.push({ id: "heat", used: hot, level: allowed ? "ok" : level(hot, heatOff), text: heat.until !== null ? m(turner.guessed ? "find.burnsGuess" : "find.burns", { time: vars.time, most: vars.most }) : m(allowed ? "find.heatAllowed" : turner.guessed && hot * (1 + heatOff) > 1 ? "find.heatGuess" : "find.heat", vars) });
    if (turner.magnets) {
      const magnets = (turner.magnets.at({ ...heat, at: Math.min(heat.at, 400), body: Math.min(heat.body, 400) }) - outside) / (turner.magnets.hot - outside);
      if (magnets > 0.7) findings.push({ id: "magnets", used: magnets, level: level(magnets, heatOff), text: m("find.magnets", { hot: a(turner.magnets.hot, "°C") }) });
    }
  }
  const flying = (need.rpm / turner.flies) ** 2;
  if (flying > 0.3) findings.push({ id: "flies", used: flying, level: flying > 1 ? "fail" : flying > 0.6 ? "warn" : "ok", text: m("find.flies", { n: a(turner.flies, "rpm") }) });
  if (turner.teeth && need.torque > 0) { const used = need.torque / turner.teeth; findings.push({ id: "teeth", used, level: used > 1.2 ? "fail" : used > 0.9 ? "warn" : "ok", text: m(used > 1 ? "find.teethBreak" : "find.teeth", { most: a(turner.teeth, "N·m") }) }); }
  findings.push(...turner.extra);
  const unsure = need.torque > 0 ? turner.unsure?.(need.torque, omega) : null;
  if (unsure) findings.push(unsure);
  const plainSum = sumUp(findings);
  // Where that doubt is the only one, it is the one to name: the finding that uses most may be one that passes.
  const alone = !!unsure && plainSum.verdict === "warn" && findings.every((item) => item === unsure || item.level !== "warn" || item.used === undefined);
  const summed = alone ? { ...plainSum, headline: m("head.close", { why: m(`why.${unsure.id}`) }) } : plainSum;
  // A heat that is a guess from the weight says so where it decides, with what would change it.
  const guessDecides = turner.guessed && summed.verdict !== "pass" && (summed.headline.vars?.why as Msg | undefined)?.key === "motion.why.heat";
  return {
    ...base, findings, need: { rpm: need.rpm, torque: need.torque }, ...(guessDecides ? { ...summed, headline: m(summed.verdict === "fail" ? "head.no" : "head.close", { why: m("why.heatGuess") }) } : summed),
    numbers: [
      row("needs", need.torque, "N·m"), row("at", need.rpm, "rpm"), { ...row("gives", turner.most(omega), "N·m"), ...(turner.spread && turner.most(omega) > 0 ? { range: turner.spread(omega) } : {}) },
      // What it would take means nothing when the supply cannot give it.
      ...(volts > 1 && !onSheet ? [] : [row("takes", now.takes, "W"), row("useful", (100 * need.watts) / Math.max(1e-12, now.takes), "%"), row("supply", now.takes / turner.volts, "A")]),
      ...(knows ? [row("second", heat.second, "°C"), ...(seconds >= 60 ? [row("minute", heat.minute, "°C")] : []), row("end", heat.at, "°C")] : []),
    ].filter(meant),
  };
}
