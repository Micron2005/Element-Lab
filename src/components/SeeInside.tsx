"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { Experiment, RunResult } from "@/lib/bench/types";
import { insideFor, predictChange, type InsideItem, type InsideView, type Prediction } from "@/lib/inside";
import { atomicNumber, elementFacts } from "@/lib/inside/elements";
import type { Leveled } from "@/lib/inside/lessons";
import { elementsIn, exampleAtom, type StructureKind } from "@/lib/inside/structures";
import { ASSISTANT_ENABLED } from "@/lib/features";
import type { MessageKey } from "@/lib/i18n";
import ElementCard from "./ElementCard";
import { useT } from "./LocaleProvider";
import Structure3D from "./Structure3D";
import "./inside.css";

const KIND_KEYS: Partial<Record<StructureKind, MessageKey>> = {
  chain: "inside.kind.chain",
  piece: "inside.kind.piece",
  crystal: "inside.kind.crystal",
  ions: "inside.kind.ions",
};

export default function SeeInside({
  experiment,
  result,
  onTry,
}: {
  experiment: Experiment;
  result: RunResult;
  onTry: (experiment: Experiment) => void;
}) {
  const router = useRouter();
  const { locale, t } = useT();
  const built = useMemo((): { view: InsideView; prediction?: Prediction } | null => {
    try {
      const view = insideFor(experiment, result, locale);
      return { view, prediction: predictChange(experiment, result, view, locale) };
    } catch (error) {
      console.error(error);
      return null;
    }
  }, [experiment, result, locale]);

  if (!built) return <p className="inside-tag-row"><strong>{t("inside.tag.bug")}</strong> {t("inside.bug")}</p>;
  const { view, prediction } = built;

  function askAssistant() {
    const reactions = view.happened.map(({ name, what }) => `${name}: ${what.standard}`);
    localStorage.setItem("elementlab.assistant.handoff", JSON.stringify({
      title: t("inside.ask.title", { product: view.title }),
      context: [view.title, ...reactions, ...view.items.map(({ name }) => name)].join("\n"),
      prompt: t("inside.ask.prompt", { product: view.title.toLowerCase() }),
      at: Date.now(),
    }));
    router.push("/assistant");
  }

  const why = view.happened.length ? view.happened.map(({ lessonId, name, why: text }) => ({ key: lessonId, name, text })) : [];

  return (
    <div className="inside" aria-live="off">
      <section aria-labelledby="inside-what">
        <h4 id="inside-what">{t("inside.what")}</h4>
        {view.dangerous && <p className="inside-danger">{t("inside.danger")}</p>}
        {view.happened.map(({ lessonId, name, partial, reasons, what }) => (
          <div key={lessonId} className="inside-lesson">
            <h5>{name}</h5>
            <Explained text={what} />
            {partial && <p className="inside-note">{t("inside.partial")} {reasons.join("; ")}</p>}
          </div>
        ))}
        {!view.happened.length && <p>{t(result.frozen ? "inside.frozen" : "inside.noReaction")}</p>}
      </section>

      {view.items.length > 0 && <Molecules items={view.items} />}

      <section aria-labelledby="inside-why">
        <h4 id="inside-why">{t("inside.why")}</h4>
        {why.map(({ key, name, text }) => (
          <div key={key} className="inside-lesson">
            {why.length > 1 && <h5>{name}</h5>}
            <Explained text={text} />
          </div>
        ))}
        {!why.length && <Explained text={view.fallback} />}
      </section>

      {(view.blocked.length > 0 || result.notModelled.length > 0 || view.unknown.length > 0) && (
        <section aria-labelledby="inside-not">
          <h4 id="inside-not">{t("inside.not")}</h4>
          <ul className="inside-reasons">
            {view.blocked.map(({ name, reasons }) => (
              <li key={name}><strong>{t("inside.tag.mix")}</strong> {t("inside.blocked", { name })} {reasons.join("; ")}</li>
            ))}
            {result.notModelled.map((line) => <li key={line}><strong>{t("inside.tag.app")}</strong> {line}</li>)}
            {view.unknown.map((name) => <li key={name}><strong>{t("inside.tag.app")}</strong> {t("inside.unknown", { name })}</li>)}
          </ul>
        </section>
      )}

      {prediction && <TryThis prediction={prediction} onTry={onTry} />}

      {ASSISTANT_ENABLED && (
        <button type="button" className="button button-secondary inside-ask" onClick={askAssistant}>{t("inside.ask")}</button>
      )}
    </div>
  );
}

function Explained({ text }: { text: Leveled }) {
  const { t } = useT();
  return (
    <>
      <p>{text.simple}</p>
      <details className="inside-deeper">
        <summary>{t("inside.goDeeper")}</summary>
        <p>{text.standard}</p>
        <p>{text.deeper}</p>
      </details>
    </>
  );
}

function Molecules({ items }: { items: InsideItem[] }) {
  const { locale, t } = useT();
  const [key, setKey] = useState(items[0].key);
  const item = items.find((candidate) => candidate.key === key) ?? items[0];
  const elements = elementsIn(item.structure);
  const [atom, setAtom] = useState<number | null>(null);
  const selected = atom !== null && atom < item.structure.atoms.length ? atom : exampleAtom(item.structure, elements[0].el);
  const symbol = item.structure.atoms[selected].el;
  const kind = KIND_KEYS[item.structure.kind];

  return (
    <>
      <section aria-labelledby="inside-molecules">
        <h4 id="inside-molecules">{t("inside.molecules")}</h4>
        <div className="inside-chips" role="group" aria-label={t("inside.molecules")}>
          {items.map((candidate) => (
            <button
              key={candidate.key}
              type="button"
              aria-pressed={candidate.key === item.key}
              onClick={() => {
                setKey(candidate.key);
                setAtom(null);
              }}
            >
              {candidate.name}{candidate.isNew && <em>{t("inside.new")}</em>}
            </button>
          ))}
        </div>
        <div className="inside-viewer">
          <Structure3D key={item.key} structure={item.structure} label={item.name} selected={selected} onSelect={setAtom} />
          <div>
            <h5>{item.name}</h5>
            <p>{item.look}</p>
            {kind && <p className="inside-note">{t(kind)}</p>}
            {item.structure.atoms.some(({ open }) => open) && <p className="inside-note">{t("inside.legend.open")}</p>}
            {item.structure.bonds.some(({ contact }) => contact) && <p className="inside-note">{t("inside.legend.contact")}</p>}
          </div>
        </div>
      </section>
      <section aria-labelledby="inside-atoms">
        <h4 id="inside-atoms">{t("inside.atoms")}</h4>
        <p className="inside-note">{t("inside.atoms.hint")}</p>
        <div className="inside-chips" role="group" aria-label={t("inside.atoms")}>
          {elements.map(({ el, count }) => (
            <button key={el} type="button" aria-pressed={el === symbol} onClick={() => setAtom(exampleAtom(item.structure, el))}>
              {elementFacts(atomicNumber(el) as number, locale).name} ×{count}
            </button>
          ))}
        </div>
        <ElementCard symbol={symbol} structure={item.structure} atomIndex={selected} />
      </section>
    </>
  );
}

function TryThis({ prediction, onTry }: { prediction: Prediction; onTry: (experiment: Experiment) => void }) {
  const { locale, t } = useT();
  const [guess, setGuess] = useState<boolean | null>(null);
  const { before, after, different, still, reasons } = prediction;
  const strength = (value: number) =>
    `${value.toLocaleString(locale === "es" ? "es" : "en-US", { maximumFractionDigits: value < 10 ? 1 : 0 })} MPa`;

  return (
    <section aria-labelledby="inside-try">
      <h4 id="inside-try">{t("inside.try")}</h4>
      <p>{prediction.text} {t("inside.try.question", { product: before.label.toLowerCase() })}</p>
      <div className="inside-chips" role="group" aria-label={t("inside.try.guess")}>
        <button type="button" aria-pressed={guess === false} onClick={() => setGuess(false)}>{t("inside.try.same")}</button>
        <button type="button" aria-pressed={guess === true} onClick={() => setGuess(true)}>{t("inside.try.different")}</button>
      </div>
      <div role="status">
        {guess !== null && (
          <div className="inside-answer">
            <p><strong>{t(guess === different ? "inside.try.right" : "inside.try.wrong")}</strong></p>
            <p>
              {t("inside.try.before")} {before.label}, {strength(before.tensileMPa)}<br />
              {t("inside.try.after")} {after.label}, {strength(after.tensileMPa)}
            </p>
            {reasons.length > 0 && <p>{t("inside.try.because")} {reasons.join("; ")}</p>}
            {!different && still.length > 0 && <p>{t("inside.try.still")} {still.join(", ")}</p>}
            <p className="inside-note">{t("inside.try.model")}</p>
          </div>
        )}
      </div>
      {guess !== null && (
        <button type="button" className="button button-secondary" onClick={() => onTry(prediction.experiment)}>{t("inside.try.load")}</button>
      )}
    </section>
  );
}
