"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { keepLastGood, startEngine, type Engine, type Shapes } from "@/lib/build/engine";
import { resolveDesign, withFaults } from "@/lib/build/resolve";
import type { Design } from "@/lib/build/types";
import type { Circuit } from "@/lib/circuit/types";
import BuildView from "../build/BuildView";
import { scenePartsOf } from "../build/sceneParts";
import CircuitView from "../circuit/CircuitView";
import { STILL } from "../circuit/useLive";
import { useT } from "../LocaleProvider";

const nothing = () => {};

/** The body of the project, as Build shows it. To be looked at here and changed there. */
function Body({ design }: { design: Design }) {
  const { t } = useT();
  const [shapes, setShapes] = useState<Shapes | null>(null);
  const [fault, setFault] = useState("");
  const engine = useRef<Engine | null>(null);
  useEffect(() => {
    let made: Engine | null = null;
    try {
      made = startEngine((next) => setShapes((before) => keepLastGood(before, next)), setFault);
    } catch (error) {
      queueMicrotask(() => setFault(String(error)));
    }
    engine.current = made;
    return () => { made?.stop(); engine.current = null; };
  }, []);
  useEffect(() => { if (design.parts.length) engine.current?.build(design, false); }, [design]);
  const parts = useMemo(() => {
    const resolved = withFaults(resolveDesign(design), Object.assign({}, ...(shapes?.parts ?? []).map((part) => part.errors)));
    return scenePartsOf(design, resolved, shapes);
  }, [design, shapes]);
  if (fault) return <p className="build-hint">{t("build.fault.shapes", { detail: fault })}</p>;
  return <BuildView parts={parts} selected="" onSelect={nothing} mark={null} sags={false} working={shapes?.design !== design && design.parts.length > 0} unit={design.unit} />;
}

/** What the project is made of, drawn: the body to look round, and the circuit beside it. */
export default function Pictures({ body, circuit, names, onOpen, headingRef }: { body: Design | null; circuit: Circuit | null; names: Map<string, string>; onOpen: (tool: "build" | "circuits") => void; headingRef: (item: HTMLElement | null) => void }) {
  const { t } = useT();
  const top = (what: "body" | "circuit", name: string | undefined) => (
    <div className="project-picture-top">
      <h2 tabIndex={-1} ref={what === "body" ? headingRef : undefined}>{name?.trim() ? t(`project.picture.${what}Is`, { name: name.trim() }) : t(`project.${what}`)}</h2>
      <button type="button" className="button button-secondary" onClick={() => onOpen(what === "body" ? "build" : "circuits")}>{t(name === undefined ? `project.${what}.go` : `project.${what}.open`)}</button>
    </div>
  );
  return (
    <div className="project-pictures">
      <div className="project-picture">
        {top("body", body?.name)}
        {body ? <Body key={body.id} design={body} /> : <p className="project-no-picture">{t("project.picture.noBody")}</p>}
      </div>
      <div className="project-picture is-circuit">
        {top("circuit", circuit?.name)}
        {circuit?.parts.length ? (
          <div role="img" aria-label={t("project.picture.circuit", { names: [...names.values()].join(", ") })}>
            {/* A drawing to look at: its parts are moved and joined in Circuits. */}
            <div inert><CircuitView key={circuit.id} circuit={circuit} names={names} readings={STILL} going={false} symbols={false} volts={false} chosen={null} onChoose={nothing} onMove={nothing} onJoin={nothing} onDelete={nothing} onPress={nothing} onToggle={nothing} /></div>
          </div>
        ) : <p className="project-no-picture">{t("project.picture.noCircuit")}</p>}
      </div>
    </div>
  );
}
