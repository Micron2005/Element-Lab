"use client";

import { useState } from "react";
import { JOB } from "@/lib/motion/doc";
import { EXAMPLES } from "@/lib/motion/examples";
import type { Job, Kind } from "@/lib/motion/types";
import { Choice, NumberField } from "../build/fields";
import { useT } from "../LocaleProvider";
import { JobFields } from "./Panels";

export default function StartForm({ making, onMake, onOwn }: { making: boolean; onMake: (job: Job, kind: Kind, volts: number, name: string) => void; onOwn: (kind: Kind) => void }) {
  const { t } = useT();
  const [job, setJob] = useState<Job>(JOB);
  const [kind, setKind] = useState<Kind>("motor");
  const [volts, setVolts] = useState(24);
  return (
    <>
      <section className="panel build-start motion-start" aria-labelledby="motion-start-title">
        <h2 id="motion-start-title">{t("motion.start.title")}</h2>
        <ul className="build-picker">
          {(["spin", "lift", "drive"] as const).map((id) => <li key={id}><button type="button" aria-pressed={job.kind === id} onClick={() => setJob({ ...job, kind: id })}><strong>{t(`motion.start.job.${id}`)}</strong><span>{t(`motion.start.job.${id}.copy`)}</span></button></li>)}
        </ul>
        {job.kind === "spin" && <p>{t("motion.start.force")}</p>}
        <JobFields job={job} brief set={(patch) => setJob({ ...job, ...patch })} />
        <div className="build-fields">
          <Choice label={t("motion.start.with")} value={kind} options={(["motor", "engine"] as const).map((value) => ({ value, label: t(`motion.start.with.${value}`) }))} onChange={setKind} />
          {kind === "motor" && <NumberField label={t("motion.m.volts")} value={volts} min={0.5} max={800} onChange={setVolts} />}
        </div>
        <div className="build-row">
          <button type="button" className="button button-primary" disabled={making} onClick={() => onMake(job, kind, volts, t(`motion.start.job.${job.kind}`))}>{t("motion.start.make")}</button>
          <button type="button" className="button button-secondary" disabled={making} onClick={() => onOwn(kind)}>{t("motion.start.own")}</button>
        </div>
        <p className="build-hint" role="status">{making ? t("motion.start.making") : ""}</p>
      </section>
      <section className="panel build-start" aria-labelledby="motion-examples-title">
        <h2 id="motion-examples-title">{t("motion.start.examples")}</h2>
        <p>{t("motion.start.examples.copy")}</p>
        <ul className="build-picker">
          {EXAMPLES.map((item) => <li key={item.id}><button type="button" disabled={making} onClick={() => onMake(item.job, item.kind, item.volts, t(`motion.example.${item.id}`))}><strong>{t(`motion.example.${item.id}`)}</strong><span>{t(`motion.example.${item.id}.copy`)}</span></button></li>)}
        </ul>
      </section>
    </>
  );
}
