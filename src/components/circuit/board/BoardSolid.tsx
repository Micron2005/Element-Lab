"use client";

import { useMemo, useState } from "react";
import type { Laid } from "@/lib/board/netlist";
import { plate, standing } from "@/lib/board/solid";
import type { Circuit } from "@/lib/circuit/types";
import BuildView from "../../build/BuildView";
import type { ScenePart } from "../../build/scene";
import { useT } from "../../LocaleProvider";
import { Choice, Tick } from "../../build/fields";
import { facePrint, type Mask, MASKS } from "./paint";

const STILL = { r: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] } as ScenePart["pose"];
let made = 0;
const fresh = () => `${(made += 1)}|`;

/** The board as it comes out of the oven, with all parts on it. */
export default function BoardSolid({ circuit, laid, title, picked, onPick }: { circuit: Circuit; laid: Laid; title: string; picked: string; onPick: (item: string) => void }) {
  const { t } = useT();
  const [mask, setMask] = useState<Mask>("green");
  const [full, setFull] = useState(true);
  const bare = useMemo(() => {
    const { rim, top, bottom, box } = plate(laid);
    const key = `bare${fresh()}`;
    const face = (id: "top" | "bottom", mesh: ScenePart["mesh"]): ScenePart => ({ id, key: `${key}${id}`, mesh, pose: STILL, colour: MASKS[mask][0], finish: { of: "painted", dyed: true }, see: true, print: facePrint(laid, circuit.own, id, mask, title, box) });
    return [face("top", top), face("bottom", bottom), ...rim.map((bit): ScenePart => ({ id: `rim${bit.key}`, key: `${key}${bit.key}`, mesh: bit.mesh, pose: STILL, colour: bit.colour, finish: { of: bit.of, dyed: bit.dyed }, see: true }))];
  }, [laid, circuit.own, mask, title]);
  const stood = useMemo(() => {
    const key = `stood${fresh()}`;
    return standing(laid, circuit.own).flatMap(({ item, bits, pose }) => bits.map((bit): ScenePart => ({ id: `${item}|${bit.key}`, key: `${key}${bit.key}`, mesh: bit.mesh, pose, colour: bit.colour, finish: { of: bit.of, dyed: bit.dyed }, see: true })));
  }, [laid, circuit.own]);
  const parts = useMemo(() => [...bare, ...stood.map((part) => ({ ...part, see: full }))], [bare, stood, full]);
  return (
    <div className="board-solid">
      <BuildView parts={parts} selected={picked} onSelect={(id) => onPick(id.includes("|") ? id.split("|")[0] : "")} mark={null} sags={false} working={false} unit="mm" plain label={t("board.solid.label")} />
      <div className="build-row">
        <Choice label={t("board.solid.colour")} value={mask} options={(Object.keys(MASKS) as Mask[]).map((value) => ({ value, label: t(`board.solid.${value}`) }))} onChange={(value) => setMask(value as Mask)} />
        <Tick label={t("board.solid.parts")} checked={full} onChange={setFull} />
      </div>
      <p className="build-hint">{t("board.solid.hint")}</p>
    </div>
  );
}
