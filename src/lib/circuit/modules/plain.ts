import type { OptionDef, PartDef, PinDef, Role, ValueDef } from "../catalog";
import type { Limit, Running, View } from "../engine";
import { Awake, BODY, Coil, between, signals, sink, source, stampDiode, supply } from "../models";
import type { CircuitPart, Unit } from "../types";

/** Modules without a chip that talks: they give a voltage, or join two pins. The circuit itself does the rest. */
const pin = (id: string, role: Role, mark: string, spare?: boolean): PinDef => ({ id, role, mark, ...(spare ? { spare } : {}) });
const live = (key: string, unit: Unit, start: number, min: number, max: number): ValueDef => ({ key, unit, start, min, max, live: true });
const choice = (key: string, ...values: string[]): OptionDef => ({ key, values, live: true });
const fixed = (...pins: PinDef[]) => () => pins;
const [vcc, gnd] = [pin("vcc", "plus", "VCC"), pin("gnd", "minus", "GND")];
const base = { group: "sense" as const, look: "module" as const, inside: ["Si"], values: [] as ValueDef[], options: [] as OptionDef[] };

/** Gives a voltage that follows what it senses. Pins: VCC, GND, then what it gives. */
const gives = (give: { volts: (part: CircuitPart, over: number, t: number) => number; ohms: number; amps: number; least: number; most: number; next?: (t: number) => number; read?: (part: CircuitPart, t: number) => Record<string, number> }) => (part: CircuitPart): Running => {
  const awake = new Awake(0, 1, () => give.least);
  let now = 0;
  return {
    stamp: (s, view) => { sink(s, view, 0, 1, awake.on ? give.amps : 1e-5); const over = Math.max(0, view.v(0) - view.v(1)); source(s, view, 1, 2, awake.on ? Math.min(over, Math.max(0, give.volts(part, over, view.t))) : 0, give.ohms); },
    settle: (view) => { now = view.t; awake.settle(view); },
    ...(give.next ? { next: (t: number) => (awake.on ? give.next!(t) : Infinity) } : {}),
    heat: (view) => Math.max(0, (view.v(0) - view.v(1)) * (awake.on ? give.amps : 0)),
    limits: (view) => supply(view, 0, 1, give.most),
    // `fed` and `need`: what it gets and the least it works on, for the test that says why it stays off.
    read: (view) => ({ on: awake.on ? 1 : 0, volts: view.v(2) - view.v(1), fed: view.v(0) - view.v(1), need: give.least, ...give.read?.(part, now) }),
  };
};
/** Joins or parts two of its pins, like a contact. */
const join = (s: Parameters<Running["stamp"]>[0], a: number, b: number, on: boolean, ohms = 0.1) => s.g(a, b, on ? 1 / ohms : 1e-9);
const KEYS = ["none", ..."123A456B789C*0#D"];

/** Ohms of the MQ-2 against its ohms in clean air of 9.8 at 200 to 10000 ppm of propane, read off its data sheet. */
const GAS: [number, number][] = [[0, 9.83], [100, 2.9], [200, 1.72], [500, 1.08], [1000, 0.79], [2000, 0.57], [5000, 0.37], [10000, 0.27]];

export const PLAIN_MODULES: PartDef[] = [
  { ...base, kind: "keypad", group: "switch", pins: () => [1, 2, 3, 4].map((n) => pin(`r${n}`, "end", `R${n}`)).concat([1, 2, 3, 4].map((n) => pin(`c${n}`, "end", `C${n}`, n === 4))), inside: ["C", "Cu"], options: [{ key: "press", values: KEYS, live: true, plain: true }],
    run: (part) => { const place = () => KEYS.indexOf(part.options.press) - 1; return { stamp: (s) => { const k = place(); if (k >= 0) join(s, k >> 2, 4 + (k & 3), true, 30); }, limits: (_, i) => Array.from({ length: 8 }, (_, k): Limit => ({ id: "amps", now: Math.abs(i[k]), max: 0.03, pin: k })), read: () => ({ closed: place() >= 0 ? 1 : 0 }) }; } },
  { ...base, kind: "stick", group: "switch", pins: fixed(gnd, vcc, pin("x", "out", "VRX"), pin("y", "out", "VRY"), pin("sw", "out", "SW", true)), inside: ["C"], values: [live("x", "%", 0, -100, 100), live("y", "%", 0, -100, 100)], options: [choice("press", "no", "yes")],
    run: (part) => ({
      stamp: (s) => { for (const [k, v] of [[2, part.values.x], [3, part.values.y]] as const) { const share = Math.min(0.998, Math.max(0.002, 0.5 + v / 200)); s.g(k, 0, 1 / (10000 * share)); s.g(k, 1, 1 / (10000 * (1 - share))); } join(s, 4, 0, part.options.press === "yes"); },
      limits: (view) => supply(view, 1, 0, 12), read: (view) => ({ volts: view.v(2) - view.v(0), closed: part.options.press === "yes" ? 1 : 0 }),
    }) },
  { ...base, kind: "soil", pins: fixed(vcc, gnd, pin("out", "out", "AOUT")), inside: ["Cu"], values: [live("wet", "%", 30, 0, 100)],
    run: gives({ volts: (part) => between([[0, 2.54], [30, 2.2], [60, 1.7], [100, 1.27]], part.values.wet), ohms: 10000, amps: 0.005, least: 3.2, most: 5.8 }), sheet: { label: "SEN0193", url: "https://wiki.dfrobot.com/Capacitive_Soil_Moisture_Sensor_SKU_SEN0193" } },
  { ...base, kind: "gas", pins: fixed(vcc, gnd, pin("out", "out", "AO")), inside: ["Sn", "O"], values: [live("ppm", "ppm", 0, 0, 10000)],
    // The sensor in line with 1 kΩ to minus, as on most of these boards. Its heater takes 150 mA. Until it is warm it reads too high.
    run: gives({ volts: (item, over, t) => { const ohms = 2000 * between(GAS, item.values.ppm) * (1 - 0.7 * Math.exp(-t / 20)); return (over * 1000) / (1000 + ohms); }, ohms: 900, amps: 0.15, least: 4.4, most: 5.5, next: (t) => t + 0.05, read: (_, t) => ({ warm: 100 * (1 - Math.exp(-t / 20)) }) }), sheet: { label: "MQ-2", url: "https://www.mouser.com/datasheet/2/321/605-00008-MQ-2-Datasheet-370464.pdf" } },
  { ...base, kind: "sound", pins: fixed(vcc, gnd, pin("out", "out", "OUT")), inside: ["F"], values: [live("loud", "dB", 60, 30, 110), live("hz", "Hz", 200, 50, 2000)],
    // An electret microphone of -44 dB (6.3 mV for each pascal) and an amplifier of 125 times, resting at half the supply.
    run: gives({ volts: (part, over, t) => { const wave = 2e-5 * 10 ** (part.values.loud / 20) * Math.SQRT2 * 0.0063 * 125 * Math.sin(2 * Math.PI * part.values.hz * t); return over / 2 + Math.min(over / 2, Math.max(-over / 2, wave)); }, ohms: 100, amps: 0.0005, least: 2.4, most: 5.5, next: (t) => t + 2.5e-4 }), sheet: { label: "MAX4466", url: "https://www.analog.com/media/en/technical-documentation/data-sheets/max4465-max4469.pdf" } },
  { ...base, kind: "lineEye", pins: fixed(vcc, gnd, pin("out", "out", "OUT")), inside: ["Ga", "As"], options: [choice("sees", "white", "black", "nothing")],
    run: gives({ volts: (part, over) => (part.options.sees === "white" ? 0.2 : over), ohms: 1000, amps: 0.02, least: 3, most: 5.5 }), sheet: { label: "TCRT5000", url: "https://www.vishay.com/docs/83760/tcrt5000.pdf" } },
  { ...base, kind: "touch", group: "switch", pins: fixed(vcc, gnd, pin("out", "out", "SIG")), options: [choice("press", "no", "yes")],
    run: gives({ volts: (part, over) => (part.options.press === "yes" ? over : 0), ohms: 100, amps: 7e-6, least: 2, most: 5.5 }), sheet: { label: "TTP223", url: "https://files.seeedstudio.com/wiki/Grove-Touch_Sensor/res/TTP223.pdf" } },
  { ...base, kind: "ampSense", pins: fixed(vcc, gnd, pin("out", "out", "OUT"), pin("p", "end", "IP+"), pin("n", "end", "IP-")), inside: ["Cu", "Si"], options: [{ key: "range", values: ["5 A", "20 A", "30 A"], plain: true }],
    run: (part) => {
      const awake = new Awake(0, 1, () => 4.4);
      const [each, most] = { "5 A": [0.185, 5], "20 A": [0.1, 20], "30 A": [0.066, 30] }[part.options.range] ?? [0.185, 5];
      let flows = 0;
      return {
        stamp: (s, view) => { sink(s, view, 0, 1, awake.on ? 0.01 : 1e-5); s.g(3, 4, 1 / 0.0012); const over = view.v(0) - view.v(1); source(s, view, 1, 2, awake.on ? Math.min(over, Math.max(0, over / 2 + (flows * each * over) / 5)) : 0, 100); },
        settle: (view, i) => { awake.settle(view); flows = i[3]; }, heat: () => flows * flows * 0.0012,
        limits: (view, i): Limit[] => [...supply(view, 0, 1, 8), { id: "amps", now: Math.abs(i[3]), max: most * 1.2, wise: most, pin: 3 }], read: (view) => ({ on: awake.on ? 1 : 0, volts: view.v(2) - view.v(1), fed: view.v(0) - view.v(1), need: 4.4, flows }),
      };
    }, sheet: { label: "ACS712", url: "https://www.allegromicro.com/~/media/files/datasheets/acs712-datasheet.ashx" } },
  { ...base, kind: "relayBoard", group: "switch", look: "relay", pins: fixed(vcc, gnd, pin("in", "in", "IN"), pin("com", "end", "COM"), pin("no", "end", "NO", true), pin("nc", "end", "NC", true)), inside: ["Cu", "Ag"], options: [{ key: "works", values: ["low", "high"] }],
    // Its own transistor and diode are on the board. The lamp of an optocoupler and 1 kΩ hang between VCC and IN on those that work on low.
    run: (part) => {
      const coil = new Coil(() => 70, () => 0.1);
      const low = part.options.works !== "high";
      let [pulled, told] = [false, false];
      const wants = (view: View) => (low ? view.v(0) - view.v(2) > (told ? 1.7 : 1.9) : view.v(2) - view.v(1) > (told ? 1.5 : 2));
      return {
        inner: 1,
        stamp: (s, view) => {
          if (low) stampDiode(s, view, 0, 2, { is: 1e-14, n: 1.5, rs: 1000 }); else s.g(2, 1, 1e-4);
          s.g(0, 6, told ? 1 / 5 : 1e-7);
          // While the transistor is off, the diode lets the coil's current run out.
          stampDiode(s, view, 1, 6, BODY);
          coil.stamp(s, view, 6, 1);
          join(s, 3, 4, pulled); join(s, 3, 5, !pulled);
        },
        flips: (view) => wants(view) !== told,
        settle: (view) => { coil.settle(view, 6, 1); told = wants(view); pulled = pulled ? Math.abs(coil.amps) > 0.008 : Math.abs(coil.amps) > 0.05; },
        heat: () => coil.amps ** 2 * 70,
        limits: (view, i): Limit[] => [...supply(view, 0, 1, 6.5), ...signals(view, [2], 1, Math.max(0, view.v(0) - view.v(1)) + 0.6), { id: "amps", now: Math.abs(i[3]), max: 10, pin: 3 }],
        read: () => ({ pulled: pulled ? 1 : 0 }),
      };
    }, sheet: { label: "Songle SRD-05VDC", url: "https://www.handsontec.com/dataspecs/relay/SRD-05VDC.pdf" } },
];
