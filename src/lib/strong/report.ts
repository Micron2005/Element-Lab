import { layerPercent } from "../build/mixes";
import type { Lump } from "../build/real";
import { applyPose, type ResolvedPart } from "../build/resolve";
import { bendsOff, between, givesWay } from "../build/tried";
import { msg, type Design, type Finding, type Msg, type TestReport, type Vec } from "../build/types";
import type { Trouble } from "./field";
import { most, usedAt } from "./field";
import { forceOf, GRAVITY, INFILL, type Asked, type Strong } from "./judge";
import type { Way } from "./limits";

/** What the solver answered for the present settings: its result, or why it could not. Null while it is still at work. */
export type Solved = Strong | { trouble: Trouble | "app"; detail?: string } | null;

export interface StrongReport extends TestReport {
  target: ResolvedPart;
  /** Most weight that keeps the margin and the droop limit, kg. For a twist: N·m. */
  safeKg?: number;
  worstUsed?: number;
}

/**
 * The load at which a column gives way when it could bow out at `sideways` (Euler's load, for a perfectly straight elastic column) and
 * be crushed at `crush`. A long one bows out at Euler's load. One of middle length yields on the inside of the bow before that, and
 * gives way to both together: J. B. Johnson's parabola, crush x (1 - crush / (4 x sideways)), which meets Euler's curve where the
 * sideways load is half the crushing load (Shigley's Mechanical Engineering Design, section 4-13, "Columns of intermediate length";
 * AISC 360 section E3 draws nearly the same curve for steel and comes out a little lower). The rule is used while the sideways load
 * is within three times the crushing load and fades out by four times, where it would take off less than a sixteenth.
 */
export function withCrushing(crush: number, sideways: number): number {
  if (!(crush > 0) || !(sideways < 4 * crush) || sideways <= crush / 2) return sideways;
  const share = Math.min(1, 4 - sideways / crush);
  return crush * (1 - (share * crush) / (4 * sideways));
}

/** Above this share of its length a bend is so large that sums for small bends drift off. */
export const BIG_BEND = 0.12;
/** Still moving by more than this when the bricks were made finer. */
const UNSETTLED = 0.12;
/** Giving way sideways is shown, and counts, up to this many times the push asked for or held. */
const SIDEWAYS_SHOWN = 100;
/** A sideways sum that did not settle may be some way too high. Within this many times what would break the part, it is no answer. */
const SIDEWAYS_NEAR = 5;

/** Where a curve through these steps first reaches a value; Infinity when it never does. */
function reaches(steps: { force: number; v: number }[], value: number): number {
  let last = { force: 0, v: 0 };
  for (const step of steps) {
    if (step.v >= value) return last.force + ((step.force - last.force) * (value - last.v)) / Math.max(1e-12, step.v - last.v);
    last = step;
  }
  return Infinity;
}

export function strongReport(design: Design, asked: Asked, strong: Strong): StrongReport {
  const { target, stock, job } = asked;
  const { margin, droop: limit, staysOn } = design.tests.load;
  const load = design.tests.load;
  const force = forceOf(load);
  const named = msg("build.plainText", { text: target.part.name });
  const twisted = job.twist === true;
  const amount = (n: number): Msg => (twisted ? msg("build.unit.nm", { n: n / 1000 }) : msg("build.unit.kg", { n: n / GRAVITY }));
  const inDesign = (at: Vec) => applyPose(target.pose, at);
  const reach = load.held === "both" && asked.rests ? asked.long : Math.max(strong.reach, asked.long * 0.05);
  const allowed = reach / limit;
  const findings: Finding[] = [];
  const notes: Msg[] = [msg(strong.bent ? "build.strong.note.rubber" : "build.strong.note.how", { bricks: strong.bricks })];
  const known = asked.known;

  let used: number;
  let way: Way;
  let place: Vec;
  let droop: number;
  let holds: number;
  let breaks: number;
  let sagsAt: number;
  /** How far it moves with no push on it at all, under its own weight. */
  let sagOwn: number | null = null;
  // The place that is used most under a given push. It need not be the one that was worst under the push typed when the sums were done.
  let weakest: ((f: number) => Strong["spots"][number]) | null = null;
  /** The push that the bend and the worst place were seen at, where that is less than what was asked. */
  let reached: number | null = null;
  if (strong.bent) {
    const { steps, stopped } = strong.bent;
    const at = steps.find((step) => step.force >= force * 0.999) ?? null;
    const last = at ?? steps[steps.length - 1];
    const strength = steps.map((step) => ({ force: step.force, v: step.used }));
    [way, place, droop] = [last.way, last.at, last.moves];
    used = last.used * margin;
    holds = reaches(strength, 1 / margin);
    breaks = reaches(strength, 1);
    sagsAt = reaches(steps.map((step) => ({ force: step.force, v: step.moves })), allowed);
    if (!at && (stopped === "slow" || stopped === "torn")) {
      // It tore before the whole push was on, or the time ran out on the way there. What is told is what was seen, at the push it was seen at.
      reached = last.force;
      holds = Math.min(holds, last.force);
      if (stopped === "slow") {
        findings.push({ id: "not-followed", level: "unknown", part: target.id, text: msg("build.strong.check.notFollowed", { load: amount(last.force), droop: { mm: last.moves } }) });
        notes.push(msg("build.strong.note.slow", { reached: amount(last.force), load: amount(force) }));
      }
    } else if (!at) {
      // It ran away before the whole push was on.
      findings.push({ id: "runs-away", level: "fail", used: Math.max(1.01, force / last.force), part: target.id, place: inDesign(place), text: msg("build.strong.check.runsAway", { load: amount(last.force), droop: { mm: last.moves } }) });
      holds = Math.min(holds, last.force);
    } else if (!Number.isFinite(breaks)) notes.push(msg(stopped === "wild" ? "build.strong.note.beyond" : "build.strong.note.looked", { load: amount(steps[steps.length - 1].force) }));
    findings.push({ id: "stretch", level: "ok", part: target.id, text: msg("build.strong.check.stretch", { percent: (last.stretch - 1) * 100 }) });
  } else {
    const worst = (f: number) => strong.spots.reduce((best, spot) => { const u = usedAt(job.limits, spot, f); return u.used > best.u.used ? { u, spot } : best; }, { u: { used: -1, way: "stuff" as Way }, spot: strong.spots[0] });
    const now = worst(force);
    weakest = (f) => worst(f).spot;
    [used, way, place] = [now.u.used * margin, now.u.way, now.spot.at];
    holds = most((f) => worst(f).u.used * margin);
    breaks = most((f) => worst(f).u.used);
    const moves = (f: number): number => {
      let top = 0;
      const { loadMoves: a, ownMoves: b } = strong.field;
      const w = job.way;
      for (let i = 0; i < a.length; i += 3) {
        const m = [a[i] * f + b[i], a[i + 1] * f + b[i + 1], a[i + 2] * f + b[i + 2]];
        top = Math.max(top, w ? Math.abs(m[0] * w[0] + m[1] * w[1] + m[2] * w[2]) : Math.hypot(m[0], m[1], m[2]));
      }
      return top;
    };
    droop = moves(force);
    sagOwn = moves(0);
    sagsAt = known && !twisted ? most((f) => moves(f) / allowed) : Infinity;
  }
  // A flat face that is pressed, by the push or by what holds the part up against it: the push over the face (round 11). Right under a push
  // or a grip the bricks are not read, so a small boss, pad or foot is judged by this plain sum, and it counts like any other limit.
  const faces = strong.bent ? [] : strong.bearing ?? [];
  const pressed = faces.reduce<(typeof faces)[number] | null>((worst, face) => (!worst || face.perN > worst.perN ? face : worst), null);
  /** The push at which the stress alone is too much, before the pressed face is counted. */
  const cracks = breaks;
  if (pressed) { holds = Math.min(holds, 1 / (pressed.perN * margin)); breaks = Math.min(breaks, 1 / pressed.perN); }
  const crushed = pressed !== null && 1 / pressed.perN <= cracks;
  // A sideways sum that did not settle is no answer: the check is said not to have been made, and is never counted as a load of nothing.
  // Far above anything asked of the part, an unsettled number does no harm: only near the push that is asked for or held is the check lost.
  // Sums that ran wild left no number at all.
  const lost = known && strong.sidewaysUnsure === true && (!Number.isFinite(strong.sideways) || strong.sideways < SIDEWAYS_NEAR * margin * Math.max(force, Number.isFinite(holds) ? holds : force));
  const alone = known && !lost ? strong.sideways : Infinity;
  // A column of middle length is crushed and bows out at once, before it would do either alone. A twist has no such rule.
  const sideways = twisted ? alone : withCrushing(breaks, alone);
  const over = (force * margin) / sideways;
  const holdsAll = Math.min(holds, sideways / margin);
  const byMargin = Math.min(holdsAll, sagsAt);
  // A real one most likely gives way somewhere in a band around the worked-out breaking load. Whether the weakest place is bent or pulled is judged
  // at that load, not at the one typed, so the band stays where it is while the weight changes.
  const breaking = Math.min(breaks, sideways);
  const judgedAt = Number.isFinite(breaking) ? breaking : force;
  const [low, high] = givesWay(stock, target.part, weakest !== null && !(crushed && breaks <= sideways) && bends(asked, weakest(judgedAt), judgedAt), staysOn);
  // Where giving way sideways decides, what its own sum still moved by counts too.
  const spread = Math.min(0.4, Math.max(strong.change, sideways < breaks ? strong.sidewaysChange ?? 0 : 0));
  // Nothing is called safe that lies above the low end of the app's own band.
  const realAt = breaking * low * (1 - spread);
  const safe = Math.min(byMargin, realAt);
  const pressedUsed = pressed ? pressed.perN * force * margin : 0;
  const fails = { strength: used > 1 + 1e-9, pressed: pressedUsed > 1 + 1e-9, sideways: over > 1 + 1e-9, droop: known && !twisted && droop > allowed * (1 + 1e-9), away: findings.some((item) => item.id === "runs-away"), real: force > realAt * (1 + 1e-9) };
  const broke = fails.strength || fails.pressed || fails.sideways || fails.away;
  // The headline gives the load to count on, and says which limit sets it. What the other limit would allow goes in a note, to keep it short.
  const lowest = realAt < byMargin ? "real" : sagsAt < holdsAll * 0.995 ? "sag" : "margin";
  // What gives way under its own weight has no load to count on.
  const none = !twisted && safe <= 1e-9;
  const sags = (load.way ?? "bottom") === "bottom";
  // One word for it in the headline, the row and the check: pushed downwards it sags, any other way it gives.
  const words = { gives: msg(sags ? "build.word.sags" : "build.word.givesBy"), yields: msg(sags ? "build.word.sags" : "build.word.gives") };
  const countOn = (after: "breaks" | "real"): Msg => (none ? msg("build.load.limit.own") : msg(`build.strong.limit.${after === "breaks" ? lowest : lowest === "real" ? "count" : "countSag"}`, { holds: amount(holdsAll), safe: amount(safe), load: amount(force), ...words }));
  // Only a weight that hangs on it makes it sag. Pulled, pushed in or pushed sideways it gives.

  findings.push({ id: "strength", level: fails.strength ? "fail" : "ok", used, part: target.id, place: inDesign(place), text: msg(`build.strong.check.${way}`, { percent: (used / margin) * 100 }) });
  // Each pressed face has its own line once it comes within four times of what breaks the part, or fails.
  for (const face of faces) {
    const use = face.perN * force * margin;
    if (use > 1 + 1e-9 || 1 / face.perN < 4 * cracks) findings.push({ id: `pressed-${face.where}`, level: use > 1 + 1e-9 ? "fail" : "ok", used: use, part: target.id, place: inDesign(face.at), text: msg(`build.strong.check.pressed.${face.where}`, { percent: (use / margin) * 100, load: amount(1 / face.perN) }) });
  }
  if (faces.some((face) => 1 / face.perN < 4 * cracks)) notes.push(msg("build.strong.note.pressed"));
  if (known && !twisted) findings.push({ id: "droop", level: fails.droop ? "fail" : "ok", used: droop / allowed, part: target.id, ...(fails.droop ? { place: inDesign(furthest(strong, force)) } : {}), text: msg(sags ? "build.load.check.droop" : "build.strong.check.gives", { droop: { mm: droop }, limit: { mm: allowed } }) });
  if (sideways < SIDEWAYS_SHOWN * Math.max(force, holds)) findings.push({ id: "sideways", level: fails.sideways ? "fail" : "ok", used: over, part: target.id, place: inDesign(furthest(strong, force)), text: msg("build.strong.check.sideways", { load: amount(sideways) }) });
  if (lost) findings.push({ id: "sideways-unknown", level: "unknown", part: target.id, text: msg("build.strong.check.sidewaysUnknown") });
  if (sideways < 0.97 * Math.min(alone, breaks)) notes.push(msg("build.strong.note.middle", { alone: amount(alone), crush: amount(breaks), both: amount(sideways) }));
  if (lowest === "real") {
    findings.push({ id: "real", level: fails.real ? "fail" : "ok", used: force / Math.max(1e-12, realAt), part: target.id, place: inDesign(place), text: msg("build.strong.check.real", { safe: amount(realAt) }) });
    notes.push(msg("build.strong.note.realLimits", { safe: amount(safe), holds: amount(byMargin) }));
  } else if (lowest === "sag" && broke) notes.push(msg("build.strong.note.sagLimits", { ...words, safe: amount(safe), holds: amount(holdsAll) }));
  if (!known) findings.push({ id: "droop-unknown", level: "unknown", text: msg("build.load.droopUnknown", { material: stock.name }), part: target.id });

  // What is held and pushed is only a picture of the real thing.
  if (asked.leans) notes.push(msg("build.load.note.screws"), msg("build.strong.note.leans"));
  // Held at its holes with nothing behind it, no wall is in the sums: the note must not name one.
  else notes.push(msg(asked.rests ? "build.load.note.rests" : asked.bare ? "build.strong.note.bare" : load.held === "holes" ? "build.load.note.screws" : "build.load.note.fixed"));
  if (asked.single) notes.push(msg("build.strong.note.single"));
  if (way === "layers" && broke) notes.push(msg("build.pressure.note.layers", { percent: layerPercent(stock) }));
  if (way === "grain" && broke) notes.push(msg("build.load.note.grain"));
  // One kind of load at a time: a wheel, drum or belt on a shaft also pulls it sideways.
  if (twisted) notes.push(msg("build.strong.note.twistOnly"));
  if (job.hollow) notes.push(msg("build.strong.note.hollow", { percent: target.part.infill ?? INFILL.pct, wall: { mm: job.hollow.skin } }));
  // Pulled or pushed any other way than down, what it gives by may be mostly its own weight, which a reader would take for stretch (B11-13).
  if (known && !twisted && !sags && sagOwn !== null && sagOwn > 0.3 * droop) notes.push(msg("build.strong.note.ownSag", { gives: { mm: droop }, own: { mm: sagOwn } }));
  if (!strong.bent && known && !twisted && droop > BIG_BEND * reach) notes.push(msg("build.strong.note.bigBend"));
  if (strong.change > UNSETTLED) notes.push(msg("build.strong.note.unsettled", { percent: strong.change * 100 }));
  if (staysOn && stock.longTermGuess) notes.push(msg("build.note.lastingGuess"));
  if (stock.grade.acrossGuess && way === "layers") notes.push(msg("build.note.layerGuess"));
  if (target.part.making === "moulded") notes.push(msg("build.note.moulded"));
  if (stock.tried) notes.push(msg("build.tried.used"));
  if (stock.density === null) notes.push(msg("build.load.note.noWeight"));
  // What no sum here counts, said in every answer: warmth, and a load that comes and goes very many times (B10-8).
  notes.push(msg("build.strong.note.once"));

  const off = bendsOff(stock, staysOn) + (strong.bent ? 0.15 : 0);
  // Followed only part of the way and nothing wrong so far: that is no pass and no fail.
  const short = reached !== null && strong.bent?.stopped === "slow";
  const verdict = broke || fails.real || fails.droop ? "fail" : short || lost ? "unknown" : known ? "pass" : "unknown";
  const seenAt = amount(reached ?? force);
  const kind = fails.away ? "away" : fails.sideways && over > Math.max(used, pressedUsed) ? "sideways" : fails.pressed && pressed && pressedUsed > used ? `pressed.${pressed.where}` : way === "stuff" && stock.family === "metal" ? "bent" : way;
  return {
    verdict, target, worstUsed: Math.max(used, over, pressedUsed),
    ...(verdict === "pass" ? {} : { blame: verdict === "fail" ? "design" as const : "limit" as const }),
    headline: broke ? msg(`build.strong.fail.${kind}`, { part: named, load: amount(force), safe: amount(safe), limit: countOn("breaks") })
      : fails.real ? msg("build.strong.fail.real", { part: named, load: amount(force), real: amount(realAt), safe: amount(safe), limit: countOn("real") })
      : fails.droop && !twisted && sagsAt <= 1e-9 ? msg("build.load.fail.droopOwn", { part: named, droop: { mm: sagOwn ?? droop } })
      : fails.droop ? msg("build.strong.fail.droop", { ...words, part: named, load: seenAt, safe: amount(sagsAt), droop: { mm: droop } })
      : short ? msg("build.strong.slow", { ...words, part: named, load: amount(force), reached: seenAt, droop: { mm: droop } })
      : lost ? msg("build.strong.sidewaysUnknown", { ...words, part: named, load: amount(force), droop: { mm: droop } })
      : !known ? msg("build.strong.halfKnown", { ...words, load: amount(force), material: stock.name })
      : twisted ? msg("build.strong.passTwist", { part: named, load: amount(force), angle: (strong.turns * force * 180) / Math.PI })
      : msg("build.strong.pass", { ...words, part: named, load: amount(force), droop: { mm: droop } }),
    findings: findings.sort((a, b) => (b.used ?? 0) - (a.used ?? 0)),
    notes,
    numbers: [
      ...(Number.isFinite(safe) ? [{ label: msg(twisted ? "build.strong.number.safeTwist" : "build.number.safeLoad"), value: amount(safe) }] : []),
      ...(Number.isFinite(breaking) ? [{ label: msg("build.number.breaks"), value: twisted ? msg("build.between", { low: amount(breaking * low * (1 - spread)), high: amount(breaking * high * (1 + spread)) }) : between((breaking / GRAVITY), [low * (1 - spread), high * (1 + spread)], "kg") }] : []),
      ...(known && !twisted ? [{ label: msg(sags ? "build.number.droop" : "build.strong.number.gives"), value: msg("build.unit.length", { n: { mm: droop } }) }, { label: msg(sags ? "build.number.droopReal" : "build.strong.number.givesReal"), value: msg("build.between", { low: msg("build.unit.length", { n: { mm: droop * (1 - off) } }), high: msg("build.unit.length", { n: { mm: droop * (1 + off) } }) }) }] : []),
    ],
    ...(Number.isFinite(safe) ? { safeKg: safe / (twisted ? 1000 : GRAVITY) } : {}),
  };
}

/** Whether the stress at the weakest place fades towards the middle, as in a bend, or runs right through, as in a pull. */
function bends({ job }: Asked, spot: Strong["spots"][number] | undefined, force: number): boolean {
  if (!spot) return false;
  const at = (a: number[], b: number[]) => job.limits.used(a.map((v, i) => v * force + b[i])).used;
  return at(spot.loadMid, spot.ownMid) < 0.5 * at(spot.load, spot.own);
}

/** The spot on the skin that moves most. */
function furthest(strong: Strong, force: number): Vec {
  const { at, loadMoves, ownMoves } = strong.field;
  let [best, top] = [0, -1];
  for (let i = 0; i < at.length; i += 3) {
    const m = strong.bent ? Math.hypot(strong.bent.moves[i], strong.bent.moves[i + 1], strong.bent.moves[i + 2]) : Math.hypot(...[0, 1, 2].map((k) => loadMoves[i + k] * force + ownMoves[i + k]));
    if (m > top) [best, top] = [i, m];
  }
  return [at[best], at[best + 1], at[best + 2]];
}

/**
 * Whether changes are looked for after this answer: only after a failure that a change of size, material or direction can mend. A part in
 * pieces, or one that could not be followed, is not helped by any of them, so the page must not say that changes are being tried.
 */
export const seeksFixes = (report: TestReport): boolean => report.verdict === "fail" && report.headline.key.startsWith("build.strong.fail");

/** A part in pieces that do not touch carries nothing from one to the other: said at once, with the loose piece's size, and nothing is worked out. */
export function piecesReport(target: ResolvedPart, pieces: readonly Lump[]): StrongReport {
  const loose = pieces[1];
  const size = (i: number) => ({ mm: loose.high[i] - loose.low[i] });
  return {
    verdict: "fail", blame: "design", findings: [], notes: [], numbers: [], target,
    headline: msg("build.strong.pieces", { part: msg("build.plainText", { text: target.part.name }), n: pieces.length, x: size(0), y: size(1), z: size(2) }),
  };
}

/** Why the solver gave no answer, in plain words. */
export function troubleReport(target: ResolvedPart, { trouble, detail }: { trouble: Trouble | "app"; detail?: string }): StrongReport {
  const text = trouble === "app" ? msg("build.fault.app", { detail: detail ?? "?" }) : msg(`build.strong.trouble.${trouble}`, { part: msg("build.plainText", { text: target.part.name }) });
  return { verdict: "unknown", blame: trouble === "app" ? "fault" : "limit", headline: text, findings: [], notes: [], numbers: [], target };
}

/** How far the two ways of working out the same bend lie apart, as a share of the larger. */
export function apart(strong: Strong, force: number, formula: number): number {
  const { loadMoves: a, ownMoves: b } = strong.field;
  let top = 0;
  for (let i = 0; i < a.length; i += 3) top = Math.max(top, Math.hypot(a[i] * force + b[i], a[i + 1] * force + b[i + 1], a[i + 2] * force + b[i + 2]));
  return Math.abs(top - formula) / Math.max(top, formula, 1e-12);
}

/** The bent, coloured shape for the picture: places, and how much of what you allow is used (1 is all of it; -1 marks what is held, -2 what is pushed). */
export interface Shown { points: Float32Array; triangles: Uint32Array; used: Float32Array; times: number }
export function shown(design: Design, asked: Asked, strong: Strong, worst: number, size: number): Shown {
  const force = forceOf(design.tests.load);
  const { margin } = design.tests.load;
  const { field, bent } = strong;
  const n = field.at.length / 3;
  const moves = new Float32Array(n * 3);
  let top = 0;
  for (let i = 0; i < n * 3; i += 1) moves[i] = bent ? bent.moves[i] : field.loadMoves[i] * force + field.ownMoves[i];
  for (let i = 0; i < n * 3; i += 3) top = Math.max(top, Math.hypot(moves[i], moves[i + 1], moves[i + 2]));
  // Small bends are drawn larger, in round numbers, so that they can be seen. Large ones as they are.
  const wanted = asked.known && top > 0 ? (0.08 * size) / top : 0;
  const times = !asked.known ? 0 : wanted <= 1.5 ? 1 : nicely(wanted);
  const points = new Float32Array(n * 6);
  const used = new Float32Array(n);
  const s = new Array<number>(6);
  for (let i = 0; i < n; i += 1) {
    for (let k = 0; k < 3; k += 1) { points[i * 6 + k] = field.at[i * 3 + k] + moves[i * 3 + k] * times; points[i * 6 + 3 + k] = field.out[i * 3 + k]; }
    if (field.held[i]) used[i] = -1;
    else if (field.pushed[i]) used[i] = -2;
    else {
      for (let k = 0; k < 6; k += 1) s[k] = field.load[i * 6 + k] * force + field.own[i * 6 + k];
      // The very skin of a sharp corner shows more than counts. Nothing is painted worse than the weakest place was judged.
      used[i] = Math.min(worst, (bent ? bent.used[i] : asked.job.limits.used(s).used) * margin);
    }
  }
  return { points, triangles: field.triangles, used, times };
}
const nicely = (v: number): number => { const ten = 10 ** Math.floor(Math.log10(v)); const lead = v / ten; return (lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * ten; };
