import { textOf } from "../air/room";
import { chipOf, pinId } from "../code/boards";
import { BOARDS, REGULATOR, partDef } from "./catalog";
import { bothWays as turnsRound, partnerOf, polesOf, shortedBy } from "./check";
import { fits } from "./clean";
import { mentions } from "./code";
import { makePart, newId } from "./doc";
import { graphOf, reach, runsCode, type Graph, supplies } from "./graph";
import { freeSpot } from "./layout";
import { burnsLikeWork, runTest } from "./tests";
import { amount, msg, type Amount, type Circuit, type CircuitPart, type Finding, type Msg, type Ref, type TestId, type TestReport } from "./types";
import { clock } from "./clock";
import { ROOM_C } from "./engine";

export interface Fix {
  id: string;
  /** The finding it takes care of. */
  finding: string;
  text: Msg;
  /**
   * Where the fix is said in more than one line: all of them in the order to do them, the first being `text`.
   * That is a fix of more than one change, and also one change that has two things to do, as a transistor at a pin and then where its other leg goes.
   * Each is a line of its own for the page to lay out as a short list, so that no line grows with the number of changes.
   */
  steps?: Msg[];
  /** With the `steps` of more than one change: why these changes go together. */
  why?: Msg;
  circuit: Circuit;
  /** What still fails with this change in, as the test of it said. Without this the change puts everything right. */
  leaves?: Msg[];
}

/** What ready-made supplies for 5 V give, in amps, past what a USB charger can. */
const BIG_SUPPLIES = [6, 10, 20];
const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
/** The next value up that shops sell. */
export function standard(ohms: number): number {
  const decade = 10 ** Math.floor(Math.log10(Math.max(0.1, ohms)));
  const found = [...E12, 10].find((step) => step * decade >= ohms * 0.999)!;
  return Number((found * decade).toPrecision(3));
}

const text = (key: string, vars?: Msg["vars"]) => msg(`circuit.fix.${key}`, vars);
/**
 * A transistor between a pin and what it switches is said in two lines: the transistor at the pin, and then where its other leg goes.
 * As one line it ran far past what fits on a narrow screen once the names of the board, the pin and the part were in it.
 */
const LINES: Record<string, string[]> = {
  npnLow: ["npn", "low"], npnLowDiode: ["npn", "lowDiode"], fetLow: ["fet", "low"], fetLowDiode: ["fet", "lowDiode"],
  npnBetween: ["npn", "between"], npnBetweenDiode: ["npn", "betweenDiode"], npnBetweenUp: ["npn", "betweenUp"], fetBetween: ["fet", "between"], fetBetweenDiode: ["fet", "betweenDiode"],
  npnLowAll: ["npnAll", "lowAll"], fetLowAll: ["fetAll", "lowAll"], npnLowEach: ["npnEach", "lowEach"],
  // A stronger motor driver: which one, where its pins go, and what it needs that the old one did not.
  // A level shifter between a board and a module: which one, what feeds it, and which wires go through it.
  shiftBetween: ["shiftAdd", "shiftPower", "shiftWires"],
  strongerTwo: ["swapDriver", "pinsTwo", "logicTwo"], strongerTwoSame: ["swapDriver", "pinsTwo", "logicSame"], strongerLimit: ["swapDriver", "pinsLimit", "limitSet"],
};
/**
 * What can stand in for the small motor driver when its motor takes more than it can carry: the kind, the most it carries in amps, and
 * for each pin of the small one the pin that does the same. The weaker of the two first: the one with a limit needs 6.5 V to wake up.
 */
const STRONGER: [kind: string, amps: number, pins: Record<string, string>][] = [
  ["driver2", 1.2, { vcc: "vm", gnd: "gnd", ia: "ain1", ib: "ain2", oa: "ao1", ob: "ao2" }],
  ["driverLimit", 3.6, { vcc: "vm", gnd: "gnd", ia: "in1", ib: "in2", oa: "out1", ob: "out2" }],
];
/**
 * Resistors that set the limit of the driver that has one, the highest limit first: 22 kΩ lets 2.9 A through, under the 3.6 A it can carry.
 * The others hold back more, 1.4 A, 0.94 A and 0.64 A, for a motor that would itself get too hot held still with all it can take.
 */
const LIMIT_OHMS = [22000, 47000, 68000, 100000];
/** A change as it is said, a line for each thing to do. `leg` is the leg of the transistor that carries the load. */
const lines = (key: string, vars?: Msg["vars"]): Msg[] => (key in LINES ? LINES[key].map((line) => text(line, { ...vars, leg: key.startsWith("npn") ? "C" : "D" })) : [text(key, vars)]);
/** The coil of the relay in the catalog: 70 Ω, made for 5 V, so 71 mA. */
const [RELAY_OHMS, RELAY_AMPS] = [70, 5 / 70];
/** The last part: what the change is for. It is not offered while one of these still gets too little. */
type Draft = [key: string, vars: Msg["vars"], circuit: Circuit, about?: string[]];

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
const swap = (circuit: Circuit, id: string, a: string, b: string): Circuit => swapRefs(circuit, `${id}.${a}`, `${id}.${b}`);
/** Another kind of part in the place of one: every wire that went to a pin of the old one goes to the pin of the new one that does the same. */
function inPlace(circuit: Circuit, id: string, kind: string, pins: Record<string, string>): Circuit {
  const end = (ref: string) => { const [at, pin] = ref.split("."); return at === id && pins[pin] ? `${id}.${pins[pin]}` : ref; };
  return { ...setPart(circuit, id, {}, {}, kind), wires: circuit.wires.map((wire) => ({ ...wire, a: end(wire.a), b: end(wire.b) })) };
}
/** Takes a part with two legs out and joins what went to its two legs. Null when one of them had nothing on it. */
function leaveOut(circuit: Circuit, id: string): Circuit | null {
  const mine = (ref: string) => ref.startsWith(`${id}.`);
  const others = circuit.wires.flatMap((wire) => (mine(wire.a) && !mine(wire.b) ? [[wire.a, wire.b]] : mine(wire.b) && !mine(wire.a) ? [[wire.b, wire.a]] : []));
  const legs = [...new Set(others.map(([leg]) => leg))];
  if (legs.length !== 2) return null;
  const to = others[0][1];
  const wires = circuit.wires.map((wire) => ({ ...wire, a: mine(wire.a) ? to : wire.a, b: mine(wire.b) ? to : wire.b })).filter((wire) => wire.a !== wire.b);
  return { ...circuit, parts: circuit.parts.filter((part) => part.id !== id), wires };
}
/**
 * The name a part has in the design as it is now, as words and not as a pointer to the part.
 * A fix that swaps the part for another kind, or takes it out, has to name what was there: read on the changed design, a pointer would name the new part, or nothing.
 */
function called(circuit: Circuit, id: string): Msg | string {
  const plain = (part: CircuitPart): Msg | string => part.name.trim() || (part.kind.startsWith("own:") ? circuit.own.find((own) => `own:${own.id}` === part.kind)?.name ?? msg("circuit.part.own") : msg(`circuit.part.${part.kind === "pico" && part.options.radio === "yes" ? "picoW" : part.kind}`));
  const names = circuit.parts.map((part) => JSON.stringify(plain(part)));
  const k = circuit.parts.findIndex((part) => part.id === id);
  if (k < 0) return "?";
  return names.filter((name) => name === names[k]).length > 1 ? msg("circuit.named", { name: plain(circuit.parts[k]), n: names.slice(0, k + 1).filter((name) => name === names[k]).length }) : plain(circuit.parts[k]);
}
function swapRefs(circuit: Circuit, one: string, two: string): Circuit {
  const move = (pin: string) => (pin === one ? two : pin === two ? one : pin);
  return { ...circuit, wires: circuit.wires.map((wire) => ({ ...wire, a: move(wire.a), b: move(wire.b) })) };
}

/** Where every test that the search runs is written down, for whoever asked to see them. */
let noted: string[] | null = null;
/** A test with a time by which it must be done. One that was cut short there has not seen everything, so nothing is built on it. */
function tried(circuit: Circuit, test: TestId, until: number, patient?: boolean): TestReport | null {
  noted?.push(`${test}${patient === false ? "" : "+"}:${alike(circuit)}${JSON.stringify(circuit.parts.map((part) => part.code ?? ""))}`);
  const after = patient === undefined ? runTest(circuit, test, until) : runTest(circuit, test, until, patient);
  return clock.now() >= until ? null : after;
}

/** Takes pins out of the groups they are joined in. Each comes loose, and what is left of a group stays joined. */
function detach(circuit: Circuit, graph: Graph, refs: readonly string[]): Circuit {
  const wires = circuit.wires.filter((wire) => !refs.includes(wire.a) && !refs.includes(wire.b));
  const nets = new Set(refs.map((ref) => graph.netOf(ref.split(".")[0], ref.split(".")[1])));
  for (const net of nets) {
    if (net === undefined) continue;
    const stay = graph.nets[net].map((node) => node.ref).filter((ref) => !refs.includes(ref));
    const group = new Map(stay.map((ref) => [ref, ref]));
    const root = (ref: string): string => (group.get(ref) === ref ? ref : root(group.get(ref)!));
    for (const wire of wires) if (group.has(wire.a) && group.has(wire.b)) group.set(root(wire.a), root(wire.b));
    for (const ref of stay.slice(1)) if (root(ref) !== root(stay[0])) {
      group.set(root(ref), root(stay[0]));
      wires.push({ id: newId(), a: stay[0], b: ref });
    }
  }
  return { ...circuit, wires };
}

/** One pin for each group of joined pins: the one whose name says most. */
const clearest = (graph: Graph) => graph.nets.map((nodes) => nodes.find((node) => node.pin.role !== "end") ?? nodes[0]).filter(Boolean).map((node) => `${node.part.id}.${node.pin.id}`);

/** Which single wire is missing, when no pin is left loose to show it. */
function missing(circuit: Circuit, finding: string, end: number, each: number): Fix | null {
  const graph = graphOf(circuit);
  const pins = clearest(graph);
  // Two groups with one part between them are kept apart on purpose.
  // A wire past a switch or a transistor makes the rest run, but takes the switch out of use.
  const bridged = (a: string, b: string) => { const [one, two] = [a, b].map((ref) => graph.netOf(ref.split(".")[0], ref.split(".")[1])); return one !== two && graph.parts.some(({ part, def, pins: own }) => { const on = own.filter((pin) => pin.role === "end" && [one, two].includes(graph.netOf(part.id, pin.id))); const used = own.filter((pin) => graph.netOf(part.id, pin.id) !== undefined); return ((own.length === 2 || def.kind === "knob") && used.length === 2 && used.every((pin) => [one, two].includes(graph.netOf(part.id, pin.id)))) || (def.group === "switch" && new Set(on.map((pin) => graph.netOf(part.id, pin.id))).size > 1); }); };
  // A knob at the end of its way can hold everything off. That is no missing wire.
  if (!/^(limit|broke):/.test(finding)) for (const warns of [false, true]) for (const knob of circuit.parts) if (knob.values.turn !== undefined) for (const turn of [50, 100, 0]) if (turn !== knob.values.turn && clock.now() < end) {
    const next = setPart(circuit, knob.id, { turn });
    const after = tried(next, "work", Math.min(end, clock.now() + each), false);
    if (after?.verdict === "pass" && (warns || !after.findings.some((item) => item.level === "warn"))) return { id: `${finding}/turnTo`, finding, text: text("turnTo", { part: { part: knob.id }, now: amount(turn, "%") }), circuit: next };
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
  // What can only pull down needs a resistor to plus, never plus itself. And a signal does not go straight to the end of a transistor that has the load on it.
  const { high, low } = polesOf(graph);
  const pulls = roles.map((has) => has.has("pull"));
  // And what a chip drives both ways never goes straight to plus or minus: that is a short each time it drives the other way,
  // though a motor on it then rests half the time and stays cool.
  const outs = roles.map((has) => has.has("out"));
  const ends = graph.nets.map((nodes) => nodes.some((node) => node.def.group === "switch" && ["c", "d"].includes(node.pin.id)));
  // And what a part is fed from is never a pin that carries a signal.
  const fed = roles.map((has) => has.has("plus"));
  const io = graph.nets.map((nodes) => nodes.some((node) => node.def.group === "board" && node.pin.role === "both"));
  const wrong = (i: number, k: number) => (pulls[i] && high.has(k)) || (ends[i] && signal[k]) || (ends[i] && base[k]) || (fed[i] && (io[k] || signal[k]) && !high.has(k)) || (outs[i] && (high.has(k) || low.has(k)));
  const rank = ([i, k]: readonly [number, number]) => (minus[i] && minus[k] ? -1 : wants[i] !== wants[k] ? 0 : wants[i] ? 1 : 2) + (roles[i].has("give") || roles[k].has("give") ? 0 : 0.5);
  for (const [i, k] of pairs.sort((a, b) => rank(a) - rank(b))) {
    if (clock.now() > end) return null;
    if (bridged(pins[i], pins[k]) || (base[i] && !signal[k]) || (base[k] && !signal[i]) || wrong(i, k) || wrong(k, i)) continue;
    const next = join(circuit, pins[i], pins[k]);
    if (!fits(next)) return null;
    const after = tried(next, "work", Math.min(end, clock.now() + each), false);
    if (after?.verdict !== "pass" || after.findings.some((item) => item.level === "warn")) continue;
    const [pin, to] = [pins[i], pins[k]].map((ref) => ({ part: ref.split(".")[0], pin: ref.split(".")[1] }));
    return { id: `${finding}/joinPin`, finding, text: text("joinPin", { pin, to }), circuit: next };
  }
  return null;
}

/** Two wires on one part changed places. Every pair is tried, on the parts that were found at fault first. */
function crossed(circuit: Circuit, before: TestReport, end: number, each: number): Fix | null {
  const graph = graphOf(circuit);
  const named = before.findings.filter((item) => item.level === "fail").map((item) => item.part);
  const place = (id: string) => { const at = named.indexOf(id); return at < 0 ? named.length : at; };
  const finding = fails(before)[0].id;
  const { high } = polesOf(graph);
  for (const { part, def, pins } of [...graph.parts].sort((a, b) => place(a.part.id) - place(b.part.id))) {
    if (def.group === "board" || def.group === "power" || def.kind === "knob") continue;
    const joined = pins.filter((pin) => graph.netOf(part.id, pin.id) !== undefined);
    if (joined.length < 3 || joined.length > 8) continue;
    const coils = new Set((def.coil ?? []).flat());
    for (const [i, a] of joined.entries()) for (const b of joined.slice(i + 1)) {
      if (graph.netOf(part.id, a.id) === graph.netOf(part.id, b.id)) continue;
      // The two ends of a coil belong together. With one of them on a contact, a relay never pulls again.
      if (coils.size && coils.size < pins.length && coils.has(a.id) !== coils.has(b.id)) continue;
      if (clock.now() > end) return null;
      const next = swap(circuit, part.id, a.id, b.id);
      // A chip that ends up fed by a signal may just run, but no one would build it like that.
      const then = graphOf(next);
      if (pins.some((pin) => pin.role === "plus" && then.netOf(part.id, pin.id) !== undefined && !high.has(then.netOf(part.id, pin.id)!) && [...high].length)) continue;
      const after = tried(next, "work", Math.min(end, clock.now() + each), false);
      if (after?.verdict === "pass" && !after.findings.some((item) => item.level === "warn" && !before.findings.some((other) => other.id === item.id && !item.id.startsWith("noEffect:")))) return { id: `${finding}/swapPins`, finding, text: text("swapPins", { a: { part: part.id, pin: a.id }, b: { part: part.id, pin: b.id } }), circuit: next };
    }
  }
  return null;
}

/** Things that might help with one finding. None is offered before it has been tried. */
/** The name and password that a program gives for a network it joins, or for the one it makes. Null when they are not written there in plain letters. */
export function networkIn(code: string, own = false): { ssid: string; password: string } | null {
  const plain = code.replace(/^[ \t]*#[^\n]*/gm, "");
  const words = new Map([...plain.matchAll(/^[ \t]*(\w+)[ \t]*=[ \t]*b?(["'])([^"'\n]*)\2/gm)].map((m) => [m[1], m[3]]));
  const said = (v: string | undefined) => { const text = v?.trim() ?? ""; return /^b?(["']).*\1$/.test(text) ? text.replace(/^b/, "").slice(1, -1) : words.get(text); };
  if (own) {
    const pick = (names: string) => said(new RegExp(`\\b(?:${names})\\s*=\\s*(b?"[^"\\n]*"|b?'[^'\\n]*'|\\w+)\\s*[,)]`).exec(plain)?.[1]);
    const ssid = pick("essid|ssid");
    return ssid ? { ssid, password: pick("password|key") ?? "" } : null;
  }
  const call = /\.connect\(\s*(b?"[^"\n]*"|b?'[^'\n]*'|\w+)\s*(?:,\s*(?:key\s*=\s*|password\s*=\s*)?(b?"[^"\n]*"|b?'[^'\n]*'|\w+))?\s*\)/.exec(plain);
  const ssid = said(call?.[1]);
  return ssid ? { ssid, password: said(call?.[2]) ?? "" } : null;
}
const setTexts = (circuit: Circuit, id: string, texts: Record<string, string>): Circuit => ({ ...circuit, parts: circuit.parts.map((part) => (part.id === id ? { ...part, texts: { ...part.texts, ...texts } } : part)) });

function drafts(circuit: Circuit, finding: Finding, all: Finding[] = []): Draft[] {
  const graph = graphOf(circuit);
  const part = circuit.parts.find((item) => item.id === finding.part);
  const def = part && partDef(part.kind, circuit.own);
  const [what] = finding.id.split(":");
  const reason = finding.id.split(":")[2];
  const list: Draft[] = [];
  const say = (key: string, vars: Msg["vars"], next: Circuit, about?: string[]) => list.push([key, vars, next, about]);
  const me: Record<string, Ref> = part ? { part: { part: part.id } } : {};
  const sources = supplies(graph);
  const plusRef = (() => { const from = sources.find((item) => item.plus !== undefined); return from ? `${from.part.id}.plus` : null; })();
  const minusRef = sources.length ? `${sources[0].part.id}.${partDef(sources[0].part.kind)!.minus}` : null;
  // The pins of boards that power can be taken from. One on its cable with no pin for 5 V passes on what comes in at the pin it is fed through.
  const boardFeeds = (three: "first" | "last" | "none") => graph.parts.flatMap((item) => {
    if (item.def.group !== "board") return [];
    const spec = BOARDS[item.part.kind];
    const gives = item.pins.filter((leg) => leg.role === "give").map((leg) => leg.id);
    const strong = [...gives.filter((id) => id !== "3v3"), ...(spec && !spec.five && item.part.options.usb === "yes" ? [spec.feed] : [])];
    const weak = gives.filter((id) => id === "3v3");
    return (three === "first" ? [...weak, ...strong] : three === "last" ? [...strong, ...weak] : strong).map((id) => `${item.part.id}.${id}`);
  });
  const ownFeeds = sources.filter((item) => item.plus !== undefined && partDef(item.part.kind, circuit.own)?.group === "power").map((item) => `${item.part.id}.${partDef(item.part.kind, circuit.own)!.plus}`);
  if (part && what === "code.noRadio") say("radio", me, setPart(circuit, part.id, {}, { radio: "yes" }));
  if (part && what.startsWith("air.")) {
    const wants = networkIn(part.code ?? "");
    const routers = circuit.parts.filter((item) => item.kind === "router");
    const named = routers.find((item) => textOf(item, "ssid") === wants?.ssid) ?? routers[0];
    const at: Record<string, Ref> = named ? { part: { part: named.id } } : {};
    if (what === "air.noNet" && wants && !routers.length) say("router", { name: wants.ssid }, add(circuit, "router", part.id, { texts: { ssid: wants.ssid, password: wants.password } })[0]);
    if ((what === "air.noNet" || what === "air.key") && wants && named) say("sameNet", at, setTexts(circuit, named.id, { ssid: wants.ssid, password: wants.password }));
    if (what === "air.band" && named) say("bands", at, setPart(circuit, named.id, {}, { band: "both" }));
    if (what === "air.noInternet" && named) say("internet", at, setPart(circuit, named.id, {}, { internet: "yes" }));
    if (what === "air.far") for (const item of [named, part]) if (item && ((item.values.metres ?? 0) > 5 || (item.values.walls ?? 0) > 0)) say("closer", { part: { part: item.id } }, setPart(circuit, item.id, { metres: 3, walls: 0 }));
    if (what === "air.noPhone") say("phone", {}, add(circuit, "phone", part.id)[0]);
    const phone = circuit.parts.find((item) => item.kind === "phone");
    if (what === "air.phoneAway" && phone) {
      const own = networkIn(part.code ?? "", true);
      say("phoneNet", { part: { part: phone.id } }, setTexts(circuit, phone.id, !wants && own ? own : { ssid: "", password: "" }));
    }
  }
  const overloaded = what === "limit" || what === "broke" || what === "burnt";
  /** The resistor in line with a light, with nothing else on the pin between them. */
  const besideOf = (led: string) => ["a", "k"].map((pin) => graph.netOf(led, pin)).flatMap((net) => (net === undefined || graph.nets[net].length !== 2 ? [] : graph.nets[net])).find((node) => node.def.kind === "resistor");

  /** Where a switch shorts the supply, nothing that lets more through puts it right. */
  const shorted = all.some((item) => item.id.startsWith("shortBy:"));
  const stronger = () => {
    if (shorted) return;
    for (const { part: from } of sources) {
      if (from.kind === "usb" && from.options.most !== "3") say("usb", { amps: amount(3, "A") }, setPart(circuit, from.id, {}, { most: "3" }));
      // No charger gives more than that at 5 V. What needs more, such as a long strip of lights, is fed by a supply made for it.
      if (from.kind === "usb") for (const most of BIG_SUPPLIES) say("bigSupply", { part: { part: from.id }, amps: amount(most, "A") }, setPart(circuit, from.id, { volts: 5, most }, {}, "bench"));
      if (from.kind === "coin") say("replaceSupply", { part: called(circuit, from.id), kind: msg("circuit.part.aa") }, setPart(circuit, from.id, {}, { cells: "2" }, "aa"));
      // Where two AA cells give too little as well, with a motor that is held still for one: a lithium cell gives more, at nearly the same voltage.
      if (from.kind === "coin") say("replaceSupply", { part: called(circuit, from.id), kind: msg("circuit.part.lithium") }, setPart(circuit, from.id, { ah: 1, most: 2 }, { cells: "1", guard: "yes" }, "lithium"));
      if (from.kind === "nine") say("replaceSupply", { part: called(circuit, from.id), kind: msg("circuit.part.aa") }, setPart(circuit, from.id, {}, { cells: "6" }, "aa"));
      if (from.kind === "bench" && from.values.most < 5) say("benchAmps", { part: { part: from.id }, now: amount(Math.min(10, from.values.most * 4), "A") }, setPart(circuit, from.id, { most: Math.min(10, from.values.most * 4) }));
      if (from.kind === "lithium") say("lithiumAmps", { part: { part: from.id }, now: amount(from.values.most * 3, "A") }, setPart(circuit, from.id, { most: from.values.most * 3 }));
      // AA cells give less than a lithium battery of about the same voltage does.
      if (from.kind === "aa" && Number(from.options.cells) >= 2) { const cells = String(Math.max(1, Math.round((Number(from.options.cells) * 1.5) / 3.7))); say("replaceSupply", { part: called(circuit, from.id), kind: msg("circuit.part.lithium") }, setPart(circuit, from.id, { ah: 1, most: 2 }, { cells, guard: "yes" }, "lithium")); }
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
    const heavy = def.values.find((item) => item.key === "against");
    // Too hot with what it has to move: with less on it, it takes less current each time it moves. Rests are the other way, and those are in the code.
    // One that turns all the time has no rests: it carries too much, or gets too hot, because of what it has to turn.
    const turns = def.pins(part).length === 3 || !circuit.parts.some((item) => item.code);
    if ((what === "limit" || what === "broke") && (reason === "heat" || reason === "amps") && heavy) for (const times of [0.75, 0.5, 0.3, 0.2, 0.1]) {
      const less = Number((times * part.values.against).toPrecision(2));
      if (less > 0 && less < part.values.against) say(reason === "heat" && what === "limit" && !turns ? "lighterRest" : "lighterTo", { ...me, now: amount(less, heavy.unit) }, setPart(circuit, part.id, { against: less }));
    }
    // An LED that gets too little behind a resistor of thousands of ohms: the usual values for an LED are tried, 220 Ω first.
    if (def.kind === "led" && what === "tooLittle") {
      const beside = besideOf(part.id);
      if (beside) for (const ohms of [220, 330, 150, 470, 100].filter((one) => one < beside.part.values.ohms / 2)) say("ledResistor", { part: { part: beside.part.id }, ohms: amount(ohms, "Ω"), was: amount(beside.part.values.ohms, "Ω") }, setPart(circuit, beside.part.id, { ohms }), [part.id]);
    }
    if ((def.kind === "led" || def.kind === "rgb") && overloaded) {
      // Is there already a resistor in this path, only too small?
      const beside = besideOf(part.id);
      // The usual values first, so that a resistor of the wrong size by tens or hundreds gets the one that is meant, and the same one on every tab.
      if (beside && def.kind === "led") for (const ohms of [150, 220, 330].filter((one) => one > beside.part.values.ohms * 3)) say("biggerResistor", { part: { part: beside.part.id }, ohms: amount(ohms, "Ω") }, setPart(circuit, beside.part.id, { ohms }));
      // What this LED takes may be more than its supply can give at all, as with a coin cell. Then the resistor that spares the LED is still too small for the supply:
      // larger ones are tried too, up to where the supply can give what is left, so that one change settles both where one can.
      const [takes, gives] = [(finding.text.vars?.now as Amount | undefined)?.n ?? 0, Math.min(Infinity, ...all.filter((item) => item.level === "fail" && /^limit:.*:supply$/.test(item.id)).map((item) => (item.text.vars?.max as Amount | undefined)?.n ?? Infinity))];
      const far = finding.id.endsWith(":amps") && gives > 0 && takes > gives ? [1, 1.5, 2.2, 3.3, 4.7].map((times) => (times * takes) / gives) : [];
      if (beside) for (const ohms of [...new Set([1.5, 2.2, 3.3, 5, 10, ...far.filter((times) => times > 10)].map((times) => standard(beside.part.values.ohms * times)))].sort((a, b) => a - b)) {
        say("biggerResistor", { part: { part: beside.part.id }, ohms: amount(ohms, "Ω") }, setPart(circuit, beside.part.id, { ohms }));
      }
      if (!beside) for (const ohms of [100, 150, 220, 330, 470, 680, 1000, 2200, 4700]) {
        const legs = def.kind === "led" ? ["a"] : ["r", "g", "b"].filter((pin) => graph.netOf(part.id, pin) !== undefined);
        say("addResistor", { ...me, ohms: amount(ohms, "Ω") }, legs.reduce((next, leg) => inSeries(next, `${part.id}.${leg}`, "resistor", { values: { ohms } }), circuit));
      }
    }
    // A light on a pin that dims it by switching fast: on average both are within what they stand, yet every pulse is past what the pin stands.
    // The resistor that belongs in front of the light is what holds the pulses back too.
    if (reason === "pin" && what === "limit" && finding.pin && def.group === "board") {
      const net = graph.netOf(part.id, finding.pin);
      for (const node of graph.parts.filter((item) => item.def.kind === "led")) {
        const leg = ["a", "k"].find((pin) => net !== undefined && graph.netOf(node.part.id, pin) === net);
        const beside = besideOf(node.part.id);
        if (leg) for (const ohms of [100, 150, 220, 330, 470]) say("addResistor", { part: { part: node.part.id }, ohms: amount(ohms, "Ω") }, inSeries(circuit, `${node.part.id}.${leg}`, "resistor", { values: { ohms } }), [node.part.id]);
        else if (beside && net !== undefined && beside.def.pins(beside.part).some((pin) => graph.netOf(beside.part.id, pin.id) === net)) for (const ohms of [...new Set([2.2, 3.3, 5, 10, 22, 47, 100].map((times) => standard(beside.part.values.ohms * times)))]) say("biggerResistor", { part: { part: beside.part.id }, ohms: amount(ohms, "Ω") }, setPart(circuit, beside.part.id, { ohms }), [beside.part.id]);
      }
    }
    if (what === "backwards" || reason === "backwards" || reason === "backVolts") {
      const [plus, minus] = def.pins(part).some((pin) => pin.id === "a") ? ["a", "k"] : def.kind === "cap" ? ["1", "2"] : [def.pins(part).find((pin) => pin.role === "plus")?.id, def.pins(part).find((pin) => pin.role === "minus")?.id];
      if (plus && minus) say("swap", me, swap(circuit, part.id, plus, minus));
    }
    if (what === "regTurned") say("inOut", me, swap(circuit, part.id, "in", "out"));
    if (what === "endsTurned") say("ends", me, swap(circuit, part.id, "c", "e"));
    if (what === "fetTurned") say("drainSource", me, swap(circuit, part.id, "d", "s"));
    if (what === "coilSplit" && finding.pin) {
      const first = def.coil!.find(([, b]) => b === finding.pin)![0];
      const goal = partnerOf(graph, graph.netOf(part.id, first)!);
      const far = def.coil!.length === 1 && goal ? graph.nets[graph.netOf(goal.chip, goal.partner) ?? -1]?.find((node) => node.part.id !== part.id && node.def.coil?.flat().includes(node.pin.id)) : undefined;
      if (far) say("swapPins", { ...me, a: { part: part.id, pin: finding.pin }, b: { part: far.part.id, pin: far.pin.id } }, swapRefs(circuit, `${part.id}.${finding.pin}`, far.ref));
      const other = goal && def.pins(part).find((pin) => pin.role === "end" && graph.netOf(part.id, pin.id) !== undefined && graph.netOf(part.id, pin.id) === graph.netOf(goal.chip, goal.partner));
      if (other) say("swapPins", { ...me, a: { part: part.id, pin: finding.pin }, b: { part: part.id, pin: other.id } }, swap(circuit, part.id, finding.pin, other.id));
    }
    if (what === "diodeTurned") say("swap", me, swap(circuit, part.id, "a", "k"));
    // A relay whose coil gets too little through a resistor in line with it. Without the resistor it gets all there is; where that is too much for the coil, a smaller one lets enough through.
    // First the one that brings the coil nearest to the 71 mA it is made for (5 V over its 70 Ω), reckoned from what it gets now. Then the others, should that one not do.
    // Which of them it is, the tests say: the coil has to pull in, and nothing may get more than it can take.
    if (what === "neverPulls" && def.kind === "relay") {
      const coil = def.coil!.flat().map((pin) => graph.netOf(part.id, pin));
      const near = [...new Set(coil.flatMap((net) => graph.nets[net ?? -1] ?? []).filter((node) => node.def.kind === "resistor").map((node) => node.part))].filter((item) => !["1", "2"].every((pin) => coil.includes(graph.netOf(item.id, pin))));
      const gets = (finding.text.vars?.now as Amount | undefined)?.n ?? 0;
      // A coil for 5 V that hangs on the 3.3 V of a board: its wire goes to a pin that gives more. What else hangs on that place for the coil alone goes with it.
      const moves: { vars: Msg["vars"]; circuit: Circuit }[] = [];
      for (const net of new Set(coil)) {
        const nodes = graph.nets[net ?? -1] ?? [];
        const from = nodes.find((node) => node.def.group === "board" && node.pin.role === "give");
        if (!from || nodes.some((node) => node !== from && node.part.id !== part.id && !["diode", "schottky"].includes(node.def.kind))) continue;
        for (const feed of new Set([...boardFeeds("none"), ...ownFeeds])) if (feed !== from.ref) moves.push({ vars: { pin: { part: from.part.id, pin: from.pin.id }, to: { part: feed.split(".")[0], pin: feed.split(".")[1] } }, circuit: join(detach(circuit, graph, [from.ref]), nodes.find((node) => node.part.id === part.id)!.ref, feed) });
      }
      for (const move of moves) say("moveWire", move.vars, move.circuit, [part.id]);
      // A transistor that switches the coil and is held back at its own base lets too little through.
      for (const { part: gate, def: its } of graph.parts) if (["npn", "pnp"].includes(its.kind) && ["c", "e"].some((pin) => coil.includes(graph.netOf(gate.id, pin)))) {
        const held = (graph.nets[graph.netOf(gate.id, "b") ?? -1] ?? []).find((node) => node.def.kind === "resistor" && !["1", "2"].some((pin) => graph.netOf(node.part.id, pin) === graph.netOf(gate.id, "e")))?.part;
        if (held) for (const ohms of [1000, 470]) if (ohms < held.values.ohms) {
          say("smallerResistor", { part: { part: held.id }, ohms: amount(ohms, "Ω"), coil: me.part }, setPart(circuit, held.id, { ohms }), [part.id, held.id]);
          for (const move of moves) say("moveAndSmaller", { ...move.vars, part: { part: held.id }, ohms: amount(ohms, "Ω"), coil: me.part }, setPart(move.circuit, held.id, { ohms }), [part.id, held.id]);
        }
      }
      for (const item of near.slice(0, 2)) {
        const meant = gets > 0 ? (gets * (item.values.ohms + RELAY_OHMS)) / RELAY_AMPS - RELAY_OHMS : 0;
        const out = leaveOut(circuit, item.id);
        const less = [...new Set([meant, ...[1.5, 2.2, 3.3, 4.7, 10].map((by) => item.values.ohms / by)].filter((ohms) => ohms >= 4.7).map(standard))].filter((ohms) => ohms < item.values.ohms);
        const leave = () => { if (out) say("noResistor", { part: called(circuit, item.id), coil: me.part }, out, [part.id]); };
        if (meant < 4.7) leave();
        // The smaller one carries more and gets warmer. Where its size no longer takes that, the next size that does comes with the value. The voltage for the two is reckoned from what the coil gets now.
        const volts = gets * (item.values.ohms + RELAY_OHMS);
        for (const ohms of less) {
          const heat = (volts / (ohms + RELAY_OHMS)) ** 2 * ohms;
          // Which size it is, the burn test of the change says, the same on every tab: see where the fixes are tried. This reckoning only names the two to try, smallest first.
          // It is made from what the coil gets in this test, so it can be a little off: a size is left out only if it would be used past 80 % with a tenth less heat than reckoned.
          const sizes = ["0.25", "0.5", "1", "5"].filter((watts) => Number(watts) >= Number(item.options.watts) && Number(watts) * SIZE_ROOM >= 0.9 * heat).slice(0, 2);
          for (const size of sizes) {
            if (size === item.options.watts) say("smallerResistor", { part: { part: item.id }, ohms: amount(ohms, "Ω"), coil: me.part }, setPart(circuit, item.id, { ohms }), [part.id, item.id]);
            else say("smallerResistorSize", { part: { part: item.id }, ohms: amount(ohms, "Ω"), size: amount(Number(size), "W"), coil: me.part }, setPart(circuit, item.id, { ohms }, { watts: size }), [part.id, item.id]);
          }
        }
        if (meant >= 4.7) leave();
      }
    }
    // Only right when nothing is wrong but the fuse itself. The test after it finds out.
    if (what === "fuse" && !shorted && part.values.rated !== undefined) for (const times of [1.5, 2, 3, 5]) { const rated = Number((part.values.rated * times).toPrecision(2)); if (rated <= 10) say("biggerFuse", { ...me, now: amount(rated, "A") }, setPart(circuit, part.id, { rated })); }
    // A knob in line with something hungry: only more resistance beside it keeps it whole wherever it is turned.
    if (def.kind === "knob" && overloaded) for (const near of new Set(def.pins(part).flatMap((pin) => graph.nets[graph.netOf(part.id, pin.id) ?? -1] ?? []).filter((node) => node.def.kind === "resistor").map((node) => node.part))) for (const times of [2, 3.3, 5, 10]) {
      const ohms = standard(near.values.ohms * times);
      say("biggerResistor", { part: { part: near.id }, ohms: amount(ohms, "Ω") }, setPart(circuit, near.id, { ohms }));
    }
    // A switch put across the supply was meant to switch what is beside it: then it goes in line with that, between plus and all that takes its power there.
    // With a board that runs code it is a button to be read, and a sensor or module is not to lose its power with it: this is for plain lights, motors and the like.
    if (what === "shortBy" && !circuit.parts.some(runsCode)) {
      const poles = [finding.text.vars?.plus, finding.text.vars?.minus] as Ref[];
      const across = shortedBy(graph).get(part.id);
      // The side where plus comes in, which may be behind a fuse or a switch: they stay where they are.
      const up = across && graph.netOf(part.id, across.leg);
      const low = across && { id: across.other };
      // What gives a relay's own coil its current has to stay in front of its contacts, or it would never pull in.
      const ends = (def.coil ?? []).flat().map((pin) => graph.netOf(part.id, pin));
      const sides = across ? [up, graph.netOf(part.id, across.other)].filter((net): net is number => net !== undefined) : [];
      const tells = ({ def: its, part: item }: { def: typeof def; part: typeof part }) => {
        const near = reach(graph, its.pins(item).map((pin) => graph.netOf(item.id, pin.id)), { nets: sides, parts: (other) => other.id === part.id });
        return ends.some((net) => net !== undefined && !sides.includes(net) && near.has(net));
      };
      const fed = up === undefined ? [] : graph.nets[up].filter((node) => node.part.id !== part.id && !["power", "board"].includes(node.def.group) && node.pin.role !== "give" && !across!.past.has(node.part.id) && !tells(node));
      if (low && fed.length && fed.every((node) => node.def.group !== "module" && node.def.group !== "sense")) {
        const loads = [...new Set(fed.map((node) => node.part.id))].map((id): Ref | Msg => ({ part: id })).reduceRight((rest, item) => text("two", { a: item, b: rest }));
        const refs = fed.map((node) => node.ref);
        say("inLine", { ...me, loads, plus: poles[0], minus: poles[1] }, refs.reduce((all, ref) => join(all, `${part.id}.${low.id}`, ref), detach(circuit, graph, [`${part.id}.${low.id}`, ...refs])));
      }
      /**
       * Z17-26: a switch across one pack of a string of packs has only the other packs beside it, so there is nothing on its own
       * net to put it in line with, and no fix used to be offered at all. What it was meant to switch sits further round the loop,
       * at the plus of the whole string, so both its wires come off the pack and it goes between that plus and what it feeds.
       */
      if (what === "shortBy" && !circuit.parts.some(runsCode) && up !== undefined && !fed.length
        && graph.nets[up].every((node) => node.part.id === part.id || node.def.group === "power")) {
        const poles = [finding.text.vars?.plus, finding.text.vars?.minus] as Ref[];
        const top = [...polesOf(graph).high].flatMap((net) => graph.nets[net].filter((node) => node.def.group === "power" && node.pin.role === "give"))[0];
        const far = top === undefined ? [] : graph.nets[graph.netOf(top.part.id, top.pin.id)!].filter((node) => !["power", "board"].includes(node.def.group) && node.pin.role !== "give" && node.part.id !== part.id);
        const legs = def.pins(part).map((pin) => pin.id);
        if (top !== undefined && far.length && far.every((node) => node.def.group !== "module" && node.def.group !== "sense")) {
          const loads = [...new Set(far.map((node) => node.part.id))].map((id): Ref | Msg => ({ part: id })).reduceRight((rest, item) => text("two", { a: item, b: rest }));
          const refs = far.map((node) => node.ref);
          const loose = detach(circuit, graph, [...legs.map((leg) => `${part.id}.${leg}`), ...refs]);
          say("inLineFar", { ...me, loads, plus: poles[0], minus: poles[1], to: { part: top.part.id, pin: top.pin.id } },
            refs.reduce((all, ref) => join(all, `${part.id}.${legs[1]}`, ref), join(loose, `${part.id}.${legs[0]}`, top.ref)));
        }
      }
    }

    // Contacts made for more, and a resistor before a base that has none.
    // A button from plus straight to minus: a resistor takes the place of the wire on the side where a pin listens, so that pressing it changes what
    // the pin reads and nothing more. Up to plus where the pin was on plus (pressed then reads low), down to minus where it was on minus.
    if (what === "shortBy" && finding.pin) {
      const legs = def.pins(part).map((pin) => pin.id);
      const sides = [finding.pin, legs.find((leg) => leg !== finding.pin)!].map((leg) => ({ leg, net: graph.netOf(part.id, leg)! }));
      const poles = [finding.text.vars?.plus, finding.text.vars?.minus] as Ref[];
      sides.forEach(({ leg, net }, n) => {
        const listens = graph.nets[net].filter((node) => node.def.group === "board" && node.pin.role === "both").map((node) => node.ref);
        if (!listens.length || !poles[n]?.pin) return;
        const pole = `${poles[n].part}.${poles[n].pin}`;
        const loose = detach(circuit, graph, [`${part.id}.${leg}`, ...listens]);
        for (const ohms of [10000, 4700]) {
          const [next, fresh] = add(listens.reduce((all, ref) => join(all, `${part.id}.${leg}`, ref), loose), "resistor", part.id, { values: { ohms } });
          say("shortPull", { ...me, ohms: amount(ohms, "Ω"), pin: { part: listens[0].split(".")[0], pin: listens[0].split(".")[1] }, to: poles[n] }, join(join(next, `${fresh.id}.1`, `${part.id}.${leg}`), `${fresh.id}.2`, pole), [part.id]);
        }
      });
    }
    if ((def.kind === "switch" || def.kind === "button") && overloaded && !shorted) for (const most of partDef(part.kind)!.options.find((item) => item.key === "most")!.values) if (Number(most) > Number(part.options.most)) say("strongerSwitch", { ...me, now: amount(Number(most), "A") }, setPart(circuit, part.id, {}, { most }));
    if (overloaded) for (const other of graph.parts) if (["npn", "pnp"].includes(other.part.kind) && graph.netOf(other.part.id, "b") !== undefined) {
      const net = graph.netOf(other.part.id, "b")!;
      if ((other.part.id !== part.id && !graph.nets[net].some((node) => node.part.id === part.id)) || graph.nets[net].some((node) => node.def.kind === "resistor" && [...node.def.pins(node.part)].some((pin) => { const far = graph.netOf(node.part.id, pin.id); return far !== undefined && far !== net && far !== graph.netOf(other.part.id, "e"); }))) continue;
      for (const ohms of [1000, 4700, 330]) say("baseResistor", { part: { part: other.part.id }, ohms: amount(ohms, "Ω") }, inSeries(circuit, `${other.part.id}.b`, "resistor", { values: { ohms } }));
    }
    if (def.kind === "ldr" && overloaded) {
      const beside = def.pins(part).flatMap((pin) => { const net = graph.netOf(part.id, pin.id); return net === undefined || graph.nets[net].length !== 2 ? [] : graph.nets[net]; }).find((node) => node.def.kind === "resistor");
      if (beside) for (const times of [2.2, 5, 10]) { const ohms = standard(beside.part.values.ohms * times); say("biggerResistor", { part: { part: beside.part.id }, ohms: amount(ohms, "Ω") }, setPart(circuit, beside.part.id, { ohms })); }
      else for (const ohms of [220, 470, 1000]) say("addResistor", { ...me, ohms: amount(ohms, "Ω") }, inSeries(circuit, `${part.id}.1`, "resistor", { values: { ohms } }));
    }
    // A pin of a chip that gets more volts than it can take.
    if (reason === "pinVolts" && overloaded && finding.pin && def.group === "board") {
      const net = graph.netOf(part.id, finding.pin);
      const [ref, pin] = [`${part.id}.${finding.pin}`, { part: part.id, pin: finding.pin }];
      const rail = `${part.id}.${chipOf(part.kind).rail}`;
      const { high } = polesOf(graph);
      const past = (from: number, id: string) => { const way = graph.nets[from].filter((node) => node.def.kind === "resistor" && node.part.id !== id).map((node) => ({ node, far: graph.netOf(node.part.id, node.ref.endsWith(".1") ? "2" : "1") })); return way; };
      if (net !== undefined) {
        // It should switch something that hangs on a higher voltage: that takes a transistor in between.
        for (const spot of [net, ...past(net, "").map((item) => item.far)]) if (spot !== undefined && !high.has(spot)) for (const gate of graph.nets[spot]) if ((gate.def.kind === "pmos" && gate.pin.id === "g") || (gate.def.kind === "pnp" && gate.pin.id === "b")) {
          const [more, npn] = add(circuit, "npn", part.id);
          const [next, base] = add(more, "resistor", part.id, { values: { ohms: 1000 } });
          const move = (at: string) => (at === ref ? `${npn.id}.c` : at);
          say("npnBetween", { pin, part: { part: gate.part.id } }, join(join(join({ ...next, wires: next.wires.map((wire) => ({ ...wire, a: move(wire.a), b: move(wire.b) })) }, ref, `${base.id}.1`), `${base.id}.2`, `${npn.id}.b`), `${npn.id}.e`, `${part.id}.${def.minus}`));
        }
        // A load that hangs between a higher plus and the pin itself: the transistor takes the place of the pin.
        if (!high.has(net) && past(net, "").every(({ far }) => far === undefined || !high.has(far) || graph.nets[net].some((node) => node.def.output)) && [net, ...past(net, "").map((item) => item.far)].some((spot) => spot !== undefined && graph.nets[spot].some((node) => node.def.output))) {
          const [more, npn] = add(circuit, "npn", part.id);
          const [next, base] = add(more, "resistor", part.id, { values: { ohms: 1000 } });
          const load = [net, ...past(net, "").map((item) => item.far)].flatMap((spot) => (spot === undefined ? [] : graph.nets[spot])).find((node) => node.def.output)!;
          const move = (at: string) => (at === ref ? `${npn.id}.c` : at);
          say("npnBetween", { pin, part: { part: load.part.id } }, join(join(join({ ...next, wires: next.wires.map((wire) => ({ ...wire, a: move(wire.a), b: move(wire.b) })) }, ref, `${base.id}.1`), `${base.id}.2`, `${npn.id}.b`), `${npn.id}.e`, `${part.id}.${def.minus}`));
        }
        // The resistor that pulls it up goes to the wrong plus.
        for (const { node, far } of past(net, "")) if (far !== undefined && high.has(far) && far !== graph.netOf(part.id, chipOf(part.kind).rail)) {
          const end = `${node.part.id}.${node.pin.id === "1" ? "2" : "1"}`;
          say("moveWire", { pin: { part: node.part.id, pin: end.split(".")[1] }, to: { part: part.id, pin: chipOf(part.kind).rail } }, join({ ...circuit, wires: circuit.wires.filter((wire) => wire.a !== end && wire.b !== end) }, end, rail));
        }
        for (const [top, bottom] of [[1000, 1800], [10000, 10000], [10000, 4700], [10000, 2200]]) {
          const [next, low] = add(inSeries(circuit, ref, "resistor", { values: { ohms: top } }), "resistor", part.id, { values: { ohms: bottom } });
          say("divider", { pin, ohms: amount(top, "Ω"), low: amount(bottom, "Ω") }, join(join(next, `${low.id}.1`, ref), `${low.id}.2`, `${part.id}.${def.minus}`));
        }
      }
    }
    // A coil or a motor straight on a pin asks for more than the pin can give: a transistor carries it, and the pin only says when.
    if (reason === "pin" && overloaded && finding.pin && def.group === "board") {
      const net = graph.netOf(part.id, finding.pin);
      const ref = `${part.id}.${finding.pin}`;
      const pin = { part: part.id, pin: finding.pin };
      const ground = `${part.id}.${def.minus}`;
      const { high, low } = polesOf(graph);
      // Everything with a coil that hangs on this pin, and where its other end goes.
      const hung = (net === undefined ? [] : graph.nets[net]).filter((node, at, all) => node.part.id !== part.id && (node.def.coil ?? []).some((pair) => pair.includes(node.pin.id)) && all.findIndex((other) => other.part.id === node.part.id) === at).map((node) => {
        const other = node.def.coil!.find((pair) => pair.includes(node.pin.id))!.find((id) => id !== node.pin.id)!;
        return { id: node.part.id, ref: node.ref, end: `${node.part.id}.${other}`, far: graph.netOf(node.part.id, other) };
      }).filter((item) => item.far !== undefined && item.far !== net);
      // A small transistor for what is light, and a MOSFET that a pin can turn on fully for what takes more than that carries.
      const model = chipOf(part.kind).volts >= 4.5 ? "IRLZ44N" : "AO3400A";
      const switchOn = (from: Circuit, kind: "npn" | "nmos") => {
        if (kind === "npn") {
          const [more, npn] = add(from, "npn", part.id, { options: { model: "PN2222A" } });
          const [next, base] = add(more, "resistor", part.id, { values: { ohms: 1000 } });
          return { circuit: next, top: `${npn.id}.c`, drive: (now: Circuit) => join(join(join(now, ref, `${base.id}.1`), `${base.id}.2`, `${npn.id}.b`), `${npn.id}.e`, ground) };
        }
        const [more, fet] = add(from, "nmos", part.id, { options: { model } });
        const [next, gate] = add(more, "resistor", part.id, { values: { ohms: 220 } });
        const [all, down] = add(next, "resistor", part.id, { values: { ohms: 10000 } });
        return { circuit: all, top: `${fet.id}.d`, drive: (now: Circuit) => join(join(join(join(join(now, ref, `${gate.id}.1`), `${gate.id}.2`, `${fet.id}.g`), `${fet.id}.s`, ground), `${down.id}.1`, `${fet.id}.g`), `${down.id}.2`, ground) };
      };
      const load = hung[0];
      if (load && net !== undefined && high.has(load.far!)) for (const kind of ["npn", "nmos"] as const) {
        const on = switchOn(circuit, kind);
        const move = (at: string) => (at === ref ? on.top : at);
        // Switched off, a coil pushes its current on. Without a diode across it that goes through the transistor.
        const guarded = graph.parts.some((item) => ["diode", "schottky"].includes(item.def.kind) && graph.netOf(item.part.id, "k") === load.far && graph.netOf(item.part.id, "a") === net);
        const [all, diode] = guarded ? [on.circuit, null] : add(on.circuit, "schottky", load.id);
        const moved = on.drive({ ...all, wires: all.wires.map((wire) => ({ ...wire, a: move(wire.a), b: move(wire.b) })) });
        const to = graph.nets[load.far!].find((node) => node.pin.role === "give" || node.pin.role === "plus") ?? graph.nets[load.far!].find((node) => node.ref === load.end)!;
        say(`${kind === "npn" ? "npn" : "fet"}Between${diode ? "Diode" : ""}`, { pin, part: { part: load.id }, ...(kind === "nmos" ? { model } : {}), ...(diode ? { to: { part: to.part.id, pin: to.pin.id } } : {}) }, diode ? join(join(moved, `${diode.id}.k`, load.end), `${diode.id}.a`, load.ref) : moved, [load.id]);
      } else if (load && net !== undefined && low.has(load.far!)) {
        // They hang between the pin and minus. Each moves up to plus with the transistor below it, and what lay across it stays across it: its diode, a capacitor.
        // All else that is on the pin stays there: a lamp that shows the pin is on, a resistor that holds it low.
        const taken = new Set<string>();
        const loads = hung.filter((item) => low.has(item.far!)).map((item) => {
          const across = graph.parts.filter(({ part: other, def: kind, pins }) => ["diode", "schottky", "cap"].includes(kind.kind) && !taken.has(other.id) && pins.length === 2 && pins.every((leg) => [net, item.far].includes(graph.netOf(other.id, leg.id))) && graph.netOf(other.id, pins[0].id) !== graph.netOf(other.id, pins[1].id));
          for (const { part: other } of across) taken.add(other.id);
          const legs = (at: number) => across.map(({ part: other, pins }) => `${other.id}.${pins.find((leg) => graph.netOf(other.id, leg.id) === at)!.id}`);
          // Switched off, a coil pushes its current on. Without a diode across it that goes through the transistor.
          const guarded = across.some(({ part: other, def: kind }) => kind.kind !== "cap" && graph.netOf(other.id, "k") === net);
          return { ...item, upper: legs(net), lower: legs(item.far!), guarded };
        });
        const build = (kind: "npn" | "nmos", feed: string, groups: (typeof loads)[]) => {
          let now = circuit;
          const made = groups.map((group) => {
            const on = switchOn(now, kind);
            const [next, diode] = group.every((item) => item.guarded) ? [on.circuit, null] : add(on.circuit, "schottky", group[0].id);
            now = next;
            return { group, on, diode };
          });
          let next = detach(now, graph, loads.flatMap((item) => [item.ref, item.end, ...item.upper, ...item.lower]));
          for (const { group, on, diode } of made) {
            for (const item of group) next = [...item.lower, item.end].reduce((all, leg) => join(all, leg, on.top), [...item.upper, item.ref].reduce((all, leg) => join(all, leg, feed), next));
            if (diode) next = join(join(next, `${diode.id}.k`, group[0].ref), `${diode.id}.a`, on.top);
            next = on.drive(next);
          }
          return { circuit: next, diode: made.some((item) => item.diode) };
        };
        const names = loads.map((item): Ref | Msg => ({ part: item.id })).reduceRight((rest, item) => text("two", { a: item, b: rest }));
        for (const feed of new Set([...boardFeeds("none"), ...ownFeeds])) {
          const to = { part: feed.split(".")[0], pin: feed.split(".")[1] };
          const about = loads.map((item) => item.id);
          for (const kind of ["npn", "nmos"] as const) for (const each of kind === "npn" && loads.length > 1 ? [false, true] : [false]) {
            const made = build(kind, feed, each ? loads.map((item) => [item]) : [loads]);
            const more: Record<string, string> = kind === "nmos" ? { model } : {};
            if (loads.length === 1) say(`${kind === "npn" ? "npn" : "fet"}Low${made.diode ? "Diode" : ""}`, { pin, part: names, to, ...more }, made.circuit, about);
            else say(`${kind === "npn" ? "npn" : "fet"}Low${each ? "Each" : "All"}`, { pin, parts: names, to, diode: made.diode ? text(each ? "diodeEach" : "diodeAll", { to }) : "", ...more }, made.circuit, about);
          }
        }
      }
    }
    // A knob that moves nothing: its middle leg to the pin that reads it, its outer legs to the board's own voltage and to minus.
    if (what === "knobDead" && def.kind === "knob" && finding.goes?.length) {
      const [id, to] = finding.goes[0].split(".");
      const spec = BOARDS[circuit.parts.find((item) => item.id === id)?.kind ?? ""];
      if (spec) {
        // A pin reads up to the voltage its chip runs on, so that is where the upper end goes: 5 V on an Uno, 3.3 V on the others.
        const up = spec.five && spec.logic > 4 ? spec.five : spec.three;
        const bare = detach(circuit, graph, ["1", "wiper", "2"].map((leg) => `${part.id}.${leg}`));
        const next = [[`${part.id}.wiper`, `${id}.${to}`], [`${part.id}.1`, `${id}.${up}`], [`${part.id}.2`, `${id}.${spec.gnd}`]].reduce((all, [from, at]) => join(all, from, at), bare);
        say("knobWire", { ...me, pin: { part: id, pin: to }, plus: { part: id, pin: up }, minus: { part: id, pin: spec.gnd } }, next, [part.id]);
      }
    }
    // The board's own regulator turns too much into heat. Fewer volts where its power comes in, where what feeds it can be set: an Uno
    // is made for 7 V and more there, a board with 3.3 V logic for 5 V.
    if (what === "limit" && (reason === "five" || reason === "regulator") && def.group === "board" && BOARDS[part.kind]) {
      const into = graph.netOf(part.id, BOARDS[part.kind].feed);
      const bench = into === undefined ? undefined : sources.find((item) => item.part.kind === "bench" && graph.netOf(item.part.id, "plus") === into);
      const made = REGULATOR[part.kind];
      const shown = (finding.text.vars?.now as Amount | undefined)?.n;
      if (bench && made && shown !== undefined) {
        // All the current that goes through it, from what the finding shows. A voltage is offered only where that leaves it a sixth to spare,
        // so that it also holds when everything is pushed to the worst.
        const through = reason === "five" ? shown + BOARDS[part.kind].own : shown / Math.max(0.1, bench.part.values.volts - made.makes);
        for (const volts of part.kind === "uno" ? [9, 7.5, 7, 6.5] : [5]) if (volts < bench.part.values.volts - 0.01 && (volts - made.makes) * through <= 0.85 * made.watts) say("feedLess", { ...me, supply: { part: bench.part.id }, volts: amount(volts, "V") }, setPart(circuit, bench.part.id, { volts }), [part.id]);
      }
    }
    // The pin for 5 V of a board cannot carry what moves. That gets a supply of its own, and shares only the minus with the board.
    if (reason === "five" && overloaded && finding.pin && def.group === "board" && !shorted) {
      const net = graph.netOf(part.id, finding.pin);
      // So does the pin of a motor driver through which its motor is fed: the first of its supply pins. The one for its logic takes little and stays on the board.
      const drives = (node: (typeof graph.nets)[number][number]) => node.def.group === "drive" && !node.def.pins(node.part).some((pin) => pin.role === "give") && node.def.pins(node.part).find((pin) => pin.role === "plus")?.id === node.pin.id;
      // And so do many lights in a row: a strip of colour lights takes up to 60 mA for each of them, and a block of 64 as much as a small motor.
      const lights = (node: (typeof graph.nets)[number][number]) => (node.def.kind === "strip" || node.def.kind === "matrix") && node.pin.role === "plus";
      const takes = (net === undefined ? [] : graph.nets[net]).filter((node) => node.part.id !== part.id && ((node.def.group === "move" && node.pin.role === "plus") || drives(node) || lights(node) || (node.def.coil ?? []).some((pair) => pair.includes(node.pin.id))));
      // Where none of those is on it, whatever else hangs on the pin is what takes too much, and all of it goes.
      const hungry = takes.length ? takes : (net === undefined ? [] : graph.nets[net]).filter((node) => node.part.id !== part.id && node.def.group !== "board");
      const ends = new Set(hungry.flatMap((node) => (node.def.coil ?? []).filter((pair) => pair.includes(node.pin.id)).map((pair) => graph.netOf(node.part.id, pair.find((id) => id !== node.pin.id)!))));
      // The diode or capacitor across a coil goes where the coil goes.
      const across = graph.parts.flatMap(({ part: other, def: kind, pins }) => (["diode", "schottky", "cap"].includes(kind.kind) && pins.length === 2 && pins.some((leg) => graph.netOf(other.id, leg.id) === net) && pins.some((leg) => graph.netOf(other.id, leg.id) !== net && ends.has(graph.netOf(other.id, leg.id))) ? [`${other.id}.${pins.find((leg) => graph.netOf(other.id, leg.id) === net)!.id}`] : []));
      // And the capacitor beside a driver, from that pin to its minus, stays beside it.
      const beside = hungry.filter(drives).flatMap((node) => {
        const grounds = new Set(node.def.pins(node.part).filter((pin) => pin.role === "minus").map((pin) => graph.netOf(node.part.id, pin.id)));
        return graph.parts.flatMap(({ part: other, def: kind, pins }) => (kind.kind === "cap" && pins.length === 2 && pins.some((leg) => graph.netOf(other.id, leg.id) === net) && pins.some((leg) => graph.netOf(other.id, leg.id) !== net && grounds.has(graph.netOf(other.id, leg.id))) ? [`${other.id}.${pins.find((leg) => graph.netOf(other.id, leg.id) === net)!.id}`] : []));
      });
      const moved = [...new Set([...hungry.map((node) => node.ref), ...across, ...beside])];
      const names = hungry.length ? [...new Set(hungry.map((node) => node.part.id))].map((id): Ref | Msg => ({ part: id })).reduceRight((rest, item) => text("two", { a: item, b: rest })) : null;
      const feed = (plus: string, minus: string, from: Circuit) => {
        const fed = moved.reduce((all, leg) => join(all, leg, plus), detach(from, graph, moved));
        const [a, b] = [minus, `${part.id}.${def.minus}`].map((leg) => graph.netOf(leg.split(".")[0], leg.split(".")[1]));
        return a !== undefined && a === b ? fed : join(fed, minus, `${part.id}.${def.minus}`);
      };
      const vars = { parts: names ?? "", from: { part: part.id, pin: finding.pin }, to: { part: part.id, pin: def.minus! } };
      // A supply that is there already comes first.
      if (names) for (const { part: own } of sources) {
        const kind = partDef(own.kind, circuit.own);
        if (kind?.group === "power" && graph.netOf(own.id, kind.plus!) !== net) say("ownThis", { ...vars, supply: { part: own.id } }, feed(`${own.id}.${kind.plus}`, `${own.id}.${kind.minus}`, circuit), hungry.map((node) => node.part.id));
      }
      if (names) for (const [kind, options] of [["usb", { most: "1.5" }], ["usb", { most: "3" }], ["aa", { cells: "4" }], ...BIG_SUPPLIES.map((most) => ["bench", { most: String(most) }] as const)] as const) {
        const [next, fresh] = add(circuit, kind, hungry[0].part.id, kind === "bench" ? { values: { volts: 5, most: Number(options.most) } } : { options });
        const wired = feed(`${fresh.id}.plus`, `${fresh.id}.minus`, next);
        say(kind === "usb" ? "ownUsb" : kind === "bench" ? "ownBig" : "ownCells", "cells" in options ? { ...vars, count: Number(options.cells) } : { ...vars, amps: amount(Number(options.most), "A") }, wired, hungry.map((node) => node.part.id));
      }
    }
    // Fed from a pin that carries a signal: it goes to a supply instead.
    if (what === "fedByPin" && finding.pin) {
      const ref = `${part.id}.${finding.pin}`;
      for (const feed of new Set([...boardFeeds("last"), ...ownFeeds])) say("moveWire", { pin: { part: part.id, pin: finding.pin }, to: { part: feed.split(".")[0], pin: feed.split(".")[1] } }, join(detach(circuit, graph, [ref]), ref, feed), [part.id]);
    }
    // A P-channel or PNP on the plus side that the pin of a board cannot shut: an NPN stage pulls its gate down, and a resistor pulls it up to where its S is.
    if (what === "neverOff" && (def.kind === "pmos" || def.kind === "pnp")) {
      const [gate, home] = def.kind === "pmos" ? ["g", "s"] : ["b", "e"];
      const [at, plus] = [graph.netOf(part.id, gate), graph.netOf(part.id, home)];
      const near = at === undefined ? [] : [at, ...graph.nets[at].filter((node) => node.def.kind === "resistor").map((node) => graph.netOf(node.part.id, node.pin.id === "1" ? "2" : "1"))];
      const from = near.flatMap((net) => (net === undefined ? [] : graph.nets[net])).find((node) => node.def.group === "board" && node.pin.role === "both");
      if (from && plus !== undefined) {
        const [more, npn] = add(circuit, "npn", part.id);
        const [next, base] = add(more, "resistor", part.id, { values: { ohms: 1000 } });
        const [all, up] = add(next, "resistor", part.id, { values: { ohms: 10000 } });
        const move = (ref: string) => (ref === from.ref ? `${npn.id}.c` : ref);
        const held = near[0] !== undefined && graph.nets[near[0]].some((node) => node.def.kind === "resistor" && graph.netOf(node.part.id, node.pin.id === "1" ? "2" : "1") === plus);
        const wired = join(join(join({ ...all, wires: all.wires.map((wire) => ({ ...wire, a: move(wire.a), b: move(wire.b) })) }, from.ref, `${base.id}.1`), `${base.id}.2`, `${npn.id}.b`), `${npn.id}.e`, `${from.part.id}.${from.def.minus}`);
        const drop = (id: string) => ({ ...wired, parts: wired.parts.filter((item) => item.id !== id) });
        say(held ? "npnBetween" : "npnBetweenUp", { pin: { part: from.part.id, pin: from.pin.id }, part: { part: part.id } }, held ? drop(up.id) : join(join(wired, `${up.id}.1`, `${part.id}.${gate}`), `${up.id}.2`, `${part.id}.${home}`));
      }
    }
    // More volts than it can take, sent back by its own motor: a big capacitor takes that up.
    if (reason === "volts" && overloaded && def.group === "drive") {
      const plus = def.pins(part).find((pin) => pin.role === "plus" && graph.netOf(part.id, pin.id) !== undefined);
      const minus = def.pins(part).find((pin) => pin.role === "minus" && graph.netOf(part.id, pin.id) !== undefined);
      if (plus && minus) for (const farads of [1e-4, 4.7e-4, 1e-3]) {
        const [next, cap] = add(circuit, "cap", part.id, { values: { farads, rated: 50 }, options: { type: "can" } });
        say("addBulk", { ...me, now: amount(farads, "F") }, join(join(next, `${cap.id}.1`, `${part.id}.${plus.id}`), `${cap.id}.2`, `${part.id}.${minus.id}`));
      }
    }
    // A chip on more volts than it can take gets its own 5 V.
    const fed = def.pins(part).find((pin) => pin.role === "plus")?.id;
    if (reason === "volts" && overloaded && (def.group === "chip" || def.group === "sense" || def.kind === "servo") && fed && graph.netOf(part.id, fed) !== undefined && minusRef) {
      const [next, reg] = add(circuit, "reg5", part.id);
      const move = (at: string) => (at === `${part.id}.${fed}` ? `${reg.id}.in` : at);
      say("ownFive", me, join(join({ ...next, wires: next.wires.map((wire) => ({ ...wire, a: move(wire.a), b: move(wire.b) })) }, `${reg.id}.out`, `${part.id}.${fed}`), `${reg.id}.gnd`, minusRef));
    }
    if (def.kind === "resistor" && overloaded) for (const watts of ["0.5", "1", "5"]) if (Number(watts) > Number(part.options.watts)) say("watts", { ...me, now: amount(Number(watts), "W") }, setPart(circuit, part.id, {}, { watts }));
    // Between two pairs of transistors the current goes both ways, and a diode across the coil would be a short in one of them.
    const bothWays = (def.coil ?? []).length === 1 && turnsRound(graph, part, def.coil![0]) || (def.coil ?? []).length === 1 && def.coil![0].every((pin) => { const net = graph.netOf(part.id, pin); return net !== undefined && graph.nets[net].filter((node) => node.def.group === "switch" && node.pin.role === "end" && node.part.id !== part.id).length > 1; });
    if ((what === "noFlyback" || what === "noFlybackContact") && bothWays && plusRef && minusRef) {
      let next = circuit;
      for (const pin of def.coil![0]) for (const [a, k] of [[`${part.id}.${pin}`, plusRef], [minusRef, `${part.id}.${pin}`]]) {
        const [more, diode] = add(next, "schottky", part.id);
        next = join(join(more, `${diode.id}.a`, a), `${diode.id}.k`, k);
      }
      say("fourDiodes", me, next);
    } else if (what === "noFlyback") {
      for (const [a, b] of def.coil ?? []) for (const [k, other] of [[a, b], [b, a]]) {
        const [next, diode] = add(circuit, "schottky", part.id);
        say("addDiode", me, join(join(next, `${diode.id}.k`, `${part.id}.${k}`), `${diode.id}.a`, `${part.id}.${other}`));
      }
    }
    if (what === "noFlybackContact" && !bothWays) {
      const [next, diode] = add(circuit, "schottky", part.id);
      for (const [a, b] of def.coil ?? []) say("addDiode", me, join(join(next, `${diode.id}.k`, `${part.id}.${a}`), `${diode.id}.a`, `${part.id}.${b}`));
    }
    if (what === "noCap" && finding.pin) {
      const minus = def.pins(part).find((pin) => pin.role === "minus")!;
      const [next, cap] = add(circuit, "cap", part.id);
      say("addCap", me, join(join(next, `${cap.id}.1`, `${part.id}.${finding.pin}`), `${cap.id}.2`, `${part.id}.${minus.id}`));
    }
    if (what === "floating" && finding.pin && graph.netOf(part.id, finding.pin) === undefined) {
      // No wire at all. It most likely belongs with something that is neither plus nor minus.
      const { high, low } = polesOf(graph, undefined, true);
      graph.nets.forEach((nodes, net) => {
        if (high.has(net) || low.has(net) || nodes.length < 2 || nodes.some((node) => node.part.id === part.id)) return;
        const to = nodes.find((node) => node.pin.role !== "end") ?? nodes[0];
        say("joinPin", { pin: { part: part.id, pin: finding.pin! }, to: { part: to.part.id, pin: to.pin.id } }, join(circuit, `${part.id}.${finding.pin}`, to.ref));
      });
    }
    if (what === "floating" && !finding.goes && finding.pin && minusRef) {
      const [next, pull] = add(circuit, "resistor", part.id, { values: { ohms: 10000 } });
      const pin = { pin: { part: part.id, pin: finding.pin } };
      // An output that can only pull down needs something to pull against.
      // RESET stops a chip when it is low, so it is held up.
      const stops = /^(reset|sleep|stby)$/.test(finding.pin);
      if (!stops && !/needsPull(?:Up|Plus|PlusCode)$/.test(finding.text.key)) say("pullDown", pin, join(join(next, `${pull.id}.1`, `${part.id}.${finding.pin}`), `${pull.id}.2`, minusRef));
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
    // With more on it than its sheet allows, the most its sheet allows comes first.
    const most = (finding.text.vars?.max as { n: number } | undefined)?.n ?? 0;
    const place = most > 0 ? 10 ** (2 - Math.floor(Math.log10(most))) : 1;
    const allowed = what === "limit" && reason === "load" && most > 0 ? [Math.floor(most * (1 + 1e-6) * place) / place] : [];
    if ((what === "tooHeavy" || what === "slips" || allowed.length) && against) for (const less of [...allowed, ...[0.3 * against.max, 0.5 * part.values.against, 0.1 * against.max, 0.05 * against.max].map((force) => Number(force.toPrecision(2)))]) {
      if (less > 0 && less < part.values.against) say("lighterTo", { ...me, now: amount(less, against.unit) }, setPart(circuit, part.id, { against: less }));
    }
    // Fed from a pin of a board that gives too little for it, as the 3.3 V does for a servo: its + goes to a pin that gives more.
    if (what === "tooLittle" || what === "tooHeavy" || what === "module.dark") for (const leg of def.pins(part).filter((item) => item.role === "plus")) {
      const net = graph.netOf(part.id, leg.id);
      const from = net === undefined ? undefined : graph.nets[net].find((node) => node.def.group === "board" && node.pin.role === "give");
      const ref = `${part.id}.${leg.id}`;
      if (from) for (const feed of new Set([...boardFeeds("none"), ...ownFeeds])) if (feed !== from.ref) say("moveWire", { pin: { part: part.id, pin: leg.id }, to: { part: feed.split(".")[0], pin: feed.split(".")[1] } }, join(detach(circuit, graph, [ref]), ref, feed), [part.id]);
    }
    if (what === "lowSupply" || what === "headroom" || what === "tooHeavy" || what === "dim" || what === "tooLittle") higher();
    if ((what === "headroom" || (overloaded && !shorted)) && def.kind === "reg5") say("buck", me, setPart(circuit, part.id, { volts: 5 }, {}, "buck"));
    if (what === "headroom" && def.kind === "reg5") say("boost", me, setPart(circuit, part.id, { volts: 5 }, {}, "boost"));
    if (reason === "supply" || what === "tripped" || what === "sags" || what === "givesWay" || what === "dropsOut" || what === "fuse" || what === "code.dips" || what === "code.lowVolts") stronger();
    // A supply asked for a few times what it can give by one or two lights: a larger resistor beside the light does it too, where a stronger supply would be too much for the light.
    if (reason === "supply" && (finding.used ?? 0) > 1) {
      const lit = graph.parts.filter((item) => item.def.kind === "led").flatMap((item) => { const beside = besideOf(item.part.id); return beside ? [beside.part] : []; });
      if (lit.length <= 2) for (const near of lit) for (const ohms of new Set([1, 1.5, 2.2, 3.3, 4.7].map((times) => standard(near.values.ohms * finding.used! * times)))) say("biggerResistor", { part: { part: near.id }, ohms: amount(ohms, "Ω") }, setPart(circuit, near.id, { ohms }));
    }
    const mine = finding.pin ?? finding.id.split(".").pop()!;
    if (finding.goes) for (const to of finding.goes) say("joinPin", { pin: { part: part.id, pin: mine }, to: { part: to.split(".")[0], pin: to.split(".")[1] } }, join(circuit, `${part.id}.${mine}`, to));
    if (what === "module.noCard") say("cardIn", me, setPart(circuit, part.id, {}, { card: "yes" }));
    if (what === "module.address") for (const address of def.options.find((item) => item.key === "address")?.values ?? []) if (address !== part.options.address) say("address", { ...me, now: address }, setPart(circuit, part.id, {}, { address }));
    if (what === "module.pullStrong") say("biggerResistor", { ...me, ohms: amount(4700, "Ω") }, setPart(circuit, part.id, { ohms: 4700 }));
    if (what === "module.crossed") say("swapPins", { a: { part: part.id, pin: "sda" }, b: { part: part.id, pin: "scl" } }, swap(circuit, part.id, "sda", "scl"));
    if (finding.swaps) { const [a, b] = finding.swaps; say("swapPins", { a: { part: part.id, pin: a }, b: { part: part.id, pin: b } }, swap(circuit, part.id, a, b)); }
    // Letters that are there but not to be seen: the knob goes towards the side where its contrast pin comes near minus. Without a knob, that pin goes to minus itself.
    if (what === "contrast") {
      const knobs = graph.nets[graph.netOf(part.id, "v0") ?? -1]?.filter((node) => node.def.kind === "knob").map((node) => node.part) ?? [];
      for (const knob of knobs) for (const turn of [10, 90, 0, 100]) say("turnTo", { part: { part: knob.id }, now: amount(turn, "%") }, setPart(circuit, knob.id, { turn }), [knob.id, part.id]);
      // Where it hangs on plus now, joining it to minus as well would be a short: it comes off first, and what was wired on by way of it stays joined.
      if (!knobs.length) say(graph.netOf(part.id, "v0") === undefined ? "joinPin" : "offThenJoin", { pin: { part: part.id, pin: "v0" }, to: { part: part.id, pin: "vss" } }, join(detach(circuit, graph, [`${part.id}.v0`]), `${part.id}.v0`, `${part.id}.vss`));
    }
    if (what === "module.shiftBus") say("shiftKind", { part: called(circuit, part.id), kind: msg("circuit.part.levels") }, setPart(circuit, part.id, {}, {}, "levels"));
    if (what === "module.shiftFast") say("shiftKind", { part: called(circuit, part.id), kind: msg("circuit.part.levelsFast") }, setPart(circuit, part.id, {}, {}, "levelsFast"));
    // The part on the page is of another type than the code takes it for. Which of the two is right, only the person knows.
    if (what === "module.otherType" || what === "module.otherSize") { const { told, has } = finding.text.vars as { told: string; has: string }; say("partType", { ...me, told, has }, setPart(circuit, part.id, {}, { [what === "module.otherType" ? "type" : "rows"]: told })); }
    // The resistor of a probe that goes to minus: its far end goes to plus.
    if (what === "module.pullDown" && finding.move) {
      const { from, to } = finding.move;
      say("pullOtherEnd", { part: { part: from.split(".")[0] }, to: { part: to.split(".")[0], pin: to.split(".")[1] } }, join(detach(circuit, graph, [from]), from, to), [part.id]);
    }
    // Two parts at one address: the one that has a pin or a jumper for it gets the other address. The code has to call it there too.
    if (what === "module.sameAddress") { const now = String(finding.text.vars?.now ?? ""); if (now) say("otherAddress", { ...me, now }, setPart(circuit, part.id, {}, { address: now }), [part.id]); }
    if (what === "module.needsPull" && graph.netOf(part.id, "vcc") !== undefined) {
      const [next, pull] = add(circuit, "resistor", part.id, { values: { ohms: 4700 } });
      say("pullWith", { ohms: amount(4700, "Ω"), pin: { part: part.id, pin: "dq" }, to: { part: part.id, pin: "vcc" } }, join(join(next, `${pull.id}.1`, `${part.id}.dq`), `${pull.id}.2`, `${part.id}.vcc`));
    }
    if (what === "noGuard") say("guard", me, setPart(circuit, part.id, {}, { guard: "yes" }));
    if (what === "limitZero" || (what === "limit" && def.kind === "driverLimit")) {
      const near = graph.nets[graph.netOf(part.id, "ilim") ?? -1]?.find((node) => node.def.kind === "resistor");
      if (near) for (const ohms of [47000, 68000, 100000, 150000]) say("limitResistor", { part: { part: near.part.id }, ohms: amount(ohms, "Ω"), amps: amount(64000 / ohms, "A") }, setPart(circuit, near.part.id, { ohms }));
      else for (const ohms of [47000, 100000]) {
        const [next, set] = add(circuit, "resistor", part.id, { values: { ohms } });
        say("limitAdd", { ...me, ohms: amount(ohms, "Ω"), amps: amount(64000 / ohms, "A") }, join(join(next, `${set.id}.1`, `${part.id}.ilim`), `${set.id}.2`, `${part.id}.gnd`));
      }
    }
    // A small motor driver that carries more than it can take, or gets too hot of it, as with its motor held still: a stronger one from the catalog in its place.
    if ((what === "limit" || what === "broke") && (reason === "amps" || reason === "heat") && def.kind === "driver1") for (const [kind, most, pins] of STRONGER) {
      const next = inPlace(circuit, part.id, kind, pins);
      const vars = { part: called(circuit, part.id), kind: msg(`circuit.part.${kind}`), amps: amount(most, "A") };
      if (kind === "driver2") {
        // Its logic has a pin of its own, and two more keep it awake and on. They go to the pin that feeds the board's own logic, where a board tells it what to do.
        const board = ["ia", "ib"].flatMap((pin) => graph.nets[graph.netOf(part.id, pin) ?? -1] ?? []).find((node) => node.def.group === "board" && node.def.rail);
        const to = board ? `${board.part.id}.${board.def.rail}` : `${part.id}.vm`;
        const wired = ["vcc", "stby", "pwma"].reduce((made, pin) => join(made, `${part.id}.${pin}`, to), next);
        say(board ? "strongerTwo" : "strongerTwoSame", board ? { ...vars, to: { part: board.part.id, pin: board.def.rail! } } : vars, wired, [part.id]);
      } else for (const ohms of LIMIT_OHMS) {
        const [made, set] = add(next, "resistor", part.id, { values: { ohms } });
        say("strongerLimit", { ...vars, ohms: amount(ohms, "Ω"), most: amount(64000 / ohms, "A") }, join(join(made, `${set.id}.1`, `${part.id}.ilim`), `${set.id}.2`, `${part.id}.gnd`), [part.id]);
      }
    }
    // A board that signals with more volts than an input of a module survives: a level shifter between the two, fed from both sides.
    // The one with transistors carries the two-wire bus, the fast one what is quicker than that; whichever the test then passes is offered.
    if (reason === "pinVolts" && overloaded && def.look === "module") {
      const met = def.pins(part).filter((pin) => pin.role === "in" || pin.role === "both").flatMap((pin) => {
        const from = graph.nets[graph.netOf(part.id, pin.id) ?? -1]?.find((node) => node.def.group === "board" && node.pin.role === "both" && (BOARDS[node.part.kind]?.logic ?? 0) > 3.6);
        return from ? [{ pin, from }] : [];
      });
      const board = met[0]?.from.part;
      const spec = board && BOARDS[board.kind];
      if (board && spec?.five && met.every((one) => one.from.part.id === board.id)) for (const [kind, count] of [["levels", 4], ["levelsFast", 8]] as const) {
        if (met.length > count) continue;
        const [made, shift] = add(circuit, kind, part.id);
        const loose = detach(made, graph, met.map(({ pin }) => `${part.id}.${pin.id}`));
        const fed = [["hv", spec.five], ["lv", spec.three], ["gnd", spec.gnd]].reduce((next, [pin, to]) => join(next, `${shift.id}.${pin}`, `${board.id}.${to}`), loose);
        const next = met.reduce((now, { pin, from }, k) => join(join(now, `${shift.id}.a${k + 1}`, `${part.id}.${pin.id}`), `${shift.id}.b${k + 1}`, from.ref), fed);
        say("shiftBetween", { ...me, board: { part: board.id }, kind: msg(`circuit.part.${kind}`), hv: { part: board.id, pin: spec.five }, lv: { part: board.id, pin: spec.three }, gnd: { part: board.id, pin: spec.gnd } }, next, [part.id]);
      }
    }
    if (what === "jammed") say("unjam", me, setPart(circuit, part.id, {}, { jam: "no" }));
    if (what === "tooHeavy") for (const load of [40, 20]) if (part.values.load > load) say("lighter", { ...me, now: amount(load, "%") }, setPart(circuit, part.id, { load }));
    if (what === "boardIdle") for (const pin of def.pins(part)) if (pin.role === "both" && graph.netOf(part.id, pin.id) !== undefined) say("pinHigh", { pin: { part: part.id, pin: pin.id } }, setPart(circuit, part.id, {}, { [pin.id]: "high" }));
    if (what === "noMinus" && finding.pin && minusRef) say("joinPin", { pin: { part: part.id, pin: finding.pin }, to: { part: minusRef.split(".")[0], pin: minusRef.split(".")[1] } }, join(circuit, `${part.id}.${finding.pin}`, minusRef));
    if (what === "noPlus" && finding.pin) for (const to of [...boardFeeds("first"), plusRef]) if (to) say("joinPin", { pin: { part: part.id, pin: finding.pin }, to: { part: to.split(".")[0], pin: to.split(".")[1] } }, join(circuit, `${part.id}.${finding.pin}`, to));
    if (what === "boardOff") say("cable", me, setPart(circuit, part.id, {}, { usb: "yes" }));
    if (!finding.goes && what === "loose" && (finding.pin ?? finding.id.split(".")[1])) {
      const pin = finding.pin ?? finding.id.split(".")[1];
      const ref = `${part.id}.${pin}`;
      const own = (net: number) => graph.nets[net].some((node) => node.part.id === part.id);
      // A wire from one end of a two-pin part to its other end would only take it out of use.
      const open = (to: string) => { const net = graph.netOf(to.split(".")[0], to.split(".")[1]); return to !== ref && !(def.pins(part).length === 2 && (net === undefined ? to.startsWith(`${part.id}.`) : own(net))); };
      const nets = clearest(graph);
      const ends = graph.parts.flatMap((other) => other.def.pins(other.part).filter((item) => (!item.spare || other.def.kind === "relay" || (other.part.options[item.id] ?? "read") !== "read") && graph.netOf(other.part.id, item.id) === undefined).map((item) => `${other.part.id}.${item.id}`));
      // A pin for the supply can also be fed by a board, from its pin of 3.3 V or of 5 V.
      // What moves something wants the 5 V first.
      const feeds = def.pins(part).find((item) => item.id === pin)?.role === "plus" ? boardFeeds(def.group === "move" ? "last" : "first") : [];
      // A pin that the code names and that nothing is joined to is the likeliest of all, if it is not a pin for the supply that is loose.
      const named = def.group === "board" || ["plus", "minus"].includes(def.pins(part).find((item) => item.id === pin)?.role ?? "") ? [] : graph.parts.flatMap(({ part: board }) => (!runsCode(board) ? [] : Array.from({ length: chipOf(board.kind).ports.length }, (_, n) => n).filter((n) => graph.netOf(board.id, pinId(board.kind, n)) === undefined && mentions(board, n)).map((n) => `${board.id}.${pinId(board.kind, n)}`)));
      for (const to of new Set([...(named.length <= 4 ? named : []), ...feeds, minusRef, plusRef, ...ends, ...nets])) if (to && open(to)) say("joinPin", { pin: { part: part.id, pin }, to: { part: to.split(".")[0], pin: to.split(".")[1] } }, join(circuit, ref, to));
    }
    if (reason === "volts" && overloaded && def.kind === "cap") for (const rated of [16, 25, 50, 100]) if (rated > part.values.rated) say("rated", { ...me, now: amount(rated, "V") }, setPart(circuit, part.id, { rated }));
  }
  // A knob in line that lets too little through, even turned all the way.
  if (["tooLittle", "tooHeavy", "dim"].includes(what)) for (const knob of circuit.parts) if (knob.kind === "knob") for (const share of [10, 100, 1000]) {
    const ohms = Number((knob.values.ohms / share).toPrecision(2));
    if (ohms >= 100) say("smallerKnob", { part: { part: knob.id }, ohms: amount(ohms, "Ω") }, setPart(circuit, knob.id, { ohms }));
  }
  if (["tooLittle", "noVolts", "gateLow", "backwards"].includes(what) && plusRef) for (const nodes of graph.nets) {
    const out = nodes.find((node) => node.pin.role === "pull");
    if (!out || nodes.length < 2) continue;
    for (const ohms of [1000, 10000]) {
      const [next, pull] = add(circuit, "resistor", out.part.id, { values: { ohms } });
      say("pullUpWith", { pin: { part: out.part.id, pin: out.pin.id }, ohms: amount(ohms, "Ω") }, join(join(next, `${pull.id}.1`, out.ref), `${pull.id}.2`, plusRef));
    }
  }
  // When several parts at once seem to be the wrong way round, it is the battery. Tried last: turning the one part that is wrong comes first.
  if (finding.level === "fail" && !["noGround", "noCap"].includes(what)) for (const { part: from, plus, minus } of sources) if (plus !== undefined && minus !== undefined && partDef(from.kind)?.group === "power") {
    const { plus: up, minus: down } = partDef(from.kind)!;
    say("swapSupply", { part: { part: from.id } }, swap(circuit, from.id, up!, down!));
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
  // An output of a driver on plus or minus: one of the wires on it is the one too many. Taking it away must leave the rest working.
  if (what === "outShort" && part && finding.pin) {
    const net = graph.netOf(part.id, finding.pin);
    // The wire from the output itself to a power pin is the one. Without such a wire, each wire on the output is tried.
    const own = `${part.id}.${finding.pin}`;
    const power = (ref: string) => graph.nets[net ?? -1]?.some((node) => node.ref === ref && ["plus", "minus", "give"].includes(node.pin.role)) ?? false;
    const wires = circuit.wires.filter((item) => item.a === own || item.b === own).sort((x, y) => Number(power(y.a) || power(y.b)) - Number(power(x.a) || power(x.b)));
    for (const wire of wires.some((item) => power(item.a) || power(item.b)) ? wires.filter((item) => power(item.a) || power(item.b)) : wires) {
      const [a, b] = [wire.a, wire.b].map((ref) => ({ part: ref.split(".")[0], pin: ref.split(".")[1] }));
      say("cut", { a, b }, { ...circuit, wires: circuit.wires.filter((item) => item !== wire) });
    }
  }
  if (["short", "fight", "tripped", "fuse"].includes(what)) {
    // Which single wire is to blame? Taking it away must leave everything else working.
    const pin = part && def ? graph.netOf(part.id, def.plus ?? def.pins(part)[0].id) : undefined;
    const near = pin === undefined || what === "tripped" || what === "fuse" ? circuit.wires : circuit.wires.filter((wire) => { const [id, name] = wire.a.split("."); return graph.netOf(id, name) === pin; });
    // Two outputs on one wire: the wire that joins the two is the one too many, wherever the part takes its power.
    const fought = what === "fight" ? Number(finding.id.split(":")[1]) : NaN;
    const outs = Number.isInteger(fought) ? (graph.nets[fought] ?? []).filter((node) => node.pin.role === "out").map((node) => node.ref) : [];
    // What a module says, on a pin that the board speaks on itself: it belongs on a pin that the code listens to, and where nothing is joined yet.
    for (const node of outs.length ? graph.nets[fought].filter((one) => one.def.group === "module" || one.def.group === "sense") : []) for (const { part: board } of graph.parts) {
      if (!runsCode(board) || !graph.nets[fought].some((one) => one.part.id === board.id)) continue;
      chipOf(board.kind).ports.forEach((_, n) => {
        const pin = pinId(board.kind, n);
        if (pin === undefined || graph.netOf(board.id, pin) !== undefined || !mentions(board, n)) return;
        say("moveWire", { pin: { part: node.part.id, pin: node.pin.id }, to: { part: board.id, pin } }, join(detach(circuit, graph, [node.ref]), node.ref, `${board.id}.${pin}`), [node.part.id]);
      });
    }
    /**
     * Z17-26: two boards joined TX to TX, and RX to RX, push against each other on one wire and hear nothing on the other.
     * Cutting a wire stops the fight but leaves them mute, so the pair is crossed instead: each board's TX goes to the
     * other's RX, which is how two boards are joined over serial.
     */
    const mouth = (item: CircuitPart, which: 0 | 1) => { const chip = chipOf(item.kind); return chip.serial ? pinId(item.kind, chip.serial[which]) : undefined; };
    const talkers = Number.isInteger(fought) ? (graph.nets[fought] ?? []).filter((node) => node.def.group === "board" && runsCode(node.part) && mouth(node.part, 0) === node.pin.id) : [];
    if (talkers.length === 2) {
      const ears = talkers.map((node) => mouth(node.part, 1));
      const refs = talkers.map((node, k) => [node.ref, `${node.part.id}.${ears[k]}`] as const);
      const joined = refs.every(([, ear], k) => ears[k] !== undefined && graph.netOf(talkers[1 - k].part.id, ears[1 - k]!) === graph.netOf(ear.split(".")[0], ear.split(".")[1]));
      if (joined) say("crossSerial", Object.fromEntries(talkers.flatMap((node, k) => [[k ? "b" : "a", { part: node.part.id, pin: node.pin.id }], [k ? "intoB" : "intoA", { part: node.part.id, pin: ears[k]! }]])),
        join(join(detach(circuit, graph, refs.flat()), refs[0][0], refs[1][1]), refs[1][0], refs[0][1]));
    }
    const between = outs.length > 1 ? circuit.wires.filter((wire) => outs.includes(wire.a) && outs.includes(wire.b)) : [];
    for (const wire of [...between, ...near.filter((wire) => !between.includes(wire))]) {
      const [a, b] = [wire.a, wire.b].map((ref) => ({ part: ref.split(".")[0], pin: ref.split(".")[1] }));
      say("cut", { a, b }, { ...circuit, wires: circuit.wires.filter((item) => item !== wire) });
    }
  }
  return list;
}

/** The same for two circuits that are joined up alike, whichever end each wire starts from. */
const alike = (circuit: Circuit) => JSON.stringify([circuit.parts.map((part) => [part.id, part.kind, part.values, part.options, part.texts]), circuit.wires.map((wire) => [wire.a, wire.b].sort().join()).sort()]);

/** The parts that a change puts in, sets otherwise or wires otherwise. */
function touched(before: Circuit, after: Circuit): Set<string> {
  const set = (circuit: Circuit) => new Map(circuit.parts.map((part) => [part.id, JSON.stringify([part.kind, part.values, part.options])]));
  const wired = (circuit: Circuit) => { const at = new Map<string, string[]>(); for (const wire of circuit.wires) for (const end of [wire.a, wire.b]) at.set(end.split(".")[0], [...(at.get(end.split(".")[0]) ?? []), [wire.a, wire.b].sort().join(" ")]); return new Map([...at].map(([id, list]) => [id, list.sort().join()])); };
  const [was, is, wasWired, isWired] = [set(before), set(after), wired(before), wired(after)];
  return new Set(after.parts.map((part) => part.id).filter((id) => was.get(id) !== is.get(id) || (wasWired.get(id) ?? "") !== (isWired.get(id) ?? "")));
}

function once(fixes: Fix[]): Fix[] {
  const seen = new Set<string>();
  return fixes.filter((fix) => { const keys = [alike(fix.circuit), JSON.stringify(fix.steps ?? fix.text)]; return !keys.some((key) => seen.has(key)) && keys.every((key) => seen.add(key)); });
}

const fails = (report: TestReport) => report.findings.filter((item) => item.level === "fail");
/** Fixes that put in a supply or a switch, which has to be strong enough for what hangs on it. */
const SIZED = /^(replaceSupply|own|npn|fet)/;
/**
 * How much of what a resistor can take it may use, pushed to the worst, for its size to be called big enough: 80 %.
 * It is the room the tests themselves ask for before they call a reading safe (see `burnsLikeWork`), and it keeps a part off the very edge of its rating, where its makers give it the shortest life.
 */
const SIZE_ROOM = 0.8;
/** How many second changes are tried to settle what a first one would let burn. */
const PAIR_TRIES = 8;

/** Fixes that were put into a copy of the circuit, tested again, and helped without breaking anything else. */
export function findFixes(circuit: Circuit, test: TestId, before: TestReport, milliseconds = circuit.parts.some(runsCode) ? 25000 : 12000, tell?: (fixes: Fix[]) => void, /** Gets every test the search runs: the question and the circuit it was asked of. */ tally?: string[]): { fixes: Fix[]; /** Time was up before everything was tried. */ ranOut: boolean } {
  const outer = noted;
  noted = tally ?? outer;
  try { return search(circuit, test, before, milliseconds, tell); } finally { noted = outer; }
}
function search(circuit: Circuit, test: TestId, before: TestReport, milliseconds = circuit.parts.some(runsCode) ? 25000 : 12000, tell?: (fixes: Fix[]) => void, /** This is the look for what is left after a first change. */ second = false): { fixes: Fix[]; /** Time was up before everything was tried. */ ranOut: boolean } {
  // A battery test that failed did so because the circuit does not work.
  if (test === "battery" && before.verdict === "fail") return findFixes(circuit, "work", runTest(circuit, "work"), milliseconds, tell);
  // Building it over and over for each idea would take too long. What the parts must be is told in words. One that does not work as drawn is another matter.
  if (test === "vary") return before.verdict === "fail" && !before.findings.some((item) => item.id.startsWith("vary:")) ? findFixes(circuit, "work", runTest(circuit, "work"), milliseconds, tell) : { fixes: [], ranOut: false };
  const end = clock.now() + milliseconds;
  // One wire in the wrong place can be very slow to follow. Nothing that helps takes much longer than the circuit did.
  runTest(circuit, test, end, false);
  const usual = clock.now() + milliseconds - end;
  // A program that waits for nothing it ever gets is followed in no time, and takes seconds once it has what it waits for. So with code there is more room,
  // and the most for the burn test, which is only asked of a change that is about to be shown.
  const coded = circuit.parts.some(runsCode);
  const room = Math.max(coded ? 4000 : 2000, 10 * usual);
  const burnRoom = Math.max(coded ? 9000 : 2000, 10 * usual);
  const fixes: (Fix & { left?: number; idle?: boolean })[] = [];
  /** What puts everything right comes before what leaves something standing, and that one says what it leaves. */
  const whole = (list: typeof fixes) => [...list.filter((fix) => !fix.leaves?.length), ...list.filter((fix) => fix.leaves?.length)];
  let solved = false;
  // Once there is a wire that puts everything right, one that only silences a warning is no help.
  const best = (): Fix[] => once(whole(fixes)).filter((fix) => !(solved && (((fix as { left?: number }).left && /\/joinPin$/.test(fix.id)) || (fix as { idle?: boolean }).idle))).map((fix) => ({ id: fix.id, finding: fix.finding, text: fix.text, ...(fix.steps ? { steps: fix.steps } : {}), ...(fix.steps && fix.why ? { why: fix.why } : {}), circuit: fix.circuit, ...(fix.leaves?.length ? { leaves: fix.leaves } : {}) }));
  const old = new Set(fails(before).map((item) => item.id));
  const ran = new Set(before.findings.filter((item) => item.id.startsWith("works:")).map((item) => item.id));
  // Taking the power away helps against heat as well, but then nothing works any more.
  // Two findings about one loose pin ask for the same wires. What was tried once is not tried again.
  const known = new Map<string, TestReport>();
  const same = (next: Circuit) => `${alike(next)}${JSON.stringify(next.parts.map((part) => part.code ?? ""))}`;
  const again = (next: Circuit, until: number) => {
    const key = same(next);
    const after = known.get(key) ?? tried(next, test, until);
    if (after) known.set(key, after);
    return after;
  };
  // The same for the question whether it works, which the other tabs ask of what they find.
  const knownWork = new Map<string, TestReport>();
  const working = (next: Circuit) => {
    const key = same(next);
    const after = knownWork.get(key) ?? tried(next, "work", Math.min(end, clock.now() + room), false);
    if (after) knownWork.set(key, after);
    return after;
  };
  // On the other tabs a fix is held against the question whether it works as well: what stops something burning and leaves it standing still is a dead end.
  const firstWork = test === "work" ? null : tried(circuit, "work", Math.min(end, clock.now() + 3000), false);
  const worked = test === "work" || (firstWork?.findings ?? []).filter((item) => item.id.startsWith("works:")).map((item) => item.id);
  const stood = new Set(firstWork ? fails(firstWork).map((item) => item.id) : []);
  // Findings about a pin with nothing on it. A wire that goes somewhere else leaves each of them standing: the one from the wiring, and for a part with two legs the one that says why it does nothing, since with one leg in the air it cannot do anything.
  const now = graphOf(circuit);
  const hanging = fails(before).filter((item) => {
    if (!/^(loose|floating):/.test(item.id) || item.part === undefined || item.pin === undefined || now.netOf(item.part, item.pin) !== undefined) return false;
    const found = now.parts.find((entry) => entry.part.id === item.part);
    return found !== undefined && found.def.kind !== "knob" && (item.id.endsWith(`:${item.part}.${item.pin}`) || found.pins.length === 2);
  });
  const stays = (next: Circuit) => { const then = graphOf(next); return hanging.filter((item) => then.netOf(item.part!, item.pin!) === undefined).length; };
  // What burns as the circuit is now, asked once and only when a change that would be shown burns something. When that cannot be told in time, the change counts as one that burns.
  // The burn test of a change, asked once for each circuit that comes of one.
  const hots = new Map<string, TestReport>();
  const heat = (next: Circuit) => {
    const key = `${alike(next)}${JSON.stringify(next.parts.map((part) => part.code ?? ""))}`;
    const then = hots.get(key) ?? tried(next, "burn", Math.min(end, clock.now() + burnRoom), false);
    if (then) hots.set(key, then);
    return then;
  };
  let burning: Set<string> | null | undefined;
  /** What burns with a change in and did not before, leaving out what is already held against the change. Null when that cannot be told. */
  const scorched = (then: TestReport, said: Finding[] = []): Finding[] | null => {
    const hot = fails(then).filter((item) => !said.some((other) => other.id === item.id));
    if (!hot.length) return [];
    if (burning === undefined) { const was = tried(circuit, "burn", Math.min(end, clock.now() + burnRoom), false); burning = was ? new Set(fails(was).map((item) => item.id)) : null; }
    const now = burning;
    return now === null ? null : hot.filter((item) => !now.has(item.id));
  };
  /**
   * A change that makes something run for the first time may show that something else then gets too much: at once, or only when it is pushed to the worst.
   * This looks one step further, for a second change that settles all of that, so that the two can be offered as one fix. Both tests are run with the two of them in.
   * `extra` is what the first change newly pushes past a limit, `keep` what may go on failing in this test, `ranWith` the test of whether it works with the first change alone.
   * It tries PAIR_TRIES second changes for one first change at most, and all such looks together get a quarter of the time of the whole search.
   * With none found, the first change is shown alone and says what it leaves. That is also so where the only second change would take back part of the first,
   * but for a supply of its own in the place of a pin of the board: see `ownWith`.
   */
  let pairTime = milliseconds / 4;
  // Several findings can lead to the same first change. The look for its second one is taken once.
  const pairs = new Map<string, ReturnType<typeof paired>>();
  const paired = (next: Circuit, first: Msg[], extra: Finding[], all: Finding[], keep: Finding[], ranWith: TestReport): { circuit: Circuit; steps: Msg[]; why: Msg; left: Finding[]; idle: boolean; key: string } | null => {
    const from = clock.now();
    const until = Math.min(end, from + pairTime);
    const each = () => Math.min(until, clock.now() + room);
    const here = new Set(circuit.parts.map((part) => part.id));
    // Read on the design as it is now, the second change may only name parts that are in it already.
    const names = (vars: Msg["vars"] = {}): boolean => Object.values(vars).every((value) => typeof value !== "object" || "u" in value || ("key" in value ? names(value.vars) : here.has(value.part)));
    const within = (found: Finding[], allowed: Finding[]) => found.every((item) => allowed.some((other) => other.id === item.id));
    // And it has to leave in place what the first one put in: its wires, and its parts as it set them.
    // A supply of its own for what the first change has just moved to a pin takes that wire away again. Said as one fix, the two would tell the reader to do a thing and then to undo it.
    const ends = (wire: Circuit["wires"][number]) => [wire.a, wire.b].sort().join(" ");
    const set = (part: CircuitPart) => JSON.stringify([part.kind, part.values, part.options, part.code ?? ""]);
    const [wired, made] = [new Set(circuit.wires.map(ends)), new Map(circuit.parts.map((part) => [part.id, set(part)]))];
    const put = { wires: next.wires.map(ends).filter((wire) => !wired.has(wire)), parts: next.parts.filter((part) => made.get(part.id) !== set(part)) };
    const stay = (both: Circuit) => put.parts.every((part) => both.parts.some((other) => other.id === part.id && set(other) === set(part)));
    const holds = (both: Circuit) => { const wires = new Set(both.wires.map(ends)); return put.wires.every((wire) => wires.has(wire)) && stay(both); };
    // The one case in which the two can be said as one all the same: what the first change joined to a pin of the board gets a supply of its own instead.
    // Then the supply is put in first, and the first change is said with the + of that supply in the place of the pin. Nothing is done and undone.
    const swapped = (vars: Msg["vars"] = {}, pin: Ref, by: Msg | Ref): [Msg["vars"], number] => {
      let count = 0;
      const out = Object.fromEntries(Object.entries(vars).map(([name, value]): [string, typeof value] => {
        if (typeof value !== "object" || "u" in value) return [name, value];
        if ("key" in value) { const [inner, more] = swapped(value.vars, pin, by); count += more; return [name, { ...value, vars: inner }]; }
        if (value.part === pin.part && value.pin === pin.pin) { count += 1; return [name, by]; }
        return [name, value];
      }));
      return [out, count];
    };
    const ownWith = (key: string, vars: Msg["vars"] = {}, both: Circuit, fed: string[] = []): { steps: Msg[]; why: Msg } | null => {
      if (!/^own(This|Usb|Big|Cells)$/.test(key) || !stay(both)) return null;
      const [pin, supply] = [vars.from as Ref, vars.supply as Ref | undefined];
      // Where it hung on that pin before the first change, the second is said as it is: the supply goes where the pin was, which is true of the design as it stands.
      const net = pin.pin === undefined ? undefined : now.netOf(pin.part, pin.pin);
      if (net !== undefined && fed.some((id) => now.nets[net].some((node) => node.part.id === id))) return names(vars) ? { steps: [...first, text(key, vars)], why: text("ownWhy", { from: pin, parts: vars.parts }) } : null;
      const pole = supply ? partDef(circuit.parts.find((part) => part.id === supply.part)?.kind ?? "", circuit.own)?.plus : undefined;
      const plus: Msg | Ref | null = key === "ownUsb" ? text("chargerPlus") : key === "ownBig" ? text("supplyPlus") : key === "ownCells" ? text("cellsPlus") : supply && pole ? { part: supply.part, pin: pole } : null;
      if (!plus) return null;
      // The lines of one change name the same things.
      const [said, count] = swapped(first[0].vars, pin, plus);
      if (!count || !names(said)) return null;
      const supplied = key === "ownUsb" || key === "ownBig" ? text(key === "ownBig" ? "ownAddBig" : "ownAddUsb", { amps: vars.amps, to: vars.to }) : key === "ownCells" ? text("ownAddCells", { count: vars.count, to: vars.to }) : text("ownShare", { supply: supply!, to: vars.to });
      return { steps: [supplied, ...first.map((line) => ({ key: line.key, vars: said }))], why: text("ownWhy", { from: pin, parts: vars.parts }) };
    };
    const running = ranWith.findings.filter((item) => item.id.startsWith("works:"));
    const look = (): ReturnType<typeof paired> => {
      let tries = 0;
      for (const sear of extra) for (const [key, vars, both, about] of drafts(next, sear, all)) {
        if (tries >= PAIR_TRIES || clock.now() >= until) return null;
        if (!fits(both)) continue;
        const said = holds(both) ? (names(vars) ? { steps: [...first, text(key, vars)], why: text("both") } : null) : ownWith(key, vars, both, about);
        if (!said) continue;
        tries += 1;
        // What ran with the first change still has to, and nothing may fail that did not with the first change alone.
        const work = tried(both, "work", each(), false);
        if (work) knownWork.set(same(both), work);
        if (!work || !within(running, work.findings)) continue;
        let stands: Finding[];
        let report: TestReport;
        if (test === "work") {
          [stands, report] = [fails(work), work];
          if (!within(stands, keep)) continue;
          const hot = burnsLikeWork(both, work) ? work : tried(both, "burn", each(), false);
          const more = !hot ? null : hot === work ? [] : scorched(hot, stands);
          if (!more || more.length) continue;
          // What burned before and still does with the two in, of the parts they change, is said with them, as it is for one change.
          if (hot && hot !== work) { const parts = touched(circuit, both); stands = [...stands, ...fails(hot).filter((item) => !stands.some((other) => other.id === item.id) && item.part !== undefined && parts.has(item.part))]; }
        } else {
          if (!within(fails(work), fails(ranWith).filter((item) => !extra.some((other) => other.id === item.id)))) continue;
          const burn = tried(both, "burn", each(), false);
          if (!burn || !within(fails(burn), keep)) continue;
          // And what the test of whether it works still holds against the two: anything new, and what was there before of the parts they change.
          const parts = touched(circuit, both);
          const also = fails(work).filter((item) => !fails(burn).some((other) => other.id === item.id) && (!stood.has(item.id) || (item.part !== undefined && parts.has(item.part))));
          [stands, report] = [[...fails(burn), ...also], burn];
        }
        return { circuit: both, ...said, left: stands, idle: report.findings.some((item) => item.id.startsWith("noEffect:")), key };
      }
      return null;
    };
    const key = `${alike(next)}${JSON.stringify(next.parts.map((part) => part.code ?? ""))}${extra.map((item) => item.id).join()}`;
    if (pairs.has(key)) return pairs.get(key)!;
    try { const found = look(); pairs.set(key, found); return found; } finally { pairTime = Math.max(0, pairTime - (clock.now() - from)); }
  };
  for (const finding of before.findings) {
    // What nobody can tell for want of a phone is a thing to put right as well.
    const staged = /^(code\.noRadio|air\.)/.test(finding.id);
    if (finding.level !== "fail" && finding.level !== "warn" && !staged) continue;
    // What only follows from another finding is put right with that one.
    if (finding.cause && before.findings.some((item) => item.id === finding.cause && item.level === "fail")) continue;
    let kept = 0;
    let bestLeft = Infinity;
    let bestWarns = Infinity;
    let bestWeak = false;
    // Z17-26: whether the change kept so far is one that takes a wire away. Of two that leave nothing failing, cutting comes last.
    let bestCut = false;
    let bestMurky = false;
    let bestBurns: (() => number) | null = null;
    let bestSears = 0;
    let second: (() => (Fix & { left?: number; idle?: boolean }) | null) | null = null;
    const sized = new Set<string>();
    for (const [key, vars, next, about] of drafts(circuit, finding, before.findings)) {
      if (clock.now() > end) return { fixes: best(), ranOut: true };
      if (!fits(next) || (key === "swapSupply" && solved)) continue;
      // A change that chooses the size of a resistor: which resistor, and which choice it is a size for. The sizes of one choice come smallest first, and the first that is big enough is the one.
      const sizing = key === "watts" && finding.part ? { part: finding.part, of: "watts" } : /^smallerResistor/.test(key) && about?.[1] ? { part: about[1], of: `${about[1]} ${(vars?.ohms as Amount | undefined)?.n}` } : null;
      if (sizing && sized.has(sizing.of)) continue;
      // One wire more, and as many loose pins elsewhere left as the best so far leaves of everything: it cannot be better than that one.
      // Z17-31: unless the one kept leaves the app unable to say what happens. Another pin may make the circuit work, and that is worth the test.
      if (kept && !bestMurky && key === "joinPin" && !bestWarns && stays(next) >= bestLeft) continue;
      const after = again(next, Math.min(end, clock.now() + room));
      if (!after) { if (clock.now() >= end) return { fixes: best(), ranOut: true }; continue; }
      // Z17-26: what is left unjudged is no reason to hold back the crossed wires of two boards joined TX to TX. They work with it,
      // even though what they say to each other is not followed yet, and that is said in the report of the change itself.
      // Z17-31: only for that change. Anywhere else, a loose wire joined where the circuit cannot be followed is no fix: joining it
      // to plus leaves nothing failing and tells nothing either, and it used to take the room of the pin that makes the circuit work.
      if (after.blame === "fault" || (after.blame === "limit" && !staged && (fails(after).length > 0 || key !== "crossSerial"))) continue;
      const left = fails(after);
      // Whether it works with this change, asked once and only when the answer is needed.
      let asked: TestReport | null | undefined;
      const works = () => (asked === undefined ? (asked = working(next)) : asked);
      const stirs = () => worked !== true && firstWork !== null && (works()?.findings ?? []).some((item) => item.id.startsWith("works:") && !worked.includes(item.id));
      // A transistor too small for its load, or a pin with too little voltage for what is moved to it, puts nothing right. Nor does a supply for something that is held still.
      if (about && left.some((item) => /^(tooLittle|neverPulls|jammed):/.test(item.id) && about.includes(item.part ?? ""))) continue;
      // A supply of its own is for what it feeds. With that still pushed past a limit, or the new supply itself, it is the wrong one.
      if (about && /^own(This|Usb|Big|Cells)$/.test(key) && left.some((item) => about.includes(item.part ?? "") || (!old.has(item.id) && /^limit:.*:supply$/.test(item.id)))) continue;
      // A coil that pulls in and then gets more than it can take is no better off. Nor is one whose resistor then gets too hot.
      if (about && /^(no|smaller)Resistor/.test(key) && left.some((item) => about.includes(item.part ?? ""))) continue;
      // A fuse that lets more through than the rest can take protects nothing.
      if (key === "biggerFuse" && left.some((item) => /^(limit|broke):/.test(item.id))) continue;
      // Less to move down to what its sheet allows is no help to one that still gets too hot with that on it.
      if (/^lighter(To|Rest)$/.test(key) && left.some((item) => /^(limit|broke):/.test(item.id) && item.id.endsWith(":heat") && item.part === finding.part)) continue;
      // And a stronger switch is no help when the current should not be there.
      if (key === "strongerSwitch" && left.some((item) => /^(short|fight|broke):|^limit:.*:amps$/.test(item.id))) continue;
      // It must be gone, or no longer stop anything, and nothing new may appear.
      // Unless something runs for the first time because of it: only then can be seen that it gets too much, which is the next thing to put right.
      const fresh = left.filter((item) => !old.has(item.id));
      // On the other tabs that shows in the test of whether it works, which is asked only when something new went past a limit.
      const wakes = after.findings.some((item) => item.id.startsWith("works:") && !ran.has(item.id)) || (fresh.length > 0 && fresh.every((item) => item.id.startsWith("limit:")) && stirs());
      // A wire that was missing may show for the first time that the program never uses what it leads to. The wire is right all the same.
      // Only where it now goes to plus or to minus. Joined to another loose end, it is still out of use, and that is why nothing else shows.
      const poled = () => { const then = graphOf(next); const pin = finding.pin ?? finding.id.split(".")[1]; const net = pin && finding.part ? then.netOf(finding.part, pin) : undefined; const { high, low } = polesOf(then); return net !== undefined && (high.has(net) || low.has(net)); };
      const unused = /^loose:/.test(finding.id) && fresh.length > 0 && fresh.every((item) => item.id === `code.neverUsed:${finding.part}`) && poled();
      if (after.findings.some((item) => item.id === finding.id && (item.level === "fail" || finding.level !== "fail")) || (fresh.length > 0 && !unused && !((wakes || /Turned:/.test(finding.id)) && fresh.every((item) => item.id.startsWith("limit:"))) && !(staged && fresh.every((item) => item.id.startsWith("air."))))) continue;
      if (key === "swapSupply" && (left.length || after.findings.some((item) => item.level === "warn" && !before.findings.some((other) => other.id === item.id)))) continue;
      if (finding.level === "fail" && left.length >= old.size && !wakes && !staged && !/Turned:/.test(finding.id)) continue;
      let concerned: Set<string> | undefined;
      const mine = () => (concerned ??= new Set([...(about ?? []), ...touched(circuit, next)]));
      let there: Finding[] = [];
      if (worked !== true && firstWork !== null) {
        const then = works();
        if (!then) { if (clock.now() >= end) return { fixes: best(), ranOut: true }; continue; }
        if ((worked.length || key === "cut") && (!worked.every((id) => then.findings.some((item) => item.id === id)) || !then.findings.some((item) => item.id.startsWith("works:")))) continue;
        // The same dead ends as on the first tab: a switch too small for its load, a supply for what is held still.
        const stands = fails(then);
        if (about && stands.some((item) => /^(tooLittle|neverPulls|jammed):/.test(item.id) && about.includes(item.part ?? ""))) continue;
        // And nothing may stop working, or fail for a new reason, that did not before. Unless it runs for the first time and only then shows that it takes too much.
        const worse = stands.filter((item) => !stood.has(item.id));
        if (worse.length > 0 && !(stirs() && worse.every((item) => item.id.startsWith("limit:")))) continue;
        // What it leaves standing there of the parts it is about or changes, and what newly shows there: that is held against it as what its own test leaves is.
        // So a switch that stops a pin burning and leaves its motor too weak comes after one with which the motor runs, on this tab as on the first, and where it is all there is, it says so.
        there = stands.filter((item) => !left.some((other) => other.id === item.id) && (!stood.has(item.id) || (item.part !== undefined && mine().has(item.part))));
      }
      // A wire or resistor that makes the rest run by taking a switch or a sensor out of use puts nothing right.
      if (/^(joinPin|pull|wake)/.test(key) && after.findings.some((item) => item.id.startsWith("noEffect:") && !before.findings.some((other) => other.id === item.id))) continue;
      const idle = after.findings.some((item) => item.id.startsWith("noEffect:"));
      const warns = after.findings.filter((item) => item.level === "warn").length;
      // A switch that leaves its load too weak to move what it has to is second to one that lets it run, with as much else left to put right.
      const weak = about !== undefined && [...left, ...there].some((item) => item.id.startsWith("tooHeavy:") && about.includes(item.part ?? ""));
      // All that it leaves: in its own test, and in the test of whether it works where this is another tab.
      const rest = left.length + there.length;
      // A supply or a switch is chosen by what its load needs, and that shows best with everything held still. Of two that put as much right, the one with which nothing burns comes first. Asked only when it decides.
      let hot: TestReport | null | undefined;
      const burnt = () => (hot === undefined ? (hot = heat(next)) : hot);
      // The size of a resistor is chosen the same way on every tab: the smallest with which, pushed to the worst, it warms by no more than 80 % of what it can take.
      // That is asked of the burn test, also on the tab about working. A size that only does as the circuit is built would be another one there than here.
      if (sizing) {
        const then = test === "burn" ? after : burnt();
        if (!then) { if (clock.now() >= end) return { fixes: best(), ranOut: true }; continue; }
        const part = next.parts.find((item) => item.id === sizing.part);
        const most = part && partDef(part.kind, next.own)?.thermal?.(part)?.max;
        const warm = (then.findings.find((item) => item.id === `touch:${sizing.part}`)?.text.vars?.now as Amount | undefined)?.n;
        // With the resistor failing in that test, how warm it would get is not told, and the size is not shown to be big enough.
        if (then.findings.some((item) => item.part === sizing.part && item.level === "fail")) continue;
        if (most !== undefined && warm !== undefined && warm - ROOM_C > SIZE_ROOM * (most - ROOM_C)) continue;
        // This is the size. A bigger one puts nothing more right, and is not to win for staying cool to the touch.
        sized.add(sizing.of);
      }
      const burns = test === "work" && SIZED.test(key) ? () => { const then = burnt(); return then ? fails(then).length : 0; } : null;
      const cooler = burns && bestBurns && rest === bestLeft && weak === bestWeak && burns() !== bestBurns() ? burns() < bestBurns() : null;
      // How it stands beside the one kept, by all that it leaves: what still fails in this test, and what would burn with it and did not before.
      /**
       * Z17-26: taking a wire away is the last of the changes that leave nothing failing. Two boards joined TX to TX are put right
       * by crossing the two wires, so that each speaks to the other's ear; cutting one of them stops the fight and leaves them mute,
       * with a warning less. So where as much is put right, what keeps the parts in use comes before what takes a wire out.
       */
      const cutting = key === "cut";
      /**
       * Z17-31: a change after which the app can still say what happens comes before one after which it cannot, even where both
       * leave nothing failing. Joining a loose wire to a pin the program never touches leaves nothing to fail and nothing to
       * tell either; joining it to the pin the program drives makes the circuit work, and that is the one to show.
       */
      const murky = !staged && after.verdict === "unknown";
      const ahead = (total: number) => !kept || total < bestLeft + bestSears
        || (total === bestLeft + bestSears && (murky !== bestMurky ? !murky : cutting !== bestCut ? !cutting : weak !== bestWeak ? !weak : cooler !== null ? cooler : warns < bestWarns));
      // What burns is not known yet. Even with nothing burning it would have to come before the one kept.
      if (!ahead(rest)) continue;
      // It is about to be shown, so now it is held against the burn test, whatever kind of change it is. Asked here and not sooner: of all that is tried, only what would be shown costs a burn test.
      let sears: Finding[] = [];
      let seen: Finding[] = [];
      let lasting: Finding[] = [];
      if (test === "work") {
        // Where the burn test can only say what the test of whether it works has said, that one is not run again.
        const then = burnsLikeWork(next, after) ? after : burnt();
        if (!then) { if (clock.now() >= end) return { fixes: best(), ranOut: true }; continue; }
        // What the test of whether it works already holds against this change is said with it, as what is left to put right. This is about what only the burn test shows.
        const more = then === after ? [] : scorched(then, left);
        // No change is shown that makes something burn which did not before. The one exception is the one that holds for limits in the test of whether it works:
        // a change that makes something run for the first time. What then burns only shows now. It is the next thing to put right, and the change says so.
        if (!more || (more.length > 0 && !after.findings.some((item) => item.id.startsWith("works:") && !ran.has(item.id)))) continue;
        [sears, seen] = [more, then === after ? [] : then.findings];
        // What burned before and still does, of the parts this change is about or changes, is said with it too. It is no worse for that than another change, so it does not count.
        lasting = then === after ? [] : fails(then).filter((item) => !left.some((other) => other.id === item.id) && !more.some((other) => other.id === item.id) && item.part !== undefined && mine().has(item.part));
        // And one with which nothing burns comes before it.
        if (!ahead(rest + sears.length)) continue;
      }
      [bestLeft, bestWarns, bestWeak, bestBurns, bestSears, bestCut, bestMurky] = [rest, warns, weak, burns, sears.length, cutting, murky];
      if (kept) fixes.pop();
      const said = lines(key, vars);
      fixes.push({ id: `${finding.id}/${key}`, finding: finding.id, text: said[0], ...(said.length > 1 ? { steps: said } : {}), circuit: next, left: rest, idle, leaves: [...left, ...there, ...sears, ...lasting].map((item) => item.text) });
      kept += 1;
      solved ||= !rest && !idle;
      if (!rest) tell?.(best());
      // What this one newly pushes past a limit by making something run for the first time: at once, or when pushed to the worst.
      // Should it stay the best for this finding, a second change that settles that is looked for, to offer the two as one.
      const limits = wakes && (test === "work" || test === "burn") ? fresh.filter((item) => item.id.startsWith("limit:")) : [];
      // A stronger driver takes as much from its supply as the weak one did. Where that was too much for a pin of the board, it still is: the next thing to put right, as one fix with this.
      const stale = /^stronger/.test(key) ? left.filter((item) => /^limit:/.test(item.id)) : [];
      const extra = [...limits, ...sears, ...stale];
      second = !extra.length ? null : () => {
        const alone = test === "work" ? after : works();
        const pair = alone ? paired(next, said, extra, [...after.findings, ...seen], left.filter((item) => !limits.includes(item) && !stale.includes(item)), alone) : null;
        return pair && { id: `${finding.id}/${key}+${pair.key}`, finding: finding.id, text: pair.steps[0], steps: pair.steps, why: pair.why, circuit: pair.circuit, left: pair.left.length, idle: pair.idle, leaves: pair.left.map((item) => item.text) };
      };
      if (!rest && !warns && !burns?.() && !sears.length) break;
    }
    // Better than a change that says what it leaves: the two changes as one fix.
    const both = kept && pairTime > 0 ? second?.() : null;
    if (both) {
      fixes[fixes.length - 1] = both;
      solved ||= !both.left && !both.idle;
      if (!both.left) tell?.(best());
    }
  }
  // A tab that does not ask whether it works may stop something burning and leave it standing still: a size for the resistor that holds a relay's coil back,
  // a diode across a motor that its battery cannot turn. Where nothing found here makes the circuit work, what the first tab would do comes first,
  // as far as it puts this tab right as well. It is tried here like everything else.
  if (test !== "work" && firstWork && stood.size > 0 && clock.now() < end) {
    const runs = (next: Circuit) => { const then = working(next); return then !== null && !fails(then).length; };
    if (!best().some((fix) => runs(fix.circuit))) {
      const found = search(circuit, "work", runTest(circuit, "work"), Math.min(end - clock.now(), milliseconds / 3)).fixes;
      fixes.unshift(...found.filter((fix) => { if (fix.leaves?.length || clock.now() >= end) return false; const then = again(fix.circuit, Math.min(end, clock.now() + room)); return then !== null && !fails(then).length; }));
    }
  }
  const first = fails(before)[0];
  // No wire helps against a mistake in the code.
  // A pin that hangs loose still does so when two other places are joined or two wires change places, and with it nothing passes. Only a wire to that pin helps, and those have all been tried above.
  const hangs = hanging.length > 0;
  if (test === "work" && first && !solved && first.where !== "code" && !hangs) {
    const each = Math.max(300, 5 * usual);
    // With an end hanging loose a wire is missing. With everything joined, two are more likely to have changed places.
    const loose = fails(before).some((item) => /^(loose|floating):/.test(item.id));
    const found = loose ? missing(circuit, first.id, end, each) ?? crossed(circuit, before, end, each) : crossed(circuit, before, clock.now() + (end - clock.now()) * 0.6, each) ?? missing(circuit, first.id, end, each);
    // A wire found this way is held against the burn test like any other change.
    const seen = found ? heat(found.circuit) : null;
    const more = seen ? scorched(seen) : null;
    // Z17-17: a part that is over what it can take is not helped by a wire that leaves it over it. Such a part often burns
    // before the change as well, so the burn test of the change must clear that part itself, and not merely add nothing new.
    const over = /^(limit|broke):/.test(first.id) ? first.part : undefined;
    const burns = over !== undefined && seen !== null && fails(seen).some((item) => item.part === over);
    const works = found && more?.length ? tried(found.circuit, "work", Math.min(end, clock.now() + room), false) : null;
    if (found && seen && more && !burns && (!more.length || works?.findings.some((item) => item.id.startsWith("works:") && !ran.has(item.id)))) {
      solved = true;
      const pair = works ? paired(found.circuit, found.steps ?? [found.text], more, seen.findings, [], works) : null;
      fixes.unshift(pair ? { ...found, id: `${found.id}+${pair.key}`, text: pair.steps[0], steps: pair.steps, why: pair.why, circuit: pair.circuit, ...(pair.left.length ? { leaves: pair.left.map((item) => item.text) } : {}) } : { ...found, ...(more.length ? { leaves: more.map((item) => item.text) } : {}) });
    }
  }
  // Two mistakes at once: a light the wrong way round that also hangs on another pin than the code uses. Putting one right alone makes nothing
  // go, so neither was kept above. Where the first change takes its own finding away and another mistake then shows, that one is looked for as well,
  // and the two are offered as one fix, in the order to do them.
  if (test === "work" && !second && first && !fixes.length) for (const [key, vars, next] of drafts(circuit, first, before.findings).filter(([key]) => TURNS.has(key)).slice(0, 2)) {
    const after = clock.now() < end ? again(next, Math.min(end, clock.now() + room)) : null;
    if (!after || !fails(after).length || fails(after).some((item) => item.id === first.id)) continue;
    const [then] = search(next, "work", after, end - clock.now(), undefined, true).fixes;
    if (!then || then.leaves?.length) continue;
    const steps = [...lines(key, vars), ...(then.steps ?? [then.text])];
    fixes.push({ id: `${first.id}/${key}+${then.id.split("/")[1]}`, finding: first.id, text: steps[0], steps, why: text("twoWrong"), circuit: then.circuit });
    break;
  }
  return { fixes: best(), ranOut: clock.now() > end };
}
/** Changes that turn something round. */
const TURNS = new Set(["swap", "inOut", "ends", "drainSource"]);
export const fixesFor = (...from: Parameters<typeof findFixes>): Fix[] => findFixes(...from).fixes;
