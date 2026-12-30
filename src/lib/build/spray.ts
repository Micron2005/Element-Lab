import { fluidById, stockOf, type Fluid } from "./mixes";
import { attackFindings, liquidDoubt, testPressure, unknown, type PressureReport } from "./pressure";
import { ENTRY_HALF_ANGLE } from "./parts";
import { nozzleEntry, type Resolved } from "./resolve";
import { msg, type Design, type Finding, type Msg, type TestReport } from "./types";
import { LAUNCH_HEIGHT_M } from "../bench/shootTest";
import type { Vessel } from "./vessel";

const AIR = 1.2;
const G = 9.81;
/** Loss at the way in to the narrow part, as a share of the speed energy. */
const ENTRY_LOSS = 0.2;

export interface Jet {
  bar: number;
  speed: number;
  reynolds: number;
  /** How far it stays one unbroken jet, m. Null when wind tears it and no simple formula holds. */
  wholeM: number | null;
  /** How far it flies when sent level from 1.5 m up, with no air drag, m. */
  fallsM: number;
  mlPerS: number;
  pushN: number;
}

export const friction = (re: number): number => {
  const smooth = 64 / Math.max(re, 1e-9);
  if (re < 2000) return smooth;
  const rough = 0.316 * re ** -0.25;
  return re < 4000 ? Math.max(smooth, rough) : rough;
};

/** Pressure in Pa to push this fluid out at `speed` m/s. Slow flow: Hagen–Poiseuille. Fast flow: Blasius. */
export function pressureFor(fluid: Fluid, speed: number, holeMm: number, straightMm: number, entryMm = holeMm): number {
  const d = holeMm / 1000;
  const mu = fluid.viscosityPas!;
  const rho = fluid.densityKgM3;
  const re = (rho * speed * d) / mu;
  const dynamic = 0.5 * rho * speed * speed;
  const flow = (Math.PI / 4) * d * d * speed;
  const funnel = entryMm > holeMm ? ((8 * mu * flow) / (3 * Math.PI * Math.tan(ENTRY_HALF_ANGLE))) * ((2 / d) ** 3 - (2000 / entryMm) ** 3) : 0;
  return friction(re) * (straightMm / holeMm) * dynamic + funnel + dynamic * (1 + ENTRY_LOSS);
}

export function speedAt(fluid: Fluid, pa: number, holeMm: number, straightMm: number, entryMm?: number): number {
  let low = 0;
  let high = Math.sqrt((2 * pa) / fluid.densityKgM3) + 1e-9;
  for (let i = 0; i < 50; i += 1) {
    const middle = (low + high) / 2;
    if (pressureFor(fluid, middle, holeMm, straightMm, entryMm) > pa) high = middle;
    else low = middle;
  }
  return low;
}

export function jetAt(fluid: Fluid, speed: number, holeMm: number, straightMm: number, entryMm?: number): Jet {
  const d = holeMm / 1000;
  const { densityKgM3: rho, viscosityPas, surfaceTensionNm: sigma } = fluid;
  const mu = viscosityPas!;
  const reynolds = (rho * speed * d) / mu;
  const we = (rho * speed * speed * d) / sigma;
  const oh = mu / Math.sqrt(rho * sigma * d);
  const torn = (AIR * speed * speed * d) / sigma > Math.min(1.2 + 3.41 * oh ** 0.9, 13);
  // Weber for smooth jets, Grant and Middleman for rough ones.
  const smooth = 12 * d * Math.sqrt(we) * (1 + 3 * oh);
  const whole = reynolds < 2000 ? smooth : Math.min(smooth, 8.51 * d * we ** 0.32);
  const area = (Math.PI / 4) * d * d;
  return {
    bar: pressureFor(fluid, speed, holeMm, straightMm, entryMm) / 1e5, speed, reynolds, wholeM: torn ? null : whole,
    fallsM: speed * Math.sqrt((2 * LAUNCH_HEIGHT_M) / G), mlPerS: area * speed * 1e6, pushN: rho * area * speed * speed,
  };
}

/**
 * How far it flies with the air in its way, m. Until it breaks up it is taken to fly free; after that as drops nearly twice as thick as the
 * hole, each slowed on its own. Drops that follow each other closely get a little further than this.
 */
export function reachInAir(fluid: Fluid, jet: Jet, holeMm: number): number {
  const d = holeMm / 1000;
  const { densityKgM3: rho, surfaceTensionNm: sigma } = fluid;
  if (jet.speed <= 0) return 0;
  const whole = Math.min(jet.fallsM, jet.wholeM ?? 8.51 * d * ((rho * jet.speed ** 2 * d) / sigma) ** 0.32);
  const drop = 1.9 * d;
  const re = (AIR * jet.speed * drop) / 1.81e-5;
  const drag = re < 1000 ? (24 / re) * (1 + 0.15 * re ** 0.687) : 0.44;
  const slows = (0.75 * drag * AIR) / (rho * drop);
  const left = (jet.fallsM - whole) / jet.speed;
  return whole + Math.log(1 + slows * jet.speed * left) / slows;
}

/** How far it really gets: in one piece if that matters, otherwise until its drops land, slowed by the air. */
export const reachOf = (fluid: Fluid, jet: Jet, holeMm: number, whole: boolean): number => (whole ? (jet.wholeM === null ? 0 : Math.min(jet.wholeM, jet.fallsM)) : reachInAir(fluid, jet, holeMm));

export interface SprayReport extends TestReport {
  jet?: Jet;
  hole?: number;
  /** The nozzle hole and pressure that a best shot or a wanted shot needs. */
  suggest?: { hole: number; bar: number };
  /** What stops a wanted shot. */
  stopper?: "pressure" | "breaks" | "holeWide";
  safeBar?: number;
}

const holeLimit = (vessel: Vessel): number => {
  const { v } = vessel.nozzle!.step;
  return v.fits - 2 * v.wall - 2 * Math.max(0, v.thick + v.tip - v.straight) * Math.tan(ENTRY_HALF_ANGLE);
};
const entryFor = (vessel: Vessel, hole: number): number => nozzleEntry({ ...vessel.nozzle!.step.v, hole });

export function bestShot(vessel: Vessel, fluid: Fluid, safeBar: number, whole: boolean, leastHole: number): { hole: number; jet: Jet } | null {
  const { straight } = vessel.nozzle!.step.v;
  const most = Math.min(holeLimit(vessel), vessel.inner);
  let best: { hole: number; jet: Jet } | null = null;
  for (let hole = leastHole; hole <= most; hole *= 1.08) {
    const rounded = Math.round(hole * 100) / 100;
    for (let share = 1; share > 0.04; share -= 0.06) {
      const jet = jetAt(fluid, speedAt(fluid, safeBar * share * 1e5, rounded, straight, entryFor(vessel, rounded)), rounded, straight, entryFor(vessel, rounded));
      // A hair further for much more liquid is not better.
      if (reachOf(fluid, jet, rounded, whole) > (best ? reachOf(fluid, best.jet, best.hole, whole) * 1.01 : 0)) best = { hole: rounded, jet };
    }
  }
  return best;
}

export function testSpray(design: Design, resolved: Resolved): SprayReport {
  const settings = design.tests.spray;
  const fluid = fluidById(design, settings.fluid);
  if (!fluid) return unknown("build.spray.noFluid");
  if (fluid.blocked) {
    return fluid.blocked.key === "build.mix.noThickness"
      ? unknown(fluid.blocked.key, fluid.blocked.vars)
      : { verdict: "fail", blame: "design", headline: fluid.blocked, findings: [{ id: "blocked", level: "fail", text: fluid.blocked }], notes: [], numbers: [] };
  }
  const pressure: PressureReport = testPressure(design, resolved);
  const { vessel, safeBar } = pressure;
  if (!vessel || safeBar === null) {
    const { verdict, blame, findings, notes, numbers } = pressure;
    return { verdict, blame, findings, notes, numbers, headline: msg("build.spray.pressureFirst", { why: pressure.headline }) };
  }
  if (!vessel.nozzle) return unknown("build.spray.noNozzle", undefined, vessel.body.id);
  const { nozzle } = vessel;
  const { v } = nozzle.step;
  const attack = attackFindings(fluid, [vessel.body, ...vessel.ends.filter((end) => end.part !== vessel.body).map((end) => end.part)].map((part) => ({ part, stock: stockOf(design, part.part)! })));
  const ruined = attack.find((item) => item.level === "fail");
  const doubt = liquidDoubt(attack, design.tests.pressure.staysOn);
  const notes: Msg[] = [msg(settings.whole ? "build.spray.note.reach" : "build.spray.note.air"), msg("build.spray.note.push")];
  if (fluid.id.startsWith("mix:")) notes.push(msg("build.spray.note.thick"));

  const finish = (jet: Jet, hole: number, bar: number, own: { verdict: TestReport["verdict"]; headline: Msg; findings: Finding[] }, more: Partial<SprayReport> = {}): SprayReport => {
    const verdict = ruined ? "fail" : own.verdict === "pass" && doubt ? "unknown" : own.verdict;
    const seconds = vessel.volumeMl / Math.max(jet.mlPerS, 1e-9);
    return {
      verdict,
      ...(verdict === "pass" ? {} : { blame: verdict === "fail" ? "design" as const : "limit" as const }),
      ...(own.verdict === "pass" && verdict === "unknown" ? { strong: true } : {}),
      headline: own.verdict === "fail" ? own.headline : ruined ? ruined.text : own.verdict === "pass" && doubt ? msg("build.spray.wouldBut", { result: own.headline, why: doubt.text }) : own.headline,
      findings: [...own.findings, ...attack],
      notes: jet.reynolds > 2000 ? [...notes, msg("build.spray.note.rough")] : notes,
      numbers: [
        { label: msg("build.number.pressure"), value: msg("build.unit.bar", { n: bar }) },
        { label: msg("build.number.hole"), value: msg("build.unit.length", { n: { mm: hole } }) },
        { label: msg("build.number.speed"), value: msg("build.unit.speed", { n: jet.speed }) },
        { label: msg("build.number.whole"), value: jet.wholeM === null ? msg("build.unit.torn") : msg("build.unit.m", { n: Math.min(jet.wholeM, jet.fallsM) }) },
        { label: msg("build.number.falls"), value: msg("build.unit.m", { n: jet.fallsM }) },
        { label: msg("build.number.air"), value: msg("build.unit.m", { n: reachInAir(fluid, jet, hole) }) },
        { label: msg("build.number.flow"), value: msg("build.unit.mlPerS", { n: jet.mlPerS }) },
        { label: msg("build.number.empties"), value: msg("build.unit.s", { n: seconds }) },
        { label: msg("build.number.push"), value: msg("build.unit.newton", { n: jet.pushN }) },
      ],
      jet, hole, safeBar, ...more,
    };
  };
  const wallFinding = (bar: number): Finding => ({
    id: "walls", level: bar > safeBar * (1 + 1e-6) ? "fail" : "ok", used: bar / safeBar, part: pressure.worst?.part.id, place: pressure.worst?.place,
    text: msg("build.spray.check.walls", { bar, safe: safeBar }),
  });

  if (settings.mode === "now") {
    const { bar } = design.tests.pressure;
    const jet = jetAt(fluid, speedAt(fluid, bar * 1e5, v.hole, v.straight, nozzleEntry(v)), v.hole, v.straight, nozzleEntry(v));
    const walls = wallFinding(bar);
    const reach = reachOf(fluid, jet, v.hole, settings.whole);
    const torn = settings.whole && jet.wholeM === null;
    const dribbles = jet.speed < 0.3;
    return finish(jet, v.hole, bar, {
      verdict: walls.level === "fail" || dribbles ? "fail" : torn ? "unknown" : "pass",
      headline: walls.level === "fail" ? msg("build.spray.fail.walls", { bar, safe: safeBar }) : torn ? msg("build.spray.torn") : msg(dribbles ? "build.spray.dribbles" : "build.spray.now", { reach, bar }),
      findings: [walls],
    });
  }

  const least = nozzle.part.part.making === "printed" ? 0.4 : 0.2;
  if (settings.mode === "best") {
    const best = bestShot(vessel, fluid, safeBar, settings.whole, least);
    if (!best || reachOf(fluid, best.jet, best.hole, settings.whole) < 0.05) return { ...unknown("build.spray.none"), verdict: "fail", blame: "design", safeBar };
    return finish(best.jet, best.hole, best.jet.bar, {
      verdict: "pass", headline: msg("build.spray.best", { reach: reachOf(fluid, best.jet, best.hole, settings.whole), hole: { mm: best.hole }, bar: best.jet.bar }), findings: [wallFinding(best.jet.bar)],
    }, { suggest: { hole: best.hole, bar: Math.floor(best.jet.bar * 100) / 100 } });
  }

  const hole = settings.strandMm / Math.sqrt(Math.max(0.01, fluid.solidsFraction));
  if (hole > holeLimit(vessel)) {
    const text = msg("build.spray.fail.holeWide", { size: { mm: hole } });
    return { verdict: "fail", blame: "design", headline: text, findings: [{ id: "holeWide", level: "fail", text, part: nozzle.part.id }], notes, numbers: [], stopper: "holeWide", safeBar };
  }
  let speed = settings.distanceM / Math.sqrt((2 * LAUNCH_HEIGHT_M) / G);
  const at = (s: number) => jetAt(fluid, s, hole, v.straight, entryFor(vessel, hole));
  let jet = at(speed);
  const gets = (one: Jet) => (settings.whole ? one.wholeM ?? 0 : reachInAir(fluid, one, hole));
  let most = gets(jet);
  for (let i = 0; i < 80 && (!settings.whole || jet.wholeM !== null) && gets(jet) < settings.distanceM; i += 1) {
    jet = at((speed *= 1.05));
    most = Math.max(most, gets(jet));
  }
  const holds = gets(jet) >= settings.distanceM;
  if (!holds) jet = at(settings.distanceM / Math.sqrt((2 * LAUNCH_HEIGHT_M) / G));
  const walls = wallFinding(jet.bar);
  const strong = walls.level !== "fail";
  return finish(jet, hole, jet.bar, {
    verdict: holds && strong ? "pass" : "fail",
    headline: !holds ? (settings.whole ? msg("build.spray.fail.breaks", { distance: settings.distanceM, whole: most }) : msg("build.spray.fail.air", { distance: settings.distanceM, reach: most, hole: { mm: hole } }))
      : !strong ? msg("build.spray.fail.needs", { bar: jet.bar, safe: safeBar, times: jet.bar / safeBar })
      : msg("build.spray.wanted", { distance: settings.distanceM, bar: jet.bar, hole: { mm: hole } }),
    findings: [
      { id: "whole", level: holds || !settings.whole ? "ok" : "fail", text: msg(settings.whole ? (holds ? "build.spray.check.whole" : "build.spray.check.breaks") : "build.spray.check.drops", { whole: holds ? jet.wholeM ?? 0 : most, distance: settings.distanceM }) },
      walls,
    ],
  }, { suggest: { hole: Math.round(hole * 100) / 100, bar: Math.ceil(jet.bar * 100) / 100 }, ...(!holds ? { stopper: "breaks" as const } : !strong ? { stopper: "pressure" as const } : {}) });
}
