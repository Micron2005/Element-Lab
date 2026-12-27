"use client";

import dynamic from "next/dynamic";
import { useT } from "../LocaleProvider";
import { PageIntro } from "../shared";
import "../build/build.css";
import "./circuit.css";

/** The desk reads what is saved on the device, so it only runs there. */
const CircuitDesk = dynamic(() => import("./CircuitDesk"), { ssr: false, loading: Loading });

function Loading() {
  const { t } = useT();
  return <p role="status">{t("circuit.loading")}</p>;
}

export default function CircuitTool() {
  return (
    <>
      <PageIntro eyebrow="circuit.eyebrow" title="circuit.title" description="circuit.description" />
      <CircuitDesk />
    </>
  );
}
