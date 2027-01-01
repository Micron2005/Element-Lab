import { chipOf, pinId } from "../code/boards";
import type { Use } from "../code/use";
import { clock } from "./clock";
import { graphOf, type Graph } from "./graph";
import { isModule } from "./modules/links";
import { codeOnly } from "./modules/trouble";
import { msg, type Circuit, type CircuitPart, type Finding, type TestReport } from "./types";

/**
 * Two wires at a module that changed places. From what such a module does one cannot see it: a screen whose clock and data are swapped is as
 * dark as one the code never started, and the code gets the blame. So each pair that the code does something with is tried the other way round.
 * It is only said where the whole circuit then works.
 */
const LONGEST_MS = 5000;
/** What a module is found at fault for by something that its wires can not be the reason of, or that is named and put right already. */
const KNOWN = /^(module\.(crossed|busLoose|address|dark|noCard|shiftBus|shiftFast|needsPull|pullDown|same|other)|loose|noMinus|noPlus|dropsOut|broke|code\.wrongInput)/;
const VAGUE = /^(idle\.|floating|fight|module\.(spiAlone|noAnswer|otherPins|neverAsked|latched)|code\.(fault|stopped|quiet|silent))/;

/** The nets a signal is on, those behind a resistor or a level shifter in its way counted in. */
export function along(graph: Graph, from: number | undefined): number[] {
  const nets = from === undefined ? [] : [from];
  for (const net of nets) for (const { part, def, pin } of graph.nets[net]) {
    const beyond = def.kind === "resistor" ? (pin.id === "1" ? "2" : "1") : def.kind.startsWith("levels") && /^[ab]\d$/.test(pin.id) ? `${pin.id[0] === "a" ? "b" : "a"}${pin.id[1]}` : null;
    const to = beyond === null ? undefined : graph.netOf(part.id, beyond);
    // Not on through plus or minus: a resistor that only holds the wire high or low leads nowhere.
    if (to !== undefined && !nets.includes(to) && !graph.nets[to].some((node) => ["plus", "minus", "give"].includes(node.pin.role))) nets.push(to);
  }
  return nets;
}

export function changedPlaces(circuit: Circuit, report: TestReport, code: { part: CircuitPart; uses: Use[] }[], again: (circuit: Circuit, until: number) => TestReport, until: number): TestReport {
  const told = report.findings.filter((item) => item.level !== "ok");
  // A program that goes on without an answer passes, and yet a module whose clock is somewhere else hears nothing.
  if (!code.length || (report.verdict === "pass" && !told.some((item) => /^module\.(spiAlone|latched)/.test(item.id)))) return report;
  const end = Math.min(until, clock.now() + LONGEST_MS);
  const loud = told.filter((item) => VAGUE.test(item.id));
  const latched = (id: string) => told.some((item) => item.id === `module.latched:${id}`);
  if (report.verdict === "fail" && !loud.length) return report;
  const graph = graphOf(circuit);
  const clockLost = told.some((item) => item.id.startsWith("module.spiAlone"));
  for (const { part, pins, def } of graph.parts) {
    const run = def.run(part);
    if (!isModule(run)) continue;
    const mine = told.filter((item) => item.part === part.id);
    if (mine.some((item) => item.level === "fail" && KNOWN.test(item.id))) continue;
    // One that nothing is said about is only looked at where the code gave up, or nothing could be told at all.
    if (!mine.some((item) => VAGUE.test(item.id)) && !loud.some((item) => item.id.startsWith("code.")) && report.verdict !== "unknown" && !(clockLost && run.device.spi)) continue;
    // The fast wires of a board go to a part of its chip that moves them by itself: what comes in there is never read as a pin.
    const fast = [run.device.spi?.mosi, run.device.spi?.miso];
    const spec = [...run.spec.ins, ...(run.spec.outs ?? [])];
    const used = pins.filter((pin) => spec.includes(pin.id)).filter((pin) => {
      const nets = along(graph, graph.netOf(part.id, pin.id));
      return code.some(({ part: board, uses }) => chipOf(board.kind).ports.some((_, n) => nets.some((net) => graph.nets[net].some((node) => node.part.id === board.id && node.pin.id === pinId(board.kind, n)))
        && uses.some((use) => { const one = use.pins[n]; return one.output || one.readLine || one.reads > 0 || one.pullup || one.changes > 0 || fast.includes(pin.id); })));
    });
    const bus = run.device.spi?.sck ?? run.device.i2c?.scl;
    const pairs = used.flatMap((a, i) => used.slice(i + 1).map((b) => [a.id, b.id] as const)).filter(([a, b]) => graph.netOf(part.id, a) !== graph.netOf(part.id, b) && (!latched(part.id) || (a === "rclk" && b === "srclk")) && (!clockLost || a === bus || b === bus));
    // An Uno has its clock on D13 for good: what is joined there now is the other one of the two.
    const there = (pin: string) => code.some(({ part: board }) => board.kind === "uno" && along(graph, graph.netOf(part.id, pin)).some((net) => graph.nets[net].some((node) => node.part.id === board.id && node.pin.id === "d13")));
    const first = (pair: readonly [string, string]) => (clockLost && pair.some((pin) => pin !== bus && there(pin)) ? 0 : 1);
    for (const [a, b] of pairs.sort((one, two) => first(one) - first(two))) {
      if (clock.now() > end) return report;
      const change = (ref: string) => (ref === `${part.id}.${a}` ? `${part.id}.${b}` : ref === `${part.id}.${b}` ? `${part.id}.${a}` : ref);
      const after = again({ ...circuit, wires: circuit.wires.map((one) => ({ ...one, a: change(one.a), b: change(one.b) })) }, end);
      if (after.verdict !== "pass" || after.findings.some((item) => item.id === `module.latched:${part.id}`) || (clockLost && after.findings.some((item) => item.id.startsWith("module.spiAlone"))) || after.findings.some((item) => item.level === "warn" && /^(noEffect|floating|code\.)/.test(item.id) && !told.some((other) => other.id === item.id))) continue;
      const finding: Finding = { id: `module.swapped:${part.id}`, level: "fail", part: part.id, where: "wiring", swaps: [a, b], text: msg("circuit.module.swapped", { part: { part: part.id }, a: { part: part.id, pin: a }, b: { part: part.id, pin: b } }) };
      // What is gone with the two wires changed back came of them.
      const stays = report.findings.filter((item) => item.level === "ok" || after.findings.some((other) => other.id === item.id));
      return { ...report, verdict: "fail", blame: undefined, headline: msg("circuit.work.mistake"), findings: [finding, ...stays] };
    }
  }
  return report;
}
/** A distance sensor only measures after a push on TRIG. Where no pin that could give one is joined to it, all that the code reads is nothing. */
export function neverAsked(graph: Graph, code: { part: CircuitPart; uses: Use[] }[]): Finding[] {
  return graph.parts.filter(({ part }) => part.kind === "sonar" && graph.netOf(part.id, "trig") !== undefined && graph.netOf(part.id, "echo") !== undefined).flatMap(({ part }): Finding[] => {
    const nodes = along(graph, graph.netOf(part.id, "trig")).flatMap((net) => graph.nets[net]).filter((node) => node.part.id !== part.id && node.def.kind !== "resistor");
    const silent = nodes.every(({ part: other, pin, def }) => def.kind === "cap" || (["in", "minus", "plus"].includes(pin.role)) || code.some(({ part: board, uses }) => board.id === other.id && chipOf(board.kind).ports.some((_, n) => pinId(board.kind, n) === pin.id && uses.every((use) => !use.pins[n].output && !use.pins[n].changes))));
    return silent && code.length ? [{ id: `module.neverAsked:${part.id}`, level: "fail", part: part.id, pin: "trig", where: "wiring", text: msg("circuit.module.neverAsked", { part: { part: part.id }, pin: { part: part.id, pin: "trig" } }) }] : [];
  });
}

/** What people call a pin of a module in their code, where that is not what is printed beside it. */
const CALLED: Record<string, string> = { button: "sw", btn: "sw", key: "sw", switch: "sw", trigger: "trig", data: "dt", clock: "clk" };
/**
 * Two wires that the names in the code say are crossed: its `dt` is the pin that SW is joined to, and its `sw` the one that DT is joined to.
 * Some such swaps show in nothing that the circuit does while nobody turns or presses, so this is where they are seen. Only said where both names are crossed.
 */
export function namedOther(graph: Graph, code: { part: CircuitPart }[]): Finding[] {
  return code.flatMap(({ part: board }): Finding[] => {
    const text = codeOnly(board.code ?? "", chipOf(board.kind).lang === "python");
    const names = new Map<string, number>();
    for (const [, name, pin] of text.matchAll(/\b([A-Za-z_]\w*)\s*(?:=\s*(?:(?:machine\s*\.\s*)?Pin\s*\(\s*)?|[ \t]+)(A?\d+)\b/g)) {
      const plain = name.toLowerCase().replace(/^pin_?|_?pin$/g, "");
      names.set(CALLED[plain] ?? plain, pin[0] === "A" ? 14 + Number(pin.slice(1)) : Number(pin));
    }
    return graph.parts.flatMap(({ part, def, pins }): Finding[] => {
      if (!isModule(def.run(part))) return [];
      const joined = (pin: string, n: number) => n < chipOf(board.kind).ports.length && along(graph, graph.netOf(part.id, pin)).some((net) => graph.nets[net].some((node) => node.part.id === board.id && node.pin.id === pinId(board.kind, n)));
      const known = pins.map((pin) => pin.id).filter((pin) => names.has(pin));
      for (const [i, a] of known.entries()) for (const b of known.slice(i + 1)) {
        const [one, two] = [names.get(a)!, names.get(b)!];
        if (one === two || !joined(a, two) || !joined(b, one) || joined(a, one) || joined(b, two)) continue;
        return [{ id: `module.named:${part.id}`, level: "warn", part: part.id, pin: a, where: "wiring", swaps: [a, b], text: msg("circuit.module.named", { part: { part: part.id }, a: { part: part.id, pin: a }, b: { part: part.id, pin: b }, one: { part: board.id, pin: pinId(board.kind, one) }, two: { part: board.id, pin: pinId(board.kind, two) } }) }];
      }
      return [];
    });
  });
}
