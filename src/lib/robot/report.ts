import { GEAR_MOTORS, SMALL_MOTOR } from "../circuit/catalog";
import { langOf } from "../code/boards";
import { programOf } from "../code/brains";
import { boards as boardsOf, usesOf, whyCode } from "../circuit/code";
import { graphOf, runsCode } from "../circuit/graph";
import { OWN } from "../circuit/own";
import { brokeText } from "../circuit/limits";
import { acts } from "../circuit/tests";
import type { Trial } from "../circuit/trial";
import { wayToWork } from "../circuit/whatIf";
import { amount, msg, type Amount, type Circuit, type CircuitPart, type Msg } from "../circuit/types";
import { isServo } from "./parts";
import type { Did, Trip } from "./sim";
import { DEG, footOf, nearLine, onLine, touches, wallsOf } from "./world";
import type { Finding, Joint, Ran, Report, Robot, Where } from "./types";

/** What a motor can turn with at most, at the voltage it is made for, in N·m. */
export function strongest(part: CircuitPart, circuit: Circuit): number {
  if (part.kind === "servo") return 0.176;
  if (part.kind === "stepper") return 0.2;
  if (part.kind === "motor") return SMALL_MOTOR.torque;
  if (part.kind === "gearmotor") return GEAR_MOTORS[part.options.model]?.torque ?? 0;
  const own = circuit.own.find((item) => OWN + item.id === part.kind);
  if (!own) return 0;
  const n = (key: string, or = 0) => own.numbers[key] || or;
  if (own.behaviour === "servo") return n("stallNm");
  const amps = own.behaviour === "turns" ? Math.min(n("maxVolts") / n("ohms", 1), n("maxAmps", Infinity)) : n("amps") * (own.behaviour === "three" ? 1.65 : 1.41);
  return amps * n("each") * n("gear", 1) * (n("keeps", 100) / 100);
}

/** What has to be there before anything can be tried. */
export function missing(robot: Robot): string | null {
  const { circuit, job, world } = robot;
  if (!circuit) return "circuit";
  if (robot.kind === "arm" ? !robot.joints.some((joint) => joint.motor) : !robot.wheels.some((wheel) => wheel.motor)) return "motor";
  if (job.kind === "spots" && !job.spots.length) return "spots";
  if (job.kind === "line" && world.line.length < 2) return "line";
  if (robot.kind === "wheels" && touches(footOf(robot, world.start.x, world.start.y, world.start.turn * DEG), wallsOf(world)).some((hit) => hit.deep > 1e-3)) return "place";
  if (robot.kind === "wheels" && job.kind === "spots" && job.spots.some(([x, y]) => x < 0 || y < 0 || x > world.long || y > world.wide)) return "outside";
  if (job.kind === "line" && onLine(world.line, world.start.x, world.start.y).off > nearLine(robot)) return "offLine";
  if (circuit.parts.some((part) => runsCode(part) && !(part.code ?? "").trim())) return "code";
  return null;
}

/** Batteries of the robot that are far from full. */
export const flatOnes = (robot: Robot) => (robot.circuit?.parts ?? []).filter((part) => (part.values.charge ?? 100) < 60 && robot.circuit!.wires.some((wire) => [wire.a, wire.b].some((end) => end.split(".")[0] === part.id))).sort((a, b) => a.values.charge - b.values.charge);
/** All of its batteries full, or just one. */
export const freshOnes = (robot: Robot, only?: string): Robot => (robot.circuit ? { ...robot, circuit: { ...robot.circuit, parts: robot.circuit.parts.map((part) => (part.values.charge === undefined || (only && part.id !== only) ? part : { ...part, values: { ...part.values, charge: 100 } })) } } : robot);

/** What in the code keeps a motor from getting power, if it is the code. Compares what each pin did with what is joined to it. */
function codeKeeps(circuit: Circuit, trip: Trip, id: string) {
  if (!trip.boards.size) return null;
  const run = { boards: new Map([...trip.boards].map(([board, brain]) => [board, { use: brain.finish(), seconds: trip.t, said: "" }])) } as unknown as Trial;
  const code = boardsOf(circuit, [run]);
  const motor = circuit.parts.find((item) => item.id === id)!;
  return whyCode(graphOf(circuit, usesOf(code)), motor, code, (spots, lacks) => wayToWork(circuit, motor, spots, lacks, acts, Date.now() + 4000, true));
}

const need = (level: Finding["level"], id: string, text: Msg, more: Partial<Finding> = {}): Finding => ({ id, level, text, ...more });

/** The nearest the end of an arm gets to a place when every joint may stand anywhere between its two ends, in metres. Each joint in turn takes its best angle, from many starts, as one start can get stuck. */
export function nearestOf(joints: Joint[], [x, y]: [number, number]): number {
  const n = joints.length;
  const ends = joints.map(({ low, high }) => [low * DEG, high * DEG]);
  const starts = Math.min(243, 3 ** n);
  let best = Infinity;
  for (let start = 0; start < starts; start += 1) {
    const at = ends.map(([low, high], k) => low + ((high - low) * (1 + 2 * (Math.floor(start / 3 ** (k % 5)) % 3))) / 6);
    let off = Infinity;
    for (let round = 0; round < 60; round += 1) {
      for (let k = n - 1; k >= 0; k -= 1) {
        let [a, px, py, bx, by] = [0, 0, 0, 0, 0];
        joints.forEach(({ long }, j) => { a += at[j]; if (j === k) [bx, by] = [px, py]; px += (long / 1000) * Math.cos(a); py += (long / 1000) * Math.sin(a); });
        const turn = Math.atan2(y - by, x - bx) - Math.atan2(py - by, px - bx);
        // The best angle, or else the end of its way that is less far from it.
        const [low, high] = ends[k];
        const wish = at[k] + turn;
        const round2 = wish - 2 * Math.PI * Math.floor((wish - low) / (2 * Math.PI));
        at[k] = round2 <= high ? round2 : round2 - high < low + 2 * Math.PI - round2 ? high : low;
      }
      let [a, px, py] = [0, 0, 0];
      joints.forEach(({ long }, j) => { a += at[j]; px += (long / 1000) * Math.cos(a); py += (long / 1000) * Math.sin(a); });
      const now = Math.hypot(px - x, py - y);
      const still = off - now < 1e-6;
      off = Math.min(off, now);
      if (still) break;
    }
    best = Math.min(best, off);
    if (best < 1e-4) break;
  }
  return best;
}
/** Places that an arm cannot get to whatever its motors do: too far, too near, or where its joints do not turn to. In metres. */
export function outOfReach({ kind, joints: all, job, circuit }: Robot): { spot: number; way: number; least: number; most: number; off: number; why: "reach" | "reachNear" | "reachTurn" }[] {
  if (kind !== "arm" || job.kind !== "spots" || !all.length) return [];
  // A servo only turns so far to each side of its middle, whatever the piece on it could do.
  const joints = all.map((joint) => {
    const motor = circuit?.parts.find((part) => part.id === joint.motor);
    if (!motor || !circuit || !isServo(motor, circuit)) return joint;
    const half = (circuit.own.find((item) => OWN + item.id === motor.kind)?.numbers.far || 180) / 2 / Math.max(1e-6, joint.gear);
    return { ...joint, low: Math.max(joint.low, joint.rest - half), high: Math.min(joint.high, joint.rest + half) };
  });
  const near = job.near / 1000 + 5e-4;
  const missed = job.spots.flatMap((at, spot) => { const off = nearestOf(joints, at); return off > near ? [{ spot, off, way: Math.hypot(...at) }] : []; });
  if (!missed.length) return [];
  // How far away it gets does not depend on the first joint. The furthest is the nearest it comes to something very far off.
  const round = joints.map((joint, k) => (k ? joint : { ...joint, low: -180, high: 180 }));
  const [least, most] = [nearestOf(round, [0, 0]), 100 - nearestOf(round, [100, 0])];
  return missed.map((item) => ({ ...item, least, most, why: item.way > most + near ? "reach" : item.way < least - near ? "reachNear" : "reachTurn" }));
}
/** How wide the room is that it drove through, corner to corner. One that turns on the spot goes a long way and gets nowhere. */
const roomOf = ({ frames }: Trip): number => { const [xs, ys] = [0, 1].map((k) => frames.map(({ at }) => at[k])); return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)); };
export function reportOf(robot: Robot, trip: Trip): Report {
  const { job, circuit } = robot;
  const arm = robot.kind === "arm";
  const part = (id: string) => ({ part: id });
  const findings: Finding[] = [];
  const at = (t: number) => amount(t, "s");
  const { did } = trip;
  const done = job.kind === "spots" ? trip.reached.length >= job.spots.length : job.kind === "line" ? trip.reached.length > 0 : false;
  const bumps = robot.eyes.some((eye) => eye.sees === "bump");
  const roamed = job.kind === "roam" && !trip.cut && !trip.tipped && (bumps || !trip.hits.length) && trip.went > Math.max(0.5, (3 * robot.body.long) / 1000) && roomOf(trip) > Math.max(0.25, (1.5 * robot.body.long) / 1000) && trip.late > 0.1;
  const good = (done || roamed) && trip.tipped === null && !trip.breaks.length;

  // ---- What went wrong, the worst first ----
  let cause: { key: string; vars?: Msg["vars"]; where: Where } | null = null;
  const blame = (where: Where, key: string, vars?: Msg["vars"]) => { cause ??= { key: `robot.fail.${key}`, vars, where }; };
  for (const item of trip.breaks) {
    findings.push(need("fail", `broke:${item.part}`, brokeText(item), { about: item.part, used: item.now / item.max }));
    blame("circuit", "broke", { part: part(item.part) });
  }
  for (const [id, brain] of trip.boards) {
    const { use } = brain;
    if (use.fault) { findings.push(need("fail", `code:${id}`, msg("robot.find.fault", { part: part(id), line: use.fault.line, words: use.fault.words }), { about: id })); blame("code", "fault", { line: use.fault.line }); }
    else if (use.absent?.needs) { findings.push(need("unknown", `absent:${id}`, msg("robot.find.absent", { what: use.absent.what, line: use.absent.line }))); blame("limit", "absent", { what: use.absent.what }); }
    else if (use.dips) { findings.push(need("fail", `dips:${id}`, msg("robot.find.dips", { part: part(id), n: use.dips }), { about: id })); blame("circuit", "dips", { part: part(id) }); }
    else if (use.crashes) { findings.push(need("fail", `crash:${id}`, msg("robot.find.crash", { part: part(id) }), { about: id })); blame("code", "crash", { part: part(id) }); }
  }
  if (circuit) for (const board of circuit.parts) if (runsCode(board) && !programOf(board)) { findings.push(need("fail", `bad:${board.id}`, msg("robot.find.bad", { part: part(board.id) }), { about: board.id })); blame("code", "bad", { part: part(board.id) }); }
  if (trip.tipped !== null) { findings.push(need("fail", "tips", msg("robot.find.tips", { t: at(trip.tipped) }))); blame("body", trip.tipped < 0.2 ? "falls" : "tips", { t: at(trip.tipped) }); }

  const driven = trip.t > 0.3 ? did : [];
  const idle = driven.filter((item) => item.fed < 0.05);
  const jammed = driven.filter((item) => item.stuck > 0.3 * trip.t && item.fed >= 0.05);
  const kept = new Map(idle.flatMap((item) => { const why = !cause && circuit ? codeKeeps(circuit, trip, item.part) : null; return why ? [[item.part, why] as const] : []; }));
  const inCode = (item: Did) => kept.get(item.part)?.where === "code";
  for (const item of idle) { const why = kept.get(item.part); findings.push(need("fail", `idle:${item.part}`, why ? why.text : msg("robot.find.idle", { part: part(item.part) }), { about: item.part })); }
  if (driven.length && idle.length === driven.length) { if (idle.every(inCode)) blame("code", "idleCode"); else blame("circuit", trip.boards.size ? "idle" : "idleNoCode"); }
  for (const item of jammed) findings.push(need("fail", `stuck:${item.part}`, msg(trip.hits.length && !arm ? "robot.find.stuckWall" : "robot.find.stuck", { part: part(item.part), t: at(item.stuck) }), { about: item.part }));
  if (jammed.length && !trip.hits.length && !good) blame("body", arm ? "weak" : "heavy", { part: part(jammed[0].part) });
  // Its wheels turn, but so slowly that nearly all of the current only pushes: that is a load, not the code.
  const crawls = arm ? [] : driven.filter((item) => !jammed.includes(item) && item.crawl + item.stuck > 0.5 * item.fed && item.fed > 0.3 * trip.t);
  if (!good && !trip.hits.length) for (const item of crawls) findings.push(need("fail", `stuck:${item.part}`, msg("robot.find.crawl", { part: part(item.part), t: at(item.crawl) }), { about: item.part }));
  if (crawls.length && !trip.hits.length && !good) blame("body", "crawl", { part: part(crawls[0].part) });
  if (idle.length) { if (inCode(idle[0])) blame("code", "oneCode", { part: part(idle[0].part) }); else blame("circuit", "one", { part: part(idle[0].part) }); }

  if (!arm && !good) {
    const net = (item: Did) => item.ahead - item.back;
    const side = (item: Did) => robot.wheels.find((wheel) => wheel.id === item.id)?.y ?? 0;
    const sum = (from: Did[]) => from.reduce((all, item) => all + net(item), 0) / Math.max(1, from.length);
    const [left, right] = [sum(driven.filter((item) => side(item) > 0)), sum(driven.filter((item) => side(item) < 0))];
    // Turned round at the wheel, or already told to turn that way? The second can be the code, two swapped wires or what a sensor says.
    const told = (from: Did[]) => from.reduce((all, item) => all + net(item) * (robot.wheels.find((wheel) => wheel.id === item.id)?.flip ? -1 : 1), 0);
    // Two wheels on one side that turn different ways only drag each other along.
    const against = driven.find((item) => net(item) < -3 && driven.some((other) => side(other) * side(item) > 0 && net(other) > 3));
    if (against) {
      const { part: motor } = against;
      findings.push(need("fail", "against", msg("robot.find.against", { part: part(motor) }), { about: motor }));
      blame(robot.wheels.find((wheel) => wheel.id === against.id)?.flip ? "body" : "told", "against", { part: part(motor) });
    } else if (left * right < 0 && Math.min(Math.abs(left), Math.abs(right)) > 3 && Math.min(Math.abs(left), Math.abs(right)) > 0.5 * Math.max(Math.abs(left), Math.abs(right))) {
      findings.push(need("fail", "spins", msg("robot.find.spins", { part: part((left < 0 ? driven.find((item) => side(item) > 0) : driven.find((item) => side(item) < 0))!.part) })));
      if (told(driven.filter((item) => side(item) > 0)) * told(driven.filter((item) => side(item) < 0)) > 0) blame("body", "spins"); else blame("told", "spinsTold");
    } else if (left < -3 && right < -3) { findings.push(need("fail", "back", msg("robot.find.back"))); if (told(driven) < 0) blame("told", "backTold"); else blame("body", "back"); }
  }
  // Once it leans against something its wheels slip or stand still. That is not their fault.
  // Past the place by a hand's width, and only then into the wall: the miss is what went wrong first.
  const past = job.kind === "spots" && trip.nearest < 0.1 && trip.hits.length > 0 && trip.nearestAt < trip.hits[0].t;
  const wall = !arm && !past && !good && trip.hits.length > 0 && trip.against > 0.2 * (trip.t - trip.hits[0].t) && !(trip.lost !== null && trip.lost < trip.hits[0].t);
  if (wall && !(bumps && job.kind === "roam")) blame("code", "hit", { t: at(trip.hits[0].t) });
  const [slid, rolled] = trip.free ? [trip.free.slid, trip.free.rolled] : [did.reduce((all, item) => all + item.slid, 0), did.reduce((all, item) => all + item.rolled, 0)];
  if (!arm && rolled > 0.05) {
    const share = slid / rolled;
    if (share > 0.15) findings.push(need(share > 0.4 && !good ? "fail" : "warn", "slips", msg("robot.find.slips", { share: amount(100 * Math.min(1, share), "%") })));
    if (share > 0.4) blame("body", "slips");
  }
  if (!arm) for (const [k, hit] of trip.hits.entries()) if (k < 3) findings.push(need(bumps || good ? "warn" : "fail", `hit:${k}`, msg("robot.find.hit", { t: at(hit.t), x: amount(Math.max(0, Math.round(hit.x * 1000) / 1000), "m"), y: amount(Math.max(0, Math.round(hit.y * 1000) / 1000), "m") })));
  if (arm) for (const joint of trip.joints) {
    const own = robot.joints.find((item) => item.id === joint.id)!;
    const motor = circuit?.parts.find((item) => item.id === own.motor);
    if (!motor || !circuit) continue;
    const most = strongest(motor, circuit) * own.gear;
    const used = most ? joint.needs / most : 0;
    findings.push(need(used > 1 ? "fail" : used > 0.5 ? "warn" : "ok", `load:${joint.id}`, msg(used > 1 ? "robot.find.loadOver" : "robot.find.load", { part: part(motor.id), now: amount(joint.needs, "N·m"), max: amount(most, "N·m") }), { used, about: motor.id }));
    if (used > 0.9 && !good) blame("body", "weak", { part: part(motor.id) });
    if (joint.ended) findings.push(need("warn", `ended:${joint.id}`, msg("robot.find.ended", { part: part(motor.id) }), { about: motor.id }));
  }
  for (const item of did) if (item.hot > item.hotMax) findings.push(need("fail", `hot:${item.part}`, msg("robot.find.hot", { part: part(item.part), now: amount(item.hot, "°C"), max: amount(item.hotMax, "°C") }), { about: item.part, used: item.hot / item.hotMax }));
    else if (item.hot > 0.8 * item.hotMax) findings.push(need("warn", `hot:${item.part}`, msg("robot.find.warm", { part: part(item.part), now: amount(item.hot, "°C"), max: amount(item.hotMax, "°C") }), { about: item.part, used: item.hot / item.hotMax }));

  if (!good) {
    if (job.kind === "line" && trip.lost !== null) { findings.push(need("fail", "lost", msg("robot.find.lost", { t: at(trip.lost), way: amount(Math.abs(trip.along), "m") }))); blame("code", "lost", { t: at(trip.lost) }); }
    if (job.kind === "roam" && trip.hits.length && !bumps) blame("code", "hit", { t: at(trip.hits[0].t) });
    if (trip.went < 0.02 && !arm) blame("code", "still");
    for (const { spot, way, least, most, off, why } of outOfReach(robot).slice(0, 3)) {
      findings.push(need("fail", `reach:${spot}`, why === "reachTurn" ? msg("robot.find.reachTurn", { n: spot + 1, off: amount(off * 1000, "mm") }) : msg("robot.find.reach", { n: spot + 1, way: amount(way * 1000, "mm"), least: amount(least * 1000, "mm"), most: amount(most * 1000, "mm") })));
      if (spot === trip.reached.length) blame("body", why, { n: spot + 1 });
    }
    if (job.kind === "spots") blame("code", trip.reached.length ? "some" : "near", { n: trip.reached.length, all: job.spots.length, off: trip.nearest < 0.1 ? amount(trip.nearest * 1000, "mm") : amount(trip.nearest, "m") });
    if (job.kind === "line") blame("code", "slow", { way: amount(Math.abs(trip.along), "m"), all: amount(trip.whole, "m") });
    blame("code", "stops");
  }
  // Watts are measured, so how long a battery lasts can be told.
  const numbers: Report["numbers"] = [];
  const add = (key: string, value: Amount) => numbers.push({ label: msg(`robot.number.${key}`), value: msg("circuit.amount", { n: value }) });
  if (trip.reached.length) add("time", at(trip.reached.at(-1)!));
  if (!arm) { add("went", amount(trip.went, "m")); if (trip.t > 0.5) add("speed", amount(trip.went / trip.t, "m/s")); }
  add("watts", amount(trip.watts, "W"));

  const notes = [msg(arm ? "robot.note.arm" : "robot.note.wheels")];
  if (!arm && robot.eyes.some((eye) => eye.sees === "ahead" && circuit?.parts.some((item) => item.id === eye.part && item.kind === "distance"))) notes.push(msg("robot.note.ahead"));
  if (circuit?.parts.some((item) => runsCode(item) && langOf(item.kind) === "python")) notes.push(msg("robot.note.python"));
  if (trip.fault) return { verdict: "unknown", where: "fault", headline: msg("robot.fault", { detail: trip.fault }), findings: [], notes: [], numbers: [] };
  if (trip.unsettled) return { verdict: "unknown", where: "fault", headline: msg("robot.unsettled", { t: at(trip.t) }), findings, notes, numbers };
  if (trip.cut) return { verdict: "unknown", where: "limit", headline: msg("robot.cut", { t: at(trip.t) }), findings, notes, numbers };
  const order = { fail: 0, unknown: 1, warn: 2, ok: 3 };
  findings.sort((a, b) => order[a.level] - order[b.level] || (b.used ?? 0) - (a.used ?? 0));
  if (good) return { verdict: "pass", headline: msg(`robot.pass.${job.kind === "roam" ? "roam" : arm ? "arm" : job.kind}`, job.kind === "roam" ? { t: at(trip.t), way: amount(trip.went, "m") } : { t: at(trip.reached.at(-1)!) }), findings, notes, numbers };
  const { key, vars, where } = cause!;
  return { verdict: where === "limit" ? "unknown" : "fail", where, headline: msg(key, vars), findings, notes, numbers };
}
/** `again` tries the robot with one thing changed, to be sure of the cause before it is told. */
export function ranOf(robot: Robot, trip: Trip, again?: (robot: Robot) => Trip): Ran {
  let report = reportOf(robot, trip);
  // One that drives the wrong way gets no nearer with a full battery, but it does get much further.
  const helps = (other: Robot) => { const out = again!(other); return reportOf(other, out).verdict === "pass" || progress(other, out) > progress(robot, trip) + 0.2 || (robot.kind !== "arm" && out.tipped === null && out.went > 3 * trip.went + 0.1); };
  const low = flatOnes(robot);
  if (again && report.verdict === "fail" && low.length && helps(freshOnes(robot))) {
    // With more than one, a full one in place of each shows which it was. If none of them helps alone, the emptiest is named.
    const flat = (low.length > 1 && low.length < 4 ? low.find((part) => helps(freshOnes(robot, part.id))) : undefined) ?? low[0];
    const vars = { part: { part: flat.id }, now: amount(flat.values.charge, "%") };
    report = { ...report, where: "circuit", headline: msg("robot.fail.battery", vars), findings: [need("fail", `battery:${flat.id}`, msg("robot.find.battery", vars), { about: flat.id }), ...report.findings] };
  }
  return { frames: trip.frames, said: trip.said, reached: trip.reached, report };
}

/** How far it got with its job, to tell which of two tries was closer: 1 is all of it. */
export function progress(robot: Robot, trip: Trip): number {
  const { job, world } = robot;
  if (trip.tipped !== null || trip.breaks.length) return 0;
  if (job.kind === "line") return Math.min(1, Math.abs(trip.along) / Math.max(0.01, trip.whole));
  if (job.kind === "roam") return Math.min(1, Math.min(trip.went, 3 * roomOf(trip)) / 3) * (trip.hits.length ? 0.5 / trip.hits.length : 1);
  const [px, py] = job.spots[trip.reached.length - 1] ?? (robot.kind === "arm" ? [0, 0] : [world.start.x, world.start.y]);
  const goal = job.spots[trip.reached.length];
  const far = goal ? Math.max(0.01, Math.hypot(goal[0] - px, goal[1] - py)) : 1;
  return (trip.reached.length + (goal ? Math.max(0, 1 - trip.nearest / far) : 0)) / job.spots.length;
}
