import { chipOf } from "../code/boards";
import { partDef } from "./catalog";
import { partnerOf } from "./check";
import { fits } from "./clean";
import { makePart, newId } from "./doc";
import { graphOf, runsCode, type Graph, supplies } from "./graph";
import { freeSpot } from "./layout";
import { runTest } from "./tests";
import { amount, msg, type Circuit, type CircuitPart, type Finding, type Msg, type Ref, type TestId, type TestReport } from "./types";

export interface Fix {
  id: string;
  /** The finding it takes care of. */
  finding: string;
  text: Msg;
  circuit: Circuit;
}

const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
/** The next value up that shops sell. */
export function standard(ohms: number): number {
  const decade = 10 ** Math.floor(Math.log10(Math.max(0.1, ohms)));
  const found = [...E12, 10].find((step) => step * decade >= ohms * 0.999)!;
  return Number((found * decade).toPrecision(3));
}

const text = (key: string, vars?: Msg["vars"]) => msg(`circuit.fix.${key}`, vars);
type Draft = [key: string, vars: Msg["vars"], circuit: Circuit];

const setPart = (circuit: Circuit, id: string, values: Record<string, number>, options: Record<string, string> = {}, kind?: string): Circuit => ({
  ...circuit,
  parts: circuit.parts.map((part) => (part.id !== id ? part : kind ? makePart(kind, circuit.own, { ...part, kind, values: { ...values }, options: { ...options } }) : { ...part, values: { ...part.values, ...values }, options: { ...part.options, ...options } })),
});
const join = (circuit: Circuit, a: string, b: string): Circuit => ({ ...circuit, wires: [...circuit.wires, { id: newId(), a, b }] });
function add(circuit: Circuit, kind: string, near: string, more: Partial<CircuitPart> = {}): [Circuit, CircuitPart] {
  const beside = circuit.parts.find((part) => part.id === near);
  const part = makePart(kind, circuit.own, more);
  part.at = freeSpot(circuit, part, beside ? [beside.at[0], beside.at[1] - 4] : [0, 0]);
  return [{ ...circuit, parts: [...circuit.parts, part] }, part];
}
/** Puts a two-pin part between a pin and everything that was joined to it. */
function inSeries(circuit: Circuit, ref: string, kind: string, more: Partial<CircuitPart>): Circuit {
  const [next, part] = add(circuit, kind, ref.split(".")[0], more);
  const move = (pin: string) => (pin === ref ? `${part.id}.1` : pin);
  return join({ ...next, wires: next.wires.map((wire) => ({ ...wire, a: move(wire.a), b: move(wire.b) })) }, `${part.id}.2`, ref);
}
function swap(circuit: Circuit, id: string, a: string, b: string): Circuit {
  const move = (pin: string) => (pin === `${id}.${a}` ? `${id}.${b}` : pin === `${id}.${b}` ? `${id}.${a}` : pin);
  return { ...circuit, wires: circuit.wires.map((wire) => ({ ...wire, a: move(wire.a), b: move(wire.b) })) };
}

/** One pin for each group of joined pins: the one whose name says most. */
const clearest = (graph: Graph) => graph.nets.map((nodes) => nodes.find((node) => node.pin.role !== "end") ?? nodes[0]).filter(Boolean).map((node) => `${node.part.id}.${node.pin.id}`);

/** Which single wire is missing, when no pin is left loose to show it. */
function missing(circuit: Circuit, finding: string, end: number, each: number): Fix | null {
  const graph = graphOf(circuit);
  const pins = clearest(graph);
  // Two groups with one part between them are kept apart on purpose.
  // A wire past a switch or a transistor makes the rest run, but takes the switch out of use.
  const bridged = (a: string, b: string) => { const [one, two] = [a, b].map((ref) => graph.netOf(ref.split(".")[0], ref.split(".")[1])); return one !== two && graph.parts.some(({ part, def, pins: own }) => { const on = own.filter((pin) => pin.role === "end" && [one, two].includes(graph.netOf(part.id, pin.id))); return (own.length === 2 && own.every((pin) => [one, two].includes(graph.netOf(part.id, pin.id)))) || (def.group === "switch" && new Set(on.map((pin) => graph.netOf(part.id, pin.id))).size > 1); }); };
  // A knob at the end of its way can hold everything off. That is no missing wire.
  if (!/^(limit|broke):/.test(finding)) for (const warns of [false, true]) for (const knob of circuit.parts) if (knob.values.turn !== undefined) for (const turn of [50, 100, 0]) if (turn !== knob.values.turn && Date.now() < end) {
    const next = setPart(circuit, knob.id, { turn });
    const after = runTest(next, "work", Math.min(end, Date.now() + each), false);
    if (after.verdict === "pass" && (warns || !after.findings.some((item) => item.level === "warn"))) return { id: `${finding}/turnTo`, finding, text: text("turnTo", { part: { part: knob.id }, now: amount(turn, "%") }), circuit: next };
  }
  // Something here wants power or a signal, and nothing here gives it: the likeliest places for a missing wire.
  const roles = graph.nets.map((nodes) => new Set(nodes.map((node) => node.pin.role)));
  const wants = roles.map((has) => (has.has("plus") || has.has("in") ? !has.has("give") && !has.has("out") : false) || (has.has("minus") && has.size === 1));
  const pairs = pins.flatMap((_, i) => pins.slice(i + 1).map((__, k) => [i, i + 1 + k] as const));
  // Two batteries whose minus sides are not joined are the likeliest of all.
  const minus = graph.nets.map((nodes) => nodes.some((node) => node.pin.role === "minus" && (node.def.group === "power" || node.def.group === "board")));
  // A wire that holds a transistor on or off for good makes the rest run, but then nothing switches it.
  const base = graph.nets.map((nodes) => nodes.some((node) => node.def.group === "switch" && node.pin.role === "in"));
  const signal = roles.map((has, net) => has.has("out") || has.has("pull") || graph.nets[net].some((node) => node.mode === "drive"));
  const rank = ([i, k]: readonly [number, number]) => (minus[i] && minus[k] ? -1 : wants[i] !== wants[k] ? 0 : wants[i] ? 1 : 2) + (roles[i].has("give") || roles[k].has("give") ? 0 : 0.5);
  for (const [i, k] of pairs.sort((a, b) => rank(a) - rank(b))) {
    if (Date.now() > end) return null;
    if (bridged(pins[i], pins[k]) || (base[i] && !signal[k]) || (base[k] && !signal[i])) continue;
    const next = join(circuit, pins[i], pins[k]);
    if (!fits(next)) return null;
    const after = runTest(next, "work", Math.min(end, Date.now() + each), false);
    if (after.verdict !== "pass" || after.findings.some((item) => item.level === "warn")) continue;
    const [pin, to] = [pins[i], pins[k]].map((ref) => ({ part: ref.split(".")[0], pin: ref.split(".")[1] }));
    return { id: `${finding}/joinPin`, finding, text: text("joinPin", { pin, to }), circuit: next };
  }
  return null;
}

/** Things that might help with one finding. None is offered before it has been tried. */
function drafts(circuit: Circuit, finding: Finding): Draft[] {
  const graph = graphOf(circuit);
  const part = circuit.parts.find((item) => item.id === finding.part);
  const def = part && partDef(part.kind, circuit.own);
  const [what] = finding.id.split(":");
  const reason = finding.id.split(":")[2];
  const list: Draft[] = [];
  const say = (key: string, vars: Msg["vars"], next: Circuit) => list.push([key, vars, next]);
  const me: Record<string, Ref> = part ? { part: { part: part.id } } : {};
  const sources = supplies(graph);
  const plusRef = (() => { const from = sources.find((item) => item.plus !== undefined); return from ? `${from.part.id}.plus` : null; })();
  const minusRef = sources.length ? `${sources[0].part.id}.${partDef(sources[0].part.kind)!.minus}` : null;
  const overloaded = what === "limit" || what === "broke" || what === "burnt";

  const stronger = () => {
    for (const { part: from } of sources) {
      if (from.kind === "usb" && from.options.most !== "3") say("usb", { amps: amount(3, "A") }, setPart(circuit, from.id, {}, { most: "3" }));
      if (from.kind === "coin") say("replaceSupply", { part: { part: from.id }, kind: msg("circuit.part.aa") }, setPart(circuit, from.id, {}, { cells: "2" }, "aa"));
      if (from.kind === "nine") say("replaceSupply", { part: { part: from.id }, kind: msg("circuit.part.aa") }, setPart(circuit, from.id, {}, { cells: "6" }, "aa"));
      if (from.kind === "bench" && from.values.most < 5) say("benchAmps", { part: { part: from.id }, now: amount(Math.min(10, from.values.most * 4), "A") }, setPart(circuit, from.id, { most: Math.min(10, from.values.most * 4) }));
      if (from.kind === "lithium") say("lithiumAmps", { part: { part: from.id }, now: amount(from.values.most * 3, "A") }, setPart(circuit, from.id, { most: from.values.most * 3 }));
      if ((from.values.charge ?? 100) < 60) say("fresh", { part: { part: from.id } }, setPart(circuit, from.id, { charge: 100 }));
    }
  };
  const higher = () => {
    for (const { part: from } of sources) {
      if (from.kind === "aa") for (const cells of ["4", "6", "8"]) if (Number(cells) > Number(from.options.cells)) say("moreCells", { part: { part: from.id }, count: Number(cells) }, setPart(circuit, from.id, {}, { cells }));
      if (from.kind === "bench") for (const volts of [5, 6, 9, 12]) if (volts > from.values.volts) say("benchVolts", { part: { part: from.id }, now: amount(volts, "V") }, setPart(circuit, from.id, { volts }));
    }
  };

  if (def && part) {
    if ((def.kind === "led" || def.kind === "rgb") && overloaded) {
      // Is there already a resistor in this path, only too small?
      const beside = ["a", "k"].map((pin) => graph.netOf(part.id, pin)).flatMap((net) => (net === undefined || graph.nets[net].length !== 2 ? [] : graph.nets[net])).find((node) => node.def.kind === "resistor");
      for (const times of [1.5, 2.2, 3.3, 5, 10]) if (beside) {
        const ohms = standard(beside.part.values.ohms * times);
        say("biggerResistor", { part: { part: beside.part.id }, ohms: amount(ohms, "Ω") }, setPart(circuit, beside.part.id, { ohms }));
      }
      if (!beside) for (const ohms of [100, 150, 220, 330, 470, 680, 1000, 2200, 4700]) {
        const legs = def.kind === "led" ? ["a"] : ["r", "g", "b"].filter((pin) => graph.netOf(part.id, pin) !== undefined);
        say("addResistor", { ...me, ohms: amount(ohms, "Ω") }, legs.reduce((next, leg) => inSeries(next, `${part.id}.${leg}`, "resistor", { values: { ohms } }), circuit));
      }
    }
    if (what === "backwards" || reason === "backwards" || reason === "backVolts") {
      const [plus, minus] = def.pins(part).some((pin) => pin.id === "a") ? ["a", "k"] : def.kind === "cap" ? ["1", "2"] : [def.pins(part).find((pin) => pin.role === "plus")?.id, def.pins(part).find((pin) => pin.role === "minus")?.id];
      if (plus && minus) say("swap", me, swap(circuit, part.id, plus, minus));
    }
    if (what === "regTurned") say("inOut", me, swap(circuit, part.id, "in", "out"));
    if (what === "fetTurned") say("drainSource", me, swap(circuit, part.id, "d", "s"));
    if (what === "coilSplit" && finding.pin) {
      const first = def.coil!.find(([, b]) => b === finding.pin)![0];
      const goal = partnerOf(graph, graph.netOf(part.id, first)!);
      const other = goal && def.pins(part).find((pin) => pin.role === "end" && graph.netOf(part.id, pin.id) !== undefined && graph.netOf(part.id, pin.id) === graph.netOf(goal.chip, goal.partner));
      if (other) say("swapPins", { ...me, a: { part: part.id, pin: finding.pin }, b: { part: part.id, pin: other.id } }, swap(circuit, part.id, finding.pin, other.id));
    }
    if (what === "diodeTurned") say("swap", me, swap(circuit, part.id, "a", "k"));
    // Only right when nothing is wrong but the fuse itself. The test after it finds out.
    if (what === "fuse" && part.values.rated !== undefined) for (const times of [1.5, 2, 3, 5]) { const rated = Number((part.values.rated * times).toPrecision(2)); if (rated <= 10) say("biggerFuse", { ...me, now: amount(rated, "A") }, setPart(circuit, part.id, { rated })); }
    // A knob in line with something hungry: only more resistance beside it keeps it whole wherever it is turned.
    if (def.kind === "knob" && overloaded) for (const near of new Set(def.pins(part).flatMap((pin) => graph.nets[graph.netOf(part.id, pin.id) ?? -1] ?? []).filter((node) => node.def.kind === "resistor").map((node) => node.part))) for (const times of [2, 3.3, 5, 10]) {
      const ohms = standard(near.values.ohms * times);
      say("biggerResistor", { part: { part: near.id }, ohms: amount(ohms, "Ω") }, setPart(circuit, near.id, { ohms }));
    }
    if (def.kind === "resistor" && overloaded) for (const watts of ["0.5", "1", "5"]) if (Number(watts) > Number(part.options.watts)) say("watts", { ...me, now: amount(Number(watts), "W") }, setPart(circuit, part.id, {}, { watts }));
    if (what === "noFlyback") {
      for (const [a, b] of def.coil ?? []) for (const [k, other] of [[a, b], [b, a]]) {
        const [next, diode] = add(circuit, "schottky", part.id);
        say("addDiode", me, join(join(next, `${diode.id}.k`, `${part.id}.${k}`), `${diode.id}.a`, `${part.id}.${other}`));
      }
    }
    if (what === "noFlybackContact") {
      const [next, diode] = add(circuit, "schottky", part.id);
      for (const [a, b] of def.coil ?? []) say("addDiode", me, join(join(next, `${diode.id}.k`, `${part.id}.${a}`), `${diode.id}.a`, `${part.id}.${b}`));
    }
    if (what === "noCap" && finding.pin) {
      const minus = def.pins(part).find((pin) => pin.role === "minus")!;
      const [next, cap] = add(circuit, "cap", part.id);
      say("addCap", me, join(join(next, `${cap.id}.1`, `${part.id}.${finding.pin}`), `${cap.id}.2`, `${part.id}.${minus.id}`));
    }
    if (what === "floating" && finding.pin && minusRef) {
      const [next, pull] = add(circuit, "resistor", part.id, { values: { ohms: 10000 } });
      const pin = { pin: { part: part.id, pin: finding.pin } };
      // An output that can only pull down needs something to pull against.
      if (!/needsPull(?:Up|Plus|PlusCode)$/.test(finding.text.key)) say("pullDown", pin, join(join(next, `${pull.id}.1`, `${part.id}.${finding.pin}`), `${pull.id}.2`, minusRef));
      // A board's own input goes up to what its chip runs on. More would harm it.
      if (def.group === "board") { if (!finding.text.key.includes("needsPull") || finding.text.key.includes("Plus")) say("pullUpTo", { ...pin, to: { part: part.id, pin: chipOf(part.kind).rail } }, join(join(next, `${pull.id}.1`, `${part.id}.${finding.pin}`), `${pull.id}.2`, `${part.id}.${chipOf(part.kind).rail}`)); }
      else if (plusRef) say("pullUp", pin, join(join(next, `${pull.id}.1`, `${part.id}.${finding.pin}`), `${pull.id}.2`, plusRef));
    }
    if (what === "gateLow") {
      if (part.kind === "nmos") for (const model of ["IRLZ44N", "AO3400A"]) if (part.options.model !== model) say("model", { ...me, model }, setPart(circuit, part.id, {}, { model }));
      if (part.kind === "pmos" && part.options.model !== "AO3401A") say("model", { ...me, model: "AO3401A" }, setPart(circuit, part.id, {}, { model: "AO3401A" }));
      higher();
    }
    if (overloaded && ["npn", "pnp"].includes(part.kind)) {
      const strong = part.kind === "npn" ? "PN2222A" : "PN2907A";
      if (part.options.model !== strong) say("model", { ...me, model: strong }, setPart(circuit, part.id, {}, { model: strong }));
    }
    if (overloaded && part.kind === "nmos" && part.options.model === "2N7000") say("model", { ...me, model: "IRLZ44N" }, setPart(circuit, part.id, {}, { model: "IRLZ44N" }));
    if (def.kind === "asleep" || what === "asleep") {
      const pin = def.pins(part).find((item) => item.id === "stby" || item.id === "sleep");
      const vcc = def.pins(part).find((item) => item.id === "vcc") ? `${part.id}.vcc` : plusRef;
      if (pin && vcc) say("wake", { pin: { part: part.id, pin: pin.id } }, join(circuit, `${part.id}.${pin.id}`, vcc));
    }
    const against = def.values.find((item) => item.key === "against");
    if ((what === "tooHeavy" || what === "slips") && against) for (const less of [0.3 * against.max, 0.5 * part.values.against, 0.1 * against.max].map((force) => Number(force.toPrecision(2)))) {
      if (less > 0 && less < part.values.against) say("lighterTo", { ...me, now: amount(less, against.unit) }, setPart(circuit, part.id, { against: less }));
    }
    if (what === "lowSupply" || what === "headroom" || what === "tooHeavy" || what === "dim" || what === "tooLittle") higher();
    if ((what === "headroom" || overloaded) && def.kind === "reg5") say("buck", me, setPart(circuit, part.id, { volts: 5 }, {}, "buck"));
    if (what === "headroom" && def.kind === "reg5") say("boost", me, setPart(circuit, part.id, { volts: 5 }, {}, "boost"));
    if (reason === "supply" || what === "tripped" || what === "sags" || what === "fuse" || what === "code.dips" || what === "code.lowVolts") stronger();
    if (what === "noGuard") say("guard", me, setPart(circuit, part.id, {}, { guard: "yes" }));
    if (what === "limitZero" || (what === "limit" && def.kind === "driverLimit")) {
      const near = graph.nets[graph.netOf(part.id, "ilim") ?? -1]?.find((node) => node.def.kind === "resistor");
      if (near) for (const ohms of [47000, 68000, 100000, 150000]) say("limitResistor", { part: { part: near.part.id }, ohms: amount(ohms, "Ω"), amps: amount(64000 / ohms, "A") }, setPart(circuit, near.part.id, { ohms }));
      else for (const ohms of [47000, 100000]) {
        const [next, set] = add(circuit, "resistor", part.id, { values: { ohms } });
        say("limitAdd", { ...me, ohms: amount(ohms, "Ω"), amps: amount(64000 / ohms, "A") }, join(join(next, `${set.id}.1`, `${part.id}.ilim`), `${set.id}.2`, `${part.id}.gnd`));
      }
    }
    if (what === "jammed") say("unjam", me, setPart(circuit, part.id, {}, { jam: "no" }));
    if (what === "tooHeavy") for (const load of [40, 20]) if (part.values.load > load) say("lighter", { ...me, now: amount(load, "%") }, setPart(circuit, part.id, { load }));
    if (what === "boardIdle") for (const pin of def.pins(part)) if (pin.role === "both" && graph.netOf(part.id, pin.id) !== undefined) say("pinHigh", { pin: { part: part.id, pin: pin.id } }, setPart(circuit, part.id, {}, { [pin.id]: "high" }));
    if (what === "noMinus" && finding.pin && minusRef) say("joinPin", { pin: { part: part.id, pin: finding.pin }, to: { part: minusRef.split(".")[0], pin: minusRef.split(".")[1] } }, join(circuit, `${part.id}.${finding.pin}`, minusRef));
    if (what === "boardOff") say("cable", me, setPart(circuit, part.id, {}, { usb: "yes" }));
    if (what === "loose" && (finding.pin ?? finding.id.split(".")[1])) {
      const pin = finding.pin ?? finding.id.split(".")[1];
      const ref = `${part.id}.${pin}`;
      const own = (net: number) => graph.nets[net].some((node) => node.part.id === part.id);
      // A wire from one end of a two-pin part to its other end would only take it out of use.
      const open = (to: string) => { const net = graph.netOf(to.split(".")[0], to.split(".")[1]); return to !== ref && !(def.pins(part).length === 2 && (net === undefined ? to.startsWith(`${part.id}.`) : own(net))); };
      const nets = clearest(graph);
      const ends = graph.parts.flatMap((other) => other.def.pins(other.part).filter((item) => (!item.spare || (other.part.options[item.id] ?? "read") !== "read") && graph.netOf(other.part.id, item.id) === undefined).map((item) => `${other.part.id}.${item.id}`));
      for (const to of new Set([minusRef, plusRef, ...ends, ...nets])) if (to && open(to)) say("joinPin", { pin: { part: part.id, pin }, to: { part: to.split(".")[0], pin: to.split(".")[1] } }, join(circuit, ref, to));
    }
    if (reason === "volts" && overloaded && def.kind === "cap") for (const rated of [16, 25, 50, 100]) if (rated > part.values.rated) say("rated", { ...me, now: amount(rated, "V") }, setPart(circuit, part.id, { rated }));
  }
  if (finding.move && part) {
    const { from, to } = finding.move;
    const [old, now] = [`${part.id}.${from}`, `${part.id}.${to}`];
    say("moveWire", { pin: { part: part.id, pin: from }, to: { part: part.id, pin: to } }, { ...circuit, wires: circuit.wires.map((wire) => ({ ...wire, a: wire.a === old ? now : wire.a, b: wire.b === old ? now : wire.b })) });
  }
  if (what === "noGround") {
    const [, a, b] = finding.id.split(":");
    const ground = (id: string) => { const item = circuit.parts.find((entry) => entry.id === id); const pin = item && partDef(item.kind, circuit.own)?.pins(item).find((entry) => entry.role === "minus" && graph.netOf(id, entry.id) !== undefined) ; return pin ? `${id}.${pin.id}` : null; };
    const from = ground(a) ?? (circuit.parts.find((item) => item.id === a) ? `${a}.${partDef(circuit.parts.find((item) => item.id === a)!.kind, circuit.own)?.minus ?? "gnd"}` : null);
    for (const to of [ground(b), ...sources.map((item) => `${item.part.id}.${partDef(item.part.kind)!.minus}`)]) if (from && to && from !== to) say("joinGround", { a: { part: a }, b: { part: to.split(".")[0] } }, join(circuit, from, to));
  }
  if (["short", "fight", "tripped", "fuse"].includes(what)) {
    // Which single wire is to blame? Taking it away must leave everything else working.
    const pin = part && def ? graph.netOf(part.id, def.plus ?? def.pins(part)[0].id) : undefined;
    const near = pin === undefined || what === "tripped" || what === "fuse" ? circuit.wires : circuit.wires.filter((wire) => { const [id, name] = wire.a.split("."); return graph.netOf(id, name) === pin; });
    for (const wire of near) {
      const [a, b] = [wire.a, wire.b].map((ref) => ({ part: ref.split(".")[0], pin: ref.split(".")[1] }));
      say("cut", { a, b }, { ...circuit, wires: circuit.wires.filter((item) => item !== wire) });
    }
  }
  return list;
}

/** The same for two circuits that are joined up alike, whichever end each wire starts from. */
const alike = (circuit: Circuit) => JSON.stringify([circuit.parts.map((part) => [part.id, part.kind, part.values, part.options]), circuit.wires.map((wire) => [wire.a, wire.b].sort().join()).sort()]);

function once(fixes: Fix[]): Fix[] {
  const seen = new Set<string>();
  return fixes.filter((fix) => { const key = alike(fix.circuit); return !seen.has(key) && seen.add(key); });
}

const fails = (report: TestReport) => report.findings.filter((item) => item.level === "fail");

/** Fixes that were put into a copy of the circuit, tested again, and helped without breaking anything else. */
export function findFixes(circuit: Circuit, test: TestId, before: TestReport, milliseconds = circuit.parts.some(runsCode) ? 25000 : 12000, tell?: (fixes: Fix[]) => void): { fixes: Fix[]; /** Time was up before everything was tried. */ ranOut: boolean } {
  // A battery test that failed did so because the circuit does not work.
  if (test === "battery" && before.verdict === "fail") return findFixes(circuit, "work", runTest(circuit, "work"), milliseconds, tell);
  const end = Date.now() + milliseconds;
  // One wire in the wrong place can be very slow to follow. Nothing that helps takes much longer than the circuit did.
  runTest(circuit, test, end, false);
  const usual = Date.now() + milliseconds - end;
  const fixes: (Fix & { left?: number })[] = [];
  let solved = false;
  // Once there is a wire that puts everything right, one that only silences a warning is no help.
  const best = (): Fix[] => once(fixes).filter((fix) => !(solved && (fix as { left?: number }).left && /\/joinPin$/.test(fix.id))).map((fix) => ({ id: fix.id, finding: fix.finding, text: fix.text, circuit: fix.circuit }));
  const old = new Set(fails(before).map((item) => item.id));
  const ran = new Set(before.findings.filter((item) => item.id.startsWith("works:")).map((item) => item.id));
  // Taking the power away helps against heat as well, but then nothing works any more.
  const worked = test === "work" || runTest(circuit, "work", Math.min(end, Date.now() + 3000), false).findings.filter((item) => item.id.startsWith("works:")).map((item) => item.id);
  for (const finding of before.findings) {
    if (finding.level !== "fail" && finding.level !== "warn") continue;
    let kept = 0;
    let bestLeft = Infinity;
    let bestWarns = Infinity;
    for (const [key, vars, next] of drafts(circuit, finding)) {
      if (Date.now() > end) return { fixes: best(), ranOut: true };
      if (!fits(next)) continue;
      const after = runTest(next, test, Math.min(end, Date.now() + Math.max(2000, 10 * usual)));
      if (after.blame === "fault" || after.blame === "limit") continue;
      const left = fails(after);
      // A fuse that lets more through than the rest can take protects nothing.
      if (key === "biggerFuse" && left.some((item) => /^(limit|broke):/.test(item.id))) continue;
      // It must be gone, or no longer stop anything, and nothing new may appear.
      // Unless something runs for the first time because of it: only then can be seen that it gets too much, which is the next thing to put right.
      const wakes = after.findings.some((item) => item.id.startsWith("works:") && !ran.has(item.id));
      const fresh = left.filter((item) => !old.has(item.id));
      if (after.findings.some((item) => item.id === finding.id && (item.level === "fail" || finding.level === "warn")) || (fresh.length > 0 && !(wakes && fresh.every((item) => item.id.startsWith("limit:"))))) continue;
      if (finding.level === "fail" && left.length >= old.size && !wakes) continue;
      if (worked !== true && (worked.length || key === "cut")) {
        const works = runTest(next, "work", Math.min(end, Date.now() + Math.max(2000, 10 * usual)), false).findings;
        if (!worked.every((id) => works.some((item) => item.id === id)) || !works.some((item) => item.id.startsWith("works:"))) continue;
      }
      const warns = after.findings.filter((item) => item.level === "warn").length;
      if (kept && (left.length > bestLeft || (left.length === bestLeft && warns >= bestWarns))) continue;
      [bestLeft, bestWarns] = [left.length, warns];
      if (kept) fixes.pop();
      fixes.push({ id: `${finding.id}/${key}`, finding: finding.id, text: text(key, vars), circuit: next, left: left.length });
      kept += 1;
      solved ||= !left.length;
      if (!left.length) tell?.(best());
      if (!left.length && !warns) break;
    }
  }
  const first = fails(before)[0];
  // No wire helps against a mistake in the code.
  if (test === "work" && first && !solved && first.where !== "code") {
    const found = missing(circuit, first.id, end, Math.max(300, 5 * usual));
    if (found) fixes.unshift(found);
  }
  return { fixes: best(), ranOut: Date.now() > end };
}
export const fixesFor = (...from: Parameters<typeof findFixes>): Fix[] => findFixes(...from).fixes;
