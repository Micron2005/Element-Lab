import { langOf } from "../code/boards";
import { programOf } from "../code/brains";
import { boards as boardsOf, usesOf, whyCode } from "../circuit/code";
import { graphOf, runsCode } from "../circuit/graph";
import { OWN } from "../circuit/own";
import { brokeText } from "../circuit/limits";
import { acts } from "../circuit/tests";
import type { Trial } from "../circuit/trial";
import { wayToWork } from "../circuit/whatIf";
import { amount, msg, type Amount, type Circuit, type Msg } from "../circuit/types";
import { fastest, isServo, moversOf, strongest } from "./parts";
import type { Did, Trip } from "./sim";
import { DEG, footOf, isLoop, lineLong, nearLine, onLine, touches, wallsOf } from "./world";
import type { Finding, Joint, Ran, Report, Robot, Where } from "./types";

export { strongest };

/** What has to be there before anything can be tried. */
export function missing(robot: Robot): string | null {
  const { circuit, job, world } = robot;
  if (!circuit) return "circuit";
  if (!moversOf(robot).some((item) => item.motor && item.id !== "hand")) return "motor";
  if (job.kind === "carry" && !robot.hand?.motor) return "hand";
  if (job.kind === "carry" && job.spots.length < 2) return "twoSpots";
  // One that somebody holds until the end has not shown that it can stand.
  if (robot.kind === "balance" && job.held + 1 > job.seconds) return "held";
  if (job.kind === "spots" && !job.spots.length) return "spots";
  if (job.kind === "line" && world.line.length < 2) return "line";
  if (robot.kind !== "arm" && touches(footOf(robot, world.start.x, world.start.y, world.start.turn * DEG), wallsOf(world)).some((hit) => hit.deep > 1e-3)) return "place";
  if (robot.kind !== "arm" && job.kind === "spots" && job.spots.some(([x, y]) => x < 0 || y < 0 || x > world.long || y > world.wide)) return "outside";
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
export function outOfReach({ kind, joints: all, job, circuit }: Robot): { spot: number; way: number; least: number; most: number; off: number; why: "reach" | "reachBent" | "reachNear" | "reachTurn" }[] {
  if (kind !== "arm" || (job.kind !== "spots" && job.kind !== "carry") || !all.length) return [];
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
  // Pieces that would be long enough in one straight line are no use when a joint cannot get straight.
  const whole = joints.reduce((sum, { long }) => sum + long / 1000, 0);
  return missed.map((item) => ({ ...item, least, most, why: item.way > most + near ? (item.way > whole + near ? "reach" : "reachBent") : item.way < least - near ? "reachNear" : "reachTurn" }));
}
/** How wide the room is that it drove through, corner to corner. One that turns on the spot goes a long way and gets nowhere. */
const roomOf = ({ frames }: Trip): number => { const [xs, ys] = [0, 1].map((k) => frames.map(({ at }) => at[k])); return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)); };
/** How far above and below its height a drone may be, in metres. */
export const roomFor = (high: number) => Math.max(0.1, 0.25 * high);
/** The lowest it may be. Standing on the floor never counts as flying. */
const leastFor = (high: number) => Math.max(high / 2, high - roomFor(high));
export function reportOf(robot: Robot, trip: Trip): Report {
  const { job, circuit, kind } = robot;
  const arm = kind === "arm";
  const [drone, legs, balance] = [kind === "drone", kind === "legs", kind === "balance"];
  const rolls = kind === "wheels" || balance;
  const part = (id: string) => ({ part: id });
  const findings: Finding[] = [];
  const at = (t: number) => amount(t, "s");
  const { did } = trip;
  const done = job.kind === "spots" ? trip.reached.length >= job.spots.length : job.kind === "line" || job.kind === "carry" ? trip.reached.length > 0 : false;
  const bumps = robot.eyes.some((eye) => eye.sees === "bump");
  const room = roomOf(trip);
  // What keeps its way from counting as driving around.
  const short = job.kind !== "roam" ? null : trip.went <= Math.max(0.5, (3 * robot.body.long) / 1000) ? "stops" : room <= Math.max(0.25, (1.5 * robot.body.long) / 1000) ? (Math.abs(trip.round) > 270 ? "circles" : "cramped") : trip.late <= 0.1 ? "quits" : null;
  const roamed = job.kind === "roam" && !trip.cut && !trip.tipped && (bumps || !trip.hits.length) && !short;
  const { stay, carried } = trip;
  const [low, high] = [leastFor(job.high), job.high + roomFor(job.high)];
  const level = !drone || (stay.low >= low && stay.high <= high);
  const stood = job.kind === "stay" && !trip.cut && trip.t > job.seconds - 0.01 && stay.off <= job.near / 1000 && level;
  // What each joint of an arm and each driven wheel had to give, against what its motor can give by its data sheet. That sheet figure is what counts here, whatever the simulated motor did.
  const loads = (arm ? trip.joints.map((joint) => ({ id: joint.id, needs: joint.needs, own: robot.joints.find((item) => item.id === joint.id) })) : kind === "wheels" ? did.map((item) => ({ id: item.id, needs: item.needs, own: robot.wheels.find((wheel) => wheel.id === item.id) })) : []).flatMap(({ id, needs, own }) => {
    const motor = own && circuit?.parts.find((item) => item.id === own.motor);
    if (!motor || !circuit) return [];
    const most = strongest(motor, circuit) * own.gear;
    return [{ id, needs, motor: motor.id, most, used: most ? needs / most : 0 }];
  });
  const over = loads.filter((item) => item.used > 1);
  // The job is only done when no motor had to give more than it has: a real one would have stopped there.
  const good = (done || roamed || stood) && trip.tipped === null && !trip.breaks.length && !over.length;
  // Wheels that cannot be fast enough by their motor's data sheet, whatever the code does: its fastest with nothing to pull, through the gear, on this size of wheel.
  const far = kind !== "wheels" ? 0 : job.kind === "spots" ? job.spots.reduce((sum, [x, y], k) => sum + Math.hypot(x - (job.spots[k - 1]?.[0] ?? robot.world.start.x), y - (job.spots[k - 1]?.[1] ?? robot.world.start.y)), 0) : job.kind === "line" ? (isLoop(robot.world.line) ? lineLong(robot.world.line) : (lineLong(robot.world.line) / 2 - robot.body.long / 1000) / 2) : 0;
  const pace = Math.max(0, ...robot.wheels.flatMap((wheel) => { const motor = circuit?.parts.find((item) => item.id === wheel.motor); return motor && circuit && wheel.kind !== "ball" ? [((fastest(motor, circuit) / wheel.gear) * Math.PI * wheel.size) / 60000] : []; }));

  // ---- What went wrong, the worst first ----
  type Cause = { key: string; vars?: Msg["vars"]; where: Where };
  const causes: { first: Cause | null; sure: Cause | null } = { first: null, sure: null };
  /** `sure` marks what is wrong even when the job got done: it comes with a finding that fails on its own. */
  const blame = (where: Where, key: string, vars?: Msg["vars"], sure = false) => { causes.first ??= { key: `robot.fail.${key}`, vars, where }; if (sure) causes.sure ??= { key: `robot.fail.${key}`, vars, where }; };
  for (const item of trip.breaks) {
    findings.push(need("fail", `broke:${item.part}`, brokeText(item), { about: item.part, used: item.now / item.max }));
    blame("circuit", "broke", { part: part(item.part) }, true);
  }
  for (const [id, brain] of trip.boards) {
    const { use } = brain;
    if (use.fault) { findings.push(need("fail", `code:${id}`, msg("robot.find.fault", { part: part(id), line: use.fault.line, words: use.fault.words }), { about: id })); blame("code", "fault", { line: use.fault.line }, true); }
    else if (use.absent?.needs) { findings.push(need("unknown", `absent:${id}`, msg("robot.find.absent", { what: use.absent.what, line: use.absent.line }))); blame("limit", "absent", { what: use.absent.what }); }
    else if (use.dips) { findings.push(need("fail", `dips:${id}`, msg("robot.find.dips", { part: part(id), n: use.dips }), { about: id })); blame("circuit", "dips", { part: part(id) }, true); }
    else if (use.crashes) { findings.push(need("fail", `crash:${id}`, msg("robot.find.crash", { part: part(id) }), { about: id })); blame("code", "crash", { part: part(id) }, true); }
  }
  if (circuit) for (const board of circuit.parts) if (runsCode(board) && !programOf(board)) { findings.push(need("fail", `bad:${board.id}`, msg("robot.find.bad", { part: part(board.id) }), { about: board.id })); blame("code", "bad", { part: part(board.id) }, true); }
  const driven = trip.t > 0.3 ? did : [];
  // A motor of a propeller that turns against its blades pushes down.
  const backwards = drone ? driven.filter((item) => item.back > 10 * (item.ahead + 1)) : [];
  for (const item of backwards) { findings.push(need("fail", `propBack:${item.part}`, msg("robot.find.propBack", { part: part(item.part) }), { about: item.part })); blame("body", "propBack", { part: part(item.part) }, true); }
  const ways = drone ? robot.props.filter((prop) => prop.motor).reduce((sum, prop) => sum + (prop.way === "left" ? 1 : -1), 0) : 0;
  const whirls = !rolls && !arm && Math.abs(trip.round) > 270 && job.kind !== "roam";
  if (whirls) findings.push(need(good ? "warn" : "fail", "whirls", msg("robot.find.whirls", { n: Math.round(Math.abs(trip.round) / 36) / 10 })));
  if (whirls && ways && !good) blame("body", "ways");
  if (trip.tipped !== null) {
    const fell = trip.tipped - (balance ? job.held : 0);
    if (balance) {
      const away = trip.chase < -0.01;
      findings.push(need("fail", away ? "away" : "tips", msg(away ? "robot.find.away" : "robot.find.fell", { t: at(trip.tipped) })));
      if (away) blame("told", "away", { t: at(trip.tipped) });
    } else findings.push(need("fail", "tips", msg(drone ? "robot.find.flips" : legs ? "robot.find.fellLegs" : "robot.find.tips", { t: at(trip.tipped) })));
    if (drone && ways) blame("body", "ways");
    if (!balance || driven.some((item) => item.fed >= 0.05)) blame(balance || drone ? "code" : "body", balance ? "fell" : drone ? "flips" : fell < 0.2 ? "falls" : "tips", { t: at(trip.tipped) });
  }
  const idle = driven.filter((item) => item.fed < 0.05);
  // What the motors did while it leaned against something is not their fault, so that is left out, unless next to nothing is left then.
  const { free } = trip;
  const clear = !trip.hits.length || free.t > 1;
  const alone = (item: Did) => clear && item.free.stuck > 0.3 * free.t;
  const jammed = driven.filter((item) => item.id !== "hand" && (item.stuck > 0.3 * trip.t || alone(item)) && item.fed >= 0.05);
  // Past the place by a hand's width, and only then into the wall: the miss is what went wrong first.
  const past = job.kind === "spots" && trip.nearest < 0.1 && trip.hits.length > 0 && trip.nearestAt < trip.hits[0].t;
  const wall = !arm && !past && !good && trip.hits.length > 0 && trip.against > 0.2 * (trip.t - trip.hits[0].t) && !(trip.lost !== null && trip.lost < trip.hits[0].t);
  const kept = new Map(idle.flatMap((item) => { const why = !causes.first && circuit ? codeKeeps(circuit, trip, item.part) : null; return why ? [[item.part, why] as const] : []; }));
  const inCode = (item: Did) => kept.get(item.part)?.where === "code";
  for (const item of idle) { const why = kept.get(item.part); findings.push(need("fail", `idle:${item.part}`, why ? why.text : msg("robot.find.idle", { part: part(item.part) }), { about: item.part })); }
  if (driven.length && idle.length === driven.length) { if (idle.every(inCode)) blame("code", "idleCode", undefined, true); else blame("circuit", trip.boards.size ? "idle" : "idleNoCode", undefined, true); }
  for (const item of jammed) findings.push(need("fail", `stuck:${item.part}`, alone(item) ? msg("robot.find.stuck", { part: part(item.part), t: at(item.free.stuck) }) : msg("robot.find.stuckWall", { part: part(item.part), t: at(item.stuck) }), { about: item.part }));
  const held = jammed.find(alone);
  const worst = [...over].sort((a, b) => b.used - a.used)[0];
  // Said with both numbers: the simulated motor may have moved it all the same, and it is the data sheet that counts.
  if (worst && trip.tipped === null) blame("body", arm ? "weak" : "heavySheet", { part: part(worst.motor), now: amount(worst.needs, "N·m"), max: amount(worst.most, "N·m") }, true);
  // Only when time is what ran out: one that fell, hit something or lost its line has another cause.
  const slowBuilt = !good && far > 0 && pace > 0 && pace * job.seconds < far && trip.tipped === null && !wall && !(job.kind === "line" && trip.lost !== null);
  if (slowBuilt) {
    const way = { speed: amount(pace, "m/s"), way: amount(pace * job.seconds, "m"), far: amount(far, "m"), t: at(job.seconds) };
    findings.push(need("fail", "slowBuilt", msg("robot.find.slowBuilt", way)));
    blame("body", "slowBuilt", way);
  }
  if (held && !wall) blame("body", arm ? "weak" : legs ? "weakLeg" : drone ? "weakProp" : "heavy", { part: part(held.part) }, true);
  // Its wheels turn, but so slowly that nearly all of the current only pushes: that is a load, not the code.
  const crawls = !rolls || !clear ? [] : driven.filter((item) => !jammed.includes(item) && item.free.crawl + item.free.stuck > 0.5 * item.free.fed && item.free.fed > 0.3 * free.t);
  if (!good) for (const item of crawls) findings.push(need("fail", `stuck:${item.part}`, msg("robot.find.crawl", { part: part(item.part), t: at(item.free.crawl) }), { about: item.part }));
  if (crawls.length && !wall && !good) blame("body", "crawl", { part: part(crawls[0].part) });
  // Time ran out on motors that were asked for half or more of what their sheet gives. Such a motor turns at half its speed or less: that is the load, not the code.
  const laden = [...loads].filter((item) => item.used >= 0.5 && item.used <= 1).sort((a, b) => b.used - a.used)[0];
  if (kind === "wheels" && laden && !good && !slowBuilt && trip.tipped === null && !wall && trip.hits.length === 0 && trip.t >= job.seconds - 0.1 && (job.kind === "spots" || (job.kind === "line" && trip.lost === null)))
    blame("body", "loaded", { part: part(laden.motor), now: amount(laden.needs, "N·m"), max: amount(laden.most, "N·m") });
  if (idle.length) { if (inCode(idle[0])) blame("code", "oneCode", { part: part(idle[0].part) }, true); else blame("circuit", "one", { part: part(idle[0].part) }, true); }

  if (rolls && !good && job.kind !== "stay" && trip.tipped === null && !robot.wheels.some((wheel) => wheel.motor && wheel.rollers !== "none")) {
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
  if (wall && !(bumps && job.kind === "roam")) blame("code", "hit", { t: at(trip.hits[0].t) });
  if (rolls && free.rolled > 0.05 && trip.tipped === null) {
    const share = free.slid / free.rolled;
    if (share > 0.15) findings.push(need(share > 0.4 && !good ? "fail" : "warn", "slips", msg("robot.find.slips", { share: amount(100 * Math.min(1, share), "%") })));
    if (share > 0.4) blame("body", "slips");
  }
  if (!arm) for (const [k, hit] of trip.hits.entries()) if (k < 3) findings.push(need(bumps || good ? "warn" : "fail", `hit:${k}`, msg("robot.find.hit", { t: at(hit.t), x: amount(Math.max(0, Math.round(hit.x * 1000) / 1000), "m"), y: amount(Math.max(0, Math.round(hit.y * 1000) / 1000), "m") })));
  if (drone && driven.length && idle.length < driven.length) {
    const weight = msg("robot.find.push", { most: amount(trip.lifts * robot.body.grams, "g"), weight: amount(robot.body.grams, "g") });
    if (trip.highest < 0.03) { findings.push(need("fail", "push", weight)); if (trip.lifts < 1) blame("body", "noLift"); else blame("code", "noLift"); }
    else findings.push(need(trip.lifts < 1.15 && !good ? "warn" : "ok", "push", weight));
  }
  if (drone && job.kind === "stay" && !good && trip.highest >= 0.03 && trip.tipped === null) {
    if (ways) blame("body", "ways");
    if (!level) { findings.push(need("fail", "high", msg("robot.find.high", { low: amount(Math.max(0, stay.low), "m"), high: amount(Math.max(0, stay.high), "m"), goal: amount(job.high, "m") }))); blame("code", stay.low < low && stay.high < low ? "low" : "high"); }
  }
  if (drone && whirls && !good) blame(ways ? "body" : "code", ways ? "ways" : "whirls");
  if (job.kind === "stay" && !good && trip.tipped === null && stay.off > job.near / 1000) { findings.push(need("fail", "drifts", msg(drone ? "robot.find.driftsAir" : "robot.find.drifts", { way: amount(stay.off, "m"), near: amount(job.near, "mm") }))); blame("code", "drifts", { way: amount(stay.off, "m") }); }
  if (job.kind === "carry" && carried) {
    const squeeze = { most: amount(carried.most, "N"), needs: amount(carried.needs, "N"), max: amount(robot.item.breaks, "N") };
    if (carried.state === "broken") { findings.push(need("fail", "crushed", msg("robot.find.crushed", squeeze))); blame("code", "crushed"); }
    else if (carried.lost !== null) { findings.push(need("fail", "dropped", msg("robot.find.dropped", { t: at(carried.lost), ...squeeze }))); blame("body", "dropped", { t: at(carried.lost) }); }
    else if (carried.taken !== null) findings.push(need(carried.most < 1.5 * carried.needs ? "warn" : "ok", "squeeze", msg("robot.find.squeeze", squeeze)));
    if (!good && carried.taken === null) {
      if (robot.item.wide >= robot.hand!.open) { findings.push(need("fail", "wide", msg("robot.find.wide", { wide: amount(robot.item.wide, "mm"), open: amount(robot.hand!.open, "mm") }))); blame("body", "wide"); }
      if (carried.weak) { findings.push(need("fail", "weakGrip", msg("robot.find.weakGrip", squeeze))); blame("body", "weakGrip"); }
      else if (carried.missed !== null) { findings.push(need("fail", "missed", msg("robot.find.missed", { off: amount(carried.missed * 1000, "mm") }))); blame("code", "missed"); }
    }
  }
  if (arm || legs) for (const joint of trip.joints) {
    const own = (arm ? robot.joints : robot.legs.flatMap((leg) => leg.joints)).find((item) => item.id === joint.id)!;
    const motor = circuit?.parts.find((item) => item.id === own.motor);
    if (!motor || !circuit) continue;
    const most = strongest(motor, circuit) * own.gear;
    const used = most ? joint.needs / most : 0;
    // Feet that come down give short knocks that a motor need not hold, so for legs only a high load is told.
    if (arm || used > 0.5) findings.push(need(used > 1 && arm ? "fail" : used > 0.5 ? "warn" : "ok", `load:${joint.id}`, msg(used > 1 && arm ? "robot.find.loadOver" : "robot.find.load", { part: part(motor.id), now: amount(joint.needs, "N·m"), max: amount(most, "N·m") }), { used, about: motor.id }));
    if (arm ? used > 0.9 && !good : !good && trip.tipped === null && joint.usual! > 0.7 * most) blame("body", arm ? "weak" : "weakLeg", { part: part(motor.id) });
    if (joint.ended && (arm || trip.tipped === null)) findings.push(need("warn", `ended:${joint.id}`, msg("robot.find.ended", { part: part(motor.id) }), { about: motor.id }));
  }
  // Wheels: what the slope and the rolling ask of each motor at a steady speed. Below a quarter of what it has there is nothing to tell.
  if (kind === "wheels") for (const { id, needs, motor, most, used } of loads) if (used > 0.25) findings.push(need(used > 1 ? "fail" : used > 0.5 ? "warn" : "ok", `load:${id}`, msg(used > 1 ? "robot.find.wheelOver" : "robot.find.wheelLoad", { part: part(motor), now: amount(needs, "N·m"), max: amount(most, "N·m") }), { used, about: motor }));
  for (const item of did) if (item.hot > item.hotMax) { findings.push(need("fail", `hot:${item.part}`, msg("robot.find.hot", { part: part(item.part), now: amount(item.hot, "°C"), max: amount(item.hotMax, "°C") }), { about: item.part, used: item.hot / item.hotMax })); blame("circuit", "hot", { part: part(item.part), now: amount(item.hot, "°C"), max: amount(item.hotMax, "°C") }, true); }
    else if (item.hot > 0.8 * item.hotMax) findings.push(need("warn", `hot:${item.part}`, msg("robot.find.warm", { part: part(item.part), now: amount(item.hot, "°C"), max: amount(item.hotMax, "°C") }), { about: item.part, used: item.hot / item.hotMax }));

  if (!good) {
    if (job.kind === "line" && trip.lost !== null) { findings.push(need("fail", "lost", msg("robot.find.lost", { t: at(trip.lost), way: amount(Math.abs(trip.along), "m") }))); blame("code", "lost", { t: at(trip.lost) }); }
    if (job.kind === "roam" && trip.hits.length && !bumps) blame("code", "hit", { t: at(trip.hits[0].t) });
    if (job.kind !== "stay" && trip.went < 0.02 && !arm) blame("code", legs ? "stillLegs" : "still");
    for (const { spot, way, least, most, off, why } of outOfReach(robot).slice(0, 3)) {
      findings.push(need("fail", `reach:${spot}`, why === "reachTurn" ? msg("robot.find.reachTurn", { n: spot + 1, off: amount(off * 1000, "mm") }) : msg("robot.find.reach", { n: spot + 1, way: amount(way * 1000, "mm"), least: amount(least * 1000, "mm"), most: amount(most * 1000, "mm") })));
      if (spot === trip.reached.length) blame("body", why, { n: spot + 1 });
    }
    if (job.kind === "carry") blame("code", carried?.taken == null ? "notTaken" : "notPut");
    if (job.kind === "spots") blame("code", trip.reached.length ? "some" : "near", { n: trip.reached.length, all: job.spots.length, off: trip.nearest < 0.1 ? amount(trip.nearest * 1000, "mm") : amount(trip.nearest, "m") });
    if (job.kind === "line") blame("code", "slow", { way: amount(Math.abs(trip.along), "m"), all: amount(trip.whole, "m") });
    // One that turns on the spot has been told why already. Neither side of it goes further than the other.
    if ((short === "circles" || short === "cramped") && !findings.some((item) => item.id === "spins")) { findings.push(need("fail", short, msg(`robot.find.${short}`, { way: amount(trip.went, "m"), room: amount(room, "m"), n: Math.round(Math.abs(trip.round) / 36) / 10 }))); blame("told", short); }
    blame("code", short ?? "stops", { way: amount(trip.went, "m") });
  }
  // Watts are measured, so how long a battery lasts can be told.
  const numbers: Report["numbers"] = [];
  const add = (key: string, value: Amount) => numbers.push({ label: msg(`robot.number.${key}`), value: msg("circuit.amount", { n: value }) });
  if (trip.reached.length) add("time", at(trip.reached.at(-1)!));
  if (!arm && job.kind !== "stay") { add("went", amount(trip.went, "m")); if (trip.t > 0.5) add("speed", amount(trip.went / trip.t, "m/s")); }
  if (job.kind === "stay" && trip.t > 0.5) add("off", amount(stay.off * 1000, "mm"));
  if (drone && trip.t > job.seconds / 2) add("high", amount(Math.max(0, stay.low + stay.high) / 2, "m"));
  add("watts", amount(trip.watts, "W"));
  // Of what is on the label, about four fifths can be used before the voltage gives way.
  const packs = (circuit?.parts ?? []).filter((item) => item.kind === "lithium");
  if (packs.length === 1 && trip.watts > 0.05 && trip.t > 1) add("lasts", amount((packs[0].values.ah * Number(packs[0].options.cells) * 3.7 * 0.8) / trip.watts, "h"));

  const notes = [msg(`robot.note.${kind}`)];
  if (arm && robot.hand) notes.push(msg("robot.note.hand"));
  if (kind === "wheels" && loads.some((item) => item.used > 0.25)) notes.push(msg("robot.note.sheet"));
  if (rolls && robot.wheels.some((wheel) => wheel.motor && (wheel.kind === "track" || wheel.rollers !== "none"))) notes.push(msg("robot.note.special"));
  if (robot.eyes.some((eye) => eye.sees === "lean")) notes.push(msg("robot.note.lean"));
  if (!arm && robot.eyes.some((eye) => eye.sees === "ahead" && circuit?.parts.some((item) => item.id === eye.part && item.kind === "distance"))) notes.push(msg("robot.note.ahead"));
  if (circuit?.parts.some((item) => runsCode(item) && langOf(item.kind) === "python")) notes.push(msg("robot.note.python"));
  if (trip.fault) return { verdict: "unknown", where: "fault", headline: msg("robot.fault", { detail: trip.fault }), findings: [], notes: [], numbers: [] };
  if (trip.unsettled) return { verdict: "unknown", where: "fault", headline: msg("robot.unsettled", { t: at(trip.t) }), findings, notes, numbers };
  if (trip.cut) return { verdict: "unknown", where: "limit", headline: msg("robot.cut", { t: at(trip.t) }), findings, notes, numbers };
  const order = { fail: 0, unknown: 1, warn: 2, ok: 3 };
  findings.sort((a, b) => order[a.level] - order[b.level] || (b.used ?? 0) - (a.used ?? 0));
  // Never a pass beside something that failed: the worst finding then says what is wrong.
  const failed = findings.some((item) => item.level === "fail");
  if (good && !failed) return { verdict: "pass", headline: msg(`robot.pass.${stood ? (drone ? "hover" : "stay") : arm && job.kind === "spots" ? "arm" : job.kind}`, roamed || stood ? { t: at(trip.t), way: amount(roamed ? trip.went : stay.off, "m") } : { t: at(trip.reached.at(-1)!) }), findings, notes, numbers };
  // When the job itself got done, the headline is what failed all the same, not what merely came close to going wrong.
  const { key, vars, where } = (good ? causes.sure : causes.first) ?? { key: "robot.fail.finding", where: "body" as Where };
  return { verdict: where === "limit" ? "unknown" : "fail", where, headline: msg(key, vars), findings, notes, numbers };
}
/** `again` tries the robot with one thing changed, to be sure of the cause before it is told. */
export function ranOf(robot: Robot, trip: Trip, again?: (robot: Robot) => Trip): Ran {
  let report = reportOf(robot, trip);
  // One that drives the wrong way gets no nearer with a full battery, but it does get much further.
  const helps = (other: Robot) => { const out = again!(other); return reportOf(other, out).verdict === "pass" || progress(other, out) > progress(robot, trip) + 0.2 || (robot.kind === "wheels" && out.tipped === null && out.went > 3 * trip.went + 0.1); };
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
  if (trip.breaks.length) return 0;
  // Of two that fall, the one that stood longer was closer.
  if (trip.tipped !== null) return robot.kind === "wheels" ? 0 : 0.5 * Math.min(1, Math.max(0, trip.tipped - job.held) / job.seconds);
  if (job.kind === "stay") {
    const off = Math.max(0, trip.stay.off - job.near / 1000);
    const wrong = robot.kind === "drone" ? Math.max(0, leastFor(job.high) - Math.max(0, trip.stay.low), trip.stay.high - job.high - roomFor(job.high)) / job.high : 0;
    return 0.5 + 0.5 / (1 + off + 2 * wrong);
  }
  if (job.kind === "carry") { const now = trip.carried; return trip.reached.length ? 1 : !now || now.taken === null ? 0.2 / (1 + 10 * (now?.missed ?? 1)) : now.lost === null ? 0.6 : 0.3 + 0.1 * Math.min(1, now.lost / job.seconds); }
  if (job.kind === "line") return Math.min(1, Math.abs(trip.along) / Math.max(0.01, trip.whole));
  if (job.kind === "roam") return Math.min(1, Math.min(trip.went, 3 * roomOf(trip)) / 3) * (trip.hits.length ? 0.5 / trip.hits.length : 1);
  const [px, py] = job.spots[trip.reached.length - 1] ?? (robot.kind === "arm" ? [0, 0] : [world.start.x, world.start.y]);
  const goal = job.spots[trip.reached.length];
  const far = goal ? Math.max(0.01, Math.hypot(goal[0] - px, goal[1] - py)) : 1;
  return (trip.reached.length + (goal ? Math.max(0, 1 - trip.nearest / far) : 0)) / job.spots.length;
}
