"use client";

import { useState } from "react";
import { POWERS, startPlan, type Goal, type Plan } from "@/lib/circuit/make";
import { Choice, NumberField } from "../build/fields";
import { useT } from "../LocaleProvider";

const GOALS: Goal[] = ["light", "spin", "move", "sense"];

/** For someone who knows what it should do but not how: a few questions, then a finished circuit. */
export default function MakeForm({ onMake, onBack }: { onMake: (plan: Plan) => void; onBack: () => void }) {
  const { t } = useT();
  const [plan, setPlan] = useState<Plan>(startPlan);
  const set = (change: Partial<Plan>) => setPlan((now) => { const next = { ...now, ...change }; return POWERS[next.goal].includes(next.power) ? next : { ...next, power: POWERS[next.goal][0] }; });
  const options = <T extends string>(from: readonly T[], key: string) => from.map((value) => ({ value, label: t(`circuit.${key}.${value}`) }));
  return (
    <form className="panel" aria-labelledby="circuit-make-title" onSubmit={(event) => { event.preventDefault(); onMake(plan); }}>
      <h2 id="circuit-make-title">{t("circuit.start.help")}</h2>
      <div className="build-fields">
        <Choice label={t("circuit.make.goal")} value={plan.goal} options={options(GOALS, "make.goal")} onChange={(goal) => set({ goal })} />
        {plan.goal === "light" && <NumberField label={t("circuit.make.count")} value={plan.count} min={1} max={6} onChange={(count) => set({ count: Math.round(count) })} />}
        {plan.goal === "spin" && <Choice label={t("circuit.make.motor")} value={plan.motor} options={options(["motor", "gearmotor"] as const, "make.motor")} onChange={(motor) => set({ motor })} />}
        {plan.goal === "move" && <Choice label={t("circuit.make.move")} value={plan.move} options={options(["both", "push", "angle"] as const, "make.move")} onChange={(move) => set({ move })} />}
        {plan.goal === "sense" && <Choice label={t("circuit.make.sense")} value={plan.sense} options={options(["dark", "warm", "near", "magnet"] as const, "make.sense")} onChange={(sense) => set({ sense })} />}
        {plan.goal === "sense" && <Choice label={t("circuit.make.then")} value={plan.then} options={options(["light", "sound", "spin"] as const, "make.then")} onChange={(then) => set({ then })} />}
        {(plan.goal === "light" || (plan.goal === "sense" && plan.then === "light")) && <Choice label={t("circuit.option.colour")} value={plan.colour} options={options(["red", "yellow", "green", "blue", "white"] as const, "choice")} onChange={(colour) => set({ colour })} />}
        <Choice label={t("circuit.make.power")} value={plan.power} options={options(POWERS[plan.goal], "part")} onChange={(power) => set({ power })} />
      </div>
      <div className="build-row">
        <button type="submit" className="button button-primary">{t("circuit.make.go")}</button>
        <button type="button" className="button button-secondary" onClick={onBack}>{t("circuit.make.back")}</button>
      </div>
    </form>
  );
}
