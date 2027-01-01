import type { Look, PartDef, PinDef, Role } from "./catalog";
import type { Limit, Running, View } from "./engine";
import { Awake, halfBridge, Inputs, source, supply } from "./models";
import { isMove, type Moves, runMove } from "./moves";
import { amplifier, linear } from "./power";
import type { OwnBehaviour, OwnPart, Unit } from "./types";

export const OWN = "own:";
export const BEHAVIOURS: OwnBehaviour[] = ["none", "switch", "driver", "regulator", "amplifier", "sensor", "turns", "three", "steps", "slides", "flips", "voice", "swings", "holds", "servo", "travels", "warms"];

export interface OwnNumber {
  key: string;
  unit: Unit;
  start: number;
  min: number;
  max: number;
  /** The name it is shown under, when that is not its key. */
  word: string;
}
const n = (key: string, unit: Unit, start: number, min: number, max: number, word = key): OwnNumber => ({ key, unit, start, min, max, word });
const LIMITS = [n("maxVolts", "V", 6, 0.5, 60), n("maxAmps", "A", 0.5, 0.0001, 100), n("ownAmps", "A", 0.001, 0, 10), n("perWatt", "°C", 150, 1, 1000)];
const HEAT = [n("perWatt", "°C", 20, 0.0001, 10000), n("seconds", "s", 60, 0.01, 1e5), n("hot", "°C", 125, 40, 400)];
const COIL = [n("maxVolts", "V", 12, 0.1, 400), n("ohms", "Ω", 4, 0.0001, 1e5, "coil"), n("henry", "H", 0.001, 1e-9, 100)];
const SHAFT = [n("rub", "N·m", 0.001, 0, 1000), n("inertia", "g·cm²", 20, 1e-6, 1e9), n("maxAmps", "A", 0, 0, 5000, "limit"), n("load", "N·m", 0, 0, 1e5), n("loadInertia", "g·cm²", 0, 0, 1e13), n("goal", "rpm", 0, 0, 1e6)];
const PULLS = [n("amps", "A", 1, 0.0001, 1000), n("maxAmps", "A", 0, 0, 5000, "limit")];
const MOVE_NUMBERS: Record<Moves, OwnNumber[]> = {
  turns: [...COIL, n("each", "N·m/A", 0.01, 1e-9, 1000), n("drop", "V", 0, 0, 5, "brushes"), n("gear", "×", 1, 1, 10000), n("keeps", "%", 100, 1, 100), ...SHAFT, ...HEAT],
  three: [...COIL, n("each", "N·m/A", 0.01, 1e-9, 1000), n("poles", "×", 14, 2, 200), n("amps", "A", 1, 0.0001, 5000), ...SHAFT, ...HEAT],
  steps: [...COIL, n("each", "N·m/A", 0.2, 1e-9, 1000), n("steps", "×", 200, 4, 10000), n("gear", "×", 1, 1, 10000), n("keeps", "%", 100, 1, 100), n("amps", "A", 1, 0.0001, 100), n("top", "rpm", 0, 0, 1e6), ...SHAFT, ...HEAT],
  slides: [...COIL, ...PULLS, n("far", "mm", 10, 0.01, 5000), n("farN", "N", 2, 1e-6, 1e6), n("midN", "N", 0, 0, 1e6), n("nearN", "N", 0, 0, 1e6), n("spring", "N", 0.2, 0, 1e6), n("moving", "g", 10, 1e-6, 1e8), n("load", "N", 0, 0, 1e6), n("locks", "N", 0, 0, 1e6), ...HEAT],
  flips: [...COIL, ...PULLS, n("far", "°", 45, 0.1, 360), n("farN", "N·m", 0.02, 1e-9, 1e4), n("midN", "N·m", 0, 0, 1e4), n("nearN", "N·m", 0, 0, 1e4), n("spring", "N·m", 0.002, 0, 1e4), n("moving", "g·cm²", 10, 1e-6, 1e12, "movingRound"), n("load", "N·m", 0, 0, 1e4), ...HEAT],
  voice: [...COIL, ...PULLS, n("each", "N/A", 5, 1e-6, 1e5), n("far", "mm", 10, 0.01, 5000), n("spring", "N", 0.1, 0, 1e6), n("moving", "g", 20, 1e-6, 1e8), n("load", "N", 0, 0, 1e6), ...HEAT],
  swings: [...COIL, ...PULLS, n("each", "N·m/A", 0.01, 1e-9, 1e4), n("far", "°", 60, 0.1, 340), n("spring", "N·m", 0.001, 0, 1e4), n("moving", "g·cm²", 5, 1e-6, 1e12, "movingRound"), n("load", "N·m", 0, 0, 1e4), ...HEAT],
  holds: [...COIL, ...PULLS, n("farN", "N", 50, 1e-6, 1e7, "holdN"), n("load", "N", 0, 0, 1e7), ...HEAT],
  servo: [n("maxVolts", "V", 5, 1, 60), n("stallNm", "N·m", 0.15, 1e-5, 5000), n("sec60", "s", 0.12, 0.005, 20), n("stallAmps", "A", 0.7, 0.01, 300), n("idleAmps", "A", 0.15, 0.001, 100), n("far", "°", 180, 5, 3600), n("load", "N·m", 0, 0, 5000), ...HEAT],
  travels: [...COIL, ...PULLS, n("each", "N/A", 50, 1e-6, 1e7), n("keeps", "%", 60, 1, 100), n("rub", "N", 2, 0, 1e6), n("far", "mm", 50, 0.1, 1e4), n("load", "N", 0, 0, 1e6), ...HEAT],
  warms: [n("maxVolts", "V", 5, 0.1, 400), n("ohms", "Ω", 5, 0.001, 1e5, "coil"), n("amps", "A", 1, 0.001, 1000), n("cools", "s", 5, 0.01, 1000), n("far", "mm", 5, 0.001, 1000), n("farN", "N", 5, 1e-4, 1e5, "pullN"), n("load", "N", 0, 0, 1e5), ...HEAT],
};
const MOVE_LOOK: Record<Moves, Look> = { turns: "motor", three: "threeleads", steps: "stepper", slides: "solenoid", flips: "swinger", voice: "solenoid", swings: "swinger", holds: "solenoid", servo: "servo", travels: "rod", warms: "wire" };
const MOVE_INSIDE: Record<Moves, string[]> = { turns: ["Cu", "Fe"], three: ["Cu", "Nd"], steps: ["Cu", "Nd"], slides: ["Cu", "Fe"], flips: ["Cu", "Fe"], voice: ["Cu", "Nd"], swings: ["Cu", "Nd"], holds: ["Cu", "Fe"], servo: ["Cu", "Nd"], travels: ["Cu", "Fe"], warms: ["Ni", "Ti"] };
/** Where it can be held still, and where a weight can pull it back. */
const JAMS: Moves[] = ["turns", "three", "steps", "slides", "flips", "voice", "swings", "servo", "travels"];
const FALLS: Moves[] = ["turns", "three", "steps"];
const twoEnds: Role[] = ["end", "end"];

/** What the first pins are for, and which numbers to copy from the data sheet. */
export const OWN_SHAPE: Record<OwnBehaviour, { roles: Role[]; numbers: OwnNumber[] }> = {
  none: { roles: ["plus", "minus"], numbers: LIMITS },
  switch: { roles: ["plus", "minus", "in", "end", "end"], numbers: [...LIMITS, n("onVolts", "V", 2, 0.1, 60), n("ohms", "Ω", 0.1, 0.0001, 1e5)] },
  driver: { roles: ["plus", "minus", "in", "in", "out", "out"], numbers: [...LIMITS, n("minVolts", "V", 2.5, 0, 60), n("onVolts", "V", 2, 0.1, 60), n("ohms", "Ω", 0.5, 0.0001, 1e3)] },
  regulator: { roles: ["plus", "minus", "give"], numbers: [...LIMITS, n("outVolts", "V", 3.3, 0.5, 55), n("drop", "V", 0.3, 0.01, 10)] },
  amplifier: { roles: ["in", "in", "out", "plus", "minus"], numbers: LIMITS },
  sensor: { roles: ["plus", "minus", "out"], numbers: [...LIMITS, n("minVolts", "V", 2.5, 0, 60), n("lowVolts", "V", 0, 0, 60), n("highVolts", "V", 3, 0, 60)] },
  turns: { roles: twoEnds, numbers: MOVE_NUMBERS.turns }, three: { roles: ["end", "end", "end"], numbers: MOVE_NUMBERS.three }, steps: { roles: ["end", "end", "end", "end"], numbers: MOVE_NUMBERS.steps },
  slides: { roles: twoEnds, numbers: MOVE_NUMBERS.slides }, flips: { roles: twoEnds, numbers: MOVE_NUMBERS.flips }, voice: { roles: twoEnds, numbers: MOVE_NUMBERS.voice }, swings: { roles: twoEnds, numbers: MOVE_NUMBERS.swings },
  holds: { roles: twoEnds, numbers: MOVE_NUMBERS.holds }, servo: { roles: ["plus", "minus", "in"], numbers: MOVE_NUMBERS.servo }, travels: { roles: twoEnds, numbers: MOVE_NUMBERS.travels }, warms: { roles: twoEnds, numbers: MOVE_NUMBERS.warms },
};
export const MOVE_MARKS: Record<Moves, string[]> = { turns: ["1", "2"], three: ["A", "B", "C"], steps: ["A+", "A−", "B+", "B−"], slides: ["1", "2"], flips: ["1", "2"], voice: ["1", "2"], swings: ["1", "2"], holds: ["1", "2"], servo: ["+", "−", "S"], travels: ["1", "2"], warms: ["1", "2"] };
/** The most it could ever be asked to turn or move, for the slider. */
const strongest = (behaviour: Moves, num: (key: string) => number): number => {
  const amps = num("maxVolts") / Math.max(1e-6, num("ohms"));
  const most = behaviour === "turns" ? amps * num("each") * num("gear") : behaviour === "three" ? 1.5 * num("amps") * num("each") : behaviour === "steps" ? 1.41 * num("amps") * num("each") * num("gear") : behaviour === "servo" ? num("stallNm")
    : behaviour === "voice" || behaviour === "swings" ? num("amps") * num("each") : behaviour === "travels" ? num("amps") * num("each") : Math.max(num("farN"), num("nearN"));
  return Number(Math.max(num("load"), most).toPrecision(2)) * 1.5;
};

export const OWN_PINS = 40;

/** Turns a part typed in from its data sheet into one that runs. */
export function ownDef(own: OwnPart): PartDef {
  const shape = OWN_SHAPE[own.behaviour];
  const num = (key: string) => own.numbers[key] ?? shape.numbers.find((item) => item.key === key)?.start ?? 0;
  if (isMove(own.behaviour)) {
    const { behaviour } = own;
    const unit = shape.numbers.find((item) => item.key === "load")!.unit;
    const marks = own.pins.slice(0, shape.roles.length);
    return {
      kind: OWN + own.id, group: "own", look: MOVE_LOOK[behaviour], inside: MOVE_INSIDE[behaviour], level: "works", output: true, moves: behaviour, goal: num("goal"), far: num("far"),
      pins: () => marks.map((mark, k): PinDef => ({ id: `p${k + 1}`, mark, role: shape.roles[k], ...(shape.roles[k] === "in" ? { held: true } : {}) })),
      options: [...(FALLS.includes(behaviour) ? [{ key: "pull", values: ["rubs", "weighs"], live: true }] : []), ...(JAMS.includes(behaviour) ? [{ key: "jam", values: ["no", "yes"], live: true }] : [])],
      values: [{ key: "against", unit, start: num("load"), min: 0, max: strongest(behaviour, num), live: true }],
      ...(["servo", "warms"].includes(behaviour) ? {} : { coil: behaviour === "steps" ? [["p1", "p2"], ["p3", "p4"]] : behaviour === "three" ? [["p1", "p2"], ["p2", "p3"]] : [["p1", "p2"]] }),
      run: (part) => runMove(behaviour, num, part),
      // What it turns has to get up to speed first: the time that takes at the force it has.
      ...(FALLS.includes(behaviour) ? { takes: () => { const force = strongest(behaviour, num) / 1.5 / (num("gear") || 1); const omega = ((num("goal") || 0.7 * num("maxVolts") / num("each") * 9.55) * (num("gear") || 1)) / 9.55; return Math.min(5, (3 * (num("inertia") + num("loadInertia") / (num("gear") || 1) ** 2) * 1e-7 * omega) / Math.max(1e-12, force)); } } : {}),
      thermal: () => ({ perWatt: num("perWatt"), seconds: num("seconds"), max: num("hot") }),
      ...(own.sheet ? { sheet: { label: own.name, url: own.sheet } } : {}),
    };
  }
  const pins = own.pins.map((mark, k): PinDef => ({ id: `p${k + 1}`, mark, role: shape.roles[k] ?? "both", ...(k >= shape.roles.length ? { spare: true } : {}) }));
  const [plus, minus] = own.behaviour === "amplifier" ? [3, 4] : [0, 1];
  const limits = (view: View, i: ArrayLike<number>): Limit[] => {
    let most = 0;
    for (let k = 0; k < pins.length; k += 1) if (k !== minus) most = Math.max(most, Math.abs(i[k]));
    return [...supply(view, plus, minus, num("maxVolts")), { id: "amps", now: most, max: num("maxAmps") }];
  };
  const drain = (view: View) => { const v = view.v(plus) - view.v(minus); return v > 0.3 ? num("ownAmps") / v : 1e-7; };
  const run = (live: Record<string, number>): Running => {
    const alive = new Awake(plus, minus, () => Math.max(0.3, num("minVolts")));
    const inputs = new Inputs(own.behaviour === "driver" ? [2, 3] : [2], minus, () => num("onVolts"), () => num("onVolts") * 0.8);
    if (own.behaviour === "regulator") return { ...linear(num("outVolts"), num("drop"), num("maxAmps"), num("maxVolts"), num("ownAmps")), limits };
    if (own.behaviour === "amplifier") return { ...amplifier(num("maxAmps"), num("maxVolts")), limits };
    if (own.behaviour === "switch") return {
      stamp: (s, view) => { s.g(plus, minus, drain(view)); s.g(2, minus, 1e-6); s.g(3, 4, inputs.on[0] && alive.on ? 1 / num("ohms") : 1e-9); },
      flips: (view) => inputs.flips(view), settle: (view) => { inputs.settle(view); alive.settle(view); }, limits, read: () => ({ on: inputs.on[0] ? 1 : 0 }),
    };
    if (own.behaviour === "driver") return {
      stamp: (s, view) => {
        s.g(plus, minus, drain(view));
        const [a, b] = alive.on ? inputs.on : [false, false];
        for (const [k, on, other] of [[2, a, b], [3, b, a]] as const) {
          s.g(k, minus, 1e-5);
          halfBridge(s, view, plus, minus, k + 2, on ? "high" : other ? "low" : "off", num("ohms"));
        }
      },
      flips: (view) => inputs.flips(view), settle: (view) => { inputs.settle(view); alive.settle(view); }, limits, read: () => ({ on: inputs.on.some(Boolean) ? 1 : 0, low: alive.on ? 0 : 1 }),
    };
    if (own.behaviour === "sensor") return {
      stamp: (s, view) => {
        s.g(plus, minus, drain(view));
        source(s, view, minus, 2, alive.on ? num("lowVolts") + ((num("highVolts") - num("lowVolts")) * live.level) / 100 : 0, 500, num("maxAmps"), -num("maxAmps"), plus);
      },
      settle: (view) => alive.settle(view), limits, read: (view) => ({ volts: view.v(2) - view.v(minus), low: alive.on ? 0 : 1 }),
    };
    return { stamp: (s, view) => s.g(plus, minus, drain(view)), limits };
  };
  return {
    kind: OWN + own.id, group: "own", look: "chip", inside: ["Si"], level: own.behaviour === "none" ? "limits" : "works",
    pins: () => pins, options: [],
    values: own.behaviour === "sensor" ? [{ key: "level", unit: "%", start: 50, min: 0, max: 100, live: true }] : [],
    run: (part) => run(part.values),
    thermal: () => ({ perWatt: num("perWatt"), seconds: 10, max: 125 }),
    ...(own.sheet ? { sheet: { label: own.name, url: own.sheet } } : {}),
  };
}
