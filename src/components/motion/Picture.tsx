"use client";

import { useEffect, useMemo, useState } from "react";
import { enginePieces, enginePose, motorPieces, spun, STILL } from "@/lib/motion/mesh";
import { problemOf } from "@/lib/motion/motor";
import type { Design } from "@/lib/motion/types";
import BuildView from "../build/BuildView";
import type { ScenePart } from "../build/scene";
import { useT } from "../LocaleProvider";

const GROUP: Record<string, string> = { coils: "coils", magnets: "magnets", steel: "magnets", shaft: "power", cylinder: "cylinder", piston: "cylinder", rod: "strength", crank: "strength", fuel: "fuel" };

export default function Picture({ design, onOpen }: { design: Design; onOpen: (id: string) => void }) {
  const { t } = useT();
  const [apart, setApart] = useState(0);
  const [going, setGoing] = useState(false);
  const [angle, setAngle] = useState(0.6);
  const { motor, engine, kind } = design;
  const problem = kind === "motor" ? problemOf(motor) !== null : engine.rod > engine.bore * 0.6;
  // Volts and the like do not change how it looks.
  const looks = kind === "motor" ? JSON.stringify({ ...motor, volts: 0, limit: 0, cooling: 0, turns: motor.coils === "wire" ? motor.turns : 0, apart }) : JSON.stringify(engine);
  const shape = useMemo(() => {
    if (problem) return null;
    return kind === "motor" ? { pieces: motorPieces(motor, apart), engine: null } : ((made) => ({ pieces: made.pieces, engine: made }))(enginePieces(engine));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looks, kind, problem]);
  useEffect(() => {
    if (!going) return;
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      // One turn in three seconds, slow enough to follow.
      setAngle((from) => (from + ((now - last) / 3000) * 2 * Math.PI) % (4 * Math.PI));
      last = now;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [going]);
  const parts: ScenePart[] = useMemo(() => (shape?.pieces ?? []).map((piece) => ({
    id: piece.id, key: `${piece.id}${looks}`, mesh: piece.mesh, colour: piece.colour, see: true,
    pose: !piece.moves ? STILL : shape!.engine ? enginePose(piece, shape!.engine, angle) : spun(angle),
    room: !piece.moves ? undefined : shape!.engine ? enginePose(piece, shape!.engine, 0) : STILL,
  })), [shape, angle, looks]);
  return (
    <div className="motion-picture">
      {problem ? <p className="build-scene build-no3d">{t("motion.view.cannot")}</p> : (
        <>
          <BuildView key={kind} parts={parts} selected="" mark={null} sags={false} working={false} unit="mm" cutAt={shape?.engine?.cut ?? 0}
            onSelect={(id) => onOpen(GROUP[shape?.pieces.find((piece) => piece.id === id)?.part ?? ""] ?? "")} />
          <div className="build-row">
            <button type="button" className="button button-secondary" aria-pressed={going} onClick={() => setGoing(!going)}>{t(going ? "motion.view.stop" : "motion.view.run")}</button>
            {kind === "motor" && <label className="build-cut motion-apart"><span>{t("motion.view.apart")}</span><input type="range" min={0} max={100} value={Math.round(apart * 100)} onChange={(event) => setApart(Number(event.target.value) / 100)} /></label>}
          </div>
          <p className="build-hint">{t(`motion.view.${kind}`)}</p>
        </>
      )}
    </div>
  );
}
