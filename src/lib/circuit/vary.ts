import { partDef } from "./catalog";
import { isMove } from "./moves";
import { OWN } from "./own";
import type { Seen, Trial } from "./trial";
import { amount, msg, type Amount, type Circuit, type CircuitPart, type Finding, type Msg, type OwnPart, type TestReport } from "./types";
import { clock } from "./clock";

/**
 * Real parts are never quite what is printed on them. This says how far off they may be: from the marks on ordinary parts and the least and most
 * in data sheets, and where no maker says (motors, coils that people wind) from how much two of the same usually differ.
 */
type Range = readonly [least: number, most: number];
/** What is off, and by which factor at the two ends. "volts" of a light is a step in volts instead. */
type Offs = Record<string, Range>;
const by = (share: number): Range => [1 - share, 1 + share];
const GATES: Record<string, Range> = { "2N7000": [0.45, 1.65], IRLZ44N: [0.5, 1], IRFZ44N: [0.5, 1], AO3400A: [0.45, 1], AO3401A: [0.4, 1], IRF9540N: [0.5, 1] };
/** Numbers of the part itself, as typed in. */
const VALUES: Record<string, Offs> = {
  resistor: { ohms: by(0.05) }, knob: { ohms: by(0.2) }, cap: { farads: by(0.2) }, coil: { henry: by(0.2), ohms: by(0.1) }, zener: { zener: by(0.05) }, bench: { volts: by(0.01) }, boost: { volts: by(0.03) }, buck: { volts: by(0.03) },
};
/** What the part has inside, which nobody types in. The parts themselves read these from `differs`. */
const inside = (part: CircuitPart): Offs => {
  switch (part.kind) {
    case "led": return { volts: part.options.colour === "red" || part.options.colour === "yellow" ? [-0.2, 0.3] : [-0.3, 0.4] };
    case "rgb": return { volts: [-0.3, 0.4] };
    case "npn": case "pnp": return { gain: [0.5, 1.6] };
    case "nmos": case "pmos": return { gate: GATES[part.options.model] ?? by(0.3) };
    case "aa": case "nine": return { volts: [0.96, 1.02], ohms: [0.8, 1.6] };
    case "coin": case "lithium": return { volts: by(0.015), ohms: [0.8, 1.6] };
    case "usb": return { volts: [0.941, 1.04] };
    case "reg5": case "reg33": return { volts: by(0.03) };
    case "motor": case "gearmotor": return { rpm: by(0.15), stall: by(0.15), idle: by(0.3) };
    case "relay": return { ohms: by(0.1) };
    case "ldr": return { ohms: [0.5, 2] };
    case "ntc": return { ohms: by(0.05) };
    default: return {};
  }
};
const OWN_OFFS: Offs = { ohms: by(0.1), henry: by(0.25), each: by(0.12), rub: [0.6, 1.7], farN: by(0.2), midN: by(0.2), nearN: by(0.2), spring: by(0.15), stallNm: by(0.15), sec60: by(0.15), stallAmps: by(0.15), outVolts: by(0.03), onVolts: by(0.15) };

interface Off { part: string; key: string; range: Range; where: "value" | "inside" | "own" }
export function offsOf(circuit: Circuit): Off[] {
  return circuit.parts.flatMap((part): Off[] => {
    const own = part.kind.startsWith(OWN) ? circuit.own.find((item) => OWN + item.id === part.kind) : undefined;
    if (own) return Object.entries(OWN_OFFS).filter(([key]) => (own.numbers[key] ?? 0) !== 0 && (key !== "ohms" || isMove(own.behaviour))).map(([key, range]) => ({ part: part.id, key, range, where: "own" }));
    const list = (offs: Offs, where: Off["where"]) => Object.entries(offs).map(([key, range]): Off => ({ part: part.id, key, range, where }));
    return [...list(VALUES[part.kind] ?? {}, "value"), ...list(inside(part), "inside")];
  });
}
const plain = ({ range: [least] }: Off) => (least < 0 ? 0 : 1);
/** The circuit built with these parts. Two parts typed in from one sheet differ from each other as well. */
export function built(circuit: Circuit, offs: Off[], how: number[]): Circuit {
  const own: OwnPart[] = [...circuit.own];
  const parts = circuit.parts.map((part) => {
    const mine = offs.map((off, k) => ({ ...off, by: how[k] })).filter((off) => off.part === part.id && off.by !== plain(off));
    if (!mine.length) return part;
    const next: CircuitPart = { ...part, values: { ...part.values } };
    for (const off of mine) if (off.where === "value") next.values[off.key] *= off.by; else if (off.where === "inside") next.differs = { ...next.differs, [off.key]: off.by };
    const typed = mine.filter((off) => off.where === "own");
    if (typed.length) {
      const from = circuit.own.find((item) => OWN + item.id === part.kind)!;
      const made = { ...from, id: `${from.id}~${part.id}`, numbers: { ...from.numbers } };
      for (const off of typed) made.numbers[off.key] *= off.by;
      own.push(made);
      next.kind = OWN + made.id;
    }
    return next;
  });
  return { ...circuit, parts, own };
}

/** The same builds every time, so that an answer does not change by itself. */
const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const c = (key: string, vars?: Msg["vars"]) => msg(`circuit.vary.${key}`, vars);
const BUILDS = 24;

/** What an output did at its strongest, in its own units. */
function did(part: CircuitPart, runs: Trial[]): Amount | null {
  const top = (of: (seen: Seen) => number | undefined) => Math.max(...runs.map((run) => { const seen = run.parts.get(part.id); return (seen && of(seen)) ?? 0; }));
  const light = top((seen) => seen.most.light);
  if (light > 0) return amount(light * 100, "%");
  const rpm = top((seen) => (seen.most.rpm === undefined ? undefined : Math.max(seen.most.rpm, -seen.least.rpm)));
  if (rpm > 0) return amount(rpm, "rpm");
  const amps = top((seen) => seen.amps);
  return amps > 0 ? amount(amps, "A") : null;
}

export interface Tools {
  /** The whole test, with its reasons. */
  work: (circuit: Circuit, end: number) => TestReport;
  /** One look at each setting of the switches. */
  look: (circuit: Circuit, end: number) => Trial[];
  /** Whether everything ran and nothing was pushed too far. */
  fine: (circuit: Circuit, runs: Trial[]) => boolean;
}
/** Builds it many times over with other parts from the same bags, and tries each. */
export function testVary(circuit: Circuit, end: number, { work, look, fine }: Tools): TestReport {
  const start = clock.now();
  const first = work(circuit, end);
  // One that does not work as drawn needs that put right first.
  if (first.verdict !== "pass") return { ...first, headline: first.verdict === "fail" ? c("first", { why: first.headline }) : first.headline };
  const offs = offsOf(circuit);
  if (!offs.length) return { verdict: "pass", headline: c("nothing"), findings: [], notes: [], numbers: [] };
  const roll = dice(4711);
  const shown = circuit.parts.filter((part) => partDef(part.kind, circuit.own)?.output);
  const seen = new Map<string, Amount[]>();
  const keep = (runs: Trial[]) => { for (const part of shown) { const now = did(part, runs); if (now) seen.set(part.id, [...(seen.get(part.id) ?? []), now]); } };
  keep(look(circuit, end));
  const until = start + (end - start) * 0.7;
  const bad: { how: number[]; report: TestReport; far: boolean }[] = [];
  const tried = { usual: 0, far: 0 };
  let open = 0;
  for (let k = 0; k < BUILDS && clock.now() < until; k += 1) {
    // Every third one has each part as far off as it may be. That is rare, and shows what it would take.
    const far = k % 3 === 2;
    const how = offs.map(({ range: [least, most] }) => (far ? (roll() < 0.5 ? least : most) : least + (most - least) * ((roll() + roll()) / 2)));
    const real = built(circuit, offs, how);
    const runs = look(real, end);
    if (runs.every((run) => run.finished) && fine(real, runs)) { keep(runs); tried[far ? "far" : "usual"] += 1; continue; }
    const report = work(real, end);
    if (report.verdict === "unknown") { open += 1; continue; }
    tried[far ? "far" : "usual"] += 1;
    if (report.verdict === "fail") bad.push({ how, report, far });
  }
  const all = tried.usual + tried.far;
  if (all < 3) return { verdict: "unknown", blame: "limit", headline: c("slow", { count: all }), findings: [], notes: [], numbers: [] };
  const findings: Finding[] = [];
  const told = new Set<string>();
  // Which part is behind it? The one that, put back to what it should be, makes that build work again.
  for (const { how, report, far } of bad) {
    if (clock.now() > end || told.size > 3) break;
    let found = false;
    for (const part of circuit.parts) {
      const mine = offs.map((off, k) => ({ ...off, k })).filter((off) => off.part === part.id);
      if (!mine.length || clock.now() > end) continue;
      if (told.has(part.id)) { found = true; continue; }
      const back = how.map((value, k) => (offs[k].part === part.id ? plain(offs[k]) : value));
      if (work(built(circuit, offs, back), end).verdict !== "pass") continue;
      found = true;
      told.add(part.id);
      const worst = mine.reduce((a, b) => (Math.abs(how[b.k] - plain(b)) > Math.abs(how[a.k] - plain(a)) ? b : a));
      const value = how[worst.k];
      const what = msg(`circuit.vary.of.${worst.key}`);
      const text = plain(worst) === 0 ? c(value > 0 ? "partUp" : "partDown", { part: { part: part.id }, what, off: amount(Math.abs(value), "V"), why: report.headline }) : c(value > 1 ? "partUp" : "partDown", { part: { part: part.id }, what, off: amount(Math.round(Math.abs(value - 1) * 100), "%"), why: report.headline });
      findings.push({ id: `vary:${part.id}`, level: far ? "warn" : "fail", part: part.id, text });
    }
    if (!found && !told.has("")) { told.add(""); findings.push({ id: "vary:together", level: far ? "warn" : "fail", text: c("together", { why: report.headline }) }); }
  }
  const usualBad = bad.filter((item) => !item.far).length;
  if (usualBad) for (const item of findings) item.level = "fail";
  const numbers = [...seen].filter(([, list]) => list.length > 1).slice(0, 8).map(([id, list]) => {
    const { u } = list[0];
    const ns = list.map((item) => item.n);
    return { label: msg("circuit.vary.label", { part: { part: id } }), value: msg("circuit.vary.between", { low: amount(Math.min(...ns), u), high: amount(Math.max(...ns), u) }) };
  });
  const notes = [c("note"), ...(open ? [c("open", { count: open })] : [])];
  const headline = usualBad ? c("fail", { bad: bad.length, count: all }) : bad.length ? c("rare", { bad: bad.length, count: all }) : c("pass", { count: all });
  return { verdict: usualBad ? "fail" : "pass", ...(usualBad ? { blame: "design" as const } : {}), headline, findings, notes, numbers };
}
