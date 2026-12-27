import BuildTool from "@/components/build/BuildTool";
import { localizedMetadata } from "@/lib/i18n/server";

export async function generateMetadata() {
  return localizedMetadata("meta.build");
}

export default function BuildPage() {
  return <BuildTool />;
}
