"use client";

import { useState } from "react";
import { JOIN_KINDS, LIMITS, removePart, seatsFor } from "@/lib/build/clean";
import { tidy } from "@/lib/build/doc";
import { copyPart, joinBetween, madeAs, patchPart, seatOn, setJoin, sizeToFit, firstCopies } from "@/lib/build/edits";
import { evaluate } from "@/lib/build/expr";
import { nice } from "@/lib/build/format";
import { isMaterial, MATERIAL_IDS, MATERIALS } from "@/lib/build/materials";
import { bookStock, makingsOf, MIX, stockOf } from "@/lib/build/mixes";
import { canTry, triedKey } from "@/lib/build/tried";
import { LETTER_WIDTHS } from "@/lib/build/letterWidths";
import { asked, kindDef, sizeName, unwritten } from "@/lib/build/parts";
import { MM_PER, type Resolved } from "@/lib/build/resolve";
import { AXES, msg, type Design, type Copies, type Making, type Msg, type Part, type Step } from "@/lib/build/types";
import { elementStructure } from "@/lib/inside/elements";
import { elementsIn, exampleAtom, structureFor } from "@/lib/inside/structures";
import ElementCard from "../ElementCard";
import { useT } from "../LocaleProvider";
import TriedPanel from "./TriedPanel";
import Structure3D from "../Structure3D";
import { Choice, NumberField, SizeField, Tick } from "./fields";
import { INFILL, stuffIn } from "@/lib/strong/judge";
import OutlineEditor from "./OutlineEditor";
import type { Chosen, Edit } from "./StepsPanel";

interface Props {
  design: Design;
  resolved: Resolved;
  errors: Record<string, Msg>;
  chosen: Chosen;
  onChoose: (chosen: Chosen) => void;
  edit: Edit;
  say: (message: Msg) => string;
  /** mm³ by part id, from the shape builder. */
  volumes: ReadonlyMap<string, number>;
  /** The surface of each part, mm², where it is known: a print with a hollow infill is weighed with it. */
  areas?: ReadonlyMap<string, number>;
}

const patchStep = (design: Design, id: string, change: (step: Step) => Step): Design =>
  ({ ...design, parts: design.parts.map((part) => (part.steps.some((step) => step.id === id) ? { ...part, steps: part.steps.map((step) => (step.id === id ? change(step) : step)) } : part)) });
const swap = <T,>(list: T[], a: number, b: number): T[] => list.map((item, i) => (i === a ? list[b] : i === b ? list[a] : item));

export default function SizesPanel(props: Props) {
  const { design, resolved, errors, chosen, onChoose, edit, say } = props;
  const { t } = useT();
  const part = design.parts.find((item) => item.id === chosen.part);
  const step = part?.steps.find((item) => item.id === chosen.step) ?? part?.steps[0];
  if (!part) return null;
  const index = step ? part.steps.indexOf(step) : -1;
  const def = step && kindDef(step.kind);
  const nudgeFor = (value: string) => {
    const size = Math.abs(Number(value.replace(",", ".")));
    return design.unit === "in" ? (size < 0.2 ? 0.01 : 0.05) : size < 2 ? 0.1 : size < 20 ? 0.5 : 1;
  };
  const error = step && errors[step.id];
  const move = (to: number) => edit((now) => patchPart(now, part.id, { steps: swap(part.steps, index, to) }));

  return (
    <section className="panel build-sizes" aria-labelledby="build-sizes-title">
      {step && def && (
        <>
          <h2 id="build-sizes-title">{step.kind === "part" ? t("build.kind.part") : t(`build.kind.${step.kind}`)}</h2>
          {error && <p className="build-problem build-problem-box" role="alert">{say(error)}</p>}
          {index > 0 && !def.cutOnly && (
            <Choice label={t("build.step.op")} value={step.op} options={[{ value: "add", label: t("build.op.add") }, { value: "cut", label: t("build.op.cut") }]} onChange={(op) => edit((now) => patchStep(now, step.id, (old) => ({ ...old, op })))} />
          )}
          {step.kind === "text" && <Words step={step} edit={edit} />}
          {step.kind === "drawn" && (
            <OutlineEditor key={step.id} points={step.outline ?? []} smooth={step.options.line === "smooth"} spun={step.options.made === "spun"} unit={design.unit}
              onChange={(outline, tag) => edit((now) => patchStep(now, step.id, (old) => ({ ...old, outline })), tag && `${step.id}:${tag}`)}
              onReady={(id, outline) => edit((now) => patchStep(now, step.id, (old) => ({ ...old, outline, options: { ...old.options, made: id === "bowl" || id === "knob" ? "spun" : "pulled", line: "straight" } })))} />
          )}
          <div className="build-fields">
            {def.sizes.filter((size) => asked(size, step.options)).map((size) => {
              const text = step.sizes[size.key] ?? unwritten(size);
              const found = evaluate(text, resolved.names);
              // A size that is one of the named ones shows its number, and a new number goes to the name: the box and its lid grow together (U2).
              const named = design.names.find((item) => item.name === text.trim());
              const own = (value: string) => edit((now) => patchStep(now, step.id, (old) => ({ ...old, sizes: { ...old.sizes, [size.key]: value } })), `${step.id}:${size.key}`);
              return (
                <SizeField key={`${size.key}:${named?.name ?? ""}`} label={t(sizeName(step.kind, size.key))} value={named?.value ?? text} unit={design.unit} suffix={size.type === "angle" ? "°" : size.type === "count" ? "" : undefined} mm={found.value === undefined ? undefined : size.type ? found.value : found.value * MM_PER[design.unit]} problem={found.error && say(found.error)}
                  step={size.type === "count" ? 1 : size.type === "angle" ? 5 : nudgeFor(named?.value ?? text)} least={size.type ? size.min : Number((size.min / MM_PER[design.unit]).toFixed(4))}
                  shared={named && { name: named.name, alone: () => own(found.value === undefined ? named.value : tidy(found.value)) }}
                  onChange={named ? (value) => edit((now) => ({ ...now, names: now.names.map((item) => (item.name === named.name ? { ...item, value } : item)) }), `name:${named.name}`) : own} />
              );
            })}
            {def.options.map((option) => (
              <Choice key={option.key} label={t(`build.option.${option.key}`)} value={step.options[option.key]} options={option.values.map((value) => ({ value, label: t(`build.option.${option.key}.${value}`) }))}
                onChange={(value) => edit((now) => patchStep(now, step.id, (old) => (option.key === "made" ? madeAs(old, value) : { ...old, options: { ...old.options, [option.key]: value } })))} />
            ))}
          </div>
          {index > 0 && step.kind !== "part" && (
            <Placing design={design} resolved={resolved} say={say} at={step.at} turn={step.turn} onAt={(at) => edit((now) => patchStep(now, step.id, (old) => ({ ...old, at })), `${step.id}:at`)} onTurn={(turn) => edit((now) => patchStep(now, step.id, (old) => ({ ...old, turn })), `${step.id}:turn`)} open />
          )}
          {(index > 0 || step.copies) && <CopiesBox part={part} design={design} resolved={resolved} say={say} step={step} edit={edit} />}
          {part.steps.length > 1 && (
            <div className="build-row">
              <button type="button" className="button button-secondary" disabled={index === 0} onClick={() => move(index - 1)}>{t("build.step.up")}</button>
              <button type="button" className="button button-secondary" disabled={index === part.steps.length - 1} onClick={() => move(index + 1)}>{t("build.step.down")}</button>
              <button type="button" className="button button-secondary" onClick={() => edit((now) => patchStep(now, step.id, (old) => ({ ...old, hidden: !old.hidden })))}>{t(step.hidden ? "build.step.show" : "build.step.hide")}</button>
              <button type="button" className="button button-secondary" onClick={() => {
                edit((now) => patchPart(now, part.id, { steps: part.steps.filter((item) => item.id !== step.id) }));
                onChoose({ part: part.id, step: part.steps[index === 0 ? 1 : index - 1].id });
              }}>{t("build.step.delete")}</button>
            </div>
          )}
        </>
      )}
      <PartSettings key={part.id} {...props} part={part} />
    </section>
  );
}

function Words({ step, edit }: { step: Step; edit: Edit }) {
  const { t } = useT();
  const strange = [...new Set(step.text ?? "")].filter((letter) => !(letter in LETTER_WIDTHS));
  return (
    <div className="build-field build-words">
      <label htmlFor="build-words">{t("build.text.label")}</label>
      <input id="build-words" className="input" value={step.text ?? ""} maxLength={LIMITS.words} autoComplete="off" aria-invalid={strange.length ? true : undefined} aria-describedby={strange.length ? "build-words-problem" : undefined}
        onChange={(event) => edit((now) => patchStep(now, step.id, (old) => ({ ...old, text: event.target.value })), `${step.id}:text`)} />
      {strange.length > 0 && <span className="build-problem" id="build-words-problem">{t("build.text.unknown", { letters: strange.join(" ") })}</span>}
    </div>
  );
}

function CopiesBox({ design, resolved, say, part, step, edit }: Pick<Props, "design" | "resolved" | "say" | "edit"> & { part: Part; step: Step }) {
  const { t } = useT();
  const { copies } = step;
  const set = (change: Partial<Copies>, tag?: string) => edit((now) => patchStep(now, step.id, (old) => (old.copies ? { ...old, copies: { ...old.copies, ...change } } : old)), tag && `${step.id}:copies:${tag}`);
  const field = (key: "count" | "gap" | "rows" | "rowGap" | "angle") => {
    if (!copies) return null;
    const found = evaluate(copies[key], resolved.names);
    const [length, angle] = [key === "gap" || key === "rowGap", key === "angle"];
    return (
      <SizeField key={key} label={t(`build.copies.${key}`)} value={copies[key]} unit={design.unit} suffix={length ? undefined : angle ? "°" : ""} mm={found.value === undefined ? undefined : length ? found.value * MM_PER[design.unit] : found.value} problem={found.error && say(found.error)}
        step={length ? (design.unit === "in" ? 0.05 : 1) : angle ? 15 : 1} least={length ? -10_000 : angle ? -360 : 1} onChange={(value) => set({ [key]: value }, key)} />
    );
  };
  const axes = (from: readonly Copies["along"][]) => from.map((value) => ({ value, label: t(`build.option.along.${value}`) }));
  return (
    <details className="build-place" open={Boolean(copies) || undefined}>
      <summary>{t("build.copies.title")}</summary>
      <div className="build-fields">
        <Choice<Copies["way"] | ""> label={t("build.copies.way")} value={copies?.way ?? ""} options={(["", "row", "circle", "mirror"] as const).map((value) => ({ value, label: t(`build.copies.${value || "none"}`) }))}
          onChange={(way) => edit((now) => patchStep(now, step.id, (old) => { const next = { ...old }; if (way) next.copies = firstCopies(now, part.id, step.id, way); else delete next.copies; return next; }))} />
        {copies && <Choice label={t(`build.copies.along.${copies.way}`)} value={copies.along} options={axes(AXES)} onChange={(along) => set({ along, ...(copies.beside === along ? { beside: AXES.find((axis) => axis !== along)! } : {}) })} />}
        {copies && copies.way !== "mirror" && field("count")}
        {copies?.way === "row" && [field("gap"), field("rows"), copies.rows.trim() !== "1" && <Choice key="beside" label={t("build.copies.beside")} value={copies.beside} options={axes(AXES.filter((axis) => axis !== copies.along))} onChange={(beside) => set({ beside })} />, copies.rows.trim() !== "1" && field("rowGap")]}
        {copies?.way === "circle" && field("angle")}
      </div>
      {copies && copies.way !== "row" && <p className="build-hint">{t("build.copies.middle")}</p>}
    </details>
  );
}

function Placing({ design, resolved, say, at, turn, onAt, onTurn, open }: {
  design: Design;
  resolved: Resolved;
  say: (message: Msg) => string;
  at: Part["at"];
  turn: Part["turn"];
  onAt: (at: Part["at"]) => void;
  onTurn: (turn: Part["turn"]) => void;
  open?: boolean;
}) {
  const { t } = useT();
  const field = (list: Part["at"], i: number, label: string, change: (next: Part["at"]) => void, angle: boolean) => {
    const found = evaluate(list[i], resolved.names);
    return (
      <SizeField key={label} label={label} value={list[i]} unit={design.unit} mm={found.value === undefined ? undefined : angle ? found.value : found.value * MM_PER[design.unit]} problem={found.error && say(found.error)} step={angle ? 15 : design.unit === "in" ? 0.05 : 1} least={-10_000} suffix={angle ? "°" : undefined}
        onChange={(value) => change(list.map((old, j) => (j === i ? value : old)) as Part["at"])} />
    );
  };
  return (
    <details className="build-place" open={open}>
      <summary>{t("build.sizes.where")}</summary>
      <div className="build-fields">
        {AXES.map((axis, i) => field(at, i, t("build.sizes.at", { axis: t(`build.axis.${axis}`) }), onAt, false))}
        {AXES.map((axis, i) => field(turn, i, t("build.sizes.turn", { axis }), onTurn, true))}
      </div>
    </details>
  );
}

function PartSettings({ design, resolved, chosen, onChoose, edit, say, volumes, areas, part }: Props & { part: Part }) {
  const { locale, t } = useT();
  const [inside, setInside] = useState(false);
  const patch = (change: Partial<Part>, tag?: string) => edit((now) => patchPart(now, part.id, change), tag);
  const stock = stockOf(design, part);
  const book = bookStock(design, part);
  const makings = makingsOf(part.material);
  const mixes = design.mixes.filter((mix) => mix.use === "material");
  const gone = !isMaterial(part.material) && !mixes.some((mix) => MIX + mix.id === part.material);
  const seats = seatsFor(design, part);
  const seatedOn = part.seat && design.parts.find((item) => item.id === part.seat!.on);
  const others = design.parts.filter((item) => item.id !== part.id && item.id !== part.seat?.on && item.seat?.on !== part.id);
  const volume = volumes.get(part.id);
  // A print with a hollow infill weighs, and costs, its skin and the filled share of its inside: the sum the strength test uses.
  const hollow = part.making === "printed" && part.hollowInfill && areas?.get(part.id) !== undefined;
  const grams = volume !== undefined && stock?.density ? (stuffIn(part, volume, areas?.get(part.id)) / 1000) * stock.density : null;
  const choose = (material: string) => {
    const ways = makingsOf(material);
    patch({ material, making: ways.includes(part.making) ? part.making : ways[0] ?? part.making });
  };
  const facts: [string, string][] = stock ? [
    [t("build.part.strength"), say(msg("build.unit.mpa", { n: stock.grade.along }))],
    ...(stock.grade.across < stock.grade.along ? [[t("build.part.strength.across"), say(msg("build.unit.mpa", { n: stock.grade.across }))] as [string, string]] : []),
    ...(stock.longTerm !== null && stock.longTerm < 1 ? [[t("build.part.lasting"), say(msg("build.unit.mpa", { n: stock.grade.along * stock.longTerm }))] as [string, string]] : []),
    ...(stock.grade.stiffnessGPa !== null ? [[t("build.part.stiffness"), say(msg("build.unit.gpa", { n: stock.grade.stiffnessGPa }))] as [string, string]] : []),
    ...(stock.softC !== null ? [[t("build.part.soft"), say(msg("build.unit.celsius", { n: stock.softC }))] as [string, string]] : []),
  ] : [];

  return (
    <div className="build-partbox">
      <h3>{part.name}: {t("build.part.title")}</h3>
      <div className="build-field">
        <label htmlFor="build-part-name">{t("build.part.name")}</label>
        <input id="build-part-name" className="input" value={part.name} maxLength={LIMITS.name} autoComplete="off" onChange={(event) => patch({ name: event.target.value }, `${part.id}:name`)} />
      </div>
      <Choice label={t("build.part.material")} value={part.material} onChange={choose}>
        {gone && <option value={part.material}>{t("build.part.gone")}</option>}
        <optgroup label={t("build.part.materials")}>{MATERIAL_IDS.map((id) => <option key={id} value={id}>{t(`build.material.${id}`)}</option>)}</optgroup>
        {mixes.length > 0 && <optgroup label={t("build.part.mixes")}>{mixes.map((mix) => <option key={mix.id} value={MIX + mix.id}>{mix.name}</option>)}</optgroup>}
      </Choice>
      {gone && <p className="build-problem">{t("build.part.missing")}</p>}
      <div className="build-fields">
        <Choice label={t("build.colour.title")} value={part.colour ? "own" : "bare"} options={(["bare", "own"] as const).map((value) => ({ value, label: t(`build.colour.${value}`) }))} onChange={(value) => patch({ colour: value === "own" ? "#2f6fd6" : undefined })} />
        {part.colour && (
          <div className="build-field">
            <label htmlFor="build-colour">{t("build.colour.pick")}</label>
            <input id="build-colour" type="color" className="build-colour" value={part.colour} onChange={(event) => patch({ colour: event.target.value }, `${part.id}:colour`)} />
          </div>
        )}
      </div>
      {makings.length > 0 && (
        <Choice<Making> label={t("build.part.making")} value={part.making} options={makings.map((value) => ({ value, label: t(`build.making.${value}`) }))} hint={t(`build.making.${part.making}.note`)} onChange={(making) => patch({ making })} />
      )}
      {stock?.grade.swap && <p className="build-hint">{t("build.part.swapped", { name: say(stock.name) })}</p>}
      {part.making === "printed" && (
        <>
          <Choice label={t("build.part.up")} value={part.up} options={AXES.map((value) => ({ value, label: t(`build.axis.${value}`) }))} onChange={(up) => patch({ up })} />
          <Tick label={t("build.part.hollow")} checked={part.hollowInfill} onChange={(hollowInfill) => patch({ hollowInfill })} />
          {part.hollowInfill && (
            <div className="build-fields">
              <NumberField label={t("build.part.infill")} value={part.infill ?? INFILL.pct} min={0} max={100} onChange={(infill) => patch({ infill }, `${part.id}:infill`)} />
              <NumberField label={t("build.part.walls")} value={part.walls ?? INFILL.walls} min={0.1} max={100} onChange={(walls) => patch({ walls }, `${part.id}:walls`)} hint={t("build.part.walls.hint")} />
            </div>
          )}
        </>
      )}
      {stock?.family === "wood" && <Choice label={t("build.part.grain")} value={part.grain} options={AXES.map((value) => ({ value, label: t(`build.axis.${value}`) }))} onChange={(grain) => patch({ grain })} />}

      {(seats.length > 0 || part.seat) && (
        <Choice label={t("build.part.seat")} value={part.seat ? `${part.seat.end}:${part.seat.on}` : ""} onChange={(value) => edit((now) => seatOn(now, part.id, value ? { on: value.slice(value.indexOf(":") + 1), end: value.startsWith("top") ? "top" : "bottom" } : null))}>
          <option value="">{t("build.part.seat.none")}</option>
          {seats.map((item) => {
            const tube = item.steps.find((step) => !step.hidden)?.kind === "tube";
            return [
              <option key={`t${item.id}`} value={`top:${item.id}`}>{t("build.part.seat.top", { name: item.name })}</option>,
              ...(tube ? [<option key={`b${item.id}`} value={`bottom:${item.id}`}>{t("build.part.seat.bottom", { name: item.name })}</option>] : []),
            ];
          })}
        </Choice>
      )}
      {seatedOn && (
        <>
          <Choice label={t("build.part.join")} value={joinBetween(design, part.id, seatedOn.id)?.kind ?? "loose"} options={JOIN_KINDS.map((value) => ({ value, label: t(`build.join.${value}`) }))} onChange={(kind) => edit((now) => setJoin(now, seatedOn.id, part.id, kind))} />
          <button type="button" className="button button-secondary" onClick={() => edit((now) => sizeToFit(now, part.id))}>{t("build.part.match")}</button>
        </>
      )}

      <dl className="build-facts">
        <div><dt>{t("build.part.weight")}</dt><dd>{grams !== null ? say(grams >= 1000 ? msg("build.unit.kg", { n: grams / 1000 }) : msg("build.unit.g", { n: grams })) : stock && stock.density === null ? t("build.part.weight.unknown") : "…"}{grams !== null && hollow ? ` ${t("build.part.weight.hollow", { percent: part.infill ?? INFILL.pct })}` : ""}</dd></div>
        <div><dt>{t("build.part.volume")}</dt><dd>{volume === undefined ? "…" : say(msg("build.unit.cm3", { n: volume / 1000 }))}</dd></div>
        {grams !== null && stock?.costPerKg ? <div><dt>{t("build.part.cost")}</dt><dd>{t("build.unit.usd", { n: nice((grams / 1000) * stock.costPerKg, locale) })}</dd></div> : null}
      </dl>
      <button type="button" className="button button-secondary" aria-expanded={inside} onClick={() => setInside(!inside)}>{t(inside ? "build.part.inside.close" : "build.part.inside")}</button>
      {inside && stock && (
        <div className="build-inside">
          <Atoms key={part.material} material={part.material} name={say(stock.name)} />
          <dl className="build-facts">{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
          {(stock.longTermGuess || stock.grade.acrossGuess) && <p className="build-hint">{t(stock.grade.acrossGuess && part.making === "printed" ? "build.note.layerGuess" : "build.note.lastingGuess")}</p>}
          {stock.grade.sources.length > 0 && <p className="build-hint">{t("build.part.sources")}: {stock.grade.sources.map((url, i) => <a key={url} href={url} target="_blank" rel="noreferrer">{t("build.part.source", { n: i + 1 })}</a>)}</p>}
        </div>
      )}

      {book && canTry(book) && <TriedPanel key={triedKey(part)} design={design} part={part} book={book} edit={edit} say={say} />}

      {!part.seat && <Placing design={design} resolved={resolved} say={say} at={part.at} turn={part.turn} onAt={(at) => patch({ at }, `${part.id}:at`)} onTurn={(turn) => patch({ turn }, `${part.id}:turn`)} />}
      {others.length > 0 && (
        <details className="build-place">
          <summary>{t("build.part.join")}</summary>
          {others.map((item) => <Choice key={item.id} label={t("build.part.joins", { name: item.name })} value={joinBetween(design, part.id, item.id)?.kind ?? "loose"} options={JOIN_KINDS.map((value) => ({ value, label: t(`build.join.${value}`) }))} onChange={(kind) => edit((now) => setJoin(now, part.id, item.id, kind))} />)}
        </details>
      )}
      <div className="build-row">
        <button type="button" className="button button-secondary" onClick={() => patch({ hidden: !part.hidden })}>{t(part.hidden ? "build.part.show" : "build.part.hide")}</button>
        <button type="button" className="button button-secondary" disabled={design.parts.length >= LIMITS.parts} onClick={() => {
          const made = copyPart(design, part.id, t("build.part.copied", { name: part.name }).slice(0, LIMITS.name));
          if (!made) return;
          edit(() => made.design);
          onChoose({ part: made.part.id, step: made.part.steps[0]?.id ?? "" });
        }}>{t("build.part.copy")}</button>
        <button type="button" className="button button-secondary" onClick={() => {
          edit((now) => removePart(now, part.id));
          const next = design.parts.find((item) => item.id !== part.id);
          onChoose({ part: next?.id ?? "", step: next?.steps[0]?.id ?? chosen.step });
        }}>{t("build.part.delete")}</button>
      </div>
    </div>
  );
}

function Atoms({ material, name }: { material: string; name: string }) {
  const { t } = useT();
  const [atom, setAtom] = useState<number | null>(null);
  if (!isMaterial(material)) return <p>{t("build.inside.mix")}</p>;
  const { atoms } = MATERIALS[material];
  const structure = atoms.startsWith("el:") ? elementStructure(atoms.slice(3)) : structureFor(atoms);
  if (!structure) return null;
  const at = atom ?? exampleAtom(structure, elementsIn(structure)[0].el);
  return (
    <>
      <p>{t(`build.inside.${material}`)}</p>
      <Structure3D structure={structure} label={name} selected={at} onSelect={setAtom} />
      <ElementCard symbol={structure.atoms[at].el} structure={structure} atomIndex={at} heading="h3" />
    </>
  );
}
