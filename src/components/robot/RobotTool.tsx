"use client";

import dynamic from "next/dynamic";
import { useT } from "../LocaleProvider";
import { PageIntro } from "../shared";
import "../build/build.css";
import "../motion/motion.css";
import "../machine/machine.css";
import "../circuit/circuit.css";
import "./robot.css";

/** The desk reads what is saved on the device, so it only runs there. */
const RobotDesk = dynamic(() => import("./RobotDesk"), { ssr: false, loading: Loading });

function Loading() {
  const { t } = useT();
  return <p role="status">{t("robot.loading")}</p>;
}

export default function RobotTool() {
  return (
    <>
      <PageIntro eyebrow="robot.eyebrow" title="robot.title" description="robot.description" />
      <RobotDesk />
    </>
  );
}
