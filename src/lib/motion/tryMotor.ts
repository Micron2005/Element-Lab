import { needOf } from "./job";
import { coilStands, factsOf, GRADES, magnetAt, type MotorFacts, mostTorque, outside, phaseVolts, running, safeAmps, topSpeed, warm } from "./motor";
import type { CurvePoint, Design, Finding, MotorDesign, Msg, Report, Test } from "./types";

const TURN = Math.PI / 30;
const m = (key: string, vars?: Msg["vars"]): Msg => ({ key: `motion.${key}`, vars });
const a = (n: number, u: string) => ({ n, u });
const row = (label: string, n: number, u: string) => ({ label: m(`num.${label}`), value: m("amount", { n: a(n, u) }) });
/** Heat is the roughest sum here: what stands around a motor changes how fast it cools. */
export const HEAT_OFF = 0.3;
/** Measured machines from 20 to 62 cm came out within 13 %. The one smaller board that could be compared, 4 cm, was up to 23 % off. */
export const forceOff = (motor: MotorDesign) => (motor.out < 150 ? 0.25 : 0.15);
/** Tracks this close can be made by most board makers, by how thick the copper is. */
const finest = (copper: number) => (copper <= 36 ? 0.1 : copper <= 71 ? 0.16 : 0.22);

const level = (used: number, off: number): Finding["level"] => (used * (1 - off) > 1 ? "fail" : used * (1 + off) > 1 ? "warn" : "ok");
// Two digits say all that such a sum knows.
const two = (n: number) => Number(n.toPrecision(2));
const time = (seconds: number): Msg => (seconds < 90 ? m("time.s", { n: two(seconds) }) : seconds < 5400 ? m("time.min", { n: two(seconds / 60) }) : m("time.h", { n: two(seconds / 3600) }));

export function curveOf(motor: MotorDesign, facts: MotorFacts): CurvePoint[] {
  const top = topSpeed(motor, facts);
  return Array.from({ length: 41 }, (_, k) => {
    const rpm = (top * k) / 40;
    const torque = mostTorque(motor, facts, rpm * TURN);
    return { rpm, torque, watts: torque * rpm * TURN, hold: lasting(motor, facts, rpm * TURN) };
  });
}
/** The most force it can give at a speed for an hour without getting too hot. */
export function lasting(motor: MotorDesign, facts: MotorFacts, omega: number): number {
  const room = (coilStands(motor) - outside) * facts.loses;
  let [low, high] = [0, mostTorque(motor, facts, omega)];
  for (let k = 0; k < 30; k += 1) {
    const mid = (low + high) / 2;
    const now = running(motor, facts, mid, omega, coilStands(motor));
    if (now.copper + facts.eddy * omega ** 2 <= room) low = mid; else high = mid;
  }
  return low;
}
/** Share of the heat it stands. Past the point where the copper runs away, by how much more heat comes in than can leave. */
function heatUsed(motor: MotorDesign, facts: MotorFacts, at: number, loss: number): number {
  const room = coilStands(motor) - outside;
  const used = (at - outside) / room;
  return at < 600 ? used : Math.max(used, loss / (room * facts.loses));
}
function madeOf(motor: MotorDesign): Finding[] {
  if (motor.coils !== "board") return [];
  const least = finest(motor.copper);
  return Math.min(motor.track, motor.space) < least - 1e-9 ? [{ id: "maker", level: "warn", text: m("find.maker", { least: a(least, "mm"), copper: a(motor.copper, "µm") }) }] : [];
}
const close = (findings: Finding[]) => [...findings].sort((x, y) => (y.used ?? 0) - (x.used ?? 0))[0];

export function tryMotor(design: Design, test: Test): Report {
  const { motor, job } = design;
  const facts = factsOf(motor);
  const off = forceOff(motor);
  const empty = { numbers: [], notes: [], curve: [], need: null, off };
  if (facts.problem) return { verdict: "fail", headline: m("head.cannot"), findings: [{ id: "made", level: "fail", text: { key: facts.problem }, used: 9 }], ...empty };
  const curve = curveOf(motor, facts);
  const need = needOf(job);
  const omega = need.rpm * TURN;
  const grade = GRADES[motor.grade];
  const notes = [m(motor.out < 150 ? "note.small" : "note.checked"), m("note.heat"), m("note.driver"), ...(job.kind === "spin" || test !== "job" ? [] : [m("note.speeding")])];
  const base = { curve, notes, off };
  const size = [{ label: m("num.coil"), value: m("amount", { n: facts.turns }) }, row("ohms", facts.ohms, "Ω"), row("weight", (facts.copperKg + facts.magnetKg + facts.steelKg) * 1000, "g")];
  const pull: Finding[] = facts.pull > 0 ? [{ id: "pull", level: "ok", text: m("find.pull", { n: a(facts.pull, "N") }) }] : [];

  if (test === "jam") {
    const amps = (ohms: number) => (motor.limit > 0 ? Math.min(motor.limit, phaseVolts(motor) / ohms) : phaseVolts(motor) / ohms);
    const heat = warm(motor, facts, 0, 0, 3600, amps);
    const first = amps(facts.ohms);
    const burns = heat.until !== null;
    const hotOhms = facts.ohms * (1 + 0.00393 * (coilStands(motor) - 20));
    const used = heatUsed(motor, facts, heat.at, 1.5 * amps(hotOhms) ** 2 * hotOhms);
    const safe = safeAmps(motor);
    const findings: Finding[] = [{ id: "heat", level: level(used, HEAT_OFF), used, text: burns ? m("find.jamBurns", { time: time(heat.until!), most: a(coilStands(motor), "°C") }) : m("find.jamHolds", { at: a(heat.at, "°C"), most: a(coilStands(motor), "°C") }) }];
    if (burns) findings.push({ id: "limit", level: "warn", text: m("find.jamLimit", { n: a(safe, "A") }) });
    return {
      ...base, need: null, findings,
      verdict: level(used, HEAT_OFF) === "fail" ? "fail" : level(used, HEAT_OFF) === "warn" ? "warn" : "pass",
      headline: burns ? m("head.jamBurns", { time: time(heat.until!) }) : m("head.jamHolds"),
      numbers: [row("holding", 1.5 * facts.ke * first, "N·m"), row("amps", first, "A"), row("takes", 1.5 * first ** 2 * facts.ohms, "W"), ...(burns ? [] : [row("hour", heat.at, "°C")])],
    };
  }
  if (test === "most") {
    const top = topSpeed(motor, facts);
    // What it gives past the speed where the magnets come off is never reached.
    const last = Math.min(top, facts.flies);
    const edge = mostTorque(motor, facts, last * TURN);
    const best = curve.filter((point) => point.rpm <= last).reduce((x, y) => (y.watts > x.watts ? y : x), { rpm: last, torque: edge, watts: edge * last * TURN });
    const hold = lasting(motor, facts, Math.min(omega, last * TURN * 0.6));
    const findings: Finding[] = [...madeOf(motor), ...pull];
    const flying = (top / facts.flies) ** 2;
    findings.push({ id: "flies", level: flying > 1 ? "fail" : flying > 0.6 ? "warn" : "ok", used: flying, text: m("find.flies", { n: a(facts.flies, "rpm") }) });
    return {
      ...base, need: null, findings, verdict: flying > 1 ? "warn" : "pass",
      headline: m("head.most", { watts: a(best.watts, "W"), rpm: a(best.rpm, "rpm") }),
      numbers: [row("top", top, "rpm"), row("stall", curve[0].torque, "N·m"), row("lasting", hold, "N·m"), row("tesla", facts.tesla, "T"), ...size],
    };
  }

  // The job. Force and volts are judged warm, since that is how it spends its time.
  const seconds = job.minutes * 60;
  const heat = warm(motor, facts, need.torque, omega, seconds);
  const coil = Math.min(heat.at, coilStands(motor));
  const now = running(motor, facts, need.torque, omega, coil);
  const most = mostTorque(motor, facts, omega);
  const start = curve[0].torque;
  const findings: Finding[] = [];
  const volts = now.volts / now.has;
  if (motor.limit > 0) { const used = now.amps / motor.limit; findings.push({ id: "limit", used, level: level(used, off), text: m("find.limit", { n: a(now.amps, "A"), most: a(motor.limit, "A") }) }); }
  findings.push({ id: "volts", used: volts, level: level(volts, off), text: volts > 1 ? m("find.voltsLow", { n: a(now.volts * Math.sqrt(3), "V"), has: a(motor.volts, "V") }) : m("find.volts", { n: a(now.volts * Math.sqrt(3), "V"), has: a(motor.volts, "V") }) });
  if (need.torque > 0) { const used = need.torque / Math.max(1e-12, start); if (used > 0.5) findings.push({ id: "start", used, level: level(used, off), text: m(used > 1 ? "find.startNo" : "find.start") }); }
  const hot = heatUsed(motor, facts, heat.at, now.copper + facts.eddy * omega ** 2);
  findings.push({ id: "heat", used: hot, level: level(hot, HEAT_OFF), text: heat.until !== null ? m("find.burns", { time: time(heat.until), most: a(coilStands(motor), "°C") }) : m("find.heat", { at: a(heat.at, "°C"), most: a(coilStands(motor), "°C"), time: time(seconds) }) });
  const magnets = (magnetAt(Math.min(heat.at, 400)) - outside) / (grade.hot - outside);
  if (magnets > 0.7) findings.push({ id: "magnets", used: magnets, level: level(magnets, HEAT_OFF), text: m("find.magnets", { hot: a(grade.hot, "°C") }) });
  const flying = (need.rpm / facts.flies) ** 2;
  if (flying > 0.3) findings.push({ id: "flies", used: flying, level: flying > 1 ? "fail" : flying > 0.6 ? "warn" : "ok", text: m("find.flies", { n: a(facts.flies, "rpm") }) });
  findings.push(...madeOf(motor), ...pull);
  const worst = close(findings);
  const used = worst.used ?? 0;
  const failed = findings.some((item) => item.level === "fail");
  const doubt = findings.some((item) => item.level === "warn" && item.used !== undefined);
  const useful = need.watts;
  return {
    ...base, findings, need: { rpm: need.rpm, torque: need.torque },
    verdict: failed ? "fail" : doubt ? "warn" : "pass",
    headline: failed ? m("head.no", { why: m(`why.${worst.id}`) }) : doubt ? m("head.close", { why: m(`why.${worst.id}`) }) : m("head.yes", { spare: a(Math.min(999, (1 / Math.max(used, 0.01) - 1) * 100), "%") }),
    numbers: [
      row("needs", need.torque, "N·m"), row("at", need.rpm, "rpm"), row("gives", most, "N·m"),
      row("takes", now.takes, "W"), row("useful", (100 * useful) / Math.max(1e-12, now.takes), "%"), row("supply", now.takes / motor.volts, "A"),
      row("second", heat.second, "°C"), ...(seconds >= 60 ? [row("minute", heat.minute, "°C")] : []), row("end", heat.at, "°C"),
    ].filter((item) => Number.isFinite((item.value.vars!.n as { n: number }).n)),
  };
}
