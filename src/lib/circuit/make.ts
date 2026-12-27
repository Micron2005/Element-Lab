import { wire } from "./doc";
import { arrange } from "./layout";
import { standard } from "./fix";
import { msg, type Circuit, type Msg } from "./types";

export type Goal = "light" | "spin" | "move" | "sense";
export type Power = "aa" | "nine" | "usb" | "lithium";
export interface Plan {
  goal: Goal;
  power: Power;
  /** Light: how many, and what colour. */
  count: number;
  colour: "red" | "yellow" | "green" | "blue" | "white";
  /** Spin: a fast small motor or a slow strong one. */
  motor: "motor" | "gearmotor";
  /** Move: pushed and pulled, turned to an angle, or turned both ways. */
  move: "push" | "angle" | "both";
  /** Sense: what sets it off, and what then happens. */
  sense: "dark" | "warm" | "near" | "magnet";
  then: "light" | "sound" | "spin";
}
export const startPlan = (): Plan => ({ goal: "light", power: "aa", count: 1, colour: "red", motor: "motor", move: "both", sense: "dark", then: "light" });

export const POWERS: Record<Goal, Power[]> = { light: ["aa", "nine", "usb", "lithium"], spin: ["aa", "usb", "lithium"], move: ["aa", "usb"], sense: ["usb", "aa"] };

type Parts = Parameters<typeof wire>[1];
const VOLTS: Record<Power, number> = { aa: 4.8, nine: 9.6, usb: 5.05, lithium: 4.18 };
const supply = (power: Power, cells: string): Parts[string] => (power === "aa" ? ["aa", { cells }] : power === "nine" ? ["nine"] : power === "usb" ? ["usb", { most: "1.5" }] : ["lithium", { ah: 1, most: 3 }]);

/** Picks and joins the parts for a job, with the reason for each. */
export function makeCircuit(plan: Plan, name: string): { circuit: Circuit; why: Msg[] } {
  const parts: Parts = {};
  const nets: string[] = [];
  const why: Msg[] = [];
  const because = (key: string, vars?: Msg["vars"]) => why.push(msg(`circuit.make.why.${key}`, vars));
  const power = POWERS[plan.goal].includes(plan.power) ? plan.power : POWERS[plan.goal][0];

  if (plan.goal === "light") {
    const count = Math.max(1, Math.min(6, Math.round(plan.count)));
    parts.b = supply(power, "3");
    parts.s = ["switch"];
    const drop = plan.colour === "red" || plan.colour === "yellow" ? 1.95 : 3;
    // The next size up from 12 mA: bright, and well inside what an LED can take.
    const ohms = standard((VOLTS[power] - drop) / 0.012);
    const plus = ["s.2"];
    const minus = ["b.minus"];
    for (let k = 0; k < count; k += 1) {
      parts[`r${k}`] = ["resistor", { ohms }];
      parts[`l${k}`] = ["led", { colour: plan.colour }];
      plus.push(`r${k}.1`);
      nets.push(`r${k}.2 l${k}.a`);
      minus.push(`l${k}.k`);
    }
    nets.push("b.plus s.1", plus.join(" "), minus.join(" "));
    because("resistor", { ohms: { n: ohms, u: "Ω" } });
    if (count > 1) because("each");
  }

  if (plan.goal === "spin") {
    // A finger-sized button only carries a signal. The transistor carries the motor's current.
    parts.b = supply(power, "4");
    parts.f = ["polyfuse", { rated: plan.motor === "motor" ? 0.35 : 0.5 }];
    parts.s = ["button"];
    parts.r1 = ["resistor", { ohms: 220 }];
    parts.r2 = ["resistor", { ohms: 10000 }];
    parts.q = ["nmos"];
    parts.m = [plan.motor];
    parts.d = ["schottky"];
    nets.push("b.plus f.1", "f.2 s.1 m.1 d.k", "s.2 r1.1", "r1.2 r2.1 q.g", "m.2 d.a q.d", "q.s r2.2 b.minus");
    because("transistor");
    because("diode");
    because("fuse");
    because("pull");
  }

  if (plan.goal === "move" && plan.move === "both") {
    parts.b = supply(power, "4");
    parts.f = ["polyfuse", { rated: 0.35 }];
    parts.c = ["cap", { farads: 1e-4, rated: 16 }];
    parts.s1 = ["button"];
    parts.s2 = ["button"];
    parts.r1 = ["resistor", { ohms: 10000 }];
    parts.r2 = ["resistor", { ohms: 10000 }];
    parts.u = ["driver1"];
    // The metal gear motor asks for less than this small driver can give, even when it is held still.
    parts.m = ["gearmotor", { model: "12 V" }];
    nets.push("b.plus f.1", "f.2 u.vcc c.1 s1.1 s2.1", "s1.2 u.ia r1.1", "s2.2 u.ib r2.1", "u.oa m.1", "u.ob m.2", "u.gnd c.2 r1.2 r2.2 b.minus");
    because("driver");
    because("cap");
    because("fuse");
    because("pull");
  }
  if (plan.goal === "move" && plan.move === "push") {
    parts.b = supply(power, "4");
    parts.f = ["polyfuse", { rated: 0.75 }];
    parts.s = ["button"];
    parts.r1 = ["resistor", { ohms: 220 }];
    parts.r2 = ["resistor", { ohms: 10000 }];
    parts.q = ["nmos"];
    parts.m = ["solenoid"];
    parts.r3 = ["resistor", { ohms: 1.5, watts: "5" }];
    parts.d = ["schottky"];
    nets.push("b.plus f.1", "f.2 s.1 r3.1", "r3.2 m.1 d.k", "s.2 r1.1", "r1.2 r2.1 q.g", "m.2 d.a q.d", "q.s r2.2 b.minus");
    because("transistor");
    because("diode");
    because("cool");
    because("fuse");
    because("pull");
  }
  if (plan.goal === "move" && plan.move === "angle") {
    parts.b = supply(power, "4");
    parts.f = ["polyfuse", { rated: 0.35 }];
    parts.c = ["cap", { farads: 4.7e-4, rated: 10 }];
    parts.p = ["pico", { gp15: "servo", angle: 150 }];
    parts.s = ["servo"];
    nets.push("b.plus f.1", "f.2 s.plus c.1", "s.minus c.2 p.gnd b.minus", "p.gp15 s.signal");
    because("board");
    because("cap");
    because("fuse");
  }

  if (plan.goal === "sense") {
    parts.b = supply(power, "4");
    parts.c = ["cap"];
    parts.k = ["knob", { ohms: 10000, turn: 50 }];
    parts.u = ["compare"];
    parts.r2 = ["resistor", { ohms: 10000 }];
    parts.q = ["nmos", { model: plan.then === "spin" ? "IRLZ44N" : "2N7000" }];
    const plus = ["b.plus", "k.2", "u.vp", "c.1", "r2.1"];
    const minus = ["b.minus", "k.1", "u.vn", "c.2", "q.s"];
    if (plan.sense === "dark" || plan.sense === "warm") {
      // The more light or warmth, the less the sensor holds back. Which side it is on decides which way it works.
      parts.x = plan.sense === "dark" ? ["ldr"] : ["ntc"];
      parts.r1 = ["resistor", { ohms: 10000 }];
      nets.push(`x.${plan.sense === "dark" ? 1 : 2} r1.2 u.p`);
      if (plan.sense === "dark") {
        plus.push("r1.1");
        minus.push("x.2");
      } else {
        plus.push("x.1");
        minus.push("r1.1");
      }
      because("divider");
    } else if (plan.sense === "near") {
      parts.x = ["distance"];
      parts.k = ["knob", { ohms: 10000, turn: 25 }];
      plus.push("x.vcc");
      minus.push("x.gnd");
      nets.push("x.out u.p");
    } else {
      // This one pulls its line down when a magnet is near, so the two inputs change places.
      parts.x = ["hall"];
      parts.r1 = ["resistor", { ohms: 10000 }];
      plus.push("x.vcc", "r1.1");
      minus.push("x.gnd");
      nets.push("x.out r1.2 u.n");
    }
    nets.push(plan.sense === "magnet" ? "k.wiper u.p" : "k.wiper u.n", "u.out r2.2 q.g");
    if (plan.then === "light") {
      parts.r3 = ["resistor", { ohms: 330 }];
      parts.l = ["led", { colour: plan.colour }];
      plus.push("r3.1");
      nets.push("r3.2 l.a", "l.k q.d");
    } else if (plan.then === "sound") {
      parts.l = ["buzzer"];
      plus.push("l.a");
      nets.push("l.k q.d");
    } else {
      parts.f = ["polyfuse", { rated: 0.35 }];
      parts.l = ["motor"];
      parts.d = ["schottky"];
      plus.push("f.1");
      nets.push("f.2 l.1 d.k", "l.2 d.a q.d");
      because("diode");
    }
    nets.unshift(plus.join(" "), minus.join(" "));
    because("compare");
    because("knob");
  }
  because(power);
  return { circuit: arrange(wire(name, parts, nets)), why };
}
