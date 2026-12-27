"use client";

import dynamic from "next/dynamic";
import { useT } from "../LocaleProvider";
import { PageIntro } from "../shared";
import "./build.css";

/** The workshop reads what is saved on the device, so it only runs there. */
const BuildDesk = dynamic(() => import("./BuildDesk"), { ssr: false, loading: Loading });

function Loading() {
  const { t } = useT();
  return <p role="status">{t("build.loading")}</p>;
}

export default function BuildTool() {
  return (
    <>
      <PageIntro eyebrow="build.eyebrow" title="build.title" description="build.description" />
      <BuildDesk />
    </>
  );
}
