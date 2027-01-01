"use client";

import { useState } from "react";
import { blank, FAMILY_NAMES, fromItem, type Family } from "@/lib/motion/bought";
import { fitJob, JOB, startOf } from "@/lib/motion/doc";
import { EXAMPLES } from "@/lib/motion/examples";
import { LIBRARY } from "@/lib/motion/library";
import { easyJob, WITH } from "@/lib/motion/size";
import type { Design, Job, JobKind, With } from "@/lib/motion/types";
import { Choice, NumberField } from "../build/fields";
import { PageTabs } from "../Workspace";
import { useT } from "../LocaleProvider";
import JobFields from "./JobFields";

const JOBS: readonly JobKind[] = ["spin", "lift", "drive", "push", "turn", "hold"];
const TURNS: readonly With[] = ["round", "brushed", "motor", "step", "engine"];

export default function StartForm({ making, onMake, onOwn, onOpen }: { making: boolean; onMake: (job: Job, how: With, volts: number, name: string) => void; onOwn: (how: With, job: Job) => void; onOpen: (design: Design) => void }) {
  const { t } = useT();
  const [job, setJob] = useState<Job>(JOB);
  const [how, setHow] = useState<With>("round");
  const [volts, setVolts] = useState(12);
  const [family, setFamily] = useState<Family>("geared");
  const ways = WITH[job.kind];
  const now = ways.includes(how) ? how : ways[0];
  return (
    <PageTabs tabs={[
      { id: "job", label: t("motion.tab.job"), body: (
      <section className="panel build-start motion-start" aria-labelledby="motion-start-title">
        <h2 id="motion-start-title">{t("motion.start.title")}</h2>
        <ul className="build-picker">
          {JOBS.map((id) => <li key={id}><button type="button" aria-pressed={job.kind === id} onClick={() => setJob({ ...job, kind: id })}><strong>{t(`motion.start.job.${id}`)}</strong><span>{t(`motion.start.job.${id}.copy`)}</span></button></li>)}
        </ul>
        {job.kind === "spin" && <p>{t("motion.start.force")}</p>}
        <JobFields job={job} turns={TURNS.includes(now)} set={(patch) => setJob({ ...job, ...patch })} />
        <div className="build-fields">
          <Choice label={t("motion.start.with")} value={now} hint={t(`motion.start.with.${now}.copy`)} options={ways.map((value) => ({ value, label: t(`motion.start.with.${value}`) }))} onChange={setHow} />
          {now !== "engine" && <NumberField label={t("motion.m.volts")} value={volts} min={0.5} max={400} onChange={setVolts} />}
        </div>
        <div className="build-row">
          <button type="button" className="button button-primary" disabled={making} onClick={() => onMake(job, now, volts, t(`motion.start.job.${job.kind}`))}>{t(now === "bought" ? "motion.start.find" : "motion.start.make")}</button>
          <button type="button" className="button button-secondary" disabled={making} onClick={() => onOwn(now, job)}>{t(now === "bought" ? "motion.start.sheet" : "motion.start.own")}</button>
        </div>
      </section>
      ) },
      { id: "examples", label: t("motion.tab.examples"), body: (
      <section className="panel build-start" aria-labelledby="motion-examples-title">
        <h2 id="motion-examples-title">{t("motion.start.examples")}</h2>
        <p>{t("motion.start.examples.copy")}</p>
        <ul className="build-picker">
          {EXAMPLES.map((item) => <li key={item.id}><button type="button" disabled={making} onClick={() => onMake(item.job, item.how, item.volts, t(`motion.example.${item.id}`))}><strong>{t(`motion.example.${item.id}`)}</strong><span>{t(`motion.example.${item.id}.copy`)}</span></button></li>)}
        </ul>
      </section>
      ) },
      { id: "real", label: t("motion.tab.real"), body: (
      <section className="panel build-start" aria-labelledby="motion-library-title">
        <h2 id="motion-library-title">{t("motion.library.title")}</h2>
        <p>{t("motion.library.copy", { n: LIBRARY.length })}</p>
        <div className="build-fields"><Choice label={t("motion.library.family")} value={family} hint={t(`motion.family.${family}.copy`)} options={FAMILY_NAMES.map((value) => ({ value, label: t(`motion.family.${value}`) }))} onChange={setFamily} /></div>
        <ul className="build-picker">
          {LIBRARY.filter((item) => item.family === family).map((item) => <li key={item.id}><button type="button" disabled={making} onClick={() => { const design = { ...startOf(item.name.slice(0, 80), "bought", job), bought: fromItem(item) }; onOpen(job === JOB ? easyJob(design) : fitJob(design)); }}><strong>{item.name}</strong></button></li>)}
          <li><button type="button" disabled={making} onClick={() => onOpen(fitJob({ ...startOf(t("motion.untitled"), "bought", job), bought: blank(family) }))}><strong>{t("motion.library.own")}</strong><span>{t("motion.library.own.copy")}</span></button></li>
        </ul>
      </section>
      ) },
    ]} />
  );
}
