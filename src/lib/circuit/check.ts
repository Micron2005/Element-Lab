import { chipOf } from "../code/boards";
import type { PartDef } from "./catalog";
import type { Node } from "./graph";
import { graphOf, reach, runsCode, supplies, type Graph } from "./graph";
import { msg, type Circuit, type CircuitPart, type Finding } from "./types";

const DIODES = ["diode", "schottky", "zener"];
const TRANSISTORS = ["npn", "pnp", "nmos", "pmos"];
const CONTACTS = ["button", "switch", "relay", "tilt"];

/** The outputs of a driver that belong together: one coil sits between the two of a pair. */
export const PAIRS: Record<string, [string, string][]> = { stepDriver: [["a1", "b1"], ["a2", "b2"]], stepBig: [["a1", "a2"], ["b1", "b2"]], driver2: [["ao1", "ao2"], ["bo1", "bo2"]] };
/** Where one end of a coil goes, and where its other end should go then. */
export function partnerOf(graph: Graph, net: number): { chip: string; pin: string; partner: string } | null {
  for (const { part, pin, def } of graph.nets[net]) {
    const pair = PAIRS[def.kind]?.find((two) => two.includes(pin.id));
    if (pair) return { chip: part.id, pin: pin.id, partner: pair[0] === pin.id ? pair[1] : pair[0] };
  }
  return null;
}

/** A pin that pushes current out or pulls it in by itself. */
const drives = ({ pin, mode }: Node) => pin.role === "out" || (pin.role === "both" && mode === "drive");

/** Mistakes that can be seen from the wiring alone, before anything runs. Worst first. */
export function checkWiring(circuit: Circuit, graph: Graph = graphOf(circuit)): Finding[] {
  const found: Finding[] = [];
  const add = (id: string, level: Finding["level"], key: string, vars?: Parameters<typeof msg>[1], more: Partial<Finding> = {}) => found.push({ id, level, text: msg(`circuit.check.${key}`, vars), ...more });
  if (!circuit.parts.length) return found;

  const sources = supplies(graph);
  if (!sources.length) add("noPower", "fail", "noPower");
  for (const { part, plus, minus } of sources) if (plus !== undefined && plus === minus) add(`short:${part.id}`, "fail", "short", { part: { part: part.id } }, { part: part.id });

  // A regulator or a board gives power too, and its own way out can be shorted just as well.
  for (const { part, pins } of graph.parts) {
    const ground = pins.filter((pin) => pin.role === "minus").map((pin) => graph.netOf(part.id, pin.id));
    if (!found.some((item) => item.id === `short:${part.id}`) && pins.some((pin) => pin.role === "give" && graph.netOf(part.id, pin.id) !== undefined && ground.includes(graph.netOf(part.id, pin.id)))) add(`short:${part.id}`, "fail", "short", { part: { part: part.id } }, { part: part.id });
  }

  graph.nets.forEach((nodes, net) => {
    const owners = [...new Map(nodes.filter(drives).map((node) => [node.part.id, node])).values()];
    // Two pins of one board can fight as well.
    const own = nodes.filter(drives);
    // Those of one program may well do the same thing at the same time. When they do not, far too much flows, and that is seen.
    if (own.length > 1) add(`fight:${net}`, own.every(({ part }) => runsCode(part) && part.id === own[0].part.id) ? "warn" : "fail", "fight", { a: { part: own[0].part.id, pin: own[0].pin.id }, b: { part: own[1].part.id, pin: own[1].pin.id } }, { part: owners[0].part.id });
    const gives = nodes.filter((node) => node.pin.role === "give");
    const turned = gives.some(({ part, def }) => /^(reg|buck|boost)/.test(def.kind) && !sources.some(({ plus }) => plus !== undefined && plus === graph.netOf(part.id, "in")));
    if (gives.length > 1 && !turned) add(`twoSupplies:${net}`, "warn", "twoSupplies", { a: { part: gives[0].part.id }, b: { part: gives[1].part.id } }, { part: gives[0].part.id });
    if (gives.length && own.length) add(`fight:${net}`, "fail", "fight", { a: { part: own[0].part.id, pin: own[0].pin.id }, b: { part: gives[0].part.id, pin: gives[0].pin.id } }, { part: own[0].part.id });
  });

  const homes = new Set(graph.parts.filter(({ def }) => def.group === "power" || def.group === "board").flatMap(({ part, pins }) => pins.filter((pin) => pin.role === "minus").map((pin) => graph.netOf(part.id, pin.id))));
  const rails = new Set(sources.flatMap(({ plus, minus }) => [plus, minus]));
  // With supplies one after another, the place where they meet is neither the highest nor the lowest.
  const [pluses, minuses] = [sources.map(({ plus }) => plus), sources.map(({ minus }) => minus)];
  const [highest, lowest] = [pluses.filter((net) => !minuses.includes(net)), minuses.filter((net) => !pluses.includes(net))];
  for (const { part, def, pins } of graph.parts) {
    const joined = pins.filter((pin) => graph.netOf(part.id, pin.id) !== undefined);
    if (!joined.length) {
      add(`unused:${part.id}`, "warn", "unused", { part: { part: part.id } }, { part: part.id });
      continue;
    }
    for (const pin of pins) {
      const ref = { part: part.id, pin: pin.id };
      const net = graph.netOf(part.id, pin.id);
      if (net === undefined) {
        if (pin.spare || (def.group === "board" && pin.role !== "in")) continue;
        // Two legs of a knob make a resistor that can be turned.
        if (def.kind === "knob" && pin.id !== "wiper" && joined.length === 2) continue;
        if (pin.role === "in" && !pin.held) add(`floating:${part.id}.${pin.id}`, "fail", "floating", { pin: ref }, ref);
        else add(`loose:${part.id}.${pin.id}`, pin.role === "out" || pin.role === "pull" || pin.role === "give" ? "warn" : "fail", "loose", { pin: ref }, ref);
        continue;
      }
      const reads = (pin.role === "in" && !pin.held && def.kind !== "npn" && def.kind !== "pnp") || (def.group === "board" && pin.role === "both" && graph.modeOf(part, pin.id) === "read" && graph.nets[net].length > 1);
      if (reads && !holds(graph, net, ref)) {
        const pull = toWhich(graph, net);
        // Most boards have such a resistor inside, and the code can turn it on.
        const chip = chipOf(part.kind);
        const way = pull && runsCode(part) && !chip.listens.has(chip.ports.indexOf(pin.id)) ? (chip.lang === "python" ? `Pin.PULL_${pull === "needsPull" ? "DOWN" : "UP"}` : pull === "needsPull" ? "" : "INPUT_PULLUP") : "";
        add(`floating:${part.id}.${pin.id}`, "fail", def.kind === "pmos" || graph.nets[net].some((node) => node.pin.role === "pull") ? "needsPullUp" : way ? `${pull}Code` : pull ?? "floating", { pin: ref, ...(way ? { way } : {}) }, ref);
      }
    }
    // A chip and a board fed by nothing, or by one side only.
    const minus = pins.find((pin) => pin.role === "minus" && !pin.spare);
    if (minus && sources.length && def.group !== "power" && graph.netOf(part.id, minus.id) !== undefined) {
      const back = reach(graph, [graph.netOf(part.id, minus.id)], { parts: (item, other) => item.id === part.id || !carries(item, other) });
      if (![...back].some((net) => homes.has(net))) add(`noMinus:${part.id}`, "fail", "noMinus", { part: { part: part.id } }, { part: part.id, pin: minus.id });
    }
    // The big stepper driver is a box with capacitors of its own.
    if (minus && def.look === "chip" && def.kind !== "stepBig") {
      const ground = graph.netOf(part.id, minus.id);
      for (const plus of pins.filter((pin) => pin.role === "plus")) {
        const net = graph.netOf(part.id, plus.id);
        if (net === undefined || ground === undefined || net === ground) continue;
        const near = graph.nets[net].some((node) => node.def.kind === "cap" && ["1", "2"].some((end) => end !== node.pin.id && graph.netOf(node.part.id, end) === ground));
        if (!near) add(`noCap:${part.id}.${plus.id}`, "warn", "noCap", { pin: { part: part.id, pin: plus.id } }, { part: part.id, pin: plus.id });
      }
    }
    // Power that goes in where it should come out is not regulated at all.
    if (/^(reg|buck|boost)/.test(def.kind)) {
      const [into, out] = [graph.netOf(part.id, "in"), graph.netOf(part.id, "out")];
      const straight = [...CONTACTS, "fuse", "polyfuse"];
      const fed = (net: number | undefined, through: string[]) => net !== undefined && [...reach(graph, [net], { current: true, parts: (_, other) => !through.includes(other.kind) })].some((n) => sources.some(({ plus }) => plus === n));
      if (out !== undefined && fed(out, straight) && !fed(into, [...straight, ...DIODES, ...TRANSISTORS, "resistor", "coil", "knob"])) add(`regTurned:${part.id}`, "fail", "regTurned", { part: { part: part.id } }, { part: part.id, pin: "out" });
    }
    // The diode inside a MOSFET lets current through all the time when it is put in the other way round.
    if (def.kind === "nmos" || def.kind === "pmos") {
      const [gate, drain, source] = ["g", "d", "s"].map((pin) => graph.netOf(part.id, pin));
      const [home, away] = def.kind === "nmos" ? [lowest, highest] : [highest, lowest];
      // One that is always held on like this keeps a battery from being put in the wrong way round. That is done on purpose.
      const guards = gate !== undefined && [...reach(graph, [gate], { parts: (_, other) => other.kind !== "resistor" })].some((net) => away.includes(net)) && !graph.nets[gate].some((node) => drives(node) || CONTACTS.includes(node.def.kind) || (TRANSISTORS.includes(node.def.kind) && node.pin.role === "end"));
      // Two of them with their sources together block both ways, since the diodes inside point against each other.
      const twin = source !== undefined && graph.nets[source].some((node) => node.def.kind === def.kind && node.part.id !== part.id && node.pin.id === "s" && graph.netOf(node.part.id, "d") !== drain);
      if (drain !== undefined && source !== undefined && home.includes(drain) && !home.includes(source) && !guards && !twin) add(`fetTurned:${part.id}`, "fail", "fetTurned", { part: { part: part.id } }, { part: part.id, pin: "d" });
    }
    if (def.coil?.length === 2) for (const [a, b] of def.coil) {
      const nets = [graph.netOf(part.id, a), graph.netOf(part.id, b)];
      const [one, two] = nets.map((net) => (net === undefined ? null : partnerOf(graph, net)));
      if (one && two && nets[0] !== nets[1] && (one.chip !== two.chip || one.partner !== two.pin)) {
        add(`coilSplit:${part.id}`, "fail", "coilSplit", { a: { part: part.id, pin: a }, b: { part: part.id, pin: b }, one: { part: one.chip, pin: one.pin }, two: { part: two.chip, pin: two.pin }, to: { part: one.chip, pin: one.partner } }, { part: part.id, pin: b });
        break;
      }
    }
    for (const [a, b] of def.coil ?? []) {
      const nets = [graph.netOf(part.id, a), graph.netOf(part.id, b)];
      if (nets[0] === undefined || nets[1] === undefined || nets[0] === nets[1]) continue;
      // A diode for the kick has to point from minus to plus. The other way round it is a short whenever the coil is on.
      for (const { part: diode, def: kind } of graph.parts) if (kind.kind === "diode" || kind.kind === "schottky") {
        const [from, to] = [graph.netOf(diode.id, "a"), graph.netOf(diode.id, "k")];
        if (from === to || !nets.includes(from) || !nets.includes(to)) continue;
        if (highest.includes(from) || lowest.includes(to)) add(`diodeTurned:${diode.id}`, "fail", "diodeTurned", { part: { part: diode.id }, coil: { part: part.id } }, { part: diode.id, pin: "a" });
      }
      for (const net of nets as number[]) {
        // A side that is always joined to a supply is not switched, and transistors to both sides carry the kick themselves.
        if (rails.has(net) || bridged(graph, net)) continue;
        const switched = graph.nets[net].find((node) => (TRANSISTORS.includes(node.def.kind) && node.pin.role === "end") || (CONTACTS.includes(node.def.kind) && node.pin.role === "end" && !["c1", "c2"].includes(node.pin.id)) || (node.def.kind === "compare" && node.pin.id === "out"));
        if (!switched || graph.nets[net].some((node) => DIODES.includes(node.def.kind))) continue;
        const silicon = !CONTACTS.includes(switched.def.kind);
        if (found.some((item) => item.id === `noFlyback:${part.id}`)) continue;
        add(`noFlyback:${part.id}`, silicon ? "fail" : "warn", silicon ? "noFlyback" : "noFlybackContact", { part: { part: part.id }, switch: { part: switched.part.id } }, { part: part.id, pin: net === nets[0] ? a : b });
      }
    }
    if (def.kind === "lithium" && part.options.guard === "no") add(`noGuard:${part.id}`, "fail", "noGuard", { part: { part: part.id } }, { part: part.id });
  }

  // A signal only means something when both sides measure from the same place.
  graph.nets.forEach((nodes, net) => {
    const from = nodes.find((node) => drives(node) || node.pin.role === "pull");
    if (!from) return;
    const home = from.def.pins(from.part).filter((pin) => pin.role === "minus").map((pin) => graph.netOf(from.part.id, pin.id)).filter((n) => n !== undefined);
    for (const to of nodes) {
      if (to.part.id === from.part.id || (to.pin.role !== "in" && to.pin.role !== "both")) continue;
      const others = to.def.pins(to.part).filter((pin) => pin.id !== to.pin.id).map((pin) => graph.netOf(to.part.id, pin.id));
      const near = reach(graph, others, { nets: [net], parts: (part) => part.id === from.part.id });
      if (!home.some((n) => near.has(n!)) && !found.some((item) => item.id === `noGround:${from.part.id}:${to.part.id}`)) add(`noGround:${from.part.id}:${to.part.id}`, "fail", "noGround", { a: { part: from.part.id }, b: { part: to.part.id } }, { part: to.part.id });
    }
  });
  // The same for what comes through resistors, for a transistor, and for a sensor with a battery of its own.
  for (const { part, def, pins } of graph.parts) for (const pin of pins) {
    const net = graph.netOf(part.id, pin.id);
    const switches = TRANSISTORS.includes(def.kind);
    if (net === undefined || graph.nets[net].length < 2 || !(pin.role === "in" || (pin.role === "both" && ["read", "pull"].includes(graph.modeOf(part, pin.id))))) continue;
    if (found.some((item) => item.level === "fail" && ((item.part === part.id && ["floating", "noMinus"].includes(item.id.split(":")[0])) || (item.id.startsWith("noGround:") && item.id.endsWith(`:${part.id}`))))) continue;
    const base = pins.filter((other) => (switches ? other.id === (def.kind.endsWith("mos") ? "s" : "e") : other.role === "minus")).map((other) => graph.netOf(part.id, other.id)).filter((n) => n !== undefined);
    if (!base.length) continue;
    const alone = { current: true, parts: (item: CircuitPart) => item.id === part.id };
    const from = reach(graph, [net], alone);
    const home = reach(graph, base, alone);
    // Set by nothing but the part itself, as with a button and the resistor inside the chip.
    const own = pins.some((other) => other.id !== pin.id && (other.role === "give" || (other.role === "both" && graph.modeOf(part, other.id) === "drive")) && from.has(graph.netOf(part.id, other.id) ?? -1));
    if (own || [...from].some((n) => home.has(n))) continue;
    const feeds = (area: Set<number>) => graph.parts.find((item) => item.part.id !== part.id && (item.def.group === "power" || item.def.group === "board") && (item.pins.some((other) => other.role === "minus" && area.has(graph.netOf(item.part.id, other.id) ?? -1))
      // Its minus goes nowhere at all, so what it sends out has no way back either.
      || (area === from && item.def.group === "board" && !item.pins.some((other) => other.role === "minus" && graph.netOf(item.part.id, other.id) !== undefined) && item.pins.some((other) => (graph.modeOf(item.part, other.id) === "drive" || other.role === "give") && area.has(graph.netOf(item.part.id, other.id) ?? -1)))));
    const [a, b] = [feeds(from), switches ? feeds(home) : undefined];
    if (a && (b || !switches)) add(`noGround:${a.part.id}:${part.id}`, "fail", "noGround", { a: { part: a.part.id }, b: { part: b?.part.id ?? part.id } }, { part: part.id });
  }
  const rank = { fail: 0, unknown: 1, warn: 2, ok: 3 };
  return found.sort((a, b) => rank[a.level] - rank[b.level]);
}

/** What a chip's current may go through on its way back to minus: contacts, switches and next to no resistance. */
const carries = (part: CircuitPart, def: PartDef) => CONTACTS.includes(def.kind) || TRANSISTORS.includes(def.kind) || DIODES.includes(def.kind) || ["fuse", "polyfuse", "coil"].includes(def.kind) || (def.kind === "resistor" && part.values.ohms <= 10);

/** Two MOSFETs that lead from here to different places: the diode inside each one gives a coil's kick somewhere to go. */
function bridged(graph: Graph, net: number): boolean {
  const beyond = graph.nets[net].filter((node) => ["nmos", "pmos"].includes(node.def.kind) && ["d", "s"].includes(node.pin.id)).map((node) => graph.netOf(node.part.id, node.pin.id === "d" ? "s" : "d"));
  return new Set(beyond.filter((other) => other !== undefined && other !== net)).size > 1;
}

/** A switch that sets an input when closed: the resistor has to hold it the other way when it is open. */
function toWhich(graph: Graph, net: number): "needsPull" | "needsPullPlus" | null {
  const contacts = graph.nets[net].filter((node) => CONTACTS.includes(node.def.kind));
  if (!contacts.length) return null;
  const beyond = contacts.flatMap((node) => node.def.pins(node.part).filter((pin) => pin.id !== node.pin.id).map((pin) => graph.netOf(node.part.id, pin.id))).filter((other): other is number => other !== undefined && other !== net);
  return beyond.length > 0 && beyond.every((other) => graph.nets[other].some((node) => node.pin.role === "minus")) ? "needsPullPlus" : "needsPull";
}

/** Does something always set this input's voltage, even with every switch open? */
function holds(graph: Graph, net: number, self: { part: string }): boolean {
  // Another input of the same chip with a resistor inside holds it too, as RESET joined to SLEEP does.
  if (graph.nets[net].some((node) => node.part.id === self.part && node.pin.held && graph.nets[net].length > 1)) return true;
  if (graph.nets[net].some((node) => node.part.id !== self.part && (drives(node) || node.mode === "pull" || ["give", "minus", "plus", "set"].includes(node.pin.role)))) return true;
  const open = reach(graph, [net], { parts: (part, def) => part.id === self.part || CONTACTS.includes(def.kind) || TRANSISTORS.includes(def.kind) || def.group === "chip" || def.group === "drive" || def.group === "board" });
  // A resistor to its own source keeps a transistor off, wherever that source is.
  const source = graph.nets[net].some((node) => node.part.id === self.part && node.pin.id === "g") ? graph.netOf(self.part, "s") : undefined;
  if (source !== undefined && source !== net && open.has(source)) return true;
  return [...open].some((other) => other !== net && graph.nets[other].some((node) => drives(node) || node.mode === "pull" || ["give", "minus", "plus"].includes(node.pin.role)));
}
