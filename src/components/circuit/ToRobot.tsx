"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { circuits } from "@/lib/circuit/store";
import type { Circuit } from "@/lib/circuit/types";
import { handOver } from "@/lib/handover";
import { deviceShelf } from "@/lib/shelf";
import { useT } from "../LocaleProvider";

/** A circuit with a motor in it can be given wheels or an arm. */
export default function ToRobot({ circuit }: { circuit: Circuit }) {
  const { t } = useT();
  const router = useRouter();
  const [failed, setFailed] = useState("");
  function go() {
    try {
      const how = circuits.save(deviceShelf(), circuit, Date.now());
      if (how !== "saved") return setFailed(`motion.use.save.${how}`);
      handOver("robots", circuit.id);
      router.push("/robots");
    } catch {
      setFailed("motion.use.save.blocked");
    }
  }
  return (
    <section className="panel build-files" aria-labelledby="circuit-robot-title">
      <h2 id="circuit-robot-title">{t("robot.use.title")}</h2>
      <p>{t("robot.use.copy")}</p>
      <div className="build-row"><button type="button" className="button button-secondary" onClick={go}>{t("robot.use.do")}</button></div>
      {failed && <p className="build-problem" role="alert">{t(failed)}</p>}
    </section>
  );
}
