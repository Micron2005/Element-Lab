"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { changeUnit, cleanDesign, fromFile, LIMITS, toFile } from "@/lib/build/clean";
import { newDesign, newId } from "@/lib/build/doc";
import { addPart, patchPart } from "@/lib/build/edits";
import { keepLastGood, startEngine, type Engine, type Shapes } from "@/lib/build/engine";
import type { Fix } from "@/lib/build/fix";
import { makeSay } from "@/lib/build/format";
import { MATERIALS, isMaterial } from "@/lib/build/materials";
import { MIX, stockOf } from "@/lib/build/mixes";
import { FINE_KINDS, STARTER_KINDS } from "@/lib/build/parts";
import { HOME, resolveDesign, withFaults } from "@/lib/build/resolve";
import { STARTERS, starter } from "@/lib/build/starters";
import { makeStl, printPose } from "@/lib/build/stl";
import {
  BUILD_KEY, BUILD_OPEN_KEY, change, clearMix, deleteDesign, designIn, deviceShelf, listDesigns, loadDesign, peekMix, redo, saveDesign, startHistory, undo,
  type History, type SaveResult,
} from "@/lib/build/store";
import { loadTarget } from "@/lib/build/load";
import { runTest } from "@/lib/build/tests";
import type { Design, Msg, QuickKind, SavedMix, TestId, Vec } from "@/lib/build/types";
import { download, fileName } from "@/lib/download";
import { decodeShare, encodeShare, MAX_ENCODED_LENGTH, readShareHash, type SharePayload } from "@/lib/share";
import { stuffIn } from "@/lib/strong/judge";
import { takeOver } from "@/lib/handover";
import { insideOf, replaced } from "@/lib/replaced";
import { useT } from "../LocaleProvider";
import { useArrival } from "../useArrival";
import Workspace, { reveal, WorkBar } from "../Workspace";
import { useMeanwhile } from "../useMeanwhile";
import { useReducedMotion } from "../useReducedMotion";
import ShareButton from "../ShareButton";
import BuildView from "./BuildView";
import { PAINTS } from "./paint";
import type { ScenePart } from "./scene";
import SizesPanel from "./SizesPanel";
import StepsPanel, { type Chosen, type Edit } from "./StepsPanel";
import TestsPanel, { isWaiting } from "./TestsPanel";
import { paintedPart, toggleFace, useStrong } from "./useStrong";

interface Opening {
  design: Design;
  notice: { key: string; name?: string; bad?: boolean } | null;
  test: TestId;
  /** The part to show first, when it is not the first one. */
  part?: string;
}

const first = (design: Design, id?: string): Chosen => {
  const part = design.parts.find((item) => item.id === id) ?? design.parts[0];
  return { part: part?.id ?? "", step: part?.steps[0]?.id ?? "" };
};
/** Starts with a test that has something to say: a part that stands on end cannot be loaded, but it can be checked for fit. */
function openingTest({ parts, joins, tests }: Design): TestId {
  if (!parts.length) return "load";
  const kinds = parts.map((part) => part.steps[0]?.kind);
  const upright = parts.find((part) => part.id === tests.load.part)?.turn.some((turn) => Number(turn) % 180 !== 0);
  if (upright && joins.length) return "fit";
  if (kinds.some((kind) => ["bar", "plate", "bracket"].includes(kind))) return "load";
  return kinds.some((kind) => kind === "nozzle" || kind === "tank") ? "pressure" : "make";
}

/** Puts a Bench mix into a design, starting a fitting one when there is nothing to put it in. */
function withMix(design: Design, mix: SavedMix, say: (key: string) => string): Opening {
  if (design.mixes.length >= LIMITS.mixes) return { design, notice: { key: "build.opened.mixesFull", bad: true }, test: openingTest(design) };
  if (mix.use === "fluid") {
    const base = design.parts.length ? design : { ...starter("bottle", say), mixes: design.mixes };
    return { design: { ...base, mixes: [...base.mixes, mix], tests: { ...base.tests, spray: { ...base.tests.spray, fluid: MIX + mix.id } } }, notice: { key: "build.opened.fluid", name: mix.name }, test: "spray" };
  }
  // Always a new bar of its own: a mix must not quietly replace the material of a part already there.
  const made = design.parts.length < LIMITS.parts ? addPart({ ...design, mixes: [...design.mixes, mix] }, "bar", mix.name) : null;
  if (!made) return { design: { ...design, mixes: [...design.mixes, mix] }, notice: { key: "build.opened.material", name: mix.name }, test: "load" };
  const next = patchPart(made.design, made.part.id, { material: MIX + mix.id, making: "moulded" });
  return { design: { ...next, tests: { ...next.tests, load: { ...next.tests.load, part: made.part.id, staysOn: false, kg: 0.5 } } }, notice: { key: "build.opened.material", name: mix.name }, test: "load", part: made.part.id };
}

function open(say: (key: string) => string): Opening {
  const blank = newDesign(say("build.untitled"));
  try {
    const link = readShareHash(window.location.hash);
    if (link !== null) {
      const payload = decodeShare(link)?.payload;
      if (payload?.kind === "build") {
        const design = { ...payload.design, id: newId() };
        return { design, notice: { key: "build.opened.link" }, test: openingTest(design) };
      }
      return { design: blank, notice: { key: "build.opened.badLink", bad: true }, test: "load" };
    }
    const last = deviceShelf().getItem(BUILD_OPEN_KEY);
    const design = (last && loadDesign(deviceShelf(), last)) || blank;
    const mix = peekMix(deviceShelf());
    return mix ? withMix(design, mix, say) : { design, notice: null, test: openingTest(design) };
  } catch {
    return { design: blank, notice: null, test: "load" };
  }
}

export default function BuildDesk() {
  const { locale, t } = useT();
  const [opening] = useState(() => open(t));
  const [history, setHistory] = useState<History>(() => startHistory(opening.design));
  const design = history.now;
  const [chosen, setChosen] = useState<Chosen>(() => first(opening.design, opening.part));
  const [test, setTest] = useState<TestId>(opening.test);
  const [notice, setNotice] = useState(opening.notice);
  const [shapes, setShapes] = useState<Shapes | null>(null);
  const [fault, setFault] = useState("");
  const [picking, setPicking] = useState(false);
  const [saved, setSaved] = useState<{ design: Design | null; how: SaveResult }>({ design: opening.notice ? null : opening.design, how: "saved" });
  /** What another tab last saved for this same design. */
  const [theirs, setTheirs] = useState<Design | null>(null);
  /** A design waiting to be opened, because the present one could not be saved. */
  const [waiting, setWaiting] = useState<{ design: Design; why: SaveResult } | null>(null);
  const engine = useRef<Engine | null>(null);

  const say = useMemo(() => makeSay(t, locale === "es" ? "es" : "en-US", design.unit), [t, locale, design.unit]);
  // The shape builder's last word counts until it has answered for this design. If it stopped, its answers are old.
  const resolved = useMemo(() => withFaults(resolveDesign(design), fault ? {} : Object.assign({}, ...(shapes?.parts ?? []).map((part) => part.errors))), [design, shapes, fault]);
  const edit: Edit = useCallback((make, tag = "") => setHistory((now) => change(now, make(now.now), tag, Date.now())), []);
  const show = useCallback((next: Design) => {
    setWaiting(null);
    setHistory(startHistory(next));
    setChosen(first(next));
    setTest(openingTest(next));
    setPicking(false);
    setTheirs(null);
  }, []);
  /** Nothing typed is ever dropped: the present design is saved first, and if that fails the reader decides. */
  const openDesign = useCallback((next: Design) => {
    const why = !design.parts.length || (saved.design === design && saved.how === "saved") ? "saved" : safeSave(design);
    // Noting the save also refreshes the list of designs. An empty new design has nothing to keep yet.
    setSaved({ design: why === "saved" && !next.parts.length ? next : design, how: why });
    if (why === "saved") show(next);
    else setWaiting({ design: next, why });
  }, [design, saved, show]);

  const latest = useRef({ design, saved: saved.design, openDesign });
  useEffect(() => { latest.current = { design, saved: saved.design, openDesign }; }, [design, saved, openDesign]);
  // Another page made a design while this one was out of sight.
  useEffect(() => {
    const id = takeOver("build");
    const sent = id && id !== latest.current.design.id ? loadDesign(deviceShelf(), id) : null;
    if (sent) latest.current.openDesign(sent);
  }, []);

  // A mix or a link is taken once: a reload must not add it again.
  useEffect(() => {
    // The page can still be here from an earlier visit, so a mix may arrive long after it first opened.
    const take = () => {
      const mix = peekMix(deviceShelf());
      clearMix(deviceShelf());
      const now = latest.current.design;
      if (!mix || now.mixes.some((item) => item.id === mix.id)) return;
      const next = withMix(now, mix, t);
      setHistory((history) => change(history, next.design, "", Date.now()));
      setNotice(next.notice);
      setTest(next.test);
      if (next.part) setChosen(first(next.design, next.part));
    };
    take();
    if (readShareHash(window.location.hash) !== null) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    const other = (event: StorageEvent) => {
      if (event.key === BUILD_KEY) setTheirs(designIn(event.newValue, design.id));
    };
    // A link opened while this page is already here only changes the address.
    const address = () => {
      const link = readShareHash(window.location.hash);
      if (link === null) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      const payload = decodeShare(link)?.payload;
      setNotice(payload?.kind === "build" ? { key: "build.opened.link" } : { key: "build.opened.badLink", bad: true });
      if (payload?.kind === "build") latest.current.openDesign({ ...payload.design, id: newId() });
    };
    window.addEventListener("storage", other);
    window.addEventListener("hashchange", address);
    return () => { window.removeEventListener("storage", other); window.removeEventListener("hashchange", address); };
  }, [t, design.id]);

  useEffect(() => {
    if (saved.design === design || (!design.parts.length && saved.design === null)) return;
    const timer = window.setTimeout(() => setSaved({ design, how: safeSave(design) }), 400);
    return () => window.clearTimeout(timer);
  }, [design, saved]);
  // Closing the page inside that moment must not lose the last change.
  useEffect(() => {
    const leave = () => { if (saved.design !== design && design.parts.length) safeSave(design); };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
    };
  }, [design, saved]);

  // Nor must going to another tool, which closes no page. What was thrown away on purpose is no longer `design` by then.
  useEffect(() => () => {
    const last = latest.current;
    if (last.saved !== last.design && last.design.parts.length) setSaved({ design: last.design, how: safeSave(last.design) });
  }, []);
  useMeanwhile(design.id, (key) => loadDesign(deviceShelf(), key), setTheirs);

  useEffect(() => {
    let made: Engine | null = null;
    try {
      made = startEngine((next) => setShapes((before) => keepLastGood(before, next)), setFault);
    } catch (error) {
      queueMicrotask(() => setFault(String(error)));
    }
    engine.current = made;
    return () => {
      made?.stop();
      engine.current = null;
    };
  }, []);
  const needContacts = test === "fit";
  useEffect(() => {
    if (design.parts.length) engine.current?.build(design, needContacts);
  }, [design, needContacts]);

  // Another tab changed something: only worth a word when it was this design.
  const otherVersion = useMemo(() => (theirs && JSON.stringify(theirs) !== JSON.stringify(cleanDesign(design)) ? theirs : null), [theirs, design]);

  const contacts = shapes?.design === design ? shapes.contacts : null;
  const { state: strong, id: strongId, seek, find } = useStrong(test === "load", design, resolved, shapes);
  // What the real shapes say of cuts in a tank that the making test cannot follow by itself.
  const opens = useMemo(() => (shapes?.design === design ? Object.assign({}, ...shapes.parts.map((part) => part.opens ?? {})) as Record<string, boolean> : undefined), [shapes, design]);
  // What each finished shape says about making it. While new shapes are on their way the last reading stands, so the result does not flicker.
  const facts = useMemo(() => Object.fromEntries((shapes?.parts ?? []).flatMap((part) => (part.facts && part.volume !== undefined ? [[part.id, part.facts] as const] : []))), [shapes]);
  const report = useMemo(() => runTest(design, test, contacts, resolved, strong.solved, strong.asked, opens, facts), [design, test, contacts, resolved, strong.solved, strong.asked, opens, facts]);
  const seeks = seek(report);
  const look = useRef(find);
  useEffect(() => { look.current = find; });
  useEffect(() => {
    if (!seeks) return;
    const timer = window.setTimeout(() => look.current(), 700);
    return () => window.clearTimeout(timer);
  }, [seeks, strongId]);
  const [paints, setPaints] = useState(true);
  /** Which faces the next taps on the picture choose. */
  const [asking, setChoosing] = useState<"held" | "where" | null>(null);
  const { load } = design.tests;
  const choosing = test === "load" && asking && load[asking] === "picked" ? asking : null;
  const calm = useReducedMotion();
  /** Whether the last thing was done with keys. Faces are chosen by tapping the picture, so it is only brought into view for someone who taps. */
  const byKeys = useRef(false);
  const chooseBar = useRef<HTMLDivElement>(null);
  const middle = useRef<HTMLDivElement>(null);
  /** What a key was last pressed on, and how far down the window it was then. */
  const keyed = useRef<{ on: HTMLElement; top: number } | null>(null);
  const desk = useRef<HTMLDivElement>(null);
  // Choosing, and a result that comes or goes, change what is shown above the settings. For someone using keys, what they are on stays
  // where it was in the window: some browsers see to that themselves, Safari does not.
  const steady = useCallback(() => {
    const was = keyed.current;
    if (!byKeys.current || !was || !was.on.isConnected || document.activeElement !== was.on) return;
    const moved = was.on.getBoundingClientRect().top - was.top;
    if (Math.abs(moved) > 1) window.scrollBy({ top: moved, behavior: "instant" });
  }, []);
  useLayoutEffect(steady, [choosing, steady]);
  useEffect(() => {
    const all = desk.current;
    if (!all || typeof ResizeObserver === "undefined") return;
    // Whatever gets taller or shorter makes the whole desk do so, and this is told before the page is drawn again.
    const watch = new ResizeObserver(steady);
    watch.observe(all);
    // After scrolling, where it is now is where it should stay.
    const scrolled = () => { const was = keyed.current; if (was?.on.isConnected) was.top = was.on.getBoundingClientRect().top; };
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => { watch.disconnect(); window.removeEventListener("scroll", scrolled); };
  }, [steady]);
  useEffect(() => {
    if (!choosing) return;
    const bar = chooseBar.current;
    // On a narrow page the bar lies over the bottom of the window instead of pushing the page down. Nothing in use may end up under it.
    // It stands a little above the bottom of the window: what it takes away from the window is counted from its top down.
    const over = bar && getComputedStyle(bar).position === "fixed" ? Math.max(bar.offsetHeight, window.innerHeight - bar.getBoundingClientRect().top) + 24 : 0;
    if (!bar || !over) {
      if (!byKeys.current) middle.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
      return;
    }
    const [page, body] = [document.documentElement, document.body];
    page.style.scrollPaddingBottom = `${over}px`;
    // Room below the last thing on the page, so that it too can be brought up from under the bar.
    body.style.paddingBottom = `${(parseFloat(getComputedStyle(body).paddingBottom) || 0) + over}px`;
    const clear = (on: EventTarget | null) => {
      if (!(on instanceof HTMLElement) || on === body || bar.contains(on)) return;
      const [it, covered] = [on.getBoundingClientRect(), bar.getBoundingClientRect()];
      if (it.bottom > covered.top - 8 && it.top < covered.bottom) window.scrollBy({ top: it.bottom - covered.top + 16, behavior: calm ? "auto" : "smooth" });
    };
    const onFocus = (event: FocusEvent) => clear(event.target);
    document.addEventListener("focusin", onFocus);
    if (!byKeys.current) middle.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
    else clear(document.activeElement);
    return () => {
      document.removeEventListener("focusin", onFocus);
      page.style.scrollPaddingBottom = "";
      body.style.paddingBottom = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choosing]);
  /** Ends the choosing from beside the picture, and goes back to where it was started. The button that was pressed goes away, so what is in use moves first. */
  const doneChoosing = () => {
    const back = document.getElementById(`build-pick-${choosing}`);
    setChoosing(null);
    back?.focus({ preventScroll: true });
    back?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
  };
  const errors = useMemo(() => {
    const out: Record<string, Msg> = {};
    for (const part of shapes?.parts ?? []) Object.assign(out, part.errors);
    const live = new Set(design.parts.flatMap((part) => part.steps.map((step) => step.id)));
    for (const id of Object.keys(out)) if (!live.has(id)) delete out[id];
    for (const part of resolved.parts) Object.assign(out, part.errors);
    return out;
  }, [shapes, design, resolved]);
  const volumes = useMemo(() => new Map((shapes?.parts ?? []).flatMap((part) => (part.volume === undefined ? [] : [[part.id, part.volume] as const]))), [shapes]);
  const areas = useMemo(() => new Map((shapes?.parts ?? []).flatMap((part) => (part.volume === undefined || !part.facts ? [] : [[part.id, part.facts.area] as const]))), [shapes]);
  const sceneParts = useMemo<ScenePart[]>(() => (shapes?.parts ?? []).flatMap((shape) => {
    const part = resolved.byId.get(shape.id);
    if (!part || !shape.mesh.triangles.length) return [];
    const material = part.part.material;
    return [{ id: shape.id, key: shape.key, mesh: shape.mesh, pose: part.pose, see: !part.part.hidden, colour: part.part.colour ?? (isMaterial(material) ? MATERIALS[material].colour : stockOf(design, part.part)?.colour ?? "#c79be0"), finish: { of: isMaterial(material) ? material : "plastic", making: part.part.making, up: part.part.up, grain: part.part.grain, dyed: Boolean(part.part.colour) } }];
  }), [shapes, resolved, design]);
  const marked = report.verdict === "fail" ? report.findings.filter((item) => item.level === "fail" && item.place).sort((a, b) => Number(a.id === "droop") - Number(b.id === "droop") || (b.used ?? 0) - (a.used ?? 0))[0] : undefined;
  const loaded = test === "load" && report.headline.key !== "build.load.none" ? loadTarget(design, resolved)?.id : undefined;
  const painted = useMemo(() => {
    const part = sceneParts.find((item) => item.id === loaded);
    return part?.see && (choosing || paints) ? paintedPart(design, part, strong, choosing) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneParts, loaded, design, strong.solved, strong.asked, choosing, paints]);
  const viewParts = useMemo(() => (painted ? sceneParts.map((part) => (part.id === painted.part.id ? painted.part : part)) : sceneParts), [sceneParts, painted]);
  // The line about the colours, under the picture. Every change to the design takes the result away for a few seconds, and this line with it:
  // in one column the sizes lie below it, and the button just tapped would jump up and come back. So the line stays while the new sums are done,
  // with the room of its words kept.
  const coloursShown = test === "load" && Boolean(strong.solved || choosing) && !(strong.solved && "trouble" in strong.solved && !choosing);
  // On their way: the shapes of the changed design, or the sums about them.
  const coloursAwaited = !coloursShown && loaded !== undefined && !strong.solved
    && ((shapes?.design !== design && !fault) || (strong.asked !== null && !(strong.asked.lasting && strong.asked.stock.longTerm === null)));
  const legend = (ramp: boolean) => (
    <ul className="build-legend">
      {ramp && <li><span className="build-ramp" style={{ background: PAINTS.ramp }} aria-hidden="true" /><span>{t("build.strong.legend.none")} → {t("build.strong.legend.all")}</span></li>}
      <li><span className="build-swatch" style={{ background: PAINTS.held }} aria-hidden="true" />{t("build.strong.legend.held")}</li>
      <li><span className="build-swatch" style={{ background: PAINTS.pushed }} aria-hidden="true" />{t("build.strong.legend.pushed")}</li>
    </ul>
  );
  // Whichever of the three lines about the bend comes with a result, and however it wraps: all three hold their room, unseen.
  const bendLines = [t("build.strong.legend.flat"), t("build.strong.legend.true"), t("build.strong.legend.times", { n: (1000).toLocaleString(locale) })];
  const coloursKept = paints && !choosing && loaded !== undefined && !resolved.byId.get(loaded)?.part.hidden;
  const mark: Vec | null = choosing ? null : marked?.place ? painted?.move(marked.place) ?? marked.place : null;

  const link = useMemo(() => encodeShare({ v: 1, kind: "build", design }), [design]);
  const share = useCallback((): SharePayload => ({ v: 1, kind: "build", design }), [design]);
  const total = useMemo(() => {
    let grams = 0;
    for (const part of design.parts) {
      const density = stockOf(design, part)?.density;
      const volume = volumes.get(part.id);
      if (part.hidden) continue;
      if (!density || volume === undefined) return null;
      grams += (stuffIn(part, volume, areas.get(part.id)) / 1000) * density;
    }
    return grams;
  }, [design, volumes, areas]);

  async function downloadWhole() {
    try {
      const pieces = await engine.current!.weld(design);
      download(fileName(design.name, ".stl"), makeStl(pieces.map((mesh) => ({ mesh, pose: HOME }))), "model/stl");
    } catch (error) {
      setFault(error instanceof Error ? error.message : String(error));
    }
  }
  function add(kind: QuickKind) {
    const made = addPart(design, kind, t(`build.kind.${kind}`));
    edit(() => made.design);
    setChosen({ part: made.part.id, step: made.part.steps[0].id });
    if (!design.parts.length) setTest(openingTest(made.design));
    // Beside the picture there is room to leave the list open for the next one.
    if (window.innerWidth < 1000) setPicking(false);
    reveal("build-sizes-title");
  }
  function pickPart(id: string) {
    setChosen({ part: id, step: design.parts.find((part) => part.id === id)?.steps[0]?.id ?? "" });
    reveal("build-sizes-title");
  }
  const current: Chosen = design.parts.some((part) => part.id === chosen.part) ? chosen : first(design);
  const saving = saved.design !== design && design.parts.length > 0;

  const picker = (
    <>
      {[false, true].map((fine) => (
        <div key={String(fine)} className="build-pickers">
          <h3>{t(fine ? "build.kinds.fine" : "build.kinds.plain")}</h3>
          <ul className="build-picker">
            {STARTER_KINDS.filter((kind) => FINE_KINDS.includes(kind) === fine).map((kind) => (
              <li key={kind}><button type="button" disabled={design.parts.length >= LIMITS.parts} onClick={() => add(kind)}><strong>{t(`build.kind.${kind}`)}</strong><span>{t(`build.kind.${kind}.for`)}</span></button></li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );

  useArrival(({ start, open: id }) => {
    const example = STARTERS.find((item) => item === start);
    const kept = id ? loadDesign(deviceShelf(), id) : null;
    if (start === "new") openDesign(newDesign(t("build.untitled")));
    else if (example) openDesign({ ...starter(example, t), mixes: design.mixes });
    else if (kept && kept.id !== design.id) openDesign(kept);
    else if (id && !kept) setNotice({ key: "mine.gone", bad: true });
  });
  const notes = (
    <>
      {notice && (
        <div className={`share-banner${notice.bad ? " share-banner-invalid" : ""}`} role="status">
          <div className="share-banner-copy"><p>{t(notice.key, { name: notice.name ?? "" })}</p></div>
          <button type="button" className="share-banner-close" aria-label={t("build.dismiss")} onClick={() => setNotice(null)}><span aria-hidden="true">×</span></button>
        </div>
      )}
      {otherVersion && (
        <div className="share-banner" role="status">
          <div className="share-banner-copy"><p>{t("build.save.elsewhere")}</p></div>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => { edit(() => otherVersion); setTheirs(null); }}>{t("build.save.useOther")}</button>
          <button type="button" className="share-banner-close" aria-label={t("build.dismiss")} onClick={() => setTheirs(null)}><span aria-hidden="true">×</span></button>
        </div>
      )}
      {waiting && (
        <div className="share-banner share-banner-invalid" role="alert">
          <div className="share-banner-copy"><p>{t("build.leave", { name: design.name })} {t(`build.save.${waiting.why}`)}</p></div>
          <button type="button" className="button button-primary share-banner-action" onClick={() => { download(fileName(design.name, ".build.json"), toFile(design), "application/json"); show(waiting.design); }}>{t("build.leave.download")}</button>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => show(waiting.design)}>{t("build.leave.anyway")}</button>
          <button type="button" className="button button-secondary share-banner-action" onClick={() => setWaiting(null)}>{t("build.leave.stay")}</button>
        </div>
      )}
      {fault && <p className="build-problem build-problem-box" role="alert">{t("build.fault.shapes", { detail: fault })}</p>}
    </>
  );
  const files = (
    <Files onWhole={() => void downloadWhole()} design={design} shapes={shapes} onOpen={openDesign} onNew={() => openDesign(newDesign(t("build.untitled")))} saved={saved.design}>
      {design.parts.length > 0 && <ShareButton build={share} label={t("build.share")} disabledReason={link.length > MAX_ENCODED_LENGTH ? t("build.share.long") : undefined} />}
    </Files>
  );

  return (
    <div className="build" ref={desk} onPointerDownCapture={() => { byKeys.current = false; }} onKeyDownCapture={(event) => { byKeys.current = true; if (event.target instanceof HTMLElement) keyed.current = { on: event.target, top: event.target.getBoundingClientRect().top }; }}>
      {design.parts.length === 0 && notes}
      {design.parts.length === 0 ? (
        <section className="panel build-start" aria-labelledby="build-start-title">
          <h2 id="build-start-title">{t("build.start.title")}</h2>
          <p>{t("build.start.copy")}</p>
          {picker}
          <h3>{t("build.start.examples")}</h3>
          <ul className="build-picker">
            {STARTERS.map((id) => <li key={id}><button type="button" onClick={() => openDesign({ ...starter(id, t), mixes: design.mixes })}><strong>{t(`build.starter.${id}`)}</strong><span>{t(`build.starter.${id}.copy`)}</span></button></li>)}
          </ul>
        </section>
      ) : (
        <Workspace start="design" stageLabel={t("build.view.label")} addLabel={t("build.add")} add={picking ? picker : undefined} notes={notes}
          bar={
            <WorkBar id="build-name" label={t("build.name")} name={design.name} max={LIMITS.name} onName={(name) => edit((now) => ({ ...now, name }), "name")} back={history.past.length > 0} forth={history.future.length > 0} onBack={() => setHistory(undo)} onForth={() => setHistory(redo)}
              saved={saving ? t("build.saving") : saved.how === "saved" ? t("build.saved") : t(`build.save.${saved.how}`)} bad={saved.how !== "saved"}>
              <button type="button" className="button button-primary" aria-expanded={picking} onClick={() => setPicking(!picking)}>{t(picking ? "build.add.close" : "build.add")}</button>
              <label className="sr-only" htmlFor="build-unit">{t("build.unit.choose")}</label>
              <select id="build-unit" className="select" value={design.unit} onChange={(event) => edit((now) => changeUnit(now, event.target.value === "in" ? "in" : "mm"))}>
                <option value="mm">{t("build.unit.mm")}</option>
                <option value="in">{t("build.unit.in")}</option>
              </select>
            </WorkBar>
          }
          stage={
            <>
              {choosing && (
                <div className="build-choose" ref={chooseBar}>
                  <p className="build-hint">{t("build.test.pick.below", { part: resolved.byId.get(loaded ?? "")?.part.name ?? "" })} {t("build.test.pick.count", { n: load[choosing === "held" ? "heldAt" : "whereAt"]?.length ?? 0 })}</p>
                  <button type="button" className="button button-primary" onClick={doneChoosing}>{t("build.test.pick.back")}</button>
                </div>
              )}
              <BuildView parts={viewParts} selected={current.part} onSelect={pickPart} onSpot={choosing ? ({ part, at }) => {
                const shape = shapes?.parts.find((item) => item.id === part);
                const key = choosing === "held" ? "heldAt" : "whereAt";
                if (part === loaded && shape) edit((now) => ({ ...now, tests: { ...now.tests, load: { ...now.tests.load, [key]: toggleFace(shape.mesh, now.tests.load[key] ?? [], at) } } }));
              } : undefined} mark={mark} sags={marked?.id === "droop"} working={shapes?.design !== design && !fault} unit={design.unit} />
              {(coloursShown || coloursAwaited) && (
                <div className="build-paint">
                  {!choosing && <label className="build-tick"><input type="checkbox" checked={paints} onChange={(event) => setPaints(event.target.checked)} />{t("build.strong.show")}</label>}
                  <div className="build-paint-room">
                    {coloursKept && bendLines.map((line) => <div key={line} aria-hidden="true">{legend(true)}<p className="build-hint">{line}</p></div>)}
                    {painted && (
                      <div>
                        {legend(!choosing)}
                        {!choosing && <p className="build-hint">{painted.times === 0 ? t("build.strong.legend.flat") : painted.times === 1 ? t("build.strong.legend.true") : t("build.strong.legend.times", { n: painted.times.toLocaleString(locale) })}</p>}
                      </div>
                    )}
                  </div>
                </div>
              )}
              {total !== null && design.parts.length > 1 && <p className="build-hint">{t("build.part.weight")}: {say(total >= 1000 ? { key: "build.unit.kg", vars: { n: total / 1000 } } : { key: "build.unit.g", vars: { n: total } })}</p>}
            </>
          }
          tabs={[
            { id: "design", label: t("work.tab.design"), body: <>
            <SizesPanel design={design} resolved={resolved} errors={errors} chosen={current} onChoose={setChosen} edit={edit} say={say} volumes={volumes} areas={areas} />
            <StepsPanel design={design} resolved={resolved} errors={errors} chosen={current} onChoose={setChosen} edit={edit} say={say} />
            </> },
            { id: "test", label: t("build.test.title"), about: `${t("build.test.title")}: ${t(`build.test.${test}`)}`, mark: isWaiting(report) ? undefined : { tone: report.verdict === "pass" ? "good" : report.verdict === "fail" ? "bad" : "warn", words: t(`build.test.verdict.${report.verdict}`) }, body: <TestsPanel design={design} resolved={resolved} test={test} onTest={setTest} report={report} edit={edit} say={say} strong={strong} choosing={choosing} onChoose={setChoosing} onFix={(fix: Fix) => edit(() => fix.design)} /> },
            { id: "file", label: t("work.tab.file"), body: files },
          ]} />
      )}
      {design.parts.length === 0 && files}
    </div>
  );
}

function safeSave(design: Design): SaveResult {
  try {
    return saveDesign(deviceShelf(), design, Date.now());
  } catch {
    return "blocked";
  }
}

function Files({ design, shapes, onWhole, onOpen, onNew, saved, children }: { design: Design; shapes: Shapes | null; onWhole: () => void; onOpen: (design: Design) => void; onNew: () => void; saved: Design | null; children: React.ReactNode }) {
  const { t } = useT();
  const [problem, setProblem] = useState(false);
  const [lost, setLost] = useState<string[]>([]);
  const [sure, setSure] = useState("");
  const [gone, setGone] = useState(0);
  // Read again after each save or delete.
  const list = useMemo(() => {
    void saved;
    void gone;
    try {
      return listDesigns(deviceShelf());
    } catch {
      return [];
    }
  }, [saved, gone]);
  const resolved = useMemo(() => resolveDesign(design), [design]);
  const ready = shapes?.design === design ? shapes.parts.filter((part) => part.volume !== undefined && part.mesh.triangles.length) : [];
  const isReady = (id: string) => ready.some((shape) => shape.id === id);
  const visible = resolved.parts.filter((part) => !part.part.hidden);
  // A file of the whole design must not quietly leave a part out.
  const whole = visible.length > 1 && visible.every((part) => isReady(part.id));

  async function upload(file: File | undefined) {
    if (!file) return;
    const text = file.size > 2_000_000 ? "" : await file.text().catch(() => "");
    const found = fromFile(text);
    setProblem(!found);
    setLost(found ? replaced(insideOf(text), found) : []);
    // Always a copy: another tab may hold a newer save of the same one.
    if (found) onOpen({ ...found, id: newId() });
  }

  return (
    <section className="panel build-files" aria-labelledby="build-files-title">
      <h2 id="build-files-title">{t("build.files")}</h2>
      <div className="build-row">
        {design.parts.length > 0 && <button type="button" className="button button-secondary" onClick={onNew}>{t("build.files.new")}</button>}
        {design.parts.length > 0 && <button type="button" className="button button-secondary" onClick={() => download(fileName(design.name, ".build.json"), toFile(design), "application/json")}>{t("build.files.download")}</button>}
        <label className="button button-secondary build-upload"><input type="file" accept=".json,application/json" onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />{t("build.files.upload")}</label>
        {children}
      </div>
      {lost.length > 0 && <p className="build-problem" role="alert">{t("build.files.replaced", { count: lost.length, list: lost.slice(0, 8).join(", ") + (lost.length > 8 ? "…" : "") })}</p>}
      {problem && <p className="build-problem" role="alert">{t("build.files.bad")}</p>}
      {design.parts.length > 0 && (
        <>
          <div className="build-row">
            {ready.map((shape) => {
              const part = resolved.byId.get(shape.id)!;
              return <button key={shape.id} type="button" className="button button-secondary" onClick={() => download(fileName(part.part.name, ".stl"), makeStl([{ mesh: shape.mesh, pose: printPose(part.part.making === "printed" ? part.part.up : "z") }], true), "model/stl")}>{t("build.files.stl", { name: part.part.name })}</button>;
            })}
            {whole && <button type="button" className="button button-secondary" onClick={onWhole}>{t("build.files.stlAll")}</button>}
          </div>
          {shapes?.design === design && visible.length > 1 && !whole && <p className="build-hint">{t("build.files.stlFix", { names: visible.filter((part) => !isReady(part.id)).map((part) => part.part.name).join(", ") })}</p>}
          <p className="build-hint">{t("build.files.stlNote")}</p>
        </>
      )}
      <h3>{t("build.files.mine")}</h3>
      {list.length === 0 ? <p className="build-hint">{t("build.files.none")}</p> : (
        <ul className="build-list">
          {list.map((item) => (
            <li key={item.id}>
              <button type="button" className="button button-secondary" disabled={item.id === design.id} onClick={() => {
                const found = loadDesign(deviceShelf(), item.id);
                if (found) onOpen(cleanDesign(found) ?? found);
                else setProblem(true);
              }}>{t("build.files.open", { name: item.name })}{item.id === design.id ? ` (${t("build.files.now")})` : ""}</button>
              {item.id !== design.id && (
                <button type="button" className="button button-secondary" aria-label={sure === item.id ? `${t("build.files.confirm")}: ${item.name}` : t("build.files.delete", { name: item.name })} onBlur={() => setSure("")} onClick={() => {
                  if (sure !== item.id) return setSure(item.id);
                  deleteDesign(deviceShelf(), item.id);
                  setSure("");
                  setGone(gone + 1);
                }}>{sure === item.id ? t("build.files.confirm") : "×"}</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
