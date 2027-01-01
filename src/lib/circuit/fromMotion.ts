import { outside } from "../motion/turner";
import { gearKeeps, needOf, armOf } from "../motion/job";
import type { CoilSpec } from "../board/coil";
import { factsOf, coilStands, phaseVolts, turnsOnLayer } from "../motion/motor";
import { roundFacts } from "../motion/round";
import { WARM, stepSheet, type StepSheet } from "../motion/step";
import { pullFacts, swingFacts } from "../motion/pull";
import { boughtMover, gramsBySize, inner, itemOf, spinSheet, stepHenry, stepInner } from "../motion/bought";
import { LIBRARY } from "../motion/library";
import { type Store, warmBoth } from "../motion/heat";
import type { Design } from "../motion/types";
import { arrange } from "./layout";
import { newId, wire } from "./doc";
import { countsWires } from "../motion/agrees";
import { isMove, PER_WIRE, type Moves } from "./moves";
import { MOVE_MARKS, OWN, OWN_SHAPE } from "./own";
import type { Circuit, OwnPart } from "./types";

/** Turns a motor or actuator of the Motors page into a part for a circuit, and puts a circuit around it that can drive it. */
export interface Ready { own: OwnPart; /** It has to be driven both ways. */ twoWay: boolean; /** What it carries pulls it back, as a hanging weight does. */ weighs: boolean }
export type Joined = Ready | { why: "engine" | "air" | "piezo" | "volts" | "problem" };

const KG = 1e7;
/** Coils warm first, so they set the pace: this keeps the first seconds right, and how hot it is when its job ends. */
const warmth = (coil: Store, body: Store, hot: number, minutes = Infinity) => {
  const perWatt = minutes < 600 ? warmBoth(coil, body, () => [1, 0], minutes * 60, Infinity).at - outside : 1 / coil.loses + 1 / body.loses;
  return { perWatt, seconds: coil.heat * perWatt, hot };
};
/** Small coils in air build up their current in some ten thousandths of a second; those with iron take ten times as long. */
const AIR = 5e-5;
const IRON = 1e-3;

/** What the job puts against a turning motor, at its own shaft. */
function against(design: Design, own: number, rests = true) {
  const { job } = design;
  const need = needOf(job, own);
  const keeps = gearKeeps(job.gear);
  const swings = job.kind === "turn";
  const { inertia, weight, rub } = armOf(job);
  const radius = job.kind === "lift" ? job.drum / 2000 : job.wheel / 2000;
  const heavy = swings ? inertia : job.kind === "lift" ? job.liftKg * radius ** 2 : job.kind === "drive" ? job.driveKg * radius ** 2 : 0;
  // Jobs that go to and fro rest in between. A circuit that just keeps turning gets the force that warms the motor as much.
  const eased = swings || job.kind === "push";
  return { load: rests && eased ? need.long.torque : swings ? (weight + rub) / job.gear / keeps : need.torque, loadInertia: (heavy / job.gear ** 2) * KG, goal: job.kind === "hold" ? 0 : swings ? need.rpm / 2 : need.rpm };
}

interface Given { behaviour: Moves; n: Record<string, number>; /** What its sheet says it gives at the current the sheet names, where the numbers are made to fit that: carried through, so that rounding them does not move it. */ gives?: number }
function convert(design: Design): Given | Extract<Joined, { why: string }> {
  const { job } = design;
  switch (design.kind) {
    case "engine": return { why: "engine" };
    case "motor": {
      const d = design.motor;
      const facts = factsOf(d);
      if (facts.problem) return { why: "problem" };
      const own = facts.magnetKg * ((d.magnetOut ** 2 + d.magnetHole ** 2) / 8e6) + (facts.steelKg * (d.magnetOut / 2000) ** 2) / 2;
      const { load, loadInertia, goal } = against(design, own);
      const perWatt = (1 - Math.exp((-job.minutes * 60 * facts.loses) / facts.heat)) / facts.loses;
      const most = phaseVolts(d) / facts.ohms;
      return { behaviour: "three", n: {
        maxVolts: d.volts, ohms: facts.ohms, henry: facts.ohms * AIR, each: facts.ke, poles: d.poles, amps: d.limit > 0 ? Math.min(d.limit, most) : most, maxAmps: d.limit,
        rub: facts.bearing + (facts.eddy * goal) / 9.55, inertia: own * KG, load, loadInertia, goal, perWatt, seconds: facts.heat * perWatt, hot: coilStands(d),
      } };
    }
    case "round": {
      const d = design.round;
      const facts = roundFacts(d);
      if (facts.problem) return { why: "problem" };
      const { load, loadInertia, goal } = against(design, facts.inertia);
      const has = facts.m === 1 ? d.volts - facts.drop : d.volts / Math.sqrt(3);
      const most = d.limit > 0 ? Math.min(d.limit, has / facts.r) : has / facts.r;
      const usual = Math.min(most, (load + facts.drag(goal / 9.55)) / facts.m / facts.e);
      const n = { maxVolts: d.volts, ohms: facts.r, henry: facts.r * IRON, each: facts.e * Math.max(0.2, facts.full(usual)), maxAmps: d.limit, rub: facts.drag(goal / 9.55), inertia: facts.inertia * KG, load, loadInertia, goal, ...warmth(facts.coil, facts.body, 140, job.minutes) };
      return facts.m === 1 ? { behaviour: "turns", n: { ...n, drop: facts.drop, gear: 1, keeps: 100 } } : { behaviour: "three", n: { ...n, poles: d.poles, amps: most } };
    }
    case "step": return steps(stepSheet(design.step), design);
    case "pull": {
      const d = design.pull;
      const facts = pullFacts(d);
      if (facts.problem) return { why: "problem" };
      const most = d.volts / facts.ohms;
      const amps = d.limit > 0 ? Math.min(d.limit, most) : most;
      const base = { maxVolts: d.volts, ohms: facts.ohms, amps, maxAmps: 0, ...warmth(facts.coil, facts.body, 140) };
      const moving = (facts.movingKg + job.moveKg) * 1000;
      if (d.works === "hold") return { behaviour: "holds", n: { ...base, henry: facts.linked(job.apart, amps) / amps, farN: facts.force(job.apart, amps), load: job.force } };
      const far = Math.min(d.stroke, job.travel);
      if (d.works === "voice") return { behaviour: "voice", n: { ...base, henry: facts.ohms * 2e-4, each: facts.force(0, amps) / amps, far: d.stroke, spring: d.spring, moving, load: job.force } };
      return { behaviour: "slides", n: { ...base, henry: facts.linked(far, amps) / amps, far, farN: facts.force(far, amps), midN: facts.force(far / 2, amps), nearN: facts.force(0, amps), spring: d.spring, moving, load: job.force } };
    }
    case "swing": {
      const d = design.swing;
      const facts = swingFacts(d);
      if (facts.problem) return { why: "problem" };
      const most = d.volts / facts.ohms;
      const { inertia, weight, rub } = armOf(job);
      const perWatt = 1 / facts.coil.loses;
      return { behaviour: "swings", n: { maxVolts: d.volts, ohms: facts.ohms, henry: facts.ohms * 2e-4, amps: d.limit > 0 ? Math.min(d.limit, most) : most, maxAmps: 0, each: facts.each, far: d.angle, spring: d.spring / 1000, moving: (facts.inertia + inertia) * KG, load: weight + rub, perWatt, seconds: facts.coil.heat * perWatt, hot: 140 } };
    }
    case "bought": return bought(design);
  }
}
function steps(sheet: StepSheet & { /** Rounds a minute with nothing on it, where its maker says so. */ top?: number }, design: Design): Given {
  const { load, loadInertia, goal } = against(design, sheet.inertia, false);
  const inside = sheet.holdNm / sheet.gear;
  return { behaviour: "steps", n: { maxVolts: sheet.volts, ohms: sheet.ohms, henry: sheet.henry, each: inside / Math.SQRT2 / sheet.amps, steps: sheet.steps, gear: sheet.gear, keeps: 100, amps: sheet.amps, maxAmps: sheet.amps * 1.5, ...(sheet.top ? { top: sheet.top } : {}), rub: 0.04 * inside, inertia: (sheet.inertia / sheet.gear ** 2) * KG, load, loadInertia, goal, ...warmth(sheet.coil, sheet.body, sheet.stands, design.job.minutes) } };
}

/** What a coil may take for ever, for parts whose sheet only gives how much of the time they may be on. */
function lasting(watts: number, duty: number, grams: number) {
  const out = (watts * duty) / 100 / 80;
  const kg = Math.max(0.0005, grams / 1000);
  return warmth({ heat: kg * 0.2 * 385, loses: out * 4 }, { heat: kg * 0.75 * 460, loses: (out * 4) / 3 }, 130);
}
function bought(design: Design): ReturnType<typeof convert> {
  const { family, supply } = design.bought;
  const n: Record<string, number> = { ...design.bought.n, grams: gramsBySize(design.bought) };
  const { job } = design;
  const spun = (sheet: ReturnType<typeof spinSheet>, own: number) => ({ rub: sheet.rub, inertia: own * KG, ...against(design, own), ...warmth(sheet.coil, sheet.body, sheet.stands, job.minutes) });
  switch (family) {
    case "engine": case "car": return { why: "engine" };
    case "air": case "oil": case "muscle": return { why: "air" };
    case "piezo": return { why: "piezo" };
    case "brushed": case "geared": {
      const sheet = spinSheet(n);
      const own = inner(n.grams) * (family === "geared" ? Math.max(1, 8000 / n.idleRpm) ** 2 : 1);
      return { behaviour: "turns", n: { ...spun(sheet, own), maxVolts: n.volts, ohms: sheet.ohms, henry: sheet.ohms * IRON, each: sheet.e, drop: 0, gear: 1, keeps: Math.min(100, sheet.keeps * 100), maxAmps: 0 } };
    }
    case "vibration": {
      // Its sheet gives one point only. Held still, such motors take about half as much again.
      const ohms = n.volts / (1.6 * n.amps);
      const omega = n.rpm / 9.55;
      const each = (n.volts - n.amps * ohms) / omega;
      const out = 0.02 * Math.max(0.3, (n.grams || 1) / 5);
      return { behaviour: "turns", n: { maxVolts: n.volts, ohms, henry: ohms * IRON, each, drop: 0, gear: 1, keeps: 100, maxAmps: 0, rub: each * n.amps, inertia: inner(n.grams || 1) * KG, load: 0, loadInertia: 0, goal: 0, perWatt: 1 / out / 2, seconds: 20, hot: 120 } };
    }
    case "brushless": {
      const e = 30 / Math.PI / n.kv;
      // M11-5: hobby makers print what the controller takes from the battery instead. Here both are turned into the peak in a wire.
      const perWire = countsWires(n) ? 1 : 1 / PER_WIRE;
      const [most, lasting] = [n.maxAmps * perWire, n.contAmps * perWire];
      // Makers and drivers count the peak of the current in one wire, and so do the numbers of this part. What a controller takes from
      // its supply for it is √3/2 of that peak (PER_WIRE), so one amp as the maker counts gives 9.549 × √3/2 = 8.27/Kv N·m, as on the
      // Motors page (ODrive's own sheet for the D6374 at 150 Kv: 0.055 N·m/A). Its coils warm by what the controller takes.
      const sheet = { ...spinSheet({ volts: n.volts, idleRpm: n.kv * n.volts, idleAmps: n.idleAmps, stallAmps: n.volts / n.ohms, stallNm: e * (n.volts / n.ohms), grams: n.grams, contAmps: lasting ? lasting * PER_WIRE : n.contAmps }), rub: e * n.idleAmps };
      // Sheets give what two wires in line measure. In a star each phase has half the resistance and 1/1.65 of the voltage.
      return { behaviour: "three", n: { ...spun(sheet, inner(n.grams)), maxVolts: supply, ohms: n.ohms / 2, henry: (n.ohms / 2) * 3e-4, each: e / 1.654, poles: 14, amps: most, maxAmps: most } };
    }
    case "step": {
      const watts = 2 * n.amps ** 2 * n.ohms;
      const kg = (n.grams || 200) / 1000;
      // The little tin motor behind gears, as in the 28BYJ-48. Its sheet (Kiatronics) gives no inductance and nothing of what turns inside, only that with
      // nothing on it it starts from rest at more than 600 half steps a second (8.8 rpm) and keeps up with more than 1,000 (14.6 rpm). Sellers and people who
      // measured it give some 30 mH for each coil of 50 Ω, and say that Arduino's own library, which starts at full speed, turns it up to 15 or 16 rpm.
      // What turns inside is taken so that it does just that here: 15 rpm from rest goes, 20 does not.
      const small = n.gear > 1 && !(n.mH > 0);
      // The same sheet: it gets less than 40 degrees warmer while it runs. By size alone it would be 56.
      const cools = small ? 2 / WARM : 1;
      return steps({ holdNm: n.holdNm, ohms: n.ohms, henry: small ? n.ohms * 0.0006 : stepHenry(n), amps: n.amps, volts: supply, steps: 360 / n.stepDeg / n.gear, gear: n.gear, stands: 130, off: 0.1, coil: { heat: kg * 0.12 * 385, loses: (cools * WARM * watts) / 15 }, body: { heat: kg * 0.8 * 460, loses: (cools * WARM * watts) / 65 }, top: small ? n.idleRpm || 0 : 0, inertia: stepInner(n) * (small ? 0.16 : 1) * n.gear ** 2 }, design);
    }
    case "servo": return { behaviour: "servo", n: { maxVolts: n.volts, stallNm: n.stallNm, sec60: n.sec60, stallAmps: n.stallAmps || 0.8, idleAmps: n.idleAmps || 0.1, far: n.angle, load: armOf(job).weight + armOf(job).rub, perWatt: 85 / ((n.stallAmps || 0.8) * n.volts * 0.3), seconds: 60, hot: 110 } };
    case "screw": {
      const [slow, quick] = [(n.speedLoad || n.speedIdle * 0.6) / 1000, n.speedIdle / 1000];
      // A sheet without a current: an amp, or what it takes for the sheet's force to come out at the sheet's speeds with a fifth lost on the way.
      const loaded = n.ampsLoad || Math.max(1, (1.25 * n.pushN * (quick - 0.25 * slow)) / (0.5625 * n.volts));
      const idle = n.ampsIdle || loaded * 0.25;
      // Two points of its sheet, idle and fully loaded, give what the motor inside is like.
      let each = (n.volts * (loaded - idle)) / Math.max(1e-9, loaded * quick - idle * slow);
      let ohms = Math.max(0.02, (n.volts - each * quick) / idle);
      let keeps = n.pushN / (each * (loaded - idle));
      let amps = loaded;
      // A sheet that gives one current only gives the one it takes when it is held still: both Actuonix sheets here call it "stall current".
      // Then that current fixes its resistance, the speed with nothing on it fixes the motor, and the speed at full load fixes what the screw loses.
      // Read as the current at full load, the same figures made it take a third more held still than its sheet says (0.28 A against 0.21 A).
      // Where no motor fits the sheet that way, more would come out than goes in: then it was the current at full load after all.
      if (n.ampsLoad > 0 && !(n.ampsIdle > 0) && quick > slow) {
        const [stalled, inside] = [n.volts / loaded, (n.volts - idle * (n.volts / loaded)) / quick];
        const passes = (stalled * n.pushN) / (inside * inside * (quick - slow));
        if (inside > 0 && passes <= 1) [each, ohms, keeps, amps] = [inside, stalled, passes, idle + n.pushN / (passes * inside)];
      }
      const watts = amps ** 2 * ohms;
      return { behaviour: "travels", gives: n.pushN, n: { maxVolts: n.volts, ohms, henry: ohms * 5e-4, amps, maxAmps: 0, each, keeps: 100 * keeps, rub: each * idle, far: n.far, load: job.force, ...lasting(watts, n.duty || 25, (n.grams || 100) * 0.3) } };
    }
    case "solenoid": case "rotary": {
      const turns = family === "rotary";
      const amps = n.volts / n.ohms;
      const base = { maxVolts: n.volts, ohms: n.ohms, henry: n.ohms * (turns ? 1.5e-3 : 4e-3), amps, maxAmps: 0, ...lasting(amps ** 2 * n.ohms, n.duty, n.grams || 50) };
      // A job that needs less than its whole way uses the last part of it, where it is strongest.
      const far = Math.min(turns ? n.angle : n.far, turns ? job.angle : job.travel);
      const pull = boughtMover({ ...design.bought, supply: n.volts, limit: 0 })!.force;
      const line = { far, farN: pull(far), midN: pull(far / 2), nearN: pull(0) };
      if (turns) return { behaviour: "flips", n: { ...base, ...line, spring: n.startNm * 0.1, moving: inner(n.grams || 80) * KG + armOf(job).inertia * KG, load: armOf(job).weight + armOf(job).rub } };
      return { behaviour: "slides", n: { ...base, ...line, spring: n.locksN ? 0 : n.farN * 0.05, moving: (n.grams || 50) * 0.2 + job.moveKg * 1000, load: job.force, locks: n.locksN } };
    }
    case "voice": case "swing": {
      const turns = family === "swing";
      const [always, most] = turns ? [n.alwaysNm, n.mostNm] : [n.alwaysN, n.mostN];
      const amps = Math.min(most / n.each, n.volts / n.ohms);
      const heat = lasting((always / n.each) ** 2 * n.ohms, 100, (n.grams || 100) * 0.4);
      const base = { maxVolts: n.volts, ohms: n.ohms, henry: n.ohms * 2e-4, amps, maxAmps: most / n.each, each: n.each, spring: 0, ...heat };
      if (turns) return { behaviour: "swings", n: { ...base, far: n.angle, moving: n.inertia + armOf(job).inertia * KG, load: armOf(job).weight + armOf(job).rub } };
      return { behaviour: "voice", n: { ...base, far: n.far, moving: n.movingG + job.moveKg * 1000, load: job.force } };
    }
    case "magnet": {
      const ohms = n.volts ** 2 / n.watts;
      return { behaviour: "holds", n: { maxVolts: n.volts, ohms, henry: ohms * 0.02, amps: n.volts / ohms, maxAmps: 0, farN: n.holdN / (1 + job.apart / (0.0047 * n.across)) ** 2, load: job.force, ...lasting(n.watts, 100, n.grams || 50) } };
    }
    case "wire": {
      const ohms = (n.ohmsM * n.long) / 1000;
      return { behaviour: "warms", n: { maxVolts: supply, ohms, amps: n.amps, cools: n.cools, far: (n.long * n.shrink) / 100, farN: n.pullN, load: job.force, perWatt: 75 / (n.amps ** 2 * ohms), seconds: 1, hot: 250 } };
    }
  }
}

/** Coils that lie on a circuit board can be drawn there again. */
function coilOf({ kind, motor }: Design): { coil?: CoilSpec } {
  if (kind !== "motor" || motor.coils !== "board" || ![2, 4, 6].includes(motor.layers)) return {};
  const { out, hole, count, poles, track, space, copper, board } = motor;
  return { coil: { out, hole, count, poles, layers: motor.layers as CoilSpec["layers"], track, space, copper, thick: board, turns: turnsOnLayer(motor) } };
}
/** The part this design is in a circuit, or why it cannot be one. */
export function fromMotion(design: Design): Joined {
  const made = convert(design);
  if ("why" in made) return made;
  if (made.n.maxVolts > 60) return { why: "volts" };
  const item = design.kind === "bought" ? itemOf(design.bought) : undefined;
  const numbers = Object.fromEntries(OWN_SHAPE[made.behaviour].numbers.map(({ key, start, min, max }) => { const n = made.n[key]; return [key, Number.isFinite(n) ? Number(Math.min(max, Math.max(min, n)).toPrecision(4)) : start]; }));
  // The force of its sheet comes back from the rounded numbers as it stands there: the share that its screw passes on takes up what rounding moved.
  const pulls = numbers.each * numbers.amps - numbers.rub;
  if (made.behaviour === "travels" && made.gives && pulls > made.gives) numbers.keeps = Number(((100 * made.gives) / pulls).toPrecision(9));
  const twoWay = ["voice", "swings", "travels"].includes(made.behaviour) || numbers.locks > 0 || (made.behaviour === "turns" && (design.job.kind === "turn" || design.job.kind === "push"));
  return { own: { id: newId(), name: (design.name || item?.name || "").slice(0, 60), sheet: item?.url ?? "", behaviour: made.behaviour, pins: [...MOVE_MARKS[made.behaviour]], numbers, ...coilOf(design) }, twoWay, weighs: design.job.kind === "lift" && ["turns", "three", "steps"].includes(made.behaviour) };
}
/** Every part of the library that a circuit can drive. */
export const ELECTRIC_ITEMS = LIBRARY.filter((item) => !["engine", "car", "air", "oil", "muscle", "piezo"].includes(item.family) && (item.n.volts ?? item.supply ?? 0) <= 60);

// ---- A circuit around it -------------------------------------------------------------------------------------------------

type Spec = Parameters<typeof wire>[1][string];
/** Thousandths of a second for each notch up, so that speeding up what it turns takes no more than these amps. */
const slowly = (n: Record<string, number>, spare: number, each: number, notches: number) => {
  const mass = (n.inertia + n.loadInertia / (n.gear || 1) ** 2) / KG;
  const seconds = (mass * (n.goal || 1000) * (n.gear || 1)) / 9.55 / Math.max(1e-9, each * Math.max(spare, 0.2 * n.maxVolts / n.ohms * 0.1));
  return Math.min(200, Math.max(2, Math.ceil((2 * seconds * 1000) / Math.max(1, notches))));
};
/** The big driver switches off below 5.5 V, and every pulse of current pulls the supply down a little. */
const LEAST = 7.5;
/** The nearest value that is sold. */
const nice = (ohms: number) => { const at = 10 ** Math.floor(Math.log10(ohms)); return [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2, 10].map((x) => x * at).reduce((a, b) => (Math.abs(b - ohms) < Math.abs(a - ohms) ? b : a)); };
const up = (n: number) => { const at = 10 ** (Math.floor(Math.log10(n)) - 1); return Number((Math.ceil(n / at - 1e-9) * at).toPrecision(3)); };

export interface Wired { circuit: Circuit; driver: string }
/** A supply, the right driver, a board and a program for it. Null when none of the drivers here can give what it needs. */
export function wireUp({ own, twoWay, weighs }: Ready, name: string, es = false): Wired | null {
  if (!isMove(own.behaviour)) return null;
  const n = own.numbers;
  const say = (en: string, other: string) => (es ? other : en);
  const kind = OWN + own.id;
  const { behaviour } = own;
  // Never more volts than its usual current asks for, unless something else holds the current back.
  const simple = n.amps ? Math.min(n.maxVolts, n.amps * n.ohms) : n.maxVolts;
  const build = (driver: string, parts: Record<string, Spec>, nets: string[], code: string): Wired => {
    const circuit = arrange(wire(name, { u: ["uno", { by: "code" }], ...parts, m: [kind, weighs ? { pull: "weighs" } : {}] }, nets, [own]));
    return { driver, circuit: { ...circuit, parts: circuit.parts.map((part) => (part.kind === "uno" ? { ...part, code } : part)) } };
  };
  const bench = (volts: number, amps: number): Spec => ["bench", { volts: Number(volts.toPrecision(3)), most: Math.min(60, Math.max(0.1, up(amps))) }];
  const cap = (volts: number, farads = 4.7e-4): Spec => ["cap", { farads, rated: [10, 16, 25, 50, 100].find((v) => v >= volts * 1.25) ?? 100, type: "can" }];

  if (behaviour === "servo") {
    const volts = n.maxVolts;
    return build("servo", { b: bench(volts, n.stallAmps * 1.5), c: cap(volts, 1e-3) }, ["b.plus m.p1 c.1", "b.minus m.p2 c.2 u.gnd", "u.d9 m.p3"], `#include <Servo.h>

Servo arm;

void setup() {
  arm.attach(9);
}

void loop() {
  arm.write(30);   // ${say("degrees", "grados")}
  delay(1000);
  arm.write(150);
  delay(1000);
}
`);
  }

  if (behaviour === "steps") {
    const amps = n.amps;
    // Full steps a second for the speed that is wanted, but never faster than the coils can fill at these volts with force to spare.
    const goal = ((n.goal || 60) / 60) * n.steps * n.gear;
    const strong = Math.min(n.maxVolts < 8 ? n.maxVolts / n.ohms / Math.SQRT2 : amps <= 2 ? 2 / Math.SQRT2 : 4, amps) * Math.SQRT2;
    const rail = n.maxVolts < 8 ? n.maxVolts : amps <= 2 ? Math.min(n.maxVolts, 34) : Math.min(48, Math.max(24, n.maxVolts));
    const left = (perSecond: number) => {
      const round = (Math.PI / 2) * perSecond;
      const reach = (now: number) => Math.hypot(now * n.ohms + (n.each * round * 4) / n.steps, now * n.henry * round);
      let [low, high] = [0, strong];
      for (let k = 0; k < 20; k += 1) { const mid = (low + high) / 2; if (reach(mid) < rail) low = mid; else high = mid; }
      return low * n.each;
    };
    const needs = 1.5 * (n.rub + n.load / n.gear);
    if (left(1) < needs) return null;
    let top = goal;
    while (top > 0.2 * goal && left(top) < needs) top *= 0.9;
    if (n.maxVolts < 8) {
      if (n.maxVolts < 2.7 || n.maxVolts / n.ohms > 1.2) return null;
      const wait = Number(Math.min(16, Math.max(1, 1000 / top)).toPrecision(2));
      return build("driver2", { b: bench(n.maxVolts, (2.5 * n.maxVolts) / n.ohms), c: cap(n.maxVolts), c2: ["cap"], d: ["driver2"] },
        ["b.plus d.vm c.1", "b.minus d.gnd c.2 c2.2 u.gnd", "u.5v d.vcc d.stby d.pwma d.pwmb c2.1", "u.d4 d.ain1", "u.d5 d.ain2", "u.d6 d.bin1", "u.d7 d.bin2", "d.ao1 m.p1", "d.ao2 m.p2", "d.bo1 m.p3", "d.bo2 m.p4"], `// ${say("Which way the current goes in each coil, step by step.", "Hacia dónde va la corriente en cada bobina, paso a paso.")}
const int pins[4] = {4, 5, 6, 7};
const byte steps[4][4] = {{1, 0, 1, 0}, {0, 1, 1, 0}, {0, 1, 0, 1}, {1, 0, 0, 1}};
int at = 0;
// ${say("Milliseconds between steps. It starts slowly, so the motor can keep up.", "Milisegundos entre pasos. Empieza despacio para que el motor pueda seguir.")}
float wait = ${Math.min(16, wait * 4)};

void setup() {
  for (int k = 0; k < 4; k++) pinMode(pins[k], OUTPUT);
}

void loop() {
  for (int k = 0; k < 4; k++) digitalWrite(pins[k], steps[at][k]);
  at = (at + 1) % 4;
  delayMicroseconds((int)(wait * 1000));
  if (wait > ${wait}) wait = wait * 0.98;
}
`);
    }
    const micro = 2;
    // Going through the loop once takes the Uno some 80 µs by itself.
    const quick = Math.max(5, Math.round(1e6 / (top * micro)) - 80);
    const slow = Math.min(60000, (quick + 80) * 6 - 80);
    const code = (step: number, dir: number) => `const int stepPin = ${step};
const int dirPin = ${dir};
// ${say("Thousandths of a millisecond between steps. It starts slowly, so the motor can keep up.", "Milésimas de milisegundo entre pasos. Empieza despacio para que el motor pueda seguir.")}
float wait = ${Math.max(quick, slow)};
const float quickest = ${quick};

void setup() {
  pinMode(stepPin, OUTPUT);
  pinMode(dirPin, OUTPUT);
  digitalWrite(dirPin, HIGH);
  delay(20);
}

void loop() {
  digitalWrite(stepPin, HIGH);
  delayMicroseconds(5);
  digitalWrite(stepPin, LOW);
  if (wait > 16000) delay(wait / 1000);  // ${say("The other one only counts to 16383.", "La otra solo cuenta hasta 16383.")}
  else delayMicroseconds((int)wait);
  // ${say("Always worked out, also at full speed: a step without this sum would come sooner, and the motor could lose its place.", "Se calcula siempre, también a toda velocidad: un paso sin esta cuenta llegaría antes y el motor podría perder su sitio.")}
  wait = max(quickest, wait - wait * wait / ${Math.round(1e6 * 0.8)}.0f);
}
`;
    if (amps <= 2) {
      const volts = Math.min(n.maxVolts, 34);
      return build("stepDriver", { b: bench(volts, 2 * amps), c: cap(volts, 1e-4), c2: ["cap"], d: ["stepDriver", { limit: Number(Math.min(2, amps * Math.SQRT2).toPrecision(2)), cooled: amps > 1 ? "fan" : amps > 0.6 ? "sink" : "none" }] },
        ["b.plus d.vmot c.1", "b.minus d.gnd c.2 c2.2 u.gnd", "u.5v d.vdd d.ms1 c2.1", "d.reset d.sleep", "u.d3 d.step", "u.d4 d.dir", "d.a1 m.p1", "d.b1 m.p2", "d.a2 m.p3", "d.b2 m.p4"], code(3, 4));
    }
    const volts = Math.min(48, Math.max(24, n.maxVolts));
    return build("stepBig", { b: bench(volts, 2 * Math.min(4, amps)), c: cap(volts, 1e-4), d: ["stepBig", { limit: Number(Math.min(5.6, amps * Math.SQRT2).toPrecision(2)), micro: "2" }] },
      ["b.plus d.vp c.1", "b.minus d.gnd c.2", "u.d3 d.pul", "u.d4 d.dir", "u.gnd d.com", "d.a1 m.p1", "d.a2 m.p2", "d.b1 m.p3", "d.b2 m.p4"], code(3, 4));
  }

  if (behaviour === "three") {
    // What it draws from its supply while it does its job, and the volts that takes.
    const amps = Math.max(0.02 * n.amps, (n.load + n.rub) / (1.654 * n.each));
    const push = 1.654 * n.each * ((n.goal || 0) / 9.55) + 2 * amps * n.ohms;
    if (n.maxVolts >= 3) {
      const size = ["10", "30", "60", "100"].find((most) => (n.maxVolts <= 26 || most === "100") && (n.maxVolts >= 5.6 || most === "10") && Number(most) >= Math.max(amps * 1.2, Math.min(60, n.maxAmps)));
      if (!size) return null;
      const share = n.goal ? Math.min(1, Math.max(0.1, push / n.maxVolts)) : 0.6;
      const wanted = Math.round(1060 + 800 * share);
      const first = Math.min(wanted, Math.round(1060 + 800 * Math.min(1, Math.max(0.03, (2.3 * amps * (n.ohms + 0.12 / Number(size))) / n.maxVolts))));
      const wait = slowly(n, Math.min(Number(size), (n.maxAmps || Infinity) * PER_WIRE) - amps, 1.654 * n.each, wanted - first);
      return build("esc", { b: bench(n.maxVolts, Math.max(1, 3 * amps)), c: cap(n.maxVolts, 1e-3), d: ["esc", { most: size }] }, ["b.plus d.plus c.1", "b.minus d.minus c.2", "u.gnd d.gnd", "u.d9 d.signal", "d.a m.p1", "d.b m.p2", "d.c m.p3"], `#include <Servo.h>

Servo motor;
// ${say("1060 is off, 1860 is all it can.", "1060 es apagado, 1860 es todo lo que da.")}
const int wanted = ${wanted};
int now = ${first};

void setup() {
  motor.attach(9);
  // ${say("The controller only starts once it has seen low throttle.", "El controlador solo arranca tras ver el acelerador al mínimo.")}
  motor.writeMicroseconds(1000);
  delay(700);
}

void loop() {
  motor.writeMicroseconds(now);
  // ${say("Speeds up bit by bit, so the current stays low.", "Acelera poco a poco para que la corriente no suba.")}
  if (now < wanted) now++;
  delay(${wait});
}
`);
    }
    if (n.maxVolts < 2 || n.maxVolts / n.ohms / 2 > 1.4) return null;
    const rounds = ((n.goal || 600) / 60) * (n.poles / 2);
    return build("driverLow", { b: bench(Math.min(n.maxVolts, Math.max(2.2, push * 1.4)), 1.5), c: cap(n.maxVolts, 1e-4), c2: ["cap"], d: ["driverLow"] },
      ["b.plus d.vm c.1", "b.minus d.gnd c.2 c2.2 u.gnd", "u.5v d.vio c2.1", ...["uh", "ul", "vh", "vl", "wh", "wl"].map((pin, k) => `u.d${k + 4} d.${pin}`), "d.u m.p1", "d.v m.p2", "d.w m.p3"], `// ${say("Six steps make one round of the magnets: which side of each wire is on.", "Seis pasos hacen una vuelta de los imanes: qué lado de cada cable está activo.")}
const byte steps[6][6] = {{1,0,0,1,0,0}, {1,0,0,0,0,1}, {0,0,1,0,0,1}, {0,1,1,0,0,0}, {0,1,0,0,1,0}, {0,0,0,1,1,0}};
int at = 0;
float wait = ${Math.min(16000, Math.round((1e6 / rounds / 6) * 10))};
const float quickest = ${Math.max(100, Math.round(1e6 / rounds / 6))};

void setup() {
  for (int k = 0; k < 6; k++) pinMode(4 + k, OUTPUT);
}

void loop() {
  for (int k = 0; k < 6; k++) digitalWrite(4 + k, LOW);
  for (int k = 0; k < 6; k++) if (steps[at][k]) digitalWrite(4 + k, HIGH);
  at = (at + 1) % 6;
  delayMicroseconds((int)wait);
  wait = max(quickest, wait * 0.98f);
}
`);
  }

  // Everything else is one coil, or one motor with brushes: two wires.
  const turns = behaviour === "turns";
  // A motor that has to turn slower than it could gets fewer volts. Dimming it this slowly would only warm it.
  const wants = turns && n.goal ? (n.goal * n.gear * n.each) / 9.55 + ((n.load / (n.keeps / 100) / n.gear + n.rub) / n.each) * (n.ohms + 0.03) * 1.1 + n.drop : n.maxVolts;
  const full = turns ? (twoWay ? n.maxVolts : Math.min(n.maxVolts, Math.max(wants, n.maxVolts >= 5.8 ? 5.8 : 0))) : behaviour === "travels" ? n.maxVolts : simple;
  const volts = full;
  const start = volts / n.ohms;
  const steady = turns ? Math.min(start, (n.load / (n.keeps / 100) / n.gear + n.rub) / n.each) : behaviour === "travels" ? Math.min(start, n.amps) : start;
  // Coils that are only made for short pulls get a rest that is long enough.
  const allowed = (0.6 * (n.hot - outside)) / n.perWatt / Math.max(1e-9, start ** 2 * n.ohms);
  const share = turns ? 1 : Math.min(0.5, allowed);
  const on = behaviour === "warms" ? 1500 : Math.max(share < 0.5 ? 200 : 600, n.henry ? Math.min(2000, Math.ceil((5000 * n.henry) / n.ohms / 50) * 50) : 0); // Long enough for the current to build up.
  const off = behaviour === "warms" ? Math.max(500, Math.round(n.cools * 1000)) : Math.round(Math.min(60000, on / share - on) / 50) * 50;

  if (twoWay) {
    const volts = Math.min(full, 44);
    const start = volts / n.ohms;
    const working = Math.min(start, (n.rub + n.load / (n.keeps / 100)) / n.each);
    // Each time it starts, all the current there is flows for a moment, which warms it as well.
    const rest = behaviour === "travels" ? Math.round(Math.min(120000, Math.max(200, 1000 * (((working ** 2 + 0.13 * start ** 2) * n.ohms * n.perWatt) / (0.6 * (n.hot - outside)) - 1))) / 100) * 100 : 0;
    // A screw drive never needs more than what it takes at its full load. Held still it would take all there is, so where a driver
    // can hold the current back, it is set a little over that and no higher.
    const most = Math.max(steady, turns ? Math.min(start, 2 * steady) : behaviour === "travels" ? Math.min(start, 1.25 * steady) : start);
    const pulls = behaviour === "travels" ? [1000, 1000] : [on, Math.max(200, off - on)];
    const loop = (a: string, b: string, quiet: string) => `void loop() {
  ${a}
  delay(${pulls[0]});
  ${quiet}
  delay(${behaviour === "travels" ? rest : pulls[1]});
  ${b}
  delay(${pulls[0]});
  ${quiet}
  delay(${behaviour === "travels" ? rest : pulls[1]});
}
`;
    const pins = (one: number, two: number) => `const int one = ${one};
const int two = ${two};

void setup() {
  pinMode(one, OUTPUT);
  pinMode(two, OUTPUT);
}

`;
    const go = pins(9, 10) + loop("digitalWrite(one, HIGH);  // " + say("one way", "un sentido"), "digitalWrite(two, HIGH);  // " + say("the other way", "el otro sentido"), "digitalWrite(one, LOW);\n  digitalWrite(two, LOW);");
    if (volts >= 2.7 && volts <= 13 && start <= 1.15) return build("driver2", { b: bench(volts, 1.3 * start), c: cap(volts), c2: ["cap"], d: ["driver2"] },
      ["b.plus d.vm c.1", "b.minus d.gnd c.2 c2.2 u.gnd", "u.5v d.vcc d.stby d.pwma c2.1", "u.d9 d.ain1", "u.d10 d.ain2", "d.ao1 m.p1", "d.ao2 m.p2"], go);
    if (volts >= 7 && volts <= 44 && most <= 3.2 && most ** 2 * (turns || behaviour === "travels" ? 1 : share) * 23 < 105) return build("driverLimit", { b: bench(volts, 1.3 * Math.min(3.5, start)), c: cap(volts), r: ["resistor", { ohms: nice(64000 / Math.min(3.2, Math.max(0.3, most * 1.25))) }], d: ["driverLimit"] },
      ["b.plus d.vm c.1", "b.minus d.gnd c.2 r.2 u.gnd", "d.ilim r.1", "u.d9 d.in1", "u.d10 d.in2", "d.out1 m.p1", "d.out2 m.p2"], go);
    // A coil that asks for less than this driver starts at still works from it: its own resistance holds the current back, and short pulses do the rest.
    if (volts <= 26 && most <= 40 && steady <= 34 && n.maxVolts >= 5.8) return build("bridge", { b: bench(Math.max(volts, LEAST), 1.3 * start), c: cap(Math.max(volts, LEAST), 1e-3), c2: ["cap"], d: ["bridge", { cooled: steady > 17 ? "fan" : "none" }] },
      ["b.plus d.bp c.1", "b.minus d.bm c.2 c2.2 u.gnd", "u.5v d.vcc d.ren d.len c2.1", "u.d9 d.rpwm", "u.d10 d.lpwm", "d.mp m.p1", "d.mm m.p2"], volts >= LEAST && !turns ? go : pins(9, 10) + loop(ramp("one", Math.min(1, volts / LEAST), say), ramp("two", Math.min(1, volts / LEAST), say), "analogWrite(one, 0);\n  analogWrite(two, 0);"));
    return null;
  }
  const big = !(volts <= 50 && steady <= 8 && start <= 45);
  const given = big && volts < LEAST ? LEAST : volts;
  const last = Math.round((255 * volts) / given);
  const first = turns ? Math.min(last, Math.ceil((255 * (steady * n.ohms * 1.5 + n.drop)) / given)) : 0;
  const code = turns ? `const int pin = 9;
int level = ${first};

void setup() {
  pinMode(pin, OUTPUT);
}

void loop() {
  analogWrite(pin, level);
  // ${say("Speeds up gently, so the current stays low.", "Acelera poco a poco para que la corriente no suba.")}
  if (level < ${last}) level++;
  delay(${slowly(n, Math.min(36, 0.8 * start, 0.8 * (n.maxAmps || Infinity)) - steady, n.each, last - first)});
}
` : `const int pin = 9;

void setup() {
  pinMode(pin, OUTPUT);
}

void loop() {
  digitalWrite(pin, HIGH);
  delay(${on});
  digitalWrite(pin, LOW);
  delay(${off});
}
`;
  if (!big) return build("nmos", { b: bench(volts, turns ? Math.max(1.3 * steady, 0.6 * start) : 1.3 * start), c: cap(volts), r1: ["resistor", { ohms: 220 }], r2: ["resistor", { ohms: 10000 }], q: ["nmos"], ...(behaviour === "warms" ? {} : { d: ["schottky", { model: steady > 4 ? "MBR1660" : steady > 0.8 || volts > 35 ? "SB560" : "1N5819" }] }) },
    [`b.plus m.p1 c.1${behaviour === "warms" ? "" : " d.k"}`, "u.d9 r1.1", "r1.2 q.g r2.1", `q.d m.p2${behaviour === "warms" ? "" : " d.a"}`, "b.minus q.s r2.2 c.2 u.gnd"], code);
  // A board dims some 490 times a second. In a coil this small the current jumps up and down so far between two pulses that the driver switches off.
  const jumps = turns ? (0.25 * given) / 490 / Math.max(1e-9, n.henry) : 0;
  if (volts >= 5.8 && volts <= 26 && steady <= 34 && steady + jumps / 2 <= 40) return build("bridge", { b: bench(given, Math.min(60, Math.max(3 * steady, 5))), c: cap(given, 1e-3), c2: ["cap"], d: ["bridge", { cooled: steady > 17 ? "fan" : "none" }] },
    ["b.plus d.bp c.1", "b.minus d.bm c.2 c2.2 u.gnd", "u.5v d.vcc d.ren d.len c2.1", "u.d9 d.rpwm", "u.gnd2 d.lpwm", "d.mp m.p1", "d.mm m.p2"], code);
  return null;
}
const ramp = (pin: string, most: number, say: (en: string, es: string) => string) => `// ${say("Speeds up gently, so the current stays low.", "Acelera poco a poco para que la corriente no suba.")}
  for (int level = 0; level <= ${Math.round(255 * most)}; level += 3) {
    analogWrite(${pin}, level);
    delay(4);
  }`;
