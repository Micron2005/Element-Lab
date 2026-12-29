"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { customIngredients } from "@/lib/bench/library";
import type { Experiment, RunResult } from "@/lib/bench/types";
import { newId } from "@/lib/build/doc";
import { makeSay } from "@/lib/build/format";
import { whyNotFluid, whyNotMaterial } from "@/lib/build/mixes";
import { deviceShelf, leaveMix } from "@/lib/build/store";
import { send as leave } from "@/lib/machine/hand";
import type { SavedMix } from "@/lib/build/types";
import { useT } from "../LocaleProvider";

/** Hands a finished Bench mix to the Build page, or says why it cannot be used there. */
export default function UseInBuild({ experiment, result, called }: { experiment: Experiment; result: RunResult; called?: string }) {
  const { locale, t } = useT();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const say = makeSay(t, locale === "es" ? "es" : "en-US", "mm");
  const custom = useMemo(() => {
    const used = new Set(experiment.parts.map((item) => item.id));
    return customIngredients().filter((item) => used.has(item.id));
  }, [experiment]);
  const notFluid = whyNotFluid({ experiment, custom }, result);
  const notMaterial = whyNotMaterial(result);

  function send(use: SavedMix["use"], where: "build" | "machines" = "build") {
    const name = (called?.trim() || t("build.bench.mixName", { name: result.productLabel })).slice(0, 60);
    const mix = { id: newId(), name, use, experiment, custom };
    if (where === "build" ? leaveMix(deviceShelf(), mix) : leave(deviceShelf(), { mix })) router.push(`/${where}`);
    else setFailed(true);
  }
  return (
    <>
      <p className="bench-muted">{t("build.bench.copy")}</p>
      <div className="button-row">
        {!notFluid && <button type="button" className="button button-primary use-in-build" onClick={() => send("fluid")}>{t("build.bench.fluid")}</button>}
        {!notFluid && <button type="button" className="button button-primary use-in-build" onClick={() => send("fluid", "machines")}>{t("machine.use.bench")}</button>}
        {!notMaterial && <button type="button" className="button button-primary use-in-build" onClick={() => send("material")}>{t("build.bench.material")}</button>}
      </div>
      {notFluid && <p className="bench-muted">{t("build.bench.fluidNo", { why: say(notFluid) })}</p>}
      {notMaterial && <p className="bench-muted">{t("build.bench.materialNo", { why: say(notMaterial) })}</p>}
      {failed && <p role="alert">{t("build.bench.failed")}</p>}
    </>
  );
}
