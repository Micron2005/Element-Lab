import { finestCoil, MAKERS } from "../board/makers";
import { forceSure, heatSure } from "./fitted";
import { FOR_GOOD } from "./heat";
import { coilStands, factsOf, finerOffer, finestMaker, GRADES, magnetAt, type MotorFacts, mostTorque, outside, phaseVolts, pullAsks, running, safeAmps, topSpeed, warm } from "./motor";
import { a, HEAT_OFF, level, m, row, type Turner, tryTurner } from "./turner";
import type { Design, Finding, MotorDesign, Report, Test } from "./types";

export { HEAT_OFF } from "./turner";
/** Measured machines from 20 to 62 cm came out within 13 %. The one smaller board that could be compared, 4 cm, was up to 23 % off. */
export const forceOff = (motor: MotorDesign) => (motor.out < 150 ? 0.25 : 0.15);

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
function madeOf(motor: MotorDesign): Finding[] {
  if (motor.coils !== "board") return [];
  // Cautions, never a refusal: a board with finer tracks can be had, it only costs more or takes asking. The maker is named, and so is
  // the one that says it goes finer than its normal work (PCBWay: 0.1 mm in 35 µm copper, "as harder work or at extra cost").
  const copper = a(motor.copper, "µm");
  const best = finestMaker(motor.copper);
  if (!best) { const most = Math.max(...Object.values(MAKERS).flatMap((maker) => maker.copper)); return [{ id: "copper", level: "warn", text: m("find.makerCopper", { copper, most: a(most, "µm"), maker: MAKERS[finestCoil(most)!.maker].name }) }]; }
  const asked = Math.min(motor.track, motor.space);
  if (!(asked < best.line - 1e-9)) return [];
  const [maker, least, offer] = [MAKERS[best.maker].name, a(best.line, "mm"), finerOffer(motor.copper)];
  return [{ id: "maker", level: "warn", text: offer && asked >= offer.line - 1e-9 ? m("find.makerFiner", { maker, least, copper, other: MAKERS[offer.maker].name, finer: a(offer.line, "mm") }) : m("find.maker", { maker, least, copper }) }];
}
/**
 * The pull between two rings of magnets, judged: do the plates bend into the coils, can the bearings of such a shaft carry it, and
 * can hands hold it. The plates may use half the air on a side (the sum is a rough one, so it warns from a third of the air and
 * fails when all of it is gone). Bearings need not carry the pull at all when both rings sit on one shaft, so that only warns.
 * 100 N is what one hand holds with care: magnet sellers warn of crushed fingers from about there (a rule of thumb, from memory).
 */
export function pullFinding(motor: MotorDesign, facts: MotorFacts): Finding[] {
  if (!(facts.pull > 0)) return [];
  const asks = pullAsks(motor, facts.pull);
  const n = a(facts.pull, "N");
  const bends = asks.sag / (motor.gap / 2);
  const bent = level(bends, 0.5);
  if (bent !== "ok") return [{ id: "pull", level: bent, used: bends, text: m("find.pullBends", { n, sag: a(asks.sag, "mm"), gap: a(motor.gap, "mm"), plate: a(asks.plate, "mm") }) }];
  // A caution, as for tracks finer than the maker's: it is told, and does not decide whether the motor does its job.
  if (facts.pull > asks.bearing) return [{ id: "pull", level: "warn", text: m("find.pullBearing", { n, shaft: a(asks.shaft, "mm"), safe: a(asks.bearing, "N") }) }, ...(facts.pull >= 100 ? [{ id: "hands", level: "ok", text: m("find.pullHands", { n }) } satisfies Finding] : [])];
  return [{ id: "pull", level: "ok", text: m(facts.pull >= 100 ? "find.pullHands" : "find.pull", { n }) }];
}
export function flatTurner(motor: MotorDesign): Turner {
  const facts = factsOf(motor);
  const pull = pullFinding(motor, facts);
  return {
    // Next to no field through the coils (under a thousandth of a tesla) is a motor that cannot turn anything, whatever the sums then say.
    problem: facts.problem ?? (facts.tesla < 0.001 || !(facts.ke > 0) ? "motion.cannot.noField" : null), volts: motor.volts, limit: motor.limit, stands: coilStands(motor), room: (coilStands(motor) - outside) * facts.loses, off: forceSure(motor, forceOff(motor)), heatOff: heatSure(motor, HEAT_OFF), ohmsSure: motor.fit?.ohms !== undefined,
    most: (omega) => mostTorque(motor, facts, omega),
    lasting: (omega) => lasting(motor, facts, omega),
    top: facts.problem ? 1 : topSpeed(motor, facts),
    run: (torque, omega, coil) => { const now = running(motor, facts, torque, omega, coil); return { ...now, copper: now.copper + facts.eddy * omega ** 2 }; },
    warm: (torque, omega, seconds) => { const now = warm(motor, facts, torque, omega, seconds); return { ...now, body: now.at }; },
    jam: () => {
      const amps = (ohms: number) => (motor.limit > 0 ? Math.min(motor.limit, phaseVolts(motor) / ohms) : phaseVolts(motor) / ohms);
      const heat = warm(motor, facts, 0, 0, FOR_GOOD, amps);
      const first = amps(facts.ohms);
      const hot = facts.ohms * (1 + 0.00393 * (coilStands(motor) - 20));
      return { amps: first, torque: 1.5 * facts.ke * first, takes: 1.5 * first ** 2 * facts.ohms, hot: 1.5 * amps(hot) ** 2 * hot, warm: { ...heat, body: heat.at }, safe: safeAmps(motor) };
    },
    flies: facts.flies, magnets: { hot: GRADES[motor.grade].hot, br: GRADES[motor.grade].br, at: (warmth) => magnetAt(warmth.at) },
    inertia: facts.magnetKg * ((motor.magnetOut ** 2 + motor.magnetHole ** 2) / 8e6) + (facts.steelKg * (motor.magnetOut / 2000) ** 2) / 2,
    size: [row("tesla", facts.tesla, "T"), row("peak", facts.peak, "T"), { label: m("num.coil"), value: m("amount", { n: facts.turns }) }, row("ohms", facts.ohms, "Ω"), row("weight", (facts.copperKg + facts.magnetKg + facts.steelKg) * 1000, "g")],
    extra: [...madeOf(motor), ...pull],
    notes: [m(motor.fit ? "note.matched" : motor.out < 150 ? "note.small" : "note.checked"), m("note.driver")],
  };
}
export const tryMotor = (design: Design, test: Test): Report => tryTurner(flatTurner(design.motor), design, test);
