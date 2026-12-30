"use client";

import { useMemo, useState } from "react";
import { placed, placeOf, robotPieces, rolled, trailBits } from "@/lib/robot/solid";
import type { Frame, Robot, Spot } from "@/lib/robot/types";
import BuildView from "../build/BuildView";
import type { ScenePart } from "../build/scene";
import { Tick } from "../build/fields";
import { useT } from "../LocaleProvider";

let made = 0;
const fresh = () => `robot${(made += 1)}`;
/** The way it went is drawn anew only every so many pictures. */
const EACH = 3;

/** The robot in its room as it would look if you stood there. */
export default function RoomSolid({ robot, frames, place, label, onOpen, onNone }: { robot: Robot; frames: Frame[]; place: number; label: string; onOpen: (group: string) => void; onNone: () => void }) {
  const { t } = useT();
  const [whole, setWhole] = useState(robot.kind === "arm");
  const pieces = useMemo(() => {
    const key = fresh();
    return robotPieces(robot).map((piece) => ({ ...piece, bits: piece.bits.map((bit) => ({ ...bit, id: `${piece.id}|${bit.key}`, full: `${key}${piece.id}${bit.key}`, finish: { of: bit.of, dyed: bit.dyed } })) }));
  }, [robot]);
  const angles = useMemo(() => rolled(frames), [frames]);
  const frame = place >= 0 ? frames[place] : null;
  const now = useMemo(() => placed(robot, frame, angles[place] ?? null), [robot, frame, angles, place]);
  const upTo = robot.kind === "arm" ? -1 : Math.floor(place / EACH);
  const trail = useMemo(() => {
    const line: Spot[] = [];
    for (let k = 0; k <= upTo; k += 1) { const [x, y] = frames[k * EACH].at; const last = line.at(-1); if (!last || Math.hypot(x - last[0], y - last[1]) > 0.008) line.push([x, y]); }
    return trailBits(robot, line, Math.max(4, Math.min(robot.body.wide * 0.05, 20))).map((bit): ScenePart => ({ id: "trail", key: fresh(), mesh: bit.mesh, pose: placeOf(now, "room").pose, colour: bit.colour, finish: { of: bit.of, dyed: bit.dyed }, see: true }));
  // The trail lies in the room, which never moves.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [robot, frames, upTo]);
  const parts = useMemo(() => [...pieces.flatMap((piece) => { const { pose, see } = placeOf(now, piece.id); return piece.bits.map((bit): ScenePart => ({ id: bit.id, key: bit.full, mesh: bit.mesh, pose, colour: bit.colour, finish: bit.finish, see })); }), ...trail], [pieces, now, trail]);
  const aim = whole ? now.room : now;
  return (
    <div className="robot-solid">
      <BuildView parts={parts} selected="" onSelect={(id) => { const opens = pieces.find((piece) => id.startsWith(`${piece.id}|`))?.opens; if (opens) onOpen(opens); }} mark={null} sags={false} working={false} unit="mm" plain aim={aim} label={label} onNone={onNone} />
      <Tick label={t(robot.kind === "arm" ? "robot.solid.table" : "robot.solid.whole")} checked={whole} onChange={setWhole} />
      <p className="build-hint">{t(robot.kind === "arm" ? "robot.solid.arm" : "robot.solid.hint")}</p>
    </div>
  );
}
