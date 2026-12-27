import { partDef } from "./catalog";
import { makePart, newId } from "./doc";
import { graphOf, supplies } from "./graph";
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
      say("pullDown", pin, join(join(next, `${pull.id}.1`, `${part.id}.${finding.pin}`), `${pull.id}.2`, minusRef));
      if (plusRef) say("pullUp", pin, join(join(next, `${pull.id}.1`, `${part.id}.${finding.pin}`), `${pull.id}.2`, plusRef));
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
    if (what === "lowSupply" || what === "headroom" || what === "tooHeavy" || what === "dim" || what === "tooLittle") higher();
    if ((what === "headroom" || overloaded) && def.kind === "reg5") say("buck", me, setPart(circuit, part.id, { volts: 5 }, {}, "buck"));
    if (what === "headroom" && def.kind === "reg5") say("boost", me, setPart(circuit, part.id, { volts: 5 }, {}, "boost"));
    if (reason === "supply" || what === "tripped" || what === "sags" || what === "fuse") stronger();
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
    if (what === "boardOff") say("cable", me, setPart(circuit, part.id, {}, { usb: "yes" }));
    if (what === "loose" && (finding.pin ?? finding.id.split(".")[1])) {
      const pin = finding.pin ?? finding.id.split(".")[1];
      const ref = `${part.id}.${pin}`;
      for (const to of [minusRef, plusRef]) if (to && to !== ref) say("joinPin", { pin: { part: part.id, pin }, to: { part: to.split(".")[0], pin: to.split(".")[1] } }, join(circuit, ref, to));
    }
    if (reason === "volts" && overloaded && def.kind === "cap") for (const rated of [16, 25, 50, 100]) if (rated > part.values.rated) say("rated", { ...me, now: amount(rated, "V") }, setPart(circuit, part.id, { rated }));
  }
  if (what === "noGround") {
    const [, a, b] = finding.id.split(":");
    const ground = (id: string) => { const item = circuit.parts.find((entry) => entry.id === id); const pin = item && partDef(item.kind, circuit.own)?.pins(item).find((entry) => entry.role === "minus" && graph.netOf(id, entry.id) !== undefined) ; return pin ? `${id}.${pin.id}` : null; };
    const from = ground(a) ?? (circuit.parts.find((item) => item.id === a) ? `${a}.${partDef(circuit.parts.find((item) => item.id === a)!.kind, circuit.own)?.minus ?? "gnd"}` : null);
    for (const to of [ground(b), ...sources.map((item) => `${item.part.id}.${partDef(item.part.kind)!.minus}`)]) if (from && to && from !== to) say("joinGround", { a: { part: a }, b: { part: to.split(".")[0] } }, join(circuit, from, to));
  }
  if (what === "short" || what === "fight") {
    // Which single wire is to blame? Taking it away must leave everything else working.
    const pin = part && def ? graph.netOf(part.id, def.plus ?? def.pins(part)[0].id) : undefined;
    const near = pin === undefined ? circuit.wires : circuit.wires.filter((wire) => { const [id, name] = wire.a.split("."); return graph.netOf(id, name) === pin; });
    for (const wire of near) {
      const [a, b] = [wire.a, wire.b].map((ref) => ({ part: ref.split(".")[0], pin: ref.split(".")[1] }));
      say("cut", { a, b }, { ...circuit, wires: circuit.wires.filter((item) => item !== wire) });
    }
  }
  return list;
}

const fails = (report: TestReport) => report.findings.filter((item) => item.level === "fail");

/** Fixes that were put into a copy of the circuit, tested again, and helped without breaking anything else. */
export function fixesFor(circuit: Circuit, test: TestId, before: TestReport, milliseconds = 5000): Fix[] {
  // A battery test that failed did so because the circuit does not work.
  if (test === "battery" && before.verdict === "fail") return fixesFor(circuit, "work", runTest(circuit, "work"), milliseconds);
  const end = Date.now() + milliseconds;
  const fixes: Fix[] = [];
  const old = new Set(fails(before).map((item) => item.id));
  for (const finding of before.findings) {
    if (finding.level !== "fail" && finding.level !== "warn") continue;
    let kept = 0;
    let bestLeft = Infinity;
    let bestWarns = Infinity;
    for (const [key, vars, next] of drafts(circuit, finding)) {
      if (Date.now() > end) return fixes;
      const after = runTest(next, test);
      if (after.blame === "fault" || after.blame === "limit") continue;
      const left = fails(after);
      // It must be gone, or no longer stop anything, and nothing new may appear.
      if (after.findings.some((item) => item.id === finding.id && (item.level === "fail" || finding.level === "warn")) || left.some((item) => !old.has(item.id))) continue;
      if (finding.level === "fail" && left.length >= old.size) continue;
      const warns = after.findings.filter((item) => item.level === "warn").length;
      if (kept && (left.length > bestLeft || (left.length === bestLeft && warns >= bestWarns))) continue;
      [bestLeft, bestWarns] = [left.length, warns];
      if (kept) fixes.pop();
      fixes.push({ id: `${finding.id}/${key}`, finding: finding.id, text: text(key, vars), circuit: next });
      kept += 1;
      if (!left.length && !warns) break;
    }
  }
  return fixes;
}
