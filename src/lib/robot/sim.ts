import { brainsFor, type Coded } from "../code/brains";
import { Sim, Unsettled, type Shaft } from "../circuit/engine";
import type { Circuit, CircuitPart } from "../circuit/types";
import { Arm, Grip, type Carried } from "./arm";
import { Drive } from "./drive";
import { fitted, moversOf, ohmsOf, setting, strongest } from "./parts";
import { Stand } from "./stand";
import type { Eye, Frame, Robot, Spot } from "./types";
import { DEG, floorLight, isLoop, lampLight, lineLong, nearLine, onLine, rayTo, slopeAt, turnBy } from "./world";

export const FPS = 30;
/** Seconds between two looks of the usual distance sensor. */
const LOOKS = 0.04;

const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** What one motor did. */
export interface Did {
  part: string;
  /** The wheel or joint it turns. */
  id: string;
  /** Seconds it had current worth mentioning, and seconds it had a lot but did not turn. */
  fed: number;
  stuck: number;
  /** Seconds it turned, but with nearly all of its voltage lost in its own wire: about as slow as when it is held. */
  crawl: number;
  /** Radians its wheel or joint went forward and back, and the fastest, in rounds a minute. */
  ahead: number;
  back: number;
  most: number;
  /** The same seconds, counted only while the robot leaned against nothing. */
  free: { fed: number; stuck: number; crawl: number };
  temp: number;
  hot: number;
  hotMax: number;
  /** For a driven wheel: the most it had to give at the wheel just to keep going, N·m, while its motor had current and the robot leaned against nothing. Slope and rolling, not speeding up. */
  needs: number;
}
/** All that happened, for the report. */
export interface Trip {
  frames: Frame[];
  said: { t: number; text: string }[];
  reached: number[];
  t: number;
  /** Stopped before its time, as it was too much to work out. */
  cut: boolean;
  fault: string;
  unsettled: boolean;
  went: number;
  /** Metres it went in the last third of the time. */
  late: number;
  hits: { t: number; x: number; y: number }[];
  /** Seconds it leaned against something. And the seconds it did not, with how far its wheels rolled and slid in them. */
  against: number;
  free: { t: number; slid: number; rolled: number };
  tipped: number | null;
  /** Along the line: metres gained, and when it lost it. */
  along: number;
  whole: number;
  lost: number | null;
  /** The nearest it came to the next spot, in metres, and when. */
  nearest: number;
  nearestAt: number;
  did: Did[];
  /** What each joint of an arm or a leg had to hold, and whether it pushed against its end. */
  joints: { id: string; needs: number; /** For a leg: what it had to hold on average. */ usual?: number; ended: boolean }[];
  /** For a robot that is to stay: the furthest it got from where it began, and between which heights it was in the second half, in metres. */
  stay: { off: number; low: number; high: number };
  /** The highest it ever was. */
  highest: number;
  /** Degrees it turned round, to the left, and the most its propellers pushed, as a share of its weight. */
  round: number;
  lifts: number;
  /** For a flying robot: the seconds in which every propeller motor had nearly all that the battery gave, and the most they pushed then, as a share of its weight. More than that this body does not push, whatever the program asks. */
  full: { t: number; lifts: number };
  /** On two wheels, metres they rolled towards the side it leaned to. Below 0 they ran away from under it. */
  chase: number;
  /** What became of the thing it was to carry, and how wide the fingers and how hard the squeeze were at the end. */
  carried: Carried | null;
  /**
   * Z17-20: what each supply had to give. `tripped` are the seconds it cut out under the load, `amps` the most it gave and
   * `most` what it is rated for. A plug or a pack that cannot keep up holds the motors back, and that is not the body's doing.
   */
  supplies: { part: string; tripped: number; amps: number; most: number }[];
  watts: number;
  joules: number;
  breaks: Sim["breaks"];
  boards: Map<string, Coded>;
  /** The boards that had power at some time. */
  awake: Set<string>;
  circuit: Circuit;
}

/** Runs the circuit, its programs and the body together, a thousandth of a second at a time. */
export function trip(robot: Robot, { end = Infinity, onFrames, seed = 1 }: { end?: number; onFrames?: (frames: Frame[]) => void; /** Other numbers give other sensors: each real one is a little off in its own way. */ seed?: number } = {}): Trip {
  const source = robot.circuit!;
  const arm = robot.kind === "arm";
  const moved = moversOf(robot);
  const used = new Set([...moved.map((item) => item.motor), ...(robot.kind !== "wheels" ? [] : robot.wheels.map((wheel) => wheel.steer))].filter(Boolean));
  const circuit = fitted(source, used);
  const eyes = arm ? [] : robot.eyes.filter((eye) => eye.sees !== "nothing" && circuit.parts.some((part) => part.id === eye.part));
  const kinds = new Map(circuit.parts.map((part) => [part.id, part.kind]));
  const boards = brainsFor(circuit);
  const sim = new Sim(circuit, 0.005, boards, 5e-4);
  const shaft = (id: string): Shaft | undefined => (id ? sim.shaft(id) : undefined);

  const fingers = arm && robot.hand ? shaft(robot.hand.motor) : undefined;
  const body = arm
    ? new Arm(robot, robot.joints.map((joint) => { const end = shaft(joint.motor); return { joint, shaft: end, zero: end?.at ?? 0 }; }), robot.hand && new Grip(robot.hand, robot.item, robot, fingers, fingers?.at ?? 0))
    : robot.kind !== "wheels" ? new Stand(robot, new Map(moved.map((item) => { const end = shaft(item.motor); return [item.id, { ...item, shaft: end, zero: end?.at ?? 0 }]; })), dice(seed * 69621 + 7))
    : new Drive(robot, robot.wheels.map((wheel) => { const [end, steer] = [shaft(wheel.motor), shaft(wheel.steer)]; return { wheel, shaft: end, steer, zero: end?.at ?? 0, middle: steer?.at ?? 0 }; }));
  const drive = body instanceof Arm ? null : body;
  const stand = body instanceof Stand ? body : null;
  const speeds = new Map<string, () => number>([
    ...(body instanceof Drive ? body.live.map((item) => [item.wheel.id, () => item.spin] as const) : body instanceof Stand ? body.live.map((item) => [item.id, () => item.speed] as const) : body.live.map((item) => [item.joint.id, () => item.speed] as const)),
    ["hand", () => fingers?.speed ?? 0],
  ]);
  // The speed of the fingers is that of their motor already.
  const gears = new Map(moved.map((item) => [item.id, item.id === "hand" ? 1 : Math.abs(item.gear) || 1]));
  const loads = new Map(body instanceof Drive ? body.live.map((item) => [item.wheel.id, () => item.needs] as const) : []);
  // What each joint of an arm can hold by its motor's data sheet. A place only counts while every joint can hold the arm there.
  const holds = body instanceof Arm ? body.live.map(({ joint }) => { const motor = source.parts.find((part) => part.id === joint.motor); return motor ? strongest(motor, source) * joint.gear : Infinity; }) : [];
  const { world, job } = robot;
  const did: Did[] = moved.filter((item) => item.motor).map((item) => ({ part: item.motor, id: item.id, fed: 0, stuck: 0, crawl: 0, ahead: 0, back: 0, most: 0, free: { fed: 0, stuck: 0, crawl: 0 }, temp: 25, hot: 25, hotMax: Infinity, needs: 0 }));
  // Volts and amps of each motor, smoothed, as a driver switches them on and off all the time.
  const mean = did.map((item) => ({ volts: 0, amps: 0, ohms: ohmsOf(circuit.parts.find((part) => part.id === item.part)!, circuit) }));
  const supplies = circuit.parts.filter((part: CircuitPart) => ["aa", "coin", "nine", "lithium", "usb", "bench"].includes(part.kind)).map((part) => part.id);
  // Z17-20: what each of them had to give, to tell a plug that cannot keep up from a body that is too heavy.
  const gave = supplies.map((id) => { const part = circuit.parts.find((one) => one.id === id)!; return { part: id, tripped: 0, amps: 0, most: Number(part.options.most ?? part.values.most ?? 0) }; });
  const whole = lineLong(world.line);
  const loop = isLoop(world.line);
  const out: Trip = { awake: new Set(), frames: [], said: [], reached: [], t: 0, cut: false, fault: "", unsettled: false, went: 0, late: 0, hits: [], against: 0, free: { t: 0, slid: 0, rolled: 0 }, tipped: null, along: 0, whole, lost: null, nearest: Infinity, nearestAt: 0, did, joints: [], stay: { off: 0, low: Infinity, high: -Infinity }, highest: 0, round: 0, lifts: 0, full: { t: 0, lifts: 0 }, chase: 0, carried: null, supplies: gave, watts: 0, joules: 0, breaks: sim.breaks, boards, circuit };

  const seen = new Map<Eye, number>();
  const turnsOf = () => (body instanceof Drive ? body.live.map((item) => (item.spin * 30) / Math.PI) : body instanceof Stand ? body.turns() : body.live.map((item) => item.at / DEG));
  // Each sensor of motion has its own small errors that stay, and noise that never does. Propellers shake it on top.
  const luck = dice(seed * 48271 + 11);
  const errors = new Map(eyes.map((eye) => [eye, { push: [0, 1, 2].map(() => (luck() - 0.5) * 0.05), spin: [0, 1, 2].map(() => (luck() - 0.5) * 4) }]));
  const noise = (much: number) => (luck() + luck() + luck() - 1.5) * 2 * much;
  /** What an eye sees now, in its own unit. */
  const look = (eye: Eye): number => {
    if (!drive) return 0;
    const [ox, oy] = turnBy(eye.x / 1000, eye.y / 1000, drive.turn);
    const [x, y, a] = [drive.x + ox, drive.y + oy, drive.turn + eye.turn * DEG];
    if (eye.sees === "down") return stand ? stand.below(eye.x, eye.y) * 100 : 2;
    if (eye.sees === "height") return stand ? stand.tree.place[2] : 0;
    if (eye.sees === "lean") return stand ? Math.hypot(stand.up[1], stand.up[2]) : 0;
    if (eye.sees === "ahead") return rayTo(drive.walls, x, y, a) * 100;
    if (eye.sees === "floor") return floorLight(world, x, y) * (kinds.get(eye.part) === "ldr" ? world.light : 1);
    if (eye.sees === "light") return lampLight(world, drive.walls, x, y, a);
    if (eye.sees === "tilt") return Math.hypot(...slopeAt(world, drive.x, drive.y)) > Math.sin(10 * DEG) ? 1 : 0;
    if (eye.sees === "wheel") { const wheel = (drive.live as { wheel?: { id: string }; turned: number }[]).find((item) => item.wheel?.id === eye.wheel); return wheel && (((wheel.turned / (2 * Math.PI)) * eye.marks) % 1 + 1) % 1 < 0.5 ? 1 : 0; }
    return drive.hits.some((hit) => { const [hx, hy] = turnBy(hit.x - drive.x, hit.y - drive.y, -drive.turn); const way = Math.atan2(hy, hx) - eye.turn * DEG; return Math.cos(way) > 0.5; }) ? 1 : 0;
  };
  let looked = -Infinity;
  const see = (t: number) => {
    const far = t - looked >= LOOKS - 1e-9;
    if (far) looked = t;
    for (const eye of eyes) {
      const kind = kinds.get(eye.part)!;
      if (eye.sees === "lean" && drive) {
        const [{ push, spin }, off] = [drive.motion(eye.x, eye.y), errors.get(eye)!];
        const shakes = 0.006 + (robot.kind === "drone" ? 0.08 * Math.min(1, stand!.lifts) : 0);
        sim.sense(eye.part, {}, {}, [...push.map((g, k) => g + off.push[k] + noise(shakes)), ...spin.map((g, k) => g + off.spin[k] + noise(0.08))]);
        seen.set(eye, look(eye));
        continue;
      }
      if (kind === "distance" && !far && seen.has(eye)) continue;
      const now = look(eye);
      if (seen.get(eye) === now) continue;
      seen.set(eye, now);
      sim.sense(eye.part, ...setting(kind, eye, now));
    }
  };
  const place = (): Spot => (drive ? [drive.x, drive.y] : (body as Arm).places().at(-1)!);
  // Fast coils that take turns are felt sooner.
  const h = circuit.own.some((own) => (own.behaviour === "steps" || own.behaviour === "three") && [...used].some((id) => kinds.get(id) === `own:${own.id}`)) ? 5e-4 : 1e-3;
  const steps = Math.round(job.seconds / h);
  const every = Math.round(1 / FPS / h);
  const from = world.line.length > 1 && drive ? onLine(world.line, drive.x, drive.y).along : 0;
  // A robot is at the end when its nose is. It may go either way, but an end that it starts at is not one it went to.
  const nose = Math.min(robot.body.long / 1000, whole / 4);
  const rooms = loop ? [whole, whole] : [whole - from - nose, from - nose];
  const [ahead, behind] = rooms.map((room) => (room < 0.5 * Math.max(...rooms) ? Infinity : room));
  let [last, since, touched, sum, stayed] = [from, 0, -Infinity, 0, 0];
  let [px, py] = place();
  let facing = drive?.turn ?? 0;
  let [wasSlid, wasRolled] = [0, 0];
  const film = () => {
    // The last picture can come right after the one before it. So short a time says nothing about the watts.
    const watts = since * h < 0.01 && out.frames.length ? out.frames.at(-1)!.watts : sum / Math.max(1, since);
    out.frames.push({
      t: sim.t, at: drive ? [drive.x, drive.y, drive.turn / DEG] : [0, 0, 0], turns: turnsOf(), ...(stand ? { up: stand.up } : {}), ...(body instanceof Arm && body.grip ? { grab: [body.grip.gap, ...body.grip.carried.at] as [number, number, number] } : {}),
      eyes: robot.eyes.map((eye) => seen.get(eye) ?? 0), watts, line: [...boards.values()][0]?.use.line ?? 0,
    });
    [sum, since] = [0, 0];
    for (const [id, brain] of boards) { if (sim.state(id)?.read.on) out.awake.add(id); const text = brain.hear(); if (text && out.said.length < 2000) out.said.push({ t: sim.t, text }); }
  };
  try {
    see(0);
    film();
    for (let k = 1; k <= steps; k += 1) {
      if (!sim.run(k * h, Infinity, undefined, end)) { out.cut = true; break; }
      if (k === Math.floor(steps / 2)) sim.measure();
      body.step(h);
      see(sim.t);
      const t = sim.t;
      // For a moment after it leaned against something its wheels are not themselves yet.
      const free = t - touched > 0.5 && !drive?.hits.length;
      if (free) out.free.t += h;
      for (const item of gave) { const state = sim.state(item.part); if (!state) continue; if (state.read.tripped) item.tripped += h; item.amps = Math.max(item.amps, Math.abs(state.amps[0] ?? 0)); }
      for (const [n, item] of did.entries()) {
        const { fed, stuck, crawl } = item;
        const state = sim.state(item.part)!;
        const speed = speeds.get(item.id)!();
        const amps = Math.max(...state.amps.map(Math.abs));
        item.temp = Math.max(item.temp, state.temp);
        // A servo that only holds its place takes a little too.
        if (amps > 0.02) item.fed += h;
        // Jammed is a motor that does not turn. Behind a high gear the wheel hardly moves while the motor runs freely.
        if (Math.abs(speed) * gears.get(item.id)! < 0.02 && (state.read.jammed || (amps > 0.02 && Math.abs(state.volts[0] - state.volts[1]) > 0.5 && !("angle" in state.read && kinds.get(item.part) === "servo")))) item.stuck += h;
        else {
          const push = mean[n];
          push.volts += ((state.volts[0] - state.volts[1] - push.volts) * h) / 0.02;
          push.amps += ((state.amps[0] - push.amps) * h) / 0.02;
          if (push.ohms && Math.abs(push.volts) > 0.5 && (push.amps * push.ohms) / push.volts > 0.9) item.crawl += h;
        }
        if (free) { item.free.fed += item.fed - fed; item.free.stuck += item.stuck - stuck; item.free.crawl += item.crawl - crawl; }
        if (free && amps > 0.02) item.needs = Math.max(item.needs, loads.get(item.id)?.() ?? 0);
        if (speed > 0) item.ahead += speed * h; else item.back -= speed * h;
        item.most = Math.max(item.most, (Math.abs(speed) * 30) / Math.PI);
      }
      let [watts, top] = [0, 0];
      for (const id of supplies) { const { volts, amps } = sim.state(id)!; watts -= volts.reduce((all, v, pin) => all + v * amps[pin], 0); top = Math.max(top, Math.max(...volts) - Math.min(...volts)); }
      // With nine tenths of what the battery has now across every propeller motor, the program asks for all there is.
      if (robot.kind === "drone" && stand && did.length && top > 0.5 && mean.every((push) => Math.abs(push.volts) > 0.9 * top)) { out.full.t += h; out.full.lifts = Math.max(out.full.lifts, stand.lifts); }
      sum += watts;
      since += 1;
      out.joules += watts * h;

      const [x, y] = place();
      const way = Math.hypot(x - px, y - py);
      [px, py] = [x, y];
      out.went += way;
      if (t > (job.seconds * 2) / 3) out.late += way;
      if (drive?.tipped) {
        out.tipped ??= t;
        // One that can fall is watched for a moment longer, to see it come down.
        if (!stand || t > out.tipped + 0.6) { film(); break; }
        if (k % every === 0) film();
        continue;
      }
      if (drive) {
        out.round += Math.atan2(Math.sin(drive.turn - facing), Math.cos(drive.turn - facing)) / DEG;
        facing = drive.turn;
        const [slid, rolled] = [drive.live.reduce((all, item) => all + item.slid, 0), drive.live.reduce((all, item) => all + item.rolled, 0)];
        if (free) { out.free.slid += slid - wasSlid; out.free.rolled += rolled - wasRolled; }
        [wasSlid, wasRolled] = [slid, rolled];
      }
      if (stand) {
        out.highest = Math.max(out.highest, stand.height);
        out.lifts = Math.max(out.lifts, stand.lifts);
        if (robot.kind === "balance" && Math.abs(stand.up[1]) > 4) out.chase += Math.sign(stand.up[1]) * h * stand.live.reduce((sum, item) => sum + (item.speed * item.wheel!.size) / 2000, 0) / Math.max(1, stand.live.length);
        out.stay.off = Math.max(out.stay.off, Math.hypot(x - world.start.x, y - world.start.y));
        if (t > job.seconds / 2) { out.stay.low = Math.min(out.stay.low, stand.height); out.stay.high = Math.max(out.stay.high, stand.height); }
      }
      if (job.kind === "carry" && body instanceof Arm && body.grip) {
        const { carried } = body.grip;
        if (carried.state === "lost" || carried.state === "broken") { film(); break; }
        if (carried.state === "down" && t > carried.put! + 0.5) { out.reached.push(carried.put!); film(); break; }
      }
      if (drive?.hits.length) {
        out.against += h;
        if (t - touched > 0.5) out.hits.push({ t, x: drive.hits[0].x, y: drive.hits[0].y });
        touched = t;
      }
      if (job.kind === "spots") {
        const goal = job.spots[out.reached.length];
        const off = goal ? Math.hypot(goal[0] - x, goal[1] - y) : 0;
        // Something that flies has to be in the air there.
        const there = robot.kind !== "drone" || stand!.height > 0.05;
        if (goal && there && off < out.nearest) [out.nearest, out.nearestAt] = [off, t];
        // An arm has to stay there for a moment. A robot on wheels only has to get there.
        const able = !(body instanceof Arm) || body.live.every((item, n) => Math.abs(item.needs) <= holds[n]);
        stayed = goal && there && able && off <= job.near / 1000 ? stayed + h : 0;
        if (stayed > (arm ? 0.1 : 0)) { out.reached.push(t); out.nearest = Infinity; stayed = 0; }
        if (out.reached.length === job.spots.length && t > (out.reached.at(-1) ?? 0) + 0.5) { film(); break; }
      }
      if (job.kind === "line" && whole && out.lost === null) {
        const { off, along } = onLine(world.line, x, y);
        let gain = along - last;
        if (loop && Math.abs(gain) > whole / 2) gain -= Math.sign(gain) * whole;
        last = along;
        // A jump to another piece of the line that crosses or comes near is not a way it went.
        if (Math.abs(gain) < 0.05 + way * 3) out.along += gain;
        if (off > nearLine(robot)) out.lost = t;
        else if (out.along >= ahead || -out.along >= behind) { out.reached.push(t); film(); break; }
      }
      if (k % every === 0) {
        film();
        if (out.frames.length % 15 === 0) onFrames?.(out.frames.slice(-15));
      }
    }
  } catch (error) {
    if (error instanceof Unsettled) out.unsettled = true;
    else out.fault = error instanceof Error ? error.message : String(error);
  }
  out.t = sim.t;
  out.watts = out.t ? out.joules / out.t : 0;
  for (const item of did) {
    const hot = sim.finalTemp(item.part);
    if (hot) [item.hot, item.hotMax] = [hot.temp, hot.max];
  }
  if (body instanceof Arm) { out.joints = body.live.map((item) => ({ id: item.joint.id, needs: item.needsMost, ended: item.endedFor > 0.2 })); out.carried = body.grip?.carried ?? null; }
  if (stand) out.joints = stand.live.flatMap((item) => (item.joint ? [{ id: item.id, needs: item.needsMost, usual: item.needsSum / Math.max(0.01, out.t), ended: item.endedFor > 0.2 }] : []));
  return out;
}
