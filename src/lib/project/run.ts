import { fluidById, stockOf } from "../build/mixes";
import { resolveDesign, type Resolved } from "../build/resolve";
import { runTest as runBody } from "../build/tests";
import type { Design, TestId as BodyTestId, TestReport as BodyReport } from "../build/types";
import { findVessel, vesselBodies, type Vessel } from "../build/vessel";
import { partDef } from "../circuit/catalog";
import { capacity } from "../circuit/tests";
import type { Circuit, CircuitPart, TestId as CircuitTestId, TestReport as CircuitReport } from "../circuit/types";
import { FOLLOW_S } from "./follow";
import { hollowsOf, type Hollow } from "./hollows";
import { moversOf, type Mover } from "./movers";
import { goesIn, goesInTogether } from "./pack";
import { msg, verdictOf, type Blame, type Figure, type Finding, type Followed, type Level, type Link, type Msg, type Opens, type Project, type ProjectReport, type Section, type SectionId, type Through, type Tools, type Track } from "./types";
import { boxOf, typicalOf, type Outline } from "./weights";

const G = 9.81;
/** How much of the turning a plain screw passes on as push. A ball screw passes about 0.9. */
export const SCREW_KEEPS = 0.3;
/** Electronics that take more of the room than this leave too little for wires and for fingers. */
export const ROOM_SHARE = 0.6;
/** What a closed box gives off to still air, W for each m² and each °C: the low and the high end of what is usual. */
export const SKIN_W = [8, 12] as const;
export const ROOM_C = 25;
/** Below this the liquid runs out with next to no pressure, bar. */
const DRIP_BAR = 0.01;
/** How often a mover that loses its place is tried again with less to carry. Each try halves what is not known. */
const CARRY_TRIES = 3;
/** This near to where the material goes soft is too near, °C. */
const SOFT_NEAR = 10;
/** A mover with a signal wire has the way out open when it stands further than this from where it rests, in degrees. */
export const VALVE_AWAY_DEG = 10;
/** Such a mover stays "as long" at two angles when its longest stay at the one is at least this share of its longest stay at the other. */
export const VALVE_EVEN = 0.8;
/** Standing still for at least this long is a stay, and not a moment on the way, in seconds. */
const STAY_S = 0.1;
/** A mover that goes round has done something for its job once it went this far while it gave what the job takes, in degrees. */
const FORWARD_DEG = 5;
/** Two flows, or two pressures, this near to each other count as the same. */
const SAME = 1.1;
/** How often a mover that pushes faster than the way out passes is tried again against more pressure. Each try halves what is not known. */
const PACE_TRIES = 4;

export interface Options {
  /** How long the circuit is followed, in seconds. A program that has not got round twice by then gets as long again. */
  seconds?: number;
  /** The boards whose program could not be built, by their ids. They run nothing, and the report says so. */
  broken?: string[];
}

type Says = BodyReport | CircuitReport;
type Sprayed = BodyReport & { jet?: { mlPerS: number } };
const amount = (n: number, u: "N" | "N·m" | "g" | "kg" | "W" | "A" | "Ah" | "h" | "s" | "°C" | "°" | "%"): Msg => msg("project.amount", { n: { n, u } });
const number = (n: number): Msg => msg("project.amount", { n });
const bars = (n: number): Msg => msg("project.bar", { n });
const figure = (key: string, value: Msg): Figure => ({ label: msg(`project.n.${key}`), value });
const opens: Partial<Record<Blame, Opens>> = { body: "build", circuit: "circuits", code: "circuits", joined: "project" };
const found = (id: string, level: Level, text: Msg, blame?: Blame, more: Partial<Finding> = {}): Finding => ({ id, level, text, ...(blame ? { blame, ...(opens[blame] ? { open: opens[blame] } : {}) } : {}), ...more });
const fault = (id: string, error: unknown): Finding => found(id, "unknown", msg("project.fault", { detail: error instanceof Error ? error.message.slice(0, 160) : String(error).slice(0, 160) }), "fault");
const grams = (n: number): Msg => (n >= 1000 ? amount(n / 1000, "kg") : amount(n, "g"));

/** One test of one piece, as a finding: its headline, what it is unsure of, and its numbers. */
/**
 * A pass of Build's strength test that its own headline takes back: the formulas pass the weight, and the second way of checking calls only a lower one safe.
 * That lower weight, in kg. The lower of the two is the one to count on.
 */
const lowerOf = (report: Says): number | undefined => {
  const lower = report.verdict === "pass" ? (report as { lowerKg?: unknown }).lowerKg : undefined;
  return typeof lower === "number" ? lower : undefined;
};

function pieceFinding(id: string, test: string, report: Says, piece: "body" | "circuit", more: Msg[] = []): Finding {
  const troubles = report.findings.filter((item) => item.level !== "ok");
  // A pass that says "count on less" is no plain pass.
  const level: Level = report.verdict === "fail" ? "fail" : report.verdict === "unknown" ? "unknown" : troubles.some((item) => item.level === "warn") || lowerOf(report) !== undefined ? "warn" : "ok";
  const code = piece === "circuit" && troubles.length > 0 && (report as CircuitReport).findings.filter((item) => item.level === "fail" || item.level === "unknown").every((item) => item.where === "code") && (report as CircuitReport).findings.some((item) => item.where === "code" && item.level !== "ok");
  const blame: Blame | undefined = report.blame === "fault" ? "fault" : level === "fail" ? (code ? "code" : piece) : level === "unknown" ? (report.blame === "design" ? piece : "limit") : lowerOf(report) !== undefined ? piece : undefined;
  // What it is unsure of, and then how it was tried.
  const notes = [...troubles.map((item) => item.text).filter((text) => text.key !== report.headline.key || JSON.stringify(text.vars) !== JSON.stringify(report.headline.vars)), ...report.notes, ...more];
  return found(id, level, msg("project.says", { test: msg(`project.test.${test}`), says: report.headline }), blame, {
    open: piece === "body" ? "build" : "circuits",
    ...(report.numbers.length ? { numbers: report.numbers } : {}),
    ...(notes.length ? { notes } : {}),
  });
}

/**
 * How a mover's force becomes the force on the body, and back: by itself, through a lever, or through a screw. Null when the size it needs is missing.
 * One sum goes by one of them. With both sizes filled in and nothing said, it is the lever, and `both` is set so the answer can say so.
 */
interface Lever { toMover: (onBody: number) => number; toBody: (fromMover: number) => number; through: "direct" | Through; both: boolean }
export function leverOf(link: Link, mover: Mover, wants: "push" | "twist"): Lever | null {
  const [arm, lead] = [(link.arm ?? 0) / 1000, (link.lead ?? 0) / 1000];
  const same: Lever = { toMover: (n) => n, toBody: (n) => n, through: "direct", both: false };
  if (wants === "push") {
    if (mover.motion === "pushes") return same;
    const through: Through | null = link.by ?? (arm > 0 ? "lever" : lead > 0 ? "screw" : null);
    const both = arm > 0 && lead > 0 && !link.by;
    if (through === "lever" && arm > 0) return { toMover: (force) => force * arm, toBody: (torque) => torque / arm, through, both };
    if (through === "screw" && lead > 0) return { toMover: (force) => (force * lead) / (2 * Math.PI * SCREW_KEEPS), toBody: (torque) => (torque * 2 * Math.PI * SCREW_KEEPS) / lead, through, both };
    return null;
  }
  if (mover.motion === "turns") return same;
  return arm > 0 ? { toMover: (torque) => torque / arm, toBody: (force) => force * arm, through: "lever", both: false } : null;
}
/** What the answer says about the lever or the screw that was counted. */
const throughFigure = (lever: Lever, link: Link): Figure[] => (lever.through === "direct" ? [] : [figure("through", lever.through === "lever" ? msg("project.through.lever", { size: { mm: link.arm ?? 0 } }) : msg("project.through.screw", { size: { mm: link.lead ?? 0 } }))]);
const throughNotes = (lever: Lever, link: Link): Msg[] => [
  ...(lever.both ? [msg("project.link.note.both", { arm: { mm: link.arm ?? 0 }, lead: { mm: link.lead ?? 0 } })] : []),
  ...(lever.through === "screw" ? [msg("project.link.note.screw")] : []),
];

const hasJam = (circuit: Circuit, part: CircuitPart) => partDef(part.kind, circuit.own)?.options.some((option) => option.key === "jam") ?? false;
/** The same circuit with its movers set to work against something, or held still. */
function loaded(circuit: Circuit, against: ReadonlyMap<string, number>, held: ReadonlySet<string>, most: ReadonlyMap<string, number>): Circuit {
  return {
    ...circuit,
    parts: circuit.parts.map((part) => {
      const load = against.get(part.id);
      if (load === undefined && !held.has(part.id)) return part;
      const next = { ...part, values: { ...part.values }, options: { ...part.options } };
      if (load !== undefined) next.values.against = Math.max(0, Math.min(most.get(part.id) ?? load, load));
      if (held.has(part.id)) {
        if (hasJam(circuit, part)) next.options.jam = "yes";
        else next.values.against = most.get(part.id) ?? next.values.against;
      }
      return next;
    }),
  };
}

/** What a mover gives: those that go round all the time read it as torque, the others as push. */
const outKey = (mover: Mover) => (["turns", "three", "steps"].includes(mover.behaviour) ? "torque" : "push");
/**
 * How far a mover that goes round went while it gave at least what the job takes, in degrees.
 * A weight that hangs on it turns it too, backwards, when it is too weak: that is turning, and it is not doing the job.
 */
const droveDeg = (track: Track, needs: number): number => {
  let deg = 0;
  for (let k = 1; k < track.read.length; k += 1) {
    const [before, now] = [track.read[k - 1], track.read[k]];
    if (Math.max(before.torque ?? 0, now.torque ?? 0) >= needs * 0.98) deg += Math.abs(now.rpm ?? 0) * 6 * (track.t[k] - track.t[k - 1]);
  }
  return deg;
};
/** Turns a minute, once it has got going: the second half of the time it was followed. */
const steadyRpm = (track: Track): number | null => {
  const late = track.read.slice(Math.floor(track.read.length / 2)).map((read) => read.rpm).filter((rpm): rpm is number => typeof rpm === "number");
  return late.length ? late.reduce((sum, rpm) => sum + Math.abs(rpm), 0) / late.length : null;
};
/** How fast one that goes along a line went while it moved, in mm a second: the middle one of all the moments it moved. */
const steadyWay = (track: Track): number | null => {
  const speeds: number[] = [];
  for (let k = 1; k < track.read.length; k += 1) {
    const [before, now, dt] = [track.read[k - 1].way, track.read[k].way, track.t[k] - track.t[k - 1]];
    if (typeof before === "number" && typeof now === "number" && dt > 0 && Math.abs(now - before) > 1e-6) speeds.push(Math.abs(now - before) / dt);
  }
  speeds.sort((a, b) => a - b);
  return speeds.length ? speeds[Math.floor(speeds.length / 2)] : null;
};

/** What a servo valve was seen to do. All angles are those of its shaft. */
interface Swings {
  /** Where the way out is taken to be shut. */
  rest: number;
  /** The angle set as shut where they are joined, as it was typed. */
  said?: number;
  /** How the typed angle was read, and where the shaft stands when it is read the other way. Only for a mover whose shaft does not turn 180° for the program's 180. */
  read?: { as: "shaft" | "program"; other: number };
  /** It stands at this one angle all the time, away from where it is shut. */
  open?: number;
  /** Held away from where it is shut before the program first sends it there: open once, at the start. */
  start?: { angle: number; seconds: number };
  pulls: [number, number | null][];
  even?: { other: number; here: number; there: number };
}

/**
 * When a mover with a signal wire has the way out open. It is taken to be shut where it rests for most of the time, and open while it stands away from there.
 * Getting from wherever it stood at power-on to where it is first sent is not an opening, so it counts from when it first stands still after it was told.
 * Where it is held before the program first sends it to its swing is not one of the openings either: that is told by itself, as `start`.
 * `range`: how far its shaft turns for the 180° of a program.
 * Null: it was never told where to go.
 */
function servoOpens(track: Track, shut?: number, range = 180): Swings | null {
  const angle = (k: number) => track.read[k].angle ?? 0;
  const told = (k: number) => (track.read[k].holds ?? 0) >= 1 || (track.read[k].did ?? 0) >= 1 || (track.read[k].jammed ?? 0) >= 1;
  const said = shut === undefined ? {} : { said: shut };
  let from = -1;
  for (let k = 2; k < track.read.length && from < 0; k += 1) if (told(k) && Math.abs(angle(k) - angle(k - 1)) < 0.5 && Math.abs(angle(k - 1) - angle(k - 2)) < 0.5) from = k;
  if (from < 0) return track.read.some((_, k) => told(k)) ? { rest: shut ?? angle(track.read.length - 1), ...said, pulls: [] } : null;
  // Each stay is a time it stands still at one angle. The angles are those of its shaft, which need not be the ones a program writes.
  const stays: { at: number; seconds: number; first: number; end: number }[] = [];
  for (let k = from, first = from; k <= track.read.length; k += 1) {
    if (k < track.read.length && Math.abs(angle(k) - angle(first)) <= 1) continue;
    // Its angle is read in the middle of the stay: at either end it may be just arriving or just leaving.
    if (track.t[k - 1] - track.t[first] >= STAY_S) stays.push({ at: Math.round(angle((first + k - 1) >> 1)) + 0, seconds: track.t[k - 1] - track.t[first], first, end: k });
    first = k;
  }
  const near = (a: number, b: number) => Math.abs(a - b) <= VALVE_AWAY_DEG;
  const apart = <T extends { at: number }>(all: T[]): T[] => all.filter((stay, k) => !all.slice(0, k).some((other) => near(other.at, stay.at)));
  // An angle that was said counts. It may be the shaft's own angle, as the report gives it, or the angle the program writes: the reading that lies nearest to a place it stays at is the one that was meant.
  let rest: number | undefined;
  let read: Swings["read"];
  let open: number | undefined;
  const places = apart(stays);
  if (shut !== undefined && places.length) {
    const readings: { as: "shaft" | "program"; at: number }[] = [{ as: "shaft", at: shut }, ...(Math.abs(range - 180) > 0.5 ? [{ as: "program" as const, at: (shut / 180) * range }] : [])];
    const nearest = (at: number) => places.reduce((best, place) => (Math.abs(place.at - at) < Math.abs(best.at - at) ? place : best));
    const meant = readings.reduce((best, reading) => (Math.abs(nearest(reading.at).at - reading.at) < Math.abs(nearest(best.at).at - best.at) ? reading : best));
    const place = nearest(meant.at);
    if (readings.length > 1) read = { as: meant.as, other: Math.round(readings.find((reading) => reading !== meant)!.at) + 0 };
    // With more than one place it stays at, the one nearest to what was said is meant. With one only, it either stands where it is shut or away from there.
    if (places.length > 1 || near(place.at, meant.at)) rest = place.at;
    else { rest = Math.round(meant.at) + 0; open = place.at; }
  }
  // Where it was held before the program first sent it to its swing, and never came back to, is where it started. It is not one end of its swing.
  // Not moved: still at the place it stood at when the power came on. Being attached alone sends it to its middle pulse, which is a few degrees from the middle of its travel.
  const unmoved = track.read.slice(0, from + 1).every((_, k) => near(angle(k), angle(0)));
  const began = stays[0]?.first === from && (stays.length > 2 || (unmoved && stays.length > 1)) && !stays.slice(1).some((stay) => near(stay.at, stays[0].at)) && (rest === undefined || !near(rest, stays[0].at)) ? stays.shift() : undefined;
  if (rest === undefined) {
    const time = new Map<number, number>();
    for (let k = began ? began.end : from; k < track.read.length; k += 1) time.set(Math.round(angle(k)), (time.get(Math.round(angle(k))) ?? 0) + (track.t[k] - track.t[k - 1]));
    // Where it stays for most of the time is where it rests. Plus nought: a rest a hair below nought is nought, and not minus nought.
    rest = (time.size ? [...time].reduce((a, b) => (b[1] > a[1] ? b : a))[0] : Math.round(angle(track.read.length - 1))) + 0;
  }
  const shutAt = rest;
  // The openings of its swing are counted from when it leaves the place it started from.
  const begin = began ? began.end : from;
  const pulls: [number, number | null][] = [];
  for (let k = begin; k < track.read.length; k += 1) {
    const away = Math.abs(angle(k) - shutAt) > VALVE_AWAY_DEG;
    const last = pulls[pulls.length - 1];
    if (away && (!last || last[1] !== null)) pulls.push([track.t[k], null]);
    else if (!away && last && last[1] === null) last[1] = track.t[k];
  }
  let start: Pick<Swings, "start"> = {};
  if (began && !near(began.at, shutAt)) {
    // Held there since it was first told, when it has not moved before. Going from there straight to where it is shut is the end of the same opening, and not one of its swing.
    const since = unmoved ? track.t[Math.max(0, track.read.findIndex((_, k) => told(k)))] : track.t[from];
    const straight = stays.length > 0 && near(stays[0].at, shutAt) && pulls.length > 0 && pulls[0][0] === track.t[begin] && pulls[0][1] !== null ? pulls.shift() : undefined;
    start = { start: { angle: began.at, seconds: (straight ? straight[1]! : track.t[begin]) - since } };
  }
  if (shut !== undefined) return { rest, ...said, ...(read ? { read } : {}), ...(open !== undefined ? { open } : {}), ...start, pulls };
  // Unless it stays as long somewhere else. The last stay is cut short by the end of the time followed, so the longest stay at each angle is what is compared, and not the sum.
  const longest = (wanted: (at: number) => boolean) => stays.filter((stay) => wanted(stay.at)).reduce((top, stay) => (stay.seconds > top.seconds ? { at: stay.at, seconds: stay.seconds } : top), { at: shutAt, seconds: 0 });
  const here = longest((at) => near(at, shutAt));
  const there = longest((at) => !near(at, shutAt));
  const even = there.seconds > 0 && Math.min(here.seconds, there.seconds) >= VALVE_EVEN * Math.max(here.seconds, there.seconds);
  return { rest, ...start, pulls, ...(even ? { even: { other: there.at, here: here.seconds, there: there.seconds } } : {}) };
}

const sizeOf = (outline: Outline): Msg => (outline.shape === "round" ? msg("project.sizeRound", { across: { mm: outline.size[1] }, long: { mm: outline.size[0] } }) : msg("project.size3", { a: { mm: outline.size[0] }, b: { mm: outline.size[1] }, c: { mm: outline.size[2] } }));
const roomOf = (hollow: Hollow): Msg => (hollow.shape === "tube" ? msg("project.sizeRound", { across: { mm: hollow.inside[0] }, long: { mm: hollow.inside[2] } }) : msg("project.size3", { a: { mm: hollow.inside[0] }, b: { mm: hollow.inside[1] }, c: { mm: hollow.inside[2] } }));

const isBattery = (part: CircuitPart) => part.values.charge !== undefined;
/** Hours one battery lasts when it gives this many amps all the time, from the charge it is set to. */
const lasts = (cell: CircuitPart, amps: number): number => (capacity(cell, amps) * Math.max(0, Math.min(100, cell.values.charge)) / 100) / amps;

/**
 * Tests a body, a circuit with its program, and how they are joined, as one thing.
 * `body` and `circuit` are the saved designs the project names, or null when they are gone. Never throws: what goes wrong inside becomes a finding.
 */
export async function testProject(project: Project, body: Design | null, circuit: Circuit | null, tools: Tools, options: Options = {}): Promise<ProjectReport> {
  const sections: Record<SectionId, Finding[]> = { body: [], circuit: [], together: [] };
  const seconds = options.seconds ?? FOLLOW_S;
  let resolved: Resolved | null = null;
  try { resolved = body && resolveDesign(body); } catch (error) { sections.body.push(fault("body", error)); }
  const hasVessel = Boolean(resolved && vesselBodies(resolved).length);
  // Pressure and spray are tests of a container. They belong to this project when a mover presses on one or opens one, or when a container was chosen for them in Build.
  // A tube that only houses the electronics is not failed for holding no pressure.
  const wet = Boolean(body) && (project.links.some((link) => link.does === "squeeze" || link.does === "valve") || body!.parts.some((part) => part.id === body!.tests.pressure.part));
  const bodyTests: BodyTestId[] = !body || !resolved ? [] : [...(body.parts.filter((part) => !part.hidden).length > 1 ? ["fit" as const] : []), "make", ...(body.parts.some((part) => part.id === body.tests.load.part) ? ["load" as const] : []), ...(hasVessel && wet ? ["pressure" as const, "spray" as const] : [])];
  // What comes out of the body is that of the opening as it is drawn. A spray test set in Build to look for the best opening, or for a wanted reach,
  // answers for an opening or a pressure that is not there: it stays Build's own answer, and no sum of the project is made with it.
  const asDrawn = (design: Design): Design => (design.tests.spray.mode === "now" ? design : { ...design, tests: { ...design.tests, spray: { ...design.tests.spray, mode: "now" } } });
  // A board whose program cannot be built does nothing. That is the one thing wrong: what the circuit would do then is not tested, so nothing that only follows from it is called a failure of its own.
  const unbuilt = (options.broken ?? []).filter((id) => circuit?.parts.some((part) => part.id === id));
  const runs = Boolean(circuit) && unbuilt.length === 0;
  const circuitTests: CircuitTestId[] = !circuit || !runs ? [] : ["work", "burn", ...(circuit.parts.some(isBattery) ? ["battery" as const] : [])];
  const of = bodyTests.length + circuitTests.length + (runs ? 2 : 0) + 1;
  let n = 0;
  const tell = (at: SectionId, key: string, vars?: Msg["vars"]) => { n += 1; try { tools.tell?.({ at, text: msg(key, vars), n: Math.min(n, of), of }); } catch { /* A page that cannot show progress must not stop the test. */ } };

  // 1. Each piece on its own.
  const bodySaid: Partial<Record<BodyTestId, BodyReport>> = {};
  for (const id of bodyTests) {
    tell("body", "project.step.test", { test: msg(`project.test.${id}`) });
    try {
      const report = await tools.bodyTest(body!, id);
      bodySaid[id] = report;
      sections.body.push(pieceFinding(`body.${id}`, id, report, "body", id === "spray" && body!.tests.spray.mode !== "now" ? [msg("project.spray.note.asSet")] : []));
    } catch (error) { sections.body.push(fault(`body.${id}`, error)); }
  }
  if (body && resolved && hasVessel && !wet) sections.body.push(found("body.dry", "ok", msg("project.body.dry")));
  const circuitSaid: Partial<Record<CircuitTestId, CircuitReport>> = {};
  for (const id of unbuilt) sections.circuit.push(found(`code.${id}`, "fail", msg("project.code.broken", { board: { part: id } }), "code"));
  if (unbuilt.length) sections.circuit.push(found("code.waits", "unknown", msg("project.code.waits.circuit", { board: { part: unbuilt[0] } }), "code"));
  for (const id of circuitTests) {
    tell("circuit", "project.step.test", { test: msg(`project.test.${id}`) });
    try {
      const report = await tools.circuitTest(circuit!, id);
      circuitSaid[id] = report;
      sections.circuit.push(pieceFinding(`circuit.${id}`, id, report, "circuit"));
    } catch (error) { sections.circuit.push(fault(`circuit.${id}`, error)); }
  }

  // 2. Together.
  const together = sections.together;
  if (!body) together.push(project.body ? found("gone.body", "fail", msg("project.gone.body"), "joined") : found("none.body", "unknown", msg("project.none.body"), "joined"));
  if (!circuit) together.push(project.circuit ? found("gone.circuit", "fail", msg("project.gone.circuit"), "joined") : found("none.circuit", "unknown", msg("project.none.circuit"), "joined"));
  const movers = circuit ? moversOf(circuit) : [];
  const nameOf = (id: string): string => body?.parts.find((part) => part.id === id)?.name ?? "?";
  const hollows = body && resolved ? hollowsOf(body, resolved) : [];
  const hollow = hollows.find((item) => item.id === project.sits) ?? null;
  if (body && project.sits && !body.parts.some((part) => part.id === project.sits)) together.push(found("gone.sits", "fail", msg("project.gone.sits"), "joined"));

  // Links that can be tried at all, with what each asks of its mover.
  interface Job { link: Link; mover: Mover; lever: Lever | null; needs: number | null; onBody: number | null; bar?: number; area?: number; vessel?: Vessel; chosen?: string; guessed?: boolean }
  const jobs: Job[] = [];
  if (circuit) {
    for (const link of project.links) {
      const mover = movers.find((item) => item.id === link.mover);
      const id = `link.${link.mover}`;
      if (!mover) { together.push(found(id, "fail", msg("project.gone.mover"), "joined")); continue; }
      const who = { part: mover.id };
      if (link.does === "free") { together.push(found(id, "ok", msg("project.link.free", { mover: who }))); continue; }
      if (!body) continue;
      if (!link.part) { together.push(found(id, "unknown", msg("project.link.noPart", { mover: who }), "joined")); continue; }
      if (!body.parts.some((part) => part.id === link.part)) { together.push(found(id, "fail", msg("project.gone.part", { mover: who }), "joined")); continue; }
      const part = nameOf(link.part);
      try {
        if (link.does === "valve" || link.does === "squeeze") {
          // The container this mover works on: the one the link names when the pressure test knows it, else the one that test is set to.
          const chosen = resolved && vesselBodies(resolved).some((item) => item.id === link.part) ? link.part : body.tests.pressure.part;
          const vessel = resolved ? findVessel(body, resolved, chosen) : null;
          // When a way out is open can be said without a container. How much comes out cannot.
          if (link.does === "valve") { jobs.push({ link, mover, lever: null, needs: null, onBody: null, ...(vessel && "vessel" in vessel ? { vessel: vessel.vessel, chosen: vessel.vessel.body.id } : {}) }); continue; }
          if (!vessel || !("vessel" in vessel)) { together.push(found(id, "unknown", msg("project.squeeze.noVessel", { part }), "joined", { open: "build", ...(vessel ? { notes: [vessel.problem.text] } : {}) })); continue; }
          const lever = leverOf(link, mover, "push");
          if (!lever) { together.push(found(id, "unknown", msg("project.link.noArm", { mover: who }), "joined")); continue; }
          const bore = link.bore ?? 2 * vessel.vessel.inner;
          const area = (Math.PI / 4) * bore ** 2;
          // 1 bar is 0.1 N on each mm².
          const onBody = body.tests.pressure.bar * 0.1 * area;
          jobs.push({ link: { ...link, bore }, mover, lever, needs: lever.toMover(onBody), onBody, bar: body.tests.pressure.bar, area, vessel: vessel.vessel, chosen: vessel.vessel.body.id, guessed: link.bore === undefined });
          continue;
        }
        const twists = body.tests.load.way === "twist";
        if (link.does === "push" && twists) { together.push(found(id, "unknown", msg("project.link.noPush", { part }), "joined", { open: "build" })); continue; }
        if (link.does === "twist" && (!twists || !(Number(body.tests.load.turn) > 0))) { together.push(found(id, "unknown", msg("project.link.noTwist", { part }), "joined", { open: "build" })); continue; }
        const lever = leverOf(link, mover, link.does);
        if (!lever) { together.push(found(id, "unknown", msg(link.does === "push" ? "project.link.noArm" : "project.link.noArmTwist", { mover: who }), "joined")); continue; }
        const onBody = link.does === "push" ? body.tests.load.kg * G : Number(body.tests.load.turn);
        jobs.push({ link, mover, lever, needs: lever.toMover(onBody), onBody });
      } catch (error) { together.push(fault(id, error)); }
    }
    for (const mover of movers) if (!project.links.some((link) => link.mover === mover.id)) together.push(found(`link.${mover.id}`, "ok", msg("project.link.free", { mover: { part: mover.id } })));
  }

  // The circuit with its program: once doing its jobs, and once with every joined mover held still, to see the most each gives.
  let follow: Followed | null = null;
  let held: Followed | null = null;
  const most = new Map(movers.flatMap((mover) => (mover.most === null ? [] : [[mover.id, mover.most] as const])));
  const pushing = jobs.filter((job) => job.needs !== null && job.mover.most !== null);
  const loads = new Map(pushing.map((job) => [job.mover.id, job.needs!]));
  if (circuit && !runs) together.push(found("code.waits.together", "unknown", msg("project.code.waits.together", { board: { part: unbuilt[0] } }), "code"));
  if (circuit && runs) {
    tell("together", "project.step.follow", { seconds });
    try {
      follow = await tools.follow(loaded(circuit, loads, new Set(), most), seconds);
      if (!follow.finished) together.push(found("follow", "unknown", msg("project.follow.unfinished", { seconds: follow.seconds }), "limit"));
    } catch (error) { together.push(fault("follow", error)); }
    tell("together", "project.step.held");
    if (follow && pushing.length) {
      try { held = await tools.follow(loaded(circuit, new Map(), new Set(pushing.map((job) => job.mover.id)), most), seconds); } catch (error) { together.push(fault("held", error)); }
    }
  }
  tell("together", "project.step.together");

  /** How the circuit was run, for whoever reads an answer that rests on it. */
  const followNote = () => {
    const vars = { seconds: follow?.seconds ?? seconds };
    if (!follow?.pressed) return msg("project.follow.noteAlone", vars);
    if (!follow.inTurn) return msg("project.follow.note", vars);
    return msg(follow.inTurn < follow.inputs ? "project.follow.noteSome" : "project.follow.noteTurns", { ...vars, count: follow.inTurn, of: follow.inputs });
  };
  const coded = () => Boolean(follow?.coded);
  /** Why a mover that never got going did not: the work test knows best, and what the program did with its pins says the rest. */
  const never = (mover: Mover): Finding => {
    const id = mover.id;
    const who = { part: id };
    // A program that had not got through its loop once by the end has not shown what it does. Not seen is another thing than not done.
    if (follow?.coded && follow.rounds !== null && follow.rounds < 1) return found(`link.${id}`, "unknown", msg("project.link.never.waiting", { mover: who, seconds: follow.seconds }), "limit", { open: "circuits", notes: [followNote()] });
    const where = circuitSaid.work?.findings.find((item) => item.part === id && item.where)?.where;
    // One with a signal wire has current all the time. What it lacks is being told where to go.
    if (mover.behaviour === "servo") return found(`link.${id}`, "fail", msg("project.link.never.signal", { mover: who }), (where ? where === "code" : coded()) ? "code" : "circuit", { notes: [followNote()] });
    const code = where ? where === "code" : Boolean(follow?.coded && !follow.drove);
    return found(`link.${id}`, "fail", msg(code ? "project.link.never.code" : follow?.coded ? "project.link.never.circuit" : "project.link.never.plain", { mover: who }), code ? "code" : "circuit", { notes: [followNote()] });
  };
  /** A weight that hangs on a mover that goes round turns it backwards when it is too weak. */
  const hangs = (mover: Mover, circuit: Circuit) => (mover.behaviour === "turns" || mover.behaviour === "three") && circuit.parts.find((part) => part.id === mover.id)?.options.pull === "weighs";
  /** It did its job against this much: it moved, kept its place, did not break, and was not just dragged round by its load. */
  const didIt = (run: Followed, mover: Mover, circuit: Circuit, needs: number): boolean => {
    const track = run.movers[mover.id];
    if (!track || !((track.most.did ?? 0) >= 1) || (track.most.slips ?? 0) > 0 || run.broke.includes(mover.id)) return false;
    return !hangs(mover, circuit) || droveDeg(track, needs) >= FORWARD_DEG;
  };
  /** Who sets how fast a mover goes, and so who has to change when it goes too fast or too slowly. */
  const pace = (): Blame => (coded() ? "code" : "circuit");

  const tryJob = async (job: Job, body: Design, circuit: Circuit, follow: Followed): Promise<void> => {
    const { link, mover, lever } = job;
    const id = `link.${mover.id}`;
    const who = { part: mover.id };
    const part = nameOf(link.part!);
    const track = follow.movers[mover.id];
    try {
      if (follow.broke.includes(mover.id)) { together.push(found(id, "fail", msg("project.link.broke", { mover: who }), "circuit")); return; }
      if (!track) { together.push(found(id, "unknown", msg("project.follow.unfinished", { seconds: follow.seconds }), "limit")); return; }

      if (link.does === "valve") {
        const servo = mover.behaviour === "servo";
        if (!mover.pulls && !servo) { together.push(found(id, "unknown", msg("project.valve.kind", { mover: who }), "limit", { open: "circuits" })); return; }
        // A program counts 180° for the whole swing of a servo. The shaft of this one may turn less or more for it.
        const range = Number(mover.own?.numbers.far) > 0 ? Number(mover.own!.numbers.far) : 180;
        const swings = servo ? servoOpens(track, link.shut, range) : null;
        if (servo && !swings) { together.push(never(mover)); return; }
        // It stays as long at one end as at the other. Which of the two shuts the way out is not in the circuit: it is in how the mover is built on, and only the maker knows.
        if (swings?.even) {
          together.push(found(id, "unknown", msg("project.valve.even", { mover: who, a: swings.rest, b: swings.even.other, seconds: swings.even.here, other: swings.even.there }), "joined", { open: "project", numbers: [figure("stays", msg("project.stays", { angle: swings.rest, seconds: amount(swings.even.here, "s") })), figure("staysToo", msg("project.stays", { angle: swings.even.other, seconds: amount(swings.even.there, "s") }))], notes: [followNote(), msg("project.valve.note.even", { share: 100 * VALVE_EVEN })] }));
          return;
        }
        const pulls: [number, number | null][] = swings ? swings.pulls : track.pulls;
        const restFigure: Figure[] = swings ? [figure(swings.said !== undefined ? "shut" : "rest", amount(swings.rest, "°"))] : [];
        // Which of the two angles the one typed in was taken for: the shaft's own, as this report gives it, or the one a program writes.
        const readNote: Msg[] = swings?.read && swings.said !== undefined
          ? [swings.read.as === "program" ? msg("project.valve.note.read.program", { said: swings.said, at: Math.round((swings.said / 180) * range) + 0, range }) : msg("project.valve.note.read.shaft", { said: swings.said, other: swings.read.other })]
          : [];
        if (swings?.open !== undefined) {
          // It never moves, and where it stands is not where it is shut by either reading of the angle that was typed in.
          together.push(found(id, "fail", msg("project.valve.open", { mover: who, angle: swings.open, shut: swings.rest }), pace(), { numbers: [figure("stands", amount(swings.open, "°")), ...restFigure], notes: [followNote(), ...readNote] }));
          return;
        }
        // Held away from where it is shut before the program first sends it there: that is an opening too, once, and it is told by itself.
        const begun = swings?.start;
        if (begun) together.push(found(`${id}.start`, "warn", msg("project.valve.start", { mover: who, angle: begun.angle, seconds: begun.seconds, rest: swings.rest }), pace(), { numbers: [figure("start", msg("project.stays", { angle: begun.angle, seconds: amount(begun.seconds, "s") })), ...restFigure], notes: [followNote()] }));
        if (!pulls.length) {
          // A mover that is held at one angle is strong enough. It is the program, or what drives its signal, that never sends it anywhere else.
          together.push(swings ? found(id, "fail", begun ? msg("project.valve.stillAfter", { mover: who, angle: swings.rest, start: begun.angle }) : msg("project.valve.still", { mover: who, angle: swings.rest }), pace(), { numbers: restFigure, notes: [followNote(), ...readNote] })
            : track.on || (track.most.did ?? 0) >= 1 ? found(id, "fail", msg("project.valve.weak", { mover: who }), "circuit", { notes: [followNote()] }) : never(mover));
          return;
        }
        const done = pulls.filter((pull): pull is [number, number] => pull[1] !== null);
        // The time followed can end in the middle of an opening. It only "stays open" when it has been open for clearly longer than the openings that did end.
        const last = pulls[pulls.length - 1];
        const stays = last[1] === null && (!done.length || follow.seconds - last[0] > 1.25 * Math.max(...done.map(([from, to]) => to - from)));
        const each = done.length ? done.reduce((sum, [from, to]) => sum + (to - from), 0) / done.length : follow.seconds - pulls[0][0];
        const numbers: Figure[] = [figure("open", amount(each, "s")), ...restFigure];
        const notes: Msg[] = [followNote(), swings?.said !== undefined ? msg("project.valve.note.shut", { angle: swings.rest, said: swings.said, away: VALVE_AWAY_DEG }) : msg(swings ? "project.valve.note.rest" : "project.valve.note.ideal", swings ? { angle: swings.rest, away: VALVE_AWAY_DEG } : undefined), ...readNote, ...(begun ? [msg("project.valve.note.start", { angle: begun.angle, seconds: begun.seconds })] : [])];
        const { vessel, chosen } = job;
        if (!vessel || !chosen) {
          notes.push(msg("project.valve.note.noVessel", { part }));
          together.push(stays ? found(id, "warn", msg("project.valve.stays", { mover: who, seconds: follow.seconds }), pace(), { numbers, notes }) : found(id, "ok", msg("project.valve.ok", { mover: who, seconds: each }), undefined, { numbers, notes }));
          return;
        }
        const container = vessel.body.part.name;
        // What comes out is that of the opening as it is drawn, on the container this mover opens, at the pressure the pressure test is set to.
        const builtFor = resolved ? findVessel(body, resolved, body.tests.pressure.part) : null;
        const own = Boolean(builtFor && "vessel" in builtFor && builtFor.vessel.body.id === chosen);
        const at: Design = asDrawn({ ...body, tests: { ...body.tests, pressure: { ...body.tests.pressure, part: chosen } } });
        const spray: Sprayed = own && bodySaid.spray && body.tests.spray.mode === "now" ? bodySaid.spray : await tools.bodyTest(at, "spray");
        if (!(own && bodySaid.pressure)) {
          const pressure = await tools.bodyTest(at, "pressure");
          const bar = body.tests.pressure.bar;
          together.push(found(`${id}.pressure`, pressure.verdict === "pass" ? "ok" : pressure.verdict === "fail" ? "fail" : "unknown", msg(pressure.verdict === "fail" ? "project.squeeze.bursts" : pressure.verdict === "pass" ? "project.squeeze.holds" : "project.squeeze.unsure", { bar, says: pressure.headline }), pressure.verdict === "pass" ? undefined : pressure.verdict === "fail" ? "body" : pressure.blame === "fault" ? "fault" : "limit", { ...(pressure.numbers.length ? { numbers: pressure.numbers } : {}), ...(pressure.verdict === "pass" ? {} : { open: "build" as const }) }));
        }
        const jet = spray.verdict !== "fail" ? spray.jet : undefined;
        const fill = vessel.volumeMl;
        const dose = jet && jet.mlPerS > 0 ? jet.mlPerS * each : null;
        if (dose !== null) { numbers.push(figure("rate", msg("build.unit.mlPerS", { n: jet!.mlPerS })), figure("dose", msg("build.unit.ml", { n: Math.min(dose, fill) })), figure("contains", msg("build.unit.ml", { n: fill }))); notes.push(msg("project.valve.note.falls")); if (body.tests.spray.mode !== "now") notes.push(msg("project.valve.note.asDrawn")); } else notes.push(msg("project.valve.note.noJet", { says: spray.headline }));
        // More than the container holds cannot come out of it: it is empty before the mover lets go.
        const empties = dose !== null && dose > fill;
        const fills = dose !== null && !empties ? fill / dose : null;
        if (fills !== null) numbers.push(figure("fills", number(Math.floor(fills))));
        if (empties) numbers.push(figure("empties", amount(fill / jet!.mlPerS, "s")));
        // One charge, if it were used again and again the way it was followed: the battery test knows what a full battery holds.
        const cells = circuit.parts.filter(isBattery).filter((cell) => (follow.drawn[cell.id] ?? 0) > 0);
        if (cells.length && !stays) {
          const hours = Math.min(...cells.map((cell) => lasts(cell, follow.drawn[cell.id])));
          numbers.push(figure("charge", number(Math.floor((hours * 3600) / follow.seconds))));
          notes.push(msg("project.valve.note.charge", { seconds: follow.seconds }));
        }
        if (stays) together.push(found(id, "warn", msg("project.valve.stays", { mover: who, seconds: follow.seconds }), pace(), { numbers, notes }));
        else if (empties) together.push(found(id, "warn", msg("project.valve.empties", { mover: who, part: container, seconds: each, rate: jet!.mlPerS, holds: fill, after: fill / jet!.mlPerS }), pace(), { numbers, notes }));
        else together.push(found(id, "ok", fills !== null ? msg("project.valve.dose", { mover: who, seconds: each, ml: dose!, times: Math.floor(fills) }) : msg("project.valve.ok", { mover: who, seconds: each }), undefined, { numbers, notes }));
        return;
      }

      const unit = mover.unit;
      const needs = job.needs!;
      const key = outKey(mover);
      if (mover.most === null) {
        // From the catalogue: it says whether it moved, and nothing about how hard.
        const moved = track.on && ((track.most.pulled ?? 0) >= 1 || Math.abs(track.most.rpm ?? 0) > 0 || (track.most.moved ?? 0) > 0 || (track.most.holds ?? 0) >= 1);
        together.push(moved ? found(id, "unknown", msg("project.link.unknownForce", { mover: who, needs: { n: needs, u: unit } }), "limit", { open: "circuits", numbers: [figure("needs", amount(needs, unit))], notes: [followNote()] }) : never(mover));
        return;
      }
      // The most the sums give, held still. One that goes round is read held still and nowhere else: while it turns against a load, the rotor of a stepper
      // swings behind its field and for an instant pulls harder than it can press with, and how hard depends on the load. That would make what it gives,
      // and the pressure with the way out blocked, change with what was asked of it. What it may be planned with is no more than its data sheet allows.
      const still = held?.movers[mover.id]?.most[key] ?? 0;
      const stall = key === "torque" && still > 0 ? still : Math.max(track.most[key] ?? 0, still);
      const gives = mover.rated !== null ? Math.min(stall, mover.rated) : stall;
      const numbers: Figure[] = [figure("needs", amount(needs, unit)), figure("gives", amount(gives, unit)), ...throughFigure(lever!, link)];
      const notes: Msg[] = [followNote(), ...throughNotes(lever!, link), ...(gives < stall ? [msg("project.link.note.rated", { rated: { n: gives, u: unit }, stall: { n: stall, u: unit } })] : []), msg("project.link.note.rub")];
      // A pass is what the sentence says: it gives at least what the job takes, and it moved doing it.
      const did = needs <= mover.most && gives >= needs && didIt(follow, mover, circuit, needs);
      // It never got current, or one with a signal wire was never told where to go.
      // One that strains against more than it can move was told to go: it reads as jammed, and that is not the same as never switched on.
      const off = !track.on && !((track.most.did ?? 0) >= 1) && !((track.most.jammed ?? 0) >= 1);
      // Some give more held still than they carry while they run: a stepper loses its place, and a motor on a weak supply sags. Then the most it carries is looked for, in a few tries.
      let carried: number | null = null;
      if (!did && !off && gives >= needs && needs <= mover.most) {
        let [low, high] = [0, needs];
        for (let k = 0; k < CARRY_TRIES; k += 1) {
          const mid = (low + high) / 2;
          const tried = await tools.follow(loaded(circuit, new Map([...loads, [mover.id, mid]]), new Set(), most), seconds);
          if (didIt(tried, mover, circuit, mid)) low = mid; else high = mid;
        }
        carried = low;
        numbers.push(figure("carries", low > 0 ? amount(low, unit) : msg("project.lessThan", { n: { n: high, u: unit } })));
      }
      const carries = carried === null ? null : carried > 0 ? msg("project.about", { n: { n: carried, u: unit } }) : msg("project.lessThan", { n: { n: needs / 2 ** CARRY_TRIES, u: unit } });

      if (link.does === "squeeze") {
        const { area, vessel, chosen } = job as Required<Job>;
        const wanted = job.bar!;
        if (job.guessed) notes.push(msg("project.squeeze.note.bore", { bore: { mm: link.bore ?? 2 * vessel.inner } }));
        const at = (bar: number): Design => ({ ...body, tests: { ...body.tests, pressure: { ...body.tests.pressure, part: chosen, bar }, spray: { ...body.tests.spray, mode: "now" } } });
        const blocked = lever!.toBody(stall) / (0.1 * area);
        if (off) { together.push(never(mover)); return; }
        let reached = did ? wanted : Math.min(wanted, carried === null ? lever!.toBody(gives) / (0.1 * area) : lever!.toBody(carried) / (0.1 * area));
        if (!did && carries) together.push(found(id, "fail", msg("project.squeeze.slips", { mover: who, part, bar: wanted, needs: { n: needs, u: unit }, gives: { n: gives, u: unit }, carries, reached }), "circuit", { numbers: [...numbers, figure("bar", bars(reached))], notes }));
        else if (!did) together.push(found(id, "fail", msg("project.squeeze.weak", { mover: who, part, bar: wanted, needs: { n: needs, u: unit }, gives: { n: gives, u: unit }, reached }), "circuit", { numbers: [...numbers, figure("bar", bars(reached))], notes }));
        else together.push(found(id, "ok", msg("project.squeeze.ok", { mover: who, part, bar: wanted, needs: { n: needs, u: unit }, gives: { n: gives, u: unit } }), undefined, { numbers, notes }));
        // How fast the plunger goes sets how much comes out, and with that how much pressure it takes to get it out.
        const speedOf = (one: Track | undefined): number | null => {
          if (!one) return null;
          // One that goes steadily along a line. A plunger that snaps over once has no pace to speak of.
          if (mover.motion === "pushes") return mover.behaviour === "travels" ? steadyWay(one) : null;
          const rpm = steadyRpm(one);
          return rpm === null ? null : lever!.through === "screw" ? (rpm / 60) * link.lead! : lever!.through === "lever" ? (rpm / 60) * 2 * Math.PI * link.arm! : null;
        };
        const speed = did ? speedOf(track) : null;
        const flow = speed === null ? null : (speed * area) / 1000;
        const jetAt = (bar: number) => (runBody(at(bar), "spray", null) as Sprayed).jet?.mlPerS ?? null;
        /** The pressure at which this much gets out through the way out, looked for between two pressures. */
        const barFor = (wants: number, from: number, to: number): number => {
          let [low, high] = [from, to];
          for (let k = 0; k < 40; k += 1) { const mid = (low + high) / 2; if ((jetAt(mid) ?? Infinity) > wants) high = mid; else low = mid; }
          return high;
        };
        let drips = false;
        // With a pace that asks for more pressure than was wanted: the least it can be, where the mover slows under the greater load.
        let least: number | null = null;
        if (flow !== null && flow > 0) {
          const full = jetAt(reached);
          const paceNumbers = [figure("speed", msg("project.perSecond", { n: { mm: speed! } })), figure("flow", msg("build.unit.mlPerS", { n: flow }))];
          if (full !== null && full > flow * SAME) {
            reached = barFor(flow, 0, reached);
            // So little pressure that the spray test finds no jet at all is said in words, not as a row of noughts.
            drips = reached < DRIP_BAR && runBody(at(reached), "spray", null).verdict !== "pass";
            together.push(found(`${id}.slow`, "warn", drips ? msg("project.squeeze.drips", { mover: who, flow, wanted }) : msg("project.squeeze.slow", { mover: who, flow, bar: reached, wanted }), "circuit", { numbers: [...paceNumbers, ...(drips ? [] : [figure("bar", bars(reached))]), figure("empties", amount((vessel.volumeMl / flow) / 3600, "h"))], notes: [...(mover.behaviour === "steps" ? [] : [msg("project.squeeze.note.atLeast", { wanted })]), msg("project.squeeze.note.ideal")] }));
          } else if (full !== null && flow > full * SAME) {
            // It pushes more in than gets out at the wanted pressure. The pressure then goes up, the mover slows under it, and it settles where as much gets out as is pushed in:
            // looked for in a few tries. Or the mover can press no harder before that, and it stalls or loses its place.
            let top = Math.max(reached, DRIP_BAR);
            for (let k = 0; k < 40 && (jetAt(top) ?? Infinity) < flow; k += 1) top *= 2;
            const fast = barFor(flow, reached, top);
            let [low, high] = [reached, Math.min(fast, blocked)];
            // Whether the upper end is a pressure it cannot press against at all, and not one where it only got slower than the way out.
            let gaveUp = high < fast;
            for (let k = 0; k < PACE_TRIES; k += 1) {
              const mid = (low + high) / 2;
              const load = lever!.toMover(mid * 0.1 * area);
              let can = load <= mover.most && load <= gives;
              let pushed = 0;
              if (can) {
                const tried = await tools.follow(loaded(circuit, new Map([...loads, [mover.id, load]]), new Set(), most), seconds);
                can = didIt(tried, mover, circuit, load);
                pushed = ((can ? speedOf(tried.movers[mover.id]) : null) ?? 0) * area / 1000;
              }
              if (can && pushed > (jetAt(mid) ?? Infinity)) low = mid;
              else { high = mid; gaveUp = !can; }
            }
            least = low;
            reached = high;
            const fastNumbers = [...paceNumbers, figure("barNeeded", bars(fast)), figure(gaveUp ? "givesUp" : "settles", msg("project.range", { low: bars(low), high: bars(high) })), figure("blocked", bars(blocked))];
            const fastNotes = [msg("project.squeeze.note.settles", { tries: PACE_TRIES }), msg("project.squeeze.note.ideal")];
            together.push(gaveUp ? found(`${id}.fast`, "fail", msg("project.squeeze.stalls", { mover: who, flow, wanted, bar: fast, low, most: high }), pace(), { numbers: fastNumbers, notes: fastNotes })
              : found(`${id}.fast`, "warn", msg("project.squeeze.fast", { mover: who, flow, wanted, low, bar: high }), pace(), { numbers: fastNumbers, notes: fastNotes }));
          }
        } else if (flow === null) notes.push(msg("project.squeeze.note.speed"));
        const lower = reached < wanted * 0.999;
        const higher = reached > wanted * 1.001;
        if (reached > 0 && !drips) {
          const pressure = await tools.bodyTest(at(reached), "pressure");
          // The container holds what was asked of it. More than that is this mover's pace, and the finding above says so.
          const numbers = pressure.numbers.length ? { numbers: pressure.numbers } : {};
          const eased = pressure.verdict === "fail" && least !== null && least < reached ? await tools.bodyTest(at(least), "pressure") : null;
          if (eased && eased.verdict === "pass") together.push(found(`${id}.pressure`, "unknown", msg("project.squeeze.between", { low: least!, high: reached, says: pressure.headline }), "limit", { ...numbers, open: "build" }));
          else together.push(found(`${id}.pressure`, pressure.verdict === "pass" ? "ok" : pressure.verdict === "fail" ? "fail" : "unknown", msg(pressure.verdict === "fail" ? "project.squeeze.bursts" : pressure.verdict === "pass" ? "project.squeeze.holds" : "project.squeeze.unsure", { bar: reached, says: pressure.headline }), pressure.verdict === "pass" ? undefined : pressure.verdict === "fail" ? (higher ? pace() : "body") : pressure.blame === "fault" ? "fault" : "limit", { ...numbers, ...(pressure.verdict === "pass" ? {} : { open: higher && pressure.verdict === "fail" ? "circuits" as const : "build" as const }) }));
          const spray = await tools.bodyTest(at(reached), "spray");
          // With another pressure than was asked for, a poor jet is this mover's doing, and the finding above already says so.
          const level: Level = spray.verdict === "pass" ? "ok" : spray.verdict === "unknown" ? "unknown" : lower || higher ? "warn" : "fail";
          together.push(found(`${id}.spray`, level, msg("project.squeeze.jet", { bar: reached, says: spray.headline }), level === "ok" ? undefined : level === "unknown" ? (spray.blame === "fault" ? "fault" : "limit") : lower || higher ? pace() : "body", spray.numbers.length ? { numbers: spray.numbers } : {}));
        }
        // Held still, as with the way out blocked, it presses as hard as it can.
        if (blocked > Math.max(reached, did ? wanted : 0) * 1.05) {
          const shut = await tools.bodyTest(at(blocked), "pressure");
          together.push(shut.verdict === "pass" ? found(`${id}.blocked`, "ok", msg("project.squeeze.blocked.holds", { mover: who, bar: blocked }))
            : shut.verdict === "fail" ? found(`${id}.blocked`, "warn", msg("project.squeeze.blocked.bursts", { mover: who, bar: blocked, says: shut.headline }), "body", { ...(shut.numbers.length ? { numbers: shut.numbers } : {}) })
            : found(`${id}.blocked`, "unknown", msg("project.squeeze.blocked.unsure", { mover: who, bar: blocked, says: shut.headline }), shut.blame === "fault" ? "fault" : "limit"));
        }
        return;
      }

      // Push or twist.
      const twists = link.does === "twist";
      const words = twists ? "twist" : "push";
      if (off) { together.push(never(mover)); return; }
      if (!did && carries) together.push(found(id, "fail", msg(`project.${words}.slips`, { mover: who, part, needs: { n: needs, u: unit }, gives: { n: gives, u: unit }, carries }), "circuit", { numbers, notes }));
      else if (!did) together.push(found(id, "fail", msg(`project.${words}.weak`, { mover: who, part, needs: { n: needs, u: unit }, gives: { n: gives, u: unit } }), "circuit", { numbers, notes }));
      else together.push(found(id, "ok", msg(`project.${words}.ok`, { mover: who, part, needs: { n: needs, u: unit }, gives: { n: gives, u: unit } }), undefined, { numbers, notes }));
      // A push goes the way the link says. Left out, it goes the way the strength test is set in Build, and the answer says so.
      const way = twists ? undefined : link.way;
      const pushed = (kg: number): Design => ({ ...body, tests: { ...body.tests, load: { ...body.tests.load, part: link.part!, kg, ...(way ? { way } : {}) } } });
      const twisted = (turn: number): Design => ({ ...body, tests: { ...body.tests, load: { ...body.tests.load, part: link.part!, way: "twist" as const, turn } } });
      const wayFigure: Figure[] = way ? [figure("way", msg(`build.test.way.${way}`))] : [];
      const elsewhere = link.part !== body.tests.load.part;
      const otherNote = elsewhere ? [msg("project.takes.note.other", { other: nameOf(body.tests.load.part) })] : [];
      // What it takes to move the part is a number from Build's strength test, and that test tried it on its own part, its own way.
      // On another part, or the same part pushed another way, the part has to hold it too.
      // A pass there that says "count on less" is judged here by the lower weight: the part has to hold what moves it.
      const said = bodySaid.load && !elsewhere && !(way !== undefined && way !== (body.tests.load.way ?? "bottom")) ? bodySaid.load : undefined;
      if (!said || lowerOf(said) !== undefined) {
        const moved = said ?? await tools.bodyTest(twists ? twisted(Number(body.tests.load.turn)) : pushed(body.tests.load.kg), "load");
        const takes = twists ? { n: Number(body.tests.load.turn), u: "N·m" as const } : { n: body.tests.load.kg * G, u: "N" as const };
        const more = { numbers: [...wayFigure, ...moved.numbers], ...(otherNote.length ? { notes: otherNote } : {}) };
        const lower = lowerOf(moved);
        together.push(lower !== undefined ? found(`${id}.takes`, "fail", twists ? msg("project.twist.breaks", { part, force: takes, says: moved.headline }) : msg("project.push.lower", { part, force: takes, lower: { n: lower * G, u: "N" } }), "body", { ...more, notes: [...otherNote, ...moved.notes], open: "build" })
          : moved.verdict === "pass" ? found(`${id}.takes`, "ok", msg(`project.${words}.holds`, { part, force: takes }), undefined, more)
          : moved.verdict === "fail" ? found(`${id}.takes`, "fail", msg(`project.${words}.breaks`, { part, force: takes, says: moved.headline }), "body", { ...more, open: "build" })
          : found(`${id}.takes`, "unknown", msg(`project.${words}.unsure`, { part, force: takes, says: moved.headline }), moved.blame === "fault" ? "fault" : "limit", { numbers: wayFigure, ...(otherNote.length ? { notes: otherNote } : {}) }));
      }
      if (!(stall > 0)) return;
      // The most it gives, held still, goes into the strength test of the part it works on.
      const onPart = lever!.toBody(stall);
      const force = twists ? { n: onPart, u: "N·m" as const } : { n: onPart, u: "N" as const };
      const strength = await tools.bodyTest(twists ? twisted(onPart) : pushed(onPart / G), "load");
      const jamNotes = [...(!twists && !way ? [msg("project.jam.note.way")] : []), ...otherNote, msg(circuit.tests.burn.jam ? "project.jam.note.burn" : "project.jam.note.noBurn")];
      const jamNumbers = wayFigure.length + strength.numbers.length ? { numbers: [...wayFigure, ...strength.numbers] } : {};
      const least = lowerOf(strength);
      together.push(least !== undefined ? found(`${id}.jam`, "warn", twists ? msg("project.jam.breaks", { mover: who, part, force, says: strength.headline }) : msg("project.jam.lower", { mover: who, part, force, lower: { n: least * G, u: "N" } }), "body", { notes: [...jamNotes, ...strength.notes], ...jamNumbers })
        : strength.verdict === "pass" ? found(`${id}.jam`, "ok", msg("project.jam.holds", { mover: who, part, force }), undefined, { notes: jamNotes, ...jamNumbers })
        : strength.verdict === "fail" ? found(`${id}.jam`, "warn", msg("project.jam.breaks", { mover: who, part, force, says: strength.headline }), "body", { notes: jamNotes, ...jamNumbers })
        : found(`${id}.jam`, "unknown", msg("project.jam.unsure", { mover: who, part, force, says: strength.headline }), strength.blame === "fault" ? "fault" : "limit", { notes: jamNotes }));
    } catch (error) { together.push(fault(id, error)); }
  };
  if (follow && circuit && body) for (const job of jobs) await tryJob(job, body, circuit, follow);

  // Weight: the body by its volume, the electronics by what such parts usually weigh, and the liquid that fills the container.
  if (body || circuit) {
    try {
      const unsure: string[] = [];
      let [bodyG, partsG, fluidG] = [0, 0, 0];
      const notes: Msg[] = [];
      if (body) {
        const volumes = await tools.volumes(body);
        for (const part of body.parts) {
          if (part.hidden) continue;
          const density = stockOf(body, part)?.density;
          const volume = volumes[part.id];
          if (!density || volume === undefined) unsure.push(part.name);
          else bodyG += (volume / 1000) * density;
        }
        if (body.parts.some((part) => !part.hidden && part.hollowInfill)) notes.push(msg("project.weight.note.solid"));
        const vessel = resolved && hasVessel ? findVessel(body, resolved, body.tests.pressure.part) : null;
        const fluid = fluidById(body, body.tests.spray.fluid);
        if (vessel && "vessel" in vessel && fluid) fluidG = (vessel.vessel.volumeMl * fluid.densityKgM3) / 1000;
      }
      if (circuit) {
        for (const part of circuit.parts) {
          const typical = typicalOf(circuit, part, partDef(part.kind, circuit.own)?.group);
          if (typical === "outside") continue;
          if (!typical) unsure.push(circuit.own.find((own) => `own:${own.id}` === part.kind)?.name ?? part.name ?? part.kind);
          else partsG += typical.grams;
        }
        notes.push(msg("project.weight.note.typical"));
      }
      const total = bodyG + partsG + fluidG;
      const numbers = [figure("body", grams(bodyG)), figure("electronics", grams(partsG)), figure("fluid", grams(fluidG)), figure("total", grams(total))];
      // Nothing else in the test rests on the weight. Where it is not all known that is said here, on its own line, and it does not make the whole answer "cannot tell".
      together.push(unsure.length ? found("weight", "unknown", msg("project.weight.unsure", { total: grams(total), count: unsure.length, names: unsure.slice(0, 4).join(", ") }), "limit", { numbers, notes: [...notes, msg("project.weight.note.aside")], aside: true })
        : found("weight", "ok", msg("project.weight.ok", { total: grams(total), body: grams(bodyG), electronics: grams(partsG), fluid: grams(fluidG) }), undefined, { numbers, notes }));
    } catch (error) { together.push(fault("weight", error)); }
  }

  // Room: the boards and batteries against the inside of the part they sit in.
  if (body && circuit && project.sits && body.parts.some((part) => part.id === project.sits)) {
    try {
      const part = nameOf(project.sits);
      if (!hollow) together.push(found("room", "fail", msg("project.room.notHollow", { part }), "joined"));
      else {
        const things: { name: Msg["vars"]; outline: Outline }[] = [];
        for (const one of circuit.parts) {
          const typical = typicalOf(circuit, one, partDef(one.kind, circuit.own)?.group);
          if (typical && typical !== "outside" && typical.outline) things.push({ name: { thing: { part: one.id } }, outline: typical.outline });
        }
        for (const board of circuit.boards ?? []) things.push({ name: { thing: msg("project.thing.board") }, outline: { shape: "block", size: [board.size[0], board.shape === "round" ? board.size[0] : board.size[1], board.thick] } });
        things.sort((a, b) => boxOf(b.outline) - boxOf(a.outline));
        // Each by itself first: along the walls on any of its sides, and where that fails, at a slant.
        const alone = things.map((thing) => ({ thing, goes: goesIn(thing.outline, hollow) }));
        const out = alone.find((one) => one.goes === "no")?.thing;
        const close = alone.find((one) => one.goes === "unknown")?.thing;
        const slanted = alone.find((one) => one.goes === "slant")?.thing;
        const taken = things.reduce((sum, thing) => sum + boxOf(thing.outline), 0) / hollow.volume;
        const numbers = [figure("room", roomOf(hollow)), ...(things.length ? [figure("largest", sizeOf(things[0].outline))] : []), ...(things.length > 1 ? [figure("next", sizeOf(things[1].outline))] : []), figure("things", number(things.length)), figure("used", amount(taken * 100, "%"))];
        const notes = [msg("project.room.note")];
        if (!things.length) together.push(found("room", "unknown", msg("project.room.nothing", { part }), "limit", { notes }));
        else if (out) together.push(found("room", "fail", msg("project.room.no", { ...out.name, part, size: sizeOf(out.outline), room: roomOf(hollow) }), "body", { numbers, notes }));
        // So close at a slant that it cannot be told: that is not "it does not go in".
        else if (close) together.push(found("room", "unknown", msg("project.room.close", { ...close.name, part, size: sizeOf(close.outline), room: roomOf(hollow) }), "limit", { numbers, notes, open: "build" }));
        // A way to lay it at a slant was found, so it goes in. With others beside it, slanted lay-outs are not tried.
        else if (slanted) together.push(things.length === 1 ? found("room", "warn", msg("project.room.slant", { ...slanted.name, part, size: sizeOf(slanted.outline), room: roomOf(hollow) }), "body", { numbers, notes })
          : found("room", "unknown", msg("project.room.slantMore", { ...slanted.name, part, count: things.length, room: roomOf(hollow) }), "limit", { numbers, notes, open: "build" }));
        else {
          // Each one going in by itself is not all of them going in. A lay-out that was found is a real one; where none was found, that is said.
          const all = goesInTogether(things.map((thing) => thing.outline), hollow);
          const vars = { part, share: taken * 100, count: things.length, room: roomOf(hollow) };
          together.push(all === "no" ? found("room", "fail", msg("project.room.notTogether", vars), "body", { numbers, notes })
            : all === "unknown" ? found("room", "unknown", msg("project.room.unsure", vars), "limit", { numbers, notes, open: "build" })
            : taken > ROOM_SHARE ? found("room", "warn", msg("project.room.tight", vars), "body", { numbers, notes })
            : found("room", "ok", msg("project.room.ok", vars), undefined, { numbers, notes }));
        }
      }
    } catch (error) { together.push(fault("room", error)); }
  }

  // Power: what it takes on average while it is used, and how long its battery gives that.
  const heat = follow ? Object.values(follow.heat).reduce((sum, watts) => sum + watts, 0) : 0;
  const watts = follow ? Math.max(follow.watts, heat) : 0;
  if (circuit && follow) {
    try {
      const notes = [followNote(), ...(follow.watts > 0 ? [] : [msg("project.power.note.board")])];
      const battery = circuitSaid.battery;
      const cells = circuit.parts.filter(isBattery);
      // The hours are those of the current its batteries really gave here, with the loads of this project. The one that runs out first sets them.
      const giving = cells.filter((cell) => (follow!.drawn[cell.id] ?? 0) > 1e-6);
      const first = giving.length ? giving.reduce((a, b) => (lasts(b, follow!.drawn[b.id]) < lasts(a, follow!.drawn[a.id]) ? b : a)) : null;
      const amps = first ? follow.drawn[first.id] : null;
      const hours = first ? lasts(first, amps!) : null;
      const numbers = [figure("watts", amount(watts, "W")), ...(first ? [figure("amps", amount(amps!, "A")), figure("store", amount((capacity(first, amps!) * first.values.charge) / 100, "Ah")), figure("hours", amount(hours!, "h"))] : [])];
      if (!cells.length) together.push(found("power", "ok", msg("project.power.plug", { watts: { n: watts, u: "W" } }), undefined, { numbers, notes }));
      else if (battery?.verdict === "fail") together.push(found("power", "fail", msg("project.power.says", { says: battery.headline }), "circuit", { numbers, notes, open: "circuits" }));
      else if (hours !== null) {
        // The battery test of Circuits ran the circuit as it is saved. Where its hours are others than these, the reader is told why.
        const alone = (battery?.numbers.find((item) => item.label.key.endsWith("battery.hours"))?.value.vars?.n ?? null) as { n: number; u: "h" } | null;
        const differs = alone !== null && typeof alone === "object" && "n" in alone && Math.abs(alone.n - hours) > 0.1 * hours;
        together.push(found("power", "ok", msg("project.power.battery", { hours: { n: hours, u: "h" }, watts: { n: watts, u: "W" }, amps: { n: amps!, u: "A" } }), undefined, { numbers, notes: [...notes, msg("project.power.note.here"), ...(differs ? [msg("project.power.note.alone", { hours: alone })] : [])] }));
      }
      else together.push(found("power", "unknown", msg("project.power.idle"), "limit", { numbers, notes, open: "circuits" }));
    } catch (error) { together.push(fault("power", error)); }
  }

  // Warmth, only where the electronics are shut in.
  if (body && circuit && follow && hollow?.closed) {
    try {
      const stock = stockOf(body, body.parts.find((part) => part.id === hollow.id)!);
      const part = hollow.name;
      const skin = hollow.skin / 1e6;
      const [high, low] = SKIN_W.map((each) => ROOM_C + watts / (each * skin));
      const notes = [msg("project.warm.note"), followNote()];
      const numbers = [figure("inside", amount(watts, "W")), figure("temp", msg("project.range", { low: amount(low, "°C"), high: amount(high, "°C") })), ...(stock?.softC ? [figure("soft", amount(stock.softC, "°C"))] : [])];
      if (!stock?.softC) together.push(found("warmth", "unknown", msg("project.warm.noMaterial", { part, low, high }), "limit", { numbers, notes, open: "build" }));
      else {
        const vars = { part, watts: { n: watts, u: "W" as const }, low, high, material: stock.name, soft: stock.softC };
        together.push(high > stock.softC ? found("warmth", "fail", msg("project.warm.fail", vars), "body", { numbers, notes }) : high > stock.softC - SOFT_NEAR ? found("warmth", "warn", msg("project.warm.near", vars), "body", { numbers, notes }) : found("warmth", "ok", msg("project.warm.ok", vars), undefined, { numbers, notes }));
      }
    } catch (error) { together.push(fault("warmth", error)); }
  }

  // 3. One verdict.
  const list: Section[] = (["body", "circuit", "together"] as const).map((id) => ({ id, findings: sections[id] }));
  return { verdict: verdictOf(list.flatMap((section) => section.findings)), sections: list };
}
