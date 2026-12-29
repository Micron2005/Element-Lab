"use client";

import { EXAMPLES, type Example } from "@/lib/machine/examples";
import type { Machine } from "@/lib/machine/types";
import { useT } from "../LocaleProvider";

export default function StartForm({ onNew, onExample }: { onNew: (kind: Machine["kind"]) => void; onExample: (item: Example) => void }) {
  const { t } = useT();
  return (
    <>
      <section className="panel build-start" aria-labelledby="machine-start-title">
        <h2 id="machine-start-title">{t("machine.start.title")}</h2>
        <ul className="build-picker">
          {(["moves", "flows"] as const).map((kind) => <li key={kind}><button type="button" onClick={() => onNew(kind)}><strong>{t(`machine.start.${kind}`)}</strong><span>{t(`machine.start.${kind}.copy`)}</span></button></li>)}
        </ul>
      </section>
      <section className="panel build-start" aria-labelledby="machine-examples-title">
        <h2 id="machine-examples-title">{t("machine.start.examples")}</h2>
        <p>{t("machine.start.examples.copy")}</p>
        <ul className="build-picker">
          {EXAMPLES.map((item) => <li key={item.id}><button type="button" onClick={() => onExample(item)}><strong>{t(`machine.example.${item.id}`)}</strong><span>{t(`machine.example.${item.id}.copy`)}</span></button></li>)}
        </ul>
      </section>
    </>
  );
}
