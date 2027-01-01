import { describe, expect, it } from "vitest";
import { motionEn as firstEn, motionEs as firstEs } from "../i18n/messages/motion";
import { motionPartsEn, motionPartsEs } from "../i18n/messages/motionParts";
import { better, run } from "./better";
import { differs } from "./differs";
import { cleanDesign, emptyDesign, ENGINE, ENGINE_LIMITS, JOB, JOB_LIMITS, MOTOR, MOTOR_LIMITS } from "./doc";
import { EXAMPLES, REAL } from "./examples";
import { makeSay, showAmount } from "./format";
import { gearKeeps, needOf } from "./job";
import { enginePieces, enginePose } from "./mesh";
import { factsOf, mostTorque, problemOf, running, topSpeed, warm } from "./motor";
import { fromFile, toFile } from "./store";
import { TESTS, type Change, type Design, type EngineDesign, type Job, type MotorDesign, type Msg, type Test } from "./types";

const motionEn = { ...firstEn, ...motionPartsEn };
const motionEs = { ...firstEs, ...motionPartsEs };

const TURN = Math.PI / 30;
const design = (kind: Design["kind"], parts: { motor?: Partial<MotorDesign>; engine?: Partial<EngineDesign>; job?: Partial<Job> } = {}): Design => ({ ...emptyDesign("x", kind), motor: { ...MOTOR, ...parts.motor }, engine: { ...ENGINE, ...parts.engine }, job: { ...JOB, ...parts.job } });
const all = (from: Design, test: Test): Change[] => { const search = better(from, test); for (;;) { const step = search.next(); if (step.done) return step.value; } };

describe("the job", () => {
  it("lifts: 20 kg on a 50 mm drum at 0.15 m/s", () => {
    const need = needOf({ ...JOB, kind: "lift", liftKg: 20, drum: 50, liftSpeed: 0.15, gear: 1 });
    expect(need.torque).toBeCloseTo(20 * 9.81 * 0.025, 6);
    expect(need.watts).toBeCloseTo(20 * 9.81 * 0.15, 6);
  });
  it("drives: 1000 kg up 10 % at 36 km/h takes the climb, the tyres and the air", () => {
    const need = needOf({ ...JOB, kind: "drive", driveKg: 1000, slope: 10, kmh: 36, wheel: 600, front: 2, gear: 1 });
    expect(need.watts).toBeCloseTo((976 + 146.4 + 60) * 10, -2);
  });
  it("trades force for speed in gears, and loses some", () => {
    const [one, ten] = [needOf({ ...JOB, gear: 1 }), needOf({ ...JOB, gear: 10 })];
    expect(ten.rpm).toBeCloseTo(one.rpm * 10, 6);
    expect(ten.torque).toBeCloseTo(one.torque / 10 / gearKeeps(10), 9);
  });
});

describe("the motor", () => {
  const facts = factsOf(MOTOR);
  it("spends exactly what goes into work, drag and heat", () => {
    const omega = 1500 * TURN;
    const now = running(MOTOR, facts, 0.2, omega, 60);
    expect(now.takes).toBeCloseTo(0.2 * omega + now.copper + now.other, 9);
    // Volts times current in three phases, half of the top of the wave times top of the wave: the same power again.
    expect(1.5 * now.volts * now.amps).toBeCloseTo(now.takes, 6);
  });
  it("runs out of volts at its top speed", () => {
    const top = topSpeed(MOTOR, facts);
    expect(mostTorque(MOTOR, facts, top * TURN)).toBeLessThan(1e-3);
    expect(top * TURN * facts.ke).toBeLessThan(24 / Math.sqrt(3));
  });
  it("warms the way a lump of copper does", () => {
    // With so little time nothing is lost to the air: degrees are energy over heat capacity.
    const amps = 5;
    const quick = warm(MOTOR, facts, 0, 0, 0.5, () => amps);
    expect(quick.at - 25).toBeCloseTo((1.5 * amps ** 2 * facts.ohms * 0.5) / facts.heat, 1);
    // After hours the loss and the cooling are equal.
    const long = warm(MOTOR, facts, 0, 0, 40 * 3600, (ohms) => Math.sqrt(10 / (1.5 * ohms)));
    expect(long.at - 25).toBeCloseTo(10 / facts.loses, 0);
  });
  it("has the same strength whatever the wire, when the same room is filled with copper", () => {
    const thin = factsOf({ ...MOTOR, turns: 160, wire: 0.3, strands: 1 });
    const strength = (one: typeof facts) => one.ke / Math.sqrt(one.ohms);
    expect(strength(thin) / strength(facts)).toBeCloseTo(1, 1);
  });
  it.each<[string, Partial<MotorDesign>]>([
    ["hole", { hole: 89 }], ["magnetHole", { magnetHole: 83 }], ["count", { count: 8 }], ["match", { count: 9, poles: 18 }], ["discs", { poles: 24 }], ["blocks", { magnet: "block", cover: 1, magnetHole: 20 }], ["wire", { turns: 400 }], ["track", { coils: "board", hole: 60, track: 9 }],
  ])("says when it cannot be made: %s", (why, motor) => expect(problemOf({ ...MOTOR, ...motor })).toBe(`motion.cannot.${why}`));
  it("saves a jammed motor with a limit on the current", () => {
    const free = run(design("motor"), "jam");
    expect(free.verdict).toBe("fail");
    const limit = (free.findings.find((item) => item.id === "limit")!.text.vars!.n as { n: number }).n;
    expect(run(design("motor", { motor: { limit } }), "jam").verdict).toBe("pass");
  });
});

describe("engines that exist", () => {
  it("are not called broken for running as they do", () => {
    // Bore, stroke, cylinders, squeeze, boost and cooling as published, at full power.
    const real: [Partial<EngineDesign>, number, number][] = [
      [{ bore: 39, stroke: 30, squeeze: 8, breathing: "small", bestAt: 5500 }, 7000, 1000],
      [{ bore: 68, stroke: 45, squeeze: 9, bestAt: 2500 }, 3600, 3600],
      [{ bore: 88, stroke: 64, squeeze: 8.2, bestAt: 2500 }, 3600, 8700],
      [{ bore: 72, stroke: 85.8, squeeze: 9.5, breathing: "good", bestAt: 4000 }, 6100, 14870],
      [{ bore: 43, stroke: 34.5, squeeze: 9, strokes: 2, breathing: "small", bestAt: 7800 }, 10200, 3000],
      [{ bore: 67, stroke: 42.5, cylinders: 4, squeeze: 13.1, valves: 4, breathing: "tuned", variable: true, bestAt: 10500, cooling: "water" }, 14500, 87100],
      [{ bore: 80.5, stroke: 88.3, cylinders: 4, squeeze: 10, valves: 4, breathing: "good", variable: true, bestAt: 4400, cooling: "water" }, 6000, 98000],
      [{ bore: 82.5, stroke: 92.8, cylinders: 5, squeeze: 10, valves: 4, breathing: "good", variable: true, bestAt: 3900, boost: 1.5, cooling: "water" }, 6300, 294000],
      [{ bore: 83, stroke: 91.4, cylinders: 6, squeeze: 16, valves: 4, fuel: "diesel", breathing: "good", bestAt: 2100, boost: 2.2, cooling: "water" }, 4200, 230000],
    ];
    for (const [engine, rpm, watts] of real) {
      const report = run(design("engine", { engine: { ...engine, wall: (engine.bore ?? 60) / 6, block: "iron", rod: (engine.bore ?? 60) * 0.28, rodOf: "steel" }, job: { torque: (watts * 0.8) / (rpm * TURN), rpm, gear: 1 } }), "job");
      expect(report.findings.filter((item) => item.level === "fail"), JSON.stringify(engine)).toEqual([]);
    }
  });
  it("moves the piston the way a crank does", () => {
    const shape = enginePieces(ENGINE);
    const piston = shape.pieces.find((piece) => piece.moves === "piston")!;
    const at = (angle: number) => enginePose(piece(), shape, angle).t[2];
    const piece = () => piston;
    expect(at(0) - at(Math.PI)).toBeCloseTo(ENGINE.stroke, 6);
    expect(at(0)).toBeCloseTo(shape.throws + shape.rod, 6);
    // The rod's far end sits on the pin in the piston at every angle.
    for (const kind of [ENGINE, { ...ENGINE, cylinders: 3 }]) {
      const form = enginePieces(kind);
      for (const rod of form.pieces.filter((one) => one.moves === "rod")) for (const angle of [0.3, 1.9, 4]) {
        const { r, t } = enginePose(rod, form, angle);
        const mate = form.pieces.find((one) => one.id === rod.id.replace("rod", "piston"))!;
        expect(r[2][2] * form.rod + t[2]).toBeCloseTo(enginePose(mate, form, angle).t[2], 6);
      }
    }
  });
});

describe("saving", () => {
  it("comes back the same from a file, and refuses others", () => {
    const one = design("engine");
    expect(fromFile(toFile(one))).toEqual(one);
    for (const text of ["", "{}", "[]", '{"app":"element-lab-motion","design":{"kind":"boat"}}']) expect(fromFile(text)).toBeNull();
  });
  it("makes anything safe to run", () => {
    const wild = cleanDesign({ kind: "motor", name: 5, motor: { out: 1e9, turns: 2.6, count: -4, grade: "gold", steel: "yes", cooling: "water" }, engine: { cylinders: NaN, cooling: "fan" }, job: null })!;
    expect(wild.motor).toMatchObject({ out: 2000, turns: 3, count: 3, grade: "N42", steel: true, cooling: "open" });
    expect(wild.engine).toMatchObject({ cylinders: 1, cooling: "air" });
    for (const test of TESTS) expect(run(wild, test).headline.key).toBeTruthy();
  });
});

describe("words", () => {
  const books = [motionEn, motionEs] as Record<string, string>[];
  const missing = new Set<string>();
  const speak = (book: Record<string, string>) => (key: string, vars: Record<string, string | number> = {}) => {
    if (book[key] === undefined) missing.add(key);
    const text = (book[key] ?? key).replace(/\{(\w+)\}/g, (gap, name) => (vars[name] === undefined ? gap : String(vars[name])));
    if (/\{\w+\}|NaN|undefined|Infinity/.test(text)) missing.add(`${key}: ${text}`);
    return text;
  };
  const read = (message: Msg) => books.forEach((book) => makeSay(speak(book), "en-US")(message));
  const has = (key: string) => { for (const book of books) if (!book[key]) missing.add(key); };
  it("fills every gap in everything the tests can say", { timeout: 120_000 }, () => {
    const motors: Partial<MotorDesign>[] = [{}, { volts: 3 }, { volts: 300 }, { limit: 0.2 }, { limit: 3 }, { hole: 89 }, { poles: 24 }, { coils: "board", copper: 105, space: 0.1 }, { sides: 1, steel: false, grade: "ferrite" }, { cooling: "fan", gap: 6 }];
    const engines: Partial<EngineDesign>[] = [{}, { squeeze: 20 }, { squeeze: 14.5 }, { fuel: "diesel", squeeze: 12 }, { fuel: "diesel", squeeze: 18, boost: 1 }, { fuel: "glow", strokes: 2 }, { strokes: 2, breathing: "tuned" }, { rod: 60 }, { rod: 4, wall: 1 }, { fuel: "diesel", strokes: 2 }, { bestAt: 12000 }];
    const jobs: Partial<Job>[] = [{}, { torque: 5 }, { torque: 0.8, minutes: 300 }, { rpm: 90 }, { rpm: 40000 }, { kind: "drive", slope: 12, minutes: 0.5 }];
    for (const job of jobs) for (const test of TESTS) for (const from of [...motors.map((motor) => design("motor", { motor, job })), ...engines.map((engine) => design("engine", { engine, job }))]) {
      const report = run(from, test);
      for (const message of [report.headline, ...report.findings.map((item) => item.text), ...report.notes, ...report.numbers.flatMap((item) => [item.label, item.value])]) read(message);
    }
    for (const from of [design("motor", { job: { torque: 2 } }), design("motor", { motor: { coils: "board", magnet: "arc", volts: 6, limit: 1, sides: 1, steel: false }, job: { torque: 0.4 } }), design("engine", { job: { torque: 30, rpm: 3000 } })]) for (const change of all(from, "job")) { read(change.text); if (change.many) expect(differs(from, change.design, (key) => (key in motionEn ? (motionEn as Record<string, string>)[key] : key), "en-US").length).toBeGreaterThan(0); }
    expect([...missing]).toEqual([]);
  });
  it("names every setting, choice, change and example", () => {
    for (const key of Object.keys(MOTOR_LIMITS)) has(`motion.m.${key}`);
    for (const key of Object.keys(ENGINE_LIMITS)) has(`motion.e.${key}`);
    for (const key of Object.keys(JOB_LIMITS)) has(`motion.job.${key}`);
    for (const { id } of EXAMPLES) { has(`motion.example.${id}`); has(`motion.example.${id}.copy`); }
    for (const { id } of REAL) has(`motion.real.${id}`);
    for (const id of ["sides", "steel", "grade", "cooler", "gap", "thick", "wind", "windStrands", "tall", "strands", "copper", "layers", "fewLayers", "track", "size", "volts", "limit", "limitTo", "gear", "fan", "metal", "bestAt", "bore", "cylinders", "breathing.simple", "breathing.good", "breathing.tuned", "valves", "boost", "squeeze", "stroke", "wall", "rod", "rodOf", "water", "together"]) has(`motion.better.${id}`);
    for (const id of ["limit", "volts", "start", "heat", "magnets", "flies", "wall", "rod", "piston", "knock", "cold", "cool", "force", "slow"]) has(`motion.why.${id}`);
    expect([...missing]).toEqual([]);
    expect(Object.keys(motionEs)).toEqual(Object.keys(motionEn));
  });
  it("writes amounts the way people do", () => {
    expect([[0.012, "N·m"], [1500, "g"], [0.5, "h"], [36000, "W"], [0.02, "L/h"], [3000, "rpm"]].map(([n, u]) => showAmount({ n: n as number, u: u as string }, "en-US").replace("\u00a0", " "))).toEqual(["12 mN·m", "1.5 kg", "30 min", "36 kW", "20 mL/h", "3,000 rpm"]);
  });
});

describe("a motor that would fly apart before its best speed", () => {
  it("only claims the power it can reach", () => {
    const from = design("motor", { motor: { volts: 48, turns: 4 } });
    const flies = factsOf(from.motor).flies;
    expect(topSpeed(from.motor, factsOf(from.motor))).toBeGreaterThan(flies);
    const report = run(from, "most");
    // Flat out it breaks, so the test fails and its headline says where and why. It used to lead with the power, as "warn", beside this failure.
    expect(report.verdict).toBe("fail");
    expect(report.headline.key).toBe("motion.head.breaks");
    expect((report.headline.vars as Record<string, { n: number }>).rpm.n).toBeCloseTo(flies, 6);
    expect(report.findings.find((item) => item.id === "flies")?.level).toBe("fail");
    // The power it is told to give is what it reaches below that speed.
    const under = report.numbers.find((item) => item.label.key === "motion.num.mostUnder")!;
    const [rpm, watts] = [(under.label.vars as Record<string, { n: number }>).rpm, (under.value.vars as Record<string, { n: number }>).n];
    expect(rpm.n).toBeLessThanOrEqual(flies);
    expect(watts.n).toBeCloseTo(mostTorque(from.motor, factsOf(from.motor), rpm.n * TURN) * rpm.n * TURN, 3);
  });
});
