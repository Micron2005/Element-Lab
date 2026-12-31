import ProjectTool from "@/components/project/ProjectTool";
import { localizedMetadata } from "@/lib/i18n/server";

export async function generateMetadata() {
  return localizedMetadata("meta.project");
}

export default function ProjectPage() {
  return <ProjectTool />;
}
