import { careNotes } from "../build/care";
import { attackOn, type Attack, type MaterialId } from "../build/materials";
import { fluidById, MIX, type Fluid } from "../build/mixes";
import { endPull, wallShear } from "../build/pressure";
import { friction, jetAt, pressureFor, reachInAir } from "../build/spray";
import type { Design } from "../build/types";
import type { Finding } from "../motion/types";
import type { Idea } from "./better";
import { HOSE, STOCK } from "./stock";
import type { Answer, Flow, HoseId, Machine, MachineTest, Msg, StockId } from "./types";

const AIR = 1.013;
const G = 9.81;
/** Gas that swells fast cools and loses more pressure than its room alone would say. Between slow (1) and very fast (1.4). */
const SWELLS = 1.2;
/** How many times stronger than its pressure a container or a hose must be. */
const SPARE = 4;
const PRINTED: StockId[] = ["pla", "petg", "nylonPrint"];
const n = (value: number, u: string) => ({ n: value, u });
const is = (value: number, u: string): Msg => ({ key: "machine.value", vars: { n: n(value, u) } });

/** Several common ones, or the reader's own from the Bench. */
export function fluidOf(flow: Flow): Fluid | null {
  return flow.fluid === "mix" ? (flow.mix ? fluidById({ mixes: [flow.mix] } as unknown as Design, MIX + flow.mix.id) : null) : fluidById({ mixes: [] } as unknown as Design, flow.fluid);
}
const area = (mm: number) => (Math.PI / 4) * (mm / 1000) ** 2;
/** mL there are to send out. */
export const amountOf = (flow: Flow) => (flow.source === "syringe" ? area(flow.bore) * flow.stroke * 1000 : flow.liquid);

export interface Losses { hose: number; valve: number; end: number }
/** Pa each part takes when this many cubic metres a second go through. */
export function lossesAt(flow: Flow, fluid: Fluid, q: number): Losses {
  const [rho, mu] = [fluid.densityKgM3, fluid.viscosityPas!];
  const speed = q / area(flow.hole);
  const moving = 0.5 * rho * speed ** 2;
  const re = (rho * speed * flow.hole) / 1000 / mu;
  const hose = (friction(re) * (flow.long / flow.hole) + 0.5 + 0.9 * flow.bends) * moving;
  let valve = 0;
  if (flow.valve > 0 && flow.valve < flow.hole) {
    const through = q / area(flow.valve);
    // A thin hole squeezes the stream to 0.62 of itself, and behind it the stream spreads again. As wide as the hose it takes nothing.
    // A thick liquid also has to be sheared through it.
    const wide = flow.valve / flow.hole;
    valve = 0.5 * rho * through ** 2 * (1 / (0.62 + 0.38 * wide ** 6) - wide ** 2) ** 2 + ((32 * mu * through * 2) / (flow.valve ** 2 / 1000)) * (1 - wide ** 4);
  }
  const end = flow.end === "nozzle" ? pressureFor(fluid, q / area(flow.nozzle), flow.nozzle, flow.straight, Math.max(flow.nozzle, flow.hole)) : flow.end === "open" ? moving : 0;
  return { hose, valve, end };
}
/** Pa the source gives after `out` mL are gone, with `q` cubic metres a second going out. */
export function pushOf(flow: Flow, fluid: Fluid, out: number, q: number): number {
  switch (flow.source) {
    case "tank": return (flow.steady ? flow.bar : (flow.bar + AIR) * (flow.gas / (flow.gas + out)) ** SWELLS - AIR) * 1e5;
    case "pump": return flow.most * 1e5 * (1 - q / (flow.lpm / 60000));
    case "syringe": return (flow.push / area(flow.bore)) * 0.9;
    case "height": return fluid.densityKgM3 * G * flow.height;
  }
}
/** The most pressure there can be, bar. */
export const topBar = (flow: Flow, fluid: Fluid) => pushOf(flow, fluid, 0, 0) / 1e5;
const against = (flow: Flow) => (flow.end === "cylinder" ? (flow.load * 1.1) / area(flow.ram) : 0);
/** Cubic metres a second that settle. */
export function flowAt(flow: Flow, fluid: Fluid, out: number): number {
  const spare = (q: number) => { const lost = lossesAt(flow, fluid, q); return pushOf(flow, fluid, out, q) - against(flow) - lost.hose - lost.valve - lost.end; };
  if (spare(1e-15) <= 0) return 0;
  let [low, high] = [1e-15, flow.source === "pump" ? flow.lpm / 60000 : 1];
  if (spare(high) > 0) return high;
  for (let k = 0; k < 70; k += 1) { const middle = Math.sqrt(low * high); if (spare(middle) > 0) low = middle; else high = middle; }
  return low;
}

export interface Moment { t: number; bar: number; ml: number; out: number; reach: number; push: number }
export interface Run { moments: Moment[]; /** It stopped before all of it was out, or before the cylinder was all the way. */ stopped: boolean; goal: number; /** It still ran after three days: no more was looked at. */ endless?: boolean }
export function timeline(flow: Flow, fluid: Fluid): Run {
  const has = amountOf(flow);
  const wants = flow.end === "cylinder" ? area(flow.ram) * flow.way * 1000 : has;
  const goal = Math.min(has, wants);
  const moments: Moment[] = [];
  const steps = 120;
  let t = 0;
  for (let k = 0; k <= steps; k += 1) {
    const out = (goal * k) / steps;
    const q = flowAt(flow, fluid, out);
    const jet = flow.end === "nozzle" ? jetAt(fluid, q / area(flow.nozzle), flow.nozzle, flow.straight, Math.max(flow.nozzle, flow.hole)) : null;
    moments.push({ t, bar: pushOf(flow, fluid, out, q) / 1e5, ml: q * 1e6, out, reach: jet ? reachInAir(fluid, jet, flow.nozzle) : 0, push: jet?.pushN ?? 0 });
    if (k === steps) break;
    if (q < 1e-12 || t > 86400 * 3) return { moments, stopped: true, goal: wants, endless: q >= 1e-12 };
    t += (goal / steps) * 1e-6 / q;
  }
  return { moments, stopped: goal < wants - 1e-9, goal: wants };
}

/** Bar the container may be kept at, with spare. Its ends and lid are not looked at. */
export function tankBar(flow: Flow): number {
  const stock = STOCK[flow.of];
  const [inside, outside] = [flow.inner / 2, flow.inner / 2 + flow.wall];
  const lasting = stock.plastic ? 0.25 : 1;
  const round = (stock.once * lasting) / wallShear(inside, outside);
  // Printed standing up, the layers can be pulled apart by the push on the ends.
  const ends = PRINTED.includes(flow.of) ? (stock.once * lasting * 0.3) / endPull(inside, outside) : Infinity;
  return (Math.min(round, ends) / SPARE) * 10;
}
export const hoseBar = (flow: Flow) => ((HOSE[flow.hose].bursts * 2 * flow.hoseWall) / (flow.hole + flow.hoseWall) / SPARE) * 10;
/** Exactly at its limit is still allowed, whatever the last digit says. */
const LIMIT = 1 + 1e-9;
const hasTank = (flow: Flow) => flow.source === "tank";
/** What the hose feels when the valve slams shut, bar on top. */
const knockOf = (flow: Flow, fluid: Fluid, ml: number) => (flow.valve > 0 ? Math.min(1, (flow.long / 1000 / HOSE[flow.hose].knock) * 2 / 0.02) * fluid.densityKgM3 * HOSE[flow.hose].knock * ((ml * 1e-6) / area(flow.hole)) / 1e5 : 0);

/**
 * Z17-1: what each tank and hose is made of in the tables of Build, which say what a liquid does to it. What is not in them (acetal,
 * silicone, soft PVC, copper) has no published pair here: water does none of them harm, and for anything else the answer says so.
 */
const TANK_IS: Partial<Record<StockId, MaterialId>> = { pla: "pla", petg: "petg", nylonPrint: "nylon", nylon: "nylon", brass: "brass", aluminium: "aluminium", stainless: "stainless", steel: "steel", hard: "steel" };
const HOSE_IS: Partial<Record<HoseId, MaterialId>> = { pu: "tpu", nylon: "nylon", steel: "steel" };
export interface Bite { part: "tank" | "hose"; worst: Attack | "unknown"; by?: string; /** Hydrogen comes off. */ gas: boolean }
/** What the liquid does to what holds it. */
export function bites(flow: Flow, fluid: Fluid): Bite[] {
  const on = (part: Bite["part"], id?: MaterialId): Bite => {
    const wet = fluid.parts.filter((item) => item.pct > 0);
    if (!id) return { part, worst: wet.every((item) => item.id === "water") ? "ok" : "unknown", gas: false };
    const { worst, by, unknown } = attackOn(id, wet);
    return { part, worst: worst !== "bad" && unknown.length ? "unknown" : worst, by: by[0], gas: worst === "bad" && id === "aluminium" };
  };
  return [...(hasTank(flow) ? [on("tank", TANK_IS[flow.of])] : []), on("hose", HOSE_IS[flow.hose])];
}
const RUINS: Record<Bite["worst"], number> = { ok: 0, care: 1, unknown: 2, bad: 3 };
const madeOf = (flow: Flow, part: Bite["part"]): Msg => ({ key: part === "tank" ? `machine.stock.${flow.of}` : `machine.hose.${flow.hose}` });
/** What the report says of that: what is ruined, what is slowly affected, and what nobody was found to have tried. */
function bitten(flow: Flow, fluid: Fluid): { ruined?: Msg; findings: Finding[]; notes: Msg[] } {
  const findings: Finding[] = [];
  const notes: Msg[] = [];
  let ruined: Msg | undefined;
  for (const { part, worst, by, gas } of bites(flow, fluid)) {
    const vars = { fluid: fluid.name as Msg, material: madeOf(flow, part), part: { key: worst === "unknown" ? `machine.flow.part.${part}Small` : `machine.flow.part.${part}` }, ...(by ? { by: { key: `build.liquid.${by}` } } : {}) };
    if (worst === "bad") { const text = { key: gas ? "machine.flow.attackedGas" : "machine.flow.attacked", vars }; ruined ??= text; findings.push({ id: `attack-${part}`, level: "fail", text: { key: "build.attack.bad", vars } }); }
    else if (worst === "care") findings.push({ id: `attack-${part}`, level: "warn", text: { key: "build.attack.care", vars } });
    else if (worst === "unknown") notes.push({ key: "machine.flow.note.untested", vars });
  }
  return { ruined, findings, notes };
}

const nothing = (headline: Msg, verdict: Answer["verdict"] = "unknown"): Answer => ({ verdict, headline, numbers: [], findings: [], notes: [], curve: [], need: null, off: 0, between: [] });
const strength = (flow: Flow, bar: number, knock: number): Finding[] => {
  const level = (used: number): Finding["level"] => (used > LIMIT ? "fail" : used > 0.85 ? "warn" : "ok");
  const out: Finding[] = [];
  if (hasTank(flow)) { const safe = tankBar(flow); out.push({ id: "tank", used: bar / safe, level: level(bar / safe), text: { key: "machine.flow.tank", vars: { bar: n(bar, "bar"), safe: n(safe, "bar"), bursts: n(safe * SPARE, "bar") } } }); }
  const safe = hoseBar(flow);
  out.push({ id: "hose", used: bar / safe, level: level(bar / safe), text: { key: "machine.flow.hose", vars: { bar: n(bar, "bar"), safe: n(safe, "bar"), bursts: n(safe * SPARE, "bar") } } });
  // A knock is short: half of the spare may be used for it.
  if (knock > bar * 0.2) { const used = (bar + knock) / (safe * 2); out.push({ id: "knock", used, level: used > LIMIT ? "warn" : "ok", text: { key: "machine.flow.knock", vars: { bar: n(bar + knock, "bar") } } }); }
  return out;
};

export function runFlow(machine: Machine, test: MachineTest): Answer {
  const { flow } = machine;
  const fluid = fluidOf(flow);
  if (!fluid) return nothing({ key: "build.spray.noFluid" });
  if (fluid.blocked) return nothing(fluid.blocked as Msg, fluid.blocked.key === "build.mix.noThickness" ? "unknown" : "fail");
  const liquid = bitten(flow, fluid);
  const care = careNotes(fluid, flow.end === "nozzle") as Msg[];
  if (test === "most" && liquid.ruined) return { ...nothing(liquid.ruined, "fail"), findings: liquid.findings, notes: care };
  if (test === "most") {
    if (flow.source === "height") return nothing({ key: "machine.flow.most.height" });
    const safe = Math.min(hoseBar(flow), hasTank(flow) ? tankBar(flow) : Infinity);
    const tell = (bar: number) => runFlow({ ...machine, flow: { ...withBar(flow, fluid, bar), reach: 0, seconds: 0 } }, "job");
    let told = tell(safe);
    // A jet does not go ever farther with more pressure: past a point it breaks into finer drops that the air stops sooner. So the
    // farthest reach is looked for at every pressure up to the safe one, and the answer names the pressure it was found at.
    let best = safe;
    if (flow.end === "nozzle" && told.need) {
      const reach = (answer: Answer) => (answer.verdict === "pass" || answer.findings.some((item) => item.level === "fail") ? answer.need?.torque ?? 0 : 0);
      let far = reach(told);
      for (let k = 1; k < 48; k += 1) { const bar = safe * 0.02 ** (k / 48); const now = tell(bar); if (reach(now) > far * 1.0005) { far = reach(now); best = bar; told = now; } }
      if (best < safe) for (const bar of [best * 1.04, best * 1.02, best * 0.98, best * 0.96]) { const now = bar < safe ? tell(bar) : told; if (reach(now) > far) { far = reach(now); best = bar; told = now; } }
    }
    // Where nothing comes out even then, that is the answer, in its own words.
    if (told.verdict !== "pass" && !told.findings.some((item) => item.level === "fail")) return { ...told, need: null };
    const first = hasTank(flow) && tankBar(flow) < hoseBar(flow) ? "tank" : "hose";
    return { ...told, headline: { key: `machine.flow.most.${flow.end === "nozzle" ? (best < safe * 0.97 ? "nozzleBest" : "nozzle") : flow.end === "cylinder" ? "cylinder" : "open"}`, vars: { best: n(best, "bar"), bar: n(safe, "bar"), part: { key: `machine.flow.part.${first}` }, reach: n(told.need?.torque ?? 0, "m"), force: n(((safe * 1e5) / 1.1) * area(flow.ram), "N") } }, need: null, findings: told.findings.filter((item) => item.id === "tank" || item.id === "hose") };
  }
  const top = topBar(flow, fluid);
  if (test === "jam") {
    const findings = strength(flow, top, 0);
    const worst = findings.reduce((a, b) => ((b.used ?? 0) > (a.used ?? 0) ? b : a));
    const bursts = (worst.used ?? 0) > SPARE;
    const over = (worst.used ?? 0) > LIMIT;
    if (liquid.ruined && !over) return { ...nothing(liquid.ruined, "fail"), findings: [...liquid.findings, ...findings], notes: [...care, { key: "machine.flow.note.ends" }], numbers: [{ label: { key: "machine.flow.num.bar" }, value: is(top, "bar") }] };
    return { ...nothing({ key: bursts ? "machine.flow.jam.bursts" : over ? "machine.flow.jam.thin" : "machine.flow.jam.holds", vars: { part: { key: `machine.flow.part.${worst.id}` }, bar: n(top, "bar") } }, over ? "fail" : "pass"), findings: [...findings, ...liquid.findings], notes: [...care, ...liquid.notes, { key: "machine.flow.note.ends" }], numbers: [{ label: { key: "machine.flow.num.bar" }, value: is(top, "bar") }] };
  }

  const run = timeline(flow, fluid);
  const [first, last] = [run.moments[0], run.moments[run.moments.length - 1]];
  const q = first.ml * 1e-6;
  const lost = lossesAt(flow, fluid, q);
  const all = Math.max(1e-9, lost.hose + lost.valve + lost.end + against(flow));
  const findings = strength(flow, top, knockOf(flow, fluid, first.ml));
  const eats = (part: "hose" | "valve") => { const share = lost[part] / all; if (share > 0.35) findings.push({ id: `eats-${part}`, level: "warn", text: { key: `machine.flow.eats.${part}`, vars: { share: n(share * 100, "%") } } }); };
  eats("hose");
  eats("valve");
  findings.push(...liquid.findings);
  const notes: Msg[] = [...care, { key: "machine.flow.note.model" }, ...liquid.notes];
  if (hasTank(flow)) notes.push({ key: "machine.flow.note.ends" });
  if (flow.fluid === "mix") notes.push({ key: "build.spray.note.thick" });
  const jet = flow.end === "nozzle" ? jetAt(fluid, q / area(flow.nozzle), flow.nozzle, flow.straight, Math.max(flow.nozzle, flow.hole)) : null;
  if (jet) notes.push({ key: "machine.flow.note.reach" });
  const numbers = [{ label: { key: "machine.flow.num.bar" }, value: is(top, "bar") }, { label: { key: "machine.flow.num.flow" }, value: is(first.ml, "mL/s") }];
  if (jet) numbers.push({ label: { key: "machine.flow.num.speed" }, value: is(jet.speed, "m/s") }, { label: { key: "machine.flow.num.reach" }, value: is(first.reach, "m") }, { label: { key: "machine.flow.num.whole" }, value: jet.wholeM === null ? { key: "machine.flow.torn" } : is(Math.min(jet.wholeM, first.reach), "m") }, { label: { key: "machine.flow.num.push" }, value: is(jet.pushN, "N") });
  if (hasTank(flow)) numbers.push({ label: { key: "machine.flow.num.stored" }, value: is((flow.bar + AIR) * 1e5 * flow.gas * 1e-6 * Math.log((flow.bar + AIR) / AIR), "J") });
  // While it still reaches as far as wanted.
  const good = flow.end === "nozzle" && flow.reach > 0 ? run.moments.filter((item) => item.reach >= flow.reach) : run.moments;
  const lasts = good.length ? good[good.length - 1].t : 0;
  const chart = run.moments.length > 2 && last.t > 0 ? { x: "s" as const, lines: [
    { title: { key: flow.end === "nozzle" ? "machine.flow.chart.reach" : "machine.flow.chart.flow" }, unit: flow.end === "nozzle" ? "m" : "mL/s", points: run.moments.map((item): [number, number] => [item.t, flow.end === "nozzle" ? item.reach : item.ml]) },
    { title: { key: "machine.flow.chart.bar" }, unit: "bar", points: run.moments.map((item): [number, number] => [item.t, Math.max(0, item.bar)]) },
  ] } : {};
  const answer = (verdict: Answer["verdict"], headline: Msg): Answer => ({ verdict, headline, findings, notes, numbers, curve: [], need: { rpm: 0, torque: first.reach }, off: 0.2, between: [], ...chart });
  if (first.ml < 1e-6) return answer("fail", { key: flow.end === "cylinder" ? "machine.flow.cannot" : "machine.flow.none", vars: { force: n((topBar(flow, fluid) * 1e5 / 1.1) * area(flow.ram), "N") } });
  numbers.push({ label: { key: flow.end === "cylinder" ? "machine.flow.num.out" : "machine.flow.num.empty" }, value: run.stopped ? { key: "machine.flow.never" } : is(last.t, "s") });
  const [strong] = [...findings].filter((item) => item.level === "fail" && item.used !== undefined).sort((a, b) => (b.used ?? 0) - (a.used ?? 0));
  if (strong) return answer("fail", { key: "machine.flow.weak", vars: { part: { key: `machine.flow.part.${strong.id}` }, bar: n(top, "bar") } });
  if (liquid.ruined) return answer("fail", liquid.ruined);
  if (flow.end === "cylinder") {
    if (run.stopped) return answer("fail", { key: amountOf(flow) < run.goal - 1e-9 ? "machine.flow.little" : "machine.flow.stops", vars: { way: n((last.out / run.goal) * flow.way, "mm"), of: n(flow.way, "mm"), needs: n(run.goal, "mL") } });
    if (flow.seconds > 0 && last.t > flow.seconds) return answer("fail", { key: "machine.flow.late", vars: { time: n(last.t, "s"), want: n(flow.seconds, "s") } });
    return answer("pass", { key: "machine.flow.pushes", vars: { force: n(flow.load, "N"), time: n(last.t, "s") } });
  }
  // A trickle that is still running after three days does no job, whatever was asked of it.
  if (run.endless) return answer("fail", { key: "machine.flow.drips", vars: { flow: n(first.ml, "mL/s") } });
  if (flow.end === "nozzle" && flow.reach > 0 && first.reach < flow.reach) return answer("fail", { key: "machine.flow.short", vars: { reach: n(first.reach, "m"), want: n(flow.reach, "m") } });
  if (flow.seconds > 0 && lasts < flow.seconds) return answer("fail", { key: flow.reach > 0 && flow.end === "nozzle" ? "machine.flow.fades" : run.stopped ? "machine.flow.ends" : "machine.flow.empty", vars: { time: n(lasts, "s"), want: n(flow.seconds, "s") } });
  if (flow.end === "nozzle") return answer("pass", { key: run.stopped ? "machine.flow.sprays.left" : "machine.flow.sprays", vars: { reach: n(first.reach, "m"), last: n(last.reach, "m"), time: n(last.t, "s") } });
  return answer("pass", { key: run.stopped ? "machine.flow.runs.left" : "machine.flow.runs", vars: { flow: n(first.ml, "mL/s"), time: n(last.t, "s") } });
}
/** The same line with its source at another pressure. */
function withBar(flow: Flow, fluid: Fluid, bar: number): Flow {
  switch (flow.source) {
    case "tank": return { ...flow, bar };
    case "pump": return { ...flow, most: bar };
    case "syringe": return { ...flow, push: (bar * 1e5 * area(flow.bore)) / 0.9 };
    case "height": return { ...flow, height: (bar * 1e5) / fluid.densityKgM3 / G };
  }
}

/** How bad it is. Blocked ("jam"), only its strength counts, and with "works" only what it is for. */
export function flowTrouble(machine: Machine, test: MachineTest | "works" = "job"): { score: number; worst: number; passes: boolean } {
  const { flow } = machine;
  const fluid = fluidOf(flow);
  if (!fluid || fluid.blocked) return { score: 1e9, worst: 99, passes: false };
  const top = topBar(flow, fluid);
  const run = timeline(flow, fluid);
  const [first, last] = [run.moments[0], run.moments[run.moments.length - 1]];
  // A wall that the liquid eats is no more fit for it than one four times too weak.
  const shares = [top / hoseBar(flow), ...(hasTank(flow) ? [top / tankBar(flow)] : []), ...bites(flow, fluid).filter((item) => item.worst === "bad").map(() => 4)];
  const safe = shares.length;
  if (first.ml < 1e-6) shares.push(flow.end === "cylinder" ? Math.max(1.01, against(flow) / (top * 1e5)) : 9);
  else if (flow.end === "cylinder") {
    if (run.stopped) shares.push(1.01 + (1 - last.out / run.goal) * 5);
    else if (flow.seconds > 0) shares.push(last.t / flow.seconds);
  } else {
    if (flow.end === "nozzle" && flow.reach > 0) shares.push(flow.reach / Math.max(0.001, first.reach));
    const good = flow.end === "nozzle" && flow.reach > 0 ? run.moments.filter((item) => item.reach >= flow.reach) : run.moments;
    if (flow.seconds > 0) shares.push(flow.seconds / Math.max(flow.seconds / 50, good.length ? good[good.length - 1].t : 0));
    // A trickle that never empties fails the job, so it is trouble here too: by how many times three days it would take as it starts.
    // (It counted as no trouble at all, and so a flow that only drips was offered no change.)
    if (run.endless) shares.push(Math.max(1.01, amountOf(flow) / first.ml / (86400 * 3)));
  }
  const asked = test === "jam" ? shares.slice(0, safe) : test === "works" ? shares.slice(safe) : shares;
  const over = asked.filter((share) => share > LIMIT);
  return { score: over.reduce((sum, share) => sum + Math.log(1 + share) * 3, 0), worst: Math.max(0, ...asked), passes: !over.length };
}
const round = (value: number) => Number(value.toPrecision(2));
export function flowIdeas(machine: Machine): Idea[] {
  const { flow } = machine;
  const list: Idea[] = [];
  const put = (id: string, key: string, to: Msg["vars"], patch: Partial<Flow>) => list.push({ id, text: { key: `machine.flow.change.${key}`, vars: to }, machine: { ...machine, flow: { ...flow, ...patch } } });
  const mm = (value: number) => ({ to: n(value, "mm") });
  if (flow.end === "nozzle") for (const by of [0.5, 0.7, 0.85, 1.2, 1.5, 2]) if (round(flow.nozzle * by) <= flow.hole) put(`nozzle${by}`, "nozzle", mm(round(flow.nozzle * by)), { nozzle: round(flow.nozzle * by) });
  if (flow.end === "cylinder") for (const by of [0.8, 1.25, 1.6, 2, 3]) put(`ram${by}`, "ram", mm(round(flow.ram * by)), { ram: round(flow.ram * by) });
  if (flow.valve > 0 && flow.valve < flow.hole) put("valve", "valve", mm(flow.hole), { valve: flow.hole });
  for (const by of [1.5, 2]) put(`hole${by}`, "hole", mm(round(flow.hole * by)), { hole: round(flow.hole * by), ...(flow.valve > 0 ? { valve: round(flow.valve * by) } : {}) });
  put("long", "long", mm(round(flow.long / 2)), { long: round(flow.long / 2) });
  const hoses = Object.keys(HOSE) as HoseId[];
  // A change of material is offered only where the liquid treats the new one no worse than the old, or hardly harms it.
  const fluid = fluidOf(flow);
  const ruin = (part: Bite["part"], to: Partial<Flow> = {}) => (fluid ? RUINS[bites({ ...flow, ...to }, fluid).find((item) => item.part === part)?.worst ?? "ok"] : 0);
  const fair = (then: number, now: number) => then <= Math.max(RUINS.care, now);
  const next = hoses[hoses.indexOf(flow.hose) + 1];
  for (const hose of hoses) if (hose !== flow.hose && (ruin("hose") === RUINS.bad ? ruin("hose", { hose }) < RUINS.unknown : hose === next && fair(ruin("hose", { hose }), ruin("hose")))) put(hose === next ? "hose" : `hose${hose}`, "hose", { of: { key: `machine.hose.${hose}` } }, { hose });
  for (const by of [1.5, 2]) put(`hoseWall${by}`, "hoseWall", mm(round(flow.hoseWall * by)), { hoseWall: round(flow.hoseWall * by) });
  if (flow.source === "tank") {
    for (const by of [0.5, 0.75, 1.25, 1.5, 2, 3]) put(`bar${by}`, "bar", { to: n(round(flow.bar * by), "bar") }, { bar: round(flow.bar * by) });
    for (const by of [1.5, 2, 3]) put(`wall${by}`, "wall", mm(round(flow.wall * by)), { wall: round(flow.wall * by) });
    for (const by of [1.5, 2, 4]) put(`gas${by}`, "gas", { to: n(round(flow.gas * by), "mL") }, { gas: round(flow.gas * by) });
    if (!flow.steady) put("steady", "steady", {}, { steady: true });
    const eaten = ruin("tank") === RUINS.bad;
    for (const stock of ["petg", "pom", "aluminium", "steel", "stainless"] as StockId[]) if (stock !== flow.of && (eaten ? ruin("tank", { of: stock }) < RUINS.unknown : stock !== "petg" && stock !== "stainless" && STOCK[stock].once > STOCK[flow.of].once && fair(ruin("tank", { of: stock }), ruin("tank")))) put(`of${stock}`, "of", { of: { key: `machine.stock.${stock}` } }, { of: stock });
  }
  if (flow.source !== "syringe") for (const by of [1.5, 2, 4]) put(`liquid${by}`, "liquid", { to: n(round(flow.liquid * by), "mL") }, { liquid: round(flow.liquid * by) });
  if (flow.source === "pump") for (const by of [1.5, 2, 3]) { put(`most${by}`, "most", { to: n(round(flow.most * by), "bar") }, { most: round(flow.most * by) }); put(`lpm${by}`, "lpm", { to: n(round(flow.lpm * by), "L/min") }, { lpm: round(flow.lpm * by) }); }
  if (flow.source === "syringe") { for (const by of [1.5, 2]) put(`push${by}`, "push", { to: n(round(flow.push * by), "N") }, { push: round(flow.push * by) }); for (const by of [0.7, 1.4]) put(`bore${by}`, "bore", mm(round(flow.bore * by)), { bore: round(flow.bore * by) }); put("stroke", "stroke", mm(round(flow.stroke * 1.5)), { stroke: round(flow.stroke * 1.5) }); }
  if (flow.source === "height") for (const by of [1.5, 2, 3]) put(`height${by}`, "height", { to: n(round(flow.height * by), "m") }, { height: round(flow.height * by) });
  // Where the liquid eats the wall, no other size mends that: another material comes first.
  const eatenNow = (["tank", "hose"] as const).some((part) => ruin(part) === RUINS.bad);
  return eatenNow ? list.filter((idea) => ["machine.flow.change.of", "machine.flow.change.hose"].includes(idea.text.key)) : list;
}
