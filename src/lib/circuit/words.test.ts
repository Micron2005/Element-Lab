import { describe, expect, it } from "vitest";
import { circuitEn, circuitEs } from "../i18n/messages/circuit";
import { airEn, airEs } from "../i18n/messages/air";
import { modulesEn, modulesEs } from "../i18n/messages/modules";
import { CATALOG, GROUPS, PIN_MODES } from "./catalog";
import { emptyCircuit, makePart, wire } from "./doc";
import { Sim } from "./engine";
import { fixesFor } from "./fix";
import { makeSay, partNames, showAmount } from "./format";
import { makeCircuit, POWERS, startPlan } from "./make";
import { isMove } from "./moves";
import { BEHAVIOURS, OWN_SHAPE, ownDef } from "./own";
import { starter, STARTERS } from "./starters";
import { runTest } from "./tests";
import { TEST_IDS, type Circuit, type Msg, type OwnBehaviour } from "./types";

const books = { en: { ...circuitEn, ...modulesEn, ...airEn } as Record<string, string>, es: { ...circuitEs, ...modulesEs, ...airEs } as Record<string, string> };
const missing = new Set<string>();
/** Like the app's own translator, but remembers anything that would show as a bare key or an unfilled gap. */
const speak = (book: Record<string, string>) => (key: string, vars: Record<string, string | number> = {}) => {
  if (book[key] === undefined) missing.add(key);
  const text = (book[key] ?? key).replace(/\{(\w+)\}/g, (gap, name) => (vars[name] === undefined ? gap : String(vars[name])));
  if (/\{\w+\}/.test(text)) missing.add(`${key}: ${text}`);
  return text;
};
const read = (circuit: Circuit, message: Msg) => Object.values(books).map((book) => makeSay(speak(book), "en-US", circuit)(message));
const own = (behaviour: OwnBehaviour) => ({ id: behaviour, name: "x", sheet: "", behaviour, pins: OWN_SHAPE[behaviour].roles.map((_, k) => `P${k + 1}`), numbers: {} });
const has = (key: string) => { for (const book of Object.values(books)) if (!book[key]) missing.add(key); };

describe("words", () => {
  it("names every part, setting and choice in both languages", () => {
    for (const def of CATALOG) {
      has(`circuit.part.${def.kind}`);
      has(`circuit.part.${def.kind}.for`);
      for (const pin of def.pins(makePart(def.kind))) if (!pin.mark) has(`circuit.pin.${pin.id}`);
      for (const value of def.values) has(`circuit.value.${value.key}`);
      for (const option of def.options) {
        has(`circuit.option.${option.key}`);
        if (!option.plain) for (const choice of option.values) has(`circuit.choice.${choice}`);
      }
    }
    for (const group of GROUPS) has(`circuit.group.${group}`);
    for (const mode of PIN_MODES) has(`circuit.mode.${mode}`);
    for (const id of STARTERS) { has(`circuit.starter.${id}`); has(`circuit.starter.${id}.copy`); }
    for (const id of TEST_IDS) has(`circuit.test.${id}`);
    for (const behaviour of BEHAVIOURS) {
      has(`circuit.own.behaviour.${behaviour}`);
      for (const role of OWN_SHAPE[behaviour].roles) has(`circuit.own.role.${role}`);
      if (isMove(behaviour)) { const def = ownDef(own(behaviour)); for (const value of def.values) has(`circuit.value.${value.key}`); for (const option of def.options) { has(`circuit.option.${option.key}`); for (const choice of option.values) has(`circuit.choice.${choice}`); } }
      for (const number of OWN_SHAPE[behaviour].numbers) has(`circuit.own.num.${number.word}`);
    }
    expect([...missing]).toEqual([]);
  });

  it("has words for every limit a part can reach", () => {
    for (const def of CATALOG) for (const flip of [false, true]) {
      const pins = def.pins(makePart(def.kind));
      const circuit: Circuit = { ...emptyCircuit("x"), parts: [makePart(def.kind, [], { id: "x" }), makePart("bench", [], { id: "b", values: { volts: 5 } })], wires: pins.map((pin, k) => ({ id: `w${k}`, a: `x.${pin.id}`, b: (k % 2 === 0) === flip ? "b.plus" : "b.minus" })) };
      const sim = new Sim(circuit);
      sim.run(0.02);
      for (const limit of sim.state("x")!.limits) has(`circuit.limit.${limit.id}`);
    }
    expect([...missing]).toEqual([]);
  });

  it.each(TEST_IDS)("fills every gap in what the %s test and its fixes say", { timeout: 20_000 }, (id) => {
    const circuits = [
      ...STARTERS.map((id) => starter(id, id)),
      ...POWERS.sense.map((power) => makeCircuit({ ...startPlan(), goal: "sense", power }, "x").circuit),
      emptyCircuit("x"),
      wire("x", { r: ["resistor"], l: ["led"] }, ["r.2 l.a"]),
      wire("x", { b: ["aa"], c: ["nine"], l: ["led"], m: ["motor", { jam: "yes" }] }, ["b.plus c.plus l.k m.1", "l.a b.minus c.minus m.2"]),
      wire("x", { b: ["lithium", { guard: "no" }], s: ["button"], q: ["nmos", { model: "2N7000" }], m: ["motor"], p: ["uno"], u: ["driver2"], n: ["motor"] }, ["b.plus s.1 m.1 u.vm u.vcc", "s.2 q.g", "m.2 q.d", "q.s b.minus u.gnd", "u.ao1 n.1", "u.ao2 n.2", "p.d3 u.ain1"]),
      wire("x", { b: ["coin"], m: ["motor"], r: ["resistor"] }, ["b.plus m.1 r.1", "m.2 r.2 b.minus"]),
      wire("x", { b: ["bench", { volts: 30, most: 5 }], u: ["driver1"], g: ["reg5"], c: ["cap", { type: "can" }], l: ["led"] }, ["b.minus u.vcc c.1 l.a", "b.plus u.gnd g.in c.2 l.k"]),
    ];
    for (const circuit of circuits) {
      const report = runTest(circuit, id);
      for (const message of [report.headline, ...report.findings.map((item) => item.text), ...report.notes, ...report.numbers.flatMap((item) => [item.label, item.value])]) read(circuit, message);
      for (const fix of fixesFor(circuit, id, report, 400)) read(circuit, fix.text);
    }
    expect([...missing]).toEqual([]);
  });

  it("gives the reason for every part it chooses", () => {
    for (const plan of [{ goal: "light" as const, count: 2 }, { goal: "spin" as const }, { goal: "move" as const, move: "push" as const }, { goal: "move" as const, move: "angle" as const }, { goal: "move" as const, move: "both" as const }, { goal: "sense" as const }]) {
      for (const power of POWERS[plan.goal]) { const made = makeCircuit({ ...startPlan(), ...plan, power }, "x"); made.why.forEach((why) => read(made.circuit, why)); }
    }
    expect([...missing]).toEqual([]);
  });

  it("writes amounts the way people do", () => {
    expect([[0.012, "A"], [4700, "Ω"], [1e-7, "F"], [0.9999, "A"], [3e-8, "A"], [0.5, "h"], [55, "%"], [118.4, "°C"], [4000, "s"]].map(([n, u]) => showAmount(n as number, u as "A", "en-US").replace("\u00a0", " "))).toEqual(["12 mA", "4.7 kΩ", "100 nF", "1 A", "0 A", "30 min", "55%", "118 °C", "4,000 s"]);
  });
  it("numbers parts that share a name", () => {
    const circuit = wire("x", { a: ["led"], b: ["led"], c: ["motor"] }, []);
    expect([...partNames(circuit, speak(books.en)).values()]).toEqual(["LED 1", "LED 2", "Small motor"]);
  });
});
