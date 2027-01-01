import { describe, expect, it } from "vitest";
import { brainsFor } from "../code/brains";
import { build } from "../code/testing";
import { boughtMover, fromItem } from "../motion/bought";
import { emptyDesign } from "../motion/doc";
import type { LibraryItem } from "../motion/library";
import { easyJob } from "../motion/size";
import { GEAR_MOTORS, SMALL_MOTOR } from "./catalog";
import { wire } from "./doc";
import { Sim } from "./engine";
import { ELECTRIC_ITEMS, fromMotion, wireUp } from "./fromMotion";
import { runTest } from "./tests";
import type { Circuit, OwnPart } from "./types";

/**
 * Every motor, gear motor, servo, stepper and pushing motor that can be put in a circuit, on the bench of the simulator at the voltage of
 * its sheet, against what that sheet says: how hard it turns or pushes when it is held still, how fast it goes with nothing on it, and
 * what current it takes held still. Each within a tenth. The figures of the catalog's own parts are typed here from their sheets, each
 * with where it stands, and not read from the catalog. Those of the bought parts stand in the library, each beside its sheet's address.
 *
 * Where a sheet's figures cannot all hold at once, this says which one gives:
 * - The small motor (Pololu 1117): its page gives speed and currents and no turning force. The force is what those make.
 * - The small servo (Tower Pro SG90): its page gives force and speed at 4.8 V and no current. The 0.65 A held still is what sellers give.
 * - Pushing motors (Actuonix L12 and PQ12): their sheets give no force for standstill. They give the most each may be loaded with
 *   (42 N and 45 N), and speeds with nothing on it, at the point of most power and at that most. The line through those speeds
 *   reaches standstill at about 65 N, with the current their sheets give for standstill, so that is what they push held still.
 *   The 42 N and 45 N are a limit of the sheet: more on it than that fails the tests, though it still moves, as on a bench.
 * - Progressive PA-01: its sheet gives the current with nothing on it and at full load, and none for standstill.
 * - Novanta LM17: its sheet gives no current at all.
 */

type Set = Record<string, number | string>;
type Parts = Record<string, [string, Set?]>;
const W = (parts: Parts, nets: string[], own: OwnPart[] = []): Circuit => wire("x", parts, nets, own);
const KGF_CM = 0.0980665;
/** Within a tenth of what the sheet says. */
const within = (now: number, sheet: number, what: string) => {
  expect(now, `${what}: ${now.toPrecision(4)} against ${sheet} of its sheet`).toBeGreaterThan(sheet * 0.9);
  expect(now, `${what}: ${now.toPrecision(4)} against ${sheet} of its sheet`).toBeLessThan(sheet * 1.1);
};
/** As many bench supplies side by side as it takes: one gives 60 A at most. */
const fed = (volts: number, amps: number) => {
  const count = Math.max(1, Math.ceil((amps * 1.3) / 60));
  const ids = Array.from({ length: count }, (_, k) => `b${k}`);
  return { parts: Object.fromEntries(ids.map((id) => [id, ["bench", { volts, most: 60 }]])) as Parts, plus: ids.map((id) => `${id}.plus`).join(" "), minus: ids.map((id) => `${id}.minus`).join(" ") };
};
const amps = (sim: Sim, id: string) => Math.abs(sim.state(id)!.amps[0]);
const read = (sim: Sim, id: string) => sim.state(id)!.read;
/**
 * What a shaft hands on to something that does not let it turn, in N·m: the way the robots take it, which stop it again after every
 * step and count what it gained, less what its gears lose. `step` is how long each step is; the robots use half a thousandth.
 */
function handsOn(sim: Sim, id: string, step: number, from = 0, hold?: (shaft: NonNullable<ReturnType<Sim["shaft"]>>) => void): number {
  const shaft = sim.shaft(id)!;
  const stop = hold ?? ((end) => { end.speed = 1e-12; });
  let [sum, count] = [0, 0];
  for (let k = 1; k <= 400; k += 1) {
    stop(shaft);
    const before = sim.t;
    sim.run(from + k * step);
    const dt = sim.t - before;
    if (k > 200 && dt > 0) { sum += (shaft.inertia * shaft.speed * shaft.keeps) / dt; count += 1; }
  }
  return Math.abs(sum / count);
}

describe("the catalog's motors against their sheets", { timeout: 120_000 }, () => {
  const sheets = [
    // https://www.pololu.com/product/1117: "6 V: 11.5k RPM, 70 mA free-run, 800 mA stall". The page gives no stall torque.
    { name: "the small motor", kind: "motor", set: {}, source: "https://www.pololu.com/product/1117", volts: 6, rpm: 11500, idle: 0.07, stall: 0.8, torque: undefined, spec: SMALL_MOTOR },
    // https://www.adafruit.com/product/3777: "At 6VDC we measured 160mA @ 250 RPM no-load, and 1.5 Amps when stalled."
    // "Stall Torque (6V): 0.8kg.cm". The 200 RPM further down that page is the least it promises.
    { name: "the yellow gear motor for 6 V", kind: "gearmotor", set: { model: "6 V" }, source: "https://www.adafruit.com/product/3777", volts: 6, rpm: 250, idle: 0.16, stall: 1.5, torque: 0.8 * KGF_CM, spec: GEAR_MOTORS["6 V"] },
    // https://www.pololu.com/product/3042: 150:1 HPCB 12 V: "220 RPM", "0.08 A" with nothing on it, stall "1.8 kg·cm" and "0.75 A".
    { name: "the metal gear motor for 12 V", kind: "gearmotor", set: { model: "12 V" }, source: "https://www.pololu.com/product/3042", volts: 12, rpm: 220, idle: 0.08, stall: 0.75, torque: 1.8 * KGF_CM, spec: GEAR_MOTORS["12 V"] },
  ] as const;
  it.each(sheets)("$name does what $source says", ({ kind, set, volts, rpm, idle, stall, torque, spec }) => {
    const made = (more: Set) => W({ b: ["bench", { volts, most: 60 }], m: [kind, { ...set, ...more }] }, ["b.plus m.1", "b.minus m.2"]);
    const free = new Sim(made({ load: 0 }));
    free.run(2);
    within(Math.abs(read(free, "m").rpm), rpm, "turns a minute with nothing on it");
    within(amps(free, "m"), idle, "amps with nothing on it");
    const held = new Sim(made({ load: 0, jam: "yes" }));
    held.run(0.5);
    within(amps(held, "m"), stall, "amps held still");
    // What a robot's wheel gets from it. The small motor's page gives no figure: there it is what the catalog says of it.
    const most = torque ?? spec.torque;
    within(handsOn(new Sim(made({ load: 0 })), "m", 5e-4), most, "N·m it hands on, held still");
    // On the page, its load is a share of that. Nearly all of it, and it still turns, with that much on it. All of it is where it stops,
    // at the current its sheet gives for that.
    const nearly = new Sim(made({ load: 95 }));
    nearly.run(3);
    expect(Math.abs(read(nearly, "m").rpm)).toBeGreaterThan(0);
    within(read(nearly, "m").torque, 0.95 * most, "N·m it turns against at 95 %");
    const all = new Sim(made({ load: 100 }));
    all.run(1);
    expect(read(all, "m").rpm).toBe(0);
    within(amps(all, "m"), stall, "amps stopped by all of it");
    // And the catalog says of itself what the sheet says.
    expect(spec).toMatchObject({ volts, rpm, idle, stall });
    if (torque) within(spec.torque, torque, "N·m in the catalog");
  });

  // https://www.towerpro.com.tw/product/sg90-7/: "Stall torque: 1.8 kgf·cm (4.8 V)", "Operating speed: 0.1 s/60 degree (4.8 V)".
  // No current stands there: the 0.65 A held still is what sellers of it give, and is not from the sheet.
  it("the small servo does what https://www.towerpro.com.tw/product/sg90-7/ says", () => {
    const [volts, torque, speed, stall] = [4.8, 1.8 * KGF_CM, 60 / 0.1, 0.65];
    const made = (angle: number, jam = "no") => W({ b: ["bench", { volts, most: 5 }], u: ["uno", { by: "hand", usb: "yes", d9: "servo", angle }], s: ["servo", { jam }] }, ["b.plus s.plus", "b.minus s.minus u.gnd", "u.d9 s.signal"]);
    /** Degrees a second in the middle of a long way, by the angle that `at` gives. */
    const rate = (sim: Sim, at: () => number) => {
      sim.run(1);
      sim.update(made(165));
      const marks: [number, number][] = [];
      for (let k = 1; k <= 500 && marks.length < 2; k += 1) { sim.run(1 + k * 0.001); if (at() > (marks.length ? 150 : 110)) marks.push([at(), sim.t]); }
      return (marks[1][0] - marks[0][0]) / (marks[1][1] - marks[0][1]);
    };
    // By itself on the page.
    const plain = new Sim(made(15));
    within(rate(plain, () => read(plain, "s").angle), speed, "degrees a second");
    const held = new Sim(made(15, "yes"));
    held.run(1);
    held.update(made(165, "yes"));
    held.run(1.5);
    within(amps(held, "s"), stall, "amps held still");
    // With something real on its arm, as in a robot.
    const real = new Sim(made(15));
    const arm = real.shaft("s")!;
    within(rate(real, () => (arm.at * 180) / Math.PI), speed, "degrees a second, with a real arm");
    const strained = new Sim(made(15));
    const end = strained.shaft("s")!;
    strained.run(1);
    const start = end.at;
    strained.update(made(165));
    within(handsOn(strained, "s", 5e-4, 1, (shaft) => { shaft.speed = 0; shaft.at = start; }), torque, "N·m it hands on, held still");
    within(amps(strained, "s"), stall, "amps held still, with a real arm");
  });

  // https://www.adafruit.com/product/324: "12V rated voltage at 350mA max current", "35 ohms per winding".
  // On this page it has no strength of its own: it turns or it is held. The robots give it one.
  it("the stepper takes what https://www.adafruit.com/product/324 says", () => {
    const sim = new Sim(W({ a: ["bench", { volts: 12, most: 5 }], b: ["bench", { volts: 12, most: 5 }], m: ["stepper"] }, ["a.plus m.a1", "a.minus m.a2", "b.plus m.b1", "b.minus m.b2"]));
    sim.run(0.5);
    within(amps(sim, "m"), 0.35, "amps in a winding");
  });

  // https://www.adafruit.com/product/2776: "5V DC", "4.5 ohm coil resistance", "1.1 A".
  it("the solenoid takes what https://www.adafruit.com/product/2776 says, and pulls", () => {
    const sim = new Sim(W({ b: ["bench", { volts: 5, most: 5 }], m: ["solenoid"] }, ["b.plus m.1", "b.minus m.2"]));
    sim.run(0.5);
    within(amps(sim, "m"), 1.1, "amps");
    expect(read(sim, "m").pulled).toBe(1);
  });
});

/** What the library holds becomes a part of a circuit, with nothing to do yet. */
const bought = (item: LibraryItem): OwnPart => {
  const made = fromMotion(easyJob({ ...emptyDesign(item.id, "bought"), bought: fromItem(item) }));
  if ("why" in made) throw new Error(made.why);
  return made.own;
};
const of = (family: string) => ELECTRIC_ITEMS.filter((item) => item.family === family).map((item) => [item.name, item.url, item] as const);

describe("bought motors against their sheets", { timeout: 240_000 }, () => {
  it("leaves no kind out without saying why", () => {
    // Swept below.
    const swept = ["brushed", "geared", "step", "servo", "screw"];
    // Their sheets give no turning force held still, and no current for that: a speed for each volt and a resistance, or how hard they shake.
    // And those that only pull, swing or warm up have a force for each place, which movers.test.ts looks at.
    const other = ["brushless", "vibration", "solenoid", "rotary", "magnet", "swing", "voice", "wire"];
    expect([...new Set(ELECTRIC_ITEMS.map((item) => item.family))].filter((family) => !swept.includes(family) && !other.includes(family))).toEqual([]);
    for (const family of swept) expect(of(family).length).toBeGreaterThan(0);
  });

  it.each([...of("brushed"), ...of("geared")])("%s does what %s says", (_, __, item) => {
    const own = bought(item);
    const { volts, idleRpm, idleAmps, stallNm, stallAmps } = item.n;
    const supply = fed(volts, stallAmps);
    const made = (more: Set) => W({ ...supply.parts, m: [`own:${own.id}`, more] }, [`${supply.plus} m.p1`, `${supply.minus} m.p2`], [own]);
    const free = new Sim(made({ against: 0 }));
    free.run(3);
    within(Math.abs(read(free, "m").rpm), idleRpm, "turns a minute with nothing on it");
    within(amps(free, "m"), idleAmps, "amps with nothing on it");
    const held = new Sim(made({ against: 0, jam: "yes" }));
    held.run(1);
    within(amps(held, "m"), stallAmps, "amps held still");
    within(read(held, "m").torque, stallNm, "N·m it shows, held still");
    // In steps short enough for its small rotor. With the robots' half a thousandth, one with a light rotor hands on up to a sixth less.
    within(handsOn(new Sim(made({ against: 0 })), "m", 2e-5), stallNm, "N·m it hands on, held still");
    // Nearly all of that on it, and it still starts. A little more, and it does not.
    // (No longer than it takes: so near to standstill, a strong one is soon too hot.)
    const nearly = new Sim(made({ against: 0.93 * stallNm }));
    for (let t = 0.2; t <= 4 && !read(nearly, "m").did && !nearly.state("m")!.broken; t += 0.2) nearly.run(t);
    expect(read(nearly, "m").did).toBe(1);
    const more = new Sim(made({ against: 1.07 * stallNm }));
    more.run(1);
    expect(read(more, "m").did).toBe(0);
    expect(Math.abs(read(more, "m").rpm)).toBeLessThan(idleRpm * 1e-3);
  });

  it.each(of("step"))("%s does what %s says", (_, __, item) => {
    const own = bought(item);
    const { amps: rated, ohms, holdNm } = item.n;
    // Both windings at the current of its sheet, which is how its holding force is given.
    const made = (against: number) => W({ a: ["bench", { volts: rated * ohms, most: 60 }], b: ["bench", { volts: rated * ohms, most: 60 }], m: [`own:${own.id}`, { against, pull: "weighs" }] }, ["a.plus m.p1", "a.minus m.p2", "b.plus m.p3", "b.minus m.p4"], [own]);
    const sim = new Sim(made(0));
    sim.run(0.5);
    within(amps(sim, "m"), rated, "amps in a winding");
    // Loaded little by little, as with a spring scale: a weight let go all at once swings it past where it would rest.
    let t = 0.5;
    const load = (share: number, wait: number) => { sim.update(made(share * holdNm)); t += wait; sim.run(t); };
    for (const share of [0.3, 0.5, 0.7, 0.8, 0.85, 0.9]) load(share, 0.1);
    load(0.9, 0.3);
    expect(read(sim, "m").slips, "holds nine tenths of its sheet's force").toBe(0);
    expect(Math.abs(read(sim, "m").rpm)).toBeLessThan(1);
    for (const share of [0.95, 1, 1.05, 1.1]) load(share, 0.1);
    load(1.1, 0.2);
    expect(read(sim, "m").slips, "gives way under a tenth more than its sheet's force").toBe(1);
  });

  it.each(of("servo"))("%s does what %s says", (_, __, item) => {
    const own = bought(item);
    const { volts, stallNm, sec60, stallAmps } = item.n;
    const made = (angle: number, more: Set = {}) => W({ b: ["bench", { volts, most: 20 }], u: ["uno", { by: "hand", usb: "yes", d9: "servo", angle }], s: [`own:${own.id}`, { against: 0, ...more }] }, ["b.plus s.p1", "b.minus s.p2 u.gnd", "u.d9 s.p3"], [own]);
    /** Told to go from a quarter of its way to three quarters, after a second to get there. */
    const [low, high] = [45, 135];
    const sent = (more: Set = {}) => { const sim = new Sim(made(low, more)); sim.run(1); const from = read(sim, "s").angle; sim.update(made(high, more)); return { sim, from }; };
    const free = sent();
    const marks: [number, number][] = [];
    for (let k = 1; k <= 600 && marks.length < 2; k += 1) { free.sim.run(1 + k * 0.001); const gone = Math.abs(read(free.sim, "s").angle - free.from); if (gone > (marks.length ? 30 : 5)) marks.push([gone, free.sim.t]); }
    within((marks[1][0] - marks[0][0]) / (marks[1][1] - marks[0][1]), 60 / sec60, "degrees a second");
    const held = sent({ jam: "yes" });
    held.sim.run(1.5);
    within(amps(held.sim, "s"), stallAmps, "amps held still");
    // Nearly all its sheet's force on it, and it still goes. A little more, and it stands and strains.
    const nearly = sent({ against: 0.93 * stallNm });
    nearly.sim.run(3);
    expect(Math.abs(read(nearly.sim, "s").angle - nearly.from)).toBeGreaterThan(10);
    expect(read(nearly.sim, "s")).toMatchObject({ told: 1, stuck: 0, holds: 1 });
    const more = sent({ against: 1.07 * stallNm });
    more.sim.run(2);
    expect(Math.abs(read(more.sim, "s").angle - more.from)).toBeLessThan(1);
    expect(read(more.sim, "s")).toMatchObject({ told: 1, stuck: 1, holds: 0, did: 0 });
    within(read(more.sim, "s").push, stallNm, "N·m it shows, held still");
  });

  /** More that their sheets say, which the library has no place for: a force and the speed it goes at with that on it. */
  const points: Record<string, { source: string; newtons: number; speed: number }> = {
    // Peak power point of the 100:1 gearing: "31N @ 7mm/s".
    "actuonix-l12-50-100-12": { source: "https://static.chipdip.ru/lib/429/DOC039429161.pdf", newtons: 31, speed: 7 },
    // Peak power point of the 63:1 gearing: "30N @ 8mm/s".
    "actuonix-pq12-63-12": { source: "https://static.chipdip.ru/lib/707/DOC022707651.pdf", newtons: 30, speed: 8 },
  };
  // Other pages work out what a screw drive may be loaded with from the numbers of its part, which are kept to four figures.
  it.each(of("screw"))("%s: the force of its sheet comes back from its numbers as it stands in %s", (_, __, item) => {
    const { each, amps, rub, keeps } = bought(item).numbers;
    expect((each * amps - rub) * (keeps / 100)).toBeCloseTo(item.n.pushN, 6);
  });
  // The Motors page counts 8.27/Kv N·m for each amp as the maker counts them: the peak in one wire (docs.odriverobotics.com,
  // hardware/odrive-motors: "all current units are phase amplitude", and 0.055 N·m/A for the D6374 at 150 Kv).
  it.each(of("brushless"))("%s behind its controller turns 8.27/Kv hard for each amp it shows (%s)", async (_, __, item) => {
    const made = fromMotion(easyJob({ ...emptyDesign(item.id, "bought"), bought: fromItem(item) }));
    if ("why" in made) throw new Error(made.why);
    const { circuit } = wireUp(made, "x")!;
    await build(circuit.parts.find((part) => part.kind === "uno")!.code!);
    const motor = circuit.parts.find((part) => part.kind === `own:${made.own.id}`)!;
    const sim = new Sim(circuit, undefined, brainsFor(circuit));
    sim.run(4);
    const { torque, coil } = read(sim, motor.id);
    expect(coil).toBeGreaterThan(0);
    // At the shaft, with what the motor rubs away itself put back.
    const each = (torque + made.own.numbers.rub) / coil;
    expect(each / (8.27 / item.n.kv)).toBeCloseTo(1, 2);
    if (item.id === "odrive-d6374-150kv") expect(each).toBeCloseTo(0.055, 3);
    // And it is the Motors page's own figure: there the most it gives is at the most its maker lets it take, turned into the peak in a wire.
    const mover = boughtMover({ ...fromItem(item), supply: item.n.volts, limit: item.n.maxAmps }) as { most?: (omega: number) => number } | null;
    if (mover?.most && item.n.volts / item.n.ohms > item.n.maxAmps / 0.866) expect((mover.most(0) + made.own.numbers.rub) / made.own.numbers.maxAmps / each).toBeCloseTo(1, 2);
  });
  it.each(of("screw"))("%s does what %s says", (_, __, item) => {
    const own = bought(item);
    const { volts, pushN, speedIdle, speedLoad, ampsLoad, ampsIdle } = item.n;
    const made = (more: Set) => W({ b: ["bench", { volts, most: 60 }], m: [`own:${own.id}`, more] }, ["b.plus m.p1", "b.minus m.p2"], [own]);
    /** Millimetres a second once it is up to speed, and the amps it takes then. */
    const going = (against: number) => { const sim = new Sim(made({ against })); sim.run(0.4); const from = read(sim, "m").way; sim.run(0.6); return { speed: (read(sim, "m").way - from) / 0.2, amps: amps(sim, "m") }; };
    const free = going(0);
    within(free.speed, speedIdle, "mm a second with nothing on it");
    if (ampsIdle) within(free.amps, ampsIdle, "amps with nothing on it");
    const full = going(pushN);
    if (speedLoad) within(full.speed, speedLoad, "mm a second with all its sheet allows on it");
    const point = points[item.id];
    if (point) within(going(point.newtons).speed, point.speed, `mm a second with ${point.newtons} N on it`);
    const held = new Sim(made({ against: 0, jam: "yes" }));
    held.run(1);
    // Held still it pushes no less than it may be loaded with, and where its sheet gives a point between, what the line through that point gives.
    expect(read(held, "m").push).toBeGreaterThanOrEqual(pushN * 0.999);
    if (point) within(read(held, "m").push, (point.newtons * speedIdle) / (speedIdle - point.speed), "N it pushes with, held still");
    // A sheet with one current gives the one for standstill. One with two gives those with nothing on it and with all on it.
    if (ampsLoad && !ampsIdle) within(amps(held, "m"), ampsLoad, "amps held still");
    if (ampsLoad && ampsIdle) within(full.amps, ampsLoad, "amps with all its sheet allows on it");
    // What its sheet allows on it is a limit of its own: all of it is within, a little more is past it.
    const past = (against: number) => runTest(made({ against }), "work").findings.filter((item) => item.id === "limit:m:load" && item.level === "fail").length;
    expect([past(pushN), past(1.07 * pushN)]).toEqual([0, 1]);
  });
});
