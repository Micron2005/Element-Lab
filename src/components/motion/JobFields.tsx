"use client";

import { JOB_LIMITS } from "@/lib/motion/doc";
import type { Job, JobKind } from "@/lib/motion/types";
import { Choice, NumberField, Tick } from "../build/fields";
import { useT } from "../LocaleProvider";

export type Set<T> = (patch: Partial<T>, tag: string) => void;
const TIMED = ["push", "turn"];
/** The questions about the job. Also used on the first screen, before there is a design. */
export default function JobFields({ job, set, jobs, turns }: { job: Job; set: Set<Job>; /** What this kind can do. Left out on the first screen, where the job comes first. */ jobs?: readonly JobKind[]; /** It goes round and round, so gears and a screw can be put on it. */ turns: boolean }) {
  const { t } = useT();
  const number = (key: keyof Job, hint?: boolean) => (
    <NumberField key={key} label={t(`motion.job.${key}`)} hint={hint ? t(`motion.job.${key}.hint`) : undefined} value={job[key] as number} min={JOB_LIMITS[key]![0]} max={JOB_LIMITS[key]![1]} onChange={(value) => set({ [key]: value }, key)} />
  );
  return (
    <>
      <div className="build-fields">
        {jobs && jobs.length > 1 && <Choice label={t("motion.job.kind")} value={job.kind} options={jobs.map((value) => ({ value, label: t(`motion.start.job.${value}`) }))} onChange={(kind) => set({ kind }, "")} />}
        {job.kind === "spin" && <>{number("torque")}{number("rpm")}</>}
        {job.kind === "lift" && <>{number("liftKg")}{number("liftSpeed")}{number("drum")}</>}
        {job.kind === "drive" && <>{number("driveKg")}{number("kmh")}{number("slope", true)}{number("wheel")}{number("front", true)}</>}
        {job.kind === "push" && <>{number("force", true)}{number("travel")}{number("moveKg", true)}{turns && number("screw", true)}</>}
        {job.kind === "turn" && <>{number("angle")}{number("armKg")}{number("arm")}{number("rub", true)}</>}
        {job.kind === "hold" && <>{number("force", true)}{number("apart", true)}</>}
        {TIMED.includes(job.kind) && <>{number("within")}{number("often")}{number("keep")}</>}
        {number("minutes")}
        {jobs && turns && number("gear", true)}
      </div>
      {job.kind === "turn" && <Tick label={t("motion.job.upright")} checked={job.upright} onChange={(upright) => set({ upright }, "")} />}
    </>
  );
}
