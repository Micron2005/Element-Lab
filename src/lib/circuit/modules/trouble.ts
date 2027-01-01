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
/** What a DS18B20 surely takes to minus when it pulls its wire low, in amps (its data sheet, at 0.4 V). */
const PROBE_SINKS = 0.004;
/**
 * Code without what is only said to the reader and without what it prints: a word in a message or a remark says nothing about what the code does.
 * Read one letter after the other, since a remark can hold a quote and a text can hold what looks like a remark.
 */
export function codeOnly(code: string, python: boolean): string {
  let out = "";
  for (let k = 0; k < code.length; ) {
    const [one, two, three] = [code[k], code.slice(k, k + 2), code.slice(k, k + 3)];
    if (python && (three === '"""' || three === "'''")) { const end = code.indexOf(three, k + 3); k = end < 0 ? code.length : end + 3; out += '""'; }
    else if (one === '"' || one === "'") { let at = k + 1; while (at < code.length && code[at] !== one && code[at] !== "\n") at += code[at] === "\\" ? 2 : 1; k = at + 1; out += '""'; }
    else if (python ? one === "#" : two === "//") { const end = code.indexOf("\n", k); k = end < 0 ? code.length : end; }
    else if (!python && two === "/*") { const end = code.indexOf("*/", k + 2); k = end < 0 ? code.length : end + 2; out += " "; }
    else { out += one; k += 1; }
  }
  return out;
}
/** The type of warmth sensor that the code takes it for. DHT21 and the AM23 ones send their numbers as a DHT22 does; the library also takes the bare numbers 11, 21 and 22. */
export function dhtTold(code: string, python: boolean): string[] {
  const text = codeOnly(code, python);
  // A name that stands for another, as in `#define DHTTYPE DHT22` or `const int kind = 22;`.
  const names = new Map<string, string>();
  for (const found of text.matchAll(/#define[ \t]+(\w+)[ \t]+(\w+)|\b(?:const\s+)?(?:int|byte|uint8_t)\s+(\w+)\s*=\s*(\w+)\s*;/g)) names.set(found[1] ?? found[3], found[2] ?? found[4]);
  const value = (word: string) => { let now = word; for (let n = 0; n < 4 && names.has(now); n += 1) now = names.get(now)!; return now; };
  const type = (word: string) => (/^(DHT11|11)$/.test(word) ? "DHT11" : /^(DHT22|DHT21|AM2302|AM2301|22|21)$/.test(word) ? "DHT22" : null);
  const told = new Set<string>();
  // The second thing given where the sensor is made, whatever it is called there.
  for (const found of text.matchAll(/\bDHT(?:_Unified)?\s+\w+\s*\(\s*\w+\s*,\s*(\w+)/g)) { const one = type(value(found[1])); if (one) told.add(one); }
  // Where that is not how it is made, as in MicroPython: the names themselves.
  if (!told.size) for (const found of text.matchAll(/\b(DHT11|DHT22|DHT21|AM2302|AM2301)\b/g)) told.add(type(found[1])!);
  return [...told];
}
/** The words by which code names the driver of a part on the two-wire bus, and the addresses such a part can have. */
const DRIVERS: Record<string, { words: RegExp; at: number[] }> = {
  mpu6050: { words: /MPU6050|mpu6050/, at: [0x68, 0x69] }, clock: { words: /DS3231|ds3231|RTClib/, at: [0x68] }, bme280: { words: /BME280|bme280/, at: [0x76, 0x77] }, bh1750: { words: /BH1750|bh1750/, at: [0x23, 0x5c] },
  oled: { words: /SSD1306|ssd1306|SH1106|sh1106/, at: [0x3c, 0x3d] }, lcd: { words: /LiquidCrystal_I2C|I2cLcd|i2c_lcd/, at: [0x27, 0x3f] }, servos16: { words: /PCA9685|pca9685|PWMServoDriver/, at: [0x40] },
};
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
  // A sensor that gives a voltage and is fed less than it works on gives none: what the code reads from it then says nothing. A gas sensor's heater
  // and a current sensor are made for 5 V and stay off on 3.3 V.
  for (const { part, def, pins } of graph.parts) {
    const { on, need, fed } = seen(part.id).most;
    if (isModule(def.run(part)) || need === undefined || on || seen(part.id).broke || pins.slice(0, 2).some((pin) => graph.netOf(part.id, pin.id) === undefined) || !(fed > 0.5)) continue;
    add("dark", part.id, "fail", { part: { part: part.id }, now: amount(Math.max(0, fed), "V"), need: amount(need, "V") }, "wiring", { pin: pins[0].id });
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
  // A resistor that holds the wire high harder than the probe can pull it low. Its sheet promises 4 mA at 0.4 V; three times as much is past any doubt.
  for (const { part } of modules) if (part.kind === "wire1" && !dark.has(part.id)) {
    const [net, plus] = ["dq", "vcc"].map((pin) => graph.netOf(part.id, pin));
    if (net === undefined || plus === undefined) continue;
    // Any plus pulls, not only the one the probe itself is fed from: what that one gives is its own figure.
    const own = (at: number): number => (at === plus ? seen(part.id).volts : Math.max(0, ...graph.nets[at].map((node) => (node.pin.role !== "give" ? 0 : node.def.group !== "board" ? (node.part.values.volts ?? seen(part.id).volts) : node.pin.id.startsWith("3") ? 3.3 : 5))));
    const pulls = graph.nets[net].filter((node) => node.def.kind === "resistor").flatMap((node) => { const at = graph.netOf(node.part.id, node.pin.id === "1" ? "2" : "1"); const volts = at === undefined || at === net ? 0 : own(at); return volts > 0.4 ? [{ part: node.part, volts }] : []; });
    const amps = pulls.reduce((sum, pull) => sum + (pull.volts - 0.4) / pull.part.values.ohms, 0);
    if (!pulls.length || amps <= PROBE_SINKS * 1.25) continue;
    const least = pulls.reduce((a, b) => (b.part.values.ohms < a.part.values.ohms ? b : a)).part;
    add("pullStrong", least.id, amps > PROBE_SINKS * 3 ? "fail" : "warn", { part: { part: least.id }, probe: { part: part.id }, now: amount(amps, "A"), most: amount(PROBE_SINKS, "A") }, "wiring");
  }
  // Its resistor is there, but goes to minus: that holds the wire low for good, and the probe cannot answer either.
  for (const { part } of modules) if (part.kind === "wire1" && part.options.pull !== "yes") {
    const [net, minus, plus] = ["dq", "gnd", "vcc"].map((pin) => graph.netOf(part.id, pin));
    if (net === undefined || minus === undefined) continue;
    const pulls = graph.nets[net].filter((node) => node.def.kind === "resistor").map((node) => ({ node, far: graph.netOf(node.part.id, node.pin.id === "1" ? "2" : "1") }));
    const down = pulls.find((one) => one.far === minus);
    if (down && !pulls.some((one) => one.far !== undefined && one.far === plus)) add("pullDown", part.id, "fail", { pin: { part: part.id, pin: "dq" }, part: { part: down.node.part.id }, to: { part: part.id, pin: "vcc" } }, "wiring", { pin: "dq", move: { from: `${down.node.part.id}.${down.node.pin.id === "1" ? "2" : "1"}`, to: `${part.id}.vcc` } });
  }
  // Parts on the two-wire bus.
  for (const { part: board, uses } of boards) {
    const text = codeOnly(board.code ?? "", chipOf(board.kind).lang === "python");
    const on = modules.filter(({ part, run }) => run.device.i2c && !dark.has(part.id) && [run.device.i2c.sda, run.device.i2c.scl].every((pin) => meets(part.id, pin, board.id)));
    const where = (run: Module) => Array.from({ length: 128 }, (_, n) => n).filter((address) => run.device.i2c!.talk.answers(address));
    // Two that answer at the same address: the board cannot tell them apart.
    on.forEach((one, k) => on.slice(k + 1).forEach((two) => {
      const both = where(one.run).find((address) => two.run.device.i2c!.talk.answers(address));
      if (both === undefined) return;
      // The one that can be set to another address that is free is the one to change.
      const free = (item: typeof one) => choices(item.part).find((other) => { const run = moduleOf(other); return run && !where(run).some((address) => on.some((third) => third !== item && third.run.device.i2c!.talk.answers(address))); });
      const moved = free(two) ? two : free(one) ? one : null;
      add(moved ? "sameAddress" : "sameAddressFixed", (moved ?? two).part.id, "fail", { part: { part: one.part.id }, other: { part: two.part.id }, asks: hex(both), ...(moved ? { now: free(moved)!.options.address } : {}) }, "wiring");
    }));
    // The code is written for another part than the one that answers there.
    for (const { part, run } of on) {
      const mine = DRIVERS[part.kind];
      if (!mine || mine.words.test(text)) continue;
      const other = Object.entries(DRIVERS).find(([kind, driver]) => kind !== part.kind && driver.words.test(text) && !on.some((item) => item.part.kind === kind) && driver.at.some((address) => run.device.i2c!.talk.answers(address)));
      if (other) add("otherDriver", part.id, "fail", { part: { part: part.id }, told: msg(`circuit.part.${other[0]}`), asks: hex(where(run)[0]) }, "code");
    }
    // The code names its driver, yet never calls the address it is set to: it calls another one that this part could have.
    const asked = new Set(uses.flatMap((use) => [...use.asked.keys()]));
    if (asked.size > 0 && asked.size < LOOKING) for (const { part, run } of on) {
      const mine = DRIVERS[part.kind];
      if (!mine?.words.test(text) || where(run).some((address) => asked.has(address))) continue;
      const calls = choices(part).flatMap((other) => { const one = moduleOf(other); return one ? where(one).filter((address) => asked.has(address)) : []; })[0];
      const line = Math.max(0, ...uses.map((use) => use.asked.get(calls ?? -1)?.line ?? 0));
      if (calls !== undefined && !found.some((item) => item.id === `module.address:${part.id}`)) add("address", part.id, "fail", { board: { part: board.id }, line: line > 0 ? msg("circuit.code.line", { n: line }) : msg("circuit.code.somewhere"), asks: hex(calls), part: { part: part.id }, has: part.options.address }, "code");
    }
  }
  for (const { part } of modules) {
    // The code reads it as another type than it is: the numbers come out wrong, with nothing else to show for it.
    const named = part.kind === "dht" ? [...new Set(boards.filter(({ part: board }) => meets(part.id, "data", board.id)).flatMap(({ part: board }) => dhtTold(board.code ?? "", chipOf(board.kind).lang === "python")))] : [];
    if (named.length === 1 && named[0] !== part.options.type) add("otherType", part.id, "fail", { part: { part: part.id }, has: part.options.type, told: named[0] }, "code");
    // A strip of WS2812B lights takes green first, then red, then blue. Code that sends them in another order shows other colours than it means.
    if (part.kind === "strip") for (const { part: board } of boards.filter(({ part: board }) => meets(part.id, "din", board.id))) {
      const told = /\bNEO_(RGB|RBG|BRG|BGR|GBR)\b/.exec(codeOnly(board.code ?? "", chipOf(board.kind).lang === "python"))?.[1];
      if (told) add("colourOrder", part.id, "warn", { part: { part: part.id }, told: `NEO_${told}` }, "code");
    }
    // A screen started as one with more or fewer rows than it has.
    const rows = seen(part.id).most.rowsTold;
    if (part.kind === "oled" && rows && rows !== Number(part.options.rows)) add("otherSize", part.id, "fail", { part: { part: part.id }, has: part.options.rows, told: String(rows) }, "code");
    // Set to something it cannot measure: a real one gives a wrong number there, or none.
    for (const [key, low, high, unit] of rangeOf(part)) if (part.values[key] < low || part.values[key] > high) add("range", `${part.id}.${key}`, "warn", { part: { part: part.id }, now: amount(part.values[key], unit), low: amount(low, unit), high: amount(high, unit) }, undefined, { part: part.id });
  }
  return found;
}
