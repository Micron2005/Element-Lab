import { hasRadio, usesAir } from "../air/room";
import { chipOf } from "../code/boards";
import { BOARDS, type PartDef } from "./catalog";
import type { Node } from "./graph";
import { apart, graphOf, reach, runsCode, supplies, type Graph } from "./graph";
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

/**
 * The nets that sit at plus or at minus whenever anything runs: the supplies themselves, what regulators and boards give out,
 * and everything beyond a contact, a fuse, next to no resistance, or a diode that points the right way.
 * A net that can be joined to either side, as in a bridge, is neither.
 */
export function polesOf(graph: Graph, without?: string | readonly string[], /** Only what is joined for good, not through a button. */ always = false): { high: Set<number>; low: Set<number> } {
  const nets = (list: (number | undefined)[]) => new Set(list.filter((net): net is number => net !== undefined));
  const sources = supplies(graph);
  const pinsOf = (group: (def: PartDef) => boolean, role: string) => graph.parts.filter(({ def }) => group(def)).flatMap(({ part, pins }) => pins.filter((pin) => pin.role === role).map((pin) => graph.netOf(part.id, pin.id)));
  const pluses = nets([...sources.map(({ plus }) => plus), ...pinsOf((def) => def.group === "board" || /^(reg|buck|boost)/.test(def.kind), "give")]);
  const minuses = nets([...sources.map(({ minus }) => minus), ...pinsOf((def) => def.group === "board", "minus")]);
  const spread = (from: Set<number>, up: boolean) => {
    const seen = new Set<number>();
    const todo = [...from];
    while (todo.length) {
      const net = todo.pop()!;
      if (seen.has(net)) continue;
      seen.add(net);
      for (const { part, def, pin } of graph.nets[net]) {
        if (part.id === without || (Array.isArray(without) && without.includes(part.id)) || (def.kind === "relay" && /^c[12]$/.test(pin.id))) continue;
        const oneWay = def.kind === "diode" || def.kind === "schottky";
        if (oneWay ? pin.id !== (up ? "a" : "k") : !((!always && CONTACTS.includes(def.kind)) || ["fuse", "polyfuse"].includes(def.kind) || (def.kind === "resistor" && part.values.ohms <= 10))) continue;
        for (const other of def.pins(part)) if (!(def.kind === "relay" && /^c[12]$/.test(other.id))) {
          const next = graph.netOf(part.id, other.id);
          if (next !== undefined) todo.push(next);
        }
      }
    }
    return seen;
  };
  // With supplies one after another, the place where they meet is neither the highest nor the lowest.
  const [up, down] = [spread(new Set([...pluses].filter((net) => !minuses.has(net))), true), spread(new Set([...minuses].filter((net) => !pluses.has(net))), false)];
  return { high: new Set([...up].filter((net) => !down.has(net))), low: new Set([...down].filter((net) => !up.has(net))) };
}

/** The pins that power comes from when it leaves a part at this one: across a transistor, contacts, a fuse or a coil, next to no resistance, and a diode the right way round. */
function comesFrom(def: PartDef, part: CircuitPart, at: string): string[] {
  const other = (a: string, b: string) => (at === a ? [b] : at === b ? [a] : []);
  if (def.kind === "npn" || def.kind === "pnp") return other("c", "e");
  if (def.kind === "nmos" || def.kind === "pmos") return other("d", "s");
  if (def.kind === "relay" || def.kind === "relayBoard") return at === "com" ? ["no", "nc"] : at === "no" || at === "nc" ? ["com"] : [];
  if (def.kind === "diode" || def.kind === "schottky") return at === "k" ? ["a"] : [];
  return ["button", "switch", "tilt", "fuse", "polyfuse", "coil"].includes(def.kind) || (def.kind === "resistor" && part.values.ohms <= 10) ? other("1", "2") : [];
}
/** Can power get to this net from a supply, a power pin, a regulator or the output of a driver, straight or through what switches and guards it? */
export function fedFrom(graph: Graph, from: number, high: Set<number>, but: string): boolean {
  const seen = new Set<number>();
  const todo = [from];
  while (todo.length) {
    const net = todo.pop()!;
    if (seen.has(net)) continue;
    seen.add(net);
    if (high.has(net)) return true;
    for (const { part, def, pin } of graph.nets[net]) {
      if (part.id === but) continue;
      if (pin.role === "give" || (def.group === "drive" && pin.role === "out")) return true;
      for (const id of comesFrom(def, part, pin.id)) {
        const next = graph.netOf(part.id, id);
        if (next !== undefined) todo.push(next);
      }
    }
  }
  return false;
}

/** Level shifters. Their boards have what they need to work. */
const LEVELS = new Set(["levels", "levelsFast"]);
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

  // A button or a switch from plus straight to minus is that same short, each time it is closed.
  for (const [id, { leg, plus, minus, rests }] of shortedBy(graph)) add(`shortBy:${id}`, "fail", graph.parts.some(({ part }) => part.id === id && /^relay/.test(part.kind)) ? (rests ? "shortByRest" : "shortByRelay") : graph.parts.some(({ part }) => runsCode(part)) ? "shortBy" : "shortByPlain", { part: { part: id }, plus, minus }, { part: id, pin: leg });

  /**
   * Z17-31: two switches in a row from plus to minus. Neither is a short on its own, since each has the other in line with it,
   * but closed at the same time they join the poles with nothing in between. That is how an H-bridge built of four switches
   * burns: the two on one side must never be closed together. Only the ones a person works are counted, as any position of
   * those can happen; contacts that the program drives are left to the test of the program.
   */
  {
    // Only what is joined to a pole for good: through the switches themselves everything would count as both.
    const { high, low } = polesOf(graph, undefined, true);
    const hands = graph.parts.filter(({ def }) => ["switch", "button", "tilt"].includes(def.kind));
    const legsOf = (id: string) => [graph.netOf(id, "1"), graph.netOf(id, "2")] as const;
    for (const { part: one } of hands) for (const { part: two } of hands) {
      if (one.id >= two.id) continue;
      const [a, b] = [legsOf(one.id), legsOf(two.id)];
      const pairs = [[0, 0], [0, 1], [1, 0], [1, 1]] as const;
      for (const [i, k] of pairs) {
        const [mine, theirs] = [a[i], b[k]];
        const [outer, other] = [a[1 - i], b[1 - k]];
        if (mine === undefined || theirs === undefined || mine !== theirs || outer === undefined || other === undefined) continue;
        // One leg of each on the same wire, the other two on the two poles, and nothing of its own on the wire between them.
        if (!((high.has(outer) && low.has(other)) || (low.has(outer) && high.has(other)))) continue;
        if (graph.nets[mine].some((node) => node.part.id !== one.id && node.part.id !== two.id && (node.def.group === "power" || node.pin.role === "give" || node.pin.role === "minus"))) continue;
        add(`shortPair:${one.id}.${two.id}`, "fail", "shortPair", { a: { part: one.id }, b: { part: two.id } }, { part: one.id });
        break;
      }
    }
  }

  // Z17-25: a 555 wired to ring, with DIS joined to nothing. The capacitor then fills and never empties, so the output
  // goes over once and stays there. The light looks as if it works, and a real one would do the same.
  for (const { part, def } of graph.parts) if (def.kind === "timer") {
    const at = (id: string) => graph.netOf(part.id, id);
    if (at("dis") === undefined && at("thr") !== undefined && at("thr") === at("trig")) {
      add(`timerDis:${part.id}`, "warn", "timerDis", { pin: { part: part.id, pin: "dis" } }, { part: part.id, pin: "dis" });
    }
  }

  // A regulator or a board gives power too, and its own way out can be shorted just as well.
  for (const { part, pins } of graph.parts) {
    const ground = pins.filter((pin) => pin.role === "minus").map((pin) => graph.netOf(part.id, pin.id));
    if (!found.some((item) => item.id === `short:${part.id}`) && pins.some((pin) => pin.role === "give" && graph.netOf(part.id, pin.id) !== undefined && ground.includes(graph.netOf(part.id, pin.id)))) add(`short:${part.id}`, "fail", "short", { part: { part: part.id } }, { part: part.id });
  }

  /** Something other than this part gives power here. */
  const rich = (net: number, but: string) => graph.nets[net].some((node) => node.part.id !== but && (node.pin.role === "give" || sources.some(({ part, plus }) => part.id === node.part.id && plus === net)));
  graph.nets.forEach((nodes, net) => {
    const owners = [...new Map(nodes.filter(drives).map((node) => [node.part.id, node])).values()];
    // Two pins of one board can fight as well.
    const own = nodes.filter(drives);
    // Those of one program may well do the same thing at the same time. When they do not, far too much flows, and that is seen.
    // Two outputs of one driver that are told the same thing work as one that is twice as strong. The makers allow that.
    const twins = own.length === 2 && own[0].part.id === own[1].part.id && own[0].def.kind === "driver2" && ["in1", "in2", "pwm"].every((name) => { const [a, b] = ["a", "b"].map((side) => graph.netOf(own[0].part.id, name === "pwm" ? `pwm${side}` : `${side}${name}`)); return a === b; }) && own[0].pin.id.slice(1) === own[1].pin.id.slice(1);
    if (own.length > 1 && !twins) add(`fight:${net}`, own.every(({ part }) => runsCode(part) && part.id === own[0].part.id) ? "warn" : "fail", "fight", { a: { part: own[0].part.id, pin: own[0].pin.id }, b: { part: own[1].part.id, pin: own[1].pin.id } }, { part: owners[0].part.id });
    // An output of a motor driver joined straight to the plus or the minus it switches between: each time it switches to the other one, that is a short through the chip.
    const supply = sources.some(({ plus, minus }) => plus === net || minus === net) ? [...nodes].sort((a, b) => Number(b.def.group === "power") - Number(a.def.group === "power")).find((node) => sources.some(({ part }) => part.id === node.part.id) && (node.pin.role === "plus" || node.pin.role === "minus" || node.pin.role === "give")) : undefined;
    const rail = supply && { part: supply.part.id, pin: supply.pin.id };
    const out = nodes.find((node) => node.pin.role === "out" && node.def.group === "drive");
    if (rail && out) add(`outShort:${out.part.id}.${out.pin.id}`, "fail", "outShort", { pin: { part: out.part.id, pin: out.pin.id }, to: rail }, { part: out.part.id, pin: out.pin.id });
    const gives = nodes.filter((node) => node.pin.role === "give");
    const turned = gives.some(({ part, def }) => /^(reg|buck|boost)/.test(def.kind) && !sources.some(({ plus }) => plus !== undefined && plus === graph.netOf(part.id, "in")));
    // A board without its cable, and with nothing on its other power pins, takes power here and gives none.
    const alive = gives.filter(({ part, def, pin }) => def.group !== "board" || part.options.usb !== "no" || def.pins(part).some((other) => (other.role === "plus" || other.role === "give") && other.id !== pin.id && graph.netOf(part.id, other.id) !== undefined && graph.netOf(part.id, other.id) !== net && (other.role === "plus" || rich(graph.netOf(part.id, other.id)!, part.id))));
    if (alive.length > 1 && !turned) add(`twoSupplies:${net}`, "warn", "twoSupplies", { a: { part: alive[0].part.id }, b: { part: alive[1].part.id } }, { part: alive[0].part.id });
    if (gives.length && own.length) add(`fight:${net}`, "fail", "fight", { a: { part: own[0].part.id, pin: own[0].pin.id }, b: { part: gives[0].part.id, pin: gives[0].pin.id } }, { part: own[0].part.id });
  });

  const homes = new Set(graph.parts.filter(({ def }) => def.group === "power" || def.group === "board").flatMap(({ part, pins }) => pins.filter((pin) => pin.role === "minus").map((pin) => graph.netOf(part.id, pin.id))));
  const rails = new Set(sources.flatMap(({ plus, minus }) => [plus, minus]));
  const { high, low } = polesOf(graph);
  const fixed = polesOf(graph, undefined, true);
  for (const { part, def, pins } of graph.parts) {
    const joined = pins.filter((pin) => graph.netOf(part.id, pin.id) !== undefined);
    // Some have no wires at all, and a board with a radio does its work without any.
    if (!pins.length || (!joined.length && part.code && hasRadio(part) && usesAir(part.code))) continue;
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
        else {
          // A module with one way to answer, and that one joined to nothing, can tell nobody anything.
          const lone = pin.role === "out" && def.look === "module" && pins.filter((one) => (one.role === "out" || one.role === "both") && !one.spare).length === 1;
          // The wire that belongs on it is often on the pin beside it, as on RX in place of TX.
          const beside = lone ? pins.find((one) => one.role === "in" && one.spare && graph.nets[graph.netOf(part.id, one.id) ?? -1]?.some((node) => node.def.group === "board" && node.pin.role === "both")) : undefined;
          add(`loose:${part.id}.${pin.id}`, (pin.role === "out" && !lone) || pin.role === "pull" || pin.role === "give" ? "warn" : "fail", "loose", { pin: ref }, { ...ref, ...(beside ? { move: { from: beside.id, to: pin.id } } : {}) });
        }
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
    // Something that moves takes far more than a pin can give, and a pin that carries a signal is not there all the time.
    if (def.group === "move" || def.group === "drive") for (const pin of pins) {
      const net = pin.role === "plus" ? graph.netOf(part.id, pin.id) : undefined;
      // Only when nothing but that pin can feed it. A pin that listens on a wire which a transistor or a switch feeds from a supply does no harm there.
      const from = net === undefined || fedFrom(graph, net, high, part.id) ? undefined : graph.nets[net].find((node) => node.def.group === "board" && node.pin.role === "both");
      // What moves needs the 5 V, so it is told which pin of that board gives them: the one for 5 V, or on a board with none the pin its cable feeds.
      const spec = from && def.group === "move" ? BOARDS[from.part.kind] : undefined;
      const five = !spec ? undefined : spec.five && (from!.part.options.usb === "yes" || (from!.part.kind === "uno" && graph.netOf(from!.part.id, spec.feed) !== undefined)) ? spec.five : !spec.five && from!.part.options.usb === "yes" ? spec.feed : undefined;
      // A chip that drives something has its own needs. Through its first supply pin goes all that its motor takes, and no pin of a board gives that. What goes into a regulator or a converter depends on what has to come out, so no pin can be named there either.
      const drives = !from || def.group !== "drive" ? undefined : pins.some((one) => one.role === "give") ? "fedByPinIn" : pin === pins.find((one) => one.role === "plus") ? "fedByPinDrive" : undefined;
      if (from) add(`fedByPin:${part.id}`, "fail", five ? "fedByPinFive" : spec ? "fedByPinOwn" : drives ?? "fedByPin", { pin: { part: part.id, pin: pin.id }, from: { part: from.part.id, pin: from.pin.id }, ...(five ? { to: { part: from.part.id, pin: five } } : {}), ...(drives ? { board: { part: from.part.id }, ...(drives === "fedByPinIn" ? { part: { part: part.id } } : {}) } : {}) }, { part: part.id, pin: pin.id });
    }
    // A chip and a board fed by nothing, or by one side only.
    const minus = pins.find((pin) => pin.role === "minus" && !pin.spare);
    if (minus && sources.length && def.group !== "power" && graph.netOf(part.id, minus.id) !== undefined) {
      const back = reach(graph, [graph.netOf(part.id, minus.id)], { parts: (item, other) => item.id === part.id || !carries(item, other) });
      if (![...back].some((net) => homes.has(net))) add(`noMinus:${part.id}`, "fail", "noMinus", { part: { part: part.id } }, { part: part.id, pin: minus.id });
    }
    // The big stepper driver is a box with capacitors of its own.
    if (minus && def.look === "chip" && def.kind !== "stepBig" && !LEVELS.has(def.kind)) {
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
      const straight = [...CONTACTS, ...DIODES, "fuse", "polyfuse"];
      const fed = (net: number | undefined, through: string[]) => net !== undefined && [...reach(graph, [net], { current: true, parts: (_, other) => !through.includes(other.kind) })].some((n) => sources.some(({ plus }) => plus === n));
      if (out !== undefined && fed(out, straight) && !fed(into, [...straight, ...TRANSISTORS, "resistor", "coil", "knob"])) add(`regTurned:${part.id}`, "fail", "regTurned", { part: { part: part.id } }, { part: part.id, pin: "out" });
    }
    // The diode inside a MOSFET lets current through all the time when it is put in the other way round.
    if (def.kind === "nmos" || def.kind === "pmos") {
      const [gate, drain, source] = ["g", "d", "s"].map((pin) => graph.netOf(part.id, pin));
      const [home, away] = def.kind === "nmos" ? [low, high] : [high, low];
      // One that is always held on like this keeps a battery from being put in the wrong way round. That is done on purpose.
      const guards = gate !== undefined && [...reach(graph, [gate], { parts: (_, other) => other.kind !== "resistor" })].some((net) => (def.kind === "nmos" ? fixed.high : fixed.low).has(net)) && !graph.nets[gate].some((node) => drives(node) || node.pin.role === "pull" || CONTACTS.includes(node.def.kind) || (TRANSISTORS.includes(node.def.kind) && node.pin.role === "end"));
      // Two of them with their sources together block both ways, since the diodes inside point against each other.
      const twin = source !== undefined && graph.nets[source].some((node) => node.def.kind === def.kind && node.part.id !== part.id && node.pin.id === "s" && graph.netOf(node.part.id, "d") !== drain);
      if (drain !== undefined && source !== undefined && home.has(drain) && !home.has(source) && !guards && !twin && leads(graph, source, part.id, home, away)) add(`fetTurned:${part.id}`, "fail", "fetTurned", { part: { part: part.id } }, { part: part.id, pin: "d" });
    }
    if (def.kind === "npn" || def.kind === "pnp") {
      const [base, collector, emitter] = ["b", "c", "e"].map((pin) => graph.netOf(part.id, pin));
      const [home, away] = def.kind === "npn" ? [low, high] : [high, low];
      if (collector !== undefined && emitter !== undefined && base !== collector && home.has(collector) && !home.has(emitter) && leads(graph, emitter, part.id, home, away)) add(`endsTurned:${part.id}`, "fail", "endsTurned", { part: { part: part.id } }, { part: part.id, pin: "c" });
    }
    // Two motors on a driver with two outputs, each with one wire on either: neither has a way back.
    if (def.coil?.length === 1) {
      const [[a, b]] = def.coil;
      const [one, two] = [a, b].map((pin) => { const net = graph.netOf(part.id, pin); return net === undefined ? null : partnerOf(graph, net); });
      const goal = one && graph.netOf(one.chip, one.partner);
      const other = one && two && one.chip === two.chip && one.partner !== two.pin && one.pin !== two.pin ? graph.nets[goal ?? -1]?.find((node) => node.part.id !== part.id && node.def.coil?.flat().includes(node.pin.id)) : undefined;
      if (other && one && two && !found.some((item) => item.id === `coilSplit:${other.part.id}`)) add(`coilSplit:${part.id}`, "fail", "coilSplit", { a: { part: part.id, pin: a }, b: { part: part.id, pin: b }, one: { part: one.chip, pin: one.pin }, two: { part: two.chip, pin: two.pin }, to: { part: one.chip, pin: one.partner } }, { part: part.id, pin: b });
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
      // A stop button over the coil itself says nothing about which end is plus.
      const beside = graph.parts.filter((item) => CONTACTS.includes(item.def.kind) && nets.every((net) => item.pins.some((pin) => graph.netOf(item.part.id, pin.id) === net))).map((item) => item.part.id);
      // A diode for the kick has to point from minus to plus. The other way round it is a short whenever the coil is on.
      for (const { part: diode, def: kind } of graph.parts) if (kind.kind === "diode" || kind.kind === "schottky") {
        const [from, to] = [graph.netOf(diode.id, "a"), graph.netOf(diode.id, "k")];
        if (from === undefined || to === undefined || from === to || !(nets.includes(from) || nets.includes(to))) continue;
        // Where the ends sit without this diode: one the wrong way round would join them itself.
        const poles = polesOf(graph, [diode.id, ...beside]);
        const beyond = (net: number) => nets[0] === net ? nets[1]! : nets[0]!;
        const across = nets.includes(from) && nets.includes(to);
        const wrong = across ? poles.high.has(from) || poles.low.has(to)
          : (nets.includes(to) && poles.high.has(from) && !poles.high.has(to) && poles.high.has(beyond(to))) || (nets.includes(from) && poles.low.has(to) && !poles.low.has(from) && poles.low.has(beyond(from)));
        if (wrong && !found.some((item) => item.id === `diodeTurned:${diode.id}`)) add(`diodeTurned:${diode.id}`, "fail", "diodeTurned", { part: { part: diode.id }, coil: { part: part.id } }, { part: diode.id, pin: "a" });
      }
      for (const net of nets as number[]) {
        // A side that is always joined to a supply is not switched, and transistors to both sides carry the kick themselves.
        if (rails.has(net) || bridged(graph, net)) continue;
        const switched = graph.nets[net].find((node) => node.part.id !== part.id && (TRANSISTORS.includes(node.def.kind) && node.pin.role === "end") || (CONTACTS.includes(node.def.kind) && node.pin.role === "end" && !["c1", "c2"].includes(node.pin.id)) || (node.part.id !== part.id && node.def.kind === "compare" && node.pin.id === "out"));
        if (!switched || graph.nets[net].some((node) => DIODES.includes(node.def.kind))) continue;
        const silicon = !CONTACTS.includes(switched.def.kind);
        if (found.some((item) => item.id === `noFlyback:${part.id}`)) continue;
        add(`noFlyback:${part.id}`, silicon ? "fail" : "warn", silicon ? "noFlyback" : bothWays(graph, part, [a, b]) ? "noFlybackBoth" : "noFlybackContact", { part: { part: part.id }, switch: { part: switched.part.id } }, { part: part.id, pin: net === nets[0] ? a : b });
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
    if (own) continue;
    // A board that sends something here has to get it back. A resistor from the gate or base to its own transistor's minus does not do that.
    const sender = graph.parts.find((item) => item.part.id !== part.id && item.def.group === "board" && item.pins.some((other) => other.role === "both" && graph.modeOf(item.part, other.id) === "drive" && from.has(graph.netOf(item.part.id, other.id) ?? -1)));
    const back = sender?.pins.filter((other) => other.role === "minus").map((other) => graph.netOf(sender.part.id, other.id)).filter((n) => n !== undefined);
    if (sender && back && !(back.length ? [...reach(graph, back, { current: true, parts: (item) => item.id === part.id || item.id === sender.part.id })].some((n) => home.has(n)) : false)) {
      const other = graph.parts.find((item) => item.part.id !== sender.part.id && item.part.id !== part.id && (item.def.group === "power" || item.def.group === "board") && item.pins.some((one) => one.role === "minus" && home.has(graph.netOf(item.part.id, one.id) ?? -1)));
      if (other) {
        add(`noGround:${sender.part.id}:${part.id}`, "fail", "noGround", { a: { part: sender.part.id }, b: { part: other.part.id } }, { part: part.id });
        continue;
      }
    }
    if ([...from].some((n) => home.has(n))) continue;
    const feeds = (area: Set<number>) => graph.parts.find((item) => item.part.id !== part.id && (item.def.group === "power" || item.def.group === "board") && (item.pins.some((other) => other.role === "minus" && area.has(graph.netOf(item.part.id, other.id) ?? -1))
      // Its minus goes nowhere at all, so what it sends out has no way back either.
      || (area === from && item.def.group === "board" && !item.pins.some((other) => other.role === "minus" && graph.netOf(item.part.id, other.id) !== undefined) && item.pins.some((other) => (graph.modeOf(item.part, other.id) === "drive" || other.role === "give") && area.has(graph.netOf(item.part.id, other.id) ?? -1)))));
    const [a, b] = [feeds(from), switches ? feeds(home) : undefined];
    if (a && (b || !switches)) add(`noGround:${a.part.id}:${part.id}`, "fail", "noGround", { a: { part: a.part.id }, b: { part: b?.part.id ?? part.id } }, { part: part.id });
  }
  // And for a module that a board talks to over wires both ends can pull on, where nobody is seen to send.
  for (const { part, def, pins } of graph.parts) if (def.look === "module") for (const board of graph.parts) if (board.def.group === "board") {
    const talks = pins.some((pin) => (pin.role === "in" || pin.role === "out" || pin.role === "both") && graph.nets[graph.netOf(part.id, pin.id) ?? -1]?.some((node) => node.part.id === board.part.id && node.pin.role === "both"));
    if (!talks || found.some((item) => item.id === `noGround:${board.part.id}:${part.id}` || item.id === `noGround:${part.id}:${board.part.id}`)) continue;
    if (pins.some((pin) => pin.role === "minus" && graph.netOf(part.id, pin.id) !== undefined) && apart(graph, board.part.id, part.id)) add(`noGround:${board.part.id}:${part.id}`, "fail", "noGround", { a: { part: board.part.id }, b: { part: part.id } }, { part: part.id });
  }
  const rank = { fail: 0, unknown: 1, warn: 2, ok: 3 };
  // The resistor that holds its gate is in the wrong place only because the whole part is.
  const turned = new Set(found.filter((item) => /^(fet|ends)Turned:/.test(item.id)).map((item) => item.part));
  for (let k = found.length - 1; k >= 0; k -= 1) if (found[k].id.startsWith("floating:") && turned.has(found[k].part)) found.splice(k, 1);
  return found.sort((a, b) => rank[a.level] - rank[b.level]);
}

/** Does this end of a transistor lead to the other side of the supply, as the end with the load does? One that only goes back through a small resistor does not. */
const leads = (graph: Graph, net: number, self: string, home: Set<number>, away: Set<number>) => [...reach(graph, [net], { current: true, nets: [...home], parts: (part) => part.id === self })].some((other) => away.has(other));

/** What a chip's current may go through on its way back to minus: contacts, switches and next to no resistance. */
const carries = (part: CircuitPart, def: PartDef) => CONTACTS.includes(def.kind) || TRANSISTORS.includes(def.kind) || DIODES.includes(def.kind) || ["fuse", "polyfuse", "coil"].includes(def.kind) || (def.kind === "resistor" && part.values.ohms <= 10);

/** Two MOSFETs that lead from here to different places: the diode inside each one gives a coil's kick somewhere to go. */
function bridged(graph: Graph, net: number): boolean {
  const beyond = graph.nets[net].filter((node) => ["nmos", "pmos"].includes(node.def.kind) && ["d", "s"].includes(node.pin.id)).map((node) => graph.netOf(node.part.id, node.pin.id === "d" ? "s" : "d"));
  return new Set(beyond.filter((other) => other !== undefined && other !== net)).size > 1;
}

/** Contacts or transistors lead both ends of it to plus and to minus, so it can be turned round. One diode over it would then be a short. */
export function bothWays(graph: Graph, part: CircuitPart, ends: readonly string[]): boolean {
  const { high, low } = polesOf(graph, undefined, true);
  return ends.every((pin) => {
    const net = graph.netOf(part.id, pin);
    if (net === undefined) return false;
    const near = graph.nets[net].filter((node) => node.part.id !== part.id && node.pin.role === "end" && (node.def.group === "switch" || CONTACTS.includes(node.def.kind)) && !["c1", "c2", "g", "b"].includes(node.pin.id))
      .flatMap((node) => node.def.pins(node.part).filter((other) => other.id !== node.pin.id && !["c1", "c2", "g", "b"].includes(other.id)).map((other) => graph.netOf(node.part.id, other.id)));
    return near.some((far) => far !== undefined && high.has(far)) && near.some((far) => far !== undefined && low.has(far));
  });
}

/** A switch that sets an input when closed: the resistor has to hold it the other way when it is open. */
function toWhich(graph: Graph, net: number): "needsPull" | "needsPullPlus" | null {
  const contacts = graph.nets[net].filter((node) => CONTACTS.includes(node.def.kind));
  if (!contacts.length) return null;
  const beyond = contacts.flatMap((node) => node.def.pins(node.part).filter((pin) => pin.id !== node.pin.id).map((pin) => graph.netOf(node.part.id, pin.id))).filter((other): other is number => other !== undefined && other !== net);
  return beyond.length > 0 && beyond.every((other) => graph.nets[other].some((node) => node.pin.role === "minus")) ? "needsPullPlus" : "needsPull";
}

/** Contacts that join two places when they close: a button, a switch, and the two ways of a relay. */
const pairsOf = (def: PartDef): [string, string][] => (["button", "switch", "tilt"].includes(def.kind) ? [["1", "2"]] : def.kind === "relay" || def.kind === "relayBoard" ? [["com", "no"], ["com", "nc"]] : []);
/** Parts that only guard what runs through them. */
const GUARDS = new Set(["fuse", "polyfuse"]);
interface Across { leg: string; other: string; plus: { part: string; pin: string }; minus: { part: string; pin: string }; /** Fuses and contacts on the way from the supply to it. */ past: Set<string>; /** A relay that does it while its coil has no current. */ rests: boolean }
/**
 * Buttons, switches and relays whose contacts join the plus and the minus of a supply: which leg is on plus, and the pins of the supply they join.
 * A pin of a board that listens there reads the same whether it is pressed or not, and pressing it shorts the supply.
 * A fuse on the way changes nothing about it, and nor does another switch that is on.
 */
export function shortedBy(graph: Graph): Map<string, Across> {
  type Pole = { part: string; pin: string; past: string[] };
  const [up, down] = [new Map<number, Pole>(), new Map<number, Pole>()];
  const put = (map: typeof up, part: string, pin: string | undefined) => { const net = pin === undefined ? undefined : graph.netOf(part, pin); if (net !== undefined && !map.has(net)) map.set(net, { part, pin: pin!, past: [] }); };
  for (const { part, def, pins } of graph.parts) {
    if (def.group === "power") { put(up, part.id, def.plus); put(down, part.id, def.minus); }
    else for (const pin of pins) { if (pin.role === "give") put(up, part.id, pin.id); if (def.group === "board" && pin.role === "minus") put(down, part.id, pin.id); }
  }
  const poles = [...up.keys(), ...down.keys()];
  /** On from every net of it through these parts, for as far as they go. */
  const through = (map: typeof up, ways: (def: PartDef) => [string, string][]) => {
    const all = new Map(map);
    for (const [net, pole] of all) for (const { part, def, pin } of graph.nets[net]) for (const [a, b] of ways(def)) {
      const far = pin.id === a ? b : pin.id === b ? a : null;
      const next = far === null ? undefined : graph.netOf(part.id, far);
      if (next !== undefined && !all.has(next) && !poles.includes(next)) all.set(next, { ...pole, past: [...pole.past, part.id] });
    }
    return all;
  };
  const guarded = (def: PartDef): [string, string][] => (GUARDS.has(def.kind) ? [["1", "2"]] : []);
  const [plus, minus] = [through(up, guarded), through(down, guarded)];
  const any = (def: PartDef) => [...guarded(def), ...pairsOf(def)];
  const [far, low] = [through(plus, any), through(minus, any)];
  const found = new Map<string, Across>();
  /** The nets of one part's own poles: the plus side, or the minus side. A board has the pins it gives power from. */
  const polesOf_ = (id: string, side: "up" | "down"): (number | undefined)[] => {
    const item = graph.parts.find((one) => one.part.id === id);
    if (!item) return [];
    if (item.def.group === "power") return [graph.netOf(id, (side === "up" ? item.def.plus : item.def.minus) ?? "")];
    return item.pins.filter((pin) => pin.role === (side === "up" ? "give" : "minus")).map((pin) => graph.netOf(id, pin.id));
  };
  /**
   * Z17-14: contacts short a supply only where the loop they close holds no load. That is so across the two poles of one
   * supply, and across two that stand side by side, since the wire between their other poles closes the loop on its own.
   * Two packs in series with the switch between them make a plain loop through the load, as in a torch, and that is none.
   */
  const shorts = (id: string, from: Pole, to: Pole, a: number, b: number): boolean => {
    if (from.part === to.part) return true;
    const bare = (nets: (number | undefined)[], goal: number) => nets.some((net) => net !== undefined &&
      reach(graph, [net], { parts: (item, its) => item.id === id || !(GUARDS.has(its.kind) || pairsOf(its).length > 0), current: true }).has(goal));
    return bare(polesOf_(from.part, "down"), b) || bare(polesOf_(to.part, "up"), a);
  };
  const look = (high: typeof up, deep: typeof up, loaded: boolean) => {
    for (const { part, def } of graph.parts) for (const [one, two] of pairsOf(def)) for (const [leg, other] of [[one, two], [two, one]]) {
      const [a, b] = [graph.netOf(part.id, leg), graph.netOf(part.id, other)];
      if (found.has(part.id) || a === undefined || b === undefined || a === b || !high.has(a) || !deep.has(b)) continue;
      const [from, to] = [high.get(a)!, deep.get(b)!];
      const past = new Set([...from.past, ...to.past]);
      if (past.has(part.id)) continue;
      // Of two switches in a row, the one that is beside a load is the one that shorts it. The other is in line with it, where it belongs.
      if (loaded && !reach(graph, [a], { parts: (item, its) => item.id === part.id || past.has(item.id) || its.group === "power" || pairsOf(its).length > 0, nets: poles.filter((net) => net !== a && net !== b), current: true }).has(b)) continue;
      if (!shorts(part.id, from, to, a, b)) continue;
      found.set(part.id, { leg, other, plus: { part: from.part, pin: from.pin }, minus: { part: to.part, pin: to.pin }, past, rests: other === "nc" || leg === "nc" });
    }
  };
  look(plus, minus, false);
  look(far, minus, true);
  look(plus, low, true);
  return found;
}
/** Does something always set this input's voltage, even with every switch open? */
function holds(graph: Graph, net: number, self: { part: string }, been: ReadonlySet<number> = new Set()): boolean {
  // Another input of the same chip with a resistor inside holds it too, as RESET joined to SLEEP does.
  if (graph.nets[net].some((node) => node.part.id === self.part && node.pin.held && graph.nets[net].length > 1)) return true;
  if (graph.nets[net].some((node) => node.part.id !== self.part && (drives(node) || node.mode === "pull" || ["give", "minus", "plus", "set"].includes(node.pin.role)))) return true;
  // A board's own pin for 5 V, 3.3 V or minus holds one of its inputs as well as that of any other part does.
  if (graph.nets[net].some((node) => node.part.id === self.part && node.def.group === "board" && (node.pin.role === "give" || node.pin.role === "minus"))) return true;
  // The signal goes on through a level shifter. The slower kind has a resistor of its own on each side.
  for (const { part, def, pin } of graph.nets[net]) if (LEVELS.has(def.kind) && part.id !== self.part && /^[ab]\d$/.test(pin.id)) {
    const other = graph.netOf(part.id, `${pin.id[0] === "a" ? "b" : "a"}${pin.id[1]}`);
    if (def.kind === "levels" || (other !== undefined && other !== net && !been.has(other) && holds(graph, other, { part: part.id }, new Set([...been, net])))) return true;
  }
  const open = reach(graph, [net], { parts: (part, def) => part.id === self.part || CONTACTS.includes(def.kind) || TRANSISTORS.includes(def.kind) || def.group === "chip" || def.group === "drive" || def.group === "board" });
  // A resistor to its own source keeps a transistor off, wherever that source is.
  const source = graph.nets[net].some((node) => node.part.id === self.part && node.pin.id === "g") ? graph.netOf(self.part, "s") : undefined;
  if (source !== undefined && source !== net && open.has(source)) return true;
  return [...open].some((other) => other !== net && graph.nets[other].some((node) => drives(node) || node.mode === "pull" || ["give", "minus", "plus"].includes(node.pin.role)));
}
