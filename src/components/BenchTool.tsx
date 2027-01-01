"use client";

import { Suspense, useCallback, useEffect, useMemo, useState, useRef } from "react";
import { fmtTime, hazardWord, waterLabel } from "@/lib/formula";
import { DEFAULT_CONDITIONS, effectivePH, hasWater, MAX_CURE_MINUTES, VACUUM_BELOW_KPA, VACUUM_KPA, waterBoilingPointC } from "@/lib/bench/conditions";
import { longTime } from "@/lib/bench/time";
import { canBeBath } from "@/lib/bench/bath";
import { compareRuns, formatPct, isNotSolid, sameValues } from "@/lib/bench/compare";
import { CUSTOM_PREFIX, CUSTOM_STORAGE, newCustomId, parseStoredCustom } from "@/lib/bench/custom";
import { keep, readKept, type Kept } from "@/lib/keep";
import { undoTo } from "@/lib/undo";
import {
  allBenchIngredients,
  searchableBenchIngredients,
  benchById,
  benchIngredientFormulaLabel,
  localizeBenchIngredient,
  missingFrom,
  usedIn,
} from "@/lib/bench/library";
import {
  BENCH_EVENT_STATUS_LABEL_KEYS,
  BENCH_FILTER_LABEL_KEYS,
  BENCH_FILTER_OPTIONS,
  BENCH_PRODUCT_LABEL_KEYS,
  BENCH_WATER_LABEL_KEYS,
  benchBooleanLabel,
  edibleLabel,
  noSetKey,
  benchCategoryLabel,
  benchConfidenceLine,
  type IngredientFilter,
} from "@/lib/bench/displayLabels";
import { findBestMixesAsync, notUsable } from "@/lib/bench/optimize";
import { benchPresets, localizeBenchPreset } from "@/lib/bench/presets";
import { localizeReaction, localizeReactionEvent, REACTIONS } from "@/lib/bench/reactions";
import { bathHazard, simulate } from "@/lib/bench/simulate";
import { fixed, plain, tr, trText, type Locale, type MessageKey } from "@/lib/i18n";
import { buildMixScene } from "@/lib/bench/scene";
import CustomIngredientForm from "./CustomIngredientForm";
import MixViewer from "./MixViewer";
import NumberBox from "./NumberBox";
import RangeNumberField from "./RangeNumberField";
import BenchTests from "./BenchTests";
import SeeInside from "./SeeInside";
import UseInBuild from "./build/UseInBuild";
import { TOO_MANY, useCustomIngredients } from "./useCustomIngredients";
import ShareButton from "./ShareButton";
import ShareNotice from "./ShareNotice";
import LabReportButton from "./LabReportButton";
import { benchReport, type TestSummary } from "@/lib/labReport";
import {
  cleanExperiment,
  decodeShare,
  isBenchTestId,
  readShareHash,
  shareUrl,
  type BenchTestId,
} from "@/lib/share";
import type {
  BenchIngredient,
  Candidate,
  Category,
  Conditions,
  Experiment,
  Goal,
  Part,
  RunResult,
} from "@/lib/bench/types";
import "./bench.css";
import QuestBanner from "./QuestBanner";
import { PageIntro } from "./shared";
import { Term } from "./Term";
import { NOTEBOOK_KEY } from "@/lib/mine";
import { everyday, EVERYDAY_NOTES, plainWords } from "@/lib/bench/everyday";
import { useArrival } from "./useArrival";
import Workspace, { reveal } from "./Workspace";
import { useT } from "./LocaleProvider";

interface NotebookEntry {
  id: string;
  name: string;
  createdAt: string;
  experiment: Experiment;
  result: RunResult;
  /** Its own ingredients as they were then. Older runs did not keep them. */
  own?: BenchIngredient[];
  /** The language its words are in. */
  locale?: Locale;
}

interface BenchShareUndo {
  experiment: Experiment;
  selectedPreset: string;
  result: RunResult | null;
  lastRunExperiment: Experiment | null;
  testId: string | null;
}

const CURRENT_KEY = "elementlab.bench.current";
const MAX_RUNS = 50;
/** Older or damaged runs are left out one by one, so that the others stay. */
function safeNotebook(raw: unknown): NotebookEntry[] {
  if (!Array.isArray(raw)) return [];
  const text = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);
  const list = (value: unknown): boolean => Array.isArray(value) && value.every((item) => typeof item === "object" && item !== null);
  return raw.flatMap((item): NotebookEntry[] => {
    const { experiment, result } = (item ?? {}) as Partial<NotebookEntry>;
    if (!experiment || !Array.isArray(experiment.parts) || typeof experiment.conditions !== "object" || !result || typeof result !== "object") return [];
    if (!(result.product in BENCH_PRODUCT_LABEL_KEYS) || !list(result.events) || !list(result.warnings) || !Array.isArray(result.notModelled)) return [];
    if ([result.tensileMPa, result.elongationPct, result.tack, result.toughnessMJm3, result.costPerKg, result.confidence].some((n) => typeof n !== "number")) return [];
    const parts = experiment.parts.filter((part) => part && typeof part.id === "string" && Number.isFinite(part.pct));
    return [{ ...(item as NotebookEntry), id: text(item.id, makeNotebookId()), name: text(item.name, "?"), createdAt: text(item.createdAt, ""), own: item.own === undefined ? undefined : parseStoredCustom(item.own), experiment: { parts, conditions: { ...DEFAULT_CONDITIONS, ...experiment.conditions } } }];
  }).slice(0, MAX_RUNS);
}
/** The words of a result belong to one language. In the other it is worked out again, unless something it was made of is gone. */
function inLanguage(experiment: Experiment, result: RunResult, was: Locale | undefined, locale: Locale): RunResult {
  if ((was ?? (result.productLabel === tr(locale, BENCH_PRODUCT_LABEL_KEYS[result.product]) ? locale : undefined)) === locale) return result;
  return missingFrom(experiment).length ? result : simulate(experiment, locale);
}
/** The same for a run in the notebook. When an own ingredient got other values since, working it out again would give another run. */
function entryResult({ experiment, result, own, locale: was }: NotebookEntry, locale: Locale): RunResult {
  const changed = own?.some((item) => benchById[item.id] && !sameValues(item, benchById[item.id]));
  return changed ? result : inLanguage(experiment, result, was, locale);
}
const sameMix = (a: { experiment: Experiment }, b: { experiment: Experiment }) => JSON.stringify(a.experiment) === JSON.stringify(b.experiment);
function cloneExperiment(experiment: Experiment): Experiment {
  return {
    parts: experiment.parts.map((part) => ({ ...part })),
    conditions: { ...experiment.conditions },
  };
}

function ingredientMatchesFilter(
  ingredient: BenchIngredient,
  filter: IngredientFilter,
): boolean {
  if (filter === "All") return true;
  if (filter === "Mine") return ingredient.id.startsWith(CUSTOM_PREFIX);
  const { category } = ingredient;
  if (filter === "Elements") return category === "element" || category === "filler";
  const map: Record<Exclude<IngredientFilter, "All" | "Elements" | "Mine">, Category> = {
    Salts: "salt",
    Proteins: "protein",
    Enzymes: "enzyme",
    Polymers: "polymer",
    Solvents: "solvent",
    "Acids/Bases": "acid-base",
    Additives: "additive",
  };
  return category === map[filter];
}

function normalizeMix(parts: Part[]): Part[] {
  const total = parts.reduce((sum, part) => sum + Math.max(0, part.pct), 0);
  if (!parts.length || total <= 0) return parts;
  const normalized = parts.map((part) => ({
    ...part,
    pct: Math.round((Math.max(0, part.pct) / total) * 10000) / 100,
  }));
  const remainder =
    100 -
    normalized
      .slice(0, -1)
      .reduce((sum, part) => sum + part.pct, 0);
  normalized[normalized.length - 1].pct = Math.round(remainder * 100) / 100;
  return normalized;
}

function hazardLabel(value: number, locale: "en" | "es"): string {
  return hazardWord(value as 0 | 1 | 2 | 3, locale);
}

function showTime(seconds: number, locale: "en" | "es" = "en"): string {
  return seconds > 0 ? fmtTime(seconds, locale) : tr(locale, "bench.notSet");
}

/** The set time of a run. A piece that was solid from the start (a gum) has nothing to set, and is told so, as on the Lab. */
function showSet(result: Pick<RunResult, "setSeconds" | "nothingToSet" | "frozen">, locale: "en" | "es" = "en"): string {
  // A frozen mix is not one that fails to set either: nothing sets until it thaws.
  return result.frozen || result.nothingToSet ? tr(locale, noSetKey(result, "bench.notSet")) : showTime(result.setSeconds, locale);
}

/** Quick choices for the cure time, in minutes: an hour, a day, four days, and the longest there is. */
const CURE_CHOICES = [60, 1440, 5760, MAX_CURE_MINUTES];

function formatMPa(value: number, locale: Locale): string {
  return value >= 100 ? Math.round(value).toString() : value >= 1 || value === 0 ? fixed(value, 1, locale) : plain(Number(value.toPrecision(2)), locale);
}

function formatPercent(value: number): string {
  return Math.round(value).toString();
}

function formatTack(value: number, locale: Locale): string {
  return fixed(value, 1, locale);
}

function formatToughness(value: number, locale: Locale): string {
  return plain(Number(value.toPrecision(2)), locale);
}

function formatCost(value: number, locale: Locale): string {
  return value < 10 ? fixed(value, 2, locale) : Math.round(value).toString();
}

function formattedMechanicalValue(
  result: RunResult,
  value: string,
  locale: "en" | "es" = "en",
): string {
  return isNotSolid(result.product) ? tr(locale, "bench.notSolid") : value;
}

function makeNotebookId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function GoalNumberField({
  label,
  value,
  unit,
  onChange,
}: {
  label: string;
  value: number | undefined;
  unit: string;
  onChange: (value: number | undefined) => void;
}) {
  return (
    <label className="bench-field">
      <span className="bench-field-label">{label}</span>
      <span className="bench-goal-input-wrap">
        <input
          className="input"
          type="number"
          min={0}
          value={value ?? ""}
          onChange={(event) =>
            onChange(event.target.value === "" ? undefined : Number(event.target.value))
          }
        />
        <span className="bench-unit">{unit}</span>
      </span>
    </label>
  );
}

function conditionSummary(experiment: Experiment, locale: "en" | "es"): string {
  const { conditions } = experiment;
  const forming = {
    beaker: tr(locale, "bench.beaker"),
    "extrude-air": tr(locale, "bench.extrudeAir"),
    "extrude-bath": tr(locale, "bench.extrudeBath"),
    "cast-film": tr(locale, "bench.castFilm"),
    "heat-cure": tr(locale, "bench.heatCure"),
  }[conditions.forming];
  return tr(locale, "bench.candidateConditions", {
    temperature: conditions.tempC,
    ph: hasWater(experiment) ? effectivePH(experiment).toLocaleString(locale === "es" ? "es" : "en-US", { maximumFractionDigits: 1 }) : "—",
    pressure: conditions.pressureKPa,
    forming,
  });
}

function candidateTargetStatus(goal: Goal, result: RunResult, locale: "en" | "es"): {
  label: string;
  met: boolean;
} {
  const misses: string[] = [];
  if (goal.minTensileMPa && result.tensileMPa < goal.minTensileMPa) {
    misses.push(tr(locale, "bench.candidateStrengthMiss", { need: formatMPa(goal.minTensileMPa, locale), got: formatMPa(result.tensileMPa, locale) }));
  }
  if (goal.minElongationPct && result.elongationPct < goal.minElongationPct) {
    misses.push(tr(locale, "bench.candidateStretchMiss", { need: formatPercent(goal.minElongationPct), got: formatPercent(result.elongationPct) }));
  }
  if (goal.minTack && result.tack < goal.minTack) {
    misses.push(tr(locale, "bench.candidateTackMiss", { need: formatTack(goal.minTack, locale), got: formatTack(result.tack, locale) }));
  }
  if (goal.maxSetSeconds && result.setSeconds > goal.maxSetSeconds) {
    misses.push(tr(locale, "bench.candidateSetMiss", { max: showTime(goal.maxSetSeconds, locale), got: showTime(result.setSeconds, locale) }));
  }
  if (goal.maxCostPerKg && result.costPerKg > goal.maxCostPerKg) {
    misses.push(tr(locale, "bench.candidateCostMiss", { max: formatCost(goal.maxCostPerKg, locale), got: formatCost(result.costPerKg, locale) }));
  }
  if (goal.skinSafe && (result.skin > 1 || result.curedToxicity > 1)) {
    misses.push(tr(locale, "bench.candidateSkinMiss"));
  }
  if (goal.edible && !result.edible) misses.push(tr(locale, "bench.candidateEdibleMiss"));
  if (goal.water && goal.water !== "any" && result.water !== goal.water) {
    misses.push(tr(locale, "bench.candidateWaterMiss", {
      need: tr(locale, BENCH_WATER_LABEL_KEYS[goal.water]),
    }));
  }
  if (goal.product && goal.product !== "any" && result.product !== goal.product) {
    misses.push(tr(locale, "bench.candidateProductMiss", {
      need: tr(locale, BENCH_PRODUCT_LABEL_KEYS[goal.product]),
    }));
  }
  // A result nobody would keep has met nothing: see notUsable.
  for (const why of notUsable(goal, result)) misses.push(tr(locale, `bench.candidateNotUsable.${why}`));
  return {
    label: misses.length ? tr(locale, "bench.targetMisses", { misses: misses.join("; ") }) : tr(locale, "bench.targetsMet"),
    met: misses.length === 0,
  };
}

function partsSummary(experiment: Experiment, locale: "en" | "es"): string {
  return experiment.parts
    .map((part) => {
      const ingredient = benchById[part.id];
      const name = ingredient
        ? localizeBenchIngredient(ingredient, locale).name
        : tr(locale, "bench.deletedIngredient");
      return `${name} ${plain(part.pct, locale)}%`;
    })
    .join(", ") || tr(locale, "bench.noIngredients");
}

export default function BenchTool() {
  const { locale, t } = useT();
  const {
    list: customList,
    ready: customReady,
    save: saveCustomIngredient,
    saveMany: saveManyCustomIngredients,
    remove: removeCustomIngredient,
  } = useCustomIngredients();
  const [experiment, setExperiment] = useState<Experiment>(() =>
    ({ parts: [], conditions: DEFAULT_CONDITIONS }),
  );
  const [selectedPreset, setSelectedPreset] = useState("");
  const [ready, setReady] = useState(false);
  const [filter, setFilter] = useState<IngredientFilter>("All");
  const [query, setQuery] = useState("");
  const [made, setMade] = useState<{ result: RunResult; locale: Locale } | null>(null);
  const setResult = useCallback((next: RunResult | null) => setMade(next && { result: next, locale }), [locale]);
  const [testSummary, setTestSummary] = useState<TestSummary | null>(null);
  const [runError, setRunError] = useState("");
  const [lastRunExperiment, setLastRunExperiment] = useState<Experiment | null>(null);
  const result = useMemo(() => made && (lastRunExperiment ? inLanguage(lastRunExperiment, made.result, made.locale, locale) : made.result), [made, lastRunExperiment, locale]);
  const [runId, setRunId] = useState(0);
  const [notebook, setNotebook] = useState<NotebookEntry[]>([]);
  const [kept, setKept] = useState<Kept | "damaged">("saved");
  const [notebookName, setNotebookName] = useState("");
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareVisible, setCompareVisible] = useState(false);
  const [goal, setGoal] = useState<Goal>({
    minTensileMPa: 200,
    minElongationPct: 20,
    skinSafe: true,
  });
  const [poolMode, setPoolMode] = useState<"all" | "selected">("all");
  const [maxIngredients, setMaxIngredients] = useState(4);
  const [keepConditions, setKeepConditions] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [searchTimeMs, setSearchTimeMs] = useState<number | null>(null);
  const [candidates, setCandidates] = useState<(Candidate & { locale: Locale })[]>([]);
  const [optimizerError, setOptimizerError] = useState("");
  const [customFormOpen, setCustomFormOpen] = useState(false);
  const [customFormInitial, setCustomFormInitial] = useState<BenchIngredient>();
  const [customFormAsked, setCustomFormAsked] = useState(0);
  const [customSaveError, setCustomSaveError] = useState("");
  const [shareNotice, setShareNotice] = useState<{ invalid: boolean; dropped: string[] } | null>(null);
  const [shareUndo, setShareUndo] = useState<BenchShareUndo | null>(null);
  /** The mix that a click just replaced. */
  const [swapped, setSwapped] = useState<{ experiment: Experiment; selectedPreset: string } | null>(null);
  const [full, setFull] = useState(false);
  const [sharedTestId, setSharedTestId] = useState<BenchTestId | null>(null);
  const [shareTestVersion, setShareTestVersion] = useState(0);

  // The page stays here behind the others. What is on it is only read once, or a full device would put something old in its place.
  const readOnce = useRef(false);
  const unsaved = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (readOnce.current) {
        if (!unsaved.current) setNotebook(safeNotebook(readKept(NOTEBOOK_KEY).value));
        return;
      }
      readOnce.current = true;
      // Each is read on its own: when one is damaged the other is still there.
      const current = readKept(CURRENT_KEY);
      if (current.value) {
        const { experiment: saved } = cleanExperiment(current.value, parseStoredCustom(readKept(CUSTOM_STORAGE).value));
        setExperiment(saved);
        setSelectedPreset("custom");
      }
      const runs = readKept(NOTEBOOK_KEY);
      const good = safeNotebook(runs.value);
      setNotebook(good);
      if (Array.isArray(runs.value) && good.length < Math.min(50, runs.value.length)) keep(`${NOTEBOOK_KEY}.damaged`, runs.value);
      if (current.damaged || runs.damaged || (Array.isArray(runs.value) && good.length < Math.min(50, runs.value.length))) setKept("damaged");
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  // Another tab may have run something too.
  useEffect(() => {
    const other = (event: StorageEvent) => { if (event.key === NOTEBOOK_KEY && !unsaved.current) setNotebook(safeNotebook(readKept(NOTEBOOK_KEY).value)); };
    window.addEventListener("storage", other);
    return () => window.removeEventListener("storage", other);
  }, []);

  useEffect(() => {
    if (!ready || !customReady) return;

    const openShare = () => {
      const encoded = readShareHash(window.location.hash);
      if (encoded === null) return;

      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
      const decoded = decodeShare(encoded);
      if (!decoded || decoded.payload.kind !== "bench") {
        setShareUndo(null);
        setShareNotice({ invalid: true, dropped: [] });
        return;
      }

      let previousTestId: string | null = null;
      try {
        previousTestId = window.localStorage.getItem("elementlab.bench.test");
      } catch {
        previousTestId = null;
      }
      if (experiment.parts.length > 0) {
        setShareUndo({
          experiment: cloneExperiment(experiment),
          selectedPreset,
          result,
          lastRunExperiment: lastRunExperiment
            ? cloneExperiment(lastRunExperiment)
            : null,
          testId: previousTestId,
        });
      } else {
        setShareUndo(null);
      }

      const idMap = new Map<string, string>();
      const planned = new Map(customList.map((ingredient) => [ingredient.id, ingredient]));
      const additions: BenchIngredient[] = [];
      for (const ingredient of decoded.payload.custom ?? []) {
        const existing = planned.get(ingredient.id);
        if (existing && JSON.stringify(existing) === JSON.stringify(ingredient)) {
          idMap.set(ingredient.id, ingredient.id);
          continue;
        }

        let imported = ingredient;
        if (existing) {
          const plannedIds = new Set(planned.keys());
          let id = newCustomId();
          while (plannedIds.has(id)) id = `${newCustomId()}-${plannedIds.size}`;
          imported = { ...ingredient, id };
        }
        planned.set(imported.id, imported);
        idMap.set(ingredient.id, imported.id);
        additions.push(imported);
      }

      let savedCustom = customList;
      if (additions.length > 0) {
        try {
          savedCustom = saveManyCustomIngredients(additions);
        } catch {
          savedCustom = customList;
        }
      }
      const savedIds = new Set(savedCustom.map((ingredient) => ingredient.id));
      const dropped = new Set(decoded.dropped);
      const parts = decoded.payload.experiment.parts.flatMap((part) => {
        const id = idMap.get(part.id) ?? part.id;
        if (part.id.startsWith(CUSTOM_PREFIX) && !savedIds.has(id)) {
          dropped.add(part.id);
          return [];
        }
        return [{ ...part, id }];
      });
      const previousBathId = decoded.payload.experiment.conditions.bathId;
      const bathId = previousBathId
        ? idMap.get(previousBathId) ?? previousBathId
        : undefined;
      const conditions = {
        ...decoded.payload.experiment.conditions,
        bathId:
          bathId && bathId.startsWith(CUSTOM_PREFIX) && !savedIds.has(bathId)
            ? DEFAULT_CONDITIONS.bathId
            : bathId,
      };
      const nextExperiment = { parts, conditions };

      if (decoded.payload.testId) {
        try {
          window.localStorage.setItem("elementlab.bench.test", decoded.payload.testId);
        } catch {
          // The share state still opens if storage is unavailable.
        }
      }
      setSharedTestId(decoded.payload.testId ?? null);
      setShareTestVersion((version) => version + 1);
      setExperiment(nextExperiment);
      setSelectedPreset("custom");
      setSwapped(null);
      setResult(null);
      setLastRunExperiment(null);
      setRunError("");
      setShareNotice({ invalid: false, dropped: [...dropped] });
    };

    openShare();
    window.addEventListener("hashchange", openShare);
    return () => window.removeEventListener("hashchange", openShare);
  }, [
    ready,
    customReady,
    customList,
    saveManyCustomIngredients,
    experiment,
    selectedPreset,
    result,
    setResult,
    lastRunExperiment,
  ]);

  useEffect(() => {
    if (!ready) return;
    const how = keep(CURRENT_KEY, experiment);
    if (how !== "saved") queueMicrotask(() => setKept(how));
  }, [experiment, ready]);

  /** Kept at once, so that nothing is written before what was there has been read. */
  function changeNotebook(next: NotebookEntry[]) {
    setNotebook(next);
    const how = keep(NOTEBOOK_KEY, next);
    unsaved.current = how !== "saved";
    setKept(how);
  }

  const visibleIngredients = useMemo(() => {
    const asked = plainWords(query);
    const customIds = new Set(customList.map((ingredient) => ingredient.id));
    const found = allBenchIngredients().filter((ingredient) => {
      if (ingredient.id.startsWith(CUSTOM_PREFIX) && !customIds.has(ingredient.id)) return false;
      if (!ingredientMatchesFilter(ingredient, filter)) return false;
      if (!asked) return true;
      return plainWords(`${ingredient.name} ${localizeBenchIngredient(ingredient, locale).name} ${ingredient.formula} ${ingredient.id}`).includes(asked) || Boolean(everyday(ingredient.id, query, locale));
    });
    // "Salt" is table salt before it is road salt.
    const exact = (ingredient: BenchIngredient) => (asked && plainWords(everyday(ingredient.id, query, locale) ?? "") === asked ? 0 : 1);
    return found.sort((a, b) => exact(a) - exact(b));
  }, [customList, filter, query, locale]);

  const totalPct = experiment.parts.reduce((total, part) => total + part.pct, 0);
  const livePH = effectivePH(experiment);
  /** The cure time in days and hours, shown once the minutes are an hour or more. */
  const cureWords = longTime(experiment.conditions.cureMinutes, locale);
  const changedSinceRun =
    result !== null &&
    lastRunExperiment !== null &&
    JSON.stringify(experiment) !== JSON.stringify(lastRunExperiment);

  /** An old run whose own ingredient was deleted: its results are kept, but what is left cannot stand in for it. */
  const oldRunMissing = lastRunExperiment !== null && missingFrom(lastRunExperiment).length > 0;
  const scene = useMemo(
    () => (result && lastRunExperiment && !oldRunMissing ? buildMixScene(lastRunExperiment, result, locale) : null),
    [result, lastRunExperiment, oldRunMissing, locale],
  );

  function updateExperiment(next: Experiment) {
    setExperiment(next);
    setSelectedPreset("custom");
    setSwapped(null);
    setRunError("");
  }

  function setCondition<K extends keyof Conditions>(key: K, value: Conditions[K]) {
    const next = { ...experiment.conditions, [key]: value };
    // C10-5: pressure and atmosphere are one state. A low pressure is a vacuum; a vacuum is a low pressure; and
    // leaving the vacuum for a gas lets the room's pressure back in.
    if (key === "atmosphere") {
      if (value === "vacuum" && next.pressureKPa > VACUUM_BELOW_KPA) next.pressureKPa = VACUUM_KPA;
      if (value !== "vacuum" && next.pressureKPa <= VACUUM_BELOW_KPA) next.pressureKPa = DEFAULT_CONDITIONS.pressureKPa;
    }
    if (key === "pressureKPa") {
      if (next.pressureKPa <= VACUUM_BELOW_KPA) next.atmosphere = "vacuum";
      else if (next.atmosphere === "vacuum") next.atmosphere = "air";
    }
    updateExperiment({
      ...experiment,
      conditions: next,
    });
  }

  function addIngredient(id: string) {
    if (experiment.parts.some((part) => part.id === id)) return;
    updateExperiment({
      ...experiment,
      parts: [...experiment.parts, { id, pct: 1 }],
    });
  }

  function openNewCustomIngredient() {
    setCustomFormInitial(undefined);
    setCustomSaveError("");
    setCustomFormOpen(true);
    setCustomFormAsked((count) => count + 1);
  }

  function openCustomIngredient(ingredient: BenchIngredient) {
    setCustomFormInitial(ingredient);
    setCustomSaveError("");
    setCustomFormOpen(true);
    setCustomFormAsked((count) => count + 1);
  }

  function saveCustom(ingredient: BenchIngredient) {
    try {
      saveCustomIngredient(ingredient);
      setCustomSaveError("");
      setCustomFormOpen(false);
      if (lastRunExperiment && usedIn(lastRunExperiment).includes(ingredient.id)) {
        setResult(null);
        setLastRunExperiment(null);
      }
      if (!customFormInitial) {
        setFilter("Mine");
        setQuery("");
      }
    } catch (error) {
      setCustomSaveError(
        error instanceof Error && error.message === TOO_MANY ? t("bench.custom.tooMany") : t("bench.ui.saveIngredientFailed"),
      );
    }
  }

  function deleteOpenCustomIngredient() {
    if (!customFormInitial) return;
    const id = customFormInitial.id;
    try {
      removeCustomIngredient(id);
    } catch {
      setCustomSaveError(t("bench.ui.deleteIngredientFailed"));
      return;
    }
    const { bathId } = experiment.conditions;
    if (bathId === id || experiment.parts.some((part) => part.id === id)) {
      updateExperiment({
        parts: experiment.parts.filter((part) => part.id !== id),
        conditions: { ...experiment.conditions, bathId: bathId === id ? undefined : bathId },
      });
    }
    if (lastRunExperiment && usedIn(lastRunExperiment).includes(id)) {
      setResult(null);
      setLastRunExperiment(null);
    }
    setCustomSaveError("");
    setCustomFormOpen(false);
    setCustomFormInitial(undefined);
  }

  function setPartPct(index: number, pct: number) {
    const parts = experiment.parts.map((part, partIndex) =>
      partIndex === index ? { ...part, pct: Math.max(0, Math.min(100, pct)) } : part,
    );
    updateExperiment({ ...experiment, parts });
  }

  function movePart(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= experiment.parts.length) return;
    const parts = [...experiment.parts];
    [parts[index], parts[target]] = [parts[target], parts[index]];
    updateExperiment({ ...experiment, parts });
  }

  function runExperiment(value: Experiment = experiment) {
    const snapshot = cloneExperiment(value);
    if (!snapshot.parts.some((part) => Number.isFinite(part.pct) && part.pct > 0)) {
      setRunError(t("ui.addIngredientsStart"));
      return;
    }
    if (missingFrom(snapshot).length) {
      setRunError(t("bench.ui.runMissing"));
      return;
    }
    setRunError("");
    const nextResult = simulate(snapshot, locale);
    setResult(nextResult);
    setLastRunExperiment(snapshot);
    setRunId((id) => id + 1);
    const name = notebookName.trim() || `${t("bench.experiment")} ${new Date().toLocaleString(locale === "es" ? "es" : "en-US")}`;
    const entry: NotebookEntry = {
      id: makeNotebookId(),
      name,
      createdAt: new Date().toISOString(),
      experiment: snapshot,
      result: nextResult,
      own: customList.filter(({ id }) => usedIn(snapshot).includes(id)),
      locale,
    };
    // Never the oldest one thrown away without a word.
    setFull(notebook.length >= MAX_RUNS);
    if (notebook.length < MAX_RUNS) changeNotebook([entry, ...notebook]);
    setCompareVisible(false);
    reveal("bench-results-heading", undefined, false);
    reveal("bench-formed");
  }

  /** Nothing typed is thrown away: the mix that goes can be taken back. */
  function swapMix(next: Experiment, preset: string) {
    setSwapped(undoTo(swapped, experiment.parts.length ? { experiment: cloneExperiment(experiment), selectedPreset } : null, { experiment: next, selectedPreset: preset }, sameMix));
    setExperiment(cloneExperiment(next));
    setSelectedPreset(preset);
  }
  function undoSwap() {
    if (!swapped) return;
    setExperiment(swapped.experiment);
    setSelectedPreset(swapped.selectedPreset);
    setSwapped(null);
  }

  function tryChange(value: Experiment) {
    swapMix(value, "custom");
    runExperiment(value);
  }

  function loadPreset(id: string) {
    const preset = benchPresets.find((item) => item.id === id);
    if (!preset) return;
    swapMix(preset.experiment, preset.id);
    setRunError("");
  }

  const [picking, setPicking] = useState(true);
  const [openGone, setOpenGone] = useState(false);
  useArrival(({ start, open }) => {
    if (!open) return loadPreset(start);
    // Read from what is kept: this page may not have read its own list yet.
    const entry = safeNotebook(readKept(NOTEBOOK_KEY).value).find((item) => item.id === open);
    setOpenGone(!entry);
    // After the page put back the mixture that was on it.
    if (entry) window.setTimeout(() => loadNotebookEntry(entry), 0);
  });

  function loadNotebookEntry(entry: NotebookEntry) {
    const snapshot = cloneExperiment(entry.experiment);
    swapMix(snapshot, "custom");
    setMade({ result: entryResult(entry, locale), locale });
    setRunError("");
    setLastRunExperiment(snapshot);
    setRunId((id) => id + 1);
    setCompareVisible(false);
    reveal("bench-formed");
  }

  function toggleCompare(id: string) {
    setCompareIds((previous) => {
      if (previous.includes(id)) return previous.filter((value) => value !== id);
      if (previous.length >= 3) return [...previous.slice(1), id];
      return [...previous, id];
    });
    setCompareVisible(false);
  }

  function exportNotebook() {
    const blob = new Blob([JSON.stringify(notebook, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "science-lab-notebook.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  function clearNotebook() {
    if (!window.confirm(t("bench.clearConfirm"))) return;
    changeNotebook([]);
    setFull(false);
    setCompareIds([]);
    setCompareVisible(false);
  }

  async function findMixes() {
    const pool =
      poolMode === "all"
        ? searchableBenchIngredients().map((ingredient) => ingredient.id)
        : experiment.parts.map((part) => part.id);
    if (pool.length === 0) {
      setOptimizerError(t("bench.optimizerEmptyPool"));
      return;
    }
    setOptimizerError("");
    setOptimizing(true);
    setProgress({ completed: 0, total: 2500 });
    setSearchTimeMs(null);
    const start = performance.now();
    try {
      const found = await findBestMixesAsync(
        goal,
        {
          pool,
          maxIngredients,
          budget: 2500,
          seed: 1,
          lockConditions: keepConditions ? experiment.conditions : undefined,
        },
        (completed, total) => setProgress({ completed, total }),
        locale,
      );
      setCandidates(found.map((item) => ({ ...item, locale })));
      setSearchTimeMs(performance.now() - start);
    } catch {
      setOptimizerError(t("bench.optimizerFailed"));
    } finally {
      setOptimizing(false);
    }
  }

  const comparisonEntries = compareIds
    .map((id) => notebook.find((entry) => entry.id === id))
    .filter((entry): entry is NotebookEntry => Boolean(entry));
  const comparison = comparisonEntries.length >= 2
    ? compareRuns(comparisonEntries.map((entry) => ({ name: entry.name, experiment: entry.experiment, result: entryResult(entry, locale), own: entry.own })), locale)
    : null;

  function undoSharedExperiment() {
    if (!shareUndo) return;
    setExperiment(cloneExperiment(shareUndo.experiment));
    setSelectedPreset(shareUndo.selectedPreset);
    setSwapped(null);
    setResult(shareUndo.result);
    setLastRunExperiment(
      shareUndo.lastRunExperiment
        ? cloneExperiment(shareUndo.lastRunExperiment)
        : null,
    );
    if (isBenchTestId(shareUndo.testId)) {
      try {
        window.localStorage.setItem("elementlab.bench.test", shareUndo.testId);
      } catch {
        // The previous mix can still be restored without storage.
      }
      setSharedTestId(shareUndo.testId);
    } else {
      try {
        window.localStorage.setItem("elementlab.bench.test", "shoot");
      } catch {
        // The previous mix can still be restored without storage.
      }
      setSharedTestId("shoot");
    }
    setShareTestVersion((version) => version + 1);
    setShareUndo(null);
    setShareNotice(null);
  }

  function buildBenchShare(experimentToShare = experiment) {
    const usedIds = new Set(experimentToShare.parts.map((part) => part.id));
    if (experimentToShare.conditions.bathId) usedIds.add(experimentToShare.conditions.bathId);
    let storedTestId: string | null = null;
    try {
      storedTestId = window.localStorage.getItem("elementlab.bench.test");
    } catch {
      storedTestId = null;
    }
    return {
      v: 1 as const,
      kind: "bench" as const,
      experiment: cloneExperiment(experimentToShare),
      custom: customList.filter((ingredient) => usedIds.has(ingredient.id)),
      ...(isBenchTestId(storedTestId) ? { testId: storedTestId } : {}),
    };
  }

  return (
    <div className="bench-page">
      <PageIntro title="bench.title" description="ui.benchDescription" />
      <Workspace stageLabel={t("ui.yourMixture")} addLabel={t("bench.ui.addIngredients")}
        notes={<>
      {openGone && <p role="status">{t("mine.gone")}</p>}
      <Suspense fallback={null}>
        <QuestBanner mode="mix" experiment={lastRunExperiment} result={result} />
      </Suspense>
      {shareNotice && (
        <ShareNotice
          invalid={shareNotice.invalid}
          dropped={shareNotice.dropped}
          onUndo={shareUndo ? undoSharedExperiment : undefined}
          onDismiss={() => {
            setShareNotice(null);
            setShareUndo(null);
          }}
        />
      )}
        </>}
        bar={<>
          <label className="sr-only" htmlFor="bench-run-name">{t("bench.notebookName")}</label>
          <input
            id="bench-run-name"
            className="input workspace-name"
            value={notebookName}
            placeholder={t("bench.notebookPlaceholder")}
            onChange={(event) => setNotebookName(event.target.value)}
          />
          <button className="button button-secondary" type="button" aria-expanded={picking} onClick={() => setPicking(!picking)}>{t(picking ? "build.add.close" : "bench.ui.addIngredients")}</button>
          <div className="bench-preset-control">
            <label className="sr-only" htmlFor="bench-preset">{t("ui.loadPreset")}</label>
            <select
              className="select"
              id="bench-preset"
              value={selectedPreset}
              onChange={(event) => loadPreset(event.target.value)}
            >
              <option value="">{t("ui.choosePreset")}</option>
              <option value="custom">{t("ui.customMix")}</option>
              {benchPresets.map((preset) => (
                <option value={preset.id} key={preset.id}>
                  {localizeBenchPreset(preset, locale).name}
                </option>
              ))}
            </select>
          </div>
          <ShareButton
            build={buildBenchShare}
            label={t("bench.shareExperiment")}
            disabledReason={experiment.parts.length ? undefined : t("bench.addIngredientFirst")}
          />
        </>}
        add={picking ? (
          <section className="bench-subpanel" aria-labelledby="bench-library-heading">
            <div className="bench-subheading bench-library-heading">
              <h2 id="bench-library-heading">{t("ui.ingredientLibrary")}</h2>
              <span>{visibleIngredients.length} {t("ui.items")}</span>
              <button
                className="button button-secondary bench-custom-create"
                type="button"
                onClick={openNewCustomIngredient}
              >
                {t("ui.makeYourOwn")}
              </button>
            </div>
            {customSaveError && (
              <p className="bench-inline-error" role="alert">{customSaveError}</p>
            )}
            {customFormOpen && (
              <CustomIngredientForm
                key={customFormInitial?.id ?? "new-custom-ingredient"}
                initial={customFormInitial}
                asked={customFormAsked}
                onSave={saveCustom}
                onCancel={() => {
                  setCustomFormOpen(false);
                  setCustomFormInitial(undefined);
                  setCustomSaveError("");
                }}
                onDelete={customFormInitial ? deleteOpenCustomIngredient : undefined}
              />
            )}
            <div className="bench-filter-list" aria-label={t("ui.ingredientCategories")}>
              {BENCH_FILTER_OPTIONS.map((option) => (
                <button
                  className={`chip bench-chip${filter === option ? " is-active" : ""}`}
                  key={option}
                  type="button"
                  aria-pressed={filter === option}
                  onClick={() => setFilter(option)}
                >
                  {t(BENCH_FILTER_LABEL_KEYS[option])}
                </button>
              ))}
            </div>
            <label className="bench-search-label" htmlFor="bench-search">
              {t("ui.searchIngredients")}
            </label>
            <input
              id="bench-search"
              className="input"
              type="search"
              placeholder={t("ui.tryCalciumSilk")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <div className="bench-library-list">
              {visibleIngredients.map((ingredient) => {
                const added = experiment.parts.some((part) => part.id === ingredient.id);
                return (
                  <div className="bench-library-item" key={ingredient.id}>
                    <div className="bench-library-copy">
                      <strong>{localizeBenchIngredient(ingredient, locale).name}</strong>
                      <span>{benchIngredientFormulaLabel(ingredient, locale)}</span>
                      {query && EVERYDAY_NOTES.has(ingredient.id) && everyday(ingredient.id, query, locale) && <span>{t(`bench.everyday.${ingredient.id}` as MessageKey)}</span>}
                      {ingredient.id.startsWith(CUSTOM_PREFIX) && (
                      <span className="bench-yours-badge">{t("ui.yours")}</span>
                      )}
                    </div>
                    <div className="bench-library-actions">
                      <button
                        className="button button-secondary bench-add-button"
                        type="button"
                        disabled={added}
                        onClick={() => addIngredient(ingredient.id)}
                      >
                        {added ? t("ui.added") : t("ui.add")}
                      </button>
                      {ingredient.id.startsWith(CUSTOM_PREFIX) && (
                        <button
                          className="button button-secondary bench-edit-button"
                          type="button"
                          onClick={() => openCustomIngredient(ingredient)}
                        >
                          {t("ui.edit")}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {visibleIngredients.length === 0 && (
                <div className="bench-muted" role="status">
                  <p>{t("ui.noIngredientsMatch")}</p>
                  {query.trim() && filter !== "All" && <button className="button button-secondary" type="button" onClick={() => setFilter("All")}>{t("bench.none.all")}</button>}
                  {query.trim() && filter === "All" && <p>{t("bench.none.own")}</p>}
                </div>
              )}
            </div>
          </section>
        ) : undefined}
        stage={<>
        {swapped && <p className="small muted" role="status">{t("bench.ui.replaced")} <button className="button button-secondary" type="button" onClick={undoSwap}>{t("share.undo")}</button></p>}
          <section className="bench-subpanel" aria-labelledby="bench-mix-heading">
            <div className="bench-subheading">
              <h2 id="bench-mix-heading">{t("ui.mixingOrder")}</h2>
              <span className={Math.abs(totalPct - 100) > 0.1 ? "bench-total-warn" : ""}>
                {fixed(totalPct, 1, locale)}%
              </span>
            </div>
            {experiment.parts.length === 0 ? (
              // Run was pressed with nothing in the mix: the box that says what to do says it again, instead of a second one under it.
              <div className={`bench-empty${runError ? " is-asked" : ""}`} role={runError ? "alert" : undefined}>{t("ui.addIngredientsStart")}</div>
            ) : (
              <div className="bench-mix-list">
                {experiment.parts.map((part, index) => {
                  const ingredient = benchById[part.id];
                  if (!ingredient) {
                    return (
                      <article className="bench-mix-row" key={`${part.id}-${index}`}>
                        <div className="bench-mix-row-top">
                          <div className="bench-mix-title">
                            <span className="bench-order">{String(index + 1).padStart(2, "0")}</span>
                            <strong>{t("bench.ui.deletedIngredient")}</strong>
                          </div>
                        <span className="badge bench-category-badge">{t("bench.custom")}</span>
                        </div>
                        <div className="bench-row-actions">
                          <button
                            className="button button-secondary bench-remove-button"
                            type="button"
                            onClick={() =>
                              updateExperiment({
                                ...experiment,
                                parts: experiment.parts.filter((_, partIndex) => partIndex !== index),
                              })
                            }
                          >
                            {t("bench.test.remove")}
                          </button>
                        </div>
                      </article>
                    );
                  }
                  return (
                    <article className="bench-mix-row" key={`${part.id}-${index}`}>
                      <div className="bench-mix-row-top">
                        <div className="bench-mix-title">
                          <span className="bench-order">{String(index + 1).padStart(2, "0")}</span>
                          <strong>{localizeBenchIngredient(ingredient, locale).name}</strong>
                        </div>
                        <span className="badge bench-category-badge">{benchCategoryLabel(ingredient.category, locale)}</span>
                      </div>
                      <div className="bench-mix-controls">
                        <input
                          aria-label={t("bench.ui.percentSlider", { name: localizeBenchIngredient(ingredient, locale).name })}
                          className="bench-range"
                          type="range"
                          min="0"
                          max="100"
                          step="0.5"
                          value={part.pct}
                          onChange={(event) => setPartPct(index, Number(event.target.value))}
                        />
                        <label className="bench-percent-field">
                          <span className="sr-only">{t("bench.ui.percent", { name: localizeBenchIngredient(ingredient, locale).name })}</span>
                          <NumberBox className="input" min={0} max={100} step="any" value={part.pct} onChange={(pct) => setPartPct(index, pct)} />
                          <span>%</span>
                        </label>
                      </div>
                      <div className="bench-row-actions">
                        <button
                          className="button button-secondary bench-icon-button"
                          aria-label={t("bench.ui.up", { name: localizeBenchIngredient(ingredient, locale).name })}
                          type="button"
                          disabled={index === 0}
                          onClick={() => movePart(index, -1)}
                        >
                          ↑
                        </button>
                        <button
                          className="button button-secondary bench-icon-button"
                          aria-label={t("bench.ui.down", { name: localizeBenchIngredient(ingredient, locale).name })}
                          type="button"
                          disabled={index === experiment.parts.length - 1}
                          onClick={() => movePart(index, 1)}
                        >
                          ↓
                        </button>
                        <button
                          className="button button-secondary bench-remove-button"
                          type="button"
                          onClick={() =>
                            updateExperiment({
                              ...experiment,
                              parts: experiment.parts.filter((_, partIndex) => partIndex !== index),
                            })
                          }
                        >
                          {t("bench.test.remove")}
                        </button>
                      </div>
                      <details className="bench-ingredient-details">
                        <summary>{t("bench.howItBonds")}</summary>
                        <p>{localizeBenchIngredient(ingredient, locale).bonding}</p>
                        <p>{localizeBenchIngredient(ingredient, locale).notes}</p>
                      </details>
                    </article>
                  );
                })}
              </div>
            )}
            <div className="bench-mix-footer">
              <button
                className="button button-secondary"
                type="button"
                disabled={experiment.parts.length === 0}
                onClick={() =>
                  updateExperiment({ ...experiment, parts: normalizeMix(experiment.parts) })
                }
              >
                {t("ui.normalizeBench")}
              </button>
            <p>{t("bench.orderMatters")}</p>
            </div>
          </section>
          <button className="button button-primary bench-run-button" type="button" onClick={() => runExperiment()}>{t("ui.runExperiment")}</button>
        {runError && experiment.parts.length > 0 && <p className="bench-empty" role="alert">{runError}</p>}
        {full && <p className="bench-empty" role="alert">{t("bench.ui.notebookFull", { count: MAX_RUNS })} <button className="button button-secondary" type="button" onClick={exportNotebook}>{t("bench.exportJson")}</button></p>}
        {result && (
          <div className="bench-formed" id="bench-formed">
          {changedSinceRun && <span className="bench-changed">{t("bench.resultsChanged")}</span>}
            <div className={`bench-product bench-product-${result.product}`}>
              <div>
                <span className="bench-product-label">{t("bench.estimatedProduct")}</span>
                <h3>{result.productLabel}</h3>
                <p>{result.summary}</p>
              </div>
              <span className="bench-confidence">
                {benchConfidenceLine(
                  result.confidence,
                  Math.round(result.confidence * 100),
                  locale,
                )}
              </span>
            </div>
            {scene && (
              <section className="bench-result-section" aria-label={t("bench.watchExperiment")}>
                <h3>{t("bench.watchHappen")}</h3>
                <MixViewer key={runId} scene={scene} resultLabel={result.productLabel} />
              </section>
            )}
          </div>
        )}
        </>}
        tabs={[
          { id: "conditions", label: t("ui.conditions"), body: (
      <section className="bench-panel" aria-labelledby="bench-conditions-heading">
        <div className="bench-panel-heading">
          <div>
            <p className="bench-kicker">02 · {t("bench.ui.process")}</p>
            <h2 id="bench-conditions-heading">{t("ui.conditions")}</h2>
          </div>
        </div>
        <div className="bench-condition-grid">
          <RangeNumberField
            label={t("bench.temperature")}
            value={experiment.conditions.tempC}
            min={-20}
            max={200}
            step={1}
            unit="°C"
            onChange={(value) => setCondition("tempC", value)}
          />
          <div className="bench-field">
            <span className="bench-field-label"><Term id="ph">pH</Term> {t("bench.phFromIngredients")}</span>
            <output className="bench-ph-value">{hasWater(experiment) ? livePH.toLocaleString(locale === "es" ? "es" : "en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "—"}</output>
            <span className="bench-ph-hint">
              {t(hasWater(experiment) ? "bench.phHelp" : "bench.ph.dry")}
            </span>
          </div>
          <RangeNumberField
            label={t("bench.pressure")}
            value={experiment.conditions.pressureKPa}
            min={0.1}
            max={300}
            step={0.1}
            unit="kPa"
            onChange={(value) => setCondition("pressureKPa", value)}
          />
          <label className="bench-field">
            <span className="bench-field-label">{t("bench.atmosphere")}</span>
            <select
              className="select"
              value={experiment.conditions.atmosphere}
              onChange={(event) =>
                setCondition("atmosphere", event.target.value as Conditions["atmosphere"])
              }
            >
              <option value="air">{t("bench.air")}</option>
              <option value="nitrogen">{t("bench.nitrogen")}</option>
              <option value="vacuum">{t("bench.vacuum")}</option>
            </select>
          </label>
          <label className="bench-field">
            <span className="bench-field-label">{t("bench.humidity")}</span>
            <span className="bench-goal-input-wrap">
              <input
                className="input"
                type="number"
                min="0"
                max="100"
                value={experiment.conditions.humidityPct}
                onChange={(event) => setCondition("humidityPct", Number(event.target.value) || 0)}
              />
              <span className="bench-unit">%</span>
            </span>
          </label>
          <label className="bench-field">
            <span className="bench-field-label">{t("bench.mixingSpeed")}</span>
            <span className="bench-goal-input-wrap">
              <input
                className="input"
                type="number"
                min="0"
                max="3000"
                value={experiment.conditions.mixRpm}
                onChange={(event) => setCondition("mixRpm", Number(event.target.value) || 0)}
              />
              <span className="bench-unit">rpm</span>
            </span>
          </label>
          <label className="bench-field">
            <span className="bench-field-label">{t("bench.mixTime")}</span>
            <span className="bench-goal-input-wrap">
              <input
                className="input"
                type="number"
                min="0"
                max="240"
                value={experiment.conditions.mixMinutes}
                onChange={(event) => setCondition("mixMinutes", Number(event.target.value) || 0)}
              />
              <span className="bench-unit">min</span>
            </span>
          </label>
          {/* Kept in minutes, as links and saved mixes have it. Up to ten days: the words under it and the quick choices make a long time easy to read and to enter. */}
          <div className="bench-field">
            <label className="bench-field-label" htmlFor="bench-cure-minutes">{t("bench.cureTime")}</label>
            <span className="bench-goal-input-wrap">
              <input
                id="bench-cure-minutes"
                className="input"
                type="number"
                min="0"
                max={MAX_CURE_MINUTES}
                aria-describedby={cureWords ? "bench-cure-words" : undefined}
                value={experiment.conditions.cureMinutes}
                onChange={(event) => setCondition("cureMinutes", Math.min(MAX_CURE_MINUTES, Math.max(0, Number(event.target.value) || 0)))}
              />
              <span className="bench-unit">min</span>
            </span>
            {cureWords && <span className="bench-ph-hint" id="bench-cure-words">{t("bench.cure.inWords", { time: cureWords })}</span>}
            <div className="chip-row" style={{ marginTop: 0 }}>
              {CURE_CHOICES.map((minutes) => (
                <button
                  className={`chip bench-chip${experiment.conditions.cureMinutes === minutes ? " is-active" : ""}`}
                  type="button"
                  key={minutes}
                  aria-label={t("bench.cure.setTo", { time: longTime(minutes, locale) })}
                  aria-pressed={experiment.conditions.cureMinutes === minutes}
                  onClick={() => setCondition("cureMinutes", minutes)}
                >
                  {longTime(minutes, locale)}
                </button>
              ))}
            </div>
          </div>
          <label className="bench-field">
            <span className="bench-field-label">{t("bench.formingMethod")}</span>
            <select
              className="select"
              value={experiment.conditions.forming}
              onChange={(event) =>
                setCondition("forming", event.target.value as Conditions["forming"])
              }
            >
              <option value="beaker">{t("bench.beaker")}</option>
              <option value="extrude-air">{t("bench.extrudeAir")}</option>
              <option value="extrude-bath">{t("bench.extrudeBath")}</option>
              <option value="cast-film">{t("bench.castFilm")}</option>
              <option value="heat-cure">{t("bench.heatCure")}</option>
            </select>
          </label>
          {experiment.conditions.forming === "extrude-bath" && (
            <label className="bench-field">
              <span className="bench-field-label">{t("bench.bathIngredient")}</span>
              <select
                className="select"
                value={experiment.conditions.bathId ?? ""}
                onChange={(event) => setCondition("bathId", event.target.value || undefined)}
              >
                <option value="">{t("bench.chooseBath")}</option>
                {allBenchIngredients()
                  .filter((ingredient) => canBeBath(ingredient.id))
                  .map((ingredient) => {
                    // C11-1: each bath shows its own hazard in the list, so a toxic or corrosive one is not picked blind.
                    const risk = bathHazard(ingredient.id);
                    const worst = Math.max(risk.toxicity, risk.skin) as 0 | 1 | 2 | 3;
                    const name = localizeBenchIngredient(ingredient, locale).name;
                    return (
                      <option value={ingredient.id} key={ingredient.id}>
                        {worst > 0 ? t("bench.bathOption", { bath: name, hazard: hazardWord(worst, locale) }) : name}
                      </option>
                    );
                  })}
              </select>
            </label>
          )}
          {experiment.conditions.forming === "extrude-bath" && experiment.conditions.bathId && benchById[experiment.conditions.bathId] && canBeBath(experiment.conditions.bathId) && (
            <p className="bench-condition-note">
              {t("bench.bathHazardNote", {
                bath: localizeBenchIngredient(benchById[experiment.conditions.bathId], locale).name,
                toxicity: hazardWord(bathHazard(experiment.conditions.bathId).toxicity, locale).toLowerCase(),
                skin: hazardWord(bathHazard(experiment.conditions.bathId).skin, locale).toLowerCase(),
              })}
            </p>
          )}
        </div>
        <div className="bench-condition-chips">
          {[
            { label: t("bench.vacuumChip", { pressure: 1 }), value: 1 },
            { label: t("bench.roomChip", { pressure: 101 }), value: 101 },
            { label: t("bench.pressurizedChip", { pressure: 200 }), value: 200 },
          ].map((chip) => (
            <button
              className="chip bench-chip"
              type="button"
              key={chip.label}
              onClick={() => setCondition("pressureKPa", chip.value)}
            >
              {chip.label}
            </button>
          ))}
        </div>
        <p className="bench-condition-note">
          {t(hasWater(experiment) ? "bench.waterBoilsAt" : "bench.waterBoilsDry", {
            temperature: waterBoilingPointC(experiment.conditions.pressureKPa).toLocaleString(locale === "es" ? "es" : "en-US", { maximumFractionDigits: 1 }),
            ph: livePH.toLocaleString(locale === "es" ? "es" : "en-US", { maximumFractionDigits: 1 }),
          })}{" "}
          {t("bench.gasNote", { below: VACUUM_BELOW_KPA, vacuum: VACUUM_KPA })}{" "}
          {t("bench.oneTemperature")}
        </p>
      </section>
          ) },
          { id: "results", label: t("work.tab.result"), body: <>
      <section className="bench-panel" aria-labelledby="bench-results-heading">
        <div className="bench-panel-heading">
          <div>
            <p className="bench-kicker">03 · {t("ui.results").toUpperCase()}</p>
            <h2 id="bench-results-heading">{t("ui.whatFormed")}</h2>
          </div>
          {changedSinceRun && <span className="bench-changed">{t("bench.resultsChanged")}</span>}
        </div>
        {!result ? (
          <div className="bench-empty">
            {t("bench.resultsEmpty")}
          </div>
        ) : (
          <div className="bench-results" aria-live="polite">
            {oldRunMissing && <p className="bench-empty" role="status">{t("bench.ui.oldRunMissing")}</p>}
            {lastRunExperiment && !oldRunMissing && (
              <section className="bench-result-section" aria-labelledby="bench-inside-heading">
                <h3 id="bench-inside-heading">{t("inside.title")}</h3>
                <SeeInside key={runId} experiment={lastRunExperiment} result={result} onTry={tryChange} />
              </section>
            )}
            {lastRunExperiment && !oldRunMissing && (
              <section className="bench-result-section" aria-label={t("ui.testIt")}>
                <h3>{t("ui.testIt")}</h3>
                <BenchTests
                  key={`${runId}-${shareTestVersion}`}
                  runId={runId}
                  experiment={lastRunExperiment}
                  result={result}
                  shareTestId={sharedTestId}
                  onTestSummary={setTestSummary}
                />
              </section>
            )}
            {lastRunExperiment && !oldRunMissing && (
              <section className="bench-result-section" aria-label={t("build.bench.use")}>
                <h3>{t("build.bench.use")}</h3>
                <UseInBuild key={runId} experiment={lastRunExperiment} result={result} called={notebookName} />
              </section>
            )}
            <div className="bench-metric-grid">
              <Metric label={t("bench.tensileStrength")} value={formattedMechanicalValue(result, `${formatMPa(result.tensileMPa, locale)} MPa`, locale)} />
              <Metric label={t("bench.stretch")} value={formattedMechanicalValue(result, `${formatPercent(result.elongationPct)}%`, locale)} />
              <Metric label={t("bench.stickiness")} value={formattedMechanicalValue(result, `${formatTack(result.tack, locale)}/10`, locale)} />
              <Metric label={t("bench.toughness")} value={formattedMechanicalValue(result, `${formatToughness(result.toughnessMJm3, locale)} MJ/m³`, locale)} />
              <Metric label={t("bench.setTime")} value={showSet(result, locale)} />
              <Metric label={t("bench.costEstimate")} value={t(result.costBasis === "piece" ? "bench.model.cost.piece" : "bench.model.cost.mix", { cost: formatCost(result.costPerKg, locale) })} />
            </div>
            <div className="bench-safety-grid">
              <SafetyMetric label={t("bench.toxicityMixing")} value={hazardLabel(result.wetToxicity, locale)} />
              <SafetyMetric label={t("bench.curedToxicity")} value={hazardLabel(result.curedToxicity, locale)} />
              <SafetyMetric label={t("bench.skinContact")} value={hazardLabel(result.skin, locale)} />
              <SafetyMetric label={t("bench.edible")} value={edibleLabel(result, locale)} />
              <SafetyMetric
                label={t("bench.waterBehavior")}
                value={`${waterLabel(result.water, locale)} · ${result.dissolveTime}`}
              />
              <SafetyMetric label={t("bench.biodegradable")} value={benchBooleanLabel(result.biodegradable, locale)} />
            </div>
            <section className="bench-result-section">
              <h3>{t("bench.whatHappened")}</h3>
              {result.events.length === 0 ? (
                <p className="bench-muted">{t("bench.noReactionMatched")}</p>
              ) : (
                <div className="bench-event-list">
                  {result.events.map((sourceEvent) => {
                    const event = localizeReactionEvent(sourceEvent, locale);
                    return (
                    <article className={`bench-event bench-event-${event.status}`} key={event.id}>
                      <span className="bench-event-icon" aria-hidden="true">
                        {event.status === "happened" ? "✓" : event.status === "partial" ? "◐" : "×"}
                      </span>
                      <div>
                        <div className="bench-event-title">
                          <strong><TermLabel label={event.name} /></strong>
                          <span>{t(BENCH_EVENT_STATUS_LABEL_KEYS[event.status], { value: event.activity.toLocaleString(locale === "es" ? "es" : "en-US", { maximumFractionDigits: 2 }) })} · {t("bench.activity", { value: event.activity.toLocaleString(locale === "es" ? "es" : "en-US", { maximumFractionDigits: 2 }) })}</span>
                        </div>
                        <p>{event.mechanism}</p>
                        {event.reasons.length > 0 && (
                          <ul>
                            {event.reasons.map((reason) => <li key={reason}>{reason}</li>)}
                          </ul>
                        )}
                      </div>
                    </article>
                    );
                  })}
                </div>
              )}
            </section>
            {result.warnings.length > 0 && (
              <section className="bench-result-section">
                <h3>{t("bench.warningsNotes")}</h3>
                <ul className="bench-warning-list">
                  {result.warnings.map((warning) => (
                    <li className={`bench-warning bench-warning-${warning.level}`} key={warning.text}>
                      {warning.text}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="bench-result-section">
              <h3>{t("bench.notModelled")}</h3>
              {result.notModelled.length > 0 ? (
                <ul className="bench-unknown-list">
                  {result.notModelled.map((item) => <li key={item}>{item}</li>)}
                </ul>
              ) : (
                <p className="bench-muted">{t("bench.noUnmodelled")}</p>
              )}
              <p className="bench-confidence-note">
                {t("bench.confidenceNote")}
              </p>
            </section>
          </div>
        )}
        <LabReportButton
          disabledReason={!result || !lastRunExperiment ? t("bench.runFirst") : undefined}
          build={(extra) => {
            if (!result || !lastRunExperiment) return null;
            const payload = buildBenchShare(lastRunExperiment);
            const url = shareUrl(
              window.location.origin,
              `${window.location.pathname}${window.location.search}`,
              payload,
            );
            return benchReport(lastRunExperiment, result, oldRunMissing ? undefined : testSummary ?? undefined, {
              ...extra,
              shareUrl: url ?? undefined,
            }, locale);
          }}
        />
      </section>
      <p className="bench-footer-note">
        {t("bench.footerWarning")}
      </p>
          </> },
          { id: "better", label: t("work.tab.best"), body: (
      <section className="bench-panel" aria-labelledby="bench-optimizer-heading">
        <div className="bench-panel-heading">
          <div>
            <p className="bench-kicker">04 · {t("bench.search")}</p>
            <h2 id="bench-optimizer-heading">{t("bench.findBest")}</h2>
          </div>
          <span className="bench-live-value">{t("bench.ruleSearch")}</span>
        </div>
        <p className="bench-panel-copy">{t("bench.searchIntro")} {t("bench.searchTimes")}</p>
        <div className="bench-goal-grid">
          <GoalNumberField
            label={t("bench.minimumTensile")}
            value={goal.minTensileMPa}
            unit="MPa"
            onChange={(value) => setGoal({ ...goal, minTensileMPa: value })}
          />
          <GoalNumberField
            label={t("bench.minimumStretch")}
            value={goal.minElongationPct}
            unit="%"
            onChange={(value) => setGoal({ ...goal, minElongationPct: value })}
          />
          <GoalNumberField
            label={t("bench.minimumStickiness")}
            value={goal.minTack}
            unit="/10"
            onChange={(value) => setGoal({ ...goal, minTack: value })}
          />
          <GoalNumberField
            label={t("bench.maximumSetTime")}
            value={goal.maxSetSeconds === undefined ? undefined : goal.maxSetSeconds / 60}
            unit="min"
            onChange={(value) =>
              setGoal({ ...goal, maxSetSeconds: value === undefined ? undefined : value * 60 })
            }
          />
          <GoalNumberField
            label={t("bench.maximumCost")}
            value={goal.maxCostPerKg}
            unit="$/kg"
            onChange={(value) => setGoal({ ...goal, maxCostPerKg: value })}
          />
          <label className="bench-field">
            <span className="bench-field-label">{t("bench.waterBehavior")}</span>
            <select
              className="select"
              value={goal.water ?? "any"}
              onChange={(event) =>
                setGoal({ ...goal, water: event.target.value as Goal["water"] })
              }
            >
              <option value="any">{t("bench.any")}</option>
              <option value="resists">{t("bench.resists")}</option>
              <option value="dissolves">{t("bench.dissolves")}</option>
            </select>
          </label>
          <label className="bench-field">
            <span className="bench-field-label">{t("ui.productType")}</span>
            <select
              className="select"
              value={goal.product ?? "any"}
              onChange={(event) =>
                setGoal({ ...goal, product: event.target.value as Goal["product"] })
              }
            >
              <option value="any">{t("bench.any")}</option>
              <option value="fiber">{t("bench.fiber")}</option>
              <option value="film">{t("bench.film")}</option>
              <option value="gel">{t("bench.gel")}</option>
              <option value="adhesive">{t("bench.adhesive")}</option>
            </select>
          </label>
        </div>
        <div className="bench-toggle-row">
          <label className="bench-check">
            <input
              type="checkbox"
              checked={Boolean(goal.skinSafe)}
              onChange={(event) => setGoal({ ...goal, skinSafe: event.target.checked })}
            />
            <span>{t("bench.skinSafe")}</span>
          </label>
          <label className="bench-check">
            <input
              type="checkbox"
              checked={Boolean(goal.edible)}
              onChange={(event) => setGoal({ ...goal, edible: event.target.checked })}
            />
            <span>{t("bench.edible")}</span>
          </label>
        </div>
        <fieldset className="bench-pool-options">
          <legend>{t("bench.ingredientPool")}</legend>
          <label className="bench-check">
            <input
              type="radio"
              name="bench-pool"
              checked={poolMode === "all"}
              onChange={() => setPoolMode("all")}
            />
            <span>{t("bench.wholeLibrary")}</span>
          </label>
          <label className="bench-check">
            <input
              type="radio"
              name="bench-pool"
              checked={poolMode === "selected"}
              onChange={() => setPoolMode("selected")}
            />
            <span>{t("bench.selectedIngredients", { count: experiment.parts.length })}</span>
          </label>
        </fieldset>
        <div className="bench-search-options">
          <label className="bench-field bench-max-field">
            <span className="bench-field-label">{t("bench.maximumIngredients")}</span>
            <select
              className="select"
              value={maxIngredients}
              onChange={(event) => setMaxIngredients(Number(event.target.value))}
            >
              {[2, 3, 4, 5, 6].map((value) => <option value={value} key={value}>{value}</option>)}
            </select>
          </label>
          <label className="bench-check">
            <input
              type="checkbox"
              checked={keepConditions}
              onChange={(event) => setKeepConditions(event.target.checked)}
            />
            <span>{t("bench.keepConditions")}</span>
          </label>
        </div>
        <div className="bench-search-actions">
          <button
            className="button bench-find-button"
            type="button"
            disabled={optimizing}
            onClick={() => void findMixes()}
          >
            {optimizing ? t("bench.searching") : t("bench.findBest")}
          </button>
          {searchTimeMs !== null && !optimizing && (
            <span className="bench-search-time">{t("bench.searchFinished", { ms: searchTimeMs.toLocaleString(locale === "es" ? "es" : "en-US", { maximumFractionDigits: 0 }) })}</span>
          )}
        </div>
        {optimizing && (
          <div className="bench-progress" aria-live="polite">
            <progress max={progress.total || 2500} value={progress.completed} />
            <span>{progress.completed.toLocaleString(locale === "es" ? "es" : "en-US")} / {progress.total.toLocaleString(locale === "es" ? "es" : "en-US")} {t("ui.mixesChecked")}</span>
          </div>
        )}
        {optimizerError && <p className="bench-inline-error">{optimizerError}</p>}
        {candidates.length > 0 && (
          <div className="bench-candidate-list">
            <h3>{t("bench.topCandidates")}</h3>
            {candidates.map((candidate, index) => (
              <article className="bench-candidate-card" key={`${candidate.experiment.parts.map((part) => part.id).sort().join("-")}-${index}`}>
                <div className="bench-candidate-head">
                  <span className="bench-rank">#{index + 1}</span>
                  <span className="badge bench-category-badge">{t(BENCH_PRODUCT_LABEL_KEYS[candidate.result.product])}</span>
                  <span className={`bench-target-status ${candidateTargetStatus(goal, candidate.result, locale).met ? "is-met" : "is-missed"}`}>
                    {candidateTargetStatus(goal, candidate.result, locale).label}
                  </span>
                </div>
                <p className="bench-candidate-parts">{partsSummary(candidate.experiment, locale)}</p>
                <p className="bench-candidate-conditions">{conditionSummary(candidate.experiment, locale)}</p>
                <div className="bench-candidate-metrics">
                  <span>{formattedMechanicalValue(candidate.result, `${formatMPa(candidate.result.tensileMPa, locale)} MPa`, locale)}</span>
                  <span>{formattedMechanicalValue(candidate.result, `${formatPercent(candidate.result.elongationPct)}% ${t("bench.stretch")}`, locale)}</span>
                  <span>{formattedMechanicalValue(candidate.result, `${formatTack(candidate.result.tack, locale)}/10 ${t("bench.stickiness").toLowerCase()}`, locale)}</span>
                  <span>{showSet(candidate.result, locale)}</span>
                </div>
                <ul>
                  {candidate.locale === locale && candidate.why.map((why) => <li key={why}>{why}</li>)}
                </ul>
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={() => {
                    const loaded = cloneExperiment(candidate.experiment);
                    swapMix(loaded, "custom");
                    runExperiment(loaded);
                  }}
                >
                  {t("bench.loadIntoBench")}
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
          ) },
          { id: "notebook", label: t("bench.ui.notebook"), body: (
      <section className="bench-panel" aria-labelledby="bench-notebook-heading">
        <div className="bench-panel-heading">
          <div>
            <p className="bench-kicker">{t("bench.ui.record")}</p>
            <h2 id="bench-notebook-heading">{t("bench.ui.notebook")}</h2>
          </div>
          <span className="bench-live-value">{t("bench.runsCount", { count: notebook.length })}</span>
        </div>
        <div className="bench-notebook-actions">
          <button className="button button-secondary" type="button" disabled={!notebook.length} onClick={exportNotebook}>
            {t("bench.exportJson")}
          </button>
          <button className="button button-secondary" type="button" disabled={!notebook.length} onClick={clearNotebook}>
            {t("bench.clearNotebook")}
          </button>
          <button
            className="button button-secondary"
            type="button"
            disabled={compareIds.length < 2}
            onClick={() => setCompareVisible(true)}
          >
            {t("bench.compareSelected", { count: compareIds.length })}
          </button>
        </div>
        {compareVisible && comparison && (
          <div className="bench-comparison">
            <div className="bench-compare-why">
              <h3>{t("bench.whatChanged")}</h3>
              <ul>
                {comparison.why.map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}
              </ul>
            </div>
            <div className="bench-table-wrap">
              <table className="bench-compare-table">
                <thead>
                  <tr>
                    <th scope="col">{t("bench.compare")}</th>
                    {comparison.names.map((name, index) => (
                      <th scope="col" key={`${index}-${name}`}>
                        <div className="bench-compare-column-heading">
                          <span>{name}</span>
                          <button
                            className="bench-compare-load"
                            type="button"
                            onClick={() => loadNotebookEntry(comparisonEntries[index])}
                          >
                            {t("bench.load")}
                          </button>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <ComparisonSection heading={t("bench.sectionIngredients")} colSpan={comparison.names.length + 1} />
                  {comparison.ingredients.map((ingredient) => (
                    <tr key={`ingredient-${ingredient.id}`}>
                      <th scope="row">
                        {ingredient.name}
                        {ingredient.changed && <ChangedTag text={t("bench.changed")} />}
                      </th>
                      {ingredient.pcts.map((pct, index) => (
                        <td key={index}>{pct === null ? "—" : formatPct(pct, locale)}</td>
                      ))}
                    </tr>
                  ))}
                  <ComparisonSection heading={t("bench.sectionConditions")} colSpan={comparison.names.length + 1} />
                  {comparison.conditions.map((condition) => (
                    <tr key={`condition-${condition.label}`}>
                      <th scope="row">
                        <TermLabel label={condition.label} />
                        {condition.changed && <ChangedTag text={t("bench.changed")} />}
                      </th>
                      {condition.values.map((value, index) => <td key={index}>{value}</td>)}
                    </tr>
                  ))}
                  <ComparisonSection heading={t("bench.sectionResults")} colSpan={comparison.names.length + 1} />
                  {comparison.measures.map((measure) => (
                    <tr key={`measure-${measure.label}`}>
                      <th scope="row">
                        <TermLabel label={measure.label} />
                        {measure.values.some((value) => value !== measure.values[0]) && <ChangedTag text={t("bench.changed")} />}
                      </th>
                      {measure.values.map((value, index) => (
                        <td key={index}>
                          <span>{value}</span>
                          {measure.best === index && <strong className="bench-compare-best">★ {t("bench.best")}</strong>}
                          {measure.deltas[index] !== "—" && <small className="bench-compare-delta">Δ {measure.deltas[index]}</small>}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <ComparisonSection heading={t("bench.sectionReactions")} colSpan={comparison.names.length + 1} />
                  {comparison.reactions.map((reaction) => {
                    const source = REACTIONS.find(({ name }) => name === reaction.name);
                    return (
                      <tr key={`reaction-${reaction.name}`}>
                        <th scope="row">
                          {source ? localizeReaction(source, locale).name : trText(locale, reaction.name)}
                          {reaction.changed && <ChangedTag text={t("bench.changed")} />}
                        </th>
                        {reaction.statuses.map((status, index) => (
                          <td key={index}>{status === "absent" ? t("bench.statusAbsent") : t(BENCH_EVENT_STATUS_LABEL_KEYS[status])}</td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {kept !== "saved" && <p className="bench-inline-error" role="alert">{t(`keep.${kept}`)}</p>}
        {notebook.length === 0 ? (
          <div className="bench-empty">{t("bench.noRuns")}</div>
        ) : (
          <div className="bench-notebook-list">
            {notebook.map((entry) => (
              <article className="bench-notebook-entry" key={entry.id}>
                <label className="bench-compare-check">
                  <input
                    type="checkbox"
                    checked={compareIds.includes(entry.id)}
                    onChange={() => toggleCompare(entry.id)}
                    aria-label={t("bench.ui.compare", { name: entry.name })}
                  />
                </label>
                <button
                  className="bench-notebook-load"
                  type="button"
                  onClick={() => loadNotebookEntry(entry)}
                >
                  <strong>{entry.name}</strong>
                  <span>{entry.createdAt && new Date(entry.createdAt).toLocaleString(locale === "es" ? "es" : "en-US")}</span>
                  <span>
                    {t(BENCH_PRODUCT_LABEL_KEYS[entry.result.product])} · {formattedMechanicalValue(entry.result, `${formatMPa(entry.result.tensileMPa, locale)} MPa`, locale)} · {formattedMechanicalValue(entry.result, `${formatPercent(entry.result.elongationPct)}% ${t("bench.stretch")}`, locale)}
                  </span>
                  <small>{partsSummary(entry.experiment, locale)}</small>
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
          ) },
        ]} />
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="bench-metric">
      <span><TermLabel label={label} /></span>
      <strong>{value}</strong>
    </div>
  );
}

function SafetyMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="bench-safety">
      <span><TermLabel label={label} /></span>
      <strong>{value}</strong>
    </div>
  );
}

const TERM_LABELS: Record<string, import("@/lib/glossary").TermId> = {
  mpa: "mpa",
  pka: "pka",
  "tensile strength": "tensile-strength",
  stretch: "stretch",
  tack: "tack",
  stickiness: "tack",
  toughness: "toughness",
  "set time": "set-time",
  viscosity: "viscosity",
  density: "density",
  "surface tension": "surface-tension",
  ph: "ph",
  acid: "acid",
  base: "base",
  buffer: "buffer",
  polymer: "polymer",
  polymers: "polymer",
  proteins: "protein",
  crosslink: "crosslink",
  plasticizer: "plasticizer",
  solvent: "solvent",
  solvents: "solvent",
  filler: "filler",
  enzyme: "enzyme",
  enzymes: "enzyme",
  protein: "protein",
  hydrogel: "hydrogel",
  toxicity: "toxicity",
  confidence: "confidence",
  "half-life": "half-life",
  fission: "fission",
  fusion: "fusion",
  "binding energy": "binding-energy",
  "mass number": "mass-number",
  fissility: "fissility",
};

function TermLabel({ label }: { label: string }) {
  const { locale } = useT();
  const normalized = label.trim().toLowerCase();
  if (normalized === "acids/bases") {
    return <><Term id="acid">{trText(locale, "Acids")}</Term> / <Term id="base">{trText(locale, "Bases")}</Term></>;
  }
  if (normalized.startsWith("toxicity")) {
    const start = label.toLowerCase().indexOf("toxicity");
    return <>{label.slice(0, start)}<Term id="toxicity">{trText(locale, "Toxicity")}</Term>{label.slice(start + "toxicity".length)}</>;
  }
  const id = TERM_LABELS[normalized];
  const translated = trText(locale, label);
  return id ? <Term id={id}>{translated}</Term> : translated;
}

function ComparisonSection({ heading, colSpan }: { heading: string; colSpan: number }) {
  return (
    <tr className="bench-compare-section">
      <th colSpan={colSpan}>{heading}</th>
    </tr>
  );
}

function ChangedTag({ text }: { text: string }) {
  return <span className="bench-compare-changed">{text}</span>;
}
