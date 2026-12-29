"use client";

import { EXAMPLES, type ExampleId } from "@/lib/robot/examples";
import type { Kind } from "@/lib/robot/types";
import { useT } from "../LocaleProvider";

export default function StartForm({ onNew, onExample }: { onNew: (kind: Kind) => void; onExample: (id: ExampleId) => void }) {
  const { t } = useT();
  return (
    <>
      <section className="panel build-start" aria-labelledby="robot-start-title">
        <h2 id="robot-start-title">{t("robot.start.title")}</h2>
        <p>{t("robot.start.copy")}</p>
        <ul className="build-picker">
          {(["wheels", "arm"] as const).map((kind) => <li key={kind}><button type="button" onClick={() => onNew(kind)}><strong>{t(`robot.start.${kind}`)}</strong><span>{t(`robot.start.${kind}.copy`)}</span></button></li>)}
        </ul>
      </section>
      <section className="panel build-start" aria-labelledby="robot-examples-title">
        <h2 id="robot-examples-title">{t("robot.start.examples")}</h2>
        <p>{t("robot.start.examples.copy")}</p>
        <ul className="build-picker">
          {EXAMPLES.map((id) => <li key={id}><button type="button" onClick={() => onExample(id)}><strong>{t(`robot.example.${id}`)}</strong><span>{t(`robot.example.${id}.copy`)}</span></button></li>)}
        </ul>
      </section>
    </>
  );
}
