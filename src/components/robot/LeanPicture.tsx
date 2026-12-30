"use client";

import { facesOf, shapeOf } from "@/lib/robot/shape";
import type { V3 } from "@/lib/robot/tree";
import type { Frame, Robot } from "@/lib/robot/types";
import { DEG } from "@/lib/robot/world";

/** The robot a little from above and to the side, to see how it leans, lifts its legs or flies. */
export default function LeanPicture({ robot, frame, label }: { robot: Robot; frame: Frame | null; label: string }) {
  const { world, body, job, kind } = robot;
  const shape = shapeOf(robot, frame);
  // Always looked at from the same side of the room, so that a turn shows as a turn.
  const [round, down] = [(world.start.turn - 62) * DEG, 20 * DEG];
  const [cr, sr, cd, sd] = [Math.cos(round), Math.sin(round), Math.cos(down), Math.sin(down)];
  const [mx, my] = shape.below;
  /** Right and down in the picture, and how far away it is. */
  const see = ([x, y, z]: V3): [number, number, number] => {
    const [a, b] = [x - mx, y - my];
    const [side, away] = [-a * sr + b * cr, -(a * cr + b * sr)];
    return [side, away * -sd - z * cd, away * cd - z * sd];
  };
  const path = (corners: V3[]) => corners.map((corner) => { const [x, y] = see(corner); return `${x.toFixed(4)},${y.toFixed(4)}`; }).join(" ");
  const far = (corners: V3[]) => corners.reduce((sum, corner) => sum + see(corner)[2], 0) / corners.length;
  const reach = Math.max(body.long, body.wide, body.tall, ...robot.legs.map((leg) => (kind === "legs" ? 2 * (Math.hypot(leg.x, leg.y) + leg.joints.reduce((sum, joint) => sum + joint.long, 0)) : 0)), ...robot.props.map((prop) => (kind === "drone" ? 2 * Math.hypot(prop.x, prop.y) + prop.size : 0))) / 1000;
  const high = kind === "drone" ? Math.max(job.kind === "stay" ? job.high * 1.35 : 0.6, reach * 1.2, shape.at[2] + reach * 0.6) : Math.max(reach * 0.95, body.tall / 800, shape.at[2] + body.tall / 1000);
  const wide = Math.max(reach * 1.9, high * 1.7);
  const thin = wide / 420;
  // The floor as squares of 10 cm, or larger ones when more of it is in sight.
  const step = [0.05, 0.1, 0.25, 0.5, 1, 2, 5].find((n) => wide / n < 14) ?? 10;
  const grid: V3[][] = [];
  const span = wide * 0.9;
  for (let x = Math.ceil(Math.max(0, mx - span) / step) * step; x <= Math.min(world.long, mx + span); x += step) grid.push([[x, Math.max(0, my - span), 0], [x, Math.min(world.wide, my + span), 0]]);
  for (let y = Math.ceil(Math.max(0, my - span) / step) * step; y <= Math.min(world.wide, my + span); y += step) grid.push([[Math.max(0, mx - span), y, 0], [Math.min(world.long, mx + span), y, 0]]);
  const drawn: { far: number; key: string; node: React.ReactNode }[] = [];
  for (const thing of world.things) if (thing.kind !== "lamp") facesOf(thing).forEach((face, k) => drawn.push({ far: far(face) + reach, key: `${thing.id}${k}`, node: <polygon className={thing.kind === "wall" ? "r-wall is-glass" : "r-ramp"} points={path(face)} strokeWidth={thin} /> }));
  shape.faces.forEach((face, k) => drawn.push({ far: far(face.corners), key: `face${k}`, node: <polygon className={face.kind === "nose" ? "r-nose3" : "r-body"} points={path(face.corners)} strokeWidth={thin} strokeLinejoin="round" /> }));
  for (const item of shape.rounds) {
    const ring = Array.from({ length: 28 }, (_, k): V3 => { const a = (k / 28) * 2 * Math.PI; return [0, 1, 2].map((n) => item.mid[n] + item.a[n] * Math.cos(a) + item.b[n] * Math.sin(a)) as unknown as V3; });
    // A wheel is outside the body: in front of it on the near side, behind it on the other.
    const out = item.kind === "prop" ? -0.01 : reach * Math.sign(see(item.mid)[2] - see(shape.at)[2]);
    drawn.push({ far: far(ring) + out, key: item.id, node: <polygon className={item.kind === "wheel" ? "r-wheel is-driven" : "r-prop"} points={path(ring)} strokeWidth={thin} /> });
  }
  shape.legs.forEach((leg, k) => leg.slice(1).forEach((to, n) => {
    const from = leg[n];
    drawn.push({ far: far([from, to]), key: `leg${k}-${n}`, node: <polyline className="r-leg" points={path([from, to])} strokeWidth={Math.max(3.4 * thin, 0.006)} /> });
  }));
  drawn.sort((a, b) => b.far - a.far);
  const shade = Array.from({ length: 24 }, (_, k): V3 => { const a = (k / 24) * 2 * Math.PI; return [shape.below[0] + (body.long / 2000) * Math.cos(a), shape.below[1] + (body.wide / 2000) * Math.sin(a), shape.below[2]]; });
  const goal = kind === "drone" && job.kind === "stay" ? job.high : null;
  const foot = wide * 0.16;
  return (
    <svg className="robot-room robot-lean" viewBox={`${-wide / 2} ${-high} ${wide} ${high + foot}`} role="img" aria-label={label}>
      {grid.map((ends, k) => <polyline key={k} className="r-grid" points={path(ends)} strokeWidth={thin} />)}
      <polygon className="r-shade" points={path(shade)} />
      {goal !== null && <polyline className="r-goal" points={`${-wide / 2},${(-goal * cd).toFixed(4)} ${wide / 2},${(-goal * cd).toFixed(4)}`} strokeWidth={1.5 * thin} strokeDasharray={`${8 * thin} ${6 * thin}`} />}
      {drawn.map(({ key, node }) => <g key={key}>{node}</g>)}
    </svg>
  );
}
