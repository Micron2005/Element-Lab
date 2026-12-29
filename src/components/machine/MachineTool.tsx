"use client";

import dynamic from "next/dynamic";
import { useT } from "../LocaleProvider";
import { PageIntro } from "../shared";
import "../build/build.css";
import "../motion/motion.css";
import "./machine.css";

/** The desk reads what is saved on the device, so it only runs there. */
const MachineDesk = dynamic(() => import("./MachineDesk"), { ssr: false, loading: Loading });

function Loading() {
  const { t } = useT();
  return <p role="status">{t("machine.loading")}</p>;
}

export default function MachineTool() {
  return (
    <>
      <PageIntro eyebrow="machine.eyebrow" title="machine.title" description="machine.description" />
      <MachineDesk />
    </>
  );
}
