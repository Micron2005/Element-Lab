"use client";

import { useMemo, useState } from "react";
import { flowAt, fluidOf, lossesAt, pushOf, topBar } from "@/lib/machine/flow";
import { nameOf, show, through, misfit } from "@/lib/machine/train";
import type { Answer, Flow, Machine, Msg, Shaft } from "@/lib/machine/types";
import { showAmount } from "@/lib/motion/format";
import type { Finding } from "@/lib/motion/types";
import { Shades } from "../circuit/shades";
import { useT } from "../LocaleProvider";
import { Driver, End, H, Hose, Part, Source, Valve, W, Work } from "./real";

/** One part after the other, from what drives it to the work. Each opens its own settings. */
export default function Picture({ machine, say, answer, onOpen }: { machine: Machine; say: (message: Msg) => string; answer: Answer | null; onOpen: (id: string) => void }) {
  const { t } = useT();
  const [runs, setRuns] = useState(false);
  return (
    <section className="panel machine-view" aria-labelledby="machine-view-title">
      <Shades />
      <div className="machine-view-top">
        <h2 id="machine-view-title">{t("machine.view.title")}</h2>
        <button type="button" className="button button-secondary machine-run" onClick={() => setRuns(!runs)}>{t(runs ? "machine.view.stop" : "machine.view.run")}</button>
      </div>
      {machine.kind === "flows" ? <Pipe flow={machine.flow} say={say} answer={answer} onOpen={onOpen} runs={runs} /> : <Train machine={machine} say={say} answer={answer} onOpen={onOpen} runs={runs} />}
      {machine.kind === "moves" && <p className="build-hint">{t("machine.view.about")}</p>}
    </section>
  );
}

function Card({ name, value, used, runs, onOpen, children }: { name: string; value?: string; used?: Finding; runs: boolean; onOpen: () => void; children: React.ReactNode }) {
  const { t } = useT();
  return (
    <li className={`machine-card${used && used.level !== "ok" ? ` is-${used.level}` : ""}${runs ? " is-running" : ""}`}>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">{children}</svg>
      <button type="button" aria-label={t("machine.view.open", { name })} onClick={onOpen}>{name}</button>
      {value && <span>{value}</span>}
      {used?.used !== undefined && used.used > 0 && used.used < 9 && <em>{t("build.test.used", { percent: Math.round(used.used * 100) })}</em>}
    </li>
  );
}
const worse = (a: Finding | undefined, b: Finding) => (!a || (b.used ?? 0) > (a.used ?? 0) ? b : a);

function Train({ machine, say, answer, onOpen, runs }: { machine: Machine; say: (message: Msg) => string; answer: Answer | null; onOpen: (id: string) => void; runs: boolean }) {
  const { t } = useT();
  const { links, source, work } = machine;
  const between = answer?.between.length ? answer.between : null;
  // Speeds of the job, whatever is being tested.
  const job = useMemo(() => (misfit(machine) ? null : through(machine)), [machine]);
  const top = job ? Math.max(1e-9, ...job.map((shaft) => (shaft.turns ? shaft.rpm : 0))) : 1;
  /** Seconds for one turn on the screen: the fastest one takes 1.6. */
  const turn = (shaft: Shaft | undefined) => (shaft?.turns && shaft.rpm > 0 ? (1.6 * top) / shaft.rpm : 0);
  const used = new Map<number, Finding>();
  for (const item of answer?.findings ?? []) { const at = /^(-?\d+)/.exec(item.id); if (at) used.set(Number(at[1]), worse(used.get(Number(at[1])), item)); }
  const after = (k: number) => (between?.[k] ? t("machine.view.after", { value: say(show(between[k])) }) : undefined);
  return (
    <ul className="machine-cards">
      <Card name={say({ key: `machine.source.${source.kind}` })} value={after(0)} used={used.get(-1)} runs={runs} onOpen={() => onOpen("source")}><Driver kind={source.kind} turn={turn(job?.[0])} /></Card>
      {links.map((link, k) => <Card key={link.id} name={say(nameOf(machine, k))} value={after(k + 1)} used={used.get(k)} runs={runs} onOpen={() => onOpen(link.id)}><Part link={link} into={turn(job?.[k])} out={turn(job?.[k + 1])} /></Card>)}
      <Card name={t(`machine.work.${work.kind}`)} runs={runs} onOpen={() => onOpen("work")}>
        <Work kind={work.kind} turn={turn(job?.[job.length - 1])} />
      </Card>
    </ul>
  );
}

function Pipe({ flow, say, answer, onOpen, runs }: { flow: Flow; say: (message: Msg) => string; answer: Answer | null; onOpen: (id: string) => void; runs: boolean }) {
  const { locale, t } = useT();
  const parts = useMemo(() => {
    const fluid = fluidOf(flow);
    if (!fluid || fluid.blocked) return null;
    const q = flowAt(flow, fluid, 0);
    return { top: q > 0 ? pushOf(flow, fluid, 0, q) / 1e5 : topBar(flow, fluid), lost: lossesAt(flow, fluid, Math.max(q, 1e-15)), runs: q > 1e-12 };
  }, [flow]);
  const bar = (pa: number) => showAmount({ n: Math.max(0, pa / 1e5), u: "bar" }, locale === "es" ? "es" : "en-US");
  const takes = (part: "hose" | "valve") => (parts ? t("machine.flow.eaten", { bar: bar(parts.lost[part]) }) : undefined);
  const found = (id: string) => answer?.findings.find((item) => item.id === id);
  const name = (part: string) => say({ key: `machine.flow.part.${part}` });
  const wet = runs && !!parts?.runs;
  return (
    <ul className="machine-cards">
      <Card name={name("source")} value={parts ? t("machine.flow.at", { bar: bar(parts.top * 1e5) }) : undefined} used={found("tank")} runs={wet} onOpen={() => onOpen("source")}>
        <Source kind={flow.source} wet={wet} />
      </Card>
      <Card name={name("hose")} value={takes("hose")} used={[found("hose"), found("knock")].reduce<Finding | undefined>((a, b) => (b ? worse(a, b) : a), undefined)} runs={wet} onOpen={() => onOpen("line")}><Hose /></Card>
      {flow.valve > 0 && <Card name={name("valve")} value={takes("valve")} runs={wet} onOpen={() => onOpen("line")}><Valve /></Card>}
      <Card name={name("end")} value={parts ? t("machine.flow.at", { bar: bar(Math.max(0, parts.top * 1e5 - parts.lost.hose - parts.lost.valve)) }) : undefined} runs={wet} onOpen={() => onOpen("end")}>
        <End kind={flow.end} />
      </Card>
    </ul>
  );
}
