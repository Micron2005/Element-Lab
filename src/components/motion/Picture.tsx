"use client";

import { useEffect, useMemo, useState } from "react";
import { lookOf, looksOf, surfaceOf } from "@/lib/motion/look";
import { STILL } from "@/lib/motion/mesh";
import type { Design } from "@/lib/motion/types";
import BuildView from "../build/BuildView";
import type { ScenePart } from "../build/scene";
import { useT } from "../LocaleProvider";

const GROUP: Record<string, string> = { steel: "magnets", shaft: "power", piston: "cylinder", rod: "strength", crank: "strength" };

export default function Picture({ design, onOpen }: { design: Design; onOpen: (id: string) => void }) {
  const { t } = useT();
  const [apart, setApart] = useState(0);
  const [going, setGoing] = useState(false);
  const [angle, setAngle] = useState(0.6);
  const looks = `${looksOf(design)}${apart}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const look = useMemo(() => lookOf(design, apart), [looks]);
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
  const { kind } = design;
  const parts: ScenePart[] = useMemo(() => (look?.pieces ?? []).map((piece) => ({
    id: piece.id, key: `${piece.id}${looks}`, mesh: piece.mesh, colour: piece.colour, finish: { ...surfaceOf(piece.colour), turned: kind !== "engine" && !piece.id.startsWith("cap") && piece.id !== "stack" }, see: true,
    pose: piece.moves ? look!.pose(piece, angle) : STILL, room: piece.moves ? look!.pose(piece, 0) : undefined,
  })), [look, angle, looks, kind]);
  return (
    <div className="motion-picture">
      {!look ? <p className="build-scene build-no3d">{t("motion.view.cannot")}</p> : (
        <>
          <BuildView key={`${kind}${design.bought.family}${design.pull.works}`} parts={parts} selected="" mark={null} sags={false} working={false} unit="mm" cutAt={look.cut}
            onSelect={(id) => { const part = look.pieces.find((piece) => piece.id === id)?.part ?? ""; onOpen(GROUP[part] ?? part); }} />
          <div className="build-row">
            <button type="button" className="button button-secondary" aria-pressed={going} onClick={() => setGoing(!going)}>{t(going ? "motion.view.stop" : "motion.view.run")}</button>
            {look.apart && <label className="build-cut motion-apart"><span>{t("motion.view.apart")}</span><input type="range" min={0} max={100} value={Math.round(apart * 100)} onChange={(event) => setApart(Number(event.target.value) / 100)} /></label>}
          </div>
          <p className="build-hint">{t(`motion.view.${kind}`)}</p>
        </>
      )}
    </div>
  );
}
