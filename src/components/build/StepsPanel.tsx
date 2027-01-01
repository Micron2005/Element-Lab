"use client";

import { useState } from "react";
import { LIMITS } from "@/lib/build/clean";
import { addStep } from "@/lib/build/edits";
import { NAME_PATTERN } from "@/lib/build/expr";
import { FINE_KINDS, kindDef, STARTER_KINDS } from "@/lib/build/parts";
import { MM_PER, uses, type Resolved } from "@/lib/build/resolve";
import type { Design, Msg, StepKind } from "@/lib/build/types";
import { useT } from "../LocaleProvider";
import { reveal } from "../Workspace";
import { Choice, SizeField } from "./fields";

export type Edit = (change: (design: Design) => Design, tag?: string) => void;
export interface Chosen {
  part: string;
  step: string;
}

export default function StepsPanel({ design, resolved, errors, chosen, onChoose, edit, say }: {
  design: Design;
  resolved: Resolved;
  /** Every step that cannot be built, by step id. */
  errors: Record<string, Msg>;
  chosen: Chosen;
  onChoose: (chosen: Chosen) => void;
  edit: Edit;
  say: (message: Msg) => string;
}) {
  const { t } = useT();
  const [adding, setAdding] = useState(false);
  const [shape, setShape] = useState<string>("bar");
  const [op, setOp] = useState<"add" | "cut">("add");
  const part = design.parts.find((item) => item.id === chosen.part);
  const byId = new Map(design.parts.map((item) => [item.id, item]));
  const others = part ? design.parts.filter((item) => item.id !== part.id && !uses(byId, item.id, part.id, new Set())) : [];
  const cutOnly = !shape.startsWith("part:") && kindDef(shape as StepKind).cutOnly;
  const full = (part?.steps.length ?? 0) >= LIMITS.steps;

  // The sizes of what was picked or added stand above this list (U10).
  const show = (what: Chosen) => { onChoose(what); reveal("build-sizes-title"); };
  const add = (kind: StepKind, how: "add" | "cut", other = "") => {
    if (!part) return;
    const made = addStep(design, part.id, kind, how, other);
    edit(() => made.design);
    show({ part: part.id, step: made.step });
    setAdding(false);
  };

  return (
    <section className="panel build-steps" aria-labelledby="build-steps-title">
      <h2 id="build-steps-title">{t("build.steps.title")}</h2>
      <ul className="build-parts">
        {design.parts.map((item) => (
          <li key={item.id} className={item.id === chosen.part ? "is-chosen" : undefined}>
            <button type="button" className="build-part" aria-pressed={item.id === chosen.part} onClick={() => show({ part: item.id, step: item.steps[0]?.id ?? "" })}>
              <span>{item.name}</span>
              {item.hidden && <em>{t("build.steps.hidden")}</em>}
              {(resolved.byId.get(item.id)?.placeError || item.steps.some((step) => errors[step.id])) && <em className="is-bad">{t("build.steps.problem")}</em>}
            </button>
            {item.id === chosen.part && (
              <ol>
                {item.steps.map((step, index) => (
                  <li key={step.id}>
                    <button type="button" className="build-step" aria-pressed={step.id === chosen.step} onClick={() => show({ part: item.id, step: step.id })}>
                      <span>{index + 1}. {step.kind === "part" ? byId.get(step.options.part)?.name ?? t("build.kind.part") : t(`build.kind.${step.kind}`)}</span>
                      <em className={errors[step.id] ? "is-bad" : undefined}>{errors[step.id] ? t("build.steps.problem") : step.hidden ? t("build.steps.hidden") : index === 0 ? t("build.steps.base") : t(step.op === "cut" ? "build.steps.cuts" : "build.steps.adds")}</em>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ul>
      {part && (
        <div className="build-row">
          <button type="button" className="button button-secondary" disabled={full} onClick={() => add("hole", "cut")}>{t("build.steps.addHole")}</button>
          <button type="button" className="button button-secondary" disabled={full} aria-expanded={adding} onClick={() => setAdding(!adding)}>{t("build.steps.addShape")}</button>
        </div>
      )}
      {part && adding && (
        <div className="build-adding">
          <Choice label={t("build.steps.shape")} value={shape} onChange={setShape}>
            <optgroup label={t("build.kinds.plain")}>{STARTER_KINDS.filter((kind) => !FINE_KINDS.includes(kind)).map((kind) => <option key={kind} value={kind}>{t(`build.kind.${kind}`)}</option>)}</optgroup>
            <optgroup label={t("build.kinds.fine")}>{FINE_KINDS.map((kind) => <option key={kind} value={kind}>{t(`build.kind.${kind}`)}</option>)}</optgroup>
            {others.map((item) => <option key={item.id} value={`part:${item.id}`}>{t("build.steps.fromPart", { name: item.name })}</option>)}
          </Choice>
          {!cutOnly && <Choice label={t("build.step.op")} value={op} onChange={setOp} options={[{ value: "add", label: t("build.steps.join") }, { value: "cut", label: t("build.steps.cut") }]} />}
          <button type="button" className="button button-primary" onClick={() => (shape.startsWith("part:") ? add("part", op, shape.slice(5)) : add(shape as StepKind, cutOnly ? "cut" : op))}>{t(op === "cut" || cutOnly ? "build.steps.cut" : "build.steps.join")}</button>
        </div>
      )}
      <Names design={design} resolved={resolved} edit={edit} say={say} />
    </section>
  );
}

function Names({ design, resolved, edit, say }: { design: Design; resolved: Resolved; edit: Edit; say: (message: Msg) => string }) {
  const { t } = useT();
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  return (
    <details className="build-names" open={design.names.length > 0 || undefined}>
      <summary>{t("build.names.title")}</summary>
      <p className="build-hint">{t("build.names.copy")}</p>
      {design.names.map((item, index) => {
        const found = resolved.names.get(item.name);
        return (
          <div className="build-named" key={item.name}>
            <SizeField label={item.name} value={item.value} unit={design.unit} mm={found?.value === undefined ? undefined : found.value * MM_PER[design.unit]} problem={found?.error && say(found.error)} step={design.unit === "in" ? 0.05 : 0.5} least={0}
              onChange={(value) => edit((now) => ({ ...now, names: now.names.map((other, at) => (at === index ? { ...other, value } : other)) }), `name:${item.name}`)} />
            <button type="button" className="build-nudge" aria-label={t("build.names.delete", { name: item.name })} onClick={() => edit((now) => ({ ...now, names: now.names.filter((_, at) => at !== index) }))}><span aria-hidden="true">×</span></button>
          </div>
        );
      })}
      <form className="build-newname" onSubmit={(event) => {
        event.preventDefault();
        const called = name.trim();
        if (!NAME_PATTERN.test(called)) return setProblem(t("build.names.bad"));
        if (design.names.some((item) => item.name === called)) return setProblem(t("build.names.taken"));
        setProblem("");
        setName("");
        edit((now) => ({ ...now, names: [...now.names, { name: called, value: now.unit === "in" ? "1" : "10" }] }));
      }}>
        <div className="build-field">
          <label htmlFor="build-newname">{t("build.names.name")}</label>
          <input id="build-newname" className="input" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={24} value={name} aria-invalid={problem ? true : undefined} aria-describedby={problem ? "build-newname-problem" : undefined} onChange={(event) => setName(event.target.value)} />
          {problem && <span className="build-problem" id="build-newname-problem">{problem}</span>}
        </div>
        <button type="submit" className="button button-secondary" disabled={design.names.length >= LIMITS.names}>{t("build.names.add")}</button>
      </form>
    </details>
  );
}
