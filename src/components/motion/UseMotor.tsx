"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { buildFrom, type NotBuilt } from "@/lib/build/fromMotion";
import { saveDesign } from "@/lib/build/store";
import { placed, type Placed } from "@/lib/circuit/shelf";
import { showAmount } from "@/lib/circuit/format";
import { circuits } from "@/lib/circuit/store";
import { FAMILIES } from "@/lib/motion/bought";
import type { Design } from "@/lib/motion/types";
import { send as leave } from "@/lib/machine/hand";
import { handOver } from "@/lib/handover";
import { deviceShelf } from "@/lib/shelf";
import { useT } from "../LocaleProvider";

/** Takes the motor on the desk to the other tools, or says why it cannot go there. */
export default function UseMotor({ design }: { design: Design }) {
  const { locale, t } = useT();
  const router = useRouter();
  const [answer, setAnswer] = useState<{ design: Design; made: Placed | { why: "fault"; detail: string } } | null>(null);
  const [failed, setFailed] = useState("");
  const [unbuilt, setUnbuilt] = useState<{ design: Design; why: NotBuilt["why"] | "fault"; detail: string } | null>(null);
  const made = answer?.design === design ? answer.made : null;

  function open(found: Placed) {
    if ("why" in found) return;
    try {
      const how = circuits.save(deviceShelf(), found.circuit, Date.now());
      if (how === "saved") { handOver("circuits", found.circuit.id); router.push("/circuits"); }
      else setFailed(how);
    } catch {
      setFailed("blocked");
    }
  }
  function send() {
    setFailed("");
    setUnbuilt(null);
    try {
      const found = placed(design, design.name, locale === "es");
      setAnswer({ design, made: found });
      if (!("why" in found) && found.driver) open(found);
    } catch (error) {
      setAnswer({ design, made: { why: "fault", detail: String(error) } });
    }
  }
  function build() {
    setFailed("");
    setUnbuilt(null);
    let found: ReturnType<typeof buildFrom>;
    try {
      found = buildFrom(design, t);
    } catch (error) {
      return setUnbuilt({ design, why: "fault", detail: String(error) });
    }
    if ("why" in found) return setUnbuilt({ design, why: found.why, detail: "" });
    try {
      const how = saveDesign(deviceShelf(), found, Date.now());
      if (how === "saved") { handOver("build", found.id); router.push("/build"); }
      else setFailed(`build.${how}`);
    } catch {
      setFailed("build.blocked");
    }
  }
  // Machines are built behind something that goes round and round.
  const goes = design.kind === "bought" ? FAMILIES[design.bought.family].acts === "turn" : design.kind !== "pull" && design.kind !== "swing";
  const own = made && !("why" in made) && !made.driver ? made.circuit.own[0].numbers : null;
  return (
    <section className="panel" aria-labelledby="motion-use-title">
      <h2 id="motion-use-title">{t("motion.use.title")}</h2>
      <p>{t("motion.use.circuit.copy")}</p>
      <div className="build-row"><button type="button" className="button button-primary" onClick={send}>{t("motion.use.circuit")}</button></div>
      <p>{t("motion.use.build.copy")}</p>
      <div className="build-row"><button type="button" className="button button-primary" onClick={build}>{t("motion.use.build")}</button></div>
      {goes && (
        <>
          <p>{t("machine.use.motor.copy")}</p>
          <div className="build-row"><button type="button" className="button button-primary" onClick={() => { if (leave(deviceShelf(), { motor: design })) router.push("/machines"); else setFailed("machine"); }}>{t("machine.use.motor")}</button></div>
        </>
      )}
      <div role="status">
        {made && "why" in made && <p className="build-problem">{t(`motion.use.why.${made.why}`, { detail: "detail" in made ? made.detail : "" })}</p>}
        {own && made && !("why" in made) && (
          <>
            <p className="build-problem">{t("motion.use.noDriver", { amps: showAmount(own.amps || own.maxVolts / own.ohms, "A", locale === "es" ? "es" : "en-US"), volts: showAmount(own.maxVolts, "V", locale === "es" ? "es" : "en-US") })}</p>
            <button type="button" className="button button-secondary" onClick={() => open(made)}>{t("motion.use.alone")}</button>
          </>
        )}
        {unbuilt?.design === design && <p className="build-problem">{t(`motion.use.cannot.${unbuilt.why}`, { detail: unbuilt.detail })}</p>}
        {failed && <p className="build-problem">{t(failed === "machine" ? "machine.use.failed" : `motion.use.save.${failed}`)}</p>}
      </div>
    </section>
  );
}
