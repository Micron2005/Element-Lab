import type { PartDef, PinDef, Role } from "./catalog";
import type { Limit, Running, View } from "./engine";
import { Awake, halfBridge, Inputs, source, supply } from "./models";
import { amplifier, linear } from "./power";
import type { OwnBehaviour, OwnPart, Unit } from "./types";

export const OWN = "own:";
export const BEHAVIOURS: OwnBehaviour[] = ["none", "switch", "driver", "regulator", "amplifier", "sensor"];

export interface OwnNumber {
  key: string;
  unit: Unit;
  start: number;
  min: number;
  max: number;
}
const n = (key: string, unit: Unit, start: number, min: number, max: number): OwnNumber => ({ key, unit, start, min, max });
const LIMITS = [n("maxVolts", "V", 6, 0.5, 60), n("maxAmps", "A", 0.5, 0.0001, 100), n("ownAmps", "A", 0.001, 0, 10), n("perWatt", "°C", 150, 1, 1000)];
/** What the first pins are for, and which numbers to copy from the data sheet. */
export const OWN_SHAPE: Record<OwnBehaviour, { roles: Role[]; numbers: OwnNumber[] }> = {
  none: { roles: ["plus", "minus"], numbers: LIMITS },
  switch: { roles: ["plus", "minus", "in", "end", "end"], numbers: [...LIMITS, n("onVolts", "V", 2, 0.1, 60), n("ohms", "Ω", 0.1, 0.0001, 1e5)] },
  driver: { roles: ["plus", "minus", "in", "in", "out", "out"], numbers: [...LIMITS, n("minVolts", "V", 2.5, 0, 60), n("onVolts", "V", 2, 0.1, 60), n("ohms", "Ω", 0.5, 0.0001, 1e3)] },
  regulator: { roles: ["plus", "minus", "give"], numbers: [...LIMITS, n("outVolts", "V", 3.3, 0.5, 55), n("drop", "V", 0.3, 0.01, 10)] },
  amplifier: { roles: ["in", "in", "out", "plus", "minus"], numbers: LIMITS },
  sensor: { roles: ["plus", "minus", "out"], numbers: [...LIMITS, n("minVolts", "V", 2.5, 0, 60), n("lowVolts", "V", 0, 0, 60), n("highVolts", "V", 3, 0, 60)] },
};

export const OWN_PINS = 40;

/** Turns a part typed in from its data sheet into one that runs. */
export function ownDef(own: OwnPart): PartDef {
  const shape = OWN_SHAPE[own.behaviour];
  const num = (key: string) => own.numbers[key] ?? shape.numbers.find((item) => item.key === key)?.start ?? 0;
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
