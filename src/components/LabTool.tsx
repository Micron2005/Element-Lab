"use client";

import Link from "next/link";
import { ASSISTANT_ENABLED } from "@/lib/features";
import { useEffect, useMemo, useRef, useState } from "react";
import { analyze, cureLabel, fmtTime, hazardWord, LAB_TIMES, labBenchLink, labConditionsLine, labMinutes, labTimeLabel, PRESETS, waterLabel, type LabMinutes, type Part } from "@/lib/formula";
import { INGREDIENTS, localizeIngredient, type Ingredient, type Role } from "@/lib/ingredients";
import { strandForLoad } from "@/lib/physics";
import { PageIntro, Panel } from "./shared";
import ShareButton from "./ShareButton";
import ShareNotice from "./ShareNotice";
import { decodeShare, readShareHash } from "@/lib/share";
import { shareUrl } from "@/lib/share";
import { formulaReport } from "@/lib/labReport";
import NumberBox from "./NumberBox";
import LabReportButton from "./LabReportButton";
import { PageTabs } from "./Workspace";
import { useT } from "./LocaleProvider";
import { keep, readKept, type Kept } from "@/lib/keep";
import { undoTo } from "@/lib/undo";
import { FORMULAS_KEY } from "@/lib/mine";
import { useArrival } from "./useArrival";
import { dropSaved, saveAs, stillFits, type SavedFormula, type SavedUndo } from "@/lib/bench/labSaved";
import { fixed, plain, tr, type MessageKey, type MessageVars } from "@/lib/i18n";
import { benchConfidenceLine } from "@/lib/bench/displayLabels";

type LabMessage = { key: MessageKey; vars?: MessageVars };
const STORAGE_CURRENT = "elementlab.current";
const STORAGE_SAVED = FORMULAS_KEY;
const roles: Role[] = ["polymer", "crosslinker", "adhesive", "plasticizer", "solvent", "filler"];
const ROLE_KEYS: Record<Role, MessageKey> = {
  polymer: "lab.role.polymer",
  crosslinker: "lab.role.crosslinker",
  adhesive: "lab.role.adhesive",
  plasticizer: "lab.role.plasticizer",
  solvent: "lab.role.solvent",
  filler: "lab.role.filler",
};

function safeParts(value: unknown): Part[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is Part =>
    Boolean(item) &&
    typeof item === "object" &&
    typeof (item as Part).id === "string" &&
    INGREDIENTS.some((ingredient) => ingredient.id === (item as Part).id) &&
    Number.isFinite((item as Part).pct),
  ).map((part) => ({ id: part.id, pct: Math.min(100, Math.max(0, part.pct)) }));
}

/** A formula out of a file, how long its strand is left, and the names of what in it this app does not know or cannot read. */
function readFormula(raw: unknown): { parts: Part[]; minutes: LabMinutes; dropped: string[] } {
  const list = Array.isArray(raw) ? raw : (raw as { parts?: unknown } | null)?.parts;
  const dropped: string[] = [];
  const parts = new Map<string, number>();
  for (const item of Array.isArray(list) ? list : []) {
    const { id, pct } = (item ?? {}) as { id?: unknown; pct?: unknown };
    const share = typeof pct === "string" && pct.trim() ? Number(pct.replace(",", ".")) : pct;
    if (typeof id === "string" && INGREDIENTS.some((ingredient) => ingredient.id === id) && typeof share === "number" && Number.isFinite(share) && share >= 0 && share <= 100) parts.set(id, Math.min(100, (parts.get(id) ?? 0) + share));
    else dropped.push(typeof id === "string" && id ? id.slice(0, 40) : "?");
  }
  // A file from before there was a choice has no time in it: that is the hour.
  return { parts: [...parts].map(([id, pct]) => ({ id, pct })), minutes: labMinutes((raw as { minutes?: unknown } | null)?.minutes), dropped };
}

/** The mix as a link or a file carries it. The hour is not written down, so such a link is the same as one made before there was a choice. */
const withTime = (minutes: LabMinutes): { minutes?: LabMinutes } => (minutes === LAB_TIMES[0] ? {} : { minutes });

function safeSaved(value: unknown): SavedFormula[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): SavedFormula[] => {
    const parts = item && typeof item === "object" && typeof (item as SavedFormula).name === "string" ? safeParts((item as SavedFormula).parts) : null;
    return parts ? [{ name: (item as SavedFormula).name, parts, ...withTime(labMinutes((item as SavedFormula).minutes)) }] : [];
  });
}

export default function LabTool() {
  const { locale, t } = useT();
  const [parts, setParts] = useState<Part[]>(PRESETS[0].parts);
  /** How long the strand is left: the hour, unless the person or an example says otherwise. */
  const [minutes, setMinutes] = useState<LabMinutes>(LAB_TIMES[0]);
  const [ready, setReady] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState("");
  const [addId, setAddId] = useState("");
  const [kept, setKept] = useState<Kept>("saved");
  const [saveName, setSaveName] = useState("");
  const [saved, setSaved] = useState<SavedFormula[]>([]);
  const [selectedSave, setSelectedSave] = useState("");
  const [message, setMessage] = useState<LabMessage | null>(null);
  const [shareNotice, setShareNotice] = useState<{ invalid: boolean; dropped: string[] } | null>(null);
  /** The mix that a click just replaced. */
  const [before, setBefore] = useState<{ mix: { parts: Part[]; selectedPreset: string; minutes: LabMinutes } } | null>(null);
  /** The saved formulas as they were before one was written over or deleted. It has its own line and its own words, apart from every other message. */
  const [undoKept, setUndoKept] = useState<SavedUndo | null>(null);
  // It is only offered for the list it was made for: once that changes again, here or in another tab, it is gone.
  const savedUndo = stillFits(undoKept, saved);
  const [shareUndo, setShareUndo] = useState<{ parts: Part[]; selectedPreset: string; minutes: LabMinutes } | null>(null);
  const [loadInputs, setLoadInputs] = useState({ massKg: 70, strands: 1, dynamicFactor: 2, safetyFactor: 3 });
  // Every number below is the Bench's answer for this mix at the Lab's conditions, with the strand left as long as chosen.
  const result = useMemo(() => analyze(parts, locale, minutes), [parts, locale, minutes]);
  const benchLink = useMemo(() => labBenchLink(parts, minutes), [parts, minutes]);
  const total = parts.reduce((sum, part) => sum + part.pct, 0);

  // The page stays here behind the others. What is on it is only read once, or a full device would put something old in its place.
  const readOnce = useRef(false);
  const unsaved = useRef(false);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      if (readOnce.current) {
        if (!unsaved.current) setSaved(safeSaved(readKept(STORAGE_SAVED).value));
        return;
      }
      readOnce.current = true;
      // Each is read on its own: when one is damaged the other is still there.
      const current = readKept(STORAGE_CURRENT);
      const restored = safeParts((current.value as { parts?: unknown } | null | undefined)?.parts ?? current.value);
      if (restored) {
        setParts(restored);
        setMinutes(labMinutes((current.value as { minutes?: unknown } | null | undefined)?.minutes));
      }
      const stored = readKept(STORAGE_SAVED);
      setSaved(safeSaved(stored.value));
      if (current.damaged || stored.damaged) setMessage({ key: "lab.ui.error.restore" });
      setReady(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const how = keep(STORAGE_CURRENT, { parts, minutes });
    queueMicrotask(() => setKept(how));
  }, [parts, minutes, ready]);

  // Another tab may have saved something too.
  useEffect(() => {
    const other = (event: StorageEvent) => { if (event.key === STORAGE_SAVED && !unsaved.current) setSaved(safeSaved(readKept(STORAGE_SAVED).value)); };
    window.addEventListener("storage", other);
    return () => window.removeEventListener("storage", other);
  }, []);
  function changeSaved(make: (now: SavedFormula[]) => SavedFormula[]): boolean {
    const next = make(saved);
    setSaved(next);
    const how = keep(STORAGE_SAVED, next);
    unsaved.current = how !== "saved";
    setKept(how);
    return how === "saved";
  }

  useEffect(() => {
    if (!ready) return;

    const openShare = () => {
      const encoded = readShareHash(window.location.hash);
      if (encoded === null) return;

      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
      const decoded = decodeShare(encoded);
      if (!decoded || decoded.payload.kind !== "formula") {
        setShareUndo(null);
        setShareNotice({ invalid: true, dropped: [] });
        return;
      }

      if (parts.length > 0) {
        setShareUndo({
          parts: parts.map((part) => ({ ...part })),
          selectedPreset,
          minutes,
        });
      } else {
        setShareUndo(null);
      }
      setParts(decoded.payload.parts);
      setMinutes(labMinutes(decoded.payload.minutes));
      setSelectedPreset("");
      setBefore(null);
      setMessage(null);
      setShareNotice({ invalid: false, dropped: decoded.dropped });
    };

    openShare();
    window.addEventListener("hashchange", openShare);
    return () => window.removeEventListener("hashchange", openShare);
  }, [ready, parts, selectedPreset, minutes]);

  /** What is typed makes it an own formula, and the undo of an earlier click would throw it away. */
  const edit = (change: (current: Part[]) => Part[]) => {
    setParts(change);
    setSelectedPreset("");
    setBefore(null);
  };
  const changePart = (index: number, pct: number) => {
    edit((current) => current.map((part, i) => i === index ? { ...part, pct: Math.min(100, Math.max(0, pct)) } : part));
  };
  const addIngredient = () => {
    if (!addId || parts.some((part) => part.id === addId)) return;
    edit((current) => [...current, { id: addId, pct: 1 }]);
    setAddId("");
  };
  /** Another waiting time makes it an own formula, as a typed amount does. */
  const changeMinutes = (next: LabMinutes) => {
    setMinutes(next);
    setSelectedPreset("");
    setBefore(null);
  };
  const swapMix = (next: Part[], preset: string, nextMinutes: LabMinutes) => {
    const mix = undoTo(before?.mix ?? null, parts.length ? { parts, selectedPreset, minutes } : null, { parts: next, selectedPreset: preset, minutes: nextMinutes }, (a, b) => JSON.stringify(a.parts) === JSON.stringify(b.parts) && a.minutes === b.minutes);
    // The undo of a saved formula is another matter, kept apart, and stays.
    setBefore(mix ? { mix } : null);
    setParts(next.map((part) => ({ ...part })));
    setMinutes(nextMinutes);
    setSelectedPreset(preset);
  };
  /** The mix and the saved formulas are each put back by their own button, and one leaves the other alone. */
  const undoMix = () => {
    if (!before?.mix) return;
    setParts(before.mix.parts);
    setMinutes(before.mix.minutes);
    setSelectedPreset(before.mix.selectedPreset);
    setBefore(null);
  };
  const undoSaved = () => {
    if (!savedUndo) return;
    const old = savedUndo.was;
    changeSaved(() => old);
    setUndoKept(null);
  };
  const saveFormula = () => {
    const name = saveName.trim();
    if (!name) {
      setMessage({ key: "lab.ui.error.nameRequired" });
      return;
    }
    const { next, undo } = saveAs(saved, name, parts, minutes);
    const done = changeSaved(() => next);
    setUndoKept(undo);
    setSelectedSave(name);
    setSaveName("");
    // Where another formula was written over, the line with "Undo" says so.
    setMessage(done && !undo ? { key: "lab.ui.message.saved", vars: { name } } : null);
  };
  const downloadFormula = () => {
    const blob = new Blob([JSON.stringify({ name: tr("en", "lab.ui.exportName"), parts, ...withTime(minutes) }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "science-lab-formula.json";
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const importFormula = async (file?: File) => {
    if (!file) return;
    try {
      const { parts: nextParts, minutes: nextMinutes, dropped } = readFormula(JSON.parse(await file.text()));
      if (!nextParts.length) throw new Error("invalid_parts");
      swapMix(nextParts, "", nextMinutes);
      setMessage(dropped.length ? { key: "lab.ui.message.importedPart", vars: { names: dropped.join(", ") } } : { key: "lab.ui.message.imported" });
    } catch {
      setMessage({ key: "lab.ui.error.invalidJson" });
    }
  };
  const loadFormula = () => {
    const formula = saved.find((item) => item.name === selectedSave);
    if (formula) {
      swapMix(formula.parts, "", labMinutes(formula.minutes));
      setMessage({ key: "lab.ui.message.loaded", vars: { name: formula.name } });
    }
  };
  useArrival(({ open }) => {
    if (!open) return;
    const formula = safeSaved(readKept(STORAGE_SAVED).value).find((item) => item.name === open);
    if (!formula) return setMessage({ key: "mine.gone" });
    // After the page put back the formula that was on it.
    window.setTimeout(() => {
      swapMix(formula.parts, "", labMinutes(formula.minutes));
      setSelectedSave(formula.name);
      setMessage({ key: "lab.ui.message.loaded", vars: { name: formula.name } });
    }, 0);
  });
  const deleteFormula = () => {
    const { next, undo } = dropSaved(saved, selectedSave);
    changeSaved(() => next);
    setUndoKept(undo);
    setSelectedSave("");
    // The line with "Undo" names what was deleted.
    setMessage(undo ? null : { key: "lab.ui.message.deleted" });
  };
  // What is not a solid holds no load at all.
  const strengthMPa = result.solid ? result.tensileMPa : 0;
  const load = strandForLoad({ ...loadInputs, tensileMPa: strengthMPa });
  // The same digits as the Bench shows.
  const few = (value: number) => (value >= 100 ? fixed(value, 0, locale) : value >= 1 || value === 0 ? fixed(value, 1, locale) : plain(Number(value.toPrecision(2)), locale));
  const ifSolid = (value: string, unit: string) => (result.solid ? <>{value} <span className="metric-label">{unit}</span></> : <span className="metric-label">{t("bench.notSolid")}</span>);
  // What the chosen preset is, shown only while the mix is still that preset.
  const chosenPreset = selectedPreset === "" ? undefined : PRESETS[Number(selectedPreset)];
  // The description is true at the example's own waiting time, so it goes with that time only.
  const presetAbout = chosenPreset && chosenPreset.minutes === minutes && JSON.stringify(chosenPreset.parts.map(({ id, pct }) => [id, pct])) === JSON.stringify(parts.map(({ id, pct }) => [id, pct])) ? chosenPreset.aboutKey : undefined;
  const sortedChecks = [...result.checks].sort((a, b) => ({ bad: 0, warn: 1, good: 2 }[a.level] - { bad: 0, warn: 1, good: 2 }[b.level]));

  function undoSharedFormula() {
    if (!shareUndo) return;
    setParts(shareUndo.parts.map((part) => ({ ...part })));
    setMinutes(shareUndo.minutes);
    setSelectedPreset(shareUndo.selectedPreset);
    setShareUndo(null);
    setShareNotice(null);
  }

  return (
    <>
      {shareNotice && (
        <ShareNotice
          invalid={shareNotice.invalid}
          dropped={shareNotice.dropped}
          onUndo={shareUndo ? undoSharedFormula : undefined}
          onDismiss={() => {
            setShareNotice(null);
            setShareUndo(null);
          }}
        />
      )}
      <PageIntro title={t("meta.lab")} description={t("lab.ui.intro")} />
      <div className="lab-layout">
        <div className="stack">
          <Panel title={t("lab.buildMix")} subtitle={t("lab.adjustPercentages")}>
            <div className="preset-row">
              <div><label className="field-label" htmlFor="preset-select">{t("lab.ui.startPreset")}</label><select id="preset-select" className="select" value={selectedPreset} onChange={(event) => {
                // "Custom formula" is the first line and keeps the mix as it is.
                const preset = event.target.value === "" ? undefined : PRESETS[Number(event.target.value)];
                // Each example brings the waiting time that suits it.
                if (preset) swapMix(preset.parts, event.target.value, preset.minutes);
                else setSelectedPreset("");
              }}><option value="">{t("lab.ui.customFormula")}</option>{PRESETS.map((preset, index) => <option value={index} key={preset.name}>{t(preset.nameKey)}</option>)}</select></div>
              <button className="button button-secondary button-small" type="button" onClick={() => edit((current) => current.map((part) => ({ ...part, pct: total ? part.pct * 100 / total : 0 })))}>{t("lab.ui.normalize")}</button>
              <label className="button button-secondary button-small build-upload"><input type="file" accept="application/json,.json" onChange={(event) => { void importFormula(event.target.files?.[0]); event.target.value = ""; }} />{t("lab.ui.import")}</label>
            </div>
            {presetAbout && <p className="small muted">{t(presetAbout)}</p>}
            {before?.mix && <p className="small muted" role="status">{t("lab.ui.replaced")} <button className="button button-secondary button-small" type="button" onClick={undoMix}>{t("share.undo")}</button></p>}
            {parts.length === 0 && <p className="small muted">{t("lab.emptyMix")}</p>}
            {parts.map((part, index) => {
              const ingredient = INGREDIENTS.find((item) => item.id === part.id) as Ingredient;
              const ingredientName = localizeIngredient(ingredient, locale).name;
              return (
                <div className="ingredient-row" key={`${part.id}-${index}`}>
                  <div className="ingredient-head"><span className="ingredient-name">{ingredientName}</span><span className="badge badge-neutral">{t(ROLE_KEYS[ingredient.role])}</span></div>
                  <div className="ingredient-control">
                    <label className="field-label" htmlFor={`amount-${index}`}><NumberBox id={`amount-${index}`} className="input" aria-label={tr(locale, "lab.ui.ingredientPercent", { name: ingredientName })} min={0} max={100} step="any" value={part.pct} onChange={(pct) => changePart(index, pct)} /></label>
                    <input aria-label={tr(locale, "lab.ui.ingredientSlider", { name: ingredientName })} type="range" min="0" max="100" step="0.5" value={part.pct} onChange={(event) => changePart(index, Number(event.target.value))} />
                    <button className="icon-button" type="button" aria-label={tr(locale, "lab.ui.removeIngredient", { name: ingredientName })} onClick={() => edit((current) => current.filter((_, i) => i !== index))}>×</button>
                  </div>
                  <details><summary>{t("bench.ingredient.details")}</summary><p><strong>{t("bench.ingredient.bonding")}</strong> {localizeIngredient(ingredient, locale).bonding}</p><p><strong>{t("bench.ingredient.notes")}</strong> {localizeIngredient(ingredient, locale).notes}</p></details>
                </div>
              );
            })}
            <div className="totals-row"><span className={`total-value ${Math.abs(total - 100) > 0.01 ? "warn" : "good"}`}>{t("lab.ui.total")} {fixed(total, 1, locale)}%</span><span className="small muted">{t("lab.analysisNormalizes")}</span></div>
            <div className="button-row" style={{ marginTop: 13 }}>
              <select className="select" aria-label={t("lab.ui.addIngredient")} value={addId} onChange={(event) => setAddId(event.target.value)} style={{ flex: 1, minWidth: 180 }}>
                <option value="">{t("lab.addIngredient")}</option>
                {roles.map((role) => <optgroup label={t(ROLE_KEYS[role])} key={role}>{INGREDIENTS.filter((item) => item.role === role && !parts.some((part) => part.id === item.id)).map((item) => <option value={item.id} key={item.id}>{localizeIngredient(item, locale).name}</option>)}</optgroup>)}
              </select>
              <button className="button button-primary" type="button" onClick={addIngredient} disabled={!addId}>{t("lab.ui.addIngredient")}</button>
              <ShareButton
                build={() => ({
                  v: 1,
                  kind: "formula",
                  parts: parts.map((part) => ({ ...part })),
                  ...withTime(minutes),
                })}
                label={t("lab.ui.share")}
              />
              <LabReportButton
                build={(extra) => {
                  const url = shareUrl(
                    window.location.origin,
                    `${window.location.pathname}${window.location.search}`,
                    { v: 1, kind: "formula", parts: parts.map((part) => ({ ...part })), ...withTime(minutes) },
                  );
                  return formulaReport(parts, result, { ...extra, shareUrl: url ?? undefined }, locale);
                }}
              />
            </div>
          </Panel>
          <Panel title={t("lab.ui.save")} subtitle={t("lab.autosave")}>
            <div className="save-grid">
              <div><label className="field-label" htmlFor="save-name">{t("lab.ui.nameFormula")}</label><input className="input" id="save-name" value={saveName} onChange={(event) => setSaveName(event.target.value)} placeholder={t("lab.ui.namePlaceholder")} /></div>
              <div><label className="field-label" htmlFor="saved-formula">{t("lab.ui.savedFormulas")}</label><select className="select" id="saved-formula" value={selectedSave} onChange={(event) => setSelectedSave(event.target.value)}><option value="">{t("lab.ui.chooseSaved")}</option>{saved.map((item) => <option value={item.name} key={item.name}>{item.name}</option>)}</select></div>
              <button className="button button-primary" type="button" onClick={saveFormula}>{t("lab.ui.saveButton")}</button>
            </div>
            <div className="button-row" style={{ marginTop: 10 }}>
              <button className="button button-secondary button-small" type="button" onClick={loadFormula} disabled={!selectedSave}>{t("lab.ui.loadButton")}</button>
              <button className="button button-danger button-small" type="button" onClick={deleteFormula} disabled={!selectedSave}>{t("lab.ui.deleteButton")}</button>
              <button className="button button-secondary button-small" type="button" onClick={downloadFormula}>{t("lab.ui.download")}</button>
            </div>
            {kept !== "saved" && <p className="small bad" role="alert">{t(`keep.${kept}`)}</p>}
            {savedUndo && <p className="small muted" role="status">{t(`lab.undo.${savedUndo.what}`, { name: savedUndo.name })} <button className="button button-secondary button-small" type="button" onClick={undoSaved}>{t("share.undo")}</button></p>}
            {message && <p className="small muted" role="status">{tr(locale, message.key, message.vars)}</p>}
          </Panel>
        </div>
        {total <= 0 ? <div className="stack"><Panel title={t("lab.ui.liveEstimate")}><p className="small muted">{t("lab.emptyMix")}</p></Panel></div> : <PageTabs tabs={[
          { id: "estimate", label: t("work.tab.result"), body: (
          <Panel title={t("lab.ui.liveEstimate")} subtitle={t("lab.ui.roughModel")}>
            <div>
              <label className="field-label" htmlFor="lab-wait">{t("lab.ui.waitLabel")}</label>
              <select id="lab-wait" className="select" aria-describedby="lab-conditions" value={minutes} onChange={(event) => changeMinutes(labMinutes(Number(event.target.value)))}>
                {LAB_TIMES.map((choice) => <option value={choice} key={choice}>{labTimeLabel(choice, locale)}</option>)}
              </select>
            </div>
            <p className="small muted" id="lab-conditions">{labConditionsLine(minutes, locale)}</p>
            {benchLink
              ? <p><Link href={benchLink} className="button button-secondary button-small">{t("lab.ui.testOnBench")}</Link></p>
              : <p className="small muted">{t("lab.ui.testOnBenchLong", { forming: t("bench.model.compare.forming.extrudeAir") })}</p>}
            <p className="small"><strong>{result.productLabel}.</strong> {result.summary}</p>
            <p className="small muted">{benchConfidenceLine(result.confidence, Math.round(result.confidence * 100), locale)}</p>
            <div className="metric-grid">
              <div className="metric-card"><span className="metric-label">{t("lab.ui.strength")}</span><p className="metric-value">{ifSolid(few(result.tensileMPa), "MPa")}</p></div>
              <div className="metric-card"><span className="metric-label">{t("lab.ui.stretch")}</span><p className="metric-value">{ifSolid(fixed(result.elongationPct, 0, locale), "%")}</p></div>
              <div className="metric-card"><span className="metric-label">{t("lab.ui.toughness")}</span><p className="metric-value">{ifSolid(plain(Number(result.toughnessMJm3.toPrecision(2)), locale), "MJ/m³")}</p></div>
              <div className="metric-card"><span className="metric-label">{t("lab.ui.setTime")}</span><p className="metric-value">{result.cureSeconds > 0 ? fmtTime(result.cureSeconds, locale) : <span className="metric-label">{t(result.nothingToSet ? "bench.model.nothingToSet.short" : "bench.notSet")}</span>}</p></div>
            </div>
            {result.solid
              ? <div className="stickiness"><span className="metric-label">{t("lab.ui.stickiness")}</span><div className="stick-bar" role="meter" aria-label={t("lab.ui.stickiness")} aria-valuemin={0} aria-valuemax={10} aria-valuenow={result.tack}><span style={{ width: `${Math.max(0, Math.min(100, result.tack * 10))}%` }} /></div><strong className="small">{fixed(result.tack, 1, locale)}/10</strong></div>
              : <div className="stickiness"><span className="metric-label">{t("lab.ui.stickiness")}</span><strong className="small">{t("bench.notSolid")}</strong></div>}
            <div className="divider" />
            <p className="section-label">{t("lab.ui.howItSets")}</p>
            <ul className="plain-list">{result.cure.length ? result.cure.map((mechanism) => <li key={mechanism}><span className="check-icon good">↗</span>{cureLabel(mechanism, locale)}</li>) : <li>{cureLabel("none", locale)}</li>}</ul>
            <div className="info-grid">
              <div className="info-item"><span className="metric-label">{t("lab.ui.toxicityMixing")}</span><strong className={result.wetToxicity >= 2 ? "bad" : result.wetToxicity === 1 ? "warn" : "good"}>{hazardWord(result.wetToxicity, locale)}</strong></div>
              <div className="info-item"><span className="metric-label">{t("lab.ui.toxicityCured")}</span><strong className={result.curedToxicity >= 2 ? "bad" : result.curedToxicity === 1 ? "warn" : "good"}>{hazardWord(result.curedToxicity, locale)}</strong></div>
              <div className="info-item"><span className="metric-label">{t("lab.ui.skinContact")}</span><strong>{hazardWord(result.skin, locale)}</strong></div>
              <div className="info-item"><span className="metric-label">{t("lab.ui.edible")}</span><strong>{result.edibleUnknown ? t("bench.edible.unknown") : result.edible ? t("report.yes") : t("report.no")}</strong></div>
              <div className="info-item"><span className="metric-label">{t("lab.ui.water")}</span><strong>{waterLabel(result.water, locale)} · {result.dissolveTime}</strong></div>
              <div className="info-item"><span className="metric-label">{t("lab.ui.breakdown")}</span><strong>{result.biodegradable ? t("report.biodegradable") : t("lab.ui.notBiodegradable")}</strong></div>
              <div className="info-item"><span className="metric-label">{t("lab.ui.costEstimate")}</span><strong>{t(result.costBasis === "piece" ? "bench.model.cost.piece" : "bench.model.cost.mix", { cost: fixed(result.costPerKg, 2, locale) })}</strong></div>
              <div className="info-item"><span className="metric-label">{t("lab.ui.solids")}</span><strong>{fixed(result.solidsPct, 1, locale)}%</strong></div>
            </div>
          </Panel>
          ) },
          { id: "checks", label: t("report.checks"), body: <div className="stack">
          <Panel title={t("lab.ui.strengthContext")} subtitle={t("lab.ui.strengthContextNote")}>
            {[[t("lab.ui.yourMix"), Math.round(strengthMPa)], [t("lab.ui.humanHair"), 200], [t("lab.ui.nylonFiber"), 900], [t("lab.ui.steelWire"), 1000], [t("lab.ui.spiderSilk"), 1100], ["Kevlar", 3600]].map(([name, value], index) => (
              <div className="strength-row" key={name}><span>{name}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${Math.min(100, Number(value) / 36)}%`, opacity: index === 0 ? 1 : 0.45 }} /></div><span>{value} MPa</span></div>
            ))}
          </Panel>
          <Panel title={t("report.checks")}>
            {sortedChecks.length ? <ul className="check-list">{sortedChecks.map((check, index) => <li key={`${check.text}-${index}`}><span className={`check-icon ${check.level}`}>{check.level === "bad" ? "×" : check.level === "warn" ? "!" : "✓"}</span>{check.text}</li>)}</ul> : <p className="small good">{t("lab.ui.noIssues")}</p>}
          </Panel>
          <Panel title={t("bench.notModelled")}>
            {result.notModelled.length > 0
              ? <ul className="plain-list">{result.notModelled.map((item) => <li key={item}><span className="check-icon warn">?</span>{item}</li>)}</ul>
              : <p className="small muted">{t("bench.noUnmodelled")}</p>}
            <p className="small muted">{t("bench.confidenceNote")}</p>
          </Panel>
          <Panel title={t("lab.ui.whereHow")}>
            <ul className="plain-list">{result.environment.map((line, index) => <li key={index}><span className="check-icon good">›</span>{line}</li>)}</ul>
          </Panel>
          </div> },
          { id: "load", label: t("lab.ui.loadEstimate"), body: (
          <Panel title={t("lab.ui.loadEstimate")} subtitle={t("lab.ui.loadCaveat")}>
            <div className="load-inputs">
              {([
                [t("lab.ui.bodyMass"), "massKg", "kg", 1, 300],
                [t("lab.ui.strands"), "strands", "count", 1, 100],
                [t("lab.ui.dynamicFactor"), "dynamicFactor", "×", 1, 10],
                [t("lab.ui.safetyFactor"), "safetyFactor", "×", 1, 10],
              ] as const).map(([label, key, unit, min, max]) => <div key={key}><label className="field-label" htmlFor={`load-${key}`}>{label} ({unit === "count" ? t("lab.ui.count") : unit})</label><NumberBox className="input" id={`load-${key}`} min={min} max={max} step={key === "strands" ? 1 : 0.1} value={loadInputs[key]} onChange={(value) => setLoadInputs((current) => ({ ...current, [key]: value }))} /></div>)}
            </div>
            <div className="load-output"><span className="metric-label">{t("lab.ui.requiredDiameter")}</span><strong>{Number.isFinite(load.diameterMm) ? fixed(load.diameterMm, 2, locale) : "∞"} mm</strong><p className="small muted">{t("lab.ui.diameterCompare")}</p></div>
            {ASSISTANT_ENABLED && <Link href="/assistant" className="button button-primary" style={{ marginTop: 13, width: "100%" }}>{t("lab.ui.askAssistant")}</Link>}
          </Panel>
          ) },
        ]} />}
      </div>
    </>
  );
}
