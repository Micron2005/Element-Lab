"use client";

import { useEffect, useMemo, useState } from "react";
import { FLOW_LIMITS, LINK_KINDS, MAX_LINKS, newLink, SOURCE_KINDS, SOURCE_LIMITS, SPEC_CHOICES, SPEC_LIMITS, WORK_LIMITS } from "@/lib/machine/doc";
import { choiceOf, keysOf, labelOf, SOURCE_FIELDS, SOURCE_HINTS, WORK_FIELDS } from "@/lib/machine/labels";
import { ENDS } from "@/lib/machine/links";
import { BEARING, BEARING_IDS, HITS, HOSE, STOCK_IDS } from "@/lib/machine/stock";
import { nameOf, turnsOf } from "@/lib/machine/train";
import type { BearingId, Flow, HoseId, Link, LinkKind, Machine, Source, Work } from "@/lib/machine/types";
import { FAMILIES, FAMILY_NAMES, fromItem } from "@/lib/motion/bought";
import { emptyDesign, fitJob } from "@/lib/motion/doc";
import { makeSay } from "@/lib/motion/format";
import { LIBRARY } from "@/lib/motion/library";
import { motions } from "@/lib/motion/store";
import type { Design } from "@/lib/motion/types";
import { deviceShelf, type Listed } from "@/lib/shelf";
import { Choice, NumberField, Tick } from "../build/fields";
import { useT } from "../LocaleProvider";
import type { Edit } from "./MachineDesk";

const TURNING = FAMILY_NAMES.filter((family) => FAMILIES[family].acts === "turn");
const HITS_IDS = Object.keys(HITS) as Work["hits"][];

function Group({ id, title, open, onOpen, tools, children }: { id: string; title: string; open: string; onOpen: (id: string) => void; tools?: React.ReactNode; children: React.ReactNode }) {
  const shown = open === id;
  return (
    <section className="panel motion-group" id={`machine-${id}`}>
      <h2><button type="button" aria-expanded={shown} aria-controls={`machine-${id}-in`} onClick={() => onOpen(shown ? "" : id)}><span>{title}</span><span aria-hidden="true">{shown ? "−" : "+"}</span></button></h2>
      {shown && <div id={`machine-${id}-in`} className="motion-inside">{children}{tools}</div>}
    </section>
  );
}

export default function Panels({ machine, edit, open, onOpen, motor, onMotor }: { machine: Machine; edit: Edit; open: string; onOpen: (id: string) => void; motor: "" | "busy" | "bad"; onMotor: (design: Design) => void }) {
  return <div className="build-side">{machine.kind === "flows" ? <FlowPanels flow={machine.flow} edit={edit} open={open} onOpen={onOpen} /> : <MovePanels machine={machine} edit={edit} open={open} onOpen={onOpen} motor={motor} onMotor={onMotor} />}</div>;
}

function MovePanels({ machine, edit, open, onOpen, motor, onMotor }: Parameters<typeof Panels>[0]) {
  const { locale, t } = useT();
  const say = useMemo(() => makeSay(t, locale === "es" ? "es" : "en-US"), [t, locale]);
  const { source, links, work } = machine;
  const group = { open, onOpen };
  const setSource = (patch: Partial<Source>, tag = "") => edit((now) => ({ ...now, source: { ...now.source, ...patch } }), tag);
  const setWork = (patch: Partial<Work>, tag = "") => edit((now) => ({ ...now, work: { ...now.work, ...patch } }), tag);
  const setLink = (id: string, patch: object, tag = "") => edit((now) => ({ ...now, links: now.links.map((link) => (link.id === id ? ({ ...link, ...patch } as Link) : link)) }), tag && id + tag);
  const last = links[links.length - 1];
  const turning = last ? ENDS[last.kind][1] === "turns" : turnsOf(source);
  const fits = LINK_KINDS.filter((kind) => (ENDS[kind][0] === "turns") === turning);
  function add(kind: LinkKind) {
    const link = newLink(kind);
    // A part that turns round into straight can only drive work that goes straight.
    edit((now) => ({ ...now, links: [...now.links, link], work: ENDS[kind][1] === "straight" && now.work.kind === "turn" ? { ...now.work, kind: "push" } : now.work }));
    onOpen(link.id);
  }
  function move(k: number, by: number) {
    edit((now) => { const next = [...now.links]; [next[k], next[k + by]] = [next[k + by], next[k]]; return { ...now, links: next }; });
  }
  return (
    <>
      <Group id="source" title={t("machine.group.source")} {...group}>
        <Choice label={t("machine.source.kind")} value={source.kind} options={SOURCE_KINDS.map((kind) => ({ value: kind, label: t(`machine.source.${kind}.long`) }))} onChange={(kind) => setSource({ kind })} />
        {source.kind === "motor" && <MotorPicker source={source} state={motor} onPick={onMotor} />}
        {SOURCE_FIELDS[source.kind].length > 0 && <div className="build-fields">{SOURCE_FIELDS[source.kind].map((key) => <NumberField key={key} label={t(`machine.s.${key}`)} hint={SOURCE_HINTS.has(key) ? t(`machine.s.${key}.hint`) : undefined} value={source[key]} min={SOURCE_LIMITS[key][0]} max={SOURCE_LIMITS[key][1]} onChange={(value) => setSource({ [key]: value }, key)} />)}</div>}
      </Group>
      {links.map((link, k) => {
        const name = say(nameOf(machine, k));
        return (
          <Group key={link.id} id={link.id} title={name} {...group} tools={(
            <div className="build-row">
              <button type="button" className="button button-secondary" aria-label={t("machine.up", { name })} disabled={k === 0} onClick={() => move(k, -1)}><span aria-hidden="true">↑</span></button>
              <button type="button" className="button button-secondary" aria-label={t("machine.down", { name })} disabled={k === links.length - 1} onClick={() => move(k, 1)}><span aria-hidden="true">↓</span></button>
              <button type="button" className="button button-secondary" onClick={() => { edit((now) => ({ ...now, links: now.links.filter((item) => item.id !== link.id) })); onOpen("add"); }}>{t("machine.remove", { name })}</button>
            </div>
          )}>
            <p>{t(`machine.link.${link.kind}.how`)}</p>
            <LinkFields link={link} set={(patch, tag) => setLink(link.id, patch, tag)} />
          </Group>
        );
      })}
      <Group id="add" title={t("machine.group.add")} {...group}>
        {links.length >= MAX_LINKS ? <p>{t("machine.group.full")}</p> : (
          <>
            <p>{t("machine.group.add.copy")}</p>
            <div className="build-row machine-add">{fits.map((kind) => <button key={kind} type="button" className="button button-secondary" onClick={() => add(kind)}>{t(`machine.link.${kind}`)}</button>)}</div>
          </>
        )}
      </Group>
      <Group id="work" title={t("machine.group.work")} {...group}>
        <Choice label={t("machine.work.kind")} value={work.kind} options={(["turn", "push", "lift"] as const).map((kind) => ({ value: kind, label: t(`machine.work.${kind}`) }))} onChange={(kind) => setWork({ kind })} />
        <div className="build-fields">
          {[...WORK_FIELDS[work.kind], "minutes" as const, "hours" as const].map((key) => <NumberField key={key} label={t(`machine.w.${key}`)} hint={key === "torque" ? t("machine.w.torque.hint") : undefined} value={work[key]} min={WORK_LIMITS[key][0]} max={WORK_LIMITS[key][1]} onChange={(value) => setWork({ [key]: value }, key)} />)}
          <Choice label={t("machine.w.hits")} value={work.hits} options={HITS_IDS.map((value) => ({ value, label: t(`machine.hits.${value}`) }))} onChange={(hits) => setWork({ hits })} />
        </div>
      </Group>
    </>
  );
}

function LinkFields({ link, set }: { link: Link; set: (patch: object, tag?: string) => void }) {
  const { t } = useT();
  const limits = SPEC_LIMITS[link.kind] as Record<string, [number, number]>;
  const choices = SPEC_CHOICES[link.kind] as Record<string, readonly string[]>;
  const values = link as unknown as Record<string, number | string | boolean>;
  const bearing = (id: BearingId) => (id === "none" || id === "plain" ? t(`machine.bearing.${id}`) : t("machine.bearing.ball", { id, bore: BEARING[id].bore }));
  return (
    <div className="build-fields">
      {keysOf(link).map((key) => {
        const { label, hint } = labelOf(link.kind, key);
        const value = values[key];
        if (typeof value === "boolean") return <Tick key={key} label={t(label)} checked={value} onChange={(next) => set({ [key]: next })} />;
        if (typeof value === "string") return <Choice key={key} label={t(label)} value={value} options={(key === "bearing" ? BEARING_IDS : choices[key]).map((id) => ({ value: id, label: key === "bearing" ? bearing(id as BearingId) : t(choiceOf(link.kind, key, id)) }))} onChange={(next) => set({ [key]: next })} />;
        const whole = ["z1", "z2", "starts", "lines"].includes(key);
        return <NumberField key={key} label={t(label)} hint={hint && t(hint)} value={value} min={limits[key][0]} max={limits[key][1]} onChange={(next) => set({ [key]: whole ? Math.round(next) : next }, key)} />;
      })}
    </div>
  );
}

function MotorPicker({ source, state, onPick }: { source: Source; state: "" | "busy" | "bad"; onPick: (design: Design) => void }) {
  const { t } = useT();
  const [mine, setMine] = useState<Listed[]>([]);
  // Read each time this comes into sight: a motor may have been made since.
  useEffect(() => {
    let here = true;
    queueMicrotask(() => { if (here) try { setMine(motions.list(deviceShelf())); } catch { /* Storage is blocked, so there are none. */ } });
    return () => { here = false; };
  }, []);
  function pick(value: string) {
    if (value.startsWith("mine:")) {
      const found = motions.load(deviceShelf(), value.slice(5));
      if (found) onPick(found);
      return;
    }
    const item = LIBRARY.find((one) => one.id === value);
    if (item) onPick(fitJob({ ...emptyDesign(item.name.slice(0, 80), "bought"), bought: fromItem(item) }));
  }
  return (
    <>
      <Choice label={t("machine.source.pick")} value="" onChange={pick}>
        <option value="">{t("machine.source.pick.none")}</option>
        {mine.length > 0 && <optgroup label={t("machine.source.pick.mine")}>{mine.map((item) => <option key={item.id} value={`mine:${item.id}`}>{item.name}</option>)}</optgroup>}
        {TURNING.map((family) => <optgroup key={family} label={`${t("machine.source.pick.library")}: ${t(`motion.family.${family}`)}`}>{LIBRARY.filter((item) => item.family === family).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>)}
      </Choice>
      <div role="status">
        {state === "busy" && <p className="build-hint">{t("machine.source.pick.busy")}</p>}
        {state === "bad" && <p className="build-problem">{t("machine.source.pick.bad")}</p>}
        {state !== "busy" && source.motor && <p className="build-hint">{t("machine.source.pick.now", { name: source.motor.name })}</p>}
      </div>
    </>
  );
}

type FlowKey = keyof typeof FLOW_LIMITS;
const FLUIDS = ["water", "alcohol", "oil", "glycerine"] as const;
const SOURCE_SIZES: Record<Flow["source"], FlowKey[]> = { tank: ["liquid", "gas", "bar"], pump: ["most", "lpm", "liquid"], syringe: ["bore", "push", "stroke"], height: ["height", "liquid"] };
const END_SIZES: Record<Flow["end"], FlowKey[]> = { nozzle: ["nozzle", "straight"], cylinder: ["ram", "load", "way"], open: [] };

function FlowPanels({ flow, edit, open, onOpen }: { flow: Flow; edit: Edit; open: string; onOpen: (id: string) => void }) {
  const { t } = useT();
  const group = { open, onOpen };
  const set = (patch: Partial<Flow>, tag = "") => edit((now) => ({ ...now, flow: { ...now.flow, ...patch } }), tag);
  const size = (key: FlowKey, label: string = key, hint?: string) => <NumberField key={key} label={t(`machine.flow.f.${label}`)} hint={hint && t(`machine.flow.f.${hint}`)} value={flow[key]} min={FLOW_LIMITS[key][0]} max={FLOW_LIMITS[key][1]} onChange={(value) => set({ [key]: key === "bends" ? Math.round(value) : value }, key)} />;
  return (
    <>
      <Group id="source" title={t("machine.flow.group.source")} {...group}>
        <Choice label={t("machine.flow.source")} value={flow.source} options={(["tank", "pump", "syringe", "height"] as const).map((value) => ({ value, label: t(`machine.flow.source.${value}`) }))} onChange={(source) => set({ source })} />
        <p>{t(`machine.flow.source.${flow.source}.how`)}</p>
        <div className="build-fields">
          {SOURCE_SIZES[flow.source].map((key) => size(key, key, key === "bar" ? "bar.hint" : undefined))}
          {flow.source === "tank" && (
            <>
              <Tick label={t("machine.flow.f.steady")} checked={flow.steady} onChange={(steady) => set({ steady })} />
              {size("inner")}
              {size("wall")}
              <Choice label={t("machine.f.of")} value={flow.of} options={STOCK_IDS.map((value) => ({ value, label: t(`machine.stock.${value}`) }))} onChange={(of) => set({ of })} />
            </>
          )}
        </div>
      </Group>
      <Group id="fluid" title={t("machine.flow.group.fluid")} {...group}>
        <Choice label={t("machine.flow.fluid")} value={flow.fluid} hint={t("machine.flow.fluid.hint")} options={[...(flow.mix ? [{ value: "mix", label: t("machine.flow.mix", { name: flow.mix.name }) }] : []), ...FLUIDS.map((id) => ({ value: `plain:${id}`, label: t(`build.fluid.${id}`) }))]} onChange={(fluid) => set({ fluid })} />
      </Group>
      <Group id="line" title={t("machine.flow.group.line")} {...group}>
        <div className="build-fields">
          {size("hole")}
          {size("long")}
          {size("bends")}
          {size("hoseWall")}
          <Choice label={t("machine.flow.f.hose")} value={flow.hose} options={(Object.keys(HOSE) as HoseId[]).map((value) => ({ value, label: t(`machine.hose.${value}`) }))} onChange={(hose) => set({ hose })} />
          {size("valve", "valve", "valve.hint")}
        </div>
      </Group>
      <Group id="end" title={t("machine.flow.group.end")} {...group}>
        <Choice label={t("machine.flow.f.end")} value={flow.end} options={(["nozzle", "cylinder", "open"] as const).map((value) => ({ value, label: t(`machine.flow.end.${value}`) }))} onChange={(end) => set({ end })} />
        {END_SIZES[flow.end].length > 0 && <div className="build-fields">{END_SIZES[flow.end].map((key) => size(key))}</div>}
      </Group>
      <Group id="work" title={t("machine.flow.group.want")} {...group}>
        <div className="build-fields">
          {flow.end === "nozzle" && size("reach", "reach", "any")}
          {size("seconds", flow.end === "cylinder" ? "secondsOut" : "seconds", "any")}
        </div>
      </Group>
    </>
  );
}
