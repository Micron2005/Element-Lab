"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { nice } from "@/lib/build/format";
import { JOBS } from "@/lib/robot/doc";
import { shapeOf } from "@/lib/robot/shape";
import type { Frame, Robot, Spot, Thing } from "@/lib/robot/types";
import { DEG, rayTo, turnBy, wallsOf } from "@/lib/robot/world";
import { useT } from "../LocaleProvider";
import LeanPicture from "./LeanPicture";
import type { Edit } from "./Panels";

const RoomSolid = dynamic(() => import("./RoomSolid"), { ssr: false, loading: () => <div className="robot-wait" /> });
const SPEEDS = [0.25, 1, 2, 4];

/** The film of the last run, or how it all stands before the first one. */
export default function RobotView({ run, robot, frames, reached, busy, until, onFrame, edit, onOpen, names }: {
  /** Another run starts from the beginning. */
  run: string;
  robot: Robot;
  frames: Frame[];
  reached: number[];
  /** It is still being worked out. */
  busy: boolean;
  /** Seconds it is worked out for. */
  until: number;
  onFrame: (frame: Frame | null) => void;
  edit: Edit;
  onOpen: (group: string) => void;
  names: Map<string, string>;
}) {
  const { locale, t } = useT();
  const id = useId();
  const [chooses, setChooses] = useState(false);
  const [solid, setSolid] = useState(true);
  const [able, setAble] = useState(true);
  const none = useCallback(() => { setAble(false); setSolid(false); }, []);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [time, setTime] = useState(0);
  const [was, setWas] = useState(run);
  if (was !== run) { setWas(run); setTime(0); setPlaying(true); setChooses(false); }
  const last = frames.length ? frames[frames.length - 1].t : 0;
  const latest = useRef({ last, busy });
  useEffect(() => { latest.current = { last, busy }; }, [last, busy]);
  useEffect(() => {
    if (!playing || !frames.length) return;
    let was = performance.now();
    let call = requestAnimationFrame(function tick(now) {
      const by = Math.min(0.1, (now - was) / 1000) * speed;
      was = now;
      // It never runs past what is worked out so far. It waits there, and at the real end it stops.
      setTime((old) => {
        const next = Math.min(latest.current.last, old + by);
        if (next >= latest.current.last && !latest.current.busy) queueMicrotask(() => setPlaying(false));
        return next;
      });
      call = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(call);
  }, [playing, speed, frames.length]);
  const place = frames.length ? Math.min(frames.length - 1, Math.max(0, frames.findIndex((frame) => frame.t >= time - 1e-6) === -1 ? frames.length - 1 : frames.findIndex((frame) => frame.t >= time - 1e-6))) : -1;
  const frame = place >= 0 ? frames[place] : null;
  useEffect(() => { onFrame(frame); }, [frame, onFrame]);
  const label = t(robot.kind === "arm" ? "robot.view.arm" : "robot.view.room");
  return (
    <section className="panel robot-view" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t("robot.view.title")}</h2>
      {able && <div className="circuit-looks" role="group" aria-label={t("robot.look")}>
        {([true, false] as const).map((on) => <button key={String(on)} type="button" className="button button-secondary" aria-pressed={solid === on} onClick={() => { setSolid(on); if (on) setChooses(false); }}>{t(on ? "robot.look.solid" : "robot.look.plan")}</button>)}
      </div>}
      {solid ? <RoomSolid key={`${robot.id}${robot.kind}`} robot={robot} frames={frames} place={place} label={t("robot.solid.label")} onOpen={onOpen} onNone={none} /> : <>
      {["balance", "legs", "drone"].includes(robot.kind) && <LeanPicture robot={robot} frame={frame} label={t("robot.view.side")} />}
      {robot.kind === "arm" ? <ArmPicture robot={robot} frame={frame} frames={frames.slice(0, place + 1)} label={label} /> : <RoomPicture robot={robot} frame={frame} frames={frames.slice(0, place + 1)} edit={edit} onOpen={onOpen} label={label} drawing={chooses} onDrawn={() => setChooses(false)} names={names} />}
      </>}
      <div className="robot-film">
        <button type="button" className="button button-secondary" disabled={!frames.length} onClick={() => { if (!playing && time >= last) setTime(0); setPlaying(!playing); }}>{t(playing && frames.length ? "robot.film.pause" : "robot.film.play")}</button>
        <input type="range" min={0} max={Math.max(0.1, busy ? until : last)} step={1 / 30} value={Math.min(time, last)} disabled={!frames.length} aria-label={t("robot.film.time")} aria-valuetext={t("robot.film.at", { t: nice(Math.round(time * 10) / 10, locale) })}
          onChange={(event) => { setPlaying(false); setTime(Math.min(last, Number(event.target.value))); }} />
        <output>{t("robot.film.at", { t: nice(Math.round(time * 10) / 10, locale) })}</output>
        <label className="robot-speed"><span>{t("robot.film.speed")}</span><select className="select" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>{SPEEDS.map((n) => <option key={n} value={n}>{`${nice(n, locale)}×`}</option>)}</select></label>
        {JOBS[robot.kind].includes("line") && <button type="button" className="button button-secondary" aria-pressed={chooses} onClick={() => { setChooses(!chooses); setSolid(false); }}>{t(chooses ? "robot.draw.stop" : "robot.draw")}</button>}
      </div>
      {chooses && <p className="build-hint" role="status">{t("robot.draw.hint")}</p>}
      {frame && <Reads robot={robot} frame={frame} reached={reached} names={names} />}
    </section>
  );
}

/** What is going on at this moment, in numbers. */
function Reads({ robot, frame, reached, names }: { robot: Robot; frame: Frame; reached: number[]; names: Map<string, string> }) {
  const { locale, t } = useT();
  const say = (n: number) => nice(Math.abs(n) < 0.05 ? 0 : Number(n.toPrecision(3)), locale);
  const seen = (k: number): string => {
    const [eye, value] = [robot.eyes[k], frame.eyes[k]];
    const kind = robot.circuit?.parts.find((part) => part.id === eye.part)?.kind ?? "";
    if (eye.sees === "ahead" || eye.sees === "down") return `${say(value)} cm`;
    if (eye.sees === "lean") return `${say(value)}°`;
    if (eye.sees === "height") return `${say(value)} m`;
    if (eye.sees === "light" || (eye.sees === "floor" && kind === "ldr")) return `${say(value)} lx`;
    if (eye.sees === "floor") return `${say(value * 100)} %`;
    return t(value ? "robot.read.on" : "robot.read.off");
  };
  return (
    <dl className="build-facts robot-reads">
      {robot.kind === "arm"
        ? robot.joints.map((joint, k) => <div key={joint.id}><dt>{names.get(joint.motor) ?? t("robot.joint.n", { n: k + 1 })}</dt><dd>{say(frame.turns[k])}°</dd></div>)
        : robot.kind === "drone" ? robot.props.map((prop, k) => prop.motor && <div key={prop.id}><dt>{names.get(prop.motor)}</dt><dd>{say(Math.round(frame.turns[k] / 10) * 10)} rpm</dd></div>)
        : robot.kind === "legs" ? robot.legs.flatMap((leg) => leg.joints).map((joint, k) => joint.motor && <div key={joint.id}><dt>{names.get(joint.motor)}</dt><dd>{say(frame.turns[k])}°</dd></div>)
        : robot.wheels.map((wheel, k) => wheel.motor && <div key={wheel.id}><dt>{names.get(wheel.motor)}</dt><dd>{say(frame.turns[k])} rpm</dd></div>)}
      {robot.eyes.map((eye, k) => eye.sees !== "nothing" && frame.eyes[k] !== undefined && <div key={eye.part}><dt>{names.get(eye.part)}</dt><dd>{seen(k)}</dd></div>)}
      {frame.up && <div><dt>{t("robot.read.lean")}</dt><dd>{say(Math.hypot(frame.up[1], frame.up[2]))}°</dd></div>}
      {frame.up && robot.kind === "drone" && <div><dt>{t("robot.read.high")}</dt><dd>{say(Math.max(0, frame.up[0]) * 100)} cm</dd></div>}
      {frame.grab && <div><dt>{t("robot.read.gap")}</dt><dd>{say(frame.grab[0])} mm</dd></div>}
      <div><dt>{t("robot.number.watts")}</dt><dd>{say(frame.watts)} W</dd></div>
      {robot.job.kind === "spots" && <div><dt>{t("robot.read.spots")}</dt><dd>{t("robot.read.of", { n: reached.filter((at) => at <= frame.t).length, all: robot.job.spots.length })}</dd></div>}
    </dl>
  );
}

const points = (list: Spot[]) => list.map(([x, y]) => `${x.toFixed(4)},${(-y).toFixed(4)}`).join(" ");
/** How many metres one pixel of the screen is, to keep things to grab large enough. */
function useScale(wide: number) {
  const box = useRef<SVGSVGElement>(null);
  const [scale, setScale] = useState(wide / 700);
  useLayoutEffect(() => {
    const svg = box.current;
    if (!svg) return;
    const look = new ResizeObserver(() => { const width = svg.getBoundingClientRect().width; if (width) setScale(wide / width); });
    look.observe(svg);
    return () => look.disconnect();
  }, [wide]);
  return [box, scale] as const;
}

/** Where in the room a finger or the mouse is. */
function spotIn(event: React.PointerEvent, { long, wide }: { long: number; wide: number }): Spot {
  const target = event.currentTarget as SVGGraphicsElement;
  const svg = target.ownerSVGElement ?? (target as unknown as SVGSVGElement);
  const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  return [Math.min(long, Math.max(0, at.x)), Math.min(wide, Math.max(0, -at.y))];
}
/** Something that can be moved with a finger or a mouse. The same numbers are in the form, for a keyboard. */
function Grab({ world, fixed, from, transform, onGrab, onMove, children }: { world: { long: number; wide: number }; fixed: boolean; from: Spot; transform?: string; onGrab: () => void; onMove: (x: number, y: number) => void; children: React.ReactNode }) {
  const held = useRef<{ from: Spot; pointer: Spot } | null>(null);
  if (fixed) return <g transform={transform}>{children}</g>;
  const tidy = (n: number, most: number) => Math.round(Math.min(most, Math.max(0, n)) * 100) / 100;
  return (
    <g transform={transform} className="robot-grab"
      onPointerDown={(event) => { event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); held.current = { from, pointer: spotIn(event, world) }; onGrab(); }}
      onPointerMove={(event) => {
        if (!held.current) return;
        const [x, y] = spotIn(event, world);
        const { from: [fx, fy], pointer: [px, py] } = held.current;
        onMove(tidy(fx + x - px, world.long), tidy(fy + y - py, world.wide));
      }}
      onPointerUp={() => { held.current = null; }} onPointerCancel={() => { held.current = null; }}>{children}</g>
  );
}

function RoomPicture({ robot, frame, frames, edit, onOpen, label, drawing, onDrawn, names }: { robot: Robot; frame: Frame | null; frames: Frame[]; edit: Edit; onOpen: (group: string) => void; label: string; drawing: boolean; onDrawn: () => void; names: Map<string, string> }) {
  const { t } = useT();
  const { world, body, job } = robot;
  const pad = Math.max(world.long, world.wide) * 0.02;
  const [svg, scale] = useScale(world.long + 2 * pad);
  const [drawn, setDrawn] = useState<Spot[] | null>(null);
  const spotAt = (event: React.PointerEvent) => spotIn(event, world);
  const draw = drawing ? {
    onPointerDown: (event: React.PointerEvent) => { event.currentTarget.setPointerCapture(event.pointerId); setDrawn([spotAt(event)]); },
    onPointerMove: (event: React.PointerEvent) => {
      const next = spotAt(event);
      setDrawn((now) => (now && now.length < 200 && Math.hypot(next[0] - now[now.length - 1][0], next[1] - now[now.length - 1][1]) > Math.max(0.03, world.long / 150) ? [...now, next] : now));
    },
    onPointerUp: () => {
      if (drawn && drawn.length > 2) {
        const round = (list: Spot[]) => list.map(([x, y]): Spot => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);
        // Ending near the start closes it.
        const closed = drawn.length > 8 && Math.hypot(drawn[0][0] - drawn[drawn.length - 1][0], drawn[0][1] - drawn[drawn.length - 1][1]) < world.long * 0.07;
        edit((now) => ({ ...now, world: { ...now.world, line: round(closed ? [...drawn, drawn[0]] : drawn) } }));
      }
      setDrawn(null);
      onDrawn();
    },
    onPointerCancel: () => setDrawn(null),
  } : {};
  const [x, y, turn] = frame?.at ?? [world.start.x, world.start.y, world.start.turn];
  const walls = wallsOf(world);
  const touch = 22 * scale;
  const line = drawn ?? world.line;
  // The legs from above, as seen from the body.
  const legs = robot.kind === "legs" ? shapeOf(robot, frame).legs.map((leg) => leg.map(([lx, ly]): Spot => turnBy(lx - x, ly - y, -turn * DEG))) : [];
  const { things } = world;
  const drawThing = (item: Thing) => (
    <Grab key={item.id} world={world} fixed={drawing} from={[item.x, item.y]} onGrab={() => onOpen("room")} onMove={(nx, ny) => edit((now) => ({ ...now, world: { ...now.world, things: now.world.things.map((other) => (other.id === item.id ? { ...other, x: nx, y: ny } : other)) } }), `drag:${item.id}`)}>
      {item.kind === "lamp" ? (
        <>
          <circle className="r-glow" cx={item.x} cy={-item.y} r={Math.sqrt(Math.max(1, item.much) / Math.max(50, world.light)) * 0.6} />
          <circle className="r-lamp" cx={item.x} cy={-item.y} r={9 * scale} />
        </>
      ) : (
        <g transform={`translate(${item.x} ${-item.y}) rotate(${-item.turn})`}>
          <rect className={item.kind === "wall" ? "r-wall" : "r-ramp"} x={-item.long / 2} y={-item.wide / 2} width={item.long} height={item.wide} strokeWidth={1.5 * scale} />
          {item.kind === "ramp" && <path className="r-up" d={`M${-item.long * 0.3} 0H${item.long * 0.3}M${item.long * 0.15} ${-item.wide * 0.15}L${item.long * 0.3} 0L${item.long * 0.15} ${item.wide * 0.15}`} strokeWidth={2 * scale} />}
        </g>
      )}
      <circle className="r-hold" cx={item.x} cy={-item.y} r={touch} />
    </Grab>
  );
  return (
    <svg ref={svg} className={`robot-room${drawing ? " is-drawing" : ""}`} viewBox={`${-pad} ${-world.wide - pad} ${world.long + 2 * pad} ${world.wide + 2 * pad}`} role="img" aria-label={label} {...draw}>
      <rect className="r-floor" x={0} y={-world.wide} width={world.long} height={world.wide} strokeWidth={3 * scale} />
      {/* A line runs over a ramp, and a wall stands on a line. */}
      {things.filter((item) => item.kind === "ramp" || item.kind === "step").map(drawThing)}
      {line.length > 1 && <polyline className="r-tape" points={points(line)} strokeWidth={Math.max(world.lineWide / 1000, 1.5 * scale)} />}
      {things.filter((item) => item.kind === "wall" || item.kind === "lamp").map(drawThing)}
      {job.kind === "stay" && <circle className="r-spot" cx={world.start.x} cy={-world.start.y} r={job.near / 1000} strokeWidth={1.5 * scale} />}
      {job.kind === "spots" && job.spots.map(([sx, sy], k) => (
        <Grab key={k} world={world} fixed={drawing} from={[sx, sy]} onGrab={() => onOpen("job")} onMove={(nx, ny) => edit((now) => ({ ...now, job: { ...now.job, spots: now.job.spots.map((other, n): Spot => (n === k ? [nx, ny] : other)) } }), `drag:spot${k}`)}>
          <circle className="r-spot" cx={sx} cy={-sy} r={job.near / 1000} strokeWidth={1.5 * scale} />
          <text className="r-word" x={sx} y={-sy} fontSize={14 * scale}>{k + 1}</text>
          <circle className="r-hold" cx={sx} cy={-sy} r={touch} />
        </Grab>
      ))}
      {frames.length > 1 && <polyline className="r-trail" points={points(frames.filter((_, k) => k % 3 === 0 || k === frames.length - 1).map(({ at }): Spot => [at[0], at[1]]))} strokeWidth={2 * scale} />}
      {robot.eyes.map((eye) => {
        if (eye.sees !== "ahead") return null;
        const [ex, ey] = turnBy(eye.x / 1000, eye.y / 1000, turn * DEG);
        const way = (turn + eye.turn) * DEG;
        const own = robot.circuit?.parts.find((part) => part.id === eye.part)?.kind.startsWith("own:");
        const far = Math.min(rayTo(walls, x + ex, y + ey, way), own ? eye.far / 100 : 0.8);
        return <line key={eye.part} className="r-ray" x1={x + ex} y1={-(y + ey)} x2={x + ex + far * Math.cos(way)} y2={-(y + ey + far * Math.sin(way))} strokeWidth={1.5 * scale} />;
      })}
      <Grab world={world} fixed={drawing || Boolean(frame)} from={[world.start.x, world.start.y]} onGrab={() => onOpen("room")} onMove={(nx, ny) => edit((now) => ({ ...now, world: { ...now.world, start: { ...now.world.start, x: nx, y: ny } } }), "drag:start")} transform={`translate(${x} ${-y}) rotate(${-turn})`}>
        {robot.kind === "drone" && robot.props.map((prop) => <circle key={prop.id} className="r-prop" cx={prop.x / 1000} cy={-prop.y / 1000} r={prop.size / 2000} strokeWidth={scale} />)}
        {legs.map((leg, k) => <polyline key={k} className="r-leg" points={points(leg)} strokeWidth={Math.max(4 * scale, 0.006)} />)}
        {(robot.kind === "wheels" || robot.kind === "balance") && robot.wheels.map((wheel) => {
          const [long, wide] = wheel.kind === "ball" ? [wheel.size, wheel.size] : [wheel.kind === "track" ? wheel.long + wheel.size * 0.6 : wheel.size, Math.max(8, wheel.size * (wheel.kind === "track" ? 0.8 : 0.35))];
          const [x0, y0, x1, y1] = [(wheel.x - long / 2) / 1000, (-wheel.y - wide / 2) / 1000, (wheel.x + long / 2) / 1000, (-wheel.y + wide / 2) / 1000];
          const lean = { none: null, across: [0, 0], left: [-1, 1], right: [1, -1] }[wheel.rollers];
          if (lean) return (
            <g key={wheel.id}>
              <rect className={wheel.motor ? "r-wheel is-driven" : "r-wheel"} x={x0} y={y0} width={x1 - x0} height={y1 - y0} rx={0.004} strokeWidth={scale} />
              {/* How the rollers on top lie. The ones on the floor lie the other way. */}
              {[0.2, 0.5, 0.8].map((at) => { const [mid, by] = [x0 + (x1 - x0) * at, (y1 - y0) / 2]; return <line key={at} className="r-roller" x1={mid + lean[0] * by * 0.8} y1={y0} x2={mid + lean[1] * by * 0.8} y2={y1} strokeWidth={2 * scale} />; })}
            </g>
          );
          return wheel.kind === "ball" ? <circle key={wheel.id} className="r-ball" cx={wheel.x / 1000} cy={-wheel.y / 1000} r={wheel.size / 2000} /> : <rect key={wheel.id} className={wheel.motor ? "r-wheel is-driven" : "r-wheel"} x={(wheel.x - long / 2) / 1000} y={(-wheel.y - wide / 2) / 1000} width={long / 1000} height={wide / 1000} rx={0.004} strokeWidth={scale} />;
        })}
        <rect className="r-body" x={-body.long / 2000} y={-body.wide / 2000} width={body.long / 1000} height={body.wide / 1000} rx={Math.min(body.long, body.wide) / 8000} strokeWidth={1.5 * scale} />
        <path className="r-nose" d={`M${body.long / 2600} 0L${body.long / 5000} ${body.wide / 6000}V${-body.wide / 6000}Z`} />
        {robot.eyes.map((eye) => eye.sees !== "nothing" && eye.sees !== "tilt" && eye.sees !== "wheel" && <circle key={eye.part} className="r-eye" cx={eye.x / 1000} cy={-eye.y / 1000} r={Math.max(0.005, 3 * scale)}><title>{names.get(eye.part)}</title></circle>)}
        {!frame && <circle className="r-hold" cx={0} cy={0} r={Math.max(touch, body.long / 2000)}><title>{t("robot.start.place")}</title></circle>}
      </Grab>
    </svg>
  );
}

/** Two fingers at the end of the last piece, as far apart as they are. */
function Fingers({ from, end, gap, scale }: { from: Spot; end: Spot; gap: number; scale: number }) {
  const way = Math.atan2(end[1] - from[1], end[0] - from[0]);
  const [half, long] = [gap / 2000, Math.max(0.015, gap / 1500)];
  const finger = (side: 1 | -1): Spot[] => ([[-long, 0], [-long, side * half], [long * 0.5, side * half]] as Spot[]).map(([a, b]) => { const [dx, dy] = turnBy(a, b, way); return [end[0] + dx, end[1] + dy]; });
  return <>{([1, -1] as const).map((side) => <polyline key={side} className="r-finger" points={points(finger(side))} strokeWidth={4 * scale} />)}</>;
}
function ArmPicture({ robot, frame, frames, label }: { robot: Robot; frame: Frame | null; frames: Frame[]; label: string }) {
  const reach = Math.max(0.02, robot.joints.reduce((sum, joint) => sum + joint.long, 0) / 1000, ...robot.job.spots.map(([x, y]) => Math.hypot(x, y))) * 1.12;
  const [svg, scale] = useScale(2 * reach);
  const at = (angles: number[]): Spot[] => {
    const out: Spot[] = [[0, 0]];
    let a = 0;
    robot.joints.forEach((joint, k) => { a += (angles[k] ?? joint.rest) * DEG; const [x, y] = out[k]; out.push([x + (joint.long / 1000) * Math.cos(a), y + (joint.long / 1000) * Math.sin(a)]); });
    return out;
  };
  const { hand, item } = robot;
  const places = at(frame?.turns ?? robot.joints.map((joint) => joint.rest));
  const low = robot.flat ? reach : Math.max(reach * 0.25, ...[...places, ...robot.job.spots].map(([, y]) => -y + reach * 0.08));
  const trail = frames.filter((_, k) => k % 2 === 0).map(({ turns }) => at(turns).at(-1)!);
  const end = places[places.length - 1];
  return (
    <svg ref={svg} className="robot-room robot-arm" viewBox={`${-reach} ${-reach} ${2 * reach} ${reach + low}`} role="img" aria-label={label}>
      {!robot.flat && <line className="r-table" x1={-reach} x2={reach} y1={6 * scale} y2={6 * scale} strokeWidth={2 * scale} />}
      {robot.job.spots.map(([x, y], k) => (
        <g key={k}>
          <circle className="r-spot" cx={x} cy={-y} r={robot.job.near / 1000} strokeWidth={1.5 * scale} />
          <text className="r-word" x={x} y={-y} fontSize={14 * scale}>{k + 1}</text>
        </g>
      ))}
      {trail.length > 1 && <polyline className="r-trail" points={points(trail)} strokeWidth={2 * scale} />}
      <polyline className="r-arm" points={points(places)} strokeWidth={9 * scale} />
      {places.slice(0, -1).map(([x, y], k) => <circle key={k} className={robot.joints[k].motor ? "r-joint is-driven" : "r-joint"} cx={x} cy={-y} r={8 * scale} strokeWidth={2 * scale} />)}
      {hand && <Fingers from={places[places.length - 2]} end={end} gap={frame?.grab?.[0] ?? hand.open} scale={scale} />}
      {hand && robot.job.kind === "carry" ? <circle className="r-load" cx={frame?.grab?.[1] ?? robot.job.spots[0]?.[0] ?? 0} cy={-(frame?.grab?.[2] ?? robot.job.spots[0]?.[1] ?? 0)} r={item.wide / 2000} strokeWidth={1.5 * scale} /> : <circle className="r-load" cx={end[0]} cy={-end[1]} r={6 * scale} strokeWidth={2 * scale} />}
    </svg>
  );
}
