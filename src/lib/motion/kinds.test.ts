import { describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { better, make, run } from "./better";
import { FAMILY_NAMES, FAMILIES, blank, boughtTurner, fromItem, jobsFor, needsOf, rodStands } from "./bought";
import { BRUSHED, cleanDesign as cleaned, emptyDesign, fitJob, HOLD, JOB, JOB_LIMITS, PULL_LIMITS, ROUND_LIMITS, slim, startOf, STEP_LIMITS, SWING_LIMITS, VOICE } from "./doc";
import { factorOf } from "./flat";
import { makeSay } from "./format";
import { LIBRARY } from "./library";
import { lookOf } from "./look";
import { easyJob, resized, WITH } from "./size";
import type { Design, Job, Msg, Report, Test } from "./types";

const cleanDesign = (raw: unknown) => cleaned(raw)!;
const TESTS: readonly Test[] = ["job", "jam", "most"];
const words = en as Record<string, string>;
/** Fails on a text that does not exist or that was not given all it needs. */
const say = makeSay((key, vars = {}) => {
  if (!(key in words)) throw new Error(`no words for ${key}`);
  return words[key].replace(/\{(\w+)\}/g, (_, name: string) => { if (!(name in vars)) throw new Error(`${key} lacks ${name}`); return String(vars[name]); });
}, "en");
function sound(design: Design, report: Report, hint: string) {
  const texts: Msg[] = [report.headline, ...report.findings.map((item) => item.text), ...report.notes, ...report.numbers.flatMap((item) => [item.label, item.value])];
  for (const text of texts) expect(say(text), `${hint} ${text.key}`).not.toMatch(/NaN|undefined|Infinity|∞/);
  for (const point of report.curve) expect(Number.isFinite(point.rpm + point.torque + point.watts + (point.hold ?? 0)) && point.torque >= 0, `${hint} curve ${JSON.stringify(point)}`).toBe(true);
  for (const item of report.findings) if (item.used !== undefined) expect(item.used, `${hint} ${item.id}`).not.toBeNaN();
  if (report.verdict === "fail") expect(report.findings.some((item) => item.level === "fail"), `${hint} says why`).toBe(true);
  void design;
}
let seed = 7;
const chance = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const between = ([low, high]: readonly [number, number]) => (low > 0 ? low * (high / low) ** chance() : low + (high - low) * chance() ** 3);
const near = (value: number, [low, high]: readonly [number, number]) => Math.min(high, Math.max(low, value * 3 ** (chance() * 2 - 1)));
function shaken<T extends object>(from: T, limits: Partial<Record<keyof T, [number, number]>>, wild: boolean): T {
  const out = { ...from };
  for (const [key, range] of Object.entries(limits) as [keyof T, [number, number]][]) if (chance() < 0.5) (out as Record<keyof T, unknown>)[key] = wild ? between(range) : near(from[key] as number, range);
  return out;
}
const WHOLE = ["slots", "poles", "turns", "strands"];
const whole = <T extends object>(from: T): T => { const out = { ...from } as Record<string, unknown>; for (const key of WHOLE) if (key in out) out[key] = Math.round(out[key] as number); if ("poles" in out) out.poles = Math.max(2, 2 * Math.round((out.poles as number) / 2)); return out as T; };

describe("every real part in the library", () => {
  it.each(LIBRARY.map((item) => [item.name, item] as const))("%s can be given its jobs, jammed, pushed and drawn", (_, item) => {
    const from = fitJob({ ...emptyDesign("x", "bought"), bought: fromItem(item) });
    for (const kind of jobsFor(from)) for (const test of TESTS) { const design = { ...from, job: { ...from.job, kind } }; sound(design, run(design, test), `${item.id} ${kind} ${test}`); }
    const easy = easyJob(from);
    const report = run(easy, "job");
    expect(["pass", "warn"], `${item.id} ${JSON.stringify(easy.job)} ${say(report.headline)}`).toContain(report.verdict);
    expect(cleanDesign(easy)).toEqual(easy);
    const look = lookOf(from, 0)!;
    for (const piece of look.pieces) { expect(piece.mesh.triangles.length, `${item.id} ${piece.id}`).toBeGreaterThan(0); expect(piece.mesh.points.every(Number.isFinite), `${item.id} ${piece.id}`).toBe(true); for (const angle of [0, 2, 5]) expect([...look.pose(piece, angle).t, ...look.pose(piece, angle).r.flat()].every(Number.isFinite)).toBe(true); }
    expect(cleanDesign(from)).toEqual(from);
    expect(cleanDesign(JSON.parse(JSON.stringify(slim(from)))).bought).toEqual(from.bought);
  });
});

describe("sizes typed at random", () => {
  const starts: Design[] = [emptyDesign("r", "round"), { ...emptyDesign("b", "round"), round: BRUSHED }, emptyDesign("s", "step"), emptyDesign("p", "pull"), { ...emptyDesign("v", "pull"), pull: VOICE }, { ...emptyDesign("h", "pull"), pull: HOLD }, emptyDesign("w", "swing")];
  it.each([["a little off", false], ["anything allowed", true]] as const)("never give nonsense: %s", { timeout: 60_000 }, (_, wild) => {
    const made = new Map<string, number>();
    for (const start of starts) for (let k = 0; k < 60; k += 1) {
      const design = cleanDesign(fitJob({
        ...start, round: whole(shaken(start.round, ROUND_LIMITS, wild)), step: shaken(start.step, STEP_LIMITS, wild), pull: whole(shaken(start.pull, PULL_LIMITS, wild)), swing: whole(shaken(start.swing, SWING_LIMITS, wild)),
        job: shaken(JOB, JOB_LIMITS, wild),
      }));
      const kinds = jobsFor(design);
      const job = { ...design.job, kind: kinds[k % kinds.length] };
      for (const test of TESTS) { const report = run({ ...design, job }, test); sound(design, report, JSON.stringify({ k: design.kind, d: design[design.kind], job, test })); if (report.headline.key !== "motion.head.cannot") made.set(start.name, (made.get(start.name) ?? 0) + 1); }
      const look = lookOf(design, 0.5);
      for (const piece of look?.pieces ?? []) expect(piece.mesh.points.every(Number.isFinite), `${piece.id} ${JSON.stringify(design[design.kind])}`).toBe(true);
    }
    // If nearly all of them could not be made, this would prove little.
    if (!wild) for (const start of starts) expect(made.get(start.name) ?? 0, start.name).toBeGreaterThan(15);
  });
  it("never give nonsense for bought parts either", () => {
    for (const family of FAMILY_NAMES) for (let k = 0; k < 40; k += 1) {
      const bought = blank(family);
      for (const [key, [least, most, , unknown]] of Object.entries(needsOf(family))) if (chance() < 0.5) bought.n[key] = unknown === 0 && chance() < 0.3 ? 0 : between([least, most]);
      const design = cleanDesign(fitJob({ ...emptyDesign("x", "bought"), bought, job: shaken(JOB, JOB_LIMITS, k % 2 === 0) }));
      for (const test of TESTS) sound(design, run(design, test), JSON.stringify({ family, n: bought.n, job: design.job, test }));
      for (const piece of lookOf(design, 0)!.pieces) expect(piece.mesh.points.every(Number.isFinite), `${family} ${piece.id}`).toBe(true);
    }
  });
});

const JOBS: Record<Job["kind"], Partial<Job>> = {
  spin: { torque: 0.05, rpm: 3000, minutes: 30 }, lift: { liftKg: 2, drum: 40, liftSpeed: 0.1, minutes: 5 }, drive: { driveKg: 4, wheel: 70, kmh: 5, slope: 8, front: 0.05, minutes: 60 },
  push: { force: 5, travel: 6, moveKg: 0.05, within: 0.15, often: 5, keep: 0.5, screw: 4, minutes: 60 }, turn: { angle: 60, armKg: 0.05, arm: 60, within: 0.3, often: 10, keep: 0.5, minutes: 60 }, hold: { force: 100, apart: 0.1, minutes: 600 },
};
describe("what makers publish", () => {
  const sheet = (id: string) => fromItem(LIBRARY.find((item) => item.id === id)!);
  it("gives steppers the force at speed that their curves show", () => {
    const at = (id: string, rpm: number) => boughtTurner(sheet(id))!.most((rpm * Math.PI) / 30);
    for (const [rpm, torque] of [[150, 1.29], [240, 1.15], [315, 1.08], [420, 0.95], [510, 0.8], [675, 0.65]]) expect(Math.abs(at("soyo-sy57sth76-2804a", rpm) / torque - 1), `${rpm} rpm`).toBeLessThan(0.2);
    for (const [rpm, torque] of [[180, 0.24], [450, 0.22], [600, 0.197], [750, 0.185]]) expect(Math.abs(at("soyo-sy42sth38-1684a", rpm) / torque - 1), `${rpm} rpm`).toBeLessThan(0.2);
  });
  it("lets rods carry what Prince says, 2 inches thick", () => {
    for (const [inches, kn] of [[36, 128], [48, 75], [60, 50]]) expect(rodStands(50.8, inches * 25.4) / 1000 / kn).toBeCloseTo(1, 0);
  });
  it("holds a coil to the share of the time its maker allows", () => {
    const pulls = (keep: number) => run({ ...emptyDesign("x", "bought"), bought: sheet("sol-adafruit-413-12v"), job: { ...JOB, kind: "push", force: 3, travel: 8, moveKg: 0.05, within: 1, often: 1, keep, minutes: 120 } }, "job");
    expect(pulls(40).verdict).toBe("fail");
    expect(pulls(15).verdict).toBe("pass");
  });
  it("counts coils and magnets that go together", () => {
    expect(factorOf(36, 30, 3)).toBeCloseTo(0.966, 3);
    expect(factorOf(12, 14, 3)).toBeCloseTo(0.966, 3);
    expect(factorOf(9, 6, 3)).toBeCloseTo(1, 3);
    expect(factorOf(9, 9, 3)).toBe(0);
  });
  it("looks for a part that runs on the volts there are", () => {
    for (const volts of [6, 12, 24]) {
      const { bought } = make({ ...emptyDesign("x", "round"), job: { ...JOB, kind: "spin", torque: 0.02, rpm: 200, minutes: 30 } }, "bought", volts);
      expect(bought.supply / volts).toBeGreaterThan(0.3);
      expect(bought.supply / volts).toBeLessThan(1.5);
    }
  });
});

describe("a start from a job alone", () => {
  it.each(Object.entries(WITH).flatMap(([kind, ways]) => ways.map((how) => [kind, how] as const)))("to %s with %s", { timeout: 30_000 }, (kind, how) => {
    // On 12 volts no stepper gives 16 watts, so it gets half the speed.
    const slower = how === "step" && kind === "spin" ? { rpm: 1500 } : {};
    const design = make({ ...startOf("x", how, { ...JOB, ...JOBS[kind as Job["kind"]], ...slower, kind: kind as Job["kind"] }) }, how, 12);
    const report = run(design, "job");
    sound(design, report, `${kind} ${how}`);
    expect(report.verdict, `${kind} ${how} ${say(report.headline)}`).toBe("pass");
    expect(cleanDesign(design)).toEqual(design);
    const search = better(design, "job");
    for (let step = search.next(); ; step = search.next()) if (step.done) { for (const change of step.value) { say(change.text); expect(run(change.design, "job").verdict).toBe("pass"); } break; }
    if (design.kind !== "bought") expect(lookOf(resized(design, 1.1), 0)).toBeTruthy();
  });
  it("offers only what can do the job", () => {
    for (const [kind, ways] of Object.entries(WITH)) for (const how of ways) if (how !== "bought") expect(jobsFor(startOf("x", how, { ...JOB, kind: kind as Job["kind"] })), `${kind} ${how}`).toContain(kind);
  });
});

describe("words for every choice on the page", () => {
  it("names every family and every number of its data sheet", () => {
    for (const family of FAMILY_NAMES) { expect(words[`motion.family.${family}`]).toBeTruthy(); expect(words[`motion.family.${family}.copy`]).toBeTruthy(); for (const key of Object.keys(FAMILIES[family].needs)) expect(words[`motion.bought.${key}`], key).toBeTruthy(); }
    for (const [kind, ways] of Object.entries(WITH)) { expect(words[`motion.start.job.${kind}.copy`]).toBeTruthy(); for (const how of ways) { expect(words[`motion.start.with.${how}`], how).toBeTruthy(); expect(words[`motion.start.with.${how}.copy`], how).toBeTruthy(); } }
  });
});
