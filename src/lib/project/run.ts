import { fluidById, stockOf } from "../build/mixes";
import { resolveDesign, type Resolved } from "../build/resolve";
import { runTest as runBody } from "../build/tests";
import type { Design, TestId as BodyTestId, TestReport as BodyReport } from "../build/types";
import { findVessel, vesselBodies, type Vessel } from "../build/vessel";
import { partDef } from "../circuit/catalog";
import type { Circuit, CircuitPart, TestId as CircuitTestId, TestReport as CircuitReport } from "../circuit/types";
import { FOLLOW_S } from "./follow";
import { hollowsOf, type Hollow } from "./hollows";
import { moversOf, type Mover } from "./movers";
import { msg, type Blame, type Figure, type Finding, type Followed, type Level, type Link, type Msg, type Opens, type Project, type ProjectReport, type Section, type SectionId, type Tools, type Track } from "./types";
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

export interface Options {
  /** How long the circuit is followed, in seconds. A program that has not got round twice by then gets as long again. */
  seconds?: number;
  /** The boards whose program could not be built, by their ids. They run nothing, and the report says so. */
  broken?: string[];
}

type Says = BodyReport | CircuitReport;
const amount = (n: number, u: "N" | "N·m" | "g" | "kg" | "W" | "A" | "h" | "s" | "°C" | "%"): Msg => msg("project.amount", { n: { n, u } });
const number = (n: number): Msg => msg("project.amount", { n });
const bars = (n: number): Msg => msg("project.bar", { n });
const figure = (key: string, value: Msg): Figure => ({ label: msg(`project.n.${key}`), value });
const opens: Partial<Record<Blame, Opens>> = { body: "build", circuit: "circuits", code: "circuits", joined: "project" };
const found = (id: string, level: Level, text: Msg, blame?: Blame, more: Partial<Finding> = {}): Finding => ({ id, level, text, ...(blame ? { blame, ...(opens[blame] ? { open: opens[blame] } : {}) } : {}), ...more });
const fault = (id: string, error: unknown): Finding => found(id, "unknown", msg("project.fault", { detail: error instanceof Error ? error.message.slice(0, 160) : String(error).slice(0, 160) }), "fault");
const grams = (n: number): Msg => (n >= 1000 ? amount(n / 1000, "kg") : amount(n, "g"));

/** One test of one piece, as a finding: its headline, what it is unsure of, and its numbers. */
function pieceFinding(id: string, test: string, report: Says, piece: "body" | "circuit"): Finding {
  const troubles = report.findings.filter((item) => item.level !== "ok");
  const level: Level = report.verdict === "fail" ? "fail" : report.verdict === "unknown" ? "unknown" : troubles.some((item) => item.level === "warn") ? "warn" : "ok";
  const code = piece === "circuit" && troubles.length > 0 && (report as CircuitReport).findings.filter((item) => item.level === "fail" || item.level === "unknown").every((item) => item.where === "code") && (report as CircuitReport).findings.some((item) => item.where === "code" && item.level !== "ok");
  const blame: Blame | undefined = report.blame === "fault" ? "fault" : level === "fail" ? (code ? "code" : piece) : level === "unknown" ? (report.blame === "design" ? piece : "limit") : undefined;
  // What it is unsure of, and then how it was tried.
  const notes = [...troubles.map((item) => item.text).filter((text) => text.key !== report.headline.key || JSON.stringify(text.vars) !== JSON.stringify(report.headline.vars)), ...report.notes];
  return found(id, level, msg("project.says", { test: msg(`project.test.${test}`), says: report.headline }), blame, {
    open: piece === "body" ? "build" : "circuits",
    ...(report.numbers.length ? { numbers: report.numbers } : {}),
    ...(notes.length ? { notes } : {}),
  });
}

/** How a mover's force becomes the force on the body, and back. Null when a size is missing. */
interface Lever { toMover: (onBody: number) => number; toBody: (fromMover: number) => number; screw: boolean }
function leverOf(link: Link, mover: Mover, wants: "push" | "twist"): Lever | null {
  const [arm, lead] = [(link.arm ?? 0) / 1000, (link.lead ?? 0) / 1000];
  const same: Lever = { toMover: (n) => n, toBody: (n) => n, screw: false };
  if (wants === "push") {
    if (mover.motion === "pushes") return same;
    if (arm > 0) return { toMover: (force) => force * arm, toBody: (torque) => torque / arm, screw: false };
    if (lead > 0) return { toMover: (force) => (force * lead) / (2 * Math.PI * SCREW_KEEPS), toBody: (torque) => (torque * 2 * Math.PI * SCREW_KEEPS) / lead, screw: true };
    return null;
  }
  if (mover.motion === "turns") return same;
  return arm > 0 ? { toMover: (torque) => torque / arm, toBody: (force) => force * arm, screw: false } : null;
}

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
const didIt = (track: Track | undefined, follow: Followed, id: string) => Boolean(track) && (track!.most.did ?? 0) >= 1 && !((track!.most.slips ?? 0) > 0) && !follow.broke.includes(id);
/** Turns a minute, once it has got going: the second half of the time it was followed. */
const steadyRpm = (track: Track): number | null => {
  const late = track.read.slice(Math.floor(track.read.length / 2)).map((read) => read.rpm).filter((rpm): rpm is number => typeof rpm === "number");
  return late.length ? late.reduce((sum, rpm) => sum + Math.abs(rpm), 0) / late.length : null;
};

function fitsIn(outline: Outline, hollow: Hollow): boolean {
  const [a, b, c] = [...outline.size].sort((x, y) => y - x);
  if (hollow.shape === "box") {
    const [x, y, z] = [...hollow.inside].sort((p, q) => q - p);
    return a <= x && b <= y && c <= z;
  }
  const [bore, , long] = hollow.inside;
  if (outline.shape === "round") return (outline.size[0] <= long && outline.size[1] <= bore) || (outline.size[0] <= bore && Math.hypot(outline.size[0], outline.size[1]) <= bore && outline.size[1] <= long);
  // Any of its three edges may lie along the tube: the other two then have to fit across the bore, corner to corner.
  return [[a, b, c], [b, a, c], [c, a, b]].some(([along, p, q]) => along <= long && Math.hypot(p, q) <= bore);
}
const sizeOf = (outline: Outline): Msg => (outline.shape === "round" ? msg("project.sizeRound", { across: { mm: outline.size[1] }, long: { mm: outline.size[0] } }) : msg("project.size3", { a: { mm: outline.size[0] }, b: { mm: outline.size[1] }, c: { mm: outline.size[2] } }));
const roomOf = (hollow: Hollow): Msg => (hollow.shape === "tube" ? msg("project.sizeRound", { across: { mm: hollow.inside[0] }, long: { mm: hollow.inside[2] } }) : msg("project.size3", { a: { mm: hollow.inside[0] }, b: { mm: hollow.inside[1] }, c: { mm: hollow.inside[2] } }));

const isBattery = (part: CircuitPart) => part.values.charge !== undefined;
/** A number out of a report of Circuits, by the end of its label's key. */
const read = (report: CircuitReport | undefined, label: string): number | null => {
  const value = report?.numbers.find((item) => item.label.key.endsWith(label))?.value.vars?.n;
  return typeof value === "object" && value !== null && "u" in value ? value.n : null;
};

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
  const bodyTests: BodyTestId[] = !body || !resolved ? [] : [...(body.parts.filter((part) => !part.hidden).length > 1 ? ["fit" as const] : []), "make", ...(body.parts.some((part) => part.id === body.tests.load.part) ? ["load" as const] : []), ...(hasVessel ? ["pressure" as const, "spray" as const] : [])];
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
      sections.body.push(pieceFinding(`body.${id}`, id, report, "body"));
    } catch (error) { sections.body.push(fault(`body.${id}`, error)); }
  }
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
        if (link.does === "valve") { jobs.push({ link, mover, lever: null, needs: null, onBody: null }); continue; }
        if (link.does === "squeeze") {
          const chosen = resolved && vesselBodies(resolved).some((item) => item.id === link.part) ? link.part : body.tests.pressure.part;
          const vessel = resolved ? findVessel(body, resolved, chosen) : null;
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

  /** Why a mover that never got going did not: the work test knows best, and what the program did with its pins says the rest. */
  const never = (id: string): Finding => {
    const where = circuitSaid.work?.findings.find((item) => item.part === id && item.where)?.where;
    const code = where ? where === "code" : Boolean(follow?.coded && !follow.drove);
    return found(`link.${id}`, "fail", msg(code ? "project.link.never.code" : follow?.coded ? "project.link.never.circuit" : "project.link.never.plain", { mover: { part: id } }), code ? "code" : "circuit");
  };
  const followNote = () => msg(follow?.pressed ? "project.follow.note" : "project.follow.noteAlone", { seconds: follow?.seconds ?? seconds });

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
        // One with a signal wire has the way open while it is away from where it started.
        const pulls: [number, number | null][] = mover.pulls ? track.pulls : (() => {
          const out: [number, number | null][] = [];
          const start = track.read[0]?.angle ?? 0;
          track.read.forEach((now, k) => {
            const away = Math.abs((now.angle ?? start) - start) > 10;
            const open = out[out.length - 1];
            if (away && (!open || open[1] !== null)) out.push([track.t[k], null]);
            else if (!away && open && open[1] === null) open[1] = track.t[k];
          });
          return out;
        })();
        if (!pulls.length) { together.push(track.on || (track.most.did ?? 0) >= 1 ? found(id, "fail", msg("project.valve.weak", { mover: who }), "circuit") : never(mover.id)); return; }
        const done = pulls.filter((pull): pull is [number, number] => pull[1] !== null);
        const stays = pulls.some((pull) => pull[1] === null);
        const each = done.length ? done.reduce((sum, [from, to]) => sum + (to - from), 0) / done.length : follow.seconds - pulls[0][0];
        const jet = (bodySaid.spray as (BodyReport & { jet?: { mlPerS: number } }) | undefined)?.jet;
        const vessel = resolved && hasVessel ? findVessel(body, resolved, body.tests.pressure.part) : null;
        const fill = vessel && "vessel" in vessel ? vessel.vessel.volumeMl : null;
        const dose = jet && bodySaid.spray?.verdict !== "fail" ? jet.mlPerS * each : null;
        const numbers: Figure[] = [figure("open", amount(each, "s"))];
        const notes: Msg[] = [followNote(), msg("project.valve.note.ideal")];
        if (dose !== null) { numbers.push(figure("dose", msg("build.unit.ml", { n: dose }))); notes.push(msg("project.valve.note.falls")); } else notes.push(msg("project.valve.note.noJet"));
        const fills = dose !== null && fill !== null && dose > 0 ? fill / dose : null;
        if (fills !== null) numbers.push(figure("fills", number(Math.floor(fills))));
        // One charge, if it were used again and again the way it was followed: the battery test knows what a full battery holds.
        const [hours, on] = [read(circuitSaid.battery, "battery.hours"), read(circuitSaid.battery, "battery.on")];
        const drawn = circuit.parts.filter(isBattery).reduce((sum, cell) => Math.max(sum, follow.drawn[cell.id] ?? 0), 0);
        if (circuitSaid.battery?.verdict === "pass" && hours !== null && on !== null && drawn > 0 && !stays) {
          numbers.push(figure("charge", number(Math.floor((hours * on * 3600) / (drawn * follow.seconds)))));
          notes.push(msg("project.valve.note.charge", { seconds: follow.seconds }));
        }
        if (stays) together.push(found(id, "warn", msg("project.valve.stays", { mover: who, seconds: follow.seconds }), follow.coded ? "code" : "circuit", { numbers, notes }));
        else together.push(found(id, "ok", fills !== null ? msg("project.valve.dose", { mover: who, seconds: each, ml: dose!, times: Math.floor(fills) }) : msg("project.valve.ok", { mover: who, seconds: each }), undefined, { numbers, notes }));
        return;
      }

      const unit = mover.unit;
      const needs = job.needs!;
      const key = outKey(mover);
      if (mover.most === null) {
        // From the catalogue: it says whether it moved, and nothing about how hard.
        const moved = track.on && ((track.most.pulled ?? 0) >= 1 || Math.abs(track.most.rpm ?? 0) > 0 || (track.most.moved ?? 0) > 0 || (track.most.holds ?? 0) >= 1);
        together.push(moved ? found(id, "unknown", msg("project.link.unknownForce", { mover: who, needs: { n: needs, u: unit } }), "limit", { open: "circuits", numbers: [figure("needs", amount(needs, unit))] }) : never(mover.id));
        return;
      }
      const gives = Math.max(track.most[key] ?? 0, held?.movers[mover.id]?.most[key] ?? 0);
      const numbers: Figure[] = [figure("needs", amount(needs, unit)), figure("gives", amount(gives, unit))];
      const notes: Msg[] = [followNote(), ...(lever!.screw ? [msg("project.link.note.screw")] : []), msg("project.link.note.rub")];
      const did = needs <= mover.most && didIt(track, follow, mover.id);
      const off = !track.on && gives <= 0;
      // Some give more held still than they carry while they run: a stepper loses its place. Then the most it carries is looked for, in a few tries.
      let carried: number | null = null;
      if (!did && !off && gives >= needs && needs <= mover.most) {
        let [low, high] = [0, needs];
        for (let k = 0; k < CARRY_TRIES; k += 1) {
          const mid = (low + high) / 2;
          const tried = await tools.follow(loaded(circuit, new Map([...loads, [mover.id, mid]]), new Set(), most), seconds);
          if (didIt(tried.movers[mover.id], tried, mover.id)) low = mid; else high = mid;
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
        const blocked = lever!.toBody(gives) / (0.1 * area);
        if (off) { together.push(never(mover.id)); return; }
        let reached = did ? wanted : Math.min(wanted, carried === null ? blocked : lever!.toBody(carried) / (0.1 * area));
        if (!did && carries) together.push(found(id, "fail", msg("project.squeeze.slips", { mover: who, part, bar: wanted, needs: { n: needs, u: unit }, gives: { n: gives, u: unit }, carries, reached }), "circuit", { numbers: [...numbers, figure("bar", bars(reached))], notes }));
        else if (!did) together.push(found(id, "fail", msg("project.squeeze.weak", { mover: who, part, bar: wanted, needs: { n: needs, u: unit }, gives: { n: gives, u: unit }, reached }), "circuit", { numbers: [...numbers, figure("bar", bars(reached))], notes }));
        else together.push(found(id, "ok", msg("project.squeeze.ok", { mover: who, part, bar: wanted, needs: { n: needs, u: unit }, gives: { n: gives, u: unit } }), undefined, { numbers, notes }));
        // How fast the plunger goes sets how much comes out, and with that how much pressure it takes to get it out.
        const rpm = did && mover.motion === "turns" ? steadyRpm(track) : null;
        const speed = rpm === null ? null : link.lead ? (rpm / 60) * link.lead : link.arm ? (rpm / 60) * 2 * Math.PI * link.arm : null;
        const flow = speed === null ? null : (speed * area) / 1000;
        const jetAt = (bar: number) => (runBody(at(bar), "spray", null) as BodyReport & { jet?: { mlPerS: number } }).jet?.mlPerS ?? null;
        let drips = false;
        if (flow !== null && flow > 0) {
          const full = jetAt(reached);
          if (full !== null && full > flow * 1.1) {
            let [low, high] = [0, reached];
            for (let k = 0; k < 40; k += 1) { const mid = (low + high) / 2; if ((jetAt(mid) ?? Infinity) > flow) high = mid; else low = mid; }
            reached = high;
            // So little pressure that the spray test finds no jet at all is said in words, not as a row of noughts.
            drips = reached < DRIP_BAR && runBody(at(reached), "spray", null).verdict !== "pass";
            together.push(found(`${id}.slow`, "warn", drips ? msg("project.squeeze.drips", { mover: who, flow, wanted }) : msg("project.squeeze.slow", { mover: who, flow, bar: reached, wanted }), "circuit", { numbers: [figure("speed", msg("project.perSecond", { n: { mm: speed! } })), figure("flow", msg("build.unit.mlPerS", { n: flow })), ...(drips ? [] : [figure("bar", bars(reached))]), figure("empties", amount((vessel.volumeMl / flow) / 3600, "h"))], notes: [msg("project.squeeze.note.ideal")] }));
          }
        } else if (flow === null) notes.push(msg("project.squeeze.note.speed"));
        const lower = reached < wanted * 0.999;
        if (reached > 0 && !drips) {
          const pressure = await tools.bodyTest(at(reached), "pressure");
          together.push(found(`${id}.pressure`, pressure.verdict === "pass" ? "ok" : pressure.verdict === "fail" ? "fail" : "unknown", msg(pressure.verdict === "fail" ? "project.squeeze.bursts" : pressure.verdict === "pass" ? "project.squeeze.holds" : "project.squeeze.unsure", { bar: reached, says: pressure.headline }), pressure.verdict === "pass" ? undefined : pressure.verdict === "fail" ? "body" : pressure.blame === "fault" ? "fault" : "limit", { ...(pressure.numbers.length ? { numbers: pressure.numbers } : {}), ...(pressure.verdict === "pass" ? {} : { open: "build" as const }) }));
          const spray = await tools.bodyTest(at(reached), "spray");
          // With less pressure than was asked for, a poor jet is this mover's doing, and the finding above already says so.
          const level: Level = spray.verdict === "pass" ? "ok" : spray.verdict === "unknown" ? "unknown" : lower ? "warn" : "fail";
          together.push(found(`${id}.spray`, level, msg("project.squeeze.jet", { bar: reached, says: spray.headline }), level === "ok" ? undefined : level === "unknown" ? (spray.blame === "fault" ? "fault" : "limit") : lower ? "circuit" : "body", spray.numbers.length ? { numbers: spray.numbers } : {}));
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
      const words = link.does === "push" ? "push" : "twist";
      if (off) { together.push(never(mover.id)); return; }
      if (!did && carries) together.push(found(id, "fail", msg(`project.${words}.slips`, { mover: who, part, needs: { n: needs, u: unit }, gives: { n: gives, u: unit }, carries }), "circuit", { numbers, notes }));
      else if (!did) together.push(found(id, "fail", msg(`project.${words}.weak`, { mover: who, part, needs: { n: needs, u: unit }, gives: { n: gives, u: unit } }), "circuit", { numbers, notes }));
      else together.push(found(id, "ok", msg(`project.${words}.ok`, { mover: who, part, needs: { n: needs, u: unit }, gives: { n: gives, u: unit } }), undefined, { numbers, notes }));
      if (!(gives > 0)) return;
      // The most it gives, held still, goes into the strength test of the part it works on.
      const onPart = lever!.toBody(gives);
      const force = link.does === "push" ? { n: onPart, u: "N" as const } : { n: onPart, u: "N·m" as const };
      // A push goes the way the link says. Left out, it goes the way the strength test is set in Build, and the answer says so.
      const way = link.does === "push" ? link.way : undefined;
      const pushed = (kg: number): Design => ({ ...body, tests: { ...body.tests, load: { ...body.tests.load, part: link.part!, kg, ...(way ? { way } : {}) } } });
      const wayFigure: Figure[] = way ? [figure("way", msg(`build.test.way.${way}`))] : [];
      // What it takes to move the part is a number from Build's strength test. Pushed another way than that test is set, the part has to hold it that way too.
      if (way && (way !== (body.tests.load.way ?? "bottom") || link.part !== body.tests.load.part)) {
        const moved = await tools.bodyTest(pushed(body.tests.load.kg), "load");
        const takes = { n: body.tests.load.kg * G, u: "N" as const };
        const more = { numbers: [...wayFigure, ...moved.numbers] };
        together.push(moved.verdict === "pass" ? found(`${id}.takes`, "ok", msg("project.push.holds", { part, force: takes }), undefined, more)
          : moved.verdict === "fail" ? found(`${id}.takes`, "fail", msg("project.push.breaks", { part, force: takes, says: moved.headline }), "body", { ...more, open: "build" })
          : found(`${id}.takes`, "unknown", msg("project.push.unsure", { part, force: takes, says: moved.headline }), moved.blame === "fault" ? "fault" : "limit", { numbers: wayFigure }));
      }
      const tried: Design = link.does === "push" ? pushed(onPart / G) : { ...body, tests: { ...body.tests, load: { ...body.tests.load, part: link.part!, way: "twist" as const, turn: onPart } } };
      const strength = await tools.bodyTest(tried, "load");
      const jamNotes = [...(link.does === "push" && !way ? [msg("project.jam.note.way")] : []), msg(circuit.tests.burn.jam ? "project.jam.note.burn" : "project.jam.note.noBurn")];
      const jamNumbers = wayFigure.length + strength.numbers.length ? { numbers: [...wayFigure, ...strength.numbers] } : {};
      together.push(strength.verdict === "pass" ? found(`${id}.jam`, "ok", msg("project.jam.holds", { mover: who, part, force }), undefined, { notes: jamNotes, ...jamNumbers })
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
      together.push(unsure.length ? found("weight", "unknown", msg("project.weight.unsure", { total: grams(total), count: unsure.length, names: unsure.slice(0, 4).join(", ") }), "limit", { numbers, notes })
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
        const out = things.find((thing) => !fitsIn(thing.outline, hollow));
        const taken = things.reduce((sum, thing) => sum + boxOf(thing.outline), 0) / hollow.volume;
        const numbers = [figure("room", roomOf(hollow)), ...(things.length ? [figure("largest", sizeOf(things[0].outline))] : []), figure("used", amount(taken * 100, "%"))];
        const notes = [msg("project.room.note")];
        if (!things.length) together.push(found("room", "unknown", msg("project.room.nothing", { part }), "limit", { notes }));
        else if (out) together.push(found("room", "fail", msg("project.room.no", { ...out.name, part, size: sizeOf(out.outline), room: roomOf(hollow) }), "body", { numbers, notes }));
        else together.push(taken > ROOM_SHARE ? found("room", "warn", msg("project.room.tight", { part, share: taken * 100 }), "body", { numbers, notes }) : found("room", "ok", msg("project.room.ok", { part, share: taken * 100 }), undefined, { numbers, notes }));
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
      const hours = read(battery, "battery.hours");
      const numbers = [figure("watts", amount(watts, "W")), ...(hours !== null ? [figure("hours", amount(hours, "h"))] : [])];
      if (!circuit.parts.some(isBattery)) together.push(found("power", "ok", msg("project.power.plug", { watts: { n: watts, u: "W" } }), undefined, { numbers, notes }));
      else if (battery?.verdict === "pass" && hours !== null) together.push(found("power", "ok", msg("project.power.battery", { hours: { n: hours, u: "h" }, watts: { n: watts, u: "W" } }), undefined, { numbers, notes: [...notes, msg("project.power.note.saved")] }));
      else if (battery) together.push(found("power", battery.verdict === "fail" ? "fail" : "unknown", msg("project.power.says", { says: battery.headline }), battery.verdict === "fail" ? "circuit" : battery.blame === "fault" ? "fault" : "limit", { numbers, notes, open: "circuits" }));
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
  const all = [...sections.body, ...sections.circuit, ...sections.together];
  const verdict = all.some((item) => item.level === "fail") ? "fail" : all.some((item) => item.level === "unknown") ? "unknown" : "pass";
  const list: Section[] = (["body", "circuit", "together"] as const).map((id) => ({ id, findings: sections[id] }));
  return { verdict, sections: list };
}
