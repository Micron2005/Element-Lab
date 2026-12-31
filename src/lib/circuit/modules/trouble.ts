import { chipOf, pinId } from "../../code/boards";
import type { Use } from "../../code/use";
import { partDef } from "../catalog";
import { apart, type Graph } from "../graph";
import { amount, msg, type CircuitPart, type Finding, type Msg, type Unit } from "../types";
import type { Module } from "./device";
import { isModule } from "./links";

/** Why a module and the code do not understand each other. */
const hex = (address: number) => `0x${address.toString(16).toUpperCase().padStart(2, "0")}`;
const SHIFTERS = new Set(["levels", "levelsFast"]);
/** Whoever tries every address one after the other is looking for what is there, so silence is no mistake. */
const LOOKING = 16;
/** Code without what is only said to the reader. */
const plain = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(\/\/|#(?!include|define)).*$/gm, "");
/**
 * What a sensor can measure, where the page lets it be set to more, so that one can see what happens there. From their data sheets:
 * HC-SR04 2 cm to 4 m; DHT11 0 to 50 °C and 20 to 90 %; a load cell up to what it is made for.
 */
const rangeOf = (part: CircuitPart): [key: string, low: number, high: number, unit: Unit][] =>
  part.kind === "sonar" ? [["cm", 2, 400, "cm"]]
    : part.kind === "dht" && part.options.type === "DHT11" ? [["celsius", 0, 50, "°C"], ["damp", 20, 90, "%"]]
      : part.kind === "scale" ? [["kg", 0, Number(part.options.cell), "kg"]] : [];
export const moduleOf = (part: CircuitPart): Module | null => { const run = partDef(part.kind)?.run(part); return run && isModule(run) ? run : null; };
/** The settings of its address that a module can have. */
const choices = (part: CircuitPart): CircuitPart[] => (partDef(part.kind)?.options.find((item) => item.key === "address")?.values ?? []).map((address) => ({ ...part, options: { ...part.options, address } }));

export function moduleTrouble(graph: Graph, boards: { part: CircuitPart; uses: Use[] }[], seen: (part: string) => { most: Record<string, number>; volts: number; broke: boolean; /** Its supply gave way under it and came back. */ cut?: boolean }): Finding[] {
  const found: Finding[] = [];
  const add = (id: string, part: string, level: Finding["level"], vars: Msg["vars"], where: Finding["where"], more: Partial<Finding> = {}) => found.push({ id: `module.${id}:${part}`, level, part, text: msg(`circuit.module.${id}`, vars), ...(where ? { where } : {}), ...more });
  const modules = graph.parts.flatMap(({ part, pins }) => { const run = moduleOf(part); return run ? [{ part, pins, run }] : []; });
  /** Goes through level shifters. `slow` only through those that can carry the two-wire bus. */
  /** The nets a signal is on: that of the pin, and those behind a resistor in its way. */
  const along = (from: number | undefined): number[] => {
    const nets = from === undefined ? [] : [from];
    for (const net of nets) for (const { part: item, def, pin: at } of graph.nets[net]) {
      const to = def.kind === "resistor" ? graph.netOf(item.id, at.id === "1" ? "2" : "1") : undefined;
      if (to !== undefined && !nets.includes(to)) nets.push(to);
    }
    return nets;
  };
  const across = (part: string, pin: string) => {
    const near = along(graph.netOf(part, pin));
    const beyond = near.flatMap((from) => graph.nets[from]).flatMap(({ part: item, pin: at }) => { const to = SHIFTERS.has(item.kind) && /^[ab]\d$/.test(at.id) ? graph.netOf(item.id, `${at.id[0] === "a" ? "b" : "a"}${at.id[1]}`) : undefined; return to === undefined ? [] : [{ net: to, item }]; });
    return { nets: [...new Set([...near, ...beyond.flatMap((one) => along(one.net))])], fast: beyond.filter(({ item }) => item.kind === "levelsFast").map(({ item }) => item.id) };
  };
  const meets = (part: string, pin: string, board: string) => across(part, pin).nets.some((net) => graph.nets[net].some((node) => node.part.id === board && node.pin.role === "both"));
  // One without power, or whose power gave way under it, cannot answer: that is no mistake in the wires of the bus or in the code.
  const dark = new Set<string>(modules.filter(({ part }) => seen(part.id).cut).map(({ part }) => part.id));
  for (const { part, run } of modules) {
    if (part.kind === "sd" && part.options.card === "no") add("noCard", part.id, "fail", { part: { part: part.id } }, "wiring");
    if (dark.has(part.id) || seen(part.id).most.on || seen(part.id).broke || !["plus", "minus"].every((what) => graph.netOf(part.id, run.spec[what as "plus" | "minus"]) !== undefined)) continue;
    dark.add(part.id);
    add("dark", part.id, "fail", { part: { part: part.id }, now: amount(Math.max(0, seen(part.id).volts), "V"), need: amount(run.spec.least, "V") }, "wiring");
  }
  for (const { part, uses } of boards) {
    const board = { part: part.id };
    const line = (n: number): Msg => (n > 0 ? msg("circuit.code.line", { n }) : msg("circuit.code.somewhere"));
    const asked = new Map<number, { line: number; answered: boolean; crossed: boolean }>();
    for (const use of uses) for (const [address, item] of use.asked) { const was = asked.get(address); asked.set(address, was ? { ...was, answered: was.answered || item.answered, crossed: was.crossed || item.crossed } : item); }
    const low = uses.find((use) => use.busLow)?.busLow;
    // Where a module that would hold them high has no power, that is what is wrong.
    // The same where it has no minus in common with the board: the wiring check says so.
    if (low && modules.some(({ part: item, run }) => run.spec.pulls?.scl && (dark.has(item.id) || graph.netOf(item.id, run.spec.plus) === undefined || apart(graph, part.id, item.id)) && ["sda", "scl"].some((pin) => meets(item.id, pin, part.id)))) continue;
    if (low) add("busLow", part.id, "fail", { board, line: line(low) }, "wiring");
    else if (asked.size < LOOKING) for (const [address, { line: at, answered, crossed }] of [...asked].filter(([, item]) => !item.answered).slice(0, 3)) {
      if (answered) continue;
      const vars = { board, line: line(at), asks: hex(address) };
      const right = modules.find(({ part: item, run }) => run.device.i2c?.talk.answers(address) && !dark.has(item.id));
      if (modules.some(({ part: item, run }) => dark.has(item.id) && [run, ...choices(item).map(moduleOf)].some((one) => one?.device.i2c?.talk.answers(address)))) continue;
      if (right) {
        const { sda, scl } = right.run.device.i2c!;
        if ([sda, scl].every((pin) => meets(right.part.id, pin, part.id)) && apart(graph, part.id, right.part.id)) continue;
        const missing = [sda, scl].find((pin) => !meets(right.part.id, pin, part.id));
        const fast = [sda, scl].flatMap((pin) => across(right.part.id, pin).fast)[0];
        if (missing) add("busLoose", right.part.id, "fail", { ...vars, part: { part: right.part.id }, pin: { part: right.part.id, pin: missing } }, "wiring", { pin: missing });
        else if (fast) add("shiftBus", fast, "fail", { ...vars, part: { part: fast } }, "wiring");
        else add(crossed ? "crossed" : "otherPins", right.part.id, "fail", { ...vars, part: { part: right.part.id } }, "wiring");
        continue;
      }
      const near = modules.find(({ part: item }) => !dark.has(item.id) && choices(item).some((other) => moduleOf(other)?.device.i2c?.talk.answers(address)));
      if (near) add("address", near.part.id, "fail", { ...vars, part: { part: near.part.id }, has: near.part.options.address }, "code");
      else add("noAnswer", `${part.id}.${hex(address)}`, "fail", vars, "wiring", { part: part.id });
    }
    const alone = uses.find((use) => use.spiAlone)?.spiAlone;
    if (alone) add("spiAlone", part.id, "warn", { board, line: line(alone) }, "wiring");
    const fast = uses.find((use) => use.spiFast)?.spiFast;
    if (fast) { const shifter = graph.parts.find(({ part: item }) => item.kind === "levels"); if (shifter) add("shiftFast", shifter.part.id, "fail", { board, line: line(fast.line), part: { part: shifter.part.id }, now: amount(fast.hz, "Hz"), most: amount(fast.most, "Hz") }, "code"); }
    // A pin of 3.3 V on a module that runs on 5 V: it often works, but no one promises it.
    const chip = chipOf(part.kind);
    for (const { part: item, run, pins } of modules) {
      const volts = seen(item.id).volts;
      const need = run.spec.sure?.(volts) ?? 0.7 * Math.min(volts, run.spec.logic ?? Infinity);
      const logic = part.kind === "uno" ? 5 : 3.3;
      if (dark.has(item.id) || need <= logic + 0.05) continue;
      // A resistor in the wire takes nothing off the level: the input takes next to no current through it.
      const pin = pins.find((one) => run.spec.ins.includes(one.id) && !run.spec.pulls?.[one.id] && along(graph.netOf(item.id, one.id)).some((net) => graph.nets[net].some((node) => node.part.id === part.id && chip.ports.some((_, n) => pinId(part.kind, n) === node.pin.id && uses.some((use) => use.pins[n].output)))));
      if (pin) add("signalLow", item.id, "warn", { board, pin: { part: item.id, pin: pin.id }, now: amount(logic, "V"), need: amount(need, "V") }, "wiring", { pin: pin.id });
    }
  }
  // One wire that everyone only ever pulls low needs something that holds it high.
  for (const { part } of modules) if (part.kind === "wire1" && part.options.pull !== "yes") {
    const net = graph.netOf(part.id, "dq");
    if (net === undefined || graph.nets[net].some((node) => node.def.kind === "resistor" || (node.def.kind === "wire1" && node.part.options.pull === "yes"))) continue;
    // The driver of MicroPython switches on the weak resistor inside the board's pin. On a short wire that is enough; the data sheet asks for 4.7 kΩ.
    const weak = boards.find(({ part: board }) => chipOf(board.kind).lang === "python" && graph.nets[net].some((node) => node.part.id === board.id && node.pin.role === "both"));
    if (weak) add("needsPull", part.id, "warn", { pin: { part: part.id, pin: "dq" }, board: { part: weak.part.id } }, "wiring", { pin: "dq", text: msg("circuit.module.needsPullWeak", { pin: { part: part.id, pin: "dq" }, board: { part: weak.part.id } }) });
    else add("needsPull", part.id, "fail", { pin: { part: part.id, pin: "dq" } }, "wiring", { pin: "dq" });
  }
  for (const { part } of modules) {
    // The code reads it as another type than it is: the numbers come out wrong, with nothing else to show for it.
    const types = part.kind === "dht" ? ["DHT11", "DHT22"] : [];
    const named = types.filter((type) => boards.some(({ part: board }) => meets(part.id, "data", board.id) && new RegExp(`\\b${type}\\b`).test(plain(board.code ?? ""))));
    if (named.length === 1 && named[0] !== part.options.type) add("otherType", part.id, "fail", { part: { part: part.id }, has: part.options.type, told: named[0] }, "code");
    // A screen started as one with more or fewer rows than it has.
    const rows = seen(part.id).most.rowsTold;
    if (part.kind === "oled" && rows && rows !== Number(part.options.rows)) add("otherSize", part.id, "fail", { part: { part: part.id }, has: part.options.rows, told: String(rows) }, "code");
    // Set to something it cannot measure: a real one gives a wrong number there, or none.
    for (const [key, low, high, unit] of rangeOf(part)) if (part.values[key] < low || part.values[key] > high) add("range", `${part.id}.${key}`, "warn", { part: { part: part.id }, now: amount(part.values[key], unit), low: amount(low, unit), high: amount(high, unit) }, undefined, { part: part.id });
  }
  return found;
}
