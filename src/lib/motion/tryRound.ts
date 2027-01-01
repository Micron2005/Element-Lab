import { forceSure, heatSure } from "./fitted";
import { FOR_GOOD, hotter, OUTSIDE as OUT, warmBoth, type Warmth } from "./heat";
import { GRADES } from "./motor";
import { type RoundDesign, type RoundFacts, roundFacts, kvOf, TIGHT } from "./round";
import { a, HEAT_OFF, m, row, type Turner, TURN, tryTurner } from "./turner";
import type { Design, Report, Test } from "./types";

const STANDS = 140;
/** Set from the trial in docs: see the plan. */
export const roundOff = (d: RoundDesign) => (d.drive === "brushed" ? 0.25 : 0.2);

export function roundTurner(d: RoundDesign): Turner {
  const facts = roundFacts(d);
  const grade = GRADES[d.grade];
  const { m: phases, coil, body } = facts;
  const has = facts.m === 1 ? Math.max(0.01, d.volts - facts.drop) : d.volts / Math.sqrt(3);
  const fade = (magnet: number) => Math.max(0.05, 1 - grade.fades * (magnet - 20));
  /** Amps for a force, the iron filling up as they rise. Past what it can give at all, far too many. */
  const ampsFor = (torque: number, e: number) => {
    let amps = torque / (phases * e);
    for (let k = 0; k < 12; k += 1) { const next = torque / (phases * e * Math.max(0.05, facts.full(amps))); if (Math.abs(next - amps) < 1e-4 * next) break; amps = Math.min(1e6, (amps + next) / 2); }
    return amps;
  };
  const brush = facts.m === 1 ? facts.drop : 0;
  const run: Turner["run"] = (torque, omega, hot) => {
    const magnet = OUT + 0.5 * (hot - OUT);
    const e = facts.e * fade(magnet);
    const ohms = facts.r * hotter(hot);
    const drag = facts.drag(omega);
    const amps = ampsFor(torque + drag, e);
    // What is lost in the brushes warms the part that turns as well.
    const copper = phases * amps ** 2 * ohms + brush * amps;
    return { amps, volts: amps * ohms + e * facts.full(amps) * omega, has, copper, takes: copper + (torque + drag) * omega };
  };
  const most = (omega: number) => {
    const free = has - facts.e * omega;
    if (free <= 0) return 0;
    let amps = free / facts.r;
    if (d.limit > 0) amps = Math.min(amps, d.limit);
    // As the iron fills, it also holds back less, so a little more current gets in.
    amps = d.limit > 0 ? Math.min(d.limit, (has - facts.e * facts.full(amps) * omega) / facts.r) : (has - facts.e * facts.full(amps) * omega) / facts.r;
    return Math.max(0, phases * facts.e * facts.full(amps) * amps - facts.drag(omega));
  };
  const room = (STANDS - OUT) * (1 / (1 / coil.loses + 1 / body.loses));
  const lasting = (omega: number) => {
    let [low, high] = [0, most(omega)];
    const iron = facts.ironWatts(omega);
    const allowed = Math.max(0, (STANDS - OUT) - iron / body.loses) / (1 / coil.loses + 1 / body.loses);
    for (let k = 0; k < 24; k += 1) { const mid = (low + high) / 2; if (run(mid, omega, STANDS).copper <= allowed) low = mid; else high = mid; }
    return low;
  };
  const heat = (torque: number, omega: number, seconds: number): Warmth => warmBoth(coil, body, (hot) => [run(torque, omega, Math.min(hot, 600)).copper, facts.ironWatts(omega)], seconds, STANDS);
  let [low, high] = [0, has / Math.max(1e-9, facts.e)];
  if (!facts.problem) for (let k = 0; k < 34; k += 1) { const mid = (low + high) / 2; if (most(mid) > 0) low = mid; else high = mid; }
  const amount = (n: number) => m("amount", { n });
  return {
    problem: facts.problem, volts: d.volts, limit: d.limit, stands: STANDS, room, off: forceSure(d, roundOff(d)), heatOff: heatSure(d, HEAT_OFF), ohmsSure: d.fit?.ohms !== undefined, most, lasting, top: Math.max(1, low / TURN), run, warm: heat,
    jam: () => {
      const amps = (ohms: number) => (d.limit > 0 ? Math.min(d.limit, has / ohms) : has / ohms);
      const first = amps(facts.r);
      const hot = facts.r * hotter(STANDS);
      const safe = (Math.sqrt(brush ** 2 + 4 * phases * hot * room * 0.7) - brush) / (2 * phases * hot);
      const step = 10 ** (Math.floor(Math.log10(safe)) - 1);
      return {
        amps: first, torque: phases * facts.e * facts.full(first) * first, takes: phases * first ** 2 * facts.r + brush * first, hot: phases * amps(hot) ** 2 * hot + brush * amps(hot),
        warm: warmBoth(coil, body, (now) => { const ohms = facts.r * hotter(now); return [phases * amps(ohms) ** 2 * ohms + brush * amps(ohms), 0]; }, FOR_GOOD, STANDS), safe: Number((Math.floor(safe / step) * step).toPrecision(2)),
      };
    },
    flies: facts.flies, inertia: facts.inertia, magnets: { hot: grade.hot, br: grade.br, at: (warmth) => (d.drive === "brushed" ? OUT + 0.4 * (warmth.body - OUT) : OUT + 0.7 * (warmth.body - OUT)) },
    size: [row(facts.m === 1 ? "ohmsAll" : "ohms", facts.r, "Ω"), { label: m("num.kv"), value: m("amount", { n: a(kvOf(facts), "rpm/V") }) }, row("gapTesla", facts.tesla, "T"), row("toothTesla", facts.toothTesla, "T"), { label: m("num.fill"), value: m("amount", { n: a(facts.fill * 100, "%") }) }, row("across", facts.across, "mm"), row("weight", (facts.copperKg + facts.magnetKg + facts.ironKg) * 1000, "g"), { label: m("num.turnsAll"), value: amount(d.turns * d.slots) }],
    // Wire wound by hand fills 0.6 to 0.7 of a slot, counted as here in squares of lacquered wire (0.45 to 0.5 of the slot as bare
    // copper: Hendershot and Miller, "Design of Brushless Permanent-Magnet Machines", slot fill; from memory). Up to 0.92 the sums
    // allow it, but nobody winds that: above 0.7 the result says the wire may not go in.
    extra: [...(facts.toothTesla > 1.75 ? [{ id: "full", level: "warn" as const, text: m("find.full", { n: a(facts.toothTesla, "T") }) }] : []), ...(facts.fill > TIGHT ? [{ id: "tight", level: "warn" as const, text: m("find.tight", { n: a(facts.fill * 100, "%") }) }] : [])],
    notes: [m(d.fit ? "note.matched" : d.drive === "brushed" ? "note.brushed" : "note.round", { off: a(roundOff(d) * 100, "%") }), m(d.drive === "brushed" ? "note.wears" : "note.driver")],
  };
}
export const factsFor = (d: RoundDesign): RoundFacts => roundFacts(d);
export const tryRound = (design: Design, test: Test): Report => tryTurner(roundTurner(design.round), design, test);
