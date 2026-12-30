"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { cleanCode } from "@/lib/circuit/clean";
import { langOf } from "@/lib/code/boards";
import { runsCode } from "@/lib/circuit/graph";
import { buildKey } from "@/lib/circuit/view";
import { circuits } from "@/lib/circuit/store";
import type { Circuit, CircuitPart } from "@/lib/circuit/types";
import { handOver } from "@/lib/handover";
import { emptyEye, emptyHand, emptyJoint, emptyLeg, emptyLegJoint, emptyProp, emptyRobot, emptyThing, emptyWheel, JOBS, LIMITS, MAX, newId, oval, withCircuit } from "@/lib/robot/doc";
import { isServo, motorsOf, sensorsOf, watches } from "@/lib/robot/parts";
import { KINDS, ROLLERS, WAYS, type Eye, type Hand, type Joint, type Leg, type LegJoint, type Prop, type Robot, type Spot, type Thing, type Wheel, type World } from "@/lib/robot/types";
import { FLOORS } from "@/lib/robot/world";
import { deviceShelf, type Listed } from "@/lib/shelf";
import { Choice, NumberField, Tick } from "../build/fields";
import CodeEditor, { type LineMark } from "../circuit/CodeEditor";
import { wordsFor } from "../circuit/CodePanel";
import type { Answer } from "../circuit/useCode";
import { useT } from "../LocaleProvider";

export type Edit = (make: (robot: Robot) => Robot, tag?: string) => void;
interface Props {
  robot: Robot;
  edit: Edit;
  names: Map<string, string>;
  open: string;
  onOpen: (id: string) => void;
  answers: ReadonlyMap<string, Answer>;
  /** The line of code the board is at in the picture. */
  line: number;
}

function Group({ id, open, onOpen, children }: { id: string; open: string; onOpen: (id: string) => void; children: React.ReactNode }) {
  const { t } = useT();
  const shown = open === id;
  return (
    <section className="panel motion-group" id={`robot-${id}`}>
      <h2><button type="button" aria-expanded={shown} aria-controls={`robot-${id}-in`} onClick={() => onOpen(shown ? "" : id)}><span>{t(`robot.group.${id}`)}</span><span aria-hidden="true">{shown ? "−" : "+"}</span></button></h2>
      {shown && <div id={`robot-${id}-in`} className="motion-inside"><p>{t(`robot.group.${id}.about`)}</p>{children}</div>}
    </section>
  );
}
type LimitKey = keyof typeof LIMITS;
/** A number of the robot. */
function Size({ word, value, limit, hint, onChange }: { word: string; value: number; limit: LimitKey; hint?: boolean; onChange: (value: number) => void }) {
  const { t } = useT();
  return <NumberField label={t(`robot.f.${word}`)} value={value} min={LIMITS[limit][0]} max={LIMITS[limit][1]} hint={hint ? t(`robot.f.${word}.hint`) : undefined} onChange={onChange} />;
}

export default function Panels(props: Props) {
  const { robot, open, onOpen } = props;
  return (
    <div className="build-side">
      <Group id="circuit" open={open} onOpen={onOpen}><Inside {...props} /></Group>
      {robot.kind !== "arm" ? (
        <>
          <Group id="body" open={open} onOpen={onOpen}><BodyFields {...props} /></Group>
          {robot.kind === "legs" ? <Group id="legs" open={open} onOpen={onOpen}><Legs {...props} /></Group>
            : robot.kind === "drone" ? <Group id="props" open={open} onOpen={onOpen}><Propellers {...props} /></Group>
            : <Group id="wheels" open={open} onOpen={onOpen}><Wheels {...props} /></Group>}
          <Group id="eyes" open={open} onOpen={onOpen}><Eyes {...props} /></Group>
          <Group id="room" open={open} onOpen={onOpen}><Room {...props} /></Group>
        </>
      ) : (
        <>
          <Group id="joints" open={open} onOpen={onOpen}><Joints {...props} /></Group>
          <Group id="hand" open={open} onOpen={onOpen}><HandFields {...props} /></Group>
        </>
      )}
      <Group id="job" open={open} onOpen={onOpen}><JobFields {...props} /></Group>
    </div>
  );
}

// ---- The circuit and its code ------------------------------------------------------------------------------------------

/** What makes two circuits behave the same. */
const codeKey = (item: Circuit) => JSON.stringify([buildKey(item), item.parts.map((part) => [part.values, part.options, part.code])]);
function Inside({ robot, edit, names, answers, line }: Props) {
  const { t } = useT();
  const router = useRouter();
  const [mine, setMine] = useState<{ list: Listed[]; same: Circuit | null }>({ list: [], same: null });
  const [failed, setFailed] = useState("");
  const { circuit } = robot;
  const id = circuit?.id ?? "";
  // Read again each time the page comes into sight: the circuit may have been changed on its own page.
  useEffect(() => {
    const read = () => { try { setMine({ list: circuits.list(deviceShelf()), same: id ? circuits.load(deviceShelf(), id) : null }); } catch { /* Storage is blocked, so there are none. */ } };
    queueMicrotask(read);
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [id]);
  const take = (next: Circuit | null) => { if (next) edit((now) => withCircuit(now, next)); };
  function change() {
    if (!circuit) return router.push("/circuits");
    try {
      // What is saved there under the same name may be different by now. It is left as it is, and this one gets a place of its own.
      const there = circuits.load(deviceShelf(), circuit.id);
      const same = there && codeKey(there) === codeKey(circuit);
      const own = there && !same ? { ...circuit, id: newId() } : circuit;
      // The one there may also have a board, or parts moved about, that this copy knows nothing of.
      const how = same ? "saved" : circuits.save(deviceShelf(), own, Date.now());
      if (how !== "saved") return setFailed(`motion.use.save.${how}`);
      if (own !== circuit) edit((now) => ({ ...now, circuit: now.circuit && { ...now.circuit, id: own.id } }));
      handOver("circuits", own.id);
      router.push("/circuits");
    } catch {
      setFailed("motion.use.save.blocked");
    }
  }
  const newer = circuit && mine.same && codeKey(mine.same) !== codeKey(circuit) ? mine.same : null;
  const boards = circuit?.parts.filter(runsCode) ?? [];
  return (
    <>
      <Choice label={t("robot.f.build")} value={robot.kind} options={KINDS.map((value) => ({ value, label: t(`robot.start.${value}`) }))} hint={t("robot.f.build.hint")} onChange={(kind) => edit((now) => withCircuit({ ...emptyRobot(now.name, kind), id: now.id, world: now.world }, now.circuit))} />
      <Choice label={t("robot.circuit.pick")} value={id} onChange={(next) => { try { take(circuits.load(deviceShelf(), next)); } catch { /* Nothing can be read, and nothing was offered. */ } }}>
        {!circuit && <option value="">{t("robot.circuit.none")}</option>}
        {circuit && !mine.list.some((item) => item.id === id) && <option value={id}>{circuit.name}</option>}
        {mine.list.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </Choice>
      {newer && <div className="robot-newer" role="status"><p>{t("robot.circuit.newer")}</p><button type="button" className="button button-primary" onClick={() => take(newer)}>{t("robot.circuit.take")}</button></div>}
      <div className="build-row"><button type="button" className="button button-secondary" onClick={change}>{t(circuit ? "robot.circuit.change" : "robot.circuit.make")}</button></div>
      {failed && <p className="build-problem" role="alert">{t(failed)}</p>}
      {circuit && !motorsOf(circuit).length && <p className="build-problem">{t("robot.circuit.noMotor")}</p>}
      {boards.map((part) => <BoardCode key={part.id} part={part} name={names.get(part.id) ?? ""} edit={edit} answer={answers.get(part.id)} line={boards[0] === part ? line : 0} />)}
      {circuit && !boards.length && <p className="build-hint">{t("robot.circuit.noCode")}</p>}
    </>
  );
}
function BoardCode({ part, name, edit, answer, line }: { part: CircuitPart; name: string; edit: Edit; answer?: Answer; line: number }) {
  const { t } = useT();
  const text = part.code ?? "";
  const same = answer?.code === text;
  const mistakes = useMemo(() => (same ? answer!.mistakes : []), [same, answer]);
  const marks = useMemo(() => {
    const map = new Map<number, LineMark>();
    if (line > 0) map.set(line, "here");
    for (const item of mistakes) if (item.line && map.get(item.line) !== "bad") map.set(item.line, item.mild ? "mild" : "bad");
    return map;
  }, [mistakes, line]);
  const write = (next: string) => edit((now) => (now.circuit ? { ...now, circuit: { ...now.circuit, parts: now.circuit.parts.map((item) => (item.id === part.id ? { ...item, code: cleanCode(next.slice(0, 50000)) ?? "" } : item)) } } : now), `code:${part.id}`);
  return (
    <div className="robot-code">
      <h3>{t("code.title", { board: name })}</h3>
      <CodeEditor ref={null} value={text} marks={marks} label={t("code.label", { board: name })} hint={`robot-keys-${part.id}`} onChange={write} onRun={() => undefined} python={langOf(part.kind) === "python"} />
      <p className="build-hint" id={`robot-keys-${part.id}`}>{t("robot.code.hint")}</p>
      {mistakes.length > 0 && <ul className="code-mistakes">{mistakes.map((item, k) => <li key={k} className={item.mild ? "is-warn" : "is-fail"}><span>{item.line > 0 && <strong>{t("code.atLine", { line: item.line })} </strong>}{wordsFor(item, t)}</span></li>)}</ul>}
    </div>
  );
}

// ---- The body ------------------------------------------------------------------------------------------------------------

function BodyFields({ robot, edit }: Props) {
  const { body, kind } = robot;
  const set = (key: keyof Robot["body"]) => (value: number) => edit((now) => ({ ...now, body: { ...now.body, [key]: value } }), `body:${key}`);
  return (
    <div className="build-fields">
      <Size word={kind === "legs" ? "gramsLegs" : "grams"} limit="grams" value={body.grams} hint onChange={set("grams")} />
      <Size word="long" limit="long" value={body.long} onChange={set("long")} />
      <Size word="wide" limit="wide" value={body.wide} onChange={set("wide")} />
      {kind !== "wheels" && <Size word="tall" limit="tall" value={body.tall} onChange={set("tall")} />}
      <Size word={kind === "balance" ? "highBalance" : kind === "legs" ? "highLegs" : kind === "drone" ? "highDrone" : "high"} limit="high" value={body.high} hint onChange={set("high")} />
      <Size word="ahead" limit="ahead" value={body.ahead} hint onChange={set("ahead")} />
    </div>
  );
}
function MotorChoice({ robot, names, value, label, steer, onChange }: { robot: Robot; names: Map<string, string>; value: string; label: string; steer?: boolean; onChange: (id: string) => void }) {
  const { t } = useT();
  const motors = motorsOf(robot.circuit).filter((part) => !steer || isServo(part, robot.circuit!));
  return (
    <Choice label={label} value={value} onChange={onChange}>
      <option value="">{t(steer ? "robot.steer.none" : "robot.motor.none")}</option>
      {motors.map((part) => <option key={part.id} value={part.id}>{names.get(part.id)}</option>)}
    </Choice>
  );
}
function Wheels({ robot, edit, names }: Props) {
  const { t } = useT();
  const stands = robot.kind === "balance";
  const set = (id: string, change: Partial<Wheel>, tag = "") => edit((now) => ({ ...now, wheels: now.wheels.map((item) => (item.id === id ? { ...item, ...change } : item)) }), tag && `${id}:${tag}`);
  return (
    <>
      <p className="build-hint">{t("robot.place.about")}</p>
      {robot.wheels.map((wheel, k) => {
        const title = t(`robot.${wheel.kind}.n`, { n: k + 1 });
        const num = (key: "x" | "y" | "size" | "grip" | "gear" | "long") => (value: number) => set(wheel.id, { [key]: value }, key);
        return (
          <fieldset key={wheel.id} className="robot-part">
            <legend>{title}</legend>
            {!stands && <Choice label={t("robot.f.kind")} value={wheel.kind} options={(["wheel", "track", "ball"] as const).map((value) => ({ value, label: t(`robot.kind.${value}`) }))} onChange={(kind) => set(wheel.id, kind === "ball" ? { kind, motor: "", steer: "" } : { kind, grip: wheel.grip || emptyWheel().grip, ...(kind === "track" ? { steer: "", rollers: "none" } : {}) })} />}
            {wheel.kind !== "ball" && <MotorChoice robot={robot} names={names} value={wheel.motor} label={t("robot.f.motor")} onChange={(motor) => set(wheel.id, { motor })} />}
            <div className="build-fields">
              <Size word="x" limit="x" value={wheel.x} onChange={num("x")} />
              <Size word="y" limit="y" value={wheel.y} onChange={num("y")} />
              <Size word="size" limit="size" value={wheel.size} onChange={num("size")} />
              {wheel.kind === "track" && <Size word="trackLong" limit="track" value={wheel.long} onChange={num("long")} />}
              {wheel.kind !== "ball" && <Size word="grip" limit="grip" value={wheel.grip} hint onChange={num("grip")} />}
              {wheel.motor && <Size word="gear" limit="gear" value={wheel.gear} hint onChange={num("gear")} />}
            </div>
            {wheel.motor && <Tick label={t("robot.f.flip")} checked={wheel.flip} onChange={(flip) => set(wheel.id, { flip })} />}
            {wheel.kind === "wheel" && !stands && <Choice label={t("robot.f.rollers")} value={wheel.rollers} options={ROLLERS.map((value) => ({ value, label: t(`robot.rollers.${value}`) }))} onChange={(rollers) => set(wheel.id, { rollers })} />}
            {wheel.kind === "wheel" && !stands && motorsOf(robot.circuit).some((part) => isServo(part, robot.circuit!)) && <MotorChoice robot={robot} names={names} value={wheel.steer} label={t("robot.f.steer")} steer onChange={(steer) => set(wheel.id, { steer })} />}
            {robot.wheels.length > 1 && <button type="button" className="button button-secondary" onClick={() => edit((now) => ({ ...now, wheels: now.wheels.filter((item) => item.id !== wheel.id) }))}>{t("robot.remove", { name: title })}</button>}
          </fieldset>
        );
      })}
      <div className="build-row">
        <button type="button" className="button button-secondary" disabled={robot.wheels.length >= MAX.wheels} onClick={() => edit((now) => ({ ...now, wheels: [...now.wheels, emptyWheel({ x: 40, y: 75 })] }))}>{t("robot.wheel.add")}</button>
        {!stands && <button type="button" className="button button-secondary" disabled={robot.wheels.length >= MAX.wheels} onClick={() => edit((now) => ({ ...now, wheels: [...now.wheels, emptyWheel({ kind: "ball", x: -70, y: 0, size: 15, grip: 0 })] }))}>{t("robot.ball.add")}</button>}
      </div>
    </>
  );
}
/** What every joint has, on an arm or a leg. */
function JointFields({ joint, set }: { joint: Joint; set: (change: Partial<Joint>, tag?: string) => void }) {
  const { t } = useT();
  const num = (key: "long" | "grams" | "gear") => (value: number) => set({ [key]: value }, key);
  return (
    <>
      <div className="build-fields">
        <Size word="piece" limit="pieceLong" value={joint.long} onChange={num("long")} />
        <Size word="pieceGrams" limit="pieceGrams" value={joint.grams} hint onChange={num("grams")} />
        <Size word="rest" limit="angle" value={joint.rest} hint onChange={(rest) => set({ rest, low: Math.min(joint.low, rest), high: Math.max(joint.high, rest) }, "rest")} />
        <Size word="low" limit="angle" value={joint.low} onChange={(low) => set({ low, high: Math.max(low, joint.high), rest: Math.max(low, joint.rest) }, "low")} />
        <Size word="high_" limit="angle" value={joint.high} onChange={(high) => set({ high, low: Math.min(high, joint.low), rest: Math.min(high, joint.rest) }, "high")} />
        {joint.motor && <Size word="gear" limit="gear" value={joint.gear} hint onChange={num("gear")} />}
      </div>
      {joint.motor && <Tick label={t("robot.f.flip")} checked={joint.flip} onChange={(flip) => set({ flip })} />}
    </>
  );
}
/** A leg made as another one is. Where it sits and what turns it stay its own. */
const likeLeg = (leg: Leg, from: Leg): Leg => (leg.id === from.id ? leg : { ...leg, grip: from.grip, joints: from.joints.map((joint, k) => ({ ...joint, id: leg.joints[k]?.id ?? newId(), motor: leg.joints[k]?.motor ?? "", flip: leg.joints[k]?.flip ?? false })) });
function Legs({ robot, edit, names }: Props) {
  const { t } = useT();
  const set = (id: string, change: Partial<Leg>, tag = "") => edit((now) => ({ ...now, legs: now.legs.map((item) => (item.id === id ? { ...item, ...change } : item)) }), tag && `${id}:${tag}`);
  const bend = (leg: string, id: string, change: Partial<LegJoint>, tag = "") => edit((now) => ({ ...now, legs: now.legs.map((item) => (item.id === leg ? { ...item, joints: item.joints.map((joint) => (joint.id === id ? { ...joint, ...change } : joint)) } : item)) }), tag && `${id}:${tag}`);
  return (
    <>
      <p className="build-hint">{t("robot.place.about")}</p>
      {robot.legs.map((leg, k) => {
        const title = t("robot.leg.n", { n: k + 1 });
        const num = (key: "x" | "y" | "turn" | "grip") => (value: number) => set(leg.id, { [key]: value }, key);
        return (
          <fieldset key={leg.id} className="robot-part">
            <legend>{title}</legend>
            <div className="build-fields">
              <Size word="x" limit="x" value={leg.x} onChange={num("x")} />
              <Size word="y" limit="y" value={leg.y} onChange={num("y")} />
              <Size word="legTurn" limit="turn" value={leg.turn} hint onChange={num("turn")} />
              <Size word="foot" limit="grip" value={leg.grip} hint onChange={num("grip")} />
            </div>
            {leg.joints.map((joint, n) => {
              const name = t("robot.leg.joint.n", { leg: k + 1, n: n + 1 });
              return (
                <details key={joint.id} className="robot-fold">
                  <summary>{name}</summary>
                  <MotorChoice robot={robot} names={names} value={joint.motor} label={t("robot.f.jointMotor")} onChange={(motor) => bend(leg.id, joint.id, { motor })} />
                  <Choice label={t("robot.f.way")} value={joint.way} options={WAYS.map((value) => ({ value, label: t(`robot.way.${value}`) }))} onChange={(way) => bend(leg.id, joint.id, { way })} />
                  <JointFields joint={joint} set={(change, tag) => bend(leg.id, joint.id, change, tag)} />
                  {leg.joints.length > 1 && <button type="button" className="button button-secondary" onClick={() => set(leg.id, { joints: leg.joints.filter((item) => item.id !== joint.id) })}>{t("robot.remove", { name })}</button>}
                </details>
              );
            })}
            <div className="build-row">
              <button type="button" className="button button-secondary" disabled={leg.joints.length >= MAX.legJoints} onClick={() => set(leg.id, { joints: [...leg.joints, emptyLegJoint("lift")] })}>{t("robot.leg.joint.add", { n: k + 1 })}</button>
              {robot.legs.length > 1 && <button type="button" className="button button-secondary" onClick={() => edit((now) => ({ ...now, legs: now.legs.map((item) => likeLeg(item, leg)) }))}>{t("robot.leg.same", { n: k + 1 })}</button>}
              {robot.legs.length > 1 && <button type="button" className="button button-secondary" onClick={() => edit((now) => ({ ...now, legs: now.legs.filter((item) => item.id !== leg.id) }))}>{t("robot.remove", { name: title })}</button>}
            </div>
          </fieldset>
        );
      })}
      <div className="build-row"><button type="button" className="button button-secondary" disabled={robot.legs.length >= MAX.legs} onClick={() => edit((now) => ({ ...now, legs: [...now.legs, emptyLeg(0, Math.round(now.body.wide / 2), 90)] }))}>{t("robot.leg.add")}</button></div>
    </>
  );
}
function Propellers({ robot, edit, names }: Props) {
  const { t } = useT();
  const set = (id: string, change: Partial<Prop>, tag = "") => edit((now) => ({ ...now, props: now.props.map((item) => (item.id === id ? { ...item, ...change } : item)) }), tag && `${id}:${tag}`);
  return (
    <>
      <p className="build-hint">{t("robot.place.about")}</p>
      {robot.props.map((prop, k) => {
        const title = t("robot.prop.n", { n: k + 1 });
        const num = (key: "x" | "y" | "up" | "size" | "pitch" | "grams") => (value: number) => set(prop.id, { [key]: value }, key);
        return (
          <fieldset key={prop.id} className="robot-part">
            <legend>{title}</legend>
            <MotorChoice robot={robot} names={names} value={prop.motor} label={t("robot.f.motor")} onChange={(motor) => set(prop.id, { motor })} />
            <Choice label={t("robot.f.spin")} value={prop.way} options={(["left", "right"] as const).map((value) => ({ value, label: t(`robot.spin.${value}`) }))} onChange={(way) => set(prop.id, { way })} />
            <div className="build-fields">
              <Size word="x" limit="x" value={prop.x} onChange={num("x")} />
              <Size word="y" limit="y" value={prop.y} onChange={num("y")} />
              <Size word="propUp" limit="up" value={prop.up} onChange={num("up")} />
              <Size word="prop" limit="prop" value={prop.size} onChange={num("size")} />
              <Size word="pitch" limit="pitch" value={prop.pitch} hint onChange={num("pitch")} />
              <Size word="propGrams" limit="propGrams" value={prop.grams} onChange={num("grams")} />
            </div>
            <Choice label={t("robot.f.blades")} value={String(prop.blades)} options={["2", "3", "4"].map((value) => ({ value, label: value }))} onChange={(blades) => set(prop.id, { blades: Number(blades) })} />
            <Tick label={t("robot.f.broad")} checked={prop.broad} onChange={(broad) => set(prop.id, { broad })} />
            {prop.motor && <Tick label={t("robot.f.flip")} checked={prop.flip} onChange={(flip) => set(prop.id, { flip })} />}
            {robot.props.length > 1 && <button type="button" className="button button-secondary" onClick={() => edit((now) => ({ ...now, props: now.props.map((item) => ({ ...item, up: prop.up, size: prop.size, pitch: prop.pitch, grams: prop.grams, blades: prop.blades, broad: prop.broad })) }))}>{t("robot.prop.same", { n: k + 1 })}</button>}
            {robot.props.length > 1 && <button type="button" className="button button-secondary" onClick={() => edit((now) => ({ ...now, props: now.props.filter((item) => item.id !== prop.id) }))}>{t("robot.remove", { name: title })}</button>}
          </fieldset>
        );
      })}
      <div className="build-row"><button type="button" className="button button-secondary" disabled={robot.props.length >= MAX.props} onClick={() => edit((now) => ({ ...now, props: [...now.props, emptyProp({ ...now.props.at(-1), id: newId(), motor: "", x: 0, y: 0 })] }))}>{t("robot.prop.add")}</button></div>
    </>
  );
}
function HandFields({ robot, edit, names }: Props) {
  const { t } = useT();
  const { hand, item } = robot;
  const set = (change: Partial<Hand>, tag = "") => edit((now) => (now.hand ? { ...now, hand: { ...now.hand, ...change } } : now), tag && `hand:${tag}`);
  const thing = (key: keyof Robot["item"]) => (value: number) => edit((now) => ({ ...now, item: { ...now.item, [key]: value } }), `item:${key}`);
  if (!hand) return <div className="build-row"><button type="button" className="button button-secondary" onClick={() => edit((now) => withCircuit({ ...now, hand: emptyHand() }, now.circuit))}>{t("robot.hand.add")}</button></div>;
  return (
    <>
      <MotorChoice robot={robot} names={names} value={hand.motor} label={t("robot.f.jointMotor")} onChange={(motor) => set({ motor })} />
      <div className="build-fields">
        <Size word="open" limit="open" value={hand.open} onChange={(open) => set({ open }, "open")} />
        <Size word="handWay" limit="way" value={hand.way} hint onChange={(way) => set({ way }, "way")} />
        <Size word="handGrip" limit="grip" value={hand.grip} hint onChange={(grip) => set({ grip }, "grip")} />
        <Size word="handGrams" limit="pieceGrams" value={hand.grams} onChange={(grams) => set({ grams }, "grams")} />
        <Size word="gear" limit="gear" value={hand.gear} hint onChange={(gear) => set({ gear }, "gear")} />
      </div>
      {hand.motor && <Tick label={t("robot.f.flip")} checked={hand.flip} onChange={(flip) => set({ flip })} />}
      <fieldset className="robot-part">
        <legend>{t("robot.hand.item")}</legend>
        <div className="build-fields">
          <Size word="itemGrams" limit="itemGrams" value={item.grams} onChange={thing("grams")} />
          <Size word="itemWide" limit="itemWide" value={item.wide} onChange={thing("wide")} />
          <Size word="breaks" limit="breaks" value={item.breaks} hint onChange={thing("breaks")} />
        </div>
      </fieldset>
      <div className="build-row"><button type="button" className="button button-secondary" onClick={() => edit((now) => ({ ...now, hand: null, job: now.job.kind === "carry" ? { ...now.job, kind: "spots" } : now.job }))}>{t("robot.remove", { name: t("robot.group.hand") })}</button></div>
    </>
  );
}
function Eyes({ robot, edit, names }: Props) {
  const { t } = useT();
  const { circuit } = robot;
  const all = sensorsOf(circuit);
  const set = (part: string, change: Partial<Eye>, tag = "") => edit((now) => ({ ...now, eyes: now.eyes.map((item) => (item.part === part ? { ...item, ...change } : item)) }), tag && `${part}:${tag}`);
  const free = all.filter((part) => !robot.eyes.some((eye) => eye.part === part.id));
  if (!all.length) return <p className="build-hint">{t("robot.eyes.none")}</p>;
  return (
    <>
      <p className="build-hint">{t("robot.place.about")}</p>
      {robot.eyes.map((eye) => {
        const part = all.find((item) => item.id === eye.part);
        if (!part || !circuit) return null;
        const own = part.kind.startsWith("own:");
        const num = (key: "x" | "y" | "turn" | "far" | "marks") => (value: number) => set(eye.part, { [key]: key === "marks" ? Math.round(value) : value }, key);
        return (
          <fieldset key={eye.part} className="robot-part">
            <legend>{names.get(eye.part)}</legend>
            <Choice label={t("robot.f.sees")} value={eye.sees} options={watches(part, circuit).map((value) => ({ value, label: t(`robot.sees.${value}`) }))} onChange={(sees) => set(eye.part, { sees })} />
            {eye.sees === "nothing" || eye.sees === "tilt" || eye.sees === "height" ? null : eye.sees === "wheel" ? (
              <>
                <Choice label={t("robot.f.which")} value={eye.wheel} onChange={(wheel) => set(eye.part, { wheel })}>
                  <option value="">{t("robot.which.none")}</option>
                  {robot.wheels.map((wheel, k) => wheel.kind === "wheel" && <option key={wheel.id} value={wheel.id}>{t("robot.wheel.n", { n: k + 1 })}</option>)}
                </Choice>
                <Size word="marks" limit="marks" value={eye.marks} hint onChange={num("marks")} />
              </>
            ) : (
              <div className="build-fields">
                <Size word="x" limit="x" value={eye.x} onChange={num("x")} />
                <Size word="y" limit="y" value={eye.y} onChange={num("y")} />
                {["ahead", "light", "bump"].includes(eye.sees) && <Size word="look" limit="turn" value={eye.turn} hint onChange={num("turn")} />}
                {eye.sees === "ahead" && own && <Size word="far" limit="far" value={eye.far} hint onChange={num("far")} />}
              </div>
            )}
          </fieldset>
        );
      })}
      {free.length > 0 && robot.eyes.length < MAX.eyes && <div className="build-row">{free.map((part) => <button key={part.id} type="button" className="button button-secondary" onClick={() => edit((now) => ({ ...now, eyes: [...now.eyes, emptyEye(part.id, watches(part, circuit!)[0])] }))}>{t("robot.eye.add", { name: names.get(part.id) ?? "" })}</button>)}</div>}
    </>
  );
}
function Joints({ robot, edit, names }: Props) {
  const { t } = useT();
  const set = (id: string, change: Partial<Joint>, tag = "") => edit((now) => ({ ...now, joints: now.joints.map((item) => (item.id === id ? { ...item, ...change } : item)) }), tag && `${id}:${tag}`);
  return (
    <>
      <Tick label={t("robot.f.flat")} checked={robot.flat} onChange={(flat) => edit((now) => ({ ...now, flat }))} />
      <Size word="load" limit="load" value={robot.load} hint onChange={(load) => edit((now) => ({ ...now, load }), "load")} />
      {robot.joints.map((joint, k) => {
        const title = t("robot.joint.n", { n: k + 1 });
        return (
          <fieldset key={joint.id} className="robot-part">
            <legend>{title}</legend>
            <MotorChoice robot={robot} names={names} value={joint.motor} label={t("robot.f.jointMotor")} onChange={(motor) => set(joint.id, { motor })} />
            <JointFields joint={joint} set={(change, tag) => set(joint.id, change, tag)} />
            {robot.joints.length > 1 && <button type="button" className="button button-secondary" onClick={() => edit((now) => ({ ...now, joints: now.joints.filter((item) => item.id !== joint.id) }))}>{t("robot.remove", { name: title })}</button>}
          </fieldset>
        );
      })}
      <div className="build-row"><button type="button" className="button button-secondary" disabled={robot.joints.length >= MAX.joints} onClick={() => edit((now) => ({ ...now, joints: [...now.joints, emptyJoint()] }))}>{t("robot.joint.add")}</button></div>
    </>
  );
}

// ---- Where it is, and what it has to do ------------------------------------------------------------------------------------

const LINES: Record<string, (world: World) => Spot[]> = {
  none: () => [],
  oval: ({ long, wide }) => oval(long / 2, wide / 2, long * 0.75, wide * 0.65),
  straight: ({ long, wide }) => [[long * 0.1, wide / 2], [long * 0.9, wide / 2]],
  snake: ({ long, wide }) => Array.from({ length: 41 }, (_, k): Spot => [long * (0.1 + 0.02 * k), wide * (0.5 + 0.25 * Math.sin((k / 40) * 4 * Math.PI))]),
};
function Room({ robot, edit }: Props) {
  const { t } = useT();
  const { world } = robot;
  const set = (change: Partial<World>, tag = "") => edit((now) => ({ ...now, world: { ...now.world, ...change } }), tag);
  const room = (key: "long" | "wide") => (value: number) => edit((now) => {
    const next = { ...now.world, [key]: value };
    const x = (n: number) => Math.min(next.long, n);
    const y = (n: number) => Math.min(next.wide, n);
    return { ...now, job: now.kind !== "arm" ? { ...now.job, spots: now.job.spots.map(([a, b]): Spot => [x(a), y(b)]) } : now.job, world: { ...next, things: next.things.map((item) => ({ ...item, x: x(item.x), y: y(item.y) })), line: next.line.map(([a, b]): Spot => [x(a), y(b)]), start: { ...next.start, x: x(next.start.x), y: y(next.start.y) } } };
  }, `room:${key}`);
  const thing = (id: string, change: Partial<Thing>, tag = "") => edit((now) => ({ ...now, world: { ...now.world, things: now.world.things.map((item) => (item.id === id ? { ...item, ...change } : item)) } }), tag && `${id}:${tag}`);
  const start = (key: "x" | "y" | "turn") => (value: number) => edit((now) => ({ ...now, world: { ...now.world, start: { ...now.world.start, [key]: value } } }), `start:${key}`);
  const kind = Object.keys(LINES).find((id) => JSON.stringify(LINES[id](world)) === JSON.stringify(world.line)) ?? "own";
  return (
    <>
      <p className="build-hint">{t("robot.room.drag")}</p>
      <div className="build-fields">
        <Size word="roomLong" limit="room" value={world.long} onChange={room("long")} />
        <Size word="roomWide" limit="room" value={world.wide} onChange={room("wide")} />
        <Size word="light" limit="light" value={world.light} hint onChange={(light) => set({ light }, "light")} />
      </div>
      <Choice label={t("robot.f.floor")} value={world.floor} options={(Object.keys(FLOORS) as World["floor"][]).map((value) => ({ value, label: t(`robot.floor.${value}`) }))} onChange={(floor) => set({ floor })} />
      <Choice label={t("robot.f.line")} value={kind} hint={t("robot.f.line.hint")} onChange={(next) => { if (next !== "own") set({ line: LINES[next](world) }); }}>
        {Object.keys(LINES).map((id) => <option key={id} value={id}>{t(`robot.line.${id}`)}</option>)}
        {kind === "own" && <option value="own">{t("robot.line.own")}</option>}
      </Choice>
      {world.line.length > 1 && <Size word="lineWide" limit="lineWide" value={world.lineWide} onChange={(lineWide) => set({ lineWide }, "lineWide")} />}
      <fieldset className="robot-part">
        <legend>{t("robot.start.place")}</legend>
        <div className="build-fields">
          <NumberField label={t("robot.f.atX")} value={world.start.x} min={0} max={world.long} onChange={start("x")} />
          <NumberField label={t("robot.f.atY")} value={world.start.y} min={0} max={world.wide} onChange={start("y")} />
          <Size word="turn" limit="turn" value={world.start.turn} hint onChange={start("turn")} />
        </div>
      </fieldset>
      {world.things.map((item, k) => {
        const title = t(`robot.thing.${item.kind}.n`, { n: k + 1 });
        const num = (key: "x" | "y" | "long" | "wide" | "turn" | "much") => (value: number) => thing(item.id, { [key]: value }, key);
        return (
          <fieldset key={item.id} className="robot-part">
            <legend>{title}</legend>
            <div className="build-fields">
              <NumberField label={t("robot.f.atX")} value={item.x} min={0} max={world.long} onChange={num("x")} />
              <NumberField label={t("robot.f.atY")} value={item.y} min={0} max={world.wide} onChange={num("y")} />
              {item.kind !== "lamp" && <Size word="thingLong" limit="thingLong" value={item.long} onChange={num("long")} />}
              {item.kind !== "lamp" && <Size word="thingWide" limit="thingLong" value={item.wide} onChange={num("wide")} />}
              {item.kind !== "lamp" && <Size word="turn" limit="turn" value={item.turn} onChange={num("turn")} />}
              {item.kind === "ramp" && <Size word="steep" limit="steep" value={item.much} onChange={num("much")} />}
              {item.kind === "step" && <Size word="stepHigh" limit="stepHigh" value={item.much} onChange={num("much")} />}
              {item.kind === "lamp" && <Size word="lux" limit="lux" value={item.much} hint onChange={num("much")} />}
            </div>
            <button type="button" className="button button-secondary" onClick={() => edit((now) => ({ ...now, world: { ...now.world, things: now.world.things.filter((other) => other.id !== item.id) } }))}>{t("robot.remove", { name: title })}</button>
          </fieldset>
        );
      })}
      <div className="build-row">
        {(["wall", "ramp", "step", "lamp"] as const).map((next) => <button key={next} type="button" className="button button-secondary" disabled={world.things.length >= MAX.things} onClick={() => edit((now) => ({ ...now, world: { ...now.world, things: [...now.world.things, emptyThing(next, { x: now.world.long * 0.6, y: now.world.wide * 0.5 })] } }))}>{t(`robot.thing.${next}.add`)}</button>)}
      </div>
    </>
  );
}
function JobFields({ robot, edit }: Props) {
  const { t } = useT();
  const { job, world } = robot;
  const arm = robot.kind === "arm";
  const reach = Math.round(robot.joints.reduce((sum, item) => sum + item.long, 0) / 1.5) / 1000;
  const places = job.kind === "spots" || job.kind === "carry";
  const set = (change: Partial<Robot["job"]>, tag = "") => edit((now) => ({ ...now, job: { ...now.job, ...change } }), tag && `job:${tag}`);
  const spot = (k: number, axis: 0 | 1) => (value: number) => edit((now) => ({ ...now, job: { ...now.job, spots: now.job.spots.map((item, n): Spot => (n === k ? (axis ? [item[0], value] : [value, item[1]]) : item)) } }), `spot:${k}:${axis}`);
  return (
    <>
      {(!arm || robot.hand) && <Choice label={t("robot.f.job")} value={job.kind} options={JOBS[robot.kind].map((value) => ({ value, label: t(`robot.job.${value}`) }))} onChange={(kind) => set({ kind, spots: kind === "spots" && !job.spots.length ? [[world.long * 0.8, world.wide / 2]] : kind === "carry" ? [...job.spots, [reach, 0.02], [-reach, 0.02]].slice(0, Math.max(2, job.spots.length)) as Spot[] : job.spots })} />}
      <Size word="seconds" limit="seconds" value={job.seconds} onChange={(seconds) => set({ seconds }, "seconds")} />
      {robot.kind === "balance" && <Size word="held" limit="held" value={job.held} hint onChange={(held) => set({ held }, "held")} />}
      {job.kind === "stay" && <Size word="nearStay" limit="near" value={job.near} hint onChange={(near) => set({ near }, "near")} />}
      {job.kind === "stay" && robot.kind === "drone" && <Size word="roomHigh" limit="roomHigh" value={job.high} onChange={(high) => set({ high }, "high")} />}
      {places && (
        <>
          <Size word="near" limit="near" value={job.near} hint onChange={(near) => set({ near }, "near")} />
          {job.spots.map(([x, y], k) => {
            const title = t("robot.spot.n", { n: k + 1 });
            return (
              <fieldset key={k} className="robot-part">
                <legend>{title}</legend>
                <div className="build-fields">
                  {arm ? (
                    <>
                      <NumberField label={t("robot.f.ahead2")} value={Math.round(x * 1e4) / 10} min={-50000} max={50000} onChange={(value) => spot(k, 0)(value / 1000)} />
                      <NumberField label={t("robot.f.up")} value={Math.round(y * 1e4) / 10} min={-50000} max={50000} onChange={(value) => spot(k, 1)(value / 1000)} />
                    </>
                  ) : (
                    <>
                      <NumberField label={t("robot.f.atX")} value={x} min={0} max={world.long} onChange={spot(k, 0)} />
                      <NumberField label={t("robot.f.atY")} value={y} min={0} max={world.wide} onChange={spot(k, 1)} />
                    </>
                  )}
                </div>
                <button type="button" className="button button-secondary" onClick={() => set({ spots: job.spots.filter((_, n) => n !== k) })}>{t("robot.remove", { name: title })}</button>
              </fieldset>
            );
          })}
          <div className="build-row"><button type="button" className="button button-secondary" disabled={job.spots.length >= MAX.spots} onClick={() => set({ spots: [...job.spots, arm ? [reach, 0.05] : [world.long / 2, world.wide / 2]] })}>{t("robot.spot.add")}</button></div>
        </>
      )}
    </>
  );
}
