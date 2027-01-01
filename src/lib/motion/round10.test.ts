import { describe, expect, it } from "vitest";
import { run } from "./better";
import { sheetSlip, TORQUE_UNITS } from "./agrees";
import { blank, boughtTurner, cleanBought, fromItem, type Family } from "./bought";
import { LIBRARY } from "./library";
import { ROUND as ROUND_MOTOR } from "./doc";
import { slotOf, TIGHT } from "./round";
import { woundRound } from "./size";
import { en } from "../i18n/en";
import { es } from "../i18n/es";
import { emptyDesign, MOTOR, MOTOR_LIMITS } from "./doc";
import { edgeOf, fieldAt, type Ring, viewOf } from "./field";
import { factsOf, finerOffer, finest, finestMaker, fitTracks, GRADES, pullAsks } from "./motor";
import { STEP_OFF, stepSheet } from "./step";
import { pullFinding } from "./tryMotor";
import type { Design, MotorDesign, Test } from "./types";

const MU0 = 4e-7 * Math.PI;
const disc = (across: number, thick: number, br: number): Ring => ({ magnet: { shape: "disc", across, at: 0 }, poles: 1, br, thick, face: 0, towards: 1, steel: false });
/** Textbook: field on the axis of a disc magnet, z above its face. */
const onAxis = (r: number, t: number, br: number, z: number) => (br / 2) * ((z + t) / Math.hypot(z + t, r) - z / Math.hypot(z, r));
const flat = (patch: Partial<MotorDesign>, test: Test = "most", job: Partial<Design["job"]> = {}) => {
  const design = emptyDesign("x", "motor");
  return run({ ...design, motor: { ...MOTOR, ...patch }, job: { ...design.job, kind: "spin", gear: 1, torque: 0.3, rpm: 600, minutes: 30, ...job } }, test);
};
/** The reviewer's motor of the owner's size: 11 mm across, six layers of 0.1 mm tracks, on one lithium cell. */
const TINY: Partial<MotorDesign> = { coils: "board", out: 11, hole: 3, count: 6, poles: 8, magnet: "arc", magnetOut: 10.5, magnetHole: 3.5, thick: 1, sides: 1, steel: true, gap: 0.3, layers: 6, track: 0.1, space: 0.1, copper: 35, board: 0.8, volts: 3.7, turns: 40, grade: "N52" };
/** A board motor of any size, in the proportions of the one above. */
const sized = (out: number, layers: number, grade: MotorDesign["grade"], sides: 1 | 2): MotorDesign => ({
  ...MOTOR, coils: "board", out, hole: Math.round(out * 30) / 100, count: 6, poles: 8, magnet: "arc", magnetOut: out * 0.95, magnetHole: out * 0.35, thick: Math.max(1, out / 18), sides, steel: true,
  layers, track: Math.max(0.1, out / 400), space: Math.max(0.1, out / 400), copper: 35, board: Math.max(0.4, 0.2 * layers), volts: 12, grade,
});
const faceOf = (motor: MotorDesign) => (motor.magnet === "disc" ? (Math.PI / 4) * ((motor.magnetOut - motor.magnetHole) / 2000) ** 2 * motor.poles : (Math.PI * motor.cover * ((motor.magnetOut / 2000) ** 2 - (motor.magnetHole / 2000) ** 2)));

describe("M10-1: the field right next to a magnet", () => {
  it("a magnet's end fills half the view from a place right on it, and the textbook's share from above its middle", () => {
    const edge = edgeOf({ shape: "disc", across: 0.016, at: 0 });
    expect(viewOf(edge, 0, 0, 1e-7) / (2 * Math.PI)).toBeCloseTo(1, 3);
    for (const h of [0.00005, 0.0002, 0.001, 0.008, 0.05]) expect(viewOf(edge, 0, 0, h) / (2 * Math.PI * (1 - h / Math.hypot(h, 0.008)))).toBeCloseTo(1, 2);
    // Beside the magnet there is next to nothing of it to see.
    // Area x height / distance³ from afar: 2.0e-4 m² x 5e-5 m / (0.02 m)³ = 0.0013.
    expect(viewOf(edge, 0.02, 0, 0.00005) / 0.0013).toBeCloseTo(1, 0);
  });
  it("is what the textbook says over a disc magnet from 0.02 mm above it, and never more than half its strength", () => {
    // Before: 0.05 mm over a 16 mm disc of 1.3 T the sum of points gave 12 T. The textbook gives 0.34 T (5 mm thick), and Br/2 = 0.65 T at most.
    for (const [across, thick] of [[0.003, 0.001], [0.016, 0.005], [0.2, 0.03]]) for (const z of [0.00002, 0.00005, 0.0001, 0.0002, 0.0005]) {
      const field = fieldAt([disc(across, thick, 1.3)], 0, 0, z);
      expect(field / onAxis(across / 2, thick, 1.3, z)).toBeCloseTo(1, 2);
      expect(field).toBeLessThan(0.65);
    }
    // Anywhere over the face, not only its middle: the old sum was at its worst right over the middle of one of its pieces.
    for (let k = 0; k < 40; k += 1) expect(Math.abs(fieldAt([disc(0.016, 0.005, 1.3)], 0.0079 * Math.cos(k), 0.0079 * Math.sin(k * 1.7), 0.00005))).toBeLessThan(0.65);
  });
  it("the default motor on a board: 1.08 T at most and 0.88 kN of pull with 0.1 mm of air, where it said 3.84 T and 8.5 kN", () => {
    const motor: MotorDesign = { ...MOTOR, coils: "board", gap: 0.1 };
    const facts = factsOf(motor);
    // Two flat sheets of magnet 5 mm thick on steel, 1.8 mm apart: Br x 10 / 11.8 = 1.10 T between them. Twelve 16 mm discs see less.
    const sheet = (1.3 * 10) / 11.8;
    expect(facts.peak).toBeLessThan(sheet);
    expect(facts.peak).toBeGreaterThan(0.85 * sheet);
    expect(facts.tesla).toBeLessThan(facts.peak);
    // B² A / 2 µ0 on twelve discs of 16 mm with that field: 1.16 kN. Nothing can pull harder; discs with room between them pull with 0.6 to 0.9 of it.
    const most = (sheet ** 2 / (2 * MU0)) * 12 * (Math.PI / 4) * 0.016 ** 2;
    expect(most).toBeCloseTo(1164, -1);
    expect(facts.pull).toBeLessThan(most);
    expect(facts.pull).toBeGreaterThan(0.6 * most);
  });
  it("less air no longer costs speed: with 0.05 mm the default board motor turns as fast as with 0.5 mm, within a tenth (it said 559 against 706 rpm)", () => {
    const top = (gap: number) => { const facts = factsOf({ ...MOTOR, coils: "board", gap }); return { ke: facts.ke, eddy: facts.eddy }; };
    const [near, far] = [top(0.05), top(0.5)];
    // The copper is in at most (1.10 / 0.99)² more swing of field: a quarter more drag from it, not 150 times.
    expect(near.eddy / far.eddy).toBeLessThan(1.5);
    expect(near.eddy / far.eddy).toBeGreaterThan(1);
    expect(near.ke / far.ke).toBeGreaterThan(1);
    expect(near.ke / far.ke).toBeLessThan(1.2);
  });
  it("the motor of the owner's size reads the same force and current as before, and a field a magnet can give", () => {
    const facts = factsOf({ ...MOTOR, ...TINY, gap: 0.05 } as MotorDesign);
    // One sheet of N52 1 mm thick on steel, seen from the middle of a 0.8 mm board 0.05 mm away: 1.45 x 2 / (2 + 2 x 0.45) = 1.0 T for an endless sheet.
    expect(facts.peak).toBeLessThan(1.0);
    expect(facts.peak).toBeGreaterThan(0.5);
    expect(facts.tesla).toBeLessThan(facts.peak);
    // The force for each amp was right before (it never used the largest field), and stays: 5.66e-4 before, 5.69e-4 now.
    expect(facts.ke * 1e4).toBeCloseTo(5.69, 1);
    const report = flat({ ...TINY, gap: 0.05 }, "most", { torque: 0.0002, rpm: 3000 });
    expect(report.verdict).not.toBe("fail");
  });
  it("for every size, number of layers, air gap and magnet: no field above the magnet's own, no pull above B² A / 2 µ0, and force for each amp that grows smoothly as the air shrinks", () => {
    let seen = 0;
    const gaps = [2, 1, 0.5, 0.2, 0.1, MOTOR_LIMITS.gap![0]];
    for (const out of [8, 11, 40, 90, 200]) for (const sides of [1, 2] as const) for (const [layers, grade] of [[1, "N35"], [8, "N52"], ...(out === 90 || out === 11 ? [[4, "N42"] as const] : [])] as const) {
      const br = GRADES[grade].br;
      let before = 0;
      for (const gap of gaps) {
        const motor = { ...sized(out, layers, grade, sides), gap };
        const facts = factsOf(motor);
        if (facts.problem) continue;
        seen += 1;
        const what = `${out} mm, ${layers} layers, ${grade}, ${sides} sides, ${gap} mm of air`;
        expect(facts.peak, what).toBeLessThanOrEqual(br);
        expect(facts.tesla, what).toBeLessThanOrEqual(facts.peak);
        expect(facts.tesla, what).toBeGreaterThan(0);
        expect(facts.pull, what).toBeLessThanOrEqual((br ** 2 / (2 * MU0)) * faceOf(motor));
        expect(Number.isFinite(facts.eddy) && facts.eddy >= 0, what).toBe(true);
        // Less air, more force for each amp: never less than before by more than 2 %. And no jump in the last tenths of a millimetre,
        // where the old sum fell 8 % and then rose: half as much again at most for 0.1 mm less air, even on poles 2 mm apart.
        if (before > 0) { expect(facts.ke / before, what).toBeGreaterThan(0.98); if (gap <= 0.1) expect(facts.ke / before, what).toBeLessThan(1.5); }
        before = facts.ke;
      }
    }
    expect(seen).toBeGreaterThan(100);
  }, 240_000);
});

describe("M10-1: the pull between two rings of magnets is judged", () => {
  it("the default motor: 190 N is more than hands hold, and its bearings and plates carry it", () => {
    const motor = { ...MOTOR };
    const facts = factsOf(motor);
    const asks = pullAsks(motor, facts.pull);
    // A 17 mm shaft: a 6003 bearing stands 3.25 kN still (its catalogue figure), a quarter of it along the shaft: 812 N.
    expect(asks.bearing).toBeCloseTo(812.5, 0);
    // F L³ / 3 E I for 190 N at 17 mm from the hub on steel 3.7 mm thick: 0.002 mm.
    expect(asks.sag).toBeLessThan(0.01);
    const [found] = pullFinding(motor, facts);
    expect(found.level).toBe("ok");
    expect(found.text.key).toBe("motion.find.pullHands");
  });
  it("a motor of 11 mm with magnets on both sides pulls with 12 N, more than the bearings of a 1.5 mm shaft carry: it is told so", () => {
    const report = flat({ ...TINY, sides: 2, gap: 0.05 }, "most", { torque: 0.0002, rpm: 3000 });
    const found = report.findings.find((item) => item.id === "pull")!;
    expect(found.level).toBe("warn");
    expect(found.text.key).toBe("motion.find.pullBearing");
    // A 623 (3 mm) stands 180 N still; half the bore, a quarter of that: 45 N, and a quarter of it along the shaft is 11 N.
    // (A 681X of 1.5 mm stands about 28 N by its makers, so 7 N: the same size of answer.)
    expect(pullAsks({ ...MOTOR, ...TINY } as MotorDesign, 10).bearing).toBeCloseTo(11.25, 1);
    // A caution, not what decides the job.
    expect(report.verdict).toBe("pass");
  });
  it("a wide ring of many poles on thin plates bends into the coils: that fails, and says what to change", () => {
    // 48 poles on 390 mm: plates 390 π / 48 / 6 = 4.3 mm thick, held at a 40 mm hole, pulled at 172 mm from the middle.
    const motor: MotorDesign = { ...MOTOR, magnet: "arc", out: 400, hole: 40, magnetOut: 390, magnetHole: 300, poles: 48, count: 36, thick: 10, gap: 1, tall: 8, turns: 30, wire: 1 };
    const facts = factsOf(motor);
    expect(facts.problem).toBeNull();
    const asks = pullAsks(motor, facts.pull);
    const hand = (4 * facts.pull * 0.1525 ** 3) / (Math.PI * 200e9 * 0.1925 * 0.004254 ** 3) * 1000;
    expect(asks.sag / hand).toBeCloseTo(1, 1);
    expect(asks.sag).toBeGreaterThan(1);
    const report = flat(motor, "most", { torque: 5, rpm: 200 });
    const found = report.findings.find((item) => item.id === "pull")!;
    expect(found.level).toBe("fail");
    expect(found.text.key).toBe("motion.find.pullBends");
    expect(report.verdict).toBe("fail");
  });
});

const TURN = Math.PI / 30;
const G = 9.80665e-5;
type Curve = [name: string, n: Record<string, number>, volts: number, points: [rpm: number, newtonMetres: number][]];
const BASE = { stepDeg: 1.8, gear: 1, grams: 0 };
/**
 * Force at speed, read from the makers' curves (omc-stepperonline.com/download/<name>_Torque_Curve.pdf) by the reviewer of round 10.
 * How each was driven is printed on its curve: the first six and the 11HS12 and 17HS13 by a driver set in amps RMS (2.84, 2.69, 6,
 * 0.67 and 0.35 A), the others at half steps with the sheet's current (the 8HS11 with 0.18 A).
 */
const CURVES: Curve[] = [
  ["23HS22-2804S 24V", { ...BASE, amps: 2.8, ohms: 0.9, mH: 2.5, holdNm: 1.26 }, 24, [[75, 0.88], [225, 0.82], [300, 0.82], [375, 0.78], [450, 0.72], [600, 0.6], [750, 0.46], [900, 0.36], [1050, 0.26], [1200, 0.18], [1350, 0.14]]],
  ["23HS22-2804S 36V", { ...BASE, amps: 2.8, ohms: 0.9, mH: 2.5, holdNm: 1.26 }, 36, [[75, 0.88], [225, 0.82], [300, 0.82], [375, 0.86], [450, 0.84], [600, 0.82], [750, 0.7], [900, 0.52], [1050, 0.4], [1200, 0.24], [1350, 0.2]]],
  ["23HS30-2804S 36V", { ...BASE, amps: 2.8, ohms: 1.13, mH: 4.8, holdNm: 1.9 }, 36, [[90, 1.84], [210, 1.8], [300, 1.44], [390, 1.28], [510, 1], [600, 0.88], [690, 0.76], [810, 0.66], [990, 0.46], [1110, 0.38], [1200, 0.32], [1290, 0.26], [1410, 0.18], [1500, 0.12]]],
  ["23HS30-2804S 48V", { ...BASE, amps: 2.8, ohms: 1.13, mH: 4.8, holdNm: 1.9 }, 48, [[90, 1.84], [210, 1.8], [300, 1.76], [390, 1.56], [510, 1.28], [600, 1.12], [690, 1], [810, 0.88], [990, 0.6], [1110, 0.5], [1200, 0.4], [1290, 0.32], [1410, 0.22], [1500, 0.18]]],
  ["34HS31-6004S 48V", { ...BASE, amps: 6, ohms: 0.42, mH: 3.5, holdNm: 4.8 }, 48, [[30, 3.98], [90, 3.88], [150, 3.69], [210, 3.59], [240, 3.4], [300, 3.01], [360, 2.62], [420, 2.33], [510, 1.94], [600, 1.65], [690, 1.46], [810, 1.25], [900, 1.13]]],
  ["34HS31-6004S 60V", { ...BASE, amps: 6, ohms: 0.42, mH: 3.5, holdNm: 4.8 }, 60, [[30, 4.08], [150, 3.69], [240, 3.59], [300, 3.1], [360, 3.01], [420, 2.62], [510, 2.33], [600, 2.05], [690, 1.85], [810, 1.62], [900, 1.5], [990, 1.4], [1200, 1.22]]],
  ["14HS13-0804S 12V", { ...BASE, amps: 0.8, ohms: 6.8, mH: 10, holdNm: 0.18 }, 12, [[60, 1300 * G], [90, 1350 * G], [120, 1350 * G], [150, 1250 * G], [180, 1150 * G], [225, 1000 * G], [270, 800 * G], [300, 750 * G], [360, 600 * G], [420, 500 * G]]],
  ["14HS13-0804S 24V", { ...BASE, amps: 0.8, ohms: 6.8, mH: 10, holdNm: 0.18 }, 24, [[60, 1200 * G], [90, 1400 * G], [150, 1550 * G], [225, 1500 * G], [300, 1450 * G], [360, 1400 * G], [420, 1300 * G]]],
  ["11HS12-0674S 24V", { ...BASE, amps: 0.67, ohms: 5.6, mH: 4.2, holdNm: 0.07 }, 24, [[60, 0.06], [90, 0.065], [180, 0.065], [300, 0.06], [450, 0.06], [600, 0.06], [750, 0.055]]],
  ["17HS19-2004S1 24V", { ...BASE, amps: 2, ohms: 1.4, mH: 3, holdNm: 0.59 }, 24, [[90, 0.43], [150, 0.42], [300, 0.42], [375, 0.4], [450, 0.39], [600, 0.33], [750, 0.23]]],
  ["23HS45-4204S 36V", { ...BASE, amps: 4.2, ohms: 0.88, mH: 3.8, holdNm: 3 }, 36, [[60, 2.5], [120, 2.38], [180, 2.24], [270, 2.11], [300, 2.07], [360, 1.97], [420, 1.84]]],
  ["17HS13-0404S 24V", { ...BASE, amps: 0.4, ohms: 30, mH: 37, holdNm: 0.26 }, 24, [[30, 0.25], [60, 0.23], [120, 0.22], [210, 0.16], [300, 0.124], [420, 0.092], [540, 0.07], [660, 0.058], [780, 0.044], [900, 0.04], [1110, 0.026], [1320, 0.026]]],
  ["8HS11-0204S 24V", { ...BASE, amps: 0.2, ohms: 24, mH: 8, holdNm: 0.014 }, 24, [[15, 0.009], [30, 0.0087], [45, 0.0083], [60, 0.0079], [75, 0.0072], [90, 0.0066], [105, 0.0055], [120, 0.0043], [135, 0.0035], [150, 0.0029], [180, 0.0021], [210, 0.0019]]],
];
const curve = (name: string) => { const [, n, supply, points] = CURVES.find((one) => one[0] === name)!; return { turner: boughtTurner(cleanBought({ family: "step", n, supply }))!, points }; };
const outside = (name: string) => { const { turner, points } = curve(name); return points.filter(([rpm, maker]) => { const [low, high] = turner.spread!(rpm * TURN); return maker < low * 0.999 || maker > high * 1.001; }).map(([rpm]) => rpm); };

describe("M10-2: a stepper's force at speed against thirteen more of its makers' curves", () => {
  it("the maker's own figure lies inside the range shown at 132 of 138 speeds, where 51 lay outside (129 before round 11)", () => {
    const missed = CURVES.map(([name]) => [name, outside(name)] as const).filter(([, list]) => list.length > 0);
    // What is left: the end of one curve whose maker has force at twice the speed the sums give (17HS13-0404S, 30 Ω and 37 mH on 24 V),
    // and the bend of one at half its supply, where this reads 1.4 times its maker's (14HS13-0804S at 12 V). Since round 11 the range
    // takes in coils a fifth slower or quicker than their sheet, as sheets allow: three speeds that lay outside are inside now.
    expect(Object.fromEntries(missed)).toEqual({ "14HS13-0804S 12V": [270], "17HS13-0404S 24V": [660, 780, 900, 1110, 1320] });
  });
  it("23HS30-2804S at 48 V turns to 1,500 rpm as its maker's does (it stopped at 1,310), and 34HS31-6004S at 60 V to 1,200 (it stopped at 1,117)", () => {
    expect(curve("23HS30-2804S 48V").turner.top).toBeGreaterThan(1500);
    expect(curve("34HS31-6004S 60V").turner.top).toBeGreaterThan(1200);
    // Maker: 0.50 N·m at 1,110 rpm with its driver at 2.69 A RMS. With the sheet's 2.8 A as the most the driver gives, 0.34: seven tenths.
    const at = curve("23HS30-2804S 48V").turner.most(1110 * TURN);
    expect(at / 0.5).toBeGreaterThan(0.6);
    expect(at / 0.5).toBeLessThan(1.1);
    expect(outside("23HS30-2804S 48V")).toEqual([]);
    expect(outside("23HS30-2804S 36V")).toEqual([]);
    expect(outside("34HS31-6004S 60V")).toEqual([]);
  });
  it("at low speed the range reaches the force a driver set in RMS gives: 1.84 N·m of the 23HS30's 1.9 at 90 rpm, where the sum has 1.32", () => {
    const { turner } = curve("23HS30-2804S 36V");
    const [low, high] = turner.spread!(90 * TURN);
    expect(turner.most(90 * TURN)).toBeCloseTo(1.32, 1);
    expect(high).toBeGreaterThan(1.84);
    expect(low).toBeLessThan(1.32);
    expect(turner.notes.some((note) => note.key === "motion.note.stepDriver")).toBe(true);
  });
  it("curves taken at half steps with the sheet's current, which is how the sums drive it, are met within a fifth up to 600 rpm", () => {
    for (const name of ["17HS19-2004S1 24V", "23HS45-4204S 36V", "14HS13-0804S 24V"]) {
      const { turner, points } = curve(name);
      for (const [rpm, maker] of points) if (rpm <= 600) expect(Math.abs(turner.most(rpm * TURN) / maker - 1), `${name} at ${rpm} rpm`).toBeLessThan(0.2);
    }
  });
  it("the smallest: the range of a 20 mm motor reaches down to the 1.9 mN·m its maker has at 210 rpm, where it showed 9.6 to 9.9, and says why", () => {
    const { turner } = curve("8HS11-0204S 24V");
    expect(outside("8HS11-0204S 24V")).toEqual([]);
    const [low, high] = turner.spread!(210 * TURN);
    expect(low).toBeLessThan(0.0019);
    expect(high).toBeGreaterThan(0.0095);
    expect(turner.notes.some((note) => note.key === "motion.note.stepSmall")).toBe(true);
    // A 28 mm one and larger are as steady as the sums: nothing is widened for them.
    expect(curve("11HS12-0674S 24V").turner.notes.some((note) => note.key === "motion.note.stepSmall")).toBe(false);
  });
});

describe("M10-3: a stepper you make, against twelve more sheets", () => {
  // Frame x length in mm, amps, ohms of one coil, holding force in N·m, from omc-stepperonline.com/download/<name>.pdf.
  const SHEETS: [string, number, number, number, number, number][] = [
    ["8HS11-0204S", 20.3, 27.3, 0.2, 24, 0.014], ["8HS15-0604S", 20.3, 39.3, 0.6, 11, 0.04], ["14HS13-0804S", 35.2, 34.8, 0.8, 6.8, 0.18], ["14HS20-1504S", 35.2, 52, 1.5, 2.8, 0.4],
    ["17HS13-0404S", 42.3, 34, 0.4, 30, 0.26], ["17HS24-2104S", 42.3, 60, 2.1, 1.6, 0.65], ["23HS16-0884S", 57, 42, 0.88, 7.5, 0.6], ["23HS30-2804S", 57.3, 76.5, 2.8, 1.13, 1.9],
    ["24HS34-3008D, coils side by side", 60, 88, 4.2, 0.65, 3.1], ["34HS31-6004S", 86, 80, 6, 0.42, 4.8], ["34HS59-6004S", 86, 151.5, 6, 0.7, 12], ["42HS59-6004S", 110, 150, 7, 0.75, 22],
  ];
  it("each lies inside the range the page shows, 35 % either way: the widest frames read 1.5 times their sheet at most, where they read 1.8", () => {
    expect(STEP_OFF).toBe(0.35);
    for (const [name, frame, long, amps, ohms, sheet] of SHEETS) {
      const made = stepSheet({ frame, long, steps: 200, ohms, amps, volts: 48, cooling: "open" });
      expect(made.off).toBe(STEP_OFF);
      expect(made.holdNm * (1 - made.off), `${name}: ${made.holdNm} against ${sheet}`).toBeLessThanOrEqual(sheet);
      expect(made.holdNm * (1 + made.off), `${name}: ${made.holdNm} against ${sheet}`).toBeGreaterThanOrEqual(sheet);
    }
    const wide = (frame: number, long: number, amps: number, ohms: number) => stepSheet({ frame, long, steps: 200, ohms, amps, volts: 48, cooling: "open" }).holdNm;
    // 34HS31-6004S read 8.6 N·m against its sheet's 4.8, 42HS59-6004S 40 against 22, 23HS16-0884S 1.05 against 0.60.
    expect(wide(86, 80, 6, 0.42) / 4.8).toBeCloseTo(1.48, 1);
    expect(wide(110, 150, 7, 0.75) / 22).toBeCloseTo(1.51, 1);
    expect(wide(57, 42, 0.88, 7.5) / 0.6).toBeCloseTo(1.51, 1);
  });
});

const KG = 0.0980665;
const sheet = (family: Family, n: Record<string, number>) => cleanBought({ family, n });
const tried = (family: Family, n: Record<string, number>, test: Test = "most", job: Partial<Design["job"]> = {}) => {
  const design = emptyDesign("x", "bought");
  return run({ ...design, bought: sheet(family, n), job: { ...design.job, ...job } }, test);
};

describe("M10-5: a linear actuator's sheet with no idle current is not refused for the form's own figure", () => {
  // Actuonix L12-100-210-12: 80 N, 6.5 mm/s with nothing on it and 3.2 mm/s at its most, 185 mA there; no current with nothing on it.
  const l12 = { volts: 12, far: 100, pushN: 80, locksN: 45, speedIdle: 6.5, speedLoad: 3.2, ampsLoad: 0.185, duty: 20, grams: 56 };
  it("the form starts with no idle current (it started with 0.2 A, which was more than this actuator takes at its most)", () => {
    expect(blank("screw").n.ampsIdle).toBe(0);
    expect(sheetSlip(sheet("screw", l12))).toBeNull();
    expect(tried("screw", l12, "most").verdict).not.toBe("unknown");
  });
  it("an idle current that is typed and is more than the loaded one is still refused", () => {
    expect(sheetSlip(sheet("screw", { ...l12, ampsIdle: 0.3 }))?.text.key).toBe("motion.sheet.swapped");
  });
});

describe("M10-6: a worm motor's sheet that gives the force it is rated to work at", () => {
  // JGY-370 12 V 30 rpm, as its sellers list it: 5.6 kg·cm rated, 60 mA with nothing on it, 1.6 A held still.
  const worm = { volts: 12, idleRpm: 30, idleAmps: 0.06, stallNm: 5.6 * KG, stallAmps: 1.6, grams: 160 };
  it("typed as the force held still it is ten times less than its currents allow, and the refusal now names the rated force too", () => {
    const slip = sheetSlip(sheet("geared", worm))!;
    expect(slip.text.key).toBe("motion.sheet.spinLow");
    expect(slip.also?.key).toBe("motion.sheet.rated");
  });
  it("typed as its rated force as well, it is tested with that as its most, and the result says so", () => {
    const rated = { ...worm, ratedNm: 5.6 * KG };
    expect(sheetSlip(sheet("geared", rated))).toBeNull();
    const report = tried("geared", rated, "most");
    expect(report.verdict).not.toBe("unknown");
    expect(report.notes.map((note) => note.key)).toContain("motion.note.rated");
    // Held still it is shown with what was typed, 0.549 N·m: never more than the sheet promises.
    expect(boughtTurner(sheet("geared", rated))!.jam().torque).toBeCloseTo(5.6 * KG, 2);
  });
  it("a speed typed in radians a second is still refused, with or without a gear limit: the rated field does not open a door", () => {
    // goBILDA 5203 19.2:1: 312 rpm is 32.7 rad/s. Pololu 37D 131:1: 76 rpm is 7.96.
    expect(sheetSlip(sheet("geared", { volts: 12, idleRpm: 32.7, idleAmps: 0.25, stallNm: 24.3 * KG, stallAmps: 9.2, grams: 440 }))?.slips[0]?.unit).toBe("rad/s");
    expect(sheetSlip(sheet("geared", { volts: 12, idleRpm: 7.96, idleAmps: 0.2, stallNm: 45 * KG, stallAmps: 5.5, grams: 205 }))?.slips[0]?.unit).toBe("rad/s");
    // A rated force that is less than the force held still changes nothing.
    expect(sheetSlip(sheet("geared", { volts: 12, idleRpm: 7.96, idleAmps: 0.2, stallNm: 45 * KG, stallAmps: 5.5, ratedNm: 10 * KG, grams: 205 }))?.text.key).toBe("motion.sheet.spinLow");
  });
});

describe("M10-7: an engine's turning force typed in lb·ft is offered as that", () => {
  it("Honda GX200: 9.15 lb·ft typed as newton metres is refused, and the first unit offered makes it the sheet's 12.4 N·m", () => {
    // Honda's sheet: 4.3 kW at 3,600 rpm (11.4 N·m there) and 12.4 N·m at 2,500 rpm, which is 9.15 lb·ft.
    const slip = sheetSlip(sheet("engine", { cc: 196, peakNm: 9.15, peakRpm: 2500, kw: 4.3, kwRpm: 3600, maxRpm: 3600, grams: 16100 }))!;
    expect(slip.text.key).toBe("motion.sheet.engineForce");
    expect(slip.slips[0]).toMatchObject({ key: "peakNm", unit: "lb·ft" });
    expect(slip.slips[0].now).toBeCloseTo(12.4, 1);
    // A horsepower is as near: nothing in the sheet tells which, so that is named as well (it filled both places before).
    expect(slip.slips[1]).toMatchObject({ key: "kw" });
    expect(sheetSlip(sheet("engine", { cc: 196, peakNm: 12.4, peakRpm: 2500, kw: 4.3, kwRpm: 3600, maxRpm: 3600, grams: 16100 }))).toBeNull();
  });
  it("the form takes a turning force in lb·ft", () => {
    expect(TORQUE_UNITS["lb·ft"]).toBeCloseTo(1.3558, 4);
  });
});

describe("M10-8: a brushless motor's sheet is checked against itself", () => {
  // T-Motor MN5208 KV340: 93 mΩ between two wires, 30 A at most on six cells (22.2 V), 170 g.
  const real = { kv: 340, ohms: 0.093, idleAmps: 0.9, volts: 22.2, maxAmps: 30, grams: 170 };
  const weak = (n: Record<string, number>) => tried("brushless", n, "most").findings.find((item) => item.id === "weak");
  it("milliohms typed as ohms: 30 A through 93 Ω would need 2,790 V, and the unit is named", () => {
    const slip = sheetSlip(sheet("brushless", { ...real, ohms: 93 }))!;
    expect(slip.text.key).toBe("motion.sheet.blPush");
    expect((slip.text.vars!.needs as { n: number }).n).toBeCloseTo(2790, 0);
    expect(slip.slips[0]).toMatchObject({ key: "ohms", unit: "mΩ", now: 0.093 });
  });
  it("800 A (its watts): 800 A through 93 mΩ needs 74 V of its 22.2 V, and watts are offered: 36 A", () => {
    const slip = sheetSlip(sheet("brushless", { ...real, maxAmps: 800 }))!;
    expect(slip.text.key).toBe("motion.sheet.blPush");
    expect(slip.slips.map((one) => one.unit)).toContain("W");
    expect(slip.slips.find((one) => one.unit === "W")!.now).toBeCloseTo(36, 0);
  });
  it("Kv ten times too high is no impossible motor, so it runs, with a caution that names Kv and ohms", () => {
    expect(sheetSlip(sheet("brushless", { ...real, kv: 3400 }))).toBeNull();
    const found = weak({ ...real, kv: 3400 })!;
    expect(found.level).toBe("warn");
    expect(found.used).toBeUndefined();
    // 8.27/3400/√(0.75 × 0.093)/0.17^0.83 = 0.040, against 0.29 for the weakest real sheet: 7.2 times.
    expect((found.text.vars!.n as number)).toBeCloseTo(7.2, 1);
  });
  it("too much force for its weight: 34 rpm/V would give 7.3 N·m from 170 g, 43 for each kg", () => {
    expect(sheetSlip(sheet("brushless", { ...real, kv: 34 }))?.text.key).toBe("motion.sheet.blWeight");
  });
  it("the real sheet and every brushless motor of the library pass with no caution", () => {
    expect(sheetSlip(sheet("brushless", real))).toBeNull();
    expect(weak(real)).toBeUndefined();
    for (const item of LIBRARY.filter((one) => one.family === "brushless")) {
      const bought = fromItem(item);
      expect(sheetSlip(bought), item.id).toBeNull();
      expect(boughtTurner(bought)!.extra.find((one) => one.id === "weak"), item.id).toBeUndefined();
    }
  });
});

describe("M10-9: a gear motor with no figure for its gears says that they were not checked", () => {
  const pololu = { volts: 12, idleRpm: 220, idleAmps: 0.08, stallNm: 0.1765, stallAmps: 0.75, grams: 10 };
  it("held still, most and at a job: a caution, and never a silent pass", () => {
    for (const test of ["jam", "most", "job"] as const) {
      const found = tried("geared", pololu, test, { kind: "spin", gear: 1, torque: 0.02, rpm: 100, minutes: 1 }).findings.find((item) => item.id === "teethUnknown")!;
      expect(found, test).toBeDefined();
      expect(found.level).toBe("warn");
      expect(found.text.key).toBe("motion.find.teethUnknown");
      // It names what the gears get when it is held still: all of its 0.1765 N·m.
      expect((found.text.vars!.n as { n: number }).n).toBeCloseTo(0.1765, 2);
    }
  });
  it("with the figure typed, the gears are judged and the caution is gone", () => {
    const report = tried("geared", { ...pololu, maxNm: 0.3 }, "jam");
    expect(report.findings.find((item) => item.id === "teethUnknown")).toBeUndefined();
    expect(report.findings.find((item) => item.id === "teeth")).toBeDefined();
    expect(tried("brushed", { volts: 12, idleRpm: 5000, idleAmps: 0.2, stallNm: 0.1, stallAmps: 5 }, "jam").findings.find((item) => item.id === "teethUnknown")).toBeUndefined();
  });
});

describe("M10-10: a slot fuller than a hand can wind gets a caution", () => {
  const wound = (turns: number) => { const design = emptyDesign("x", "round"); return { design: { ...design, round: { ...ROUND_MOTOR, turns } }, fill: slotOf({ ...ROUND_MOTOR, turns }).fill }; };
  it("85 % full passes the sums and now says the wire may not go in; 60 % says nothing", () => {
    // The motor the page opens with, 0.7 mm wire: 20 turns fill its slots to about half. Turns are found here for 0.80 to 0.90 and for under 0.65.
    const full = [...Array(60).keys()].map((k) => wound(k + 10)).find((one) => one.fill > 0.8 && one.fill < 0.9)!;
    const easy = [...Array(60).keys()].map((k) => wound(k + 10)).reverse().find((one) => one.fill < 0.65)!;
    expect(full).toBeDefined();
    const found = run(full.design, "most").findings.find((item) => item.id === "tight")!;
    expect(found.level).toBe("warn");
    expect((found.text.vars!.n as { n: number }).n).toBeCloseTo(full.fill * 100, 6);
    expect(run(easy.design, "most").findings.find((item) => item.id === "tight")).toBeUndefined();
    expect(TIGHT).toBe(0.7);
  });
  it("a winding the app works out itself stays under that", () => {
    for (const turns of [10, 30, 60, 120, 300]) expect(slotOf(woundRound({ ...ROUND_MOTOR, turns: 20, wire: 1 }, turns)).fill, `${turns}`).toBeLessThanOrEqual(0.9);
    for (const turns of [30, 60, 120]) expect(slotOf(woundRound({ ...ROUND_MOTOR, turns: 60, wire: 0.6 }, turns)).fill, `${turns}`).toBeLessThanOrEqual(TIGHT + 1e-9);
  });
});

describe("M10-13: what the pages do not work out is said on them, in both languages", () => {
  it("Motors: propellers, batteries, driver speed, air, AC. Machines: belt speed, couplings, flywheels, cams, suction, gases", () => {
    for (const [lang, table] of [["en", en], ["es", es]] as const) {
      const text = table as Record<string, string>;
      for (const id of ["title", "props", "battery", "poles", "air", "ac"]) expect(text[`motion.notHere.${id}`], `${lang} ${id}`).toBeTruthy();
      for (const id of ["title", "belt", "couplings", "flywheels", "cams", "suction", "gas"]) expect(text[`machine.notHere.${id}`], `${lang} ${id}`).toBeTruthy();
    }
  });
});

describe("M9-17: leftovers", () => {
  it("the library's 17HS19-2004S1 has the 1.4 Ω of its sheet (it had 1.6)", () => {
    expect(LIBRARY.find((one) => one.id === "stepperonline-17hs19-2004s1")!.n.ohms).toBe(1.4);
  });
  it("a small servo typed in kg·cm is caught by its weight when the sheet gives no current: 1.8 'N·m' from 9 g", () => {
    // SG90-class: 1.8 kg·cm (0.177 N·m), 0.1 s for 60°, 9 g. Typed as newton metres that is 200 N·m for each kg; the strongest hold 100.
    const slip = sheetSlip(sheet("servo", { volts: 4.8, stallNm: 1.8, sec60: 0.1, stallAmps: 0, idleAmps: 0, angle: 180, grams: 9 }))!;
    expect(slip.text.key).toBe("motion.sheet.servoForce");
    expect(slip.slips[0]).toMatchObject({ key: "stallNm", unit: "kg·cm" });
    expect(slip.slips[0].now).toBeCloseTo(0.177, 3);
    expect(sheetSlip(sheet("servo", { volts: 4.8, stallNm: 0.177, sec60: 0.1, stallAmps: 0, idleAmps: 0, angle: 180, grams: 9 }))).toBeNull();
    for (const item of LIBRARY.filter((one) => one.family === "servo")) expect(sheetSlip(fromItem(item)), item.id).toBeNull();
  });
});

describe("the finest coil a maker etches is asked of every maker, and the maker is named", () => {
  // src/lib/board/makers.ts, read from the makers' pages on 2026-12-31: in a coil JLCPCB etches 0.15 mm in 35 µm copper ("Trace coils:
  // 0.15/0.15mm") and 0.16 in 70 µm; PCBWay's normal process is 0.13/0.15 in 35 µm, 0.18/0.2 in 70 and 0.25/0.3 in 105, and its page
  // says it can go to 0.1 mm "as harder work or at extra cost". Before, PCBWay alone was asked.
  // The owner's size for 35 µm copper, the 90 mm board motor the page starts with for thicker copper. Each is a motor that can be made.
  const BOARD: Partial<MotorDesign> = { coils: "board" };
  const finding = (base: Partial<MotorDesign>, patch: Partial<MotorDesign>, id: string) => {
    const report = flat({ ...base, ...patch });
    expect(report.findings.some((one) => one.text.key.startsWith("motion.cannot.")), JSON.stringify(patch)).toBe(false);
    return report.findings.find((one) => one.id === id);
  };
  it("35 µm: 0.15 mm from JLCPCB; 70 µm: 0.16 from JLCPCB (PCBWay 0.2); 105 µm: 0.3 from PCBWay; thicker: none", () => {
    expect([35, 70, 105, 140].map((um) => finestMaker(um))).toEqual([{ maker: "jlcpcb", line: 0.15 }, { maker: "jlcpcb", line: 0.16 }, { maker: "pcbway", line: 0.3 }, null]);
    expect([35, 70, 105].map(finest)).toEqual([0.15, 0.16, 0.3]);
    // Copper between two that are listed is judged as the thicker; thinner than all as the thinnest; thicker than all keeps the last figure.
    expect([18, 50, 90, 140].map(finest)).toEqual([0.15, 0.16, 0.3, 0.3]);
    expect(finerOffer(35)).toEqual({ maker: "pcbway", line: 0.1 });
    expect(finerOffer(70)).toBeNull();
  });
  it("tracks of 0.1 mm in 35 µm copper are not refused: the caution names JLCPCB's 0.15 mm and PCBWay's 0.1 mm at extra cost", () => {
    const found = finding(TINY, { track: 0.1, space: 0.1, copper: 35 }, "maker")!;
    expect(found).toMatchObject({ level: "warn", text: { key: "motion.find.makerFiner", vars: { maker: "JLCPCB", other: "PCBWay" } } });
    expect(found.used).toBeUndefined();
    const vars = found.text.vars as Record<string, { n: number }>;
    expect([vars.least.n, vars.finer.n, vars.copper.n]).toEqual([0.15, 0.1, 35]);
    expect(flat({ ...TINY, track: 0.1, space: 0.1, copper: 35 }).verdict).toBe(flat({ ...TINY, track: 0.15, space: 0.15, copper: 35 }).verdict);
  });
  it("finer than any maker says it goes (0.08 mm), or in thicker copper, the caution names the maker and offers nothing finer", () => {
    expect(finding(TINY, { track: 0.08, space: 0.1, copper: 35 }, "maker")).toMatchObject({ level: "warn", text: { key: "motion.find.maker", vars: { maker: "JLCPCB" } } });
    expect(finding(BOARD, { track: 0.12, space: 0.12, copper: 70 }, "maker")).toMatchObject({ level: "warn", text: { key: "motion.find.maker", vars: { maker: "JLCPCB", least: { n: 0.16 } } } });
  });
  it("what a maker etches as normal work gets no caution: 0.15 mm in 35 µm, and 0.16 in 70 µm (where 0.2 was asked)", () => {
    expect(finding(TINY, { track: 0.15, space: 0.15, copper: 35 }, "maker")).toBeUndefined();
    expect(finding(BOARD, { track: 0.16, space: 0.16, copper: 70 }, "maker")).toBeUndefined();
    const way = fitTracks({ ...MOTOR, ...TINY, track: 0.5, space: 0.4, copper: 70 } as MotorDesign);
    expect(Math.min(way.track, way.space)).toBeGreaterThanOrEqual(finest(way.copper));
  });
  it("copper thicker than any maker lists (140 µm) says so, and names the thickest: 105 µm from PCBWay", () => {
    const found = finding(BOARD, { track: 0.4, space: 0.4, copper: 140 }, "copper")!;
    expect(found).toMatchObject({ level: "warn", text: { key: "motion.find.makerCopper", vars: { maker: "PCBWay" } } });
    expect((found.text.vars as Record<string, { n: number }>).most.n).toBe(105);
    expect(finding(BOARD, { track: 0.4, space: 0.4, copper: 105 }, "copper")).toBeUndefined();
  });
  it("the three texts are there in both languages, with the maker's name in them", () => {
    for (const words of [en, es] as Record<string, string>[]) {
      for (const name of ["maker", "least", "copper"]) expect(words["motion.find.maker"]).toContain(`{${name}}`);
      for (const name of ["maker", "least", "copper", "other", "finer"]) expect(words["motion.find.makerFiner"]).toContain(`{${name}}`);
      for (const name of ["maker", "most", "copper"]) expect(words["motion.find.makerCopper"]).toContain(`{${name}}`);
    }
  });
});
