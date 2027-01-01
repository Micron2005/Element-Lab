"use client";

import dynamic from "next/dynamic";
import { useT } from "../LocaleProvider";
import { PageIntro } from "../shared";
import "../build/build.css";
import "../circuit/circuit.css";
import "./project.css";

/** The desk reads what is saved in this browser, so it only runs there. */
const ProjectDesk = dynamic(() => import("./ProjectDesk"), { ssr: false, loading: Loading });

function Loading() {
  const { t } = useT();
  return <p role="status">{t("project.loading")}</p>;
}

export default function ProjectTool() {
  return (
    <>
      <PageIntro title="project.title" description="project.description" />
      <ProjectDesk />
    </>
  );
}
