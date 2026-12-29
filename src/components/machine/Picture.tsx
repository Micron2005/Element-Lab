"use client";

import { useMemo, useState } from "react";
import { flowAt, fluidOf, lossesAt, pushOf, topBar } from "@/lib/machine/flow";
import { gearGap } from "@/lib/machine/links";
import { BELT, CHAIN } from "@/lib/machine/stock";
import { nameOf, show, through, misfit } from "@/lib/machine/train";
import type { Answer, Flow, Link, Machine, Msg, Shaft } from "@/lib/machine/types";
import { showAmount } from "@/lib/motion/format";
import type { Finding } from "@/lib/motion/types";
import { useT } from "../LocaleProvider";

const [W, H] = [150, 96];
const MID = H / 2;

/** One part after the other, from what drives it to the work. Each opens its own settings. */
export default function Picture({ machine, say, answer, onOpen }: { machine: Machine; say: (message: Msg) => string; answer: Answer | null; onOpen: (id: string) => void }) {
  const { t } = useT();
  const [runs, setRuns] = useState(false);
  return (
    <section className="panel machine-view" aria-labelledby="machine-view-title">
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
        {work.kind === "turn" ? <Spin turn={turn(job?.[job.length - 1])} x={75} y={MID}><circle className="m-body" cx="75" cy={MID} r="32" /><path className="m-line" d={`M75 ${MID}V20`} /></Spin>
          : work.kind === "lift" ? <g className="m-lift"><path className="m-line" d="M75 0V40" /><path className="m-load" d="M58 40h34l8 34H50z" /></g>
            : <g className="m-slide"><rect className="m-load" x="50" y="34" width="44" height="34" rx="3" /><path className="m-line" d="M10 51h40" /></g>}
        {work.kind === "push" && <path className="m-ground" d="M8 72h134" />}
      </Card>
    </ul>
  );
}

function Spin({ turn, x, y, back, children }: { turn: number; x: number; y: number; back?: boolean; children: React.ReactNode }) {
  return <g className={turn ? "m-spin" : undefined} style={turn ? { transformOrigin: `${x}px ${y}px`, animationDuration: `${turn.toFixed(3)}s`, animationDirection: back ? "reverse" : "normal" } : undefined}>{children}</g>;
}
/** The outline of a wheel with teeth. The first tooth points along `from`, in turns. */
function teeth(x: number, y: number, r: number, z: number, from = 0): string {
  const n = Math.max(6, Math.min(60, z));
  const deep = Math.min(5, (2.2 * r) / n);
  const at = (radius: number, share: number) => `${(x + radius * Math.cos(2 * Math.PI * share)).toFixed(2)} ${(y + radius * Math.sin(2 * Math.PI * share)).toFixed(2)}`;
  return `M${Array.from({ length: n }, (_, k) => [[-0.27, -1], [-0.13, 1], [0.13, 1], [0.27, -1]].map(([side, out]) => at(r + out * deep * 0.5, from + (k + side) / n)).join("L")).join("L")}Z`;
}
function Wheel({ x, y, r, z, turn, back, from }: { x: number; y: number; r: number; z?: number; turn: number; back?: boolean; from?: number }) {
  return (
    <Spin turn={turn} x={x} y={y} back={back}>
      {z ? <path className="m-body" d={teeth(x, y, r, z, from)} /> : <circle className="m-body" cx={x} cy={y} r={r} />}
      <circle className="m-hole" cx={x} cy={y} r={Math.max(1.5, r * 0.18)} />
      <circle className="m-mark" cx={x} cy={y - r * 0.62} r={Math.max(1.2, r * 0.1)} />
    </Spin>
  );
}
function Coil({ x1, x2, y, n = 8 }: { x1: number; x2: number; y: number; n?: number }) {
  return <path className="m-line" d={`M${x1} ${y}${Array.from({ length: n }, (_, k) => `L${(x1 + ((x2 - x1) * (k + 0.5)) / n).toFixed(1)} ${y + (k % 2 ? 14 : -14)}`).join("")}L${x2} ${y}`} />;
}

function Driver({ kind, turn }: { kind: Machine["source"]["kind"]; turn: number }) {
  switch (kind) {
    case "motor": case "sheet": return <><rect className="m-body" x="18" y="22" width="66" height="52" rx="8" /><path className="m-line" d="M32 34h38M32 44h38M32 54h38M32 64h38" /><rect className="m-shaft" x="84" y={MID - 4} width="30" height="8" /><Wheel x={122} y={MID} r={14} turn={turn} /></>;
    case "crank": return <Spin turn={turn} x={75} y={MID}><circle className="m-body" cx="75" cy={MID} r="12" /><path className="m-bar" d={`M75 ${MID}V14`} /><circle className="m-load" cx="75" cy="14" r="8" /></Spin>;
    case "push": return <g className="m-slide"><rect className="m-body" x="20" y={MID - 14} width="26" height="28" rx="6" /><path className="m-bar" d={`M46 ${MID}H112`} /><path className="m-load" d={`M108 ${MID - 12}L132 ${MID}L108 ${MID + 12}Z`} /></g>;
    case "spring": return <><path className="m-ground" d="M16 18v60" /><Coil x1={16} x2={104} y={MID} /><rect className="m-load" x="104" y="28" width="12" height="40" rx="2" /></>;
    case "cylinder": return <><g className="m-slide"><path className="m-bar" d={`M70 ${MID}H136`} /><rect className="m-load" x="62" y="33" width="9" height="30" /></g><rect className="m-shell" x="16" y="30" width="78" height="36" rx="4" /></>;
    case "weight": return <g className="m-sink"><path className="m-line" d="M75 0V34" /><path className="m-load" d="M58 34h34l8 34H50z" /></g>;
  }
}

/** Two wheels with a band round both. */
function Band({ link, into, out }: { link: Extract<Link, { kind: "belt" | "chain" }>; into: number; out: number }) {
  const pitch = link.kind === "belt" ? BELT[link.type].pitch : CHAIN[link.type].pitch;
  const [a, b] = [(link.z1 * pitch) / 2 / Math.PI, (link.z2 * pitch) / 2 / Math.PI];
  const apart = Math.max(link.centre, (a + b) * 1.12);
  const scale = Math.min((W - 14) / (a + b + apart), (H - 14) / 2 / Math.max(a, b));
  const [ra, rb, gap] = [a * scale, b * scale, apart * scale];
  const xa = (W - (ra + rb + gap)) / 2 + ra;
  const xb = xa + gap;
  // The straight runs touch both circles.
  const lean = Math.asin(Math.max(-1, Math.min(1, (ra - rb) / gap)));
  const [sx, sy] = [Math.sin(lean), Math.cos(lean)];
  const p = (x: number, r: number, side: 1 | -1) => `${(x + r * sx).toFixed(1)} ${(MID + side * r * sy).toFixed(1)}`;
  return (
    <>
      <Wheel x={xa} y={MID} r={ra} z={link.z1} turn={into} />
      <Wheel x={xb} y={MID} r={rb} z={link.z2} turn={out} />
      <path className={link.kind === "chain" ? "m-chain" : "m-band"} d={`M${p(xa, ra, -1)}L${p(xb, rb, -1)}A${rb} ${rb} 0 ${rb > ra ? 1 : 0} 1 ${p(xb, rb, 1)}L${p(xa, ra, 1)}A${ra} ${ra} 0 ${ra >= rb ? 1 : 0} 1 ${p(xa, ra, -1)}Z`} />
    </>
  );
}

function Part({ link, into, out }: { link: Link; into: number; out: number }) {
  switch (link.kind) {
    case "gears": {
      const gap = gearGap({ ...link, module: 1 });
      const scale = Math.min((W - 12) / (2 * gap + 2), (H - 12) / Math.max(link.z1, link.z2));
      const [a, b] = [(link.z1 * scale) / 2, (link.z2 * scale) / 2];
      const xa = (W - 2 * (a + b)) / 2 + a;
      // The big one shows a gap where the small one shows a tooth.
      return <><Wheel x={xa} y={MID} r={a} z={link.z1} turn={into} /><Wheel x={xa + a + b} y={MID} r={b} z={link.z2} turn={out} back from={0.5 + 0.5 / Math.max(6, Math.min(60, link.z2))} /></>;
    }
    case "worm": return <><Wheel x={75} y={36} r={27} z={link.z2} turn={out} /><rect className="m-shaft" x="12" y="74" width="126" height="6" /><rect className="m-body" x="44" y="68" width="62" height="18" rx="4" /><path className="m-line m-thread" d="M48 86l8-18M58 86l8-18M68 86l8-18M78 86l8-18M88 86l8-18" /></>;
    case "belt": case "chain": return <Band link={link} into={into} out={out} />;
    case "shaft": return <><rect className="m-shaft" x="8" y={MID - 6} width="134" height="12" rx="3" />{[34, link.out > 0 ? 92 : 116].map((x) => <g key={x}><rect className="m-body" x={x - 7} y="24" width="14" height="48" rx="2" /><circle className="m-hole" cx={x} cy="33" r="4" /><circle className="m-hole" cx={x} cy="63" r="4" /></g>)}</>;
    case "limiter": return <><rect className="m-shaft" x="8" y={MID - 5} width="134" height="10" /><rect className="m-body" x="54" y="20" width="16" height="56" rx="2" /><rect className="m-load" x="70" y="20" width="6" height="56" /><rect className="m-body" x="76" y="20" width="16" height="56" rx="2" /><Coil x1={92} x2={124} y={MID} n={6} /></>;
    case "rack": return <><Wheel x={75} y={36} r={26} z={link.z1} turn={into} from={0.25} /><g className="m-slide"><path className="m-body" d={`M8 86V68${Array.from({ length: 13 }, (_, k) => `L${10 + k * 10} 68l2 -6h4l2 6`).join("")}L142 68V86Z`} /></g></>;
    case "screw": return <><rect className="m-shaft" x="8" y={MID - 8} width="134" height="16" rx="3" /><path className="m-line m-thread" d={Array.from({ length: 13 }, (_, k) => `M${12 + k * 10} ${MID + 8}l6 -16`).join("")} /><g className="m-slide"><rect className="m-load" x="58" y={MID - 20} width="30" height="40" rx="4" /></g></>;
    case "drum": return <><Wheel x={64} y={36} r={26} turn={into} /><circle className="m-band" cx="64" cy="36" r="20" /><g className="m-lift"><path className="m-line" d="M90 36V72" /><path className="m-load" d="M83 72h14v14H83z" /></g></>;
    case "wheel": return <><Wheel x={75} y={44} r={34} turn={into} /><circle className="m-band" cx="75" cy="44" r="34" /><path className="m-ground" d="M8 80h134" /></>;
    case "crank": return <><Wheel x={40} y={MID} r={26} turn={into} /><g className="m-slide"><path className="m-bar" d={`M46 ${MID}H104`} /><rect className="m-load" x="104" y={MID - 11} width="30" height="22" rx="3" /></g><path className="m-ground" d={`M92 ${MID + 14}h52`} /></>;
    case "arm": return <><path className="m-ground" d="M22 84h40" /><g className="m-swing" style={{ transformOrigin: "42px 70px" }}><path className="m-bar" d="M42 70L122 34" /><circle className="m-load" cx="122" cy="34" r="8" /></g><circle className="m-body" cx="42" cy="70" r="11" /></>;
    case "lever": {
      const x = 12 + (126 * link.near) / (link.near + link.far);
      return <><path className="m-ground" d={`M${x - 14} 84h28`} /><path className="m-body" d={`M${x} 54l12 30h-24z`} /><g className="m-swing" style={{ transformOrigin: `${x}px 52px` }}><path className="m-bar" d="M12 52H138" /></g></>;
    }
    case "tackle": {
      const n = Math.min(6, link.lines);
      return <><path className="m-ground" d="M30 6h90" /><circle className="m-body" cx="75" cy="22" r="14" /><g className="m-lift"><circle className="m-body" cx="75" cy="66" r="14" /><path className="m-line" d="M75 80v12" /></g>{Array.from({ length: n }, (_, k) => <path key={k} className="m-line" d={`M${61 + (28 * k) / Math.max(1, n - 1)} 22V66`} />)}<path className="m-line" d="M89 22L122 80" /></>;
    }
  }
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
        {flow.source === "tank" ? <><rect className="m-shell" x="42" y="8" width="66" height="80" rx="16" /><path className="m-water" d="M44 48h62v24q0 14-14 14H58q-14 0-14-14z" /></>
          : flow.source === "pump" ? <><circle className="m-shell" cx="70" cy={MID} r="32" /><Spin turn={wet ? 1.6 : 0} x={70} y={MID}><path className="m-line" d={`M70 ${MID - 24}V${MID + 24}M46 ${MID}H94`} /></Spin><path className="m-pipe" d={`M102 ${MID}H150`} /></>
            : flow.source === "syringe" ? <><rect className="m-shell" x="50" y="32" width="80" height="32" rx="3" /><path className="m-water" d="M74 34h54v28H74z" /><rect className="m-load" x="66" y="34" width="8" height="28" /><path className="m-bar" d={`M14 ${MID}H66`} /></>
              : <><rect className="m-shell" x="34" y="6" width="82" height="34" rx="3" /><path className="m-water" d="M36 20h78v18H36z" /><path className="m-pipe" d="M75 40V96" /></>}
      </Card>
      <Card name={name("hose")} value={takes("hose")} used={[found("hose"), found("knock")].reduce<Finding | undefined>((a, b) => (b ? worse(a, b) : a), undefined)} runs={wet} onOpen={() => onOpen("line")}><path className="m-pipe" d={`M0 ${MID}C40 ${MID} 30 16 60 16S84 80 110 80S116 ${MID} 150 ${MID}`} /><path className="m-stream" d={`M0 ${MID}C40 ${MID} 30 16 60 16S84 80 110 80S116 ${MID} 150 ${MID}`} /></Card>
      {flow.valve > 0 && <Card name={name("valve")} value={takes("valve")} runs={wet} onOpen={() => onOpen("line")}><path className="m-pipe" d={`M0 ${MID}H150`} /><path className="m-stream" d={`M0 ${MID}H150`} /><path className="m-body" d={`M48 28L75 ${MID}L48 68ZM102 28L75 ${MID}L102 68Z`} /><path className="m-bar" d={`M75 ${MID}V18M58 18H92`} /></Card>}
      <Card name={name("end")} value={parts ? t("machine.flow.at", { bar: bar(Math.max(0, parts.top * 1e5 - parts.lost.hose - parts.lost.valve)) }) : undefined} runs={wet} onOpen={() => onOpen("end")}>
        {flow.end === "nozzle" ? <><path className="m-pipe" d={`M0 ${MID}H36`} /><path className="m-body" d={`M34 32L70 ${MID - 6}V${MID + 6}L34 64Z`} /><path className="m-jet" d={`M72 ${MID}Q116 ${MID} 148 74`} /></>
          : flow.end === "cylinder" ? <><path className="m-pipe" d={`M0 ${MID}H22`} /><path className="m-water" d="M22 32h34v32H22z" /><g className="m-slide"><path className="m-bar" d={`M62 ${MID}H138`} /><rect className="m-load" x="56" y="32" width="8" height="32" /></g><rect className="m-shell" x="20" y="30" width="78" height="36" rx="4" /></>
            : <><path className="m-pipe" d={`M0 ${MID}H78`} /><path className="m-jet" d={`M80 ${MID}Q104 ${MID} 114 92`} /></>}
      </Card>
    </ul>
  );
}
