"use client";

import dynamic from "next/dynamic";
import { useT } from "../LocaleProvider";
import { PageIntro } from "../shared";
import "../build/build.css";
import "./motion.css";

/** The desk reads what is saved on the device, so it only runs there. */
const MotionDesk = dynamic(() => import("./MotionDesk"), { ssr: false, loading: Loading });

function Loading() {
  const { t } = useT();
  return <p role="status">{t("motion.loading")}</p>;
}

export default function MotionTool() {
  return (
    <>
      <PageIntro eyebrow="motion.eyebrow" title="motion.title" description="motion.description" />
      <MotionDesk />
    </>
  );
}
