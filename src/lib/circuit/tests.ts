import { partDef, FETS } from "./catalog";
import { checkWiring } from "./check";
import { graphOf, reach, supplies, type Graph } from "./graph";
import { combinations, runTrial, type Seen, type Trial } from "./trial";
import { amount, msg, type Blame, type Circuit, type CircuitPart, type Finding, type Msg, type TestId, type TestReport } from "./types";

const HOT_TO_TOUCH = 60;
/** Parts whose temperature a hand is not expected to meet. */
const c = (key: string, vars?: Msg["vars"]) => msg(`circuit.${key}`, vars);

/** Is it doing its job? Each kind of output has its own sign of life. */
export function acts(part: CircuitPart, seen: Seen): boolean {
  const { most, least } = seen;
  if (most.light !== undefined) return most.light > 0.05;
  if (most.rpm !== undefined) return Math.max(most.rpm, -least.rpm) > 1;
  if (most.sound !== undefined) return most.sound > 0;
  if (most.pulled !== undefined) return most.pulled > 0;
  if (most.moved !== undefined) return most.moved > 1;
  return false;
}

const outputs = (graph: Graph) => graph.parts.filter(({ def }) => def.output);
const isBattery = (part: CircuitPart) => part.values.charge !== undefined;

/** Things that switch very fast are followed for a shorter time. */
const isFast = (circuit: Circuit) => circuit.parts.some((part) => part.values.hz > 60 && Object.values(part.options).includes("pwm"));
function trials(circuit: Circuit, seconds = 1.5): Trial[] {
  const sets = combinations(circuit);
  return sets.map((set) => runTrial(circuit, set, isFast(circuit) ? 0.6 : seconds));
}

/** Limits that were passed, worst first, one line for each part. */
export function pastLimits(circuit: Circuit, runs: Trial[], near = 1): Finding[] {
  const found: Finding[] = [];
  const breaks = new Map<string, Finding>();
  for (const run of runs) for (const item of run.breaks) if (!breaks.has(item.part)) {
    breaks.set(item.part, { id: `broke:${item.part}:${item.limit}`, level: "fail", used: item.now / item.max, part: item.part, text: c(`broke.${item.limit}`, { part: { part: item.part }, now: limitAmount(item.limit, item.now), max: limitAmount(item.limit, item.max), after: amount(item.t, "s") }) });
  }
  found.push(...breaks.values());
  for (const part of circuit.parts) {
    if (breaks.has(part.id)) continue;
    const def = partDef(part.kind, circuit.own);
    let worst: Finding | null = null;
    for (const run of runs) {
      const seen = run.parts.get(part.id);
      if (!seen) continue;
      for (const peak of seen.peaks) {
        const used = peak.used;
        if (used <= (worst?.used ?? 0)) continue;
        const pin = peak.pin === undefined ? undefined : def?.pins(part)[peak.pin]?.id;
        worst = { id: `limit:${part.id}:${peak.id}`, level: used > 1.001 ? "fail" : "ok", used, part: part.id, ...(pin ? { pin } : {}), text: c(`limit.${peak.id}`, { part: { part: part.id }, pin: { part: part.id, ...(pin ? { pin } : {}) }, now: limitAmount(peak.id, peak.now), max: limitAmount(peak.id, peak.max) }) };
      }
      const rise = (seen.hot - 25) / (seen.hotMax - 25);
      if (Number.isFinite(rise) && rise > (worst?.used ?? 0)) worst = { id: `limit:${part.id}:heat`, level: rise > 1 ? "fail" : "ok", used: rise, part: part.id, text: c("limit.heat", { part: { part: part.id }, now: amount(seen.hot, "°C"), max: amount(seen.hotMax, "°C") }) };
    }
    if (worst && worst.used! >= near) found.push(worst);
  }
  return found.sort((a, b) => (b.used ?? 0) - (a.used ?? 0));
}
const UNITS: Record<string, "V" | "A" | "W" | "°C"> = { heat: "°C", watts: "W" };
const limitAmount = (id: string, n: number) => amount(n, UNITS[id] ?? (/volts|gate|backwards/i.test(id) ? "V" : "A"));

/** Why something that should act does not, most likely reason first. */
function whyNot(circuit: Circuit, graph: Graph, part: CircuitPart, runs: Trial[]): Finding {
  const def = partDef(part.kind, circuit.own)!;
  const ref = { part: part.id };
  const why = (key: string, vars: Msg["vars"] = {}, more: Partial<Finding> = {}): Finding => ({ id: `${key}:${more.part ?? part.id}`, level: "fail", part: part.id, text: c(`why.${key}`, { part: ref, ...vars }), ...more });
  const best = runs.map((run) => run.parts.get(part.id)!).reduce((a, b) => (Math.max(-b.volts[0], b.volts[1]) > Math.max(-a.volts[0], a.volts[1]) ? b : a));

  const gone = runs.flatMap((run) => run.breaks).find((item) => item.part === part.id);
  if (gone) return why("burnt");
  for (const other of circuit.parts) {
    const all = runs.map((run) => run.parts.get(other.id)?.most ?? {});
    if (other.kind === "fuse" && all.some((most) => most.blown)) return why("fuse", { by: { part: other.id } }, { part: other.id });
    if (all.some((most) => most.tripped)) return why("tripped", { by: { part: other.id } }, { part: other.id });
  }

  // Can current get in at one side and out at the other?
  const ends = def.pins(part).filter((pin) => pin.role === "end" || pin.role === "plus" || pin.role === "minus").map((pin) => ({ pin, net: graph.netOf(part.id, pin.id) }));
  const loose = ends.find((end) => end.net === undefined && !end.pin.spare);
  if (loose) return why("loose", { pin: { part: part.id, pin: loose.pin.id } }, { pin: loose.pin.id });
  const others = { parts: (item: CircuitPart) => item.id === part.id };
  const powered = supplies(graph).some(({ part: from, plus, minus }) => {
    const starts = plus === undefined ? graph.parts.find((item) => item.part.id === from.id)!.pins.map((pin) => graph.netOf(from.id, pin.id)) : [plus];
    const near = (blocked: number | undefined, begin: (number | undefined)[]) => reach(graph, begin, { parts: (item) => others.parts(item) || (item.id === from.id && plus !== undefined), nets: blocked === undefined ? [] : [blocked] });
    const up = near(minus, starts.filter((net) => net !== minus));
    const down = near(plus, [minus]);
    return ends.some((a) => up.has(a.net!) && ends.some((b) => b !== a && down.has(b.net!)));
  });
  if (!powered) return why("noPath");

  for (const { part: chip, def: other } of graph.parts) {
    const all = runs.map((run) => run.parts.get(chip.id)?.most ?? {});
    const always = (key: string) => runs.every((run) => run.parts.get(chip.id)?.least[key] === 1);
    if (other.group === "drive" || other.group === "sense" || other.group === "own" || other.kind === "timer") {
      if (always("low")) return why("lowSupply", { chip: { part: chip.id } }, { part: chip.id });
      if (always("asleep")) return why("asleep", { chip: { part: chip.id } }, { part: chip.id });
      if (other.group === "drive" && all.every((most) => most.on === 0)) return why("notTold", { chip: { part: chip.id } }, { part: chip.id });
    }
    if (chip.kind === "driverLimit" && all.some((most) => most.on && most.limit < 0.02)) return why("limitZero", { chip: { part: chip.id } }, { part: chip.id });
  }
  const idle = graph.parts.find(({ part: item, def: other, pins }) => other.group === "board" && pins.filter((pin) => pin.role === "both").every((pin) => (item.options[pin.id] ?? "read") === "read" ) && pins.some((pin) => pin.role === "both" && graph.netOf(item.id, pin.id) !== undefined));
  if (idle) return why("boardIdle", { board: { part: idle.part.id } }, { part: idle.part.id });
  const asleep = graph.parts.find(({ part: item, def: other }) => other.group === "board" && runs.every((run) => run.parts.get(item.id)?.most.on === 0));
  if (asleep) return why("boardOff", { board: { part: asleep.part.id } }, { part: asleep.part.id });

  for (const { part: item, def: other } of graph.parts) {
    const spec = FETS[item.options.model];
    const gate = Math.max(...runs.map((run) => run.parts.get(item.id)?.most.gate ?? -Infinity));
    if (spec && (other.kind === "nmos" || other.kind === "pmos") && gate < spec.full - 0.3) return why("gateLow", { switch: { part: item.id }, now: amount(Math.max(0, gate), "V"), need: amount(spec.full, "V") }, { part: item.id });
  }
  const [back, front] = [-best.volts[0], best.volts[1]];
  if (def.kind === "led" || def.kind === "buzzer") if (back > 0.5 && back > front) return why("backwards");
  if (best.most.jammed && part.options.jam === "yes") return why("jammed");
  if (Math.max(back, front) < 0.05) return why("noVolts");
  if (best.most.rpm !== undefined || best.most.jammed) return why("tooHeavy", { now: amount(Math.max(back, front), "V") });
  return why("tooLittle", { now: amount(Math.max(back, front), "V"), amps: amount(best.amps, "A") });
}

/** Things that work, but not as well as they should. */
function weak(circuit: Circuit, graph: Graph, runs: Trial[]): Finding[] {
  const found: Finding[] = [];
  for (const { part, def } of graph.parts) {
    const most = (key: string) => Math.max(...runs.map((run) => run.parts.get(part.id)?.most[key] ?? -Infinity));
    const least = (key: string) => Math.min(...runs.map((run) => run.parts.get(part.id)?.least[key] ?? Infinity));
    const spec = FETS[part.options.model];
    if (spec && def.group === "switch" && most("on") > 0 && most("gate") > 0 && most("gate") < spec.full - 0.3) found.push({ id: `gateLow:${part.id}`, level: "warn", part: part.id, text: c("why.gateLow", { part: { part: part.id }, switch: { part: part.id }, now: amount(most("gate"), "V"), need: amount(spec.full, "V") }) });
    if ((def.kind.startsWith("reg") || def.kind === "buck" || def.kind === "boost") && runs.every((run) => run.parts.get(part.id)?.most.short === 1 && run.parts.get(part.id)?.least.short === 1)) found.push({ id: `headroom:${part.id}`, level: "fail", part: part.id, text: c("why.headroom", { part: { part: part.id }, now: amount(most("volts"), "V") }) });
    if (isBattery(part) && least("volts") < 0.75 * most("volts") && most("amps") > 0.001) found.push({ id: `sags:${part.id}`, level: "warn", part: part.id, text: c("why.sags", { part: { part: part.id }, now: amount(least("volts"), "V"), from: amount(most("volts"), "V") }) });
    if (def.kind === "led" && most("light") > 0.02 && most("light") < 0.05) found.push({ id: `dim:${part.id}`, level: "warn", part: part.id, text: c("why.dim", { part: { part: part.id } }) });
  }
  return found;
}

const report = (verdict: TestReport["verdict"], headline: Msg, findings: Finding[], more: Partial<TestReport> = {}): TestReport => ({ verdict, headline, findings, notes: [], numbers: [], ...(verdict === "pass" ? {} : { blame: verdict === "unknown" ? "limit" as Blame : "design" as Blame }), ...more });
const byHand = (graph: Graph): Msg[] => (graph.parts.some(({ def }) => def.group === "board") ? [c("note.byHand")] : []);
const unknownParts = (graph: Graph): Finding[] => graph.parts.filter(({ def }) => def.group === "own" && def.level === "limits").map(({ part }) => ({ id: `ownLimits:${part.id}`, level: "unknown", part: part.id, text: c("why.ownLimits", { part: { part: part.id } }) }));

function testWork(circuit: Circuit): TestReport {
  const graph = graphOf(circuit);
  const wiring = checkWiring(circuit, graph);
  const list = outputs(graph);
  if (!circuit.parts.length) return report("unknown", c("work.empty"), [], { blame: "design" });
  if (!supplies(graph).length) return report("fail", c("work.noPower"), wiring);
  const runs = trials(circuit);
  const past = pastLimits(circuit, runs);
  const idle = list.filter(({ part }) => !runs.some((run) => acts(part, run.parts.get(part.id)!)));
  const reasons = idle.map(({ part }) => whyNot(circuit, graph, part, runs));
  const good: Finding[] = list.filter((item) => !idle.includes(item) && !past.some((bad) => bad.part === item.part.id && bad.id.startsWith("broke"))).map(({ part }) => ({ id: `works:${part.id}`, level: "ok", part: part.id, text: c("work.acts", { part: { part: part.id } }) }));

  // A switch that changes nothing is a mistake even when everything runs.
  const inputs = runs[0].set.map(([input]) => input);
  if (list.length && !idle.length) for (const input of inputs.filter((item) => item.person)) {
    const k = inputs.indexOf(input);
    const same = (a: Trial, b: Trial) => list.every(({ part }) => acts(part, a.parts.get(part.id)!) === acts(part, b.parts.get(part.id)!) && Math.abs(a.parts.get(part.id)!.amps - b.parts.get(part.id)!.amps) < 0.02 * (Math.abs(a.parts.get(part.id)!.amps) + 1e-4));
    const pairs = runs.filter((run) => !run.set[k][1]).map((run) => [run, runs.find((other) => other !== run && other.set.every(([, on], n) => on === (n === k ? true : run.set[n][1])))] as const);
    if (pairs.length && pairs.every(([a, b]) => !b || same(a, b))) wiring.push({ id: `noEffect:${input.part}`, level: "warn", part: input.part, text: c("work.noEffect", { part: { part: input.part } }) });
  }
  const seen = new Set<string>();
  const all = [...reasons, ...past, ...weak(circuit, graph, runs), ...wiring].filter((item) => !seen.has(item.id) && seen.add(item.id));
  const findings = [...all.filter((item) => item.level === "fail"), ...unknownParts(graph), ...all.filter((item) => item.level === "warn"), ...good];
  const notes = [...(runs.length > 1 ? [c("note.tried", { count: runs.length })] : []), ...byHand(graph)];
  if (runs.some((run) => !run.finished)) return report("unknown", c("note.unsettled"), findings, { notes });
  if (idle.length) return report("fail", c("work.idle", { part: { part: idle[0].part.id }, count: idle.length }), findings, { notes });
  if (findings.some((item) => item.level === "fail")) return report("fail", past.length ? c("work.breaks", { part: { part: past[0].part! } }) : c("work.mistake"), findings, { notes });
  if (findings.some((item) => item.level === "unknown")) return report("unknown", c("work.partly"), findings, { notes });
  if (!list.length) return report("unknown", c("work.nothingToSee"), findings, { notes, blame: "design" });
  return report("pass", c("work.pass", { count: list.length }), findings, { notes });
}

/** The same circuit at the bad end of what its parts may be. */
function worstCase(circuit: Circuit): Circuit {
  return {
    ...circuit,
    parts: circuit.parts.map((part) => {
      const next = { ...part, values: { ...part.values }, options: { ...part.options } };
      if (part.kind === "resistor") next.values.ohms *= 0.95;
      if (isBattery(part)) next.values.charge = 100;
      if (next.options.jam && circuit.tests.burn.jam) next.options.jam = "yes";
      return next;
    }),
  };
}

function testBurn(circuit: Circuit): TestReport {
  const graph = graphOf(circuit);
  if (!supplies(graph).length) return report("unknown", c("work.noPower"), checkWiring(circuit, graph), { blame: "design" });
  const runs = [...trials(circuit), ...trials(worstCase(circuit), 12)];
  const all = pastLimits(circuit, runs, 0.5);
  const hot = circuit.parts.flatMap((part): Finding[] => {
    const temp = Math.max(...runs.map((run) => run.parts.get(part.id)?.hot ?? 0));
    return temp > HOT_TO_TOUCH && !all.some((item) => item.part === part.id && item.level === "fail") ? [{ id: `touch:${part.id}`, level: "warn", part: part.id, text: c("burn.touch", { part: { part: part.id }, now: amount(temp, "°C") }) }] : [];
  });
  const coils = checkWiring(circuit, graph).filter((item) => /^(short|fight|noFlyback|noGuard)/.test(item.id));
  const jam = circuit.tests.burn.jam && circuit.parts.some((part) => part.options.jam !== undefined);
  const notes = [c(jam ? "burn.noteJam" : "burn.note"), ...byHand(graph)];
  const fails = all.filter((item) => item.level === "fail");
  const findings = [...coils.filter((item) => item.level === "fail"), ...fails, ...unknownParts(graph), ...coils.filter((item) => item.level === "warn"), ...hot, ...all.filter((item) => item.level === "ok").slice(0, 3)];
  if (runs.some((run) => !run.finished)) return report("unknown", c("note.unsettled"), findings, { notes });
  if (fails.length || findings.some((item) => item.level === "fail")) return report("fail", fails.length ? c("burn.fail", { part: { part: fails[0].part! } }) : c("work.mistake"), findings, { notes });
  if (findings.some((item) => item.level === "unknown")) return report("unknown", c("burn.partly"), findings, { notes });
  const top = pastLimits(circuit, runs, 0)[0];
  return report("pass", top ? c("burn.pass", { part: { part: top.part! }, used: amount(Math.round(top.used! * 100), "%") }) : c("burn.passEasy"), findings, { notes });
}

/** Ampere-hours in a full one, at the amps it is asked for. Hard work gets less out of a battery. */
export function capacity(part: CircuitPart, drawn: number): number {
  if (part.kind === "aa") return 2.8 / (1 + drawn / 0.35);
  if (part.kind === "nine") return 0.6 / (1 + drawn / 0.12);
  if (part.kind === "coin") return 0.225 / (1 + drawn / 0.005);
  return part.values.ah * 0.95;
}

const CHARGES = [100, 80, 60, 40, 20, 10, 5];
function testBattery(circuit: Circuit): TestReport {
  const graph = graphOf(circuit);
  const cells = circuit.parts.filter(isBattery);
  if (!cells.length) return report("unknown", c("battery.none"), [], { blame: "design" });
  const list = outputs(graph);
  const sets = combinations(circuit);
  const at = (charge: number) => ({ ...circuit, parts: circuit.parts.map((part) => (isBattery(part) ? { ...part, values: { ...part.values, charge } } : part)) });
  const seconds = isFast(circuit) ? 0.6 : 1.5;
  const total = (run: Trial) => cells.reduce((sum, part) => sum + Math.max(0, run.drawn.get(part.id) ?? 0), 0);
  const first = sets.map((set) => runTrial(at(100), set, seconds));
  if (first.some((run) => !run.finished)) return report("unknown", c("note.unsettled"), []);
  const busy = first.reduce((a, b) => (total(b) > total(a) ? b : a));
  const rest = first.find((run) => run.set.every(([input, on]) => !input.person || !on)) ?? first[0];
  const main = cells.reduce((a, b) => ((busy.drawn.get(b.id) ?? 0) > (busy.drawn.get(a.id) ?? 0) ? b : a));
  const doing = list.filter(({ part }) => acts(part, busy.parts.get(part.id)!));
  if (list.length && !doing.length) return report("unknown", c("battery.idle"), [], { blame: "design" });
  if (busy.breaks.length) return report("fail", c("work.breaks", { part: { part: busy.breaks[0].part } }), pastLimits(circuit, [busy]));

  let hours = 0;
  let stopped = 0;
  let now = busy;
  for (let k = 0; k < CHARGES.length; k += 1) {
    const from = CHARGES[k];
    const to = CHARGES[k + 1] ?? 0;
    if (k) now = runTrial(at(from), busy.set, seconds);
    // Barely drawing anything any more means it has stopped, even if it twitched at the start.
    if (total(now) < 0.15 * total(busy) || !doing.every(({ part }) => acts(part, now.parts.get(part.id)!)) || cells.some((part) => now.parts.get(part.id)!.most.tripped)) {
      stopped = from;
      break;
    }
    const drawn = Math.max(1e-7, now.drawn.get(main.id) ?? 0);
    hours += ((from - to) / 100) * (capacity(main, drawn) / drawn);
  }
  const idle = Math.max(0, rest.drawn.get(main.id) ?? 0);
  const always = rest === busy || idle > 0.9 * (busy.drawn.get(main.id) ?? 0);
  const perDay = Math.max(0.01, Math.min(24, circuit.tests.battery.hoursPerDay));
  const full = capacity(main, idle);
  // Each day uses part of it at work and part of it at rest.
  const share = perDay / hours + (idle > 1e-6 ? ((24 - perDay) * idle) / full : 0);
  const days = always ? hours / 24 : 1 / share;
  const drawn = busy.drawn.get(main.id) ?? 0;
  const numbers = [
    { label: c("battery.on"), value: c("amount", { n: amount(drawn, "A") }) },
    { label: c("battery.off"), value: c("amount", { n: amount(idle, "A") }) },
    { label: c("battery.hours"), value: c("amount", { n: amount(hours, "h") }) },
    { label: c("battery.days"), value: c("battery.daysValue", { count: days > 3650 ? 3650 : Number(days.toPrecision(2)) }) },
  ];
  const findings: Finding[] = [];
  if (stopped > 10) findings.push({ id: `wasted:${main.id}`, level: "warn", part: main.id, text: c("battery.wasted", { part: { part: main.id }, left: amount(stopped, "%") }) });
  const leak = ((24 - perDay) * idle) / full;
  if (!always && leak > perDay / hours) findings.push({ id: `leak:${main.id}`, level: "warn", part: main.id, text: c("battery.leak", { now: amount(idle, "A") }) });
  if (main.kind === "coin" && drawn > 0.003) findings.push({ id: `coin:${main.id}`, level: "warn", part: main.id, text: c("battery.coin", { part: { part: main.id }, now: amount(drawn, "A") }) });
  const notes = [c("battery.note"), ...byHand(graph)];
  if (hours <= 0) return report("fail", c("battery.never"), findings, { notes });
  return report("pass", c(always ? "battery.passAlways" : "battery.pass", { hours: amount(hours, "h"), days: Number(days.toPrecision(2)) }), findings, { notes, numbers });
}

export function runTest(circuit: Circuit, id: TestId): TestReport {
  try {
    return id === "work" ? testWork(circuit) : id === "burn" ? testBurn(circuit) : testBattery(circuit);
  } catch (error) {
    console.error("Circuit test failed", error);
    return { verdict: "unknown", blame: "fault", headline: c("fault"), findings: [], notes: [], numbers: [] };
  }
}
