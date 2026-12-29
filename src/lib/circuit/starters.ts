import { example, type ExampleId } from "../code/examples";
import { wire } from "./doc";
import { arrange } from "./layout";
import type { Circuit } from "./types";

const V = "b.plus";
const G = "b.minus";
type Make = [parts: Parameters<typeof wire>[1], nets: string[]];

const LIST = {
  led: [{ b: ["aa", { cells: "3" }], s: ["switch"], r: ["resistor", { ohms: 220 }], l: ["led"] }, [`${V} s.1`, "s.2 r.1", "r.2 l.a", `l.k ${G}`]],
  blink: [{ b: ["nine"], u: ["timer"], c0: ["cap"], r1: ["resistor", { ohms: 10000 }], r2: ["resistor", { ohms: 33000 }], c: ["cap", { farads: 1e-5, rated: 25 }], r: ["resistor", { ohms: 680 }], l: ["led"] }, [`${V} u.vcc u.reset r1.1 c0.1`, "r1.2 u.dis r2.1", "r2.2 u.thr u.trig c.1", `c.2 c0.2 u.gnd l.k ${G}`, "u.out r.1", "r.2 l.a"]],
  motor: [{ b: ["aa", { cells: "4" }], f: ["polyfuse", { rated: 0.35 }], s: ["button"], r1: ["resistor", { ohms: 220 }], r2: ["resistor", { ohms: 10000 }], q: ["nmos"], m: ["motor"], d: ["schottky"] }, [`${V} f.1`, "f.2 s.1 m.1 d.k", "s.2 r1.1", "r1.2 r2.1 q.g", "m.2 d.a q.d", `q.s r2.2 ${G}`]],
  driver: [{ b: ["aa", { cells: "8" }], s0: ["switch", { most: "3" }], c: ["cap", { farads: 1e-4, rated: 25 }], s1: ["button"], s2: ["button"], p: ["reg5"], u: ["driverLimit"], r: ["resistor", { ohms: 150000 }], m: ["gearmotor", { model: "12 V" }] }, [`${V} s0.1`, "s0.2 u.vm c.1 p.in", "p.out s1.1 s2.1", "s1.2 u.in1", "s2.2 u.in2", "u.ilim r.1", "u.out1 m.1", "u.out2 m.2", `u.gnd r.2 c.2 p.gnd ${G}`]],
  night: [{ b: ["usb"], l: ["ldr", { light: 300 }], k: ["knob", { ohms: 10000, turn: 50 }], r1: ["resistor", { ohms: 10000 }], u: ["compare"], c: ["cap"], r2: ["resistor", { ohms: 10000 }], q: ["nmos", { model: "2N7000" }], r3: ["resistor", { ohms: 150 }], d: ["led", { colour: "white" }] }, [`${V} r1.1 k.2 u.vp c.1 r2.1 r3.1`, "r1.2 l.1 u.p", "k.wiper u.n", "u.out r2.2 q.g", "r3.2 d.a", "d.k q.d", `l.2 k.1 u.vn c.2 q.s ${G}`]],
  servo: [{ p: ["pico", { gp15: "servo", angle: 120 }], b: ["aa", { cells: "4" }], f: ["polyfuse", { rated: 0.35 }], c: ["cap", { farads: 4.7e-4, rated: 10 }], s: ["servo"] }, [`${V} f.1`, "f.2 s.plus c.1", `s.minus c.2 p.gnd ${G}`, "p.gp15 s.signal"]],
  board: [{ p: ["uno", { d9: "pwm", duty: 40 }], b: ["aa", { cells: "4" }], r1: ["resistor", { ohms: 220 }], r2: ["resistor", { ohms: 10000 }], q: ["nmos"], m: ["gearmotor"], d: ["schottky"] }, [`${V} m.1 d.k`, "p.d9 r1.1", "r1.2 r2.1 q.g", "m.2 d.a q.d", `q.s r2.2 p.gnd ${G}`]],
  uno: [{ p: ["uno", { by: "code" }], s: ["button"], r: ["resistor", { ohms: 220 }], l: ["led", { colour: "green" }] }, ["p.d2 s.1", "p.d9 r.1", "r.2 l.a", "s.2 l.k p.gnd3"]],
  unoServo: [{ p: ["uno", { by: "code" }], k: ["knob", { ohms: 10000, turn: 50 }], b: ["aa", { cells: "4" }], f: ["polyfuse", { rated: 0.35 }], c: ["cap", { farads: 4.7e-4, rated: 10 }], s: ["servo"] }, ["p.5v k.2", "k.wiper p.a0", `${V} f.1`, "f.2 s.plus c.1", `k.1 s.minus c.2 p.gnd ${G}`, "p.d9 s.signal"]],
  picoLed: [{ p: ["pico", { by: "code" }], s: ["button"], r: ["resistor", { ohms: 220 }], l: ["led", { colour: "blue" }] }, ["p.gp14 s.1", "p.gp15 r.1", "r.2 l.a", "s.2 l.k p.gnd4"]],
  espServo: [{ p: ["esp32", { by: "code" }], k: ["knob", { ohms: 10000, turn: 50 }], b: ["aa", { cells: "4" }], f: ["polyfuse", { rated: 0.35 }], c: ["cap", { farads: 4.7e-4, rated: 10 }], s: ["servo"] }, ["p.3v3 k.2", "k.wiper p.io34", `${V} f.1`, "f.2 s.plus c.1", `k.1 s.minus c.2 p.gnd ${G}`, "p.io19 s.signal"]],
  relay: [{ b: ["usb"], s: ["button"], r1: ["resistor", { ohms: 1000 }], q: ["npn"], y: ["relay"], d: ["diode"], b2: ["nine"], r: ["resistor", { ohms: 470 }], l: ["led", { colour: "green" }] }, [`${V} s.1 y.c1 d.k`, "s.2 r1.1", "r1.2 q.b", "q.c y.c2 d.a", `q.e ${G}`, "b2.plus y.com", "y.no r.1", "r.2 l.a", "l.k b2.minus"]],
  /** Made to go wrong: a first thing to test and repair. */
  broken: [{ b: ["nine"], s: ["switch"], l: ["led"] }, [`${V} s.1`, "s.2 l.a", `l.k ${G}`]],
} satisfies Record<string, Make>;

export type StarterId = keyof typeof LIST;
export const STARTERS = Object.keys(LIST) as StarterId[];
/** The code of the boards that run some. */
const CODE: Partial<Record<StarterId, ExampleId>> = { uno: "button", unoServo: "servo", picoLed: "button", espServo: "servo" };
export function starter(id: StarterId, name: string, locale = "en"): Circuit {
  const [parts, nets] = LIST[id] as unknown as Make;
  const made = arrange(wire(name, parts, nets));
  const code = CODE[id];
  return code ? { ...made, parts: made.parts.map((part) => (part.options.by === "code" ? { ...part, code: example(code, locale, part.kind) } : part)) } : made;
}
