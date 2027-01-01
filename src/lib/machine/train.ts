import { back, checksOf, ENDS, forth, holdsStill, sideOf, yieldOf, type Check, type Setting } from "./links";
import { GRIP, HITS } from "./stock";
import type { Answer, Link, Machine, MachineTest, Msg, Shaft, Source, SourcePoint, Work } from "./types";
import type { Finding } from "../motion/types";

export const G = 9.81;
const n = (value: number, u: string) => ({ n: value, u });
/** What a person keeps up for an hour, W. */
const PERSON = 70;

export const turnsOf = (source: Source) => ["motor", "sheet", "crank"].includes(source.kind);
/** What the source gives at each speed: rpm and N·m, or metres a second and N. */
export function giveOf(source: Source): SourcePoint[] {
  switch (source.kind) {
    case "motor": return source.motor?.curve ?? [];
    case "sheet": return Array.from({ length: 21 }, (_, k): SourcePoint => { const share = k / 20; const most = source.stall * (1 - share); return [source.free * share, most, Math.min(most, source.hold)]; });
    case "crank": {
      const most = (source.hand * source.handle) / 1000;
      return [0, 0.25, 0.5, 0.75, 1, 1.5].map((share): SourcePoint => { const rpm = source.turns * share; const now = share > 1 ? 0 : most; return [rpm, now, Math.min(now, rpm > 0 ? PERSON / ((rpm * Math.PI) / 30) : now)]; });
    }
    case "push": return flat(source.push, source.speed);
    case "weight": return flat(source.kg * G, 5);
    // The weakest it gets on its way is what counts.
    case "spring": return flat(source.rate * Math.min(source.from, source.to), 5);
    case "cylinder": { const area = (Math.PI / 4) * source.bore ** 2; return flat(source.bar * 0.1 * area * 0.9, (source.flow / 60 / area) * 1000); }
  }
}
const flat = (force: number, speed: number): SourcePoint[] => [[0, force, null], [speed, force, null]];
/** How far a straight source goes, mm. */
export const wayOf = (source: Source) => (source.kind === "spring" ? Math.abs(source.from - source.to) : source.travel);
function read(points: SourcePoint[], speed: number, column: 1 | 2): number | null {
  const last = points[points.length - 1];
  if (!last || speed > last[0] * (1 + 1e-9)) return 0;
  const k = Math.max(1, points.findIndex((point) => point[0] >= speed - 1e-12));
  const [a, b] = [points[k - 1], points[k] ?? points[k - 1]];
  const [from, to] = [a[column], b[column]];
  if (from === null || to === null) return null;
  if (speed <= a[0]) return from;
  return b[0] > a[0] ? from + ((to - from) * (speed - a[0])) / (b[0] - a[0]) : from;
}

export const workEnd = (work: Work): Shaft =>
  work.kind === "turn" ? { turns: true, torque: work.torque, rpm: work.rpm } : { turns: false, force: work.kind === "lift" ? work.kg * G : work.force, speed: work.speed };
/** The first place where turning meets going straight, or null when all fits. The number of links means the work itself. */
export function misfit(machine: Machine): { at: number; turns: boolean } | null {
  let turns = turnsOf(machine.source);
  for (const [k, link] of machine.links.entries()) {
    if ((ENDS[link.kind][0] === "turns") !== turns) return { at: k, turns };
    turns = ENDS[link.kind][1] === "turns";
  }
  return (machine.work.kind === "turn") === turns ? null : { at: machine.links.length, turns };
}
/** The name of a part, with its number when there are more of the same. */
export function nameOf(machine: Machine, at: number): Msg {
  const { kind } = machine.links[at];
  const same = machine.links.filter((link) => link.kind === kind);
  const name: Msg = { key: `machine.link.${kind}` };
  return same.length < 2 ? name : { key: "machine.nth", vars: { name, n: same.indexOf(machine.links[at]) + 1 } };
}

const amount = (shaft: Shaft) => (shaft.turns ? shaft.torque : shaft.force);
const speedOf = (shaft: Shaft) => (shaft.turns ? shaft.rpm : shaft.speed);
export const wattsOf = (shaft: Shaft) => (shaft.turns ? (shaft.torque * shaft.rpm * Math.PI) / 30 : shaft.force * shaft.speed);
export const show = (shaft: Shaft): Msg => (shaft.turns ? { key: "machine.shaft.turns", vars: { torque: n(shaft.torque, "N·m"), rpm: n(shaft.rpm, "rpm") } } : { key: "machine.shaft.straight", vars: { force: n(shaft.force, "N"), speed: n(shaft.speed * 1000, "mm/s") } });

export interface Found extends Check { at: number }
/** Everything there is to say about the parts when this goes through them. */
export function allChecks(machine: Machine, between: Shaft[], once: boolean): Found[] {
  const { links, work } = machine;
  return links.flatMap((link, k) => {
    const before = links[k - 1] ? sideOf(links[k - 1], between[k - 1], between[k])[1] : 0;
    const after = links[k + 1] ? sideOf(links[k + 1], between[k + 1], between[k + 2])[0] : 0;
    const set: Setting = { hits: HITS[work.hits], hours: work.hours, minutes: work.minutes, once, side: before + after };
    return checksOf(link, between[k], between[k + 1], set).map((check) => ({ ...check, at: k }));
  });
}
/** How far each part goes for the work, against how far it can. */
function reachChecks(machine: Machine): Found[] {
  const { links, work, source } = machine;
  if (work.kind === "turn") return [];
  const list: Found[] = [];
  let way = work.travel;
  for (let k = links.length - 1; k >= 0; k -= 1) {
    const link = links[k];
    const most = link.kind === "crank" ? 2 * link.arm : link.kind === "arm" ? 1.7 * link.long : link.kind === "lever" ? link.far : link.kind === "screw" ? link.long : 0;
    if (most) list.push({ id: "reach", at: k, used: way / most, fixed: true, text: { key: "machine.check.reach", vars: { way: n(way, "mm"), most: n(most, "mm") } } });
    if (ENDS[link.kind][0] === "turns") return list;
    way *= link.kind === "lever" ? link.near / link.far : link.kind === "tackle" ? link.lines : 1;
  }
  if (!turnsOf(source)) list.push({ id: "reach", at: -1, used: way / wayOf(source), fixed: true, text: { key: "machine.check.sourceReach", vars: { way: n(way, "mm"), most: n(wayOf(source), "mm") } } });
  return list;
}

export function through(machine: Machine, end = workEnd(machine.work)): Shaft[] {
  const between = [end];
  for (let k = machine.links.length - 1; k >= 0; k -= 1) between.unshift(back(machine.links[k], between[0]));
  return between;
}
/** The source against what is asked of it. */
function sourceChecks(source: Source, need: Shaft, minutes: number): Found[] {
  const points = giveOf(source);
  const top = points[points.length - 1]?.[0] ?? 0;
  const [asked, wanted] = [speedOf(need), amount(need)];
  // 0.1 × 3 is a hair more than 0.3 in a computer. That is not too fast.
  const speed = asked > top && asked <= top * (1 + 1e-9) ? top : asked;
  const u = need.turns ? "N·m" : "N";
  const says = (value: number) => (need.turns ? n(value, "rpm") : n(value * 1000, "mm/s"));
  if (speed > top) return [{ id: "slow", at: -1, used: speed / Math.max(1e-9, top), text: { key: "machine.source.slow", vars: { need: says(speed), top: says(top) } } }];
  if (points[0][0] > 0 && speed < points[0][0] * 0.98) return [{ id: "slow", at: -1, used: points[0][0] / Math.max(1e-9, speed), text: { key: "machine.source.idle", vars: { need: says(speed), least: says(points[0][0]) } } }];
  const most = read(points, speed, 1)!;
  const list: Found[] = [{ id: "weak", at: -1, used: most > 0 ? wanted / most : 99, text: { key: "machine.source.weak", vars: { need: n(wanted, u), most: n(most, u), speed: says(speed) } } }];
  // What it can do for hours, and more when it rests before it is warm all through. The heat goes with the torque squared.
  const hours = read(points, speed, 2);
  const hold = hours === null ? null : Math.min(most, hours / Math.sqrt(1 - Math.exp(-minutes / 8)));
  if (hold !== null && most > 0) list.push({ id: "hold", at: -1, used: hold > 0 ? wanted / hold : 99, text: { key: source.kind === "crank" ? "machine.source.tired" : "machine.source.hold", vars: { need: n(wanted, u), hold: n(hold, u), minutes } } });
  return list;
}
const scaled = (work: Work, by: number): Work => ({ ...work, torque: work.torque * by, force: work.force * by, kg: work.kg * by });
const jobChecks = (machine: Machine) => { const between = through(machine); return [...sourceChecks(machine.source, between[0], machine.work.minutes), ...allChecks(machine, between, false), ...reachChecks(machine)]; };

const LIMIT = 1 + 1e-9;
const NEAR = 0.85;
/** Too much warmth in the source only shows after minutes, and some signs only say how it is made: those warn, the rest fails. */
/** For a sign of wear that does not say where it fails. Tooth wear says so itself, in hours: see SHORT in links.ts. */
const WORN = 1.8;
const SOFT = new Set(["hold", "few", "thin", "sharp", "tight", "bends", "twist", "sag", "rub", "wear"]);
export const levelOf = (check: Found): Finding["level"] => (check.used > LIMIT ? (SOFT.has(check.id) && check.used < (check.fails ?? (check.id === "wear" ? WORN : 1e9)) ? "warn" : "fail") : check.used > (check.nears ?? NEAR) && !check.fixed ? "warn" : "ok");
function told(machine: Machine, check: Found): Finding {
  const name: Msg = check.at < 0 ? { key: `machine.source.${machine.source.kind}` } : nameOf(machine, check.at);
  return { id: `${check.at}${check.id}`, level: levelOf(check), used: check.used, text: { key: "machine.told", vars: { name, text: check.text } } };
}
const worstOf = (checks: Found[]) => checks.reduce<Found | null>((worst, check) => (!worst || check.used > worst.used ? check : worst), null);
const partOf = (machine: Machine, check: Found): Msg => (check.at < 0 ? { key: `machine.source.${machine.source.kind}` } : nameOf(machine, check.at));
/** Turns of the source for one of the work, or for one metre. */
function ratioAll(between: Shaft[]): Msg | null {
  const [a, b] = [between[0], between[between.length - 1]];
  if (a.turns !== b.turns || !speedOf(b)) return null;
  const ratio = speedOf(a) / speedOf(b);
  return { key: ratio >= 1 ? "machine.ratio" : "machine.ratio.up", vars: { n: Number((ratio >= 1 ? ratio : 1 / ratio).toPrecision(3)) } };
}

/** What gets through when the end is held still. A clutch or a wheel that slips keeps the push down in everything, before it and after it. */
function jammed(machine: Machine, most: number): { flow: Shaft[]; slips: "limiter" | "wheel" | null } {
  const free: Shaft[] = [turnsOf(machine.source) ? { turns: true, torque: most, rpm: 0 } : { turns: false, force: most, speed: 0 }];
  let share = 1;
  let slips: "limiter" | "wheel" | null = null;
  machine.links.forEach((link, k) => {
    const out = forth(link.kind === "limiter" ? { ...link, slips: Infinity } : link, free[k]);
    free.push(out);
    const [most, now] = link.kind === "limiter" ? [link.slips, amount(free[k])] : link.kind === "wheel" ? [GRIP[link.grip] * link.kg * G, amount(out)] : [1, 0];
    if (now * share > most) { share = most / now; slips = link.kind as "limiter" | "wheel"; }
  });
  return { flow: free.map((shaft) => (shaft.turns ? { ...shaft, torque: shaft.torque * share } : { ...shaft, force: shaft.force * share })), slips };
}

const nothing = (key: string, vars?: Msg["vars"]): Answer => ({ verdict: "unknown", headline: { key, vars }, numbers: [], findings: [], notes: [], curve: [], need: null, off: 0, between: [] });
function outCurve(machine: Machine): Pick<Answer, "curve" | "need" | "unit" | "x"> {
  const { source, links, work } = machine;
  const points = giveOf(source);
  // Limiters are left out here: they show in the checks.
  const plain = links.filter((link): link is Link => link.kind !== "limiter");
  const send = (speed: number, push: number) => plain.reduce((into, link) => forth(link, into), turnsOf(source) ? { turns: true, torque: push, rpm: speed } as Shaft : { turns: false, force: push, speed } as Shaft);
  const straight = work.kind !== "turn";
  const known = points.length > 0 && points.every((point) => point[2] !== null);
  const curve = points.map(([speed, most, hold]) => {
    const out = send(speed, most);
    return { rpm: straight ? speedOf(out) * 1000 : speedOf(out), torque: amount(out), watts: wattsOf(out), ...(known ? { hold: amount(send(speed, hold!)) } : {}) };
  });
  const end = workEnd(work);
  return { curve, need: { rpm: straight ? speedOf(end) * 1000 : speedOf(end), torque: amount(end) }, unit: straight ? "N" : "N·m", ...(straight ? { x: "mm/s" as const } : {}) };
}
/** Where the source settles when nothing holds its speed back: turns or metres a second of the work. */
function settles(machine: Machine, between: Shaft[]): Shaft | null {
  if (!["motor", "sheet"].includes(machine.source.kind)) return null;
  const points = giveOf(machine.source);
  const wanted = amount(between[0]);
  let at = -1;
  for (let k = 1; k < points.length; k += 1) if (points[k - 1][1] >= wanted && points[k][1] < wanted) at = points[k - 1][0] + ((points[k][0] - points[k - 1][0]) * (points[k - 1][1] - wanted)) / (points[k - 1][1] - points[k][1]);
  if (at < 0) return null;
  const share = at / Math.max(1e-9, speedOf(between[0]));
  const end = between[between.length - 1];
  return end.turns ? { ...end, rpm: end.rpm * share } : { ...end, speed: end.speed * share };
}

export function runTrain(machine: Machine, test: MachineTest): Answer {
  const { source, links, work } = machine;
  if (source.kind === "motor" && !source.motor) return nothing("machine.unknown.motor");
  const wrong = misfit(machine);
  if (wrong) {
    const into: Msg = wrong.at < links.length ? nameOf(machine, wrong.at) : { key: `machine.work.${work.kind}` };
    return nothing(wrong.turns ? "machine.unknown.turns" : "machine.unknown.straight", { name: into });
  }
  const between = through(machine);
  const checks = jobChecks(machine);
  const share = links.reduce((all, link) => all * yieldOf(link), 1);
  const ratio = ratioAll(between);
  const notes: Msg[] = [{ key: "machine.note.steady" }, { key: "machine.note.strength" }];
  if (links.some((link) => "of" in link && ["pla", "petg", "nylonPrint"].includes(link.of))) notes.push({ key: "machine.note.printed" });
  if (work.kind === "turn" || source.kind === "spring" || source.kind === "weight") notes.push({ key: "machine.note.start" });
  const numbers = [
    { label: { key: "machine.num.in" }, value: show(between[0]) },
    ...(ratio ? [{ label: { key: "machine.num.ratio" }, value: ratio }] : []),
    { label: { key: "machine.num.share" }, value: { key: "machine.value", vars: { n: n(share * 100, "%") } } },
    { label: { key: "machine.num.power" }, value: { key: "machine.value", vars: { n: n(wattsOf(between[0]), "W") } } },
  ];
  const still = links.some(holdsStill);

  if (test === "jam") {
    const points = giveOf(source);
    // A stuck handle is pulled harder than one that goes round, and a spring may stick while it is still tight.
    const most = Math.max(...points.slice(0, Math.max(1, Math.ceil(points.length / 4))).map((point) => point[1])) * (source.kind === "crank" ? 2 : source.kind === "spring" ? Math.max(source.from, source.to) / Math.max(1e-9, Math.min(source.from, source.to)) : 1);
    const { flow, slips } = jammed(machine, most);
    const found = allChecks(machine, flow, true).filter((check) => !check.fixed);
    // A wheel that spins on the spot breaks nothing: its share of its grip is shown, and is never what fails.
    const worst = worstOf(found.filter((check) => check.id !== "grip"));
    const bad = worst !== null && worst.used > LIMIT;
    return {
      verdict: bad ? "fail" : "pass", between: flow, findings: found.map((check) => ({ ...told(machine, check), level: check.id === "grip" ? "ok" : check.used > LIMIT ? "fail" : check.used > NEAR ? "warn" : "ok" })), notes: [{ key: "machine.note.jam" }, ...(links.some((link) => link.kind === "crank") ? [{ key: "machine.note.jamCrank" }] : []), notes[1]], curve: [], need: null, off: 0.3,
      headline: bad ? { key: "machine.jam.breaks", vars: { name: partOf(machine, worst) } } : { key: slips ? `machine.jam.slips.${slips}` : "machine.jam.holds" },
      numbers: [{ label: { key: "machine.num.jamIn" }, value: { key: "machine.value", vars: { n: n(most, flow[0].turns ? "N·m" : "N") } } }, { label: { key: "machine.num.jamOut" }, value: { key: "machine.value", vars: { n: n(amount(flow[flow.length - 1]), work.kind === "turn" ? "N·m" : "N") } } }],
    };
  }
  if (test === "most") {
    const chart = outCurve(machine);
    // With nothing asked yet, one of whatever it is stands in for it.
    const asked = amount(workEnd(work));
    const base: Machine = asked ? machine : { ...machine, work: { ...work, torque: 1, force: 1, kg: 1 } };
    // What is wrong whatever it carries has to be put right first.
    const broken = worstOf(checks.filter((check) => check.fixed && levelOf(check) === "fail"));
    if (broken) return { ...nothing(broken.at < 0 ? "machine.job.short" : "machine.job.breaks", { name: partOf(machine, broken) }), verdict: "fail", between, notes, ...chart, off: 0.25, numbers, findings: [told(machine, broken)] };
    // The same signs that make the job fail set the limit, and so does the warmth.
    const worst = (by: number) => worstOf(jobChecks({ ...machine, work: scaled(base.work, by) }).filter((check) => !check.fixed && (!SOFT.has(check.id) || check.id === "hold" || check.id === "wear")).map((check) => (check.id === "wear" ? { ...check, used: check.used / (check.fails ?? WORN) } : check)));
    const soft = (check: Found | null) => check !== null && check.used <= LIMIT;
    const speed = work.kind === "turn" ? n(work.rpm, "rpm") : n(work.speed * 1000, "mm/s");
    // With next to nothing to move it already gives up: the part that does is named, and nothing is said of power that never goes in.
    const idle = worst(1e-6);
    if (!soft(idle)) return { ...nothing(idle ? "machine.most.noneFor" : "machine.most.none", idle ? { name: partOf(machine, idle), speed } : undefined), verdict: "fail", between, notes, ...chart, off: 0.25, numbers: numbers.slice(1, -1), findings: idle ? [{ ...told(machine, idle), level: "fail" }] : [] };
    let [low, high] = [1e-6, 1e6];
    for (let k = 0; k < 80; k += 1) { const middle = Math.sqrt(low * high); if (soft(worst(middle))) low = middle; else high = middle; }
    const most = amount(workEnd(base.work)) * low;
    const first = worst(low * 1.001);
    const says = work.kind === "turn" ? n(most, "N·m") : work.kind === "lift" ? n(base.work.kg * low * 1000, "g") : n(most, "N");
    // What goes in and through it is told for the most it can do, not for the job on the other tab.
    const full = through({ ...machine, work: scaled(base.work, low) });
    return {
      verdict: "pass", between: full, findings: [], notes, ...chart, off: 0.25,
      headline: first ? { key: first.id === "hold" ? "machine.most.warm" : "machine.most.is", vars: { most: says, name: partOf(machine, first), speed } } : { key: "machine.most.none" },
      numbers: [{ label: { key: "machine.num.most" }, value: { key: "machine.value", vars: { n: says } } }, ...(asked ? [{ label: { key: "machine.num.times" }, value: { key: "machine.times", vars: { n: Number(low.toPrecision(3)) } } }] : []), { label: { key: "machine.num.inMost" }, value: show(full[0]) }, ...numbers.slice(1, -1), { label: { key: "machine.num.powerMost" }, value: { key: "machine.value", vars: { n: n(wattsOf(full[0]), "W") } } }],
    };
  }

  const findings = checks.map((check) => told(machine, check));
  const failing = checks.filter((check) => levelOf(check) === "fail");
  const warned = checks.filter((check) => levelOf(check) === "warn");
  const worst = worstOf(failing) ?? worstOf(warned);
  if (work.kind === "lift") findings.push({ id: "off", level: still ? "ok" : "warn", text: { key: still ? "machine.off.stays" : "machine.off.sinks" } });
  const real = settles(machine, between);
  if (real) numbers.push({ label: { key: "machine.num.settles" }, value: show(real) });
  if (work.kind !== "turn") {
    // A crank goes fastest in the middle of its way. One way is always half a turn.
    const crank = links.findIndex((link) => link.kind === "crank");
    const seconds = crank < 0 ? work.travel / 1000 / work.speed : 30 / Math.max(1e-9, speedOf(between[crank]));
    numbers.push({ label: { key: "machine.num.time" }, value: { key: "machine.value", vars: { n: n(seconds, "s") } } });
  }
  if (source.kind === "spring") numbers.push({ label: { key: "machine.num.stored" }, value: { key: "machine.value", vars: { n: n((source.rate * Math.abs(source.from ** 2 - source.to ** 2)) / 2000, "J") } } });
  return {
    verdict: failing.length ? "fail" : warned.length || (work.kind === "lift" && !still) ? "warn" : "pass", numbers, findings, notes, ...outCurve(machine), curve: [], off: 0.25, between,
    headline: !worst ? { key: work.kind === "lift" && !still ? "machine.job.sinks" : "machine.job.pass" }
      : failing.length ? { key: worst.at < 0 ? (worst.id === "slow" ? "machine.job.slow" : worst.id === "reach" ? "machine.job.short" : "machine.job.weak") : "machine.job.breaks", vars: { name: partOf(machine, worst) } }
        : { key: worst.id === "hold" ? "machine.job.warm" : "machine.job.near", vars: { name: partOf(machine, worst) } },
  };
}
/** How bad it is: for comparing one design with another. `worst` is the share used by the worst part. */
export function trouble(machine: Machine, test: MachineTest): { score: number; worst: number; passes: boolean } {
  if (misfit(machine)) return { score: 1e9, worst: 99, passes: false };
  let checks: Found[];
  if (test === "jam") {
    const answer = runTrain(machine, "jam");
    checks = answer.findings.map((item) => ({ id: item.id, at: 0, used: item.used ?? 0, text: item.text }));
  } else checks = jobChecks(machine);
  const over = checks.filter((check) => test === "jam" ? check.used > LIMIT : levelOf(check) !== "ok");
  return {
    score: over.reduce((sum, check) => sum + Math.log(1 + check.used) * (levelOf(check) === "fail" ? 3 : 1), 0), worst: Math.max(0, ...checks.filter((check) => !check.fixed || check.used > 1).map((check) => check.used)),
    passes: test === "jam" ? over.length === 0 : !checks.some((check) => levelOf(check) === "fail"),
  };
}
