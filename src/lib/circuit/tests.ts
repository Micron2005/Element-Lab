import { inOrder } from "./round";
import { BOARDS, partDef, FETS, SERVO_FREE, SERVO_TIME } from "./catalog";
import { BREAKS_PAST } from "./engine";
import { checkWiring, polesOf } from "./check";
import { chipOf, pinId } from "../code/boards";
import { pinsOf, programOf } from "../code/brains";
import { airTrouble } from "./airCheck";
import { hasRadio, usesAir } from "../air/room";
import { boards, codeDid, codeTrouble, noWait, pinsNear, usesOf, whyCode, type Board } from "./code";
import { codeOnly, moduleOf, moduleTrouble } from "./modules/trouble";
import { graphOf, inputsOf, reach, runsCode, supplies, type Graph } from "./graph";
import { brokeText, limitAmount } from "./limits";
import { between, combinations, everyWay, followRest, mattersAfter, runTrial, TOUCH, type Asked, type Seen, type Trial } from "./trial";
import { testVary } from "./vary";
import { wayToWork } from "./whatIf";
import { amount, msg, type Blame, type Circuit, type CircuitPart, type Finding, type Msg, type TestId, type TestReport } from "./types";
import { clock } from "./clock";
import { OWN } from "./own";
import { changedPlaces, namedOther, neverAsked } from "./places";

/** Seconds of light that can be seen. */
const BLINK = 0.001;
const c = (key: string, vars?: Msg["vars"]) => msg(`circuit.${key}`, vars);

/** Is it doing its job? Each kind of output has its own sign of life. */
export function acts(part: CircuitPart, seen: Seen): boolean {
  const { most, least } = seen;
  if (most.did !== undefined) return most.did > 0;
  // A flash of a few millionths of a second is there, but no one sees it.
  // A screen of letters may have a light behind it that is on in any case.
  if (most.lit !== undefined) return (most.text ?? most.lit) > 0;
  if (most.light !== undefined) return most.light > 0.05 && seen.felt > 2e-5;
  if (most.rpm !== undefined) return Math.max(most.rpm, -least.rpm) > Math.max(1, seen.twitch * 1.1);
  if (most.sound !== undefined) return most.sound > 0 && seen.felt > 2e-4;
  if (most.pulled !== undefined) return most.pulled > 0;
  // A servo has to get near the angles it is told, at least every other time. One that creeps a little each time its supply comes back is not working.
  if (most.kept !== undefined) return most.asked > 0 ? most.kept > 0 && most.kept * 2 >= most.asked - 1 : most.holds > 0;
  if (most.moved !== undefined) return most.moved > 1 || most.holds > 0;
  return false;
}

const outputs = (graph: Graph) => graph.parts.filter(({ def }) => def.output);
/** Has every output worked by now? */
const allWork = (graph: Graph) => { const list = outputs(graph); return (parts: Map<string, Seen>) => list.every(({ part }) => acts(part, parts.get(part.id)!)); };
const isBattery = (part: CircuitPart) => part.values.charge !== undefined;

/** Things that switch very fast are followed for a shorter time. */
const fastest = (circuit: Circuit) => Math.max(0, ...circuit.parts.filter((part) => !runsCode(part) && Object.values(part.options).includes("pwm")).map((part) => part.values.hz ?? 0));
const isFast = (circuit: Circuit) => fastest(circuit) > 60;
/** A board that runs code. It is followed long enough to start, see a button go down and get round a few times. */
const hasCode = (circuit: Circuit) => circuit.parts.some(runsCode);
const CODE_SECONDS = 2.5;
/** One with a radio needs seconds only to join a network, and then somebody has to come by. */
const AIR_SECONDS = 8;
const onAir = (circuit: Circuit) => circuit.parts.some((part) => hasRadio(part) && runsCode(part) && usesAir(part.code ?? ""));
/** Heavy things need a while to get up to speed. */
const speedUp = (circuit: Circuit) => Math.max(0, ...circuit.parts.map((part) => partDef(part.kind, circuit.own)?.takes?.() ?? 0));
const follow = (circuit: Circuit, seconds: number) => (hasCode(circuit) ? (onAir(circuit) ? Math.max(AIR_SECONDS, seconds) : Math.min(5, Math.max(CODE_SECONDS, seconds, 1 + speedUp(circuit)))) : fastest(circuit) > 2000 ? 0.25 : isFast(circuit) ? 0.6 : Math.max(seconds, speedUp(circuit)));
/** Steps for one run. Fast pulses need many; anything else that needs more than this is going nowhere. */
const BUDGET = 60000;
/** Seconds that are always followed. */
const SHORTEST = 0.12;
const PROBE = 6000;
const budgetOf = (circuit: Circuit) => (isFast(circuit) || hasCode(circuit) ? 400000 : BUDGET);
/** Following a program takes long, so with many buttons they are pressed one at a time and all at once. The rest is only tried when that leaves something open. */
const many = (circuit: Circuit) => hasCode(circuit) && inputsOf(graphOf(circuit)).length > 2;
/** One run for each way to set the switches. Stops at `end`; when there would not be time for all of them, it tries fewer ways. */
function trials(circuit: Circuit, end: number, seconds = 1.5, budget = budgetOf(circuit), more: { few?: boolean; sets?: Trial["set"][]; exactly?: boolean; enough?: (parts: Map<string, Seen>) => boolean; rounds?: Asked } = {}): Trial[] {
  const from = clock.now();
  let sets = more.sets ?? combinations(circuit, more.few ?? many(circuit));
  const runs: Trial[] = [];
  let long = more.exactly ? seconds : follow(circuit, seconds);
  let cut = false;
  // The first few thousand steps already show whether it swings that fast.
  let steps = hasCode(circuit) || isFast(circuit) ? budget : Math.min(budget, PROBE);
  while (runs.length < sets.length) {
    const run = runTrial(circuit, sets[runs.length], long, { budget: steps, end, enough: more.enough, rounds: more.rounds });
    if (!run.finished && !run.stuck && steps < budget && clock.now() < end) {
      const pace = steps / Math.max(1e-9, run.reached);
      steps = budget;
      if (pace * long > budget) {
        long = Math.min(0.4, Math.max(SHORTEST, (budget * 0.25) / pace));
        cut = true;
      }
      runs.length = 0;
      continue;
    }
    // Something that swings to and fro many times a second takes a great many steps. A shorter look then shows just as much.
    if (!run.finished && !run.stuck && !hasCode(circuit) && run.reached >= SHORTEST && run.reached < long && clock.now() < end) {
      long = Math.min(0.4, Math.max(SHORTEST, run.reached * 0.6));
      cut = true;
      runs.length = 0;
      continue;
    }
    run.cut = cut;
    runs.push(run);
    if (!run.finished || (more.enough?.(run.parts) ?? false)) break;
    if (!more.sets && runs.length === 1 && (clock.now() - from) * sets.length > (end - from) / 3) sets = combinations(circuit, true);
  }
  return runs;
}

/** Fuses that blew and supplies that switched themselves off. */
function gaveOut(circuit: Circuit, runs: Trial[]): Finding[] {
  return circuit.parts.flatMap((part): Finding[] => {
    const most = (key: string) => runs.some((run) => (run.parts.get(part.id)?.most[key] ?? 0) > 0);
    const what = most("blown") ? "fuse" : most("tripped") ? "tripped" : null;
    return what ? [{ id: `${what}:${part.id}`, level: "fail", part: part.id, text: c(`gaveOut.${what}`, { part: { part: part.id } }) }] : [];
  });
}

/** Long enough for slow capacitors, when the short look saw nothing happen. */
const PATIENCE = 30;
/** And for programs that take their time. */
const CODE_PATIENCE = 10;
const isSlow = (circuit: Circuit) => !isFast(circuit) && !hasCode(circuit) && circuit.parts.some((part) => part.kind === "cap");

/** The sums for heat are no finer than this: a part that would settle a degree over what it takes is at its limit, not past it. */
const HEAT_SURE = 1.01;
/** Nothing in a circuit lasts up to here: it burns through or runs empty first, so the sum for where it would settle says no more than that, in °C. */
const FAR = 300;

/** Limits that were passed, worst first, one line for each part. */
export function pastLimits(circuit: Circuit, runs: Trial[], near = 1, /** Asked by the test of whether it works: there a pulse that took a supply down under what it feeds counts as that supply's load. Nothing burns of it. */ works = false, /** Without what only counts once it has warmed something up. */ warms = true): Finding[] {
  const found: Finding[] = [];
  const breaks = new Map<string, Finding>();
  for (const run of runs) for (const item of run.breaks) if (!breaks.has(item.part)) {
    breaks.set(item.part, { id: `broke:${item.part}:${item.limit}`, level: "fail", used: item.now / item.max, part: item.part, text: brokeText(item) });
  }
  found.push(...breaks.values());
  // A pulse is not a load, so a current counts as what it is over a tenth of a second. Unless the pulse is what pulled a supply down under a chip
  // that then cut out: then it is the load, however short it was. A long strip of lights at full white takes its supply down within a millisecond.
  const sunk = works ? gaveWay(circuit, runs) : new Set<string>();
  let graph: Graph | undefined;
  for (const part of circuit.parts) {
    if (breaks.has(part.id)) continue;
    const def = partDef(part.kind, circuit.own);
    /**
     * A wire on which a module answers the board, as a temperature probe does on its one wire. A program talks over such a wire faster than the circuit
     * is followed, so the circuit may still show the pin as the program left it a moment before while the module is already answering. A pulse seen
     * there may be no more than that, so it is not held against what the pin stands for a moment. Over a tenth of a second it still counts.
     */
    const talkedOn = (pin: number | undefined): boolean => {
      const id = pin === undefined ? undefined : def?.pins(part)[pin]?.id;
      const all = (graph ??= graphOf(circuit));
      const net = id === undefined ? undefined : all.netOf(part.id, id);
      return net !== undefined && all.nets[net].some((node) => node.part.id !== part.id && node.def.look === "module" && (node.pin.role === "both" || (moduleOf(node.part)?.spec.outs?.includes(node.pin.id) ?? false)));
    };
    let worst: Finding | null = null;
    /** Not too much, but more than the makers advise. */
    let advice: Finding | null = null;
    /** More on it than its sheet lets it move: said beside whatever else is too much for it, since less on it is what puts it right. */
    let heavy: Finding | null = null;
    /** Every pin of a board that carries too much, with the most it carried. */
    const over = new Map<string, number>();
    for (const run of runs) {
      const seen = run.parts.get(part.id);
      if (!seen) continue;
      for (const item of seen.peaks) {
        if (item.warms && !warms) continue;
        // The same heat said as amps of the 5 V pin, which is easier to do something about. In a short burst the two differ, and the heat is what counts.
        if (item.warms && item.id === "five" && !seen.peaks.some((other) => other.warms && other.id === "regulator" && other.used > 1.001)) continue;
        // A pin stands a little more than the supply of its part. Where that supply gave way for a moment, the pin got no more than it stands with the supply up.
        if (item.id === "pinVolts" && (seen.most.cuts ?? 0) >= 1 && item.now <= (seen.most.supply ?? 0) + 0.6) continue;
        // The same where its supply never gets up to what it needs: it is off, which is said as that, and its pins get no more than they stand once it is fed as it should be.
        const spec = item.id === "pinVolts" && def?.look === "module" ? moduleOf(part)?.spec : undefined;
        if (spec && spec.stand === undefined && (seen.most.supply ?? 0) < spec.least && item.now <= spec.most + (spec.over ?? 0.6)) continue;
        // What it gives all the time, where it gives more for a moment.
        const lasting = item.wise ?? item.max;
        const brief = sunk.has(part.id) && GIVES.test(item.id) && item.used <= 1.001 && (item.top ?? 0) > lasting * 1.001;
        // Within what it stands all the time, but past what it stands for a moment: then the pulses are what is too much, and it is said as that.
        const pulsed = item.peak !== undefined && item.used <= 1.001 && (item.sharp ?? 0) > item.peak * 1.001 && !(item.id === "pin" && talkedOn(item.pin));
        const peak = brief ? { ...item, now: item.top!, used: item.top! / lasting, max: lasting } : pulsed ? { ...item, now: item.sharp!, max: item.peak!, used: item.sharp! / item.peak!, say: item.id === "pin" ? "pinPeak" : "peak" } : item;
        const { used, wise } = peak;
        const pin = peak.pin === undefined ? undefined : def?.pins(part)[peak.pin]?.id;
        if (peak.id === "pin" && pin && used > 1.001) over.set(pin, Math.max(over.get(pin) ?? 0, peak.now));
        if (wise && peak.now > wise * (peak.id === "supply" ? 1.05 : 1.001) && used > (advice?.used ?? 0)) advice = { id: `advice:${part.id}:${peak.id}`, level: "warn", used, part: part.id, ...(pin ? { pin } : {}), text: c(`limit.${peak.id}Wise`, { part: { part: part.id }, pin: { part: part.id, ...(pin ? { pin } : {}) }, now: limitAmount(peak.id, peak.now), max: limitAmount(peak.id, wise) }) };
        if (peak.id === "load") {
          if (used > 1.001 && used > (heavy?.used ?? 0)) heavy = { id: `limit:${part.id}:load`, level: "fail", used, part: part.id, text: c("limit.load", { part: { part: part.id }, now: limitAmount("load", peak.now), max: limitAmount("load", peak.max) }) };
          continue;
        }
        if (used <= (worst?.used ?? 0)) continue;
        worst = { id: `limit:${part.id}:${peak.id}`, level: used > (peak.breaks ? BREAKS_PAST : 1.001) ? "fail" : "ok", used, part: part.id, ...(pin ? { pin } : {}), text: c(`limit.${peak.say ?? peak.id}`, { part: { part: part.id }, pin: { part: part.id, ...(pin ? { pin } : {}) }, now: limitAmount(peak.id, peak.now), max: limitAmount(peak.id, peak.max) }) };
      }
      const rise = (seen.hot - 25) / (seen.hotMax - 25);
      if (Number.isFinite(rise) && rise > (worst?.used ?? 0)) worst = { id: `limit:${part.id}:heat`, level: rise > HEAT_SURE ? "fail" : "ok", used: rise, part: part.id, text: c(rise <= HEAT_SURE ? "limit.heat" : part.kind === "solenoid" ? "limit.heatPulse" : seen.hot > FAR ? "limit.heatFar" : "limit.heat", { part: { part: part.id }, now: amount(Math.min(seen.hot, FAR), "°C"), max: amount(seen.hotMax, "°C") }) };
    }
    // A load between two pins overloads both, and so do two loads on a pin each: the finding names them, not only the worse one.
    if (worst?.id === `limit:${part.id}:pin` && over.size > 1) {
      const all = def!.pins(part).map((pin) => pin.id).filter((id) => over.has(id));
      const [pin, other] = over.size === 2 ? all : [worst.pin!, ""];
      const most = BOARDS[part.kind]?.most ?? 0;
      worst.text = over.size === 2
        ? c("limit.pinTwo", { pin: { part: part.id, pin }, now: amount(over.get(pin)!, "A"), other: { part: part.id, pin: other }, more: amount(over.get(other)!, "A"), max: amount(most, "A") })
        : c("limit.pinMany", { part: { part: part.id }, pin: { part: part.id, pin }, now: amount(over.get(pin)!, "A"), count: over.size - 1, max: amount(most, "A") });
    }
    // An LED that carries too much behind a resistor: the resistor is what is wrong, so it is named, with what it is.
    if (worst?.level === "fail" && worst.id === `limit:${part.id}:amps` && def?.kind === "led" && worst.text.key === "circuit.limit.amps") {
      const beside = seriesOf((graph ??= graphOf(circuit)), part.id);
      if (beside) worst.text = c("limit.ledSmall", { ...worst.text.vars, resistor: { part: beside.id }, ohms: amount(beside.values.ohms, "Ω") });
    }
    if (worst && worst.used! >= near) found.push(worst);
    if (heavy) found.push(heavy);
    if (advice && worst?.level !== "fail") found.push(advice);
  }
  return found.sort((a, b) => (b.used ?? 0) - (a.used ?? 0));
}

/** The resistor that is alone with a leg of this LED on its wire: the one that sets its current. */
export const seriesOf = (graph: Graph, led: string): CircuitPart | undefined => ["a", "k"].map((pin) => graph.netOf(led, pin)).flatMap((net) => (net === undefined || graph.nets[net].length !== 2 ? [] : graph.nets[net])).find((node) => node.def.kind === "resistor")?.part;
/** Limits on what a supply gives. */
const GIVES = /^(supply|five|three|amps)$/;
/** The pin a chip takes its power in by. */
const feedPin = (graph: Graph, chip: CircuitPart) => (graph.netOf(chip.id, "in") !== undefined ? "in" : graph.parts.find(({ part }) => part.id === chip.id)?.pins.find((pin) => pin.role === "plus")?.id ?? "in");
/** The supplies that gave way under something that cut out because of it. */
function gaveWay(circuit: Circuit, runs: Trial[]): Set<string> {
  const cut = circuit.parts.filter((part) => runs.some((run) => (run.parts.get(part.id)?.most.cuts ?? 0) >= 1));
  if (!cut.length) return new Set();
  const graph = graphOf(circuit);
  return new Set(cut.flatMap((part) => feederOf(graph, part.id, feedPin(graph, part)) ?? []));
}
/** The one supply that feeds this pin, through whatever lies between, or null when it is none or more than one. */
function feederOf(graph: Graph, id: string, pin: string): string | null {
  const { low } = polesOf(graph);
  const near = reach(graph, [graph.netOf(id, pin)], { parts: (item) => item.id === id, nets: [...low], current: true });
  const found = graph.parts.filter(({ part, def, pins }) => part.id !== id && (def.group === "power" || def.group === "board") && pins.some((one) => one.role === "give" && near.has(graph.netOf(part.id, one.id) ?? -1)));
  return found.length === 1 ? found[0].part.id : null;
}
/** A converter that starts, pulls its supply down below what it needs, stops, and starts again, over and over. */
function dropsOut(graph: Graph, chip: CircuitPart, runs: Trial[], times = 2): Finding | null {
  const seen = runs.map((run) => run.parts.get(chip.id)?.most ?? {}).find((most) => most.cuts >= times);
  if (!seen) return null;
  const from = feederOf(graph, chip.id, feedPin(graph, chip));
  return { id: `dropsOut:${chip.id}`, level: "fail", part: chip.id, text: c(from ? "why.dropsOut" : "why.dropsOutAny", { part: { part: chip.id }, need: amount(seen.starts ?? seen.needs, "V"), ...(from ? { from: { part: from } } : {}) }) };
}

/** Every converter that keeps cutting out in these runs. */
const cutsOut = (graph: Graph, runs: Trial[], /** Modules too, which count from the first time. */ modules = false): Finding[] => graph.parts.flatMap(({ part, def }) => { const cut = def.kind === "buck" || def.kind === "boost" ? dropsOut(graph, part, runs) : modules && def.look === "module" ? dropsOut(graph, part, runs, 1) : null; return cut ? [cut] : []; });

/** Why something that should act does not, most likely reason first. */
/** A servo that is told a new angle before it could be at the last one. That is the program, not the supply: only with time enough for it is the supply what gave way. */
function tooFast(part: CircuitPart, runs: Trial[]): Finding | null {
  const some = (key: string) => runs.some((run) => (run.parts.get(part.id)?.most[key] ?? 0) > 0);
  if (!some("rushed") || (some("late") && some("dips"))) return null;
  // One without the volts it needs, or that never stirred, would not get there with all the time in the world.
  const all = runs.flatMap((run) => { const seen = run.parts.get(part.id); return seen ? [seen] : []; });
  if (Math.max(...all.map((seen) => seen.volts[1])) < Math.max(...all.map((seen) => seen.most.needs ?? 0)) || (part.options.jam !== "yes" && Math.max(...all.map((seen) => seen.most.moved ?? 0)) < 1)) return null;
  return { id: `code.tooFast:${part.id}`, level: "fail", part: part.id, where: "code", text: c("code.tooFast", { part: { part: part.id }, time: amount(SERVO_TIME, "s") }) };
}
/** A servo that is held still while it is told to move. It has power and it has its orders: what stops it is the hold, and that costs it current and heat. */
function heldStill(part: CircuitPart, runs: Trial[]): Finding | null {
  const seen = runs.map((run) => run.parts.get(part.id)).filter((one) => one?.most.kept !== undefined && one.most.jammed);
  if (part.options.jam !== "yes" || !seen.length) return null;
  const amps = Math.max(...seen.map((one) => one!.amps));
  // Only with a supply that lets it: on a weak one it never gets to push with all it has.
  const pushes = amps > SERVO_FREE * 1.5 && !seen.some((one) => one!.most.dips);
  return { id: `jammed:${part.id}`, level: "fail", part: part.id, text: c(pushes ? "why.jammedPushes" : "why.jammed", { part: { part: part.id }, ...(pushes ? { now: amount(amps, "A"), free: amount(SERVO_FREE, "A") } : {}) }) };
}
/** Python told a pin how much of the time to be on and never how fast to switch: that pin gives nothing, and whatever hangs on it waits for that. */
const unswitched = (graph: Graph, part: CircuitPart, code: Board[]): Finding | null => codeTrouble(graph, code, true).find((item) => item.id.startsWith("code.noFreq:") && item.pin && code.some((board) => board.part.id === item.part && pinsNear(graph, board.part, part).some((n) => pinId(board.part.kind, n) === item.pin))) ?? null;
/** Relays with their coil and their contacts joined that never pulled in: they switch nothing. */
const neverPulled = (graph: Graph, runs: Trial[]): CircuitPart[] => graph.parts.filter(({ part, def }) => def.kind === "relay" && ["c1", "c2"].every((pin) => graph.netOf(part.id, pin) !== undefined) && ["com", "no", "nc"].filter((pin) => graph.netOf(part.id, pin) !== undefined).length > 1 && runs.length > 0 && Math.max(...runs.map((run) => run.parts.get(part.id)?.most.pulled ?? 0)) === 0).map(({ part }) => part);
/** 54 mA is 3.75 V, the most a 5 V relay of this kind may need to pull in, over its 70 Ω coil. */
const neverPulls = (part: CircuitPart, runs: Trial[], level: Finding["level"]): Finding => ({ id: `neverPulls:${part.id}`, level, part: part.id, text: c("why.neverPulls", { part: { part: part.id }, now: amount(Math.max(0, ...runs.map((run) => run.parts.get(part.id)?.amps ?? 0)), "A"), need: amount(0.054, "A") }) });
/** Whether a stepper lost its place only because of how fast its steps came: with the same current it holds well over what it has to move. */
function outrun(circuit: Circuit, part: CircuitPart, runs: Trial[]): boolean {
  const own = partDef(part.kind, circuit.own) && circuit.own.find((item) => part.kind === OWN + item.id);
  const most = (key: string) => Math.max(0, ...runs.map((run) => run.parts.get(part.id)?.most[key] ?? 0));
  if (own?.behaviour !== "steps" || !(most("slips") > 0)) return false;
  return Math.SQRT2 * own.numbers.each * most("coil") * own.numbers.gear > 1.2 * (part.values.against ?? 0);
}

function whyNot(circuit: Circuit, graph: Graph, part: CircuitPart, runs: Trial[], modules: Finding[]): Finding {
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
  /** Whether current can get in at one side and out at the other. `without` is a part taken out; `coils` are relays whose coil leads nowhere; `shut` are nets that nothing passes. */
  const way = (without?: string, coils?: string[], shut: number[] = []) => supplies(graph).some(({ part: from, plus, minus }) => {
    const starts = plus === undefined ? graph.parts.find((item) => item.part.id === from.id)!.pins.map((pin) => graph.netOf(from.id, pin.id)) : [plus];
    const near = (blocked: number | undefined, begin: (number | undefined)[]) => reach(graph, begin, { parts: (item) => others.parts(item) || item.id === without || (item.id === from.id && plus !== undefined), nets: [...(blocked === undefined ? [] : [blocked]), ...shut], ...(coils ? { coils } : {}) });
    // A pin of a board that feeds itself is a way round as well: set high it is where current comes from, set low it is where current goes back.
    // With nothing on its GND that still holds: the current goes back inside the board.
    const io = plus !== undefined ? [] : graph.parts.find((item) => item.part.id === from.id)!.pins.filter((pin) => pin.role === "both").map((pin) => graph.netOf(from.id, pin.id));
    const up = near(minus, starts.filter((net) => net !== minus));
    const down = near(plus, [minus, ...io]);
    return ends.some((a) => up.has(a.net!) && ends.some((b) => b !== a && down.has(b.net!)));
  });
  if (!way()) return why("noPath");

  // Coils a driver feeds step by step show their current, not a voltage.
  const coil = Math.max(...runs.map((run) => run.parts.get(part.id)?.most.coil ?? 0));
  const fed = coil > 1e-3;
  if (part.options.jam === "yes" && (fed || best.most.jammed)) return why("jammed");
  // A stepper whose current would do for what it has to move, but that was left behind by its steps, is not too weak: they come too fast for it.
  // Z17-28: the steps come faster than the motor can follow, while its torque at that rate would do for the load. What has to
  // change is the rate, which is in the program, so whole projects pass that on to the code and not to the wiring.
  if (fed && outrun(circuit, part, runs)) return why("slips", {}, { where: "code" });
  if (fed) return why("tooHeavy", { now: amount(coil, "A") });

  for (const { part: chip, def: other } of graph.parts) {
    const all = runs.map((run) => run.parts.get(chip.id)?.most ?? {});
    const always = (key: string) => runs.every((run) => run.parts.get(chip.id)?.least[key] === 1);
    if (other.group === "drive" || other.group === "sense" || other.look === "module" || (other.group === "own" && !other.moves) || other.kind === "timer") {
      // A module that lost its power once has forgotten what it was told, and that is why it shows nothing.
      const cut = dropsOut(graph, chip, runs, other.look === "module" ? 1 : 2);
      if (cut) return cut;
      if (always("low")) return why("lowSupply", { chip: { part: chip.id } }, { part: chip.id });
      if (always("unarmed")) return why("unarmed", { chip: { part: chip.id } }, { part: chip.id });
      if (always("asleep")) return why("asleep", { chip: { part: chip.id } }, { part: chip.id });
      if (other.group === "drive" && all.every((most) => most.on === 0 && !most.told)) return why("notTold", { chip: { part: chip.id } }, { part: chip.id });
    }
    if (chip.kind === "driverLimit" && all.some((most) => most.on && most.limit < 0.02)) return why("limitZero", { chip: { part: chip.id } }, { part: chip.id });
  }
  const idle = graph.parts.find(({ part: item, def: other, pins }) => other.group === "board" && !runsCode(item) && pins.filter((pin) => pin.role === "both").every((pin) => (item.options[pin.id] ?? "read") === "read" ) && pins.some((pin) => pin.role === "both" && graph.netOf(item.id, pin.id) !== undefined));
  if (idle) return why("boardIdle", { board: { part: idle.part.id } }, { part: idle.part.id });
  const asleep = graph.parts.find(({ part: item, def: other }) => other.group === "board" && runs.every((run) => run.parts.get(item.id)?.most.on === 0));
  if (asleep) return why("boardOff", { board: { part: asleep.part.id } }, { part: asleep.part.id });

  if (def.look === "module") {
    const known = modules.find((item) => item.part === part.id && item.level === "fail") ?? modules.find((item) => item.level === "fail");
    if (known) return known;
    const ended = runs.flatMap((run) => [...run.boards]).find(([, { use }]) => use.fault?.stopped || use.absent || use.strapped >= 0);
    if (ended) return why("stopped", {}, { id: `code.stopped:${part.id}`, level: ended[1].use.absent ? "unknown" : "fail", where: "code", text: c("code.stopped", { part: ref }) });
    // Its letters are there, but the voltage on its contrast pin keeps them from being seen: that is the knob, or the wire, not the code.
    if (part.kind === "lcdWires" && best.most.begun && !best.most.clear) {
      const net = graph.netOf(part.id, "v0");
      const knob = net === undefined ? undefined : graph.nets[net].find((node) => node.def.kind === "knob")?.part;
      const now = amount(Math.max(0, best.most.contrastAt), "V");
      return why(knob ? "contrastKnob" : "contrast", { pin: { part: part.id, pin: "v0" }, now, ...(knob ? { knob: { part: knob.id } } : {}) }, { id: `contrast:${part.id}`, pin: "v0", where: "wiring" });
    }
    // Started, but not one dot was ever drawn on it: then it is not begin() that is missing.
    if (part.kind === "tft" && best.most.begun) return why("idle.tftBlank", {}, { where: "code" });
    return why(`idle.${part.kind}`, {}, { where: "code" });
  }
  for (const { part: item, def: other } of graph.parts) {
    const spec = FETS[item.options.model];
    const gate = Math.max(...runs.map((run) => run.parts.get(item.id)?.most.gate ?? -Infinity));
    if (spec && (other.kind === "nmos" || other.kind === "pmos") && gate < spec.full - 0.3) return why("gateLow", { switch: { part: item.id }, now: amount(Math.max(0, gate), "V"), need: amount(spec.full, "V") }, { part: item.id });
  }
  // A servo that was told where to go and never got there.
  if (best.most.kept !== undefined) {
    const some = (key: string) => runs.some((run) => (run.parts.get(part.id)?.most[key] ?? 0) > 0);
    const fast = tooFast(part, runs);
    if (fast) return fast;
    if (some("dips")) {
      const from = feederOf(graph, part.id, "plus");
      const net = graph.netOf(part.id, "plus");
      const direct = from !== null && net !== undefined && graph.nets[net].some((node) => node.part.id === from);
      const via = direct || net === undefined ? undefined : graph.nets[net].find((node) => node.part.id !== part.id && node.def.kind !== "cap" && node.def.pins(node.part).length === 2);
      const need = amount(best.most.needs, "V");
      return via ? why("givesWayVia", { via: { part: via.part.id }, need }, { id: `givesWay:${part.id}` }) : from ? why("givesWay", { from: { part: from }, need }) : why("givesWayAny", { need }, { id: `givesWay:${part.id}` });
    }
  }
  const [back, front] = [-best.volts[0], best.volts[1]];
  if (def.kind === "led" || def.kind === "buzzer") if (back > 0.5 && back > front) return why("backwards");
  // Next to nothing leaks past an open contact, as it does for a light with a volt across it: that is no more than nothing.
  if (Math.max(back, front) < 0.05 || (best.amps < 1e-5 && neverPulled(graph, runs).length > 0)) {
    // Behind the contact that a relay closes when it pulls in, and that relay never does: that is the cause, and this is what comes of it.
    // Not behind the contact that is closed while it rests: what hangs there and gets nothing has another reason.
    const rests = (item: CircuitPart) => { const [nc, com, no] = ["nc", "com", "no"].map((pin) => graph.netOf(item.id, pin)); return nc === undefined || nc === com || nc === no ? [] : [nc]; };
    const relay = neverPulled(graph, runs).find((item) => way(undefined, [item.id], rests(item)) && !way(item.id));
    return relay ? why("noVolts", {}, { text: c("why.noVoltsRelay", { part: ref, by: { part: relay.id } }), cause: `neverPulls:${relay.id}` }) : Math.max(back, front) < 0.05 ? why("noVolts") : why("tooLittle", { now: amount(Math.max(back, front), "V"), amps: amount(best.amps, "A") });
  }
  // Straight on a pin of a board, taking more than a pin can carry: that is why it gets so little.
  // Between two pins it is both of them, named in the order they have on the board, as the finding about the pins names them.
  const place = (node: Graph["nets"][number][number]) => node.def.pins(node.part).findIndex((pin) => pin.id === node.pin.id);
  const pins = ends.map((end) => (end.net === undefined ? undefined : graph.nets[end.net].find((node) => node.def.group === "board" && node.pin.role === "both" && best.amps > (BOARDS[node.part.kind]?.most ?? Infinity))))
    .filter((node, k, all): node is NonNullable<typeof node> => node !== undefined && all.findIndex((one) => one?.part.id === node.part.id && one.pin.id === node.pin.id) === k)
    .sort((a, b) => (a.part.id === b.part.id ? place(a) - place(b) : 0));
  const [onPin, second] = pins;
  const pin: Msg["vars"] = onPin ? { pin: { part: onPin.part.id, pin: onPin.pin.id }, ...(second ? { other: { part: second.part.id, pin: second.pin.id } } : {}), amps: amount(best.amps, "A") } : {};
  const said = second ? "Pins" : "Pin";
  // Said in amps: with a coil the full voltage is there for a moment each time the pin switches, and that says nothing.
  if (best.most.rpm !== undefined || best.most.jammed || best.most.needs > best.most.push) return why("tooHeavy", { now: amount(Math.max(back, front), "V") }, onPin ? { text: c(`why.tooHeavy${said}`, { part: ref, ...pin }) } : {});
  // An LED behind a resistor that lets next to nothing through: the resistor is what is wrong, so it is named, with what it is.
  const beside = def.kind === "led" && !onPin ? seriesOf(graph, part.id) : undefined;
  if (beside && beside.values.ohms >= 1000) return why("tooLittle", { now: amount(Math.max(back, front), "V"), amps: amount(best.amps, "A") }, { text: c("why.ledBig", { part: ref, resistor: { part: beside.id }, ohms: amount(beside.values.ohms, "Ω"), amps: amount(best.amps, "A") }) });
  return why("tooLittle", { now: amount(Math.max(back, front), "V"), amps: amount(best.amps, "A") }, onPin ? { text: c(`why.tooLittle${said}`, { part: ref, ...pin }) } : {});
}

/** The minus pin of a regulator that goes nowhere: what comes out of it then follows what goes in. */
const looseMinus = (graph: Graph, item: Finding) => item.id.startsWith("loose:") && graph.parts.some(({ part, def, pins }) => part.id === item.part && /^(reg|buck|boost)/.test(def.kind) && pins.some((pin) => pin.role === "minus" && pin.id === item.pin));

/** Things that work, but not as well as they should. */
function weak(circuit: Circuit, graph: Graph, runs: Trial[]): Finding[] {
  const found: Finding[] = [];
  const { high, low } = polesOf(graph);
  const poles = [...high, ...low];
  const onlyResistors = { parts: (_: CircuitPart, other: { kind: string }) => other.kind !== "resistor" };
  /** What can be reached from a pin through resistors without passing plus or minus, and whether plus is among what lies next to it. */
  const side = (id: string, pin: string) => {
    const from = graph.netOf(id, pin);
    const open = from === undefined || poles.includes(from) ? new Set<number>() : reach(graph, [from], { ...onlyResistors, nets: poles });
    const next = (net: number) => graph.nets[net].filter((node) => node.def.kind === "resistor").map((node) => graph.netOf(node.part.id, node.pin.id === "1" ? "2" : "1"));
    return { open, up: from !== undefined && (high.has(from) || [...open].some((net) => next(net).some((far) => far !== undefined && high.has(far)))) };
  };
  /** Seconds that the largest capacitor on a gate takes to follow the pin that drives it: through the smallest resistor between the two. One that only pulls the gate up or down does not slow the pin. */
  const lag = (net: number | undefined) => {
    const nodes = graph.nets[net ?? -1] ?? [];
    const drives = (at: number | undefined) => (graph.nets[at ?? -1] ?? []).some((node) => node.def.group === "board" && runsCode(node.part) && node.pin.role === "both");
    if (drives(net)) return 0;
    const farads = Math.max(0, ...nodes.filter((node) => node.def.kind === "cap").map((node) => node.part.values.farads ?? 0));
    const resistors = nodes.filter((node) => node.def.kind === "resistor");
    const between = resistors.filter((node) => drives(graph.netOf(node.part.id, node.pin.id === "1" ? "2" : "1")));
    return farads * (between.length ? Math.min(...between.map((node) => node.part.values.ohms ?? 0)) : Math.max(0, ...resistors.map((node) => node.part.values.ohms ?? 0)));
  };
  for (const { part, def } of graph.parts) {
    const most = (key: string) => Math.max(...runs.map((run) => run.parts.get(part.id)?.most[key] ?? -Infinity));
    const least = (key: string) => Math.min(...runs.map((run) => run.parts.get(part.id)?.least[key] ?? Infinity));
    const spec = FETS[part.options.model];
    // One that an amplifier holds partly open, to keep a current steady, is meant to be like that.
    const steered = spec && graph.nets[graph.netOf(part.id, "g") ?? -1] !== undefined && [...reach(graph, [graph.netOf(part.id, "g")], { parts: (_, other) => other.kind !== "resistor" })].some((net) => graph.nets[net].some((node) => node.def.kind === "opamp" && node.pin.id === "out"));
    if (spec && !steered && def.group === "switch" && most("on") > 0 && most("gate") > 0 && most("gate") < spec.full - 0.3) found.push({ id: `gateLow:${part.id}`, level: "warn", part: part.id, text: c("why.gateLow", { part: { part: part.id }, switch: { part: part.id }, now: amount(most("gate"), "V"), need: amount(spec.full, "V") }) });
    // A program tells it to stop, but the pin does not get far enough towards its S for that.
    // A capacitor on the gate that is slow enough to smooth pulses holds it up on purpose, as in a dimmer. A small one changes nothing.
    if (spec && lag(graph.netOf(part.id, "g")) < 0.005 && [...reach(graph, [graph.netOf(part.id, "g")], { parts: (_, other) => other.kind !== "resistor" })].some((net) => graph.nets[net]?.some((node) => node.def.group === "board" && runsCode(node.part) && node.pin.role === "both"))) {
      const [seen] = runs.map((run) => run.parts.get(part.id)).filter((one) => one && one.most.gate - one.least.gate > 1 && one.least.gate > 1 && one.most.drain > 0.001 && one.least.drain > 0.3 * one.most.drain);
      if (seen) found.push({ id: `neverOff:${part.id}`, level: "fail", part: part.id, text: c("why.neverOff", { part: { part: part.id }, now: amount(seen.least.gate, "V") }) });
    }
    // A module that keeps losing its power forgets each time what it was told, also where it shows something in between.
    const cut = def.kind === "buck" || def.kind === "boost" || def.look === "module" ? dropsOut(graph, part, runs, def.look === "module" ? 1 : 2) : null;
    if (cut) found.push(cut);
    else if ((def.kind.startsWith("reg") || def.kind === "buck" || def.kind === "boost") && ["in", "out", "gnd"].every((pin) => graph.netOf(part.id, pin) !== undefined) && runs.every((run) => run.parts.get(part.id)?.most.short === 1 && run.parts.get(part.id)?.least.short === 1)) found.push({ id: `headroom:${part.id}`, level: "fail", part: part.id, text: def.kind === "boost" ? c("why.headroomUp", { part: { part: part.id }, now: amount(most("volts"), "V"), need: amount(most("starts"), "V") }) : c("why.headroom", { part: { part: part.id }, now: amount(most("volts"), "V") }) });
    if (isBattery(part) && least("volts") < 0.75 * most("volts") && most("amps") > 0.001) found.push({ id: `sags:${part.id}`, level: "warn", part: part.id, text: c("why.sags", { part: { part: part.id }, now: amount(least("volts"), "V"), from: amount(most("volts"), "V") }) });
    if (def.goal && most("settled") > 0 && most("did") > 0 && Math.max(most("rpm"), -least("rpm")) < 0.9 * def.goal) found.push({ id: `slow:${part.id}`, level: "warn", part: part.id, text: c("why.slow", { part: { part: part.id }, now: amount(Math.max(most("rpm"), -least("rpm")), "rpm"), need: amount(def.goal, "rpm") }) });
    // A relay with its coil and its contacts joined that never pulls in switches nothing.
    if (neverPulled(graph, runs).includes(part)) found.push(neverPulls(part, runs, "warn"));
    if (most("slips") > 0) found.push({ id: `slips:${part.id}`, level: "fail", part: part.id, text: c("why.slips", { part: { part: part.id } }) });
    // The same for a light that hangs on a pin of a board from a higher voltage: the pin only gets as high as the board.
    // Its other end has to hang on plus. A light across the battery that only shares minus with the pin has nothing to do with it.
    const [anode, cathode] = def.kind === "led" ? [side(part.id, "a"), side(part.id, "k")] : [];
    if (anode && cathode && most("light") > 0.02) for (const node of [[anode, cathode], [cathode, anode]].flatMap(([here, there]) => (there.up ? [...here.open].flatMap((net) => graph.nets[net] ?? []) : []))) {
      if (node.def.group !== "board" || !runsCode(node.part) || node.pin.role !== "both") continue;
      const n = Array.from({ length: pinsOf(node.part) }, (_, k) => pinId(node.part.kind, k)).indexOf(node.pin.id);
      const stays = runs.map((run) => ({ seen: run.parts.get(part.id), use: run.boards.get(node.part.id)?.use.pins[n] })).find(({ seen, use }) => seen && use?.output && use.wroteHigh && use.wroteLow && !use.pwmLine && !use.tone && !use.servo && use.changes > 1 && seen.least.light > 0.1 * seen.most.light && seen.least.light < 0.9 * seen.most.light);
      if (!stays || found.some((item) => item.id === `staysLit:${part.id}`)) continue;
      found.push({ id: `staysLit:${part.id}`, level: "fail", part: part.id, text: c("why.staysLit", { part: { part: part.id }, pin: { part: node.part.id, pin: node.pin.id }, now: amount(Math.round((100 * stays.seen!.least.light) / stays.seen!.most.light), "%") }) });
    }
    if (def.kind === "led" && most("light") > 0.02 && most("light") < 0.05) found.push({ id: `dim:${part.id}`, level: "warn", part: part.id, text: c("why.dim", { part: { part: part.id } }) });
    // The regulator of an ESP32 board lets about 1.1 V less through than it gets.
    if (def.kind === "esp32" && runsCode(part) && part.options.usb !== "yes" && graph.netOf(part.id, "vin") !== undefined) {
      const vin = Math.max(...runs.map((run) => run.parts.get(part.id)?.most.vin ?? 0));
      if (vin > 3 && vin < 4.3) found.push({ id: `vinLow:${part.id}`, level: "warn", part: part.id, text: c("why.vinLow33", { part: { part: part.id }, now: amount(vin, "V"), three: amount(Math.max(0, vin - 1.1), "V") }) });
    }
    // VIN is the first pin and GND the second.
    if (def.kind === "uno" && runsCode(part) && part.options.usb !== "yes" && graph.netOf(part.id, "vin") !== undefined) {
      const vin = Math.max(...runs.map((run) => run.parts.get(part.id)?.volts[1] ?? 0));
      if (vin > 3 && vin < 6.1) found.push({ id: `vinLow:${part.id}`, level: "warn", part: part.id, text: c("why.vinLow", { part: { part: part.id }, now: amount(vin, "V"), five: amount(Math.max(0, vin - 1.1), "V") }) });
    }
  }
  return found;
}

const report = (verdict: TestReport["verdict"], headline: Msg, findings: Finding[], more: Partial<TestReport> = {}): TestReport => ({ verdict, headline, findings, notes: [], numbers: [], ...(verdict === "pass" ? {} : { blame: verdict === "unknown" ? "limit" as Blame : "design" as Blame }), ...more });
const byHand = (graph: Graph, all: Board[] = []): Msg[] => [...(graph.parts.some(({ part, def }) => def.group === "board" && !runsCode(part)) ? [c("note.byHand")] : []), ...(all.length ? [c("note.followed", { now: amount(Number(Math.max(...all.map((item) => item.seconds)).toPrecision(2)), "s") })] : [])];
/** A board that should run code but has none that works: nothing about it can be tested yet. */
function noProgram(circuit: Circuit): TestReport | null {
  const part = circuit.parts.find((item) => runsCode(item) && !programOf(item));
  // Code that is written and only not put on the board is another matter than no code at all: it takes one button, not writing.
  const written = part !== undefined && (part.written === true || (part.code ?? "").trim() !== "");
  return part ? report("unknown", c(written ? "code.notOn" : "code.none", { board: { part: part.id } }), [{ id: `code.none:${part.id}`, level: "unknown", part: part.id, where: "code", text: c(written ? "code.press" : "code.empty", { board: { part: part.id } }) }], { blame: "design" }) : null;
}
const unknownParts = (graph: Graph): Finding[] => graph.parts.filter(({ def }) => def.group === "own" && def.level === "limits").map(({ part }) => ({ id: `ownLimits:${part.id}`, level: "unknown", part: part.id, text: c("why.ownLimits", { part: { part: part.id } }) }));

/** Every program has shown all it does and been round a few times, and nothing in the circuit is slow by itself: a longer look would show nothing new. With no program that is so as soon as nothing is still changing. */
const sawAll = (circuit: Circuit, runs: Trial[]) => boards(circuit, runs).every((board) => board.settled && board.loops >= 3 && board.uses.every((use) => !use.dips && !use.restarts && !use.ended)) && !runs.some((run) => run.changing) && !speedUp(circuit) && !circuit.parts.some((part) => part.kind === "cap" && part.values.farads > 1e-7);

/** What a test of whether it works saw of the limits, kept beside its report for the search for fixes. */
interface Look {
  /** Nothing broke, went or cut out, and no limit was used past 80 %. For a voltage that is 95 %: smaller resistors move currents, not what the supply gives. */
  room: boolean;
  /** Every way to set the switches was followed to its end, and a longer look would show nothing new. */
  whole: boolean;
}
const looks = new WeakMap<TestReport, Look>();
let looking: (() => Look) | null = null;
/** The boards of the last look at whether it works, with all that their programs did. */
let ranCode: Board[] = [];
/**
 * Whether the burn test of this circuit could find something that its test of whether it works did not, going by what that test saw.
 *
 * The burn test is the same circuit for longer, with every resistor 5 % smaller, every battery full, and whatever can be held still held still.
 * With nothing to hold still, no fuse that goes with time, full batteries, a look that showed everything and no limit used past 80 %, it cannot:
 * 5 % less resistance is at most 5.3 % more current.
 */
export function burnsLikeWork(circuit: Circuit, worked: TestReport): boolean {
  const look = looks.get(worked);
  return look !== undefined && look.whole && look.room && !circuit.parts.some((part) => part.options.jam !== undefined || part.kind === "fuse" || part.kind === "polyfuse" || (part.values.charge !== undefined && part.values.charge < 100));
}

function testWork(circuit: Circuit, end: number, patient: boolean): TestReport {
  let graph = graphOf(circuit);
  let wiring = checkWiring(circuit, graph);
  const list = outputs(graph);
  if (!circuit.parts.length) return report("unknown", c("work.empty"), [], { blame: "design" });
  if (!supplies(graph).length) return report("fail", c("work.noPower"), wiring);
  const missing = noProgram(circuit);
  if (missing) return missing;
  let runs = trials(circuit, end, 1.5, patient ? undefined : budgetOf(circuit) / 6);
  looking = () => ({ room: !gaveOut(circuit, runs).length && runs.every((run) => !run.breaks.length && [...run.parts.values()].every((seen) => seen.peaks.every((peak) => peak.used <= (/volts|below/i.test(peak.id) ? 0.95 : 0.8)) && !((seen.hot - 25) / (seen.hotMax - 25) > 0.8))), whole: runs.length > 0 && runs.every((run) => run.finished && !run.stuck && !run.cut) && sawAll(circuit, runs) });
  if (patient) followRest(circuit, runs, Math.min(end, clock.now() + 7000));
  const stillIn = (all: Trial[]) => list.filter(({ part }) => !all.some((run) => acts(part, run.parts.get(part.id)!)));
  let idle = stillIn(runs);
  if (idle.length && runs.every((run) => run.finished)) {
    const more = trials(circuit, end, 1.5, patient ? undefined : budgetOf(circuit) / 6, { sets: between(circuit) }).filter((run) => run.finished);
    const left = stillIn(more);
    if (more.length && idle.some((item) => !left.includes(item))) [runs, idle] = [[...runs, ...more], idle.filter((item) => left.includes(item))];
  }
  if (idle.length && inputsOf(graph).length > 4 && !hasCode(circuit) && runs.every((run) => run.finished)) {
    // Only the right few of many switches may bring it on.
    const ways = everyWay(circuit);
    const more = ways ? trials(circuit, Math.min(end, clock.now() + 5000), 0.5, undefined, { sets: ways, enough: (parts) => idle.every(({ part }) => acts(part, parts.get(part.id)!)) }).filter((run) => run.finished) : [];
    const left = stillIn(more);
    if (left.length < idle.length) [runs, idle] = [[...runs, ...more], idle.filter((item) => left.includes(item))];
  }
  // Every other way to press them, for programs that want two at once.
  const rest = () => { const tried = new Set(runs.map((run) => run.set.map(([, on]) => Number(on)).join(""))); return trials(circuit, end, 1.5, undefined, { sets: combinations(circuit).filter((set) => !tried.has(set.map(([, on]) => Number(on)).join(""))) }); };
  let whole = !patient || !many(circuit);
  if (idle.length && !whole && runs.every((run) => run.finished)) {
    const more = rest().filter((run) => run.finished);
    whole = true;
    [runs, idle] = [[...runs, ...more], idle.filter((item) => stillIn(more).includes(item))];
  }
  let filling = false;
  let longest: Trial[] = [];
  if (patient && idle.length && isSlow(circuit) && runs.every((run) => run.finished)) {
    const longer = trials(circuit, end, PATIENCE, 8000);
    const left = stillIn(longer);
    if (longer.every((run) => run.finished)) {
      if (left.length < idle.length) [runs, idle] = [longer, left];
      filling = longer.some((run) => run.changing);
    }
  }
  // A program that has shown all it does and has been round a few times does the same for ever: however long the look, nothing new can come of it.
  // Unless something in the circuit is slow by itself: a big capacitor that is still filling, something heavy that is still getting up to speed, or a supply that gives way under the board, which then starts over and over.
  const shown = () => boards(circuit, runs).length > 0 && sawAll(circuit, runs);
  if (hasCode(circuit) && patient && runs.every((run) => run.finished) && (idle.length || boards(circuit, runs).some((board) => board.loops < 3)) && !shown()) {
    // It may only be slow. A longer look, until everything has done something.
    const longer = trials(circuit, end, CODE_PATIENCE, budgetOf(circuit) * 2, { few: true, exactly: true, enough: (parts) => idle.length > 0 && idle.every(({ part }) => acts(part, parts.get(part.id)!)) });
    longest = longer.filter((run) => run.finished);
    runs = [...runs, ...longest];
    idle = stillIn(runs);
  }
  const code = boards(circuit, runs);
  ranCode = code;
  if (code.length) {
    // Now it is known what the code does with each pin, the wiring can be looked at with that in mind.
    graph = graphOf(circuit, usesOf(code));
    wiring = checkWiring(circuit, graph);
  }
  const past = pastLimits(circuit, runs, 1, true);
  const out = gaveOut(circuit, runs);
  const waiting = idle.length > 0 && filling && ![...past, ...out, ...wiring].some((item) => item.level === "fail");
  const powered = (part: CircuitPart) => runs.some((run) => run.parts.get(part.id)?.most.on);
  const modules = moduleTrouble(graph, code, (id) => { const all = runs.map((run) => run.parts.get(id)); return { most: { on: Math.max(0, ...all.map((one) => one?.most.on ?? 0)), rowsTold: Math.max(0, ...all.map((one) => one?.most.rowsTold ?? 0)), ...(all.some((one) => one?.most.need !== undefined) ? { need: Math.max(0, ...all.map((one) => one?.most.need ?? 0)), fed: Math.max(0, ...all.map((one) => one?.most.fed ?? 0)) } : {}) }, volts: Math.max(0, ...all.map((one) => one?.most.supply ?? 0)), broke: runs.some((run) => run.breaks.some((item) => item.part === id)), cut: all.some((one) => (one?.most.cuts ?? 0) >= 1) }; });
  const reasons = waiting ? [] : idle.map(({ part, def }) => heldStill(part, runs) || tooFast(part, runs) || (def.look !== "module" && unswitched(graph, part, code)) || (def.look !== "module" && code.every((board) => powered(board.part)) && !runs.some((run) => run.breaks.some((item) => item.part === part.id)) && whyCode(graph, part, code, (spots, lacks) => wayToWork(circuit, part, spots, lacks, acts, end))) || whyNot(circuit, graph, part, runs, modules));
  // A motor that turns, but stays far under the speed it was chosen for, and carries too much or burns of it: what it has to move is too heavy for it.
  const laden = waiting ? [] : circuit.parts.flatMap((part): Finding[] => {
    const goal = partDef(part.kind, circuit.own)?.goal ?? 0;
    if (!(goal > 0) || !(part.values.against > 0) || part.options.jam === "yes" || reasons.some((item) => item.part === part.id)) return [];
    if (!past.some((item) => item.level === "fail" && item.part === part.id && /^(limit|broke):.*:(heat|amps)$/.test(item.id))) return [];
    const rpm = Math.max(0, ...runs.map((run) => { const seen = run.parts.get(part.id); return seen ? Math.max(seen.most.rpm ?? 0, -(seen.least.rpm ?? 0)) : 0; }));
    return rpm < 0.9 * goal ? [{ id: `heavy:${part.id}`, level: "fail", part: part.id, text: c("why.heavy", { part: { part: part.id }, now: amount(Number(rpm.toPrecision(3)), "rpm"), need: amount(goal, "rpm") }) }] : [];
  });
  // A relay that never pulls in is why what hangs on its contacts gets nothing: it is the failure, and it comes first.
  for (const cause of new Set(reasons.flatMap((item) => (item.cause ? [item.cause] : [])))) {
    const relay = circuit.parts.find((part) => `neverPulls:${part.id}` === cause);
    if (relay) reasons.splice(reasons.findIndex((item) => item.cause === cause), 0, neverPulls(relay, runs, "fail"));
  }
  if (runs.every((run) => run.finished)) modules.push(...neverAsked(graph, code).filter((item) => !wiring.some((other) => other.id === `floating:${item.part}.trig` || other.id === `loose:${item.part}.trig`)));
  modules.push(...namedOther(graph, code));
  for (const { part } of graph.parts) if (part.kind === "shifter" && runs.some((run) => run.finished && run.parts.get(part.id)?.most.latched)) modules.push({ id: `module.latched:${part.id}`, level: "warn", part: part.id, pin: "rclk", where: "wiring", text: c("module.latched", { part: { part: part.id }, a: { part: part.id, pin: "rclk" }, b: { part: part.id, pin: "srclk" } }) });
  // Z17-24: a chip below the voltage its data sheet asks for. It may do its work here all the same, but a real one is not to be relied on.
  for (const { part } of graph.parts) if (runs.every((run) => run.finished && run.parts.get(part.id)?.least.low === 1)) {
    modules.push({ id: `module.lowChip:${part.id}`, level: "warn", part: part.id, where: "wiring", text: c("module.lowChip", { part: { part: part.id } }) });
  }
  const trouble = [...modules, ...codeTrouble(graph, code, idle.length > 0), ...(reasons.some((item) => !item.id.startsWith("code.")) ? codeDid(graph, idle.map(({ part }) => part), code) : [])];
  const good: Finding[] = list.filter((item) => !idle.includes(item) && !past.some((bad) => bad.part === item.part.id && bad.id.startsWith("broke"))).map(({ part }) => ({ id: `works:${part.id}`, level: "ok", part: part.id, text: c("work.acts", { part: { part: part.id } }) }));

  // A switch that changes nothing is a mistake even when everything runs.
  const inputs = runs[0].set.map(([input]) => input);
  if (list.length && !idle.length) for (const input of inputs) {
    const k = inputs.indexOf(input);
    // A sensor always changes a little. That is not what it is there for.
    const slight = input.person ? 0.02 : 0.15;
    const same = (a: Trial, b: Trial) => list.every(({ part }) => acts(part, a.parts.get(part.id)!) === acts(part, b.parts.get(part.id)!) && a.parts.get(part.id)!.shown === b.parts.get(part.id)!.shown && Math.abs(a.parts.get(part.id)!.amps - b.parts.get(part.id)!.amps) < slight * (Math.abs(a.parts.get(part.id)!.amps) + 1e-4))
      // A program can answer in other ways too: a message, or a pin that is high for longer.
      && [...a.boards].every(([id, one]) => { const two = b.boards.get(id)!; return one.said === two.said && one.use.pins.every((pin, n) => Math.abs(pin.highFor - two.use.pins[n].highFor) < 0.05 && Math.abs(pin.changes - two.use.pins[n].changes) < 2 + pin.changes * 0.05); });
    // After a longer look, that one counts: the code may not have been ready for it before.
    const alone = () => { const from = longest.length ? longest : runs; const pairs = from.filter((run) => !run.set[k][1]).map((run) => [run, from.find((other) => other !== run && other.set.every(([one, on], n) => one === run.set[n][0] && on === (n === k ? true : run.set[n][1])))] as const); return pairs.some(([, b]) => b) && pairs.every(([a, b]) => !b || same(a, b)); };
    if (alone() && !whole && !longest.length) { runs = [...runs, ...rest().filter((run) => run.finished)]; whole = true; }
    if (!input.many && alone()
      // A sensor may only count somewhere in the middle.
      && (input.person || (() => { const middle = trials(circuit, end, 1.5, undefined, { sets: between(circuit) }).filter((run) => run.finished); return middle.length > 0 && middle.every((a) => runs.some((b) => b.set.every(([one, on]) => !one.person || a.set.some(([other, now]) => other.part === one.part && now === on)) && same(a, b))); })())
      && !(input.person && mattersAfter(circuit, input, inputs.filter((other) => other.person && other !== input).slice(0, 4), list.map(({ part }) => part.id), end))) wiring.push({ id: `noEffect:${input.part}`, level: "warn", part: input.part, text: c("work.noEffect", { part: { part: input.part } }) });
  }
  wiring.push(...knobs(circuit, graph, runs, code, past, end));
  const air = airTrouble(circuit, runs);
  const seen = new Set<string>();
  // What is joined the wrong way round, or broke, comes before what did not work because of it.
  const first = [...trouble.filter((item) => /^code\.(absent|noRadio)/.test(item.id)),
    // A pin that reads the air sends a servo all over the place.
    ...(reasons.some((item) => item.id.startsWith("code.tooFast:")) ? trouble.filter((item) => item.level === "fail" && /^code\.(wrongInput|readsNothing)/.test(item.id)) : []), ...wiring.filter((item) => /^(\w+Turned|noGround|coilSplit|shortBy|outShort):/.test(item.id) || looseMinus(graph, item)), ...laden, ...past.filter((item) => item.id.startsWith("broke") && !reasons.some((other) => other.part === item.part)),
    // A pin asked for more than it can give is why something further on gets too little.
    ...past.filter((item) => item.level === "fail" && item.id.endsWith(":pin") && reasons.length > 0 && reasons.every((other) => /^(tooLittle|tooHeavy|noVolts|neverPulls):/.test(other.id))),
    // And a supply asked for more than it can give is why what it feeds cuts out.
    ...past.filter((item) => item.level === "fail" && GIVES.test(item.id.split(":")[2] ?? "") && gaveWay(circuit, runs).has(item.part ?? ""))];
  const radio = air.filter((item) => item.level !== "ok");
  // What stops the code in the air is why nothing comes of it further on, and the mistake it leaves behind says less.
  /** It ran out of memory or fell over: that is why it got no further, and there is no wait to shorten. */
  const fell = trouble.some((item) => item.level === "fail" && /^code\.(full|crashed):/.test(item.id));
  const quiet = (item: Finding) => (/^code\.(waiting|neverYet):/.test(item.id) && (radio.length > 0 || fell)) || (item.id.startsWith("code.fault.OSError") && radio.some((other) => other.level === "fail" && other.part === item.part));
  const faint = trouble.some((item) => item.id.startsWith("code.dips")) ? [] : weak(circuit, graph, runs);
  // What lost its power cannot answer: that comes before what the code made of its silence.
  const lost = (item: Finding) => item.id.startsWith("dropsOut:");
  const all = [...first, ...radio.filter((item) => item.level === "fail"), ...reasons.filter((item) => !quiet(item)), ...radio.filter((item) => item.level !== "fail"), ...out, ...past, ...faint.filter(lost), ...trouble.filter((item) => !quiet(item)), ...air.filter((item) => item.level === "ok"), ...faint.filter((item) => !lost(item)), ...wiring].filter((item, _, whole) => !item.id.startsWith("code.fault.OSError") || !whole.some((other) => other.level === "fail" && !other.id.startsWith("code.fault") && /^(module|floating|loose|noMinus|noGround|noVolts|broke|idle|dropsOut)/.test(other.id))).map((item) => (code.length && !item.where && item.level !== "ok" ? { ...item, where: "wiring" as const } : item)).filter((item) => !seen.has(item.id) && seen.add(item.id));
  // The free side of a level shifter whose other side is joined is such a place too.
  const shifted = graph.parts.filter(({ part }) => /^levels/.test(part.kind)).flatMap(({ part, pins }) => pins.filter((pin) => /^[ab]\d$/.test(pin.id) && graph.netOf(part.id, pin.id) === undefined && graph.netOf(part.id, `${pin.id[0] === "a" ? "b" : "a"}${pin.id[1]}`) !== undefined).map((pin) => `${part.id}.${pin.id}`));
  const goes = [...shifted, ...code.flatMap(({ part, uses }) => uses[0].pins.flatMap((_, n) => { const pin = pinId(part.kind, n); return graph.netOf(part.id, pin) === undefined && uses.some((use) => { const one = use.pins[n]; return one.output || one.readLine || one.analogLine || one.wroteHigh || one.pwmLine; }) ? [`${part.id}.${pin}`] : []; }))];
  for (const item of all) if (/^(loose|floating|module\.busLoose):/.test(item.id) && item.part && goes.length) {
    const own = graph.parts.find(({ part }) => part.id === item.part);
    const role = own?.pins.find((pin) => pin.id === (item.pin ?? item.id.split(".").pop()))?.role;
    if ((own?.def.look === "module" || own?.def.kind === "relayBoard") && role !== "plus" && role !== "minus") item.goes = goes;
  }
  const findings = [...all.filter((item) => item.level === "fail"), ...all.filter((item) => item.level === "unknown"), ...unknownParts(graph), ...all.filter((item) => item.level === "warn"), ...all.filter((item) => item.level === "ok"), ...good];
  const heavy = runs.flatMap((run) => run.speeding)[0];
  // A real motion sensor settles for about a minute after power, with its output going high and low by itself. Here it answers at once: say so.
  const warming = circuit.parts.find((part) => part.kind === "pir" && graph.netOf(part.id, "out") !== undefined);
  const notes = [...(runs.length > 1 ? [c("note.tried", { count: runs.length })] : []), ...(heavy ? [c("note.speeding", { part: { part: heavy } })] : []), ...byHand(graph, code), ...(onAir(circuit) ? [c("air.note")] : []), ...(warming ? [c("note.warmUp", { part: { part: warming.id } })] : [])];
  const broken = past.filter((item) => item.level === "fail");
  if (code.length && patient && !idle.length && !findings.some((item) => item.level === "fail")) for (const input of inputs.filter((item) => item.person && graph.parts.find(({ part }) => part.id === item.part)?.def.group !== "sense").slice(0, 3)) {
    // A press of a real button is several in a row, too fast to notice. Does the code mind?
    const clean = runs.find((run) => run.finished && run.set.every(([other, on]) => on === (other === input)));
    if (!clean || clock.now() > end) continue;
    const real = runTrial(circuit, clean.set, follow(circuit, 1.5), { budget: budgetOf(circuit), end, bounce: true });
    const minds = [...clean.boards].some(([id, { use, said }]) => { const other = real.boards.get(id)!; return use.pins.some((pin, n) => pin.output && pin.state !== other.use.pins[n].state && pin.changes < 20) || (said !== other.said && said.length < 200); });
    if (real.finished && minds) findings.push({ id: `code.bounces:${input.part}`, level: "warn", part: input.part, where: "code", text: c("code.bounces", { part: { part: input.part } }) });
  }
  // A converter that keeps cutting out is no mistake in the wiring: what feeds it is too weak.
  const weakFor = findings.find((item) => item.level === "fail")?.id.startsWith("dropsOut:") ? findings.find((item) => item.level === "fail")!.part! : null;
  // A button that shorts the supply is a mistake in the wiring. What gives way under the short comes of that.
  // Z17-31: so are two switches in a row from plus to minus, where it is closing both at once that shorts it.
  const known = wiring.some((item) => /^(shortBy|shortPair|outShort):/.test(item.id)) ? c("work.mistake") : broken.length ? c("work.breaks", { part: { part: broken[0].part! } }) : out.length ? c("work.gaveOut", { part: { part: out[0].part! } }) : findings.find((item) => item.level === "fail")?.id.startsWith("slips") ? c("work.slips", { part: { part: findings.find((item) => item.level === "fail")!.part! } }) : weakFor ? ((feeder) => (feeder ? c("work.breaks", { part: { part: feeder } }) : c("work.starved", { part: { part: weakFor } })))(feederOf(graph, weakFor, feedPin(graph, circuit.parts.find((part) => part.id === weakFor)!))) : c(findings.find((item) => item.level === "fail")?.where === "code" ? "work.codeMistake" : "work.mistake");
  // Where the equations had no answer, nothing that the run showed counts: a circuit that never started has every part "getting no voltage".
  // What is left is what the wires alone show, and a part that broke before that. Without either, it is the app that could not follow it.
  if (runs.some((run) => run.stuck)) {
    const sure = [...broken, ...wiring.filter((item) => item.level === "fail")];
    return sure.length ? report("fail", c(broken.length ? "work.breaks" : "work.mistake", broken.length ? { part: { part: broken[0].part! } } : {}), sure, { notes: [...notes, c("run.stuck")] }) : report("unknown", c("run.stuck"), [], { notes });
  }
  // Switched on and off as fast as the chip can: that is more than can be followed for long, and no more than that is needed to see what is wrong.
  const waitless = runs.some((run) => !run.finished) ? noWait(graph, code) : [];
  if (waitless.length) return report("fail", c("work.noWait"), [...waitless, ...findings.filter((item) => item.level === "fail" && !reasons.includes(item))], { notes });
  if (runs.some((run) => !run.finished) || (idle.length > 0 && runs.some((run) => run.cut) && ![...past, ...out, ...wiring].some((item) => item.level === "fail"))) return findings.some((item) => item.level === "fail" && !reasons.includes(item)) ? report("fail", known, findings, { notes }) : report("unknown", c("note.unsettled"), findings.filter((item) => !reasons.includes(item)), { notes });
  if (waiting) return report("unknown", c("work.waiting", { part: { part: idle[0].part.id } }), findings, { notes });
  // It ran out of time before the code got that far. That says nothing about whether it works.
  if (idle.length && !findings.some((item) => item.level === "fail")) return report("unknown", radio.length ? c("air.partly") : c("code.unseen", { part: { part: idle[0].part.id } }), findings, { notes, ...(radio.length ? { blame: "design" as const } : {}) });
  // One that moves, only never to where it is told, is not one that does nothing.
  const short = idle.length > 0 && reasons.some((item) => item.part === idle[0].part.id && /^(givesWay|code\.tooFast):/.test(item.id));
  // Nor is one that went dark because its supply gave way under it: what is too much for the supply is what there is to say.
  const drop = idle.length > 0 ? reasons.find((item) => item.id.startsWith("dropsOut:")) : undefined;
  const dropped = drop && circuit.parts.find((part) => part.id === drop.part);
  const sank = dropped ? broken.find((item) => GIVES.test(item.id.split(":")[2] ?? "") && gaveWay(circuit, runs).has(item.part ?? ""))?.part ?? feederOf(graph, dropped.id, feedPin(graph, dropped)) : null;
  if (sank) return report("fail", c("work.breaks", { part: { part: sank } }), findings, { notes });
  const [stepped] = idle;
  if (idle.length && !short && findings.find((item) => item.level === "fail")?.id === `slips:${stepped.part.id}`) return report("fail", c("work.slips", { part: { part: stepped.part.id } }), findings, { notes });
  if (idle.length) return report("fail", c(short ? "work.short" : "work.idle", { part: { part: idle[0].part.id }, count: idle.length }), findings, { notes });
  if (findings.some((item) => item.level === "fail")) return report("fail", known, findings, { notes });
  if (findings.some((item) => item.level === "unknown")) return report("unknown", c(radio.some((item) => item.level === "unknown") ? "air.partly" : "work.partly"), findings, { notes, ...(radio.some((item) => item.level === "unknown") ? { blame: "design" as const } : {}) });
  // The board has a light of its own, and messages are something to see as well.
  const own = code.flatMap(({ part, pins, uses }): Finding[] => [...(pins[chipOf(part.kind).led].highFor > BLINK ? [{ id: `ownLight:${part.id}`, level: "ok" as const, part: part.id, text: c("code.ownLight", { board: { part: part.id } }) }] : []), ...(uses.some((use) => use.said) ? [{ id: `speaks:${part.id}`, level: "ok" as const, part: part.id, text: c("code.speaks", { board: { part: part.id } }) }] : [])]).concat(graph.parts.filter(({ part }) => part.kind === "sd" && runs.some((run) => (run.parts.get(part.id)?.most.text ?? 0) > 0)).map(({ part }): Finding => ({ id: `wrote:${part.id}`, level: "ok", part: part.id, text: c("code.wrote", { part: { part: part.id } }) })));
  // All is as it should be, but a sensor is set to what it cannot measure: what the code makes of that is no reading.
  const beyond = findings.find((item) => item.id.startsWith("module.range:"));
  const fine = (words: Msg) => (beyond ? c("work.range", { part: { part: beyond.part! } }) : words);
  if (!list.length && own.length && own.length >= code.length) return report("pass", fine(c("code.runs")), [...findings, ...own], { notes });
  if (!list.length) return report("unknown", c("work.nothingToSee"), findings, { notes, blame: "design" });
  return report("pass", fine(c("work.pass", { count: list.length })), findings, { notes });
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

function testBurn(circuit: Circuit, end: number): TestReport {
  const graph = graphOf(circuit);
  if (!supplies(graph).length) return report("unknown", c("work.noPower"), checkWiring(circuit, graph), { blame: "design" });
  const missing = noProgram(circuit);
  if (missing) return missing;
  // With nothing to hold still, the worst case is the same thing for longer. Following a program twice would only take time.
  const once = hasCode(circuit) && !circuit.parts.some((part) => part.options.jam !== undefined);
  const asBuilt = once ? [] : trials(circuit, end);
  followRest(circuit, asBuilt, Math.min(end, clock.now() + 7000));
  if (!hasCode(circuit) && asBuilt.every((run) => run.finished)) asBuilt.push(...trials(circuit, end, 1.5, undefined, { sets: between(circuit) }));
  const worst = trials(worstCase(circuit), end, 12);
  followRest(worstCase(circuit), worst, Math.min(end, clock.now() + 7000), allWork(graph), !once);
  const runs = [...asBuilt, ...worst];
  const jam = circuit.tests.burn.jam && circuit.parts.some((part) => part.options.jam !== undefined);
  // The regulator of a board that gets too hot switches itself off until it has cooled: with a motor held still that is what should happen, as with a fuse.
  // Only where it comes to that with everything moving freely is it a mistake.
  const sure = jam && !circuit.parts.some((part) => part.options.jam === "yes") ? new Set(pastLimits(circuit, asBuilt).filter((item) => item.level === "fail").map((item) => item.part)) : null;
  const spared = (item: Finding) => sure !== null && item.level === "fail" && /\.(fiveHot|regulator)$/.test(item.text.key) && !sure.has(item.part);
  const limits = pastLimits(circuit, runs, 0.5);
  const held = new Set(limits.filter(spared).map((item) => item.part));
  const all = held.size ? [...limits.map((item): Finding => (spared(item) ? { ...item, level: "warn" } : item)), ...pastLimits(circuit, runs, 0.5, false, false).filter((item) => held.has(item.part) && !limits.some((other) => other.id === item.id))].sort((a, b) => (b.used ?? 0) - (a.used ?? 0)) : limits;
  const hot = circuit.parts.flatMap((part): Finding[] => {
    const temp = Math.max(...runs.map((run) => run.parts.get(part.id)?.hot ?? 0));
    return temp > TOUCH && !all.some((item) => item.part === part.id && item.level === "fail") ? [{ id: `touch:${part.id}`, level: "warn", part: part.id, text: c("burn.touch", { part: { part: part.id }, now: amount(temp, "°C") }) }] : [];
  });
  // A program that gives a motor its rest gives it that held still as well, but held still it takes far more. That takes many minutes, and somebody may see it: said, not failed.
  const slow = circuit.parts.flatMap((part): Finding[] => {
    const seen = worst.map((run) => run.parts.get(part.id)).filter((item) => item?.slowly !== undefined).sort((a, b) => b!.slowly! - a!.slowly!)[0];
    return seen && (seen.slowly! - 25) / (seen.hotMax - 25) > HEAT_SURE && !all.some((item) => item.part === part.id && item.level === "fail")
      ? [{ id: `heldHot:${part.id}`, level: "warn", part: part.id, text: c("burn.heldHot", { part: { part: part.id }, now: amount(seen.slowly!, "°C"), max: amount(seen.hotMax, "°C") }) }] : [];
  });
  const coils = checkWiring(circuit, graph).filter((item) => /^(short|outShort|fight|noFlyback|noGuard|noMinus|noGround|regTurned|fetTurned|endsTurned|diodeTurned)/.test(item.id) || looseMinus(graph, item));
  // With a motor held still, a fuse that goes is a fuse that did its job.
  const out = gaveOut(circuit, circuit.parts.some((part) => part.options.jam === "yes") ? [] : jam ? asBuilt : runs);
  const saved = gaveOut(circuit, runs).filter((item) => !out.some((other) => other.id === item.id)).map((item): Finding => ({ ...item, id: `saved:${item.part}`, level: "ok", text: c("burn.saved", { part: { part: item.part! } }) }));
  const heavy = runs.flatMap((run) => run.speeding)[0];
  // Wires and the rows of a breadboard have no rating here. Where enough flows for that to matter, it is said.
  const flows = Math.max(0, ...runs.flatMap((run) => [...run.parts.values()].flatMap((seen) => seen.flow.map((amps) => Math.abs(amps)))));
  const notes = [c(jam ? "burn.noteJam" : "burn.note"), ...(heavy ? [c("note.speeding", { part: { part: heavy } })] : []), ...(flows >= WIRE_AMPS ? [c("note.wires", { now: amount(Number(flows.toPrecision(2)), "A") })] : []), ...byHand(graph, boards(circuit, runs))];
  const fails = all.filter((item) => item.level === "fail");
  // A converter that keeps cutting out burns nothing, but what hangs on it was never tried at its full power either. As it is built, not with a motor held still: there cutting out is what should happen.
  const cuts = cutsOut(graph, jam ? asBuilt : runs, true).map((item): Finding => ({ ...item, level: "warn" }));
  const findings = [...coils.filter((item) => item.level === "fail"), ...fails, ...out, ...unknownParts(graph), ...coils.filter((item) => item.level === "warn"), ...all.filter((item) => item.level === "warn"), ...cuts, ...slow, ...hot, ...saved, ...all.filter((item) => item.level === "ok").slice(0, 3)];
  if (findings.some((item) => item.level === "fail")) return report("fail", coils.some((item) => item.id.startsWith("outShort:")) ? c("work.mistake") : fails.length ? c("burn.fail", { part: { part: fails[0].part! } }) : out.length ? c("work.gaveOut", { part: { part: out[0].part! } }) : c("work.mistake"), findings, { notes });
  if (runs.some((run) => !run.finished)) return report("unknown", c(runs.some((run) => run.stuck) ? "run.stuck" : "note.unsettled"), findings, { notes });
  if (findings.some((item) => item.level === "unknown")) return report("unknown", c("burn.partly"), findings, { notes });
  const top = pastLimits(circuit, runs, 0).find((item) => !held.has(item.part) || !spared(item));
  if (cuts.length) return report("pass", c(/^(buck|boost)$/.test(circuit.parts.find((part) => part.id === cuts[0].part)?.kind ?? "") ? "burn.passCuts" : "burn.passCut", { part: { part: cuts[0].part! } }), findings, { notes });
  return report("pass", top ? c("burn.pass", { part: { part: top.part! }, used: amount(Math.round(top.used! * 100), "%") }) : c("burn.passEasy"), findings, { notes });
}

/** Ampere-hours in a full one, at the amps it is asked for. Hard work gets less out of a battery. */
export function capacity(part: CircuitPart, drawn: number): number {
  if (part.kind === "aa") return 2.8 / (1 + drawn / 0.35);
  if (part.kind === "nine") return 0.6 / (1 + drawn / 0.12);
  if (part.kind === "coin") return 0.225 / (1 + drawn / 0.005);
  return part.values.ah * 0.95;
}

/** About what a row of a breadboard and a thin jumper wire carry, in amps (from memory of what their makers print: 1 A to 2 A). */
const WIRE_AMPS = 1;
/** How far from each end a knob is turned for the look at its whole travel, in percent, and how many volts its middle leg has to move for that to count. */
const [KNOB_END, KNOB_MOVES] = [2, 0.1];
/**
 * A hand turns a knob from one end to the other, so each one is tried near both ends with everything else as it was in the run where most happened.
 * - The middle leg has to move against at least one of its ends, or turning it changes nothing: it sits on a supply, or only two legs are joined
 *   and nothing draws current through them.
 * - Where a program reads it, something that the program does has to differ between the two ends.
 * - What is pushed past its limit only at an end is said too: a knob as the only thing in the way of a light is a short at one end.
 */
/** Whether every other part showed and did the same in two runs: what a screen shows, what a card holds, how fast a motor turns. */
const same = (a: Trial, b: Trial, but: string) => [...a.parts].every(([id, one]) => {
  const two = b.parts.get(id);
  return id === but || a.boards.has(id) || !two || (one.shown === two.shown && Object.keys(one.most).every((key) => Math.abs(one.most[key] - (two.most[key] ?? 0)) <= 0.02 * Math.max(1, Math.abs(one.most[key]), Math.abs(two.most[key] ?? 0))));
});
function knobs(circuit: Circuit, graph: Graph, runs: Trial[], code: Board[], past: Finding[], end: number): Finding[] {
  const found: Finding[] = [];
  const base = runs.filter((run) => run.finished).reduce<Trial | undefined>((a, b) => (!a || b.breaks.length < a.breaks.length ? b : a), undefined);
  if (!base || runs.some((run) => !run.finished)) return found;
  for (const { part, pins } of graph.parts.filter(({ def, part: one, pins: legs }) => def.kind === "knob" && legs.some((leg) => graph.netOf(one.id, leg.id) !== undefined)).slice(0, 3)) {
    if (clock.now() > end - 500) break;
    const turned = [KNOB_END, 100 - KNOB_END].map((turn) => { const next = { ...circuit, parts: circuit.parts.map((one) => (one.id === part.id ? { ...one, values: { ...one.values, turn } } : one)) }; return [next, runTrial(next, base.set, follow(circuit, 1.5), { budget: budgetOf(circuit), end })] as const; });
    if (turned.some(([, run]) => !run.finished)) continue;
    const [a, b] = turned.map(([, run]) => run.parts.get(part.id)!);
    const moves = ["wiperA", "wiperB"].some((key) => Math.abs(a.most[key] - b.most[key]) > KNOB_MOVES || Math.abs(a.least[key] - b.least[key]) > KNOB_MOVES);
    // Where it should go: the pin that the code reads a voltage on, and of those the one a leg is on already; without code, a signal pin of a board that a leg is on.
    const nets = new Set(pins.map((leg) => graph.netOf(part.id, leg.id)).filter((net) => net !== undefined));
    const reads = code.flatMap(({ part: board, uses }) => uses[0].pins.flatMap((_, n) => (uses.some((use) => use.pins[n].analogLine) ? [`${board.id}.${pinId(board.kind, n)}`] : [])));
    const on = (ref: string) => { const net = graph.netOf(ref.split(".")[0], ref.split(".")[1]); return net !== undefined && nets.has(net); };
    const free = (ref: string) => graph.netOf(ref.split(".")[0], ref.split(".")[1]) === undefined;
    const held = graph.parts.flatMap(({ part: board, def, pins: all }) => (def.group === "board" ? all.filter((leg) => (leg.role === "both" || leg.role === "in") && on(`${board.id}.${leg.id}`)).map((leg) => `${board.id}.${leg.id}`) : []));
    const goes = reads.find(on) ?? reads.find(free) ?? (code.length ? reads[0] : held[0]);
    if (!moves) found.push({ id: `knobDead:${part.id}`, level: "fail", part: part.id, text: c("work.knobDead", { part: { part: part.id } }), ...(goes ? { goes: [goes] } : {}) });
    else if (reads.some(on) && turned[0][1].boards.size > 0 && [...turned[0][1].boards].every(([id, one]) => { const two = turned[1][1].boards.get(id)!; return one.said === two.said && one.use.pins.every((pin, n) => { const other = two.use.pins[n]; return Math.abs(pin.highFor - other.highFor) < 0.05 && Math.abs(pin.changes - other.changes) < 2 + pin.changes * 0.05 && pin.pwmMost === other.pwmMost && pin.pwmLeast === other.pwmLeast; }); }) && same(turned[0][1], turned[1][1], part.id)) found.push({ id: `noEffect:${part.id}`, level: "warn", part: part.id, text: c("work.noEffect", { part: { part: part.id } }) });
    // Only what the ends add to what is wrong already.
    const worse = turned.flatMap(([next, run]) => pastLimits(next, [run])).find((item) => item.level === "fail" && !past.some((other) => other.id === item.id));
    if (worse) found.push({ id: `knobEnd:${part.id}`, level: "warn", part: part.id, text: c("work.knobEnd", { part: { part: part.id }, what: worse.text }) });
  }
  return found;
}

const CHARGES = [100, 80, 60, 40, 20, 10, 5];
/** No battery keeps longer than this on a shelf, whatever is drawn from it: ten years (what makers print on alkaline and lithium cells; from memory). */
const SHELF_HOURS = 87600;
/** Less than this out of all the batteries together, with a board on its cable, is the cable feeding the circuit. */
const CABLE_FEEDS = 1e-5;
function testBattery(asked: Circuit, end: number): TestReport {
  const cells = asked.parts.filter(isBattery);
  if (!cells.length) return report("unknown", c("battery.none"), [], { blame: "design" });
  const missing = noProgram(asked);
  if (missing) return missing;
  // The question is how long the batteries last, so the cable of every board is pulled out for it: with it in, the cable feeds the board and
  // the batteries last as long as they keep on a shelf. A board that the batteries do not reach stays on its cable, and only the rest is counted.
  const cabled = asked.parts.filter((part) => BOARDS[part.kind] && part.options.usb === "yes").map((part) => part.id);
  const pull = (ids: string[]): Circuit => ({ ...asked, parts: asked.parts.map((part) => (ids.includes(part.id) ? { ...part, options: { ...part.options, usb: "no" } } : part)) });
  let pulled: string[] = [];
  if (cabled.length && !asked.tests.battery.usb) {
    const dark = trials(pull(cabled), end, follow(asked, 1.5));
    if (dark.some((run) => !run.finished)) return report("unknown", c(dark.some((run) => run.stuck) ? "run.stuck" : "note.unsettled"), []);
    pulled = cabled.filter((id) => dark.some((run) => (run.parts.get(id)?.most.on ?? 0) > 0));
  }
  const kept = cabled.filter((id) => !pulled.includes(id));
  const circuit = pulled.length ? pull(pulled) : asked;
  const plug: Msg[] = [...(pulled.length ? [c("battery.plugOut", { part: { part: pulled[0] } })] : []), ...(kept.length && !asked.tests.battery.usb ? [c("battery.plugIn", { part: { part: kept[0] } })] : [])];
  const graph = graphOf(circuit);
  const list = outputs(graph);
  // Starts from the charge each battery is set to, and empties them together.
  const at = (left: number) => ({ ...circuit, parts: circuit.parts.map((part) => (isBattery(part) ? { ...part, values: { ...part.values, charge: part.values.charge * left } } : part)) });
  let seconds = follow(circuit, 1.5);
  const total = (run: Trial) => cells.reduce((sum, part) => sum + Math.max(0, run.drawn.get(part.id) ?? 0), 0);
  // What switches on now and then only shows in a whole round of the program.
  const rounds: Asked | undefined = hasCode(circuit) ? { ms: 3000, done: allWork(graph) } : undefined;
  let first = trials(at(1), end, 1.5, undefined, { rounds });
  if (isSlow(circuit) && list.length && first.every((run) => run.finished && !list.some(({ part }) => acts(part, run.parts.get(part.id)!)))) {
    seconds = PATIENCE;
    first = trials(at(1), end, seconds, 8000, { rounds });
  }
  if (first.some((run) => !run.finished)) return report("unknown", c(first.some((run) => run.stuck) ? "run.stuck" : "note.unsettled"), []);
  if (first.some((run) => run.cut)) seconds = Math.min(seconds, ...first.map((run) => run.reached));
  const busy = first.reduce((a, b) => (total(b) > total(a) ? b : a));
  // What happens now and then counts for what it takes on average. Where no whole round could be followed, any number would be a guess.
  const blind = busy.round === null && !busy.air && !busy.breaks.length && ![...busy.boards.values()].some(({ use }) => use.dips || use.restarts || use.bites);
  if (blind) return report("unknown", c("battery.noRound"), [], { blame: "limit", notes: plug });
  const rest = first.find((run) => run.set.every(([input, on]) => !input.person || !on)) ?? first[0];
  // The one that runs out first.
  const pace = (part: CircuitPart) => {
    const drawn = Math.max(1e-7, busy.drawn.get(part.id) ?? 0);
    return drawn / (capacity(part, drawn) * Math.max(1e-6, part.values.charge));
  };
  const main = cells.reduce((a, b) => (pace(b) > pace(a) ? b : a));
  const start = main.values.charge;
  const doing = list.filter(({ part }) => acts(part, busy.parts.get(part.id)!));
  if (list.length && !doing.length) {
    // Too empty to run it is another matter than a circuit that never works.
    const fresh = { ...circuit, parts: circuit.parts.map((part) => (isBattery(part) ? { ...part, values: { ...part.values, charge: 100 } } : part)) };
    if (cells.some((part) => part.values.charge < 100) && trials(fresh, end, seconds).some((run) => list.some(({ part }) => acts(part, run.parts.get(part.id)!)))) return report("fail", c("battery.never"), []);
    return report("unknown", c("battery.idle"), [], { blame: "design" });
  }
  // With a cable in and next to nothing out of the batteries, or current going into them, it is the cable that feeds it. That is no battery life.
  const charged = cells.find((part) => (busy.drawn.get(part.id) ?? 0) < -0.001);
  if (kept.length && (total(busy) < CABLE_FEEDS || charged)) return report("unknown", c(charged ? "battery.usbCharges" : "battery.usbFeeds", { part: { part: kept[0] }, ...(charged ? { cells: { part: charged.id } } : {}) }), [], { blame: "design", notes: plug });
  if (busy.breaks.length) return report("fail", c("work.breaks", { part: { part: busy.breaks[0].part } }), pastLimits(circuit, [busy]));
  // A converter that keeps cutting out draws little, which would look like a long life. It is a circuit that does not work.
  const cut = cutsOut(graph, first)[0];
  if (cut) return report("fail", c("work.breaks", { part: { part: feederOf(graph, cut.part!, "in") ?? cut.part! } }), [cut]);

  let hours = 0;
  let stopped = 0;
  const levels = start > 0 ? [start, ...CHARGES.filter((charge) => charge < start)] : [];
  const tried = new Map<number, Trial>(levels.length ? [[0, busy]] : []);
  const ask = (k: number) => tried.get(k) ?? tried.set(k, runTrial(at(levels[k] / start), busy.set, seconds, { budget: budgetOf(circuit), end, rounds })).get(k)!;
  // Barely drawing anything any more means it has stopped, even if it twitched at the start.
  const over = (now: Trial, k: number) => now.finished && (total(now) < 0.15 * total(busy) || !doing.every(({ part }) => acts(part, now.parts.get(part.id)!)) || cells.some((part) => now.parts.get(part.id)!.most.tripped) || (k > 0 && cutsOut(graph, [now]).length > 0));
  // A long round takes a while to follow. Then it is looked up where it stops, and a few levels in between say what it draws at the others.
  const long = (busy.round?.seconds ?? 0) > 2.5;
  if (long) {
    let [works, stops] = [0, levels.length];
    for (let k = levels.length - 1; k > works; k = Math.floor((works + stops) / 2)) { const now = ask(k); if (!now.finished) break; if (over(now, k)) stops = k; else works = k; if (stops - works <= 1) break; }
    if (works > 2) ask(works >> 1);
  }
  for (let k = 0; k < levels.length; k += 1) {
    const from = levels[k];
    const to = levels[k + 1] ?? 0;
    // Z17-27: only a try that ran to its end says what is drawn. One that ran out of time drew nothing as far as it got, and
    // taking that for the truth would make the battery last a hundred times too long. Where none above this level finished,
    // what the nearest one below it drew stands in, which is the most it draws and so the short answer of the two.
    const known = [...tried.keys()].filter((n) => tried.get(n)!.finished).sort((a, b) => a - b);
    const low = known.filter((n) => n <= k).pop();
    const [before, after] = [low, known.find((n) => n >= k) ?? low];
    const now = long && before !== undefined && after !== undefined && !over(tried.get(after)!, after) ? null : ask(k);
    if (now && !now.finished) return report("unknown", c(now.stuck ? "run.stuck" : "note.unsettled"), []);
    if (now && over(now, k)) {
      stopped = from;
      break;
    }
    const amps = (n: number) => tried.get(n)!.drawn.get(main.id) ?? 0;
    const drawn = Math.max(1e-7, now ? now.drawn.get(main.id) ?? 0 : before === after ? amps(before!) : amps(before!) + ((amps(after!) - amps(before!)) * (levels[before!] - from)) / (levels[before!] - levels[after!]));
    hours += ((from - to) / 100) * (capacity(main, drawn) / drawn);
  }
  const drawn = busy.drawn.get(main.id) ?? 0;
  // A round that takes as long as a good part of that is not a matter of averages: with the work first, it may be flat before the rest begins.
  const turns = busy.round && hours > 0 && drawn > 1e-9 ? inOrder(busy.round.steps(main.id), (amps) => (amps > 1e-9 ? amps / capacity(main, amps) : 0), (hours * drawn) / capacity(main, drawn)) : null;
  if (turns !== null) hours = turns;
  const idle = Math.max(0, rest.drawn.get(main.id) ?? 0);
  const always = rest === busy || idle > 0.9 * (busy.drawn.get(main.id) ?? 0);
  const perDay = Math.max(0.01, Math.min(24, circuit.tests.battery.hoursPerDay));
  const full = Math.max(1e-9, (capacity(main, idle) * start) / 100);
  // Each day uses part of it at work and part of it at rest.
  const share = perDay / hours + (idle > 1e-6 ? ((24 - perDay) * idle) / full : 0);
  const days = always ? hours / 24 : 1 / share;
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
  // Code that puts its board to sleep: the board is counted as awake all the time here, so a real one lasts longer than what is shown.
  for (const { part, uses } of boards(circuit, first)) {
    const python = chipOf(part.kind).lang === "python";
    if (!uses.some((use) => use.sleeps) && !(python ? /\b(lightsleep|deepsleep)\s*\(/ : /\b(sleep_mode|sleep_cpu|sleep_enable|esp_deep_sleep\w*|esp_light_sleep\w*)\s*\(|\bLowPower\s*\./).test(codeOnly(part.code ?? "", python))) continue;
    const own = BOARDS[part.kind]?.own ?? 0;
    findings.push({ id: `sleepNot:${part.id}`, level: "warn", part: part.id, where: "code", text: c(part.kind === "pico" ? "battery.sleepNotPico" : "battery.sleepNot", { part: { part: part.id }, now: amount(own, "A") }) });
  }
  const unseen = busy.round !== undefined && !busy.air ? list.filter(({ part }) => !first.some((run) => acts(part, run.parts.get(part.id)!))) : [];
  /**
   * Z17-22: work that is done once when the program starts, such as a valve pulled open in `setup()`, is not in the round that
   * the hours come from, and nothing used to be said of it. The hours are right for a thing left running, and that once is named.
   */
  const started = busy.round === undefined || busy.air ? [] : list.flatMap(({ part }) => {
    if (unseen.some((item) => item.part.id === part.id)) return [];
    const seconds = busy.round!.onlyAtStart(part.id);
    return seconds > 0 ? [{ part, seconds }] : [];
  });
  const notes = [c("battery.note"), ...started.slice(0, 3).map(({ part, seconds }) => c("battery.onceOnly", { part: { part: part.id }, time: amount(seconds, "s") })), ...(busy.round && busy.round.seconds > 1 ? [busy.round.loops !== undefined ? c("battery.roundsSettled", { time: amount(busy.round.seconds, "s"), n: busy.round.loops }) : c(turns !== null ? "battery.roundLong" : "battery.round", { time: amount(busy.round.seconds, "s") })] : []), ...unseen.slice(0, 3).map(({ part }) => c("battery.unseen", { part: { part: part.id } })), ...plug, ...byHand(graph, boards(circuit, first))];
  if (hours <= 0) return report("fail", c("battery.never"), findings, { notes });
  // Nothing worth the name is drawn: what ends such a battery is its own age.
  if (hours > SHELF_HOURS) return report("pass", c("battery.shelf", { now: amount(drawn, "A") }), findings, { notes, numbers: numbers.slice(0, 2) });
  return report("pass", c(always ? "battery.passAlways" : "battery.pass", { hours: amount(hours, "h"), days: Number(days.toPrecision(2)) }), findings, { notes, numbers });
}

const varied = (circuit: Circuit, end: number) => {
  const list = outputs(graphOf(circuit)).map(({ part }) => part.id);
  return testVary(circuit, end, {
    work: (real, until) => testWork(real, until, false),
    look: (real, until) => trials(real, until),
    fine: (real, runs) => list.every((id) => { const part = real.parts.find((item) => item.id === id)!; return runs.some((run) => acts(part, run.parts.get(id)!)); }) && !gaveOut(real, runs).length && !pastLimits(real, runs).some((item) => item.level === "fail"),
  });
};

/** Answers within about ten seconds, or says that it could not. A test that is not patient gives up on slow or troublesome circuits sooner. */
export function runTest(circuit: Circuit, id: TestId, end = clock.now() + (hasCode(circuit) ? 30000 : 10000), patient = true): TestReport {
  try {
    if (id === "vary") return varied(circuit, end);
    if (id !== "work") return id === "burn" ? testBurn(circuit, end) : testBattery(circuit, end);
    looking = null;
    ranCode = [];
    const worked = testWork(circuit, end, patient);
    const look = looking as (() => Look) | null;
    const told = patient && ranCode.length ? changedPlaces(circuit, worked, ranCode, (next, until) => testWork(next, until, false), end) : worked;
    if (look) looks.set(told, look());
    return told;
  } catch (error) {
    console.error("Circuit test failed", error);
    return { verdict: "unknown", blame: "fault", headline: c("fault"), findings: [], notes: [], numbers: [] };
  }
}
