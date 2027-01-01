import { tryBought } from "./bought";
import { sizeOf } from "./engine";
import { guard } from "./guard";
import { ENGINE, ENGINE_LIMITS, MOTOR, MOTOR_LIMITS, PULL_LIMITS, ROUND_LIMITS, STEP_LIMITS, SWING_LIMITS } from "./doc";
import { boughtIdeas, pullIdeas, roundIdeas, stepIdeas, swingIdeas, wind, type Idea } from "./ideas";
import { needOf } from "./job";
import { factsOf, fitTracks, phaseVolts, problemOf, running, safeAmps } from "./motor";
import { geared, neat, suggestBought, suggestPull, suggestRound, suggestStep, suggestSwing, worst } from "./size";
import { tryStep } from "./step";
import { strains, tryEngine } from "./tryEngine";
import { tryMotor } from "./tryMotor";
import { tryPull, trySwing } from "./tryPull";
import { tryRound } from "./tryRound";
import type { Change, Design, EngineDesign, Job, Kind, MotorDesign, Msg, Report, Test, With } from "./types";

const TURN = Math.PI / 30;
const TRY: Record<Kind, (design: Design, test: Test) => Report> = { motor: tryMotor, round: tryRound, step: tryStep, pull: tryPull, swing: trySwing, engine: tryEngine, bought: tryBought };
/** Every result goes through the same last check: never pass beside something that fails, never a number that is none. */
export const run = (design: Design, test: Test): Report => guard(TRY[design.kind](design, test));
const m = (key: string, vars?: Msg["vars"]): Msg => ({ key: `motion.better.${key}`, vars });
const a = (n: number, u: string) => ({ n, u });

/** Same shape, another size. Electric sizes such as volts stay. */
export function scaled(motor: MotorDesign, by: number): MotorDesign {
  const out = { ...motor };
  for (const key of ["out", "hole", "magnetOut", "magnetHole", "thick", "gap", "tall", "wire"] as const) {
    const [low, high] = MOTOR_LIMITS[key]!;
    out[key] = Math.min(high, Math.max(low, neat(motor[key] * by)));
  }
  if (motor.coils === "board") out.board = motor.board;
  return out;
}
/** Thick wire is split into strands of about 0.3 mm, or the magnets that pass heat it. */
const stranded = (wire: number) => Math.min(1000, Math.max(1, Math.round((wire / 0.3) ** 2)));
/** Another number of turns in the same room: thinner wire for more of them. */
export function wound(motor: MotorDesign, turns: number): MotorDesign {
  const n = Math.min(2000, Math.max(1, Math.round(turns)));
  const wire = Math.min(12, Math.max(0.03, Number((motor.wire * Math.sqrt(motor.turns / n)).toPrecision(3))));
  return { ...motor, turns: n, wire, strands: stranded(wire) };
}
/** The turns that let the supply just reach the speed with a third to spare. */
function suited(motor: MotorDesign, job: Job): MotorDesign {
  const need = needOf(job);
  const facts = factsOf(motor);
  if (facts.problem) return motor;
  const now = running(motor, facts, need.torque, need.rpm * TURN, 90);
  return wound(motor, (motor.turns * 0.68 * phaseVolts(motor)) / now.volts);
}
/** How far it is from good, with everything that is wrong counted, so that mending one of two faults shows. */
// What cannot be made at all is worse than anything that can.
const trouble = (report: Report) => report.findings.some((item) => item.text.key.startsWith("motion.cannot.")) ? 90 : report.findings.reduce((sum, item) => sum + Math.max(0, Math.log((item.used ?? 0) / 0.75 || 1)), 0);

/** A motor sized for the job: the smallest of this shape that does it with some to spare. */
export function suggestMotor(design: Design, volts: number): Design {
  const { watts } = needOf(design.job);
  // Small motors turn fast, big ones slowly.
  const pace = Math.min(8000, Math.max(300, 3000 * (50 / Math.max(1, watts)) ** 0.25));
  const job = geared(design.job, pace / 4, pace * 2);
  const at = (size: number): Design => ({ ...design, kind: "motor", job, motor: suited({ ...scaled(MOTOR, size), volts }, job) });
  // Too small gets hot and weak; too big flings its magnets off. So look from small to big, not half-way each time.
  const tried = (size: number) => {
    const plan = at(size);
    const report = problemOf(plan.motor) ? null : tryMotor(plan, "job");
    return { plan, used: report ? worst(report) : Infinity, good: report?.verdict === "pass" && worst(report) < 0.8 };
  };
  // Those that do it are about as big as half the cube root of the watts says. A third of that is surely too small.
  const least = Math.min(5, Math.max(0.1, 0.15 * Math.cbrt(watts)));
  let best = tried(least);
  let last = least;
  for (let size = least; size < 14; size *= 1.3) {
    const now = size === least ? best : tried(size);
    if (now.good) {
      best = now;
      for (let [low, high, k] = [last, size, 0]; k < 2; k += 1) { const half = tried(Math.sqrt(low * high)); if (half.good) { best = half; high = Math.sqrt(low * high); } else low = Math.sqrt(low * high); }
      break;
    }
    if (now.used < best.used) best = now;
    last = size;
  }
  // Every real driver has a limit. Twice what the job takes leaves room to speed up, and is kinder when it jams.
  const need = needOf(job);
  const facts = factsOf(best.plan.motor);
  const limit = facts.problem ? 0 : neat(2 * running(best.plan.motor, facts, need.torque, need.rpm * TURN, 90).amps);
  return { ...best.plan, motor: { ...best.plan.motor, limit: Math.min(1000, limit) } };
}

const KINDS: { upTo: number; engine: Partial<EngineDesign> }[] = [
  { upTo: 700, engine: { bore: 39, stroke: 30, squeeze: 8, breathing: "small", bestAt: 5500, tank: 0.6 } },
  { upTo: 9000, engine: { bore: 68, stroke: 45, squeeze: 9, breathing: "simple", bestAt: 2600, tank: 3 } },
  { upTo: 25000, engine: { bore: 72, stroke: 72, squeeze: 9.5, breathing: "good", bestAt: 4500, tank: 12 } },
  { upTo: 200000, engine: { bore: 80, stroke: 85, cylinders: 4, valves: 4, variable: true, squeeze: 10.5, breathing: "good", bestAt: 4000, block: "aluminium", rodOf: "steel", cooling: "water", tank: 50 } },
  { upTo: Infinity, engine: { bore: 100, stroke: 92, cylinders: 8, valves: 4, variable: true, squeeze: 11, breathing: "good", bestAt: 4000, block: "iron", rodOf: "steel", cooling: "water", tank: 80 } },
];
/** Walls and rods that use six tenths of what the metal lasts. */
export function strong(engine: EngineDesign, rpm: number): EngineDesign {
  const now = strains(engine, rpm);
  return { ...engine, wall: Math.max(2, neat((engine.wall * now.wall) / 0.6)), rod: Math.max(3, neat(engine.rod * Math.sqrt(now.rod / 0.6))) };
}
export function suggestEngine(design: Design): Design {
  const { watts } = needOf(design.job);
  const kind = KINDS.find((item) => watts <= item.upTo)!;
  const engine = { ...ENGINE, ...kind.engine };
  const job = geared(design.job, engine.bestAt * 0.75, engine.bestAt * 1.4);
  const at = (size: number): Design => {
    const [bore, stroke] = [neat(engine.bore * size), neat(engine.stroke * size)];
    return { ...design, kind: "engine", job, engine: strong({ ...engine, bore: Math.max(8, bore), stroke: Math.max(6, stroke) }, needOf(job).rpm) };
  };
  // Nobody publishes engines with cylinders under about 25 cc, so nothing smaller is suggested.
  let [low, high] = [Math.cbrt(25 / ((Math.PI / 4000) * engine.bore ** 2 * engine.stroke)), 2.5];
  const least = at(low);
  if (tryEngine(least, "job").verdict === "pass") return least;
  let best = at(high);
  for (let k = 0; k < 9; k += 1) {
    const size = Math.sqrt(low * high);
    const plan = at(size);
    const report = tryEngine(plan, "job");
    if (report.verdict !== "fail" && (report.findings[0].used ?? 9) < 0.75) { best = plan; high = size; } else low = size;
  }
  return best;
}

/** A design made for its job alone. */
export function make(design: Design, how: With, volts: number): Design {
  const from = { ...design, job: { ...design.job, gear: 1 } };
  switch (how) {
    case "round": return suggestRound(from, volts, "brushless");
    case "brushed": return suggestRound(from, volts, "brushed");
    case "step": return suggestStep(from, volts);
    case "pull": return suggestPull(from, volts, "plunger");
    case "voice": case "hold": return suggestPull(from, volts, how);
    case "swing": return suggestSwing(from, volts);
    case "engine": return suggestEngine(from);
    case "bought": return suggestBought(from, volts);
    default: return suggestMotor(from, volts);
  }
}
/** The same way of making it as the design already has. */
export const voltsOf = (design: Design): number => (design.kind === "engine" ? 24 : design.kind === "bought" ? design.bought.supply : design[design.kind].volts);
export const howOf = (design: Design): With => (design.kind === "round" && design.round.drive === "brushed" ? "brushed" : design.kind === "pull" && design.pull.works !== "plunger" ? design.pull.works : design.kind);

function motorIdeas(design: Design): Idea[] {
  const { motor, job } = design;
  const out: Idea[] = [];
  const add = (id: string, text: Msg, patch: Partial<MotorDesign>, more: Partial<Job> = {}) => out.push({ id, text, design: { ...design, motor: { ...motor, ...patch }, job: { ...job, ...more } } });
  if (motor.sides === 1) add("sides", m("sides"), { sides: 2 });
  if (!motor.steel) add("steel", m("steel"), { steel: true });
  if (motor.grade !== "N52") add("grade", m("grade"), { grade: "N52" });
  add("cooler", m("cooler"), { grade: "SmCo" });
  if (motor.gap > 0.25) add("gap", m("gap", { n: a(neat(Math.max(0.2, motor.gap * 0.6)), "mm") }), { gap: neat(Math.max(0.2, motor.gap * 0.6)) });
  add("thick", m("thick", { n: a(neat(motor.thick * 1.5), "mm") }), { thick: neat(motor.thick * 1.5) });
  if (motor.coils === "wire") {
    for (const by of [1.5, 0.67, 0.4]) { const next = wound(motor, motor.turns * by); if (next.turns !== motor.turns) add(`turns${by}`, wind(motor, { turns: next.turns, wire: next.wire }), next); }
    add("tall", m("tall", { n: a(neat(motor.tall * 1.5), "mm") }), { tall: neat(motor.tall * 1.5), wire: neat(motor.wire * 1.22) });
  } else {
    const copper = [35, 70, 105, 140].find((n) => n > motor.copper + 1);
    if (copper) add("copper", m("copper", { n: a(copper, "µm") }), { copper });
    add("layers", m("layers", { n: motor.layers + 2 }), { layers: motor.layers + 2 });
    if (motor.layers > 2) add("fewLayers", m("fewLayers", { n: motor.layers - 2 }), { layers: motor.layers - 2 });
    add("track", m("track", { n: a(neat(motor.track * 1.5), "mm") }), { track: neat(motor.track * 1.5) });
    const thin = fitTracks(motor);
    if (thin.track < motor.track) add("thin", m("thin", { n: a(thin.track, "mm"), space: a(thin.space, "mm"), copper: a(thin.copper, "µm") }), thin);
    for (const [count, poles] of [[6, 8], [9, 8], [12, 10]]) if (count < motor.count) { const next = { ...motor, count, poles }; add(`coils${count}`, m("fewCoils", { n: count, poles }), { count, poles, ...fitTracks(next) }); }
  }
  if (motor.coils === "wire" && motor.wire > 0.2) add("strands", m("strands", { n: motor.strands * 4 }), { strands: Math.min(1000, motor.strands * 4) });
  add("size", m("size"), scaled(motor, 1.25));
  add("volts", m("volts", { n: a(neat(motor.volts * 1.5), "V") }), { volts: neat(motor.volts * 1.5) });
  const safe = safeAmps(motor);
  if (safe > 0 && (motor.limit === 0 || safe < motor.limit)) add("limitTo", m("limitTo", { n: a(safe, "A") }), { limit: safe });
  if (motor.limit > 0) add("limit", m("limit", { n: a(neat(motor.limit * 1.5), "A") }), { limit: neat(motor.limit * 1.5) });
  for (const by of [2, 0.5]) add(`gear${by}`, m("gear", { n: neat(job.gear * by) }), {}, { gear: neat(job.gear * by) });
  if (motor.cooling !== "metal") add("cool", m(motor.cooling === "fan" ? "metal" : "fan"), { cooling: motor.cooling === "fan" ? "metal" : "fan" });
  return out;
}
function engineIdeas(design: Design): Idea[] {
  const { engine, job } = design;
  const { rpm } = needOf(job);
  const out: Idea[] = [];
  const add = (id: string, text: Msg, patch: Partial<EngineDesign>, more: Partial<Job> = {}) => out.push({ id, text, design: { ...design, engine: { ...engine, ...patch }, job: { ...job, ...more } } });
  const gear = neat((job.gear * engine.bestAt * 1.1) / Math.max(1, rpm));
  if (Math.abs(gear / job.gear - 1) > 0.15) add("gear", m("gear", { n: gear }), {}, { gear });
  const bestAt = Math.min(20000, Math.max(300, neat(rpm)));
  if (Math.abs(bestAt / engine.bestAt - 1) > 0.2 && rpm > 500) add("bestAt", m("bestAt", { n: a(bestAt, "rpm") }), { bestAt });
  for (const by of [1.1, 1.3]) { const bore = neat(engine.bore * by); add(`bore${by}`, m("bore", { n: a(bore, "mm") }), { bore, wall: neat(engine.wall * by), rod: neat(engine.rod * by) }); }
  if (engine.cylinders < 12) { const n = engine.cylinders < 2 ? 2 : engine.cylinders + 2; add("cylinders", m("cylinders", { n }), { cylinders: n }); }
  const next = { small: "simple", simple: "good", good: "tuned", tuned: null }[engine.breathing] as EngineDesign["breathing"] | null;
  if (next) add("breathing", m(`breathing.${next}`), { breathing: next });
  if (engine.valves === 2 && engine.strokes === 4) add("valves", m("valves"), { valves: 4 });
  if (engine.boost < 2) add("boost", m("boost", { n: a(engine.boost + 0.5, "bar") }), { boost: engine.boost + 0.5 });
  if (engine.boost > 0) add("lessBoost", m("boost", { n: a(Math.max(0, neat(engine.boost - 0.5)), "bar") }), { boost: Math.max(0, neat(engine.boost - 0.5)) });
  for (const by of [1.5, -2]) { const squeeze = Math.min(25, Math.max(5, engine.squeeze + by)); if (squeeze !== engine.squeeze) add(`squeeze${by}`, m("squeeze", { n: squeeze }), { squeeze }); }
  add("stroke", m("stroke", { n: a(neat(engine.stroke * 0.8), "mm") }), { stroke: neat(engine.stroke * 0.8) });
  const firm = strong(engine, rpm);
  if (firm.wall > engine.wall * 1.05) add("wall", m("wall", { n: a(firm.wall, "mm") }), { wall: firm.wall });
  if (firm.rod > engine.rod * 1.05) add("rod", m("rod", { n: a(firm.rod, "mm") }), { rod: firm.rod });
  if (engine.rodOf !== "steel") add("rodOf", m("rodOf"), { rodOf: "steel" });
  if (engine.cooling === "air") add("water", m("water"), { cooling: "water" });
  return out;
}
const LIMITS: Record<Exclude<Kind, "bought">, Partial<Record<string, [number, number]>>> = { motor: MOTOR_LIMITS, round: ROUND_LIMITS, step: STEP_LIMITS, pull: PULL_LIMITS, swing: SWING_LIMITS, engine: ENGINE_LIMITS };
const inside = (design: Design) => {
  if (design.kind === "bought") return true;
  const own = design[design.kind] as unknown as Record<string, number>;
  return Object.entries(LIMITS[design.kind]).every(([key, range]) => own[key] >= range![0] && own[key] <= range![1]);
};
const IDEAS: Record<Kind, (design: Design, failing: boolean) => Idea[]> = { motor: motorIdeas, engine: engineIdeas, round: roundIdeas, step: stepIdeas, pull: pullIdeas, swing: swingIdeas, bought: boughtIdeas };

// Not knowing is no improvement on failing.
const RANK = { fail: 2, unknown: 2, warn: 1, pass: 0 };
/** Power drawn, or the size where that is not worked out: what a better design uses less of. */
const cost = (design: Design, report: Report) => {
  const take = ["average", "takes", "fuel", "weightAll"].map((id) => report.numbers.find((item) => item.label.key === `motion.num.${id}`)).find(Boolean);
  if (take) return (take.value.vars!.n as { n: number }).n;
  return design.kind === "engine" ? sizeOf({ ...design.engine, bore: design.engine.bore / 1000, stroke: design.engine.stroke / 1000 }) : 1;
};
/**
 * Changes that were tried and came out better: they make a failing design pass or come closer, or a good one use clearly less power.
 * When no single change is enough, the best ones are put together, up to four.
 */
export function* better(design: Design, test: Test): Generator<null, Change[], void> {
  const first = run(design, test);
  // A sheet that cannot be, or looks wrong, is mended whatever the test. Nothing else is offered on the test of the most it can do.
  const sheet = first.findings[0]?.id === "sheet";
  // Each unit that would mend the sheet is offered with what the test then says, whether or not the job is then done. So is one for a
  // sheet that is only in doubt: read rightly a part may well be weaker, and that is no reason to keep it from the list.
  const mended: Change[] = [];
  const unit = first.findings[0]?.id === "unit";
  if (sheet || unit) {
    for (const idea of IDEAS[design.kind](design, sheet).filter((one) => inside(one.design) && (sheet || one.id.startsWith("slip-")))) {
      const report = run(idea.design, test);
      yield null;
      if (report.findings[0]?.id !== "sheet") mended.push({ id: idea.id, text: idea.text, design: idea.design, before: worst(first), after: worst(report), passes: report.verdict === "pass", ...(report.verdict === "warn" ? { close: true } : {}) });
    }
  }
  if (sheet || test === "most") return mended;
  const failing = first.verdict === "fail" || first.verdict === "warn";
  const ideas = (from: Design) => IDEAS[from.kind](from, failing).filter((idea) => inside(idea.design));
  const rate = (at: Design, report: Report) => (failing ? RANK[report.verdict] * 100 + Math.min(90, trouble(report)) : cost(at, report));
  const was = rate(design, first);
  // Mending a jam by making the motor too weak for its job would be no help.
  const jobWas = test === "jam" ? RANK[run(design, "job").verdict] : 2;
  const keeps = (at: Design) => test !== "jam" || RANK[run(at, "job").verdict] <= jobWas;
  const found: (Change & { rate: number })[] = [];
  for (const idea of ideas(design)) {
    if (idea.id.startsWith("slip-")) continue;
    // A fan takes power of its own, which is not counted, so it is no saving.
    if (idea.id === "cool" && !failing) continue;
    const report = run(idea.design, test);
    // Where the outcome cannot be told, neither can that it is better.
    if (report.verdict === "unknown") { yield null; continue; }
    const now = rate(idea.design, report);
    const passes = report.verdict === "pass";
    const close = report.verdict === "warn" && first.verdict === "fail";
    // Mending a small fault is no help when the worst one gets worse.
    if (failing ? now < was - 0.03 && (passes || close || worst(report) <= worst(first) * 1.001) : report.verdict === "pass" && now < was * 0.93) if (keeps(idea.design)) found.push({ ...idea, before: failing ? worst(first) : was, after: failing ? worst(report) : now, passes: failing ? passes : true, close: failing && close, rate: now });
    yield null;
  }
  found.sort((x, y) => x.rate - y.rate);
  const best = found.slice(0, 5);
  if (failing && first.verdict === "fail" && !found.some((item) => item.passes) && found.length) {
    let at: Change & { rate: number } = found[0];
    let steps = 1;
    for (let k = 0; k < 3 && !at.passes; k += 1) {
      let next = null as (typeof found)[number] | null;
      for (const idea of ideas(at.design)) {
        const report = run(idea.design, test);
        const now = rate(idea.design, report);
        if (report.verdict !== "unknown" && now < (next?.rate ?? at.rate) - 0.01 && keeps(idea.design)) next = { ...idea, before: worst(first), after: worst(report), passes: report.verdict === "pass", close: report.verdict === "warn", rate: now };
        yield null;
      }
      if (!next) break;
      steps += 1;
      at = next;
    }
    if (steps > 1 && (at.passes || (at.close && !found[0].close))) best.unshift({ ...at, id: "together", text: m("together"), many: true });
  }
  return [...mended, ...best].map(({ id, text, many, design: plan, before, after, passes, close }) => ({ id, text, design: plan, before, after, passes, ...(many ? { many } : {}), ...(close ? { close } : {}) }));
}
